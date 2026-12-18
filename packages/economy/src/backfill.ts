import { PUBLISHED_SERIES } from "./catalog.js";
import { parseBcraDetail, parseBcraFx, parseBondCsv, parseDatosGobAr, parseImfGrowth, parseWorldBankGrowth } from "./parse.js";
import type { EconomyStore, Observation, SeriesMeta, SnapshotFile, SourceRun } from "./types.js";
import { addDays, todayIso } from "./validate.js";

const USER_AGENT = "CiutatisEconomy/0.1 (+https://github.com/sinequix/ciutatis)";
const BOND_URL = "https://infra.datos.gob.ar/catalog/sspm/dataset/179/distribution/179.1/download/titulos-publicos.csv";

export interface BackfillOptions {
  from: string;
  to?: string;
  vintage?: string;
  fetchImpl?: typeof fetch;
  /** Skip the 1.6 MB bond file when false. */
  bonds?: boolean;
}

async function getJson(url: string, fetchImpl: typeof fetch): Promise<unknown> {
  const response = await fetchImpl(url, { headers: { accept: "application/json", "user-agent": USER_AGENT } });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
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

async function runOne(
  sourceId: string,
  work: () => Promise<{ series: SeriesMeta[]; observations: Observation[] }>,
): Promise<{ run: SourceRun; series: SeriesMeta[]; observations: Observation[] }> {
  try {
    const result = await work();
    return {
      run: { sourceId, ok: true, detail: "fetched", rows: result.observations.length },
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
  const series: SeriesMeta[] = [];
  const observations: Observation[] = [];
  const runs: SourceRun[] = [];

  const bcraSeries = PUBLISHED_SERIES.filter((item) => item.sourceId === "bcra-monetarias");
  const bcra = await runOne("bcra-monetarias", async () => {
    const rows: Observation[] = [];
    for (const item of bcraSeries) {
      rows.push(...(await bcraWindow(item.sourceKey, options.from, to, vintage, item.id, fetchImpl)));
    }
    return { series: bcraSeries, observations: rows };
  });
  absorb(bcra, series, observations, runs);

  const fxMeta = PUBLISHED_SERIES.find((item) => item.id === "bcra.cambiarias.USD");
  const fx = await runOne("bcra-cambiarias", async () => {
    const url = `https://api.bcra.gob.ar/estadisticascambiarias/v1.0/Cotizaciones/USD?fechaDesde=${options.from}&fechaHasta=${to}`;
    const body = (await getJson(url, fetchImpl)) as Parameters<typeof parseBcraFx>[0];
    return { series: fxMeta ? [fxMeta] : [], observations: parseBcraFx(body, vintage) };
  });
  absorb(fx, series, observations, runs);

  const datos = PUBLISHED_SERIES.filter((item) => item.sourceId === "datosgobar-series");
  const datosRun = await runOne("datosgobar-series", async () => {
    const rows: Observation[] = [];
    for (const item of datos) {
      // The real exchange rate needs its base years in the snapshot, so the
      // panel can rebase. The other SSPM series stay inside the phase window.
      const start = item.id === "sspm.116.4_TCRZE_2015_D_36_4" ? "2015-01-01" : options.from;
      const url = `https://apis.datos.gob.ar/series/api/series/?ids=${encodeURIComponent(item.sourceKey)}&start_date=${start}&limit=5000`;
      const body = (await getJson(url, fetchImpl)) as Parameters<typeof parseDatosGobAr>[1];
      rows.push(...parseDatosGobAr(item.id, body, vintage));
    }
    return { series: datos, observations: rows };
  });
  absorb(datosRun, series, observations, runs);

  const imfMeta = PUBLISHED_SERIES.find((item) => item.id === "imf.NGDP_RPCH.ARG");
  const imf = await runOne("imf-datamapper", async () => {
    const body = (await getJson("https://www.imf.org/external/datamapper/api/v1/NGDP_RPCH/ARG", fetchImpl)) as Parameters<
      typeof parseImfGrowth
    >[0];
    const parsed = parseImfGrowth(body, vintage).filter((row) => row.period >= `${options.from.slice(0, 4)}-01-01`);
    return { series: imfMeta ? [imfMeta] : [], observations: parsed };
  });
  absorb(imf, series, observations, runs);

  const wbMeta = PUBLISHED_SERIES.find((item) => item.id === "wb.NY.GDP.MKTP.KD.ZG.ARG");
  const worldBank = await runOne("world-bank", async () => {
    const url = "https://api.worldbank.org/v2/country/ARG/indicator/NY.GDP.MKTP.KD.ZG?format=json&per_page=80";
    const body = await getJson(url, fetchImpl);
    const parsed = parseWorldBankGrowth(body, vintage).filter((row) => row.period >= `${options.from.slice(0, 4)}-01-01`);
    return { series: wbMeta ? [wbMeta] : [], observations: parsed };
  });
  absorb(worldBank, series, observations, runs);

  if (options.bonds !== false) {
    const bonds = await runOne("sspm-bond-csv", async () => {
      const response = await fetchImpl(BOND_URL, { headers: { "user-agent": USER_AGENT } });
      if (!response.ok) throw new Error(`${response.status} ${BOND_URL}`);
      const csv = await response.text();
      const extracted = parseBondCsv(csv, vintage, { maxTickers: 8 });
      const last = extracted.observations.reduce((max, row) => (row.period > max ? row.period : max), "");
      const start = last ? addDays(last, -400) : options.from;
      return {
        series: extracted.series,
        observations: extracted.observations.filter((row) => row.period >= start),
      };
    });
    absorb(bonds, series, observations, runs);
  }

  await store.upsertSeries(series);
  await store.upsertObservations(observations);
  return { generatedAt: new Date().toISOString(), vintage, series, observations, runs };
}

function absorb(
  result: { run: SourceRun; series: SeriesMeta[]; observations: Observation[] },
  series: SeriesMeta[],
  observations: Observation[],
  runs: SourceRun[],
): void {
  runs.push(result.run);
  if (!result.run.ok) return;
  series.push(...result.series);
  observations.push(...result.observations);
}
