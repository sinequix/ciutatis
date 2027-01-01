import { Hono } from "hono";
import { publicContributions } from "@ciutatis/db-cloudflare";
import type { AppContext, AppEnv } from "../lib/types.js";
import { LIMITS, connectionOf, overLimit } from "../auth/rate-limit.js";

// Public "Collaborate" intake: citizens drop a document, we recognise exact
// re-uploads (no reprocessing cost) and otherwise parse + process it through
// Superparser. This worker is a thin, guarded proxy — Superparser owns the
// hashing, dedup, and extraction.
//
// When SUPERPARSER_URL is empty the worker keeps the contribution in R2 for
// manual review instead of answering 503. Workers AI stays off this path.

const PUBLIC_COMPANY_ID = "public-contributions";
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_URL_LENGTH = 2048;
const MAX_TITLE_LENGTH = 200;
const MAX_NOTES_LENGTH = 2000;
const PENDING_PREFIX = "collaborate/pending";

const SUPERPARSER_EXTENSIONS = ["pdf", "csv", "xlsx", "xls", "txt", "md", "json"];
const SUPERPARSER_CONTENT_TYPES = [
  "application/pdf",
  "text/csv",
  "text/plain",
  "text/markdown",
  "application/json",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/octet-stream", // browsers fall back to this for some files
];

const FALLBACK_PDF_TYPES = new Set(["application/pdf"]);
const FALLBACK_CSV_TYPES = new Set(["text/csv", "application/csv"]);

type FallbackKind = "pdf" | "csv";

type PendingManifest = {
  submissionId: string;
  mode: "manual_review";
  status: "pending_review";
  receivedAt: string;
  kind: "file" | "link";
  filename?: string;
  contentType?: string;
  size?: number;
  sha256?: string;
  objectKey?: string;
  url?: string;
  title?: string;
  notes?: string;
  actorUserId?: string;
};

function parserBaseUrl(raw: string | undefined): string {
  return raw?.trim().replace(/\/+$/, "") ?? "";
}

function mediaType(raw: string | undefined): string {
  return (raw ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
}

function extensionOf(filename: string): string {
  const base = filename.split(/[/\\]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase();
}

function safeFilename(name: string): string {
  const base = (name.split(/[/\\]/).pop() ?? "document").trim();
  const cleaned = base.replace(/[^\w.\- ()]/g, "_").slice(0, 180);
  return cleaned || "document";
}

function asUploadedFile(value: unknown): File | null {
  if (value !== null && typeof value === "object" && "arrayBuffer" in value && "size" in value && "name" in value) {
    return value as File;
  }
  return null;
}

async function sha256Hex(data: BufferSource): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function looksLikePdf(bytes: Uint8Array): boolean {
  let offset = 0;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) offset = 3;
  return (
    bytes.length >= offset + 4 &&
    bytes[offset] === 0x25 &&
    bytes[offset + 1] === 0x50 &&
    bytes[offset + 2] === 0x44 &&
    bytes[offset + 3] === 0x46
  );
}

function looksLikeCsv(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  if (bytes.includes(0)) return false;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return text.trim().length > 0;
  } catch {
    return false;
  }
}

function fallbackKind(filename: string, contentType: string): FallbackKind | null {
  const ext = extensionOf(filename);
  const mime = mediaType(contentType);
  if (ext === "pdf" && FALLBACK_PDF_TYPES.has(mime)) return "pdf";
  if (ext === "csv" && FALLBACK_CSV_TYPES.has(mime)) return "csv";
  return null;
}

function isPrivateHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host === "::1") return true;
  if (host === "0.0.0.0") return true;
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4) return false;
  const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

function parsePublicHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (!parsed.hostname || isPrivateHostname(parsed.hostname)) return null;
  return parsed.toString();
}

function clip(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, max);
}

async function attributeContribution(
  c: AppContext,
  row: {
    contentHash: string;
    filename: string;
    contentType: string | null;
    status: string;
    documentId: string | null;
    classificationLabel: string | null;
  },
) {
  const actor = c.get("actor");
  if (actor.type !== "board" || !actor.userId) return;
  try {
    await c.get("db").insert(publicContributions).values({
      userId: actor.userId,
      contentHash: row.contentHash,
      filename: row.filename,
      contentType: row.contentType,
      status: row.status,
      documentId: row.documentId,
      classificationLabel: row.classificationLabel,
    });
  } catch {
    // Attribution is non-critical.
  }
}

async function storePending(
  bucket: R2Bucket,
  manifest: PendingManifest,
  file?: { bytes: ArrayBuffer; contentType: string; objectKey: string },
) {
  if (file) {
    await bucket.put(file.objectKey, file.bytes, {
      httpMetadata: { contentType: file.contentType },
      customMetadata: { submissionId: manifest.submissionId, status: manifest.status },
    });
  }
  const manifestKey = `${PENDING_PREFIX}/${manifest.submissionId}/manifest.json`;
  try {
    await bucket.put(manifestKey, JSON.stringify(manifest), {
      httpMetadata: { contentType: "application/json" },
      customMetadata: { submissionId: manifest.submissionId, status: manifest.status },
    });
  } catch (error) {
    if (file) {
      try {
        await bucket.delete(file.objectKey);
      } catch {
        // Best-effort cleanup of the orphaned object.
      }
    }
    throw error;
  }
}

/**
 * Takes the person out of the manifest of a document they sent for review, when their account is deleted. The
 * document and what it says of itself stay: only who sent it goes. A manifest that is not there, or that names
 * nobody, is left as it is, so asking twice changes nothing. It throws when the bucket does not take the write.
 */
export async function forgetContributor(bucket: R2Bucket, submissionId: string): Promise<void> {
  const manifestKey = `${PENDING_PREFIX}/${submissionId}/manifest.json`;
  const stored = await bucket.get(manifestKey);
  if (!stored) return;
  const manifest = JSON.parse(await stored.text()) as PendingManifest;
  if (manifest.actorUserId === undefined) return;
  delete manifest.actorUserId;
  await bucket.put(manifestKey, JSON.stringify(manifest), {
    httpMetadata: { contentType: "application/json" },
    customMetadata: { submissionId: manifest.submissionId, status: manifest.status },
  });
}

async function handleManualReview(c: AppContext) {
  const bucket = c.env.ASSETS;
  if (!bucket) {
    return c.json({ error: "Contribution storage isn't available yet.", code: "assets_unconfigured" }, 503);
  }

  const contentType = mediaType(c.req.header("content-type"));
  let uploaded: File | null = null;
  let urlRaw: string | undefined;
  let title: string | undefined;
  let notes: string | undefined;

  if (contentType === "application/json") {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected a JSON body with a public URL." }, 400);
    }
    if (!body || typeof body !== "object") {
      return c.json({ error: "Expected a JSON body with a public URL." }, 400);
    }
    const record = body as Record<string, unknown>;
    urlRaw = typeof record.url === "string" ? record.url : typeof record.link === "string" ? record.link : undefined;
    title = clip(record.title, MAX_TITLE_LENGTH);
    notes = clip(record.notes ?? record.description, MAX_NOTES_LENGTH);
  } else {
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      return c.json({ error: "Expected a multipart form upload or a JSON body with a public URL." }, 400);
    }
    uploaded = asUploadedFile(form.get("file"));
    const formUrl = form.get("url") ?? form.get("link");
    urlRaw = typeof formUrl === "string" ? formUrl : undefined;
    title = clip(form.get("title"), MAX_TITLE_LENGTH);
    notes = clip(form.get("notes") ?? form.get("description"), MAX_NOTES_LENGTH);
  }

  const submissionId = crypto.randomUUID();
  const receivedAt = new Date().toISOString();
  const actor = c.get("actor");
  const actorUserId = actor.type === "board" ? actor.userId : undefined;

  if (uploaded) {
    if (uploaded.size === 0) {
      return c.json({ error: "The uploaded file is empty." }, 400);
    }
    if (uploaded.size > MAX_UPLOAD_BYTES) {
      return c.json(
        { error: `File is too large. The maximum is ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.` },
        413,
      );
    }

    const filename = safeFilename(uploaded.name);
    const kind = fallbackKind(filename, uploaded.type);
    if (!kind) {
      return c.json(
        { error: "Unsupported file type. Upload a PDF or CSV whose MIME type and extension match." },
        415,
      );
    }

    const bytes = await uploaded.arrayBuffer();
    if (bytes.byteLength === 0) {
      return c.json({ error: "The uploaded file is empty." }, 400);
    }
    if (bytes.byteLength > MAX_UPLOAD_BYTES) {
      return c.json(
        { error: `File is too large. The maximum is ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.` },
        413,
      );
    }

    const view = new Uint8Array(bytes);
    const contentOk = kind === "pdf" ? looksLikePdf(view) : looksLikeCsv(view);
    if (!contentOk) {
      return c.json(
        { error: "The file contents do not match the declared PDF or CSV type." },
        415,
      );
    }

    const storedType = kind === "pdf" ? "application/pdf" : "text/csv";
    const objectKey = `${PENDING_PREFIX}/${submissionId}/document.${kind}`;
    const hash = await sha256Hex(bytes);
    const manifest: PendingManifest = {
      submissionId,
      mode: "manual_review",
      status: "pending_review",
      receivedAt,
      kind: "file",
      filename,
      contentType: storedType,
      size: bytes.byteLength,
      sha256: hash,
      objectKey,
      title,
      notes,
      actorUserId,
    };

    try {
      await storePending(bucket, manifest, { bytes, contentType: storedType, objectKey });
    } catch {
      return c.json({ error: "Couldn't store the contribution. Please try again shortly." }, 502);
    }

    await attributeContribution(c, {
      contentHash: hash,
      filename,
      contentType: storedType,
      status: "pending_review",
      documentId: submissionId,
      classificationLabel: null,
    });

    return c.json({ submissionId, mode: "manual_review", status: "pending_review" }, 202);
  }

  if (!urlRaw) {
    return c.json({ error: "Attach a PDF or CSV under the 'file' field, or send a public URL." }, 400);
  }

  const url = parsePublicHttpUrl(urlRaw);
  if (!url) {
    return c.json({ error: "Send a public http or https URL." }, 400);
  }

  const hash = await sha256Hex(new TextEncoder().encode(url));
  const manifest: PendingManifest = {
    submissionId,
    mode: "manual_review",
    status: "pending_review",
    receivedAt,
    kind: "link",
    url,
    title,
    notes,
    sha256: hash,
    actorUserId,
  };

  try {
    await storePending(bucket, manifest);
  } catch {
    return c.json({ error: "Couldn't store the contribution. Please try again shortly." }, 502);
  }

  await attributeContribution(c, {
    contentHash: hash,
    filename: title ?? url,
    contentType: "text/uri-list",
    status: "pending_review",
    documentId: submissionId,
    classificationLabel: null,
  });

  return c.json({ submissionId, mode: "manual_review", status: "pending_review" }, 202);
}

async function handleSuperparser(c: AppContext, baseUrl: string) {
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    return c.json({ error: "Expected a multipart form upload." }, 400);
  }

  const uploaded = asUploadedFile(form.get("file"));
  if (!uploaded) {
    return c.json({ error: "Attach a document under the 'file' field." }, 400);
  }
  if (uploaded.size === 0) {
    return c.json({ error: "The uploaded file is empty." }, 400);
  }
  if (uploaded.size > MAX_UPLOAD_BYTES) {
    return c.json(
      { error: `File is too large. The maximum is ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.` },
      413,
    );
  }

  const ext = (uploaded.name.split(".").pop() ?? "").toLowerCase();
  const typeAllowed =
    SUPERPARSER_CONTENT_TYPES.includes(uploaded.type) || SUPERPARSER_EXTENSIONS.includes(ext);
  if (!typeAllowed) {
    return c.json(
      { error: "Unsupported file type. Upload a PDF, spreadsheet, or text document." },
      415,
    );
  }

  const upstream = new FormData();
  upstream.append("company_id", PUBLIC_COMPANY_ID);
  upstream.append("file", uploaded, uploaded.name);

  const headers: Record<string, string> = {};
  if (c.env.SUPERPARSER_SHARED_SECRET) {
    headers["Authorization"] = `Bearer ${c.env.SUPERPARSER_SHARED_SECRET}`;
  }

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/v1/collaborate`, {
      method: "POST",
      body: upstream,
      headers,
    });
  } catch {
    return c.json({ error: "Couldn't reach the document parser. Please try again shortly." }, 502);
  }

  const text = await response.text();
  if (!response.ok) {
    return c.json(
      { error: "The document parser couldn't process this file.", detail: text.slice(0, 500) },
      response.status === 401 ? 502 : (response.status as 400 | 413 | 415 | 422 | 500),
    );
  }

  const actor = c.get("actor");
  if (actor.type === "board" && actor.userId) {
    try {
      const payload = JSON.parse(text) as {
        status?: string;
        contentHash?: string;
        document?: { id?: string; classification?: { label?: string } | null } | null;
      };
      await attributeContribution(c, {
        contentHash: payload.contentHash ?? "",
        filename: uploaded.name,
        contentType: uploaded.type || null,
        status: payload.status ?? "ingested",
        documentId: payload.document?.id ?? null,
        classificationLabel: payload.document?.classification?.label ?? null,
      });
    } catch {
      // Swallow — attribution is non-critical.
    }
  }

  return new Response(text, {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

export function collaborateRoutes() {
  const app = new Hono<AppEnv>();

  app.post("/", async (c) => {
    const limited = await overLimit(c, [[LIMITS.publicCollaborateByConnection, connectionOf(c)]]);
    if (limited) return limited;

    const baseUrl = parserBaseUrl(c.env.SUPERPARSER_URL);
    if (baseUrl) return handleSuperparser(c, baseUrl);
    return handleManualReview(c);
  });

  return app;
}
