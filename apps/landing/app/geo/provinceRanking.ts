// Pure helpers for the Buenos Aires province ranking of its 135 municipios.
// Kept free of React so the civic-data tests can run them with plain Node.
// Missing population, totals or IPC never become NaN or Infinity.

import type { IndexEntry, MunicipioIndex } from "./municipioCompare";
import type { IpcIndex } from "./municipioFinance";

// Same formulas as municipioFinance.ts. Copied here so Node's civic-data tests
// can import this file without resolving extensionless TypeScript paths.
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

function safeRatio(numerator: number | null | undefined, denominator: number | null | undefined): number | null {
  if (!finite(numerator) || !finite(denominator) || denominator === 0) return null;
  const value = numerator / denominator;
  return Number.isFinite(value) ? value : null;
}

function usablePopulation(value: number | null | undefined): number | null {
  if (!finite(value) || value <= 0) return null;
  return value;
}

function perCapitaAmount(amount: number | null | undefined, population: number | null | undefined): number | null {
  return safeRatio(amount, usablePopulation(population));
}

function fiscalAutonomy(ownResources: number | null | undefined, totalResources: number | null | undefined): number | null {
  return safeRatio(ownResources, totalResources);
}

function ipcYearAverage(ipc: IpcIndex | null | undefined, year: number, monthsReported = 12): number | null {
  const row = ipc?.years?.[String(year)];
  if (!row || !finite(row.average) || row.average <= 0) return null;
  if (monthsReported >= 12 && row.months < 12) return null;
  if (row.months <= 0) return null;
  return row.average;
}

function ipcBaseAverage(ipc: IpcIndex | null | undefined): number | null {
  if (!ipc) return null;
  return ipcYearAverage(ipc, ipc.baseYear, 12);
}

function deflateAmount(amount: number | null | undefined, periodIpc: number | null | undefined, baseIpc: number | null | undefined): number | null {
  if (!finite(amount) || !finite(periodIpc) || periodIpc <= 0) return null;
  return safeRatio(amount * (baseIpc ?? Number.NaN), periodIpc);
}

export const PBA_PROVINCE_ID = "ar:06";

export type RankSortKey =
  | "name"
  | "population"
  | "transferencias"
  | "tributos"
  | "autonomy"
  | "perCapitaTransferencias"
  | "perCapitaTributos";

export type SortDirection = "asc" | "desc";
export type RankingAmountMode = "nominal" | "real";

export interface RankingRow {
  geoId: string;
  name: string;
  partidoCode: string;
  pathPrefix: string;
  population: number | null;
  transferencias: number | null;
  tributos: number | null;
  autonomy: number | null;
  perCapitaTransferencias: number | null;
  perCapitaTributos: number | null;
  rank: number | null;
}

export interface RankingOptions {
  mode?: RankingAmountMode;
  ipc?: IpcIndex | null;
  paths?: Record<string, string>;
}

export function foldName(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function matchesMunicipioName(name: string, query: string): boolean {
  const needle = foldName(query.trim());
  if (!needle) return true;
  return foldName(name).includes(needle);
}

export function slugifyMunicipioName(name: string): string {
  const slug = foldName(name)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "municipio";
}

/** Fallback path when the geo children list is unavailable. Id-based paths redirect to the canonical ficha. */
export function fallbackMunicipioPath(entry: Pick<IndexEntry, "geoId" | "name" | "partidoCode">): string {
  const sourceId = entry.geoId.startsWith("ar:") ? entry.geoId.slice(3) : entry.partidoCode;
  return `/ar/municipio/${sourceId}-${slugifyMunicipioName(entry.name)}`;
}

export function isBuenosAiresProvince(detail: { id?: string; level?: string } | null | undefined): boolean {
  return detail?.id === PBA_PROVINCE_ID && detail.level === "provincia";
}

function scaledAmount(
  amount: number | null | undefined,
  year: number | null | undefined,
  mode: RankingAmountMode,
  ipc: IpcIndex | null | undefined,
): number | null {
  if (!finite(amount) || year == null) return null;
  switch (mode) {
    case "nominal":
      return amount;
    case "real":
      return deflateAmount(amount, ipcYearAverage(ipc, year, 12), ipcBaseAverage(ipc));
    default: {
      const exhaustive: never = mode;
      return exhaustive;
    }
  }
}

function ownResourcesOfEntry(entry: IndexEntry, transferYear: number | null, taxYear: number | null): number | null {
  if (finite(entry.ownResources)) return entry.ownResources;
  // Same-year decentralized taxes can stand in only when both series share the comparison year.
  if (transferYear != null && taxYear === transferYear && finite(entry.totals?.tributos)) return entry.totals!.tributos!;
  return null;
}

function metricOf(row: RankingRow, key: RankSortKey): number | string | null {
  switch (key) {
    case "name":
      return row.name;
    case "population":
      return row.population;
    case "transferencias":
      return row.transferencias;
    case "tributos":
      return row.tributos;
    case "autonomy":
      return row.autonomy;
    case "perCapitaTransferencias":
      return row.perCapitaTransferencias;
    case "perCapitaTributos":
      return row.perCapitaTributos;
    default: {
      const exhaustive: never = key;
      return exhaustive;
    }
  }
}

export function rankingRowsFromIndex(index: MunicipioIndex, options: RankingOptions = {}): RankingRow[] {
  const mode = options.mode ?? "nominal";
  const ipc = options.ipc ?? null;
  const transferYear = index.comparisonYears.transferencias;
  const taxYear = index.comparisonYears.tributos;
  const paths = options.paths ?? {};

  return index.municipios.map((entry) => {
    const population = usablePopulation(entry.population?.value);
    const transferencias = scaledAmount(entry.totals?.transferencias, transferYear, mode, ipc);
    const tributos = scaledAmount(entry.totals?.tributos, taxYear, mode, ipc);
    const autonomy = fiscalAutonomy(ownResourcesOfEntry(entry, transferYear, taxYear), entry.totals?.transferencias ?? null);
    return {
      geoId: entry.geoId,
      name: entry.name,
      partidoCode: entry.partidoCode,
      pathPrefix: paths[entry.geoId] ?? fallbackMunicipioPath(entry),
      population,
      transferencias,
      tributos,
      autonomy: finite(autonomy) ? autonomy : null,
      perCapitaTransferencias: perCapitaAmount(transferencias, population),
      perCapitaTributos: perCapitaAmount(tributos, population),
      rank: null,
    };
  });
}

function compareNullable(a: number | null, b: number | null, direction: SortDirection): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return direction === "asc" ? a - b : b - a;
}

export function sortRankingRows(rows: RankingRow[], key: RankSortKey, direction: SortDirection, localeTag = "es"): RankingRow[] {
  return [...rows].sort((left, right) => {
    if (key === "name") {
      const byName = left.name.localeCompare(right.name, localeTag);
      return direction === "asc" ? byName : -byName;
    }
    const delta = compareNullable(metricOf(left, key) as number | null, metricOf(right, key) as number | null, direction);
    if (delta !== 0) return delta;
    return left.name.localeCompare(right.name, localeTag);
  });
}

/** Rank 1 is the first valued row after the current sort. Missing values stay unranked. Ties share a rank. */
export function assignRankingPositions(rows: RankingRow[], key: RankSortKey): RankingRow[] {
  let seen = 0;
  let lastRank = 0;
  let lastValue: number | string | null = null;
  return rows.map((row) => {
    const value = metricOf(row, key);
    if (value == null || (typeof value === "number" && !Number.isFinite(value))) {
      return { ...row, rank: null };
    }
    seen += 1;
    if (lastValue == null || value !== lastValue) lastRank = seen;
    lastValue = value;
    return { ...row, rank: lastRank };
  });
}

export function filterRankingRows(rows: RankingRow[], query: string): RankingRow[] {
  return rows.filter((row) => matchesMunicipioName(row.name, query));
}

export function buildProvinceRanking(
  index: MunicipioIndex,
  query: string,
  key: RankSortKey,
  direction: SortDirection,
  options: RankingOptions = {},
  localeTag = "es",
): RankingRow[] {
  const ranked = assignRankingPositions(sortRankingRows(rankingRowsFromIndex(index, options), key, direction, localeTag), key);
  return filterRankingRows(ranked, query);
}

export function rankingHasInvalidNumber(rows: RankingRow[]): boolean {
  return rows.some((row) =>
    [row.population, row.transferencias, row.tributos, row.autonomy, row.perCapitaTransferencias, row.perCapitaTributos, row.rank].some(
      (value) => value != null && !Number.isFinite(value),
    ),
  );
}
