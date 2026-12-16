"use client";

// Public data of a municipio (population, provincial transfers and taxes, and
// where its norms are published), from the open-data files that
// scripts/civic-data builds into public/data/municipios/. Renders nothing when
// no file exists for this entity, so it is safe on every geo page.
// Amounts are nominal pesos as published; the section says so next to them.

import { useEffect, useMemo, useState } from "react";
import { Download, ExternalLink, Landmark, ScrollText, Users } from "lucide-react";

import type { Locale } from "../../lib/routes";
import MunicipioComparison from "./MunicipioComparison";
import { annualCsv } from "./municipioCompare";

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

interface Population {
  source: Omit<SourceMeta, "coverage">;
  census: { year: number; value: number }[];
  latestProjection: { year: number; value: number } | null;
}

export interface MunicipioFinance {
  schema: string;
  geoId: string;
  name: string;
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
    intro:
      "Monthly transfers from the Province of Buenos Aires (revenue sharing and special funds) and provincial taxes collected by the municipio. Figures in current pesos, not adjusted for inflation.",
    normsTitle: "Norms and official bulletin",
    normsBody:
      "Ordinances, decrees and resolutions of the municipio are published in its official bulletin on SIBOM, the Province's municipal bulletin system.",
    normsLink: "Open the municipal bulletin",
    transferencias: "Provincial transfers",
    tributos: "Decentralized provincial taxes",
    lastYear: (year: number) => `Total ${year}`,
    partialYear: (year: number, months: number) => `${year} so far (${months} months)`,
    previous: (year: number, pct: string) => `${pct} vs ${year} in current pesos`,
    breakdown: (year: number) => `Breakdown ${year}`,
    recent: "Last months",
    month: "Month",
    amount: "Amount",
    source: "Source",
    license: "License",
    coverage: "Data from",
    retrieved: "Retrieved",
    download: "Download data (JSON)",
    downloadCsv: "Download yearly totals (CSV)",
    dataset: "Open the dataset",
    to: "to",
  },
  es: {
    eyebrow: "Datos públicos",
    title: (name: string) => `Datos públicos de ${name}`,
    populationTitle: "Población",
    census: (year: number) => `Censo ${year}`,
    growth: (pct: string, from: number) => `${pct} desde ${from}`,
    projection: (year: number) => `Proyección ${year}`,
    financeTitle: "Recursos de origen provincial",
    normsTitle: "Normas y boletín oficial",
    normsBody:
      "Las ordenanzas, decretos y resoluciones del municipio se publican en su boletín oficial en SIBOM, el sistema de boletines municipales de la Provincia.",
    normsLink: "Abrir el boletín municipal",
    intro:
      "Transferencias mensuales de la Provincia de Buenos Aires (coparticipación y fondos específicos) y tributos provinciales que cobra el municipio. Montos en pesos corrientes, sin ajustar por inflación.",
    transferencias: "Transferencias provinciales",
    tributos: "Tributos provinciales descentralizados",
    lastYear: (year: number) => `Total ${year}`,
    partialYear: (year: number, months: number) => `${year} hasta ahora (${months} meses)`,
    previous: (year: number, pct: string) => `${pct} frente a ${year}, en pesos corrientes`,
    breakdown: (year: number) => `Composición ${year}`,
    recent: "Últimos meses",
    month: "Mes",
    amount: "Monto",
    source: "Fuente",
    license: "Licencia",
    coverage: "Datos de",
    retrieved: "Consultado",
    download: "Descargar datos (JSON)",
    downloadCsv: "Descargar totales anuales (CSV)",
    dataset: "Abrir el conjunto de datos",
    to: "a",
  },
};

export function financeDataPath(geoId: string): string {
  return `/data/municipios/${geoId.replace(":", "-")}.json`;
}

export default function MunicipalFinanceSection({ locale, geoId }: { locale: Locale; geoId: string }) {
  const t = copy[locale];
  const [data, setData] = useState<MunicipioFinance | null>(null);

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

  if (!data) return null;
  const keys = (["transferencias", "tributos"] as const).filter((k) => (data.series[k]?.years.length ?? 0) > 0);
  const sibomId = SIBOM_CITY_IDS[geoId];
  if (keys.length === 0 && !data.population?.census.length) return null;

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
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[var(--muted-strong)]">{t.intro}</p>
          <div className="mt-6 space-y-12">
            {keys.map((key) => (
              <SeriesBlock key={key} locale={locale} label={t[key]} series={data.series[key]!} />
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

      <div className="mt-8 flex flex-wrap gap-3">
        <a href={financeDataPath(geoId)} download className="ghost-button inline-flex">
          <Download className="h-4 w-4" />
          {t.download}
        </a>
        {keys.length > 0 ? (
          <button type="button" className="ghost-button inline-flex" onClick={() => downloadCsv(data)}>
            <Download className="h-4 w-4" />
            {t.downloadCsv}
          </button>
        ) : null}
      </div>
    </section>
  );
}

function downloadCsv(data: MunicipioFinance) {
  const blob = new Blob(["\ufeff", annualCsv(data.geoId, data.name, data.series)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${data.geoId.replace(":", "-")}-anual.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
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

function SeriesBlock({ locale, label, series }: { locale: Locale; label: string; series: Series }) {
  const t = copy[locale];
  const money = useMemo(
    () => new Intl.NumberFormat(locale === "es" ? "es-AR" : "en-US", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }),
    [locale],
  );
  const monthFmt = useMemo(
    () => new Intl.DateTimeFormat(locale === "es" ? "es-AR" : "en-US", { month: "short", year: "numeric", timeZone: "UTC" }),
    [locale],
  );

  const fullYears = series.years.filter((y) => y.monthsReported === 12);
  const last = fullYears.at(-1) ?? series.years.at(-1)!;
  const before = fullYears.length > 1 ? fullYears.at(-2)! : null;
  const current = series.years.at(-1)!;
  const partial = current.monthsReported < 12 && current.year > last.year ? current : null;
  const change = before && before.total > 0 ? (last.total / before.total - 1) * 100 : null;
  // The province lists some concepts with a zero amount; they add nothing to the breakdown.
  const concepts = Object.entries(last.byConcept).filter(([, value]) => value !== 0);
  const conceptMax = Math.max(...concepts.map(([, v]) => v), 1);
  const barWidth = (amount: number) => `${Math.min(100, Math.max(0, (amount / conceptMax) * 100))}%`;
  const share = (amount: number) => (last.total > 0 ? `${((amount / last.total) * 100).toFixed(1)}%` : "—");
  const { source } = series;

  return (
    <div>
      <h4 className="text-lg font-semibold text-[var(--ink)]">{label}</h4>

      <dl className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
          <dt className="text-xs uppercase tracking-[0.15em] text-[var(--muted)]">
            {last.monthsReported === 12 ? t.lastYear(last.year) : t.partialYear(last.year, last.monthsReported)}
          </dt>
          <dd className="mt-2 text-2xl font-semibold text-[var(--ink)]">{money.format(last.total)}</dd>
          {change != null && before ? (
            <dd className="mt-1 text-sm text-[var(--muted-strong)]">
              {t.previous(before.year, `${change >= 0 ? "+" : ""}${change.toFixed(0)}%`)}
            </dd>
          ) : null}
        </div>
        {partial ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
            <dt className="text-xs uppercase tracking-[0.15em] text-[var(--muted)]">{t.partialYear(partial.year, partial.monthsReported)}</dt>
            <dd className="mt-2 text-2xl font-semibold text-[var(--ink)]">{money.format(partial.total)}</dd>
          </div>
        ) : null}
      </dl>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1.3fr_1fr]">
        {concepts.length > 0 ? (
          <div>
            <h5 className="text-sm font-semibold text-[var(--muted-strong)]">{t.breakdown(last.year)}</h5>
            <ul className="mt-3 space-y-2">
              {concepts.map(([concept, amount]) => (
                <li key={concept}>
                  <div className="flex justify-between gap-4 text-sm">
                    <span className="text-[var(--ink)]">{concept}</span>
                    <span className="shrink-0 tabular-nums text-[var(--muted-strong)]">
                      {money.format(amount)} · {share(amount)}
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
                  <td className="py-1.5 text-right tabular-nums text-[var(--muted-strong)]">{money.format(m.total)}</td>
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
