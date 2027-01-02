import * as Sentry from "@sentry/nextjs";
import { stashAccountLink } from "./lib/account";
import { buildLandingClientSentryOptions } from "./lib/sentry-client-config";

// Before Sentry starts: it records addresses, and the links in the account emails carry a token.
stashAccountLink();

const options = buildLandingClientSentryOptions({
  nodeEnv: process.env.NODE_ENV,
  userAgent: typeof navigator !== "undefined" ? navigator.userAgent : undefined,
  hostname: typeof window !== "undefined" ? window.location.hostname : undefined,
});

Sentry.init({
  ...options,
  integrations:
    options.enabled === false
      ? []
      : [
          Sentry.feedbackIntegration({
            colorScheme: "light",
            autoInject: true,
          }),
        ],
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
