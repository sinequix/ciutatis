import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { MemoryStore, PUBLISHED_SERIES, SERIES_PER_REQUEST } from "@ciutatis/economy";

import { createEconomyApp, type EconomyEnv } from "./app.js";
import { BUDGET_INSTANCE, DEFAULT_DAILY_CAP, budgetDay, parseDailyCap, spendFromBudget, takeFromBudget, type BudgetNamespace } from "./budget.js";
import { decideWindow } from "./rate-limit.js";

/** The Durable Object's behaviour, kept in memory: one count per day, as budget-object.ts stores it. */
function fakeBudget(names: string[] = []): BudgetNamespace & { days: Map<string, number> } {
  const days = new Map<string, number>();
  const windows = new Map<string, number[]>();
  return {
    days,
    idFromName(name: string) {
      names.push(name);
      return { name } as unknown as DurableObjectId;
    },
    get(id: DurableObjectId) {
      const name = (id as unknown as { name: string }).name;
      return {
        async take(day: string, cap: number, runs?: number) {
          const { answer, next } = takeFromBudget(days.get(day) ?? 0, cap, runs);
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

/** A model that counts its calls and answers nothing useful. Nothing here calls Workers AI. */
function countingModel(calls: string[]) {
  return {
    async run(model: string): Promise<unknown> {
      calls.push(model);
      return { answers: {} };
    },
  };
}

// The paid gate (paid.test.ts) is off here: these are the counts by address of a worker that answers anybody.
const base = { DB: {} as D1Database, ECONOMY_INGEST_ENABLED: "false", ECONOMY_DECIDE_ENABLED: "true", ECONOMY_DECIDE_PAID: "false" } as EconomyEnv;

describe("daily budget", () => {
  it("counts up to the cap and then refuses without counting", () => {
    assert.deepEqual(takeFromBudget(0, 2), { answer: { ok: true, used: 1, cap: 2 }, next: 1 });
    assert.deepEqual(takeFromBudget(1, 2), { answer: { ok: true, used: 2, cap: 2 }, next: 2 });
    assert.deepEqual(takeFromBudget(2, 2), { answer: { ok: false, used: 2, cap: 2 }, next: 2 });
  });

  it("takes the runs of one group together or not at all", () => {
    assert.deepEqual(takeFromBudget(1, 9, 8), { answer: { ok: true, used: 9, cap: 9 }, next: 9 });
    assert.deepEqual(takeFromBudget(2, 9, 8), { answer: { ok: false, used: 2, cap: 9 }, next: 2 });
  });

  it("reads the cap only when it is a whole number from 0 to 100,000", () => {
    assert.equal(parseDailyCap("40"), 40);
    assert.equal(parseDailyCap("0"), 0);
    for (const value of [undefined, "", "-3", "2.5", "100001", "many"]) assert.equal(parseDailyCap(value), DEFAULT_DAILY_CAP);
    assert.equal(DEFAULT_DAILY_CAP, 0);
  });

  it("starts again at midnight UTC", () => {
    assert.equal(budgetDay(Date.UTC(2026, 11, 20, 23, 59, 59)), "2026-12-20");
    assert.equal(budgetDay(Date.UTC(2026, 11, 21, 0, 0, 0)), "2026-12-21");
  });

  it("asks the one shared instance and fails closed when it cannot be reached", async () => {
    const names: string[] = [];
    assert.equal((await spendFromBudget(fakeBudget(names), "3")).ok, true);
    assert.deepEqual(names, [BUDGET_INSTANCE]);
    const broken: BudgetNamespace = {
      idFromName: () => ({}) as DurableObjectId,
      get: () => ({ take: async () => Promise.reject(new Error("unreachable")) }),
    };
    assert.equal((await spendFromBudget(broken, "3")).ok, false);
    assert.equal((await spendFromBudget(undefined, "3")).ok, true);
  });

  it("shares one count across the model routes and stops calling the model at the cap", async () => {
    const calls: string[] = [];
    const budget = fakeBudget();
    // What one decision makes: one run for the intention and one for each group of series.
    const decision = 1 + Math.ceil(PUBLISHED_SERIES.length / SERIES_PER_REQUEST);
    const cap = String(decision + 1);
    const app = createEconomyApp(new MemoryStore(), { ...base, AI: countingModel(calls), ECONOMY_DECIDE_BUDGET: budget, ECONOMY_DECIDE_DAILY_CAP: cap });
    const post = (path: string, ip: string) =>
      app.request(`http://economy.internal/api/economy/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": ip },
        body: JSON.stringify({ message: "reservas" }),
      });
    assert.notEqual((await post("decide", "203.0.113.40")).status, 429);
    assert.notEqual((await post("decide/shape", "203.0.113.41")).status, 429);
    assert.equal(calls.length, decision + 1);
    for (const path of ["decide", "decide/shape"]) {
      const refused = await post(path, "203.0.113.42");
      assert.equal(refused.status, 429);
      assert.deepEqual(await refused.json(), { error: "daily limit", reason: "daily-cap" });
    }
    assert.equal(calls.length, decision + 1);
    assert.deepEqual([...budget.days.values()], [decision + 1]);
  });
});
