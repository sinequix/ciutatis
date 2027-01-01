// The two workers wired to each other, as in production: the worker of the accounts asks this one to close what a
// person has here, and this one asks that one who is signed in. Every other test of the deletion has one of the two
// as a fake, so a header, a path or a cookie that the two read differently would pass them all.
// Run: cd workers/economy && pnpm exec tsx --test src/leave-loop.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";

import { MemoryStore, PERSON_HEADER, SERIES, type PackedSnapshot } from "@ciutatis/economy";

import { createTestD1, createTestKV } from "../../api/src/test-support/sqlite-d1.js";
import { createEconomyApp, type EconomyEnv } from "./app.js";
import { PANEL_KEY } from "./decide.js";
import { forgetPublishedIds } from "./published.js";

const SITE = "https://ciutatis.com";
const PASSWORD = "correct horse";
const packed = JSON.parse(readFileSync(fileURLToPath(new URL("../../../packages/economy/snapshots/panel.json", import.meta.url).href), "utf8")) as PackedSnapshot;

/** A bucket in memory, with what the two workers use of one. */
function files() {
  const kept = new Map<string, string>();
  return {
    kept,
    async put(key: string, value: string) {
      kept.set(key, value);
    },
    async list({ prefix = "" }: { prefix?: string } = {}) {
      return { objects: [...kept.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key, uploaded: new Date() })), truncated: false };
    },
    async get(key: string) {
      const value = kept.get(key);
      return value === undefined ? null : { body: new Response(value).body, text: async () => value };
    },
    async delete(keys: string | string[]) {
      for (const key of [keys].flat()) kept.delete(key);
    },
  };
}

let db: D1Database;
let shares: ReturnType<typeof files>;
let accountsEnv: AccountsEnv;
let economyEnv: EconomyEnv;
// The whole worker of the accounts, loaded by a path the type checker does not follow: its sources are checked with
// their own settings in workers/api, and this package's do not fit them. Here it is a thing that answers requests.
type AccountsEnv = Record<string, unknown>;
const ACCOUNTS_APP = "../../api/src/app.js";
const { createApp } = (await import(ACCOUNTS_APP)) as { createApp: () => { fetch(request: Request, env: AccountsEnv): Response | Promise<Response> } };
const accounts = createApp();
/** What the worker of the accounts was answered by this one. */
let answered: number[];

beforeEach(() => {
  forgetPublishedIds();
  mock.restoreAll();
  mock.method(console, "error", () => {});
  db = createTestD1();
  shares = files();
  answered = [];
  accountsEnv = {
    DB: db,
    CIUTATIS_SESSIONS: createTestKV(),
    ASSETS: files(),
    BETTER_AUTH_SECRET: "test-secret",
    DEPLOYMENT_MODE: "authenticated",
    PUBLIC_SITE_URL: SITE,
    SUPERPARSER_URL: "",
    // The service binding `ECONOMY` of workers/api/wrangler.toml.
    ECONOMY: {
      fetch: async (request: Request) => {
        const response = await createEconomyApp(new MemoryStore(), economyEnv).fetch(request);
        answered.push(response.status);
        return response;
      },
    },
  };
  economyEnv = {
    DB: db,
    RAW: {
      head: async (key: string) => (key === PANEL_KEY ? { etag: "one" } : null),
      get: async () => ({ json: async () => packed }),
    },
    SHARES: shares,
    // The service binding `ACCOUNTS` of workers/economy/wrangler.toml.
    ACCOUNTS: { fetch: async (request: Request) => accounts.fetch(request, accountsEnv) },
    ECONOMY_INGEST_ENABLED: "false",
  } as unknown as EconomyEnv;
});

async function toAccounts(method: string, path: string, { cookie, body }: { cookie?: string; body?: unknown } = {}) {
  const response = await accounts.fetch(
    new Request(`${SITE}/api/public${path}`, {
      method,
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.7", ...(cookie ? { cookie } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    accountsEnv,
  );
  return { status: response.status, json: (await response.json().catch(() => null)) as any, cookie: response.headers.get("set-cookie")?.split(";")[0] };
}

async function toEconomy(method: string, path: string, who: { cookie: string; id: string } | null, body?: unknown) {
  const write = method !== "GET";
  const response = await createEconomyApp(new MemoryStore(), economyEnv).fetch(
    new Request(`${SITE}/api/economy${path}`, {
      method,
      headers: { ...(write ? { origin: SITE, "content-type": "application/json" } : {}), ...(who ? { cookie: who.cookie, [PERSON_HEADER]: who.id } : {}) },
      ...(write ? { body: JSON.stringify(body ?? {}) } : {}),
    }),
  );
  const text = await response.text();
  return { status: response.status, text, json: JSON.parse(text) as any };
}

/** A person with an account and a verified address, and a link of theirs that anybody can open. */
async function personWithLink(name: string) {
  const account = await toAccounts("POST", "/auth/sign-up", { body: { name, email: `${name.toLowerCase()}@example.com`, password: PASSWORD } });
  assert.equal(account.status, 200, JSON.stringify(account.json));
  const who = { cookie: account.cookie!, id: account.json.user.id as string };
  await db.prepare(`UPDATE "user" SET email_verified = 1 WHERE id = ?1`).bind(who.id).run();
  assert.equal((await toEconomy("PUT", "/me/profile", who, { displayName: `${name} Pérez` })).status, 200);
  const state = { version: 1, range: { from: "2024-01-01", to: "2026-06-30" }, compare: null, widgets: [{ id: "w1", kind: "chart", span: 2, series: [{ id: SERIES.reserves }], transform: "level", mark: "line" }] };
  const saved = (await toEconomy("POST", "/me/panels", who, { title: "Reservas", state })).json.panel as { id: string; updatedAt: string };
  const link = await toEconomy("POST", `/me/panels/${saved.id}/shares`, who, { title: "Reservas en 2026", updatedAt: saved.updatedAt });
  assert.equal(link.status, 201, link.text);
  return { ...who, share: link.json.share.id as string };
}

const rowsOf = async (table: string, userId: string) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?1`).bind(userId).first<{ n: number }>())!.n;

describe("an account deleted with the two workers wired to each other", () => {
  it("takes the person's links, numbers, panels and sessions with it, and leaves the next person's", async () => {
    const ana = await personWithLink("Ana");
    const beto = await personWithLink("Beto");
    assert.equal(shares.kept.size, 2);

    const deleted = await toAccounts("POST", "/auth/delete-account", { cookie: ana.cookie, body: { password: PASSWORD } });
    assert.deepEqual([deleted.status, deleted.json], [200, { deleted: true }]);
    // This worker was asked once, knew who it was from the other one's own session route, and said yes.
    assert.deepEqual(answered, [200]);

    assert.equal((await db.prepare(`SELECT COUNT(*) AS n FROM "user" WHERE id = ?1`).bind(ana.id).first<{ n: number }>())!.n, 0);
    for (const table of ["economy_shares", "economy_panels", "economy_profiles", "session"]) assert.equal(await rowsOf(table, ana.id), 0, table);
    assert.deepEqual([...shares.kept.keys()].filter((key) => key.includes(ana.id)), []);
    assert.notEqual((await toEconomy("GET", `/shares/${ana.share}`, null)).status, 200);
    assert.equal((await toAccounts("GET", "/auth/session", { cookie: ana.cookie })).json.user, null);

    assert.equal(shares.kept.size, 1);
    assert.equal((await toEconomy("GET", `/shares/${beto.share}/data`, null)).status, 200);
    assert.equal((await toAccounts("GET", "/auth/session", { cookie: beto.cookie })).json.user.id, beto.id);
  });

  it("deletes nothing with a wrong password, and does not ask this worker", async () => {
    const ana = await personWithLink("Ana");
    const refused = await toAccounts("POST", "/auth/delete-account", { cookie: ana.cookie, body: { password: "not this one" } });
    assert.deepEqual([refused.status, refused.json.code], [400, "invalid_credentials"]);
    assert.deepEqual(answered, []);
    assert.equal(shares.kept.size, 1);
    assert.equal((await toEconomy("GET", `/shares/${ana.share}`, null)).status, 200);
  });

  it("keeps the account of somebody who is charged in a mode this worker cannot cancel", async () => {
    const ana = await personWithLink("Ana");
    await db
      .prepare(
        `INSERT INTO account_subscriptions (id, user_id, provider, checkout_ref, status, paid_until, amount_cents, currency, test, created_at, updated_at)
         VALUES ('sub-1', ?1, 'rebill', 'link-1', 'active', '2027-01-31T00:00:00.000Z', 1650000, 'ARS', 1, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z')`,
      )
      .bind(ana.id)
      .run();
    const refused = await toAccounts("POST", "/auth/delete-account", { cookie: ana.cookie, body: { password: PASSWORD } });
    assert.deepEqual([refused.status, refused.json.code], [409, "subscription_open"]);
    assert.deepEqual(answered, [409]);
    assert.equal((await toAccounts("GET", "/auth/session", { cookie: ana.cookie })).json.user.id, ana.id);
    // The trigger of the database says the same to a delete that does not ask first.
    await assert.rejects(db.prepare(`DELETE FROM "user" WHERE id = ?1`).bind(ana.id).run(), /cancel it at the provider first/);
  });
});
