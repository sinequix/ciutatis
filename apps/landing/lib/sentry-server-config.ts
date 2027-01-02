const PUBLIC_DSN =
  "https://dbe2a85e0768cbf6427765b62a2a920c@o4510991955263488.ingest.us.sentry.io/4511718039289856";
const ADMIN_DSN =
  "https://8308468049519770565f0442f19a7862@o4510991955263488.ingest.us.sentry.io/4511718399541253";

export type LandingServerSentryEnv = {
  NODE_ENV?: string;
  SENTRY_ENABLED?: string;
  SENTRY_DSN?: string;
  NEXT_PUBLIC_SENTRY_DSN?: string;
  SENTRY_PROJECT?: string;
  SENTRY_ENVIRONMENT?: string;
};

export function isServerSentryEnabled(
  env: LandingServerSentryEnv = process.env,
): boolean {
  return (
    env.SENTRY_ENABLED === "true" ||
    (env.NODE_ENV === "production" && env.SENTRY_ENABLED !== "false")
  );
}

export function resolveServerDsn(
  env: LandingServerSentryEnv = process.env,
): string {
  return (
    env.SENTRY_DSN ??
    env.NEXT_PUBLIC_SENTRY_DSN ??
    (env.SENTRY_PROJECT === "ciutatis-admin" ? ADMIN_DSN : PUBLIC_DSN)
  );
}

export function buildLandingServerSentryOptions(
  env: LandingServerSentryEnv = process.env,
) {
  const enabled = isServerSentryEnabled(env);
  return {
    dsn: resolveServerDsn(env),
    enabled,
    environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
    sendDefaultPii: true,
    enableLogs: enabled,
    includeLocalVariables: true,
    tracesSampleRate: 1.0,
  };
}

export function buildLandingEdgeSentryOptions(
  env: LandingServerSentryEnv = process.env,
) {
  const enabled = isServerSentryEnabled(env);
  return {
    dsn: resolveServerDsn(env),
    enabled,
    environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
    sendDefaultPii: true,
    enableLogs: enabled,
    tracesSampleRate: 1.0,
  };
}
