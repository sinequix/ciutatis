import { MAX_SAVED_PANELS, NOTHING_DROPPED, PERSON_HEADER, type DashboardState, type DroppedParts } from "@ciutatis/economy";
import { DECIDE_BASE } from "./model";
import type { SavedPanel, SavedSummary } from "./saved";

/**
 * The panels of the account, in the economy worker (`workers/economy/src/panels.ts`). Nothing here
 * throws: every answer is the panel or a reason the page has words for (`saved-copy.ts`).
 */

/** A build without the worker's routes has nowhere to save, and then the page offers none of this. */
export const SAVING = DECIDE_BASE !== "";
const BASE = `${DECIDE_BASE}/me`;
const TIMEOUT_MS = 12_000;

export const FAILURES = [
  "offline",
  "timeout",
  "signed-out",
  "other-person",
  "conflict",
  "not-found",
  "unreadable",
  "panel-limit",
  "too-large",
  "nothing-left",
  "restricted-series",
  "title",
  "note",
  "unavailable",
  "generic",
] as const;
export type Failure = (typeof FAILURES)[number];

export type Failed = { ok: false; failure: Failure; /** The version the account has, in a conflict. */ updatedAt?: string; /** Of a panel that is there and cannot be read. */ title?: string };
export type Answer<T> = { ok: true; data: T } | Failed;

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** What an answer that is not a panel means. `body` is the worker's JSON, or null when something in front of it answered. */
export function failureFrom(status: number, body: unknown): Failed {
  const { reason, updatedAt, title } = record(body);
  const named = FAILURES.find((item) => item === reason);
  if (status === 401) return { ok: false, failure: "signed-out" };
  if (status === 409) return text(updatedAt) ? { ok: false, failure: "conflict", updatedAt: text(updatedAt) } : { ok: false, failure: "generic" };
  if (status === 413) return { ok: false, failure: "too-large" };
  if (named === "unreadable") return { ok: false, failure: named, title: text(title) };
  if (named && named !== "conflict") return { ok: false, failure: named };
  // A 404 without a reason is a site where these routes are not deployed yet, and not a panel that was deleted.
  if (status === 404 || status === 429 || status >= 500) return { ok: false, failure: "unavailable" };
  return { ok: false, failure: "generic" };
}

export function summaryFrom(value: unknown): SavedSummary | null {
  const item = record(value);
  if (!text(item.id) || !text(item.updatedAt)) return null;
  return {
    id: text(item.id),
    title: text(item.title),
    note: text(item.note),
    followLatest: item.followLatest === true,
    widgets: count(item.widgets),
    createdAt: text(item.createdAt),
    updatedAt: text(item.updatedAt),
  };
}

function panelFrom(body: unknown): { panel: SavedPanel; dropped: DroppedParts } | null {
  const { panel, dropped } = record(body);
  const summary = summaryFrom(panel);
  const { state } = record(panel);
  if (!summary || !state) return null;
  const lost = record(dropped);
  return { panel: { ...summary, state: state as DashboardState }, dropped: { ...NOTHING_DROPPED, widgets: count(lost.widgets), changed: count(lost.changed), compare: lost.compare === true } };
}

/** What came back, or that nothing did. `body` is null when it was not JSON: something in front of the worker answered. */
export type AccountResponse = { reached: true; ok: boolean; status: number; body: unknown } | { reached: false; failure: "timeout" | "offline" };

/**
 * A request with the session to the routes of the person who is signed in, `/api/economy/me/*`. `person` is the one whose
 * things this page has on screen. The session can be somebody else's by now, and the worker then refuses with "other-person".
 */
export async function askAccount(person: string, method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<AccountResponse> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${BASE}${path}`, {
      method,
      credentials: "same-origin",
      // The worker takes no write without this type: a form of another site cannot send it.
      headers: { [PERSON_HEADER]: person, ...(method === "GET" ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    const answer: unknown = await response.json().catch(() => null);
    return { reached: true, ok: response.ok, status: response.status, body: answer };
  } catch {
    return { reached: false, failure: controller.signal.aborted ? "timeout" : "offline" };
  } finally {
    window.clearTimeout(timer);
  }
}

async function call<T>(person: string, method: "GET" | "POST" | "PUT" | "DELETE", path: string, body: unknown, read: (body: unknown) => T | null): Promise<Answer<T>> {
  const answer = await askAccount(person, method, `/panels${path}`, body);
  if (!answer.reached) return { ok: false, failure: answer.failure };
  if (!answer.ok) return failureFrom(answer.status, answer.body);
  const data = read(answer.body);
  return data == null ? { ok: false, failure: "unavailable" } : { ok: true, data };
}

export interface PanelList {
  panels: SavedSummary[];
  limit: number;
}

const at = (id: string, rest = "") => `/${encodeURIComponent(id)}${rest}`;

export const listPanels = (person: string) =>
  call<PanelList>(person, "GET", "", undefined, (body) => {
    const { panels, limit } = record(body);
    return Array.isArray(panels) ? { panels: panels.map(summaryFrom).filter((item) => item != null), limit: count(limit) || MAX_SAVED_PANELS } : null;
  });

export const readPanel = (person: string, id: string) => call(person, "GET", at(id), undefined, panelFrom);

export const createPanel = (person: string, body: { title: string; note: string; followLatest: boolean; state: DashboardState }) => call(person, "POST", "", body, panelFrom);

/** `updatedAt` is the version the change was made on. The account refuses it when it has another one. */
export const changePanel = (person: string, id: string, body: { updatedAt: string; followLatest?: boolean; state: DashboardState }) =>
  call(person, "PUT", at(id), body, panelFrom);

/** Only the name. The answer is read without the state: a panel that cannot be read can still get another one. */
export const renamePanel = (person: string, id: string, body: { updatedAt: string; title: string }) =>
  call(person, "PUT", at(id), body, (answer) => summaryFrom(record(answer).panel));

export const deletePanel = (person: string, id: string) => call(person, "DELETE", at(id), undefined, (body) => (record(body).deleted === true ? true : null));

export const restorePanel = (person: string, id: string) => call(person, "POST", at(id, "/restore"), {}, (body) => summaryFrom(record(body).panel));
