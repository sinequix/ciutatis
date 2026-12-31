-- What a person pays for on the public site: the subscription that opens the model routes of the
-- economy dashboard (workers/economy/src/entitlement.ts reads it).
-- It belongs to a person and not to a company: see rules/company-scope-exceptions.mdc.
--
-- One row per attempt to subscribe. A person has access while a row that is not `pending` has a
-- `paid_until` that has not passed; `active` has a day more, while the renewal is charged and its
-- notice arrives, and `past_due` has three. `paid_until` is the provider's
-- next charge date, read from the provider after a notice it signed, and a refund or a chargeback
-- sets it to the moment of the notice.
--
-- `test` is a row made with the provider's test mode. It gives access only on a worker that is in
-- test mode itself, so a test card never opens production.
--
-- No card number, document or address is stored here: those stay with the payment provider.
-- `amount_cents` is what was agreed, once the provider says it, to show it in the account.
-- Deleting the person deletes the row, so the code that deletes an account has to cancel the
-- subscription at the provider first.

CREATE TABLE `account_subscriptions` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE cascade,
  `provider` text NOT NULL CHECK (`provider` IN ('rebill', 'mercadopago')),
  `checkout_ref` text,
  `provider_subscription_id` text,
  `status` text DEFAULT 'pending' NOT NULL CHECK (`status` IN ('pending', 'active', 'past_due', 'paused', 'cancelled')),
  `paid_until` text,
  `amount_cents` integer,
  `currency` text DEFAULT 'ARS' NOT NULL,
  `test` integer DEFAULT false NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  `cancelled_at` text
);
--> statement-breakpoint
CREATE INDEX `account_subscriptions_user_idx` ON `account_subscriptions` (`user_id`,`paid_until`);
--> statement-breakpoint
-- One subscription that charges, or that can charge again, per person. A second one is refused here, whatever the code does.
-- The ones made with a provider's test mode are counted apart, so a test never stands in the way of a real one.
CREATE UNIQUE INDEX `account_subscriptions_live_uq` ON `account_subscriptions` (`user_id`,`test`) WHERE `status` IN ('active', 'past_due', 'paused');
--> statement-breakpoint
CREATE UNIQUE INDEX `account_subscriptions_checkout_uq` ON `account_subscriptions` (`provider`,`checkout_ref`);
--> statement-breakpoint
CREATE UNIQUE INDEX `account_subscriptions_provider_uq` ON `account_subscriptions` (`provider`,`provider_subscription_id`);
