import type { Context, Hono } from "hono";

import { billingFor, rebill, RebillError, type Billing, type BillingEnv, type Rebill, type RebillLink, type RebillSubscription } from "./billing-rebill.js";
import { hasAccess, testMode, type EntitlementEnv } from "./entitlement.js";
import { newRoutes, readBody, Refusal, signedIn, writesFromHere, type PersonVars } from "./http.js";
import { admitRateLimit, rateLimitHeaders, type RateLimitNamespace } from "./rate-limit.js";

/**
 * The subscription of a person: what they see of it in their account, how they start one and how they cancel it,
 * and the one way a row of `account_subscriptions` follows what the payment provider says.
 *
 * Nothing here decides that somebody paid. A row gets a paid date only from what Rebill itself answers about its
 * subscription (`follow`), asked after a notice Rebill signed (billing-webhooks.ts) or, now and then, when the
 * person looks at their account and the date passed without a notice. What a person sends starts a checkout or
 * stops the charges, and never more.
 *
 * Looking at the account never waits for Rebill: the answer is what the table says, and Rebill is asked after it
 * went out. Starting and cancelling do wait, because what they answer is what Rebill said.
 */
export interface SubscriptionEnv extends EntitlementEnv, BillingEnv {
  /** The Durable Object that counts (budget-object.ts). Without it the count is the isolate's own. */
  ECONOMY_DECIDE_BUDGET?: RateLimitNamespace;
}

export interface AccountRow {
  id: string;
  user_id: string;
  provider: string;
  checkout_ref: string | null;
  provider_subscription_id: string | null;
  status: string;
  paid_until: string | null;
  amount_cents: number | null;
  currency: string;
  test: number;
  created_at: string;
  updated_at: string;
  cancelled_at: string | null;
}

/** What was done with a notice, or with a look at Rebill. */
export type Outcome = "ignored" | "linked" | "granted" | "synced" | "cancelled" | "revoked" | "duplicate-subscription";

const COLUMNS = "id, user_id, provider, checkout_ref, provider_subscription_id, status, paid_until, amount_cents, currency, test, created_at, updated_at, cancelled_at";
/** The statuses of a subscription that charges, or that can charge again. A person has one such row at most. */
const LIVE = "('active', 'past_due', 'paused')";
/** The same, and a checkout that can still be paid: what the trigger `user_keep_while_charged` keeps a person for. */
const OPEN = "('pending', 'active', 'past_due', 'paused')";
const isLive = (status: string) => status === "active" || status === "past_due" || status === "paused";

const MAX_BODY_BYTES = 1024;
/** Checkouts a person may start in ten minutes. Each one is a call to Rebill. */
const START_LIMIT = 5;
const START_WINDOW_MS = 10 * 60 * 1000;
/**
 * Times a person may ask to cancel in ten minutes: each one is several calls to Rebill. More than somebody presses
 * who is told that Rebill did not answer, and one that goes through ends the need for another. Unlike every other
 * count here, it does not refuse when the counter cannot be reached (rate-limit.ts): a person who cannot stop a
 * charge keeps being charged. The count is then the one this worker keeps in its own memory.
 */
const CANCEL_LIMIT = 10;
const CANCEL_WINDOW_MS = 10 * 60 * 1000;
/**
 * For how long a row with no link is a checkout that another request of its owner is starting. Making the link is
 * one call to Rebill, a few seconds at most. After that the request that made the row ended without one, so nobody
 * was given an address to pay, and the row is taken away.
 */
const STARTING_MS = 60 * 1000;
/**
 * How long a person has to pay a link. After that Rebill refuses it and the next start makes another. Not less
 * than a day: Rebill takes only an expiry on a later date than today ("Date must be greater than today", seen in
 * its test mode on 2026-12-30), and a day from now is a later date whatever the time zone it counts in.
 */
const LINK_HOURS = 24;
/** A checkout nobody paid is deleted after this long: far more than a link lasts, so no late payment finds it gone. */
const ABANDONED_DAYS = 30;
/** How often Rebill is asked about a subscription whose paid date passed, when its owner looks at their account. */
const REFRESH_MS = 15 * 60 * 1000;
/**
 * How often Rebill is asked whether a checkout was paid, as its owner looks at their account. A notice says so in
 * a second or two (test mode, 2026-12-30), so the first minute is the notice's.
 */
const RECOVER_MS = 60 * 1000;
/** For how long after a checkout was started. The link lasts a day and the notices of its payment a day more. */
const RECOVER_DAYS = 7;
/** How far Rebill's clock and this worker's may be apart. */
const CLOCK_SLACK_MS = 5 * 60 * 1000;

const providerUnavailable = () => new Refusal(503, "provider-unavailable", "payment provider unavailable");
const notFound = () => new Refusal(404, "not-found", "not found");
/** Another request of the same person is starting a checkout in this moment. Asked again, they get its link. */
const starting = () => new Refusal(409, "checkout-starting", "a checkout is being started");

/** What takes work that goes on after the answer went out, or null where the runtime gives nothing for it. */
function afterAnswer(c: Context<PersonVars>): Pick<ExecutionContext, "waitUntil"> | null {
  try {
    return c.executionCtx;
  } catch {
    // Hono has none to give: a caller that passed none, as a test may.
    return null;
  }
}

/** A call to Rebill made for a person: when Rebill does not answer, the person is told so, and why stays in the log. */
async function asked<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (!(error instanceof RebillError)) throw error;
    console.error("[economy] billing", error.message);
    throw providerUnavailable();
  }
}

/** The later of two dates written the way this worker writes them. */
function later(one: string | null, other: string | null): string | null {
  if (!one || !other) return one ?? other;
  return one >= other ? one : other;
}

/**
 * What a row becomes when Rebill says this of its subscription.
 *
 * Only `active` with a date Rebill charges next gives a paid date, and the date never moves back here. A charge
 * that failed, a pause and a cancellation change the status and leave what was paid. A row that never had a paid
 * date stays as it is until there is one: `pending` gives nothing, whatever else is known.
 */
export function after(row: AccountRow, subscription: RebillSubscription, now: string): { status: string; paidUntil: string | null; cancelledAt: string | null } {
  const keep = { status: row.status, paidUntil: row.paid_until, cancelledAt: row.cancelled_at };
  switch (subscription.status) {
    case "active": {
      const paidUntil = later(row.paid_until, subscription.nextChargeDate);
      return paidUntil ? { status: "active", paidUntil, cancelledAt: null } : keep;
    }
    case "retrying":
      return row.paid_until ? { ...keep, status: "past_due" } : keep;
    case "paused":
      return row.paid_until ? { ...keep, status: "paused" } : keep;
    case "cancelled":
    case "finished":
      return { ...keep, status: "cancelled", cancelledAt: row.cancelled_at ?? now };
    default:
      // `processing`, and anything Rebill adds later: nothing is known yet.
      return keep;
  }
}

/** Stops the charges of a subscription at Rebill, unless Rebill already ended it. */
export async function stop(api: Rebill, subscription: RebillSubscription): Promise<void> {
  if (subscription.status !== "cancelled" && subscription.status !== "finished") await api.cancelSubscription(subscription.id);
}

/**
 * Makes a row say what Rebill says of its subscription. It can be done any number of times.
 *
 * A person has one subscription that charges. When this one would be the second, it is stopped at Rebill and the
 * row says so: the first keeps the access, and the log names the row so that what was charged can be given back.
 */
export async function follow(db: D1Database, api: Rebill, row: AccountRow, subscription: RebillSubscription, now = new Date()): Promise<Outcome> {
  const at = now.toISOString();
  const next = after(row, subscription, at);
  const updated = await db
    .prepare(
      `UPDATE account_subscriptions
       SET status = ?2, paid_until = ?3, cancelled_at = ?4, amount_cents = COALESCE(?5, amount_cents), currency = COALESCE(?6, currency), updated_at = ?7
       WHERE id = ?1 AND (?8 = 0 OR NOT EXISTS (
         SELECT 1 FROM account_subscriptions AS other WHERE other.user_id = ?9 AND other.test = ?10 AND other.id <> ?1 AND other.status IN ${LIVE}))
       RETURNING id`,
    )
    .bind(row.id, next.status, next.paidUntil, next.cancelledAt, subscription.amountCents, subscription.currency, at, isLive(next.status) ? 1 : 0, row.user_id, row.test)
    .first<{ id: string }>();
  if (!updated) {
    await stop(api, subscription);
    await db
      .prepare(`UPDATE account_subscriptions SET status = 'cancelled', cancelled_at = COALESCE(cancelled_at, ?2), updated_at = ?2 WHERE id = ?1`)
      .bind(row.id, at)
      .run();
    console.error(`[economy] billing: ${row.id} was a second subscription of its owner and was stopped; what it charged may have to be refunded`);
    return "duplicate-subscription";
  }
  if (next.status === "active" && row.status === "pending") return "granted";
  if (next.status === "cancelled" && row.status !== "cancelled") return "cancelled";
  return "synced";
}

/**
 * A payment was given back, or the card's owner disputed it: the charges stop and the access ends now, whatever
 * date had been paid.
 */
export async function revoke(db: D1Database, api: Rebill, row: AccountRow, subscription: RebillSubscription, now = new Date()): Promise<Outcome> {
  await stop(api, subscription);
  const at = now.toISOString();
  await db
    .prepare(
      `UPDATE account_subscriptions
       SET status = 'cancelled', paid_until = CASE WHEN paid_until > ?2 THEN ?2 ELSE paid_until END, cancelled_at = COALESCE(cancelled_at, ?2), updated_at = ?2
       WHERE id = ?1`,
    )
    .bind(row.id, at)
    .run();
  return "revoked";
}

/** The rows of this worker's environment only: one that charges for real never touches a row made with a test card. */
export function rowsOf(db: D1Database, billing: Billing) {
  const test = billing.test ? 1 : 0;
  const one = (where: string, value: string) =>
    db.prepare(`SELECT ${COLUMNS} FROM account_subscriptions WHERE provider = 'rebill' AND test = ?2 AND ${where}`).bind(value, test).first<AccountRow>();
  return {
    bySubscription: (id: string) => one("provider_subscription_id = ?1", id),
    byCheckout: (linkId: string) => one("checkout_ref = ?1", linkId),
    /** Our own id, for a subscription that carries it and that no row has yet. */
    byReference: (id: string) => one("id = ?1 AND provider_subscription_id IS NULL", id),
    /**
     * Says which subscription a checkout became. A checkout the person had given up on and paid after all is a
     * checkout again. Null when the row already has a subscription.
     */
    link: (row: AccountRow, subscriptionId: string, now: Date) =>
      db
        .prepare(
          `UPDATE account_subscriptions
           SET provider_subscription_id = ?2, status = CASE WHEN status = 'cancelled' THEN 'pending' ELSE status END,
               cancelled_at = CASE WHEN status = 'cancelled' THEN NULL ELSE cancelled_at END, updated_at = ?3
           WHERE id = ?1 AND provider_subscription_id IS NULL
           RETURNING ${COLUMNS}`,
        )
        .bind(row.id, subscriptionId, now.toISOString())
        .first<AccountRow>(),
  };
}

/**
 * Looks at Rebill for the payment of a checkout that no notice told of, and makes the row follow what it finds.
 * Null when there is nothing to find: the link is still to be paid, or no subscription carries the row's reference.
 *
 * Rebill sends a notice four times in a day and then no more, and a paid link does not say what it made. So the
 * subscriptions of the plan made while the link could be paid are read, and the one that carries the id of the row
 * (the reference its link was given, which only this worker sets) is the row's. What it says is then asked of
 * Rebill by its id, as for any notice. When Rebill does not answer, or refuses the search, this throws: whoever
 * called decides, and nothing is taken as "not paid".
 */
export async function recover(
  db: D1Database,
  billing: Billing,
  api: Rebill,
  row: AccountRow,
  now = new Date(),
  /** The link of the row, when whoever calls has just read it. */
  known?: RebillLink | null,
): Promise<{ row: AccountRow; outcome: Outcome } | null> {
  if (!row.checkout_ref || row.provider_subscription_id) return null;
  const link = known === undefined ? await api.getLink(row.checkout_ref) : known;
  // A link that one person pays once ends when it is paid. One that still takes a payment was not. One that
  // Rebill no longer has was closed by a cancellation (`closeLink`), and may have been paid a moment before.
  if (link?.status === "active") return null;
  const started = Date.parse(row.created_at);
  const id = await api.findSubscription(row.id, new Date(started - CLOCK_SLACK_MS).toISOString(), new Date(started + LINK_HOURS * 3_600_000 + CLOCK_SLACK_MS).toISOString());
  if (!id) return null;
  const subscription = await api.getSubscription(id);
  if (!subscription || subscription.planId !== billing.planId || subscription.reference !== row.id) return null;
  const rows = rowsOf(db, billing);
  // A notice that came in the meantime may have said it first.
  const linked = (await rows.link(row, subscription.id, now)) ?? (await rows.bySubscription(subscription.id));
  if (!linked || linked.id !== row.id) return null;
  console.error(`[economy] billing: ${row.id} was paid and no notice of it had come; its subscription was found at Rebill`);
  return { row: linked, outcome: await follow(db, api, linked, subscription, now) };
}

/** What a person sees of their subscription. It reads the table and nothing else. */
async function view(env: SubscriptionEnv, userId: string, now: Date) {
  const { results } = await env.DB.prepare(`SELECT ${COLUMNS} FROM account_subscriptions WHERE user_id = ?1 AND (test = 0 OR ?2 = 1) ORDER BY created_at DESC, rowid DESC LIMIT 50`)
    .bind(userId, testMode(env) ? 1 : 0)
    .all<AccountRow>();
  const paid = results.filter((row) => row.status !== "pending" && row.paid_until !== null);
  // The one that charges, or else the one that was paid for longest.
  const shown = results.find((row) => isLive(row.status)) ?? [...paid].sort((one, other) => (one.paid_until! < other.paid_until! ? 1 : -1))[0] ?? null;
  return {
    subscription: shown
      ? {
          provider: shown.provider,
          status: shown.status,
          paidUntil: shown.paid_until,
          amountCents: shown.amount_cents,
          currency: shown.currency,
          cancelledAt: shown.cancelled_at,
          test: shown.test === 1,
        }
      : null,
    access: hasAccess(paid, now.getTime()),
    /** A checkout was started and nothing says yet that it was paid. */
    pending: results.some((row) => row.status === "pending" && row.checkout_ref !== null),
    /** The ways to pay that this worker can start. */
    available: billingFor(env) ? ["rebill"] : [],
  };
}

export function subscriptionRoutes(env: SubscriptionEnv): Hono<PersonVars> {
  const app = newRoutes("subscription");
  app.use("*", writesFromHere(env), signedIn(env));

  /** How this worker charges. Until it is told how, nothing here that charges exists. */
  const charging = () => {
    const billing = billingFor(env);
    if (!billing) throw notFound();
    return { billing, api: rebill(billing), test: billing.test ? 1 : 0 };
  };

  /** A question for Rebill about one row, to be asked after the person was answered. */
  type Ask = () => Promise<unknown>;

  /**
   * A notice can be lost: Rebill sends it again three times in a day and then no more. So when the paid date of a
   * subscription passed, or a payment was being processed, Rebill is asked once in a while as its owner looks.
   * The routes that call a model never do this: they read the table.
   *
   * This picks the row and marks it, in one statement, and gives back the question. Marked before Rebill is asked:
   * two looks in the same moment do not both ask, and when Rebill does not answer the next look does not ask again
   * at once either.
   */
  async function refresh(userId: string, billing: Billing, now: Date): Promise<Ask | null> {
    const stale = await env.DB.prepare(
      `UPDATE account_subscriptions SET updated_at = ?3
       WHERE id = (
         SELECT id FROM account_subscriptions
         WHERE user_id = ?1 AND provider = 'rebill' AND test = ?2 AND provider_subscription_id IS NOT NULL
           AND status IN ('pending', 'active', 'past_due', 'paused') AND (paid_until IS NULL OR paid_until <= ?3) AND updated_at < ?4
         ORDER BY updated_at LIMIT 1)
       RETURNING ${COLUMNS}`,
    )
      .bind(userId, billing.test ? 1 : 0, now.toISOString(), new Date(now.getTime() - REFRESH_MS).toISOString())
      .first<AccountRow>();
    if (!stale) return null;
    return async () => {
      const api = rebill(billing);
      const subscription = await api.getSubscription(stale.provider_subscription_id!);
      if (subscription && subscription.planId === billing.planId) await follow(env.DB, api, stale, subscription, now);
    };
  }

  /**
   * The same for a checkout that nothing says was paid: every notice of a first payment can be lost too, and then
   * nothing would ever join the row and what was paid. Asked once a minute at most, for a week.
   */
  async function lookForPayment(userId: string, billing: Billing, now: Date): Promise<Ask | null> {
    const open = await env.DB.prepare(
      `UPDATE account_subscriptions SET updated_at = ?5
       WHERE id = (
         SELECT id FROM account_subscriptions
         WHERE user_id = ?1 AND provider = 'rebill' AND test = ?2 AND status = 'pending' AND checkout_ref IS NOT NULL AND provider_subscription_id IS NULL
           AND created_at > ?3 AND updated_at < ?4
         ORDER BY created_at DESC, rowid DESC LIMIT 1)
       RETURNING ${COLUMNS}`,
    )
      .bind(userId, billing.test ? 1 : 0, new Date(now.getTime() - RECOVER_DAYS * 86_400_000).toISOString(), new Date(now.getTime() - RECOVER_MS).toISOString(), now.toISOString())
      .first<AccountRow>();
    if (!open) return null;
    return () => recover(env.DB, billing, rebill(billing), open, now);
  }

  /**
   * What the table says, at once. When something of the person's is due a look at Rebill, Rebill is asked after
   * this answer went out, and the answer says so (`refreshing`): what Rebill says is in the table for the next
   * look, so the page looks again. Rebill can take half a minute in all, and a person who opens their account
   * does not wait for it.
   *
   * The runtime gives that work half a minute after the answer and then stops it. Work that was stopped, or that
   * failed, changed nothing that the next look does not do again: the row was marked first, and joining a payment
   * to its row and following Rebill can both be done twice.
   */
  app.get("/", async (c) => {
    const now = new Date();
    const userId = c.get("userId");
    const billing = billingFor(env);
    const failed = (error: unknown) => console.error("[economy] billing refresh", error instanceof Error ? error.message : error);
    const asks: Ask[] = [];
    if (billing) {
      for (const look of [refresh, lookForPayment]) {
        const ask = await look(userId, billing, now).catch(failed);
        if (ask) asks.push(ask);
      }
    }
    // One after the other, as the notices of Rebill are acted on.
    const askAll = async () => {
      for (const ask of asks) await ask().catch(failed);
    };
    const seen = await view(env, userId, now);
    if (asks.length === 0) return c.json({ ...seen, refreshing: false });
    const later = afterAnswer(c);
    if (later) {
      later.waitUntil(askAll());
      return c.json({ ...seen, refreshing: true });
    }
    // Nothing goes on after this answer, so Rebill is asked before it.
    await askAll();
    return c.json({ ...(await view(env, userId, now)), refreshing: false });
  });

  // Starts a checkout: the answer is the address of Rebill's page where the person pays with a card.
  app.post("/", async (c) => {
    const { billing, api, test } = charging();
    // The address the receipts go to has to be one the person reads.
    if (!c.get("emailVerified")) throw new Refusal(403, "email-unverified", "the email of the account is not verified");
    const userId = c.get("userId");
    const decision = await admitRateLimit(env.ECONOMY_DECIDE_BUDGET, "subscribe", userId, START_LIMIT, START_WINDOW_MS);
    if (!decision.ok) throw new Refusal(429, "rate-limit", "rate limit", {}, rateLimitHeaders(decision));
    const body = await readBody(c.req.raw, MAX_BODY_BYTES);
    const now = new Date();
    const at = now.toISOString();

    // Of this worker's environment: a subscription made with a test card is not in the way of a real one.
    const live = await env.DB.prepare(`SELECT id FROM account_subscriptions WHERE user_id = ?1 AND test = ?2 AND status IN ${LIVE}`).bind(userId, test).first();
    if (live) throw new Refusal(409, "already-subscribed", "there is a subscription already");

    // Somebody who asks again before paying goes back to the link they have, while Rebill still takes it.
    // There is one such row at most: the table takes no second one (`account_subscriptions_open_uq`).
    const open = await env.DB.prepare(
      `SELECT ${COLUMNS} FROM account_subscriptions
       WHERE user_id = ?1 AND provider = 'rebill' AND test = ?2 AND status = 'pending' AND provider_subscription_id IS NULL
       ORDER BY created_at DESC, rowid DESC LIMIT 1`,
    )
      .bind(userId, test)
      .first<AccountRow>();
    if (open && !open.checkout_ref) {
      // No link yet: another request of this person is making it. An older one never got it, and goes below.
      if (Date.parse(open.created_at) + STARTING_MS > now.getTime()) throw starting();
    } else if (open) {
      const link = await asked(api.getLink(open.checkout_ref!));
      if (link?.status === "active") return c.json({ checkoutUrl: link.url });
      // A link that ended may have been paid with no notice of it. Rebill is asked before another link is made:
      // another one would charge twice. When it cannot be asked, no link is made either.
      const found = await asked(recover(env.DB, billing, api, open, now, link));
      if (found) {
        const row = await env.DB.prepare(`SELECT status FROM account_subscriptions WHERE id = ?1`).bind(open.id).first<{ status: string }>();
        if (row && isLive(row.status)) throw new Refusal(409, "already-subscribed", "there is a subscription already");
        if (row?.status === "pending") throw new Refusal(409, "payment-confirming", "a payment is being confirmed");
        // What was found had ended already, and the row says so: the person starts again.
      } else {
        // A link that is paid ends then, before its time is up (Rebill's test mode, 2026-12-30). So one that ended
        // early and shows no subscription yet is taken as being paid: its notice, or the next look, will say.
        if (link && Date.parse(open.created_at) + LINK_HOURS * 3_600_000 > now.getTime()) {
          throw new Refusal(409, "payment-confirming", "a payment is being confirmed");
        }
        await env.DB.prepare(`UPDATE account_subscriptions SET status = 'cancelled', cancelled_at = ?2, updated_at = ?2 WHERE id = ?1 AND status = 'pending'`).bind(open.id, at).run();
      }
    }

    // The row first: its id is the reference Rebill is given, and a notice finds it by the link that follows.
    const id = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        `DELETE FROM account_subscriptions WHERE user_id = ?1 AND provider_subscription_id IS NULL AND status IN ('pending', 'cancelled') AND created_at < ?2`,
      ).bind(userId, new Date(now.getTime() - ABANDONED_DAYS * 86_400_000).toISOString()),
      // A row that never got its link: nobody has an address to pay it, and left there it would be the one
      // checkout its owner may have.
      env.DB.prepare(
        `DELETE FROM account_subscriptions WHERE user_id = ?1 AND test = ?2 AND status = 'pending' AND checkout_ref IS NULL AND provider_subscription_id IS NULL AND created_at <= ?3`,
      ).bind(userId, test, new Date(now.getTime() - STARTING_MS).toISOString()),
    ]);
    // Two requests that come in the same moment both found no checkout above. The table takes the row of one
    // (`account_subscriptions_open_uq`), and the other makes no link: a person who paid two would be charged twice.
    const written = await env.DB.prepare(
      `INSERT INTO account_subscriptions (id, user_id, provider, status, test, created_at, updated_at) VALUES (?1, ?2, 'rebill', 'pending', ?3, ?4, ?4)
       ON CONFLICT DO NOTHING RETURNING id`,
    )
      .bind(id, userId, test, at)
      .first<{ id: string }>();
    if (!written) throw starting();
    let link;
    try {
      link = await asked(
        api.createLink({
          reference: id,
          email: c.get("email"),
          returnUrl: returnUrl(env, c.req.raw, body.locale),
          expiresAt: new Date(now.getTime() + LINK_HOURS * 3_600_000).toISOString(),
        }),
      );
    } catch (error) {
      // No link, so nothing to pay: the row would only be in the way.
      await env.DB.prepare(`DELETE FROM account_subscriptions WHERE id = ?1 AND status = 'pending' AND provider_subscription_id IS NULL`).bind(id).run();
      throw error;
    }
    const kept = await env.DB.prepare(`UPDATE account_subscriptions SET checkout_ref = ?2, updated_at = ?3 WHERE id = ?1 RETURNING id`).bind(id, link.id, at).first<{ id: string }>();
    // The row is gone: this request took so long that another one took its row for one that never got a link.
    // What is paid through a link with no row gives nothing, so nobody is sent to this one.
    if (!kept) throw starting();
    return c.json({ checkoutUrl: link.url }, 201);
  });

  // Stops the charges. What was paid stays: the access lasts until the date that was paid.
  app.post("/cancel", async (c) => {
    const { billing, api } = charging();
    const userId = c.get("userId");
    let decision = await admitRateLimit(env.ECONOMY_DECIDE_BUDGET, "unsubscribe", userId, CANCEL_LIMIT, CANCEL_WINDOW_MS);
    // The counter did not answer. Nobody is kept from cancelling for that: this worker counts by itself meanwhile.
    if (decision.unreachable) decision = await admitRateLimit(undefined, "unsubscribe", userId, CANCEL_LIMIT, CANCEL_WINDOW_MS);
    if (!decision.ok) throw new Refusal(429, "rate-limit", "rate limit", {}, rateLimitHeaders(decision));
    const now = new Date();
    if ((await cancelOpen(env.DB, billing, api, userId, now)) === 0) throw notFound();
    return c.json(await view(env, userId, now));
  });

  return app;
}

/**
 * Stops at Rebill everything a person pays or could still pay in this mode, and only then says so in the table.
 * It gives back how many rows it closed: none when the person had nothing open. It is what cancelling does, and
 * what leaving does before the account goes (leave.ts).
 */
export async function cancelOpen(db: D1Database, billing: Billing, api: Rebill, userId: string, now: Date): Promise<number> {
  const at = now.toISOString();
  const { results } = await db
    .prepare(`SELECT ${COLUMNS} FROM account_subscriptions WHERE user_id = ?1 AND provider = 'rebill' AND test = ?2 AND status IN ${OPEN}`)
    .bind(userId, billing.test ? 1 : 0)
    .all<AccountRow>();
  if (results.length === 0) return 0;
  // Rebill first: a row that says cancelled while Rebill keeps charging would be a lie the person pays for.
  // A checkout may have been paid with no notice of it, and then Rebill would go on charging a row that says
  // cancelled. So it is looked for before anything is stopped, and the row gets what was paid.
  const toStop: string[] = [];
  for (const row of results) {
    if (row.provider_subscription_id) {
      toStop.push(row.provider_subscription_id);
    } else if (row.checkout_ref) {
      const link = await asked(api.getLink(row.checkout_ref));
      // A link that still takes a payment is closed, or the person could pay it after cancelling, and with no
      // notice of that payment nobody would look for it: a cancelled row is not looked at again.
      const open = link?.status === "active";
      if (open) await asked(api.closeLink(row.checkout_ref));
      // Then Rebill is asked once for a payment: one may have come in the moment before the link was closed.
      const found = await asked(recover(db, billing, api, row, now, open ? null : link));
      if (found?.row.provider_subscription_id) toStop.push(found.row.provider_subscription_id);
      // As when another link is asked for: a link that ended by itself before its day was paid, and Rebill does
      // not show its subscription yet. Cancelled now, that row would never be looked for again.
      else if (link && !open && Date.parse(row.created_at) + LINK_HOURS * 3_600_000 > now.getTime()) {
        throw new Refusal(409, "payment-confirming", "a payment is being confirmed");
      }
    }
  }
  for (const subscriptionId of toStop) {
    const subscription = await asked(api.getSubscription(subscriptionId));
    if (subscription) await asked(stop(api, subscription));
  }
  await db.batch(
    results.map((row) => db.prepare(`UPDATE account_subscriptions SET status = 'cancelled', cancelled_at = COALESCE(cancelled_at, ?2), updated_at = ?2 WHERE id = ?1`).bind(row.id, at)),
  );
  return results.length;
}

/**
 * How many rows of a person charge them or can still be paid, and that `cancelOpen` would not close: the ones of a
 * provider this worker does not speak to, or of the other mode. Without `billing` the worker cancels nothing, and
 * it is every open row: the ones the table keeps a person for.
 */
export async function openRows(db: D1Database, userId: string, billing: Billing | null = null): Promise<number> {
  const row = billing
    ? await db
        .prepare(`SELECT COUNT(*) AS rows FROM account_subscriptions WHERE user_id = ?1 AND status IN ${OPEN} AND NOT (provider = 'rebill' AND test = ?2)`)
        .bind(userId, billing.test ? 1 : 0)
        .first<{ rows: number }>()
    : await db.prepare(`SELECT COUNT(*) AS rows FROM account_subscriptions WHERE user_id = ?1 AND status IN ${OPEN}`).bind(userId).first<{ rows: number }>();
  return row?.rows ?? 0;
}

/** The account page the person comes back to. Rebill takes no address of this machine, so a local worker says another. */
function returnUrl(env: SubscriptionEnv, request: Request, locale: unknown): string {
  let origin = new URL(request.url).origin;
  const configured = env.BILLING_RETURN_ORIGIN?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:") origin = url.origin;
    } catch {
      // Not an address: the one the person asked from stands.
    }
  }
  return `${origin}${locale === "en" ? "/account" : "/es/cuenta"}`;
}
