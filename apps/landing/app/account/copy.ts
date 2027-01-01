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
  /** Deleting the account. Its `errors` are the worker's codes that mean something else here, or only exist here. */
  deleteAccount: {
    open: string;
    title: string;
    gone: string;
    requests: (total: number, open: number) => string;
    contributions: (total: number) => string;
    withdraw: string;
    withdrawHint: string;
    passwordLabel: string;
    cta: string;
    cancel: string;
    operator: string;
    unread: string;
    retry: string;
    done: string;
    errors: Record<string, string>;
  };
}

/** What replaces the words of a request when its author asks for them to go. The worker writes it: `WITHDRAWN_TEXT` in workers/api/src/auth/account-deletion.ts. */
const WITHDRAWN_TEXT = "Texto retirado a pedido de quien lo escribió";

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
    deleteAccount: {
      open: "Delete my account",
      title: "Delete your account",
      gone: "It is deleted now and cannot be undone. Your account and password go, with your saved panels, your shared links and your public name. If you have a subscription, it is cancelled: it is not charged again, and the days already paid for are lost.",
      requests: (total, open) =>
        (total === 1
          ? "Your request stays with the institution and its public link keeps working, but it stops saying it is yours."
          : `Your ${total} requests stay with the institution and their public links keep working, but they stop saying they are yours.`) +
        (open === 0
          ? ""
          : total === 1
            ? " It is still open: the institution will no longer be able to write to you about it."
            : open === 1
              ? " One is still open: the institution will no longer be able to write to you about it."
              : ` ${open} are still open: the institution will no longer be able to write to you about them.`),
      contributions: (total) =>
        total === 1 ? "The document you contributed stays. It stops saying that you sent it." : `The ${total} documents you contributed stay. They stop saying that you sent them.`,
      withdraw: "I also want the text of my requests deleted",
      withdrawHint: `The title, the description and your comments are replaced by “${WITHDRAWN_TEXT}”, in what the institution reads and in what is public.`,
      passwordLabel: "Your password, to confirm",
      cta: "Delete my account for good",
      cancel: "Keep my account",
      operator:
        "Your account has a role or a membership in an institution, so it is not deleted from here. Ask whoever administers the institution to remove it. After that you can delete the account on this page.",
      unread: "We could not read what your account has. Try again.",
      retry: "Try again",
      done: "Your account was deleted.",
      errors: {
        required: "Enter your password.",
        invalid_credentials: "That is not the password.",
        needs_admin: "Your account has a role or a membership in an institution. Ask whoever administers it to remove it first.",
        subscription_open: "Your account has a subscription we could not cancel from here, and the account stays while it is open. Cancel it under “My subscription” and try again.",
        payment_confirming: "A payment of yours is being confirmed. Try again in a few minutes.",
        // The economy worker goes first, and what it stops does not come back. After `economy_unavailable` nobody
        // knows how far it got; after the other two it had finished.
        economy_unavailable:
          "We could not delete your account just now, and it is still open. If you had a subscription or shared links, they may already be cancelled and closed. Try again in a few minutes.",
        storage_unavailable:
          "We could not delete your account just now, and it is still open. If you had a subscription or shared links, they are already cancelled and closed, and they do not come back. Try again in a few minutes.",
        failed:
          "We could not delete your account just now, and it is still open. If you had a subscription or shared links, they are already cancelled and closed, and they do not come back. Try again in a few minutes.",
      },
    },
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
    deleteAccount: {
      open: "Borrar mi cuenta",
      title: "Borrar tu cuenta",
      gone: "Se borra ahora y no se puede deshacer. Se van tu cuenta y tu contraseña, con tus paneles guardados, tus enlaces compartidos y tu nombre público. Si tenés una suscripción, se cancela: no se cobra más y se pierden los días que ya estaban pagos.",
      requests: (total, open) =>
        (total === 1
          ? "Tu pedido queda en la institución y su enlace público sigue funcionando, pero deja de decir que es tuyo."
          : `Tus ${total} pedidos quedan en la institución y sus enlaces públicos siguen funcionando, pero dejan de decir que son tuyos.`) +
        (open === 0
          ? ""
          : total === 1
            ? " Sigue abierto: la institución ya no va a poder escribirte por él."
            : open === 1
              ? " Uno sigue abierto: la institución ya no va a poder escribirte por él."
              : ` ${open} siguen abiertos: la institución ya no va a poder escribirte por ellos.`),
      contributions: (total) =>
        total === 1 ? "El documento que aportaste queda. Deja de decir que lo mandaste vos." : `Los ${total} documentos que aportaste quedan. Dejan de decir que los mandaste vos.`,
      withdraw: "También quiero que borren el texto de mis pedidos",
      withdrawHint: `El título, la descripción y tus comentarios se reemplazan por «${WITHDRAWN_TEXT}», en lo que lee la institución y en lo que se ve en público.`,
      passwordLabel: "Tu contraseña, para confirmar",
      cta: "Borrar mi cuenta para siempre",
      cancel: "No borrar",
      operator:
        "Tu cuenta tiene un rol o una membresía en una institución, y por eso no se borra desde acá. Pedile a quien administra la institución que te la quite. Después vas a poder borrar la cuenta en esta página.",
      unread: "No pudimos leer qué tiene tu cuenta. Probá de nuevo.",
      retry: "Probar de nuevo",
      done: "Tu cuenta se borró.",
      errors: {
        required: "Escribí tu contraseña.",
        invalid_credentials: "La contraseña no es correcta.",
        needs_admin: "Tu cuenta tiene un rol o una membresía en una institución. Pedile primero a quien la administra que te la quite.",
        subscription_open: "Tu cuenta tiene una suscripción que no pudimos cancelar desde acá, y mientras esté abierta la cuenta no se borra. Cancelala en «Mi suscripción» y probá de nuevo.",
        payment_confirming: "Hay un pago tuyo que se está confirmando. Probá de nuevo en unos minutos.",
        economy_unavailable:
          "Ahora no pudimos borrar tu cuenta, y sigue abierta. Si tenías una suscripción o enlaces compartidos, puede que ya estén cancelados y cerrados. Probá de nuevo en unos minutos.",
        storage_unavailable:
          "Ahora no pudimos borrar tu cuenta, y sigue abierta. Si tenías una suscripción o enlaces compartidos, ya quedaron cancelados y cerrados, y eso no vuelve atrás. Probá de nuevo en unos minutos.",
        failed:
          "Ahora no pudimos borrar tu cuenta, y sigue abierta. Si tenías una suscripción o enlaces compartidos, ya quedaron cancelados y cerrados, y eso no vuelve atrás. Probá de nuevo en unos minutos.",
      },
    },
  },
};

/** The words for an answer of the worker to a deletion. A code it has no words for is one of the forms'. */
export function deleteAccountError(locale: Locale, code: string, waitMinutes = 1): string {
  return accountCopy[locale].deleteAccount.errors[code] ?? accountError(locale, code, waitMinutes);
}

export function accountError(locale: Locale, code: string, waitMinutes = 1): string {
  const t = accountCopy[locale];
  if (code === "rate_limited") return t.rateLimited(waitMinutes);
  return t.errors[code] ?? t.errors.generic;
}
