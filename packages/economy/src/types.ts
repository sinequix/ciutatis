export type Frequency = "D" | "M" | "Q" | "A";

export type DefinitionGroup = "reserves" | "fx" | "fiscal" | "debt" | "activity";

export type DefinitionRole = "published" | "reconstruction" | "unavailable";

export interface SeriesMeta {
  id: string;
  sourceId: string;
  sourceKey: string;
  title: string;
  unit: string;
  frequency: Frequency;
  formula: string;
  methodology: string;
  group: DefinitionGroup;
  role: DefinitionRole;
  license: string;
  publisher: string;
  termsUrl: string;
  datasetUrl: string;
}

export interface Observation {
  seriesId: string;
  period: string;
  vintage: string;
  value: number;
}

export interface DefinitionRecord {
  id: string;
  group: DefinitionGroup;
  title: string;
  formula: string;
  seriesId: string | null;
  role: DefinitionRole;
  publisher: string;
  license: string;
  datasetUrl: string;
  /** Why this definition has no number. Null when a series is connected. */
  gap: string | null;
}

export interface SourceRun {
  sourceId: string;
  ok: boolean;
  detail: string;
  rows: number;
}

export interface SnapshotFile {
  generatedAt: string;
  vintage: string;
  series: SeriesMeta[];
  observations: Observation[];
  runs: SourceRun[];
}

export interface ObservationQuery {
  seriesIds: string[];
  from?: string;
  to?: string;
  /** `latest` keeps the greatest vintage for each period. */
  vintage?: string;
  limit?: number;
}

export interface ObservationPage {
  observations: Observation[];
  truncated: boolean;
}

export interface UpsertCounts {
  inserted: number;
  updated: number;
  unchanged: number;
}

export interface EconomyStore {
  upsertSeries(series: SeriesMeta[]): Promise<void>;
  upsertObservations(rows: Observation[]): Promise<UpsertCounts>;
  listSeries(group?: DefinitionGroup): Promise<SeriesMeta[]>;
  getSeries(id: string): Promise<SeriesMeta | undefined>;
  observations(query: ObservationQuery): Promise<ObservationPage>;
  countSeries(): Promise<number>;
}

export interface ViewState {
  group: DefinitionGroup;
  seriesIds: string[];
  from?: string;
  to?: string;
  baseYear?: number;
  bridgeDate?: string;
  fxShockPct?: number;
  pesoStock?: number;
}

export interface Citation {
  seriesId: string;
  title: string;
  publisher: string;
  period: string;
  vintage: string;
  value: number;
  unit: string;
}

export interface BridgeStep {
  id: string;
  title: string;
  operation: "total" | "subtract" | "remainder" | "alternate";
  value: number | null;
  note: string;
}

export interface SimulationPoint {
  period: string;
  value: number;
}

export interface SimulationSeries {
  id: string;
  title: string;
  points: SimulationPoint[];
}

export interface SimulationResult {
  kind: "fx-rebase" | "fx-shock-debt" | "reserve-purchases-off";
  label: string;
  formula: string;
  series: SimulationSeries[];
  notes: string[];
}

export interface GuideReply {
  text: string;
  citations: Citation[];
  view: ViewState;
  simulation: SimulationResult | null;
}

export const MAX_SERIES_IDS = 12;
export const MAX_OBSERVATIONS = 5000;
export const MAX_GUIDE_CHARS = 500;
export const RATE_LIMIT = 30;
export const RATE_WINDOW_MS = 10 * 60 * 1000;
