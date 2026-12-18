import { DEFINITIONS, SOURCES, isUnofficialSeries } from "./catalog.js";
import {
  PRESET_IDS,
  SERIES,
  applyActions,
  presetWidgets,
  seriesRefIds,
  seriesRefKey,
  type DashboardAction,
  type DashboardState,
  type Mark,
  type PresetId,
  type SeriesRef,
  type Transform,
  type WidgetDraft,
  type WidgetKind,
  type WidgetSpan,
  type WidgetSpec,
} from "./dashboard.js";
import { TERMS } from "./milestones.js";
import { dayNumber, isoDay, type SeriesIndex } from "./pack.js";
import { combineColumns, combineLag, sliceColumn, valueAt, type Column } from "./transform.js";
import { MAX_GUIDE_CHARS, type Citation, type SeriesMeta } from "./types.js";
import { EconomyInputError, addDays } from "./validate.js";

/**
 * The panel's chat. It reads a message, answers in text and returns the
 * actions that change the panel. It is a fixed vocabulary matched in code: no
 * language model runs, so a message cannot make it do anything the action
 * list does not allow. What it does not recognise, it says so.
 */

export type AssistantLocale = "es" | "en";

export interface AssistantContext {
  index: SeriesIndex;
  state: DashboardState;
  locale: AssistantLocale;
  /** The last date the panel treats as "today". Projections after it are ignored. */
  today: string;
  /** The widest range the timeline offers. */
  extent: { from: string; to: string };
}

export interface AssistantReply {
  text: string;
  actions: DashboardAction[];
  citations: Citation[];
  understood: boolean;
  suggestions: string[];
}

interface Topic {
  keys: string[];
  refs?: SeriesRef[];
  /** Definition id of something asked for that no open source publishes. */
  unavailable?: string;
  preset?: PresetId;
  transform?: Transform;
}

const ref = (id: string): SeriesRef => ({ id });

const TOPICS: Topic[] = [
  { keys: ["reservas netas", "net reserves", "reservas super netas"], unavailable: "reserves.net.market" },
  { keys: ["reservas internacionales", "reservas brutas", "reservas", "international reserves", "reserves"], refs: [ref(SERIES.reserves)] },
  { keys: ["compras del bcra", "compras del banco central", "compra de divisas", "compras de divisas", "compras", "fx purchases", "purchases"], refs: [ref(SERIES.purchases)] },
  // These four have a series only when the snapshot carries the unofficial source. Without it they answer as gaps.
  { keys: ["brecha cambiaria", "brecha del blue", "brecha blue", "brecha con el blue", "blue gap"], refs: [{ op: "ratio", a: SERIES.blue, b: SERIES.wholesale, label: "Blue / mayorista" }], unavailable: "fx.blue" },
  { keys: ["brecha del ccl", "brecha ccl", "brecha con el ccl", "ccl gap"], refs: [{ op: "ratio", a: SERIES.ccl, b: SERIES.wholesale, label: "CCL / mayorista" }], unavailable: "fx.ccl" },
  { keys: ["brecha del mep", "brecha mep", "brecha con el mep", "mep gap"], refs: [{ op: "ratio", a: SERIES.mep, b: SERIES.wholesale, label: "MEP / mayorista" }], unavailable: "fx.mep" },
  { keys: ["dolares financieros", "dolar financiero", "financial dollars"], refs: [ref(SERIES.mep), ref(SERIES.ccl)], unavailable: "fx.mep" },
  { keys: ["dolar blue", "blue", "dolar paralelo", "paralelo", "dolar informal"], refs: [ref(SERIES.blue)], unavailable: "fx.blue" },
  { keys: ["dolar mep", "mep", "dolar bolsa"], refs: [ref(SERIES.mep)], unavailable: "fx.mep" },
  { keys: ["contado con liquidacion", "contado con liqui", "dolar ccl", "ccl", "dolar cable", "cable"], refs: [ref(SERIES.ccl)], unavailable: "fx.ccl" },
  { keys: ["dolar futuro", "futuros", "futures"], unavailable: "fx.futures" },
  { keys: ["dolar tarjeta", "dolar turista", "dolar solidario", "dolar cripto", "card dollar", "crypto dollar"], unavailable: "fx.card" },
  { keys: ["riesgo pais", "country risk", "embi"], refs: [ref(SERIES.risk)], unavailable: "fx.risk" },
  { keys: ["dolar minorista", "minorista", "retail dollar", "retail"], refs: [ref(SERIES.retail)] },
  {
    keys: ["dolar mayorista", "mayorista", "dolar oficial", "tipo de cambio oficial", "oficial", "wholesale", "official dollar", "tipo de cambio", "exchange rate", "dolar", "dollar"],
    refs: [ref(SERIES.wholesale)],
  },
  { keys: ["brecha"], refs: [{ op: "ratio", a: SERIES.retail, b: SERIES.wholesale, label: "Minorista / mayorista" }] },
  { keys: ["tipo de cambio real multilateral", "tipo de cambio real", "tcrm", "tcr", "real exchange rate", "competitividad"], refs: [ref(SERIES.reer)] },
  { keys: ["inflacion interanual", "inflacion anual", "annual inflation", "yearly inflation", "inflation yoy"], refs: [ref(SERIES.cpiYoy)] },
  { keys: ["expectativas de inflacion", "inflacion esperada", "expected inflation", "inflation expectations", "rem"], refs: [ref(SERIES.rem)] },
  { keys: ["ipc nucleo", "inflacion nucleo", "nucleo", "core inflation", "core cpi", "core"], refs: [ref(SERIES.cpiCore)] },
  { keys: ["ipc regulados", "regulados", "regulated prices", "regulated"], refs: [ref(SERIES.cpiRegulated)] },
  { keys: ["inflacion mensual", "tasa de inflacion", "inflacion", "ipc mensual", "monthly inflation", "inflation"], refs: [ref(SERIES.cpiMonthly)] },
  { keys: ["indice de precios al consumidor", "indice de precios", "nivel de precios", "ipc", "price index", "cpi"], refs: [ref(SERIES.cpi)] },
  { keys: ["cer"], refs: [ref(SERIES.cer)] },
  { keys: ["uva", "uvas"], refs: [ref(SERIES.uva)] },
  { keys: ["base monetaria", "monetary base"], refs: [ref(SERIES.base)] },
  { keys: ["m2"], refs: [ref(SERIES.m2)] },
  { keys: ["circulacion monetaria", "circulante", "currency in circulation"], refs: [ref("bcra.monetarias.16")] },
  { keys: ["badlar"], refs: [ref(SERIES.badlar)] },
  { keys: ["tamar"], refs: [ref(SERIES.tamar)] },
  { keys: ["tasa de politica monetaria", "tasa de politica", "tasa de referencia", "policy rate"], refs: [ref(SERIES.policy)] },
  { keys: ["tasa de plazo fijo", "tasa de depositos", "deposit rate"], refs: [ref("bcra.monetarias.12")] },
  { keys: ["tasa de prestamos personales", "tasa de prestamos", "loan rate"], refs: [ref("bcra.monetarias.14")] },
  { keys: ["tasas de interes", "tasa de interes", "tasas", "tasa", "interest rates", "interest rate", "rates"], refs: [ref(SERIES.badlar)] },
  { keys: ["depositos en dolares", "dollar deposits"], refs: [ref(SERIES.usdDeposits)] },
  { keys: ["prestamos en dolares", "dollar loans"], refs: [ref("bcra.monetarias.125")] },
  { keys: ["plazos fijos", "plazo fijo", "depositos a plazo", "time deposits"], refs: [ref("bcra.monetarias.24")] },
  { keys: ["depositos", "deposits"], refs: [ref(SERIES.deposits)] },
  { keys: ["prestamos", "creditos", "credito", "loans", "credit"], refs: [ref(SERIES.loans)] },
  { keys: ["pasivos remunerados", "remunerated liabilities"], refs: [{ op: "sum", a: SERIES.pases, b: SERIES.leliq, label: "Pases pasivos + LELIQ" }] },
  { keys: ["pases pasivos", "pases"], refs: [ref(SERIES.pases)] },
  { keys: ["leliqs", "leliq"], refs: [ref(SERIES.leliq)] },
  { keys: ["resultado primario", "superavit primario", "deficit primario", "primario", "primary balance", "primary surplus", "primary deficit"], refs: [ref(SERIES.primary)] },
  {
    keys: ["resultado financiero", "superavit financiero", "deficit financiero", "resultado fiscal", "superavit fiscal", "deficit fiscal", "financiero", "superavit", "deficit", "fiscal balance", "fiscal"],
    refs: [ref(SERIES.financial)],
  },
  { keys: ["intereses de la deuda", "intereses", "interest payments"], refs: [ref(SERIES.interest)] },
  { keys: ["recaudacion tributaria", "recaudacion", "impuestos", "tax revenue", "taxes"], refs: [ref(SERIES.revenue)] },
  { keys: ["pib per capita", "gdp per capita"], refs: [ref(SERIES.gdpPerCapita)] },
  { keys: ["pib en dolares", "gdp in dollars", "gdp in usd"], refs: [ref(SERIES.gdpUsd)] },
  { keys: ["crecimiento del pib", "crecimiento economico", "crecimiento", "gdp growth", "growth"], refs: [ref(SERIES.gdpImf), ref(SERIES.gdpWb)] },
  { keys: ["pib trimestral", "producto bruto", "pib", "pbi", "gdp"], refs: [ref(SERIES.gdp)] },
  { keys: ["actividad economica", "actividad", "emae", "economic activity"], refs: [ref(SERIES.emaeSa)] },
  { keys: ["produccion industrial", "industria", "ipi", "industrial production", "industry", "manufacturing"], refs: [ref(SERIES.ipi)] },
  { keys: ["construccion", "isac", "construction"], refs: [ref(SERIES.isac)] },
  { keys: ["saldo comercial", "balanza comercial", "trade balance"], refs: [{ op: "diff", a: SERIES.exports, b: SERIES.imports, label: "Saldo comercial" }] },
  { keys: ["exportaciones", "expo", "exports"], refs: [ref(SERIES.exports)] },
  { keys: ["importaciones", "impo", "imports"], refs: [ref(SERIES.imports)] },
  { keys: ["cuenta corriente", "current account"], refs: [ref(SERIES.currentAccount)] },
  { keys: ["tasa de desocupacion", "tasa de desempleo", "desocupacion", "desempleo", "unemployment rate", "unemployment"], refs: [ref(SERIES.unemployment)] },
  { keys: ["tasa de empleo", "empleo", "employment rate", "employment"], refs: [ref(SERIES.employment)] },
  { keys: ["linea de pobreza", "canasta basica total", "canasta basica", "canasta", "poverty line"], refs: [ref(SERIES.povertyLine)] },
  { keys: ["pobreza", "poverty"], refs: [ref(SERIES.poverty)] },
  { keys: ["salario real", "salarios reales", "real wages", "real wage"], refs: [{ op: "ratio", a: SERIES.wages, b: SERIES.cpi, label: "Índice de salarios / IPC" }], transform: "index" },
  { keys: ["ripte"], refs: [ref(SERIES.ripte)] },
  { keys: ["indice de salarios", "salarios", "salario", "sueldos", "wages", "wage"], refs: [ref(SERIES.wages)] },
  { keys: ["desigualdad", "gini", "inequality"], refs: [ref(SERIES.gini)] },
  { keys: ["poblacion", "population"], refs: [ref("wb.SP.POP.TOTL.ARG")] },
  { keys: ["stock de deuda", "deuda publica", "deuda", "public debt", "debt"], unavailable: "debt.stock.gross" },
  { keys: ["bonos", "yields", "curva de rendimientos", "curva", "bonds", "yield curve"], preset: "debt" },
];

const PRESET_WORDS: Array<{ preset: PresetId; keys: string[] }> = [
  { preset: "overview", keys: ["panorama", "resumen", "general", "overview", "inicio", "home"] },
  { preset: "reserves", keys: ["reservas", "reserves"] },
  { preset: "fx", keys: ["dolar", "tipo de cambio", "cambiario", "fx", "exchange rate", "dollar"] },
  { preset: "prices", keys: ["precios", "inflacion", "prices", "inflation"] },
  { preset: "money", keys: ["dinero", "monetario", "monetaria", "tasas", "money", "monetary", "rates"] },
  { preset: "fiscal", keys: ["fiscal", "fiscales"] },
  { preset: "activity", keys: ["actividad", "activity"] },
  { preset: "external", keys: ["externo", "comercio exterior", "comercio", "external", "trade"] },
  { preset: "social", keys: ["social", "empleo", "pobreza", "salarios", "labour", "labor"] },
  { preset: "debt", keys: ["deuda", "bonos", "debt", "bonds"] },
];

const MONTHS: Record<string, number> = {
  enero: 1, ene: 1, january: 1, jan: 1,
  febrero: 2, feb: 2, february: 2,
  marzo: 3, mar: 3, march: 3,
  abril: 4, abr: 4, april: 4, apr: 4,
  mayo: 5, may: 5,
  junio: 6, jun: 6, june: 6,
  julio: 7, jul: 7, july: 7,
  agosto: 8, ago: 8, august: 8, aug: 8,
  septiembre: 9, setiembre: 9, sep: 9, sept: 9, september: 9,
  octubre: 10, oct: 10, october: 10,
  noviembre: 11, nov: 11, november: 11,
  diciembre: 12, dic: 12, december: 12, dec: 12,
};

/** Lower case, no accents, single spaces. Dates and digits survive. */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9%/.\-+ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function wordPattern(phrase: string): RegExp {
  return new RegExp(`(?<![a-z0-9])${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`);
}

function has(text: string, pattern: string): boolean {
  return new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`).test(text);
}

// ── Dates ──────────────────────────────────────────────────────────────────

interface DateHit {
  index: number;
  length: number;
  /** First and last day the expression names. A single day has both equal. */
  start: string;
  end: string;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function validDay(year: number, month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= lastDayOfMonth(year, month) && year >= 1900 && year <= 2100;
}

/** Every date expression in the text, in reading order, without overlaps. */
function findDates(text: string, today: string): DateHit[] {
  const hits: DateHit[] = [];
  const taken: Array<[number, number]> = [];
  const free = (index: number, length: number) => taken.every(([start, end]) => index + length <= start || index >= end);
  const add = (index: number, length: number, start: string, end: string) => {
    if (!free(index, length)) return;
    taken.push([index, index + length]);
    hits.push({ index, length, start, end });
  };
  const monthNames = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");

  for (const match of text.matchAll(/(?<![0-9])(\d{4})-(\d{2})-(\d{2})(?![0-9])/g)) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (validDay(year, month, day)) add(match.index, match[0].length, match[0], match[0]);
  }
  for (const match of text.matchAll(/(?<![0-9])(\d{1,2})\/(\d{1,2})\/(\d{4})(?![0-9])/g)) {
    const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (!validDay(year, month, day)) continue;
    const iso = `${year}-${pad(month)}-${pad(day)}`;
    add(match.index, match[0].length, iso, iso);
  }
  for (const match of text.matchAll(new RegExp(`(?<![a-z0-9])(\\d{1,2}) (?:de )?(${monthNames}) (?:de |del )?(\\d{4})(?![0-9])`, "g"))) {
    const [day, month, year] = [Number(match[1]), MONTHS[match[2] ?? ""] ?? 0, Number(match[3])];
    if (!validDay(year, month, day)) continue;
    const iso = `${year}-${pad(month)}-${pad(day)}`;
    add(match.index, match[0].length, iso, iso);
  }
  for (const match of text.matchAll(new RegExp(`(?<![a-z0-9])(${monthNames}) (?:de |del |of )?(\\d{4})(?![0-9])`, "g"))) {
    const [month, year] = [MONTHS[match[1] ?? ""] ?? 0, Number(match[2])];
    if (!validDay(year, month, 1)) continue;
    add(match.index, match[0].length, `${year}-${pad(month)}-01`, `${year}-${pad(month)}-${pad(lastDayOfMonth(year, month))}`);
  }
  for (const match of text.matchAll(/(?<![a-z0-9])(hoy|today|ahora|now|actualidad|la fecha)(?![a-z0-9])/g)) {
    add(match.index, match[0].length, today, today);
  }
  for (const match of text.matchAll(/(?<![a-z0-9.\-/])((?:19|20)\d{2})(?![a-z0-9\-/%]|\.\d)/g)) {
    const year = Number(match[1]);
    const end = `${year}-12-31`;
    add(match.index, match[0].length, `${year}-01-01`, end > today ? today : end);
  }
  return hits.sort((a, b) => a.index - b.index);
}

const UNIT_DAYS: Array<{ pattern: string; days: number }> = [
  { pattern: "dias?|days?", days: 1 },
  { pattern: "semanas?|weeks?", days: 7 },
  { pattern: "mes(?:es)?|months?", days: 30.4375 },
  { pattern: "trimestres?|quarters?", days: 91.3125 },
  { pattern: "anos?|years?", days: 365.25 },
];

function relativeRange(text: string, today: string): { from: string; to: string } | null {
  for (const unit of UNIT_DAYS) {
    const match = new RegExp(`(?:ultim[oa]s?|last|past|pasad[oa]s?)\\s+(\\d{1,3})?\\s*(?:${unit.pattern})(?![a-z])`).exec(text);
    if (!match) continue;
    const count = match[1] ? Number(match[1]) : 1;
    if (count < 1 || count > 600) continue;
    return { from: addDays(today, -Math.round(count * unit.days)), to: today };
  }
  if (has(text, "este ano|en lo que va del ano|this year|ytd|year to date")) {
    return { from: `${today.slice(0, 4)}-01-01`, to: today };
  }
  return null;
}

// ── Topics ─────────────────────────────────────────────────────────────────

interface TopicHit {
  index: number;
  topic: Topic;
}

function findTopics(text: string): TopicHit[] {
  const entries = TOPICS.flatMap((topic) => topic.keys.map((key) => ({ key, topic }))).sort((a, b) => b.key.length - a.key.length);
  let masked = text;
  const hits: TopicHit[] = [];
  for (const entry of entries) {
    const match = wordPattern(entry.key).exec(masked);
    if (!match) continue;
    hits.push({ index: match.index, topic: entry.topic });
    masked = `${masked.slice(0, match.index)}${" ".repeat(entry.key.length)}${masked.slice(match.index + entry.key.length)}`;
  }
  // "tasa badlar" matches two entries that name the same series. It is one series, not two.
  const signature = (topic: TopicHit["topic"]) => (topic.refs ? topic.refs.map(seriesRefKey).join("|") : null);
  const unique: TopicHit[] = [];
  for (const hit of hits.sort((a, b) => a.index - b.index)) {
    const same = signature(hit.topic);
    if (unique.some((item) => item.topic === hit.topic || (same != null && signature(item.topic) === same))) continue;
    unique.push(hit);
  }
  return unique;
}

/** A series whose published title shares at least two long words with the message. */
function fuzzySeries(text: string, index: SeriesIndex): SeriesRef[] {
  const words = new Set(text.split(" ").filter((word) => word.length > 3));
  let best: { id: string; score: number } | null = null;
  for (const meta of index.list()) {
    if (!index.has(meta.id)) continue;
    const title = new Set(normalizeText(meta.title).split(" ").filter((word) => word.length > 3));
    let score = 0;
    for (const word of words) if (title.has(word)) score += 1;
    if (score >= 2 && (!best || score > best.score)) best = { id: meta.id, score };
  }
  return best ? [{ id: best.id }] : [];
}

// ── Text ───────────────────────────────────────────────────────────────────

const T = {
  es: {
    empty: "Escribí qué querés ver.",
    range: (from: string, to: string) => `Puse la línea temporal entre ${from} y ${to}.`,
    compare: (a: string, b: string) => `Marqué ${a} (A) y ${b} (B) para comparar. Cada widget muestra el dato publicado en cada fecha, o el último anterior.`,
    compareOff: "Saqué la comparación.",
    preset: (name: string) => `Cargué la vista ${name}. Reemplaza los widgets que había.`,
    cleared: "Vacié el panel.",
    added: (titles: string[]) => `Agregué ${titles.length === 1 ? "un widget" : `${titles.length} widgets`}: ${titles.join("; ")}.`,
    together: "Tienen unidades distintas, así que los dibujé en base 100 al inicio del rango. Es una vista, no un índice publicado.",
    unofficial: (titles: string) => `No es un dato oficial: ${titles}. Lo releva ArgentinaDatos, un sitio privado, y ningún organismo público lo publica.`,
    removed: (count: number) => `Saqué ${count === 1 ? "un widget" : `${count} widgets`}.`,
    updated: (count: number, what: string) => `Cambié ${count === 1 ? "un widget" : `${count} widgets`} a ${what}.`,
    merged: (title: string) => `Junté los dos en un solo widget: ${title}.`,
    nothingToChange: "No encontré un widget con esa serie para cambiar.",
    already: (title: string) => `Ya está en el panel: ${title}. Para sumar otro igual, pedí "agregá".`,
    unavailable: (title: string, gap: string) => `${title}: no hay una serie abierta. ${gap}`,
    neighbours: "Lo que sí tiene número en ese grupo:",
    valueAt: (title: string, value: string, unit: string, period: string) => `${title}: ${value} ${unit} al ${period}.`,
    change: (title: string, a: string, b: string, from: string, to: string, delta: string, pct: string) =>
      `${title}: ${a} al ${from} y ${b} al ${to}. Diferencia ${delta}${pct ? ` (${pct})` : ""}.`,
    noData: (title: string) => `${title}: no hay observaciones en esa fecha.`,
    definition: (title: string, formula: string, publisher: string) => `${title}. ${formula} Fuente: ${publisher}.`,
    sources: "Fuentes de esta foto:",
    simulation: "Agregué la simulación. Es contabilidad sobre series publicadas, no un modelo causal.",
    notUnderstood: "No entendí ese pedido. No uso un modelo de lenguaje: reconozco un vocabulario fijo. Probá con alguno de estos.",
    help: "Puedo cambiar el rango de fechas, comparar dos fechas, agregar, combinar, cambiar o sacar widgets, cargar una vista, y decir el valor de una serie con su fuente. No uso un modelo de lenguaje: reconozco un vocabulario fijo.",
    marks: { line: "líneas", area: "área", bars: "barras" } as Record<Mark, string>,
    transforms: {
      level: "valores publicados",
      pct: "variación porcentual",
      yoy: "variación interanual",
      index: "base 100",
      diff: "variación absoluta",
      cumsum: "acumulado",
    } as Record<Transform, string>,
    sizes: { 1: "tamaño chico", 2: "tamaño mediano", 3: "tamaño grande", 4: "ancho completo" } as Record<WidgetSpan, string>,
    presets: {
      overview: "Panorama", reserves: "Reservas", fx: "Dólar", prices: "Precios", money: "Dinero y tasas",
      fiscal: "Fiscal", activity: "Actividad", external: "Sector externo", social: "Empleo e ingresos", debt: "Deuda",
    } as Record<PresetId, string>,
    suggestions: [
      "Agregá inflación mensual en barras",
      "Mostrame los últimos 5 años",
      "Compará diciembre 2023 con hoy",
      "Base monetaria en dólares",
      "Juntá salarios e IPC en base 100",
      "¿Cuánto valía el dólar el 13/12/2023?",
    ],
  },
  en: {
    empty: "Type what you want to see.",
    range: (from: string, to: string) => `The timeline now runs from ${from} to ${to}.`,
    compare: (a: string, b: string) => `Marked ${a} (A) and ${b} (B) to compare. Each widget shows the value published on each date, or the last one before it.`,
    compareOff: "Comparison removed.",
    preset: (name: string) => `Loaded the ${name} view. It replaces the widgets that were there.`,
    cleared: "The panel is empty.",
    added: (titles: string[]) => `Added ${titles.length === 1 ? "one widget" : `${titles.length} widgets`}: ${titles.join("; ")}.`,
    together: "Their units differ, so they are drawn at base 100 at the start of the range. This is a view, not a published index.",
    unofficial: (titles: string) => `Not an official figure: ${titles}. ArgentinaDatos, a private site, relays it, and no public body publishes it.`,
    removed: (count: number) => `Removed ${count === 1 ? "one widget" : `${count} widgets`}.`,
    updated: (count: number, what: string) => `Changed ${count === 1 ? "one widget" : `${count} widgets`} to ${what}.`,
    merged: (title: string) => `Merged both into one widget: ${title}.`,
    nothingToChange: "No widget with that series was found to change.",
    already: (title: string) => `Already on the panel: ${title}. To add another one, say "add".`,
    unavailable: (title: string, gap: string) => `${title}: there is no open series. ${gap}`,
    neighbours: "What does have a number in that group:",
    valueAt: (title: string, value: string, unit: string, period: string) => `${title}: ${value} ${unit} on ${period}.`,
    change: (title: string, a: string, b: string, from: string, to: string, delta: string, pct: string) =>
      `${title}: ${a} on ${from} and ${b} on ${to}. Difference ${delta}${pct ? ` (${pct})` : ""}.`,
    noData: (title: string) => `${title}: no observations on that date.`,
    definition: (title: string, formula: string, publisher: string) => `${title}. ${formula} Source: ${publisher}.`,
    sources: "Sources in this snapshot:",
    simulation: "Added the simulation. It is arithmetic over published series, not a causal model.",
    notUnderstood: "That request was not recognised. No language model runs here: the guide matches a fixed vocabulary. Try one of these.",
    help: "The guide can change the date range, compare two dates, add, combine, change or remove widgets, load a view, and state the value of a series with its source. No language model runs here: it matches a fixed vocabulary.",
    marks: { line: "lines", area: "area", bars: "bars" } as Record<Mark, string>,
    transforms: {
      level: "published values",
      pct: "percent change",
      yoy: "year-over-year change",
      index: "base 100",
      diff: "absolute change",
      cumsum: "cumulative",
    } as Record<Transform, string>,
    sizes: { 1: "small size", 2: "medium size", 3: "large size", 4: "full width" } as Record<WidgetSpan, string>,
    presets: {
      overview: "Overview", reserves: "Reserves", fx: "Exchange rate", prices: "Prices", money: "Money and rates",
      fiscal: "Fiscal", activity: "Activity", external: "External sector", social: "Jobs and income", debt: "Debt",
    } as Record<PresetId, string>,
    suggestions: [
      "Add monthly inflation as bars",
      "Show the last 5 years",
      "Compare December 2023 with today",
      "Monetary base in dollars",
      "Merge wages and CPI at base 100",
      "What was the dollar on 13/12/2023?",
    ],
  },
} as const;

export function presetLabel(preset: PresetId, locale: AssistantLocale): string {
  return T[locale].presets[preset];
}

export function assistantSuggestions(locale: AssistantLocale): string[] {
  return [...T[locale].suggestions];
}

function formatValue(value: number, locale: AssistantLocale): string {
  return new Intl.NumberFormat(locale === "es" ? "es-AR" : "en-US", { maximumFractionDigits: 2 }).format(value);
}

function refTitle(index: SeriesIndex, item: SeriesRef): string {
  if ("id" in item) return index.get(item.id)?.title ?? item.id;
  if (item.label) return item.label;
  const sign = { ratio: "/", diff: "−", sum: "+", product: "×" }[item.op];
  return `${index.get(item.a)?.title ?? item.a} ${sign} ${index.get(item.b)?.title ?? item.b}`;
}

function refUnit(index: SeriesIndex, item: SeriesRef): string {
  if ("id" in item) return index.get(item.id)?.unit ?? "";
  const a = index.get(item.a)?.unit ?? "";
  const b = index.get(item.b)?.unit ?? "";
  if (item.op === "ratio") return a === b ? "ratio" : `${a} / ${b}`;
  if (item.op === "product") return `${a} × ${b}`;
  return a;
}

/** The column a reference draws: the published series, or the combination computed now. */
export function refColumn(index: SeriesIndex, item: SeriesRef): Column | null {
  if ("id" in item) return index.column(item.id) ?? null;
  const a = index.column(item.a);
  const b = index.column(item.b);
  const metaB = index.get(item.b);
  if (!a || !b || !metaB) return null;
  return combineColumns(a, b, item.op, combineLag(metaB.frequency));
}

function widgetTitle(index: SeriesIndex, widget: Pick<WidgetSpec, "title" | "series" | "kind">): string {
  if (widget.title) return widget.title;
  if (widget.series.length === 0) return widget.kind;
  return widget.series.map((item) => refTitle(index, item)).join(", ");
}

function isPesoUnit(unit: string): boolean {
  return /ars|pesos/i.test(unit) && !/usd|por/i.test(unit);
}

// ── The interpreter ────────────────────────────────────────────────────────

/** Verbs that open a new request, without accents. "mostrame" and "sacale" count too. */
const CLAUSE_VERBS =
  "(?:agrega|anadi|anade|mostra|muestra|pone|saca|quita|borra|elimina|compara|carga|junta|combina|mezcla|cambia|arma|vacia|limpia|reinicia|converti)(?:me|le|lo|la|los|las)?" +
  "|add|show|put|remove|delete|drop|compare|load|merge|combine|change|switch|clear|reset";
const CLAUSE_BREAK = new RegExp(
  `(?:\\s*[;,.]\\s+|\\s+)(?:(?:y|e|and|then|luego|despues|tambien|also|ademas)\\s+)+(?=(?:${CLAUSE_VERBS})(?![a-z0-9]))|\\s*[;,.]\\s+(?=(?:${CLAUSE_VERBS})(?![a-z0-9]))`,
);
const MAX_CLAUSES = 6;

/**
 * Splits "show the last 5 years and remove the comparison" into its requests.
 * The break is a connector or a comma followed by a verb from the list, so
 * "salarios y precios" stays one request.
 */
function clauses(raw: string): string[] {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(CLAUSE_BREAK)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * Reads a message and returns the reply with the actions to dispatch.
 *
 * A message with several requests is read one request at a time, each against
 * the panel the earlier ones leave. If any part is not understood, the message
 * is read whole instead, as before.
 */
export function assist(context: AssistantContext, message: string): AssistantReply {
  const raw = message.trim();
  if (raw.length === 0) throw new EconomyInputError("message is empty");
  if (raw.length > MAX_GUIDE_CHARS) throw new EconomyInputError(`message is longer than ${MAX_GUIDE_CHARS} characters`);
  const parts = clauses(raw);
  if (parts.length > 1 && parts.length <= MAX_CLAUSES) {
    const known = (id: string) => context.index.has(id);
    const merged: AssistantReply = { text: "", actions: [], citations: [], understood: true, suggestions: [] };
    const texts: string[] = [];
    let state = context.state;
    let complete = true;
    for (const part of parts) {
      const one = assistOne({ ...context, state }, part);
      if (!one.understood) {
        complete = false;
        break;
      }
      merged.actions.push(...one.actions);
      merged.citations.push(...one.citations);
      texts.push(one.text);
      state = applyActions(state, one.actions, known);
    }
    if (complete) return { ...merged, text: texts.join("\n") };
  }
  return assistOne(context, raw);
}

function assistOne(context: AssistantContext, raw: string): AssistantReply {
  const t = T[context.locale];
  const reply: AssistantReply = { text: "", actions: [], citations: [], understood: true, suggestions: [] };

  const { index, state, today } = context;
  const known = (id: string) => index.has(id);
  let text = normalizeText(raw);
  const lines: string[] = [];

  if (has(text, "ayuda|help|que podes hacer|que sabes hacer|what can you do|como funciona")) {
    return { ...reply, text: t.help, suggestions: [...t.suggestions] };
  }

  // 1. Simulations read their own numbers, so they go first and leave the text.
  const baseYear = /(?:ano base|base year)\s+(\d{4})/.exec(text);
  if (baseYear?.[1]) {
    reply.actions.push({ type: "addWidget", widget: { kind: "simulation", simulation: { kind: "fx-rebase", baseYear: Number(baseYear[1]) } } });
    lines.push(t.simulation);
    text = text.replace(baseYear[0], " ");
  }
  const purchasesOff = has(text, "compras?") && /cero|apag|sin compras|zero|off/.test(text);
  if (purchasesOff) {
    const date = findDates(text, today)[0];
    if (date) {
      reply.actions.push({ type: "addWidget", widget: { kind: "simulation", simulation: { kind: "reserve-purchases-off", from: date.start } } });
      lines.push(t.simulation);
      return finish(reply, lines, context);
    }
  }
  const shock = /(-?\d+(?:[.,]\d+)?)\s*%/.exec(text);
  const shockStock = /(?:stock|pesos)\s+(?:de\s+)?(\d+(?:\.\d+)?)/.exec(text);
  const shockFx = /(?<![a-z0-9])(?:a|en|at)\s+(\d+(?:\.\d+)?)(?![0-9%/-])/.exec(text);
  if (shock && shockStock && shockFx && has(text, "shock|salto|sube|devalu|tipo de cambio|dolar")) {
    reply.actions.push({
      type: "addWidget",
      widget: {
        kind: "simulation",
        simulation: {
          kind: "fx-shock-debt",
          pesoStock: Number(shockStock[1]),
          fx: Number(shockFx[1]),
          shockPct: Number((shock[1] ?? "0").replace(",", ".")),
        },
      },
    });
    lines.push(t.simulation);
    return finish(reply, lines, context);
  }

  // 2. Whole-panel requests.
  if (has(text, "reset|reinicia\\w*|restablec\\w*|volve al inicio|empeza de nuevo|start over|restore")) {
    reply.actions.push({ type: "replaceWidgets", widgets: presetWidgets("overview") }, { type: "clearCompare" });
    lines.push(t.preset(t.presets.overview));
    return finish(reply, lines, context);
  }
  if (
    has(text, "(?:borra|limpia|vacia|saca|quita|elimina|clear|remove|delete)\\w* (?:todo|todos|all|everything)(?: los widgets| el panel)?") ||
    has(text, "(?:vacia|limpia|clear|empty)\\w* (?:el |the )?(?:panel|tablero|dashboard)")
  ) {
    reply.actions.push({ type: "replaceWidgets", widgets: [] });
    lines.push(t.cleared);
    return finish(reply, lines, context);
  }
  if (has(text, "vista|tablero|view|dashboard|panel de|panel del")) {
    const found = PRESET_WORDS.find((entry) => entry.keys.some((key) => has(text, key)));
    if (found) {
      const debt = index.list("debt").filter((item) => index.has(item.id)).map((item) => item.id);
      reply.actions.push({ type: "replaceWidgets", widgets: presetWidgets(found.preset, debt) });
      lines.push(t.preset(t.presets[found.preset]));
      return finish(reply, lines, context);
    }
  }
  if (has(text, "fuentes|sources|de donde salen|where does the data")) {
    lines.push(t.sources);
    for (const source of SOURCES) lines.push(`${source.name}. ${source.license}`);
    return finish(reply, lines, context);
  }

  // 3. Dates. A comparison takes them as two points, anything else as a range.
  const wantsCompare = has(text, "compar\\w*|versus|vs|contra|frente a|against");
  const dropsCompare = has(text, "(?:saca|quita|borra|elimina|sin|remove|clear|stop)\\w* (?:la |the )?compar\\w*");
  const dates = findDates(text, today);
  // The longest name wins, so "cristina kirchner" is not read as "kirchner".
  const term = TERMS.flatMap((entry) => entry.keys.map((key) => ({ key, entry })))
    .sort((a, b) => b.key.length - a.key.length)
    .find((item) => has(text, item.key))?.entry;
  const clamp = (date: string) => (date < context.extent.from ? context.extent.from : date > context.extent.to ? context.extent.to : date);
  const everything = has(text, "todo el periodo|toda la historia|toda la serie|historia completa|maximo|todo el rango|all time|full history|max|everything");
  const question = has(text, "cuanto|cuanta|cuantos|cuantas|a cuanto|cual es|cual fue|que valor|valor de|how much|what is the|what was the|what is|what was");
  let range: { from: string; to: string } | null = null;

  if (dropsCompare) {
    reply.actions.push({ type: "clearCompare" });
    lines.push(t.compareOff);
  }
  if (!dropsCompare && wantsCompare && !question) {
    const a = clamp(dates[0]?.end ?? (term ? term.from : state.range.from));
    const b = clamp(dates[1]?.end ?? (dates[0] ? today : term ? (term.to ?? today) : state.range.to));
    const [first, second] = a <= b ? [a, b] : [b, a];
    reply.actions.push({ type: "setCompare", a: first, b: second });
    // Both points have to be on screen, so the range grows to hold them.
    const from = first < state.range.from ? first : state.range.from;
    const to = second > state.range.to ? second : state.range.to;
    if (from !== state.range.from || to !== state.range.to) reply.actions.push({ type: "setRange", from, to });
    lines.push(t.compare(first, second));
  } else if (!question) {
    const relative = relativeRange(text, today);
    if (relative) range = relative;
    else if (everything) range = { ...context.extent };
    else if (term) range = { from: term.from, to: term.to ?? today };
    else if (dates.length >= 2 && dates[0] && dates[1]) range = { from: dates[0].start, to: dates[1].end };
    else if (dates.length === 1 && dates[0]) {
      const only = dates[0];
      if (has(text, "desde|since|from|a partir de")) range = { from: only.start, to: today };
      else if (has(text, "hasta|until|up to")) range = { from: state.range.from, to: only.end };
      else if (only.start !== only.end) range = { from: only.start, to: only.end };
    }
    if (range) {
      const from = clamp(range.from);
      const to = clamp(range.to);
      if (from < to) {
        reply.actions.push({ type: "setRange", from, to });
        lines.push(t.range(from, to));
      }
    }
  }

  // 4. Series named in the message.
  const hits = findTopics(text);
  const drawable = (topic: Topic): boolean => (topic.refs ?? []).some((item) => seriesRefIds(item).every(known));
  const unavailable = hits.filter((hit) => hit.topic.unavailable && !drawable(hit.topic));
  for (const hit of unavailable) {
    const definition = DEFINITIONS.find((item) => item.id === hit.topic.unavailable);
    if (!definition) continue;
    lines.push(t.unavailable(definition.title, definition.gap ?? ""));
    const neighbours = DEFINITIONS.filter((item) => item.group === definition.group && item.seriesId && known(item.seriesId)).slice(0, 4);
    if (neighbours.length > 0) lines.push(t.neighbours);
    for (const item of neighbours) {
      if (!item.seriesId) continue;
      const cited = cite(index, item.seriesId, dayNumber(today));
      if (!cited) continue;
      reply.citations.push(cited);
      lines.push(t.valueAt(item.title, formatValue(cited.value, context.locale), cited.unit, cited.period));
    }
  }
  const presetHit = hits.find((hit) => hit.topic.preset);
  let refs: SeriesRef[] = hits.flatMap((hit) => hit.topic.refs ?? []).filter((item) => seriesRefIds(item).every(known));

  // "Brecha entre el blue y el oficial" is one ratio of the two rates named, in the order named.
  const gapHit = hits.find((hit) => hit.topic.keys[0] === "brecha");
  if (gapHit) {
    const named = hits
      .filter((hit) => hit !== gapHit)
      .sort((a, b) => a.index - b.index)
      .flatMap((hit) => hit.topic.refs ?? []);
    const [first, second] = named;
    if (named.length === 2 && first && second && "id" in first && "id" in second && known(first.id) && known(second.id)) {
      refs = [{ op: "ratio", a: first.id, b: second.id }];
    }
  }

  // "X en dólares" and "X real" are combinations of X with another series.
  if (has(text, "en dolares|in dollars|in usd|medid[oa]s? en dolares") && refs.length > 0) {
    refs = refs
      .filter((item) => !("id" in item && item.id === SERIES.wholesale))
      .map((item) =>
        "id" in item && isPesoUnit(index.get(item.id)?.unit ?? "")
          ? { op: "ratio" as const, a: item.id, b: SERIES.wholesale, label: `${refTitle(index, item)} en dólares al mayorista` }
          : item,
      );
  }
  if (has(text, "en terminos reales|deflactad\\w*|ajustad\\w* por inflacion|in real terms|deflated|inflation.adjusted") && refs.length > 0) {
    refs = refs.map((item) =>
      "id" in item && isPesoUnit(index.get(item.id)?.unit ?? "") && known(SERIES.cpi)
        ? { op: "ratio" as const, a: item.id, b: SERIES.cpi, label: `${refTitle(index, item)} / IPC` }
        : item,
    );
  }
  const operator: Array<{ pattern: string; op: "ratio" | "diff" | "sum" }> = [
    { pattern: "dividid[oa] por|dividid[oa]|sobre|divided by|over|/", op: "ratio" },
    { pattern: "menos|minus", op: "diff" },
    { pattern: "mas|plus", op: "sum" },
  ];
  const plain = refs.filter((item): item is { id: string } => "id" in item);
  let combined = false;
  if (plain.length === 2 && refs.length === 2 && plain[0] && plain[1]) {
    const [first, second] = plain;
    const named = hits.filter((hit) => hit.topic.refs);
    const between = text.slice(named[0]?.index ?? 0, named[1]?.index ?? 0);
    // "diferencia entre X e Y" names the operation before the two series.
    const prefix: Array<{ pattern: string; op: "ratio" | "diff" | "sum" }> = [
      { pattern: "diferencia entre|resta de|difference between", op: "diff" },
      { pattern: "ratio entre|relacion entre|cociente entre|cociente de|ratio of|ratio between", op: "ratio" },
      { pattern: "suma de|sum of", op: "sum" },
    ];
    const found = prefix.find((entry) => has(text, entry.pattern)) ?? operator.find((entry) => has(between, entry.pattern));
    if (found) {
      refs = [{ op: found.op, a: first.id, b: second.id }];
      combined = true;
    }
  }

  // 5. What to do with them.
  const mark: Mark | null = has(text, "barras?|columnas?|bars?") ? "bars" : has(text, "area") ? "area" : has(text, "lineas?|lines?") ? "line" : null;
  const transform: Transform | null = has(text, "interanual\\w*|yoy|year over year|year-over-year|anualizad\\w*")
    ? "yoy"
    : has(text, "base 100|indice 100|normaliz\\w*|indexad\\w*|index")
      ? "index"
      : has(text, "acumulad\\w*|cumulative")
        ? "cumsum"
        : !combined && has(text, "variacion absoluta|diferencia|absolute change")
          ? "diff"
          : has(text, "variacion|variaciones|cambio porcentual|porcentual|percent change|mom")
            ? "pct"
            : has(text, "nivel|niveles|valores originales|valores publicados|level|levels|raw")
              ? "level"
              : null;
  const span: WidgetSpan | null = has(text, "ancho completo|todo el ancho|full width|agranda\\w*|mas grande|grande|bigger|larger|wider")
    ? 4
    : has(text, "achica\\w*|mas chico|chico|pequeno|smaller|small")
      ? 1
      : has(text, "mediano|medium")
        ? 2
        : null;
  const kind: WidgetKind = has(text, "tarjeta|tarjetas|indicador|indicadores|kpi|numero|dato|stat|tile|card")
    ? "stat"
    : has(text, "tabla|table")
      ? "table"
      : "chart";

  const wantsRemove = has(text, "saca\\w*|quita\\w*|borra\\w*|elimina\\w*|remove|delete|drop");
  const wantsChange = has(text, "cambia\\w*|pasa\\w*|pone\\w*|converti\\w*|mostralo|change|switch|make|turn|set");
  const wantsMerge = has(text, "junta\\w*|combina\\w*|une|unir|uni|mezcla\\w*|merge|combine|mix|together|juntos|juntas|mismo grafico|same chart");
  // Only these words ask for a new widget when the series is already on screen.
  const explicitAdd = has(text, "agrega\\w*|suma\\w*|anadi\\w*|add|nuev[oa]|otr[oa]|new|another");
  const wantsWhy = has(text, "por que|porque|que es|que son|definicion\\w*|explica\\w*|como se calcula|why|what is|what are|define|explain|how is");

  const namedKind: WidgetKind | null = has(text, "graficos?|charts?")
    ? "chart"
    : has(text, "tarjetas?|indicador\\w*|tiles?|cards?")
      ? "stat"
      : has(text, "tablas?|tables?")
        ? "table"
        : null;
  const widgetsWith = (items: SeriesRef[]): WidgetSpec[] => {
    const keys = new Set(items.map(seriesRefKey));
    const found = state.widgets.filter((widget) => widget.series.some((item) => keys.has(seriesRefKey(item))));
    const ofKind = namedKind ? found.filter((widget) => widget.kind === namedKind) : found;
    return ofKind.length > 0 ? ofKind : found;
  };
  const allWidgets = has(text, "todo|todos|todas|all|every");

  if (question && refs.length > 0) {
    answer(reply, lines, context, refs, dates, term);
    return finish(reply, lines, context);
  }

  if (wantsWhy && (refs.length > 0 || unavailable.length > 0)) {
    for (const item of refs) {
      for (const id of seriesRefIds(item)) {
        const definition = DEFINITIONS.find((entry) => entry.seriesId === id);
        const meta = index.get(id);
        if (!meta) continue;
        lines.push(t.definition(definition?.title ?? meta.title, definition?.formula ?? meta.formula, meta.publisher));
        const cited = cite(index, id, dayNumber(today));
        if (cited) reply.citations.push(cited);
      }
    }
    return finish(reply, lines, context);
  }

  if (wantsRemove && !dropsCompare) {
    const targets = refs.length > 0 ? widgetsWith(refs) : kindTargets(text, state);
    for (const widget of targets) reply.actions.push({ type: "removeWidget", id: widget.id });
    lines.push(targets.length > 0 ? t.removed(targets.length) : t.nothingToChange);
    return finish(reply, lines, context);
  }

  if (wantsMerge && refs.length >= 2) {
    const owners = refs.map((item) => widgetsWith([item])[0]);
    const [target, source] = owners;
    if (target && source && target.id !== source.id && owners.length === 2) {
      reply.actions.push({ type: "mergeWidgets", sourceId: source.id, targetId: target.id });
      if (transform) reply.actions.push({ type: "updateWidget", id: target.id, patch: { transform } });
      lines.push(t.merged(refs.map((item) => refTitle(index, item)).join(", ")));
      return finish(reply, lines, context);
    }
    const units = new Set(refs.map((item) => refUnit(index, item)));
    const mixed = units.size > 1 && !transform;
    reply.actions.push({
      type: "addWidget",
      widget: { kind: "chart", series: refs, mark: mark ?? "line", transform: transform ?? (mixed ? "index" : "level"), span: span ?? 2 },
    });
    lines.push(t.added([refs.map((item) => refTitle(index, item)).join(", ")]));
    if (mixed) lines.push(t.together);
    return finish(reply, lines, context);
  }

  if (wantsChange && !explicitAdd && refs.length === 0 && (mark || transform || span)) {
    const targets = allWidgets ? state.widgets.filter((item) => item.kind === "chart") : kindTargets(text, state);
    const patch = { ...(mark ? { mark } : {}), ...(transform ? { transform } : {}), ...(span ? { span } : {}) };
    for (const widget of targets) reply.actions.push({ type: "updateWidget", id: widget.id, patch });
    const what = [mark ? t.marks[mark] : "", transform ? t.transforms[transform] : "", span ? t.sizes[span] : ""].filter(Boolean).join(", ");
    lines.push(targets.length > 0 ? t.updated(targets.length, what) : t.nothingToChange);
    return finish(reply, lines, context);
  }

  if (presetHit?.topic.preset && refs.length === 0) {
    const debt = index.list("debt").filter((item) => index.has(item.id)).map((item) => item.id);
    reply.actions.push({ type: "replaceWidgets", widgets: presetWidgets(presetHit.topic.preset, debt) });
    lines.push(t.preset(t.presets[presetHit.topic.preset]));
    return finish(reply, lines, context);
  }

  if (refs.length > 0) {
    // A change request about a series that is already on screen edits that widget.
    const existing = widgetsWith(refs);
    if ((mark || transform || span) && existing.length > 0 && !explicitAdd) {
      const patch = { ...(mark ? { mark } : {}), ...(transform ? { transform } : {}), ...(span ? { span } : {}) };
      for (const widget of existing) reply.actions.push({ type: "updateWidget", id: widget.id, patch });
      const what = [mark ? t.marks[mark] : "", transform ? t.transforms[transform] : "", span ? t.sizes[span] : ""].filter(Boolean).join(", ");
      lines.push(t.updated(existing.length, what));
      return finish(reply, lines, context);
    }
    // "Inflación desde 2020" with inflation already drawn only moves the timeline.
    const drawn = refs.every((item) => state.widgets.some((widget) => widget.kind === kind && widget.series.some((other) => seriesRefKey(other) === seriesRefKey(item))));
    if (drawn && !explicitAdd && !mark && !transform && !span) {
      lines.push(t.already(refs.map((item) => refTitle(index, item)).join(", ")));
      return finish(reply, lines, context);
    }
    const topicTransform = hits.find((hit) => hit.topic.transform)?.topic.transform;
    const drafts: WidgetDraft[] =
      kind === "table"
        ? [{ kind: "table", series: refs, transform: transform ?? "level", span: span ?? 2 }]
        : refs.map((item) => ({
            kind,
            series: [item],
            mark: mark ?? "line",
            transform: transform ?? topicTransform ?? "level",
            ...(span ? { span } : {}),
          }));
    for (const widget of drafts) reply.actions.push({ type: "addWidget", widget });
    lines.push(t.added(drafts.map((draft) => (draft.series ?? []).map((item) => refTitle(index, item)).join(", "))));
    for (const item of refs) {
      const cited = "id" in item ? cite(index, item.id, dayNumber(today)) : null;
      if (cited) reply.citations.push(cited);
    }
    return finish(reply, lines, context);
  }

  if ((mark || transform || span) && allWidgets) {
    const targets = state.widgets.filter((item) => item.kind === "chart");
    const patch = { ...(mark ? { mark } : {}), ...(transform ? { transform } : {}), ...(span ? { span } : {}) };
    for (const widget of targets) reply.actions.push({ type: "updateWidget", id: widget.id, patch });
    const what = [mark ? t.marks[mark] : "", transform ? t.transforms[transform] : "", span ? t.sizes[span] : ""].filter(Boolean).join(", ");
    lines.push(targets.length > 0 ? t.updated(targets.length, what) : t.nothingToChange);
    return finish(reply, lines, context);
  }

  // Last resort: a message that names nothing else but reads like a series title.
  if (lines.length === 0 && reply.actions.length === 0 && unavailable.length === 0) {
    const guess = fuzzySeries(text, index);
    if (guess.length > 0) {
      reply.actions.push({ type: "addWidget", widget: { kind, series: guess, mark: mark ?? "line", transform: transform ?? "level" } });
      lines.push(t.added(guess.map((item) => refTitle(index, item))));
    }
  }

  return finish(reply, lines, context);
}

function kindTargets(text: string, state: DashboardState): WidgetSpec[] {
  const byKind: Array<{ pattern: string; kind: WidgetKind }> = [
    { pattern: "puente|cascada|bridge|waterfall", kind: "bridge" },
    { pattern: "flujos|flows", kind: "flows" },
    { pattern: "definicion\\w*|definitions?", kind: "definitions" },
    { pattern: "simulacion\\w*|simulations?", kind: "simulation" },
    { pattern: "fuentes|sources", kind: "sources" },
    { pattern: "tablas?|tables?", kind: "table" },
    { pattern: "tarjetas?|indicador\\w*|tiles?|cards?|stats?", kind: "stat" },
  ];
  for (const entry of byKind) {
    if (has(text, entry.pattern)) return state.widgets.filter((item) => item.kind === entry.kind);
  }
  if (has(text, "ultimo|ultima|last")) return state.widgets.slice(-1);
  if (has(text, "primero|primera|first")) return state.widgets.slice(0, 1);
  return [];
}

function cite(index: SeriesIndex, id: string, day: number): Citation | null {
  const meta = index.get(id);
  const found = index.at(id, day);
  if (!meta || !found) return null;
  return {
    seriesId: id,
    title: meta.title,
    publisher: meta.publisher,
    period: isoDay(found.day),
    vintage: index.vintage,
    value: found.value,
    unit: meta.unit,
  };
}

function answer(
  reply: AssistantReply,
  lines: string[],
  context: AssistantContext,
  refs: SeriesRef[],
  dates: DateHit[],
  term: (typeof TERMS)[number] | undefined,
): void {
  const { index, locale, today } = context;
  const t = T[locale];
  const span =
    dates.length >= 2 && dates[0] && dates[1]
      ? { from: dates[0].end, to: dates[1].end }
      : term
        ? { from: term.from, to: term.to ?? today }
        : null;
  for (const item of refs.slice(0, 4)) {
    const column = refColumn(index, item);
    const title = refTitle(index, item);
    const unit = refUnit(index, item);
    if (!column) continue;
    if (span) {
      const a = valueAt(column, dayNumber(span.from));
      const b = valueAt(column, dayNumber(span.to));
      if (!a || !b) {
        lines.push(t.noData(title));
        continue;
      }
      const pct = a.value !== 0 ? `${formatValue((b.value / a.value - 1) * 100, locale)}%` : "";
      lines.push(
        t.change(title, `${formatValue(a.value, locale)} ${unit}`, formatValue(b.value, locale), isoDay(a.day), isoDay(b.day), formatValue(b.value - a.value, locale), pct),
      );
    } else {
      const day = dayNumber(dates[0]?.end ?? today);
      const found = valueAt(column, day);
      // A window keeps "the last observation before" from reaching back years.
      if (!found || sliceColumn(column, day - 400, day).days.length === 0) {
        lines.push(t.noData(title));
        continue;
      }
      lines.push(t.valueAt(title, formatValue(found.value, locale), unit, isoDay(found.day)));
    }
    for (const id of seriesRefIds(item)) {
      const cited = cite(index, id, dayNumber(span?.to ?? dates[0]?.end ?? today));
      if (cited) reply.citations.push(cited);
    }
  }
}

function finish(reply: AssistantReply, lines: string[], context: AssistantContext): AssistantReply {
  if (lines.length === 0 && reply.actions.length === 0) {
    return { ...reply, understood: false, text: T[context.locale].notUnderstood, suggestions: [...T[context.locale].suggestions] };
  }
  const seen = new Set<string>();
  const citations = reply.citations.filter((item) => {
    const key = `${item.seriesId}|${item.period}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  // A reply that shows or draws a number no public body publishes says so in its text.
  const drafts = reply.actions.flatMap((action) =>
    action.type === "addWidget" ? [action.widget] : action.type === "replaceWidgets" ? action.widgets : [],
  );
  const ids = new Set([...citations.map((item) => item.seriesId), ...drafts.flatMap((draft) => (draft.series ?? []).flatMap(seriesRefIds))]);
  const unofficial = [...ids]
    .map((id) => context.index.get(id))
    .filter((meta): meta is SeriesMeta => meta != null && isUnofficialSeries(meta))
    .map((meta) => meta.title);
  const text = unofficial.length > 0 ? [...lines, T[context.locale].unofficial(unofficial.join(", "))] : lines;
  return { ...reply, citations, text: text.join("\n") };
}

export { PRESET_IDS, refTitle, refUnit, widgetTitle };
