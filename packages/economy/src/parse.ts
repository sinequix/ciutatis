import type { Observation, SeriesMeta } from "./types.js";
import { seriesById } from "./catalog.js";

interface BcraDetailBody {
  results?: Array<{ detalle?: Array<{ fecha?: string; valor?: number | null }> }>;
}

interface BcraFxBody {
  results?: Array<{
    fecha?: string;
    detalle?: Array<{ codigoMoneda?: string; tipoCotizacion?: number | null }>;
  }>;
}

interface DatosGobArBody {
  data?: Array<[string, number | null]>;
}

interface ImfBody {
  values?: Record<string, Record<string, Record<string, number | null>>>;
}

interface WorldBankRow {
  date?: string;
  value?: number | null;
}

function observation(seriesId: string, period: string, vintage: string, value: number): Observation | null {
  if (!Number.isFinite(value)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(period)) return null;
  return { seriesId, period, vintage, value };
}

export function parseBcraDetail(seriesId: string, body: BcraDetailBody, vintage: string): Observation[] {
  const rows: Observation[] = [];
  for (const item of body.results ?? []) {
    for (const point of item.detalle ?? []) {
      if (!point.fecha || point.valor == null) continue;
      const row = observation(seriesId, point.fecha, vintage, point.valor);
      if (row) rows.push(row);
    }
  }
  return rows;
}

export function parseBcraFx(body: BcraFxBody, vintage: string): Observation[] {
  const rows: Observation[] = [];
  for (const day of body.results ?? []) {
    if (!day.fecha) continue;
    for (const item of day.detalle ?? []) {
      if (item.codigoMoneda !== "USD" || item.tipoCotizacion == null) continue;
      const row = observation("bcra.cambiarias.USD", day.fecha, vintage, item.tipoCotizacion);
      if (row) rows.push(row);
    }
  }
  return rows;
}

export function parseDatosGobAr(seriesId: string, body: DatosGobArBody, vintage: string): Observation[] {
  const rows: Observation[] = [];
  for (const pair of body.data ?? []) {
    const [period, value] = pair;
    if (value == null) continue;
    const row = observation(seriesId, period, vintage, value);
    if (row) rows.push(row);
  }
  return rows;
}

export function parseImfGrowth(body: ImfBody, vintage: string): Observation[] {
  const byCountry = body.values?.NGDP_RPCH ?? {};
  const argentina = byCountry.ARG ?? {};
  const rows: Observation[] = [];
  for (const [year, value] of Object.entries(argentina)) {
    if (!/^\d{4}$/.test(year) || value == null) continue;
    const row = observation("imf.NGDP_RPCH.ARG", `${year}-01-01`, vintage, value);
    if (row) rows.push(row);
  }
  return rows;
}

/** One annual World Bank indicator. The series id is the caller's, so one parser reads every indicator. */
export function parseWorldBank(seriesId: string, body: unknown, vintage: string): Observation[] {
  if (!Array.isArray(body) || !Array.isArray(body[1])) return [];
  const rows: Observation[] = [];
  for (const item of body[1] as WorldBankRow[]) {
    if (!item.date || item.value == null || !/^\d{4}$/.test(item.date)) continue;
    const row = observation(seriesId, `${item.date}-01-01`, vintage, item.value);
    if (row) rows.push(row);
  }
  return rows;
}

/**
 * One monthly indicator of the World Bank's Global Economic Monitor. A period reads "2026M08".
 * Annual and quarterly rows of the same answer are skipped.
 */
export function parseWorldBankMonthly(seriesId: string, body: unknown, vintage: string): Observation[] {
  if (!Array.isArray(body) || !Array.isArray(body[1])) return [];
  const rows: Observation[] = [];
  for (const item of body[1] as WorldBankRow[]) {
    const match = /^(\d{4})M(\d{2})$/.exec(item.date ?? "");
    if (!match || item.value == null || Number(match[2]) < 1 || Number(match[2]) > 12) continue;
    const row = observation(seriesId, `${match[1]}-${match[2]}-01`, vintage, item.value);
    if (row) rows.push(row);
  }
  return rows;
}

interface RelayedRow {
  fecha?: string;
  /** Selling price of a dollar quote. */
  venta?: number | null;
  /** Level of an index, such as country risk. */
  valor?: number | null;
}

/**
 * One ArgentinaDatos list. A dollar quote row carries `compra` and `venta` and
 * the catalog stores `venta`; an index row carries `valor`. A day that appears
 * twice keeps its last row.
 */
export function parseArgentinaDatos(seriesId: string, body: unknown, vintage: string): Observation[] {
  if (!Array.isArray(body)) return [];
  const byPeriod = new Map<string, Observation>();
  for (const item of body as RelayedRow[]) {
    const value = item?.venta ?? item?.valor;
    if (!item?.fecha || value == null || value <= 0) continue;
    const row = observation(seriesId, item.fecha, vintage, value);
    if (row) byPeriod.set(row.period, row);
  }
  return [...byPeriod.values()].sort((a, b) => a.period.localeCompare(b.period));
}

/**
 * Daily closing prices relayed by data912: rows of `{date, o, h, l, c, v}`.
 * An unknown ticker answers HTTP 200 with an `Error` object, which must not
 * read as an empty history.
 */
export function parseData912(seriesId: string, body: unknown, vintage: string): Observation[] {
  if (!Array.isArray(body)) {
    const reason = (body as { Error?: unknown } | null)?.Error;
    throw new Error(typeof reason === "string" ? reason : "not a list of sessions");
  }
  const byPeriod = new Map<string, Observation>();
  for (const item of body as Array<{ date?: string; c?: number | null }>) {
    if (!item?.date || item.c == null || !(item.c > 0)) continue;
    const row = observation(seriesId, item.date.slice(0, 10), vintage, item.c);
    if (row) byPeriod.set(row.period, row);
  }
  return [...byPeriod.values()].sort((a, b) => a.period.localeCompare(b.period));
}

/**
 * The "Monthly Prices" sheet of the World Bank commodity file. The row that
 * holds the name "Crude oil, Brent" gives each column its series, and every
 * later row whose first cell is a period such as `1960M01` is a month. A cell
 * with no price holds an ellipsis, and is skipped.
 */
export function parseCommoditySheet(
  rows: Array<Array<string | number | null>>,
  wanted: Map<string, string>,
  vintage: string,
): Observation[] {
  const clean = (cell: unknown) => (typeof cell === "string" ? cell.replace(/\*/g, "").trim().toLowerCase() : "");
  const header = rows.findIndex((row) => row.some((cell) => clean(cell) === "crude oil, brent"));
  if (header < 0) throw new Error("the sheet has no header row with the commodity names");
  const columns = new Map<number, string>();
  (rows[header] ?? []).forEach((cell, position) => {
    const seriesId = wanted.get(clean(cell));
    if (seriesId) columns.set(position, seriesId);
  });
  const missing = [...wanted.entries()].filter(([, id]) => ![...columns.values()].includes(id)).map(([name]) => name);
  if (missing.length > 0) throw new Error(`the sheet has no column named ${missing.join(", ")}`);
  const result: Observation[] = [];
  for (const row of rows.slice(header + 1)) {
    const period = typeof row[0] === "string" ? /^(\d{4})M(\d{2})$/.exec(row[0].trim()) : null;
    if (!period) continue;
    for (const [position, seriesId] of columns) {
      const value = row[position];
      if (typeof value !== "number") continue;
      const item = observation(seriesId, `${period[1]}-${period[2]}-01`, vintage, value);
      if (item) result.push(item);
    }
  }
  return result;
}

export function parseWorldBankGrowth(body: unknown, vintage: string): Observation[] {
  return parseWorldBank("wb.NY.GDP.MKTP.KD.ZG.ARG", body, vintage);
}

export interface BondExtract {
  series: SeriesMeta[];
  observations: Observation[];
}

const BOND_FIELDS = [
  { suffix: "cotizacion", title: "Cotización", unit: "precio" },
  { suffix: "yield", title: "Yield", unit: "yield" },
  { suffix: "ppv_en_anios", title: "Plazo", unit: "años" },
] as const;

/**
 * SSPM dataset 179 is a wide CSV: indice_tiempo plus ticker_field columns.
 * Empty cells are skipped. Tickers are taken from the header, not from a request string.
 */
export function parseBondCsv(csv: string, vintage: string, options?: { from?: string; maxTickers?: number }): BondExtract {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const header = lines[0]?.split(",") ?? [];
  const timeIndex = header.indexOf("indice_tiempo");
  if (timeIndex < 0) return { series: [], observations: [] };

  const tickers = new Map<string, { field: (typeof BOND_FIELDS)[number]; column: number }[]>();
  for (let column = 0; column < header.length; column += 1) {
    const name = header[column] ?? "";
    const field = BOND_FIELDS.find((item) => name.endsWith(`_${item.suffix}`));
    if (!field) continue;
    const ticker = name.slice(0, name.length - field.suffix.length - 1);
    if (!/^[a-z0-9]+$/i.test(ticker)) continue;
    const list = tickers.get(ticker) ?? [];
    list.push({ field, column });
    tickers.set(ticker, list);
  }

  const from = options?.from;
  const scored: Array<{ ticker: string; last: string; rows: Observation[]; series: SeriesMeta[] }> = [];
  for (const [ticker, columns] of tickers) {
    const series: SeriesMeta[] = [];
    const rows: Observation[] = [];
    let last = "";
    for (const column of columns) {
      const seriesId = `sspm.179.${ticker.toLowerCase()}.${column.field.suffix}`;
      const meta = bondSeries(seriesId, ticker, column.field.title, column.field.unit);
      series.push(meta);
      for (const line of lines.slice(1)) {
        const cells = line.split(",");
        const period = cells[timeIndex] ?? "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(period)) continue;
        if (from && period < from) continue;
        const raw = cells[column.column];
        if (raw == null || raw.trim() === "") continue;
        const value = Number(raw);
        const row = observation(seriesId, period, vintage, value);
        if (!row) continue;
        rows.push(row);
        if (period > last) last = period;
      }
    }
    if (rows.length > 0) scored.push({ ticker, last, rows, series });
  }

  scored.sort((a, b) => b.last.localeCompare(a.last) || a.ticker.localeCompare(b.ticker));
  const kept = scored.slice(0, options?.maxTickers ?? 8);
  return {
    series: kept.flatMap((item) => item.series),
    observations: kept.flatMap((item) => item.rows),
  };
}

function bondSeries(id: string, ticker: string, title: string, unit: string): SeriesMeta {
  const template = seriesById("sspm.174.1_RRVAS_IDOS_0_0_36");
  return {
    id,
    sourceId: "sspm-bond-csv",
    sourceKey: `${ticker}.${title}`,
    title: `${ticker.toUpperCase()} ${title}`,
    unit,
    frequency: "D",
    formula: `Column of SSPM dataset 179 for ticker ${ticker}.`,
    methodology: "Price, yield, or years-to-maturity as published. This file does not include AL30 or GD30.",
    group: "debt",
    role: "published",
    license: template?.license ?? "Creative Commons Attribution 4.0",
    publisher: template?.publisher ?? "Subsecretaría de Programación Macroeconómica",
    termsUrl: "https://datos.gob.ar/dataset/sspm-titulos-publicos-deuda",
    datasetUrl: "https://infra.datos.gob.ar/catalog/sspm/dataset/179/distribution/179.1/download/titulos-publicos.csv",
  };
}
