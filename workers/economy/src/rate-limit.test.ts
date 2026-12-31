import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { MemoryStore, RATE_WINDOW_MS } from "@ciutatis/economy";

import { createEconomyApp, type EconomyEnv } from "./app.js";
import { takeFromBudget, type BudgetNamespace } from "./budget.js";
import { admitRateLimit, decideWindow, rateLimitInstance, resetMemoryRateLimits, type RateLimitNamespace } from "./rate-limit.js";

const WINDOW_MS = 10_000;
const LIMIT = 2;

function fakeLimiter(options: { broken?: boolean; names?: string[] } = {}): RateLimitNamespace & BudgetNamespace & { store: Map<string, number[]> } {
  const store = new Map<string, number[]>();
  const days = new Map<string, number>();
  return {
    store,
    idFromName(name: string) {
      options.names?.push(name);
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
          if (options.broken) throw new Error("unreachable");
          const decision = decideWindow(store.get(name) ?? [], now, limit, windowMs);
          store.set(name, decision.hits);
          return decision;
        },
      };
    },
  };
}

function headersOf(response: Response) {
  return {
    retryAfter: response.headers.get("Retry-After"),
    limit: response.headers.get("X-RateLimit-Limit"),
    remaining: response.headers.get("X-RateLimit-Remaining"),
    reset: response.headers.get("X-RateLimit-Reset"),
  };
}

// The paid gate (paid.test.ts) is off here: these are the windows by address.
const base = { DB: {} as D1Database, ECONOMY_INGEST_ENABLED: "false", ECONOMY_DECIDE_PAID: "false" } as EconomyEnv;

afterEach(() => resetMemoryRateLimits());

describe("rate-limit window", () => {
  it("counts up to the limit and then refuses without adding another hit", () => {
    const first = decideWindow([], 1_000, LIMIT, WINDOW_MS);
    assert.equal(first.ok, true);
    assert.equal(first.remaining, 1);
    const second = decideWindow(first.hits, 2_000, LIMIT, WINDOW_MS);
    assert.equal(second.ok, true);
    assert.equal(second.remaining, 0);
    const third = decideWindow(second.hits, 3_000, LIMIT, WINDOW_MS);
    assert.equal(third.ok, false);
    assert.equal(third.remaining, 0);
    assert.deepEqual(third.hits, second.hits);
    assert.equal(third.retryAfter, 8);
    assert.equal(third.resetAt, Math.ceil((1_000 + WINDOW_MS) / 1000));
  });

  it("starts a new window after the oldest hit leaves", () => {
    const filled = decideWindow(decideWindow([], 1_000, LIMIT, WINDOW_MS).hits, 2_000, LIMIT, WINDOW_MS);
    const later = decideWindow(filled.hits, 1_000 + WINDOW_MS, LIMIT, WINDOW_MS);
    assert.equal(later.ok, true);
    assert.equal(later.remaining, 0);
    assert.deepEqual(later.hits, [2_000, 1_000 + WINDOW_MS]);
  });
});

describe("distributed admit", () => {
  it("asks one Durable Object instance per bucket and address", async () => {
    const names: string[] = [];
    const limiter = fakeLimiter({ names });
    assert.equal((await admitRateLimit(limiter, "guide", "203.0.113.8", LIMIT, WINDOW_MS, 1_000)).ok, true);
    assert.deepEqual(names, [rateLimitInstance("guide", "203.0.113.8")]);
  });

  it("keeps the count when a second isolate asks the same store", async () => {
    const limiter = fakeLimiter();
    assert.equal((await admitRateLimit(limiter, "guide", "203.0.113.9", 1, WINDOW_MS, 1_000)).ok, true);
    const again = await admitRateLimit(limiter, "guide", "203.0.113.9", 1, WINDOW_MS, 2_000);
    assert.equal(again.ok, false);
    assert.equal(again.retryAfter, 9);
  });

  it("falls back to isolate memory when the binding is missing", async () => {
    assert.equal((await admitRateLimit(undefined, "guide", "203.0.113.10", 1, WINDOW_MS, 1_000)).ok, true);
    assert.equal((await admitRateLimit(undefined, "guide", "203.0.113.10", 1, WINDOW_MS, 2_000)).ok, false);
  });

  it("falls back to isolate memory when the stub has no admit, as older fakes do", async () => {
    const names: string[] = [];
    const budgetOnly: BudgetNamespace = {
      idFromName(name: string) {
        names.push(name);
        return { name } as unknown as DurableObjectId;
      },
      get: () => ({ take: async () => ({ ok: true, used: 0, cap: 0 }) }),
    };
    assert.equal((await admitRateLimit(budgetOnly, "guide", "203.0.113.11", 1, WINDOW_MS, 1_000)).ok, true);
    assert.equal((await admitRateLimit(budgetOnly, "guide", "203.0.113.11", 1, WINDOW_MS, 2_000)).ok, false);
    assert.deepEqual(names, [rateLimitInstance("guide", "203.0.113.11"), rateLimitInstance("guide", "203.0.113.11")]);
  });

  it("fails closed when the Durable Object cannot be reached", async () => {
    const refused = await admitRateLimit(fakeLimiter({ broken: true }), "guide", "203.0.113.12", LIMIT, WINDOW_MS, 5_000);
    assert.equal(refused.ok, false);
    assert.equal(refused.remaining, 0);
    assert.equal(refused.retryAfter, 10);
    // A route can tell this refusal from a count that is used up.
    assert.equal(refused.unreachable, true);
    const limiter = fakeLimiter();
    await admitRateLimit(limiter, "guide", "203.0.113.13", 1, WINDOW_MS, 5_000);
    const used = await admitRateLimit(limiter, "guide", "203.0.113.13", 1, WINDOW_MS, 6_000);
    assert.deepEqual([used.ok, used.unreachable], [false, undefined]);
  });
});

describe("429 headers", () => {
  it("answers 429 with Retry-After and the rate-limit headers on /guide", async () => {
    const limiter = fakeLimiter();
    const app = createEconomyApp(new MemoryStore(), { ...base, ECONOMY_DECIDE_BUDGET: limiter });
    const post = () =>
      app.request("http://economy.internal/api/economy/guide", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.70" },
        body: JSON.stringify({ message: "reservas" }),
      });
    for (let attempt = 0; attempt < 30; attempt += 1) assert.equal((await post()).status, 200);
    const refused = await post();
    assert.equal(refused.status, 429);
    assert.deepEqual(await refused.json(), { error: "rate limit", reason: "rate-limit" });
    const headers = headersOf(refused);
    assert.equal(headers.limit, "30");
    assert.equal(headers.remaining, "0");
    assert.ok(Number(headers.retryAfter) >= 1);
    assert.ok(Number(headers.reset) > Math.floor(Date.now() / 1000));
  });

  it("keeps the 429 after a new app instance reads the same Durable Object store", async () => {
    const limiter = fakeLimiter();
    const env = { ...base, ECONOMY_DECIDE_BUDGET: limiter, ECONOMY_DECIDE_ENABLED: "true", ECONOMY_DECIDE_LIMIT: "1", ECONOMY_DECIDE_DAILY_CAP: "1000", AI: { run: async () => ({ answers: {} }) } } as EconomyEnv;
    const post = (app: ReturnType<typeof createEconomyApp>) =>
      app.request("http://economy.internal/api/economy/decide", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.71" },
        body: JSON.stringify({ message: "reservas" }),
      });
    assert.notEqual((await post(createEconomyApp(new MemoryStore(), env))).status, 429);
    const refused = await post(createEconomyApp(new MemoryStore(), env));
    assert.equal(refused.status, 429);
    assert.equal(headersOf(refused).limit, "1");
    assert.equal(headersOf(refused).remaining, "0");
    assert.ok(refused.headers.get("Retry-After"));
    assert.ok(refused.headers.get("X-RateLimit-Reset"));
  });

  it("lets the address through again after the window resets", async () => {
    const limiter = fakeLimiter();
    const original = Date.now;
    let now = 1_700_000_000_000;
    Date.now = () => now;
    try {
      const first = await admitRateLimit(limiter, "guide", "203.0.113.72", 1, RATE_WINDOW_MS, now);
      assert.equal(first.ok, true);
      assert.equal((await admitRateLimit(limiter, "guide", "203.0.113.72", 1, RATE_WINDOW_MS, now + 1_000)).ok, false);
      now += RATE_WINDOW_MS;
      const reset = await admitRateLimit(limiter, "guide", "203.0.113.72", 1, RATE_WINDOW_MS, now);
      assert.equal(reset.ok, true);
      assert.equal(reset.remaining, 0);
    } finally {
      Date.now = original;
    }
  });

  it("uses the memory fallback on /guide when the binding is absent", async () => {
    const app = createEconomyApp(new MemoryStore(), base);
    const post = (ip: string) =>
      app.request("http://economy.internal/api/economy/guide", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": ip },
        body: JSON.stringify({ message: "reservas" }),
      });
    for (let attempt = 0; attempt < 30; attempt += 1) assert.equal((await post("203.0.113.73")).status, 200);
    const refused = await post("203.0.113.73");
    assert.equal(refused.status, 429);
    assert.equal(headersOf(refused).limit, "30");
    assert.equal((await post("203.0.113.74")).status, 200);
  });
});
