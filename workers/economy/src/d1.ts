import {
  EconomyInputError,
  isSeriesId,
  type EconomyStore,
  type Observation,
  type ObservationPage,
  type ObservationQuery,
  type SeriesMeta,
  type UpsertCounts,
} from "@ciutatis/economy";

function requireIds(ids: string[]): void {
  if (ids.length === 0 || ids.length > 12) throw new EconomyInputError("at most 12 series ids");
  for (const id of ids) {
    if (!isSeriesId(id)) throw new EconomyInputError(`invalid series id: ${id}`);
  }
}

function rowToSeries(row: Record<string, string>): SeriesMeta {
  return {
    id: row.id ?? "",
    sourceId: row.source_id ?? "",
    sourceKey: row.source_key ?? "",
    title: row.title ?? "",
    unit: row.unit ?? "",
    frequency: row.frequency as SeriesMeta["frequency"],
    formula: row.formula ?? "",
    methodology: row.methodology ?? "",
    group: row.definition_group as SeriesMeta["group"],
    role: row.role as SeriesMeta["role"],
    license: row.license ?? "",
    publisher: row.publisher ?? "",
    termsUrl: row.terms_url ?? "",
    datasetUrl: row.dataset_url ?? "",
  };
}

export class D1EconomyStore implements EconomyStore {
  constructor(private readonly db: D1Database) {}

  async upsertSeries(series: SeriesMeta[]): Promise<void> {
    for (const item of series) {
      if (!isSeriesId(item.id)) throw new EconomyInputError(`invalid series id: ${item.id}`);
      await this.db
        .prepare(
          `INSERT INTO economy_series (
             id, source_id, source_key, title, unit, frequency, formula, methodology,
             definition_group, role, license, publisher, terms_url, dataset_url
           ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
           ON CONFLICT(id) DO UPDATE SET
             source_id = excluded.source_id,
             source_key = excluded.source_key,
             title = excluded.title,
             unit = excluded.unit,
             frequency = excluded.frequency,
             formula = excluded.formula,
             methodology = excluded.methodology,
             definition_group = excluded.definition_group,
             role = excluded.role,
             license = excluded.license,
             publisher = excluded.publisher,
             terms_url = excluded.terms_url,
             dataset_url = excluded.dataset_url`,
        )
        .bind(
          item.id,
          item.sourceId,
          item.sourceKey,
          item.title,
          item.unit,
          item.frequency,
          item.formula,
          item.methodology,
          item.group,
          item.role,
          item.license,
          item.publisher,
          item.termsUrl,
          item.datasetUrl,
        )
        .run();
    }
  }

  async upsertObservations(rows: Observation[]): Promise<UpsertCounts> {
    const counts: UpsertCounts = { inserted: 0, updated: 0, unchanged: 0 };
    for (const row of rows) {
      if (!isSeriesId(row.seriesId) || !Number.isFinite(row.value)) continue;
      const existing = await this.db
        .prepare("SELECT value FROM economy_observations WHERE series_id = ?1 AND period = ?2 AND vintage = ?3")
        .bind(row.seriesId, row.period, row.vintage)
        .first<{ value: number }>();
      if (!existing) {
        await this.db
          .prepare("INSERT INTO economy_observations (series_id, period, vintage, value) VALUES (?1, ?2, ?3, ?4)")
          .bind(row.seriesId, row.period, row.vintage, row.value)
          .run();
        counts.inserted += 1;
      } else if (existing.value === row.value) {
        counts.unchanged += 1;
      } else {
        await this.db
          .prepare(
            "UPDATE economy_observations SET value = ?1 WHERE series_id = ?2 AND period = ?3 AND vintage = ?4",
          )
          .bind(row.value, row.seriesId, row.period, row.vintage)
          .run();
        counts.updated += 1;
      }
    }
    return counts;
  }

  async listSeries(group?: SeriesMeta["group"]): Promise<SeriesMeta[]> {
    const statement = group
      ? this.db.prepare("SELECT * FROM economy_series WHERE definition_group = ?1 ORDER BY id").bind(group)
      : this.db.prepare("SELECT * FROM economy_series ORDER BY id");
    const result = await statement.all<Record<string, string>>();
    return (result.results ?? []).map(rowToSeries);
  }

  async getSeries(id: string): Promise<SeriesMeta | undefined> {
    if (!isSeriesId(id)) throw new EconomyInputError(`invalid series id: ${id}`);
    const row = await this.db.prepare("SELECT * FROM economy_series WHERE id = ?1").bind(id).first<Record<string, string>>();
    return row ? rowToSeries(row) : undefined;
  }

  async observations(query: ObservationQuery): Promise<ObservationPage> {
    requireIds(query.seriesIds);
    const limit = query.limit ?? 5000;
    const args: Array<string | number> = [];
    const placeholders = query.seriesIds
      .map((id) => {
        args.push(id);
        return `?${args.length}`;
      })
      .join(", ");
    let where = `series_id IN (${placeholders})`;
    if (query.from) {
      args.push(query.from);
      where += ` AND period >= ?${args.length}`;
    }
    if (query.to) {
      args.push(query.to);
      where += ` AND period <= ?${args.length}`;
    }
    const vintage = query.vintage ?? "latest";
    if (vintage !== "latest") {
      args.push(vintage);
    }
    args.push(limit + 1);
    const limitParam = `?${args.length}`;
    const sql =
      vintage === "latest"
        ? `SELECT o.series_id, o.period, o.vintage, o.value
           FROM economy_observations o
           INNER JOIN (
             SELECT series_id, period, MAX(vintage) AS vintage
             FROM economy_observations
             WHERE ${where}
             GROUP BY series_id, period
           ) latest
             ON o.series_id = latest.series_id
            AND o.period = latest.period
            AND o.vintage = latest.vintage
           ORDER BY o.series_id, o.period
           LIMIT ${limitParam}`
        : `SELECT series_id, period, vintage, value
           FROM economy_observations
           WHERE ${where} AND vintage = ?${args.length - 1}
           ORDER BY series_id, period
           LIMIT ${limitParam}`;
    const result = await this.db
      .prepare(sql)
      .bind(...args)
      .all<{ series_id: string; period: string; vintage: string; value: number }>();
    const rows = result.results ?? [];
    return {
      observations: rows.slice(0, limit).map((row) => ({
        seriesId: row.series_id,
        period: row.period,
        vintage: row.vintage,
        value: row.value,
      })),
      truncated: rows.length > limit,
    };
  }

  async countSeries(): Promise<number> {
    try {
      const row = await this.db.prepare("SELECT COUNT(*) AS n FROM economy_series").first<{ n: number }>();
      return row?.n ?? 0;
    } catch {
      return 0;
    }
  }
}
