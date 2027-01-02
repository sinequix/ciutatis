import * as Sentry from "@sentry/nextjs";
import { buildLandingEdgeSentryOptions } from "./lib/sentry-server-config";

Sentry.init(buildLandingEdgeSentryOptions());
