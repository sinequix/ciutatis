import { createEconomyApp, type EconomyEnv } from "./app.js";
import { storeFor } from "./store-for.js";

export { EconomyGuide } from "./agent.js";
export { DecideBudget } from "./budget-object.js";

export default {
  async fetch(request: Request, env: EconomyEnv, ctx: ExecutionContext): Promise<Response> {
    const store = await storeFor(env);
    // `ctx` is what lets a route go on after its answer went out (billing.ts asks the payment provider that way).
    return createEconomyApp(store, env).fetch(request, env, ctx);
  },

  async scheduled(_controller: ScheduledController, env: EconomyEnv): Promise<void> {
    // Phase 1 backfill is the Node script. A cron must not fetch sources.
    if (env.ECONOMY_INGEST_ENABLED !== "true") return;
  },

  async queue(batch: MessageBatch, _env: EconomyEnv): Promise<void> {
    // Phase 1 does not write rows from the queue. Ack so a stray message does not retry.
    for (const message of batch.messages) message.ack();
  },
};
