import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { SQLInputValue } from "node:sqlite";

/**
 * The part of D1 that Drizzle uses, over SQLite in memory with this project's real
 * migrations. Tests only: a fake `db` would not notice wrong SQL or a link used twice.
 */
const MIGRATIONS = new URL("../../../../packages/db-cloudflare/src/migrations/", import.meta.url);

// Vite does not know this builtin yet, so it is not imported by name. Needs Node 24 or later.
const { DatabaseSync } = process.getBuiltinModule("node:sqlite");

export function createTestD1(): D1Database {
  const sqlite = new DatabaseSync(":memory:");
  const journal = JSON.parse(readFileSync(fileURLToPath(new URL("meta/_journal.json", MIGRATIONS).href), "utf8")) as {
    entries: Array<{ tag: string }>;
  };
  for (const { tag } of journal.entries) {
    sqlite.exec(readFileSync(fileURLToPath(new URL(`${tag}.sql`, MIGRATIONS).href), "utf8"));
  }

  const toSql = (value: unknown) => (typeof value === "boolean" ? Number(value) : value) as SQLInputValue;

  function statement(query: string, params: unknown[] = []) {
    const run = (asArrays: boolean) => {
      const prepared = sqlite.prepare(query);
      prepared.setReturnArrays(asArrays);
      return prepared.all(...params.map(toSql)) as unknown[];
    };
    return {
      bind: (...values: unknown[]) => statement(query, values),
      all: async () => ({ results: run(false), success: true, meta: {} }),
      run: async () => ({ results: run(false), success: true, meta: {} }),
      raw: async () => run(true),
      first: async () => run(false)[0] ?? null,
      now: () => ({ results: run(false), success: true, meta: {} }),
    };
  }

  return {
    prepare: (query: string) => statement(query),
    async batch(statements: Array<ReturnType<typeof statement>>) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((item) => item.now());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as D1Database;
}

export function createTestKV(): KVNamespace & { entries: Map<string, { value: string; ttl?: number }> } {
  const entries = new Map<string, { value: string; ttl?: number }>();
  return {
    entries,
    get: async (key: string) => entries.get(key)?.value ?? null,
    put: async (key: string, value: string, options?: { expirationTtl?: number }) => {
      entries.set(key, { value, ttl: options?.expirationTtl });
    },
    delete: async (key: string) => {
      entries.delete(key);
    },
  } as unknown as KVNamespace & { entries: Map<string, { value: string; ttl?: number }> };
}
