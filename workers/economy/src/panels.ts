import {
  MAX_PANEL_NOTE,
  MAX_PANEL_STATE_BYTES,
  MAX_PANEL_TITLE,
  MAX_SAVED_PANELS,
  checkDashboard,
  restrictedSeriesIn,
  type DashboardState,
  type DroppedParts,
} from "@ciutatis/economy";
import type { Hono } from "hono";

import { Refusal, newRoutes, readBody, signedIn, writesFromHere, type PersonVars } from "./http.js";
import { isRestrictedId, publishedIds } from "./published.js";
import { publishShare, type SharesEnv } from "./shares.js";
import { readStoredPanel, unreadable } from "./stored.js";

/**
 * The panels a person saves in their account: `/api/economy/me/panels`.
 *
 * Every query names the signed-in person, so somebody else's panel is a panel that does not
 * exist (404). Every write checks the panel again with the package's own validation and
 * answers what it took out. An answer never holds an email, a user id or anything of the
 * session.
 */
export type PanelsEnv = SharesEnv;

/** The state plus the title, the note and their escapes. More than that is not read. */
const MAX_BODY_BYTES = MAX_PANEL_STATE_BYTES + 16 * 1024;

/**
 * How long a deleted panel can be taken back, and how many of them one person has at most. The page only offers to take back
 * the last one, so nobody meets either limit: without them, saving and deleting in a loop would fill the database.
 */
export const DELETED_PANEL_DAYS = 30;
export const MAX_DELETED_PANELS = 50;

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

/** A stored panel, read again before it goes out: without the series that became private after it was saved. */
const readStored = (row: PanelRow) => readStoredPanel(row.state_json, (id) => !isRestrictedId(id));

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

export function panelRoutes(env: PanelsEnv): Hono<PersonVars> {
  const app = newRoutes("saved panels");
  app.use("*", writesFromHere(env), signedIn(env));

  /**
   * Takes the deleted panels of a person out of the database: the old ones, and all but the last ones. It goes in the same
   * transaction as every save and every delete, so nothing has to run on a schedule. What was published from one stays.
   */
  const clean = (userId: string) =>
    env.DB.prepare(
      `DELETE FROM economy_panels WHERE user_id = ?1 AND deleted_at IS NOT NULL AND (deleted_at < ?2 OR id NOT IN (
         SELECT id FROM economy_panels WHERE user_id = ?1 AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT ${MAX_DELETED_PANELS}))`,
    ).bind(userId, new Date(Date.now() - DELETED_PANEL_DAYS * 86_400_000).toISOString());

  // Publishes the panel as it is saved, with a link anybody can open (shares.ts).
  app.post("/:id/shares", (c) => publishShare(env, c, c.req.param("id")));

  app.get("/", async (c) => {
    const { results } = await env.DB.prepare(
      `SELECT ${SUMMARY} FROM economy_panels WHERE ${LIVE} ORDER BY updated_at DESC, id LIMIT ${MAX_SAVED_PANELS}`,
    )
      .bind(c.get("userId"))
      .all<Omit<PanelRow, "state_json">>();
    return c.json({ panels: results.map((row) => summary(row)), limit: MAX_SAVED_PANELS });
  });

  app.post("/", async (c) => {
    const body = await readBody(c.req.raw, MAX_BODY_BYTES);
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
    if (!read) throw unreadable(row.id, row.title);
    return c.json({ panel: opened(row, read.state), dropped: read.dropped });
  });

  // Any of the parts may be missing: a new name alone is a rename. `updatedAt` never is. It says which version was edited.
  app.put("/:id", async (c) => {
    const body = await readBody(c.req.raw, MAX_BODY_BYTES);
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
