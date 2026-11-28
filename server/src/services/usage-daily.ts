import { sql } from "drizzle-orm";
import type { Db } from "@paperclipai/db";
import { USAGE_DAILY_CSV_COLUMNS, usageDailyToCsv, type UsageDailyExportRow } from "@paperclipai/shared";

const NIL_CHANNEL = "00000000-0000-0000-0000-000000000000";

export function usageWindow(now = new Date(), from?: string, to?: string) {
  const end = to ? new Date(`${to}T00:00:00.000Z`) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const start = from
    ? new Date(`${from}T00:00:00.000Z`)
    : new Date(end.getTime() - 3 * 24 * 60 * 60 * 1000);
  return { start: start.toISOString(), end: end.toISOString() };
}

export async function rebuildUsageDaily(db: Db, governmentId: string, from?: string, to?: string) {
  const window = usageWindow(new Date(), from, to);
  await db.execute(sql`
    DELETE FROM usage_daily
    WHERE government_id = ${governmentId}::uuid
      AND day >= ${window.start}::timestamptz::date
      AND day < ${window.end}::timestamptz::date
  `);
  await db.execute(sql`
    INSERT INTO usage_daily (
      government_id, institution_id, day, channel_id, provider, biller, billing_type, model,
      input_tokens, cached_input_tokens, output_tokens, cost_cents, run_count,
      finance_debit_cents, finance_credit_cents
    )
    SELECT
      c.government_id,
      e.company_id,
      (e.occurred_at AT TIME ZONE 'UTC')::date,
      e.agent_id,
      e.provider,
      e.biller,
      e.billing_type,
      e.model,
      coalesce(sum(e.input_tokens), 0)::int,
      coalesce(sum(e.cached_input_tokens), 0)::int,
      coalesce(sum(e.output_tokens), 0)::int,
      coalesce(sum(e.cost_cents), 0)::int,
      count(distinct e.heartbeat_run_id)::int,
      0,
      0
    FROM cost_events e
    INNER JOIN companies c ON c.id = e.company_id
    WHERE c.government_id = ${governmentId}::uuid
      AND e.occurred_at >= ${window.start}::timestamptz
      AND e.occurred_at < ${window.end}::timestamptz
    GROUP BY c.government_id, e.company_id, (e.occurred_at AT TIME ZONE 'UTC')::date,
      e.agent_id, e.provider, e.biller, e.billing_type, e.model
  `);
  await db.execute(sql`
    INSERT INTO usage_daily (
      government_id, institution_id, day, channel_id, provider, biller, billing_type, model,
      input_tokens, cached_input_tokens, output_tokens, cost_cents, run_count,
      finance_debit_cents, finance_credit_cents
    )
    SELECT
      c.government_id,
      f.company_id,
      (f.occurred_at AT TIME ZONE 'UTC')::date,
      f.agent_id,
      coalesce(f.provider, 'unknown'),
      f.biller,
      'finance',
      coalesce(f.model, 'unknown'),
      0,
      0,
      0,
      0,
      count(distinct f.heartbeat_run_id)::int,
      coalesce(sum(case when f.direction = 'debit' then f.amount_cents else 0 end), 0)::int,
      coalesce(sum(case when f.direction = 'credit' then f.amount_cents else 0 end), 0)::int
    FROM finance_events f
    INNER JOIN companies c ON c.id = f.company_id
    WHERE c.government_id = ${governmentId}::uuid
      AND f.occurred_at >= ${window.start}::timestamptz
      AND f.occurred_at < ${window.end}::timestamptz
    GROUP BY c.government_id, f.company_id, (f.occurred_at AT TIME ZONE 'UTC')::date,
      f.agent_id, coalesce(f.provider, 'unknown'), f.biller, coalesce(f.model, 'unknown')
  `);
  return window;
}

type UsageRow = {
  government_id: string;
  institution_id: string;
  day: string;
  channel_id: string | null;
  provider: string;
  biller: string;
  billing_type: string;
  model: string;
  input_tokens: number;
  cached_input_tokens: number;
  output_tokens: number;
  cost_cents: number;
  run_count: number;
  finance_debit_cents: number;
  finance_credit_cents: number;
};

export async function listUsageDaily(db: Db, governmentId: string, from?: string, to?: string) {
  const window = usageWindow(new Date(), from, to);
  const result = await db.execute(sql`
    SELECT
      government_id,
      institution_id,
      day::text AS day,
      channel_id,
      provider,
      biller,
      billing_type,
      model,
      input_tokens,
      cached_input_tokens,
      output_tokens,
      cost_cents,
      run_count,
      finance_debit_cents,
      finance_credit_cents
    FROM usage_daily
    WHERE government_id = ${governmentId}::uuid
      AND day >= ${window.start}::timestamptz::date
      AND day < ${window.end}::timestamptz::date
    ORDER BY day, institution_id, provider, model
  `);
  const rows = (result as unknown as { rows?: UsageRow[] }).rows
    ?? (Array.isArray(result) ? result as UsageRow[] : []);
  return rows.map((row): UsageDailyExportRow => ({
    government_id: row.government_id,
    institution_id: row.institution_id,
    day: String(row.day).slice(0, 10),
    channel_id: row.channel_id === NIL_CHANNEL ? null : row.channel_id,
    provider: row.provider,
    biller: row.biller,
    billing_type: row.billing_type,
    model: row.model,
    input_tokens: Number(row.input_tokens),
    cached_input_tokens: Number(row.cached_input_tokens),
    output_tokens: Number(row.output_tokens),
    cost_cents: Number(row.cost_cents),
    run_count: Number(row.run_count),
    finance_debit_cents: Number(row.finance_debit_cents),
    finance_credit_cents: Number(row.finance_credit_cents),
  }));
}

export function usageDailyCsv(rows: UsageDailyExportRow[]) {
  return usageDailyToCsv(rows);
}

export { USAGE_DAILY_CSV_COLUMNS };
