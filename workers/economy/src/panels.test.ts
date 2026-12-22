import assert from "node:assert/strict";
import { beforeEach, describe, it, mock } from "node:test";

import {
  MAX_PANEL_NOTE,
  MAX_PANEL_TITLE,
  MAX_SAVED_PANELS,
  MemoryStore,
  PERSON_HEADER,
  PUBLISHED_SERIES,
  RESTRICTED_SERIES,
  type DashboardState,
} from "@ciutatis/economy";

// The real migrations on SQLite in memory: a fake database would not notice wrong SQL.
import { createTestD1 } from "../../api/src/test-support/sqlite-d1.js";
import { createEconomyApp, type EconomyEnv } from "./app.js";
import { PANEL_KEY } from "./decide.js";
import { DELETED_PANEL_DAYS, MAX_DELETED_PANELS } from "./panels.js";
import { forgetPublishedIds } from "./published.js";
import { whoIs, type AccountsService } from "./session.js";

const SITE = "https://ciutatis.com";
const PANELS = "/api/economy/me/panels";
/** In the snapshot and not in this build's catalog, like the debt series of a dataset. */
const DATASET_SERIES = "dataset.only-in-the-snapshot";
const [first, second] = PUBLISHED_SERIES.map((series) => series.id) as [string, string];
const secret = RESTRICTED_SERIES[0]!;

const chart = (id: string, ...series: string[]) => ({ id, kind: "chart", span: 2, series: series.map((item) => ({ id: item })), transform: "level", mark: "line" });
const panel = (...widgets: unknown[]) => ({ version: 1, range: { from: "2024-01-01", to: "2026-12-18" }, compare: null, widgets });

/** The public snapshot in the bucket. It even holds a private series, which must not make it storable. */
function bucket(series: unknown[] = [...PUBLISHED_SERIES, secret, { id: DATASET_SERIES, sourceId: "datos" }]): R2Bucket & { reads: string[] } {
  const reads: string[] = [];
  return {
    reads,
    head: async (key: string) => (reads.push(key), key === PANEL_KEY ? { etag: "one" } : null),
    get: async (key: string) => (key === PANEL_KEY ? { json: async () => ({ series }) } : null),
  } as unknown as R2Bucket & { reads: string[] };
}

/** The accounts worker: the cookie `session=<id>` is the person with that id. */
function accounts(): AccountsService & { seen: Request[] } {
  const seen: Request[] = [];
  return {
    seen,
    async fetch(request) {
      seen.push(request);
      const id = /session=(\w+)/.exec(request.headers.get("cookie") ?? "")?.[1];
      const user = id && id !== "expired" ? { id, email: `${id}@example.com`, name: id, emailVerified: false } : null;
      return Response.json({ user }, { headers: { "set-cookie": "better-auth.session_token=renewed" } });
    },
  };
}

let env: EconomyEnv;
let service: ReturnType<typeof accounts>;

beforeEach(async () => {
  forgetPublishedIds();
  mock.restoreAll();
  mock.method(console, "error", () => {});
  service = accounts();
  env = { DB: createTestD1(), RAW: bucket(), ACCOUNTS: service, ECONOMY_INGEST_ENABLED: "false" } as EconomyEnv;
  for (const id of ["ana", "beto"]) {
    await env.DB.prepare(`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES (?1, ?1, ?2, 0, '2026-12-01', '2026-12-01')`).bind(id, `${id}@example.com`).run();
  }
});

interface Call {
  who?: string | null;
  body?: unknown;
  raw?: string;
  headers?: Record<string, string>;
}

async function call(method: string, path: string, { who = "ana", body, raw, headers = {} }: Call = {}) {
  const write = method !== "GET";
  const response = await createEconomyApp(new MemoryStore(), env).fetch(
    new Request(`${SITE}${PANELS}${path}`, {
      method,
      headers: { ...(write ? { origin: SITE, "content-type": "application/json" } : {}), ...(who ? { cookie: `session=${who}`, [PERSON_HEADER]: who } : {}), ...headers },
      ...(write ? { body: raw ?? JSON.stringify(body ?? {}) } : {}),
    }),
  );
  const text = await response.text();
  return { status: response.status, headers: response.headers, text, json: JSON.parse(text) as any };
}

const save = (extra: Record<string, unknown> = {}, who = "ana") => call("POST", "", { who, body: { title: "Reservas", state: panel(chart("w1", first)), ...extra } });

describe("saved panels", () => {
  it("are saved, listed, opened, changed and deleted by their owner", async () => {
    const created = await save({ title: "  Reservas   y tipo de cambio ", note: " para el informe ", followLatest: true });
    assert.equal(created.status, 201);
    const { panel: saved, dropped } = created.json;
    assert.equal(saved.title, "Reservas y tipo de cambio");
    assert.equal(saved.note, "para el informe");
    assert.equal(saved.followLatest, true);
    assert.equal(saved.widgets, 1);
    assert.deepEqual(saved.state, panel(chart("w1", first)));
    assert.deepEqual(dropped, { widgets: 0, changed: 0, compare: false });

    const list = await call("GET", "");
    assert.equal(list.json.limit, MAX_SAVED_PANELS);
    assert.deepEqual(list.json.panels, [{ id: saved.id, title: saved.title, note: saved.note, followLatest: true, widgets: 1, createdAt: saved.createdAt, updatedAt: saved.updatedAt }]);

    assert.deepEqual((await call("GET", `/${saved.id}`)).json.panel, saved);

    const changed = await call("PUT", `/${saved.id}`, { body: { updatedAt: saved.updatedAt, state: panel(chart("w1", first), chart("w2", second)) } });
    assert.equal(changed.status, 200);
    assert.equal(changed.json.panel.widgets, 2);
    assert.equal(changed.json.panel.title, saved.title);
    assert.ok(changed.json.panel.updatedAt > saved.updatedAt);

    assert.equal((await call("DELETE", `/${saved.id}`)).status, 200);
    assert.deepEqual((await call("GET", "")).json.panels, []);
  });

  it("are listed from the last one that changed", async () => {
    const one = (await save({ title: "Uno" })).json.panel;
    await save({ title: "Dos" });
    await call("PUT", `/${one.id}`, { body: { updatedAt: one.updatedAt, title: "Uno, otra vez" } });
    const { panels } = (await call("GET", "")).json;
    assert.equal(panels.length, 2);
    assert.ok(panels[0].updatedAt >= panels[1].updatedAt);
  });

  it("can be renamed without sending the panel", async () => {
    const saved = (await save({ note: "nota" })).json.panel;
    const renamed = await call("PUT", `/${saved.id}`, { body: { title: "Otro nombre", updatedAt: saved.updatedAt } });
    assert.deepEqual(renamed.json.panel, { ...saved, title: "Otro nombre", updatedAt: renamed.json.panel.updatedAt });
  });

  it("go away with the account of their owner", async () => {
    await save();
    await env.DB.prepare(`DELETE FROM "user" WHERE id = 'ana'`).run();
    assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM economy_panels").first<{ n: number }>())?.n, 0);
  });
});

describe("whose panel it is", () => {
  it("answers 404 to another person, for every route, and changes nothing", async () => {
    const saved = (await save()).json.panel;
    const body = { title: "Mío", state: panel(chart("w1", second)), updatedAt: saved.updatedAt };
    for (const [method, path] of [["GET", ""], ["PUT", ""], ["DELETE", ""], ["POST", "/restore"]] as const) {
      const answer = await call(method, `/${saved.id}${path}`, { who: "beto", body });
      assert.equal(answer.status, 404, `${method} ${path}`);
      assert.deepEqual(answer.json, { error: "not found", reason: "not-found" });
    }
    assert.deepEqual((await call("GET", "", { who: "beto" })).json.panels, []);
    assert.deepEqual((await call("GET", `/${saved.id}`)).json.panel, saved);
  });

  it("does not restore another person's deleted panel", async () => {
    const saved = (await save()).json.panel;
    await call("DELETE", `/${saved.id}`);
    assert.equal((await call("POST", `/${saved.id}/restore`, { who: "beto" })).status, 404);
    assert.equal((await call("GET", `/${saved.id}`)).status, 404);
  });

  it("answers the same to an id that never existed", async () => {
    assert.deepEqual((await call("GET", "/nope")).json, { error: "not found", reason: "not-found" });
  });

  it("does not take the owner from the body", async () => {
    await save({ userId: "beto", user_id: "beto" });
    assert.equal((await call("GET", "", { who: "beto" })).json.panels.length, 0);
    assert.equal((await call("GET", "")).json.panels.length, 1);
  });

  it("says nothing of the person or of the session in any answer", async () => {
    const saved = await save();
    const id = saved.json.panel.id as string;
    const answers = [saved, await call("GET", ""), await call("GET", `/${id}`), await call("PUT", `/${id}`, { body: { updatedAt: "x" } }), await call("DELETE", `/${id}`), await call("GET", "", { who: null })];
    for (const answer of answers) {
      assert.doesNotMatch(answer.text, /example\.com|"ana"|userId|user_id|session_token/);
      assert.equal(answer.headers.get("set-cookie"), null);
      assert.equal(answer.headers.get("cache-control"), "no-store");
      assert.equal(answer.headers.get("x-content-type-options"), "nosniff");
    }
  });
});

describe("who is asking", () => {
  const statusWith = async (fetch: AccountsService["fetch"] | null) => {
    env.ACCOUNTS = fetch ? { fetch } : undefined;
    const read = await call("GET", "");
    const write = await save();
    assert.equal(read.status, write.status);
    return { status: read.status, reason: read.json.reason };
  };
  const unavailable = { status: 503, reason: "session-unavailable" };

  it("asks the accounts worker, on the site's own address, with the cookie and nothing else", async () => {
    await call("GET", "", { headers: { authorization: "Bearer something", "x-paperclip-run-id": "1" } });
    const [request] = service.seen;
    assert.equal(request!.url, `${SITE}/api/public/auth/session`);
    assert.equal(request!.method, "GET");
    assert.deepEqual([...request!.headers.keys()].sort(), ["accept", "cookie"]);
    assert.equal(request!.headers.get("cookie"), "session=ana");
  });

  it("answers 401 without a session, and does not ask when there is no cookie", async () => {
    const anonymous = await call("GET", "", { who: null });
    assert.equal(anonymous.status, 401);
    assert.deepEqual(anonymous.json, { error: "sign in required", reason: "signed-out" });
    assert.equal(service.seen.length, 0);
    assert.equal((await call("GET", "", { who: "expired" })).status, 401);
  });

  it("answers 503, and never a person, when the lookup fails", async () => {
    assert.deepEqual(await statusWith(async () => { throw new Error("down"); }), unavailable);
    assert.deepEqual(await statusWith(async () => Response.json({ user: { id: "ana" } }, { status: 500 })), unavailable);
    assert.deepEqual(await statusWith(async () => new Response("<html>")), unavailable);
    for (const answer of [{}, { user: {} }, { user: { id: "" } }, { user: { id: 7 } }, { user: "ana" }, null]) {
      assert.deepEqual(await statusWith(async () => Response.json(answer)), unavailable, JSON.stringify(answer));
    }
    assert.deepEqual(await statusWith(null), unavailable);
    assert.equal((await env.DB.prepare("SELECT COUNT(*) AS n FROM economy_panels").first<{ n: number }>())?.n, 0);
  });

  it("stops waiting for a lookup that is slow, or whose body never ends", async () => {
    const request = new Request(`${SITE}${PANELS}`, { headers: { cookie: "session=ana" } });
    const never = new Promise<never>(() => {});
    assert.deepEqual(await whoIs({ fetch: () => never }, request, 20), { kind: "unknown" });
    const endless = { status: 200, json: () => never } as unknown as Response;
    assert.deepEqual(await whoIs({ fetch: async () => endless }, request, 20), { kind: "unknown" });
  });
});

describe("a page that was opened by somebody else", () => {
  /** What a tab of Ana's sends after Beto signed in from another one: his cookie, and the person the tab believes it is. */
  const stale = { who: "beto", headers: { [PERSON_HEADER]: "ana" } };

  it("is refused by every route, before anything is read or written", async () => {
    const hers = (await save()).json.panel;
    const his = (await save({ title: "De Beto" }, "beto")).json.panel;
    const rows = async () => JSON.stringify((await env.DB.prepare("SELECT * FROM economy_panels ORDER BY id").all()).results);
    const before = await rows();
    const touched = mock.method(env.DB, "prepare");
    for (const id of [hers.id, his.id]) {
      const body = { title: "Mío", state: panel(chart("w1", second)), updatedAt: his.updatedAt };
      for (const [method, path] of [["GET", ""], ["POST", ""], ["GET", `/${id}`], ["PUT", `/${id}`], ["DELETE", `/${id}`], ["POST", `/${id}/restore`], ["POST", `/${id}/shares`]] as const) {
        const answer = await call(method, path, { ...stale, body });
        assert.equal(answer.status, 403, `${method} ${path}`);
        assert.deepEqual(answer.json, { error: "another person is signed in", reason: "other-person" });
      }
    }
    assert.equal(touched.mock.callCount(), 0);
    touched.mock.restore();
    assert.equal(await rows(), before);
  });

  it("has to say who it believes it is", async () => {
    for (const person of ["", "Ana", "ana,beto"]) assert.equal((await call("GET", "", { headers: { [PERSON_HEADER]: person } })).json.reason, "other-person", person);
    const silent = await createEconomyApp(new MemoryStore(), env).fetch(new Request(`${SITE}${PANELS}`, { headers: { cookie: "session=ana" } }));
    assert.equal(silent.status, 403);
    assert.equal(((await silent.json()) as { reason: string }).reason, "other-person");
  });

  it("is told that the session ended when it did, whoever it was", async () => {
    assert.equal((await call("GET", "", { who: null, headers: { [PERSON_HEADER]: "ana" } })).json.reason, "signed-out");
  });
});

describe("a write", () => {
  it("comes from a page of the site", async () => {
    for (const origin of ["https://evil.example", "http://ciutatis.com", "https://ciutatis.com.evil.example", "null", ""]) {
      const answer = await call("POST", "", { headers: { origin }, body: { title: "x", state: panel() } });
      assert.equal(answer.status, 403, origin);
      assert.equal(answer.json.reason, "origin");
    }
    const saved = (await save()).json.panel;
    for (const [method, path] of [["PUT", `/${saved.id}`], ["DELETE", `/${saved.id}`], ["POST", `/${saved.id}/restore`]] as const) {
      assert.equal((await call(method, path, { headers: { origin: "https://evil.example" } })).status, 403, method);
    }
    assert.equal((await call("GET", `/${saved.id}`)).status, 200);
  });

  it("may come from another origin only when the worker is told so, as in local development", async () => {
    const headers = { origin: "http://localhost:3210" };
    const body = { title: "x", state: panel() };
    assert.equal((await call("POST", "", { headers, body })).status, 403);
    env.ECONOMY_PANEL_ORIGINS = "http://localhost:3210, http://127.0.0.1:3210";
    assert.equal((await call("POST", "", { headers, body })).status, 201);
    assert.equal((await call("POST", "", { headers: { origin: "https://evil.example" }, body })).status, 403);
  });

  it("is JSON", async () => {
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data"]) {
      const answer = await call("POST", "", { headers: { "content-type": type }, body: { title: "x", state: panel() } });
      assert.equal(answer.status, 415, type);
    }
    assert.equal((await call("POST", "", { headers: { "content-type": "application/json; charset=utf-8" }, body: { title: "x", state: panel() } })).status, 201);
    for (const raw of ["", "{", "[]", "3", "null"]) assert.equal((await call("POST", "", { raw })).status, 400, raw);
  });

  it("has a title, and a title and a note that fit", async () => {
    for (const title of [undefined, "", "   ", 7, "x".repeat(MAX_PANEL_TITLE + 1)]) assert.equal((await save({ title })).json.reason, "title", String(title));
    for (const note of [7, "x".repeat(MAX_PANEL_NOTE + 1)]) assert.equal((await save({ note })).json.reason, "note");
    assert.equal((await save({ title: "x".repeat(MAX_PANEL_TITLE), note: "x".repeat(MAX_PANEL_NOTE) })).status, 201);
  });

  it("is refused when it is too large, also when it does not say its size", async () => {
    const huge = await save({ filler: "x".repeat(90 * 1024) });
    assert.equal(huge.status, 413);
    assert.equal(huge.json.reason, "too-large");
    assert.equal((await call("POST", "", { headers: { "content-length": String(90 * 1024) }, body: { title: "x", state: panel() } })).status, 413);
    // Under what a body may weigh, and over what a panel may. The accents count as the two bytes they take.
    const layers = Array.from({ length: 12 }, (_layer, value) => ({ type: "rule", value, label: "ñ".repeat(100) }));
    const heavy = JSON.stringify({ title: "x", state: panel(...Array.from({ length: 24 }, (_item, at) => ({ ...chart(`w${at + 1}`, first), layers }))) });
    const bytes = new TextEncoder().encode(heavy).byteLength;
    assert.ok(bytes > 66 * 1024 && bytes < 80 * 1024, String(bytes));
    assert.equal((await call("POST", "", { raw: heavy })).json.reason, "too-large");
  });
});

describe("the panel that is stored", () => {
  const stored = async () => (await env.DB.prepare("SELECT state_json FROM economy_panels").all<{ state_json: string }>()).results.map((row) => row.state_json);

  it("is checked again, and the answer says what was taken out", async () => {
    const answer = await save({ state: panel(chart("w1", first), chart("w2", "no.such-series"), chart("w3", second, "no.such-series"), { kind: "hologram" }) });
    assert.equal(answer.status, 201);
    assert.deepEqual(answer.json.dropped, { widgets: 2, changed: 1, compare: false });
    assert.deepEqual(answer.json.panel.state.widgets.map((widget: { id: string }) => widget.id), ["w1", "w3"]);
    assert.doesNotMatch((await stored())[0]!, /no\.such-series|hologram/);
  });

  it("says it on a PUT too", async () => {
    const saved = (await save()).json.panel;
    const answer = await call("PUT", `/${saved.id}`, { body: { updatedAt: saved.updatedAt, state: panel(chart("w1", first), chart("w2", "no.such-series")) } });
    assert.deepEqual(answer.json.dropped, { widgets: 1, changed: 0, compare: false });
  });

  it("may use a series of the snapshot that this build's catalog does not list", async () => {
    const answer = await save({ state: panel(chart("w1", DATASET_SERIES)) });
    assert.equal(answer.status, 201);
    assert.deepEqual(answer.json.dropped, { widgets: 0, changed: 0, compare: false });
  });

  it("never names a private series: the panel is refused whole", async () => {
    const saved = (await save()).json.panel;
    const hidden = [
      chart("w2", secret.id),
      { ...chart("w2", first), series: [{ op: "ratio", a: first, b: secret.id }] },
      { ...chart("w2", first), series: [{ expr: `${first} / ${secret.id}` }] },
      { ...chart("w2", first), layers: [{ type: "line", ref: { id: secret.id } }] },
      { ...chart("w2", first), layers: [{ type: "band", lower: { id: first }, upper: { id: secret.id } }] },
      { ...chart("w2", first), later: { ref: secret.id } },
    ];
    // Also on a worker whose switch for the private series is on, as on its owner's machine.
    for (const ECONOMY_PRIVATE_SERIES of ["false", "true"]) {
      env.ECONOMY_PRIVATE_SERIES = ECONOMY_PRIVATE_SERIES;
      for (const widget of hidden) {
        const state = panel(chart("w1", first), widget);
        const post = await save({ state });
        assert.equal(post.status, 400);
        assert.equal(post.json.reason, "restricted-series");
        const put = await call("PUT", `/${saved.id}`, { body: { updatedAt: saved.updatedAt, state } });
        assert.equal(put.json.reason, "restricted-series");
      }
    }
    assert.deepEqual(await stored(), [JSON.stringify(saved.state)]);
    assert.ok((env.RAW as ReturnType<typeof bucket>).reads.every((key) => key === PANEL_KEY));
  });

  it("goes out without a series that became private after it was saved", async () => {
    const saved = (await save()).json.panel;
    const state = panel(chart("w1", first), chart("w2", secret.id));
    await env.DB.prepare("UPDATE economy_panels SET state_json = ?1").bind(JSON.stringify(state)).run();
    const answer = await call("GET", `/${saved.id}`);
    assert.equal(answer.status, 200);
    assert.doesNotMatch(answer.text, new RegExp(secret.id));
    assert.equal(answer.json.dropped.widgets, 1);
  });

  it("is not saved when the published series cannot be read: a check would take out good widgets", async () => {
    for (const RAW of [undefined, { head: async () => null }, { head: async () => { throw new Error("down"); } }]) {
      forgetPublishedIds();
      env.RAW = RAW as unknown as R2Bucket;
      const answer = await save();
      assert.equal(answer.status, 503);
      assert.equal(answer.json.reason, "unavailable");
    }
    assert.deepEqual(await stored(), []);
  });

  it("is not replaced by nothing when none of its widgets can be stored", async () => {
    const saved = (await save()).json.panel;
    const answer = await call("PUT", `/${saved.id}`, { body: { updatedAt: saved.updatedAt, state: panel(chart("w1", "no.such-series")) } });
    assert.equal(answer.status, 400);
    assert.equal(answer.json.reason, "nothing-left");
    assert.equal((await call("GET", `/${saved.id}`)).json.panel.widgets, 1);
  });

  it("is a panel", async () => {
    for (const state of [undefined, null, 3, "panel", {}, { range: {} }]) assert.equal((await save({ state })).json.reason, "invalid");
    const deep = `{"title":"x","state":${"[".repeat(30_000)}${"]".repeat(30_000)}}`;
    assert.equal((await call("POST", "", { raw: deep })).status, 400);
  });
});

describe("two tabs with the same panel", () => {
  it("answers 409 to the one that edited an older version, and keeps the newer one", async () => {
    const saved = (await save()).json.panel;
    const mine = await call("PUT", `/${saved.id}`, { body: { updatedAt: saved.updatedAt, state: panel(chart("w1", second)) } });
    assert.equal(mine.status, 200);
    const late = await call("PUT", `/${saved.id}`, { body: { updatedAt: saved.updatedAt, state: panel(), title: "Viejo" } });
    assert.equal(late.status, 409);
    assert.deepEqual(late.json, { error: "the panel changed since it was opened", reason: "conflict", updatedAt: mine.json.panel.updatedAt });
    assert.deepEqual((await call("GET", `/${saved.id}`)).json.panel, mine.json.panel);

    // "Guardar encima" is the same write, on the version the answer named.
    const over = await call("PUT", `/${saved.id}`, { body: { updatedAt: late.json.updatedAt, state: panel(chart("w1", first), chart("w2", second)) } });
    assert.equal(over.status, 200);
    assert.equal(over.json.panel.widgets, 2);
  });

  it("gives a new version to each write, also within one millisecond", async () => {
    mock.method(Date, "now", () => Date.parse("2026-12-22T12:00:00.000Z"));
    let { updatedAt, id } = (await save()).json.panel;
    for (let turn = 0; turn < 3; turn += 1) {
      const next = (await call("PUT", `/${id}`, { body: { updatedAt, title: `Vuelta ${turn}` } })).json.panel;
      assert.ok(next.updatedAt > updatedAt);
      updatedAt = next.updatedAt;
    }
  });

  it("needs to know which version was edited", async () => {
    const saved = (await save()).json.panel;
    for (const updatedAt of [undefined, "", 7]) assert.equal((await call("PUT", `/${saved.id}`, { body: { title: "x", updatedAt } })).status, 400);
  });
});

describe("a stored panel that this version cannot read", () => {
  /** As a later release would find it, or a hand that wrote in the database. */
  const broken = ['{"version":99,"widgets":[{},{}]}', "{", "null"];

  it("says which one it is when it is opened, and never answers 500", async () => {
    for (const json of broken) {
      const saved = (await save()).json.panel;
      await env.DB.prepare("UPDATE economy_panels SET state_json = ?2 WHERE id = ?1").bind(saved.id, json).run();
      const answer = await call("GET", `/${saved.id}`);
      assert.equal(answer.status, 422, json);
      assert.deepEqual(answer.json, { error: "the stored panel cannot be read", reason: "unreadable", id: saved.id, title: "Reservas" });
    }
  });

  it("is still listed, renamed, deleted and taken back, and a new state makes it whole", async () => {
    for (const json of broken) {
      const saved = (await save()).json.panel;
      await env.DB.prepare("UPDATE economy_panels SET state_json = ?2 WHERE id = ?1").bind(saved.id, json).run();
      const listed = await call("GET", "");
      assert.equal(listed.status, 200);
      assert.ok(listed.json.panels.some((item: { id: string }) => item.id === saved.id));

      const renamed = await call("PUT", `/${saved.id}`, { body: { updatedAt: saved.updatedAt, title: "Otro" } });
      assert.equal(renamed.status, 200, json);
      assert.equal(renamed.json.panel.title, "Otro");
      assert.equal("state" in renamed.json.panel, false);
      assert.equal((await call("DELETE", `/${saved.id}`)).status, 200);
      const back = await call("POST", `/${saved.id}/restore`);
      assert.equal(back.status, 200, json);
      assert.equal(back.json.panel.title, "Otro");

      const state = panel(chart("w1", first));
      const whole = await call("PUT", `/${saved.id}`, { body: { updatedAt: renamed.json.panel.updatedAt, state } });
      assert.deepEqual([whole.status, whole.json.panel.state], [200, state]);
      assert.deepEqual((await call("GET", `/${saved.id}`)).json.panel.state, state);
    }
  });
});

describe("a panel nested very deep", () => {
  it("is refused or saved without its extra parts, at any depth, and never answers 500", async () => {
    const good = JSON.stringify(panel(chart("w1", first)));
    const statuses = new Set<number>();
    // Up to what fits in the size a body can have. The checks that go down into it run out of stack at different depths.
    for (let depth = 500; depth <= 38_000; depth = Math.ceil(depth * 1.12)) {
      const deep = "[".repeat(depth) + "]".repeat(depth);
      const states = [
        good.replace('"compare":null', `"compare":${deep}`),
        good.replace('"id":"w1"', `"id":"w1","later":${deep}`),
        good.replace('"version":1', `"version":1,"later":${deep}`),
      ];
      for (const [at, state] of states.entries()) {
        const { status, json } = await call("POST", "", { raw: `{"title":"x","state":${state}}` });
        statuses.add(status);
        assert.ok(status === 201 || (status === 400 && json.reason === "invalid") || status === 413, `${status} at depth ${depth}, place ${at}`);
        if (status === 201) await env.DB.prepare("DELETE FROM economy_panels").run();
      }
    }
    assert.ok(statuses.has(201) && statuses.has(400));
  });
});

describe("how many panels", () => {
  it(`holds ${MAX_SAVED_PANELS} for each person, and a deleted one leaves its place`, async () => {
    const ids: string[] = [];
    for (let at = 0; at < MAX_SAVED_PANELS; at += 1) ids.push((await save({ title: `Panel ${at}` })).json.panel.id);
    const over = await save();
    assert.equal(over.status, 403);
    assert.deepEqual(over.json, { error: "panel limit", reason: "panel-limit", limit: MAX_SAVED_PANELS });
    assert.equal((await save({}, "beto")).status, 201);

    await call("DELETE", `/${ids[0]}`);
    assert.equal((await save()).status, 201);
    // Its place is taken now, so it cannot come back until another one goes.
    const back = await call("POST", `/${ids[0]}/restore`);
    assert.equal(back.json.reason, "panel-limit");
    await call("DELETE", `/${ids[1]}`);
    assert.equal((await call("POST", `/${ids[0]}/restore`)).status, 200);
    assert.equal((await call("GET", "")).json.panels.length, MAX_SAVED_PANELS);
  });
});

describe("a deleted panel", () => {
  it("is neither listed, opened, changed nor deleted again, and its row stays", async () => {
    const saved = (await save()).json.panel;
    assert.deepEqual((await call("DELETE", `/${saved.id}`)).json, { id: saved.id, deleted: true });
    assert.deepEqual((await call("GET", "")).json.panels, []);
    assert.equal((await call("GET", `/${saved.id}`)).status, 404);
    assert.equal((await call("PUT", `/${saved.id}`, { body: { title: "x", updatedAt: saved.updatedAt } })).status, 404);
    assert.equal((await call("DELETE", `/${saved.id}`)).status, 404);
    assert.ok((await env.DB.prepare("SELECT deleted_at FROM economy_panels").first<{ deleted_at: string }>())?.deleted_at);
  });

  const kept = async (who = "ana") =>
    (await env.DB.prepare("SELECT id FROM economy_panels WHERE user_id = ?1 AND deleted_at IS NOT NULL").bind(who).all<{ id: string }>()).results.map((row) => row.id);

  it("is not kept for ever: saving and deleting without end leaves a fixed number of rows", async () => {
    let clock = Date.parse("2026-12-22T12:00:00.000Z");
    mock.method(Date, "now", () => (clock += 1000));
    const his = (await save({}, "beto")).json.panel;
    await call("DELETE", `/${his.id}`, { who: "beto" });
    const ids: string[] = [];
    for (let turn = 0; turn < MAX_DELETED_PANELS + 5; turn += 1) {
      const { id } = (await save()).json.panel;
      ids.push(id);
      assert.equal((await call("DELETE", `/${id}`)).status, 200);
      assert.ok((await kept()).length <= MAX_DELETED_PANELS);
    }
    // The ones that went are the first ones deleted. The last one can always be taken back, and nobody else's is touched.
    assert.deepEqual((await kept()).sort(), ids.slice(5).sort());
    assert.equal((await call("POST", `/${ids[0]}/restore`)).json.reason, "not-found");
    assert.equal((await call("POST", `/${ids.at(-1)}/restore`)).status, 200);
    assert.deepEqual(await kept("beto"), [his.id]);
  });

  it(`goes for good after ${DELETED_PANEL_DAYS} days, the next time its owner saves or deletes one, and what was published from it stays`, async () => {
    const day = 86_400_000;
    let clock = Date.parse("2026-12-22T12:00:00.000Z");
    mock.method(Date, "now", () => clock);
    const [old, recent, other] = [(await save()).json.panel, (await save()).json.panel, (await save()).json.panel];
    await env.DB.prepare(
      `INSERT INTO economy_shares (id, user_id, panel_id, title, state_json, vintage, source_ids_json, report_salt, created_at)
       VALUES ('AAAAAAAAAA', 'ana', ?1, 'x', '{}', '2026-12-18', '[]', 'salt', '2026-12-22')`,
    )
      .bind(old.id)
      .run();
    await call("DELETE", `/${old.id}`);
    clock += DELETED_PANEL_DAYS * day;
    await call("DELETE", `/${recent.id}`);
    assert.deepEqual((await kept()).sort(), [old.id, recent.id].sort());
    clock += 1;
    // Somebody else's visit cleans nothing of hers.
    await save({}, "beto");
    assert.equal((await kept()).length, 2);
    await save();
    assert.deepEqual(await kept(), [recent.id]);
    clock += DELETED_PANEL_DAYS * day;
    await call("DELETE", `/${other.id}`);
    assert.deepEqual(await kept(), [other.id]);
    assert.deepEqual({ ...(await env.DB.prepare("SELECT id, panel_id FROM economy_shares").first()) }, { id: "AAAAAAAAAA", panel_id: null });
  });

  it("comes back as it was, with the version it had", async () => {
    const saved = (await save()).json.panel as { id: string; state: DashboardState };
    await call("DELETE", `/${saved.id}`);
    const back = await call("POST", `/${saved.id}/restore`);
    const { state, ...summary } = saved;
    assert.deepEqual(back.json.panel, summary);
    assert.deepEqual((await call("GET", `/${saved.id}`)).json.panel.state, state);
    assert.equal((await call("POST", `/${saved.id}/restore`)).status, 404);
  });
});
