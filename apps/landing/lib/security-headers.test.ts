import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  adminSecurityHeaders,
  embedContentSecurityPolicy,
  embedSecurityHeaders,
  publicContentSecurityPolicy,
  publicSecurityHeaders,
} from "./security-headers.ts";

test("public headers include CSP, framing, referrer, and permissions policy", () => {
  const headers = Object.fromEntries(publicSecurityHeaders("production").map((header) => [header.key, header.value]));
  assert.equal(headers["X-Frame-Options"], "SAMEORIGIN");
  assert.equal(headers["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.match(headers["Permissions-Policy"] ?? "", /camera=\(\)/);
  assert.match(headers["Content-Security-Policy"] ?? "", /frame-ancestors 'self'/);
});

test("production CSP allows Next.js, Leaflet tiles, local fonts, Sentry, and Turnstile", () => {
  const csp = publicContentSecurityPolicy("production");
  assert.match(csp, /script-src[^;]*'unsafe-inline'/);
  assert.match(csp, /script-src[^;]*https:\/\/challenges\.cloudflare\.com/);
  assert.doesNotMatch(csp, /script-src[^;]*https:\/\/unpkg\.com/);
  assert.match(csp, /img-src[^;]*https:\/\/\*\.tile\.openstreetmap\.org/);
  assert.match(csp, /font-src 'self'/);
  assert.match(csp, /connect-src[^;]*https:\/\/\*\.ingest\.us\.sentry\.io/);
  assert.match(csp, /connect-src[^;]*https:\/\/nominatim\.openstreetmap\.org/);
  assert.match(csp, /worker-src 'self' blob:/);
});

test("admin CSP keeps Google Fonts and plugin blob modules working", () => {
  const headers = Object.fromEntries(adminSecurityHeaders().map((header) => [header.key, header.value]));
  const csp = headers["Content-Security-Policy"] ?? "";
  assert.match(csp, /style-src[^;]*https:\/\/fonts\.googleapis\.com/);
  assert.match(csp, /font-src[^;]*https:\/\/fonts\.gstatic\.com/);
  assert.match(csp, /script-src[^;]*blob:/);
  assert.equal(headers["X-Frame-Options"], "SAMEORIGIN");
});

test("economy embed headers allow any ancestor and omit X-Frame-Options", () => {
  const headers = Object.fromEntries(embedSecurityHeaders("production").map((header) => [header.key, header.value]));
  assert.equal(headers["X-Frame-Options"], undefined);
  assert.match(headers["Content-Security-Policy"] ?? "", /frame-ancestors \*/);
  assert.doesNotMatch(headers["Content-Security-Policy"] ?? "", /frame-ancestors 'self'/);
  assert.match(embedContentSecurityPolicy("production"), /frame-ancestors \*/);
});

test("legacy landing service worker has no Paperclip placeholders", async () => {
  const source = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /__PAPERCLIP_BUILD_ID__/);
  assert.doesNotMatch(source, /__PAPERCLIP_OFFLINE_STYLES__/);
  assert.match(source, /registration\.unregister/);
  assert.match(source, /paperclip\|ciutatis-public-assets-/);
});
