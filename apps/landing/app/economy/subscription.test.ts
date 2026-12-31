// The subscription in the account page: what the worker's answers mean, and what is drawn of each. What a press does is not here.
// Run: cd apps/landing && pnpm run test:tsx -- app/economy/subscription.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";

process.env.NEXT_PUBLIC_ECONOMY_API = "/api/economy";

// The components are compiled here without the settings of the page, and then they look for React by its name.
Object.assign(globalThis, { React });
const { checkoutFrom, returnedAs, stageOf, subscriptionFailureFrom, subscriptionViewFrom, withoutReturn } = await import("./subscription-api");
const { SUBSCRIPTION_COPY, money } = await import("./subscription-copy");
const { LOOK_MS, REFRESH_LOOKS, SubscriptionCard, returnedNotice } = await import("./MySubscription");
type View = NonNullable<ReturnType<typeof subscriptionViewFrom>>;

const nothing = { subscription: null, access: false, pending: false, available: ["rebill"] };
const paid = { provider: "rebill", status: "active", paidUntil: "2027-01-30T18:49:24.217Z", amountCents: 1650000, currency: "ARS", cancelledAt: null, test: true };
const view = (body: unknown): View => {
  const read = subscriptionViewFrom(body);
  assert.ok(read);
  return read;
};
const buttons = (html: string) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/gs)].map((match) => match[1]!.replace(/<[^>]+>/g, "").trim());
const draw = (locale: "es" | "en", shown: View | null, extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(
    React.createElement(SubscriptionCard, {
      locale,
      view: shown,
      stage: shown ? stageOf(shown, extra.confirming === true) : "none",
      failure: null,
      busy: null,
      asking: false,
      looking: false,
      notice: "",
      onStart: () => {},
      onCheck: () => {},
      onAsk: () => {},
      onCancel: () => {},
      onKeep: () => {},
      ...extra,
    }),
  );

test("reads the worker's view, and takes nothing from an answer that is not one", () => {
  assert.deepEqual(view({ ...nothing, subscription: paid, access: true }), {
    subscription: { status: "active", paidUntil: paid.paidUntil, amountCents: 1650000, currency: "ARS", cancelledAt: null, test: true },
    access: true,
    pending: false,
    canStart: true,
    refreshing: false,
  });
  assert.equal(view({ ...nothing, available: [] }).canStart, false);
  // The worker is asking the provider after its answer. Only its own word for it counts, and a worker that
  // does not say it is not asking.
  assert.equal(view({ ...nothing, refreshing: true }).refreshing, true);
  assert.equal(view({ ...nothing, refreshing: "yes" }).refreshing, false);
  // A status this page has no words for is no subscription to show.
  assert.equal(view({ ...nothing, subscription: { ...paid, status: "pending" } }).subscription, null);
  assert.equal(subscriptionViewFrom(null), null);
  assert.equal(subscriptionViewFrom({ error: "not found" }), null);
});

test("goes only to an https address to pay", () => {
  assert.equal(checkoutFrom({ checkoutUrl: "https://pay.rebill.com/x/test_pl_1" }), "https://pay.rebill.com/x/test_pl_1");
  assert.equal(checkoutFrom({ checkoutUrl: "javascript:alert(1)" }), null);
  assert.equal(checkoutFrom({ checkoutUrl: "/es/cuenta" }), null);
  assert.equal(checkoutFrom({}), null);
});

test("says why the worker refused, and that a site without the routes or without a way to charge is off", () => {
  assert.equal(subscriptionFailureFrom(401, { reason: "signed-out" }), "signed-out");
  assert.equal(subscriptionFailureFrom(403, { reason: "email-unverified" }), "email-unverified");
  assert.equal(subscriptionFailureFrom(403, { reason: "other-person" }), "other-person");
  assert.equal(subscriptionFailureFrom(409, { reason: "already-subscribed" }), "already-subscribed");
  assert.equal(subscriptionFailureFrom(409, { reason: "payment-confirming" }), "payment-confirming");
  assert.equal(subscriptionFailureFrom(409, { reason: "checkout-starting" }), "checkout-starting");
  for (const locale of ["es", "en"] as const) assert.ok(SUBSCRIPTION_COPY[locale].failures["checkout-starting"].length > 0, locale);
  assert.equal(subscriptionFailureFrom(429, { reason: "rate-limit" }), "rate-limit");
  assert.equal(subscriptionFailureFrom(503, { reason: "provider-unavailable" }), "provider-unavailable");
  assert.equal(subscriptionFailureFrom(404, null), "off");
  assert.equal(subscriptionFailureFrom(404, { reason: "not-found" }), "off");
  // A body cannot name the reason that hides the block.
  assert.equal(subscriptionFailureFrom(500, { reason: "off" }), "unavailable");
  assert.equal(subscriptionFailureFrom(400, null), "generic");
});

test("reads what the provider's page added to the address, and takes only that away", () => {
  assert.equal(returnedAs("?subscription=approved"), "approved");
  assert.equal(returnedAs("?volver=%2Fes%2Feconomia&subscription=rejected"), "rejected");
  assert.equal(returnedAs("?subscription=paid"), null);
  assert.equal(returnedAs(""), null);
  assert.equal(withoutReturn({ pathname: "/es/cuenta", search: "?subscription=approved", hash: "" }), "/es/cuenta");
  assert.equal(withoutReturn({ pathname: "/es/cuenta", search: "?volver=%2Fes%2Feconomia&subscription=pending", hash: "#suscripcion" }), "/es/cuenta?volver=%2Fes%2Feconomia#suscripcion");
});

test("chooses what to show from what the table says, and believes a payment only while there is nothing that charges", () => {
  assert.equal(stageOf(view({ ...nothing, available: [] }), false), "none");
  assert.equal(stageOf(view(nothing), false), "offer");
  assert.equal(stageOf(view({ ...nothing, pending: true }), false), "resume");
  assert.equal(stageOf(view({ ...nothing, pending: true }), true), "confirming");
  assert.equal(stageOf(view({ ...nothing, subscription: paid, access: true }), true), "active");
  assert.equal(stageOf(view({ ...nothing, subscription: { ...paid, status: "past_due" }, access: true }), false), "pastDue");
  assert.equal(stageOf(view({ ...nothing, subscription: { ...paid, status: "paused" } }), false), "paused");
  assert.equal(stageOf(view({ ...nothing, subscription: { ...paid, status: "cancelled" }, access: true }), false), "ending");
  assert.equal(stageOf(view({ ...nothing, subscription: { ...paid, status: "cancelled" } }), false), "ended");
  // An address somebody wrote by hand, on a site that does not charge.
  assert.equal(stageOf(view({ ...nothing, available: [] }), true), "none");
  assert.equal(stageOf(view({ ...nothing, subscription: { ...paid, status: "cancelled" }, available: [] }), true), "ended");
});

test("writes an amount as the person reads it", () => {
  assert.match(money(1650000, "ARS", "es"), /^\$\s?16\.500$/);
  assert.match(money(1650050, "ARS", "es"), /16\.500,50$/);
  assert.match(money(1650000, "ARS", "en"), /16,500$/);
});

test("offers the subscription without saying what it costs, in both languages", () => {
  for (const locale of ["es", "en"] as const) {
    const t = SUBSCRIPTION_COPY[locale];
    const html = draw(locale, view(nothing));
    assert.deepEqual(buttons(html), [t.start]);
    assert.ok(html.includes('id="suscripcion"'));
    // Without the tags, and without the way React writes an apostrophe.
    assert.equal(/\d/.test(html.replace(/<[^>]+>|&#?\w+;/g, "")), false, "no figure before there is a subscription");
  }
});

test("shows a subscription that charges with its date and amount, and asks before it cancels", () => {
  const t = SUBSCRIPTION_COPY.es;
  const active = view({ ...nothing, subscription: paid, access: true });
  const html = draw("es", active);
  assert.ok(html.includes("30 ene 2027") || html.includes("30 de ene de 2027"), html);
  assert.match(html, /16\.500 por mes/);
  assert.ok(html.includes(t.test));
  assert.deepEqual(buttons(html), [t.cancel]);
  assert.deepEqual(buttons(draw("es", active, { asking: true })), [t.cancelYes, t.cancelNo]);
  // While it cancels, neither answer can be pressed again.
  assert.equal((draw("es", active, { asking: true, busy: "cancel" }).match(/disabled=""/g) ?? []).length, 2);
});

test("gives no button to pay again while a payment is being confirmed", () => {
  const t = SUBSCRIPTION_COPY.es;
  const pending = view({ ...nothing, pending: true });
  assert.deepEqual(buttons(draw("es", pending)), [t.resumeStart]);
  assert.deepEqual(buttons(draw("es", pending, { confirming: true, looking: true })), []);
  assert.deepEqual(buttons(draw("es", pending, { confirming: true })), [t.check]);
});

test("keeps reading until the worker can no longer be asking the provider, and stops before the worker asks again", () => {
  const reading = REFRESH_LOOKS * LOOK_MS;
  // The runtime stops what the worker does after its answer 30 seconds later (`ctx.waitUntil`).
  assert.ok(reading > 30_000, String(reading));
  // The worker asks again about a checkout a minute after it last did (`RECOVER_MS` in `billing.ts`), and says
  // `refreshing` again: reads that last that long would never stop on an open page.
  assert.ok(reading < 60_000, String(reading));
});

test("says a payment went through only when the worker shows the subscription, whatever the provider's page said", () => {
  const { returned } = SUBSCRIPTION_COPY.es;
  assert.equal(returnedNotice("approved", "active", returned), returned.approved);
  assert.equal(returnedNotice("approved", "confirming", returned), "");
  assert.equal(returnedNotice("approved", "resume", returned), "");
  // A payment that is pending is being confirmed too, and by the time it shows it is told as one that went through.
  assert.equal(returnedNotice("pending", "confirming", returned), returned.pending);
  assert.equal(returnedNotice("pending", "active", returned), returned.approved);
  assert.equal(returnedNotice("rejected", "resume", returned), returned.rejected);
  assert.equal(returnedNotice("rejected", "active", returned), "");
  assert.equal(returnedNotice(null, "offer", returned), "");
});

test("keeps what was paid in sight after a cancellation, and offers to subscribe again only once it ended", () => {
  const t = SUBSCRIPTION_COPY.es;
  const cancelled = { ...paid, status: "cancelled", cancelledAt: "2026-12-30T19:50:00.000Z" };
  const ending = draw("es", view({ ...nothing, subscription: cancelled, access: true }));
  assert.deepEqual(buttons(ending), []);
  assert.ok(ending.includes("Tenés acceso hasta el"));
  assert.deepEqual(buttons(draw("es", view({ ...nothing, subscription: cancelled }))), [t.startAgain]);
  // A site that stopped charging still shows that it ended, and offers nothing.
  assert.deepEqual(buttons(draw("es", view({ ...nothing, subscription: cancelled, available: [] }))), []);
});

test("says why nothing could be read to a person the provider's page sent back, with a way to try again", () => {
  const t = SUBSCRIPTION_COPY.es;
  const html = draw("es", null, { failure: "offline" });
  assert.ok(html.includes(t.failures.offline));
  assert.deepEqual(buttons(html), [t.retry]);
});
