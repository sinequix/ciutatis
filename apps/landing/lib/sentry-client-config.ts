const PUBLIC_DSN =
  "https://dbe2a85e0768cbf6427765b62a2a920c@o4510991955263488.ingest.us.sentry.io/4511718039289856";
const ADMIN_DSN =
  "https://8308468049519770565f0442f19a7862@o4510991955263488.ingest.us.sentry.io/4511718399541253";

/** Session Replay stays off. Non-zero rates consume the org quota. */
export const REPLAYS_SESSION_SAMPLE_RATE = 0;
export const REPLAYS_ON_ERROR_SAMPLE_RATE = 0;

export type LandingClientSentryRuntime = {
  nodeEnv?: string;
  userAgent?: string;
  hostname?: string;
  sentryEnabled?: string;
  sentryEnvironment?: string;
};

export function resolveClientDsn(hostname?: string): string {
  const host = (hostname ?? "").toLowerCase();
  if (host === "admin.ciutatis.com" || host.startsWith("admin.")) {
    return process.env.NEXT_PUBLIC_SENTRY_ADMIN_DSN ?? ADMIN_DSN;
  }
  return (
    process.env.NEXT_PUBLIC_SENTRY_DSN ??
    process.env.SENTRY_DSN ??
    PUBLIC_DSN
  );
}

export function isLocalhostHostname(hostname?: string): boolean {
  const normalized = (hostname ?? "").trim().toLowerCase();
  return (
    normalized === "localhost" ||
    normalized === "127.0.0.1" ||
    normalized === "[::1]" ||
    normalized === "::1" ||
    normalized.endsWith(".localhost")
  );
}

/**
 * Client Sentry stays off outside production and on localhost/loopback hosts
 * unless NEXT_PUBLIC_SENTRY_ENABLED="true" explicitly opts in.
 */
export function isClientSentryEnabled(
  runtime: LandingClientSentryRuntime = {},
): boolean {
  const flag = runtime.sentryEnabled ?? process.env.NEXT_PUBLIC_SENTRY_ENABLED;
  if (flag === "true") return true;
  if (flag === "false") return false;

  const nodeEnv = runtime.nodeEnv ?? process.env.NODE_ENV;
  if (nodeEnv !== "production") return false;

  if (isLocalhostHostname(runtime.hostname)) return false;

  return true;
}

/**
 * Replay must stay off in local, test, and headless browsers even if a later
 * change raises the sample rates. Production error capture stays independent.
 */
export function isSentryReplayBlockedRuntime(
  runtime: LandingClientSentryRuntime = {},
): boolean {
  const nodeEnv = runtime.nodeEnv ?? process.env.NODE_ENV;
  if (nodeEnv !== "production") return true;

  const userAgent = runtime.userAgent ?? "";
  if (userAgent.includes("HeadlessChrome")) return true;

  if (isLocalhostHostname(runtime.hostname)) {
    return true;
  }

  return false;
}

export function shouldEnableSentrySessionReplay(
  runtime: LandingClientSentryRuntime = {},
): boolean {
  if (isSentryReplayBlockedRuntime(runtime)) return false;
  return REPLAYS_SESSION_SAMPLE_RATE > 0 || REPLAYS_ON_ERROR_SAMPLE_RATE > 0;
}

export function buildLandingClientSentryOptions(
  runtime: LandingClientSentryRuntime = {},
) {
  const enabled = isClientSentryEnabled(runtime);
  const replayEnabled = enabled && shouldEnableSentrySessionReplay(runtime);

  return {
    dsn: resolveClientDsn(runtime.hostname),
    enabled,
    environment:
      runtime.sentryEnvironment ??
      process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ??
      runtime.nodeEnv ??
      process.env.NODE_ENV,
    sendDefaultPii: true,
    enableLogs: enabled,
    // Full capture for the public site launch; dial down if volume gets costly.
    tracesSampleRate: 1.0,
    replaysSessionSampleRate: replayEnabled ? REPLAYS_SESSION_SAMPLE_RATE : 0,
    replaysOnErrorSampleRate: replayEnabled ? REPLAYS_ON_ERROR_SAMPLE_RATE : 0,
  };
}
