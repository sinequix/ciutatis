// Imports the site's TypeScript helpers directly, which needs Node 22.18 or
// newer (type stripping without a flag).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  assignRankingPositions,
  buildProvinceRanking,
  fallbackMunicipioPath,
  filterRankingRows,
  isBuenosAiresProvince,
  matchesMunicipioName,
  rankingHasInvalidNumber,
  rankingRowsFromIndex,
  sortRankingRows,
} from "../../app/geo/provinceRanking.ts";

const here = path.dirname(fileURLToPath(import.meta.url));

const index = {
  schema: "ciutatis.municipio-finance-index/2",
  retrievedAt: "2026-12-15",
  comparisonYears: { transferencias: 2025, tributos: 2024 },
  municipios: [
    {
      geoId: "ar:060791",
      name: "Tandil",
      partidoCode: "06791",
      population: { year: 2025, value: 100, projected: true },
      totals: { transferencias: 1000, tributos: 50 },
      ownResources: 80,
    },
    {
      geoId: "ar:060056",
      name: "Bahía Blanca",
      partidoCode: "06056",
      population: { year: 2025, value: 200, projected: true },
      totals: { transferencias: 1000, tributos: 40 },
      ownResources: 100,
    },
    {
      geoId: "ar:060427",
      name: "La Matanza",
      partidoCode: "06427",
      population: { year: 2025, value: 400, projected: true },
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
      population: { year: 2025, value: 0, projected: true },
      totals: { transferencias: 500 },
    },
  ],
};

const ipc = {
  schema: "ciutatis.ipc-nacional/1",
  seriesId: "x",
  title: "IPC",
  publisher: "INDEC",
  license: "CC BY 4.0",
  datasetUrl: "https://example.test",
  unit: "índice",
  baseYear: 2025,
  months: { "2024-01": 100, "2025-01": 200 },
  years: {
    "2024": { average: 100, months: 12 },
    "2025": { average: 200, months: 12 },
  },
};

test("filters municipios by name without caring about accents or case", () => {
  assert.equal(matchesMunicipioName("Bahía Blanca", "bahia"), true);
  assert.equal(matchesMunicipioName("Bahía Blanca", "TANDIL"), false);
  const rows = rankingRowsFromIndex(index);
  assert.deepEqual(
    filterRankingRows(rows, "la").map((row) => row.name),
    ["Bahía Blanca", "La Matanza"],
  );
  assert.equal(filterRankingRows(rows, "  ").length, rows.length);
});

test("sorts by population, transfers, taxes, autonomy and per capita in both directions", () => {
  const rows = rankingRowsFromIndex(index);
  assert.deepEqual(
    sortRankingRows(rows, "population", "desc").map((row) => row.name),
    ["La Matanza", "Bahía Blanca", "Tandil", "Adolfo Alsina", "Tordillo"],
  );
  assert.deepEqual(
    sortRankingRows(rows, "population", "asc")
      .filter((row) => row.population != null)
      .map((row) => row.name),
    ["Tandil", "Bahía Blanca", "La Matanza"],
  );
  assert.equal(sortRankingRows(rows, "transferencias", "desc")[0].name, "La Matanza");
  assert.equal(sortRankingRows(rows, "tributos", "asc").find((row) => row.tributos != null).name, "Tordillo");
  assert.equal(sortRankingRows(rows, "autonomy", "desc")[0].name, "Bahía Blanca");
  assert.equal(sortRankingRows(rows, "perCapitaTransferencias", "desc")[0].name, "Tandil");
  assert.equal(sortRankingRows(rows, "perCapitaTributos", "desc")[0].name, "Tandil");
});

test("assigns ranking positions, shares ties, and leaves missing values unranked", () => {
  const ranked = assignRankingPositions(sortRankingRows(rankingRowsFromIndex(index), "transferencias", "desc"), "transferencias");
  assert.deepEqual(
    ranked.map((row) => [row.name, row.rank, row.transferencias]),
    [
      ["La Matanza", 1, 2000],
      ["Bahía Blanca", 2, 1000],
      ["Tandil", 2, 1000],
      ["Adolfo Alsina", 4, 500],
      ["Tordillo", 5, 0],
    ],
  );
  const byPopulation = assignRankingPositions(sortRankingRows(rankingRowsFromIndex(index), "population", "desc"), "population");
  assert.equal(byPopulation.find((row) => row.name === "Tordillo").rank, null);
  assert.equal(byPopulation.find((row) => row.name === "Adolfo Alsina").rank, null);
  assert.equal(byPopulation[0].rank, 1);
});

test("keeps provincial rank after a name filter", () => {
  const visible = buildProvinceRanking(index, "tandil", "population", "desc");
  assert.equal(visible.length, 1);
  assert.equal(visible[0].name, "Tandil");
  assert.equal(visible[0].rank, 3);
});

test("never returns NaN or Infinity for missing population, zero totals or missing IPC", () => {
  const rows = rankingRowsFromIndex(index);
  assert.equal(rankingHasInvalidNumber(rows), false);
  const tordillo = rows.find((row) => row.name === "Tordillo");
  assert.equal(tordillo.autonomy, null);
  assert.equal(tordillo.perCapitaTransferencias, null);
  const alsina = rows.find((row) => row.name === "Adolfo Alsina");
  assert.equal(alsina.population, null);
  assert.equal(alsina.perCapitaTransferencias, null);
  assert.equal(alsina.autonomy, null);
  const realWithoutIpc = rankingRowsFromIndex(index, { mode: "real", ipc: null });
  assert.equal(realWithoutIpc.every((row) => row.transferencias == null && row.perCapitaTransferencias == null), true);
  assert.equal(rankingHasInvalidNumber(realWithoutIpc), false);
});

test("real amounts use the IPC of each series year and keep autonomy unchanged", () => {
  const nominal = rankingRowsFromIndex(index).find((row) => row.name === "Tandil");
  const real = rankingRowsFromIndex(index, { mode: "real", ipc }).find((row) => row.name === "Tandil");
  assert.equal(nominal.transferencias, 1000);
  assert.equal(real.transferencias, 1000);
  assert.equal(real.tributos, 100);
  assert.equal(real.autonomy, nominal.autonomy);
  assert.equal(real.autonomy, 0.08);
  assert.equal(real.perCapitaTransferencias, 10);
});

test("builds a fallback municipio path and detects the Buenos Aires province page", () => {
  assert.equal(fallbackMunicipioPath(index.municipios[0]), "/ar/municipio/060791-tandil");
  assert.equal(fallbackMunicipioPath(index.municipios[1]), "/ar/municipio/060056-bahia-blanca");
  assert.equal(isBuenosAiresProvince({ id: "ar:06", level: "provincia" }), true);
  assert.equal(isBuenosAiresProvince({ id: "ar:06", level: "municipio" }), false);
  assert.equal(isBuenosAiresProvince({ id: "ar:02", level: "provincia" }), false);
});

test("the published index ranks all 135 municipios without invalid numbers", async () => {
  const published = JSON.parse(await readFile(path.join(here, "../../public/data/municipios/index.json"), "utf8"));
  assert.equal(published.municipios.length, 135);
  const ranked = buildProvinceRanking(published, "", "perCapitaTransferencias", "desc");
  assert.equal(ranked.length, 135);
  assert.equal(rankingHasInvalidNumber(ranked), false);
  assert.equal(ranked[0].rank, 1);
  assert.ok(ranked.every((row) => row.pathPrefix.startsWith("/ar/municipio/")));
  const tandil = ranked.find((row) => row.geoId === "ar:060791");
  assert.ok(tandil);
  assert.ok(tandil.autonomy != null && tandil.autonomy > 0 && tandil.autonomy < 1);
});
