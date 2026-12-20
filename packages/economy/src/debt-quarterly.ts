import { excelDate } from "./auctions.js";
import {
  DEBT_PROFILE_LICENSE,
  DEBT_PROFILE_SOURCE,
  DEBT_PROFILE_UNIT,
  type DebtProfile,
  type DebtProfileCurrency,
  type DebtProfileGroupRow,
  type DebtProfileRow,
} from "./debt-profile.js";
import type { Observation } from "./types.js";
import type { Cell, Sheet } from "./xlsx.js";

/**
 * Parser for the quarterly public-debt workbook of the Secretaría de Finanzas
 * (`deuda_publica_DD-MM-YYYY.xlsx`, sheets A.1.1 to A.4.7). It reads:
 *
 *   A.1.1  the performing debt and the loans of official (bilateral) lenders
 *   A.1.5  the weighted average rate, in total and by currency
 *   A.1.6  the average life
 *   A.3.1  capital and interest due in the twelve months after the cut-off
 *   A.3.6  the yearly schedule by creditor, used only to check A.3.7 and A.3.8
 *   A.3.7  capital due by year, by instrument and by currency
 *   A.3.8  interest due by year, by instrument and by currency
 *   A.4.5  the gross debt by residence of the holder, every quarter since 1994
 *
 * Sheets are found by the title printed on them and rows by their label,
 * never by position: the workbook renumbers sheets and gains rows between
 * editions. Amounts are returned in millions of US dollars whatever unit the
 * sheet uses. This file imports nothing from Node, because the package index
 * is bundled for the browser.
 */

/** The figures that become catalog series, and the sheet each one is read from. */
export const DEBT_QUARTERLY_SHEETS = {
  "average-life": "A.1.6",
  "average-rate": "A.1.5",
  "average-rate-pesos": "A.1.5",
  "average-rate-cer": "A.1.5",
  "average-rate-dollars": "A.1.5",
  "capital-12m": "A.3.1",
  "interest-12m": "A.3.1",
  "official-lenders": "A.1.1",
  "gdp-share": "A.4.7",
  "residence-external": "A.4.5",
  "residence-internal": "A.4.5",
} as const;

export type DebtQuarterlyMeasure = keyof typeof DEBT_QUARTERLY_SHEETS;

/** One catalog series to fill from the workbooks. */
export interface DebtQuarterlySpec {
  seriesId: string;
  measure: DebtQuarterlyMeasure;
}

const KEY_SEPARATOR = "|";

/** The catalog `sourceKey` of a figure: `A.1.6|average-life`. */
export function debtQuarterlyKey(measure: DebtQuarterlyMeasure): string {
  return `${DEBT_QUARTERLY_SHEETS[measure]}${KEY_SEPARATOR}${measure}`;
}

export function debtQuarterlyFromKey(seriesId: string, key: string): DebtQuarterlySpec {
  const measure = key.slice(key.indexOf(KEY_SEPARATOR) + 1);
  if (!(measure in DEBT_QUARTERLY_SHEETS)) throw new Error(`${seriesId}: the source key "${key}" is not a figure of the quarterly debt workbook`);
  return { seriesId, measure: measure as DebtQuarterlyMeasure };
}

/** A year of the schedule, or a span of years when `yearTo` is set. */
export interface DebtYearSpan {
  year: number;
  yearTo?: number;
}

/** Capital and interest, one value per entry of `DebtSchedule.years`. */
export interface DebtFlows {
  capital: number[];
  interest: number[];
}

export interface DebtScheduleGroup extends DebtFlows {
  key: string;
  label: string;
  parent: string | null;
}

/** What falls due by year, in millions of US dollars. */
export interface DebtSchedule {
  years: DebtYearSpan[];
  total: DebtFlows;
  /** The grand totals the sheets print in their "Total" column. */
  published: { capital: number; interest: number };
  currencies: Record<DebtProfileCurrency, DebtFlows>;
  groups: DebtScheduleGroup[];
  sheets: { capital: string; interest: string };
}

export interface DebtResidenceRow {
  /** First day of the quarter the balance closes. */
  period: string;
  total: number;
  external: number;
  internal: number;
}

/** A figure that has one value per workbook, as of its cut-off day. */
export type DebtFigure = Exclude<DebtQuarterlyMeasure, "residence-external" | "residence-internal">;

export interface DebtIndicatorPoint {
  /** First day of the quarter. A yearly value is dated the fourth quarter. */
  period: string;
  value: number;
}

/** A sum the workbook lets us verify: what it prints against what the parsed parts add up to. */
export interface DebtCheck {
  what: string;
  published: number;
  computed: number;
}

export interface DebtQuarterly {
  /** The cut-off day printed on the workbook, as `YYYY-MM-DD`. */
  asOf: string;
  /** Figures as of the cut-off. Rates in percent a year, the life in years, amounts in millions of US dollars. */
  figures: Partial<Record<DebtFigure, number>>;
  /**
   * Earlier periods the same workbook prints for a figure, from the indicator
   * sheet A.4.7: one value per year since 2000, dated the fourth quarter, and
   * one per quarter of the current year.
   */
  history: Partial<Record<DebtFigure, DebtIndicatorPoint[]>>;
  /** Every period of sheet A.4.5 that has both parts. */
  residence: DebtResidenceRow[];
  schedule: DebtSchedule | null;
  checks: DebtCheck[];
  /** What this workbook did not let the parser read, in words. */
  gaps: string[];
}

/** Column that holds the row labels. */
const LABEL_COLUMN = 1;
/** Rows from the top of a sheet that hold its title and its unit. */
const HEADING_ROWS = 12;
/** Fewest year columns a row must have to be taken for the header of a schedule. */
const MIN_HEADER_YEARS = 3;

/** Lower case, no accents, single spaces, no leading bullet (". ", "- ", "· ") and no trailing footnote mark such as "(1)". */
function normalise(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^[\s.\-·•*]+/, "")
    .replace(/(?:\s*\((?:\d+|\*+)\))+\s*$/, "")
    .trim();
}

function labelOf(row: Cell[] | undefined): string {
  const cell = row?.[LABEL_COLUMN];
  return typeof cell === "string" ? normalise(cell) : "";
}

/** A label without the roman numeral some sheets put before it: "III- DEUDA EN SITUACIÓN DE PAGO NORMAL". */
function withoutNumeral(label: string): string {
  return label.replace(/^[ivx]+\s*-\s*/, "");
}

function isNumber(cell: Cell | undefined): cell is number {
  return typeof cell === "number" && Number.isFinite(cell);
}

/** The title block of a sheet as one normalised string. */
function headingOf(sheet: Sheet): string {
  const parts: string[] = [];
  for (const row of sheet.rows.slice(0, HEADING_ROWS)) {
    for (const cell of row) if (typeof cell === "string") parts.push(normalise(cell));
  }
  return parts.join(" | ");
}

/** The sheet whose title passes `test`. The sheet with the usual name is tried first, then every other. */
function findSheet(sheets: Sheet[], name: string, what: string, test: (heading: string) => boolean): Sheet {
  const named = sheets.find((sheet) => sheet.name.trim().toUpperCase() === name);
  if (named && test(headingOf(named))) return named;
  const other = sheets.find((sheet) => test(headingOf(sheet)));
  if (other) return other;
  throw new Error(`no sheet is titled "${what}" (usually ${name})`);
}

/** The factor that turns the amounts of a sheet into millions, read from the unit printed in `text`. */
function toMillions(text: string, sheet: string): number {
  if (text.includes("miles de millones")) return 1000;
  if (text.includes("millones")) return 1;
  if (text.includes("miles")) return 0.001;
  throw new Error(`sheet ${sheet}: the unit of the amounts is not printed where expected`);
}

/** Index of the first row at or after `from` with that label, or -1. */
function rowOf(sheet: Sheet, from: number, label: string, to = sheet.rows.length): number {
  for (let index = from; index < Math.min(to, sheet.rows.length); index += 1) {
    if (labelOf(sheet.rows[index]) === label) return index;
  }
  return -1;
}

function requireRow(sheet: Sheet, from: number, label: string): number {
  const index = rowOf(sheet, from, label);
  if (index < 0) throw new Error(`sheet ${sheet.name} has no row "${label}"`);
  return index;
}

function firstNumber(row: Cell[] | undefined): number | null {
  for (const cell of (row ?? []).slice(LABEL_COLUMN + 1)) if (isNumber(cell)) return cell;
  return null;
}

function lastNumber(row: Cell[] | undefined): number | null {
  const cells = row ?? [];
  for (let column = cells.length - 1; column > LABEL_COLUMN; column -= 1) {
    const cell = cells[column];
    if (isNumber(cell)) return cell;
  }
  return null;
}

/** `30/06/2026` as `2026-06-30`, or null when the day does not exist. */
function isoDay(day: number, month: number, year: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/** First day of the quarter a day falls in. */
export function quarterStart(day: string): string {
  const month = Number(day.slice(5, 7));
  const first = Math.floor((month - 1) / 3) * 3 + 1;
  return `${day.slice(0, 4)}-${String(first).padStart(2, "0")}-01`;
}

/** The cut-off day, from the "Datos al DD/MM/YYYY" line of the first sheet that has one. */
function readAsOf(sheets: Sheet[]): string {
  for (const sheet of sheets) {
    const match = /datos al\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(headingOf(sheet));
    if (!match) continue;
    const day = isoDay(Number(match[1]), Number(match[2]), Number(match[3]));
    if (day) return day;
  }
  throw new Error('no sheet carries a "Datos al DD/MM/YYYY" line');
}

interface YearColumn extends DebtYearSpan {
  column: number;
}

interface YearTable {
  sheet: Sheet;
  header: number;
  years: YearColumn[];
  /** Column of the grand total, or -1 when the header has none. */
  total: number;
  scale: number;
}

/** A header cell as a year or a span of years: 2031, "2036/2089", "2055-2089", "2027/2117 (3)". */
function yearSpan(cell: Cell | undefined): DebtYearSpan | null {
  if (isNumber(cell)) return Number.isInteger(cell) && cell >= 1990 && cell <= 2200 ? { year: cell } : null;
  if (typeof cell !== "string") return null;
  const match = /^\s*(\d{4})(?:\s*[-/]\s*(\d{4}))?(?:\s*\(\d+\))?\s*$/.exec(cell);
  if (!match) return null;
  const year = Number(match[1]);
  const yearTo = match[2] ? Number(match[2]) : undefined;
  if (year < 1990 || year > 2200) return null;
  return yearTo != null && yearTo > year ? { year, yearTo } : { year };
}

/** The header of a yearly schedule: the first row with enough year columns. */
function yearTable(sheet: Sheet): YearTable {
  for (let index = 0; index < sheet.rows.length; index += 1) {
    const row = sheet.rows[index] ?? [];
    const years: YearColumn[] = [];
    let total = -1;
    for (let column = LABEL_COLUMN + 1; column < row.length; column += 1) {
      const cell = row[column];
      const span = yearSpan(cell);
      if (span) years.push({ ...span, column });
      else if (typeof cell === "string" && normalise(cell) === "total") total = column;
    }
    if (years.length >= MIN_HEADER_YEARS) {
      return { sheet, header: index, years, total, scale: toMillions(headingOf(sheet), sheet.name) };
    }
  }
  throw new Error(`sheet ${sheet.name} has no header row with year columns`);
}

/** The amounts of one row, one per year column, in millions. A cell without a number counts as zero. */
function yearValues(table: YearTable, index: number): number[] {
  const row = table.sheet.rows[index] ?? [];
  return table.years.map((year) => {
    const cell = row[year.column];
    return isNumber(cell) ? cell * table.scale : 0;
  });
}

function totalValue(table: YearTable, index: number): number | null {
  const cell = table.total >= 0 ? table.sheet.rows[index]?.[table.total] : undefined;
  return isNumber(cell) ? cell * table.scale : null;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

const CURRENCY_ROWS: [DebtProfileCurrency, string][] = [
  ["pesos-cer", "deuda ajustable por cer"],
  ["pesos", "deuda no ajustable por cer"],
  ["extranjera", "total deuda en moneda extranjera"],
];

/** Instrument groups read from A.3.7 and A.3.8. The ones without a parent add up to the total. */
const GROUP_ROWS: { key: string; label: string; row: string; parent: string | null }[] = [
  { key: "prestamos", label: "Préstamos", row: "prestamos", parent: null },
  { key: "organismos-internacionales", label: "Organismos internacionales", row: "organismos internacionales", parent: "prestamos" },
  { key: "fmi", label: "FMI", row: "fmi", parent: "organismos-internacionales" },
  { key: "organismos-oficiales", label: "Organismos oficiales", row: "organismos oficiales", parent: "prestamos" },
  { key: "adelantos-bcra", label: "Adelantos transitorios del BCRA", row: "adelantos transitorios bcra", parent: null },
  { key: "titulos-y-letras", label: "Títulos públicos y letras del Tesoro", row: "titulos publicos y letras del tesoro", parent: null },
  { key: "letras-del-tesoro", label: "Letras del Tesoro", row: "letras del tesoro", parent: "titulos-y-letras" },
];

interface YearlySide {
  table: YearTable;
  total: number[];
  published: number | null;
  currencies: Map<DebtProfileCurrency, number[]>;
  groups: Map<string, number[]>;
}

/** One of the two by-instrument sheets: the total row, the three currency rows at the foot, and the instrument groups. */
function readYearlySide(sheet: Sheet): YearlySide {
  const table = yearTable(sheet);
  const totalRow = requireRow(sheet, table.header + 1, "total");
  const pesosRow = requireRow(sheet, totalRow + 1, "total deuda denominada en pesos");
  const currencies = new Map<DebtProfileCurrency, number[]>();
  for (const [currency, label] of CURRENCY_ROWS) {
    currencies.set(currency, yearValues(table, requireRow(sheet, pesosRow + 1, label)));
  }
  const groups = new Map<string, number[]>();
  for (const group of GROUP_ROWS) {
    const index = rowOf(sheet, totalRow + 1, group.row, pesosRow);
    if (index >= 0) groups.set(group.key, yearValues(table, index));
  }
  return { table, total: yearValues(table, totalRow), published: totalValue(table, totalRow), currencies, groups };
}

function sameSpan(a: DebtYearSpan | undefined, b: DebtYearSpan | undefined): boolean {
  return a != null && b != null && a.year === b.year && a.yearTo === b.yearTo;
}

/**
 * The two sheets usually share their year columns. When their last buckets
 * differ (one sheet prints "2051-2089" and "2117", the other one span), the
 * years from the first difference on are folded into one span on both sides.
 */
function alignYears(a: DebtYearSpan[], b: DebtYearSpan[]): { years: DebtYearSpan[]; fold: (values: number[]) => number[] } {
  let same = 0;
  while (same < a.length && same < b.length && sameSpan(a[same], b[same])) same += 1;
  if (same === a.length && same === b.length) return { years: a, fold: (values) => values };
  const keep = Math.max(0, same === a.length || same === b.length ? same - 1 : same);
  const rest = [...a.slice(keep), ...b.slice(keep)];
  const from = Math.min(...rest.map((span) => span.year));
  const to = Math.max(...rest.map((span) => span.yearTo ?? span.year));
  const years: DebtYearSpan[] = [...a.slice(0, keep), to > from ? { year: from, yearTo: to } : { year: from }];
  return {
    years,
    fold: (values) => [...values.slice(0, keep), sum(values.slice(keep))],
  };
}

function readSchedule(sheets: Sheet[], checks: DebtCheck[]): DebtSchedule {
  const capitalSheet = findSheet(sheets, "A.3.7", "Perfil anual de vencimientos de capital, por instrumento", (heading) =>
    heading.includes("perfil anual de vencimientos de capital de la deuda"),
  );
  const interestSheet = findSheet(sheets, "A.3.8", "Perfil anual de vencimientos de interés, por instrumento", (heading) =>
    heading.includes("perfil anual de vencimientos de interes de la deuda"),
  );
  const capital = readYearlySide(capitalSheet);
  const interest = readYearlySide(interestSheet);
  const aligned = alignYears(
    capital.table.years.map(({ year, yearTo }) => (yearTo == null ? { year } : { year, yearTo })),
    interest.table.years.map(({ year, yearTo }) => (yearTo == null ? { year } : { year, yearTo })),
  );
  const flows = (capitalValues: number[] | undefined, interestValues: number[] | undefined): DebtFlows => ({
    capital: aligned.fold(capitalValues ?? capital.total.map(() => 0)),
    interest: aligned.fold(interestValues ?? interest.total.map(() => 0)),
  });
  const total = flows(capital.total, interest.total);
  const currencies = Object.fromEntries(
    CURRENCY_ROWS.map(([currency]) => [currency, flows(capital.currencies.get(currency), interest.currencies.get(currency))]),
  ) as Record<DebtProfileCurrency, DebtFlows>;
  const groups: DebtScheduleGroup[] = GROUP_ROWS.filter((group) => capital.groups.has(group.key) || interest.groups.has(group.key)).map((group) => ({
    key: group.key,
    label: group.label,
    parent: group.parent,
    ...flows(capital.groups.get(group.key), interest.groups.get(group.key)),
  }));
  const published = { capital: capital.published ?? sum(total.capital), interest: interest.published ?? sum(total.interest) };

  for (const side of ["capital", "interest"] as const) {
    const name = side === "capital" ? capitalSheet.name : interestSheet.name;
    checks.push({ what: `${name}: the years of the total row add up to its Total column`, published: published[side], computed: sum(total[side]) });
    checks.push({
      what: `${name}: pesos, pesos adjusted by CER and foreign currency add up to the total`,
      published: published[side],
      computed: sum(CURRENCY_ROWS.map(([currency]) => sum(currencies[currency][side]))),
    });
    const top = groups.filter((group) => group.parent == null);
    if (top.length > 0) {
      checks.push({
        what: `${name}: the top-level instrument groups add up to the total`,
        published: published[side],
        computed: sum(top.map((group) => sum(group[side]))),
      });
    }
  }
  return { years: aligned.years, total, published, currencies, groups, sheets: { capital: capitalSheet.name.trim(), interest: interestSheet.name.trim() } };
}

/** Capital and interest of the TOTAL block of a by-creditor sheet (A.3.1, A.3.6): the two rows right below the row "TOTAL". */
function totalBlock(sheet: Sheet): { total: number; capital: number; interest: number } {
  const scale = toMillions(headingOf(sheet), sheet.name);
  const totalRow = requireRow(sheet, 0, "total");
  const capitalRow = rowOf(sheet, totalRow + 1, "capital", totalRow + 5);
  const interestRow = rowOf(sheet, totalRow + 1, "interes", totalRow + 5);
  const total = lastNumber(sheet.rows[totalRow]);
  const capital = capitalRow < 0 ? null : lastNumber(sheet.rows[capitalRow]);
  const interest = interestRow < 0 ? null : lastNumber(sheet.rows[interestRow]);
  if (total == null || capital == null || interest == null) {
    throw new Error(`sheet ${sheet.name}: the TOTAL block does not have its capital and interest rows`);
  }
  return { total: total * scale, capital: capital * scale, interest: interest * scale };
}

function readResidence(sheet: Sheet): DebtResidenceRow[] {
  const scale = toMillions(headingOf(sheet), sheet.name);
  let header = -1;
  let columns = { total: -1, external: -1, internal: -1 };
  for (let index = 0; index < sheet.rows.length && header < 0; index += 1) {
    const row = sheet.rows[index] ?? [];
    const found = { total: -1, external: -1, internal: -1 };
    row.forEach((cell, column) => {
      if (typeof cell !== "string") return;
      const label = normalise(cell);
      if (label === "deuda externa") found.external = column;
      else if (label === "deuda interna") found.internal = column;
      else if (label === "total deuda") found.total = column;
    });
    if (found.external >= 0 && found.internal >= 0) {
      header = index;
      columns = found;
    }
  }
  if (header < 0) throw new Error(`sheet ${sheet.name} has no header with "Deuda Externa" and "Deuda Interna"`);
  const rows: DebtResidenceRow[] = [];
  for (const row of sheet.rows.slice(header + 1)) {
    const when = row[LABEL_COLUMN];
    let day: string | null = null;
    if (isNumber(when) && when > 30000 && when < 80000) day = excelDate(when);
    else if (typeof when === "string") {
      const match = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(when);
      if (match) day = isoDay(Number(match[1]), Number(match[2]), Number(match[3]));
    }
    const external = row[columns.external];
    const internal = row[columns.internal];
    if (!day || !isNumber(external) || !isNumber(internal)) continue;
    const total = columns.total >= 0 ? row[columns.total] : undefined;
    rows.push({
      period: quarterStart(day),
      external: external * scale,
      internal: internal * scale,
      total: isNumber(total) ? total * scale : (external + internal) * scale,
    });
  }
  if (rows.length === 0) throw new Error(`sheet ${sheet.name} has no dated rows`);
  return rows;
}

/** The period of a header cell of A.4.7: a year (its fourth quarter) or "2do. Trim. 2026". */
function indicatorPeriod(cell: Cell | undefined): string | null {
  if (isNumber(cell)) return Number.isInteger(cell) && cell >= 1990 && cell <= 2200 ? `${cell}-10-01` : null;
  if (typeof cell !== "string") return null;
  const label = normalise(cell);
  const year = /^(\d{4})$/.exec(label);
  if (year) return `${year[1]}-10-01`;
  // Some editions write "2do. Trim- 2020".
  const quarter = /^([1-4])\s*(?:er|do|to|ro)?\.?\s*trim(?:estre)?[.\-]?\s*(\d{4})$/.exec(label);
  if (!quarter) return null;
  return `${quarter[2]}-${String((Number(quarter[1]) - 1) * 3 + 1).padStart(2, "0")}-01`;
}

/**
 * Two rows of the indicator sheet A.4.7, one value per column: the gross debt
 * as a share of GDP (in percent) and the average life (in years). The sheet
 * prints one column per year since 2000 and one per quarter of the current year.
 */
function readIndicators(sheet: Sheet, asOf: string): { share: DebtIndicatorPoint[]; life: DebtIndicatorPoint[] } {
  const own = quarterStart(asOf);
  // The workbooks up to 2021 stack two tables on the sheet, each under its own header: the years to 2009, then the rest.
  const blocks: { header: number; labels: number; columns: { column: number; period: string }[] }[] = [];
  sheet.rows.forEach((row, index) => {
    const labels = row.findIndex((cell) => typeof cell === "string" && normalise(cell) === "indicadores");
    if (labels < 0) return;
    const columns: { column: number; period: string }[] = [];
    row.forEach((cell, column) => {
      const period = column > labels ? indicatorPeriod(cell) : null;
      // The workbook of March 2023 heads its first-quarter column "2023". No column can be later
      // than the quarter the workbook closes, so one that says so is that quarter.
      if (period) columns.push({ column, period: period > own ? own : period });
    });
    if (columns.length > 0) blocks.push({ header: index, labels, columns });
  });
  if (blocks.length === 0) throw new Error(`sheet ${sheet.name} has no header row "INDICADORES" with year columns`);
  const read = (label: string, factor: number): DebtIndicatorPoint[] => {
    const points: DebtIndicatorPoint[] = [];
    blocks.forEach((block, position) => {
      const end = blocks[position + 1]?.header ?? sheet.rows.length;
      // The first row with the label inside the block: the one under "Como % del PIB" for the debt.
      const row = sheet.rows.slice(block.header + 1, end).find((cells) => {
        const cell = cells[block.labels];
        return typeof cell === "string" && normalise(cell) === label;
      });
      if (!row) throw new Error(`sheet ${sheet.name} has no row "${label}"`);
      for (const { column, period } of block.columns) {
        const value = row[column];
        if (isNumber(value)) points.push({ period, value: value * factor });
      }
    });
    return points;
  };
  // The sheet stores shares as fractions.
  return { share: read("deuda bruta de la administracion central", 100), life: read("vida promedio de la deuda bruta", 1) };
}

/** The performing debt and the official lenders' loans from A.1.1, in millions. */
function readStock(sheet: Sheet): { performing: number | null; official: number | null } {
  let scale: number | null = null;
  let column = -1;
  for (const row of sheet.rows.slice(0, 20)) {
    row.forEach((cell, position) => {
      if (column >= 0 || typeof cell !== "string") return;
      const label = normalise(cell);
      if (/^(miles|millones) de u\$s$/.test(label)) {
        column = position;
        scale = label.startsWith("miles") ? 0.001 : 1;
      }
    });
  }
  if (column < 0 || scale == null) throw new Error(`sheet ${sheet.name} has no column in US dollars`);
  const at = (index: number): number | null => {
    const cell = index < 0 ? undefined : sheet.rows[index]?.[column];
    return isNumber(cell) ? cell * (scale as number) : null;
  };
  let performing = -1;
  for (let index = 0; index < sheet.rows.length && performing < 0; index += 1) {
    if (withoutNumeral(labelOf(sheet.rows[index])) === "deuda en situacion de pago normal") performing = index;
  }
  return { performing: at(performing), official: at(rowOf(sheet, 0, "organismos oficiales")) };
}

/**
 * Reads one quarterly workbook. A part that cannot be read does not stop the
 * rest: it is left out and named in `gaps`. Only a workbook without its
 * cut-off day throws.
 */
export function parseDebtQuarterly(sheets: Sheet[]): DebtQuarterly {
  const asOf = readAsOf(sheets);
  const result: DebtQuarterly = { asOf, figures: {}, history: {}, residence: [], schedule: null, checks: [], gaps: [] };
  const attempt = (work: () => void): void => {
    try {
      work();
    } catch (error) {
      result.gaps.push(error instanceof Error ? error.message : String(error));
    }
  };

  attempt(() => {
    const sheet = findSheet(sheets, "A.1.6", "Vida promedio por instrumento", (heading) => heading.includes("vida promedio") && heading.includes("por instrumento"));
    const value = firstNumber(sheet.rows[requireRow(sheet, 0, "vida promedio total")]);
    if (value == null) throw new Error(`sheet ${sheet.name}: the total average life is not a number`);
    result.figures["average-life"] = value;
  });

  attempt(() => {
    const sheet = findSheet(sheets, "A.1.5", "Tasa promedio ponderada por moneda e instrumento", (heading) => heading.includes("tasa promedio ponderada"));
    const rows: [DebtFigure, string][] = [
      ["average-rate", "tasa promedio ponderada total"],
      ["average-rate-pesos", "deuda en pesos no ajustables por cer"],
      ["average-rate-cer", "deuda en pesos ajustables por cer"],
      ["average-rate-dollars", "deuda en dolares estadounidenses"],
    ];
    for (const [measure, label] of rows) {
      const index = rowOf(sheet, 0, label);
      const value = index < 0 ? null : firstNumber(sheet.rows[index]);
      if (value == null) result.gaps.push(`sheet ${sheet.name} has no rate in the row "${label}"`);
      // The sheet stores rates as fractions (0.084 for 8.4 %).
      else result.figures[measure] = value * 100;
    }
  });

  attempt(() => {
    const sheet = findSheet(sheets, "A.3.1", "Perfil mensual de vencimientos de capital e interés", (heading) =>
      heading.includes("perfil de vencimientos de capital e interes"),
    );
    const block = totalBlock(sheet);
    result.figures["capital-12m"] = block.capital;
    result.figures["interest-12m"] = block.interest;
    result.checks.push({ what: `${sheet.name}: capital plus interest add up to the total of the twelve months`, published: block.total, computed: block.capital + block.interest });
  });

  let performing: number | null = null;
  attempt(() => {
    const sheet = findSheet(sheets, "A.1.1", "Deuda por instrumento y por tipo de plazo", (heading) => heading.includes("por instrumento y por tipo de plazo"));
    const stock = readStock(sheet);
    performing = stock.performing;
    if (stock.official == null) result.gaps.push(`sheet ${sheet.name} has no row "organismos oficiales"`);
    else result.figures["official-lenders"] = stock.official;
  });

  attempt(() => {
    const schedule = readSchedule(sheets, result.checks);
    result.schedule = schedule;
    if (performing != null) {
      result.checks.push({ what: `${schedule.sheets.capital}: capital due in all years equals the performing debt of A.1.1`, published: performing, computed: schedule.published.capital });
    }
  });

  attempt(() => {
    if (!result.schedule) return;
    const sheet = findSheet(sheets, "A.3.6", "Perfil anual de vencimientos de capital e interés, por acreedor", (heading) =>
      heading.includes("perfil anual de vencimientos de capital e interes"),
    );
    const block = totalBlock(sheet);
    result.checks.push({ what: `${sheet.name}: its total capital equals the total of ${result.schedule.sheets.capital}`, published: block.capital, computed: result.schedule.published.capital });
    result.checks.push({ what: `${sheet.name}: its total interest equals the total of ${result.schedule.sheets.interest}`, published: block.interest, computed: result.schedule.published.interest });
  });

  attempt(() => {
    const sheet = findSheet(sheets, "A.4.7", "Indicadores de sostenibilidad de la deuda", (heading) => heading.includes("indicadores de sostenibilidad"));
    const indicators = readIndicators(sheet, asOf);
    result.history = { "gdp-share": indicators.share, "average-life": indicators.life };
    const own = indicators.share.find((point) => point.period === quarterStart(asOf));
    if (own) result.figures["gdp-share"] = own.value;
    else result.gaps.push(`sheet ${sheet.name} has no column for the quarter of ${asOf}`);
    const life = indicators.life.find((point) => point.period === quarterStart(asOf));
    const printed = result.figures["average-life"];
    // A.4.7 repeats the average life of A.1.6 for the same day.
    if (life && printed != null) result.checks.push({ what: `${sheet.name}: its average life of the quarter equals the one of A.1.6 (years, not millions)`, published: printed, computed: life.value });
  });

  attempt(() => {
    const sheet = findSheet(sheets, "A.4.5", "Deuda bruta por residencia del tenedor", (heading) => heading.includes("por residencia del tenedor"));
    result.residence = readResidence(sheet);
    const last = result.residence[result.residence.length - 1];
    if (last) result.checks.push({ what: `${sheet.name}: external plus internal debt add up to the total of the last period`, published: last.total, computed: last.external + last.internal });
  });

  return result;
}

/** One observation per wanted figure, dated the first day of the quarter the workbook closes. Residence series are not figures of a single day and are skipped. */
export function debtFigureObservations(parsed: DebtQuarterly, wanted: DebtQuarterlySpec[], vintage: string): Observation[] {
  const period = quarterStart(parsed.asOf);
  const result: Observation[] = [];
  for (const spec of wanted) {
    if (spec.measure === "residence-external" || spec.measure === "residence-internal") continue;
    const value = parsed.figures[spec.measure];
    if (value == null || !Number.isFinite(value)) continue;
    result.push({ seriesId: spec.seriesId, period, vintage, value });
  }
  return result;
}

/**
 * The earlier periods a workbook prints on its indicator sheet for the wanted
 * figures. Call it with the latest workbook, to fill the years before the
 * first workbook: `skip` holds the `seriesId|period` pairs that already have a
 * value from the workbook of their own quarter, and those are left alone.
 */
export function debtHistoryObservations(parsed: DebtQuarterly, wanted: DebtQuarterlySpec[], vintage: string, skip: Set<string> = new Set()): Observation[] {
  const result: Observation[] = [];
  for (const spec of wanted) {
    if (spec.measure === "residence-external" || spec.measure === "residence-internal") continue;
    for (const point of parsed.history[spec.measure] ?? []) {
      const key = `${spec.seriesId}|${point.period}`;
      if (skip.has(key) || !Number.isFinite(point.value)) continue;
      skip.add(key);
      result.push({ seriesId: spec.seriesId, period: point.period, vintage, value: point.value });
    }
  }
  return result;
}

/** The whole history of sheet A.4.5 for the wanted residence series. Read it from the latest workbook: each edition reprints every period. */
export function debtResidenceObservations(parsed: DebtQuarterly, wanted: DebtQuarterlySpec[], vintage: string): Observation[] {
  const result: Observation[] = [];
  for (const spec of wanted) {
    if (spec.measure !== "residence-external" && spec.measure !== "residence-internal") continue;
    const seen = new Set<string>();
    for (const row of parsed.residence) {
      if (seen.has(row.period)) continue;
      seen.add(row.period);
      result.push({ seriesId: spec.seriesId, period: row.period, vintage, value: spec.measure === "residence-external" ? row.external : row.internal });
    }
  }
  return result;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** The schedule of a parsed workbook in the shape of `debt-profile.json`. Amounts are rounded to the thousand dollars. */
export function debtProfileOf(parsed: DebtQuarterly, file: { url: string; name: string }): DebtProfile {
  const schedule = parsed.schedule;
  if (!schedule) throw new Error(`the workbook of ${parsed.asOf} has no maturity schedule: ${parsed.gaps.join("; ")}`);
  const next = new Date(Date.parse(`${parsed.asOf}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const rows: DebtProfileRow[] = [];
  const groupRows: DebtProfileGroupRow[] = [];
  schedule.years.forEach((span, position) => {
    for (const [currency] of CURRENCY_ROWS) {
      rows.push({
        ...span,
        currency,
        capital: round(schedule.currencies[currency].capital[position] ?? 0),
        interest: round(schedule.currencies[currency].interest[position] ?? 0),
      });
    }
    for (const group of schedule.groups) {
      groupRows.push({ ...span, group: group.key, capital: round(group.capital[position] ?? 0), interest: round(group.interest[position] ?? 0) });
    }
  });
  return {
    asOf: parsed.asOf,
    unit: DEBT_PROFILE_UNIT,
    firstYearFrom: next,
    source: DEBT_PROFILE_SOURCE,
    license: DEBT_PROFILE_LICENSE,
    url: file.url,
    file: file.name,
    sheets: schedule.sheets,
    published: { capital: round(schedule.published.capital), interest: round(schedule.published.interest) },
    rows,
    groups: schedule.groups.map(({ key, label, parent }) => ({ key, label, parent })),
    groupRows,
  };
}

/** A link of the quarterly page to a workbook, with the cut-off day its name carries. */
export interface DebtWorkbookLink {
  url: string;
  name: string;
  /** `YYYY-MM-DD` from the file name. */
  cutoff: string;
}

/**
 * The workbooks linked from the quarterly page, oldest first, one per cut-off
 * day. Links are rewritten to `www.argentina.gob.ar`: the page sometimes
 * writes the host `back.argentina.gob.ar`, which refuses automated requests.
 */
export function debtWorkbookLinks(html: string): DebtWorkbookLink[] {
  const found = new Map<string, DebtWorkbookLink>();
  const pattern = /(?:https?:\/\/(?:back|www)\.argentina\.gob\.ar)?(\/sites\/default\/files\/(?:[^"'\s<>/]+\/)*(deuda_publica_(\d{2})-(\d{2})-(\d{4})[^"'\s<>/]*\.xlsx))/gi;
  for (const match of html.matchAll(pattern)) {
    const cutoff = isoDay(Number(match[3]), Number(match[4]), Number(match[5]));
    if (!cutoff || found.has(cutoff)) continue;
    found.set(cutoff, { url: `https://www.argentina.gob.ar${match[1]}`, name: match[2]!, cutoff });
  }
  return [...found.values()].sort((a, b) => a.cutoff.localeCompare(b.cutoff));
}
