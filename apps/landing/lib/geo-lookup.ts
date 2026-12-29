import { cache } from "react";
import type { JsonLdGeo } from "./json-ld";
import type { GeoLookupResult } from "./geo-canonical";

export type GeoEntityPayload = JsonLdGeo & { childCount: number };

export type GeoEntityLookup =
  | { status: "found"; entity: GeoEntityPayload }
  | { status: "missing" }
  | { status: "unavailable" };

function apiBase(): string {
  return process.env.API_INTERNAL_BASE || "https://admin.ciutatis.com";
}

export const lookupGeoEntity = cache(async (path: string): Promise<GeoEntityLookup> => {
  try {
    const response = await fetch(`${apiBase()}/api/public/geo/by-path?path=${encodeURIComponent(path)}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (response.status === 404) return { status: "missing" };
    if (!response.ok) return { status: "unavailable" };
    const entity = (await response.json()) as JsonLdGeo & { childCount?: number };
    if (!entity || typeof entity.name !== "string" || typeof entity.pathPrefix !== "string") {
      return { status: "unavailable" };
    }
    return {
      status: "found",
      entity: {
        name: entity.name,
        jurisdictionType: entity.jurisdictionType,
        pathPrefix: entity.pathPrefix,
        parents: Array.isArray(entity.parents) ? entity.parents : [],
        childCount: typeof entity.childCount === "number" ? entity.childCount : 0,
      },
    };
  } catch {
    return { status: "unavailable" };
  }
});

export function lookupResultForCanonical(lookup: GeoEntityLookup): GeoLookupResult {
  if (lookup.status === "found") return { status: "found", pathPrefix: lookup.entity.pathPrefix };
  return lookup;
}
