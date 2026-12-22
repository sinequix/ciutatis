// The draft of the browser, a panel of the account and what is not saved yet: what each step does to each of them.
// No browser, no snapshot and no server: `views.ts` and `saved.ts` are pure, and the account here is a Map.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/saved.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { presetWidgets, type DashboardAction, type DashboardState, type PresetId } from "@ciutatis/economy";
import {
  afterLook,
  asksAboutDraft,
  draftAfter,
  draftAtStart,
  isUnsaved,
  leftBehind,
  onScreen,
  pressedOn,
  pressedToSave,
  readShelf,
  sameContent,
  saveBody,
  settled,
  settledAlone,
  shareFieldsFor,
  stillOn,
  shelfAfter,
  shelfAsked,
  shelfHolds,
  shelfRenamed,
  shelfWith,
  shelfWithout,
  unsavedIn,
  type SavedPanel,
} from "./saved";
import { readKey, writeKey } from "./usePanelList";
import { hasOwnWork, openPanel, panelHistoryReducer, panelRules, readSaved, readView, storedPanel, viewSearch, type PanelHistory, type PanelHistoryAction } from "./views";

const TODAY = "2026-12-18";
const limits = { from: "2003-01-01", to: TODAY };
const rules = panelRules(() => true, limits);
const fallback: DashboardState = { version: 1, range: { from: "2021-01-01", to: TODAY }, compare: null, widgets: [] };
const ANA = "ana";

type Loose = PanelHistoryAction extends infer A ? (A extends { rules: unknown } ? Omit<A, "rules"> : A) : never;

/** The page, the two keys of the browser and the account. */
interface World {
  history: PanelHistory;
  draft: string | null;
  shelf: string | null;
  account: Map<string, SavedPanel>;
  tab: string;
}

/** What the dashboard does after each step: it writes the two keys, and nothing else. */
function stored(world: World): World {
  const { history } = world;
  return { ...world, draft: history.draft ? storedPanel(history.draft) : null, shelf: shelfAfter(world.shelf, ANA, history, world.tab, TODAY) ?? world.shelf };
}

function run(world: World, ...actions: Loose[]): World {
  let now = world;
  for (const action of actions) {
    const history = panelHistoryReducer(now.history, { ...action, rules } as PanelHistoryAction);
    assert.ok(history);
    now = stored({ ...now, history });
  }
  return now;
}

let clock = Date.parse("2026-12-22T12:00:00.000Z");
const version = () => new Date((clock += 1000)).toISOString();

const account = (...panels: SavedPanel[]) => new Map(panels.map((panel) => [panel.id, panel]));
function inAccount(id: string, view: PresetId, take = 3, extra: Partial<SavedPanel> = {}): SavedPanel {
  const widgets = rules.widgetsOf(view).slice(0, take);
  const at = version();
  return { id, title: `Panel ${id}`, note: "", followLatest: false, widgets: widgets.length, createdAt: at, updatedAt: at, state: { ...fallback, widgets }, ...extra };
}

/** The page as it opens. A panel of the account opens when the address names it, or when it was open the last time and the address names nothing. */
function load(world: Pick<World, "draft" | "shelf" | "account">, search = "", tab = `tab-${version()}`): World {
  const { state, view, kept } = openPanel({ search, hash: "", stored: world.draft }, rules, fallback);
  const id = readSaved(search) ?? (readView(search) ? null : (readShelf(world.shelf, ANA).open?.id ?? null));
  const own = kept ?? (world.draft ? { state, view } : null);
  const found = id ? world.account.get(id) : undefined;
  const opened = found ? settled(found, readShelf(world.shelf, ANA).copies[found.id] ?? null, rules, TODAY) : null;
  const history = panelHistoryReducer(null, opened ? { type: "init", state, view, panel: opened.panel, draft: own, rules } : { type: "init", state, view, kept, rules });
  assert.ok(history);
  // What the page offers once it knows who is here, before it writes anything of theirs.
  const left = leftBehind(world.shelf, ANA);
  return stored({ ...world, history: (left && panelHistoryReducer(history, { type: "beside", left })) || history, tab });
}
const reload = (world: World, search = "") => load(world, search);

/** A click on a panel of the list. */
function openSaved(world: World, id: string): World {
  const panel = settled(world.account.get(id)!, readShelf(world.shelf, ANA).copies[id] ?? null, rules, TODAY);
  assert.ok(panel);
  return run(world, { type: "open", panel: panel.panel });
}

/** "Guardar" on a panel of the account, as the worker answers it. */
function save(world: World): { world: World; conflict: boolean } {
  const panel = onScreen(world.history);
  assert.ok(panel);
  const there = world.account.get(panel.id)!;
  const body = saveBody(panel, TODAY);
  if (there.updatedAt !== body.updatedAt) return { world: run(world, { type: "newer", id: panel.id, updatedAt: there.updatedAt }), conflict: true };
  const next = { ...there, ...body, updatedAt: version() };
  const back = settled(next, null, rules, TODAY)!.panel;
  return { world: run({ ...world, account: new Map(world.account).set(panel.id, next) }, { type: "saved", panel: back, sent: body.state, whole: true }), conflict: false };
}

/** "Guardar" on the draft, or "Guardar como…". */
function saveNew(world: World, id: string, left: Partial<DashboardState> | null = null): World {
  const sent = world.history.present.state;
  const at = version();
  const next: SavedPanel = { id, title: `Panel ${id}`, note: "", followLatest: false, widgets: sent.widgets.length, createdAt: at, updatedAt: at, state: { ...sent, ...left } };
  return run({ ...world, account: new Map(world.account).set(id, next) }, { type: "saved", panel: settled(next, null, rules, TODAY)!.panel, sent, whole: !left });
}

const tab = (view: PresetId | null): Loose => ({ type: "view", view });
const drop = (id: string): Loose => ({ type: "apply", actions: [{ type: "removeWidget", id }] });
const range = (from: string, to = "2025-01-01"): Loose => ({ type: "apply", actions: [{ type: "setRange", from, to }] });
const chat = (...actions: DashboardAction[]): Loose => ({ type: "apply", actions });
const chatView = (view: PresetId): DashboardAction => ({ type: "replaceWidgets", widgets: presetWidgets(view) });
const undo: Loose = { type: "undo" };
const redo: Loose = { type: "redo" };
const state = (world: World) => world.history.present.state;
const copies = (world: World) => unsavedIn(world.shelf, ANA).map((copy) => copy.id);

const own = [...presetWidgets("fx").slice(0, 5), ...presetWidgets("prices").slice(0, 4)];
/** A browser with a draft of the reader's own and two panels in the account. */
function reader(): World {
  const panels = account(inAccount("p1", "reserves"), inAccount("p2", "debt"));
  return run(load({ draft: null, shelf: null, account: panels }), chat({ type: "replaceWidgets", widgets: own }));
}
/** The same without a draft worth keeping. */
const newcomer = () => load({ draft: null, shelf: null, account: account(inAccount("p1", "reserves"), inAccount("p2", "debt")) });

// ── Opening ────────────────────────────────────────────────────────────────

test("a panel of the account opens over the draft, and the draft stays as it was", () => {
  const before = reader();
  const open = openSaved(before, "p1");
  assert.equal(onScreen(open.history)?.id, "p1");
  assert.equal(open.draft, before.draft);
  assert.equal(isUnsaved(onScreen(open.history)!), false);

  // Edits go to the panel's own place, not to the draft and not to the account.
  const edited = run(open, drop("w1"), range("2024-01-01"));
  assert.equal(edited.draft, before.draft);
  assert.equal(edited.account.get("p1"), before.account.get("p1"));
  assert.equal(isUnsaved(onScreen(edited.history)!), true);
  assert.deepEqual(copies(edited), ["p1"]);

  // And the draft is one press away, whole.
  const back = run(edited, { type: "draft" });
  assert.equal(onScreen(back.history), null);
  assert.ok(sameContent(state(back), state(before)));
  assert.equal(back.draft, before.draft);
  assert.deepEqual(back.history.present.left, { id: "p1", title: "Panel p1", chosen: true });
  assert.ok(sameContent(state(run(back, { type: "panel", id: "p1" })), state(edited)));
});

test("another panel of the account does not take the unsaved edits of the first one", () => {
  const edited = run(openSaved(reader(), "p1"), drop("w1"));
  const second = run(openSaved(edited, "p2"), drop("w2"));
  assert.deepEqual(copies(second).sort(), ["p1", "p2"]);
  assert.equal(second.history.present.left?.id, "p1");
  // From the list again, also after a reload: the edits are on the panel.
  for (const world of [second, reload(second)]) assert.ok(sameContent(state(openSaved(world, "p1")), state(edited)));
});

// ── A view over a panel of the account ─────────────────────────────────────

test("a view over an open panel starts a draft, and leaves the panel and its edits alone", () => {
  for (const show of [tab("fiscal"), chat(chatView("fiscal")), chat(chatView("fiscal"), { type: "addWidget", widget: { kind: "sources" } })]) {
    const edited = run(openSaved(newcomer(), "p1"), drop("w1"));
    const view = run(edited, show);
    assert.equal(onScreen(view.history), null);
    assert.equal(view.history.present.view, "fiscal");
    assert.equal(view.history.present.kept, null);
    // The notice offers the panel, and its edits are still stored.
    assert.deepEqual(view.history.present.left, { id: "p1", title: "Panel p1", chosen: false });
    assert.deepEqual(copies(view), ["p1"]);
    assert.equal(view.account, edited.account);
    for (const back of [undo, { type: "panel", id: "p1" } as const]) assert.ok(sameContent(state(run(view, back)), state(edited)));
    // What is done on the view is the draft's.
    const on = run(view, drop("w2"));
    assert.ok(sameContent(on.history.panels.p1!.work, state(edited)));
  }
});

test("a view over an open panel does not take the place of a draft with own work either", () => {
  for (const show of [tab("fiscal"), chat(chatView("fiscal"))]) {
    const before = reader();
    const view = run(openSaved(before, "p1"), show, drop("w1"));
    assert.equal(view.draft, before.draft);
    assert.ok(view.history.present.kept && sameContent(view.history.present.kept.state, state(before)));
    assert.equal(view.history.present.left?.id, "p1");
    assert.ok(sameContent(state(run(view, { type: "own" })), state(before)));
    // It does when the reader says so, and then the notice is over.
    const kept = run(view, { type: "keep" });
    assert.notEqual(kept.draft, before.draft);
    assert.equal(kept.history.present.left?.chosen, true);
  }
});

test("a view with the same widgets as the open panel is still a draft", () => {
  const whole = inAccount("p3", "fiscal", 99);
  const open = openSaved(load({ draft: null, shelf: null, account: account(whole) }), "p3");
  assert.equal(open.history.present.view, null);
  for (const show of [tab("fiscal"), chat(chatView("fiscal"))]) {
    const view = run(open, show);
    assert.equal(onScreen(view.history), null);
    assert.equal(view.history.present.view, "fiscal");
  }
});

test("the view the draft is on is the draft", () => {
  const draft = run(newcomer(), tab("fx"), drop("w1"));
  const back = run(openSaved(draft, "p1"), tab("fx"));
  assert.ok(sameContent(state(back), state(draft)));
  assert.equal(back.draft, draft.draft);
});

test("the chat empties the open panel or builds it whole: an edit that is not saved, with its way back", () => {
  for (const actions of [[{ type: "replaceWidgets", widgets: [] }], [{ type: "replaceWidgets", widgets: own }], [chatView("debt"), { type: "replaceWidgets", widgets: [] }]] as DashboardAction[][]) {
    const before = reader();
    const edited = run(openSaved(before, "p1"), drop("w1"));
    const after = run(edited, chat(...actions));
    assert.equal(onScreen(after.history)?.id, "p1");
    assert.equal(isUnsaved(onScreen(after.history)!), true);
    assert.equal(after.draft, before.draft);
    assert.equal(after.account, before.account);
    // The panel's undo and the "Deshacer" of the reply.
    for (const back of [undo, chat({ type: "load", state: state(edited) })]) {
      const returned = run(after, back);
      assert.equal(onScreen(returned.history)?.id, "p1");
      assert.ok(sameContent(state(returned), state(edited)));
    }
  }
});

// ── Undo, reload, the browser's Back ───────────────────────────────────────

test("undo goes from the panel back to the draft, and redo to the panel, each with its own", () => {
  const before = reader();
  const edited = run(openSaved(before, "p1"), drop("w1"));
  const draft = run(edited, undo, undo);
  assert.equal(onScreen(draft.history), null);
  assert.equal(draft.draft, before.draft);
  const again = run(draft, redo, redo);
  assert.equal(onScreen(again.history)?.id, "p1");
  assert.ok(sameContent(state(again), state(edited)));
  assert.equal(again.draft, before.draft);
});

test("undoing the edits of a panel leaves it saved", () => {
  const clean = run(openSaved(newcomer(), "p1"), drop("w1"), undo);
  assert.equal(isUnsaved(onScreen(clean.history)!), false);
  assert.deepEqual(copies(clean), []);
});

test("a reload opens the same panel with its edits, and the draft is still there", () => {
  const id = "0b9c1f6e-1111-4222-8333-444455556666";
  const start = reader();
  const before = { ...start, account: account(inAccount(id, "reserves")) };
  const edited = run(openSaved(before, id), drop("w1"), range("2024-01-01"));
  for (const search of ["", viewSearch("", null, "es", id), viewSearch("", null, "en", id)]) {
    const again = reload(edited, search);
    assert.equal(onScreen(again.history)?.id, id);
    assert.ok(sameContent(state(again), state(edited)));
    assert.equal(isUnsaved(onScreen(again.history)!), true);
    assert.equal(again.draft, before.draft);
    assert.ok(sameContent(state(run(again, { type: "draft" })), state(before)));
  }
  // At a view, the view opens over both, and both stay.
  const view = reload(edited, "?vista=fiscal");
  assert.equal(view.draft, before.draft);
  assert.equal(view.history.present.left?.id, id);
  assert.deepEqual(copies(view), [id]);
  assert.equal(readShelf(view.shelf, ANA).open?.id, id);
});

test("after going to the draft, a reload opens the draft, and the panel's edits are still stored", () => {
  const draft = run(openSaved(reader(), "p1"), drop("w1"), { type: "draft" });
  const again = reload(draft);
  assert.equal(onScreen(again.history), null);
  assert.deepEqual(copies(again), ["p1"]);
  // Closing the notice does not take them away.
  assert.deepEqual(copies(run(draft, { type: "leave" })), ["p1"]);
});

test("Back from the panel gives what was there: the draft on its view, the draft on none, or a view over it", () => {
  const custom = reader();
  const onView = run(newcomer(), tab("fx"), drop("w1"));
  for (const before of [custom, onView]) {
    const back = run(openSaved(before, "p1"), drop("w1"), tab(before.history.present.view));
    assert.ok(sameContent(state(back), state(before)));
    assert.equal(back.draft, before.draft);
    assert.deepEqual(copies(back), ["p1"]);
  }
  const over = run(custom, tab("debt"));
  const back = run(openSaved(over, "p1"), tab("debt"));
  assert.equal(back.draft, custom.draft);
  assert.ok(back.history.present.kept);
});

test("the address names the panel, in either language, and never a view with it", () => {
  const id = "0b9c1f6e-1111-4222-8333-444455556666";
  assert.equal(viewSearch("?vista=deuda&utm=x", "fx", "es", id), `?utm=x&guardado=${id}`);
  assert.equal(viewSearch(`?guardado=${id}`, "fx", "en"), "?view=fx");
  assert.equal(readSaved(viewSearch("", null, "en", id)), id);
  for (const search of ["", "?guardado=", "?guardado=../x", "?guardado=<b>"]) assert.equal(readSaved(search), null);
});

// ── Saving ─────────────────────────────────────────────────────────────────

test("the draft saved for the first time is the open panel, and the browser has no draft left", () => {
  const before = run(reader(), drop("w2"));
  const saved = saveNew(before, "p9");
  assert.equal(onScreen(saved.history)?.id, "p9");
  assert.equal(isUnsaved(onScreen(saved.history)!), false);
  assert.equal(saved.draft, null);
  assert.equal(readShelf(saved.shelf, ANA).open?.id, "p9");
  // The undo is an edit of the saved panel now.
  const undone = run(saved, undo);
  assert.equal(onScreen(undone.history)?.id, "p9");
  assert.equal(isUnsaved(onScreen(undone.history)!), true);
  assert.equal(undone.draft, null);
  // And a view after it starts a draft with nothing to set aside.
  assert.equal(run(saved, tab("fx")).history.present.kept, null);
});

test("a view saved while the draft is set aside leaves the draft where it was", () => {
  const before = reader();
  const saved = saveNew(run(before, tab("debt"), drop("w1")), "p9");
  assert.equal(onScreen(saved.history)?.id, "p9");
  assert.equal(saved.draft, before.draft);
  assert.ok(sameContent(state(run(saved, { type: "draft" })), state(before)));
});

test("when the server leaves something out, the page shows what was saved and the draft keeps all of it", () => {
  const before = reader();
  const saved = saveNew(before, "p9", { widgets: state(before).widgets.slice(1) });
  assert.equal(state(saved).widgets.length, state(before).widgets.length - 1);
  assert.equal(isUnsaved(onScreen(saved.history)!), false);
  assert.equal(saved.draft, before.draft);
});

test("a copy takes the edits with it and leaves the first panel as it was saved", () => {
  const edited = run(openSaved(newcomer(), "p1"), drop("w1"));
  const copy = saveNew(edited, "p9");
  assert.equal(onScreen(copy.history)?.id, "p9");
  assert.deepEqual(copies(copy), []);
  assert.equal(copy.account.get("p1"), edited.account.get("p1"));
  assert.ok(sameContent(state(openSaved(copy, "p1")), edited.account.get("p1")!.state));
});

test("Guardar writes the panel that is open, and what changed while it travelled is still not saved", () => {
  const edited = run(openSaved(reader(), "p1"), drop("w1"));
  const { world, conflict } = save(edited);
  assert.equal(conflict, false);
  assert.ok(sameContent(world.account.get("p1")!.state, state(edited)));
  assert.equal(isUnsaved(onScreen(world.history)!), false);
  assert.deepEqual(copies(world), []);
  // The version is not a step: after an undo, the next save is on the version just saved.
  assert.equal(save(run(world, undo)).conflict, false);

  const panel = settled({ ...edited.account.get("p1")!, state: state(edited), updatedAt: version() }, null, rules, TODAY)!.panel;
  const late = run(edited, drop("w2"), { type: "saved", panel, sent: state(edited), whole: true });
  assert.equal(isUnsaved(onScreen(late.history)!), true);
  assert.equal(state(late).widgets.length, state(edited).widgets.length - 1);
});

test("what the server left out of an open panel goes as a step, and an undo brings it back", () => {
  const edited = run(openSaved(reader(), "p1"), drop("w1"));
  const sent = state(edited);
  const stored = { ...edited.account.get("p1")!, state: { ...sent, widgets: sent.widgets.slice(1) }, updatedAt: version() };
  const panel = settled(stored, null, rules, TODAY)!.panel;
  const after = run(edited, { type: "saved", panel, sent, whole: false });
  assert.equal(state(after).widgets.length, sent.widgets.length - 1);
  assert.equal(isUnsaved(onScreen(after.history)!), false);
  const back = run(after, undo);
  assert.ok(sameContent(state(back), sent));
  assert.equal(isUnsaved(onScreen(back.history)!), true);
});

test("what Guardar was pressed on is not the panel, the draft or the edits that Back brings behind the sign-in", () => {
  const draft = reader();
  const one = openSaved(draft, "p1");
  const edited = run(one, drop("w1"));
  const two = openSaved(edited, "p2");
  const view = run(draft, tab("debt"));
  const worlds = [draft, one, edited, two, view];
  for (const world of worlds) {
    const pressed = pressedOn(world.history);
    for (const other of worlds) assert.equal(stillOn(pressed, other.history), other === world);
  }
  // Going away and coming back is the same panel again, and one step further is not.
  assert.ok(stillOn(pressedOn(edited.history), run(two, undo).history));
  assert.ok(!stillOn(pressedOn(edited.history), run(two, undo, undo).history));
});

test("a save the session ended on goes on with what was sent, and not with what was edited while it travelled", () => {
  const edited = run(openSaved(reader(), "p1"), drop("w1"));
  const sent = pressedToSave(onScreen(edited.history)!);
  assert.deepEqual(sent, pressedOn(edited.history));
  assert.ok(stillOn(sent, edited.history));
  assert.ok(!stillOn(sent, run(edited, drop("w2")).history));
  assert.ok(stillOn(sent, run(edited, drop("w2"), undo).history));
});

test("the title and the note typed to publish a panel are not offered for another one, and the signature is", () => {
  const [one, two] = ["p1", "p2"].map((id) => onScreen(openSaved(reader(), id).history)!);
  const nobody = { displayName: "", handle: "", role: "", organization: "" };
  const empty = shareFieldsFor(null, one!, nobody);
  assert.deepEqual(empty, { panel: "p1", title: "Panel p1", note: "", days: 0, author: nobody });
  const typed = { ...empty, title: "Reservas, en corto", note: "Para el jueves", days: 30, author: { ...nobody, displayName: "Ana P." } };
  assert.deepEqual(shareFieldsFor(typed, one!, nobody), typed);
  assert.deepEqual(shareFieldsFor(typed, two!, nobody), { panel: "p2", title: "Panel p2", note: "", days: 0, author: typed.author });
});

test("a panel saved while the reader went on to something else changes nothing on screen", () => {
  const before = reader();
  const sent = state(before);
  const elsewhere = run(before, tab("debt"));
  const panel = settled({ ...inAccount("p9", "fx"), state: sent }, null, rules, TODAY)!.panel;
  const after = run(elsewhere, { type: "saved", panel, sent, whole: true });
  assert.equal(after.history.present, elsewhere.history.present);
  assert.equal(after.draft, before.draft);
});

// ── Two tabs ───────────────────────────────────────────────────────────────

test("a 409 loses nothing: the edits stay, and the newer version comes with a way back", () => {
  const mine = run(openSaved(reader(), "p1"), drop("w1"));
  const newer = { ...mine.account.get("p1")!, updatedAt: version(), state: { ...fallback, widgets: rules.widgetsOf("money") } };
  const { world, conflict } = save({ ...mine, account: new Map(mine.account).set("p1", newer) });
  assert.equal(conflict, true);
  assert.equal(world.account.get("p1"), newer);
  assert.ok(sameContent(state(world), state(mine)));
  assert.equal(onScreen(world.history)?.newer, newer.updatedAt);
  assert.deepEqual(copies(world), ["p1"]);

  // "Ver la más nueva", and undo is the way back to the edits.
  const latest = run(world, { type: "open", panel: settled(newer, null, rules, TODAY)!.panel });
  assert.ok(sameContent(state(latest), newer.state));
  assert.equal(isUnsaved(onScreen(latest.history)!), false);
  assert.ok(sameContent(state(run(latest, undo)), state(mine)));

  // "Guardar encima" names the version the reader was told about.
  const over = run(world, { type: "open", panel: { ...onScreen(world.history)!, updatedAt: newer.updatedAt, newer: null } });
  assert.equal(save(over).conflict, false);
  // "Guardar como copia" leaves the newer one alone.
  assert.equal(saveNew(world, "p9").account.get("p1"), newer);
});

test("after a reload, edits made on an older version say so, and saving them still asks", () => {
  const mine = run(openSaved(newcomer(), "p1"), drop("w1"));
  const newer = { ...mine.account.get("p1")!, updatedAt: version(), state: { ...fallback, widgets: rules.widgetsOf("money") } };
  const again = reload({ ...mine, account: new Map(mine.account).set("p1", newer) });
  assert.ok(sameContent(state(again), state(mine)));
  assert.equal(onScreen(again.history)?.newer, newer.updatedAt);
  assert.equal(save(again).conflict, true);
});

test("two tabs keep the edits of both of their panels", () => {
  const start = newcomer();
  let first = run(openSaved({ ...start, tab: "one" }, "p1"), drop("w1"));
  let second = run(openSaved({ ...load(first, "?vista=fx", "two") }, "p2"), drop("w1"));
  assert.deepEqual(copies(second).sort(), ["p1", "p2"]);
  first = run({ ...first, shelf: second.shelf }, drop("w2"));
  assert.deepEqual(copies(first).sort(), ["p1", "p2"]);
  // Saving in one takes away its own edits and not the other tab's.
  assert.deepEqual(copies(save(first).world), ["p2"]);
  // The same panel in both: the one on screen writes, and a tab that is clean does not erase the other's edits.
  second = run(openSaved({ ...start, tab: "two" }, "p1"), drop("w1"));
  const clean = stored({ ...openSaved({ ...start, tab: "one" }, "p1"), shelf: second.shelf });
  assert.deepEqual(copies(clean), ["p1"]);
});

// ── Deleting, discarding, signing in and out ───────────────────────────────

test("a deleted panel leaves the draft on screen, and no undo brings the panel back as a draft", () => {
  const before = reader();
  const open = run(openSaved(before, "p1"), drop("w1"), tab("debt"), { type: "panel", id: "p1" });
  const gone = run({ ...open, shelf: shelfWithout(open.shelf, ANA, "p1") }, { type: "forget", id: "p1" });
  assert.equal(onScreen(gone.history), null);
  assert.ok(sameContent(state(gone), state(before)));
  assert.equal(gone.draft, before.draft);
  assert.deepEqual(copies(gone), []);
  assert.equal(gone.history.present.left, null);
  for (const entry of [...gone.history.past, ...gone.history.future]) assert.notEqual(entry.panel, "p1");
  // The toast opens it again with the edits it had.
  const back = run(gone, { type: "open", panel: open.history.panels.p1! });
  assert.ok(sameContent(state(back), open.history.panels.p1!.work));
  assert.deepEqual(copies(back), ["p1"]);
  // Without a draft, the overview.
  assert.equal(run(openSaved(saveNew(before, "p9"), "p1"), { type: "forget", id: "p1" }).history.present.view, "overview");
});

test("deleting a panel that is not on screen changes nothing on it", () => {
  const open = openSaved(reader(), "p1");
  const after = run(open, { type: "forget", id: "p2" });
  assert.equal(after.history.present, open.history.present);
});

test("a discarded draft comes back whole, from the draft and from a panel", () => {
  const before = reader();
  for (const world of [before, openSaved(before, "p1")]) {
    const gone = run(world, { type: "discard" });
    assert.ok(!gone.history.draft || !hasOwnWork(gone.history.draft.state.widgets, rules));
    const back = run(gone, { type: "recover", draft: world.history.draft! });
    assert.equal(back.draft, before.draft);
    assert.equal(onScreen(back.history)?.id, onScreen(world.history)?.id);
  }
});

test("a draft discarded from a view that is over it leaves the view on screen", () => {
  const view = run(reader(), tab("fiscal"));
  const gone = run(view, { type: "discard" });
  assert.equal(gone.history.present.view, "fiscal");
  assert.equal(gone.history.present.kept, null);
  assert.ok(sameContent(state(run(gone, { type: "recover", draft: view.history.draft! })), view.history.draft!.state));
});

test("back to what is saved: the open panel's own version, also when a copy shares its steps", () => {
  const edited = run(openSaved(newcomer(), "p1"), drop("w1"));
  const reverted = run(edited, { type: "revert" });
  assert.equal(isUnsaved(onScreen(reverted.history)!), false);
  assert.ok(sameContent(state(run(reverted, undo)), state(edited)));
  const again = run(saveNew(openSaved(newcomer(), "p1"), "p9"), { type: "panel", id: "p1" }, drop("w1"), { type: "revert" });
  assert.equal(onScreen(again.history)?.id, "p1");
});

test("a new name moves the version of the edits made on it, and only of those", () => {
  const edited = run(openSaved(newcomer(), "p1"), drop("w1"));
  const from = onScreen(edited.history)!.updatedAt;
  const name = { type: "renamed", id: "p1", title: "Otro", note: "" } as const;
  const same = run(edited, { ...name, from, updatedAt: "v2" });
  assert.deepEqual([onScreen(same.history)?.title, onScreen(same.history)?.updatedAt, onScreen(same.history)?.newer], ["Otro", "v2", null]);
  // Another tab saved in between: the edits are still on the old version, and saving them asks.
  const older = run(edited, { ...name, from: "v2", updatedAt: "v3" });
  assert.deepEqual([onScreen(older.history)?.updatedAt, onScreen(older.history)?.newer], [from, "v3"]);
  // The same for edits that are only stored.
  const stored = (at: string) => readShelf(shelfRenamed(edited.shelf, ANA, "p1", "Otro", at, "v3"), ANA).copies.p1;
  assert.deepEqual([stored(from)?.title, stored(from)?.updatedAt, stored("v2")?.updatedAt], ["Otro", "v3", from]);
  assert.equal(shelfRenamed(edited.shelf, ANA, "p2", "Otro", from, "v3"), null);
});

test("the edits of a deleted panel come back with it, or open on their own when it was deleted elsewhere", () => {
  const edited = run(openSaved(newcomer(), "p1"), drop("w1"));
  const copy = readShelf(edited.shelf, ANA).copies.p1!;
  const gone = shelfWithout(edited.shelf, ANA, "p1");
  assert.deepEqual(unsavedIn(gone, ANA), []);
  assert.deepEqual(readShelf(shelfWith(gone, ANA, "p1", copy), ANA).copies.p1, copy);
  const alone = settledAlone("p1", copy, rules, TODAY);
  assert.ok(alone && isUnsaved(alone.panel) && sameContent(alone.panel.work, state(edited)));
  assert.equal(settledAlone("p1", { ...copy, state: 3 }, rules, TODAY), null);
});

test("a tab writes the draft only when it changed it, and takes away only the one it saved", () => {
  const draft = reader().history.draft!;
  const text = storedPanel(draft)!;
  // On a panel of the account: the draft is the one it opened with, whatever another tab did to the key.
  assert.equal(draftAfter("another", { draft, text }, draft), undefined);
  assert.equal(draftAfter("another", { draft, text }, { ...draft }), undefined);
  // The first time, and after an edit.
  assert.equal(draftAfter(null, { draft: undefined, text: null }, draft), text);
  assert.equal(draftAfter(text, { draft: { ...draft, view: "fx" }, text }, draft), text);
  // Saved in the account.
  assert.equal(draftAfter(text, { draft, text }, null), null);
  assert.equal(draftAfter("another", { draft, text }, null), undefined);
});

test("the question about the draft is asked once for each person, and only when there is work in it", () => {
  const world = reader();
  assert.equal(asksAboutDraft(world.shelf, ANA, world.history.draft, rules), true);
  assert.equal(asksAboutDraft(world.shelf, ANA, newcomer().history.draft, rules), false);
  assert.equal(asksAboutDraft(world.shelf, ANA, null, rules), false);
  const asked = shelfAsked(world.shelf, ANA);
  assert.equal(asksAboutDraft(asked, ANA, world.history.draft, rules), false);
  assert.equal(asksAboutDraft(asked, "beto", world.history.draft, rules), true);
  // The answer stays through the next steps.
  assert.equal(readShelf(run({ ...world, shelf: asked }, drop("w1")).shelf, ANA).asked, true);
});

test("edits left behind by somebody who signed out are kept for them, and not shown to another person", () => {
  const edited = run(openSaved(reader(), "p1"), drop("w1"));
  assert.deepEqual(shelfHolds(edited.shelf), { open: true, unsaved: true });
  assert.deepEqual(unsavedIn(edited.shelf, "beto"), []);
  const beto = shelfAfter(edited.shelf, "beto", run(newcomer(), drop("w1")).history, "two", TODAY) ?? edited.shelf;
  assert.deepEqual(unsavedIn(beto, ANA), [{ id: "p1", title: "Panel p1" }]);
});

test("when another person signs in, no step names a panel of the one before, opened in this visit or not", () => {
  const behind = reload(run(openSaved(reader(), "p1"), drop("w1"), { type: "draft" }));
  assert.deepEqual([behind.history.present.left?.title, Object.keys(behind.history.panels)], ["Panel p1", []]);
  const open = run(openSaved(run(behind, tab("debt")), "p2"), drop("w1"));
  for (const world of [behind, run(behind, tab("debt"), tab("fx"), undo), open, run(open, tab("fx"), undo)]) {
    const after = panelHistoryReducer(world.history, { type: "newPerson", rules });
    assert.ok(after);
    assert.doesNotMatch(JSON.stringify(after), /"p1"|"p2"|Panel p/);
    assert.deepEqual(after.draft, world.history.draft);
    // Nor does what the browser keeps for them. What it keeps for the one before is as it was.
    const shelf = shelfAfter(world.shelf, "beto", after, "two", TODAY) ?? world.shelf;
    assert.equal(readShelf(shelf, "beto").open, null);
    assert.deepEqual(readShelf(shelf, ANA), readShelf(world.shelf, ANA));
  }
});

test("a tab that finds nobody signed in puts the panels of whoever was there away, and not in the middle of signing in", () => {
  const look = { here: null, believed: ANA, signingIn: false };
  assert.equal(afterLook(look), "signed-out");
  // The session ended, they pressed "Guardar", and they went to another tab to look for their password.
  assert.equal(afterLook({ ...look, signingIn: true }), "nobody");
  assert.equal(afterLook({ ...look, believed: null }), "nobody");
  assert.equal(afterLook({ ...look, here: ANA }), "same");
  assert.equal(afterLook({ ...look, here: "beto" }), "other");
  assert.equal(afterLook({ here: ANA, believed: null, signingIn: true }), "other");
});

test("edits behind a draft the reader chose are offered after a reload, and the draft is still what opens", () => {
  const chose = run(openSaved(reader(), "p1"), drop("w1"), { type: "draft" });
  const again = reload(reload(chose));
  assert.equal(onScreen(again.history), null);
  assert.ok(sameContent(state(again), state(chose)));
  assert.deepEqual(again.history.present.left, { id: "p1", title: "Panel p1", chosen: true });
  assert.deepEqual(copies(again), ["p1"]);
  assert.equal(leftBehind(again.shelf, "beto"), null);
});

/** What the page does with the stored draft when it opens, and what is stored after its first write, with nothing pressed. */
function atStart(text: string | null, { search = "", panel }: { search?: string; panel?: SavedPanel } = {}) {
  const opened = openPanel({ search, hash: "", stored: text }, rules, fallback);
  const start = draftAtStart(opened, text, panel != null, rules);
  const on = panel && settled(panel, null, rules, TODAY)!.panel;
  const history = panelHistoryReducer(null, { type: "init", state: opened.state, view: opened.view, kept: opened.kept, panel: on, draft: start.draft, rules })!;
  const write = (now: PanelHistory) => {
    const next = draftAfter(text, start.disk, now.draft);
    return next === undefined ? text : next;
  };
  return { start, history, stored: write(history), after: (...actions: Loose[]) => write(run({ history, draft: text, shelf: null, account: account(), tab: "one" }, ...actions).history) };
}

test("a stored draft that cannot be read is said, and stays as it was until the reader changes something", () => {
  const gone = JSON.stringify({ ...fallback, view: null, widgets: [{ kind: "no-such-kind" }, 7] });
  for (const bad of ["{", "null", "3", '{"version":99}', gone]) {
    for (const search of ["", "?vista=fx"]) {
      const page = atStart(bad, { search });
      assert.equal(page.start.lost, true, bad);
      assert.equal(page.stored, bad);
      assert.notEqual(page.after(tab("debt")), bad);
    }
    // With a panel of the account on screen there is no draft to go to, and an edit of that panel does not touch it.
    const over = atStart(bad, { panel: inAccount("p1", "fx") });
    assert.deepEqual([over.start.lost, over.start.draft, over.history.draft], [true, null, null]);
    assert.equal(over.stored, bad);
    assert.equal(over.after(drop("w1")), bad);
  }
  // Nothing stored, a panel the reader emptied and one that reads well are no loss.
  for (const fine of [null, storedPanel({ state: fallback, view: null }), storedPanel(reader().history.present)]) assert.equal(atStart(fine).start.lost, false);
});

test("a full or blocked storage is told apart from a write that went well, and what was there stays", () => {
  const kept = new Map([["draft", "before"]]);
  const full = () => {
    throw new Error("QuotaExceededError");
  };
  const had = Object.getOwnPropertyDescriptor(globalThis, "window");
  const storage = (localStorage: unknown) => Object.defineProperty(globalThis, "window", { value: { localStorage }, configurable: true });
  try {
    storage({ getItem: (key: string) => kept.get(key) ?? null, setItem: full, removeItem: (key: string) => kept.delete(key) });
    assert.equal(writeKey("draft", "after"), false);
    assert.equal(readKey("draft"), "before");
    assert.equal(writeKey("draft", null), true);
    assert.equal(readKey("draft"), null);
    storage({ getItem: full, setItem: full, removeItem: full });
    assert.deepEqual([readKey("draft"), writeKey("draft", "x"), writeKey("draft", null)], [null, false, false]);
  } finally {
    if (had) Object.defineProperty(globalThis, "window", had);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

test("a reload with a panel of the account open gets the draft of the browser as the draft, whole and not rewritten", () => {
  const { state: mine, view } = reader().history.present;
  const text = storedPanel({ state: mine, view });
  const page = atStart(text, { panel: inAccount("p1", "reserves") });
  assert.ok(page.start.draft && sameContent(page.start.draft.state, mine));
  assert.equal(page.start.draft.view, view);
  assert.equal(page.history.present.panel, "p1");
  assert.equal(page.history.draft?.state, page.start.draft.state);
  assert.equal(page.stored, text);
  assert.equal(page.after(drop("w1")), text);
  // Without a stored draft there is none, and none is made up from the view that would have opened.
  const none = atStart(null, { panel: inAccount("p1", "reserves") });
  assert.deepEqual([none.start.draft, none.history.draft, none.stored], [null, null, null]);
});

test("a stored text that is not a shelf is an empty one", () => {
  for (const bad of [null, "", "{", "3", "[]", '{"owners":[]}', '{"owners":{"ana":3}}', '{"owners":{"ana":{"copies":{"p1":7},"open":"p1"}}}']) {
    assert.deepEqual(readShelf(bad, ANA), { open: null, asked: false, copies: {} });
    assert.deepEqual(shelfHolds(bad), { open: false, unsaved: false });
  }
});

// ── Following the data ─────────────────────────────────────────────────────

test("a panel that follows the data opens at the last date, and is not marked as changed for it", () => {
  const old = { from: "2024-01-01", to: "2026-11-30" };
  const follows = inAccount("p1", "fx", 3, { followLatest: true, state: { ...fallback, range: old, widgets: rules.widgetsOf("fx") } });
  const opened = settled(follows, null, rules, TODAY)!.panel;
  assert.deepEqual(opened.work.range, { from: old.from, to: TODAY });
  assert.equal(isUnsaved(opened), false);
  assert.deepEqual(settled({ ...follows, followLatest: false }, null, rules, TODAY)!.panel.work.range, old);

  // Edits of last month whose range ended at last month's date follow too. A range the reader moved stays.
  const copy = { title: "", updatedAt: follows.updatedAt, latest: "2026-11-30", tab: "one" };
  const widgets = rules.widgetsOf("fx").slice(1);
  assert.equal(settled(follows, { ...copy, state: { ...fallback, range: old, widgets } }, rules, TODAY)!.panel.work.range.to, TODAY);
  assert.equal(settled(follows, { ...copy, state: { ...fallback, range: { ...old, to: "2026-06-30" }, widgets } }, rules, TODAY)!.panel.work.range.to, "2026-06-30");
});

test("a reader who moves the end back and saves finds it there the next time", () => {
  const follows = inAccount("p1", "fx", 3, { followLatest: true });
  const open = settled(follows, null, rules, TODAY)!.panel;
  assert.equal(saveBody(open, TODAY).followLatest, true);
  assert.equal(saveBody({ ...open, work: { ...open.work, range: { from: "2024-01-01", to: "2025-06-30" } } }, TODAY).followLatest, false);
  assert.equal(saveBody({ ...open, followLatest: false }, TODAY).followLatest, false);
});

test("what this page's data does not have is counted when the panel opens", () => {
  const some = panelRules((id) => !id.startsWith("bcra."), limits);
  const panel = settled(inAccount("p1", "reserves", 99), null, some, TODAY);
  assert.ok(panel && panel.dropped.widgets + panel.dropped.changed > 0);
  assert.equal(settled({ ...inAccount("p1", "fx"), state: 3 as unknown as DashboardState }, null, rules, TODAY), null);
});

// ── The invariant, over any order of steps ─────────────────────────────────

test("in any order: the account changes only with Guardar, and no step loses the draft or unsaved edits without a way back", () => {
  let seed = 20261222;
  const pick = <T,>(items: T[]): T => items[((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 8) % items.length]!;
  const views: PresetId[] = ["overview", "fx", "debt", "fiscal", "markets"];
  const EDITS = ["edit", "undo", "redo", "empty", "build"];
  let saves = 0;

  for (let round = 0; round < 250; round += 1) {
    let world = pick([reader, newcomer])();
    const trail: string[] = [];
    for (let step = 0; step < 30; step += 1) {
      const before = world;
      const panel = onScreen(before.history);
      const what = pick(["edit", "edit", "edit", "tab", "tab", "chat", "empty", "build", "open", "open", "panel", "draft", "undo", "undo", "redo", "reply", "revert", "own", "keep", "reload", "leave", "save", "new", "other"]);
      const widget = pick(["w1", ...state(before).widgets.map((item) => item.id)]);
      if (what === "edit") world = run(before, pick([drop(widget), range(pick(["2020-01-01", "2022-01-01", "2024-01-01"]))]));
      if (what === "tab") world = run(before, tab(pick([...views, null])));
      if (what === "chat") world = run(before, chat(chatView(pick(views))));
      if (what === "empty") world = run(before, chat({ type: "replaceWidgets", widgets: [] }));
      if (what === "build") world = run(before, chat({ type: "replaceWidgets", widgets: own.slice(pick([0, 1, 2])) }));
      // The "Deshacer" of any reply of this visit, which loads the panel from before it.
      if (what === "reply") world = run(before, chat({ type: "load", state: pick([before.history.present, ...before.history.past]).state }));
      if (what === "revert") world = run(before, { type: "revert" });
      if (what === "open") world = openSaved(before, pick([...before.account.keys()]));
      if (what === "panel") world = run(before, { type: "panel", id: pick([...before.account.keys()]) });
      if (what === "draft" || what === "own" || what === "keep" || what === "undo" || what === "redo" || what === "leave") world = run(before, { type: what });
      if (what === "reload") world = reload(before, pick(["", viewSearch("", pick(views), "es")]));
      if (what === "save" && panel) world = save(before).world;
      if (what === "new" && before.account.size < 6) world = saveNew(before, `n${round}-${step}`);
      if (what === "other") {
        // Another tab saves a panel.
        const id = pick([...before.account.keys()]);
        const there = before.account.get(id)!;
        world = { ...before, account: new Map(before.account).set(id, { ...there, updatedAt: version(), state: { ...there.state, widgets: rules.widgetsOf(pick(views)).slice(0, 4) } }) };
      }
      trail.push(what);
      const where = `round ${round}: ${trail.join(" ")}`;
      const now = onScreen(world.history);

      if (what === "save" || what === "new") saves += 1;
      else if (what !== "other") assert.equal(world.account, before.account, `the account changed. ${where}`);

      // The draft: only an edit made on it, "keep", or saving it can change it while there is work in it.
      const draft = before.history.draft;
      const crossed = panel != null && now == null;
      if (draft && hasOwnWork(draft.state.widgets, rules) && world.draft !== before.draft) {
        const onIt = panel == null && before.history.present.kept == null;
        assert.ok((onIt && [...EDITS, "new"].includes(what)) || what === "keep" || (["undo", "redo", "reply"].includes(what) && (crossed || onIt || before.history.present.kept != null)), `the draft changed. ${where}`);
      }
      // And while it is not on screen, the page offers it: the notice over a view, or the line under a panel.
      if (world.history.draft && hasOwnWork(world.history.draft.state.widgets, rules)) {
        const { present } = world.history;
        assert.ok(present.panel != null || present.kept != null || present.state === world.history.draft.state, `the draft is not offered. ${where}`);
      }

      // Unsaved edits: only an edit of that same panel, or saving it, can take them away.
      for (const id of copies(before)) {
        if (panel?.id === id && [...EDITS, "revert", "save", "new"].includes(what)) continue;
        if (["undo", "redo", "reply"].includes(what) && now?.id === id) continue;
        const held = readShelf(before.shelf, ANA).copies[id]!;
        const kept = readShelf(world.shelf, ANA).copies[id];
        assert.ok(kept && sameContent(kept.state as DashboardState, held.state as DashboardState), `the edits of ${id} were lost. ${where}`);
      }
      // And a panel with edits that leaves the screen is named by what comes after it.
      if (panel && isUnsaved(panel) && now?.id !== panel.id && !["reload", "new"].includes(what)) assert.equal(world.history.present.left?.id, panel.id, `the panel is not offered. ${where}`);

      // After a reload too, also when they had gone on to something else before it.
      if (what === "reload" && !now && copies(world).length > 0) assert.ok(copies(world).includes(world.history.present.left?.id ?? ""), `no panel with edits is offered. ${where}`);

      // Nothing of one place is ever in the other.
      if (now) assert.equal(world.history.present.view, null, where);
      assert.equal(world.draft, world.history.draft ? storedPanel(world.history.draft) : null);
    }
  }
  assert.ok(saves > 200);
});
