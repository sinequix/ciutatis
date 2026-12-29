import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PublicApp from "./PublicApp";
import { enforceCanonicalGeoRoute } from "./geo/enforce-canonical";
import { isPublicPath, resolveRoute, type Locale } from "../lib/routes";
import { jurisdictionLabel } from "../lib/geo-labels";
import { lookupGeoEntity } from "../lib/geo-lookup";
import { fetchInstitution, fetchPublicRequest } from "../lib/institution-portal";
import { pageJsonLd, serializeJsonLd, type JsonLdGeo } from "../lib/json-ld";
import { buildMetadata, fallbackGeoMetadata, geoMetadata, institutionMetadata, requestMetadata } from "../lib/site-meta";
import type { GeoSearchParams } from "../lib/geo-canonical";

export function pathFromSlug(slug?: string[]): string {
  return `/${(slug ?? []).join("/")}`;
}

export function pathFromPrefixedSlug(prefix: string, slug?: string[]): string {
  return slug?.length ? `${prefix}/${slug.join("/")}` : prefix;
}

// Entity metadata from the geo reference layer, fetched server-side (region
// pages render dynamically on the worker; the two SSG samples fetch at build).
async function loadGeoMetadata(path: string, locale: Locale): Promise<Metadata | null> {
  const lookup = await lookupGeoEntity(path);
  if (lookup.status !== "found") return null;
  const kind = jurisdictionLabel(locale, lookup.entity.jurisdictionType).toLowerCase();
  // Id-based aliases canonicalize to the entity's real path.
  return geoMetadata(locale, path, lookup.entity, kind);
}

export async function publicPageMetadata(path: string, searchParams?: GeoSearchParams): Promise<Metadata> {
  if (!isPublicPath(path)) notFound();
  await enforceCanonicalGeoRoute(path, searchParams);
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

export async function PublicPage({
  path,
  locale,
  searchParams,
}: {
  path: string;
  locale: Locale;
  searchParams?: GeoSearchParams;
}) {
  if (!isPublicPath(path)) notFound();
  const state = resolveRoute(path);
  if (state.locale !== locale) notFound();
  await enforceCanonicalGeoRoute(path, searchParams);
  const lookup =
    state.route === "region" && state.regionPath && /\/municipio\//.test(state.regionPath)
      ? await lookupGeoEntity(state.regionPath)
      : null;
  const geo: (JsonLdGeo & { childCount: number }) | null = lookup?.status === "found" ? lookup.entity : null;
  const graph = pageJsonLd(path, { geo });
  return (
    <>
      {graph ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(graph) }} /> : null}
      <PublicApp initialRouteState={state} />
    </>
  );
}
