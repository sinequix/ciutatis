import { readFile } from "node:fs/promises";
import path from "node:path";

import { inspectPackedSnapshot } from "./snapshot-integrity.js";

function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : fallback;
}

const snapshots = path.join(path.dirname(new URL(import.meta.url).pathname), "..", "snapshots");
const file = arg("--in", path.join(snapshots, "panel.json"));

if (process.env.ECONOMY_DECIDE_ENABLED === "true") {
  process.stderr.write("ECONOMY_DECIDE_ENABLED must stay false: snapshot checks do not call Workers AI\n");
  process.exit(2);
}

const packed: unknown = JSON.parse(await readFile(file, "utf8"));
const report = inspectPackedSnapshot(packed);
process.stdout.write(
  `ok ${file} vintage=${report.vintage} series=${report.series} observations=${report.observations} sources=${report.sources}\n`,
);
