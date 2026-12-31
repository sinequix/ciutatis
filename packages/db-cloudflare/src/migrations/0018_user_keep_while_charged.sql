-- A person is not deleted while a subscription charges them or a checkout of theirs can still be paid.
--
-- `account_subscriptions.user_id` deletes the rows with the person (0015). The provider knows nothing of
-- that: it goes on charging the card, or somebody pays the link, and nothing here can find the
-- subscription again. So whatever deletes a row of `user` (the code of an account deletion, which does
-- not exist yet, or a deletion by hand) is refused here until every row of the person is `cancelled`.
-- The way there is `POST /api/economy/me/subscription/cancel` (workers/economy/src/billing.ts): it stops
-- the charges at the provider, closes the link of a checkout that was not paid, and only then says
-- `cancelled`.
--
-- Rows made with the provider's test mode count as well: the worker that deletes may not be the one
-- that can cancel them, and a refusal can be sorted out by hand while a charge that goes on cannot.

CREATE TRIGGER `user_keep_while_charged` BEFORE DELETE ON `user`
FOR EACH ROW
WHEN EXISTS (
  SELECT 1 FROM `account_subscriptions`
  WHERE `user_id` = OLD.`id` AND `status` IN ('pending', 'active', 'past_due', 'paused')
)
BEGIN
  SELECT RAISE(ABORT, 'the person has a subscription that charges or a checkout that can be paid: cancel it at the provider first');
END;
