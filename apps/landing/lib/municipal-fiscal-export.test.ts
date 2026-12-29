// Municipal fiscal CSV and JSON exports, in Spanish and in English.
// Run: pnpm --filter @ciutatis/landing exec tsx --test lib/municipal-fiscal-export.test.ts
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import type { IpcIndex } from "../app/geo/municipioFinance";
import {
  buildMunicipalFiscalExport,
  csvCell,
  fiscalExportFilename,
  municipalFiscalCsv,
  municipalFiscalJson,
  municipioSlug,
  OPEN_LICENSE_ID,
  PBA_FISCAL_DATASET_URL,
  PBA_FISCAL_PUBLISHER,
  type MunicipalFiscalRecord,
} from "./municipal-fiscal-export";

const ipc: IpcIndex = {
  schema: "ciutatis.ipc-nacional/1",
  seriesId: "test",
  title: "IPC nacional",
  publisher: "INDEC",
  license: "CC BY 4.0",
  datasetUrl: "https://example.test/ipc",
  unit: "index",
  baseYear: 2025,
  months: { "2024-01": 50, "2025-01": 100 },
  years: {
    "2024": { average: 50, months: 12 },
    "2025": { average: 100, months: 12 },
  },
};

const tandil: MunicipalFiscalRecord = {
  geoId: "ar:060791",
  name: "Tandil",
  province: "Buenos Aires",
  partidoCode: "06791",
  currency: "ARS",
  series: {
    transferencias: {
      source: {
        title: "Transferencias de la Provincia a los municipios",
        publisher: PBA_FISCAL_PUBLISHER,
        license: "CC BY 4.0",
        datasetUrl: PBA_FISCAL_DATASET_URL,
        retrievedAt: "2026-12-21",
        coverage: { from: "2010-01", to: "2026-10" },
      },
      years: [
        {
          year: 2024,
          monthsReported: 12,
          total: 200,
          byConcept: { "Coparticipación Bruta": 180, "Descentralización Tributaria": 20 },
        },
        {
          year: 2025,
          monthsReported: 12,
          total: 400,
          byConcept: { "Coparticipación Bruta": 360, "Descentralización Tributaria": 40 },
        },
      ],
    },
    tributos: {
      source: {
        title: "Tributos provinciales descentralizados a los municipios",
        publisher: PBA_FISCAL_PUBLISHER,
        license: "CC BY 4.0",
        datasetUrl: PBA_FISCAL_DATASET_URL,
        retrievedAt: "2026-12-21",
      },
      years: [{ year: 2024, monthsReported: 12, total: 20, byConcept: { Otros: 20 } }],
    },
  },
  population: {
    census: [
      { year: 2010, value: 123871 },
      { year: 2022, value: 100 },
    ],
    latestProjection: { year: 2025, value: 200 },
  },
};

function csvBody(csv: string): string[] {
  return csv
    .split("\n")
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}

test("filenames use the INDEC code and a stable slug", () => {
  assert.equal(municipioSlug("Olavarría"), "olavarria");
  assert.equal(municipioSlug("La Matanza"), "la-matanza");
  assert.equal(fiscalExportFilename(tandil, "csv"), "ciutatis-pba-060791-tandil-finanzas.csv");
  assert.equal(fiscalExportFilename(tandil, "json"), "ciutatis-pba-060791-tandil-finanzas.json");
});

test("csvCell quotes commas and keeps formula-like text as text", () => {
  assert.equal(csvCell('Fondo, especial'), '"Fondo, especial"');
  assert.equal(csvCell('He said "hola"'), '"He said ""hola"""');
  assert.equal(csvCell("=Evil"), "'=Evil");
  assert.equal(csvCell("+Concepto"), "'+Concepto");
  assert.equal(csvCell("-Hidden"), "'-Hidden");
  assert.equal(csvCell("@cmd"), "'@cmd");
  assert.equal(csvCell(-5), "-5");
});

test("CSV includes commented metadata, clean columns, nominal/real/per-capita values and autonomy", () => {
  const csv = municipalFiscalCsv(tandil, { locale: "es", ipc });
  assert.ok(csv);
  assert.match(csv, /^# Ficha fiscal municipal de Ciutatis/m);
  assert.match(csv, /^# source: Ministerio de Economía de la Provincia de Buenos Aires$/m);
  assert.match(csv, /^# sourceUrl: https:\/\/catalogo\.datos\.gba\.gob\.ar\/dataset\/transferencias-municipios$/m);
  assert.match(csv, /^# capturedAt: 2026-12-21$/m);
  assert.match(csv, /^# license: CC BY 4.0 /m);
  assert.match(csv, /Ciutatis/);
  const [header, row2024, row2025] = csvBody(csv);
  assert.equal(
    header,
    "year,monthsReported,totalResourcesNominal,totalResourcesReal,totalResourcesPerCapita,ownTaxesNominal,ownTaxesReal,ownTaxesPerCapita,transfersNominal,transfersReal,transfersPerCapita,perCapita,fiscalAutonomy",
  );
  // 2024: IPC 50 vs base 100 => real = nominal * 2. Census 2022 population is 100.
  assert.equal(row2024, "2024,12,200,400,2,20,40,0.2,200,400,2,2,0.1");
  // 2025 uses the projection population of 200, so per capita is 400/200 = 2.
  assert.equal(row2025, "2025,12,400,400,2,40,40,0.2,400,400,2,2,0.1");
});

test("CSV metadata and cells neutralize formula injection without rewriting negative numbers", () => {
  const csv = municipalFiscalCsv(
    {
      ...tandil,
      name: "=Evil, Municipio",
      series: {
        transferencias: {
          source: tandil.series.transferencias?.source,
          years: [{ year: 2024, monthsReported: 12, total: -5, byConcept: { "Descentralización Tributaria": -1 } }],
        },
      },
    },
    { locale: "en", ipc: null },
  );
  assert.ok(csv);
  assert.match(csv, /^# entity: 060791 '=Evil, Municipio, Buenos Aires$/m);
  const body = csvBody(csv);
  assert.equal(body[1]?.startsWith("2024,12,-5,"), true);
  assert.equal(csvCell("=Evil, Municipio"), '"\'=Evil, Municipio"');
});

test("JSON export in Spanish carries metadata, dictionary, license and series", () => {
  const raw = municipalFiscalJson(tandil, { locale: "es", ipc });
  assert.ok(raw);
  const payload = JSON.parse(raw) as NonNullable<ReturnType<typeof buildMunicipalFiscalExport>>;
  assert.equal(payload.meta.entity.indecCode, "060791");
  assert.equal(payload.meta.entity.name, "Tandil");
  assert.equal(payload.meta.entity.province, "Buenos Aires");
  assert.equal(payload.meta.entity.populationCensus2022, 100);
  assert.equal(payload.meta.source.publisher, PBA_FISCAL_PUBLISHER);
  assert.equal(payload.meta.source.url, PBA_FISCAL_DATASET_URL);
  assert.equal(payload.meta.capturedAt, "2026-12-21");
  assert.equal(payload.meta.vintage, "2026-12-21");
  assert.equal(payload.meta.license.id, OPEN_LICENSE_ID);
  assert.match(payload.meta.license.attribution, /Ciutatis/);
  assert.match(payload.meta.license.attribution, /Ministerio de Economía/);
  assert.equal(payload.meta.locale, "es");
  assert.ok(payload.meta.methodologyNotes.some((note) => note.includes("autonomía fiscal")));
  const autonomy = payload.dataDictionary.find((field) => field.key === "fiscalAutonomy");
  assert.equal(autonomy?.label, "Autonomía fiscal");
  assert.equal(autonomy?.unit, "ratio");
  assert.ok(autonomy?.description.includes("Tributos propios"));
  assert.equal(payload.dataDictionary.find((field) => field.key === "totalResourcesReal")?.unit, "pesos constantes de 2025");
  assert.equal(payload.series.length, 2);
  assert.deepEqual(payload.series[0], {
    year: 2024,
    monthsReported: 12,
    totalResources: { nominal: 200, real: 400, perCapita: 2 },
    ownTaxes: { nominal: 20, real: 40, perCapita: 0.2 },
    transfers: { nominal: 200, real: 400, perCapita: 2 },
    perCapita: 2,
    fiscalAutonomy: 0.1,
  });
});

test("JSON export in English localizes the dictionary, license and methodology", () => {
  const payload = buildMunicipalFiscalExport(tandil, { locale: "en", ipc });
  assert.ok(payload);
  assert.equal(payload.meta.locale, "en");
  assert.match(payload.meta.license.attribution, /cite both Ciutatis and the official source/);
  assert.ok(payload.meta.methodologyNotes.some((note) => note.includes("Fiscal autonomy")));
  const autonomy = payload.dataDictionary.find((field) => field.key === "fiscalAutonomy");
  assert.equal(autonomy?.label, "Fiscal autonomy");
  assert.ok(autonomy?.description.includes("Own taxes"));
  assert.equal(payload.dataDictionary.find((field) => field.key === "ownTaxesNominal")?.label, "Own taxes (nominal)");
  assert.equal(payload.series[1]?.totalResources.nominal, 400);
});

test("missing IPC or population leaves real and per-capita values blank", () => {
  const payload = buildMunicipalFiscalExport(
    { ...tandil, population: undefined },
    { locale: "en", ipc: null },
  );
  assert.ok(payload);
  assert.equal(payload.meta.entity.populationCensus2022, null);
  assert.equal(payload.series[0]?.totalResources.real, null);
  assert.equal(payload.series[0]?.totalResources.perCapita, null);
  assert.equal(payload.series[0]?.perCapita, null);
  const csv = municipalFiscalCsv({ ...tandil, population: undefined }, { locale: "en", ipc: null });
  assert.ok(csv);
  assert.equal(csvBody(csv)[1], "2024,12,200,,,20,,,200,,,,0.1");
});

test("a municipio without fiscal series produces no export", () => {
  const empty: MunicipalFiscalRecord = { geoId: "ar:060791", name: "Tandil", series: {} };
  assert.equal(buildMunicipalFiscalExport(empty, { locale: "es" }), null);
  assert.equal(municipalFiscalCsv(empty, { locale: "es" }), null);
  assert.equal(municipalFiscalJson(empty, { locale: "en" }), null);
});

test("the committed Tandil file exports CSV and JSON with official source metadata", async () => {
  const record = JSON.parse(
    await readFile(new URL("../public/data/municipios/ar-060791.json", import.meta.url), "utf8"),
  ) as MunicipalFiscalRecord;
  const ipcIndex = JSON.parse(await readFile(new URL("../public/data/municipios/ipc.json", import.meta.url), "utf8")) as IpcIndex;
  const csv = municipalFiscalCsv(record, { locale: "en", ipc: ipcIndex });
  const json = municipalFiscalJson(record, { locale: "es", ipc: ipcIndex });
  assert.ok(csv);
  assert.ok(json);
  assert.equal(fiscalExportFilename(record, "csv"), "ciutatis-pba-060791-tandil-finanzas.csv");
  assert.match(csv, /^# Ciutatis municipal fiscal sheet/m);
  assert.match(csv, /Ministerio de Economía de la Provincia de Buenos Aires/);
  const payload = JSON.parse(json) as NonNullable<ReturnType<typeof buildMunicipalFiscalExport>>;
  assert.equal(payload.meta.entity.indecCode, "060791");
  assert.equal(payload.meta.entity.populationCensus2022, 145575);
  assert.equal(payload.meta.source.publisher, PBA_FISCAL_PUBLISHER);
  assert.ok(payload.series.length > 10);
  assert.equal(payload.series[0]?.year, 2010);
  assert.ok((payload.series[0]?.totalResources.nominal ?? 0) > 0);
  assert.ok(payload.series.some((row) => row.fiscalAutonomy != null));
});
