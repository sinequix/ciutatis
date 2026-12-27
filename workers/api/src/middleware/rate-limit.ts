import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../lib/types.js";
import { connectionOf, overLimit, type Limit } from "../auth/rate-limit.js";

/**
 * Per-IP limit for a public write. Use it only when a refused body may count:
 * portal creates and comments still count after the body is well formed, so a
 * typo does not use up an attempt.
 */
export function publicIpRateLimit(limit: Limit): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const limited = await overLimit(c, [[limit, connectionOf(c)]]);
    if (limited) return limited;
    await next();
  };
}
