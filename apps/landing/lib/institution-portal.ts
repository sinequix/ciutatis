// The portal of one institution: what the public API says of it and of its public requests.
// Types only from the shared package: its index also brings the validators, which this page does not need.
import type {
  PublicInstitutionSummary,
  PublicIntakeMode,
  PublicRequestCategory,
  PublicRequestCreateInput,
  PublicRequestDetail,
  PublicRequestMetrics,
  PublicRequestStatus,
  PublicRequestSummary,
  PublicRequestTimelineEvent,
  PublicRequestUpdate,
} from "@ciutatis/civic-shared";
import type { Locale } from "./routes";

export type {
  PublicInstitutionSummary,
  PublicIntakeMode,
  PublicRequestDetail,
  PublicRequestMetrics,
  PublicRequestSummary,
  PublicRequestTimelineEvent,
  PublicRequestUpdate,
};

/** "missing" is the API saying there is no such request; "failed" is not having been able to ask. */
export type RequestLookup =
  | { status: "found"; request: PublicRequestDetail }
  | { status: "missing" }
  | { status: "failed" };

/** "missing" is the API saying there is no such institution; "failed" is not having been able to ask. */
export type InstitutionLookup =
  | { status: "found"; institution: PublicInstitutionSummary }
  | { status: "missing" }
  | { status: "failed" };

function isInstitution(value: unknown): value is PublicInstitutionSummary {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string" && typeof row.name === "string" && typeof row.slug === "string";
}

function isRequest(value: unknown): value is PublicRequestSummary {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return typeof row.publicId === "string" && typeof row.publicTitle === "string" && typeof row.publicStatus === "string";
}

function isTimelineEvent(value: unknown): value is PublicRequestTimelineEvent {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === "string" && typeof row.kind === "string" && typeof row.at === "string" && typeof row.body === "string";
}

function isMetrics(value: unknown): value is PublicRequestMetrics {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return typeof row.elapsedMs === "number";
}

function asRequestDetail(value: unknown): PublicRequestDetail | null {
  if (!isRequest(value)) return null;
  const row = value as unknown as Record<string, unknown>;
  if (typeof row.publicDescription !== "string" || !Array.isArray(row.updates)) return null;
  const timeline = Array.isArray(row.timeline) ? row.timeline.filter(isTimelineEvent) : [];
  const metrics = isMetrics(row.metrics)
    ? row.metrics
    : { elapsedMs: 0, firstResponseMs: null, resolvedMs: null };
  return { ...(value as PublicRequestDetail), timeline, metrics };
}

/** `base` is the origin to ask: none in the browser, the API's own on the server. */
export async function fetchInstitution(slug: string, options?: { base?: string; signal?: AbortSignal }): Promise<InstitutionLookup> {
  try {
    const response = await fetch(`${options?.base ?? ""}/api/public/institutions/${encodeURIComponent(slug)}`, {
      headers: { accept: "application/json" },
      signal: options?.signal,
    });
    if (response.status === 404) return { status: "missing" };
    if (!response.ok) return { status: "failed" };
    const body: unknown = await response.json();
    return isInstitution(body) ? { status: "found", institution: body } : { status: "failed" };
  } catch {
    return { status: "failed" };
  }
}

/** One public request, with its timeline. The slug of the page must be the institution of the request. */
export async function fetchPublicRequest(
  publicId: string,
  options?: { slug?: string; base?: string; signal?: AbortSignal },
): Promise<RequestLookup> {
  try {
    const response = await fetch(`${options?.base ?? ""}/api/public/requests/${encodeURIComponent(publicId)}`, {
      headers: { accept: "application/json" },
      credentials: "include",
      signal: options?.signal,
    });
    if (response.status === 404) return { status: "missing" };
    if (!response.ok) return { status: "failed" };
    const body = asRequestDetail(await response.json());
    if (!body) return { status: "failed" };
    if (options?.slug && body.institutionSlug !== options.slug) return { status: "missing" };
    return { status: "found", request: body };
  } catch {
    return { status: "failed" };
  }
}

/** The public requests of an institution, newest change first as the API orders them. Null when they could not be read. */
export async function fetchInstitutionRequests(slug: string, options?: { signal?: AbortSignal }): Promise<PublicRequestSummary[] | null> {
  try {
    const response = await fetch(`/api/public/requests?institutionSlug=${encodeURIComponent(slug)}`, {
      headers: { accept: "application/json" },
      signal: options?.signal,
    });
    if (!response.ok) return null;
    const body: unknown = await response.json();
    return Array.isArray(body) ? body.filter(isRequest) : null;
  } catch {
    return null;
  }
}

export const REQUEST_STATUS_LABEL: Record<Locale, Record<PublicRequestStatus, string>> = {
  es: {
    received: "Recibido",
    triage: "En clasificación",
    routed: "Derivado",
    in_progress: "En curso",
    waiting_on_city: "Esperando a la institución",
    resolved: "Resuelto",
    closed: "Cerrado",
  },
  en: {
    received: "Received",
    triage: "Being sorted",
    routed: "Routed",
    in_progress: "In progress",
    waiting_on_city: "Waiting on the institution",
    resolved: "Resolved",
    closed: "Closed",
  },
};

export const REQUEST_CATEGORY_LABEL: Record<Locale, Record<PublicRequestCategory, string>> = {
  es: {
    infrastructure: "Infraestructura",
    sanitation: "Residuos y saneamiento",
    mobility: "Movilidad",
    safety: "Seguridad",
    permits: "Permisos y habilitaciones",
    housing: "Vivienda",
    environment: "Ambiente",
    corruption: "Corrupción",
    other: "Otro",
  },
  en: {
    infrastructure: "Infrastructure",
    sanitation: "Waste and sanitation",
    mobility: "Mobility",
    safety: "Safety",
    permits: "Permits",
    housing: "Housing",
    environment: "Environment",
    corruption: "Corruption",
    other: "Other",
  },
};

/** The categories a request can be sent under, in the order the API lists them. */
export const REQUEST_CATEGORIES = Object.keys(REQUEST_CATEGORY_LABEL.es) as PublicRequestCategory[];

/** What a person writes in the form, as typed. */
export interface RequestDraft {
  title: string;
  description: string;
  category: string;
  locationLabel: string;
}

export const EMPTY_REQUEST_DRAFT: RequestDraft = { title: "", description: "", category: "", locationLabel: "" };

/** The lengths the API accepts, counted after trimming. */
export const REQUEST_LIMITS = {
  title: { min: 4, max: 180 },
  description: { min: 12, max: 8000 },
  locationLabel: { max: 180 },
} as const;

export type RequestField = keyof RequestDraft;
export type RequestFieldError = "tooShort" | "tooLong" | "required";

/** What is wrong with a draft, by field. Empty when the API would take it. */
export function validateRequestDraft(draft: RequestDraft): Partial<Record<RequestField, RequestFieldError>> {
  const errors: Partial<Record<RequestField, RequestFieldError>> = {};
  const title = draft.title.trim().length;
  if (title === 0) errors.title = "required";
  else if (title < REQUEST_LIMITS.title.min) errors.title = "tooShort";
  else if (title > REQUEST_LIMITS.title.max) errors.title = "tooLong";
  const description = draft.description.trim().length;
  if (description === 0) errors.description = "required";
  else if (description < REQUEST_LIMITS.description.min) errors.description = "tooShort";
  else if (description > REQUEST_LIMITS.description.max) errors.description = "tooLong";
  if (!(REQUEST_CATEGORIES as string[]).includes(draft.category)) errors.category = "required";
  if (draft.locationLabel.trim().length > REQUEST_LIMITS.locationLabel.max) errors.locationLabel = "tooLong";
  return errors;
}

/** Who a request is sent as. A request with a name and an email, the API's "guest", is not offered here. */
export type RequestMode = "account" | "anonymous";

/** The body the API takes for a draft that passed validateRequestDraft. */
export function requestBody(
  draft: RequestDraft,
  context: { slug: string; locale: Locale; mode: RequestMode; sourcePath: string },
): PublicRequestCreateInput {
  const location = draft.locationLabel.trim();
  return {
    institutionSlug: context.slug,
    submissionMode: context.mode,
    title: draft.title.trim(),
    description: draft.description.trim(),
    category: draft.category as PublicRequestCategory,
    locationLabel: location || null,
    locale: context.locale,
    sourcePath: context.sourcePath.startsWith("/") ? context.sourcePath.slice(0, 2048) : "/",
  };
}

/**
 * What became of a request that was sent.
 * - invalid: the API did not take it as written.
 * - missing: the institution is not there any more.
 * - unavailable: the institution has nobody to take requests.
 * - signIn: it was sent as an account and there is no session.
 * - rateLimited: too many from this connection; `waitMinutes` says how long.
 * - refused: any other refusal (a 4xx). Nothing was created.
 * - failed: no answer, a server error, or an answer that is not the API's. The request may have been created all the same.
 */
export type SubmitOutcome =
  | { ok: true; publicId: string; identifier: string | null }
  | { ok: false; reason: "invalid" | "missing" | "unavailable" | "signIn" | "rateLimited" | "refused" | "failed"; waitMinutes: number };

/** Never throws. */
export async function submitRequest(body: PublicRequestCreateInput): Promise<SubmitOutcome> {
  const failed = (reason: Exclude<SubmitOutcome, { ok: true }>["reason"], waitMinutes = 0): SubmitOutcome => ({ ok: false, reason, waitMinutes });
  try {
    const response = await fetch("/api/public/requests", {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
    });
    if (response.status === 429) {
      const seconds = Number(response.headers.get("retry-after")) || 60;
      return failed("rateLimited", Math.max(1, Math.ceil(seconds / 60)));
    }
    if (response.status === 400) return failed("invalid");
    if (response.status === 404) return failed("missing");
    if (response.status === 409) return failed("unavailable");
    if (response.status === 403 && body.submissionMode === "account") return failed("signIn");
    if (response.status >= 400 && response.status < 500) return failed("refused");
    if (!response.ok) return failed("failed");
    const data = (await response.json().catch(() => null)) as { publicId?: unknown; identifier?: unknown } | null;
    if (!data || typeof data.publicId !== "string" || !data.publicId) return failed("failed");
    return { ok: true, publicId: data.publicId, identifier: typeof data.identifier === "string" ? data.identifier : null };
  } catch {
    return failed("failed");
  }
}

/** The label of a status or a category; a value the page does not know yet is shown as the API wrote it. */
export function requestStatusLabel(locale: Locale, status: string): string {
  return (REQUEST_STATUS_LABEL[locale] as Record<string, string>)[status] ?? status.replace(/_/g, " ");
}

export function requestCategoryLabel(locale: Locale, category: string): string {
  return (REQUEST_CATEGORY_LABEL[locale] as Record<string, string>)[category] ?? category.replace(/_/g, " ");
}

/** A request that needs nothing more from anybody. */
export function isRequestFinished(status: string): boolean {
  return status === "resolved" || status === "closed";
}

/** The colour of an institution, only when it is a plain hex colour: it goes into a style attribute. */
export function brandColor(value: string | null | undefined): string | null {
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value : null;
}

/** The logo of an institution, only when it is a path of this site's API. */
export function logoPath(value: string | null | undefined): string | null {
  return value && /^\/api\/assets\/[A-Za-z0-9-]+\/content$/.test(value) ? value : null;
}
