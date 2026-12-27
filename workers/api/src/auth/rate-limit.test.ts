import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { createDb, type Db } from "@ciutatis/db-cloudflare";
import { LIMITS, connectionKey, overLimit } from "./rate-limit.js";
import type { AppEnv, Env } from "../lib/types.js";
import { createTestD1, createTestKV } from "../test-support/sqlite-d1.js";

const START = new Date("2026-12-27T12:00:00.000Z");

let env: Env;
let db: Db;
let kv: ReturnType<typeof createTestKV>;
let app: Hono<AppEnv>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  vi.spyOn(console, "error").mockImplementation(() => {});
  kv = createTestKV();
  env = {
    DB: createTestD1(),
    CIUTATIS_SESSIONS: kv,
    BETTER_AUTH_SECRET: "test-secret",
  } as unknown as Env;
  db = createDb(env.DB);
  app = new Hono<AppEnv>();
  app.use("*", async (c, next) => {
    c.set("db", db);
    await next();
  });
  app.post("/hit", async (c) => {
    const limited = await overLimit(c, [[LIMITS.signUpByConnection, "203.0.113.1"]]);
    if (limited) return limited;
    return c.json({ ok: true });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function hit() {
  const response = await app.request("https://ciutatis.com/hit", { method: "POST" }, env);
  return {
    status: response.status,
    headers: response.headers,
    json: (await response.json()) as { error?: string; code?: string; ok?: boolean },
  };
}

describe("rate-limit helper", () => {
  it("counts in KV and answers 429 with Retry-After once the window is full", async () => {
    for (let i = 0; i < LIMITS.signUpByConnection.max; i++) {
      expect((await hit()).status).toBe(200);
    }
    const blocked = await hit();
    expect(blocked.status).toBe(429);
    expect(blocked.json).toMatchObject({ code: "rate_limited" });
    expect(blocked.json.error).toMatch(/Too many attempts/);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect([...kv.entries.keys()].every((key) => key.startsWith("rate-limit:"))).toBe(true);
    expect(JSON.stringify([...kv.entries.values()])).not.toContain("203.0.113.1");
  });

  it("falls back to D1 when KV throws, and still returns the wait in seconds", async () => {
    kv.get = async () => {
      throw new Error("KV down");
    };
    for (let i = 0; i < LIMITS.signUpByConnection.max; i++) {
      expect((await hit()).status).toBe(200);
    }
    const blocked = await hit();
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(console.error).toHaveBeenCalledWith("[rate-limit] KV unavailable, falling back to D1", "KV down");
  });

  it.each([
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
    ["203.0.113.9", "203.0.113.9"],
    [undefined, "unknown"],
  ])("groups %s as %s", (ip, key) => {
    expect(connectionKey(ip)).toBe(key);
  });
});
