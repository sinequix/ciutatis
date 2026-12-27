// What the page waits for before it draws, with an account that is quick, slow or does not answer. The clock is the test's.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/opening.test.ts
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import type { DashboardState } from "@ciutatis/economy";
import { SHELF_KEY } from "./saved";
import { panelRules } from "./views";

process.env.NEXT_PUBLIC_ECONOMY_API = "/api/economy";
const { openAtStart } = await import("./useSavedPanels");
/** The longest a reader looks at an empty page because of the account. */
const AT_MOST = 1_500;

const TODAY = "2026-12-18";
const rules = panelRules(() => true, { from: "2003-01-01", to: TODAY });
const state: DashboardState = { version: 1, range: { from: "2021-01-01", to: TODAY }, compare: null, widgets: rules.widgetsOf("fx").slice(0, 3) };
const ID = "0b8f6c1e-0000-4000-8000-000000000001";
const panel = { id: ID,title: "Reservas", note: "", followLatest: false, widgets: 3, createdAt: "v1", updatedAt: "v1", state };
const shelf = JSON.stringify({ version: 1, owners: { ana: { open: { id: ID,title: "Reservas", updatedAt: "v1" }, asked: true, copies: {} } } });

/** The storage of the browser, and how long the session and the panel take. Never, when it is not a number. */
let stored: string | null = null;
let takes = { session: 0, panel: 0 };

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(globalThis, { window: { setTimeout, clearTimeout, localStorage: { getItem: (key: string) => (key === SHELF_KEY ? stored : null) } } });
  mock.method(globalThis, "fetch", (url: string, init: RequestInit) => {
    const session = String(url).endsWith("/session");
    return new Promise((resolve, reject) => {
      init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      const ms = session ? takes.session : takes.panel;
      if (Number.isFinite(ms)) setTimeout(() => resolve(Response.json(session ? { user: { id: "ana", name: "Ana", email: "ana@example.com" } } : { panel, dropped: null })), ms);
    });
  });
});
afterEach(() => {
  mock.timers.reset();
  mock.restoreAll();
  Reflect.deleteProperty(globalThis, "window");
});

const breathe = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((done) => setImmediate(done));
};
/** Lets the clock go on, a little at a time, as the answers come one after the other. */
async function pass(ms: number) {
  for (let gone = 0; gone < ms; gone += 100) {
    mock.timers.tick(100);
    await breathe();
  }
}
/** What the page starts with, or undefined while it still waits. */
function start(search = "", shared = false) {
  const now: { opening?: Awaited<ReturnType<typeof openAtStart>> } = {};
  void openAtStart({ search, shared, rules, today: TODAY }).then((opening) => (now.opening = opening));
  return now;
}

test("a page with nothing of the account to open does not wait for it", async () => {
  takes = { session: Number.NaN, panel: Number.NaN };
  stored = null;
  const now = start();
  await breathe();
  assert.ok(now.opening && !now.opening.panel && !now.opening.late);
  // Nor one with a shared panel or a view in the address, whatever was open the last time.
  stored = shelf;
  for (const at of [start("", true), start("?vista=deuda"), start("?desde=2020-01-01")]) {
    await breathe();
    assert.ok(at.opening && !at.opening.late);
  }
});

test("an account that answers in time opens the panel first, and nothing else is drawn before", async () => {
  takes = { session: 200, panel: 300 };
  stored = shelf;
  const now = start();
  await pass(400);
  assert.ok(!("opening" in now));
  await pass(300);
  assert.equal(now.opening?.panel?.id, ID);
  assert.ok(!now.opening.late);
});

test("an account that is slow does not keep the page waiting, and its panel comes after", async () => {
  takes = { session: 2_000, panel: 1_000 };
  stored = shelf;
  const now = start(`?guardado=${ID}`);
  await pass(AT_MOST);
  assert.ok(now.opening, "the page still waits");
  assert.equal(now.opening.panel, null);
  assert.equal(now.opening.late?.id, ID);
  let found: Awaited<ReturnType<typeof openAtStart>> | undefined;
  void now.opening.late?.found.then((opening) => (found = opening));
  await pass(3_000);
  assert.equal(found?.panel?.title, "Reservas");
});

test("an account that never answers does not keep the page waiting, and in the end it is said", async () => {
  takes = { session: Number.NaN, panel: Number.NaN };
  stored = shelf;
  const now = start(`?guardado=${ID}`);
  await pass(AT_MOST);
  assert.ok(now.opening, "the page still waits");
  let found: Awaited<ReturnType<typeof openAtStart>> | undefined;
  void now.opening.late?.found.then((opening) => (found = opening));
  await pass(20_000);
  assert.deepEqual(found?.notOpened, { id: ID, title: "", why: "unavailable" });
});
