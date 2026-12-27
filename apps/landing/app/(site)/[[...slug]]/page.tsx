import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PublicApp from "../../PublicApp";
import { allLocalizedPaths, geoPath, isPublicPath, resolveRoute, type Locale } from "../../../lib/routes";
import { jurisdictionLabel } from "../../../lib/geo-labels";
import { fetchInstitution } from "../../../lib/institution-portal";
import { buildMetadata, institutionMetadata, SITE_NAME } from "../../../lib/site-meta";

function slugFor(path: string): string[] {
  return path.split("/").filter(Boolean);
}

// SSG params: every localized path + /en alias from the route registry, plus a
// couple of representative region pages.
const staticSlugs: string[][] = [
  ...allLocalizedPaths().map(slugFor),
  ["ar", "municipio", "7000-tandil"],
  ["us", "municipio", "new-york"],
];

export function generateStaticParams() {
  return staticSlugs.map((slug) => ({ slug }));
}

// Entity metadata from the geo reference layer, fetched server-side (region
// pages render dynamically on the worker; the two SSG samples fetch at build).
async function geoMetadata(path: string, locale: Locale): Promise<Metadata | null> {
  try {
    const base = process.env.API_INTERNAL_BASE || "https://admin.ciutatis.com";
    const response = await fetch(`${base}/api/public/geo/by-path?path=${encodeURIComponent(path)}`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const entity = (await response.json()) as {
      name: string;
      jurisdictionType: string;
      pathPrefix: string;
      parents: { name: string }[];
      childCount: number;
    };
    const chain = [...entity.parents.map((p) => p.name)].reverse().join(", ");
    const kind = jurisdictionLabel(locale, entity.jurisdictionType).toLowerCase();
    return {
      title: `${entity.name} — ${kind}${chain ? ` (${chain})` : ""}`,
      description:
        locale === "es"
          ? `${entity.name} en el mapa cívico de Ciutatis: límites administrativos, jerarquía${
              entity.childCount > 0 ? `, ${entity.childCount} territorios contenidos` : ""
            }, pedidos públicos y datos cívicos abiertos.`
          : `${entity.name} on the Ciutatis civic map: administrative boundaries, hierarchy${
              entity.childCount > 0 ? `, ${entity.childCount} contained territories` : ""
            }, public requests and open civic data.`,
      // Id-based aliases canonicalize to the entity's real path.
      alternates: geoAlternates(locale, entity.pathPrefix || path),
    };
  } catch {
    return null;
  }
}

/** A map page is Spanish at its own address and English under /en: each is canonical in its language. */
function geoAlternates(locale: Locale, path: string): Metadata["alternates"] {
  return { canonical: geoPath(locale, path), languages: { es: path, en: geoPath("en", path), "x-default": path } };
}

export async function generateMetadata({ params }: { params: Promise<{ slug?: string[] }> }): Promise<Metadata> {
  const { slug } = await params;
  const path = `/${(slug ?? []).join("/")}`;
  if (!isPublicPath(path)) notFound();
  const state = resolveRoute(path);
  if (state.route === "region") {
    const geo = state.regionPath ? await geoMetadata(state.regionPath, state.locale) : null;
    if (geo) return geo;
    return {
      title: state.locale === "es" ? `Institución pública y lugar — ${SITE_NAME}` : `Public institution & place — ${SITE_NAME}`,
      description:
        state.locale === "es"
          ? "Explorá una institución pública o un lugar en Ciutatis: reclamo, pedidos públicos y datos cívicos."
          : "Explore a public institution or place on Ciutatis: claim, public requests, and civic data.",
      alternates: state.regionPath ? geoAlternates(state.locale, state.regionPath) : undefined,
    };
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

export default async function PublicCatchAllPage({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params;
  const path = `/${(slug ?? []).join("/")}`;
  if (!isPublicPath(path)) notFound();
  return <PublicApp initialRouteState={resolveRoute(path)} />;
}
