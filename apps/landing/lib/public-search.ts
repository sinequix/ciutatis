// Shared types + fetchers for the public search surfaces. Single source of
// truth for /api/public/search result shapes and the Nominatim merge logic,
// consumed by both the scrutiny search (ScrutinyView) and the region pages.

import { geoPath, type Locale } from "./routes";

export interface InstitutionResult {
  kind: "institution";
  id: string;
  name: string;
  slug: string;
  description: string | null;
  brandColor: string | null;
  logoUrl: string | null;
  issuePrefix: string;
}

export interface PlaceResult {
  kind: "place";
  id: string;
  name: string;
  municipalityName: string;
  countryCode: string;
  countryName: string | null;
  jurisdictionType: string;
  jurisdictionLabel: string;
  postalCode: string | null;
  citySlug: string;
  parentSubdivisionName: string | null;
  pathPrefix: string;
  url: string;
  // Geo anchor from OSM; null for places created before capture.
  latitude: number | null;
  longitude: number | null;
  osmType: string | null;
  osmId: string | null;
}

export type PublicSearchResult = InstitutionResult | PlaceResult;

/**
 * Where a place opens. The API sends an absolute address. A place of this site is one of its map pages, and
 * the link stays on this origin and in the language being read; one with a site of its own keeps its address.
 */
export function placeHref(locale: Locale, place: Pick<PlaceResult, "url" | "pathPrefix">): string {
  const ownSite = /^https?:\/\/(www\.)?ciutatis\.com(?=[/?#]|$)/.test(place.url) || place.url.startsWith("/");
  const path = place.url.replace(/^https?:\/\/[^/]+/, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
  return ownSite && path === place.pathPrefix ? geoPath(locale, place.pathPrefix) : place.url;
}

export type NominatimResult = {
  place_id: number;
  osm_type: string;
  osm_id: number;
  display_name: string;
  lat: string;
  lon: string;
  type: string;
  class: string;
  address?: {
    city?: string;
    town?: string;
    municipality?: string;
    county?: string;
    state_district?: string;
    state?: string;
    country?: string;
    country_code?: string;
    postcode?: string;
  };
  extratags?: {
    population?: string;
    area?: string;
    wikidata?: string;
    wikipedia?: string;
  };
  // Boundary geometry (GeoJSON), present on /nominatim/lookup responses.
  geojson?: unknown;
};

// Canonical administrative entity from /api/public/geo/* (geo_entities layer).
export interface GeoEntity {
  id: string;
  countryCode: string;
  level: string; // pais | provincia | departamento | municipio | localidad
  jurisdictionType: string;
  name: string;
  slug: string;
  pathPrefix: string;
  parentId: string | null;
  provinceName: string | null;
  parentName: string | null;
  lat: number | null;
  lon: number | null;
  osmType: string | null;
  osmId: string | null;
  claimed: boolean;
  category: string | null;
}

export interface GeoEntityDetail extends GeoEntity {
  parents: GeoEntity[]; // outermost first
  childCount: number;
}

export interface GeoChildrenPage {
  total: number;
  offset: number;
  items: GeoEntity[];
}

export type RegionSearchResult =
  | { kind: "place"; place: PlaceResult }
  | { kind: "geo"; entity: GeoEntity }
  | { kind: "nominatim"; result: NominatimResult };

// Institutions + places from the Ciutatis index. An empty query returns the
// default listing. Throws on a non-OK response.
export async function searchPublic(query: string, options?: { signal?: AbortSignal }): Promise<PublicSearchResult[]> {
  const params = new URLSearchParams();
  if (query.trim()) params.set("q", query.trim());
  const response = await fetch(`/api/public/search${params.size ? `?${params.toString()}` : ""}`, {
    signal: options?.signal,
  });
  if (!response.ok) throw new Error("Public search failed");
  return (await response.json()) as PublicSearchResult[];
}

export type ExplorerResults = {
  institutions: InstitutionResult[];
  places: RegionSearchResult[];
};

// Explorer search, backed by the canonical geo index: institutions from the
// Ciutatis search plus admin entities from /geo/search (accent-insensitive,
// ranked, no rate limits). Nominatim is only a fallback for queries the geo
// index can't answer (non-Argentine places). An empty query enters browse
// mode: Argentina's provinces plus the default institution listing.
export async function searchExplorer(query: string): Promise<ExplorerResults> {
  const q = query.trim();

  const [ciutatisResponse, geoResponse] = await Promise.all([
    fetch(`/api/public/search${q ? `?q=${encodeURIComponent(q)}` : ""}`).catch(() => null),
    q
      ? fetch(`/api/public/geo/search?q=${encodeURIComponent(q)}&max=20`).catch(() => null)
      : fetch(`/api/public/geo/children?id=ar:00`).catch(() => null),
  ]);

  const institutions: InstitutionResult[] = [];
  const places: RegionSearchResult[] = [];

  if (ciutatisResponse?.ok) {
    const ciutatisData = (await ciutatisResponse.json()) as PublicSearchResult[];
    for (const item of ciutatisData) {
      if (item.kind === "institution") institutions.push(item);
      // Claimed places surface through the geo index (claimed flag) — the
      // legacy place results are skipped to avoid duplicates.
    }
  }

  if (geoResponse?.ok) {
    const geoData = (await geoResponse.json()) as GeoEntity[] | GeoChildrenPage;
    const entities = Array.isArray(geoData) ? geoData : geoData.items;
    for (const entity of entities) places.push({ kind: "geo", entity });
  }

  // Fallback for queries outside the geo index (e.g. non-AR places): OSM.
  if (q && places.length === 0) {
    const nominatimResponse = await fetch(`/api/public/nominatim/search?q=${encodeURIComponent(q)}`).catch(() => null);
    if (nominatimResponse?.ok) {
      const nominatimData = (await nominatimResponse.json()) as NominatimResult[];
      for (const item of nominatimData) places.push({ kind: "nominatim", result: item });
    }
  }

  return { institutions, places };
}

// Entity detail (parents chain + child count); triggers the server-side OSM
// backfill, so a follow-up boundary lookup has osm ids to work with.
export async function fetchGeoByPath(path: string): Promise<GeoEntityDetail | null> {
  try {
    const response = await fetch(`/api/public/geo/by-path?path=${encodeURIComponent(path)}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) return null;
    const data = (await response.json()) as Partial<GeoEntityDetail> | null;
    if (!data || typeof data !== "object" || typeof data.id !== "string" || typeof data.pathPrefix !== "string") {
      return null;
    }
    return data as GeoEntityDetail;
  } catch {
    return null;
  }
}

export async function fetchGeoChildren(
  id: string,
  options?: { level?: string; offset?: number; max?: number }
): Promise<GeoChildrenPage | null> {
  try {
    const params = new URLSearchParams({ id });
    if (options?.level) params.set("level", options.level);
    if (options?.offset) params.set("offset", String(options.offset));
    if (options?.max) params.set("max", String(options.max));
    const response = await fetch(`/api/public/geo/children?${params.toString()}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return null;
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) return null;
    return (await response.json()) as GeoChildrenPage;
  } catch {
    return null;
  }
}

// Region discovery (places only) — the region pages' search.
export async function searchRegionPlaces(query: string): Promise<RegionSearchResult[]> {
  if (!query.trim()) return [];
  return (await searchExplorer(query)).places;
}

export const CIVIC_JURISDICTION_FILTERS = [
  "all",
  "pais",
  "provincia",
  "ciudad-autonoma",
  "municipio",
  "departamento",
  "comuna",
  "localidad",
  "barrio",
] as const;

export type CivicJurisdictionFilter = (typeof CIVIC_JURISDICTION_FILTERS)[number];

export const CIVIC_FISCAL_FILTERS = ["all", "with_fiscal_data", "without_fiscal_data"] as const;

export type CivicFiscalFilter = (typeof CIVIC_FISCAL_FILTERS)[number];

export type CivicSearchFilters = {
  query: string;
  jurisdiction: CivicJurisdictionFilter;
  fiscal: CivicFiscalFilter;
};

export const DEFAULT_CIVIC_SEARCH_FILTERS: CivicSearchFilters = {
  query: "",
  jurisdiction: "all",
  fiscal: "all",
};

export const MUNICIPIOS_INDEX_PATH = "/data/municipios/index.json";

export type CivicSearchable = {
  id: string;
  name: string;
  jurisdictionType: string;
  geoId: string | null;
  haystack: string;
  hasFiscalDataHint: boolean;
};

export type CivicSearchFacets = {
  total: number;
  matched: number;
  jurisdiction: Record<CivicJurisdictionFilter, number>;
  fiscal: Record<CivicFiscalFilter, number>;
};

// The geo layer stores PBA partidos as jurisdictionType "partido" and level
// "departamento". Nación is stored as "nacion". Map both onto the chip keys.
const JURISDICTION_ALIASES: Record<string, CivicJurisdictionFilter> = {
  partido: "departamento",
  nacion: "pais",
};

/** Accent-insensitive, case-insensitive text used by every civic filter. */
export function normalizeCivicText(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export function canonicalJurisdictionType(type: string): string {
  const key = type.trim().toLowerCase();
  return JURISDICTION_ALIASES[key] ?? key;
}

export function parseCivicJurisdictionFilter(value: string | null | undefined): CivicJurisdictionFilter {
  if (!value) return "all";
  const canonical = canonicalJurisdictionType(value);
  return (CIVIC_JURISDICTION_FILTERS as readonly string[]).includes(canonical)
    ? (canonical as CivicJurisdictionFilter)
    : "all";
}

export function parseCivicFiscalFilter(value: string | null | undefined): CivicFiscalFilter {
  if (value === "with_fiscal_data" || value === "without_fiscal_data" || value === "all") return value;
  return "all";
}

export function hasActiveCivicFilters(filters: CivicSearchFilters): boolean {
  return Boolean(filters.query.trim()) || filters.jurisdiction !== "all" || filters.fiscal !== "all";
}

export function civicSearchableFromGeo(entity: GeoEntity): CivicSearchable {
  return {
    id: entity.id,
    name: entity.name,
    jurisdictionType: entity.jurisdictionType,
    geoId: entity.id,
    haystack: normalizeCivicText(
      [entity.name, entity.parentName, entity.provinceName, entity.jurisdictionType, entity.slug].filter(Boolean).join(" "),
    ),
    hasFiscalDataHint: false,
  };
}

export function civicSearchableFromRegionResult(result: RegionSearchResult): CivicSearchable | null {
  if (result.kind === "geo") return civicSearchableFromGeo(result.entity);
  if (result.kind === "place") {
    const place = result.place;
    return {
      id: place.id,
      name: place.name,
      jurisdictionType: place.jurisdictionType,
      geoId: geoIdFromPathPrefix(place.pathPrefix) ?? (place.id.includes(":") ? place.id : null),
      haystack: normalizeCivicText(
        [place.name, place.municipalityName, place.parentSubdivisionName, place.countryName, place.jurisdictionType, place.jurisdictionLabel]
          .filter(Boolean)
          .join(" "),
      ),
      hasFiscalDataHint: false,
    };
  }
  const name = result.result.display_name.split(",")[0]?.trim() ?? result.result.display_name;
  return {
    id: `osm:${result.result.osm_type}-${result.result.osm_id}`,
    name,
    jurisdictionType: "nominatim",
    geoId: null,
    haystack: normalizeCivicText(`${name} ${result.result.display_name}`),
    hasFiscalDataHint: false,
  };
}

/** INDEC geo paths look like `/ar/municipio/060791-tandil`. Postal tenant paths do not carry a geo id. */
export function geoIdFromPathPrefix(pathPrefix: string): string | null {
  const match = pathPrefix.match(/^\/([a-z]{2})\/[a-z-]+\/(\d{5,})-/);
  return match ? `${match[1]}:${match[2]}` : null;
}

export function fiscalGeoIdsFromIndex(index: unknown): Set<string> {
  const ids = new Set<string>();
  if (!index || typeof index !== "object") return ids;
  const municipios = (index as { municipios?: unknown }).municipios;
  if (!Array.isArray(municipios)) return ids;
  for (const row of municipios) {
    if (!row || typeof row !== "object") continue;
    const geoId = (row as { geoId?: unknown }).geoId;
    if (typeof geoId === "string" && geoId.trim()) ids.add(geoId.trim());
  }
  return ids;
}

export function hasPublishedFiscalData(item: CivicSearchable, fiscalIds: ReadonlySet<string>): boolean {
  if (item.hasFiscalDataHint) return true;
  return item.geoId != null && fiscalIds.has(item.geoId);
}

function matchesCivicQuery(item: CivicSearchable, query: string): boolean {
  const needle = normalizeCivicText(query);
  return needle.length === 0 || item.haystack.includes(needle);
}

function matchesCivicJurisdiction(item: CivicSearchable, jurisdiction: CivicJurisdictionFilter): boolean {
  if (item.jurisdictionType === "nominatim") return jurisdiction === "all";
  return jurisdiction === "all" || canonicalJurisdictionType(item.jurisdictionType) === jurisdiction;
}

function matchesCivicFiscal(
  item: CivicSearchable,
  fiscal: CivicFiscalFilter,
  fiscalIds: ReadonlySet<string>,
): boolean {
  if (fiscal === "all") return true;
  const covered = hasPublishedFiscalData(item, fiscalIds);
  return fiscal === "with_fiscal_data" ? covered : !covered;
}

export function civicItemMatchesFilters(
  item: CivicSearchable,
  filters: CivicSearchFilters,
  fiscalIds: ReadonlySet<string>,
): boolean {
  return (
    matchesCivicQuery(item, filters.query) &&
    matchesCivicJurisdiction(item, filters.jurisdiction) &&
    matchesCivicFiscal(item, filters.fiscal, fiscalIds)
  );
}

export function filterCivicItems<T>(
  items: readonly T[],
  filters: CivicSearchFilters,
  fiscalIds: ReadonlySet<string>,
  toSearchable: (item: T) => CivicSearchable = (item) => item as CivicSearchable,
): T[] {
  return items.filter((item) => civicItemMatchesFilters(toSearchable(item), filters, fiscalIds));
}

function emptyJurisdictionCounts(): Record<CivicJurisdictionFilter, number> {
  return {
    all: 0,
    pais: 0,
    provincia: 0,
    "ciudad-autonoma": 0,
    municipio: 0,
    departamento: 0,
    comuna: 0,
    localidad: 0,
    barrio: 0,
  };
}

function emptyFiscalCounts(): Record<CivicFiscalFilter, number> {
  return { all: 0, with_fiscal_data: 0, without_fiscal_data: 0 };
}

export function civicSearchFacets(
  items: readonly CivicSearchable[],
  filters: CivicSearchFilters,
  fiscalIds: ReadonlySet<string>,
): CivicSearchFacets {
  const jurisdiction = emptyJurisdictionCounts();
  const fiscal = emptyFiscalCounts();
  let matched = 0;

  for (const item of items) {
    const queryOk = matchesCivicQuery(item, filters.query);
    if (!queryOk) continue;

    const fiscalOk = matchesCivicFiscal(item, filters.fiscal, fiscalIds);
    if (fiscalOk) {
      jurisdiction.all += 1;
      const canonical = canonicalJurisdictionType(item.jurisdictionType);
      if (canonical in jurisdiction && canonical !== "all") {
        jurisdiction[canonical as Exclude<CivicJurisdictionFilter, "all">] += 1;
      }
    }

    const jurisdictionOk = matchesCivicJurisdiction(item, filters.jurisdiction);
    if (jurisdictionOk) {
      fiscal.all += 1;
      if (hasPublishedFiscalData(item, fiscalIds)) fiscal.with_fiscal_data += 1;
      else fiscal.without_fiscal_data += 1;
    }

    if (fiscalOk && jurisdictionOk) matched += 1;
  }

  return { total: items.length, matched, jurisdiction, fiscal };
}

export function filterRegionSearchResults(
  results: readonly RegionSearchResult[],
  filters: CivicSearchFilters,
  fiscalIds: ReadonlySet<string>,
): RegionSearchResult[] {
  return results.filter((result) => {
    const item = civicSearchableFromRegionResult(result);
    return item != null && civicItemMatchesFilters(item, filters, fiscalIds);
  });
}

export function civicSearchFacetsFromRegionResults(
  results: readonly RegionSearchResult[],
  filters: CivicSearchFilters,
  fiscalIds: ReadonlySet<string>,
): CivicSearchFacets {
  const items = results
    .map(civicSearchableFromRegionResult)
    .filter((item): item is CivicSearchable => item != null);
  return civicSearchFacets(items, filters, fiscalIds);
}

let publishedFiscalGeoIds: Promise<Set<string>> | null = null;

export async function fetchPublishedFiscalGeoIds(): Promise<Set<string>> {
  if (!publishedFiscalGeoIds) {
    publishedFiscalGeoIds = loadPublishedFiscalGeoIds().catch((error: unknown) => {
      publishedFiscalGeoIds = null;
      throw error;
    });
  }
  return publishedFiscalGeoIds;
}

async function loadPublishedFiscalGeoIds(): Promise<Set<string>> {
  const response = await fetch(MUNICIPIOS_INDEX_PATH, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Published fiscal index failed");
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) throw new Error("Published fiscal index failed");
  return fiscalGeoIdsFromIndex(await response.json());
}

export type GeoChildrenLoad = {
  items: GeoEntity[];
  total: number;
  complete: boolean;
};

const GEO_CHILDREN_PAGE_SIZE = 200;
const GEO_CHILDREN_MAX_PAGES = 20;

export async function fetchAllGeoChildren(id: string): Promise<GeoChildrenLoad> {
  const items: GeoEntity[] = [];
  let offset = 0;
  let total = 0;
  for (let pageIndex = 0; pageIndex < GEO_CHILDREN_MAX_PAGES; pageIndex += 1) {
    const page = (await fetchGeoChildren(id, { offset, max: GEO_CHILDREN_PAGE_SIZE }))
      ?? (await fetchGeoChildren(id, { offset, max: GEO_CHILDREN_PAGE_SIZE }));
    if (!page) return { items, total: total || items.length, complete: false };
    items.push(...page.items);
    total = page.total;
    if (page.items.length === 0 || items.length >= total) {
      return { items, total, complete: items.length >= total };
    }
    offset += page.items.length;
  }
  return { items, total, complete: items.length >= total };
}

// Claim an OSM admin boundary as a Ciutatis place (draft tenant instance).
export async function createPlaceFromOsm(
  nominatimResult: NominatimResult
): Promise<{ ok: true; place: PlaceResult } | { ok: false; error: string }> {
  try {
    const response = await fetch("/api/public/places", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(nominatimResult),
    });
    if (response.ok) {
      return { ok: true, place: (await response.json()) as PlaceResult };
    }
    const error = await response.json().catch(() => ({ error: "Failed to create place" }));
    return { ok: false, error: (error as { error?: string }).error ?? "Failed to create place" };
  } catch {
    return { ok: false, error: "Failed to create place" };
  }
}

// Best-effort enrichment of a known place from OpenStreetMap (population,
// coordinates, wiki links). Returns null when Nominatim has nothing.
export async function fetchNominatimEnrichment(
  name: string,
  country: string,
  locale: "en" | "es"
): Promise<NominatimResult | null> {
  try {
    const q = `${name}, ${country}`;
    const response = await fetch(
      `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&addressdetails=1&extratags=1&limit=1`,
      { headers: { "Accept-Language": locale === "es" ? "es" : "en" } }
    );
    if (!response.ok) return null;
    const data = (await response.json()) as NominatimResult[];
    return data.length > 0 ? data[0] : null;
  } catch {
    return null;
  }
}
