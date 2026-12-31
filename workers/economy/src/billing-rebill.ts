/**
 * Rebill, the payment processor of the subscription: the seven calls this worker makes to it and how a notice of
 * its own is told from one that somebody made up. Its shapes are Rebill's (docs.rebill.com, read on 2026-12-30);
 * what the rest of the worker sees is the few fields it needs, already checked.
 *
 * There is one API for Rebill's two environments. What says which one is the organization of the key, and the ids
 * of a test organization start with `test_`. `BILLING_MODE` says which one this worker is meant to talk to, and
 * every id that comes back is held to it: a worker in test mode that got the real organization's key does nothing.
 */

export const REBILL_API = "https://api.rebill.com/v3";
/** A notice has to be answered in nine seconds, and acting on one takes up to three calls. */
const TIMEOUT_MS = 2500;
const TEST_PREFIX = "test_";
/** The most Rebill gives of a search at once, and how many times this worker asks for more. */
const SEARCH_PAGE = 100;
const SEARCH_PAGES = 10;

export interface BillingEnv {
  /** "test" or "live": which of Rebill's two environments this worker charges in. Anything else: it charges nowhere. */
  BILLING_MODE?: string;
  /** Rebill's private key (`sk_...`). A secret: `wrangler secret put`, never in a file of the repository. */
  REBILL_API_KEY?: string;
  /** The plan a person subscribes to. In test mode it is a plan of the test organization. */
  REBILL_PLAN_ID?: string;
  /** What Rebill signs its notices with (`whsec_...`). A secret, shown once when the webhook is made. */
  REBILL_WEBHOOK_SECRET?: string;
  /** Where a person comes back to after paying, when it is not the origin they asked from. Rebill refuses localhost. */
  BILLING_RETURN_ORIGIN?: string;
}

export interface Billing {
  test: boolean;
  apiKey: string;
  planId: string;
  webhookSecret: string;
}

/**
 * How this worker charges, or null when it does not. All four values or nothing: without the secret of the notices
 * nobody could say that somebody paid, so nobody is sent to pay either.
 */
export function billingFor(env: BillingEnv): Billing | null {
  const mode = env.BILLING_MODE;
  if (mode !== "test" && mode !== "live") return null;
  const [apiKey, planId, webhookSecret] = [env.REBILL_API_KEY?.trim(), env.REBILL_PLAN_ID?.trim(), env.REBILL_WEBHOOK_SECRET?.trim()];
  if (!apiKey || !planId || !webhookSecret) return null;
  const test = mode === "test";
  if (planId.startsWith(TEST_PREFIX) !== test) return null;
  return { test, apiKey, planId, webhookSecret };
}

/** Rebill did not answer, or answered something this worker cannot act on. Never carries what Rebill said. */
export class RebillError extends Error {
  constructor(
    readonly what: string,
    readonly status: number | null,
  ) {
    super(`rebill: ${what}${status === null ? "" : ` (${status})`}`);
  }
}

export interface RebillLink {
  id: string;
  url: string;
  /** `draft`, `active` or `expired`. */
  status: string;
}

export interface RebillSubscription {
  id: string;
  /** `active`, `paused`, `retrying`, `cancelled`, `finished` or `processing`. */
  status: string;
  /** When Rebill charges next, as an ISO timestamp, or null when it said none that can be read. */
  nextChargeDate: string | null;
  /**
   * When Rebill last charged it, or null. Its documentation does not list this; its test mode gives it, and moves
   * it a moment after the payment of a renewal exists (2026-12-30).
   */
  lastChargeDate: string | null;
  planId: string | null;
  amountCents: number | null;
  currency: string | null;
  /**
   * Our row: the reference its payment link was given. Rebill's documentation does not say that a subscription
   * carries it; its test mode did on 2026-12-30, in `metadata.reference`, beside a `metadata.paymentLinkId`.
   */
  reference: string | null;
}

export interface RebillPayment {
  id: string;
  /** `pending`, `approved`, `rejected`, `refunded`, `partially_refunded`, `cancelled` or `chargeback`. */
  status: string;
  subscriptionId: string | null;
  /** When Rebill made it, or null when it said no date that can be read. */
  createdAt: string | null;
}

const text = (value: unknown): string | null => (typeof value === "string" && value.length > 0 && value.length <= 200 ? value : null);

/** A date of Rebill's as this worker writes every date, or null: the gate reads no other format. */
function isoDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** Rebill's amounts are in pesos with decimals. Ours are whole cents. */
function cents(value: unknown): number | null {
  const amount = typeof value === "string" ? Number(value) : value;
  return typeof amount === "number" && Number.isFinite(amount) && amount >= 0 && amount < 1e10 ? Math.round(amount * 100) : null;
}

export interface LinkRequest {
  /** Our row. It is the only thing of ours that Rebill is told, and it says nothing of the person. */
  reference: string;
  /** The address of the account, to fill Rebill's form with. The person can change it there. */
  email: string | null;
  /** Where the person comes back to, without the query. */
  returnUrl: string;
  expiresAt: string;
}

export function rebill(billing: Billing) {
  /** An id of the environment this worker is in, or an error: a test worker acts on nothing of the real organization. */
  const own = (value: unknown, what: string): string => {
    const id = text(value);
    if (!id || id.startsWith(TEST_PREFIX) !== billing.test) throw new RebillError(`${what} is not of this environment`, null);
    return id;
  };

  async function ask(method: string, path: string, body?: unknown): Promise<Record<string, unknown> | null> {
    let response: Response;
    try {
      response = await fetch(`${REBILL_API}${path}`, {
        method,
        headers: { "x-api-key": billing.apiKey, accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new RebillError(`${method} ${path.split("/")[1]} did not answer`, null);
    }
    // Rebill does not know it. That is an answer, and whoever asked decides what it means.
    if (response.status === 404 && method === "GET") return null;
    if (!response.ok) throw new RebillError(`${method} ${path.split("/")[1]} was refused`, response.status);
    const answer: unknown = await response.json().catch(() => null);
    if (!answer || typeof answer !== "object" || Array.isArray(answer)) throw new RebillError(`${method} ${path.split("/")[1]} answered nothing readable`, response.status);
    return answer as Record<string, unknown>;
  }

  const link = (answer: Record<string, unknown>): RebillLink => {
    const url = text(answer.url);
    if (!url || !url.startsWith("https://")) throw new RebillError("the payment link has no address", null);
    return { id: own(answer.id, "the payment link"), url, status: text(answer.status) ?? "" };
  };

  const subscription = (answer: Record<string, unknown>): RebillSubscription => {
    const plan = answer.plan && typeof answer.plan === "object" ? (answer.plan as { id?: unknown }) : {};
    const metadata = answer.metadata && typeof answer.metadata === "object" ? (answer.metadata as { reference?: unknown }) : {};
    return {
      reference: text(metadata.reference),
      id: own(answer.id, "the subscription"),
      status: text(answer.status) ?? "",
      nextChargeDate: isoDate(answer.nextChargeDate),
      lastChargeDate: isoDate(answer.lastChargeDate),
      planId: text(plan.id),
      amountCents: cents(answer.amount),
      currency: text(answer.currency),
    };
  };

  return {
    /** Whether an id is of the environment this worker is in. A notice about anything else is not for it. */
    owns: (id: string): boolean => id.startsWith(TEST_PREFIX) === billing.test,

    /** A link that one person pays once, with a card, for the plan. */
    async createLink(request: LinkRequest): Promise<RebillLink> {
      const answer = await ask("POST", "/payment-links", {
        title: [
          { text: "Ciutatis Plus", language: "es" },
          { text: "Ciutatis Plus", language: "en" },
        ],
        plan: { id: billing.planId },
        // Only a card renews by itself at Rebill: a transfer would have to be paid again by hand every month.
        paymentMethods: [{ methods: ["card"], currency: "ARS" }],
        isSingleUse: true,
        expirationDate: request.expiresAt,
        metadata: { reference: request.reference },
        ...(request.email ? { prefilledFields: { customer: { email: request.email } } } : {}),
        redirectUrls: {
          approved: `${request.returnUrl}?subscription=approved`,
          rejected: `${request.returnUrl}?subscription=rejected`,
          pending: `${request.returnUrl}?subscription=pending`,
        },
      });
      return link(answer!);
    },

    async getLink(id: string): Promise<RebillLink | null> {
      const answer = await ask("GET", `/payment-links/${encodeURIComponent(own(id, "the payment link"))}`);
      return answer ? link(answer) : null;
    },

    async getSubscription(id: string): Promise<RebillSubscription | null> {
      const answer = await ask("GET", `/subscriptions/${encodeURIComponent(own(id, "the subscription"))}`);
      return answer ? subscription(answer) : null;
    },

    async getPayment(id: string): Promise<RebillPayment | null> {
      const answer = await ask("GET", `/payments/${encodeURIComponent(own(id, "the payment"))}`);
      if (!answer) return null;
      const subscriptionId = text(answer.subscriptionId);
      return {
        id: own(answer.id, "the payment"),
        status: text(answer.status) ?? "",
        subscriptionId: subscriptionId ? own(subscriptionId, "the subscription") : null,
        createdAt: isoDate(answer.createdAt),
      };
    },

    /**
     * The id of the subscription of the plan that carries this reference, made between two moments, or null. It is
     * how a payment is found when no notice of it came: a paid link does not say what it made, and the search takes
     * no reference, so the subscriptions of those days are read until one carries it.
     *
     * The body is what Rebill's test mode took on 2026-12-30, and not what its documentation says: filters and
     * paging each in an object of their own, both dates included, a hundred to a page at most. Anything it refuses
     * is an error here and never an answer of "none".
     */
    async findSubscription(reference: string, from: string, to: string): Promise<string | null> {
      for (let page = 0; page < SEARCH_PAGES; page += 1) {
        const answer = await ask("POST", "/subscriptions/search", {
          filters: { planId: billing.planId, createdAt: { startDate: from, endDate: to } },
          pagination: { limit: SEARCH_PAGE, offset: page * SEARCH_PAGE, sort: "created_at", order: "ASC" },
        });
        const records = answer && Array.isArray(answer.records) ? (answer.records as unknown[]) : null;
        if (!records) throw new RebillError("POST subscriptions answered no list", null);
        for (const record of records) {
          const found = record && typeof record === "object" ? (record as { id?: unknown; metadata?: unknown }) : {};
          const metadata = found.metadata && typeof found.metadata === "object" ? (found.metadata as { reference?: unknown }) : {};
          if (text(metadata.reference) === reference) return own(found.id, "the subscription");
        }
        // Rebill says whether there is more; when it does not say, a page that is not full is the last.
        const paging = answer?.pagination && typeof answer.pagination === "object" ? (answer.pagination as { hasNextPage?: unknown }) : {};
        if (paging.hasNextPage === false || (paging.hasNextPage !== true && records.length < SEARCH_PAGE)) return null;
      }
      throw new RebillError("POST subscriptions has more pages than this worker reads", null);
    },

    /**
     * Closes a link nobody paid, so that nobody pays it afterwards: its page then says the link was not found.
     *
     * Archived, and not set to `expired`: a link that was paid reads `expired` too, and an archived one is not
     * found at all, so a link this worker closed is never taken for one that was paid. Only `archive` is sent:
     * what is sent replaces what the link has, and its metadata carries the reference of the row. Rebill answers
     * with the link as it was, so whether it is closed is what the next read says (test mode, 2026-12-31).
     */
    async closeLink(id: string): Promise<void> {
      const path = `/payment-links/${encodeURIComponent(own(id, "the payment link"))}`;
      await ask("PATCH", path, { archive: true });
      if (await ask("GET", path)) throw new RebillError("PATCH payment-links did not close the link", null);
    },

    /** Stops the charges. Rebill cannot start a cancelled subscription again. */
    async cancelSubscription(id: string): Promise<void> {
      await ask("PATCH", `/subscriptions/${encodeURIComponent(own(id, "the subscription"))}`, { status: "cancelled" });
    },
  };
}

export type Rebill = ReturnType<typeof rebill>;

/**
 * Whether `header` is the signature Rebill makes of these bytes: the HMAC-SHA256 of the body as it came, with the
 * whole secret as the key, in hexadecimal and nothing else. There is no timestamp in it, so the same notice can be
 * sent again by whoever saw it: that is what the record of notices and reading everything back from Rebill are for.
 */
export async function signedByRebill(secret: string, body: Uint8Array, header: string | null | undefined): Promise<boolean> {
  if (!header || !/^[0-9a-f]{64}$/i.test(header)) return false;
  const given = new Uint8Array(32);
  for (let at = 0; at < 32; at += 1) given[at] = Number.parseInt(header.slice(at * 2, at * 2 + 2), 16);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  // `verify` compares in constant time.
  return crypto.subtle.verify("HMAC", key, given, body);
}
