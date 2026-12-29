import { geoPath, isRegionPath, resolveRoute, type Locale } from "./routes";

export type GeoSearchParams = Record<string, string | string[] | undefined>;

export type GeoLookupResult =
  | { status: "found"; pathPrefix: string }
  | { status: "missing" }
  | { status: "unavailable" };

export type GeoCanonicalDecision =
  | { kind: "skip" }
  | { kind: "ok"; canonicalPath: string }
  | { kind: "redirect"; location: string; status: 308 }
  | { kind: "not-found" };

const INDEC_GEO_PATH = /^\/ar\/[a-z-]+\/(\d+)(?:-|$)/;

export function geoIndecCode(regionPath: string): string | null {
  const match = INDEC_GEO_PATH.exec(regionPath);
  return match?.[1] ?? null;
}

export function isArgentineGeoEntityPath(regionPath: string): boolean {
  return regionPath.startsWith("/ar/") && isRegionPath(regionPath);
}

export function serializeGeoSearch(searchParams?: GeoSearchParams | URLSearchParams | string | null): string {
  if (!searchParams) return "";
  if (typeof searchParams === "string") {
    const trimmed = searchParams.startsWith("?") ? searchParams.slice(1) : searchParams;
    return trimmed ? `?${trimmed}` : "";
  }
  const params = searchParams instanceof URLSearchParams ? new URLSearchParams(searchParams) : new URLSearchParams();
  if (!(searchParams instanceof URLSearchParams)) {
    for (const [key, value] of Object.entries(searchParams)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const item of value) params.append(key, item);
      } else {
        params.set(key, value);
      }
    }
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function canonicalGeoLocation(locale: Locale, pathPrefix: string, search = ""): string {
  return `${geoPath(locale, pathPrefix)}${search}`;
}

export function decideGeoCanonical(input: {
  requestPath: string;
  lookup: GeoLookupResult;
  searchParams?: GeoSearchParams | URLSearchParams | string | null;
}): GeoCanonicalDecision {
  const state = resolveRoute(input.requestPath);
  if (state.route !== "region" || !state.regionPath) return { kind: "skip" };

  const search = serializeGeoSearch(input.searchParams);
  const requested = geoPath(state.locale, state.regionPath);

  if (input.lookup.status === "unavailable") {
    return { kind: "ok", canonicalPath: requested };
  }

  if (input.lookup.status === "missing") {
    if (isArgentineGeoEntityPath(state.regionPath)) return { kind: "not-found" };
    return { kind: "ok", canonicalPath: requested };
  }

  const canonicalPath = geoPath(state.locale, input.lookup.pathPrefix);
  if (canonicalPath !== requested) {
    return { kind: "redirect", location: `${canonicalPath}${search}`, status: 308 };
  }
  return { kind: "ok", canonicalPath };
}

export function utcDateFromTimestamp(value: number): string | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const millis = value < 1e12 ? value * 1000 : value;
  const date = new Date(millis);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 10);
}

export function geoSitemapLastmod(input: {
  entityUpdatedAt?: number | null;
  datasetUpdatedAt?: string | null;
}): string {
  const entityDate =
    typeof input.entityUpdatedAt === "number" ? utcDateFromTimestamp(input.entityUpdatedAt) : null;
  const datasetDate =
    typeof input.datasetUpdatedAt === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.datasetUpdatedAt)
      ? input.datasetUpdatedAt
      : null;
  if (entityDate && datasetDate) return entityDate > datasetDate ? entityDate : datasetDate;
  return entityDate ?? datasetDate ?? "";
}

export function buildGeoSitemapXml(
  rows: Array<{ pathPrefix: string; updatedAt: number }>,
  datasetUpdatedAt: string | null,
  origin = "https://ciutatis.com",
): string {
  const urls = rows
    .map((row) => {
      const lastmod = geoSitemapLastmod({ entityUpdatedAt: row.updatedAt, datasetUpdatedAt });
      const lastmodTag = lastmod ? `<lastmod>${lastmod}</lastmod>` : "";
      return `<url><loc>${origin}${row.pathPrefix}</loc>${lastmodTag}</url>`;
    })
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}
