import { FLOW_IDS, MARKS, TRANSFORMS, type FlowId, type Mark, type Transform } from "./dashboard.js";
import { POLICY_EVENTS } from "./events.js";
import { EconomyInputError } from "./validate.js";
import { MAX_GUIDE_CHARS } from "./types.js";

/**
 * The questions the guide puts to a decision model about one chat message, and
 * how it reads the answers.
 *
 * A decision model (Workers AI `@cf/cloudflare/clef-2`) writes nothing. It gets
 * a state and a list of typed questions, and returns a probability for each
 * option this file defines. So a message can move those probabilities and
 * nothing else: it cannot name a series, a date or an action that is not listed
 * here. Dates, lags and windows are still read by the guide's own parser, and
 * the actions are still built and checked by the guide and the reducer.
 */

export const DECISION_MODEL = "@cf/cloudflare/clef-2";
export const DECISION_SELECTOR = "clef-2";
/** The API takes 64 questions a request. The series go in batches below that. */
export const SERIES_PER_REQUEST = 56;

export const DECISION_KINDS = [
  "chart",
  "stat",
  "table",
  "scatter",
  "correlation",
  "cross",
  "event",
  "regression",
  "heatmap",
  "auctions",
  "maturities",
  "flow",
  "bridge",
  "flows",
  "definitions",
  "simulation",
  "sources",
  "range",
  "compare",
  "answer",
  "define",
  "edit",
  "other",
] as const;
export type DecisionKind = (typeof DECISION_KINDS)[number];

export interface DecisionSeries {
  id: string;
  title: string;
  unit: string;
  frequency: string;
  /** The area the series belongs to ("debt", "fiscal"). Series of one group are asked about together. */
  group?: string;
}

interface NoulQuestion {
  type: "noul";
  instructions: string;
}
interface ChoiceQuestion {
  type: "choice";
  instructions: string;
  criteria: Record<string, string>;
}
export interface DecisionRequest {
  model: typeof DECISION_SELECTOR;
  state: { request: string; context: string };
  questions: Record<string, NoulQuestion | ChoiceQuestion>;
}

/** The probabilities the model gave, keyed by the names this file knows. Nothing else of the reply is kept. */
export interface DecisionAnswers {
  kind: Partial<Record<DecisionKind, number>>;
  mark: Partial<Record<Mark | "unspecified", number>>;
  transform: Partial<Record<Transform | "unspecified", number>>;
  flow: Partial<Record<FlowId | "none", number>>;
  /** How many series the message names: "0" to "5", or "6" for six or more. */
  count: Record<string, number>;
  /** Probability that several series are meant to share one chart. */
  together: number;
  /** Event id to probability, with "none". */
  event: Record<string, number>;
  /**
   * Series id to how sure the model is that the message asks for it. Under "each" it is the
   * probability of a yes. Under "families" it is the share the series got among its family.
   */
  series: Record<string, number>;
  plan: DecisionPlan;
  inputTokens: number;
}

const CONTEXT =
  "A visitor typed this request in the chat of a dashboard of Argentine economic data series. The request is in Spanish (often colloquial rioplatense) or in English. The dashboard can draw series, cross them, read them around dated policy measures, show Treasury auctions and money-route diagrams, and move its timeline.";

const KIND_CRITERIA: Record<DecisionKind, string> = {
  chart:
    "Draw one or more data series over time as a line, bar, area or stacked chart. Also the default when the visitor asks to see, show, add, plot or compare series and names no other kind of widget.",
  stat: "Put a tile on the panel with only the latest value of a series: a number card, KPI, 'tarjeta', 'recuadro', 'solo el número', 'a cuánto está hoy'.",
  table: "Show the values of the series in a table.",
  scatter: "A scatter plot of two series against each other: 'dispersión', 'nube de puntos', 'uno contra el otro'.",
  correlation: "Measure how much two or more series move together: a correlation, a correlation matrix, 'se mueven juntos'.",
  cross: "Cross or relate two series ('cruzá X con Y', 'X cruzado con Y', one against another with a lag) without naming a scatter plot or a correlation.",
  event:
    "Read series before and after, or around, a dated policy measure or event: 'antes y después', 'cuando se abrió el cepo', 'cómo afectó', 'qué pasó con X después de Y', 'alrededor de'.",
  regression: "A regression: one series explained by one or more others ('regresión de X contra Y y Z', 'cuánto explica Y a X', 'regress X on Y'). Not a correlation, which explains neither.",
  heatmap: "A heat map or seasonality calendar of one series: 'mapa de calor', 'estacionalidad'.",
  auctions: "The Treasury debt auctions: placements, rollover, refinancing, rates of the auctions, new debt ('licitaciones').",
  maturities:
    "The maturity schedule of the public debt, year by year: how much capital and interest falls due each year, in which currency and by which instrument ('perfil de vencimientos', 'cuánto vence en 2027', 'cuántos intereses paga la deuda por año', 'calendario de pagos de la deuda'). Not the auctions, and not a series of the debt stock.",
  flow: "A money-route or flow diagram: where the money comes from and where it goes, what moved the reserves or the monetary base, how the Treasury is financed.",
  bridge: "The reserves bridge: from gross international reserves down to what is left, taking out each liability line by line ('puente de reservas', 'cascada de reservas', 'de reservas brutas a netas').",
  flows: "Purchases against the stock: how much the Central Bank bought in the period against how much its reserves changed ('compras frente al stock', 'cuánto de lo que compró quedó en reservas'). Not a route diagram.",
  definitions: "Put a widget on the panel with the definitions of a subject, each with its formula and number ('definiciones de reservas', 'glosario de deuda'). Not a question about what one thing is.",
  simulation: "A what-if calculation: reserves had the Central Bank stopped buying on a date, the exchange rate rebased to a year, or a jump of the exchange rate over a stock of peso debt ('simulá', 'qué habría pasado si', 'año base 2015').",
  sources: "Put a widget on the panel with the list of data sources and their licenses ('agregá las fuentes'). Not a question about where one figure comes from.",
  range: "Only move the period shown on the timeline (last N years, since a date, a president's term) and name no series.",
  compare: "Compare two to four dates or moments on the timeline with each other ('compará diciembre 2023 con hoy', 'compará 2015, 2019 y 2023').",
  answer: "A question about one value at a moment, to be answered in text and not with a widget: 'cuánto valía', 'a cuánto cerró', 'what was'.",
  define: "Explain what a series or a concept is, or how it is calculated.",
  edit: "Change, restyle, resize, merge or remove widgets that are already on the panel, load a preset view, clear or reset the panel, or ask for help.",
  other: "None of the above.",
};

const MARK_CRITERIA: Record<Mark | "unspecified", string> = {
  line: "The request asks for lines.",
  bars: "The request asks for bars or columns.",
  area: "The request asks for an area chart.",
  stack: "The request asks for stacked bars, or for the parts that add up to a total shown stacked.",
  unspecified: "The request does not say how to draw it.",
};

const TRANSFORM_CRITERIA: Record<Transform | "unspecified", string> = {
  level: "The values as published, explicitly asked for ('en niveles', 'valores originales').",
  pct: "Percent change from the previous period ('variación mensual', 'cambio porcentual').",
  yoy: "Year-over-year change ('interanual', 'contra el mismo mes del año anterior').",
  index: "Rebased to 100 at a common date so series of different units compare ('base 100', 'indexado').",
  diff: "Absolute change from the previous period.",
  cumsum: "Cumulative sum ('acumulado').",
  unspecified: "The request does not ask for any of these readings.",
};

const FLOW_CRITERIA: Record<FlowId | "none", string> = {
  reserves: "What moved the Central Bank's international reserves.",
  "monetary-base": "Where the pesos of the monetary base come from: what explains money creation.",
  fiscal: "Where the Treasury's revenue comes from and what it is spent on.",
  debt: "How the Treasury finances itself: borrowing, repayments, where the debt comes from and goes.",
  circuit: "The whole map of money between the Treasury, the central bank, the reserves and the creditors, followed across more than one step: 'el circuito del dinero', 'mapa del dinero', 'cómo circula la plata entre el Tesoro y el BCRA'.",
  none: "The request asks for no money-route diagram.",
};

const COUNT_OPTIONS = ["0", "1", "2", "3", "4", "5", "6"];

/** "each": a yes/no per series. "families": one which-of-these per family of series. */
export type DecisionPlan = "each" | "families";
const FAMILY_SIZE = 40;

/** The catalog in families: series of one group and source together, in pieces of at most `FAMILY_SIZE`. */
function familyChunks(catalog: DecisionSeries[]): Array<Array<{ item: DecisionSeries; position: number }>> {
  const families = new Map<string, Array<{ item: DecisionSeries; position: number }>>();
  catalog.forEach((item, position) => {
    const key = item.group ?? "";
    const family = families.get(key) ?? [];
    family.push({ item, position });
    families.set(key, family);
  });
  const chunks: Array<Array<{ item: DecisionSeries; position: number }>> = [];
  for (const family of families.values()) {
    const pieces = Math.ceil(family.length / FAMILY_SIZE);
    const size = Math.ceil(family.length / pieces);
    for (let from = 0; from < family.length; from += size) chunks.push(family.slice(from, from + size));
  }
  return chunks;
}

function checkMessage(message: string): string {
  const text = message.trim();
  if (text.length === 0) throw new EconomyInputError("message is empty");
  if (text.length > MAX_GUIDE_CHARS) throw new EconomyInputError(`message is longer than ${MAX_GUIDE_CHARS} characters`);
  return text;
}

/** The arithmetic between series a request can ask for. The guide builds the account, with the series it resolved. */
export const ACCOUNT_KINDS = ["none", "difference", "ratio", "share", "sum", "product", "real", "dollars", "average"] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

const ACCOUNT_CRITERIA: Record<AccountKind, string> = {
  none: "No arithmetic between series: the request asks to draw, list, compare, cross or read series as they are published, each as its own line or value. Also when it asks for two series side by side or one against the other.",
  difference: "One series minus another, as one computed line: 'X menos Y', 'X sin contar Y', 'X neto de Y', 'restale Y', 'the gap between X and Y in its units'.",
  ratio: "One series divided by another, as one computed line: 'X dividido por Y', 'X sobre Y', 'X / Y', 'cuántos Y hacen falta para un X', 'X medido en Y'.",
  share: "One series as a share or percentage of another, as one computed line: 'X como porcentaje de Y', 'qué parte de Y es X', 'cuánto pesa X en Y', 'la participación de X en Y'.",
  sum: "Several series added up into a single total line: 'la suma de X, Y y Z', 'X más Y', 'sumados', 'todo junto en un solo número'.",
  product: "One series multiplied by another, as one computed line.",
  real: "A series in pesos adjusted for inflation, as one computed line: 'en términos reales', 'descontando la inflación', 'a precios constantes', 'deflactado', 'poder de compra'.",
  dollars: "A series in pesos converted into dollars at an exchange rate, as one computed line: 'en dólares', 'pasado a dólares', 'medido en dólares al blue', 'cuántos dólares son'.",
  average: "A moving average or a rolling sum of one series over several periods: 'promedio móvil de 3 meses', 'acumulado de 12 meses'.",
};

/**
 * A statistic a request can ask for over the series, or the account, it names.
 * The model says which one; the guide writes it with the functions of
 * `formula.ts` over whatever the request resolved to, so a statistic and an
 * account compose ("la volatilidad de la brecha").
 */
export const STATISTIC_KINDS = ["none", "volatility", "zscore", "moving-correlation", "beta", "trend", "detrended", "residual", "regression", "projection"] as const;
export type StatisticKind = (typeof STATISTIC_KINDS)[number];

const STATISTIC_CRITERIA: Record<StatisticKind, string> = {
  none: "No statistic: the request asks to draw, list, compare, cross, correlate once, or do arithmetic between series. A plain correlation or a scatter of two series over the whole range is this option.",
  volatility: "How much a series moves around: 'volatilidad de X', 'desvío estándar de X', 'qué tan volátil es X', 'how volatile is X'.",
  zscore: "How far a series is from its own average, measured in standard deviations: 'z-score de X', 'a cuántos desvíos de su promedio está X', 'qué tan lejos de lo normal está X'.",
  "moving-correlation": "The correlation between two series computed over a moving window, to see how it changed in time: 'correlación móvil entre X e Y', 'cómo cambió la correlación entre X e Y', 'rolling correlation'.",
  beta: "The sensitivity of one series to another, as a slope over a moving window: 'beta de X contra Y', 'cuánto se mueve X por cada punto de Y', 'sensibilidad de X a Y'.",
  trend: "The straight trend line of a series, drawn with it: 'la tendencia de X', 'línea de tendencia', 'trend line of X'.",
  detrended: "A series measured against its own trend: 'X respecto de su tendencia', 'desvío de X contra la tendencia', 'X sin la tendencia', 'the cycle of X'.",
  residual: "What is left of one series after taking out the part other series explain: 'X sin el efecto de Y', 'X neto del efecto de Y', 'X controlando por Y', 'the residual of X on Y'.",
  regression: "A fitted equation explaining one series with one or more others: 'regresión de X contra Y y Z', 'cuánto de X explican Y y Z', 'explicá X con Y y Z', 'modelo de X en función de Y'.",
  projection: "Extending a series forward in time past its last datum: 'proyectá X 6 meses', 'hacia dónde va X', 'si sigue así dónde termina', 'extrapolate X'.",
};

/**
 * One operation applied to a series, or to an account between series, before a
 * statistic or a chart reads it. A request can stack them ("media móvil de 3
 * meses de la variación interanual de X"): the model says which goes first and
 * which goes on top, and the guide writes the nested formula.
 */
export const LAYER_KINDS = ["none", "moving-average", "rolling-sum", "yoy", "change", "points", "log", "lag", "cumulative"] as const;
export type LayerKind = (typeof LAYER_KINDS)[number];

const LAYER_CRITERIA: Record<LayerKind, string> = {
  none: "No such operation: the series is read as published, or only a statistic (volatility, z-score, correlation, regression, trend) or arithmetic between series is asked.",
  "moving-average": "A moving average that smooths the series: 'promedio móvil', 'media móvil de 3 meses', 'suavizado', 'moving average', 'smoothed'.",
  "rolling-sum": "A sum over a moving window of a stated length: 'acumulado de 12 meses', 'suma móvil de 4 trimestres', '12-month rolling sum', 'trailing twelve months'.",
  yoy: "The change against the same period a year before: 'variación interanual', 'interanual', 'contra el año anterior', 'year over year', 'yoy'.",
  change: "The percent change against the period before: 'variación mensual', 'variación diaria', 'cambio porcentual', 'month over month', 'percent change', 'returns'.",
  points: "The change against the period before in the series' own units, not in percent: 'variación absoluta', 'diferencia mensual', 'cambio en puntos', 'first difference'.",
  log: "The logarithm of the series: 'logaritmo de X', 'en logaritmos', 'log of X'.",
  lag: "The series shifted in time by a stated number of periods: 'rezagada 3 meses', 'con 2 trimestres de rezago', 'lagged 3 months'.",
  cumulative: "A running total from the start of the range, with no window length: 'acumulado', 'suma acumulada', 'cumulative'.",
};

/** A place in a message where a new request might start: the words on each side of a comma or a connector. */
export interface StepStart {
  before: string;
  after: string;
}
/** At most this many places are asked about. A message of 500 characters rarely has more. */
export const MAX_STEP_STARTS = 14;

/** What the model said about the shape of a message: where its requests start, and which account it asks for. */
export interface ShapeAnswers {
  /** For each place asked about, in order, the probability that a new request starts there. */
  cuts: number[];
  account: Partial<Record<AccountKind, number>>;
  /** Absent in a reply from a route that does not ask it yet. */
  statistic?: Partial<Record<StatisticKind, number>>;
  /** The operation applied first to what the request names, and the one applied on top of it. Absent from a route that does not ask it yet. */
  inner?: Partial<Record<LayerKind, number>>;
  outer?: Partial<Record<LayerKind, number>>;
  inputTokens: number;
}

/**
 * One small request about the shape of a message: for each comma or connector,
 * whether a new request starts there, and which arithmetic between series it
 * asks for. It costs a few questions, against one per series for the other
 * requests, so the page asks it first and then asks about each part.
 */
export function shapeRequest(message: string, starts: StepStart[]): DecisionRequest {
  const questions: DecisionRequest["questions"] = {
    account: { type: "choice", instructions: "Which arithmetic between data series does the request ask for, if any?", criteria: ACCOUNT_CRITERIA },
    statistic: { type: "choice", instructions: "Which statistic over data series does the request ask for, if any?", criteria: STATISTIC_CRITERIA },
    inner: {
      type: "choice",
      instructions: "Before any statistic, which operation does the request apply FIRST to the data series it names (or to the arithmetic between them), if any? When the request stacks two operations, this is the one closest to the series: in 'media móvil de la variación interanual de X' it is the year-over-year change.",
      criteria: LAYER_CRITERIA,
    },
    outer: {
      type: "choice",
      instructions: "Does the request apply a SECOND operation on top of that first one, and which? In 'media móvil de la variación interanual de X' it is the moving average. Answer none when the request applies one operation or no operation.",
      criteria: LAYER_CRITERIA,
    },
  };
  starts.slice(0, MAX_STEP_STARTS).forEach((start, position) => {
    questions[`c${position}`] = {
      type: "noul",
      instructions:
        `A message can hold several requests, one after another, each for its own widget or action. In this message, does a new and separate request start at the words "${start.after}", which come right after "${start.before}"? ` +
        "Answer no when those words go on naming series for the same widget (a list of series), give a detail of the same request (a date, a style, a condition), or finish it.",
    };
  });
  return { model: DECISION_SELECTOR, state: { request: checkMessage(message), context: CONTEXT }, questions };
}

/** Reads the reply to `shapeRequest`. Anything that is not a probability for a question it asked is dropped. */
export function readShape(reply: unknown, starts: number): ShapeAnswers {
  const answers = isRecord(reply) && isRecord(reply.answers) ? reply.answers : {};
  const cuts: number[] = [];
  for (let position = 0; position < Math.min(starts, MAX_STEP_STARTS); position += 1) {
    const answer = answers[`c${position}`];
    cuts.push(isRecord(answer) ? probability(answer.noul) : 0);
  }
  const used = isRecord(reply) && isRecord(reply.usage) ? reply.usage.input_tokens : 0;
  return {
    cuts,
    account: choice(answers, "account", ACCOUNT_KINDS),
    statistic: choice(answers, "statistic", STATISTIC_KINDS),
    inner: choice(answers, "inner", LAYER_KINDS),
    outer: choice(answers, "outer", LAYER_KINDS),
    inputTokens: typeof used === "number" && Number.isFinite(used) ? used : 0,
  };
}

/** Checks a shape that came over the network before the guide reads it. */
export function shapeFromUnknown(value: unknown): ShapeAnswers | null {
  if (!isRecord(value) || !Array.isArray(value.cuts) || value.cuts.length > MAX_STEP_STARTS) return null;
  const account: Partial<Record<AccountKind, number>> = {};
  if (isRecord(value.account)) {
    for (const key of ACCOUNT_KINDS) {
      const item = value.account[key];
      if (typeof item === "number" && Number.isFinite(item)) account[key] = probability(item);
    }
  }
  const statistic: Partial<Record<StatisticKind, number>> = {};
  if (isRecord(value.statistic)) {
    for (const key of STATISTIC_KINDS) {
      const item = value.statistic[key];
      if (typeof item === "number" && Number.isFinite(item)) statistic[key] = probability(item);
    }
  }
  const layer = (given: unknown): Partial<Record<LayerKind, number>> => {
    const read: Partial<Record<LayerKind, number>> = {};
    if (!isRecord(given)) return read;
    for (const key of LAYER_KINDS) {
      const item = given[key];
      if (typeof item === "number" && Number.isFinite(item)) read[key] = probability(item);
    }
    return read;
  };
  return {
    cuts: value.cuts.map((item) => probability(item)),
    account,
    statistic,
    inner: layer(value.inner),
    outer: layer(value.outer),
    inputTokens: typeof value.inputTokens === "number" && Number.isFinite(value.inputTokens) ? value.inputTokens : 0,
  };
}

/**
 * The requests to send for one message: one about what it asks for, and the
 * series of the catalog in batches, each with a yes/no question per series.
 * The whole catalog is asked, not a shortlist picked by words, because a
 * request often names a series with none of the words of its title.
 *
 * `whole` is the message this request is one part of, when the message holds
 * several: "el de desempleo" only says what it asks for next to the request
 * before it. It goes to the questions about what is asked, not to the ones
 * about which series, so a part is not given the series of its neighbours.
 */
export function decisionRequests(message: string, catalog: DecisionSeries[], plan: DecisionPlan = "each", whole?: string): DecisionRequest[] {
  const request = checkMessage(message);
  const around = whole && checkMessage(whole) !== request ? ` This request is one part of a longer message: "${checkMessage(whole)}". Answer about this part alone, reading what it leaves unsaid from the rest of the message.` : "";
  const state = { request, context: `${CONTEXT}${around}` };
  const events: Record<string, string> = { none: "The request refers to no dated measure or event of this list." };
  POLICY_EVENTS.forEach((event, position) => {
    events[`e${position}`] = `${event.date}: ${event.es}`;
  });
  const intent: DecisionRequest = {
    model: DECISION_SELECTOR,
    state,
    questions: {
      kind: { type: "choice", instructions: "Which one of these does the request ask the dashboard to do?", criteria: KIND_CRITERIA },
      mark: { type: "choice", instructions: "How does the request ask to draw the chart?", criteria: MARK_CRITERIA },
      transform: { type: "choice", instructions: "Which reading of the values does the request ask for?", criteria: TRANSFORM_CRITERIA },
      flow: { type: "choice", instructions: "Which money-route diagram does the request ask for?", criteria: FLOW_CRITERIA },
      count: {
        type: "choice",
        instructions: "How many different data series does the request name or describe?",
        criteria: Object.fromEntries(COUNT_OPTIONS.map((item) => [item, item === "6" ? "Six or more series." : `${item} series.`])),
      },
      together: { type: "noul", instructions: "Does the request ask to see several series together in one and the same chart, as opposed to a chart for each?" },
      event: { type: "choice", instructions: "Which dated policy measure or event does the request refer to, if any?", criteria: events },
    },
  };
  if (plan === "families") {
    // One question per family of series: which of these, if any. A question is billed about the same
    // whatever it asks, so twelve of these cost a fraction of one yes/no per series.
    familyChunks(catalog).forEach((chunk, position) => {
      const criteria: Record<string, string> = { none: "The request asks for none of these series." };
      for (const entry of chunk) criteria[`s${entry.position}`] = `${entry.item.title} (${entry.item.unit}, ${FREQUENCY_WORDS[entry.item.frequency] ?? entry.item.frequency})`;
      intent.questions[`f${position}`] = {
        type: "choice",
        instructions: "Which of these data series does the request ask for, named by its title or described in other words?",
        criteria,
      };
    });
    return [intent];
  }
  // The model is billed for the state once per question, so the series questions get the request alone.
  const lean = { request: state.request, context: "A request typed in the chat of a dashboard of Argentine economic data." };
  const batches: DecisionRequest[] = [];
  for (let from = 0; from < catalog.length; from += SERIES_PER_REQUEST) {
    const questions: DecisionRequest["questions"] = {};
    catalog.slice(from, from + SERIES_PER_REQUEST).forEach((item, offset) => {
      questions[`s${from + offset}`] = {
        type: "noul",
        instructions: `Does the request ask for this data series, by name or in other words? "${item.title}" (${item.unit}, ${FREQUENCY_WORDS[item.frequency] ?? item.frequency}).`,
      };
    });
    batches.push({ model: DECISION_SELECTOR, state: lean, questions });
  }
  return [intent, ...batches];
}

const FREQUENCY_WORDS: Record<string, string> = { D: "daily", M: "monthly", Q: "quarterly", S: "half-yearly", A: "yearly" };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const probability = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0);

function choice<K extends string>(answers: Record<string, unknown>, id: string, allowed: readonly K[]): Partial<Record<K, number>> {
  const answer = answers[id];
  const given = isRecord(answer) && isRecord(answer.probabilities) ? answer.probabilities : {};
  const out: Partial<Record<K, number>> = {};
  for (const key of allowed) if (key in given) out[key] = probability(given[key]);
  return out;
}

/**
 * Reads the replies to `decisionRequests`, in the same order. Only the options
 * this file asked about are kept, and a reply that is not shaped like an answer
 * counts as no answer, so nothing a model returns reaches the guide as text.
 */
export function readDecision(replies: unknown[], catalog: DecisionSeries[]): DecisionAnswers {
  const answersOf = (reply: unknown): Record<string, unknown> => (isRecord(reply) && isRecord(reply.answers) ? reply.answers : {});
  const first = answersOf(replies[0]);
  const eventGiven = choice(first, "event", ["none", ...POLICY_EVENTS.map((_, position) => `e${position}`)]);
  const event: Record<string, number> = {};
  for (const [key, value] of Object.entries(eventGiven)) {
    const id = key === "none" ? "none" : POLICY_EVENTS[Number(key.slice(1))]?.id;
    if (id && value != null) event[id] = value;
  }
  const series: Record<string, number> = {};
  // Family questions: the share each series got among the ones it was listed with.
  for (const [key, answer] of Object.entries(first)) {
    if (!/^f\d+$/.test(key) || !isRecord(answer) || !isRecord(answer.probabilities)) continue;
    for (const [option, value] of Object.entries(answer.probabilities)) {
      const item = /^s\d+$/.test(option) ? catalog[Number(option.slice(1))] : undefined;
      if (item) series[item.id] = probability(value);
    }
  }
  for (const reply of replies.slice(1)) {
    for (const [key, answer] of Object.entries(answersOf(reply))) {
      const item = /^s\d+$/.test(key) ? catalog[Number(key.slice(1))] : undefined;
      if (item && isRecord(answer)) series[item.id] = probability(answer.noul);
    }
  }
  const together = first.together;
  let inputTokens = 0;
  for (const reply of replies) {
    const used = isRecord(reply) && isRecord(reply.usage) ? reply.usage.input_tokens : 0;
    if (typeof used === "number" && Number.isFinite(used)) inputTokens += used;
  }
  return {
    kind: choice(first, "kind", DECISION_KINDS),
    mark: choice(first, "mark", [...MARKS, "unspecified"] as const),
    transform: choice(first, "transform", [...TRANSFORMS, "unspecified"] as const),
    flow: choice(first, "flow", [...FLOW_IDS, "none"] as const),
    count: choice(first, "count", COUNT_OPTIONS) as Record<string, number>,
    together: isRecord(together) ? probability(together.noul) : 0,
    event,
    series,
    plan: Object.keys(first).some((key) => /^f\d+$/.test(key)) ? "families" : "each",
    inputTokens,
  };
}

/** Checks a decision that came over the network before the guide reads it. Unknown keys and non-numbers are dropped. */
export function decisionFromUnknown(value: unknown): DecisionAnswers | null {
  if (!isRecord(value)) return null;
  const numbers = (input: unknown, allowed?: readonly string[]): Record<string, number> => {
    const out: Record<string, number> = {};
    if (!isRecord(input)) return out;
    for (const [key, item] of Object.entries(input)) {
      if (typeof item !== "number" || !Number.isFinite(item) || (allowed && !allowed.includes(key))) continue;
      out[key] = probability(item);
    }
    return out;
  };
  const kind = numbers(value.kind, DECISION_KINDS);
  if (Object.keys(kind).length === 0) return null;
  return {
    kind,
    mark: numbers(value.mark, [...MARKS, "unspecified"]),
    transform: numbers(value.transform, [...TRANSFORMS, "unspecified"]),
    flow: numbers(value.flow, [...FLOW_IDS, "none"]),
    count: numbers(value.count, COUNT_OPTIONS),
    together: probability(value.together),
    event: numbers(value.event),
    series: numbers(value.series),
    plan: value.plan === "families" ? "families" : "each",
    inputTokens: typeof value.inputTokens === "number" && Number.isFinite(value.inputTokens) ? value.inputTokens : 0,
  };
}

/** The option with the highest probability, when it reaches `floor`. */
export function top<K extends string>(probabilities: Partial<Record<K, number>>, floor = 0): { key: K; p: number } | null {
  let best: { key: K; p: number } | null = null;
  for (const key of Object.keys(probabilities) as K[]) {
    const p = probabilities[key] ?? 0;
    if (!best || p > best.p) best = { key, p };
  }
  return best && best.p >= floor ? best : null;
}
