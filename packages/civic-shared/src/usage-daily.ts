export const USAGE_DAILY_CSV_COLUMNS = [
  "government_id",
  "institution_id",
  "day",
  "channel_id",
  "provider",
  "biller",
  "billing_type",
  "model",
  "input_tokens",
  "cached_input_tokens",
  "output_tokens",
  "cost_cents",
  "run_count",
  "finance_debit_cents",
  "finance_credit_cents",
] as const;

export type UsageDailyCsvColumn = (typeof USAGE_DAILY_CSV_COLUMNS)[number];

export type UsageDailyExportRow = Record<UsageDailyCsvColumn, string | number | null>;

function csvCell(value: string | number | null): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/[",\n]/.test(text)) return `"${text.replaceAll("\"", "\"\"")}"`;
  return text;
}

export function usageDailyToCsv(rows: UsageDailyExportRow[]): string {
  const header = USAGE_DAILY_CSV_COLUMNS.join(",");
  const lines = rows.map((row) => USAGE_DAILY_CSV_COLUMNS.map((column) => csvCell(row[column])).join(","));
  return [header, ...lines].join("\n");
}

export const RUNTIME_AVAILABILITY = {
  "GET /api/plugins": "selfhost-only",
  "GET /api/plugins/examples": "selfhost-only",
  "GET /api/plugins/ui-contributions": "selfhost-only",
  "POST /api/instance/database-backups": "selfhost-only",
  "GET /api/skills/available": "selfhost-only",
  "GET /api/skills/index": "selfhost-only",
  "GET /api/companies/:companyId/costs/quota-windows": "selfhost-only",
  "GET /api/companies/:companyId/adapters/:type/models": "selfhost-only",
  "POST /api/heartbeat-runs/:runId/watchdog-decisions": "selfhost-only",
  "GET /api/public/geo/search": "hosted-only",
  "GET /api/public/geo/by-path": "hosted-only",
  "GET /api/public/geo/children": "hosted-only",
} as const;

export type RuntimeAvailability = (typeof RUNTIME_AVAILABILITY)[keyof typeof RUNTIME_AVAILABILITY];
