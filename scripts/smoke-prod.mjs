#!/usr/bin/env node

import { pathToFileURL } from "node:url";

export const DEFAULT_BASE_URL = "https://ciutatis.com";
export const DEFAULT_STATUS_URL = "https://status.ciutatis.com";
export const DEFAULT_REQUEST_TIMEOUT_MS = 8_000;
export const SUITE_BUDGET_MS = 15_000;
export const MISSING_ROUTE_PATH = "/__ciutatis-smoke-missing-route__";

export const CRITICAL_SITE_PATHS = [
  "/",
  "/en",
  "/economy",
  "/es/economia",
  "/ar",
  "/api/health",
  "/api/economy/health",
  "/api/public/openapi.json",
];

export const REQUIRED_SECURITY_HEADERS = [
  "strict-transport-security",
  "x-content-type-options",
  "x-frame-options",
  "referrer-policy",
  "content-security-policy",
];

const USER_AGENT = "ciutatis-smoke-prod/1.0";

export function parseArgs(argv) {
  const options = {
    baseUrl: DEFAULT_BASE_URL,
    statusUrl: DEFAULT_STATUS_URL,
    strict404: false,
    requestTimeoutMs: DEFAULT_REQUEST_TIMEOUT_MS,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      options.help = true;
      continue;
    }
    if (arg === "--strict-404") {
      options.strict404 = true;
      continue;
    }
    if (arg === "--base-url" || arg === "--status-url" || arg === "--timeout-ms") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`${arg} requires a value`);
      }
      index += 1;
      if (arg === "--base-url") options.baseUrl = value;
      if (arg === "--status-url") options.statusUrl = value;
      if (arg === "--timeout-ms") {
        const timeoutMs = Number(value);
        if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
          throw new Error("--timeout-ms must be a positive number");
        }
        options.requestTimeoutMs = timeoutMs;
      }
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  options.baseUrl = normalizeOrigin(options.baseUrl, "--base-url");
  options.statusUrl = normalizeOrigin(options.statusUrl, "--status-url");
  return options;
}

export function helpText() {
  return [
    "Usage: node scripts/smoke-prod.mjs [options]",
    "",
    "Checks critical HTTP routes on ciutatis.com and status.ciutatis.com.",
    "",
    "Options:",
    `  --base-url <url>     Site origin (default ${DEFAULT_BASE_URL})`,
    `  --status-url <url>   Status origin (default ${DEFAULT_STATUS_URL})`,
    "  --strict-404         Fail when a missing route does not return 404",
    `  --timeout-ms <n>     Per-request timeout (default ${DEFAULT_REQUEST_TIMEOUT_MS})`,
    "  --help               Show this help",
  ].join("\n");
}

export function joinUrl(origin, pathname) {
  const root = origin.replace(/\/+$/, "");
  if (pathname === "/") return `${root}/`;
  return `${root}${pathname.startsWith("/") ? pathname : `/${pathname}`}`;
}

export async function runSmoke(options) {
  const started = Date.now();
  const checks = [
    ...CRITICAL_SITE_PATHS.map((pathname) => ({
      id: pathname,
      url: joinUrl(options.baseUrl, pathname),
      expectStatus: 200,
      checkHeaders: pathname === "/",
    })),
    {
      id: "status /api/status",
      url: joinUrl(options.statusUrl, "/api/status"),
      expectStatus: 200,
      checkHeaders: false,
    },
    {
      id: MISSING_ROUTE_PATH,
      url: joinUrl(options.baseUrl, MISSING_ROUTE_PATH),
      expectStatus: 404,
      checkHeaders: false,
      missingRoute: true,
    },
  ];

  const results = await Promise.all(
    checks.map((check) => probe(check, options.requestTimeoutMs)),
  );

  const elapsedMs = Date.now() - started;
  const warnings = [];
  const failures = [];

  for (const result of results) {
    if (result.status !== null && result.status >= 500) {
      failures.push(`${result.id}: HTTP ${result.status} (5xx)`);
      continue;
    }
    if (result.error) {
      failures.push(`${result.id}: ${result.error}`);
      continue;
    }
    if (result.missingRoute) {
      if (result.status === 404) continue;
      const message =
        `${result.id}: expected 404, got ${result.status}. ` +
        "ciutatis-web may not have been redeployed with the public 404 fix.";
      if (options.strict404) failures.push(message);
      else warnings.push(message);
      continue;
    }
    if (result.status !== result.expectStatus) {
      failures.push(
        `${result.id}: expected ${result.expectStatus}, got ${result.status}`,
      );
    }
    if (result.missingHeaders?.length) {
      failures.push(
        `${result.id}: missing security headers: ${result.missingHeaders.join(", ")}`,
      );
    }
  }

  if (elapsedMs >= SUITE_BUDGET_MS) {
    failures.push(`suite exceeded ${SUITE_BUDGET_MS} ms (took ${elapsedMs} ms)`);
  }

  return {
    ok: failures.length === 0,
    elapsedMs,
    results,
    warnings,
    failures,
  };
}

export function formatReport(report) {
  const lines = [
    `Ciutatis post-deploy smoke (${report.elapsedMs} ms)`,
    "",
  ];

  for (const result of report.results) {
    const status = result.status === null ? "ERR" : String(result.status);
    const mark = resultMark(result, report);
    const detail = result.error
      ? result.error
      : result.missingHeaders?.length
        ? `missing ${result.missingHeaders.join(", ")}`
        : `${result.elapsedMs} ms`;
    lines.push(`${mark}  ${status.padStart(3, " ")}  ${result.id}  ${detail}`);
  }

  if (report.warnings.length) {
    lines.push("", "Warnings:");
    for (const warning of report.warnings) lines.push(`- ${warning}`);
  }

  if (report.failures.length) {
    lines.push("", "Failures:");
    for (const failure of report.failures) lines.push(`- ${failure}`);
    lines.push("", "Smoke failed.");
  } else {
    lines.push("", "Smoke passed.");
  }

  return lines.join("\n");
}

function resultMark(result, report) {
  if (result.error || (result.status !== null && result.status >= 500)) return "FAIL";
  if (result.missingRoute && result.status !== 404) {
    return report.failures.some((item) => item.startsWith(`${result.id}:`))
      ? "FAIL"
      : "WARN";
  }
  if (result.status !== result.expectStatus) return "FAIL";
  if (result.missingHeaders?.length) return "FAIL";
  return "OK";
}

async function probe(check, timeoutMs) {
  const started = Date.now();
  try {
    const response = await fetch(check.url, {
      method: "GET",
      redirect: "manual",
      headers: { "user-agent": USER_AGENT, accept: "*/*" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    await drain(response);
    const missingHeaders = check.checkHeaders
      ? REQUIRED_SECURITY_HEADERS.filter((name) => !response.headers.get(name))
      : [];
    return {
      id: check.id,
      url: check.url,
      expectStatus: check.expectStatus,
      missingRoute: Boolean(check.missingRoute),
      status: response.status,
      missingHeaders,
      elapsedMs: Date.now() - started,
      error: null,
    };
  } catch (error) {
    const message =
      error?.name === "TimeoutError" || error?.name === "AbortError"
        ? `timed out after ${timeoutMs} ms`
        : error instanceof Error
          ? error.message
          : String(error);
    return {
      id: check.id,
      url: check.url,
      expectStatus: check.expectStatus,
      missingRoute: Boolean(check.missingRoute),
      status: null,
      missingHeaders: [],
      elapsedMs: Date.now() - started,
      error: message,
    };
  }
}

async function drain(response) {
  if (!response.body) return;
  try {
    await response.arrayBuffer();
  } catch {
    try {
      await response.body.cancel();
    } catch {
      return;
    }
  }
}

function normalizeOrigin(value, flag) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${flag} must be an absolute URL`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${flag} must use http or https`);
  }
  return parsed.origin;
}

async function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(helpText());
    process.exitCode = 2;
    return;
  }

  if (options.help) {
    console.log(helpText());
    return;
  }

  const report = await runSmoke(options);
  console.log(formatReport(report));
  if (!report.ok) process.exitCode = 1;
}

const invokedDirectly =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  await main(process.argv.slice(2));
}
