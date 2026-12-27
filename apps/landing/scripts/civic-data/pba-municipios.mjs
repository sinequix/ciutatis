#!/usr/bin/env node
// Builds the public data files (population and finances) for the 135 municipios of Buenos Aires
// province from the province's open-data catalog (Ministerio de Economía,
// CC BY 4.0). One JSON per municipio goes to public/data/municipios/, named
// after the Ciutatis geo entity id (ar:060791 -> ar-060791.json), plus an
// index.json. Amounts are nominal pesos, exactly as published.
// The site then shows those amounts as nominal, real (IPC) or per inhabitant,
// and the fiscal-autonomy ratio of the provincial-origin series.
//
// Usage:
//   node scripts/civic-data/pba-municipios.mjs [--out <dir>]
//     [--transferencias <csv>] [--tributos <csv>] [--poblacion <csv>]
//     [--ipc-snapshot <packed economy snapshot>]
//   Each source is a path or a URL. Without one, the script asks the catalog
//   API for the current file of that series.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ownResourcesOfYear } from "../../app/geo/municipioFinance.ts";

export {
  fiscalAutonomy,
  fiscalAutonomyOfYear,
  ownResourcesOfYear,
  perCapitaAmount,
  populationForYear,
  safeRatio,
  scaleMonthAmount,
  scaleYearAmount,
} from "../../app/geo/municipioFinance.ts";

const DATASET_URL = "https://catalogo.datos.gba.gob.ar/dataset/transferencias-municipios";
const RESOURCE_BASE =
  "https://catalogo.datos.gba.gob.ar/dataset/96ee21b4-b116-4b83-9228-ba664af1b480/resource";

export const SOURCES = {
  transferencias: {
    id: "pba-transferencias",
    title: "Transferencias de la Provincia a los municipios",
    publisher: "Ministerio de Economía de la Provincia de Buenos Aires",
    license: "CC BY 4.0",
    datasetUrl: DATASET_URL,
    url: `${RESOURCE_BASE}/d13acdb6-bd59-4c09-b954-8f3258a65e8a/download/transferencias-municipios-012010_072026.csv`,
  },
  poblacion: {
    id: "pba-poblacion",
    title: "Población: censos 2010 y 2022 y proyecciones",
    publisher: "Dirección Provincial de Estadística de la Provincia de Buenos Aires",
    license: "CC BY 4.0",
    datasetUrl: "https://catalogo.datos.gba.gob.ar/dataset/poblacion",
    url: "https://catalogo.datos.gba.gob.ar/dataset/cc6d2010-6f67-4c98-8d89-af39703f46fb/resource/09d57241-8437-454a-b4ff-88330d65d60e/download/proyecciones-poblacion-2010_2025.csv",
  },
  tributos: {
    id: "pba-tributos-descentralizados",
    title: "Tributos provinciales descentralizados a los municipios",
    publisher: "Ministerio de Economía de la Provincia de Buenos Aires",
    license: "CC BY 4.0",
    datasetUrl: DATASET_URL,
    url: `${RESOURCE_BASE}/362194db-8eaf-456e-8ff1-7d8b9cfc89c7/download/tributos-descentralizados-012010_082026.csv`,
  },
};

const CATALOG_API = "https://catalogo.datos.gba.gob.ar/api/3/action/package_show?id=";
// Catalog package and resource name of each series.
const RESOURCES = {
  transferencias: { packageId: "transferencias-municipios", name: "Serie mensual de transferencias a municipios" },
  tributos: { packageId: "transferencias-municipios", name: "Serie mensual de tributos descentralizados" },
  poblacion: { packageId: "poblacion", name: "Población Censos (2010 y 2022) y proyecciones" },
};
const CENSUS_YEARS = [2010, 2022];

const RECENT_MONTHS = 13;
// The province has 135 municipios. Fewer in a series means part of its rows
// stopped parsing, and a partial dataset would look complete on the site.
export const DEFAULT_MIN_MUNICIPIOS = 130;

// An unset or empty variable means the default. Anything else must be a whole
// number above zero, so a typo can't switch the guard off (0 or NaN would).
export function minMunicipios(raw = process.env.CIVIC_DATA_MIN_MUNICIPIOS) {
  if (raw == null || String(raw).trim() === "") return DEFAULT_MIN_MUNICIPIOS;
  const value = Number(String(raw).trim());
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`CIVIC_DATA_MIN_MUNICIPIOS must be a whole number above zero, got "${raw}"`);
  }
  return value;
}

// INDEC partido code (06791) -> Ciutatis geo municipio id (ar:060791).
export function geoIdForPartido(code) {
  const clean = String(code).trim().padStart(5, "0");
  if (!/^06\d{3}$/.test(clean)) return null;
  return `ar:060${clean.slice(2)}`;
}

export function parseCsv(text) {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length === 0) return [];
  const header = splitCsvLine(lines[0]).map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cells = splitCsvLine(line);
    const row = {};
    header.forEach((key, i) => {
      row[key] = (cells[i] ?? "").trim();
    });
    return row;
  });
}

function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

// Number("") is 0, so empty cells must be rejected before converting.
function toNumber(value) {
  const text = String(value ?? "").trim();
  return text === "" ? Number.NaN : Number(text);
}

const round2 = (n) => Math.round(n * 100) / 100;
// The province names the municipio columns differently from one series to
// the next (municipio_id / id_municipio, municipio_nombre / nombre_municipio).
const municipioCode = (row) => row.municipio_id || row.id_municipio || "";
const municipioName = (row) => row.municipio_nombre || row.nombre_municipio || "";
const monthKey = (year, month) => `${year}-${String(month).padStart(2, "0")}`;

// Folds the monthly rows of one series into per-municipio yearly totals by
// concept and the last RECENT_MONTHS monthly totals.
export function aggregateSeries(rows) {
  const byMunicipio = new Map();
  let latest = null;
  let earliest = null;

  for (const row of rows) {
    const year = toNumber(row.anio);
    const month = toNumber(row.mes);
    const amount = toNumber(row.monto);
    const code = municipioCode(row);
    const geoId = geoIdForPartido(code);
    if (!geoId || !Number.isInteger(year) || year < 1900 || !Number.isInteger(month) || month < 1 || month > 12) continue;
    if (!Number.isFinite(amount)) continue;
    const key = monthKey(year, month);
    if (!latest || key > latest) latest = key;
    if (!earliest || key < earliest) earliest = key;

    let entry = byMunicipio.get(geoId);
    if (!entry) {
      entry = { geoId, partidoCode: code.padStart(5, "0"), name: municipioName(row), years: new Map(), months: new Map() };
      byMunicipio.set(geoId, entry);
    }
    let y = entry.years.get(year);
    if (!y) {
      y = { year, total: 0, months: new Set(), byConcept: {} };
      entry.years.set(year, y);
    }
    const concept = row.concepto || "Sin concepto";
    y.total += amount;
    y.months.add(month);
    y.byConcept[concept] = (y.byConcept[concept] ?? 0) + amount;
    entry.months.set(key, (entry.months.get(key) ?? 0) + amount);
  }

  const result = new Map();
  for (const [geoId, entry] of byMunicipio) {
    const years = [...entry.years.values()]
      .sort((a, b) => a.year - b.year)
      .map((y) => ({
        year: y.year,
        monthsReported: y.months.size,
        total: round2(y.total),
        byConcept: Object.fromEntries(
          Object.entries(y.byConcept)
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => [k, round2(v)]),
        ),
      }));
    const recentMonths = [...entry.months.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .slice(-RECENT_MONTHS)
      .map(([month, total]) => ({ month, total: round2(total) }));
    result.set(geoId, { geoId, partidoCode: entry.partidoCode, name: entry.name, years, recentMonths });
  }
  return { byMunicipio: result, coverage: earliest ? { from: earliest, to: latest } : null };
}

// The province renames the files when it adds months, so ask the catalog for
// the current CSV of each series. Falls back to the last known URLs.
export function pickResourceUrl(packagePayload, name) {
  const resources = packagePayload?.result?.resources ?? [];
  const match = resources.find(
    (r) => String(r.name ?? "").trim() === name && String(r.format ?? "").toUpperCase() === "CSV" && /^https:\/\//.test(r.url ?? ""),
  );
  return match?.url ?? null;
}

async function resolveSourceUrls() {
  const payloads = new Map();
  const urls = {};
  for (const [key, { packageId, name }] of Object.entries(RESOURCES)) {
    try {
      if (!payloads.has(packageId)) {
        const response = await fetch(`${CATALOG_API}${packageId}`, { headers: { "User-Agent": "ciutatis-civic-data" } });
        if (!response.ok) throw new Error(`catalog API answered ${response.status}`);
        payloads.set(packageId, await response.json());
      }
      urls[key] = pickResourceUrl(payloads.get(packageId), name);
      if (!urls[key]) console.warn(`Catalog has no CSV named "${name}"; using the last known URL.`);
    } catch (error) {
      console.warn(`Could not read the catalog for ${packageId} (${error.message}); using the last known URL.`);
    }
    urls[key] ??= SOURCES[key].url;
  }
  return urls;
}

// Wide table: municipio_id, municipio_nombre, then one column per year.
// The census years are counts; every other year is a projection.
export function parsePopulation(rows) {
  const byMunicipio = new Map();
  for (const row of rows) {
    const code = municipioCode(row);
    const geoId = geoIdForPartido(code);
    if (!geoId) continue;
    const years = Object.keys(row)
      .filter((k) => /^\d{4}$/.test(k))
      .map((k) => ({ year: Number(k), value: toNumber(row[k]) }))
      .filter((y) => Number.isFinite(y.value) && y.value > 0)
      .map((y) => ({ year: y.year, value: Math.round(y.value) }))
      .sort((a, b) => a.year - b.year);
    if (years.length === 0) continue;
    const census = years.filter((y) => CENSUS_YEARS.includes(y.year));
    const projections = years.filter((y) => !CENSUS_YEARS.includes(y.year));
    byMunicipio.set(geoId, {
      partidoCode: code.padStart(5, "0"),
      name: municipioName(row),
      census,
      latestProjection: projections.at(-1) ?? null,
    });
  }
  return byMunicipio;
}

async function loadText(source) {
  if (/^https?:\/\//.test(source)) {
    const response = await fetch(source, { headers: { "User-Agent": "ciutatis-civic-data" } });
    if (!response.ok) throw new Error(`Download failed (${response.status}) for ${source}`);
    return response.text();
  }
  return readFile(source, "utf8");
}

function emptyFile(geoId, partidoCode, name) {
  return {
    schema: "ciutatis.municipio-finance/1",
    geoId,
    partidoCode,
    name,
    province: "Buenos Aires",
    currency: "ARS",
    amounts: "nominal",
    series: {},
  };
}

export function buildMunicipioFiles({ transferencias, tributos, poblacion = null, retrievedAt, urls = {} }) {
  const series = { transferencias, tributos };
  const files = new Map();
  for (const [key, aggregated] of Object.entries(series)) {
    if (!aggregated) continue;
    const meta = { ...SOURCES[key], url: urls[key] ?? SOURCES[key].url, retrievedAt, coverage: aggregated.coverage };
    for (const [geoId, data] of aggregated.byMunicipio) {
      let file = files.get(geoId);
      if (!file) {
        file = emptyFile(geoId, data.partidoCode, data.name);
        files.set(geoId, file);
      }
      file.series[key] = { source: meta, years: data.years, recentMonths: data.recentMonths };
    }
  }
  if (poblacion) {
    const source = { ...SOURCES.poblacion, url: urls.poblacion ?? SOURCES.poblacion.url, retrievedAt };
    for (const [geoId, data] of poblacion) {
      let file = files.get(geoId);
      if (!file) {
        file = emptyFile(geoId, data.partidoCode, data.name);
        files.set(geoId, file);
      }
      file.population = { source, census: data.census, latestProjection: data.latestProjection };
    }
  }
  return files;
}

// The latest year that nearly every municipio reports in full (90% or more),
// so a comparison never sets twelve months of one municipio against nine of
// another, and one late municipio doesn't hold the whole Province back.
export const COMPARISON_COVERAGE = 0.9;

export function comparisonYear(files, key) {
  const fullByYear = new Map();
  let withSeries = 0;
  for (const file of files.values()) {
    const years = file.series[key]?.years;
    if (!years) continue;
    withSeries++;
    for (const y of years) {
      if (y.monthsReported === 12) fullByYear.set(y.year, (fullByYear.get(y.year) ?? 0) + 1);
    }
  }
  if (withSeries === 0) return null;
  const needed = Math.ceil(withSeries * COMPARISON_COVERAGE);
  const eligible = [...fullByYear].filter(([, count]) => count >= needed).map(([year]) => year);
  return eligible.length ? Math.max(...eligible) : null;
}

// One row per municipio for the comparison table: population and the totals
// of the comparison year. Written without indentation, since every municipio
// page loads it.
export function buildIndex(files, retrievedAt) {
  const years = {
    transferencias: comparisonYear(files, "transferencias"),
    tributos: comparisonYear(files, "tributos"),
  };
  const municipios = [];
  for (const [geoId, file] of [...files.entries()].sort()) {
    const entry = { geoId, name: file.name, partidoCode: file.partidoCode };
    const pop = file.population;
    const latestPop = pop?.latestProjection ?? pop?.census?.at(-1) ?? null;
    if (latestPop) entry.population = { year: latestPop.year, value: latestPop.value, projected: Boolean(pop.latestProjection) };
    const totals = {};
    let transferRow = null;
    for (const [key, year] of Object.entries(years)) {
      if (year == null) continue;
      const row = file.series[key]?.years.find((y) => y.year === year && y.monthsReported === 12);
      if (row) totals[key] = row.total;
      if (key === "transferencias" && row) transferRow = row;
    }
    if (Object.keys(totals).length) entry.totals = totals;
    if (transferRow) {
      const taxRow = file.series.tributos?.years.find((y) => y.year === transferRow.year && y.monthsReported === 12);
      const own = ownResourcesOfYear(transferRow, taxRow);
      if (own != null) entry.ownResources = own;
    }
    municipios.push(entry);
  }
  return { schema: "ciutatis.municipio-finance-index/2", retrievedAt, comparisonYears: years, municipios };
}

export const IPC_SERIES_ID = "sspm.148.3_INIVELNAL_DICI_M_26";
const DAY_MS = 86_400_000;

const isoMonthFromDay = (day) => new Date(day * DAY_MS).toISOString().slice(0, 7);

// Compact IPC file for the municipio pages. The packed economy snapshot
// already carries INDEC's national CPI; this writes the monthly index and
// the yearly averages the finance section uses to show constant pesos.
export function buildIpcIndex(packed, seriesId = IPC_SERIES_ID) {
  if (packed?.format !== "packed-1" || !Array.isArray(packed.series) || !Array.isArray(packed.data)) {
    throw new Error("IPC snapshot is not a packed-1 economy file");
  }
  const meta = packed.series.find((row) => row.id === seriesId);
  const column = packed.data.find((row) => row.id === seriesId);
  if (!meta || !column || !Array.isArray(column.t) || !Array.isArray(column.v)) {
    throw new Error(`IPC series ${seriesId} is missing from the economy snapshot`);
  }
  const months = {};
  const byYear = new Map();
  let day = 0;
  const length = Math.min(column.t.length, column.v.length);
  for (let i = 0; i < length; i++) {
    day = i === 0 ? Number(column.t[i]) : day + Number(column.t[i]);
    const value = Number(column.v[i]);
    if (!Number.isFinite(day) || !Number.isFinite(value) || value <= 0) continue;
    const month = isoMonthFromDay(day);
    months[month] = value;
    const year = Number(month.slice(0, 4));
    const list = byYear.get(year) ?? [];
    list.push(value);
    byYear.set(year, list);
  }
  if (Object.keys(months).length === 0) throw new Error(`IPC series ${seriesId} has no usable observations`);
  const years = {};
  const fullYears = [];
  for (const [year, values] of [...byYear.entries()].sort((a, b) => a[0] - b[0])) {
    const average = Math.round((values.reduce((sum, n) => sum + n, 0) / values.length) * 1e6) / 1e6;
    years[String(year)] = { average, months: values.length };
    if (values.length === 12) fullYears.push(year);
  }
  if (fullYears.length === 0) throw new Error(`IPC series ${seriesId} has no full year`);
  return {
    schema: "ciutatis.ipc-nacional/1",
    seriesId,
    title: meta.title,
    publisher: meta.publisher,
    license: meta.license,
    datasetUrl: meta.datasetUrl,
    unit: meta.unit,
    baseYear: Math.max(...fullYears),
    months,
    years,
  };
}

const withoutDates = (value) =>
  JSON.stringify(value, (key, v) => (key === "retrievedAt" ? undefined : v));

// Writes the file unless only retrievedAt would change, so a refresh with the
// same published numbers leaves the repository untouched.
export async function writeIfChanged(filePath, value, format = (v) => JSON.stringify(v)) {
  try {
    const existing = JSON.parse(await readFile(filePath, "utf8"));
    if (withoutDates(existing) === withoutDates(value)) return false;
  } catch {
    // Missing or unreadable file: write it.
  }
  await writeFile(filePath, `${format(value)}\n`);
  return true;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : fallback;
  };
  const here = path.dirname(fileURLToPath(import.meta.url));
  const outDir = path.resolve(opt("--out", path.join(here, "..", "..", "public", "data", "municipios")));
  const ipcSnapshot = path.resolve(opt("--ipc-snapshot", path.join(here, "..", "..", "..", "..", "packages", "economy", "snapshots", "panel.json")));
  const retrievedAt = new Date().toISOString().slice(0, 10);

  const given = { transferencias: opt("--transferencias"), tributos: opt("--tributos"), poblacion: opt("--poblacion") };
  const urls = Object.values(given).every(Boolean) ? {} : await resolveSourceUrls();
  const sourceOf = (key) => given[key] ?? urls[key];
  const transferencias = aggregateSeries(parseCsv(await loadText(sourceOf("transferencias"))));
  const tributos = aggregateSeries(parseCsv(await loadText(sourceOf("tributos"))));
  const poblacion = parsePopulation(parseCsv(await loadText(sourceOf("poblacion"))));
  // A series that parses to nothing means its format changed: stop rather
  // than publish pages with a section silently missing.
  const minimum = minMunicipios();
  for (const [key, size] of [["transferencias", transferencias.byMunicipio.size], ["tributos", tributos.byMunicipio.size], ["poblacion", poblacion.size]]) {
    if (size === 0) throw new Error(`The ${key} series parsed no municipio rows; check its columns`);
    if (size < minimum) throw new Error(`The ${key} series has only ${size} municipios (expected at least ${minimum}); check its rows`);
  }
  const files = buildMunicipioFiles({ transferencias, tributos, poblacion, retrievedAt, urls });
  if (files.size === 0) throw new Error("No municipio rows parsed; refusing to write empty data");

  await mkdir(outDir, { recursive: true });
  let changed = 0;
  for (const [geoId, file] of [...files.entries()].sort()) {
    if (await writeIfChanged(path.join(outDir, `${geoId.replace(":", "-")}.json`), file)) changed++;
  }
  await writeIfChanged(path.join(outDir, "index.json"), buildIndex(files, retrievedAt));
  try {
    const ipc = buildIpcIndex(JSON.parse(await readFile(ipcSnapshot, "utf8")));
    if (await writeIfChanged(path.join(outDir, "ipc.json"), ipc)) changed++;
  } catch (error) {
    console.warn(`Could not refresh the IPC index (${error.message}); real amounts stay unavailable until ipc.json is present.`);
  }
  console.log(`${files.size} municipios, ${changed} files changed in ${outDir}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
