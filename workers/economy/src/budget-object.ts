import { DurableObject } from "cloudflare:workers";

import { takeFromBudget, type BudgetAnswer } from "./budget.js";
import { decideWindow, type RateLimitAnswer } from "./rate-limit.js";

const DAY_PREFIX = "day:";
const HITS_KEY = "hits";

/**
 * The daily count of model runs for the whole worker (budget.ts). One instance, "all", serves every isolate. A
 * Durable Object runs one request at a time, so the read and the write of the count cannot interleave.
 *
 * The same class also stores per-address rate-limit windows. Those instances are named `rate:<bucket>:<address>`,
 * so a cold start or another isolate still sees the same count.
 */
export class DecideBudget extends DurableObject {
  async take(day: string, cap: number, runs = 1): Promise<BudgetAnswer> {
    const key = `${DAY_PREFIX}${day}`;
    const used = (await this.ctx.storage.get<number>(key)) ?? 0;
    if (used === 0) {
      // First call of a new day: forget the earlier days.
      const earlier = await this.ctx.storage.list({ prefix: DAY_PREFIX });
      const stale = [...earlier.keys()].filter((name) => name !== key);
      if (stale.length > 0) await this.ctx.storage.delete(stale);
    }
    const { answer, next } = takeFromBudget(used, cap, runs);
    if (next !== used) await this.ctx.storage.put(key, next);
    return answer;
  }

  async admit(limit: number, windowMs: number, now = Date.now()): Promise<RateLimitAnswer> {
    const stored = await this.ctx.storage.get<number[]>(HITS_KEY);
    const hits = Array.isArray(stored) ? stored.filter((stamp) => typeof stamp === "number") : [];
    const decision = decideWindow(hits, now, limit, windowMs);
    if (decision.hits.length === 0) await this.ctx.storage.delete(HITS_KEY);
    else await this.ctx.storage.put(HITS_KEY, decision.hits);
    return {
      ok: decision.ok,
      limit: decision.limit,
      remaining: decision.remaining,
      resetAt: decision.resetAt,
      retryAfter: decision.retryAfter,
    };
  }
}
