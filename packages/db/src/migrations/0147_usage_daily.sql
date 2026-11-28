CREATE TABLE IF NOT EXISTS "usage_daily" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "government_id" uuid NOT NULL REFERENCES "governments"("id"),
  "institution_id" uuid NOT NULL REFERENCES "companies"("id"),
  "day" date NOT NULL,
  "channel_id" uuid REFERENCES "agents"("id"),
  "provider" text NOT NULL,
  "biller" text NOT NULL,
  "billing_type" text NOT NULL,
  "model" text NOT NULL,
  "input_tokens" integer NOT NULL DEFAULT 0,
  "cached_input_tokens" integer NOT NULL DEFAULT 0,
  "output_tokens" integer NOT NULL DEFAULT 0,
  "cost_cents" integer NOT NULL DEFAULT 0,
  "run_count" integer NOT NULL DEFAULT 0,
  "finance_debit_cents" integer NOT NULL DEFAULT 0,
  "finance_credit_cents" integer NOT NULL DEFAULT 0,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "usage_daily_grain_idx" ON "usage_daily" (
  "government_id",
  "institution_id",
  "day",
  COALESCE("channel_id", '00000000-0000-0000-0000-000000000000'::uuid),
  "provider",
  "biller",
  "billing_type",
  "model"
);
