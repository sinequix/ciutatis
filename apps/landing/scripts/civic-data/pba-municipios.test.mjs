import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, readdir } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { aggregateSeries, buildMunicipioFiles, geoIdForPartido, parseCsv } from "./pba-municipios.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// Rows in the published format (BOM, unquoted text, dot decimals).
const TRANSFERS = `﻿anio,mes,municipio_id,municipio_nombre,concepto,monto
2010,1,06791,Tandil,Coparticipación Bruta,4816445.00
2010,1,06791,Tandil,Fondo Solidario Provincial,176246.70
2010,2,06791,Tandil,Coparticipación Bruta,5000000.10
2010,1,06007,Adolfo Alsina,Coparticipación Bruta,1968850.70
2011,1,06791,Tandil,Coparticipación Bruta,6000000.00
`;

test("maps INDEC partido codes to Ciutatis municipio ids", () => {
  assert.equal(geoIdForPartido("06791"), "ar:060791");
  assert.equal(geoIdForPartido("6007"), "ar:060007");
  assert.equal(geoIdForPartido("02007"), null);
});

test("parses quoted cells and strips the byte order mark", () => {
  const rows = parseCsv('﻿a,b\n"x, y",2\n');
  assert.deepEqual(rows, [{ a: "x, y", b: "2" }]);
});

test("aggregates yearly totals by concept and recent months", () => {
  const { byMunicipio, coverage } = aggregateSeries(parseCsv(TRANSFERS));
  assert.deepEqual(coverage, { from: "2010-01", to: "2011-01" });
  const tandil = byMunicipio.get("ar:060791");
  assert.equal(tandil.name, "Tandil");
  assert.equal(tandil.years.length, 2);
  assert.deepEqual(tandil.years[0], {
    year: 2010,
    monthsReported: 2,
    total: 9992691.8,
    byConcept: { "Coparticipación Bruta": 9816445.1, "Fondo Solidario Provincial": 176246.7 },
  });
  assert.deepEqual(tandil.recentMonths.map((m) => m.month), ["2010-01", "2010-02", "2011-01"]);
});

test("builds one file per municipio carrying source, license and date", () => {
  const files = buildMunicipioFiles({
    transferencias: aggregateSeries(parseCsv(TRANSFERS)),
    tributos: null,
    retrievedAt: "2026-12-15",
  });
  const tandil = files.get("ar:060791");
  assert.equal(tandil.series.transferencias.source.license, "CC BY 4.0");
  assert.equal(tandil.series.transferencias.source.retrievedAt, "2026-12-15");
  assert.equal(files.size, 2);
});

test("the command line writes the files and the index", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "civic-data-"));
  const csv = path.join(dir, "t.csv");
  await writeFile(csv, TRANSFERS);
  const out = path.join(dir, "out");
  await promisify(execFile)(process.execPath, [
    path.join(here, "pba-municipios.mjs"),
    "--out", out, "--transferencias", csv, "--tributos", csv,
  ]);
  assert.deepEqual((await readdir(out)).sort(), ["ar-060007.json", "ar-060791.json", "index.json"]);
  const index = JSON.parse(await readFile(path.join(out, "index.json"), "utf8"));
  assert.equal(index.municipios.length, 2);
});
