-- One checkout that waits to be paid per person: a row that is `pending` and has no subscription of
-- the provider yet. Two requests of one person that come in the same moment both find none, and
-- without this each makes a payment link; a person who pays both is charged twice
-- (workers/economy/src/billing.ts, the route that starts a checkout).
--
-- As with the subscriptions that charge, the ones of a provider's test mode are counted apart.
-- A row leaves this index when it gets its subscription or is given up.

-- Any that are there twice already: the newest stays and the others are given up, which is what
-- starting another checkout does to the one before it. A link of theirs that is paid after all
-- still finds its row.
UPDATE `account_subscriptions` SET `status` = 'cancelled', `cancelled_at` = `updated_at`
WHERE `status` = 'pending' AND `provider_subscription_id` IS NULL
  AND EXISTS (
    SELECT 1 FROM `account_subscriptions` AS `newer`
    WHERE `newer`.`user_id` = `account_subscriptions`.`user_id` AND `newer`.`test` = `account_subscriptions`.`test`
      AND `newer`.`status` = 'pending' AND `newer`.`provider_subscription_id` IS NULL
      AND (`newer`.`created_at` > `account_subscriptions`.`created_at`
        OR (`newer`.`created_at` = `account_subscriptions`.`created_at` AND `newer`.`rowid` > `account_subscriptions`.`rowid`))
  );
--> statement-breakpoint
CREATE UNIQUE INDEX `account_subscriptions_open_uq` ON `account_subscriptions` (`user_id`,`test`) WHERE `status` = 'pending' AND `provider_subscription_id` IS NULL;
