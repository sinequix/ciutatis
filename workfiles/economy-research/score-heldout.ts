// Scores a held-out set of chat requests against the guide.
// Run from packages/economy: pnpm exec tsx ../../workfiles/economy-research/score-heldout.ts <file.json> [--decide] [--formula] [--show wrong,none,partial] [--quiet]
// `--formula` (implies `--decide`) adds the formula model: a weak reading is offered to the worker's /decide/formula route, which
// writes a formula with a text model, checks it and has Clef 2 choose. The page's own timeout (8 s) and no retries apply to that call.
// An item is { text, expect } (one request) or { text, steps: [expect, ...] } (a message with several requests, or an account).
import { readFileSync } from "node:fs";
import path from "node:path";

import { assist, assistWithModel, type AssistantReply, type GuideModel } from "../../packages/economy/src/assistant.ts";
import { assistWithWriter, formulaAnswerFromUnknown, type FormulaAnswer, type WriterModel } from "../../packages/economy/src/formula-writer.ts";
import { decisionFromUnknown, shapeFromUnknown } from "../../packages/economy/src/decision.ts";
import { applyActions, seriesRefIds, type DashboardAction, type DashboardState, type SeriesRef, type WidgetDraft } from "../../packages/economy/src/dashboard.ts";
import { eventById } from "../../packages/economy/src/events.ts";
import { parseFormula } from "../../packages/economy/src/formula.ts";
import { SeriesIndex } from "../../packages/economy/src/pack.ts";

interface Expect {
  kind: string;
  series?: string[];
  anchor?: string;
  flow?: string;
  /** For `auctions`: the view the widget has to open on ("placed", "rates", "rollover", "routes" or "table"). */
  view?: string;
  /** The series are terms of one account: they have to come back as one computed series. */
  formula?: boolean;
  /** With `formula`: a function the computed series has to call, such as "std", "zscore", "corr", "beta", "resid" or "trend". */
  fn?: string;
  /**
   * The whole formula the computed series has to be, with the ids in brackets, or the formulas that are all acceptable.
   * `*` stands for a length the request does not give. It is compared after both are parsed, so spaces and spare
   * parentheses do not count.
   */
  expr?: string | string[];
  /** Several formulas that all have to be series of one widget: one entry per series, each a formula or its acceptable alternatives. */
  exprs?: Array<string | string[]>;
  /** A control: the series have to come back as published, with no computed series in the widget. */
  plain?: boolean;
  /** With `plain`: the transform the widget has to carry ("level" when it carries none). */
  transform?: string;
  /** A chart that continues its trend: true for any length, or the number of periods. */
  projection?: boolean | number;
}
interface Item {
  text: string;
  expect?: Expect;
  steps?: Expect[];
  why?: string;
  /** Messages sent before this one, in order, to the same panel. They are not graded: this item is the follow-up. */
  before?: string[];
}
type Outcome = "right" | "partial" | "wrong" | "none";

const TODAY = "2026-12-18";
const file = process.argv[2];
if (!file) throw new Error("pass the path of the held-out file");
const showArg = process.argv.indexOf("--show");
const show = new Set((showArg > 0 ? process.argv[showArg + 1] ?? "" : "wrong,none,partial").split(","));
const quiet = process.argv.includes("--quiet");

const root = path.resolve(import.meta.dirname, "../../packages/economy");
const index = new SeriesIndex(JSON.parse(readFileSync(path.join(root, "snapshots/panel.json"), "utf8")));
const items = JSON.parse(readFileSync(path.resolve(file), "utf8")) as Item[];
const blank: DashboardState = { version: 1, range: { from: "2024-01-01", to: TODAY }, compare: null, widgets: [] };

const added = (actions: DashboardAction[]): WidgetDraft[] =>
  actions.flatMap((action) => (action.type === "addWidget" ? [action.widget] : action.type === "replaceWidgets" ? action.widgets : []));
const idsOf = (widget: WidgetDraft) => (widget.series ?? []).flatMap(seriesRefIds);
const anchorDates = (widget: WidgetDraft) => (widget.anchors ?? []).map((anchor) => eventById(anchor)?.date ?? anchor);

// `--decide` reads each request with the decision model's answers, asked of the local worker (wrangler dev on 8791).
// As the page does, a message with several requests is asked about one request at a time.
const useWriter = process.argv.includes("--formula");
const useModel = process.argv.includes("--decide") || useWriter;
const BASE = process.env.ECONOMY_WORKER ?? "http://127.0.0.1:8791";
let fresh = 0;
let tokens = 0;
let asked = 0;
let shapesAsked = 0;
async function post<T extends { inputTokens: number }>(route: string, payload: Record<string, string>, field: string, read: (value: unknown) => T | null): Promise<T | null> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(`${BASE}/api/economy/${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    if (response.ok) {
      const body = (await response.json()) as Record<string, unknown>;
      const answer = read(body[field]);
      if (answer) {
        if (!body.cached) {
          fresh += 1;
          tokens += answer.inputTokens;
        }
        return answer;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
  }
  return null;
}
// The same two questions the page asks, through the same function the page calls (`assistWithModel`).
const model: GuideModel = {
  decide: (message, whole) => {
    asked += 1;
    return post("decide", whole ? { message, whole } : { message }, "decision", decisionFromUnknown);
  },
  shape: (message) => {
    shapesAsked += 1;
    return post("decide/shape", { message }, "shape", shapeFromUnknown);
  },
};
/** What the formula route did for each message, in the order they were asked. The page waits 8 s for a route and does not retry. */
const FORMULA_TIMEOUT_MS = 8000;
const formulaLog: Array<{ text: string; answer: FormulaAnswer | null; ms: number; written: boolean }> = [];
const writer: WriterModel = {
  ...model,
  formula: async (message) => {
    const began = Date.now();
    let answer: FormulaAnswer | null = null;
    try {
      const response = await fetch(`${BASE}/api/economy/decide/formula`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message }),
        signal: AbortSignal.timeout(FORMULA_TIMEOUT_MS),
      });
      if (response.ok) answer = formulaAnswerFromUnknown(await response.json());
    } catch {
      answer = null;
    }
    formulaLog.push({ text: message, answer, ms: Date.now() - began, written: false });
    return answer;
  },
};
const context = () => ({ index, state: blank, locale: "es" as const, today: TODAY, extent: { from: "1992-01-01", to: TODAY } });
type Panel = ReturnType<typeof context> & { previous?: SeriesRef[] };
const known = (id: string) => index.has(id);
/** The panel a reply leaves, and what the page remembers of it: the first two series the reply drew. As `Chat.tsx` does. */
function after(panel: Panel, reply: AssistantReply): Panel {
  const drawn = reply.actions.flatMap((action) => (action.type === "addWidget" ? (action.widget.series ?? []) : []));
  return { ...panel, state: applyActions(panel.state, reply.actions, known), previous: drawn.length > 0 ? drawn.slice(0, 2) : panel.previous };
}
/** The reply to an item, after the messages that came before it were sent to the same panel. */
const traces = new Map<number, { answer: FormulaAnswer | null | undefined; written: boolean }>();
async function answer(item: Item, position: number): Promise<AssistantReply> {
  let panel: Panel = context();
  for (const text of item.before ?? []) panel = after(panel, useModel ? (await assistWithModel(panel, text, model)).reply : assist(panel, text));
  if (useWriter) {
    const result = await assistWithWriter(panel, item.text, writer);
    traces.set(position, { answer: result.answer, written: result.written != null });
    return result.reply;
  }
  return useModel ? (await assistWithModel(panel, item.text, model)).reply : assist(panel, item.text);
}
const replies: Array<AssistantReply | Error | null> = [];
{
  const queue = items.map((item, position) => ({ item, position }));
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        try {
          replies[next.position] = await answer(next.item, next.position);
        } catch (error) {
          replies[next.position] = error as Error;
        }
      }
    }),
  );
  if (useModel) console.log(`model: ${asked} requests about what is asked, ${shapesAsked} about the shape, ${fresh} not cached, ${tokens} input tokens`);
  if (useWriter) {
    // Prices in USD per million tokens (developers.cloudflare.com/workers-ai/platform/pricing, read 2026-12-20). Clef 2 is not on the page: its pick is billed as the decision model's input.
    const price: Record<string, [number, number]> = {
      "@cf/meta/llama-3.3-70b-instruct-fp8-fast": [0.293, 2.253],
      "@cf/qwen/qwen2.5-coder-32b-instruct": [0.66, 1.0],
      "@cf/google/gemma-4-26b-a4b-it": [0.1, 0.3],
      "@cf/mistralai/mistral-small-3.1-24b-instruct": [0.351, 0.555],
      "@cf/openai/gpt-oss-120b": [0.35, 0.75],
    };
    const answers = formulaLog.map((entry) => entry.answer).filter((entry): entry is FormulaAnswer => entry != null);
    const asked = answers.filter((entry) => entry.trace.asked);
    const input = asked.reduce((sum, entry) => sum + entry.trace.inputTokens, 0);
    const output = asked.reduce((sum, entry) => sum + entry.trace.outputTokens, 0);
    const pickTokens = asked.reduce((sum, entry) => sum + entry.trace.pickTokens, 0);
    const [pin, pout] = price[answers.find((entry) => entry.model)?.model ?? ""] ?? [0, 0];
    const times = asked.map((entry) => entry.trace.ms).sort((a, b) => a - b);
    const missed = formulaLog.filter((entry) => entry.answer == null).length;
    const spend = (input * pin + output * pout) / 1e6;
    console.log(
      `formula route: ${formulaLog.length} calls, ${missed} without an answer (error or over ${FORMULA_TIMEOUT_MS} ms), ${asked.length} where the writer was asked, ` +
        `${answers.filter((entry) => entry.formula != null).length} usable formulas, ${answers.filter((entry) => entry.chosen === "formula").length} chosen over the words; ` +
        `writer tokens ${input} in / ${output} out (about ${spend.toFixed(3)} USD), pick tokens ${pickTokens}; ` +
        `ms where asked: median ${times[Math.floor(times.length / 2)] ?? 0}, max ${times[times.length - 1] ?? 0}, client round trip max ${Math.max(0, ...formulaLog.map((entry) => entry.ms))}`,
    );
  }
}

function gradeStep(reply: AssistantReply, expect: Expect): Outcome {
  const widgets = added(reply.actions);
  const wanted = expect.series ?? [];
  if (expect.kind === "range") return reply.actions.some((action) => action.type === "setRange") ? "right" : reply.actions.length ? "wrong" : "none";
  if (expect.kind === "compare") return reply.actions.some((action) => action.type === "setCompare") ? "right" : reply.actions.length ? "wrong" : "none";
  if (expect.kind === "question") {
    const cited = reply.citations.map((citation) => citation.seriesId);
    if (reply.actions.length > 0) return wanted.every((id) => widgets.some((widget) => idsOf(widget).includes(id))) ? "partial" : "wrong";
    return wanted.every((id) => cited.includes(id)) ? "right" : "none";
  }
  if (reply.actions.length === 0) return "none";
  const pair = ["scatter", "correlation"];
  const ofKind = widgets.filter((widget) => widget.kind === expect.kind || (pair.includes(expect.kind) && pair.includes(widget.kind)));
  // An auctions widget with a view asked for has to open on it: the widget on another view is half the answer.
  if (expect.kind === "auctions" && expect.view) return ofKind.some((widget) => (widget.view ?? "placed") === expect.view) ? "right" : ofKind.length ? "partial" : "wrong";
  if (expect.kind === "auctions" || expect.kind === "maturities") return ofKind.length ? "right" : "wrong";
  if (expect.kind === "sankey") return ofKind.some((widget) => widget.flow === expect.flow) ? "right" : ofKind.length ? "partial" : "wrong";
  if (expect.kind === "regression") {
    // Every series, with the one explained first.
    const all = ofKind.filter((widget) => wanted.every((id) => idsOf(widget).includes(id)) && idsOf(widget).length === wanted.length);
    if (all.some((widget) => seriesRefIds((widget.series ?? [])[0] as SeriesRef)[0] === wanted[0])) return "right";
    if (all.length > 0 || ofKind.length > 0) return "partial";
    return wanted.every((id) => widgets.some((widget) => idsOf(widget).includes(id))) ? "partial" : "wrong";
  }
  if (expect.projection != null && expect.projection !== false) {
    const charts = ofKind.filter((widget) => wanted.every((id) => idsOf(widget).includes(id)));
    const extended = charts.filter((widget) => (widget.projection ?? 0) > 0);
    if (extended.some((widget) => expect.projection === true || widget.projection === expect.projection)) return "right";
    if (extended.length > 0 || charts.length > 0) return "partial";
    return wanted.some((id) => widgets.some((widget) => idsOf(widget).includes(id))) ? "partial" : "wrong";
  }
  if (expect.expr || expect.exprs) {
    // The formula itself, operation by operation: a computed series that only calls the right function somewhere is not it.
    const patternsOf = (given: string | string[]) =>
      (Array.isArray(given) ? given : [given]).map((text) => {
        // `*` is a length left open only where a length goes, as the last argument of a function. Anywhere else it multiplies.
        const parsed = parseFormula(text.replace(/,\s*\*\s*\)/g, ", 399)"));
        if (!parsed.ok) throw new Error(`the expected formula does not parse: ${text}`);
        return new RegExp(`^${parsed.text.replace(/\s+/g, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/399/g, "\\d+")}$`);
      });
    // Every entry has to be one of the widget's series: `expr` is one entry, `exprs` is one entry per series.
    const required = [...(expect.expr ? [expect.expr] : []), ...(expect.exprs ?? [])].map(patternsOf);
    const exprs = (widget: WidgetDraft) =>
      (widget.series ?? []).flatMap((item) => {
        if ("expr" in item) {
          const parsed = parseFormula(item.expr);
          return parsed.ok ? [parsed.text.replace(/\s+/g, "")] : [];
        }
        return [];
      });
    const exact = (widget: WidgetDraft) => required.every((accepted) => exprs(widget).some((text) => accepted.some((pattern) => pattern.test(text))));
    if (ofKind.some(exact)) return "right";
    if (widgets.some(exact)) return "partial";
    return wanted.every((id) => widgets.some((widget) => idsOf(widget).includes(id))) ? "partial" : widgets.length ? "wrong" : "none";
  }
  if (expect.plain) {
    // A control: the series as published, in a widget of the kind, with no computed series and, when given, that transform.
    const asPublished = (widget: WidgetDraft) =>
      wanted.every((id) => (widget.series ?? []).some((item) => "id" in item && item.id === id)) &&
      (widget.series ?? []).every((item) => "id" in item) &&
      (expect.transform == null || (widget.transform ?? "level") === expect.transform);
    if (ofKind.some(asPublished)) return "right";
    return wanted.every((id) => widgets.some((widget) => idsOf(widget).includes(id))) ? "partial" : widgets.length ? "wrong" : "none";
  }
  if (expect.formula) {
    // One computed series (an account or a two-series combination) that holds every term.
    const holds = (widget: WidgetDraft) => (widget.series ?? []).some((item) => !("id" in item) && wanted.every((id) => seriesRefIds(item).includes(id)));
    const calls = (widget: WidgetDraft) =>
      !expect.fn || (widget.series ?? []).some((item) => "expr" in item && new RegExp(`(?:^|[^a-z])${expect.fn}\\(`).test(item.expr) && wanted.every((id) => seriesRefIds(item).includes(id)));
    const computed = (widget: WidgetDraft) => holds(widget) && calls(widget);
    if (ofKind.some(computed)) return "right";
    if (ofKind.some(holds)) return "partial";
    if (widgets.some(computed)) return "partial";
    return wanted.every((id) => widgets.some((widget) => idsOf(widget).includes(id))) ? "partial" : "wrong";
  }
  const whole = ofKind.some(
    (widget) => wanted.every((id) => idsOf(widget).includes(id)) && (expect.kind !== "event" || !expect.anchor || anchorDates(widget).includes(expect.anchor)),
  );
  if (whole) return "right";
  const covered = wanted.filter((id) => widgets.some((widget) => idsOf(widget).includes(id)));
  if (covered.length === wanted.length || (ofKind.length > 0 && covered.length > 0)) return "partial";
  return "wrong";
}

function grade(item: Item, given: AssistantReply | Error | null): { outcome: Outcome; steps: Outcome[]; got: string; text: string; suggestions: number; read: string } {
  if (given instanceof Error) throw given;
  const reply = given ?? assist(context(), item.text);
  const widgets = added(reply.actions);
  const got = [
    ...reply.actions.filter((action) => action.type !== "addWidget").map((action) => action.type),
    ...widgets.map((widget) => {
      const series = (widget.series ?? []).map((ref) => ("id" in ref ? ref.id : "expr" in ref ? `{${ref.expr}}` : `{${ref.a} ${ref.op} ${ref.b}}`)).join(",");
      return `${widget.kind}[${series}${widget.flow ? ` flow=${widget.flow}` : ""}${widget.view ? ` view=${widget.view}` : ""}${widget.anchors ? ` @${anchorDates(widget).join("/")}` : ""}${widget.mark ? ` ${widget.mark}` : ""}${widget.transform ? ` ${widget.transform}` : ""}${widget.projection ? ` projection=${widget.projection}` : ""}]`;
    }),
    ...(reply.citations.length > 0 && reply.actions.length === 0 ? [`cites[${reply.citations.map((citation) => citation.seriesId).join(",")}]`] : []),
  ].join(" ");
  const expects = item.steps ?? (item.expect ? [item.expect] : []);
  const steps = expects.map((expect) => gradeStep(reply, expect));
  // One request keeps its own grade. A message with several is right when every step is, partial with some steps done,
  // and otherwise wrong (something was drawn) or none (nothing was).
  const outcome: Outcome =
    steps.length === 1
      ? (steps[0] as Outcome)
      : steps.every((step) => step === "right")
        ? "right"
        : steps.some((step) => step === "right" || step === "partial")
          ? "partial"
          : steps.every((step) => step === "none")
            ? "none"
            : "wrong";
  return { outcome, steps, got, text: reply.text, suggestions: reply.suggestions.length, read: reply.read ?? "" };
}

const describe = (expect: Expect) =>
  `${expect.kind}${expect.formula ? `(cuenta${expect.fn ? ` ${expect.fn}` : ""})` : ""}[${(expect.series ?? []).join(",")}${expect.flow ? ` flow=${expect.flow}` : ""}${expect.anchor ? ` @${expect.anchor}` : ""}${expect.projection ? ` projection=${expect.projection}` : ""}]`;
const tally: Record<Outcome, number> = { right: 0, partial: 0, wrong: 0, none: 0 };
const stepTally: Record<Outcome, number> = { right: 0, partial: 0, wrong: 0, none: 0 };
const byKind = new Map<string, Record<Outcome, number>>();
let noneWithSuggestions = 0;
items.forEach((item, position) => {
  let result: ReturnType<typeof grade>;
  const expects = item.steps ?? (item.expect ? [item.expect] : []);
  try {
    result = grade(item, replies[position] ?? null);
  } catch (error) {
    result = { outcome: "none", steps: expects.map(() => "none" as const), got: `threw ${(error as Error).message}`, text: "", suggestions: 0, read: "" };
  }
  tally[result.outcome] += 1;
  expects.forEach((expect, at) => {
    const outcome = result.steps[at] ?? "none";
    stepTally[outcome] += 1;
    const label = expect.fn ? `${expect.kind} (${expect.fn})` : expect.formula ? `${expect.kind} (cuenta)` : expect.projection ? `${expect.kind} (proyección)` : expect.kind;
    const row = byKind.get(label) ?? { right: 0, partial: 0, wrong: 0, none: 0 };
    row[outcome] += 1;
    byKind.set(label, row);
  });
  if (result.outcome === "none" && result.suggestions > 0) noneWithSuggestions += 1;
  const trace = traces.get(position);
  if (!quiet && useWriter && trace?.answer?.trace.asked && show.has("formula")) {
    const given = trace.answer;
    console.log(`#${position + 1} FORMULA ${result.outcome} written=${trace.written} weak=${given.trace.weak} formula=${given.formula ?? "-"} chosen=${given.chosen} pF=${given.trace.pFormula ?? "-"} pW=${given.trace.pWords ?? "-"} ${given.why ? `why=${given.why} ` : ""}${given.trace.ms}ms`);
  }
  if (!quiet && show.has(result.outcome)) {
    console.log(`#${position + 1} ${result.outcome.toUpperCase()} ${trace?.written ? "[WRITTEN] " : ""}${item.before ? `${JSON.stringify(item.before)} → ` : ""}${JSON.stringify(item.text)}`);
    expects.forEach((expect, at) => console.log(`   want ${describe(expect)} → ${result.steps[at] ?? "none"}`));
    console.log(`   got  ${result.got || "(no action)"}${result.read ? ` · read=${result.read}` : ""}`);
    console.log(`   says ${result.text.replace(/\s+/g, " ").slice(0, 200)}`);
  }
});
console.log(`\n${path.basename(file)}: ${items.length} messages`, tally, `· no-action replies with proposals: ${noneWithSuggestions}/${tally.none}`);
if (items.some((item) => item.steps)) console.log(`  steps: ${Object.values(stepTally).reduce((sum, count) => sum + count, 0)}`, stepTally);
for (const [kind, row] of byKind) console.log(`  ${kind.padEnd(16)} right ${row.right} partial ${row.partial} wrong ${row.wrong} none ${row.none}`);
