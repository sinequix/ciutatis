import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";

import { DECISION_MODEL, MAX_GUIDE_CHARS, MemoryStore, type FormulaAnswer } from "@ciutatis/economy";

import { createEconomyApp, type EconomyEnv } from "./app.js";
import { takeFromBudget, type BudgetNamespace } from "./budget.js";
import { decideWindow } from "./rate-limit.js";

/**
 * What the three model routes spend, and when: a unit of the daily budget is one run of a model, taken just before
 * the run. Nothing here calls Workers AI, a bucket or a Durable Object.
 */

const packedText = readFileSync(path.resolve(import.meta.dirname, "../../../packages/economy/snapshots/panel.json"));
const BLUE = "ad.dolar.blue";
const ROUTES = ["decide", "decide/shape", "decide/formula"] as const;

interface FakeBudget extends BudgetNamespace {
  used(): number;
}

function fakeBudget(): FakeBudget {
  const days = new Map<string, number>();
  const windows = new Map<string, number[]>();
  return {
    used: () => [...days.values()].reduce((sum, count) => sum + count, 0),
    idFromName: (name: string) => ({ name }) as unknown as DurableObjectId,
    get: (id: DurableObjectId) => {
      const name = (id as unknown as { name: string }).name;
      return {
        async take(day: string, cap: number, count?: number) {
          const { answer, next } = takeFromBudget(days.get(day) ?? 0, cap, count);
          days.set(day, next);
          return answer;
        },
        async admit(limit: number, windowMs: number, now = Date.now()) {
          const decision = decideWindow(windows.get(name) ?? [], now, limit, windowMs);
          windows.set(name, decision.hits);
          return decision;
        },
      };
    },
  };
}

/** Clef 2 and the formula writer, answering enough for every route to go to its end. */
function fakeAi(calls: string[]) {
  return {
    async run(model: string, input: unknown): Promise<unknown> {
      calls.push(model);
      if (model !== DECISION_MODEL) return { response: `ma([${BLUE}], 30)`, usage: { prompt_tokens: 10, completion_tokens: 5 } };
      const answers: Record<string, unknown> = {};
      const questions = (input as { questions?: Record<string, { type: string; criteria?: Record<string, string> }> }).questions ?? {};
      for (const [id, question] of Object.entries(questions)) {
        if (question.type === "noul") answers[id] = { type: "noul", noul: 0.02 };
        else {
          const first = Object.keys(question.criteria ?? {})[0] ?? "first";
          answers[id] = { type: "choice", choice: first, probabilities: { [first]: 0.9 }, confidence: 0.9 };
        }
      }
      return { answers, usage: { input_tokens: 100 } };
    },
  };
}

const bucket = (() => {
  const view = () => ({ body: packedText, etag: "etag-panel", httpEtag: '"etag-panel"', json: async () => JSON.parse(packedText.toString("utf8")) as unknown });
  return { head: async () => view(), get: async () => view() } as unknown as R2Bucket;
})();

/** The Workers cache, in memory. Node has none, and without one the worker keeps no answer. */
const kept = new Map<string, string>();
const fakeCaches = {
  open: async (name: string) => ({
    match: async (key: string) => {
      const body = kept.get(`${name} ${key}`);
      return body === undefined ? undefined : new Response(body);
    },
    put: async (key: string, response: Response) => void kept.set(`${name} ${key}`, await response.text()),
  }),
};

// The paid gate (paid.test.ts) is off here: this is what a run costs, whoever asks for it.
const base = { DB: {} as D1Database, ECONOMY_INGEST_ENABLED: "false", ECONOMY_DECIDE_ENABLED: "true", ECONOMY_DECIDE_PAID: "false", RAW: bucket } as EconomyEnv;
let address = 0;
/** An address no other test used: the per-address counts live in the module. */
const newAddress = () => `198.51.100.${(address += 1)}`;
let nth = 0;
const newMessage = () => `qqq www ${(nth += 1)}`;

function worker(options: { cap?: number; limit?: number } = {}) {
  const calls: string[] = [];
  const budget = fakeBudget();
  const app = createEconomyApp(new MemoryStore(), {
    ...base,
    AI: fakeAi(calls),
    ECONOMY_DECIDE_BUDGET: budget,
    ECONOMY_DECIDE_DAILY_CAP: String(options.cap ?? 1000),
    ...(options.limit === undefined ? {} : { ECONOMY_DECIDE_LIMIT: String(options.limit) }),
  });
  const post = (route: string, body: unknown, ip: string | null = newAddress()) => {
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return app.request(`http://economy.internal/api/economy/${route}`, {
      method: "POST",
      // A browser sends the length. A Request built here does not carry it.
      headers: { "content-type": "application/json", "content-length": String(Buffer.byteLength(text)), ...(ip === null ? {} : { "cf-connecting-ip": ip }) },
      body: text,
    });
  };
  return { calls, budget, post };
}

describe("what the model routes spend", () => {
  const scope = globalThis as { caches?: unknown };
  const original = scope.caches;
  before(() => void (scope.caches = fakeCaches));
  after(() => {
    if (original === undefined) delete scope.caches;
    else scope.caches = original;
  });
  beforeEach(() => kept.clear());

  it("spends nothing on a request that is refused as invalid", async () => {
    const { calls, budget, post } = worker();
    for (const route of ROUTES) {
      for (const body of ["{", {}, { message: 4 }, { message: "   " }, { message: "x".repeat(MAX_GUIDE_CHARS + 1) }]) {
        assert.equal((await post(route, body)).status, 400, route);
      }
    }
    assert.equal((await post("decide", { message: "reservas", whole: 4 })).status, 400);
    assert.equal(calls.length, 0);
    assert.equal(budget.used(), 0);
  });

  it("does not count an invalid request against its address", async () => {
    const { post } = worker({ limit: 1 });
    for (const route of ROUTES) {
      const ip = newAddress();
      assert.equal((await post(route, {}, ip)).status, 400);
      assert.equal((await post(route, { message: newMessage() }, ip)).status, 200, route);
    }
  });

  it("refuses a body far over a message without reading it", async () => {
    const { budget, post } = worker();
    for (const route of ROUTES) assert.equal((await post(route, { message: "x".repeat(100_000) })).status, 413, route);
    assert.equal(budget.used(), 0);
  });

  it("spends one unit for each run of a model", async () => {
    for (const route of ROUTES) {
      kept.clear();
      const { calls, budget, post } = worker();
      assert.equal((await post(route, { message: newMessage() })).status, 200, route);
      assert.ok(route === "decide/shape" ? calls.length === 1 : calls.length > 1, `${route}: ${calls.length}`);
      assert.equal(budget.used(), calls.length, route);
    }
  });

  it("spends nothing on an answer it has kept, and serves it past the cap and past the address's limit", async () => {
    for (const route of ROUTES) {
      const ip = newAddress();
      const message = newMessage();
      const first = worker({ limit: 1 });
      assert.equal((await first.post(route, { message }, ip)).status, 200);
      const { calls, budget, post } = worker({ limit: 1, cap: 1 });
      // Another message takes the only unit there is, or is refused: either way no new run is possible.
      await post("decide/shape", { message: newMessage() });
      const [runs, used] = [calls.length, budget.used()];
      assert.equal((await post(route, { message }, ip)).status, 200, route);
      assert.equal(calls.length, runs, route);
      assert.equal(budget.used(), used, route);
    }
  });

  it("asks the model about the parts of a formula request the page has not already paid for", async () => {
    const { calls, budget, post } = worker();
    const message = newMessage();
    await post("decide", { message });
    await post("decide/shape", { message });
    const before = budget.used();
    const body = (await (await post("decide/formula", { message })).json()) as FormulaAnswer;
    assert.equal(body.trace.asked, true, JSON.stringify(body));
    // The writer and, when its formula differs from the reading, the pick.
    assert.ok(budget.used() - before <= 2, String(budget.used() - before));
    assert.equal(budget.used(), calls.length);
  });

  it("refuses a request whose runs do not fit in what is left, before any of them", async () => {
    const { calls, budget, post } = worker({ cap: 3 });
    const response = await post("decide", { message: newMessage() });
    assert.equal(response.status, 429);
    assert.deepEqual(await response.json(), { error: "daily limit", reason: "daily-cap" });
    assert.equal(calls.length, 0);
    assert.equal(budget.used(), 0);
    // A smaller request still fits.
    assert.equal((await post("decide/shape", { message: newMessage() })).status, 200);
    assert.equal(budget.used(), 1);
  });

  it("says the day is over when a formula runs out half way, and asks no more", async () => {
    const paid = worker();
    const message = newMessage();
    await paid.post("decide", { message });
    await paid.post("decide/shape", { message });
    const { calls, post } = worker({ cap: 1 });
    await post("decide/shape", { message: newMessage() });
    const response = await post("decide/formula", { message });
    assert.equal(response.status, 429);
    assert.deepEqual(await response.json(), { error: "daily limit", reason: "daily-cap" });
    assert.equal(calls.length, 1);
    // Nothing was kept for that message: tomorrow it is asked again.
    const tomorrow = worker();
    assert.equal(((await (await tomorrow.post("decide/formula", { message })).json()) as FormulaAnswer).trace.asked, true);
    assert.ok(tomorrow.calls.length > 0);
  });

  it("does not go on to the writer when the reading before it did not fit", async () => {
    // The shape (1) fits in 3, the decision does not, and the writer alone (1) would.
    const { calls, post } = worker({ cap: 3 });
    const response = await post("decide/formula", { message: newMessage() });
    assert.equal(response.status, 429);
    assert.ok(calls.every((model) => model === DECISION_MODEL), calls.join());
  });

  it("says which limit an address reached, on each route, and spends nothing past it", async () => {
    const { budget, post } = worker({ limit: 1 });
    for (const route of ROUTES) {
      const ip = newAddress();
      assert.equal((await post(route, { message: newMessage() }, ip)).status, 200, route);
      const used = budget.used();
      const response = await post(route, { message: newMessage() }, ip);
      assert.equal(response.status, 429, route);
      assert.deepEqual(await response.json(), { error: "rate limit", reason: "rate-limit" });
      assert.equal(budget.used(), used, route);
    }
  });

  it("gives requests with no address less room than one address has", async () => {
    const { post } = worker({ limit: 6 });
    for (const route of ROUTES) {
      const statuses: number[] = [];
      for (let attempt = 0; attempt < 6; attempt += 1) statuses.push((await post(route, { message: newMessage() }, null)).status);
      assert.deepEqual(statuses, [200, 200, 429, 429, 429, 429], route);
      const ip = newAddress();
      for (let attempt = 0; attempt < 6; attempt += 1) assert.equal((await post(route, { message: newMessage() }, ip)).status, 200, route);
    }
  });
});
