import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, test } from "node:test";
import { proxyToLanding } from "./landing-proxy.ts";
import { CONTENT_SECURITY_POLICY, SECURITY_HEADERS, withSecurityHeaders } from "./security-headers.ts";

const LANDING_ORIGIN = "https://ciutatis-web.jorge-b9f.workers.dev";

type FetchCall = {
  input: RequestInfo | URL;
};

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function assertSecurityHeaders(response: Response) {
  assert.equal(response.headers.get("X-Frame-Options"), SECURITY_HEADERS["X-Frame-Options"]);
  assert.equal(response.headers.get("Referrer-Policy"), SECURITY_HEADERS["Referrer-Policy"]);
  assert.equal(response.headers.get("Permissions-Policy"), SECURITY_HEADERS["Permissions-Policy"]);
  assert.equal(response.headers.get("X-Content-Type-Options"), SECURITY_HEADERS["X-Content-Type-Options"]);
  assert.equal(response.headers.get("Content-Security-Policy"), CONTENT_SECURITY_POLICY);
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

async function proxiedResponse(
  env: { LANDING_ORIGIN: string; LANDING?: { fetch(request: Request): Promise<Response> } },
  request: Request,
) {
  const url = new URL(request.url);
  return withSecurityHeaders(await proxyToLanding(env, request, url.pathname), url.pathname);
}

test("dispatcher source uses the landing proxy and still applies security headers", async () => {
  const source = await readFile(new URL("./index.ts", import.meta.url), "utf8");
  const wrangler = await readFile(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.match(source, /proxyToLanding\(env, request, url\.pathname\)/);
  assert.match(source, /withSecurityHeaders\(await handleRequest\(request, env\), new URL\(request\.url\)\.pathname\)/);
  assert.match(source, /resolveTenantRoute/);
  assert.doesNotMatch(source, /TANDIL_CANONICAL_PATH/);
  assert.doesNotMatch(source, /TANDIL_SCOPE_ROUTES/);
  assert.match(wrangler, /\[\[services\]\]/);
  assert.match(wrangler, /binding = "LANDING"/);
  assert.match(wrangler, /service = "ciutatis-web"/);
  assert.match(wrangler, /binding = "ROUTING_CACHE"/);
  assert.match(wrangler, /binding = "DB"/);
});

test("proxied landing responses keep the public security headers from the dispatcher", async () => {
  const landingCalls: Request[] = [];
  const response = await proxiedResponse(
    {
      LANDING_ORIGIN,
      LANDING: {
        fetch: async (request: Request) => {
          landingCalls.push(request);
          return new Response("from-landing", {
            status: 200,
            headers: { "content-type": "text/plain", "x-upstream": "landing" },
          });
        },
      },
    },
    new Request("https://ciutatis.com/economia?ref=home"),
  );

  assert.equal(response.status, 200);
  assert.equal(await response.text(), "from-landing");
  assert.equal(response.headers.get("x-upstream"), "landing");
  assertSecurityHeaders(response);
  assert.equal(landingCalls.length, 1);
});

test("uses env.LANDING.fetch when the service binding is present", async () => {
  const landingCalls: Request[] = [];
  const publicFetches: FetchCall[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    publicFetches.push({ input });
    return new Response("public-fetch", { status: 599 });
  }) as typeof fetch;

  const incoming = new Request("https://ciutatis.com/portal?city=tandil", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "session=abc" },
    body: JSON.stringify({ ok: true }),
  });
  const response = await proxiedResponse(
    {
      LANDING_ORIGIN,
      LANDING: {
        fetch: async (request: Request) => {
          landingCalls.push(request);
          return new Response("bound", { status: 200 });
        },
      },
    },
    incoming,
  );

  assert.equal(await response.text(), "bound");
  assert.equal(publicFetches.length, 0);
  assert.equal(landingCalls.length, 1);
  const forwarded = landingCalls[0];
  assert.equal(forwarded.url, `${LANDING_ORIGIN}/portal?city=tandil`);
  assert.equal(forwarded.method, "POST");
  assert.equal(forwarded.headers.get("cookie"), "session=abc");
  assert.equal(await forwarded.text(), JSON.stringify({ ok: true }));
  assertSecurityHeaders(response);
});

test("falls back to LANDING_ORIGIN when the LANDING binding is not injected", async () => {
  const publicFetches: FetchCall[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    publicFetches.push({ input });
    return new Response("origin-fallback", {
      status: 200,
      headers: { "content-type": "text/plain" },
    });
  }) as typeof fetch;

  const response = await proxiedResponse(
    { LANDING_ORIGIN },
    new Request("https://www.ciutatis.com/guia"),
  );

  assert.equal(await response.text(), "origin-fallback");
  assert.equal(publicFetches.length, 1);
  assert.equal(requestUrl(publicFetches[0].input), `${LANDING_ORIGIN}/guia`);
  assertSecurityHeaders(response);
});
