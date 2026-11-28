import { boolean, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { governments } from "./governments.js";

export const governmentEntitlements = pgTable(
  "government_entitlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    governmentId: uuid("government_id").notNull().references(() => governments.id),
    key: text("key").notNull(),
    valueBool: boolean("value_bool"),
    valueInt: integer("value_int"),
    valueText: text("value_text"),
    valueJson: jsonb("value_json").$type<unknown>(),
    updatedByUserId: text("updated_by_user_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    governmentKeyUniqueIdx: uniqueIndex("government_entitlements_key_idx").on(table.governmentId, table.key),
  }),
);
