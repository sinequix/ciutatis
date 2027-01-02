import * as Sentry from "@sentry/nextjs";
import { buildLandingServerSentryOptions } from "./lib/sentry-server-config";

/**
 * Next.js server runtime for landing + admin host.
 * Sentry stays off outside production unless SENTRY_ENABLED="true".
 */
Sentry.init(buildLandingServerSentryOptions());
