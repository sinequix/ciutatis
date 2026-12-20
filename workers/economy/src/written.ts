import {
  DECISION_MODEL,
  FORMULA_WRITER_VERSION,
  PRIVATE_PANEL_KEY,
  SeriesIndex,
  assistWithModel,
  checkWrittenFormula,
  choose,
  describeFormula,
  describeWidgets,
  formulaWriterRequest,
  pickRequest,
  readPick,
  replyFormulas,
  weakReading,
  widgetsOf,
  writerText,
  writerUsage,
  type AssistantContext,
  type FormulaAnswer,
  type GuideModel,
  type ShapeAnswers,
} from "@ciutatis/economy";

import { DecisionUnavailable, PANEL_KEY, catalogFor, decide, shape, type DecideEnv } from "./decide.js";

/**
 * The text model that writes a request as a formula, and the closed question
 * that decides between its formula and the words' reading.
 *
 * Only models on this list can be asked: the caller sends a message and
 * nothing else, so no route can be used to reach another model or to put
 * another prompt to this one. `ECONOMY_FORMULA_MODEL` picks one of them.
 */
export const FORMULA_MODELS = {
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": { extra: {} },
  "@cf/qwen/qwen2.5-coder-32b-instruct": { extra: {} },
  "@cf/google/gemma-4-26b-a4b-it": { extra: { chat_template_kwargs: { enable_thinking: false } } },
} as const satisfies Record<string, { extra: Record<string, unknown> }>;
export type FormulaModelId = keyof typeof FORMULA_MODELS;
export const DEFAULT_FORMULA_MODEL: FormulaModelId = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

/** The page gives up on a route after 8 s (`DECIDE_TIMEOUT_MS`). The whole of this one, writing and deciding, has to be done before. */
export const FORMULA_BUDGET_MS = 7000;
/** The longest the writer is given: what is left must hold the question to Clef 2. */
const WRITER_MS = 5200;
const PICK_MS = 1500;
const ANSWER_TTL_SECONDS = 24 * 60 * 60;
const PANEL_TTL_MS = 5 * 60 * 1000;

export interface FormulaEnv extends DecideEnv {
  /** One of `FORMULA_MODELS`. Anything else leaves the default. */
  ECONOMY_FORMULA_MODEL?: string;
}

export function formulaModelFor(env: FormulaEnv): FormulaModelId {
  const asked = env.ECONOMY_FORMULA_MODEL;
  return asked && asked in FORMULA_MODELS ? (asked as FormulaModelId) : DEFAULT_FORMULA_MODEL;
}

let panelCache: { key: string; etag: string; checked: number; index: SeriesIndex } | null = null;

/** The series of the snapshot the worker serves, with their data: what the formulas are checked against. */
export async function indexFor(env: FormulaEnv, now = Date.now()): Promise<SeriesIndex | null> {
  if (panelCache && now - panelCache.checked < PANEL_TTL_MS) return panelCache.index;
  try {
    const own = env.ECONOMY_PRIVATE_SERIES === "true" ? await env.RAW?.head(PRIVATE_PANEL_KEY) : null;
    const key = own ? PRIVATE_PANEL_KEY : PANEL_KEY;
    const head = own ?? (await env.RAW?.head(PANEL_KEY));
    if (!head) return null;
    if (panelCache && panelCache.key === key && panelCache.etag === head.etag) {
      panelCache.checked = now;
      return panelCache.index;
    }
    const object = await env.RAW?.get(key);
    if (!object) return null;
    const index = new SeriesIndex((await object.json()) as ConstructorParameters<typeof SeriesIndex>[0]);
    panelCache = { key, etag: head.etag, checked: now, index };
    return index;
  } catch {
    return null;
  }
}

function deadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: number | null = null;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("too slow")), Math.max(1, ms)) as unknown as number;
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

async function keyOf(parts: unknown): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(parts)));
  return `https://formula.economy.invalid/${[...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

const noFormula = (model: string, why: string, trace: Partial<FormulaAnswer["trace"]>, started: number): FormulaAnswer => ({
  formula: null,
  chosen: "words",
  model,
  why,
  trace: { asked: false, ms: Date.now() - started, inputTokens: 0, outputTokens: 0, pickTokens: 0, ...trace },
});

/**
 * Asks for a formula for one message and says which reading to draw.
 *
 * The worker reads the message as the page does (the fixed vocabulary with the
 * decision model's answers; they are cached, so this costs no second call),
 * and only when that reading is weak asks the text model for a formula. The
 * formula is checked with the notation's parser and evaluator, then Clef 2
 * decides between the two readings. The answer is the canonical formula and
 * the choice: no text of the model comes back.
 */
export async function writeFormula(env: FormulaEnv, message: string, now = Date.now()): Promise<FormulaAnswer> {
  const started = Date.now();
  const modelId = formulaModelFor(env);
  const ai = env.AI;
  if (!ai) throw new DecisionUnavailable("no model binding");
  const [index, catalog] = await Promise.all([indexFor(env, now), catalogFor(env, now)]);
  if (!index) return noFormula(modelId, "no panel", {}, started);
  const today = new Date(now).toISOString().slice(0, 10);
  const context = {
    index,
    state: { version: 1 as const, range: { from: "2024-01-01", to: today }, compare: null, widgets: [] },
    locale: "es" as const,
    today,
    extent: { from: "1992-01-01", to: today },
  } satisfies AssistantContext;

  const cache = typeof caches === "undefined" ? null : await caches.open("economy-formulas");
  const key = await keyOf({ message: message.trim(), modelId, version: FORMULA_WRITER_VERSION, catalog: catalog.length });
  const hit = await cache?.match(key);
  if (hit) {
    // Kept for a day: nothing is paid for it again, and the answer says so.
    const kept = (await hit.json()) as FormulaAnswer;
    return { ...kept, trace: { ...kept.trace, inputTokens: 0, outputTokens: 0, pickTokens: 0, ms: Date.now() - started } };
  }

  // The reading the page has: the same questions, the same answers (cached), so the same widgets.
  const shapes: Array<ShapeAnswers | null> = [];
  const model: GuideModel = {
    decide: async (request, whole) => {
      try {
        return (await decide(env, request, whole)).decision;
      } catch {
        return null;
      }
    },
    shape: async (request) => {
      try {
        const answer = (await shape(env, request)).shape;
        shapes.push(answer);
        return answer;
      } catch {
        shapes.push(null);
        return null;
      }
    },
  };
  const read = await assistWithModel(context, message, model);
  // A formula typed in the notation is drawn as typed. There is nothing to write.
  if (read.asked === false) return noFormula(modelId, "typed formula", {}, started);
  const weak = weakReading(read.reply, shapes);
  if (!weak) return noFormula(modelId, "reading holds", {}, started);

  let inputTokens = 0;
  let outputTokens = 0;
  const left = () => FORMULA_BUDGET_MS - (Date.now() - started);
  let written: string | null;
  try {
    const request = formulaWriterRequest(message, catalog);
    // The series list is the same in every request: the affinity header sends them where its prefix is already computed.
    const reply = await deadline(
      ai.run(modelId, { ...request, ...FORMULA_MODELS[modelId].extra }, { extraHeaders: { "x-session-affinity": `economy-formula-${FORMULA_WRITER_VERSION}` } }),
      Math.min(WRITER_MS, left() - PICK_MS),
    );
    const usage = writerUsage(reply);
    inputTokens = usage.input;
    outputTokens = usage.output;
    written = writerText(reply);
  } catch (error) {
    // A model that does not answer in time is not cached: the next ask may. The reading stands.
    return noFormula(modelId, error instanceof Error ? error.message : "writer failed", { asked: true, weak }, started);
  }
  // What the writer wrote, for the one who runs the worker: the request itself is not logged.
  console.log(JSON.stringify({ formulaWriter: modelId, wrote: (written ?? "").slice(0, 300), inputTokens, outputTokens }));
  const checked = checkWrittenFormula(written, context);
  const settle = async (answer: FormulaAnswer): Promise<FormulaAnswer> => {
    // A model that said nothing is not kept: it is a failure, not a verdict on the request.
    if (written == null || written.trim() === "") return answer;
    await cache?.put(key, new Response(JSON.stringify(answer), { headers: { "content-type": "application/json", "cache-control": `max-age=${ANSWER_TTL_SECONDS}` } }));
    return answer;
  };
  const base = { asked: true, weak, inputTokens, outputTokens } as const;
  if (!checked.ok) return settle(noFormula(modelId, checked.why, base, started));
  // The reading already computes exactly this: nothing to choose between.
  const same = replyFormulas(read.reply);
  const flat = checked.charts.flat();
  if (same.length === flat.length && flat.every((text) => same.includes(text))) {
    return settle({ ...noFormula(modelId, "same as the words", base, started), formula: checked.formula });
  }
  let pickTokens = 0;
  try {
    const request = pickRequest(message, describeWidgets(widgetsOf(read.reply), context), describeFormula(checked.charts, context));
    const reply = await deadline(ai.run(DECISION_MODEL, request), Math.min(PICK_MS, left()));
    const used = typeof reply === "object" && reply !== null ? (reply as { usage?: { input_tokens?: unknown } }).usage?.input_tokens : 0;
    pickTokens = typeof used === "number" ? used : 0;
    const pick = readPick(reply);
    if (!pick) return noFormula(modelId, "the model gave no pick", { ...base, pickTokens }, started);
    const chosen = choose(pick);
    return settle({
      formula: checked.formula,
      chosen,
      model: modelId,
      trace: { ...base, pFormula: Number(pick.formula.toFixed(4)), pWords: Number(pick.words.toFixed(4)), ms: Date.now() - started, pickTokens },
    });
  } catch (error) {
    return noFormula(modelId, error instanceof Error ? `pick: ${error.message}` : "pick failed", { ...base, pickTokens }, started);
  }
}
