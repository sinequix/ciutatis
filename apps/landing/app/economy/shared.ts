import { dashboardFromUnknown, isShareId, type DashboardState } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";

/**
 * A panel somebody published with a link, as its page reads it (`workers/economy/src/shares.ts`).
 * The page's server and the browser read the same answer here. The calls are in `shared-api.ts`
 * and in `lib/shared-server.ts`.
 */

export interface SharedAuthor {
  displayName: string;
  role: string | null;
  organization: string | null;
}

export interface Shared {
  id: string;
  title: string;
  note: string;
  /** Null when the person took their public name out. */
  author: SharedAuthor | null;
  state: DashboardState;
  /** The language it was published in: its title and its note are in it. */
  locale: Locale;
  /** The date of its data. */
  vintage: string;
  sourceIds: string[];
  hasUnofficial: boolean;
  publishedAt: string;
  expiresAt: string | null;
}

/** `gone`: it was never there, it was retired or it expired. `hidden`: reported, and somebody has to look at it. `unavailable`: there is no telling. */
export type SharedProblem = "gone" | "hidden" | "unavailable";
export type SharedAnswer = { ok: true; shared: Shared } | { ok: false; problem: SharedProblem };

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const text = (value: unknown): string => (typeof value === "string" ? value : "");

export function problemFrom(status: number, body: unknown): SharedProblem {
  const { reason } = record(body);
  if (status === 403 && reason === "hidden") return "hidden";
  // A 404 without a reason is a site where the route is not deployed, and says nothing of this panel.
  if (status === 410 || (status === 404 && reason === "not-found")) return "gone";
  return "unavailable";
}

export function sharedFrom(body: unknown): Shared | null {
  const share = record(record(body).share);
  const state = dashboardFromUnknown(share.state);
  if (!isShareId(text(share.id)) || !text(share.title) || !/^\d{4}-\d{2}-\d{2}$/.test(text(share.vintage)) || !state) return null;
  const author = record(share.author);
  return {
    id: text(share.id),
    title: text(share.title),
    note: text(share.note),
    author: text(author.displayName) ? { displayName: text(author.displayName), role: text(author.role) || null, organization: text(author.organization) || null } : null,
    state,
    locale: share.locale === "en" ? "en" : "es",
    vintage: text(share.vintage),
    sourceIds: Array.isArray(share.sourceIds) ? share.sourceIds.filter((id): id is string => typeof id === "string") : [],
    hasUnofficial: share.hasUnofficial === true,
    publishedAt: text(share.publishedAt),
    expiresAt: text(share.expiresAt) || null,
  };
}

export async function answerFrom(response: Response): Promise<SharedAnswer> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) return { ok: false, problem: problemFrom(response.status, body) };
  const shared = sharedFrom(body);
  return shared ? { ok: true, shared } : { ok: false, problem: "unavailable" };
}
