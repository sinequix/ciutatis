// What the portal of an institution reads from the public API and how it names what it reads.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/lib/institution-portal.test.ts
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { PUBLIC_REQUEST_CATEGORIES, PUBLIC_REQUEST_STATUSES } from "../../../packages/civic-shared/src/public-portal";
import { publicRequestCreateSchema } from "../../../packages/civic-shared/src/validators/public-portal";
import {
  EMPTY_REQUEST_DRAFT,
  REQUEST_CATEGORIES,
  REQUEST_CATEGORY_LABEL,
  REQUEST_STATUS_LABEL,
  brandColor,
  fetchInstitution,
  fetchInstitutionRequests,
  fetchPublicRequest,
  isRequestFinished,
  logoPath,
  requestBody,
  requestCategoryLabel,
  requestStatusLabel,
  submitRequest,
  validateRequestDraft,
  type RequestDraft,
} from "./institution-portal";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Replaces fetch by one answer and returns the addresses that were asked. */
function answer(reply: () => Response | Promise<Response>): string[] {
  const asked: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    asked.push(String(input));
    return reply();
  }) as typeof fetch;
  return asked;
}

const institution = {
  id: "61cd16c1-36b7-4147-bd36-e15f273d8b80",
  name: "Ciutatis",
  slug: "ciu-ciutatis",
  description: null,
  brandColor: "#2563eb",
  logoUrl: null,
  issuePrefix: "CIU",
};

const request = {
  publicId: "ciu-12-abcdef",
  issueId: "i-1",
  institutionId: institution.id,
  institutionName: "Ciutatis",
  institutionSlug: "ciu-ciutatis",
  publicTitle: "Bache en la esquina",
  publicSummary: "Hay un bache.",
  publicStatus: "triage",
  category: "infrastructure",
  locationLabel: null,
  submissionMode: "anonymous",
  piiDetected: false,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z",
};

test("every status and every category of the API has a name in both languages", () => {
  for (const locale of ["es", "en"] as const) {
    assert.deepEqual(Object.keys(REQUEST_STATUS_LABEL[locale]).sort(), [...PUBLIC_REQUEST_STATUSES].sort(), locale);
    assert.deepEqual(Object.keys(REQUEST_CATEGORY_LABEL[locale]).sort(), [...PUBLIC_REQUEST_CATEGORIES].sort(), locale);
    for (const status of PUBLIC_REQUEST_STATUSES) assert.ok(requestStatusLabel(locale, status).trim(), status);
    for (const category of PUBLIC_REQUEST_CATEGORIES) assert.ok(requestCategoryLabel(locale, category).trim(), category);
  }
  assert.equal(requestStatusLabel("es", "waiting_on_city"), "Esperando a la institución");
  assert.equal(requestCategoryLabel("en", "permits"), "Permits");
});

test("a status or a category the page does not know is shown as the API wrote it", () => {
  assert.equal(requestStatusLabel("es", "on_hold"), "on hold");
  assert.equal(requestCategoryLabel("en", "public_health"), "public health");
});

test("only a resolved or a closed request is finished", () => {
  for (const status of PUBLIC_REQUEST_STATUSES) {
    assert.equal(isRequestFinished(status), status === "resolved" || status === "closed", status);
  }
});

test("the colour and the logo of an institution are used only in the shape the API writes", () => {
  assert.equal(brandColor("#2563eb"), "#2563eb");
  assert.equal(brandColor("#2563EB"), "#2563EB");
  for (const value of [null, undefined, "", "blue", "#fff", "#2563eb; background:url(x)", "rgb(0,0,0)"]) {
    assert.equal(brandColor(value), null, String(value));
  }
  assert.equal(logoPath("/api/assets/9f1c2a-77/content"), "/api/assets/9f1c2a-77/content");
  for (const value of [null, undefined, "", "https://example.com/logo.png", "//example.com/x", "/api/assets/../secret/content", "javascript:alert(1)"]) {
    assert.equal(logoPath(value), null, String(value));
  }
});

test("the categories offered are the ones of the API, in its order", () => {
  assert.deepEqual(REQUEST_CATEGORIES, [...PUBLIC_REQUEST_CATEGORIES]);
});

const draft: RequestDraft = { title: "Bache en la esquina", description: "Hay un bache grande frente a la escuela.", category: "infrastructure", locationLabel: "" };
const context = { slug: "ciu-ciutatis", locale: "es" as const, mode: "anonymous" as const, sourcePath: "/es/portal/ciu-ciutatis" };

test("a draft is told what is wrong with it, field by field", () => {
  assert.deepEqual(validateRequestDraft(draft), {});
  // A field left empty is asked for; one with too little in it is told how much it needs.
  assert.deepEqual(validateRequestDraft(EMPTY_REQUEST_DRAFT), { title: "required", description: "required", category: "required" });
  assert.deepEqual(validateRequestDraft({ ...draft, title: "   ", description: " \n " }), { title: "required", description: "required" });
  assert.deepEqual(validateRequestDraft({ ...draft, title: "  abc  " }), { title: "tooShort" });
  assert.deepEqual(validateRequestDraft({ ...draft, title: "a".repeat(181) }), { title: "tooLong" });
  assert.deepEqual(validateRequestDraft({ ...draft, description: "a".repeat(11) }), { description: "tooShort" });
  assert.deepEqual(validateRequestDraft({ ...draft, description: "a".repeat(8001) }), { description: "tooLong" });
  assert.deepEqual(validateRequestDraft({ ...draft, category: "weather" }), { category: "required" });
  assert.deepEqual(validateRequestDraft({ ...draft, locationLabel: "a".repeat(181) }), { locationLabel: "tooLong" });
  // Spaces around do not count: the API trims before it measures.
  assert.deepEqual(validateRequestDraft({ ...draft, title: `  ${"a".repeat(180)}  `, locationLabel: `  ${"a".repeat(180)} ` }), {});
});

test("what the page accepts the API accepts, and what the page refuses for length the API refuses too", () => {
  const accepts = (candidate: RequestDraft, mode: "anonymous" | "account" = "anonymous") =>
    publicRequestCreateSchema.safeParse(requestBody(candidate, { ...context, mode })).success;
  const edges: RequestDraft[] = [
    draft,
    { ...draft, title: "a".repeat(4) },
    { ...draft, title: "a".repeat(180) },
    { ...draft, title: `  ${"a".repeat(180)}  ` },
    { ...draft, description: "a".repeat(12) },
    { ...draft, description: "a".repeat(8000) },
    { ...draft, locationLabel: "a".repeat(180) },
    { ...draft, locationLabel: "   " },
    ...REQUEST_CATEGORIES.map((category) => ({ ...draft, category })),
  ];
  for (const candidate of edges) {
    assert.deepEqual(validateRequestDraft(candidate), {}, JSON.stringify(candidate).slice(0, 80));
    assert.equal(accepts(candidate), true, JSON.stringify(candidate).slice(0, 80));
    assert.equal(accepts(candidate, "account"), true);
  }
  const refused: RequestDraft[] = [
    { ...draft, title: "abc" },
    { ...draft, title: "a".repeat(181) },
    { ...draft, description: "a".repeat(11) },
    { ...draft, description: "a".repeat(8001) },
    { ...draft, category: "weather" },
    { ...draft, category: "" },
    { ...draft, locationLabel: "a".repeat(181) },
  ];
  for (const candidate of refused) {
    assert.notDeepEqual(validateRequestDraft(candidate), {}, JSON.stringify(candidate).slice(0, 80));
    assert.equal(accepts(candidate), false, JSON.stringify(candidate).slice(0, 80));
  }
});

test("the body of a request is trimmed, names no contact and says where it was sent from", () => {
  const body = requestBody({ title: "  Bache  ", description: "  Hay un bache grande.  ", category: "mobility", locationLabel: "  Centro " }, { ...context, mode: "account" });
  assert.deepEqual(body, {
    institutionSlug: "ciu-ciutatis",
    submissionMode: "account",
    title: "Bache",
    description: "Hay un bache grande.",
    category: "mobility",
    locationLabel: "Centro",
    locale: "es",
    sourcePath: "/es/portal/ciu-ciutatis",
  });
  assert.equal(requestBody(draft, context).locationLabel, null);
  assert.ok(!("contactName" in body) && !("contactEmail" in body));
  // An address that is not a path of the site is not sent.
  assert.equal(requestBody(draft, { ...context, sourcePath: "https://example.com/x" }).sourcePath, "/");
});

test("a request that was sent is answered with its reference, or with what stopped it", async () => {
  const body = requestBody(draft, context);
  let sent: { url: string; init?: RequestInit } | null = null;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    sent = { url: String(input), init };
    return Response.json({ publicId: "ciu-12-abcdef", identifier: "CIU-12", recoveryToken: null }, { status: 201 });
  }) as typeof fetch;
  assert.deepEqual(await submitRequest(body), { ok: true, publicId: "ciu-12-abcdef", identifier: "CIU-12" });
  assert.equal(sent!.url, "/api/public/requests");
  assert.equal(sent!.init?.method, "POST");
  // The session goes with it: a request as an account is that person's.
  assert.equal(sent!.init?.credentials, "include");
  assert.deepEqual(JSON.parse(String(sent!.init?.body)), body);

  answer(() => Response.json({ publicId: "ciu-12-abcdef" }, { status: 201 }));
  assert.deepEqual(await submitRequest(body), { ok: true, publicId: "ciu-12-abcdef", identifier: null });

  const stopped = async (reply: () => Response, sentBody = body) => {
    answer(reply);
    return submitRequest(sentBody);
  };
  assert.deepEqual(await stopped(() => Response.json({ error: "Invalid request" }, { status: 400 })), { ok: false, reason: "invalid", waitMinutes: 0 });
  assert.deepEqual(await stopped(() => Response.json({ error: "Institution not found" }, { status: 404 })), { ok: false, reason: "missing", waitMinutes: 0 });
  assert.deepEqual(await stopped(() => Response.json({ error: "No active agents" }, { status: 409 })), { ok: false, reason: "unavailable", waitMinutes: 0 });
  assert.deepEqual(
    await stopped(() => Response.json({ error: "Too many", code: "rate_limited" }, { status: 429, headers: { "retry-after": "1500" } })),
    { ok: false, reason: "rateLimited", waitMinutes: 25 },
  );
  assert.deepEqual(await stopped(() => Response.json({ error: "Too many" }, { status: 429 })), { ok: false, reason: "rateLimited", waitMinutes: 1 });

  // No session: only a request sent as an account is asked to sign in.
  const forbidden = () => Response.json({ error: "Signed-in account required" }, { status: 403 });
  assert.deepEqual(await stopped(forbidden, { ...body, submissionMode: "account" }), { ok: false, reason: "signIn", waitMinutes: 0 });
  // Any other refusal is an answer: nothing was created, and the form does not say that it may have been.
  assert.deepEqual(await stopped(forbidden), { ok: false, reason: "refused", waitMinutes: 0 });
  assert.deepEqual(await stopped(() => new Response("blocked", { status: 403 })), { ok: false, reason: "refused", waitMinutes: 0 });
  assert.deepEqual(await stopped(() => Response.json({ error: "Too large" }, { status: 413 })), { ok: false, reason: "refused", waitMinutes: 0 });

  // An answer that is not the API's does not say the request was sent.
  assert.deepEqual(await stopped(() => new Response("upstream", { status: 502 })), { ok: false, reason: "failed", waitMinutes: 0 });
  assert.deepEqual(await stopped(() => new Response("<!doctype html>", { status: 200 })), { ok: false, reason: "failed", waitMinutes: 0 });
  assert.deepEqual(await stopped(() => Response.json({ ok: true }, { status: 201 })), { ok: false, reason: "failed", waitMinutes: 0 });
  assert.deepEqual(
    await stopped(() => {
      throw new TypeError("network");
    }),
    { ok: false, reason: "failed", waitMinutes: 0 },
  );
});

test("an institution is found, missing or not read, and the three are told apart", async () => {
  let asked = answer(() => Response.json(institution));
  assert.deepEqual(await fetchInstitution("ciu-ciutatis"), { status: "found", institution });
  assert.deepEqual(asked, ["/api/public/institutions/ciu-ciutatis"]);

  asked = answer(() => Response.json(institution));
  await fetchInstitution("ciu-ciutatis", { base: "https://admin.ciutatis.com" });
  assert.deepEqual(asked, ["https://admin.ciutatis.com/api/public/institutions/ciu-ciutatis"]);

  answer(() => Response.json({ error: "Institution not found" }, { status: 404 }));
  assert.deepEqual(await fetchInstitution("no-such"), { status: "missing" });

  answer(() => new Response("upstream", { status: 502 }));
  assert.deepEqual(await fetchInstitution("ciu-ciutatis"), { status: "failed" });

  // A page of the site answering in place of the API is not an institution.
  answer(() => new Response("<!doctype html>", { status: 200, headers: { "content-type": "text/html" } }));
  assert.deepEqual(await fetchInstitution("ciu-ciutatis"), { status: "failed" });

  answer(() => Response.json({ ok: true }));
  assert.deepEqual(await fetchInstitution("ciu-ciutatis"), { status: "failed" });

  answer(() => {
    throw new TypeError("network");
  });
  assert.deepEqual(await fetchInstitution("ciu-ciutatis"), { status: "failed" });
});

test("the requests of an institution are a list, also an empty one, or null when they could not be read", async () => {
  let asked = answer(() => Response.json([request]));
  assert.deepEqual(await fetchInstitutionRequests("ciu-ciutatis"), [request]);
  assert.deepEqual(asked, ["/api/public/requests?institutionSlug=ciu-ciutatis"]);

  answer(() => Response.json([]));
  assert.deepEqual(await fetchInstitutionRequests("ciu-ciutatis"), []);

  // A row that is not a request is left out and the others stay.
  answer(() => Response.json([request, { publicId: 7 }, null]));
  assert.deepEqual(await fetchInstitutionRequests("ciu-ciutatis"), [request]);

  answer(() => new Response("upstream", { status: 500 }));
  assert.equal(await fetchInstitutionRequests("ciu-ciutatis"), null);

  answer(() => Response.json({ error: "x" }));
  assert.equal(await fetchInstitutionRequests("ciu-ciutatis"), null);

  answer(() => {
    throw new TypeError("network");
  });
  assert.equal(await fetchInstitutionRequests("ciu-ciutatis"), null);

  asked = answer(() => Response.json([]));
  await fetchInstitutionRequests("a b&c");
  assert.deepEqual(asked, ["/api/public/requests?institutionSlug=a%20b%26c"]);
});

const requestDetail = {
  ...request,
  publicDescription: "Hay un bache.",
  updates: [],
  replyMode: "none" as const,
  viewerCanReply: false,
  timeline: [
    {
      id: "u1",
      kind: "received" as const,
      at: request.createdAt,
      actorLabel: "Ciutatis Portal",
      body: "Request received and published after privacy protection.",
      status: "received" as const,
    },
  ],
  metrics: { elapsedMs: 1000, firstResponseMs: null, resolvedMs: null },
};

test("one public request is read with its timeline, or said missing, or failed", async () => {
  let asked = answer(() => Response.json(requestDetail));
  assert.deepEqual(await fetchPublicRequest("ciu-12-abcdef", { slug: "ciu-ciutatis" }), {
    status: "found",
    request: requestDetail,
  });
  assert.deepEqual(asked, ["/api/public/requests/ciu-12-abcdef"]);

  answer(() => new Response("missing", { status: 404 }));
  assert.deepEqual(await fetchPublicRequest("no-such"), { status: "missing" });

  answer(() => Response.json({ ...requestDetail, institutionSlug: "otra-institucion" }));
  assert.deepEqual(await fetchPublicRequest("ciu-12-abcdef", { slug: "ciu-ciutatis" }), { status: "missing" });

  // An older API that still answers without a timeline is accepted, with an empty one.
  answer(() =>
    Response.json({
      ...request,
      publicDescription: "Hay un bache.",
      updates: [],
      replyMode: "none",
      viewerCanReply: false,
    }),
  );
  const older = await fetchPublicRequest("ciu-12-abcdef");
  assert.equal(older.status, "found");
  if (older.status === "found") {
    assert.deepEqual(older.request.timeline, []);
    assert.deepEqual(older.request.metrics, { elapsedMs: 0, firstResponseMs: null, resolvedMs: null });
  }

  answer(() => new Response("upstream", { status: 502 }));
  assert.deepEqual(await fetchPublicRequest("ciu-12-abcdef"), { status: "failed" });

  answer(() => Response.json({ ok: true }));
  assert.deepEqual(await fetchPublicRequest("ciu-12-abcdef"), { status: "failed" });

  asked = answer(() => Response.json(requestDetail));
  await fetchPublicRequest("a b&c");
  assert.deepEqual(asked, ["/api/public/requests/a%20b%26c"]);
});
