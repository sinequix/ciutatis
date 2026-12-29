// Sending a public request: what it creates, what it publishes, who may send it and how many times.
// Run: cd workers/api && pnpm exec vitest run src/routes/public-portal.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { redactPublicPlace, redactPublicText } from "@ciutatis/civic-shared";
import { agents, agentWakeupRequests, companies, createDb, governments, heartbeatRuns, issueComments, issues, publicRequests, type Db } from "@ciutatis/db-cloudflare";
import { createApp } from "../app.js";
import { LIMITS } from "../auth/rate-limit.js";
import { enqueueHostedHeartbeatRun } from "../lib/hosted-heartbeats.js";
import type { Env } from "../lib/types.js";
import { createTestD1, createTestKV } from "../test-support/sqlite-d1.js";

// A request wakes the agent it is assigned to. Here the wake-up is only counted.
vi.mock("../lib/hosted-heartbeats.js", async (original) => ({
  ...(await original<typeof import("../lib/hosted-heartbeats.js")>()),
  enqueueHostedHeartbeatRun: vi.fn(async () => null),
}));

const START = new Date("2026-12-23T12:00:00.000Z");
const SLUG = "tan-municipalidad-de-tandil";
const MAX = LIMITS.publicRequestByConnection.max;

let app: ReturnType<typeof createApp>;
let env: Env;
let db: Db;
let companyId: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(enqueueHostedHeartbeatRun).mockClear();
  app = createApp();
  env = {
    DB: createTestD1(),
    CIUTATIS_SESSIONS: createTestKV(),
    BETTER_AUTH_SECRET: "test-secret",
    DEPLOYMENT_MODE: "authenticated",
    PUBLIC_SITE_URL: "https://ciutatis.com",
    // The worker only wakes an agent that runs on Workers AI, and only while Workers AI is on.
    CLOUDFLARE_WORKERS_AI_ENABLED: "true",
  } as unknown as Env;
  db = createDb(env.DB);
  // As the route that creates an institution leaves it: with the government its activity is logged under.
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

/** The work each request asked the worker to finish after it answered. */
let keptAlive: Promise<unknown>[] = [];
beforeEach(() => {
  keptAlive = [];
});

/** `raw` is a body sent as it is, for one that is not JSON. */
async function call(method: "GET" | "POST", route: string, options: { body?: unknown; raw?: string; cookie?: string; ip?: string } = {}) {
  const response = await app.request(
    `https://ciutatis.com/api/public${route}`,
    {
      method,
      headers: {
        "content-type": "application/json",
        "cf-connecting-ip": options.ip ?? "203.0.113.1",
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      body: options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
    },
    env,
    { waitUntil: (work: Promise<unknown>) => void keptAlive.push(work), passThroughOnException() {} } as unknown as ExecutionContext,
  );
  return {
    status: response.status,
    headers: response.headers,
    json: (await response.json()) as any,
    cookie: response.headers.get("set-cookie")?.split(";")[0],
  };
}

const anonymous = (over: Record<string, unknown> = {}) => ({
  institutionSlug: SLUG,
  submissionMode: "anonymous",
  title: "Bache en la esquina",
  description: "Hay un bache grande frente a la escuela 12.",
  category: "infrastructure",
  locale: "es",
  sourcePath: `/es/portal/${SLUG}`,
  ...over,
});

const send = (over: Record<string, unknown> = {}, options: { cookie?: string; ip?: string } = {}) =>
  call("POST", "/requests", { body: anonymous(over), ...options });

const countIssues = async () => (await db.select().from(issues)).length;

describe("sending a public request", () => {
  it("an anonymous request opens an issue for an agent of the institution and is listed in its portal", async () => {
    const sent = await send();
    expect(sent.status).toBe(201);
    expect(sent.json.publicId).toBeTruthy();
    expect(sent.json.identifier).toBe("TAN-1");
    expect(sent.json.recoveryToken).toBeNull();

    const [issue] = await db.select().from(issues);
    expect(issue.companyId).toBe(companyId);
    expect(issue.assigneeAgentId).toBeTruthy();
    expect(enqueueHostedHeartbeatRun).toHaveBeenCalledTimes(1);
    // The worker stops what is still running once it has answered, unless it was asked to keep it:
    // waking the agent is handed over, not left running on its own.
    expect(keptAlive).toHaveLength(1);
    expect(keptAlive[0]).toBeInstanceOf(Promise);

    const listed = await call("GET", `/requests?institutionSlug=${SLUG}`);
    expect(listed.json).toHaveLength(1);
    expect(listed.json[0]).toMatchObject({ publicId: sent.json.publicId, publicTitle: "Bache en la esquina", category: "infrastructure", publicStatus: "triage" });
  });

  it("the institution receives the text as it was written, and the portal a copy without contact data", async () => {
    const sent = await send({ description: "Llamen al 2494 555 123 o a vecina@example.com por el bache de la esquina." });
    expect(sent.status).toBe(201);

    const [issue] = await db.select().from(issues);
    expect(issue.description).toContain("vecina@example.com");

    const detail = await call("GET", `/requests/${sent.json.publicId}`);
    expect(detail.json.publicDescription).not.toContain("vecina@example.com");
    expect(detail.json.publicDescription).not.toContain("555 123");
    expect(detail.json.piiDetected).toBe(true);
  });

  it("the copy for the portal loses a name that opens a sentence and an address written the way it is written here", () => {
    const published = (text: string) => redactPublicText(text).text;
    // A sentence begins with a capital letter: "Me llamo", "Soy", "My name is".
    expect(published("Me llamo Ana Prueba y vivo en la zona.")).toBe("[identity removed] y vivo en la zona.");
    expect(published("Hola, me llamo Ana Prueba.")).toBe("Hola, [identity removed].");
    expect(published("Soy Juan Pérez, vecino del barrio.")).toBe("[identity removed], vecino del barrio.");
    expect(published("My name is John Smith.")).toBe("[identity removed].");
    // Street first, number last.
    expect(published("El bache está en Calle Mitre 450, frente a la escuela.")).toBe("El bache está en [address removed], frente a la escuela.");
    expect(published("Vivo en Av. 9 de Julio 1234.")).toBe("Vivo en [address removed].");
    expect(published("Pasa en avenida san martín 300 todos los días.")).toBe("Pasa en [address removed] todos los días.");
    expect(published("Queda en Pasaje Los Aromos 12")).toBe("Queda en [address removed]");
    // Number first still goes.
    expect(published("It is at 742 Evergreen Avenue, second floor.")).toBe("It is at [address removed], second floor.");
    // A street that is only named, or a year after it, is not an address.
    expect(published("La avenida está rota desde 2024 y nadie la arregla.")).toBe("La avenida está rota desde 2024 y nadie la arregla.");
    expect(published("La calle principal no tiene luz.")).toBe("La calle principal no tiene luz.");
    expect(published("La calle lleva 3 meses rota.")).toBe("La calle lleva 3 meses rota.");
    expect(published("La avenida necesita 2 semáforos.")).toBe("La avenida necesita 2 semáforos.");
    expect(published("La calle tiene 15 baches.")).toBe("La calle tiene 15 baches.");
    expect(published("El bache está ahí desde 2024 y la avenida está rota.")).toBe("El bache está ahí desde 2024 y la avenida está rota.");
    // Number first in Spanish is "al 450 de la calle Mitre".
    expect(published("Vivo al 450 de la calle Mitre.")).toBe("Vivo al [address removed].");
    expect(published("Soy vecino de la plaza desde hace años.")).toBe("Soy vecino de la plaza desde hace años.");
  });

  it("the place that is published keeps a street address and loses an email, a phone number and a link", async () => {
    const sent = await send({ locationLabel: "Calle Mitre 450, llamar al 2494 555 123 o a vecina@example.com" });
    expect(sent.status).toBe(201);

    // The place is where the problem is: an address there is the point of it. Contact data is not.
    const listed = await call("GET", `/requests?institutionSlug=${SLUG}`);
    expect(listed.json[0].locationLabel).toBe("Calle Mitre 450, llamar al [phone removed] o a [email removed]");
    const detail = await call("GET", `/requests/${sent.json.publicId}`);
    expect(detail.json.locationLabel).toBe("Calle Mitre 450, llamar al [phone removed] o a [email removed]");
    expect(detail.json.piiDetected).toBe(true);

    // The institution reads the place as it was written.
    const [issue] = await db.select().from(issues);
    expect(issue.description).toContain("Calle Mitre 450, llamar al 2494 555 123 o a vecina@example.com");

    const place = (text: string) => redactPublicPlace(text);
    expect(place("Av. 9 de Julio 1234, esquina Belgrano")).toEqual({ text: "Av. 9 de Julio 1234, esquina Belgrano", piiDetected: false });
    expect(place("Plaza central, barrio Centro")).toEqual({ text: "Plaza central, barrio Centro", piiDetected: false });
    expect(place("Ruta 226 km 162")).toEqual({ text: "Ruta 226 km 162", piiDetected: false });
    expect(place("Ver https://example.com/mapa")).toEqual({ text: "Ver [link removed]", piiDetected: true });
    expect(place("  ")).toEqual({ text: "", piiDetected: false });
  });

  it("a request without a place has none", async () => {
    const sent = await send();
    const detail = await call("GET", `/requests/${sent.json.publicId}`);
    expect(detail.json.locationLabel).toBeNull();
    expect(detail.json.piiDetected).toBe(false);
    expect(detail.json.updates.length).toBeGreaterThan(0);
    expect(detail.json.timeline.map((event: { kind: string }) => event.kind)).toEqual(["received", "triage"]);
    expect(detail.json.metrics.elapsedMs).toBe(0);
    expect(detail.json.metrics.firstResponseMs).toBeNull();
    expect(detail.json.metrics.resolvedMs).toBeNull();
  });

  it("a follow-up on a request also hands the wake of the agent to the worker", async () => {
    const account = await call("POST", "/auth/sign-up", { body: { name: "Ana", email: "ana@example.com", password: "correct horse" } });
    const sent = await send({ submissionMode: "account" }, { cookie: account.cookie });
    expect(sent.status).toBe(201);
    // Signing up keeps work alive too: only what the follow-up adds is counted.
    const before = keptAlive.length;

    const followUp = await call("POST", `/requests/${sent.json.publicId}/comments`, { body: { body: "Sigue igual esta semana." }, cookie: account.cookie });
    expect(followUp.status).toBe(201);
    expect(enqueueHostedHeartbeatRun).toHaveBeenCalledTimes(2);
    expect(keptAlive).toHaveLength(before + 1);
  });

  it("an anonymous request cannot carry a name or an email", async () => {
    expect((await send({ contactName: "Ana" })).status).toBe(400);
    expect((await send({ contactEmail: "ana@example.com" })).status).toBe(400);
    expect(await countIssues()).toBe(0);
  });

  it("a request that is not well formed is refused and creates nothing", async () => {
    for (const over of [{ title: "abc" }, { description: "corto" }, { category: "weather" }, { sourcePath: "es/portal" }, { institutionSlug: null }]) {
      expect((await send(over)).status, JSON.stringify(over)).toBe(400);
    }
    expect(await countIssues()).toBe(0);
    expect(enqueueHostedHeartbeatRun).not.toHaveBeenCalled();
  });

  it("a body that is not JSON is refused as one that is not well formed, for a request and for a follow-up", async () => {
    for (const raw of ["{not json", ""]) {
      expect((await call("POST", "/requests", { raw })).status, JSON.stringify(raw)).toBe(400);
    }
    expect(await countIssues()).toBe(0);

    const sent = await send();
    for (const raw of ["{not json", ""]) {
      expect((await call("POST", `/requests/${sent.json.publicId}/comments`, { raw })).status, JSON.stringify(raw)).toBe(400);
    }
    expect(await db.select().from(issueComments)).toHaveLength(0);
  });

  it("a request for an institution that is not there is a 404", async () => {
    const sent = await send({ institutionSlug: "no-such-institution" });
    expect(sent.status).toBe(404);
    expect(await countIssues()).toBe(0);
  });

  it("an institution without an agent to take the request answers 409 and keeps nothing", async () => {
    await db.delete(agents);
    const sent = await send();
    expect(sent.status).toBe(409);
    expect(await countIssues()).toBe(0);
    expect(await db.select().from(publicRequests)).toHaveLength(0);
  });

  it("with Workers AI off an institution without an agent still takes the request for a person", async () => {
    env.CLOUDFLARE_WORKERS_AI_ENABLED = "false";
    await db.delete(agents);
    const sent = await send();
    expect(sent.status).toBe(201);
    expect(sent.json.publicId).toBeTruthy();
    expect(enqueueHostedHeartbeatRun).not.toHaveBeenCalled();
  });

  it("a request in the name of an account needs its session, and then belongs to it", async () => {
    const refused = await send({ submissionMode: "account" });
    expect(refused.status).toBe(403);
    expect(await countIssues()).toBe(0);

    const account = await call("POST", "/auth/sign-up", { body: { name: "Ana", email: "ana@example.com", password: "correct horse" } });
    expect(account.cookie).toBeTruthy();
    const sent = await send({ submissionMode: "account" }, { cookie: account.cookie });
    expect(sent.status).toBe(201);

    const [row] = await db.select().from(publicRequests);
    expect(row.ownerUserId).toBeTruthy();
    const mine = await call("GET", "/me/requests", { cookie: account.cookie });
    expect(mine.status).toBe(200);
    expect(JSON.stringify(mine.json)).toContain(sent.json.publicId);
  });
});

describe("how many requests a connection may send", () => {
  it(`the request after the ${MAX}th in an hour is refused with the time to wait, and creates nothing`, async () => {
    for (let index = 0; index < MAX; index += 1) expect((await send()).status, `request ${index + 1}`).toBe(201);

    const over = await send();
    expect(over.status).toBe(429);
    expect(over.json.code).toBe("rate_limited");
    expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(Number(over.headers.get("retry-after"))).toBeLessThanOrEqual(LIMITS.publicRequestByConnection.windowSeconds);
    expect(await countIssues()).toBe(MAX);
    expect(enqueueHostedHeartbeatRun).toHaveBeenCalledTimes(MAX);
  });

  it("another connection is not held back by it, and the first one may send again after the hour", async () => {
    for (let index = 0; index < MAX; index += 1) await send();
    expect((await send()).status).toBe(429);

    expect((await send({}, { ip: "198.51.100.7" })).status).toBe(201);

    vi.setSystemTime(new Date(START.getTime() + (LIMITS.publicRequestByConnection.windowSeconds + 1) * 1_000));
    expect((await send()).status).toBe(201);
  });

  it("a request that is refused for its form does not use up an attempt", async () => {
    for (let index = 0; index < MAX + 3; index += 1) expect((await send({ title: "abc" })).status).toBe(400);
    expect((await send()).status).toBe(201);
  });

  it("a signed-in person is counted by the connection too", async () => {
    const account = await call("POST", "/auth/sign-up", { body: { name: "Ana", email: "ana@example.com", password: "correct horse" } });
    for (let index = 0; index < MAX; index += 1) {
      expect((await send({ submissionMode: "account" }, { cookie: account.cookie })).status).toBe(201);
    }
    expect((await send({ submissionMode: "account" }, { cookie: account.cookie })).status).toBe(429);
  });
});

describe("how many follow-ups a connection may send", () => {
  const limit = () => LIMITS.publicCommentByConnection;
  const followUp = (publicId: string, options: { body?: unknown; cookie?: string; ip?: string } = {}) =>
    call("POST", `/requests/${publicId}/comments`, { body: { body: "Sigue igual esta semana." }, ...options });

  /** A request sent as an account: the only kind this page sends that takes a follow-up. */
  async function requestOfAnAccount() {
    const account = await call("POST", "/auth/sign-up", { body: { name: "Ana", email: "ana@example.com", password: "correct horse" } });
    const sent = await send({ submissionMode: "account" }, { cookie: account.cookie });
    expect(sent.status).toBe(201);
    return { publicId: sent.json.publicId as string, cookie: account.cookie };
  }

  it("the follow-up after the last one allowed in an hour is refused with the time to wait, writes nothing and wakes nobody", async () => {
    const { publicId, cookie } = await requestOfAnAccount();
    for (let index = 0; index < limit().max; index += 1) {
      expect((await followUp(publicId, { cookie })).status, `follow-up ${index + 1}`).toBe(201);
    }

    const over = await followUp(publicId, { cookie });
    expect(over.status).toBe(429);
    expect(over.json.code).toBe("rate_limited");
    expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(Number(over.headers.get("retry-after"))).toBeLessThanOrEqual(limit().windowSeconds);
    expect(await db.select().from(issueComments)).toHaveLength(limit().max);
    // One wake for the request and one for each follow-up that was taken.
    expect(enqueueHostedHeartbeatRun).toHaveBeenCalledTimes(1 + limit().max);

    // Another connection is not held back, and this one may write again after the hour.
    expect((await followUp(publicId, { cookie, ip: "198.51.100.7" })).status).toBe(201);
    vi.setSystemTime(new Date(START.getTime() + (limit().windowSeconds + 1) * 1_000));
    expect((await followUp(publicId, { cookie })).status).toBe(201);
  });

  it("a follow-up from somebody the request is not of counts too, and is never written", async () => {
    const { publicId } = await requestOfAnAccount();
    for (let index = 0; index < limit().max; index += 1) {
      expect((await followUp(publicId)).status, `try ${index + 1}`).toBe(403);
    }
    expect((await followUp(publicId)).status).toBe(429);
    expect(await db.select().from(issueComments)).toHaveLength(0);
  });

  it("a follow-up that is refused for its form does not use up an attempt", async () => {
    const { publicId, cookie } = await requestOfAnAccount();
    for (let index = 0; index < limit().max + 3; index += 1) {
      expect((await followUp(publicId, { cookie, body: { body: "" } })).status).toBe(400);
    }
    expect((await followUp(publicId, { cookie })).status).toBe(201);
  });

  it("follow-ups do not use up the requests of the connection", async () => {
    const { publicId, cookie } = await requestOfAnAccount();
    for (let index = 0; index < MAX; index += 1) expect((await followUp(publicId, { cookie })).status).toBe(201);
    // One request was sent already.
    for (let index = 1; index < MAX; index += 1) expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(429);
  });

  it("falls back to D1 when KV refuses to write, and still answers 429 with Retry-After", async () => {
    const kv = env.CIUTATIS_SESSIONS as KVNamespace & { put: KVNamespace["put"] };
    kv.put = async () => {
      throw new Error("KV daily limit");
    };
    for (let index = 0; index < MAX; index += 1) expect((await send()).status, `request ${index + 1}`).toBe(201);
    const over = await send();
    expect(over.status).toBe(429);
    expect(over.json.code).toBe("rate_limited");
    expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await countIssues()).toBe(MAX);
  });
});

describe("an institution takes requests while the worker can wake an agent, or for a person while Workers AI is off", () => {
  const detailOf = async () => {
    const detail = await call("GET", `/institutions/${SLUG}`);
    expect(detail.status).toBe(200);
    return detail.json;
  };

  const accepting = async () => (await detailOf()).acceptingRequests;

  /** The portal says it takes no requests, and one sent anyway is refused before anything is written. */
  const expectClosed = async () => {
    const detail = await detailOf();
    expect(detail.acceptingRequests).toBe(false);
    expect(detail.intakeMode).toBeNull();
    const sent = await send();
    expect(sent.status).toBe(409);
    expect(await countIssues()).toBe(0);
    expect(await db.select().from(publicRequests)).toHaveLength(0);
    expect(enqueueHostedHeartbeatRun).not.toHaveBeenCalled();
  };

  it("an agent on Workers AI, with Workers AI on, takes requests", async () => {
    const detail = await detailOf();
    expect(detail.acceptingRequests).toBe(true);
    expect(detail.intakeMode).toBe("agent");
    expect((await send()).status).toBe(201);
  });

  it("with Workers AI off an active institution takes requests for a person, and wakes nobody", async () => {
    env.CLOUDFLARE_WORKERS_AI_ENABLED = "false";
    const detail = await detailOf();
    expect(detail.acceptingRequests).toBe(true);
    expect(detail.intakeMode).toBe("human_triage");

    const sent = await send();
    expect(sent.status).toBe(201);
    expect(sent.json.publicId).toBeTruthy();
    expect(sent.json.identifier).toBe("TAN-1");

    const [issue] = await db.select().from(issues);
    expect(issue.status).toBe("backlog");
    expect(issue.assigneeAgentId).toBeNull();

    const listed = await call("GET", `/requests?institutionSlug=${SLUG}`);
    expect(listed.json).toHaveLength(1);
    expect(listed.json[0]).toMatchObject({ publicId: sent.json.publicId, publicStatus: "received" });

    const shown = await call("GET", `/requests/${sent.json.publicId}`);
    expect(shown.json.updates.map((update: { body: string }) => update.body)).toContain(
      "The request is waiting for a person of the institution to review it.",
    );
    expect(shown.json.timeline.map((event: { kind: string }) => event.kind)).toEqual(["received", "human_triage"]);
    expect(shown.json.metrics.firstResponseMs).toBeNull();

    expect(enqueueHostedHeartbeatRun).not.toHaveBeenCalled();
    expect(keptAlive).toHaveLength(0);
    expect(await db.select().from(heartbeatRuns)).toHaveLength(0);
    expect(await db.select().from(agentWakeupRequests)).toHaveLength(0);
  });

  it("with Workers AI off a follow-up is kept and still wakes nobody", async () => {
    env.CLOUDFLARE_WORKERS_AI_ENABLED = "false";
    const account = await call("POST", "/auth/sign-up", { body: { name: "Ana", email: "ana@example.com", password: "correct horse" } });
    const sent = await send({ submissionMode: "account" }, { cookie: account.cookie });
    expect(sent.status).toBe(201);

    const followUp = await call("POST", `/requests/${sent.json.publicId}/comments`, { body: { body: "Sigue igual esta semana." }, cookie: account.cookie });
    expect(followUp.status).toBe(201);
    expect(enqueueHostedHeartbeatRun).not.toHaveBeenCalled();
    expect(await db.select().from(heartbeatRuns)).toHaveLength(0);
    expect(await db.select().from(agentWakeupRequests)).toHaveLength(0);
  });

  it("an agent on another adapter is never woken by this worker, so with Workers AI on it takes none", async () => {
    await db.update(agents).set({ adapterType: "process" } as any);
    await expectClosed();
  });

  it("with Workers AI off an agent on another adapter does not stop a person from taking the request", async () => {
    env.CLOUDFLARE_WORKERS_AI_ENABLED = "false";
    await db.update(agents).set({ adapterType: "process" } as any);
    const detail = await detailOf();
    expect(detail.acceptingRequests).toBe(true);
    expect(detail.intakeMode).toBe("human_triage");
    expect((await send()).status).toBe(201);
    expect(enqueueHostedHeartbeatRun).not.toHaveBeenCalled();
  });

  it("a paused agent takes none while Workers AI is on", async () => {
    await db.update(agents).set({ status: "paused" } as any);
    await expectClosed();
  });

  it("a paused institution takes none", async () => {
    await db.update(companies).set({ status: "paused" } as any);
    await expectClosed();
  });

  it("with Workers AI off a paused institution still takes none", async () => {
    env.CLOUDFLARE_WORKERS_AI_ENABLED = "false";
    await db.update(companies).set({ status: "paused" } as any);
    await expectClosed();
  });

  it("an institution without an agent takes none while Workers AI is on", async () => {
    await db.delete(agents);
    await expectClosed();
  });

  it("a request goes to the agent that can be woken, not to one that comes first but cannot", async () => {
    const [wakeable] = await db.select().from(agents);
    // Same role, and first by name: the one a request went to before.
    await db.insert(agents).values({ companyId, name: "Archivo", adapterType: "process" } as any);

    expect(await accepting()).toBe(true);
    expect((await send()).status).toBe(201);
    const [issue] = await db.select().from(issues);
    expect(issue.assigneeAgentId).toBe(wakeable.id);
  });
});

describe("public list pagination, filters and headers", () => {
  async function seedInstitution(name: string, issuePrefix: string) {
    const id = crypto.randomUUID();
    const [current] = await db.select().from(companies);
    await db.insert(companies).values({
      id,
      name,
      issuePrefix,
      governmentId: current.governmentId,
      slug: `${issuePrefix.toLowerCase()}-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    } as any);
    return id;
  }

  async function seedRequest(over: {
    title: string;
    status?: string;
    category?: string;
    institutionSlug?: string;
    companyId?: string;
    updatedAt?: string;
  }) {
    const issueId = crypto.randomUUID();
    const ownerId = over.companyId ?? companyId;
    const now = over.updatedAt ?? START.toISOString();
    const identifier = `SEED-${crypto.randomUUID().slice(0, 8)}`;
    await db.insert(issues).values({
      id: issueId,
      companyId: ownerId,
      title: over.title,
      status: "todo",
      identifier,
    } as any);
    await db.insert(publicRequests).values({
      issueId,
      companyId: ownerId,
      publicId: identifier,
      institutionSlug: over.institutionSlug ?? SLUG,
      submissionMode: "anonymous",
      category: over.category ?? "infrastructure",
      publicTitle: over.title,
      publicSummary: over.title,
      publicDescription: over.title,
      publicStatus: over.status ?? "triage",
      createdAt: now,
      updatedAt: now,
    } as any);
    return identifier;
  }

  it("keeps the JSON array contract and reports X-Total-Count when no page is asked", async () => {
    await seedRequest({ title: "Bache uno" });
    await seedRequest({ title: "Bache dos" });

    const listed = await call("GET", `/requests?institutionSlug=${SLUG}`);
    expect(listed.status).toBe(200);
    expect(Array.isArray(listed.json)).toBe(true);
    expect(listed.json).toHaveLength(2);
    expect(listed.headers.get("x-total-count")).toBe("2");
    expect(listed.headers.get("link")).toBeNull();
    expect(listed.json[0]).toMatchObject({ publicTitle: expect.any(String), publicStatus: "triage" });

    const institutions = await call("GET", "/institutions");
    expect(institutions.status).toBe(200);
    expect(Array.isArray(institutions.json)).toBe(true);
    expect(institutions.json.length).toBeGreaterThanOrEqual(1);
    expect(institutions.headers.get("x-total-count")).toBe(String(institutions.json.length));
    expect(institutions.headers.get("link")).toBeNull();
  });

  it("pages requests with limit and cursor, and points Link at the next page", async () => {
    for (let index = 0; index < 5; index += 1) {
      await seedRequest({
        title: `Pedido ${index}`,
        updatedAt: new Date(START.getTime() + index * 1_000).toISOString(),
      });
    }

    const first = await call("GET", "/requests?limit=2");
    expect(first.status).toBe(200);
    expect(first.json).toHaveLength(2);
    expect(first.headers.get("x-total-count")).toBe("5");
    const firstLink = first.headers.get("link");
    expect(firstLink).toMatch(/rel="next"/);
    expect(firstLink).toContain("limit=2");
    expect(firstLink).toContain("cursor=2");

    const second = await call("GET", "/requests?limit=2&cursor=2");
    expect(second.json).toHaveLength(2);
    expect(second.headers.get("x-total-count")).toBe("5");
    expect(second.json.map((row: { publicId: string }) => row.publicId)).not.toEqual(
      first.json.map((row: { publicId: string }) => row.publicId),
    );

    const last = await call("GET", "/requests?limit=2&cursor=4");
    expect(last.json).toHaveLength(1);
    expect(last.headers.get("link")).toBeNull();
  });

  it("uses a default page of 20, caps limit at 100, and ignores invalid paging values", async () => {
    for (let index = 0; index < 21; index += 1) {
      await seedRequest({
        title: `Tope ${index}`,
        updatedAt: new Date(START.getTime() + index * 1_000).toISOString(),
      });
    }

    const defaults = await call("GET", "/requests?cursor=0");
    expect(defaults.json).toHaveLength(20);
    expect(defaults.headers.get("x-total-count")).toBe("21");
    expect(defaults.headers.get("link")).toMatch(/rel="next"/);

    const capped = await call("GET", "/requests?limit=1000");
    expect(capped.json).toHaveLength(21);
    expect(capped.headers.get("link")).toBeNull();

    const invalid = await call("GET", "/requests?limit=abc&cursor=nope");
    expect(invalid.json).toHaveLength(20);
    expect(invalid.headers.get("x-total-count")).toBe("21");
  });

  it("filters requests by status, institution and q, including the legacy query names", async () => {
    const otherId = await seedInstitution("Municipalidad de Azul", "AZU");
    await seedRequest({ title: "Bache en Tandil", status: "triage" });
    await seedRequest({ title: "Luminaria apagada", status: "resolved" });
    await seedRequest({
      title: "Bache en Azul",
      status: "triage",
      companyId: otherId,
      institutionSlug: "azu-municipalidad-de-azul",
    });

    const byStatus = await call("GET", "/requests?status=resolved");
    expect(byStatus.json).toHaveLength(1);
    expect(byStatus.json[0].publicTitle).toBe("Luminaria apagada");
    expect(byStatus.headers.get("x-total-count")).toBe("1");

    const byLegacyStatus = await call("GET", "/requests?publicStatus=resolved");
    expect(byLegacyStatus.json).toHaveLength(1);

    const byInstitution = await call("GET", "/requests?institution=azu-municipalidad-de-azul");
    expect(byInstitution.json).toHaveLength(1);
    expect(byInstitution.json[0].publicTitle).toBe("Bache en Azul");

    const byLegacyInstitution = await call("GET", `/requests?institutionSlug=${SLUG}&q=Luminaria`);
    expect(byLegacyInstitution.json).toHaveLength(1);
    expect(byLegacyInstitution.json[0].publicTitle).toBe("Luminaria apagada");

    const ignored = await call("GET", "/requests?status=not-a-status");
    expect(ignored.json).toHaveLength(3);
  });

  it("pages institutions and keeps q as a filter", async () => {
    await seedInstitution("Municipalidad de Azul", "AZU");
    await seedInstitution("Municipalidad de Olavarria", "OLA");
    await seedInstitution("Comuna de Rauch", "RAU");

    const searched = await call("GET", "/institutions?q=Azul");
    expect(searched.json).toHaveLength(1);
    expect(searched.json[0].name).toBe("Municipalidad de Azul");
    expect(searched.headers.get("x-total-count")).toBe("1");

    const first = await call("GET", "/institutions?limit=2");
    expect(first.json).toHaveLength(2);
    expect(Number(first.headers.get("x-total-count"))).toBeGreaterThanOrEqual(4);
    expect(first.headers.get("link")).toMatch(/rel="next"/);

    const nextCursor = new URL(first.headers.get("link")!.slice(1, first.headers.get("link")!.indexOf(">"))).searchParams.get("cursor");
    const second = await call("GET", `/institutions?limit=2&cursor=${nextCursor}`);
    expect(second.json.length).toBeGreaterThan(0);
    expect(second.json[0].id).not.toBe(first.json[0].id);
  });
});
