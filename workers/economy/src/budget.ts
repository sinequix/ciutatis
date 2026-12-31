import type { DecisionModel } from "./decide.js";
import type { QuotaAnswer } from "./quota.js";
import type { RateLimitAnswer } from "./rate-limit.js";

/**
 * The account's daily budget for the routes that call a model: `/decide`, `/decide/shape` and `/decide/formula`.
 *
 * The per-address counters live in Durable Object instances of this same class (rate-limit.ts), and the zone's
 * rate-limiting rule counts per address in ten-second windows. Neither caps what a day costs. This does: one Durable
 * Object instance, named "all", counts the model runs of the current UTC day for the whole worker, and a request whose
 * runs do not fit answers 429 without making them. The class itself is in budget-object.ts, which only the worker's
 * entry imports.
 *
 * The unit is one `AI.run`, not one request: `/decide` makes a run for the intention and one for every 56 series, and
 * `/decide/formula` can repeat the page's questions before it asks the writer. It is taken just before the run
 * (`meterModel`), so what is refused as invalid or answered from the cache costs nothing.
 */

/** Model runs a day when `ECONOMY_DECIDE_DAILY_CAP` is missing or not a whole number from 0 to 100,000. Zero means no model run. */
export const DEFAULT_DAILY_CAP = 0;

/** The name of the one instance every isolate asks. */
export const BUDGET_INSTANCE = "all";

export interface BudgetAnswer {
  ok: boolean;
  /** Runs counted today, these ones included when `ok`. */
  used: number;
  cap: number;
}

/** What app.ts needs from the Durable Object stub. `runs` is 1 when it is left out. */
export interface BudgetCounter {
  take(day: string, cap: number, runs?: number): Promise<BudgetAnswer>;
  /** Per-address window. Missing on older fakes: the worker then keeps the window in isolate memory. */
  admit?(limit: number, windowMs: number, now?: number): Promise<RateLimitAnswer>;
  /** One person's runs of the day and of the month (quota.ts), taken together or not at all. Missing on older fakes: the person is refused. */
  takePerson?(day: string, month: string, daily: number, monthly: number, runs: number): Promise<QuotaAnswer>;
  /** Undoes a `takePerson` whose runs were not made. */
  giveBack?(day: string, month: string, runs: number): Promise<void>;
}

export interface BudgetNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): BudgetCounter;
}

/** The UTC day of a timestamp, as YYYY-MM-DD. The budget starts again at 00:00 UTC. */
export function budgetDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function parseDailyCap(value: string | undefined): number {
  const cap = Number(value);
  return Number.isInteger(cap) && cap >= 0 && cap <= 100_000 ? cap : DEFAULT_DAILY_CAP;
}

/**
 * One step of the counter: the stored count for the day in, the answer and the count to store out. Runs that belong
 * together are taken together or not at all, so a decision is never paid for in part.
 */
export function takeFromBudget(used: number, cap: number, runs = 1): { answer: BudgetAnswer; next: number } {
  if (used + runs > cap) return { answer: { ok: false, used, cap }, next: used };
  return { answer: { ok: true, used: used + runs, cap }, next: used + runs };
}

/**
 * Counts model runs against today's budget. Without the binding (tests, a local worker) every run passes.
 * When the counter cannot be reached, the runs do not pass: the budget fails closed.
 */
export async function spendFromBudget(
  namespace: BudgetNamespace | undefined,
  capValue: string | undefined,
  runs = 1,
  now: number = Date.now(),
): Promise<BudgetAnswer> {
  const cap = parseDailyCap(capValue);
  if (!namespace) return { ok: true, used: 0, cap };
  try {
    const counter = namespace.get(namespace.idFromName(BUDGET_INSTANCE));
    return await counter.take(budgetDay(now), cap, runs);
  } catch {
    return { ok: false, used: cap, cap };
  }
}

/**
 * Why a request got no model: its address or its person asked too much, the person's own runs are spent, or the
 * day's runs of the whole worker are. It travels in the 429.
 */
export type Refusal = "rate-limit" | "user-quota" | "daily-cap";

/** What `spend` answers. `reason` says which count refused; without it, it was the worker's day. */
export interface SpendAnswer {
  ok: boolean;
  reason?: Refusal;
}

export interface MeteredModel {
  model: DecisionModel;
  /** Set once a run was refused. Read it before the route's own answer: decide.ts and written.ts take a refused run for a model that failed. */
  refusal(): Refusal | null;
}

/**
 * The model binding for one request, with the limits in front of it. `admit` is asked once, at the first run, and
 * `spend` for every group of runs started together (the questions of one decision), in one call to the counter.
 * After a refusal the request makes no more runs, not even one that would fit.
 */
export function meterModel(ai: DecisionModel, admit: () => boolean | Promise<boolean>, spend: (runs: number) => Promise<SpendAnswer>): MeteredModel {
  let refusal: Refusal | null = null;
  let admitted = false;
  let group: { runs: number; open: Promise<boolean> } | null = null;

  const settle = async (runs: number): Promise<boolean> => {
    if (refusal) return false;
    if (!admitted && !(await admit())) {
      refusal = "rate-limit";
      return false;
    }
    admitted = true;
    const spent = await spend(runs);
    if (spent.ok) return true;
    refusal = spent.reason ?? "daily-cap";
    return false;
  };
  const enter = (): Promise<boolean> => {
    if (group) {
      group.runs += 1;
      return group.open;
    }
    const started = { runs: 1, open: Promise.resolve(false) };
    // The group closes when the code that is starting runs yields: `Promise.all(requests.map(run))` is one group.
    started.open = Promise.resolve().then(() => {
      group = null;
      return settle(started.runs);
    });
    group = started;
    return started.open;
  };

  return {
    model: {
      async run(model, input, options) {
        if (!(await enter())) throw new Error(`refused: ${refusal}`);
        return ai.run(model, input, options);
      },
    },
    refusal: () => refusal,
  };
}
