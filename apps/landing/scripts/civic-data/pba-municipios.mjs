#!/usr/bin/env node
// Builds the public finance files for the 135 municipios of Buenos Aires
// province from the province's open-data catalog (Ministerio de Economía,
// CC BY 4.0). One JSON per municipio goes to public/data/municipios/, named
// after the Ciutatis geo entity id (ar:060791 -> ar-060791.json), plus an
// index.json. Amounts are nominal pesos, exactly as published.
//
// Usage:
//   node scripts/civic-data/pba-municipios.mjs [--out <dir>]
//     [--transferencias <csv path or url>] [--tributos <csv path or url>]

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
  tributos: {
    id: "pba-tributos-descentralizados",
    title: "Tributos provinciales descentralizados a los municipios",
    publisher: "Ministerio de Economía de la Provincia de Buenos Aires",
    license: "CC BY 4.0",
    datasetUrl: DATASET_URL,
    url: `${RESOURCE_BASE}/362194db-8eaf-456e-8ff1-7d8b9cfc89c7/download/tributos-descentralizados-012010_082026.csv`,
  },
};

const RECENT_MONTHS = 13;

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

const round2 = (n) => Math.round(n * 100) / 100;
const monthKey = (year, month) => `${year}-${String(month).padStart(2, "0")}`;

// Folds the monthly rows of one series into per-municipio yearly totals by
// concept and the last RECENT_MONTHS monthly totals.
export function aggregateSeries(rows) {
  const byMunicipio = new Map();
  let latest = null;
  let earliest = null;

  for (const row of rows) {
    const year = Number(row.anio);
    const month = Number(row.mes);
    const amount = Number(row.monto);
    const geoId = geoIdForPartido(row.municipio_id);
    if (!geoId || !Number.isInteger(year) || !Number.isInteger(month) || !Number.isFinite(amount)) continue;
    const key = monthKey(year, month);
    if (!latest || key > latest) latest = key;
    if (!earliest || key < earliest) earliest = key;

    let entry = byMunicipio.get(geoId);
    if (!entry) {
      entry = { geoId, partidoCode: row.municipio_id.padStart(5, "0"), name: row.municipio_nombre, years: new Map(), months: new Map() };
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

async function loadText(source) {
  if (/^https?:\/\//.test(source)) {
    const response = await fetch(source, { headers: { "User-Agent": "ciutatis-civic-data" } });
    if (!response.ok) throw new Error(`Download failed (${response.status}) for ${source}`);
    return response.text();
  }
  return readFile(source, "utf8");
}

export function buildMunicipioFiles({ transferencias, tributos, retrievedAt }) {
  const series = { transferencias, tributos };
  const files = new Map();
  for (const [key, aggregated] of Object.entries(series)) {
    if (!aggregated) continue;
    const meta = { ...SOURCES[key], retrievedAt, coverage: aggregated.coverage };
    for (const [geoId, data] of aggregated.byMunicipio) {
      let file = files.get(geoId);
      if (!file) {
        file = {
          schema: "ciutatis.municipio-finance/1",
          geoId,
          partidoCode: data.partidoCode,
          name: data.name,
          province: "Buenos Aires",
          currency: "ARS",
          amounts: "nominal",
          series: {},
        };
        files.set(geoId, file);
      }
      file.series[key] = { source: meta, years: data.years, recentMonths: data.recentMonths };
    }
  }
  return files;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : fallback;
  };
  const here = path.dirname(fileURLToPath(import.meta.url));
  const outDir = path.resolve(opt("--out", path.join(here, "..", "..", "public", "data", "municipios")));
  const retrievedAt = new Date().toISOString().slice(0, 10);

  const transferencias = aggregateSeries(parseCsv(await loadText(opt("--transferencias", SOURCES.transferencias.url))));
  const tributos = aggregateSeries(parseCsv(await loadText(opt("--tributos", SOURCES.tributos.url))));
  const files = buildMunicipioFiles({ transferencias, tributos, retrievedAt });
  if (files.size === 0) throw new Error("No municipio rows parsed; refusing to write empty data");

  await mkdir(outDir, { recursive: true });
  const index = [];
  for (const [geoId, file] of [...files.entries()].sort()) {
    await writeFile(path.join(outDir, `${geoId.replace(":", "-")}.json`), `${JSON.stringify(file)}\n`);
    index.push({ geoId, name: file.name, partidoCode: file.partidoCode });
  }
  await writeFile(
    path.join(outDir, "index.json"),
    `${JSON.stringify({ schema: "ciutatis.municipio-finance-index/1", retrievedAt, municipios: index }, null, 2)}\n`,
  );
  console.log(`Wrote ${files.size} municipio files to ${outDir}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
