import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { backfill } from "./backfill.js";
import { PRIVATE_PANEL_KEY, PUBLISHED_SERIES, RESTRICTED_SERIES, seriesById } from "./catalog.js";
import { inflateRaw } from "./inflate-node.js";
import { assertPacked, carrySeries, mergePacked, packSnapshot, withoutSeries } from "./pack.js";
import type { PackedSnapshot } from "./types.js";
import { mergeRawIndex, rawIndexKey, recordingFetch, replayingFetch, workerRawStore, type RawEntry } from "./raw-store.js";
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
// `--series a,b` reads those series ids and no others. With `--merge-into` only they are replaced.
// `--series new` reads every catalog series the file does not have yet.
const seriesArg = arg("--series", "");
// `--vintage 2026-12-18` reads data up to that day and files it under that vintage, so it can be merged into a file of that day.
const vintage = arg("--vintage", "");

// `--raw-store http://127.0.0.1:8791` keeps every download in the R2 bucket, through the economy worker
// at that origin, before it is parsed. The worker's ingest token is read from ECONOMY_INGEST_TOKEN.
const rawStoreAt = arg("--raw-store", "");
// `--from-raw` asks no source: it parses the files the bucket holds for the vintage.
const fromRaw = process.argv.includes("--from-raw");
// `--publish` also writes the packed file to the bucket, as the snapshot the worker serves.
const publish = process.argv.includes("--publish");

// `--restricted` also reads the series whose terms keep them private (BYMA's indices). Their downloads and the snapshot
// that holds them go to the private bucket only: the file written to `--out` never has them.
const restricted = process.argv.includes("--restricted");
const restrictedIds = new Set(RESTRICTED_SERIES.map((item) => item.id));

if (restricted && (!packed || !rawStoreAt)) throw new Error("--restricted needs --packed and --raw-store: private series are kept in the bucket only");
if (mergeInto && !packed) throw new Error("--merge-into needs --packed");
if ((fromRaw || publish) && !rawStoreAt) throw new Error("--from-raw and --publish need --raw-store");
if (publish && !packed) throw new Error("--publish needs --packed");
if (rawStoreAt && !process.env.ECONOMY_INGEST_TOKEN) throw new Error("--raw-store needs ECONOMY_INGEST_TOKEN in the environment");
// Files in the bucket are kept by vintage, so a run that stores or reads them names its day.
const rawVintage = vintage || new Date().toISOString().slice(0, 10);
const rawStore = rawStoreAt ? workerRawStore(rawStoreAt, process.env.ECONOMY_INGEST_TOKEN ?? "") : null;
const stored: RawEntry[] = [];
let replayed = 0;
let missing = 0;
const fetchImpl = !rawStore
  ? undefined
  : fromRaw
    ? replayingFetch(rawStore, rawVintage, (url, bytes) => {
        if (bytes == null) {
          missing += 1;
          process.stdout.write(`  not in the raw store: ${url}\n`);
        } else replayed += 1;
      })
    : recordingFetch(rawStore, rawVintage, stored);
if (seriesArg === "new" && !mergeInto) throw new Error("--series new needs --merge-into");

let wanted = seriesArg && seriesArg !== "new" ? seriesArg.split(",").filter(Boolean) : undefined;
if (seriesArg === "new") {
  const base: unknown = JSON.parse(await readFile(mergeInto, "utf8"));
  assertPacked(base);
  const have = new Set(base.data.map((entry) => entry.id));
  wanted = PUBLISHED_SERIES.filter((item) => !have.has(item.id)).map((item) => item.id);
  process.stdout.write(`${wanted.length} series are not in ${mergeInto}\n`);
}

const store = new MemoryStore();
const snapshot = await backfill(store, {
  from,
  lowFrequencyFrom,
  ...(vintage || rawStore ? { vintage: rawVintage } : {}),
  ...(fetchImpl ? { fetchImpl } : {}),
  ...(wanted ? { series: wanted } : {}),
  ...(restricted ? { restricted: true } : {}),
  only: only.length > 0 ? only : undefined,
  inflate: inflateRaw,
  onProgress: (line) => process.stdout.write(`  ${line}\n`),
});
let output: unknown = snapshot;
if (packed) {
  const fresh = packSnapshot(snapshot);
  if (mergeInto) {
    const base: unknown = JSON.parse(await readFile(mergeInto, "utf8"));
    assertPacked(base);
    // A source that failed is left as the file had it. The run list below still reports the failure.
    const merged = mergePacked(base, fresh, { partial: wanted != null });
    output = { ...merged, series: merged.series.map((item) => seriesById(item.id) ?? item) };
  } else {
    output = fresh;
  }
}
await mkdir(path.dirname(out), { recursive: true });
// The file on disk can end up in a public repository: it never carries a private series.
const open = packed ? withoutSeries(output as PackedSnapshot, restrictedIds) : output;
const written = `${JSON.stringify(open)}\n`;
await writeFile(out, written);
// The private series go to a second file in the bucket, which a worker serves only when it is told to (PRIVATE_PANEL_KEY).
// It keeps those read now, or those it already had when this run did not read them.
let closed: PackedSnapshot | null = null;
if (packed && publish && rawStore) {
  const before = await rawStore.get(PRIVATE_PANEL_KEY);
  let withThem = output as PackedSnapshot;
  if (before) {
    const earlier: unknown = JSON.parse(new TextDecoder().decode(before));
    assertPacked(earlier);
    withThem = carrySeries(withThem, earlier, restrictedIds);
  }
  if (withThem.series.some((item) => restrictedIds.has(item.id))) closed = withThem;
}
if (rawStore) {
  const json = { url: "", contentType: "application/json" };
  const encode = (value: string) => new TextEncoder().encode(value);
  if (fromRaw) {
    process.stdout.write(`read ${replayed} stored files for ${rawVintage}; ${missing} were not in the raw store\n`);
  } else {
    const indexKey = rawIndexKey(rawVintage);
    const before = await rawStore.get(indexKey);
    const entries = mergeRawIndex(before ? JSON.parse(new TextDecoder().decode(before)) : null, stored);
    await rawStore.put(indexKey, encode(`${JSON.stringify({ vintage: rawVintage, entries })}\n`), json);
    const bytes = stored.reduce((total, entry) => total + entry.bytes, 0);
    process.stdout.write(`stored ${stored.length} downloads (${bytes} bytes) under raw/${rawVintage}/; the list is ${indexKey} with ${entries.length} entries\n`);
  }
  if (publish) {
    const body = encode(written);
    await rawStore.put(`snapshots/${rawVintage}/panel.json`, body, json);
    await rawStore.put("snapshots/panel.json", body, json);
    process.stdout.write(`published ${body.byteLength} bytes as snapshots/panel.json and snapshots/${rawVintage}/panel.json\n`);
    if (closed) {
      const whole = encode(`${JSON.stringify(closed)}\n`);
      await rawStore.put(PRIVATE_PANEL_KEY, whole, json);
      const kept = closed.series.filter((item) => restrictedIds.has(item.id)).length;
      process.stdout.write(`published ${whole.byteLength} bytes as ${PRIVATE_PANEL_KEY}, with ${kept} private series\n`);
    }
  }
}
const failed = snapshot.runs.filter((run) => !run.ok);
// The private series are read and counted here, and left out of the file: say so, so the count is not taken for its content.
const privateRead = packed ? snapshot.series.filter((item) => restrictedIds.has(item.id)).length : 0;
process.stdout.write(
  privateRead > 0
    ? `read ${snapshot.observations.length} observations across ${snapshot.series.length} series; ${privateRead} of them are private and are not in ${out}\n`
    : `wrote ${snapshot.observations.length} observations across ${snapshot.series.length} series to ${out}\n`,
);
for (const run of snapshot.runs) {
  process.stdout.write(`${run.ok ? "ok" : "FAIL"} ${run.sourceId} rows=${run.rows} ${run.detail}\n`);
}
if (failed.length > 0) process.exitCode = 1;
