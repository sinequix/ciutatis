import {
  combineLag,
  combineSameDay,
  dayNumber,
  evaluateFormula,
  gapLimit,
  indexAtOrBefore,
  MERVAL_SPLICE_SOURCE_ID,
  isRestrictedSeries,
  isUnofficialSeries,
  isoDay,
  pairOf,
  parseFormula,
  refColumn,
  refFrequency as packageRefFrequency,
  refTitle,
  refUnit,
  seriesRefIds,
  seriesRefKey,
  sharedDays,
  transformColumn,
  widgetRange,
  type Column,
  type CompareSpec,
  type DashboardAction,
  type DashboardState,
  type DefinitionGroup,
  type ForecastFailure,
  type ForecastMethod,
  type ForecastScore,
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

/**
 * The lines of a chart with bands. The series itself is drawn in ink, so the
 * bands around it carry the color. Each one reads at 4.5:1 or more on the
 * panel, because the same color writes the label on the right edge.
 */
export const BAND_COLORS = { value: "var(--ink)", mean: "var(--muted)", 1: "var(--success)", 2: "#9a6700", 3: "#a63d2f" } as const;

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
  /** The dates compared now. They follow a pin while it is dragged. */
  compare: CompareSpec | null;
  state: DashboardState;
  dispatch: (actions: DashboardAction | DashboardAction[]) => void;
  /** The card that is pointed at now. It plays a ring and a pulse, and plays them again each time `highlightTick` changes. */
  highlightId?: string | null;
  highlightTick?: number;
  /** The card the chat is being asked about. */
  askingId?: string | null;
  /** Opens the chat on one card. Without it the cards have no AI button. */
  onAskAbout?: (widgetId: string) => void;
  /** A panel somebody published with a link. It is read and not changed, and it only has the numbers it was published with. */
  published?: boolean;
}

// ── Copy ───────────────────────────────────────────────────────────────────

const es = {
  eyebrow: "Series publicadas",
  title: "Argentina - Indicadores Económicos",
  lede: "Armá tu propio panel con series publicadas. Cada número lleva su fuente, unidad y fecha, y los que no son oficiales están marcados. Un hueco sigue siendo un hueco.",
  loading: "Cargando las series…",
  loadFailed: "No se pudieron cargar las series.",
  snapshot: (date: string, series: number, points: string) => `Datos al ${date} · ${series} series · ${points} observaciones`,
  freshness: {
    open: "Fuentes y frescura",
    current: "Al día",
    pending: "Actualización pendiente",
    stale: "Atrasado",
    unknown: "Sin fecha",
    lag: (days: number) => (days === 0 ? "hoy" : days === 1 ? "1 día de atraso" : `${days} días de atraso`),
    lagUnknown: "atraso desconocido",
    vintage: (date: string) => `Corte ${date}`,
    series: (count: number) => (count === 1 ? "1 serie" : `${count} series`),
    lastObserved: "Último dato",
    noDate: "Sin fecha observada",
    unofficial: "No oficial",
    runOk: "última lectura correcta",
    runFailed: "última lectura fallida",
    hint: "Cada fila es una fuente del panel. El atraso se mide contra hoy, no contra el corte del archivo. Las series de datos.gob.ar se agrupan por quien produce el número.",
    sourceLink: "Abrir la fuente",
  },
  views: "Vistas",
  addWidget: "Widget",
  undo: "Deshacer",
  redo: "Rehacer",
  share: "Copiar enlace",
  shared: "Enlace copiado",
  shareFailed: "No se pudo copiar",
  shareTooLong: "Panel demasiado grande para un enlace",
  copyEmbed: "Copiar iframe",
  embedCopied: "Iframe copiado",
  embedCopyFailed: "No se pudo copiar",
  exportMenu: "Descargar",
  exportCsv: "CSV con metadatos",
  exportJson: "JSON estructurado",
  exportSvg: "SVG para informes",
  exportPng: "PNG 2x para informes",
  exportPanel: "Exportar vista",
  exportPanelCsv: "CSV de la vista",
  exportPanelJson: "JSON de la vista",
  exportFailed: "No se pudo exportar",
  sharedNotice: "Estás viendo un panel compartido. Tu borrador sigue como estaba. Lo que cambies acá no lo reemplaza hasta que elijas.",
  sharedKeep: "Quedarme con este",
  sharedBack: "Volver a mi borrador",
  reset: "Restablecer",
  emptyPanel: "El panel está vacío. Agregá un widget, elegí una vista o pedíselo al chat.",
  // Timeline
  timeline: "Línea temporal",
  from: "Desde",
  to: "Hasta",
  max: "Máx",
  ytd: "Año",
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
  unofficialNote: "Dato no oficial: lo releva un sitio privado o lo calcula este panel, y ningún organismo público lo publica.",
  restricted: "Uso privado",
  restrictedNote:
    "Uso privado: viene de Open BYMADATA, con 20 minutos de demora. Los términos generales de BYMA piden su autorización para usar el contenido y no la tenemos, así que solo está en este panel local y no se republica.",
  splicedNote:
    "El Merval empalmado lo calcula este panel, no BYMA: une el S&P Merval (hasta el 16/10/2026) con el MSCI Merval, que son índices distintos. Supone que la base 100.000 del MSCI Merval es el cierre del 16/10/2026, así que la variación del 19/10/2026 sale de ese supuesto.",
  inRange: "en el rango",
  date: "Fecha",
  changePct: "Variación",
  rowsShown: (shown: number, total: number) => `${shown} de ${total} filas. El CSV las trae todas.`,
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
    scatter: "Dispersión",
    correlation: "Correlación",
    regression: "Regresión",
    event: "Antes y después",
    heatmap: "Mapa de calor",
    sankey: "Rutas del dinero",
    auctions: "Licitaciones del Tesoro",
    maturities: "Perfil de vencimientos",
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
    scatter: "Una serie contra otra, período por período.",
    correlation: "Cuánto se mueven juntas dos o más series.",
    regression: "Una serie explicada con otras, período por período.",
    event: "Una serie alrededor de una fecha o un evento.",
    heatmap: "Una serie por año y por mes.",
    sankey: "De dónde viene y adónde va la plata.",
    auctions: "Colocaciones de deuda, tasas y refinanciación.",
    maturities: "Capital e intereses de la deuda que vencen cada año.",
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
  marks: { line: "Líneas", area: "Área", bars: "Barras", stack: "Barras apiladas" } as Record<Mark, string>,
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
    markets: "Mercados y precios",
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
    markets: "Mercados",
    analysis: "Cruces",
    forecasts: "Pronósticos",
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
  formulaLabel: "O escribí una cuenta o una fórmula",
  formulaPlaceholder: "ma([ad.dolar.blue], 30) / [bcra.monetarias.5] - 1",
  formulaAdd: "Agregar cuenta",
  formulaHint:
    "Una fórmula se dibuja tal como la escribís: cada serie entre corchetes, por su id (figura bajo cada serie de la lista) o por un nombre que signifique una sola, y las funciones ma, sum, lag, change, yoy, pct, diff, cumsum, cummax, cummin, index, log, exp, abs, sqrt, min, max, high, low, std, zscore, corr, beta, trend, fit y resid. También acepta una cuenta con nombres: (exportaciones - importaciones) / reservas * 100. Se calcula período por período. En el chat vale la misma notación.",
  formulaFailed: "No pude leer esa cuenta. Cada serie tiene que ser una sola del panel (su id entre corchetes no falla) y los paréntesis y las comas tienen que cerrar. El chat dice qué parte falló.",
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
  usdMillions: "millones de USD",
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
  expand: "Ver en grande",
  collapse: "Cerrar",
  total: "Total",
  periods: { D: "días", M: "meses", Q: "trimestres", S: "semestres", A: "años" } as Record<Frequency, string>,
  seriesMark: "Dibujo de cada serie",
  analysis: {
    r: "Correlación (r)",
    r2: "R²",
    n: "Períodos",
    lag: "Desfase",
    slope: "Pendiente",
    lagNone: "sin desfase",
    lagRead: (periods: number, unit: string, first: string, second: string) =>
      periods > 0 ? `${second} se lee ${periods} ${unit} después que ${first}` : `${second} se lee ${-periods} ${unit} antes que ${first}`,
    readAs: (frequency: string) => `Lectura ${frequency}: cada serie se lleva al calendario de la menos frecuente, con el promedio del período.`,
    noPairs: "No hay suficientes períodos en común en este rango. Hacen falta al menos 6.",
    caveat: "Una correlación dice que dos series se movieron juntas. No dice cuál causa a cuál.",
    lagProfile: "Correlación según el desfase",
    lagAxis: (unit: string) => `Desfase en ${unit}. A la derecha, la primera serie va adelante.`,
    strongest: (lag: number, r: string) => `La más alta está en el desfase ${lag} (r = ${r}).`,
    rolling: (window: number, unit: string) => `Correlación móvil, ventana de ${window} ${unit}`,
    matrix: "Correlación de a pares",
    regression: {
      header: (explained: string, explaining: string, calendar: string, transform: string, n: number, unit: string, r2: string, adjusted: string) =>
        `${explained}, explicada con ${explaining}. Calendario ${calendar}, ${transform}: ${n} ${unit}. R² ${r2}, R² ajustado ${adjusted}.`,
      firstHint: "La primera serie es la que se explica. Las demás la explican.",
      constant: "Constante",
      coefficient: "Coeficiente",
      error: "Error estándar",
      t: "t",
      series: "Serie",
      actualFitted: "Observado y ajustado",
      actual: "Observado",
      fitted: "Ajustado",
      residual: "Residuo",
      residuals: "Residuos: observado menos ajustado",
      none: "No hay ajuste en este rango: hay muy pocos períodos en común, una serie no se mueve, o las series que explican se repiten entre sí.",
      caveat:
        "El ajuste dice que las series se movieron juntas en este rango, no cuál causa a cuál. Con series que suben o bajan en el tiempo, un R² alto es lo esperable. Los errores estándar suponen períodos independientes, y las series económicas mensuales rara vez lo son.",
    },
    trend: {
      field: "Extender la tendencia",
      hint: "Períodos. Vacío: sin tendencia. Es la recta del rango, no un pronóstico.",
      note: (n: number, unit: string) => `Línea punteada: tendencia lineal del rango, extendida ${n} ${unit}. No es un pronóstico.`,
      mixed: "períodos de cada serie",
      read: (slope: string, r2: string) => `pendiente ${slope} por período · R² ${r2}`,
    },
    latest: "Último período",
    fit: "Recta de ajuste",
    lagField: "Desfase (períodos)",
    lagHint: "Positivo: la segunda serie se lee después que la primera.",
    strength: (r: number) => {
      const size = Math.abs(r);
      const word = size >= 0.8 ? "muy alta" : size >= 0.6 ? "alta" : size >= 0.4 ? "moderada" : size >= 0.2 ? "baja" : "casi nula";
      return r < 0 && size >= 0.2 ? `${word}, inversa` : word;
    },
  },
  event: {
    before: "Antes",
    after: "Después",
    meanBefore: (n: number, unit: string) => `Promedio de los ${n} ${unit} anteriores`,
    meanAfter: (n: number, unit: string) => `Promedio de los ${n} ${unit} posteriores`,
    change: "Diferencia",
    caveat: "Muestra el antes y el después. No dice que el evento sea la causa: en la misma fecha pasan otras cosas.",
    base100: "Base 100 en el último período antes del evento.",
    axis: (unit: string) => `${unit} desde el evento`,
    source: "Fuente del evento",
    at: "Período 0",
    medium: "fecha de anuncio o una sola fuente leída",
    pick: "Eventos",
    pickHint: "Elegí hasta 6 eventos o escribí una fecha.",
    customDate: "Otra fecha",
    addDate: "Agregar fecha",
    windowBefore: "Períodos antes",
    windowAfter: "Períodos después",
    none: "Elegí al menos un evento o una fecha.",
    onChart: "Marcar eventos de política en el gráfico",
    inRange: (count: number) => `${count} eventos en el rango`,
    noData: "La serie no tiene datos alrededor de esa fecha.",
    monthlyRead: "Las series diarias se leen como promedio mensual.",
    categories: {
      "fx-controls": "Cepo y controles",
      "fx-regime": "Régimen cambiario",
      debt: "Deuda",
      fiscal: "Fiscal",
      monetary: "Monetaria",
      external: "Externo",
      elections: "Elecciones",
    } as Record<string, string>,
  },
  heat: {
    low: "Menos",
    high: "Más",
    year: "Año",
    needsPeriods: "Hace falta una serie mensual, trimestral o diaria.",
  },
  flow: {
    names: {
      reserves: "Qué movió las reservas",
      "monetary-base": "Qué movió la base monetaria",
      fiscal: "Ingresos y gastos del Estado",
      debt: "Deuda del Tesoro: toma y pago",
      circuit: "Mapa del dinero",
    } as Record<string, string>,
    circuit: {
      pays: "Paga",
      receives: "Recibe",
      before: "Antes",
      after: "Después",
      hops: (count: number) => (count === 1 ? "1 paso" : `${count} pasos`),
      follow: "Seguir una cuenta",
      none: "Ninguna",
      account: "Cuenta central (lo que entra es lo que sale, con su resto)",
      counterparty: "Contraparte",
      stock: "Variación publicada del stock",
      scales: "Cada moneda tiene su escala: no se convierten ni se suman.",
      routeNote: "Resaltar muestra qué cuentas están conectadas, no que el mismo dinero haya pasado por todas.",
      listHint: "Elegí una cuenta para ver su ruta.",
      link: "Vínculo",
      reaches: (before: number, after: number) => `${before} cuentas antes · ${after} después`,
    },
    pick: "Circuito",
    hint: "Tocá un nodo para seguir su ruta. Tocalo de nuevo para soltarla.",
    from: "Desde",
    to: "Hacia",
    amount: "Monto",
    share: "% del total",
    remainder: "Resto",
    missing: "Sin dato en este rango",
    empty: "No hay flujos publicados en este rango.",
    selected: "Ruta de",
    inflow: "Entra",
    outflow: "Sale",
    range: (from: string, to: string) => `Suma del ${from} al ${to}`,
    asList: "En pantallas angostas el grafo se muestra como lista.",
  },
  maturities: {
    loading: "Cargando el perfil de vencimientos…",
    failed: "No se pudo cargar el perfil de vencimientos.",
    view: "Vista",
    views: { service: "Capital e intereses", currency: "Por moneda", instrument: "Por instrumento", table: "Tabla" },
    capital: "Capital",
    interest: "Intereses",
    total: "Total",
    year: "Año",
    rest: "Resto",
    currencies: { pesos: "Pesos", "pesos-cer": "Pesos ajustados por CER", extranjera: "Moneda extranjera" },
    totalCapital: "Capital que vence",
    totalInterest: "Intereses que vencen",
    nextYear: (year: number) => `Vence en ${year}`,
    whole: "todo el perfil",
    both: "capital más intereses",
    chart: "Vencimientos de la deuda por año",
    asOf: (date: string) => `Perfil al ${date}, en millones de USD. Los montos en pesos están pasados a dólares al tipo de cambio de ese día.`,
    firstYear: (year: number, from: string) => `${year} cuenta solo lo que vence desde el ${from}.`,
    lastSpan: (from: number, to: number) => `La última barra junta ${from}–${to}: el libro no abre esos años.`,
    snapshot: "Es una foto a esa fecha: no incluye la deuda que se tome o se refinancie después.",
    sheets: (capital: string, interest: string) => `Cuadros ${capital} (capital) y ${interest} (intereses) del libro trimestral.`,
  },
  auctions: {
    loading: "Cargando las colocaciones…",
    failed: "No se pudieron cargar las colocaciones.",
    coverage: (from: string, to: string, count: number) => `${count} colocaciones liquidadas del ${from} al ${to}`,
    before: (from: string) => `El archivo de colocaciones empieza el ${from}: este rango es anterior. Las vistas Demanda, Tasas de corte y Refinanciación sí lo cubren.`,
    currency: "Moneda",
    pesos: "En pesos",
    dollars: "En dólares",
    channel: "Vía",
    channels: {
      all: "Todas",
      auction: "Licitaciones",
      intra: "Sector público",
      exchange: "Canjes",
      conversion: "Conversiones",
      other: "Otras",
    } as Record<string, string>,
    views: {
      placed: "Colocado",
      demand: "Demanda",
      rates: "Tasas",
      cuts: "Tasas de corte",
      calendar: "Vencimientos",
      rollover: "Refinanciación",
      routes: "De dónde venía",
      table: "Detalle",
    } as Record<string, string>,
    raised: "Efectivo obtenido",
    nominal: "Valor nominal",
    firstIssue: "Instrumentos nuevos",
    reopened: "Reaperturas",
    term: "Plazo promedio",
    days: "días",
    rate: "Tasa implícita estimada",
    rateReal: "Tasa real estimada (sobre CER)",
    rateNote: (share: string) =>
      `TEA estimada con el precio de cada colocación, promedio ponderado por efectivo. Cubre el ${share}% del monto: letras a descuento y capitalizables a tasa fija. No es la tasa de corte: esa está en la vista Tasas de corte.`,
    interest: "Intereses implícitos al vencimiento",
    interestNote: "Lo que se paga al vencer menos lo que se cobró hoy, en los instrumentos con tasa estimada. No pasa por la línea de intereses: se paga como amortización.",
    byFamily: "Por instrumento",
    millions: (currency: string) => `millones de ${currency}`,
    monthly: "Colocado por mes",
    ratesTitle: "Tasa implícita de cada colocación (TEA estimada)",
    ratesEmpty: "Ninguna colocación de este filtro tiene tasa estimable.",
    rolloverTitle: "Tesoro: deuda tomada frente a vencimientos pagados",
    rolloverNote:
      "Fuentes y aplicaciones financieras del Tesoro (base caja, mensual). Refinanciación = deuda tomada ÷ amortización pagada. Arriba de 100% el Tesoro tomó más de lo que vencía (deuda nueva); abajo, canceló en neto. Suma la deuda en moneda local y en moneda extranjera, expresada en pesos, y no cambia con el filtro de moneda ni de vía. Hacienda no publica este cociente por licitación.",
    rolloverRatio: "Refinanciación",
    borrowed: "Deuda tomada",
    repaid: "Amortización pagada",
    net: "Deuda nueva neta",
    interestPaid: "Intereses netos pagados (Tesoro)",
    routesTitle: "Conversiones: qué instrumento salió y cuál entró",
    routesNote:
      "Una conversión cambia un título por otro sin efectivo: es refinanciación pura. El ancho es el valor nominal retirado, en la unidad de cada instrumento, así que compara tamaños y no es una suma de plata.",
    routesEmpty: "No hay conversiones en este rango.",
    settled: "Liquidación",
    instrument: "Instrumento",
    matures: "Vence",
    price: "Precio c/1000",
    kind: "Tipo",
    isNew: "Nuevo",
    isReopening: "Reapertura",
    replaces: "Reemplaza a",
    notPublished: "Lo que estos archivos no publican",
    notPublishedList: [
      "La fecha de la licitación, el monto ofertado y la tasa de corte. Las vistas Demanda y Tasas de corte los toman de los comunicados de resultado de cada licitación, desde enero de 2017. Hasta marzo de 2020 los comunicados son texto corrido y no siempre dan el monto ofertado o la tasa de cada título: ese título falta en la vista que no puede dibujar.",
      "Qué vencimientos cubría cada licitación, y por lo tanto el rollover por licitación.",
      "Los años anteriores a 2021 tienen otro formato y no están cargados.",
    ],
    results: {
      loading: "Cargando los resultados de las licitaciones…",
      failed: "No se pudieron cargar los resultados de las licitaciones.",
      empty: "No hay licitaciones con comunicado de resultado en este rango y esta moneda.",
      auctions: "Licitaciones",
      offered: "Ofertado",
      awarded: "Adjudicado",
      cover: "Cobertura",
      coverHint: "ofertado ÷ adjudicado",
      fresh: "Instrumentos nuevos",
      freshHint: "del adjudicado",
      faceValue: (currency: string) => `millones de ${currency}, valor nominal`,
      demandTitle: "Ofertado y adjudicado por mes",
      coverTitle: "Cobertura de cada licitación",
      coverNote:
        "Cobertura = valor nominal ofertado ÷ adjudicado, sumando los instrumentos de cada licitación. Arriba de 1 el Tesoro rechazó ofertas; cerca de 1 tomó casi todo lo que le ofrecieron.",
      cutsTitle: "Tasa de corte de cada instrumento, como tasa efectiva anual",
      curveTitle: "Curva de una licitación: tasa de corte según el plazo",
      curvePick: "Licitación del",
      curveEmpty: "Esa licitación tiene menos de dos instrumentos con tasa y vencimiento.",
      kinds: {
        fixed: "Tasa fija",
        cer: "CER (tasa real)",
        linked: "Dólar linked (sobre el oficial)",
        dual: "Dual",
        floating: "Tasa variable",
        usd: "En dólares",
      } as Record<string, string>,
      basisNote:
        "TIREA como la publica el comunicado. Si publica TEM, TNA o rendimiento semestral, se pasa a tasa efectiva anual; la TNA, con los días al vencimiento. En CER es una tasa sobre la inflación y en dólar linked sobre el dólar oficial: no son comparables con la tasa fija. Un bono dual paga la mejor de dos referencias (dólar y tasa fija hasta 2023; CER y TAMAR desde 2025), así que su tasa tampoco.",
      coverage: (from: string, to: string, count: number) => `${count} licitaciones con comunicado de resultado, del ${from} al ${to}`,
      source: "Fuente: Secretaría de Finanzas, comunicado de resultado de cada licitación (argentina.gob.ar, CC BY 4.0). Montos en millones.",
      linkedCash: "Dólar linked y dual se suscriben en pesos: su efectivo no se suma en dólares.",
      gap: "Hasta marzo de 2020 los comunicados son texto corrido, sin tabla, y se leen frase por frase. Cuando dan una sola oferta para varios títulos, ninguno entra en la demanda; cuando no dan tasa (casi todas las letras en dólares de 2017), el título no entra en las tasas. Faltan del todo las letras de enero y febrero de 2017 (el comunicado da solo el total de todas), una LECER de noviembre de 2018 y un bono BADLAR de febrero de 2020, contados con otra forma de frase. Los de abril a julio de 2020 dan solo lo adjudicado, así que entran en las tasas y no en la demanda. Las conversiones y canjes, que se pagan con otros títulos y no con efectivo, no se cuentan.",
      days: "días",
      term: "Plazo",
      instruments: "Instrumentos",
      pinHint: "Tocá un punto para fijarlo, abrir su comunicado y ver la curva de esa licitación.",
      open: "Abrir el comunicado",
      adjustment: "Tipo de ajuste",
      adjustments: {
        all: "Todos",
        fixed: "LECAP / tasa fija",
        cer: "BONCER / CER",
        linked: "Dólar linked",
        dual: "Dual",
        floating: "TAMAR / Badlar",
        other: "Otros",
      } as Record<string, string>,
      currencyAll: "Todas",
      clearFilters: "Limpiar filtros",
      filters: "Filtros de licitaciones",
      awardedAmount: "Monto adjudicado",
      effectiveRate: "Tasa efectiva",
      rolloverRatio: "Rollover",
      rolloverHint: "adjudicado ÷ lo que vence en el rango",
      rateHint: "TEA de corte, ponderada por adjudicado",
      mixedCurrency: "Pesos y dólares no se suman: el resumen de cada moneda va por separado.",
      calendarTitle: "Calendario de vencimientos por mes",
      calendarNote:
        "Cada instrumento licitado cuenta una vez, en el mes de su vencimiento. El monto es el valor nominal en circulación publicado; si falta y hubo una sola adjudicación, se usa ese monto. Si faltan las dos cifras, el instrumento entra en el recuento y no en la suma.",
      calendarEmpty: "Ningún instrumento de este filtro tiene fecha de vencimiento.",
      month: "Mes",
      adjustmentCol: "Ajuste",
      amountDue: "Vence",
      instrumentsDue: "Instrumentos",
      missingAmount: "Sin monto publicado",
      missingMaturity: (count: number) =>
        count === 1 ? "1 instrumento sin fecha de vencimiento no entra en el calendario." : `${count} instrumentos sin fecha de vencimiento no entran en el calendario.`,
      missingAwarded: (count: number) =>
        count === 1 ? "1 fila sin monto adjudicado no entra en la suma." : `${count} filas sin monto adjudicado no entran en la suma.`,
      missingRate: (count: number) =>
        count === 1 ? "1 fila sin tasa de corte no entra en el promedio." : `${count} filas sin tasa de corte no entran en el promedio.`,
      noRollover: "El rollover queda vacío cuando falta el monto adjudicado o el stock que vence.",
      chartsNeedCurrency: "Los gráficos de demanda y de tasas de corte piden una sola moneda. El calendario puede mostrar las dos.",
      sourceCalendar: "Fuente: Secretaría de Finanzas / Ministerio de Economía, comunicados de resultado de cada licitación (argentina.gob.ar, CC BY 4.0). Montos en millones, valor nominal.",
    },
    source: "Fuente: Secretaría de Finanzas, Colocaciones de deuda (CC BY 4.0). Montos en millones, en la moneda de origen.",
    dlk: "Los dólar linked se cuentan en dólares aunque se pagan en pesos al tipo de cambio oficial.",
    more: (shown: number, total: number) => `${shown} de ${total} filas. Las más recientes primero.`,
    estimated: "estimada",
  },
  // A chart's own range, its bands and its layers
  chart: {
    range: "Rango",
    panelRange: "Panel",
    panelRangeHint: "Usar el rango de la línea temporal",
    ownRange: "Rango propio",
    ownRangeHint: (from: string, to: string) => `Este gráfico va del ${from} al ${to}, no sigue el rango del panel.`,
    periods: { "1m": "1 mes", "3m": "3 meses", "6m": "6 meses", "12m": "12 meses" },
    dates: "Fechas",
    keys: "Las flechas recorren los valores.",
    legendHint: "Clic: mostrar u ocultar. Doble clic: dejarla sola.",
    legend: "Series del gráfico",
    layers: "Capas",
    layerRule: "Línea horizontal",
    layerNote: "Nota",
    layerUnits: (label: string) => `${label}: no se dibuja, porque sus dos bordes tienen unidades distintas.`,
  },
  bands: {
    shortcut: "Ratio con bandas",
    shortcutHint: "Elegí dos series: cuánto se aleja una de la otra, con su media y sus ±σ.",
    first: "Serie A",
    second: "Serie B",
    pickBoth: "Elegí las dos series para ver el gráfico.",
    samePair: "Las dos series son la misma. Elegí otra para A o para B.",
    list: "Elegir de la lista de series",
    history: { D: "Histórico diario", M: "Histórico mensual", Q: "Histórico trimestral", S: "Histórico semestral", A: "Histórico anual" } as Record<Frequency, string>,
    label: "Bandas",
    modes: { static: "Estáticas", rolling: "Móviles" },
    modeHints: { static: "Una media y una σ para todo el rango", rolling: "La media y la σ de las observaciones anteriores a cada punto" },
    measure: "Medida",
    forms: { spread: "Diferencia %", ratio: "Ratio" },
    formHints: { spread: "Cuánto está A por encima de B: (A ÷ B − 1) × 100", ratio: "A ÷ B" },
    spreadUnit: "diferencia % (A ÷ B − 1)",
    show: "Dibujar la media y las bandas de la primera serie",
    window: "Ventana (observaciones previas)",
    levels: "Niveles",
    mean: "Media",
    ongoing: "En curso",
    ongoingHint: "El dato es del día en que se tomaron las series: puede cambiar al cierre.",
    count: (n: number, paired: boolean) => (paired ? (n === 1 ? "1 cierre coincidente" : `${n} cierres coincidentes`) : n === 1 ? "1 observación" : `${n} observaciones`),
    rollingNote: (window: number, paired: boolean) => `Bandas de ${paired ? `los ${window} cierres coincidentes previos` : `las ${window} observaciones previas`}.`,
    staticNote: (paired: boolean) => `Bandas sobre ${paired ? "todos los cierres coincidentes" : "todas las observaciones"} del rango.`,
    distance: (size: string, above: boolean) => `${size}σ ${above ? "sobre" : "bajo"} la media`,
    short: (window: number, paired: boolean) =>
      `El último dato no tiene banda: hacen falta ${window} ${paired ? "cierres coincidentes previos" : "observaciones previas"}. Probá una ventana más corta.`,
    explainRolling: (window: number) =>
      `La media y la desviación estándar (σ) se calculan con las ${window} observaciones anteriores a cada punto, sin contar ese punto. Por eso las bandas se mueven.`,
    explainStatic: "La media y la desviación estándar (σ) se calculan una sola vez, con todas las observaciones del rango.",
    explainPaired: "Solo entran los días en que las dos series tienen cierre. Un cierre faltante no se completa con el anterior.",
    explainCaveat: "σ mide cuánto se dispersó la serie. Estar fuera de una banda no es una señal de compra ni de venta.",
  },
  forecast: {
    mark: "Pronóstico",
    label: "Pronóstico calculado por Ciutatis. No es un dato publicado.",
    add: "Agregar pronóstico",
    remove: "Quitar pronóstico",
    show: "Dibujar un pronóstico de la primera serie",
    horizon: {
      D: "Horizonte (días con dato)",
      M: "Horizonte (meses)",
      Q: "Horizonte (trimestres)",
      S: "Horizonte (semestres)",
      A: "Horizonte (años)",
    } as Record<Frequency, string>,
    method: "Método",
    methods: {
      auto: "automático",
      naive: "último valor",
      drift: "cambio promedio",
      snaive: "misma época, temporada anterior",
      holt: "tendencia suavizada (Holt)",
      "holt-damped": "tendencia que se frena (Holt amortiguado)",
      "holt-winters": "tendencia y estacionalidad (Holt-Winters)",
      ar: "autorregresivo (AR)",
    } as Record<ForecastMethod, string>,
    level: "Banda",
    interval: (level: number) => `Banda ${level}%`,
    band: (level: number) => `La banda busca contener el valor real ${level} de cada 100 veces.`,
    usedBest: (method: string, n: string, from: string, to: string) => `Método: ${method}, el de menor error en las pruebas. Usa ${n} datos, de ${from} a ${to}.`,
    used: (method: string, n: string, from: string, to: string) => `Método: ${method}. Usa ${n} datos, de ${from} a ${to}.`,
    usedAsked: (method: string, n: string, from: string, to: string) => `Método: ${method}, elegido por vos. Usa ${n} datos, de ${from} a ${to}.`,
    base: { naive: "repetir el último valor", snaive: "repetir el valor de la temporada anterior" } as Record<ForecastScore["baseline"], string>,
    beats: (origins: number, gain: string, base: string, coverage: string) =>
      `Lo probamos desde ${origins} fechas pasadas: tuvo ${gain}% menos error que ${base}. La banda contuvo el ${coverage}% de los valores reales.`,
    noneBeats: (origins: number, base: string, coverage: string) =>
      `Lo probamos desde ${origins} fechas pasadas y ningún método superó con claridad a ${base}. Por eso el pronóstico hace justamente eso. La banda contuvo el ${coverage}% de los valores reales.`,
    yardstick: (origins: number, base: string, coverage: string) =>
      `Este método es la vara con la que medimos a los demás: ${base}. Lo probamos desde ${origins} fechas pasadas y la banda contuvo el ${coverage}% de los valores reales.`,
    askedLoses: (origins: number, base: string, coverage: string) =>
      `Lo probamos desde ${origins} fechas pasadas y no superó con claridad a ${base}. La banda contuvo el ${coverage}% de los valores reales.`,
    untested: "La historia alcanza para calcularlo, no para probarlo: no sabemos cuánto habría errado.",
    capped: (horizon: number) => `Llega hasta ${horizon === 1 ? "1 período" : `${horizon} períodos`}: la historia no permite más.`,
    wide: "La banda es más ancha que todo lo que se movió la serie en esa historia. El pronóstico dice poco.",
    shift: "La serie dio un salto en los últimos datos. Lo anterior puede no describir lo que sigue.",
    failures: {
      "short-history": "No hay historia suficiente para un pronóstico.",
      constant: "La serie no se movió en toda su historia: no hay nada que pronosticar.",
      "non-finite": "La serie tiene valores que no se pueden leer como números.",
      "no-season": "Este método necesita una estacionalidad, y esta serie no tiene una que se pueda leer.",
    } as Record<ForecastFailure["reason"], string>,
    negative: "La banda baja de cero y esta serie nunca fue negativa: esa parte sale de la cuenta, no de algo que haya pasado.",
    yearly: (coverage: string) => `La banda falló seguido en las pruebas. Como variación interanual, contuvo el ${coverage}% de los valores reales.`,
    yearlyShow: "Ver la variación interanual",
    outside: (day: string) => `El pronóstico sale del último dato (${day}), y este gráfico termina antes.`,
    outsideShow: "Mostrar hasta el último dato",
    zoom: "Acercar al pronóstico",
    zoomHint: "El gráfico toma fechas propias, más cortas, para que el pronóstico se pueda leer.",
    past: (day: string) => `El último dato es de ${day}: todo el pronóstico cae en fechas que ya pasaron.`,
    noLine: "La primera serie no tiene datos en estas fechas: no hay una línea de la que salga el pronóstico.",
    stacked: "Un gráfico apilado no lleva pronóstico: no hay una línea de la que salga.",
    noTrend: "La recta de tendencia de esta serie no se dibuja mientras hay un pronóstico.",
    explain: "Sale solo de los valores pasados de esta serie, de toda su historia y no solo del rango que se ve. No sabe de elecciones, de medidas económicas ni de otras series.",
    explainBand: "La línea punteada es el valor central. La zona rayada es la banda: donde debería caer el valor real la mayoría de las veces, si el futuro se parece al pasado.",
    explainTest: "Para probarlo, lo repetimos desde fechas pasadas, sin mirar lo que vino después, y comparamos con lo que pasó.",
    explainDates: "En una serie diaria las fechas futuras son aproximadas: cada paso es un día con dato, no un día de calendario.",
    explainData: "No entra en la tabla ni en la descarga.",
  },
  info: {
    open: "Qué muestra",
    ask: "Preguntarle a la IA",
    askShort: "IA",
    series: "Series",
    unit: "Unidad",
    frequency: "Frecuencia",
    publisher: "Publica",
    formula: "Fórmula",
    methodology: "Metodología",
    coverage: "Cobertura",
    dataset: "Ver la fuente",
    calculation: "Cálculo",
    official: "Dato oficial: lo publica un organismo público.",
    linesHint: "Los textos en inglés son los de la ficha de cada serie.",
  },
  // Chat
  chatTitle: "Guía del panel",
  chatSubtitle: "Pedile cambios. Vocabulario fijo, sin modelo de lenguaje.",
  chatSubtitleModel: "Pedile cambios con tus palabras. Un modelo de decisión elige; los números salen de las series.",
  chatSent: "Tu mensaje se envía al servidor del panel. Un modelo de decisión (Clef 2, de Cloudflare) lee el pedido. Cuando la lectura por vocabulario no alcanza, un segundo modelo (Llama 3.3 70B) escribe una fórmula; el guía la revisa, la calcula con las series publicadas y Clef 2 elige entre las dos lecturas. Ningún modelo ve los datos ni pone los números. Del panel no se envía nada.",
  chatThinking: "Leyendo el pedido…",
  chatReadModel: "Leído con el modelo de decisión.",
  chatReadWritten: "Fórmula escrita por Llama 3.3 y elegida por Clef 2; los números salen de las series:",
  chatReadPlain: "Leído con el vocabulario fijo.",
  chatReadWords: "El modelo no respondió: leído con el vocabulario fijo.",
  chatPlaceholder: "Ej.: compará diciembre 2023 con hoy",
  chatSend: "Enviar",
  chatOpen: "Abrir la guía",
  chatHide: "Ocultar la guía",
  chatWelcome:
    "Puedo mover la línea temporal, comparar hasta cuatro fechas, armar y combinar widgets, cruzar dos series, mostrar una serie antes y después de una medida, abrir las licitaciones del Tesoro, mostrar la deuda y por qué cambió, dibujar las rutas del dinero y decirte el valor de una serie con su fuente. Cualquier serie del catálogo se puede pedir por las palabras de su título. Probá con uno de estos pedidos.",
  chatApplied: "Cambios en el panel",
  chatUndo: "Deshacer",
  chatUndone: "Deshecho",
  chatError: "No pude leer ese mensaje.",
  // The label of `setComparePoints` is in `compare-copy.ts`, with the rest of the comparison.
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
  } as Record<Exclude<DashboardAction["type"], "setComparePoints">, (action: DashboardAction) => string>,
};

export type Copy = typeof es;

const en: Copy = {
  eyebrow: "Published series",
  title: "Argentina - Economic Indicators",
  lede: "Build your own panel from published series. Each number carries its source, unit and date, and the unofficial ones are marked. A gap stays a gap.",
  loading: "Loading the series…",
  loadFailed: "The series did not load.",
  snapshot: (date, series, points) => `Data as of ${date} · ${series} series · ${points} observations`,
  freshness: {
    open: "Sources & freshness",
    current: "Up to date",
    pending: "Update pending",
    stale: "Stale",
    unknown: "No date",
    lag: (days) => (days === 0 ? "today" : days === 1 ? "1 day behind" : `${days} days behind`),
    lagUnknown: "lag unknown",
    vintage: (date) => `Cutoff ${date}`,
    series: (count) => (count === 1 ? "1 series" : `${count} series`),
    lastObserved: "Last observation",
    noDate: "No observed date",
    unofficial: "Unofficial",
    runOk: "last read succeeded",
    runFailed: "last read failed",
    hint: "Each row is a source in the panel. Lag is measured against today, not against the file cutoff. datos.gob.ar series are grouped by the body that produces the number.",
    sourceLink: "Open the source",
  },
  views: "Views",
  addWidget: "Widget",
  undo: "Undo",
  redo: "Redo",
  share: "Copy link",
  shared: "Link copied",
  shareFailed: "Could not copy",
  shareTooLong: "Panel too large for a link",
  copyEmbed: "Copy embed",
  embedCopied: "Embed copied",
  embedCopyFailed: "Could not copy",
  exportMenu: "Download",
  exportCsv: "CSV with metadata",
  exportJson: "Structured JSON",
  exportSvg: "SVG for reports",
  exportPng: "PNG 2x for reports",
  exportPanel: "Export view",
  exportPanelCsv: "CSV of the view",
  exportPanelJson: "JSON of the view",
  exportFailed: "Could not export",
  sharedNotice: "You are viewing a shared panel. Your draft is unchanged. Edits here do not replace it until you choose.",
  sharedKeep: "Keep this one",
  sharedBack: "Back to my draft",
  reset: "Reset",
  emptyPanel: "The panel is empty. Add a widget, pick a view or ask the guide.",
  timeline: "Timeline",
  from: "From",
  to: "To",
  max: "Max",
  ytd: "YTD",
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
  unofficialNote: "Unofficial figure: a private site relays it or this panel calculates it, and no public body publishes it.",
  restricted: "Private use",
  restrictedNote:
    "Private use: it comes from Open BYMADATA, 20 minutes delayed. BYMA's general terms ask for its leave to use the content and we do not hold it, so it is only in this local panel and is not republished.",
  splicedNote:
    "This panel calculates the joined Merval, not BYMA: it joins the S&P Merval (to 16 Oct 2026) with the MSCI Merval, which are different indices. It takes the MSCI Merval's base of 100,000 as the close of 16 Oct 2026, so the change on 19 Oct 2026 comes from that assumption.",
  inRange: "in the range",
  date: "Date",
  changePct: "Change",
  rowsShown: (shown, total) => `${shown} of ${total} rows. The CSV has all of them.`,
  kinds: {
    chart: "Chart",
    stat: "Stat",
    table: "Table",
    bridge: "Reserves bridge",
    flows: "Purchases against the stock",
    definitions: "Definitions",
    simulation: "Simulation",
    sources: "Sources",
    scatter: "Scatter",
    correlation: "Correlation",
    regression: "Regression",
    event: "Before and after",
    heatmap: "Heatmap",
    sankey: "Money routes",
    auctions: "Treasury auctions",
    maturities: "Maturity schedule",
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
    scatter: "One series against another, period by period.",
    correlation: "How closely two or more series move together.",
    regression: "One series explained with others, period by period.",
    event: "A series around a date or an event.",
    heatmap: "A series by year and by month.",
    sankey: "Where the money comes from and where it goes.",
    auctions: "Debt placements, rates and refinancing.",
    maturities: "Capital and interest of the debt falling due each year.",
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
  marks: { line: "Lines", area: "Area", bars: "Bars", stack: "Stacked bars" },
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
    markets: "Markets and prices",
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
    markets: "Markets",
    analysis: "Crosses",
    forecasts: "Forecasts",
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
  formulaLabel: "Or type an account or a formula",
  formulaPlaceholder: "ma([ad.dolar.blue], 30) / [bcra.monetarias.5] - 1",
  formulaAdd: "Add account",
  formulaHint:
    "A formula is drawn as you write it: each series in brackets, by its id (shown under each series in the list) or by a name that means one series, and the functions ma, sum, lag, change, yoy, pct, diff, cumsum, cummax, cummin, index, log, exp, abs, sqrt, min, max, high, low, std, zscore, corr, beta, trend, fit and resid. An account with names works too: (exports - imports) / reserves * 100. It is computed period by period. The chat takes the same notation.",
  formulaFailed: "That account could not be read. Each series has to be one series of the panel (its id in brackets never fails) and parentheses and commas have to close. The chat says which part failed.",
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
  usdMillions: "USD millions",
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
  expand: "Enlarge",
  collapse: "Close",
  total: "Total",
  periods: { D: "days", M: "months", Q: "quarters", S: "half-years", A: "years" },
  seriesMark: "Mark of each series",
  analysis: {
    r: "Correlation (r)",
    r2: "R²",
    n: "Periods",
    lag: "Lag",
    slope: "Slope",
    lagNone: "no lag",
    lagRead: (periods, unit, first, second) =>
      periods > 0 ? `${second} is read ${periods} ${unit} after ${first}` : `${second} is read ${-periods} ${unit} before ${first}`,
    readAs: (frequency) => `Read ${frequency}: each series goes on the calendar of the least frequent one, as the mean of the period.`,
    noPairs: "Not enough periods in common in this range. At least 6 are needed.",
    caveat: "A correlation says two series moved together. It does not say which one causes the other.",
    lagProfile: "Correlation by lag",
    lagAxis: (unit) => `Lag in ${unit}. To the right, the first series leads.`,
    strongest: (lag, r) => `The highest is at lag ${lag} (r = ${r}).`,
    rolling: (window, unit) => `Rolling correlation, ${window}-${unit} window`,
    matrix: "Pairwise correlation",
    regression: {
      header: (explained, explaining, calendar, transform, n, unit, r2, adjusted) =>
        `${explained}, explained with ${explaining}. ${calendar} calendar, ${transform}: ${n} ${unit}. R² ${r2}, adjusted R² ${adjusted}.`,
      firstHint: "The first series is the one explained. The others explain it.",
      constant: "Constant",
      coefficient: "Coefficient",
      error: "Std. error",
      t: "t",
      series: "Series",
      actualFitted: "Actual and fitted",
      actual: "Actual",
      fitted: "Fitted",
      residual: "Residual",
      residuals: "Residuals: actual minus fitted",
      none: "No fit in this range: there are too few periods in common, a series does not move, or the explaining series repeat each other.",
      caveat:
        "The fit says the series moved together over this range, not which one causes which. With series that trend over time, a high R² is expected. The standard errors assume independent periods, and monthly economic series rarely are.",
    },
    trend: {
      field: "Extend the trend",
      hint: "Periods. Empty: no trend. It is the line of the range, not a forecast.",
      note: (n, unit) => `Dashed line: linear trend of the range, extended ${n} ${unit}. It is not a forecast.`,
      mixed: "periods of each series",
      read: (slope, r2) => `slope ${slope} per period · R² ${r2}`,
    },
    latest: "Latest period",
    fit: "Fitted line",
    lagField: "Lag (periods)",
    lagHint: "Positive: the second series is read after the first.",
    strength: (r) => {
      const size = Math.abs(r);
      const word = size >= 0.8 ? "very high" : size >= 0.6 ? "high" : size >= 0.4 ? "moderate" : size >= 0.2 ? "low" : "near zero";
      return r < 0 && size >= 0.2 ? `${word}, inverse` : word;
    },
  },
  event: {
    before: "Before",
    after: "After",
    meanBefore: (n, unit) => `Mean of the ${n} ${unit} before`,
    meanAfter: (n, unit) => `Mean of the ${n} ${unit} after`,
    change: "Difference",
    caveat: "It shows before and after. It does not say the event is the cause: other things happen on the same date.",
    base100: "Base 100 at the last period before the event.",
    axis: (unit) => `${unit} from the event`,
    source: "Event source",
    at: "Period 0",
    medium: "announcement date, or only one source read",
    pick: "Events",
    pickHint: "Pick up to 6 events or type a date.",
    customDate: "Another date",
    addDate: "Add date",
    windowBefore: "Periods before",
    windowAfter: "Periods after",
    none: "Pick at least one event or date.",
    onChart: "Mark policy events on the chart",
    inRange: (count) => `${count} events in the range`,
    noData: "The series has no data around that date.",
    monthlyRead: "Daily series are read as monthly means.",
    categories: {
      "fx-controls": "FX controls",
      "fx-regime": "FX regime",
      debt: "Debt",
      fiscal: "Fiscal",
      monetary: "Monetary",
      external: "External",
      elections: "Elections",
    },
  },
  heat: {
    low: "Less",
    high: "More",
    year: "Year",
    needsPeriods: "A monthly, quarterly or daily series is needed.",
  },
  flow: {
    names: {
      reserves: "What moved the reserves",
      "monetary-base": "What moved the monetary base",
      fiscal: "Government revenue and spending",
      debt: "Treasury debt: raised and repaid",
      circuit: "Money map",
    },
    circuit: {
      pays: "Pays",
      receives: "Receives",
      before: "Before",
      after: "After",
      hops: (count) => (count === 1 ? "1 step" : `${count} steps`),
      follow: "Follow an account",
      none: "None",
      account: "Central account (what comes in is what goes out, with its remainder)",
      counterparty: "Counterparty",
      stock: "Published change in the stock",
      scales: "Each currency has its own scale: they are neither converted nor added.",
      routeNote: "Highlighting shows which accounts are connected, not that the same money went through all of them.",
      listHint: "Pick an account to see its route.",
      link: "Link",
      reaches: (before, after) => `${before} accounts before · ${after} after`,
    },
    pick: "Circuit",
    hint: "Tap a node to follow its route. Tap it again to release it.",
    from: "From",
    to: "To",
    amount: "Amount",
    share: "% of total",
    remainder: "Remainder",
    missing: "No data in this range",
    empty: "No published flows in this range.",
    selected: "Route of",
    inflow: "In",
    outflow: "Out",
    range: (from, to) => `Sum from ${from} to ${to}`,
    asList: "On a narrow screen the graph is shown as a list.",
  },
  maturities: {
    loading: "Loading the maturity schedule…",
    failed: "The maturity schedule did not load.",
    view: "View",
    views: { service: "Capital and interest", currency: "By currency", instrument: "By instrument", table: "Table" },
    capital: "Capital",
    interest: "Interest",
    total: "Total",
    year: "Year",
    rest: "Other",
    currencies: { pesos: "Pesos", "pesos-cer": "CER-adjusted pesos", extranjera: "Foreign currency" },
    totalCapital: "Capital falling due",
    totalInterest: "Interest falling due",
    nextYear: (year) => `Due in ${year}`,
    whole: "the whole schedule",
    both: "capital plus interest",
    chart: "Debt maturities by year",
    asOf: (date) => `Schedule as of ${date}, in USD millions. Peso amounts are converted to dollars at that day's exchange rate.`,
    firstYear: (year, from) => `${year} counts only what falls due from ${from}.`,
    lastSpan: (from, to) => `The last bar groups ${from}–${to}: the workbook does not break those years out.`,
    snapshot: "It is a picture as of that date: debt taken on or refinanced later is not in it.",
    sheets: (capital, interest) => `Tables ${capital} (capital) and ${interest} (interest) of the quarterly workbook.`,
  },
  auctions: {
    loading: "Loading the placements…",
    failed: "The placements did not load.",
    coverage: (from, to, count) => `${count} placements settled from ${from} to ${to}`,
    before: (from) => `The placements file starts on ${from}: this range is earlier. The Demand, Cut rates and Rollover views do cover it.`,
    currency: "Currency",
    pesos: "In pesos",
    dollars: "In dollars",
    channel: "Channel",
    channels: {
      all: "All",
      auction: "Auctions",
      intra: "Public sector",
      exchange: "Exchanges",
      conversion: "Conversions",
      other: "Other",
    },
    views: {
      placed: "Placed",
      demand: "Demand",
      rates: "Rates",
      cuts: "Cut rates",
      calendar: "Maturities",
      rollover: "Refinancing",
      routes: "Where it came from",
      table: "Detail",
    },
    raised: "Cash raised",
    nominal: "Face value",
    firstIssue: "New instruments",
    reopened: "Reopenings",
    term: "Average term",
    days: "days",
    rate: "Estimated implied rate",
    rateReal: "Estimated real rate (over CER)",
    rateNote: (share) =>
      `Annual effective rate estimated from each placement's price, weighted by cash. It covers ${share}% of the amount: discount bills and fixed-rate capitalising ones. It is not the cut rate: that one is in the Cut rates view.`,
    interest: "Implied interest at maturity",
    interestNote: "What is paid at maturity minus what was raised today, for instruments with an estimated rate. It does not go through the interest line: it is paid as amortisation.",
    byFamily: "By instrument",
    millions: (currency) => `millions of ${currency}`,
    monthly: "Placed by month",
    ratesTitle: "Implied rate of each placement (estimated annual effective rate)",
    ratesEmpty: "No placement in this filter has a rate that can be estimated.",
    rolloverTitle: "Treasury: debt raised against maturities repaid",
    rolloverNote:
      "Treasury financing sources and uses (cash basis, monthly). Refinancing = debt raised ÷ amortisation repaid. Above 100% the Treasury raised more than fell due (new debt); below, it repaid on net. It adds debt in local and in foreign currency, stated in pesos, and does not change with the currency or channel filter. The Treasury does not publish this ratio per auction.",
    rolloverRatio: "Refinancing",
    borrowed: "Debt raised",
    repaid: "Amortisation repaid",
    net: "Net new debt",
    interestPaid: "Net interest paid (Treasury)",
    routesTitle: "Conversions: which instrument left and which came in",
    routesNote:
      "A conversion swaps one security for another without cash: it is pure refinancing. The width is the face value taken out, in each instrument's own unit, so it compares sizes and is not a sum of money.",
    routesEmpty: "No conversions in this range.",
    settled: "Settled",
    instrument: "Instrument",
    matures: "Matures",
    price: "Price per 1000",
    kind: "Kind",
    isNew: "New",
    isReopening: "Reopening",
    replaces: "Replaces",
    notPublished: "What these files do not publish",
    notPublishedList: [
      "The auction date, the amount bid and the cut rate. The Demand and Cut rates views take them from each auction's result communiqué, from January 2017. Up to March 2020 the communiqués are running text and do not always give each security's bids or rate: that security is missing from the view that cannot draw it.",
      "Which maturities each auction covered, and so the rollover per auction.",
      "Years before 2021 use another layout and are not loaded.",
    ],
    results: {
      loading: "Loading the auction results…",
      failed: "The auction results did not load.",
      empty: "No auction with a result communiqué in this range and currency.",
      auctions: "Auctions",
      offered: "Bid",
      awarded: "Awarded",
      cover: "Cover",
      coverHint: "bid ÷ awarded",
      fresh: "New instruments",
      freshHint: "of the awarded",
      faceValue: (currency: string) => `millions of ${currency}, face value`,
      demandTitle: "Bid and awarded by month",
      coverTitle: "Cover of each auction",
      coverNote:
        "Cover = face value bid ÷ awarded, adding the instruments of each auction. Above 1 the Treasury turned bids away; near 1 it took almost all it was offered.",
      cutsTitle: "Cut rate of each instrument, as an annual effective rate",
      curveTitle: "Curve of one auction: cut rate by term",
      curvePick: "Auction of",
      curveEmpty: "That auction has fewer than two instruments with a rate and a maturity.",
      kinds: {
        fixed: "Fixed rate",
        cer: "CER (real rate)",
        linked: "Dollar linked (over the official rate)",
        dual: "Dual",
        floating: "Floating rate",
        usd: "In dollars",
      },
      basisNote:
        "TIREA as the communiqué prints it. Where it prints a monthly (TEM), nominal (TNA) or semiannual rate, it is turned into an annual effective rate; the TNA with the days to maturity. For CER it is a rate over inflation and for dollar linked over the official dollar: they do not compare with the fixed rate. A dual bond pays the better of two references (the dollar and a fixed rate up to 2023; CER and TAMAR from 2025), so neither does its rate.",
      coverage: (from: string, to: string, count: number) => `${count} auctions with a result communiqué, from ${from} to ${to}`,
      source: "Source: Secretaría de Finanzas, result communiqué of each auction (argentina.gob.ar, CC BY 4.0). Amounts in millions.",
      linkedCash: "Dollar linked and dual bonds are paid in pesos: their cash is not added in dollars.",
      gap: "Up to March 2020 the communiqués are running text with no table, read sentence by sentence. Where one bid total covers several securities, none of them counts in the demand; where no rate is given (most 2017 dollar letters), the security is not in the rates. Missing altogether: the letters of January and February 2017 (the communiqué gives only their combined total), a LECER of November 2018 and a BADLAR bond of February 2020, told in another form of sentence. Those of April to July 2020 give only the amount awarded, so they count in the rates but not in the demand. Conversions and swaps, paid with other securities rather than cash, are not counted.",
      days: "days",
      term: "Term",
      instruments: "Instruments",
      pinHint: "Press a dot to keep it, open its communiqué and see the curve of that auction.",
      open: "Open the communiqué",
      adjustment: "Adjustment",
      adjustments: {
        all: "All",
        fixed: "LECAP / fixed rate",
        cer: "BONCER / CER",
        linked: "Dollar linked",
        dual: "Dual",
        floating: "TAMAR / Badlar",
        other: "Other",
      },
      currencyAll: "All",
      clearFilters: "Clear filters",
      filters: "Auction filters",
      awardedAmount: "Amount awarded",
      effectiveRate: "Effective rate",
      rolloverRatio: "Rollover",
      rolloverHint: "awarded ÷ what matures in the range",
      rateHint: "Cut annual effective rate, weighted by amount awarded",
      mixedCurrency: "Pesos and dollars are not added: each currency has its own summary.",
      calendarTitle: "Maturity calendar by month",
      calendarNote:
        "Each auctioned instrument counts once, in the month it matures. The amount is the published face value outstanding; if that cell is missing and there was a single award, that award is used. If both figures are missing, the instrument counts in the tally and not in the sum.",
      calendarEmpty: "No instrument in this filter has a maturity date.",
      month: "Month",
      adjustmentCol: "Adjustment",
      amountDue: "Falls due",
      instrumentsDue: "Instruments",
      missingAmount: "No published amount",
      missingMaturity: (count: number) =>
        count === 1 ? "1 instrument with no maturity date is left out of the calendar." : `${count} instruments with no maturity date are left out of the calendar.`,
      missingAwarded: (count: number) =>
        count === 1 ? "1 row with no awarded amount is left out of the sum." : `${count} rows with no awarded amount are left out of the sum.`,
      missingRate: (count: number) =>
        count === 1 ? "1 row with no cut rate is left out of the average." : `${count} rows with no cut rate are left out of the average.`,
      noRollover: "Rollover stays empty when the awarded amount or the maturing stock is missing.",
      chartsNeedCurrency: "The demand and cut-rate charts need one currency. The calendar can show both.",
      sourceCalendar: "Source: Secretaría de Finanzas / Ministerio de Economía, result communiqué of each auction (argentina.gob.ar, CC BY 4.0). Amounts in millions, face value.",
    },
    source: "Source: Secretaría de Finanzas, Colocaciones de deuda (CC BY 4.0). Amounts in millions, in the currency of origin.",
    dlk: "Dollar-linked instruments are counted in dollars though they are paid in pesos at the official rate.",
    more: (shown, total) => `${shown} of ${total} rows. Most recent first.`,
    estimated: "estimated",
  },
  chart: {
    range: "Range",
    panelRange: "Panel",
    panelRangeHint: "Use the timeline's range",
    ownRange: "Own range",
    ownRangeHint: (from, to) => `This chart runs from ${from} to ${to}. It does not follow the panel's range.`,
    periods: { "1m": "1 month", "3m": "3 months", "6m": "6 months", "12m": "12 months" },
    dates: "Dates",
    keys: "The arrow keys go through the values.",
    legendHint: "Click: show or hide. Double click: show it alone.",
    legend: "Series of the chart",
    layers: "Layers",
    layerRule: "Horizontal line",
    layerNote: "Note",
    layerUnits: (label) => `${label}: not drawn, because its two edges are in different units.`,
  },
  bands: {
    shortcut: "Ratio with bands",
    shortcutHint: "Pick two series: how far one is from the other, with its mean and ±σ.",
    first: "Series A",
    second: "Series B",
    pickBoth: "Pick both series to see the chart.",
    samePair: "Both series are the same. Pick another one for A or for B.",
    list: "Pick from the list of series",
    history: { D: "Daily history", M: "Monthly history", Q: "Quarterly history", S: "Half-yearly history", A: "Annual history" },
    label: "Bands",
    modes: { static: "Static", rolling: "Rolling" },
    modeHints: { static: "One mean and one σ for the whole range", rolling: "The mean and σ of the observations before each point" },
    measure: "Measure",
    forms: { spread: "% difference", ratio: "Ratio" },
    formHints: { spread: "How far A is above B: (A ÷ B − 1) × 100", ratio: "A ÷ B" },
    spreadUnit: "% difference (A ÷ B − 1)",
    show: "Draw the mean and the bands of the first series",
    window: "Window (observations before)",
    levels: "Levels",
    mean: "Mean",
    ongoing: "In progress",
    ongoingHint: "This value is from the day the series were taken: it can change at the close.",
    count: (n, paired) => (paired ? (n === 1 ? "1 shared close" : `${n} shared closes`) : n === 1 ? "1 observation" : `${n} observations`),
    rollingNote: (window, paired) => `Bands of the ${window} ${paired ? "shared closes" : "observations"} before.`,
    staticNote: (paired) => `Bands over ${paired ? "every shared close" : "every observation"} of the range.`,
    distance: (size, above) => `${size}σ ${above ? "above" : "below"} the mean`,
    short: (window, paired) => `The last value has no band: it needs ${window} ${paired ? "shared closes" : "observations"} before it. Try a shorter window.`,
    explainRolling: (window) =>
      `The mean and the standard deviation (σ) are computed from the ${window} observations before each point, without that point. That is why the bands move.`,
    explainStatic: "The mean and the standard deviation (σ) are computed once, from every observation of the range.",
    explainPaired: "Only the days on which both series have a close count. A missing close is not filled with the one before it.",
    explainCaveat: "σ measures how spread out the series was. Being outside a band is not a signal to buy or to sell.",
  },
  forecast: {
    mark: "Forecast",
    label: "Forecast calculated by Ciutatis. Not published data.",
    add: "Add a forecast",
    remove: "Remove the forecast",
    show: "Draw a forecast of the first series",
    horizon: { D: "Horizon (days with data)", M: "Horizon (months)", Q: "Horizon (quarters)", S: "Horizon (half-years)", A: "Horizon (years)" },
    method: "Method",
    methods: {
      auto: "automatic",
      naive: "last value",
      drift: "average change",
      snaive: "same point, one season back",
      holt: "smoothed trend (Holt)",
      "holt-damped": "fading trend (damped Holt)",
      "holt-winters": "trend and season (Holt-Winters)",
      ar: "autoregressive (AR)",
    },
    level: "Band",
    interval: (level) => `${level}% band`,
    band: (level) => `The band aims to hold the real value ${level} times out of 100.`,
    usedBest: (method, n, from, to) => `Method: ${method}, the one with the smallest error in the tests. It uses ${n} observations, from ${from} to ${to}.`,
    used: (method, n, from, to) => `Method: ${method}. It uses ${n} observations, from ${from} to ${to}.`,
    usedAsked: (method, n, from, to) => `Method: ${method}, chosen by you. It uses ${n} observations, from ${from} to ${to}.`,
    base: { naive: "repeating the last value", snaive: "repeating the value one season back" },
    beats: (origins, gain, base, coverage) => `We tested it from ${origins} past dates: it had ${gain}% less error than ${base}. The band held ${coverage}% of the real values.`,
    noneBeats: (origins, base, coverage) =>
      `We tested from ${origins} past dates and no method clearly beat ${base}. So the forecast does just that. The band held ${coverage}% of the real values.`,
    yardstick: (origins, base, coverage) =>
      `This method is the yardstick for the others: ${base}. We tested it from ${origins} past dates and the band held ${coverage}% of the real values.`,
    askedLoses: (origins, base, coverage) => `We tested it from ${origins} past dates and it did not clearly beat ${base}. The band held ${coverage}% of the real values.`,
    untested: "There is enough history to calculate it, not to test it: we do not know how far off it would have been.",
    capped: (horizon) => `It stops at ${horizon === 1 ? "1 period" : `${horizon} periods`}: the history does not support more.`,
    wide: "The band is wider than the whole range of the series in that history. The forecast says little.",
    shift: "The series jumped in its latest data. What came before may not describe what comes next.",
    failures: {
      "short-history": "There is not enough history for a forecast.",
      constant: "The series has not moved in its whole history: there is nothing to forecast.",
      "non-finite": "The series has values that cannot be read as numbers.",
      "no-season": "This method needs a season, and this series has none that can be read.",
    },
    negative: "The band goes below zero and this series never was negative: that part comes from the arithmetic, not from anything that has happened.",
    yearly: (coverage) => `The band often missed in the tests. As a year-over-year change, it held ${coverage}% of the real values.`,
    yearlyShow: "See the year-over-year change",
    outside: (day) => `The forecast starts at the last value (${day}), and this chart ends before it.`,
    outsideShow: "Show up to the last value",
    zoom: "Zoom in on the forecast",
    zoomHint: "The chart gets its own, shorter dates, so the forecast can be read.",
    past: (day) => `The last value is from ${day}: the whole forecast falls on dates that have already passed.`,
    noLine: "The first series has no data on these dates: there is no line for the forecast to start from.",
    stacked: "A stacked chart has no forecast: there is no line for it to start from.",
    noTrend: "The trend line of this series is not drawn while there is a forecast.",
    explain: "It comes only from the past values of this series, from its whole history and not just the range shown. It knows nothing about elections, economic measures or other series.",
    explainBand: "The dashed line is the central value. The hatched area is the band: where the real value should fall most of the time, if the future looks like the past.",
    explainTest: "To test it, we repeat it from past dates, without looking at what came later, and compare it with what happened.",
    explainDates: "For a daily series the future dates are approximate: each step is a day with data, not a calendar day.",
    explainData: "It is left out of the table and the download.",
  },
  info: {
    open: "What it shows",
    ask: "Ask the AI",
    askShort: "AI",
    series: "Series",
    unit: "Unit",
    frequency: "Frequency",
    publisher: "Publisher",
    formula: "Formula",
    methodology: "Methodology",
    coverage: "Coverage",
    dataset: "Open the source",
    calculation: "Calculation",
    official: "Official figure: a public body publishes it.",
    linesHint: "",
  },
  chatTitle: "Panel guide",
  chatSubtitle: "Ask for changes. Fixed vocabulary, no language model.",
  chatSubtitleModel: "Ask for changes in your own words. A decision model chooses; the numbers come from the series.",
  chatSent: "Your message is sent to the panel's server. A decision model (Clef 2, by Cloudflare) reads the request. When the vocabulary reading is not enough, a second model (Llama 3.3 70B) writes a formula; the guide checks it, computes it from the published series, and Clef 2 chooses between the two readings. No model sees the data or supplies the numbers. Nothing from the panel is sent.",
  chatThinking: "Reading the request…",
  chatReadModel: "Read with the decision model.",
  chatReadWritten: "Formula written by Llama 3.3 and chosen by Clef 2; the numbers come from the series:",
  chatReadPlain: "Read with the fixed vocabulary.",
  chatReadWords: "The model did not answer: read with the fixed vocabulary.",
  chatPlaceholder: "E.g.: compare December 2023 with today",
  chatSend: "Send",
  chatOpen: "Open the guide",
  chatHide: "Hide the guide",
  chatWelcome:
    "I can move the timeline, compare up to four dates, build and combine widgets, cross two series, show a series before and after a policy measure, open the Treasury auctions, show the debt and why it changed, draw money routes and tell you the value of a series with its source. Any series in the catalog can be asked for by the words of its Spanish title. Try one of these.",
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

/** Always with the same decimals, so figures that are read against each other line up. */
export function formatFixed(value: number, locale: Locale, digits: number): string {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat(tag(locale), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
}

/** The decimals that tell apart figures `step` away from each other: two digits of it, and at least two decimals under ten. */
export function decimalsFor(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 2;
  if (step >= 100) return 0;
  return step >= 10 ? 1 : Math.max(2, Math.min(6, Math.ceil(-Math.log10(step)) + 1));
}

/** The most decimals any of the last values carries, up to six. */
function decimalsIn(values: ArrayLike<number>): number {
  let most = 0;
  for (let index = values.length - 1, read = 0; index >= 0 && read < 60; index -= 1) {
    const value = values[index] ?? Number.NaN;
    if (!Number.isFinite(value)) continue;
    read += 1;
    // 0.023 × 100 is 2.3000000000000003: that residue is not a decimal of the source.
    for (; most < 6; most += 1) {
      const whole = value * 10 ** most;
      if (Math.abs(whole - Math.round(whole)) <= 1e-6 + Math.abs(whole) * 1e-12) break;
    }
  }
  return most;
}

/**
 * The decimals of every figure on a card whose lines are `step` apart. A source
 * that publishes whole basis points is read in whole basis points: more
 * decimals than it carries are only written when `step` is too small to see
 * without them.
 */
export function cardDigits(values: ArrayLike<number>, step: number): number {
  const fine = decimalsFor(step);
  const published = decimalsIn(values);
  return step < 10 ** -published ? fine : Math.min(fine, published);
}

/** One value of a card. Its caption, its tooltip and its edge all write it here, so it reads the same in the three. `digits` is the card's, when it has one. */
export function formatValue(value: number, locale: Locale, digits?: number): string {
  return digits == null ? formatNumber(value, locale) : formatFixed(value, locale, digits);
}

/** The same value on the right edge of a chart, where only one of seven figures or more is shortened. */
export function formatEdge(value: number, locale: Locale, digits?: number): string {
  return Math.abs(value) >= 1_000_000 ? formatCompact(value, locale) : formatValue(value, locale, digits);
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
  if ("expr" in ref) return refUnit(index, ref);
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
  const extra = transform === "level" ? "" : ` · ${t.transformShort[transform]}`;
  if (pairOf(ref)?.form === "spread") return { label: `${t.bands.spreadUnit}${extra}`, scale: 1, suffix: "%" };
  const unit = refUnitLabel(index, ref);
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
  /**
   * For the first series of a chart with bands: the same points with the ones
   * before the window, which fill the first rolling bands. They are not shown.
   */
  lead: Points | null;
  /** For the first series of a chart with a forecast: what the forecast is made from. It is not shown. */
  history: ForecastHistory | null;
  /** True when it was read only on the days all its daily series have a close. */
  paired: boolean;
  /** Largest step still drawn as one line. */
  gap: number;
  publisher: string;
  ids: string[];
  /** First and last day the source has, before any window. */
  bounds: { from: number; to: number } | null;
  /** True when the source has observations after the snapshot date. */
  projected: boolean;
  computed: boolean;
  /** True when one of its series comes from the source no public body publishes. */
  unofficial: boolean;
  /** True when one of its series may be read here and not republished. */
  restricted: boolean;
  /** True when one of its series is the Merval this panel joins from BYMA's two indices. */
  spliced: boolean;
}

/** True when the reference reads a series whose terms keep it private. */
export function refRestricted(index: SeriesIndex, ref: SeriesRef): boolean {
  return seriesRefIds(ref).some((id) => {
    const meta = index.get(id);
    return meta != null && isRestrictedSeries(meta);
  });
}

/** True when the reference reads the Merval this panel joins from BYMA's two indices. */
export function refSpliced(index: SeriesIndex, ref: SeriesRef): boolean {
  return seriesRefIds(ref).some((id) => index.get(id)?.sourceId === MERVAL_SPLICE_SOURCE_ID);
}

/** True when the reference reads a series no public body publishes. */
export function refUnofficial(index: SeriesIndex, ref: SeriesRef): boolean {
  return seriesRefIds(ref).some((id) => {
    const meta = index.get(id);
    return meta != null && isUnofficialSeries(meta);
  });
}

const columnCache = new WeakMap<SeriesIndex, Map<string, Column>>();

/** True when a reference reads two or more series and all of them are daily, so their closes can be paired by day. */
function pairsByDay(index: SeriesIndex, ref: SeriesRef): boolean {
  const ids = [...new Set(seriesRefIds(ref))];
  return ids.length > 1 && ids.every((id) => index.get(id)?.frequency === "D");
}

/**
 * The column of a reference computed only on the days every one of its series
 * has a close. The usual reading carries the last close forward for a week,
 * which would put days nobody traded inside a mean and a σ.
 */
function pairedColumn(index: SeriesIndex, ref: SeriesRef): Column | null {
  const ids = [...new Set(seriesRefIds(ref))];
  const columns = ids.map((id) => index.column(id));
  if (columns.some((item) => !item)) return null;
  const shared = new Map(sharedDays(columns as Column[]).map((item, position) => [ids[position] as string, item]));
  if ("expr" in ref) {
    const parsed = parseFormula(ref.expr);
    return parsed.ok ? evaluateFormula(parsed.node, (id) => shared.get(id), (id) => index.get(id)?.frequency) : null;
  }
  if ("id" in ref) return shared.get(ref.id) ?? null;
  const a = shared.get(ref.a);
  const b = shared.get(ref.b);
  return a && b ? combineSameDay(a, b, ref.op) : null;
}

export function scaledColumn(index: SeriesIndex, ref: SeriesRef, scale: number, paired = false): Column | null {
  let cache = columnCache.get(index);
  if (!cache) {
    cache = new Map();
    columnCache.set(index, cache);
  }
  const key = `${seriesRefKey(ref)}×${scale}${paired ? "·paired" : ""}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const raw = paired ? pairedColumn(index, ref) : refColumn(index, ref);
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
  return packageRefFrequency(index, ref);
}

/** The ticker a title carries in parentheses ("GD30"), or the whole title. */
export function shortName(index: SeriesIndex, id: string): string {
  const title = index.get(id)?.title ?? id;
  return /\(([A-Z][A-Z0-9]{1,5})\)/.exec(title)?.[1] ?? title;
}

/** Every series a widget draws: its own, then the ones its layers name. The table and the download list them all. */
export function drawnRefs(widget: Pick<WidgetSpec, "series" | "layers">): SeriesRef[] {
  const refs = [...widget.series];
  for (const layer of widget.layers ?? []) {
    if (layer.type === "line") refs.push(layer.ref);
    else if (layer.type === "band") refs.push(layer.lower, layer.upper);
  }
  const seen = new Set<string>();
  return refs.filter((ref) => {
    const key = seriesRefKey(ref);
    return seen.has(key) ? false : (seen.add(key), true);
  });
}

/**
 * Every published point of a series up to today, whatever dates its chart
 * draws. The points do not depend on those dates, so a forecast made from them
 * holds while the reader moves the timeline. Base 100 and a running total do
 * depend on them: a value drawn is `points × scale + shift`.
 */
export interface ForecastHistory {
  points: Points;
  scale: number;
  shift: number;
}

const historyCache = new WeakMap<Column, Map<string, Points>>();

/** The whole transformed history up to `todayDay`, without the values that are not numbers. The same request gives the same object. */
function wholeHistory(column: Column, transform: Transform, frequency: Frequency, todayDay: number): Points {
  let cache = historyCache.get(column);
  if (!cache) {
    cache = new Map();
    historyCache.set(column, cache);
  }
  const key = `${transform}|${frequency}|${todayDay}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const all = transformColumn(column, transform, frequency, column.days[0] ?? todayDay, todayDay);
  const points: Points = { days: [], values: [] };
  all.days.forEach((day, position) => {
    const value = all.values[position];
    if (value == null || !Number.isFinite(value)) return;
    points.days.push(day);
    points.values.push(value);
  });
  cache.set(key, points);
  return points;
}

/** `drawn` are the points of the window, which say where base 100 or the running total starts. */
function forecastHistory(column: Column, transform: Transform, frequency: Frequency, todayDay: number, drawn: Points): ForecastHistory {
  const points = wholeHistory(column, transform === "index" ? "level" : transform, frequency, todayDay);
  if (transform !== "index" && transform !== "cumsum") return { points, scale: 1, shift: 0 };
  for (let position = 0; position < drawn.days.length; position += 1) {
    const index = indexAtOrBefore(points.days, drawn.days[position] ?? 0);
    const raw = points.values[index];
    const value = drawn.values[position];
    if (raw == null || value == null || !Number.isFinite(value) || points.days[index] !== drawn.days[position]) continue;
    if (transform === "cumsum") return { points, scale: 1, shift: value - raw };
    if (raw !== 0) return { points, scale: value / raw, shift: 0 };
  }
  return { points, scale: 1, shift: 0 };
}

/** The history of a series as its year-over-year change. */
export function yearlyHistory(context: Pick<PanelContext, "index" | "today">, item: BuiltSeries): Points | null {
  const column = scaledColumn(context.index, item.ref, item.unit.scale, item.paired);
  return column ? wholeHistory(column, "yoy", item.frequency, dayNumber(context.today)) : null;
}

/** The series of a widget over `panelRange`, or over the widget's own period when it has one. */
export function buildSeries(
  context: Pick<PanelContext, "index" | "t" | "today">,
  widget: Pick<WidgetSpec, "series" | "transform" | "period" | "bands" | "layers" | "forecast">,
  panelRange: { from: string; to: string },
): BuiltSeries[] {
  const { index, t } = context;
  const range = widgetRange(widget.period, panelRange);
  const fromDay = dayNumber(range.from);
  const toDay = dayNumber(range.to);
  const todayDay = dayNumber(context.today);
  const built: BuiltSeries[] = [];
  drawnRefs(widget).forEach((ref, position) => {
    const unit = unitInfo(index, ref, widget.transform, t);
    // Only the series the bands are around. The others read as they do on any chart.
    const paired = widget.bands != null && position === 0 && pairsByDay(index, ref);
    const column = scaledColumn(index, ref, unit.scale, paired);
    if (!column) return;
    const frequency = refFrequency(index, ref);
    const points = transformColumn(column, widget.transform, frequency, fromDay, toDay);
    let lead: Points | null = null;
    if (widget.bands && position === 0) {
      // A running total starts at the range, so it has nothing before it.
      const start = widget.transform === "cumsum" ? fromDay : Math.min(fromDay, column.days[0] ?? fromDay);
      lead = start === fromDay ? points : transformColumn(column, widget.transform, frequency, start, toDay, fromDay);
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
      color: widget.bands && position === 0 ? BAND_COLORS.value : seriesColor(position),
      points,
      lead,
      history: widget.forecast && position === 0 ? forecastHistory(column, widget.transform, frequency, todayDay, points) : null,
      paired,
      gap: "id" in ref || "expr" in ref ? gapLimit(frequency) : Math.max(gapLimit(frequency), combineLag(refFrequency(index, { id: ref.b })) * 2),
      publisher: [...new Set(ids.map((id) => index.get(id)?.publisher ?? ""))].filter(Boolean).join(" · "),
      ids,
      bounds: first != null && last != null ? { from: first, to: Math.min(last, todayDay) } : null,
      projected: last != null && last > todayDay,
      computed: !("id" in ref) || widget.transform !== "level",
      unofficial: refUnofficial(index, ref),
      restricted: refRestricted(index, ref),
      spliced: refSpliced(index, ref),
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

/**
 * Moves labels apart so none covers another, as little as it can, and keeps
 * them between `top` and `bottom`. Each comes back at its own `y`, the lowest
 * on screen last. With more labels than room, the ones listed last are left out.
 */
export function spreadLabels<T extends { y: number; size: number }>(labels: T[], top: number, bottom: number): T[] {
  const kept: T[] = [];
  let room = bottom - top;
  for (const label of labels) {
    if (label.size > room) continue;
    room -= label.size;
    kept.push({ ...label });
  }
  kept.sort((a, b) => a.y - b.y);
  let edge = top;
  for (const label of kept) {
    label.y = Math.max(label.y, edge + label.size / 2);
    edge = label.y + label.size / 2;
  }
  edge = bottom;
  for (const label of [...kept].reverse()) {
    label.y = Math.min(label.y, edge - label.size / 2);
    edge = label.y - label.size / 2;
  }
  return kept;
}

/** A label at the top of a chart, beside the date `at`. `after` and `before` are the widths it takes on each side of it. */
export interface TopLabel {
  at: number;
  after: number;
  before: number;
}

/** Room a label leaves around its date, so the one that ends there does not touch its line. */
const TOP_GAP = 5;

/**
 * Puts each label on the first line where it covers no other: after its date
 * when it fits there, else before it. The ones listed first choose first, and
 * `marks` are the stretches of the first line that something else already has.
 * Null for one with no room on any line, which is then not written.
 */
export function stackLabels(labels: TopLabel[], left: number, right: number, rows: number, marks: Array<[number, number]> = []): Array<{ row: number; before: boolean } | null> {
  const taken: Array<Array<[number, number]>> = Array.from({ length: rows }, (_, row) => (row === 0 ? [...marks] : []));
  return labels.map(({ at, after, before }) => {
    // The line first and the side second, so a label only goes down when neither side of its date has room.
    for (const [row, line] of taken.entries()) {
      for (const side of [false, true]) {
        const [start, end] = side ? [at - before, at + TOP_GAP] : [at - TOP_GAP, at + after];
        if ((side ? start < left : end > right) || line.some(([from, to]) => end > from && start < to)) continue;
        line.push([start, end]);
        return { row, before: side };
      }
    }
    return null;
  });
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

/** A calendar day written `YYYY-MM-DD`. Anything else, including a day that does not exist, is not one. */
export function isIsoDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export { dayNumber, isoDay };
