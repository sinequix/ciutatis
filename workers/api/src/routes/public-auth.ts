import { Hono } from "hono";
import { and, eq, inArray } from "drizzle-orm";
import { authUsers, authAccounts, authSessions, authVerifications } from "@ciutatis/db-cloudflare";
import type { AppContext, AppEnv } from "../lib/types.js";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { accountEmail, accountLink, accountLocale, type AccountLocale } from "../auth/account-emails.js";
import { parseAuthCookie, serializeAuthCookie } from "../auth/cookies.js";
import { consumeToken, issueToken, purgeExpired, tokenOwner, type TokenPurpose } from "../auth/one-time-tokens.js";
import { LIMITS, clearAttempts, connectionOf, countAttempt, type Limit } from "../auth/rate-limit.js";
import { forgetSessionCopies, isOperator, openSession, renewCitizenSession } from "../auth/sessions.js";
import { emailAvailable, sendEmail, type EmailOutcome } from "../lib/email.js";
import { publicSite } from "../lib/site-url.js";
import { checkTurnstile, reportTurnstileOff, turnstileSiteKey } from "../lib/turnstile.js";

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

type User = typeof authUsers.$inferSelect;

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

/** A 429 if this attempt goes over any of the limits, or null. */
async function overLimit(c: AppContext, checks: Array<[Limit, string]>): Promise<Response | null> {
  for (const [limit, subject] of checks) {
    const wait = await countAttempt(c, limit, subject);
    if (wait !== null) {
      return c.json({ error: "Too many attempts. Try again later.", code: "rate_limited" }, 429, {
        "Retry-After": String(wait),
      });
    }
  }
  return null;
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

async function findUserByEmail(c: AppContext, email: string): Promise<User | null> {
  const [user] = await c.get("db").select().from(authUsers).where(eq(authUsers.email, email));
  return user ?? null;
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

    if (turnstileSiteKey(c.env)) {
      const check = await checkTurnstile(c.env, body.turnstileToken, SIGN_UP_ACTION, c.req.header("cf-connecting-ip"));
      if (check === "unreachable") {
        return c.json({ error: "The anti-bot check is not answering", code: "turnstile_unreachable" }, 503);
      }
      if (check === "rejected") return c.json({ error: "The anti-bot check failed", code: "turnstile_failed" }, 403);
    } else {
      reportTurnstileOff(c.env);
    }

    if (await findUserByEmail(c, email)) {
      return c.json({ error: "An account with this email already exists", code: "exists" }, 409);
    }

    const now = new Date().toISOString();
    const user = { id: crypto.randomUUID(), name, email, emailVerified: false, createdAt: now, updatedAt: now };
    try {
      const passwordHash = await hashPassword(password);
      const db = c.get("db");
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

    const limited = await overLimit(c, [
      [LIMITS.signInByConnection, connectionOf(c)],
      [LIMITS.signInByAccount, email],
    ]);
    if (limited) return limited;

    const rejected = () => c.json({ error: "Invalid email or password", code: "invalid_credentials" }, 400);

    const user = await findUserByEmail(c, email);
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

  app.post("/sign-out", async (c) => {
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
        const user = await findUserByEmail(c, email);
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

  return app;
}
