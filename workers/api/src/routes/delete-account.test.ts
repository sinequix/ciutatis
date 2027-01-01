// Deleting an account: what goes, what stays without the person, and what keeps the account where it is.
// Run: cd workers/api && pnpm exec vitest run src/routes/delete-account.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import {
  activityLog,
  agents,
  authAccounts,
  authSessions,
  authUsers,
  authVerifications,
  companies,
  companyMemberships,
  createDb,
  governments,
  issueComments,
  issues,
  joinRequests,
  publicContributions,
  publicRequests,
  publicRequestUpdates,
  type Db,
} from "@ciutatis/db-cloudflare";
import { createApp } from "../app.js";
import { WITHDRAWN_TEXT } from "../auth/account-deletion.js";
import { withoutContact } from "../lib/public-portal.js";
import { issueToken } from "../auth/one-time-tokens.js";
import { LIMITS } from "../auth/rate-limit.js";
import { enqueueHostedHeartbeatRun } from "../lib/hosted-heartbeats.js";
import type { Env } from "../lib/types.js";
import { createTestD1, createTestKV } from "../test-support/sqlite-d1.js";

// A request wakes the agent it is assigned to. Nothing here runs one.
vi.mock("../lib/hosted-heartbeats.js", async (original) => ({
  ...(await original<typeof import("../lib/hosted-heartbeats.js")>()),
  enqueueHostedHeartbeatRun: vi.fn(async () => null),
}));

const START = new Date("2026-12-31T12:00:00.000Z");
const SLUG = "tan-municipalidad-de-tandil";
const PASSWORD = "correct horse";
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);

type Stored = { body: string };

/** The bucket of the contributions. It can stop taking writes. */
function createTestR2() {
  const self = {
    objects: new Map<string, Stored>(),
    broken: false,
    async put(key: string, value: ArrayBuffer | ArrayBufferView | string) {
      if (self.broken) throw new Error("down");
      const body = typeof value === "string" ? value : new TextDecoder().decode(value as ArrayBuffer);
      self.objects.set(key, { body });
      return { key };
    },
    async get(key: string) {
      const stored = self.objects.get(key);
      return stored ? { key, text: async () => stored.body } : null;
    },
    async delete(key: string) {
      self.objects.delete(key);
    },
  };
  return self;
}

/** The worker of the economy panel, as the accounts reach it: it answers what the test says and keeps what it was asked. */
function createEconomy() {
  const self = {
    asked: [] as { url: string; method: string; cookie: string | null; origin: string | null; person: string | null; type: string | null }[],
    answer: () => Response.json({ left: true, subscriptions: 0, shares: 0 }),
    async fetch(request: Request) {
      self.asked.push({
        url: request.url,
        method: request.method,
        cookie: request.headers.get("cookie"),
        origin: request.headers.get("origin"),
        person: request.headers.get("x-ciutatis-person"),
        type: request.headers.get("content-type"),
      });
      return self.answer();
    },
  };
  return self;
}

let app: ReturnType<typeof createApp>;
let env: Env;
let db: Db;
let kv: ReturnType<typeof createTestKV>;
let r2: ReturnType<typeof createTestR2>;
let economy: ReturnType<typeof createEconomy>;
let companyId: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(enqueueHostedHeartbeatRun).mockClear();
  app = createApp();
  kv = createTestKV();
  r2 = createTestR2();
  economy = createEconomy();
  env = {
    DB: createTestD1(),
    CIUTATIS_SESSIONS: kv,
    ASSETS: r2,
    ECONOMY: economy,
    BETTER_AUTH_SECRET: "test-secret",
    DEPLOYMENT_MODE: "authenticated",
    PUBLIC_SITE_URL: "https://ciutatis.com",
    SUPERPARSER_URL: "",
  } as unknown as Env;
  db = createDb(env.DB);
  companyId = crypto.randomUUID();
  const governmentId = crypto.randomUUID();
  await db.insert(governments).values({
    id: governmentId,
    name: "Municipalidad de Tandil",
    countryCode: "AR",
    jurisdictionType: "municipality",
    status: "active",
    enrollmentStatus: "active",
    primaryInstitutionId: companyId,
  } as any);
  await db.insert(companies).values({ id: companyId, name: "Municipalidad de Tandil", issuePrefix: "TAN", governmentId } as any);
  await db.insert(agents).values({ companyId, name: "Mesa de entradas", adapterType: "cloudflare_workers_ai" } as any);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function call(method: "GET" | "POST", route: string, options: { body?: unknown; form?: FormData; cookie?: string; ip?: string } = {}) {
  const response = await app.request(
    `https://ciutatis.com/api/public${route}`,
    {
      method,
      headers: {
        ...(options.form ? {} : { "content-type": "application/json" }),
        "cf-connecting-ip": options.ip ?? "203.0.113.1",
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      body: options.form ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
    },
    env,
  );
  return {
    status: response.status,
    json: (await response.json().catch(() => null)) as any,
    setCookie: response.headers.get("set-cookie"),
    cookie: response.headers.get("set-cookie")?.split(";")[0],
  };
}

/** Ana, signed in. `id` is hers. */
async function ana(email = "ana@example.com") {
  const account = await call("POST", "/auth/sign-up", { body: { name: "Ana", email, password: PASSWORD } });
  expect(account.status).toBe(200);
  return { cookie: account.cookie!, id: account.json.user.id as string };
}

/** A request in the name of the account, with a follow-up, and the contact a person may have left on it. */
async function request(cookie: string, ip?: string) {
  const sent = await call("POST", "/requests", {
    cookie,
    ip,
    body: {
      institutionSlug: SLUG,
      submissionMode: "account",
      title: "Bache en la esquina",
      description: "Hay un bache grande frente a la escuela 12.",
      category: "infrastructure",
      locale: "es",
      sourcePath: `/es/portal/${SLUG}`,
    },
  });
  expect(sent.status).toBe(201);
  const publicId = sent.json.publicId as string;
  expect((await call("POST", `/requests/${publicId}/comments`, { cookie, body: { body: "Sigue igual esta semana." } })).status).toBe(201);
  const [row] = await db.select().from(publicRequests).where(eq(publicRequests.publicId, publicId));
  const [issue] = await db.select().from(issues).where(eq(issues.id, row.issueId));
  // As a request that came with a contact: the two lines go above the report, and the two columns say the same.
  await db.update(publicRequests).set({ contactName: "Ana Pérez", contactEmail: "ana@example.com" } as any).where(eq(publicRequests.id, row.id));
  await db
    .update(issues)
    .set({ description: issue.description!.replace("\n\n## Citizen report", "\n- Contact name: Ana Pérez\n- Contact email: ana@example.com\n\n## Citizen report") } as any)
    .where(eq(issues.id, issue.id));
  return { publicId, requestId: row.id, issueId: row.issueId };
}

/** A document sent for review: a row that names the person, and a manifest in the bucket that does too. */
async function contribution(cookie: string) {
  const form = new FormData();
  form.append("file", new File([PDF], "presupuesto-2026.pdf", { type: "application/pdf" }), "presupuesto-2026.pdf");
  form.append("title", "Presupuesto 2026");
  const sent = await call("POST", "/collaborate", { cookie, form });
  expect(sent.status).toBe(202);
  return sent.json.submissionId as string;
}

/**
 * Runs `action` once, right before the first statement whose SQL matches is sent to the database. It stays for the
 * rest of the test: each test gets a new database.
 */
function justBefore(matches: RegExp, action: () => Promise<unknown>) {
  const prepare = env.DB.prepare.bind(env.DB);
  let waiting = true;
  const first = async () => {
    if (!waiting) return;
    waiting = false;
    await action();
  };
  const held = (statement: any): any => ({
    ...statement,
    bind: (...values: unknown[]) => held(statement.bind(...values)),
    run: async () => (await first(), statement.run()),
    all: async () => (await first(), statement.all()),
    raw: async () => (await first(), statement.raw()),
  });
  env.DB.prepare = ((query: string) => (matches.test(query) ? held(prepare(query)) : prepare(query))) as typeof env.DB.prepare;
}

/** The statements of the largest batch the database got while `action` ran. */
async function largestBatch(action: () => Promise<unknown>) {
  const batch = env.DB.batch.bind(env.DB);
  let largest = 0;
  env.DB.batch = (async (statements: D1PreparedStatement[]) => {
    largest = Math.max(largest, statements.length);
    return batch(statements);
  }) as typeof env.DB.batch;
  try {
    await action();
  } finally {
    env.DB.batch = batch;
  }
  return largest;
}

const remove = (cookie: string | undefined, body: Record<string, unknown> = { password: PASSWORD }) => call("POST", "/auth/delete-account", { cookie, body });
const people = async () => (await db.select({ id: authUsers.id }).from(authUsers)).length;
const read = async (ids: { requestId: string; issueId: string }) => {
  const [row] = await db.select().from(publicRequests).where(eq(publicRequests.id, ids.requestId));
  const [issue] = await db.select().from(issues).where(eq(issues.id, ids.issueId));
  const comments = await db.select().from(issueComments).where(eq(issueComments.issueId, ids.issueId));
  const followUps = (await db.select().from(publicRequestUpdates).where(eq(publicRequestUpdates.publicRequestId, ids.requestId))).filter((update) => update.kind === "citizen_follow_up");
  return { row, issue, comments, followUps };
};

describe("deleting an account", () => {
  it("takes the person out of everything, and their requests and documents stay without them", async () => {
    const { cookie, id } = await ana();
    const ids = await request(cookie);
    const submissionId = await contribution(cookie);
    await issueToken(db, "citizen-verify-email", id);
    // A second browser of hers, and somebody else who stays as they are.
    const other = await call("POST", "/auth/sign-in", { body: { email: "ana@example.com", password: PASSWORD } });
    const beto = await call("POST", "/auth/sign-up", { body: { name: "Beto", email: "beto@example.com", password: PASSWORD } });
    const betoSent = await call("POST", "/requests", {
      cookie: beto.cookie,
      body: { institutionSlug: SLUG, submissionMode: "account", title: "Luz de la plaza", description: "No anda la luz de la plaza desde el lunes.", category: "infrastructure", locale: "es", sourcePath: `/es/portal/${SLUG}` },
      ip: "203.0.113.9",
    });
    expect(betoSent.status).toBe(201);
    const hers = (await db.select({ id: authSessions.id }).from(authSessions).where(eq(authSessions.userId, id))).map((session) => session.id);
    expect(hers.length).toBe(2);
    expect(hers.every((session) => kv.entries.has(session))).toBe(true);

    // What the page shows before it asks for the password.
    const before = await call("GET", "/auth/delete-account", { cookie });
    expect(before.status).toBe(200);
    expect(before.json).toEqual({ allowed: true, reason: null, requests: 1, openRequests: 1, contributions: 1 });

    const deleted = await remove(cookie);
    expect(deleted.status).toBe(200);
    expect(deleted.json).toEqual({ deleted: true });
    expect(deleted.setCookie).toMatch(/Max-Age=0/);

    // The other worker was asked first, as the person: with their cookie, from the site, saying who the page thinks it is.
    expect(economy.asked).toEqual([
      { url: "https://ciutatis.com/api/economy/me/leave", method: "POST", cookie, origin: "https://ciutatis.com", person: id, type: "application/json" },
    ]);

    // The account, its password, its sessions in both places and its links by email.
    expect(await db.select().from(authUsers).where(eq(authUsers.id, id))).toEqual([]);
    expect(await db.select().from(authAccounts).where(eq(authAccounts.userId, id))).toEqual([]);
    expect(await db.select().from(authSessions).where(eq(authSessions.userId, id))).toEqual([]);
    expect((await db.select().from(authVerifications)).filter((row) => row.identifier.includes(id))).toEqual([]);
    const left = await db.select({ id: authSessions.id }).from(authSessions);
    expect(left.length).toBe(1);
    expect(hers.some((session) => kv.entries.has(session))).toBe(false);
    expect(kv.entries.has(left[0].id)).toBe(true);
    expect((await call("GET", "/auth/session", { cookie })).json.user).toBeNull();
    expect((await call("GET", "/auth/session", { cookie: other.cookie })).json.user).toBeNull();
    expect((await call("POST", "/auth/sign-in", { body: { email: "ana@example.com", password: PASSWORD } })).status).toBe(400);

    // The request stays, with its text, and says nothing of who made it.
    const { row, issue, comments, followUps } = await read(ids);
    expect([row.ownerUserId, row.contactName, row.contactEmail]).toEqual([null, null, null]);
    expect(row.publicTitle).not.toBe(WITHDRAWN_TEXT);
    expect(issue.createdByUserId).toBeNull();
    expect(issue.title).toBe("Bache en la esquina");
    expect(issue.description).toContain("Hay un bache grande frente a la escuela 12.");
    expect(issue.description).not.toMatch(/Contact|Ana|example\.com/);
    expect(comments.map((comment) => [comment.authorUserId, comment.body])).toEqual([[null, "Sigue igual esta semana."]]);
    expect(followUps.map((update) => update.body)).toEqual(["Sigue igual esta semana."]);
    expect((await call("GET", `/requests/${ids.publicId}`)).status).toBe(200);
    // The institution reads in the history of the request why nobody answers there any more.
    const logged = (await db.select().from(activityLog)).filter((entry) => entry.action === "issue.requester_account_deleted");
    expect(logged.map((entry) => [entry.actorType, entry.actorId, entry.entityId, entry.details])).toEqual([["system", "account-deletion", ids.issueId, { source: "public_portal", textWithdrawn: false }]]);

    // The document stays for review. The row that said who sent it is gone, and the manifest does not say it either.
    expect(await db.select().from(publicContributions)).toEqual([]);
    expect(r2.objects.has(`collaborate/pending/${submissionId}/document.pdf`)).toBe(true);
    const manifest = JSON.parse(r2.objects.get(`collaborate/pending/${submissionId}/manifest.json`)!.body);
    expect(manifest.actorUserId).toBeUndefined();
    expect(manifest.filename).toBe("presupuesto-2026.pdf");
    expect(JSON.stringify([...r2.objects.values()])).not.toContain(id);

    // Beto is where he was.
    expect((await call("GET", "/auth/session", { cookie: beto.cookie })).json.user.email).toBe("beto@example.com");
    const [his] = await db.select().from(publicRequests).where(eq(publicRequests.publicId, betoSent.json.publicId));
    expect(his.ownerUserId).toBe(beto.json.user.id);
    expect(his.publicTitle).not.toBe(WITHDRAWN_TEXT);
  });

  it("does not write over what the institution changed in a request while the account was going", async () => {
    const { cookie } = await ana();
    const sent = await call("POST", "/requests", {
      cookie,
      body: { institutionSlug: SLUG, submissionMode: "account", title: "Semáforo apagado", description: "El semáforo de la avenida no anda.", category: "infrastructure", locale: "es", sourcePath: `/es/portal/${SLUG}` },
    });
    expect(sent.status).toBe(201);
    const [row] = await db.select().from(publicRequests).where(eq(publicRequests.publicId, sent.json.publicId));
    // An operator saves an edit after the deletion read the request and before it writes: the moment the batch starts.
    const batch = env.DB.batch.bind(env.DB);
    env.DB.batch = (async (statements: D1PreparedStatement[]) => {
      await env.DB.prepare("UPDATE issues SET description = description || ?1 WHERE id = ?2").bind("\n\nNota de la mesa de entradas.", row.issueId).run();
      return batch(statements);
    }) as typeof env.DB.batch;

    expect((await remove(cookie)).status).toBe(200);

    const [issue] = await db.select().from(issues).where(eq(issues.id, row.issueId));
    expect(issue.createdByUserId).toBeNull();
    expect(issue.description).toContain("Nota de la mesa de entradas.");
  });

  it.each([false, true])("un-names a request sent after the deletion read the others and before it wrote (text withdrawn: %s)", async (withdrawText) => {
    const { cookie } = await ana();
    const read_ = await request(cookie);
    // The person sends another request from a second tab: it lands when the deletion already knows which ones are theirs.
    let late: Awaited<ReturnType<typeof request>> | undefined;
    const batch = env.DB.batch.bind(env.DB);
    env.DB.batch = (async (statements: D1PreparedStatement[]) => {
      if (!late) late = await request(cookie, "203.0.113.7");
      return batch(statements);
    }) as typeof env.DB.batch;

    expect((await remove(cookie, { password: PASSWORD, withdrawText })).status).toBe(200);

    expect(await people()).toBe(0);
    for (const ids of [read_, late!]) {
      const { row, issue, comments } = await read(ids);
      expect([row.ownerUserId, row.contactName, row.contactEmail, issue.createdByUserId]).toEqual([null, null, null, null]);
      expect(issue.description).not.toMatch(/Contact|Ana|example\.com/);
      expect([row.publicTitle === WITHDRAWN_TEXT, issue.title === WITHDRAWN_TEXT, issue.description!.includes("Hay un bache")]).toEqual([withdrawText, withdrawText, !withdrawText]);
      expect(comments.map((comment) => [comment.authorUserId, comment.body])).toEqual([[null, withdrawText ? WITHDRAWN_TEXT : "Sigue igual esta semana."]]);
    }
    // The institution reads why nobody answers in the history of both.
    const logged = (await db.select().from(activityLog)).filter((entry) => entry.action === "issue.requester_account_deleted");
    expect(logged.map((entry) => entry.entityId).sort()).toEqual([read_.issueId, late!.issueId].sort());
    expect(logged.every((entry) => entry.id && entry.actorId === "account-deletion" && (entry.details as any).textWithdrawn === withdrawText)).toBe(true);
  });

  it.each([
    ["before either of its rows was written", /^insert into "issues"/i],
    ["between its two rows", /^insert into "public_requests"/i],
  ])("un-names a request that was on its way when the account went: %s", async (_when, statement) => {
    const { cookie, id } = await ana();
    // The request was let in as Ana. Her account goes while it is being written.
    justBefore(statement, async () => expect((await remove(cookie)).status).toBe(200));

    const sent = await call("POST", "/requests", {
      cookie,
      body: {
        institutionSlug: SLUG,
        submissionMode: "account",
        title: "Bache en la esquina",
        description: "Hay un bache grande frente a la escuela 12.",
        category: "infrastructure",
        locale: "es",
        sourcePath: `/es/portal/${SLUG}`,
        contactName: "Ana Pérez",
        contactEmail: "ana@example.com",
      },
    });

    expect(sent.status).toBe(201);
    expect(await people()).toBe(0);
    const [row] = await db.select().from(publicRequests).where(eq(publicRequests.publicId, sent.json.publicId));
    const [issue] = await db.select().from(issues).where(eq(issues.id, row.issueId));
    expect([row.ownerUserId, row.contactName, row.contactEmail, issue.createdByUserId]).toEqual([null, null, null, null]);
    expect(issue.description).toContain("Hay un bache grande frente a la escuela 12.");
    expect(issue.description).not.toMatch(/Contact|Ana|example\.com/);
    expect(JSON.stringify([row, issue])).not.toContain(id);
    const logged = (await db.select().from(activityLog)).filter((entry) => entry.action === "issue.requester_account_deleted");
    expect(logged.map((entry) => entry.entityId)).toEqual([row.issueId]);
  });

  it("leaves a request alone when the deletion already found it, and does not put its text back", async () => {
    const { cookie } = await ana();
    // Both rows of the request are in. The account goes, text and all, right before the request looks for it.
    justBefore(/^select "id" from "user" where "user"\."id" = \?$/i, async () => expect((await remove(cookie, { password: PASSWORD, withdrawText: true })).status).toBe(200));

    const sent = await call("POST", "/requests", {
      cookie,
      body: { institutionSlug: SLUG, submissionMode: "account", title: "Bache en la esquina", description: "Hay un bache grande frente a la escuela 12.", category: "infrastructure", locale: "es", sourcePath: `/es/portal/${SLUG}`, contactName: "Ana Pérez", contactEmail: "ana@example.com" },
    });

    expect(sent.status).toBe(201);
    expect(await people()).toBe(0);
    const [row] = await db.select().from(publicRequests).where(eq(publicRequests.publicId, sent.json.publicId));
    const [issue] = await db.select().from(issues).where(eq(issues.id, row.issueId));
    expect([row.ownerUserId, row.contactName, row.publicTitle, issue.createdByUserId, issue.title]).toEqual([null, null, WITHDRAWN_TEXT, null, WITHDRAWN_TEXT]);
    expect(issue.description).toContain(`## Citizen report\n\n${WITHDRAWN_TEXT}`);
    expect(issue.description).not.toMatch(/bache|Contact|Ana/);
    const logged = (await db.select().from(activityLog)).filter((entry) => entry.action === "issue.requester_account_deleted");
    expect(logged.map((entry) => [entry.entityId, entry.details])).toEqual([[row.issueId, { source: "public_portal", textWithdrawn: true }]]);
  });

  it("does not take for deleted the owner that a worker without sign-in gives every request", async () => {
    // Without sign-in the worker acts for one owner that has no row among the accounts.
    env.DEPLOYMENT_MODE = "local_trusted";

    const sent = await call("POST", "/requests", {
      body: { institutionSlug: SLUG, submissionMode: "account", title: "Luz de la plaza", description: "No anda la luz de la plaza.", category: "infrastructure", locale: "es", sourcePath: `/es/portal/${SLUG}` },
    });

    expect(sent.status).toBe(201);
    const [row] = await db.select().from(publicRequests).where(eq(publicRequests.publicId, sent.json.publicId));
    const [issue] = await db.select().from(issues).where(eq(issues.id, row.issueId));
    expect([row.ownerUserId, issue.createdByUserId]).toEqual(["local-board", "local-board"]);
    expect((await db.select().from(activityLog)).filter((entry) => entry.action === "issue.requester_account_deleted")).toEqual([]);
  });

  it("sends the database one batch that does not grow with the requests, and one statement a request when their text goes", async () => {
    const send = async (cookie: string, ip: string) => {
      const sent = await call("POST", "/requests", {
        cookie,
        ip,
        body: { institutionSlug: SLUG, submissionMode: "account", title: "Luz de la plaza", description: "No anda la luz de la plaza.", category: "infrastructure", locale: "es", sourcePath: `/es/portal/${SLUG}` },
      });
      expect(sent.status).toBe(201);
    };
    const sizes: number[] = [];
    for (const [email, requests, withdrawText] of [
      ["a@example.com", 0, false],
      ["b@example.com", 4, false],
      ["c@example.com", 0, true],
      ["d@example.com", 4, true],
    ] as const) {
      const { cookie } = await ana(email);
      for (let sent = 0; sent < requests; sent += 1) await send(cookie, `198.51.100.${sizes.length}`);
      sizes.push(await largestBatch(async () => expect((await remove(cookie, { password: PASSWORD, withdrawText })).status).toBe(200)));
    }

    const [none, four, noneWithdrawn, fourWithdrawn] = sizes;
    expect(four).toBe(none);
    expect(fourWithdrawn).toBe(noneWithdrawn + 4);
    expect(await people()).toBe(0);
    expect((await db.select().from(activityLog)).filter((entry) => entry.action === "issue.requester_account_deleted").length).toBe(8);
  });

  it("takes the text of the requests too when the person asks for it, in what the institution reads and in what everybody reads", async () => {
    const { cookie } = await ana();
    const ids = await request(cookie);

    expect((await remove(cookie, { password: PASSWORD, withdrawText: true })).status).toBe(200);

    const { row, issue, comments, followUps } = await read(ids);
    expect([row.publicTitle, row.publicSummary, row.publicDescription]).toEqual([WITHDRAWN_TEXT, WITHDRAWN_TEXT, WITHDRAWN_TEXT]);
    expect(issue.title).toBe(WITHDRAWN_TEXT);
    expect(issue.description).toContain(`## Citizen report\n\n${WITHDRAWN_TEXT}`);
    expect(issue.description).toContain("- Category: infrastructure");
    expect(issue.description).not.toMatch(/bache|Contact|Ana/);
    expect(comments.map((comment) => comment.body)).toEqual([WITHDRAWN_TEXT]);
    expect(followUps.map((update) => update.body)).toEqual([WITHDRAWN_TEXT]);
    const shown = await call("GET", `/requests/${ids.publicId}`);
    expect(shown.status).toBe(200);
    expect(JSON.stringify(shown.json)).not.toMatch(/bache|Sigue igual/i);
    const [logged] = (await db.select().from(activityLog)).filter((entry) => entry.action === "issue.requester_account_deleted");
    expect(logged.details).toEqual({ source: "public_portal", textWithdrawn: true });
  });

  it("changes nothing with a wrong password, for somebody with a role, or while the other worker does not say yes", async () => {
    const { cookie, id } = await ana();
    const ids = await request(cookie);
    const submissionId = await contribution(cookie);
    const untouched = async () => {
      expect(await people()).toBe(1);
      const { row, issue, comments } = await read(ids);
      expect([row.ownerUserId, row.contactName, issue.createdByUserId, comments[0].authorUserId]).toEqual([id, "Ana Pérez", id, id]);
      expect(issue.description).toContain("- Contact name: Ana Pérez");
      expect((await db.select().from(publicContributions)).length).toBe(1);
      expect(JSON.parse(r2.objects.get(`collaborate/pending/${submissionId}/manifest.json`)!.body).actorUserId).toBe(id);
      expect((await call("GET", "/auth/session", { cookie })).json.user.id).toBe(id);
    };

    // Nobody signed in, and a body without a password.
    expect((await call("GET", "/auth/delete-account")).status).toBe(401);
    expect((await remove(undefined)).json.code).toBe("signed_out");
    expect((await remove(cookie, {})).json.code).toBe("required");

    const wrong = await remove(cookie, { password: "not the password" });
    expect([wrong.status, wrong.json.code]).toEqual([400, "invalid_credentials"]);
    expect(economy.asked).toEqual([]);
    await untouched();

    // The other worker: not bound, not answering, and saying that a subscription is still open.
    const bound = env.ECONOMY;
    env.ECONOMY = undefined;
    expect([(await remove(cookie)).status, (await remove(cookie)).json.code]).toEqual([503, "economy_unavailable"]);
    env.ECONOMY = bound;
    economy.answer = () => Response.json({ error: "internal error" }, { status: 500 });
    expect((await remove(cookie)).json.code).toBe("economy_unavailable");
    economy.answer = () => {
      throw new Error("unreachable");
    };
    expect((await remove(cookie)).status).toBe(503);
    economy.answer = () => Response.json({ reason: "subscription-open" }, { status: 409 });
    const open = await remove(cookie);
    expect([open.status, open.json.code]).toEqual([409, "subscription_open"]);
    economy.answer = () => Response.json({ reason: "payment-confirming" }, { status: 409 });
    expect((await remove(cookie)).json.code).toBe("payment_confirming");
    await untouched();

    // The bucket does not take the manifest without the person: the account waits.
    economy.answer = () => Response.json({ left: true });
    r2.broken = true;
    const stuck = await remove(cookie);
    expect([stuck.status, stuck.json.code]).toEqual([503, "storage_unavailable"]);
    r2.broken = false;
    await untouched();

    // Somebody with a membership in an institution goes through whoever administers it. The other worker is not asked.
    await db.insert(companyMemberships).values({ companyId, principalType: "user", principalId: id, status: "active" } as any);
    const asked = economy.asked.length;
    const before = await call("GET", "/auth/delete-account", { cookie });
    expect(before.json).toMatchObject({ allowed: false, reason: "operator" });
    const refused = await remove(cookie);
    expect([refused.status, refused.json.code]).toEqual([409, "needs_admin"]);
    expect(economy.asked.length).toBe(asked);
    await untouched();
  });

  it("keeps the account, and the name on its requests, when a subscription opened after the other worker said yes", async () => {
    const { cookie, id } = await ana();
    const ids = await request(cookie);
    await env.DB.prepare(
      `INSERT INTO account_subscriptions (id, user_id, provider, provider_subscription_id, status, test, created_at, updated_at)
       VALUES ('row_1', ?1, 'rebill', 'sub_1', 'active', 1, '2026-12-31', '2026-12-31')`,
    )
      .bind(id)
      .run();

    const kept = await remove(cookie, { password: PASSWORD, withdrawText: true });

    expect([kept.status, kept.json.code]).toEqual([409, "subscription_open"]);
    expect(await people()).toBe(1);
    const { row, issue, comments } = await read(ids);
    expect([row.ownerUserId, row.contactName, row.publicTitle === WITHDRAWN_TEXT]).toEqual([id, "Ana Pérez", false]);
    expect([issue.createdByUserId, issue.title, comments[0].body]).toEqual([id, "Bache en la esquina", "Sigue igual esta semana."]);
    expect((await call("GET", "/auth/session", { cookie })).json.user.id).toBe(id);
    expect((await db.select().from(activityLog)).filter((entry) => entry.action === "issue.requester_account_deleted")).toEqual([]);
  });

  it("forgets who asked to join an institution, and counts the tries at the password", async () => {
    const { cookie, id } = await ana();
    const inviteId = crypto.randomUUID();
    await env.DB.prepare(`INSERT INTO invites (id, company_id, invite_type, token_hash, allowed_join_types, expires_at, created_at, updated_at) VALUES (?1, ?2, 'company_join', 'hash', 'both', '2027-01-31', '2026-12-31', '2026-12-31')`)
      .bind(inviteId, companyId)
      .run();
    await db.insert(joinRequests).values({ inviteId, companyId, requestType: "human", requestIp: "203.0.113.1", requestingUserId: id, requestEmailSnapshot: "ana@example.com" } as any);

    for (let tries = 0; tries < LIMITS.deleteAccountByAccount.max; tries += 1) {
      // From a different connection each time: it is the account that is counted.
      expect((await call("POST", "/auth/delete-account", { cookie, body: { password: "no" }, ip: `198.51.100.${tries}` })).status).toBe(400);
    }
    expect((await call("POST", "/auth/delete-account", { cookie, body: { password: PASSWORD }, ip: "198.51.100.200" })).status).toBe(429);
    expect(await people()).toBe(1);

    vi.setSystemTime(new Date(START.getTime() + LIMITS.deleteAccountByAccount.windowSeconds * 1000 + 1000));
    expect((await remove(cookie)).status).toBe(200);
    const [asked] = await db.select().from(joinRequests);
    expect([asked.requestingUserId, asked.requestEmailSnapshot]).toEqual([null, null]);
  });
});

describe("the description of a request without its contact", () => {
  it("loses the two lines above the report, and nothing a person wrote in it", () => {
    const report = "Vivo al lado.\n- Contact name: lo que alguien escribió\n- Contact email: en su pedido";
    const head = "Public civic portal submission\n\n- Submission mode: account\n- Locale: es";
    expect(withoutContact(`${head}\n- Contact name: Ana Pérez\n- Contact email: ana@example.com\n\n## Citizen report\n\n${report}`)).toBe(`${head}\n\n## Citizen report\n\n${report}`);
    expect(withoutContact(`${head}\n\n## Citizen report\n\n${report}`)).toBe(`${head}\n\n## Citizen report\n\n${report}`);
  });
});
