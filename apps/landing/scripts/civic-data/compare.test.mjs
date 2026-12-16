// Imports the site's TypeScript helpers directly, which needs Node 22.18 or
// newer (type stripping without a flag).
import assert from "node:assert/strict";
import test from "node:test";

import { annualCsv, closestByPopulation, perCapita, rankPerCapita } from "../../app/geo/municipioCompare.ts";

const index = {
  schema: "ciutatis.municipio-finance-index/2",
  retrievedAt: "2026-12-15",
  comparisonYears: { transferencias: 2025, tributos: 2024 },
  municipios: [
    { geoId: "a", name: "A", partidoCode: "1", population: { year: 2025, value: 100, projected: true }, totals: { transferencias: 1000 } },
    { geoId: "b", name: "B", partidoCode: "2", population: { year: 2025, value: 200, projected: true }, totals: { transferencias: 1000 } },
    { geoId: "c", name: "C", partidoCode: "3", population: { year: 2025, value: 90, projected: true }, totals: { transferencias: 2700 } },
    { geoId: "d", name: "D", partidoCode: "4", totals: { transferencias: 50 } },
  ],
};

test("per capita needs both a total and a population", () => {
  assert.equal(perCapita(index.municipios[0], "transferencias"), 10);
  assert.equal(perCapita(index.municipios[0], "tributos"), null);
  assert.equal(perCapita(index.municipios[3], "transferencias"), null);
});

test("ranks per capita from most to least and gives the median", () => {
  assert.deepEqual(rankPerCapita(index, "transferencias", "a"), { value: 10, rank: 2, of: 3, median: 10 });
  assert.equal(rankPerCapita(index, "transferencias", "c").rank, 1);
  assert.equal(rankPerCapita(index, "transferencias", "d"), null);
});

test("picks the municipio with the closest population", () => {
  assert.equal(closestByPopulation(index, "a").geoId, "c");
  assert.equal(closestByPopulation(index, "d"), null);
});

test("exports one CSV row per series, year and concept, quoting commas", () => {
  const csv = annualCsv("ar:060791", "Tandil", {
    transferencias: { years: [{ year: 2025, monthsReported: 12, total: 3, byConcept: { "Fondo, especial": 1, "Coparticipación Bruta": 2 } }] },
  });
  assert.equal(
    csv,
    'geo_id,municipio,serie,anio,meses_informados,concepto,monto_pesos_corrientes\n' +
      'ar:060791,Tandil,transferencias,2025,12,"Fondo, especial",1\n' +
      "ar:060791,Tandil,transferencias,2025,12,Coparticipación Bruta,2\n",
  );
});

test("CSV text that looks like a formula is kept as text", () => {
  const csv = annualCsv("x", "=Evil", {
    tributos: { years: [{ year: 2024, monthsReported: 12, total: -5, byConcept: { "+Concepto": -5 } }] },
  });
  assert.equal(csv.split("\n")[1], "x,'=Evil,tributos,2024,12,'+Concepto,-5");
});
