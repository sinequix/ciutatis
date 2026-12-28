import type { Observation } from "./types.js";
import { addDays } from "./validate.js";

/**
 * Parsers for the daily market series of the US Treasury, the New York Fed,
 * the Federal Reserve Board, the ECB and the Banco Central do Brasil, and the
 * calculated index of the leader panel. Pure functions: no network, no Node.
 */

function observation(seriesId: string, period: string, vintage: string, value: number): Observation | null {
  if (!Number.isFinite(value)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(period)) return null;
  return { seriesId, period, vintage, value };
}

/** A number written as text, or null for an empty cell, `ND`, `NA`, `N/A` and anything else that is not a number. */
function cellNumber(cell: string | undefined): number | null {
  const text = (cell ?? "").trim();
  if (text === "" || !/^-?\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}

/** One CSV line split at commas outside quotes. The files read here have no line breaks inside a quoted cell. */
export function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index] ?? "";
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else current += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      cells.push(current);
      current = "";
    } else current += char;
  }
  cells.push(current);
  return cells;
}

function csvLines(csv: string): string[][] {
  return csv
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .map(splitCsvLine);
}

/**
 * Consecutive windows of at most `spanDays` days that cover `from` to `to`, both
 * included, with no gap and no overlap. A source that caps the length of a query
 * is read one window at a time.
 */
export function dayWindows(from: string, to: string, spanDays: number): Array<{ from: string; to: string }> {
  if (!(spanDays >= 1)) throw new Error("a window needs at least one day");
  const windows: Array<{ from: string; to: string }> = [];
  let cursor = from;
  while (cursor <= to) {
    const end = addDays(cursor, spanDays - 1);
    const until = end < to ? end : to;
    windows.push({ from: cursor, to: until });
    cursor = addDays(until, 1);
  }
  return windows;
}

/** "2026-12-19" as "19/12/2026", the form the BCB asks for. */
export function brazilDate(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/** "2026-12-19" as "12/19/2026", the form the Federal Reserve data download asks for. */
export function usDate(iso: string): string {
  return `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
}

/**
 * One year of the Treasury par yield curve. The file lists the newest day
 * first and names each maturity in a column such as "2 Yr". `columns` maps a
 * series id to its column. A year whose file has no such column gives no rows
 * for that series, and an empty cell is skipped.
 */
export function parseTreasuryCsv(csv: string, columns: Record<string, string>, vintage: string): Observation[] {
  const lines = csvLines(csv);
  const header = lines[0]?.map((cell) => cell.trim()) ?? [];
  const dateColumn = header.indexOf("Date");
  if (dateColumn < 0) throw new Error("the Treasury file has no Date column");
  const wanted = Object.entries(columns)
    .map(([seriesId, name]) => ({ seriesId, position: header.indexOf(name) }))
    .filter((item) => item.position >= 0);
  const rows: Observation[] = [];
  for (const cells of lines.slice(1)) {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((cells[dateColumn] ?? "").trim());
    if (!match) continue;
    const period = `${match[3]}-${match[1]}-${match[2]}`;
    for (const item of wanted) {
      const value = cellNumber(cells[item.position]);
      const row = value == null ? null : observation(item.seriesId, period, vintage, value);
      if (row) rows.push(row);
    }
  }
  return rows.sort((a, b) => a.period.localeCompare(b.period) || a.seriesId.localeCompare(b.seriesId));
}

/**
 * The history a chart of the open BYMADATA site asks for: `s` says whether there is data, `t` holds each session as seconds
 * since 1970 and `c` its close. A session is filed under its day in Buenos Aires, three hours behind UTC all year.
 */
export function parseBymaHistory(seriesId: string, body: unknown, vintage: string): Observation[] {
  const answer = body as { s?: unknown; t?: unknown; c?: unknown } | null;
  if (answer?.s === "no_data") return [];
  if (answer?.s !== "ok" || !Array.isArray(answer.t) || !Array.isArray(answer.c) || answer.t.length !== answer.c.length) {
    throw new Error("the BYMA answer is not a history of sessions and closes");
  }
  const byPeriod = new Map<string, Observation>();
  answer.t.forEach((seconds, at) => {
    const close = (answer.c as unknown[])[at];
    if (typeof seconds !== "number" || typeof close !== "number" || !Number.isFinite(seconds) || close <= 0) return;
    const period = new Date((seconds - 3 * 3600) * 1000).toISOString().slice(0, 10);
    const row = observation(seriesId, period, vintage, close);
    if (row) byPeriod.set(row.period, row);
  });
  return [...byPeriod.values()].sort((a, b) => a.period.localeCompare(b.period));
}

/**
 * Joins an index that stopped to the one that took its place. The earlier one is rescaled so that its last close equals
 * `base`, the level the later one is taken to have had that day; the later one is kept as published. Without both there is
 * nothing to join.
 */
export function spliceIndex(seriesId: string, earlier: Observation[], later: Observation[], base: number, vintage: string): Observation[] {
  const before = [...earlier].sort((a, b) => a.period.localeCompare(b.period));
  const after = [...later].sort((a, b) => a.period.localeCompare(b.period));
  const last = before[before.length - 1];
  const first = after[0];
  if (!last || !first || !(last.value > 0) || last.period >= first.period) return [];
  // Divided first, so that the last close is `base` to the last digit.
  const rows = [...before.map((row) => observation(seriesId, row.period, vintage, (row.value / last.value) * base)), ...after.map((row) => observation(seriesId, row.period, vintage, row.value))];
  return rows.filter((row): row is Observation => row != null);
}

/** A New York Fed reference rate answer: `refRates` with `effectiveDate` and `percentRate`. */
export function parseNyFedRates(seriesId: string, body: unknown, vintage: string): Observation[] {
  const list = (body as { refRates?: unknown } | null)?.refRates;
  if (!Array.isArray(list)) throw new Error("the New York Fed answer has no refRates list");
  const byPeriod = new Map<string, Observation>();
  for (const item of list as Array<{ effectiveDate?: string; percentRate?: number | null }>) {
    if (!item?.effectiveDate || item.percentRate == null) continue;
    const row = observation(seriesId, item.effectiveDate, vintage, item.percentRate);
    if (row) byPeriod.set(row.period, row);
  }
  return [...byPeriod.values()].sort((a, b) => a.period.localeCompare(b.period));
}

/**
 * The Federal Reserve H.10 data download. Label rows come first and one of them
 * names each column by its series id, so the column is found by that id and not
 * by position. A day with no quote carries `ND`.
 */
export function parseFedH10(csv: string, seriesId: string, columnId: string, vintage: string): Observation[] {
  const lines = csvLines(csv);
  const headerAt = lines.findIndex((cells) => cells.some((cell) => cell.trim() === columnId) && cells[0]?.trim() === "Time Period");
  if (headerAt < 0) throw new Error(`the H.10 file has no column ${columnId}`);
  const position = lines[headerAt]!.findIndex((cell) => cell.trim() === columnId);
  const rows: Observation[] = [];
  for (const cells of lines.slice(headerAt + 1)) {
    const value = cellNumber(cells[position]);
    const row = value == null ? null : observation(seriesId, (cells[0] ?? "").trim(), vintage, value);
    if (row) rows.push(row);
  }
  return rows.sort((a, b) => a.period.localeCompare(b.period));
}

/**
 * A FRED graph download: a header of `observation_date` and the series id, then one
 * row a day. A day with no value carries `.` or nothing.
 */
export function parseFredCsv(csv: string, seriesId: string, fredId: string, vintage: string): Observation[] {
  const lines = csvLines(csv);
  const header = lines[0]?.map((cell) => cell.trim()) ?? [];
  const date = header.indexOf("observation_date");
  const value = header.indexOf(fredId);
  if (date < 0 || value < 0) throw new Error(`the FRED file has no observation_date and ${fredId} columns`);
  const rows: Observation[] = [];
  for (const cells of lines.slice(1)) {
    const number = cellNumber(cells[value]);
    const row = number == null ? null : observation(seriesId, (cells[date] ?? "").trim(), vintage, number);
    if (row) rows.push(row);
  }
  return rows.sort((a, b) => a.period.localeCompare(b.period));
}

/** The ECB data API in `csvdata` form: columns are found by the names TIME_PERIOD and OBS_VALUE. */
export function parseEcbCsv(csv: string, seriesId: string, vintage: string): Observation[] {
  const lines = csvLines(csv);
  const header = lines[0]?.map((cell) => cell.trim()) ?? [];
  const time = header.indexOf("TIME_PERIOD");
  const value = header.indexOf("OBS_VALUE");
  if (time < 0 || value < 0) throw new Error("the ECB file has no TIME_PERIOD and OBS_VALUE columns");
  const rows: Observation[] = [];
  for (const cells of lines.slice(1)) {
    const number = cellNumber(cells[value]);
    const row = number == null ? null : observation(seriesId, (cells[time] ?? "").trim(), vintage, number);
    if (row) rows.push(row);
  }
  return rows.sort((a, b) => a.period.localeCompare(b.period));
}

/**
 * The BCB SGS answer: rows of `{ data: "dd/mm/yyyy", valor: "5.5686" }`. The
 * Selic target (series 432) carries days after today, the rate set until the
 * next meeting, so every row dated after `to` is dropped. A refused query
 * answers with an object that has an `error` field.
 */
export function parseBcbSgs(seriesId: string, body: unknown, vintage: string, to: string): Observation[] {
  if (!Array.isArray(body)) {
    const reason = (body as { error?: unknown } | null)?.error;
    throw new Error(typeof reason === "string" ? reason : "not a list of rows");
  }
  const rows: Observation[] = [];
  for (const item of body as Array<{ data?: string; valor?: string | number | null }>) {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(item?.data ?? "");
    if (!match) continue;
    const period = `${match[3]}-${match[2]}-${match[1]}`;
    if (period > to) continue;
    const value = typeof item.valor === "number" ? item.valor : cellNumber(item.valor ?? undefined);
    const row = value == null ? null : observation(seriesId, period, vintage, value);
    if (row) rows.push(row);
  }
  return rows.sort((a, b) => a.period.localeCompare(b.period));
}

/** Fewest stocks with a close on a day for the day to count as a session of the panel index. */
export const PANEL_MIN_STOCKS = 5;

/**
 * An equal-weighted chain of the daily closes of several stocks, from 100.
 *
 * A session is a day on which at least `minStocks` stocks have a close. The
 * return of the index on a session is the simple average of the returns of the
 * stocks that have a close on that session and on the one before it, so a stock
 * that enters the list on a later day adds no return on its first day and the
 * level does not jump. The chain starts at 100 on the first session. A session
 * with fewer than two such returns is skipped: no observation, the level stays
 * where it was and that session's own return is lost. The next session is still
 * measured from the skipped one. Closes are used as they come: a split shows as
 * a one-day fall of that stock.
 */
export function panelIndex(seriesId: string, closes: Observation[], vintage: string, minStocks = PANEL_MIN_STOCKS): Observation[] {
  const byDay = new Map<string, Map<string, number>>();
  for (const row of closes) {
    if (!(row.value > 0)) continue;
    const day = byDay.get(row.period) ?? new Map<string, number>();
    day.set(row.seriesId, row.value);
    byDay.set(row.period, day);
  }
  const sessions = [...byDay.keys()].filter((day) => (byDay.get(day)?.size ?? 0) >= minStocks).sort();
  const result: Observation[] = [];
  let level = 100;
  sessions.forEach((day, position) => {
    if (position === 0) {
      const first = observation(seriesId, day, vintage, level);
      if (first) result.push(first);
      return;
    }
    const today = byDay.get(day)!;
    const before = byDay.get(sessions[position - 1]!)!;
    let sum = 0;
    let count = 0;
    for (const [stock, close] of today) {
      const previous = before.get(stock);
      if (previous == null) continue;
      sum += close / previous - 1;
      count += 1;
    }
    if (count < 2) return;
    level *= 1 + sum / count;
    const row = observation(seriesId, day, vintage, Math.round(level * 10_000) / 10_000);
    if (row) result.push(row);
  });
  return result;
}
