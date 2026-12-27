// Public Collaborate intake: Superparser proxy, or R2 manual review when the parser URL is empty.
// Run: cd workers/api && pnpm exec vitest run src/routes/collaborate.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { LIMITS } from "../auth/rate-limit.js";
import type { Env } from "../lib/types.js";
import { createTestD1, createTestKV } from "../test-support/sqlite-d1.js";

const START = new Date("2026-12-27T12:00:00.000Z");
const PDF_BYTES = new TextEncoder().encode("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const CSV_BYTES = new TextEncoder().encode("agency,amount\nTandil,100\n");

type StoredObject = { body: string; contentType?: string };

function createTestR2(): R2Bucket & { objects: Map<string, StoredObject> } {
  const objects = new Map<string, StoredObject>();
  return {
    objects,
    put: async (key: string, value: ArrayBuffer | ArrayBufferView | string, options?: { httpMetadata?: { contentType?: string } }) => {
      const body =
        typeof value === "string"
          ? value
          : value instanceof ArrayBuffer
            ? new TextDecoder().decode(value)
            : new TextDecoder().decode(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
      objects.set(key, { body, contentType: options?.httpMetadata?.contentType });
      return { key } as R2Object;
    },
    get: async (key: string) => {
      const stored = objects.get(key);
      if (!stored) return null;
      return { key, text: async () => stored.body } as unknown as R2ObjectBody;
    },
    delete: async (key: string) => {
      objects.delete(key);
    },
  } as unknown as R2Bucket & { objects: Map<string, StoredObject> };
}

let app: ReturnType<typeof createApp>;
let env: Env;
let r2: ReturnType<typeof createTestR2>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: START });
  vi.spyOn(console, "error").mockImplementation(() => {});
  app = createApp();
  r2 = createTestR2();
  env = {
    DB: createTestD1(),
    CIUTATIS_SESSIONS: createTestKV(),
    ASSETS: r2,
    BETTER_AUTH_SECRET: "test-secret",
    DEPLOYMENT_MODE: "authenticated",
    SUPERPARSER_URL: "",
  } as unknown as Env;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function post(options: {
  body?: BodyInit;
  headers?: Record<string, string>;
  ip?: string;
} = {}) {
  const response = await app.request(
    "https://ciutatis.com/api/public/collaborate",
    {
      method: "POST",
      headers: {
        "cf-connecting-ip": options.ip ?? "203.0.113.1",
        ...(options.headers ?? {}),
      },
      body: options.body,
    },
    env,
  );
  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  return { status: response.status, json, headers: response.headers };
}

function fileForm(file: File) {
  const form = new FormData();
  form.append("file", file, file.name);
  return form;
}

describe("POST /api/public/collaborate with SUPERPARSER_URL empty", () => {
  it("stores a valid PDF in R2 and answers 202 for manual review", async () => {
    const file = new File([PDF_BYTES], "presupuesto.pdf", { type: "application/pdf" });
    const result = await post({ body: fileForm(file) });

    expect(result.status).toBe(202);
    expect(result.json).toMatchObject({ mode: "manual_review", status: "pending_review" });
    expect(typeof result.json?.submissionId).toBe("string");

    const submissionId = String(result.json?.submissionId);
    const manifest = r2.objects.get(`collaborate/pending/${submissionId}/manifest.json`);
    const stored = r2.objects.get(`collaborate/pending/${submissionId}/document.pdf`);
    expect(manifest?.body).toContain(submissionId);
    expect(manifest?.body).toContain("manual_review");
    expect(stored?.contentType).toBe("application/pdf");
    expect(stored?.body.startsWith("%PDF")).toBe(true);
  });

  it("stores a valid CSV in R2 and answers 202 for manual review", async () => {
    const file = new File([CSV_BYTES], "gastos.csv", { type: "text/csv" });
    const result = await post({ body: fileForm(file) });

    expect(result.status).toBe(202);
    expect(result.json?.mode).toBe("manual_review");
    const submissionId = String(result.json?.submissionId);
    expect(r2.objects.get(`collaborate/pending/${submissionId}/document.csv`)?.body).toContain("Tandil");
  });

  it("stores a public link and metadata for manual review", async () => {
    const result = await post({
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        url: "https://example.gov.ar/presupuesto.pdf",
        title: "Presupuesto 2026",
        notes: "Publicado en el boletin",
      }),
    });

    expect(result.status).toBe(202);
    expect(result.json).toMatchObject({ mode: "manual_review" });
    const submissionId = String(result.json?.submissionId);
    const manifest = JSON.parse(r2.objects.get(`collaborate/pending/${submissionId}/manifest.json`)?.body ?? "{}") as {
      kind?: string;
      url?: string;
      title?: string;
    };
    expect(manifest).toMatchObject({
      kind: "link",
      url: "https://example.gov.ar/presupuesto.pdf",
      title: "Presupuesto 2026",
    });
  });

  it("rejects a file whose MIME type or extension is not an allowed PDF or CSV", async () => {
    const mismatch = new File([PDF_BYTES], "notes.txt", { type: "application/pdf" });
    const wrongMime = new File([PDF_BYTES], "presupuesto.pdf", { type: "text/plain" });
    const html = new File(["<html></html>"], "page.html", { type: "text/html" });

    expect((await post({ body: fileForm(mismatch) })).status).toBe(415);
    expect((await post({ body: fileForm(wrongMime) })).status).toBe(415);
    expect((await post({ body: fileForm(html) })).status).toBe(415);
    expect(r2.objects.size).toBe(0);
  });

  it("rejects a PDF whose contents are not a PDF", async () => {
    const file = new File(["not a pdf"], "presupuesto.pdf", { type: "application/pdf" });
    const result = await post({ body: fileForm(file) });
    expect(result.status).toBe(415);
    expect(r2.objects.size).toBe(0);
  });

  it("rejects a file larger than 10 MB", async () => {
    const bytes = new Uint8Array(10 * 1024 * 1024 + 1);
    bytes.set(PDF_BYTES, 0);
    const file = new File([bytes], "huge.pdf", { type: "application/pdf" });
    const result = await post({ body: fileForm(file) });
    expect(result.status).toBe(413);
    expect(r2.objects.size).toBe(0);
  });

  it("uses the shared public-write rate limit", async () => {
    const file = () => new File([PDF_BYTES], "presupuesto.pdf", { type: "application/pdf" });
    for (let i = 0; i < LIMITS.publicCollaborateByConnection.max; i++) {
      expect((await post({ body: fileForm(file()) })).status).toBe(202);
    }
    const blocked = await post({ body: fileForm(file()) });
    expect(blocked.status).toBe(429);
    expect(blocked.json).toMatchObject({ code: "rate_limited" });
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});

describe("POST /api/public/collaborate with SUPERPARSER_URL set", () => {
  it("keeps proxying the file to Superparser", async () => {
    env.SUPERPARSER_URL = "https://parser.example";
    env.SUPERPARSER_SHARED_SECRET = "shared";
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ status: "ingested", contentHash: "abc", document: { id: "doc-1" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const file = new File([PDF_BYTES], "presupuesto.pdf", { type: "application/pdf" });
    const result = await post({ body: fileForm(file) });

    expect(result.status).toBe(200);
    expect(result.json).toMatchObject({ status: "ingested" });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://parser.example/v1/collaborate");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer shared");
    expect(r2.objects.size).toBe(0);
  });
});
