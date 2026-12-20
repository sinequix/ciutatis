import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { backfill } from "./backfill.js";
import { WORLD_BANK_GEM_SOURCE_ID } from "./catalog.js";
import { memoryRawStore, mergeRawIndex, rawIndexKey, rawKey, recordingFetch, replayingFetch, workerRawStore, type RawEntry } from "./raw-store.js";
import { MemoryStore } from "./store.js";

const VINTAGE = "2026-12-18";
const body = JSON.stringify([
  { page: 1, pages: 1, per_page: 1000, total: 3 },
  [
    { indicator: { id: "DSTKMKTXD" }, country: { id: "AR" }, countryiso3code: "ARG", date: "2026M03", value: 120.5 },
    { indicator: { id: "DSTKMKTXD" }, country: { id: "AR" }, countryiso3code: "ARG", date: "2026M02", value: 110.25 },
    { indicator: { id: "DSTKMKTXD" }, country: { id: "AR" }, countryiso3code: "ARG", date: "2026M01", value: null },
  ],
]);

describe("raw store", () => {
  it("gives one address one key inside a vintage, and a key the worker's route accepts", async () => {
    const url = "https://api.worldbank.org/v2/country/ARG/indicator/DSTKMKTXD?source=15&format=json";
    const key = await rawKey(VINTAGE, url);
    assert.match(key, /^raw\/2026-12-18\/api\.worldbank\.org\/[0-9a-f]{40}$/);
    assert.equal(await rawKey(VINTAGE, url), key);
    assert.notEqual(await rawKey(VINTAGE, `${url}&x=1`), key);
    assert.notEqual(await rawKey("2026-12-19", url), key);
    // The route's own pattern for keys.
    assert.match(key, /^(?:raw|snapshots)\/[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*){0,6}$/i);
    assert.match(rawIndexKey(VINTAGE), /^raw\/2026-12-18\/index\.json$/);
    await assert.rejects(() => rawKey("../etc", url));
    assert.throws(() => rawIndexKey("today"));
  });

  it("stores a download before the parser sees it, and parses the same rows from the store alone", async () => {
    const store = memoryRawStore();
    const entries: RawEntry[] = [];
    let asked = 0;
    const source: typeof fetch = async () => {
      asked += 1;
      return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    };
    const options = { from: "2026-01-01", vintage: VINTAGE, only: [WORLD_BANK_GEM_SOURCE_ID] };
    const recorded = await backfill(new MemoryStore(), { ...options, fetchImpl: recordingFetch(store, VINTAGE, entries, source) });
    assert.equal(asked, 1);
    assert.equal(entries.length, 1);
    assert.equal(store.files.size, 1);
    assert.equal(entries[0]?.bytes, new TextEncoder().encode(body).byteLength);
    assert.match(entries[0]?.sha256 ?? "", /^[0-9a-f]{64}$/);
    assert.equal(store.files.get(entries[0]?.key ?? "")?.url, entries[0]?.url);
    assert.equal(recorded.observations.length, 2);

    // The second run has no source to ask.
    const read: Array<number | null> = [];
    const replayed = await backfill(new MemoryStore(), { ...options, fetchImpl: replayingFetch(store, VINTAGE, (_url, bytes) => read.push(bytes)) });
    assert.equal(asked, 1);
    assert.deepEqual(replayed.observations, recorded.observations);
    assert.deepEqual(read, [entries[0]?.bytes]);
  });

  it("does not parse a download the store refused, and reports a file that was never stored", async () => {
    const refusing = { get: async () => null, put: async () => Promise.reject(new Error("raw store 503 writing")) };
    const source: typeof fetch = async () => new Response(body, { status: 200 });
    await assert.rejects(() => recordingFetch(refusing, VINTAGE, [], source)("https://example.org/a"), /raw store 503/);
    // An answer that is not a success is passed on and not stored.
    const store = memoryRawStore();
    const failing: typeof fetch = async () => new Response("no", { status: 500 });
    assert.equal((await recordingFetch(store, VINTAGE, [], failing)("https://example.org/a")).status, 500);
    assert.equal(store.files.size, 0);
    assert.equal((await replayingFetch(store, VINTAGE)("https://example.org/never")).status, 504);
  });

  it("keeps one line per key in the list of a vintage and drops what is not an entry", () => {
    const entry = (key: string, bytes: number): RawEntry => ({ key, url: `https://example.org/${key}`, status: 200, bytes, sha256: "ab", contentType: "application/json", storedAt: "2026-12-19T00:00:00.000Z" });
    const merged = mergeRawIndex({ entries: [entry("raw/b", 1), "junk", { key: 4 }, entry("raw/a", 2)] }, [entry("raw/b", 9)]);
    assert.deepEqual(merged.map((item) => [item.key, item.bytes]), [["raw/a", 2], ["raw/b", 9]]);
    assert.deepEqual(mergeRawIndex("not a list", []), []);
  });

  it("talks to the worker's routes with the ingest token and reads a missing file as none", async () => {
    const calls: Array<{ url: string; method: string; token: string | null; source: string | null }> = [];
    const worker: typeof fetch = async (input, init) => {
      const headers = new Headers(init?.headers);
      calls.push({ url: String(input), method: init?.method ?? "GET", token: headers.get("x-economy-ingest"), source: headers.get("x-economy-source-url") });
      if ((init?.method ?? "GET") === "PUT") return new Response("{}", { status: 201 });
      return String(input).endsWith("/missing") ? new Response("{}", { status: 404 }) : new Response("abc");
    };
    const store = workerRawStore("http://127.0.0.1:8791/", "t0ken", worker);
    await store.put("raw/2026-12-18/example.org/aa", new Uint8Array([1, 2]), { url: "https://example.org/x", contentType: "text/plain" });
    assert.equal(await store.get("raw/2026-12-18/example.org/missing"), null);
    assert.deepEqual([...((await store.get("raw/2026-12-18/example.org/aa")) ?? [])], [97, 98, 99]);
    assert.deepEqual(calls[0], { url: "http://127.0.0.1:8791/api/economy/store/raw/2026-12-18/example.org/aa", method: "PUT", token: "t0ken", source: "https://example.org/x" });
    assert.ok(calls.every((call) => call.token === "t0ken"));
    const broken = workerRawStore("http://127.0.0.1:8791", "t0ken", async () => new Response("no", { status: 500 }));
    await assert.rejects(() => broken.get("raw/x"), /raw store 500/);
    await assert.rejects(() => broken.put("raw/x", new Uint8Array(), { url: "", contentType: "" }), /raw store 500/);
  });
});
