"use client";

// Puts a municipio next to the other 134 of the Province: where it ranks per
// inhabitant, and a side-by-side table with any other municipio. Reads the
// small index that scripts/civic-data writes next to the municipio files.

import { useEffect, useMemo, useState } from "react";
import { Scale } from "lucide-react";

import type { Locale } from "../../lib/routes";
import {
  closestByPopulation,
  perCapita,
  rankPerCapita,
  type CompareKey,
  type IndexEntry,
  type MunicipioIndex,
} from "./municipioCompare";

const INDEX_PATH = "/data/municipios/index.json";

const copy = {
  en: {
    title: "Compared with the rest of the Province",
    intro:
      "How it compares with the other municipios of Buenos Aires, per inhabitant. Each series uses the latest year that nearly every municipio reports in full.",
    perCapita: (label: string, year: number) => `${label} per inhabitant, ${year}`,
    rank: (rank: number, of: number) => `#${rank} of ${of}, from most to least`,
    median: (value: string) => `Provincial median: ${value}`,
    compareWith: "Compare with",
    population: (year: number, projected: boolean) => `Population (${projected ? "projection " : "census "}${year})`,
    total: (label: string, year: number) => `${label} ${year}`,
    perHead: "per inhabitant",
    populationPlain: "Population",
    note: "Per-inhabitant figures divide by the latest population figure available. Amounts in current pesos.",
    taxesNote:
      "Decentralized provincial taxes vary widely between municipios, depending on which taxes each one collects; rural property tax, for example, weighs little where there is little farmland.",
    pick: "Choose a municipio",
    transferencias: "Provincial transfers",
    tributos: "Provincial taxes",
  },
  es: {
    title: "Frente al resto de la Provincia",
    intro:
      "Cómo se compara con los demás municipios bonaerenses, por habitante. Cada serie usa el último año que casi todos los municipios informan completo.",
    perCapita: (label: string, year: number) => `${label} por habitante, ${year}`,
    rank: (rank: number, of: number) => `Puesto ${rank} de ${of}, de mayor a menor`,
    median: (value: string) => `Mediana provincial: ${value}`,
    compareWith: "Comparar con",
    population: (year: number, projected: boolean) => `Población (${projected ? "proyección " : "censo "}${year})`,
    total: (label: string, year: number) => `${label} ${year}`,
    perHead: "por habitante",
    populationPlain: "Población",
    note: "Los valores por habitante dividen por el último dato de población disponible. Montos en pesos corrientes.",
    taxesNote:
      "Los tributos provinciales descentralizados varían mucho de un municipio a otro según qué impuestos cobra cada uno; por ejemplo, el inmobiliario rural pesa poco donde hay poco campo.",
    pick: "Elegí un municipio",
    transferencias: "Transferencias provinciales",
    tributos: "Tributos provinciales",
  },
};

export default function MunicipioComparison({ locale, geoId }: { locale: Locale; geoId: string }) {
  const t = copy[locale];
  const [index, setIndex] = useState<MunicipioIndex | null>(null);
  const [otherId, setOtherId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(INDEX_PATH, { headers: { Accept: "application/json" } })
      .then(async (response) => {
        if (!response.ok || !(response.headers.get("content-type") ?? "").includes("json")) return null;
        return (await response.json()) as MunicipioIndex;
      })
      .then((payload) => {
        if (cancelled || !payload?.comparisonYears || !Array.isArray(payload.municipios)) return;
        setIndex(payload);
        setOtherId(closestByPopulation(payload, geoId)?.geoId ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [geoId]);

  const tag = locale === "es" ? "es-AR" : "en-US";
  const money = useMemo(() => new Intl.NumberFormat(tag, { style: "currency", currency: "ARS", maximumFractionDigits: 0 }), [tag]);
  const number = useMemo(() => new Intl.NumberFormat(tag), [tag]);

  if (!index) return null;
  const self = index.municipios.find((m) => m.geoId === geoId);
  if (!self) return null;
  const keys = (["transferencias", "tributos"] as const).filter((key) => index.comparisonYears[key] != null && rankPerCapita(index, key, geoId));
  if (keys.length === 0) return null;
  const other = index.municipios.find((m) => m.geoId === otherId) ?? null;
  const options = index.municipios.filter((m) => m.geoId !== geoId).sort((a, b) => a.name.localeCompare(b.name, tag));

  const cell = (entry: IndexEntry | null, render: (entry: IndexEntry) => string | null) => (entry ? render(entry) ?? "—" : "—");
  const rows: { label: string; render: (entry: IndexEntry) => string | null }[] = [
    {
      label: self.population ? t.population(self.population.year, self.population.projected) : t.populationPlain,
      render: (e) => (e.population ? number.format(e.population.value) : null),
    },
    ...keys.flatMap((key: CompareKey) => {
      const year = index.comparisonYears[key]!;
      return [
        { label: t.total(t[key], year), render: (e: IndexEntry) => (e.totals?.[key] != null ? money.format(e.totals[key]!) : null) },
        {
          label: `${t[key]} ${t.perHead}`,
          render: (e: IndexEntry) => {
            const value = perCapita(e, key);
            return value == null ? null : money.format(value);
          },
        },
      ];
    }),
  ];

  return (
    <div className="mt-10">
      <h3 className="flex items-center gap-2 text-xl font-semibold text-[var(--ink)]">
        <Scale className="h-4 w-4 text-[var(--accent)]" />
        {t.title}
      </h3>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[var(--muted-strong)]">{t.intro}</p>

      <dl className="mt-4 grid gap-4 sm:grid-cols-2">
        {keys.map((key) => {
          const ranking = rankPerCapita(index, key, geoId)!;
          return (
            <div key={key} className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
              <dt className="text-xs uppercase tracking-[0.15em] text-[var(--muted)]">{t.perCapita(t[key], index.comparisonYears[key]!)}</dt>
              <dd className="mt-2 text-2xl font-semibold text-[var(--ink)]">{money.format(ranking.value)}</dd>
              <dd className="mt-1 text-sm text-[var(--muted-strong)]">{t.rank(ranking.rank, ranking.of)}</dd>
              <dd className="text-sm text-[var(--muted-strong)]">{t.median(money.format(ranking.median))}</dd>
            </div>
          );
        })}
      </dl>

      <label className="mt-6 flex flex-wrap items-center gap-3 text-sm text-[var(--muted-strong)]">
        {t.compareWith}
        <select
          value={otherId ?? ""}
          onChange={(event) => setOtherId(event.target.value || null)}
          className="rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-[var(--ink)]"
        >
          <option value="">{t.pick}</option>
          {options.map((m) => (
            <option key={m.geoId} value={m.geoId}>
              {m.name}
            </option>
          ))}
        </select>
      </label>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[28rem] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-[0.1em] text-[var(--muted)]">
              <th className="pb-2 font-medium" />
              <th className="pb-2 text-right font-medium">{self.name}</th>
              <th className="pb-2 text-right font-medium">{other?.name ?? "—"}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-t border-[var(--border)]">
                <td className="py-1.5 text-[var(--ink)]">{row.label}</td>
                <td className="py-1.5 text-right tabular-nums text-[var(--muted-strong)]">{cell(self, row.render)}</td>
                <td className="py-1.5 text-right tabular-nums text-[var(--muted-strong)]">{cell(other, row.render)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[var(--muted)]">
        {t.note}
        {keys.includes("tributos") ? ` ${t.taxesNote}` : ""}
      </p>
    </div>
  );
}
