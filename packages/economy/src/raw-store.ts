/**
 * Where the files the connectors download are kept: the R2 bucket, reached
 * through the economy worker's store routes. A download is stored before it is
 * parsed, and a later run can parse the stored files without asking any source
 * again. Nothing here imports Node: it runs in a worker and in the backfill script.
 */

/** One stored download: what was asked, what came back and where it is kept. */
export interface RawEntry {
  key: string;
  url: string;
  status: number;
  bytes: number;
  sha256: string;
  contentType: string;
  storedAt: string;
}

export interface RawStore {
  get(key: string): Promise<Uint8Array | null>;
  put(key: string, body: Uint8Array, meta: { url: string; contentType: string }): Promise<void>;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as ArrayBuffer);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/**
 * The key of a download: `raw/<vintage>/<host>/<hash of the address>`.
 * One address has one key inside a vintage, so a second run replaces the file instead of adding one.
 */
export async function rawKey(vintage: string, url: string): Promise<string> {
  if (!ISO_DAY.test(vintage)) throw new Error(`vintage is not a day: ${vintage}`);
  const host = new URL(url).host.toLowerCase().replace(/[^a-z0-9.-]/g, "-") || "unknown";
  const hash = await sha256Hex(new TextEncoder().encode(url));
  return `raw/${vintage}/${host}/${hash.slice(0, 40)}`;
}

/** The list of what a vintage holds. */
export function rawIndexKey(vintage: string): string {
  if (!ISO_DAY.test(vintage)) throw new Error(`vintage is not a day: ${vintage}`);
  return `raw/${vintage}/index.json`;
}

/**
 * A `fetch` that stores every successful answer before handing it to the parser.
 * A file that could not be stored is an error: nothing is parsed that the bucket does not hold.
 */
export function recordingFetch(store: RawStore, vintage: string, entries: RawEntry[], fetchImpl: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    const url = urlOf(input);
    const response = await fetchImpl(input, init);
    if (!response.ok) return response;
    const body = new Uint8Array(await response.arrayBuffer());
    const contentType = response.headers.get("content-type") ?? "application/octet-stream";
    const key = await rawKey(vintage, url);
    await store.put(key, body, { url, contentType });
    entries.push({ key, url, status: response.status, bytes: body.byteLength, sha256: await sha256Hex(body), contentType, storedAt: new Date().toISOString() });
    return new Response(body as unknown as BodyInit, { status: response.status, headers: { "content-type": contentType } });
  };
}

/**
 * A `fetch` that asks no source: it answers with the file stored for that address in that vintage.
 * An address that was never stored answers 504, which the connectors report as a failed source.
 */
export function replayingFetch(store: RawStore, vintage: string, onRead?: (url: string, bytes: number | null) => void): typeof fetch {
  return async (input) => {
    const url = urlOf(input);
    const body = await store.get(await rawKey(vintage, url));
    onRead?.(url, body ? body.byteLength : null);
    if (!body) return new Response(null, { status: 504, statusText: "not in the raw store" });
    return new Response(body as unknown as BodyInit, { status: 200 });
  };
}

/** Adds what a run stored to the list of the vintage. An address stored again replaces its line. */
export function mergeRawIndex(existing: unknown, added: RawEntry[]): RawEntry[] {
  const kept = new Map<string, RawEntry>();
  const previous = existing && typeof existing === "object" && Array.isArray((existing as { entries?: unknown }).entries) ? (existing as { entries: unknown[] }).entries : [];
  for (const item of [...previous, ...added]) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Partial<RawEntry>;
    if (typeof entry.key !== "string" || typeof entry.url !== "string") continue;
    kept.set(entry.key, {
      key: entry.key,
      url: entry.url,
      status: Number(entry.status) || 0,
      bytes: Number(entry.bytes) || 0,
      sha256: typeof entry.sha256 === "string" ? entry.sha256 : "",
      contentType: typeof entry.contentType === "string" ? entry.contentType : "",
      storedAt: typeof entry.storedAt === "string" ? entry.storedAt : "",
    });
  }
  return [...kept.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/**
 * The bucket as the economy worker's store routes show it. `base` is the worker's origin
 * and `token` its ingest token; without a valid one the routes answer 404 like any unknown path.
 */
export function workerRawStore(base: string, token: string, fetchImpl: typeof fetch = fetch): RawStore {
  const origin = base.replace(/\/$/, "");
  const address = (key: string) => `${origin}/api/economy/store/${key}`;
  return {
    async get(key) {
      const response = await fetchImpl(address(key), { headers: { "x-economy-ingest": token } });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`raw store ${response.status} reading ${key}`);
      return new Uint8Array(await response.arrayBuffer());
    },
    async put(key, body, meta) {
      const response = await fetchImpl(address(key), {
        method: "PUT",
        headers: { "x-economy-ingest": token, "content-type": meta.contentType || "application/octet-stream", "x-economy-source-url": meta.url.slice(0, 1024) },
        body: body as unknown as BodyInit,
      });
      if (!response.ok) throw new Error(`raw store ${response.status} writing ${key}`);
    },
  };
}

/** A store in memory, for tests and for a run with no bucket. */
export function memoryRawStore(): RawStore & { files: Map<string, { body: Uint8Array; url: string; contentType: string }> } {
  const files = new Map<string, { body: Uint8Array; url: string; contentType: string }>();
  return {
    files,
    async get(key) {
      return files.get(key)?.body ?? null;
    },
    async put(key, body, meta) {
      files.set(key, { body, ...meta });
    },
  };
}
