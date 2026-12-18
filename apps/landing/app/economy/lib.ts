import {
  combineLag,
  dayNumber,
  gapLimit,
  isUnofficialSeries,
  isoDay,
  refColumn,
  refTitle,
  refUnit,
  seriesRefIds,
  seriesRefKey,
  transformColumn,
  valueAt,
  type Column,
  type DashboardAction,
  type DashboardState,
  type DefinitionGroup,
  type Frequency,
  type IndexedStore,
  type Mark,
  type Points,
  type PresetId,
  type SeriesIndex,
  type SeriesRef,
  type SourceRun,
  type Transform,
  type WidgetKind,
  type WidgetSpan,
  type WidgetSpec,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";

/** Categorical series colors, in fixed order. Checked for colorblind separation on a white surface. */
export const PALETTE = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"] as const;

export function seriesColor(position: number): string {
  return PALETTE[position % PALETTE.length] ?? PALETTE[0];
}

export interface PanelContext {
  index: SeriesIndex;
  store: IndexedStore;
  runs: SourceRun[];
  locale: Locale;
  t: Copy;
  /** The snapshot date. The timeline ends here; source projections after it are not drawn. */
  today: string;
  extent: { from: string; to: string };
  /** The range the widgets draw. It follows the brush while it is dragged. */
  range: { from: string; to: string };
  compare: { a: string; b: string } | null;
  state: DashboardState;
  dispatch: (actions: DashboardAction | DashboardAction[]) => void;
}

// ── Copy ───────────────────────────────────────────────────────────────────

const es = {
  eyebrow: "Series publicadas",
  title: "Economía argentina",
  lede: "Armá tu propio panel con series publicadas. Cada número lleva su fuente, unidad y fecha, y los que no son oficiales están marcados. Un hueco sigue siendo un hueco.",
  loading: "Cargando las series…",
  loadFailed: "No se pudieron cargar las series.",
  snapshot: (date: string, series: number, points: string) => `Datos al ${date} · ${series} series · ${points} observaciones`,
  views: "Vistas",
  addWidget: "Widget",
  undo: "Deshacer",
  redo: "Rehacer",
  share: "Copiar enlace",
  shared: "Enlace copiado",
  shareFailed: "No se pudo copiar",
  shareTooLong: "Panel demasiado grande para un enlace",
  sharedNotice: "Estás viendo un panel compartido. Tu panel guardado sigue como estaba. Lo que cambies acá no se guarda hasta que elijas.",
  sharedKeep: "Quedarme con este",
  sharedBack: "Volver a mi panel",
  reset: "Restablecer",
  emptyPanel: "El panel está vacío. Agregá un widget, elegí una vista o pedíselo al chat.",
  // Timeline
  timeline: "Línea temporal",
  from: "Desde",
  to: "Hasta",
  max: "Máx",
  ytd: "Año",
  compare: "Comparar",
  compareOn: "Comparando",
  pointA: "A",
  pointB: "B",
  context: "Fondo",
  rangeHandleFrom: "Inicio del rango",
  rangeHandleTo: "Fin del rango",
  timelineHint: "Arrastrá para elegir un rango. Mové los bordes para ajustarlo.",
  // Widgets
  menu: "Opciones",
  edit: "Editar",
  duplicate: "Duplicar",
  remove: "Quitar",
  size: "Tamaño",
  showTable: "Ver tabla",
  showChart: "Ver gráfico",
  mergeWith: "Combinar con…",
  mergeHint: "Suma las series de este widget al otro.",
  download: "Descargar CSV",
  drag: "Mover",
  noData: "No hay observaciones en este rango.",
  noDataHint: (from: string, to: string) => `La serie tiene datos del ${from} al ${to}.`,
  source: "Fuente",
  lastData: "Último dato",
  projection: (date: string) => `La fuente publica proyecciones después del ${date}. No se dibujan.`,
  viewNote: "Es una vista calculada acá. No es una serie publicada.",
  unofficial: "No oficial",
  unofficialNote: "Dato no oficial: lo releva un sitio privado y ningún organismo público lo publica.",
  inRange: "en el rango",
  date: "Fecha",
  change: "Diferencia",
  changePct: "Variación",
  rowsShown: (shown: number, total: number) => `${shown} de ${total} filas. El CSV las trae todas.`,
  staleAt: "último dato",
  // Kinds
  kinds: {
    chart: "Gráfico",
    stat: "Indicador",
    table: "Tabla",
    bridge: "Puente de reservas",
    flows: "Compras frente al stock",
    definitions: "Definiciones",
    simulation: "Simulación",
    sources: "Fuentes",
  } as Record<WidgetKind, string>,
  kindHints: {
    chart: "Una o más series en el tiempo.",
    stat: "El último valor y su cambio en el rango.",
    table: "Los valores, fecha por fecha.",
    bridge: "De reservas brutas al resto, línea por línea.",
    flows: "Flujos publicados contra el cambio del stock.",
    definitions: "Cada definición con su fórmula y su número.",
    simulation: "Cuentas sobre series publicadas.",
    sources: "De dónde sale cada dato y con qué licencia.",
  } as Record<WidgetKind, string>,
  transforms: {
    level: "Valor publicado",
    pct: "Variación % vs. período anterior",
    yoy: "Variación % interanual",
    index: "Base 100 al inicio",
    diff: "Variación absoluta",
    cumsum: "Acumulado en el rango",
  } as Record<Transform, string>,
  transformShort: {
    level: "",
    pct: "var. %",
    yoy: "var. % interanual",
    index: "base 100",
    diff: "variación",
    cumsum: "acumulado",
  } as Record<Transform, string>,
  marks: { line: "Líneas", area: "Área", bars: "Barras" } as Record<Mark, string>,
  sizes: { 1: "Chico", 2: "Mediano", 3: "Grande", 4: "Ancho completo" } as Record<WidgetSpan, string>,
  groups: {
    reserves: "Reservas",
    fx: "Tipo de cambio",
    prices: "Precios",
    money: "Dinero y tasas",
    fiscal: "Fiscal",
    debt: "Deuda",
    activity: "Actividad",
    external: "Sector externo",
    social: "Empleo e ingresos",
  } as Record<DefinitionGroup, string>,
  presets: {
    overview: "Panorama",
    reserves: "Reservas",
    fx: "Dólar",
    prices: "Precios",
    money: "Dinero y tasas",
    fiscal: "Fiscal",
    activity: "Actividad",
    external: "Sector externo",
    social: "Empleo e ingresos",
    debt: "Deuda",
  } as Record<PresetId, string>,
  frequencies: { D: "diaria", M: "mensual", Q: "trimestral", S: "semestral", A: "anual" } as Record<Frequency, string>,
  ops: { ratio: "dividido", diff: "menos", sum: "más", product: "por" } as Record<"ratio" | "diff" | "sum" | "product", string>,
  // Builder
  builderTitle: "Armar un widget",
  builderEdit: "Editar widget",
  step1: "Tipo",
  step2: "Series",
  step3: "Cómo se muestra",
  search: "Buscar una serie…",
  allGroups: "Todas",
  selected: "Elegidas",
  noneSelected: "Elegí al menos una serie de la lista.",
  maxSeries: (max: number) => `Hasta ${max} series por widget.`,
  combine: "Combinar dos series",
  combineHint: "Crea una serie nueva a partir de dos, fecha por fecha.",
  combineAdd: "Agregar combinación",
  transform: "Cálculo",
  mark: "Dibujo",
  titleField: "Título (opcional)",
  group: "Grupo",
  simulationKind: "Simulación",
  simRebase: "Tipo de cambio real con otro año base",
  simPurchases: "Reservas sin compras del BCRA",
  simShock: "Shock cambiario sobre un stock en pesos",
  preview: "Vista previa",
  add: "Agregar al panel",
  save: "Guardar",
  cancel: "Cancelar",
  close: "Cerrar",
  coverage: (from: string, to: string) => `${from} → ${to}`,
  noMatches: "Ninguna serie coincide.",
  // Special widgets
  bridgeDate: "Fecha",
  operation: { total: "Total", subtract: "Se resta", remainder: "Resto", alternate: "Otro total" } as Record<string, string>,
  flowsTitle: (from: string, to: string) => `Del ${from} al ${to}`,
  stockChange: "Cambio del stock de reservas",
  residual: "Resto no explicado por estos flujos",
  baseYear: "Año base",
  purchasesFrom: "Compras en cero desde",
  pesoStock: "Stock en pesos",
  fxRate: "Pesos por dólar",
  shockPct: "Shock %",
  publishedFx: "Al tipo de cambio dado",
  shockedFx: "Después del shock",
  unavailable: "Sin serie abierta",
  reconstruction: "Se calcula acá",
  addSeries: "Agregar al panel",
  runOk: "Actualizada",
  runFailed: "Falló la última carga",
  license: "Licencia",
  // Chat
  chatTitle: "Guía del panel",
  chatSubtitle: "Pedile cambios. Vocabulario fijo, sin modelo de lenguaje.",
  chatPlaceholder: "Ej.: compará diciembre 2023 con hoy",
  chatSend: "Enviar",
  chatOpen: "Abrir la guía",
  chatHide: "Ocultar la guía",
  chatWelcome:
    "Puedo mover la línea temporal, comparar dos fechas, armar y combinar widgets, cargar vistas y decirte el valor de una serie con su fuente. Probá con uno de estos pedidos.",
  chatApplied: "Cambios en el panel",
  chatUndo: "Deshacer",
  chatUndone: "Deshecho",
  chatError: "No pude leer ese mensaje.",
  actions: {
    setRange: (a: DashboardAction) => (a.type === "setRange" ? `Rango ${a.from} → ${a.to}` : ""),
    setCompare: (a: DashboardAction) => (a.type === "setCompare" ? `Comparar ${a.a} y ${a.b}` : ""),
    clearCompare: () => "Sin comparación",
    addWidget: () => "Widget nuevo",
    updateWidget: () => "Widget cambiado",
    removeWidget: () => "Widget quitado",
    moveWidget: () => "Widget movido",
    duplicateWidget: () => "Widget duplicado",
    mergeWidgets: () => "Widgets combinados",
    replaceWidgets: () => "Vista cargada",
    load: () => "Panel cargado",
  } as Record<DashboardAction["type"], (action: DashboardAction) => string>,
};

export type Copy = typeof es;

const en: Copy = {
  eyebrow: "Published series",
  title: "Argentina's economy",
  lede: "Build your own panel from published series. Each number carries its source, unit and date, and the unofficial ones are marked. A gap stays a gap.",
  loading: "Loading the series…",
  loadFailed: "The series did not load.",
  snapshot: (date, series, points) => `Data as of ${date} · ${series} series · ${points} observations`,
  views: "Views",
  addWidget: "Widget",
  undo: "Undo",
  redo: "Redo",
  share: "Copy link",
  shared: "Link copied",
  shareFailed: "Could not copy",
  shareTooLong: "Panel too large for a link",
  sharedNotice: "You are viewing a shared panel. Your saved panel is unchanged. Edits here are not saved until you choose.",
  sharedKeep: "Keep this one",
  sharedBack: "Back to my panel",
  reset: "Reset",
  emptyPanel: "The panel is empty. Add a widget, pick a view or ask the guide.",
  timeline: "Timeline",
  from: "From",
  to: "To",
  max: "Max",
  ytd: "YTD",
  compare: "Compare",
  compareOn: "Comparing",
  pointA: "A",
  pointB: "B",
  context: "Backdrop",
  rangeHandleFrom: "Range start",
  rangeHandleTo: "Range end",
  timelineHint: "Drag to pick a range. Move the edges to adjust it.",
  menu: "Options",
  edit: "Edit",
  duplicate: "Duplicate",
  remove: "Remove",
  size: "Size",
  showTable: "Show table",
  showChart: "Show chart",
  mergeWith: "Merge into…",
  mergeHint: "Adds this widget's series to the other one.",
  download: "Download CSV",
  drag: "Move",
  noData: "No observations in this range.",
  noDataHint: (from, to) => `The series has data from ${from} to ${to}.`,
  source: "Source",
  lastData: "Last value",
  projection: (date) => `The source publishes projections after ${date}. They are not drawn.`,
  viewNote: "This is a view computed here. It is not a published series.",
  unofficial: "Unofficial",
  unofficialNote: "Unofficial figure: a private site relays it and no public body publishes it.",
  inRange: "in the range",
  date: "Date",
  change: "Difference",
  changePct: "Change",
  rowsShown: (shown, total) => `${shown} of ${total} rows. The CSV has all of them.`,
  staleAt: "last value",
  kinds: {
    chart: "Chart",
    stat: "Stat",
    table: "Table",
    bridge: "Reserves bridge",
    flows: "Purchases against the stock",
    definitions: "Definitions",
    simulation: "Simulation",
    sources: "Sources",
  },
  kindHints: {
    chart: "One or more series over time.",
    stat: "The last value and its change in the range.",
    table: "The values, date by date.",
    bridge: "From gross reserves to the remainder, line by line.",
    flows: "Published flows against the change in the stock.",
    definitions: "Each definition with its formula and number.",
    simulation: "Arithmetic over published series.",
    sources: "Where each number comes from and under which license.",
  },
  transforms: {
    level: "Published value",
    pct: "% change vs. previous period",
    yoy: "% change year over year",
    index: "Base 100 at the start",
    diff: "Absolute change",
    cumsum: "Cumulative in the range",
  },
  transformShort: { level: "", pct: "% change", yoy: "% change YoY", index: "base 100", diff: "change", cumsum: "cumulative" },
  marks: { line: "Lines", area: "Area", bars: "Bars" },
  sizes: { 1: "Small", 2: "Medium", 3: "Large", 4: "Full width" },
  groups: {
    reserves: "Reserves",
    fx: "Exchange rate",
    prices: "Prices",
    money: "Money and rates",
    fiscal: "Fiscal",
    debt: "Debt",
    activity: "Activity",
    external: "External sector",
    social: "Jobs and income",
  },
  presets: {
    overview: "Overview",
    reserves: "Reserves",
    fx: "Dollar",
    prices: "Prices",
    money: "Money and rates",
    fiscal: "Fiscal",
    activity: "Activity",
    external: "External sector",
    social: "Jobs and income",
    debt: "Debt",
  },
  frequencies: { D: "daily", M: "monthly", Q: "quarterly", S: "half-yearly", A: "annual" },
  ops: { ratio: "divided by", diff: "minus", sum: "plus", product: "times" },
  builderTitle: "Build a widget",
  builderEdit: "Edit widget",
  step1: "Type",
  step2: "Series",
  step3: "How it is shown",
  search: "Search a series…",
  allGroups: "All",
  selected: "Selected",
  noneSelected: "Pick at least one series from the list.",
  maxSeries: (max) => `Up to ${max} series per widget.`,
  combine: "Combine two series",
  combineHint: "Makes a new series out of two, date by date.",
  combineAdd: "Add combination",
  transform: "Calculation",
  mark: "Mark",
  titleField: "Title (optional)",
  group: "Group",
  simulationKind: "Simulation",
  simRebase: "Real exchange rate on another base year",
  simPurchases: "Reserves without BCRA purchases",
  simShock: "Exchange-rate shock on a peso stock",
  preview: "Preview",
  add: "Add to the panel",
  save: "Save",
  cancel: "Cancel",
  close: "Close",
  coverage: (from, to) => `${from} → ${to}`,
  noMatches: "No series matches.",
  bridgeDate: "Date",
  operation: { total: "Total", subtract: "Subtracted", remainder: "Remainder", alternate: "Another total" },
  flowsTitle: (from, to) => `From ${from} to ${to}`,
  stockChange: "Change in the reserve stock",
  residual: "Remainder these flows do not explain",
  baseYear: "Base year",
  purchasesFrom: "Purchases at zero from",
  pesoStock: "Peso stock",
  fxRate: "ARS per USD",
  shockPct: "Shock %",
  publishedFx: "At the given exchange rate",
  shockedFx: "After the shock",
  unavailable: "No open series",
  reconstruction: "Computed here",
  addSeries: "Add to the panel",
  runOk: "Up to date",
  runFailed: "The last load failed",
  license: "License",
  chatTitle: "Panel guide",
  chatSubtitle: "Ask for changes. Fixed vocabulary, no language model.",
  chatPlaceholder: "E.g.: compare December 2023 with today",
  chatSend: "Send",
  chatOpen: "Open the guide",
  chatHide: "Hide the guide",
  chatWelcome:
    "I can move the timeline, compare two dates, build and combine widgets, load views and tell you the value of a series with its source. Try one of these.",
  chatApplied: "Changes to the panel",
  chatUndo: "Undo",
  chatUndone: "Undone",
  chatError: "That message could not be read.",
  actions: {
    setRange: (a) => (a.type === "setRange" ? `Range ${a.from} → ${a.to}` : ""),
    setCompare: (a) => (a.type === "setCompare" ? `Compare ${a.a} and ${a.b}` : ""),
    clearCompare: () => "No comparison",
    addWidget: () => "New widget",
    updateWidget: () => "Widget changed",
    removeWidget: () => "Widget removed",
    moveWidget: () => "Widget moved",
    duplicateWidget: () => "Widget duplicated",
    mergeWidgets: () => "Widgets merged",
    replaceWidgets: () => "View loaded",
    load: () => "Panel loaded",
  },
};

export const COPY: Record<Locale, Copy> = { es, en };

// ── Formatting ─────────────────────────────────────────────────────────────

function tag(locale: Locale): string {
  return locale === "es" ? "es-AR" : "en-US";
}

export function formatNumber(value: number, locale: Locale, digits = 2): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const max = abs >= 1000 ? Math.min(digits, 1) : abs < 1 && abs > 0 ? Math.max(digits, 3) : digits;
  return new Intl.NumberFormat(tag(locale), { maximumFractionDigits: max }).format(value);
}

export function formatCompact(value: number, locale: Locale): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs < 10_000) return new Intl.NumberFormat(tag(locale), { maximumFractionDigits: abs < 10 ? 2 : abs < 100 ? 1 : 0 }).format(value);
  return new Intl.NumberFormat(tag(locale), { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

export function formatSigned(value: number, locale: Locale, digits = 2): string {
  if (!Number.isFinite(value)) return "—";
  const text = formatNumber(Math.abs(value), locale, digits);
  return value > 0 ? `+${text}` : value < 0 ? `−${text}` : text;
}

const MONTHS: Record<Locale, string[]> = {
  es: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};

/** A date the way its frequency reads: a month for monthly data, a quarter for quarterly. */
export function formatDay(day: number, locale: Locale, frequency: Frequency = "D"): string {
  const iso = isoDay(day);
  const year = iso.slice(0, 4);
  const month = Number(iso.slice(5, 7));
  const name = MONTHS[locale][month - 1] ?? "";
  if (frequency === "A") return year;
  if (frequency === "S") return `${month <= 6 ? "S1" : "S2"} ${year}`;
  if (frequency === "Q") return `${locale === "es" ? "T" : "Q"}${Math.ceil(month / 3)} ${year}`;
  if (frequency === "M") return `${name} ${year}`;
  const date = Number(iso.slice(8, 10));
  return locale === "es" ? `${date} ${name} ${year}` : `${name} ${date}, ${year}`;
}

export function monthLabel(day: number, locale: Locale, withYear: boolean): string {
  const iso = isoDay(day);
  const name = MONTHS[locale][Number(iso.slice(5, 7)) - 1] ?? "";
  return withYear ? `${name} ${iso.slice(2, 4)}` : name;
}

// ── Units ──────────────────────────────────────────────────────────────────

export interface UnitInfo {
  label: string;
  /** Multiplies the published value for the screen: 100 for a proportion. */
  scale: number;
  /** Goes right after a value: "%" or nothing. */
  suffix: string;
}

function refUnitLabel(index: SeriesIndex, ref: SeriesRef): string {
  if ("id" in ref) return index.get(ref.id)?.unit ?? "";
  const a = index.get(ref.a)?.unit ?? "";
  const b = index.get(ref.b)?.unit ?? "";
  // Pesos divided by pesos per dollar reads as dollars. Two exchange rates divided are a plain ratio.
  if (ref.op === "ratio" && a !== b && b === "ARS por USD" && /ARS|pesos/.test(a)) {
    return a.replace(/ARS|pesos corrientes|pesos/, "USD");
  }
  return refUnit(index, ref);
}

export function unitInfo(index: SeriesIndex, ref: SeriesRef, transform: Transform, t: Copy): UnitInfo {
  if (transform === "pct" || transform === "yoy") return { label: t.transformShort[transform], scale: 1, suffix: "%" };
  if (transform === "index") return { label: t.transformShort.index, scale: 1, suffix: "" };
  const unit = refUnitLabel(index, ref);
  const extra = transform === "level" ? "" : ` · ${t.transformShort[transform]}`;
  if ("id" in ref && unit.startsWith("proporción")) {
    return { label: `${unit.replace("proporción", "%")}${extra}`, scale: 100, suffix: "%" };
  }
  if (unit.startsWith("porcentaje")) return { label: `${unit.replace("porcentaje", "%")}${extra}`.trim(), scale: 1, suffix: "%" };
  return { label: `${unit}${extra}`, scale: 1, suffix: "" };
}

// ── Series for a widget ────────────────────────────────────────────────────

export interface BuiltSeries {
  key: string;
  ref: SeriesRef;
  label: string;
  unit: UnitInfo;
  frequency: Frequency;
  color: string;
  /** The window, transformed and scaled. */
  points: Points;
  /** Largest step still drawn as one line. */
  gap: number;
  /** Values read at the two comparison dates, or null when the comparison is off. */
  compare: { a: { day: number; value: number } | null; b: { day: number; value: number } | null } | null;
  publisher: string;
  ids: string[];
  /** First and last day the source has, before any window. */
  bounds: { from: number; to: number } | null;
  /** True when the source has observations after the snapshot date. */
  projected: boolean;
  computed: boolean;
  /** True when one of its series comes from the source no public body publishes. */
  unofficial: boolean;
}

/** True when the reference reads a series no public body publishes. */
export function refUnofficial(index: SeriesIndex, ref: SeriesRef): boolean {
  return seriesRefIds(ref).some((id) => {
    const meta = index.get(id);
    return meta != null && isUnofficialSeries(meta);
  });
}

const columnCache = new WeakMap<SeriesIndex, Map<string, Column>>();

function scaledColumn(index: SeriesIndex, ref: SeriesRef, scale: number): Column | null {
  let cache = columnCache.get(index);
  if (!cache) {
    cache = new Map();
    columnCache.set(index, cache);
  }
  const key = `${seriesRefKey(ref)}×${scale}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const raw = refColumn(index, ref);
  if (!raw) return null;
  let column: Column = raw;
  if (scale !== 1) {
    const values = new Float64Array(raw.values.length);
    for (let i = 0; i < raw.values.length; i += 1) values[i] = (raw.values[i] ?? Number.NaN) * scale;
    column = { days: raw.days, values };
  }
  cache.set(key, column);
  return column;
}

export function refFrequency(index: SeriesIndex, ref: SeriesRef): Frequency {
  return index.get("id" in ref ? ref.id : ref.a)?.frequency ?? "D";
}

export function buildSeries(
  context: Pick<PanelContext, "index" | "t" | "today">,
  widget: Pick<WidgetSpec, "series" | "transform">,
  range: { from: string; to: string },
  compare: { a: string; b: string } | null,
): BuiltSeries[] {
  const { index, t } = context;
  const fromDay = dayNumber(range.from);
  const toDay = dayNumber(range.to);
  const todayDay = dayNumber(context.today);
  const built: BuiltSeries[] = [];
  widget.series.forEach((ref, position) => {
    const unit = unitInfo(index, ref, widget.transform, t);
    const column = scaledColumn(index, ref, unit.scale);
    if (!column) return;
    const frequency = refFrequency(index, ref);
    const aDay = compare ? dayNumber(compare.a) : null;
    const bDay = compare ? dayNumber(compare.b) : null;
    // With a comparison on, base 100 sits at point A, so B reads as the change.
    // The base is the value A reads (the last one published on or before it), so A is exactly 100.
    const baseDay = aDay ?? fromDay;
    const baseRule = aDay != null ? "last" : "first";
    const points = transformColumn(column, widget.transform, frequency, fromDay, toDay, baseDay, baseRule);
    let compared: BuiltSeries["compare"] = null;
    if (aDay != null && bDay != null) {
      // A and B can sit outside the window, and the value A reads can be older than A.
      const wideFrom = widget.transform === "cumsum" ? Math.min(fromDay, aDay) : Math.min(fromDay, aDay, column.days[0] ?? fromDay);
      const wide =
        widget.transform === "level"
          ? column
          : transformColumn(column, widget.transform, frequency, wideFrom, Math.max(toDay, bDay), baseDay, baseRule);
      compared = { a: valueAt(wide, aDay), b: valueAt(wide, bDay) };
    }
    const ids = seriesRefIds(ref);
    const first = column.days.length > 0 ? (column.days[0] ?? 0) : null;
    const last = column.days.length > 0 ? (column.days[column.days.length - 1] ?? 0) : null;
    built.push({
      key: seriesRefKey(ref),
      ref,
      label: refTitle(index, ref),
      unit,
      frequency,
      color: seriesColor(position),
      points,
      gap: "id" in ref ? gapLimit(frequency) : Math.max(gapLimit(frequency), combineLag(refFrequency(index, { id: ref.b })) * 2),
      compare: compared,
      publisher: [...new Set(ids.map((id) => index.get(id)?.publisher ?? ""))].filter(Boolean).join(" · "),
      ids,
      bounds: first != null && last != null ? { from: first, to: Math.min(last, todayDay) } : null,
      projected: last != null && last > todayDay,
      computed: !("id" in ref) || widget.transform !== "level",
      unofficial: refUnofficial(index, ref),
    });
  });
  return built;
}

// ── CSV ────────────────────────────────────────────────────────────────────

/** Quotes a cell and defuses a leading formula character, so a spreadsheet never runs it. */
export function csvEscape(value: string): string {
  const neutralized = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${neutralized.replaceAll('"', '""')}"`;
}

export function seriesCsv(series: BuiltSeries[], vintage: string): string {
  const lines = [["series", "label", "unit", "period", "value", "publisher", "vintage"].map(csvEscape).join(",")];
  for (const item of series) {
    for (let i = 0; i < item.points.days.length; i += 1) {
      lines.push(
        [item.key, item.label, item.unit.label, isoDay(item.points.days[i] ?? 0), String(item.points.values[i] ?? ""), item.publisher, vintage]
          .map(csvEscape)
          .join(","),
      );
    }
  }
  return lines.join("\n");
}

export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

// ── Scales ─────────────────────────────────────────────────────────────────

/** Round tick values that cover [min, max]. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
  if (min === max) {
    const pad = Math.abs(min) > 0 ? Math.abs(min) * 0.1 : 1;
    min -= pad;
    max += pad;
  }
  const rough = (max - min) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const unit = rough / power;
  const step = (unit >= 5 ? 10 : unit >= 2 ? 5 : unit >= 1 ? 2 : 1) * power;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let value = start; value <= max + step * 0.5; value += step) ticks.push(Number(value.toPrecision(12)));
  if ((ticks[ticks.length - 1] ?? max) < max) ticks.push(Number(((ticks[ticks.length - 1] ?? 0) + step).toPrecision(12)));
  return ticks;
}

export interface TimeTick {
  day: number;
  label: string;
}

/** Calendar ticks: years for a long span, months for a short one, days for a few weeks. */
export function timeTicks(fromDay: number, toDay: number, maxTicks: number, locale: Locale): TimeTick[] {
  const span = toDay - fromDay;
  const limit = Math.max(2, maxTicks);
  if (span <= 70) {
    const step = [1, 2, 7, 14].find((item) => span / item <= limit) ?? 14;
    const ticks: TimeTick[] = [];
    for (let day = Math.ceil(fromDay / step) * step; day <= toDay; day += step) {
      const iso = isoDay(day);
      ticks.push({ day, label: `${Number(iso.slice(8, 10))} ${monthLabel(day, locale, false)}` });
    }
    return ticks;
  }
  const months = span / 30.44;
  const step = [1, 2, 3, 6, 12, 24, 60, 120].find((item) => months / item <= limit) ?? 240;
  const start = isoDay(fromDay);
  let year = Number(start.slice(0, 4));
  let month = Number(start.slice(5, 7)) - 1;
  // Snap to a multiple of the step so labels land on January, or on quarter starts.
  if (step >= 12) {
    if (month > 0 || Number(start.slice(8, 10)) > 1) year += 1;
    year = Math.ceil(year / (step / 12)) * (step / 12);
    month = 0;
  } else {
    month = Math.ceil(month / step) * step;
  }
  const ticks: TimeTick[] = [];
  for (let guard = 0; guard < 400; guard += 1) {
    const date = Date.UTC(year, month, 1);
    const day = Math.round(date / 86_400_000);
    if (day > toDay) break;
    if (day >= fromDay) {
      const iso = isoDay(day);
      ticks.push({ day, label: step >= 12 ? iso.slice(0, 4) : monthLabel(day, locale, iso.slice(5, 7) === "01" || ticks.length === 0) });
    }
    month += step;
  }
  return ticks;
}

export function clampIso(value: string, min: string, max: string): string {
  return value < min ? min : value > max ? max : value;
}

export { dayNumber, isoDay };
