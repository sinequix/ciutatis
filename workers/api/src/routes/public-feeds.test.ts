import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { companies, createDb, governments, issues, publicRequests, type Db } from "@ciutatis/db-cloudflare";
import { createApp } from "../app.js";
import type { Env } from "../lib/types.js";
import { createTestD1, createTestKV } from "../test-support/sqlite-d1.js";

const START = new Date("2026-12-23T12:00:00.000Z");
const SLUG = "tan-municipalidad-de-tandil";
const OTHER_SLUG = "bal-municipalidad-de-balcarce";
const ATOM_NS = 'xmlns="http://www.w3.org/2005/Atom"';

let app: ReturnType<typeof createApp>;
let env: Env;
let db: Db;
let companyId: string;
let otherCompanyId: string;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  vi.spyOn(console, "error").mockImplementation(() => {});
  app = createApp();
  env = {
    DB: createTestD1(),
    CIUTATIS_SESSIONS: createTestKV(),
    BETTER_AUTH_SECRET: "test-secret",
    DEPLOYMENT_MODE: "authenticated",
    PUBLIC_SITE_URL: "https://ciutatis.com",
  } as unknown as Env;
  db = createDb(env.DB);
  companyId = await seedInstitution("Municipalidad de Tandil", "TAN");
  otherCompanyId = await seedInstitution("Municipalidad de Balcarce", "BAL");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

async function seedInstitution(name: string, issuePrefix: string) {
  const id = crypto.randomUUID();
  const governmentId = crypto.randomUUID();
  await db.insert(governments).values({
    id: governmentId,
    name,
    countryCode: "AR",
    jurisdictionType: "municipality",
    status: "active",
    enrollmentStatus: "active",
    primaryInstitutionId: id,
  } as any);
  await db.insert(companies).values({ id, name, issuePrefix, governmentId } as any);
  return id;
}

async function seedRequest(over: {
  title: string;
  summary?: string;
  institutionSlug?: string;
  companyId?: string;
  updatedAt?: string;
  createdAt?: string;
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
    category: "infrastructure",
    publicTitle: over.title,
    publicSummary: over.summary ?? over.title,
    publicDescription: over.summary ?? over.title,
    publicStatus: "triage",
    createdAt: over.createdAt ?? now,
    updatedAt: now,
  } as any);
  return identifier;
}

async function get(path: string) {
  const response = await app.request(`https://ciutatis.com${path}`, { method: "GET" }, env);
  return {
    status: response.status,
    headers: response.headers,
    text: await response.text(),
  };
}

function assertWellFormedXml(xml: string) {
  const withoutDecl = xml.replace(/^\uFEFF?<\?xml\b[^?]*\?>\s*/u, "");
  expect(withoutDecl.startsWith("<feed ")).toBe(true);
  const stack: string[] = [];
  const tagRe = /<\/?([A-Za-z_][\w:.-]*)\b[^>]*\/?>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(withoutDecl))) {
    const raw = match[0];
    const name = match[1];
    if (raw.startsWith("</")) {
      expect(stack.pop()).toBe(name);
    } else if (!raw.endsWith("/>")) {
      stack.push(name);
    }
  }
  expect(stack).toEqual([]);
}

function expectFeedHeaders(headers: Headers) {
  expect(headers.get("content-type")).toBe("application/atom+xml; charset=utf-8");
  expect(headers.get("cache-control")).toBe("public, max-age=300");
  expect(headers.get("access-control-allow-origin")).toBe("*");
}

describe("public Atom feeds", () => {
  it("returns a well-formed global Atom feed of the latest public requests", async () => {
    const older = await seedRequest({
      title: "Bache viejo",
      updatedAt: "2026-12-22T12:00:00.000Z",
    });
    const newer = await seedRequest({
      title: "Luminaria rota",
      updatedAt: "2026-12-23T11:00:00.000Z",
    });
    await seedRequest({
      title: "Pedido de otra institucion",
      institutionSlug: OTHER_SLUG,
      companyId: otherCompanyId,
      updatedAt: "2026-12-23T10:00:00.000Z",
    });

    const feed = await get("/api/public/feeds/requests.xml");
    expect(feed.status).toBe(200);
    expectFeedHeaders(feed.headers);
    assertWellFormedXml(feed.text);
    expect(feed.text).toContain(`<feed ${ATOM_NS}>`);
    expect(feed.text).toContain("<title>Luminaria rota</title>");
    expect(feed.text).toContain("<title>Bache viejo</title>");
    expect(feed.text).toContain("<title>Pedido de otra institucion</title>");
    expect(feed.text.indexOf(newer.toLowerCase())).toBeLessThan(feed.text.indexOf(older.toLowerCase()));
    expect(feed.text).toContain(`https://ciutatis.com/es/portal/${SLUG}/r/${newer.toLowerCase()}`);
  });

  it("escapes XML special characters in titles and summaries", async () => {
    await seedRequest({
      title: `Bache <roto> & "urgente" 'ya'`,
      summary: `Hay <script>alert(1)</script> & más > 1`,
    });

    const feed = await get("/api/public/feeds/requests.xml");
    expect(feed.status).toBe(200);
    assertWellFormedXml(feed.text);
    expect(feed.text).toContain("Bache &lt;roto&gt; &amp; &quot;urgente&quot; &apos;ya&apos;");
    expect(feed.text).toContain("Hay &lt;script&gt;alert(1)&lt;/script&gt; &amp; más &gt; 1");
    expect(feed.text).not.toContain("<script>");
    expect(feed.text).not.toContain("<roto>");
  });

  it("strips XML 1.0 control characters so the feed stays well formed", async () => {
    await seedRequest({
      title: "Bache\u0000roto\u0001",
      summary: "Linea\u0008con control",
    });

    const feed = await get("/api/public/feeds/requests.xml");
    expect(feed.status).toBe(200);
    assertWellFormedXml(feed.text);
    expect(feed.text).toContain("<title>Bacheroto</title>");
    expect(feed.text).toContain("<summary>Lineacon control</summary>");
    expect(feed.text).not.toContain("\u0000");
    expect(feed.text).not.toContain("\u0001");
    expect(feed.text).not.toContain("\u0008");
  });

  it("returns an institution Atom feed and 404 when the institution does not exist", async () => {
    const own = await seedRequest({ title: "Bache de Tandil" });
    await seedRequest({
      title: "Pedido de Balcarce",
      institutionSlug: OTHER_SLUG,
      companyId: otherCompanyId,
    });

    const feed = await get(`/api/public/institutions/${SLUG}/feed.xml`);
    expect(feed.status).toBe(200);
    expectFeedHeaders(feed.headers);
    assertWellFormedXml(feed.text);
    expect(feed.text).toContain(`<feed ${ATOM_NS}>`);
    expect(feed.text).toContain("Bache de Tandil");
    expect(feed.text).toContain(own.toLowerCase());
    expect(feed.text).toContain(`https://ciutatis.com/es/portal/${SLUG}/r/${own.toLowerCase()}`);
    expect(feed.text).not.toContain("Pedido de Balcarce");

    const missing = await get("/api/public/institutions/institucion-inexistente/feed.xml");
    expect(missing.status).toBe(404);
    expect(missing.headers.get("access-control-allow-origin")).toBe("*");
  });
});
