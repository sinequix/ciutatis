import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PublicApp from "./PublicApp";
import { isPublicPath, resolveRoute, type Locale } from "../lib/routes";
import { jurisdictionLabel } from "../lib/geo-labels";
import { fetchInstitution, fetchPublicRequest } from "../lib/institution-portal";
import { pageJsonLd, serializeJsonLd, type JsonLdGeo } from "../lib/json-ld";
import { buildMetadata, fallbackGeoMetadata, geoMetadata, institutionMetadata, requestMetadata } from "../lib/site-meta";

export function pathFromSlug(slug?: string[]): string {
  return `/${(slug ?? []).join("/")}`;
}

export function pathFromPrefixedSlug(prefix: string, slug?: string[]): string {
  return slug?.length ? `${prefix}/${slug.join("/")}` : prefix;
}

// Entity metadata from the geo reference layer, fetched server-side (region
// pages render dynamically on the worker; the two SSG samples fetch at build).
async function loadGeoEntity(path: string): Promise<(JsonLdGeo & { childCount: number }) | null> {
  try {
    const base = process.env.API_INTERNAL_BASE || "https://admin.ciutatis.com";
    const response = await fetch(`${base}/api/public/geo/by-path?path=${encodeURIComponent(path)}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const entity = (await response.json()) as JsonLdGeo & { childCount?: number };
    if (!entity || typeof entity.name !== "string" || typeof entity.pathPrefix !== "string") return null;
    return {
      name: entity.name,
      jurisdictionType: entity.jurisdictionType,
      pathPrefix: entity.pathPrefix,
      parents: Array.isArray(entity.parents) ? entity.parents : [],
      childCount: typeof entity.childCount === "number" ? entity.childCount : 0,
    };
  } catch {
    return null;
  }
}

async function loadGeoMetadata(path: string, locale: Locale): Promise<Metadata | null> {
  const entity = await loadGeoEntity(path);
  if (!entity) return null;
  const kind = jurisdictionLabel(locale, entity.jurisdictionType).toLowerCase();
  // Id-based aliases canonicalize to the entity's real path.
  return geoMetadata(locale, path, entity, kind);
}

export async function publicPageMetadata(path: string): Promise<Metadata> {
  if (!isPublicPath(path)) notFound();
  const state = resolveRoute(path);
  if (state.route === "region") {
    const geo = state.regionPath ? await loadGeoMetadata(state.regionPath, state.locale) : null;
    if (geo) return geo;
    return fallbackGeoMetadata(state.locale, state.regionPath);
  }
  if (state.route === "portal" && state.portalSlug && state.portalPublicId) {
    const lookup = await fetchPublicRequest(state.portalPublicId, {
      slug: state.portalSlug,
      base: process.env.API_INTERNAL_BASE || "https://admin.ciutatis.com",
      signal: AbortSignal.timeout(4000),
    });
    return requestMetadata(state.locale, state.portalSlug, state.portalPublicId, lookup);
  }
  if (state.route === "portal" && state.portalSlug) {
    // The portal of an institution is read on the server for its name. One that is missing is still a page,
    // with status 200, that says so, and is kept out of the index. A failure of ours says nothing of it.
    const lookup = await fetchInstitution(state.portalSlug, {
      base: process.env.API_INTERNAL_BASE || "https://admin.ciutatis.com",
      signal: AbortSignal.timeout(4000),
    });
    return institutionMetadata(state.locale, state.portalSlug, lookup);
  }
  // Non-indexable routes (e.g. account) get robots noindex via the registry.
  return buildMetadata(state.locale, state.route);
}

export async function PublicPage({ path, locale }: { path: string; locale: Locale }) {
  if (!isPublicPath(path)) notFound();
  const state = resolveRoute(path);
  if (state.locale !== locale) notFound();
  const geo =
    state.route === "region" && state.regionPath && /\/municipio\//.test(state.regionPath)
      ? await loadGeoEntity(state.regionPath)
      : null;
  const graph = pageJsonLd(path, { geo });
  return (
    <>
      {graph ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(graph) }} /> : null}
      <PublicApp initialRouteState={state} />
    </>
  );
}
