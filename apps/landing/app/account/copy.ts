import type { EmailOutcome } from "../../lib/account";
import type { Locale } from "../../lib/routes";

interface AccountCopy {
  signInTab: string;
  signUpTab: string;
  nameLabel: string;
  emailLabel: string;
  passwordLabel: string;
  signInCta: string;
  signUpCta: string;
  working: string;
  operatorNote: string;
  operatorCta: string;
  returnLink: string;
  forgot: { link: string; title: string; body: string; cta: string; sent: string; unavailable: string; back: string };
  reset: { title: string; body: string; label: string; repeatLabel: string; cta: string; done: string; again: string };
  verify: {
    title: string;
    body: string;
    cta: string;
    done: string;
    pending: string;
    resend: string;
    outcome: Record<EmailOutcome, string>;
  };
  turnstileFailed: string;
  errors: Record<string, string> & { generic: string };
  rateLimited: (minutes: number) => string;
}

/** Text of the sign-in, sign-up, recovery and verification forms. `errors` is keyed by the worker's `code`. */
export const accountCopy: Record<Locale, AccountCopy> = {
  en: {
    signInTab: "Sign in",
    signUpTab: "Create account",
    nameLabel: "Name",
    emailLabel: "Email",
    passwordLabel: "Password",
    signInCta: "Sign in",
    signUpCta: "Create account",
    working: "Please wait…",
    operatorNote: "Run an institution? Operators sign in on the admin.",
    operatorCta: "Operator sign in",
    returnLink: "Back to where you were",
    forgot: {
      link: "I forgot my password",
      title: "Recover your password",
      body: "Enter your account's email and we will send you a link to choose a new password.",
      cta: "Send me the link",
      sent: "If there is a citizen account with that email, the link is on its way. It works for one hour. Check your spam folder too.",
      unavailable: "We cannot send email right now, so passwords cannot be recovered yet.",
      back: "Back to sign in",
    },
    reset: {
      title: "Choose a new password",
      body: "Changing it signs you out on every device.",
      label: "New password",
      repeatLabel: "Repeat the new password",
      cta: "Change password",
      done: "Your password was changed. Sign in with the new one.",
      again: "Ask for another link",
    },
    verify: {
      title: "Confirm your email",
      body: "Confirm that this email is yours. If you did not create a Ciutatis account, close this page.",
      cta: "Confirm my email",
      done: "Your email is confirmed.",
      pending: "Your email is not confirmed yet. You can use your account anyway.",
      resend: "Send the link again",
      outcome: {
        sent: "We sent you a link to confirm your email. It works for 24 hours. Check your spam folder too.",
        failed: "We could not send the email. Your account works; try again later.",
        unavailable: "We cannot send email right now. Your account works; you can confirm your email later.",
        already_verified: "Your email is confirmed.",
      },
    },
    turnstileFailed: "The check that you are a person did not load. Reload the page, or allow challenges.cloudflare.com in your blocker.",
    errors: {
      required: "Please fill in all fields.",
      weak_password: "The password must have between 8 and 256 characters.",
      password_mismatch: "The two passwords are not the same.",
      invalid_email: "That email address does not look right.",
      invalid_credentials: "Invalid email or password.",
      exists: "An account with this email already exists.",
      email_unavailable: "We cannot send email right now. Try again later.",
      invalid_link: "This link was already used or has expired.",
      signed_out: "Your session ended. Sign in again.",
      turnstile_failed: "We could not check that you are a person. Try again.",
      turnstile_unreachable: "The check that you are a person is not answering. Try again in a few minutes.",
      generic: "Something went wrong. Please try again.",
    },
    rateLimited: (minutes) => `Too many attempts. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
  },
  es: {
    signInTab: "Ingresar",
    signUpTab: "Crear cuenta",
    nameLabel: "Nombre",
    emailLabel: "Email",
    passwordLabel: "Contraseña",
    signInCta: "Ingresar",
    signUpCta: "Crear cuenta",
    working: "Esperá un momento…",
    operatorNote: "¿Operás una institución? Los operadores ingresan en el admin.",
    operatorCta: "Ingreso de operadores",
    returnLink: "Volver a donde estabas",
    forgot: {
      link: "Olvidé mi contraseña",
      title: "Recuperá tu contraseña",
      body: "Escribí el email de tu cuenta y te mandamos un enlace para elegir una contraseña nueva.",
      cta: "Mandame el enlace",
      sent: "Si hay una cuenta ciudadana con ese email, el enlace está en camino. Vale una hora. Mirá también en correo no deseado.",
      unavailable: "Ahora no podemos mandar emails, así que todavía no se puede recuperar la contraseña.",
      back: "Volver a ingresar",
    },
    reset: {
      title: "Elegí una contraseña nueva",
      body: "Al cambiarla se cierra tu sesión en todos los dispositivos.",
      label: "Contraseña nueva",
      repeatLabel: "Repetí la contraseña nueva",
      cta: "Cambiar contraseña",
      done: "Tu contraseña cambió. Ingresá con la nueva.",
      again: "Pedir otro enlace",
    },
    verify: {
      title: "Confirmá tu email",
      body: "Confirmá que este email es tuyo. Si no creaste una cuenta en Ciutatis, cerrá esta página.",
      cta: "Confirmar mi email",
      done: "Tu email quedó confirmado.",
      pending: "Todavía no confirmaste tu email. Podés usar la cuenta igual.",
      resend: "Mandar el enlace otra vez",
      outcome: {
        sent: "Te mandamos un enlace para confirmar tu email. Vale 24 horas. Mirá también en correo no deseado.",
        failed: "No pudimos mandar el email. Tu cuenta funciona; probá más tarde.",
        unavailable: "Ahora no podemos mandar emails. Tu cuenta funciona; vas a poder confirmar el email más adelante.",
        already_verified: "Tu email quedó confirmado.",
      },
    },
    turnstileFailed: "No cargó la verificación de que sos una persona. Recargá la página o permití challenges.cloudflare.com en tu bloqueador.",
    errors: {
      required: "Completá todos los campos.",
      weak_password: "La contraseña debe tener entre 8 y 256 caracteres.",
      password_mismatch: "Las dos contraseñas no son iguales.",
      invalid_email: "Ese email no parece correcto.",
      invalid_credentials: "Email o contraseña inválidos.",
      exists: "Ya existe una cuenta con este email.",
      email_unavailable: "Ahora no podemos mandar emails. Probá más tarde.",
      invalid_link: "Este enlace ya se usó o venció.",
      signed_out: "Tu sesión se cerró. Ingresá de nuevo.",
      turnstile_failed: "No pudimos verificar que sos una persona. Probá de nuevo.",
      turnstile_unreachable: "La verificación de que sos una persona no responde. Probá en unos minutos.",
      generic: "Algo salió mal. Probá de nuevo.",
    },
    rateLimited: (minutes) => `Demasiados intentos. Probá de nuevo en ${minutes} ${minutes === 1 ? "minuto" : "minutos"}.`,
  },
};

export function accountError(locale: Locale, code: string, waitMinutes = 1): string {
  const t = accountCopy[locale];
  if (code === "rate_limited") return t.rateLimited(waitMinutes);
  return t.errors[code] ?? t.errors.generic;
}
