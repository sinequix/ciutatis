import { and, eq } from "drizzle-orm";
import { authSessions, companyMemberships, instanceUserRoles, type Db } from "@ciutatis/db-cloudflare";
import { generateRandomString } from "better-auth/crypto";
import type { AppContext } from "../lib/types.js";
import { deleteSessionFromKV, setSessionInKV } from "../session/kv.js";
import { parseAuthCookie, serializeAuthCookie } from "./cookies.js";

/**
 * Sessions for the one `user` table that citizens and operators share.
 * Operators keep the short session. Citizens get a long one that renews.
 */
export const OPERATOR_SESSION_SECONDS = 86_400;
export const CITIZEN_SESSION_SECONDS = 30 * 86_400;
/** A citizen session is renewed at most once in this time, to keep writes low. */
const RENEW_AFTER_SECONDS = 86_400;

/** An operator is anyone with an instance role or a membership, whatever its status. */
export async function isOperator(db: Db, userId: string): Promise<boolean> {
  const [roles, memberships] = await Promise.all([
    db.select({ id: instanceUserRoles.id }).from(instanceUserRoles).where(eq(instanceUserRoles.userId, userId)).limit(1),
    db
      .select({ id: companyMemberships.id })
      .from(companyMemberships)
      .where(and(eq(companyMemberships.principalType, "user"), eq(companyMemberships.principalId, userId)))
      .limit(1),
  ]);
  return roles.length > 0 || memberships.length > 0;
}

/**
 * A citizen can become an operator with a long session already open.
 * From then on that session is worth what an operator's is, counted from when it was opened.
 */
export function outlivedOperatorSession(session: { createdAt: string }, now = Date.now()): boolean {
  const openedAt = Date.parse(session.createdAt);
  return !Number.isFinite(openedAt) || openedAt + OPERATOR_SESSION_SECONDS * 1_000 <= now;
}

/** The database is what authenticates. The KV entry is a copy, so failing to write it must not lock anyone out. */
async function copyToKV(sessionId: string, userId: string, ttlSeconds: number): Promise<void> {
  try {
    await setSessionInKV(sessionId, { userId }, ttlSeconds);
  } catch (error) {
    console.error("[auth] session copy to KV failed", error instanceof Error ? error.message : error);
  }
}

export async function openSession(c: AppContext, userId: string): Promise<{ id: string; expiresAt: string }> {
  const db = c.get("db");
  const ttlSeconds = (await isOperator(db, userId)) ? OPERATOR_SESSION_SECONDS : CITIZEN_SESSION_SECONDS;
  const id = crypto.randomUUID();
  const token = generateRandomString(32, "a-z", "A-Z", "0-9");
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1_000).toISOString();

  await db.insert(authSessions).values({
    id,
    token,
    userId,
    expiresAt,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  });
  await copyToKV(id, userId, ttlSeconds);

  c.header("set-cookie", serializeAuthCookie(c, token, { maxAge: ttlSeconds }));
  return { id, expiresAt };
}

/** Extends the citizen session this request came with. Does nothing for operators or a session renewed recently. */
export async function renewCitizenSession(c: AppContext, userId: string): Promise<void> {
  const token = parseAuthCookie(c);
  if (!token) return;

  const db = c.get("db");
  const [session] = await db
    .select()
    .from(authSessions)
    .where(and(eq(authSessions.token, token), eq(authSessions.userId, userId)));
  if (!session) return;

  const now = Date.now();
  if (Date.parse(session.updatedAt) + RENEW_AFTER_SECONDS * 1_000 > now) return;
  if (await isOperator(db, userId)) return;

  const renewed = await db
    .update(authSessions)
    .set({
      expiresAt: new Date(now + CITIZEN_SESSION_SECONDS * 1_000).toISOString(),
      updatedAt: new Date(now).toISOString(),
    })
    .where(eq(authSessions.id, session.id))
    .returning({ id: authSessions.id });
  // Closed meanwhile, for example by a password reset: it stays closed.
  if (renewed.length === 0) return;

  await copyToKV(session.id, userId, CITIZEN_SESSION_SECONDS);
  c.header("set-cookie", serializeAuthCookie(c, token, { maxAge: CITIZEN_SESSION_SECONDS }));
}

/** Drops the KV copies of sessions that were already deleted from the database. */
export async function forgetSessionCopies(sessionIds: string[]): Promise<void> {
  const results = await Promise.allSettled(sessionIds.map((id) => deleteSessionFromKV(id)));
  const failed = results.filter((result) => result.status === "rejected").length;
  if (failed > 0) console.error(`[auth] ${failed} session copies could not be deleted from KV`);
}
