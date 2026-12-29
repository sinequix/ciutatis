// Quantile scale, missing values and ES/EN formatting for the PBA choropleth.
// Run: pnpm exec tsx --test lib/choropleth.test.ts
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import {
  MISSING_COLOR,
  SEQUENTIAL_COLORS,
  buildChoroplethScale,
  censusPopulationOf,
  choroplethAriaLabel,
  choroplethRowsFromIndex,
  choroplethTooltipHtml,
  classIndexForValue,
  classRangeLabel,
  colorForValue,
  formatChoroplethValue,
  formatRank,
  indicatorLabel,
  indicatorValue,
  legendCaption,
  medianOf,
  ownResourcesOf,
  quantile,
  quantileBreaks,
  rankChoroplethRows,
  safeRatio,
  sortedFinite,
  type ChoroplethRow,
  type MunicipioIndexLike,
} from "./choropleth";

const here = path.dirname(fileURLToPath(import.meta.url));

const index: MunicipioIndexLike = {
  comparisonYears: { transferencias: 2025, tributos: 2024 },
  municipios: [
    {
      geoId: "ar:060791",
      name: "Tandil",
      partidoCode: "06791",
      totals: { transferencias: 1000, tributos: 50 },
      ownResources: 80,
    },
    {
      geoId: "ar:060056",
      name: "Bahía Blanca",
      partidoCode: "06056",
      totals: { transferencias: 1000, tributos: 40 },
      ownResources: 100,
    },
    {
      geoId: "ar:060427",
      name: "La Matanza",
      partidoCode: "06427",
      totals: { transferencias: 2000, tributos: 20 },
      ownResources: 40,
    },
    {
      geoId: "ar:060812",
      name: "Tordillo",
      partidoCode: "06812",
      totals: { transferencias: 0, tributos: 10 },
    },
    {
      geoId: "ar:060007",
      name: "Adolfo Alsina",
      partidoCode: "06007",
      totals: { transferencias: 500 },
    },
  ],
};

const census = {
  "ar:060791": 100,
  "ar:060056": 200,
  "ar:060427": 400,
  "ar:060812": 50,
};

test("sortedFinite drops null, undefined, NaN and Infinity", () => {
  assert.deepEqual(sortedFinite([3, null, Number.NaN, 1, undefined, Number.POSITIVE_INFINITY, 2]), [1, 2, 3]);
  assert.deepEqual(sortedFinite([]), []);
});

test("quantile interpolates and handles empty or single-value samples", () => {
  assert.equal(quantile([], 0.5), null);
  assert.equal(quantile([10], 0), 10);
  assert.equal(quantile([10], 1), 10);
  assert.equal(quantile([0, 10], 0.5), 5);
  assert.equal(quantile([1, 2, 3, 4], 0), 1);
  assert.equal(quantile([1, 2, 3, 4], 1), 4);
  assert.equal(medianOf([1, 2, 3]), 2);
  assert.equal(medianOf([1, 2, 3, 4]), 2.5);
  assert.equal(medianOf([]), null);
});

test("quantileBreaks returns classCount+1 edges from min to max", () => {
  const values = [10, 20, 30, 40, 50];
  const breaks = quantileBreaks(values, 5);
  assert.equal(breaks.length, 6);
  assert.equal(breaks[0], 10);
  assert.equal(breaks[5], 50);
  assert.deepEqual(quantileBreaks([], 5), []);
  assert.deepEqual(quantileBreaks([7], 5), [7, 7, 7, 7, 7, 7]);
});

test("classIndexForValue assigns the lowest class at the minimum and the highest at the maximum", () => {
  const breaks = quantileBreaks([0, 25, 50, 75, 100], 4);
  assert.equal(classIndexForValue(0, breaks), 0);
  assert.equal(classIndexForValue(100, breaks), 3);
  assert.equal(classIndexForValue(Number.NaN, breaks), null);
  assert.equal(classIndexForValue(10, []), null);
});

test("equal values collapse onto a single usable class without NaN breaks", () => {
  const scale = buildChoroplethScale([5, 5, 5, 5], 5);
  assert.equal(scale.min, 5);
  assert.equal(scale.median, 5);
  assert.equal(scale.max, 5);
  assert.equal(scale.breaks.every((edge) => edge === 5), true);
  assert.equal(colorForValue(5, scale), SEQUENTIAL_COLORS[0]);
});

test("buildChoroplethScale ignores missing values and reports min, median and max", () => {
  const scale = buildChoroplethScale([null, 10, undefined, 30, Number.NaN, 20, Number.NEGATIVE_INFINITY]);
  assert.equal(scale.valuedCount, 3);
  assert.equal(scale.min, 10);
  assert.equal(scale.median, 20);
  assert.equal(scale.max, 30);
  assert.equal(scale.breaks.length, 6);
});

test("colorForValue uses the sequential palette and a neutral colour for missing data", () => {
  const scale = buildChoroplethScale([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 5);
  assert.equal(colorForValue(null, scale), MISSING_COLOR);
  assert.equal(colorForValue(undefined, scale), MISSING_COLOR);
  assert.equal(colorForValue(Number.NaN, scale), MISSING_COLOR);
  assert.equal(colorForValue(1, scale), SEQUENTIAL_COLORS[0]);
  assert.equal(colorForValue(10, scale), SEQUENTIAL_COLORS[4]);
  const empty = buildChoroplethScale([null, undefined]);
  assert.equal(colorForValue(1, empty), MISSING_COLOR);
  assert.equal(empty.min, null);
});

test("safeRatio never returns NaN or Infinity", () => {
  assert.equal(safeRatio(10, 2), 5);
  assert.equal(safeRatio(10, 0), null);
  assert.equal(safeRatio(null, 2), null);
  assert.equal(safeRatio(10, null), null);
  assert.equal(safeRatio(Number.NaN, 2), null);
});

test("choropleth rows use census 2022, leave missing figures blank, and rank valued municipios", () => {
  const rows = rankChoroplethRows(choroplethRowsFromIndex(index, census), "autonomy");
  const tandil = rows.find((row) => row.name === "Tandil");
  const bahia = rows.find((row) => row.name === "Bahía Blanca");
  const tordillo = rows.find((row) => row.name === "Tordillo");
  const alsina = rows.find((row) => row.name === "Adolfo Alsina");
  assert.equal(tandil?.autonomy, 0.08);
  assert.equal(bahia?.autonomy, 0.1);
  assert.equal(tordillo?.autonomy, null);
  assert.equal(alsina?.population, null);
  assert.equal(alsina?.transfersPerCapita, null);
  assert.equal(tandil?.transfersPerCapita, 10);
  assert.equal(tandil?.ownResourcesPerCapita, 0.8);
  assert.equal(bahia?.rank, 1);
  assert.equal(tandil?.rank, 2);
  assert.equal(tordillo?.rank, null);
  assert.equal(tandil?.of, 3);
  assert.equal(tandil?.pathPrefix, "/ar/municipio/060791-tandil");
});

test("tributos stand in for own resources only when both comparison years match", () => {
  const entry = { geoId: "ar:1", name: "A", partidoCode: "1", totals: { transferencias: 100, tributos: 25 } };
  assert.equal(ownResourcesOf(entry, 2025, 2024), null);
  assert.equal(ownResourcesOf(entry, 2025, 2025), 25);
  assert.equal(ownResourcesOf({ ...entry, ownResources: 40 }, 2025, 2024), 40);
  const mismatched = choroplethRowsFromIndex(
    { comparisonYears: { transferencias: 2025, tributos: 2024 }, municipios: [entry] },
    { "ar:1": 10 },
  );
  assert.equal(mismatched[0]?.autonomy, null);
  const matched = choroplethRowsFromIndex(
    { comparisonYears: { transferencias: 2025, tributos: 2025 }, municipios: [entry] },
    { "ar:1": 10 },
  );
  assert.equal(matched[0]?.autonomy, 0.25);
});

test("tied indicator values share a rank", () => {
  const tied: MunicipioIndexLike = {
    municipios: [
      { geoId: "ar:1", name: "A", partidoCode: "1", totals: { transferencias: 100 }, ownResources: 10 },
      { geoId: "ar:2", name: "B", partidoCode: "2", totals: { transferencias: 100 }, ownResources: 10 },
      { geoId: "ar:3", name: "C", partidoCode: "3", totals: { transferencias: 100 }, ownResources: 20 },
    ],
  };
  const rows = rankChoroplethRows(choroplethRowsFromIndex(tied, { "ar:1": 10, "ar:2": 10, "ar:3": 10 }), "autonomy");
  assert.equal(rows.find((row) => row.name === "C")?.rank, 1);
  assert.equal(rows.find((row) => row.name === "A")?.rank, 2);
  assert.equal(rows.find((row) => row.name === "B")?.rank, 2);
});

test("formats autonomy, money and population in Spanish and English", () => {
  assert.equal(formatChoroplethValue("autonomy", 0.081, "es"), "8,1%");
  assert.equal(formatChoroplethValue("autonomy", 0.081, "en"), "8.1%");
  assert.equal(formatChoroplethValue("autonomy", null, "es"), "Sin dato");
  assert.equal(formatChoroplethValue("autonomy", null, "en"), "No data");
  assert.match(formatChoroplethValue("transfersPerCapita", 1234.5, "es"), /1\.234,50/);
  assert.match(formatChoroplethValue("transfersPerCapita", 1234.5, "en"), /1,234\.50/);
  assert.equal(formatChoroplethValue("population", 145575, "es"), "145.575");
  assert.equal(formatChoroplethValue("population", 145575, "en"), "145,575");
  assert.equal(formatChoroplethValue("population", Number.NaN, "en"), "No data");
  assert.equal(indicatorLabel("ownResourcesPerCapita", "es"), "Recursos propios per cápita");
  assert.equal(indicatorLabel("population", "en"), "Population (2022 census)");
  assert.equal(formatRank(2, 135, "es"), "2 de 135");
  assert.equal(formatRank(2, 135, "en"), "2 of 135");
  assert.equal(formatRank(null, 135, "es"), "Sin dato");
});

test("legend captions expose min, median, max and the missing-data label", () => {
  const scale = buildChoroplethScale([10, 20, 30]);
  const es = legendCaption(scale, "population", "es");
  const en = legendCaption(scale, "population", "en");
  assert.equal(es.min, "10");
  assert.equal(es.median, "20");
  assert.equal(es.max, "30");
  assert.equal(es.missing, "Sin dato");
  assert.equal(en.missing, "No data");
  assert.match(classRangeLabel(scale, 0, "population", "es"), /10/);
});

test("tooltip HTML includes name, value, rank and a municipio link, and escapes markup", () => {
  const row: ChoroplethRow = {
    geoId: "ar:060791",
    name: `Tandil <script>`,
    partidoCode: "06791",
    pathPrefix: "/ar/municipio/060791-tandil",
    autonomy: 0.08,
    transfersPerCapita: 10,
    ownResourcesPerCapita: 0.8,
    population: 100,
    rank: 2,
    of: 135,
  };
  const html = choroplethTooltipHtml(row, "autonomy", "es", "/ar/municipio/060791-tandil");
  assert.match(html, /Tandil &lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /8,0%/);
  assert.match(html, /Puesto: 2 de 135/);
  assert.match(html, /href="\/ar\/municipio\/060791-tandil"/);
  assert.match(html, /Abrir municipio/);
  const english = choroplethTooltipHtml(row, "population", "en", "/en/ar/municipio/060791-tandil");
  assert.match(english, /Rank: 2 of 135/);
  assert.match(english, /Open municipio/);
  assert.match(choroplethAriaLabel(row, "autonomy", "es"), /Tandil/);
});

test("censusPopulationOf reads both the compact file and a plain map", () => {
  assert.equal(censusPopulationOf({ municipios: { "ar:1": 12 } }, "ar:1"), 12);
  assert.equal(censusPopulationOf({ "ar:1": 12 }, "ar:1"), 12);
  assert.equal(censusPopulationOf({ municipios: { "ar:1": 0 } }, "ar:1"), null);
  assert.equal(censusPopulationOf(null, "ar:1"), null);
});

test("the published PBA files cover 135 municipios and colour every indicator", async () => {
  const published = JSON.parse(await readFile(path.join(here, "../public/data/municipios/index.json"), "utf8")) as MunicipioIndexLike;
  const censusFile = JSON.parse(await readFile(path.join(here, "../public/data/municipios/census-2022.json"), "utf8")) as {
    municipios: Record<string, number>;
  };
  const geo = JSON.parse(await readFile(path.join(here, "../public/data/municipios/pba-partidos.geojson"), "utf8")) as {
    features: Array<{ properties: { geoId: string; partidoCode: string } }>;
  };
  assert.equal(published.municipios.length, 135);
  assert.equal(Object.keys(censusFile.municipios).length, 135);
  assert.equal(geo.features.length, 135);
  const geoIds = new Set(geo.features.map((feature) => feature.properties.geoId));
  assert.equal(published.municipios.every((row) => geoIds.has(row.geoId)), true);
  const rows = choroplethRowsFromIndex(published, censusFile);
  for (const indicator of ["autonomy", "transfersPerCapita", "ownResourcesPerCapita", "population"] as const) {
    const ranked = rankChoroplethRows(rows, indicator);
    const values = ranked.map((row) => indicatorValue(row, indicator));
    const scale = buildChoroplethScale(values);
    assert.ok(scale.valuedCount > 0);
    assert.equal(scale.breaks.every((edge) => Number.isFinite(edge)), true);
    assert.ok(ranked[0]?.rank === 1 || ranked.some((row) => row.rank === 1));
    const tandil = ranked.find((row) => row.geoId === "ar:060791");
    assert.ok(tandil);
    assert.notEqual(colorForValue(indicatorValue(tandil, indicator), scale), "");
  }
  const tandilPop = censusFile.municipios["ar:060791"];
  assert.equal(tandilPop, 145575);
});
