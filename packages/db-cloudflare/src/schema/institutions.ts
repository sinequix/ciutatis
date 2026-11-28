import { sqliteTable, text, integer, uniqueIndex, index } from "drizzle-orm/sqlite-core";
import { governments } from "./governments.js";

export const institutions = sqliteTable(
  "companies",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    governmentId: text("government_id").notNull().references(() => governments.id),
    parentInstitutionId: text("parent_institution_id"),
    kind: text("kind").notNull().default("institution"),
    slug: text("slug").notNull(),
    publicPortalEnabled: integer("public_portal_enabled", { mode: "boolean" }).notNull().default(false),
    name: text("name").notNull(),
    description: text("description"),
    status: text("status").notNull().default("active"),
    pauseReason: text("pause_reason"),
    pausedAt: text("paused_at"),
    issuePrefix: text("issue_prefix").notNull().default("PAP"),
    issueCounter: integer("issue_counter").notNull().default(0),
    budgetMonthlyCents: integer("budget_monthly_cents").notNull().default(0),
    spentMonthlyCents: integer("spent_monthly_cents").notNull().default(0),
    requireBoardApprovalForNewAgents: integer("require_board_approval_for_new_agents", { mode: "boolean" })
      .notNull()
      .default(true),
    brandColor: text("brand_color"),
    createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
    updatedAt: text("updated_at").notNull().$defaultFn(() => new Date().toISOString()),
  },
  (table) => ({
    issuePrefixUniqueIdx: uniqueIndex("companies_government_issue_prefix_idx").on(table.governmentId, table.issuePrefix),
    governmentSlugUniqueIdx: uniqueIndex("companies_government_slug_idx").on(table.governmentId, table.slug),
    governmentIdx: index("companies_government_idx").on(table.governmentId),
  }),
);

// Backward-compat alias
export const companies = institutions;
