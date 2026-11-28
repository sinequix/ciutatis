import { pgTable, uuid, text, timestamp, uniqueIndex, index } from "drizzle-orm/pg-core";
import { governments } from "./governments.js";

export const governmentMemberships = pgTable(
  "government_memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    governmentId: uuid("government_id").notNull().references(() => governments.id),
    principalType: text("principal_type").notNull().default("user"),
    principalId: text("principal_id").notNull(),
    status: text("status").notNull().default("pending"),
    membershipRole: text("membership_role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    governmentPrincipalUniqueIdx: uniqueIndex("government_memberships_principal_idx").on(
      table.governmentId,
      table.principalType,
      table.principalId,
    ),
    governmentStatusIdx: index("government_memberships_status_idx").on(table.governmentId, table.status),
  }),
);
