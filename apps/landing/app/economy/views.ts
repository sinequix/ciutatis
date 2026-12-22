import {
  PRESET_IDS,
  SHARE_KEY,
  applyActions,
  compareOf,
  openDashboard,
  presetWidgets,
  type DashboardAction,
  type DashboardState,
  type PresetId,
  type WidgetSpec,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { clampIso } from "./lib";

/**
 * Which view the panel is on, its undo history and its address. Everything
 * here is a pure function: the dashboard component calls them and does the
 * reading and writing of the address and of the storage.
 */

type Range = { from: string; to: string };

// ── The address ────────────────────────────────────────────────────────────

const PARAM: Record<Locale, string> = { es: "vista", en: "view" };

/** Typed by preset, so a preset without a slug does not compile. English takes the preset's own id. */
const SLUG_ES: Record<PresetId, string> = {
  overview: "panorama",
  reserves: "reservas",
  fx: "dolar",
  prices: "precios",
  money: "dinero",
  fiscal: "fiscal",
  activity: "actividad",
  external: "externo",
  social: "empleo",
  debt: "deuda",
  markets: "mercados",
  analysis: "cruces",
  forecasts: "pronosticos",
};

/** The view an address names. Either parameter and either language's slug is read, so a link works on both pages. */
export function readView(search: string): PresetId | null {
  const params = new URLSearchParams(search);
  const slug = (params.get(PARAM.es) ?? params.get(PARAM.en))?.trim().toLowerCase();
  if (!slug) return null;
  return PRESET_IDS.find((id) => id === slug || SLUG_ES[id] === slug) ?? null;
}

/** The query of an address on this view. Any other parameter stays as it was. */
export function viewSearch(search: string, view: PresetId | null, locale: Locale): string {
  const params = new URLSearchParams(search);
  params.delete(PARAM.es);
  params.delete(PARAM.en);
  if (view) params.set(PARAM[locale], locale === "es" ? SLUG_ES[view] : view);
  const text = params.toString();
  return text ? `?${text}` : "";
}

export function hasSharedPanel(hash: string): boolean {
  return hash.replace(/^#/, "").startsWith(SHARE_KEY);
}

// ── What a view holds ──────────────────────────────────────────────────────

export interface PanelRules {
  known: (id: string) => boolean;
  /** What the snapshot covers. */
  limits: Range;
  /** The view whose widgets are exactly these, in this order. */
  viewOf: (widgets: WidgetSpec[]) => PresetId | null;
  widgetsOf: (view: PresetId) => WidgetSpec[];
}

/** Two panels with the same widgets in the same order are the same panel, whatever ids the widgets have. */
function widgetsKey(widgets: WidgetSpec[]): string {
  return JSON.stringify(widgets.map((widget) => ({ ...widget, id: "" })));
}

export function panelRules(known: (id: string) => boolean, limits: Range): PanelRules {
  const empty: DashboardState = { version: 1, range: limits, compare: null, widgets: [] };
  const widgets = new Map<PresetId, WidgetSpec[]>();
  const byKey = new Map<string, PresetId>();
  for (const view of PRESET_IDS) {
    // Through the reducer, so a series the snapshot does not have is dropped here as it is on the panel.
    const list = applyActions(empty, [{ type: "replaceWidgets", widgets: presetWidgets(view) }], known).widgets;
    widgets.set(view, list);
    if (list.length > 0) byKey.set(widgetsKey(list), view);
  }
  return {
    known,
    limits,
    viewOf: (list) => byKey.get(widgetsKey(list)) ?? null,
    widgetsOf: (view) => widgets.get(view) ?? [],
  };
}

/**
 * The panel is the reader's own work, so another one does not take its place without asking. An untouched view is
 * published and an empty panel holds nothing. The one rule for a press on a view, for a view the chat loads and for an
 * address that names one.
 */
export function hasOwnWork(widgets: WidgetSpec[], rules: PanelRules): boolean {
  return widgets.length > 0 && rules.viewOf(widgets) == null;
}

export interface KeptPanel {
  state: DashboardState;
  view: PresetId | null;
  /** What opened in its place: a panel from a link, or a view, by its address, by a press on its tab or by the chat. */
  over: "panel" | "view";
  /** The view that opened with it. The reader can go on to another one before they choose. */
  opened: PresetId | null;
}

/** Keeps every date inside what the snapshot covers. */
function withinLimits(state: DashboardState, limits: Range): DashboardState {
  const from = clampIso(state.range.from, limits.from, limits.to);
  const to = clampIso(state.range.to, limits.from, limits.to);
  const points = state.compare ? [state.compare.a, state.compare.b, ...(state.compare.more ?? [])] : [];
  const kept = points.map((date) => clampIso(date, limits.from, limits.to));
  const moved = kept.some((date, position) => date !== points[position]);
  if (from === state.range.from && to === state.range.to && !moved) return state;
  // Two points past the same end land on the same day: they are one point then.
  return { ...state, range: { from, to }, compare: moved ? compareOf(kept) : state.compare };
}

// ── History ────────────────────────────────────────────────────────────────

/**
 * A number per widget, given when the widget comes to the panel. Widget ids
 * are used again ("w11" is removed, the next one added is "w11", and every
 * view starts at "w1"), so an id alone cannot tell whether a widget the chat
 * drew ten messages ago is the one on the panel now.
 */
export type Serials = Readonly<Record<string, number>>;

export interface PanelEntry {
  state: DashboardState;
  /** The view the panel started from. Null for a panel that is no view: an emptied one, or one the chat built whole. */
  view: PresetId | null;
  serials: Serials;
  /**
   * The reader's own panel, when this one is over it. Nothing is saved until they choose. It is part of the step and not
   * of the page: undo to the reader's own panel leaves nothing set aside, and redo to the view over it sets it aside again.
   */
  kept: KeptPanel | null;
}

export interface PanelHistory {
  past: PanelEntry[];
  present: PanelEntry;
  future: PanelEntry[];
  nextSerial: number;
}

export type PanelHistoryAction =
  /** Puts a whole panel on the page and starts the history again. */
  | { type: "init"; state: DashboardState; view: PresetId | null; kept?: KeptPanel | null; rules: PanelRules }
  | { type: "apply"; actions: DashboardAction[]; rules: PanelRules }
  /** Goes to a view: as the reader left it in this visit, or as it is published when `clean`. */
  | { type: "view"; view: PresetId | null; clean?: boolean; rules: PanelRules }
  /** The reader chooses the panel that was set aside. */
  | { type: "own"; rules: PanelRules }
  /** The reader chooses what is on screen: nothing is set aside any more, in any step. */
  | { type: "keep" }
  | { type: "undo" }
  | { type: "redo" };

const MAX_HISTORY = 60;

/** Widgets that stay keep their number and the others get a new one. */
function numbered(widgets: WidgetSpec[], next: number, stays: (widget: WidgetSpec) => number | undefined): { serials: Serials; next: number } {
  const serials: Record<string, number> = {};
  let serial = next;
  for (const widget of widgets) serials[widget.id] = stays(widget) ?? serial++;
  return { serials, next: serial };
}

function pushed(history: PanelHistory, present: PanelEntry, nextSerial: number): PanelHistory {
  return { past: [...history.past, history.present].slice(-MAX_HISTORY), present, future: [], nextSerial };
}

/** The panel of a view as the reader last had it in this visit. */
function lastOf(history: PanelHistory, view: PresetId | null): PanelEntry | null {
  for (let i = history.past.length - 1; i >= 0; i -= 1) {
    const entry = history.past[i];
    if (entry?.view === view) return entry;
  }
  return history.future.find((entry) => entry.view === view) ?? null;
}

function applied(history: PanelHistory, actions: DashboardAction[], rules: PanelRules): PanelHistory {
  let entry = history.present;
  let next = history.nextSerial;
  /**
   * The published view the batch put in place of the whole panel, whatever cards it added or changed after. A later
   * replacement of the whole panel that is no view (an empty panel, a panel built whole) loads none.
   */
  let loaded: PresetId | null = null;
  for (const action of actions) {
    const state = applyActions(entry.state, [action], rules.known);
    if (state === entry.state) continue;
    // Going back to a panel of this visit brings its view and its numbers back too.
    const source = action.type === "load" ? [...history.past, history.present, ...history.future].find((item) => item.state === action.state) : undefined;
    if (source) {
      entry = source;
      continue;
    }
    if (state.widgets === entry.state.widgets) {
      entry = { ...entry, state };
      continue;
    }
    const whole = action.type === "replaceWidgets" || action.type === "load";
    const before = entry.serials;
    const given = numbered(state.widgets, next, (widget) => (whole ? undefined : before[widget.id]));
    next = given.next;
    // A panel changed by hand still belongs to its view. An empty one, or one put together whole, belongs to none.
    const kept = whole || state.widgets.length === 0 ? null : entry.view;
    const published = rules.viewOf(state.widgets);
    if (action.type === "replaceWidgets") loaded = published;
    entry = { ...entry, state, view: published ?? kept, serials: given.serials };
  }
  const state = withinLimits(entry.state, rules.limits);
  if (state !== entry.state) entry = { ...entry, state };
  if (entry === history.present || state === history.present.state) return history;
  // A view the chat loads goes over the reader's own panel as a press on its tab does, also when the same message adds a
  // card to it. An edit that happens to leave a view as published (a card added and taken out again), or the undo of a
  // reply, loads none: it is the reader's panel.
  const { present } = history;
  if (loaded && !entry.kept && hasOwnWork(present.state.widgets, rules)) {
    // The panel before the whole batch: a reset replaces the widgets first and takes the comparison out after.
    entry = { ...entry, kept: { state: present.state, view: present.view, over: "view", opened: loaded } };
  }
  return pushed(history, entry, next);
}

/** The panel that was set aside, back whole: its widgets, its range and its comparison. What was over it stays in the history. */
function restored(history: PanelHistory, kept: KeptPanel, rules: PanelRules): PanelHistory {
  const state = withinLimits(kept.state, rules.limits);
  // A panel of this visit keeps its numbers, so the chat's links to its cards work again.
  const source = [...history.past, ...history.future].find((entry) => entry.state.widgets === state.widgets);
  const given = numbered(state.widgets, history.nextSerial, (widget) => source?.serials[widget.id]);
  return pushed(history, { state, view: kept.view, serials: given.serials, kept: null }, given.next);
}

function opened(history: PanelHistory, view: PresetId | null, clean: boolean, rules: PanelRules): PanelHistory {
  const { present } = history;
  const left = clean ? null : lastOf(history, view);
  const own = clean ? null : present.kept;
  // The view of the reader's own panel is that panel. "No view" can also be one they emptied since, which is then the last one.
  if (own && own.view === view && (view || !left || left.state.widgets === own.state.widgets)) return restored(history, own, rules);
  if (present.view === view && !clean) return history;
  // The first panel set aside is the reader's own: going on to more views does not replace it. A reset is their choice, and sets nothing aside.
  const kept: KeptPanel | null =
    present.kept ?? (!clean && hasOwnWork(present.state.widgets, rules) ? { state: present.state, view: present.view, over: "view", opened: view } : null);
  // The range and the comparison are the panel's, not the view's: they stay as they are.
  if (left) return pushed(history, { state: { ...present.state, widgets: left.state.widgets }, view, serials: left.serials, kept }, history.nextSerial);
  if (!view || rules.viewOf(present.state.widgets) === view) return history;
  const widgets = rules.widgetsOf(view);
  const now = new Map(present.view === view ? present.state.widgets.map((widget) => [widget.id, JSON.stringify(widget)]) : []);
  const given = numbered(widgets, history.nextSerial, (widget) => (now.get(widget.id) === JSON.stringify(widget) ? present.serials[widget.id] : undefined));
  return pushed(history, { state: { ...present.state, widgets }, view, serials: given.serials, kept }, given.next);
}

export function panelHistoryReducer(history: PanelHistory | null, action: PanelHistoryAction): PanelHistory | null {
  if (action.type === "init") {
    const state = withinLimits(action.state, action.rules.limits);
    // The count goes on, so a widget the chat drew before does not match one of the new panel.
    const given = numbered(state.widgets, history?.nextSerial ?? 1, () => undefined);
    return { past: [], present: { state, view: action.view, serials: given.serials, kept: action.kept ?? null }, future: [], nextSerial: given.next };
  }
  if (!history) return history;
  if (action.type === "apply") return applied(history, action.actions, action.rules);
  if (action.type === "view") return opened(history, action.view, action.clean === true, action.rules);
  if (action.type === "own") return history.present.kept ? restored(history, history.present.kept, action.rules) : history;
  if (action.type === "keep") {
    const settled = (entry: PanelEntry): PanelEntry => (entry.kept ? { ...entry, kept: null } : entry);
    return { ...history, past: history.past.map(settled), present: settled(history.present), future: history.future.map(settled) };
  }
  if (action.type === "undo") {
    const previous = history.past[history.past.length - 1];
    if (!previous) return history;
    return { ...history, past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] };
  }
  const [next, ...rest] = history.future;
  if (!next) return history;
  return { ...history, past: [...history.past, history.present], present: next, future: rest };
}

/** The reader changed the widgets of the view the panel is on. */
export function isModified(entry: PanelEntry, rules: PanelRules): boolean {
  return entry.view != null && rules.viewOf(entry.state.widgets) !== entry.view;
}

// ── Opening the page ───────────────────────────────────────────────────────

/**
 * What goes to the storage: the panel, with the view it is on beside it. A reader of the panel alone ignores the view.
 * Null for a panel that is over the reader's own: the storage keeps theirs until they choose.
 */
export function storedPanel(panel: Pick<PanelEntry, "state" | "view"> & Partial<Pick<PanelEntry, "kept">>): string | null {
  return panel.kept ? null : JSON.stringify({ ...panel.state, view: panel.view });
}

function storedView(stored: string | null): PresetId | null {
  try {
    const value = stored ? (JSON.parse(stored) as { view?: unknown } | null)?.view : null;
    return PRESET_IDS.find((id) => id === value) ?? null;
  } catch {
    return null;
  }
}

/**
 * What is on screen in place of the reader's own panel, for the notice that offers it back: the shared panel while the
 * page is still on it, or the view the reader is on now. Null for a panel that is neither.
 */
export function shownInstead(kept: KeptPanel, view: PresetId | null): "panel" | PresetId | null {
  return kept.over === "panel" && kept.opened === view ? "panel" : view;
}

export interface OpenedPanel {
  state: DashboardState;
  view: PresetId | null;
  /** The reader's own panel, when the address shows another one over it. */
  kept: KeptPanel | null;
}

/**
 * What the page opens with. In this order:
 * 1. A shared panel (`#panel=`) wins. `?vista=` beside it only says which view it started from.
 * 2. A view in the address. The saved panel opens when it is that same view, with the reader's changes. When it is
 *    another one with changes, the named view opens over it and the reader chooses; without changes there is nothing to lose.
 * 3. The saved panel.
 * 4. The overview.
 */
export function openPanel(
  input: { search: string; hash: string; stored: string | null },
  rules: PanelRules,
  fallback: DashboardState,
): OpenedPanel {
  const { state, fromLink, kept } = openDashboard({ hash: input.hash, stored: input.stored }, rules.known);
  const named = readView(input.search);
  const saved = storedView(input.stored);

  if (state && fromLink) {
    const view = rules.viewOf(state.widgets) ?? (state.widgets.length > 0 ? named : null);
    return {
      state,
      view,
      kept: kept ? { state: kept, view: rules.viewOf(kept.widgets) ?? saved, over: "panel", opened: view } : null,
    };
  }
  if (!state) {
    const view = named ?? "overview";
    return { state: { ...fallback, widgets: rules.widgetsOf(view) }, view, kept: null };
  }
  const exact = rules.viewOf(state.widgets);
  const view = exact ?? saved;
  if (!named || named === view) return { state, view, kept: null };
  return {
    state: { ...state, widgets: rules.widgetsOf(named) },
    view: named,
    kept: hasOwnWork(state.widgets, rules) ? { state, view, over: "view", opened: named } : null,
  };
}
