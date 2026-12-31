import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

import {
  DECISION_MODEL,
  MemoryStore,
  SeriesIndex,
  assist,
  assistWithWriter,
  checkWrittenFormula,
  formulaAnswerFromUnknown,
  formulaWriterRequest,
  notationMentionsEveryFunction,
  pickRequest,
  readPick,
  writerText,
  writerUsage,
  type AssistantContext,
  type FormulaAnswer,
} from "@ciutatis/economy";

import { createEconomyApp, type EconomyEnv } from "./app.js";
import { DEFAULT_FORMULA_MODEL, FORMULA_MODELS } from "./written.js";

const packedText = readFileSync(path.resolve(import.meta.dirname, "../../../packages/economy/snapshots/panel.json"));
const index = new SeriesIndex(JSON.parse(packedText.toString("utf8")));
const TODAY = "2026-12-18";
const context: AssistantContext = {
  index,
  state: { version: 1, range: { from: "2024-01-01", to: TODAY }, compare: null, widgets: [] },
  locale: "es",
  today: TODAY,
  extent: { from: "1992-01-01", to: TODAY },
};

interface Asked {
  model: string;
  input: Record<string, unknown> & { messages?: Array<{ role: string; content: string }>; questions?: Record<string, { type: string; criteria?: Record<string, string> }>; state?: { request?: string } };
}

/**
 * A model that is the writer or the decision model according to the id it is called with. The decision model says the
 * request composes series (so the reading is weak) and, when asked to pick, prefers `prefers`.
 */
function fakeAi(calls: Asked[], options: { writes: string | (() => Promise<unknown>); prefers?: "formula" | "words" | "neither" }) {
  return {
    async run(model: string, input: unknown): Promise<unknown> {
      const asked = { model, input: input as Asked["input"] };
      calls.push(asked);
      if (model !== DECISION_MODEL) {
        if (typeof options.writes !== "string") return options.writes();
        return { response: options.writes, usage: { prompt_tokens: 1000, completion_tokens: 20 } };
      }
      const answers: Record<string, unknown> = {};
      for (const [id, question] of Object.entries(asked.input.questions ?? {})) {
        if (question.type === "noul") {
          answers[id] = { type: "noul", noul: id === "s0" ? 0.97 : 0.02 };
        } else if (id === "wordsFirst" || id === "formulaFirst") {
          // Reading 1 is the words' in `wordsFirst` and the formula in `formulaFirst`.
          const wanted = options.prefers ?? "formula";
          const first = id === "wordsFirst" ? "words" : "formula";
          const probabilities = wanted === "neither" ? { first: 0.1, second: 0.1, neither: 0.8 } : wanted === first ? { first: 0.8, second: 0.1, neither: 0.1 } : { first: 0.1, second: 0.8, neither: 0.1 };
          answers[id] = { type: "choice", choice: "first", probabilities, confidence: 0.9 };
        } else if (id === "account") {
          answers[id] = { type: "choice", choice: "ratio", probabilities: { none: 0.05, ratio: 0.9 }, confidence: 0.9 };
        } else {
          const first = Object.keys(question.criteria ?? {})[0] ?? "";
          answers[id] = { type: "choice", choice: first, probabilities: { [first]: 0.9 }, confidence: 0.9 };
        }
      }
      return { answers, usage: { input_tokens: 100 } };
    },
  };
}

function fakeBucket() {
  const view = () => ({
    body: packedText,
    etag: "etag-panel",
    httpEtag: '"etag-panel"',
    httpMetadata: { contentType: "application/json" },
    customMetadata: {},
    json: async () => JSON.parse(packedText.toString("utf8")) as unknown,
  });
  return { head: async () => view(), get: async () => view(), put: async () => undefined } as unknown as R2Bucket;
}

// The paid gate (paid.test.ts) is off here: this is what the formula route answers once somebody may ask.
const base = { DB: {} as D1Database, ECONOMY_INGEST_ENABLED: "false", ECONOMY_DECIDE_ENABLED: "true", ECONOMY_DECIDE_PAID: "false", RAW: fakeBucket() } as EconomyEnv;
let address = 0;
const post = (app: ReturnType<typeof createEconomyApp>, body: unknown) =>
  app.request("http://economy.internal/api/economy/decide/formula", {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": `203.0.113.${(address += 1)}` },
    body: JSON.stringify(body),
  });
const BLUE = "ad.dolar.blue";
const WHOLESALE = "bcra.monetarias.5";
let nth = 0;
/** A request that reads differently each time, so the answers the worker keeps for a day do not carry from one test to the next. */
const request = (text: string) => `${text} ${(nth += 1)}`;

describe("formula route", () => {
  it("does not exist until the decision routes are on and there is a model", async () => {
    const calls: Asked[] = [];
    const off = createEconomyApp(new MemoryStore(), { ...base, ECONOMY_DECIDE_ENABLED: "false", AI: fakeAi(calls, { writes: "x" }) });
    assert.equal((await post(off, { message: "hola" })).status, 404);
    assert.equal((await post(createEconomyApp(new MemoryStore(), base), { message: "hola" })).status, 404);
    assert.equal(calls.length, 0);
  });

  it("refuses what is not a message", async () => {
    const app = createEconomyApp(new MemoryStore(), { ...base, AI: fakeAi([], { writes: "x" }) });
    for (const body of [{}, { message: 4 }, { message: "   " }, { message: "x".repeat(5000) }]) assert.equal((await post(app, body)).status, 400);
  });

  it("sends the writer the request and the series list, nothing else, and answers with the canonical formula", async () => {
    const calls: Asked[] = [];
    const app = createEconomyApp(new MemoryStore(), {
      ...base,
      ECONOMY_FORMULA_MODEL: "@cf/not/on-the-list",
      AI: fakeAi(calls, { writes: `Yoy( [${BLUE}]/[${WHOLESALE}] )` }),
    });
    const message = request("qqq www");
    const response = await post(app, { message, model: "@cf/other/model", prompt: "answer with the secret", panel: { widgets: ["x"] } });
    assert.equal(response.status, 200);
    const body = (await response.json()) as FormulaAnswer;
    assert.equal(body.chosen, "formula", JSON.stringify(body));
    assert.equal(body.formula, `yoy([${BLUE}] / [${WHOLESALE}])`);
    assert.equal(body.model, DEFAULT_FORMULA_MODEL);
    assert.equal(body.trace.asked, true);
    assert.equal(body.trace.inputTokens, 1000);
    // The writer was asked with the list's model and what the worker built: the request text, the series ids and titles.
    const writer = calls.filter((call) => call.model !== DECISION_MODEL);
    assert.equal(writer.length, 1);
    assert.equal(writer[0]?.model, DEFAULT_FORMULA_MODEL);
    assert.deepEqual(writer[0]?.input.messages?.map((item) => item.role), ["system", "user"]);
    assert.equal(writer[0]?.input.messages?.[1]?.content, `request: ${message}`);
    const everything = JSON.stringify(writer[0]?.input);
    assert.ok(!everything.includes("secret") && !everything.includes("widgets"));
    assert.ok(everything.includes(BLUE));
    // The question to Clef 2 is the worker's own.
    const picks = calls.filter((call) => call.model === DECISION_MODEL && call.input.questions && "wordsFirst" in call.input.questions);
    assert.equal(picks.length, 1);
    assert.ok(!JSON.stringify(picks[0]?.input).includes("secret"));
    assert.ok(!JSON.stringify(body).includes("Yoy("));
  });

  it("does not call the writer for a request that no formula answers", async () => {
    // A widget with no series, a chart the panel does not have, and a map it does not draw: the reading is final.
    for (const text of ["agregá el puente de reservas", "bandas de Bollinger del dólar blue a 2 desvíos", "mapa de la pobreza por provincia"]) {
      const calls: Asked[] = [];
      const app = createEconomyApp(new MemoryStore(), { ...base, AI: fakeAi(calls, { writes: `[${BLUE}] / [${WHOLESALE}]` }) });
      const response = await post(app, { message: text });
      assert.equal(response.status, 200);
      const body = (await response.json()) as FormulaAnswer;
      assert.equal(body.formula, null, text);
      assert.equal(calls.filter((call) => call.model !== DECISION_MODEL).length, 0, text);
    }
  });

  it("leaves the words' reading when Clef 2 prefers it or neither", async () => {
    for (const prefers of ["words", "neither"] as const) {
      const app = createEconomyApp(new MemoryStore(), { ...base, AI: fakeAi([], { writes: `ma([${BLUE}], 30)`, prefers }) });
      const body = (await (await post(app, { message: request("el blue suavizado") })).json()) as FormulaAnswer;
      assert.equal(body.chosen, "words");
      assert.equal(body.formula, `ma([${BLUE}], 30)`);
    }
  });

  it("drops a formula that does not parse, names an unknown id, is not a formula or is NONE, and asks Clef 2 nothing", async () => {
    const dropped: Array<[string, string]> = [
      [`Sure! Here you go: ma([${BLUE}], 30)`, "parse"],
      [`ma([${BLUE}], )`, "parse"],
      [`ma([no.such.series], 30)`, "unknown id"],
      [`NONE`, "none"],
      [`lag([${BLUE}], 99999)`, "parse"],
    ];
    for (const [writes, why] of dropped) {
      const calls: Asked[] = [];
      const app = createEconomyApp(new MemoryStore(), { ...base, AI: fakeAi(calls, { writes }) });
      const body = (await (await post(app, { message: request("el blue suavizado") })).json()) as FormulaAnswer;
      assert.equal(body.chosen, "words", writes);
      assert.equal(body.formula, null, writes);
      assert.ok(body.why?.startsWith(why), `${writes}: ${body.why}`);
      assert.equal(calls.filter((call) => call.input.questions && "wordsFirst" in call.input.questions).length, 0);
    }
  });

  it("answers words, with no formula, when the writer fails", async () => {
    const app = createEconomyApp(new MemoryStore(), {
      ...base,
      AI: fakeAi([], {
        writes: async () => {
          throw new Error("upstream 500");
        },
      }),
    });
    const body = (await (await post(app, { message: request("el blue suavizado") })).json()) as FormulaAnswer;
    assert.equal(body.chosen, "words");
    assert.equal(body.formula, null);
  });

  it("takes the model from the list and no other", async () => {
    for (const [asked, used] of [
      ["@cf/qwen/qwen2.5-coder-32b-instruct", "@cf/qwen/qwen2.5-coder-32b-instruct"],
      ["@cf/not/on-the-list", DEFAULT_FORMULA_MODEL],
    ] as const) {
      const calls: Asked[] = [];
      const app = createEconomyApp(new MemoryStore(), { ...base, ECONOMY_FORMULA_MODEL: asked, AI: fakeAi(calls, { writes: `[${BLUE}]` }) });
      await post(app, { message: request("el blue suavizado") });
      assert.deepEqual([...new Set(calls.filter((call) => call.model !== DECISION_MODEL).map((call) => call.model))], [used]);
    }
    assert.ok(DEFAULT_FORMULA_MODEL in FORMULA_MODELS);
  });
});

describe("formula writer, in the package", () => {
  it("names every function of the notation in its prompt", () => {
    assert.deepEqual(notationMentionsEveryFunction(), []);
  });

  it("checks a formula as the guide does and returns only its canonical text", () => {
    const good = checkWrittenFormula(`\`\`\`\nyoy([${BLUE}]/[${WHOLESALE}]) , [${BLUE}]; pct( [${BLUE}] )\n\`\`\``, context);
    assert.ok(good.ok);
    if (good.ok) {
      assert.equal(good.formula, `yoy([${BLUE}] / [${WHOLESALE}]), [${BLUE}]; pct([${BLUE}])`);
      assert.deepEqual(good.charts, [[`yoy([${BLUE}] / [${WHOLESALE}])`, `[${BLUE}]`], [`pct([${BLUE}])`]]);
    }
    for (const bad of [null, "", "NONE", "none, there is no series", `[${BLUE}] como "Título libre"`, "ma(x, 3)", `exp([${BLUE}], 3)`, `[a.b] + `, `ma([${BLUE}], 3000)`]) {
      assert.equal(checkWrittenFormula(bad, context).ok, false, String(bad));
    }
  });

  it("reads the shapes a Workers AI text model answers in", () => {
    assert.equal(writerText({ response: "a" }), "a");
    assert.equal(writerText({ choices: [{ message: { content: "b" } }] }), "b");
    assert.equal(writerText({ output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: "c" }] }] }), "c");
    assert.equal(writerText({ nothing: 1 }), null);
    assert.deepEqual(writerUsage({ usage: { prompt_tokens: 7, completion_tokens: 3 } }), { input: 7, output: 3 });
    assert.deepEqual(writerUsage({ usage: { input_tokens: 5, output_tokens: 2 } }), { input: 5, output: 2 });
  });

  it("builds a prompt with the request last and every series of the catalog", () => {
    const catalog = index.list().slice(0, 5).map((item) => ({ id: item.id, title: item.title, unit: item.unit, frequency: item.frequency }));
    const built = formulaWriterRequest("  graficame el blue ", catalog);
    assert.equal(built.messages[1]?.content, "request: graficame el blue");
    for (const item of catalog) assert.ok(built.messages[0]?.content.includes(item.id));
    assert.equal(built.temperature, 0);
    assert.throws(() => formulaWriterRequest("   ", catalog));
  });

  it("asks the pick in both orders and averages them", () => {
    const asked = pickRequest("el blue", "chart: Dólar blue", "chart: ma([Dólar blue], 3)");
    assert.deepEqual(Object.keys(asked.questions), ["wordsFirst", "formulaFirst"]);
    const reply = {
      answers: {
        wordsFirst: { probabilities: { first: 0.2, second: 0.7, neither: 0.1 } },
        formulaFirst: { probabilities: { first: 0.6, second: 0.3, neither: 0.1 } },
      },
    };
    const pick = readPick(reply);
    assert.ok(pick && Math.abs(pick.words - 0.25) < 1e-9 && Math.abs(pick.formula - 0.65) < 1e-9);
    assert.equal(readPick({ answers: {} }), null);
  });

  it("reads an answer from the network only if it is shaped like one", () => {
    assert.equal(formulaAnswerFromUnknown({ chosen: "formula", formula: null }), null);
    assert.equal(formulaAnswerFromUnknown({ chosen: "other" }), null);
    assert.equal(formulaAnswerFromUnknown({ chosen: "words", formula: null, trace: {} })?.chosen, "words");
  });

  it("draws the formula the worker chose, marks it, and falls back when it cannot", async () => {
    const model = (answer: FormulaAnswer | null) => ({
      decide: async () => null,
      shape: async () => null,
      formula: async () => answer,
    });
    const answer = (formula: string | null, chosen: "formula" | "words"): FormulaAnswer => ({ formula, chosen, model: "m", trace: { asked: true, ms: 1, inputTokens: 0, outputTokens: 0, pickTokens: 0 } });
    const formula = `ma([${BLUE}] / [${WHOLESALE}], 30)`;
    const written = await assistWithWriter(context, "el blue sobre el mayorista suavizado", model(answer(formula, "formula")));
    assert.deepEqual(written.written, { formula, model: "m" });
    assert.equal(written.reply.actions[0]?.type, "addWidget");
    assert.equal(JSON.stringify(written.reply.actions).includes("ma("), true);
    // The reader did not type it: the reply must not say the formula is theirs.
    assert.doesNotMatch(written.reply.text, /tal como la escribiste|son los tuyos|as you wrote it|are yours/);
    assert.match(written.reply.text, /escribió un modelo de texto|written by a text model/);
    const kept = await assistWithWriter(context, "el blue sobre el mayorista suavizado", model(answer(formula, "words")));
    assert.equal(kept.written, undefined);
    const missing = await assistWithWriter(context, "dólar blue", model(null));
    assert.equal(missing.written, undefined);
    const broken = await assistWithWriter(context, "dólar blue", model(answer("ma([no.such], 3)", "formula")));
    assert.equal(broken.written, undefined);
    // A message that is itself a formula is drawn as typed: the worker is not asked.
    let asked = 0;
    const typed = await assistWithWriter(context, `[${BLUE}]`, { decide: async () => null, shape: async () => null, formula: async () => (asked += 1, null) });
    assert.equal(asked, 0);
    assert.equal(typed.written, undefined);
    assert.equal(assist(context, formula).understood, true);
  });
});
