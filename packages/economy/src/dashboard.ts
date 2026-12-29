import { MAX_FORECAST } from "./forecast.js";
import { parseFormula } from "./formula.js";
import { DEFINITION_GROUPS, type DefinitionGroup } from "./types.js";
import { isSeriesId } from "./validate.js";

/**
 * The public panel as data. The timeline, the widget builder and the chat all
 * change the panel by dispatching the same actions, so nothing on the page
 * has a private way to edit it. A dashboard is a view: it never writes series.
 */

export type WidgetKind =
  | "chart"
  | "stat"
  | "table"
  | "scatter"
  | "correlation"
  | "regression"
  | "event"
  | "heatmap"
  | "sankey"
  | "auctions"
  | "maturities"
  | "bridge"
  | "flows"
  | "definitions"
  | "simulation"
  | "sources";
export type Transform = "level" | "pct" | "yoy" | "index" | "diff" | "cumsum";
/** `stack` piles the series of one unit on top of each other as bars. */
export type Mark = "line" | "area" | "bars" | "stack";
export type CombineOp = "ratio" | "diff" | "sum" | "product";
export type WidgetSpan = 1 | 2 | 3 | 4;

export const WIDGET_KINDS: WidgetKind[] = [
  "chart",
  "stat",
  "table",
  "scatter",
  "correlation",
  "regression",
  "event",
  "heatmap",
  "sankey",
  "auctions",
  "maturities",
  "bridge",
  "flows",
  "definitions",
  "simulation",
  "sources",
];
export const TRANSFORMS: Transform[] = ["level", "pct", "yoy", "index", "diff", "cumsum"];
export const MARKS: Mark[] = ["line", "area", "bars", "stack"];
/** The marks one series can take inside a chart that mixes them. */
export const SERIES_MARKS: Mark[] = ["line", "area", "bars"];
export const COMBINE_OPS: CombineOp[] = ["ratio", "diff", "sum", "product"];
/** Kinds that draw the series a reader picks. */
export const SERIES_KINDS: WidgetKind[] = ["chart", "stat", "table", "scatter", "correlation", "regression", "event", "heatmap"];
/** A regression explains its first series with at most this many others. */
export const MAX_REGRESSORS = 4;
/** Periods a chart may draw past its last datum, as the line fitted to the range. */
export const MAX_PROJECTION = 60;
/** The money-flow graphs the panel can draw. Each one is defined in `flows.ts`. `circuit` is the map that joins the other four by account. */
export const FLOW_IDS = ["reserves", "monetary-base", "fiscal", "debt", "circuit"] as const;
export type FlowId = (typeof FLOW_IDS)[number];
/**
 * The readings of the Treasury placements: what was placed, how much was bid for it, at which rates (estimated from
 * the placements, and as cut in each auction), what was rolled over, the swaps between instruments, and each
 * placement with whether it was a new issue.
 */
export const AUCTION_VIEWS = ["placed", "demand", "rates", "cuts", "calendar", "rollover", "routes", "table"] as const;
export type AuctionView = (typeof AUCTION_VIEWS)[number];

export const MAX_WIDGETS = 24;
export const MAX_WIDGET_SERIES = 8;
/** A lag, in periods of the calendar the two series share. */
export const MAX_LAG = 24;
/** Dates one event widget reads a series around. */
export const MAX_ANCHORS = 6;
/** Periods an event widget shows on each side of its date. */
export const MAX_WINDOW = 400;
const MAX_TITLE = 120;
/** Upper limit for a peso stock or an exchange rate a reader types into a simulation. */
const SIMULATION_MAX = 1e18;
/** The part of a share link after the `#`. */
export const SHARE_KEY = "panel=";
/** A longer link is not offered to copy: chats and mail cut them. */
export const MAX_SHARE_CHARS = 24_000;
/** A longer fragment is not opened. It is above the other one because the page of a published panel hands its copy over whole, and nobody pastes that link. */
export const MAX_OPEN_CHARS = 400_000;

/**
 * A published series, two published series combined point by point, or a
 * formula over published series (`formula.ts`): `([a] - [b]) / [c] * 100`.
 * A formula is stored in the one spelling `formatFormula` gives it.
 */
export type SeriesRef = { id: string } | { op: CombineOp; a: string; b: string; label?: string } | { expr: string; label?: string };

/** A range of its own for one chart: a length that ends where the panel's range ends, or two ISO dates. */
export type WidgetPeriod = "1m" | "3m" | "6m" | "12m" | { from: string; to: string };
export const WIDGET_PERIODS = ["1m", "3m", "6m", "12m"] as const;

/**
 * Mean and ±kσ of a chart's first series. `static` reads one mean and one σ
 * over the range shown. `rolling` reads, for each observation, the `window`
 * observations before it.
 */
export interface BandsSpec {
  mode: "static" | "rolling";
  window: number;
  levels: Array<1 | 2 | 3>;
}
export const BAND_MODES: Array<BandsSpec["mode"]> = ["static", "rolling"];
export const BAND_LEVELS: BandsSpec["levels"] = [1, 2, 3];
/** Observations a rolling band reads. A length outside the limits falls back. */
export const BAND_WINDOW = { min: 5, max: 500, fallback: 20 };

export type ForecastMethod = "auto" | "naive" | "drift" | "snaive" | "holt" | "holt-damped" | "holt-winters" | "ar";
export const FORECAST_METHODS: ForecastMethod[] = ["auto", "naive", "drift", "snaive", "holt", "holt-damped", "holt-winters", "ar"];
export interface ForecastSpec {
  method: ForecastMethod;
  /** Periods of the series' own calendar past its last datum. */
  horizon: number;
  /** Coverage of the interval, in percent. */
  level: 80 | 95;
}
/** The longest horizon a widget may ask for. The engine owns the number: `forecast.ts`. */
export { MAX_FORECAST };

export type LineStyle = "solid" | "dashed" | "dotted";
export const LINE_STYLES: LineStyle[] = ["solid", "dashed", "dotted"];
/** Something drawn over a chart besides its series. */
export type ChartLayer =
  | { type: "line"; ref: SeriesRef; style?: LineStyle; label?: string }
  | { type: "band"; lower: SeriesRef; upper: SeriesRef; label?: string }
  | { type: "rule"; value: number; label?: string; style?: LineStyle }
  /** `at` is an ISO date. */
  | { type: "note"; at: string; text: string };
export const MAX_LAYERS = 12;
export const MAX_NOTE_CHARS = 80;

export type SimulationSpec =
  | { kind: "fx-rebase"; baseYear: number }
  | { kind: "reserve-purchases-off"; from: string }
  | { kind: "fx-shock-debt"; pesoStock: number; fx: number; shockPct: number };

export interface WidgetSpec {
  id: string;
  kind: WidgetKind;
  title?: string;
  span: WidgetSpan;
  series: SeriesRef[];
  transform: Transform;
  mark: Mark;
  /** For `definitions`. */
  group?: DefinitionGroup;
  /** For `simulation`. */
  simulation?: SimulationSpec;
  /**
   * For `chart`: one mark per series, in the order of `series`, when the chart
   * mixes them (bars for one series and a line for another). Absent when every
   * series takes `mark`. Series of different units still get a panel each.
   */
  marks?: Mark[];
  /** For `chart`: draw the dated reference points (changes of president, of exchange regime) over it. */
  events?: boolean;
  /**
   * For `chart`: periods drawn past the last datum of each series, continuing
   * the straight line fitted to the range shown. It is arithmetic on the past,
   * not a forecast of anything, and it is never data: the table view and the
   * download leave it out.
   */
  projection?: number;
  /** For `chart`: a range of its own. Absent, the chart draws the panel's range. */
  period?: WidgetPeriod;
  /** For `chart`: the mean and the ±kσ bands of its first series. A view, never data: the table and the download leave it out. */
  bands?: BandsSpec;
  /** For `chart`: a forecast past the last datum, with its interval. A view, never data. */
  forecast?: ForecastSpec;
  /** For `chart`: extra lines, bands between two series, horizontal rules and dated notes drawn over it. */
  layers?: ChartLayer[];
  /**
   * For `scatter` and `correlation` with two series: the second series is
   * read this many periods after the first. Zero reads both in the same period.
   */
  lag?: number;
  /** For `event`: the dates the series are read around. Each is a milestone id or an ISO date. */
  anchors?: string[];
  /** For `event`: periods shown before and after each date. */
  window?: { before: number; after: number };
  /** For `sankey`. */
  flow?: FlowId;
  /** For `auctions`: the reading it opens on. Absent opens on what was placed. */
  view?: AuctionView;
}

export type WidgetDraft = { kind: WidgetKind } & Partial<Omit<WidgetSpec, "id" | "kind">>;

/** The most dates a comparison reads side by side. */
export const MAX_COMPARE_POINTS = 4;

/** `a` and `b` are the first two dates, as before. `more` holds the third and the fourth. ISO dates, ascending, no repeats. */
export interface CompareSpec {
  a: string;
  b: string;
  more?: string[];
}

export interface DashboardState {
  version: 1;
  range: { from: string; to: string };
  /** Two to four dates read side by side. Null when the comparison is off. Read it with `comparePoints`. */
  compare: CompareSpec | null;
  widgets: WidgetSpec[];
}

export type DashboardAction =
  | { type: "setRange"; from: string; to: string }
  /** Exactly two dates: a third and a fourth one go away. */
  | { type: "setCompare"; a: string; b: string }
  /** Two to four dates, in any order. Repeats count once, a fifth is dropped, and fewer than two valid ones end the comparison. */
  | { type: "setComparePoints"; points: string[] }
  | { type: "clearCompare" }
  | { type: "addWidget"; widget: WidgetDraft; index?: number }
  | { type: "updateWidget"; id: string; patch: Partial<Omit<WidgetSpec, "id">> }
  | { type: "removeWidget"; id: string }
  | { type: "moveWidget"; id: string; toIndex: number }
  | { type: "duplicateWidget"; id: string }
  | { type: "mergeWidgets"; sourceId: string; targetId: string }
  | { type: "replaceWidgets"; widgets: WidgetDraft[] }
  | { type: "load"; state: DashboardState };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isDate(value: unknown): value is string {
  return typeof value === "string" && ISO_DATE.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`));
}

export function seriesRefKey(ref: SeriesRef): string {
  if ("id" in ref) return ref.id;
  return "expr" in ref ? `expr(${ref.expr})` : `${ref.op}(${ref.a},${ref.b})`;
}

export function seriesRefIds(ref: SeriesRef): string[] {
  if ("id" in ref) return [ref.id];
  if ("expr" in ref) {
    const parsed = parseFormula(ref.expr);
    return parsed.ok ? parsed.ids : [];
  }
  return [ref.a, ref.b];
}

function cleanRef(value: unknown, known?: (id: string) => boolean): SeriesRef | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const ok = (id: unknown): id is string => typeof id === "string" && isSeriesId(id) && (!known || known(id));
  if (ok(record.id)) return { id: record.id };
  if (typeof record.op === "string" && COMBINE_OPS.includes(record.op as CombineOp) && ok(record.a) && ok(record.b)) {
    const label = typeof record.label === "string" && record.label.trim() ? record.label.trim().slice(0, MAX_TITLE) : undefined;
    return { op: record.op as CombineOp, a: record.a, b: record.b, ...(label ? { label } : {}) };
  }
  if (typeof record.expr === "string") {
    // A formula is kept only if it parses and every series it names is known. It is stored as the parser writes it back.
    const parsed = parseFormula(record.expr);
    if (!parsed.ok || !parsed.ids.every(ok)) return null;
    const label = typeof record.label === "string" && record.label.trim() ? record.label.trim().slice(0, MAX_TITLE) : undefined;
    return { expr: parsed.text, ...(label ? { label } : {}) };
  }
  return null;
}

function cleanSimulation(value: unknown): SimulationSpec | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const within = (item: unknown, min: number, max: number): item is number =>
    typeof item === "number" && Number.isFinite(item) && item >= min && item <= max;
  if (record.kind === "fx-rebase" && Number.isInteger(record.baseYear) && within(record.baseYear, 1997, 2100)) {
    return { kind: "fx-rebase", baseYear: record.baseYear };
  }
  if (record.kind === "reserve-purchases-off" && isDate(record.from)) {
    return { kind: "reserve-purchases-off", from: record.from };
  }
  // The same limits the calculation has: a positive stock and rate, and a shock that keeps the rate positive.
  if (
    record.kind === "fx-shock-debt" &&
    within(record.pesoStock, Number.MIN_VALUE, SIMULATION_MAX) &&
    within(record.fx, Number.MIN_VALUE, SIMULATION_MAX) &&
    within(record.shockPct, -99.99, 100_000)
  ) {
    return { kind: "fx-shock-debt", pesoStock: record.pesoStock, fx: record.fx, shockPct: record.shockPct };
  }
  return undefined;
}

function cleanPeriod(value: unknown): WidgetPeriod | undefined {
  if (typeof value === "string") return WIDGET_PERIODS.find((item) => item === value);
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  if (!isDate(record.from) || !isDate(record.to)) return undefined;
  const [from, to] = orderedDates(record.from, record.to);
  return { from, to };
}

function cleanBands(value: unknown): BandsSpec | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const mode = BAND_MODES.find((item) => item === record.mode);
  if (!mode) return undefined;
  const window = record.window;
  const levels = BAND_LEVELS.filter((level) => Array.isArray(record.levels) && record.levels.includes(level));
  return {
    mode,
    window: Number.isInteger(window) && (window as number) >= BAND_WINDOW.min && (window as number) <= BAND_WINDOW.max ? (window as number) : BAND_WINDOW.fallback,
    levels: levels.length > 0 ? levels : [1, 2],
  };
}

function cleanForecast(value: unknown): ForecastSpec | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const method = FORECAST_METHODS.find((item) => item === (record.method ?? "auto"));
  const level = ([80, 95] as const).find((item) => item === (record.level ?? 95));
  const horizon = record.horizon;
  if (!method || !level || !Number.isInteger(horizon) || (horizon as number) < 1 || (horizon as number) > MAX_FORECAST) return undefined;
  return { method, horizon: horizon as number, level };
}

function cleanLayers(value: unknown, known?: (id: string) => boolean): ChartLayer[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const layers: ChartLayer[] = [];
  for (const item of value as unknown[]) {
    if (layers.length >= MAX_LAYERS) break;
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const style = LINE_STYLES.find((one) => one === record.style);
    const label = typeof record.label === "string" && record.label.trim() ? record.label.trim().slice(0, MAX_TITLE) : undefined;
    const named = label ? { label } : {};
    if (record.type === "line") {
      const ref = cleanRef(record.ref, known);
      if (ref) layers.push({ type: "line", ref, ...(style ? { style } : {}), ...named });
    } else if (record.type === "band") {
      const lower = cleanRef(record.lower, known);
      const upper = cleanRef(record.upper, known);
      if (lower && upper) layers.push({ type: "band", lower, upper, ...named });
    } else if (record.type === "rule") {
      if (typeof record.value === "number" && Number.isFinite(record.value)) layers.push({ type: "rule", value: record.value, ...named, ...(style ? { style } : {}) });
    } else if (record.type === "note") {
      const text = typeof record.text === "string" ? record.text.trim().slice(0, MAX_NOTE_CHARS) : "";
      if (isDate(record.at) && text) layers.push({ type: "note", at: record.at, text });
    }
  }
  return layers.length > 0 ? layers : undefined;
}

/**
 * The dates a chart draws: its own period when it has one, else the panel's
 * range. A length ("3m") ends where the panel's range ends, so moving the
 * timeline still moves the chart.
 */
export function widgetRange(period: WidgetPeriod | undefined, range: { from: string; to: string }): { from: string; to: string } {
  if (!period) return range;
  if (typeof period !== "string") return period;
  const end = new Date(`${range.to}T00:00:00Z`);
  const day = end.getUTCDate();
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - Number.parseInt(period, 10), 1));
  // The 31st of a month without a 31st is its last day, not the first of the next one.
  const lastOfMonth = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  start.setUTCDate(Math.min(day, lastOfMonth));
  return { from: start.toISOString().slice(0, 10), to: range.to };
}

const ANCHOR_ID = /^[a-z0-9][a-z0-9.-]{1,60}$/;

/** A date an event widget can read around: an ISO date, or the id of a milestone. */
export function isAnchor(value: unknown): value is string {
  return isDate(value) || (typeof value === "string" && ANCHOR_ID.test(value));
}

const DEFAULT_SPAN: Record<WidgetKind, WidgetSpan> = {
  chart: 2,
  stat: 1,
  table: 2,
  scatter: 2,
  correlation: 2,
  regression: 2,
  event: 2,
  heatmap: 2,
  sankey: 4,
  auctions: 4,
  maturities: 2,
  bridge: 2,
  flows: 2,
  definitions: 4,
  simulation: 2,
  sources: 2,
};

/**
 * Turns loose input into a widget, or null when it cannot be one. Series the
 * catalog does not know are dropped, so a chat message or a pasted link cannot
 * point a widget at an id that does not exist.
 */
export function normalizeWidget(draft: unknown, id: string, known?: (id: string) => boolean): WidgetSpec | null {
  if (!draft || typeof draft !== "object") return null;
  const record = draft as Record<string, unknown>;
  const kind = record.kind as WidgetKind;
  if (!WIDGET_KINDS.includes(kind)) return null;

  const widgetMark = MARKS.includes(record.mark as Mark) ? (record.mark as Mark) : "line";
  const rawMarks = Array.isArray(record.marks) ? record.marks : [];
  const seen = new Set<string>();
  const series: SeriesRef[] = [];
  // A mark stays with its series when another series of the list is dropped.
  const keptMarks: Mark[] = [];
  const rawSeries = Array.isArray(record.series) ? record.series : [];
  for (let position = 0; position < rawSeries.length; position += 1) {
    const ref = cleanRef(rawSeries[position], known);
    if (!ref) continue;
    const key = seriesRefKey(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    series.push(ref);
    const own = rawMarks[position];
    keptMarks.push(SERIES_MARKS.includes(own as Mark) ? (own as Mark) : widgetMark === "stack" ? "bars" : widgetMark);
    if (series.length >= MAX_WIDGET_SERIES) break;
  }
  const needsSeries = SERIES_KINDS.includes(kind);
  if (needsSeries && series.length === 0) return null;
  // Two series make a pair, and a matrix needs at least two.
  // A regression needs a series to explain and at least one to explain it with.
  if ((kind === "scatter" || kind === "correlation" || kind === "regression") && series.length < 2) return null;
  const limit = kind === "stat" || kind === "heatmap" ? 1 : kind === "scatter" ? 2 : kind === "regression" ? MAX_REGRESSORS + 1 : MAX_WIDGET_SERIES;
  const kept = series.slice(0, limit);
  const marks = kind === "chart" && widgetMark !== "stack" && keptMarks.slice(0, limit).some((item) => item !== widgetMark) ? keptMarks.slice(0, limit) : undefined;

  const flow = FLOW_IDS.includes(record.flow as FlowId) ? (record.flow as FlowId) : undefined;
  if (kind === "sankey" && !flow) return null;

  const anchors: string[] = [];
  for (const item of Array.isArray(record.anchors) ? record.anchors : []) {
    if (isAnchor(item) && !anchors.includes(item)) anchors.push(item);
    if (anchors.length >= MAX_ANCHORS) break;
  }
  if (kind === "event" && anchors.length === 0) return null;
  const rawWindow = record.window as { before?: unknown; after?: unknown } | undefined;
  const side = (value: unknown, fallback: number) =>
    typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_WINDOW ? value : fallback;
  const window = kind === "event" ? { before: side(rawWindow?.before, 12), after: side(rawWindow?.after, 12) } : undefined;
  const pair = kind === "scatter" || (kind === "correlation" && kept.length === 2);
  const lag =
    pair && typeof record.lag === "number" && Number.isInteger(record.lag) && Math.abs(record.lag) <= MAX_LAG && record.lag !== 0
      ? record.lag
      : undefined;

  const simulation = kind === "simulation" ? cleanSimulation(record.simulation) : undefined;
  if (kind === "simulation" && !simulation) return null;

  const group =
    typeof record.group === "string" && DEFINITION_GROUPS.includes(record.group as DefinitionGroup)
      ? (record.group as DefinitionGroup)
      : undefined;
  if (kind === "definitions" && !group) return null;

  const span = [1, 2, 3, 4].includes(record.span as number) ? (record.span as WidgetSpan) : DEFAULT_SPAN[kind];
  const title = typeof record.title === "string" && record.title.trim() ? record.title.trim().slice(0, MAX_TITLE) : undefined;
  const period = kind === "chart" ? cleanPeriod(record.period) : undefined;
  const bands = kind === "chart" ? cleanBands(record.bands) : undefined;
  const forecast = kind === "chart" ? cleanForecast(record.forecast) : undefined;
  const layers = kind === "chart" ? cleanLayers(record.layers, known) : undefined;
  return {
    id,
    kind,
    ...(title ? { title } : {}),
    span,
    series: needsSeries ? kept : [],
    transform: TRANSFORMS.includes(record.transform as Transform) ? (record.transform as Transform) : DEFAULT_TRANSFORM[kind] ?? "level",
    mark: widgetMark,
    ...(group ? { group } : {}),
    ...(simulation ? { simulation } : {}),
    ...(marks ? { marks } : {}),
    ...(kind === "chart" && record.events === true ? { events: true } : {}),
    ...(kind === "chart" && typeof record.projection === "number" && Number.isInteger(record.projection) && record.projection >= 1 && record.projection <= MAX_PROJECTION
      ? { projection: record.projection }
      : {}),
    ...(period ? { period } : {}),
    ...(bands ? { bands } : {}),
    ...(forecast ? { forecast } : {}),
    ...(layers ? { layers } : {}),
    ...(lag != null ? { lag } : {}),
    ...(kind === "event" ? { anchors, window } : {}),
    ...(kind === "sankey" && flow ? { flow } : {}),
    ...(kind === "auctions" && AUCTION_VIEWS.includes(record.view as AuctionView) && record.view !== "placed" ? { view: record.view as AuctionView } : {}),
  };
}

/**
 * The calculation a kind starts with when none is given. Two peso series
 * both rise with prices, so their levels correlate whatever else they do: a
 * pair is read on its year-over-year changes unless the reader asks otherwise.
 */
const DEFAULT_TRANSFORM: Partial<Record<WidgetKind, Transform>> = { scatter: "yoy", correlation: "yoy", regression: "yoy", event: "index" };

function nextId(widgets: WidgetSpec[], offset = 0): string {
  let max = 0;
  for (const widget of widgets) {
    const match = /^w(\d+)$/.exec(widget.id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `w${max + 1 + offset}`;
}

function orderedDates(first: string, second: string): [string, string] {
  return first <= second ? [first, second] : [second, first];
}

/** [] with no comparison, else 2 to 4 ISO dates, ascending. One date compared with itself is no comparison. */
export function comparePoints(compare: CompareSpec | null | undefined): string[] {
  if (!compare) return [];
  const points = [...new Set([compare.a, compare.b, ...(compare.more ?? [])])].sort().slice(0, MAX_COMPARE_POINTS);
  return points.length >= 2 ? points : [];
}

/** The comparison over these dates, whatever their order, or null with fewer than two different ones. */
export function compareOf(points: readonly unknown[]): CompareSpec | null {
  const [a, b, ...more] = [...new Set(points.filter(isDate))].sort().slice(0, MAX_COMPARE_POINTS);
  if (a == null || b == null) return null;
  return { a, b, ...(more.length > 0 ? { more } : {}) };
}

/**
 * Pure reducer. An action that does not validate leaves the state as it was,
 * so a bad message can never leave the panel half-edited.
 */
export function reduceDashboard(
  state: DashboardState,
  action: DashboardAction,
  known?: (id: string) => boolean,
): DashboardState {
  switch (action.type) {
    case "setRange": {
      if (!isDate(action.from) || !isDate(action.to)) return state;
      const [from, to] = orderedDates(action.from, action.to);
      if (from === state.range.from && to === state.range.to) return state;
      return { ...state, range: { from, to } };
    }
    case "setCompare": {
      if (!isDate(action.a) || !isDate(action.b)) return state;
      const [a, b] = orderedDates(action.a, action.b);
      if (state.compare?.a === a && state.compare.b === b && !state.compare.more) return state;
      return { ...state, compare: { a, b } };
    }
    case "setComparePoints": {
      if (!Array.isArray(action.points)) return state;
      const compare = compareOf(action.points);
      return JSON.stringify(compare) === JSON.stringify(state.compare) ? state : { ...state, compare };
    }
    case "clearCompare":
      return state.compare ? { ...state, compare: null } : state;
    case "addWidget": {
      if (state.widgets.length >= MAX_WIDGETS) return state;
      const widget = normalizeWidget(action.widget, nextId(state.widgets), known);
      if (!widget) return state;
      const widgets = [...state.widgets];
      const index = Number.isInteger(action.index) ? Math.max(0, Math.min(widgets.length, action.index as number)) : widgets.length;
      widgets.splice(index, 0, widget);
      return { ...state, widgets };
    }
    case "updateWidget": {
      const current = state.widgets.find((item) => item.id === action.id);
      if (!current) return state;
      const next = normalizeWidget({ ...current, ...action.patch }, current.id, known);
      if (!next) return state;
      return { ...state, widgets: state.widgets.map((item) => (item.id === current.id ? next : item)) };
    }
    case "removeWidget": {
      if (!state.widgets.some((item) => item.id === action.id)) return state;
      return { ...state, widgets: state.widgets.filter((item) => item.id !== action.id) };
    }
    case "moveWidget": {
      const from = state.widgets.findIndex((item) => item.id === action.id);
      if (from < 0 || !Number.isInteger(action.toIndex)) return state;
      const to = Math.max(0, Math.min(state.widgets.length - 1, action.toIndex));
      if (from === to) return state;
      const widgets = [...state.widgets];
      const [moved] = widgets.splice(from, 1);
      if (!moved) return state;
      widgets.splice(to, 0, moved);
      return { ...state, widgets };
    }
    case "duplicateWidget": {
      const index = state.widgets.findIndex((item) => item.id === action.id);
      const current = state.widgets[index];
      if (!current || state.widgets.length >= MAX_WIDGETS) return state;
      const copy: WidgetSpec = { ...current, id: nextId(state.widgets), series: [...current.series] };
      const widgets = [...state.widgets];
      widgets.splice(index + 1, 0, copy);
      return { ...state, widgets };
    }
    case "mergeWidgets": {
      const source = state.widgets.find((item) => item.id === action.sourceId);
      const target = state.widgets.find((item) => item.id === action.targetId);
      if (!source || !target || source.id === target.id) return state;
      if (source.series.length === 0 || !SERIES_KINDS.includes(target.kind)) return state;
      const single = target.kind === "stat" || target.kind === "heatmap";
      const marksOf = (widget: WidgetSpec) => widget.series.map((_, position) => widget.marks?.[position] ?? widget.mark);
      const merged = normalizeWidget(
        {
          ...target,
          // One number cannot show two series, so a merged tile becomes a chart.
          kind: single ? "chart" : target.kind,
          span: target.kind === "stat" ? 2 : target.span,
          title: undefined,
          series: [...target.series, ...source.series],
          // Each series keeps the mark it had, so bars merged into a line chart stay bars.
          marks: [...marksOf(target), ...marksOf(source)],
        },
        target.id,
        known,
      );
      if (!merged) return state;
      return {
        ...state,
        widgets: state.widgets.filter((item) => item.id !== source.id).map((item) => (item.id === target.id ? merged : item)),
      };
    }
    case "replaceWidgets": {
      const widgets: WidgetSpec[] = [];
      for (const draft of action.widgets.slice(0, MAX_WIDGETS)) {
        const widget = normalizeWidget(draft, `w${widgets.length + 1}`, known);
        if (widget) widgets.push(widget);
      }
      return { ...state, widgets };
    }
    case "load":
      return dashboardFromUnknown(action.state, known) ?? state;
    default:
      return state;
  }
}

export function applyActions(
  state: DashboardState,
  actions: DashboardAction[],
  known?: (id: string) => boolean,
): DashboardState {
  return actions.reduce((current, action) => reduceDashboard(current, action, known), state);
}

/** Reads a stored or shared dashboard. Returns null when it is not one. */
export function dashboardFromUnknown(value: unknown, known?: (id: string) => boolean): DashboardState | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const range = record.range as Record<string, unknown> | undefined;
  if (!range || !isDate(range.from) || !isDate(range.to)) return null;
  const [from, to] = orderedDates(range.from, range.to);
  const rawCompare = record.compare as Record<string, unknown> | null | undefined;
  let compare: DashboardState["compare"] = null;
  if (rawCompare && isDate(rawCompare.a) && isDate(rawCompare.b)) {
    const [a, b] = orderedDates(rawCompare.a, rawCompare.b);
    // A panel saved with two dates loads as it was written, also when both are the same day.
    compare = Array.isArray(rawCompare.more) && rawCompare.more.length > 0 ? (compareOf([a, b, ...(rawCompare.more as unknown[])]) ?? { a, b }) : { a, b };
  }
  const widgets: WidgetSpec[] = [];
  const used = new Set<string>();
  for (const draft of Array.isArray(record.widgets) ? record.widgets.slice(0, MAX_WIDGETS) : []) {
    const wanted = draft && typeof draft === "object" ? (draft as { id?: unknown }).id : undefined;
    const id = typeof wanted === "string" && /^w\d{1,4}$/.test(wanted) && !used.has(wanted) ? wanted : nextId(widgets);
    const widget = normalizeWidget(draft, id, known);
    if (!widget) continue;
    used.add(widget.id);
    widgets.push(widget);
  }
  return { version: 1, range: { from, to }, compare, widgets };
}

// ── Share links and the saved panel ────────────────────────────────────────

function encodeDashboard(state: DashboardState): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(JSON.stringify(state))) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decodeDashboard(text: string, known?: (id: string) => boolean): DashboardState | null {
  try {
    const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
    const value: unknown = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0))));
    return dashboardFromUnknown(value, known);
  } catch {
    return null;
  }
}

/** The fragment that opens this panel over the reader's own, without the `#`, of any length. For a link the site follows itself. */
export function panelFragment(state: DashboardState): string {
  return `${SHARE_KEY}${encodeDashboard(state)}`;
}

/** The same fragment for a link somebody copies. Null when it is too long to travel whole. */
export function shareFragment(state: DashboardState): string | null {
  const fragment = panelFragment(state);
  return fragment.length <= MAX_SHARE_CHARS ? fragment : null;
}

export interface OpenedDashboard {
  /** The panel to show: the linked one, else the saved one, else null. */
  state: DashboardState | null;
  fromLink: boolean;
  /**
   * The reader's saved panel when a link shows a different one. The page must
   * not overwrite it until the reader chooses to keep the linked panel.
   */
  kept: DashboardState | null;
}

/** Decides what to show from the address fragment and the stored panel. Both are untrusted text. */
export function openDashboard(
  input: { hash: string; stored: string | null },
  known?: (id: string) => boolean,
): OpenedDashboard {
  let own: DashboardState | null = null;
  try {
    own = input.stored ? dashboardFromUnknown(JSON.parse(input.stored), known) : null;
  } catch {
    own = null;
  }
  const hash = input.hash.replace(/^#/, "");
  const linked =
    hash.startsWith(SHARE_KEY) && hash.length <= MAX_OPEN_CHARS ? decodeDashboard(hash.slice(SHARE_KEY.length), known) : null;
  const replaces = linked != null && own != null && JSON.stringify(linked) !== JSON.stringify(own);
  return { state: linked ?? own, fromLink: linked != null, kept: replaces ? own : null };
}

// ── Starting dashboards ────────────────────────────────────────────────────

export type PresetId =
  | "overview"
  | "reserves"
  | "fx"
  | "prices"
  | "money"
  | "fiscal"
  | "activity"
  | "external"
  | "social"
  | "debt"
  | "markets"
  | "analysis"
  | "forecasts";

export const PRESET_IDS: PresetId[] = [
  "overview",
  "reserves",
  "fx",
  "prices",
  "money",
  "fiscal",
  "activity",
  "external",
  "social",
  "debt",
  "markets",
  "analysis",
  "forecasts",
];

const S = {
  reserves: "bcra.monetarias.1",
  purchases: "bcra.monetarias.78",
  retail: "bcra.monetarias.4",
  wholesale: "bcra.monetarias.5",
  blue: "ad.dolar.blue",
  mep: "ad.dolar.mep",
  ccl: "ad.dolar.ccl",
  card: "ad.dolar.tarjeta",
  crypto: "ad.dolar.cripto",
  risk: "ad.riesgo-pais",
  reer: "sspm.116.4_TCRZE_2015_D_36_4",
  base: "bcra.monetarias.15",
  m2: "bcra.monetarias.109",
  badlar: "bcra.monetarias.7",
  tamar: "bcra.monetarias.44",
  policy: "bcra.monetarias.160",
  pases: "bcra.monetarias.152",
  leliq: "bcra.monetarias.155",
  deposits: "bcra.monetarias.21",
  loans: "bcra.monetarias.26",
  usdDeposits: "bcra.monetarias.108",
  cpiMonthly: "bcra.monetarias.27",
  cpiYoy: "bcra.monetarias.28",
  rem: "bcra.monetarias.29",
  cer: "bcra.monetarias.30",
  uva: "bcra.monetarias.31",
  cpi: "sspm.148.3_INIVELNAL_DICI_M_26",
  cpiCore: "sspm.148.3_INUCLEONAL_DICI_M_19",
  cpiRegulated: "sspm.148.3_IREGULANAL_DICI_M_22",
  primary: "sspm.452.3_RESULTADO_RIO_0_M_18_54",
  financial: "sspm.452.3_RESULTADO_ERO_0_M_20_25",
  interest: "sspm.452.3_INTERESES_TOS_0_M_15_62",
  revenue: "sspm.172.3_TL_RECAION_M_0_0_17",
  emaeSa: "sspm.143.3_NO_PR_2004_A_31",
  emae: "sspm.143.3_NO_PR_2004_A_21",
  ipi: "sspm.453.1_SERIE_DESEADA_0_0_24_58",
  isac: "sspm.33.2_ISAC_SIN_EDAD_0_M_23_56",
  gdp: "sspm.4.2_OGP_2004_T_17",
  gdpImf: "imf.NGDP_RPCH.ARG",
  gdpWb: "wb.NY.GDP.MKTP.KD.ZG.ARG",
  gdpUsd: "wb.NY.GDP.MKTP.CD.ARG",
  gdpPerCapita: "wb.NY.GDP.PCAP.CD.ARG",
  exports: "sspm.74.3_IET_0_M_16",
  imports: "sspm.74.3_IIT_0_M_25",
  currentAccount: "wb.BN.CAB.XOKA.GD.ZS.ARG",
  importsGdp: "wb.NE.IMP.GNFS.ZS.ARG",
  unemployment: "sspm.42.3_EPH_PUNTUATAL_0_M_30",
  employment: "sspm.44.2_ECTET_0_T_30",
  poverty: "sspm.64.2_POBLACION_NUA_0_0_34_74",
  povertyLine: "sspm.150.1_LA_POBREZA_0_D_13",
  ripte: "sspm.158.1_REPTE_0_0_5",
  wages: "sspm.149.1_TL_INDIIOS_OCTU_0_21",
  gini: "wb.SI.POV.GINI.ARG",
  privateJobs: "sspm.151.1_AARIADOTAC_2012_M_26",
  publicJobs: "sspm.151.1_AARIADOTAC_2012_M_25",
  vat: "sspm.142.3_IVA_2001_M_3",
  incomeTax: "sspm.142.3_GANAN_2001_M_9",
  exportDuties: "sspm.142.3_DEREC_2001_M_20",
  chequeTax: "sspm.142.3_CREDI_2001_M_24",
  fuelTax: "sspm.142.3_TOTAL_COMBLES_0_M_18_80",
  borrowingLocal: "sspm.373.9_FTES_FIN_E017__47_91",
  borrowingForeign: "sspm.373.9_FTES_FIN_E017__49_69",
  repaymentLocal: "sspm.373.9_AP_FIN_AMO017__50_63",
  repaymentForeign: "sspm.373.9_AP_FIN_AMO017__52_56",
  netInterest: "sspm.373.9_GTOS_CORR_017__40_43",
  externalDebt: "wb.DT.DOD.DECT.CD.ARG",
  debtService: "wb.DT.TDS.DECT.CD.ARG",
  imfCredit: "wb.DT.DOD.DIMF.CD.ARG",
  advances: "bcra.monetarias.1268",
  // The monthly debt bulletin: gross debt of the central administration, in millions of US dollars.
  debtGross: "sfin.debt.gross",
  debtPesos: "sfin.debt.pesos-nominal",
  debtPesosCer: "sfin.debt.pesos-cer",
  debtDollars: "sfin.debt.dollars",
  debtEuros: "sfin.debt.euros",
  debtYen: "sfin.debt.yen",
  debtSdr: "sfin.debt.sdr",
  debtOtherCurrencies: "sfin.debt.other-currencies",
  debtBonds: "sfin.debt.bonds",
  debtLoans: "sfin.debt.loans",
  debtBillsLong: "sfin.debt.bills-long",
  debtShort: "sfin.debt.short",
  debtAdvancesExtra: "sfin.debt.advances-extra",
  debtDeferred: "sfin.debt.deferred",
  debtPending: "sfin.debt.pending",
  debtBills: "sfin.debt.bills",
  debtMultilateral: "sfin.debt.multilateral",
  debtImf: "sfin.debt.imf",
  debtLawLocal: "sfin.debt.law-local",
  debtLawForeign: "sfin.debt.law-foreign",
  debtFinancing: "sfin.debt.flow.financing",
  debtRepayments: "sfin.debt.flow.repayments",
  debtNetOperations: "sfin.debt.flow.net",
  debtCapitalization: "sfin.debt.flow.capitalization",
  debtCerAdjustment: "sfin.debt.flow.cer",
  debtFxAdjustment: "sfin.debt.flow.fx",
  debtOtherAdjustments: "sfin.debt.flow.other",
  debtGuarantees: "sfin.debt.flow.guarantees",
  debtConsolidation: "sfin.debt.flow.consolidation",
  debtUntendered: "sfin.debt.flow.untendered",
  debtChange: "sfin.debt.flow.total",
  debtPaidPrincipal: "sfin.debt.paid.principal",
  debtPaidInterest: "sfin.debt.paid.interest",
  agroDollars: "sspm.349.2_ACUM_MENSUAL__13",
  primaryExports: "sspm.74.3_IEPP_0_M_35",
  industrialExports: "sspm.74.3_IEMOI_0_M_46",
  capacity: "sspm.31.3_UNG_2004_M_18",
  soybeans: "wbc.soybeans",
  maize: "wbc.maize",
  wheat: "wbc.wheat",
  brent: "wbc.brent",
  wti: "wbc.wti",
  gold: "wbc.gold",
  copper: "wbc.copper",
  ggal: "d912.ggal",
  ypf: "d912.ypfd",
  stockIndex: "wbgem.DSTKMKTXD.ARG",
  al30: "d912.al30",
  gd30: "d912.gd30",
} as const;

/** The day the 2025 lifting of exchange controls for individuals was announced. */
const CEPO_LIFTED = "fx-controls.2025-04-11";

/** Stable ids the presets and the chat vocabulary point at. */
export const SERIES = S;

function chart(ids: Array<string | SeriesRef>, extra: Partial<WidgetDraft> = {}): WidgetDraft {
  return {
    kind: "chart",
    series: ids.map((item) => (typeof item === "string" ? { id: item } : item)),
    ...extra,
  };
}

function stat(id: string, extra: Partial<WidgetDraft> = {}): WidgetDraft {
  return { kind: "stat", series: [{ id }], ...extra };
}

/**
 * The widgets a named view starts with. The second argument, the bond series of
 * SSPM dataset 179, is no longer read: those series end in 2020 and the debt
 * view shows the calculated 2030 bond yields instead. It stays so callers need no change.
 */
export function presetWidgets(preset: PresetId, _debtSeries: string[] = []): WidgetDraft[] {
  switch (preset) {
    case "overview":
      return [
        stat(S.reserves),
        stat(S.wholesale),
        stat(S.cpiMonthly),
        stat(S.emaeSa),
        chart([S.reserves], { mark: "area" }),
        chart([S.retail, S.wholesale]),
        chart([S.cpiMonthly], { mark: "bars" }),
        chart([S.primary, S.financial], { mark: "bars" }),
        chart([S.exports, S.imports]),
        chart([S.unemployment, S.poverty]),
      ];
    case "reserves":
      return [
        stat(S.reserves),
        stat(S.purchases, { transform: "cumsum" }),
        chart([S.reserves], { mark: "area" }),
        chart([S.purchases], { mark: "bars" }),
        { kind: "sankey", flow: "reserves" },
        { kind: "bridge" },
        { kind: "flows" },
        { kind: "simulation", simulation: { kind: "reserve-purchases-off", from: "2025-04-14" } },
        chart([{ op: "ratio", a: S.reserves, b: S.base, label: "Reservas / base monetaria" }]),
        { kind: "definitions", group: "reserves" },
      ];
    case "fx":
      return [
        stat(S.wholesale),
        stat(S.retail),
        // The four below come from the unofficial source. A snapshot without it drops them.
        stat(S.blue),
        stat(S.risk),
        chart([S.retail, S.wholesale]),
        chart([S.wholesale, S.blue, S.mep, S.ccl]),
        chart([
          { op: "ratio", a: S.retail, b: S.wholesale, label: "Minorista / mayorista" },
          { op: "ratio", a: S.blue, b: S.wholesale, label: "Blue / mayorista" },
          { op: "ratio", a: S.ccl, b: S.wholesale, label: "CCL / mayorista" },
        ]),
        chart([S.risk]),
        chart([S.reer]),
        { kind: "simulation", simulation: { kind: "fx-rebase", baseYear: 2015 } },
        { kind: "simulation", simulation: { kind: "fx-shock-debt", pesoStock: 1_000_000_000_000, fx: 1000, shockPct: 10 } },
        { kind: "definitions", group: "fx" },
      ];
    case "prices":
      return [
        stat(S.cpiMonthly),
        stat(S.cpiYoy),
        chart([S.cpiMonthly], { mark: "bars" }),
        chart([S.cpiYoy, S.rem]),
        chart([S.cpi, S.cpiCore, S.cpiRegulated], { transform: "index" }),
        chart([S.cer, S.uva], { transform: "index" }),
        { kind: "definitions", group: "prices" },
      ];
    case "money":
      return [
        stat(S.base),
        stat(S.badlar),
        chart([S.base, S.m2]),
        chart([S.badlar, S.tamar, S.policy]),
        { kind: "sankey", flow: "monetary-base" },
        chart([{ op: "ratio", a: S.base, b: S.wholesale, label: "Base monetaria en dólares al mayorista" }]),
        chart([{ op: "sum", a: S.pases, b: S.leliq, label: "Pases pasivos + LELIQ" }], { mark: "area" }),
        chart([S.deposits, S.loans]),
        chart([S.usdDeposits], { mark: "area" }),
        { kind: "definitions", group: "money" },
      ];
    case "fiscal":
      return [
        stat(S.primary),
        stat(S.financial),
        chart([S.primary, S.financial], { mark: "bars" }),
        chart([S.interest], { mark: "bars" }),
        { kind: "sankey", flow: "fiscal" },
        chart([S.vat, S.incomeTax, S.exportDuties, S.chequeTax, S.fuelTax], { mark: "stack" }),
        chart([S.revenue], { transform: "yoy" }),
        chart([S.primary], { transform: "cumsum", mark: "area" }),
        { kind: "definitions", group: "fiscal" },
      ];
    case "activity":
      return [
        stat(S.emaeSa),
        stat(S.ipi),
        chart([S.emaeSa, S.emae]),
        chart([S.ipi, S.isac]),
        chart([S.gdp]),
        chart([S.gdpImf, S.gdpWb], { mark: "bars" }),
        chart([S.gdpUsd], { mark: "bars" }),
        { kind: "definitions", group: "activity" },
      ];
    case "external":
      return [
        stat(S.exports),
        stat(S.imports),
        chart([S.exports, S.imports]),
        chart([{ op: "diff", a: S.exports, b: S.imports, label: "Saldo comercial" }], { mark: "bars" }),
        chart([S.currentAccount], { mark: "bars" }),
        chart([S.importsGdp]),
        { kind: "definitions", group: "external" },
      ];
    case "social":
      return [
        stat(S.unemployment),
        stat(S.poverty),
        chart([S.unemployment, S.employment]),
        chart([S.poverty]),
        chart([S.wages, S.cpi], { transform: "index" }),
        chart([{ op: "ratio", a: S.ripte, b: S.cpi, label: "RIPTE / IPC" }], { transform: "index" }),
        chart([S.gini]),
        { kind: "definitions", group: "social" },
      ];
    case "debt":
      return [
        stat(S.debtGross),
        // Monthly flows read as the sum over the range: how much the stock grew, how much interest was added to it, how much was paid.
        stat(S.debtChange, { transform: "cumsum" }),
        stat(S.debtCapitalization, { transform: "cumsum" }),
        stat(S.debtPaidInterest, { transform: "cumsum" }),
        chart([S.debtGross], { mark: "area" }),
        // What the stock is made of, by the currency it is owed in. The seven rows add up to the debt in normal payment situation.
        chart([S.debtPesos, S.debtPesosCer, S.debtDollars, S.debtSdr, S.debtEuros, S.debtYen, S.debtOtherCurrencies], { mark: "stack" }),
        // Why the stock moved each month: net new debt, interest added to principal, and the two valuation effects.
        // Why the stock moved. The eight rows add up to the month's total change.
        chart(
          [S.debtNetOperations, S.debtCapitalization, S.debtCerAdjustment, S.debtFxAdjustment, S.debtOtherAdjustments, S.debtGuarantees, S.debtConsolidation, S.debtUntendered],
          { mark: "stack", span: 4 },
        ),
        chart([S.debtFinancing, S.debtRepayments], { mark: "bars" }),
        chart([S.debtPaidPrincipal, S.debtPaidInterest], { mark: "stack" }),
        { kind: "auctions" },
        // What falls due each year, capital and interest, by currency.
        { kind: "maturities" },
        { kind: "sankey", flow: "debt" },
        chart([S.borrowingLocal, S.repaymentLocal], { mark: "bars" }),
        chart([S.netInterest], { mark: "bars" }),
        chart([S.externalDebt, S.imfCredit], { mark: "bars" }),
        chart([S.advances], { mark: "area" }),
        // The dollar yield of the two 2030 bonds, which the panel calculates. The yields of SSPM dataset 179 end in 2020,
        // so they are not part of the view; they can still be added by name.
        chart(["calc.tir.al30", "calc.tir.gd30"], { span: 4 }),
        { kind: "definitions", group: "debt" },
      ];
    case "markets":
      return [
        stat(S.soybeans),
        stat(S.brent),
        stat(S.ggal),
        stat(S.risk),
        chart([S.soybeans, S.maize, S.wheat]),
        chart([S.brent, S.wti]),
        chart([S.ggal, S.ypf], { transform: "index" }),
        chart([
          { op: "ratio", a: S.ggal, b: S.ccl, label: "GGAL en dólares al CCL" },
          { op: "ratio", a: S.ypf, b: S.ccl, label: "YPF en dólares al CCL" },
        ]),
        chart([S.al30, S.gd30]),
        // How far the foreign-law bond is above the local-law one, against its own last 20 shared closes.
        chart([{ expr: `([${S.gd30}] / [${S.al30}] - 1) * 100`, label: "GD30/AL30" }], {
          bands: { mode: "rolling", window: BAND_WINDOW.fallback, levels: [1, 2] },
          period: "3m",
        }),
        // The open index that goes on after the official Merval series stops, as published and in dollars at the CCL.
        chart([S.stockIndex], { mark: "area" }),
        chart([{ op: "ratio", a: S.stockIndex, b: S.ccl, label: "Índice bursátil en dólares al CCL" }]),
        chart([S.gold, S.copper], { transform: "index" }),
        { kind: "correlation", series: [{ id: S.soybeans }, { id: S.agroDollars }, { id: S.primaryExports }, { id: S.exports }] },
        { kind: "heatmap", series: [{ id: S.soybeans }], transform: "yoy" },
      ];
    case "analysis":
      return [
        { kind: "scatter", series: [{ id: S.emaeSa }, { id: S.privateJobs }] },
        { kind: "correlation", series: [{ id: S.emaeSa }, { id: S.privateJobs }] },
        {
          kind: "event",
          series: [{ op: "ratio", a: S.revenue, b: S.cpi, label: "Recaudación tributaria / IPC" }],
          anchors: [CEPO_LIFTED],
        },
        { kind: "event", series: [{ id: S.wholesale }, { id: S.blue }], anchors: [CEPO_LIFTED], window: { before: 6, after: 12 } },
        chart([S.exports, S.imports], { marks: ["bars", "line"], events: true, span: 4 }),
        { kind: "correlation", series: [{ id: S.cpiMonthly }, { id: S.wholesale }, { id: S.base }, { id: S.wages }, { id: S.emaeSa }], span: 2 },
        { kind: "heatmap", series: [{ id: S.cpiMonthly }], transform: "level" },
      ];
    case "forecasts": {
      // Series whose past forecasts were measured. The first three beat repeating the last value; the last two show the common case, where nothing does.
      const ahead = (horizon: number): Partial<WidgetDraft> => ({ forecast: { method: "auto", horizon, level: 80 } });
      return [
        chart([S.industrialExports], { span: 4, ...ahead(12) }),
        chart([S.capacity], ahead(12)),
        chart([S.primaryExports], ahead(12)),
        chart([S.reserves], { period: "6m", ...ahead(20) }),
        chart([S.revenue], { transform: "yoy", ...ahead(12) }),
      ];
    }
    default:
      return [];
  }
}
