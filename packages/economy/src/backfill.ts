import {
  BCB_SOURCE_ID,
  BYMA_HISTORY,
  BYMA_HISTORY_DAYS,
  BYMA_SOURCE_ID,
  BYMA_SPANS,
  BYMA_SWITCH_DAY,
  MERVAL_SPLICE_BASE,
  MERVAL_SPLICE_SOURCE_ID,
  COMMODITY_SOURCE_ID,
  DEBT_BULLETIN_SOURCE_ID,
  DEBT_QUARTERLY_PAGE,
  DEBT_QUARTERLY_SOURCE_ID,
  ECB_SOURCE_ID,
  FED_H10_SOURCE_ID,
  FED_H10_FRED_ID,
  MARKET_RELAY_SOURCE_ID,
  NYFED_SOURCE_ID,
  PANEL_INDEX_SOURCE_ID,
  TREASURY_SOURCE_ID,
  PUBLISHED_SERIES as CATALOG,
  RESTRICTED_SERIES,
  UNOFFICIAL_SOURCE_ID,
  WORLD_BANK_GEM_SOURCE_ID,
} from "./catalog.js";
import { debtRowFromKey, parseDebtBulletin } from "./debt-bulletin.js";
import {
  debtFigureObservations,
  debtHistoryObservations,
  debtQuarterlyFromKey,
  debtResidenceObservations,
  debtWorkbookLinks,
  parseDebtQuarterly,
  quarterStart,
  type DebtQuarterly,
} from "./debt-quarterly.js";
import {
  parseArgentinaDatos,
  parseBcraDetail,
  parseBcraFx,
  parseBondCsv,
  parseCommoditySheet,
  parseData912,
  parseDatosGobAr,
  parseImfGrowth,
  parseWorldBank,
  parseWorldBankMonthly,
} from "./parse.js";
import {
  PANEL_MIN_STOCKS,
  brazilDate,
  dayWindows,
  panelIndex,
  parseBcbSgs,
  parseBymaHistory,
  spliceIndex,
  parseEcbCsv,
  parseFredCsv,
  parseNyFedRates,
  parseTreasuryCsv,
} from "./markets.js";
import { readWorkbook, type Inflate } from "./xlsx.js";
import type { EconomyStore, Observation, SeriesMeta, SnapshotFile, SourceRun } from "./types.js";
import { addDays, todayInArgentina, todayIso } from "./validate.js";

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
  /** The moment of the run. The clock when absent; a test sets it. */
  now?: Date;
  fetchImpl?: typeof fetch;
  /** Skip the 1.6 MB bond file when false. */
  bonds?: boolean;
  /** Series fetched at the same time inside one source. */
  concurrency?: number;
  /** Source ids to read. Every source when absent. */
  only?: string[];
  /** Series ids to read. A source with none of them is skipped. Every series when absent. */
  series?: string[];
  /**
   * Also reads the series whose terms keep them private (`RESTRICTED_SERIES`). Off unless asked: what a run with it returns
   * must not be written anywhere public.
   */
  restricted?: boolean;
  /** Inflates the commodity spreadsheet. Without it that one source is reported as failed. */
  inflate?: Inflate;
  onProgress?: (line: string) => void;
}

interface SourceResult {
  series: SeriesMeta[];
  observations: Observation[];
  /** Series that failed inside a source that otherwise answered. */
  failed: string[];
}

/** An answer outside 200 to 299. The message is what the run reports; `status` lets a source tell a 404 from the rest. */
class HttpStatusError extends Error {
  readonly status: number;

  constructor(status: number, url: string) {
    super(`${status} ${url}`);
    this.name = "HttpStatusError";
    this.status = status;
  }
}

async function getJson(url: string, fetchImpl: typeof fetch, attempts = 3): Promise<unknown> {
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { accept: "application/json", "user-agent": USER_AGENT },
        signal: AbortSignal.timeout(45_000),
      });
      if (!response.ok) throw new HttpStatusError(response.status, url);
      return await response.json();
    } catch (error) {
      last = error;
      if (attempt < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
  throw last instanceof Error ? last : new Error(`fetch failed ${url}`);
}

/** `retryNotFound: false` is for a request where a 404 is an answer, so asking again would not change it. */
async function getText(url: string, fetchImpl: typeof fetch, accept: string, attempts = 3, retryNotFound = true): Promise<string> {
  let last: unknown;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        headers: { accept: `${accept}, */*`, "user-agent": USER_AGENT },
        signal: AbortSignal.timeout(45_000),
      });
      if (!response.ok) throw new HttpStatusError(response.status, url);
      return await response.text();
    } catch (error) {
      last = error;
      if (!retryNotFound && error instanceof HttpStatusError && error.status === 404) break;
      if (attempt < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
  }
  throw last instanceof Error ? last : new Error(`fetch failed ${url}`);
}

/** The BCB refuses a daily query of more than ten years. Nine years leaves room for the leap days. */
const BCB_DAILY_WINDOW_DAYS = 9 * 365;
const ECB_WINDOW_DAYS = 5 * 365;
/** First day each New York Fed rate exists. A search that starts earlier asks for years with no rate. */
const NYFED_FIRST_DAY: Record<string, string> = { "unsecured/effr": "2000-07-03", "secured/sofr": "2018-04-02" };
/**
 * Last month and day on which the Treasury may still have no file for the year that just began. It answers 404 for a year
 * until it publishes that year's first business day, which is 4 January at the latest. Three more days are margin.
 */
const TREASURY_NO_FILE_UNTIL = "01-07";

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
  const done = new Set<SeriesMeta>();
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      if (!item) continue;
      try {
        const rows = await read(item);
        done.add(item);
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
  // In the order asked, not the order the answers arrived in: two runs over the same data then write the same list.
  result.series = items.filter((item) => done.has(item));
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
  const vintage = options.vintage ?? todayIso(options.now);
  const to = options.to ?? vintage;
  const lowFrom = options.lowFrequencyFrom ?? options.from;
  const concurrency = options.concurrency ?? 3;
  const startFor = (item: SeriesMeta): string => (item.frequency === "D" ? options.from : lowFrom);
  const series: SeriesMeta[] = [];
  const observations: Observation[] = [];
  const runs: SourceRun[] = [];

  const PUBLISHED_SERIES = options.series ? CATALOG.filter((item) => options.series?.includes(item.id)) : CATALOG;
  const restricted = !options.restricted ? [] : options.series ? RESTRICTED_SERIES.filter((item) => options.series?.includes(item.id)) : RESTRICTED_SERIES;

  /** Reads one source unless `only` or `series` leaves it out. */
  const source = async (sourceId: string, work: () => Promise<SourceResult>): Promise<void> => {
    if (options.only && !options.only.includes(sourceId)) return;
    if (options.series && ![...PUBLISHED_SERIES, ...restricted].some((item) => item.sourceId === sourceId)) return;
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
    // The BCRA answers 400 to a day after today in Argentina. From 00:00 to 03:00 UTC, `to` can be that day.
    const today = todayInArgentina(options.now);
    const last = to < today ? to : today;
    let cursor = options.from;
    // The exchange-rate endpoint pages like the monetary one, so it is read in windows.
    while (cursor <= last) {
      const end = addDays(cursor, 365);
      const until = end < last ? end : last;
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

  // The Global Economic Monitor is another database of the same API (source 15) and it is monthly.
  const monitor = PUBLISHED_SERIES.filter((item) => item.sourceId === WORLD_BANK_GEM_SOURCE_ID);
  await source(WORLD_BANK_GEM_SOURCE_ID, () =>
    eachSeries(
      monitor,
      1,
      async (item) => {
        // Without a monthly date range the API answers with annual averages.
        const months = `${lowFrom.slice(0, 4)}M01:${to.slice(0, 4)}M12`;
        const url = `https://api.worldbank.org/v2/country/ARG/indicator/${item.sourceKey}?source=15&format=json&per_page=1000&date=${months}`;
        const body = await getJson(url, fetchImpl);
        return parseWorldBankMonthly(item.id, body, vintage).filter((row) => row.period >= lowFrom && row.period <= to);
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

  // One request per ticker returns its whole history.
  const quoted = PUBLISHED_SERIES.filter((item) => item.sourceId === MARKET_RELAY_SOURCE_ID);
  await source(MARKET_RELAY_SOURCE_ID, () =>
    eachSeries(
      quoted,
      1,
      async (item) => {
        const body = await getJson(`https://data912.com/historical/${item.sourceKey}`, fetchImpl);
        const start = startFor(item);
        return parseData912(item.id, body, vintage).filter((row) => row.period >= start && row.period <= to);
      },
      options.onProgress,
    ),
  );

  // One spreadsheet holds every commodity. Its address changes with each
  // edition, so it is read from the page that links to it.
  const commodities = PUBLISHED_SERIES.filter((item) => item.sourceId === COMMODITY_SOURCE_ID);
  await source(COMMODITY_SOURCE_ID, async () => {
    const inflate = options.inflate;
    if (!inflate) throw new Error("the commodity file is a zip: pass `inflate` to read it");
    const page = await fetchImpl("https://www.worldbank.org/en/research/commodity-markets", { headers: { "user-agent": USER_AGENT } });
    if (!page.ok) throw new Error(`${page.status} commodity-markets page`);
    const link = /https:\/\/thedocs\.worldbank\.org\/[^"'\s]+\/CMO-Historical-Data-Monthly\.xlsx/.exec(await page.text());
    if (!link) throw new Error("the page has no link to CMO-Historical-Data-Monthly.xlsx");
    const file = await fetchImpl(link[0], { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(90_000) });
    if (!file.ok) throw new Error(`${file.status} ${link[0]}`);
    const sheet = readWorkbook(new Uint8Array(await file.arrayBuffer()), inflate).find((item) => item.name.trim().toLowerCase() === "monthly prices");
    if (!sheet) throw new Error("the file has no sheet named Monthly Prices");
    const wanted = new Map(commodities.map((item) => [item.sourceKey.toLowerCase(), item.id]));
    const parsed = parseCommoditySheet(sheet.rows, wanted, vintage).filter((row) => row.period >= firstYear && row.period <= to);
    return { series: commodities, observations: parsed, failed: [] };
  });

  // The debt bulletin is one spreadsheet whose address changes with each
  // edition, so it is read from the page that links to it. The page writes the
  // host back.argentina.gob.ar, which refuses automated requests; the same path
  // on www.argentina.gob.ar answers.
  const debtSeries = PUBLISHED_SERIES.filter((item) => item.sourceId === DEBT_BULLETIN_SOURCE_ID);
  await source(DEBT_BULLETIN_SOURCE_ID, async () => {
    const inflate = options.inflate;
    if (!inflate) throw new Error("the debt bulletin is a zip: pass `inflate` to read it");
    const pageUrl = "https://www.argentina.gob.ar/economia/finanzas/datos-mensuales-de-la-deuda";
    const page = await fetchImpl(pageUrl, { headers: { "user-agent": USER_AGENT } });
    if (!page.ok) throw new Error(`${page.status} ${pageUrl}`);
    const link = /https:\/\/(?:back|www)\.argentina\.gob\.ar(\/sites\/default\/files\/boletin_mensual_[^"'\s<>]+\.xlsx)/.exec(await page.text());
    if (!link) throw new Error("the page has no link to boletin_mensual_*.xlsx");
    const fileUrl = `https://www.argentina.gob.ar${link[1]}`;
    const file = await fetchImpl(fileUrl, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(90_000) });
    if (!file.ok) throw new Error(`${file.status} ${fileUrl}`);
    const sheets = readWorkbook(new Uint8Array(await file.arrayBuffer()), inflate);
    const wanted = debtSeries.map((item) => debtRowFromKey(item.id, item.sourceKey));
    const parsed = parseDebtBulletin(sheets, wanted, vintage).filter((row) => row.period >= firstYear && row.period <= to);
    return { series: debtSeries, observations: parsed, failed: [] };
  });

  // The quarterly page links one workbook per quarter since 2019. Each gives one observation per
  // series, so every workbook is read, one request at a time: they are 1 to 2 MB each.
  const quarterlySeries = PUBLISHED_SERIES.filter((item) => item.sourceId === DEBT_QUARTERLY_SOURCE_ID);
  await source(DEBT_QUARTERLY_SOURCE_ID, async () => {
    const inflate = options.inflate;
    if (!inflate) throw new Error("the quarterly debt workbooks are zips: pass `inflate` to read them");
    const page = await fetchImpl(DEBT_QUARTERLY_PAGE, { headers: { "user-agent": USER_AGENT } });
    if (!page.ok) throw new Error(`${page.status} ${DEBT_QUARTERLY_PAGE}`);
    const links = debtWorkbookLinks(await page.text());
    if (links.length === 0) throw new Error("the page has no link to deuda_publica_*.xlsx");
    const wanted = quarterlySeries.map((item) => debtQuarterlyFromKey(item.id, item.sourceKey));
    const inRange = (row: Observation): boolean => row.period >= firstYear && row.period <= to;
    const result: SourceResult = { series: quarterlySeries, observations: [], failed: [] };
    let latest: DebtQuarterly | null = null;
    for (const link of links) {
      try {
        const file = await fetchImpl(link.url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(120_000) });
        if (!file.ok) throw new Error(`${file.status} ${link.url}`);
        const parsed = parseDebtQuarterly(readWorkbook(new Uint8Array(await file.arrayBuffer()), inflate));
        if (quarterStart(parsed.asOf) !== quarterStart(link.cutoff)) {
          throw new Error(`${link.name} is dated ${parsed.asOf} inside, not the quarter its name says`);
        }
        const rows = debtFigureObservations(parsed, wanted, vintage).filter(inRange);
        append(result.observations, rows);
        latest = parsed;
        // A figure a workbook does not print is a gap in that series, not a failed read.
        options.onProgress?.(`debt workbook ${parsed.asOf} ${rows.length}${parsed.gaps.length > 0 ? ` (not read: ${parsed.gaps.join("; ")})` : ""}`);
      } catch (error) {
        result.failed.push(`${link.cutoff}: ${error instanceof Error ? error.message : "fetch failed"}`);
      }
    }
    if (latest) {
      // The indicator sheet prints one value per year since 2000. The latest workbook fills the
      // quarters no workbook of its own covers; a quarter read from its own workbook is kept.
      const have = new Set(result.observations.map((row) => `${row.seriesId}|${row.period}`));
      append(result.observations, debtHistoryObservations(latest, wanted, vintage, have).filter(inRange));
      // Sheet A.4.5 reprints every quarter since 1994, so its history is taken from the latest workbook alone.
      append(result.observations, debtResidenceObservations(latest, wanted, vintage).filter(inRange));
    }
    return result;
  });

  // One CSV per calendar year holds every maturity, so a year is read once for both series.
  const yields = PUBLISHED_SERIES.filter((item) => item.sourceId === TREASURY_SOURCE_ID);
  await source(TREASURY_SOURCE_ID, async () => {
    const columns = Object.fromEntries(yields.map((item) => [item.id, item.sourceKey]));
    const result: SourceResult = { series: yields, observations: [], failed: [] };
    const lastYear = Number(to.slice(0, 4));
    const yearJustBegan = to.slice(5) <= TREASURY_NO_FILE_UNTIL;
    for (let year = Number(options.from.slice(0, 4)); year <= lastYear; year += 1) {
      const url = `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/${year}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${year}&page&_format=csv`;
      // In the first days of January the year has no file yet, so it has no rows to read. Any other 404 is a fault.
      const mayHaveNoFile = year === lastYear && yearJustBegan;
      try {
        const rows = parseTreasuryCsv(await getText(url, fetchImpl, "text/csv", 3, !mayHaveNoFile), columns, vintage);
        append(result.observations, rows.filter((row) => row.period >= options.from && row.period <= to));
        options.onProgress?.(`treasury ${year} ${rows.length}`);
      } catch (error) {
        if (mayHaveNoFile && error instanceof HttpStatusError && error.status === 404) {
          options.onProgress?.(`treasury ${year} no rows yet`);
          continue;
        }
        result.failed.push(`${year}: ${error instanceof Error ? error.message : "fetch failed"}`);
      }
    }
    return result;
  });

  // The rate search takes a date range. Its limit on the length of a range is not documented, so it is read three years at a time.
  const rates = PUBLISHED_SERIES.filter((item) => item.sourceId === NYFED_SOURCE_ID);
  await source(NYFED_SOURCE_ID, () =>
    eachSeries(
      rates,
      1,
      async (item) => {
        const first = NYFED_FIRST_DAY[item.sourceKey] ?? options.from;
        const rows: Observation[] = [];
        for (const window of dayWindows(options.from > first ? options.from : first, to, 3 * 365)) {
          const url = `https://markets.newyorkfed.org/api/rates/${item.sourceKey}/search.json?startDate=${window.from}&endDate=${window.to}`;
          append(rows, parseNyFedRates(item.id, await getJson(url, fetchImpl), vintage));
        }
        return rows;
      },
      options.onProgress,
    ),
  );

  const dollar = PUBLISHED_SERIES.find((item) => item.sourceId === FED_H10_SOURCE_ID);
  await source(FED_H10_SOURCE_ID, async () => {
    if (!dollar) return { series: [], observations: [], failed: [] };
    // FRED carries the H.10 column unchanged. The Board's own download stopped carrying it on 2026-12-28.
    const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${FED_H10_FRED_ID}&cosd=${options.from}&coed=${to}`;
    const rows = parseFredCsv(await getText(url, fetchImpl, "text/csv"), dollar.id, FED_H10_FRED_ID, vintage);
    return { series: [dollar], observations: rows.filter((row) => row.period >= options.from && row.period <= to), failed: [] };
  });

  const euro = PUBLISHED_SERIES.find((item) => item.sourceId === ECB_SOURCE_ID);
  await source(ECB_SOURCE_ID, async () => {
    if (!euro) return { series: [], observations: [], failed: [] };
    // The whole history in one answer took 51 s on 2026-12-19, past what a request here waits. Five years at a time answer in a few seconds.
    const observations: Observation[] = [];
    for (const window of dayWindows(options.from, to, ECB_WINDOW_DAYS)) {
      const url = `https://data-api.ecb.europa.eu/service/data/EXR/${euro.sourceKey}?startPeriod=${window.from}&endPeriod=${window.to}&format=csvdata`;
      observations.push(...parseEcbCsv(await getText(url, fetchImpl, "text/csv"), euro.id, vintage));
    }
    return { series: [euro], observations, failed: [] };
  });

  // The SGS API refuses a daily query longer than ten years, so a daily series is read nine years at a time.
  const brazil = PUBLISHED_SERIES.filter((item) => item.sourceId === BCB_SOURCE_ID);
  await source(BCB_SOURCE_ID, () =>
    eachSeries(
      brazil,
      1,
      async (item) => {
        const start = startFor(item);
        const spans = item.frequency === "D" ? dayWindows(start, to, BCB_DAILY_WINDOW_DAYS) : [{ from: start, to }];
        const rows: Observation[] = [];
        let answered = false;
        let refused: unknown;
        for (const window of spans) {
          const url = `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${item.sourceKey}/dados?formato=json&dataInicial=${brazilDate(window.from)}&dataFinal=${brazilDate(window.to)}`;
          try {
            append(rows, parseBcbSgs(item.id, await getJson(url, fetchImpl), vintage, to));
            answered = true;
          } catch (error) {
            // How the API answers a window before the series begins is not documented. A window that fails before the first
            // row is skipped; one that fails after data was read, or every window failing, fails the series.
            if (rows.length > 0) throw error;
            refused = error;
          }
        }
        if (!answered) throw refused instanceof Error ? refused : new Error(`no answer for ${item.id}`);
        return rows.filter((row) => row.period >= start);
      },
      options.onProgress,
    ),
  );

  // The panel index is calculated from the stock closes of the data912 read above, and from a read of its own for any
  // stock that was not read in this run.
  const panel = PUBLISHED_SERIES.find((item) => item.sourceId === PANEL_INDEX_SOURCE_ID);
  await source(PANEL_INDEX_SOURCE_ID, async () => {
    if (!panel) return { series: [], observations: [], failed: [] };
    const stocks = CATALOG.filter((item) => item.sourceId === MARKET_RELAY_SOURCE_ID && item.sourceKey.startsWith("stocks/"));
    // A stock read earlier in this run is used as read. Every other stock is fetched here, so a partial read of
    // data912 does not give an index built from a subset. A fetch that fails fails the index.
    const read = new Set(series.map((item) => item.id));
    const closes = observations.filter((row) => read.has(row.seriesId) && stocks.some((item) => item.id === row.seriesId));
    for (const item of stocks.filter((stock) => !read.has(stock.id))) {
      const body = await getJson(`https://data912.com/historical/${item.sourceKey}`, fetchImpl);
      append(closes, parseData912(item.id, body, vintage).filter((row) => row.period >= options.from && row.period <= to));
    }
    const index = panelIndex(panel.id, closes, vintage);
    if (index.length === 0) throw new Error(`no day with ${PANEL_MIN_STOCKS} stocks that have a close`);
    return { series: [panel], observations: index, failed: [] };
  });

  // The indices of the exchange, from its open site. One request per index returns what the site keeps, about two years.
  // Asked one at a time and a second apart: the site is a courtesy of BYMA, not an API.
  // Two series share each symbol (the index before 2026-10-19 and the one after), so a symbol is asked once.
  const bymaSeries = restricted.filter((item) => item.sourceId === BYMA_SOURCE_ID);
  const bymaAnswers = new Map<string, Promise<unknown>>();
  const bymaHistory = (symbol: string): Promise<unknown> => {
    const seconds = (day: string) => Math.floor(Date.parse(`${day}T00:00:00Z`) / 1000);
    // No further back than the site's own chart asks.
    const until = addDays(to, 1);
    const oldest = addDays(until, -BYMA_HISTORY_DAYS);
    const url = `${BYMA_HISTORY}?symbol=${encodeURIComponent(symbol)}&resolution=D&from=${seconds(options.from > oldest ? options.from : oldest)}&to=${seconds(until)}`;
    const asked = bymaAnswers.get(symbol) ?? getJson(url, fetchImpl).then(async (body) => (await new Promise((resolve) => setTimeout(resolve, 1000)), body));
    bymaAnswers.set(symbol, asked);
    return asked;
  };
  const bymaRows = async (item: SeriesMeta): Promise<Observation[]> => {
    const early = BYMA_SPANS[item.id] === "before-switch";
    return parseBymaHistory(item.id, await bymaHistory(item.sourceKey), vintage).filter(
      (row) => row.period >= options.from && row.period <= to && (early ? row.period < BYMA_SWITCH_DAY : row.period >= BYMA_SWITCH_DAY),
    );
  };
  if (bymaSeries.length > 0) await source(BYMA_SOURCE_ID, () => eachSeries(bymaSeries, 1, bymaRows, options.onProgress));

  // The joined Merval is calculated from the two series above: those read in this run, or a read of its own.
  const splice = restricted.find((item) => item.sourceId === MERVAL_SPLICE_SOURCE_ID);
  if (splice) {
    await source(MERVAL_SPLICE_SOURCE_ID, async () => {
      const [earlierId, laterId] = splice.sourceKey.split("+");
      const part = async (id: string | undefined): Promise<Observation[]> => {
        const meta = RESTRICTED_SERIES.find((item) => item.id === id);
        if (!meta) throw new Error(`no series ${id} to join`);
        const read = observations.filter((row) => row.seriesId === meta.id);
        return read.length > 0 ? read : bymaRows(meta);
      };
      const joined = spliceIndex(splice.id, await part(earlierId), await part(laterId), MERVAL_SPLICE_BASE, vintage);
      if (joined.length === 0) throw new Error("the two Merval series do not meet: nothing to join");
      return { series: [splice], observations: joined, failed: [] };
    });
  }

  if (options.bonds !== false && !options.series) {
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
