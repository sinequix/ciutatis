import { integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { agents } from "./agents.js";
import { companies } from "./companies.js";
import { issues } from "./issues.js";

export const routines = pgTable("routines", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id),
  title: text("title").notNull(),
  description: text("description"),
  status: text("status").notNull().default("active"),
  assigneeAgentId: uuid("assignee_agent_id").references(() => agents.id),
  parentIssueId: uuid("parent_issue_id").references(() => issues.id),
  originKind: text("origin_kind"),
  originId: text("origin_id"),
  env: jsonb("env").$type<Record<string, string> | null>(),
  responsibleUserId: text("responsible_user_id"),
  latestRevisionId: uuid("latest_revision_id"),
  latestRevisionNumber: integer("latest_revision_number"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
