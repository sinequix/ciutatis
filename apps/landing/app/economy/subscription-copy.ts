import type { Locale } from "../../lib/routes";
import type { ReturnedAs, SubscriptionFailure } from "./subscription-api";

/**
 * The words of the subscription in the account page. None of them says what it costs: the amount is the one the
 * provider reports for a subscription that exists, and before that the provider's page shows it.
 */

const es = {
  title: "Suscripción",
  test: "Modo de prueba: no se cobra dinero.",
  // Nothing that charges
  offer: "Con la suscripción, un modelo lee lo que escribís en el panel de economía y entiende pedidos que el vocabulario fijo no. Sin ella, el panel lee con su vocabulario fijo, como hasta ahora.",
  how: "Se paga por mes, con tarjeta y en pesos, en la página de Rebill, que muestra el importe antes de pagar. La podés cancelar cuando quieras desde acá.",
  start: "Suscribirme",
  startAgain: "Suscribirme de nuevo",
  starting: "Abriendo la página de pago…",
  resume: "Empezaste un pago y no nos llegó su confirmación. Si no lo terminaste, podés seguir donde lo dejaste.",
  resumeStart: "Seguir con el pago",
  confirming: "Estamos confirmando tu pago con Rebill. Puede tardar unos minutos.",
  confirmingStill: "Todavía no llegó la confirmación. Si pagaste, no hace falta pagar de nuevo.",
  check: "Volver a mirar",
  checking: "Mirando…",
  ended: "Tu suscripción terminó.",
  // One that charges, or did
  active: (date: string) => (date ? `Activa. Se renueva el ${date}.` : "Activa."),
  amount: (amount: string) => `${amount} por mes`,
  pastDue: "El último cobro no pasó y se va a reintentar.",
  pastDueAccess: "Mientras tanto seguís teniendo acceso.",
  paused: "Está en pausa: no se cobra.",
  ending: (date: string) => (date ? `La cancelaste y no se cobra más. Tenés acceso hasta el ${date}.` : "La cancelaste y no se cobra más."),
  cancel: "Cancelar la suscripción",
  cancelAsk: (date: string) => (date ? `¿Cancelar la suscripción? No se cobra más y tenés acceso hasta el ${date}.` : "¿Cancelar la suscripción? No se cobra más."),
  cancelYes: "Sí, cancelar",
  cancelNo: "No, seguir suscripto",
  cancelling: "Cancelando…",
  cancelled: "La suscripción quedó cancelada.",
  // What the provider's page said when it sent the person back
  returned: {
    approved: "El pago se confirmó: la suscripción está activa.",
    rejected: "El pago no pasó. Podés intentar de nuevo.",
    pending: "El pago quedó pendiente. Cuando se confirme, la suscripción aparece activa acá.",
  } as Record<ReturnedAs, string>,
  retry: "Reintentar",
  failures: {
    offline: "No hay conexión. Probá de nuevo cuando vuelva.",
    timeout: "Tardó demasiado en responder. Probá de nuevo.",
    "signed-out": "Tu sesión terminó. Ingresá de nuevo.",
    "other-person": "En este navegador ahora está abierta otra cuenta. No hicimos lo que pediste.",
    "email-unverified": "Para suscribirte hace falta que tu email esté confirmado: los comprobantes van a esa dirección.",
    "already-subscribed": "Ya tenés una suscripción.",
    "payment-confirming": "Tu pago se está confirmando. No hace falta pagar de nuevo.",
    "checkout-starting": "Ya se está abriendo un pago para tu cuenta. Probá de nuevo en unos segundos.",
    "rate-limit": "Muchos intentos seguidos. Probá de nuevo en unos minutos.",
    "provider-unavailable": "Rebill no respondió y no cambió nada. Probá de nuevo en un rato.",
    off: "",
    unavailable: "No se pudo ahora. Probá de nuevo en un rato.",
    generic: "No se pudo. Probá de nuevo.",
  } as Record<SubscriptionFailure, string>,
};

export type SubscriptionCopy = typeof es;

const en: SubscriptionCopy = {
  title: "Subscription",
  test: "Test mode: no money is charged.",
  offer: "With the subscription, a model reads what you write in the economy panel and understands requests the fixed vocabulary does not. Without it, the panel reads with its fixed vocabulary, as it does now.",
  how: "It is paid monthly, by card and in Argentine pesos, on Rebill's page, which shows the amount before you pay. You can cancel it here whenever you want.",
  start: "Subscribe",
  startAgain: "Subscribe again",
  starting: "Opening the payment page…",
  resume: "You started a payment and its confirmation did not reach us. If you did not finish it, you can go on where you left it.",
  resumeStart: "Go on with the payment",
  confirming: "We are confirming your payment with Rebill. It can take a few minutes.",
  confirmingStill: "The confirmation has not arrived yet. If you paid, you do not have to pay again.",
  check: "Look again",
  checking: "Looking…",
  ended: "Your subscription ended.",
  active: (date) => (date ? `Active. It renews on ${date}.` : "Active."),
  amount: (amount) => `${amount} a month`,
  pastDue: "The last charge did not go through and will be tried again.",
  pastDueAccess: "You keep your access in the meantime.",
  paused: "It is paused: nothing is charged.",
  ending: (date) => (date ? `You cancelled it and nothing more is charged. You have access until ${date}.` : "You cancelled it and nothing more is charged."),
  cancel: "Cancel the subscription",
  cancelAsk: (date) => (date ? `Cancel the subscription? Nothing more is charged, and you have access until ${date}.` : "Cancel the subscription? Nothing more is charged."),
  cancelYes: "Yes, cancel",
  cancelNo: "No, keep it",
  cancelling: "Cancelling…",
  cancelled: "The subscription was cancelled.",
  returned: {
    approved: "The payment was confirmed: the subscription is active.",
    rejected: "The payment did not go through. You can try again.",
    pending: "The payment is pending. When it is confirmed, the subscription shows as active here.",
  },
  retry: "Try again",
  failures: {
    offline: "There is no connection. Try again when it is back.",
    timeout: "It took too long to answer. Try again.",
    "signed-out": "Your session ended. Sign in again.",
    "other-person": "Another account is open in this browser now. We did not do what you asked.",
    "email-unverified": "Your email has to be confirmed before you subscribe: the receipts go to that address.",
    "already-subscribed": "You already have a subscription.",
    "payment-confirming": "Your payment is being confirmed. You do not have to pay again.",
    "checkout-starting": "A payment is already being opened for your account. Try again in a few seconds.",
    "rate-limit": "Many attempts in a row. Try again in a few minutes.",
    "provider-unavailable": "Rebill did not answer and nothing changed. Try again in a while.",
    off: "",
    unavailable: "It could not be done now. Try again in a while.",
    generic: "It could not be done. Try again.",
  },
};

export const SUBSCRIPTION_COPY: Record<Locale, SubscriptionCopy> = { es, en };

/** An amount in cents as the person reads it: "$ 16.500", without cents when there are none. */
export function money(amountCents: number, currency: string, locale: Locale): string {
  try {
    return new Intl.NumberFormat(locale === "es" ? "es-AR" : "en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: amountCents % 100 === 0 ? 0 : 2,
    }).format(amountCents / 100);
  } catch {
    // A currency code the browser does not know.
    return `${currency} ${(amountCents / 100).toFixed(2)}`;
  }
}
