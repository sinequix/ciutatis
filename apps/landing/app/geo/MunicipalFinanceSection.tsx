"use client";

// Public finances of a municipio, from the open-data files that
// scripts/civic-data builds into public/data/municipios/. Renders nothing when
// no file exists for this entity, so it is safe on every geo page.
// Amounts are nominal pesos as published; the section says so next to them.

import { useEffect, useMemo, useState } from "react";
import { Download, ExternalLink, Landmark } from "lucide-react";

import type { Locale } from "../../lib/routes";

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

export interface MunicipioFinance {
  schema: string;
  geoId: string;
  name: string;
  currency: string;
  amounts: "nominal";
  series: Partial<Record<SeriesKey, Series>>;
}

const copy = {
  en: {
    eyebrow: "Public finances",
    title: (name: string) => `Provincial-origin revenue of ${name}`,
    intro:
      "Monthly transfers from the Province of Buenos Aires (revenue sharing and special funds) and provincial taxes collected by the municipio. Figures in current pesos, not adjusted for inflation.",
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
    dataset: "Open the dataset",
    to: "to",
  },
  es: {
    eyebrow: "Finanzas públicas",
    title: (name: string) => `Recursos de origen provincial de ${name}`,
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
  if (keys.length === 0) return null;

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-white/80 p-6 shadow-sm sm:p-8" aria-labelledby="municipal-finance-title">
      <div className="mb-3 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--accent)]">
        <Landmark className="h-3.5 w-3.5" />
        {t.eyebrow}
      </div>
      <h2 id="municipal-finance-title" className="font-serif text-3xl text-[var(--ink)]">
        {t.title(data.name)}
      </h2>
      <p className="mt-3 max-w-3xl text-sm leading-relaxed text-[var(--muted-strong)]">{t.intro}</p>

      <div className="mt-8 space-y-12">
        {keys.map((key) => (
          <SeriesBlock key={key} locale={locale} label={t[key]} series={data.series[key]!} />
        ))}
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <a href={financeDataPath(geoId)} download className="ghost-button inline-flex">
          <Download className="h-4 w-4" />
          {t.download}
        </a>
      </div>
    </section>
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
  const concepts = Object.entries(last.byConcept);
  const conceptMax = Math.max(...concepts.map(([, v]) => v), 1);
  const { source } = series;

  return (
    <div>
      <h3 className="text-lg font-semibold text-[var(--ink)]">{label}</h3>

      <dl className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
          <dt className="text-xs uppercase tracking-[0.15em] text-[var(--muted)]">{t.lastYear(last.year)}</dt>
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
        <div>
          <h4 className="text-sm font-semibold text-[var(--muted-strong)]">{t.breakdown(last.year)}</h4>
          <ul className="mt-3 space-y-2">
            {concepts.map(([concept, amount]) => (
              <li key={concept}>
                <div className="flex justify-between gap-4 text-sm">
                  <span className="text-[var(--ink)]">{concept}</span>
                  <span className="shrink-0 tabular-nums text-[var(--muted-strong)]">
                    {money.format(amount)} · {((amount / last.total) * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="mt-1 h-1.5 rounded-full bg-[var(--border)]" aria-hidden="true">
                  <div className="h-1.5 rounded-full bg-[var(--accent)]" style={{ width: `${(amount / conceptMax) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <h4 className="text-sm font-semibold text-[var(--muted-strong)]">{t.recent}</h4>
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
