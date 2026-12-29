// Single source of truth for the public site's routes. Imported by the client
// PublicApp, the server PublicPage, site-meta, and the sitemap so locale/path
// resolution, nav, and indexability can't drift between them.

export type Locale = "en" | "es";
export type PublicRoute =
  | "home"
  | "govops"
  | "scrutiny"
  | "explore"
  | "portal"
  | "collaborate"
  | "argentina"
  | "economy"
  | "account"
  | "region";

/**
 * `regionPath` is the map page of a "region" route; `portalSlug` is the institution whose portal a "portal" route shows;
 * `portalPublicId` is the public request whose tracking page that portal shows.
 */
export type RouteState = { locale: Locale; route: PublicRoute; regionPath?: string; portalSlug?: string; portalPublicId?: string };

/** The language of an address that names none: the root, the map pages and whatever the site does not know. */
export const DEFAULT_LOCALE: Locale = "es";

type RouteDef = {
  // Canonical localized paths. English canonical paths omit the /en prefix
  // (with /en/* kept as aliases), Spanish paths carry /es. The two exceptions
  // are the pages whose address names no language: the home page ("/") and the
  // map of Argentina ("/ar"). They are Spanish, and their English page is under /en.
  en: string;
  es: string;
  // Marketing/content page: in the sitemap and indexable. App/utility pages
  // (e.g. account) are excluded from the sitemap and get robots noindex.
  indexable: boolean;
};

const ROUTES: Record<Exclude<PublicRoute, "region">, RouteDef> = {
  home: { en: "/en", es: "/", indexable: true },
  govops: { en: "/govops", es: "/es/govops", indexable: true },
  scrutiny: { en: "/scrutiny", es: "/es/escrutinio", indexable: true },
  explore: { en: "/explore", es: "/es/explorar", indexable: true },
  portal: { en: "/portal", es: "/es/portal", indexable: true },
  collaborate: { en: "/collaborate", es: "/es/colaborar", indexable: true },
  // Country hub for the Argentine geo index. Like every map page, it is Spanish at its own address and English under /en.
  argentina: { en: "/en/ar", es: "/ar", indexable: true },
  economy: { en: "/economy", es: "/es/economia", indexable: true },
  account: { en: "/account", es: "/es/cuenta", indexable: false },
};

export const CONTENT_ROUTES = Object.keys(ROUTES) as Array<Exclude<PublicRoute, "region">>;

// Derived views of the registry (kept as named exports for existing callers).
export const ROUTE_PATHS: Record<Exclude<PublicRoute, "region">, { en: string; es: string }> = ROUTES;

export function isIndexableRoute(route: Exclude<PublicRoute, "region">): boolean {
  return ROUTES[route].indexable;
}

export function routePath(locale: Locale, route: Exclude<PublicRoute, "region">): string {
  return ROUTES[route][locale];
}

/**
 * The page of a published economy panel. It has files of its own (`app/(en)/economy/p/[id]` and
 * `app/(site)/es/economia/p/[id]`) and is not in the table above: it is not indexed and has no fixed address.
 */
export function sharePath(locale: Locale, id: string): string {
  return `${routePath(locale, "economy")}/p/${id}`;
}

/** Section anchors on consolidated pages (used by nav dropdowns + deep links). */
export type SectionAnchor =
  | { route: "govops"; hash: "how-it-works" | "features" | "for-governments" }
  | { route: "home"; hash: "for-citizens" };

export function sectionHref(locale: Locale, section: SectionAnchor): string {
  return `${routePath(locale, section.route)}#${section.hash}`;
}

export type NavLabelKey =
  | "govops"
  | "scrutiny"
  | "explore"
  | "portal"
  | "collaborate"
  | "features"
  | "how-it-works"
  | "for-governments"
  | "for-citizens"
  | "argentina"
  | "economy";

export type NavItem =
  | { kind: "link"; route: Exclude<PublicRoute, "region" | "home" | "account">; labelKey: NavLabelKey }
  | { kind: "section"; section: SectionAnchor; labelKey: NavLabelKey };

export type NavGroup = {
  id: "product" | "public";
  labelKey: "product" | "public";
  items: NavItem[];
};

/** Concise topbar: two dropdowns + the economy panel. The country is the selector beside them. Order is intentional. */
export const NAV_GROUPS: NavGroup[] = [
  {
    id: "product",
    labelKey: "product",
    items: [
      { kind: "link", route: "govops", labelKey: "govops" },
      { kind: "section", section: { route: "govops", hash: "how-it-works" }, labelKey: "how-it-works" },
      { kind: "section", section: { route: "govops", hash: "features" }, labelKey: "features" },
      { kind: "section", section: { route: "govops", hash: "for-governments" }, labelKey: "for-governments" },
    ],
  },
  {
    id: "public",
    labelKey: "public",
    items: [
      { kind: "link", route: "scrutiny", labelKey: "scrutiny" },
      { kind: "link", route: "explore", labelKey: "explore" },
      { kind: "link", route: "portal", labelKey: "portal" },
      { kind: "link", route: "collaborate", labelKey: "collaborate" },
      { kind: "link", route: "argentina", labelKey: "argentina" },
      { kind: "section", section: { route: "home", hash: "for-citizens" }, labelKey: "for-citizens" },
    ],
  },
];

export const NAV_TOP_LINKS: Array<Exclude<PublicRoute, "region" | "home" | "account">> = ["economy"];

/**
 * Former marketing URLs permanently redirected into core pages.
 * Kept here so next.config, docs, and resolveRoute stay aligned.
 * Destination is the consolidated page (no hash — HTTP redirects cannot rely on fragments).
 */
export const LEGACY_REDIRECTS: Array<{
  sources: string[];
  destination: string;
}> = [
  {
    sources: ["/features", "/en/features"],
    destination: "/govops",
  },
  {
    sources: ["/es/funcionalidades"],
    destination: "/es/govops",
  },
  {
    sources: ["/how-it-works", "/en/how-it-works"],
    destination: "/govops",
  },
  {
    sources: ["/es/como-funciona"],
    destination: "/es/govops",
  },
  {
    sources: ["/for-governments", "/en/for-governments"],
    destination: "/govops",
  },
  {
    sources: ["/es/para-gobiernos"],
    destination: "/es/govops",
  },
  {
    sources: ["/for-citizens", "/en/for-citizens"],
    destination: "/en",
  },
  {
    sources: ["/es/para-ciudadanos"],
    destination: "/",
  },
  {
    // A Spanish word with no prefix: the Spanish page.
    sources: ["/economia"],
    destination: "/es/economia",
  },
  {
    sources: ["/en/economia"],
    destination: "/economy",
  },
];

/** The other address of the Spanish home page, from when "/" was the English one. It is not a redirect: links to it keep working. */
const SPANISH_HOME_ALIAS = "/es";

/** The /en/* alias of an English path that has no prefix (e.g. /en/govops for /govops). */
function englishAlias(route: Exclude<PublicRoute, "region">): string | null {
  const path = ROUTES[route].en;
  return path === "/en" || path.startsWith("/en/") ? null : `/en${path}`;
}

// Every localized path plus its aliases — used by page.tsx to prerender all
// content pages without hand-listing slugs.
export function allLocalizedPaths(): string[] {
  const paths = new Set<string>([SPANISH_HOME_ALIAS]);
  for (const route of CONTENT_ROUTES) {
    paths.add(ROUTES[route].en);
    paths.add(ROUTES[route].es);
    const alias = englishAlias(route);
    if (alias) paths.add(alias);
  }
  return [...paths];
}

function normalize(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

export function isRegionPath(pathname: string): boolean {
  return /^\/[a-z]{2}\/[a-z-]+\/[a-z0-9-]+$/.test(pathname);
}

/** A map page (the country hub, a province, a municipio) in a language: its own address in Spanish, under /en in English. */
export function geoPath(locale: Locale, path: string): string {
  return locale === "en" ? `/en${path}` : path;
}

const PORTAL_PREFIXES: Array<[string, Locale]> = [
  ["/es/portal/", "es"],
  ["/portal/", "en"],
  ["/en/portal/", "en"],
];

// Words that follow /portal/ and are not an institution. The API builds a slug from the issue prefix and the
// name ("ciu-ciutatis"), so a real one does not collide with them.
const PORTAL_RESERVED = new Set(["requests", "solicitudes", "pedidos"]);

/** The slug of an institution as the API writes it: lowercase letters, digits and hyphens, in one segment. */
export function isPortalSlug(value: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 120 && !PORTAL_RESERVED.has(value);
}

/** The portal of an institution in a language. */
export function portalPath(locale: Locale, slug: string): string {
  return `${ROUTES.portal[locale]}/${slug}`;
}

/** The public id of a request: letters, digits and hyphens, in one segment. The API stores it in lowercase. */
export function isPublicRequestId(value: string): boolean {
  return /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(value) && value.length <= 80;
}

/** The permanent tracking page of one public request. */
export function portalRequestPath(locale: Locale, slug: string, publicId: string): string {
  return `${portalPath(locale, slug)}/r/${publicId.toLowerCase()}`;
}

/** The Atom feed of one institution. */
export function institutionFeedPath(slug: string): string {
  return `/api/public/institutions/${encodeURIComponent(slug)}/feed.xml`;
}

/** `/<slug>/r/<publicId>` when that is what follows `/portal/`. */
export function parsePortalRequestPath(rest: string): { slug: string; publicId: string } | null {
  const match = /^([^/]+)\/r\/([^/]+)$/.exec(rest);
  if (!match) return null;
  const slug = match[1]!;
  const publicId = match[2]!;
  return isPortalSlug(slug) && isPublicRequestId(publicId) ? { slug, publicId: publicId.toLowerCase() } : null;
}

// Build an exact path -> {locale, route} lookup from the table.
const EXACT_LOOKUP: Record<string, { locale: Locale; route: Exclude<PublicRoute, "region"> }> = (() => {
  const map: Record<string, { locale: Locale; route: Exclude<PublicRoute, "region"> }> = {};
  for (const route of CONTENT_ROUTES) {
    map[ROUTES[route].en] = { locale: "en", route };
    map[ROUTES[route].es] = { locale: "es", route };
    // /en/* alias for English canonical paths (e.g. /en/govops -> govops).
    const alias = englishAlias(route);
    if (alias) map[alias] = { locale: "en", route };
  }
  map[SPANISH_HOME_ALIAS] = { locale: "es", route: "home" };
  return map;
})();

/** The language the server writes on `<html>` for an address. It is the language resolveRoute() reads. */
export function htmlLang(pathname: string): Locale {
  return resolveRoute(pathname).locale;
}

export function resolveRoute(pathname: string): RouteState {
  const path = normalize(pathname);

  const exact = EXACT_LOOKUP[path];
  if (exact) return { locale: exact.locale, route: exact.route };

  // A published panel is not in the table above. Its English address is `/economy/p/<id>` and its Spanish one is `/es/economia/p/<id>`.
  if (/^\/(?:en\/)?economy\/p\/[^/]+$/.test(path)) return { locale: "en", route: "economy" };
  if (/^\/es\/economia\/p\/[^/]+$/.test(path)) return { locale: "es", route: "economy" };

  // The embeddable chart is not indexed. English is `/economy/embed`, Spanish is `/es/economia/embed`.
  if (path === "/economy/embed" || path === "/en/economy/embed") return { locale: "en", route: "economy" };
  if (path === "/es/economia/embed") return { locale: "es", route: "economy" };

  // Portal sub-paths keep the portal route. They are read before the map pages: "/es/portal/<slug>" has the
  // shape of one. One segment is the portal of an institution. `/<slug>/r/<publicId>` is the tracking page
  // of one request. Anything else deeper (/portal/requests/:publicId) is the portal page itself.
  for (const [prefix, locale] of PORTAL_PREFIXES) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length);
    const request = parsePortalRequestPath(rest);
    if (request) return { locale, route: "portal", portalSlug: request.slug, portalPublicId: request.publicId };
    return isPortalSlug(rest) ? { locale, route: "portal", portalSlug: rest } : { locale, route: "portal" };
  }

  // A map page names no language: it is Spanish, and English under /en.
  const english = path.startsWith("/en/");
  const region = english ? path.slice("/en".length) : path;
  if (isRegionPath(region)) return { locale: english ? "en" : DEFAULT_LOCALE, route: "region", regionPath: region };

  return { locale: english ? "en" : DEFAULT_LOCALE, route: "home" };
}

export function isPublicPath(pathname: string): boolean {
  const path = normalize(pathname);
  if (EXACT_LOOKUP[path]) return true;
  if (path === "/economy/embed" || path === "/en/economy/embed" || path === "/es/economia/embed") return true;

  for (const [prefix] of PORTAL_PREFIXES) {
    if (path.startsWith(prefix) && path.length > prefix.length) return true;
  }

  const english = path.startsWith("/en/");
  const region = english ? path.slice("/en".length) : path;
  return isRegionPath(region);
}

/**
 * The inline script of the Spanish root layout. English public pages now leave the server with `lang="en"`
 * from the `(en)` layout. This script still corrects `<html lang>` for `/admin`, which stays in the Spanish
 * layout and is written in English, and for a not-found document whose address is English. `routes.test.ts`
 * runs it against both.
 */
export function langScript(): string {
  const exact = allLocalizedPaths().filter((path) => resolveRoute(path).locale === "en" && !path.startsWith("/en/") && path !== "/en");
  const prefixes = ["/en", "/portal", "/economy", "/admin"];
  return `(function(){var p=location.pathname.replace(/\\/+$/,"")||"/",e=${JSON.stringify(exact)},x=${JSON.stringify(prefixes)},n=e.indexOf(p)>=0;for(var i=0;i<x.length;i++)if(p===x[i]||p.indexOf(x[i]+"/")===0)n=true;if(n)document.documentElement.lang="en"})()`;
}

// The alternate-locale path for a given route (used for hreflang + the language switch).
export function alternatePath(
  locale: Locale,
  route: PublicRoute,
  regionPath?: string,
  portalSlug?: string,
  portalPublicId?: string,
): string {
  const other: Locale = locale === "en" ? "es" : "en";
  if (route === "region") return regionPath ? geoPath(other, regionPath) : routePath(other, "home");
  if (route === "portal" && portalSlug && portalPublicId) return portalRequestPath(other, portalSlug, portalPublicId);
  if (route === "portal" && portalSlug) return portalPath(other, portalSlug);
  return routePath(other, route);
}
export function navItemHref(locale: Locale, item: NavItem): string {
  if (item.kind === "link") return routePath(locale, item.route);
  return sectionHref(locale, item.section);
}

export function isNavItemActive(route: PublicRoute, item: NavItem, hash?: string): boolean {
  if (item.kind === "link") return route === item.route;
  if (route !== item.section.route) return false;
  // Section items only highlight when the URL hash matches (avoids marking
  // "Public" active on every home visit via #for-citizens).
  return Boolean(hash && hash === item.section.hash);
}

export function isNavGroupActive(route: PublicRoute, group: NavGroup): boolean {
  return group.items.some((item) => item.kind === "link" && item.route === route);
}
