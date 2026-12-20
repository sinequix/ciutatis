import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { MemoryStore, PUBLISHED_SERIES, type Observation, type SeriesMeta } from "@ciutatis/economy";

import { createEconomyApp, type EconomyEnv } from "./app.js";
import { D1EconomyStore } from "./d1.js";
import { guideResponse } from "./guide-http.js";

interface ObservationRow {
  series_id: string;
  period: string;
  vintage: string;
  value: number;
}

interface Bound {
  sql: string;
  args: unknown[];
}

class FakeD1 {
  batchCalls = 0;
  readonly series = new Map<string, SeriesMeta>();
  readonly observations: ObservationRow[] = [];

  prepare(sql: string) {
    return {
      bind: (...args: unknown[]): Bound & {
        run: () => Promise<{ success: true }>;
        first: () => Promise<null>;
        all: () => Promise<{ results: ObservationRow[] }>;
      } => ({
        sql,
        args,
        run: async () => {
          this.apply(sql, args);
          return { success: true };
        },
        first: async () => null,
        all: async () => ({ results: this.query(sql, args) }),
      }),
    };
  }

  async batch(statements: Bound[]): Promise<Array<{ success: true }>> {
    this.batchCalls += 1;
    for (const statement of statements) this.apply(statement.sql, statement.args);
    return statements.map(() => ({ success: true }));
  }

  private apply(sql: string, args: unknown[]): void {
    if (sql.startsWith("INSERT INTO economy_series")) {
      const id = String(args[0]);
      const current = this.series.get(id);
      this.series.set(id, {
        sourceId: String(args[1]),
        sourceKey: String(args[2]),
        title: String(args[3]),
        unit: String(args[4]),
        frequency: String(args[5]) as SeriesMeta["frequency"],
        formula: String(args[6]),
        methodology: String(args[7]),
        group: String(args[8]) as SeriesMeta["group"],
        role: String(args[9]) as SeriesMeta["role"],
        license: String(args[10]),
        publisher: String(args[11]),
        termsUrl: String(args[12]),
        datasetUrl: String(args[13]),
        ...(current ?? {}),
        id,
      });
      return;
    }
    if (sql.startsWith("INSERT INTO economy_observations")) {
      this.observations.push({
        series_id: String(args[0]),
        period: String(args[1]),
        vintage: String(args[2]),
        value: Number(args[3]),
      });
      return;
    }
    if (sql.startsWith("UPDATE economy_observations")) {
      const value = Number(args[0]);
      const seriesId = String(args[1]);
      const period = String(args[2]);
      const vintage = String(args[3]);
      const row = this.observations.find(
        (item) => item.series_id === seriesId && item.period === period && item.vintage === vintage,
      );
      if (row) row.value = value;
    }
  }

  private query(sql: string, args: unknown[]): ObservationRow[] {
    if (sql.includes("(series_id, period) IN")) {
      const rows: ObservationRow[] = [];
      for (let index = 0; index < args.length; index += 2) {
        const seriesId = String(args[index]);
        const period = String(args[index + 1]);
        const matches = this.observations.filter((row) => row.series_id === seriesId && row.period === period);
        const latest = matches.reduce<ObservationRow | undefined>(
          (best, row) => (!best || row.vintage > best.vintage ? row : best),
          undefined,
        );
        if (latest) rows.push(latest);
      }
      return rows;
    }
    if (!sql.includes("LIMIT")) return [];
    const inClause = /series_id IN \(([^)]+)\)/.exec(sql);
    const idCount = inClause ? inClause[1]?.split(",").length ?? 0 : 0;
    const ids = args.slice(0, idCount).map(String);
    let cursor = idCount;
    const from = sql.includes("period >=") ? String(args[cursor++]) : undefined;
    const to = sql.includes("period <=") ? String(args[cursor++]) : undefined;
    const vintage = sql.includes("AND vintage =") ? String(args[cursor++]) : "latest";
    const limit = Number(args.at(-1));
    let rows = this.observations.filter((row) => ids.includes(row.series_id));
    if (from) rows = rows.filter((row) => row.period >= from);
    if (to) rows = rows.filter((row) => row.period <= to);
    if (vintage === "latest") {
      const best = new Map<string, ObservationRow>();
      for (const row of rows) {
        const key = `${row.series_id}|${row.period}`;
        const previous = best.get(key);
        if (!previous || row.vintage > previous.vintage) best.set(key, row);
      }
      rows = [...best.values()];
    } else {
      rows = rows.filter((row) => row.vintage === vintage);
    }
    rows.sort((a, b) => a.series_id.localeCompare(b.series_id) || a.period.localeCompare(b.period));
    return rows.slice(0, limit);
  }
}

function publishedAndSnapshotIds(): string[] {
  const snapshot = JSON.parse(
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../packages/economy/snapshots/phase1.json"), "utf8"),
  ) as { series: Array<{ id: string }>; observations: Array<{ seriesId: string }> };
  return [
    ...new Set([
      ...PUBLISHED_SERIES.map((series) => series.id),
      ...snapshot.series.map((series) => series.id),
      ...snapshot.observations.map((row) => row.seriesId),
    ]),
  ];
}

function chunks(ids: string[], size: number): string[][] {
  const groups: string[][] = [];
  for (let index = 0; index < ids.length; index += size) groups.push(ids.slice(index, index + size));
  return groups;
}

describe("uppercase series ids", () => {
  it("serves every published and snapshot id through the HTTP API", async () => {
    const ids = publishedAndSnapshotIds();
    assert.ok(ids.includes("bcra.cambiarias.USD"));
    assert.ok(ids.includes("imf.NGDP_RPCH.ARG"));
    assert.ok(ids.includes("wb.NY.GDP.MKTP.KD.ZG.ARG"));
    const env = {
      DB: {} as D1Database,
      ECONOMY_INGEST_ENABLED: "false",
      get ECONOMY_GUIDE(): DurableObjectNamespace {
        throw new Error("durable object namespace was touched");
      },
    } as unknown as EconomyEnv;
    const app = createEconomyApp(new MemoryStore(), env);
    for (const group of chunks(ids, 12)) {
      const response = await app.request(
        `http://economy.internal/api/economy/observations?ids=${encodeURIComponent(group.join(","))}`,
        { headers: { "cf-connecting-ip": "203.0.113.10" } },
      );
      assert.equal(response.status, 200, await response.clone().text());
      const body = (await response.json()) as { observations: unknown[]; truncated: boolean };
      assert.equal(body.truncated, false);
      assert.deepEqual(body.observations, []);
    }
  });

  it("upserts those ids in D1 in batches and skips a same-value vintage", async () => {
    const ids = publishedAndSnapshotIds();
    const db = new FakeD1();
    const store = new D1EconomyStore(db as unknown as D1Database);
    await store.upsertSeries(PUBLISHED_SERIES);
    assert.ok(db.batchCalls >= 1);
    const before = db.batchCalls;
    const rows: Observation[] = ids.map((seriesId) => ({
      seriesId,
      period: "2024-01-01",
      vintage: "2026-12-18",
      value: 1,
    }));
    const inserted = await store.upsertObservations(rows);
    assert.equal(inserted.inserted, rows.length);
    assert.ok(db.batchCalls > before);
    const repeated = await store.upsertObservations(
      rows.map((row) => ({ ...row, vintage: "2026-12-19" })),
    );
    assert.equal(repeated.unchanged, rows.length);
    assert.equal(repeated.inserted, 0);
    const page = await store.observations({ seriesIds: ids.slice(0, 12) });
    assert.equal(page.observations.length, Math.min(12, ids.length));
    assert.equal(page.truncated, false);
    for (const row of page.observations) assert.equal(row.value, 1);
  });
});

describe("guide http", () => {
  it("returns 400 for invalid JSON and for EconomyInputError", async () => {
    const store = new MemoryStore();
    const invalid = await guideResponse(
      store,
      new Request("https://economy.internal/guide", { method: "POST", body: "{" }),
    );
    assert.equal(invalid.status, 400);
    const empty = await guideResponse(
      store,
      new Request("https://economy.internal/guide", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: "" }),
      }),
    );
    assert.equal(empty.status, 400);

    const env = {
      DB: {} as D1Database,
      ECONOMY_INGEST_ENABLED: "false",
      get ECONOMY_GUIDE(): DurableObjectNamespace {
        throw new Error("durable object namespace was touched");
      },
    } as unknown as EconomyEnv;
    const app = createEconomyApp(store, env);
    const throughApp = await app.request("http://economy.internal/api/economy/guide", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "203.0.113.11",
        "x-economy-session": "client-chosen-session",
      },
      body: "{",
    });
    assert.equal(throughApp.status, 400);
    const guided = await app.request("http://economy.internal/api/economy/guide", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": "203.0.113.11",
        "x-economy-session": "client-chosen-session",
      },
      body: JSON.stringify({ message: "reservas" }),
    });
    assert.equal(guided.status, 200);
  });

  it("rejects an inverted date range", async () => {
    const app = createEconomyApp(new MemoryStore(), {
      DB: {} as D1Database,
      ECONOMY_INGEST_ENABLED: "false",
    });
    const response = await app.request(
      "http://economy.internal/api/economy/observations?ids=bcra.cambiarias.USD&from=2024-06-05&to=2024-06-01",
    );
    assert.equal(response.status, 400);
  });
});
