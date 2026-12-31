import type { Locale } from "../../lib/routes";
import { askAccount } from "./saved-api";

/**
 * The subscription of the account, in the economy worker (`workers/economy/src/billing.ts`). Nothing here throws:
 * every answer is what the worker said or a reason the page has words for (`subscription-copy.ts`).
 */

export const SUBSCRIPTION_FAILURES = [
  "offline",
  "timeout",
  "signed-out",
  "other-person",
  "email-unverified",
  "already-subscribed",
  "payment-confirming",
  /** Another request of the same person is opening a checkout in this moment. */
  "checkout-starting",
  "rate-limit",
  "provider-unavailable",
  /** These routes are not on this site, or it does not charge: there is nothing to show and nothing to say. */
  "off",
  "unavailable",
  "generic",
] as const;
export type SubscriptionFailure = (typeof SUBSCRIPTION_FAILURES)[number];

export const SUBSCRIPTION_STATUSES = ["active", "past_due", "paused", "cancelled"] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export interface Subscription {
  status: SubscriptionStatus;
  /** Until when it is paid, as an ISO time. */
  paidUntil: string | null;
  /** What each charge is, in cents, once the provider said it. */
  amountCents: number | null;
  currency: string;
  cancelledAt: string | null;
  /** Made with the provider's test mode: no money moved. */
  test: boolean;
}

export interface SubscriptionView {
  subscription: Subscription | null;
  /** The person can use what the subscription pays for. */
  access: boolean;
  /** A checkout was started and nothing says yet that it was paid. */
  pending: boolean;
  /** This site can start a checkout. */
  canStart: boolean;
  /**
   * The worker is asking the provider about this person right now, after it answered. What the provider says is
   * in a later answer, so the page reads again.
   */
  refreshing: boolean;
}

export type SubscriptionAnswer<T> = { ok: true; data: T } | { ok: false; failure: SubscriptionFailure };

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** What a refusal means. `body` is the worker's JSON, or null when something in front of it answered. */
export function subscriptionFailureFrom(status: number, body: unknown): SubscriptionFailure {
  if (status === 401) return "signed-out";
  const { reason } = record(body);
  const named = SUBSCRIPTION_FAILURES.find((item) => item === reason);
  if (named && named !== "off") return named;
  // A 404 is a worker without these routes, or one that was not told how to charge.
  if (status === 404) return "off";
  return status === 429 || status >= 500 ? "unavailable" : "generic";
}

export function subscriptionViewFrom(body: unknown): SubscriptionView | null {
  const view = record(body);
  if (typeof view.access !== "boolean" || !Array.isArray(view.available)) return null;
  const shown = record(view.subscription);
  const status = SUBSCRIPTION_STATUSES.find((item) => item === shown.status);
  return {
    subscription: status
      ? {
          status,
          paidUntil: text(shown.paidUntil) || null,
          amountCents: typeof shown.amountCents === "number" && Number.isFinite(shown.amountCents) ? shown.amountCents : null,
          currency: text(shown.currency) || "ARS",
          cancelledAt: text(shown.cancelledAt) || null,
          test: shown.test === true,
        }
      : null,
    access: view.access,
    pending: view.pending === true,
    canStart: view.available.includes("rebill"),
    refreshing: view.refreshing === true,
  };
}

/** The address of the provider's page where the person pays. Only an `https:` one: the page goes there. */
export function checkoutFrom(body: unknown): string | null {
  const url = text(record(body).checkoutUrl);
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

async function call<T>(person: string, method: "GET" | "POST", path: string, body: unknown, read: (body: unknown) => T | null): Promise<SubscriptionAnswer<T>> {
  const answer = await askAccount(person, method, `/subscription${path}`, body);
  if (!answer.reached) return { ok: false, failure: answer.failure };
  if (!answer.ok) return { ok: false, failure: subscriptionFailureFrom(answer.status, answer.body) };
  const data = read(answer.body);
  return data == null ? { ok: false, failure: "unavailable" } : { ok: true, data };
}

export const readSubscription = (person: string) => call(person, "GET", "", undefined, subscriptionViewFrom);

/** Starts a checkout, or goes back to the one that is open. */
export const startSubscription = (person: string, locale: Locale) => call(person, "POST", "", { locale }, checkoutFrom);

/** Stops the charges. What was paid stays. */
export const cancelSubscription = (person: string) => call(person, "POST", "/cancel", {}, subscriptionViewFrom);

/** What the provider's page said when it sent the person back. It is not proof of a payment: the worker's answer is. */
export const RETURN_PARAM = "subscription";
export type ReturnedAs = "approved" | "rejected" | "pending";

export function returnedAs(search: string): ReturnedAs | null {
  const value = new URLSearchParams(search).get(RETURN_PARAM);
  return value === "approved" || value === "rejected" || value === "pending" ? value : null;
}

/** The same address without what the provider's page added. */
export function withoutReturn(location: Pick<Location, "pathname" | "search" | "hash">): string {
  const params = new URLSearchParams(location.search);
  params.delete(RETURN_PARAM);
  const search = params.toString();
  return `${location.pathname}${search ? `?${search}` : ""}${location.hash}`;
}

/**
 * What the block has to show. `none`: nothing, this site has no subscriptions to offer or to show.
 * `confirming`: the person paid, or came back from paying, and the worker does not know yet.
 */
export type SubscriptionStage = "none" | "offer" | "resume" | "confirming" | "active" | "pastDue" | "paused" | "ending" | "ended";

export function stageOf(view: SubscriptionView, confirming: boolean): SubscriptionStage {
  const shown = view.subscription;
  if (shown?.status === "active") return "active";
  if (shown?.status === "past_due") return "pastDue";
  if (shown?.status === "paused") return "paused";
  if (shown?.status === "cancelled" && view.access) return "ending";
  // From here on there is nothing that charges.
  if (!view.canStart && !view.pending) return shown ? "ended" : "none";
  if (confirming) return "confirming";
  if (!view.canStart) return shown ? "ended" : "none";
  if (view.pending) return "resume";
  return shown ? "ended" : "offer";
}
