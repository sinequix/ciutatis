import {
  MARKS,
  MAX_WIDGETS,
  MAX_WIDGET_SERIES,
  PRESET_IDS,
  SHARE_KEY,
  TRANSFORMS,
  WIDGET_KINDS,
  applyActions,
  compareOf,
  comparePoints,
  isSeriesId,
  normalizeWidget,
  openDashboard,
  presetWidgets,
  seriesRefIds,
  type CombineOp,
  type CompareSpec,
  type DashboardAction,
  type DashboardState,
  type Mark,
  type PresetId,
  type SeriesRef,
  type Transform,
  type WidgetKind,
  type WidgetSpan,
  type WidgetSpec,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { clampIso, isIsoDay } from "./lib";
import type { OpenSaved } from "./saved";

/**
 * Which view the panel is on, its undo history and its address. Everything
 * here is a pure function: the dashboard component calls them and does the
 * reading and writing of the address and of the storage.
 *
 * What is on screen is one of two things: the reader's draft, which lives in
 * this browser, or a panel of their account that is open. The history keeps the
 * last state of each one apart from its steps (`draft` and `panels`), and those
 * two are what goes to the storage. So no step, and no undo, can write one over
 * the other. Nothing here writes to the account.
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

const SAVED_PARAM: Record<Locale, string> = { es: "guardado", en: "saved" };

/** The account panel an address names. It opens only for its owner: the id alone gives nobody anything. */
export function readSaved(search: string): string | null {
  const params = new URLSearchParams(search);
  const id = (params.get(SAVED_PARAM.es) ?? params.get(SAVED_PARAM.en))?.trim().toLowerCase();
  return id && /^[0-9a-f-]{8,64}$/.test(id) ? id : null;
}

/** The query of an address on this view, or on this panel of the account. Any other parameter stays as it was. */
export function viewSearch(search: string, view: PresetId | null, locale: Locale, panel: string | null = null): string {
  const params = new URLSearchParams(search);
  for (const name of [PARAM.es, PARAM.en, SAVED_PARAM.es, SAVED_PARAM.en]) params.delete(name);
  if (panel) params.set(SAVED_PARAM[locale], panel);
  else if (view) params.set(PARAM[locale], locale === "es" ? SLUG_ES[view] : view);
  const text = params.toString();
  return text ? `?${text}` : "";
}

export function hasSharedPanel(hash: string): boolean {
  return hash.replace(/^#/, "").startsWith(SHARE_KEY);
}

// ── Permalinks ─────────────────────────────────────────────────────────────

const FROM_PARAM: Record<Locale, string> = { es: "desde", en: "from" };
const TO_PARAM: Record<Locale, string> = { es: "hasta", en: "to" };
const COMPARE_PARAM: Record<Locale, string> = { es: "comparar", en: "compare" };
const SERIES_PARAM: Record<Locale, string> = { es: "series", en: "series" };
const WIDGETS_PARAM: Record<Locale, string> = { es: "paneles", en: "widgets" };

const PERMALINK_PARAMS = [
  FROM_PARAM.es,
  FROM_PARAM.en,
  TO_PARAM.es,
  TO_PARAM.en,
  COMPARE_PARAM.es,
  COMPARE_PARAM.en,
  SERIES_PARAM.es,
  SERIES_PARAM.en,
  WIDGETS_PARAM.es,
  WIDGETS_PARAM.en,
];

const COMBINE: CombineOp[] = ["ratio", "diff", "sum", "product"];

/** What a permalink can restore. A field that is missing or invalid is left out, and the page keeps what it had. */
export interface PanelQuery {
  from: string | null;
  to: string | null;
  compare: CompareSpec | null;
  series: string[] | null;
  widgets: WidgetSpec[] | null;
}

function firstParam(params: URLSearchParams, names: Record<Locale, string>): string | null {
  const value = (params.get(names.es) ?? params.get(names.en))?.trim();
  return value ? value : null;
}

function readDay(value: string | null): string | null {
  return value && isIsoDay(value) ? value : null;
}

function splitTop(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of text) {
    if (char === "(") depth += 1;
    else if (char === ")" && depth > 0) depth -= 1;
    if (char === separator && depth === 0) {
      parts.push(current);
      current = "";
    } else current += char;
  }
  parts.push(current);
  return parts;
}

function readRef(text: string, known?: (id: string) => boolean): SeriesRef | null {
  const token = text.trim();
  if (!token) return null;
  const ok = (id: string) => isSeriesId(id) && (!known || known(id));
  if (ok(token)) return { id: token };
  const combined = /^(ratio|diff|sum|product)\(([^,()]+),([^,()]+)\)$/.exec(token);
  if (combined && COMBINE.includes(combined[1] as CombineOp) && ok(combined[2]!) && ok(combined[3]!)) {
    return { op: combined[1] as CombineOp, a: combined[2]!, b: combined[3]! };
  }
  const formula = /^expr\((.+)\)$/.exec(token);
  if (formula) {
    const ref = normalizeWidget({ kind: "chart", series: [{ expr: formula[1] }] }, "w1", known)?.series[0];
    return ref ?? null;
  }
  return null;
}

function writeRef(ref: SeriesRef): string {
  if ("id" in ref) return ref.id;
  if ("expr" in ref) return `expr(${ref.expr})`;
  return `${ref.op}(${ref.a},${ref.b})`;
}

function readSeriesList(value: string | null, known?: (id: string) => boolean): string[] | null {
  if (!value) return null;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const part of value.split(",")) {
    const id = part.trim();
    if (!isSeriesId(id) || (known && !known(id)) || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length >= MAX_WIDGETS * MAX_WIDGET_SERIES) break;
  }
  return ids.length > 0 ? ids : null;
}

function readWidgets(value: string | null, known?: (id: string) => boolean): WidgetSpec[] | null {
  if (!value) return null;
  const widgets: WidgetSpec[] = [];
  for (const token of splitTop(value, ";")) {
    if (widgets.length >= MAX_WIDGETS) break;
    const fields = splitTop(token, "|");
    if (fields.length < 5) continue;
    const kind = fields[0]?.trim() as WidgetKind;
    const span = Number(fields[1]);
    const transform = fields[2]?.trim() as Transform;
    const mark = fields[3]?.trim() as Mark;
    if (!WIDGET_KINDS.includes(kind) || ![1, 2, 3, 4].includes(span) || !TRANSFORMS.includes(transform) || !MARKS.includes(mark)) continue;
    const series = splitTop(fields.slice(4).join("|"), ",")
      .map((item) => readRef(item, known))
      .filter((item): item is SeriesRef => item != null);
    const widget = normalizeWidget({ kind, span: span as WidgetSpan, transform, mark, series }, `w${widgets.length + 1}`, known);
    if (widget) widgets.push(widget);
  }
  return widgets.length > 0 ? widgets : null;
}

function writeWidgets(widgets: WidgetSpec[]): string {
  return widgets
    .map((widget) => [widget.kind, String(widget.span), widget.transform, widget.mark, widget.series.map(writeRef).join(",")].join("|"))
    .join(";");
}

/** Series the panel draws, in the order they first appear. Combined series and formulas contribute each published id. */
export function selectedSeries(widgets: WidgetSpec[]): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const widget of widgets) {
    for (const ref of widget.series) {
      for (const id of seriesRefIds(ref)) {
        if (seen.has(id)) continue;
        seen.add(id);
        ids.push(id);
      }
    }
  }
  return ids;
}

function sameIds(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function widgetsForSeries(ids: string[], known: (id: string) => boolean, limits: Range): WidgetSpec[] {
  const drafts = [];
  for (let index = 0; index < ids.length && drafts.length < MAX_WIDGETS; index += MAX_WIDGET_SERIES) {
    drafts.push({ kind: "chart" as const, series: ids.slice(index, index + MAX_WIDGET_SERIES).map((id) => ({ id })) });
  }
  return applyActions({ version: 1, range: limits, compare: null, widgets: [] }, [{ type: "replaceWidgets", widgets: drafts }], known).widgets;
}

function orderedRange(from: string, to: string): Range {
  return from <= to ? { from, to } : { from: to, to: from };
}

/** Reads range, comparison, series and widgets from a query. Invalid values are ignored. */
export function readPanelQuery(search: string, known?: (id: string) => boolean): PanelQuery {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const from = readDay(firstParam(params, FROM_PARAM));
  const to = readDay(firstParam(params, TO_PARAM));
  const compareText = firstParam(params, COMPARE_PARAM);
  const compare = compareText ? compareOf(compareText.split(",").map((item) => item.trim()).filter(isIsoDay)) : null;
  return {
    from,
    to,
    compare,
    series: readSeriesList(firstParam(params, SERIES_PARAM), known),
    widgets: readWidgets(firstParam(params, WIDGETS_PARAM), known),
  };
}

/** True when the address names a range, a comparison, series or widgets. */
export function hasPanelQuery(search: string): boolean {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return PERMALINK_PARAMS.some((name) => params.has(name));
}

/**
 * Writes the panel into the query. View and saved-panel parameters stay as `viewSearch` writes them.
 * Widgets go in only when they are not the published view, so a view link stays short.
 */
export function panelSearch(
  search: string,
  input: { view: PresetId | null; panel?: string | null; state: DashboardState; published?: boolean },
  locale: Locale,
): string {
  const base = viewSearch(search, input.view, locale, input.panel ?? null);
  const params = new URLSearchParams(base.startsWith("?") ? base.slice(1) : base);
  for (const name of PERMALINK_PARAMS) params.delete(name);
  params.set(FROM_PARAM[locale], input.state.range.from);
  params.set(TO_PARAM[locale], input.state.range.to);
  const points = comparePoints(input.state.compare);
  if (points.length >= 2) params.set(COMPARE_PARAM[locale], points.join(","));
  const series = selectedSeries(input.state.widgets);
  if (series.length > 0) params.set(SERIES_PARAM[locale], series.join(","));
  if (!input.published && input.state.widgets.length > 0) params.set(WIDGETS_PARAM[locale], writeWidgets(input.state.widgets));
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** Puts valid query values on a panel. Unknown series and widgets are dropped; the rest of the panel stays. */
export function applyPanelQuery(state: DashboardState, view: PresetId | null, search: string, rules: PanelRules): { state: DashboardState; view: PresetId | null } {
  if (!hasPanelQuery(search)) return { state, view };
  const query = readPanelQuery(search, rules.known);
  let next = state;
  if (query.from || query.to) {
    const range = orderedRange(
      clampIso(query.from ?? next.range.from, rules.limits.from, rules.limits.to),
      clampIso(query.to ?? next.range.to, rules.limits.from, rules.limits.to),
    );
    next = { ...next, range };
  }
  if (query.compare) next = { ...next, compare: query.compare };
  if (query.widgets) {
    next = { ...next, widgets: query.widgets };
    return { state: next, view: rules.viewOf(next.widgets) ?? view };
  }
  if (query.series && !sameIds(selectedSeries(next.widgets), query.series)) {
    next = { ...next, widgets: widgetsForSeries(query.series, rules.known, rules.limits) };
    return { state: next, view: rules.viewOf(next.widgets) };
  }
  return { state: next, view };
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

/** The reader's draft: what the storage of this browser holds, whatever is on screen. */
export type DraftPanel = Pick<KeptPanel, "state" | "view">;

/** The panel of the account the reader was on before this step, for the notice that offers it back. */
export interface LeftPanel {
  id: string;
  title: string;
  /** They went to their draft, or kept what is on screen. The page opens there next time, and not on the panel. */
  chosen: boolean;
}

/** Keeps every date inside what the snapshot covers. */
export function withinLimits(state: DashboardState, limits: Range): DashboardState {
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
  /** The panel of the account this step belongs to. Null for the draft and for what opens over it. A panel of the account is on no view. */
  panel: string | null;
  left: LeftPanel | null;
}

export interface PanelHistory {
  past: PanelEntry[];
  present: PanelEntry;
  future: PanelEntry[];
  nextSerial: number;
  /** Not part of a step, and what the storage gets. Null when there is none: it was saved in the account, or discarded. */
  draft: DraftPanel | null;
  /** The panels of the account opened in this visit, with the reader's edits. Their version is here, so an undo does not change it. */
  panels: Readonly<Record<string, OpenSaved>>;
}

export type PanelHistoryAction =
  /** Puts a whole panel on the page and starts the history again. With `panel`, one of the account, and then `draft` is the reader's own. */
  | { type: "init"; state: DashboardState; view: PresetId | null; kept?: KeptPanel | null; panel?: OpenSaved; draft?: DraftPanel | null; rules: PanelRules }
  /** Opens a panel of the account. What was on screen stays where it was: the draft in the browser, another panel's edits with it. */
  | { type: "open"; panel: OpenSaved; rules: PanelRules }
  /** Goes back to a panel opened in this visit, as the reader left it. */
  | { type: "panel"; id: string; rules: PanelRules }
  /** Goes to the draft, as it was left. */
  | { type: "draft"; rules: PanelRules }
  /** The account took the panel. `sent` is what was on screen then, and `whole` is false when the server left something out. */
  | { type: "saved"; panel: OpenSaved; sent: DashboardState; whole: boolean }
  /** Puts the open panel back as the account has it. Undo is the way back to the edits. */
  | { type: "revert"; rules: PanelRules }
  /** The name and the note changed, and with them the version: from `from` to `updatedAt`. */
  | { type: "renamed"; id: string; title: string; note: string; from: string; updatedAt: string }
  /** The account has a newer version than the one these edits were made on. */
  | { type: "newer"; id: string; updatedAt: string }
  /** The panel was deleted. Its steps go, so an undo cannot bring it back as a draft. */
  | { type: "forget"; id: string; rules: PanelRules }
  /** Somebody else is signed in now, or nobody is: no step has, or names, a panel of the one before. The draft is of the browser, and stays. */
  | { type: "newPerson"; rules: PanelRules }
  /** The page is on something else, and the panel that was open the last time is offered beside it. */
  | { type: "beside"; left: LeftPanel }
  /** The reader closed the notice about the panel they left. Its edits stay stored. */
  | { type: "leave" }
  /** The reader does not want the draft. `recover` is the way back. */
  | { type: "discard"; rules: PanelRules }
  | { type: "recover"; draft: DraftPanel; rules: PanelRules }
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
  return { ...history, past: [...history.past, history.present].slice(-MAX_HISTORY), present, future: [], nextSerial };
}

/** The panel of a view as the reader last had it in this visit. A panel of the account is no view's. */
function lastOf(history: PanelHistory, view: PresetId | null): PanelEntry | null {
  const fits = (entry: PanelEntry) => entry.panel == null && entry.view === view;
  for (let i = history.past.length - 1; i >= 0; i -= 1) {
    const entry = history.past[i];
    if (entry && fits(entry)) return entry;
  }
  return history.future.find(fits) ?? null;
}

/** The panel of the account that is on screen, or was before, for the notice of what opens now. */
function leaving(history: PanelHistory, chosen: boolean): LeftPanel | null {
  const { panel, left } = history.present;
  if (panel == null) return left && chosen && !left.chosen ? { ...left, chosen } : left;
  return { id: panel, title: history.panels[panel]?.title ?? "", chosen };
}

/** A step of this visit that comes back on screen. When it takes the place of a panel of the account, it says which one. */
function arriving(history: PanelHistory, entry: PanelEntry): PanelEntry {
  const { panel } = history.present;
  return panel != null && entry.panel !== panel ? { ...entry, left: leaving(history, true) } : entry;
}

/**
 * The reader's own draft, when a view is about to open over it. From a panel of the account the draft is not on screen,
 * and the view would be saved in its place all the same.
 */
function setAside(history: PanelHistory, view: PresetId | null, rules: PanelRules): KeptPanel | null {
  const { present, draft } = history;
  if (present.kept) return present.kept;
  const own: DraftPanel | null = present.panel == null ? present : draft;
  return own && hasOwnWork(own.state.widgets, rules) ? { state: own.state, view: own.view, over: "view", opened: view } : null;
}

function applied(history: PanelHistory, actions: DashboardAction[], rules: PanelRules): PanelHistory {
  const from = history.present;
  let entry = from;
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
    const known = action.type === "load" ? [...history.past, history.present, ...history.future].filter((item) => item.state === action.state) : [];
    const source = known.find((item) => item.panel === from.panel) ?? known[0];
    if (source) {
      entry = arriving(history, source);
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
    if (action.type === "replaceWidgets") {
      loaded = published;
      // A published view is not the panel of the account that was open: it starts a draft. Anything else the chat does to
      // that panel, also emptying it, is an edit of it, which is not saved until the reader says so.
      if (from.panel != null && entry.panel !== (published ? null : from.panel)) {
        entry = published ? { ...entry, panel: null, left: leaving(history, false), kept: null } : { ...entry, panel: from.panel, left: from.left, kept: null };
      }
    }
    entry = { ...entry, state, view: entry.panel != null ? null : (published ?? kept), serials: given.serials };
  }
  const state = withinLimits(entry.state, rules.limits);
  if (state !== entry.state) entry = { ...entry, state };
  if (entry === history.present || state === history.present.state) return history;
  // A view the chat loads goes over the reader's own panel as a press on its tab does, also when the same message adds a
  // card to it. An edit that happens to leave a view as published (a card added and taken out again), or the undo of a
  // reply, loads none: it is the reader's panel.
  // `setAside` takes the panel before the whole batch: a reset replaces the widgets first and takes the comparison out after.
  if (loaded && !entry.kept) entry = { ...entry, kept: setAside(history, loaded, rules) };
  return pushed(history, entry, next);
}

/** Puts a whole panel on screen as the next step. What was there stays in the history. */
function shown(history: PanelHistory, to: Pick<PanelEntry, "state" | "view" | "panel" | "left">, rules: PanelRules): PanelHistory {
  const state = withinLimits(to.state, rules.limits);
  // A panel of this visit keeps its numbers, so the chat's links to its cards work again.
  const source = [...history.past, history.present, ...history.future].find((entry) => entry.state.widgets === state.widgets);
  const given = numbered(state.widgets, history.nextSerial, (widget) => source?.serials[widget.id]);
  return pushed(history, { ...to, state, serials: given.serials, kept: null }, given.next);
}

/** The reader's draft, back whole: its widgets, its range and its comparison. */
function restored(history: PanelHistory, own: DraftPanel, rules: PanelRules): PanelHistory {
  return shown(history, { state: own.state, view: own.view, panel: null, left: leaving(history, true) }, rules);
}

/** The draft, or the overview when there is none: whoever leaves a panel has to land on something. */
function toDraft(history: PanelHistory, rules: PanelRules): PanelHistory {
  const overview: DraftPanel = { state: { ...history.present.state, compare: null, widgets: rules.widgetsOf("overview") }, view: "overview" };
  return restored(history, history.draft ?? overview, rules);
}

function opened(history: PanelHistory, view: PresetId | null, clean: boolean, rules: PanelRules): PanelHistory {
  const { present, draft } = history;
  if (present.panel != null) {
    // From a panel of the account, the view the draft is on is the draft. So is the address without a view, for a draft that is on none.
    if (!clean && draft && draft.view === view && (!view || hasOwnWork(draft.state.widgets, rules))) return restored(history, draft, rules);
    if (!view) return history;
  }
  const left = clean ? null : lastOf(history, view);
  const own = clean ? null : present.kept;
  // The view of the reader's own panel is that panel. "No view" can also be one they emptied since, which is then the last one.
  if (own && own.view === view && (view || !left || left.state.widgets === own.state.widgets)) return restored(history, own, rules);
  if (present.view === view && !clean) return history;
  // The first panel set aside is the reader's own: going on to more views does not replace it. A reset is their choice, and sets nothing aside.
  const kept = clean && present.panel == null ? present.kept : setAside(history, view, rules);
  const to = { view, kept, panel: null, left: leaving(history, false) };
  // The range and the comparison are the panel's, not the view's: they stay as they are.
  if (left) return pushed(history, { ...to, state: { ...present.state, widgets: left.state.widgets }, serials: left.serials }, history.nextSerial);
  // A panel of the account with the widgets of a view is still another panel than the view.
  if (!view || (present.panel == null && rules.viewOf(present.state.widgets) === view)) return history;
  const widgets = rules.widgetsOf(view);
  const now = new Map(present.view === view ? present.state.widgets.map((widget) => [widget.id, JSON.stringify(widget)]) : []);
  const given = numbered(widgets, history.nextSerial, (widget) => (now.get(widget.id) === JSON.stringify(widget) ? present.serials[widget.id] : undefined));
  return pushed(history, { ...to, state: { ...present.state, widgets }, serials: given.serials }, given.next);
}

// ── Panels of the account ──────────────────────────────────────────────────

const everyStep = (history: PanelHistory, change: (entry: PanelEntry) => PanelEntry): PanelHistory => ({
  ...history,
  past: history.past.map(change),
  present: change(history.present),
  future: history.future.map(change),
});

/**
 * The account has the panel now. A panel saved for the first time, or as a copy, is what is on screen from here on. The
 * steps that led to it go with it, back to the last change of view: an undo is then an edit of the saved panel, and not
 * a jump to a draft that no longer exists.
 */
function savedAs(history: PanelHistory, panel: OpenSaved, sent: DashboardState, whole: boolean): PanelHistory {
  const { present } = history;
  const from = present.panel;
  const before = history.panels[panel.id];
  // What the server left out goes from the screen too. What the reader changed while it travelled is an edit on top of it.
  const settle = (state: DashboardState) => (state === sent && !whole ? panel.saved : state);
  if (before) {
    const next = { ...history, panels: { ...history.panels, [panel.id]: { ...panel, work: settle(before.work) } } };
    // What was left out goes as a step, so an undo brings it back to the screen.
    return from === panel.id && settle(present.state) !== present.state ? pushed(next, { ...present, state: panel.saved }, history.nextSerial) : next;
  }
  const panels: Record<string, OpenSaved> = { ...history.panels, [panel.id]: panel };
  // They went on to something else while it travelled. The panel is in the account, and nothing on screen changes.
  if (present.state !== sent) return { ...history, panels };
  // The edits of the panel this is a copy of are in the copy.
  const source = from != null ? panels[from] : undefined;
  if (source && whole) panels[source.id] = { ...source, work: source.saved };
  const same = (entry: PanelEntry | undefined) => entry != null && entry.panel === from && entry.view === present.view && entry.kept === present.kept;
  let first = history.past.length;
  while (first > 0 && same(history.past[first - 1])) first -= 1;
  let last = 0;
  while (same(history.future[last])) last += 1;
  const moved = (entry: PanelEntry): PanelEntry => ({ ...entry, panel: panel.id, view: null, kept: null });
  return {
    ...history,
    panels,
    past: [...history.past.slice(0, first), ...history.past.slice(first).map(moved)],
    present: { ...moved(present), state: settle(present.state) },
    future: [...history.future.slice(0, last).map(moved), ...history.future.slice(last)],
    // The draft is that panel now. It stays when the server left something out of it, or when another panel was saved.
    draft: from == null && !present.kept && whole ? null : history.draft,
  };
}

function forgotten(history: PanelHistory, id: string, rules: PanelRules): PanelHistory {
  const panels = Object.fromEntries(Object.entries(history.panels).filter(([key]) => key !== id));
  const next = history.present.panel === id ? toDraft(history, rules) : history;
  const stays = (entry: PanelEntry) => entry.panel !== id;
  const without = { ...next, panels, past: next.past.filter(stays), future: next.future.filter(stays) };
  return everyStep(without, (entry) => (entry.left?.id === id ? { ...entry, left: null } : entry));
}

/** Keeps the draft and the panels of the account up to date with what is on screen. The one place that says which of them a step belongs to. */
function shelved(history: PanelHistory): PanelHistory {
  const { present, draft, panels } = history;
  if (present.panel != null) {
    const panel = panels[present.panel];
    return !panel || panel.work === present.state ? history : { ...history, panels: { ...panels, [panel.id]: { ...panel, work: present.state } } };
  }
  const own: DraftPanel = present.kept ?? present;
  return draft && draft.state === own.state && draft.view === own.view ? history : { ...history, draft: { state: own.state, view: own.view } };
}

export function panelHistoryReducer(history: PanelHistory | null, action: PanelHistoryAction): PanelHistory | null {
  const next = stepped(history, action);
  return next && next !== history ? shelved(next) : next;
}

function stepped(history: PanelHistory | null, action: PanelHistoryAction): PanelHistory | null {
  if (action.type === "init") {
    const { panel } = action;
    const state = withinLimits(panel ? panel.work : action.state, action.rules.limits);
    // The count goes on, so a widget the chat drew before does not match one of the new panel.
    const given = numbered(state.widgets, history?.nextSerial ?? 1, () => undefined);
    const on = panel ? { view: null, kept: null, panel: panel.id } : { view: action.view, kept: action.kept ?? null, panel: null };
    return {
      past: [],
      present: { ...on, state, serials: given.serials, left: null },
      future: [],
      nextSerial: given.next,
      draft: action.draft ?? null,
      panels: panel ? { [panel.id]: panel } : {},
    };
  }
  if (!history) return history;
  if (action.type === "apply") return applied(history, action.actions, action.rules);
  if (action.type === "view") return opened(history, action.view, action.clean === true, action.rules);
  if (action.type === "own") return history.present.kept ? restored(history, history.present.kept, action.rules) : history;
  if (action.type === "keep") {
    return everyStep(history, (entry) => (entry.kept || (entry.left && !entry.left.chosen) ? { ...entry, kept: null, left: entry.left && { ...entry.left, chosen: true } } : entry));
  }
  if (action.type === "open") {
    const { panel, rules } = action;
    const left = leaving(history, true);
    return shown({ ...history, panels: { ...history.panels, [panel.id]: panel } }, { state: panel.work, view: null, panel: panel.id, left: left?.id === panel.id ? null : left }, rules);
  }
  if (action.type === "panel") {
    const panel = history.panels[action.id];
    return !panel || history.present.panel === action.id ? history : stepped(history, { type: "open", panel, rules: action.rules });
  }
  if (action.type === "draft") return history.present.panel == null ? history : toDraft(history, action.rules);
  if (action.type === "saved") return savedAs(history, action.panel, action.sent, action.whole);
  if (action.type === "renamed") {
    const panel = history.panels[action.id];
    if (!panel) return history;
    const { title, note, updatedAt } = action;
    const named = everyStep(history, (entry) => (entry.left?.id === action.id ? { ...entry, left: { ...entry.left, title } } : entry));
    // The name went on a version these edits were not made on: they are still on the older one, and saving them has to ask.
    const version = panel.updatedAt === action.from ? { updatedAt } : { newer: updatedAt };
    return { ...named, panels: { ...history.panels, [action.id]: { ...panel, title, note, ...version } } };
  }
  if (action.type === "revert") {
    const { panel: id, left } = history.present;
    const panel = id == null ? undefined : history.panels[id];
    return panel ? shown(history, { state: panel.saved, view: null, panel: panel.id, left }, action.rules) : history;
  }
  if (action.type === "newer") {
    const panel = history.panels[action.id];
    return panel ? { ...history, panels: { ...history.panels, [action.id]: { ...panel, newer: action.updatedAt } } } : history;
  }
  if (action.type === "forget") return forgotten(history, action.id, action.rules);
  if (action.type === "newPerson") {
    const without = Object.keys(history.panels).reduce((now, id) => forgotten(now, id, action.rules), history);
    // A panel that was only offered, and never opened in this visit, is in no list: its notice goes as well.
    return stepped(without, { type: "leave" });
  }
  if (action.type === "beside") {
    if (history.present.panel != null || history.present.left) return history;
    return everyStep(history, (entry) => (entry.panel == null && !entry.left ? { ...entry, left: action.left } : entry));
  }
  if (action.type === "leave") return everyStep(history, (entry) => (entry.left ? { ...entry, left: null } : entry));
  if (action.type === "discard") {
    // With a panel of the account on screen the draft is not there to be taken off it.
    const without = { ...history, draft: null };
    if (history.present.panel != null) return without;
    // Nor over it: the view on screen stays, and is the draft now.
    return history.present.kept ? everyStep(without, (entry) => (entry.kept ? { ...entry, kept: null } : entry)) : toDraft(without, action.rules);
  }
  if (action.type === "recover") return history.present.panel == null ? restored(history, action.draft, action.rules) : { ...history, draft: action.draft };
  if (action.type === "undo") {
    const previous = history.past[history.past.length - 1];
    if (!previous) return history;
    return { ...history, past: history.past.slice(0, -1), present: arriving(history, previous), future: [history.present, ...history.future] };
  }
  const [next, ...rest] = history.future;
  if (!next) return history;
  return { ...history, past: [...history.past, history.present], present: arriving(history, next), future: rest };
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
  const opened = ((): OpenedPanel => {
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
  })();
  const applied = applyPanelQuery(opened.state, opened.view, input.search, rules);
  return { ...opened, state: applied.state, view: applied.view };
}
