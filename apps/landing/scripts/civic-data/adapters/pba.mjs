import {
  CURRENCY,
  SCHEMA_VERSION,
  assertLegacyPbaMunicipioFile,
  parseCsv,
  validateNormalizedRecord,
  withDerivedFields,
} from "../schema-v3.mjs";
import {
  aggregateSeries,
  buildMunicipioFiles,
  parsePopulation,
} from "../pba-municipios.mjs";
import { ownResourcesOfYear, populationForYear } from "../../../app/geo/municipioFinance.ts";

export const PBA_ADAPTER_ID = "pba";

const SOURCE = {
  name: "Transferencias de la Provincia a los municipios",
  url: "https://catalogo.datos.gba.gob.ar/dataset/transferencias-municipios",
  license: "CC BY 4.0",
  publisher: "Ministerio de Economía de la Provincia de Buenos Aires",
};

function capturedAtOf(file, fallback) {
  return file?.series?.transferencias?.source?.retrievedAt
    ?? file?.series?.tributos?.source?.retrievedAt
    ?? file?.population?.source?.retrievedAt
    ?? fallback
    ?? null;
}

function sourceOf(file) {
  const src = file?.series?.transferencias?.source ?? file?.series?.tributos?.source ?? {};
  return {
    name: src.title ?? SOURCE.name,
    url: src.datasetUrl ?? src.url ?? SOURCE.url,
    license: src.license ?? SOURCE.license,
    publisher: src.publisher ?? SOURCE.publisher,
  };
}

export function recordsFromLegacyPbaFile(file, capturedAt) {
  assertLegacyPbaMunicipioFile(file);
  const years = file.series?.transferencias?.years ?? [];
  const records = [];
  for (const yearRow of years) {
    const taxRow = file.series?.tributos?.years?.find((row) => row.year === yearRow.year);
    const own = ownResourcesOfYear(yearRow, taxRow);
    const total = Number.isFinite(yearRow.total) ? yearRow.total : null;
    const transfers = total == null ? null : own == null ? total : Math.round((total - own) * 100) / 100;
    const population = populationForYear(file.population, yearRow.year);
    const notes = [
      "PBA figures come from the published municipio-finance/1 files.",
      "totalRevenue is the provincial-origin transfer total of that year.",
      "ownSourceRevenue is Descentralización Tributaria, or the same-year decentralized-tax series when that concept is missing.",
      "transfers is totalRevenue minus ownSourceRevenue.",
      `monthsReported=${yearRow.monthsReported ?? "unknown"}.`,
    ].join(" ");
    records.push(withDerivedFields({
      schemaVersion: SCHEMA_VERSION,
      jurisdictionCode: file.geoId,
      provinceCode: "06",
      name: file.name,
      year: yearRow.year,
      population: population?.value ?? null,
      totalRevenue: total,
      ownSourceRevenue: own,
      transfers,
      currency: CURRENCY,
      source: sourceOf(file),
      capturedAt: capturedAtOf(file, capturedAt),
      methodologyNotes: notes,
    }));
  }
  return records;
}

function filesFromRaw(rawInput) {
  if (Array.isArray(rawInput)) return rawInput;
  if (rawInput && Array.isArray(rawInput.files)) return rawInput.files;
  if (rawInput && Array.isArray(rawInput.municipios)) return rawInput.municipios;
  if (rawInput && rawInput.schema === "ciutatis.municipio-finance/1") return [rawInput];
  if (rawInput && (rawInput.transferenciasCsv || rawInput.tributosCsv || rawInput.poblacionCsv)) {
    const transferencias = rawInput.transferenciasCsv ? aggregateSeries(parseCsv(rawInput.transferenciasCsv, ",")) : null;
    const tributos = rawInput.tributosCsv ? aggregateSeries(parseCsv(rawInput.tributosCsv, ",")) : null;
    const poblacion = rawInput.poblacionCsv ? parsePopulation(parseCsv(rawInput.poblacionCsv, ",")) : null;
    const files = buildMunicipioFiles({
      transferencias,
      tributos,
      poblacion,
      retrievedAt: rawInput.capturedAt ?? rawInput.retrievedAt ?? "1970-01-01",
    });
    return [...files.values()];
  }
  throw new Error("PBA adapter expects legacy municipio files, { files }, or CSV series text");
}

export const pbaAdapter = {
  id: PBA_ADAPTER_ID,
  provinceCode: "06",
  provinceName: "Buenos Aires",
  sourceName: SOURCE.name,
  sourceUrl: SOURCE.url,
  license: SOURCE.license,
  parse(rawInput) {
    const capturedAt = rawInput && !Array.isArray(rawInput) ? (rawInput.capturedAt ?? rawInput.retrievedAt) : undefined;
    const files = filesFromRaw(rawInput);
    if (files.length === 0) throw new Error("PBA adapter parsed no municipio files");
    return files.flatMap((file) => recordsFromLegacyPbaFile(file, capturedAt));
  },
  validate(record) {
    return validateNormalizedRecord(record);
  },
};
