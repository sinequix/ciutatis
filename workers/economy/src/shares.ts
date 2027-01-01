import {
  MAX_DISPLAY_NAME,
  MAX_LIVE_SHARES,
  MAX_ORGANIZATION,
  MAX_ROLE,
  MAX_SHARES_PER_DAY,
  MAX_SHARE_NOTE,
  MAX_SHARE_TITLE,
  REPORTS_TO_HIDE,
  REPORT_REASONS,
  SHARE_EXPIRY_DAYS,
  assertPacked,
  cleanLine,
  followLatest,
  freezeSeries,
  hasAddress,
  isHandle,
  isOnlyReservedName,
  isShareId,
  isShareable,
  planShare,
  reservedHandle,
  signsAsReserved,
  usesReservedName,
  writtenIn,
  type PackedSnapshot,
} from "@ciutatis/economy";
import type { Context, Hono } from "hono";

import { PANEL_KEY } from "./decide.js";
import { Refusal, newRoutes, readBody, sessionUnavailable, signedIn, writesFromHere, type PersonEnv, type PersonVars } from "./http.js";
import { rateLimitHeaders, type RateLimitAnswer } from "./rate-limit.js";
import { whoIs } from "./session.js";
import { readStoredPanel, unreadable } from "./stored.js";

/**
 * Panels a person publishes with a link. A link is a photo: the panel and its numbers are copied
 * the day it is published, and nothing that changes later changes it, but for the name its author
 * goes by.
 *
 * What is published is the panel as the account has it, never one that comes in the request. What
 * can go is decided by `planShare`, and the person has to name every widget that stays out before
 * anything is written. An answer to a visitor holds no email, no user id and no other panel.
 */
export interface SharesEnv extends PersonEnv {
  DB: D1Database;
  RAW?: R2Bucket;
  /** The numbers of what is published. Private: only this worker reads it. Without it, publishing and opening a link answer 503. */
  SHARES?: R2Bucket;
}

/** A title, a note, a name and the ids of the widgets that stay out. */
const MAX_BODY_BYTES = 16 * 1024;
const DAY_MS = 86_400_000;
const isoNow = (): string => new Date(Date.now()).toISOString();
/** The ones a person sees in their list. The live ones come first, and there are never more of them. */
const LISTED = 200;

const ID_LETTERS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const ID_LENGTH = 10;

/** 10 letters of 62, all equally likely: a byte past the last multiple of 62 is thrown away. */
export function newShareId(): string {
  let id = "";
  while (id.length < ID_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(ID_LENGTH * 2))) {
      if (byte < 248 && id.length < ID_LENGTH) id += ID_LETTERS[byte % 62];
    }
  }
  return id;
}

const hex = (bytes: Uint8Array): string => [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** The connection behind an address. One home has 2^64 addresses of IPv6, and all of them are the same reporter. */
export function networkOf(address: string): string {
  if (!address.includes(":")) return address;
  // An IPv4 address written as one of IPv6.
  if (address.includes(".")) return address.slice(address.lastIndexOf(":") + 1);
  const [head = "", tail] = address.toLowerCase().split("::");
  const left = head.split(":").filter(Boolean);
  const right = (tail ?? "").split(":").filter(Boolean);
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":");
}

async function shortHash(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return hex(new Uint8Array(digest).slice(0, 3));
}

/**
 * Tells two reporters of one link apart, and says little else. The salt is of the link, so the same
 * person has another key in another one. Only 24 bits are kept: about 256 addresses of IPv4 give each
 * key, so whoever reads the table cannot say which one it was.
 */
export const reporterKey = (address: string, salt: string): Promise<string> => shortHash(`${salt}:${networkOf(address)}`);

/**
 * The key of a person, which is never one of a connection. It keeps their id out of the table and no more than that: whoever
 * has the accounts too can work out whose it is.
 */
const personKey = async (userId: string, salt: string): Promise<string> => `person:${await shortHash(`${salt}:person:${userId}`)}`;

/**
 * THE rule of who counts toward hiding a link: the people with a verified email, once each, but for its author, who can
 * retire it. Any other report is kept for whoever reviews, under the connection it came from. It cannot go under the person:
 * a report does not change before a review, so somebody who verified their email after it would never count.
 *
 * It asks the accounts, so it goes last, when all the rest of the request is right. When they do not answer nothing is kept:
 * a report that should count would be one that does not, and nobody would know.
 */
async function reporterOf(env: SharesEnv, request: Request, address: string | undefined, share: Pick<ShareRow, "user_id" | "report_salt">): Promise<{ key: string; counts: boolean }> {
  const who = await whoIs(env.ACCOUNTS, request);
  if (who.kind === "unknown") throw sessionUnavailable();
  if (who.kind === "person" && who.emailVerified && who.userId !== share.user_id) return { key: await personKey(who.userId, share.report_salt), counts: true };
  return { key: await reporterKey(address?.trim() || "no address", share.report_salt), counts: false };
}

// ── Texts ──────────────────────────────────────────────────────────────────

function readLine(value: unknown, reason: string, max: number, required = false): string {
  if (value !== undefined && value !== null && typeof value !== "string") throw new Refusal(400, reason, `${reason} must be text`);
  const text = cleanLine(value ?? "");
  if (required && text.length === 0) throw new Refusal(400, reason, `${reason} is required`);
  if (text.length > max) throw new Refusal(400, reason, `${reason} is longer than ${max} characters`);
  if (hasAddress(text)) throw new Refusal(400, "address", `${reason} has a web address`, { field: reason });
  return text;
}

function readName(value: unknown, field: string, max: number, required = false): string {
  const text = readLine(value, field, max, required);
  if (usesReservedName(text)) throw new Refusal(400, "reserved-name", `${field} uses a reserved name`, { field });
  return text;
}

const readLocale = (value: unknown): "es" | "en" => {
  if (value === undefined || value === "es") return "es";
  if (value === "en") return "en";
  throw new Refusal(400, "invalid", "locale must be es or en");
};

function readExpiry(value: unknown, now: number): string | null {
  if (value === undefined || value === null) return null;
  const days = SHARE_EXPIRY_DAYS.find((item) => item === value);
  if (!days) throw new Refusal(400, "expiry", `expiresInDays must be ${SHARE_EXPIRY_DAYS.join(", ")} or null`);
  return new Date(now + days * DAY_MS).toISOString();
}

// ── The profile ────────────────────────────────────────────────────────────

interface ProfileRow {
  display_name: string;
  handle: string | null;
  role: string;
  organization: string;
}

const PROFILE = "display_name, handle, role, organization";
const profileOf = (row: ProfileRow) => ({ displayName: row.display_name, handle: row.handle, role: row.role, organization: row.organization });

const unverified = () => new Refusal(403, "email-unverified", "the email of the account is not verified");

/** `/api/economy/me/profile`: the name a person publishes under. It is asked for, and never taken from the account. */
export function profileRoutes(env: SharesEnv): Hono<PersonVars> {
  const app = newRoutes("profile");
  app.use("*", writesFromHere(env), signedIn(env));

  const find = (userId: string) => env.DB.prepare(`SELECT ${PROFILE} FROM economy_profiles WHERE user_id = ?1`).bind(userId).first<ProfileRow>();

  app.get("/", async (c) => {
    const row = await find(c.get("userId"));
    // The page needs both to know what to ask for before a first publication.
    return c.json({ profile: row ? profileOf(row) : null, emailVerified: c.get("emailVerified") });
  });

  app.put("/", async (c) => {
    // A public name is a part of publishing, and a handle is a place others cannot take.
    if (!c.get("emailVerified")) throw unverified();
    const body = await readBody(c.req.raw, MAX_BODY_BYTES);
    const name = readName(body.displayName, "displayName", MAX_DISPLAY_NAME, true);
    const role = readName(body.role, "role", MAX_ROLE);
    const organization = readName(body.organization, "organization", MAX_ORGANIZATION);
    const handle = typeof body.handle === "string" ? body.handle.trim().replace(/^@/, "").toLowerCase() : "";
    if (handle && !isHandle(handle)) throw new Refusal(400, "handle", "handle must have 3 to 30 letters without accents, digits or underscores");
    if (handle && reservedHandle(handle)) throw new Refusal(400, "reserved-name", "handle uses a reserved name", { field: "handle" });
    const row = await env.DB.prepare(
      `INSERT INTO economy_profiles (user_id, display_name, handle, role, organization, locale, created_at, updated_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7
       WHERE NOT EXISTS (SELECT 1 FROM economy_profiles WHERE handle = ?3 AND user_id <> ?1)
       ON CONFLICT (user_id) DO UPDATE SET display_name = excluded.display_name, handle = excluded.handle, role = excluded.role,
         organization = excluded.organization, locale = excluded.locale, updated_at = excluded.updated_at
       RETURNING ${PROFILE}`,
    )
      .bind(c.get("userId"), name, handle || null, role, organization, readLocale(body.locale), isoNow())
      .first<ProfileRow>();
    if (!row) throw new Refusal(409, "handle-taken", "somebody else has this handle");
    return c.json({ profile: profileOf(row) });
  });

  return app;
}

// ── The links of a person ──────────────────────────────────────────────────

interface ShareRow {
  id: string;
  /** For the statements about the row. It is in no answer. */
  user_id: string;
  panel_id: string | null;
  title: string;
  note: string;
  state_json: string;
  locale: string;
  vintage: string;
  data_key: string | null;
  source_ids_json: string;
  has_unofficial: number;
  moderation: string;
  report_salt: string;
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
}

const COLUMNS =
  "id, user_id, panel_id, title, note, state_json, locale, vintage, data_key, source_ids_json, has_unofficial, moderation, report_salt, created_at, expires_at, revoked_at";

type Status = "live" | "retired" | "expired" | "hidden";
type StatusRow = Pick<ShareRow, "revoked_at" | "expires_at" | "moderation" | "source_ids_json">;

/** `now` and the dates are ISO texts of the same length, so they compare as they are. */
function statusOf(row: StatusRow, now: string): Status {
  if (row.revoked_at) return "retired";
  if (row.expires_at && row.expires_at <= now) return "expired";
  // The terms of a source can change after the photo was taken. What it can no longer show is no longer published.
  if (!(JSON.parse(row.source_ids_json) as string[]).every((sourceId) => isShareable({ sourceId }))) return "retired";
  return row.moderation === "hidden" ? "hidden" : "live";
}

const summary = (row: ShareRow, now: string) => ({
  id: row.id,
  panelId: row.panel_id,
  title: row.title,
  locale: row.locale,
  vintage: row.vintage,
  status: statusOf(row, now),
  createdAt: row.created_at,
  expiresAt: row.expires_at,
});

const isOver = (row: StatusRow, now: string): boolean => ["retired", "expired"].includes(statusOf(row, now));

/**
 * Deletes the numbers of a link that is over. Nobody can open it already when this runs, so a file that cannot be deleted now
 * is not served either: `data_key` stays, and the next reading tries again. A link whose source can no longer be spread is
 * retired here too, so it leaves its place to another: it does not come back, as its numbers are not kept anywhere else.
 */
async function close(env: SharesEnv, row: StatusRow & Pick<ShareRow, "id" | "user_id" | "data_key">, now: string): Promise<void> {
  const change = (set: string) => env.DB.prepare(`UPDATE economy_shares SET ${set} WHERE user_id = ?1 AND id = ?2`);
  try {
    if (statusOf(row, now) === "retired" && !row.revoked_at) await change("revoked_at = COALESCE(revoked_at, ?3)").bind(row.user_id, row.id, now).run();
    if (!row.data_key || !env.SHARES) return;
    await env.SHARES.delete(row.data_key);
    await change("data_key = NULL").bind(row.user_id, row.id).run();
  } catch (error) {
    console.error("[economy] the numbers of a link were not deleted", error instanceof Error ? error.message : error);
  }
}

/** Where the numbers of a person's links are. Their id is in the name to find the ones that no link has; only this worker reads the bucket. */
const folderOf = (userId: string): string => `shares/${encodeURIComponent(userId)}/`;
/** How old numbers without a link have to be to know that nobody is publishing them right now. */
const ORPHAN_AFTER_MS = 3_600_000;

/** How long a link that is over stays in its author's list. After that it answers as one that never was. More than a day, which is what the daily count looks at. */
const OVER_DAYS = 30;

/**
 * Nothing here runs on a schedule, so a person's own visits are when what they left behind goes: before they publish and when
 * they open their list. It closes the links that are over, takes the old ones out of the database, and deletes numbers that no
 * link has, which a worker stopped in the middle of a publication leaves. What fails is tried again the next time, and never
 * keeps them from what they came for.
 */
async function tidy(env: SharesEnv, userId: string, at: number): Promise<void> {
  const now = new Date(at).toISOString();
  try {
    const { results } = await env.DB.prepare(
      "SELECT id, user_id, data_key, source_ids_json, moderation, expires_at, revoked_at FROM economy_shares WHERE user_id = ?1 AND (data_key IS NOT NULL OR revoked_at IS NULL)",
    )
      .bind(userId)
      .all<StatusRow & Pick<ShareRow, "id" | "user_id" | "data_key">>();
    await Promise.all(results.filter((row) => isOver(row, now)).map((row) => close(env, row, now)));
    // Only the ones whose numbers are gone: the row is what says where they are. Its reports go with it.
    await env.DB.prepare("DELETE FROM economy_shares WHERE user_id = ?1 AND data_key IS NULL AND (revoked_at < ?2 OR expires_at < ?2)")
      .bind(userId, new Date(at - OVER_DAYS * DAY_MS).toISOString())
      .run();
    const kept = new Set(results.map((row) => row.data_key));
    const listed = await env.SHARES?.list({ prefix: folderOf(userId) });
    const orphans = (listed?.objects ?? []).filter((file) => !kept.has(file.key) && file.uploaded.getTime() < at - ORPHAN_AFTER_MS);
    if (orphans.length > 0) await env.SHARES?.delete(orphans.map((file) => file.key));
  } catch (error) {
    console.error("[economy] what a person's links left behind was not cleaned", error instanceof Error ? error.message : error);
  }
}

/** How many files the bucket deletes in one call. */
const DELETE_AT_ONCE = 1000;

/**
 * Closes every link of a person and deletes the numbers of each, before their account goes (leave.ts). The rows go
 * with the account, and after that only the folder's name would say whose the numbers were. So, unlike `close`, this
 * one says when it could not, and the account stays. The links are closed first: one whose numbers are going must
 * not be opened meanwhile. It gives back how many links were still open. A second time finds nothing to do.
 */
export async function closeAll(env: SharesEnv, userId: string, now: string): Promise<number> {
  const { results: held } = await env.DB.prepare("SELECT data_key FROM economy_shares WHERE user_id = ?1 AND data_key IS NOT NULL").bind(userId).all<{ data_key: string }>();
  // Without the bucket there is nothing to delete with, and nothing to look in the folder with either.
  if (!env.SHARES && held.length > 0) throw sharingUnavailable();
  const { results: closed } = await env.DB.prepare("UPDATE economy_shares SET revoked_at = ?2 WHERE user_id = ?1 AND revoked_at IS NULL RETURNING id").bind(userId, now).all<{ id: string }>();
  if (env.SHARES) {
    try {
      // The rows say where the numbers are, and the folder has the ones no row names.
      const keys = new Set(held.map((row) => row.data_key));
      let cursor: string | undefined;
      do {
        const listed = await env.SHARES.list({ prefix: folderOf(userId), cursor });
        for (const file of listed.objects) keys.add(file.key);
        cursor = listed.truncated ? listed.cursor : undefined;
      } while (cursor);
      const all = [...keys];
      for (let at = 0; at < all.length; at += DELETE_AT_ONCE) await env.SHARES.delete(all.slice(at, at + DELETE_AT_ONCE));
    } catch (error) {
      console.error("[economy] the numbers of a person who leaves were not deleted", error instanceof Error ? error.message : error);
      throw sharingUnavailable();
    }
  }
  await env.DB.prepare("UPDATE economy_shares SET data_key = NULL WHERE user_id = ?1 AND data_key IS NOT NULL").bind(userId).run();
  return closed.length;
}

/** What the page draws to name one publication. */
const REQUEST_ID = /^[\w.-]{8,64}$/;

/** `?2` is now. */
const LIVE = "revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?2)";
const LIVE_COUNT = `(SELECT COUNT(*) FROM economy_shares WHERE user_id = ?1 AND ${LIVE})`;
const DAY_COUNT = "(SELECT COUNT(*) FROM economy_shares WHERE user_id = ?1 AND created_at > ?3)";

/** Throws when the person has no place left. */
async function checkLimits(env: SharesEnv, userId: string, now: number): Promise<void> {
  const counts = await env.DB.prepare(`SELECT ${LIVE_COUNT} AS live, ${DAY_COUNT} AS day`)
    .bind(userId, new Date(now).toISOString(), new Date(now - DAY_MS).toISOString())
    .first<{ live: number; day: number }>();
  if ((counts?.live ?? 0) >= MAX_LIVE_SHARES) throw new Refusal(403, "share-limit", "share limit", { limit: MAX_LIVE_SHARES });
  if ((counts?.day ?? 0) >= MAX_SHARES_PER_DAY) throw new Refusal(403, "share-day-limit", "daily share limit", { limit: MAX_SHARES_PER_DAY });
}

const sharingUnavailable = () => new Refusal(503, "sharing-unavailable", "sharing is not available");
const notFound = () => new Refusal(404, "not-found", "not found");

/** The public data of today. Never the private file, also on a worker whose switch for it is on. */
async function publicSnapshot(raw: R2Bucket | undefined): Promise<PackedSnapshot> {
  try {
    const packed: unknown = await (await raw?.get(PANEL_KEY))?.json();
    assertPacked(packed);
    return packed;
  } catch (error) {
    console.error("[economy] the public data was not read", error instanceof Error ? error.message : error);
    throw new Refusal(503, "unavailable", "published series unavailable");
  }
}

/** `POST /api/economy/me/panels/:id/shares`. The routes of the saved panels already know who is asking. */
export async function publishShare(env: SharesEnv, c: Context<PersonVars>, panelId: string): Promise<Response> {
  const { SHARES } = env;
  if (!SHARES) throw sharingUnavailable();
  if (!c.get("emailVerified")) throw unverified();
  const userId = c.get("userId");
  const body = await readBody(c.req.raw, MAX_BODY_BYTES);
  const title = readLine(body.title, "title", MAX_SHARE_TITLE, true);
  const note = readLine(body.note, "note", MAX_SHARE_NOTE);
  for (const [field, text] of Object.entries({ title, note })) {
    if (signsAsReserved(text)) throw new Refusal(400, "reserved-name", `the ${field} speaks as a reserved name`, { field });
  }
  const locale = readLocale(body.locale);
  const now = Date.now();
  const expiresAt = readExpiry(body.expiresInDays, now);
  if (typeof body.updatedAt !== "string") throw new Refusal(400, "invalid", "updatedAt is required");
  const accepted = new Set(Array.isArray(body.accepts) ? body.accepts : []);
  const requestId = body.requestId ?? null;
  if (requestId !== null && !(typeof requestId === "string" && REQUEST_ID.test(requestId))) throw new Refusal(400, "invalid", "requestId is not one");

  const iso = new Date(now).toISOString();
  /**
   * The link this same request made, when its answer did not reach the page. It goes before every check: it was published already.
   * The name of a request is of one panel. With another panel it is another publication, with its own checks and its own link.
   */
  const already = async () => {
    if (requestId === null) return null;
    const row = await env.DB.prepare(`SELECT ${COLUMNS} FROM economy_shares WHERE user_id = ?1 AND panel_id = ?4 AND request_id = ?3 AND ${LIVE}`)
      .bind(userId, iso, requestId, panelId)
      .first<ShareRow>();
    return row && !isOver(row, iso) ? c.json({ share: summary(row, iso) }) : null;
  };
  const before = await already();
  if (before) return before;

  const panel = await env.DB.prepare("SELECT title, state_json, follow_latest, updated_at FROM economy_panels WHERE user_id = ?1 AND id = ?2 AND deleted_at IS NULL")
    .bind(userId, panelId)
    .first<{ title: string; state_json: string; follow_latest: number; updated_at: string }>();
  if (!panel) throw notFound();
  // What goes out is what the person was looking at when they pressed the button.
  if (panel.updated_at !== body.updatedAt) throw new Refusal(409, "conflict", "the panel changed since it was opened", { updatedAt: panel.updated_at });
  const profile = await env.DB.prepare("SELECT 1 AS one FROM economy_profiles WHERE user_id = ?1").bind(userId).first();
  if (!profile) throw new Refusal(400, "profile", "a public name is required");
  // Before the count: a link that has to be closed leaves its place.
  await tidy(env, userId, now);
  await checkLimits(env, userId, now);

  const packed = await publicSnapshot(env.RAW);
  // Without a list of series: `planShare` has to see the ones that cannot go, to say so.
  const stored = readStoredPanel(panel.state_json)?.state;
  if (!stored) throw unreadable(panelId, panel.title);
  const sources = new Map(packed.series.map((series) => [series.id, series.sourceId]));
  const plan = planShare(followLatest(stored, Boolean(panel.follow_latest), packed.vintage), (id) => sources.get(id));
  if (plan.state.widgets.length === 0) throw new Refusal(400, "nothing-to-share", "none of the widgets can be published", { leftOut: plan.leftOut });
  if (plan.leftOut.some((item) => !accepted.has(item.id))) {
    throw new Refusal(409, "left-out", "some widgets cannot be published", { leftOut: plan.leftOut });
  }
  // `planShare` gives the texts clean. They can name a source in ways the title and the note cannot: see `isOnlyReservedName`.
  const refuse = (reason: string, message: string, isBad: (text: string) => boolean) => {
    const texts = writtenIn(plan.state).filter((item) => isBad(item.text));
    // All of them, so the person can change them in one go.
    if (texts.length > 0) throw new Refusal(400, reason, message, { field: "panel", texts });
  };
  refuse("address", "a text of the panel has a web address", hasAddress);
  refuse("reserved-name", "a text of the panel is only a reserved name", isOnlyReservedName);

  // Not named after the id: a file is never written over another one.
  const key = `${folderOf(userId)}${crypto.randomUUID()}.json`;
  // The file goes first: a link that exists always has its numbers.
  await SHARES.put(key, JSON.stringify(freezeSeries(packed, new Set(plan.seriesIds))), { httpMetadata: { contentType: "application/json; charset=utf-8" } });
  // The counts and the write are one statement, so two tabs cannot both take the last place, nor one request sent twice make two links.
  const write = (id: string) =>
    env.DB.prepare(
      `INSERT INTO economy_shares (user_id, created_at, id, panel_id, title, note, state_json, locale, vintage, data_key, source_ids_json, has_unofficial, report_salt, expires_at, request_id)
       SELECT ?1, ?2, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16
       WHERE ${LIVE_COUNT} < ${MAX_LIVE_SHARES} AND ${DAY_COUNT} < ${MAX_SHARES_PER_DAY}
         AND NOT EXISTS (SELECT 1 FROM economy_shares WHERE id = ?4 OR (user_id = ?1 AND panel_id = ?5 AND request_id = ?16 AND ${LIVE}))
       RETURNING ${COLUMNS}`,
    )
      .bind(
        userId,
        iso,
        new Date(now - DAY_MS).toISOString(),
        id,
        panelId,
        title,
        note,
        JSON.stringify(plan.state),
        locale,
        packed.vintage,
        key,
        JSON.stringify(plan.sourceIds),
        plan.hasUnofficial ? 1 : 0,
        hex(crypto.getRandomValues(new Uint8Array(16))),
        expiresAt,
        requestId,
      )
      .first<ShareRow>();
  const discard = () => SHARES.delete(key).catch((problem: unknown) => console.error("[economy] numbers without a link were not deleted", problem));
  let row: ShareRow | null = null;
  try {
    for (let tries = 0; !row && tries < 3; tries += 1) {
      row = await write(newShareId());
      if (row) break;
      // Nothing was written: the same request got here first, there is no place left, or somebody has that id and another one is drawn.
      const same = await already();
      if (same) {
        await discard();
        return same;
      }
      await checkLimits(env, userId, now);
    }
    if (!row) throw new Error("a link was not written");
  } catch (error) {
    // The write can have been done and its answer lost. The numbers go only when it is known that no link has them.
    row = await env.DB.prepare(`SELECT ${COLUMNS} FROM economy_shares WHERE user_id = ?1 AND data_key = ?2`).bind(userId, key).first<ShareRow>();
    if (!row) {
      await discard();
      throw error;
    }
  }
  return c.json({ share: summary(row, iso), leftOut: plan.leftOut }, 201);
}

/** `/api/economy/me/shares`: what a person published, and what they can still do with it. */
export function ownShareRoutes(env: SharesEnv): Hono<PersonVars> {
  const app = newRoutes("own shares");
  app.use("*", writesFromHere(env), signedIn(env));

  app.get("/", async (c) => {
    const now = isoNow();
    await tidy(env, c.get("userId"), Date.parse(now));
    const { results } = await env.DB.prepare(
      `SELECT ${COLUMNS} FROM economy_shares WHERE user_id = ?1
       ORDER BY (revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?2)) DESC, created_at DESC, id LIMIT ${LISTED}`,
    )
      .bind(c.get("userId"), now)
      .all<ShareRow>();
    return c.json({ shares: results.map((row) => summary(row, now)), live: results.filter((row) => !isOver(row, now)).length, limit: MAX_LIVE_SHARES });
  });

  const find = (userId: string, id: string) =>
    env.DB.prepare(`SELECT ${COLUMNS} FROM economy_shares WHERE user_id = ?1 AND id = ?2`).bind(userId, id).first<ShareRow>();

  // `{ retire: true }`, or `{ expiresInDays }`, counted from today. A link that is over does not come back.
  app.patch("/:id", async (c) => {
    const body = await readBody(c.req.raw, MAX_BODY_BYTES);
    const now = Date.now();
    const iso = new Date(now).toISOString();
    const bound = [c.get("userId"), c.req.param("id")] as const;
    if (body.retire === true) {
      const row = await env.DB.prepare(`UPDATE economy_shares SET revoked_at = COALESCE(revoked_at, ?3) WHERE user_id = ?1 AND id = ?2 RETURNING ${COLUMNS}`)
        .bind(...bound, iso)
        .first<ShareRow>();
      if (!row) throw notFound();
      await close(env, row, iso);
      return c.json({ share: summary(row, iso) });
    }
    if (!("expiresInDays" in body)) throw new Refusal(400, "invalid", "nothing to change");
    const row = await env.DB.prepare(
      `UPDATE economy_shares SET expires_at = ?3
       WHERE user_id = ?1 AND id = ?2 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?4) RETURNING ${COLUMNS}`,
    )
      .bind(...bound, readExpiry(body.expiresInDays, now), iso)
      .first<ShareRow>();
    if (row && !isOver(row, iso)) return c.json({ share: summary(row, iso) });
    throw (await find(...bound)) ? new Refusal(410, "gone", "the link is over") : notFound();
  });

  return app;
}

// ── What anybody reads ─────────────────────────────────────────────────────

/** `/api/economy/shares`. `admit` is the limit of reports of one connection, which app.ts keeps with the other ones. */
export function shareRoutes(env: SharesEnv, admit: (address: string | undefined) => RateLimitAnswer | Promise<RateLimitAnswer>): Hono<PersonVars> {
  const app = newRoutes("shares");
  app.use("*", writesFromHere(env));

  /** The link, when it can be read. Whoever asks is told why it cannot, and nothing else about it. */
  async function open(id: string): Promise<ShareRow> {
    if (!isShareId(id)) throw notFound();
    const row = await env.DB.prepare(`SELECT ${COLUMNS} FROM economy_shares WHERE id = ?1`).bind(id).first<ShareRow>();
    if (!row) throw notFound();
    const now = isoNow();
    const status = statusOf(row, now);
    if (isOver(row, now)) await close(env, row, now);
    if (status === "retired" || status === "expired") throw new Refusal(410, status, "no longer published");
    if (status === "hidden") throw new Refusal(403, "hidden", "under review");
    return row;
  }

  app.get("/:id", async (c) => {
    const row = await open(c.req.param("id"));
    if (!env.SHARES) throw sharingUnavailable();
    const author = await env.DB.prepare(`SELECT ${PROFILE} FROM economy_profiles WHERE user_id = (SELECT user_id FROM economy_shares WHERE id = ?1)`)
      .bind(row.id)
      .first<ProfileRow>();
    return c.json({
      share: {
        id: row.id,
        title: row.title,
        note: row.note,
        author: author ? profileOf(author) : null,
        state: JSON.parse(row.state_json) as unknown,
        locale: row.locale,
        vintage: row.vintage,
        sourceIds: JSON.parse(row.source_ids_json) as string[],
        hasUnofficial: Boolean(row.has_unofficial),
        publishedAt: row.created_at,
        expiresAt: row.expires_at,
      },
    });
  });

  app.get("/:id/data", async (c) => {
    const row = await open(c.req.param("id"));
    const object = row.data_key ? await env.SHARES?.get(row.data_key) : null;
    if (!object) throw sharingUnavailable();
    // Not cached: a link that is retired stops answering at once.
    return new Response(object.body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  });

  // The answer is the same for a first report, a repeated one, one that does not count and the one that hides the link.
  app.post("/:id/report", async (c) => {
    const address = c.req.header("cf-connecting-ip");
    const decision = await admit(address);
    if (!decision.ok) throw new Refusal(429, "rate-limit", "rate limit", {}, rateLimitHeaders(decision));
    const body = await readBody(c.req.raw, MAX_BODY_BYTES);
    const reason = REPORT_REASONS.find((item) => item === body.reason);
    if (!reason) throw new Refusal(400, "report-reason", `reason must be ${REPORT_REASONS.join(", ")}`);
    const row = await open(c.req.param("id"));
    const { key, counts } = await reporterOf(env, c.req.raw, address, row);
    await env.DB.batch([
      // One for each reporter. After a review, the same one again is there for whoever reviews and does not count: what was looked
      // at has not changed, so the same people cannot hide it once more.
      env.DB.prepare(
        `INSERT INTO economy_share_reports (share_id, reporter_key, reason, created_at, counts) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT (share_id, reporter_key) DO UPDATE SET reason = excluded.reason, created_at = excluded.created_at, counts = 0
         WHERE economy_share_reports.created_at <= (SELECT reviewed_at FROM economy_shares WHERE id = ?1)`,
      ).bind(row.id, key, reason, isoNow(), counts ? 1 : 0),
      env.DB.prepare(
        `UPDATE economy_shares SET moderation = 'hidden'
         WHERE id = ?1 AND (SELECT COUNT(*) FROM economy_share_reports WHERE share_id = ?1 AND counts = 1 AND created_at > COALESCE(reviewed_at, '')) >= ${REPORTS_TO_HIDE}`,
      ).bind(row.id),
    ]);
    return c.json({ reported: true });
  });

  return app;
}
