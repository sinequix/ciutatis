import {
  EconomyInputError,
  classifyObservation,
  isSeriesId,
  type EconomyStore,
  type Observation,
  type ObservationPage,
  type ObservationQuery,
  type SeriesMeta,
  type UpsertCounts,
} from "@ciutatis/economy";

const WRITE_CHUNK = 40;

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
    }
    const statements = series.map((item) =>
      this.db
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
        ),
    );
    for (let offset = 0; offset < statements.length; offset += WRITE_CHUNK) {
      const chunk = statements.slice(offset, offset + WRITE_CHUNK);
      if (chunk.length > 0) await this.db.batch(chunk);
    }
  }

  async upsertObservations(rows: Observation[]): Promise<UpsertCounts> {
    const counts: UpsertCounts = { inserted: 0, updated: 0, unchanged: 0 };
    for (const row of rows) {
      if (!isSeriesId(row.seriesId)) throw new EconomyInputError(`invalid series id: ${row.seriesId}`);
      if (!Number.isFinite(row.value)) throw new EconomyInputError("observation value must be finite");
    }
    for (let offset = 0; offset < rows.length; offset += WRITE_CHUNK) {
      const chunk = rows.slice(offset, offset + WRITE_CHUNK);
      const latest = await this.latestByPeriod(chunk);
      const writes: D1PreparedStatement[] = [];
      for (const row of chunk) {
        const key = `${row.seriesId}|${row.period}`;
        const current = latest.get(key);
        const action = classifyObservation(current, row);
        if (action === "unchanged") {
          counts.unchanged += 1;
          continue;
        }
        if (action === "update") {
          writes.push(
            this.db
              .prepare(
                "UPDATE economy_observations SET value = ?1 WHERE series_id = ?2 AND period = ?3 AND vintage = ?4",
              )
              .bind(row.value, row.seriesId, row.period, row.vintage),
          );
          latest.set(key, row);
        } else {
          writes.push(
            this.db
              .prepare("INSERT INTO economy_observations (series_id, period, vintage, value) VALUES (?1, ?2, ?3, ?4)")
              .bind(row.seriesId, row.period, row.vintage, row.value),
          );
          if (!current || row.vintage > current.vintage) latest.set(key, row);
        }
        if (action === "update") counts.updated += 1;
        else counts.inserted += 1;
      }
      if (writes.length > 0) await this.db.batch(writes);
    }
    return counts;
  }

  private async latestByPeriod(rows: Observation[]): Promise<Map<string, Observation>> {
    const pairs = new Map<string, Observation>();
    for (const row of rows) pairs.set(`${row.seriesId}|${row.period}`, row);
    const unique = [...pairs.values()];
    const args: string[] = [];
    const tuples = unique.map((row) => {
      args.push(row.seriesId, row.period);
      return `(?${args.length - 1}, ?${args.length})`;
    });
    const sql = `SELECT o.series_id AS series_id, o.period AS period, o.vintage AS vintage, o.value AS value
      FROM economy_observations o
      INNER JOIN (
        SELECT series_id, period, MAX(vintage) AS vintage
        FROM economy_observations
        WHERE (series_id, period) IN (${tuples.join(", ")})
        GROUP BY series_id, period
      ) latest
        ON o.series_id = latest.series_id
       AND o.period = latest.period
       AND o.vintage = latest.vintage`;
    const result = await this.db
      .prepare(sql)
      .bind(...args)
      .all<{ series_id: string; period: string; vintage: string; value: number }>();
    const latest = new Map<string, Observation>();
    for (const row of result.results ?? []) {
      latest.set(`${row.series_id}|${row.period}`, {
        seriesId: row.series_id,
        period: row.period,
        vintage: row.vintage,
        value: row.value,
      });
    }
    return latest;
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
