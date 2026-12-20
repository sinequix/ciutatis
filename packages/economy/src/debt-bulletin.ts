import { excelDate } from "./auctions.js";
import type { Observation } from "./types.js";
import type { Cell, Sheet } from "./xlsx.js";

/**
 * Parser for the monthly public-debt bulletin of the Secretaría de Finanzas
 * (sheets A.1 to A.5). Every sheet has the same shape: labels in column B, one
 * column per month, and on most sheets a final "en %" column.
 *
 * Rows are found by their label, never by their position, because the bulletin
 * gains rows between editions. Labels repeat inside a sheet (for example
 * "- Moneda nacional" under the bonds and again under the bills), so a wanted
 * row may carry a path of parent labels: each step is the first row with that
 * label below the previous step. This file imports nothing from Node, because
 * the package index is bundled for the browser.
 */

/** One row to read. `path` ends with the label of the row itself and starts with the outermost parent that disambiguates it. */
export interface DebtRowSpec {
  seriesId: string;
  sheet: string;
  path: string[];
}

/** Separates the parts of a row address stored in a catalog `sourceKey`: `A.1|PARENT>LABEL`. */
const KEY_SHEET_SEPARATOR = "|";
const KEY_PATH_SEPARATOR = ">";

export function debtRowKey(sheet: string, path: string[]): string {
  return `${sheet}${KEY_SHEET_SEPARATOR}${path.join(KEY_PATH_SEPARATOR)}`;
}

export function debtRowFromKey(seriesId: string, key: string): DebtRowSpec {
  const cut = key.indexOf(KEY_SHEET_SEPARATOR);
  if (cut < 0) throw new Error(`${seriesId}: the source key "${key}" is not a debt bulletin row address`);
  return { seriesId, sheet: key.slice(0, cut), path: key.slice(cut + 1).split(KEY_PATH_SEPARATOR) };
}

/** Column that holds the row labels. Column A holds only section tags on some sheets. */
const LABEL_COLUMN = 1;
/** Fewest month columns a row must have to be taken for the header. */
const MIN_HEADER_MONTHS = 12;

const MONTHS: Record<string, string> = {
  ene: "01",
  feb: "02",
  mar: "03",
  abr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  ago: "08",
  sep: "09",
  set: "09",
  oct: "10",
  nov: "11",
  dic: "12",
};

/** Lower case, no accents, single spaces, and without a trailing footnote mark such as "(1)" or "(*)". */
function normalise(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(?:\s*\((?:\d+|\*+)\))+$/, "")
    .trim();
}

/**
 * The month of a header cell as `YYYY-MM-01`, or null when the cell is not a month.
 * Final months are text such as "oct-26 (*)"; the earlier ones are Excel serial dates.
 */
function headerMonth(cell: Cell | undefined): string | null {
  if (typeof cell === "number") {
    if (cell < 30000 || cell > 80000) return null;
    return `${excelDate(cell).slice(0, 7)}-01`;
  }
  if (typeof cell !== "string") return null;
  const match = /^([a-z]{3})\.?[-/ ](\d{2}|\d{4})\b/.exec(normalise(cell));
  const month = match ? MONTHS[match[1]!] : undefined;
  if (!match || !month) return null;
  const year = match[2]!.length === 2 ? `20${match[2]}` : match[2]!;
  return `${year}-${month}-01`;
}

function findHeader(sheet: Sheet): { index: number; months: Map<number, string> } {
  for (let index = 0; index < sheet.rows.length; index += 1) {
    const row = sheet.rows[index] ?? [];
    const months = new Map<number, string>();
    for (let column = LABEL_COLUMN + 1; column < row.length; column += 1) {
      const period = headerMonth(row[column]);
      if (period) months.set(column, period);
    }
    if (months.size >= MIN_HEADER_MONTHS) {
      if (new Set(months.values()).size !== months.size) throw new Error(`sheet ${sheet.name}: the header repeats a month`);
      return { index, months };
    }
  }
  throw new Error(`sheet ${sheet.name}: no header row with month columns`);
}

function labelOf(row: Cell[] | undefined): string {
  const cell = row?.[LABEL_COLUMN];
  return typeof cell === "string" ? normalise(cell) : "";
}

/** Index of the row a spec points at. Throws when no row matches, or when a bare label matches twice. */
function locate(sheet: Sheet, header: number, spec: DebtRowSpec): number {
  const steps = spec.path.map(normalise);
  let from = header + 1;
  let found = -1;
  for (const step of steps) {
    found = -1;
    for (let index = from; index < sheet.rows.length; index += 1) {
      if (labelOf(sheet.rows[index]) === step) {
        found = index;
        break;
      }
    }
    if (found < 0) {
      throw new Error(`${spec.seriesId}: sheet ${sheet.name} has no row "${step}"${steps.length > 1 ? ` below ${spec.path.join(" > ")}` : ""}`);
    }
    from = found + 1;
  }
  if (steps.length === 1) {
    for (let index = found + 1; index < sheet.rows.length; index += 1) {
      if (labelOf(sheet.rows[index]) === steps[0]) {
        throw new Error(`${spec.seriesId}: the label "${steps[0]}" appears more than once on sheet ${sheet.name}; give a parent label in the path`);
      }
    }
  }
  return found;
}

/**
 * Reads the wanted rows of the bulletin as monthly observations dated the first
 * of the month. The "en %" column and cells that are not numbers are skipped.
 */
export function parseDebtBulletin(sheets: Sheet[], wanted: DebtRowSpec[], vintage: string): Observation[] {
  const result: Observation[] = [];
  const headers = new Map<string, ReturnType<typeof findHeader>>();
  for (const spec of wanted) {
    const sheet = sheets.find((item) => item.name.trim().toLowerCase() === spec.sheet.toLowerCase());
    if (!sheet) throw new Error(`${spec.seriesId}: the file has no sheet named ${spec.sheet}`);
    let header = headers.get(sheet.name);
    if (!header) {
      header = findHeader(sheet);
      headers.set(sheet.name, header);
    }
    const row = sheet.rows[locate(sheet, header.index, spec)] ?? [];
    for (const [column, period] of header.months) {
      const value = row[column];
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      result.push({ seriesId: spec.seriesId, period, vintage, value });
    }
  }
  return result;
}
