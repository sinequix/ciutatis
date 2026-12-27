import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  authAccounts,
  authSessions,
  authUsers,
  authVerifications,
  companies,
  companyMemberships,
  createDb,
  instanceUserRoles,
  type Db,
} from "@ciutatis/db-cloudflare";
import { createApp } from "../app.js";
import { connectionKey } from "../auth/rate-limit.js";
import type { Env } from "../lib/types.js";
import { createTestD1, createTestKV } from "../test-support/sqlite-d1.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PASSWORD = "correct horse";
const START = new Date("2026-12-22T12:00:00.000Z");

interface SentEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

let app: ReturnType<typeof createApp>;
let env: Env;
let db: Db;
let kv: ReturnType<typeof createTestKV>;
let outbox: SentEmail[];
let sendMail: (message: SentEmail) => Promise<unknown>;

beforeEach(() => {
  // Only the clock is faked: password hashing and the routes need real timers.
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  vi.spyOn(console, "error").mockImplementation(() => {});
  app = createApp();
  kv = createTestKV();
  outbox = [];
  sendMail = async (message) => {
    outbox.push(message);
    return { messageId: "1" };
  };
  env = {
    DB: createTestD1(),
    CIUTATIS_SESSIONS: kv,
    BETTER_AUTH_SECRET: "test-secret",
    DEPLOYMENT_MODE: "authenticated",
    AUTH_DISABLE_SIGNUP: "true",
    PUBLIC_SITE_URL: "https://ciutatis.com",
    AUTH_EMAIL_FROM: "cuentas@ciutatis.com",
    EMAIL: { send: (message: SentEmail) => sendMail(message) },
  } as unknown as Env;
  db = createDb(env.DB);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

interface CallOptions {
  body?: unknown;
  cookie?: string;
  ip?: string;
  path?: string;
}

async function call(method: "GET" | "POST", route: string, { body, cookie, ip = "203.0.113.1" }: CallOptions = {}) {
  const response = await app.request(
    `https://admin.ciutatis.com${route.startsWith("/api") ? route : `/api/public/auth${route}`}`,
    {
      method,
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": ip,
        ...(cookie ? { cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    env,
  );
  const setCookie = response.headers.get("set-cookie");
  return {
    status: response.status,
    headers: response.headers,
    json: (await response.json()) as any,
    cookie: setCookie?.split(";")[0],
    maxAge: setCookie ? Number(/Max-Age=(\d+)/.exec(setCookie)?.[1]) : null,
  };
}

const signUp = (email = "ana@example.com", extra: Record<string, unknown> = {}, ip?: string) =>
  call("POST", "/sign-up", { body: { name: "Ana", email, password: PASSWORD, ...extra }, ip });

const signIn = (email = "ana@example.com", password = PASSWORD, ip?: string) =>
  call("POST", "/sign-in", { body: { email, password }, ip });

const operatorSignIn = (email = "ana@example.com", password = PASSWORD, ip?: string) =>
  call("POST", "/api/auth/sign-in/email", { body: { email, password }, ip });

const operatorSignUp = (email = "ana@example.com") =>
  call("POST", "/api/auth/sign-up/email", { body: { name: "Ana", email, password: PASSWORD } });

const sessionOf = async (cookie?: string) => (await call("GET", "/session", { cookie })).json.user;

/** The token in the link of the last email sent. */
function linkToken(kind: "verify" | "reset"): string {
  const match = new RegExp(`https://ciutatis\\.com/es/cuenta#${kind}=([A-Za-z0-9]{43})\\b`).exec(outbox.at(-1)?.text ?? "");
  if (!match) throw new Error(`no ${kind} link in the last email`);
  return match[1];
}

async function makeAdmin(userId: string) {
  await db.insert(instanceUserRoles).values({ userId, role: "instance_admin" });
}

async function makeMember(userId: string, status = "active") {
  const companyId = crypto.randomUUID();
  await db.insert(companies).values({ id: companyId, name: "Tandil", issuePrefix: companyId.slice(0, 6) } as any);
  await db
    .insert(companyMemberships)
    .values({ companyId, principalType: "user", principalId: userId, status } as any);
}

describe("sessions", () => {
  it("opens a 30-day session for a citizen, with cookie, row and KV copy agreeing", async () => {
    const { json, maxAge } = await signUp();
    const [row] = await db.select().from(authSessions).where(eq(authSessions.userId, json.user.id));

    expect(maxAge).toBe(30 * 86_400);
    expect(Date.parse(row.expiresAt) - START.getTime()).toBe(30 * DAY);
    expect(kv.entries.get(row.id)?.ttl).toBe(30 * 86_400);
  });

  it.each([
    ["an instance role", makeAdmin],
    ["a membership", makeMember],
    ["a pending membership", (id: string) => makeMember(id, "pending")],
  ])("keeps 24 hours on both sign-in routes for someone with %s", async (_, promote) => {
    const { json } = await signUp();
    await promote(json.user.id);

    const fromPublic = await signIn();
    const fromAdmin = await call("POST", "/api/auth/sign-in/email", {
      body: { email: "ana@example.com", password: PASSWORD },
    });

    expect(fromPublic.maxAge).toBe(86_400);
    expect(fromAdmin.maxAge).toBe(86_400);
    expect(Date.parse(fromAdmin.json.session.expiresAt) - START.getTime()).toBe(DAY);
  });

  it("gives a citizen the same 30 days on the admin's sign-in route, with its response unchanged", async () => {
    await signUp();
    const { json, maxAge } = await call("POST", "/api/auth/sign-in/email", {
      body: { email: "ana@example.com", password: PASSWORD },
    });
    expect(maxAge).toBe(30 * 86_400);
    expect(json).toEqual({
      user: { id: expect.any(String), email: "ana@example.com", name: "Ana" },
      session: { id: expect.any(String), expiresAt: expect.any(String) },
    });
  });

  it("renews at most once a day, and the session then outlives its first 30 days", async () => {
    const { cookie } = await signUp();

    vi.setSystemTime(START.getTime() + 23 * HOUR);
    expect((await call("GET", "/session", { cookie })).maxAge).toBeNull();

    vi.setSystemTime(START.getTime() + 20 * DAY);
    expect((await call("GET", "/session", { cookie })).maxAge).toBe(30 * 86_400);
    expect((await call("GET", "/session", { cookie })).maxAge).toBeNull();

    vi.setSystemTime(START.getTime() + 49 * DAY);
    expect(await sessionOf(cookie)).toMatchObject({ email: "ana@example.com" });
  });

  it("ends after 30 days without use", async () => {
    const { cookie } = await signUp();
    vi.setSystemTime(START.getTime() + 30 * DAY);
    expect(await sessionOf(cookie)).toBeNull();
  });

  it("does not renew an operator's session", async () => {
    const { json } = await signUp();
    await makeAdmin(json.user.id);
    const { cookie } = await signIn();
    vi.setSystemTime(START.getTime() + 23 * HOUR);
    expect((await call("GET", "/session", { cookie })).maxAge).toBeNull();
    vi.setSystemTime(START.getTime() + 24 * HOUR);
    expect(await sessionOf(cookie)).toBeNull();
  });

  it("cuts a citizen's long session to 24 hours once they become an operator", async () => {
    const { json, cookie } = await signUp();
    vi.setSystemTime(START.getTime() + 2 * DAY);
    expect(await sessionOf(cookie)).not.toBeNull();
    await makeAdmin(json.user.id);
    expect(await sessionOf(cookie)).toBeNull();
  });

  it("signs in even when KV refuses to write", async () => {
    await signUp();
    kv.put = async () => {
      throw new Error("KV daily limit");
    };
    const { status, cookie } = await signIn();
    expect(status).toBe(200);
    expect(await sessionOf(cookie)).not.toBeNull();
  });

  it("still says who is signed in when the renewal cannot be written", async () => {
    const { cookie } = await signUp();
    vi.setSystemTime(START.getTime() + 2 * DAY);
    const prepare = env.DB.prepare.bind(env.DB);
    env.DB.prepare = (query: string) => {
      if (/^update "session"/i.test(query)) throw new Error("D1 is read-only");
      return prepare(query);
    };
    expect(await sessionOf(cookie)).toMatchObject({ email: "ana@example.com" });
    expect(console.error).toHaveBeenCalledWith("[public-auth] session not renewed", expect.anything());
  });

  it("signs out", async () => {
    const { cookie } = await signUp();
    expect((await call("POST", "/sign-out", { cookie })).maxAge).toBe(0);
    expect(await sessionOf(cookie)).toBeNull();
    expect([...kv.entries.keys()].filter((key) => !key.startsWith("rate-limit:"))).toEqual([]);
  });

  it("asks caches not to keep any answer", async () => {
    expect((await call("GET", "/session")).headers.get("cache-control")).toBe("no-store");
  });
});

describe("sign-up", () => {
  it.each([
    [{ email: "not-an-email" }, "invalid_email"],
    [{ password: "short" }, "weak_password"],
    [{ password: "x".repeat(257) }, "weak_password"],
    [{ name: "  " }, "required"],
  ])("rejects %j", async (fields, code) => {
    const { status, json } = await signUp(undefined, fields);
    expect(status).toBe(400);
    expect(json.code).toBe(code);
  });

  it("answers 409 for an address that has an account", async () => {
    await signUp();
    expect((await signUp(" ANA@example.com ")).status).toBe(409);
  });
});

describe("one account per email", () => {
  beforeEach(() => {
    env.AUTH_DISABLE_SIGNUP = "false";
  });

  it.each([
    ["the citizens' route", signUp, signUp],
    ["the operators' route", operatorSignUp, operatorSignUp],
    ["both routes", signUp, operatorSignUp],
  ])("creates one when two sign-ups arrive at once on %s", async (_, first, second) => {
    const answers = await Promise.all([first(), second()]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    expect(answers.find((answer) => answer.status === 409)?.cookie).toBeUndefined();
    expect(await db.select().from(authUsers)).toHaveLength(1);
    expect(await db.select().from(authAccounts)).toHaveLength(1);
    expect((await signIn()).status).toBe(200);
  });

  it("leaves nothing behind when the account cannot be written, and is not called a duplicate", async () => {
    const prepare = env.DB.prepare.bind(env.DB);
    env.DB.prepare = (query: string) => prepare(query.replace(/^insert into "account"/i, 'insert into "missing"'));
    expect((await operatorSignUp()).status).toBe(500);
    expect((await signUp()).status).toBe(500);
    expect(await db.select().from(authUsers)).toHaveLength(0);
  });
});

describe("email verification", () => {
  it("sends a link on sign-up that verifies the address once", async () => {
    const { json, cookie } = await signUp();
    expect(json).toMatchObject({ verificationEmail: "sent", user: { emailVerified: false } });
    expect(outbox[0].to).toBe("ana@example.com");

    const token = linkToken("verify");
    expect((await call("POST", "/verify-email", { body: { token } })).json).toEqual({ verified: true });
    expect(await sessionOf(cookie)).toMatchObject({ emailVerified: true });
    expect((await call("POST", "/verify-email", { body: { token } })).json.code).toBe("invalid_link");
  });

  it("stores the token only as a hash", async () => {
    await signUp();
    const rows = await db.select().from(authVerifications);
    expect(JSON.stringify(rows)).not.toContain(linkToken("verify"));
  });

  it("lets only one of two simultaneous uses through", async () => {
    await signUp();
    const token = linkToken("verify");
    const answers = await Promise.all([1, 2].map(() => call("POST", "/verify-email", { body: { token } })));
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 400]);
  });

  it("rejects an expired link, a made-up one and a reset link", async () => {
    await signUp();
    const token = linkToken("verify");
    await call("POST", "/password-reset", { body: { email: "ana@example.com" } });
    const resetToken = linkToken("reset");
    expect((await call("POST", "/verify-email", { body: { token: resetToken } })).status).toBe(400);
    expect((await call("POST", "/verify-email", { body: { token: "nope" } })).status).toBe(400);
    expect((await call("POST", "/verify-email", { body: {} })).status).toBe(400);
    vi.setSystemTime(START.getTime() + DAY);
    expect((await call("POST", "/verify-email", { body: { token } })).status).toBe(400);
  });

  it("creates the account all the same when the email fails or sending is off", async () => {
    sendMail = async () => {
      throw Object.assign(new Error("ana@example.com is not verified"), { code: "E_RECIPIENT_PLAN_RESTRICTED" });
    };
    const failed = await signUp();
    expect(failed.status).toBe(200);
    expect(failed.json.verificationEmail).toBe("failed");
    expect(await sessionOf(failed.cookie)).not.toBeNull();
    const logged = vi.mocked(console.error).mock.calls.flat().join(" ");
    expect(logged).toContain("E_RECIPIENT_PLAN_RESTRICTED");
    expect(logged).not.toContain("ana@example.com");

    env.EMAIL = undefined;
    expect((await signUp("beto@example.com")).json.verificationEmail).toBe("unavailable");
  });

  it("sends the link again to whoever is signed in, three times an hour", async () => {
    const { cookie } = await signUp();
    expect((await call("POST", "/verify-email/send", { body: {} })).status).toBe(401);

    for (let i = 0; i < 3; i++) {
      const { json } = await call("POST", "/verify-email/send", { cookie, body: { locale: "en" } });
      expect(json.verificationEmail).toBe("sent");
    }
    expect(outbox.at(-1)?.text).toContain("https://ciutatis.com/account#verify=");
    expect((await call("POST", "/verify-email/send", { cookie, body: {} })).status).toBe(429);
  });

  it("does not send again to a verified address", async () => {
    const { cookie } = await signUp();
    await call("POST", "/verify-email", { body: { token: linkToken("verify") } });
    const { json } = await call("POST", "/verify-email/send", { cookie, body: {} });
    expect(json.verificationEmail).toBe("already_verified");
    expect(outbox).toHaveLength(1);
  });

  it("does not put the person's name in the email: it can be anything", async () => {
    await signUp(undefined, { name: "Ganaste un premio" });
    expect(JSON.stringify(outbox)).not.toContain("premio");
  });
});

describe("password recovery", () => {
  const request = (email: string, ip?: string) => call("POST", "/password-reset", { body: { email }, ip });
  const confirm = (token: string, password = "another password") =>
    call("POST", "/password-reset/confirm", { body: { token, password } });

  it("changes the password, verifies the address and closes every session", async () => {
    const first = await signUp();
    const second = await signIn();
    await request("ana@example.com");

    const answer = await confirm(linkToken("reset"));
    expect(answer.json).toEqual({ changed: true });
    expect(await sessionOf(first.cookie)).toBeNull();
    expect(await sessionOf(second.cookie)).toBeNull();
    expect([...kv.entries.keys()].filter((key) => !key.startsWith("rate-limit:"))).toEqual([]);

    expect((await signIn()).status).toBe(400);
    expect((await signIn("ana@example.com", "another password")).json.user.emailVerified).toBe(true);
  });

  it("gives the same answer for an account, an unknown address, an operator and a failed send", async () => {
    await signUp();
    const admin = await signUp("admin@example.com");
    await makeAdmin(admin.json.user.id);
    const member = await signUp("member@example.com");
    await makeMember(member.json.user.id);
    outbox = [];

    const answers = [];
    for (const email of ["ana@example.com", "nobody@example.com", "admin@example.com", "member@example.com"]) {
      answers.push(await request(email));
    }
    expect(outbox.map((email) => email.to)).toEqual(["ana@example.com"]);

    sendMail = async () => {
      throw new Error("down");
    };
    answers.push(await request("ana@example.com"));
    for (const { status, json } of answers) expect({ status, json }).toEqual({ status: 200, json: { requested: true } });
  });

  it("answers before the email is sent, as in the Workers runtime", async () => {
    await signUp();
    outbox = [];
    let release = () => {};
    sendMail = async (message) => {
      await new Promise<void>((resolve) => (release = resolve));
      outbox.push(message);
    };
    const pending: Promise<unknown>[] = [];
    const context = { waitUntil: (work: Promise<unknown>) => pending.push(work), passThroughOnException() {} };
    const response = await app.request(
      "https://ciutatis.com/api/public/auth/password-reset",
      { method: "POST", headers: { "content-type": "application/json" }, body: '{"email":"ana@example.com"}' },
      env,
      context as unknown as ExecutionContext,
    );
    expect(response.status).toBe(200);
    expect(pending).toHaveLength(1);
    expect(outbox).toHaveLength(0);

    await vi.waitFor(() => {
      release();
      expect(outbox).toHaveLength(1);
    });
    await Promise.all(pending);
  });

  it("refuses the link of someone who became an operator after asking for it", async () => {
    const { json } = await signUp();
    await request("ana@example.com");
    await makeAdmin(json.user.id);
    expect((await confirm(linkToken("reset"))).json.code).toBe("invalid_link");
    expect((await signIn()).status).toBe(200);
  });

  it("does not accept a link twice, after an hour, or once another was used", async () => {
    await signUp();
    await request("ana@example.com");
    const older = linkToken("reset");
    await request("ana@example.com");
    const newer = linkToken("reset");
    expect((await confirm(newer)).status).toBe(200);
    expect((await confirm(newer)).json.code).toBe("invalid_link");
    expect((await confirm(older)).json.code).toBe("invalid_link");

    await request("ana@example.com");
    const late = linkToken("reset");
    vi.setSystemTime(START.getTime() + HOUR);
    expect((await confirm(late)).json.code).toBe("invalid_link");
  });

  it("does not use up the link when the new password is too short", async () => {
    await signUp();
    await request("ana@example.com");
    const token = linkToken("reset");
    expect((await confirm(token, "short")).json.code).toBe("weak_password");
    expect((await confirm(token)).status).toBe(200);
  });

  it("says so, for any address, when the site cannot send email", async () => {
    env.EMAIL = undefined;
    await signUp();
    for (const email of ["ana@example.com", "nobody@example.com"]) {
      const { status, json } = await request(email);
      expect([status, json.code]).toEqual([503, "email_unavailable"]);
    }
  });

  it("limits requests per address, whether or not it has an account", async () => {
    await signUp();
    for (const email of ["ana@example.com", "nobody@example.com"]) {
      const statuses = [];
      for (let i = 0; i < 4; i++) statuses.push((await request(email, `198.51.100.${i}`)).status);
      expect(statuses).toEqual([200, 200, 200, 429]);
    }
  });

  it("never builds the link from the request's host", async () => {
    await signUp();
    await app.request(
      "https://evil.example/api/public/auth/password-reset",
      { method: "POST", headers: { "content-type": "application/json", host: "evil.example" }, body: '{"email":"ana@example.com"}' },
      env,
    );
    expect(linkToken("reset")).toBeTruthy();
    expect(JSON.stringify(outbox)).not.toContain("evil.example");
  });
});

describe("attempt limits", () => {
  it("stops guessing one account from many connections, and opens again later", async () => {
    await signUp();
    for (let i = 0; i < 10; i++) expect((await signIn(undefined, "wrong", `198.51.100.${i}`)).status).toBe(400);

    const blocked = await signIn(undefined, PASSWORD, "198.51.100.99");
    expect([blocked.status, blocked.json.code]).toEqual([429, "rate_limited"]);
    expect(Number(blocked.headers.get("retry-after"))).toBe(15 * 60);

    vi.setSystemTime(START.getTime() + 15 * 60_000);
    expect((await signIn()).status).toBe(200);
  });

  it("counts one account's failures together on the citizens' and the operators' routes", async () => {
    await signUp();
    for (let i = 0; i < 5; i++) {
      expect((await signIn(undefined, "wrong", `198.51.100.${i}`)).status).toBe(400);
      expect((await operatorSignIn(" ANA@example.com", "wrong", `198.51.101.${i}`)).status).toBe(400);
    }

    const blocked = await operatorSignIn(undefined, PASSWORD, "198.51.100.99");
    expect(blocked.status).toBe(429);
    expect(blocked.json).toEqual({ error: "Too many attempts. Try again in 15 minutes.", code: "rate_limited" });
    expect(Number(blocked.headers.get("retry-after"))).toBe(15 * 60);
    expect((await signIn(undefined, PASSWORD, "198.51.100.98")).status).toBe(429);

    vi.setSystemTime(START.getTime() + 15 * 60_000);
    expect((await operatorSignIn()).status).toBe(200);
  });

  it("answers the operators' route the same for an unknown address", async () => {
    const statuses = [];
    for (let i = 0; i < 11; i++) statuses.push((await operatorSignIn("nobody@example.com", "wrong", `198.51.100.${i}`)).status);
    expect(statuses).toEqual([...Array(10).fill(400), 429]);
  });

  it("limits one connection on the operators' route", async () => {
    const statuses = [];
    for (let i = 0; i < 31; i++) statuses.push((await operatorSignIn(`p${i}@example.com`, "wrong")).status);
    expect(statuses.filter((status) => status === 429)).toHaveLength(1);
  });

  it("forgets the failed attempts after a good operator sign-in", async () => {
    await signUp();
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 9; i++) await operatorSignIn(undefined, "wrong", `198.51.100.${i}`);
      expect((await operatorSignIn(undefined, PASSWORD, "198.51.100.50")).status).toBe(200);
    }
  });

  it("forgets the failed attempts after a good sign-in", async () => {
    await signUp();
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 9; i++) await signIn(undefined, "wrong", `198.51.100.${i}`);
      expect((await signIn(undefined, PASSWORD, "198.51.100.50")).status).toBe(200);
    }
  });

  it("limits one connection across accounts", async () => {
    const statuses = [];
    for (let i = 0; i < 31; i++) statuses.push((await signIn(`p${i}@example.com`, "wrong")).status);
    expect(statuses.filter((status) => status === 429)).toHaveLength(1);
  });

  it("limits sign-ups per connection", async () => {
    // An address that is taken still counts, and costs no hashing.
    await signUp();
    for (let i = 0; i < 9; i++) expect((await signUp()).status).toBe(409);
    expect((await signUp()).status).toBe(429);
    expect((await signUp(undefined, {}, "198.51.100.7")).status).toBe(409);
  });

  it("limits verification emails per connection, across accounts", async () => {
    const statuses = [];
    for (let i = 0; i < 4; i++) {
      const { cookie } = await signUp(`p${i}@example.com`, {}, `198.51.100.${i}`);
      for (let j = 0; j < 3; j++) statuses.push((await call("POST", "/verify-email/send", { cookie, body: {} })).status);
    }
    expect(statuses).toEqual([...Array(10).fill(200), 429, 429]);
  });

  it("lets a connection try again after the window, also when sending is off", async () => {
    env.EMAIL = undefined;
    for (let i = 0; i < 10; i++) expect((await signUp(`p${i}@example.com`)).status).toBe(200);
    expect((await signUp("overflow@example.com")).status).toBe(429);
    vi.setSystemTime(START.getTime() + HOUR);
    expect((await signUp("later@example.com")).status).toBe(200);
  });

  it("stores neither the connection nor the email", async () => {
    await signIn("nobody@example.com", "wrong", "198.51.100.7");
    const storedKv = JSON.stringify([...kv.entries.entries()]);
    expect(storedKv).toContain("rate-limit");
    expect(storedKv).not.toMatch(/198\.51|nobody/);
    const storedDb = JSON.stringify(await db.select().from(authVerifications));
    expect(storedDb).not.toMatch(/198\.51|nobody/);
  });

  it("answers 429 with Retry-After when sign-up goes over the limit", async () => {
    for (let i = 0; i < 10; i++) expect((await signUp(`p${i}@example.com`)).status).toBe(200);
    const blocked = await signUp("overflow@example.com");
    expect(blocked.status).toBe(429);
    expect(blocked.json.code).toBe("rate_limited");
    expect(blocked.json.error).toMatch(/Too many attempts/);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(Number(blocked.headers.get("retry-after"))).toBeLessThanOrEqual(60 * 60);
  });

  it("falls back to D1 when KV refuses to write, and still answers 429", async () => {
    kv.put = async () => {
      throw new Error("KV daily limit");
    };
    for (let i = 0; i < 10; i++) expect((await signUp(`p${i}@example.com`)).status).toBe(200);
    const blocked = await signUp("overflow@example.com");
    expect(blocked.status).toBe(429);
    expect(blocked.json.code).toBe("rate_limited");
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    const stored = JSON.stringify(await db.select().from(authVerifications));
    expect(stored).toContain("rate-limit");
    expect(console.error).toHaveBeenCalledWith("[rate-limit] KV unavailable, falling back to D1", expect.anything());
  });

  it.each([
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
    ["2001:0db8:0001:0002::9", "2001:db8:1:2::/64"],
    ["2001:db8::1", "2001:db8:0:0::/64"],
    ["203.0.113.9", "203.0.113.9"],
    [undefined, "unknown"],
  ])("groups %s as %s", (ip, key) => {
    expect(connectionKey(ip)).toBe(key);
  });
});

describe("Turnstile", () => {
  const turnOn = (answer: unknown) => {
    env.TURNSTILE_SITE_KEY = "site-key";
    env.TURNSTILE_SECRET_KEY = "secret-key";
    const verify = vi.fn(async (_url: string, _init: RequestInit) => {
      if (answer instanceof Error) throw answer;
      return Response.json(answer);
    });
    vi.stubGlobal("fetch", verify);
    return verify;
  };
  const good = { success: true, hostname: "ciutatis.com", action: "citizen-sign-up" };

  it("is off without keys, and says so in the logs only on the public site", async () => {
    expect((await call("GET", "/config")).json).toEqual({ turnstileSiteKey: null, emailAvailable: true });
    await signUp();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("Turnstile is off"));

    vi.mocked(console.error).mockClear();
    env.PUBLIC_SITE_URL = "http://localhost:3000";
    await signUp("beto@example.com");
    expect(console.error).not.toHaveBeenCalled();
  });

  it("stays off the page with only the site key, and still lets a sign-up through", async () => {
    env.TURNSTILE_SITE_KEY = "site-key";
    expect((await call("GET", "/config")).json.turnstileSiteKey).toBeNull();
    expect((await signUp()).status).toBe(200);
  });

  it("requires a token when only the secret is set", async () => {
    env.TURNSTILE_SECRET_KEY = "secret-key";
    expect((await call("GET", "/config")).json.turnstileSiteKey).toBeNull();
    expect((await signUp()).status).toBe(403);
    expect(await db.select().from(authUsers)).toHaveLength(0);
  });

  it("keeps the sign-up rate limit when Turnstile is off", async () => {
    expect((await call("GET", "/config")).json.turnstileSiteKey).toBeNull();
    for (let i = 0; i < 10; i++) expect((await signUp(`p${i}@example.com`)).status).toBe(200);
    const blocked = await signUp("overflow@example.com");
    expect(blocked.status).toBe(429);
    expect(blocked.json.code).toBe("rate_limited");
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("accepts a good token and never exposes the secret", async () => {
    const verify = turnOn(good);
    expect((await signUp(undefined, { turnstileToken: "t" })).status).toBe(200);
    expect(JSON.parse(String(verify.mock.calls[0][1].body))).toMatchObject({ secret: "secret-key", response: "t" });
    expect((await call("GET", "/config")).json.turnstileSiteKey).toBe("site-key");
  });

  it.each([
    ["a failed check", { success: false }, "t", 403],
    ["another site's token", { ...good, hostname: "evil.example" }, "t", 403],
    ["another form's token", { ...good, action: "login" }, "t", 403],
    ["no token", good, undefined, 403],
    ["a check that does not answer", new Error("timeout"), "t", 503],
  ])("creates nothing with %s", async (_, answer, turnstileToken, status) => {
    turnOn(answer);
    expect((await signUp(undefined, { turnstileToken })).status).toBe(status);
    expect(await db.select().from(authUsers)).toHaveLength(0);
  });
});
