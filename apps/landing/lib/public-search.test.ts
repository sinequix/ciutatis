// Civic search filters: text, jurisdiction type, fiscal coverage, facet counts.
// Run: pnpm --filter @ciutatis/landing exec tsx --test lib/public-search.test.ts
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import {
  CIVIC_FISCAL_FILTERS,
  CIVIC_JURISDICTION_FILTERS,
  DEFAULT_CIVIC_SEARCH_FILTERS,
  canonicalJurisdictionType,
  civicSearchFacets,
  civicSearchableFromGeo,
  civicSearchableFromRegionResult,
  filterCivicItems,
  filterRegionSearchResults,
  fiscalGeoIdsFromIndex,
  geoIdFromPathPrefix,
  hasActiveCivicFilters,
  hasPublishedFiscalData,
  normalizeCivicText,
  parseCivicFiscalFilter,
  parseCivicJurisdictionFilter,
  type CivicSearchable,
  type GeoEntity,
  type RegionSearchResult,
} from "./public-search";

function entity(partial: Partial<GeoEntity> & Pick<GeoEntity, "id" | "name" | "jurisdictionType">): GeoEntity {
  return {
    countryCode: "ar",
    level: partial.jurisdictionType,
    slug: partial.name.toLowerCase().replace(/\s+/g, "-"),
    pathPrefix: `/ar/${partial.jurisdictionType}/${partial.id.includes(":") ? partial.id.split(":")[1] : partial.id}-${partial.name.toLowerCase().replace(/\s+/g, "-")}`,
    parentId: null,
    provinceName: "Buenos Aires",
    parentName: "Buenos Aires",
    lat: null,
    lon: null,
    osmType: null,
    osmId: null,
    claimed: false,
    category: null,
    ...partial,
  };
}

const tandil = entity({ id: "ar:060791", name: "Tandil", jurisdictionType: "municipio" });
const bahia = entity({ id: "ar:060056", name: "Bahía Blanca", jurisdictionType: "municipio" });
const laPlata = entity({ id: "ar:060441", name: "La Plata", jurisdictionType: "municipio" });
const cordobaCity = entity({
  id: "ar:140140",
  name: "Córdoba",
  jurisdictionType: "municipio",
  provinceName: "Córdoba",
  parentName: "Córdoba",
});
const buenosAires = entity({
  id: "ar:06",
  name: "Buenos Aires",
  jurisdictionType: "provincia",
  provinceName: "Buenos Aires",
  parentName: "Argentina",
});
const tandilPartido = entity({ id: "ar:06-791", name: "Tandil", jurisdictionType: "partido" });
const palermo = entity({
  id: "ar:02-001",
  name: "Palermo",
  jurisdictionType: "barrio",
  provinceName: "Ciudad Autónoma de Buenos Aires",
  parentName: "Comuna 14",
});
const comuna14 = entity({
  id: "ar:02-14",
  name: "Comuna 14",
  jurisdictionType: "comuna",
  provinceName: "Ciudad Autónoma de Buenos Aires",
  parentName: "Ciudad Autónoma de Buenos Aires",
});
const villaItalia = entity({ id: "ar:loc:1", name: "Villa Italia", jurisdictionType: "localidad" });

const SAMPLE: CivicSearchable[] = [
  civicSearchableFromGeo(buenosAires),
  civicSearchableFromGeo(tandil),
  civicSearchableFromGeo(bahia),
  civicSearchableFromGeo(laPlata),
  civicSearchableFromGeo(cordobaCity),
  civicSearchableFromGeo(tandilPartido),
  civicSearchableFromGeo(comuna14),
  civicSearchableFromGeo(palermo),
  civicSearchableFromGeo(villaItalia),
];

const FISCAL_IDS = new Set(["ar:060791", "ar:060056", "ar:060441"]);

test("normalizeCivicText strips accents, case, and surrounding space", () => {
  assert.equal(normalizeCivicText("Bahía Blanca"), "bahia blanca");
  assert.equal(normalizeCivicText("  CÓRDOBA  "), "cordoba");
  assert.equal(normalizeCivicText("José C. Paz"), "jose c. paz");
  assert.equal(normalizeCivicText(""), "");
});

test("canonicalJurisdictionType maps partido to departamento and keeps real types", () => {
  assert.equal(canonicalJurisdictionType("partido"), "departamento");
  assert.equal(canonicalJurisdictionType("Municipio"), "municipio");
  assert.equal(canonicalJurisdictionType("ciudad-autonoma"), "ciudad-autonoma");
  assert.equal(canonicalJurisdictionType("nacion"), "pais");
});

test("parse helpers keep unknown values on the backward-compatible defaults", () => {
  assert.equal(parseCivicJurisdictionFilter(undefined), "all");
  assert.equal(parseCivicJurisdictionFilter("municipio"), "municipio");
  assert.equal(parseCivicJurisdictionFilter("partido"), "departamento");
  assert.equal(parseCivicJurisdictionFilter("not-a-type"), "all");
  assert.equal(parseCivicFiscalFilter(undefined), "all");
  assert.equal(parseCivicFiscalFilter("with_fiscal_data"), "with_fiscal_data");
  assert.equal(parseCivicFiscalFilter("without_fiscal_data"), "without_fiscal_data");
  assert.equal(parseCivicFiscalFilter("maybe"), "all");
  assert.deepEqual(DEFAULT_CIVIC_SEARCH_FILTERS, { query: "", jurisdiction: "all", fiscal: "all" });
  assert.equal(hasActiveCivicFilters(DEFAULT_CIVIC_SEARCH_FILTERS), false);
  assert.equal(hasActiveCivicFilters({ query: "tandil", jurisdiction: "all", fiscal: "all" }), true);
});

test("empty filters return every item in the original order", () => {
  const filtered = filterCivicItems(SAMPLE, DEFAULT_CIVIC_SEARCH_FILTERS, FISCAL_IDS);
  assert.deepEqual(
    filtered.map((item) => item.id),
    SAMPLE.map((item) => item.id),
  );
});

test("text search is accent-insensitive and matches parent names", () => {
  const byAccent = filterCivicItems(SAMPLE, { query: "bahia", jurisdiction: "all", fiscal: "all" }, FISCAL_IDS);
  assert.deepEqual(
    byAccent.map((item) => item.name),
    ["Bahía Blanca"],
  );

  const byParent = filterCivicItems(SAMPLE, { query: "comuna 14", jurisdiction: "all", fiscal: "all" }, FISCAL_IDS);
  assert.deepEqual(
    byParent.map((item) => item.name).sort(),
    ["Comuna 14", "Palermo"],
  );
});

test("jurisdiction filter keeps only the selected type and treats partido as departamento", () => {
  const municipios = filterCivicItems(SAMPLE, { query: "", jurisdiction: "municipio", fiscal: "all" }, FISCAL_IDS);
  assert.ok(municipios.every((item) => item.jurisdictionType === "municipio"));
  assert.equal(municipios.length, 4);

  const departamentos = filterCivicItems(SAMPLE, { query: "", jurisdiction: "departamento", fiscal: "all" }, FISCAL_IDS);
  assert.deepEqual(
    departamentos.map((item) => item.name),
    ["Tandil"],
  );
  assert.equal(departamentos[0]?.jurisdictionType, "partido");
});

test("fiscal coverage uses the published geo ids", () => {
  assert.equal(hasPublishedFiscalData(civicSearchableFromGeo(tandil), FISCAL_IDS), true);
  assert.equal(hasPublishedFiscalData(civicSearchableFromGeo(cordobaCity), FISCAL_IDS), false);
  assert.equal(hasPublishedFiscalData(civicSearchableFromGeo(buenosAires), FISCAL_IDS), false);

  const withFiscal = filterCivicItems(
    SAMPLE,
    { query: "", jurisdiction: "all", fiscal: "with_fiscal_data" },
    FISCAL_IDS,
  );
  assert.deepEqual(
    withFiscal.map((item) => item.id).sort(),
    ["ar:060056", "ar:060441", "ar:060791"],
  );

  const withoutFiscal = filterCivicItems(
    SAMPLE,
    { query: "tandil", jurisdiction: "municipio", fiscal: "without_fiscal_data" },
    FISCAL_IDS,
  );
  assert.equal(withoutFiscal.length, 0);
});

test("text, type, and fiscal filters combine deterministically", () => {
  const filtered = filterCivicItems(
    SAMPLE,
    { query: "TAN", jurisdiction: "municipio", fiscal: "with_fiscal_data" },
    FISCAL_IDS,
  );
  assert.deepEqual(
    filtered.map((item) => item.name),
    ["Tandil"],
  );
});

test("facet counts ignore the facet being counted and respect the other filters", () => {
  const facets = civicSearchFacets(SAMPLE, { query: "", jurisdiction: "municipio", fiscal: "all" }, FISCAL_IDS);

  assert.equal(facets.total, SAMPLE.length);
  assert.equal(facets.jurisdiction.all, SAMPLE.length);
  assert.equal(facets.jurisdiction.municipio, 4);
  assert.equal(facets.jurisdiction.provincia, 1);
  assert.equal(facets.jurisdiction.departamento, 1);
  assert.equal(facets.jurisdiction.comuna, 1);
  assert.equal(facets.jurisdiction.localidad, 1);
  assert.equal(facets.fiscal.all, 4);
  assert.equal(facets.fiscal.with_fiscal_data, 3);
  assert.equal(facets.fiscal.without_fiscal_data, 1);

  const fiscalFacets = civicSearchFacets(
    SAMPLE,
    { query: "plata", jurisdiction: "all", fiscal: "with_fiscal_data" },
    FISCAL_IDS,
  );
  assert.equal(fiscalFacets.jurisdiction.municipio, 1);
  assert.equal(fiscalFacets.jurisdiction.provincia, 0);
  assert.equal(fiscalFacets.fiscal.with_fiscal_data, 1);
  assert.equal(fiscalFacets.fiscal.all, 1);
});

test("fiscalGeoIdsFromIndex reads the published PBA municipio index", async () => {
  const raw = JSON.parse(
    await readFile(new URL("../public/data/municipios/index.json", import.meta.url), "utf8"),
  ) as unknown;
  const ids = fiscalGeoIdsFromIndex(raw);
  const municipios = (raw as { municipios?: unknown[] }).municipios ?? [];
  assert.equal(ids.size, municipios.length);
  assert.ok(ids.size > 0);
  assert.equal(ids.has("ar:060791"), true);
  assert.equal(ids.has("ar:060056"), true);
  assert.equal(ids.has("ar:06"), false);
  assert.equal(fiscalGeoIdsFromIndex(null).size, 0);
  assert.equal(fiscalGeoIdsFromIndex({ municipios: [{ geoId: 12 }] }).size, 0);
});

test("region results adapt into civic search rows without dropping geo entities", () => {
  const geoResult: RegionSearchResult = { kind: "geo", entity: tandil };
  const adapted = civicSearchableFromRegionResult(geoResult);
  assert.equal(adapted?.id, "ar:060791");
  assert.equal(adapted?.jurisdictionType, "municipio");
  assert.equal(adapted?.name, "Tandil");

  const nominatim: RegionSearchResult = {
    kind: "nominatim",
    result: {
      place_id: 1,
      osm_type: "relation",
      osm_id: 2,
      display_name: "Tandil, Buenos Aires, Argentina",
      lat: "-37.3",
      lon: "-59.1",
      type: "administrative",
      class: "boundary",
    },
  };
  const osm = civicSearchableFromRegionResult(nominatim);
  assert.equal(osm?.name, "Tandil");
  assert.equal(osm?.hasFiscalDataHint, false);
  assert.equal(osm?.jurisdictionType, "nominatim");
});

test("place results resolve published fiscal ids from a real municipio path", () => {
  assert.equal(geoIdFromPathPrefix("/ar/municipio/060791-tandil"), "ar:060791");
  assert.equal(geoIdFromPathPrefix("/ar/partido/06791-tandil"), "ar:06791");
  assert.equal(geoIdFromPathPrefix("/ar/localidad/06791050-tandil"), "ar:06791050");
  assert.equal(geoIdFromPathPrefix("/ar/municipio/7000-tandil"), null);
  assert.equal(geoIdFromPathPrefix("/ar/provincia/buenos-aires"), null);

  const place: RegionSearchResult = {
    kind: "place",
    place: {
      kind: "place",
      id: "place-tandil",
      name: "Tandil",
      municipalityName: "Tandil",
      countryCode: "ar",
      countryName: "Argentina",
      jurisdictionType: "municipio",
      jurisdictionLabel: "Municipio",
      postalCode: "7000",
      citySlug: "tandil",
      parentSubdivisionName: "Buenos Aires",
      pathPrefix: "/ar/municipio/060791-tandil",
      url: "https://ciutatis.com/ar/municipio/060791-tandil",
      latitude: null,
      longitude: null,
      osmType: null,
      osmId: null,
    },
  };
  const adapted = civicSearchableFromRegionResult(place);
  assert.equal(adapted?.geoId, "ar:060791");
  assert.equal(hasPublishedFiscalData(adapted!, FISCAL_IDS), true);

  const filtered = filterRegionSearchResults(
    [place, { kind: "geo", entity: cordobaCity }],
    { query: "", jurisdiction: "municipio", fiscal: "with_fiscal_data" },
    FISCAL_IDS,
  );
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0]?.kind, "place");
});

test("nominatim fallbacks stay visible only when type and fiscal filters are all", () => {
  const nominatim: RegionSearchResult = {
    kind: "nominatim",
    result: {
      place_id: 1,
      osm_type: "relation",
      osm_id: 2,
      display_name: "Tandil, Buenos Aires, Argentina",
      lat: "-37.3",
      lon: "-59.1",
      type: "administrative",
      class: "boundary",
    },
  };
  const geo: RegionSearchResult = { kind: "geo", entity: tandil };
  const rows = [geo, nominatim];

  assert.equal(
    filterRegionSearchResults(rows, { query: "", jurisdiction: "all", fiscal: "all" }, FISCAL_IDS).length,
    2,
  );
  assert.deepEqual(
    filterRegionSearchResults(rows, { query: "", jurisdiction: "municipio", fiscal: "all" }, FISCAL_IDS).map(
      (row) => row.kind,
    ),
    ["geo"],
  );
  assert.deepEqual(
    filterRegionSearchResults(rows, { query: "", jurisdiction: "all", fiscal: "with_fiscal_data" }, FISCAL_IDS).map(
      (row) => row.kind,
    ),
    ["geo"],
  );
  assert.deepEqual(
    filterRegionSearchResults(rows, { query: "", jurisdiction: "all", fiscal: "without_fiscal_data" }, FISCAL_IDS).map(
      (row) => row.kind,
    ),
    ["nominatim"],
  );
});

test("typed filter lists stay exhaustive for chips", () => {
  assert.deepEqual([...CIVIC_JURISDICTION_FILTERS], [
    "all",
    "pais",
    "provincia",
    "ciudad-autonoma",
    "municipio",
    "departamento",
    "comuna",
    "localidad",
    "barrio",
  ]);
  assert.deepEqual([...CIVIC_FISCAL_FILTERS], ["all", "with_fiscal_data", "without_fiscal_data"]);
});
