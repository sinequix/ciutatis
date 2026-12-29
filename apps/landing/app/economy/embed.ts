import { isSeriesId } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { routePath } from "../../lib/routes";

/**
 * Embeddable economy chart for the press. Query parsing, URL writing and the
 * iframe snippet stay here as pure functions, so a card and the embed page
 * cannot drift.
 */

export const EMBED_ORIGIN = "https://ciutatis.com";
/** First series of the overview: BCRA international reserves. */
export const DEFAULT_EMBED_SERIES = "bcra.monetarias.1";
export const DEFAULT_EMBED_MONTHS = 60;
export const EMBED_IFRAME_WIDTH = 640;
export const EMBED_IFRAME_HEIGHT = 420;

export type EmbedTheme = "light" | "dark";

export interface EmbedQuery {
  seriesId: string;
  /** `YYYY-MM`, or null when the address left it out or it was invalid. */
  from: string | null;
  to: string | null;
  theme: EmbedTheme;
}

const YEAR_MONTH = /^(\d{4})-(\d{2})$/;

export function embedPath(locale: Locale): string {
  return `${routePath(locale, "economy")}/embed`;
}

export function isEmbedPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return path === "/economy/embed" || path === "/en/economy/embed" || path === "/es/economia/embed";
}

export function isYearMonth(value: string): boolean {
  const match = YEAR_MONTH.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

export function monthStart(yearMonth: string): string {
  return `${yearMonth}-01`;
}

export function monthEnd(yearMonth: string): string {
  const year = Number(yearMonth.slice(0, 4));
  const month = Number(yearMonth.slice(5, 7));
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${yearMonth}-${String(day).padStart(2, "0")}`;
}

export function toYearMonth(isoDay: string): string {
  return isoDay.slice(0, 7);
}

function firstParam(params: URLSearchParams, names: string[]): string | null {
  for (const name of names) {
    const value = params.get(name)?.trim();
    if (value) return value;
  }
  return null;
}

function readYearMonth(value: string | null): string | null {
  if (!value) return null;
  if (isYearMonth(value)) return value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value) && isYearMonth(value.slice(0, 7))) return value.slice(0, 7);
  return null;
}

function readTheme(value: string | null): EmbedTheme {
  return value === "dark" ? "dark" : "light";
}

function readSeries(value: string | null, known?: (id: string) => boolean): string {
  if (!value || !isSeriesId(value) || (known && !known(value))) return DEFAULT_EMBED_SERIES;
  return value;
}

/** Reads `s`, `from`, `to` and `theme`. Missing or invalid values fall back cleanly. */
export function parseEmbedQuery(search: string, known?: (id: string) => boolean): EmbedQuery {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return {
    seriesId: readSeries(firstParam(params, ["s", "series"]), known),
    from: readYearMonth(firstParam(params, ["from", "desde"])),
    to: readYearMonth(firstParam(params, ["to", "hasta"])),
    theme: readTheme(firstParam(params, ["theme", "tema"])),
  };
}

export function embedSearch(query: Pick<EmbedQuery, "seriesId" | "from" | "to" | "theme">): string {
  const params = new URLSearchParams();
  params.set("s", query.seriesId);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.theme === "dark") params.set("theme", "dark");
  return `?${params.toString()}`;
}

export function embedUrl(
  locale: Locale,
  query: Pick<EmbedQuery, "seriesId" | "from" | "to" | "theme">,
  origin = EMBED_ORIGIN,
): string {
  return `${origin.replace(/\/$/, "")}${embedPath(locale)}${embedSearch(query)}`;
}

function shiftMonths(iso: string, months: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

function clampIso(value: string, min: string, max: string): string {
  return value < min ? min : value > max ? max : value;
}

function orderedRange(from: string, to: string): { from: string; to: string } {
  return from <= to ? { from, to } : { from: to, to: from };
}

/** Turns the month query into calendar days inside the snapshot. */
export function resolveEmbedRange(query: Pick<EmbedQuery, "from" | "to">, limits: { from: string; to: string }): { from: string; to: string } {
  let fromMonth = query.from;
  let toMonth = query.to;
  if (fromMonth && toMonth && fromMonth > toMonth) {
    const swapped = fromMonth;
    fromMonth = toMonth;
    toMonth = swapped;
  }
  const fallbackFrom = clampIso(shiftMonths(limits.to, -DEFAULT_EMBED_MONTHS), limits.from, limits.to);
  const from = clampIso(fromMonth ? monthStart(fromMonth) : fallbackFrom, limits.from, limits.to);
  const to = clampIso(toMonth ? monthEnd(toMonth) : limits.to, limits.from, limits.to);
  return orderedRange(from, to);
}

/** Full panel address that restores this series and range. */
export function panelPermalink(
  locale: Locale,
  input: { seriesId: string; from: string; to: string },
  origin = EMBED_ORIGIN,
): string {
  const params = new URLSearchParams();
  params.set("series", input.seriesId);
  if (locale === "es") {
    params.set("desde", input.from);
    params.set("hasta", input.to);
  } else {
    params.set("from", input.from);
    params.set("to", input.to);
  }
  return `${origin.replace(/\/$/, "")}${routePath(locale, "economy")}?${params.toString()}`;
}

/** Escapes a value so it can sit inside a double-quoted HTML attribute. */
export function escapeHtmlAttr(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function iframeSnippet(input: {
  locale: Locale;
  seriesId: string;
  from: string | null;
  to: string | null;
  theme?: EmbedTheme;
  origin?: string;
  width?: number;
  height?: number;
  title?: string;
}): string {
  const src = embedUrl(
    input.locale,
    { seriesId: input.seriesId, from: input.from, to: input.to, theme: input.theme ?? "light" },
    input.origin ?? EMBED_ORIGIN,
  );
  const title = input.title ?? (input.locale === "es" ? "Serie económica de Ciutatis" : "Ciutatis economy series");
  const width = input.width ?? EMBED_IFRAME_WIDTH;
  const height = input.height ?? EMBED_IFRAME_HEIGHT;
  return `<iframe src="${escapeHtmlAttr(src)}" title="${escapeHtmlAttr(title)}" width="${width}" height="${height}" style="border:0;width:100%;max-width:${width}px;height:${height}px" loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
}

function headerValue(headers: Headers | Record<string, string | undefined>, name: string): string | undefined {
  if (headers instanceof Headers) return headers.get(name) ?? undefined;
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (direct) return direct;
  const found = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return found?.[1];
}

/**
 * True when a response can be framed by any origin: CSP `frame-ancestors *`
 * and no `X-Frame-Options` of `DENY` or `SAMEORIGIN`.
 */
export function headersAllowEmbedding(headers: Headers | Record<string, string | undefined>): boolean {
  const frame = headerValue(headers, "x-frame-options")?.trim().toUpperCase();
  if (frame === "DENY" || frame === "SAMEORIGIN") return false;
  const csp = headerValue(headers, "content-security-policy") ?? "";
  const ancestors = /(?:^|;)\s*frame-ancestors\s+([^;]+)/i.exec(csp)?.[1]?.trim();
  return ancestors === "*";
}
