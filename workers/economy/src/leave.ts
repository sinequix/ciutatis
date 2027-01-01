import type { Hono } from "hono";

import { billingFor, rebill } from "./billing-rebill.js";
import { cancelOpen, openRows, type SubscriptionEnv } from "./billing.js";
import { newRoutes, Refusal, signedIn, writesFromHere, type PersonVars } from "./http.js";
import { admitRateLimit, rateLimitHeaders } from "./rate-limit.js";
import { closeAll, type SharesEnv } from "./shares.js";

/**
 * What a person leaves behind here that the table of accounts cannot take with it. The worker that serves the
 * accounts asks this before it deletes an account, with the person's own cookie, and deletes nothing unless this
 * answers 200:
 *
 * - what they pay is stopped at Rebill. The rows of a subscription go with the account, and Rebill would go on
 *   charging a card for somebody nothing here knows. A trigger keeps the account while a row is open
 *   (`user_keep_while_charged`), so this says no first when a row is open that it cannot cancel;
 * - the numbers of their links are deleted from the bucket, which only this worker reads.
 *
 * Their saved panels, their links and their public name are rows that go with the account, and need nothing here.
 * It is safe to ask twice: the second time finds nothing open.
 *
 * A page of the site can ask this too, with the session alone, and the account may then stay. So it does nothing
 * that the person could not already do from their account, one thing at a time: cancel, and close each link. That
 * is why the runs of the models counted for a person (quota.ts) stay counted: dropping them here would be a way
 * to start the day and the month again.
 */
export interface LeaveEnv extends SubscriptionEnv, SharesEnv {}

/** A person leaves once. The rest are tries that did not get through, or somebody pressing the button of a page. */
const LEAVE_LIMIT = 10;
const LEAVE_WINDOW_MS = 10 * 60 * 1000;

export function leaveRoutes(env: LeaveEnv): Hono<PersonVars> {
  const app = newRoutes("leave");
  app.use("*", writesFromHere(env), signedIn(env));

  app.post("/", async (c) => {
    const userId = c.get("userId");
    let decision = await admitRateLimit(env.ECONOMY_DECIDE_BUDGET, "leave", userId, LEAVE_LIMIT, LEAVE_WINDOW_MS);
    // As with cancelling: nobody is kept from leaving because the counter did not answer.
    if (decision.unreachable) decision = await admitRateLimit(undefined, "leave", userId, LEAVE_LIMIT, LEAVE_WINDOW_MS);
    if (!decision.ok) throw new Refusal(429, "rate-limit", "rate limit", {}, rateLimitHeaders(decision));

    const now = new Date();
    // Until the worker is told how to charge it has no key, and cancels nothing.
    const billing = billingFor(env);
    const stillOpen = () => new Refusal(409, "subscription-open", "a subscription is still open");
    // A row of the other mode, or of a provider this worker does not speak to: somebody has to cancel it by hand.
    // It is looked for before anything is stopped at Rebill: the account would stay, and with nothing paid.
    if ((await openRows(env.DB, userId, billing)) > 0) throw stillOpen();
    const subscriptions = billing ? await cancelOpen(env.DB, billing, rebill(billing), userId, now) : 0;
    // And again after, whatever was cancelled: the table keeps the account for any row that is open.
    if ((await openRows(env.DB, userId)) > 0) throw stillOpen();
    const shares = await closeAll(env, userId, now.toISOString());
    return c.json({ left: true, subscriptions, shares });
  });

  return app;
}
