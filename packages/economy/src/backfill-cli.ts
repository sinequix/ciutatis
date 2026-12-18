import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { backfill } from "./backfill.js";
import { seriesById } from "./catalog.js";
import { assertPacked, mergePacked, packSnapshot } from "./pack.js";
import { MemoryStore } from "./store.js";

function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : fallback;
}

const snapshots = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "snapshots");
const from = arg("--from", "2025-01-01");
const lowFrequencyFrom = arg("--low-frequency-from", from);
const out = arg("--out", path.join(snapshots, "phase1.json"));
// `--packed` writes the compact file the public panel loads instead of the row-per-observation snapshot.
const packed = process.argv.includes("--packed");
// `--only a,b` reads those source ids and no others.
const only = arg("--only", "").split(",").filter(Boolean);
// `--merge-into file` adds what was read to that packed file and keeps its other sources.
// Titles, formulas and licences are then re-read from the catalog, so `--only none`
// rewrites that text without a fetch.
const mergeInto = arg("--merge-into", "");

if (mergeInto && !packed) throw new Error("--merge-into needs --packed");

const store = new MemoryStore();
const snapshot = await backfill(store, {
  from,
  lowFrequencyFrom,
  only: only.length > 0 ? only : undefined,
  onProgress: (line) => process.stdout.write(`  ${line}\n`),
});
let output: unknown = snapshot;
if (packed) {
  const fresh = packSnapshot(snapshot);
  if (mergeInto) {
    const base: unknown = JSON.parse(await readFile(mergeInto, "utf8"));
    assertPacked(base);
    // A source that failed is left as the file had it. The run list below still reports the failure.
    const merged = mergePacked(base, fresh);
    output = { ...merged, series: merged.series.map((item) => seriesById(item.id) ?? item) };
  } else {
    output = fresh;
  }
}
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, `${JSON.stringify(output)}\n`);
const failed = snapshot.runs.filter((run) => !run.ok);
process.stdout.write(
  `wrote ${snapshot.observations.length} observations across ${snapshot.series.length} series to ${out}\n`,
);
for (const run of snapshot.runs) {
  process.stdout.write(`${run.ok ? "ok" : "FAIL"} ${run.sourceId} rows=${run.rows} ${run.detail}\n`);
}
if (failed.length > 0) process.exitCode = 1;
