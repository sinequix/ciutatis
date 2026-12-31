-- The notices of a payment provider that were acted on, so the same one is acted on once:
-- workers/economy/src/billing-webhooks.ts answers a repeated notice without doing anything.
--
-- A row says which notice it was, what it was about and what was done. It never holds the body,
-- which carries the payer and the card. A notice about nobody we know is kept too, with no
-- `subscription_id`, so its retries are answered at once. Rows older than 90 days are deleted by
-- the same code that writes them.

CREATE TABLE `billing_events` (
  `provider` text NOT NULL,
  `event_id` text NOT NULL,
  `event` text NOT NULL,
  `object_id` text,
  `subscription_id` text REFERENCES `account_subscriptions`(`id`) ON DELETE cascade,
  `outcome` text NOT NULL,
  `processed_at` text NOT NULL,
  PRIMARY KEY (`provider`, `event_id`)
);
--> statement-breakpoint
CREATE INDEX `billing_events_processed_idx` ON `billing_events` (`processed_at`);
