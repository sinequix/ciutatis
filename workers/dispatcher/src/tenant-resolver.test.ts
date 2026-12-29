import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fallbackRouteForPath,
  resolveTenantRoute,
  ROUTING_CACHE_TTL_SECONDS,
  TENANT_ROUTE_CATALOG_KEY,
  type ScopeRouteMap,
  type TenantRecord,
} from "./tenant-resolver.ts";
import { CONTENT_SECURITY_POLICY, SECURITY_HEADERS, withSecurityHeaders } from "./security-headers.ts";

type KvEntry = { value: string; expirationTtl?: number };

function createKv(initial: Record<string, unknown> = {}, options: { fail?: boolean } = {}) {
  const store = new Map<string, KvEntry>();
  for (const [key, value] of Object.entries(initial)) {
    store.set(key, { value: JSON.stringify(value) });
  }
  return {
    store,
    async get(key: string, type?: string) {
      if (options.fail) throw new Error("kv unavailable");
      const entry = store.get(key);
      if (!entry) return null;
      return type === "json" ? JSON.parse(entry.value) : entry.value;
    },
    async put(key: string, value: string, putOptions?: { expirationTtl?: number }) {
      if (options.fail) throw new Error("kv unavailable");
      store.set(key, { value, expirationTtl: putOptions?.expirationTtl });
    },
  };
}

function createDb(handler: (sql: string, binds: unknown[]) => { first?: unknown; all?: unknown[] }, options: { fail?: boolean } = {}) {
  return {
    prepare(sql: string) {
      const binds: unknown[] = [];
      const statement = {
        bind(...args: unknown[]) {
          binds.push(...args);
          return statement;
        },
        async first<T>() {
          if (options.fail) throw new Error("d1 unavailable");
          return (handler(sql, binds).first ?? null) as T | null;
        },
        async all<T>() {
          if (options.fail) throw new Error("d1 unavailable");
          return { results: (handler(sql, binds).all ?? []) as T[] };
        },
      };
      return statement;
    },
  };
}

const tandilTenant: TenantRecord = {
  id: "d1-tandil",
  slug: "tandil",
  name: "Tandil City",
  domain: "tandil.example",
  pathPrefix: "/ar/municipio/7000-tandil",
  settings: null,
  countryCode: "ar",
  jurisdictionType: "municipio",
  geoId: "ar:060791",
};

const otherTenant: TenantRecord = {
  id: "d1-azul",
  slug: "azul",
  name: "Azul",
  pathPrefix: "/ar/municipio/7300-azul",
  countryCode: "ar",
  jurisdictionType: "municipio",
  geoId: "ar:060028",
};

function tandilDb() {
  return createDb((sql, binds) => {
    if (sql.includes("FROM tenant_instances") && sql.includes("path_prefix") && binds[0] === tandilTenant.pathPrefix) {
      return { first: tandilTenant };
    }
    if (sql.includes("FROM tenant_instances") && sql.includes("dispatcher_key") && binds[0] === "ar/municipio/7000-tandil") {
      return { first: tandilTenant };
    }
    if (sql.includes("FROM tenant_instances") && sql.includes("WHERE id =") && binds[0] === tandilTenant.id) {
      return { first: tandilTenant };
    }
    if (sql.includes("FROM tenant_instances") && sql.includes("path_prefix") && binds[0] === otherTenant.pathPrefix) {
      return { first: otherTenant };
    }
    return {};
  });
}

function assertLaunchScopes(scopes: ScopeRouteMap) {
  assert.equal(scopes.country.href, "/ar/nacion/argentina");
  assert.equal(scopes.province.href, "/ar/provincia/buenos-aires");
  assert.equal(scopes.partido.href, "/ar/partido/7000-tandil");
  assert.equal(scopes.municipio.href, "/ar/municipio/7000-tandil");
  assert.equal(scopes.province.georefId, "06");
  assert.equal(scopes.partido.georefId, "06791");
  assert.equal(scopes.municipio.georefId, "060791");
}

test("fallback catalog keeps the current Tandil canonical path and scope routes", () => {
  const canonical = fallbackRouteForPath("/ar/municipio/7000-tandil");
  assert.ok(canonical);
  assert.equal(canonical?.canonicalPath, "/ar/municipio/7000-tandil");
  assertLaunchScopes(canonical!.scopes);
  assert.equal(fallbackRouteForPath("/ar/nacion/argentina")?.canonicalPath, "/ar/municipio/7000-tandil");
  assert.equal(fallbackRouteForPath("/ar/provincia/buenos-aires")?.canonicalPath, "/ar/municipio/7000-tandil");
  assert.equal(fallbackRouteForPath("/ar/partido/7000-tandil")?.canonicalPath, "/ar/municipio/7000-tandil");
});

test("resolves Tandil routes from the safe fallback when KV and D1 have no record", async () => {
  const kv = createKv();
  const resolved = await resolveTenantRoute(
    { ROUTING_CACHE: kv as unknown as KVNamespace, DB: createDb(() => ({})) as unknown as D1Database },
    { pathPrefix: "/ar/municipio/7000-tandil", jurisdictionType: "municipio", countryCode: "ar" },
  );

  assert.ok(resolved);
  assert.equal(resolved?.source, "fallback");
  assert.equal(resolved?.tenant.pathPrefix, "/ar/municipio/7000-tandil");
  assert.equal(resolved?.selectedScope, "municipio");
  assert.equal(resolved?.canonicalPath, "/ar/municipio/7000-tandil");
  assertLaunchScopes(resolved!.scopes);
  const cached = kv.store.get("/ar/municipio/7000-tandil");
  assert.equal(cached?.expirationTtl, ROUTING_CACHE_TTL_SECONDS);
});

test("maps fallback scope paths to the same Tandil tenant and selected scope", async () => {
  const env = {
    ROUTING_CACHE: createKv() as unknown as KVNamespace,
    DB: createDb(() => ({})) as unknown as D1Database,
  };

  const country = await resolveTenantRoute(env, { pathPrefix: "/ar/nacion/argentina", jurisdictionType: "nacion" });
  const province = await resolveTenantRoute(env, { pathPrefix: "/ar/provincia/buenos-aires", jurisdictionType: "provincia" });
  const partido = await resolveTenantRoute(env, { pathPrefix: "/ar/partido/7000-tandil", jurisdictionType: "partido" });

  assert.equal(country?.selectedScope, "country");
  assert.equal(province?.selectedScope, "province");
  assert.equal(partido?.selectedScope, "partido");
  assert.equal(country?.tenant.pathPrefix, "/ar/municipio/7000-tandil");
  assert.equal(province?.canonicalPath, "/ar/municipio/7000-tandil");
  assert.equal(partido?.tenant.id, country?.tenant.id);
});

test("resolves an active tenant from D1 by path prefix", async () => {
  const resolved = await resolveTenantRoute(
    {
      ROUTING_CACHE: createKv() as unknown as KVNamespace,
      DB: tandilDb() as unknown as D1Database,
    },
    { pathPrefix: "/ar/municipio/7000-tandil", jurisdictionType: "municipio" },
  );

  assert.equal(resolved?.source, "d1");
  assert.equal(resolved?.tenant.id, "d1-tandil");
  assert.equal(resolved?.tenant.domain, "tandil.example");
  assertLaunchScopes(resolved!.scopes);
});

test("resolves a cached tenant from KV and does not need D1", async () => {
  const kv = createKv({
    "/ar/municipio/7000-tandil": {
      tenantId: "kv-tandil",
      slug: "tandil",
      name: "Cached Tandil",
      pathPrefix: "/ar/municipio/7000-tandil",
      canonicalPath: "/ar/municipio/7000-tandil",
      scopes: fallbackRouteForPath("/ar/municipio/7000-tandil")?.scopes,
    },
  });
  let d1Calls = 0;
  const db = createDb(() => {
    d1Calls += 1;
    return {};
  });

  const resolved = await resolveTenantRoute(
    { ROUTING_CACHE: kv as unknown as KVNamespace, DB: db as unknown as D1Database },
    { pathPrefix: "/ar/municipio/7000-tandil", jurisdictionType: "municipio" },
  );

  assert.equal(resolved?.source, "kv");
  assert.equal(resolved?.tenant.id, "kv-tandil");
  assert.equal(resolved?.tenant.name, "Cached Tandil");
  assert.equal(d1Calls, 0);
  assertLaunchScopes(resolved!.scopes);
});

test("uses a legacy KV tenantId cache entry and then loads the tenant from D1", async () => {
  const kv = createKv({
    "/ar/municipio/7000-tandil": { tenantId: "d1-tandil", pathPrefix: "/ar/municipio/7000-tandil" },
  });

  const resolved = await resolveTenantRoute(
    { ROUTING_CACHE: kv as unknown as KVNamespace, DB: tandilDb() as unknown as D1Database },
    { pathPrefix: "/ar/municipio/7000-tandil", jurisdictionType: "municipio" },
  );

  assert.equal(resolved?.source, "d1");
  assert.equal(resolved?.tenant.id, "d1-tandil");
});

test("reads scope routes from the KV tenant catalog when present", async () => {
  const customScopes = fallbackRouteForPath("/ar/municipio/7000-tandil")!.scopes;
  const kv = createKv({
    [TENANT_ROUTE_CATALOG_KEY]: {
      tenants: [
        {
          id: "d1-tandil",
          pathPrefix: "/ar/municipio/7000-tandil",
          scopes: {
            ...customScopes,
            municipio: { ...customScopes.municipio, label: "Catalog Municipio" },
          },
        },
      ],
    },
  });

  const resolved = await resolveTenantRoute(
    { ROUTING_CACHE: kv as unknown as KVNamespace, DB: tandilDb() as unknown as D1Database },
    { pathPrefix: "/ar/municipio/7000-tandil", jurisdictionType: "municipio" },
  );

  assert.equal(resolved?.scopes.municipio.label, "Catalog Municipio");
  assert.equal(resolved?.scopes.country.href, "/ar/nacion/argentina");
});

test("falls back to Tandil routes when KV or D1 fail", async () => {
  const kvFailure = await resolveTenantRoute(
    {
      ROUTING_CACHE: createKv({}, { fail: true }) as unknown as KVNamespace,
      DB: createDb(() => ({}), { fail: true }) as unknown as D1Database,
    },
    { pathPrefix: "/ar/partido/7000-tandil", jurisdictionType: "partido" },
  );
  assert.equal(kvFailure?.source, "fallback");
  assert.equal(kvFailure?.selectedScope, "partido");
  assert.equal(kvFailure?.canonicalPath, "/ar/municipio/7000-tandil");

  const d1Failure = await resolveTenantRoute(
    {
      ROUTING_CACHE: createKv() as unknown as KVNamespace,
      DB: createDb(() => ({}), { fail: true }) as unknown as D1Database,
    },
    { pathPrefix: "/ar/nacion/argentina", jurisdictionType: "nacion" },
  );
  assert.equal(d1Failure?.source, "fallback");
  assert.equal(d1Failure?.selectedScope, "country");
});

test("resolves a generic D1 tenant that is not in the launch fallback catalog", async () => {
  const resolved = await resolveTenantRoute(
    {
      ROUTING_CACHE: createKv() as unknown as KVNamespace,
      DB: tandilDb() as unknown as D1Database,
    },
    { pathPrefix: "/ar/municipio/7300-azul", jurisdictionType: "municipio" },
  );

  assert.equal(resolved?.source, "d1");
  assert.equal(resolved?.tenant.id, "d1-azul");
  assert.equal(resolved?.canonicalPath, "/ar/municipio/7300-azul");
  assert.equal(resolved?.scopes.municipio.href, "/ar/municipio/7300-azul");
  assert.equal(resolved?.selectedScope, "municipio");
});

test("keeps the launch province path on the Tandil canonical tenant", async () => {
  const resolved = await resolveTenantRoute(
    {
      ROUTING_CACHE: createKv() as unknown as KVNamespace,
      DB: tandilDb() as unknown as D1Database,
    },
    { pathPrefix: "/ar/provincia/buenos-aires", jurisdictionType: "provincia" },
  );

  assert.equal(resolved?.source, "d1");
  assert.equal(resolved?.tenant.id, "d1-tandil");
  assert.equal(resolved?.canonicalPath, "/ar/municipio/7000-tandil");
  assert.equal(resolved?.selectedScope, "province");
  assertLaunchScopes(resolved!.scopes);
});

test("resolves a unique claimed tenant from a geo entity path", async () => {
  const db = createDb((sql, binds) => {
    if (sql.includes("FROM geo_entities") && sql.includes("path_prefix") && binds[0] === "/ar/provincia/neuquen") {
      return {
        first: {
          id: "ar:58",
          countryCode: "ar",
          level: "provincia",
          jurisdictionType: "provincia",
          name: "Neuquen",
          slug: "neuquen",
          pathPrefix: "/ar/provincia/neuquen",
          parentId: "ar:00",
          provinceId: "ar:58",
          departamentoId: null,
          tenantInstanceId: null,
        },
      };
    }
    if (sql.includes("SELECT DISTINCT")) {
      return { all: [otherTenant] };
    }
    return {};
  });

  const resolved = await resolveTenantRoute(
    { ROUTING_CACHE: createKv() as unknown as KVNamespace, DB: db as unknown as D1Database },
    { pathPrefix: "/ar/provincia/neuquen", jurisdictionType: "provincia" },
  );

  assert.equal(resolved?.source, "d1");
  assert.equal(resolved?.tenant.id, "d1-azul");
  assert.equal(resolved?.selectedScope, "province");
});

test("returns null for an unknown tenant path when fallback does not apply", async () => {
  const resolved = await resolveTenantRoute(
    {
      ROUTING_CACHE: createKv() as unknown as KVNamespace,
      DB: createDb(() => ({})) as unknown as D1Database,
    },
    { pathPrefix: "/ar/municipio/9999-unknown", jurisdictionType: "municipio" },
  );
  assert.equal(resolved, null);
});

test("tenant health and missing-tenant responses keep dispatcher security headers", async () => {
  const resolved = await resolveTenantRoute(
    {
      ROUTING_CACHE: createKv() as unknown as KVNamespace,
      DB: createDb(() => ({})) as unknown as D1Database,
    },
    { pathPrefix: "/ar/municipio/7000-tandil", jurisdictionType: "municipio" },
  );
  assert.ok(resolved);

  const health = withSecurityHeaders(Response.json({
    ok: true,
    tenantId: resolved!.tenant.id,
    pathPrefix: resolved!.tenant.pathPrefix,
  }));
  assert.equal(health.headers.get("X-Frame-Options"), SECURITY_HEADERS["X-Frame-Options"]);
  assert.equal(health.headers.get("Referrer-Policy"), SECURITY_HEADERS["Referrer-Policy"]);
  assert.equal(health.headers.get("X-Content-Type-Options"), SECURITY_HEADERS["X-Content-Type-Options"]);
  assert.equal(health.headers.get("Content-Security-Policy"), CONTENT_SECURITY_POLICY);

  const missing = withSecurityHeaders(new Response("Tenant not found", { status: 404 }));
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get("X-Frame-Options"), "SAMEORIGIN");
  assert.equal(missing.headers.get("Content-Security-Policy"), CONTENT_SECURITY_POLICY);
});
