import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUBLISHED_SERIES } from "../../../../packages/economy/src/catalog.js";
import { PERSON_HEADER } from "../../../../packages/economy/src/saved.js";
import { PANEL_KEY } from "../../../economy/src/decide.js";
import { panelRoutes, type PanelsEnv } from "../../../economy/src/panels.js";
import { createApp } from "../app.js";
import type { Env } from "../lib/types.js";
import { createTestD1, createTestKV } from "../test-support/sqlite-d1.js";

/**
 * The economy worker asks this one who is signed in, over a service binding. Its own tests use
 * a stand-in for this worker. Here the two are the real ones, on one database: a change in the
 * session route that the economy worker cannot read fails here.
 */
const SITE = "https://ciutatis.com";
const state = {
  version: 1,
  range: { from: "2024-01-01", to: "2026-12-18" },
  compare: null,
  widgets: [{ id: "w1", kind: "chart", span: 2, series: [{ id: PUBLISHED_SERIES[0]!.id }], transform: "level", mark: "line" }],
};

let accounts: ReturnType<typeof createApp>;
let env: Env;
let panels: ReturnType<typeof panelRoutes>;

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  accounts = createApp();
  env = {
    DB: createTestD1(),
    CIUTATIS_SESSIONS: createTestKV(),
    BETTER_AUTH_SECRET: "test-secret",
    DEPLOYMENT_MODE: "authenticated",
    AUTH_DISABLE_SIGNUP: "true",
  } as unknown as Env;
  const snapshot = { head: async () => ({ etag: "one" }), get: async (key: string) => (key === PANEL_KEY ? { json: async () => ({ series: PUBLISHED_SERIES }) } : null) };
  panels = panelRoutes({
    DB: env.DB,
    RAW: snapshot as unknown as PanelsEnv["RAW"],
    ACCOUNTS: { fetch: async (request) => accounts.fetch(request, env) },
  });
});

afterEach(() => vi.restoreAllMocks());

async function signUp(email: string): Promise<string> {
  const response = await accounts.request(
    `${SITE}/api/public/auth/sign-up`,
    { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.1" }, body: JSON.stringify({ name: "Ana", email, password: "correct horse" }) },
    env,
  );
  expect(response.status).toBeLessThan(300);
  return response.headers.get("set-cookie")!.split(";")[0]!;
}

/** Who the page believes is signed in: the id that the session route gives it. */
async function personOf(cookie: string): Promise<string> {
  const response = await accounts.request(`${SITE}/api/public/auth/session`, { headers: { cookie } }, env);
  return ((await response.json()) as { user: { id: string } }).user.id;
}

const list = (cookie?: string, person?: string) =>
  panels.request(`${SITE}/`, { headers: { ...(cookie ? { cookie } : {}), ...(person ? { [PERSON_HEADER]: person } : {}) } });
const save = (cookie: string, person: string) =>
  panels.request(`${SITE}/`, {
    method: "POST",
    headers: { cookie, origin: SITE, "content-type": "application/json", [PERSON_HEADER]: person },
    body: JSON.stringify({ title: "Reservas", state }),
  });

describe("the economy worker and the session of this one", () => {
  it("knows the person who signed in, and keeps two people apart", async () => {
    const [ana, beto] = [await signUp("ana@example.com"), await signUp("beto@example.com")];
    const [anaId, betoId] = [await personOf(ana), await personOf(beto)];
    expect((await save(ana, anaId)).status).toBe(201);
    expect(((await (await list(ana, anaId)).json()) as { panels: unknown[] }).panels).toHaveLength(1);
    expect(((await (await list(beto, betoId)).json()) as { panels: unknown[] }).panels).toHaveLength(0);
    // A page that Ana opened, after Beto signed in from another tab.
    const stale = await save(beto, anaId);
    expect(stale.status).toBe(403);
    expect(await stale.json()).toMatchObject({ reason: "other-person" });
    expect(((await (await list(beto, betoId)).json()) as { panels: unknown[] }).panels).toHaveLength(0);
  });

  it("knows nobody without a cookie, with one that is not a session, or after signing out", async () => {
    const ana = await signUp("ana@example.com");
    await accounts.request(`${SITE}/api/public/auth/sign-out`, { method: "POST", headers: { cookie: ana, "content-type": "application/json", origin: SITE } }, env);
    for (const cookie of [undefined, "better-auth.session_token=made-up", ana]) expect((await list(cookie)).status).toBe(401);
  });

  it("answers 503 when this worker cannot read its database", async () => {
    const ana = await signUp("ana@example.com");
    env.DB = { prepare: () => { throw new Error("down"); } } as unknown as Env["DB"];
    expect((await list(ana)).status).toBe(503);
  });
});
