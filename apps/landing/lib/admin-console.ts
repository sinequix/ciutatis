// Phase 1 of the native Next.js admin console: session, public operational lists, and sign-in.
// Types only from the shared package: its index also brings the validators, which this page does not need.
import type {
  PublicInstitutionSummary,
  PublicIntakeMode,
  PublicRequestStatus,
  PublicRequestSummary,
} from "@ciutatis/civic-shared";
import type { AccountUser } from "./account";

export type { PublicInstitutionSummary, PublicRequestSummary };

export const ADMIN_PAGE_SIZE = 20;
export const STATUS_PAGE_HREF = "https://status.ciutatis.com";
export const OPENAPI_HREF = "/api/public/openapi.json";
export const OPERATOR_SESSION_PATH = "/api/auth/get-session";
export const CITIZEN_SESSION_PATH = "/api/public/auth/session";

export const PENDING_TRIAGE_STATUSES = ["received", "triage"] as const;
export type PendingTriageStatus = (typeof PENDING_TRIAGE_STATUSES)[number];

export interface OperatorSession {
  session: { id: string; userId: string };
  user: { id: string; email: string | null; name: string | null; isInstanceAdmin: boolean };
}

export type OperatorSessionRead =
  | { known: true; session: OperatorSession | null }
  | { known: false };

export type CitizenSessionRead =
  | { known: true; user: AccountUser | null }
  | { known: false };

/** Who is here, once both session endpoints have answered. */
export type AdminViewer =
  | { kind: "anonymous" }
  | { kind: "unknown" }
  | {
      kind: "signed-in";
      userId: string;
      name: string | null;
      email: string | null;
      isInstanceAdmin: boolean;
      /** `operator` when `/api/auth/get-session` accepted the cookie; `citizen` when only the public session did. */
      source: "operator" | "citizen";
    };

export interface ListPage<T> {
  items: T[];
  total: number;
  nextCursor: number | null;
  limit: number;
  cursor: number;
}

export type ListRead<T> = { status: "ok"; page: ListPage<T> } | { status: "failed" };

export type ApiHealthRead =
  | { status: "ok"; version: string; deploymentMode: string }
  | { status: "failed" };

export type InstitutionStatus = {
  acceptingRequests: boolean | null;
  intakeMode: PublicIntakeMode | null;
};

export type SignInOutcome = { ok: true } | { ok: false; reason: "invalid" | "limited" | "failed"; waitMinutes: number };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object";
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** The board session of `ciutatis-admin-api`. Null when the body is not that session. */
export function parseOperatorSession(value: unknown): OperatorSession | null {
  if (!isRecord(value)) return null;
  const nested = isRecord(value.data) ? parseOperatorSession(value.data) : null;
  if (nested) return nested;
  const sessionValue = value.session;
  const userValue = value.user;
  if (!isRecord(sessionValue) || !isRecord(userValue)) return null;
  if (typeof sessionValue.id !== "string" || typeof sessionValue.userId !== "string") return null;
  if (typeof userValue.id !== "string") return null;
  return {
    session: { id: sessionValue.id, userId: sessionValue.userId },
    user: {
      id: userValue.id,
      email: asString(userValue.email),
      name: asString(userValue.name),
      isInstanceAdmin: userValue.isInstanceAdmin === true,
    },
  };
}

export function parseCitizenUser(value: unknown): AccountUser | null {
  if (!isRecord(value) || !isRecord(value.user)) return null;
  const user = value.user;
  if (typeof user.id !== "string" || !user.id) return null;
  if (typeof user.name !== "string" || typeof user.email !== "string") return null;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    emailVerified: typeof user.emailVerified === "boolean" ? user.emailVerified : undefined,
  };
}

/**
 * A failed read is not a signed-out visitor. The operator session wins when it is present:
 * that is the cookie the admin API itself treats as a board actor.
 */
export function resolveAdminViewer(operator: OperatorSessionRead, citizen: CitizenSessionRead): AdminViewer {
  if (operator.known && operator.session) {
    const citizenUser = citizen.known ? citizen.user : null;
    return {
      kind: "signed-in",
      userId: operator.session.user.id,
      name: operator.session.user.name ?? citizenUser?.name ?? null,
      email: operator.session.user.email ?? citizenUser?.email ?? null,
      isInstanceAdmin: operator.session.user.isInstanceAdmin,
      source: "operator",
    };
  }
  if (citizen.known && citizen.user) {
    return {
      kind: "signed-in",
      userId: citizen.user.id,
      name: citizen.user.name,
      email: citizen.user.email,
      isInstanceAdmin: false,
      source: "citizen",
    };
  }
  if (!operator.known || !citizen.known) return { kind: "unknown" };
  return { kind: "anonymous" };
}

/** Instance admins and board operators see the operational console. A citizen session is a read-only triage view. */
export function adminViewMode(viewer: AdminViewer): "console" | "triage" | null {
  if (viewer.kind !== "signed-in") return null;
  return viewer.source === "operator" || viewer.isInstanceAdmin ? "console" : "triage";
}

export function isPendingHumanTriage(status: string): boolean {
  return (PENDING_TRIAGE_STATUSES as readonly string[]).includes(status);
}

export function isInstitution(value: unknown): value is PublicInstitutionSummary {
  if (!isRecord(value)) return false;
  return typeof value.id === "string" && typeof value.name === "string" && typeof value.slug === "string";
}

export function isRequest(value: unknown): value is PublicRequestSummary {
  if (!isRecord(value)) return false;
  return typeof value.publicId === "string" && typeof value.publicTitle === "string" && typeof value.publicStatus === "string";
}

export function parseLimit(raw: string | number | undefined, fallback = ADMIN_PAGE_SIZE): number {
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(value) || value < 1) return fallback;
  return Math.min(value, 100);
}

export function parseCursor(raw: string | number | undefined): number {
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(value) || value < 0) return 0;
  return value;
}

export function institutionsQuery(options: { q?: string; cursor?: number; limit?: number } = {}): string {
  const params = new URLSearchParams();
  const q = options.q?.trim();
  if (q) params.set("q", q);
  params.set("limit", String(parseLimit(options.limit)));
  params.set("cursor", String(parseCursor(options.cursor)));
  return `/api/public/institutions?${params.toString()}`;
}

export function requestsQuery(
  options: {
    q?: string;
    status?: string;
    institutionSlug?: string;
    cursor?: number;
    limit?: number;
  } = {},
): string {
  const params = new URLSearchParams();
  const q = options.q?.trim();
  if (q) params.set("q", q);
  if (options.status) params.set("status", options.status);
  if (options.institutionSlug) params.set("institutionSlug", options.institutionSlug);
  params.set("limit", String(parseLimit(options.limit)));
  params.set("cursor", String(parseCursor(options.cursor)));
  return `/api/public/requests?${params.toString()}`;
}

/** The cursor of `Link: <url>; rel="next"`, or null when there is no next page. */
export function nextCursorFromLink(link: string | null): number | null {
  if (!link) return null;
  const match = /<([^>]+)>\s*;\s*rel="next"/i.exec(link);
  if (!match) return null;
  try {
    const url = new URL(match[1], "https://ciutatis.com");
    return parseCursor(url.searchParams.get("cursor") ?? undefined);
  } catch {
    return null;
  }
}

export function parseListPage<T>(
  body: unknown,
  headers: { get(name: string): string | null },
  isItem: (value: unknown) => value is T,
  cursor: number,
  limit: number,
): ListPage<T> | null {
  if (!Array.isArray(body)) return null;
  const items = body.filter(isItem);
  const totalHeader = Number(headers.get("X-Total-Count"));
  const total = Number.isInteger(totalHeader) && totalHeader >= 0 ? totalHeader : items.length;
  return {
    items,
    total,
    nextCursor: nextCursorFromLink(headers.get("Link")),
    limit,
    cursor,
  };
}

async function readJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

export async function readOperatorSession(signal?: AbortSignal): Promise<OperatorSessionRead> {
  try {
    const response = await fetch(OPERATOR_SESSION_PATH, {
      credentials: "include",
      headers: { accept: "application/json" },
      signal,
    });
    if (response.status === 401) return { known: true, session: null };
    if (!response.ok) return { known: false };
    const session = parseOperatorSession(await readJson(response));
    return session ? { known: true, session } : { known: false };
  } catch {
    return { known: false };
  }
}

export async function readCitizenSession(signal?: AbortSignal): Promise<CitizenSessionRead> {
  try {
    const response = await fetch(CITIZEN_SESSION_PATH, {
      credentials: "include",
      headers: { accept: "application/json" },
      signal,
    });
    if (!response.ok) return { known: false };
    const body = await readJson(response);
    if (!isRecord(body) || !("user" in body)) return { known: false };
    if (body.user == null) return { known: true, user: null };
    const user = parseCitizenUser(body);
    return user ? { known: true, user } : { known: false };
  } catch {
    return { known: false };
  }
}

export async function readAdminViewer(signal?: AbortSignal): Promise<AdminViewer> {
  const [operator, citizen] = await Promise.all([readOperatorSession(signal), readCitizenSession(signal)]);
  return resolveAdminViewer(operator, citizen);
}

async function readList<T>(
  path: string,
  isItem: (value: unknown) => value is T,
  cursor: number,
  limit: number,
  signal?: AbortSignal,
): Promise<ListRead<T>> {
  try {
    const response = await fetch(path, { headers: { accept: "application/json" }, signal });
    if (!response.ok) return { status: "failed" };
    const page = parseListPage(await readJson(response), response.headers, isItem, cursor, limit);
    return page ? { status: "ok", page } : { status: "failed" };
  } catch {
    return { status: "failed" };
  }
}

export async function fetchInstitutionsPage(
  options: { q?: string; cursor?: number; limit?: number; signal?: AbortSignal } = {},
): Promise<ListRead<PublicInstitutionSummary>> {
  const limit = parseLimit(options.limit);
  const cursor = parseCursor(options.cursor);
  return readList(institutionsQuery({ ...options, cursor, limit }), isInstitution, cursor, limit, options.signal);
}

export async function fetchRequestsPage(
  options: {
    q?: string;
    status?: string;
    institutionSlug?: string;
    cursor?: number;
    limit?: number;
    signal?: AbortSignal;
  } = {},
): Promise<ListRead<PublicRequestSummary>> {
  const limit = parseLimit(options.limit);
  const cursor = parseCursor(options.cursor);
  return readList(requestsQuery({ ...options, cursor, limit }), isRequest, cursor, limit, options.signal);
}

export async function fetchInstitutionStatus(slug: string, signal?: AbortSignal): Promise<InstitutionStatus> {
  try {
    const response = await fetch(`/api/public/institutions/${encodeURIComponent(slug)}`, {
      headers: { accept: "application/json" },
      signal,
    });
    if (!response.ok) return { acceptingRequests: null, intakeMode: null };
    const body = await readJson(response);
    if (!isInstitution(body)) return { acceptingRequests: null, intakeMode: null };
    const intakeMode = body.intakeMode === "agent" || body.intakeMode === "human_triage" ? body.intakeMode : null;
    return {
      acceptingRequests: typeof body.acceptingRequests === "boolean" ? body.acceptingRequests : null,
      intakeMode,
    };
  } catch {
    return { acceptingRequests: null, intakeMode: null };
  }
}

const INSTITUTION_STATUS_CONCURRENCY = 4;

export async function fetchInstitutionStatuses(
  slugs: string[],
  signal?: AbortSignal,
): Promise<Record<string, InstitutionStatus>> {
  const entries: Array<readonly [string, InstitutionStatus]> = [];
  let next = 0;
  async function worker() {
    while (next < slugs.length) {
      const index = next;
      next += 1;
      const slug = slugs[index];
      if (!slug) return;
      entries[index] = [slug, await fetchInstitutionStatus(slug, signal)];
    }
  }
  const workers = Array.from({ length: Math.min(INSTITUTION_STATUS_CONCURRENCY, slugs.length) }, () => worker());
  await Promise.all(workers);
  return Object.fromEntries(entries);
}

export async function fetchApiHealth(signal?: AbortSignal): Promise<ApiHealthRead> {
  try {
    const response = await fetch("/api/health", { headers: { accept: "application/json" }, signal });
    if (!response.ok) return { status: "failed" };
    const body = await readJson(response);
    if (!isRecord(body) || body.status !== "ok") return { status: "failed" };
    return {
      status: "ok",
      version: typeof body.version === "string" ? body.version : "",
      deploymentMode: typeof body.deploymentMode === "string" ? body.deploymentMode : "",
    };
  } catch {
    return { status: "failed" };
  }
}

async function postSignIn(path: string, body: Record<string, unknown>): Promise<SignInOutcome> {
  try {
    const response = await fetch(path, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
    });
    if (response.ok) return { ok: true };
    if (response.status === 429) {
      const seconds = Number(response.headers.get("retry-after")) || 60;
      return { ok: false, reason: "limited", waitMinutes: Math.max(1, Math.ceil(seconds / 60)) };
    }
    if (response.status === 400 || response.status === 401) return { ok: false, reason: "invalid", waitMinutes: 0 };
    return { ok: false, reason: "failed", waitMinutes: 0 };
  } catch {
    return { ok: false, reason: "failed", waitMinutes: 0 };
  }
}

/** Operator sign-in first. Fall back to the citizen endpoint only when the operator rejects the credentials. */
export async function signInAdmin(email: string, password: string): Promise<SignInOutcome> {
  const operator = await postSignIn("/api/auth/sign-in/email", { email, password });
  if (operator.ok || operator.reason === "limited" || operator.reason === "failed") return operator;
  return postSignIn("/api/public/auth/sign-in", { email, password });
}

export async function signOutAdmin(): Promise<boolean> {
  const results = await Promise.allSettled([
    fetch("/api/auth/sign-out", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: "{}" }),
    fetch("/api/public/auth/sign-out", { method: "POST", credentials: "include" }),
  ]);
  return results.some((result) => result.status === "fulfilled" && result.value.ok);
}

export function previousCursor(cursor: number, limit: number): number {
  return Math.max(0, cursor - limit);
}

export function requestStatusLabel(status: string): string {
  const labels: Record<PublicRequestStatus, string> = {
    received: "Recibido",
    triage: "En clasificación",
    routed: "Derivado",
    in_progress: "En curso",
    waiting_on_city: "Esperando a la institución",
    resolved: "Resuelto",
    closed: "Cerrado",
  };
  return (labels as Record<string, string>)[status] ?? status.replace(/_/g, " ");
}

export function intakeModeLabel(mode: PublicIntakeMode | null, acceptingRequests: boolean | null): string {
  if (acceptingRequests === false) return "No toma pedidos";
  if (mode === "human_triage") return "Triaje humano";
  if (mode === "agent") return "Agente";
  if (acceptingRequests === true) return "Toma pedidos";
  return "Estado no leído";
}
