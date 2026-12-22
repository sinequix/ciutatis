// Which panel is the reader's own, and when it is saved. No browser and no snapshot: `views.ts` is pure.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/views.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { presetWidgets, type DashboardAction, type DashboardState, type PresetId } from "@ciutatis/economy";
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

// What the chat sends: "cargá la vista de deuda", "reiniciá", "vaciá el panel" and the "Deshacer" of a reply.
const load = (view: PresetId): Loose => ({ type: "apply", actions: [{ type: "replaceWidgets", widgets: presetWidgets(view) }] });
const restart: Loose = { type: "apply", actions: [{ type: "replaceWidgets", widgets: presetWidgets("overview") }, { type: "clearCompare" }] };
const clear: Loose = { type: "apply", actions: [{ type: "replaceWidgets", widgets: [] }] };
const undoReply = (before: Page): Loose => ({ type: "apply", actions: [{ type: "load", state: before.history.present.state }] });

test("a view the chat loads over a customised panel leaves the storage alone", () => {
  for (const own of [custom(), changed("fx")]) {
    const debt = run(own, load("debt"));
    assert.equal(debt.stored, own.stored);
    assert.equal(debt.history.present.view, "debt");
    assert.deepEqual(widgets(debt), rules.widgetsOf("debt"));
    const aside = kept(debt);
    assert.ok(aside);
    assert.equal(aside.over, "view");
    assert.equal(aside.opened, "debt");
    assert.equal(aside.state, own.history.present.state);
    assert.equal(aside.view, own.history.present.view);
    assert.equal(shownInstead(aside, debt.history.present.view), "debt");

    // What is done there is not saved either, and closing the page without choosing loses nothing.
    const edited = run(debt, drop("w2"));
    assert.equal(kept(edited), aside);
    assert.equal(edited.stored, own.stored);
    assert.deepEqual(widgets(open("", edited.stored)), widgets(own));
  }
});

test("a view the chat loads over an untouched view, or over an empty panel, is saved", () => {
  for (const nothing of [open("", null), run(open("", null), range("2024-01-01")), run(custom(), clear)]) {
    const debt = run(nothing, load("debt"));
    assert.ok(!kept(debt));
    assert.equal(debt.history.present.view, "debt");
    assert.equal(debt.stored, storedPanel(debt.history.present));
  }
});

test("undo after a view the chat loaded gives the panel back, and redo sets it aside again", () => {
  for (const own of [custom(), changed("fx")]) {
    const debt = run(own, load("debt"));
    // The panel's button, the browser's back button and the button under the reply.
    for (const back of [{ type: "undo" } as const, tab(own.history.present.view), undoReply(own)]) {
      const returned = run(debt, back);
      assert.ok(!kept(returned));
      assert.equal(returned.history.present.view, own.history.present.view);
      assert.deepEqual(returned.history.present.state, own.history.present.state);
      assert.deepEqual(returned.history.present.serials, own.history.present.serials);
      const edited = run(returned, drop("w3"));
      assert.equal(edited.stored, storedPanel(edited.history.present));
      assert.notEqual(edited.stored, own.stored);
    }
    const again = run(debt, { type: "undo" }, { type: "redo" });
    assert.equal(again.history.present.view, "debt");
    assert.equal(kept(again)?.state, own.history.present.state);
    assert.equal(again.stored, own.stored);
  }
});

test("a view the chat loads with a panel already set aside keeps that panel", () => {
  const own = changed("fx");
  // The first one by the chat, by a tab and by the address, with changes of its own.
  for (const first of [run(own, load("debt")), run(own, tab("debt")), open("?vista=deuda", own.stored)]) {
    const aside = kept(first);
    assert.ok(aside);
    const on = run(first, drop("w2"), load("markets"));
    assert.equal(kept(on), aside);
    assert.equal(on.stored, own.stored);
    assert.equal(shownInstead(aside, on.history.present.view), "markets");
    // The view the panel was on: the chat shows it as published, because its reply says so. The tab gives the panel back.
    const same = run(on, load("fx"));
    assert.equal(kept(same), aside);
    assert.deepEqual(widgets(same), rules.widgetsOf("fx"));
    assert.equal(same.stored, own.stored);
    assert.deepEqual(widgets(run(same, tab("fx"))), widgets(own));
  }
});

test("the chat loads the published view over the reader's changes to it", () => {
  const own = changed("debt");
  const debt = run(own, load("debt"));
  assert.equal(kept(debt)?.state, own.history.present.state);
  assert.equal(debt.stored, own.stored);
  assert.deepEqual(widgets(debt), rules.widgetsOf("debt"));
  // The cards are new ones, so the chat's links to the old ones do not point at them.
  const old = new Set(Object.values(own.history.present.serials));
  assert.ok(Object.values(debt.history.present.serials).every((serial) => !old.has(serial)));
  assert.deepEqual(widgets(run(debt, tab("debt"))), widgets(own));
});

test("the chat's reset sets the panel aside with its comparison", () => {
  const compared: Loose = { type: "apply", actions: [{ type: "setCompare", a: "2023-12-01", b: "2024-12-01" }] };
  for (const own of [run(custom(), compared), run(changed("overview"), compared)]) {
    assert.ok(own.history.present.state.compare);
    const reset = run(own, restart);
    assert.equal(reset.history.present.view, "overview");
    assert.equal(reset.history.present.state.compare, null);
    assert.equal(kept(reset)?.state, own.history.present.state);
    assert.equal(reset.stored, own.stored);
    assert.deepEqual(run(reset, { type: "own" }).history.present.state, own.history.present.state);
  }
});

test("a message that loads a view and does more sets the panel aside too", () => {
  const view: DashboardAction = { type: "replaceWidgets", widgets: presetWidgets("debt") };
  const card: DashboardAction = { type: "addWidget", widget: presetWidgets("fx")[0]! };
  const mixed: Record<string, DashboardAction[]> = {
    "an added card": [view, card],
    "a changed card": [view, { type: "updateWidget", id: "w1", patch: { span: 4 } }],
    "a removed card": [view, { type: "removeWidget", id: "w1" }],
    "a range": [view, { type: "setRange", from: "2024-01-01", to: "2025-01-01" }],
    "a card added before the view": [card, view],
  };
  for (const own of [custom(), changed("fx"), changed("debt")]) {
    for (const [name, actions] of Object.entries(mixed)) {
      const page = run(own, { type: "apply", actions });
      const aside = kept(page);
      assert.ok(aside, name);
      assert.equal(page.stored, own.stored, name);
      // The panel before the whole message, and the notice names the view that was loaded.
      assert.equal(aside.state, own.history.present.state, name);
      assert.equal(aside.view, own.history.present.view, name);
      assert.equal(shownInstead(aside, page.history.present.view), "debt", name);
      assert.deepEqual(run(page, { type: "own" }).history.present.state, own.history.present.state, name);
      // With a panel already set aside, that one stays.
      assert.equal(kept(run(page, { type: "apply", actions })), aside, name);
    }
  }
  // Nothing to lose: saved, with what the message added.
  const page = run(open("", null), { type: "apply", actions: [view, card] });
  assert.ok(!kept(page));
  assert.equal(page.stored, storedPanel(page.history.present));
});

test("a panel the chat empties or builds whole is the reader's own, and is saved", () => {
  const built: Loose = { type: "apply", actions: [{ type: "replaceWidgets", widgets: presetWidgets("debt").slice(0, 3) }] };
  const builtAndMore: Loose = { type: "apply", actions: [{ type: "replaceWidgets", widgets: [] }, { type: "addWidget", widget: presetWidgets("debt")[0]! }] };
  for (const action of [clear, built, builtAndMore]) {
    const page = run(changed("fx"), action);
    assert.ok(!kept(page));
    assert.equal(page.history.present.view, null);
    assert.equal(page.stored, storedPanel(page.history.present));
  }
});

test("a message that loads a view and then empties the panel or builds it whole loads no view", () => {
  // "cargá la vista de deuda y vaciá el panel": the panel that stays is not the view, so no notice may name it.
  const debt = presetWidgets("debt");
  const emptied: Loose = { type: "apply", actions: [{ type: "replaceWidgets", widgets: debt }, { type: "replaceWidgets", widgets: [] }] };
  const rebuilt: Loose = { type: "apply", actions: [{ type: "replaceWidgets", widgets: debt }, { type: "replaceWidgets", widgets: debt.slice(0, 3) }] };
  for (const action of [emptied, rebuilt]) {
    const page = run(changed("fx"), action);
    assert.ok(!kept(page));
    assert.equal(page.history.present.view, null);
    assert.equal(page.stored, storedPanel(page.history.present));
  }
  // The other order ends on the view: the reader's panel is set aside.
  const page = run(changed("fx"), { type: "apply", actions: [{ type: "replaceWidgets", widgets: [] }, { type: "replaceWidgets", widgets: debt }] });
  assert.equal(kept(page)?.opened, "debt");
  assert.equal(page.history.present.view, "debt");
});

test("both buttons of the notice, after a view the chat loaded", () => {
  const own = custom();
  const debt = run(own, load("debt"));
  const back = run(debt, { type: "own" });
  assert.ok(!kept(back));
  assert.deepEqual(back.history.present.state, own.history.present.state);
  assert.deepEqual(back.history.present.serials, own.history.present.serials);
  assert.equal(back.stored, own.stored);

  const stays = run(debt, { type: "keep" });
  assert.ok(!kept(stays));
  assert.equal(stays.stored, storedPanel(stays.history.present));
  assert.ok(!kept(run(stays, { type: "undo" }, { type: "redo" })));
});

test("an edit that leaves a view as published again loads no view: it is saved", () => {
  const start = open("", null);
  const added = run(start, { type: "apply", actions: [{ type: "addWidget", widget: presetWidgets("debt")[0]! }] });
  assert.ok(isModified(added.history.present, rules));
  const extra = widgets(added).at(-1)!.id;
  // Taken out by hand, and with the button under the chat's reply that added it.
  for (const back of [drop(extra), undoReply(start)]) {
    const page = run(added, back);
    assert.equal(rules.viewOf(widgets(page)), "overview");
    assert.ok(!kept(page));
    assert.equal(page.stored, storedPanel(page.history.present));
  }
});
