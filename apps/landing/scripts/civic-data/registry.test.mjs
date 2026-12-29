import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  getAdapter,
  listAdapters,
  loadLegacyPbaDirectory,
  registerAdapter,
  registerDefaultAdapters,
  resetRegistryForTests,
  runAdapter,
  runAll,
} from "./registry.mjs";
import { withDerivedFields } from "./schema-v3.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, "..", "..", "public", "data", "municipios");
const fixture = (name) => path.join(here, "fixtures", name);

test("default registry exposes PBA 06 and CABA 02", () => {
  resetRegistryForTests();
  const listed = registerDefaultAdapters();
  assert.deepEqual(listed.map((row) => row.id).sort(), ["caba", "pba"]);
  assert.equal(getAdapter("pba").provinceCode, "06");
  assert.equal(getAdapter("caba").provinceCode, "02");
});

test("registry rejects a second adapter with the same id", () => {
  resetRegistryForTests();
  registerDefaultAdapters();
  assert.throws(() => registerAdapter(getAdapter("pba")), /already registered/);
});

test("multi-province run validates PBA files and CABA fixtures together", async () => {
  resetRegistryForTests();
  registerDefaultAdapters();
  const { files, index } = await loadLegacyPbaDirectory(dataDir);
  assert.equal(index.schema, "ciutatis.municipio-finance-index/2");
  const recaudacion = await readFile(fixture("caba-recaudacion-excerpt.csv"), "utf8");
  const results = runAll({
    pba: { files },
    caba: { recaudacion, capturedAt: "2026-12-29", population: 100 },
  });
  assert.equal(results.length, 2);
  const pba = results.find((row) => row.adapter === "pba");
  const caba = results.find((row) => row.adapter === "caba");
  assert.equal(pba.schema, "subnational-finance-v3");
  assert.ok(pba.records.every((record) => record.provinceCode === "06"));
  assert.ok(caba.records.every((record) => record.provinceCode === "02"));
  assert.ok(caba.records.some((record) => record.year === 2024));
});

test("runAdapter fails when parse returns an invalid record", () => {
  resetRegistryForTests();
  registerAdapter({
    id: "broken",
    provinceCode: "14",
    provinceName: "Córdoba",
    sourceName: "TEST FIXTURE",
    sourceUrl: "https://example.test",
    license: "CC BY 4.0",
    parse() {
      const record = withDerivedFields({
        jurisdictionCode: "ar:14",
        provinceCode: "14",
        name: "Córdoba",
        year: 2024,
        population: 10,
        totalRevenue: 10,
        ownSourceRevenue: 10,
        transfers: 0,
        source: { name: "x", url: "https://example.test", license: "CC BY 4.0" },
        capturedAt: "2026-12-29",
        methodologyNotes: "TEST FIXTURE",
      });
      record.currency = "USD";
      return [record];
    },
    validate(record) {
      return { ok: record.currency === "ARS", errors: ["currency must be ARS"] };
    },
  });
  assert.throws(() => runAdapter("broken", {}), /invalid record/);
});

test("CLI lists adapters and writes CABA v3 output from a fixture", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "subnational-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const listed = await promisify(execFile)(process.execPath, [path.join(here, "registry.mjs"), "--list"]);
  assert.match(listed.stdout, /"id": "pba"/);
  assert.match(listed.stdout, /"id": "caba"/);
  await promisify(execFile)(process.execPath, [
    path.join(here, "registry.mjs"),
    "--adapter", "caba",
    "--recaudacion", fixture("caba-recaudacion-excerpt.csv"),
    "--population", "100",
    "--captured-at", "2026-12-29",
    "--out", dir,
  ]);
  const written = JSON.parse(await readFile(path.join(dir, "caba-subnational-finance-v3.json"), "utf8"));
  assert.equal(written.schema, "subnational-finance-v3");
  assert.ok(written.records.length >= 3);
});
