import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { agents } from "./agents.js";
import { companies } from "./companies.js";
import { governments } from "./governments.js";

export const usageDaily = sqliteTable("usage_daily", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  governmentId: text("government_id").notNull().references(() => governments.id),
  institutionId: text("institution_id").notNull().references(() => companies.id),
  day: text("day").notNull(),
  channelId: text("channel_id").references(() => agents.id),
  provider: text("provider").notNull(),
  biller: text("biller").notNull(),
  billingType: text("billing_type").notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens").notNull().default(0),
  cachedInputTokens: integer("cached_input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  costCents: integer("cost_cents").notNull().default(0),
  runCount: integer("run_count").notNull().default(0),
  financeDebitCents: integer("finance_debit_cents").notNull().default(0),
  financeCreditCents: integer("finance_credit_cents").notNull().default(0),
  createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
  updatedAt: text("updated_at").notNull().$defaultFn(() => new Date().toISOString()),
});
