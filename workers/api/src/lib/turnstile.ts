import type { Env } from "./types.js";
import { isLocalSite, publicSite } from "./site-url.js";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const TIMEOUT_MS = 8_000;
const MAX_TOKEN_LENGTH = 2_048;

type TurnstileEnv = Pick<Env, "TURNSTILE_SITE_KEY" | "TURNSTILE_SECRET_KEY" | "PUBLIC_SITE_URL">;

export type TurnstileResult = "ok" | "rejected" | "unreachable";

/** The secret is what lets the worker ask Cloudflare. Empty means sign-up degrades without the check. */
export function turnstileRequired(env: TurnstileEnv): boolean {
  return Boolean(env.TURNSTILE_SECRET_KEY?.trim());
}

/**
 * The key the page needs to draw the widget, or null when Turnstile is off.
 * The page needs both keys. The worker still requires a token when only the secret is set.
 */
export function turnstileSiteKey(env: TurnstileEnv): string | null {
  return env.TURNSTILE_SITE_KEY && turnstileRequired(env) ? env.TURNSTILE_SITE_KEY : null;
}

/** Off is normal on a developer's machine. On the public site it has to show in the logs. */
export function reportTurnstileOff(env: TurnstileEnv): void {
  if (turnstileRequired(env) || isLocalSite(publicSite(env))) return;
  console.error(
    "[public-auth] Turnstile is off: a sign-up was accepted without it. Set TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY.",
  );
}

export async function checkTurnstile(
  env: TurnstileEnv,
  token: unknown,
  action: string,
  ip: string | undefined,
): Promise<TurnstileResult> {
  if (typeof token !== "string" || !token || token.length > MAX_TOKEN_LENGTH) return "rejected";

  let result: { success?: boolean; hostname?: string; action?: string };
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    result = await response.json();
  } catch {
    return "unreachable";
  }
  if (!result.success) return "rejected";

  // Cloudflare's test keys answer with example.com and no action, so a local site cannot check them.
  const site = publicSite(env);
  if (isLocalSite(site)) return "ok";
  const hosts = [site.hostname, `www.${site.hostname}`];
  return result.action === action && hosts.includes(result.hostname ?? "") ? "ok" : "rejected";
}
