import { DEFINITION_GROUPS, type DefinitionGroup } from "./types.js";
import { isSeriesId } from "./validate.js";

/**
 * The public panel as data. The timeline, the widget builder and the chat all
 * change the panel by dispatching the same actions, so nothing on the page
 * has a private way to edit it. A dashboard is a view: it never writes series.
 */

export type WidgetKind = "chart" | "stat" | "table" | "bridge" | "flows" | "definitions" | "simulation" | "sources";
export type Transform = "level" | "pct" | "yoy" | "index" | "diff" | "cumsum";
export type Mark = "line" | "area" | "bars";
export type CombineOp = "ratio" | "diff" | "sum" | "product";
export type WidgetSpan = 1 | 2 | 3 | 4;

export const WIDGET_KINDS: WidgetKind[] = ["chart", "stat", "table", "bridge", "flows", "definitions", "simulation", "sources"];
export const TRANSFORMS: Transform[] = ["level", "pct", "yoy", "index", "diff", "cumsum"];
export const MARKS: Mark[] = ["line", "area", "bars"];
export const COMBINE_OPS: CombineOp[] = ["ratio", "diff", "sum", "product"];

export const MAX_WIDGETS = 24;
export const MAX_WIDGET_SERIES = 8;
const MAX_TITLE = 120;
/** Upper limit for a peso stock or an exchange rate a reader types into a simulation. */
const SIMULATION_MAX = 1e18;
/** The part of a share link after the `#`. */
export const SHARE_KEY = "panel=";
/** A longer share fragment is not opened, so one is not made either. */
export const MAX_SHARE_CHARS = 24_000;

/** A published series, or two published series combined point by point. */
export type SeriesRef = { id: string } | { op: CombineOp; a: string; b: string; label?: string };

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
}

export type WidgetDraft = { kind: WidgetKind } & Partial<Omit<WidgetSpec, "id" | "kind">>;

export interface DashboardState {
  version: 1;
  range: { from: string; to: string };
  /** Two dates read side by side. Null when the comparison is off. */
  compare: { a: string; b: string } | null;
  widgets: WidgetSpec[];
}

export type DashboardAction =
  | { type: "setRange"; from: string; to: string }
  | { type: "setCompare"; a: string; b: string }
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
  return "id" in ref ? ref.id : `${ref.op}(${ref.a},${ref.b})`;
}

export function seriesRefIds(ref: SeriesRef): string[] {
  return "id" in ref ? [ref.id] : [ref.a, ref.b];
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

const DEFAULT_SPAN: Record<WidgetKind, WidgetSpan> = {
  chart: 2,
  stat: 1,
  table: 2,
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

  const seen = new Set<string>();
  const series: SeriesRef[] = [];
  for (const item of Array.isArray(record.series) ? record.series : []) {
    const ref = cleanRef(item, known);
    if (!ref) continue;
    const key = seriesRefKey(ref);
    if (seen.has(key)) continue;
    seen.add(key);
    series.push(ref);
    if (series.length >= MAX_WIDGET_SERIES) break;
  }
  const needsSeries = kind === "chart" || kind === "stat" || kind === "table";
  if (needsSeries && series.length === 0) return null;

  const simulation = kind === "simulation" ? cleanSimulation(record.simulation) : undefined;
  if (kind === "simulation" && !simulation) return null;

  const group =
    typeof record.group === "string" && DEFINITION_GROUPS.includes(record.group as DefinitionGroup)
      ? (record.group as DefinitionGroup)
      : undefined;
  if (kind === "definitions" && !group) return null;

  const span = [1, 2, 3, 4].includes(record.span as number) ? (record.span as WidgetSpan) : DEFAULT_SPAN[kind];
  const title = typeof record.title === "string" && record.title.trim() ? record.title.trim().slice(0, MAX_TITLE) : undefined;
  return {
    id,
    kind,
    ...(title ? { title } : {}),
    span,
    series: needsSeries ? (kind === "stat" ? series.slice(0, 1) : series) : [],
    transform: TRANSFORMS.includes(record.transform as Transform) ? (record.transform as Transform) : "level",
    mark: MARKS.includes(record.mark as Mark) ? (record.mark as Mark) : "line",
    ...(group ? { group } : {}),
    ...(simulation ? { simulation } : {}),
  };
}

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
      if (state.compare?.a === a && state.compare.b === b) return state;
      return { ...state, compare: { a, b } };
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
      if (source.series.length === 0 || !["chart", "stat", "table"].includes(target.kind)) return state;
      const merged = normalizeWidget(
        {
          ...target,
          // One number cannot show two series, so a merged tile becomes a chart.
          kind: target.kind === "stat" ? "chart" : target.kind,
          span: target.kind === "stat" ? 2 : target.span,
          title: undefined,
          series: [...target.series, ...source.series],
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
    compare = { a, b };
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

/**
 * The fragment of a share link for this panel, without the `#`. Null when it
 * would be longer than a reader's page accepts, so a link that cannot open is
 * never copied.
 */
export function shareFragment(state: DashboardState): string | null {
  const fragment = `${SHARE_KEY}${encodeDashboard(state)}`;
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
    hash.startsWith(SHARE_KEY) && hash.length <= MAX_SHARE_CHARS ? decodeDashboard(hash.slice(SHARE_KEY.length), known) : null;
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
  | "debt";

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
];

const S = {
  reserves: "bcra.monetarias.1",
  purchases: "bcra.monetarias.78",
  retail: "bcra.monetarias.4",
  wholesale: "bcra.monetarias.5",
  blue: "ad.dolar.blue",
  mep: "ad.dolar.mep",
  ccl: "ad.dolar.ccl",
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
} as const;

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
 * The widgets a named view starts with. `debtSeries` is the list of bond
 * series in the snapshot, because those ids come from the file's header.
 */
export function presetWidgets(preset: PresetId, debtSeries: string[] = []): WidgetDraft[] {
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
        ...(debtSeries.length > 0 ? [chart(debtSeries.filter((id) => id.endsWith(".yield")).slice(0, 6), { span: 4 })] : []),
        ...(debtSeries.length > 0 ? [chart(debtSeries.filter((id) => id.endsWith(".cotizacion")).slice(0, 6), { span: 4 })] : []),
        { kind: "definitions", group: "debt" },
      ];
    default:
      return [];
  }
}
