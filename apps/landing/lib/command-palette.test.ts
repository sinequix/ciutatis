import assert from "node:assert/strict";
import { test } from "node:test";
import { HOME_VIEWS, homeViewHref } from "../app/economy/home-views";
import {
  OPENAPI_HREF,
  STATUS_PAGE_HREF,
  defaultCommands,
  economySeriesCommands,
  economyViewCommands,
  filterCommands,
  foldQuery,
  isAdminPath,
  isCommandPaletteShortcut,
  jurisdictionCommands,
  localeFromPath,
  mergeCommandItems,
  municipioCommands,
  parseGeoHits,
  parseMunicipioIndex,
  scoreCommand,
  sectionCommands,
  shortcutLabel,
  staticCommandItems,
} from "./command-palette";
import { isEmbedPath } from "../app/economy/embed";
import { geoPath, routePath } from "./routes";

test("foldQuery strips accents and case", () => {
  assert.equal(foldQuery("Bahía Blanca"), "bahia blanca");
  assert.equal(foldQuery("  ECONOMÍA  "), "economia");
  assert.equal(foldQuery("Inflación"), "inflacion");
});

test("the shortcut is Cmd+K or Ctrl+K, and Alt is ignored", () => {
  assert.equal(isCommandPaletteShortcut({ key: "k", metaKey: true, ctrlKey: false, altKey: false }), true);
  assert.equal(isCommandPaletteShortcut({ key: "K", metaKey: false, ctrlKey: true, altKey: false }), true);
  assert.equal(isCommandPaletteShortcut({ key: "k", metaKey: true, ctrlKey: false, altKey: true }), false);
  assert.equal(isCommandPaletteShortcut({ key: "j", metaKey: true, ctrlKey: false, altKey: false }), false);
  assert.equal(shortcutLabel("MacIntel"), "⌘K");
  assert.equal(shortcutLabel("Win32"), "Ctrl K");
  assert.equal(shortcutLabel("Linux x86_64"), "Ctrl K");
});

test("admin paths stay out of the public palette", () => {
  assert.equal(isAdminPath("/admin"), true);
  assert.equal(isAdminPath("/admin/auth"), true);
  assert.equal(isAdminPath("/"), false);
  assert.equal(isAdminPath("/es/economia"), false);
});

test("economy embed paths stay out of the public palette", () => {
  assert.equal(isEmbedPath("/economy/embed"), true);
  assert.equal(isEmbedPath("/es/economia/embed"), true);
  assert.equal(isEmbedPath("/economy"), false);
});

test("locale follows the public address", () => {
  assert.equal(localeFromPath("/"), "es");
  assert.equal(localeFromPath("/es/economia"), "es");
  assert.equal(localeFromPath("/en"), "en");
  assert.equal(localeFromPath("/economy"), "en");
  assert.equal(localeFromPath("/en/ar"), "en");
});

test("Spanish sections use the live Spanish routes", () => {
  const items = sectionCommands("es");
  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  assert.equal(byId["section-home"]?.title, "Inicio");
  assert.equal(byId["section-home"]?.href, "/");
  assert.equal(byId["section-economy"]?.title, "Economía Argentina");
  assert.equal(byId["section-economy"]?.href, "/es/economia");
  assert.equal(byId["section-map"]?.href, "/ar");
  assert.equal(byId["section-ranking"]?.href, "/ar/provincia/buenos-aires");
  assert.equal(byId["section-portal"]?.href, "/es/portal");
  assert.equal(byId["section-collaborate"]?.href, "/es/colaborar");
  assert.equal(byId["section-status"]?.href, STATUS_PAGE_HREF);
  assert.equal(byId["section-openapi"]?.href, OPENAPI_HREF);
});

test("English sections use the live English routes", () => {
  const items = sectionCommands("en");
  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  assert.equal(byId["section-home"]?.title, "Home");
  assert.equal(byId["section-home"]?.href, "/en");
  assert.equal(byId["section-economy"]?.href, "/economy");
  assert.equal(byId["section-map"]?.href, "/en/ar");
  assert.equal(byId["section-ranking"]?.href, "/en/ar/provincia/buenos-aires");
  assert.equal(byId["section-portal"]?.href, "/portal");
  assert.equal(byId["section-collaborate"]?.href, "/collaborate");
});

test("economy views keep the panel permalinks in each language", () => {
  for (const locale of ["es", "en"] as const) {
    const items = economyViewCommands(locale);
    assert.equal(items.length, HOME_VIEWS.length);
    for (const view of HOME_VIEWS) {
      const found = items.find((item) => item.id === `view-${view.id}`);
      assert.ok(found, view.id);
      assert.equal(found?.title, view.label[locale]);
      assert.equal(found?.href, homeViewHref(locale, view));
    }
  }
});

test("key economy series open a series permalink on the panel of that language", () => {
  const spanish = economySeriesCommands("es");
  const english = economySeriesCommands("en");
  const ipc = spanish.find((item) => item.id === "series-cpi");
  const reserves = english.find((item) => item.id === "series-reserves");
  assert.equal(ipc?.title, "Inflación / IPC");
  assert.equal(ipc?.href, `${routePath("es", "economy")}?series=${encodeURIComponent("sspm.148.3_INIVELNAL_DICI_M_26")}`);
  assert.equal(reserves?.href, `${routePath("en", "economy")}?series=${encodeURIComponent("bcra.monetarias.1")}`);
  assert.ok(spanish.some((item) => item.title.includes("Dólar blue")));
  assert.ok(spanish.some((item) => /salario/i.test(item.title)));
  assert.ok(spanish.some((item) => /primario|financiero/i.test(item.title)));
});

test("an empty query lists sections and views, not every municipio", () => {
  const items = defaultCommands(staticCommandItems("es"));
  assert.ok(items.every((item) => item.kind === "section" || item.kind === "economy-view"));
  assert.ok(items.some((item) => item.id === "section-home"));
  assert.ok(items.some((item) => item.id === "view-fx"));
});

test("search ranks an exact title above a partial match, without accents", () => {
  const items = staticCommandItems("es");
  const ranked = filterCommands(items, "economia");
  assert.equal(ranked[0]?.id, "section-economy");
  const ipc = filterCommands(items, "inflacion");
  assert.equal(ipc[0]?.id, "series-cpi");
  const dollar = filterCommands(items, "DOLAR");
  assert.ok(dollar.some((item) => item.id === "view-fx" || item.id === "series-fx-blue"));
});

test("scoreCommand is zero when nothing matches", () => {
  const home = sectionCommands("es")[0]!;
  assert.equal(scoreCommand(home, "zzzz-no-match"), 0);
  assert.ok(scoreCommand(home, "inicio") > scoreCommand(home, "ini"));
});

test("municipio index rows become locale-aware ficha links", () => {
  const parsed = parseMunicipioIndex({
    municipios: [
      { geoId: "ar:060791", name: "Tandil", partidoCode: "06791" },
      { geoId: "ar:060056", name: "Bahía Blanca", partidoCode: "06056" },
      { geoId: 1, name: "skip" },
    ],
  });
  assert.ok(parsed);
  const spanish = municipioCommands(parsed!, "es");
  const english = municipioCommands(parsed!, "en");
  const tandilEs = spanish.find((item) => item.title === "Tandil");
  const bahiaEn = english.find((item) => item.title === "Bahía Blanca");
  assert.equal(tandilEs?.href, "/ar/municipio/060791-tandil");
  assert.equal(bahiaEn?.href, geoPath("en", "/ar/municipio/060056-bahia-blanca"));
  const ranked = filterCommands(spanish, "bahia");
  assert.equal(ranked[0]?.title, "Bahía Blanca");
});

test("geo hits become jurisdiction commands and skip broken rows", () => {
  const hits = parseGeoHits([
    { name: "Tandil", pathPrefix: "/ar/municipio/7000-tandil", jurisdictionType: "municipio", provinceName: "Buenos Aires" },
    { name: "broken" },
  ]);
  assert.equal(hits.length, 1);
  const items = jurisdictionCommands(hits, "en");
  assert.equal(items[0]?.href, "/en/ar/municipio/7000-tandil");
  assert.equal(items[0]?.subtitle, "Buenos Aires");
});

test("merge keeps the first href and drops duplicates", () => {
  const merged = mergeCommandItems(sectionCommands("es"), [
    { ...sectionCommands("es")[0]!, id: "other-home" },
    economyViewCommands("es")[0]!,
  ]);
  assert.equal(merged.filter((item) => item.href === "/").length, 1);
  assert.ok(merged.some((item) => item.id === "view-overview"));
});
