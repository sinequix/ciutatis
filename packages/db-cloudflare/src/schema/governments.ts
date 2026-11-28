import { index, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { tenantInstances } from "./tenant_instances.js";

export const governments = sqliteTable(
  "governments",
  {
    id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
    tenantInstanceId: text("tenant_instance_id").references(() => tenantInstances.id),
    name: text("name").notNull(),
    legalName: text("legal_name"),
    countryCode: text("country_code").notNull(),
    jurisdictionType: text("jurisdiction_type").notNull(),
    status: text("status").notNull().default("active"),
    enrollmentStatus: text("enrollment_status").notNull().default("draft"),
    primaryInstitutionId: text("primary_institution_id"),
    geoId: text("geo_id"),
    claimedByUserId: text("claimed_by_user_id"),
    enrolledAt: text("enrolled_at"),
    suspendedAt: text("suspended_at"),
    suspensionReason: text("suspension_reason"),
    createdAt: text("created_at").notNull().$defaultFn(() => new Date().toISOString()),
    updatedAt: text("updated_at").notNull().$defaultFn(() => new Date().toISOString()),
  },
  (table) => ({
    tenantInstanceUniqueIdx: uniqueIndex("governments_tenant_instance_idx").on(table.tenantInstanceId),
    countryStatusIdx: index("governments_country_status_idx").on(table.countryCode, table.status),
    enrollmentStatusIdx: index("governments_enrollment_status_idx").on(table.enrollmentStatus),
  }),
);
