import { PERSON_HEADER } from "@ciutatis/economy";

import { fromHere, type PersonEnv } from "./http.js";
import { whoIs } from "./session.js";

/**
 * Who may reach a model: a person who is signed in and has a subscription that is paid.
 *
 * The routes that call a model ask this before they read the message (`modelRoute` in app.ts). Nothing here talks to
 * a payment provider: the table says what was paid, and the code that hears the providers' notices is the one that
 * writes it. Every doubt is a refusal: a session nobody could look up or a table nobody could read lets nobody in.
 */

/** Days after `paid_until` that a subscription whose charge failed still gives access, while the provider retries. */
export const GRACE_DAYS = 3;
/**
 * Hours after `paid_until` that a subscription in good standing still gives access. `paid_until` is the moment the
 * provider charges the renewal, and the notice of that charge cannot come before it: without this, everybody who
 * pays would be refused at every renewal until their notice arrived.
 */
export const RENEWAL_HOURS = 24;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export interface EntitlementEnv extends PersonEnv {
  DB: D1Database;
  /**
   * "false" lets the model routes answer anybody, counted by address, as they did before there was a subscription.
   * Anything else, and a missing value, keeps the gate: only who paid reaches a model.
   */
  ECONOMY_DECIDE_PAID?: string;
  /**
   * "test" when this worker charges with a provider's test mode (billing-rebill.ts). Only then does a row made
   * with a test card give access: a deploy that is not in test mode never opens for one.
   */
  BILLING_MODE?: string;
}

/** Whether this worker is one where test payments count. */
export function testMode(env: { BILLING_MODE?: string }): boolean {
  return env.BILLING_MODE === "test";
}

/** What the gate reads of a row of `account_subscriptions`. */
export interface SubscriptionRow {
  status: string;
  paid_until: string | null;
}

export function gateOn(env: EntitlementEnv): boolean {
  return env.ECONOMY_DECIDE_PAID !== "false";
}

/**
 * A row gives access while what it paid for has not passed. It does not matter that the subscription was cancelled
 * or paused since: the person keeps the days they paid, and no more. A subscription that is being charged has a
 * little longer: a day while its renewal is charged, three while a charge that failed is tried again. `pending`
 * never paid, and a status this code does not know gives nothing.
 */
export function hasAccess(rows: readonly SubscriptionRow[], now: number): boolean {
  return rows.some((row) => {
    if (row.status !== "active" && row.status !== "past_due" && row.status !== "paused" && row.status !== "cancelled") return false;
    // An ISO timestamp, as the worker that writes the table stores it. Anything else is no date.
    if (typeof row.paid_until !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(row.paid_until)) return false;
    const until = Date.parse(row.paid_until);
    if (!Number.isFinite(until)) return false;
    const longer = row.status === "past_due" ? GRACE_DAYS * DAY_MS : row.status === "active" ? RENEWAL_HOURS * HOUR_MS : 0;
    return now < until + longer;
  });
}

/** The rows of a person that could give access. `withTest` also reads the ones made with a provider's test mode. */
export async function subscriptionsOf(db: D1Database, userId: string, withTest: boolean): Promise<SubscriptionRow[]> {
  const { results } = await db
    .prepare(
      `SELECT status, paid_until FROM account_subscriptions
       WHERE user_id = ?1 AND status <> 'pending' AND paid_until IS NOT NULL AND (test = 0 OR ?2 = 1)
       ORDER BY paid_until DESC LIMIT 20`,
    )
    .bind(userId, withTest ? 1 : 0)
    .all<SubscriptionRow>();
  return results;
}

export type Admission =
  | { ok: true; userId: string }
  | { ok: false; status: 401 | 402 | 403 | 503; reason: "origin" | "signed-out" | "session-unavailable" | "other-person" | "subscription-unavailable" | "subscription-required"; error: string };

/**
 * Whether this request may reach a model, and for whom its runs are counted. The order is from what costs nothing to
 * what costs a lookup: the page it comes from, who is signed in, that the page was opened by that same person (see
 * `signedIn` in http.ts), and what they paid.
 */
export async function admitSubscriber(env: EntitlementEnv, request: Request, now: number = Date.now()): Promise<Admission> {
  if (!fromHere(env, request)) return { ok: false, status: 403, reason: "origin", error: "origin not allowed" };
  const who = await whoIs(env.ACCOUNTS, request);
  if (who.kind === "unknown") return { ok: false, status: 503, reason: "session-unavailable", error: "session lookup unavailable" };
  if (who.kind === "nobody") return { ok: false, status: 401, reason: "signed-out", error: "sign in required" };
  if (request.headers.get(PERSON_HEADER) !== who.userId) return { ok: false, status: 403, reason: "other-person", error: "another person is signed in" };
  let rows: SubscriptionRow[];
  try {
    rows = await subscriptionsOf(env.DB, who.userId, testMode(env));
  } catch (error) {
    console.error("[economy] subscription lookup failed", error instanceof Error ? error.message : error);
    return { ok: false, status: 503, reason: "subscription-unavailable", error: "subscription lookup unavailable" };
  }
  if (!hasAccess(rows, now)) return { ok: false, status: 402, reason: "subscription-required", error: "subscription required" };
  return { ok: true, userId: who.userId };
}
