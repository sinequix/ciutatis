// The page asks the decision routes only when the build turns them on.
// A 404 or a 503 from those routes is not shown: the vocabulary already answered.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/model.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.NEXT_PUBLIC_ECONOMY_API = "/api/economy";
delete process.env.NEXT_PUBLIC_ECONOMY_DECIDE_ENABLED;

const { ASK_MODEL, DECIDE_BASE, DECIDE_ENABLED, failureOf, failureStep, mainFailure, modelFor, readerFailure } = await import("./model");
type Failure = ReturnType<typeof failureOf>;

test("the published build keeps the economy API and leaves the decision routes off", () => {
  assert.equal(DECIDE_BASE, "/api/economy");
  assert.equal(DECIDE_ENABLED, false);
  assert.equal(ASK_MODEL, false);
});

test("a model that is off or that answers 503 is not a failure the reader sees", () => {
  assert.equal(failureOf(404, null), "off");
  assert.equal(failureOf(503, { error: "model failed" }), "unavailable");
  assert.equal(readerFailure("off"), undefined);
  assert.equal(readerFailure("unavailable"), undefined);
  assert.equal(readerFailure("timeout"), "timeout");
  assert.equal(readerFailure(undefined), undefined);
});

test("the paid gate's refusals are told to the reader, each with what they can do about it", () => {
  assert.equal(failureOf(401, { error: "sign in required", reason: "signed-out" }), "signedOut");
  assert.equal(failureOf(402, { error: "subscription required", reason: "subscription-required" }), "subscription");
  assert.equal(failureOf(429, { error: "user limit", reason: "user-quota", period: "month" }), "quotaMonth");
  assert.equal(failureOf(429, { error: "user limit", reason: "user-quota", period: "day" }), "quotaDay");
  assert.equal(failureOf(429, { error: "daily limit", reason: "daily-cap" }), "dailyCap");
  assert.equal(failureOf(429, { error: "rate limit", reason: "rate-limit" }), "rateLimit");
  // Something in front of the worker answered, or the session is another person's: not for the reader.
  assert.equal(failureOf(401, null), "unavailable");
  assert.equal(failureOf(403, { reason: "other-person" }), "unavailable");
  assert.equal(failureOf(503, { reason: "subscription-unavailable" }), "unavailable");
  for (const failure of ["signedOut", "subscription", "quotaMonth", "quotaDay"] as const) assert.equal(readerFailure(failure), failure);
  assert.equal(failureStep("signedOut"), "signIn");
  assert.equal(failureStep("subscription"), "subscribe");
  assert.equal(failureStep("quotaDay"), undefined);
  // Being signed out matters more to the reader than a limit they would meet after it.
  assert.equal(mainFailure(new Set<Failure>(["rateLimit", "signedOut"])), "signedOut");
});

test("the model is asked with the session and for the person on the page, and not again once the gate said no", async () => {
  const sent: { url: string; person: string | null; credentials: unknown }[] = [];
  let answer = () => new Response(JSON.stringify({ error: "subscription required", reason: "subscription-required" }), { status: 402 });
  Object.assign(globalThis, {
    window: globalThis,
    fetch: async (url: string, init: RequestInit) => {
      sent.push({ url, person: new Headers(init.headers).get("x-ciutatis-person"), credentials: init.credentials });
      return answer();
    },
  });
  const heard: Failure[] = [];
  const ana = modelFor("ana", (failure) => heard.push(failure));
  assert.equal(await ana.decide("dólar", undefined), null);
  assert.deepEqual(sent, [{ url: "/api/economy/decide", person: "ana", credentials: "same-origin" }]);
  // The other questions of the same message, and the next message: read here, and still told why.
  assert.equal(await ana.shape("dólar"), null);
  assert.equal(await modelFor("ana", (failure) => heard.push(failure)).decide("inflación", undefined), null);
  assert.equal(sent.length, 1);
  assert.deepEqual(heard, ["subscription", "subscription", "subscription"]);

  // Somebody else on the page is asked for: what the gate said of one person is not said of another.
  answer = () => new Response(JSON.stringify({ shape: null }), { status: 200 });
  await modelFor("beto", (failure) => heard.push(failure)).shape("dólar");
  await modelFor(null, (failure) => heard.push(failure)).shape("dólar");
  assert.deepEqual(sent.slice(1), [
    { url: "/api/economy/decide/shape", person: "beto", credentials: "same-origin" },
    { url: "/api/economy/decide/shape", person: null, credentials: "same-origin" },
  ]);
  assert.equal(heard.length, 3);
});
