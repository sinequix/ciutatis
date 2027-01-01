import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beforeEach, describe, it, mock } from "node:test";

import { MemoryStore, PERSON_HEADER } from "@ciutatis/economy";

// The real migrations on SQLite in memory: a fake database would not notice wrong SQL.
import { createTestD1 } from "../../api/src/test-support/sqlite-d1.js";
// How the worker of the accounts asks this one to close what a person has here, as that worker has it.
import { leaveEconomy } from "../../api/src/lib/economy-leave.js";
import { createEconomyApp, type EconomyEnv } from "./app.js";
import { REBILL_API } from "./billing-rebill.js";
import { decideWindow, resetMemoryRateLimits } from "./rate-limit.js";
import type { AccountsService } from "./session.js";

/**
 * Subscribing with Rebill: the routes a person uses and the notices Rebill sends. Rebill here is a few maps in
 * memory behind `fetch`: nothing leaves this process, and no key, card or person is real.
 */

const SITE = "https://ciutatis.com";
const ME = "/api/economy/me/subscription";
const HOOK = "/api/economy/billing/rebill";
const LEAVE = "/api/economy/me/leave";
const DAY_MS = 24 * 60 * 60 * 1000;
const KEY = "sk_test_not_a_real_key";
const SECRET = `whsec_${"ab".repeat(32)}`;
const PLAN = "test_pln_ciutatis_plus";
const fromNow = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString();

interface Seen {
  method: string;
  path: string;
  key: string | null;
  body: any;
}

/** Rebill's API for the seven calls this worker makes: as its documentation describes it, but for the search and for archiving a link, which are as its test mode took them. */
function fakeRebill() {
  const self = {
    links: new Map<string, any>(),
    subscriptions: new Map<string, any>(),
    payments: new Map<string, any>(),
    seen: [] as Seen[],
    down: false,
    /** What the ids it gives start with. Test mode gives `test_`. */
    prefix: "test_",
    count: 0,
    calls: (method: string, start = "/") => self.seen.filter((item) => item.method === method && item.path.startsWith(start)),
    /**
     * Somebody pays a link: Rebill makes a subscription and its first payment. With `subscription: null` the payment
     * names a subscription that Rebill does not have, which is what its test mode does when the card is refused.
     */
    pay(linkId: string, { status = "approved", next = fromNow(30), plan = PLAN, subscription = "active" }: { status?: string; next?: string; plan?: string; subscription?: string | null } = {}) {
      const link = self.links.get(linkId);
      // Its page says "Payment link not found" (test mode, 2026-12-31).
      assert.ok(!link?.archived, "an archived link takes no payment");
      self.count += 1;
      const subscriptionId = `${self.prefix}sub_${self.count}`;
      const paymentId = `${self.prefix}pay_${self.count}`;
      const at = new Date().toISOString();
      if (subscription !== null) {
        // As its test mode did (2026-12-30): the subscription carries what the link was given, and the link's id.
        const metadata = link ? { ...link.metadata, paymentLinkId: linkId } : undefined;
        self.subscriptions.set(subscriptionId, { id: subscriptionId, status: subscription, nextChargeDate: next, lastChargeDate: at, createdAt: at, amount: 16500, currency: "ARS", plan: { id: plan }, customer: { email: "payer@example.com" }, metadata });
        // A link that one person pays once ends when it is paid, and stays when the card is refused.
        if (link?.isSingleUse && status === "approved") link.status = "expired";
      }
      self.payments.set(paymentId, { id: paymentId, status, subscriptionId, amount: 16500, currency: "ARS", type: "first_subscription_payment", createdAt: at });
      return { subscriptionId, paymentId, data: { payment: { id: paymentId, status: "approved" }, paymentLinkId: linkId, planId: plan, subscriptionId } };
    },
    /**
     * Rebill charges a renewal, as its test mode did: the payment is there first, and the subscription says the
     * charge and the next date a moment later. `shown` is how many more reads of a subscription still find it as
     * it was; without it, it never catches up by itself and `show()` does it.
     */
    renew(subscriptionId: string, { next = fromNow(60), shown }: { next?: string; shown?: number } = {}) {
      self.count += 1;
      const paymentId = `${self.prefix}pay_${self.count}`;
      const at = new Date().toISOString();
      self.payments.set(paymentId, { id: paymentId, status: "approved", subscriptionId, amount: 16500, currency: "ARS", type: "recurring_subscription_payment", createdAt: at });
      const show = () => Object.assign(self.subscriptions.get(subscriptionId), { nextChargeDate: next, lastChargeDate: at });
      self.later = shown === undefined ? null : { reads: shown, apply: show };
      return { paymentId, next, show, data: { payment: { id: paymentId, status: "approved" }, planId: self.subscriptions.get(subscriptionId).plan.id, subscriptionId } };
    },
    later: null as null | { reads: number; apply: () => void },
    /** Rebill changed what its search takes, and refuses what this worker sends. */
    searchRefused: false,
    /** What happens at Rebill in the moment before a link is archived. */
    closing: null as null | (() => void),
    /** Rebill says it archived a link and did not. */
    closeIgnored: false,
    /** What happens in the moment a link is being made, before Rebill gives it. */
    linking: null as null | (() => Promise<void> | void),
    /** While this is pending Rebill answers nothing: every call to it waits. */
    held: null as null | Promise<void>,
    /**
     * The search of subscriptions, as strict as Rebill's test mode was on 2026-12-30, which is not what its
     * documentation says: filters and paging each in an object of their own, any other name refused, a hundred to a
     * page at most, both ends of the dates included, and 201 for an answer.
     */
    search(body: any): Response {
      if (self.searchRefused) return Response.json({ statusCode: 400, message: "Validation failed", details: ["property filters should not exist"] }, { status: 400 });
      const wrong: string[] = [];
      const only = (value: any, names: string[], where: string) => {
        for (const name of Object.keys(value ?? {})) if (!names.includes(name)) wrong.push(`${where}property ${name} should not exist`);
      };
      only(body, ["filters", "pagination"], "");
      only(body?.filters, ["planId", "createdAt"], "filters.");
      only(body?.filters?.createdAt, ["startDate", "endDate"], "filters.createdAt.");
      only(body?.pagination, ["limit", "offset", "sort", "order"], "pagination.");
      const limit = body?.pagination?.limit ?? 10;
      const offset = body?.pagination?.offset ?? 0;
      if (limit > 100) wrong.push("pagination.limit must not be greater than 100");
      if (wrong.length > 0) return Response.json({ statusCode: 400, message: "Validation failed", details: wrong }, { status: 400 });
      const { planId, createdAt } = body?.filters ?? {};
      const matching = [...self.subscriptions.values()]
        .filter((item) => (!planId || item.plan.id === planId) && (!createdAt?.startDate || item.createdAt >= createdAt.startDate) && (!createdAt?.endDate || item.createdAt <= createdAt.endDate))
        .sort((one, other) => (one.createdAt < other.createdAt ? -1 : one.createdAt > other.createdAt ? 1 : 0));
      if (body?.pagination?.order !== "ASC") matching.reverse();
      const records = matching.slice(offset, offset + limit);
      return Response.json(
        { records, pagination: { totalItems: matching.length, totalPages: Math.ceil(matching.length / limit), currentPage: Math.floor(offset / limit) + 1, itemsPerPage: limit, hasNextPage: offset + limit < matching.length, hasPreviousPage: offset > 0 } },
        { status: 201 },
      );
    },
    async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const request = new Request(input, init);
      const url = new URL(request.url);
      assert.equal(url.origin + "/v3", REBILL_API, "this worker calls nothing but Rebill");
      const path = url.pathname.replace(/^\/v3/, "");
      const body: any = request.method === "GET" ? null : await request.json().catch(() => null);
      self.seen.push({ method: request.method, path, key: request.headers.get("x-api-key"), body });
      if (self.held) await self.held;
      if (self.down) return Response.json({ message: "unavailable" }, { status: 503 });
      const [, kind, id] = path.split("/");
      if (request.method === "GET" && kind === "subscriptions" && self.later && (self.later.reads -= 1) < 0) {
        self.later.apply();
        self.later = null;
      }
      if (request.method === "POST" && path === "/payment-links") {
        const linking = self.linking;
        self.linking = null;
        await linking?.();
        self.count += 1;
        const link = { ...body, id: `${self.prefix}pl_${self.count}`, url: `https://pay.rebill.com/thc/${self.prefix}pl_${self.count}`, status: "active", type: "plan" };
        self.links.set(link.id, link);
        return Response.json(link, { status: 201 });
      }
      if (request.method === "POST" && path === "/subscriptions/search") return self.search(body);
      const found = kind === "payment-links" ? self.links.get(id!) : kind === "subscriptions" ? self.subscriptions.get(id!) : kind === "payments" ? self.payments.get(id!) : undefined;
      // An archived link is not found any more, by `GET` or by anything else (test mode, 2026-12-31).
      if (!found || (kind === "payment-links" && found.archived)) return Response.json({ message: "not found" }, { status: 404 });
      if (request.method === "PATCH" && kind === "payment-links") {
        // Only this: what is sent replaces what the link has, and its metadata carries the reference of the row.
        assert.deepEqual(body, { archive: true });
        self.closing?.();
        self.closing = null;
        // The answer shows the link as it was, `active` and all: only the next read says it is gone.
        const { archived: _, ...shown } = found;
        if (!self.closeIgnored) found.archived = true;
        return Response.json(shown);
      }
      if (request.method === "PATCH" && kind === "subscriptions") {
        assert.deepEqual(body, { status: "cancelled" });
        // Rebill's test mode kept the date it would have charged next (2026-12-30).
        found.status = "cancelled";
      }
      return Response.json(found);
    },
  };
  return self;
}

/** The accounts worker: the cookie `session=<id>` is the person with that id. Everybody but `caro` verified their email. */
function accounts(): AccountsService {
  return {
    async fetch(request: Request) {
      const id = /session=(\w+)/.exec(request.headers.get("cookie") ?? "")?.[1];
      return Response.json({ user: id ? { id, email: `${id}@example.com`, name: id, emailVerified: id !== "caro" } : null });
    },
  };
}

interface Call {
  who?: string | null;
  body?: unknown;
  origin?: string | null;
  /** The routes the path is under. The subscription's, unless the test says otherwise. */
  base?: string;
  /** The runtime gives the worker no way to go on after its answer. */
  noAfter?: boolean;
}

/** The counter of the limits as production binds it: one that outlives the worker, and that can stop answering. */
function counter() {
  const hits = new Map<string, number[]>();
  const self = {
    broken: false,
    namespace: {
      idFromName: (name: string) => ({ name }) as unknown as DurableObjectId,
      get: (id: DurableObjectId) => ({
        async admit(limit: number, windowMs: number, now = Date.now()) {
          if (self.broken) throw new Error("unreachable");
          const name = (id as unknown as { name: string }).name;
          const decision = decideWindow(hits.get(name) ?? [], now, limit, windowMs);
          hits.set(name, decision.hits);
          return decision;
        },
      }),
    },
  };
  return self;
}

async function worker(extra: Record<string, unknown> = {}) {
  const rebill = fakeRebill();
  mock.method(globalThis, "fetch", rebill.fetch);
  const db = createTestD1();
  for (const id of ["ana", "beto", "caro"]) {
    await db.prepare(`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES (?1, ?1, ?2, 1, '2026-12-01', '2026-12-01')`).bind(id, `${id}@example.com`).run();
  }
  const env = {
    DB: db,
    ACCOUNTS: accounts(),
    ECONOMY_INGEST_ENABLED: "false",
    BILLING_MODE: "test",
    REBILL_API_KEY: KEY,
    REBILL_PLAN_ID: PLAN,
    REBILL_WEBHOOK_SECRET: SECRET,
    ...extra,
  } as unknown as EconomyEnv;
  for (const [name, value] of Object.entries(extra)) if (value === undefined) delete (env as unknown as Record<string, unknown>)[name];
  const app = createEconomyApp(new MemoryStore(), env);

  /** What the worker left to go on after an answer, as the runtime takes it (`waitUntil`). */
  const after: Promise<unknown>[] = [];
  const runtime = { waitUntil: (work: Promise<unknown>) => void after.push(work), passThroughOnException: () => {}, props: {} };
  /** All of it is done, as some moments after the answer went out. No call waits for this by itself. */
  const settled = async () => {
    while (after.length > 0) await Promise.all(after.splice(0));
  };

  const call = async (method: string, path: string, { who = "ana", body, origin = SITE, noAfter = false, base = ME }: Call = {}) => {
    const write = method !== "GET";
    const response = await app.request(
      `${SITE}${base}${path}`,
      {
        method,
        headers: {
          ...(write ? { "content-type": "application/json" } : {}),
          ...(write && origin ? { origin } : {}),
          ...(who ? { cookie: `session=${who}`, [PERSON_HEADER]: who } : {}),
        },
        ...(write ? { body: JSON.stringify(body ?? {}) } : {}),
      },
      env,
      noAfter ? undefined : (runtime as unknown as ExecutionContext),
    );
    return { status: response.status, headers: response.headers, json: (await response.json()) as any };
  };

  let notices = 0;
  /** A notice as Rebill sends it. `signature` is what the header says: the right one unless the test says otherwise. */
  const notify = async (event: string, data: unknown, { logId, signature, secret = SECRET }: { logId?: string; signature?: string | null; secret?: string } = {}) => {
    notices += 1;
    const text = JSON.stringify({ data, webhook: { id: "we_1", event, url: `${SITE}${HOOK}`, logId: logId ?? `we_log_${notices}` } });
    const signed = signature === undefined ? createHmac("sha256", secret).update(text).digest("hex") : signature;
    const response = await app.request(`${SITE}${HOOK}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(signed === null ? {} : { "x-rebill-signature": signed }) },
      body: text,
    });
    return { status: response.status, json: (await response.json()) as any };
  };

  const rows = async (userId = "ana") =>
    (await db.prepare(`SELECT id, provider, checkout_ref, provider_subscription_id, status, paid_until, amount_cents, currency, test, cancelled_at FROM account_subscriptions WHERE user_id = ?1 ORDER BY created_at, rowid`).bind(userId).all<any>()).results;
  // Copied: the rows SQLite gives have no prototype, and a comparison with a plain object would say they differ.
  const events = async () => (await db.prepare(`SELECT event_id, event, object_id, subscription_id, outcome FROM billing_events ORDER BY processed_at, rowid`).all<any>()).results.map((row) => ({ ...row }));

  /** A person starts, pays and Rebill says so: the whole way to a paid row. */
  const subscribed = async (who = "ana", next = fromNow(30)) => {
    const started = await call("POST", "", { who });
    assert.equal(started.status, 201, JSON.stringify(started.json));
    const linkId = (await rows(who)).at(-1)!.checkout_ref as string;
    const paid = rebill.pay(linkId, { next });
    assert.equal((await notify("payment.created", paid.data)).status, 200);
    return { linkId, ...paid };
  };

  /** A person starts and pays, and Rebill tells this worker nothing: every notice of that payment is lost. */
  const lost = async (who = "ana", next = fromNow(30)) => {
    const started = await call("POST", "", { who });
    assert.equal(started.status, 201, JSON.stringify(started.json));
    const row = (await rows(who)).at(-1)!;
    return { rowId: row.id as string, linkId: row.checkout_ref as string, ...rebill.pay(row.checkout_ref, { next }) };
  };
  /** Some minutes go by since anything was written about a person's rows. */
  const minutesLater = (who = "ana") => db.prepare(`UPDATE account_subscriptions SET updated_at = ?1 WHERE user_id = ?2`).bind(fromNow(-0.003), who).run();

  return { rebill, db, env, app, call, settled, notify, rows, events, subscribed, lost, minutesLater };
}

describe("subscribing with Rebill", () => {
  beforeEach(() => {
    resetMemoryRateLimits();
    mock.restoreAll();
    mock.method(console, "error", () => {});
  });

  it("answers 404 to everything that charges until the worker is told how, and still says what a person has", async () => {
    const offs: Array<Record<string, string | undefined>> = [
      { BILLING_MODE: undefined },
      { BILLING_MODE: "yes" },
      { REBILL_API_KEY: undefined },
      { REBILL_PLAN_ID: undefined },
      // A plan of the real organization on a worker that says it is testing, and the other way round.
      { REBILL_PLAN_ID: "pln_real" },
      { BILLING_MODE: "live" },
    ];
    for (const off of offs) {
      const { call, notify, rebill } = await worker(off);
      assert.equal((await call("POST", "")).status, 404, JSON.stringify(off));
      assert.equal((await call("POST", "/cancel")).status, 404, JSON.stringify(off));
      assert.equal((await notify("payment.created", {})).status, 404, JSON.stringify(off));
      const seen = await call("GET", "");
      assert.equal(seen.status, 200);
      assert.deepEqual(seen.json, { subscription: null, access: false, pending: false, available: [], refreshing: false });
      assert.equal(rebill.seen.length, 0);
    }
    // Without the secret of the notices there is nobody to say that somebody paid, so nobody is sent to pay.
    const { call, notify } = await worker({ REBILL_WEBHOOK_SECRET: undefined });
    assert.equal((await call("POST", "")).status, 404);
    assert.equal((await notify("payment.created", {})).status, 404);
  });

  it("starts only for a person who is signed in, on a page of this site, with a verified email", async () => {
    const { call, rebill, rows } = await worker();
    assert.equal((await call("POST", "", { who: null })).status, 401);
    assert.equal((await call("POST", "", { origin: "https://example.com" })).json.reason, "origin");
    const unverified = await call("POST", "", { who: "caro" });
    assert.equal(unverified.status, 403);
    assert.equal(unverified.json.reason, "email-unverified");
    assert.equal(rebill.seen.length, 0);
    assert.deepEqual(await rows("caro"), []);
  });

  it("sends a person to pay with a link of their own for the plan", async () => {
    const { call, rebill, rows } = await worker();
    const started = await call("POST", "", { body: { locale: "en" } });
    assert.equal(started.status, 201);
    assert.equal(started.headers.get("cache-control"), "no-store");
    const [row] = await rows();
    assert.deepEqual(started.json, { checkoutUrl: `https://pay.rebill.com/thc/${row.checkout_ref}` });
    assert.deepEqual({ ...row, id: "x" }, { id: "x", provider: "rebill", checkout_ref: "test_pl_1", provider_subscription_id: null, status: "pending", paid_until: null, amount_cents: null, currency: "ARS", test: 1, cancelled_at: null });

    const [created] = rebill.calls("POST", "/payment-links");
    assert.equal(created!.key, KEY);
    assert.deepEqual(created!.body.plan, { id: PLAN });
    assert.equal(created!.body.isSingleUse, true);
    assert.deepEqual(created!.body.paymentMethods, [{ methods: ["card"], currency: "ARS" }]);
    assert.deepEqual(created!.body.redirectUrls, {
      approved: `${SITE}/account?subscription=approved`,
      rejected: `${SITE}/account?subscription=rejected`,
      pending: `${SITE}/account?subscription=pending`,
    });
    assert.deepEqual(created!.body.prefilledFields, { customer: { email: "ana@example.com" } });
    // Our reference, and nothing of the person.
    assert.deepEqual(created!.body.metadata, { reference: row.id });
    assert.ok(Date.parse(created!.body.expirationDate) > Date.now());

    const seen = await call("GET", "");
    assert.deepEqual(seen.json, { subscription: null, access: false, pending: true, available: ["rebill"], refreshing: false });
  });

  it("goes back to the Spanish account page unless the page says English", async () => {
    const { call, rebill } = await worker({ BILLING_RETURN_ORIGIN: "https://staging.ciutatis.com" });
    await call("POST", "");
    assert.equal(rebill.calls("POST")[0]!.body.redirectUrls.approved, "https://staging.ciutatis.com/es/cuenta?subscription=approved");
  });

  it("gives no second link to a person whose link ended before its day, though Rebill shows no subscription of it yet", async () => {
    // As Rebill's test mode did on 2026-12-30: the link ends when it is paid, a day before its time is up.
    const { call, notify, rebill, rows } = await worker();
    await call("POST", "");
    rebill.links.get("test_pl_1").status = "expired";
    const again = await call("POST", "");
    assert.equal(again.status, 409);
    assert.equal(again.json.reason, "payment-confirming");
    assert.equal(rebill.calls("POST", "/payment-links").length, 1);
    assert.deepEqual((await rows()).map((row) => [row.checkout_ref, row.status]), [["test_pl_1", "pending"]]);

    // The notice comes, and the row it was waiting for is still there.
    rebill.links.get("test_pl_1").status = "active";
    const paid = rebill.pay("test_pl_1");
    assert.equal((await notify("payment.created", paid.data)).status, 200);
    assert.equal((await rows())[0].status, "active");
    assert.equal((await call("POST", "")).json.reason, "already-subscribed");
  });

  it("finds the payment at Rebill, and makes no second link, when a person who paid asks to subscribe again", async () => {
    const next = fromNow(30);
    const { call, rebill, rows, lost } = await worker();
    const paid = await lost("ana", next);
    const again = await call("POST", "");
    assert.equal(again.status, 409);
    assert.equal(again.json.reason, "already-subscribed");
    assert.equal(rebill.calls("POST", "/payment-links").length, 1);
    assert.deepEqual((await rows()).map((row) => [row.provider_subscription_id, row.status, row.paid_until]), [[paid.subscriptionId, "active", next]]);
  });

  it("finds it too once the day of the link went by, when another link would be a second charge", async () => {
    const { call, rebill, db, rows, lost } = await worker();
    const paid = await lost();
    // Started more than a day ago, and paid half a day ago.
    await db.prepare(`UPDATE account_subscriptions SET created_at = ?1`).bind(fromNow(-1.1)).run();
    rebill.subscriptions.get(paid.subscriptionId).createdAt = fromNow(-0.5);
    assert.equal((await call("POST", "")).json.reason, "already-subscribed");
    assert.equal(rebill.calls("POST", "/payment-links").length, 1);
    assert.deepEqual((await rows()).map((row) => [row.provider_subscription_id, row.status]), [[paid.subscriptionId, "active"]]);
  });

  it("makes no new link while it cannot ask Rebill whether the one that ended was paid", async () => {
    const { call, rebill, db, rows, lost } = await worker();
    await lost();
    await db.prepare(`UPDATE account_subscriptions SET created_at = ?1`).bind(fromNow(-1.1)).run();
    rebill.searchRefused = true;
    const again = await call("POST", "");
    assert.equal(again.status, 503);
    assert.equal(again.json.reason, "provider-unavailable");
    assert.equal(rebill.calls("POST", "/payment-links").length, 1);
    assert.deepEqual((await rows()).map((row) => [row.provider_subscription_id, row.status]), [[null, "pending"]]);
  });

  it("gives the same link to a person who asks again before paying, and a new one when that one ended", async () => {
    const { call, rebill, db, rows } = await worker();
    const first = await call("POST", "");
    const second = await call("POST", "");
    assert.equal(second.status, 200);
    assert.deepEqual(second.json, first.json);
    assert.equal(rebill.calls("POST").length, 1);

    // Its day went by and nobody paid it.
    rebill.links.get("test_pl_1").status = "expired";
    await db.prepare(`UPDATE account_subscriptions SET created_at = ?1`).bind(fromNow(-1.1)).run();
    const third = await call("POST", "");
    assert.equal(third.status, 201);
    assert.notDeepEqual(third.json, first.json);
    assert.deepEqual((await rows()).map((row) => [row.checkout_ref, row.status]), [["test_pl_1", "cancelled"], ["test_pl_2", "pending"]]);
  });

  it("leaves nothing behind when Rebill does not answer", async () => {
    const { call, rebill, rows } = await worker();
    rebill.down = true;
    const started = await call("POST", "");
    assert.equal(started.status, 503);
    assert.equal(started.json.reason, "provider-unavailable");
    assert.deepEqual(await rows(), []);
  });

  it("refuses what a test worker gets from the real organization", async () => {
    const { call, rebill, rows } = await worker();
    rebill.prefix = "";
    assert.equal((await call("POST", "")).status, 503);
    assert.deepEqual(await rows(), []);
  });

  it("lets a person start a few times in ten minutes and no more", async () => {
    const { call, rebill, db } = await worker();
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 7; attempt += 1) {
      // Every link so far had its day and was not paid.
      rebill.links.forEach((link) => (link.status = "expired"));
      await db.prepare(`UPDATE account_subscriptions SET created_at = ?1`).bind(fromNow(-1.1)).run();
      statuses.push((await call("POST", "")).status);
    }
    assert.deepEqual(statuses, [201, 201, 201, 201, 201, 429, 429]);
    assert.equal((await call("POST", "", { who: "beto" })).status, 201);
  });

  it("makes one link for a person who asks twice in the same moment", async () => {
    const { call, rebill, rows } = await worker();
    // The second request comes while Rebill is making the link of the first.
    let second: Awaited<ReturnType<typeof call>> | undefined;
    rebill.linking = async () => void (second = await call("POST", ""));
    const first = await call("POST", "");
    assert.equal(first.status, 201);
    assert.equal(second!.status, 409);
    assert.equal(second!.json.reason, "checkout-starting");
    assert.equal(second!.json.checkoutUrl, undefined);
    assert.equal(rebill.calls("POST", "/payment-links").length, 1);
    assert.deepEqual((await rows()).map((row) => [row.checkout_ref, row.status]), [["test_pl_1", "pending"]]);
    // Asked again a moment later, the person gets the link there is.
    const third = await call("POST", "");
    assert.deepEqual([third.status, third.json], [200, first.json]);
  });

  it("lets the table refuse the second checkout of two requests that both found none", async () => {
    const { call, rebill, db, rows } = await worker();
    const open = (id: string, test: number, at = new Date().toISOString()) =>
      db.prepare(`INSERT INTO account_subscriptions (id, user_id, provider, status, test, created_at, updated_at) VALUES (?1, 'ana', 'rebill', 'pending', ?2, ?3, ?3)`).bind(id, test, at).run();
    // Another request of the same person writes its row after this one looked and before it wrote its own.
    const batch = db.batch.bind(db);
    mock.method(
      db,
      "batch",
      async (statements: D1PreparedStatement[]) => {
        await open("other", 1);
        return batch(statements);
      },
      { times: 1 },
    );
    const answer = await call("POST", "");
    assert.equal(answer.status, 409);
    assert.equal(answer.json.reason, "checkout-starting");
    assert.equal(rebill.calls("POST", "/payment-links").length, 0);
    assert.deepEqual((await rows()).map((row) => row.id), ["other"]);

    // One checkout that waits to be paid per person, whatever writes the row. The ones of a test mode are counted
    // apart, and a row that has its subscription, or that was given up, is not one that waits.
    await assert.rejects(open("third", 1), /UNIQUE/);
    await open("real", 0);
    await db.prepare(`UPDATE account_subscriptions SET status = 'cancelled' WHERE id = 'other'`).run();
    await open("fourth", 1);
    await db.prepare(`UPDATE account_subscriptions SET provider_subscription_id = 'test_sub_77' WHERE id = 'fourth'`).run();
    await open("fifth", 1);
    assert.deepEqual((await rows()).map((row) => row.id).sort(), ["fifth", "fourth", "other", "real"]);
  });

  it("takes away a checkout that never got its link, a minute after it was started, and makes another", async () => {
    const { call, db, rows } = await worker();
    // The request that made it ended before Rebill gave a link: nobody has an address to pay.
    await db
      .prepare(`INSERT INTO account_subscriptions (id, user_id, provider, status, test, created_at, updated_at) VALUES ('stuck', 'ana', 'rebill', 'pending', 1, ?1, ?1)`)
      .bind(new Date(Date.now() - 2 * 60_000).toISOString())
      .run();
    const started = await call("POST", "");
    assert.equal(started.status, 201, JSON.stringify(started.json));
    assert.deepEqual((await rows()).map((row) => [row.id === "stuck", row.checkout_ref, row.status]), [[false, "test_pl_1", "pending"]]);
  });

  it("sends nobody to pay a link whose row is gone", async () => {
    const { call, rebill, db, rows } = await worker();
    rebill.linking = async () => void (await db.prepare(`DELETE FROM account_subscriptions`).run());
    const answer = await call("POST", "");
    assert.equal(answer.status, 409);
    assert.equal(answer.json.reason, "checkout-starting");
    assert.equal(answer.json.checkoutUrl, undefined);
    assert.deepEqual(await rows(), []);
  });

  it("gives access when Rebill says, signed, that the link was paid, and Rebill itself confirms it", async () => {
    const { call, rebill, rows, events, subscribed } = await worker();
    const next = "2027-01-30T12:00:00Z";
    const paid = await subscribed("ana", next);
    const [row] = await rows();
    assert.equal(row.status, "active");
    assert.equal(row.provider_subscription_id, paid.subscriptionId);
    // The date as this worker writes every date, whatever way Rebill wrote it.
    assert.equal(row.paid_until, "2027-01-30T12:00:00.000Z");
    assert.equal(row.amount_cents, 1650000);
    assert.equal(row.currency, "ARS");
    assert.deepEqual(await events(), [{ event_id: "we_log_1", event: "payment.created", object_id: paid.paymentId, subscription_id: row.id, outcome: "granted" }]);
    // What it believed is what it read back, with the key.
    assert.deepEqual(rebill.calls("GET").map((item) => [item.path, item.key]), [[`/payments/${paid.paymentId}`, KEY], [`/subscriptions/${paid.subscriptionId}`, KEY]]);

    const seen = await call("GET", "");
    assert.deepEqual(seen.json, {
      subscription: { provider: "rebill", status: "active", paidUntil: "2027-01-30T12:00:00.000Z", amountCents: 1650000, currency: "ARS", cancelledAt: null, test: true },
      access: true,
      pending: false,
      available: ["rebill"],
      refreshing: false,
    });
    const again = await call("POST", "");
    assert.equal(again.status, 409);
    assert.equal(again.json.reason, "already-subscribed");
  });

  it("believes no notice that is not signed with the secret, and reads nothing of it", async () => {
    const { call, notify, rebill, rows, events } = await worker();
    await call("POST", "");
    const paid = rebill.pay("test_pl_1");
    const before = rebill.seen.length;
    for (const forged of [{ signature: null }, { signature: "" }, { signature: "00" }, { signature: "zz".repeat(32) }, { secret: `whsec_${"cd".repeat(32)}` }]) {
      const answer = await notify("payment.created", paid.data, forged);
      assert.equal(answer.status, 401, JSON.stringify(forged));
    }
    assert.equal(rebill.seen.length, before);
    assert.equal((await rows())[0].status, "pending");
    assert.deepEqual(await events(), []);
  });

  it("does not take the notice's word for a payment: what Rebill answers is what counts", async () => {
    for (const status of ["pending", "rejected", "cancelled"]) {
      const { call, notify, rebill, rows } = await worker();
      await call("POST", "");
      // The body says approved. Rebill says otherwise, and its subscription has not started.
      const paid = rebill.pay("test_pl_1", { status, subscription: "processing" });
      assert.equal((await notify("payment.created", paid.data)).status, 200, status);
      const [row] = await rows();
      assert.equal(row.status, "pending", status);
      assert.equal(row.paid_until, null, status);
      // It is known whose it is all the same, for the notices that follow and bring only its id.
      assert.equal(row.provider_subscription_id, paid.subscriptionId, status);
      assert.equal((await call("GET", "")).json.access, false);

      rebill.payments.get(paid.paymentId).status = "approved";
      rebill.subscriptions.get(paid.subscriptionId).status = "active";
      assert.equal((await notify("payment.updated", { id: paid.paymentId, status: "approved", lastStatus: status })).status, 200, status);
      assert.equal((await rows())[0].status, "active", status);
      assert.equal((await call("GET", "")).json.access, true, status);
    }
  });

  it("gives nothing for a card that was refused, and lets the person try the same link again", async () => {
    // As Rebill's test mode did on 2026-12-30: the refused payment names a subscription that Rebill answers 404 for,
    // and the link stays active.
    const { call, notify, rebill, rows } = await worker();
    const started = await call("POST", "");
    const refused = rebill.pay("test_pl_1", { status: "rejected", subscription: null });
    const notice = await notify("payment.created", refused.data);
    assert.equal(notice.status, 200);
    assert.equal(notice.json.outcome, "ignored");
    assert.deepEqual((await rows()).map((row) => [row.status, row.provider_subscription_id, row.paid_until]), [["pending", null, null]]);
    assert.equal((await call("GET", "")).json.access, false);

    const again = await call("POST", "");
    assert.equal(again.status, 200);
    assert.deepEqual(again.json, started.json);

    const paid = rebill.pay("test_pl_1");
    assert.equal((await notify("payment.created", paid.data)).status, 200);
    const [row] = await rows();
    assert.equal(row.status, "active");
    assert.equal(row.provider_subscription_id, paid.subscriptionId);
    assert.equal((await call("GET", "")).json.access, true);
  });

  it("gives nothing when Rebill does not say until when it is paid", async () => {
    const { call, notify, rebill, rows } = await worker();
    await call("POST", "");
    const paid = rebill.pay("test_pl_1", { next: "soon" });
    assert.equal((await notify("payment.created", paid.data)).status, 200);
    assert.equal((await rows())[0].paid_until, null);
    assert.equal((await call("GET", "")).json.access, false);
  });

  it("acts once on a notice that comes twice", async () => {
    const { notify, rebill, subscribed, events } = await worker();
    const paid = await subscribed();
    const before = rebill.seen.length;
    const again = await notify("payment.created", paid.data, { logId: "we_log_1" });
    assert.equal(again.status, 200);
    assert.equal(again.json.outcome, "duplicate");
    assert.equal(rebill.seen.length, before);
    assert.equal((await events()).length, 1);
  });

  it("asks for the notice again when it could not act on it", async () => {
    const { call, notify, rebill, rows, events } = await worker();
    await call("POST", "");
    const paid = rebill.pay("test_pl_1");
    rebill.down = true;
    assert.equal((await notify("payment.created", paid.data, { logId: "we_log_x" })).status, 500);
    assert.deepEqual(await events(), []);
    assert.equal((await rows())[0].status, "pending");
    rebill.down = false;
    assert.equal((await notify("payment.created", paid.data, { logId: "we_log_x" })).status, 200);
    assert.equal((await rows())[0].status, "active");
  });

  it("moves the paid date with every renewal, and never because a notice says so", async () => {
    const { notify, rebill, rows, subscribed } = await worker();
    const paid = await subscribed("ana", fromNow(30));
    const renewed = fromNow(60);
    rebill.subscriptions.get(paid.subscriptionId).nextChargeDate = renewed;
    assert.equal((await notify("subscription.updated", { id: paid.subscriptionId, status: "active", metadata: { nextChargeDate: fromNow(900) } })).status, 200);
    assert.equal((await rows())[0].paid_until, renewed);
  });

  // As Rebill's test mode did on 2026-12-30: the payment of a renewal was there a quarter of a second before its
  // subscription said the charge and when it charges next. These two start a subscription that was charged long
  // enough ago for the renewal to be another charge.
  const renewing = async () => {
    const made = await worker();
    const paid = await made.subscribed("ana", fromNow(30));
    made.rebill.subscriptions.get(paid.subscriptionId).lastChargeDate = fromNow(-30);
    return { ...made, paid, first: (await made.rows())[0].paid_until as string };
  };

  it("waits a moment for Rebill to show a renewal in its subscription, and then believes the new date", async () => {
    const { notify, rebill, rows, paid } = await renewing();
    // The first look finds the subscription as it was. The second, a moment later, finds the charge.
    const renewal = rebill.renew(paid.subscriptionId, { shown: 1 });
    const notice = await notify("payment.created", renewal.data);
    assert.equal(notice.status, 200);
    assert.equal((await rows())[0].paid_until, renewal.next);
    assert.equal(rebill.calls("GET", `/subscriptions/${paid.subscriptionId}`).length, 3);
  });

  it("asks for the notice of a renewal again while its subscription does not show it, and keeps no record of it", async () => {
    const { notify, rebill, rows, events, paid, first } = await renewing();
    const renewal = rebill.renew(paid.subscriptionId);
    const early = await notify("payment.created", renewal.data, { logId: "we_log_renewal" });
    assert.equal(early.status, 503);
    assert.equal(early.json.reason, "not-yet");
    assert.equal((await rows())[0].paid_until, first);
    assert.equal((await events()).some((event) => event.event_id === "we_log_renewal"), false);

    // Rebill sends the same notice again, and by then the subscription shows the charge.
    renewal.show();
    const again = await notify("payment.created", renewal.data, { logId: "we_log_renewal" });
    assert.equal(again.status, 200);
    assert.equal((await rows())[0].paid_until, renewal.next);
    assert.equal((await events()).filter((event) => event.event_id === "we_log_renewal").length, 1);
  });

  it("believes a renewal whose next charge already moved, whatever Rebill says of when it charged", async () => {
    const { notify, rebill, rows, paid } = await renewing();
    // The next charge is the new one, and the time of the last charge stays the old one.
    const renewal = rebill.renew(paid.subscriptionId);
    rebill.subscriptions.get(paid.subscriptionId).nextChargeDate = renewal.next;
    const notice = await notify("payment.created", renewal.data);
    assert.equal(notice.status, 200);
    assert.equal((await rows())[0].paid_until, renewal.next);
    assert.equal(rebill.calls("GET", `/subscriptions/${paid.subscriptionId}`).length, 2);
  });

  it("does not wait for a payment that its subscription already shows, or for one that was not approved", async () => {
    const { notify, rebill, rows, paid, first } = await renewing();
    // A notice about the first payment comes late: it is older than the last charge.
    rebill.payments.get(paid.paymentId).createdAt = fromNow(-30);
    assert.equal((await notify("payment.updated", { id: paid.paymentId, status: "approved" })).status, 200);
    // A renewal the card refused never shows as a charge.
    const refused = rebill.renew(paid.subscriptionId);
    rebill.payments.get(refused.paymentId).status = "rejected";
    assert.equal((await notify("payment.created", refused.data)).status, 200);
    assert.equal((await rows())[0].paid_until, first);
  });

  it("keeps what was paid when a charge fails, and when the person or Rebill cancels", async () => {
    const { notify, rebill, rows, subscribed, call } = await worker();
    const next = fromNow(12);
    const paid = await subscribed("ana", next);
    const subscription = rebill.subscriptions.get(paid.subscriptionId);

    subscription.status = "retrying";
    subscription.nextChargeDate = fromNow(1);
    await notify("subscription.updated", { id: paid.subscriptionId, status: "retrying" });
    assert.deepEqual([(await rows())[0].status, (await rows())[0].paid_until], ["past_due", next]);

    subscription.status = "paused";
    await notify("subscription.updated", { id: paid.subscriptionId, status: "paused" });
    assert.deepEqual([(await rows())[0].status, (await rows())[0].paid_until], ["paused", next]);

    subscription.status = "cancelled";
    delete subscription.nextChargeDate;
    await notify("subscription.updated", { id: paid.subscriptionId, status: "cancelled" });
    const [row] = await rows();
    assert.deepEqual([row.status, row.paid_until], ["cancelled", next]);
    assert.ok(row.cancelled_at);
    assert.equal((await call("GET", "")).json.access, true);
    // Somebody whose subscription ended may start another.
    assert.equal((await call("POST", "")).status, 201);
  });

  it("ends the access at once when a payment is refunded or charged back, and stops the charges", async () => {
    for (const status of ["refunded", "chargeback"]) {
      const { notify, rebill, rows, subscribed, call } = await worker();
      const paid = await subscribed();
      rebill.payments.get(paid.paymentId).status = status;
      const answer = await notify("payment.updated", { id: paid.paymentId, status, lastStatus: "approved" });
      assert.equal(answer.status, 200, status);
      const [row] = await rows();
      assert.equal(row.status, "cancelled", status);
      assert.ok(Date.parse(row.paid_until) <= Date.now(), status);
      assert.equal(rebill.subscriptions.get(paid.subscriptionId).status, "cancelled", status);
      assert.equal((await call("GET", "")).json.access, false, status);
      // A later notice of the subscription does not bring the access back.
      await notify("subscription.updated", { id: paid.subscriptionId, status: "cancelled" });
      assert.ok(Date.parse((await rows())[0].paid_until) <= Date.now(), status);
    }
  });

  it("leaves a subscription alone when part of a payment is refunded", async () => {
    const { notify, rebill, rows, subscribed } = await worker();
    const paid = await subscribed();
    const before = (await rows())[0];
    rebill.payments.get(paid.paymentId).status = "partially_refunded";
    assert.equal((await notify("payment.updated", { id: paid.paymentId, status: "partially_refunded" })).status, 200);
    assert.deepEqual((await rows())[0], before);
  });

  it("answers and does nothing about what is not its own", async () => {
    const { call, notify, rebill, rows, events } = await worker();
    await call("POST", "");
    const other = rebill.pay("test_pl_1", { plan: "test_pln_another_product" });
    const stranger = rebill.pay("test_pl_999");
    const notices: Array<[string, unknown]> = [
      // Another plan of the same organization, even through our link.
      ["payment.created", other.data],
      // Our plan, and a link nobody here made.
      ["payment.created", stranger.data],
      ["payment.created", { payment: { id: "test_pay_one_time" }, paymentLinkId: "test_pl_1", planId: PLAN }],
      ["subscription.created", { subscription: { id: stranger.subscriptionId, planId: PLAN } }],
      ["subscription.updated", { id: "test_sub_unknown", status: "cancelled" }],
      ["payment.updated", { id: "test_pay_unknown", status: "refunded" }],
      ["subscription.renewal_soon", { id: "test_sub_unknown" }],
      ["payout.updated", { id: "po_1" }],
      ["payment.created", {}],
      ["payment.created", null],
    ];
    for (const [event, data] of notices) {
      const answer = await notify(event, data);
      assert.equal(answer.status, 200, `${event} ${JSON.stringify(data)}`);
      assert.equal(answer.json.outcome, "ignored", `${event} ${JSON.stringify(data)}`);
    }
    const [row] = await rows();
    assert.deepEqual([row.status, row.provider_subscription_id, row.paid_until], ["pending", null, null]);
    assert.equal((await events()).length, notices.length);
    assert.equal(rebill.calls("PATCH").length, 0);
  });

  it("refuses a notice that is not one, or that is far larger than one", async () => {
    const { app, db } = await worker();
    const send = (text: string) =>
      app.request(`${SITE}${HOOK}`, {
        method: "POST",
        headers: { "content-type": "application/json", "content-length": String(Buffer.byteLength(text)), "x-rebill-signature": createHmac("sha256", SECRET).update(text).digest("hex") },
        body: text,
      });
    for (const text of ["{", "[]", JSON.stringify({ data: {} }), JSON.stringify({ data: {}, webhook: { event: "payment.created" } }), JSON.stringify({ data: {}, webhook: { event: 4, logId: "x" } })]) {
      assert.equal((await send(text)).status, 400, text);
    }
    assert.equal((await send(JSON.stringify({ data: "x".repeat(300_000), webhook: { event: "payment.created", logId: "big" } }))).status, 413);
    assert.equal((await db.prepare(`SELECT COUNT(*) AS n FROM billing_events`).first<{ n: number }>())?.n, 0);
  });

  it("stops the second subscription of a person who paid two links, and keeps the first", async () => {
    const { call, notify, rebill, db, rows } = await worker();
    await call("POST", "");
    rebill.links.get("test_pl_1").status = "expired";
    await db.prepare(`UPDATE account_subscriptions SET created_at = ?1`).bind(fromNow(-1.1)).run();
    await call("POST", "");
    const [old, current] = await rows();
    const first = rebill.pay(current.checkout_ref);
    assert.equal((await notify("payment.created", first.data)).status, 200);
    // The link that had ended was paid after all.
    const second = rebill.pay(old.checkout_ref);
    const answer = await notify("payment.created", second.data);
    assert.equal(answer.status, 200);
    assert.equal(answer.json.outcome, "duplicate-subscription");
    assert.deepEqual((await rows()).map((row) => row.status), ["cancelled", "active"]);
    assert.equal(rebill.subscriptions.get(second.subscriptionId).status, "cancelled");
    assert.equal(rebill.subscriptions.get(first.subscriptionId).status, "active");
  });

  it("does not let a subscription made with a test card stand in the way of a real one", async () => {
    const { call, notify, rebill, db, rows } = await worker({ BILLING_MODE: "live", REBILL_PLAN_ID: "pln_real" });
    rebill.prefix = "";
    await db
      .prepare(
        `INSERT INTO account_subscriptions (id, user_id, provider, provider_subscription_id, status, paid_until, test, created_at, updated_at)
         VALUES ('sandbox', 'ana', 'rebill', 'test_sub_9', 'active', ?1, 1, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      )
      .bind(fromNow(10))
      .run();
    // A worker that charges for real does not see it, and it gives nothing there.
    assert.deepEqual((await call("GET", "")).json, { subscription: null, access: false, pending: false, available: ["rebill"], refreshing: false });
    assert.equal((await call("POST", "")).status, 201);
    const paid = rebill.pay((await rows()).at(-1)!.checkout_ref, { plan: "pln_real" });
    assert.equal((await notify("payment.created", paid.data)).json.outcome, "granted");
    assert.deepEqual((await rows()).map((row) => [row.test, row.status]), [[1, "active"], [0, "active"]]);
    assert.equal(rebill.calls("PATCH").length, 0);
    assert.equal((await call("GET", "")).json.access, true);
  });

  it("cancels at Rebill when the person asks, and leaves them what they paid", async () => {
    const { call, rebill, rows, subscribed } = await worker();
    const next = fromNow(20);
    const paid = await subscribed("ana", next);
    assert.equal((await call("POST", "/cancel", { who: "beto" })).status, 404);
    const cancelled = await call("POST", "/cancel");
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.json.subscription.status, "cancelled");
    assert.equal(cancelled.json.subscription.paidUntil, next);
    assert.equal(cancelled.json.access, true);
    assert.deepEqual(rebill.calls("PATCH").map((item) => [item.path, item.key]), [[`/subscriptions/${paid.subscriptionId}`, KEY]]);
    assert.ok((await rows())[0].cancelled_at);
    assert.equal((await call("POST", "/cancel")).status, 404);
  });

  it("does not say it cancelled when Rebill did not", async () => {
    const { call, rebill, rows, subscribed } = await worker();
    await subscribed();
    rebill.down = true;
    const answer = await call("POST", "/cancel");
    assert.equal(answer.status, 503);
    assert.equal(answer.json.reason, "provider-unavailable");
    assert.equal((await rows())[0].status, "active");
  });

  it("lets a person ask to cancel a few times in ten minutes and no more", async () => {
    const { call, rebill, rows, subscribed } = await worker();
    await subscribed();
    rebill.down = true;
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 10; attempt += 1) statuses.push((await call("POST", "/cancel")).status);
    assert.deepEqual(statuses, Array(10).fill(503));
    // From here on Rebill is not asked.
    const asked = rebill.seen.length;
    const refused = await call("POST", "/cancel");
    assert.equal(refused.status, 429);
    assert.equal(refused.json.reason, "rate-limit");
    assert.ok(Number(refused.headers.get("retry-after")) > 0);
    assert.equal(rebill.seen.length, asked);
    assert.equal((await rows())[0].status, "active");
    // Each person has a count of their own, and starting a checkout has another.
    assert.equal((await call("POST", "/cancel", { who: "beto" })).status, 404);
    assert.equal((await call("POST", "")).json.reason, "already-subscribed");
  });

  it("lets a person be deleted only after their cancellation went through at Rebill", async () => {
    const { call, db, rebill, rows, events, subscribed } = await worker();
    const remove = (who: string) => db.prepare(`DELETE FROM "user" WHERE id = ?1`).bind(who).run();
    const there = async (who: string) => (await db.prepare(`SELECT COUNT(*) AS people FROM "user" WHERE id = ?1`).bind(who).first<{ people: number }>())?.people;
    const kept = /cancel it at the provider first/;

    // Ana pays. The table takes her rows with her, and Rebill would go on charging a person nothing here knows.
    const paid = await subscribed();
    await assert.rejects(remove("ana"), kept);
    // Rebill did not answer: nothing was cancelled, and she stays.
    rebill.down = true;
    assert.equal((await call("POST", "/cancel")).status, 503);
    await assert.rejects(remove("ana"), kept);
    assert.equal(await there("ana"), 1);
    rebill.down = false;
    assert.equal((await call("POST", "/cancel")).status, 200);
    assert.deepEqual(rebill.calls("PATCH").map((item) => item.path), [`/subscriptions/${paid.subscriptionId}`]);
    await remove("ana");
    assert.equal(await there("ana"), 0);
    assert.deepEqual(await rows(), []);
    // What was written of Rebill's notices about her subscription went with it.
    assert.deepEqual(await events(), []);

    // Beto started a checkout and did not pay: the link can still be paid.
    assert.equal((await call("POST", "", { who: "beto" })).status, 201);
    await assert.rejects(remove("beto"), kept);
    assert.equal((await call("POST", "/cancel", { who: "beto" })).status, 200);
    await remove("beto");
    assert.equal(await there("beto"), 0);
  });

  it("stops at Rebill a payment that no notice told of before the person who made it can be deleted", async () => {
    const { call, db, rebill, lost } = await worker();
    const remove = () => db.prepare(`DELETE FROM "user" WHERE id = 'ana'`).run();
    const unseen = await lost();
    await assert.rejects(remove(), /cancel it at the provider first/);
    assert.equal((await call("POST", "/cancel")).status, 200);
    assert.deepEqual(rebill.calls("PATCH").map((item) => item.path), [`/subscriptions/${unseen.subscriptionId}`]);
    await remove();
    assert.equal((await db.prepare(`SELECT COUNT(*) AS people FROM "user" WHERE id = 'ana'`).first<{ people: number }>())?.people, 0);
  });

  it("lets a person cancel when the counter of the limit does not answer", async () => {
    const limit = counter();
    const { call, rows, subscribed } = await worker({ ECONOMY_DECIDE_BUDGET: limit.namespace });
    await subscribed();
    limit.broken = true;
    // Only the way out stays open: a checkout is not started on a count nobody can read.
    assert.equal((await call("POST", "", { who: "beto" })).status, 429);
    const cancelled = await call("POST", "/cancel");
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.json.subscription.status, "cancelled");
    assert.equal((await rows())[0].status, "cancelled");
  });

  it("stops at Rebill what a person pays when they leave, and says no while it cannot", async () => {
    const { call, db, rebill, rows, subscribed } = await worker();
    const leave = (who = "ana") => call("POST", "", { who, base: LEAVE });
    const remove = (who: string) => db.prepare(`DELETE FROM "user" WHERE id = ?1`).bind(who).run();

    const paid = await subscribed();
    // Rebill does not answer: nothing is cancelled, and the account cannot go.
    rebill.down = true;
    assert.equal((await leave()).status, 503);
    assert.equal((await rows())[0].status, "active");
    await assert.rejects(remove("ana"), /cancel it at the provider first/);

    rebill.down = false;
    const left = await leave();
    assert.equal(left.status, 200, JSON.stringify(left.json));
    assert.deepEqual(left.json, { left: true, subscriptions: 1, shares: 0 });
    assert.deepEqual(rebill.calls("PATCH").map((item) => item.path), [`/subscriptions/${paid.subscriptionId}`]);
    assert.equal((await rows())[0].status, "cancelled");
    await remove("ana");

    // Somebody who pays nothing leaves too, and Rebill is not asked about them. A second time changes nothing.
    const asked = rebill.seen.length;
    assert.deepEqual((await leave("beto")).json, { left: true, subscriptions: 0, shares: 0 });
    assert.equal((await leave("beto")).status, 200);
    assert.equal(rebill.seen.length, asked);

    // Only a page of this site asks, for the person who is signed in.
    assert.equal((await call("POST", "", { who: null, base: LEAVE })).status, 401);
    assert.equal((await call("POST", "", { who: "beto", base: LEAVE, origin: "https://example.com" })).status, 403);
  });

  it("does not say a person can leave while a row that this worker cannot cancel is open", async () => {
    const open = (db: D1Database, test: number) =>
      db
        .prepare(
          `INSERT INTO account_subscriptions (id, user_id, provider, provider_subscription_id, status, test, created_at, updated_at)
           VALUES ('row_other', 'ana', 'rebill', 'sub_other', 'active', ?1, '2026-12-01', '2026-12-01')`,
        )
        .bind(test)
        .run();

    // The worker charges in test mode, and the row is of real money: Rebill's test key does not reach it.
    const charging = await worker();
    await open(charging.db, 0);
    const kept = await charging.call("POST", "", { base: LEAVE });
    assert.deepEqual([kept.status, kept.json.reason], [409, "subscription-open"]);
    assert.equal(charging.rebill.seen.length, 0);
    assert.equal((await charging.rows())[0].status, "active");

    // The worker does not charge at all, as production today: it has no key to cancel anything with.
    const off = await worker({ BILLING_MODE: undefined });
    await open(off.db, 1);
    const still = await off.call("POST", "", { base: LEAVE });
    assert.deepEqual([still.status, still.json.reason], [409, "subscription-open"]);
    assert.equal((await off.call("POST", "", { who: "beto", base: LEAVE })).status, 200);

    // With a row it can cancel beside one it cannot, it cancels neither: the account would stay, with nothing paid.
    const both = await worker();
    await both.subscribed();
    await open(both.db, 0);
    const asked = both.rebill.seen.length;
    const neither = await both.call("POST", "", { base: LEAVE });
    assert.deepEqual([neither.status, neither.json.reason], [409, "subscription-open"]);
    assert.equal(both.rebill.seen.length, asked);
    assert.deepEqual((await both.rows()).map((row: { status: string }) => row.status), ["active", "active"]);
  });

  it("answers the worker of the accounts the way that worker asks", async () => {
    // The two workers, each with its own code: what one sends is what the other takes.
    const { app, env, db, rows, subscribed } = await worker();
    const bound = { ECONOMY: { fetch: (request: Request) => Promise.resolve(app.fetch(request, env)) }, PUBLIC_SITE_URL: SITE };
    await subscribed();

    // The cookie is Ana's and the page says Beto: nothing is done for either.
    assert.equal(await leaveEconomy(bound, "session=ana", "beto"), "unavailable");
    assert.equal((await rows())[0].status, "active");
    assert.equal(await leaveEconomy(bound, "session=ana", "ana"), "left");
    assert.equal((await rows())[0].status, "cancelled");

    await db
      .prepare(`INSERT INTO account_subscriptions (id, user_id, provider, provider_subscription_id, status, test, created_at, updated_at) VALUES ('row_live', 'beto', 'rebill', 'sub_live', 'active', 0, '2026-12-01', '2026-12-01')`)
      .run();
    assert.equal(await leaveEconomy(bound, "session=beto", "beto"), "subscription_open");
    assert.equal(await leaveEconomy({ PUBLIC_SITE_URL: SITE }, "session=beto", "beto"), "unavailable");
  });

  it("counts the cancellations in the worker's own memory while the counter does not answer", async () => {
    const limit = counter();
    const { call, rebill, rows, subscribed } = await worker({ ECONOMY_DECIDE_BUDGET: limit.namespace });
    await subscribed();
    limit.broken = true;
    rebill.down = true;
    const before = rebill.seen.length;
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 10; attempt += 1) statuses.push((await call("POST", "/cancel")).status);
    // Each of them got as far as Rebill.
    assert.deepEqual(statuses, Array(10).fill(503));
    const asked = rebill.seen.length;
    assert.ok(asked > before);
    const refused = await call("POST", "/cancel");
    assert.deepEqual([refused.status, refused.json.reason], [429, "rate-limit"]);
    assert.equal(rebill.seen.length, asked);
    assert.equal((await rows())[0].status, "active");
  });

  it("closes at Rebill a link that was never paid when the person cancels, so that nobody pays it afterwards", async () => {
    const { call, rebill, rows } = await worker();
    await call("POST", "");
    assert.equal((await call("POST", "/cancel")).status, 200);
    assert.equal((await rows())[0].status, "cancelled");
    // The link, and nothing else: there is no subscription to stop.
    assert.deepEqual(rebill.calls("PATCH").map((item) => [item.path, item.body, item.key]), [["/payment-links/test_pl_1", { archive: true }, KEY]]);
    assert.equal(rebill.links.get("test_pl_1").archived, true);
    assert.throws(() => rebill.pay("test_pl_1"), /takes no payment/);
    assert.equal((await call("GET", "")).json.pending, false);

    // The person changes their mind: another link, and the closed one stays closed.
    const again = await call("POST", "");
    assert.equal(again.status, 201);
    assert.deepEqual((await rows()).map((row) => [row.checkout_ref, row.status]), [["test_pl_1", "cancelled"], ["test_pl_2", "pending"]]);
  });

  it("finds the payment that came in the moment its link was being closed, and stops it", async () => {
    const next = fromNow(30);
    const { call, rebill, rows } = await worker();
    await call("POST", "");
    // Rebill said the link was still to be paid, and it was paid before it was closed. No notice of it comes.
    let paid: ReturnType<typeof rebill.pay> | undefined;
    rebill.closing = () => void (paid = rebill.pay("test_pl_1", { next }));
    const answer = await call("POST", "/cancel");
    assert.equal(answer.status, 200);
    assert.deepEqual(rebill.calls("PATCH").map((item) => item.path), ["/payment-links/test_pl_1", `/subscriptions/${paid!.subscriptionId}`]);
    assert.equal(rebill.subscriptions.get(paid!.subscriptionId).status, "cancelled");
    assert.deepEqual((await rows()).map((row) => [row.provider_subscription_id, row.status, row.paid_until]), [[paid!.subscriptionId, "cancelled", next]]);
    assert.deepEqual([answer.json.access, answer.json.subscription.paidUntil], [true, next]);
  });

  it("does not say it cancelled a link that Rebill did not close", async () => {
    for (const broken of ["closeIgnored", "down"] as const) {
      const { call, rebill, rows } = await worker();
      await call("POST", "");
      rebill[broken] = true;
      const answer = await call("POST", "/cancel");
      assert.equal(answer.status, 503, broken);
      assert.equal(answer.json.reason, "provider-unavailable");
      assert.deepEqual((await rows()).map((row) => [row.checkout_ref, row.status]), [["test_pl_1", "pending"]]);
    }
  });

  it("leaves nobody waiting for a payment when it closed the link and could not look for one", async () => {
    // Asking again to cancel, and asking for a link again: the two ways out of a cancellation that stopped halfway.
    for (const retry of ["/cancel", ""] as const) {
      const { call, rebill, rows } = await worker();
      await call("POST", "");
      rebill.closing = () => void (rebill.searchRefused = true);
      assert.equal((await call("POST", "/cancel")).status, 503);
      assert.equal(rebill.links.get("test_pl_1").archived, true);
      assert.deepEqual((await rows()).map((row) => [row.checkout_ref, row.status]), [["test_pl_1", "pending"]]);

      // Rebill answers again. The link is closed by this worker, not paid: nothing says "being confirmed".
      rebill.searchRefused = false;
      const again = await call("POST", retry);
      assert.equal(again.status, retry === "" ? 201 : 200, JSON.stringify(again.json));
      assert.equal((await rows())[0].status, "cancelled");
      assert.equal(rebill.calls("POST", "/payment-links").length, retry === "" ? 2 : 1);
      // It looked for a payment before letting go of the row.
      assert.equal(rebill.calls("POST", "/subscriptions/search").length, 2);
    }
  });

  it("looks for the payment of a link Rebill no longer has, as for one that ended", async () => {
    const next = fromNow(30);
    const { call, settled, rebill, rows, lost, minutesLater } = await worker();
    const paid = await lost("ana", next);
    rebill.links.get(paid.linkId).archived = true;
    await minutesLater();
    assert.equal((await call("GET", "")).json.access, false);
    await settled();
    assert.equal((await call("GET", "")).json.access, true);
    assert.deepEqual((await rows()).map((row) => [row.provider_subscription_id, row.status, row.paid_until]), [[paid.subscriptionId, "active", next]]);
  });

  it("answers with what the table says without waiting for Rebill, and says that Rebill is being asked", async () => {
    const next = fromNow(30);
    const { call, settled, rebill, rows, lost, minutesLater } = await worker();
    const paid = await lost("ana", next);
    await minutesLater();
    // Rebill takes its time.
    let answer = () => {};
    rebill.held = new Promise<void>((resolve) => (answer = resolve));
    let timer: ReturnType<typeof setTimeout> | undefined;
    const seen = await Promise.race([call("GET", ""), new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), 500)))]);
    clearTimeout(timer);
    assert.ok(seen, "the answer waited for Rebill");
    assert.equal(seen.status, 200);
    assert.deepEqual(seen.json, { subscription: null, access: false, pending: true, available: ["rebill"], refreshing: true });
    assert.equal(rebill.calls("GET", "/payment-links").length, 1);
    assert.deepEqual((await rows()).map((row) => [row.provider_subscription_id, row.status]), [[null, "pending"]]);

    // Rebill answers after the person was answered, and the next look shows what it said.
    rebill.held = null;
    answer();
    await settled();
    const then = await call("GET", "");
    assert.deepEqual([then.json.access, then.json.pending, then.json.refreshing, then.json.subscription.paidUntil], [true, false, false, next]);
    assert.deepEqual((await rows()).map((row) => [row.provider_subscription_id, row.status]), [[paid.subscriptionId, "active"]]);
  });

  it("asks Rebill before it answers where nothing can go on after the answer", async () => {
    const next = fromNow(30);
    const { call, lost, minutesLater } = await worker();
    await lost("ana", next);
    await minutesLater();
    const seen = await call("GET", "", { noAfter: true });
    assert.deepEqual([seen.json.access, seen.json.pending, seen.json.refreshing, seen.json.subscription.paidUntil], [true, false, false, next]);
  });

  it("asks Rebill itself, now and then, about a subscription whose paid date passed without a notice", async () => {
    const { call, settled, rebill, db, rows, subscribed } = await worker();
    const paid = await subscribed();
    const renewed = fromNow(29);
    rebill.subscriptions.get(paid.subscriptionId).nextChargeDate = renewed;
    // The renewal was charged and its notice never came. Two days ago: the day after the paid date is the
    // renewal's, and the person still has access in it.
    const lapsed = fromNow(-2);
    await db.prepare(`UPDATE account_subscriptions SET paid_until = ?1, updated_at = ?1`).bind(lapsed).run();
    const before = rebill.seen.length;
    // This look says what the table has, and that Rebill is being asked. The next one says what Rebill said.
    const stale = await call("GET", "");
    assert.deepEqual([stale.json.access, stale.json.subscription.paidUntil, stale.json.refreshing], [false, lapsed, true]);
    await settled();
    const seen = await call("GET", "");
    assert.deepEqual([seen.json.access, seen.json.subscription.paidUntil, seen.json.refreshing], [true, renewed, false]);
    assert.equal(rebill.seen.length, before + 1);

    // Not on every look: a subscription Rebill has not renewed is asked about once in a while.
    await db.prepare(`UPDATE account_subscriptions SET paid_until = ?1`).bind(lapsed).run();
    rebill.subscriptions.get(paid.subscriptionId).nextChargeDate = lapsed;
    for (let look = 0; look < 3; look += 1) {
      const again = await call("GET", "");
      assert.deepEqual([again.json.access, again.json.refreshing], [false, false]);
      await settled();
    }
    assert.equal(rebill.seen.length, before + 1);
    assert.equal((await rows())[0].status, "active");
  });

  it("finds at Rebill a payment that no notice ever told of, as its owner looks at their account", async () => {
    const next = fromNow(30);
    const { call, settled, notify, rebill, rows, events, lost, minutesLater } = await worker();
    const paid = await lost("ana", next);
    const before = rebill.seen.length;

    // Not in the first minute: the notice is on its way, and it is what says so nearly always.
    const early = await call("GET", "");
    assert.deepEqual([early.json.access, early.json.pending, early.json.refreshing], [false, true, false]);
    await settled();
    assert.equal(rebill.seen.length, before);

    await minutesLater();
    const stale = await call("GET", "");
    assert.deepEqual([stale.json.access, stale.json.pending, stale.json.refreshing], [false, true, true]);
    await settled();
    const seen = await call("GET", "");
    assert.equal(seen.json.access, true);
    assert.equal(seen.json.pending, false);
    assert.deepEqual([seen.json.subscription.status, seen.json.subscription.paidUntil, seen.json.subscription.amountCents], ["active", next, 1650000]);
    assert.deepEqual((await rows()).map((row) => [row.provider_subscription_id, row.status, row.paid_until]), [[paid.subscriptionId, "active", next]]);

    // Whether the link was paid, which subscription carries the reference of the row, and what that one says.
    const asked = rebill.seen.slice(before);
    assert.deepEqual(asked.map((item) => [item.method, item.path, item.key]), [["GET", `/payment-links/${paid.linkId}`, KEY], ["POST", "/subscriptions/search", KEY], ["GET", `/subscriptions/${paid.subscriptionId}`, KEY]]);
    const { filters, pagination } = asked[1]!.body;
    assert.deepEqual(pagination, { limit: 100, offset: 0, sort: "created_at", order: "ASC" });
    assert.deepEqual(Object.keys(filters), ["planId", "createdAt"]);
    assert.equal(filters.planId, PLAN);
    // From when the person started until the link could no longer be paid.
    const span = Date.parse(filters.createdAt.endDate) - Date.parse(filters.createdAt.startDate);
    assert.ok(span > DAY_MS && span < DAY_MS + 15 * 60_000, String(span));
    // A few minutes before the row was made, for the two clocks.
    const before5 = Date.now() - Date.parse(filters.createdAt.startDate);
    assert.ok(before5 > 4 * 60_000 && before5 < 6 * 60_000, String(before5));

    // The notices that come late after all find their row, and are not a second payment of the link.
    const created = await notify("subscription.created", { id: paid.subscriptionId });
    assert.deepEqual([created.status, created.json.outcome], [200, "synced"]);
    const late = await notify("payment.created", paid.data);
    assert.deepEqual([late.status, late.json.outcome], [200, "synced"]);
    assert.equal(rebill.calls("PATCH").length, 0);
    assert.deepEqual((await events()).map((event) => [event.event, event.outcome]), [["subscription.created", "synced"], ["payment.created", "synced"]]);
    assert.equal((await rows())[0].status, "active");
  });

  it("asks only whether the link is still to be paid, and once a minute at most, while nobody paid it", async () => {
    const { call, settled, rebill, rows, minutesLater } = await worker();
    await call("POST", "");
    // A card that was refused leaves the link as it was.
    rebill.pay("test_pl_1", { status: "rejected", subscription: null });
    await minutesLater();
    const before = rebill.seen.length;
    const asked: boolean[] = [];
    for (let look = 0; look < 3; look += 1) {
      const seen = await call("GET", "");
      assert.equal(seen.json.pending, true);
      asked.push(seen.json.refreshing);
      await settled();
    }
    assert.deepEqual(asked, [true, false, false]);
    assert.deepEqual(rebill.seen.slice(before).map((item) => [item.method, item.path]), [["GET", "/payment-links/test_pl_1"]]);
    assert.deepEqual((await rows()).map((row) => [row.provider_subscription_id, row.status]), [[null, "pending"]]);
  });

  it("stops asking about a link a week after it was started", async () => {
    const { rebill, call, settled, db, lost, minutesLater } = await worker();
    await lost();
    await db.prepare(`UPDATE account_subscriptions SET created_at = ?1`).bind(fromNow(-7.1)).run();
    await minutesLater();
    const before = rebill.seen.length;
    const seen = await call("GET", "");
    assert.deepEqual([seen.json.access, seen.json.refreshing], [false, false]);
    await settled();
    assert.equal(rebill.seen.length, before);
  });

  it("gives each of two people who paid in the same minute the subscription of their own link", async () => {
    const { call, settled, rows, lost, minutesLater } = await worker();
    const ana = await lost("ana", fromNow(30));
    const betoPaidUntil = fromNow(31);
    const beto = await lost("beto", betoPaidUntil);
    await minutesLater("ana");
    await call("GET", "", { who: "ana" });
    await settled();
    assert.equal((await call("GET", "", { who: "ana" })).json.access, true);
    assert.deepEqual((await rows("ana")).map((row) => row.provider_subscription_id), [ana.subscriptionId]);
    // Beto has not looked: his row waits.
    assert.deepEqual((await rows("beto")).map((row) => [row.provider_subscription_id, row.status]), [[null, "pending"]]);
    await minutesLater("beto");
    await call("GET", "", { who: "beto" });
    await settled();
    assert.equal((await call("GET", "", { who: "beto" })).json.subscription.paidUntil, betoPaidUntil);
    assert.deepEqual((await rows("beto")).map((row) => row.provider_subscription_id), [beto.subscriptionId]);
  });

  it("takes no subscription that does not carry the reference of the row", async () => {
    const { call, settled, rebill, rows, lost, minutesLater } = await worker();
    const paid = await lost();
    rebill.subscriptions.get(paid.subscriptionId).metadata.reference = "somebody-else";
    await minutesLater();
    await call("GET", "");
    await settled();
    assert.equal(rebill.calls("POST", "/subscriptions/search").length, 1);
    assert.equal((await call("GET", "")).json.access, false);
    assert.deepEqual((await rows()).map((row) => [row.provider_subscription_id, row.status]), [[null, "pending"]]);
  });

  it("reads on past the first hundred subscriptions of those days, and gives up after a thousand", async () => {
    const { call, settled, rebill, rows, lost, minutesLater } = await worker();
    // Others subscribed first, in the same days.
    const others = (count: number) => {
      for (let at = 0; at < count; at += 1) {
        const id = `test_sub_other_${rebill.subscriptions.size}`;
        rebill.subscriptions.set(id, { id, status: "active", nextChargeDate: fromNow(30), createdAt: new Date(Date.now() - 30_000).toISOString(), amount: 16500, currency: "ARS", plan: { id: PLAN }, metadata: { reference: `row-${at}` } });
      }
    };
    others(150);
    const paid = await lost();
    await minutesLater();
    await call("GET", "");
    await settled();
    assert.equal((await call("GET", "")).json.access, true);
    assert.deepEqual(rebill.calls("POST", "/subscriptions/search").map((item) => item.body.pagination.offset), [0, 100]);
    assert.deepEqual((await rows()).map((row) => row.provider_subscription_id), [paid.subscriptionId]);

    const crowded = await worker();
    for (let at = 0; at < 1001; at += 1) {
      const id = `test_sub_other_${at}`;
      crowded.rebill.subscriptions.set(id, { id, status: "active", nextChargeDate: fromNow(30), createdAt: new Date(Date.now() - 30_000).toISOString(), amount: 16500, currency: "ARS", plan: { id: PLAN }, metadata: { reference: `row-${at}` } });
    }
    await crowded.lost();
    await crowded.minutesLater();
    await crowded.call("GET", "");
    await crowded.settled();
    assert.equal((await crowded.call("GET", "")).json.access, false);
    assert.equal(crowded.rebill.calls("POST", "/subscriptions/search").length, 10);
    assert.deepEqual((await crowded.rows()).map((row) => [row.provider_subscription_id, row.status]), [[null, "pending"]]);
  });

  it("still says what a person has when Rebill does not answer, or refuses the search, and links nothing", async () => {
    for (const broken of ["down", "searchRefused"] as const) {
      const { call, settled, rebill, rows, lost, minutesLater } = await worker();
      await lost();
      await minutesLater();
      rebill[broken] = true;
      const before = rebill.seen.length;
      const first = await call("GET", "");
      assert.deepEqual([first.status, first.json.access, first.json.pending, first.json.refreshing], [200, false, true, true], broken);
      // What went on after the answer failed, and nobody is told: the next look says what the table has.
      await settled();
      const asked = rebill.seen.length;
      assert.ok(asked > before, broken);
      const seen = await call("GET", "");
      assert.equal(seen.status, 200);
      assert.deepEqual([seen.json.access, seen.json.pending, seen.json.refreshing], [false, true, false]);
      assert.equal(rebill.seen.length, asked);
      assert.deepEqual((await rows()).map((row) => [row.provider_subscription_id, row.status]), [[null, "pending"]]);
    }
  });

  it("stops at Rebill a subscription no notice told of when its owner cancels, and leaves them what they paid", async () => {
    const next = fromNow(30);
    const { call, rebill, rows, lost } = await worker();
    const paid = await lost("ana", next);
    const answer = await call("POST", "/cancel");
    assert.equal(answer.status, 200);
    assert.deepEqual(rebill.calls("PATCH").map((item) => item.path), [`/subscriptions/${paid.subscriptionId}`]);
    assert.equal(rebill.subscriptions.get(paid.subscriptionId).status, "cancelled");
    assert.deepEqual((await rows()).map((row) => [row.provider_subscription_id, row.status, row.paid_until]), [[paid.subscriptionId, "cancelled", next]]);
    assert.deepEqual([answer.json.access, answer.json.subscription.status, answer.json.subscription.paidUntil], [true, "cancelled", next]);
  });

  it("cancels nothing while a link that ended before its day shows no subscription yet", async () => {
    const { call, rebill, rows } = await worker();
    await call("POST", "");
    // Paid, by what the link says, and Rebill's search does not have the subscription yet.
    rebill.links.get("test_pl_1").status = "expired";
    const answer = await call("POST", "/cancel");
    assert.equal(answer.status, 409);
    assert.equal(answer.json.reason, "payment-confirming");
    assert.equal(rebill.calls("PATCH").length, 0);
    // The row waits, so the next look can still find what was paid.
    assert.deepEqual((await rows()).map((row) => [row.provider_subscription_id, row.status]), [[null, "pending"]]);
  });

  it("does not say it cancelled a link it cannot ask Rebill about", async () => {
    const { call, rebill, rows, lost } = await worker();
    await lost();
    rebill.searchRefused = true;
    const answer = await call("POST", "/cancel");
    assert.equal(answer.status, 503);
    assert.equal(rebill.calls("PATCH").length, 0);
    assert.deepEqual((await rows()).map((row) => [row.provider_subscription_id, row.status]), [[null, "pending"]]);
  });

  it("shows a person only what is theirs", async () => {
    const { call, subscribed } = await worker();
    await subscribed("ana");
    assert.deepEqual((await call("GET", "", { who: "beto" })).json, { subscription: null, access: false, pending: false, available: ["rebill"], refreshing: false });
    assert.equal((await call("GET", "", { who: null })).status, 401);
  });
});
