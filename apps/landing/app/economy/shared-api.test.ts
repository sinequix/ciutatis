// What the page of a published panel asks for, and which of its calls carry the session.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/shared-api.test.ts
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { PERSON_HEADER } from "@ciutatis/economy";

process.env.NEXT_PUBLIC_ECONOMY_API = "/api/economy";
const { readShared, readSharedData, reportShared } = await import("./shared-api");
const ID = "0123456789";

afterEach(() => mock.restoreAll());

test("a report says apart that it went, that there were too many, that nobody could say who sent it, and that it could not be sent", async () => {
  let answer: () => Response = () => new Response("{}");
  mock.method(globalThis, "fetch", async () => answer());
  const unknown = JSON.stringify({ error: "session lookup unavailable", reason: "session-unavailable" });
  for (const [status, text, expected] of [[200, "{}", "sent"], [429, "{}", "wait"], [400, "{}", "failed"], [404, "{}", "failed"], [503, "<html>", "failed"], [503, unknown, "unsure"]] as const) {
    answer = () => new Response(text, { status });
    assert.equal(await reportShared(ID, "spam"), expected, `${status} ${text}`);
  }
  answer = () => {
    throw new TypeError("offline");
  };
  assert.equal(await reportShared(ID, "spam"), "failed");
});

test("a report carries the session, and what is read of a published panel does not", async () => {
  const sent: unknown[] = [];
  mock.method(globalThis, "fetch", async (url: string, init: RequestInit = {}) => {
    sent.push([init.method ?? "GET", url, init.credentials, new Headers(init.headers).has(PERSON_HEADER), init.body]);
    return new Response("{}", { status: 404 });
  });
  await readShared(ID);
  await readSharedData(ID);
  await reportShared(ID, "spam");
  assert.deepEqual(sent, [
    ["GET", `/api/economy/shares/${ID}`, "omit", false, undefined],
    ["GET", `/api/economy/shares/${ID}/data`, "omit", false, undefined],
    // The page does not know who is signed in, so it does not say it.
    ["POST", `/api/economy/shares/${ID}/report`, "same-origin", false, '{"reason":"spam"}'],
  ]);
});
