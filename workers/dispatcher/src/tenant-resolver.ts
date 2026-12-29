export type CivicScopeKey = "country" | "province" | "partido" | "municipio";

export interface TenantRecord {
  id: string;
  slug: string;
  name: string;
  domain?: string | null;
  pathPrefix: string;
  settings?: string | null;
  countryCode?: string | null;
  jurisdictionType?: string | null;
  geoId?: string | null;
}

export interface ScopeRouteConfig {
  label: string;
  shortLabel: string;
  href: string;
  georefCollection: "provincias" | "departamentos" | "municipios";
  georefId: string | null;
  coverage: string;
  mapCaption: string;
}

export type ScopeRouteMap = Record<CivicScopeKey, ScopeRouteConfig>;

export interface TenantRouteQuery {
  pathPrefix: string;
  jurisdictionType?: string | null;
  countryCode?: string | null;
}

export interface ResolvedTenantRoute {
  tenant: TenantRecord;
  selectedScope: CivicScopeKey;
  scopes: ScopeRouteMap;
  canonicalPath: string;
  source: "kv" | "d1" | "fallback";
}

export interface TenantResolverEnv {
  ROUTING_CACHE?: KVNamespace;
  TENANT_CACHE?: KVNamespace;
  DB?: D1Database;
}

interface GeoEntityRecord {
  id: string;
  countryCode: string;
  level: string;
  jurisdictionType: string;
  name: string;
  slug: string;
  pathPrefix: string;
  parentId: string | null;
  provinceId: string | null;
  departamentoId: string | null;
  tenantInstanceId: string | null;
}

interface CachedRouteRecord {
  tenantId?: string;
  pathPrefix?: string;
  slug?: string;
  name?: string;
  domain?: string | null;
  settings?: string | null;
  countryCode?: string | null;
  jurisdictionType?: string | null;
  geoId?: string | null;
  canonicalPath?: string;
  scopes?: Partial<ScopeRouteMap>;
}

interface FallbackTenantRoute {
  tenant: TenantRecord;
  canonicalPath: string;
  scopes: ScopeRouteMap;
}

export const ROUTING_CACHE_TTL_SECONDS = 300;
export const TENANT_ROUTE_CATALOG_KEY = "dispatcher:tenant-routes";

const CIVIC_SCOPE_KEYS: CivicScopeKey[] = ["country", "province", "partido", "municipio"];

const FALLBACK_TENANT_ROUTES: FallbackTenantRoute[] = [
  {
    canonicalPath: "/ar/municipio/7000-tandil",
    tenant: {
      id: "da100700-4f2a-4b7b-9000-000000007000",
      slug: "tandil",
      name: "Tandil City",
      pathPrefix: "/ar/municipio/7000-tandil",
      countryCode: "ar",
      jurisdictionType: "municipio",
      geoId: "ar:060791",
    },
    scopes: {
      country: {
        label: "Argentina",
        shortLabel: "Country",
        href: "/ar/nacion/argentina",
        georefCollection: "provincias",
        georefId: null,
        coverage: "National operating context for Argentina.",
        mapCaption: "National boundary view using Argentina province polygons.",
      },
      province: {
        label: "Provincia de Buenos Aires",
        shortLabel: "Province",
        href: "/ar/provincia/buenos-aires",
        georefCollection: "provincias",
        georefId: "06",
        coverage: "Provincial scope containing Tandil and the surrounding Buenos Aires jurisdictions.",
        mapCaption: "Province boundary from Georef province geometry.",
      },
      partido: {
        label: "Partido de Tandil",
        shortLabel: "Partido",
        href: "/ar/partido/7000-tandil",
        georefCollection: "departamentos",
        georefId: "06791",
        coverage: "Partido scope for Tandil in Provincia de Buenos Aires.",
        mapCaption: "Partido boundary from Georef departamento/partido geometry.",
      },
      municipio: {
        label: "Municipio de Tandil",
        shortLabel: "Municipio",
        href: "/ar/municipio/7000-tandil",
        georefCollection: "municipios",
        georefId: "060791",
        coverage: "Municipal scope for public requests, attendance, and service routing in Tandil.",
        mapCaption: "Municipal boundary from Georef municipio geometry.",
      },
    },
  },
];

const TENANT_SELECT = `
  SELECT
    id,
    city_slug AS slug,
    name,
    hostname AS domain,
    path_prefix AS pathPrefix,
    notes AS settings,
    country_code AS countryCode,
    jurisdiction_type AS jurisdictionType,
    geo_id AS geoId
  FROM tenant_instances
`;

export function scopeFromJurisdiction(value: string | null | undefined): CivicScopeKey | null {
  if (!value) return null;
  switch (value) {
    case "country":
    case "nacion":
    case "nation":
    case "pais":
      return "country";
    case "province":
    case "provincia":
    case "ciudad-autonoma":
      return "province";
    case "partido":
    case "departamento":
      return "partido";
    case "municipio":
    case "city":
    case "comuna":
      return "municipio";
    default:
      return null;
  }
}

export function scopeForPath(pathPrefix: string, scopes: ScopeRouteMap): CivicScopeKey | null {
  const matches = CIVIC_SCOPE_KEYS.filter((scope) => scopes[scope]?.href === pathPrefix);
  return matches.length === 1 ? matches[0] ?? null : null;
}

export function fallbackRouteForPath(pathPrefix: string): FallbackTenantRoute | null {
  for (const route of FALLBACK_TENANT_ROUTES) {
    if (route.canonicalPath === pathPrefix) return route;
    if (CIVIC_SCOPE_KEYS.some((scope) => route.scopes[scope].href === pathPrefix)) {
      return route;
    }
  }
  return null;
}

export function fallbackRouteForTenant(tenant: Pick<TenantRecord, "id" | "pathPrefix">): FallbackTenantRoute | null {
  return FALLBACK_TENANT_ROUTES.find((route) => (
    route.tenant.id === tenant.id || route.canonicalPath === tenant.pathPrefix
  )) ?? null;
}

function isScopeRouteConfig(value: unknown): value is ScopeRouteConfig {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ScopeRouteConfig>;
  return typeof candidate.label === "string"
    && typeof candidate.shortLabel === "string"
    && typeof candidate.href === "string"
    && (candidate.georefCollection === "provincias"
      || candidate.georefCollection === "departamentos"
      || candidate.georefCollection === "municipios")
    && (candidate.georefId === null || typeof candidate.georefId === "string")
    && typeof candidate.coverage === "string"
    && typeof candidate.mapCaption === "string";
}

function normalizeScopes(value: Partial<ScopeRouteMap> | undefined, fallback: ScopeRouteMap): ScopeRouteMap {
  const scopes = { ...fallback };
  if (!value) return scopes;
  for (const scope of CIVIC_SCOPE_KEYS) {
    const candidate = value[scope];
    if (isScopeRouteConfig(candidate)) {
      scopes[scope] = candidate;
    }
  }
  return scopes;
}

function synthesizeScopes(tenant: TenantRecord): ScopeRouteMap {
  const href = tenant.pathPrefix;
  const label = tenant.name;
  return {
    country: {
      label: tenant.countryCode ? tenant.countryCode.toUpperCase() : "Country",
      shortLabel: "Country",
      href,
      georefCollection: "provincias",
      georefId: null,
      coverage: `National operating context for ${label}.`,
      mapCaption: "National boundary view using province polygons.",
    },
    province: {
      label,
      shortLabel: "Province",
      href,
      georefCollection: "provincias",
      georefId: null,
      coverage: `Provincial scope for ${label}.`,
      mapCaption: "Province boundary from Georef province geometry.",
    },
    partido: {
      label,
      shortLabel: "Partido",
      href,
      georefCollection: "departamentos",
      georefId: null,
      coverage: `Second-order scope for ${label}.`,
      mapCaption: "Partido boundary from Georef departamento/partido geometry.",
    },
    municipio: {
      label,
      shortLabel: "Municipio",
      href,
      georefCollection: "municipios",
      georefId: georefIdFromEntityId(tenant.geoId),
      coverage: `Municipal scope for public requests, attendance, and service routing in ${label}.`,
      mapCaption: "Municipal boundary from Georef municipio geometry.",
    },
  };
}

function georefIdFromEntityId(geoId: string | null | undefined): string | null {
  if (!geoId) return null;
  const parts = geoId.split(":");
  return parts[parts.length - 1] || null;
}

function selectedScopeFor(
  query: TenantRouteQuery,
  scopes: ScopeRouteMap,
): CivicScopeKey {
  return scopeForPath(query.pathPrefix, scopes)
    ?? scopeFromJurisdiction(query.jurisdictionType)
    ?? "municipio";
}

async function safeKvGet(kv: KVNamespace | undefined, key: string): Promise<unknown> {
  if (!kv) return null;
  try {
    return await kv.get(key, "json");
  } catch {
    return null;
  }
}

async function safeKvPut(
  kv: KVNamespace | undefined,
  key: string,
  value: unknown,
): Promise<void> {
  if (!kv) return;
  try {
    await kv.put(key, JSON.stringify(value), { expirationTtl: ROUTING_CACHE_TTL_SECONDS });
  } catch {
    // Cache writes must never break tenant routing.
  }
}

async function safeFirst<T>(db: D1Database | undefined, sql: string, ...binds: unknown[]): Promise<T | null> {
  if (!db) return null;
  try {
    const statement = db.prepare(sql);
    const bound = binds.length > 0 ? statement.bind(...binds) : statement;
    return (await bound.first<T>()) ?? null;
  } catch {
    return null;
  }
}

async function safeAll<T>(db: D1Database | undefined, sql: string, ...binds: unknown[]): Promise<T[]> {
  if (!db) return [];
  try {
    const statement = db.prepare(sql);
    const bound = binds.length > 0 ? statement.bind(...binds) : statement;
    const result = await bound.all<T>();
    return result.results ?? [];
  } catch {
    return [];
  }
}

async function lookupTenantByPath(db: D1Database | undefined, pathPrefix: string): Promise<TenantRecord | null> {
  return safeFirst<TenantRecord>(
    db,
    `${TENANT_SELECT} WHERE path_prefix = ? AND status = 'active' LIMIT 1`,
    pathPrefix,
  );
}

async function lookupTenantByDispatcherKey(db: D1Database | undefined, dispatcherKey: string): Promise<TenantRecord | null> {
  return safeFirst<TenantRecord>(
    db,
    `${TENANT_SELECT} WHERE dispatcher_key = ? AND status = 'active' LIMIT 1`,
    dispatcherKey,
  );
}

async function lookupTenantById(db: D1Database | undefined, tenantId: string): Promise<TenantRecord | null> {
  return safeFirst<TenantRecord>(
    db,
    `${TENANT_SELECT} WHERE id = ? AND status = 'active' LIMIT 1`,
    tenantId,
  );
}

async function lookupGeoByPath(db: D1Database | undefined, pathPrefix: string): Promise<GeoEntityRecord | null> {
  return safeFirst<GeoEntityRecord>(
    db,
    `
      SELECT
        id,
        country_code AS countryCode,
        level,
        jurisdiction_type AS jurisdictionType,
        name,
        slug,
        path_prefix AS pathPrefix,
        parent_id AS parentId,
        province_id AS provinceId,
        departamento_id AS departamentoId,
        tenant_instance_id AS tenantInstanceId
      FROM geo_entities
      WHERE path_prefix = ?
      LIMIT 1
    `,
    pathPrefix,
  );
}

async function lookupGeoById(db: D1Database | undefined, geoId: string): Promise<GeoEntityRecord | null> {
  return safeFirst<GeoEntityRecord>(
    db,
    `
      SELECT
        id,
        country_code AS countryCode,
        level,
        jurisdiction_type AS jurisdictionType,
        name,
        slug,
        path_prefix AS pathPrefix,
        parent_id AS parentId,
        province_id AS provinceId,
        departamento_id AS departamentoId,
        tenant_instance_id AS tenantInstanceId
      FROM geo_entities
      WHERE id = ?
      LIMIT 1
    `,
    geoId,
  );
}

async function lookupUniqueClaimedTenant(
  db: D1Database | undefined,
  geo: GeoEntityRecord,
): Promise<TenantRecord | null> {
  if (geo.tenantInstanceId) {
    return lookupTenantById(db, geo.tenantInstanceId);
  }

  const rows = await safeAll<TenantRecord>(
    db,
    `
      SELECT DISTINCT
        ti.id AS id,
        ti.city_slug AS slug,
        ti.name AS name,
        ti.hostname AS domain,
        ti.path_prefix AS pathPrefix,
        ti.notes AS settings,
        ti.country_code AS countryCode,
        ti.jurisdiction_type AS jurisdictionType,
        ti.geo_id AS geoId
      FROM tenant_instances ti
      LEFT JOIN geo_entities claimed ON claimed.tenant_instance_id = ti.id
      WHERE ti.status = 'active'
        AND (
          claimed.id = ?
          OR claimed.parent_id = ?
          OR claimed.departamento_id = ?
          OR (? IN ('provincia', 'ciudad-autonoma') AND claimed.province_id = ?)
          OR (? IN ('pais', 'nacion') AND ti.country_code = ?)
        )
      LIMIT 2
    `,
    geo.id,
    geo.id,
    geo.id,
    geo.jurisdictionType,
    geo.provinceId ?? geo.id,
    geo.level,
    geo.countryCode,
  );

  return rows.length === 1 ? rows[0] ?? null : null;
}

function scopeConfigFromGeo(
  scope: CivicScopeKey,
  geo: GeoEntityRecord | null,
  tenant: TenantRecord,
): ScopeRouteConfig {
  const label = geo?.name ?? tenant.name;
  switch (scope) {
    case "country":
      return {
        label,
        shortLabel: "Country",
        href: geo?.pathPrefix ?? tenant.pathPrefix,
        georefCollection: "provincias",
        georefId: null,
        coverage: `National operating context for ${label}.`,
        mapCaption: "National boundary view using province polygons.",
      };
    case "province":
      return {
        label,
        shortLabel: "Province",
        href: geo?.pathPrefix ?? tenant.pathPrefix,
        georefCollection: "provincias",
        georefId: georefIdFromEntityId(geo?.id ?? geo?.provinceId),
        coverage: `Provincial scope for ${label}.`,
        mapCaption: "Province boundary from Georef province geometry.",
      };
    case "partido":
      return {
        label,
        shortLabel: "Partido",
        href: geo?.pathPrefix ?? tenant.pathPrefix,
        georefCollection: "departamentos",
        georefId: georefIdFromEntityId(geo?.id ?? geo?.departamentoId),
        coverage: `Second-order scope for ${label}.`,
        mapCaption: "Partido boundary from Georef departamento/partido geometry.",
      };
    case "municipio":
      return {
        label,
        shortLabel: "Municipio",
        href: tenant.pathPrefix,
        georefCollection: "municipios",
        georefId: georefIdFromEntityId(geo?.id ?? tenant.geoId),
        coverage: `Municipal scope for public requests, attendance, and service routing in ${label}.`,
        mapCaption: "Municipal boundary from Georef municipio geometry.",
      };
    default: {
      const exhaustive: never = scope;
      return exhaustive;
    }
  }
}

async function loadParentChain(
  db: D1Database | undefined,
  start: GeoEntityRecord | null,
): Promise<GeoEntityRecord[]> {
  const chain: GeoEntityRecord[] = [];
  const seen = new Set<string>();
  let current = start;
  while (current && !seen.has(current.id) && chain.length < 8) {
    chain.push(current);
    seen.add(current.id);
    current = current.parentId ? await lookupGeoById(db, current.parentId) : null;
  }
  return chain;
}

async function buildScopesFromD1(
  db: D1Database | undefined,
  tenant: TenantRecord,
): Promise<ScopeRouteMap | null> {
  const launch = fallbackRouteForTenant(tenant);
  if (launch) return launch.scopes;

  let claimed = tenant.geoId ? await lookupGeoById(db, tenant.geoId) : null;
  if (!claimed) {
    claimed = await lookupGeoByPath(db, tenant.pathPrefix);
  }
  if (!claimed) return null;

  const chain = await loadParentChain(db, claimed);
  const byScope = new Map<CivicScopeKey, GeoEntityRecord>();
  for (const geo of chain) {
    const scope = scopeFromJurisdiction(geo.jurisdictionType) ?? scopeFromJurisdiction(geo.level);
    if (scope && !byScope.has(scope)) byScope.set(scope, geo);
  }

  const synthesized = synthesizeScopes(tenant);
  return {
    country: scopeConfigFromGeo("country", byScope.get("country") ?? null, tenant),
    province: scopeConfigFromGeo("province", byScope.get("province") ?? null, tenant),
    partido: scopeConfigFromGeo("partido", byScope.get("partido") ?? null, tenant),
    municipio: {
      ...scopeConfigFromGeo("municipio", byScope.get("municipio") ?? claimed, tenant),
      href: tenant.pathPrefix,
      georefId: georefIdFromEntityId(claimed.id) ?? synthesized.municipio.georefId,
    },
  };
}

function tenantFromCache(cached: CachedRouteRecord, fallback?: TenantRecord | null): TenantRecord | null {
  const id = cached.tenantId ?? fallback?.id;
  const pathPrefix = cached.canonicalPath ?? cached.pathPrefix ?? fallback?.pathPrefix;
  const name = cached.name ?? fallback?.name;
  const slug = cached.slug ?? fallback?.slug;
  if (!id || !pathPrefix || !name || !slug) return null;
  return {
    id,
    slug,
    name,
    domain: cached.domain ?? fallback?.domain ?? null,
    pathPrefix,
    settings: cached.settings ?? fallback?.settings ?? null,
    countryCode: cached.countryCode ?? fallback?.countryCode ?? null,
    jurisdictionType: cached.jurisdictionType ?? fallback?.jurisdictionType ?? null,
    geoId: cached.geoId ?? fallback?.geoId ?? null,
  };
}

async function readCatalogScopes(
  env: TenantResolverEnv,
  tenant: TenantRecord,
): Promise<ScopeRouteMap | null> {
  const catalog = await safeKvGet(env.ROUTING_CACHE, TENANT_ROUTE_CATALOG_KEY)
    ?? await safeKvGet(env.TENANT_CACHE, TENANT_ROUTE_CATALOG_KEY);
  if (!catalog || typeof catalog !== "object") return null;
  const tenants = (catalog as { tenants?: Array<{ id?: string; pathPrefix?: string; scopes?: Partial<ScopeRouteMap> }> }).tenants;
  if (!Array.isArray(tenants)) return null;
  const match = tenants.find((entry) => entry.id === tenant.id || entry.pathPrefix === tenant.pathPrefix);
  if (!match?.scopes) return null;
  const launch = fallbackRouteForTenant(tenant);
  return normalizeScopes(match.scopes, launch?.scopes ?? synthesizeScopes(tenant));
}

async function resolveScopes(
  env: TenantResolverEnv,
  tenant: TenantRecord,
  cachedScopes?: Partial<ScopeRouteMap>,
): Promise<ScopeRouteMap> {
  const catalogScopes = await readCatalogScopes(env, tenant);
  if (catalogScopes) return catalogScopes;
  if (cachedScopes) {
    const launch = fallbackRouteForTenant(tenant);
    return normalizeScopes(cachedScopes, launch?.scopes ?? synthesizeScopes(tenant));
  }
  const launch = fallbackRouteForTenant(tenant);
  if (launch) return launch.scopes;
  return (await buildScopesFromD1(env.DB, tenant)) ?? synthesizeScopes(tenant);
}

async function cacheResolvedRoute(
  env: TenantResolverEnv,
  queryPath: string,
  resolved: ResolvedTenantRoute,
): Promise<void> {
  await safeKvPut(env.ROUTING_CACHE, queryPath, {
    tenantId: resolved.tenant.id,
    pathPrefix: queryPath,
    slug: resolved.tenant.slug,
    name: resolved.tenant.name,
    domain: resolved.tenant.domain ?? null,
    settings: resolved.tenant.settings ?? null,
    countryCode: resolved.tenant.countryCode ?? null,
    jurisdictionType: resolved.tenant.jurisdictionType ?? null,
    geoId: resolved.tenant.geoId ?? null,
    canonicalPath: resolved.canonicalPath,
    scopes: resolved.scopes,
  });
}

async function resolveFromD1Path(
  env: TenantResolverEnv,
  pathPrefix: string,
): Promise<TenantRecord | null> {
  const byPath = await lookupTenantByPath(env.DB, pathPrefix);
  if (byPath) return byPath;

  const dispatcherKey = pathPrefix.replace(/^\/+/, "");
  return lookupTenantByDispatcherKey(env.DB, dispatcherKey);
}

async function resolveFromD1Geo(
  env: TenantResolverEnv,
  pathPrefix: string,
): Promise<TenantRecord | null> {
  const geo = await lookupGeoByPath(env.DB, pathPrefix);
  if (!geo) return null;
  return lookupUniqueClaimedTenant(env.DB, geo);
}

export async function resolveTenantRoute(
  env: TenantResolverEnv,
  query: TenantRouteQuery,
): Promise<ResolvedTenantRoute | null> {
  const cachedRaw = await safeKvGet(env.ROUTING_CACHE, query.pathPrefix);
  const cached = cachedRaw && typeof cachedRaw === "object" ? cachedRaw as CachedRouteRecord : null;

  let tenant: TenantRecord | null = null;
  let source: ResolvedTenantRoute["source"] = "fallback";

  if (cached?.tenantId || cached?.name) {
    const cachedTenant = tenantFromCache(cached);
    if (cachedTenant && cached.scopes) {
      tenant = cachedTenant;
      source = "kv";
    } else if (cached?.tenantId) {
      tenant = await lookupTenantById(env.DB, cached.tenantId);
      if (tenant) source = "d1";
    }
  }

  if (!tenant) {
    tenant = await resolveFromD1Path(env, query.pathPrefix);
    if (tenant) source = "d1";
  }

  const fallback = fallbackRouteForPath(query.pathPrefix)
    ?? (tenant ? fallbackRouteForTenant(tenant) : null);

  // Keep the launch municipal scope URLs stable: if D1 has no row for the
  // requested path, use the live canonical tenant when present, otherwise the
  // deterministic fallback record.
  if (!tenant && fallback) {
    tenant = await resolveFromD1Path(env, fallback.canonicalPath);
    if (tenant) {
      source = "d1";
    } else {
      tenant = fallback.tenant;
      source = "fallback";
    }
  }

  if (!tenant) {
    tenant = await resolveFromD1Geo(env, query.pathPrefix);
    if (tenant) source = "d1";
  }

  if (!tenant) return null;

  const scopes = await resolveScopes(env, tenant, cached?.scopes);
  const canonicalPath = fallbackRouteForTenant(tenant)?.canonicalPath ?? tenant.pathPrefix;
  const resolved: ResolvedTenantRoute = {
    tenant: {
      ...tenant,
      pathPrefix: tenant.pathPrefix || canonicalPath,
    },
    selectedScope: selectedScopeFor(query, scopes),
    scopes,
    canonicalPath,
    source,
  };

  if (source !== "kv") {
    await cacheResolvedRoute(env, query.pathPrefix, resolved);
  }

  return resolved;
}
