-- Panels of the public economy dashboard that a person saved in their account.
-- They belong to a person and not to a company: see rules/company-scope-exceptions.mdc.
-- The limits of each text (title 120, note 500, state 64 kB) are enforced by the worker that
-- writes the table, workers/economy/src/panels.ts. A shared copy of a panel will be another
-- table that points here; nothing in this one says who else can read it, because nobody can.

CREATE TABLE `economy_panels` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE cascade,
  `title` text NOT NULL,
  `note` text DEFAULT '' NOT NULL,
  `state_json` text NOT NULL,
  `follow_latest` integer DEFAULT false NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL,
  `deleted_at` text
);
--> statement-breakpoint
CREATE INDEX `economy_panels_user_updated_idx` ON `economy_panels` (`user_id`,`updated_at`);
