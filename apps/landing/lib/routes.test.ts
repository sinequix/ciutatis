// Which page and which language an address is, and what the inline script of the layout says of it.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/lib/routes.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  LEGACY_REDIRECTS,
  NAV_GROUPS,
  NAV_TOP_LINKS,
  allLocalizedPaths,
  alternatePath,
  geoPath,
  isPortalSlug,
  isPublicPath,
  isPublicRequestId,
  langScript,
  navItemHref,
  portalPath,
  portalRequestPath,
  resolveRoute,
  routePath,
  sharePath,
} from "./routes";
import { allRouteUrls, buildMetadata, institutionMetadata, SITE_URL } from "./site-meta";
import { COUNTRIES, DEFAULT_COUNTRY } from "./countries";

test("the site opens in Spanish: the root and every address without a language are Spanish", () => {
  assert.deepEqual(resolveRoute("/"), { locale: "es", route: "home" });
  assert.deepEqual(resolveRoute(""), { locale: "es", route: "home" });
  assert.deepEqual(resolveRoute("/es"), { locale: "es", route: "home" });
  assert.deepEqual(resolveRoute("/es/"), { locale: "es", route: "home" });
  assert.deepEqual(resolveRoute("/en"), { locale: "en", route: "home" });
  assert.deepEqual(resolveRoute("/no-such-page"), { locale: "es", route: "home" });
  assert.deepEqual(resolveRoute("/en/no-such-page"), { locale: "en", route: "home" });
  // "/en" is a prefix only as a whole segment.
  assert.deepEqual(resolveRoute("/english"), { locale: "es", route: "home" });
});

test("only a real public address is a page; anything else is not found", () => {
  const pages = [
    "/",
    "/es",
    "/en",
    "/govops",
    "/en/govops",
    "/es/govops",
    "/economy",
    "/en/economy",
    "/es/economia",
    "/economy/embed",
    "/en/economy/embed",
    "/es/economia/embed",
    "/ar",
    "/en/ar",
    "/ar/municipio/7000-tandil",
    "/en/ar/municipio/7000-tandil",
    "/us/municipio/new-york",
    "/portal",
    "/es/portal",
    "/en/portal",
    "/portal/ciu-ciutatis",
    "/es/portal/ciu-ciutatis",
    "/en/portal/ciu-ciutatis",
    "/portal/requests/abc-123",
    "/es/portal/requests/abc-123",
    "/portal/ciu-ciutatis/r/tan-1",
    "/es/portal/ciu-ciutatis/r/tan-1",
    "/en/portal/ciu-ciutatis/r/tan-1",
    "/account",
    "/es/cuenta",
  ];
  for (const path of pages) assert.equal(isPublicPath(path), true, path);
  for (const path of allLocalizedPaths()) assert.equal(isPublicPath(path), true, path);

  const missing = [
    "/no-such-page",
    "/en/no-such-page",
    "/es/ruta-inexistente-404-test",
    "/english",
    "/sentry-example-page",
    "/es/sentry-example-page",
    "/ar/foo",
    "/economy/missing",
    "/es/economia/missing/extra",
  ];
  for (const path of missing) assert.equal(isPublicPath(path), false, path);
});

test("the addresses that existed keep their page and their language", () => {
  const same: Array<[string, string, string]> = [
    ["/govops", "en", "govops"],
    ["/en/govops", "en", "govops"],
    ["/es/govops", "es", "govops"],
    ["/scrutiny", "en", "scrutiny"],
    ["/es/escrutinio", "es", "scrutiny"],
    ["/explore", "en", "explore"],
    ["/es/explorar", "es", "explore"],
    ["/portal", "en", "portal"],
    ["/es/portal", "es", "portal"],
    ["/collaborate", "en", "collaborate"],
    ["/es/colaborar", "es", "collaborate"],
    ["/economy", "en", "economy"],
    ["/en/economy", "en", "economy"],
    ["/es/economia", "es", "economy"],
    ["/account", "en", "account"],
    ["/es/cuenta", "es", "account"],
    ["/ar", "es", "argentina"],
  ];
  for (const [path, locale, route] of same) assert.deepEqual(resolveRoute(path), { locale, route }, path);
  assert.equal(sharePath("es", "x1"), "/es/economia/p/x1");
  assert.equal(sharePath("en", "x1"), "/economy/p/x1");
  assert.deepEqual(resolveRoute("/economy/p/x1"), { locale: "en", route: "economy" });
  assert.deepEqual(resolveRoute("/en/economy/p/x1"), { locale: "en", route: "economy" });
  assert.deepEqual(resolveRoute("/es/economia/p/x1"), { locale: "es", route: "economy" });
  assert.deepEqual(resolveRoute("/economy/embed"), { locale: "en", route: "economy" });
  assert.deepEqual(resolveRoute("/en/economy/embed"), { locale: "en", route: "economy" });
  assert.deepEqual(resolveRoute("/es/economia/embed"), { locale: "es", route: "economy" });
});

test("the Spanish home is the root, and /es stays as another address of it", () => {
  assert.equal(routePath("es", "home"), "/");
  assert.equal(routePath("en", "home"), "/en");
  assert.ok(allLocalizedPaths().includes("/"));
  assert.ok(allLocalizedPaths().includes("/es"));
  assert.equal(buildMetadata("es", "home").alternates?.canonical, "/");
});

test("the map pages are Spanish at their own address and English under /en", () => {
  assert.deepEqual(resolveRoute("/ar/municipio/7000-tandil"), { locale: "es", route: "region", regionPath: "/ar/municipio/7000-tandil" });
  assert.deepEqual(resolveRoute("/en/ar/municipio/7000-tandil"), { locale: "en", route: "region", regionPath: "/ar/municipio/7000-tandil" });
  assert.deepEqual(resolveRoute("/en/ar"), { locale: "en", route: "argentina" });
  assert.equal(routePath("en", "argentina"), "/en/ar");
  assert.equal(geoPath("es", "/ar/provincia/buenos-aires"), "/ar/provincia/buenos-aires");
  assert.equal(geoPath("en", "/ar/provincia/buenos-aires"), "/en/ar/provincia/buenos-aires");
  // No alias of an alias.
  assert.ok(!allLocalizedPaths().includes("/en/en/ar"));
  assert.ok(!allLocalizedPaths().some((path) => path.startsWith("/en/en")));
});

test("a page of an institution in the portal is the portal of that institution, and not a place", () => {
  assert.deepEqual(resolveRoute("/portal/ciu-ciutatis"), { locale: "en", route: "portal", portalSlug: "ciu-ciutatis" });
  assert.deepEqual(resolveRoute("/portal/ciu-ciutatis/"), { locale: "en", route: "portal", portalSlug: "ciu-ciutatis" });
  assert.deepEqual(resolveRoute("/en/portal/ciu-ciutatis"), { locale: "en", route: "portal", portalSlug: "ciu-ciutatis" });
  assert.deepEqual(resolveRoute("/es/portal/ciu-ciutatis"), { locale: "es", route: "portal", portalSlug: "ciu-ciutatis" });
  assert.equal(portalPath("en", "ciu-ciutatis"), "/portal/ciu-ciutatis");
  assert.equal(portalPath("es", "ciu-ciutatis"), "/es/portal/ciu-ciutatis");
});

test("the tracking page of a request is the portal of its institution, with the public id", () => {
  assert.deepEqual(resolveRoute("/es/portal/ciu-ciutatis/r/tan-1"), {
    locale: "es",
    route: "portal",
    portalSlug: "ciu-ciutatis",
    portalPublicId: "tan-1",
  });
  assert.deepEqual(resolveRoute("/portal/ciu-ciutatis/r/tan-1"), {
    locale: "en",
    route: "portal",
    portalSlug: "ciu-ciutatis",
    portalPublicId: "tan-1",
  });
  assert.deepEqual(resolveRoute("/en/portal/ciu-ciutatis/r/tan-1"), {
    locale: "en",
    route: "portal",
    portalSlug: "ciu-ciutatis",
    portalPublicId: "tan-1",
  });
  assert.equal(portalRequestPath("es", "ciu-ciutatis", "tan-1"), "/es/portal/ciu-ciutatis/r/tan-1");
  assert.equal(portalRequestPath("en", "ciu-ciutatis", "tan-1"), "/portal/ciu-ciutatis/r/tan-1");
  assert.equal(isPublicRequestId("tan-1"), true);
  assert.equal(isPublicRequestId("TAN-1"), true);
  assert.deepEqual(resolveRoute("/es/portal/ciu-ciutatis/r/TAN-1"), {
    locale: "es",
    route: "portal",
    portalSlug: "ciu-ciutatis",
    portalPublicId: "tan-1",
  });
  assert.equal(portalRequestPath("es", "ciu-ciutatis", "TAN-1"), "/es/portal/ciu-ciutatis/r/tan-1");
});

test("what follows /portal/ and is not the slug of an institution is the portal page", () => {
  // A request has its own address under the portal; "requests" is never an institution.
  assert.deepEqual(resolveRoute("/portal/requests/abc-123"), { locale: "en", route: "portal" });
  assert.deepEqual(resolveRoute("/es/portal/requests/abc-123"), { locale: "es", route: "portal" });
  for (const word of ["requests", "solicitudes", "pedidos"]) {
    assert.deepEqual(resolveRoute(`/portal/${word}`), { locale: "en", route: "portal" }, word);
    assert.deepEqual(resolveRoute(`/es/portal/${word}`), { locale: "es", route: "portal" }, word);
    assert.equal(isPortalSlug(word), false, word);
  }
  for (const value of ["", "Ciutatis", "ciu_ciutatis", "ciu--ciutatis", "-ciu", "ciu-", "a/b", "ciu ciutatis", "a".repeat(121)]) {
    assert.equal(isPortalSlug(value), false, JSON.stringify(value));
    assert.equal(resolveRoute(`/portal/${value}`).portalSlug, undefined, JSON.stringify(value));
  }
  assert.equal(isPortalSlug("ciu-ciutatis"), true);
  assert.equal(isPortalSlug("mun-7000-tandil"), true);
});

test("the portal of an institution names it, is canonical in each language, and is not indexed when there is none", () => {
  const of = (description: string | null) => ({ status: "found" as const, institution: { name: "Ciutatis", description } });
  const found = institutionMetadata("es", "ciu-ciutatis", of("  Plataforma\n cívica.  "));
  assert.equal(found.title, "Ciutatis — portal público");
  assert.ok(String(found.description).endsWith("Plataforma cívica."));
  assert.equal(found.robots, undefined);
  assert.deepEqual(found.alternates, {
    canonical: "/es/portal/ciu-ciutatis",
    languages: { en: "/portal/ciu-ciutatis", es: "/es/portal/ciu-ciutatis", "x-default": "/es/portal/ciu-ciutatis" },
  });
  assert.equal(found.openGraph?.url, `${SITE_URL}/es/portal/ciu-ciutatis`);

  const english = institutionMetadata("en", "ciu-ciutatis", of(null));
  assert.equal(english.title, "Ciutatis — public portal");
  assert.equal(english.alternates?.canonical, "/portal/ciu-ciutatis");
  assert.ok(!String(english.description).includes("null"));

  const long = institutionMetadata("en", "ciu-ciutatis", of("x".repeat(400)));
  assert.ok(String(long.description).endsWith("…"));
  assert.ok(String(long.description).length < 300);

  const none = institutionMetadata("es", "no-such", { status: "missing" });
  assert.deepEqual(none.robots, { index: false, follow: false });
  assert.equal(none.alternates?.canonical, "/es/portal/no-such");
  assert.ok(!String(none.title).includes("no-such"));

  // Not having been able to read an institution does not say that it is gone.
  const unread = institutionMetadata("es", "ciu-ciutatis", { status: "failed" });
  assert.equal(unread.robots, undefined);
  assert.equal(unread.title, none.title);
  assert.equal(unread.alternates?.canonical, "/es/portal/ciu-ciutatis");
});

test("the language switch keeps the institution of a portal", () => {
  assert.equal(alternatePath("en", "portal", undefined, "ciu-ciutatis"), "/es/portal/ciu-ciutatis");
  assert.equal(alternatePath("es", "portal", undefined, "ciu-ciutatis"), "/portal/ciu-ciutatis");
  assert.equal(alternatePath("es", "portal"), "/portal");
  for (const path of ["/portal/ciu-ciutatis", "/en/portal/ciu-ciutatis", "/es/portal/ciu-ciutatis"]) {
    const here = resolveRoute(path);
    const there = resolveRoute(alternatePath(here.locale, here.route, here.regionPath, here.portalSlug));
    assert.equal(there.route, "portal", path);
    assert.equal(there.portalSlug, "ciu-ciutatis", path);
    assert.notEqual(there.locale, here.locale, path);
  }
});

test("the language switch keeps the request of a tracking page", () => {
  assert.equal(alternatePath("en", "portal", undefined, "ciu-ciutatis", "tan-1"), "/es/portal/ciu-ciutatis/r/tan-1");
  assert.equal(alternatePath("es", "portal", undefined, "ciu-ciutatis", "tan-1"), "/portal/ciu-ciutatis/r/tan-1");
  for (const path of ["/portal/ciu-ciutatis/r/tan-1", "/en/portal/ciu-ciutatis/r/tan-1", "/es/portal/ciu-ciutatis/r/tan-1"]) {
    const here = resolveRoute(path);
    const there = resolveRoute(alternatePath(here.locale, here.route, here.regionPath, here.portalSlug, here.portalPublicId));
    assert.equal(there.route, "portal", path);
    assert.equal(there.portalSlug, "ciu-ciutatis", path);
    assert.equal(there.portalPublicId, "tan-1", path);
    assert.notEqual(there.locale, here.locale, path);
  }
});

test("the language switch always leads to the same page in the other language", () => {
  for (const path of allLocalizedPaths()) {
    const here = resolveRoute(path);
    const there = resolveRoute(alternatePath(here.locale, here.route, here.regionPath));
    assert.equal(there.route, here.route, path);
    assert.notEqual(there.locale, here.locale, path);
  }
  assert.equal(alternatePath("es", "region", "/ar/municipio/7000-tandil"), "/en/ar/municipio/7000-tandil");
  assert.equal(alternatePath("en", "region", "/ar/municipio/7000-tandil"), "/ar/municipio/7000-tandil");
  assert.equal(alternatePath("es", "argentina"), "/en/ar");
  assert.equal(alternatePath("en", "argentina"), "/ar");
  assert.equal(alternatePath("es", "home"), "/en");
  assert.equal(alternatePath("en", "home"), "/");
});

test("every link of the navigation leads to the page it names, in the language it was asked in", () => {
  for (const locale of ["es", "en"] as const) {
    for (const group of NAV_GROUPS) {
      for (const item of group.items) {
        const href = navItemHref(locale, item);
        const state = resolveRoute(href.split("#")[0]);
        assert.equal(state.locale, locale, href);
        assert.equal(state.route, item.kind === "link" ? item.route : item.section.route, href);
      }
    }
    for (const route of NAV_TOP_LINKS) assert.deepEqual(resolveRoute(routePath(locale, route)), { locale, route });
  }
});

test("an old address is sent to a page of its own language", () => {
  const to = (source: string) => LEGACY_REDIRECTS.find((item) => item.sources.includes(source))?.destination;
  assert.equal(to("/for-citizens"), "/en");
  assert.equal(to("/es/para-ciudadanos"), "/");
  assert.equal(to("/economia"), "/es/economia");
  assert.equal(to("/en/economia"), "/economy");
  for (const { sources, destination } of LEGACY_REDIRECTS) {
    for (const source of sources) {
      // "/economia" has no prefix and is a Spanish word: it goes to the Spanish page.
      const spanish = source.startsWith("/es") || source === "/economia";
      assert.equal(resolveRoute(destination).locale, spanish ? "es" : "en", source);
      // The old address is not a page of its own: without the redirect it would show the home.
      assert.equal(resolveRoute(source).route, "home", source);
    }
  }
});

/** The language the inline script leaves on `<html>`, which the server sends as "es". */
function langAfterScript(pathname: string): string {
  const document = { documentElement: { lang: "es" } };
  new Function("location", "document", langScript())({ pathname }, document);
  return document.documentElement.lang;
}

test("the script of the layout says the language that resolveRoute() reads", () => {
  const paths = [
    ...allLocalizedPaths(),
    ...allLocalizedPaths().map((path) => `${path}/`),
    "/ar/municipio/7000-tandil",
    "/en/ar/municipio/7000-tandil",
    "/ar/provincia/buenos-aires",
    "/en/ar/provincia/buenos-aires",
    "/economy/p/x1",
    "/en/economy/p/x1",
    "/es/economia/p/x1",
    "/economy/embed",
    "/en/economy/embed",
    "/es/economia/embed",
    "/portal/ciutatis",
    "/portal/requests/abc-123",
    "/portal/ciutatis/r/tan-1",
    "/en/portal/ciutatis",
    "/en/portal/ciutatis/r/tan-1",
    "/es/portal/ciutatis",
    "/es/portal/ciutatis/r/tan-1",
    "/es/portal/requests/abc-123",
    "/no-such-page",
    "/en/no-such-page",
    "/english",
    "/es/no-such-page",
  ];
  for (const path of paths) assert.equal(langAfterScript(path), resolveRoute(path).locale, path);
  assert.equal(langAfterScript("/"), "es");
  assert.equal(langAfterScript("/en"), "en");
  assert.equal(langAfterScript("/economy"), "en");
  // The admin is in the same layout and is written in English.
  assert.equal(langAfterScript("/admin"), "en");
  assert.equal(langAfterScript("/admin/auth"), "en");
});

test("the sitemap lists each page once per language, and the default one is the Spanish one", () => {
  const entries = allRouteUrls();
  const urls = entries.map((entry) => entry.url);
  assert.equal(new Set(urls).size, urls.length, "an address is listed twice");
  assert.ok(urls.includes(`${SITE_URL}/`));
  assert.ok(urls.includes(`${SITE_URL}/en`));
  assert.ok(!urls.includes(`${SITE_URL}/es`));
  assert.ok(urls.includes(`${SITE_URL}/es/economia`));
  assert.ok(urls.includes(`${SITE_URL}/economy`));
  assert.ok(urls.includes(`${SITE_URL}/ar`));
  assert.ok(urls.includes(`${SITE_URL}/en/ar`));
  assert.ok(!urls.some((url) => url.includes("cuenta") || url.includes("account")));
  for (const entry of entries) {
    assert.equal(entry.languages["x-default"], entry.languages.es, entry.url);
    assert.ok([entry.languages.es, entry.languages.en].includes(entry.url), entry.url);
  }
  const home = buildMetadata("en", "home").alternates?.languages as Record<string, string>;
  assert.deepEqual(home, { en: "/en", es: "/", "x-default": "/" });
});

test("Argentina is the country of the site, and the others cannot be chosen yet", () => {
  const open = COUNTRIES.filter((country) => country.available);
  assert.deepEqual(open.map((country) => country.code), ["ar"]);
  assert.equal(DEFAULT_COUNTRY.code, "ar");
  assert.equal(DEFAULT_COUNTRY.status, "active");
  assert.equal(COUNTRIES[0], DEFAULT_COUNTRY);
  assert.ok(COUNTRIES.length > 1);
  assert.equal(new Set(COUNTRIES.map((country) => country.code)).size, COUNTRIES.length);
  for (const country of COUNTRIES) {
    assert.match(country.code, /^[a-z]{2}$/);
    assert.ok(country.name.es && country.name.en, country.code);
    assert.equal(country.available, country.status === "active");
  }
});
