import { SOURCES, dayNumber, isoDay, isUnofficialSeries, type Frequency, type SeriesIndex, type SourceRun } from "@ciutatis/economy";

/** How current a date is, compared with a calendar day. */
export type FreshnessStatus = "current" | "pending" | "stale" | "unknown";

/** Days after which a snapshot vintage is pending, then stale. */
export const PANEL_CURRENT_MAX_DAYS = 2;
export const PANEL_PENDING_MAX_DAYS = 7;

const DAY_MS = 86_400_000;

const FREQUENCY_WINDOWS: Record<Frequency, { currentMax: number; pendingMax: number }> = {
  D: { currentMax: 3, pendingMax: 7 },
  M: { currentMax: 45, pendingMax: 75 },
  Q: { currentMax: 120, pendingMax: 180 },
  S: { currentMax: 210, pendingMax: 270 },
  A: { currentMax: 400, pendingMax: 550 },
};

const FREQUENCY_RANK: Record<Frequency, number> = { D: 0, M: 1, Q: 2, S: 3, A: 4 };

export interface PanelFreshness {
  vintage: string | null;
  today: string | null;
  lagDays: number | null;
  status: FreshnessStatus;
}

export interface SourceFreshnessRow {
  key: string;
  sourceId: string;
  name: string;
  url: string | null;
  seriesCount: number;
  lastObserved: string | null;
  lagDays: number | null;
  frequency: Frequency | null;
  status: FreshnessStatus;
  unofficial: boolean;
  runOk: boolean | null;
}

/** A calendar day `YYYY-MM-DD`, or the date part of an ISO timestamp. Anything else is null. */
export function parseIsoDay(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const day = trimmed.length >= 10 ? trimmed.slice(0, 10) : trimmed;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ms = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10) === day ? day : null;
}

/**
 * Whole days from `asOf` to `today`. Null when either date is missing or invalid.
 * A date after today counts as 0, never as a negative lag or as NaN.
 */
export function lagDays(asOf: string | null | undefined, today: string | null | undefined): number | null {
  const from = parseIsoDay(asOf);
  const to = parseIsoDay(today);
  if (!from || !to) return null;
  const fromMs = Date.parse(`${from}T00:00:00Z`);
  const toMs = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return null;
  return Math.max(0, Math.round((toMs - fromMs) / DAY_MS));
}

export function statusFromLag(lag: number | null, currentMax: number, pendingMax: number): FreshnessStatus {
  if (lag == null || !Number.isFinite(lag) || !Number.isFinite(currentMax) || !Number.isFinite(pendingMax)) return "unknown";
  if (lag <= currentMax) return "current";
  if (lag <= pendingMax) return "pending";
  return "stale";
}

export function windowsFor(frequency: Frequency | null | undefined): { currentMax: number; pendingMax: number } {
  if (!frequency || !(frequency in FREQUENCY_WINDOWS)) return { currentMax: PANEL_CURRENT_MAX_DAYS, pendingMax: PANEL_PENDING_MAX_DAYS };
  return FREQUENCY_WINDOWS[frequency];
}

/** Local calendar day of `now`, as `YYYY-MM-DD`. */
export function calendarToday(now: Date = new Date()): string {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) return parseIsoDay(new Date().toISOString()) ?? "1970-01-01";
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function panelFreshness(vintage: string | null | undefined, today: string | null | undefined): PanelFreshness {
  const parsedVintage = parseIsoDay(vintage);
  const parsedToday = parseIsoDay(today);
  const lag = lagDays(parsedVintage, parsedToday);
  return {
    vintage: parsedVintage,
    today: parsedToday,
    lagDays: lag,
    status: statusFromLag(lag, PANEL_CURRENT_MAX_DAYS, PANEL_PENDING_MAX_DAYS),
  };
}

function finer(a: Frequency | null, b: Frequency): Frequency {
  if (!a) return b;
  return FREQUENCY_RANK[b] < FREQUENCY_RANK[a] ? b : a;
}

function officialUrl(url: string | undefined): string | null {
  return url && /^https?:\/\//.test(url) ? url : null;
}

function sourceLink(sourceUrl: string | undefined, datasetUrl: string | undefined, termsUrl: string | undefined): string | null {
  const catalog = officialUrl(sourceUrl);
  const dataset = officialUrl(datasetUrl);
  if (catalog && !/disclaimer|privacy|copyright|\/terms|uso\.html|perguntas-frequentes/i.test(catalog)) return catalog;
  return dataset ?? catalog ?? officialUrl(termsUrl);
}

function dayFromBound(bound: number | undefined): string | null {
  if (bound == null || !Number.isFinite(bound)) return null;
  return parseIsoDay(isoDay(bound));
}

/** Last observation on or before today. A later forecast date is not an observation. */
function lastObservedDay(
  index: Pick<SeriesIndex, "bounds"> & Partial<Pick<SeriesIndex, "at">>,
  id: string,
  asOf: number | null,
): number | null {
  if (asOf != null && Number.isFinite(asOf) && index.at) {
    const hit = index.at(id, asOf);
    return hit && Number.isFinite(hit.day) ? hit.day : null;
  }
  const bounds = index.bounds(id);
  if (!bounds || !Number.isFinite(bounds.to)) return null;
  if (asOf != null && Number.isFinite(asOf) && bounds.to > asOf) return asOf;
  return bounds.to;
}

/**
 * One row per source present in the panel. Series from datos.gob.ar are split
 * by publisher, so INDEC, SSPM and Hacienda each have their own last date.
 */
export function groupSourceFreshness(
  index: Pick<SeriesIndex, "list" | "has" | "bounds"> & Partial<Pick<SeriesIndex, "at">>,
  today: string,
  runs: SourceRun[] = [],
): SourceFreshnessRow[] {
  type Acc = {
    sourceId: string;
    name: string;
    url: string | null;
    seriesCount: number;
    lastDay: number | null;
    frequency: Frequency | null;
    unofficial: boolean;
  };
  const byKey = new Map<string, Acc>();
  const catalog = new Map<string, (typeof SOURCES)[number]>(SOURCES.map((source) => [source.id, source]));
  const todayDay = parseIsoDay(today);
  const asOf = todayDay ? dayNumber(todayDay) : null;

  for (const meta of index.list()) {
    if (!index.has(meta.id)) continue;
    const split = meta.sourceId === "datosgobar-series";
    const key = split ? `${meta.sourceId}:${meta.publisher}` : meta.sourceId;
    const source = catalog.get(meta.sourceId);
    const current = byKey.get(key) ?? {
      sourceId: meta.sourceId,
      name: split ? meta.publisher : (source?.name ?? meta.publisher),
      url: sourceLink(source?.url, meta.datasetUrl, meta.termsUrl),
      seriesCount: 0,
      lastDay: null,
      frequency: null,
      unofficial: isUnofficialSeries(meta),
    };
    current.seriesCount += 1;
    current.frequency = finer(current.frequency, meta.frequency);
    const lastDay = lastObservedDay(index, meta.id, asOf);
    if (lastDay != null && (current.lastDay == null || lastDay > current.lastDay)) {
      current.lastDay = lastDay;
    }
    byKey.set(key, current);
  }

  const rows: SourceFreshnessRow[] = [];
  for (const [key, item] of byKey) {
    const lastObserved = dayFromBound(item.lastDay ?? undefined);
    const lag = lagDays(lastObserved, today);
    const windows = windowsFor(item.frequency);
    const run = runs.find((entry) => entry.sourceId === item.sourceId);
    rows.push({
      key,
      sourceId: item.sourceId,
      name: item.name,
      url: item.url,
      seriesCount: item.seriesCount,
      lastObserved,
      lagDays: lag,
      frequency: item.frequency,
      status: statusFromLag(lag, windows.currentMax, windows.pendingMax),
      unofficial: item.unofficial,
      runOk: run ? run.ok : null,
    });
  }

  return rows.sort((a, b) => {
    if (a.unofficial !== b.unofficial) return a.unofficial ? 1 : -1;
    return a.name.localeCompare(b.name, "es");
  });
}
