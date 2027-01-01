import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { backfill } from "./backfill.js";
import { RESTRICTED_SERIES, seriesById } from "./catalog.js";
import { inflateRaw } from "./inflate-node.js";
import { packSnapshot, withoutSeries } from "./pack.js";
import {
  formatVintageSummary,
  inspectPackedSnapshot,
  refreshRegressions,
  snapshotsDiffer,
  summarizeVintage,
} from "./snapshot-integrity.js";
import { MemoryStore } from "./store.js";
import type { PackedSnapshot } from "./types.js";
import { todayIso } from "./validate.js";

/** Daily panel window: DESIGN.md rebuilds history from these two starts. */
export const PANEL_FROM = "2003-01-01";
export const PANEL_LOW_FREQUENCY_FROM = "1992-01-01";

function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : fallback;
}

const packageRoot = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const out = arg("--out", path.join(packageRoot, "snapshots", "panel.json"));
const summaryOut = arg("--summary", "");
const vintage = arg("--vintage", todayIso());
const from = arg("--from", PANEL_FROM);
const lowFrequencyFrom = arg("--low-frequency-from", PANEL_LOW_FREQUENCY_FROM);
const acceptRegressions = process.argv.includes("--accept-regressions");
const restrictedIds = new Set(RESTRICTED_SERIES.map((item) => item.id));

if (process.env.ECONOMY_DECIDE_ENABLED === "true") {
  process.stderr.write("ECONOMY_DECIDE_ENABLED must stay false: the refresh does not call Workers AI\n");
  process.exit(2);
}

let previous: PackedSnapshot | null = null;
try {
  previous = JSON.parse(await readFile(out, "utf8")) as PackedSnapshot;
  inspectPackedSnapshot(previous);
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

const store = new MemoryStore();
const snapshot = await backfill(store, {
  from,
  lowFrequencyFrom,
  vintage,
  inflate: inflateRaw,
  onProgress: (line) => process.stdout.write(`  ${line}\n`),
});

const failed = snapshot.runs.filter((run) => !run.ok);
for (const run of snapshot.runs) {
  process.stdout.write(`${run.ok ? "ok" : "FAIL"} ${run.sourceId} rows=${run.rows} ${run.detail}\n`);
}
if (failed.length > 0) {
  process.stderr.write(`refresh stopped: ${failed.length} source(s) failed\n`);
  process.exit(1);
}

const packed = withoutSeries(packSnapshot(snapshot), restrictedIds);
const open: PackedSnapshot = { ...packed, series: packed.series.map((item) => seriesById(item.id) ?? item) };
inspectPackedSnapshot(open);

const changed = previous == null || snapshotsDiffer(previous, open);
const summary = summarizeVintage(open, previous);
const text = formatVintageSummary(summary);
process.stdout.write(text);

if (summaryOut) {
  await mkdir(path.dirname(summaryOut), { recursive: true });
  await writeFile(summaryOut, text);
}

if (!changed) {
  process.stdout.write("No series content changed. The snapshot file was left as it was.\n");
  process.exit(0);
}

// The workflow lands and publishes the new file with no person in between, so a file that
// loses data stops here and the earlier file stays. See `refreshRegressions`.
const regressions = previous ? refreshRegressions(previous, open) : [];
if (regressions.length > 0) {
  process.stdout.write(`The new file loses data in ${regressions.length} series:\n`);
  for (const line of regressions.slice(0, 40)) process.stdout.write(`- ${line}\n`);
  if (regressions.length > 40) process.stdout.write(`- … ${regressions.length - 40} more\n`);
  if (!acceptRegressions) {
    process.stderr.write("refresh stopped: a person must look at these series. Pass --accept-regressions to write the file.\n");
    process.exit(3);
  }
  process.stdout.write("Accepted with --accept-regressions.\n");
}

await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, `${JSON.stringify(open)}\n`);
process.stdout.write(`wrote ${open.data.reduce((total, entry) => total + entry.v.length, 0)} observations across ${open.series.length} series to ${out}\n`);
