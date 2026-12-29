// Schema.org JSON-LD for the public pages. Server-safe: no React, no fetch.
// `serializeJsonLd` is what goes inside <script type="application/ld+json">.

import { geoPath, resolveRoute, routePath, type Locale } from "./routes";
import { getRouteMeta, SITE_NAME, SITE_REPOSITORY, SITE_URL } from "./site-meta";

export type JsonLdNode = {
  "@type": string;
  "@id"?: string;
  [key: string]: unknown;
};

export type JsonLdGraph = {
  "@context": "https://schema.org";
  "@graph": JsonLdNode[];
};

export type JsonLdGeo = {
  name: string;
  jurisdictionType: string;
  pathPrefix: string;
  parents: { name: string }[];
};

const ORG_ID = `${SITE_URL}/#organization`;
const WEBSITE_ID = `${SITE_URL}/#website`;
const SINEQUIX_ID = `${SITE_URL}/#sinequix`;
const MUNICIPIOS_INDEX = `${SITE_URL}/data/municipios/index.json`;
const PBA_LICENSE = "https://creativecommons.org/licenses/by/4.0/";
const ECONOMY_LICENSE = "https://www.datos.gob.ar/";

const ORG_DESCRIPTION: Record<Locale, string> = {
  es: "Plataforma GovOps de código abierto impulsada por IA para instituciones públicas, con datos públicos de Argentina.",
  en: "Open source, AI-powered GovOps platform for public institutions, with public data for Argentina.",
};

const SOFTWARE_DESCRIPTION: Record<Locale, string> = {
  es: "Plataforma GovOps de código abierto: operación institucional, ejecución de IA gobernada, escrutinio público, portal ciudadano y un panel público de la economía argentina.",
  en: "Open source GovOps platform: institutional operations, governed AI execution, public scrutiny, a citizen portal, and a public panel of the Argentine economy.",
};

const HOME_CRUMB: Record<Locale, string> = { es: "Inicio", en: "Home" };
const PORTAL_CRUMB: Record<Locale, string> = { es: "Portal público", en: "Public portal" };
const REQUEST_CRUMB: Record<Locale, string> = { es: "Pedido público", en: "Public request" };

/** JSON for a script tag. `<` is written as `\u003c` so a value cannot close the tag. */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

function absoluteUrl(path: string): string {
  if (path === "/") return SITE_URL;
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

function creator(): JsonLdNode {
  return { "@type": "Organization", "@id": ORG_ID, name: SITE_NAME, url: SITE_URL };
}

function sinequix(): JsonLdNode {
  return {
    "@type": "Organization",
    "@id": SINEQUIX_ID,
    name: "Sinequix",
    url: SITE_REPOSITORY,
  };
}

/** Organization + WebSite of the site. The layout emits this once, on every document. */
export function layoutJsonLd(locale: Locale): JsonLdGraph {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": ORG_ID,
        name: SITE_NAME,
        url: SITE_URL,
        description: ORG_DESCRIPTION[locale],
        sameAs: [SITE_REPOSITORY],
        parentOrganization: sinequix(),
      },
      {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        url: SITE_URL,
        name: SITE_NAME,
        inLanguage: ["es", "en"],
        publisher: { "@id": ORG_ID },
      },
      {
        "@type": "SoftwareApplication",
        name: SITE_NAME,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        url: SITE_URL,
        inLanguage: locale,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        description: SOFTWARE_DESCRIPTION[locale],
      },
    ],
  };
}

function datasetNode(input: {
  id: string;
  name: string;
  description: string;
  locale: Locale;
  url: string;
  license: string;
  variableMeasured: string[];
  distribution: JsonLdNode[];
}): JsonLdNode {
  return {
    "@type": "Dataset",
    "@id": input.id,
    name: input.name,
    description: input.description,
    inLanguage: input.locale,
    url: input.url,
    creator: creator(),
    license: input.license,
    variableMeasured: input.variableMeasured,
    distribution: input.distribution,
  };
}

function economyJsonLd(locale: Locale, path: string): JsonLdGraph {
  const meta = getRouteMeta(locale, "economy");
  const url = absoluteUrl(routePath(locale, "economy"));
  return {
    "@context": "https://schema.org",
    "@graph": [
      datasetNode({
        id: `${url}#dataset`,
        name: meta.title,
        description: meta.description,
        locale,
        url,
        license: ECONOMY_LICENSE,
        variableMeasured:
          locale === "es"
            ? ["Reservas internacionales", "Tipo de cambio", "Inflación", "Deuda pública", "Tasas de interés"]
            : ["International reserves", "Exchange rate", "Inflation", "Public debt", "Interest rates"],
        distribution: [
          { "@type": "DataDownload", encodingFormat: "text/html", contentUrl: url, name: meta.title },
          {
            "@type": "DataDownload",
            encodingFormat: "application/json",
            contentUrl: `${SITE_URL}/api/economy/panel`,
            name: locale === "es" ? "Snapshot del panel de economía" : "Economy panel snapshot",
          },
        ],
      }),
    ],
  };
}

function municipiosCatalogJsonLd(locale: Locale, path: string, ranking: boolean): JsonLdGraph {
  const name =
    locale === "es"
      ? ranking
        ? "Ranking de los municipios de Buenos Aires"
        : "Catálogo de municipios y jurisdicciones de Argentina"
      : ranking
        ? "Ranking of the municipios of Buenos Aires"
        : "Catalog of Argentina municipios and jurisdictions";
  const description =
    locale === "es"
      ? ranking
        ? "Ranking interactivo de los 135 municipios de la provincia de Buenos Aires: población, transferencias provinciales, tributos descentralizados, autonomía fiscal y montos por habitante."
        : "Catálogo público de provincias, municipios y localidades de Argentina, con las finanzas publicadas de los municipios bonaerenses."
      : ranking
        ? "Interactive ranking of the 135 municipios of Buenos Aires province: population, provincial transfers, decentralized taxes, fiscal autonomy, and amounts per inhabitant."
        : "Public catalog of Argentina's provinces, municipios, and localities, with the published finances of the Buenos Aires municipios.";
  return {
    "@context": "https://schema.org",
    "@graph": [
      datasetNode({
        id: `${absoluteUrl(path)}#dataset`,
        name,
        description,
        locale,
        url: absoluteUrl(path),
        license: PBA_LICENSE,
        variableMeasured:
          locale === "es"
            ? ["Población", "Transferencias provinciales", "Tributos descentralizados", "Autonomía fiscal", "Monto por habitante"]
            : ["Population", "Provincial transfers", "Decentralized taxes", "Fiscal autonomy", "Amount per inhabitant"],
        distribution: [
          { "@type": "DataDownload", encodingFormat: "text/html", contentUrl: absoluteUrl(path), name },
          {
            "@type": "DataDownload",
            encodingFormat: "application/json",
            contentUrl: MUNICIPIOS_INDEX,
            name: locale === "es" ? "Índice de municipios de Buenos Aires" : "Buenos Aires municipios index",
          },
        ],
      }),
    ],
  };
}

function titleFromSlug(slug: string): string {
  const rest = slug.replace(/^\d+-/, "");
  return rest
    .split("-")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function breadcrumbList(items: Array<{ name: string; path: string }>): JsonLdNode {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

function municipioJsonLd(locale: Locale, regionPath: string, geo?: JsonLdGeo | null): JsonLdGraph {
  const slug = regionPath.split("/").filter(Boolean).at(-1) ?? "";
  const name = geo?.name?.trim() || titleFromSlug(slug) || slug;
  const canonicalRegion = geo?.pathPrefix || regionPath;
  const pagePath = geoPath(locale, canonicalRegion);
  const parents = geo?.parents?.length ? geo.parents : [{ name: "Argentina" }, { name: "Buenos Aires" }];
  const crumbs: Array<{ name: string; path: string }> = [{ name: HOME_CRUMB[locale], path: routePath(locale, "home") }];
  if (parents.some((parent) => /argentina/i.test(parent.name)) || regionPath.startsWith("/ar/")) {
    crumbs.push({ name: "Argentina", path: geoPath(locale, "/ar") });
  }
  if (parents.some((parent) => /buenos aires/i.test(parent.name)) || regionPath.startsWith("/ar/municipio/")) {
    crumbs.push({ name: "Buenos Aires", path: geoPath(locale, "/ar/provincia/buenos-aires") });
  }
  crumbs.push({ name, path: pagePath });
  const province = parents.find((parent) => /buenos aires/i.test(parent.name))?.name ?? parents.at(-1)?.name ?? "Argentina";
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "GovernmentOrganization",
        "@id": `${absoluteUrl(pagePath)}#organization`,
        name,
        url: absoluteUrl(pagePath),
        inLanguage: locale,
        areaServed: province,
      },
      breadcrumbList(crumbs),
    ],
  };
}

function portalJsonLd(locale: Locale, path: string): JsonLdGraph {
  const meta = getRouteMeta(locale, "portal");
  const portal = routePath(locale, "portal");
  const state = resolveRoute(path);
  const request = Boolean(state.portalPublicId) || /\/(?:requests|solicitudes|pedidos)\/[^/]+$/.test(path);
  const crumbs = [
    { name: HOME_CRUMB[locale], path: routePath(locale, "home") },
    { name: PORTAL_CRUMB[locale], path: portal },
  ];
  if (state.portalSlug) crumbs.push({ name: state.portalSlug, path: `${portal}/${state.portalSlug}` });
  if (request) crumbs.push({ name: REQUEST_CRUMB[locale], path });
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${absoluteUrl(path)}#webpage`,
        name: request ? REQUEST_CRUMB[locale] : meta.title,
        description: meta.description,
        url: absoluteUrl(path),
        inLanguage: locale,
        isPartOf: { "@id": WEBSITE_ID },
      },
      breadcrumbList(crumbs),
    ],
  };
}

function normalizePath(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

function isMunicipioPath(regionPath: string): boolean {
  return /^\/[a-z]{2}\/municipio\/[a-z0-9-]+$/.test(regionPath);
}

function isPbaRankingPath(regionPath: string): boolean {
  return regionPath === "/ar/provincia/buenos-aires";
}

/**
 * Page-specific JSON-LD. Home returns null: the layout already emits Organization and WebSite.
 * Share panels of the economy (`/p/<id>`) stay unmarked; they are not indexed.
 */
export function pageJsonLd(path: string, options?: { geo?: JsonLdGeo | null }): JsonLdGraph | null {
  const normalized = normalizePath(path);
  // Aliases that redirect still describe the same page when a crawler reads them.
  if (normalized === "/economia") return economyJsonLd("es", "/es/economia");

  const state = resolveRoute(normalized);
  if (state.route === "home") return null;
  if (state.route === "economy") {
    if (/\/p\/[^/]+$/.test(normalized) || normalized.endsWith("/embed")) return null;
    return economyJsonLd(state.locale, normalized);
  }
  if (state.route === "portal") return portalJsonLd(state.locale, normalized);
  if (state.route === "argentina") return municipiosCatalogJsonLd(state.locale, normalized === "/en/ar" ? "/en/ar" : "/ar", false);
  if (state.route === "region" && state.regionPath) {
    if (isPbaRankingPath(state.regionPath)) return municipiosCatalogJsonLd(state.locale, geoPath(state.locale, state.regionPath), true);
    if (isMunicipioPath(state.regionPath)) return municipioJsonLd(state.locale, state.regionPath, options?.geo);
  }
  return null;
}

/** Layout graph plus the page graph, with each @id kept once. */
export function jsonLdForPath(path: string, options?: { geo?: JsonLdGeo | null }): JsonLdGraph {
  const locale = resolveRoute(normalizePath(path) === "/economia" ? "/es/economia" : normalizePath(path)).locale;
  const layout = layoutJsonLd(locale);
  const page = pageJsonLd(path, options);
  if (!page) return layout;
  const seen = new Set(layout["@graph"].map((node) => node["@id"]).filter((id): id is string => Boolean(id)));
  const extra = page["@graph"].filter((node) => !node["@id"] || !seen.has(node["@id"]));
  return { "@context": "https://schema.org", "@graph": [...layout["@graph"], ...extra] };
}
