import {
  MAX_PANEL_NOTE,
  MAX_PANEL_STATE_BYTES,
  MAX_PANEL_TITLE,
  MAX_SAVED_PANELS,
  PERSON_HEADER,
  checkDashboard,
  restrictedSeriesIn,
  type DashboardState,
  type DroppedParts,
} from "@ciutatis/economy";
import { Hono, type Context } from "hono";

import { isRestrictedId, publishedIds } from "./published.js";
import { whoIs, type AccountsService } from "./session.js";

/**
 * The panels a person saves in their account: `/api/economy/me/panels`.
 *
 * Every query names the signed-in person, so somebody else's panel is a panel that does not
 * exist (404). Every write checks the panel again with the package's own validation and
 * answers what it took out. An answer never holds an email, a user id or anything of the
 * session.
 *
 * `error` is a short text in English, as in the rest of this worker. `reason` is what the
 * page reads to say it in the reader's language.
 */
export interface PanelsEnv {
  DB: D1Database;
  RAW?: R2Bucket;
  /** The worker that serves the site's accounts. Without it nobody can be recognised, and every route here answers 503. */
  ACCOUNTS?: AccountsService;
  /** Other origins whose pages may write, separated by commas. Unset in production: only the site's own origin writes. */
  ECONOMY_PANEL_ORIGINS?: string;
}

/** The state plus the title, the note and their escapes. More than that is not read. */
const MAX_BODY_BYTES = MAX_PANEL_STATE_BYTES + 16 * 1024;

/**
 * How long a deleted panel can be taken back, and how many of them one person has at most. The page only offers to take back
 * the last one, so nobody meets either limit: without them, saving and deleting in a loop would fill the database.
 */
export const DELETED_PANEL_DAYS = 30;
export const MAX_DELETED_PANELS = 50;

type Vars = { Variables: { userId: string } };
type PanelContext = Context<Vars>;

class Refusal extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 413 | 415 | 422 | 503,
    readonly reason: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

interface PanelRow {
  id: string;
  title: string;
  note: string;
  state_json: string;
  follow_latest: number;
  created_at: string;
  updated_at: string;
  /** Null for a stored panel that cannot be read. */
  widgets: number | null;
}

/** What the list has of a panel. The count comes from the database, which must not fail for one row that is not JSON. */
const SUMMARY = "id, title, note, follow_latest, created_at, updated_at, CASE WHEN json_valid(state_json) THEN json_array_length(state_json, '$.widgets') END AS widgets";
const COLUMNS = `${SUMMARY}, state_json`;
/** The panels of a person that count: the ones that are not deleted. */
const LIVE = "user_id = ?1 AND deleted_at IS NULL";

const summary = (row: Omit<PanelRow, "state_json">, widgets = row.widgets ?? 0) => ({
  id: row.id,
  title: row.title,
  note: row.note,
  followLatest: Boolean(row.follow_latest),
  widgets,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const opened = (row: PanelRow, state: DashboardState) => ({ ...summary(row, state.widgets.length), state });

/**
 * A stored panel, read again before it goes out: without the series that became private after it was saved. It was checked
 * then, but a later version of the validation can refuse what an earlier one took. Null in that case: its owner has to be
 * told, and not shown an error of ours.
 */
function readStored(row: PanelRow): { state: DashboardState; dropped: DroppedParts } | null {
  let value: unknown;
  try {
    value = JSON.parse(row.state_json);
  } catch {
    return null;
  }
  return checkDashboard(value, (id) => !isRestrictedId(id));
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const tooLarge = () => new Refusal(413, "too-large", "too large");
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY_BYTES) throw tooLarge();
  // The length is what the sender says. The bytes are counted as they come, and the reading stops at the limit.
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let part = await reader?.read(); part && !part.done; part = await reader!.read()) {
    size += part.value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader!.cancel();
      throw tooLarge();
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Refusal(400, "invalid", "invalid JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Refusal(400, "invalid", "the body must be an object");
  return body as Record<string, unknown>;
}

function readTitle(value: unknown): string {
  const title = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (title.length === 0) throw new Refusal(400, "title", "title is required");
  if (title.length > MAX_PANEL_TITLE) throw new Refusal(400, "title", `title is longer than ${MAX_PANEL_TITLE} characters`);
  return title;
}

function readNote(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new Refusal(400, "note", "note must be text");
  const note = value.trim();
  if (note.length > MAX_PANEL_NOTE) throw new Refusal(400, "note", `note is longer than ${MAX_PANEL_NOTE} characters`);
  return note;
}

function readFollow(value: unknown): boolean {
  if (typeof value !== "boolean") throw new Refusal(400, "invalid", "followLatest must be true or false");
  return value;
}

/** The panel to store: refused whole when it names a private series, and otherwise with a count of what was taken out. */
async function readState(value: unknown, raw: R2Bucket | undefined): Promise<{ json: string; state: DashboardState; dropped: DroppedParts }> {
  const refuseRestricted = (candidate: unknown) => {
    if (restrictedSeriesIn(candidate).length > 0) throw new Refusal(400, "restricted-series", "the panel uses a series that cannot be stored");
  };
  const notPanel = () => new Refusal(400, "invalid", "state is not a panel");
  /** Everything that goes down into what was sent. Nested thousands of levels deep it runs out of stack, and it is not one of ours. */
  const within = <T>(read: () => T): T => {
    try {
      return read();
    } catch (error) {
      throw error instanceof RangeError ? notPanel() : error;
    }
  };
  // Before the validation: it would take the series out, and the panel would be saved as another one.
  within(() => refuseRestricted(value));
  const ids = await publishedIds(raw);
  // Without the list of published series a check would take out widgets that are fine. Better not to save.
  if (!ids) throw new Refusal(503, "unavailable", "published series unavailable");
  const checked = within(() => checkDashboard(value, (id) => ids.has(id)));
  if (!checked) throw notPanel();
  if (checked.state.widgets.length === 0 && checked.dropped.widgets > 0) {
    throw new Refusal(400, "nothing-left", "none of the widgets can be stored", { dropped: checked.dropped });
  }
  refuseRestricted(checked.state);
  const json = JSON.stringify(checked.state);
  if (new TextEncoder().encode(json).byteLength > MAX_PANEL_STATE_BYTES) throw new Refusal(413, "too-large", "too large");
  return { json, ...checked };
}

/** A date after `before`, also for two writes in the same millisecond: it is the version of the panel. */
function nextVersion(before?: string): string {
  const now = Date.now();
  const last = before ? Date.parse(before) : Number.NaN;
  return new Date(Number.isFinite(last) && last >= now ? last + 1 : now).toISOString();
}

const notFound = () => new Refusal(404, "not-found", "not found");
const full = () => new Refusal(403, "panel-limit", "panel limit", { limit: MAX_SAVED_PANELS });
/** It names the panel, so the page can say which one it is. It can still be renamed, deleted and written over. */
const unreadable = (row: PanelRow) => new Refusal(422, "unreadable", "the stored panel cannot be read", { id: row.id, title: row.title });

export function panelRoutes(env: PanelsEnv): Hono<Vars> {
  const app = new Hono<Vars>();

  const allowedOrigins = (c: PanelContext): Set<string> =>
    new Set([new URL(c.req.url).origin, ...(env.ECONOMY_PANEL_ORIGINS ?? "").split(",").map((item) => item.trim())].filter(Boolean));

  app.onError((error, c) => {
    // Set here too: an error answers without going back through the handlers.
    c.header("cache-control", "no-store");
    if (error instanceof Refusal) return c.json({ error: error.message, reason: error.reason, ...error.extra }, error.status);
    console.error("[economy] saved panels", error instanceof Error ? error.message : error);
    return c.json({ error: "internal error" }, 500);
  });

  app.use("*", async (c, next) => {
    // A write comes from a page of this site and says it is JSON. A form of another site can do neither.
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      const origin = c.req.header("origin");
      if (!origin || !allowedOrigins(c).has(origin)) throw new Refusal(403, "origin", "origin not allowed");
      const type = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      if (type !== "application/json") throw new Refusal(415, "content-type", "content type must be application/json");
    }
    const who = await whoIs(env.ACCOUNTS, c.req.raw);
    c.header("cache-control", "no-store");
    if (who.kind === "unknown") throw new Refusal(503, "session-unavailable", "session lookup unavailable");
    if (who.kind === "nobody") return c.json({ error: "sign in required", reason: "signed-out" }, 401);
    // The person who is signed in has to be who the page thinks it is. A page open since before somebody else signed in from
    // another tab sends their cookie: without this it would show them the panels of one person as the other's, and save the
    // edits of one in the account of the other. It goes before any route, and a page that does not say it is refused too.
    if (c.req.header(PERSON_HEADER) !== who.userId) throw new Refusal(403, "other-person", "another person is signed in");
    c.set("userId", who.userId);
    await next();
  });

  /**
   * Takes the deleted panels of a person out of the database: the old ones, and all but the last ones. It goes in the same
   * transaction as every save and every delete, so nothing has to run on a schedule.
   */
  const clean = (userId: string) =>
    env.DB.prepare(
      `DELETE FROM economy_panels WHERE user_id = ?1 AND deleted_at IS NOT NULL AND (deleted_at < ?2 OR id NOT IN (
         SELECT id FROM economy_panels WHERE user_id = ?1 AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT ${MAX_DELETED_PANELS}))`,
    ).bind(userId, new Date(Date.now() - DELETED_PANEL_DAYS * 86_400_000).toISOString());

  app.get("/", async (c) => {
    const { results } = await env.DB.prepare(
      `SELECT ${SUMMARY} FROM economy_panels WHERE ${LIVE} ORDER BY updated_at DESC, id LIMIT ${MAX_SAVED_PANELS}`,
    )
      .bind(c.get("userId"))
      .all<Omit<PanelRow, "state_json">>();
    return c.json({ panels: results.map((row) => summary(row)), limit: MAX_SAVED_PANELS });
  });

  app.post("/", async (c) => {
    const body = await readBody(c.req.raw);
    const title = readTitle(body.title);
    const note = readNote(body.note);
    const follow = readFollow(body.followLatest ?? false);
    const { json, state, dropped } = await readState(body.state, env.RAW);
    const now = nextVersion();
    // The count and the write are one statement, so two tabs saving at once cannot both take the last place.
    const [inserted] = await env.DB.batch<PanelRow>([
      env.DB.prepare(
        `INSERT INTO economy_panels (user_id, id, title, note, state_json, follow_latest, created_at, updated_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7 WHERE (SELECT COUNT(*) FROM economy_panels WHERE ${LIVE}) < ${MAX_SAVED_PANELS}
         RETURNING ${COLUMNS}`,
      ).bind(c.get("userId"), crypto.randomUUID(), title, note, json, follow ? 1 : 0, now),
      clean(c.get("userId")),
    ]);
    const row = inserted!.results[0];
    if (!row) throw full();
    return c.json({ panel: opened(row, state), dropped }, 201);
  });

  const find = (userId: string, id: string) =>
    env.DB.prepare(`SELECT ${COLUMNS} FROM economy_panels WHERE ${LIVE} AND id = ?2`).bind(userId, id).first<PanelRow>();

  app.get("/:id", async (c) => {
    const row = await find(c.get("userId"), c.req.param("id"));
    if (!row) throw notFound();
    const read = readStored(row);
    if (!read) throw unreadable(row);
    return c.json({ panel: opened(row, read.state), dropped: read.dropped });
  });

  // Any of the parts may be missing: a new name alone is a rename. `updatedAt` never is. It says which version was edited.
  app.put("/:id", async (c) => {
    const body = await readBody(c.req.raw);
    const base = body.updatedAt;
    if (typeof base !== "string" || base.length === 0) throw new Refusal(400, "invalid", "updatedAt is required");
    const title = body.title === undefined ? null : readTitle(body.title);
    const note = body.note === undefined ? null : readNote(body.note);
    const follow = body.followLatest === undefined ? null : readFollow(body.followLatest) ? 1 : 0;
    const state = body.state === undefined ? null : await readState(body.state, env.RAW);
    // The version is part of the statement: what another tab saved in between is never written over.
    const row = await env.DB.prepare(
      `UPDATE economy_panels
       SET title = COALESCE(?3, title), note = COALESCE(?4, note), state_json = COALESCE(?5, state_json),
           follow_latest = COALESCE(?6, follow_latest), updated_at = ?7
       WHERE ${LIVE} AND id = ?2 AND updated_at = ?8
       RETURNING ${COLUMNS}`,
    )
      .bind(c.get("userId"), c.req.param("id"), title, note, state?.json ?? null, follow, nextVersion(base), base)
      .first<PanelRow>();
    if (!row) {
      const stored = await find(c.get("userId"), c.req.param("id"));
      if (!stored) throw notFound();
      throw new Refusal(409, "conflict", "the panel changed since it was opened", { updatedAt: stored.updated_at });
    }
    // The write is done. A panel that got a new name and cannot be read is answered without its state, and not as a failure.
    const read = state ?? readStored(row);
    return c.json(read ? { panel: opened(row, read.state), dropped: read.dropped } : { panel: summary(row) });
  });

  app.delete("/:id", async (c) => {
    const [deleted] = await env.DB.batch<{ id: string }>([
      env.DB.prepare(`UPDATE economy_panels SET deleted_at = ?3 WHERE ${LIVE} AND id = ?2 RETURNING id`).bind(c.get("userId"), c.req.param("id"), nextVersion()),
      clean(c.get("userId")),
    ]);
    const row = deleted!.results[0];
    if (!row) throw notFound();
    return c.json({ id: row.id, deleted: true });
  });

  // The way back of a delete. It takes a place again, so it can find the account full.
  app.post("/:id/restore", async (c) => {
    const row = await env.DB.prepare(
      `UPDATE economy_panels SET deleted_at = NULL
       WHERE user_id = ?1 AND id = ?2 AND deleted_at IS NOT NULL
         AND (SELECT COUNT(*) FROM economy_panels WHERE ${LIVE}) < ${MAX_SAVED_PANELS}
       RETURNING ${COLUMNS}`,
    )
      .bind(c.get("userId"), c.req.param("id"))
      .first<PanelRow>();
    if (row) return c.json({ panel: summary(row) });
    const deleted = await env.DB.prepare("SELECT id FROM economy_panels WHERE user_id = ?1 AND id = ?2 AND deleted_at IS NOT NULL")
      .bind(c.get("userId"), c.req.param("id"))
      .first<{ id: string }>();
    throw deleted ? full() : notFound();
  });

  return app;
}
