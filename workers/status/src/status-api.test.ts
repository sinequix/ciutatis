import assert from "node:assert/strict";
import { describe, it } from "node:test";

import worker from "./index.ts";

interface MemoryKv {
  store: Map<string, string>;
  get(key: string, type?: string): Promise<unknown>;
  put(key: string, value: string): Promise<void>;
}

function memoryKv(): MemoryKv {
  const store = new Map<string, string>();
  return {
    store,
    async get(key: string, type?: string) {
      const value = store.get(key);
      if (value === undefined) return null;
      return type === "json" ? JSON.parse(value) : value;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function htmlResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function createEnv(kv: MemoryKv) {
  return {
    STATUS_CACHE: kv,
    PUBLIC_API: {
      fetch: async () => jsonResponse({ status: "ok", runtime: "cloudflare-workers" }),
    },
    ADMIN_API: {
      fetch: async () => jsonResponse({ status: "ok", runtime: "cloudflare-workers" }),
    },
    CIUTATIS_PUBLIC_ORIGIN: "https://ciutatis.com",
    CIUTATIS_ADMIN_ORIGIN: "https://admin.ciutatis.com",
    ECONOMY_MAX_VINTAGE_AGE_DAYS: "7",
  };
}

function isoDateDaysAgo(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function installFetchMock(panelVintage: string, panelStatus = 200, healthOk = true) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

    if (url === "https://ciutatis.com/") {
      return new Response(null, { status: 302, headers: { location: "/en" } });
    }
    if (url === "https://admin.ciutatis.com/") {
      return new Response(null, { status: 302, headers: { location: "/auth" } });
    }
    if (url === "https://ciutatis.com/api/economy/health") {
      return jsonResponse({ ok: healthOk, ingest: false }, healthOk ? 200 : 503);
    }
    if (url === "https://ciutatis.com/api/economy/panel") {
      if (panelStatus !== 200) return jsonResponse({ error: "not found" }, panelStatus);
      return jsonResponse({
        format: "packed-1",
        generatedAt: `${panelVintage}T11:30:54.774Z`,
        vintage: panelVintage,
        series: [],
      });
    }
    if (url === "https://ciutatis.com/data/municipios/index.json") {
      return jsonResponse({
        schema: "ciutatis.municipio-finance-index/2",
        retrievedAt: "2026-12-26",
        municipios: [{ geoId: "ar:060007" }],
      });
    }

    return htmlResponse("unexpected", 500);
  }) as typeof fetch;

  return () => {
    globalThis.fetch = originalFetch;
  };
}

async function getStatus() {
  const kv = memoryKv();
  const env = createEnv(kv);
  const ctx = {
    waitUntil() {},
    passThroughOnException() {},
  } as unknown as ExecutionContext;

  const response = await worker.fetch(
    new Request("https://status.ciutatis.com/api/status?refresh=1"),
    env as never,
    ctx,
  );
  return { response, body: (await response.json()) as Record<string, unknown> };
}

describe("GET /api/status", () => {
  it("returns structured ok status with CORS and no-store", async () => {
    const freshVintage = isoDateDaysAgo(1);
    const restore = installFetchMock(freshVintage);
    try {
      const { response, body } = await getStatus();
      const services = body.services as Array<Record<string, unknown>>;
      const panel = services.find((service) => service.id === "economy-panel");

      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal(response.headers.get("access-control-allow-origin"), "*");
      assert.equal(body.status, "ok");
      assert.equal(typeof body.checkedAt, "string");
      assert.match(String(body.checkedAt), /^\d{4}-\d{2}-\d{2}T/);
      assert.equal(panel?.status, "ok");
      assert.equal(panel?.httpStatus, 200);
      assert.equal((panel?.freshness as { vintage?: string } | null)?.vintage, freshVintage);
      assert.equal(typeof panel?.latencyMs, "number");
    } finally {
      restore();
    }
  });

  it("returns degraded when the economy vintage is stale", async () => {
    const restore = installFetchMock(isoDateDaysAgo(10));
    try {
      const { body } = await getStatus();
      const services = body.services as Array<Record<string, unknown>>;
      const panel = services.find((service) => service.id === "economy-panel");

      assert.equal(body.status, "degraded");
      assert.equal(panel?.status, "degraded");
      assert.equal((panel?.freshness as { stale?: boolean } | null)?.stale, true);
    } finally {
      restore();
    }
  });

  it("returns down when the economy panel is unavailable", async () => {
    const restore = installFetchMock(isoDateDaysAgo(1), 404);
    try {
      const { body } = await getStatus();
      const services = body.services as Array<Record<string, unknown>>;
      const panel = services.find((service) => service.id === "economy-panel");

      assert.equal(body.status, "down");
      assert.equal(panel?.status, "down");
      assert.equal(panel?.httpStatus, 404);
    } finally {
      restore();
    }
  });
});
