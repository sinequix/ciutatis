import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  REPLAYS_ON_ERROR_SAMPLE_RATE,
  REPLAYS_SESSION_SAMPLE_RATE,
  buildLandingClientSentryOptions,
  isSentryReplayBlockedRuntime,
  shouldEnableSentrySessionReplay,
} from "./sentry-client-config";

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

test("production error capture stays configured when replay is off", () => {
  const options = buildLandingClientSentryOptions({
    nodeEnv: "production",
    userAgent: "Mozilla/5.0",
    hostname: "ciutatis.com",
  });

  assert.equal(typeof options.dsn, "string");
  assert.ok(options.dsn.length > 0);
  assert.equal(options.tracesSampleRate, 1.0);
  assert.equal(options.enableLogs, true);
});

test("instrumentation-client does not load replayIntegration", async () => {
  const source = await readFile(join(landingRoot, "instrumentation-client.ts"), "utf8");
  assert.doesNotMatch(source, /replayIntegration/);
  assert.doesNotMatch(source, /Sentry\.Replay/);
  assert.match(source, /buildLandingClientSentryOptions/);
  assert.match(source, /feedbackIntegration/);
});

test("admin and ui browser Sentry configs keep replay sample rates at 0", async () => {
  const files = [
    join(landingRoot, "src/admin/lib/sentry.ts"),
    join(landingRoot, "../../ui/src/lib/sentry.ts"),
  ];

  for (const file of files) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(source, /replayIntegration/, file);
    assert.doesNotMatch(source, /Sentry\.Replay/, file);
    assert.match(source, /replaysSessionSampleRate:\s*0/, file);
    assert.match(source, /replaysOnErrorSampleRate:\s*0/, file);
  }
});
