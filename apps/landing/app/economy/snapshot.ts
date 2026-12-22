import { IndexedStore, SeriesIndex, isoDay, type PackedSnapshot, type SourceRun } from "@ciutatis/economy";
import { DECIDE_BASE } from "./model";

/** The numbers the page draws: where they come from, and what the panel reads of them. */

const SNAPSHOT_TIMEOUT_MS = 6000;

export interface Snapshot {
  index: SeriesIndex;
  store: IndexedStore;
  runs: SourceRun[];
  /** The date of the data. */
  today: string;
  extent: { from: string; to: string };
  points: number;
}

export function shiftMonths(iso: string, months: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

export function packedFrom(value: unknown): PackedSnapshot | null {
  return value && typeof value === "object" && (value as { format?: unknown }).format === "packed-1" ? (value as PackedSnapshot) : null;
}

export function readSnapshot(packed: PackedSnapshot): Snapshot {
  const index = new SeriesIndex(packed);
  const today = index.vintage;
  const first = index.extent()?.from;
  return {
    index,
    store: new IndexedStore(index),
    runs: packed.runs,
    today,
    extent: { from: first != null ? isoDay(first) : shiftMonths(today, -120), to: today },
    points: packed.data.reduce((total, item) => total + item.t.length, 0),
  };
}

/**
 * The snapshot the economy worker serves from the R2 bucket, in a build with that route.
 * The copy bundled with the page otherwise, and whenever the route does not answer with a snapshot.
 */
export async function loadSnapshot(): Promise<Snapshot> {
  if (DECIDE_BASE) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), SNAPSHOT_TIMEOUT_MS);
    try {
      const response = await fetch(`${DECIDE_BASE}/panel`, { signal: controller.signal, credentials: "omit" });
      const packed = response.ok ? packedFrom(await response.json()) : null;
      if (packed) return readSnapshot(packed);
    } catch {
      // No route, a slow one or a body that is not a snapshot: the bundled copy below.
    } finally {
      window.clearTimeout(timer);
    }
  }
  const mod: unknown = await import("@ciutatis/economy/panel.json");
  const packed = packedFrom(mod) ?? packedFrom((mod as { default?: unknown }).default);
  if (!packed) throw new Error("snapshot");
  return readSnapshot(packed);
}
