import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  CRITICAL_SITE_PATHS,
  MISSING_ROUTE_PATH,
  REQUIRED_SECURITY_HEADERS,
  formatReport,
  parseArgs,
  runSmoke,
} from "./smoke-prod.mjs";

const scriptPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "smoke-prod.mjs");

const SECURITY_HEADERS = {
  "strict-transport-security": "max-age=15552000",
  "x-content-type-options": "nosniff",
  "x-frame-options": "SAMEORIGIN",
  "referrer-policy": "strict-origin-when-cross-origin",
  "content-security-policy": "default-src 'self'",
};

test("parseArgs uses production defaults and accepts local overrides", () => {
  const defaults = parseArgs([]);
  assert.equal(defaults.baseUrl, "https://ciutatis.com");
  assert.equal(defaults.statusUrl, "https://status.ciutatis.com");
  assert.equal(defaults.strict404, false);

  const custom = parseArgs([
    "--base-url",
    "http://127.0.0.1:4173/ignored",
    "--status-url",
    "http://127.0.0.1:4174",
    "--strict-404",
    "--timeout-ms",
    "250",
  ]);
  assert.equal(custom.baseUrl, "http://127.0.0.1:4173");
  assert.equal(custom.statusUrl, "http://127.0.0.1:4174");
  assert.equal(custom.strict404, true);
  assert.equal(custom.requestTimeoutMs, 250);
});

test("healthy mock origins pass in under 15 seconds", async () => {
  const site = await startServer(healthySiteHandler({ missingStatus: 404 }));
  const status = await startServer(healthyStatusHandler());
  try {
    const started = Date.now();
    const report = await runSmoke({
      baseUrl: site.origin,
      statusUrl: status.origin,
      strict404: true,
      requestTimeoutMs: 2_000,
    });
    assert.equal(report.ok, true, formatReport(report));
    assert.equal(report.failures.length, 0);
    assert.ok(Date.now() - started < 15_000);
    assert.equal(report.results.length, CRITICAL_SITE_PATHS.length + 2);
  } finally {
    await site.close();
    await status.close();
  }
});

test("CLI reports each route and exits 0 against local mocks", async () => {
  const site = await startServer(healthySiteHandler({ missingStatus: 404 }));
  const status = await startServer(healthyStatusHandler());
  try {
    const result = await runCli([
      "--base-url",
      site.origin,
      "--status-url",
      status.origin,
      "--strict-404",
    ]);
    assert.equal(result.code, 0, result.stdout + result.stderr);
    for (const pathname of CRITICAL_SITE_PATHS) {
      assert.match(result.stdout, new RegExp(`OK\\s+200\\s+${escapeRegExp(pathname)}`));
    }
    assert.match(result.stdout, /OK\s+200\s+status \/api\/status/);
    assert.match(result.stdout, new RegExp(`OK\\s+404\\s+${escapeRegExp(MISSING_ROUTE_PATH)}`));
    assert.match(result.stdout, /Smoke passed/);
  } finally {
    await site.close();
    await status.close();
  }
});

test("missing security headers fail the suite", async () => {
  const site = await startServer(
    healthySiteHandler({ missingStatus: 404, omitHeader: "content-security-policy" }),
  );
  const status = await startServer(healthyStatusHandler());
  try {
    const report = await runSmoke({
      baseUrl: site.origin,
      statusUrl: status.origin,
      strict404: true,
      requestTimeoutMs: 2_000,
    });
    assert.equal(report.ok, false);
    assert.match(report.failures.join("\n"), /content-security-policy/);
  } finally {
    await site.close();
    await status.close();
  }
});

test("HTTP 5xx fails the suite", async () => {
  const site = await startServer(healthySiteHandler({ missingStatus: 404, failPath: "/api/health" }));
  const status = await startServer(healthyStatusHandler());
  try {
    const report = await runSmoke({
      baseUrl: site.origin,
      statusUrl: status.origin,
      strict404: true,
      requestTimeoutMs: 2_000,
    });
    assert.equal(report.ok, false);
    assert.match(report.failures.join("\n"), /\/api\/health: HTTP 503 \(5xx\)/);
  } finally {
    await site.close();
    await status.close();
  }
});

test("soft 404 warns unless --strict-404 is set", async () => {
  const site = await startServer(healthySiteHandler({ missingStatus: 200 }));
  const status = await startServer(healthyStatusHandler());
  try {
    const relaxed = await runSmoke({
      baseUrl: site.origin,
      statusUrl: status.origin,
      strict404: false,
      requestTimeoutMs: 2_000,
    });
    assert.equal(relaxed.ok, true, formatReport(relaxed));
    assert.match(relaxed.warnings.join("\n"), /ciutatis-web may not have been redeployed/);

    const strict = await runCli([
      "--base-url",
      site.origin,
      "--status-url",
      status.origin,
      "--strict-404",
    ]);
    assert.equal(strict.code, 1);
    assert.match(strict.stdout, /WARN|FAIL/);
    assert.match(strict.stdout, /expected 404, got 200/);
    assert.match(strict.stdout, /Smoke failed/);
  } finally {
    await site.close();
    await status.close();
  }
});

test("a hung route fails with a timeout", async () => {
  const site = await startServer((req, res) => {
    if (req.url === "/api/health") return;
    healthySiteHandler({ missingStatus: 404 })(req, res);
  });
  const status = await startServer(healthyStatusHandler());
  try {
    const report = await runSmoke({
      baseUrl: site.origin,
      statusUrl: status.origin,
      strict404: true,
      requestTimeoutMs: 150,
    });
    assert.equal(report.ok, false);
    assert.match(report.failures.join("\n"), /\/api\/health: timed out after 150 ms/);
  } finally {
    await site.close();
    await status.close();
  }
});

test("required security header names stay complete", () => {
  assert.deepEqual(REQUIRED_SECURITY_HEADERS, [
    "strict-transport-security",
    "x-content-type-options",
    "x-frame-options",
    "referrer-policy",
    "content-security-policy",
  ]);
});

function healthySiteHandler({ missingStatus, omitHeader, failPath } = {}) {
  return (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (failPath && url.pathname === failPath) {
      res.writeHead(503, { "content-type": "text/plain" });
      res.end("unavailable");
      return;
    }
    if (url.pathname === MISSING_ROUTE_PATH) {
      res.writeHead(missingStatus ?? 404, { "content-type": "text/html; charset=utf-8" });
      res.end("missing");
      return;
    }
    if (!CRITICAL_SITE_PATHS.includes(url.pathname)) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
      return;
    }
    const headers = { "content-type": "text/plain", ...SECURITY_HEADERS };
    if (omitHeader) delete headers[omitHeader];
    res.writeHead(200, headers);
    res.end(`ok ${url.pathname}`);
  };
}

function healthyStatusHandler() {
  return (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/api/status") {
      res.writeHead(404, { "content-type": "application/json" });
      res.end("{}");
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  };
}

let cachedMockHost;

async function mockHost() {
  if (cachedMockHost) return cachedMockHost;
  const candidates = ["127.0.0.1"];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family === "IPv4" && !entry.internal) candidates.push(entry.address);
    }
  }
  for (const host of candidates) {
    if (await canBindAndConnect(host)) {
      cachedMockHost = host;
      return host;
    }
  }
  throw new Error("no working local IPv4 address for the mock HTTP server");
}

function canBindAndConnect(host) {
  return new Promise((resolve) => {
    const server = net.createServer((socket) => socket.end());
    server.once("error", () => resolve(false));
    server.listen(0, host, () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        resolve(false);
        return;
      }
      const socket = net.connect({ host, port: address.port });
      const timer = setTimeout(() => {
        socket.destroy();
        server.close();
        resolve(false);
      }, 300);
      socket.once("connect", () => {
        clearTimeout(timer);
        socket.end();
        server.close();
        resolve(true);
      });
      socket.once("error", () => {
        clearTimeout(timer);
        server.close();
        resolve(false);
      });
    });
  });
}

async function startServer(handler) {
  const host = await mockHost();
  const server = http.createServer(handler);
  return new Promise((resolve, reject) => {
    server.listen(0, host, () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("expected a TCP address"));
        return;
      }
      resolve({
        origin: `http://${host}:${address.port}`,
        close: () =>
          new Promise((closeResolve, closeReject) => {
            server.closeAllConnections();
            server.close((error) => (error ? closeReject(error) : closeResolve()));
          }),
      });
    });
    server.on("error", reject);
  });
}

function runCli(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      encoding: "utf8",
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
