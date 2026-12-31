import { PERSON_HEADER } from "@ciutatis/economy";
import { Hono, type MiddlewareHandler } from "hono";

import { whoIs, type AccountsService } from "./session.js";

/**
 * What the routes that store something of a person have in common: how they refuse, how they
 * read a body, which pages may write, and who is asking.
 *
 * `error` is a short text in English, as in the rest of this worker. `reason` is what the page
 * reads to say it in the reader's language.
 */
export interface PersonEnv {
  /** The worker that serves the site's accounts. Without it nobody can be recognised, and these routes answer 503. */
  ACCOUNTS?: AccountsService;
  /** Other origins whose pages may write, separated by commas. Unset in production: only the site's own origin writes. */
  ECONOMY_PANEL_ORIGINS?: string;
}

export type PersonVars = { Variables: { userId: string; emailVerified: boolean; email: string | null } };

export class Refusal extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409 | 410 | 413 | 415 | 422 | 429 | 503,
    readonly reason: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

/** The accounts did not say who is asking, which is not the same as nobody. */
export const sessionUnavailable = (): Refusal => new Refusal(503, "session-unavailable", "session lookup unavailable");

/** Routes that answer a refusal with its reason and are never cached. `what` names them in the log. */
export function newRoutes(what: string): Hono<PersonVars> {
  const app = new Hono<PersonVars>();
  app.onError((error, c) => {
    // Set here too: an error answers without going back through the handlers.
    c.header("cache-control", "no-store");
    if (error instanceof Refusal) {
      const response = c.json({ error: error.message, reason: error.reason, ...error.extra }, error.status);
      for (const [name, value] of Object.entries(error.headers)) response.headers.set(name, value);
      return response;
    }
    console.error(`[economy] ${what}`, error instanceof Error ? error.message : error);
    return c.json({ error: "internal error" }, 500);
  });
  app.use("*", async (c, next) => {
    c.header("cache-control", "no-store");
    await next();
  });
  return app;
}

/** The request says it comes from a page of this site, or of one of the other origins that may write. */
export function fromHere(env: PersonEnv, request: Request): boolean {
  const origin = request.headers.get("origin");
  const allowed = new Set([new URL(request.url).origin, ...(env.ECONOMY_PANEL_ORIGINS ?? "").split(",").map((item) => item.trim())].filter(Boolean));
  return Boolean(origin) && allowed.has(origin!);
}

/** A write comes from a page of this site and says it is JSON. A form of another site can do neither. */
export function writesFromHere(env: PersonEnv): MiddlewareHandler<PersonVars> {
  return async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      if (!fromHere(env, c.req.raw)) throw new Refusal(403, "origin", "origin not allowed");
      const type = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
      if (type !== "application/json") throw new Refusal(415, "content-type", "content type must be application/json");
    }
    await next();
  };
}

/**
 * Who is asking, and that it is who the page thinks it is. A page open since before somebody else signed in from another tab
 * sends their cookie: without this it would show them the panels of one person as the other's, and save the edits of one in the
 * account of the other. It goes before any route reads or writes, and a page that does not say it is refused too.
 */
export function signedIn(env: PersonEnv): MiddlewareHandler<PersonVars> {
  return async (c, next) => {
    const who = await whoIs(env.ACCOUNTS, c.req.raw);
    if (who.kind === "unknown") throw sessionUnavailable();
    if (who.kind === "nobody") return c.json({ error: "sign in required", reason: "signed-out" }, 401);
    if (c.req.header(PERSON_HEADER) !== who.userId) throw new Refusal(403, "other-person", "another person is signed in");
    c.set("userId", who.userId);
    c.set("emailVerified", who.emailVerified);
    c.set("email", who.email);
    await next();
  };
}

/** The bytes of a body, as they came, and no more than `maxBytes` of them. */
export async function readBytes(request: Request, maxBytes: number): Promise<Uint8Array> {
  const tooLarge = () => new Refusal(413, "too-large", "too large");
  if (Number(request.headers.get("content-length") ?? "0") > maxBytes) throw tooLarge();
  // The length is what the sender says. The bytes are counted as they come, and the reading stops at the limit.
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let part = await reader?.read(); part && !part.done; part = await reader!.read()) {
    size += part.value.byteLength;
    if (size > maxBytes) {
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
  return bytes;
}

export async function readBody(request: Request, maxBytes: number): Promise<Record<string, unknown>> {
  return parseBody(await readBytes(request, maxBytes));
}

/** The object a body of JSON holds. */
export function parseBody(bytes: Uint8Array): Record<string, unknown> {
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Refusal(400, "invalid", "invalid JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Refusal(400, "invalid", "the body must be an object");
  return body as Record<string, unknown>;
}
