import { MAX_OBSERVATIONS, type EconomyStore, type Observation, type ObservationPage, type ObservationQuery, type SeriesMeta, type UpsertCounts } from "./types.js";

function keyOf(row: Pick<Observation, "seriesId" | "period" | "vintage">): string {
  return `${row.seriesId}|${row.period}|${row.vintage}`;
}

export class MemoryStore implements EconomyStore {
  private readonly series = new Map<string, SeriesMeta>();
  private readonly rows = new Map<string, Observation>();

  async upsertSeries(series: SeriesMeta[]): Promise<void> {
    for (const item of series) this.series.set(item.id, item);
  }

  async upsertObservations(rows: Observation[]): Promise<UpsertCounts> {
    const counts: UpsertCounts = { inserted: 0, updated: 0, unchanged: 0 };
    for (const row of rows) {
      if (!Number.isFinite(row.value)) continue;
      const key = keyOf(row);
      const previous = this.rows.get(key);
      if (!previous) {
        this.rows.set(key, row);
        counts.inserted += 1;
      } else if (previous.value === row.value) {
        counts.unchanged += 1;
      } else {
        this.rows.set(key, row);
        counts.updated += 1;
      }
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
    const key = `${row.seriesId}|${row.period}`;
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
