import { describe, expect, it } from "vitest";
import { USAGE_DAILY_CSV_COLUMNS, usageDailyToCsv, type UsageDailyExportRow } from "./usage-daily.js";

describe("usageDailyToCsv", () => {
  it("emits only the warehouse allowlist, in order", () => {
    const row = Object.fromEntries(USAGE_DAILY_CSV_COLUMNS.map((column) => [column, column === "cost_cents" ? 12 : "x"])) as UsageDailyExportRow;
    row.channel_id = null;
    const csv = usageDailyToCsv([row]);
    const [header, line] = csv.split("\n");
    expect(header).toBe(USAGE_DAILY_CSV_COLUMNS.join(","));
    expect(line?.split(",")).toHaveLength(USAGE_DAILY_CSV_COLUMNS.length);
    expect(csv).not.toContain("adapter_config");
    expect(csv).not.toContain("key_hash");
    expect(csv).not.toContain("contact_email");
  });
});
