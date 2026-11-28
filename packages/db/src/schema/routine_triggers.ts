import { boolean, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { routines } from "./routines.js";

// Compat stub. The routines product stays out; worktree listing only needs the schedule rows.
export const routineTriggers = pgTable("routine_triggers", {
  id: uuid("id").primaryKey().defaultRandom(),
  routineId: uuid("routine_id").notNull().references(() => routines.id),
  kind: text("kind").notNull(),
  enabled: boolean("enabled").notNull().default(true),
});
