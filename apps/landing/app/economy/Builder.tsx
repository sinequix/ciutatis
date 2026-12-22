import { useEffect, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import {
  BAND_LEVELS,
  BAND_MODES,
  BAND_WINDOW,
  DEFINITION_GROUPS,
  EVENT_CATEGORIES,
  FLOW_IDS,
  MARKS,
  MAX_ANCHORS,
  MAX_LAG,
  MAX_PROJECTION,
  MAX_REGRESSORS,
  MAX_WIDGET_SERIES,
  MAX_WINDOW,
  POLICY_EVENTS,
  SERIES_KINDS,
  SERIES_MARKS,
  TRANSFORMS,
  WIDGET_KINDS,
  dayNumber,
  defaultPairForm,
  eventById,
  formulaFromText,
  isAnchor,
  normalizeWidget,
  pairOf,
  pairRef,
  refTitle,
  seriesRefKey,
  type BandsSpec,
  type ChartLayer,
  type CombineOp,
  type DefinitionGroup,
  type FlowId,
  type ForecastSpec,
  type Mark,
  type PairForm,
  type SeriesRef,
  type SimulationSpec,
  type Transform,
  type WidgetDraft,
  type WidgetKind,
  type WidgetPeriod,
  type WidgetSpan,
  type WidgetSpec,
} from "@ciutatis/economy";
import { pairName } from "./Bands";
import { PeriodPills, Pills } from "./Controls";
import { ForecastControls, defaultForecast, forecastPeriod } from "./Forecast";
import { SeriesPicker, SeriesSummary, searchSeries } from "./SeriesPicker";
import { WidgetBody } from "./Widgets";
import { BAND_COLORS, formatDay, formatNumber, refFrequency, seriesColor, type PanelContext } from "./lib";

const OP_SIGN: Record<CombineOp, string> = { ratio: "÷", diff: "−", sum: "+", product: "×" };

const DEFAULT_SIMULATIONS: Record<SimulationSpec["kind"], SimulationSpec> = {
  "fx-rebase": { kind: "fx-rebase", baseYear: 2015 },
  "reserve-purchases-off": { kind: "reserve-purchases-off", from: "2025-04-14" },
  "fx-shock-debt": { kind: "fx-shock-debt", pesoStock: 1_000_000_000_000, fx: 1000, shockPct: 10 },
};

/** The bands and the dates a "ratio with bands" starts with. */
const DEFAULT_BANDS: BandsSpec = { mode: "rolling", window: BAND_WINDOW.fallback, levels: [1, 2] };
const DEFAULT_BANDS_PERIOD: WidgetPeriod = "3m";

/** A line inside its bands, drawn with the same strokes as the chart it opens. */
function BandsGlyph() {
  return (
    <svg width={52} height={30} viewBox="0 0 52 30" fill="none" strokeLinecap="round" aria-hidden="true" className="shrink-0">
      <path d="M1 9C14 4 26 12 51 6V20C30 27 16 19 1 24Z" fill={BAND_COLORS[1]} opacity={0.1} />
      <path d="M1 4C14 0 26 7 51 2M1 28C16 24 30 31 51 25" stroke={BAND_COLORS[2]} strokeWidth={1.5} strokeDasharray="0.5 3.5" />
      <path d="M1 9C14 4 26 12 51 6M1 24C16 19 30 27 51 20" stroke={BAND_COLORS[1]} strokeWidth={1.25} strokeDasharray="4 3" />
      <path d="M1 18L7 13L13 16L19 9L25 14L31 20L37 15L43 17L47 11" stroke={BAND_COLORS.value} strokeWidth={1.75} strokeLinejoin="round" />
      <circle cx={47} cy={11} r={2.25} fill="var(--panel)" stroke={BAND_COLORS.value} strokeWidth={1.5} />
    </svg>
  );
}

/** The two series of a "ratio with bands" as they are picked. An empty id is one still to pick. */
interface PairDraft {
  a: string;
  b: string;
  form: PairForm;
}

type ForecastDraft = Omit<ForecastSpec, "horizon"> & { horizon: number | null };

export function Builder({ context, initial, onClose }: { context: PanelContext; initial: WidgetSpec | null; onClose: () => void }) {
  const { t, index, locale, dispatch } = context;
  const [kind, setKind] = useState<WidgetKind>(initial?.kind ?? "chart");
  const [series, setSeries] = useState<SeriesRef[]>(initial?.series ?? []);
  const [transform, setTransform] = useState<Transform>(initial?.transform ?? "level");
  const [mark, setMark] = useState<Mark>(initial?.mark ?? "line");
  const [span, setSpan] = useState<WidgetSpan | null>(initial?.span ?? null);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [group, setGroup] = useState<DefinitionGroup>(initial?.group ?? "reserves");
  const [simulation, setSimulation] = useState<SimulationSpec>(initial?.simulation ?? DEFAULT_SIMULATIONS["fx-rebase"]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DefinitionGroup | "all">("all");
  const [combine, setCombine] = useState<{ a: string; op: CombineOp; b: string }>({ a: "", op: "ratio", b: "" });
  const [formula, setFormula] = useState<{ text: string; failed: boolean }>({ text: "", failed: false });
  // The mark of each series, by series, so removing one leaves the others as they were.
  const [ownMarks, setOwnMarks] = useState<Record<string, Mark>>(() =>
    Object.fromEntries((initial?.marks ?? []).flatMap((item, position) => (initial?.series[position] ? [[seriesRefKey(initial.series[position]), item]] : []))),
  );
  const [events, setEvents] = useState(initial?.events ?? false);
  // Periods of trend past the last datum, as typed. Empty is none.
  const [projection, setProjection] = useState(initial?.projection ? String(initial.projection) : "");
  const [lag, setLag] = useState(initial?.lag ?? 0);
  const [anchors, setAnchors] = useState<string[]>(initial?.anchors ?? []);
  const [windowBefore, setWindowBefore] = useState(initial?.window?.before ?? 12);
  const [windowAfter, setWindowAfter] = useState(initial?.window?.after ?? 12);
  const [flow, setFlow] = useState<FlowId>(initial?.flow ?? "fiscal");
  const [customDate, setCustomDate] = useState("");
  const [period, setPeriod] = useState<WidgetPeriod | undefined>(initial?.period);
  const [bands, setBands] = useState<BandsSpec | null>(initial?.bands ?? null);
  // The window as typed. One out of bounds draws the default until it is in them.
  const [bandWindow, setBandWindow] = useState(String(initial?.bands?.window ?? BAND_WINDOW.fallback));
  const [layers, setLayers] = useState<ChartLayer[]>(initial?.layers ?? []);
  // A length of null follows the calendar of the first series until one is picked.
  const [forecast, setForecast] = useState<ForecastDraft | null>(initial?.forecast ?? null);
  // Set while the two series of a "ratio with bands" are picked by themselves, in place of the list.
  const [pair, setPair] = useState<PairDraft | null>(() => (initial?.bands ? pairOf(initial.series[0]) : null));

  const needsSeries = SERIES_KINDS.includes(kind);
  const limit = kind === "stat" || kind === "heatmap" ? 1 : kind === "scatter" ? 2 : kind === "regression" ? MAX_REGRESSORS + 1 : MAX_WIDGET_SERIES;
  const minimum = kind === "scatter" || kind === "correlation" || kind === "regression" ? 2 : 1;
  const trendPeriods = Number(projection);
  const trend = kind === "chart" && Number.isInteger(trendPeriods) && trendPeriods >= 1 ? Math.min(MAX_PROJECTION, trendPeriods) : undefined;
  const mixes = kind === "chart" && mark !== "stack" && series.length > 1;
  const paired = kind === "scatter" || (kind === "correlation" && series.length === 2);

  // A calculation chosen for one kind rarely suits the next: each kind starts with its own.
  function pickKind(next: WidgetKind) {
    setPair(null);
    if (next === kind) return;
    setKind(next);
    if (next === "scatter" || next === "correlation" || next === "regression") setTransform("yoy");
    else if (next === "event") setTransform("index");
    else if (kind === "scatter" || kind === "correlation" || kind === "regression" || kind === "event") setTransform("level");
  }

  function choosePair(next: PairDraft) {
    setPair(next);
    setSeries((current) => {
      const first = current[0];
      const before = pairOf(first);
      // The first series is the pair that was picked until now. The rest are the widget's own and stay.
      const replaces = before != null && pair != null && before.a === pair.a && before.b === pair.b && before.form === pair.form;
      const rest = replaces ? current.slice(1) : current;
      if (!next.a || !next.b || next.a === next.b) return rest;
      // The same two series measured another way keep the name they had.
      const kept = replaces && before.a === next.a && before.b === next.b && first && "label" in first ? first.label : undefined;
      return [pairRef(next.a, next.b, next.form, kept ?? pairName(index, pairRef(next.a, next.b, next.form)) ?? undefined), ...rest];
    });
  }

  function pickSide(side: "a" | "b", id: string) {
    const next = { ...(pair ?? { a: "", b: "", form: "ratio" as const }), [side]: id };
    const a = index.get(next.a);
    const b = index.get(next.b);
    choosePair(a && b ? { ...next, form: defaultPairForm(a, b) } : next);
  }

  /** One step to the chart with bands: it only asks for the two series. Two already picked are used. */
  function startPair() {
    if (pair) return;
    const picked = pairOf(series[0]);
    const ids = series.flatMap((ref) => ("id" in ref ? [ref.id] : []));
    const [a = "", b = ""] = ids.length >= 2 ? ids : [];
    const metaA = index.get(a);
    const metaB = index.get(b);
    setKind("chart");
    setMark("line");
    setTransform("level");
    setBands((current) => current ?? DEFAULT_BANDS);
    setPeriod((current) => current ?? DEFAULT_BANDS_PERIOD);
    if (picked) {
      setPair(picked);
      return;
    }
    setSeries([]);
    choosePair({ a, b, form: metaA && metaB ? defaultPairForm(metaA, metaB) : "ratio" });
  }

  function addAnchor(value: string) {
    if (!isAnchor(value)) return;
    setAnchors((current) => (current.includes(value) || current.length >= MAX_ANCHORS ? current : [...current, value]));
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  const catalog = useMemo(() => index.list().filter((item) => index.has(item.id)), [index]);
  const matches = useMemo(() => searchSeries(filter === "all" ? catalog : catalog.filter((item) => item.group === filter), query), [catalog, query, filter]);
  const groups = useMemo(() => DEFINITION_GROUPS.filter((item) => catalog.some((meta) => meta.group === item)), [catalog]);

  // A stack has no line to put a mean around.
  const banded = kind === "chart" && mark !== "stack" && bands != null;
  // Nor a line for a forecast to start from.
  const frequency = series[0] ? refFrequency(index, series[0]) : "D";
  const ahead: ForecastSpec | undefined =
    kind === "chart" && mark !== "stack" && forecast ? { method: forecast.method, horizon: forecast.horizon ?? defaultForecast(frequency).horizon, level: forecast.level } : undefined;
  const layerName = (layer: ChartLayer): string => {
    if (layer.type === "line") return layer.label ?? refTitle(index, layer.ref);
    if (layer.type === "band") return layer.label ?? `${refTitle(index, layer.lower)} – ${refTitle(index, layer.upper)}`;
    if (layer.type === "rule") return `${layer.label ?? t.chart.layerRule}: ${formatNumber(layer.value, locale)}`;
    return `${t.chart.layerNote}, ${formatDay(dayNumber(layer.at), locale)}: ${layer.text}`;
  };

  const fallbackMark: Mark = mark === "stack" ? "bars" : mark;
  const extras = {
    marks: mixes ? series.slice(0, limit).map((ref) => ownMarks[seriesRefKey(ref)] ?? fallbackMark) : undefined,
    events: kind === "chart" && events ? true : undefined,
    projection: trend,
    lag: paired && lag !== 0 ? lag : undefined,
    anchors: kind === "event" ? anchors : undefined,
    window: kind === "event" ? { before: windowBefore, after: windowAfter } : undefined,
    flow: kind === "sankey" ? flow : undefined,
    period: kind === "chart" ? period : undefined,
    bands: banded ? { ...bands, window: Number(bandWindow) } : undefined,
    layers: kind === "chart" && layers.length > 0 ? layers : undefined,
    forecast: ahead,
  };
  const draft: WidgetDraft = {
    kind,
    series: needsSeries ? series.slice(0, limit) : [],
    transform,
    mark,
    ...(span ? { span } : {}),
    ...(title.trim() ? { title: title.trim() } : {}),
    ...(kind === "definitions" ? { group } : {}),
    ...(kind === "simulation" ? { simulation } : {}),
    ...Object.fromEntries(Object.entries(extras).filter(([, value]) => value !== undefined)),
  };
  const preview = normalizeWidget(draft, initial?.id ?? "preview", (id) => index.has(id));
  const selectedKeys = new Set(series.map(seriesRefKey));

  function add(ref: SeriesRef) {
    if (selectedKeys.has(seriesRefKey(ref))) return;
    setSeries((current) => (limit === 1 ? [ref] : current.length >= limit ? current : [...current, ref]));
  }

  function submit() {
    if (!preview) return;
    if (initial) {
      dispatch({
        type: "updateWidget",
        id: initial.id,
        patch: {
          kind,
          series: preview.series,
          transform,
          mark,
          span: preview.span,
          title: title.trim() || undefined,
          group: kind === "definitions" ? group : undefined,
          simulation: kind === "simulation" ? simulation : undefined,
          // Every one is sent, so a field of the kind the widget had before does not linger.
          ...extras,
        },
      });
    } else {
      dispatch({ type: "addWidget", widget: draft });
    }
    onClose();
  }

  const field = "h-9 w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]";
  const chip = (active: boolean) =>
    `rounded px-2.5 py-1.5 text-xs font-medium transition-colors ${
      active ? "bg-[var(--ink)] text-white" : "bg-[var(--panel-strong)] text-[var(--muted-strong)] hover:text-[var(--ink)]"
    }`;
  const heading = "text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[rgba(28,25,23,0.45)] p-3 sm:p-6" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={initial ? t.builderEdit : t.builderTitle} className="w-full max-w-5xl rounded-lg border border-[var(--border-strong)] bg-[var(--page)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3 sm:px-6">
          <h2 className="font-serif text-xl text-[var(--ink)]">{initial ? t.builderEdit : t.builderTitle}</h2>
          <button type="button" onClick={onClose} aria-label={t.close} className="grid h-8 w-8 place-items-center rounded text-[var(--muted-strong)] hover:bg-[var(--border)] hover:text-[var(--ink)]">
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="grid gap-6 px-4 py-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
          <div className="min-w-0 space-y-5">
            <section>
              <h3 className={heading}>1 · {t.step1}</h3>
              <button
                type="button"
                aria-pressed={pair != null}
                onClick={startPair}
                className={`mt-2 flex w-full items-center gap-3 rounded border bg-[var(--panel)] px-3 py-2.5 text-left transition-colors ${
                  pair ? "border-[var(--ink)]" : "border-[var(--border)] hover:border-[var(--border-strong)]"
                }`}
              >
                <BandsGlyph />
                <span className="min-w-0">
                  <span className="block font-serif text-base leading-tight text-[var(--ink)]">{t.bands.shortcut}</span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-[var(--muted)]">{t.bands.shortcutHint}</span>
                </span>
              </button>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {WIDGET_KINDS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={kind === item && !pair}
                    onClick={() => pickKind(item)}
                    className={`rounded border px-2.5 py-2 text-left transition-colors ${
                      kind === item && !pair ? "border-[var(--ink)] bg-[var(--panel)]" : "border-[var(--border)] bg-[var(--panel)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <span className="block text-xs font-semibold text-[var(--ink)]">{t.kinds[item]}</span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-[var(--muted)]">{t.kindHints[item]}</span>
                  </button>
                ))}
              </div>
            </section>

            {pair ? (
              <section>
                <h3 className={heading}>2 · {t.step2}</h3>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {(["a", "b"] as const).map((side) => (
                    <SeriesPicker
                      key={side}
                      label={side === "a" ? t.bands.first : t.bands.second}
                      value={pair[side]}
                      catalog={catalog}
                      context={context}
                      onPick={(id) => pickSide(side, id)}
                      autoFocus={side === "a" && !pair.a}
                    />
                  ))}
                </div>
                {pair.a && pair.b && pair.a !== pair.b ? (
                  <div className="mt-2">
                    <Pills<PairForm>
                      label={t.bands.measure}
                      options={(["spread", "ratio"] as const).map((form) => ({ value: form, label: t.bands.forms[form], hint: t.bands.formHints[form] }))}
                      value={pair.form}
                      onPick={(form) => choosePair({ ...pair, form })}
                    />
                    <p className="mt-1 text-[11px] text-[var(--muted)]">{t.bands.formHints[pair.form]}</p>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-[var(--muted)]">{pair.a && pair.a === pair.b ? t.bands.samePair : t.bands.pickBoth}</p>
                )}
                <button type="button" onClick={() => setPair(null)} className="mt-2 text-xs text-[var(--muted-strong)] underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink)]">
                  {t.bands.list}
                </button>
              </section>
            ) : null}

            {needsSeries && !pair ? (
              <section>
                <h3 className={heading}>2 · {t.step2}</h3>
                <div className="mt-2 flex flex-wrap gap-1">
                  <button type="button" className={chip(filter === "all")} onClick={() => setFilter("all")}>
                    {t.allGroups}
                  </button>
                  {groups.map((item) => (
                    <button key={item} type="button" className={chip(filter === item)} onClick={() => setFilter(item)}>
                      {t.groups[item]}
                    </button>
                  ))}
                </div>
                <input type="search" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.search} aria-label={t.search} className={`${field} mt-2`} />
                <ul className="mt-2 max-h-56 overflow-y-auto rounded border border-[var(--border)] bg-[var(--panel)]">
                  {matches.length === 0 ? <li className="px-3 py-3 text-xs text-[var(--muted)]">{t.noMatches}</li> : null}
                  {matches.map((item) => {
                    const picked = selectedKeys.has(item.id);
                    return (
                      <li key={item.id} className="border-t border-[var(--border)] first:border-t-0">
                        <button
                          type="button"
                          disabled={picked || (limit > 1 && series.length >= limit)}
                          onClick={() => add({ id: item.id })}
                          className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[var(--panel-strong)] disabled:cursor-default disabled:opacity-45"
                        >
                          <SeriesSummary item={item} context={context} />
                          <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
                        </button>
                      </li>
                    );
                  })}
                </ul>

                <p className="mt-3 text-xs font-medium text-[var(--ink)]">
                  {t.selected} <span className="font-normal text-[var(--muted)]">· {t.maxSeries(limit)}</span>
                </p>
                {series.length < minimum ? <p className="mt-1 text-xs text-[var(--muted)]">{minimum > 1 ? t.analysis.noPairs : t.noneSelected}</p> : null}
                {kind === "regression" ? <p className="mt-1 text-xs text-[var(--muted)]">{t.analysis.regression.firstHint}</p> : null}
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {series.slice(0, limit).map((ref, position) => (
                    <li key={seriesRefKey(ref)} className="flex max-w-full items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] py-1 pl-2 pr-1 text-xs text-[var(--ink)]">
                      <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: seriesColor(position) }} />
                      <span className="truncate">{refTitle(index, ref)}</span>
                      <button
                        type="button"
                        aria-label={`${t.remove}: ${refTitle(index, ref)}`}
                        onClick={() => setSeries((current) => current.filter((item) => seriesRefKey(item) !== seriesRefKey(ref)))}
                        className="grid h-5 w-5 shrink-0 place-items-center rounded text-[var(--muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ul>

                <details className="mt-3 rounded border border-[var(--border)] bg-[var(--panel)] px-3 py-2">
                  <summary className="cursor-pointer text-xs font-medium text-[var(--ink)]">
                    {t.combine} <span className="font-normal text-[var(--muted)]">· {t.combineHint}</span>
                  </summary>
                  {/* A and B take half the width each, so the names in their lists can be read. */}
                  <div className="mt-2 grid items-end gap-2 sm:grid-cols-2">
                    <SeriesPicker label={t.bands.first} value={combine.a} catalog={catalog} context={context} onPick={(a) => setCombine((current) => ({ ...current, a }))} />
                    <SeriesPicker label={t.bands.second} value={combine.b} catalog={catalog} context={context} onPick={(b) => setCombine((current) => ({ ...current, b }))} />
                    <select aria-label={t.combine} className={field} value={combine.op} onChange={(event) => setCombine((current) => ({ ...current, op: event.target.value as CombineOp }))}>
                      {(Object.keys(OP_SIGN) as CombineOp[]).map((op) => (
                        <option key={op} value={op}>
                          {OP_SIGN[op]} {t.ops[op]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!combine.a || !combine.b || combine.a === combine.b}
                      onClick={() => add({ op: combine.op, a: combine.a, b: combine.b })}
                      className="hero-button h-9 !px-3 !py-0 text-xs disabled:opacity-45"
                    >
                      {t.combineAdd}
                    </button>
                  </div>
                  <form
                    className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const ref = formulaFromText(formula.text, index);
                      if (!ref) {
                        setFormula((current) => ({ ...current, failed: true }));
                        return;
                      }
                      add(ref);
                      setFormula({ text: "", failed: false });
                    }}
                  >
                    <label className="grid min-w-0 gap-1 text-xs text-[var(--muted)]">
                      {t.formulaLabel}
                      <input
                        className={field}
                        value={formula.text}
                        maxLength={400}
                        placeholder={t.formulaPlaceholder}
                        aria-invalid={formula.failed}
                        aria-describedby="builder-formula-help"
                        onChange={(event) => setFormula({ text: event.target.value, failed: false })}
                      />
                    </label>
                    <button type="submit" disabled={!formula.text.trim()} className="hero-button h-9 self-end !px-3 !py-0 text-xs disabled:opacity-45">
                      {t.formulaAdd}
                    </button>
                    <p id="builder-formula-help" role={formula.failed ? "alert" : undefined} className={`text-xs sm:col-span-2 ${formula.failed ? "font-medium text-[var(--ink)]" : "text-[var(--muted)]"}`}>
                      {formula.failed ? t.formulaFailed : t.formulaHint}
                    </p>
                  </form>
                </details>
              </section>
            ) : null}

            {kind === "definitions" ? (
              <section>
                <h3 className={heading}>2 · {t.group}</h3>
                <div className="mt-2 flex flex-wrap gap-1">
                  {DEFINITION_GROUPS.map((item) => (
                    <button key={item} type="button" className={chip(group === item)} onClick={() => setGroup(item)}>
                      {t.groups[item]}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {kind === "sankey" ? (
              <section>
                <h3 className={heading}>2 · {t.flow.pick}</h3>
                <div className="mt-2 flex flex-wrap gap-1">
                  {FLOW_IDS.map((item) => (
                    <button key={item} type="button" aria-pressed={flow === item} className={chip(flow === item)} onClick={() => setFlow(item)}>
                      {t.flow.names[item]}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {kind === "event" ? (
              <section>
                <h3 className={heading}>{t.event.pick}</h3>
                <p className="mt-1 text-xs text-[var(--muted)]">{t.event.pickHint}</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                  <select
                    aria-label={t.event.pick}
                    className={field}
                    value=""
                    onChange={(event) => addAnchor(event.target.value)}
                    disabled={anchors.length >= MAX_ANCHORS}
                  >
                    <option value="">{t.event.pick}…</option>
                    {EVENT_CATEGORIES.map((category) => (
                      <optgroup key={category} label={t.event.categories[category]}>
                        {POLICY_EVENTS.filter((item) => item.category === category)
                          .slice()
                          .reverse()
                          .map((item) => (
                            <option key={item.id} value={item.id} disabled={anchors.includes(item.id)}>
                              {item.date} · {item[locale]}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </select>
                  <div className="flex gap-2">
                    <input type="date" aria-label={t.event.customDate} className={`${field} sm:w-40`} value={customDate} onChange={(event) => setCustomDate(event.target.value)} />
                    <button
                      type="button"
                      disabled={!isAnchor(customDate) || anchors.length >= MAX_ANCHORS}
                      onClick={() => {
                        addAnchor(customDate);
                        setCustomDate("");
                      }}
                      className="hero-button h-9 shrink-0 !px-3 !py-0 text-xs disabled:opacity-45"
                    >
                      {t.event.addDate}
                    </button>
                  </div>
                </div>
                {anchors.length === 0 ? <p className="mt-2 text-xs text-[var(--muted)]">{t.event.none}</p> : null}
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {anchors.map((anchor, position) => {
                    const known = eventById(anchor);
                    const name = known ? `${known.date} · ${known[locale]}` : anchor;
                    return (
                      <li key={anchor} className="flex max-w-full items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] py-1 pl-2 pr-1 text-xs text-[var(--ink)]">
                        <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: seriesColor(position) }} />
                        <span className="truncate">{name}</span>
                        <button
                          type="button"
                          aria-label={`${t.remove}: ${name}`}
                          onClick={() => setAnchors((current) => current.filter((item) => item !== anchor))}
                          className="grid h-5 w-5 shrink-0 place-items-center rounded text-[var(--muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}

            {kind === "simulation" ? (
              <section>
                <h3 className={heading}>2 · {t.simulationKind}</h3>
                <div className="mt-2 flex flex-wrap gap-1">
                  {(
                    [
                      ["fx-rebase", t.simRebase],
                      ["reserve-purchases-off", t.simPurchases],
                      ["fx-shock-debt", t.simShock],
                    ] as const
                  ).map(([id, label]) => (
                    <button key={id} type="button" className={chip(simulation.kind === id)} onClick={() => setSimulation(DEFAULT_SIMULATIONS[id])}>
                      {label}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            <section>
              <h3 className={heading}>3 · {t.step3}</h3>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                {needsSeries ? (
                  <label className="flex flex-col gap-1 text-xs text-[var(--muted-strong)]">
                    {t.transform}
                    <select className={field} value={transform} onChange={(event) => setTransform(event.target.value as Transform)}>
                      {TRANSFORMS.map((item) => (
                        <option key={item} value={item}>
                          {t.transforms[item]}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {kind === "chart" ? (
                  <div className="flex flex-col gap-1 text-xs text-[var(--muted-strong)]">
                    {t.mark}
                    <div className="flex gap-1">
                      {MARKS.map((item) => (
                        <button key={item} type="button" aria-pressed={mark === item} className={`${chip(mark === item)} h-9 flex-1`} onClick={() => setMark(item)}>
                          {t.marks[item]}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                {mixes ? (
                  <div className="flex flex-col gap-1 text-xs text-[var(--muted-strong)] sm:col-span-2">
                    {t.seriesMark}
                    <ul className="space-y-1">
                      {series.slice(0, limit).map((ref, position) => {
                        const key = seriesRefKey(ref);
                        const own = ownMarks[key] ?? fallbackMark;
                        return (
                          <li key={key} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="flex min-w-0 flex-1 basis-40 items-center gap-1.5 text-[var(--ink)]">
                              <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: seriesColor(position) }} />
                              <span className="truncate">{refTitle(index, ref)}</span>
                            </span>
                            <span className="flex gap-1">
                              {SERIES_MARKS.map((item) => (
                                <button
                                  key={item}
                                  type="button"
                                  aria-pressed={own === item}
                                  className={chip(own === item)}
                                  onClick={() => setOwnMarks((current) => ({ ...current, [key]: item }))}
                                >
                                  {t.marks[item]}
                                </button>
                              ))}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ) : null}
                {kind === "chart" ? (
                  <div className="sm:col-span-2">
                    <PeriodPills period={period} context={context} onPick={setPeriod} />
                  </div>
                ) : null}
                {kind === "chart" && mark !== "stack" ? (
                  <fieldset className="min-w-0 sm:col-span-2">
                    <label className="flex items-center gap-2 text-xs text-[var(--muted-strong)]">
                      <input type="checkbox" checked={bands != null} onChange={(event) => setBands(event.target.checked ? DEFAULT_BANDS : null)} className="h-4 w-4 accent-[var(--ink)]" />
                      {t.bands.show}
                    </label>
                    {bands ? (
                      <div className="ml-6 mt-2 space-y-2">
                        <Pills
                          label={t.bands.label}
                          options={BAND_MODES.map((mode) => ({ value: mode, label: t.bands.modes[mode], hint: t.bands.modeHints[mode] }))}
                          value={bands.mode}
                          onPick={(mode) => setBands({ ...bands, mode })}
                        />
                        <p className="text-[11px] text-[var(--muted)]">{t.bands.modeHints[bands.mode]}</p>
                        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
                          {bands.mode === "rolling" ? (
                            <label className="flex flex-col gap-1 text-xs text-[var(--muted-strong)]">
                              {t.bands.window}
                              <input
                                type="number"
                                inputMode="numeric"
                                className={`${field} max-w-28`}
                                min={BAND_WINDOW.min}
                                max={BAND_WINDOW.max}
                                step={1}
                                value={bandWindow}
                                onChange={(event) => setBandWindow(event.target.value)}
                              />
                            </label>
                          ) : null}
                          <div role="group" aria-label={t.bands.levels} className="flex flex-col gap-1 text-xs text-[var(--muted-strong)]">
                            {t.bands.levels}
                            <span className="flex gap-1">
                              {BAND_LEVELS.map((level) => {
                                const on = bands.levels.includes(level);
                                return (
                                  <button
                                    key={level}
                                    type="button"
                                    aria-pressed={on}
                                    // One level has to stay: bands without any are only a mean.
                                    disabled={on && bands.levels.length === 1}
                                    className={`${chip(on)} h-9`}
                                    onClick={() => setBands({ ...bands, levels: BAND_LEVELS.filter((item) => (item === level ? !on : bands.levels.includes(item))) })}
                                  >
                                    ±{level}σ
                                  </button>
                                );
                              })}
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </fieldset>
                ) : null}
                {kind === "chart" && mark !== "stack" ? (
                  <fieldset className="min-w-0 sm:col-span-2">
                    <label className="flex items-center gap-2 text-xs text-[var(--muted-strong)]">
                      <input
                        type="checkbox"
                        checked={forecast != null}
                        onChange={(event) => {
                          setForecast(event.target.checked ? { ...defaultForecast(frequency), horizon: null } : null);
                          if (event.target.checked) setPeriod(forecastPeriod(frequency, period));
                        }}
                        className="h-4 w-4 accent-[var(--ink)]"
                      />
                      {t.forecast.show}
                    </label>
                    {ahead ? (
                      <div className="ml-6 mt-2 space-y-2">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                          <ForecastControls
                            value={ahead}
                            frequency={frequency}
                            made={null}
                            context={context}
                            // The length stays tied to the calendar until it is the one that changes.
                            onChange={(next) => setForecast({ ...next, horizon: next.horizon === ahead.horizon ? (forecast?.horizon ?? null) : next.horizon })}
                          />
                        </div>
                        <p className="text-[11px] text-[var(--muted)]">{t.forecast.label}</p>
                      </div>
                    ) : null}
                  </fieldset>
                ) : null}
                {kind === "chart" && layers.length > 0 ? (
                  <div className="flex min-w-0 flex-col gap-1 text-xs text-[var(--muted-strong)] sm:col-span-2">
                    {t.chart.layers}
                    <ul className="flex flex-wrap gap-1.5">
                      {layers.map((layer, position) => (
                        <li key={position} className="flex max-w-full items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] py-1 pl-2 pr-1 text-[var(--ink)]">
                          <span className="truncate">{layerName(layer)}</span>
                          <button
                            type="button"
                            aria-label={`${t.remove}: ${layerName(layer)}`}
                            onClick={() => setLayers((current) => current.filter((item) => item !== layer))}
                            className="grid h-5 w-5 shrink-0 place-items-center rounded text-[var(--muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {kind === "chart" ? (
                  <label className="flex items-center gap-2 text-xs text-[var(--muted-strong)] sm:col-span-2">
                    <input type="checkbox" checked={events} onChange={(event) => setEvents(event.target.checked)} className="h-4 w-4 accent-[var(--ink)]" />
                    {t.event.onChart}
                  </label>
                ) : null}
                {kind === "chart" ? (
                  <label className="flex flex-col gap-1 text-xs text-[var(--muted-strong)] sm:col-span-2">
                    {t.analysis.trend.field}
                    <input
                      type="number"
                      inputMode="numeric"
                      className={`${field} sm:max-w-40`}
                      min={1}
                      max={MAX_PROJECTION}
                      step={1}
                      value={projection}
                      placeholder="—"
                      onChange={(event) => setProjection(event.target.value)}
                    />
                    <span className="text-[11px] text-[var(--muted)]">{t.analysis.trend.hint}</span>
                  </label>
                ) : null}
                {paired ? (
                  <label className="flex flex-col gap-1 text-xs text-[var(--muted-strong)]">
                    {t.analysis.lagField}
                    <input
                      type="number"
                      className={field}
                      min={-MAX_LAG}
                      max={MAX_LAG}
                      step={1}
                      value={lag}
                      onChange={(event) => setLag(Math.max(-MAX_LAG, Math.min(MAX_LAG, Math.round(Number(event.target.value) || 0))))}
                    />
                    <span className="text-[11px] text-[var(--muted)]">{t.analysis.lagHint}</span>
                  </label>
                ) : null}
                {kind === "event" ? (
                  <>
                    <label className="flex flex-col gap-1 text-xs text-[var(--muted-strong)]">
                      {t.event.windowBefore}
                      <input
                        type="number"
                        className={field}
                        min={1}
                        max={MAX_WINDOW}
                        value={windowBefore}
                        onChange={(event) => setWindowBefore(Math.max(1, Math.min(MAX_WINDOW, Math.round(Number(event.target.value) || 1))))}
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-[var(--muted-strong)]">
                      {t.event.windowAfter}
                      <input
                        type="number"
                        className={field}
                        min={1}
                        max={MAX_WINDOW}
                        value={windowAfter}
                        onChange={(event) => setWindowAfter(Math.max(1, Math.min(MAX_WINDOW, Math.round(Number(event.target.value) || 1))))}
                      />
                    </label>
                  </>
                ) : null}
                <div className="flex flex-col gap-1 text-xs text-[var(--muted-strong)]">
                  {t.size}
                  <div className="flex gap-1">
                    {([1, 2, 3, 4] as const).map((item) => (
                      <button key={item} type="button" aria-pressed={(preview?.span ?? span) === item} className={`${chip((preview?.span ?? span) === item)} h-9 flex-1`} onClick={() => setSpan(item)} title={t.sizes[item]}>
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex flex-col gap-1 text-xs text-[var(--muted-strong)]">
                  {t.titleField}
                  <input className={field} value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} />
                </label>
              </div>
            </section>
          </div>

          <aside className="min-w-0 lg:sticky lg:top-4 lg:self-start">
            <h3 className={heading}>{t.preview}</h3>
            <div className="mt-2 min-h-40 rounded-md border border-[var(--border)] bg-[var(--panel)] p-3">
              {preview ? <WidgetBody widget={preview} context={context} readOnly /> : <p className="py-10 text-center text-xs text-[var(--muted)]">{t.noneSelected}</p>}
            </div>
          </aside>
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-[var(--border)] px-4 py-3 sm:px-6">
          <button type="button" onClick={onClose} className="ghost-button !px-4 !py-2">
            {t.cancel}
          </button>
          <button type="button" onClick={submit} disabled={!preview} className="hero-button-solid !px-4 !py-2 disabled:opacity-45">
            {initial ? t.save : t.add}
          </button>
        </footer>
      </div>
    </div>
  );
}
