import { createHash } from "node:crypto";
import { appendFile, readFile } from "node:fs/promises";
import path from "node:path";

import { planPublish } from "./snapshot-integrity.js";
import type { PackedSnapshot } from "./types.js";

/**
 * Compares the copy of the panel snapshot that the site serves with the file in the repo, and
 * says whether the refresh workflow must write the repo file to the bucket. It reads two files
 * and writes nothing to the bucket: the workflow job that holds the bucket keys does that, and
 * it uploads only a file with the SHA-256 this script printed.
 *
 *   tsx src/publish-check-cli.ts --served <file> [--candidate <file>] [--accept-regressions]
 *
 * Exit 3: the candidate would drop a series, end one earlier or cut one short. A person must
 * look, and pass --accept-regressions to go on.
 */
function arg(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : fallback;
}

const packageRoot = path.join(path.dirname(new URL(import.meta.url).pathname), "..");
const servedFile = arg("--served", "");
const candidateFile = arg("--candidate", path.join(packageRoot, "snapshots", "panel.json"));
const accept = process.argv.includes("--accept-regressions");

if (!servedFile) {
  process.stderr.write("--served <file> is required: the answer of GET /api/economy/panel\n");
  process.exit(2);
}

const servedText = await readFile(servedFile, "utf8");
const candidateText = await readFile(candidateFile, "utf8");
const plan = planPublish(servedText, candidateText);
const candidate = JSON.parse(candidateText) as PackedSnapshot;
const sha256 = createHash("sha256").update(candidateText).digest("hex");

if (plan.regressions.length > 0) {
  process.stdout.write(`The repo file loses data that the served copy has, in ${plan.regressions.length} series:\n`);
  for (const line of plan.regressions.slice(0, 40)) process.stdout.write(`- ${line}\n`);
  if (plan.regressions.length > 40) process.stdout.write(`- … ${plan.regressions.length - 40} more\n`);
  if (!accept) {
    process.stderr.write("publish stopped: a person must compare the two files. Pass --accept-regressions to publish the repo file.\n");
    process.exit(3);
  }
  process.stdout.write("Accepted with --accept-regressions.\n");
}

process.stdout.write(
  plan.publish
    ? `The served copy differs from the repo file (vintage ${candidate.vintage}, sha256 ${sha256}). Publish it.\n`
    : `The served copy has the bytes of the repo file (vintage ${candidate.vintage}). Nothing to publish.\n`,
);

if (process.env.GITHUB_OUTPUT) {
  await appendFile(process.env.GITHUB_OUTPUT, `publish=${plan.publish}\nvintage=${candidate.vintage}\nsha256=${sha256}\n`);
}
