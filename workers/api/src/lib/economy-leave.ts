import { publicSite } from "./site-url.js";

/**
 * Asking the worker of the economy panel to close what a person has there, before their account is deleted. That
 * worker owns the payments and the bucket of the shared links, and this one reaches neither. It is asked as the
 * person: with their cookie, as a page of the site would, so that worker checks the session the way it always does
 * and this binding gives nobody a way to act for somebody else.
 */
export interface EconomyService {
  fetch(request: Request): Promise<Response>;
}

/** `left`: nothing of the person is open there any more. Anything else, and the account stays. */
export type LeaveOutcome = "left" | "subscription_open" | "payment_confirming" | "rate_limited" | "unavailable";

export const LEAVE_PATH = "/api/economy/me/leave";
/** The header a page says who it thinks is signed in with. The same name as `PERSON_HEADER` in packages/economy/src/saved.ts. */
export const PERSON_HEADER = "x-ciutatis-person";
/** Rebill is asked about each subscription, one after another. Past this the person is told to try again. */
export const LEAVE_TIMEOUT_MS = 20_000;

export async function leaveEconomy(
  env: { ECONOMY?: EconomyService; PUBLIC_SITE_URL?: string },
  cookie: string,
  userId: string,
  timeoutMs = LEAVE_TIMEOUT_MS,
): Promise<LeaveOutcome> {
  if (!env.ECONOMY) return "unavailable";
  const site = publicSite(env);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const asked = env.ECONOMY.fetch(
      new Request(new URL(LEAVE_PATH, site), {
        method: "POST",
        headers: { cookie, origin: site.origin, "content-type": "application/json", accept: "application/json", [PERSON_HEADER]: userId },
        body: "{}",
      }),
    );
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error("the economy worker took too long")), timeoutMs);
    });
    const response = await Promise.race([asked, late]);
    if (response.status === 200) {
      const body = (await response.json().catch(() => null)) as { left?: unknown } | null;
      return body?.left === true ? "left" : "unavailable";
    }
    if (response.status === 409) {
      const body = (await response.json().catch(() => null)) as { reason?: unknown } | null;
      return body?.reason === "payment-confirming" ? "payment_confirming" : "subscription_open";
    }
    if (response.status === 429) return "rate_limited";
    console.error("[account-deletion] the economy worker answered", response.status);
    return "unavailable";
  } catch (error) {
    console.error("[account-deletion] the economy worker did not answer", error instanceof Error ? error.message : error);
    return "unavailable";
  } finally {
    clearTimeout(timer);
  }
}
