"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack, SliderValue } from "@ui-sdk/react/slider";
import { Tabs, TabsList, TabsTab } from "@ui-sdk/react/tabs";
import snapshotJson from "@ciutatis/economy/snapshot.json";
import {
  DEFINITIONS,
  DEFAULT_VIEW,
  EconomyInputError,
  RATE_LIMIT,
  RATE_WINDOW_MS,
  allowRequest,
  fxShockOnPesoStock,
  guide,
  loadSnapshot,
  purchaseVersusStock,
  purchasesOff,
  rebaseRealExchangeRate,
  reservesBridge,
  type BridgeStep,
  type Citation,
  type DefinitionGroup,
  type EconomyStore,
  type SeriesMeta,
  type SimulationResult,
  type SnapshotFile,
  type ViewState,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";

const GROUPS: DefinitionGroup[] = ["reserves", "fx", "fiscal", "debt", "activity"];

const RANGE: Record<DefinitionGroup, { from: string; to: string }> = {
  reserves: { from: "2025-01-01", to: "2026-12-18" },
  fx: { from: "2025-01-01", to: "2026-12-18" },
  fiscal: { from: "2025-01-01", to: "2026-12-18" },
  debt: { from: "2019-07-01", to: "2020-08-31" },
  activity: { from: "2025-01-01", to: "2026-12-18" },
};

const GROUP_SERIES: Record<DefinitionGroup, string[]> = {
  reserves: ["bcra.monetarias.1", "bcra.monetarias.76", "bcra.monetarias.83", "bcra.monetarias.158", "bcra.monetarias.78"],
  fx: ["bcra.monetarias.4", "bcra.monetarias.5", "bcra.cambiarias.USD", "sspm.116.4_TCRZE_2015_D_36_4"],
  fiscal: [
    "sspm.452.3_RESULTADO_RIO_0_M_18_54",
    "sspm.452.3_RESULTADO_ERO_0_M_20_25",
    "sspm.452.3_INTERESES_TOS_0_M_15_62",
  ],
  debt: [],
  activity: ["sspm.143.3_NO_PR_2004_A_31", "imf.NGDP_RPCH.ARG", "wb.NY.GDP.MKTP.KD.ZG.ARG"],
};

const STROKES = ["#1f4b3a", "#8a5a2a", "#1d4e89", "#7a2e2e", "#3d3a4b"];

const copy = {
  en: {
    eyebrow: "Published series",
    title: "Argentina, with the definition next to the number",
    lede: "Each line names its source, unit, and vintage. A gap stays a gap. The guide changes this view only.",
    from: "From",
    to: "To",
    series: "Series",
    download: "Download CSV",
    definitions: "Definitions side by side",
    colDefinition: "Definition",
    colFormula: "Formula",
    colSeries: "Series",
    bridge: "Gross-to-remainder bridge",
    bridgeDate: "Bridge date",
    flows: "Purchases against the stock",
    purchasesOff: "Set BCRA purchases to zero after",
    baseYear: "Real exchange-rate base year",
    shock: "Exchange-rate shock on a peso stock",
    stock: "Peso stock",
    fx: "ARS per USD",
    ask: "Ask the guide",
    askHint: "Try: why do net reserves differ, or rebase the real exchange rate to base year 2015.",
    send: "Apply",
    sources: "Sources in this snapshot",
    empty: "No observations in this range.",
    truncated: "The query stopped at 5,000 rows.",
    unavailable: "No published series",
    loading: "Loading the snapshot…",
    groups: {
      reserves: "Reserves",
      fx: "Exchange rate",
      fiscal: "Fiscal",
      debt: "Debt",
      activity: "Activity",
    },
  },
  es: {
    eyebrow: "Series publicadas",
    title: "Argentina, con la definición al lado del número",
    lede: "Cada línea nombra su fuente, unidad y vintage. Un hueco sigue siendo un hueco. La guía solo cambia esta vista.",
    from: "Desde",
    to: "Hasta",
    series: "Series",
    download: "Descargar CSV",
    definitions: "Definiciones lado a lado",
    colDefinition: "Definición",
    colFormula: "Fórmula",
    colSeries: "Serie",
    bridge: "Puente de brutas al resto",
    bridgeDate: "Fecha del puente",
    flows: "Compras frente al stock",
    purchasesOff: "Poner en cero las compras del BCRA después de",
    baseYear: "Año base del tipo de cambio real",
    shock: "Shock del tipo de cambio sobre un stock en pesos",
    stock: "Stock en pesos",
    fx: "Pesos por dólar",
    ask: "Preguntale a la guía",
    askHint: "Probá: por qué las reservas netas dan distinto, o mostrame el tipo de cambio real con año base 2015.",
    send: "Aplicar",
    sources: "Fuentes de esta foto",
    empty: "No hay observaciones en este rango.",
    truncated: "La consulta se detuvo en 5.000 filas.",
    unavailable: "Sin serie publicada",
    loading: "Cargando la foto…",
    groups: {
      reserves: "Reservas",
      fx: "Tipo de cambio",
      fiscal: "Fiscal",
      debt: "Deuda",
      activity: "Actividad",
    },
  },
} as const;

const guideHits: number[] = [];

function formatNumber(value: number, locale: Locale): string {
  return new Intl.NumberFormat(locale === "es" ? "es-AR" : "en-US", { maximumFractionDigits: 2 }).format(value);
}

function csvEscape(value: string): string {
  return `"${value.replaceAll("\"", "\"\"")}"`;
}

export default function EconomyDashboard({ locale }: { locale: Locale }) {
  const t = copy[locale];
  const [store, setStore] = useState<EconomyStore | null>(null);
  const [catalog, setCatalog] = useState<SeriesMeta[]>([]);
  const [view, setView] = useState<ViewState>({ ...DEFAULT_VIEW, from: RANGE.reserves.from, to: RANGE.reserves.to });
  const [points, setPoints] = useState<Array<{ seriesId: string; period: string; vintage: string; value: number }>>([]);
  const [truncated, setTruncated] = useState(false);
  const [bridge, setBridge] = useState<BridgeStep[]>([]);
  const [bridgeDate, setBridgeDate] = useState("2026-12-15");
  const [flows, setFlows] = useState<{ flows: Array<{ id: string; title: string; sum: number }>; stockChange: number | null; residual: number | null } | null>(null);
  const [simulation, setSimulation] = useState<SimulationResult | null>(null);
  const [baseYear, setBaseYear] = useState(2015);
  const [shockPct, setShockPct] = useState(10);
  const [pesoStock, setPesoStock] = useState(1_000_000_000_000);
  const [fxLevel, setFxLevel] = useState(1000);
  const [purchaseDate, setPurchaseDate] = useState("2025-06-01");
  const [message, setMessage] = useState("");
  const [answer, setAnswer] = useState("");
  const [citations, setCitations] = useState<Citation[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void loadSnapshot(snapshotJson as SnapshotFile).then(async (loaded) => {
      const series = await loaded.listSeries();
      if (cancelled) return;
      setStore(loaded);
      setCatalog(series);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!store || view.seriesIds.length === 0) {
      setPoints([]);
      return;
    }
    let cancelled = false;
    void store
      .observations({ seriesIds: view.seriesIds, from: view.from, to: view.to, vintage: "latest", limit: 5000 })
      .then((page) => {
        if (cancelled) return;
        setPoints(page.observations);
        setTruncated(page.truncated);
      });
    return () => {
      cancelled = true;
    };
  }, [store, view]);

  useEffect(() => {
    if (!store || view.group !== "reserves") return;
    let cancelled = false;
    void reservesBridge(store, bridgeDate)
      .then((steps) => {
        if (!cancelled) setBridge(steps);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "bridge failed");
      });
    void purchaseVersusStock(store, view.from ?? RANGE.reserves.from, view.to ?? RANGE.reserves.to)
      .then((result) => {
        if (!cancelled) setFlows(result);
      })
      .catch(() => {
        if (!cancelled) setFlows(null);
      });
    return () => {
      cancelled = true;
    };
  }, [store, view.group, view.from, view.to, bridgeDate]);

  const byId = useMemo(() => new Map(catalog.map((series) => [series.id, series])), [catalog]);
  const visibleSeries = catalog.filter((series) => series.group === view.group);
  const chartSeries = view.seriesIds.map((id) => ({
    id,
    title: byId.get(id)?.title ?? id,
    unit: byId.get(id)?.unit ?? "",
    points: points.filter((point) => point.seriesId === id).map((point) => ({ period: point.period, value: point.value })),
  }));

  function selectGroup(group: DefinitionGroup): void {
    const debtYields = catalog.filter((series) => series.group === "debt" && series.id.endsWith(".yield")).slice(0, 4).map((series) => series.id);
    setView({
      group,
      seriesIds: group === "debt" ? debtYields : GROUP_SERIES[group],
      from: RANGE[group].from,
      to: RANGE[group].to,
    });
    setSimulation(null);
    setError("");
  }

  function toggleSeries(id: string): void {
    setView((current) => {
      const has = current.seriesIds.includes(id);
      const seriesIds = has ? current.seriesIds.filter((item) => item !== id) : [...current.seriesIds, id].slice(0, 8);
      return { ...current, seriesIds };
    });
  }

  async function runBaseYear(year: number): Promise<void> {
    if (!store) return;
    setBaseYear(year);
    try {
      const result = await rebaseRealExchangeRate(store, year);
      setSimulation(result);
      setError("");
    } catch (caught) {
      setError(caught instanceof EconomyInputError ? caught.message : "rebase failed");
    }
  }

  function runShock(nextPct: number, nextStock = pesoStock, nextFx = fxLevel): void {
    setShockPct(nextPct);
    try {
      setSimulation(fxShockOnPesoStock(nextStock, nextFx, nextPct));
      setError("");
    } catch (caught) {
      setError(caught instanceof EconomyInputError ? caught.message : "shock failed");
    }
  }

  async function runPurchasesOff(date: string): Promise<void> {
    if (!store) return;
    setPurchaseDate(date);
    try {
      setSimulation(await purchasesOff(store, date));
      setError("");
    } catch (caught) {
      setError(caught instanceof EconomyInputError ? caught.message : "simulation failed");
    }
  }

  async function onAsk(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!store) return;
    const decision = allowRequest(guideHits, Date.now(), RATE_LIMIT, RATE_WINDOW_MS);
    guideHits.splice(0, guideHits.length, ...decision.hits);
    if (!decision.ok) {
      setError(locale === "es" ? "Límite de la guía: 30 preguntas cada 10 minutos." : "Guide limit: 30 questions each 10 minutes.");
      return;
    }
    try {
      const reply = await guide(store, message, view);
      setView(reply.view);
      setSimulation(reply.simulation);
      setAnswer(reply.text);
      setCitations(reply.citations);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "guide failed");
    }
  }

  function downloadCsv(): void {
    const header = ["series_id", "title", "period", "vintage", "value", "unit", "publisher"];
    const lines = [header.join(",")];
    for (const point of points) {
      const series = byId.get(point.seriesId);
      lines.push(
        [
          point.seriesId,
          series?.title ?? "",
          point.period,
          point.vintage,
          String(point.value),
          series?.unit ?? "",
          series?.publisher ?? "",
        ]
          .map(csvEscape)
          .join(","),
      );
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `economia-${view.group}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (!store) {
    return <p className="px-4 py-16 text-sm text-[var(--muted-strong)]">{t.loading}</p>;
  }

  const runs = (snapshotJson as SnapshotFile).runs;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-10 px-4 py-10 sm:px-6 lg:px-12">
      <header className="max-w-3xl space-y-3">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">{t.eyebrow}</p>
        <h1 className="font-serif text-4xl text-[var(--ink)]">{t.title}</h1>
        <p className="text-base leading-relaxed text-[var(--muted-strong)]">{t.lede}</p>
      </header>

      <Tabs value={view.group} onValueChange={(value) => { if (value) selectGroup(value as DefinitionGroup); }}>
        <TabsList className="flex flex-wrap gap-2" aria-label={t.series}>
          {GROUPS.map((group) => (
            <TabsTab
              key={group}
              value={group}
              className="rounded-full border border-[var(--border)] px-3 py-1.5 text-sm text-[var(--muted-strong)] aria-selected:border-[var(--ink)] aria-selected:bg-[var(--ink)] aria-selected:text-[var(--page)]"
            >
              {t.groups[group]}
            </TabsTab>
          ))}
        </TabsList>
      </Tabs>

      <div className="grid gap-8 lg:grid-cols-[16rem_1fr]">
        <aside className="space-y-4">
          <label className="block text-xs uppercase tracking-widest text-[var(--muted)]">
            {t.from}
            <input
              type="date"
              value={view.from ?? ""}
              onChange={(event) => setView((current) => ({ ...current, from: event.target.value }))}
              className="mt-1 w-full rounded border border-[var(--border)] bg-transparent px-2 py-1.5 text-sm text-[var(--ink)]"
            />
          </label>
          <label className="block text-xs uppercase tracking-widest text-[var(--muted)]">
            {t.to}
            <input
              type="date"
              value={view.to ?? ""}
              onChange={(event) => setView((current) => ({ ...current, to: event.target.value }))}
              className="mt-1 w-full rounded border border-[var(--border)] bg-transparent px-2 py-1.5 text-sm text-[var(--ink)]"
            />
          </label>
          <fieldset className="space-y-2">
            <legend className="text-xs uppercase tracking-widest text-[var(--muted)]">{t.series}</legend>
            {visibleSeries.map((series) => (
              <label key={series.id} className="flex items-start gap-2 text-sm text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={view.seriesIds.includes(series.id)}
                  onChange={() => toggleSeries(series.id)}
                  className="mt-1"
                />
                <span>
                  {series.title}
                  <span className="block text-xs text-[var(--muted)]">{series.unit}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <button type="button" onClick={downloadCsv} className="text-sm font-medium text-[var(--accent)]">
            {t.download}
          </button>
        </aside>

        <div className="space-y-8">
          {error ? <p className="text-sm text-[var(--accent)]">{error}</p> : null}
          {truncated ? <p className="text-sm text-[var(--muted)]">{t.truncated}</p> : null}
          {chartSeries.every((series) => series.points.length === 0) ? (
            <p className="text-sm text-[var(--muted-strong)]">{t.empty}</p>
          ) : (
            chartSeries.map((series, index) => (
              <LineChart key={series.id} title={series.title} unit={series.unit} points={series.points} stroke={STROKES[index % STROKES.length] ?? STROKES[0]} locale={locale} />
            ))
          )}
          {simulation ? <SimulationBlock result={simulation} locale={locale} /> : null}

          {view.group === "reserves" ? (
            <section className="space-y-4">
              <h2 className="font-serif text-2xl text-[var(--ink)]">{t.bridge}</h2>
              <label className="block text-xs uppercase tracking-widest text-[var(--muted)]">
                {t.bridgeDate}
                <input
                  type="date"
                  value={bridgeDate}
                  onChange={(event) => setBridgeDate(event.target.value)}
                  className="mt-1 rounded border border-[var(--border)] bg-transparent px-2 py-1.5 text-sm text-[var(--ink)]"
                />
              </label>
              <Waterfall steps={bridge} locale={locale} />
              {flows ? (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold text-[var(--ink)]">{t.flows}</h3>
                  <ul className="space-y-1 text-sm text-[var(--muted-strong)]">
                    {flows.flows.map((flow) => (
                      <li key={flow.id}>
                        {flow.title}: {formatNumber(flow.sum, locale)}
                      </li>
                    ))}
                    <li>
                      Δ stock: {flows.stockChange == null ? "—" : formatNumber(flows.stockChange, locale)} · resto:{" "}
                      {flows.residual == null ? "—" : formatNumber(flows.residual, locale)}
                    </li>
                  </ul>
                </div>
              ) : null}
              <label className="block text-xs uppercase tracking-widest text-[var(--muted)]">
                {t.purchasesOff}
                <input
                  type="date"
                  value={purchaseDate}
                  onChange={(event) => void runPurchasesOff(event.target.value)}
                  className="mt-1 rounded border border-[var(--border)] bg-transparent px-2 py-1.5 text-sm text-[var(--ink)]"
                />
              </label>
            </section>
          ) : null}

          {view.group === "fx" ? (
            <section className="space-y-4">
              <h2 className="font-serif text-2xl text-[var(--ink)]">{t.baseYear}</h2>
              <Select value={String(baseYear)} onValueChange={(value) => { if (value) void runBaseYear(Number(value)); }}>
                <SelectTrigger className="inline-flex min-w-32 items-center justify-between rounded border border-[var(--border)] px-3 py-2 text-sm" aria-label={t.baseYear}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded border border-[var(--border)] bg-[var(--page)] p-1">
                  {[2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025].map((year) => (
                    <SelectItem key={year} value={String(year)} className="cursor-pointer rounded px-2 py-1 text-sm">
                      {year}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <h2 className="font-serif text-2xl text-[var(--ink)]">{t.shock}</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-xs uppercase tracking-widest text-[var(--muted)]">
                  {t.stock}
                  <input
                    type="number"
                    min={1}
                    value={pesoStock}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      setPesoStock(next);
                      runShock(shockPct, next, fxLevel);
                    }}
                    className="mt-1 w-full rounded border border-[var(--border)] bg-transparent px-2 py-1.5 text-sm text-[var(--ink)]"
                  />
                </label>
                <label className="text-xs uppercase tracking-widest text-[var(--muted)]">
                  {t.fx}
                  <input
                    type="number"
                    min={1}
                    value={fxLevel}
                    onChange={(event) => {
                      const next = Number(event.target.value);
                      setFxLevel(next);
                      runShock(shockPct, pesoStock, next);
                    }}
                    className="mt-1 w-full rounded border border-[var(--border)] bg-transparent px-2 py-1.5 text-sm text-[var(--ink)]"
                  />
                </label>
              </div>
              <Slider
                value={shockPct}
                min={-50}
                max={100}
                step={1}
                onValueChange={(value) => {
                  const next = typeof value === "number" ? value : value[0];
                  if (next != null) runShock(next);
                }}
                className="max-w-md space-y-2"
              >
                <SliderValue className="text-sm text-[var(--ink)]" />
                <SliderControl>
                  <SliderTrack className="relative h-1.5 rounded-full bg-[var(--border)]">
                    <SliderIndicator className="absolute h-full rounded-full bg-[var(--accent)]" />
                    <SliderThumb aria-label={t.shock} className="block h-4 w-4 rounded-full border border-[var(--ink)] bg-[var(--page)]" />
                  </SliderTrack>
                </SliderControl>
              </Slider>
            </section>
          ) : null}
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="font-serif text-2xl text-[var(--ink)]">{t.definitions}</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead className="text-xs uppercase tracking-widest text-[var(--muted)]">
              <tr>
                <th className="py-2 pr-4 font-medium">{t.colDefinition}</th>
                <th className="py-2 pr-4 font-medium">{t.colFormula}</th>
                <th className="py-2 font-medium">{t.colSeries}</th>
              </tr>
            </thead>
            <tbody>
              {DEFINITIONS.filter((item) => item.group === view.group).map((item) => (
                <tr key={item.id} className="border-t border-[var(--border)] align-top">
                  <td className="py-3 pr-4 font-medium text-[var(--ink)]">{item.title}</td>
                  <td className="py-3 pr-4 text-[var(--muted-strong)]">{item.formula}</td>
                  <td className="py-3 text-[var(--muted)]">
                    {item.role === "unavailable" ? t.unavailable : item.seriesId ?? item.role}
                    {item.gap ? ` — ${item.gap}` : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-6 border-t border-[var(--border)] pt-8 lg:grid-cols-[1.4fr_1fr]">
        <form onSubmit={(event) => void onAsk(event)} className="space-y-3">
          <h2 className="font-serif text-2xl text-[var(--ink)]">{t.ask}</h2>
          <p className="text-sm text-[var(--muted-strong)]">{t.askHint}</p>
          <textarea
            value={message}
            maxLength={500}
            onChange={(event) => setMessage(event.target.value)}
            className="min-h-24 w-full rounded border border-[var(--border)] bg-transparent px-3 py-2 text-sm text-[var(--ink)]"
          />
          <button type="submit" className="rounded bg-[var(--ink)] px-4 py-2 text-sm text-[var(--page)]">
            {t.send}
          </button>
          {answer ? <p className="text-sm leading-relaxed text-[var(--ink)]">{answer}</p> : null}
          {citations.length > 0 ? (
            <ul className="space-y-1 text-xs text-[var(--muted)]">
              {citations.map((citation) => (
                <li key={`${citation.seriesId}-${citation.period}`}>
                  {citation.title}: {formatNumber(citation.value, locale)} {citation.unit} · {citation.period} · {citation.publisher} · vintage {citation.vintage}
                </li>
              ))}
            </ul>
          ) : null}
        </form>
        <div>
          <h2 className="font-serif text-2xl text-[var(--ink)]">{t.sources}</h2>
          <ul className="mt-3 space-y-2 text-sm text-[var(--muted-strong)]">
            {runs.map((run) => (
              <li key={run.sourceId}>
                {run.sourceId}: {run.ok ? "ok" : "fail"} · {run.rows} · {run.detail}
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

function LineChart({
  title,
  unit,
  points,
  stroke,
  locale,
}: {
  title: string;
  unit: string;
  points: Array<{ period: string; value: number }>;
  stroke: string;
  locale: Locale;
}) {
  if (points.length === 0) return null;
  const step = Math.max(1, Math.ceil(points.length / 600));
  const sampled = points.filter((_, index) => index % step === 0 || index === points.length - 1);
  const values = sampled.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const width = 640;
  const height = 180;
  const path = sampled
    .map((point, index) => {
      const x = (index / Math.max(sampled.length - 1, 1)) * width;
      const y = height - ((point.value - min) / span) * height;
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
  const last = sampled[sampled.length - 1];
  return (
    <figure className="space-y-2">
      <figcaption className="flex items-baseline justify-between gap-4">
        <span className="text-sm font-medium text-[var(--ink)]">{title}</span>
        <span className="text-xs text-[var(--muted)]">
          {last ? formatNumber(last.value, locale) : ""} {unit}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-44 w-full" role="img" aria-label={title}>
        <path d={path} fill="none" stroke={stroke} strokeWidth="2" />
      </svg>
      <p className="text-xs text-[var(--muted)]">
        {sampled[0]?.period} → {last?.period}
      </p>
    </figure>
  );
}

function Waterfall({ steps, locale }: { steps: BridgeStep[]; locale: Locale }) {
  const totals = steps.filter((step) => step.value != null).map((step) => Math.abs(step.value ?? 0));
  const max = Math.max(...totals, 1);
  return (
    <ol className="space-y-2">
      {steps.map((step) => (
        <li key={`${step.operation}-${step.id}`} className="grid grid-cols-[10rem_1fr] items-center gap-3 text-sm">
          <span className="text-[var(--muted-strong)]">{step.title}</span>
          <span className="flex items-center gap-2">
            <span
              className="block h-2 rounded"
              style={{
                width: `${Math.max(4, ((Math.abs(step.value ?? 0) / max) * 100))}%`,
                background: step.operation === "remainder" ? "var(--accent)" : "var(--ink)",
                opacity: step.operation === "alternate" ? 0.35 : 1,
              }}
            />
            <span className="shrink-0 text-xs text-[var(--muted)]">{step.value == null ? "—" : formatNumber(step.value, locale)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

function SimulationBlock({ result, locale }: { result: SimulationResult; locale: Locale }) {
  return (
    <section className="space-y-3 rounded border border-[var(--border)] p-4">
      <h2 className="font-serif text-xl text-[var(--ink)]">{result.label}</h2>
      <p className="text-sm text-[var(--muted-strong)]">{result.formula}</p>
      {result.series.map((series, index) => (
        <LineChart
          key={series.id}
          title={series.title}
          unit=""
          points={series.points.filter((point) => Number.isFinite(point.value))}
          stroke={STROKES[(index + 1) % STROKES.length] ?? STROKES[0]}
          locale={locale}
        />
      ))}
      <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--muted)]">
        {result.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </section>
  );
}
