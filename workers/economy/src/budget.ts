/**
 * The account's daily budget for the routes that call a model: `/decide`, `/decide/shape` and `/decide/formula`.
 *
 * The per-address counters in app.ts live in one isolate's memory, and the zone's rate-limiting rule counts per
 * address in ten-second windows. Neither caps what a day costs. This does: one Durable Object instance, named "all",
 * counts the calls of the current UTC day for the whole worker, and a call past the cap answers 429 without calling
 * any model. The class itself is in budget-object.ts, which only the worker's entry imports.
 */

/** Calls a day when `ECONOMY_DECIDE_DAILY_CAP` is missing or not a whole number from 1 to 100,000. */
export const DEFAULT_DAILY_CAP = 500;

/** The name of the one instance every isolate asks. */
export const BUDGET_INSTANCE = "all";

export interface BudgetAnswer {
  ok: boolean;
  /** Calls counted today, this one included when `ok`. */
  used: number;
  cap: number;
}

/** What app.ts needs from the Durable Object stub. */
export interface BudgetCounter {
  take(day: string, cap: number): Promise<BudgetAnswer>;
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
  return Number.isInteger(cap) && cap > 0 && cap <= 100_000 ? cap : DEFAULT_DAILY_CAP;
}

/** One step of the counter: the stored count for the day in, the answer and the count to store out. */
export function takeFromBudget(used: number, cap: number): { answer: BudgetAnswer; next: number } {
  if (used >= cap) return { answer: { ok: false, used, cap }, next: used };
  return { answer: { ok: true, used: used + 1, cap }, next: used + 1 };
}

/**
 * Counts one model call against today's budget. Without the binding (tests, a local worker) every call passes.
 * When the counter cannot be reached, the call does not pass: the budget fails closed.
 */
export async function spendFromBudget(
  namespace: BudgetNamespace | undefined,
  capValue: string | undefined,
  now: number = Date.now(),
): Promise<BudgetAnswer> {
  const cap = parseDailyCap(capValue);
  if (!namespace) return { ok: true, used: 0, cap };
  try {
    const counter = namespace.get(namespace.idFromName(BUDGET_INSTANCE));
    return await counter.take(budgetDay(now), cap);
  } catch {
    return { ok: false, used: cap, cap };
  }
}
