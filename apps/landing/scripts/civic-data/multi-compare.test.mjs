// Imports the site's TypeScript helpers directly, which needs Node 22.18 or
// newer (type stripping without a flag).
import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_COMPARE_MUNICIPIOS,
  clampCompareGeoIds,
  comparisonCsv,
  parseCompareQuery,
  resolveCompareSelection,
  serializeCompareQuery,
} from "../../app/geo/municipioCompare.ts";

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
    },
    {
      geoId: "ar:060427",
      name: "La Matanza",
      partidoCode: "06427",
      population: { year: 2025, value: 400, projected: true },
      totals: { transferencias: 2000, tributos: 20 },
    },
    {
      geoId: "ar:060056",
      name: "Bahía Blanca",
      partidoCode: "06056",
      population: { year: 2025, value: 200, projected: true },
      totals: { transferencias: 1000, tributos: 40 },
    },
    {
      geoId: "ar:060441",
      name: "La Plata",
      partidoCode: "06441",
      population: { year: 2025, value: 300, projected: true },
      totals: { transferencias: 1500, tributos: 30 },
    },
    {
      geoId: "ar:060658",
      name: "Quilmes",
      partidoCode: "06658",
      population: { year: 2025, value: 250, projected: true },
      totals: { transferencias: 1200, tributos: 25 },
    },
    {
      geoId: "ar:060812",
      name: "Tordillo",
      partidoCode: "06812",
      totals: { transferencias: 10, tributos: 5 },
    },
  ],
};

const ipc = {
  baseYear: 2025,
  years: {
    2024: { average: 100, months: 12 },
    2025: { average: 200, months: 12 },
  },
};

test("parses compare codes and mode from the query string", () => {
  assert.deepEqual(parseCompareQuery("?compare=060791,060427&mode=per_capita"), {
    codes: ["060791", "060427"],
    mode: "per_capita",
  });
  assert.deepEqual(parseCompareQuery("compare=060791&mode=real"), { codes: ["060791"], mode: "real" });
  assert.deepEqual(parseCompareQuery("?mode=unknown"), { codes: [], mode: null });
});

test("serializes compare codes with a literal comma and keeps other query params", () => {
  const query = serializeCompareQuery("?foo=1", ["ar:060791", "ar:060427"], "per_capita", index);
  assert.equal(query, "?foo=1&compare=060791,060427&mode=per_capita");
  assert.deepEqual(parseCompareQuery(query), { codes: ["060791", "060427"], mode: "per_capita" });
});

test("ignores invalid codes without dropping the current municipio", () => {
  assert.deepEqual(resolveCompareSelection(index, "ar:060791", ["060427", "nope", "ar:060056", ""]), [
    "ar:060791",
    "ar:060427",
    "ar:060056",
  ]);
  assert.deepEqual(resolveCompareSelection(index, "ar:060791", ["zzz"]), ["ar:060791"]);
});

test("keeps at most five municipios", () => {
  assert.equal(MAX_COMPARE_MUNICIPIOS, 5);
  const six = ["ar:060791", "ar:060427", "ar:060056", "ar:060441", "ar:060658", "ar:060812"];
  assert.deepEqual(clampCompareGeoIds(six), six.slice(0, 5));
  assert.deepEqual(
    resolveCompareSelection(index, "ar:060791", ["060427", "060056", "060441", "060658", "060812"]),
    ["ar:060791", "ar:060427", "ar:060056", "ar:060441", "ar:060658"],
  );
});

test("exports the comparison table with locale headers and safe CSV quoting", () => {
  const entries = [
    { ...index.municipios[0], name: "Tandil, ciudad" },
    { ...index.municipios[1], name: "=La Matanza" },
  ];
  const csvEs = comparisonCsv("es", "per_capita", index, entries, ipc);
  assert.equal(
    csvEs.split("\n")[0],
    "Municipio,Código,Población,Transferencias provinciales 2025 (por habitante),Tributos provinciales 2024 (por habitante)",
  );
  assert.equal(csvEs.split("\n")[1], '"Tandil, ciudad","060791",100,10,0.5');
  assert.equal(csvEs.split("\n")[2], "'=La Matanza,\"060427\",400,5,0.05");

  const csvEn = comparisonCsv("en", "nominal", index, [index.municipios[0]], ipc);
  assert.equal(
    csvEn,
    "Municipality,Code,Population,Provincial transfers 2025 (current pesos),Provincial taxes 2024 (current pesos)\n" +
      'Tandil,"060791",100,1000,50\n',
  );

  const csvReal = comparisonCsv("en", "real", index, [index.municipios[0]], ipc);
  assert.equal(
    csvReal.split("\n")[0],
    "Municipality,Code,Population,Provincial transfers 2025 (constant pesos of 2025),Provincial taxes 2024 (constant pesos of 2025)",
  );
  assert.equal(csvReal.split("\n")[1], 'Tandil,"060791",100,1000,100');
});
