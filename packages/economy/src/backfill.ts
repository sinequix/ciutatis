import { PUBLISHED_SERIES, UNOFFICIAL_SOURCE_ID } from "./catalog.js";
import { parseArgentinaDatos, parseBcraDetail, parseBcraFx, parseBondCsv, parseDatosGobAr, parseImfGrowth, parseWorldBank } from "./parse.js";
import type { EconomyStore, Observation, SeriesMeta, SnapshotFile, SourceRun } from "./types.js";
import { addDays, todayIso } from "./validate.js";

const USER_AGENT = "CiutatisEconomy/0.1 (+https://github.com/sinequix/ciutatis)";
const BOND_URL = "https://infra.datos.gob.ar/catalog/sspm/dataset/179/distribution/179.1/download/titulos-publicos.csv";
const REER_ID = "sspm.116.4_TCRZE_2015_D_36_4";
const DATOS_PAGE = 5000;
/** 100,000 rows: more than 270 years of a daily series. */
const DATOS_MAX_PAGES = 20;

export interface BackfillOptions {
  /** First day asked of the daily series. */
  from: string;
  /** First day asked of monthly and slower series. Defaults to `from`. */
  lowFrequencyFrom?: string;
  to?: string;
  vintage?: string;
  fetchImpl?: typeof fetch;
  /** Skip the 1.6 MB bond file when false. */
  bonds?: boolean;
  /** Series fetched at the same time inside one source. */
  concurrency?: number;
  /** Source ids to read. Every source when absent. */
  only?: string[];
  onProgress?: (line: string) => void;
}

interface SourceResult {
  series: SeriesMeta[];
  observations: Observation[];
  /** Series that failed inside a source that otherwise answered. */
  failed: string[];
}

async function getJson(url: string, fetchImpl: typeof fetch, attempts = 3): Promise<unknown> {
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { accept: "application/json", "user-agent": USER_AGENT },
        signal: AbortSignal.timeout(45_000),
      });
      if (!response.ok) throw new Error(`${response.status} ${url}`);
      return await response.json();
    } catch (error) {
      last = error;
      if (attempt < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
  throw last instanceof Error ? last : new Error(`fetch failed ${url}`);
}

async function bcraWindow(
  variableId: string,
  from: string,
  to: string,
  vintage: string,
  seriesId: string,
  fetchImpl: typeof fetch,
): Promise<Observation[]> {
  const rows: Observation[] = [];
  let cursor = from;
  while (cursor <= to) {
    const end = addDays(cursor, 700);
    const until = end < to ? end : to;
    const url = `https://api.bcra.gob.ar/estadisticas/v4.0/Monetarias/${variableId}?desde=${cursor}&hasta=${until}`;
    const body = (await getJson(url, fetchImpl)) as Parameters<typeof parseBcraDetail>[1];
    const parsed = parseBcraDetail(seriesId, body, vintage);
    if (parsed.length >= 1000 && cursor < until) {
      const span = Math.floor((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${cursor}T00:00:00Z`)) / 86_400_000);
      const mid = addDays(cursor, Math.max(1, Math.floor(span / 2)));
      rows.push(...(await bcraWindow(variableId, cursor, mid, vintage, seriesId, fetchImpl)));
      if (mid < until) {
        rows.push(...(await bcraWindow(variableId, addDays(mid, 1), until, vintage, seriesId, fetchImpl)));
      }
    } else {
      rows.push(...parsed);
    }
    cursor = addDays(until, 1);
  }
  return rows;
}

/** The Series de Tiempo API returns at most 5,000 rows, so a long daily series is read in pages by date. */
async function datosSeries(
  item: SeriesMeta,
  from: string,
  vintage: string,
  fetchImpl: typeof fetch,
): Promise<Observation[]> {
  const rows: Observation[] = [];
  let cursor = from;
  for (let page = 0; page < DATOS_MAX_PAGES; page += 1) {
    const url = `https://apis.datos.gob.ar/series/api/series/?ids=${encodeURIComponent(item.sourceKey)}&start_date=${cursor}&limit=${DATOS_PAGE}`;
    const body = (await getJson(url, fetchImpl)) as Parameters<typeof parseDatosGobAr>[1];
    const parsed = parseDatosGobAr(item.id, body, vintage);
    rows.push(...parsed);
    const received = body.data?.length ?? 0;
    const lastPeriod = body.data?.[received - 1]?.[0];
    if (received < DATOS_PAGE || !lastPeriod) return rows;
    // A full page that does not move the date forward would repeat for ever.
    if (lastPeriod < cursor) throw new Error(`a full page ends at ${lastPeriod}, before its start date ${cursor}`);
    cursor = addDays(lastPeriod, 1);
  }
  // The series is longer than the pages read. A cut history must not look complete, so the series fails.
  throw new Error(`more than ${DATOS_MAX_PAGES * DATOS_PAGE} rows. History cut at ${cursor}`);
}

async function eachSeries(
  items: SeriesMeta[],
  concurrency: number,
  read: (item: SeriesMeta) => Promise<Observation[]>,
  onProgress?: (line: string) => void,
): Promise<SourceResult> {
  const result: SourceResult = { series: [], observations: [], failed: [] };
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      if (!item) continue;
      try {
        const rows = await read(item);
        result.series.push(item);
        append(result.observations, rows);
        onProgress?.(`${item.id} ${rows.length}`);
      } catch (error) {
        const reason = error instanceof Error ? error.message : "fetch failed";
        result.failed.push(`${item.id}: ${reason}`);
        onProgress?.(`${item.id} FAILED ${reason}`);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, worker));
  return result;
}

async function runOne(
  sourceId: string,
  work: () => Promise<SourceResult>,
): Promise<{ run: SourceRun; series: SeriesMeta[]; observations: Observation[] }> {
  try {
    const result = await work();
    const ok = result.failed.length === 0;
    return {
      run: {
        sourceId,
        ok,
        detail: ok ? "fetched" : `partial. ${result.failed.join(" | ").slice(0, 400)}`,
        rows: result.observations.length,
      },
      series: result.series,
      observations: result.observations,
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "fetch failed";
    return { run: { sourceId, ok: false, detail, rows: 0 }, series: [], observations: [] };
  }
}

export async function backfill(store: EconomyStore, options: BackfillOptions): Promise<SnapshotFile> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const vintage = options.vintage ?? todayIso();
  const to = options.to ?? vintage;
  const lowFrom = options.lowFrequencyFrom ?? options.from;
  const concurrency = options.concurrency ?? 3;
  const startFor = (item: SeriesMeta): string => (item.frequency === "D" ? options.from : lowFrom);
  const series: SeriesMeta[] = [];
  const observations: Observation[] = [];
  const runs: SourceRun[] = [];

  /** Reads one source unless `only` leaves it out. */
  const source = async (sourceId: string, work: () => Promise<SourceResult>): Promise<void> => {
    if (options.only && !options.only.includes(sourceId)) return;
    absorb(await runOne(sourceId, work), series, observations, runs);
  };

  const bcraSeries = PUBLISHED_SERIES.filter((item) => item.sourceId === "bcra-monetarias");
  await source("bcra-monetarias", () =>
    eachSeries(
      bcraSeries,
      concurrency,
      (item) => bcraWindow(item.sourceKey, startFor(item), to, vintage, item.id, fetchImpl),
      options.onProgress,
    ),
  );

  const fxMeta = PUBLISHED_SERIES.find((item) => item.id === "bcra.cambiarias.USD");
  await source("bcra-cambiarias", async () => {
    const rows: Observation[] = [];
    let cursor = options.from;
    // The exchange-rate endpoint pages like the monetary one, so it is read in windows.
    while (cursor <= to) {
      const end = addDays(cursor, 365);
      const until = end < to ? end : to;
      const url = `https://api.bcra.gob.ar/estadisticascambiarias/v1.0/Cotizaciones/USD?fechaDesde=${cursor}&fechaHasta=${until}&limit=1000`;
      const body = (await getJson(url, fetchImpl)) as Parameters<typeof parseBcraFx>[0];
      rows.push(...parseBcraFx(body, vintage));
      cursor = addDays(until, 1);
    }
    return { series: fxMeta ? [fxMeta] : [], observations: rows, failed: [] };
  });

  const datos = PUBLISHED_SERIES.filter((item) => item.sourceId === "datosgobar-series");
  await source("datosgobar-series", () =>
    eachSeries(
      datos,
      Math.min(concurrency, 2),
      (item) => {
        // The real exchange rate needs its base years in the snapshot, so the
        // panel can rebase. It never starts later than 2015.
        const wanted = startFor(item);
        const start = item.id === REER_ID && wanted > "2015-01-01" ? "2015-01-01" : wanted;
        return datosSeries(item, start, vintage, fetchImpl);
      },
      options.onProgress,
    ),
  );

  const firstYear = `${lowFrom.slice(0, 4)}-01-01`;
  const imfMeta = PUBLISHED_SERIES.find((item) => item.id === "imf.NGDP_RPCH.ARG");
  await source("imf-datamapper", async () => {
    const body = (await getJson("https://www.imf.org/external/datamapper/api/v1/NGDP_RPCH/ARG", fetchImpl)) as Parameters<
      typeof parseImfGrowth
    >[0];
    const parsed = parseImfGrowth(body, vintage).filter((row) => row.period >= firstYear);
    return { series: imfMeta ? [imfMeta] : [], observations: parsed, failed: [] };
  });

  const worldBankSeries = PUBLISHED_SERIES.filter((item) => item.sourceId === "world-bank");
  await source("world-bank", () =>
    eachSeries(
      worldBankSeries,
      1,
      async (item) => {
        const url = `https://api.worldbank.org/v2/country/ARG/indicator/${item.sourceKey}?format=json&per_page=100`;
        const body = await getJson(url, fetchImpl);
        return parseWorldBank(item.id, body, vintage).filter((row) => row.period >= firstYear);
      },
      options.onProgress,
    ),
  );

  // One request per series returns its whole history. The source asks clients
  // to keep a copy and not repeat a query within about three hours.
  const relayed = PUBLISHED_SERIES.filter((item) => item.sourceId === UNOFFICIAL_SOURCE_ID);
  await source(UNOFFICIAL_SOURCE_ID, () =>
    eachSeries(
      relayed,
      1,
      async (item) => {
        const body = await getJson(`https://api.argentinadatos.com/v1/${item.sourceKey}`, fetchImpl);
        const start = startFor(item);
        return parseArgentinaDatos(item.id, body, vintage).filter((row) => row.period >= start && row.period <= to);
      },
      options.onProgress,
    ),
  );

  if (options.bonds !== false) {
    await source("sspm-bond-csv", async () => {
      const response = await fetchImpl(BOND_URL, { headers: { "user-agent": USER_AGENT } });
      if (!response.ok) throw new Error(`${response.status} ${BOND_URL}`);
      const csv = await response.text();
      const extracted = parseBondCsv(csv, vintage, { maxTickers: 8 });
      const last = extracted.observations.reduce((max, row) => (row.period > max ? row.period : max), "");
      const start = last ? addDays(last, -400) : options.from;
      return {
        series: extracted.series,
        observations: extracted.observations.filter((row) => row.period >= start),
        failed: [],
      };
    });
  }

  await store.upsertSeries(series);
  await store.upsertObservations(observations);
  return { generatedAt: new Date().toISOString(), vintage, series, observations, runs };
}

/** A source that answered for some series keeps those. Its run still says which ones failed. */
function absorb(
  result: { run: SourceRun; series: SeriesMeta[]; observations: Observation[] },
  series: SeriesMeta[],
  observations: Observation[],
  runs: SourceRun[],
): void {
  runs.push(result.run);
  append(series, result.series);
  append(observations, result.observations);
}

/** `target.push(...items)` passes every item as an argument and overflows the stack on a long history. */
function append<T>(target: T[], items: T[]): void {
  for (const item of items) target.push(item);
}
