"use client";

// Interactive ranking of the 135 municipios of Buenos Aires province.
// Reads the same index the municipio comparison uses, plus IPC when the
// reader asks for constant pesos. Missing figures stay blank.

import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Landmark, Search } from "lucide-react";

import { geoPath, type Locale } from "../../lib/routes";
import { fetchGeoChildren } from "../../lib/public-search";
import type { MunicipioIndex } from "./municipioCompare";
import type { IpcIndex } from "./municipioFinance";
import {
  PBA_PROVINCE_ID,
  buildProvinceRanking,
  type RankSortKey,
  type RankingAmountMode,
  type SortDirection,
} from "./provinceRanking";

const INDEX_PATH = "/data/municipios/index.json";
const IPC_PATH = "/data/municipios/ipc.json";

const SORT_KEYS: RankSortKey[] = [
  "population",
  "transferencias",
  "tributos",
  "autonomy",
  "perCapitaTransferencias",
  "perCapitaTributos",
];

const copy = {
  en: {
    eyebrow: "Provincial ranking",
    title: "Ranking of the 135 municipios",
    intro:
      "Compare population, provincial transfers, decentralized taxes, fiscal autonomy and amounts per inhabitant. Search by name, sort a column, and open each municipio page.",
    search: "Search by municipio name",
    searchPlaceholder: "e.g. Tandil",
    amountMode: "How to read the amounts",
    modeNominal: "Nominal",
    modeReal: "Real",
    realUnavailable: "Constant-peso figures need the national CPI file. Nominal amounts are shown instead.",
    introReal: (year: number) => `Money columns are in constant pesos of ${year}, adjusted with the national CPI (INDEC).`,
    rank: "Rank",
    municipio: "Municipio",
    population: "Population",
    transferencias: (year: number | null) => (year ? `Transfers ${year}` : "Transfers"),
    tributos: (year: number | null) => (year ? `Decentralized taxes ${year}` : "Decentralized taxes"),
    autonomy: "Fiscal autonomy",
    perCapitaTransferencias: "Transfers per inhabitant",
    perCapitaTributos: "Taxes per inhabitant",
    sortBy: "Sort by",
    ascending: "Ascending",
    descending: "Descending",
    shown: (shown: number, total: number) => `${shown} of ${total} municipios`,
    empty: "No municipio matches that name.",
    unavailable: "—",
    autonomyNote:
      "Fiscal autonomy here is Descentralización Tributaria divided by total provincial transfers of the same year. Municipal fees and other local revenue are not in these files.",
    yearsNote: (transfers: number | null, taxes: number | null) =>
      `Transfers use ${transfers ?? "the latest full year"}. Decentralized-tax totals use ${taxes ?? "the latest full year"}, which can differ when the tax series is still incomplete.`,
  },
  es: {
    eyebrow: "Ranking provincial",
    title: "Ranking de los 135 municipios",
    intro:
      "Compará población, transferencias provinciales, tributos descentralizados, autonomía fiscal y montos por habitante. Buscá por nombre, ordená una columna y abrí la ficha de cada municipio.",
    search: "Buscar por nombre de municipio",
    searchPlaceholder: "p. ej. Tandil",
    amountMode: "Cómo leer los montos",
    modeNominal: "Nominal",
    modeReal: "Real",
    realUnavailable: "Los pesos constantes necesitan el archivo del IPC nacional. Mientras tanto se muestran los montos nominales.",
    introReal: (year: number) => `Las columnas de dinero están en pesos constantes de ${year}, ajustadas con el IPC nacional (INDEC).`,
    rank: "Puesto",
    municipio: "Municipio",
    population: "Población",
    transferencias: (year: number | null) => (year ? `Transferencias ${year}` : "Transferencias"),
    tributos: (year: number | null) => (year ? `Tributos descentralizados ${year}` : "Tributos descentralizados"),
    autonomy: "Autonomía fiscal",
    perCapitaTransferencias: "Transferencias por habitante",
    perCapitaTributos: "Tributos por habitante",
    sortBy: "Ordenar por",
    ascending: "Ascendente",
    descending: "Descendente",
    shown: (shown: number, total: number) => `${shown} de ${total} municipios`,
    empty: "Ningún municipio coincide con ese nombre.",
    unavailable: "—",
    autonomyNote:
      "La autonomía fiscal es, acá, la Descentralización Tributaria dividida por el total de transferencias provinciales del mismo año. Las tasas municipales y el resto de los recursos locales no están en estos archivos.",
    yearsNote: (transfers: number | null, taxes: number | null) =>
      `Las transferencias usan ${transfers ?? "el último año completo"}. Los totales de tributos descentralizados usan ${taxes ?? "el último año completo"}, que puede diferir cuando esa serie todavía está incompleta.`,
  },
};

function sortLabel(locale: Locale, key: RankSortKey, index: MunicipioIndex | null): string {
  const t = copy[locale];
  switch (key) {
    case "name":
      return t.municipio;
    case "population":
      return t.population;
    case "transferencias":
      return t.transferencias(index?.comparisonYears.transferencias ?? null);
    case "tributos":
      return t.tributos(index?.comparisonYears.tributos ?? null);
    case "autonomy":
      return t.autonomy;
    case "perCapitaTransferencias":
      return t.perCapitaTransferencias;
    case "perCapitaTributos":
      return t.perCapitaTributos;
    default: {
      const exhaustive: never = key;
      return exhaustive;
    }
  }
}

export default function ProvinceRankingSection({ locale }: { locale: Locale }) {
  const t = copy[locale];
  const tag = locale === "es" ? "es-AR" : "en-US";
  const [index, setIndex] = useState<MunicipioIndex | null>(null);
  const [ipc, setIpc] = useState<IpcIndex | null>(null);
  const [paths, setPaths] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<RankSortKey>("population");
  const [direction, setDirection] = useState<SortDirection>("desc");
  const [mode, setMode] = useState<RankingAmountMode>("nominal");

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
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(IPC_PATH, { headers: { Accept: "application/json" } })
      .then(async (response) => {
        if (!response.ok || !(response.headers.get("content-type") ?? "").includes("json")) return null;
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

  useEffect(() => {
    let cancelled = false;
    fetchGeoChildren(PBA_PROVINCE_ID, { level: "municipio", max: 200 }).then((page) => {
      if (cancelled || !page) return;
      const next: Record<string, string> = {};
      for (const item of page.items) next[item.id] = item.pathPrefix;
      setPaths(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const activeMode: RankingAmountMode = mode === "real" && !ipc ? "nominal" : mode;
  const rows = useMemo(() => {
    if (!index) return [];
    return buildProvinceRanking(index, query, sortKey, direction, { mode: activeMode, ipc, paths }, tag);
  }, [index, query, sortKey, direction, activeMode, ipc, paths, tag]);

  const money = useMemo(
    () => new Intl.NumberFormat(tag, { style: "currency", currency: "ARS", maximumFractionDigits: 0 }),
    [tag],
  );
  const perHead = useMemo(
    () => new Intl.NumberFormat(tag, { style: "currency", currency: "ARS", maximumFractionDigits: 2, minimumFractionDigits: 2 }),
    [tag],
  );
  const number = useMemo(() => new Intl.NumberFormat(tag), [tag]);
  const pct = (value: number | null) =>
    value == null
      ? t.unavailable
      : `${(value * 100).toLocaleString(tag, { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%`;
  const showMoney = (value: number | null, perInhabitant = false) =>
    value == null || !Number.isFinite(value) ? t.unavailable : (perInhabitant ? perHead : money).format(value);
  const showNumber = (value: number | null) => (value == null || !Number.isFinite(value) ? t.unavailable : number.format(value));

  function toggleSort(key: RankSortKey) {
    if (sortKey === key) {
      setDirection((current) => (current === "desc" ? "asc" : "desc"));
      return;
    }
    setSortKey(key);
    setDirection(key === "name" ? "asc" : "desc");
  }

  if (!index) return null;

  const headerButton = (key: RankSortKey, align: "left" | "right" = "right") => {
    const active = sortKey === key;
    return (
      <button
        type="button"
        onClick={() => toggleSort(key)}
        className={`inline-flex items-center gap-1 font-medium ${align === "right" ? "ml-auto" : ""} ${active ? "text-[var(--ink)]" : "text-[var(--muted)]"}`}
        aria-pressed={active}
      >
        {sortLabel(locale, key, index)}
        {active ? direction === "desc" ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" /> : null}
      </button>
    );
  };

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-white/80 p-6 shadow-sm sm:p-8" aria-labelledby="province-ranking-title">
      <div className="mb-3 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--accent)]">
        <Landmark className="h-3.5 w-3.5" />
        {t.eyebrow}
      </div>
      <h2 id="province-ranking-title" className="font-serif text-3xl text-[var(--ink)]">
        {t.title}
      </h2>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[var(--muted-strong)]">{t.intro}</p>
      <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[var(--muted-strong)]">
        {t.yearsNote(index.comparisonYears.transferencias, index.comparisonYears.tributos)}
      </p>

      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label={t.amountMode}>
        {(["nominal", "real"] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={mode === option}
            onClick={() => setMode(option)}
            className={`rounded-lg border px-3 py-1.5 text-sm ${
              mode === option ? "border-[var(--ink)] bg-[var(--ink)] text-white" : "border-[var(--border)] bg-white text-[var(--ink)]"
            }`}
          >
            {option === "nominal" ? t.modeNominal : t.modeReal}
          </button>
        ))}
      </div>
      {mode === "real" && ipc ? (
        <p className="mt-2 text-sm leading-relaxed text-[var(--muted-strong)]">{t.introReal(ipc.baseYear)}</p>
      ) : null}
      {mode === "real" && !ipc ? <p className="mt-2 text-sm leading-relaxed text-[var(--muted-strong)]">{t.realUnavailable}</p> : null}

      <div className="mt-6 grid gap-4 lg:grid-cols-[1.4fr_1fr_auto] lg:items-end">
        <label className="block text-sm text-[var(--muted-strong)]">
          {t.search}
          <span className="relative mt-1 block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full rounded-lg border border-[var(--border)] bg-white py-2 pl-9 pr-3 text-[var(--ink)]"
            />
          </span>
        </label>
        <label className="block text-sm text-[var(--muted-strong)]">
          {t.sortBy}
          <select
            value={sortKey}
            onChange={(event) => {
              const next = event.target.value as RankSortKey;
              setSortKey(next);
              setDirection(next === "name" ? "asc" : "desc");
            }}
            className="mt-1 w-full rounded-lg border border-[var(--border)] bg-white px-3 py-2 text-[var(--ink)]"
          >
            {(["name", ...SORT_KEYS] as RankSortKey[]).map((key) => (
              <option key={key} value={key}>
                {sortLabel(locale, key, index)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="ghost-button"
          onClick={() => setDirection((current) => (current === "desc" ? "asc" : "desc"))}
        >
          {direction === "desc" ? t.descending : t.ascending}
        </button>
      </div>

      <p className="mt-4 text-sm text-[var(--muted-strong)]">{t.shown(rows.length, index.municipios.length)}</p>

      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[64rem] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-[0.1em] text-[var(--muted)]">
              <th className="pb-2 pr-3 font-medium">{t.rank}</th>
              <th className="pb-2 pr-3 font-medium" aria-sort={sortKey === "name" ? (direction === "asc" ? "ascending" : "descending") : "none"}>
                {headerButton("name", "left")}
              </th>
              {SORT_KEYS.map((key) => (
                <th
                  key={key}
                  className="pb-2 pl-3 text-right font-medium"
                  aria-sort={sortKey === key ? (direction === "asc" ? "ascending" : "descending") : "none"}
                >
                  {headerButton(key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.geoId} className="border-t border-[var(--border)]">
                <td className="py-2 pr-3 tabular-nums text-[var(--muted-strong)]">{row.rank ?? t.unavailable}</td>
                <td className="py-2 pr-3">
                  <a href={geoPath(locale, row.pathPrefix)} className="font-medium text-[var(--accent)] underline-offset-2 hover:underline">
                    {row.name}
                  </a>
                </td>
                <td className="py-2 pl-3 text-right tabular-nums text-[var(--muted-strong)]">{showNumber(row.population)}</td>
                <td className="py-2 pl-3 text-right tabular-nums text-[var(--muted-strong)]">{showMoney(row.transferencias)}</td>
                <td className="py-2 pl-3 text-right tabular-nums text-[var(--muted-strong)]">{showMoney(row.tributos)}</td>
                <td className="py-2 pl-3 text-right tabular-nums text-[var(--muted-strong)]">{pct(row.autonomy)}</td>
                <td className="py-2 pl-3 text-right tabular-nums text-[var(--muted-strong)]">{showMoney(row.perCapitaTransferencias, true)}</td>
                <td className="py-2 pl-3 text-right tabular-nums text-[var(--muted-strong)]">{showMoney(row.perCapitaTributos, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 ? <p className="mt-4 text-sm text-[var(--muted-strong)]">{t.empty}</p> : null}
      <p className="mt-3 max-w-3xl text-xs leading-relaxed text-[var(--muted)]">{t.autonomyNote}</p>
    </section>
  );
}
