import { date, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { agents } from "./agents.js";
import { companies } from "./companies.js";
import { governments } from "./governments.js";

export const usageDaily = pgTable("usage_daily", {
  id: uuid("id").primaryKey().defaultRandom(),
  governmentId: uuid("government_id").notNull().references(() => governments.id),
  institutionId: uuid("institution_id").notNull().references(() => companies.id),
  day: date("day").notNull(),
  channelId: uuid("channel_id").references(() => agents.id),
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
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
