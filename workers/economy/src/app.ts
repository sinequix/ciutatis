import {
  DOCUMENTS,
  EconomyInputError,
  MAX_GUIDE_CHARS,
  RATE_LIMIT,
  PRIVATE_PANEL_KEY,
  definitionsFor,
  parseGroup,
  parseIsoDate,
  parseLimit,
  parseOptionalDate,
  parseSeriesIds,
  purchaseVersusStock,
  reservesBridge,
  tokensMatch,
  type EconomyStore,
} from "@ciutatis/economy";
import { Hono, type Context } from "hono";

import type { EconomyGuide } from "./agent.js";
import { billingWebhookRoutes } from "./billing-webhooks.js";
import { subscriptionRoutes, type SubscriptionEnv } from "./billing.js";
import { leaveRoutes } from "./leave.js";
import { meterModel, spendFromBudget, type BudgetNamespace } from "./budget.js";
import { DecisionUnavailable, PANEL_KEY, decide, shape, type DecisionModel } from "./decide.js";
import { admitSubscriber, gateOn, type EntitlementEnv } from "./entitlement.js";
import { guideResponse } from "./guide-http.js";
import { panelRoutes, type PanelsEnv } from "./panels.js";
import { parseQuota, refundQuota, spendFromQuota, type QuotaAnswer } from "./quota.js";
import { admitRateLimit, applyRateLimitHeaders, type RateLimitAnswer } from "./rate-limit.js";
import { networkOf, ownShareRoutes, profileRoutes, shareRoutes } from "./shares.js";
import { writeFormula } from "./written.js";

/** `ACCOUNTS`, `ECONOMY_PANEL_ORIGINS` and `SHARES`, for the panels people save and publish, are described in http.ts and shares.ts. */
export interface EconomyEnv extends PanelsEnv, EntitlementEnv, SubscriptionEnv {
  DB: D1Database;
  /** Every download and the snapshots built from them. Private: it has no public address. */
  RAW?: R2Bucket;
  /** Workers AI. Only the decision model is called, and only from `/decide`. */
  AI?: DecisionModel;
  ECONOMY_INGEST_ENABLED: string;
  ECONOMY_INGEST_TOKEN?: string;
  /** "true" lets `/decide` call the model. Anything else answers 404 and the chat reads the message on its own. */
  ECONOMY_DECIDE_ENABLED?: string;
  /** Requests of one address that may reach a model in ten minutes, on each of the three routes. Defaults to the guide's limit. */
  ECONOMY_DECIDE_LIMIT?: string;
  /**
   * "true" makes `/panel` serve the snapshot that also holds the series whose terms keep them private. Off in wrangler.toml:
   * it is for a worker on its owner's machine, never for a deploy.
   */
  ECONOMY_PRIVATE_SERIES?: string;
  /** How the series are asked about. See `DecideEnv`. */
  ECONOMY_DECIDE_PLAN?: string;
  /** The text model that writes a request as a formula (`FORMULA_MODELS` in written.ts). Anything not on that list leaves the default. */
  ECONOMY_FORMULA_MODEL?: string;
  ECONOMY_GUIDE?: DurableObjectNamespace<EconomyGuide>;
  /**
   * The account's daily count of model runs (budget.ts) and the per-address rate-limit windows (rate-limit.ts).
   * Without it, as in tests and a local worker, there is no daily cap and the rate limits stay in isolate memory.
   */
  ECONOMY_DECIDE_BUDGET?: BudgetNamespace;
  /**
   * Model runs a day for the whole worker, across `/decide`, `/decide/shape` and `/decide/formula`. One new message of a
   * single request makes about ten. Defaults to 500.
   */
  ECONOMY_DECIDE_DAILY_CAP?: string;
  /**
   * Model runs a UTC day and a UTC month for one person who pays (quota.ts), when the paid gate is on
   * (`ECONOMY_DECIDE_PAID`, in entitlement.ts). A missing or invalid value is 0: no run. They divide the worker's
   * daily cap among the people who pay and never add to it.
   */
  ECONOMY_DECIDE_USER_DAILY?: string;
  ECONOMY_DECIDE_USER_MONTHLY?: string;
}

/** Reports of one connection in ten minutes. */
const REPORT_LIMIT = 5;
/** The key of every request that says no address, or one that is not one. All of them share it. */
const MISSING_ADDRESS = "missing-ip";
/** The part of one address's limit that the requests with no address have among all of them. */
const MISSING_ADDRESS_SHARE = 1 / 3;
/** The model routes take one or two texts of MAX_GUIDE_CHARS. This leaves room for escapes and refuses the rest unread. */
const MAX_MESSAGE_BYTES = 16 * 1024;
const MAX_STORED_BYTES = 64 * 1024 * 1024;
/** `raw/` holds what was downloaded, as it came. `snapshots/` holds what was built from it. */
const STORE_KEY = /^(?:raw|snapshots)\/[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*){0,6}$/i;

function clientAddress(header: string | undefined): string {
  const value = header?.trim() ?? "";
  if (value.length === 0 || value.length > 64) return MISSING_ADDRESS;
  return value;
}

/** Counts one request against its address. The request is not counted when the address is already over its limit. */
async function admitAddress(env: EconomyEnv, bucket: string, key: string, limit: number): Promise<RateLimitAnswer> {
  const own = key === MISSING_ADDRESS ? Math.max(1, Math.floor(limit * MISSING_ADDRESS_SHARE)) : limit;
  return admitRateLimit(env.ECONOMY_DECIDE_BUDGET, bucket, key, own);
}

function decideLimit(env: EconomyEnv): number {
  const value = Number(env.ECONOMY_DECIDE_LIMIT);
  return Number.isInteger(value) && value > 0 && value <= 100_000 ? value : RATE_LIMIT;
}

function jsonError(error: unknown): Response {
  if (error instanceof EconomyInputError) {
    return Response.json({ error: error.message }, { status: 400 });
  }
  return Response.json({ error: "internal error" }, { status: 500 });
}

/**
 * One of the three routes that call a model. The order is the point: the body is read and checked, `answer` looks in
 * the cache, and only a run of the model asks the two limits (`meterModel`). A request that is not a message, or that
 * was answered in the last day, spends nothing and is not counted against its address.
 *
 * Before any of that, and after the 404 of a worker whose routes are off, comes the paid gate (entitlement.ts): who
 * is not signed in, or has not paid, gets no further. For who did, the window is the person's and not the address's,
 * and a run is taken from the person's quota and then from the worker's day.
 */
function modelRoute(env: EconomyEnv, hits: string, answer: (env: EconomyEnv, body: { message: string; whole?: unknown }) => Promise<unknown>) {
  return async (c: Context): Promise<Response> => {
    if (env.ECONOMY_DECIDE_ENABLED !== "true" || !env.AI) return c.json({ error: "not found" }, 404);
    if (Number(c.req.header("content-length") ?? "0") > MAX_MESSAGE_BYTES) return c.json({ error: "too large" }, 413);
    // With the gate, the one who asks is a person who paid, and the limits below are that person's, not an address's.
    let subscriber: string | null = null;
    if (gateOn(env)) {
      // The answer depends on who asks and on what they paid: nothing in between may keep it.
      c.header("cache-control", "no-store");
      const admission = await admitSubscriber(env, c.req.raw);
      if (!admission.ok) return c.json({ error: admission.error, reason: admission.reason }, admission.status);
      subscriber = admission.userId;
    }
    const key = subscriber ? `user:${subscriber}` : clientAddress(c.req.header("cf-connecting-ip"));
    let limited: RateLimitAnswer | null = null;
    let spentPeriod: QuotaAnswer["period"];
    const metered = meterModel(
      env.AI,
      async () => {
        limited = await admitAddress(env, hits, key, decideLimit(env));
        return limited.ok;
      },
      async (runs) => {
        if (!subscriber) return spendFromBudget(env.ECONOMY_DECIDE_BUDGET, env.ECONOMY_DECIDE_DAILY_CAP, runs);
        // The person's own runs first: somebody who has none left takes nothing from everybody's day.
        const caps = { daily: parseQuota(env.ECONOMY_DECIDE_USER_DAILY), monthly: parseQuota(env.ECONOMY_DECIDE_USER_MONTHLY) };
        const own = await spendFromQuota(env.ECONOMY_DECIDE_BUDGET, subscriber, caps, runs);
        if (!own.ok) {
          spentPeriod = own.period;
          return { ok: false, reason: "user-quota" as const };
        }
        const all = await spendFromBudget(env.ECONOMY_DECIDE_BUDGET, env.ECONOMY_DECIDE_DAILY_CAP, runs);
        // Runs that were not made are not the person's: without this, a day the worker has spent would spend theirs too.
        if (!all.ok) await refundQuota(env.ECONOMY_DECIDE_BUDGET, subscriber, runs);
        return all;
      },
    );
    // The page reads `reason` to say which limit it was. `error` keeps the text it always had.
    const refused = (): Response | null => {
      const reason = metered.refusal();
      if (!reason) return null;
      if (reason === "user-quota") return c.json({ error: "user limit", reason, ...(spentPeriod ? { period: spentPeriod } : {}) }, 429);
      const response = c.json({ error: reason === "daily-cap" ? "daily limit" : "rate limit", reason }, 429);
      return reason === "rate-limit" && limited ? applyRateLimitHeaders(response, limited) : response;
    };
    try {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: "invalid JSON" }, 400);
      }
      const message = body && typeof body === "object" ? (body as { message?: unknown }).message : undefined;
      if (typeof message !== "string") return c.json({ error: "message is required" }, 400);
      const result = await answer({ ...env, AI: metered.model }, { ...(body as object), message });
      // A formula request that ran out half way still has an answer, the words' reading. The limit is what to say.
      return refused() ?? c.json(result as object);
    } catch (error) {
      const refusal = refused();
      if (refusal) return refusal;
      if (error instanceof DecisionUnavailable) return c.json({ error: "decision model unavailable" }, 503);
      return jsonError(error);
    }
  };
}

export function createEconomyApp(store: EconomyStore, env: EconomyEnv): Hono {
  const app = new Hono();

  app.use("*", async (c, next) => {
    await next();
    c.header("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    c.header("x-content-type-options", "nosniff");
    c.header("referrer-policy", "no-referrer");
    c.header("x-frame-options", "DENY");
    c.header("cross-origin-resource-policy", "same-origin");
  });

  app.get("/api/economy/health", (c) => c.json({ ok: true, ingest: env.ECONOMY_INGEST_ENABLED === "true" }));

  app.get("/api/economy/series", async (c) => {
    try {
      const group = parseGroup(c.req.query("group"));
      return c.json({ series: await store.listSeries(group) });
    } catch (error) {
      return jsonError(error);
    }
  });

  app.get("/api/economy/definitions", (c) => {
    try {
      const group = parseGroup(c.req.query("group"));
      return c.json({ definitions: definitionsFor(group), documents: DOCUMENTS });
    } catch (error) {
      return jsonError(error);
    }
  });

  app.get("/api/economy/observations", async (c) => {
    try {
      const from = parseOptionalDate(c.req.query("from"), "from");
      const to = parseOptionalDate(c.req.query("to"), "to");
      if (from && to && from > to) throw new EconomyInputError("from must be on or before to");
      const page = await store.observations({
        seriesIds: parseSeriesIds(c.req.query("ids")),
        from,
        to,
        vintage: c.req.query("vintage") || "latest",
        limit: parseLimit(c.req.query("limit")),
      });
      return c.json(page);
    } catch (error) {
      return jsonError(error);
    }
  });

  app.get("/api/economy/bridge", async (c) => {
    try {
      const date = parseIsoDate(c.req.query("date") ?? "", "date");
      return c.json({ date, steps: await reservesBridge(store, date) });
    } catch (error) {
      return jsonError(error);
    }
  });

  app.get("/api/economy/flows", async (c) => {
    try {
      const from = parseIsoDate(c.req.query("from") ?? "", "from");
      const to = parseIsoDate(c.req.query("to") ?? "", "to");
      return c.json(await purchaseVersusStock(store, from, to));
    } catch (error) {
      return jsonError(error);
    }
  });

  app.post("/api/economy/guide", async (c) => {
    try {
      const limited = await admitAddress(env, "guide", clientAddress(c.req.header("cf-connecting-ip")), RATE_LIMIT);
      if (!limited.ok) return applyRateLimitHeaders(c.json({ error: "rate limit", reason: "rate-limit" }, 429), limited);
      // The client session header is ignored. guide() runs in this isolate.
      return await guideResponse(store, c.req.raw);
    } catch (error) {
      return jsonError(error);
    }
  });

  // What the decision model says about one chat message: probabilities for the options the guide defines.
  // The page reads them with its own guide, which builds and checks the actions. No text of the model comes back.
  app.post(
    "/api/economy/decide",
    modelRoute(env, "decide", async (metered, { message, whole }) => {
      // The message this request is a part of, when the page split a longer one. It is only context for the questions.
      if (whole !== undefined && typeof whole !== "string") throw new EconomyInputError("whole must be text");
      const { decision, cached } = await decide(metered, message, whole);
      return { decision, cached };
    }),
  );

  // The shape of one chat message: where its requests start and which account it asks for. A handful of questions,
  // so it has its own count per address: a message of several requests asks it once for the message and once for each.
  app.post(
    "/api/economy/decide/shape",
    modelRoute(env, "shape", async (metered, { message }) => {
      const answer = await shape(metered, message);
      return { shape: answer.shape, cached: answer.cached };
    }),
  );

  // A formula for one chat message, written by a text model, and the choice between it and the reading the page has.
  // The message is the only thing that comes in. Only the canonical text of a formula that was parsed and evaluated
  // goes out, with Clef 2's choice: no text of the model comes back. It has its own count per address, and a budget
  // of seven seconds inside the page's eight.
  app.post(
    "/api/economy/decide/formula",
    modelRoute(env, "formula", async (metered, { message }) => {
      if (message.trim().length === 0 || message.length > MAX_GUIDE_CHARS) throw new EconomyInputError("message is required");
      return writeFormula(metered, message);
    }),
  );

  // The panels a person saved in their account. Only their owner reaches them.
  app.route("/api/economy/me/panels", panelRoutes(env));
  // What they published, the name they publish under, and what anybody with a link reads.
  app.route("/api/economy/me/shares", ownShareRoutes(env));
  app.route("/api/economy/me/profile", profileRoutes(env));
  // The subscription that opens the model routes: what a person has, starting one and cancelling it. The second is
  // where the payment provider says what was paid, signed. Both answer 404 until the worker is told how to charge.
  app.route("/api/economy/me/subscription", subscriptionRoutes(env));
  app.route("/api/economy/billing", billingWebhookRoutes(env));
  // What the worker of the accounts asks before it deletes an account: stop what the person pays, delete the numbers of their links.
  app.route("/api/economy/me/leave", leaveRoutes(env));
  app.route("/api/economy/shares", shareRoutes(env, (address) => admitAddress(env, "report", networkOf(clientAddress(address)), REPORT_LIMIT)));

  // The snapshot the panel draws, read from the bucket.
  // A second file in the bucket also holds the series whose terms keep them private (BYMA's indices). It is served only
  // where the switch says so, which is a worker on its owner's machine: a deploy of wrangler.toml leaves it off.
  app.get("/api/economy/panel", async (c) => {
    const withPrivate = env.ECONOMY_PRIVATE_SERIES === "true";
    const whole = withPrivate ? await env.RAW?.get(PRIVATE_PANEL_KEY) : null;
    const object = whole ?? (await env.RAW?.get(PANEL_KEY));
    if (!object) return c.json({ error: "not found" }, 404);
    return new Response(object.body, {
      headers: { "content-type": "application/json; charset=utf-8", etag: object.httpEtag, "cache-control": whole ? "private, no-store" : "public, max-age=300" },
    });
  });

  // The backfill script writes each download here and reads it back to build the snapshot.
  // Closed like `/ingest`: without the token and the switch it answers as a path that does not exist.
  const mayStore = (presented: string | undefined): boolean => {
    const configured = env.ECONOMY_INGEST_TOKEN;
    return Boolean(configured) && tokensMatch(presented ?? "", configured ?? "") && env.ECONOMY_INGEST_ENABLED === "true" && env.RAW != null;
  };
  app.on(["GET", "PUT"], "/api/economy/store/:key{.+}", async (c) => {
    const key = c.req.param("key");
    if (!mayStore(c.req.header("x-economy-ingest")) || !env.RAW) return c.json({ error: "not found" }, 404);
    if (!STORE_KEY.test(key) || key.includes("..")) return c.json({ error: "invalid key" }, 400);
    if (c.req.method === "GET") {
      const object = await env.RAW.get(key);
      if (!object) return c.json({ error: "not found" }, 404);
      return new Response(object.body, {
        headers: {
          "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
          "x-economy-source-url": object.customMetadata?.url ?? "",
        },
      });
    }
    if (Number(c.req.header("content-length") ?? "0") > MAX_STORED_BYTES) return c.json({ error: "too large" }, 413);
    const body = await c.req.arrayBuffer();
    if (body.byteLength > MAX_STORED_BYTES) return c.json({ error: "too large" }, 413);
    const url = (c.req.header("x-economy-source-url") ?? "").slice(0, 1024);
    await env.RAW.put(key, body, {
      httpMetadata: { contentType: c.req.header("content-type") ?? "application/octet-stream" },
      customMetadata: { url, storedAt: new Date().toISOString() },
    });
    return c.json({ key, bytes: body.byteLength }, 201);
  });

  app.post("/api/economy/ingest", (c) => {
    const configured = env.ECONOMY_INGEST_TOKEN;
    const presented = c.req.header("x-economy-ingest") ?? "";
    if (!configured || !tokensMatch(presented, configured) || env.ECONOMY_INGEST_ENABLED !== "true") {
      return c.json({ error: "not found" }, 404);
    }
    return c.json(
      { error: "ingest runs from the backfill script until a queue consumer is approved" },
      409,
    );
  });

  app.notFound((c) => c.json({ error: "not found" }, 404));
  return app;
}
