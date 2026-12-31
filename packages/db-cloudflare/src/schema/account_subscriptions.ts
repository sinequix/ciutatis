import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { authUsers } from "./auth.js";

/**
 * What a person pays for on the public site: one row per attempt to subscribe. A row that is not
 * `pending` and whose `paid_until` has not passed gives access to the model routes of the economy
 * dashboard (`workers/economy/src/entitlement.ts`). No card number, document or address is here.
 *
 * The rows go with the person. The trigger `user_keep_while_charged` (migration 0018; a trigger has no
 * place in this file) refuses to delete a person who has a row that is `pending`, `active`, `past_due`
 * or `paused`: the subscription is cancelled at the provider first.
 */
export const accountSubscriptions = sqliteTable(
  "account_subscriptions",
  {
    /** Ours. It is also the reference the provider is given, so it says nothing of the person. */
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id").notNull().references(() => authUsers.id, { onDelete: "cascade" }),
    /** `rebill` or `mercadopago`. */
    provider: text("provider").notNull(),
    /** What the person was sent to pay with: the provider's payment link or pre-approval. */
    checkoutRef: text("checkout_ref"),
    /** The provider's id of the subscription, once there is one. */
    providerSubscriptionId: text("provider_subscription_id"),
    /** `pending`, `active`, `past_due`, `paused` or `cancelled`. */
    status: text("status").notNull().default("pending"),
    /** Until when it is paid, as an ISO timestamp in UTC: the provider's next charge date. */
    paidUntil: text("paid_until"),
    /** What was agreed, in cents of `currency`, once the provider says it. */
    amountCents: integer("amount_cents"),
    currency: text("currency").notNull().default("ARS"),
    /** Made with the provider's test mode. It gives access only on a worker that is in test mode. */
    test: integer("test", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
    updatedAt: text("updated_at").notNull().$defaultFn(() => new Date().toISOString()),
    cancelledAt: text("cancelled_at"),
  },
  (table) => ({
    userIdx: index("account_subscriptions_user_idx").on(table.userId, table.paidUntil),
    /** One subscription that charges, or that can charge again, per person. The ones of a test mode are counted apart. */
    liveUq: uniqueIndex("account_subscriptions_live_uq").on(table.userId, table.test).where(sql`${table.status} IN ('active', 'past_due', 'paused')`),
    /** One checkout that waits to be paid per person, so two requests in the same moment do not make two payment links. */
    openUq: uniqueIndex("account_subscriptions_open_uq").on(table.userId, table.test).where(sql`${table.status} = 'pending' AND ${table.providerSubscriptionId} IS NULL`),
    checkoutUq: uniqueIndex("account_subscriptions_checkout_uq").on(table.provider, table.checkoutRef),
    providerUq: uniqueIndex("account_subscriptions_provider_uq").on(table.provider, table.providerSubscriptionId),
    providerCheck: check("account_subscriptions_provider_check", sql`${table.provider} IN ('rebill', 'mercadopago')`),
    statusCheck: check("account_subscriptions_status_check", sql`${table.status} IN ('pending', 'active', 'past_due', 'paused', 'cancelled')`),
  }),
);

/**
 * One notice of a payment provider, so the same one is acted on once. It keeps what it was about
 * and what was done, never the body: that carries the payer and the card.
 * `workers/economy/src/billing-webhooks.ts` is the only code that writes this table.
 */
export const billingEvents = sqliteTable(
  "billing_events",
  {
    provider: text("provider").notNull(),
    /** The provider's id of the notice. Every retry of one notice carries the same one. */
    eventId: text("event_id").notNull(),
    /** The provider's name of the event, as it came. */
    event: text("event").notNull(),
    /** The provider's id of the payment or subscription it was about. */
    objectId: text("object_id"),
    /** Our row, when the notice was about one. */
    subscriptionId: text("subscription_id").references(() => accountSubscriptions.id, { onDelete: "cascade" }),
    /** What was done with it, in a word. */
    outcome: text("outcome").notNull(),
    processedAt: text("processed_at").notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.provider, table.eventId] }),
    processedIdx: index("billing_events_processed_idx").on(table.processedAt),
  }),
);
