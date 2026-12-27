import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, readdir, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { aggregateSeries, buildIndex, buildIpcIndex, buildMunicipioFiles, comparisonYear, DEFAULT_MIN_MUNICIPIOS, fiscalAutonomy, fiscalAutonomyOfYear, geoIdForPartido, minMunicipios, ownResourcesOfYear, parseCsv, parsePopulation, perCapitaAmount, pickResourceUrl, populationForYear, scaleYearAmount, writeIfChanged } from "./pba-municipios.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
// The fixtures hold a handful of municipios, not the province's 135.
const SMALL_FIXTURE = { env: { ...process.env, CIVIC_DATA_MIN_MUNICIPIOS: "1" } };

const IPC_PACKED = {
  format: "packed-1",
  series: [{ id: "sspm.148.3_INIVELNAL_DICI_M_26", title: "IPC nacional, nivel general", publisher: "INDEC, vía SSPM", license: "CC BY 4.0", datasetUrl: "https://example.test/ipc", unit: "índice dic-2016=100" }],
  data: [{
    id: "sspm.148.3_INIVELNAL_DICI_M_26",
    t: [17167, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30],
    v: [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200, 210],
  }],
};

// Rows in the published format (BOM, unquoted text, dot decimals).
const TRANSFERS = `﻿anio,mes,municipio_id,municipio_nombre,concepto,monto
2010,1,06791,Tandil,Coparticipación Bruta,4816445.00
2010,1,06791,Tandil,Fondo Solidario Provincial,176246.70
2010,2,06791,Tandil,Coparticipación Bruta,5000000.10
2010,1,06007,Adolfo Alsina,Coparticipación Bruta,1968850.70
2011,1,06791,Tandil,Coparticipación Bruta,6000000.00
`;

// The decentralized-taxes series names its municipio columns the other way round.
const TAXES = `﻿anio,mes,id_municipio,nombre_municipio,concepto,monto
2016,1,06791,Tandil,Ingresos Brutos Pequeños Contribuyentes,481670.96
2016,1,06791,Tandil,Inmobiliario Rural Fondo Compensador,266926.10
2016,1,06007,Adolfo Alsina,Ingresos Brutos Pequeños Contribuyentes,48687.64
`;

test("reads the taxes series, whose municipio columns have other names", () => {
  const { byMunicipio } = aggregateSeries(parseCsv(TAXES));
  const tandil = byMunicipio.get("ar:060791");
  assert.equal(tandil.name, "Tandil");
  assert.equal(tandil.partidoCode, "06791");
  assert.equal(tandil.years[0].total, 748597.06);
});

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

test("the index compares the latest year every municipio reports in full", () => {
  const year = (y, months, total) => ({ year: y, monthsReported: months, total, byConcept: {} });
  const files = new Map([
    ["ar:060791", {
      name: "Tandil", partidoCode: "06791",
      series: { transferencias: { years: [year(2024, 12, 100), year(2025, 12, 200), year(2026, 7, 90)] } },
      population: { census: [{ year: 2022, value: 145575 }], latestProjection: { year: 2025, value: 145893 } },
    }],
    ["ar:060007", {
      name: "Adolfo Alsina", partidoCode: "06007",
      series: { transferencias: { years: [year(2024, 12, 10), year(2025, 11, 20)] } },
      population: { census: [{ year: 2022, value: 17000 }], latestProjection: null },
    }],
  ]);
  // Two municipios: 2025 is full in only one of them, under the 90% needed.
  assert.equal(comparisonYear(files, "transferencias"), 2024);
  assert.equal(comparisonYear(files, "tributos"), null);
  const index = buildIndex(files, "2026-12-15");
  assert.deepEqual(index.comparisonYears, { transferencias: 2024, tributos: null });
  assert.deepEqual(index.municipios.map((m) => m.geoId), ["ar:060007", "ar:060791"]);
  const tandil = index.municipios[1];
  assert.deepEqual(tandil.population, { year: 2025, value: 145893, projected: true });
  assert.deepEqual(tandil.totals, { transferencias: 100 });
  assert.deepEqual(index.municipios[0].population, { year: 2022, value: 17000, projected: false });
});

test("the index stores same-year decentralized taxes for fiscal autonomy", () => {
  const year = (y, months, total, byConcept = {}) => ({ year: y, monthsReported: months, total, byConcept });
  const files = new Map([
    ["ar:060791", {
      name: "Tandil", partidoCode: "06791",
      series: {
        transferencias: { years: [year(2025, 12, 200, { "Descentralización Tributaria": 20 })] },
        tributos: { years: [year(2024, 12, 18)] },
      },
    }],
  ]);
  const index = buildIndex(files, "2026-12-15");
  assert.equal(index.comparisonYears.transferencias, 2025);
  assert.equal(index.municipios[0].ownResources, 20);
});

test("one late municipio doesn't hold back the comparison year", () => {
  const year = (y, months) => ({ year: y, monthsReported: months, total: 1, byConcept: {} });
  const files = new Map();
  for (let i = 0; i < 20; i++) {
    const years = i === 0 ? [year(2023, 12), year(2024, 7)] : [year(2024, 12), year(2025, 12)];
    files.set(`ar:${i}`, { name: `M${i}`, partidoCode: String(i), series: { tributos: { years } } });
  }
  // 19 of 20 report 2025 in full (95%); the late one simply has no total for it.
  assert.equal(comparisonYear(files, "tributos"), 2025);
  const late = buildIndex(files, "2026-12-15").municipios.find((m) => m.geoId === "ar:0");
  assert.equal(late.totals, undefined);
});

test("the index tolerates a population without census rows", () => {
  const files = new Map([["ar:1", { name: "X", partidoCode: "1", series: {}, population: { latestProjection: null } }]]);
  assert.equal(buildIndex(files, "2026-12-15").municipios[0].population, undefined);
});

test("the command line writes the files and the index", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "civic-data-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const csv = path.join(dir, "t.csv");
  await writeFile(csv, TRANSFERS);
  const taxes = path.join(dir, "r.csv");
  await writeFile(taxes, TAXES);
  const pop = path.join(dir, "p.csv");
  await writeFile(pop, POPULATION);
  const ipcSnapshot = path.join(dir, "ipc-snapshot.json");
  await writeFile(ipcSnapshot, JSON.stringify(IPC_PACKED));
  const out = path.join(dir, "out");
  await promisify(execFile)(process.execPath, [
    path.join(here, "pba-municipios.mjs"),
    "--out", out, "--transferencias", csv, "--tributos", taxes, "--poblacion", pop, "--ipc-snapshot", ipcSnapshot,
  ], SMALL_FIXTURE);
  assert.deepEqual((await readdir(out)).sort(), ["ar-060007.json", "ar-060466.json", "ar-060791.json", "index.json", "ipc.json"]);
  const ipc = JSON.parse(await readFile(path.join(out, "ipc.json"), "utf8"));
  assert.equal(ipc.schema, "ciutatis.ipc-nacional/1");
  assert.equal(ipc.baseYear, 2017);
  const index = JSON.parse(await readFile(path.join(out, "index.json"), "utf8"));
  assert.equal(index.municipios.length, 3);
  const tandil = JSON.parse(await readFile(path.join(out, "ar-060791.json"), "utf8"));
  assert.equal(tandil.population.census.at(-1).value, 145575);
  assert.equal(tandil.series.tributos.years[0].year, 2016);
  assert.equal(tandil.series.transferencias.years[0].year, 2010);
});

test("the command line stops when a series covers too few municipios", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "civic-data-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const csv = path.join(dir, "t.csv");
  await writeFile(csv, TRANSFERS);
  const taxes = path.join(dir, "r.csv");
  await writeFile(taxes, TAXES);
  const pop = path.join(dir, "p.csv");
  await writeFile(pop, POPULATION);
  await assert.rejects(
    promisify(execFile)(process.execPath, [
      path.join(here, "pba-municipios.mjs"),
      "--out", path.join(dir, "out"), "--transferencias", csv, "--tributos", taxes, "--poblacion", pop,
    ], { env: { ...process.env, CIVIC_DATA_MIN_MUNICIPIOS: "100" } }),
    /only 2 municipios \(expected at least 100\)/,
  );
});

test("the municipio minimum falls back to the default and rejects bad values", () => {
  assert.equal(minMunicipios(undefined), DEFAULT_MIN_MUNICIPIOS);
  assert.equal(minMunicipios(""), DEFAULT_MIN_MUNICIPIOS);
  assert.equal(minMunicipios("  "), DEFAULT_MIN_MUNICIPIOS);
  assert.equal(minMunicipios("120"), 120);
  for (const bad of ["0", "-5", "abc", "12.5"]) {
    assert.throws(() => minMunicipios(bad), /whole number above zero/);
  }
});

test("the command line stops when a series parses to nothing", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "civic-data-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const csv = path.join(dir, "t.csv");
  await writeFile(csv, TRANSFERS);
  const bad = path.join(dir, "bad.csv");
  await writeFile(bad, "anio,mes,partido,monto\n2016,1,06791,10\n");
  const pop = path.join(dir, "p.csv");
  await writeFile(pop, POPULATION);
  const out = path.join(dir, "out");
  await assert.rejects(
    promisify(execFile)(process.execPath, [
      path.join(here, "pba-municipios.mjs"),
      "--out", out, "--transferencias", csv, "--tributos", bad, "--poblacion", pop,
    ], SMALL_FIXTURE),
    /tributos series parsed no municipio rows/,
  );
});

test("skips rows with empty or impossible cells", () => {
  const rows = parseCsv(`anio,mes,municipio_id,municipio_nombre,concepto,monto
,1,06791,Tandil,X,10
2010,13,06791,Tandil,X,10
2010,1,06791,Tandil,X,
2010,1,06791,Tandil,X,5
`);
  const tandil = aggregateSeries(rows).byMunicipio.get("ar:060791");
  assert.deepEqual(tandil.years.map((y) => [y.year, y.total]), [[2010, 5]]);
});

test("picks the current CSV of a series from the catalog", () => {
  const payload = {
    result: {
      resources: [
        { name: "Serie mensual de transferencias a municipios", format: "XLS", url: "https://x/t.xlsx" },
        { name: "Serie mensual de transferencias a municipios", format: "CSV", url: "https://x/t-2026.csv" },
        { name: "Serie anual de tributos descentralizados", format: "CSV", url: "https://x/anual.csv" },
      ],
    },
  };
  assert.equal(pickResourceUrl(payload, "Serie mensual de transferencias a municipios"), "https://x/t-2026.csv");
  assert.equal(pickResourceUrl(payload, "Serie mensual de tributos descentralizados"), null);
});

// Wide format as published: one column per year, "-" for missing values.
const POPULATION = `municipio_id,municipio_nombre,2010,2021,2022,2023,2025,
06,Total,15625084,17709598,17523996,18039509,18359753,0
06791,Tandil,123871,140657,145575,143314,145893,
06466,Lezama,-,4400.5,4705,4750,4800,
`;

test("keeps census counts apart from projections", () => {
  const byMunicipio = parsePopulation(parseCsv(POPULATION));
  assert.equal(byMunicipio.has("ar:060000"), false);
  assert.deepEqual(byMunicipio.get("ar:060791"), {
    partidoCode: "06791",
    name: "Tandil",
    census: [
      { year: 2010, value: 123871 },
      { year: 2022, value: 145575 },
    ],
    latestProjection: { year: 2025, value: 145893 },
  });
  assert.deepEqual(byMunicipio.get("ar:060466").census, [{ year: 2022, value: 4705 }]);
});

test("per capita divides by a usable population and stays blank otherwise", () => {
  assert.equal(perCapitaAmount(1000, 100), 10);
  assert.equal(perCapitaAmount(1000, 0), null);
  assert.equal(perCapitaAmount(1000, null), null);
  assert.equal(perCapitaAmount(1000, undefined), null);
  assert.equal(perCapitaAmount(null, 100), null);
  assert.equal(Number.isFinite(perCapitaAmount(1000, 0)), false);
});

test("picks Censo 2022 when the year has no population of its own", () => {
  const population = {
    census: [
      { year: 2010, value: 123871 },
      { year: 2022, value: 145575 },
    ],
    latestProjection: { year: 2025, value: 145893 },
  };
  assert.deepEqual(populationForYear(population, 2022), { year: 2022, value: 145575, census: true });
  assert.deepEqual(populationForYear(population, 2025), { year: 2025, value: 145893, census: false });
  assert.deepEqual(populationForYear(population, 2018), { year: 2022, value: 145575, census: true });
  assert.equal(populationForYear({ census: [{ year: 2022, value: 0 }], latestProjection: null }, 2022), null);
  assert.equal(populationForYear(null, 2022), null);
});

test("fiscal autonomy is decentralized taxes over total provincial transfers", () => {
  const transfers = {
    year: 2024,
    monthsReported: 12,
    total: 200,
    byConcept: { "Coparticipación Bruta": 180, "Descentralización Tributaria": 20 },
  };
  assert.equal(ownResourcesOfYear(transfers), 20);
  assert.equal(fiscalAutonomy(20, 200), 0.1);
  assert.equal(fiscalAutonomyOfYear(transfers), 0.1);
  assert.equal(fiscalAutonomy(20, 0), null);
  assert.equal(fiscalAutonomy(20, null), null);
  assert.equal(fiscalAutonomyOfYear({ year: 2024, monthsReported: 12, total: 0, byConcept: { "Descentralización Tributaria": 5 } }), null);
  assert.equal(
    fiscalAutonomyOfYear(
      { year: 2024, monthsReported: 12, total: 200, byConcept: { "Coparticipación Bruta": 200 } },
      { year: 2024, monthsReported: 12, total: 20, byConcept: {} },
    ),
    0.1,
  );
});

test("real and per-inhabitant scaling never returns NaN or Infinity", () => {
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
    years: { "2024": { average: 100, months: 12 }, "2025": { average: 200, months: 12 }, "2016": { average: 100, months: 1 } },
  };
  const population = { census: [{ year: 2022, value: 50 }], latestProjection: null };
  assert.equal(scaleYearAmount(400, "nominal", { year: 2024, monthsReported: 12, population, ipc }), 400);
  assert.equal(scaleYearAmount(400, "real", { year: 2024, monthsReported: 12, population, ipc }), 800);
  assert.equal(scaleYearAmount(400, "perCapita", { year: 2024, monthsReported: 12, population, ipc }), 8);
  assert.equal(scaleYearAmount(400, "real", { year: 2016, monthsReported: 12, population, ipc }), null);
  assert.equal(scaleYearAmount(400, "perCapita", { year: 2024, monthsReported: 12, population: { census: [{ year: 2022, value: 0 }] }, ipc }), null);
  assert.equal(scaleYearAmount(400, "real", { year: 2024, monthsReported: 12, population, ipc: null }), null);
});

test("builds a compact IPC index from the packed economy snapshot", () => {
  const ipc = buildIpcIndex(IPC_PACKED);
  assert.equal(ipc.schema, "ciutatis.ipc-nacional/1");
  assert.equal(ipc.months["2017-01"], 100);
  assert.equal(ipc.years["2017"].months, 12);
  assert.equal(ipc.baseYear, 2017);
});

test("leaves a file untouched when only the retrieval date changed", async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "civic-data-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, "a.json");
  const value = { series: { t: { source: { retrievedAt: "2026-12-01" } }, n: 1 } };
  assert.equal(await writeIfChanged(file, value), true);
  const sameNumbers = { series: { t: { source: { retrievedAt: "2026-12-15" } }, n: 1 } };
  assert.equal(await writeIfChanged(file, sameNumbers), false);
  assert.match(await readFile(file, "utf8"), /2026-12-01/);
  assert.equal(await writeIfChanged(file, { ...sameNumbers, series: { ...sameNumbers.series, n: 2 } }), true);
});
