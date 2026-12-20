import type { Cell, Sheet } from "./xlsx.js";

/**
 * Debt placements from the Treasury's yearly "Colocaciones de deuda" workbooks.
 * Each row is one instrument settled on one date. The files carry no auction
 * date, so `settled` is the only date a placement has.
 */

export type AuctionSheet = "bonos" | "letras" | "intra" | "canje" | "conversion" | "otras";

export interface AuctionRecord {
  /** Settlement date, ISO. The files give no auction date. */
  settled: string;
  sheet: AuctionSheet;
  /** Instrument name as published, e.g. "LECAP/$/27-02-2026". */
  instrument: string;
  /** Text before the first "/" in the name, upper-cased and trimmed: LECAP, BONCAP, BONCER, LELINK, LETES, LEDES, ... */
  family: string;
  issued: string | null;
  matures: string | null;
  /** "Cupón/Ajuste de capital" as published. */
  coupon: string;
  /** "Moneda de Origen" as published: ARP, UCP (CER-adjusted pesos), USD, ... */
  currency: string;
  /** "Valor Nominal", in millions of the origin currency (unit deduced from a cross-check, not declared by the file). */
  nominal: number;
  /**
   * "Valor Efectivo". Null where the sheet has no such column. On the canje
   * block it holds "Valor Técnico Adjudicado" (2021 files call it "Valor Efectivo").
   */
  effective: number | null;
  /** "Precio de emisión c/1000". */
  price: number | null;
  /** "Vida Promedio" as published: years on the bond sheet, days on the bill sheets. */
  life: number | null;
  /** Conversions only: the instrument taken out and its nominal. */
  retired?: string;
  retiredNominal?: number;
  /** True when the instrument was issued before this settlement, so this placement reopens it. */
  reopening: boolean;
}

export interface AuctionFile {
  year: number;
  file: string;
  /** Cut-off date read from the file name when it has one, else null. */
  cutoff: string | null;
  rows: number;
}

/** Columnar so the JSON stays small. */
export interface AuctionDataset {
  version: 1;
  generatedAt: string;
  source: string;
  license: string;
  files: AuctionFile[];
  columns: string[];
  rows: Array<Array<string | number | boolean | null>>;
}

export const AUCTION_SOURCE = "Oficina Nacional de Crédito Público, Secretaría de Finanzas. Colocaciones de deuda.";
export const AUCTION_LICENSE = "Creative Commons Atribución 4.0 Internacional (pie de argentina.gob.ar)";
/** The first day the published placement files cover. A test holds the dataset to it. */
export const AUCTION_COVERAGE_FROM = "2021-01-01";

/**
 * `family` is not stored: it is the text before the first "/" of the name, so
 * the reader derives it again.
 */
const COLUMNS = [
  "settled",
  "sheet",
  "instrument",
  "issued",
  "matures",
  "coupon",
  "currency",
  "nominal",
  "effective",
  "price",
  "life",
  "retired",
  "retiredNominal",
  "reopening",
];

const SHEETS: readonly AuctionSheet[] = ["bonos", "letras", "intra", "canje", "conversion", "otras"];
const DAY_MS = 86_400_000;

/** Excel serial date to ISO. Serial 0 is 1899-12-30 for any date after February 1900. */
export function excelDate(serial: number): string {
  return new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * DAY_MS).toISOString().slice(0, 10);
}

/** Lower case, no accents, no `(*)` marks, single spaces, no space around "/". */
function normalise(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\(\*+\)/g, "")
    .replace(/\s+/g, " ")
    .replace(/ ?\/ ?/g, "/")
    .trim()
    .toLowerCase();
}

type Field =
  | "name"
  | "issued"
  | "matures"
  | "coupon"
  | "currency"
  | "settled"
  | "nominal"
  | "effective"
  | "price"
  | "life"
  | "retired"
  | "retiredNominal";

/** Maps a header cell to the field it holds, or null for columns we do not keep. */
function fieldOf(header: string): Field | null {
  const h = normalise(header);
  if (h.startsWith("nombre del instrumento")) return "name";
  if (h.startsWith("fecha de emision")) return "issued";
  if (h.startsWith("vencimiento")) return "matures";
  if (h.startsWith("cupon")) return "coupon";
  if (h.startsWith("moneda de origen")) return "currency";
  if (h.startsWith("fecha colocacion")) return "settled";
  if (h.startsWith("valor nominal")) return "nominal";
  if (h.startsWith("valor efectivo") || h.startsWith("valor tecnico adjudicado")) return "effective";
  if (h.startsWith("precio de emision")) return "price";
  if (h.startsWith("vida promedio")) return "life";
  if (h.startsWith("instrumento a dar de baja")) return "retired";
  if (h.startsWith("valor a dar de baja")) return "retiredNominal";
  return null;
}

function isRealDate(y: number, m: number, d: number): boolean {
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/**
 * A serial, or text written dd/mm/yyyy or dd-mm-yyyy, optionally followed by a
 * footnote mark such as the "(***)" the 2021 file puts on 31/12/2021.
 * Anything else is null.
 */
function toDate(cell: Cell | undefined): string | null {
  if (typeof cell === "number") return cell > 0 ? excelDate(cell) : null;
  if (typeof cell !== "string") return null;
  const m = /^\s*(\d{1,2})[/-](\d{1,2})[/-](\d{4})\s*(?:\(\*+\))?\s*$/.exec(cell);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return isRealDate(y, mo, d) ? `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null;
}

function toNumber(cell: Cell | undefined): number | null {
  return typeof cell === "number" && Number.isFinite(cell) ? cell : null;
}

function toText(cell: Cell | undefined): string {
  return typeof cell === "string" ? cell.trim() : typeof cell === "number" ? String(cell) : "";
}

function sheetKind(name: string): "bonos" | "letras" | "intra" | "otras" | "canjes" | null {
  const n = normalise(name).replace(/ /g, "");
  if (n === "bonos") return "bonos";
  if (n === "letras") return "letras";
  if (n === "letrasisp") return "intra";
  if (n === "otrasoperaciones") return "otras";
  if (n.startsWith("canjes")) return "canjes";
  return null;
}

function familyOf(instrument: string): string {
  const slash = instrument.indexOf("/");
  return (slash < 0 ? instrument : instrument.slice(0, slash)).trim().toUpperCase();
}

/** Reads every placement row of the five data sheets of one yearly workbook. */
export function parseColocaciones(sheets: Sheet[], _year: number): AuctionRecord[] {
  const out: AuctionRecord[] = [];
  for (const sheet of sheets) {
    const kind = sheetKind(sheet.name);
    if (!kind) continue;
    let block: AuctionSheet = kind === "canjes" ? "canje" : kind;
    let columns: Map<number, Field> | null = null;
    for (const row of sheet.rows) {
      const first = normalise(toText(row[0]));
      if (kind === "canjes" && (first === "canje" || first === "conversiones")) {
        block = first === "canje" ? "canje" : "conversion";
        columns = null;
        continue;
      }
      if (first.startsWith("nombre del instrumento")) {
        columns = new Map();
        row.forEach((cell, index) => {
          const field = typeof cell === "string" ? fieldOf(cell) : null;
          if (field && ![...columns!.values()].includes(field)) columns!.set(index, field);
        });
        if (kind === "canjes" && [...columns.values()].includes("retired")) block = "conversion";
        continue;
      }
      if (!columns) continue;
      const cell = (field: Field): Cell | undefined => {
        for (const [index, f] of columns!) if (f === field) return row[index];
        return undefined;
      };
      const instrument = toText(cell("name"));
      if (!instrument || instrument.startsWith("(")) continue;
      const settled = toDate(cell("settled"));
      const nominal = toNumber(cell("nominal"));
      const looksLikeData = instrument.includes("/") || (settled !== null && nominal !== null);
      if (!looksLikeData || settled === null || nominal === null) continue;
      const issued = toDate(cell("issued"));
      const record: AuctionRecord = {
        settled,
        sheet: block,
        instrument,
        family: familyOf(instrument),
        issued,
        matures: toDate(cell("matures")),
        coupon: toText(cell("coupon")),
        currency: toText(cell("currency")),
        nominal,
        effective: block === "conversion" ? null : toNumber(cell("effective")),
        price: block === "conversion" ? null : toNumber(cell("price")),
        life: toNumber(cell("life")),
        reopening: issued !== null && issued < settled,
      };
      if (block === "conversion") {
        const retired = toText(cell("retired"));
        const retiredNominal = toNumber(cell("retiredNominal"));
        if (retired) record.retired = retired;
        if (retiredNominal !== null) record.retiredNominal = retiredNominal;
      }
      out.push(record);
    }
  }
  return out;
}

/** Ten significant digits drop binary float noise such as 1202.4000000000001 and nothing published. */
function round(value: number | null): number | null {
  return value === null ? null : Number(value.toPrecision(10));
}

export function packAuctions(records: AuctionRecord[], files: AuctionFile[], generatedAt: string): AuctionDataset {
  return {
    version: 1,
    generatedAt,
    source: AUCTION_SOURCE,
    license: AUCTION_LICENSE,
    files,
    columns: [...COLUMNS],
    rows: records.map((r) => [
      r.settled,
      r.sheet,
      r.instrument,
      r.issued,
      r.matures,
      r.coupon,
      r.currency,
      round(r.nominal),
      round(r.effective),
      round(r.price),
      round(r.life),
      r.retired ?? null,
      round(r.retiredNominal ?? null),
      r.reopening,
    ]),
  };
}

function fail(message: string): never {
  throw new Error(`Invalid auctions dataset: ${message}`);
}

const isText = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Validates the shape of a parsed `auctions.json` and expands it into records. Throws on a bad file. */
export function readAuctions(dataset: unknown): AuctionRecord[] {
  if (typeof dataset !== "object" || dataset === null) fail("not an object");
  const d = dataset as Partial<AuctionDataset>;
  if (d.version !== 1) fail(`unsupported version ${String(d.version)}`);
  if (!Array.isArray(d.columns) || d.columns.length !== COLUMNS.length || d.columns.some((c, i) => c !== COLUMNS[i])) {
    fail("unexpected columns");
  }
  if (!Array.isArray(d.rows)) fail("rows is not an array");
  const out: AuctionRecord[] = [];
  d.rows.forEach((row, n) => {
    if (!Array.isArray(row) || row.length !== COLUMNS.length) fail(`row ${n} has the wrong length`);
    const [settled, sheet, instrument, issued, matures, coupon, currency, nominal, effective, price, life, retired, retiredNominal, reopening] = row;
    if (!isText(settled) || !/^\d{4}-\d{2}-\d{2}$/.test(settled)) fail(`row ${n} has a bad settlement date`);
    if (!isText(sheet) || !SHEETS.includes(sheet as AuctionSheet)) fail(`row ${n} has a bad sheet`);
    if (!isText(instrument) || instrument === "") fail(`row ${n} has no instrument`);
    if ((issued !== null && !isText(issued)) || (matures !== null && !isText(matures))) fail(`row ${n} has a bad date`);
    if (!isText(coupon) || !isText(currency)) fail(`row ${n} has bad text columns`);
    if (!isNum(nominal)) fail(`row ${n} has a bad nominal`);
    for (const v of [effective, price, life, retiredNominal]) if (v !== null && !isNum(v)) fail(`row ${n} has a bad number`);
    if (retired !== null && !isText(retired)) fail(`row ${n} has a bad retired instrument`);
    if (typeof reopening !== "boolean") fail(`row ${n} has a bad reopening flag`);
    const record: AuctionRecord = {
      settled,
      sheet: sheet as AuctionSheet,
      instrument,
      family: familyOf(instrument),
      issued: issued as string | null,
      matures: matures as string | null,
      coupon,
      currency,
      nominal,
      effective: effective as number | null,
      price: price as number | null,
      life: life as number | null,
      reopening,
    };
    if (retired !== null) record.retired = retired as string;
    if (retiredNominal !== null) record.retiredNominal = retiredNominal as number;
    out.push(record);
  });
  return out;
}
