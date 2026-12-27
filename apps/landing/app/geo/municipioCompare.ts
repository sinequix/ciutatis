// Pure helpers for comparing municipios and exporting their data. Kept free of
// React so the data scripts' tests can run them with plain Node.

export type CompareKey = "transferencias" | "tributos";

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
const csvCell = (value: string | number) => {
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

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
