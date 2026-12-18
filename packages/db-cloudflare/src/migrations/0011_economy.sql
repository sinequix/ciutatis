CREATE TABLE IF NOT EXISTS "economy_series" (
  "id" text PRIMARY KEY NOT NULL,
  "source_id" text NOT NULL,
  "source_key" text NOT NULL,
  "title" text NOT NULL,
  "unit" text NOT NULL,
  "frequency" text NOT NULL,
  "formula" text NOT NULL,
  "methodology" text NOT NULL,
  "definition_group" text NOT NULL,
  "role" text NOT NULL,
  "license" text NOT NULL,
  "publisher" text NOT NULL,
  "terms_url" text NOT NULL,
  "dataset_url" text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "economy_series_source_idx"
  ON "economy_series" ("source_id", "source_key");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "economy_observations" (
  "series_id" text NOT NULL,
  "period" text NOT NULL,
  "vintage" text NOT NULL,
  "value" real NOT NULL,
  PRIMARY KEY ("series_id", "period", "vintage")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "economy_observations_period_idx"
  ON "economy_observations" ("series_id", "period");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "economy_ingest_runs" (
  "id" text PRIMARY KEY NOT NULL,
  "source_id" text NOT NULL,
  "started_at" text NOT NULL,
  "finished_at" text,
  "status" text NOT NULL,
  "rows_written" integer NOT NULL DEFAULT 0,
  "note" text NOT NULL DEFAULT ''
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "economy_documents" (
  "id" text PRIMARY KEY NOT NULL,
  "source_id" text NOT NULL,
  "title" text NOT NULL,
  "url" text NOT NULL,
  "note" text NOT NULL,
  "affects_json" text NOT NULL
);
--> statement-breakpoint
INSERT INTO "economy_documents" ("id", "source_id", "title", "url", "note", "affects_json")
SELECT
  'bcra.communications-search',
  'bcra-communications',
  'Buscador de comunicaciones del BCRA',
  'https://www.bcra.gob.ar/SistemasFinancierosYdePagos/Buscador_de_comunicaciones.asp',
  'HTTP 200 on 2026-12-18. No JSON index, so no communication is linked to a series yet.',
  '["bcra.monetarias.1","bcra.monetarias.4","bcra.monetarias.5","bcra.monetarias.76","bcra.monetarias.81"]'
WHERE NOT EXISTS (
  SELECT 1 FROM "economy_documents" WHERE "id" = 'bcra.communications-search'
);
