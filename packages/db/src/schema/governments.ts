import { index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { tenantInstances } from "./tenant_instances.js";

export const governments = pgTable(
  "governments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tenantInstanceId: uuid("tenant_instance_id").references(() => tenantInstances.id),
    name: text("name").notNull(),
    legalName: text("legal_name"),
    countryCode: text("country_code").notNull(),
    jurisdictionType: text("jurisdiction_type").notNull(),
    status: text("status").notNull().default("active"),
    enrollmentStatus: text("enrollment_status").notNull().default("draft"),
    // FK to companies.id is applied in SQL. A drizzle references() here cycles with institutions.governmentId.
    primaryInstitutionId: uuid("primary_institution_id"),
    geoId: text("geo_id"),
    claimedByUserId: text("claimed_by_user_id"),
    enrolledAt: timestamp("enrolled_at", { withTimezone: true }),
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    suspensionReason: text("suspension_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    tenantInstanceUniqueIdx: uniqueIndex("governments_tenant_instance_idx").on(table.tenantInstanceId),
    countryStatusIdx: index("governments_country_status_idx").on(table.countryCode, table.status),
    enrollmentStatusIdx: index("governments_enrollment_status_idx").on(table.enrollmentStatus),
  }),
);
