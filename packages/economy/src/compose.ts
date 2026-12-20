import { MAX_PERIODS, parseFormula } from "./formula.js";

/**
 * Reads a request that stacks operations over series, to any depth, and writes it in the panel's formula notation:
 * "la raíz cuadrada de la suma móvil de 21 días del cuadrado de los retornos del blue" is
 * `sqrt(sum(pct([blue]) ^ 2, 21))`. It is a recursive reading of the sentence, not a list of shapes: an operation
 * takes what follows it, an account takes its two sides, and each side may carry operations of its own.
 *
 * Nothing here knows the catalog. The caller says where each series is named in the text and what it is.
 */

export type ComposeLocale = "es" | "en";

export interface ComposeName {
  /** Where the name starts and ends in the text. */
  at: number;
  end: number;
  /** The series in formula notation: `[id]`, or an account in parentheses. */
  expr: string;
  title: string;
  /** A level (a price, an amount): its volatility is read on its changes. */
  level: boolean;
  /** A published rate in percent: its change is read in points. */
  rate: boolean;
}

export interface ComposeInput {
  /** Lower case, no accents, numbers in digits, commas kept as " , ". */
  text: string;
  names: ComposeName[];
  locale: ComposeLocale;
  /** How many periods of the calendar a length is ("12 meses", "60 ruedas"). Null when it gives none. */
  periods: (length: string, counted: boolean) => number | null;
  /** Periods a window takes when the request gives none. */
  defaults: { smooth: number; window: number; normal: number; together: number; year: number };
  /** The name of one period of the calendar, in the plural: "meses", "sessions". */
  unit: string;
  /** What "en términos reales" divides by. */
  deflator: { expr: string; title: string } | null;
  /** What "en dólares" divides by. */
  dollar: { expr: string; title: string } | null;
  /**
   * The calendar of one line among several, given the places in `names` of the series it holds. Without it every
   * line counts its windows on the calendar above.
   */
  line?: (names: number[]) => Pick<ComposeInput, "periods" | "defaults" | "unit"> | null;
}

export type ComposeMark = "bars" | "line" | "area";

export interface ComposedSeries {
  expr: string;
  label: string;
  /** The position in `names` when the series is one named series as it is published. */
  name: number | null;
  mark: ComposeMark | null;
}

export interface Composition {
  series: ComposedSeries[];
  /** Two series to set against each other (a correlation with no window), not a line to draw. */
  pair: boolean;
  /** The request has a shape the flat reading of operations cannot write. */
  deep: boolean;
  /** Every name and every operation of the request is in the result. */
  complete: boolean;
  /**
   * The words inside the account that this reading does not know ("la volatilidad anualizada de A menos la de B"),
   * when they are all that keeps it from being complete. The account is read without them, and the reply has to say so.
   */
  unread: string[];
  /** Every word of the sentence has a reading here or carries none: nothing was said that this reading does not know. */
  whole: boolean;
  /** The functions and signs the result uses. */
  functions: string[];
  /** Other readings the same words allow. */
  alternatives: Array<{ expr: string; label: string }>;
  /** The text with what was read blanked out: what is left may give a range or a widget. */
  rest: string;
  /**
   * Lengths said in sessions, days or weeks that were counted on a calendar that has none ("20 ruedas" of a monthly
   * series), with the name of the periods they were counted in. The window drawn is not the one said.
   */
  recounted: Array<{ said: string; unit: string }>;
}

type Fn =
  | "ma"
  | "sum"
  | "acc"
  | "lag"
  | "change"
  | "yoy"
  | "pct"
  | "diff"
  | "cumsum"
  | "cummax"
  | "cummin"
  | "drawdownall"
  | "index"
  | "log"
  | "exp"
  | "abs"
  | "sqrt"
  | "square"
  | "cube"
  | "high"
  | "low"
  | "range"
  | "drawdown"
  | "std"
  | "zscore"
  | "trend"
  | "detrended"
  | "real"
  | "dollars"
  /** How far a series stands from an account of itself, in percent: "cuánto por encima de su media de 200 ruedas". */
  | "above";
type HeadFn = "minus" | "ratio" | "gap" | "plus" | "times" | "mean" | "share" | "corr" | "beta" | "resid" | "fit" | "min" | "max";
type Sign = "+" | "-" | "*" | "/";
type Gender = "m" | "f";
/** What a word said after its operand reads: the name before it, the operand before it, or everything said so far. */
type Bind = "inner" | "operand" | "loose";

interface Op {
  fn: Fn;
  length: string | null;
  step: string | null;
  g: Gender | null;
  pl: boolean;
  word: string;
  /** Said after the series it reads, so it is about that one alone. */
  after?: boolean;
  /** For "above": the operations that make the reference the series is measured against, the outermost first. */
  ref?: Op[];
}

type Tree =
  /** `percent`: the series is already a rate or a change, not an amount or a price. */
  | { t: "name"; i: number; percent?: boolean }
  | { t: "num"; v: number }
  | { t: "un"; op: Op; of: Tree }
  | { t: "bin"; op: Sign; l: Tree; r: Tree }
  /** `apart`: said with a word for how far apart two series stand ("brecha", "diferencia"), which "en %" turns into a percent. */
  | { t: "head"; fn: HeadFn; args: Tree[]; length: string | null; moving: boolean; apart?: boolean };

interface Span {
  at: number;
  end: number;
}
type Token = Span &
  (
    | { k: "name"; i: number }
    | { k: "op"; op: Op; flex: boolean }
    | { k: "head"; fn: HeadFn; length: string | null; moving: boolean; word: string }
    | { k: "post"; op: Op; bind: Bind }
    | { k: "win"; length: string }
    | { k: "prewin"; length: string }
    | { k: "bin"; op: Sign; word: string }
    | { k: "share" }
    | { k: "sep"; word: string }
    | { k: "ell"; g: Gender | null; pl: boolean }
    | { k: "poss" }
    /** "Los dos", "ambas", "both": every series said so far. */
    | { k: "all" }
    /** "Cuánto por encima de su", "desde su": what follows is the reference the series is measured against. */
    | { k: "dist" }
    /** "En %", "porcentual": the account is wanted as a percent. */
    | { k: "pc" }
    /** A word for rising, falling or standing apart ("cayó", "se desvía"): "de su…" after it is a reference. */
    | { k: "far" }
    | { k: "comma" }
    | { k: "mark"; mark: ComposeMark }
    | { k: "num"; v: number }
    | { k: "range" }
    | { k: "word"; w: string }
  );

const U = "meses|mes|periodos|periodo|dias|dia|trimestres|trimestre|anos|ano|ruedas|rueda|semanas|semana|months?|periods?|days?|quarters?|years?|sessions?|weeks?";
const LEN = `\\d{1,3}[ -]?(?:${U})`;
/** The length of a window said after the word of its operation: "de 12 meses", "a 60 ruedas", "con ventana de 90 días". */
const WINDOW = `(?:(?: (?:de|del|a|en|con|of|over|with))?(?: (?:una |a )?(?:ventanas?|windows?)(?: (?:de|of))?)?(?: (?:los|las|el|la|the))?(?: (?:ultim[oa]s?|last|past))? ${LEN})`;
const LENGTH = new RegExp(LEN);
const MOVING = "(?: movil(?:es)?| rodantes?)";
const STEP_F = "(?<step>diarias?|semanal(?:es)?|mensual(?:es)?|trimestral(?:es)?)";
const STEP_M = "(?<step>diarios?|semanal(?:es)?|mensual(?:es)?|trimestral(?:es)?)";
const STEP_EN = "(?<step>daily|weekly|monthly|quarterly)";

/** Operations said before what they read. `window`: whether a length may follow, or has to. */
const OPS: Array<{ fn: Fn; said: string; g: Gender | null; window?: "may" | "must"; flex?: boolean }> = [
  { fn: "ma", said: `medias?${MOVING}`, g: "f", window: "may" },
  { fn: "ma", said: `promedios?${MOVING}`, g: "m", window: "may" },
  { fn: "ma", said: "(?:moving|rolling|trailing) (?:averages?|means?)", g: null, window: "may" },
  { fn: "sum", said: `sumas?${MOVING}`, g: "f", window: "may" },
  { fn: "sum", said: "(?:rolling|moving|trailing) (?:sums?|totals?)", g: null, window: "may" },
  { fn: "cumsum", said: "sumas? acumuladas?|sumas? corridas?", g: "f" },
  { fn: "cumsum", said: "cumulative (?:sums?|totals?)|running (?:sums?|totals?)", g: null },
  { fn: "acc", said: "acumulad[oa]s?", g: null, window: "may", flex: true },
  { fn: "yoy", said: "variacion(?:es)? interanual(?:es)?|variacion(?:es)? anual(?:es)?|tasas? interanual(?:es)?", g: "f" },
  // "La inflación interanual del IPC núcleo": said of a price index, inflation is how much the index changed.
  { fn: "yoy", said: "inflacion(?:es)? (?:interanual(?:es)?|anual(?:es)?)", g: "f" },
  { fn: "pct", said: "inflacion(?:es)? (?<step>mensual(?:es)?)", g: "f" },
  { fn: "yoy", said: "(?:crecimiento|cambio|incremento|aumento)s? interanual(?:es)?", g: "m" },
  { fn: "yoy", said: "year[ -]over[ -]year(?: (?:changes?|growth|rates?))?|year[ -]on[ -]year(?: (?:changes?|growth))?|yoy(?: (?:changes?|growth))?|annual (?:changes?|growth)", g: null },
  { fn: "diff", said: "primeras? diferencias?|variacion(?:es)? absolutas?", g: "f" },
  { fn: "diff", said: "cambios? absolutos?", g: "m" },
  { fn: "diff", said: "first differences?|absolute changes?", g: null },
  { fn: "pct", said: `variacion(?:es)?(?: porcentual(?:es)?)?(?: ${STEP_F})?`, g: "f", window: "may" },
  { fn: "pct", said: `(?:retornos?|rendimientos?|cambios? porcentual(?:es)?)(?: ${STEP_M})?`, g: "m", window: "may" },
  { fn: "pct", said: `(?:${STEP_EN} )?(?:percent(?:age)? changes?|% changes?|returns?|changes?|growth(?: rates?)?)`, g: null, window: "may" },
  { fn: "pct", said: "(?<step>month)[ -](?:over|on|to)[ -]month(?: changes?)?", g: null },
  { fn: "log", said: "logaritmos?(?: natural(?:es)?| neperianos?)?|logs?", g: "m" },
  { fn: "log", said: "natural log(?:arithm)?s?|logarithms?", g: null },
  { fn: "exp", said: "exponencial(?:es)?|exponentials?", g: "f" },
  { fn: "abs", said: "valor(?:es)? absolutos?|modulos?", g: "m" },
  { fn: "abs", said: "absolute values?", g: null },
  { fn: "sqrt", said: "raiz cuadrada|raices cuadradas", g: "f" },
  { fn: "sqrt", said: "square roots?", g: null },
  { fn: "square", said: "cuadrados?", g: "m" },
  { fn: "square", said: "squares?", g: null },
  { fn: "cube", said: "cubos?", g: "m" },
  { fn: "cube", said: "cubes?", g: null },
  // "Máximo histórico" is the highest value up to each date, not the highest of a window.
  { fn: "drawdownall", said: "caidas? desde (?:el |su |los |sus )?(?:maximos?|picos?|records?) historicos?", g: "f" },
  { fn: "drawdownall", said: "drawdowns? from (?:the |its )?(?:all[- ]time|record) (?:highs?|peaks?)|(?:falls?|drops?|declines?) from (?:the |its )?(?:all[- ]time|record) (?:highs?|peaks?)", g: null },
  { fn: "cummax", said: "maximos? historicos?|records? historicos?", g: "m" },
  { fn: "cummax", said: "all[- ]time (?:highs?|max(?:imum)?|peaks?)|record highs?|running max(?:imum)?", g: null },
  { fn: "cummin", said: "minimos? historicos?", g: "m" },
  { fn: "cummin", said: "all[- ]time (?:lows?|min(?:imum)?)|record lows?|running min(?:imum)?", g: null },
  { fn: "drawdown", said: "caidas? desde (?:el |su |los |sus )?(?:maximos?|picos?)|drawdowns?", g: "f", window: "may" },
  { fn: "high", said: `(?<!como )maximos?${MOVING}?`, g: "m", window: "may" },
  { fn: "high", said: "(?:rolling |running |trailing )?(?:max(?:imum)?|highs?|peaks?)", g: null, window: "may" },
  { fn: "low", said: `(?<!como )minimos?${MOVING}?`, g: "m", window: "may" },
  { fn: "low", said: "(?:rolling |running |trailing )?(?:min(?:imum)?|lows?|troughs?)", g: null, window: "may" },
  { fn: "range", said: "rangos?", g: "m", window: "may" },
  { fn: "range", said: "amplitud(?:es)?", g: "f", window: "may" },
  { fn: "range", said: "(?:rolling |trading )?ranges?", g: null, window: "may" },
  { fn: "std", said: `(?:volatilidad(?:es)?|desviacion(?:es)? estandar)${MOVING}?`, g: "f", window: "may" },
  { fn: "std", said: `desvios? estandar${MOVING}?`, g: "m", window: "may" },
  { fn: "std", said: "(?:rolling |moving )?(?:volatilit(?:y|ies)|standard deviations?)", g: null, window: "may" },
  { fn: "zscore", said: "z[ -]?scores?|puntajes? z", g: "m", window: "may" },
  { fn: "detrended", said: "desvios? (?:respecto |con respecto )?(?:de |a |al |del )(?:su |la )?tendencia", g: "m" },
  { fn: "detrended", said: "deviations? from (?:its |the )?trend", g: null },
  { fn: "trend", said: "tendencias?(?: lineal(?:es)?)?", g: "f" },
  { fn: "trend", said: "(?:linear )?trend ?(?:lines?)?", g: null },
  { fn: "ma", said: "medias?", g: "f", window: "must" },
  { fn: "ma", said: "promedios?", g: "m", window: "must" },
  { fn: "ma", said: "averages?|means?", g: null, window: "must" },
  { fn: "sum", said: "sumas?", g: "f", window: "must" },
  { fn: "sum", said: "sums?|totals?", g: null, window: "must" },
];

/** Accounts and statistics of two series or more, said before them: "la diferencia entre A y B". */
const HEADS: Array<{ fn: HeadFn; said: string; window?: boolean }> = [
  { fn: "corr", said: `correlacion(?:es)?(?<mov>${MOVING}| en ventanas?| por ventanas?)?`, window: true },
  { fn: "corr", said: "(?<mov>rolling |moving )?correlations?", window: true },
  { fn: "beta", said: `betas?(?<mov>${MOVING})?`, window: true },
  { fn: "beta", said: "(?<mov>rolling |moving )betas?", window: true },
  { fn: "resid", said: "residuos?(?: de (?:la |una )?regresion(?: lineal)?| de regresar| de regresionar)?" },
  { fn: "resid", said: "residuals?(?: (?:of|from)(?: the| a)? regress(?:ion|ing))?" },
  { fn: "fit", said: "(?:valor(?:es)? )?ajustad[oa]s?(?: de (?:la |una )?regresion| de regresar)?|ajustes?(?: de (?:la |una )?regresion| de regresar)?" },
  { fn: "fit", said: "fitted values?(?: (?:of|from)(?: the| a)? regress(?:ion|ing))?" },
  { fn: "min", said: "(?:minimos?|menor(?:es)?) entre|(?:min(?:imum)?|lesser|smaller) (?:of|between)" },
  { fn: "max", said: "(?:maximos?|mayor(?:es)?) entre|(?:max(?:imum)?|greater|larger) (?:of|between)" },
  { fn: "minus", said: "diferencias?|restas?|differences?|spreads?" },
  { fn: "ratio", said: "cocientes?|ratios?|brechas?|quotients?|gaps?|relacion(?:es)?" },
  { fn: "times", said: "productos?|products?" },
  { fn: "plus", said: "sumas? (?:de|del|entre)|sums? of" },
  { fn: "mean", said: "(?:promedios?|medias?)(?: simples?)? (?:de|del|entre)|(?:averages?|means?) of" },
];

/** The gender of the word an account or a statistic is said with, where Spanish gives it one. */
const HEAD_GENDER: Array<[RegExp, Gender]> = [
  [/^(?:correlacion|diferencia|resta|brecha|suma|media)/, "f"],
  [/^(?:residuo|ajuste|valor|cociente|ratio|producto|promedio|minimo|maximo|menor|mayor)/, "m"],
];

/** Operations said after what they read. */
const POSTS: Array<{ fn: Fn; said: string; bind: Bind }> = [
  {
    fn: "lag",
    said:
      `rezagad[oa]s?(?: (?:en|por|de))? ${LEN}|(?:desfasad|atrasad|retrasad|corrid)[oa]s?(?: (?:en|por))? ${LEN}|con (?:un |el )?(?:rezago|desfase|retraso) de ${LEN}|` +
      `con ${LEN} de (?:rezago|desfase|retraso)|lagged(?: (?:by|of))? ${LEN}|with (?:a )?lag of ${LEN}|with (?:a )?${LEN} lag`,
    bind: "operand",
  },
  {
    fn: "detrended",
    said:
      "menos su tendencia|sin (?:su |la )?tendencia|(?:respecto (?:de|a)|con respecto a|contra|frente a|versus|vs) (?:su |la )tendencia|respecto de la tendencia|" +
      "minus its trend|detrended|(?:relative to|against|versus|vs) (?:its |the )trend",
    bind: "operand",
  },
  { fn: "yoy", said: "interanual(?:es)?|yoy|year[ -]over[ -]year", bind: "inner" },
  {
    fn: "real",
    said:
      "en terminos reales|a precios constantes|a valores constantes|real(?:es)?|deflactad[oa]s?(?: por (?:el |la )?(?:ipc|inflacion))?|ajustad[oa]s? por (?:la )?inflacion|" +
      "in real terms|deflated(?: by (?:the )?cpi)?|inflation[ -]adjusted|in constant prices",
    bind: "inner",
  },
  { fn: "dollars", said: "en dolares(?: al (?:tipo de cambio )?(?:oficial|mayorista))?|medid[oa]s? en dolares|in (?:us )?dollars|in usd", bind: "inner" },
  // "Drawdown of A from its all-time high", "A respecto de su máximo histórico": how far below the highest value so far.
  {
    fn: "drawdownall",
    said:
      "(?:desde|respecto (?:de|a)|por debajo de) (?:el |su )?(?:maximo|pico|record) historico|(?:from|relative to|below) (?:the |its )?(?:all[- ]time|record) (?:highs?|peaks?)",
    bind: "operand",
  },
  { fn: "square", said: "al cuadrado|squared", bind: "operand" },
  { fn: "cube", said: "al cubo|cubed", bind: "operand" },
  {
    fn: "ma",
    said:
      `suavizad[oa]s?(?: con (?:una? )?(?:media|promedio)(?: movil)?)?(?:(?: de| a| en| con)? ${LEN})?|smoothed(?:(?: over| with)?(?: an?)? ${LEN})?(?:[ -]moving average)?|` +
      // "…desfasada tres meses, con promedio de 3 meses": with its length said, the average is one over a window.
      `con (?:una? )?(?:media|promedio) movil(?: de ${LEN})?|con (?:una? )?(?:media|promedio) de ${LEN}|en (?:media|promedio) movil(?: de ${LEN})?|with an? ${LEN}[ -]moving average|with an? ${LEN} average`,
    bind: "loose",
  },
  { fn: "sum", said: `sumad[oa]s? (?:en|a|de)(?: (?:los|las))?(?: ultim[oa]s)? ${LEN}|summed over ${LEN}`, bind: "loose" },
  { fn: "zscore", said: `en z[ -]?scores?(?:(?: de| a)? ${LEN})?|normalizad[oa]s?|estandarizad[oa]s?|as (?:an? )?z[ -]?scores?(?: over ${LEN})?|standardi[sz]ed`, bind: "loose" },
  { fn: "log", said: "en logaritmos?|en logs?|in logs?", bind: "loose" },
  { fn: "index", said: "en base 100|base 100|indexad[oa]s?(?: a 100)?|rebased to 100|indexed(?: to 100)?", bind: "loose" },
  { fn: "abs", said: "en valor absoluto|in absolute value", bind: "loose" },
];

const SIGNS: Array<[Sign, string]> = [
  ["-", "menos|minus|-"],
  ["+", "mas|plus|\\+"],
  [
    "/",
    "dividid[oa]s? (?:por|entre)|dividid[oa]s?|divided by|sobre|over|relative to|relativ[oa]s? (?:al|a)|en relacion (?:al?|con)|/|" +
      // "El Brent medido en onzas de oro": a price said in units of another is that price over the other.
      "(?:medid|expresad|valuad)[oa]s? en(?: (?:onzas|barriles|toneladas|unidades|terminos) de)?|en terminos de|(?:measured|expressed|priced) in(?: (?:ounces|barrels|tons|units|terms) of)?|in terms of",
  ],
  ["*", "multiplicad[oa]s? por|por|times"],
];
const SHARE = "como (?:porcentaje|proporcion|%|parte) (?:de|del)|en (?:porcentaje|%) (?:de|del)|as (?:an? )?(?:percent(?:age)?|share|%) of";
const SEPARATORS = "y|e|and|contra|versus|vs|con|against|frente (?:a|al)|respecto (?:de|del|a|al)|en funcion (?:de|del)|on|to|with|junto (?:con|a)|along with";
const RANGE = `(?:(?:en|de|durante|desde hace|in|over|for) )?(?:(?:los|las|the) )?(?:ultim[oa]s?|last|past)(?: \\d{1,3})? (?:${U})|(?:desde|since|hasta|until|from) (?:el |la |the )?(?:(?:19|20)\\d{2}|[a-z]+ (?:de |del )?(?:19|20)\\d{2})`;
const MARKS: Array<[ComposeMark, string]> = [
  ["bars", "(?:en|con|como|in|as|with) (?:barras?|columnas?|bars?|columns?)"],
  ["line", "(?:en|con|como|in|as) (?:una? |a )?(?:lineas?|lines?)"],
  ["area", "(?:en|como|in|as) (?:un |an )?areas?"],
];
/** Words that carry nothing for the reading: articles, prepositions, and the words a request is asked with. */
const FILLERS = new Set(
  (
    "de del la el los las lo un una unos unas al a en por para que su sus entre the of in to for an its their between from como es son fue esta este estos estas ese esa esos esas " +
    "serie series valor valores nivel niveles dato datos grafico graficos grafica graficas chart charts mismo misma mismos mismas ambos ambas cada dos uno tambien ademas pero si no ya " +
    "mostrame mostra mostrar muestrame muestra quiero quisiera queria ver dame dar pone poneme poner agrega agregame agregar suma sumame sumar calcula calculame calcular grafica graficame graficar " +
    "dibuja dibujame dibujar arma armame armar hace haceme hacer traeme trae necesito quiero show me plot draw add give compute calculate graph please por favor porfa che dale bueno ok hola " +
    "me te se le nos les y e o u con sin sobre ahora todo todos toda todas simple simples eso all it us usa eeuu tiempo largo junto juntos juntas linea lineas tabla panel widget " +
    "cual cuales cuanto cuanta cuantos cuantas donde cuando what which how is are was were be it that this these those and or with on at by as " +
    // Said beside an account without changing it: where a line goes ("encima"), when it is read ("hoy"), what a series "has".
    // "The daily change": on a daily series each change is one day long already.
    "daily diario diaria diarios diarias price prices rate rates effective efectiva efectivo encima arriba tiene tienen hoy today latest actual actualmente currently dollars put treasury treasuries yield yields"
  ).split(" "),
);
/** "Los dos", "ambas", "both": what is said next is said of every series so far. */
const ALL = "(?:los|las) (?:dos|tres)|ambos|ambas|both(?: of them)?|the two|cada un[oa]|each(?: one)?(?: of them)?";
/** Where a series stands against an account of itself: "cuánto por encima de su", "qué tan lejos está de su", "desde su". */
const DISTANCE =
  "(?:(?:que tan|que tanto|cuanto|cuan) )?(?:(?:esta|estan|se encuentra|quedo|queda) )?(?:por )?(?:encima|arriba|debajo|abajo|lejos)(?: (?:esta|estan|quedo|queda))? (?:de|del) (?:su|sus)|" +
  "se (?:desvia|aleja|aparta|separa)n? (?:de|del) (?:su|sus)|desde (?:su|sus)|" +
  "(?:how (?:far|much) )?(?:(?:is|it is|are) )?(?:above|below|away from|off|from) (?:its|their)";
/** A word for rising, falling or standing apart. After one, "de su media" is what the series is measured against. */
const FAR = "cayo|cae|cayeron|caida|bajo|bajaron|subio|sube|subieron|retrocedio|desvia|desvian|aleja|alejan|aparta|apartan|lejos|fell|dropped|rose|deviates?|stands";
/** "En %", "porcentual": the account is wanted as a percent. */
const PERCENT = "en (?:%|porcentajes?|por ?ciento|terminos porcentuales)|porcentual(?:es)?|in (?:%|percent(?:age)?(?: terms)?)|as an? (?:%|percent(?:age)?)";
/** "En un mismo gráfico", "on one chart": where the lines go, which this reading does not decide. */
const LAYOUT = "(?:en|on|in) (?:un|el|one|a|the)(?: mismo| solo| unico| same| single)? (?:grafico|chart|graph|panel|plot)|juntos|juntas|together";

const sticky = (source: string): RegExp => new RegExp(`(?:${source})(?![a-z0-9])`, "y");
const STEP_LENGTH: Record<string, string> = { diari: "1 dias", daily: "1 dias", semanal: "1 semanas", weekly: "1 semanas", mensual: "1 meses", monthly: "1 meses", month: "1 meses", trimestral: "3 meses", quarterly: "3 meses" };
const stepOf = (word: string | undefined): string | null => {
  if (!word) return null;
  for (const [stem, length] of Object.entries(STEP_LENGTH)) if (word.startsWith(stem)) return length;
  return null;
};

const OP_PATTERNS = OPS.map((entry) => ({ entry, pattern: sticky(`(?:${entry.said})${entry.window === "must" ? WINDOW : entry.window === "may" ? `${WINDOW}?` : ""}`) }));
const HEAD_PATTERNS = HEADS.map((entry) => ({ entry, pattern: sticky(`(?:${entry.said})${entry.window ? `${WINDOW}?` : ""}`) }));
const POST_PATTERNS = POSTS.map((entry) => ({ entry, pattern: sticky(entry.said) }));
const SIGN_PATTERNS = SIGNS.map(([op, said]) => ({ op, pattern: new RegExp(`(?:${said})(?= |$)`, "y") }));
const SHARE_PATTERN = sticky(SHARE);
const SEPARATOR_PATTERN = sticky(SEPARATORS);
const RANGE_PATTERN = sticky(RANGE);
const MARK_PATTERNS = MARKS.map(([mark, said]) => ({ mark, pattern: sticky(said) }));
const ELLIPSIS_PATTERN = sticky("(?<article>la|el|las|los) (?:de|del)|that of|the one (?:of|for)|those of|the ones (?:of|for)");
const POSSESSIVE_PATTERN = sticky("su|sus|its|their");
const ALL_PATTERN = sticky(ALL);
const DISTANCE_PATTERN = sticky(DISTANCE);
const FAR_PATTERN = sticky(FAR);
const PERCENT_PATTERN = sticky(PERCENT);
const LAYOUT_PATTERN = sticky(LAYOUT);
const PRE_WINDOW = new RegExp(`${LEN}[ -](?=(?:moving|rolling|trailing|volatility|standard|z-?score|correlation|beta|high|low|max|min|range|change|return|sum|average|mean|drawdown))`, "y");
const BARE_WINDOW = sticky(
  `(?:a|sobre|over|con (?:una )?ventanas? de|en ventanas? de|ventanas? de|with (?:a )?window of|window of|de) ${LEN}|from (?:its |the )?${LEN}[ -](?:highs?|peaks?|max(?:imum)?|lows?|min(?:imum)?)`,
);
const ENGLISH_PLURAL = /(?:changes|returns|rates|averages|means|sums|totals|highs|lows|peaks|volatilities|deviations|scores|logs|squares|cubes|ranges|drawdowns|differences)(?: |$)/;
const NUMBER = /\d+(?:\.\d+)?(?![a-z0-9.])/y;
const WORD = /[^ ]+/y;

const JOINERS = new RegExp(`^(?:${SEPARATORS})$`);
/** Whether a word is one a request is asked or joined with, and names nothing by itself. */
export const carriesNothing = (word: string): boolean => FILLERS.has(word) || JOINERS.test(word);

/** The sentence as tokens. A name stands where the caller found it; everything else is read by its words. */
function lex(text: string, names: ComposeName[]): Token[] {
  const tokens: Token[] = [];
  const starts = new Map(names.map((name, i) => [name.at, i]));
  let at = 0;
  const match = (pattern: RegExp): RegExpExecArray | null => {
    pattern.lastIndex = at;
    return pattern.exec(text);
  };
  while (at < text.length) {
    if (text[at] === " ") {
      at += 1;
      continue;
    }
    const named = starts.get(at);
    if (named !== undefined) {
      const name = names[named] as ComposeName;
      tokens.push({ k: "name", i: named, at, end: name.end });
      at = Math.max(name.end, at + 1);
      continue;
    }
    if (text[at] === ",") {
      tokens.push({ k: "comma", at, end: at + 1 });
      at += 1;
      continue;
    }
    const hit: { token: Token | null } = { token: null };
    const take = (pattern: RegExp, make: (m: RegExpExecArray) => Token): void => {
      if (hit.token) return;
      const m = match(pattern);
      if (m && m[0].length > 0) hit.token = make(m);
    };
    const span = (m: RegExpExecArray): Span => ({ at, end: at + m[0].length });
    /** The length a phrase gives: "12 meses", "60 ruedas". */
    const lengthIn = (m: RegExpExecArray): string | null => LENGTH.exec(m[0])?.[0] ?? null;
    take(RANGE_PATTERN, (m) => ({ k: "range", ...span(m) }));
    take(PRE_WINDOW, (m) => ({ k: "prewin", length: lengthIn(m) ?? "", ...span(m) }));
    take(BARE_WINDOW, (m) => ({ k: "win", length: lengthIn(m) ?? "", ...span(m) }));
    for (const { mark, pattern } of MARK_PATTERNS) take(pattern, (m) => ({ k: "mark", mark, ...span(m) }));
    take(SHARE_PATTERN, (m) => ({ k: "share", ...span(m) }));
    take(PERCENT_PATTERN, (m) => ({ k: "pc", ...span(m) }));
    take(LAYOUT_PATTERN, (m) => ({ k: "range", ...span(m) }));
    // An operation said after its series, an account of several and an operation said before its series can start
    // with the same word ("year-over-year" and "year-over-year change", "mínimo entre" and "mínimo"): the longest wins.
    const longest: { token: Token | null } = { token: null };
    const offer = (pattern: RegExp, make: (m: RegExpExecArray) => Token): void => {
      if (hit.token) return;
      const m = match(pattern);
      if (m && m[0].length > 0 && (!longest.token || m[0].length > longest.token.end - longest.token.at)) longest.token = make(m);
    };
    for (const { entry, pattern } of POST_PATTERNS) {
      offer(pattern, (m) => {
        // "Suavizado", "rezagadas": a participle agrees with what it reads.
        const ending = /^[a-z]+[ai]d([oa])(s?)(?: |$)/.exec(m[0]);
        const g: Gender | null = ending ? (ending[1] === "a" ? "f" : "m") : null;
        return { k: "post", bind: entry.bind, op: { fn: entry.fn, length: lengthIn(m), step: null, g, pl: ending?.[2] === "s", word: m[0], after: true }, ...span(m) };
      });
    }
    for (const { entry, pattern } of HEAD_PATTERNS) {
      // "Promedio de 12 meses" and "suma móvil" are windows over one series, read further down: here the word joins several.
      if (entry.fn === "plus" || entry.fn === "mean") continue;
      offer(pattern, (m) => ({ k: "head", fn: entry.fn, length: lengthIn(m), moving: m.groups?.mov != null, word: m[0], ...span(m) }));
    }
    for (const { entry, pattern } of OP_PATTERNS) {
      offer(pattern, (m) => {
        const first = m[0].split(" ")[0] ?? "";
        const g: Gender | null = entry.fn === "acc" ? (/as?$/.test(first) ? "f" : "m") : entry.g;
        const length = lengthIn(m);
        return {
          k: "op",
          flex: entry.flex === true,
          // In English the word that carries the plural comes last: "year-over-year changes", "daily returns".
          op: { fn: entry.fn === "pct" && length ? "change" : entry.fn, length, step: stepOf(m.groups?.step), g, pl: /s$/.test(first) || (entry.g == null && entry.fn !== "acc" && ENGLISH_PLURAL.test(m[0])), word: m[0] },
          ...span(m),
        };
      });
    }
    offer(DISTANCE_PATTERN, (m) => ({ k: "dist", ...span(m) }));
    if (!hit.token) hit.token = longest.token;
    take(ALL_PATTERN, (m) => ({ k: "all", ...span(m) }));
    take(FAR_PATTERN, (m) => ({ k: "far", ...span(m) }));
    for (const { entry, pattern } of HEAD_PATTERNS) {
      if (entry.fn !== "plus" && entry.fn !== "mean") continue;
      take(pattern, (m) => ({ k: "head", fn: entry.fn, length: null, moving: false, word: m[0], ...span(m) }));
    }
    take(ELLIPSIS_PATTERN, (m) => {
      const article = m.groups?.article;
      return { k: "ell", g: article ? (article.startsWith("la") ? "f" : "m") : null, pl: article ? article.endsWith("s") : false, ...span(m) };
    });
    for (const { op, pattern } of SIGN_PATTERNS) take(pattern, (m) => ({ k: "bin", op, word: m[0], ...span(m) }));
    take(SEPARATOR_PATTERN, (m) => ({ k: "sep", word: m[0], ...span(m) }));
    take(POSSESSIVE_PATTERN, (m) => ({ k: "poss", ...span(m) }));
    take(NUMBER, (m) => ({ k: "num", v: Number(m[0]), ...span(m) }));
    if (hit.token) {
      tokens.push(hit.token);
      at = hit.token.end;
      continue;
    }
    const word = match(WORD);
    const w = word?.[0] ?? text[at] ?? "";
    if (!FILLERS.has(w)) tokens.push({ k: "word", w, at, end: at + w.length });
    at += Math.max(1, w.length);
  }
  const startsOperand = (token: Token | undefined): boolean =>
    token != null && (token.k === "name" || token.k === "num" || token.k === "op" || token.k === "head" || token.k === "prewin" || token.k === "poss" || token.k === "ell");
  const endsOperand = (token: Token | undefined): boolean => token != null && (token.k === "name" || token.k === "num" || token.k === "post" || token.k === "win");
  const read: Token[] = [];
  let far = false;
  tokens.forEach((token, position) => {
    const before = read[read.length - 1];
    const after = tokens[position + 1];
    // "Cuánto se desvía el EMAE de su tendencia": the word for standing apart is said before the series, and "de su…"
    // after the series is what it stands apart from.
    if (token.k === "far") {
      far = true;
      return;
    }
    // "…, cuánto cayó contra ese máximo": the reference is said with "ese" and no possessive.
    const prior = read[read.length - 2];
    if ((token.k === "op" || token.k === "prewin") && far && before?.k === "sep" && /^(?:contra|respecto|frente|against|versus|vs)/.test(before.word) && (prior?.k === "comma" || endsOperand(prior)) && !startsOperand(after)) {
      read[read.length - 1] = { k: "dist", at: before.at, end: before.end };
      read.push(token);
      return;
    }
    if (token.k === "poss" && far && (after?.k === "op" || after?.k === "prewin")) {
      if (endsOperand(before) || before?.k === "comma") {
        read.push({ k: "dist", at: token.at, end: token.end });
        return;
      }
      // "Cuánto subió el blue respecto de su promedio de un año": after such a word, "respecto de su" measures too.
      if (before?.k === "sep" && /^(?:respecto|frente)/.test(before.word)) {
        read[read.length - 1] = { k: "dist", at: before.at, end: token.end };
        return;
      }
    }
    // "The CCL vs official gap": in English the word for the account can come after its two sides.
    const [one, joiner, two] = read.slice(-3);
    if (token.k === "head" && (token.fn === "ratio" || token.fn === "minus") && !startsOperand(after) && one?.k === "name" && two?.k === "name" && (joiner?.k === "sep" || joiner?.k === "bin")) {
      read.splice(read.length - 3, 3, token, one, { k: "sep", word: "and", at: joiner.at, end: joiner.end }, two);
      return;
    }
    // "Drawdown of A from its all-time high": the two say one operation, and the second says which high.
    if (token.k === "post" && token.op.fn === "drawdownall") {
      const fall = read.find((item) => item.k === "op" && item.op.fn === "drawdown" && item.op.length == null);
      if (fall?.k === "op") {
        fall.op = { ...fall.op, fn: "drawdownall" };
        return;
      }
    }
    // "A por B" is a product. "Por favor", "por mes" and "por tributo" are not.
    if (token.k === "bin" && token.word === "por" && !(endsOperand(before) && startsOperand(after))) return;
    // "Squared daily returns", "lagged country risk": in English the participle comes before what it reads.
    if (token.k === "post" && (startsOperand(after) || after?.k === "post") && after?.k !== "num" && !endsOperand(before) && before?.k !== "head") {
      read.push({ k: "op", flex: false, op: { ...token.op, after: false }, at: token.at, end: token.end });
      return;
    }
    read.push(token);
  });
  return read;
}

/** What is being read at one place: operations waiting for what they read, and that. */
interface Operand {
  /** Operations over `core`, the outermost first. */
  chain: Op[];
  core: Tree;
  /** "La de B": the series stands for a phrase said before it. */
  ell?: { g: Gender | null; pl: boolean };
  /** "Su media móvil": the operations read what was said before them. */
  own?: boolean;
}

const fold = (operand: Operand): Tree => operand.chain.reduceRight<Tree>((of, op) => ({ t: "un", op, of }), operand.core);
const TAKES_WINDOW = new Set<Fn>(["ma", "sum", "acc", "std", "zscore", "high", "low", "range", "drawdown", "change"]);
/** The operations the flat reading of a request already writes. */
const FLAT = new Set<Fn>(["ma", "sum", "acc", "lag", "change", "yoy", "pct", "diff", "cumsum", "index", "log", "std", "zscore", "trend", "detrended"]);

class Reader {
  pos = 0;
  deep = false;
  failed = false;
  alternatives: Tree[] = [];
  /** The accounts and statistics of several series read so far, with their sides as they were said. */
  heads: Array<{ node: Extract<Tree, { t: "head" }>; args: Operand[] }> = [];
  /** The lines the request has said so far: what "ambos" and "los dos" stand for. */
  said: Tree[] = [];
  /** Operations and statistics that take a window and were said without one, the latest last. */
  private open: Array<Op | Extract<Tree, { t: "head" }>> = [];
  private pending: string | null = null;

  constructor(
    readonly tokens: Token[],
    private readonly names: ComposeName[],
  ) {}

  peek(ahead = 0): Token | undefined {
    return this.tokens[this.pos + ahead];
  }

  /** Whether a side of an account can start at this token. */
  private startsOperand(token: Token | undefined): boolean {
    return token != null && (token.k === "name" || token.k === "num" || token.k === "op" || token.k === "head" || token.k === "prewin" || token.k === "poss" || token.k === "ell");
  }

  /** "60-day" said before the word of its operation. */
  private window(op: { length: string | null }): void {
    if (this.pending && op.length == null) op.length = this.pending;
    this.pending = null;
  }

  private chain(): Op[] {
    const ops: Op[] = [];
    for (;;) {
      const token = this.peek();
      if (token?.k === "prewin") {
        this.pending = token.length;
        this.pos += 1;
        continue;
      }
      if (token?.k !== "op") break;
      this.window(token.op);
      ops.push(token.op);
      if (TAKES_WINDOW.has(token.op.fn) && token.op.length == null) this.open.push(token.op);
      if (!FLAT.has(token.op.fn)) this.deep = true;
      this.pos += 1;
    }
    // "La volatilidad anualizada de A": a word this reading does not know, between an operation and what it reads.
    // It is stepped over here and reported by the caller, which finds it inside the account.
    if (ops.length > 0) {
      const one = this.peek()?.k === "word" && this.startsOperand(this.peek(1));
      const two = this.peek()?.k === "word" && this.peek(1)?.k === "word" && this.startsOperand(this.peek(2));
      if (one) this.pos += 1;
      else if (two) this.pos += 2;
    }
    return ops;
  }

  /** One named series or one number, with what is said of the name right after it. */
  private atom(): Tree | null {
    const token = this.peek();
    if (token?.k === "num") {
      this.pos += 1;
      return { t: "num", v: token.v };
    }
    if (token?.k !== "name") return null;
    this.pos += 1;
    let tree: Tree = { t: "name", i: token.i, ...(this.names[token.i]?.level === false ? { percent: true } : {}) };
    for (;;) {
      const next = this.peek();
      // "YPF returns", "EMAE variación interanual": an operation named right after the series, with nothing after it to read.
      if (next?.k === "op" && !next.flex && !this.startsOperand(this.peek(1))) {
        this.window(next.op);
        if (TAKES_WINDOW.has(next.op.fn) && next.op.length == null) this.open.push(next.op);
        if (!FLAT.has(next.op.fn)) this.deep = true;
        tree = { t: "un", op: { ...next.op, after: true }, of: tree };
        this.pos += 1;
        continue;
      }
      if (next?.k !== "post" || next.bind !== "inner") break;
      tree = { t: "un", op: next.op, of: tree };
      this.pos += 1;
    }
    return tree;
  }

  /**
   * One side of an account: the operations said before it and what they read. `implicit` is what an operation with
   * nothing after it reads ("…menos el mínimo de 12 meses"), and `antecedent` what "su" stands for.
   */
  operand(implicit: Tree | null, antecedent: Tree | null): Operand | null {
    const token = this.peek();
    if (!token) return null;
    if (token.k === "poss") {
      const next = this.peek(1);
      if ((next?.k !== "op" && next?.k !== "prewin") || !antecedent) return null;
      this.pos += 1;
      const ops = this.chain();
      // "La volatilidad de 60 ruedas de A sobre su volatilidad de 250": the same operation said again reads what the
      // first one read, not the first one's result.
      const again = ops[ops.length - 1]?.fn;
      let core = antecedent;
      for (let node = antecedent; again && node.t === "un"; node = node.of) {
        if (node.op.fn === again) {
          core = node.of;
          break;
        }
      }
      return { chain: ops, core, own: true };
    }
    if (token.k === "ell") {
      this.pos += 1;
      const tree = this.atom();
      return tree ? { chain: [], core: tree, ell: { g: token.g, pl: token.pl } } : null;
    }
    if (token.k === "op" || token.k === "prewin") {
      const ops = this.chain();
      const next = this.peek();
      if (next?.k === "head") {
        const head = this.head();
        return head ? { chain: ops, core: head.core } : null;
      }
      if (ops.length === 0) return null;
      if (next?.k === "ell") {
        this.pos += 1;
        const tree = this.atom();
        return tree ? { chain: ops, core: tree, ell: { g: next.g, pl: next.pl } } : null;
      }
      const tree = this.atom();
      if (tree) return { chain: ops, core: tree };
      if (!implicit) return null;
      this.deep = true;
      return { chain: ops, core: implicit };
    }
    if (token.k === "head") {
      const head = this.head();
      if (head) return head;
      // "La relación soja / maíz", "la diferencia A − B": the word names the account that the sign after it writes.
      const sign = token.fn === "ratio" ? "/" : token.fn === "minus" ? "-" : null;
      const after = this.peek(2);
      if (!sign || this.peek(1)?.k !== "name" || after?.k !== "bin" || after.op !== sign) return null;
      this.pos += 1;
      const named = this.atom();
      return named ? { chain: [], core: named } : null;
    }
    const tree = this.atom();
    return tree ? { chain: [], core: tree } : null;
  }

  /** "…desde su máximo de un año": the account of itself that a line is measured against, said after the line. */
  against(): Op | null {
    if (this.peek()?.k !== "dist") return null;
    const save = this.pos;
    this.pos += 1;
    const ref = this.chain();
    if (ref.length === 0 || this.startsOperand(this.peek())) {
      this.pos = save;
      return null;
    }
    this.deep = true;
    return { fn: "above", length: null, step: null, g: null, pl: false, word: "", after: true, ref };
  }

  /** What is said of series already read, with nothing after it to read: "en términos reales", "acumuladas a 12 meses", "year-over-year changes". The outermost first. */
  trailing(): Op[] {
    const ops: Op[] = [];
    for (;;) {
      const token = this.peek();
      if (token?.k === "post") {
        ops.unshift(token.op);
        if (!FLAT.has(token.op.fn)) this.deep = true;
        this.pos += 1;
        continue;
      }
      if (token?.k === "op" && !this.startsOperand(this.peek(1))) {
        const op: Op = token.flex && token.op.length != null ? { ...token.op, fn: "sum" } : token.op;
        this.window(op);
        if (TAKES_WINDOW.has(op.fn) && op.length == null) this.open.push(op);
        if (!FLAT.has(op.fn)) this.deep = true;
        ops.unshift({ ...op, after: true });
        this.pos += 1;
        continue;
      }
      if (token?.k === "win") {
        const waiting = this.open.pop();
        if (waiting) waiting.length = token.length;
        this.pos += 1;
        continue;
      }
      return ops;
    }
  }

  /** What is said right after one side and reads only that side. */
  private tight(operand: Operand, first: Operand | null, last: boolean, whole: Gender | null = null): Operand {
    for (;;) {
      const token = this.peek();
      const parallel = (fn: Fn) => first != null && first.chain.some((op) => op.fn === fn);
      // "La correlación entre A y el riesgo país suavizado": a participle that does not agree with the account reads its last side.
      const disagrees = token?.k === "post" && whole != null && token.op.g != null && !token.op.pl && token.op.g !== whole;
      if (disagrees) this.deep = true;
      if (token?.k === "post" && (token.bind !== "loose" || !last || parallel(token.op.fn) || disagrees)) {
        operand = { ...operand, chain: [token.op, ...operand.chain] };
        if (!FLAT.has(token.op.fn)) this.deep = true;
        this.pos += 1;
        continue;
      }
      // "Exportaciones acumuladas 12 meses": the word of the window after the series it reads.
      if (token?.k === "op" && token.flex && token.op.length != null && (!last || parallel(token.op.fn))) {
        operand = { ...operand, chain: [{ ...token.op, fn: "sum", after: true }, ...operand.chain] };
        this.pos += 1;
        continue;
      }
      return operand;
    }
  }

  private head(): Operand | null {
    const token = this.peek();
    if (token?.k !== "head") return null;
    this.pos += 1;
    const apart = /^(?:brecha|gap|diferencia|difference|spread)/.test(token.word);
    const node: Extract<Tree, { t: "head" }> = { t: "head", fn: token.fn, args: [], length: token.length, moving: token.moving, ...(apart ? { apart } : {}) };
    this.window(node);
    const takesWindow = node.fn === "corr" || node.fn === "beta";
    const most = node.fn === "resid" || node.fn === "fit" ? 5 : node.fn === "plus" || node.fn === "mean" ? 4 : 2;
    const begin = this.pos;
    // "…y la diferencia entre ambos": the account is of the series the request has already said.
    if (this.peek()?.k === "all") {
      const both = this.said.filter(isAtom);
      const windowless = takesWindow && node.length == null;
      if (both.length !== this.said.length || both.length < 2 || both.length > most || windowless) {
        this.pos = begin - 1;
        return null;
      }
      this.pos += 1;
      const sides = both.map((core): Operand => ({ chain: [], core }));
      this.heads.push({ node, args: sides });
      node.args = both;
      this.deep = true;
      return { chain: [], core: node };
    }
    let first = this.operand(null, null);
    if (!first || first.ell) {
      this.pos = begin - 1;
      return null;
    }
    const args: Operand[] = [];
    // The last side is known once no other follows: what is said after it may read the whole account.
    const sides: Array<{ operand: Operand; from: number }> = [{ operand: first, from: this.pos }];
    for (;;) {
      if (sides.length >= most) break;
      const save = this.pos;
      // What is said right after a side that is not the last reads that side.
      const before = sides[sides.length - 1] as { operand: Operand; from: number };
      const read = this.tight(before.operand, sides.length > 1 ? first : null, false);
      const next = this.peek();
      const joins =
        next?.k === "sep" ||
        (next?.k === "bin" && (next.word === "sobre" || next.word === "over") && (node.fn === "resid" || node.fn === "fit" || node.fn === "beta")) ||
        (next?.k === "comma" && (node.fn === "resid" || node.fn === "fit") && sides.length >= 2) ||
        // "El promedio entre A, B y C": a list.
        (next?.k === "comma" && (node.fn === "plus" || node.fn === "mean") && this.peek(1)?.k === "name");
      if (!joins) {
        this.pos = save;
        break;
      }
      this.pos += 1;
      const other = this.operand(null, null);
      if (!other) {
        this.pos = save;
        break;
      }
      before.operand = read;
      if (sides.length === 1) first = read;
      sides.push({ operand: other, from: this.pos });
    }
    if (sides.length < 2) {
      this.pos = begin - 1;
      return null;
    }
    const final = sides[sides.length - 1] as { operand: Operand; from: number };
    final.operand = this.tight(final.operand, first, true, HEAD_GENDER.find(([pattern]) => pattern.test(token.word))?.[1] ?? null);
    for (const side of sides) args.push(side.operand);
    // "El acumulado de 12 meses de A y el de B": the second stands for the same phrase over another series.
    const lead = args[0] as Operand;
    const resolved = args.map((arg, position) => {
      if (position === 0 || !arg.ell) return arg;
      this.deep = true;
      return { chain: [...arg.chain, ...lead.chain.slice(agreeing(lead.chain, arg.ell))], core: arg.core };
    });
    this.heads.push({ node, args: resolved });
    node.args = resolved.map(fold);
    // "El cociente entre el acumulado de 12 meses de A y B": said of the first only, or of both.
    if (lead.chain.length > 0 && resolved.slice(1).some((arg) => arg.chain.length === 0)) {
      const each = resolved.map((arg) => (arg.chain.length === 0 ? fold({ chain: lead.chain, core: arg.core }) : fold(arg)));
      // "Las variaciones diarias de A y B", "the daily returns of A and B": said in the plural, it is of both.
      if (lead.chain.every((op) => !op.after) && lead.chain.some((op) => op.pl)) {
        this.alternatives.push({ ...node, args: node.args });
        node.args = each;
        this.deep = true;
      } else this.alternatives.push({ ...node, args: each });
    }
    if (takesWindow && node.length == null) this.open.push(node);
    return { chain: [], core: node };
  }

  /** An account: sides joined by signs, and what is said of the whole after it. */
  expression(antecedent: Tree | null): Operand | null {
    const first = this.operand(null, antecedent);
    if (!first || first.ell) return null;
    let operands: Operand[] = [this.tight(first, null, true)];
    let signs: Array<Sign | "share"> = [];
    const whole = (): Operand => collapse(operands, signs, this);
    for (;;) {
      const token = this.peek();
      if (!token) break;
      const afterComma = token.k === "comma";
      const said = afterComma ? this.peek(1) : token;
      // "…, variación interanual": an operation after a comma with nothing after it to read is said of what came before.
      const trailing = afterComma && said?.k === "op" && !said.flex && !this.startsOperand(this.peek(2));
      if (afterComma && (said?.k === "bin" || said?.k === "share") && operands.length > 1) {
        // "A menos B, todo dividido por C": what comes after the comma reads the whole account before it.
        operands = [{ chain: [], core: fold(whole()) }];
        signs = [];
        // A share after a comma is what the flat reading always wrote. A sign after one is not.
        if (said.k === "bin") this.deep = true;
        this.pos += 1;
        continue;
      }
      if (said?.k === "post" || (said?.k === "op" && said.flex && said.op.length != null) || trailing) {
        const op: Op = said.k === "op" ? (said.flex ? { ...said.op, fn: "sum", after: true } : { ...said.op, after: true }) : said.op;
        const last = operands[operands.length - 1] as Operand;
        const parallel = operands.length > 1 && (operands[0] as Operand).chain.some((item) => item.fn === op.fn);
        const bind: Bind = afterComma ? "loose" : said.k === "post" ? said.bind : "loose";
        this.pos += afterComma ? 2 : 1;
        if (!FLAT.has(op.fn)) this.deep = true;
        if (bind !== "loose" || parallel) {
          operands[operands.length - 1] = { ...last, chain: [op, ...last.chain] };
          if (operands.length > 1) this.deep = true;
          continue;
        }
        // Said of everything before it. Said without a comma after an account, it may also read its last side only.
        if (!afterComma && operands.length > 1) {
          const other = [...operands.slice(0, -1), { ...last, chain: [op, ...last.chain] }];
          this.alternatives.push(fold(collapse(other, signs, null)));
        }
        const all = whole();
        operands = [{ chain: [op, ...all.chain], core: all.core }];
        signs = [];
        continue;
      }
      if (said?.k === "dist") {
        // "…cuánto por encima de su media de 200 ruedas": what was read so far, against an account of itself.
        const save = this.pos;
        if (afterComma) this.pos += 1;
        const op = this.against();
        if (!op) {
          this.pos = save;
          break;
        }
        operands = [{ chain: [op], core: fold(whole()) }];
        signs = [];
        continue;
      }
      if (afterComma) break;
      if (token.k === "win") {
        const waiting = this.open.pop();
        this.pos += 1;
        if (waiting) {
          waiting.length = token.length;
          if ("t" in waiting) waiting.moving = true;
        }
        continue;
      }
      if (token.k === "bin" || token.k === "share") {
        const save = this.pos;
        this.pos += 1;
        const last = operands[operands.length - 1] as Operand;
        const other = this.operand(innermost(last.core), fold(operands.length > 1 ? collapse(operands, signs, null) : last));
        if (!other) {
          this.pos = save;
          break;
        }
        // "A menos su media móvil de 12 meses": the second side is the first under one more operation.
        if (other.own) this.deep = true;
        operands.push(this.tight(other, operands[0] as Operand, true));
        signs.push(token.k === "share" ? "share" : token.op);
        continue;
      }
      break;
    }
    return whole();
  }
}

/** The operations over one side, as a key to compare two sides by. A lag is left out where the widget of a pair takes it. */
const chainKey = (operand: Operand, withLag: boolean): string =>
  operand.chain
    .filter((op) => withLag || op.fn !== "lag")
    .map((op) => `${op.fn}:${op.length ?? ""}:${op.step ?? ""}`)
    .join(">");
/** One operation the flat reading knows, or none, said alike of every side: the flat reading writes that. */
const saidAlike = (sides: Operand[], withLag: boolean): boolean => {
  const keys = sides.map((side) => chainKey(side, withLag));
  const kept = (sides[0] as Operand).chain.filter((op) => withLag || op.fn !== "lag");
  return keys.every((key) => key === keys[0]) && kept.length <= 1 && kept.every((op) => FLAT.has(op.fn));
};

/** Whether an account or a statistic of several series has a shape the flat reading cannot write. */
function headIsDeep(node: Extract<Tree, { t: "head" }>, args: Operand[]): boolean {
  if (node.fn === "min" || node.fn === "max" || node.fn === "mean") return true;
  // A fit reads changes when nothing is said. With an operation said of a side, it reads what was said.
  if (node.fn === "resid" || node.fn === "fit" || node.fn === "beta") return args.some((arg) => arg.chain.length > 0);
  // A correlation with no window is the widget of a pair, which takes a lag of its own.
  if (node.fn === "corr") return !saidAlike(args, node.moving || node.length != null);
  return !saidAlike(args, true);
}

/** The series a phrase is about, under the operations over it. */
function innermost(tree: Tree): Tree | null {
  if (tree.t === "name") return tree;
  if (tree.t === "un") return innermost(tree.of);
  return null;
}

/** Where the phrase a pronoun stands for starts in a chain of operations: at the outermost one it agrees with. */
function agreeing(chain: Op[], ell: { g: Gender | null; pl: boolean }): number {
  if (ell.g == null) return 0;
  const at = chain.findIndex((op) => op.g === ell.g && op.pl === ell.pl);
  return at < 0 ? 0 : at;
}

const isAtom = (tree: Tree): boolean => tree.t === "name" || tree.t === "num" || (tree.t === "un" && (tree.op.fn === "real" || tree.op.fn === "dollars") && tree.of.t === "name");

/** Two sides and the sign between them, with the operations that read both lifted over the account. */
function combine(left: Operand, sign: Sign | "share", right: Operand, reader: Reader | null): Operand {
  const join = (l: Tree, r: Tree): Tree => (sign === "share" ? { t: "head", fn: "share", args: [l, r], length: null, moving: false } : { t: "bin", op: sign, l, r });
  // "La volatilidad de A menos la de B": the pronoun stands for the phrase it agrees with, read over the other series.
  if (right.ell) {
    const at = agreeing(left.chain, right.ell);
    const inner = left.chain.slice(at);
    if (reader) reader.deep = true;
    return { chain: left.chain.slice(0, at), core: join(fold({ chain: inner, core: left.core }), fold({ chain: [...right.chain, ...inner], core: right.core })) };
  }
  if (right.chain.length > 0 && left.chain.length > 0) {
    // "Media móvil de la variación interanual de A menos la variación interanual de B": the second side starts where
    // the first says the same operation, and what was said before that reads the account.
    const at = left.chain.findIndex((op) => op.fn === (right.chain[0] as Op).fn);
    // One operation said alike before each side is what the flat reading already writes.
    if (reader && !(at === 0 && saidAlike([left, right], true))) reader.deep = true;
    if (at > 0) return { chain: left.chain.slice(0, at), core: join(fold({ chain: left.chain.slice(at), core: left.core }), fold(right)) };
    return { chain: [], core: join(fold(left), fold(right)) };
  }
  // "Media móvil de A menos B": the operations read the account, which is how the request was always read.
  if (right.chain.length === 0 && left.chain.length > 0 && isAtom(right.core)) {
    // "La variación interanual del salario menos la inflación interanual": an amount turned into a rate, less a series
    // that is a rate already. Read over the account, the change would be taken of an amount less a percentage.
    const turned = left.chain.some((op) => op.fn === "yoy" || op.fn === "pct" || op.fn === "change");
    if ((sign === "-" || sign === "+") && turned && left.core.t === "name" && !left.core.percent && right.core.t === "name" && right.core.percent) {
      if (reader) reader.deep = true;
      return { chain: [], core: join(fold(left), fold(right)) };
    }
    if (reader && isAtom(left.core) && right.core.t !== "num") reader.alternatives.push(join(fold(left), fold({ chain: left.chain, core: right.core })));
    return { chain: left.chain, core: join(left.core, right.core) };
  }
  if (reader && right.chain.length > 0) reader.deep = true;
  return { chain: [], core: join(fold(left), fold(right)) };
}

function collapse(operands: Operand[], signs: Array<Sign | "share">, reader: Reader | null): Operand {
  let sides = [...operands];
  let between = [...signs];
  for (const level of [["*", "/", "share"], ["+", "-"]]) {
    const nextSides: Operand[] = [sides[0] as Operand];
    const nextBetween: Array<Sign | "share"> = [];
    between.forEach((sign, position) => {
      const right = sides[position + 1] as Operand;
      if (level.includes(sign)) nextSides[nextSides.length - 1] = combine(nextSides[nextSides.length - 1] as Operand, sign, right, reader);
      else {
        nextSides.push(right);
        nextBetween.push(sign);
      }
    });
    sides = nextSides;
    between = nextBetween;
  }
  return sides[0] as Operand;
}

interface Written {
  expr: string;
  label: string;
  /** How tightly the outermost sign binds: 1 a sum, 2 a product, 3 a power, 4 a call or a series. */
  rank: number;
  /** Already a change, a rate or a balance: its volatility is read as it is. */
  changed: boolean;
}

const NAMES: Record<ComposeLocale, Record<string, string>> = {
  es: {
    ma: "Media móvil", sum: "Suma móvil", lag: "Rezago", change: "Variación %", yoy: "Variación interanual", pct: "Variación %", diff: "Variación absoluta", cumsum: "Acumulado",
    index: "Índice base 100", log: "Logaritmo", exp: "Exponencial", abs: "Valor absoluto", sqrt: "Raíz cuadrada", square: "Cuadrado", cube: "Cubo", high: "Máximo", low: "Mínimo",
    range: "Rango entre máximo y mínimo", drawdown: "Caída % desde el máximo", cummax: "Máximo histórico a cada fecha", cummin: "Mínimo histórico a cada fecha",
    drawdownall: "Caída % desde el máximo histórico", std: "Volatilidad", zscore: "Z-score", trend: "Tendencia lineal", detrended: "Desvío de tendencia",
    corr: "Correlación móvil", beta: "Beta móvil", resid: "Residuo", fit: "Ajuste", min: "Mínimo", max: "Máximo", mean: "Promedio",
  },
  en: {
    ma: "Moving average", sum: "Rolling sum", lag: "Lag", change: "% change", yoy: "Year-over-year change", pct: "% change", diff: "Absolute change", cumsum: "Running total",
    index: "Index, base 100", log: "Logarithm", exp: "Exponential", abs: "Absolute value", sqrt: "Square root", square: "Square", cube: "Cube", high: "High", low: "Low",
    range: "Range between high and low", drawdown: "% fall from the high", cummax: "All-time high at each date", cummin: "All-time low at each date",
    drawdownall: "% fall from the all-time high", std: "Volatility", zscore: "Z-score", trend: "Linear trend", detrended: "Deviation from trend",
    corr: "Rolling correlation", beta: "Rolling beta", resid: "Residual", fit: "Fit", min: "Lesser", max: "Greater", mean: "Average",
  },
};

/** A tree in formula notation and in words. Null when a part of it cannot be written. */
function write(tree: Tree, input: ComposeInput, used: Set<string>): Written | null {
  const es = input.locale === "es";
  const names = NAMES[input.locale];
  const of = es ? "de" : "of";
  const group = (item: Written, rank: number): string => (item.rank < rank ? `(${item.expr})` : item.expr);
  const said = (item: Written): string => (item.rank < 4 ? `(${item.label})` : item.label);
  if (tree.t === "name") {
    const name = input.names[tree.i];
    return name ? { expr: name.expr, label: name.title, rank: /^\[[^\]]+\]$/.test(name.expr) ? 4 : 0, changed: !name.level } : null;
  }
  if (tree.t === "num") return { expr: String(tree.v), label: String(tree.v), rank: 4, changed: true };
  if (tree.t === "bin") {
    const l = write(tree.l, input, used);
    const r = write(tree.r, input, used);
    if (!l || !r) return null;
    used.add(tree.op);
    const rank = tree.op === "+" || tree.op === "-" ? 1 : 2;
    const sign = { "+": "+", "-": "−", "*": "×", "/": "/" }[tree.op];
    const side = (item: Written, right: boolean) => (item.rank < rank || (right && item.rank === rank) ? `(${item.label})` : item.label);
    return {
      expr: `${group(l, rank)} ${tree.op} ${r.rank <= rank ? `(${r.expr})` : r.expr}`,
      label: `${side(l, false)} ${sign} ${side(r, true)}`,
      rank,
      changed: tree.op === "-" || l.changed || r.changed,
    };
  }
  if (tree.t === "head") {
    const args = tree.args.map((arg) => write(arg, input, used));
    if (args.some((arg) => arg == null)) return null;
    const [a, b] = args as [Written, Written];
    const rest = args as Written[];
    const and = es ? "y" : "and";
    const listed = (items: Written[]) => (items.length <= 1 ? (items[0]?.label ?? "") : `${items.slice(0, -1).map((item) => item.label).join(", ")} ${and} ${items[items.length - 1]?.label}`);
    const periods = (fallback: number) => Math.min(MAX_PERIODS, Math.max(3, (tree.length ? input.periods(tree.length, true) : null) ?? fallback));
    switch (tree.fn) {
      case "minus":
        used.add("-");
        return { expr: `${group(a, 1)} - ${b.rank <= 1 ? `(${b.expr})` : b.expr}`, label: `${said(a)} − ${said(b)}`, rank: 1, changed: true };
      case "ratio":
        used.add("/");
        return { expr: `${group(a, 2)} / ${b.rank <= 2 ? `(${b.expr})` : b.expr}`, label: `${said(a)} / ${said(b)}`, rank: 2, changed: a.changed || b.changed };
      case "gap":
        // "La brecha entre A y B, en %": how far the first stands over the second.
        used.add("/").add("gap");
        return { expr: `(${group(a, 2)} / ${b.rank <= 2 ? `(${b.expr})` : b.expr} - 1) * 100`, label: es ? `Brecha % de ${said(a)} sobre ${said(b)}` : `% gap of ${said(a)} over ${said(b)}`, rank: 2, changed: true };
      case "share":
        used.add("/");
        return { expr: `${group(a, 2)} / ${b.rank <= 2 ? `(${b.expr})` : b.expr} * 100`, label: es ? `${said(a)} como % de ${said(b)}` : `${said(a)} as % of ${said(b)}`, rank: 2, changed: a.changed || b.changed };
      case "plus":
        used.add("+");
        return { expr: rest.map((item) => group(item, 1)).join(" + "), label: rest.map(said).join(" + "), rank: 1, changed: rest.some((item) => item.changed) };
      case "times":
        used.add("*");
        return { expr: rest.map((item) => group(item, 2)).join(" * "), label: rest.map(said).join(" × "), rank: 2, changed: rest.some((item) => item.changed) };
      case "mean":
        used.add("+").add("/");
        return { expr: `(${rest.map((item) => group(item, 1)).join(" + ")}) / ${rest.length}`, label: `${names.mean} ${of} ${listed(rest)}`, rank: 2, changed: rest.some((item) => item.changed) };
      case "min":
      case "max":
        used.add(tree.fn);
        return { expr: `${tree.fn}(${a.expr}, ${b.expr})`, label: es ? `${names[tree.fn]} entre ${a.label} y ${b.label}` : `${names[tree.fn]} of ${a.label} and ${b.label}`, rank: 4, changed: a.changed || b.changed };
      case "corr":
      case "beta": {
        const n = periods(input.defaults.together);
        used.add(tree.fn);
        const window = `(${n} ${input.unit})`;
        const label =
          tree.fn === "corr"
            ? es
              ? `${names.corr} ${window} entre ${a.label} y ${b.label}`
              : `${names.corr} ${window} of ${a.label} and ${b.label}`
            : es
              ? `${names.beta} ${window} de ${a.label} respecto de ${b.label}`
              : `${names.beta} ${window} of ${a.label} on ${b.label}`;
        return { expr: `${tree.fn}(${a.expr}, ${b.expr}, ${n})`, label, rank: 4, changed: true };
      }
      case "resid":
      case "fit": {
        used.add(tree.fn);
        const others = rest.slice(1);
        return {
          expr: `${tree.fn}(${rest.map((item) => item.expr).join(", ")})`,
          label: es ? `${names[tree.fn]} de ${a.label} contra ${listed(others)}` : `${names[tree.fn]} of ${a.label} on ${listed(others)}`,
          rank: 4,
          changed: tree.fn === "resid" || a.changed,
        };
      }
    }
  }
  const { op } = tree;
  if (op.fn === "above") {
    const ref = op.ref ?? [];
    const [only] = ref;
    // Against its high of a window, its all-time high or its trend, it is the fall or the deviation that already has a name.
    // "Su tendencia lineal" says which trend: the straight line, not the one fitted to the logarithm.
    const named: Fn | null =
      ref.length !== 1 || !only ? null : only.fn === "high" ? "drawdown" : only.fn === "cummax" ? "drawdownall" : only.fn === "trend" && !/lineal|linear/.test(only.word) ? "detrended" : null;
    if (named && only) return write({ t: "un", op: { ...only, fn: named }, of: tree.of }, input, used);
    const inner = write(tree.of, input, used);
    const against = write(fold({ chain: ref, core: tree.of }), input, used);
    if (!inner || !against) return null;
    used.add("above");
    // A level stands a percent over its reference. What is already a rate or a change stands so many points over it.
    if (inner.changed) {
      used.add("-");
      return { expr: `${group(inner, 1)} - ${against.rank <= 1 ? `(${against.expr})` : against.expr}`, label: `${said(inner)} − ${said(against)}`, rank: 1, changed: true };
    }
    used.add("/");
    return {
      expr: `(${group(inner, 2)} / ${against.rank <= 2 ? `(${against.expr})` : against.expr} - 1) * 100`,
      label: es ? `${said(inner)} respecto de ${against.label}, en %` : `${said(inner)} against ${against.label}, in %`,
      rank: 2,
      changed: true,
    };
  }
  const inner = write(tree.of, input, used);
  if (!inner) return null;
  const asked = op.length ? input.periods(op.length, op.fn !== "lag") : null;
  const periods = (fallback: number, least = 2) => Math.min(MAX_PERIODS, Math.max(least, asked ?? fallback));
  const windowed = (name: string, n: number) => `${name} (${n} ${input.unit}) ${of} ${said(inner)}`;
  const plain = (name: string) => `${name} ${of} ${said(inner)}`;
  const call = (fn: string, n?: number): string => {
    used.add(fn);
    return n == null ? `${fn}(${inner.expr})` : `${fn}(${inner.expr}, ${n})`;
  };
  switch (op.fn) {
    case "ma":
    case "sum": {
      const n = periods(op.fn === "ma" ? input.defaults.smooth : input.defaults.window);
      return { expr: call(op.fn, n), label: windowed(names[op.fn] as string, n), rank: 4, changed: inner.changed };
    }
    case "acc": {
      if (asked == null) return { expr: call("cumsum"), label: plain(names.cumsum as string), rank: 4, changed: inner.changed };
      const n = periods(input.defaults.window);
      return { expr: call("sum", n), label: windowed(names.sum as string, n), rank: 4, changed: inner.changed };
    }
    case "lag": {
      const n = periods(1, 1);
      return { expr: call("lag", n), label: windowed(names.lag as string, n), rank: 4, changed: inner.changed };
    }
    case "high":
    case "low": {
      const n = periods(input.defaults.year);
      return { expr: call(op.fn, n), label: windowed(names[op.fn] as string, n), rank: 4, changed: inner.changed };
    }
    case "range": {
      const n = periods(input.defaults.year);
      used.add("high").add("low").add("-");
      return { expr: `high(${inner.expr}, ${n}) - low(${inner.expr}, ${n})`, label: windowed(names.range as string, n), rank: 1, changed: true };
    }
    case "cummax":
    case "cummin":
      return { expr: call(op.fn), label: plain(names[op.fn] as string), rank: 4, changed: inner.changed };
    case "drawdownall":
      used.add("cummax").add("/");
      return { expr: `(${group(inner, 2)} / cummax(${inner.expr}) - 1) * 100`, label: plain(names.drawdownall as string), rank: 2, changed: true };
    case "drawdown": {
      const n = periods(input.defaults.year);
      used.add("high").add("/");
      return { expr: `(${group(inner, 2)} / high(${inner.expr}, ${n}) - 1) * 100`, label: windowed(names.drawdown as string, n), rank: 2, changed: true };
    }
    case "std": {
      const n = periods(input.defaults.window);
      used.add("std");
      // A level moves in percent. What is already a change, a rate or a balance is measured as it is.
      if (!inner.changed) used.add("pct");
      return {
        expr: `std(${inner.changed ? inner.expr : `pct(${inner.expr})`}, ${n})`,
        label: inner.changed ? windowed(names.std as string, n) : `${names.std} (${n} ${input.unit}) ${of} ${names.pct} ${of} ${said(inner)}`,
        rank: 4,
        changed: true,
      };
    }
    case "zscore": {
      const n = periods(input.defaults.normal);
      return { expr: call("zscore", n), label: windowed(names.zscore as string, n), rank: 4, changed: true };
    }
    case "change": {
      const n = periods(1, 1);
      return { expr: call("change", n), label: windowed(names.change as string, n), rank: 4, changed: true };
    }
    case "pct": {
      // "Variación mensual" of a daily series is a change over a month of sessions, not over one session.
      const n = op.step ? Math.min(MAX_PERIODS, input.periods(op.step, false) ?? 1) : 1;
      if (n > 1) return { expr: call("change", n), label: windowed(names.change as string, n), rank: 4, changed: true };
      // A rate that goes from 30% to 33% moved three points, not ten percent.
      const name = tree.of.t === "name" ? input.names[tree.of.i] : undefined;
      if (name?.rate && !/porcentual|percent|%|retorno|return|rendimiento/.test(op.word)) return { expr: call("diff"), label: plain(names.diff as string), rank: 4, changed: true };
      return { expr: call("pct"), label: plain(names.pct as string), rank: 4, changed: true };
    }
    case "yoy":
    case "diff":
      return { expr: call(op.fn), label: plain(names[op.fn] as string), rank: 4, changed: true };
    case "cumsum":
    case "index":
    case "log":
    case "exp":
    case "abs":
    case "sqrt":
    case "trend":
      return { expr: call(op.fn), label: plain(names[op.fn] as string), rank: 4, changed: op.fn === "abs" || op.fn === "trend" ? inner.changed : op.fn !== "cumsum" && op.fn !== "index" };
    case "square":
    case "cube": {
      used.add("^");
      return { expr: `${inner.rank < 4 ? `(${inner.expr})` : inner.expr} ^ ${op.fn === "square" ? 2 : 3}`, label: plain(names[op.fn] as string), rank: 3, changed: inner.changed };
    }
    case "detrended": {
      used.add("trend");
      return {
        expr: inner.changed ? `${group(inner, 1)} - trend(${inner.expr})` : `(${group(inner, 2)} / exp(trend(log(${inner.expr}))) - 1) * 100`,
        label: plain(names.detrended as string),
        rank: inner.changed ? 1 : 2,
        changed: true,
      };
    }
    case "real":
    case "dollars": {
      const by = op.fn === "real" ? input.deflator : input.dollar;
      if (!by) return null;
      if (inner.expr.includes(by.expr)) return inner;
      used.add("/");
      return { expr: `${group(inner, 2)} / ${by.expr}`, label: es ? `${said(inner)} / ${by.title}` : `${said(inner)} / ${by.title}`, rank: 2, changed: inner.changed };
    }
  }
}

/** The request read as operations over series. Null when it is not one, so every other reading stays as it was. */
export function readComposition(input: ComposeInput): Composition | null {
  const lexed = lex(input.text, input.names);
  // "En %" changes how an account is written and reads nothing by itself: it is taken out and applied at the end.
  const percent = lexed.some((token) => token.k === "pc");
  const tokens = lexed.filter((token) => token.k !== "pc");
  const start = tokens.findIndex((token) => token.k === "op" || token.k === "head" || token.k === "name" || token.k === "prewin");
  if (start < 0) return null;
  const reader = new Reader(tokens, input.names);
  reader.pos = start;
  const first = reader.expression(null);
  if (!first) return null;
  type Item = { tree: Tree; operand: Operand; mark: ComposeMark | null };
  const items: Item[] = [{ tree: fold(first), operand: first, mark: null }];
  /** One more operation over lines already read. */
  const over = (item: Item, ops: Op[]): void => {
    item.operand = { chain: [...ops, ...item.operand.chain], core: item.operand.core };
    item.tree = fold(item.operand);
  };
  let unsure = false;
  let possessed = false;
  let crossed = false;
  // "El IPC, su variación mensual y su variación interanual": a "su" after a line that was itself "su …" stands for
  // the same series as that one, not for its result. "Esa media", "that ratio" are what point at a result.
  let subject = null as { item: Item; of: Tree } | null;
  for (;;) {
    reader.said = items.map((item) => item.tree);
    const token = reader.peek();
    if (!token) break;
    const last = items[items.length - 1] as Item;
    if (token.k === "mark") {
      last.mark = token.mark;
      reader.pos += 1;
      continue;
    }
    if (token.k === "range") {
      reader.pos += 1;
      continue;
    }
    // "RIPTE y haber mínimo, los dos en términos reales", "…, las dos con su variación interanual": said once of every line.
    const skip = token.k === "comma" || token.k === "sep" ? 1 : 0;
    if (items.length > 1 && reader.peek(skip)?.k === "all") {
      const save = reader.pos;
      reader.pos += skip + 1;
      if (reader.peek()?.k === "sep") reader.pos += 1;
      if (reader.peek()?.k === "poss") reader.pos += 1;
      const ops = reader.trailing();
      if (ops.length === 0) {
        reader.pos = save;
        break;
      }
      for (const item of items) over(item, ops);
      reader.deep = true;
      continue;
    }
    // "…suavizada con media de 3 meses y cuánto cayó desde su máximo histórico": one more thing said of the last line.
    if (token.k === "sep" && /^(?:y|e|and)$/.test(token.word) && (reader.peek(1)?.k === "post" || reader.peek(1)?.k === "dist")) {
      reader.pos += 1;
      continue;
    }
    if (token.k === "dist") {
      const op = reader.against();
      if (!op) break;
      over(last, [op]);
      continue;
    }
    // "…on one chart, rebased to 100": what is said after the last line, past words that only place the chart.
    if (token.k === "post" || (token.k === "op" && !(reader.peek(1)?.k === "name" || reader.peek(1)?.k === "op" || reader.peek(1)?.k === "head"))) {
      const ops = reader.trailing();
      if (ops.length === 0) break;
      over(last, ops);
      continue;
    }
    if (token.k !== "sep" && token.k !== "comma" && !(token.k === "bin" && token.op === "+")) break;
    // "…, la desocupación, y la variación mensual del IPC núcleo": the comma before the last "y" of a list joins nothing by itself.
    const after = reader.peek(1);
    if (token.k === "comma" && after?.k === "sep" && /^(?:y|e|and)$/.test(after.word)) {
      reader.pos += 1;
      continue;
    }
    // "A contra B", "A junto a B", "A con B" set two series against each other. A comma or "y" lists lines.
    if (!(token.k === "comma" || (token.k === "sep" && /^(?:y|e|and)$/.test(token.word)))) crossed = true;
    const next = reader.peek(1);
    const save = reader.pos;
    if (next?.k === "poss") {
      // "…con su media móvil de 12 meses": another line, the same series under one more operation.
      reader.pos += 1;
      const of: Tree = subject?.item === last ? subject.of : last.tree;
      const own = reader.operand(null, of);
      if (!own) {
        reader.pos = save;
        break;
      }
      const item: Item = { tree: fold(own), operand: own, mark: null };
      items.push(item);
      subject = { item, of };
      // "X y su diferencia" is one line, the operation over what was just said, and stays with the reading that
      // always took it. Said with "con", or with a mark for each, it is a second line.
      if (!(token.k === "sep" && /^(?:y|e|and)$/.test(token.word))) reader.deep = true;
      else possessed = true;
      continue;
    }
    if (next?.k === "ell") {
      // "La volatilidad de A contra la de B": two lines, the same phrase over each series.
      reader.pos += 1;
      const own = reader.operand(null, null);
      if (!own?.ell) {
        reader.pos = save;
        break;
      }
      const lead = (items[0] as { operand: Operand }).operand;
      const stood: Operand = { chain: [...own.chain, ...lead.chain.slice(agreeing(lead.chain, own.ell))], core: own.core };
      items.push({ tree: fold(stood), operand: stood, mark: null });
      reader.deep = true;
      continue;
    }
    if (next?.k === "op" || next?.k === "head" || next?.k === "name" || next?.k === "prewin") {
      reader.pos += 1;
      const own = reader.expression(last.tree);
      if (!own) {
        reader.pos = save;
        break;
      }
      // "La raíz cuadrada de A y de B": a bare series after operations said once reads them too. Joined by any other
      // word ("contra B", "con B") the sentence does not say, and this reading does not answer for it.
      const lead = (items[0] as { operand: Operand }).operand;
      // What was said after the first series ("A rezagada 3 meses contra B") is about that one alone.
      const shared = lead.chain.filter((op) => !op.after);
      if (own.chain.length === 0 && own.core.t === "name" && shared.length > 0 && isAtom(lead.core)) {
        if (token.k === "sep" && /^(?:y|e|and)$/.test(token.word)) {
          const stood: Operand = { chain: shared, core: own.core };
          items.push({ tree: fold(stood), operand: stood, mark: null });
          continue;
        }
        unsure = true;
      }
      items.push({ tree: fold(own), operand: own, mark: null });
      continue;
    }
    break;
  }
  const end = reader.pos;
  // "GGAL and YPF year-over-year changes", "la soja y el maíz en base 100", "A y B suavizadas": an operation said after
  // the last of several bare series, in the plural or of a kind that only makes sense of all of them, reads each one.
  const isBare = (item: Item) => item.operand.chain.length === 0 && isAtom(item.operand.core);
  const told = items.findIndex((item) => !isBare(item));
  if (told > 0) {
    const tail = items[told] as Item;
    let own: Op[] = tail.operand.chain;
    let bare: Tree = tail.operand.core;
    while (own.length === 0 && bare.t === "un" && bare.op.after) {
      own = [bare.op];
      bare = bare.of;
    }
    if (own.length > 0 && isAtom(bare) && own.every((op) => op.after) && own.some((op) => op.pl || op.fn === "index")) {
      for (const item of items.slice(0, told)) over(item, own);
      // One operation the flat reading knows, said of every series, is what that reading already draws.
      const flat = own.length === 1 && FLAT.has((own[0] as Op).fn) && items.length === told + 1;
      if (!flat) reader.deep = true;
    }
  }
  // "La brecha entre A y B, en %": the percent the first stands over the second, and not their quotient.
  const turned = { any: false };
  if (percent) {
    const turn = (tree: Tree): void => {
      if (tree.t === "un") turn(tree.of);
      else if (tree.t === "bin") {
        turn(tree.l);
        turn(tree.r);
      } else if (tree.t === "head") {
        if (tree.apart && (tree.fn === "ratio" || tree.fn === "minus")) {
          tree.fn = "gap";
          turned.any = true;
        }
        tree.args.forEach(turn);
      }
    };
    for (const item of items) turn(item.tree);
  }
  if (possessed && items.some((item) => item.mark != null)) reader.deep = true;
  // "El EMAE, la desocupación y la variación mensual del IPC núcleo": an operation said before one of several series is
  // of that one. The flat reading would take it of all of them.
  if (items.some(isBare) && items.some((item) => !item.operand.own && item.operand.chain.some((op) => !op.after))) reader.deep = true;
  // "Oro y plata, y la relación oro/plata", "el blue en variación interanual, el Brent medido en onzas de oro": lines
  // that are not the same thing said of each series. The flat reading draws the series and one operation over all.
  const shape = (item: Item) => (isAtom(item.operand.core) ? item.operand.chain.map((op) => `${op.fn}:${op.length ?? ""}:${op.step ?? ""}`).join(",") : "account");
  if (!crossed && !possessed && items.some((item) => shape(item) === "account") && new Set(items.map(shape)).size > 1) reader.deep = true;
  // "La media móvil de A en barras y la de B en línea": a mark for each line, over lines that are not plain series,
  // is a chart of mixed marks that the flat reading does not draw.
  if (items.length > 1 && new Set(items.map((item) => item.mark)).size > 1 && items.some((item) => item.tree.t !== "name")) reader.deep = true;
  if (reader.heads.some((head) => headIsDeep(head.node, head.args))) reader.deep = true;
  // A word with no reading inside what was read: the sentence says something this reading does not know.
  const strange = tokens.slice(start, end).some((token) => token.k === "word");
  const leftOver = tokens.slice(end).some((token) => token.k === "op" || token.k === "head" || token.k === "name" || token.k === "bin" || token.k === "share" || token.k === "post" || token.k === "ell" || token.k === "dist");
  const before =tokens.slice(0, start).some((token) => token.k === "post" || token.k === "bin");
  const used = new Set<string>();
  const seen = new Set<number>();
  const visit = (tree: Tree): void => {
    if (tree.t === "name") seen.add(tree.i);
    else if (tree.t === "un") visit(tree.of);
    else if (tree.t === "bin") {
      visit(tree.l);
      visit(tree.r);
    } else if (tree.t === "head") tree.args.forEach(visit);
  };
  // A correlation said with no window sets two series against each other: it is not a line.
  const only = items.length === 1 ? (items[0] as { tree: Tree }).tree : null;
  const pair = only?.t === "head" && only.fn === "corr" && !only.moving && only.length == null;
  const trees = pair && only?.t === "head" ? only.args.map((tree) => ({ tree, mark: null as ComposeMark | null })) : items.map((item) => ({ tree: item.tree, mark: item.mark }));
  const series: ComposedSeries[] = [];
  const recounted = new Map<string, string>();
  for (const { tree, mark } of trees) {
    visit(tree);
    // Each line is a formula of its own, computed on the calendar of the series in it: "la soja interanual y el riesgo
    // país con media de 10 ruedas" counts the ten sessions on the daily series, whatever the soy is published in.
    const inLine = new Set<number>();
    const collect = (node: Tree): void => {
      if (node.t === "name") inLine.add(node.i);
      else if (node.t === "un") collect(node.of);
      else if (node.t === "bin") {
        collect(node.l);
        collect(node.r);
      } else if (node.t === "head") node.args.forEach(collect);
    };
    collect(tree);
    const own = !pair && trees.length > 1 && input.line ? input.line([...inLine]) : null;
    const base = own ? { ...input, ...own } : input;
    // "Media de 20 ruedas" of a series that comes once a month: the window is counted in months, and the reply says so.
    const counts = (length: string, counted: boolean): number | null => {
      const n = base.periods(length, counted);
      if (n != null && SHORT_UNIT.test(length) && !SHORT_UNIT.test(base.unit)) recounted.set(length.trim(), base.unit);
      return n;
    };
    const written = write(tree, { ...base, periods: counts }, used);
    if (!written) return null;
    const parsed = parseFormula(written.expr);
    if (!parsed.ok) return null;
    series.push({ expr: parsed.text, label: written.label, name: tree.t === "name" ? tree.i : null, mark });
  }
  if (pair) used.add("corr");
  const alternatives: Array<{ expr: string; label: string }> = [];
  if (items.length === 1 && !pair) {
    for (const tree of reader.alternatives) {
      const written = write(tree, input, new Set());
      const parsed = written ? parseFormula(written.expr) : null;
      if (!written || !parsed?.ok || parsed.text === series[0]?.expr || alternatives.some((item) => item.expr === parsed.text)) continue;
      alternatives.push({ expr: parsed.text, label: written.label });
    }
  }
  let rest = input.text;
  for (const token of tokens.slice(start, end)) {
    if (token.k === "range" || token.k === "word") continue;
    rest = `${rest.slice(0, token.at)}${" ".repeat(token.end - token.at)}${rest.slice(token.end)}`;
  }
  // "En %" said of an account that is not a percent and cannot be turned into one: the request asks for something this reading did not write.
  const percentLost = percent && !turned.any && !["pct", "change", "yoy", "above", "high", "cummax", "trend", "std"].some((fn) => used.has(fn));
  const holds = !leftOver && !before && !unsure && seen.size === input.names.length;
  return {
    series,
    pair,
    deep: reader.deep || turned.any,
    complete: !strange && !percentLost && holds,
    unread: (strange || percentLost) && holds ? [...tokens.slice(start, end).flatMap((token) => (token.k === "word" ? [token.w] : [])), ...(percentLost ? ["%"] : [])] : [],
    whole: !tokens.some((token) => token.k === "word"),
    functions: [...used],
    alternatives: alternatives.slice(0, 2),
    rest,
    recounted: [...recounted].map(([said, unit]) => ({ said, unit })),
  };
}

/** A length said in sessions, days or weeks, or the name of such a calendar. Without accents. */
const SHORT_UNIT = /(?<![a-z])(?:ruedas?|dias?|jornadas?|sesion(?:es)?|semanas?|sessions?|days?|weeks?)(?![a-z])/;

/** The operations a request names in so many words, for checking that a reply left none out. Only the unmistakable ones. */
/**
 * True when a phrase says operations and nothing else: "variación interanual", "promedio móvil de 30 días". Such a
 * phrase is part of many titles ("M2 privado, variación interanual del promedio móvil…") and names none of them.
 */
export function saysOnlyOperations(text: string): boolean {
  const tokens = lex(text, []);
  const says = (token: Token) => token.k === "op" || token.k === "post" || token.k === "head";
  return tokens.some(says) && tokens.every((token) => says(token) || token.k === "win" || token.k === "prewin" || token.k === "sep" || token.k === "poss" || token.k === "ell");
}

export function operationsSaid(text: string, names: ComposeName[]): Array<{ fn: string; word: string }> {
  const said: Array<{ fn: string; word: string }> = [];
  const strict = new Set<string>(["sqrt", "square", "cube", "high", "low", "cummax", "cummin", "range", "drawdown", "drawdownall", "abs", "exp", "resid", "fit", "min", "max", "lag", "zscore", "log"]);
  for (const token of lex(text, names)) {
    const fn = token.k === "op" || token.k === "post" ? token.op.fn : token.k === "head" ? token.fn : null;
    if (!fn || !strict.has(fn)) continue;
    const word = token.k === "head" ? token.word : token.k === "op" || token.k === "post" ? token.op.word : "";
    if (!said.some((item) => item.fn === fn)) said.push({ fn, word });
  }
  return said;
}
