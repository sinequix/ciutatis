import { RATE_WINDOW_MS, allowRequest } from "@ciutatis/economy";

/**
 * Per-address rate limits for the economy worker.
 *
 * Production stores each window in a Durable Object of the existing
 * `ECONOMY_DECIDE_BUDGET` namespace, one instance per bucket and address, so the
 * count survives isolate eviction and is shared across workers. Tests and a
 * local worker without that binding keep the same window in isolate memory.
 * When the binding is present and the object cannot be reached, the request is
 * refused: the limit fails closed. That refusal says `unreachable`, for the one
 * route that must not be shut by it: cancelling a subscription (billing.ts).
 */

export interface RateLimitAnswer {
  ok: boolean;
  limit: number;
  remaining: number;
  /** Unix seconds when the current window ends. */
  resetAt: number;
  /** Seconds to wait before another request may pass. Zero when `ok`. */
  retryAfter: number;
  /** The refusal is not a count that is used up: the counter could not be reached, so nothing was counted. */
  unreachable?: true;
}

export interface RateLimitCounter {
  admit(limit: number, windowMs: number, now?: number): Promise<RateLimitAnswer>;
}

export interface RateLimitNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): { admit?: RateLimitCounter["admit"] };
}

const MAX_RATE_KEYS = 1024;
const memoryByBucket = new Map<string, Map<string, number[]>>();

export function rateLimitInstance(bucket: string, key: string): string {
  return `rate:${bucket}:${key}`;
}

export function decideWindow(hits: number[], now: number, limit: number, windowMs: number): RateLimitAnswer & { hits: number[] } {
  const decision = allowRequest(hits, now, limit, windowMs);
  const oldest = decision.hits[0] ?? now;
  const resetMs = oldest + windowMs;
  return {
    ok: decision.ok,
    limit,
    remaining: decision.ok ? Math.max(0, limit - decision.hits.length) : 0,
    resetAt: Math.ceil(resetMs / 1000),
    retryAfter: decision.ok ? 0 : Math.max(1, Math.ceil((resetMs - now) / 1000)),
    hits: decision.hits,
  };
}

export function rateLimitHeaders(decision: RateLimitAnswer): Record<string, string> {
  const headers: Record<string, string> = {
    "Retry-After": String(Math.max(decision.ok ? 0 : 1, decision.retryAfter)),
    "X-RateLimit-Limit": String(decision.limit),
    "X-RateLimit-Remaining": String(decision.remaining),
    "X-RateLimit-Reset": String(decision.resetAt),
  };
  if (decision.ok) delete headers["Retry-After"];
  return headers;
}

export function applyRateLimitHeaders(response: Response, decision: RateLimitAnswer): Response {
  for (const [name, value] of Object.entries(rateLimitHeaders(decision))) response.headers.set(name, value);
  return response;
}

function memoryTable(bucket: string): Map<string, number[]> {
  let table = memoryByBucket.get(bucket);
  if (!table) {
    table = new Map();
    memoryByBucket.set(bucket, table);
  }
  return table;
}

function rememberHits(key: string, hits: number[], table: Map<string, number[]>): void {
  table.delete(key);
  if (hits.length === 0) return;
  table.set(key, hits);
  while (table.size > MAX_RATE_KEYS) {
    const oldest = table.keys().next().value;
    if (oldest === undefined) break;
    table.delete(oldest);
  }
}

function admitInMemory(bucket: string, key: string, limit: number, windowMs: number, now: number): RateLimitAnswer {
  const table = memoryTable(bucket);
  const decision = decideWindow(table.get(key) ?? [], now, limit, windowMs);
  rememberHits(key, decision.hits, table);
  return decision;
}

function closedWindow(limit: number, windowMs: number, now: number): RateLimitAnswer {
  return {
    ok: false,
    limit,
    remaining: 0,
    resetAt: Math.ceil((now + windowMs) / 1000),
    retryAfter: Math.max(1, Math.ceil(windowMs / 1000)),
    unreachable: true,
  };
}

function asNamespace(namespace: RateLimitNamespace | undefined): RateLimitNamespace | undefined {
  if (!namespace) return undefined;
  if (typeof namespace.idFromName !== "function" || typeof namespace.get !== "function") return undefined;
  return namespace;
}

/** Counts one request. Uses the Durable Object when it is bound, otherwise isolate memory. */
export async function admitRateLimit(
  namespace: RateLimitNamespace | undefined,
  bucket: string,
  key: string,
  limit: number,
  windowMs: number = RATE_WINDOW_MS,
  now: number = Date.now(),
): Promise<RateLimitAnswer> {
  const bound = asNamespace(namespace);
  if (bound) {
    try {
      const stub = bound.get(bound.idFromName(rateLimitInstance(bucket, key)));
      if (typeof stub.admit === "function") return await stub.admit(limit, windowMs, now);
    } catch {
      return closedWindow(limit, windowMs, now);
    }
  }
  return admitInMemory(bucket, key, limit, windowMs, now);
}

/** Test helper: drop the isolate fallback so one case cannot leak into the next. */
export function resetMemoryRateLimits(): void {
  memoryByBucket.clear();
}
