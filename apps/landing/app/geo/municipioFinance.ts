// Pure helpers for municipal finance display: per inhabitant, inflation
// adjustment, and fiscal autonomy. Kept free of React so the civic-data
// tests can run them with plain Node.

export type AmountMode = "nominal" | "real" | "perCapita";

export interface PopulationLike {
  census?: { year: number; value: number }[];
  latestProjection?: { year: number; value: number } | null;
}

export interface YearAmount {
  year: number;
  monthsReported: number;
  total: number;
  byConcept: Record<string, number>;
}

export interface IpcIndex {
  schema: string;
  seriesId: string;
  title: string;
  publisher: string;
  license: string;
  datasetUrl: string;
  unit: string;
  baseYear: number;
  months: Record<string, number>;
  years: Record<string, { average: number; months: number }>;
}

export const OWN_RESOURCE_CONCEPT = "Descentralización Tributaria";
export const CENSUS_2022 = 2022;

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Division that never returns NaN or Infinity. */
export function safeRatio(numerator: number | null | undefined, denominator: number | null | undefined): number | null {
  if (!finite(numerator) || !finite(denominator) || denominator === 0) return null;
  const value = numerator / denominator;
  return Number.isFinite(value) ? value : null;
}

export function usablePopulation(value: number | null | undefined): number | null {
  if (!finite(value) || value <= 0) return null;
  return value;
}

// Prefer the figure for the same year (census or the latest projection).
// Otherwise use Censo 2022, then the latest census, then the latest projection.
export function populationForYear(population: PopulationLike | null | undefined, year?: number): { year: number; value: number; census: boolean } | null {
  if (!population) return null;
  const census = population.census ?? [];
  if (year != null) {
    const sameCensus = census.find((row) => row.year === year);
    const sameValue = usablePopulation(sameCensus?.value);
    if (sameCensus && sameValue != null) return { year: sameCensus.year, value: sameValue, census: true };
    const projection = population.latestProjection;
    const projected = usablePopulation(projection?.value);
    if (projection && projection.year === year && projected != null) {
      return { year: projection.year, value: projected, census: false };
    }
  }
  const census2022 = census.find((row) => row.year === CENSUS_2022);
  const census2022Value = usablePopulation(census2022?.value);
  if (census2022 && census2022Value != null) return { year: census2022.year, value: census2022Value, census: true };
  const latestCensus = [...census].reverse().find((row) => usablePopulation(row.value) != null);
  if (latestCensus) return { year: latestCensus.year, value: latestCensus.value, census: true };
  const projection = population.latestProjection;
  const projected = usablePopulation(projection?.value);
  if (projection && projected != null) return { year: projection.year, value: projected, census: false };
  return null;
}

export function perCapitaAmount(amount: number | null | undefined, population: number | null | undefined): number | null {
  return safeRatio(amount, usablePopulation(population));
}

// Provincial-origin fiscal autonomy from the PBA transfer series:
// Descentralización Tributaria (taxes the municipio collects) divided by
// total provincial transfers of that year. The decentralized-tax series is
// the same money, so it is a fallback when the concept is missing, never
// added on top of transfers.
export function ownResourcesOfYear(transferYear: YearAmount | undefined, taxYear?: YearAmount): number | null {
  const fromConcept = transferYear?.byConcept?.[OWN_RESOURCE_CONCEPT];
  if (finite(fromConcept)) return fromConcept;
  if (taxYear && finite(taxYear.total) && transferYear && taxYear.year === transferYear.year) return taxYear.total;
  if (!transferYear && taxYear && finite(taxYear.total)) return taxYear.total;
  return null;
}

export function fiscalAutonomy(ownResources: number | null | undefined, totalResources: number | null | undefined): number | null {
  return safeRatio(ownResources, totalResources);
}

export function fiscalAutonomyOfYear(transferYear: YearAmount | undefined, taxYear?: YearAmount): number | null {
  if (!transferYear) return null;
  return fiscalAutonomy(ownResourcesOfYear(transferYear, taxYear), transferYear.total);
}

export function ipcYearAverage(ipc: IpcIndex | null | undefined, year: number, monthsReported = 12): number | null {
  const row = ipc?.years?.[String(year)];
  if (!row || !finite(row.average) || row.average <= 0) return null;
  if (monthsReported >= 12 && row.months < 12) return null;
  if (row.months <= 0) return null;
  return row.average;
}

export function ipcMonth(ipc: IpcIndex | null | undefined, month: string): number | null {
  const value = ipc?.months?.[month];
  if (!finite(value) || value <= 0) return null;
  return value;
}

export function ipcBaseAverage(ipc: IpcIndex | null | undefined): number | null {
  if (!ipc) return null;
  return ipcYearAverage(ipc, ipc.baseYear, 12);
}

// Constant pesos of the IPC base year: nominal × (IPC base / IPC of the period).
export function deflateAmount(amount: number | null | undefined, periodIpc: number | null | undefined, baseIpc: number | null | undefined): number | null {
  if (!finite(amount) || !finite(periodIpc) || periodIpc <= 0) return null;
  return safeRatio(amount * (baseIpc ?? Number.NaN), periodIpc);
}

export function scaleYearAmount(
  amount: number,
  mode: AmountMode,
  options: {
    year: number;
    monthsReported: number;
    population?: PopulationLike | null;
    ipc?: IpcIndex | null;
  },
): number | null {
  if (!finite(amount)) return null;
  switch (mode) {
    case "nominal":
      return amount;
    case "real":
      return deflateAmount(amount, ipcYearAverage(options.ipc, options.year, options.monthsReported), ipcBaseAverage(options.ipc));
    case "perCapita": {
      const people = populationForYear(options.population, options.year);
      return perCapitaAmount(amount, people?.value);
    }
    default: {
      const exhaustive: never = mode;
      return exhaustive;
    }
  }
}

export function scaleMonthAmount(
  amount: number,
  month: string,
  mode: AmountMode,
  options: {
    year: number;
    population?: PopulationLike | null;
    ipc?: IpcIndex | null;
  },
): number | null {
  if (!finite(amount)) return null;
  switch (mode) {
    case "nominal":
      return amount;
    case "real":
      return deflateAmount(amount, ipcMonth(options.ipc, month), ipcBaseAverage(options.ipc));
    case "perCapita": {
      const people = populationForYear(options.population, options.year);
      return perCapitaAmount(amount, people?.value);
    }
    default: {
      const exhaustive: never = mode;
      return exhaustive;
    }
  }
}
