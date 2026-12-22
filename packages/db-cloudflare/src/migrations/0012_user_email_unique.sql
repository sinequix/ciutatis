-- One account per email. Without this, two sign-ups at the same time create two.
-- It fails, and changes nothing, if the table already has a repeated email: look for them
-- first with the query under "One account per email" in workers/api/README.md.

CREATE UNIQUE INDEX `user_email_idx` ON `user` (`email`);
