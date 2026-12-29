// The page asks the decision routes only when the build turns them on.
// A 404 or a 503 from those routes is not shown: the vocabulary already answered.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/model.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.NEXT_PUBLIC_ECONOMY_API = "/api/economy";
delete process.env.NEXT_PUBLIC_ECONOMY_DECIDE_ENABLED;

const { ASK_MODEL, DECIDE_BASE, DECIDE_ENABLED, failureOf, readerFailure } = await import("./model");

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
