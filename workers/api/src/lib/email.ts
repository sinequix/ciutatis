import type { Env } from "./types.js";

/**
 * The one place that sends email, through the Cloudflare `send_email` binding.
 * It never throws: an account must work the same when no email can go out.
 */
export type EmailOutcome =
  | "sent"
  /** Sending is not set up in this deployment. */
  | "unavailable"
  /** It is set up and this message did not go out. */
  | "failed";

export interface EmailMessageContent {
  subject: string;
  text: string;
  html: string;
}

type EmailEnv = Pick<Env, "EMAIL" | "AUTH_EMAIL_FROM">;

export function emailAvailable(env: EmailEnv): boolean {
  return Boolean(env.EMAIL && env.AUTH_EMAIL_FROM);
}

export async function sendEmail(env: EmailEnv, to: string, content: EmailMessageContent): Promise<EmailOutcome> {
  if (!env.EMAIL || !env.AUTH_EMAIL_FROM) return "unavailable";
  try {
    await env.EMAIL.send({ from: { email: env.AUTH_EMAIL_FROM, name: "Ciutatis" }, to, ...content });
    return "sent";
  } catch (error) {
    // The code says why (for example E_RECIPIENT_PLAN_RESTRICTED). The message may carry the address, so it is not logged.
    const code = error instanceof Error && "code" in error ? String(error.code) : "unknown";
    console.error(`[email] not sent: ${code}`);
    return "failed";
  }
}
