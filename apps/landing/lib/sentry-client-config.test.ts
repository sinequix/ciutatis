import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  REPLAYS_ON_ERROR_SAMPLE_RATE,
  REPLAYS_SESSION_SAMPLE_RATE,
  buildLandingClientSentryOptions,
  isClientSentryEnabled,
  isLocalhostHostname,
  isSentryReplayBlockedRuntime,
  shouldEnableSentrySessionReplay,
} from "./sentry-client-config";
import {
  buildLandingEdgeSentryOptions,
  buildLandingServerSentryOptions,
  isServerSentryEnabled,
} from "./sentry-server-config";

const landingRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

test("client Sentry config keeps Session Replay off", () => {
  assert.equal(REPLAYS_SESSION_SAMPLE_RATE, 0);
  assert.equal(REPLAYS_ON_ERROR_SAMPLE_RATE, 0);

  const options = buildLandingClientSentryOptions({
    nodeEnv: "production",
    userAgent: "Mozilla/5.0",
    hostname: "ciutatis.com",
  });

  assert.equal(options.replaysSessionSampleRate, 0);
  assert.equal(options.replaysOnErrorSampleRate, 0);
  assert.equal("integrations" in options, false);
});

test("development, HeadlessChrome, and localhost do not start Session Replay", () => {
  const blockedRuntimes = [
    { nodeEnv: "development", userAgent: "Mozilla/5.0", hostname: "ciutatis.com" },
    { nodeEnv: "test", userAgent: "Mozilla/5.0", hostname: "ciutatis.com" },
    { nodeEnv: "production", userAgent: "Mozilla/5.0 HeadlessChrome/120.0.0.0", hostname: "ciutatis.com" },
    { nodeEnv: "production", userAgent: "Mozilla/5.0", hostname: "localhost" },
    { nodeEnv: "production", userAgent: "Mozilla/5.0", hostname: "127.0.0.1" },
  ];

  for (const runtime of blockedRuntimes) {
    assert.equal(isSentryReplayBlockedRuntime(runtime), true, JSON.stringify(runtime));
    assert.equal(shouldEnableSentrySessionReplay(runtime), false, JSON.stringify(runtime));

    const options = buildLandingClientSentryOptions(runtime);
    assert.equal(options.replaysSessionSampleRate, 0, JSON.stringify(runtime));
    assert.equal(options.replaysOnErrorSampleRate, 0, JSON.stringify(runtime));
  }
});

test("client Sentry stays disabled in development, test, and localhost unless explicitly enabled", () => {
  assert.equal(isLocalhostHostname("localhost"), true);
  assert.equal(isLocalhostHostname("127.0.0.1"), true);
  assert.equal(isLocalhostHostname("[::1]"), true);
  assert.equal(isLocalhostHostname("preview.localhost"), true);
  assert.equal(isLocalhostHostname("ciutatis.com"), false);

  const disabledRuntimes = [
    { nodeEnv: "development", hostname: "ciutatis.com" },
    { nodeEnv: "test", hostname: "ciutatis.com" },
    { nodeEnv: "production", hostname: "localhost" },
    { nodeEnv: "production", hostname: "127.0.0.1" },
    { nodeEnv: "production", hostname: "app.localhost" },
    { nodeEnv: "production", hostname: "ciutatis.com", sentryEnabled: "false" },
  ];

  for (const runtime of disabledRuntimes) {
    assert.equal(isClientSentryEnabled(runtime), false, JSON.stringify(runtime));
    const options = buildLandingClientSentryOptions(runtime);
    assert.equal(options.enabled, false, JSON.stringify(runtime));
    assert.equal(options.enableLogs, false, JSON.stringify(runtime));
  }

  const forcedDev = buildLandingClientSentryOptions({
    nodeEnv: "development",
    hostname: "localhost",
    sentryEnabled: "true",
  });
  assert.equal(forcedDev.enabled, true);
  assert.equal(forcedDev.enableLogs, true);
});

test("production error capture stays configured on public and admin hosts", () => {
  const publicOptions = buildLandingClientSentryOptions({
    nodeEnv: "production",
    userAgent: "Mozilla/5.0",
    hostname: "ciutatis.com",
  });

  assert.equal(publicOptions.enabled, true);
  assert.equal(typeof publicOptions.dsn, "string");
  assert.ok(publicOptions.dsn.length > 0);
  assert.equal(publicOptions.tracesSampleRate, 1.0);
  assert.equal(publicOptions.enableLogs, true);

  const adminOptions = buildLandingClientSentryOptions({
    nodeEnv: "production",
    userAgent: "Mozilla/5.0",
    hostname: "admin.ciutatis.com",
  });
  assert.equal(adminOptions.enabled, true);
  assert.equal(adminOptions.enableLogs, true);
  assert.notEqual(adminOptions.dsn, publicOptions.dsn);
});

test("server and edge Sentry stay disabled outside production unless SENTRY_ENABLED=true", () => {
  for (const nodeEnv of ["development", "test", undefined]) {
    assert.equal(isServerSentryEnabled({ NODE_ENV: nodeEnv }), false);
    const serverOpts = buildLandingServerSentryOptions({ NODE_ENV: nodeEnv });
    const edgeOpts = buildLandingEdgeSentryOptions({ NODE_ENV: nodeEnv });
    assert.equal(serverOpts.enabled, false);
    assert.equal(serverOpts.enableLogs, false);
    assert.equal(edgeOpts.enabled, false);
    assert.equal(edgeOpts.enableLogs, false);
  }

  const prodServer = buildLandingServerSentryOptions({ NODE_ENV: "production" });
  const prodEdge = buildLandingEdgeSentryOptions({
    NODE_ENV: "production",
    SENTRY_PROJECT: "ciutatis-admin",
  });
  assert.equal(prodServer.enabled, true);
  assert.equal(prodServer.enableLogs, true);
  assert.equal(prodServer.includeLocalVariables, true);
  assert.equal(prodEdge.enabled, true);
  assert.equal(prodEdge.enableLogs, true);
  assert.notEqual(prodServer.dsn, prodEdge.dsn);

  const disabledProd = buildLandingServerSentryOptions({
    NODE_ENV: "production",
    SENTRY_ENABLED: "false",
  });
  assert.equal(disabledProd.enabled, false);
  assert.equal(disabledProd.enableLogs, false);

  const forcedDev = buildLandingServerSentryOptions({
    NODE_ENV: "development",
    SENTRY_ENABLED: "true",
  });
  assert.equal(forcedDev.enabled, true);
  assert.equal(forcedDev.enableLogs, true);
});

test("instrumentation-client skips feedbackIntegration when disabled and avoids replayIntegration", async () => {
  const source = await readFile(join(landingRoot, "instrumentation-client.ts"), "utf8");
  assert.doesNotMatch(source, /replayIntegration/);
  assert.doesNotMatch(source, /Sentry\.Replay/);
  assert.match(source, /buildLandingClientSentryOptions/);
  assert.match(source, /options\.enabled === false/);
  assert.match(source, /feedbackIntegration/);
});

test("server, edge, and next.config wire guarded Sentry and OpenNext dev proxy", async () => {
  const [serverSource, edgeSource, nextConfigSource] = await Promise.all([
    readFile(join(landingRoot, "sentry.server.config.ts"), "utf8"),
    readFile(join(landingRoot, "sentry.edge.config.ts"), "utf8"),
    readFile(join(landingRoot, "next.config.ts"), "utf8"),
  ]);
  assert.match(serverSource, /buildLandingServerSentryOptions/);
  assert.match(edgeSource, /buildLandingEdgeSentryOptions/);
  assert.match(nextConfigSource, /process\.env\.NODE_ENV === "development"/);
  assert.match(nextConfigSource, /OPENNEXT_CLOUDFLARE_DEV !== "false"/);
  assert.match(nextConfigSource, /initOpenNextCloudflareForDev\(\)\.catch/);
});

test("the admin browser Sentry config keeps replay sample rates at 0", async () => {
  const file = join(landingRoot, "src/admin/lib/sentry.ts");
  const source = await readFile(file, "utf8");
  assert.doesNotMatch(source, /replayIntegration/, file);
  assert.doesNotMatch(source, /Sentry\.Replay/, file);
  assert.match(source, /replaysSessionSampleRate:\s*0/, file);
  assert.match(source, /replaysOnErrorSampleRate:\s*0/, file);
});

test("the inherited ui ships no Sentry browser SDK", async () => {
  // Paperclip removed its own Sentry setup (ui/src/lib/sentry.ts), so ui/ has no
  // replay setting left to check. If a Sentry package comes back to ui/, its
  // config needs the same replay check as the admin one above.
  const manifest = JSON.parse(
    await readFile(join(landingRoot, "../../ui/package.json"), "utf8"),
  ) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  const names = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
  assert.deepEqual(
    names.filter((name) => name.startsWith("@sentry/")),
    [],
  );
});
