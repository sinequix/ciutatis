/**
 * The maturity schedule of the Central Administration's performing debt, as
 * the Secretaría de Finanzas publishes it in the quarterly workbook
 * (`deuda_publica_DD-MM-YYYY.xlsx`): what falls due each year, in capital and
 * in interest. `debt-profile.json` at the package root holds the schedule of
 * the latest workbook; `pnpm debt-profile` rebuilds it from the copy of that
 * workbook kept in the raw store.
 *
 * Shape of the file:
 *
 *   {
 *     asOf: "2026-06-30",            the stock and the exchange rates are of this day
 *     unit: "millones de USD",       every amount below
 *     firstYearFrom: "2026-07-01",   the first year holds only what falls due after `asOf`
 *     source, license, url, file,    who publishes it, under which licence, and the workbook read
 *     sheets: { capital: "A.3.7", interest: "A.3.8" },
 *     published: { capital, interest },   the workbook's own grand totals, to check the rows against
 *     rows: [{ year, yearTo?, currency, capital, interest }],
 *     groups: [{ key, label, parent }],
 *     groupRows: [{ year, yearTo?, group, capital, interest }]
 *   }
 *
 * `rows` splits every year three ways by currency, and the three add up to the
 * year's total: "pesos" (pesos not adjusted by CER), "pesos-cer" (pesos
 * adjusted by CER) and "extranjera" (foreign currency). The last bucket of the
 * workbook is a span of years, not a year: it carries `yearTo`.
 *
 * `groupRows` splits the same totals by instrument, as the sheets do. A group
 * whose `parent` is null is a top-level group, and the top-level groups add up
 * to the year's total. A group with a parent is a part of it that the sheet
 * also prints (the FMI inside the international organisations, for example),
 * so adding a group to its parent counts it twice.
 *
 * This file imports nothing from Node, because the package index is bundled
 * for the browser.
 */

export type DebtProfileCurrency = "pesos" | "pesos-cer" | "extranjera";

export const DEBT_PROFILE_CURRENCIES: DebtProfileCurrency[] = ["pesos", "pesos-cer", "extranjera"];

export const DEBT_PROFILE_UNIT = "millones de USD";

export interface DebtProfileRow {
  year: number;
  /** Only on a bucket that spans several years: the last year it covers. */
  yearTo?: number;
  currency: DebtProfileCurrency;
  capital: number;
  interest: number;
}

export interface DebtProfileGroup {
  key: string;
  /** The name of the group in Spanish, as the panel shows it. */
  label: string;
  /** The group this one is a part of, or null for a top-level group. */
  parent: string | null;
}

export interface DebtProfileGroupRow {
  year: number;
  yearTo?: number;
  group: string;
  capital: number;
  interest: number;
}

export interface DebtProfile {
  asOf: string;
  unit: string;
  firstYearFrom: string;
  source: string;
  license: string;
  url: string;
  file: string;
  sheets: { capital: string; interest: string };
  published: { capital: number; interest: number };
  rows: DebtProfileRow[];
  groups: DebtProfileGroup[];
  groupRows: DebtProfileGroupRow[];
}

/** What falls due in one year, or in one span of years. */
export interface DebtProfileYear {
  year: number;
  yearTo?: number;
  capital: number;
  interest: number;
  /** Capital plus interest. */
  total: number;
}

export const DEBT_PROFILE_SOURCE = "Secretaría de Finanzas, Ministerio de Economía. Datos trimestrales de la deuda.";
export const DEBT_PROFILE_LICENSE = "Creative Commons Atribución 4.0 Internacional (pie de argentina.gob.ar)";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === "object" && !Array.isArray(value);
}

function amount(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`debt profile: ${what} is not a number`);
  return value;
}

function text(value: unknown, what: string): string {
  if (typeof value !== "string" || value === "") throw new Error(`debt profile: ${what} is missing`);
  return value;
}

function span(record: Record<string, unknown>, what: string): { year: number; yearTo?: number } {
  const year = amount(record.year, `${what}.year`);
  if (record.yearTo == null) return { year };
  const yearTo = amount(record.yearTo, `${what}.yearTo`);
  if (yearTo <= year) throw new Error(`debt profile: ${what}.yearTo is not after its year`);
  return { year, yearTo };
}

/** Checks a parsed `debt-profile.json` and returns it typed. Throws on a file of another shape. */
export function readDebtProfile(value: unknown): DebtProfile {
  if (!isRecord(value)) throw new Error("debt profile: the file is not an object");
  const sheets = isRecord(value.sheets) ? value.sheets : {};
  const published = isRecord(value.published) ? value.published : {};
  if (!Array.isArray(value.rows) || value.rows.length === 0) throw new Error("debt profile: the file has no rows");
  const rows = value.rows.map((item: unknown, position): DebtProfileRow => {
    if (!isRecord(item)) throw new Error(`debt profile: rows[${position}] is not an object`);
    const currency = item.currency;
    if (!DEBT_PROFILE_CURRENCIES.includes(currency as DebtProfileCurrency)) {
      throw new Error(`debt profile: rows[${position}].currency is not one of ${DEBT_PROFILE_CURRENCIES.join(", ")}`);
    }
    return {
      ...span(item, `rows[${position}]`),
      currency: currency as DebtProfileCurrency,
      capital: amount(item.capital, `rows[${position}].capital`),
      interest: amount(item.interest, `rows[${position}].interest`),
    };
  });
  const groups = (Array.isArray(value.groups) ? value.groups : []).map((item: unknown, position): DebtProfileGroup => {
    if (!isRecord(item)) throw new Error(`debt profile: groups[${position}] is not an object`);
    return {
      key: text(item.key, `groups[${position}].key`),
      label: text(item.label, `groups[${position}].label`),
      parent: item.parent == null ? null : text(item.parent, `groups[${position}].parent`),
    };
  });
  const known = new Set(groups.map((group) => group.key));
  for (const group of groups) {
    if (group.parent != null && !known.has(group.parent)) throw new Error(`debt profile: the group ${group.key} names a parent that is not in the file`);
  }
  const groupRows = (Array.isArray(value.groupRows) ? value.groupRows : []).map((item: unknown, position): DebtProfileGroupRow => {
    if (!isRecord(item)) throw new Error(`debt profile: groupRows[${position}] is not an object`);
    const group = text(item.group, `groupRows[${position}].group`);
    if (!known.has(group)) throw new Error(`debt profile: groupRows[${position}] names a group that is not in the file`);
    return {
      ...span(item, `groupRows[${position}]`),
      group,
      capital: amount(item.capital, `groupRows[${position}].capital`),
      interest: amount(item.interest, `groupRows[${position}].interest`),
    };
  });
  const asOf = text(value.asOf, "asOf");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new Error("debt profile: asOf is not a day");
  return {
    asOf,
    unit: text(value.unit, "unit"),
    firstYearFrom: text(value.firstYearFrom, "firstYearFrom"),
    source: text(value.source, "source"),
    license: text(value.license, "license"),
    url: text(value.url, "url"),
    file: text(value.file, "file"),
    sheets: { capital: text(sheets.capital, "sheets.capital"), interest: text(sheets.interest, "sheets.interest") },
    published: { capital: amount(published.capital, "published.capital"), interest: amount(published.interest, "published.interest") },
    rows,
    groups,
    groupRows,
  };
}

/**
 * Capital, interest and their sum for every year of the schedule, oldest
 * first. With `currency`, only that part of each year. The last entry is the
 * span of years the workbook does not break down, and carries `yearTo`.
 */
export function debtProfileTotals(profile: DebtProfile, currency?: DebtProfileCurrency): DebtProfileYear[] {
  const years = new Map<number, DebtProfileYear>();
  for (const row of profile.rows) {
    if (currency && row.currency !== currency) continue;
    let entry = years.get(row.year);
    if (!entry) {
      entry = { year: row.year, ...(row.yearTo == null ? {} : { yearTo: row.yearTo }), capital: 0, interest: 0, total: 0 };
      years.set(row.year, entry);
    }
    entry.capital += row.capital;
    entry.interest += row.interest;
    entry.total = entry.capital + entry.interest;
  }
  return [...years.values()].sort((a, b) => a.year - b.year);
}

/**
 * The same totals for one instrument group. Top-level groups (`parent` null)
 * add up to `debtProfileTotals`; a group with a parent is already counted in it.
 */
export function debtProfileGroupTotals(profile: DebtProfile, group: string): DebtProfileYear[] {
  return profile.groupRows
    .filter((row) => row.group === group)
    .map((row) => ({
      year: row.year,
      ...(row.yearTo == null ? {} : { yearTo: row.yearTo }),
      capital: row.capital,
      interest: row.interest,
      total: row.capital + row.interest,
    }))
    .sort((a, b) => a.year - b.year);
}
