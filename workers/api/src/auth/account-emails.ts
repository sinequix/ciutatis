import type { EmailMessageContent } from "../lib/email.js";
import type { TokenPurpose } from "./one-time-tokens.js";

export type AccountLocale = "es" | "en";

export const accountLocale = (value: unknown): AccountLocale => (value === "en" ? "en" : "es");

const ACCOUNT_PATH: Record<AccountLocale, string> = { es: "/es/cuenta", en: "/account" };

/** The page reads these names in `apps/landing/lib/account.ts`. */
const LINK_KEY: Record<TokenPurpose, string> = {
  "citizen-verify-email": "verify",
  "citizen-reset-password": "reset",
};

/** The token goes after `#`: browsers do not send that part, so it stays out of server logs. */
export function accountLink(site: URL, locale: AccountLocale, purpose: TokenPurpose, token: string): string {
  return new URL(`${ACCOUNT_PATH[locale]}#${LINK_KEY[purpose]}=${token}`, site).toString();
}

// The person's name is left out on purpose: anyone can sign up with someone else's
// email and a "name" that is really a message, and we would be delivering it.
const COPY: Record<AccountLocale, Record<TokenPurpose, { subject: string; intro: string; action: string; note: string }>> = {
  es: {
    "citizen-verify-email": {
      subject: "Confirmá tu email en Ciutatis",
      intro: "Se creó una cuenta en Ciutatis con esta dirección. Confirmá que es tuya:",
      action: "Confirmar mi email",
      note: "El enlace vale 24 horas. Si no creaste la cuenta, no lo abras: ignorá este mensaje.",
    },
    "citizen-reset-password": {
      subject: "Cambiá tu contraseña de Ciutatis",
      intro: "Pidieron cambiar la contraseña de tu cuenta de Ciutatis. Para elegir una nueva:",
      action: "Elegir una contraseña nueva",
      note: "El enlace vale una hora y sirve una sola vez. Si no lo pediste, ignorá este mensaje: tu contraseña no cambia.",
    },
  },
  en: {
    "citizen-verify-email": {
      subject: "Confirm your email on Ciutatis",
      intro: "A Ciutatis account was created with this address. Confirm that it is yours:",
      action: "Confirm my email",
      note: "The link works for 24 hours. If you did not create the account, do not open it: ignore this message.",
    },
    "citizen-reset-password": {
      subject: "Change your Ciutatis password",
      intro: "Someone asked to change the password of your Ciutatis account. To choose a new one:",
      action: "Choose a new password",
      note: "The link works for one hour and only once. If you did not ask for it, ignore this message: your password stays the same.",
    },
  },
};

/** `link` is built by `accountLink` from configuration and an alphanumeric token, so it needs no escaping. */
export function accountEmail(locale: AccountLocale, purpose: TokenPurpose, link: string): EmailMessageContent {
  const { subject, intro, action, note } = COPY[locale][purpose];
  return {
    subject,
    text: `${intro}\n\n${link}\n\n${note}\n\nCiutatis`,
    html: [
      `<!doctype html><html lang="${locale}"><body style="font-family:Georgia,serif;color:#1c1917;line-height:1.5">`,
      `<p>${intro}</p>`,
      `<p><a href="${link}" style="color:#1c1917;font-weight:bold">${action}</a></p>`,
      `<p style="font-size:14px">${link}</p>`,
      `<p style="font-size:14px">${note}</p>`,
      `<p>Ciutatis</p></body></html>`,
    ].join(""),
  };
}
