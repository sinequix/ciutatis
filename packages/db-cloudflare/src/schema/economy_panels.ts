import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { authUsers } from "./auth.js";

/**
 * A panel of the economy dashboard saved in a person's account. Only its owner reads or
 * writes it. `workers/economy/src/panels.ts` is the only code that writes this table.
 */
export const economyPanels = sqliteTable(
  "economy_panels",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id").notNull().references(() => authUsers.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    note: text("note").notNull().default(""),
    /** The `DashboardState` of `@ciutatis/economy`, after its own validation. */
    stateJson: text("state_json").notNull(),
    /** The range ended at the last published date, so opening the panel moves its end to the last date of that day. */
    followLatest: integer("follow_latest", { mode: "boolean" }).notNull().default(false),
    createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
    /** Also the version of the panel: a write says which one it edited, and an older one is refused. */
    updatedAt: text("updated_at").notNull().$defaultFn(() => new Date().toISOString()),
    /** Set when the owner deletes the panel. From then on it is neither listed nor opened. */
    deletedAt: text("deleted_at"),
  },
  (table) => ({
    userUpdatedIdx: index("economy_panels_user_updated_idx").on(table.userId, table.updatedAt),
  }),
);
