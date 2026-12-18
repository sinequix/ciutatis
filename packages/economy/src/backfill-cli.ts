import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { backfill } from "./backfill.js";
import { MemoryStore } from "./store.js";

function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : fallback;
}

const from = arg("--from", "2025-01-01");
const out = arg("--out", path.join(path.dirname(new URL(import.meta.url).pathname), "..", "snapshots", "phase1.json"));
const store = new MemoryStore();
const snapshot = await backfill(store, { from });
await mkdir(path.dirname(out), { recursive: true });
await writeFile(out, `${JSON.stringify(snapshot)}\n`);
const failed = snapshot.runs.filter((run) => !run.ok);
process.stdout.write(
  `wrote ${snapshot.observations.length} observations across ${snapshot.series.length} series to ${out}\n`,
);
for (const run of snapshot.runs) {
  process.stdout.write(`${run.ok ? "ok" : "FAIL"} ${run.sourceId} rows=${run.rows} ${run.detail}\n`);
}
if (failed.length > 0) process.exitCode = 1;
