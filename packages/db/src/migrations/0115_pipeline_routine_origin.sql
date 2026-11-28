DO $$ BEGIN
	IF to_regclass('public.routines') IS NOT NULL THEN
		ALTER TABLE "routines" ADD COLUMN IF NOT EXISTS "origin_kind" text DEFAULT 'manual' NOT NULL;
		ALTER TABLE "routines" ADD COLUMN IF NOT EXISTS "origin_id" text;
		CREATE INDEX IF NOT EXISTS "routines_company_origin_idx" ON "routines" USING btree ("company_id","origin_kind","origin_id");
	END IF;
END $$;
