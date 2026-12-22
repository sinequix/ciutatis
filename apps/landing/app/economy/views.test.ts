// Which panel is the reader's own, and when it is saved. No browser and no snapshot: `views.ts` is pure.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/views.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { presetWidgets, type DashboardState, type PresetId } from "@ciutatis/economy";
import { isModified, openPanel, panelHistoryReducer, panelRules, shownInstead, storedPanel, viewSearch, type PanelHistory, type PanelHistoryAction } from "./views";

const limits = { from: "2003-01-01", to: "2026-12-18" };
const rules = panelRules(() => true, limits);
const fallback: DashboardState = { version: 1, range: { from: "2021-01-01", to: limits.to }, compare: null, widgets: [] };

type Loose = PanelHistoryAction extends infer A ? (A extends { rules: unknown } ? Omit<A, "rules"> : A) : never;

/** The panel and the browser's storage, which gets what `storedPanel` says of every panel on screen, as in the dashboard. */
interface Page {
  history: PanelHistory;
  stored: string | null;
}

function run(page: Page, ...actions: Loose[]): Page {
  let { history, stored } = page;
  for (const action of actions) {
    const next = panelHistoryReducer(history, { ...action, rules } as PanelHistoryAction);
    assert.ok(next);
    history = next;
    stored = storedPanel(history.present) ?? stored;
  }
  return { history, stored };
}

/** The page as it opens at an address, with what the last visit left. */
function open(search: string, stored: string | null): Page {
  const opened = openPanel({ search, hash: "", stored }, rules, fallback);
  const history = panelHistoryReducer(null, { type: "init", state: opened.state, view: opened.view, kept: opened.kept, rules });
  assert.ok(history);
  return { history, stored: storedPanel(history.present) ?? stored };
}

const tab = (view: PresetId | null): Loose => ({ type: "view", view });
const drop = (id: string): Loose => ({ type: "apply", actions: [{ type: "removeWidget", id }] });
const range = (from: string): Loose => ({ type: "apply", actions: [{ type: "setRange", from, to: "2025-01-01" }] });
const widgets = (page: Page) => page.history.present.state.widgets;
const kept = (page: Page) => page.history.present.kept;

/** Nine widgets of the reader's own, on no view: the panel that was lost on 2026-12-22. */
function custom(): Page {
  const own = [...presetWidgets("fx").slice(0, 5), ...presetWidgets("prices").slice(0, 4)];
  const page = run(open("", null), { type: "apply", actions: [{ type: "replaceWidgets", widgets: own }] });
  assert.equal(page.history.present.view, null);
  assert.equal(widgets(page).length, 9);
  return page;
}
/** A view with one widget taken out. */
const changed = (view: PresetId): Page => run(open(viewSearch("", view, "es"), null), drop("w1"));

test("a tab over a customised panel leaves the storage alone, and a reload still has the panel", () => {
  for (const own of [custom(), changed("fx")]) {
    const debt = run(own, tab("debt"));
    assert.equal(debt.stored, own.stored);
    assert.deepEqual(widgets(debt), rules.widgetsOf("debt"));
    const aside = kept(debt);
    assert.ok(aside);
    assert.equal(aside.over, "view");
    assert.equal(aside.state, own.history.present.state);
    assert.equal(aside.view, own.history.present.view);
    assert.equal(shownInstead(aside, debt.history.present.view), "debt");

    // What the reader does there is not saved either.
    const edited = run(debt, drop("w2"), range("2024-01-01"));
    assert.equal(edited.stored, own.stored);
    assert.ok(isModified(edited.history.present, rules));

    // The click and the address say the same.
    const again = open("?vista=deuda", edited.stored);
    assert.equal(again.stored, own.stored);
    assert.deepEqual(widgets(again), rules.widgetsOf("debt"));
    assert.deepEqual(kept(again)?.state, aside.state);
    assert.equal(kept(again)?.view, aside.view);
    // Closed without choosing, and opened without a view: the reader's own panel.
    assert.deepEqual(widgets(open("", edited.stored)), widgets(own));
  }
});

test("a tab over an untouched view, or over an empty panel, asks nothing and is saved", () => {
  const debt = run(open("", null), tab("debt"));
  assert.ok(!kept(debt));
  assert.equal(debt.stored, storedPanel(debt.history.present));
  assert.equal(open("", debt.stored).history.present.view, "debt");

  // A range of the reader's own is the panel's: it goes along to the next view, so it is not lost.
  const ranged = run(open("", null), range("2024-01-01"), tab("debt"));
  assert.ok(!kept(ranged));
  assert.equal(ranged.history.present.state.range.from, "2024-01-01");

  let empty = open("", null);
  for (const widget of widgets(empty)) empty = run(empty, drop(widget.id));
  assert.ok(!kept(run(empty, tab("debt"))));
});

test("undo and the back button give the panel back, and it is saved again", () => {
  for (const own of [custom(), changed("fx")]) {
    const home = own.history.present.view;
    for (const back of [{ type: "undo" } as const, tab(home)]) {
      const returned = run(own, tab("debt"), back);
      assert.ok(!kept(returned));
      assert.deepEqual(widgets(returned), widgets(own));
      assert.equal(returned.history.present.view, home);
      // Links of the chat to its cards work again.
      assert.deepEqual(returned.history.present.serials, own.history.present.serials);
      const edited = run(returned, drop("w3"));
      assert.equal(edited.stored, storedPanel(edited.history.present));
      assert.notEqual(edited.stored, own.stored);
    }
  }
});

test("redo and the forward button set the panel aside again", () => {
  const own = custom();
  for (const [back, forward] of [[{ type: "undo" }, { type: "redo" }], [tab(null), tab("debt")]] as Array<[Loose, Loose]>) {
    const there = run(own, tab("debt"), back, forward);
    assert.equal(there.history.present.view, "debt");
    assert.deepEqual(kept(there)?.state.widgets, widgets(own));
    assert.equal(there.stored, own.stored);
  }
});

test("the back button gives the panel back after a reload too, when the visit has no history of it", () => {
  for (const own of [custom(), changed("fx")]) {
    const reloaded = open("?vista=deuda", run(own, tab("debt")).stored);
    const back = run(reloaded, tab(own.history.present.view));
    assert.ok(!kept(back));
    assert.deepEqual(widgets(back), widgets(own));
    // And from there, undo is the view over it again.
    const undone = run(back, { type: "undo" });
    assert.deepEqual(kept(undone)?.state.widgets, widgets(own));
    assert.equal(undone.stored, back.stored);
  }
});

test("a tab with a panel already set aside does not replace it", () => {
  const own = changed("fx");
  for (const first of [run(own, tab("debt")), open("?vista=deuda", own.stored)]) {
    const aside = kept(first);
    assert.ok(aside);
    // Also when the view being left has changes of its own.
    const on = run(first, drop("w2"), tab("markets"));
    assert.equal(kept(on), aside);
    assert.equal(on.stored, own.stored);
    assert.equal(shownInstead(aside, on.history.present.view), "markets");
    // The changes of the view that was left are still in this visit.
    assert.deepEqual(widgets(run(on, tab("debt"))), widgets(run(first, drop("w2"))));
  }
});

test("the tab of the view the panel was on restores it whole", () => {
  const own = run(changed("fx"), range("2024-01-01"));
  for (const away of [run(own, tab("debt")), open("?vista=deuda", own.stored)]) {
    const back = run(away, range("2010-01-01"), tab("markets"), tab("fx"));
    assert.ok(!kept(back));
    assert.deepEqual(back.history.present.state, own.history.present.state);
    assert.equal(back.stored, own.stored);
  }
});

test("a shared panel over the reader's own stays that way when they press a tab", () => {
  const own = changed("fx");
  const shared = changed("debt").history.present.state;
  const aside = { state: own.history.present.state, view: "fx", over: "panel", opened: "debt" } as const;
  const history = panelHistoryReducer(null, { type: "init", state: shared, view: "debt", kept: aside, rules });
  assert.ok(history);
  const page = run({ history, stored: own.stored }, tab("markets"));
  assert.equal(kept(page), aside);
  assert.equal(page.stored, own.stored);
  assert.equal(shownInstead(aside, page.history.present.view), "markets");
  assert.deepEqual(widgets(run(page, tab("fx"))), widgets(own));
});

test("keeping the view saves it, and undo and redo do not ask again", () => {
  const own = custom();
  const stays = run(own, tab("debt"), tab("markets"), { type: "keep" });
  assert.ok(!kept(stays));
  assert.equal(stays.stored, storedPanel(stays.history.present));
  for (const steps of [[{ type: "undo" }], [{ type: "undo" }, { type: "undo" }], [{ type: "undo" }, { type: "undo" }, { type: "redo" }]] as Loose[][]) {
    const moved = run(stays, ...steps);
    assert.ok(!kept(moved));
    assert.equal(moved.stored, storedPanel(moved.history.present));
  }
});

test("going back to the panel with the button keeps what was done before it", () => {
  const own = custom();
  const back = run(own, tab("debt"), drop("w1"), { type: "own" });
  assert.ok(!kept(back));
  assert.deepEqual(back.history.present.state, own.history.present.state);
  assert.equal(back.stored, own.stored);
  // The reader can still undo the edits they made to their own panel.
  assert.ok(back.history.past.includes(own.history.past[0]!));
});

test("a reset is a choice: the view as published is saved", () => {
  const clean = run(changed("fx"), { type: "view", view: "fx", clean: true });
  assert.ok(!kept(clean));
  assert.equal(clean.stored, storedPanel(clean.history.present));
});

test("a view the chat loads is saved, as before", () => {
  const loaded = run(custom(), { type: "apply", actions: [{ type: "replaceWidgets", widgets: presetWidgets("forecasts") }] });
  assert.equal(loaded.history.present.view, "forecasts");
  assert.ok(!kept(loaded));
  assert.equal(loaded.stored, storedPanel(loaded.history.present));
});
