import { isShareId, type LeftOut, type WrittenText } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { askAccount } from "./saved-api";

/**
 * What a person publishes from their panels, in the economy worker (`workers/economy/src/shares.ts`).
 * Nothing here throws: every answer is the data or a reason the page has words for (`share-copy.ts`).
 */

export const SHARE_FAILURES = [
  "offline",
  "timeout",
  "signed-out",
  "other-person",
  "email-unverified",
  "conflict",
  "left-out",
  "not-found",
  "unreadable",
  "gone",
  "profile",
  "displayName",
  "handle",
  "handle-taken",
  "role",
  "organization",
  "title",
  "note",
  "address",
  "reserved-name",
  "nothing-to-share",
  "share-limit",
  "share-day-limit",
  "sharing-unavailable",
  "unavailable",
  "generic",
] as const;
export type ShareFailure = (typeof SHARE_FAILURES)[number];

/** The boxes of the dialog a refusal can be about, and `panel` for a text inside the panel. */
export const SHARE_FIELDS = ["displayName", "handle", "role", "organization", "title", "note", "panel"] as const;
export type ShareField = (typeof SHARE_FIELDS)[number];

export interface ShareFailed {
  ok: false;
  failure: ShareFailure;
  field?: ShareField;
  /** The version of the panel the account has, in a conflict. */
  updatedAt?: string;
  /** What cannot be published, when it is not what the person had seen. */
  leftOut?: LeftOut[];
  /** The texts of the panel that cannot be published, each with its widget. */
  texts?: WrittenText[];
}
export type ShareAnswer<T> = { ok: true; data: T } | ShareFailed;

export interface PublicProfile {
  displayName: string;
  handle: string | null;
  role: string | null;
  organization: string | null;
}

export interface ShareSummary {
  id: string;
  title: string;
  locale: Locale;
  vintage: string;
  status: "live" | "retired" | "expired" | "hidden";
  createdAt: string;
  expiresAt: string | null;
}

export interface ShareList {
  shares: ShareSummary[];
  live: number;
  limit: number;
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** What a refusal means. `body` is the worker's JSON, or null when something in front of it answered. */
export function shareFailureFrom(status: number, body: unknown): ShareFailed {
  const answer = record(body);
  if (status === 401) return { ok: false, failure: "signed-out" };
  const failure = SHARE_FAILURES.find((item) => item === answer.reason);
  // Without a reason of ours, a 404 is a site where these routes are not deployed.
  if (!failure) return { ok: false, failure: status === 404 || status === 429 || status >= 500 ? "unavailable" : "generic" };
  if (failure === "conflict") return text(answer.updatedAt) ? { ok: false, failure, updatedAt: text(answer.updatedAt) } : { ok: false, failure: "generic" };
  if (failure === "left-out" || failure === "nothing-to-share") return { ok: false, failure, leftOut: Array.isArray(answer.leftOut) ? (answer.leftOut as LeftOut[]) : [] };
  const field = failure === "handle-taken" ? "handle" : SHARE_FIELDS.find((item) => item === (answer.field ?? failure));
  if (field === "panel" && Array.isArray(answer.texts)) {
    const texts = answer.texts.map(record).flatMap((item) => (text(item.id) && text(item.text) ? [{ id: text(item.id), text: text(item.text) }] : []));
    return { ok: false, failure, field, texts };
  }
  return field ? { ok: false, failure, field } : { ok: false, failure };
}

function profileFrom(value: unknown): PublicProfile | null {
  const profile = record(value);
  if (!text(profile.displayName)) return null;
  return { displayName: text(profile.displayName), handle: text(profile.handle) || null, role: text(profile.role) || null, organization: text(profile.organization) || null };
}

export function shareSummaryFrom(value: unknown): ShareSummary | null {
  const share = record(value);
  const status = (["live", "retired", "expired", "hidden"] as const).find((item) => item === share.status);
  if (!isShareId(text(share.id)) || !status) return null;
  return {
    id: text(share.id),
    title: text(share.title),
    locale: share.locale === "en" ? "en" : "es",
    vintage: text(share.vintage),
    status,
    createdAt: text(share.createdAt),
    expiresAt: text(share.expiresAt) || null,
  };
}

async function call<T>(person: string, method: "GET" | "POST" | "PUT" | "PATCH", path: string, body: unknown, read: (body: unknown) => T | null): Promise<ShareAnswer<T>> {
  const answer = await askAccount(person, method, path, body);
  if (!answer.reached) return { ok: false, failure: answer.failure };
  if (!answer.ok) return shareFailureFrom(answer.status, answer.body);
  const data = read(answer.body);
  return data == null ? { ok: false, failure: "unavailable" } : { ok: true, data };
}

export const readProfile = (person: string) =>
  call(person, "GET", "/profile", undefined, (body) => ({ profile: profileFrom(record(body).profile), emailVerified: record(body).emailVerified === true }));

export const writeProfile = (person: string, profile: PublicProfile, locale: Locale) =>
  call(person, "PUT", "/profile", { ...profile, locale }, (body) => profileFrom(record(body).profile));

export interface ShareRequest {
  title: string;
  note: string;
  locale: Locale;
  expiresInDays: number | null;
  /** The version of the panel the person is looking at. */
  updatedAt: string;
  /** What they were told that stays out. The worker refuses to leave out anything else in silence. */
  accepts: string[];
}

/** The last publication that did not end well, and the name it was sent with. */
let unanswered: { what: string; requestId: string } | null = null;

/**
 * A publication whose answer is lost may have been done. It keeps its name while the same thing is sent again, also from a
 * dialog that was closed and opened, and the worker answers with the link it already made. With any change it is another one.
 */
export async function publishPanel(person: string, panelId: string, body: ShareRequest): Promise<ShareAnswer<ShareSummary>> {
  const what = JSON.stringify([person, panelId, body]);
  const requestId = unanswered?.what === what ? unanswered.requestId : crypto.randomUUID();
  unanswered = { what, requestId };
  const answer = await call(person, "POST", `/panels/${encodeURIComponent(panelId)}/shares`, { ...body, requestId }, (sent) => shareSummaryFrom(record(sent).share));
  if (answer.ok && unanswered?.requestId === requestId) unanswered = null;
  return answer;
}

export const listShares = (person: string) =>
  call<ShareList>(person, "GET", "/shares", undefined, (body) => {
    const { shares, live, limit } = record(body);
    return Array.isArray(shares) ? { shares: shares.map(shareSummaryFrom).filter((item) => item != null), live: count(live), limit: count(limit) } : null;
  });

export type ShareChange = { retire: true } | { expiresInDays: number | null };

export const changeShare = (person: string, id: string, body: ShareChange) => call(person, "PATCH", `/shares/${encodeURIComponent(id)}`, body, (answer) => shareSummaryFrom(record(answer).share));
