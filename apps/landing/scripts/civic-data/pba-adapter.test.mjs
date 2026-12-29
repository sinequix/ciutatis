import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { pbaAdapter, recordsFromLegacyPbaFile } from "./adapters/pba.mjs";
import { fiscalAutonomyOfYear, ownResourcesOfYear, populationForYear } from "../../app/geo/municipioFinance.ts";
import { SCHEMA_VERSION, assertLegacyPbaIndex, assertLegacyPbaMunicipioFile } from "./schema-v3.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, "..", "..", "public", "data", "municipios");

const TRANSFERS = `anio,mes,municipio_id,municipio_nombre,concepto,monto
2024,1,06791,Tandil,Coparticipación Bruta,180
2024,1,06791,Tandil,Descentralización Tributaria,20
`;

test("PBA adapter metadata matches province 06", () => {
  assert.equal(pbaAdapter.id, "pba");
  assert.equal(pbaAdapter.provinceCode, "06");
  assert.equal(pbaAdapter.license, "CC BY 4.0");
  assert.equal(typeof pbaAdapter.parse, "function");
  assert.equal(typeof pbaAdapter.validate, "function");
});

test("published PBA JSON files keep the legacy schema and normalize to v3", async () => {
  const names = (await readdir(dataDir)).filter((name) => /^ar-06\d{4}\.json$/.test(name)).sort();
  assert.equal(names.length, 135);
  const files = [];
  for (const name of names) {
    const file = JSON.parse(await readFile(path.join(dataDir, name), "utf8"));
    files.push(assertLegacyPbaMunicipioFile(file));
  }
  const index = JSON.parse(await readFile(path.join(dataDir, "index.json"), "utf8"));
  assertLegacyPbaIndex(index);
  assert.equal(index.municipios.length, 135);

  const records = pbaAdapter.parse({ files });
  assert.ok(records.length > 135);
  for (const record of records) {
    assert.equal(record.schemaVersion, SCHEMA_VERSION);
    assert.equal(record.provinceCode, "06");
    assert.equal(pbaAdapter.validate(record).ok, true);
  }

  const tandilFile = files.find((file) => file.geoId === "ar:060791");
  const year2025 = tandilFile.series.transferencias.years.find((row) => row.year === 2025);
  const tax2025 = tandilFile.series.tributos.years.find((row) => row.year === 2025);
  const normalized = records.find((row) => row.jurisdictionCode === "ar:060791" && row.year === 2025);
  const own = ownResourcesOfYear(year2025, tax2025);
  const population = populationForYear(tandilFile.population, 2025);
  assert.equal(normalized.totalRevenue, year2025.total);
  assert.equal(normalized.ownSourceRevenue, own);
  assert.equal(normalized.transfers, Math.round((year2025.total - own) * 100) / 100);
  assert.equal(normalized.fiscalAutonomyRatio, fiscalAutonomyOfYear(year2025, tax2025));
  assert.equal(normalized.population, population.value);
  assert.equal(normalized.perCapita.totalRevenue, year2025.total / population.value);
});

test("PBA adapter can parse the published transfer CSV format used by existing tests", () => {
  const records = pbaAdapter.parse({
    transferenciasCsv: TRANSFERS,
    capturedAt: "2026-12-29",
  });
  assert.equal(records.length, 1);
  assert.equal(records[0].jurisdictionCode, "ar:060791");
  assert.equal(records[0].ownSourceRevenue, 20);
  assert.equal(records[0].totalRevenue, 200);
  assert.equal(records[0].transfers, 180);
  assert.equal(records[0].fiscalAutonomyRatio, 0.1);
});

test("legacy file reader refuses a rewritten schema", () => {
  assert.throws(() => recordsFromLegacyPbaFile({ schema: "subnational-finance-v3" }), /incompatible/);
});
