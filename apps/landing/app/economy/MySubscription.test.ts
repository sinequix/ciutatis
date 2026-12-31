// The block of the account page as it runs: how it reads again by itself after the worker said it was asking the
// provider (`refreshing`). The worker here answers as a site that does not charge, so the block draws nothing and
// what React needs of a document is the few lines of `container`. The reads do not depend on what is drawn.
// Not run here: the reads while a payment is being confirmed. That stage draws, and nothing here is a document.
// Run: cd apps/landing && pnpm run test:tsx -- app/economy/MySubscription.test.ts
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { PERSON_HEADER } from "@ciutatis/economy";
import { act, createElement } from "react";

process.env.NEXT_PUBLIC_ECONOMY_API = "/api/economy";

/** Whether the worker says it is asking the provider, answer by answer. Past the last one, it does not. */
let asking: boolean[] = [];
let reads: { what: string; person: string | null }[] = [];
let unmount: () => Promise<void> = async () => {};

beforeEach(() => {
  // Before `window` is made, so that the page's clock is this one.
  mock.timers.enable({ apis: ["setTimeout"] });
  asking = [];
  reads = [];
  const page = Object.assign(new EventTarget(), { setTimeout, clearTimeout, location: { search: "", hash: "" }, HTMLIFrameElement: class {} });
  const document = Object.assign(new EventTarget(), { nodeType: 9, visibilityState: "visible", activeElement: null, defaultView: page });
  Object.assign(globalThis, { window: page, document, IS_REACT_ACT_ENVIRONMENT: true });
  mock.method(globalThis, "fetch", async (url: string, init: RequestInit = {}) => {
    const refreshing = asking[reads.length] === true;
    reads.push({ what: `${init.method} ${url}`, person: new Headers(init.headers).get(PERSON_HEADER) });
    return Response.json({ subscription: null, access: false, pending: false, available: [], refreshing });
  });
});
afterEach(async () => {
  await unmount();
  unmount = async () => {};
  mock.timers.reset();
  mock.restoreAll();
  for (const key of ["window", "document", "IS_REACT_ACT_ENVIRONMENT"]) Reflect.deleteProperty(globalThis, key);
});

/** The answers that are on their way arrive, and the page takes them. */
const breathe = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((done) => setImmediate(done));
};
/** Time goes by on the page. */
const pass = (ms: number) =>
  act(async () => {
    mock.timers.tick(ms);
    await breathe();
  });

/** The account page of Ana with the block on it, after its first read. */
async function open() {
  const { LOOK_MS, REFRESH_LOOKS, MySubscription } = await import("./MySubscription");
  const { SAVING } = await import("./saved-api");
  // On a site without accounts the block asks nothing, and every count below would be of something else.
  assert.equal(SAVING, true, "the site of this test has accounts");
  const { createRoot } = await import("react-dom/client");
  const container = Object.assign(new EventTarget(), { nodeType: 1, nodeName: "DIV", tagName: "DIV", namespaceURI: "http://www.w3.org/1999/xhtml", ownerDocument: document, textContent: "" });
  const root = createRoot(container as unknown as Element);
  unmount = () => act(async () => root.unmount());
  await act(async () => {
    root.render(createElement(MySubscription, { locale: "es", person: "ana", onOtherPerson: () => {} }));
    await breathe();
  });
  return { LOOK_MS, REFRESH_LOOKS };
}

test("asks for the subscription of the person once when the worker is not asking the provider", async () => {
  await open();
  assert.deepEqual(reads, [{ what: "GET /api/economy/me/subscription", person: "ana" }]);
  await pass(120_000);
  assert.equal(reads.length, 1);
});

test("reads again every few seconds after the worker said it was asking the provider, whatever the later answers say, and then stops", async () => {
  asking = [true];
  const { LOOK_MS, REFRESH_LOOKS } = await open();
  assert.equal(reads.length, 1);
  for (let look = 1; look <= REFRESH_LOOKS; look += 1) {
    // Not before its time.
    await pass(LOOK_MS - 1);
    assert.equal(reads.length, look, `before look ${look}`);
    await pass(1);
    assert.equal(reads.length, look + 1, `look ${look}`);
  }
  assert.ok(reads.every((read) => read.what === "GET /api/economy/me/subscription" && read.person === "ana"));
  // The worker can no longer be asking: the page leaves it there. One look at a time: the next read is set only
  // after an answer came, so one long step would show a single read of a page that never stops.
  for (let more = 0; more < 24; more += 1) await pass(LOOK_MS);
  assert.equal(reads.length, 1 + REFRESH_LOOKS);
});

test("starts the count again when a later answer says the worker is asking the provider again", async () => {
  // The fourth answer: the third read after the first.
  asking = [true, false, false, true];
  const { LOOK_MS, REFRESH_LOOKS } = await open();
  for (let more = 0; more < 40; more += 1) await pass(LOOK_MS);
  assert.equal(reads.length, 1 + 3 + REFRESH_LOOKS);
});

test("reads no more once the block has left the page", async () => {
  asking = [true];
  const { LOOK_MS } = await open();
  await pass(LOOK_MS);
  assert.equal(reads.length, 2);
  await unmount();
  unmount = async () => {};
  mock.timers.tick(LOOK_MS * 20);
  await breathe();
  assert.equal(reads.length, 2);
});
