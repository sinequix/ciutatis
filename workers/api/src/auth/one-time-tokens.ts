import { and, eq, gt, lte } from "drizzle-orm";
import { authVerifications, type Db } from "@ciutatis/db-cloudflare";
import { generateRandomString } from "better-auth/crypto";
import { hashToken } from "../lib/crypto.js";

/**
 * Single-use links sent by email. They live in the `verification` table, and the
 * row's id is the token's hash: a copy of the database is not enough to use one.
 */
export type TokenPurpose = "citizen-verify-email" | "citizen-reset-password";

export const TOKEN_TTL_SECONDS: Record<TokenPurpose, number> = {
  "citizen-verify-email": 24 * 60 * 60,
  "citizen-reset-password": 60 * 60,
};

const rowId = async (purpose: TokenPurpose, token: string) => `${purpose}:${await hashToken(token)}`;

/** The `identifier` shared by every token of one purpose for one person. */
export const tokenOwner = (purpose: TokenPurpose, userId: string) => `${purpose}:${userId}`;

/** Earlier links stay valid until one is used: people often open the older email. */
export async function issueToken(db: Db, purpose: TokenPurpose, userId: string): Promise<string> {
  const token = generateRandomString(43, "a-z", "A-Z", "0-9");
  const now = new Date();
  const nowIso = now.toISOString();
  await db.insert(authVerifications).values({
    id: await rowId(purpose, token),
    identifier: tokenOwner(purpose, userId),
    value: userId,
    expiresAt: new Date(now.getTime() + TOKEN_TTL_SECONDS[purpose] * 1_000).toISOString(),
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  return token;
}

/** Expired links and attempt counters have no other cleanup. */
export async function purgeExpired(db: Db): Promise<void> {
  await db.delete(authVerifications).where(lte(authVerifications.expiresAt, new Date().toISOString()));
}

/** Reads and deletes in one statement, so two requests cannot both use the same link. */
export async function consumeToken(db: Db, purpose: TokenPurpose, token: string): Promise<string | null> {
  const [row] = await db
    .delete(authVerifications)
    .where(
      and(eq(authVerifications.id, await rowId(purpose, token)), gt(authVerifications.expiresAt, new Date().toISOString())),
    )
    .returning({ userId: authVerifications.value });
  return row?.userId ?? null;
}
