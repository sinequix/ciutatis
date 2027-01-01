import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";

import {
  MAX_LIVE_SHARES,
  MAX_SHARES_PER_DAY,
  MAX_SHARE_NOTE,
  MAX_SHARE_TITLE,
  MemoryStore,
  PERSON_HEADER,
  RESTRICTED_SERIES,
  SERIES,
  isShareId,
  type PackedSnapshot,
} from "@ciutatis/economy";

// The real migrations on SQLite in memory: a fake database would not notice wrong SQL.
import { createTestD1 } from "../../api/src/test-support/sqlite-d1.js";
import { createEconomyApp, type EconomyEnv } from "./app.js";
import { PANEL_KEY } from "./decide.js";
import { forgetPublishedIds } from "./published.js";
import type { AccountsService } from "./session.js";
import { networkOf, newShareId, reporterKey } from "./shares.js";

const SITE = "https://ciutatis.com";
const API = "/api/economy";
const packed = JSON.parse(readFileSync(fileURLToPath(new URL("../../../packages/economy/snapshots/panel.json", import.meta.url).href), "utf8")) as PackedSnapshot;
const seriesOf = (sourceId: string) => packed.series.find((series) => series.sourceId === sourceId)!.id;
const RELAYED = seriesOf("data912");
const UNOFFICIAL = seriesOf("argentinadatos");
const secret = RESTRICTED_SERIES[0]!;
const DAY_MS = 86_400_000;

const chart = (id: string, ...series: string[]) => ({ id, kind: "chart", span: 2, series: series.map((item) => ({ id: item })), transform: "level", mark: "line" });
const panel = (...widgets: unknown[]) => ({ version: 1, range: { from: "2024-01-01", to: "2026-06-30" }, compare: null, widgets });

type Files = R2Bucket & { files: Map<string, string>; broken: boolean };
function files(): Files {
  const bucket = {
    files: new Map<string, string>(),
    uploaded: new Map<string, Date>(),
    broken: false,
    async put(key: string, value: string) {
      bucket.files.set(key, value);
      bucket.uploaded.set(key, new Date(Date.now()));
    },
    async list({ prefix = "" }: { prefix?: string } = {}) {
      return { objects: [...bucket.files.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key, uploaded: bucket.uploaded.get(key)! })), truncated: false };
    },
    async get(key: string) {
      const value = bucket.files.get(key);
      return value === undefined ? null : { body: new Response(value).body };
    },
    async delete(keys: string | string[]) {
      if (bucket.broken) throw new Error("down");
      for (const key of [keys].flat()) bucket.files.delete(key);
    },
  };
  return bucket as unknown as Files;
}

/** The public snapshot, and a private one beside it that nothing here may read. */
function snapshots(snapshot: unknown = packed): R2Bucket {
  return {
    head: async (key: string) => (key === PANEL_KEY ? { etag: "one" } : null),
    get: async (key: string) => {
      assert.equal(key, PANEL_KEY);
      return { json: async () => snapshot };
    },
  } as unknown as R2Bucket;
}

/** The cookie `session=<id>` is the person with that id. `carla` has no verified email, and the answer about `dario` is a text and not `true`. */
const accounts: AccountsService = {
  async fetch(request) {
    const id = /session=(\w+)/.exec(request.headers.get("cookie") ?? "")?.[1];
    const emailVerified = id === "dario" ? "true" : id !== "carla";
    return Response.json({ user: id ? { id, email: `${id}@example.com`, name: `Legal name of ${id}`, emailVerified } : null });
  },
};

let env: EconomyEnv;
let bucket: Files;
let now: number;
let address = 0;

beforeEach(async () => {
  forgetPublishedIds();
  mock.restoreAll();
  mock.method(console, "error", () => {});
  now = Date.parse("2026-12-22T12:00:00.000Z");
  mock.method(Date, "now", () => now);
  bucket = files();
  env = { DB: createTestD1(), RAW: snapshots(), SHARES: bucket, ACCOUNTS: accounts, ECONOMY_INGEST_ENABLED: "false" } as EconomyEnv;
  for (const id of ["ana", "beto", "carla", "dario"]) {
    await env.DB.prepare(`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES (?1, ?1, ?2, 0, '2026-12-01', '2026-12-01')`).bind(id, `${id}@example.com`).run();
  }
});

interface Call {
  who?: string | null;
  body?: unknown;
  headers?: Record<string, string>;
}

async function call(method: string, path: string, { who = "ana", body, headers = {} }: Call = {}) {
  const write = method !== "GET";
  const response = await createEconomyApp(new MemoryStore(), env).fetch(
    new Request(`${SITE}${API}${path}`, {
      method,
      headers: { ...(write ? { origin: SITE, "content-type": "application/json" } : {}), ...(who ? { cookie: `session=${who}`, [PERSON_HEADER]: who } : {}), ...headers },
      ...(write ? { body: JSON.stringify(body ?? {}) } : {}),
    }),
  );
  const text = await response.text();
  return { status: response.status, headers: response.headers, text, json: JSON.parse(text) as any };
}

const refusal = (answer: { status: number; json: { reason?: string } }) => [answer.status, answer.json.reason];
const profile = (who = "ana", extra: Record<string, unknown> = {}) => call("PUT", "/me/profile", { who, body: { displayName: "Ana Pérez", role: "Economista", organization: "Consultora Ejemplo", ...extra } });
const save = async (state: unknown = panel(chart("w1", SERIES.reserves)), who = "ana", extra: Record<string, unknown> = {}) =>
  (await call("POST", "/me/panels", { who, body: { title: "Reservas", note: "nota para mí", state, ...extra } })).json.panel as { id: string; updatedAt: string };
const publish = (saved: { id: string; updatedAt: string }, extra: Record<string, unknown> = {}, who = "ana") =>
  call("POST", `/me/panels/${saved.id}/shares`, { who, body: { title: "Reservas en 2026", updatedAt: saved.updatedAt, ...extra } });
const visit = (id: string, path = "") => call("GET", `/shares/${id}${path}`, { who: null });
/** A report from an address nobody used in another test: the limit per connection is of the whole process. */
const report = (id: string, from = `10.0.${Math.floor((address += 1) / 250)}.${address % 250}`, reason = "false") =>
  call("POST", `/shares/${id}/report`, { who: null, body: { reason }, headers: { "cf-connecting-ip": from } });
const count = async (table: string) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

/** A published panel of Ana's. */
async function published(extra: Record<string, unknown> = {}) {
  await profile();
  const saved = await save();
  const answer = await publish(saved, extra);
  assert.equal(answer.status, 201, answer.text);
  return { saved, share: answer.json.share as { id: string } };
}

describe("a link", () => {
  it("is a photo of the saved panel that anybody can read without an account", async () => {
    const { share } = await published({ title: "  Reservas   en 2026 ", note: "Caen desde julio.", locale: "en" });
    assert.ok(isShareId(share.id));
    const answer = await visit(share.id);
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.json.share, {
      id: share.id,
      title: "Reservas en 2026",
      note: "Caen desde julio.",
      author: { displayName: "Ana Pérez", handle: null, role: "Economista", organization: "Consultora Ejemplo" },
      state: panel(chart("w1", SERIES.reserves)),
      locale: "en",
      vintage: packed.vintage,
      sourceIds: ["bcra-monetarias"],
      hasUnofficial: false,
      publishedAt: "2026-12-22T12:00:00.000Z",
      expiresAt: null,
    });
    const data = await visit(share.id, "/data");
    assert.deepEqual(data.json.series.map((series: { id: string }) => series.id), [SERIES.reserves]);
    assert.deepEqual(data.json.data, packed.data.filter((series) => series.id === SERIES.reserves));
  });

  it("does not change when its panel changes, or is deleted, or new data comes", async () => {
    const { saved, share } = await published();
    const before = [(await visit(share.id)).text, (await visit(share.id, "/data")).text];
    await call("PUT", `/me/panels/${saved.id}`, { body: { updatedAt: saved.updatedAt, title: "Otro", state: panel(chart("w9", UNOFFICIAL)) } });
    await call("DELETE", `/me/panels/${saved.id}`);
    env.RAW = snapshots({ ...packed, vintage: "2030-01-01", series: [], data: [] });
    assert.deepEqual([(await visit(share.id)).text, (await visit(share.id, "/data")).text], before);
    // And also when the row of the panel goes for good.
    await env.DB.prepare("DELETE FROM economy_panels").run();
    assert.deepEqual([(await visit(share.id)).text, (await visit(share.id, "/data")).text], before);
  });

  it("keeps the last day of a panel that follows the data", async () => {
    await profile();
    const saved = await save(undefined, "ana", { followLatest: true });
    const { share } = (await publish(saved)).json;
    assert.equal((await visit(share.id)).json.share.state.range.to, packed.vintage);
  });

  it("never says an email, a user id, the private note or another panel, and is never cached", async () => {
    const { saved, share } = await published();
    await save(undefined, "ana", { title: "Mi panel secreto" });
    for (const answer of [await visit(share.id), await visit(share.id, "/data"), await report(share.id), await visit("AAAAAAAAAA")]) {
      assert.doesNotMatch(answer.text, /example\.com|"ana"|Legal name|userId|user_id|nota para mí|secreto|report_salt|data_key/);
      assert.ok(!answer.text.includes(saved.id));
      assert.equal(answer.headers.get("cache-control"), "no-store");
      assert.equal(answer.headers.get("x-content-type-options"), "nosniff");
    }
  });

  it("shows the name its author has now", async () => {
    const { share } = await published();
    await profile("ana", { displayName: "Ana P.", handle: "@AnaP", role: "", organization: "" });
    assert.deepEqual((await visit(share.id)).json.share.author, { displayName: "Ana P.", handle: "anap", role: "", organization: "" });
  });

  it("answers 404 when it does not exist, whatever is asked", async () => {
    for (const id of ["AAAAAAAAAA", "short", "with-a-dash", "..%2F..%2Fx"]) assert.deepEqual(refusal(await visit(id)), [404, "not-found"], id);
  });

  it("goes away with the account of its author", async () => {
    const { share } = await published();
    await report(share.id);
    await env.DB.prepare(`DELETE FROM "user" WHERE id = 'ana'`).run();
    assert.equal((await visit(share.id)).status, 404);
    for (const table of ["economy_profiles", "economy_shares", "economy_share_reports"]) assert.equal(await count(table), 0, table);
  });

  it("has an id nobody can guess", () => {
    const ids = Array.from({ length: 2000 }, newShareId);
    assert.ok(ids.every(isShareId));
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(ids.join("")).size, 62);
  });
});

describe("publishing", () => {
  const nothingWritten = async () => {
    assert.equal(await count("economy_shares"), 0);
    assert.equal(bucket.files.size, 0);
  };

  it("needs a session and a page of the site", async () => {
    await profile();
    const saved = await save();
    assert.deepEqual(refusal(await call("POST", `/me/panels/${saved.id}/shares`, { who: null })), [401, "signed-out"]);
    assert.deepEqual(refusal(await call("POST", `/me/panels/${saved.id}/shares`, { headers: { origin: "https://evil.example" } })), [403, "origin"]);
    await nothingWritten();
  });

  it("is refused from a page that was opened by somebody else, and so is everything about one's links", async () => {
    const { saved, share } = await published();
    await profile("beto", { displayName: "Beto" });
    const stale = { who: "beto", headers: { [PERSON_HEADER]: "ana" } };
    const rows = async () => JSON.stringify([(await env.DB.prepare("SELECT * FROM economy_shares").all()).results, (await env.DB.prepare("SELECT * FROM economy_profiles").all()).results]);
    const before = await rows();
    for (const [method, path, body] of [
      ["GET", "/me/profile", undefined],
      ["PUT", "/me/profile", { displayName: "Ana Pérez" }],
      ["GET", "/me/shares", undefined],
      ["PATCH", `/me/shares/${share.id}`, { retire: true }],
      ["POST", `/me/panels/${saved.id}/shares`, { title: "x", updatedAt: saved.updatedAt }],
    ] as const) {
      assert.deepEqual(refusal(await call(method, path, { ...stale, body })), [403, "other-person"], `${method} ${path}`);
    }
    assert.equal(await rows(), before);
    // Whoever only reads a link is not asked who they are.
    assert.equal((await visit(share.id)).status, 200);
  });

  it("needs a verified email, and takes nothing but true as one", async () => {
    for (const who of ["carla", "dario"]) {
      const saved = await save(undefined, who);
      assert.deepEqual(refusal(await profile(who)), [403, "email-unverified"], who);
      await env.DB.prepare("INSERT INTO economy_profiles (user_id, display_name, created_at, updated_at) VALUES (?1, 'x', '2026', '2026')").bind(who).run();
      assert.deepEqual(refusal(await publish(saved, {}, who)), [403, "email-unverified"], who);
      assert.equal((await call("GET", "/me/profile", { who })).json.emailVerified, false);
    }
    await nothingWritten();
  });

  it("is only of one's own panels", async () => {
    await profile();
    await profile("beto", { displayName: "Beto" });
    const saved = await save();
    assert.deepEqual(refusal(await publish(saved, {}, "beto")), [404, "not-found"]);
    await call("DELETE", `/me/panels/${saved.id}`);
    assert.deepEqual(refusal(await publish(saved)), [404, "not-found"]);
    await nothingWritten();
  });

  it("needs a public name first", async () => {
    assert.deepEqual(refusal(await publish(await save())), [400, "profile"]);
    await nothingWritten();
  });

  it("takes the panel from the account, never from what is sent", async () => {
    await profile();
    const saved = await save();
    const { share } = (await publish(saved, { state: panel(chart("w7", secret.id)), userId: "beto" })).json;
    assert.deepEqual((await visit(share.id)).json.share.state, panel(chart("w1", SERIES.reserves)));
    assert.equal((await call("GET", "/me/shares")).json.shares.length, 1);
  });

  it("is of the version the person was looking at", async () => {
    await profile();
    const saved = await save();
    const changed = (await call("PUT", `/me/panels/${saved.id}`, { body: { updatedAt: saved.updatedAt, title: "Otro" } })).json.panel;
    const answer = await publish(saved);
    assert.deepEqual(refusal(answer), [409, "conflict"]);
    assert.equal(answer.json.updatedAt, changed.updatedAt);
    assert.deepEqual(refusal(await publish(saved, { updatedAt: undefined })), [400, "invalid"]);
    await nothingWritten();
  });

  it("says that a stored panel cannot be read, and never answers 500", async () => {
    await profile();
    for (const json of ['{"version":99}', "{"]) {
      const saved = await save();
      await env.DB.prepare("UPDATE economy_panels SET state_json = ?2 WHERE id = ?1").bind(saved.id, json).run();
      assert.deepEqual(refusal(await publish(saved)), [422, "unreadable"]);
    }
    await nothingWritten();
  });

  it("says which widgets stay out, and waits for the person to accept each one", async () => {
    await profile();
    const saved = await save(panel(chart("w1", SERIES.reserves), chart("w2", SERIES.reserves, RELAYED), { id: "w3", kind: "auctions", span: 4, series: [], transform: "level", mark: "line" }));
    const leftOut = [
      { id: "w2", kind: "chart", reason: "terms", sourceIds: ["data912"] },
      { id: "w3", kind: "auctions", reason: "undated", sourceIds: [] },
    ];
    for (const accepts of [undefined, [], ["w2"], "w2,w3"]) {
      const answer = await publish(saved, { accepts });
      assert.deepEqual(refusal(answer), [409, "left-out"]);
      assert.deepEqual(answer.json.leftOut, leftOut);
    }
    await nothingWritten();
    const answer = await publish(saved, { accepts: ["w2", "w3"] });
    assert.equal(answer.status, 201);
    assert.deepEqual(answer.json.leftOut, leftOut);
    const { id } = answer.json.share;
    assert.deepEqual((await visit(id)).json.share.state.widgets.map((widget: { id: string }) => widget.id), ["w1"]);
    assert.ok(!(await visit(id)).text.includes(RELAYED) && !(await visit(id, "/data")).text.includes(RELAYED));
  });

  it("is refused when nothing is left", async () => {
    await profile();
    const saved = await save(panel(chart("w1", RELAYED)));
    assert.deepEqual(refusal(await publish(saved, { accepts: ["w1"] })), [400, "nothing-to-share"]);
    await nothingWritten();
  });

  it("never publishes a series of BYMA, also when the panel and the data already have it", async () => {
    await profile();
    const saved = await save();
    // Neither can happen through the routes: the row and the public file are written by hand here.
    await env.DB.prepare("UPDATE economy_panels SET state_json = ?1").bind(JSON.stringify(panel(chart("w1", SERIES.reserves), chart("w2", secret.id)))).run();
    const numbers = { ...packed.data[0]!, id: secret.id };
    for (const sourceId of [secret.sourceId, "bcra-monetarias"]) {
      env.RAW = snapshots({ ...packed, series: [...packed.series, { ...secret, sourceId }], data: [...packed.data, numbers] });
      for (const ECONOMY_PRIVATE_SERIES of ["false", "true"]) {
        env.ECONOMY_PRIVATE_SERIES = ECONOMY_PRIVATE_SERIES;
        const refused = await publish(saved);
        assert.deepEqual(refusal(refused), [409, "left-out"]);
        assert.equal(refused.json.leftOut[0].reason, "private");
        const { share } = (await publish(saved, { accepts: ["w2"] })).json;
        assert.ok(!(await visit(share.id)).text.includes(secret.id));
      }
    }
    assert.ok(bucket.files.size > 0 && [...bucket.files.values()].every((file) => !file.includes(secret.id)));
    await env.DB.prepare("UPDATE economy_panels SET state_json = ?1").bind(JSON.stringify(panel(chart("w2", secret.id)))).run();
    assert.deepEqual(refusal(await publish(saved, { accepts: ["w2"] })), [400, "nothing-to-share"]);
  });

  it("marks what is not official", async () => {
    await profile();
    const { share } = (await publish(await save(panel(chart("w1", UNOFFICIAL))))).json;
    assert.equal((await visit(share.id)).json.share.hasUnofficial, true);
  });

  it("refuses a text with an address, one that signs as somebody else, and one that does not fit", async () => {
    await profile();
    const saved = await save();
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ title: "" }, "title"],
      [{ title: 7 }, "title"],
      [{ title: "x".repeat(MAX_SHARE_TITLE + 1) }, "title"],
      [{ title: "Mirá en ejemplo.com" }, "address"],
      [{ title: "INDEC: inflación" }, "reserved-name"],
      [{ note: "x".repeat(MAX_SHARE_NOTE + 1) }, "note"],
      [{ note: "Más en https://ejemplo.com/x" }, "address"],
      [{ locale: "fr" }, "invalid"],
      [{ expiresInDays: 8 }, "expiry"],
    ];
    for (const [extra, reason] of cases) assert.deepEqual(refusal(await publish(saved, extra)), [400, reason], JSON.stringify(extra));
    const written = await save(panel({ ...chart("w1", SERIES.reserves), title: "Entrá a www.ejemplo.com" }));
    assert.deepEqual(refusal(await publish(written)), [400, "address"]);
    const note = await publish(saved, { note: "Publicado por INDEC" });
    assert.deepEqual([...refusal(note), note.json.field], [400, "reserved-name", "note"]);
    const base = chart("w1", SERIES.reserves);
    for (const widget of [
      { ...base, title: "El B\u200bCRA" },
      { ...base, series: [{ op: "ratio", a: SERIES.reserves, b: SERIES.base, label: "BCRAoficial" }] },
      { ...base, layers: [{ type: "note", at: "2025-01-01", text: "Por el Banco-Central." }] },
    ]) {
      const answer = await publish(await save(panel(widget)));
      assert.deepEqual([...refusal(answer), answer.json.field], [400, "reserved-name", "panel"], JSON.stringify(widget));
    }
    await nothingWritten();
    const clean = await save(panel({ ...base, title: "Dólar\n\u202eoficial\u3164", layers: [{ type: "note", at: "2025-01-01", text: "Sube\u200b según\tel INDEC" }] }));
    const { state } = (await visit((await publish(clean)).json.share.id)).json.share;
    assert.deepEqual([state.widgets[0].title, state.widgets[0].layers[0].text], ["Dólar oficial", "Sube según el INDEC"]);
    assert.equal((await publish(saved, { title: "Reservas del BCRA", note: "x".repeat(MAX_SHARE_NOTE) })).status, 201);
  });

  it("lets the texts of a panel name their source, which its title and its note cannot do as if it signed", async () => {
    await profile();
    const base = chart("w1", SERIES.reserves);
    const texts = ["INDEC: IPC mensual", "BCRA - reservas", "Dólares comprados por el BCRA"];
    const saved = await save(
      panel(
        { ...base, title: texts[0], series: [{ op: "ratio", a: SERIES.reserves, b: SERIES.base, label: texts[1] }] },
        { ...base, id: "w2", title: texts[2], layers: [{ type: "note", at: "2025-01-01", text: texts[0] }] },
      ),
    );
    for (const text of texts) {
      for (const field of ["title", "note"]) {
        const answer = await publish(saved, { [field]: text });
        assert.deepEqual([...refusal(answer), answer.json.field], [400, "reserved-name", field], text);
      }
    }
    const answer = await publish(saved);
    assert.equal(answer.status, 201, answer.text);
    const { state } = (await visit(answer.json.share.id)).json.share;
    assert.deepEqual(state.widgets.map((widget: { title: string }) => widget.title), [texts[0], texts[2]]);
  });

  it("says which texts of which widgets it does not publish, all at once", async () => {
    await profile();
    const base = chart("w1", SERIES.reserves);
    const note = (text: string) => ({ type: "note", at: "2025-01-01", text });
    const named = await publish(await save(panel({ ...base, title: "Reservas", layers: [note("BC\u200bRA"), note("BCRA"), note("Sube")] }, { ...base, id: "w2", title: "INDEC" })));
    assert.deepEqual(refusal(named), [400, "reserved-name"]);
    assert.deepEqual(named.json.texts, [{ id: "w1", text: "BCRA" }, { id: "w2", text: "INDEC" }]);
    const address = await publish(await save(panel({ ...base, title: "Reservas" }, { ...base, id: "w2", title: "Dólar", layers: [note("Más en www.ejemplo.com")] })));
    assert.deepEqual(refusal(address), [400, "address"]);
    assert.deepEqual(address.json.texts, [{ id: "w2", text: "Más en www.ejemplo.com" }]);
    await nothingWritten();
  });

  it("answers 503, and writes nothing, without its bucket or without the public data", async () => {
    await profile();
    const saved = await save();
    env.SHARES = undefined;
    assert.deepEqual(refusal(await publish(saved)), [503, "sharing-unavailable"]);
    env.SHARES = bucket;
    for (const RAW of [undefined, snapshots(null), snapshots({ format: "other" })]) {
      env.RAW = RAW;
      assert.deepEqual(refusal(await publish(saved)), [503, "unavailable"]);
    }
    await nothingWritten();
  });

  it("leaves no file behind when the link cannot be written", async () => {
    await profile();
    const saved = await save();
    const real = env.DB;
    env.DB = {
      ...real,
      prepare(sql: string) {
        if (sql.startsWith("INSERT INTO economy_shares")) throw new Error("down");
        return real.prepare(sql);
      },
    } as D1Database;
    assert.equal((await publish(saved)).status, 500);
    assert.equal(bucket.files.size, 0);
  });

  it("takes another id when somebody has the one it drew, and never touches their numbers", async () => {
    const { saved, share } = await published();
    const before = (await visit(share.id, "/data")).text;
    const letters = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    const real = crypto.getRandomValues.bind(crypto);
    let drawn = 0;
    mock.method(crypto, "getRandomValues", (bytes: Uint8Array) => {
      // Only the draws of an id are 20 bytes long.
      if (bytes.length !== 20 || (drawn += 1) > 1) return real(bytes);
      bytes.set([...share.id].map((letter) => letters.indexOf(letter)));
      return bytes;
    });
    const other = await publish(saved, { title: "Otro" });
    assert.ok(drawn > 0);
    assert.equal(other.status, 201, other.text);
    assert.notEqual(other.json.share.id, share.id);
    assert.equal((await visit(share.id, "/data")).text, before);
    assert.equal((await visit(other.json.share.id, "/data")).status, 200);
    assert.equal(bucket.files.size, 2);
  });

  it("keeps the numbers of a link that was written, also when its answer was lost", async () => {
    await profile();
    const saved = await save();
    const real = env.DB;
    env.DB = {
      ...real,
      prepare(sql: string) {
        const statement = real.prepare(sql);
        if (!sql.startsWith("INSERT INTO economy_shares")) return statement;
        return { bind: (...values: unknown[]) => ({ first: async () => (await statement.bind(...values).first(), Promise.reject(new Error("the connection was lost"))) }) };
      },
    } as D1Database;
    await publish(saved);
    env.DB = real;
    const { shares } = (await call("GET", "/me/shares")).json;
    assert.equal(shares.length, 1);
    assert.equal((await visit(shares[0].id, "/data")).status, 200);
  });
});

describe("the same publication sent twice", () => {
  const requestId = "5f0c1f0e-0000-4000-8000-00000000000a";

  it("is one link, also when the panel changed since and there is no place for another", async () => {
    await profile();
    const saved = await save();
    for (let at = 1; at < MAX_SHARES_PER_DAY; at += 1) await publish(saved);
    const first = await publish(saved, { requestId });
    assert.equal(first.status, 201);
    await call("PUT", `/me/panels/${saved.id}`, { body: { updatedAt: saved.updatedAt, title: "Otro" } });
    const again = await publish(saved, { requestId });
    assert.equal(again.status, 200, again.text);
    assert.deepEqual(again.json.share, first.json.share);
    assert.equal(await count("economy_shares"), MAX_SHARES_PER_DAY);
    assert.equal(bucket.files.size, MAX_SHARES_PER_DAY);
  });

  it("is one link when the second comes before the first ends", async () => {
    await profile();
    const saved = await save();
    const answers = await Promise.all([publish(saved, { requestId }), publish(saved, { requestId })]);
    assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 201]);
    assert.equal(answers[0]!.json.share.id, answers[1]!.json.share.id);
    assert.equal(await count("economy_shares"), 1);
    assert.equal(bucket.files.size, 1);
    assert.equal((await visit(answers[0]!.json.share.id, "/data")).status, 200);
  });

  it("is another one for another panel, which goes through every check", async () => {
    await profile();
    const one = await save();
    const other = await save();
    const { share } = (await publish(one, { requestId })).json;
    assert.deepEqual(refusal(await publish({ ...other, updatedAt: "2020-01-01T00:00:00.000Z" }, { requestId })), [409, "conflict"]);
    assert.deepEqual(refusal(await publish({ ...other, id: "00000000-0000-4000-8000-000000000000" }, { requestId })), [404, "not-found"]);
    const next = await publish(other, { requestId });
    assert.equal(next.status, 201, next.text);
    assert.deepEqual([next.json.share.panelId, share.panelId], [other.id, one.id]);
    // Each one still has its own when it is sent again.
    for (const [panelOf, id] of [[one, share.id], [other, next.json.share.id]] as const) {
      const again = await publish(panelOf, { requestId });
      assert.deepEqual([again.status, again.json.share.id], [200, id]);
    }
    assert.equal(await count("economy_shares"), 2);
    assert.equal(bucket.files.size, 2);
  });

  it("is another one for another person, for another request, and once the first was retired", async () => {
    await profile();
    await profile("beto", { displayName: "Beto" });
    const saved = await save();
    const { share } = (await publish(saved, { requestId })).json;
    assert.equal((await publish(await save(undefined, "beto"), { requestId }, "beto")).status, 201);
    assert.equal((await publish(saved, { requestId: `${requestId.slice(0, -1)}b` })).status, 201);
    await call("PATCH", `/me/shares/${share.id}`, { body: { retire: true } });
    const next = await publish(saved, { requestId });
    assert.equal(next.status, 201);
    assert.notEqual(next.json.share.id, share.id);
    for (const wrong of [7, "", "x".repeat(65), "a b c d e f"]) assert.deepEqual(refusal(await publish(saved, { requestId: wrong })), [400, "invalid"]);
  });
});

describe("how many links", () => {
  it(`are ${MAX_SHARES_PER_DAY} a day and ${MAX_LIVE_SHARES} at once, for each person`, async () => {
    await profile();
    await profile("beto", { displayName: "Beto" });
    const saved = await save();
    let last = "";
    for (let at = 0; at < MAX_LIVE_SHARES; at += 1) {
      if (at > 0 && at % MAX_SHARES_PER_DAY === 0) {
        const over = await publish(saved);
        assert.deepEqual(refusal(over), [403, "share-day-limit"]);
        assert.equal(over.json.limit, MAX_SHARES_PER_DAY);
        now += DAY_MS;
      }
      const answer = await publish(saved);
      assert.equal(answer.status, 201);
      last = answer.json.share.id;
    }
    now += DAY_MS;
    assert.deepEqual(refusal(await publish(saved)), [403, "share-limit"]);
    assert.equal(bucket.files.size, MAX_LIVE_SHARES);
    assert.equal((await publish(await save(undefined, "beto"), {}, "beto")).status, 201);
    // Retiring one leaves its place.
    await call("PATCH", `/me/shares/${last}`, { body: { retire: true } });
    assert.equal((await publish(saved)).status, 201);
  });

  it("does not leave a day's place when a link is retired", async () => {
    await profile();
    const saved = await save();
    for (let at = 0; at < MAX_SHARES_PER_DAY; at += 1) {
      const { share } = (await publish(saved)).json;
      await call("PATCH", `/me/shares/${share.id}`, { body: { retire: true } });
    }
    assert.deepEqual(refusal(await publish(saved)), [403, "share-day-limit"]);
  });
});

describe("the numbers nobody can read", () => {
  /** The terms of a source of theirs change: a table of the code, which a test cannot change, says so of `data912`. */
  const outOfTerms = () => env.DB.prepare(`UPDATE economy_shares SET source_ids_json = '["bcra-monetarias","data912"]'`).run();

  it("of a link that expired go when its author publishes another one", async () => {
    const { saved, share } = await published({ expiresInDays: 7 });
    now += 8 * DAY_MS;
    assert.equal((await publish(saved)).status, 201);
    assert.equal(bucket.files.size, 1);
    assert.deepEqual(refusal(await visit(share.id)), [410, "expired"]);
  });

  it("go when a source of theirs is taken out of the table, for whoever comes first", async () => {
    for (const come of [(id: string) => visit(id), () => call("GET", "/me/shares")]) {
      const { share } = await published();
      await outOfTerms();
      assert.equal(bucket.files.size, 1);
      await come(share.id);
      assert.equal(bucket.files.size, 0);
      assert.deepEqual(refusal(await visit(share.id)), [410, "retired"]);
      assert.equal((await call("GET", "/me/shares")).json.live, 0);
      assert.deepEqual(refusal(await call("PATCH", `/me/shares/${share.id}`, { body: { expiresInDays: 30 } })), [410, "gone"]);
    }
  });

  it("leave their place to another link when a source is taken out", async () => {
    const { saved } = await published();
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${MAX_LIVE_SHARES - 1})
       INSERT INTO economy_shares (id, user_id, title, state_json, vintage, source_ids_json, report_salt, created_at)
       SELECT printf('copy%06d', i), user_id, title, state_json, vintage, source_ids_json, report_salt, '2026-01-01T00:00:00.000Z' FROM economy_shares, n`,
    ).run();
    assert.deepEqual(refusal(await publish(saved)), [403, "share-limit"]);
    await outOfTerms();
    assert.equal((await publish(saved)).status, 201);
  });

  it("and that no link has go at their owner's next visit, and not while they can be of one that is being published", async () => {
    const { share } = await published();
    const [live] = [...bucket.files.keys()];
    const folder = live!.slice(0, live!.lastIndexOf("/") + 1);
    await bucket.put(`${folder}lost.json`, "{}");
    await bucket.put("shares/beto/lost.json", "{}");
    await call("GET", "/me/shares");
    assert.equal(bucket.files.size, 3);
    now += DAY_MS;
    await call("GET", "/me/shares");
    assert.deepEqual([...bucket.files.keys()], [live, "shares/beto/lost.json"]);
    assert.equal((await visit(share.id, "/data")).status, 200);
  });

  it("do not keep anybody from publishing or from their list when the bucket cannot say what it has", async () => {
    const { saved } = await published();
    bucket.list = () => Promise.reject(new Error("down"));
    assert.equal((await publish(saved)).status, 201);
    assert.equal((await call("GET", "/me/shares")).json.shares.length, 2);
  });
});

describe("the links that are over", () => {
  it("go with their reports after thirty days, and nothing else does", async () => {
    const { saved, share: retired } = await published();
    const expired = (await publish(saved, { expiresInDays: 7 })).json.share;
    const live = (await publish(saved)).json.share;
    await profile("beto", { displayName: "Beto" });
    const other = (await publish(await save(undefined, "beto"), {}, "beto")).json.share;
    await report(retired.id);
    for (const [id, who] of [[retired.id, "ana"], [other.id, "beto"]]) await call("PATCH", `/me/shares/${id}`, { who, body: { retire: true } });
    const ids = async () => (await env.DB.prepare("SELECT id FROM economy_shares ORDER BY rowid").all<{ id: string }>()).results.map((row) => row.id);
    now += 29 * DAY_MS;
    const second = (await publish(saved)).json.share;
    assert.deepEqual(await ids(), [retired.id, expired.id, live.id, other.id, second.id]);
    now += 2 * DAY_MS;
    const third = (await publish(saved)).json.share;
    assert.deepEqual(await ids(), [expired.id, live.id, other.id, second.id, third.id]);
    assert.equal(await count("economy_share_reports"), 0);
    assert.deepEqual(refusal(await visit(retired.id)), [404, "not-found"]);
    now += 7 * DAY_MS;
    assert.deepEqual((await call("GET", "/me/shares")).json.shares.map((item: any) => item.id).sort(), [live.id, second.id, third.id].sort());
    assert.equal((await visit(live.id, "/data")).status, 200);
  });

  it("stay while their numbers could not be deleted, which is how those are found", async () => {
    const { share } = await published();
    bucket.broken = true;
    await call("PATCH", `/me/shares/${share.id}`, { body: { retire: true } });
    now += 40 * DAY_MS;
    assert.equal((await call("GET", "/me/shares")).json.shares.length, 1);
    bucket.broken = false;
    assert.equal((await call("GET", "/me/shares")).json.shares.length, 0);
    assert.equal(bucket.files.size, 0);
  });

  it("still count toward the ones of a day", async () => {
    await profile();
    const saved = await save();
    now -= 40 * DAY_MS;
    for (let at = 0; at < MAX_SHARES_PER_DAY; at += 1) await call("PATCH", `/me/shares/${(await publish(saved)).json.share.id}`, { body: { retire: true } });
    assert.deepEqual(refusal(await publish(saved)), [403, "share-day-limit"]);
    now += 40 * DAY_MS;
    assert.equal((await publish(saved)).status, 201);
    assert.equal(await count("economy_shares"), 1);
  });
});

describe("a person who leaves", () => {
  const leave = (who = "ana") => call("POST", "/me/leave", { who });
  const kept = async (who = "ana") =>
    (await env.DB.prepare("SELECT data_key, revoked_at FROM economy_shares WHERE user_id = ?1 ORDER BY rowid").bind(who).all<{ data_key: string | null; revoked_at: string | null }>()).results;

  it("has every link closed and its numbers deleted, and nobody else's are touched", async () => {
    const { saved, share: live } = await published();
    const retired = (await publish(saved)).json.share;
    await call("PATCH", `/me/shares/${retired.id}`, { body: { retire: true } });
    await profile("beto", { displayName: "Beto" });
    const other = (await publish(await save(undefined, "beto"), {}, "beto")).json.share;
    // Numbers that no row names: a publication that was cut short. Only the folder says whose they are.
    await bucket.put("shares/ana/left-behind.json", "{}");
    assert.equal(bucket.files.size, 3);

    const left = await leave();
    assert.equal(left.status, 200, left.text);
    assert.deepEqual(left.json, { left: true, subscriptions: 0, shares: 1 });
    assert.deepEqual([...bucket.files.keys()], [(await kept("beto"))[0]!.data_key]);
    for (const row of await kept()) {
      assert.equal(row.data_key, null);
      assert.ok(row.revoked_at);
    }
    assert.notEqual((await visit(live.id)).status, 200);
    assert.notEqual((await visit(live.id, "/data")).status, 200);
    assert.equal((await visit(other.id, "/data")).status, 200);
    // The rows go with the account, and nothing of the person stays behind them.
    await env.DB.prepare(`DELETE FROM "user" WHERE id = 'ana'`).run();
    assert.equal((await kept()).length, 0);
    assert.equal(bucket.files.size, 1);
  });

  it("is told it could not while the numbers cannot be deleted, and the rows still say where they are", async () => {
    const { share } = await published();
    bucket.broken = true;
    assert.deepEqual(refusal(await leave()), [503, "sharing-unavailable"]);
    assert.ok((await kept())[0]!.data_key);
    // Without the bucket there is nothing to delete with either.
    bucket.broken = false;
    env.SHARES = undefined;
    assert.deepEqual(refusal(await leave()), [503, "sharing-unavailable"]);
    assert.ok((await kept())[0]!.data_key);
    env.SHARES = bucket;
    assert.equal((await leave()).status, 200);
    assert.equal(bucket.files.size, 0);
    assert.notEqual((await visit(share.id)).status, 200);
  });
});

describe("the links of a person", () => {
  it("are listed for them alone, with the ones that are live first", async () => {
    const { saved, share } = await published({ title: "Uno" });
    now += 1000;
    const second = (await publish(saved, { title: "Dos" })).json.share;
    await call("PATCH", `/me/shares/${second.id}`, { body: { retire: true } });
    const list = (await call("GET", "/me/shares")).json;
    assert.deepEqual(list.shares.map((item: any) => [item.title, item.status, item.panelId]), [["Uno", "live", saved.id], ["Dos", "retired", saved.id]]);
    assert.equal(list.live, 1);
    assert.equal(list.limit, MAX_LIVE_SHARES);
    assert.deepEqual((await call("GET", "/me/shares", { who: "beto" })).json.shares, []);
    assert.deepEqual(refusal(await call("PATCH", `/me/shares/${share.id}`, { who: "beto", body: { retire: true } })), [404, "not-found"]);
    assert.deepEqual(refusal(await call("PATCH", `/me/shares/${share.id}`, { who: "beto", body: { expiresInDays: 7 } })), [404, "not-found"]);
    assert.deepEqual(refusal(await call("GET", "/me/shares", { who: null })), [401, "signed-out"]);
    assert.equal((await visit(share.id)).status, 200);
  });

  it("answer 410 once retired, with their numbers gone, and do not come back", async () => {
    const { share } = await published();
    assert.equal(bucket.files.size, 1);
    const answer = await call("PATCH", `/me/shares/${share.id}`, { body: { retire: true } });
    assert.equal(answer.json.share.status, "retired");
    assert.equal(bucket.files.size, 0);
    for (const path of ["", "/data"]) {
      const gone = await visit(share.id, path);
      assert.deepEqual(gone.json, { error: "no longer published", reason: "retired" });
      assert.equal(gone.status, 410);
    }
    assert.deepEqual(refusal(await report(share.id)), [410, "retired"]);
    assert.deepEqual(refusal(await call("PATCH", `/me/shares/${share.id}`, { body: { expiresInDays: null } })), [410, "gone"]);
    assert.equal((await call("PATCH", `/me/shares/${share.id}`, { body: { retire: true } })).status, 200);
  });

  it("stop at once when retired, also when the file cannot be deleted, and the deletion is tried again", async () => {
    const { share } = await published();
    bucket.broken = true;
    assert.equal((await call("PATCH", `/me/shares/${share.id}`, { body: { retire: true } })).status, 200);
    assert.equal(bucket.files.size, 1);
    assert.equal((await visit(share.id, "/data")).status, 410);
    bucket.broken = false;
    await visit(share.id);
    assert.equal(bucket.files.size, 0);
  });

  it("last what their author says, counted from the day they say it", async () => {
    const { share } = await published({ expiresInDays: 7 });
    now += 6 * DAY_MS;
    assert.equal((await visit(share.id)).status, 200);
    const longer = await call("PATCH", `/me/shares/${share.id}`, { body: { expiresInDays: 30 } });
    assert.equal(longer.json.share.expiresAt, new Date(now + 30 * DAY_MS).toISOString());
    now += 30 * DAY_MS - 1;
    assert.equal((await visit(share.id)).status, 200);
    now += 1;
    assert.deepEqual(refusal(await visit(share.id)), [410, "expired"]);
    assert.equal(bucket.files.size, 0);
    assert.deepEqual(refusal(await call("PATCH", `/me/shares/${share.id}`, { body: { expiresInDays: 30 } })), [410, "gone"]);
    assert.equal((await call("GET", "/me/shares")).json.shares[0].status, "expired");
  });

  it("can stop having an end", async () => {
    const { share } = await published({ expiresInDays: 90 });
    assert.equal((await call("PATCH", `/me/shares/${share.id}`, { body: { expiresInDays: null } })).json.share.expiresAt, null);
    for (const body of [{}, { expiresInDays: 1 }, { expiresInDays: "7" }, { retire: "yes" }]) assert.equal((await call("PATCH", `/me/shares/${share.id}`, { body })).status, 400);
  });

  it("stop being published when a source of theirs is taken out of the table", async () => {
    const { share } = await published();
    await env.DB.prepare(`UPDATE economy_shares SET source_ids_json = '["bcra-monetarias","data912"]'`).run();
    assert.deepEqual(refusal(await visit(share.id, "/data")), [410, "retired"]);
  });
});

describe("a report", () => {
  const nextAddress = () => `10.1.${Math.floor((address += 1) / 250)}.${address % 250}`;
  /** As the public page sends it for somebody with a session: the cookie, and no word about who it thinks they are. */
  const reportAs = (who: string, id: string, { from = nextAddress(), reason = "false", headers = {} }: { from?: string; reason?: string; headers?: Record<string, string> } = {}) =>
    call("POST", `/shares/${id}/report`, { who: null, body: { reason }, headers: { cookie: `session=${who}`, "cf-connecting-ip": from, ...headers } });
  const rows = async () => (await env.DB.prepare("SELECT reporter_key AS key, reason, counts FROM economy_share_reports ORDER BY created_at, rowid").all<{ key: string; reason: string; counts: number }>()).results;
  const counted = async () => (await rows()).map((row) => row.counts);
  const isUp = async (id: string) => (await visit(id)).status === 200;
  /** How many times the accounts were asked from now on. */
  const lookups = () => {
    const { ACCOUNTS } = env;
    let asked = 0;
    env.ACCOUNTS = { fetch: (request) => ((asked += 1), ACCOUNTS!.fetch(request)) };
    return () => asked;
  };

  it("hides the link when three people with a verified email made one, and only then", async () => {
    const { share } = await published();
    // From one address: who counts is the person.
    const from = nextAddress();
    for (const who of ["vera", "vito"]) assert.deepEqual((await reportAs(who, share.id, { from })).json, { reported: true });
    assert.equal(await isUp(share.id), true);
    assert.deepEqual((await reportAs("vico", share.id, { from })).json, { reported: true });
    assert.deepEqual(await counted(), [1, 1, 1]);
    for (const path of ["", "/data"]) assert.deepEqual(refusal(await visit(share.id, path)), [403, "hidden"]);
    assert.equal((await call("GET", "/me/shares")).json.shares[0].status, "hidden");
    assert.equal(bucket.files.size, 1);
  });

  it("without an account is kept for whoever reviews and does not hide the link, however many there are", async () => {
    const { share } = await published();
    for (let at = 0; at < 4; at += 1) assert.equal((await report(share.id)).status, 200);
    assert.deepEqual(await counted(), [0, 0, 0, 0]);
    assert.equal(await isUp(share.id), true);
  });

  it("without an account does not complete the three", async () => {
    const { share } = await published();
    for (const who of ["vera", "vito"]) await reportAs(who, share.id);
    for (let at = 0; at < 3; at += 1) await report(share.id);
    assert.deepEqual(await counted(), [1, 1, 0, 0, 0]);
    assert.equal(await isUp(share.id), true);
  });

  it("of somebody signed in whose email is not verified does not count, and nothing but true says it is", async () => {
    const { share } = await published();
    for (const who of ["carla", "dario"]) await reportAs(who, share.id);
    for (const who of ["vera", "vito"]) await reportAs(who, share.id);
    assert.deepEqual(await counted(), [0, 0, 1, 1]);
    assert.equal(await isUp(share.id), true);
  });

  it("of one person counts once, from as many networks as they use", async () => {
    const { share } = await published();
    for (let at = 0; at < 3; at += 1) assert.equal((await reportAs("vera", share.id)).status, 200);
    assert.deepEqual(await counted(), [1]);
    assert.equal(await isUp(share.id), true);
  });

  it("counts for somebody who had made one before verifying their email", async () => {
    const { share } = await published();
    const from = nextAddress();
    await reportAs("carla", share.id, { from });
    env.ACCOUNTS = { fetch: async () => Response.json({ user: { id: "carla", emailVerified: true } }) };
    await reportAs("carla", share.id, { from });
    assert.deepEqual(await counted(), [0, 1]);
  });

  it("of the author of the link is kept and does not count", async () => {
    const { share } = await published();
    assert.deepEqual((await reportAs("ana", share.id)).json, { reported: true });
    for (const who of ["vera", "vito"]) await reportAs(who, share.id);
    assert.deepEqual(await counted(), [0, 1, 1]);
    assert.equal(await isUp(share.id), true);
  });

  it("is not kept when there is no telling whether it counts", async () => {
    const { share } = await published();
    const services: Array<AccountsService | undefined> = [
      undefined,
      { fetch: async () => { throw new Error("down"); } },
      { fetch: async () => new Response("no", { status: 500 }) },
    ];
    for (const service of services) {
      env.ACCOUNTS = service;
      assert.deepEqual(refusal(await reportAs("vera", share.id)), [503, "session-unavailable"]);
      assert.deepEqual(await rows(), []);
    }
    // Whoever has no cookie needs nobody to say who they are.
    assert.equal((await report(share.id)).status, 200);
    assert.deepEqual(await counted(), [0]);
  });

  it("asks the accounts who it is once, and only when there is a cookie and all the rest is right", async () => {
    const { share } = await published();
    const asked = lookups();
    await report(share.id);
    assert.equal(asked(), 0);
    const from = nextAddress();
    assert.equal((await reportAs("vera", share.id, { from, reason: "because" })).status, 400);
    assert.equal((await reportAs("vera", "AAAAAAAAAA", { from })).status, 404);
    assert.equal(asked(), 0);
    for (let at = 0; at < 3; at += 1) assert.equal((await reportAs("vera", share.id, { from })).status, 200);
    assert.equal(asked(), 3);
    // Past the limit of the connection a cookie, true or invented, reaches nobody.
    for (const who of ["vera", "junk"]) assert.equal((await reportAs(who, share.id, { from })).status, 429);
    assert.equal(asked(), 3);
  });

  it("cannot be sent by a page of another site with the session of a visitor", async () => {
    const { share } = await published();
    const asked = lookups();
    for (const origin of ["https://evil.example", "https://evil.ciutatis.com", "null", ""]) {
      assert.deepEqual(refusal(await reportAs("vera", share.id, { headers: { origin } })), [403, "origin"], origin);
    }
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", ""]) {
      assert.deepEqual(refusal(await reportAs("vera", share.id, { headers: { "content-type": type } })), [415, "content-type"], type);
    }
    assert.deepEqual(await rows(), []);
    assert.equal(asked(), 0);
  });

  it("gets the same answer whether it counted or not", async () => {
    const { share } = await published();
    const answers = [await report(share.id)];
    for (const who of ["ana", "carla", "vera", "vera", "vito", "vico"]) answers.push(await reportAs(who, share.id));
    assert.equal(await isUp(share.id), false);
    for (const answer of answers) {
      assert.deepEqual([answer.status, answer.text], [200, answers[0]!.text]);
      assert.deepEqual([...answer.headers], [...answers[0]!.headers]);
    }
  });

  it("does not hide it again with the old reports once somebody reviewed it", async () => {
    const { share } = await published();
    for (const who of ["vera", "vito", "vico"]) await reportAs(who, share.id);
    assert.equal(await isUp(share.id), false);
    // The statement of DESIGN.md that brings a link back.
    await env.DB.prepare("UPDATE economy_shares SET moderation = 'visible', reviewed_at = ?2 WHERE id = ?1").bind(share.id, new Date(now).toISOString()).run();
    now += 1000;
    await reportAs("wanda", share.id);
    assert.equal((await visit(share.id)).status, 200);
    for (const who of ["walter", "wally"]) await reportAs(who, share.id);
    assert.equal((await visit(share.id)).status, 403);
  });

  it("of somebody who had reported it before a review is there for the next one, and does not hide it again", async () => {
    const { share } = await published();
    const sinceReview = async () =>
      (await env.DB.prepare("SELECT r.reason FROM economy_shares s JOIN economy_share_reports r ON r.share_id = s.id AND r.created_at > COALESCE(s.reviewed_at, '')").all<{ reason: string }>()).results.map((row) => row.reason);
    const three = ["vera", "vito", "vico"];
    for (const who of three) await reportAs(who, share.id);
    assert.equal((await visit(share.id)).status, 403);
    await env.DB.prepare("UPDATE economy_shares SET moderation = 'visible', reviewed_at = ?2 WHERE id = ?1").bind(share.id, new Date(now).toISOString()).run();
    assert.deepEqual(await sinceReview(), []);
    now += 1000;
    for (const who of three) await reportAs(who, share.id, { reason: "offensive" });
    assert.deepEqual(await sinceReview(), ["offensive", "offensive", "offensive"]);
    assert.equal(await count("economy_share_reports"), 3);
    // The photo is the one that was reviewed, so their opinion is not a new reason to hide it. Three others are.
    assert.equal((await visit(share.id)).status, 200);
    for (const who of ["wanda", "walter"]) await reportAs(who, share.id);
    assert.equal((await visit(share.id)).status, 200);
    await reportAs("wally", share.id);
    assert.equal((await visit(share.id)).status, 403);
  });

  it("has a reason of the list, and comes from a page of the site", async () => {
    const { share } = await published();
    assert.deepEqual(refusal(await report(share.id, undefined, "because")), [400, "report-reason"]);
    assert.deepEqual(refusal(await call("POST", `/shares/${share.id}/report`, { who: null, body: { reason: "spam" }, headers: { origin: "https://evil.example" } })), [403, "origin"]);
    assert.equal(await count("economy_share_reports"), 0);
  });

  it("has a limit for each connection, whatever address of it is used", async () => {
    const { share } = await published();
    for (let at = 1; at <= 5; at += 1) assert.equal((await report(share.id, `2001:db8:1:2::${at}`)).status, 200);
    assert.deepEqual(refusal(await report(share.id, "2001:db8:1:2:ffff::9")), [429, "rate-limit"]);
    assert.equal(await count("economy_share_reports"), 1);
  });

  it("does not keep the address, and has another key in another link", async () => {
    assert.equal(networkOf("203.0.113.9"), "203.0.113.9");
    assert.equal(networkOf("::ffff:203.0.113.9"), "203.0.113.9");
    assert.equal(networkOf("2001:0DB8::1"), "2001:db8:0:0");
    assert.equal(networkOf("2001:db8:0:0:1:2:3:4"), "2001:db8:0:0");
    const key = await reporterKey("203.0.113.9", "one");
    assert.match(key, /^[0-9a-f]{6}$/);
    assert.equal(await reporterKey("203.0.113.9", "one"), key);
    assert.notEqual(await reporterKey("203.0.113.9", "two"), key);
    const { share } = await published();
    await report(share.id, "203.0.113.77");
    const rows = JSON.stringify([(await env.DB.prepare("SELECT * FROM economy_share_reports").all()).results, (await env.DB.prepare("SELECT * FROM economy_shares").all()).results]);
    assert.doesNotMatch(rows, /203\.0\.113/);
  });

  it("does not keep the id of a person, whose key is another in another link and is never one of a connection", async () => {
    const { saved, share } = await published();
    const other = (await publish(saved, { title: "Otro" })).json.share;
    for (const id of [share.id, other.id]) await reportAs("vera", id);
    const stored = await rows();
    assert.equal(stored.length, 2);
    assert.notEqual(stored[0]!.key, stored[1]!.key);
    for (const row of stored) assert.match(row.key, /^person:[0-9a-f]{6}$/);
    assert.doesNotMatch(JSON.stringify((await env.DB.prepare("SELECT * FROM economy_share_reports").all()).results), /vera/);
  });
});

describe("the public name", () => {
  it("is empty until the person writes it, and is never taken from the account", async () => {
    const before = await call("GET", "/me/profile");
    assert.deepEqual(before.json, { profile: null, emailVerified: true });
    assert.deepEqual((await profile("ana", { handle: "ana_p" })).json.profile, { displayName: "Ana Pérez", handle: "ana_p", role: "Economista", organization: "Consultora Ejemplo" });
    assert.deepEqual((await call("GET", "/me/profile")).json.profile.handle, "ana_p");
    assert.equal((await call("GET", "/me/profile", { who: "beto" })).json.profile, null);
    assert.deepEqual(refusal(await call("GET", "/me/profile", { who: null })), [401, "signed-out"]);
  });

  it("refuses the names nobody can use, and addresses", async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ displayName: "" }, "displayName"],
      [{ displayName: undefined }, "displayName"],
      [{ displayName: "x".repeat(61) }, "displayName"],
      [{ displayName: "BCRA" }, "reserved-name"],
      [{ displayName: "Prensa del Índec" }, "reserved-name"],
      [{ role: "Vocero del Ministerio de Economía" }, "reserved-name"],
      [{ organization: "Banco Central" }, "reserved-name"],
      [{ organization: "ejemplo.com.ar" }, "address"],
      [{ displayName: "ana@ejemplo.com" }, "address"],
      [{ handle: "an" }, "handle"],
      [{ handle: "añá" }, "handle"],
      [{ handle: "bcra_oficial" }, "reserved-name"],
    ];
    for (const [extra, reason] of cases) assert.deepEqual(refusal(await profile("ana", extra)), [400, reason], JSON.stringify(extra));
    assert.equal(await count("economy_profiles"), 0);
  });

  it("has a handle that only one of two people who ask for it at once gets", async () => {
    // The look and the write are one statement, so the second one finds it taken and never meets the unique index.
    for (const handle of ["primera_vez", "otra_vez"]) {
      const both = await Promise.all([profile("ana", { handle }), profile("beto", { displayName: "Beto", handle })]);
      assert.deepEqual(both.map((answer) => answer.status).sort(), [200, 409]);
      assert.deepEqual(refusal(both.find((answer) => answer.status !== 200)!), [409, "handle-taken"]);
    }
  });

  it("has a handle nobody else has", async () => {
    assert.equal((await profile("ana", { handle: "economia" })).status, 200);
    assert.deepEqual(refusal(await profile("beto", { displayName: "Beto", handle: "@Economia" })), [409, "handle-taken"]);
    assert.equal((await profile("ana", { handle: "economia", role: "" })).status, 200);
    assert.equal((await profile("ana", { handle: "" })).json.profile.handle, null);
    assert.equal((await profile("beto", { displayName: "Beto", handle: "economia" })).status, 200);
  });
});
