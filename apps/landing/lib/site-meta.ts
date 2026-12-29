import type { Metadata } from "next";
import {
  OG_IMAGE_HEIGHT,
  OG_IMAGE_WIDTH,
  ogCardForPath,
  ogCardForRoute,
  ogFallbackImageUrl,
  ogImageUrl,
  type OgCard,
} from "./og-image";
import { CONTENT_ROUTES, ROUTE_PATHS, geoPath, isIndexableRoute, portalPath, portalRequestPath, routePath, type Locale, type PublicRoute } from "./routes";

export const SITE_URL = "https://ciutatis.com";
export const SITE_NAME = "Ciutatis";
export const SITE_REPOSITORY = "https://github.com/sinequix/ciutatis";

/** The locale a network is told. The Spanish of the site is the one of Argentina. */
export const OG_LOCALE: Record<Locale, string> = { es: "es_AR", en: "en_US" };

type Meta = { title: string; description: string };

// Per-route SEO copy. Kept server-safe (no client deps) so generateMetadata can
// read it. Descriptions describe what EXISTS today; roadmap stays out of meta.
export const ROUTE_META: Record<Exclude<PublicRoute, "region">, Record<Locale, Meta>> = {
  home: {
    en: {
      title: "Open source GovOps platform and public data for Argentina",
      description:
        "Ciutatis is the open source, AI-powered GovOps platform for public institutions, with a public layer for citizens: a panel of the Argentine economy built from published series, municipal finances, a civic map, and a portal to work with your government.",
    },
    es: {
      title: "Plataforma GovOps de código abierto y datos públicos de Argentina",
      description:
        "Ciutatis es la plataforma GovOps de código abierto impulsada por IA para instituciones públicas, con una capa pública para la ciudadanía: un panel de la economía argentina armado con series publicadas, las finanzas de los municipios, el mapa cívico y un portal para trabajar con tu gobierno.",
    },
  },
  govops: {
    en: {
      title: "GovOps — operate, govern, and automate public institutions",
      description:
        "Ciutatis GovOps: institutional work control, approvals and budgets, governed AI agents, operating principles, feature inventory, and how the model works end to end for public institutions.",
    },
    es: {
      title: "GovOps — operá, goberná y automatizá instituciones públicas",
      description:
        "GovOps de Ciutatis: control del trabajo institucional, aprobaciones y presupuestos, agentes de IA gobernados, principios operativos, funcionalidades y cómo funciona el modelo de extremo a extremo.",
    },
  },
  scrutiny: {
    en: {
      title: "Public Scrutiny — explore public government data",
      description:
        "A public data explorer for civic accountability: search institutions and places, inspect public requests, and follow institutional activity. Read-only and separate from internal operations.",
    },
    es: {
      title: "Escrutinio Público — explorá datos públicos del gobierno",
      description:
        "Un explorador de datos públicos para la rendición de cuentas: buscá instituciones y lugares, inspeccioná pedidos públicos y seguí la actividad institucional. Solo lectura, separado de la operación interna.",
    },
  },
  explore: {
    en: {
      title: "Explore — civic map of institutions and places",
      description:
        "Search cities, municipalities, and public institutions on an interactive OpenStreetMap view: see administrative boundaries, what's already on Ciutatis, and claim places that aren't yet.",
    },
    es: {
      title: "Explorá — mapa cívico de instituciones y lugares",
      description:
        "Buscá ciudades, municipios e instituciones públicas en un mapa interactivo de OpenStreetMap: mirá límites administrativos, qué ya está en Ciutatis y reclamá los lugares que faltan.",
    },
  },
  portal: {
    en: {
      title: "Public Portal — work with your government",
      description:
        "The citizen entry point: find your institution, submit and track public requests, and claim or work with your government online.",
    },
    es: {
      title: "Portal Público — trabajá con tu gobierno",
      description:
        "El punto de entrada ciudadano: encontrá tu institución, enviá y seguí pedidos públicos, y reclamá o trabajá con tu gobierno en línea.",
    },
  },
  collaborate: {
    en: {
      title: "Collaborate — contribute public documents",
      description:
        "Drop a public government document and Ciutatis checks whether we already have it, then parses and processes new ones — extracting agencies, money, dates, and ordinances into searchable, grounded data.",
    },
    es: {
      title: "Colaborá — aportá documentos públicos",
      description:
        "Subí un documento público del gobierno y Ciutatis verifica si ya lo tenemos; los nuevos se analizan y procesan — extrayendo organismos, montos, fechas y ordenanzas en datos buscables y verificables.",
    },
  },
  argentina: {
    en: {
      title: "Argentina — civic map of provinces, municipios and localities",
      description:
        "Browse Argentina's complete administrative topography on Ciutatis: 24 provinces, 529 departamentos, 2,082 municipios and 4,037 localities — searchable, mapped, and ready to claim.",
    },
    es: {
      title: "Argentina — mapa cívico de provincias, municipios y localidades",
      description:
        "Explorá la topografía administrativa completa de Argentina en Ciutatis: 24 provincias, 529 departamentos, 2.082 municipios y 4.037 localidades — buscables, mapeadas y listas para reclamar.",
    },
  },
  economy: {
    en: {
      title: "Economy — published Argentine series, with the definition beside the number",
      description:
        "A public panel of BCRA, datos.gob.ar, IMF, World Bank, and SSPM series, in views that go from reserves to debt. Alternative definitions sit side by side, a guide answers questions about them, and you can build, save, and share your own panel. Missing series stay blank.",
    },
    es: {
      title: "Economía — series argentinas publicadas, con la definición al lado del número",
      description:
        "Un panel público de series del BCRA, datos.gob.ar, el FMI, el Banco Mundial y la SSPM, en vistas que van de las reservas a la deuda. Las definiciones alternativas quedan lado a lado, una guía responde preguntas sobre ellas, y podés armar, guardar y compartir tu propio panel. Lo que no está publicado queda en blanco.",
    },
  },
  account: {
    en: {
      title: "Your account",
      description:
        "Sign in or create a free citizen account to track the public requests you submit and the documents you contribute to Ciutatis.",
    },
    es: {
      title: "Tu cuenta",
      description:
        "Ingresá o creá una cuenta ciudadana gratuita para seguir los pedidos públicos que enviás y los documentos que aportás a Ciutatis.",
    },
  },
};

export function getRouteMeta(locale: Locale, route: Exclude<PublicRoute, "region">): Meta {
  return ROUTE_META[route][locale];
}

function socialImages(card: OgCard): NonNullable<NonNullable<Metadata["openGraph"]>["images"]> {
  return [
    {
      url: ogImageUrl(card),
      width: OG_IMAGE_WIDTH,
      height: OG_IMAGE_HEIGHT,
      alt: card.title,
      type: "image/png",
    },
    {
      url: ogFallbackImageUrl(),
      width: OG_IMAGE_WIDTH,
      height: OG_IMAGE_HEIGHT,
      alt: SITE_NAME,
      type: "image/png",
    },
  ];
}

function socialFields(card: OgCard): Pick<Metadata, "openGraph" | "twitter"> {
  const images = socialImages(card);
  return {
    openGraph: { images },
    twitter: {
      card: "summary_large_image",
      images: [ogImageUrl(card), ogFallbackImageUrl()],
    },
  };
}

// Build Next Metadata for a route: localized title/description, canonical,
// hreflang alternates (en/es + x-default), Open Graph/Twitter, and robots
// noindex for non-indexable app pages (single source: the route registry).
export function buildMetadata(locale: Locale, route: Exclude<PublicRoute, "region">): Metadata {
  const meta = getRouteMeta(locale, route);
  const canonical = routePath(locale, route);
  const enPath = ROUTE_PATHS[route].en;
  const esPath = ROUTE_PATHS[route].es;
  return {
    ...(isIndexableRoute(route) ? {} : { robots: { index: false, follow: false } }),
    title: meta.title,
    description: meta.description,
    alternates: {
      canonical,
      languages: {
        en: enPath,
        es: esPath,
        // Spanish is the language of the site for whoever asks for neither.
        "x-default": esPath,
      },
    },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      url: `${SITE_URL}${canonical}`,
      title: meta.title,
      description: meta.description,
      locale: OG_LOCALE[locale],
      images: socialImages(ogCardForRoute(locale, route, meta.title, meta.description)),
    },
    twitter: {
      card: "summary_large_image",
      title: meta.title,
      description: meta.description,
      images: [ogImageUrl(ogCardForRoute(locale, route, meta.title, meta.description)), ogFallbackImageUrl()],
    },
  };
}

/**
 * The portal of one institution, from what the API said of it. One that does not exist is not for an index.
 * One that could not be read may well exist: its page has a generic title and says nothing to an index.
 * Each language is canonical at its own address.
 */
export function institutionMetadata(
  locale: Locale,
  slug: string,
  lookup: { status: "found"; institution: { name: string; description: string | null } } | { status: "missing" } | { status: "failed" },
): Metadata {
  const canonical = portalPath(locale, slug);
  const alternates = {
    canonical,
    languages: { en: portalPath("en", slug), es: portalPath("es", slug), "x-default": portalPath("es", slug) },
  };
  if (lookup.status !== "found") {
    const title = locale === "es" ? "Portal público de una institución" : "Public portal of an institution";
    const description =
      locale === "es"
        ? "Portal público de una institución en Ciutatis."
        : "Public portal of an institution on Ciutatis.";
    const social = socialFields(ogCardForPath(canonical, title, description));
    return {
      ...(lookup.status === "missing" ? { robots: { index: false, follow: false } } : {}),
      title,
      description,
      alternates,
      openGraph: {
        type: "website",
        siteName: SITE_NAME,
        url: `${SITE_URL}${canonical}`,
        title,
        description,
        locale: OG_LOCALE[locale],
        images: social.openGraph?.images,
      },
      twitter: { card: "summary_large_image", title, description, images: social.twitter?.images },
    };
  }
  const institution = lookup.institution;
  const title = locale === "es" ? `${institution.name} — portal público` : `${institution.name} — public portal`;
  const about = institution.description?.replace(/\s+/g, " ").trim();
  const lead =
    locale === "es"
      ? `Portal público de ${institution.name} en Ciutatis: los pedidos públicos que recibió y en qué estado está cada uno.`
      : `Public portal of ${institution.name} on Ciutatis: the public requests it has received and the status of each one.`;
  const description = about ? `${lead} ${about.length > 160 ? `${about.slice(0, 159).trimEnd()}…` : about}` : lead;
  return {
    title,
    description,
    alternates,
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      url: `${SITE_URL}${canonical}`,
      title,
      description,
      locale: OG_LOCALE[locale],
      images: socialImages(ogCardForPath(canonical, title, description)),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl(ogCardForPath(canonical, title, description)), ogFallbackImageUrl()],
    },
  };
}

/** The tracking page of one public request. A missing request is kept out of the index. */
export function requestMetadata(
  locale: Locale,
  slug: string,
  publicId: string,
  lookup:
    | { status: "found"; request: { publicTitle: string; publicSummary: string; institutionName: string } }
    | { status: "missing" }
    | { status: "failed" },
): Metadata {
  const canonical = portalRequestPath(locale, slug, publicId);
  const alternates = {
    canonical,
    languages: {
      en: portalRequestPath("en", slug, publicId),
      es: portalRequestPath("es", slug, publicId),
      "x-default": portalRequestPath("es", slug, publicId),
    },
  };
  if (lookup.status !== "found") {
    const title = locale === "es" ? "Seguimiento de un pedido público" : "Tracking of a public request";
    const description =
      locale === "es" ? "Seguimiento de un pedido público en Ciutatis." : "Tracking of a public request on Ciutatis.";
    const social = socialFields(ogCardForPath(canonical, title, description));
    return {
      ...(lookup.status === "missing" ? { robots: { index: false, follow: false } } : {}),
      title,
      description,
      alternates,
      openGraph: {
        type: "website",
        siteName: SITE_NAME,
        url: `${SITE_URL}${canonical}`,
        title,
        description,
        locale: OG_LOCALE[locale],
        images: social.openGraph?.images,
      },
      twitter: { card: "summary_large_image", title, description, images: social.twitter?.images },
    };
  }
  const request = lookup.request;
  const title =
    locale === "es"
      ? `${request.publicTitle} — ${request.institutionName}`
      : `${request.publicTitle} — ${request.institutionName}`;
  const description = request.publicSummary.replace(/\s+/g, " ").trim() || title;
  return {
    title,
    description,
    alternates,
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      url: `${SITE_URL}${canonical}`,
      title,
      description,
      locale: OG_LOCALE[locale],
      images: socialImages(ogCardForPath(canonical, title, description)),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl(ogCardForPath(canonical, title, description)), ogFallbackImageUrl()],
    },
  };
}

/** Map pages of a province, municipio, or other jurisdiction. */
export function geoMetadata(
  locale: Locale,
  path: string,
  entity: { name: string; jurisdictionType: string; pathPrefix: string; parents: { name: string }[]; childCount: number },
  kind: string,
): Metadata {
  const chain = [...entity.parents.map((p) => p.name)].reverse().join(", ");
  const title = `${entity.name} — ${kind}${chain ? ` (${chain})` : ""}`;
  const description =
    locale === "es"
      ? `${entity.name} en el mapa cívico de Ciutatis: límites administrativos, jerarquía${
          entity.childCount > 0 ? `, ${entity.childCount} territorios contenidos` : ""
        }, pedidos públicos y datos cívicos abiertos.`
      : `${entity.name} on the Ciutatis civic map: administrative boundaries, hierarchy${
          entity.childCount > 0 ? `, ${entity.childCount} contained territories` : ""
        }, public requests and open civic data.`;
  const canonical = geoPath(locale, entity.pathPrefix || path);
  const card = ogCardForPath(canonical, title, description, kind);
  return {
    title,
    description,
    alternates: { canonical, languages: { es: entity.pathPrefix || path, en: geoPath("en", entity.pathPrefix || path), "x-default": entity.pathPrefix || path } },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      url: `${SITE_URL}${canonical}`,
      title,
      description,
      locale: OG_LOCALE[locale],
      images: socialImages(card),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl(card), ogFallbackImageUrl()],
    },
  };
}

export function fallbackGeoMetadata(locale: Locale, path: string | undefined): Metadata {
  const title = locale === "es" ? `Institución pública y lugar — ${SITE_NAME}` : `Public institution & place — ${SITE_NAME}`;
  const description =
    locale === "es"
      ? "Explorá una institución pública o un lugar en Ciutatis: reclamo, pedidos públicos y datos cívicos."
      : "Explore a public institution or place on Ciutatis: claim, public requests, and civic data.";
  const canonical = path ? geoPath(locale, path) : undefined;
  const card = ogCardForPath(canonical ?? (locale === "en" ? "/en/ar" : "/ar"), title, description);
  return {
    title,
    description,
    alternates: path ? { canonical, languages: { es: path, en: geoPath("en", path), "x-default": path } } : undefined,
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      url: canonical ? `${SITE_URL}${canonical}` : SITE_URL,
      title,
      description,
      locale: OG_LOCALE[locale],
      images: socialImages(card),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [ogImageUrl(card), ogFallbackImageUrl()],
    },
  };
}

// All canonical localized URLs for indexable routes, with hreflang alternates.
// The sitemap derives entirely from the route registry.
export type SitemapEntry = { url: string; languages: Record<string, string> };

export function allRouteUrls(): SitemapEntry[] {
  const entries: SitemapEntry[] = [];
  for (const route of CONTENT_ROUTES) {
    if (!isIndexableRoute(route)) continue;
    const { en, es } = ROUTE_PATHS[route];
    const languages = {
      en: SITE_URL + en,
      es: SITE_URL + es,
      "x-default": SITE_URL + es,
    };
    entries.push({ url: SITE_URL + es, languages });
    entries.push({ url: SITE_URL + en, languages });
  }
  return entries;
}
