import { eq } from "drizzle-orm";
import { authAccounts, authUsers, type Db } from "@ciutatis/db-cloudflare";
import { hashPassword } from "better-auth/crypto";

export type User = typeof authUsers.$inferSelect;

/** `email` has to come trimmed and in lower case, which is how both sign-up routes store it. */
export async function findUserByEmail(db: Db, email: string): Promise<User | null> {
  const [user] = await db.select().from(authUsers).where(eq(authUsers.email, email));
  return user ?? null;
}

/**
 * Creates a user who signs in with a password, or returns null if the email is taken.
 * Two sign-ups can both find the email free, so the unique index on it has the last word.
 */
export async function createPasswordUser(
  db: Db,
  { name, email, password }: { name: string; email: string; password: string },
): Promise<User | null> {
  if (await findUserByEmail(db, email)) return null;

  const passwordHash = await hashPassword(password);
  const now = new Date().toISOString();
  const user: User = {
    id: crypto.randomUUID(),
    name,
    email,
    emailVerified: false,
    image: null,
    createdAt: now,
    updatedAt: now,
  };
  try {
    await db.batch([
      db.insert(authUsers).values(user),
      db.insert(authAccounts).values({
        id: crypto.randomUUID(),
        accountId: email,
        providerId: "credential",
        userId: user.id,
        password: passwordHash,
        createdAt: now,
        updatedAt: now,
      }),
    ]);
  } catch (error) {
    // The batch wrote nothing, so a user with this email now is the other sign-up's.
    if (await findUserByEmail(db, email)) return null;
    throw error;
  }
  return user;
}
