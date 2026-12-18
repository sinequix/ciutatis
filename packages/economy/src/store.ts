import { MAX_OBSERVATIONS, type EconomyStore, type Observation, type ObservationPage, type ObservationQuery, type SeriesMeta, type UpsertCounts } from "./types.js";
import { EconomyInputError, isSeriesId } from "./validate.js";

function keyOf(row: Pick<Observation, "seriesId" | "period" | "vintage">): string {
  return `${row.seriesId}|${row.period}|${row.vintage}`;
}

function periodKey(row: Pick<Observation, "seriesId" | "period">): string {
  return `${row.seriesId}|${row.period}`;
}

/**
 * A new vintage is stored only when its value differs from the latest vintage
 * of that period. A daily run that repeats the same number does not write.
 */
export function classifyObservation(
  latest: Observation | undefined,
  incoming: Observation,
): "insert" | "update" | "unchanged" {
  if (!latest) return "insert";
  if (latest.vintage === incoming.vintage) {
    return latest.value === incoming.value ? "unchanged" : "update";
  }
  if (incoming.value === latest.value) return "unchanged";
  return "insert";
}

export class MemoryStore implements EconomyStore {
  private readonly series = new Map<string, SeriesMeta>();
  private readonly rows = new Map<string, Observation>();
  private readonly latestByPeriod = new Map<string, Observation>();

  async upsertSeries(series: SeriesMeta[]): Promise<void> {
    for (const item of series) {
      if (!isSeriesId(item.id)) throw new EconomyInputError(`invalid series id: ${item.id}`);
      this.series.set(item.id, item);
    }
  }

  async upsertObservations(rows: Observation[]): Promise<UpsertCounts> {
    const counts: UpsertCounts = { inserted: 0, updated: 0, unchanged: 0 };
    for (const row of rows) {
      if (!isSeriesId(row.seriesId)) throw new EconomyInputError(`invalid series id: ${row.seriesId}`);
      if (!Number.isFinite(row.value)) throw new EconomyInputError("observation value must be finite");
      const key = periodKey(row);
      const latest = this.latestByPeriod.get(key);
      const action = classifyObservation(latest, row);
      if (action === "unchanged") {
        counts.unchanged += 1;
        continue;
      }
      this.rows.set(keyOf(row), row);
      if (action === "update" || !latest || row.vintage >= latest.vintage) {
        this.latestByPeriod.set(key, row);
      }
      if (action === "update") counts.updated += 1;
      else counts.inserted += 1;
    }
    return counts;
  }

  async listSeries(group?: SeriesMeta["group"]): Promise<SeriesMeta[]> {
    const all = [...this.series.values()];
    const filtered = group ? all.filter((item) => item.group === group) : all;
    return filtered.sort((a, b) => a.id.localeCompare(b.id));
  }

  async getSeries(id: string): Promise<SeriesMeta | undefined> {
    return this.series.get(id);
  }

  async observations(query: ObservationQuery): Promise<ObservationPage> {
    const ids = new Set(query.seriesIds);
    const vintage = query.vintage ?? "latest";
    const limit = query.limit ?? MAX_OBSERVATIONS;
    const matched = [...this.rows.values()].filter((row) => {
      if (!ids.has(row.seriesId)) return false;
      if (query.from && row.period < query.from) return false;
      if (query.to && row.period > query.to) return false;
      if (vintage !== "latest" && row.vintage !== vintage) return false;
      return true;
    });
    const selected = vintage === "latest" ? latestVintage(matched) : matched;
    selected.sort((a, b) => a.seriesId.localeCompare(b.seriesId) || a.period.localeCompare(b.period));
    return {
      observations: selected.slice(0, limit),
      truncated: selected.length > limit,
    };
  }

  async countSeries(): Promise<number> {
    return this.series.size;
  }
}

export function latestVintage(rows: Observation[]): Observation[] {
  const best = new Map<string, Observation>();
  for (const row of rows) {
    const key = periodKey(row);
    const previous = best.get(key);
    if (!previous || row.vintage > previous.vintage) best.set(key, row);
  }
  return [...best.values()];
}

export async function loadSnapshot(snapshot: {
  series: SeriesMeta[];
  observations: Observation[];
}): Promise<MemoryStore> {
  const store = new MemoryStore();
  await store.upsertSeries(snapshot.series);
  await store.upsertObservations(snapshot.observations);
  return store;
}
