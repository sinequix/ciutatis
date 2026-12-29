import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CONTENT_SECURITY_POLICY,
  EMBED_CONTENT_SECURITY_POLICY,
  SECURITY_HEADERS,
  isEmbedPath,
  withSecurityHeaders,
} from "./security-headers.ts";

test("public security headers include the required browser protections", () => {
  assert.equal(SECURITY_HEADERS["X-Frame-Options"], "SAMEORIGIN");
  assert.equal(SECURITY_HEADERS["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.match(SECURITY_HEADERS["Permissions-Policy"], /camera=\(\)/);
  assert.match(SECURITY_HEADERS["Permissions-Policy"], /microphone=\(\)/);
  assert.match(SECURITY_HEADERS["Permissions-Policy"], /geolocation=\(\)/);
  assert.equal(SECURITY_HEADERS["X-Content-Type-Options"], "nosniff");
  assert.equal(SECURITY_HEADERS["Content-Security-Policy"], CONTENT_SECURITY_POLICY);
});

test("CSP stays compatible with Next.js, maps, local fonts, Sentry, and Turnstile", () => {
  assert.match(CONTENT_SECURITY_POLICY, /frame-ancestors 'self'/);
  assert.match(CONTENT_SECURITY_POLICY, /script-src[^;]*'unsafe-inline'/);
  assert.match(CONTENT_SECURITY_POLICY, /script-src[^;]*https:\/\/unpkg\.com/);
  assert.match(CONTENT_SECURITY_POLICY, /script-src[^;]*https:\/\/challenges\.cloudflare\.com/);
  assert.match(CONTENT_SECURITY_POLICY, /style-src[^;]*'unsafe-inline'/);
  assert.match(CONTENT_SECURITY_POLICY, /img-src[^;]*https:\/\/\*\.tile\.openstreetmap\.org/);
  assert.match(CONTENT_SECURITY_POLICY, /font-src 'self'/);
  assert.match(CONTENT_SECURITY_POLICY, /connect-src[^;]*https:\/\/\*\.ingest\.us\.sentry\.io/);
  assert.match(CONTENT_SECURITY_POLICY, /worker-src 'self' blob:/);
  assert.doesNotMatch(CONTENT_SECURITY_POLICY, /default-src \*/);
});

test("withSecurityHeaders writes the policy onto an existing response", async () => {
  const upstream = new Response("ok", {
    status: 201,
    headers: { "content-type": "text/plain", "referrer-policy": "no-referrer" },
  });
  const secured = withSecurityHeaders(upstream);
  assert.equal(secured.status, 201);
  assert.equal(await secured.text(), "ok");
  assert.equal(secured.headers.get("content-type"), "text/plain");
  assert.equal(secured.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.equal(secured.headers.get("X-Frame-Options"), "SAMEORIGIN");
  assert.equal(secured.headers.get("Content-Security-Policy"), CONTENT_SECURITY_POLICY);
});

test("economy embed paths allow any ancestor and drop X-Frame-Options", async () => {
  assert.equal(isEmbedPath("/economy/embed"), true);
  assert.equal(isEmbedPath("/es/economia/embed"), true);
  assert.equal(isEmbedPath("/economy"), false);
  assert.match(EMBED_CONTENT_SECURITY_POLICY, /frame-ancestors \*/);
  const upstream = new Response("chart", {
    status: 200,
    headers: { "x-frame-options": "SAMEORIGIN", "content-security-policy": CONTENT_SECURITY_POLICY },
  });
  const secured = withSecurityHeaders(upstream, "/es/economia/embed");
  assert.equal(secured.headers.get("X-Frame-Options"), null);
  assert.equal(secured.headers.get("Content-Security-Policy"), EMBED_CONTENT_SECURITY_POLICY);
  assert.equal(await secured.text(), "chart");
});
