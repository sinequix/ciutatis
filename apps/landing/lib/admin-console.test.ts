// Session resolution, list pagination and the public reads of the Phase 1 admin shell.
// Run: cd apps/landing && pnpm exec tsx --test lib/admin-console.test.ts
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  ADMIN_PAGE_SIZE,
  adminViewMode,
  fetchInstitutionsPage,
  fetchRequestsPage,
  institutionsQuery,
  isPendingHumanTriage,
  nextCursorFromLink,
  parseCitizenUser,
  parseListPage,
  parseOperatorSession,
  previousCursor,
  readAdminViewer,
  requestsQuery,
  resolveAdminViewer,
  signInAdmin,
} from "./admin-console";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function answer(reply: (url: string, init?: RequestInit) => Response | Promise<Response>): string[] {
  const asked: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    asked.push(String(input));
    return reply(String(input), init);
  }) as typeof fetch;
  return asked;
}

const operatorBody = {
  session: { id: "ciutatis:session:u1", userId: "u1" },
  user: { id: "u1", email: null, name: "Local Board", isInstanceAdmin: true },
};

const citizenBody = { user: { id: "c1", name: "Ana", email: "ana@example.com" } };

test("an operator session body is read, including a nested data wrapper", () => {
  assert.deepEqual(parseOperatorSession(operatorBody)?.user.id, "u1");
  assert.equal(parseOperatorSession({ data: operatorBody })?.user.isInstanceAdmin, true);
  assert.equal(parseOperatorSession({ error: "Unauthorized" }), null);
  assert.equal(parseOperatorSession(null), null);
});

test("a citizen session names the user, and a null user is nobody", () => {
  assert.deepEqual(parseCitizenUser(citizenBody), { id: "c1", name: "Ana", email: "ana@example.com", emailVerified: undefined });
  assert.equal(parseCitizenUser({ user: null }), null);
  assert.equal(parseCitizenUser({}), null);
});

test("the viewer prefers the operator session, then the citizen session, and a failed read is unknown", () => {
  const operator = parseOperatorSession(operatorBody)!;
  const citizen = parseCitizenUser(citizenBody)!;

  assert.deepEqual(resolveAdminViewer({ known: true, session: operator }, { known: true, user: citizen }), {
    kind: "signed-in",
    userId: "u1",
    name: "Local Board",
    email: "ana@example.com",
    isInstanceAdmin: true,
    source: "operator",
  });
  assert.equal(resolveAdminViewer({ known: true, session: null }, { known: true, user: citizen }).kind, "signed-in");
  assert.equal(
    (resolveAdminViewer({ known: true, session: null }, { known: true, user: citizen }) as { source: string }).source,
    "citizen",
  );
  assert.deepEqual(resolveAdminViewer({ known: true, session: null }, { known: true, user: null }), { kind: "anonymous" });
  assert.deepEqual(resolveAdminViewer({ known: false }, { known: true, user: null }), { kind: "unknown" });
  assert.deepEqual(resolveAdminViewer({ known: true, session: null }, { known: false }), { kind: "unknown" });
});

test("operators get the console and a citizen session gets the read-only triage view", () => {
  assert.equal(adminViewMode({ kind: "anonymous" }), null);
  assert.equal(
    adminViewMode({
      kind: "signed-in",
      userId: "u1",
      name: null,
      email: null,
      isInstanceAdmin: false,
      source: "operator",
    }),
    "console",
  );
  assert.equal(
    adminViewMode({
      kind: "signed-in",
      userId: "c1",
      name: "Ana",
      email: "ana@example.com",
      isInstanceAdmin: false,
      source: "citizen",
    }),
    "triage",
  );
});

test("received and triage are the statuses waiting for a person", () => {
  assert.equal(isPendingHumanTriage("received"), true);
  assert.equal(isPendingHumanTriage("triage"), true);
  assert.equal(isPendingHumanTriage("in_progress"), false);
});

test("list queries always ask for a page, and keep the public filters", () => {
  assert.equal(institutionsQuery(), `/api/public/institutions?limit=${ADMIN_PAGE_SIZE}&cursor=0`);
  assert.equal(institutionsQuery({ q: " tandil ", cursor: 20 }), "/api/public/institutions?q=tandil&limit=20&cursor=20");
  assert.equal(
    requestsQuery({ status: "triage", institutionSlug: "mun-tandil", q: "bache", cursor: 40, limit: 10 }),
    "/api/public/requests?q=bache&status=triage&institutionSlug=mun-tandil&limit=10&cursor=40",
  );
});

test("the next cursor comes from the Link header of the public API", () => {
  assert.equal(nextCursorFromLink('<https://ciutatis.com/api/public/requests?limit=20&cursor=20>; rel="next"'), 20);
  assert.equal(nextCursorFromLink(null), null);
  assert.equal(previousCursor(20, 20), 0);
  assert.equal(previousCursor(0, 20), 0);
});

test("a list page keeps only well-formed rows and the total the API counted", () => {
  const headers = new Headers({ "X-Total-Count": "5", Link: '</api/public/institutions?limit=2&cursor=2>; rel="next"' });
  const page = parseListPage(
    [{ id: "1", name: "Tandil", slug: "mun-tandil" }, { nope: true }],
    headers,
    (value): value is { id: string; name: string; slug: string } =>
      !!value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string",
    0,
    2,
  );
  assert.deepEqual(page, {
    items: [{ id: "1", name: "Tandil", slug: "mun-tandil" }],
    total: 5,
    nextCursor: 2,
    limit: 2,
    cursor: 0,
  });
  assert.equal(parseListPage({ items: [] }, headers, (_value: unknown): _value is unknown => true, 0, 2), null);
});

test("the shell asks both session endpoints and treats 401 as signed out of the board", async () => {
  const asked = answer((url) => {
    if (url === "/api/auth/get-session") return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
    if (url === "/api/public/auth/session") return Response.json({ user: null });
    return new Response("no", { status: 404 });
  });
  assert.deepEqual(await readAdminViewer(), { kind: "anonymous" });
  assert.deepEqual(asked.sort(), ["/api/auth/get-session", "/api/public/auth/session"]);
});

test("institutions and requests are read with pagination and filters", async () => {
  const asked = answer((url) => {
    if (url.startsWith("/api/public/institutions?")) {
      return new Response(JSON.stringify([{ id: "1", name: "Tandil", slug: "mun-tandil", description: null, brandColor: null, logoUrl: null, issuePrefix: "MUN" }]), {
        headers: { "X-Total-Count": "1" },
      });
    }
    if (url.startsWith("/api/public/requests?")) {
      return new Response(
        JSON.stringify([
          {
            publicId: "mun-12",
            issueId: "i-1",
            institutionId: "1",
            institutionName: "Tandil",
            institutionSlug: "mun-tandil",
            publicTitle: "Bache",
            publicSummary: "Hay un bache.",
            publicStatus: "triage",
            category: "infrastructure",
            locationLabel: null,
            submissionMode: "anonymous",
            piiDetected: false,
            createdAt: "2026-12-01T10:00:00.000Z",
            updatedAt: "2026-12-02T10:00:00.000Z",
          },
        ]),
        { headers: { "X-Total-Count": "1" } },
      );
    }
    return new Response("no", { status: 404 });
  });

  const institutions = await fetchInstitutionsPage({ q: "tandil", cursor: 0 });
  const requests = await fetchRequestsPage({ status: "triage" });
  assert.equal(institutions.status, "ok");
  assert.equal(requests.status, "ok");
  if (institutions.status === "ok") assert.equal(institutions.page.items[0]?.slug, "mun-tandil");
  if (requests.status === "ok") assert.equal(requests.page.items[0]?.publicStatus, "triage");
  assert.ok(asked.some((url) => url.includes("/api/public/institutions?") && url.includes("q=tandil") && url.includes("limit=")));
  assert.ok(asked.some((url) => url.includes("/api/public/requests?") && url.includes("status=triage") && url.includes("limit=")));
});

test("sign-in tries the operator endpoint and falls back to the citizen endpoint", async () => {
  const asked = answer((url) => {
    if (url === "/api/auth/sign-in/email") return new Response(JSON.stringify({ error: "Invalid email or password" }), { status: 400 });
    if (url === "/api/public/auth/sign-in") return Response.json({ user: citizenBody.user });
    return new Response("no", { status: 404 });
  });
  assert.deepEqual(await signInAdmin("ana@example.com", "secret-secret"), { ok: true });
  assert.deepEqual(asked, ["/api/auth/sign-in/email", "/api/public/auth/sign-in"]);
});

test("an operator outage does not send the same credentials to the citizen endpoint", async () => {
  const asked = answer((url) => {
    if (url === "/api/auth/sign-in/email") return new Response("down", { status: 500 });
    if (url === "/api/public/auth/sign-in") return Response.json({ user: citizenBody.user });
    return new Response("no", { status: 404 });
  });
  assert.deepEqual(await signInAdmin("ana@example.com", "secret-secret"), { ok: false, reason: "failed", waitMinutes: 0 });
  assert.deepEqual(asked, ["/api/auth/sign-in/email"]);
});
