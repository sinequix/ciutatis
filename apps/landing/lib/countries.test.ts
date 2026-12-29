import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ARGENTINA_LAYER_NAMES,
  COUNTRIES,
  COUNTRY_LAYER_IDS,
  COUNTRY_LAYER_NAMES,
  DEFAULT_COUNTRY,
  OPENAPI_HREF,
  collaborateCountryHref,
  countryByCode,
  countryFromPath,
  countryFromSearch,
  countryHubHref,
  countryStatusLabel,
  hrefPathname,
  isLiveCountryHref,
} from "./countries";
import { isPublicPath, resolveRoute, routePath } from "./routes";

const landingRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("Argentina is the only active country and the others stay on the roadmap", () => {
  const active = COUNTRIES.filter((country) => country.status === "active");
  const planned = COUNTRIES.filter((country) => country.status === "planned");
  assert.deepEqual(active.map((country) => country.code), ["ar"]);
  assert.equal(DEFAULT_COUNTRY.code, "ar");
  assert.equal(DEFAULT_COUNTRY.status, "active");
  assert.equal(DEFAULT_COUNTRY.available, true);
  assert.equal(COUNTRIES[0], DEFAULT_COUNTRY);
  assert.ok(planned.length >= 4);
  assert.deepEqual(
    planned.map((country) => country.code),
    ["uy", "cl", "py", "bo", "br", "pe", "co", "mx", "es"],
  );
  assert.equal(new Set(COUNTRIES.map((country) => country.code)).size, COUNTRIES.length);
  assert.equal(new Set(COUNTRIES.map((country) => country.iso)).size, COUNTRIES.length);
  for (const country of COUNTRIES) {
    assert.match(country.code, /^[a-z]{2}$/);
    assert.equal(country.iso, country.code.toUpperCase());
    assert.ok(country.name.es && country.name.en, country.code);
    assert.equal(country.available, country.status === "active");
  }
});

test("Argentina lists the real operating layers with live Spanish and English routes", () => {
  const argentina = countryByCode("AR");
  assert.ok(argentina);
  assert.equal(argentina.status, "active");
  assert.deepEqual(
    argentina.layers.map((layer) => layer.id),
    COUNTRY_LAYER_IDS,
  );
  assert.deepEqual(argentina.missingLayers, []);
  const hrefs = Object.fromEntries(argentina.layers.map((layer) => [layer.id, layer.href]));
  assert.deepEqual(hrefs.economy, { es: "/es/economia", en: "/economy" });
  assert.deepEqual(hrefs["civic-map"], { es: "/ar", en: "/en/ar" });
  assert.deepEqual(hrefs["municipal-finance"], {
    es: "/ar/provincia/buenos-aires",
    en: "/en/ar/provincia/buenos-aires",
  });
  assert.deepEqual(hrefs.portal, { es: "/es/portal", en: "/portal" });
  assert.deepEqual(hrefs.openapi, { es: OPENAPI_HREF, en: OPENAPI_HREF });
  assert.match(argentina.layers.find((layer) => layer.id === "municipal-finance")!.name.es, /135 municipios/);
  assert.equal(argentina.layers.find((layer) => layer.id === "economy")!.name.es, ARGENTINA_LAYER_NAMES.economy.es);
  assert.equal(COUNTRY_LAYER_NAMES.economy.es, "Panel de economía");
  for (const layer of argentina.layers) {
    assert.ok(layer.name.es && layer.name.en, layer.id);
    for (const locale of ["es", "en"] as const) {
      assert.equal(isLiveCountryHref(layer.href[locale]), true, `${layer.id} ${locale} ${layer.href[locale]}`);
    }
  }
  assert.equal(resolveRoute("/es/economia").route, "economy");
  assert.equal(resolveRoute("/economy").route, "economy");
  assert.equal(resolveRoute("/ar").route, "argentina");
  assert.equal(resolveRoute("/en/ar").route, "argentina");
  assert.equal(resolveRoute("/ar/provincia/buenos-aires").route, "region");
  assert.equal(resolveRoute("/en/ar/provincia/buenos-aires").route, "region");
  assert.equal(resolveRoute("/es/portal").route, "portal");
  assert.equal(resolveRoute("/portal").route, "portal");
});

test("planned countries have no fake layers and send people to collaborate with the country preselected", () => {
  for (const country of COUNTRIES.filter((item) => item.status === "planned")) {
    assert.equal(country.available, false);
    assert.deepEqual(country.layers, []);
    assert.deepEqual(country.missingLayers, COUNTRY_LAYER_IDS);
    assert.equal(countryHubHref("es", country), null);
    assert.equal(countryHubHref("en", country), null);
    if (country.code !== "es") {
      assert.equal(isPublicPath(`/${country.code}`), false, `/${country.code}`);
    } else {
      assert.deepEqual(resolveRoute("/es"), { locale: "es", route: "home" });
    }
    assert.equal(isPublicPath(`/${country.code}/municipio/capital`), true, `/${country.code}/municipio/capital`);
    const spanish = collaborateCountryHref("es", country);
    const english = collaborateCountryHref("en", country);
    assert.equal(spanish, `/es/colaborar?country=${country.iso}`);
    assert.equal(english, `/collaborate?country=${country.iso}`);
    assert.equal(isLiveCountryHref(spanish), true, spanish);
    assert.equal(isLiveCountryHref(english), true, english);
    assert.equal(resolveRoute(hrefPathname(spanish)).route, "collaborate");
    assert.equal(resolveRoute(hrefPathname(english)).route, "collaborate");
    assert.equal(countryFromSearch(`?country=${country.iso}`)?.code, country.code);
    assert.equal(countryFromSearch(`country=${country.code}`)?.code, country.code);
  }
});

test("country lookup accepts ISO codes and region paths, and rejects unknown values", () => {
  assert.equal(countryByCode("ar")?.iso, "AR");
  assert.equal(countryByCode("UY")?.status, "planned");
  assert.equal(countryByCode("zz"), null);
  assert.equal(countryByCode(""), null);
  assert.equal(countryFromPath("/ar/provincia/buenos-aires")?.code, "ar");
  assert.equal(countryFromPath("/uy/municipio/montevideo")?.status, "planned");
  assert.equal(countryFromPath("/es"), null);
  assert.equal(countryFromPath("/en"), null);
  assert.equal(countryFromPath("/es/provincia/madrid")?.code, "es");
  assert.deepEqual(resolveRoute("/es"), { locale: "es", route: "home" });
  assert.equal(isPublicPath("/uy/municipio/montevideo"), true);
  assert.equal(countryFromSearch("?country=MX")?.name.es, "México");
  assert.equal(countryFromSearch("?q=tandil"), null);
  assert.equal(countryHubHref("es", DEFAULT_COUNTRY), "/ar");
  assert.equal(countryHubHref("en", DEFAULT_COUNTRY), "/en/ar");
  assert.equal(countryStatusLabel("es", "active"), "Activo");
  assert.equal(countryStatusLabel("en", "planned"), "Roadmap");
  assert.equal(routePath("es", "collaborate"), "/es/colaborar");
  assert.equal(routePath("en", "collaborate"), "/collaborate");
});

test("every catalog href is a live public path or the OpenAPI document", () => {
  const hrefs = new Set<string>();
  for (const country of COUNTRIES) {
    const hubEs = countryHubHref("es", country);
    const hubEn = countryHubHref("en", country);
    if (hubEs) hrefs.add(hubEs);
    if (hubEn) hrefs.add(hubEn);
    hrefs.add(collaborateCountryHref("es", country));
    hrefs.add(collaborateCountryHref("en", country));
    for (const layer of country.layers) {
      hrefs.add(layer.href.es);
      hrefs.add(layer.href.en);
    }
  }
  assert.ok(hrefs.size > 0);
  for (const href of hrefs) {
    assert.equal(isLiveCountryHref(href), true, href);
    if (hrefPathname(href) !== OPENAPI_HREF) {
      assert.equal(isPublicPath(hrefPathname(href)), true, href);
    }
  }
});

test("the public selector and coverage panel stay keyboard-reachable and bilingual", async () => {
  const selector = await readFile(join(landingRoot, "app/components/CountryCoverage.tsx"), "utf8");
  const publicShell = await readFile(join(landingRoot, "app/views/PublicShell.tsx"), "utf8");
  const home = await readFile(join(landingRoot, "app/views/HomeView.tsx"), "utf8");
  const explore = await readFile(join(landingRoot, "app/views/ExploreView.tsx"), "utf8");
  const collaborate = await readFile(join(landingRoot, "app/views/CollaborateView.tsx"), "utf8");
  const region = await readFile(join(landingRoot, "app/region/RegionPage.tsx"), "utf8");
  const geo = await readFile(join(landingRoot, "app/geo/GeoEntityPage.tsx"), "utf8");
  assert.match(selector, /aria-haspopup="true"/);
  assert.match(selector, /aria-expanded=\{open\}/);
  assert.match(selector, /aria-controls="country-menu"/);
  assert.match(selector, /<nav/);
  assert.match(selector, /aria-labelledby="country-coverage-title"/);
  assert.match(selector, /country-coverage-title/);
  assert.match(selector, /proposalFor/);
  assert.doesNotMatch(selector, /aria-disabled="true"/);
  assert.doesNotMatch(selector, /role="menu"/);
  assert.match(publicShell, /<CountrySelector locale=\{locale\} \/>/);
  assert.match(home, /<CountryCoveragePanel locale=\{locale\} \/>/);
  assert.match(explore, /<CountryCoveragePanel locale=\{locale\} \/>/);
  assert.match(collaborate, /CollaborateCountryNotice/);
  assert.doesNotMatch(publicShell, /comingSoon/);
  assert.match(region, /PlannedCountryNotice/);
  assert.match(region, /plannedCountry\?\.status === "planned"/);
  assert.match(geo, /PlannedCountryNotice/);
  assert.match(geo, /planned\?\.status === "planned"/);
});
