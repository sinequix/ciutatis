// The hook itself, with its reducer: who the page is of, when the browser cannot store anything, and a panel that comes late.
// It draws nothing, so what React needs of a document is the few lines of `container`.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/useSavedPanels.test.ts
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { PERSON_HEADER, type DashboardState } from "@ciutatis/economy";
import { act, createElement, useReducer } from "react";
import { DRAFT_KEY, SHELF_KEY, type OpenSaved } from "./saved";
import { SAVED_COPY } from "./saved-copy";
import { panelHistoryReducer, panelRules } from "./views";
import type { Opening, SavedPanels } from "./useSavedPanels";

process.env.NEXT_PUBLIC_ECONOMY_API = "/api/economy";

const TODAY = "2026-12-18";
const rules = panelRules(() => true, { from: "2003-01-01", to: TODAY });
const state: DashboardState = { version: 1, range: { from: "2021-01-01", to: TODAY }, compare: null, widgets: rules.widgetsOf("fx").slice(0, 3) };
const ID = "0b8f6c1e-0000-4000-8000-000000000001";
const saved: OpenSaved = { id: ID, title: "Reservas de Ana", note: "", followLatest: false, updatedAt: "v1", saved: state, work: state, newer: null };
const t = SAVED_COPY.es;

let page: EventTarget & { localStorage: Storage };
let store: Map<string, string>;
/** The browser has no place left, or does not let the page write. */
let full = false;
let here: string | null = null;
let requests: { what: string; person: string | null }[] = [];
let unmount = () => {};

const session = (id: string | null) => ({ known: true as const, user: id ? { id, name: id, email: `${id}@example.com`, emailVerified: true } : null });

beforeEach(() => {
  store = new Map();
  full = false;
  requests = [];
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error("QuotaExceededError");
      store.set(key, value);
    },
    removeItem: (key: string) => void store.delete(key),
  };
  page = Object.assign(new EventTarget(), { setTimeout, clearTimeout, localStorage, HTMLIFrameElement: class {} }) as unknown as typeof page;
  const document = Object.assign(new EventTarget(), { nodeType: 9, visibilityState: "visible", activeElement: null, defaultView: page });
  Object.assign(globalThis, { window: page, document, IS_REACT_ACT_ENVIRONMENT: true });
  mock.method(globalThis, "fetch", async (url: string, init: RequestInit = {}) => {
    if (String(url).endsWith("/session")) return Response.json({ user: session(here).user });
    requests.push({ what: `${init.method} ${url}`, person: new Headers(init.headers).get(PERSON_HEADER) });
    return Response.json({ error: "another person is signed in", reason: "other-person" }, { status: 403 });
  });
});
afterEach(() => {
  unmount();
  mock.restoreAll();
  for (const key of ["window", "document", "IS_REACT_ACT_ENVIRONMENT"]) Reflect.deleteProperty(globalThis, key);
});

/** The page as `opening` finds it. `now()` is what it would draw. */
async function open(opening: Partial<Opening>) {
  const { useSavedPanels } = await import("./useSavedPanels");
  const { createRoot } = await import("react-dom/client");
  let last!: SavedPanels;
  let change!: () => void;
  const loaded = { rules, today: TODAY };
  function Page() {
    const [history, send] = useReducer(panelHistoryReducer, null);
    last = useSavedPanels({ locale: "es", loaded, history, send });
    const { panel } = last;
    change = () => {
      if (!history) send({ type: "init", state, view: null, panel: opening.panel ?? undefined, draft: null, rules });
      else if (panel) send({ type: "apply", actions: [{ type: "removeWidget", id: panel.work.widgets[0]!.id }], rules });
    };
    return null;
  }
  const container = Object.assign(new EventTarget(), { nodeType: 1, nodeName: "DIV", tagName: "DIV", namespaceURI: "http://www.w3.org/1999/xhtml", ownerDocument: document, textContent: "" });
  const root = createRoot(container as unknown as Element);
  const step = (run: () => unknown) => act(async () => void (await run()));
  unmount = () => act(() => root.unmount());
  await step(() => root.render(createElement(Page)));
  await step(() => change());
  let arriving: Promise<void> | undefined;
  await step(() => {
    arriving = last.arrive({ session: session(here), panel: null, dropped: null, notOpened: null, late: null, ...opening }, { draft: undefined, text: null }, false);
  });
  return { now: () => last, step, change: () => step(() => change()), arrived: () => step(() => arriving) };
}

test("the edits of a person that the browser cannot store stay on the page when another one signs in", async () => {
  here = "ana";
  const { now, step, change } = await open({ panel: saved });
  full = true;
  await change();
  assert.equal(now().unsaved, true);
  const edited = now().panel?.work;

  // Ana signs out and Beto signs in, in another tab. This one hears of it when it asks.
  here = "beto";
  await step(() => now().otherPerson());
  assert.deepEqual(now().panel?.work, edited, "the only copy of the edits is gone");
  assert.equal(now().signedIn, false);
  assert.equal(now().notice?.tone, "error");
  assert.equal(now().notice?.text, t.otherNotStored);

  // Nothing of hers is saved or published for him.
  await step(() => now().save());
  await step(() => now().share());
  assert.deepEqual(requests, []);
  assert.notEqual(now().dialog?.kind, "share");
  await step(() => now().onSignedIn(session("beto").user!));
  assert.deepEqual(now().panel?.work, edited);
  assert.deepEqual(requests, []);

  // The browser has a place again: they are stored for her, and the page is his.
  full = false;
  await step(() => now().otherPerson());
  assert.equal(now().panel, null);
  assert.equal(now().owner, "beto");
  assert.equal(now().notice?.text, t.otherAccount);
  assert.ok(JSON.parse(store.get(SHELF_KEY)!).owners.ana.copies[ID]);
});

test("whoever signs in can discard the edits that the browser cannot store, and it is not said that they wait", async () => {
  here = "ana";
  const { now, step, change } = await open({ panel: saved });
  full = true;
  await change();
  here = "beto";
  await step(() => now().otherPerson());
  assert.equal(now().notice?.action?.label, t.discardOthers);
  await step(() => now().notice?.action?.run());
  assert.equal(now().panel, null);
  assert.equal(now().owner, "beto");
  assert.equal(now().signedIn, true);
  assert.notEqual(now().notice?.text, t.otherAccount);
});

test("a panel that was all in the account goes when another person signs in, also when nothing can be stored", async () => {
  here = "ana";
  const { now, step } = await open({ panel: saved });
  full = true;
  here = "beto";
  await step(() => now().otherPerson());
  assert.equal(now().panel, null);
  assert.equal(now().owner, "beto");
});

test("a panel that comes late is offered to whoever did anything on the page, and opens for who did not", async () => {
  here = "ana";
  for (const event of [null, "pointerdown", "keydown", "click", "wheel", "touchstart", "scroll", "input", "paste", "popstate"]) {
    let come!: (opening: Opening) => void;
    const found = new Promise<Opening>((resolve) => (come = resolve));
    store.delete(DRAFT_KEY);
    const { now, step, arrived } = await open({ late: { id: ID, found } });
    assert.deepEqual(now().lookingFor, { id: ID });
    if (event) await step(() => page.dispatchEvent(new Event(event)));
    await step(() => come({ session: session("ana"), panel: saved, dropped: null, notOpened: null, late: null }));
    await arrived();
    assert.equal(now().panel?.id ?? null, event ? null : ID, event ?? "nothing");
    assert.equal(now().left?.id ?? null, event ? ID : null, event ?? "nothing");
    unmount();
    unmount = () => {};
  }
});
