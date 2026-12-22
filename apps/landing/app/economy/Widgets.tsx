import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChartLine, Copy as CopyIcon, Download, GripVertical, Maximize2, Merge, Minimize2, MoreHorizontal, Pencil, Plus, Sparkles, Table2, Trash2, TrendingUp } from "lucide-react";
import {
  DEFINITION_TEXT_ES,
  POLICY_EVENTS,
  SERIES,
  SERIES_KINDS,
  SOURCES,
  UNOFFICIAL_SOURCE_ID,
  comparePoints,
  definitionsFor,
  isRestrictedSeries,
  isUnofficialSeries,
  seriesRefKey,
  fxShockOnPesoStock,
  indexAtOrBefore,
  projectTrend,
  purchaseVersusStock,
  purchasesOff,
  rebaseRealExchangeRate,
  reservesBridge,
  widgetRange,
  widgetTitle,
  type SeriesRef,
  type SimulationResult,
  type WidgetSpan,
  type WidgetSpec,
} from "@ciutatis/economy";
import { CorrelationBody, EventBody, HeatmapBody, RegressionBody, ScatterBody } from "./Analytics";
import { BandsBar, BandsCaption, bandsPlot } from "./Bands";
import { ChartScale, Sparkline, TimeChart, useChartScale, type PlotBand, type PlotEdge, type PlotEvent, type PlotFan, type PlotLine, type PlotNote, type PlotProjection, type PlotRule, type PlotSeries } from "./Chart";
import { CompareBody, MaturitiesNotice, isCompared } from "./Compare";
import { CommitInput, Legend, OwnRange, PeriodPills, type LegendItem } from "./Controls";
import { FORECAST_KEY, ForecastBar, ForecastCaption, defaultForecast, forecastPeriod, forecastPlot, forecastZoom } from "./Forecast";
import { InfoButton } from "./Info";
import { AuctionsBody, MaturitiesBody, SankeyBody } from "./Money";
import { CountUp, HighlightRing } from "./Motion";
import {
  buildSeries,
  dayNumber,
  downloadText,
  drawnRefs,
  formatDay,
  formatEdge,
  formatNumber,
  formatSigned,
  isoDay,
  refFrequency,
  refUnofficial,
  seriesColor,
  seriesCsv,
  type BuiltSeries,
  type PanelContext,
  type UnitInfo,
} from "./lib";

const SPAN_CLASS: Record<WidgetSpan, string> = {
  1: "col-span-1",
  2: "col-span-2",
  3: "col-span-2 @4xl:col-span-3",
  4: "col-span-2 @4xl:col-span-4",
};

function useAsync<T>(run: () => Promise<T>, deps: unknown[]): { data: T | null; error: string } {
  const [state, setState] = useState<{ data: T | null; error: string }>({ data: null, error: "" });
  useEffect(() => {
    let cancelled = false;
    run().then(
      (data) => {
        if (!cancelled) setState({ data, error: "" });
      },
      (error: unknown) => {
        if (!cancelled) setState({ data: null, error: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => {
      cancelled = true;
    };
    // The caller lists what the read depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export function titleFor(widget: WidgetSpec, context: PanelContext): string {
  const { t, index } = context;
  if (widget.title) return widget.title;
  if (widget.kind === "definitions") return `${t.kinds.definitions}: ${widget.group ? t.groups[widget.group] : ""}`;
  if (widget.kind === "simulation") {
    const kind = widget.simulation?.kind;
    return kind === "fx-rebase" ? t.simRebase : kind === "reserve-purchases-off" ? t.simPurchases : t.simShock;
  }
  if (widget.series.length === 0) return t.kinds[widget.kind];
  const names = widget.series.map((ref) => widgetTitle(index, { kind: widget.kind, series: [ref] }));
  // A regression is named for what it explains: the first series, then what explains it.
  if (widget.kind === "regression" && names.length >= 2) return names.length === 2 ? `${names[0]} ~ ${names[1]}` : `${names[0]} ~ ${names[1]} +${names.length - 2}`;
  return names.length <= 2 ? names.join(" · ") : `${names[0]} +${names.length - 1}`;
}

// ── Card ───────────────────────────────────────────────────────────────────

/** The title of a card and its buttons. On a card too narrow for both, the buttons go on a line of their own above the title. */
function CardHeader({ heading, children }: { heading: ReactNode; children: ReactNode }) {
  return (
    <header className="flex flex-wrap-reverse items-end gap-x-1 px-2 pt-2">
      <div className="flex min-w-0 flex-1 basis-40 items-start gap-1">{heading}</div>
      <div className="ml-auto flex shrink-0 items-center gap-0.5">{children}</div>
    </header>
  );
}

export function WidgetCard({ widget, context, onEdit }: { widget: WidgetSpec; context: PanelContext; onEdit: (widget: WidgetSpec) => void }) {
  const { t, dispatch, state } = context;
  const sortable = useSortable({ id: widget.id });
  const [menu, setMenu] = useState(false);
  const [merging, setMerging] = useState(false);
  const [table, setTable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [body, scale] = useChartScale<HTMLDivElement>(expanded);
  const menuRef = useRef<HTMLDivElement>(null);
  const hasSeries = SERIES_KINDS.includes(widget.kind);
  // The kinds that have a second reading as rows. With a comparison on, all but the chart have their figures in the card already.
  const hasTable = widget.kind === "chart" || (!isCompared(widget, context.compare) && ["scatter", "regression", "event", "sankey"].includes(widget.kind));

  useEffect(() => {
    if (!menu) return;
    function close(event: MouseEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !menuRef.current?.contains(event.target as Node)) {
        setMenu(false);
        setMerging(false);
      }
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menu]);

  useEffect(() => {
    if (!expanded) return;
    function close(event: KeyboardEvent) {
      if (event.key === "Escape") setExpanded(false);
    }
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [expanded]);

  const targets = state.widgets.filter((item) => item.id !== widget.id && SERIES_KINDS.includes(item.kind));
  const act = (run: () => void) => () => {
    run();
    setMenu(false);
    setMerging(false);
  };
  const itemClass =
    "flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--panel-strong)] focus:outline-none focus-visible:bg-[var(--panel-strong)]";
  const iconClass =
    "grid h-6 w-6 shrink-0 place-items-center rounded text-[var(--muted)] transition-colors hover:bg-[var(--panel-strong)] hover:text-[var(--ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]";
  const title = titleFor(widget, context);
  const asking = context.askingId === widget.id;
  const heading = (
    <>
      {expanded ? null : (
        <button
          type="button"
          className="mt-0.5 grid h-6 w-5 shrink-0 cursor-grab touch-none place-items-center rounded text-[var(--muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)] active:cursor-grabbing"
          aria-label={t.drag}
          title={t.drag}
          {...sortable.attributes}
          {...sortable.listeners}
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
      )}
      <h3 className={`min-w-0 flex-1 font-serif leading-snug text-[var(--ink)] ${expanded ? "pl-1 text-xl" : "py-0.5 text-[15px]"}`} title={title}>
        <span className="line-clamp-2">{title}</span>
        {drawnRefs(widget).some((item) => refUnofficial(context.index, item)) ? <UnofficialBadge context={context} /> : null}
      </h3>
    </>
  );

  return (
    <article
      ref={sortable.setNodeRef}
      id={`economy-widget-${widget.id}`}
      data-widget-id={widget.id}
      style={expanded ? undefined : { transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition }}
      className={
        expanded
          ? "fixed inset-2 z-40 flex min-w-0 flex-col overflow-y-auto rounded-md border border-[var(--border-strong)] bg-[var(--panel)] shadow-2xl sm:inset-6"
          : `${SPAN_CLASS[widget.span]} relative flex min-w-0 flex-col rounded-md border ${asking ? "border-[var(--accent)]" : "border-[var(--border)]"} bg-[var(--panel)] shadow-[0_1px_2px_rgba(28,25,23,0.04)] transition-colors ${
              sortable.isDragging ? "z-20 opacity-80 shadow-lg" : ""
            }`
      }
    >
      {!expanded && context.highlightId === widget.id ? <HighlightRing tick={context.highlightTick ?? 0} /> : null}
      <CardHeader heading={heading}>
        <InfoButton widget={widget} title={title} context={context} className={iconClass} />
        {context.onAskAbout ? (
          <button
            type="button"
            onClick={() => {
              // An expanded card covers the chat that this opens.
              setExpanded(false);
              context.onAskAbout?.(widget.id);
            }}
            aria-label={`${t.info.ask}: ${title}`}
            title={t.info.ask}
            aria-pressed={asking}
            className={`flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-[11px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              asking ? "bg-[var(--ink)] text-white" : "text-[var(--muted-strong)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {t.info.askShort}
          </button>
        ) : null}
        {hasTable ? (
          <button
            type="button"
            onClick={() => setTable((value) => !value)}
            className={iconClass}
            aria-label={table ? t.showChart : t.showTable}
            title={table ? t.showChart : t.showTable}
            aria-pressed={table}
          >
            {table ? <ChartLine className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
          </button>
        ) : null}
        {widget.kind === "stat" ? null : (
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            className={iconClass}
            aria-label={expanded ? t.collapse : t.expand}
            title={expanded ? t.collapse : t.expand}
            aria-pressed={expanded}
          >
            {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        )}
        <div ref={menuRef} className="shrink-0">
          <button
            type="button"
            onClick={() => setMenu((value) => !value)}
            className={iconClass}
            aria-label={t.menu}
            aria-haspopup="menu"
            aria-expanded={menu}
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
          {menu ? (
            <div
              role="menu"
              className="absolute right-1 top-9 z-30 w-52 min-w-[10.5rem] max-w-[calc(100%-0.5rem)] rounded-md border border-[var(--border-strong)] bg-[var(--panel)] p-1 shadow-lg"
            >
              {merging ? (
                <>
                  <p className="px-2 py-1 text-[11px] text-[var(--muted)]">{t.mergeHint}</p>
                  {targets.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      className={itemClass}
                      onClick={act(() => dispatch({ type: "mergeWidgets", sourceId: widget.id, targetId: item.id }))}
                    >
                      <span className="truncate">{titleFor(item, context)}</span>
                    </button>
                  ))}
                </>
              ) : (
                <>
                  <button type="button" role="menuitem" className={itemClass} onClick={act(() => onEdit(widget))}>
                    <Pencil className="h-3.5 w-3.5 text-[var(--muted)]" />
                    {t.edit}
                  </button>
                  <button type="button" role="menuitem" className={itemClass} onClick={act(() => dispatch({ type: "duplicateWidget", id: widget.id }))}>
                    <CopyIcon className="h-3.5 w-3.5 text-[var(--muted)]" />
                    {t.duplicate}
                  </button>
                  {widget.kind === "chart" && widget.mark !== "stack" && !widget.forecast && widget.series[0] ? (
                    <button
                      type="button"
                      role="menuitem"
                      className={itemClass}
                      onClick={act(() => {
                        const frequency = refFrequency(context.index, widget.series[0] as SeriesRef);
                        setTable(false);
                        dispatch({ type: "updateWidget", id: widget.id, patch: { forecast: defaultForecast(frequency), period: forecastPeriod(frequency, widget.period) } });
                      })}
                    >
                      <TrendingUp className="h-3.5 w-3.5 text-[var(--muted)]" />
                      {t.forecast.add}
                    </button>
                  ) : null}
                  {hasSeries && targets.length > 0 ? (
                    <button type="button" role="menuitem" className={itemClass} onClick={() => setMerging(true)}>
                      <Merge className="h-3.5 w-3.5 text-[var(--muted)]" />
                      {t.mergeWith}
                    </button>
                  ) : null}
                  {hasSeries ? (
                    <button
                      type="button"
                      role="menuitem"
                      className={itemClass}
                      onClick={act(() =>
                        downloadText(
                          `economia-${widget.id}.csv`,
                          seriesCsv(buildSeries(context, widget, context.range), context.index.vintage),
                        ),
                      )}
                    >
                      <Download className="h-3.5 w-3.5 text-[var(--muted)]" />
                      {t.download}
                    </button>
                  ) : null}
                  {/* A chart with bands already has these on the card. */}
                  {widget.kind === "chart" && !widget.bands ? (
                    <div className="border-t border-[var(--border)] px-2 py-1.5">
                      <PeriodPills period={widget.period} context={context} dates={false} onPick={(period) => dispatch({ type: "updateWidget", id: widget.id, patch: { period } })} />
                    </div>
                  ) : null}
                  <div className="flex items-center gap-1 px-2 py-1.5">
                    <span className="mr-auto text-xs text-[var(--muted)]">{t.size}</span>
                    {([1, 2, 3, 4] as const).map((span) => (
                      <button
                        key={span}
                        type="button"
                        title={t.sizes[span]}
                        aria-label={t.sizes[span]}
                        aria-pressed={widget.span === span}
                        onClick={() => dispatch({ type: "updateWidget", id: widget.id, patch: { span } })}
                        className={`grid h-6 w-6 place-items-center rounded text-[11px] font-semibold ${
                          widget.span === span ? "bg-[var(--ink)] text-white" : "text-[var(--muted-strong)] hover:bg-[var(--panel-strong)]"
                        }`}
                      >
                        {span}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    className={`${itemClass} border-t border-[var(--border)]`}
                    onClick={act(() => dispatch({ type: "removeWidget", id: widget.id }))}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[var(--muted)]" />
                    {t.remove}
                  </button>
                </>
              )}
            </div>
          ) : null}
        </div>
      </CardHeader>
      <div className="min-w-0 flex-1 px-3 pb-3 pt-1">
        <div ref={body}>
          <ChartScale value={scale}>
            <WidgetBody widget={widget} context={context} table={table} tall={expanded} />
          </ChartScale>
        </div>
      </div>
    </article>
  );
}

// ── Bodies ─────────────────────────────────────────────────────────────────

export function WidgetBody({
  widget,
  context,
  table = false,
  readOnly = false,
  tall = false,
}: {
  widget: WidgetSpec;
  context: PanelContext;
  table?: boolean;
  readOnly?: boolean;
  /** The card fills the screen, so a chart can take more height. */
  tall?: boolean;
}) {
  // The preview of the builder shows the widget being made. Compared, it would leave out the bands and the forecast that are being chosen.
  if (!readOnly && isCompared(widget, context.compare)) return <CompareBody widget={widget} context={context} table={table} />;
  switch (widget.kind) {
    case "chart":
      return table ? <TableBody widget={widget} context={context} readOnly={readOnly} /> : <ChartBody widget={widget} context={context} tall={tall} readOnly={readOnly} />;
    case "scatter":
      return <ScatterBody widget={widget} context={context} table={table} />;
    case "correlation":
      return <CorrelationBody widget={widget} context={context} />;
    case "regression":
      return <RegressionBody widget={widget} context={context} table={table} />;
    case "event":
      return <EventBody widget={widget} context={context} table={table} />;
    case "heatmap":
      return <HeatmapBody widget={widget} context={context} />;
    case "sankey":
      return <SankeyBody widget={widget} context={context} table={table} tall={tall} />;
    case "auctions":
      return <AuctionsBody widget={widget} context={context} tall={tall} />;
    case "maturities":
      return (
        <>
          {readOnly ? null : <MaturitiesNotice context={context} />}
          <MaturitiesBody context={context} tall={tall} table={table} />
        </>
      );
    case "stat":
      return <StatBody widget={widget} context={context} />;
    case "table":
      return <TableBody widget={widget} context={context} />;
    case "bridge":
      return <BridgeBody context={context} />;
    case "flows":
      return <FlowsBody context={context} />;
    case "definitions":
      return <DefinitionsBody widget={widget} context={context} readOnly={readOnly} />;
    case "simulation":
      return <SimulationBody widget={widget} context={context} readOnly={readOnly} />;
    case "sources":
      return <SourcesBody context={context} />;
    default:
      return null;
  }
}

function useBuilt(widget: WidgetSpec, context: PanelContext): BuiltSeries[] {
  const { index, t, today } = context;
  const { from, to } = widgetRange(widget.period, context.range);
  return useMemo(
    () => buildSeries({ index, t, today }, widget, { from, to }),
    // The parts of the widget that change the numbers. Which bands it has does not: only whether it has them, which pairs the closes by day.
    // Nor does which forecast it has: only whether it has one, which asks for the whole history of the first series.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [index, t, today, widget.series, widget.transform, widget.layers, widget.bands != null, widget.forecast != null, from, to],
  );
}

/** False while the reader drags the timeline. A chart then follows the drag as it is and does not start its motion over. */
function isSettled({ range, state }: PanelContext): boolean {
  return range.from === state.range.from && range.to === state.range.to;
}

function Empty({ built, context }: { built: BuiltSeries[]; context: PanelContext }) {
  const { t, locale } = context;
  const bounds = built.map((item) => item.bounds).find(Boolean);
  const frequency = built[0]?.frequency ?? "D";
  return (
    <div className="grid min-h-24 place-items-center rounded bg-[var(--panel-strong)] px-3 py-6 text-center text-xs text-[var(--muted-strong)]">
      <p>
        {t.noData}
        {bounds ? <span className="mt-1 block text-[var(--muted)]">{t.noDataHint(formatDay(bounds.from, locale, frequency), formatDay(bounds.to, locale, frequency))}</span> : null}
      </p>
    </div>
  );
}

/** The mark a number carries when no public body publishes it, or, with its own words, when it may not be republished. */
function UnofficialBadge({ context, label, note }: { context: PanelContext; label?: string; note?: string }) {
  return (
    <span
      className="mt-1 block w-fit rounded-sm border border-[var(--border-strong)] px-1 py-0.5 font-sans text-[10px] font-normal uppercase leading-none tracking-wide text-[var(--muted-strong)]"
      title={note ?? context.t.unofficialNote}
    >
      {label ?? context.t.unofficial}
    </span>
  );
}

function SourceLine({ built, context }: { built: BuiltSeries[]; context: PanelContext }) {
  const { t, locale, today } = context;
  // A combined series already lists its publishers joined with " · ".
  const publishers = [...new Set(built.flatMap((item) => item.publisher.split(" · ")).filter(Boolean))].join(" · ");
  const last = built.reduce<{ day: number; frequency: BuiltSeries["frequency"] } | null>((best, item) => {
    const day = item.points.days[item.points.days.length - 1];
    return day != null && (!best || day > best.day) ? { day, frequency: item.frequency } : best;
  }, null);
  return (
    <div className="mt-2 space-y-0.5 text-[11px] leading-snug text-[var(--muted)]">
      <p>
        {t.source}: {publishers}
        {last ? ` · ${t.lastData}: ${formatDay(last.day, locale, last.frequency)}` : ""}
      </p>
      {built.some((item) => item.computed) ? <p>{t.viewNote}</p> : null}
      {built.some((item) => item.unofficial) ? <p>{t.unofficialNote}</p> : null}
      {built.some((item) => item.spliced) ? <p>{t.splicedNote}</p> : null}
      {built.some((item) => item.restricted) ? <p>{t.restrictedNote}</p> : null}
      {built.some((item) => item.projected) ? <p>{t.projection(today)}</p> : null}
    </div>
  );
}

function toPlot(item: BuiltSeries, mark?: PlotSeries["mark"]): PlotSeries {
  return { key: item.key, label: item.label, color: item.color, days: item.points.days, values: item.points.values, gap: item.gap, frequency: item.frequency, mark };
}

/** The area between two series, on the days of the one with more points. The other is read as the chart reads it: its last value, while it is recent. */
function plotBetween(lower: BuiltSeries, upper: BuiltSeries, key: string, label: string): PlotBand {
  const [finer, other] = lower.points.days.length >= upper.points.days.length ? [lower, upper] : [upper, lower];
  const band: PlotBand = { key, label, color: lower.color, days: [], lower: [], upper: [], gap: finer.gap, opacity: 0.12, read: true };
  finer.points.days.forEach((day, position) => {
    const index = indexAtOrBefore(other.points.days, day);
    if (index < 0 || day - (other.points.days[index] ?? 0) > other.gap) return;
    const own = finer.points.values[position] ?? Number.NaN;
    const read = other.points.values[index] ?? Number.NaN;
    band.days.push(day);
    band.lower.push(finer === lower ? own : read);
    band.upper.push(finer === lower ? read : own);
  });
  return band;
}

/** One set of axes: everything a chart draws in one unit. */
interface Panel {
  unit: UnitInfo;
  names: string[];
  series: PlotSeries[];
  lines: PlotLine[];
  bands: PlotBand[];
  edges: PlotEdge[];
  projections: PlotProjection[];
  fans: PlotFan[];
  note?: (day: number) => string | null;
  digits?: number;
}

const NOTHING_HIDDEN: ReadonlySet<string> = new Set();
/** With more lines than this, their last values would cover one another. */
const MAX_LABELLED_LINES = 3;

function ChartBody({ widget, context, tall = false, readOnly = false }: { widget: WidgetSpec; context: PanelContext; tall?: boolean; readOnly?: boolean }) {
  const { t, locale } = context;
  const { index, today } = context;
  const { from, to } = widgetRange(widget.period, context.range);
  const fromDay = dayNumber(from);
  const toDay = dayNumber(to);
  const built = useBuilt(widget, context);
  // What the reader turned off in the legend. It is a way of looking, so it is not part of the widget.
  const [hidden, setHidden] = useState(NOTHING_HIDDEN);
  // The widget's own series. The rest of `built` comes from its layers.
  const own = useMemo(() => {
    const keys = new Set(widget.series.map(seriesRefKey));
    return built.filter((item) => keys.has(item.key));
  }, [built, widget.series]);
  const events = useMemo<PlotEvent[]>(
    () =>
      widget.events
        ? POLICY_EVENTS.filter((event) => event.date >= from && event.date <= to).map((event) => ({
            id: event.id,
            day: dayNumber(event.date),
            label: event[locale],
          }))
        : [],
    [widget.events, from, to, locale],
  );

  // The mean and the ±kσ of the first series. A stack has no line to put them around.
  const spec = widget.mark === "stack" ? undefined : widget.bands;
  const banded = spec ? own.find((item) => item.lead) : undefined;
  const sigma = useMemo(() => (spec && banded ? bandsPlot(banded, spec, fromDay, hidden, { t, locale }) : null), [spec, banded, fromDay, hidden, t, locale]);

  // The forecast of the first series. A stack has no line for it to start from.
  const ahead = widget.mark === "stack" ? undefined : widget.forecast;
  const source = ahead ? own.find((item) => item.history) : undefined;
  const forecast = useMemo(
    () => (ahead && source ? forecastPlot(source, ahead, widget.transform, toDay, { t, locale, index, today }, sigma?.digits) : null),
    [ahead, source, widget.transform, toDay, t, locale, index, today, sigma?.digits],
  );
  const fan = forecast?.fan ?? null;
  const zoom = fan ? forecastZoom(fan, fromDay, toDay, context.range) : null;

  // A straight line fitted to each line or area series over the range drawn, and its continuation. Not data: nothing below reads it.
  const trends = useMemo(() => {
    const periods = widget.projection;
    if (!periods || own.length > 3 || widget.mark === "stack") return [];
    return own.flatMap((item) => {
      // Two dashed lines past the same datum would be read as two forecasts, and only one of them is.
      if (fan && item === source) return [];
      const mark = widget.marks?.[widget.series.findIndex((ref) => seriesRefKey(ref) === item.key)] ?? widget.mark;
      if (mark !== "line" && mark !== "area") return [];
      const days: number[] = [];
      const values: number[] = [];
      item.points.days.forEach((day, position) => {
        const value = item.points.values[position];
        if (value == null || !Number.isFinite(value)) return;
        days.push(day);
        values.push(value);
      });
      const trend = projectTrend({ days, values }, item.frequency, periods);
      if (!trend) return [];
      const plot: PlotProjection = { key: item.key, color: item.color, fitted: trend.fitted, ahead: trend.ahead };
      return [{ item, plot, slope: trend.slope, r2: trend.r2 }];
    });
  }, [own, fan, source, widget.projection, widget.mark, widget.marks, widget.series]);

  // Two units never share an axis. Each unit gets its own panel on the same dates.
  const { panels, legend, undrawn } = useMemo(() => {
    const byUnit = new Map<string, Panel>();
    const panelFor = (unit: UnitInfo) => {
      const found = byUnit.get(unit.label);
      if (found) return found;
      const added: Panel = { unit, names: [], series: [], lines: [], bands: [], edges: [], projections: [], fans: [] };
      byUnit.set(unit.label, added);
      return added;
    };
    const layered = sigma != null || fan != null || (widget.layers ?? []).some((layer) => layer.type === "line" || layer.type === "band");
    const legend: LegendItem[] = [];
    const undrawn: string[] = [];
    // A series keeps its own mark by its place in the widget, not by its place among the ones that have data.
    const markOf = (item: BuiltSeries) => widget.marks?.[widget.series.findIndex((ref) => seriesRefKey(ref) === item.key)];

    for (const item of own) {
      const mark = markOf(item);
      legend.push({ key: item.key, label: item.label, color: item.color, style: layered && (mark ?? widget.mark) === "line" ? "solid" : undefined });
      // Its panel keeps its place when the series is hidden and something else is drawn there.
      const panel = panelFor(item.unit);
      if (hidden.has(item.key)) continue;
      panel.names.push(item.label);
      panel.series.push(toPlot(item, mark));
      const trend = trends.find((entry) => entry.item === item);
      if (trend) panel.projections.push(trend.plot);
    }
    if (sigma && banded) {
      const panel = panelFor(banded.unit);
      panel.lines.push(...sigma.lines);
      panel.bands.push(...sigma.bands);
      panel.edges.push(...sigma.edges);
      panel.note = sigma.note;
      panel.digits = sigma.digits;
      legend.splice(1, 0, ...sigma.legend);
    }
    if (fan && forecast && source) {
      legend.splice(1, 0, forecast.legend);
      // It starts at the last value of its series, so it goes away with it.
      if (!hidden.has(FORECAST_KEY) && !hidden.has(source.key)) {
        const panel = panelFor(source.unit);
        panel.fans.push(fan);
        // The bands stop at the last datum and the right edge is the forecast's: their levels are in the legend, the tooltip and the text below.
        panel.edges = [...forecast.edges];
        panel.digits = forecast.digits;
      }
    }
    widget.layers?.forEach((layer, position) => {
      const key = `layer-${position}`;
      const find = (ref: SeriesRef) => built.find((item) => item.key === seriesRefKey(ref));
      if (layer.type === "line") {
        const item = find(layer.ref);
        if (!item) return;
        const label = layer.label ?? item.label;
        const style = layer.style ?? "solid";
        legend.push({ key, label, color: item.color, style });
        if (hidden.has(key)) return;
        const panel = panelFor(item.unit);
        panel.names.push(label);
        panel.lines.push({ key, label, color: item.color, days: item.points.days, values: item.points.values, gap: item.gap, style, width: 1.75, read: true });
      } else if (layer.type === "band") {
        const lower = find(layer.lower);
        const upper = find(layer.upper);
        if (!lower || !upper) return;
        const label = layer.label ?? `${lower.label} – ${upper.label}`;
        if (lower.unit.label !== upper.unit.label) {
          undrawn.push(t.chart.layerUnits(label));
          return;
        }
        legend.push({ key, label, color: lower.color });
        if (hidden.has(key)) return;
        const panel = panelFor(lower.unit);
        panel.names.push(label);
        panel.bands.push(plotBetween(lower, upper, key, label));
      }
    });

    const panels = [...byUnit.values()].filter((panel) => panel.series.length + panel.lines.length + panel.bands.length > 0);
    for (const panel of panels) {
      // Next to a trend line or a forecast the right edge is not where the last value is.
      if (panel.note || trends.length > 0 || panel.fans.length > 0 || widget.mark === "stack") continue;
      const drawn = panel.series.filter((item) => (item.mark ?? widget.mark) === "line" || (item.mark ?? widget.mark) === "area");
      if (drawn.length > MAX_LABELLED_LINES) continue;
      for (const item of drawn) {
        const value = item.values.findLast((entry) => Number.isFinite(entry));
        if (value != null) panel.edges.push({ key: `last-${item.key}`, value, text: `${formatEdge(value, locale)}${panel.unit.suffix}`, color: item.color, tone: "var(--ink)" });
      }
    }
    return { panels, legend, undrawn };
  }, [built, own, banded, sigma, source, forecast, fan, trends, hidden, widget.layers, widget.marks, widget.mark, widget.series, t, locale]);

  const rules = useMemo<PlotRule[]>(
    () => (widget.layers ?? []).flatMap((layer, position) => (layer.type === "rule" ? [{ key: `layer-${position}`, value: layer.value, label: layer.label, style: layer.style }] : [])),
    [widget.layers],
  );
  const notes = useMemo<PlotNote[]>(
    () => (widget.layers ?? []).flatMap((layer, position) => (layer.type === "note" ? [{ key: `layer-${position}`, day: dayNumber(layer.at), text: layer.text }] : [])),
    [widget.layers],
  );

  const bandsBar = spec && banded ? <BandsBar widget={{ ...widget, bands: spec }} item={banded} context={context} readOnly={readOnly} /> : null;
  const bar = (
    <>
      {bandsBar}
      {/* The bar of a chart with bands already says which dates it draws, and changes them. */}
      {bandsBar && !readOnly ? null : <OwnRange widget={widget} context={context} readOnly={readOnly} />}
      {ahead && source && forecast && !readOnly ? <ForecastBar widget={widget} spec={ahead} item={source} made={forecast.made} zoom={zoom} context={context} /> : null}
    </>
  );
  const forecastNote =
    forecast && source ? (
      <ForecastCaption plot={forecast} item={source} widget={widget} noTrend={fan != null && widget.projection != null && own.length <= 3} context={context} readOnly={readOnly} />
    ) : null;
  if (built.every((item) => item.points.days.length === 0)) {
    return (
      <div>
        {bar}
        <Empty built={built} context={context} />
        {forecastNote}
      </div>
    );
  }
  // Every unit has the same dates under it, so the axis of all goes as far as the longest line past the data.
  const reach = [...trends.map((trend) => trend.plot.ahead.days), fan?.days ?? []].reduce((end, days) => Math.max(end, days[days.length - 1] ?? end), 0);
  const trendUnit = new Set(trends.map((trend) => trend.item.frequency)).size === 1 ? t.periods[trends[0]?.item.frequency ?? "D"] : t.analysis.trend.mixed;
  const height = tall ? (panels.length > 1 ? 240 : 420) : panels.length > 1 ? 132 : widget.span === 1 ? 150 : bandsBar || fan ? 248 : 216;
  return (
    <div>
      {bar}
      <Legend items={legend} hidden={hidden} onChange={setHidden} context={context} />
      {panels.map((panel, position) => (
        <div key={panel.unit.label}>
          <p className="text-[11px] text-[var(--muted)]">{panel.unit.label}</p>
          <TimeChart
            series={panel.series}
            lines={panel.lines}
            bands={panel.bands}
            edges={panel.edges}
            marker={panel.edges.length > 0}
            // A rule is one number, so it belongs to the first unit drawn. A note is a date, so it goes on every panel.
            rules={position === 0 ? rules : undefined}
            notes={notes}
            hoverNote={panel.note}
            digits={panel.digits}
            fromDay={fromDay}
            toDay={toDay}
            mark={widget.mark}
            height={height}
            events={events}
            locale={locale}
            suffix={panel.unit.suffix}
            label={`${panel.names.join(", ")}. ${panel.unit.label}. ${from} – ${to}.${panel.fans.length > 0 ? ` ${t.forecast.label}` : ""}`}
            totalLabel={t.total}
            projections={panel.projections}
            fans={panel.fans}
            extendTo={reach}
            replay={isSettled(context)}
          />
        </div>
      ))}
      {sigma && spec && banded ? <BandsCaption plot={sigma} spec={spec} item={banded} context={context} /> : null}
      {forecastNote}
      {widget.forecast && !ahead ? (
        <p className="mt-1 text-[11px] text-[var(--muted-strong)]">
          {t.forecast.stacked}{" "}
          {readOnly ? null : (
            <button
              type="button"
              className="font-medium text-[var(--ink)] underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--ink)]"
              onClick={() => context.dispatch({ type: "updateWidget", id: widget.id, patch: { forecast: undefined } })}
            >
              {t.forecast.remove}
            </button>
          )}
        </p>
      ) : null}
      {undrawn.map((text) => (
        <p key={text} className="mt-1 text-[11px] text-[var(--muted-strong)]">
          {text}
        </p>
      ))}
      {trends.length > 0 && widget.projection ? (
        <div className="mt-1 space-y-0.5 text-[11px] leading-snug text-[var(--muted)]">
          <p>{t.analysis.trend.note(widget.projection, trendUnit)}</p>
          {trends.map((trend) => (
            <p key={trend.item.key} className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
              <span className="inline-block h-0 w-3 shrink-0 translate-y-[-2px] border-t-[1.5px] border-dashed" style={{ borderColor: trend.item.color }} />
              <span className="min-w-0 max-w-full truncate" title={trend.item.label}>
                {trend.item.label}
              </span>
              <span className="tabular-nums">
                {t.analysis.trend.read(`${formatSigned(trend.slope, locale)}${trend.item.unit.suffix}`, formatNumber(trend.r2, locale))}
              </span>
            </p>
          ))}
        </div>
      ) : null}
      {events.length > 0 ? (
        <details className="mt-1 text-[11px] text-[var(--muted-strong)]">
          <summary className="cursor-pointer select-none text-[var(--muted)] hover:text-[var(--ink)]">▼ {t.event.inRange(events.length)}</summary>
          <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto">
            {POLICY_EVENTS.filter((event) => event.date >= from && event.date <= to).map((event) => (
              <li key={event.id} className="flex gap-2">
                <span className="shrink-0 tabular-nums text-[var(--muted)]">{event.date}</span>
                <a href={event.sourceUrl} target="_blank" rel="noreferrer" className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink)]">
                  {event[locale]}
                </a>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <SourceLine built={built} context={context} />
    </div>
  );
}

function StatBody({ widget, context }: { widget: WidgetSpec; context: PanelContext }) {
  const { t, locale } = context;
  const built = useBuilt(widget, context);
  const item = built[0];
  if (!item) return null;
  const count = item.points.days.length;
  if (count === 0) return <Empty built={built} context={context} />;
  const lastValue = item.points.values[count - 1] ?? Number.NaN;
  const lastDay = item.points.days[count - 1] ?? 0;
  const firstValue = item.points.values[0] ?? Number.NaN;
  const delta = lastValue - firstValue;
  const percent = firstValue !== 0 && item.unit.suffix !== "%" && widget.transform !== "cumsum" ? (lastValue / firstValue - 1) * 100 : null;
  const arrow = delta > 0 ? "▲" : delta < 0 ? "▼" : "■";
  return (
    <div>
      <p className="text-[26px] font-semibold leading-tight tracking-tight tabular-nums text-[var(--ink)]">
        <CountUp value={lastValue} from={firstValue} format={(value) => formatNumber(value, locale)} live={isSettled(context)} />
        {item.unit.suffix ? <span className="text-lg">{item.unit.suffix}</span> : null}
      </p>
      <p className="truncate text-[11px] text-[var(--muted)]" title={item.unit.label}>
        {item.unit.label} · {formatDay(lastDay, locale, item.frequency)}
      </p>
      {count > 1 && widget.transform !== "cumsum" ? (
        <p className="mt-1 text-xs tabular-nums text-[var(--muted-strong)]">
          <span aria-hidden="true" className="mr-1 text-[9px]">
            {arrow}
          </span>
          {percent != null ? `${formatSigned(percent, locale, 1)}%` : `${formatSigned(delta, locale)}${item.unit.suffix === "%" ? " p.p." : ""}`}{" "}
          <span className="text-[var(--muted)]">{t.inRange}</span>
        </p>
      ) : null}
      <div className="mt-1">
        <Sparkline
          days={item.points.days}
          values={item.points.values}
          color={seriesColor(0)}
          locale={locale}
          frequency={item.frequency}
          suffix={item.unit.suffix}
          replay={isSettled(context)}
        />
      </div>
      {/* The reading of the line opens over this row. */}
      <p className="mt-1 truncate text-[11px] text-[var(--muted)]" title={item.publisher}>
        {item.publisher}
      </p>
    </div>
  );
}

const TABLE_ROWS = 60;

function TableBody({ widget, context, readOnly = false }: { widget: WidgetSpec; context: PanelContext; readOnly?: boolean }) {
  const { t, locale } = context;
  const built = useBuilt(widget, context);
  const rows = useMemo(() => {
    const byDay = new Map<number, Array<number | null>>();
    built.forEach((item, column) => {
      item.points.days.forEach((day, index) => {
        let row = byDay.get(day);
        if (!row) {
          row = built.map(() => null);
          byDay.set(day, row);
        }
        row[column] = item.points.values[index] ?? null;
      });
    });
    return [...byDay.entries()].sort((a, b) => b[0] - a[0]);
  }, [built]);
  if (rows.length === 0) return <Empty built={built} context={context} />;
  const finest = (["D", "M", "Q", "S", "A"] as const).find((frequency) => built.some((item) => item.frequency === frequency)) ?? "D";
  return (
    <div>
      <OwnRange widget={widget} context={context} readOnly={readOnly} />
      <div className="max-h-72 overflow-auto rounded border border-[var(--border)]">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-[var(--panel-strong)] text-[var(--muted-strong)]">
            <tr>
              <th className="px-2 py-1.5 font-medium">{t.date}</th>
              {built.map((item) => (
                <th key={item.key} className="px-2 py-1.5 text-right font-medium">
                  <span className="line-clamp-2" title={item.label}>
                    {item.label}
                  </span>
                  <span className="block text-[10px] font-normal text-[var(--muted)]">{item.unit.label}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, TABLE_ROWS).map(([day, values]) => (
              <tr key={day} className="border-t border-[var(--border)]">
                <td className="whitespace-nowrap px-2 py-1 text-[var(--muted-strong)]">{formatDay(day, locale, finest)}</td>
                {values.map((value, column) => (
                  <td key={built[column]?.key ?? column} className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">
                    {value == null ? "" : `${formatNumber(value, locale)}${built[column]?.unit.suffix ?? ""}`}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > TABLE_ROWS ? <p className="mt-1 text-[11px] text-[var(--muted)]">{t.rowsShown(TABLE_ROWS, rows.length)}</p> : null}
      <SourceLine built={built} context={context} />
    </div>
  );
}

function Failed({ message }: { message: string }) {
  return <p className="rounded bg-[var(--panel-strong)] px-3 py-4 text-xs text-[var(--muted-strong)]">{message}</p>;
}

function BridgeBody({ context }: { context: PanelContext }) {
  const { t, locale, store, index, range } = context;
  const found = index.at(SERIES.reserves, dayNumber(range.to));
  const date = found ? isoDay(found.day) : range.to;
  const { data, error } = useAsync(() => reservesBridge(store, date), [store, date]);
  if (error) return <Failed message={error} />;
  if (!data) return <div className="h-32 animate-pulse rounded bg-[var(--panel-strong)]" />;
  const gross = Math.abs(data.find((step) => step.operation === "total")?.value ?? 0) || 1;
  return (
    <div>
      <p className="text-[11px] text-[var(--muted)]">
        {t.bridgeDate}: {formatDay(dayNumber(date), locale)} · {t.usdMillions}
      </p>
      <ul className="mt-2 space-y-2">
        {data.map((step) => (
          <li key={step.id} title={step.note}>
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="min-w-0 text-[var(--muted-strong)]">
                <span className="mr-1.5 rounded-sm bg-[var(--panel-strong)] px-1 py-0.5 text-[10px] uppercase tracking-wide text-[var(--muted)]">
                  {t.operation[step.operation] ?? step.operation}
                </span>
                {step.title}
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-[var(--ink)]">
                {step.value == null ? "—" : `${step.operation === "subtract" && step.value > 0 ? "−" : ""}${formatNumber(step.value, locale, 0)}`}
              </span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-[var(--panel-strong)]">
              <div
                className="h-1.5 rounded-full"
                style={{
                  width: `${Math.min(100, (Math.abs(step.value ?? 0) / gross) * 100)}%`,
                  background: step.operation === "subtract" ? seriesColor(1) : step.operation === "remainder" ? seriesColor(2) : seriesColor(0),
                  opacity: step.operation === "alternate" ? 0.45 : 1,
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FlowsBody({ context }: { context: PanelContext }) {
  const { t, locale, store } = context;
  const { from, to } = context.range;
  const { data, error } = useAsync(() => purchaseVersusStock(store, from, to), [store, from, to]);
  if (error) return <Failed message={error} />;
  if (!data) return <div className="h-32 animate-pulse rounded bg-[var(--panel-strong)]" />;
  const row = (label: string, value: number | null, strong = false) => (
    <li key={label} className={`flex items-baseline justify-between gap-3 py-1 text-xs ${strong ? "border-t border-[var(--border)] font-semibold" : ""}`}>
      <span className="min-w-0 text-[var(--muted-strong)]">{label}</span>
      <span className="shrink-0 tabular-nums text-[var(--ink)]">{value == null ? "—" : formatSigned(value, locale, 0)}</span>
    </li>
  );
  return (
    <div>
      <p className="text-[11px] text-[var(--muted)]">
        {t.flowsTitle(formatDay(dayNumber(from), locale), formatDay(dayNumber(to), locale))} · {t.usdMillions}
      </p>
      <ul className="mt-1">
        {data.flows.map((flow) => row(flow.title, flow.sum))}
        {row(t.stockChange, data.stockChange, true)}
        {row(t.residual, data.residual)}
      </ul>
    </div>
  );
}

function DefinitionsBody({ widget, context, readOnly }: { widget: WidgetSpec; context: PanelContext; readOnly: boolean }) {
  const { t, locale, index, range, dispatch } = context;
  const items = definitionsFor(widget.group);
  const day = dayNumber(range.to);
  return (
    // A narrow widget stacks each definition (name, text, figure) instead of scrolling a table sideways.
    <div className="@container">
      <table className="block w-full text-left text-xs @lg:table">
        <tbody className="block @lg:table-row-group">
          {items.map((item) => {
            const meta = item.seriesId ? index.get(item.seriesId) : undefined;
            const found = item.seriesId ? index.at(item.seriesId, day) : null;
            const percent = meta?.unit.startsWith("proporción");
            // The catalog's formula and gap are written in English; the Spanish page reads them translated.
            const text = (locale === "es" ? DEFINITION_TEXT_ES[item.id] : undefined) ?? item;
            return (
              <tr key={item.id} className="block border-t border-[var(--border)] py-2 align-top first:border-t-0 @lg:table-row @lg:py-0">
                <th scope="row" className="block pb-1 pr-3 font-medium text-[var(--ink)] @lg:table-cell @lg:w-[30%] @lg:py-2">
                  {item.title}
                  {item.role !== "published" ? (
                    <span className="mt-1 block w-fit rounded-sm bg-[var(--panel-strong)] px-1 py-0.5 text-[10px] font-normal uppercase tracking-wide text-[var(--muted)]">
                      {item.role === "unavailable" ? t.unavailable : t.reconstruction}
                    </span>
                  ) : null}
                  {meta && isUnofficialSeries(meta) ? <UnofficialBadge context={context} /> : null}
                  {meta && isRestrictedSeries(meta) ? <UnofficialBadge context={context} label={t.restricted} note={t.restrictedNote} /> : null}
                </th>
                <td className="block pb-1 pr-3 text-[var(--muted-strong)] @lg:table-cell @lg:py-2">
                  {text.formula}
                  {text.gap ? <span className="mt-1 block text-[var(--muted)]">{text.gap}</span> : null}
                </td>
                <td className="block whitespace-nowrap text-left @lg:table-cell @lg:w-[26%] @lg:py-2 @lg:text-right">
                  {found && meta ? (
                    <>
                      <span className="block font-semibold tabular-nums text-[var(--ink)]">
                        {formatNumber(percent ? found.value * 100 : found.value, locale)}
                        {percent ? "%" : ""}
                      </span>
                      <span className="block text-[10px] text-[var(--muted)]">
                        {percent ? meta.unit.replace("proporción", "%") : meta.unit} · {formatDay(found.day, locale, meta.frequency)}
                      </span>
                      {!readOnly && item.seriesId ? (
                        <button
                          type="button"
                          onClick={() => dispatch({ type: "addWidget", widget: { kind: "chart", series: [{ id: item.seriesId as string }] } })}
                          className="mt-1 inline-flex items-center gap-1 rounded px-1 py-0.5 text-[11px] text-[var(--muted-strong)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
                        >
                          <Plus className="h-3 w-3" />
                          {t.addSeries}
                        </button>
                      ) : null}
                    </>
                  ) : (
                    <span className="text-[var(--muted)]">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SimulationNotes({ result }: { result: SimulationResult }) {
  return (
    <details className="mt-2 text-[11px] text-[var(--muted)]">
      <summary className="cursor-pointer text-[var(--muted-strong)]">{result.label}</summary>
      <p className="mt-1">{result.formula}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {result.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </details>
  );
}

function SimulationBody({ widget, context, readOnly }: { widget: WidgetSpec; context: PanelContext; readOnly: boolean }) {
  const { t, locale, store, range, compare, dispatch, extent } = context;
  const spec = widget.simulation;
  const { data, error } = useAsync<SimulationResult | null>(async () => {
    if (!spec) return null;
    if (spec.kind === "fx-rebase") return rebaseRealExchangeRate(store, spec.baseYear);
    if (spec.kind === "reserve-purchases-off") return purchasesOff(store, spec.from);
    return fxShockOnPesoStock(spec.pesoStock, spec.fx, spec.shockPct);
  }, [store, JSON.stringify(spec)]);

  const plots = useMemo<PlotSeries[]>(() => {
    if (!data || data.kind === "fx-shock-debt") return [];
    const fromDay = dayNumber(range.from);
    const toDay = dayNumber(range.to);
    return data.series.map((item, position) => {
      const days: number[] = [];
      const values: number[] = [];
      for (const point of item.points) {
        const day = dayNumber(point.period);
        if (day < fromDay || day > toDay) continue;
        days.push(day);
        values.push(point.value);
      }
      return { key: item.id, label: item.title, color: seriesColor(position), days, values, gap: 12, frequency: "D" as const };
    });
  }, [data, range.from, range.to]);
  const [hidden, setHidden] = useState(NOTHING_HIDDEN);
  const shown = useMemo(() => plots.filter((item) => !hidden.has(item.key)), [plots, hidden]);
  // A simulation has no comparative body. Its line keeps the dates, so they can be found on it.
  const points = useMemo(() => comparePoints(compare).map(dayNumber), [compare]);

  if (!spec) return null;
  const update = (simulation: NonNullable<WidgetSpec["simulation"]>) => dispatch({ type: "updateWidget", id: widget.id, patch: { simulation } });

  return (
    <div>
      {!readOnly ? (
        <div className="mb-2 grid grid-cols-3 gap-2">
          {spec.kind === "fx-rebase" ? (
            <CommitInput
              type="number"
              label={t.baseYear}
              value={String(spec.baseYear)}
              min="2003"
              max={extent.to.slice(0, 4)}
              onCommit={(value) => {
                const year = Number(value);
                if (Number.isInteger(year) && year >= 1997 && year <= 2100) update({ kind: "fx-rebase", baseYear: year });
              }}
            />
          ) : null}
          {spec.kind === "reserve-purchases-off" ? (
            <div className="col-span-2">
              <CommitInput
                type="date"
                label={t.purchasesFrom}
                value={spec.from}
                min={extent.from}
                max={extent.to}
                onCommit={(value) => {
                  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) update({ kind: "reserve-purchases-off", from: value });
                }}
              />
            </div>
          ) : null}
          {spec.kind === "fx-shock-debt" ? (
            <>
              <CommitInput type="number" label={t.pesoStock} value={String(spec.pesoStock)} onCommit={(value) => Number(value) > 0 && update({ ...spec, pesoStock: Number(value) })} />
              <CommitInput type="number" label={t.fxRate} value={String(spec.fx)} onCommit={(value) => Number(value) > 0 && update({ ...spec, fx: Number(value) })} />
              <CommitInput type="number" label={t.shockPct} value={String(spec.shockPct)} onCommit={(value) => Number.isFinite(Number(value)) && value !== "" && update({ ...spec, shockPct: Number(value) })} />
            </>
          ) : null}
        </div>
      ) : null}

      {error ? <Failed message={error} /> : null}
      {!data && !error ? <div className="h-32 animate-pulse rounded bg-[var(--panel-strong)]" /> : null}

      {data && data.kind === "fx-shock-debt" ? (
        <dl className="grid grid-cols-2 gap-3">
          {data.series[0]?.points.map((point) => (
            <div key={point.period} className="rounded bg-[var(--panel-strong)] px-3 py-2">
              <dt className="text-[11px] text-[var(--muted-strong)]">{point.period === "published-fx" ? t.publishedFx : t.shockedFx}</dt>
              <dd className="text-lg font-semibold tabular-nums text-[var(--ink)]">
                {formatNumber(point.value, locale, 0)} <span className="text-xs font-normal text-[var(--muted)]">USD</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {data && data.kind !== "fx-shock-debt" ? (
        plots.every((item) => item.days.length === 0) ? (
          <Failed message={t.noData} />
        ) : (
          <>
            <Legend items={plots} hidden={hidden} onChange={setHidden} context={context} />
            <TimeChart
              series={shown}
              fromDay={dayNumber(range.from)}
              toDay={dayNumber(range.to)}
              mark="line"
              height={200}
              points={points}
              locale={locale}
              label={data.label}
              replay={isSettled(context)}
            />
          </>
        )
      ) : null}

      {data ? <SimulationNotes result={data} /> : null}
      <p className="mt-1 text-[11px] text-[var(--muted)]">{t.viewNote}</p>
    </div>
  );
}

function SourcesBody({ context }: { context: PanelContext }) {
  const { t, runs, index } = context;
  const counts = useMemo(() => {
    const bySource = new Map<string, number>();
    for (const item of index.list()) bySource.set(item.sourceId, (bySource.get(item.sourceId) ?? 0) + (index.has(item.id) ? 1 : 0));
    return bySource;
  }, [index]);
  return (
    <ul className="space-y-3">
      {SOURCES.map((source) => {
        const run = runs.find((item) => item.sourceId === source.id);
        return (
          <li key={source.id} className="text-xs">
            <p className="flex flex-wrap items-baseline gap-x-2 font-medium text-[var(--ink)]">
              <a href={source.url} target="_blank" rel="noreferrer" className="underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--ink)]">
                {source.name}
              </a>
              <span className="text-[11px] font-normal text-[var(--muted)]">
                {counts.get(source.id) ?? 0} series{run ? ` · ${run.ok ? t.runOk : t.runFailed}` : ""}
              </span>
            </p>
            {source.id === UNOFFICIAL_SOURCE_ID ? <UnofficialBadge context={context} /> : null}
            <p className="mt-0.5 text-[11px] leading-snug text-[var(--muted-strong)]">
              {t.license}: {source.license}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
