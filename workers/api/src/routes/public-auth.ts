import { Hono } from "hono";
import { and, eq, inArray } from "drizzle-orm";
import { authUsers, authAccounts, authSessions, authVerifications } from "@ciutatis/db-cloudflare";
import type { AppContext, AppEnv } from "../lib/types.js";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { eraseAccount, forgetInManifests, SubscriptionOpenError, whatStays } from "../auth/account-deletion.js";
import { accountEmail, accountLink, accountLocale, type AccountLocale } from "../auth/account-emails.js";
import { createPasswordUser, findUserByEmail, type User } from "../auth/accounts.js";
import { parseAuthCookie, serializeAuthCookie } from "../auth/cookies.js";
import { consumeToken, issueToken, purgeExpired, tokenOwner, type TokenPurpose } from "../auth/one-time-tokens.js";
import { LIMITS, clearAttempts, connectionOf, overLimit, signInOverLimit } from "../auth/rate-limit.js";
import { forgetSessionCopies, isOperator, openSession, renewCitizenSession } from "../auth/sessions.js";
import { leaveEconomy } from "../lib/economy-leave.js";
import { emailAvailable, sendEmail, type EmailOutcome } from "../lib/email.js";
import { publicSite } from "../lib/site-url.js";
import { publicIpRateLimit } from "../middleware/rate-limit.js";
import { checkTurnstile, reportTurnstileOff, turnstileRequired, turnstileSiteKey } from "../lib/turnstile.js";

// Public, self-serve citizen accounts. Same auth/user table as the admin, but a
// distinct, ungated HTTP surface: anyone can register a citizen account here,
// whereas the operator auth surface (/api/auth) stays invite/claim-only.
// A citizen account has no company membership and no instance role, so it is
// powerless across /api beyond its own identity and public activity.
//
// Errors carry a `code`: the page translates it, and never shows `error`.

const MIN_PASSWORD_LENGTH = 8;
/** Hashing cost grows with the length, so a huge password is a cheap way to keep the worker busy. */
const MAX_PASSWORD_LENGTH = 256;
const MAX_EMAIL_LENGTH = 254;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The widget in the sign-up form declares this same action. */
const SIGN_UP_ACTION = "citizen-sign-up";

const publicUser = (user: Pick<User, "id" | "email" | "name" | "emailVerified">) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  emailVerified: user.emailVerified,
});

const normalizeEmail = (value: unknown) => (typeof value === "string" ? value.trim().toLowerCase() : "");

const passwordFits = (value: string) => value.length >= MIN_PASSWORD_LENGTH && value.length <= MAX_PASSWORD_LENGTH;

const passwordError = {
  error: `Password must have between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters`,
  code: "weak_password",
};

async function readBody(c: AppContext): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await c.req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Answers first and works after. Outside the Workers runtime there is no "after", so it waits. */
async function afterResponse(c: AppContext, work: Promise<void>): Promise<void> {
  const logged = work.catch((error) => {
    console.error("[public-auth] background work failed", error instanceof Error ? error.message : error);
  });
  try {
    c.executionCtx.waitUntil(logged);
  } catch {
    await logged;
  }
}

async function emailLink(
  c: AppContext,
  purpose: TokenPurpose,
  user: Pick<User, "id" | "email">,
  locale: AccountLocale,
): Promise<EmailOutcome> {
  if (!emailAvailable(c.env)) return "unavailable";
  const token = await issueToken(c.get("db"), purpose, user.id);
  const link = accountLink(publicSite(c.env), locale, purpose, token);
  return sendEmail(c.env, user.email, accountEmail(locale, purpose, link));
}

async function findUserById(c: AppContext, id: string): Promise<User | null> {
  const [user] = await c.get("db").select().from(authUsers).where(eq(authUsers.id, id));
  return user ?? null;
}

async function currentUser(c: AppContext): Promise<User | null> {
  const actor = c.get("actor");
  if (actor.type !== "board" || !actor.userId) return null;
  return findUserById(c, actor.userId);
}

export function publicAuthRoutes() {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    await next();
    c.header("cache-control", "no-store");
  });

  // What the page has to know before it draws the forms.
  app.get("/config", (c) =>
    c.json({ turnstileSiteKey: turnstileSiteKey(c.env), emailAvailable: emailAvailable(c.env) }),
  );

  // Current citizen session — returns {user:null} (200) when anonymous so the
  // public UI can check login state without treating "logged out" as an error.
  // It is also where a citizen session renews: any page that asks who is here keeps it alive.
  app.get("/session", async (c) => {
    const user = await currentUser(c);
    if (!user) return c.json({ user: null });
    try {
      await renewCitizenSession(c, user.id);
    } catch (error) {
      // The session is still good: a failed write must not look like being signed out.
      console.error("[public-auth] session not renewed", error instanceof Error ? error.message : error);
    }
    return c.json({ user: publicUser(user) });
  });

  app.post("/sign-up", async (c) => {
    const body = await readBody(c);
    if (!body) return c.json({ error: "Invalid JSON body", code: "invalid_body" }, 400);

    const { password } = body;
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = normalizeEmail(body.email);
    if (!name || !email || !password || typeof password !== "string") {
      return c.json({ error: "Name, email, and password are required", code: "required" }, 400);
    }
    if (email.length > MAX_EMAIL_LENGTH || !EMAIL_SHAPE.test(email)) {
      return c.json({ error: "Email format is invalid", code: "invalid_email" }, 400);
    }
    if (!passwordFits(password)) return c.json(passwordError, 400);

    const limited = await overLimit(c, [[LIMITS.signUpByConnection, connectionOf(c)]]);
    if (limited) return limited;
    await afterResponse(c, purgeExpired(c.get("db")));

    if (turnstileRequired(c.env)) {
      const check = await checkTurnstile(c.env, body.turnstileToken, SIGN_UP_ACTION, c.req.header("cf-connecting-ip"));
      if (check === "unreachable") {
        return c.json({ error: "The anti-bot check is not answering", code: "turnstile_unreachable" }, 503);
      }
      if (check === "rejected") return c.json({ error: "The anti-bot check failed", code: "turnstile_failed" }, 403);
    } else {
      reportTurnstileOff(c.env);
    }

    let user: User | null;
    try {
      user = await createPasswordUser(c.get("db"), { name, email, password });
      if (!user) return c.json({ error: "An account with this email already exists", code: "exists" }, 409);
      await openSession(c, user.id);
    } catch {
      return c.json({ error: "Failed to create account", code: "failed" }, 500);
    }

    // The account exists from here on: a problem with the email is reported, not raised.
    let verificationEmail: EmailOutcome;
    try {
      verificationEmail = await emailLink(c, "citizen-verify-email", user, accountLocale(body.locale));
    } catch (error) {
      console.error("[public-auth] verification link failed", error instanceof Error ? error.message : error);
      verificationEmail = "failed";
    }
    return c.json({ user: publicUser(user), verificationEmail });
  });

  app.post("/sign-in", async (c) => {
    const body = await readBody(c);
    if (!body) return c.json({ error: "Invalid JSON body", code: "invalid_body" }, 400);

    const { password } = body;
    const email = normalizeEmail(body.email);
    if (!email || !password || typeof password !== "string") {
      return c.json({ error: "Email and password are required", code: "required" }, 400);
    }

    const limited = await signInOverLimit(c, email);
    if (limited) return limited;

    const rejected = () => c.json({ error: "Invalid email or password", code: "invalid_credentials" }, 400);

    const user = await findUserByEmail(c.get("db"), email);
    if (!user) return rejected();

    const [account] = await c
      .get("db")
      .select()
      .from(authAccounts)
      .where(and(eq(authAccounts.userId, user.id), eq(authAccounts.providerId, "credential")));
    if (!account?.password) return rejected();

    try {
      if (!(await verifyPassword({ hash: account.password, password }))) return rejected();
    } catch {
      return rejected();
    }

    try {
      await clearAttempts(c, LIMITS.signInByAccount, email);
      await openSession(c, user.id);
    } catch {
      return c.json({ error: "Failed to create session", code: "failed" }, 500);
    }
    return c.json({ user: publicUser(user) });
  });

  app.post("/sign-out", publicIpRateLimit(LIMITS.signOutByConnection), async (c) => {
    const token = parseAuthCookie(c);
    if (token) {
      const closed = await c
        .get("db")
        .delete(authSessions)
        .where(eq(authSessions.token, token))
        .returning({ id: authSessions.id });
      await forgetSessionCopies(closed.map((session) => session.id));
    }
    c.header("set-cookie", serializeAuthCookie(c, "", { maxAge: 0 }));
    return c.json({ success: true });
  });

  // Sends the verification link again, to the person who is signed in.
  app.post("/verify-email/send", async (c) => {
    const user = await currentUser(c);
    if (!user) return c.json({ error: "Not signed in", code: "signed_out" }, 401);
    if (user.emailVerified) return c.json({ verificationEmail: "already_verified" });
    if (!emailAvailable(c.env)) return c.json({ verificationEmail: "unavailable" });

    const limited = await overLimit(c, [
      [LIMITS.verifyByConnection, connectionOf(c)],
      [LIMITS.verifyByAccount, user.id],
    ]);
    if (limited) return limited;

    const body = await readBody(c);
    return c.json({ verificationEmail: await emailLink(c, "citizen-verify-email", user, accountLocale(body?.locale)) });
  });

  // The page posts the token it found in the link. Opening the link alone changes
  // nothing, so a mail scanner that visits it does not use it up.
  app.post("/verify-email", async (c) => {
    const limited = await overLimit(c, [[LIMITS.confirmByConnection, connectionOf(c)]]);
    if (limited) return limited;

    const body = await readBody(c);
    const token = typeof body?.token === "string" ? body.token : "";
    const db = c.get("db");
    const userId = token ? await consumeToken(db, "citizen-verify-email", token) : null;
    const verified = userId
      ? await db
          .update(authUsers)
          .set({ emailVerified: true, updatedAt: new Date().toISOString() })
          .where(eq(authUsers.id, userId))
          .returning({ id: authUsers.id })
      : [];
    if (verified.length === 0) return c.json({ error: "This link is not valid", code: "invalid_link" }, 400);
    return c.json({ verified: true });
  });

  // The answer never depends on whether the address has an account, whose it is, or
  // whether that one email went out. It only says if this site can send email at all.
  app.post("/password-reset", async (c) => {
    const body = await readBody(c);
    const email = normalizeEmail(body?.email);
    if (!email || email.length > MAX_EMAIL_LENGTH || !EMAIL_SHAPE.test(email)) {
      return c.json({ error: "Email format is invalid", code: "invalid_email" }, 400);
    }
    if (!emailAvailable(c.env)) {
      return c.json({ error: "This site cannot send email right now", code: "email_unavailable" }, 503);
    }

    const limited = await overLimit(c, [
      [LIMITS.resetByConnection, connectionOf(c)],
      [LIMITS.resetByAccount, email],
    ]);
    if (limited) return limited;

    const locale = accountLocale(body?.locale);
    // Looking the account up also happens after answering, so the time it takes says nothing either.
    await afterResponse(
      c,
      (async () => {
        const user = await findUserByEmail(c.get("db"), email);
        // Operators recover access through their institution, not through this public door.
        if (!user || (await isOperator(c.get("db"), user.id))) return;
        await emailLink(c, "citizen-reset-password", user, locale);
      })(),
    );
    return c.json({ requested: true });
  });

  app.post("/password-reset/confirm", async (c) => {
    const limited = await overLimit(c, [[LIMITS.confirmByConnection, connectionOf(c)]]);
    if (limited) return limited;

    const body = await readBody(c);
    const token = typeof body?.token === "string" ? body.token : "";
    const password = typeof body?.password === "string" ? body.password : "";
    // Before touching the token: a password that is too short must not use up the link.
    if (!passwordFits(password)) return c.json(passwordError, 400);

    const invalidLink = () => c.json({ error: "This link is not valid", code: "invalid_link" }, 400);
    const passwordHash = await hashPassword(password);

    const db = c.get("db");
    const userId = token ? await consumeToken(db, "citizen-reset-password", token) : null;
    // Someone may have become an operator after asking for the link.
    if (!userId || (await isOperator(db, userId))) return invalidLink();
    const user = await findUserById(c, userId);
    if (!user) return invalidLink();

    const now = new Date().toISOString();
    const [, , , closed] = await db.batch([
      db
        .update(authAccounts)
        .set({ password: passwordHash, updatedAt: now })
        .where(and(eq(authAccounts.userId, userId), eq(authAccounts.providerId, "credential"))),
      // The link arrived at the address, which is what verifying it means.
      db.update(authUsers).set({ emailVerified: true, updatedAt: now }).where(eq(authUsers.id, userId)),
      db
        .delete(authVerifications)
        .where(
          inArray(authVerifications.identifier, [
            tokenOwner("citizen-reset-password", userId),
            tokenOwner("citizen-verify-email", userId),
          ]),
        ),
      // Every session, this browser's included: whoever is here signs in with the new password.
      db.delete(authSessions).where(eq(authSessions.userId, userId)).returning({ id: authSessions.id }),
    ]);
    await forgetSessionCopies(closed.map((session) => session.id));
    await clearAttempts(c, LIMITS.signInByAccount, user.email);
    return c.json({ changed: true });
  });

  // What the page says before it asks for the password: whether this door is for the person, and what stays behind.
  app.get("/delete-account", async (c) => {
    const user = await currentUser(c);
    if (!user) return c.json({ error: "Not signed in", code: "signed_out" }, 401);
    const db = c.get("db");
    const [operator, stays] = await Promise.all([isOperator(db, user.id), whatStays(db, user.id)]);
    return c.json({ allowed: !operator, reason: operator ? "operator" : null, ...stays });
  });

  // Deletes the account of whoever is signed in, at once. The order is the point: nothing is asked of anybody
  // before the password is right, and nothing is deleted here before everything outside this database is closed.
  app.post("/delete-account", async (c) => {
    const user = await currentUser(c);
    if (!user) return c.json({ error: "Not signed in", code: "signed_out" }, 401);

    const body = await readBody(c);
    if (!body) return c.json({ error: "Invalid JSON body", code: "invalid_body" }, 400);
    const { password } = body;
    if (!password || typeof password !== "string") return c.json({ error: "Password is required", code: "required" }, 400);

    const limited = await overLimit(c, [
      [LIMITS.deleteAccountByConnection, connectionOf(c)],
      [LIMITS.deleteAccountByAccount, user.id],
    ]);
    if (limited) return limited;

    // The session alone is not enough: a browser left open must not be able to do this.
    const rejected = () => c.json({ error: "Invalid password", code: "invalid_credentials" }, 400);
    const db = c.get("db");
    const [account] = await db
      .select()
      .from(authAccounts)
      .where(and(eq(authAccounts.userId, user.id), eq(authAccounts.providerId, "credential")));
    if (!account?.password) return rejected();
    try {
      if (!(await verifyPassword({ hash: account.password, password }))) return rejected();
    } catch {
      return rejected();
    }
    await clearAttempts(c, LIMITS.deleteAccountByAccount, user.id);

    // An institution keeps who acted for it. Whoever administers it takes the membership away first.
    if (await isOperator(db, user.id)) {
      return c.json({ error: "Ask whoever administers your institution to remove this account", code: "needs_admin" }, 409);
    }

    // The payments and the numbers of the shared links are another worker's. It is asked as the person, and
    // nothing is deleted here unless it says that nothing of theirs is open there.
    const left = await leaveEconomy(c.env, c.req.header("cookie") ?? "", user.id);
    if (left === "subscription_open") {
      return c.json({ error: "A subscription of this account is still open", code: "subscription_open" }, 409);
    }
    if (left === "payment_confirming") {
      return c.json({ error: "A payment of this account is being confirmed", code: "payment_confirming" }, 409);
    }
    if (left === "rate_limited") return c.json({ error: "Too many attempts", code: "rate_limited" }, 429);
    if (left !== "left") return c.json({ error: "The account cannot be deleted right now", code: "economy_unavailable" }, 503);

    try {
      await forgetInManifests(db, c.env.ASSETS, user.id);
    } catch (error) {
      console.error("[public-auth] a contribution still names the account", error instanceof Error ? error.message : error);
      return c.json({ error: "The account cannot be deleted right now", code: "storage_unavailable" }, 503);
    }

    let sessions: string[];
    try {
      ({ sessions } = await eraseAccount(db, user.id, { withdrawText: body.withdrawText === true }));
    } catch (error) {
      if (error instanceof SubscriptionOpenError) {
        return c.json({ error: "A subscription of this account is still open", code: "subscription_open" }, 409);
      }
      console.error("[public-auth] account not deleted", error instanceof Error ? error.message : error);
      return c.json({ error: "Failed to delete the account", code: "failed" }, 500);
    }

    // The account is gone from here on: what is left to tidy is reported, not raised.
    try {
      await forgetSessionCopies(sessions);
      await clearAttempts(c, LIMITS.signInByAccount, user.email);
    } catch (error) {
      console.error("[public-auth] leftovers of a deleted account", error instanceof Error ? error.message : error);
    }
    c.header("set-cookie", serializeAuthCookie(c, "", { maxAge: 0 }));
    return c.json({ deleted: true });
  });

  return app;
}
