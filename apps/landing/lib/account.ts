import { resolveRoute } from "./routes";

/** Same limits as `workers/api/src/routes/public-auth.ts`, which is the one that decides. */
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 256;
/** The worker only accepts a Turnstile token made for this action. */
export const SIGN_UP_ACTION = "citizen-sign-up";

export interface AccountUser {
  id: string;
  name: string;
  email: string;
  /** Missing when the worker is older than this page. */
  emailVerified?: boolean;
}

export interface AccountConfig {
  turnstileSiteKey: string | null;
  emailAvailable: boolean;
}

export type EmailOutcome = "sent" | "unavailable" | "failed" | "already_verified";

/** A link from one of the account emails. */
export interface AccountLink {
  kind: "verify" | "reset";
  token: string;
}

const RETURN_PARAM = "volver";
/** A shared economy panel travels after `#` and can be long. Past this, it is left out. */
const MAX_RETURN_LENGTH = 1_500;

/**
 * The page to go back to after signing in, or null if it is not one of this site's.
 * The value comes from the address bar, so anyone can write it in a link they send.
 */
export function safeReturnPath(value: string | null | undefined, origin: string): string | null {
  if (!value || !value.startsWith("/") || /[\\\u0000-\u001f\u007f]/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value, origin);
  } catch {
    return null;
  }
  // `/..//other.site` stays on this origin until it is read again as `//other.site`.
  if (url.origin !== origin || url.pathname.startsWith("//")) return null;
  if (/^\/api(\/|$)/.test(url.pathname) || isAccountPath(url.pathname)) return null;
  return url.pathname + url.search + url.hash;
}

export function returnPathFrom(location: Pick<Location, "search" | "origin">): string | null {
  return safeReturnPath(new URLSearchParams(location.search).get(RETURN_PARAM), location.origin);
}

/** The account page's address, carrying the page the person is on. The home page is not worth returning to. */
export function accountHref(accountPath: string, from: Pick<Location, "pathname" | "search" | "hash" | "origin">): string {
  if (resolveRoute(from.pathname).route === "home") return accountPath;
  const page = from.pathname + from.search;
  const withHash = page + from.hash;
  const back = safeReturnPath(withHash.length <= MAX_RETURN_LENGTH ? withHash : page, from.origin);
  return back ? `${accountPath}?${RETURN_PARAM}=${encodeURIComponent(back)}` : accountPath;
}

function isAccountPath(pathname: string): boolean {
  return resolveRoute(pathname).route === "account";
}

/** The worker writes these names in `workers/api/src/auth/account-emails.ts`. */
export function parseAccountLink(hash: string): AccountLink | null {
  const match = /^#(verify|reset)=([A-Za-z0-9]{20,200})$/.exec(hash);
  return match ? { kind: match[1] as AccountLink["kind"], token: match[2] } : null;
}

const LINK_SLOT = "__ciutatisAccountLink";
type LinkWindow = Window & { [LINK_SLOT]?: AccountLink };

/**
 * Takes the token out of the address bar and keeps it for the account page.
 * It runs before Sentry starts, so the token is not in the addresses Sentry records,
 * and it does not stay in the browser's history. It is kept on `window` because the
 * two callers are in separate bundles.
 */
export function stashAccountLink(): void {
  if (!isAccountPath(window.location.pathname)) return;
  const link = parseAccountLink(window.location.hash);
  if (!link) return;
  (window as LinkWindow)[LINK_SLOT] = link;
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
}

/** Hands the link over once. */
export function takeAccountLink(): AccountLink | null {
  stashAccountLink();
  const link = (window as LinkWindow)[LINK_SLOT] ?? null;
  delete (window as LinkWindow)[LINK_SLOT];
  return link;
}

export type AccountAnswer<T> = { ok: true; data: T } | { ok: false; code: string; waitMinutes: number };

/** Never throws. No connection, and an answer that is not ours, are the code `generic`. */
export async function postAccount<T>(path: string, body: Record<string, unknown>): Promise<AccountAnswer<T>> {
  try {
    const response = await fetch(`/api/public/auth${path}`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => null)) as (T & { code?: unknown }) | null;
    if (response.ok && data) return { ok: true, data };
    const seconds = Number(response.headers.get("retry-after")) || 60;
    return {
      ok: false,
      code: typeof data?.code === "string" ? data.code : "generic",
      waitMinutes: Math.max(1, Math.ceil(seconds / 60)),
    };
  } catch {
    return { ok: false, code: "generic", waitMinutes: 1 };
  }
}

/**
 * Whether the worker said that the password typed is not the account's. Only then is the field emptied for it to be
 * typed again. After any other answer the password was right or nobody looked at it, and the person tries again
 * with what they typed.
 */
export function passwordRefused(answer: AccountAnswer<unknown>): boolean {
  return !answer.ok && answer.code === "invalid_credentials";
}

async function getAccount<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(`/api/public/auth${path}`, { credentials: "include" });
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

export async function fetchAccountUser(): Promise<AccountUser | null> {
  return (await getAccount<{ user?: AccountUser | null }>("/session"))?.user ?? null;
}

/** Who is here, or that nobody could say: somebody who lost the connection is not somebody who signed out. */
export type Session = { known: true; user: AccountUser | null } | { known: false };

export async function readSession(timeoutMs = 6_000): Promise<Session> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch("/api/public/auth/session", { credentials: "include", signal: controller.signal });
    const body = response.ok ? ((await response.json()) as { user?: AccountUser | null } | null) : null;
    return body && typeof body === "object" && "user" in body ? { known: true, user: body.user?.id ? body.user : null } : { known: false };
  } catch {
    return { known: false };
  } finally {
    window.clearTimeout(timer);
  }
}

/** What the worker says before an account is deleted (`GET /api/public/auth/delete-account`). */
export interface DeletePreview {
  /** False for somebody with a role or a membership in an institution: they go through whoever administers it. */
  allowed: boolean;
  reason: string | null;
  /** Requests in the name of the account: they stay, without it. */
  requests: number;
  /** The ones the institution has not closed. */
  openRequests: number;
  contributions: number;
}

const count = (value: unknown): number => (typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0);

/** Null when the worker did not say: the page does not ask for the password on a guess. */
export async function fetchDeletePreview(): Promise<DeletePreview | null> {
  const answer = await getAccount<Partial<Record<keyof DeletePreview, unknown>>>("/delete-account");
  if (!answer || typeof answer.allowed !== "boolean") return null;
  return {
    allowed: answer.allowed,
    reason: typeof answer.reason === "string" ? answer.reason : null,
    requests: count(answer.requests),
    openRequests: count(answer.openRequests),
    contributions: count(answer.contributions),
  };
}

export async function fetchAccountConfig(): Promise<AccountConfig> {
  const config = await getAccount<Partial<AccountConfig>>("/config");
  return { turnstileSiteKey: config?.turnstileSiteKey ?? null, emailAvailable: config?.emailAvailable === true };
}
