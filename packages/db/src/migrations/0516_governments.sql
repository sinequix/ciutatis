-- paperclip:migration-compat requires_staging: Government tables already shipped in this fork before rolling-release checks. Applying them on a live older release needs a maintenance window.
ALTER TABLE "tenant_instances" ADD COLUMN IF NOT EXISTS "jurisdiction_type" text DEFAULT 'municipio' NOT NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "governments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "tenant_instance_id" uuid REFERENCES "tenant_instances"("id"),
  "name" text NOT NULL,
  "legal_name" text,
  "country_code" text NOT NULL,
  "jurisdiction_type" text NOT NULL,
  "status" text NOT NULL DEFAULT 'active',
  "enrollment_status" text NOT NULL DEFAULT 'draft',
  "primary_institution_id" uuid,
  "geo_id" text,
  "claimed_by_user_id" text,
  "enrolled_at" timestamptz,
  "suspended_at" timestamptz,
  "suspension_reason" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "governments_tenant_instance_idx" ON "governments" ("tenant_instance_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "governments_country_status_idx" ON "governments" ("country_code", "status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "governments_enrollment_status_idx" ON "governments" ("enrollment_status");
--> statement-breakpoint
INSERT INTO "governments" ("tenant_instance_id", "name", "country_code", "jurisdiction_type", "status", "enrollment_status")
SELECT t."id", t."municipality_name", t."country_code", t."jurisdiction_type",
  CASE WHEN t."status" IN ('paused', 'archived') THEN t."status" ELSE 'active' END,
  CASE WHEN t."status" = 'active' THEN 'active' ELSE 'draft' END
FROM "tenant_instances" t
WHERE NOT EXISTS (
  SELECT 1 FROM "governments" g WHERE g."tenant_instance_id" = t."id"
);
--> statement-breakpoint
INSERT INTO "governments" ("name", "country_code", "jurisdiction_type", "status", "enrollment_status", "enrolled_at")
SELECT 'Local government', 'XX', 'self_host', 'active', 'active', now()
WHERE EXISTS (SELECT 1 FROM "companies")
  AND NOT EXISTS (SELECT 1 FROM "governments");
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "government_id" uuid;
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "parent_institution_id" uuid;
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "kind" text DEFAULT 'institution';
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "slug" text;
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "public_portal_enabled" boolean DEFAULT false;
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "feedback_data_sharing_enabled" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "feedback_data_sharing_consent_at" timestamptz;
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "feedback_data_sharing_consent_by_user_id" text;
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN IF NOT EXISTS "feedback_data_sharing_terms_version" text;
--> statement-breakpoint
UPDATE "companies" c
SET "government_id" = (SELECT "id" FROM "governments" LIMIT 1)
WHERE c."government_id" IS NULL
  AND (SELECT count(*) FROM "governments") = 1;
--> statement-breakpoint
INSERT INTO "governments" ("name", "country_code", "jurisdiction_type", "status", "enrollment_status", "enrolled_at", "primary_institution_id")
SELECT c."name", 'XX', 'self_host', 'active', 'active', now(), c."id"
FROM "companies" c
WHERE c."government_id" IS NULL;
--> statement-breakpoint
UPDATE "companies" c
SET "government_id" = g."id"
FROM "governments" g
WHERE c."government_id" IS NULL
  AND g."primary_institution_id" = c."id";
--> statement-breakpoint
UPDATE "companies"
SET "slug" = lower("issue_prefix")
WHERE "slug" IS NULL OR btrim("slug") = '';
--> statement-breakpoint
UPDATE "companies" SET "kind" = 'institution' WHERE "kind" IS NULL;
--> statement-breakpoint
UPDATE "companies" SET "public_portal_enabled" = false WHERE "public_portal_enabled" IS NULL;
--> statement-breakpoint
ALTER TABLE "companies" ALTER COLUMN "government_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "companies" ALTER COLUMN "kind" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "companies" ALTER COLUMN "slug" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "companies" ALTER COLUMN "public_portal_enabled" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "companies" ADD CONSTRAINT "companies_government_id_fk" FOREIGN KEY ("government_id") REFERENCES "governments"("id");
--> statement-breakpoint
ALTER TABLE "companies" ADD CONSTRAINT "companies_parent_institution_id_fk" FOREIGN KEY ("parent_institution_id") REFERENCES "companies"("id");
--> statement-breakpoint
ALTER TABLE "governments" ADD CONSTRAINT "governments_primary_institution_id_fk" FOREIGN KEY ("primary_institution_id") REFERENCES "companies"("id");
--> statement-breakpoint
DROP INDEX IF EXISTS "companies_issue_prefix_idx";
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "companies_government_issue_prefix_idx" ON "companies" ("government_id", "issue_prefix");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "companies_government_slug_idx" ON "companies" ("government_id", "slug");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "companies_government_idx" ON "companies" ("government_id");
--> statement-breakpoint
UPDATE "governments" g
SET "primary_institution_id" = sub."id"
FROM (
  SELECT DISTINCT ON ("government_id") "id", "government_id"
  FROM "companies"
  ORDER BY "government_id", "created_at"
) sub
WHERE g."id" = sub."government_id"
  AND g."primary_institution_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "activity_log" ADD COLUMN IF NOT EXISTS "government_id" uuid;
--> statement-breakpoint
ALTER TABLE "activity_log" ADD COLUMN IF NOT EXISTS "actor_role" text;
--> statement-breakpoint
ALTER TABLE "activity_log" ADD COLUMN IF NOT EXISTS "request_id" text;
--> statement-breakpoint
ALTER TABLE "activity_log" ADD COLUMN IF NOT EXISTS "ip" text;
--> statement-breakpoint
UPDATE "activity_log" a
SET "government_id" = c."government_id"
FROM "companies" c
WHERE a."company_id" = c."id"
  AND a."government_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "activity_log" ALTER COLUMN "government_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "activity_log" ADD CONSTRAINT "activity_log_government_id_fk" FOREIGN KEY ("government_id") REFERENCES "governments"("id");
--> statement-breakpoint
-- paperclip:migration-safety-ignore large-create-index-not-concurrently: Drizzle migrations are transactional, so CONCURRENTLY is unavailable. The government activity index has to commit with the new column.
CREATE INDEX IF NOT EXISTS "activity_log_government_created_idx" ON "activity_log" ("government_id", "created_at");
--> statement-breakpoint
ALTER TABLE "cost_events" ADD COLUMN IF NOT EXISTS "government_id" uuid;
--> statement-breakpoint
UPDATE "cost_events" e
SET "government_id" = c."government_id"
FROM "companies" c
WHERE e."company_id" = c."id"
  AND e."government_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "cost_events" ALTER COLUMN "government_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "cost_events" ADD CONSTRAINT "cost_events_government_id_fk" FOREIGN KEY ("government_id") REFERENCES "governments"("id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cost_events_government_occurred_idx" ON "cost_events" ("government_id", "occurred_at");
--> statement-breakpoint
ALTER TABLE "finance_events" ADD COLUMN IF NOT EXISTS "government_id" uuid;
--> statement-breakpoint
UPDATE "finance_events" e
SET "government_id" = c."government_id"
FROM "companies" c
WHERE e."company_id" = c."id"
  AND e."government_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "finance_events" ALTER COLUMN "government_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "finance_events" ADD CONSTRAINT "finance_events_government_id_fk" FOREIGN KEY ("government_id") REFERENCES "governments"("id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "government_memberships" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "government_id" uuid NOT NULL REFERENCES "governments"("id"),
  "principal_type" text NOT NULL DEFAULT 'user',
  "principal_id" text NOT NULL,
  "status" text NOT NULL DEFAULT 'pending',
  "membership_role" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "government_memberships_principal_idx" ON "government_memberships" ("government_id", "principal_type", "principal_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "government_memberships_status_idx" ON "government_memberships" ("government_id", "status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "government_entitlements" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "government_id" uuid NOT NULL REFERENCES "governments"("id"),
  "key" text NOT NULL,
  "value_bool" boolean,
  "value_int" integer,
  "value_text" text,
  "value_json" jsonb,
  "updated_by_user_id" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "government_entitlements_key_idx" ON "government_entitlements" ("government_id", "key");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "audit_log" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "government_id" uuid REFERENCES "governments"("id"),
  "actor_type" text NOT NULL,
  "actor_id" text NOT NULL,
  "actor_role" text,
  "action" text NOT NULL,
  "entity_type" text NOT NULL,
  "entity_id" text NOT NULL,
  "details" jsonb,
  "request_id" text,
  "ip" text,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "audit_log_government_created_idx" ON "audit_log" ("government_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "audit_log_action_created_idx" ON "audit_log" ("action", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "audit_log_entity_idx" ON "audit_log" ("entity_type", "entity_id");
