import type { Hono } from "hono";

import { billingFor, rebill, signedByRebill, type Billing, type Rebill, type RebillPayment, type RebillSubscription } from "./billing-rebill.js";
import { follow, revoke, rowsOf, stop, type Outcome, type SubscriptionEnv } from "./billing.js";
import { newRoutes, parseBody, readBytes, Refusal, type PersonVars } from "./http.js";

/**
 * What Rebill tells this worker: a payment was made or changed, a subscription was made or changed.
 *
 * A notice is a reason to look, and nothing in it is believed. It has to carry Rebill's signature of its own bytes,
 * and then only the name of the event and the ids are read from it: what the payment and the subscription are is
 * asked of Rebill, with the key. So a notice somebody kept and sends again, or one that says more than happened,
 * changes nothing that Rebill would not say itself.
 *
 * Each notice is acted on once (`billing_events`), and it is written down after acting, not before: when Rebill or
 * the database fails halfway, the answer is an error and Rebill sends the notice again. Everything done here can be
 * done twice. A notice about something that is not this worker's gets a 200 and is left alone, so Rebill stops
 * sending it.
 *
 * Rebill makes the payment of a renewal a moment before its subscription says when it charges next (a quarter of a
 * second in its test mode, 2026-12-30). A notice read in between would find the old date and be done with. So an
 * approved payment that its subscription does not show yet is waited for once, and after that the answer is an
 * error: Rebill sends the notice again in five minutes, in an hour and in a day.
 */

/** Far more than a notice weighs. Rebill's are a few thousand bytes. */
const MAX_NOTICE_BYTES = 256 * 1024;
const EVENT_DAYS = 90;
/** How long a payment is given to show in its subscription. Rebill waits nine seconds for the answer to a notice. */
const CATCH_UP_MS = 1000;
/** The payment and the charge it shows as are written a moment apart. A minute is far more than that moment. */
const SAME_CHARGE_MS = 60_000;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Whether a subscription has yet to show a payment that was approved: its last charge is older than the payment.
 * When Rebill gives either date in no way that can be read, nothing is known and the subscription is believed.
 */
function behind(payment: RebillPayment, subscription: RebillSubscription, paidUntil: string | null): boolean {
  if (payment.status !== "approved" || !payment.createdAt || !subscription.lastChargeDate) return false;
  if (subscription.status !== "active" && subscription.status !== "retrying") return false;
  // A next charge later than what the row has is a renewal that shows, whatever Rebill writes as the time of the
  // charge. That time was seen once, on a renewal forced in test mode: alone it could refuse every renewal.
  if (paidUntil && subscription.nextChargeDate && Date.parse(subscription.nextChargeDate) > Date.parse(paidUntil)) return false;
  return Date.parse(payment.createdAt) - Date.parse(subscription.lastChargeDate) > SAME_CHARGE_MS;
}

interface Acted {
  outcome: Outcome;
  /** Rebill's id of the payment or subscription the notice was about. */
  objectId: string | null;
  /** Our row, when it was about one. */
  rowId: string | null;
}

const object = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
/** An id of Rebill's as it comes in a notice, or null: letters, digits, `_` and `-`. */
const idOf = (value: unknown): string | null => (typeof value === "string" && /^[\w-]{1,120}$/.test(value) ? value : null);

export function billingWebhookRoutes(env: SubscriptionEnv): Hono<PersonVars> {
  const app = newRoutes("billing notices");

  app.post("/rebill", async (c) => {
    const billing = billingFor(env);
    if (!billing) throw new Refusal(404, "not-found", "not found");
    const bytes = await readBytes(c.req.raw, MAX_NOTICE_BYTES);
    // Before anything in it is read: these bytes are Rebill's or they are nobody's.
    if (!(await signedByRebill(billing.webhookSecret, bytes, c.req.header("x-rebill-signature")))) {
      return c.json({ error: "signature required", reason: "signature" }, 401);
    }
    const notice = parseBody(bytes);
    const webhook = object(notice.webhook);
    const event = typeof webhook.event === "string" && webhook.event.length > 0 && webhook.event.length <= 80 ? webhook.event : null;
    // The id of the notice. Every retry of one notice carries the same one.
    const logId = idOf(webhook.logId);
    if (!event || !logId) throw new Refusal(400, "invalid", "not a notice");

    const seen = await env.DB.prepare(`SELECT 1 AS seen FROM billing_events WHERE provider = 'rebill' AND event_id = ?1`).bind(logId).first();
    if (seen) return c.json({ ok: true, outcome: "duplicate" });

    const now = new Date();
    const acted = await act(env.DB, billing, rebill(billing), event, object(notice.data), now);
    await env.DB.batch([
      env.DB.prepare(
        `INSERT OR IGNORE INTO billing_events (provider, event_id, event, object_id, subscription_id, outcome, processed_at) VALUES ('rebill', ?1, ?2, ?3, ?4, ?5, ?6)`,
      ).bind(logId, event, acted.objectId, acted.rowId, acted.outcome, now.toISOString()),
      env.DB.prepare(`DELETE FROM billing_events WHERE processed_at < ?1`).bind(new Date(now.getTime() - EVENT_DAYS * 86_400_000).toISOString()),
    ]);
    return c.json({ ok: true, outcome: acted.outcome });
  });

  return app;
}

async function act(db: D1Database, billing: Billing, api: Rebill, event: string, data: Record<string, unknown>, now: Date): Promise<Acted> {
  const rows = rowsOf(db, billing);
  const ignored = (objectId: string | null = null): Acted => ({ outcome: "ignored", objectId, rowId: null });

  if (event === "payment.created" || event === "payment.updated") {
    // `payment.created` brings the whole payment, `payment.updated` only its id.
    const paymentId = idOf(object(data.payment).id) ?? idOf(data.id);
    if (!paymentId || !api.owns(paymentId)) return ignored(paymentId);
    const payment = await api.getPayment(paymentId);
    // A payment that is not of a subscription is not of ours: this worker sells nothing else.
    if (!payment?.subscriptionId) return ignored(paymentId);
    let subscription = await api.getSubscription(payment.subscriptionId);
    // The organization may sell other plans. Theirs are not this worker's business.
    if (!subscription || subscription.planId !== billing.planId) return ignored(paymentId);

    let row = await rows.bySubscription(subscription.id);
    let linked = false;
    if (!row) {
      // The first notice of a subscription: only this one says which link was paid, so whose it is is kept now,
      // whatever the payment came to. The notices that follow bring an id and nothing else.
      const linkId = idOf(data.paymentLinkId);
      const checkout = (linkId ? await rows.byCheckout(linkId) : null) ?? (subscription.reference ? await rows.byReference(subscription.reference) : null);
      if (!checkout) return ignored(paymentId);
      if (checkout.provider_subscription_id === subscription.id) {
        // Joined in this very moment by a look at Rebill (billing.ts, `recover`): the same payment, not a second.
        row = checkout;
      } else if (checkout.provider_subscription_id) {
        // One link, paid twice. The first payment has the row.
        await stop(api, subscription);
        console.error(`[economy] billing: the link of ${checkout.id} was paid a second time and that subscription was stopped; what it charged may have to be refunded`);
        return { outcome: "duplicate-subscription", objectId: paymentId, rowId: checkout.id };
      } else {
        row = (await rows.link(checkout, subscription.id, now)) ?? (await rows.bySubscription(subscription.id));
        if (!row) return ignored(paymentId);
        linked = true;
      }
    }
    if (payment.status === "refunded" || payment.status === "chargeback") {
      return { outcome: await revoke(db, api, row, subscription, now), objectId: paymentId, rowId: row.id };
    }
    if (behind(payment, subscription, row.paid_until)) {
      await pause(CATCH_UP_MS);
      const again = await api.getSubscription(subscription.id);
      if (!again || behind(payment, again, row.paid_until)) {
        console.error(`[economy] billing: a payment of ${row.id} is approved and its subscription does not show it yet; Rebill is asked for the notice again`);
        throw new Refusal(503, "not-yet", "the subscription does not show this payment yet");
      }
      subscription = again;
    }
    const outcome = await follow(db, api, row, subscription, now);
    return { outcome: linked && outcome === "synced" ? "linked" : outcome, objectId: paymentId, rowId: row.id };
  }

  if (event === "subscription.created" || event === "subscription.updated") {
    // `subscription.created` brings the subscription inside, `subscription.updated` its id.
    const subscriptionId = idOf(data.id) ?? idOf(object(data.subscription).id);
    if (!subscriptionId || !api.owns(subscriptionId)) return ignored(subscriptionId);
    const subscription = await api.getSubscription(subscriptionId);
    if (!subscription || subscription.planId !== billing.planId) return ignored(subscriptionId);
    let row = await rows.bySubscription(subscription.id);
    let linked = false;
    if (!row && subscription.reference) {
      // The notice of its first payment was lost, and the subscription says whose it is by itself.
      const checkout = await rows.byReference(subscription.reference);
      row = checkout ? await rows.link(checkout, subscription.id, now) : null;
      linked = row !== null;
    }
    if (!row) return ignored(subscriptionId);
    const outcome = await follow(db, api, row, subscription, now);
    return { outcome: linked && outcome === "synced" ? "linked" : outcome, objectId: subscriptionId, rowId: row.id };
  }

  // A renewal that is coming, a payout, and whatever Rebill adds later.
  return ignored();
}
