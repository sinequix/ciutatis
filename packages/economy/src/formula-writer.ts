import { assist, refTitle, type AssistantContext, type AssistantReply, type GuideModel } from "./assistant.js";
import { assistWithModel, withOwnRange, withPlaceOf } from "./assistant.js";
import type { SeriesRef, WidgetDraft } from "./dashboard.js";
import { DECISION_SELECTOR, type DecisionRequest, type DecisionSeries, type ShapeAnswers } from "./decision.js";
import { FORMULA_FUNCTIONS, MAX_FORMULA_CHARS, MAX_FORMULA_SERIES, formatFormula, parseFormula } from "./formula.js";
import { MAX_GUIDE_CHARS } from "./types.js";

/**
 * A model that writes a request as a formula.
 *
 * The decision model (Clef 2) only answers closed questions: it cannot write
 * an account such as `ma(pct([a] / [b]), 3)`. When the fixed vocabulary plus
 * Clef 2 leave a request unread or half read, a text model is asked to write
 * the request in the panel's own notation. It is given the request and the
 * list of series ids and titles, and nothing of the panel.
 *
 * What it writes is only a candidate. It is checked with the parser and the
 * evaluator of `formula.ts`; a formula that does not parse, names an id the
 * panel has not got or comes out empty is dropped, and the vocabulary's reading
 * stands. When it holds up, Clef 2 is asked, as a closed question, which of the
 * two readings does what the request says. The chosen formula is applied with
 * `assist`, as a written formula, so the notation, the limits and the reply
 * text are the guide's own. Nothing the model wrote reaches the panel but the
 * canonical text of a formula that was parsed and evaluated.
 */

/** Part of the cache key and of the measurement record: change it with the prompt, and with the readings the answer is weighed against. */
export const FORMULA_WRITER_VERSION = "w8";

export interface WriterMessage {
  role: "system" | "user";
  content: string;
}
export interface WriterRequest {
  messages: WriterMessage[];
  max_tokens: number;
  temperature: number;
}

const FREQUENCY_LETTER: Record<string, string> = { D: "D", M: "M", Q: "Q", S: "S", A: "A" };

const NOTATION = `You write requests about Argentine economic data series as formulas for a dashboard. You get one request, in Spanish or English, and the list of series the dashboard has. Answer with the formula that draws what the request asks for.

NOTATION
- A series is its id between square brackets, one id in each pair of brackets, copied exactly from the list: [ad.dolar.blue] / [ad.dolar.oficial]. Never invent an id, and never write a name or a title without brackets.
- Numbers, + - * / ^ and parentheses.
- Functions. n is a whole number of periods of the series' own calendar: months for a monthly series, trading sessions for a daily one (5 = a week, 21 = a month, 63 = a quarter, 250 = a year).
  ma(x, n) mean of the last n periods       sum(x, n) sum of the last n periods
  lag(x, n) the value n periods back        change(x, n) percent change from n periods back
  yoy(x) percent change from a year back    pct(x) percent change from the previous period
  diff(x) difference with the previous period
  cumsum(x) running total                   cummax(x) highest value so far       cummin(x) lowest value so far
  index(x) rebased to 100 at the start (one argument only)      log(x) exp(x) abs(x) sqrt(x)
  min(x, y) max(x, y) the smaller or larger of two
  high(x, n) highest of the last n periods  low(x, n) lowest of the last n periods
  std(x, n) standard deviation over the last n periods
  zscore(x, n) standard deviations from the mean of the last n periods
  corr(x, y, n) rolling correlation of two series over n periods
  beta(y, x, n) rolling slope of y on x over n periods
  trend(x) the straight line that fits x over all its history
  fit(y, x1, x2, ...) what a regression of y on the others gives, and resid(y, x1, ...) what is left of y after it
- The operation goes on whatever the request says it goes on: "la variación interanual de la base sobre el IPC" is yoy([base] / [ipc]), "la variación interanual de cada una" is yoy of each.
- In real terms (en términos reales, deflactado, a precios constantes) means divided by the consumer price index. In dollars means divided by a dollar exchange-rate series, as the request names it.
- To say how far x is from something in percent, divide: [x] / ma([x], n) - 1.

ANSWER
- One line with the formula and nothing else: no explanation, no code fence, no label, no quotation marks.
- Several lines in the same chart: separate the formulas with a comma. Charts that are separate: separate them with a semicolon.
- A request that is only a series draws as the series: [id].
- When the request is not something these functions can compute from the series (a policy event, a definition, a single value to read, a diagram, something no series on the list covers), answer exactly NONE.`;

const EXAMPLES = `EXAMPLES
request: el tipo de cambio mayorista en pesos constantes, con su media de tres meses
ma([bcra.monetarias.5] / [sspm.148.3_INIVELNAL_DICI_M_26], 3)
request: how much does the monetary base change every 12 months relative to reserves
change([bcra.monetarias.15] / [bcra.monetarias.1], 12)
request: volatilidad de 30 ruedas de los retornos del riesgo pais
std(pct([ad.riesgo-pais]), 30)
request: correlacion movil de 24 meses entre la variacion interanual del emae y la del ipi manufacturero
corr(yoy([sspm.143.3_NO_PR_2004_A_31]), yoy([sspm.453.1_SERIE_DESEADA_0_0_24_58]), 24)
request: el dolar blue, y por separado su variacion interanual
[ad.dolar.blue]; yoy([ad.dolar.blue])
request: que paso con el dolar cuando se abrio el cepo
NONE`;

/** The request that asks a text model to write a message as a formula. The series list goes first, so providers that cache a prefix reuse it. */
export function formulaWriterRequest(message: string, catalog: DecisionSeries[]): WriterRequest {
  const text = message.trim();
  if (text.length === 0 || text.length > MAX_GUIDE_CHARS) throw new Error("the message is empty or too long");
  const lines = catalog.map((item) => `${item.id} | ${item.title} (${FREQUENCY_LETTER[item.frequency] ?? item.frequency})`);
  return {
    messages: [
      { role: "system", content: `${NOTATION}\n\n${EXAMPLES}\n\nSERIES (id | title (frequency: D daily, M monthly, Q quarterly, S half-yearly, A yearly))\n${lines.join("\n")}` },
      { role: "user", content: `request: ${text}` },
    ],
    max_tokens: 200,
    temperature: 0,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The text of a Workers AI reply, whichever of the shapes the model answers in. */
export function writerText(reply: unknown): string | null {
  if (typeof reply === "string") return reply;
  if (!isRecord(reply)) return null;
  const inner = isRecord(reply.result) ? reply.result : reply;
  if (typeof inner.response === "string") return inner.response;
  if (typeof inner.output_text === "string") return inner.output_text;
  const choices = inner.choices;
  if (Array.isArray(choices) && isRecord(choices[0]) && isRecord(choices[0].message)) {
    const content = choices[0].message.content;
    if (typeof content === "string") return content;
    if (Array.isArray(content)) return content.map((part) => (isRecord(part) && typeof part.text === "string" ? part.text : "")).join("");
  }
  const output = inner.output;
  if (Array.isArray(output)) {
    const texts: string[] = [];
    for (const item of output) {
      if (!isRecord(item) || item.type !== "message" || !Array.isArray(item.content)) continue;
      for (const part of item.content) if (isRecord(part) && typeof part.text === "string") texts.push(part.text);
    }
    if (texts.length > 0) return texts.join("");
  }
  return null;
}

/** Tokens a text model reported using, whichever names it uses. */
export function writerUsage(reply: unknown): { input: number; output: number } {
  const inner = isRecord(reply) && isRecord(reply.result) ? reply.result : reply;
  const usage = isRecord(inner) && isRecord(inner.usage) ? inner.usage : {};
  const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
  return { input: number(usage.prompt_tokens) || number(usage.input_tokens), output: number(usage.completion_tokens) || number(usage.output_tokens) };
}

/** Splits at the top level only: commas and semicolons inside a function's parentheses stay. */
function splitTop(text: string, separators: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at] ?? "";
    if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth = Math.max(0, depth - 1);
    else if (depth === 0 && separators.includes(char)) {
      parts.push(text.slice(from, at));
      from = at + 1;
    }
  }
  parts.push(text.slice(from));
  return parts.map((part) => part.trim()).filter(Boolean);
}

/** What the model wrote, cleaned of a code fence, a label or a trailing full stop. */
function strip(text: string): string {
  let out = text.trim();
  out = out.replace(/^```[a-z]*\s*/i, "").replace(/```\s*$/, "").trim();
  out = out.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).join("\n");
  out = out.replace(/^(?:formula|fórmula|answer|respuesta)\s*:\s*/i, "").replace(/^=\s*/, "");
  out = out.replace(/^`+|`+$/g, "").replace(/[.\s]+$/, "");
  return out.trim();
}

export type CheckedFormula = { ok: true; formula: string; charts: string[][] } | { ok: false; why: string };

/**
 * Checks what a writer gave against the panel's own notation and series:
 * every formula parses with `parseFormula`, names only ids the panel has,
 * comes out with finite values on the panel's calendar, and the whole reads
 * back through `assist` as formulas to draw. Returns the canonical text, the
 * one `formatFormula` writes, which is the only text that may leave this
 * function. `NONE`, an empty answer and anything with a word outside the
 * notation come back as dropped, with the reason.
 */
export function checkWrittenFormula(raw: string | null, context: AssistantContext): CheckedFormula {
  if (raw == null) return { ok: false, why: "no text" };
  const text = strip(raw);
  if (text.length === 0) return { ok: false, why: "empty" };
  if (/^none\b/i.test(text)) return { ok: false, why: "none" };
  if (text.length > MAX_GUIDE_CHARS) return { ok: false, why: "too long" };
  const charts: string[][] = [];
  for (const chart of splitTop(text.replace(/\n/g, ";"), ";")) {
    const formulas: string[] = [];
    for (const piece of splitTop(chart, ",")) {
      const parsed = parseFormula(piece);
      if (!parsed.ok) return { ok: false, why: `parse: ${parsed.error}` };
      const missing = parsed.ids.find((id) => !context.index.has(id));
      if (missing) return { ok: false, why: `unknown id ${missing}` };
      const canonical = formatFormula(parsed.node);
      if (canonical.length > MAX_FORMULA_CHARS) return { ok: false, why: "formula too long" };
      formulas.push(canonical);
    }
    if (formulas.length === 0 || formulas.length > MAX_FORMULA_SERIES) return { ok: false, why: "no formula or too many in one chart" };
    charts.push(formulas);
  }
  if (charts.length === 0 || charts.length > 4) return { ok: false, why: "no chart or too many" };
  const formula = charts.map((chart) => chart.join(", ")).join("; ");
  // The evaluator: the guide reads it back as written formulas, with data on the panel's calendar.
  const read = assist(context, formula);
  if (!read.understood) return { ok: false, why: "evaluate: the guide did not read it" };
  const drawn = widgetsOf(read);
  if (drawn.length !== charts.length || !drawn.every((widget) => widget.kind === "chart" && (widget.series ?? []).length > 0)) return { ok: false, why: "evaluate: not a chart per formula" };
  return { ok: true, formula, charts };
}

/** The widgets a reply adds. */
export function widgetsOf(reply: AssistantReply): WidgetDraft[] {
  return reply.actions.flatMap((action) => (action.type === "addWidget" ? [action.widget] : action.type === "replaceWidgets" ? action.widgets : []));
}

const exprOf = (item: SeriesRef): string | null => {
  if (!("expr" in item)) return null;
  const parsed = parseFormula(item.expr);
  return parsed.ok ? formatFormula(parsed.node) : item.expr;
};

/** The canonical text of every computed series a reply draws. */
export function replyFormulas(reply: AssistantReply): string[] {
  return widgetsOf(reply).flatMap((widget) => (widget.series ?? []).flatMap((item) => exprOf(item) ?? []));
}

/** Where a reading stands: the model's shapes say the message composes series, or the reading is missing or not plain. */
const COMPOSED_FLOOR = 0.5;

function composes(shape: ShapeAnswers | null): boolean {
  if (!shape) return false;
  const says = (given: Partial<Record<string, number>> | undefined) =>
    Object.entries(given ?? {}).some(([key, value]) => key !== "none" && (value ?? 0) >= COMPOSED_FLOOR);
  return says(shape.account) || says(shape.statistic) || says(shape.inner) || says(shape.outer);
}

export type WeakReason = "unread" | "nothing drawn" | "computed" | "composed";

/**
 * Whether the reading leaves room for a formula: it understood nothing, drew
 * nothing, drew a computed series (which can be the right account or a near
 * miss) or is plain lines of a message the model's shape says composes series.
 * Nothing here knows what the answer should be.
 */
export function weakReading(reply: AssistantReply, shapes: Array<ShapeAnswers | null>): WeakReason | null {
  // An edit of the panel, an answer about a widget or a chart the panel does not have: no formula is what was asked.
  if (reply.settled) return null;
  if (!reply.understood) return "unread";
  const widgets = widgetsOf(reply);
  if (widgets.length === 0) return reply.actions.length === 0 ? "nothing drawn" : null;
  if (replyFormulas(reply).length > 0 || widgets.some((widget) => (widget.series ?? []).some((item) => !("id" in item)))) return "computed";
  if (shapes.some(composes)) return "composed";
  return null;
}

/** What a reading draws, in words short enough to put in a question. */
export function describeWidgets(widgets: WidgetDraft[], context: AssistantContext): string {
  if (widgets.length === 0) return "It draws nothing.";
  const label = (item: SeriesRef): string => {
    if ("expr" in item) {
      const parsed = parseFormula(item.expr);
      return parsed.ok ? formatFormula(parsed.node, (id) => `[${refTitle(context.index, { id })}]`) : item.expr;
    }
    return refTitle(context.index, item);
  };
  return widgets
    .slice(0, 6)
    .map((widget) => {
      const how = [widget.mark, widget.transform && widget.transform !== "level" ? `as ${widget.transform}` : ""].filter(Boolean).join(" ");
      return `${widget.kind}${how ? ` (${how})` : ""}: ${(widget.series ?? []).map(label).join("; ") || "no series"}`;
    })
    .join(" | ")
    .slice(0, 900);
}

/** The formulas of a checked answer in the same words as `describeWidgets`. */
export function describeFormula(charts: string[][], context: AssistantContext): string {
  return charts
    .map((chart) =>
      `chart: ${chart
        .map((text) => {
          const parsed = parseFormula(text);
          return parsed.ok ? formatFormula(parsed.node, (id) => `[${refTitle(context.index, { id })}]`) : text;
        })
        .join("; ")}`,
    )
    .join(" | ")
    .slice(0, 900);
}

const PICK_CONTEXT =
  "A visitor typed this request in the chat of a dashboard of Argentine economic data series. The request is in Spanish (often colloquial rioplatense) or in English. Two readings of it are offered. A reading is what the dashboard would draw.";

/**
 * The closed question that decides between the vocabulary's reading and the
 * written formula. It is asked twice with the two readings in each order, so
 * that the order is not what decides.
 */
export function pickRequest(message: string, words: string, formula: string): DecisionRequest {
  const instructions = "Which of the two readings does what the request asks: the operation it names on the series it names, applied the way it says, with nothing missing and nothing added?";
  const question = (first: string, second: string) => ({
    type: "choice" as const,
    instructions,
    criteria: { first: `Reading 1 — ${first}`, second: `Reading 2 — ${second}`, neither: "Neither of the two draws what the request asks." },
  });
  return {
    model: DECISION_SELECTOR,
    state: { request: message.trim(), context: PICK_CONTEXT },
    questions: { wordsFirst: question(words, formula), formulaFirst: question(formula, words) },
  };
}

export interface Pick {
  words: number;
  formula: number;
}

/** The probabilities `pickRequest` got, as one number for each reading. Null when the model gave none. */
export function readPick(reply: unknown): Pick | null {
  const answers = isRecord(reply) && isRecord(reply.answers) ? reply.answers : null;
  if (!answers) return null;
  const read = (id: string): Record<string, number> | null => {
    const answer = answers[id];
    if (!isRecord(answer) || !isRecord(answer.probabilities)) return null;
    const out: Record<string, number> = {};
    for (const key of ["first", "second", "neither"]) {
      const value = answer.probabilities[key];
      out[key] = typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
    }
    return out;
  };
  const a = read("wordsFirst");
  const b = read("formulaFirst");
  if (!a || !b) return null;
  return { words: ((a.first ?? 0) + (b.second ?? 0)) / 2, formula: ((a.second ?? 0) + (b.first ?? 0)) / 2 };
}

/** The formula wins only when it is ahead by this much: a tie leaves the reading the page already has. */
export const FORMULA_MARGIN = 0;

export function choose(pick: Pick): "formula" | "words" {
  return pick.formula > pick.words + FORMULA_MARGIN ? "formula" : "words";
}

/** What the worker's formula route says about one message. */
export interface FormulaAnswer {
  /** The canonical formula that survived the checks, or null when there is none. */
  formula: string | null;
  /** The one Clef 2 chose. "words" also when no formula survived. */
  chosen: "formula" | "words";
  /** The text model that wrote it. */
  model: string;
  /** Why no formula was used, when none was. */
  why?: string;
  trace: {
    asked: boolean;
    weak?: WeakReason;
    pFormula?: number;
    pWords?: number;
    ms: number;
    inputTokens: number;
    outputTokens: number;
    pickTokens: number;
  };
}

export function formulaAnswerFromUnknown(value: unknown): FormulaAnswer | null {
  if (!isRecord(value) || (value.chosen !== "formula" && value.chosen !== "words")) return null;
  const formula = typeof value.formula === "string" && value.formula.length <= 2 * MAX_FORMULA_CHARS ? value.formula : null;
  if (value.chosen === "formula" && formula == null) return null;
  const trace = isRecord(value.trace) ? value.trace : {};
  const number = (item: unknown) => (typeof item === "number" && Number.isFinite(item) ? item : 0);
  return {
    formula,
    chosen: value.chosen,
    model: typeof value.model === "string" ? value.model.slice(0, 80) : "",
    ...(typeof value.why === "string" ? { why: value.why.slice(0, 120) } : {}),
    trace: {
      asked: trace.asked === true,
      ...(typeof trace.weak === "string" ? { weak: trace.weak as WeakReason } : {}),
      ...(typeof trace.pFormula === "number" ? { pFormula: trace.pFormula } : {}),
      ...(typeof trace.pWords === "number" ? { pWords: trace.pWords } : {}),
      ms: number(trace.ms),
      inputTokens: number(trace.inputTokens),
      outputTokens: number(trace.outputTokens),
      pickTokens: number(trace.pickTokens),
    },
  };
}

/** The decision model's two questions and the formula writer's one: what the page can ask. */
export interface WriterModel extends GuideModel {
  /** Asks the worker for a formula for the message. Null when it is not there, is slow or its answer is not usable. */
  formula(message: string): Promise<FormulaAnswer | null>;
}

/** A reply the formula model wrote: the reply, and what the page says about who wrote it. */
export interface WrittenBy {
  /** The canonical formula the reply was built from. */
  formula: string;
  /** The text model that wrote it. */
  model: string;
}

/**
 * Reads a message as `assistWithModel` does and, when the reading is weak and
 * the worker has a formula that Clef 2 prefers, draws that formula instead.
 * `written` is set only for a reply built from a formula the model wrote, so
 * the page can say so. Any failure leaves the reading as it was.
 */
export async function assistWithWriter(
  panel: AssistantContext | (() => AssistantContext),
  message: string,
  model: WriterModel,
): Promise<{ reply: AssistantReply; answered: boolean; asked?: false; written?: WrittenBy; answer?: FormulaAnswer | null }> {
  const first = await assistWithModel(panel, message, model);
  // A formula the reader typed is drawn as typed: nothing to write.
  if (first.asked === false) return first;
  // The worker reads the message on an empty panel, so it cannot tell that this one edits a widget. The page can.
  if (first.reply.settled) return first;
  const text = message.trim();
  if (text.length === 0 || text.length > MAX_GUIDE_CHARS) return first;
  // The worker decides on its own whether the reading is weak: it reads the message too, with the same model answers.
  let answer: FormulaAnswer | null = null;
  try {
    answer = await model.formula(text);
  } catch {
    answer = null;
  }
  if (!answer || answer.chosen !== "formula" || !answer.formula) return { ...first, answer };
  const context = typeof panel === "function" ? panel() : panel;
  const applied = assist(context, answer.formula);
  // The formula is read again here, with the panel as it is now: it has to draw something or the reading stands.
  if (!applied.understood || widgetsOf(applied).length === 0) return { ...first, answer };
  // The formula says nothing of the dates: the ones the request gave its chart go to the chart that takes its place.
  const [read, ...others] = widgetsOf(first.reply);
  const ranged = read?.period && others.length === 0 ? withOwnRange(context, applied, read.period) : applied;
  // Nor of its place: "agregá … arriba de todo" keeps the one the request gave it.
  const drawn = withPlaceOf(first.reply, ranged);
  return {
    reply: { ...drawn, text: writtenText(drawn.text), read: first.reply.read ?? "model" },
    answered: true,
    written: { formula: answer.formula, model: answer.model },
    answer,
  };
}

/**
 * The guide answers a formula as one the reader typed ("son los tuyos"). This one was written by a model from the
 * reader's words, so the reply says that instead. The rest of the reply stays as the guide wrote it.
 */
export function writtenText(text: string): string {
  return text
    .replace(
      /Dibujé la fórmula tal como la escribiste: (.+?)\. No interpreté nada: las funciones, el orden y los números son los tuyos\./,
      "Dibujé esta fórmula, que escribió un modelo de texto a partir de tu pedido y eligió el modelo de decisión: $1. Revisá que calcule lo que pediste: el guía comprueba que las series existan y que se pueda calcular, no que sea la cuenta correcta.",
    )
    .replace(
      /Drew the formula as you wrote it: (.+?)\. Nothing was interpreted: the functions, the order and the numbers are yours\./,
      "Drew this formula, written by a text model from your request and chosen by the decision model: $1. Check that it computes what you asked: the guide checks that the series exist and that it can be computed, not that it is the right calculation.",
    );
}

/** The functions the writer is told about are exactly the notation's: this fails when one is added to `formula.ts` and not to the prompt. */
export function notationMentionsEveryFunction(): string[] {
  return Object.keys(FORMULA_FUNCTIONS).filter((name) => !new RegExp(`(?:^|[^a-z])${name}\\(`).test(NOTATION));
}
