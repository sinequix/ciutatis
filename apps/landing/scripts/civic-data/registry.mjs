#!/usr/bin/env node
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { cabaAdapter } from "./adapters/caba.mjs";
import { pbaAdapter } from "./adapters/pba.mjs";
import {
  SCHEMA_ID,
  assertAdapter,
  assertLegacyPbaIndex,
  assertLegacyPbaMunicipioFile,
  assertNormalizedRecord,
} from "./schema-v3.mjs";

const adapters = new Map();

export function registerAdapter(adapter) {
  assertAdapter(adapter);
  if (adapters.has(adapter.id)) throw new Error(`Adapter already registered: ${adapter.id}`);
  adapters.set(adapter.id, adapter);
  return adapter;
}

export function getAdapter(id) {
  const adapter = adapters.get(id);
  if (!adapter) throw new Error(`Unknown adapter: ${id}`);
  return adapter;
}

export function listAdapters() {
  return [...adapters.values()].map((adapter) => ({
    id: adapter.id,
    provinceCode: adapter.provinceCode,
    provinceName: adapter.provinceName,
    sourceName: adapter.sourceName,
    sourceUrl: adapter.sourceUrl,
    license: adapter.license,
  }));
}

export function resetRegistryForTests() {
  adapters.clear();
}

export function registerDefaultAdapters() {
  if (!adapters.has(pbaAdapter.id)) registerAdapter(pbaAdapter);
  if (!adapters.has(cabaAdapter.id)) registerAdapter(cabaAdapter);
  return listAdapters();
}

export function runAdapter(id, rawInput) {
  const adapter = getAdapter(id);
  const records = adapter.parse(rawInput);
  if (!Array.isArray(records)) throw new Error(`Adapter ${id} parse() must return an array`);
  for (const record of records) {
    const result = adapter.validate(record);
    if (!result?.ok) {
      throw new Error(`Adapter ${id} produced an invalid record: ${(result?.errors ?? ["unknown error"]).join("; ")}`);
    }
    assertNormalizedRecord(record);
  }
  return {
    schema: SCHEMA_ID,
    adapter: adapter.id,
    provinceCode: adapter.provinceCode,
    records,
  };
}

export function runAll(inputsById) {
  const out = [];
  for (const adapter of adapters.values()) {
    if (!Object.hasOwn(inputsById, adapter.id)) continue;
    out.push(runAdapter(adapter.id, inputsById[adapter.id]));
  }
  return out;
}

export async function loadLegacyPbaDirectory(dir) {
  const names = (await readdir(dir)).filter((name) => /^ar-06\d{4}\.json$/.test(name)).sort();
  const files = [];
  for (const name of names) {
    const file = JSON.parse(await readFile(path.join(dir, name), "utf8"));
    files.push(assertLegacyPbaMunicipioFile(file));
  }
  const index = JSON.parse(await readFile(path.join(dir, "index.json"), "utf8"));
  assertLegacyPbaIndex(index);
  return { files, index };
}

async function loadText(source) {
  if (/^https?:\/\//.test(source)) {
    const response = await fetch(source, { headers: { "User-Agent": "ciutatis-civic-data" } });
    if (!response.ok) throw new Error(`Download failed (${response.status}) for ${source}`);
    return response.text();
  }
  return readFile(source, "utf8");
}

function argValue(args, name, fallback = null) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
}

async function main() {
  registerDefaultAdapters();
  const args = process.argv.slice(2);
  if (args.includes("--list") || args.length === 0) {
    console.log(JSON.stringify(listAdapters(), null, 2));
    return;
  }
  const adapterId = argValue(args, "--adapter");
  if (!adapterId) throw new Error("Pass --adapter <id> or --list");
  const outDir = argValue(args, "--out");
  let rawInput;
  if (adapterId === "pba") {
    const dir = argValue(args, "--from-dir");
    if (!dir) throw new Error("PBA runner needs --from-dir <municipios dir>");
    const { files } = await loadLegacyPbaDirectory(path.resolve(dir));
    rawInput = { files, capturedAt: argValue(args, "--captured-at") };
  } else if (adapterId === "caba") {
    const recaudacion = argValue(args, "--recaudacion");
    if (!recaudacion) throw new Error("CABA runner needs --recaudacion <csv|json>");
    const transfers = argValue(args, "--transfers");
    const population = argValue(args, "--population");
    rawInput = {
      recaudacion: await loadText(recaudacion),
      transfers: transfers ? await loadText(transfers) : null,
      population: population ? Number(population) : null,
      capturedAt: argValue(args, "--captured-at", new Date().toISOString().slice(0, 10)),
    };
  } else {
    throw new Error(`No CLI loader for adapter ${adapterId}`);
  }
  const result = runAdapter(adapterId, rawInput);
  if (outDir) {
    await mkdir(outDir, { recursive: true });
    const filePath = path.join(outDir, `${adapterId}-subnational-finance-v3.json`);
    await writeFile(filePath, `${JSON.stringify(result)}\n`);
    console.log(`${result.records.length} records written to ${filePath}`);
  } else {
    console.log(JSON.stringify({ schema: result.schema, adapter: result.adapter, records: result.records.length }));
  }
}

registerDefaultAdapters();

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
