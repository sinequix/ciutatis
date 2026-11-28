import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { governments } from "./governments.js";

export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    governmentId: uuid("government_id").references(() => governments.id),
    actorType: text("actor_type").notNull(),
    actorId: text("actor_id").notNull(),
    actorRole: text("actor_role"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    details: jsonb("details").$type<Record<string, unknown> | null>(),
    requestId: text("request_id"),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    governmentCreatedIdx: index("audit_log_government_created_idx").on(table.governmentId, table.createdAt),
    actionCreatedIdx: index("audit_log_action_created_idx").on(table.action, table.createdAt),
    entityIdx: index("audit_log_entity_idx").on(table.entityType, table.entityId),
  }),
);
