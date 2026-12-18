import { loadSnapshot, type EconomyStore, type SnapshotFile } from "@ciutatis/economy";
import snapshotJson from "@ciutatis/economy/snapshot.json";

import { D1EconomyStore } from "./d1.js";
import type { EconomyEnv } from "./app.js";

const snapshot = snapshotJson as SnapshotFile;
let fallback: Promise<EconomyStore> | null = null;

export async function storeFor(env: EconomyEnv): Promise<EconomyStore> {
  if (env.DB) {
    const remote = new D1EconomyStore(env.DB);
    const count = await remote.countSeries();
    if (count > 0) return remote;
  }
  if (!fallback) fallback = loadSnapshot(snapshot);
  return fallback;
}
