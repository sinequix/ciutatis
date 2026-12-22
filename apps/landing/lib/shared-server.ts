import { cache } from "react";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { isShareId } from "@ciutatis/economy";
import { answerFrom, type SharedAnswer } from "../app/economy/shared";
import { SITE_URL } from "./site-meta";

/**
 * A published panel, read by the page's server for its title, its description and its 404. The numbers
 * are read by the browser. When this cannot read it, the page still goes out, without a title of its
 * own, and the browser asks: a fault of ours must not say that a panel is gone.
 */

const TIMEOUT_MS = 4000;

type Fetcher = { fetch: (url: string, init: RequestInit) => Promise<Response> };

/**
 * The economy worker. In production it is a binding of `wrangler.toml` (`ECONOMY`): both workers are in the
 * zone of ciutatis.com, and there a `fetch` to its public address does not reach the other worker. In local it
 * is `ECONOMY_API_BASE`, the same variable that `next.config.ts` reads.
 */
async function economyWorker(): Promise<{ base: string; worker: Fetcher } | null> {
  const local = (process.env.ECONOMY_API_BASE ?? "").replace(/\/$/, "");
  if (local) return { base: local, worker: { fetch: (url, init) => fetch(url, init) } };
  try {
    const { env } = await getCloudflareContext({ async: true });
    const { ECONOMY } = env as { ECONOMY?: Fetcher };
    return ECONOMY ? { base: SITE_URL, worker: ECONOMY } : null;
  } catch {
    return null;
  }
}

/** Null when it could not be asked. `cache` makes the metadata and the page of one request share the answer. */
export const readSharedOnServer = cache(async (id: string): Promise<SharedAnswer | null> => {
  if (!isShareId(id)) return { ok: false, problem: "gone" };
  try {
    const economy = await economyWorker();
    if (!economy) return null;
    const answer = await answerFrom(await economy.worker.fetch(`${economy.base}/api/economy/shares/${id}`, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) }));
    return !answer.ok && answer.problem === "unavailable" ? null : answer;
  } catch {
    return null;
  }
});
