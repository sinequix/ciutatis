// Pure helpers for the PBA municipio choropleth: quantile colour scale,
// missing-value handling, and ES/EN tooltip and legend formatting.
// Kept free of React and Leaflet so Node tests can run them directly.

import type { Locale } from "./routes";

export const CHOROPLETH_INDICATORS = [
  "autonomy",
  "transfersPerCapita",
  "ownResourcesPerCapita",
  "population",
] as const;

export type ChoroplethIndicator = (typeof CHOROPLETH_INDICATORS)[number];

export const DEFAULT_CLASS_COUNT = 5;
export const MISSING_COLOR = "#d6d3d1";
export const SEQUENTIAL_COLORS = ["#f4efe4", "#e6d7a8", "#d0b56a", "#b0893e", "#6f5420"] as const;

export const PBA_PARTIDOS_GEOJSON_PATH = "/data/municipios/pba-partidos.geojson";
export const CENSUS_2022_PATH = "/data/municipios/census-2022.json";
export const MUNICIPIO_INDEX_PATH = "/data/municipios/index.json";

export interface MunicipioIndexLike {
  comparisonYears?: { transferencias?: number | null; tributos?: number | null };
  municipios: Array<{
    geoId: string;
    name: string;
    partidoCode: string;
    population?: { year: number; value: number; projected?: boolean };
    totals?: { transferencias?: number; tributos?: number };
    ownResources?: number;
  }>;
}

export interface Census2022File {
  schema?: string;
  year?: number;
  municipios: Record<string, number>;
}

export interface ChoroplethRow {
  geoId: string;
  name: string;
  partidoCode: string;
  pathPrefix: string;
  autonomy: number | null;
  transfersPerCapita: number | null;
  ownResourcesPerCapita: number | null;
  population: number | null;
  rank: number | null;
  of: number;
}

export interface ChoroplethScale {
  classCount: number;
  colors: readonly string[];
  missingColor: string;
  breaks: number[];
  min: number | null;
  median: number | null;
  max: number | null;
  valuedCount: number;
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

export function isChoroplethIndicator(value: string | null | undefined): value is ChoroplethIndicator {
  return (CHOROPLETH_INDICATORS as readonly string[]).includes(value ?? "");
}

export function usableNumber(value: number | null | undefined): number | null {
  return finite(value) ? value : null;
}

export function usablePopulation(value: number | null | undefined): number | null {
  if (!finite(value) || value <= 0) return null;
  return value;
}

export function safeRatio(numerator: number | null | undefined, denominator: number | null | undefined): number | null {
  if (!finite(numerator) || !finite(denominator) || denominator === 0) return null;
  const value = numerator / denominator;
  return Number.isFinite(value) ? value : null;
}

export function sortedFinite(values: readonly (number | null | undefined)[]): number[] {
  return values.filter(finite).slice().sort((a, b) => a - b);
}

/** Linear-interpolated quantile of an already sorted list. `q` is clamped to [0, 1]. */
export function quantile(sorted: readonly number[], q: number): number | null {
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0] ?? null;
  const clamped = Math.min(1, Math.max(0, q));
  const pos = (sorted.length - 1) * clamped;
  const base = Math.floor(pos);
  const rest = pos - base;
  const left = sorted[base];
  const right = sorted[base + 1];
  if (left == null) return null;
  if (right == null || rest === 0) return left;
  const value = left + rest * (right - left);
  return Number.isFinite(value) ? value : null;
}

export function medianOf(values: readonly number[]): number | null {
  return quantile(values, 0.5);
}

/**
 * Quantile class breaks: `classCount + 1` values from min to max.
 * Interior breaks sit at 1/k, 2/k, … of the sorted sample.
 */
export function quantileBreaks(values: readonly number[], classCount = DEFAULT_CLASS_COUNT): number[] {
  if (values.length === 0 || classCount < 1) return [];
  const sorted = values.slice().sort((a, b) => a - b);
  const breaks: number[] = [];
  for (let i = 0; i <= classCount; i += 1) {
    const next = quantile(sorted, i / classCount);
    if (next == null) return [];
    breaks.push(next);
  }
  return breaks;
}

/** Class index in `[0, classCount)`. Values on an interior break stay in the lower class. */
export function classIndexForValue(value: number, breaks: readonly number[]): number | null {
  if (!finite(value) || breaks.length < 2) return null;
  const classCount = breaks.length - 1;
  if (value <= (breaks[0] ?? value)) return 0;
  for (let i = 1; i < classCount; i += 1) {
    const edge = breaks[i];
    if (edge != null && value <= edge) return i - 1;
  }
  return classCount - 1;
}

export function paletteForClassCount(classCount: number): string[] {
  if (classCount <= 0) return [];
  if (classCount === SEQUENTIAL_COLORS.length) return [...SEQUENTIAL_COLORS];
  if (classCount === 1) return [SEQUENTIAL_COLORS[SEQUENTIAL_COLORS.length - 1] ?? MISSING_COLOR];
  const last = SEQUENTIAL_COLORS.length - 1;
  return Array.from({ length: classCount }, (_, i) => {
    const t = i / (classCount - 1);
    const pos = t * last;
    const lo = Math.floor(pos);
    const hi = Math.min(last, lo + 1);
    return SEQUENTIAL_COLORS[lo] === SEQUENTIAL_COLORS[hi] || pos === lo
      ? (SEQUENTIAL_COLORS[lo] ?? MISSING_COLOR)
      : (SEQUENTIAL_COLORS[hi] ?? SEQUENTIAL_COLORS[lo] ?? MISSING_COLOR);
  });
}

export function buildChoroplethScale(
  values: readonly (number | null | undefined)[],
  classCount = DEFAULT_CLASS_COUNT,
): ChoroplethScale {
  const finiteValues = sortedFinite(values);
  const colors = paletteForClassCount(classCount);
  if (finiteValues.length === 0) {
    return {
      classCount,
      colors,
      missingColor: MISSING_COLOR,
      breaks: [],
      min: null,
      median: null,
      max: null,
      valuedCount: 0,
    };
  }
  return {
    classCount,
    colors,
    missingColor: MISSING_COLOR,
    breaks: quantileBreaks(finiteValues, classCount),
    min: finiteValues[0] ?? null,
    median: medianOf(finiteValues),
    max: finiteValues[finiteValues.length - 1] ?? null,
    valuedCount: finiteValues.length,
  };
}

export function colorForValue(value: number | null | undefined, scale: ChoroplethScale): string {
  if (!finite(value) || scale.breaks.length < 2) return scale.missingColor;
  const index = classIndexForValue(value, scale.breaks);
  if (index == null) return scale.missingColor;
  return scale.colors[index] ?? scale.missingColor;
}

function slugifyMunicipioName(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "municipio";
}

export function fallbackMunicipioPath(entry: { geoId: string; name: string; partidoCode: string }): string {
  const sourceId = entry.geoId.startsWith("ar:") ? entry.geoId.slice(3) : entry.partidoCode;
  return `/ar/municipio/${sourceId}-${slugifyMunicipioName(entry.name)}`;
}

export function censusPopulationOf(census: Census2022File | Record<string, number> | null | undefined, geoId: string): number | null {
  if (!census) return null;
  const table = "municipios" in census && census.municipios && typeof census.municipios === "object" ? census.municipios : census;
  return usablePopulation((table as Record<string, number>)[geoId]);
}

/** Own resources for autonomy. Tributos stand in only when both series share the comparison year. */
export function ownResourcesOf(
  entry: MunicipioIndexLike["municipios"][number],
  transferYear: number | null | undefined,
  taxYear: number | null | undefined,
): number | null {
  const own = usableNumber(entry.ownResources);
  if (own != null) return own;
  if (transferYear != null && taxYear === transferYear) return usableNumber(entry.totals?.tributos);
  return null;
}

export function choroplethRowsFromIndex(
  index: MunicipioIndexLike,
  census: Census2022File | Record<string, number> | null | undefined,
  paths: Record<string, string> = {},
): ChoroplethRow[] {
  const transferYear = index.comparisonYears?.transferencias;
  const taxYear = index.comparisonYears?.tributos;
  return index.municipios.map((entry) => {
    const population = censusPopulationOf(census, entry.geoId);
    const transfers = usableNumber(entry.totals?.transferencias);
    const own = ownResourcesOf(entry, transferYear, taxYear);
    return {
      geoId: entry.geoId,
      name: entry.name,
      partidoCode: entry.partidoCode,
      pathPrefix: paths[entry.geoId] ?? fallbackMunicipioPath(entry),
      autonomy: safeRatio(own, transfers),
      transfersPerCapita: safeRatio(transfers, population),
      ownResourcesPerCapita: safeRatio(own, population),
      population,
      rank: null,
      of: 0,
    };
  });
}

export function indicatorValue(row: ChoroplethRow, indicator: ChoroplethIndicator): number | null {
  switch (indicator) {
    case "autonomy":
      return usableNumber(row.autonomy);
    case "transfersPerCapita":
      return usableNumber(row.transfersPerCapita);
    case "ownResourcesPerCapita":
      return usableNumber(row.ownResourcesPerCapita);
    case "population":
      return usablePopulation(row.population);
    default: {
      const exhaustive: never = indicator;
      return exhaustive;
    }
  }
}

/** Rank 1 is the highest valued municipio. Ties share a rank. Missing values stay unranked. */
export function rankChoroplethRows(rows: readonly ChoroplethRow[], indicator: ChoroplethIndicator): ChoroplethRow[] {
  const valued = rows
    .map((row) => ({ geoId: row.geoId, value: indicatorValue(row, indicator) }))
    .filter((row): row is { geoId: string; value: number } => row.value != null)
    .sort((a, b) => b.value - a.value || a.geoId.localeCompare(b.geoId));
  const ranks = new Map<string, number>();
  let lastRank = 0;
  let lastValue: number | null = null;
  valued.forEach((row, index) => {
    if (lastValue == null || row.value !== lastValue) lastRank = index + 1;
    lastValue = row.value;
    ranks.set(row.geoId, lastRank);
  });
  const of = valued.length;
  return rows.map((row) => ({ ...row, rank: ranks.get(row.geoId) ?? null, of }));
}

export function localeTag(locale: Locale): string {
  return locale === "es" ? "es-AR" : "en-US";
}

export function indicatorLabel(indicator: ChoroplethIndicator, locale: Locale): string {
  switch (indicator) {
    case "autonomy":
      return locale === "es" ? "Autonomía fiscal" : "Fiscal autonomy";
    case "transfersPerCapita":
      return locale === "es" ? "Transferencias per cápita" : "Transfers per capita";
    case "ownResourcesPerCapita":
      return locale === "es" ? "Recursos propios per cápita" : "Own resources per capita";
    case "population":
      return locale === "es" ? "Población (Censo 2022)" : "Population (2022 census)";
    default: {
      const exhaustive: never = indicator;
      return exhaustive;
    }
  }
}

export function missingValueLabel(locale: Locale): string {
  return locale === "es" ? "Sin dato" : "No data";
}

export function formatChoroplethValue(
  indicator: ChoroplethIndicator,
  value: number | null | undefined,
  locale: Locale,
): string {
  if (!finite(value)) return missingValueLabel(locale);
  const tag = localeTag(locale);
  switch (indicator) {
    case "autonomy":
      return `${(value * 100).toLocaleString(tag, { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`;
    case "transfersPerCapita":
    case "ownResourcesPerCapita":
      return new Intl.NumberFormat(tag, {
        style: "currency",
        currency: "ARS",
        maximumFractionDigits: 2,
        minimumFractionDigits: 2,
      }).format(value);
    case "population":
      return new Intl.NumberFormat(tag, { maximumFractionDigits: 0 }).format(value);
    default: {
      const exhaustive: never = indicator;
      return exhaustive;
    }
  }
}

export function formatRank(rank: number | null, of: number, locale: Locale): string {
  if (rank == null || of <= 0) return missingValueLabel(locale);
  return locale === "es" ? `${rank} de ${of}` : `${rank} of ${of}`;
}

export function legendCaption(scale: ChoroplethScale, indicator: ChoroplethIndicator, locale: Locale): {
  min: string;
  median: string;
  max: string;
  missing: string;
} {
  return {
    min: formatChoroplethValue(indicator, scale.min, locale),
    median: formatChoroplethValue(indicator, scale.median, locale),
    max: formatChoroplethValue(indicator, scale.max, locale),
    missing: missingValueLabel(locale),
  };
}

export function classRangeLabel(
  scale: ChoroplethScale,
  classIndex: number,
  indicator: ChoroplethIndicator,
  locale: Locale,
): string {
  const start = scale.breaks[classIndex];
  const end = scale.breaks[classIndex + 1];
  if (start == null || end == null) return missingValueLabel(locale);
  return `${formatChoroplethValue(indicator, start, locale)} – ${formatChoroplethValue(indicator, end, locale)}`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function choroplethTooltipHtml(
  row: ChoroplethRow,
  indicator: ChoroplethIndicator,
  locale: Locale,
  href: string,
): string {
  const name = escapeHtml(row.name);
  const label = escapeHtml(indicatorLabel(indicator, locale));
  const value = escapeHtml(formatChoroplethValue(indicator, indicatorValue(row, indicator), locale));
  const rank = escapeHtml(formatRank(row.rank, row.of, locale));
  const rankLabel = locale === "es" ? "Puesto" : "Rank";
  const open = locale === "es" ? "Abrir municipio →" : "Open municipio →";
  const safeHref = escapeHtml(href);
  return (
    `<div style="font-family:inherit;min-width:180px;">` +
    `<div style="font-weight:600;">${name}</div>` +
    `<div style="color:#6b6b6b;font-size:11px;margin-top:2px;">${label}</div>` +
    `<div style="margin-top:4px;font-variant-numeric:tabular-nums;">${value}</div>` +
    `<div style="color:#6b6b6b;font-size:11px;margin-top:2px;">${rankLabel}: ${rank}</div>` +
    `<a href="${safeHref}" style="display:inline-block;margin-top:6px;font-size:11px;font-weight:600;color:var(--accent);text-transform:uppercase;letter-spacing:0.1em;">${open}</a>` +
    `</div>`
  );
}

export function choroplethAriaLabel(row: ChoroplethRow, indicator: ChoroplethIndicator, locale: Locale): string {
  const value = formatChoroplethValue(indicator, indicatorValue(row, indicator), locale);
  const rank = formatRank(row.rank, row.of, locale);
  return locale === "es"
    ? `${row.name}. ${indicatorLabel(indicator, locale)}: ${value}. Puesto: ${rank}.`
    : `${row.name}. ${indicatorLabel(indicator, locale)}: ${value}. Rank: ${rank}.`;
}
