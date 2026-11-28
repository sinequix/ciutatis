import { type AnyPgColumn, pgTable, uuid, text, integer, timestamp, boolean, uniqueIndex, index } from "drizzle-orm/pg-core";
import { governments } from "./governments.js";

export const institutions = pgTable(
  "companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    governmentId: uuid("government_id").notNull().references(() => governments.id),
    parentInstitutionId: uuid("parent_institution_id").references((): AnyPgColumn => institutions.id),
    kind: text("kind").notNull().default("institution"),
    slug: text("slug").notNull(),
    publicPortalEnabled: boolean("public_portal_enabled").notNull().default(false),
    name: text("name").notNull(),
    description: text("description"),
    status: text("status").notNull().default("active"),
    pauseReason: text("pause_reason"),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    issuePrefix: text("issue_prefix").notNull().default("PAP"),
    issueCounter: integer("issue_counter").notNull().default(0),
    budgetMonthlyCents: integer("budget_monthly_cents").notNull().default(0),
    spentMonthlyCents: integer("spent_monthly_cents").notNull().default(0),
    attachmentMaxBytes: integer("attachment_max_bytes").notNull().default(10 * 1024 * 1024),
    defaultResponsibleUserId: text("default_responsible_user_id"),
    requireBoardApprovalForNewAgents: boolean("require_board_approval_for_new_agents")
      .notNull()
      .default(true),
    feedbackDataSharingEnabled: boolean("feedback_data_sharing_enabled").notNull().default(false),
    feedbackDataSharingConsentAt: timestamp("feedback_data_sharing_consent_at", { withTimezone: true }),
    feedbackDataSharingConsentByUserId: text("feedback_data_sharing_consent_by_user_id"),
    feedbackDataSharingTermsVersion: text("feedback_data_sharing_terms_version"),
    brandColor: text("brand_color"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    governmentIssuePrefixUniqueIdx: uniqueIndex("companies_government_issue_prefix_idx").on(
      table.governmentId,
      table.issuePrefix,
    ),
    governmentSlugUniqueIdx: uniqueIndex("companies_government_slug_idx").on(table.governmentId, table.slug),
    governmentIdx: index("companies_government_idx").on(table.governmentId),
    defaultResponsibleUserIdx: index("companies_default_responsible_user_idx").on(table.defaultResponsibleUserId),
  }),
);

// Backward-compat alias
export const companies = institutions;
