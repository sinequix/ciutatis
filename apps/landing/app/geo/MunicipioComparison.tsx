"use client";

// Puts a municipio next to up to four others of the Province: where it ranks
// per inhabitant, and a side-by-side table in nominal, real or per-inhabitant
// amounts. Reads the small index that scripts/civic-data writes next to the
// municipio files. The selection and the amount mode live in the address.

import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, Download, Scale, X } from "lucide-react";

import type { Locale } from "../../lib/routes";
import type { IpcIndex } from "./municipioFinance";
import {
  MAX_COMPARE_MUNICIPIOS,
  DEFAULT_COMPARE_MODE,
  compareAmount,
  comparisonCsv,
  defaultCompareSelection,
  parseCompareQuery,
  rankPerCapita,
  resolveCompareSelection,
  serializeCompareQuery,
  type CompareAmountMode,
  type CompareKey,
  type IndexEntry,
  type MunicipioIndex,
} from "./municipioCompare";

const INDEX_PATH = "/data/municipios/index.json";
const IPC_PATH = "/data/municipios/ipc.json";
const AMOUNT_MODES: CompareAmountMode[] = ["nominal", "real", "per_capita"];

const copy = {
  en: {
    title: "Compared with the rest of the Province",
    intro:
      "Compare up to five municipios of Buenos Aires. Each series uses the latest year that nearly every municipio reports in full.",
    perCapita: (label: string, year: number) => `${label} per inhabitant, ${year}`,
    rank: (rank: number, of: number) => `#${rank} of ${of}, from most to least`,
    median: (value: string) => `Provincial median: ${value}`,
    compareWith: "Add a municipio",
    selected: (count: number) => `${count} of ${MAX_COMPARE_MUNICIPIOS} municipios`,
    population: (year: number, projected: boolean) => `Population (${projected ? "projection " : "census "}${year})`,
    total: (label: string, year: number) => `${label} ${year}`,
    perHead: "per inhabitant",
    realOf: (year: number) => `constant pesos of ${year}`,
    populationPlain: "Population",
    noteNominal: "Amounts in current pesos, as published.",
    noteReal: (year: number) => `Amounts in constant pesos of ${year}, adjusted with the national CPI (INDEC).`,
    notePerCapita: "Per-inhabitant figures divide current pesos by the latest population figure available.",
    realUnavailable: "Constant-peso figures need the national CPI file. Those amounts stay blank.",
    taxesNote:
      "Decentralized provincial taxes vary widely between municipios, depending on which taxes each one collects; rural property tax, for example, weighs little where there is little farmland.",
    pick: "Choose a municipio",
    transferencias: "Provincial transfers",
    tributos: "Provincial taxes",
    amountMode: "How to read the amounts",
    modeNominal: "Nominal",
    modeReal: "Real",
    modePerCapita: "Per inhabitant",
    copyLink: "Copy link",
    copied: "Link copied",
    downloadCsv: "Download comparison (CSV)",
    remove: (name: string) => `Remove ${name}`,
    limitReached: "You can compare up to five municipios.",
  },
  es: {
    title: "Frente al resto de la Provincia",
    intro:
      "Compará hasta cinco municipios bonaerenses. Cada serie usa el último año que casi todos los municipios informan completo.",
    perCapita: (label: string, year: number) => `${label} por habitante, ${year}`,
    rank: (rank: number, of: number) => `Puesto ${rank} de ${of}, de mayor a menor`,
    median: (value: string) => `Mediana provincial: ${value}`,
    compareWith: "Agregar un municipio",
    selected: (count: number) => `${count} de ${MAX_COMPARE_MUNICIPIOS} municipios`,
    population: (year: number, projected: boolean) => `Población (${projected ? "proyección " : "censo "}${year})`,
    total: (label: string, year: number) => `${label} ${year}`,
    perHead: "por habitante",
    realOf: (year: number) => `pesos constantes de ${year}`,
    populationPlain: "Población",
    noteNominal: "Montos en pesos corrientes, tal como se publican.",
    noteReal: (year: number) => `Montos en pesos constantes de ${year}, ajustados con el IPC nacional (INDEC).`,
    notePerCapita: "Los valores por habitante dividen pesos corrientes por el último dato de población disponible.",
    realUnavailable: "Los pesos constantes necesitan el archivo del IPC nacional. Esos montos quedan en blanco.",
    taxesNote:
      "Los tributos provinciales descentralizados varían mucho de un municipio a otro según qué impuestos cobra cada uno; por ejemplo, el inmobiliario rural pesa poco donde hay poco campo.",
    pick: "Elegí un municipio",
    transferencias: "Transferencias provinciales",
    tributos: "Tributos provinciales",
    amountMode: "Cómo leer los montos",
    modeNominal: "Nominal",
    modeReal: "Real",
    modePerCapita: "Por habitante",
    copyLink: "Copiar enlace",
    copied: "Enlace copiado",
    downloadCsv: "Descargar comparación (CSV)",
    remove: (name: string) => `Quitar ${name}`,
    limitReached: "Podés comparar hasta cinco municipios.",
  },
};

function modeLabel(locale: Locale, mode: CompareAmountMode): string {
  const t = copy[locale];
  switch (mode) {
    case "nominal":
      return t.modeNominal;
    case "real":
      return t.modeReal;
    case "per_capita":
      return t.modePerCapita;
    default: {
      const exhaustive: never = mode;
      return exhaustive;
    }
  }
}

function amountLabel(locale: Locale, key: CompareKey, year: number, mode: CompareAmountMode, ipc: IpcIndex | null): string {
  const t = copy[locale];
  switch (mode) {
    case "nominal":
      return t.total(t[key], year);
    case "real":
      return ipc ? `${t.total(t[key], year)}, ${t.realOf(ipc.baseYear)}` : t.total(t[key], year);
    case "per_capita":
      return `${t[key]} ${t.perHead}`;
    default: {
      const exhaustive: never = mode;
      return exhaustive;
    }
  }
}

function writeCompareAddress(geoIds: string[], mode: CompareAmountMode, index: MunicipioIndex) {
  const { pathname, search, hash } = window.location;
  const next = serializeCompareQuery(search, geoIds, mode, index);
  const url = `${pathname}${next}${hash}`;
  if (`${pathname}${search}${hash}` === url) return;
  window.history.replaceState(window.history.state, "", url);
}

function downloadComparisonCsv(filename: string, csv: string) {
  const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function MunicipioComparison({ locale, geoId }: { locale: Locale; geoId: string }) {
  const t = copy[locale];
  const [index, setIndex] = useState<MunicipioIndex | null>(null);
  const [ipc, setIpc] = useState<IpcIndex | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [mode, setMode] = useState<CompareAmountMode>(DEFAULT_COMPARE_MODE);
  const [ready, setReady] = useState(false);
  const [copied, setCopied] = useState(false);
  const syncAddress = useRef(false);
  const copiedTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimer.current != null) window.clearTimeout(copiedTimer.current);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    syncAddress.current = false;
    fetch(INDEX_PATH, { headers: { Accept: "application/json" } })
      .then(async (response) => {
        if (!response.ok || !(response.headers.get("content-type") ?? "").includes("json")) return null;
        return (await response.json()) as MunicipioIndex;
      })
      .then((payload) => {
        if (cancelled || !payload?.comparisonYears || !Array.isArray(payload.municipios)) return;
        const query = parseCompareQuery(window.location.search);
        const selected = query.codes.length
          ? resolveCompareSelection(payload, geoId, query.codes)
          : defaultCompareSelection(payload, geoId);
        setIndex(payload);
        setSelectedIds(selected);
        setMode(query.mode ?? DEFAULT_COMPARE_MODE);
        setReady(true);
        if (query.codes.length || query.mode) {
          syncAddress.current = true;
          writeCompareAddress(selected, query.mode ?? DEFAULT_COMPARE_MODE, payload);
        }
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

  useEffect(() => {
    if (!ready || !index || !syncAddress.current) return;
    writeCompareAddress(selectedIds, mode, index);
  }, [ready, index, selectedIds, mode]);

  const tag = locale === "es" ? "es-AR" : "en-US";
  const money = useMemo(() => new Intl.NumberFormat(tag, { style: "currency", currency: "ARS", maximumFractionDigits: 0 }), [tag]);
  const moneyPerHead = useMemo(
    () => new Intl.NumberFormat(tag, { style: "currency", currency: "ARS", maximumFractionDigits: 2, minimumFractionDigits: 2 }),
    [tag],
  );
  const number = useMemo(() => new Intl.NumberFormat(tag), [tag]);

  if (!index) return null;
  const self = index.municipios.find((m) => m.geoId === geoId);
  if (!self) return null;
  const keys = (["transferencias", "tributos"] as const).filter((key) => index.comparisonYears[key] != null && rankPerCapita(index, key, geoId));
  if (keys.length === 0) return null;

  const selected = selectedIds
    .map((id) => index.municipios.find((entry) => entry.geoId === id) ?? null)
    .filter((entry): entry is IndexEntry => entry != null);
  const columns = selected.length ? selected : [self];
  const options = index.municipios
    .filter((entry) => !columns.some((column) => column.geoId === entry.geoId))
    .sort((a, b) => a.name.localeCompare(b.name, tag));
  const atLimit = columns.length >= MAX_COMPARE_MUNICIPIOS;
  const formatAmount = (value: number | null) => {
    if (value == null) return "—";
    return mode === "per_capita" ? moneyPerHead.format(value) : money.format(value);
  };

  const cell = (entry: IndexEntry | null, render: (entry: IndexEntry) => string | null) => (entry ? render(entry) ?? "—" : "—");
  const rows: { label: string; render: (entry: IndexEntry) => string | null }[] = [
    {
      label: self.population ? t.population(self.population.year, self.population.projected) : t.populationPlain,
      render: (e) => (e.population ? number.format(e.population.value) : null),
    },
    ...keys.map((key: CompareKey) => {
      const year = index.comparisonYears[key]!;
      return {
        label: amountLabel(locale, key, year, mode, ipc),
        render: (e: IndexEntry) => formatAmount(compareAmount(e, key, mode, year, ipc)),
      };
    }),
  ];

  const addMunicipio = (nextId: string) => {
    if (!nextId || atLimit) return;
    syncAddress.current = true;
    setSelectedIds((current) => (current.includes(nextId) || current.length >= MAX_COMPARE_MUNICIPIOS ? current : [...current, nextId]));
  };

  const removeMunicipio = (removeId: string) => {
    if (removeId === geoId) return;
    syncAddress.current = true;
    setSelectedIds((current) => current.filter((id) => id !== removeId));
  };

  const copyLink = async () => {
    const href = `${window.location.origin}${window.location.pathname}${serializeCompareQuery(window.location.search, columns.map((column) => column.geoId), mode, index)}${window.location.hash}`;
    try {
      await navigator.clipboard.writeText(href);
      setCopied(true);
      if (copiedTimer.current != null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt(t.copyLink, href);
    }
  };

  const note =
    mode === "nominal" ? t.noteNominal : mode === "real" ? (ipc ? t.noteReal(ipc.baseYear) : t.realUnavailable) : t.notePerCapita;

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

      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label={t.amountMode}>
        {AMOUNT_MODES.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={mode === option}
            onClick={() => {
              syncAddress.current = true;
              setMode(option);
            }}
            className={`rounded-lg border px-3 py-1.5 text-sm ${
              mode === option ? "border-[var(--ink)] bg-[var(--ink)] text-white" : "border-[var(--border)] bg-white text-[var(--ink)]"
            }`}
          >
            {modeLabel(locale, option)}
          </button>
        ))}
      </div>
      {mode === "real" && !ipc ? <p className="mt-2 text-sm leading-relaxed text-[var(--muted-strong)]">{t.realUnavailable}</p> : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {columns.map((entry) => (
          <span
            key={entry.geoId}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--panel)] px-3 py-1 text-sm text-[var(--ink)]"
          >
            {entry.name}
            {entry.geoId === geoId ? null : (
              <button type="button" className="text-[var(--muted)] hover:text-[var(--ink)]" onClick={() => removeMunicipio(entry.geoId)} aria-label={t.remove(entry.name)}>
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </span>
        ))}
        <span className="text-xs text-[var(--muted)]">{t.selected(columns.length)}</span>
      </div>

      <label className="mt-4 flex flex-wrap items-center gap-3 text-sm text-[var(--muted-strong)]">
        {t.compareWith}
        <select
          value=""
          disabled={atLimit}
          onChange={(event) => addMunicipio(event.target.value)}
          className="rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-[var(--ink)] disabled:opacity-60"
        >
          <option value="">{atLimit ? t.limitReached : t.pick}</option>
          {options.map((m) => (
            <option key={m.geoId} value={m.geoId}>
              {m.name}
            </option>
          ))}
        </select>
      </label>

      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" className="ghost-button inline-flex" onClick={() => void copyLink()}>
          <Copy className="h-4 w-4" />
          <span aria-live="polite">{copied ? t.copied : t.copyLink}</span>
        </button>
        <button
          type="button"
          className="ghost-button inline-flex"
          onClick={() => downloadComparisonCsv(`comparacion-municipios-${mode}.csv`, comparisonCsv(locale, mode, index, columns, ipc))}
        >
          <Download className="h-4 w-4" />
          {t.downloadCsv}
        </button>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[28rem] text-sm">
          <thead>
            <tr className="text-left text-xs uppercase tracking-[0.1em] text-[var(--muted)]">
              <th className="pb-2 font-medium" />
              {columns.map((entry) => (
                <th key={entry.geoId} className="pb-2 text-right font-medium">
                  {entry.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className="border-t border-[var(--border)]">
                <td className="py-1.5 text-[var(--ink)]">{row.label}</td>
                {columns.map((entry) => (
                  <td key={entry.geoId} className="py-1.5 text-right tabular-nums text-[var(--muted-strong)]">
                    {cell(entry, row.render)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[var(--muted)]">
        {note}
        {keys.includes("tributos") ? ` ${t.taxesNote}` : ""}
      </p>
    </div>
  );
}
