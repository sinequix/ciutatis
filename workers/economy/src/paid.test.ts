import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, beforeEach, describe, it, mock } from "node:test";

import { DECISION_MODEL, MemoryStore, PERSON_HEADER } from "@ciutatis/economy";

// The real migrations on SQLite in memory: a fake database would not notice wrong SQL.
import { createTestD1 } from "../../api/src/test-support/sqlite-d1.js";
import { createEconomyApp, type EconomyEnv } from "./app.js";
import { takeFromBudget, type BudgetNamespace } from "./budget.js";
import { GRACE_DAYS, RENEWAL_HOURS, hasAccess } from "./entitlement.js";
import { parseQuota, quotaInstance, returnToQuota, takeFromQuota, type QuotaState } from "./quota.js";
import { decideWindow, resetMemoryRateLimits } from "./rate-limit.js";
import type { AccountsService } from "./session.js";

/**
 * Who may reach a model once the routes are on: a person who is signed in and has paid. Nothing here calls Workers AI,
 * a payment provider, a bucket or a Durable Object.
 */

const SITE = "https://ciutatis.com";
const DAY_MS = 24 * 60 * 60 * 1000;
const packedText = readFileSync(path.resolve(import.meta.dirname, "../../../packages/economy/snapshots/panel.json"));
const BLUE = "ad.dolar.blue";

interface FakeBudget extends BudgetNamespace {
  /** Runs counted against the whole worker. */
  used(): number;
  /** Runs counted against one person today. */
  usedBy(userId: string): number;
  broken: boolean;
}

/** The Durable Object, in memory. Each instance has its own counts, as in production: "all", one per person, one per window. */
function fakeBudget(): FakeBudget {
  const days = new Map<string, number>();
  const windows = new Map<string, number[]>();
  const quotas = new Map<string, QuotaState>();
  const self: FakeBudget = {
    broken: false,
    used: () => [...days.values()].reduce((sum, count) => sum + count, 0),
    usedBy: (userId) => quotas.get(quotaInstance(userId))?.dayRuns ?? 0,
    idFromName: (name: string) => ({ name }) as unknown as DurableObjectId,
    get: (id: DurableObjectId) => {
      const name = (id as unknown as { name: string }).name;
      const reach = () => {
        if (self.broken) throw new Error("the counter cannot be reached");
      };
      return {
        async take(day: string, cap: number, count?: number) {
          reach();
          const { answer, next } = takeFromBudget(days.get(`${name} ${day}`) ?? 0, cap, count);
          days.set(`${name} ${day}`, next);
          return answer;
        },
        async admit(limit: number, windowMs: number, now = Date.now()) {
          reach();
          const decision = decideWindow(windows.get(name) ?? [], now, limit, windowMs);
          windows.set(name, decision.hits);
          return decision;
        },
        async takePerson(day: string, month: string, daily: number, monthly: number, runs: number) {
          reach();
          const { answer, next } = takeFromQuota(quotas.get(name), day, month, { daily, monthly }, runs);
          quotas.set(name, next);
          return answer;
        },
        async giveBack(day: string, month: string, runs: number) {
          reach();
          const next = returnToQuota(quotas.get(name), day, month, runs);
          if (next) quotas.set(name, next);
        },
      };
    },
  };
  return self;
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

/** The accounts worker: the cookie `session=<id>` is the person with that id. `down` makes it fail. */
function accounts(): AccountsService & { seen: number; down: boolean } {
  const self = {
    seen: 0,
    down: false,
    async fetch(request: Request) {
      self.seen += 1;
      if (self.down) throw new Error("the accounts worker is down");
      const id = /session=(\w+)/.exec(request.headers.get("cookie") ?? "")?.[1];
      return Response.json({ user: id ? { id, email: `${id}@example.com`, name: id, emailVerified: true } : null });
    },
  };
  return self;
}

let nth = 0;
const newMessage = () => `qqq www paid ${(nth += 1)}`;
let address = 0;
const newAddress = () => `203.0.113.${(address += 1)}`;
const fromNow = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();

interface Setup {
  cap?: number;
  limit?: number;
  daily?: number | null;
  monthly?: number | null;
  paid?: string;
  enabled?: string;
}

interface Call {
  who?: string | null;
  /** What the page says it is. The person of the cookie when left out. */
  person?: string | null;
  origin?: string | null;
  ip?: string;
}

async function worker(setup: Setup = {}) {
  const calls: string[] = [];
  const budget = fakeBudget();
  const service = accounts();
  const db = createTestD1();
  for (const id of ["ana", "beto"]) {
    await db.prepare(`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES (?1, ?1, ?2, 1, '2026-12-01', '2026-12-01')`).bind(id, `${id}@example.com`).run();
  }
  const quota = (value: number | null | undefined, fallback: number) => (value === null ? {} : String(value ?? fallback));
  const daily = quota(setup.daily, 1000);
  const monthly = quota(setup.monthly, 1000);
  const env = {
    DB: db,
    RAW: bucket,
    ACCOUNTS: service,
    AI: fakeAi(calls),
    ECONOMY_INGEST_ENABLED: "false",
    ECONOMY_DECIDE_ENABLED: setup.enabled ?? "true",
    ECONOMY_DECIDE_BUDGET: budget,
    ECONOMY_DECIDE_DAILY_CAP: String(setup.cap ?? 1000),
    ...(setup.limit === undefined ? {} : { ECONOMY_DECIDE_LIMIT: String(setup.limit) }),
    ...(setup.paid === undefined ? {} : { ECONOMY_DECIDE_PAID: setup.paid }),
    ...(typeof daily === "string" ? { ECONOMY_DECIDE_USER_DAILY: daily } : {}),
    ...(typeof monthly === "string" ? { ECONOMY_DECIDE_USER_MONTHLY: monthly } : {}),
  } as EconomyEnv;
  const app = createEconomyApp(new MemoryStore(), env);

  const post = async (route: string, body: unknown, { who = "ana", person, origin = SITE, ip = newAddress() }: Call = {}) => {
    const text = JSON.stringify(body);
    const says = person === undefined ? who : person;
    const response = await app.request(`${SITE}/api/economy/${route}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        // A browser sends the length. A Request built here does not carry it.
        "content-length": String(Buffer.byteLength(text)),
        "cf-connecting-ip": ip,
        ...(origin ? { origin } : {}),
        ...(who ? { cookie: `session=${who}` } : {}),
        ...(says ? { [PERSON_HEADER]: says } : {}),
      },
      body: text,
    });
    return { status: response.status, headers: response.headers, json: (await response.json()) as Record<string, unknown> };
  };
  const ask = (call: Call = {}, route = "decide/shape") => post(route, { message: newMessage() }, call);

  let rows = 0;
  const subscribe = async (userId: string, status: string, paidUntil: string | null, provider = "rebill") => {
    rows += 1;
    await db
      .prepare(
        `INSERT INTO account_subscriptions (id, user_id, provider, checkout_ref, status, paid_until, amount_cents, currency, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1650000, 'ARS', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      )
      .bind(`sub-${rows}`, userId, provider, `link-${rows}`, status, paidUntil)
      .run();
  };

  return { calls, budget, service, env, db, post, ask, subscribe };
}

describe("the paid gate of the model routes", () => {
  const scope = globalThis as { caches?: unknown };
  const original = scope.caches;
  before(() => void (scope.caches = fakeCaches));
  after(() => {
    if (original === undefined) delete scope.caches;
    else scope.caches = original;
  });
  beforeEach(() => {
    kept.clear();
    resetMemoryRateLimits();
    mock.restoreAll();
    mock.method(console, "error", () => {});
  });

  it("answers 404 without asking who it is or reading a table while the routes are off", async () => {
    const { service, env, calls } = await worker({ enabled: "false" });
    // A database with nothing in it, not even the tables: the deploy can go out before its migration.
    const app = createEconomyApp(new MemoryStore(), { ...env, DB: {} as D1Database });
    for (const route of ["decide", "decide/shape", "decide/formula"]) {
      const response = await app.request(`${SITE}/api/economy/${route}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: SITE, cookie: "session=ana", [PERSON_HEADER]: "ana" },
        body: JSON.stringify({ message: "reservas" }),
      });
      assert.equal(response.status, 404, route);
    }
    assert.equal(service.seen, 0);
    assert.equal(calls.length, 0);
  });

  it("is on unless the worker is told in so many words that it is off", async () => {
    for (const paid of [undefined, "true", "", "no", "FALSE", "0"]) {
      const { ask, calls } = await worker({ paid });
      assert.equal((await ask({ who: null })).status, 401, String(paid));
      assert.equal(calls.length, 0);
    }
    const { ask, calls, service } = await worker({ paid: "false" });
    assert.equal((await ask({ who: null, origin: null })).status, 200);
    assert.equal(calls.length, 1);
    assert.equal(service.seen, 0);
  });

  it("refuses a page of another site before it asks who it is", async () => {
    const { ask, service, subscribe, calls } = await worker();
    await subscribe("ana", "active", fromNow(10));
    for (const origin of [null, "https://example.com"]) {
      const response = await ask({ origin });
      assert.equal(response.status, 403);
      assert.equal(response.json.reason, "origin");
    }
    assert.equal(service.seen, 0);
    assert.equal(calls.length, 0);
  });

  it("asks somebody who is not signed in to sign in", async () => {
    const { ask, subscribe, calls, budget } = await worker();
    await subscribe("ana", "active", fromNow(10));
    const response = await ask({ who: null });
    assert.equal(response.status, 401);
    assert.deepEqual(response.json, { error: "sign in required", reason: "signed-out" });
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(calls.length, 0);
    assert.equal(budget.used(), 0);
  });

  it("lets nobody in when it cannot find out who is asking", async () => {
    const { ask, subscribe, service, calls } = await worker();
    await subscribe("ana", "active", fromNow(10));
    service.down = true;
    const response = await ask();
    assert.equal(response.status, 503);
    assert.equal(response.json.reason, "session-unavailable");
    assert.equal(calls.length, 0);
  });

  it("refuses a page that was opened by somebody else", async () => {
    const { ask, subscribe, calls } = await worker();
    await subscribe("ana", "active", fromNow(10));
    for (const person of ["beto", null]) {
      const response = await ask({ who: "ana", person });
      assert.equal(response.status, 403);
      assert.equal(response.json.reason, "other-person");
    }
    assert.equal(calls.length, 0);
  });

  it("asks for a subscription when there is none that is paid", async () => {
    const cases: Array<[string, (subscribe: (userId: string, status: string, paidUntil: string | null) => Promise<void>) => Promise<void>]> = [
      ["no row", async () => {}],
      ["pending", (subscribe) => subscribe("ana", "pending", null)],
      ["pending with a date", (subscribe) => subscribe("ana", "pending", fromNow(10))],
      ["active and two days past", (subscribe) => subscribe("ana", "active", fromNow(-2))],
      ["cancelled and past", (subscribe) => subscribe("ana", "cancelled", fromNow(-1))],
      ["past due, a day after the grace", (subscribe) => subscribe("ana", "past_due", fromNow(-(GRACE_DAYS + 1)))],
      ["paid with no date", (subscribe) => subscribe("ana", "active", null)],
      ["a date nobody can read", (subscribe) => subscribe("ana", "active", "soon")],
      ["somebody else's", (subscribe) => subscribe("beto", "active", fromNow(10))],
    ];
    for (const [name, arrange] of cases) {
      const { ask, subscribe, calls, budget } = await worker();
      await arrange(subscribe);
      const response = await ask();
      assert.equal(response.status, 402, name);
      assert.deepEqual(response.json, { error: "subscription required", reason: "subscription-required" }, name);
      assert.equal(calls.length, 0, name);
      assert.equal(budget.used(), 0, name);
    }
  });

  it("lets in who paid, until the day they paid for", async () => {
    const cases: Array<[string, string, string]> = [
      ["active", "active", fromNow(10)],
      ["cancelled, with days left", "cancelled", fromNow(2)],
      ["past due, inside the grace", "past_due", fromNow(-(GRACE_DAYS - 1))],
      ["paid with Mercado Pago", "active", fromNow(1)],
    ];
    for (const [name, status, paidUntil] of cases) {
      const { ask, subscribe, calls } = await worker();
      await subscribe("ana", status, paidUntil, name.includes("Mercado") ? "mercadopago" : "rebill");
      const response = await ask();
      assert.equal(response.status, 200, name);
      assert.equal(response.headers.get("cache-control"), "no-store", name);
      assert.equal(calls.length, 1, name);
    }
  });

  it("does not open for a payment made with a test card, unless the worker is in test mode", async () => {
    for (const [mode, status] of [[undefined, 402], ["live", 402], ["test", 200]] as const) {
      const { env, db, calls } = await worker();
      await db
        .prepare(
          `INSERT INTO account_subscriptions (id, user_id, provider, status, paid_until, test, created_at, updated_at)
           VALUES ('sandbox', 'ana', 'rebill', 'active', ?1, 1, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
        )
        .bind(fromNow(10))
        .run();
      const app = createEconomyApp(new MemoryStore(), { ...env, ...(mode ? { BILLING_MODE: mode } : {}) });
      const response = await app.request(`${SITE}/api/economy/decide/shape`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: SITE, cookie: "session=ana", [PERSON_HEADER]: "ana" },
        body: JSON.stringify({ message: newMessage() }),
      });
      assert.equal(response.status, status, String(mode));
      assert.equal(calls.length, status === 200 ? 1 : 0, String(mode));
    }
  });

  it("lets nobody in when the table cannot be read", async () => {
    const { env, calls } = await worker();
    const broken = { prepare: () => ({ bind: () => ({ all: async () => Promise.reject(new Error("D1 is down")) }) }) } as unknown as D1Database;
    const app = createEconomyApp(new MemoryStore(), { ...env, DB: broken });
    const response = await app.request(`${SITE}/api/economy/decide/shape`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: SITE, cookie: "session=ana", [PERSON_HEADER]: "ana" },
      body: JSON.stringify({ message: newMessage() }),
    });
    assert.equal(response.status, 503);
    assert.equal(((await response.json()) as { reason: string }).reason, "subscription-unavailable");
    assert.equal(calls.length, 0);
  });

  it("counts a person's runs of the day wherever they ask from, and nobody else's", async () => {
    const { ask, subscribe, calls, budget } = await worker({ daily: 2 });
    await subscribe("ana", "active", fromNow(10));
    await subscribe("beto", "active", fromNow(10));
    assert.equal((await ask({ who: "ana" })).status, 200);
    assert.equal((await ask({ who: "ana" })).status, 200);
    const third = await ask({ who: "ana" });
    assert.equal(third.status, 429);
    assert.deepEqual(third.json, { error: "user limit", reason: "user-quota", period: "day" });
    assert.equal(calls.length, 2);
    // What a person may not run is not taken from everybody's day either.
    assert.equal(budget.used(), 2);
    assert.equal(budget.usedBy("ana"), 2);
    assert.equal((await ask({ who: "beto" })).status, 200);
  });

  it("counts a person's runs of the month", async () => {
    const { ask, subscribe, calls } = await worker({ daily: 10, monthly: 1 });
    await subscribe("ana", "active", fromNow(10));
    assert.equal((await ask()).status, 200);
    const second = await ask();
    assert.equal(second.status, 429);
    assert.deepEqual(second.json, { error: "user limit", reason: "user-quota", period: "month" });
    assert.equal(calls.length, 1);
  });

  it("gives nobody a run when the worker was not told how many a person has", async () => {
    for (const setup of [{ daily: null }, { monthly: null }, { daily: null, monthly: null }] as Setup[]) {
      const { ask, subscribe, calls } = await worker(setup);
      await subscribe("ana", "active", fromNow(10));
      const response = await ask();
      assert.equal(response.status, 429);
      assert.equal(response.json.reason, "user-quota");
      assert.equal(calls.length, 0);
    }
  });

  it("takes the runs of one decision from the person together or not at all", async () => {
    const { ask, subscribe, calls, budget } = await worker({ daily: 3 });
    await subscribe("ana", "active", fromNow(10));
    // One decision asks for the intention and for every 56 series: more than three runs.
    const response = await ask({}, "decide");
    assert.equal(response.status, 429);
    assert.equal(response.json.reason, "user-quota");
    assert.equal(calls.length, 0);
    assert.equal(budget.usedBy("ana"), 0);
    assert.equal(budget.used(), 0);
  });

  it("gives a person their runs back when the worker's day is spent", async () => {
    const { ask, subscribe, calls, budget } = await worker({ cap: 0 });
    await subscribe("ana", "active", fromNow(10));
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await ask();
      assert.equal(response.status, 429);
      assert.deepEqual(response.json, { error: "daily limit", reason: "daily-cap" });
    }
    assert.equal(calls.length, 0);
    assert.equal(budget.usedBy("ana"), 0);
  });

  it("gives nobody a run when the counter cannot be reached", async () => {
    const { ask, subscribe, calls, budget } = await worker();
    await subscribe("ana", "active", fromNow(10));
    budget.broken = true;
    assert.equal((await ask()).status, 429);
    assert.equal(calls.length, 0);
  });

  it("gives nobody a run when the person's own count cannot be taken", async () => {
    // The window answers and the count of the person does not: it fails, or it is a counter from before there was one.
    for (const takePerson of [async () => Promise.reject(new Error("the count cannot be reached")), undefined]) {
      const { env, subscribe, calls, budget } = await worker();
      await subscribe("ana", "active", fromNow(10));
      const counter: BudgetNamespace = { idFromName: budget.idFromName, get: (id) => ({ ...budget.get(id), takePerson }) };
      const app = createEconomyApp(new MemoryStore(), { ...env, ECONOMY_DECIDE_BUDGET: counter });
      const response = await app.request(`${SITE}/api/economy/decide/shape`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: SITE, cookie: "session=ana", [PERSON_HEADER]: "ana" },
        body: JSON.stringify({ message: newMessage() }),
      });
      assert.equal(response.status, 429);
      assert.deepEqual(await response.json(), { error: "user limit", reason: "user-quota" });
      assert.equal(calls.length, 0);
      assert.equal(budget.used(), 0);
    }
  });

  it("limits a person's requests in ten minutes, not an address's", async () => {
    const { ask, subscribe, calls } = await worker({ limit: 1 });
    await subscribe("ana", "active", fromNow(10));
    await subscribe("beto", "active", fromNow(10));
    assert.equal((await ask({ who: "ana" })).status, 200);
    const second = await ask({ who: "ana" });
    assert.equal(second.status, 429);
    assert.equal(second.json.reason, "rate-limit");
    assert.ok(second.headers.get("retry-after"));
    // Two people behind one address do not share a limit.
    assert.equal((await ask({ who: "beto", ip: "203.0.113.250" })).status, 200);
    assert.equal(calls.length, 2);
  });

  it("serves a kept answer to who paid at no cost, and to nobody else", async () => {
    const { post, subscribe, calls, budget } = await worker({ daily: 1 });
    await subscribe("ana", "active", fromNow(10));
    const message = newMessage();
    assert.equal((await post("decide/shape", { message })).status, 200);
    // The day is spent: a new message is refused, the kept one is not.
    assert.equal((await post("decide/shape", { message: newMessage() })).status, 429);
    assert.equal((await post("decide/shape", { message })).status, 200);
    assert.equal(calls.length, 1);
    assert.equal(budget.usedBy("ana"), 1);
    assert.equal((await post("decide/shape", { message }, { who: "beto" })).status, 402);
    assert.equal((await post("decide/shape", { message }, { who: null })).status, 401);
  });

  it("keeps one subscription that charges per person, and only the providers and states it knows", async () => {
    const { subscribe, db } = await worker();
    await subscribe("ana", "active", fromNow(10));
    await assert.rejects(subscribe("ana", "past_due", fromNow(-1)), /UNIQUE/);
    await assert.rejects(subscribe("ana", "paused", fromNow(10)), /UNIQUE/);
    await assert.rejects(subscribe("ana", "trial", fromNow(10)), /CHECK/);
    await assert.rejects(subscribe("ana", "pending", null, "stripe"), /CHECK/);
    // What ended and what never started do not count: a person may come back, or try again.
    await subscribe("ana", "cancelled", fromNow(-40));
    await subscribe("ana", "pending", null);
    // The same payment link is one attempt, not two.
    await assert.rejects(
      db.prepare(`INSERT INTO account_subscriptions (id, user_id, provider, checkout_ref, amount_cents, created_at, updated_at) VALUES ('again', 'beto', 'rebill', 'link-1', 1650000, 'now', 'now')`).run(),
      /UNIQUE/,
    );
    // Deleting the person deletes what they paid for, once nothing of theirs charges or can be paid.
    await db.prepare(`UPDATE account_subscriptions SET status = 'cancelled' WHERE user_id = 'ana'`).run();
    await db.prepare(`DELETE FROM "user" WHERE id = 'ana'`).run();
    assert.equal((await db.prepare(`SELECT COUNT(*) AS rows FROM account_subscriptions`).first<{ rows: number }>())?.rows, 0);
  });

  it("does not let a person be deleted while a subscription charges them or a checkout of theirs can be paid", async () => {
    const { subscribe, db } = await worker();
    const remove = (id: string) => db.prepare(`DELETE FROM "user" WHERE id = ?1`).bind(id).run();
    const people = async () => (await db.prepare(`SELECT id FROM "user" ORDER BY id`).all<{ id: string }>()).results.map((row) => row.id);
    const everyone = await people();
    // Rebill would go on charging, or somebody would pay the link, and nothing here would find it again.
    for (const status of ["pending", "active", "past_due", "paused"]) {
      await db.prepare(`DELETE FROM account_subscriptions`).run();
      await subscribe("ana", status, status === "pending" ? null : fromNow(10));
      await assert.rejects(remove("ana"), /cancel it at the provider first/, status);
      assert.deepEqual(await people(), everyone, status);
      assert.equal((await db.prepare(`SELECT COUNT(*) AS rows FROM account_subscriptions`).first<{ rows: number }>())?.rows, 1, status);
    }
    // A row made with the provider's test mode counts as well: this worker may not be the one that can cancel it.
    await db.prepare(`UPDATE account_subscriptions SET test = 1`).run();
    await assert.rejects(remove("ana"), /cancel it at the provider first/);
    // What another person has does not keep this one, and what ended keeps nobody.
    await remove("beto");
    await db.prepare(`UPDATE account_subscriptions SET status = 'cancelled'`).run();
    await remove("ana");
    assert.deepEqual(await people(), everyone.filter((id) => id !== "ana" && id !== "beto"));
  });

  it("does not count a request that is not a message", async () => {
    const { post, subscribe, budget } = await worker({ limit: 1 });
    await subscribe("ana", "active", fromNow(10));
    assert.equal((await post("decide/shape", {})).status, 400);
    assert.equal((await post("decide/shape", { message: newMessage() })).status, 200);
    assert.equal(budget.usedBy("ana"), 1);
  });
});

describe("who has access", () => {
  const now = Date.parse("2026-12-30T12:00:00.000Z");
  const at = (days: number) => new Date(now + days * DAY_MS).toISOString();

  it("is who has a paid day ahead, whatever happened to the subscription since", () => {
    assert.equal(hasAccess([], now), false);
    assert.equal(hasAccess([{ status: "active", paid_until: at(1) }], now), true);
    assert.equal(hasAccess([{ status: "cancelled", paid_until: at(1) }], now), true);
    assert.equal(hasAccess([{ status: "paused", paid_until: at(1) }], now), true);
    assert.equal(hasAccess([{ status: "paused", paid_until: at(-1) }], now), false);
    assert.equal(hasAccess([{ status: "cancelled", paid_until: at(0) }], now), false);
    assert.equal(hasAccess([{ status: "pending", paid_until: at(30) }], now), false);
    assert.equal(hasAccess([{ status: "something new", paid_until: at(30) }], now), false);
    assert.equal(hasAccess([{ status: "active", paid_until: null }], now), false);
    assert.equal(hasAccess([{ status: "active", paid_until: "2027" }], now), false);
  });

  it("gives a renewal a day for its notice to arrive, and only to a subscription that is being charged", () => {
    // The provider charges at `paid_until` and says so afterwards: nobody who pays is refused in between.
    assert.equal(hasAccess([{ status: "active", paid_until: at(0) }], now), true);
    assert.equal(hasAccess([{ status: "active", paid_until: at(-RENEWAL_HOURS / 24 + 0.01) }], now), true);
    assert.equal(hasAccess([{ status: "active", paid_until: at(-RENEWAL_HOURS / 24) }], now), false);
    assert.equal(hasAccess([{ status: "cancelled", paid_until: at(-0.01) }], now), false);
    assert.equal(hasAccess([{ status: "paused", paid_until: at(-0.01) }], now), false);
  });

  it("gives a failed charge three days and no more", () => {
    assert.equal(hasAccess([{ status: "past_due", paid_until: at(-GRACE_DAYS + 0.01) }], now), true);
    assert.equal(hasAccess([{ status: "past_due", paid_until: at(-GRACE_DAYS) }], now), false);
    // The grace is for a charge that failed, not for a subscription that ended.
    assert.equal(hasAccess([{ status: "cancelled", paid_until: at(-1) }], now), false);
  });

  it("needs one row that gives it", () => {
    assert.equal(hasAccess([{ status: "cancelled", paid_until: at(-40) }, { status: "active", paid_until: at(20) }], now), true);
  });
});

describe("the count of a person who leaves", () => {
  it("is not given back: a page can ask to leave with the session alone, and the account may stay", async () => {
    const { ask, post, subscribe, budget } = await worker({ paid: "true", daily: 1 });
    // Cancelled with days left: they still have access, and nothing is open that keeps them from leaving.
    await subscribe("ana", "cancelled", fromNow(2));
    assert.equal((await ask()).status, 200);
    assert.equal((await ask()).status, 429);

    const left = await post("me/leave", {});
    assert.equal(left.status, 200, JSON.stringify(left.json));
    // Asking to leave is not a way to start the day again.
    assert.equal(budget.usedBy("ana"), 1);
    assert.equal((await ask()).status, 429);
  });

  it("does not keep them from leaving when the counter cannot be reached", async () => {
    const { post, budget } = await worker({ paid: "true" });
    budget.broken = true;
    assert.equal((await post("me/leave", {})).status, 200);
  });
});

describe("a person's quota", () => {
  const caps = { daily: 3, monthly: 5 };

  it("counts the day and the month together or not at all", () => {
    const first = takeFromQuota(undefined, "2026-12-30", "2026-12", caps, 2);
    assert.deepEqual(first, { answer: { ok: true }, next: { day: "2026-12-30", dayRuns: 2, month: "2026-12", monthRuns: 2 } });
    const refused = takeFromQuota(first.next, "2026-12-30", "2026-12", caps, 2);
    assert.deepEqual(refused, { answer: { ok: false, period: "day" }, next: first.next });
    assert.deepEqual(takeFromQuota(first.next, "2026-12-30", "2026-12", caps, 1).next.dayRuns, 3);
  });

  it("starts the day again and keeps the month", () => {
    const spent = { day: "2026-12-30", dayRuns: 3, month: "2026-12", monthRuns: 4 };
    assert.deepEqual(takeFromQuota(spent, "2026-12-31", "2026-12", caps, 1), {
      answer: { ok: true },
      next: { day: "2026-12-31", dayRuns: 1, month: "2026-12", monthRuns: 5 },
    });
    // The month is what the person waits longest for, so it is the one named.
    assert.deepEqual(takeFromQuota({ ...spent, monthRuns: 5 }, "2026-12-30", "2026-12", caps, 1).answer, { ok: false, period: "month" });
    assert.deepEqual(takeFromQuota({ ...spent, monthRuns: 5 }, "2027-01-01", "2027-01", caps, 1).next, { day: "2027-01-01", dayRuns: 1, month: "2027-01", monthRuns: 1 });
  });

  it("gives back what was taken, and only in the day and month it was taken", () => {
    const spent = { day: "2026-12-30", dayRuns: 3, month: "2026-12", monthRuns: 4 };
    assert.deepEqual(returnToQuota(spent, "2026-12-30", "2026-12", 2), { day: "2026-12-30", dayRuns: 1, month: "2026-12", monthRuns: 2 });
    assert.deepEqual(returnToQuota(spent, "2026-12-31", "2026-12", 9), { day: "2026-12-30", dayRuns: 3, month: "2026-12", monthRuns: 0 });
    assert.deepEqual(returnToQuota(spent, "2027-01-01", "2027-01", 2), spent);
    assert.equal(returnToQuota(undefined, "2026-12-30", "2026-12", 2), undefined);
  });

  it("reads a missing or odd number of runs as none", () => {
    assert.equal(parseQuota("600"), 600);
    assert.equal(parseQuota("0"), 0);
    for (const value of [undefined, "", "many", "-1", "1.5", "1000001"]) assert.equal(parseQuota(value), 0, String(value));
  });
});
