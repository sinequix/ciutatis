// Pure helpers for comparing municipios and exporting their data. Kept free of
// React so the data scripts' tests can run them with plain Node.

export type CompareKey = "transferencias" | "tributos";
export type CompareAmountMode = "nominal" | "real" | "per_capita";
export type CompareLocale = "en" | "es";

export const MAX_COMPARE_MUNICIPIOS = 5;
export const COMPARE_QUERY_KEY = "compare";
export const COMPARE_MODE_QUERY_KEY = "mode";
export const DEFAULT_COMPARE_MODE: CompareAmountMode = "per_capita";

/** Minimal IPC shape needed to express amounts in constant pesos. */
export interface CompareIpc {
  baseYear: number;
  years: Record<string, { average: number; months: number }>;
}

export interface IndexEntry {
  geoId: string;
  name: string;
  partidoCode: string;
  population?: { year: number; value: number; projected: boolean };
  totals?: Partial<Record<CompareKey, number>>;
  /** Descentralización Tributaria of the transferencias comparison year, when known. */
  ownResources?: number;
}

export interface MunicipioIndex {
  schema: string;
  retrievedAt: string;
  comparisonYears: Record<CompareKey, number | null>;
  municipios: IndexEntry[];
}

export interface Ranking {
  value: number;
  rank: number;
  of: number;
  median: number;
}

export function perCapita(entry: IndexEntry | undefined, key: CompareKey): number | null {
  const total = entry?.totals?.[key];
  const people = entry?.population?.value;
  if (total == null || !people || people <= 0) return null;
  return total / people;
}

// Rank 1 is the municipio that gets the most per inhabitant.
export function rankPerCapita(index: MunicipioIndex, key: CompareKey, geoId: string): Ranking | null {
  const values = index.municipios
    .map((m) => ({ geoId: m.geoId, value: perCapita(m, key) }))
    .filter((m): m is { geoId: string; value: number } => m.value != null)
    .sort((a, b) => b.value - a.value);
  const position = values.findIndex((m) => m.geoId === geoId);
  if (position < 0) return null;
  const sorted = values.map((m) => m.value).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { value: values[position].value, rank: position + 1, of: values.length, median };
}

// The other municipio whose population is closest, as a sensible first pick.
export function closestByPopulation(index: MunicipioIndex, geoId: string): IndexEntry | null {
  const self = index.municipios.find((m) => m.geoId === geoId);
  const people = self?.population?.value;
  if (!people) return null;
  let best: IndexEntry | null = null;
  for (const m of index.municipios) {
    if (m.geoId === geoId || !m.population) continue;
    if (!best || Math.abs(m.population.value - people) < Math.abs(best.population!.value - people)) best = m;
  }
  return best;
}

interface CsvYear {
  year: number;
  monthsReported: number;
  total: number;
  byConcept: Record<string, number>;
}

// Text that starts like a formula gets a leading apostrophe so spreadsheets
// show it as text. Numbers are left alone (negative amounts are real data).
export const csvCell = (value: string | number) => {
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

// Same formulas as municipioFinance.ts. Copied here so Node's civic-data tests
// can import this file without resolving extensionless TypeScript paths.
function ipcYearAverage(ipc: CompareIpc | null | undefined, year: number, monthsReported = 12): number | null {
  const row = ipc?.years?.[String(year)];
  if (!row || !finite(row.average) || row.average <= 0) return null;
  if (monthsReported >= 12 && row.months < 12) return null;
  if (row.months <= 0) return null;
  return row.average;
}

function ipcBaseAverage(ipc: CompareIpc | null | undefined): number | null {
  if (!ipc) return null;
  return ipcYearAverage(ipc, ipc.baseYear, 12);
}

function deflateAmount(amount: number | null | undefined, periodIpc: number | null | undefined, baseIpc: number | null | undefined): number | null {
  if (!finite(amount) || !finite(periodIpc) || periodIpc <= 0) return null;
  if (!finite(baseIpc)) return null;
  const value = (amount * baseIpc) / periodIpc;
  return Number.isFinite(value) ? value : null;
}

export function isCompareAmountMode(value: string | null | undefined): value is CompareAmountMode {
  return value === "nominal" || value === "real" || value === "per_capita";
}

/** Public code used in `?compare=`: the geo id without the `ar:` prefix. */
export function compareCodeOf(entry: Pick<IndexEntry, "geoId" | "partidoCode">): string {
  return entry.geoId.startsWith("ar:") ? entry.geoId.slice(3) : entry.partidoCode;
}

export function findMunicipioByCompareCode(index: MunicipioIndex, raw: string): IndexEntry | null {
  const code = raw.trim();
  if (!code) return null;
  const geoId = code.startsWith("ar:") ? code : `ar:${code}`;
  return (
    index.municipios.find((entry) => entry.geoId === geoId || entry.geoId === code || entry.partidoCode === code || compareCodeOf(entry) === code) ??
    null
  );
}

function searchParamsOf(search: string): URLSearchParams {
  const raw = search.startsWith("?") ? search.slice(1) : search;
  return new URLSearchParams(raw);
}

export function parseCompareQuery(search: string): { codes: string[]; mode: CompareAmountMode | null } {
  const params = searchParamsOf(search);
  const raw = params.get(COMPARE_QUERY_KEY);
  const codes = raw
    ? raw
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean)
    : [];
  const modeRaw = params.get(COMPARE_MODE_QUERY_KEY);
  return { codes, mode: isCompareAmountMode(modeRaw) ? modeRaw : null };
}

export function clampCompareGeoIds(geoIds: string[], max = MAX_COMPARE_MUNICIPIOS): string[] {
  const unique: string[] = [];
  for (const geoId of geoIds) {
    if (!geoId || unique.includes(geoId)) continue;
    unique.push(geoId);
    if (unique.length >= max) break;
  }
  return unique;
}

/**
 * Turns `?compare=` codes into geo ids. Invalid codes are dropped. The current
 * municipio stays first. At most five municipios are kept.
 */
export function resolveCompareSelection(index: MunicipioIndex, currentGeoId: string, codes: string[]): string[] {
  const current = index.municipios.find((entry) => entry.geoId === currentGeoId);
  if (!current) return [];
  const selected = [current.geoId];
  for (const code of codes) {
    if (selected.length >= MAX_COMPARE_MUNICIPIOS) break;
    const entry = findMunicipioByCompareCode(index, code);
    if (!entry || selected.includes(entry.geoId)) continue;
    selected.push(entry.geoId);
  }
  return selected;
}

export function defaultCompareSelection(index: MunicipioIndex, currentGeoId: string): string[] {
  const selected = [currentGeoId];
  const closest = closestByPopulation(index, currentGeoId);
  if (closest) selected.push(closest.geoId);
  return clampCompareGeoIds(selected);
}

export function serializeCompareQuery(
  currentSearch: string,
  geoIds: string[],
  mode: CompareAmountMode,
  index: MunicipioIndex,
): string {
  const params = searchParamsOf(currentSearch);
  const codes = clampCompareGeoIds(geoIds)
    .map((geoId) => index.municipios.find((entry) => entry.geoId === geoId))
    .filter((entry): entry is IndexEntry => entry != null)
    .map(compareCodeOf);
  if (codes.length) params.set(COMPARE_QUERY_KEY, codes.join(","));
  else params.delete(COMPARE_QUERY_KEY);
  params.set(COMPARE_MODE_QUERY_KEY, mode);

  const parts: string[] = [];
  for (const [key, value] of params.entries()) {
    if (key === COMPARE_QUERY_KEY) {
      parts.push(`${COMPARE_QUERY_KEY}=${value}`);
      continue;
    }
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  }
  return parts.length ? `?${parts.join("&")}` : "";
}

export function compareAmount(
  entry: IndexEntry | undefined,
  key: CompareKey,
  mode: CompareAmountMode,
  year: number | null | undefined,
  ipc: CompareIpc | null | undefined,
): number | null {
  const total = entry?.totals?.[key];
  if (!finite(total)) return null;
  switch (mode) {
    case "nominal":
      return total;
    case "real":
      if (year == null) return null;
      return deflateAmount(total, ipcYearAverage(ipc, year, 12), ipcBaseAverage(ipc));
    case "per_capita":
      return perCapita(entry, key);
    default: {
      const exhaustive: never = mode;
      return exhaustive;
    }
  }
}

function modeHeader(locale: CompareLocale, mode: CompareAmountMode, ipc: CompareIpc | null | undefined): string {
  switch (mode) {
    case "nominal":
      return locale === "es" ? "pesos corrientes" : "current pesos";
    case "real":
      if (ipc?.baseYear != null) {
        return locale === "es" ? `pesos constantes de ${ipc.baseYear}` : `constant pesos of ${ipc.baseYear}`;
      }
      return locale === "es" ? "pesos constantes" : "constant pesos";
    case "per_capita":
      return locale === "es" ? "por habitante" : "per inhabitant";
    default: {
      const exhaustive: never = mode;
      return exhaustive;
    }
  }
}

function csvAmount(value: number | null): string | number {
  if (value == null) return "";
  return Math.round(value * 100) / 100;
}

function csvCode(code: string): string {
  return /^\d+$/.test(code) ? `"${code}"` : csvCell(code);
}

export function comparisonCsv(
  locale: CompareLocale,
  mode: CompareAmountMode,
  index: MunicipioIndex,
  entries: IndexEntry[],
  ipc: CompareIpc | null | undefined,
): string {
  const transferYear = index.comparisonYears.transferencias;
  const taxYear = index.comparisonYears.tributos;
  const modeLabel = modeHeader(locale, mode, ipc);
  const header =
    locale === "es"
      ? [
          "Municipio",
          "Código",
          "Población",
          transferYear != null ? `Transferencias provinciales ${transferYear} (${modeLabel})` : `Transferencias provinciales (${modeLabel})`,
          taxYear != null ? `Tributos provinciales ${taxYear} (${modeLabel})` : `Tributos provinciales (${modeLabel})`,
        ]
      : [
          "Municipality",
          "Code",
          "Population",
          transferYear != null ? `Provincial transfers ${transferYear} (${modeLabel})` : `Provincial transfers (${modeLabel})`,
          taxYear != null ? `Provincial taxes ${taxYear} (${modeLabel})` : `Provincial taxes (${modeLabel})`,
        ];

  const rows = clampCompareGeoIds(entries.map((entry) => entry.geoId)).map((geoId) => {
    const entry = entries.find((item) => item.geoId === geoId)!;
    const transfers = compareAmount(entry, "transferencias", mode, transferYear, ipc);
    const taxes = compareAmount(entry, "tributos", mode, taxYear, ipc);
    return [csvCell(entry.name), csvCode(compareCodeOf(entry)), csvCell(entry.population?.value ?? ""), csvCell(csvAmount(transfers)), csvCell(csvAmount(taxes))].join(",");
  });

  return [header.map(csvCell).join(","), ...rows].join("\n") + "\n";
}

// One row per series, year and concept, in nominal pesos as published.
export function annualCsv(geoId: string, name: string, series: Partial<Record<CompareKey, { years: CsvYear[] }>>): string {
  const header = ["geo_id", "municipio", "serie", "anio", "meses_informados", "concepto", "monto_pesos_corrientes"];
  const rows: (string | number)[][] = [];
  for (const key of ["transferencias", "tributos"] as const) {
    for (const year of series[key]?.years ?? []) {
      for (const [concept, amount] of Object.entries(year.byConcept)) {
        rows.push([geoId, name, key, year.year, year.monthsReported, concept, amount]);
      }
    }
  }
  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\n") + "\n";
}
