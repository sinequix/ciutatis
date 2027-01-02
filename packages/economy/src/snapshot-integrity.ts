import { PUBLISHED_SERIES, RESTRICTED_SERIES, isRestrictedSeries } from "./catalog.js";
import { assertPacked, isoDay } from "./pack.js";
import type { PackedSnapshot, SeriesMeta } from "./types.js";
import { EconomyInputError, parseIsoDate } from "./validate.js";

const BOND_SOURCE_ID = "sspm-bond-csv";
const RESTRICTED_IDS = new Set(RESTRICTED_SERIES.map((item) => item.id));

export interface SnapshotIntegrity {
  vintage: string;
  generatedAt: string;
  series: number;
  observations: number;
  sources: number;
  lastPeriods: Record<string, string>;
}

export interface VintageChange {
  id: string;
  beforeLast: string | null;
  afterLast: string | null;
  beforeCount: number;
  afterCount: number;
}

export interface VintageSummary {
  previousVintage: string | null;
  vintage: string;
  generatedAt: string;
  series: number;
  observations: number;
  previousObservations: number | null;
  sources: number;
  changedSeries: VintageChange[];
}

function fail(message: string): never {
  throw new EconomyInputError(message);
}

function lastPeriod(entry: { t: number[] }): string | null {
  if (entry.t.length === 0) return null;
  let day = 0;
  for (let index = 0; index < entry.t.length; index += 1) {
    day = index === 0 ? (entry.t[index] ?? 0) : day + (entry.t[index] ?? 0);
  }
  return isoDay(day);
}

function observationCount(packed: PackedSnapshot): number {
  return packed.data.reduce((total, entry) => total + entry.v.length, 0);
}

function seriesById(packed: PackedSnapshot): Map<string, SeriesMeta> {
  return new Map(packed.series.map((item) => [item.id, item]));
}

/**
 * Checks a packed panel snapshot without the network and without Workers AI.
 * The file is the one the public panel loads: packed-1, one vintage, published
 * series only, matching columns, strictly increasing days, finite values.
 */
export function inspectPackedSnapshot(value: unknown): SnapshotIntegrity {
  assertPacked(value);
  const packed = value;
  parseIsoDate(packed.vintage, "vintage");
  if (typeof packed.generatedAt !== "string" || Number.isNaN(Date.parse(packed.generatedAt))) {
    fail("generatedAt must be an ISO timestamp");
  }

  const seenSeries = new Set<string>();
  for (const item of packed.series) {
    if (seenSeries.has(item.id)) fail(`duplicate series id: ${item.id}`);
    seenSeries.add(item.id);
    if (RESTRICTED_IDS.has(item.id) || isRestrictedSeries(item)) {
      fail(`restricted series must not be in the public snapshot: ${item.id}`);
    }
    const published = PUBLISHED_SERIES.find((entry) => entry.id === item.id);
    if (!published && item.sourceId !== BOND_SOURCE_ID) {
      fail(`series ${item.id} is not in the published catalog`);
    }
  }

  const seenData = new Set<string>();
  const lastPeriods: Record<string, string> = {};
  let observations = 0;
  for (const entry of packed.data) {
    if (seenData.has(entry.id)) fail(`duplicate data column: ${entry.id}`);
    seenData.add(entry.id);
    if (!seenSeries.has(entry.id)) fail(`data column ${entry.id} has no series metadata`);
    if (entry.t.length !== entry.v.length) fail(`series ${entry.id} has ${entry.t.length} days and ${entry.v.length} values`);
    if (entry.t.length === 0) fail(`series ${entry.id} has no observations`);
    let day = 0;
    let previous: number | null = null;
    for (let index = 0; index < entry.t.length; index += 1) {
      const delta = entry.t[index];
      const value = entry.v[index];
      if (!Number.isInteger(delta)) fail(`series ${entry.id} has a non-integer day at ${index}`);
      if (typeof value !== "number" || !Number.isFinite(value)) fail(`series ${entry.id} has a non-finite value at ${index}`);
      day = index === 0 ? (delta ?? 0) : day + (delta ?? 0);
      if (previous != null && day <= previous) fail(`series ${entry.id} days are not strictly increasing`);
      previous = day;
    }
    observations += entry.v.length;
    const last = lastPeriod(entry);
    if (last) lastPeriods[entry.id] = last;
  }

  for (const id of seenSeries) {
    if (!seenData.has(id)) fail(`series ${id} has no data column`);
  }

  for (const item of PUBLISHED_SERIES) {
    if (!seenSeries.has(item.id)) fail(`published series ${item.id} is missing from the snapshot`);
  }

  if (packed.runs.length === 0) fail("snapshot has no source runs");
  const sources = new Set<string>();
  for (const run of packed.runs) {
    if (sources.has(run.sourceId)) fail(`duplicate source run: ${run.sourceId}`);
    sources.add(run.sourceId);
    if (!run.ok) fail(`source ${run.sourceId} is not ok: ${run.detail}`);
    if (!Number.isInteger(run.rows) || run.rows < 0) fail(`source ${run.sourceId} has an invalid row count`);
  }

  const meta = seriesById(packed);
  for (const id of ["bcra.monetarias.1", "bcra.monetarias.5", "imf.NGDP_RPCH.ARG"]) {
    if (!meta.has(id) || !lastPeriods[id]) fail(`official series ${id} is missing`);
  }

  return {
    vintage: packed.vintage,
    generatedAt: packed.generatedAt,
    series: packed.series.length,
    observations,
    sources: packed.runs.length,
    lastPeriods,
  };
}

/** Code unit order: the same on every machine, which `localeCompare` does not promise. */
function byText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Content that matters for a refresh: series, columns and runs. Vintage and generatedAt are ignored.
 * The place of an entry in a list is ignored too: a file written before the series had a fixed order
 * holds them in the order their downloads ended. The lists are sorted here, so the same entries in
 * other places compare as equal. `inspectPackedSnapshot` rejects a repeated series id or source run,
 * so the sort leaves no two entries whose order depends on the input.
 */
export function snapshotContentKey(packed: PackedSnapshot): string {
  return JSON.stringify({
    series: [...packed.series].sort((a, b) => byText(a.id, b.id)),
    data: [...packed.data].sort((a, b) => byText(a.id, b.id)),
    runs: [...packed.runs].sort((a, b) => byText(a.sourceId, b.sourceId)),
  });
}

export function snapshotsDiffer(before: PackedSnapshot, after: PackedSnapshot): boolean {
  return snapshotContentKey(before) !== snapshotContentKey(after);
}

/** A series may lose this share of its observations in one refresh before a person must look. */
export const REFRESH_MAX_LOST_SHARE = 0.1;

/**
 * What a refresh must not do without a person: drop a series, end a series on an earlier day, or
 * lose more than `REFRESH_MAX_LOST_SHARE` of the observations of a series. Each line names one
 * series. An empty list means that the new file only adds days or revises values.
 *
 * The refresh that no person reviews lands and publishes the file, so these rules stand in for
 * the comparison a person made. They do not look at the values: a revised value passes.
 */
export function refreshRegressions(before: PackedSnapshot, after: PackedSnapshot): string[] {
  const afterData = new Map(after.data.map((entry) => [entry.id, entry]));
  const lines: string[] = [];
  for (const previous of [...before.data].sort((a, b) => byText(a.id, b.id))) {
    const entry = afterData.get(previous.id);
    if (!entry || entry.v.length === 0) {
      lines.push(`${previous.id}: the series is gone (it had ${previous.v.length} observations)`);
      continue;
    }
    const beforeLast = lastPeriod(previous);
    const afterLast = lastPeriod(entry);
    // ISO days compare as text.
    if (beforeLast && afterLast && afterLast < beforeLast) {
      lines.push(`${previous.id}: the last day moved back from ${beforeLast} to ${afterLast}`);
      continue;
    }
    const lost = previous.v.length - entry.v.length;
    if (lost > previous.v.length * REFRESH_MAX_LOST_SHARE) {
      lines.push(`${previous.id}: ${lost} of ${previous.v.length} observations are gone`);
    }
  }
  return lines;
}

export interface PublishPlan {
  /** False when the copy the site serves already has the bytes of the candidate. */
  publish: boolean;
  /** `refreshRegressions` from the served copy to the candidate. Not empty: a person must look first. */
  regressions: string[];
}

/**
 * Decides whether the file in the repo must replace the copy the site serves. Both arguments are
 * the text of a packed snapshot. The candidate must pass `inspectPackedSnapshot`, which also
 * rejects a restricted series. The served copy must be a packed snapshot, but it may fail the
 * other checks: a file from before a catalog change must not block its own replacement.
 */
export function planPublish(servedText: string, candidateText: string): PublishPlan {
  const candidate = JSON.parse(candidateText) as PackedSnapshot;
  inspectPackedSnapshot(candidate);
  if (servedText === candidateText) return { publish: false, regressions: [] };
  const served: unknown = JSON.parse(servedText);
  assertPacked(served);
  return { publish: true, regressions: refreshRegressions(served, candidate) };
}

export function summarizeVintage(after: PackedSnapshot, before: PackedSnapshot | null): VintageSummary {
  const afterIntegrity = inspectPackedSnapshot(after);
  const beforeData = new Map((before?.data ?? []).map((entry) => [entry.id, entry]));
  const changedSeries: VintageChange[] = [];
  for (const entry of after.data) {
    const previous = beforeData.get(entry.id);
    const beforeLast = previous ? lastPeriod(previous) : null;
    const afterLast = lastPeriod(entry);
    const beforeCount = previous?.v.length ?? 0;
    const afterCount = entry.v.length;
    const beforeValue = previous?.v.at(-1);
    const afterValue = entry.v.at(-1);
    if (beforeLast !== afterLast || beforeCount !== afterCount || beforeValue !== afterValue) {
      changedSeries.push({ id: entry.id, beforeLast, afterLast, beforeCount, afterCount });
    }
  }
  changedSeries.sort((left, right) => left.id.localeCompare(right.id));
  return {
    previousVintage: before?.vintage ?? null,
    vintage: afterIntegrity.vintage,
    generatedAt: afterIntegrity.generatedAt,
    series: afterIntegrity.series,
    observations: afterIntegrity.observations,
    previousObservations: before ? observationCount(before) : null,
    sources: afterIntegrity.sources,
    changedSeries,
  };
}

export function formatVintageSummary(summary: VintageSummary): string {
  const lines = [
    `Vintage: ${summary.previousVintage ?? "none"} → ${summary.vintage}`,
    `Generated at: ${summary.generatedAt}`,
    `Series: ${summary.series}`,
    `Observations: ${summary.previousObservations ?? "none"} → ${summary.observations}`,
    `Sources: ${summary.sources}`,
    `Series with a new last date, count or last value: ${summary.changedSeries.length}`,
  ];
  for (const change of summary.changedSeries.slice(0, 40)) {
    lines.push(
      `- ${change.id}: ${change.beforeLast ?? "none"} (${change.beforeCount}) → ${change.afterLast ?? "none"} (${change.afterCount})`,
    );
  }
  if (summary.changedSeries.length > 40) {
    lines.push(`- … ${summary.changedSeries.length - 40} more`);
  }
  return `${lines.join("\n")}\n`;
}
