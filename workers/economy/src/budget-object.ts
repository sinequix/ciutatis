import { DurableObject } from "cloudflare:workers";

import { takeFromBudget, type BudgetAnswer } from "./budget.js";

const DAY_PREFIX = "day:";

/**
 * The daily count of model runs for the whole worker (budget.ts). One instance, "all", serves every isolate. A
 * Durable Object runs one request at a time, so the read and the write of the count cannot interleave.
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
}
