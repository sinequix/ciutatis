import { budgetDay, type BudgetNamespace } from "./budget.js";

/**
 * What one person who pays may run of the models: so many runs a UTC day and so many a UTC month.
 *
 * The unit is the same as the worker's budget (budget.ts): one `AI.run`. The count lives in a Durable Object of the
 * same class, one instance per person, so the day and the month are read and written in one step and a decision is
 * taken whole or not at all. The worker's daily budget stays on top of this: a person's quota says how much of it one
 * person may have, never that there is more of it.
 */

export interface QuotaState {
  /** The UTC day the count is of, as YYYY-MM-DD. */
  day: string;
  dayRuns: number;
  /** The UTC month the count is of, as YYYY-MM. */
  month: string;
  monthRuns: number;
}

export interface QuotaCaps {
  daily: number;
  monthly: number;
}

/** `period` is the one that ran out. When both did it is the month, which is what the person waits longest for. */
export interface QuotaAnswer {
  ok: boolean;
  period?: "day" | "month";
}

/** Runs when the value is missing or not a whole number from 0 to 1,000,000: none, as with the worker's own cap. */
export function parseQuota(value: string | undefined): number {
  if (value === undefined || value.trim() === "") return 0;
  const runs = Number(value);
  return Number.isInteger(runs) && runs >= 0 && runs <= 1_000_000 ? runs : 0;
}

/** The name of a person's instance. No address and no route is in it: the count is of the person. */
export function quotaInstance(userId: string): string {
  return `person:${userId}`;
}

/** The UTC month of a timestamp, as YYYY-MM. */
export function quotaMonth(now: number): string {
  return budgetDay(now).slice(0, 7);
}

/** One step of the count: what is stored in, the answer and what to store out. A refusal stores what was there. */
export function takeFromQuota(
  state: QuotaState | undefined,
  day: string,
  month: string,
  caps: QuotaCaps,
  runs = 1,
): { answer: QuotaAnswer; next: QuotaState } {
  const dayRuns = state?.day === day ? state.dayRuns : 0;
  const monthRuns = state?.month === month ? state.monthRuns : 0;
  const refuse = (period: "day" | "month") => ({ answer: { ok: false, period }, next: state ?? { day, dayRuns: 0, month, monthRuns: 0 } });
  if (monthRuns + runs > caps.monthly) return refuse("month");
  if (dayRuns + runs > caps.daily) return refuse("day");
  return { answer: { ok: true }, next: { day, dayRuns: dayRuns + runs, month, monthRuns: monthRuns + runs } };
}

/** Undoes a take whose runs were not made. A day or a month that has passed since is left as it is. */
export function returnToQuota(state: QuotaState | undefined, day: string, month: string, runs: number): QuotaState | undefined {
  if (!state) return state;
  return {
    ...state,
    dayRuns: state.day === day ? Math.max(0, state.dayRuns - runs) : state.dayRuns,
    monthRuns: state.month === month ? Math.max(0, state.monthRuns - runs) : state.monthRuns,
  };
}

/**
 * Counts model runs against a person's day and month. Without the binding (tests, a local worker) every run passes,
 * as with the worker's budget. With it, a counter that cannot be reached or that does not know how to count a person
 * refuses: the quota fails closed.
 */
export async function spendFromQuota(
  namespace: BudgetNamespace | undefined,
  userId: string,
  caps: QuotaCaps,
  runs = 1,
  now: number = Date.now(),
): Promise<QuotaAnswer> {
  if (!namespace) return { ok: true };
  try {
    const counter = namespace.get(namespace.idFromName(quotaInstance(userId)));
    if (typeof counter.takePerson !== "function") return { ok: false };
    return await counter.takePerson(budgetDay(now), quotaMonth(now), caps.daily, caps.monthly, runs);
  } catch {
    return { ok: false };
  }
}

/** Gives a person back the runs that the worker's own budget then refused. If it cannot, the person keeps them counted. */
export async function refundQuota(namespace: BudgetNamespace | undefined, userId: string, runs: number, now: number = Date.now()): Promise<void> {
  if (!namespace) return;
  try {
    await namespace.get(namespace.idFromName(quotaInstance(userId))).giveBack?.(budgetDay(now), quotaMonth(now), runs);
  } catch (error) {
    console.error("[economy] a person's runs were not given back", error instanceof Error ? error.message : error);
  }
}
