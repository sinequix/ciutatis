import {
  DOCUMENTS,
  EconomyInputError,
  RATE_LIMIT,
  RATE_WINDOW_MS,
  allowRequest,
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
import { Hono } from "hono";

import type { EconomyGuide } from "./agent.js";
import { guideResponse } from "./guide-http.js";

export interface EconomyEnv {
  DB: D1Database;
  ECONOMY_INGEST_ENABLED: string;
  ECONOMY_INGEST_TOKEN?: string;
  ECONOMY_GUIDE?: DurableObjectNamespace<EconomyGuide>;
}

const hitsByKey = new Map<string, number[]>();
const MAX_RATE_KEYS = 1024;

function clientAddress(header: string | undefined): string {
  const value = header?.trim() ?? "";
  if (value.length === 0 || value.length > 64) return "missing-ip";
  return value;
}

function rememberHits(key: string, hits: number[]): void {
  hitsByKey.delete(key);
  if (hits.length === 0) return;
  hitsByKey.set(key, hits);
  while (hitsByKey.size > MAX_RATE_KEYS) {
    const oldest = hitsByKey.keys().next().value;
    if (oldest === undefined) break;
    hitsByKey.delete(oldest);
  }
}

function jsonError(error: unknown): Response {
  if (error instanceof EconomyInputError) {
    return Response.json({ error: error.message }, { status: 400 });
  }
  return Response.json({ error: "internal error" }, { status: 500 });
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
      const key = clientAddress(c.req.header("cf-connecting-ip"));
      const decision = allowRequest(hitsByKey.get(key) ?? [], Date.now(), RATE_LIMIT, RATE_WINDOW_MS);
      rememberHits(key, decision.hits);
      if (!decision.ok) return c.json({ error: "rate limit" }, 429);
      // The client session header is ignored. guide() runs in this isolate.
      return await guideResponse(store, c.req.raw);
    } catch (error) {
      return jsonError(error);
    }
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
