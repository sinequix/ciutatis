import { bondYieldColumns } from "./bonds.js";
import { latestVintage } from "./store.js";
import {
  MAX_OBSERVATIONS,
  type EconomyStore,
  type Observation,
  type ObservationPage,
  type ObservationQuery,
  type PackedSnapshot,
  type SeriesMeta,
  type SnapshotFile,
  type UpsertCounts,
} from "./types.js";
import { EconomyInputError } from "./validate.js";

const DAY_MS = 86_400_000;

/** Days since 1970-01-01 for a `YYYY-MM-DD` period. NaN when the text is not a date. */
export function dayNumber(period: string): number {
  return Math.round(Date.parse(`${period}T00:00:00Z`) / DAY_MS);
}

export function isoDay(day: number): string {
  return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Keeps the latest vintage of each period and writes one column pair per
 * series. Values keep 10 significant digits, which drops binary float noise
 * such as 1427639.9999999965 and nothing a source published.
 */
export function packSnapshot(snapshot: SnapshotFile): PackedSnapshot {
  const bySeries = new Map<string, Observation[]>();
  for (const row of latestVintage(snapshot.observations)) {
    const list = bySeries.get(row.seriesId);
    if (list) list.push(row);
    else bySeries.set(row.seriesId, [row]);
  }
  const data = [...bySeries.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, rows]) => {
      rows.sort((a, b) => a.period.localeCompare(b.period));
      const t: number[] = [];
      const v: number[] = [];
      let previous = 0;
      for (const row of rows) {
        const day = dayNumber(row.period);
        if (!Number.isFinite(day)) continue;
        t.push(t.length === 0 ? day : day - previous);
        v.push(Number(row.value.toPrecision(10)));
        previous = day;
      }
      return { id, t, v };
    });
  return {
    format: "packed-1",
    generatedAt: snapshot.generatedAt,
    vintage: snapshot.vintage,
    series: snapshot.series,
    data,
    runs: snapshot.runs,
  };
}

/**
 * Puts the sources read in `addition` into `base` and leaves every other
 * source as it was. Both files must carry the same vintage, because a packed
 * file has one vintage for all of its series. A source whose run failed in
 * `addition` is not merged: `base` keeps the series and the run it had, so a
 * fetch that fails cannot remove data from the file.
 */
export function mergePacked(base: PackedSnapshot, addition: PackedSnapshot, options: { partial?: boolean } = {}): PackedSnapshot {
  assertPacked(base);
  assertPacked(addition);
  if (base.vintage !== addition.vintage) {
    throw new EconomyInputError(`cannot merge vintage ${addition.vintage} into ${base.vintage}. Run a full backfill.`);
  }
  if (options.partial) {
    // Some series of a source were read, not all of it. Only those are replaced, and a
    // source the file already had keeps its run: the new rows do not describe the whole source.
    const read = new Set(addition.data.map((entry) => entry.id));
    const known = new Set(base.runs.map((run) => run.sourceId));
    return {
      format: "packed-1",
      generatedAt: addition.generatedAt,
      vintage: base.vintage,
      series: [...base.series.filter((item) => !read.has(item.id)), ...addition.series.filter((item) => read.has(item.id))],
      data: [...base.data.filter((entry) => !read.has(entry.id)), ...addition.data].sort((a, b) => a.id.localeCompare(b.id)),
      runs: [...base.runs, ...addition.runs.filter((run) => !known.has(run.sourceId) && run.rows > 0)],
    };
  }
  const replaced = new Set(addition.runs.filter((run) => run.ok).map((run) => run.sourceId));
  const added = addition.series.filter((item) => replaced.has(item.sourceId));
  const addedIds = new Set(added.map((item) => item.id));
  const dropped = new Set(base.series.filter((item) => replaced.has(item.sourceId)).map((item) => item.id));
  for (const id of addedIds) dropped.add(id);
  return {
    format: "packed-1",
    generatedAt: addition.generatedAt,
    vintage: base.vintage,
    series: [...base.series.filter((item) => !dropped.has(item.id)), ...added],
    data: [
      ...base.data.filter((entry) => !dropped.has(entry.id)),
      ...addition.data.filter((entry) => addedIds.has(entry.id)),
    ].sort((a, b) => a.id.localeCompare(b.id)),
    runs: [...base.runs.filter((run) => !replaced.has(run.sourceId)), ...addition.runs.filter((run) => run.ok)],
  };
}

/**
 * A copy of `packed` without the series in `ids`: their descriptions, their numbers, and the run of a source that is left
 * with no series. This is what makes a file safe to write where others can read it.
 */
export function withoutSeries(packed: PackedSnapshot, ids: ReadonlySet<string>): PackedSnapshot {
  const series = packed.series.filter((item) => !ids.has(item.id));
  const gone = new Set(packed.series.filter((item) => ids.has(item.id)).map((item) => item.sourceId));
  for (const item of series) gone.delete(item.sourceId);
  return { ...packed, series, data: packed.data.filter((entry) => !ids.has(entry.id)), runs: packed.runs.filter((run) => !gone.has(run.sourceId)) };
}

/**
 * Puts the series `ids` that `from` holds into `into` when `into` does not have them, with their numbers and the run of
 * their source. A file that was published with private series keeps them when a later run did not read them again.
 */
export function carrySeries(into: PackedSnapshot, from: PackedSnapshot, ids: ReadonlySet<string>): PackedSnapshot {
  const have = new Set(into.series.map((item) => item.id));
  const carried = from.series.filter((item) => ids.has(item.id) && !have.has(item.id) && from.data.some((entry) => entry.id === item.id));
  if (carried.length === 0) return into;
  const carriedIds = new Set(carried.map((item) => item.id));
  const sources = new Set(carried.map((item) => item.sourceId));
  const known = new Set(into.runs.map((run) => run.sourceId));
  return {
    ...into,
    series: [...into.series, ...carried],
    data: [...into.data, ...from.data.filter((entry) => carriedIds.has(entry.id))].sort((a, b) => a.id.localeCompare(b.id)),
    runs: [...into.runs, ...from.runs.filter((run) => sources.has(run.sourceId) && !known.has(run.sourceId))],
  };
}

/** Throws when a value read from disk is not a packed snapshot. */
export function assertPacked(value: unknown): asserts value is PackedSnapshot {
  const record = value as Partial<PackedSnapshot> | null;
  const ok =
    record != null &&
    typeof record === "object" &&
    record.format === "packed-1" &&
    typeof record.vintage === "string" &&
    Array.isArray(record.series) &&
    Array.isArray(record.data) &&
    Array.isArray(record.runs);
  if (!ok) throw new EconomyInputError("not a packed snapshot (format packed-1 with series, data and runs)");
}

export interface SeriesColumn {
  id: string;
  /** Ascending day numbers. */
  days: Int32Array;
  values: Float64Array;
}

/** First index whose day is >= `day`. */
function lowerBound(days: Int32Array, day: number): number {
  let low = 0;
  let high = days.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((days[mid] ?? 0) < day) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * Read-only index over a packed snapshot. Each series is one sorted column,
 * so a range read is two binary searches. The panel reads through this on
 * every brush move, where a scan of every row would stutter.
 */
export class SeriesIndex {
  readonly vintage: string;
  readonly generatedAt: string;
  private readonly meta = new Map<string, SeriesMeta>();
  private readonly columns = new Map<string, SeriesColumn>();

  constructor(packed: PackedSnapshot) {
    if (packed.format !== "packed-1" || !Array.isArray(packed.series) || !Array.isArray(packed.data)) {
      throw new EconomyInputError("not a packed-1 snapshot");
    }
    this.vintage = packed.vintage;
    this.generatedAt = packed.generatedAt;
    for (const item of packed.series) this.meta.set(item.id, item);
    for (const entry of packed.data) {
      const length = Math.min(entry.t.length, entry.v.length);
      const days = new Int32Array(length);
      const values = new Float64Array(length);
      let day = 0;
      for (let index = 0; index < length; index += 1) {
        day = index === 0 ? (entry.t[index] ?? 0) : day + (entry.t[index] ?? 0);
        days[index] = day;
        values[index] = entry.v[index] ?? Number.NaN;
      }
      this.columns.set(entry.id, { id: entry.id, days, values });
    }
    // The yields of the 2030 dollar bonds are calculated here, from the dollar closes the snapshot carries.
    for (const derived of bondYieldColumns((id) => this.columns.get(id), isoDay)) {
      if (this.meta.has(derived.meta.id) || this.columns.has(derived.meta.id)) continue;
      this.meta.set(derived.meta.id, derived.meta);
      this.columns.set(derived.meta.id, { id: derived.meta.id, days: derived.days, values: derived.values });
    }
  }

  list(group?: SeriesMeta["group"]): SeriesMeta[] {
    const all = [...this.meta.values()];
    return (group ? all.filter((item) => item.group === group) : all).sort((a, b) => a.id.localeCompare(b.id));
  }

  get(id: string): SeriesMeta | undefined {
    return this.meta.get(id);
  }

  has(id: string): boolean {
    return (this.columns.get(id)?.days.length ?? 0) > 0;
  }

  column(id: string): SeriesColumn | undefined {
    return this.columns.get(id);
  }

  /** Observations with fromDay <= day <= toDay, as views over the column. */
  slice(id: string, fromDay: number, toDay: number): { days: Int32Array; values: Float64Array } {
    const column = this.columns.get(id);
    if (!column) return { days: new Int32Array(0), values: new Float64Array(0) };
    const start = lowerBound(column.days, fromDay);
    const end = lowerBound(column.days, toDay + 1);
    return { days: column.days.subarray(start, end), values: column.values.subarray(start, end) };
  }

  /** The last observation on or before `day`. It never interpolates. */
  at(id: string, day: number): { day: number; value: number } | null {
    const column = this.columns.get(id);
    if (!column) return null;
    const index = lowerBound(column.days, day + 1) - 1;
    if (index < 0) return null;
    return { day: column.days[index] ?? 0, value: column.values[index] ?? Number.NaN };
  }

  bounds(id: string): { from: number; to: number } | null {
    const column = this.columns.get(id);
    if (!column || column.days.length === 0) return null;
    return { from: column.days[0] ?? 0, to: column.days[column.days.length - 1] ?? 0 };
  }

  /** Earliest and latest day over the given series, or over all of them. */
  extent(ids?: string[]): { from: number; to: number } | null {
    let from = Number.POSITIVE_INFINITY;
    let to = Number.NEGATIVE_INFINITY;
    for (const id of ids ?? this.columns.keys()) {
      const bounds = this.bounds(id);
      if (!bounds) continue;
      if (bounds.from < from) from = bounds.from;
      if (bounds.to > to) to = bounds.to;
    }
    return Number.isFinite(from) ? { from, to } : null;
  }
}

/** The query interface the derivations expect, served from a `SeriesIndex`. It refuses writes. */
export class IndexedStore implements EconomyStore {
  constructor(readonly index: SeriesIndex) {}

  async upsertSeries(_series: SeriesMeta[]): Promise<void> {
    throw new EconomyInputError("the packed snapshot is read-only");
  }

  async upsertObservations(_rows: Observation[]): Promise<UpsertCounts> {
    throw new EconomyInputError("the packed snapshot is read-only");
  }

  async listSeries(group?: SeriesMeta["group"]): Promise<SeriesMeta[]> {
    return this.index.list(group);
  }

  async getSeries(id: string): Promise<SeriesMeta | undefined> {
    return this.index.get(id);
  }

  async observations(query: ObservationQuery): Promise<ObservationPage> {
    const vintage = query.vintage ?? "latest";
    if (vintage !== "latest" && vintage !== this.index.vintage) return { observations: [], truncated: false };
    const limit = query.limit ?? MAX_OBSERVATIONS;
    const fromDay = query.from ? dayNumber(query.from) : Number.NEGATIVE_INFINITY;
    const toDay = query.to ? dayNumber(query.to) : Number.POSITIVE_INFINITY;
    const rows: Observation[] = [];
    let truncated = false;
    for (const seriesId of [...new Set(query.seriesIds)].sort((a, b) => a.localeCompare(b))) {
      const { days, values } = this.index.slice(
        seriesId,
        Number.isFinite(fromDay) ? fromDay : -1_000_000,
        Number.isFinite(toDay) ? toDay : 1_000_000,
      );
      for (let index = 0; index < days.length; index += 1) {
        if (rows.length >= limit) {
          truncated = true;
          break;
        }
        rows.push({
          seriesId,
          period: isoDay(days[index] ?? 0),
          vintage: this.index.vintage,
          value: values[index] ?? Number.NaN,
        });
      }
      if (truncated) break;
    }
    return { observations: rows, truncated };
  }

  async countSeries(): Promise<number> {
    return this.index.list().length;
  }
}
