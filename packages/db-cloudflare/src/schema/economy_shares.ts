import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { authUsers } from "./auth.js";
import { economyPanels } from "./economy_panels.js";

/** What a person chose to show of themselves beside the panels they publish. It never holds their email. */
export const economyProfiles = sqliteTable(
  "economy_profiles",
  {
    userId: text("user_id").primaryKey().references(() => authUsers.id, { onDelete: "cascade" }),
    displayName: text("display_name").notNull(),
    handle: text("handle"),
    /** These two are what the person says of themselves. Nobody checked them, and the page says so. */
    role: text("role").notNull().default(""),
    organization: text("organization").notNull().default(""),
    locale: text("locale").notNull().default("es"),
    createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
    updatedAt: text("updated_at").notNull().$defaultFn(() => new Date().toISOString()),
  },
  (table) => ({
    handleUq: uniqueIndex("economy_profiles_handle_uq").on(table.handle),
  }),
);

/**
 * A panel published with a link: a photo of the day it was published. `workers/economy/src/shares.ts`
 * is the only code that writes this table. The author is not copied here: the page reads the name of
 * the profile, so a person who changes it changes it everywhere.
 */
export const economyShares = sqliteTable(
  "economy_shares",
  {
    /** Public: 10 random characters of 62. It is all that somebody needs to open it. */
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => authUsers.id, { onDelete: "cascade" }),
    /** The panel it came from. It lets go when the panel is deleted for good, and the link stays. */
    panelId: text("panel_id").references(() => economyPanels.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    note: text("note").notNull().default(""),
    /** The `DashboardState` that was published, without the widgets that could not go. */
    stateJson: text("state_json").notNull(),
    /** The language it was published in, which is the one search engines and networks are told. */
    locale: text("locale").notNull().default("es"),
    /** The date of its data. */
    vintage: text("vintage").notNull(),
    /** The file with its numbers. Null once it was deleted, which is after it is retired or expires. */
    dataKey: text("data_key"),
    /** What the page drew for this publication, so the same one sent again is the same link. */
    requestId: text("request_id"),
    /** To find every link that uses a source, if that source asks to be taken out. */
    sourceIdsJson: text("source_ids_json").notNull(),
    hasUnofficial: integer("has_unofficial", { mode: "boolean" }).notNull().default(false),
    visibility: text("visibility").notNull().default("unlisted"),
    /** `visible`, or `hidden` until somebody looks at its reports. */
    moderation: text("moderation").notNull().default("visible"),
    /** When somebody looked at its reports and let it be. Only the later ones count. */
    reviewedAt: text("reviewed_at"),
    /** Mixed into the keys of its reporters, so the same person has another key in another link. */
    reportSalt: text("report_salt").notNull(),
    createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
    expiresAt: text("expires_at"),
    revokedAt: text("revoked_at"),
  },
  (table) => ({
    userCreatedIdx: index("economy_shares_user_created_idx").on(table.userId, table.createdAt),
    panelIdx: index("economy_shares_panel_idx").on(table.panelId),
    moderationIdx: index("economy_shares_moderation_idx").on(table.moderation),
  }),
);

/** One report per link of each person with a verified email, and of each connection for everybody else. The key is a short hash, never an address or a user id. */
export const economyShareReports = sqliteTable(
  "economy_share_reports",
  {
    shareId: text("share_id").notNull().references(() => economyShares.id, { onDelete: "cascade" }),
    reporterKey: text("reporter_key").notNull(),
    reason: text("reason").notNull(),
    /** Whether it counts toward hiding the link. One that does not is only for whoever reviews. */
    counts: integer("counts", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.shareId, table.reporterKey] }),
  }),
);
