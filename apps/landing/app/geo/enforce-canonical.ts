import { notFound, permanentRedirect } from "next/navigation";
import { decideGeoCanonical, type GeoSearchParams } from "../../lib/geo-canonical";
import { lookupGeoEntity, lookupResultForCanonical } from "../../lib/geo-lookup";
import { resolveRoute } from "../../lib/routes";

export async function enforceCanonicalGeoRoute(path: string, searchParams?: GeoSearchParams): Promise<void> {
  const state = resolveRoute(path);
  if (state.route !== "region" || !state.regionPath) return;
  const lookup = await lookupGeoEntity(state.regionPath);
  const decision = decideGeoCanonical({
    requestPath: path,
    lookup: lookupResultForCanonical(lookup),
    searchParams,
  });
  if (decision.kind === "redirect") permanentRedirect(decision.location);
  if (decision.kind === "not-found") notFound();
}
