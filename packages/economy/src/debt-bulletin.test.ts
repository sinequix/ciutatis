import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { DEBT_BULLETIN_SOURCE_ID, PUBLISHED_SERIES, SOURCES } from "./catalog.js";
import { debtRowFromKey, debtRowKey, parseDebtBulletin, type DebtRowSpec } from "./debt-bulletin.js";
import { inflateRaw } from "./inflate-node.js";
import { readWorkbook, type Cell, type Sheet } from "./xlsx.js";

const VINTAGE = "2026-12-18";

/** Serial of the first of the month, as the bulletin writes the early header cells. */
function serial(year: number, month: number): number {
  return Math.round((Date.UTC(year, month - 1, 1) - Date.UTC(1899, 11, 30)) / 86_400_000);
}

/** Fourteen months, 2025-01 to 2026-02: serials, then text for the preliminary ones, then "en %". */
function header(): Cell[] {
  const cells: Cell[] = [null, null];
  for (let i = 0; i < 12; i += 1) cells.push(serial(2025, 1 + i));
  cells.push("ene-26 (*)", "feb-26 (*)", "en %");
  return cells;
}

function body(first: number): Cell[] {
  const cells: Cell[] = [];
  for (let i = 0; i < 14; i += 1) cells.push(first + i);
  cells.push(0.5);
  return cells;
}

function sheet(name: string, rows: Array<[string | null, number | null]>): Sheet {
  return {
    name,
    rows: [
      [],
      [null, "MINISTERIO"],
      header(),
      ...rows.map(([label, first]) => (label === null ? [] : [null, label, ...(first === null ? [] : body(first))])),
    ],
  };
}

const A1 = sheet("A.1", [
  ["A- DEUDA BRUTA ( I + II  + III)", 1000],
  ["        MEDIANO Y LARGO PLAZO", 900],
  ["TÍTULOS PÚBLICOS", 500],
  [" - Moneda nacional", 200],
  [" - Moneda extranjera ", 300],
  ["        CORTO PLAZO (1)", 100],
  ["TÍTULOS PÚBLICOS", 5],
  [" - Moneda nacional", 7],
]);

test("parseDebtBulletin reads serial and text month headers and skips the en % column", () => {
  const rows = parseDebtBulletin([A1], [{ seriesId: "x.gross", sheet: "A.1", path: ["A- DEUDA BRUTA ( I + II + III)"] }], VINTAGE);
  assert.equal(rows.length, 14);
  assert.deepEqual(rows[0], { seriesId: "x.gross", period: "2025-01-01", vintage: VINTAGE, value: 1000 });
  assert.equal(rows[11]!.period, "2025-12-01");
  assert.deepEqual(rows[13], { seriesId: "x.gross", period: "2026-02-01", vintage: VINTAGE, value: 1013 });
});

test("parseDebtBulletin tells repeated labels apart by their parents", () => {
  const spec = (seriesId: string, rowPath: string[]): DebtRowSpec => ({ seriesId, sheet: "a.1", path: rowPath });
  const rows = parseDebtBulletin(
    [A1],
    [
      spec("long.local", ["MEDIANO Y LARGO PLAZO", "TÍTULOS PÚBLICOS", "- moneda nacional"]),
      spec("short.local", ["CORTO PLAZO", "TÍTULOS PÚBLICOS", "- Moneda nacional"]),
    ],
    VINTAGE,
  );
  const first = (id: string) => rows.find((row) => row.seriesId === id && row.period === "2025-01-01")?.value;
  assert.equal(first("long.local"), 200);
  assert.equal(first("short.local"), 7);
});

test("parseDebtBulletin refuses a bare label that appears twice", () => {
  assert.throws(
    () => parseDebtBulletin([A1], [{ seriesId: "x.bonds", sheet: "A.1", path: ["Títulos públicos"] }], VINTAGE),
    /x\.bonds.*more than once/,
  );
});

test("parseDebtBulletin names the row or sheet that is missing", () => {
  assert.throws(() => parseDebtBulletin([A1], [{ seriesId: "x.imf", sheet: "A.1", path: ["FMI"] }], VINTAGE), /x\.imf.*"fmi"/);
  assert.throws(
    () => parseDebtBulletin([A1], [{ seriesId: "x.deep", sheet: "A.1", path: ["CORTO PLAZO", "LETRAS DEL TESORO"] }], VINTAGE),
    /x\.deep.*letras del tesoro/,
  );
  assert.throws(() => parseDebtBulletin([A1], [{ seriesId: "x.sheet", sheet: "A.9", path: ["x"] }], VINTAGE), /A\.9/);
  assert.throws(
    () => parseDebtBulletin([{ name: "A.1", rows: [[null, "no header here"]] }], [{ seriesId: "x.h", sheet: "A.1", path: ["x"] }], VINTAGE),
    /no header row/,
  );
});

test("parseDebtBulletin skips cells that are not numbers", () => {
  const sparse: Sheet = { name: "A.1", rows: [header(), [null, "ROW", 1, "n/d", 3]] };
  const rows = parseDebtBulletin([sparse], [{ seriesId: "x.row", sheet: "A.1", path: ["row"] }], VINTAGE);
  assert.deepEqual(rows.map((row) => `${row.period} ${row.value}`), ["2025-01-01 1", "2025-03-01 3"]);
});

test("a row address survives the catalog source key", () => {
  const spec = debtRowFromKey("x.id", debtRowKey("A.4", ["d) Ajustes", "Tipo de Cambio (excluye deudas ajustables por CER)"]));
  assert.deepEqual(spec, { seriesId: "x.id", sheet: "A.4", path: ["d) Ajustes", "Tipo de Cambio (excluye deudas ajustables por CER)"] });
  assert.throws(() => debtRowFromKey("x.id", "no separator"), /x\.id/);
});

test("the debt series are in the catalog with the terms a visitor needs", () => {
  const series = PUBLISHED_SERIES.filter((item) => item.sourceId === DEBT_BULLETIN_SOURCE_ID);
  assert.equal(series.length, 41);
  assert.equal(new Set(series.map((item) => item.id)).size, series.length);
  for (const item of series) {
    assert.match(item.id, /^sfin\.debt\./);
    assert.equal(item.frequency, "M");
    assert.equal(item.group, "debt");
    assert.equal(item.unit, "millones de USD");
    assert.match(item.methodology, /millions of US dollars/i);
    assert.match(item.methodology, /preliminary/);
    assert.match(item.methodology, /exchange rate/);
    assert.match(item.license, /Creative Commons Attribution 4\.0/);
    debtRowFromKey(item.id, item.sourceKey);
  }
  assert.ok(SOURCES.some((item) => item.id === DEBT_BULLETIN_SOURCE_ID));
});

// The bulletin is downloaded data and `workfiles/` is not committed, so this test runs only where the file was saved.
const BULLETIN = path.resolve(import.meta.dirname, "../../../workfiles/economy-research/raw/deuda/boletin_mensual_31_10_2026.xlsx");

test("the real bulletin yields every catalog series with the published values", { skip: !existsSync(BULLETIN) }, () => {
  const sheets = readWorkbook(new Uint8Array(readFileSync(BULLETIN)), inflateRaw);
  const series = PUBLISHED_SERIES.filter((item) => item.sourceId === DEBT_BULLETIN_SOURCE_ID);
  const rows = parseDebtBulletin(
    sheets,
    series.map((item) => debtRowFromKey(item.id, item.sourceKey)),
    VINTAGE,
  );
  const at = (id: string, period: string) => rows.find((row) => row.seriesId === id && row.period === period)?.value;
  const close = (actual: number | undefined, expected: number) => {
    assert.ok(actual !== undefined && Math.abs(actual - expected) < 0.05, `${actual} is not ${expected}`);
  };
  for (const item of series) {
    const own = rows.filter((row) => row.seriesId === item.id);
    assert.equal(own.length, 94, `${item.id} has ${own.length} months`);
    assert.equal(own[0]!.period, "2019-01-01");
    assert.equal(own[own.length - 1]!.period, "2026-10-01");
  }
  close(at("sfin.debt.gross", "2026-10-01"), 489634.2);
  close(at("sfin.debt.gross", "2026-09-01"), 486627.5);
  close(at("sfin.debt.gross", "2019-01-01"), 335661.3);
  close(at("sfin.debt.bonds", "2026-10-01"), 339468.4);
  close(at("sfin.debt.bonds-local", "2026-10-01"), 201339.7);
  close(at("sfin.debt.bonds-foreign", "2026-10-01"), 138113.2);
  close(at("sfin.debt.cer", "2026-10-01"), 124942.3);
  close(at("sfin.debt.bills", "2026-10-01"), 35659.1);
  close(at("sfin.debt.multilateral", "2026-10-01"), 95326.1);
  close(at("sfin.debt.imf", "2026-10-01"), 56914.4);
  close(at("sfin.debt.law-local", "2026-10-01"), 326703);
  close(at("sfin.debt.law-foreign", "2026-10-01"), 162931.2);
  close(at("sfin.debt.pesos-nominal", "2026-10-01"), 109087.7);
  close(at("sfin.debt.pesos-cer", "2026-10-01"), 132705.3);
  close(at("sfin.debt.dollars", "2026-10-01"), 182713.6);
  close(at("sfin.debt.rate-fixed", "2026-10-01"), 194718.7);
  close(at("sfin.debt.rate-zero", "2026-10-01"), 138722.8);
  close(at("sfin.debt.rate-variable", "2026-10-01"), 153701.5);
  close(at("sfin.debt.flow.financing", "2026-10-01"), 19165.9);
  close(at("sfin.debt.flow.repayments", "2026-10-01"), 18327.9);
  close(at("sfin.debt.flow.net", "2026-10-01"), 838);
  close(at("sfin.debt.flow.capitalization", "2026-10-01"), 2946.6);
  close(at("sfin.debt.flow.cer", "2026-10-01"), 683.2);
  close(at("sfin.debt.flow.fx", "2026-10-01"), -1425.5);
  close(at("sfin.debt.flow.total", "2026-10-01"), 3006.7);
  close(at("sfin.debt.paid.total", "2026-10-01"), 11185);
  close(at("sfin.debt.paid.principal", "2026-10-01"), 10926.6);
  close(at("sfin.debt.paid.interest", "2026-10-01"), 258.3);

  // The panel stacks these rows, so they have to add up to the total they stand for, in every month.
  const periods = [...new Set(rows.map((row) => row.period))];
  const sum = (ids: string[], period: string) => ids.reduce((total, id) => total + (at(`sfin.debt.${id}`, period) ?? Number.NaN), 0);
  for (const period of periods) {
    const gross = at("sfin.debt.gross", period) ?? Number.NaN;
    const byInstrument = sum(["bonds", "loans", "short", "bills-long", "advances-extra", "deferred", "pending"], period);
    assert.ok(Math.abs(byInstrument - gross) < 1, `${period}: instruments add up to ${byInstrument}, gross debt is ${gross}`);
    const byCurrency = sum(["pesos-nominal", "pesos-cer", "dollars", "sdr", "euros", "yen", "other-currencies"], period);
    const normal = gross - sum(["deferred", "pending"], period);
    assert.ok(Math.abs(byCurrency - normal) < 1, `${period}: currencies add up to ${byCurrency}, debt in normal payment is ${normal}`);
    const byRate = sum(["rate-fixed", "rate-zero", "rate-variable"], period);
    assert.ok(Math.abs(byRate - normal) < 1, `${period}: rate types add up to ${byRate}, debt in normal payment is ${normal}`);
    const reasons = sum(["flow.net", "flow.capitalization", "flow.cer", "flow.fx", "flow.other", "flow.guarantees", "flow.consolidation", "flow.untendered"], period);
    const change = at("sfin.debt.flow.total", period) ?? Number.NaN;
    assert.ok(Math.abs(reasons - change) < 1, `${period}: reasons add up to ${reasons}, the total change is ${change}`);
    const byLaw = sum(["law-local", "law-foreign"], period);
    assert.ok(Math.abs(byLaw - gross) < 1, `${period}: laws add up to ${byLaw}, gross debt is ${gross}`);
  }
});
