CREATE TABLE IF NOT EXISTS "governments" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_instance_id" text REFERENCES "tenant_instances"("id"),
  "name" text NOT NULL,
  "legal_name" text,
  "country_code" text NOT NULL,
  "jurisdiction_type" text NOT NULL,
  "status" text NOT NULL DEFAULT 'active',
  "enrollment_status" text NOT NULL DEFAULT 'draft',
  "primary_institution_id" text,
  "geo_id" text,
  "claimed_by_user_id" text,
  "enrolled_at" text,
  "suspended_at" text,
  "suspension_reason" text,
  "created_at" text NOT NULL,
  "updated_at" text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "governments_tenant_instance_idx" ON "governments" ("tenant_instance_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "governments_country_status_idx" ON "governments" ("country_code", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "governments_enrollment_status_idx" ON "governments" ("enrollment_status");
--> statement-breakpoint
INSERT INTO "governments" ("id", "tenant_instance_id", "name", "country_code", "jurisdiction_type", "status", "enrollment_status", "created_at", "updated_at")
SELECT lower(hex(randomblob(16))), t."id", t."municipality_name", t."country_code", t."jurisdiction_type",
  CASE WHEN t."status" IN ('paused', 'archived') THEN t."status" ELSE 'active' END,
  CASE WHEN t."status" = 'active' THEN 'active' ELSE 'draft' END,
  datetime('now'), datetime('now')
FROM "tenant_instances" t
WHERE NOT EXISTS (SELECT 1 FROM "governments" g WHERE g."tenant_instance_id" = t."id");
--> statement-breakpoint
INSERT INTO "governments" ("id", "name", "country_code", "jurisdiction_type", "status", "enrollment_status", "enrolled_at", "created_at", "updated_at")
SELECT lower(hex(randomblob(16))), 'Local government', 'XX', 'self_host', 'active', 'active', datetime('now'), datetime('now'), datetime('now')
WHERE EXISTS (SELECT 1 FROM "companies")
  AND NOT EXISTS (SELECT 1 FROM "governments");
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "government_id" text REFERENCES "governments"("id");
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "parent_institution_id" text;
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "kind" text DEFAULT 'institution';
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "slug" text;
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "public_portal_enabled" integer DEFAULT 0;
--> statement-breakpoint
UPDATE "companies"
SET "government_id" = (SELECT "id" FROM "governments" LIMIT 1)
WHERE "government_id" IS NULL
  AND (SELECT count(*) FROM "governments") = 1;
--> statement-breakpoint
INSERT INTO "governments" ("id", "name", "country_code", "jurisdiction_type", "status", "enrollment_status", "enrolled_at", "primary_institution_id", "created_at", "updated_at")
SELECT "id", "name", 'XX', 'self_host', 'active', 'active', datetime('now'), "id", datetime('now'), datetime('now')
FROM "companies"
WHERE "government_id" IS NULL;
--> statement-breakpoint
UPDATE "companies" SET "government_id" = "id" WHERE "government_id" IS NULL;
--> statement-breakpoint
UPDATE "companies" SET "slug" = lower("issue_prefix") WHERE "slug" IS NULL OR "slug" = '';
--> statement-breakpoint
UPDATE "companies" SET "kind" = 'institution' WHERE "kind" IS NULL;
--> statement-breakpoint
DROP INDEX IF EXISTS "companies_issue_prefix_idx";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "companies_government_issue_prefix_idx" ON "companies" ("government_id", "issue_prefix");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "companies_government_slug_idx" ON "companies" ("government_id", "slug");
--> statement-breakpoint
ALTER TABLE "activity_log" ADD COLUMN "government_id" text REFERENCES "governments"("id");
--> statement-breakpoint
UPDATE "activity_log"
SET "government_id" = (SELECT c."government_id" FROM "companies" c WHERE c."id" = "activity_log"."company_id")
WHERE "government_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "cost_events" ADD COLUMN "government_id" text REFERENCES "governments"("id");
--> statement-breakpoint
UPDATE "cost_events"
SET "government_id" = (SELECT c."government_id" FROM "companies" c WHERE c."id" = "cost_events"."company_id")
WHERE "government_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "finance_events" ADD COLUMN "government_id" text REFERENCES "governments"("id");
--> statement-breakpoint
UPDATE "finance_events"
SET "government_id" = (SELECT c."government_id" FROM "companies" c WHERE c."id" = "finance_events"."company_id")
WHERE "government_id" IS NULL;
