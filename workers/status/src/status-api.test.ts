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

interface MockBehavior {
  panelVintage: string;
  panelStatus?: number;
  healthOk?: boolean;
  publicSiteResponse?: () => Response;
  adminRootResponse?: () => Response;
  adminShellResponse?: () => Response;
}

function installFetchMock(behavior: MockBehavior) {
  const {
    panelVintage,
    panelStatus = 200,
    healthOk = true,
    publicSiteResponse = () =>
      htmlResponse('<!DOCTYPE html><html lang="es"><body>Ciutatis</body></html>', 200),
    adminRootResponse = () =>
      new Response(null, { status: 307, headers: { location: "/admin" } }),
    adminShellResponse = () =>
      htmlResponse('<!DOCTYPE html><html lang="es"><body>Admin Console</body></html>', 200),
  } = behavior;

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

    if (url === "https://ciutatis.com/") {
      return publicSiteResponse();
    }
    if (url === "https://admin.ciutatis.com/") {
      return adminRootResponse();
    }
    if (url === "https://admin.ciutatis.com/admin") {
      return adminShellResponse();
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
        retrievedAt: "2026-12-21",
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
  it("returns structured ok status when public home returns 200 HTML and admin redirects 307 to /admin", async () => {
    const freshVintage = isoDateDaysAgo(1);
    const restore = installFetchMock({ panelVintage: freshVintage });
    try {
      const { response, body } = await getStatus();
      const services = body.services as Array<Record<string, unknown>>;
      const publicSite = services.find((service) => service.id === "public-site");
      const adminShell = services.find((service) => service.id === "admin-shell");
      const panel = services.find((service) => service.id === "economy-panel");
      const municipios = services.find((service) => service.id === "municipios-index");

      assert.equal(response.status, 200);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal(response.headers.get("access-control-allow-origin"), "*");
      assert.equal(body.status, "ok");
      assert.equal(typeof body.checkedAt, "string");
      assert.match(String(body.checkedAt), /^\d{4}-\d{2}-\d{2}T/);

      assert.equal(publicSite?.status, "ok");
      assert.equal(publicSite?.httpStatus, 200);
      assert.equal(adminShell?.status, "ok");
      assert.equal(adminShell?.httpStatus, 200);
      assert.equal(panel?.status, "ok");
      assert.equal(panel?.httpStatus, 200);
      assert.equal((panel?.freshness as { vintage?: string } | null)?.vintage, freshVintage);
      assert.equal(typeof panel?.latencyMs, "number");
      assert.equal(municipios?.status, "ok");
    } finally {
      restore();
    }
  });

  it("also accepts direct /auth redirect or direct 200 HTML on the admin hostname", async () => {
    const freshVintage = isoDateDaysAgo(1);
    const restoreAuth = installFetchMock({
      panelVintage: freshVintage,
      adminRootResponse: () => new Response(null, { status: 302, headers: { location: "/auth" } }),
    });
    try {
      const { body } = await getStatus();
      const services = body.services as Array<Record<string, unknown>>;
      const adminShell = services.find((service) => service.id === "admin-shell");
      assert.equal(body.status, "ok");
      assert.equal(adminShell?.status, "ok");
    } finally {
      restoreAuth();
    }

    const restoreDirect = installFetchMock({
      panelVintage: freshVintage,
      adminRootResponse: () =>
        htmlResponse('<!DOCTYPE html><html lang="es"><body>Admin</body></html>', 200),
    });
    try {
      const { body } = await getStatus();
      const services = body.services as Array<Record<string, unknown>>;
      const adminShell = services.find((service) => service.id === "admin-shell");
      assert.equal(body.status, "ok");
      assert.equal(adminShell?.status, "ok");
    } finally {
      restoreDirect();
    }
  });

  it("marks public-site or admin-shell down when HTML is not served", async () => {
    const freshVintage = isoDateDaysAgo(1);
    const restorePublic = installFetchMock({
      panelVintage: freshVintage,
      publicSiteResponse: () => new Response(null, { status: 302, headers: { location: "/en" } }),
    });
    try {
      const { body } = await getStatus();
      const services = body.services as Array<Record<string, unknown>>;
      const publicSite = services.find((service) => service.id === "public-site");
      assert.equal(body.status, "down");
      assert.equal(publicSite?.status, "down");
    } finally {
      restorePublic();
    }

    const restoreAdmin = installFetchMock({
      panelVintage: freshVintage,
      adminShellResponse: () => new Response("server error", { status: 502 }),
    });
    try {
      const { body } = await getStatus();
      const services = body.services as Array<Record<string, unknown>>;
      const adminShell = services.find((service) => service.id === "admin-shell");
      assert.equal(body.status, "down");
      assert.equal(adminShell?.status, "down");
      assert.equal(adminShell?.httpStatus, 502);
    } finally {
      restoreAdmin();
    }
  });

  it("returns degraded when the economy vintage is stale", async () => {
    const restore = installFetchMock({ panelVintage: isoDateDaysAgo(10) });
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
    const restore = installFetchMock({ panelVintage: isoDateDaysAgo(1), panelStatus: 404 });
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
