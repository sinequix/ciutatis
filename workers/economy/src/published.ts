import { RESTRICTED_SERIES, isRestrictedSeries } from "@ciutatis/economy";

import { PANEL_KEY } from "./decide.js";

const TTL_MS = 5 * 60 * 1000;

let cache: { etag: string; checked: number; ids: Set<string> } | null = null;

const restricted = new Set(RESTRICTED_SERIES.map((series) => series.id));

/** True for a series that is never stored nor served, whatever a snapshot holds. */
export const isRestrictedId = (id: string): boolean => restricted.has(id);

/**
 * The series a saved panel may name: the ones in the public snapshot, which is what the panel
 * draws. The catalog of this build is not enough, because the snapshot also holds the series
 * of datasets the catalog does not list, and a panel that uses them would lose widgets.
 *
 * For the same reason there is no fallback: null when the snapshot cannot be read, and the
 * caller refuses to save. It never reads the private snapshot, also on a worker whose switch
 * for it is on, and it leaves out a private series if one ever got into the public file.
 */
export async function publishedIds(raw: R2Bucket | undefined, now = Date.now()): Promise<Set<string> | null> {
  if (cache && now - cache.checked < TTL_MS) return cache.ids;
  try {
    const head = await raw?.head(PANEL_KEY);
    if (!head) return null;
    if (cache?.etag === head.etag) {
      cache.checked = now;
      return cache.ids;
    }
    const object = await raw?.get(PANEL_KEY);
    const packed = (await object?.json()) as { series?: unknown } | undefined;
    if (!Array.isArray(packed?.series)) return null;
    const ids = new Set<string>();
    for (const item of packed.series as Array<{ id?: unknown; sourceId?: unknown } | null>) {
      if (!item || typeof item.id !== "string") continue;
      if (isRestrictedId(item.id) || (typeof item.sourceId === "string" && isRestrictedSeries({ sourceId: item.sourceId }))) continue;
      ids.add(item.id);
    }
    if (ids.size === 0) return null;
    cache = { etag: head.etag, checked: now, ids };
    return ids;
  } catch (error) {
    console.error("[economy] published series not read", error instanceof Error ? error.message : error);
    return null;
  }
}

/** For tests: the next read goes to the bucket. */
export function forgetPublishedIds(): void {
  cache = null;
}
