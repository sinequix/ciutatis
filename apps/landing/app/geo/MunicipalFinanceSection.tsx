"use client";

// Public data of a municipio (population, provincial transfers and taxes, and
// where its norms are published), from the open-data files that
// scripts/civic-data builds into public/data/municipios/. Renders nothing when
// no file exists for this entity, so it is safe on every geo page.
// Amounts can be shown as published (nominal), in constant pesos of the IPC
// base year, or per inhabitant. Missing population or IPC never becomes NaN.

import { useEffect, useMemo, useState } from "react";
import { Download, ExternalLink, Landmark, ScrollText, Users } from "lucide-react";

import type { Locale } from "../../lib/routes";
import {
  buildMunicipalFiscalExport,
  fiscalExportFilename,
  municipalFiscalCsv,
  municipalFiscalJson,
  type MunicipalFiscalExport,
} from "../../lib/municipal-fiscal-export";
import MunicipioComparison from "./MunicipioComparison";
import {
  fiscalAutonomyOfYear,
  ownResourcesOfYear,
  populationForYear,
  scaleMonthAmount,
  scaleYearAmount,
  type AmountMode,
  type IpcIndex,
  type PopulationLike,
} from "./municipioFinance";

type SeriesKey = "transferencias" | "tributos";

interface SourceMeta {
  id: string;
  title: string;
  publisher: string;
  license: string;
  datasetUrl: string;
  retrievedAt: string;
  coverage: { from: string; to: string } | null;
}

interface YearRow {
  year: number;
  monthsReported: number;
  total: number;
  byConcept: Record<string, number>;
}

interface Series {
  source: SourceMeta;
  years: YearRow[];
  recentMonths: { month: string; total: number }[];
}

interface Population extends PopulationLike {
  source: Omit<SourceMeta, "coverage">;
  census: { year: number; value: number }[];
  latestProjection: { year: number; value: number } | null;
}

const IPC_PATH = "/data/municipios/ipc.json";
const AMOUNT_MODES: AmountMode[] = ["nominal", "real", "perCapita"];

export interface MunicipioFinance {
  schema: string;
  geoId: string;
  name: string;
  province?: string;
  partidoCode?: string;
  currency: string;
  amounts: "nominal";
  series: Partial<Record<SeriesKey, Series>>;
  population?: Population;
}

// Municipal official bulletins (SIBOM, Provincia de Buenos Aires), by geo id.
// Ids come from https://sibom.slyt.gba.gob.ar/cities; add one per checked municipio.
const SIBOM_CITY_IDS: Record<string, number> = {
  "ar:060791": 121, // Tandil
};

const copy = {
  en: {
    eyebrow: "Public data",
    title: (name: string) => `Public data of ${name}`,
    populationTitle: "Population",
    census: (year: number) => `Census ${year}`,
    growth: (pct: string, from: number) => `${pct} since ${from}`,
    projection: (year: number) => `Projection ${year}`,
    financeTitle: "Revenue of provincial origin",
    amountMode: "How to read the amounts",
    modeNominal: "Nominal",
    modeReal: "Real",
    modePerCapita: "Per inhabitant",
    introNominal:
      "Monthly transfers from the Province of Buenos Aires (revenue sharing and special funds) and provincial taxes collected by the municipio. Figures in current pesos, not adjusted for inflation.",
    introReal: (year: number) =>
      `The same amounts in constant pesos of ${year}, adjusted with the national CPI (INDEC). A partial year uses the average of the CPI months available for that year. Years before the CPI series, or without a usable price index, stay blank.`,
    introPerCapita:
      "The same amounts divided by population. The page uses the figure for that year when it exists, otherwise the 2022 census, otherwise the latest available count. A year-to-year change can therefore mix a projection with the census. A missing or zero population stays blank.",
    realUnavailable: "Constant-peso figures need the national CPI file. Nominal amounts are shown instead.",
    perCapitaUnavailable: "This municipio has no usable population figure, so per-inhabitant amounts stay blank.",
    autonomyTitle: "Fiscal autonomy of provincial-origin revenue",
    autonomyValue: (year: number) => `Decentralized taxes as a share of transfers, ${year}`,
    autonomyFormula:
      "Fiscal autonomy here is Descentralización Tributaria divided by total provincial transfers of the same year. Those decentralized taxes are the closest own-collection figure in this provincial dataset. Municipal fees and other local revenue are not in these files, so this is not the autonomy of the whole municipal budget.",
    autonomyMissing: "The ratio stays blank when total transfers are missing or zero.",
    autonomyOwn: "Decentralized taxes",
    autonomyTotal: "Provincial transfers",
    unavailable: "—",
    normsTitle: "Norms and official bulletin",
    normsBody:
      "Ordinances, decrees and resolutions of the municipio are published in its official bulletin on SIBOM, the Province's municipal bulletin system.",
    normsLink: "Open the municipal bulletin",
    transferencias: "Provincial transfers",
    tributos: "Decentralized provincial taxes",
    lastYear: (year: number) => `Total ${year}`,
    partialYear: (year: number, months: number) => `${year} so far (${months} months)`,
    previous: (year: number, pct: string) => `${pct} vs ${year}`,
    breakdown: (year: number) => `Breakdown ${year}`,
    recent: "Last months",
    month: "Month",
    amount: "Amount",
    source: "Source",
    license: "License",
    coverage: "Data from",
    retrieved: "Retrieved",
    downloadCsv: "Download CSV",
    downloadJson: "Download JSON",
    dictionarySummary: "Data dictionary and license",
    dictionaryIntro: "The CSV and JSON files include these fields, the official source, and the open license.",
    dataset: "Open the dataset",
    to: "to",
    ipcSource: "IPC",
  },
  es: {
    eyebrow: "Datos públicos",
    title: (name: string) => `Datos públicos de ${name}`,
    populationTitle: "Población",
    census: (year: number) => `Censo ${year}`,
    growth: (pct: string, from: number) => `${pct} desde ${from}`,
    projection: (year: number) => `Proyección ${year}`,
    financeTitle: "Recursos de origen provincial",
    amountMode: "Cómo leer los montos",
    modeNominal: "Nominal",
    modeReal: "Real",
    modePerCapita: "Por habitante",
    introReal: (year: number) =>
      `Los mismos montos en pesos constantes de ${year}, ajustados con el IPC nacional (INDEC). Un año parcial usa el promedio de los meses de IPC disponibles de ese año. Los años anteriores a la serie del IPC, o sin un índice usable, quedan en blanco.`,
    introPerCapita:
      "Los mismos montos divididos por la población. La página usa el dato de ese año cuando existe; si no, el Censo 2022; si no, el último recuento disponible. Por eso un cambio de un año a otro puede mezclar una proyección con el censo. Si falta la población o es cero, el valor queda en blanco.",
    realUnavailable: "Los pesos constantes necesitan el archivo del IPC nacional. Mientras tanto se muestran los montos nominales.",
    perCapitaUnavailable: "Este municipio no tiene un dato de población usable, así que los montos por habitante quedan en blanco.",
    autonomyTitle: "Autonomía fiscal de los recursos de origen provincial",
    autonomyValue: (year: number) => `Tributos descentralizados sobre las transferencias, ${year}`,
    autonomyFormula:
      "La autonomía fiscal es, acá, la Descentralización Tributaria dividida por el total de transferencias provinciales del mismo año. Esos tributos descentralizados son el dato de cobro propio más cercano en este conjunto provincial. Las tasas municipales y el resto de los recursos locales no están en estos archivos, así que no es la autonomía de todo el presupuesto municipal.",
    autonomyMissing: "El cociente queda en blanco cuando el total de transferencias falta o es cero.",
    autonomyOwn: "Tributos descentralizados",
    autonomyTotal: "Transferencias provinciales",
    unavailable: "—",
    normsTitle: "Normas y boletín oficial",
    normsBody:
      "Las ordenanzas, decretos y resoluciones del municipio se publican en su boletín oficial en SIBOM, el sistema de boletines municipales de la Provincia.",
    normsLink: "Abrir el boletín municipal",
    introNominal:
      "Transferencias mensuales de la Provincia de Buenos Aires (coparticipación y fondos específicos) y tributos provinciales que cobra el municipio. Montos en pesos corrientes, sin ajustar por inflación.",
    transferencias: "Transferencias provinciales",
    tributos: "Tributos provinciales descentralizados",
    lastYear: (year: number) => `Total ${year}`,
    partialYear: (year: number, months: number) => `${year} hasta ahora (${months} meses)`,
    previous: (year: number, pct: string) => `${pct} frente a ${year}`,
    breakdown: (year: number) => `Composición ${year}`,
    recent: "Últimos meses",
    month: "Mes",
    amount: "Monto",
    source: "Fuente",
    license: "Licencia",
    coverage: "Datos de",
    retrieved: "Consultado",
    downloadCsv: "Descargar CSV",
    downloadJson: "Descargar JSON",
    dictionarySummary: "Diccionario de datos y licencia",
    dictionaryIntro: "Los archivos CSV y JSON incluyen estos campos, la fuente oficial y la licencia abierta.",
    dataset: "Abrir el conjunto de datos",
    to: "a",
    ipcSource: "IPC",
  },
};

export function financeDataPath(geoId: string): string {
  return `/data/municipios/${geoId.replace(":", "-")}.json`;
}

function introForMode(locale: Locale, mode: AmountMode, ipc: IpcIndex | null): string {
  const t = copy[locale];
  switch (mode) {
    case "nominal":
      return t.introNominal;
    case "real":
      return ipc ? t.introReal(ipc.baseYear) : t.realUnavailable;
    case "perCapita":
      return t.introPerCapita;
    default: {
      const exhaustive: never = mode;
      return exhaustive;
    }
  }
}

function modeLabel(locale: Locale, mode: AmountMode): string {
  const t = copy[locale];
  switch (mode) {
    case "nominal":
      return t.modeNominal;
    case "real":
      return t.modeReal;
    case "perCapita":
      return t.modePerCapita;
    default: {
      const exhaustive: never = mode;
      return exhaustive;
    }
  }
}

export default function MunicipalFinanceSection({ locale, geoId }: { locale: Locale; geoId: string }) {
  const t = copy[locale];
  const [data, setData] = useState<MunicipioFinance | null>(null);
  const [ipc, setIpc] = useState<IpcIndex | null>(null);
  const [mode, setMode] = useState<AmountMode>("nominal");

  useEffect(() => {
    let cancelled = false;
    setData(null);
    fetch(financeDataPath(geoId), { headers: { Accept: "application/json" } })
      .then(async (response) => {
        if (!response.ok) return null;
        if (!(response.headers.get("content-type") ?? "").includes("json")) return null;
        return (await response.json()) as MunicipioFinance;
      })
      .then((payload) => {
        if (!cancelled && payload?.geoId === geoId) setData(payload);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [geoId]);

  useEffect(() => {
    let cancelled = false;
    fetch(IPC_PATH, { headers: { Accept: "application/json" } })
      .then(async (response) => {
        if (!response.ok) return null;
        if (!(response.headers.get("content-type") ?? "").includes("json")) return null;
        return (await response.json()) as IpcIndex;
      })
      .then((payload) => {
        if (!cancelled && payload?.schema === "ciutatis.ipc-nacional/1" && payload.years && payload.months) setIpc(payload);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (!data) return null;
  const keys = (["transferencias", "tributos"] as const).filter((k) => (data.series[k]?.years.length ?? 0) > 0);
  const sibomId = SIBOM_CITY_IDS[geoId];
  if (keys.length === 0 && !data.population?.census.length) return null;
  const people = populationForYear(data.population);
  const activeMode: AmountMode = mode === "real" && !ipc ? "nominal" : mode;
  const fiscalExport = keys.length > 0 ? buildMunicipalFiscalExport(data, { locale, ipc }) : null;

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-white/80 p-6 shadow-sm sm:p-8" aria-labelledby="municipal-data-title">
      <div className="mb-3 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--accent)]">
        <Landmark className="h-3.5 w-3.5" />
        {t.eyebrow}
      </div>
      <h2 id="municipal-data-title" className="font-serif text-3xl text-[var(--ink)]">
        {t.title(data.name)}
      </h2>

      {data.population?.census.length ? <PopulationBlock locale={locale} population={data.population} /> : null}

      {keys.length > 0 ? (
        <div className="mt-10">
          <h3 className="text-xl font-semibold text-[var(--ink)]">{t.financeTitle}</h3>
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={t.amountMode}>
            {AMOUNT_MODES.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={mode === option}
                onClick={() => setMode(option)}
                className={`rounded-lg border px-3 py-1.5 text-sm ${
                  mode === option
                    ? "border-[var(--ink)] bg-[var(--ink)] text-white"
                    : "border-[var(--border)] bg-white text-[var(--ink)]"
                }`}
              >
                {modeLabel(locale, option)}
              </button>
            ))}
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[var(--muted-strong)]">{introForMode(locale, mode, ipc)}</p>
          {mode === "real" && ipc ? (
            <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">
              {t.ipcSource}: {ipc.publisher}, «{ipc.title}». {t.license}: {ipc.license}.{" "}
              <a href={ipc.datasetUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline hover:text-[var(--ink)]">
                {t.dataset}
                <ExternalLink className="h-3 w-3" />
              </a>
            </p>
          ) : null}
          {mode === "perCapita" && !people ? (
            <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[var(--muted-strong)]">{t.perCapitaUnavailable}</p>
          ) : null}
          {data.series.transferencias?.years.length ? (
            <AutonomyBlock
              locale={locale}
              transfers={data.series.transferencias}
              taxes={data.series.tributos}
              mode={activeMode}
              population={data.population}
              ipc={ipc}
            />
          ) : null}
          <div className="mt-6 space-y-12">
            {keys.map((key) => (
              <SeriesBlock
                key={key}
                locale={locale}
                label={t[key]}
                series={data.series[key]!}
                mode={activeMode}
                population={data.population}
                ipc={ipc}
              />
            ))}
          </div>
        </div>
      ) : null}

      <MunicipioComparison locale={locale} geoId={geoId} />

      {sibomId ? (
        <div className="mt-10 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-5">
          <h3 className="flex items-center gap-2 text-lg font-semibold text-[var(--ink)]">
            <ScrollText className="h-4 w-4 text-[var(--accent)]" />
            {t.normsTitle}
          </h3>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[var(--muted-strong)]">{t.normsBody}</p>
          <a
            href={`https://sibom.slyt.gba.gob.ar/cities/${sibomId}`}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-[var(--accent)] underline"
          >
            {t.normsLink}
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      ) : null}

      {fiscalExport ? (
        <div className="mt-8 space-y-4">
          <div className="flex flex-wrap gap-3">
            <button type="button" className="ghost-button inline-flex" onClick={() => downloadCsv(data, locale, ipc)}>
              <Download className="h-4 w-4" />
              {t.downloadCsv}
            </button>
            <button type="button" className="ghost-button inline-flex" onClick={() => downloadJson(data, locale, ipc)}>
              <Download className="h-4 w-4" />
              {t.downloadJson}
            </button>
          </div>
          <FiscalExportNotes locale={locale} payload={fiscalExport} />
        </div>
      ) : null}
    </section>
  );
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function downloadCsv(data: MunicipioFinance, locale: Locale, ipc: IpcIndex | null) {
  const csv = municipalFiscalCsv(data, { locale, ipc });
  if (!csv) return;
  downloadBlob(fiscalExportFilename(data, "csv"), new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
}

function downloadJson(data: MunicipioFinance, locale: Locale, ipc: IpcIndex | null) {
  const json = municipalFiscalJson(data, { locale, ipc });
  if (!json) return;
  downloadBlob(fiscalExportFilename(data, "json"), new Blob([json], { type: "application/json;charset=utf-8" }));
}

function FiscalExportNotes({ locale, payload }: { locale: Locale; payload: MunicipalFiscalExport }) {
  const t = copy[locale];
  return (
    <details className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
      <summary className="cursor-pointer text-sm font-medium text-[var(--ink)]">{t.dictionarySummary}</summary>
      <p className="mt-3 max-w-3xl text-sm leading-relaxed text-[var(--muted-strong)]">{t.dictionaryIntro}</p>
      <p className="mt-2 text-xs leading-relaxed text-[var(--muted)]">
        {t.source}: {payload.meta.source.publisher}. {t.license}: {payload.meta.license.id}. {payload.meta.license.attribution}{" "}
        <a href={payload.meta.source.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline hover:text-[var(--ink)]">
          {t.dataset}
          <ExternalLink className="h-3 w-3" />
        </a>
      </p>
      <ul className="mt-3 space-y-2 text-sm leading-relaxed text-[var(--muted-strong)]">
        {payload.meta.methodologyNotes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
      <dl className="mt-4 grid gap-3 sm:grid-cols-2">
        {payload.dataDictionary.map((field) => (
          <div key={field.key}>
            <dt className="text-sm font-medium text-[var(--ink)]">
              {field.label} <span className="font-normal text-[var(--muted)]">({field.unit})</span>
            </dt>
            <dd className="mt-1 text-xs leading-relaxed text-[var(--muted-strong)]">{field.description}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function PopulationBlock({ locale, population }: { locale: Locale; population: Population }) {
  const t = copy[locale];
  const number = new Intl.NumberFormat(locale === "es" ? "es-AR" : "en-US");
  const latest = population.census.at(-1)!;
  const first = population.census.length > 1 ? population.census[0] : null;
  const growth = first && first.value > 0 ? ((latest.value / first.value - 1) * 100).toFixed(1) : null;
  const projection = population.latestProjection && population.latestProjection.year > latest.year ? population.latestProjection : null;
  const { source } = population;

  return (
    <div className="mt-8">
      <h3 className="flex items-center gap-2 text-xl font-semibold text-[var(--ink)]">
        <Users className="h-4 w-4 text-[var(--accent)]" />
        {t.populationTitle}
      </h3>
      <dl className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
          <dt className="text-xs uppercase tracking-[0.15em] text-[var(--muted)]">{t.census(latest.year)}</dt>
          <dd className="mt-2 text-2xl font-semibold text-[var(--ink)]">{number.format(latest.value)}</dd>
          {growth && first ? (
            <dd className="mt-1 text-sm text-[var(--muted-strong)]">{t.growth(`${Number(growth) >= 0 ? "+" : ""}${growth.replace(".", locale === "es" ? "," : ".")}%`, first.year)}</dd>
          ) : null}
        </div>
        {first ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
            <dt className="text-xs uppercase tracking-[0.15em] text-[var(--muted)]">{t.census(first.year)}</dt>
            <dd className="mt-2 text-2xl font-semibold text-[var(--ink)]">{number.format(first.value)}</dd>
          </div>
        ) : null}
        {projection ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
            <dt className="text-xs uppercase tracking-[0.15em] text-[var(--muted)]">{t.projection(projection.year)}</dt>
            <dd className="mt-2 text-2xl font-semibold text-[var(--ink)]">{number.format(projection.value)}</dd>
          </div>
        ) : null}
      </dl>
      <p className="mt-3 text-xs leading-relaxed text-[var(--muted)]">
        {t.source}: {source.publisher}, «{source.title}». {t.license}: {source.license}. {t.retrieved}: {source.retrievedAt}.{" "}
        <a href={source.datasetUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline hover:text-[var(--ink)]">
          {t.dataset}
          <ExternalLink className="h-3 w-3" />
        </a>
      </p>
    </div>
  );
}

function formatAmount(locale: Locale, mode: AmountMode, value: number | null, unavailable: string): string {
  if (value == null || !Number.isFinite(value)) return unavailable;
  const digits = mode === "perCapita" ? 2 : 0;
  return new Intl.NumberFormat(locale === "es" ? "es-AR" : "en-US", {
    style: "currency",
    currency: "ARS",
    maximumFractionDigits: digits,
    minimumFractionDigits: mode === "perCapita" ? 2 : 0,
  }).format(value);
}

function AutonomyBlock({
  locale,
  transfers,
  taxes,
  mode,
  population,
  ipc,
}: {
  locale: Locale;
  transfers: Series;
  taxes?: Series;
  mode: AmountMode;
  population?: Population;
  ipc: IpcIndex | null;
}) {
  const t = copy[locale];
  const fullYears = transfers.years.filter((y) => y.monthsReported === 12);
  const last = fullYears.at(-1) ?? transfers.years.at(-1);
  if (!last) return null;
  const taxYear = taxes?.years.find((y) => y.year === last.year);
  const own = ownResourcesOfYear(last, taxYear);
  const ratio = fiscalAutonomyOfYear(last, taxYear);
  const pct =
    ratio == null
      ? t.unavailable
      : `${(ratio * 100).toLocaleString(locale === "es" ? "es-AR" : "en-US", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`;
  const scale = (amount: number) =>
    scaleYearAmount(amount, mode, { year: last.year, monthsReported: last.monthsReported, population, ipc });
  const show = (value: number | null) => formatAmount(locale, mode, value, t.unavailable);

  return (
    <div className="mt-6 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-5">
      <h4 className="text-lg font-semibold text-[var(--ink)]">{t.autonomyTitle}</h4>
      <dl className="mt-4 grid gap-4 sm:grid-cols-3">
        <div>
          <dt className="text-xs uppercase tracking-[0.15em] text-[var(--muted)]">{t.autonomyValue(last.year)}</dt>
          <dd className="mt-2 text-2xl font-semibold text-[var(--ink)]">{pct}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.15em] text-[var(--muted)]">{t.autonomyOwn}</dt>
          <dd className="mt-2 text-lg font-semibold text-[var(--ink)]">{own == null ? t.unavailable : show(scale(own))}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-[0.15em] text-[var(--muted)]">{t.autonomyTotal}</dt>
          <dd className="mt-2 text-lg font-semibold text-[var(--ink)]">{show(scale(last.total))}</dd>
        </div>
      </dl>
      <p className="mt-3 max-w-3xl text-sm leading-relaxed text-[var(--muted-strong)]">{t.autonomyFormula}</p>
      {ratio == null ? <p className="mt-2 text-sm leading-relaxed text-[var(--muted-strong)]">{t.autonomyMissing}</p> : null}
    </div>
  );
}

function SeriesBlock({
  locale,
  label,
  series,
  mode,
  population,
  ipc,
}: {
  locale: Locale;
  label: string;
  series: Series;
  mode: AmountMode;
  population?: Population;
  ipc: IpcIndex | null;
}) {
  const t = copy[locale];
  const monthFmt = useMemo(
    () => new Intl.DateTimeFormat(locale === "es" ? "es-AR" : "en-US", { month: "short", year: "numeric", timeZone: "UTC" }),
    [locale],
  );

  const fullYears = series.years.filter((y) => y.monthsReported === 12);
  const last = fullYears.at(-1) ?? series.years.at(-1)!;
  const before = fullYears.length > 1 ? fullYears.at(-2)! : null;
  const current = series.years.at(-1)!;
  const partial = current.monthsReported < 12 && current.year > last.year ? current : null;
  const scaleYear = (row: YearRow, amount: number) =>
    scaleYearAmount(amount, mode, { year: row.year, monthsReported: row.monthsReported, population, ipc });
  const lastValue = scaleYear(last, last.total);
  const beforeValue = before ? scaleYear(before, before.total) : null;
  const change = beforeValue != null && beforeValue > 0 && lastValue != null ? (lastValue / beforeValue - 1) * 100 : null;
  // The province lists some concepts with a zero amount; they add nothing to the breakdown.
  const concepts = Object.entries(last.byConcept).filter(([, value]) => value !== 0);
  const scaledConcepts = concepts.map(([concept, amount]) => [concept, scaleYear(last, amount)] as const);
  const conceptMax = Math.max(...scaledConcepts.map(([, v]) => v ?? 0), Number.MIN_VALUE);
  const barWidth = (amount: number | null) => `${Math.min(100, Math.max(0, ((amount ?? 0) / conceptMax) * 100))}%`;
  const share = (amount: number) => (last.total > 0 ? `${((amount / last.total) * 100).toFixed(1)}%` : "—");
  const { source } = series;
  const show = (value: number | null) => formatAmount(locale, mode, value, t.unavailable);

  return (
    <div>
      <h4 className="text-lg font-semibold text-[var(--ink)]">{label}</h4>

      <dl className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
          <dt className="text-xs uppercase tracking-[0.15em] text-[var(--muted)]">
            {last.monthsReported === 12 ? t.lastYear(last.year) : t.partialYear(last.year, last.monthsReported)}
          </dt>
          <dd className="mt-2 text-2xl font-semibold text-[var(--ink)]">{show(lastValue)}</dd>
          {change != null && before && Number.isFinite(change) ? (
            <dd className="mt-1 text-sm text-[var(--muted-strong)]">
              {t.previous(before.year, `${change >= 0 ? "+" : ""}${change.toFixed(0)}%`)}
            </dd>
          ) : null}
        </div>
        {partial ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
            <dt className="text-xs uppercase tracking-[0.15em] text-[var(--muted)]">{t.partialYear(partial.year, partial.monthsReported)}</dt>
            <dd className="mt-2 text-2xl font-semibold text-[var(--ink)]">{show(scaleYear(partial, partial.total))}</dd>
          </div>
        ) : null}
      </dl>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1.3fr_1fr]">
        {concepts.length > 0 ? (
          <div>
            <h5 className="text-sm font-semibold text-[var(--muted-strong)]">{t.breakdown(last.year)}</h5>
            <ul className="mt-3 space-y-2">
              {scaledConcepts.map(([concept, amount], index) => (
                <li key={concept}>
                  <div className="flex justify-between gap-4 text-sm">
                    <span className="text-[var(--ink)]">{concept}</span>
                    <span className="shrink-0 tabular-nums text-[var(--muted-strong)]">
                      {show(amount)} · {share(concepts[index]![1])}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-[var(--border)]" aria-hidden="true">
                    <div className="h-1.5 rounded-full bg-[var(--accent)]" style={{ width: barWidth(amount) }} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div>
          <h5 className="text-sm font-semibold text-[var(--muted-strong)]">{t.recent}</h5>
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-[0.1em] text-[var(--muted)]">
                <th className="pb-2 font-medium">{t.month}</th>
                <th className="pb-2 text-right font-medium">{t.amount}</th>
              </tr>
            </thead>
            <tbody>
              {[...series.recentMonths].reverse().map((m) => (
                <tr key={m.month} className="border-t border-[var(--border)]">
                  <td className="py-1.5 text-[var(--ink)]">{monthFmt.format(new Date(`${m.month}-01T00:00:00Z`))}</td>
                  <td className="py-1.5 text-right tabular-nums text-[var(--muted-strong)]">
                    {show(scaleMonthAmount(m.total, m.month, mode, { year: Number(m.month.slice(0, 4)), population, ipc }))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="mt-4 text-xs leading-relaxed text-[var(--muted)]">
        {t.source}: {source.publisher}, «{source.title}». {t.license}: {source.license}.
        {source.coverage ? ` ${t.coverage} ${source.coverage.from} ${t.to} ${source.coverage.to}.` : ""} {t.retrieved}: {source.retrievedAt}.{" "}
        <a href={source.datasetUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline hover:text-[var(--ink)]">
          {t.dataset}
          <ExternalLink className="h-3 w-3" />
        </a>
      </p>
    </div>
  );
}
