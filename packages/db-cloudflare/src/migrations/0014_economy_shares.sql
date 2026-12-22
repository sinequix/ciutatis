-- Panels of the public economy dashboard that a person published with a link, what that person
-- chose to show of themselves, and the reports of whoever read them.
-- They belong to a person and not to a company: see rules/company-scope-exceptions.mdc.
-- The rules of each text, the limits and the public answer are in workers/economy/src/shares.ts.
-- The numbers of a link are a file of the private bucket `ciutatis-economy-shares`, at `data_key`.

CREATE TABLE `economy_profiles` (
  `user_id` text PRIMARY KEY NOT NULL REFERENCES `user`(`id`) ON DELETE cascade,
  `display_name` text NOT NULL,
  `handle` text,
  `role` text DEFAULT '' NOT NULL,
  `organization` text DEFAULT '' NOT NULL,
  `locale` text DEFAULT 'es' NOT NULL,
  `created_at` text NOT NULL,
  `updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `economy_profiles_handle_uq` ON `economy_profiles` (`handle`);
--> statement-breakpoint
-- `panel_id` lets go when the panel is deleted for good: what was published does not depend on it any more.
CREATE TABLE `economy_shares` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE cascade,
  `panel_id` text REFERENCES `economy_panels`(`id`) ON DELETE set null,
  `title` text NOT NULL,
  `note` text DEFAULT '' NOT NULL,
  `state_json` text NOT NULL,
  `locale` text DEFAULT 'es' NOT NULL,
  `vintage` text NOT NULL,
  `data_key` text,
  `request_id` text,
  `source_ids_json` text NOT NULL,
  `has_unofficial` integer DEFAULT false NOT NULL,
  `visibility` text DEFAULT 'unlisted' NOT NULL,
  `moderation` text DEFAULT 'visible' NOT NULL,
  `reviewed_at` text,
  `report_salt` text NOT NULL,
  `created_at` text NOT NULL,
  `expires_at` text,
  `revoked_at` text
);
--> statement-breakpoint
CREATE INDEX `economy_shares_user_created_idx` ON `economy_shares` (`user_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `economy_shares_panel_idx` ON `economy_shares` (`panel_id`);
--> statement-breakpoint
CREATE INDEX `economy_shares_moderation_idx` ON `economy_shares` (`moderation`);
--> statement-breakpoint
CREATE TABLE `economy_share_reports` (
  `share_id` text NOT NULL REFERENCES `economy_shares`(`id`) ON DELETE cascade,
  `reporter_key` text NOT NULL,
  `reason` text NOT NULL,
  `counts` integer DEFAULT 1 NOT NULL,
  `created_at` text NOT NULL,
  PRIMARY KEY(`share_id`, `reporter_key`)
);
