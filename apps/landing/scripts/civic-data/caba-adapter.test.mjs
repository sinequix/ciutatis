import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  cabaAdapter,
  parseCabaEjecucion,
  parseEjecucionRows,
  parseRecaudacionRows,
} from "./adapters/caba.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = (name) => path.join(here, "fixtures", name);

const capturedAt = "2026-12-29";

test("CABA adapter metadata matches province 02", () => {
  assert.equal(cabaAdapter.id, "caba");
  assert.equal(cabaAdapter.provinceCode, "02");
  assert.equal(cabaAdapter.sourceUrl, "https://data.buenosaires.gob.ar/dataset/recaudacion-impositiva");
});

test("parses the official recaudación CSV excerpt and converts millions of pesos to ARS", async () => {
  const csv = await readFile(fixture("caba-recaudacion-excerpt.csv"), "utf8");
  const rows = parseRecaudacionRows(csv);
  assert.ok(rows.some((row) => row.periodo === "1997-01" && row.totalMillions === 224.1));
  const records = cabaAdapter.parse({ recaudacion: csv, capturedAt, population: 100 });
  const y2024 = records.find((row) => row.year === 2024);
  const y1997 = records.find((row) => row.year === 1997);
  assert.equal(y2024.jurisdictionCode, "ar:02");
  assert.equal(y2024.ownSourceRevenue, 6857354.7 * 1_000_000);
  assert.equal(y2024.transfers, null);
  assert.equal(y2024.totalRevenue, null);
  assert.equal(y2024.fiscalAutonomyRatio, null);
  assert.equal(y2024.perCapita.ownSourceRevenue, y2024.ownSourceRevenue / 100);
  assert.equal(y1997.ownSourceRevenue, (224.1 + 174.1) * 1_000_000);
  assert.equal(cabaAdapter.validate(y2024).ok, true);
});

test("parses CKAN-style JSON records", async () => {
  const json = JSON.parse(await readFile(fixture("caba-recaudacion-fixture.json"), "utf8"));
  const records = cabaAdapter.parse({ recaudacionJson: json, capturedAt });
  assert.equal(records.length, 1);
  assert.equal(records[0].year, 2024);
  assert.equal(records[0].ownSourceRevenue, (466525.1 + 474364.8 + 458538.3) * 1_000_000);
});

test("computes per capita and fiscal autonomy when a labeled transfer fixture is supplied", async () => {
  const csv = await readFile(fixture("caba-recaudacion-excerpt.csv"), "utf8");
  const transfers = await readFile(fixture("caba-transfers-TEST-FIXTURE.csv"), "utf8");
  const population = JSON.parse(await readFile(fixture("caba-population-TEST-FIXTURE.json"), "utf8"));
  const records = cabaAdapter.parse({
    recaudacion: csv,
    transfers,
    population: population.value,
    capturedAt,
  });
  const y2024 = records.find((row) => row.year === 2024);
  assert.equal(y2024.transfers, 1000);
  assert.equal(y2024.totalRevenue, y2024.ownSourceRevenue + 1000);
  assert.equal(y2024.fiscalAutonomyRatio, y2024.ownSourceRevenue / y2024.totalRevenue);
  assert.equal(y2024.perCapita.transfers, 10);
  assert.equal(y2024.population, 100);
  assert.match(y2024.methodologyNotes, /TEST|caller-supplied|official transfer/i);
});

test("missing recaudación columns fail instead of inventing totals", () => {
  assert.throws(() => parseRecaudacionRows("anio,monto\n2024,10\n"), /missing columns: periodo, total/);
  assert.throws(() => cabaAdapter.parse({ capturedAt }), /requires recaudación/);
});

test("invalid monthly rows are skipped and an empty parse fails", () => {
  const csv = `periodo;total
2024-13;10
2024-01;
not-a-date;5
`;
  assert.throws(() => parseRecaudacionRows(csv), /no valid monthly rows/);
});

test("presupuesto ejecutado parser reads official spending columns and is not treated as revenue", async () => {
  const csv = await readFile(fixture("caba-ejecucion-excerpt.csv"), "utf8");
  const rows = parseEjecucionRows(csv);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].devengado, 32895000);
  const summary = parseCabaEjecucion(csv);
  assert.equal(summary.totalDevengado, 32895000 + 188520947 + 17937439);
  assert.throws(
    () => cabaAdapter.parse({ ejecucion: csv, capturedAt }),
    /spending, not revenue/,
  );
  assert.throws(() => parseEjecucionRows("foo,bar\n1,2\n"), /missing columns/);
});
