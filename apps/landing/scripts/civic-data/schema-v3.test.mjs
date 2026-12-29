import assert from "node:assert/strict";
import test from "node:test";

import {
  CURRENCY,
  SCHEMA_ID,
  SCHEMA_VERSION,
  assertLegacyPbaIndex,
  assertLegacyPbaMunicipioFile,
  fiscalAutonomyRatio,
  parseArgentineAmount,
  parseCsv,
  parseDotDecimal,
  perCapitaAmount,
  validateAdapter,
  validateNormalizedRecord,
  withDerivedFields,
} from "./schema-v3.mjs";

const valid = () => withDerivedFields({
  schemaVersion: SCHEMA_VERSION,
  jurisdictionCode: "ar:02",
  provinceCode: "02",
  name: "Ciudad Autónoma de Buenos Aires",
  year: 2024,
  population: 100,
  totalRevenue: 300,
  ownSourceRevenue: 200,
  transfers: 100,
  currency: CURRENCY,
  source: {
    name: "TEST FIXTURE source",
    url: "https://example.test/source",
    license: "CC-BY-2.5-AR",
  },
  capturedAt: "2026-12-29",
  methodologyNotes: "TEST FIXTURE record",
});

test("schema id and version stay on the v3 contract", () => {
  assert.equal(SCHEMA_ID, "subnational-finance-v3");
  assert.equal(SCHEMA_VERSION, 3);
});

test("a complete v3 record validates and derives per capita and autonomy", () => {
  const record = valid();
  assert.deepEqual(record.perCapita, { totalRevenue: 3, ownSourceRevenue: 2, transfers: 1 });
  assert.equal(record.fiscalAutonomyRatio, 200 / 300);
  assert.equal(validateNormalizedRecord(record).ok, true);
});

test("null revenue fields stay valid when the source does not publish them", () => {
  const record = withDerivedFields({
    ...valid(),
    population: null,
    totalRevenue: null,
    transfers: null,
    ownSourceRevenue: 200,
  });
  assert.equal(record.perCapita.ownSourceRevenue, null);
  assert.equal(record.fiscalAutonomyRatio, null);
  assert.equal(validateNormalizedRecord(record).ok, true);
});

test("the validator rejects a wrong version, currency, province and broken ratios", () => {
  assert.equal(validateNormalizedRecord({ ...valid(), schemaVersion: 2 }).ok, false);
  assert.equal(validateNormalizedRecord({ ...valid(), currency: "USD" }).ok, false);
  assert.equal(validateNormalizedRecord({ ...valid(), provinceCode: "99" }).ok, false);
  assert.equal(validateNormalizedRecord({ ...valid(), year: 1899 }).ok, false);
  const broken = { ...valid(), perCapita: { totalRevenue: 99, ownSourceRevenue: 2, transfers: 1 } };
  assert.equal(validateNormalizedRecord(broken).ok, false);
  const mismatch = { ...valid(), totalRevenue: 999 };
  mismatch.perCapita = { totalRevenue: 9.99, ownSourceRevenue: 2, transfers: 1 };
  mismatch.fiscalAutonomyRatio = 200 / 999;
  assert.match(validateNormalizedRecord(mismatch).errors.join(" "), /ownSourceRevenue \+ transfers/);
});

test("per capita and fiscal autonomy never return NaN or Infinity", () => {
  assert.equal(perCapitaAmount(1000, 0), null);
  assert.equal(perCapitaAmount(1000, null), null);
  assert.equal(fiscalAutonomyRatio(20, 0), null);
  assert.equal(fiscalAutonomyRatio(null, 200), null);
  assert.equal(perCapitaAmount(1000, 100), 10);
  assert.equal(fiscalAutonomyRatio(20, 200), 0.1);
});

test("CSV parsing accepts comma or semicolon tables and trims cells", () => {
  assert.deepEqual(parseCsv("a,b\n1,2\n"), [{ a: "1", b: "2" }]);
  assert.deepEqual(parseCsv("periodo;total\n2024-01; 10.5 \n"), [{ periodo: "2024-01", total: "10.5" }]);
  assert.equal(parseDotDecimal(" 224.1 "), 224.1);
  assert.equal(parseArgentineAmount("50.109.334.323"), 50109334323);
  assert.equal(parseArgentineAmount("32.895.000"), 32895000);
});

test("legacy PBA file and index guards keep the published schemas", () => {
  assert.throws(() => assertLegacyPbaMunicipioFile({ schema: "other" }), /municipio-finance\/1/);
  assert.throws(() => assertLegacyPbaIndex({ schema: "ciutatis.municipio-finance-index/1", municipios: [] }), /index\/2/);
  assert.equal(assertLegacyPbaIndex({ schema: "ciutatis.municipio-finance-index/2", municipios: [] }).municipios.length, 0);
});

test("adapter interface requires id, province metadata, parse and validate", () => {
  assert.equal(validateAdapter({}).ok, false);
  assert.equal(validateAdapter({
    id: "x",
    provinceCode: "14",
    provinceName: "Córdoba",
    sourceName: "src",
    sourceUrl: "https://example.test",
    license: "CC BY 4.0",
    parse() { return []; },
    validate() { return { ok: true, errors: [] }; },
  }).ok, true);
});
