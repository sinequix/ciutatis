import { eq, sql } from "drizzle-orm";
import { authVerifications } from "@ciutatis/db-cloudflare";
import type { AppContext } from "../lib/types.js";
import { hmacSha256 } from "../lib/crypto.js";

/**
 * Attempt counters for the public account routes, the public portal writes, and
 * the operators' sign-in.
 *
 * The first store is the session KV (`CIUTATIS_SESSIONS`). KV reads can be a
 * minute old, so a burst can slip through, but the counter stays off D1 while
 * KV answers. If KV is missing or throws, the same counter is kept in D1: a
 * short-lived row of the `verification` table, keyed by a hash, so neither the
 * connection's address nor the email is stored.
 */
export interface Limit {
  name: string;
  max: number;
  windowSeconds: number;
}

export const LIMITS = {
  signUpByConnection: { name: "sign-up-ip", max: 10, windowSeconds: 60 * 60 },
  signInByConnection: { name: "sign-in-ip", max: 30, windowSeconds: 10 * 60 },
  /** Failed attempts only: signing in clears it. */
  signInByAccount: { name: "sign-in-account", max: 10, windowSeconds: 15 * 60 },
  signOutByConnection: { name: "sign-out-ip", max: 30, windowSeconds: 10 * 60 },
  resetByConnection: { name: "reset-ip", max: 10, windowSeconds: 60 * 60 },
  resetByAccount: { name: "reset-account", max: 3, windowSeconds: 60 * 60 },
  verifyByConnection: { name: "verify-ip", max: 10, windowSeconds: 60 * 60 },
  verifyByAccount: { name: "verify-account", max: 3, windowSeconds: 60 * 60 },
  confirmByConnection: { name: "confirm-ip", max: 30, windowSeconds: 60 * 60 },
  deleteAccountByConnection: { name: "delete-account-ip", max: 30, windowSeconds: 10 * 60 },
  /** Wrong passwords only: the right one clears it. Whoever sits at an open session gets few guesses. */
  deleteAccountByAccount: { name: "delete-account-account", max: 5, windowSeconds: 15 * 60 },
  /** A public request needs no account, opens an issue and wakes an agent. */
  publicRequestByConnection: { name: "public-request-ip", max: 5, windowSeconds: 60 * 60 },
  /** A follow-up wakes the agent again. A refused one counts: it is a try at a request of somebody else. */
  publicCommentByConnection: { name: "public-comment-ip", max: 20, windowSeconds: 60 * 60 },
  /** Anonymous Collaborate uploads. Same quota as before: 12 POSTs / 10 min / connection. */
  publicCollaborateByConnection: { name: "public-collaborate-ip", max: 12, windowSeconds: 10 * 60 },
} as const satisfies Record<string, Limit>;

/** An IPv6 customer has a whole /64, so the counter covers it. */
export function connectionKey(ip: string | undefined): string {
  const address = ip?.trim().toLowerCase();
  if (!address) return "unknown";
  if (!address.includes(":") || address.includes(".")) return address;
  const [head = "", tail] = address.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups =
    tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/** Only Cloudflare's own header: `x-forwarded-for` can be written by the caller. */
export const connectionOf = (c: AppContext) => connectionKey(c.req.header("cf-connecting-ip"));

async function hashedKey(c: AppContext, limit: Limit, subject: string): Promise<string> {
  // The key only hides what was counted. Development may have no secret.
  return hmacSha256(c.env.BETTER_AUTH_SECRET || "ciutatis", `${limit.name}:${subject}`);
}

async function rowId(c: AppContext, limit: Limit, subject: string): Promise<string> {
  return `rate-limit:${await hashedKey(c, limit, subject)}`;
}

function kvKey(hash: string): string {
  return `rate-limit:${hash}`;
}

type KvState = { count: number; resetAt: number };

function parseKvState(raw: string | null, now: number, windowMs: number): KvState {
  if (!raw) return { count: 0, resetAt: now + windowMs };
  try {
    const parsed = JSON.parse(raw) as KvState;
    if (typeof parsed.count === "number" && typeof parsed.resetAt === "number" && parsed.resetAt > now) {
      return parsed;
    }
  } catch {
    // Corrupt entry: start a fresh window.
  }
  return { count: 0, resetAt: now + windowMs };
}

/** Counts one attempt in KV. Returns the seconds to wait if it goes over the limit, or null. */
async function countAttemptKv(
  kv: KVNamespace,
  key: string,
  limit: Limit,
): Promise<number | null> {
  const now = Date.now();
  const windowMs = limit.windowSeconds * 1_000;
  const state = parseKvState(await kv.get(key), now, windowMs);
  const count = state.count + 1;
  const ttl = Math.max(60, Math.ceil((state.resetAt - now) / 1_000) + 5);
  await kv.put(key, JSON.stringify({ count, resetAt: state.resetAt } satisfies KvState), {
    expirationTtl: ttl,
  });
  if (count <= limit.max) return null;
  return Math.max(1, Math.ceil((state.resetAt - now) / 1_000));
}

/** Counts one attempt in D1. Used when KV is missing or refuses to answer. */
async function countAttemptD1(c: AppContext, limit: Limit, subject: string): Promise<number | null> {
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const resetsAt = new Date(now + limit.windowSeconds * 1_000).toISOString();
  const expired = sql`${authVerifications.expiresAt} <= ${nowIso}`;

  const [row] = await c
    .get("db")
    .insert(authVerifications)
    .values({
      id: await rowId(c, limit, subject),
      identifier: "rate-limit",
      value: "1",
      expiresAt: resetsAt,
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    .onConflictDoUpdate({
      target: authVerifications.id,
      set: {
        value: sql`CASE WHEN ${expired} THEN '1' ELSE CAST(CAST(${authVerifications.value} AS INTEGER) + 1 AS TEXT) END`,
        expiresAt: sql`CASE WHEN ${expired} THEN ${resetsAt} ELSE ${authVerifications.expiresAt} END`,
        updatedAt: nowIso,
      },
    })
    .returning({ count: authVerifications.value, resetsAt: authVerifications.expiresAt });

  if (Number(row.count) <= limit.max) return null;
  return Math.max(1, Math.ceil((Date.parse(row.resetsAt) - now) / 1_000));
}

/** Counts one attempt. Returns the seconds to wait if it goes over the limit, or null if it may go on. */
export async function countAttempt(c: AppContext, limit: Limit, subject: string): Promise<number | null> {
  const kv = c.env.CIUTATIS_SESSIONS;
  if (kv) {
    try {
      return await countAttemptKv(kv, kvKey(await hashedKey(c, limit, subject)), limit);
    } catch (error) {
      console.error("[rate-limit] KV unavailable, falling back to D1", error instanceof Error ? error.message : error);
    }
  }
  return countAttemptD1(c, limit, subject);
}

/** A 429 if this attempt goes over any of the limits, or null. */
export async function overLimit(c: AppContext, checks: Array<[Limit, string]>): Promise<Response | null> {
  for (const [limit, subject] of checks) {
    const wait = await countAttempt(c, limit, subject);
    if (wait !== null) {
      const minutes = Math.ceil(wait / 60);
      // The admin shows `error` as it is. The public site translates `code`.
      const error = `Too many attempts. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
      return c.json({ error, code: "rate_limited" }, 429, { "Retry-After": String(wait) });
    }
  }
  return null;
}

/** Both sign-in routes, citizens' and operators', count together: either one opens the same accounts. */
export const signInOverLimit = (c: AppContext, email: string) =>
  overLimit(c, [
    [LIMITS.signInByConnection, connectionOf(c)],
    [LIMITS.signInByAccount, email],
  ]);

export async function clearAttempts(c: AppContext, limit: Limit, subject: string): Promise<void> {
  const hash = await hashedKey(c, limit, subject);
  const kv = c.env.CIUTATIS_SESSIONS;
  if (kv) {
    try {
      await kv.delete(kvKey(hash));
    } catch (error) {
      console.error("[rate-limit] KV delete failed", error instanceof Error ? error.message : error);
    }
  }
  await c.get("db").delete(authVerifications).where(eq(authVerifications.id, `rate-limit:${hash}`));
}
