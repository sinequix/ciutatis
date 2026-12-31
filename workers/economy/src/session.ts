/**
 * Who is asking. This worker keeps no session of its own: it asks the worker that serves the
 * accounts of the site, `ciutatis-admin-api`, over a service binding, with the cookie the
 * browser sent. There is one implementation of the session, in workers/api.
 *
 * Three answers, and the third one matters. A lookup that fails, takes too long or answers
 * something unexpected is "unknown": never a person, and never "nobody" either, because the
 * page would tell somebody whose session is fine that it ended.
 */
export interface AccountsService {
  fetch(request: Request): Promise<Response>;
}

/**
 * `emailVerified` is false unless the other worker says true in so many words. `email` is the address of the
 * account, or null when the other worker did not say one: only the payment page is told it (billing.ts).
 */
export type Who = { kind: "person"; userId: string; emailVerified: boolean; email: string | null } | { kind: "nobody" } | { kind: "unknown" };

export const SESSION_PATH = "/api/public/auth/session";
export const SESSION_TIMEOUT_MS = 3000;

export async function whoIs(accounts: AccountsService | undefined, request: Request, timeoutMs = SESSION_TIMEOUT_MS): Promise<Who> {
  const cookie = request.headers.get("cookie");
  // No cookie is no session, and it needs no lookup to say so.
  if (!cookie) return { kind: "nobody" };
  if (!accounts) return { kind: "unknown" };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Only the cookie goes along. An Authorization header would make the other worker read another kind of session.
    const lookup = accounts.fetch(new Request(new URL(SESSION_PATH, request.url), { headers: { cookie, accept: "application/json" } }));
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("the session lookup took too long")), timeoutMs);
    });
    const user = Promise.race([lookup, late]).then(async (response) => {
      if (response.status !== 200) throw new Error(`the session lookup answered ${response.status}`);
      return ((await response.json()) as { user?: unknown } | null)?.user;
    });
    return readUser(await Promise.race([user, late]));
  } catch (error) {
    console.error("[economy] session lookup failed", error instanceof Error ? error.message : error);
    return { kind: "unknown" };
  } finally {
    clearTimeout(timer);
  }
}

/** `null` is how the other worker says "nobody". Anything else that is not a user with an id is an answer nobody can read. */
function readUser(user: unknown): Who {
  if (user === null) return { kind: "nobody" };
  const { id, emailVerified, email } = (user && typeof user === "object" ? user : {}) as { id?: unknown; emailVerified?: unknown; email?: unknown };
  if (typeof id !== "string" || id.length === 0) return { kind: "unknown" };
  return { kind: "person", userId: id, emailVerified: emailVerified === true, email: typeof email === "string" && email.includes("@") && email.length <= 320 ? email : null };
}
