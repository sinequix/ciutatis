import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { packAuctions, parseColocaciones, type AuctionFile, type AuctionRecord } from "./auctions.js";
import { inflateRaw } from "./inflate-node.js";
import { readWorkbook } from "./xlsx.js";

/**
 * Turns the Treasury's yearly "Colocaciones de deuda" workbooks into one
 * `auctions.json`.
 *
 *   tsx src/auctions-cli.ts --dir <folder> [--out <file>]
 */

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

/** `colocaciones_30-11-26.xlsx` -> 2026-11-30. Null when the name has no day-month-year. */
function cutoffOf(file: string): string | null {
  const m = /(\d{2})[-_](\d{2})[-_](\d{4}|\d{2})(?!\d)/.exec(file);
  if (!m) return null;
  const year = m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const [day, month] = [Number(m[1]), Number(m[2])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

function mostCommonYear(records: AuctionRecord[]): number {
  const counts = new Map<number, number>();
  for (const r of records) {
    const year = Number(r.settled.slice(0, 4));
    counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  let best = 0;
  let bestCount = -1;
  for (const [year, count] of counts) {
    if (count > bestCount) {
      best = year;
      bestCount = count;
    }
  }
  return best;
}

const dir = arg("dir");
if (!dir) {
  console.error("Usage: tsx src/auctions-cli.ts --dir <folder> [--out <file>]");
  process.exit(2);
}
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = arg("out") ?? join(packageRoot, "auctions.json");

const names = readdirSync(dir)
  .filter((f) => /^coloc.*\.xlsx$/i.test(f))
  .sort();
const records: AuctionRecord[] = [];
const files: AuctionFile[] = [];
for (const file of names) {
  const sheets = readWorkbook(readFileSync(join(dir, file)), inflateRaw);
  if (!sheets.some((s) => s.name.trim().toLowerCase() === "letras")) {
    console.log(`${file}: skipped, no "Letras" sheet (the 2020 layout)`);
    continue;
  }
  const rows = parseColocaciones(sheets, 0);
  if (rows.length === 0) {
    console.log(`${file}: skipped, no placement rows found`);
    continue;
  }
  const year = mostCommonYear(rows);
  const parsed = parseColocaciones(sheets, year);
  const perSheet = new Map<string, number>();
  for (const r of parsed) perSheet.set(r.sheet, (perSheet.get(r.sheet) ?? 0) + 1);
  const dates = parsed.map((r) => r.settled).sort();
  console.log(
    `${file}: year ${year}, ${parsed.length} rows (${[...perSheet].map(([s, n]) => `${s} ${n}`).join(", ")}), settled ${dates[0]} to ${dates[dates.length - 1]}`,
  );
  files.push({ year, file, cutoff: cutoffOf(file), rows: parsed.length });
  records.push(...parsed);
}

records.sort(
  (a, b) =>
    a.settled.localeCompare(b.settled) || a.sheet.localeCompare(b.sheet) || a.instrument.localeCompare(b.instrument),
);
files.sort((a, b) => a.year - b.year);
const dataset = packAuctions(records, files, new Date().toISOString());
writeFileSync(out, JSON.stringify(dataset));
console.log(`Wrote ${records.length} rows from ${files.length} files to ${out}`);
