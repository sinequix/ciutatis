import { useId, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import {
  MIN_PAIRS,
  alignedSeries,
  bucketDay,
  coarsest,
  correlationMatrix,
  eventById,
  eventPath,
  indexAtOrBefore,
  MERVAL_SPLICE_SOURCE_ID,
  isRestrictedSeries,
  isUnofficialSeries,
  lagProfile,
  linearFit,
  pairUp,
  refTitle,
  regressSeries,
  resample,
  rollingCorrelation,
  seasonGrid,
  seriesRefIds,
  seriesRefKey,
  strongestLag,
  type Bucketed,
  type Column,
  type EventPath,
  type Frequency,
  type LagPoint,
  type Pair,
  type SeriesRef,
  type WidgetSpec,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { MarkFrame, TimeChart, nearestMark, useChartHeight, useMarks, useWidth, type MarkReading } from "./Chart";
import {
  PALETTE,
  dayNumber,
  formatCompact,
  formatDay,
  formatNumber,
  formatSigned,
  niceTicks,
  refFrequency,
  scaledColumn,
  seriesColor,
  unitInfo,
  type PanelContext,
  type UnitInfo,
} from "./lib";

// ── Shared pieces ──────────────────────────────────────────────────────────

export function Note({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-24 place-items-center rounded bg-[var(--panel-strong)] px-3 py-6 text-center text-xs text-[var(--muted-strong)]">
      <p>{children}</p>
    </div>
  );
}

/** A labelled number. The label wears the muted ink, the number the strong one. */
export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-[6.5rem] flex-1 rounded border border-[var(--border)] px-2 py-1.5">
      <dt className="text-[10px] uppercase tracking-wide text-[var(--muted)]">{label}</dt>
      <dd className="text-sm font-semibold tabular-nums text-[var(--ink)]">{value}</dd>
      {hint ? <dd className="text-[10px] leading-snug text-[var(--muted-strong)]">{hint}</dd> : null}
    </div>
  );
}

/** Who publishes the series a widget reads, and the marks a reader needs with them. */
export function Sources({ ids, context, notes = [] }: { ids: string[]; context: PanelContext; notes?: string[] }) {
  const { index, t } = context;
  const metas = [...new Set(ids)].map((id) => index.get(id)).filter((meta) => meta != null);
  const publishers = [...new Set(metas.map((meta) => meta.publisher))].filter(Boolean).join(" · ");
  return (
    <div className="mt-2 space-y-0.5 text-[11px] leading-snug text-[var(--muted)]">
      {publishers ? (
        <p>
          {t.source}: {publishers}
        </p>
      ) : null}
      {notes.map((note) => (
        <p key={note}>{note}</p>
      ))}
      {metas.some((meta) => isUnofficialSeries(meta)) ? <p>{t.unofficialNote}</p> : null}
      {metas.some((meta) => meta.sourceId === MERVAL_SPLICE_SOURCE_ID) ? <p>{t.splicedNote}</p> : null}
      {metas.some((meta) => isRestrictedSeries(meta)) ? <p>{t.restrictedNote}</p> : null}
    </div>
  );
}

function Swatches({ items }: { items: Array<{ key: string; label: string; color: string }> }) {
  if (items.length < 2) return null;
  return (
    <ul className="mb-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--muted-strong)]">
      {items.map((item) => (
        <li key={item.key} className="flex min-w-0 items-center gap-1.5">
          <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: item.color }} />
          <span className="truncate" title={item.label}>
            {item.label}
          </span>
        </li>
      ))}
    </ul>
  );
}

interface AlignedSeries {
  key: string;
  ref: SeriesRef;
  label: string;
  unit: UnitInfo;
  color: string;
  data: Bucketed;
  ids: string[];
}

/** The columns of a widget up to the snapshot date. A projection the source publishes after it is not read. */
function columnsOf(widget: Pick<WidgetSpec, "series" | "transform">, context: Pick<PanelContext, "index" | "t" | "today">) {
  const { index, t } = context;
  const todayDay = dayNumber(context.today);
  return widget.series.flatMap((ref, position) => {
    const unit = unitInfo(index, ref, widget.transform, t);
    const raw = scaledColumn(index, ref, unit.scale);
    if (!raw) return [];
    const end = indexAtOrBefore(raw.days, todayDay) + 1;
    const column: Column =
      end >= raw.days.length ? raw : { days: Array.prototype.slice.call(raw.days, 0, end), values: Array.prototype.slice.call(raw.values, 0, end) };
    return [{ ref, position, unit, column, frequency: refFrequency(index, ref) }];
  });
}

/** Every series of the widget on one calendar, the least frequent one, with the widget's transform, cut to the range. */
function useAligned(widget: WidgetSpec, context: PanelContext): { frequency: Frequency; series: AlignedSeries[] } {
  const { index, t, today, range } = context;
  return useMemo(() => {
    const columns = columnsOf(widget, { index, t, today });
    const frequency = coarsest(columns.map((item) => item.frequency));
    const fromDay = dayNumber(range.from);
    const toDay = dayNumber(range.to);
    const series = columns.map((item) => ({
      key: seriesRefKey(item.ref),
      ref: item.ref,
      label: refTitle(index, item.ref),
      unit: item.unit,
      color: seriesColor(item.position),
      data: alignedSeries(item.column, frequency, widget.transform, fromDay, toDay),
      ids: seriesRefIds(item.ref),
    }));
    return { frequency, series };
    // The series list and the transform are the only parts of the widget that change the numbers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, t, today, widget.series, widget.transform, range.from, range.to]);
}

const signed = (value: number, locale: Locale) => formatSigned(value, locale, 2);

// ── Scatter ────────────────────────────────────────────────────────────────

function ScatterPlot({
  pairs,
  fit,
  frequency,
  locale,
  first,
  second,
  label,
  hint,
}: {
  pairs: Pair[];
  fit: { slope: number; intercept: number } | null;
  frequency: Frequency;
  locale: Locale;
  first: AlignedSeries;
  second: AlignedSeries;
  label: string;
  hint: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const clip = useId();
  const marks = useMarks(pairs.length);
  const hover = marks.index;
  const xSuffix = first.unit.suffix;
  const ySuffix = second.unit.suffix;
  const asked = Math.round(Math.max(170, Math.min(320, width * 0.62)));
  const height = useChartHeight(asked);
  const margin = { left: width < 300 ? 38 : 46, right: 12, top: 10, bottom: 22 };
  const plotWidth = Math.max(10, width - margin.left - margin.right);
  const plotHeight = Math.max(10, height - margin.top - margin.bottom);

  const scale = useMemo(() => {
    let lowX = Number.POSITIVE_INFINITY;
    let highX = Number.NEGATIVE_INFINITY;
    let lowY = Number.POSITIVE_INFINITY;
    let highY = Number.NEGATIVE_INFINITY;
    for (const pair of pairs) {
      lowX = Math.min(lowX, pair.x);
      highX = Math.max(highX, pair.x);
      lowY = Math.min(lowY, pair.y);
      highY = Math.max(highY, pair.y);
    }
    const ticksX = niceTicks(lowX, highX, width < 360 ? 3 : 5);
    const ticksY = niceTicks(lowY, highY, height > 400 ? 6 : 4);
    return { ticksX, ticksY, lowX: ticksX[0] ?? 0, highX: ticksX[ticksX.length - 1] ?? 1, lowY: ticksY[0] ?? 0, highY: ticksY[ticksY.length - 1] ?? 1 };
  }, [pairs, width, height]);

  const x = (value: number) => margin.left + ((value - scale.lowX) / (scale.highX - scale.lowX || 1)) * plotWidth;
  const y = (value: number) => margin.top + (1 - (value - scale.lowY) / (scale.highY - scale.lowY || 1)) * plotHeight;
  const last = pairs[pairs.length - 1];
  const read = hover != null ? pairs[hover] : undefined;

  const spot = (pair: Pair) => ({ x: x(pair.x), y: y(pair.y) });
  const onMove = (event: React.PointerEvent<SVGRectElement>) => marks.point(nearestMark(event, margin.left, margin.top, pairs.length, (index) => spot(pairs[index] as Pair)));
  const reading: MarkReading | null =
    read && width > 0
      ? {
          ...spot(read),
          title: formatDay(read.day, locale, frequency),
          rows: [
            { key: "x", label: `→ ${first.label}`, value: `${formatNumber(read.x, locale)}${xSuffix}` },
            { key: "y", label: `↑ ${second.label}`, value: `${formatNumber(read.y, locale)}${ySuffix}` },
          ],
        }
      : null;

  return (
    <MarkFrame ref={ref} marks={marks} reading={reading} label={label} hint={hint} width={width} height={height} asked={asked}>
      {width > 0 ? (
        <svg width={width} height={height} aria-hidden="true" className="block select-none">
          {scale.ticksY.map((tick) => (
            <g key={`y${tick}`}>
              <line x1={margin.left} x2={margin.left + plotWidth} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "var(--border-strong)" : "var(--border)"} />
              <text x={margin.left - 6} y={y(tick) + 3} textAnchor="end" fontSize={10} fill="var(--muted)" className="tabular-nums">
                {formatCompact(tick, locale)}
                {ySuffix}
              </text>
            </g>
          ))}
          {scale.ticksX.map((tick) => (
            <g key={`x${tick}`}>
              {tick === 0 ? <line x1={x(tick)} x2={x(tick)} y1={margin.top} y2={margin.top + plotHeight} stroke="var(--border-strong)" /> : null}
              <text x={x(tick)} y={height - 6} textAnchor="middle" fontSize={10} fill="var(--muted)" className="tabular-nums">
                {formatCompact(tick, locale)}
                {xSuffix}
              </text>
            </g>
          ))}
          <defs>
            <clipPath id={clip}>
              <rect x={margin.left} y={margin.top} width={plotWidth} height={plotHeight} />
            </clipPath>
          </defs>
          {fit ? (
            <line
              x1={x(scale.lowX)}
              x2={x(scale.highX)}
              y1={y(fit.intercept + fit.slope * scale.lowX)}
              y2={y(fit.intercept + fit.slope * scale.highX)}
              stroke="var(--muted-strong)"
              strokeWidth={1.5}
              strokeDasharray="5 4"
              clipPath={`url(#${clip})`}
            />
          ) : null}
          {pairs.map((pair) => (
            <circle
              key={pair.day}
              cx={x(pair.x)}
              cy={y(pair.y)}
              r={4}
              fill={PALETTE[0]}
              fillOpacity={0.55}
              stroke="var(--panel)"
              strokeWidth={1}
            />
          ))}
          {last ? <circle cx={x(last.x)} cy={y(last.y)} r={6.5} fill="none" stroke="var(--ink)" strokeWidth={1.5} /> : null}
          {/* The point being read goes over its neighbours, with a line to each axis. */}
          {read ? (
            <g pointerEvents="none">
              <path d={`M${margin.left},${y(read.y)}H${x(read.x)}V${margin.top + plotHeight}`} fill="none" stroke="var(--muted)" strokeWidth={1} strokeDasharray="2 3" />
              <circle cx={x(read.x)} cy={y(read.y)} r={5.5} fill={PALETTE[0]} stroke="var(--panel)" strokeWidth={2} />
            </g>
          ) : null}
          <rect
            x={margin.left}
            y={margin.top}
            width={plotWidth}
            height={plotHeight}
            fill="transparent"
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={marks.leave}
          />
        </svg>
      ) : null}
    </MarkFrame>
  );
}

function PairReadout({
  fit,
  lag,
  frequency,
  first,
  second,
  context,
}: {
  fit: { r: number; r2: number; n: number; slope: number } | null;
  lag: number;
  frequency: Frequency;
  first: string;
  second: string;
  context: PanelContext;
}) {
  const { t, locale } = context;
  const a = t.analysis;
  return (
    <>
      <dl className="mt-2 flex flex-wrap gap-1.5">
        <Stat label={a.r} value={fit ? signed(fit.r, locale) : "—"} hint={fit ? a.strength(fit.r) : undefined} />
        <Stat label={a.r2} value={fit ? formatNumber(fit.r2, locale) : "—"} />
        <Stat label={a.n} value={fit ? `${fit.n} ${t.periods[frequency]}` : "—"} />
        <Stat label={a.lag} value={lag === 0 ? a.lagNone : `${lag > 0 ? "+" : "−"}${Math.abs(lag)} ${t.periods[frequency]}`} />
      </dl>
      <div className="mt-2 space-y-0.5 text-[11px] leading-snug text-[var(--muted)]">
        {lag !== 0 ? <p>{a.lagRead(lag, t.periods[frequency], first, second)}.</p> : null}
        <p>{a.readAs(t.frequencies[frequency])}</p>
        <p>{a.caveat}</p>
      </div>
    </>
  );
}

function PairsTable({ pairs, frequency, first, second, context }: { pairs: Pair[]; frequency: Frequency; first: AlignedSeries; second: AlignedSeries; context: PanelContext }) {
  const { t, locale } = context;
  const rows = [...pairs].reverse().slice(0, 60);
  return (
    <div>
      <div className="max-h-72 overflow-auto rounded border border-[var(--border)]">
        <table className="w-full min-w-[16rem] text-left text-[11px]">
          <thead className="sticky top-0 bg-[var(--panel-strong)] text-[var(--muted-strong)]">
            <tr>
              <th className="px-2 py-1 font-medium">{t.date}</th>
              <th className="px-2 py-1 text-right font-medium">{first.label}</th>
              <th className="px-2 py-1 text-right font-medium">{second.label}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((pair) => (
              <tr key={pair.day} className="border-t border-[var(--border)]">
                <td className="px-2 py-1 text-[var(--muted-strong)]">{formatDay(pair.day, locale, frequency)}</td>
                <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">
                  {formatNumber(pair.x, locale)}
                  {first.unit.suffix}
                </td>
                <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">
                  {formatNumber(pair.y, locale)}
                  {second.unit.suffix}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pairs.length > rows.length ? <p className="mt-1 text-[11px] text-[var(--muted)]">{t.rowsShown(rows.length, pairs.length)}</p> : null}
    </div>
  );
}

export function ScatterBody({ widget, context, table = false }: { widget: WidgetSpec; context: PanelContext; table?: boolean }) {
  const { t, locale } = context;
  const { frequency, series } = useAligned(widget, context);
  const lag = widget.lag ?? 0;
  const [first, second] = series;
  const pairs = useMemo(() => (first && second ? pairUp(first.data, second.data, lag) : []), [first, second, lag]);
  const fit = useMemo(() => linearFit(pairs), [pairs]);
  if (!first || !second) return <Note>{t.noneSelected}</Note>;
  if (pairs.length < MIN_PAIRS) return <Note>{t.analysis.noPairs}</Note>;
  if (table) return <PairsTable pairs={pairs} frequency={frequency} first={first} second={second} context={context} />;
  return (
    <div>
      <p className="truncate text-[11px] text-[var(--muted)]" title={`${second.label} (${second.unit.label})`}>
        ↑ {second.label} · {second.unit.label}
      </p>
      <ScatterPlot
        pairs={pairs}
        fit={fit}
        frequency={frequency}
        locale={locale}
        first={first}
        second={second}
        label={`${first.label} / ${second.label}. ${pairs.length} ${t.periods[frequency]}.`}
        hint={t.chart.keys}
      />
      <p className="truncate text-right text-[11px] text-[var(--muted)]" title={`${first.label} (${first.unit.label})`}>
        {first.label} · {first.unit.label} →
      </p>
      <p className="mt-1 text-[11px] text-[var(--muted)]">
        <span className="mr-1 inline-block h-2.5 w-2.5 translate-y-[1px] rounded-full border-[1.5px] border-[var(--ink)]" />
        {t.analysis.latest}
        <span className="mx-2 inline-block w-4 translate-y-[-3px] border-t-[1.5px] border-dashed border-[var(--muted-strong)]" />
        {t.analysis.fit}
      </p>
      <PairReadout fit={fit} lag={lag} frequency={frequency} first={first.label} second={second.label} context={context} />
      <Sources ids={[...first.ids, ...second.ids]} context={context} />
    </div>
  );
}

// ── Correlation ────────────────────────────────────────────────────────────

const MAX_PROFILE: Record<Frequency, number> = { D: 20, M: 12, Q: 8, S: 4, A: 3 };
const ROLLING: Record<Frequency, number> = { D: 60, M: 24, Q: 12, S: 8, A: 6 };

function LagBars({ profile, chosen, frequency, context }: { profile: LagPoint[]; chosen: number; frequency: Frequency; context: PanelContext }) {
  const { t, locale } = context;
  const [ref, width] = useWidth<HTMLDivElement>();
  const marks = useMarks(profile.length);
  const hover = marks.index;
  const asked = 120;
  const height = useChartHeight(asked);
  const margin = { left: 30, right: 6, top: 6, bottom: 18 };
  const plotWidth = Math.max(10, width - margin.left - margin.right);
  const plotHeight = height - margin.top - margin.bottom;
  const slot = plotWidth / Math.max(1, profile.length);
  const y = (value: number) => margin.top + ((1 - value) / 2) * plotHeight;
  const read = profile.find((point) => point.lag === chosen);
  const pointed = hover != null ? profile[hover] : undefined;
  const lagName = (lag: number) => (lag === 0 ? t.analysis.lagNone : `${t.analysis.lag} ${lag > 0 ? "+" : "−"}${Math.abs(lag)}`);
  const reading: MarkReading | null =
    pointed && hover != null && width > 0
      ? {
          x: margin.left + slot * (hover + 0.5),
          y: y(pointed.r ?? 0),
          title: lagName(pointed.lag).replace(/^./, (letter) => letter.toUpperCase()),
          rows: [
            { key: "r", label: t.analysis.r, value: pointed.r == null ? "—" : signed(pointed.r, locale) },
            { key: "n", label: t.analysis.n, value: `${pointed.n} ${t.periods[frequency]}` },
          ],
          note: pointed.r == null ? undefined : t.analysis.strength(pointed.r),
        }
      : null;
  return (
    <div>
      <MarkFrame ref={ref} marks={marks} reading={reading} label={t.analysis.lagProfile} hint={t.chart.keys} width={width} height={height} asked={asked}>
        {width > 0 ? (
          <svg width={width} height={height} aria-hidden="true" className="block select-none">
            {[-1, 0, 1].map((tick) => (
              <g key={tick}>
                <line x1={margin.left} x2={margin.left + plotWidth} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "var(--border-strong)" : "var(--border)"} />
                <text x={margin.left - 5} y={y(tick) + 3} textAnchor="end" fontSize={10} fill="var(--muted)">
                  {tick}
                </text>
              </g>
            ))}
            {profile.map((point, position) => {
              const cx = margin.left + slot * (position + 0.5);
              const wide = Math.max(2, Math.min(18, slot - 2));
              const labelled = point.lag === 0 || point.lag === profile[0]?.lag || point.lag === profile[profile.length - 1]?.lag || point.lag === chosen;
              return (
                <g key={point.lag}>
                  {point.r != null ? (
                    <rect
                      x={cx - wide / 2}
                      y={Math.min(y(point.r), y(0))}
                      width={wide}
                      height={Math.max(1, Math.abs(y(point.r) - y(0)))}
                      rx={wide > 6 ? 2 : 0}
                      fill={point.lag === chosen ? "var(--ink)" : PALETTE[0]}
                      fillOpacity={hover == null || hover === position ? 1 : 0.5}
                    />
                  ) : null}
                  {labelled ? (
                    <text x={cx} y={height - 5} textAnchor="middle" fontSize={10} fill="var(--muted)">
                      {point.lag > 0 ? `+${point.lag}` : point.lag}
                    </text>
                  ) : null}
                  <rect
                    x={cx - slot / 2}
                    y={margin.top}
                    width={slot}
                    height={plotHeight}
                    fill="transparent"
                    onPointerEnter={() => marks.point(position)}
                    onPointerDown={() => marks.point(position)}
                    onPointerLeave={marks.leave}
                  />
                </g>
              );
            })}
          </svg>
        ) : null}
      </MarkFrame>
      <p className="text-[11px] tabular-nums text-[var(--muted-strong)]">
        {read
          ? `${t.analysis.lag} ${read.lag > 0 ? "+" : ""}${read.lag}: r = ${read.r == null ? "—" : signed(read.r, locale)} · ${read.n} ${t.periods[frequency]}`
          : ""}
      </p>
      <p className="text-[11px] text-[var(--muted)]">{t.analysis.lagAxis(t.periods[frequency])}</p>
    </div>
  );
}

/** The cell being read, in a table of coloured cells. */
const CELL_READ = "outline outline-2 -outline-offset-1 outline-[var(--ink)]";

/** Where an arrow goes from one cell of a grid that has holes: the next one with a value that way, or the same cell. `cells` are in reading order. */
function stepInGrid(cells: Array<{ row: number; column: number }>, index: number, key: string): number {
  const from = cells[index];
  if (!from) return index;
  const ahead = (cell: { row: number; column: number }) => {
    if (key === "ArrowRight") return cell.row === from.row ? cell.column - from.column : 0;
    if (key === "ArrowLeft") return cell.row === from.row ? from.column - cell.column : 0;
    if (key === "ArrowDown") return cell.column === from.column ? cell.row - from.row : 0;
    return cell.column === from.column ? from.row - cell.row : 0;
  };
  let best = index;
  let distance = Number.POSITIVE_INFINITY;
  cells.forEach((cell, position) => {
    const steps = ahead(cell);
    if (steps <= 0 || steps >= distance) return;
    distance = steps;
    best = position;
  });
  return best;
}

/** Blue for series that move together, orange for series that move apart, a neutral grey where they do neither. */
function divergingColor(value: number, limit: number): { background: string; strong: boolean } {
  const share = Math.min(1, Math.abs(value) / (limit || 1));
  const pole = value >= 0 ? PALETTE[0] : PALETTE[1];
  return { background: `color-mix(in srgb, ${pole} ${Math.round(share * 78)}%, #ebe9e6)`, strong: share > 0.72 };
}

function MatrixTable({ series, frequency, context }: { series: AlignedSeries[]; frequency: Frequency; context: PanelContext }) {
  const { t, locale } = context;
  const matrix = useMemo(() => correlationMatrix(series.map((item) => item.data)), [series]);
  const [ref, width] = useWidth<HTMLDivElement>();
  const cells = useMemo(() => matrix.flatMap((row, i) => row.flatMap((cell, j) => (cell && i !== j ? [{ i, j, r: cell.r, n: cell.n }] : []))), [matrix]);
  const marks = useMarks(cells.length, { move: (index, key) => stepInGrid(cells.map((cell) => ({ row: cell.i, column: cell.j })), index, key) });
  const pointed = marks.index != null ? cells[marks.index] : undefined;
  // The browser lays the table out, so where a cell is has to be asked.
  const [spot, setSpot] = useState<{ x: number; y: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const frame = ref.current;
    const cell = marks.index == null ? null : frame?.querySelector(`[data-mark="${marks.index}"]`);
    if (!frame || !cell) {
      setSpot(null);
      return;
    }
    // On a phone the table is wider than its box, and an arrow can reach a cell that is out of sight.
    if (marks.keyed) cell.scrollIntoView({ block: "nearest", inline: "nearest" });
    const box = frame.getBoundingClientRect();
    const own = cell.getBoundingClientRect();
    setSpot({ x: own.left - box.left + own.width / 2, y: own.top - box.top + own.height / 2, height: box.height });
  }, [ref, marks.index, marks.keyed, width]);
  const reading: MarkReading | null =
    pointed && spot
      ? {
          x: spot.x,
          y: spot.y,
          title: `${series[pointed.i]?.label ?? ""} × ${series[pointed.j]?.label ?? ""}`,
          rows: [
            { key: "r", label: t.analysis.r, value: signed(pointed.r, locale) },
            { key: "n", label: t.analysis.n, value: `${pointed.n} ${t.periods[frequency]}` },
          ],
          note: t.analysis.strength(pointed.r),
        }
      : null;
  const grid = (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-0.5 text-[11px]">
        <thead>
          <tr>
            <th />
            {series.map((item, position) => (
              <th key={item.key} className="px-1 py-1 text-center font-medium text-[var(--muted-strong)]" title={item.label}>
                {position + 1}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {series.map((row, i) => (
            <tr key={row.key}>
              {/* On a phone the names give way so five columns fit; the full name is in the title and the table scrolls past that. */}
              <th scope="row" className="max-w-[5.5rem] py-1 pr-1 text-left font-normal text-[var(--muted-strong)] @md:max-w-[11rem] @md:pr-2">
                <span className="flex items-baseline gap-1">
                  <span className="shrink-0 tabular-nums text-[var(--muted)]">{i + 1}</span>
                  <span className="truncate" title={row.label}>
                    {row.label}
                  </span>
                </span>
              </th>
              {series.map((column, j) => {
                const cell = matrix[i]?.[j];
                if (i === j) return <td key={column.key} className="rounded-sm bg-[var(--panel-strong)]" />;
                if (!cell) {
                  return (
                    <td key={column.key} className="rounded-sm bg-[var(--panel-strong)] px-1 py-1.5 text-center text-[var(--muted)]">
                      —
                    </td>
                  );
                }
                const tint = divergingColor(cell.r, 1);
                const mark = cells.findIndex((item) => item.i === i && item.j === j);
                return (
                  <td
                    key={column.key}
                    data-mark={mark}
                    className={`min-w-[2.4rem] rounded-sm px-0.5 py-1.5 @md:min-w-[2.6rem] @md:px-1 text-center font-semibold tabular-nums ${tint.strong ? "text-white" : "text-[var(--ink)]"} ${
                      mark === marks.index ? CELL_READ : ""
                    }`}
                    style={{ background: tint.background }}
                    onPointerEnter={() => marks.point(mark)}
                    onPointerDown={() => marks.point(mark)}
                    onPointerLeave={marks.leave}
                  >
                    {signed(cell.r, locale)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <MarkFrame ref={ref} marks={marks} reading={reading} label={t.analysis.matrix} hint={t.chart.keys} width={width} height={spot?.height ?? 0} role="group">
      {grid}
    </MarkFrame>
  );
}

export function CorrelationBody({ widget, context }: { widget: WidgetSpec; context: PanelContext }) {
  const { t, locale, range } = context;
  const { frequency, series } = useAligned(widget, context);
  const lag = series.length === 2 ? (widget.lag ?? 0) : 0;
  const [first, second] = series;
  const pair = useMemo(() => {
    if (!first || !second || series.length !== 2) return null;
    const pairs = pairUp(first.data, second.data, lag);
    const profile = lagProfile(first.data, second.data, MAX_PROFILE[frequency]);
    return { pairs, fit: linearFit(pairs), profile, strongest: strongestLag(profile), rolling: rollingCorrelation(pairs, ROLLING[frequency]) };
  }, [first, second, series.length, lag, frequency]);

  if (!first || !second) return <Note>{t.noneSelected}</Note>;
  const ids = series.flatMap((item) => item.ids);
  if (!pair) {
    return (
      <div>
        <p className="mb-1 text-[11px] text-[var(--muted)]">
          {t.analysis.matrix} · {first.unit.label || t.transforms[widget.transform]}
        </p>
        <MatrixTable series={series} frequency={frequency} context={context} />
        <div className="mt-2 space-y-0.5 text-[11px] leading-snug text-[var(--muted)]">
          <p>{t.analysis.readAs(t.frequencies[frequency])}</p>
          <p>{t.analysis.caveat}</p>
        </div>
        <Sources ids={ids} context={context} />
      </div>
    );
  }
  if (pair.pairs.length < MIN_PAIRS) return <Note>{t.analysis.noPairs}</Note>;
  return (
    <div>
      <Swatches items={series} />
      <p className="text-[11px] text-[var(--muted)]">
        {first.unit.label === second.unit.label ? first.unit.label : `${first.unit.label} / ${second.unit.label}`}
      </p>
      <dl className="flex flex-wrap gap-1.5">
        <Stat label={t.analysis.r} value={pair.fit ? signed(pair.fit.r, locale) : "—"} hint={pair.fit ? t.analysis.strength(pair.fit.r) : undefined} />
        <Stat label={t.analysis.n} value={`${pair.pairs.length} ${t.periods[frequency]}`} />
        <Stat label={t.analysis.lag} value={lag === 0 ? t.analysis.lagNone : `${lag > 0 ? "+" : "−"}${Math.abs(lag)} ${t.periods[frequency]}`} />
      </dl>
      <p className="mt-3 text-[11px] font-medium text-[var(--muted-strong)]">{t.analysis.lagProfile}</p>
      <LagBars profile={pair.profile} chosen={lag} frequency={frequency} context={context} />
      {pair.strongest && pair.strongest.r != null && pair.strongest.lag !== lag ? (
        <p className="text-[11px] text-[var(--muted-strong)]">{t.analysis.strongest(pair.strongest.lag, signed(pair.strongest.r, locale))}</p>
      ) : null}
      {pair.rolling.days.length > 1 ? (
        <>
          <p className="mt-3 text-[11px] font-medium text-[var(--muted-strong)]">{t.analysis.rolling(ROLLING[frequency], t.periods[frequency])}</p>
          <TimeChart
            series={[{ key: "rolling", label: t.analysis.r, color: PALETTE[0], days: pair.rolling.days, values: pair.rolling.values, gap: 4000, frequency }]}
            fromDay={dayNumber(range.from)}
            toDay={dayNumber(range.to)}
            mark="line"
            height={130}
            locale={locale}
            label={t.analysis.rolling(ROLLING[frequency], t.periods[frequency])}
          />
        </>
      ) : null}
      <div className="mt-2 space-y-0.5 text-[11px] leading-snug text-[var(--muted)]">
        {lag !== 0 ? <p>{t.analysis.lagRead(lag, t.periods[frequency], first.label, second.label)}.</p> : null}
        <p>{t.analysis.readAs(t.frequencies[frequency])}</p>
        <p>{t.analysis.caveat}</p>
      </div>
      <Sources ids={ids} context={context} />
    </div>
  );
}

// ── Regression ─────────────────────────────────────────────────────────────

/** Largest step, in days, still drawn as one line between two periods of a fit. A period the fit lacks stays a hole. */
const FIT_GAP: Record<Frequency, number> = { D: 10, M: 45, Q: 110, S: 200, A: 400 };

export function RegressionBody({ widget, context, table = false }: { widget: WidgetSpec; context: PanelContext; table?: boolean }) {
  const { t, locale, range } = context;
  const a = t.analysis.regression;
  const { frequency, series } = useAligned(widget, context);
  const explained = series[0];
  const explaining = series.slice(1);
  const fit = useMemo(
    () => (explained && explaining.length > 0 ? regressSeries(explained.data, explaining.map((item) => item.data)) : null),
    // `explaining` is a slice of `series` made on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [series],
  );
  const ids = series.flatMap((item) => item.ids);
  if (!explained || explaining.length === 0) return <Note>{t.noneSelected}</Note>;
  if (!fit) {
    return (
      <div>
        <Note>{a.none}</Note>
        <Sources ids={ids} context={context} />
      </div>
    );
  }
  const suffix = explained.unit.suffix;
  const names = explaining.map((item) => item.label).join(", ");
  const rows = fit.days.map((day, position) => ({ day, actual: fit.actual[position] ?? Number.NaN, fitted: fit.fitted[position] ?? Number.NaN, residual: fit.residuals[position] ?? Number.NaN }));

  if (table) {
    const shown = [...rows].reverse().slice(0, 60);
    return (
      <div>
        <div className="max-h-72 overflow-auto rounded border border-[var(--border)]">
          <table className="w-full min-w-[18rem] text-left text-[11px]">
            <thead className="sticky top-0 bg-[var(--panel-strong)] text-[var(--muted-strong)]">
              <tr>
                <th className="px-2 py-1 font-medium">{t.date}</th>
                <th className="px-2 py-1 text-right font-medium">{a.actual}</th>
                <th className="px-2 py-1 text-right font-medium">{a.fitted}</th>
                <th className="px-2 py-1 text-right font-medium">{a.residual}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr key={row.day} className="border-t border-[var(--border)]">
                  <td className="whitespace-nowrap px-2 py-1 text-[var(--muted-strong)]">{formatDay(row.day, locale, frequency)}</td>
                  <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">
                    {formatNumber(row.actual, locale)}
                    {suffix}
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">
                    {formatNumber(row.fitted, locale)}
                    {suffix}
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">
                    {signed(row.residual, locale)}
                    {suffix}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > shown.length ? <p className="mt-1 text-[11px] text-[var(--muted)]">{t.rowsShown(shown.length, rows.length)}</p> : null}
      </div>
    );
  }

  const fromDay = dayNumber(range.from);
  const toDay = dayNumber(range.to);
  const gap = FIT_GAP[frequency];
  const label = `${explained.label} ~ ${names}. ${range.from} – ${range.to}.`;
  return (
    <div>
      <p className="text-xs leading-snug text-[var(--muted-strong)]">
        {a.header(
          explained.label,
          names,
          t.frequencies[frequency],
          t.transforms[widget.transform],
          fit.n,
          t.periods[frequency],
          formatNumber(fit.r2, locale),
          formatNumber(fit.adjustedR2, locale),
        )}
      </p>
      <p className="mt-0.5 text-[11px] text-[var(--muted)]">{a.firstHint}</p>

      <div className="mt-2 overflow-x-auto rounded border border-[var(--border)]">
        <table className="w-full min-w-[17rem] text-left text-[11px]">
          <thead className="bg-[var(--panel-strong)] text-[var(--muted-strong)]">
            <tr>
              <th className="px-2 py-1 font-medium">{a.series}</th>
              <th className="px-2 py-1 text-right font-medium">{a.coefficient}</th>
              <th className="px-2 py-1 text-right font-medium">{a.error}</th>
              <th className="px-2 py-1 text-right font-medium">{a.t}</th>
            </tr>
          </thead>
          <tbody>
            {[{ key: "constant", label: a.constant, color: null as string | null }, ...explaining].map((item, position) => (
              <tr key={item.key} className="border-t border-[var(--border)]">
                <th scope="row" className="max-w-[9rem] px-2 py-1 text-left font-normal text-[var(--muted-strong)] @md:max-w-[16rem]">
                  <span className="flex items-center gap-1.5">
                    {item.color ? <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: item.color }} /> : null}
                    <span className="truncate" title={item.label}>
                      {item.label}
                    </span>
                  </span>
                </th>
                <td className="px-2 py-1 text-right font-semibold tabular-nums text-[var(--ink)]">{signed(fit.coefficients[position] ?? Number.NaN, locale)}</td>
                <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">{formatNumber(fit.errors[position] ?? Number.NaN, locale)}</td>
                <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">{signed(fit.t[position] ?? Number.NaN, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-[11px] font-medium text-[var(--muted-strong)]">{a.actualFitted}</p>
      <p className="text-[11px] text-[var(--muted)]">{explained.unit.label}</p>
      <Swatches
        items={[
          { key: "actual", label: a.actual, color: PALETTE[0] },
          { key: "fitted", label: a.fitted, color: PALETTE[1] },
        ]}
      />
      <TimeChart
        series={[
          { key: "actual", label: a.actual, color: PALETTE[0], days: fit.days, values: fit.actual, gap, frequency },
          { key: "fitted", label: a.fitted, color: PALETTE[1], days: fit.days, values: fit.fitted, gap, frequency },
        ]}
        fromDay={fromDay}
        toDay={toDay}
        mark="line"
        height={180}
        locale={locale}
        suffix={suffix}
        label={`${a.actualFitted}. ${label}`}
      />
      <p className="mt-2 text-[11px] font-medium text-[var(--muted-strong)]">{a.residuals}</p>
      <TimeChart
        series={[{ key: "residual", label: a.residual, color: "var(--muted-strong)", days: rows.map((row) => row.day), values: rows.map((row) => row.residual), gap, frequency }]}
        fromDay={fromDay}
        toDay={toDay}
        mark="bars"
        height={110}
        locale={locale}
        suffix={suffix}
        label={`${a.residuals}. ${label}`}
      />
      <div className="mt-2 space-y-0.5 text-[11px] leading-snug text-[var(--muted)]">
        <p>{t.analysis.readAs(t.frequencies[frequency])}</p>
        <p>{a.caveat}</p>
      </div>
      <Sources ids={ids} context={context} />
    </div>
  );
}

// ── Before and after an event ──────────────────────────────────────────────

interface Anchor {
  key: string;
  day: number;
  label: string;
  sourceUrl?: string;
  medium: boolean;
}

function resolveAnchors(anchors: string[], locale: Locale): Anchor[] {
  return anchors.flatMap((anchor): Anchor[] => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(anchor)) return [{ key: anchor, day: dayNumber(anchor), label: formatDay(dayNumber(anchor), locale), medium: false }];
    const event = eventById(anchor);
    if (!event) return [];
    return [{ key: anchor, day: dayNumber(event.date), label: `${event[locale]} (${event.date.slice(0, 7)})`, sourceUrl: event.sourceUrl, medium: event.confidence === "medium" }];
  });
}

interface PathLine {
  key: string;
  label: string;
  color: string;
  path: EventPath;
}

function OffsetChart({ lines, suffix, locale, label, hint, unit, asked }: { lines: PathLine[]; suffix: string; locale: Locale; label: string; hint: string; unit: string; asked: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const height = useChartHeight(asked);
  const offsets = lines[0]?.path.offsets ?? [];
  const marks = useMarks(offsets.length);
  const at = marks.index ?? -1;
  const hover = marks.index != null ? (offsets[marks.index] ?? null) : null;
  const margin = { left: width < 300 ? 38 : 46, right: 12, top: 12, bottom: 22 };
  const plotWidth = Math.max(10, width - margin.left - margin.right);
  const plotHeight = Math.max(10, height - margin.top - margin.bottom);
  const first = offsets[0] ?? 0;
  const last = offsets[offsets.length - 1] ?? 1;
  const scale = useMemo(() => {
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (const line of lines) {
      for (const value of line.path.values) {
        if (value == null) continue;
        low = Math.min(low, value);
        high = Math.max(high, value);
      }
    }
    if (!Number.isFinite(low)) return null;
    const ticks = niceTicks(low, high, height > 400 ? 6 : 4);
    return { ticks, low: ticks[0] ?? low, high: ticks[ticks.length - 1] ?? high };
  }, [lines, height]);
  const x = (offset: number) => margin.left + ((offset - first) / (last - first || 1)) * plotWidth;
  const y = (value: number) => (scale ? margin.top + (1 - (value - scale.low) / (scale.high - scale.low || 1)) * plotHeight : 0);
  const step = Math.max(1, Math.ceil(offsets.length / Math.max(2, Math.floor(plotWidth / 44))));

  function onMove(event: React.PointerEvent<SVGRectElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - box.left) / Math.max(1, box.width)));
    const found = offsets.indexOf(Math.round(first + ratio * (last - first)));
    marks.point(found < 0 ? null : found);
  }
  const reading: MarkReading | null =
    hover != null && scale && width > 0
      ? {
          x: x(hover),
          y: margin.top,
          title: `${hover > 0 ? "+" : hover < 0 ? "−" : ""}${Math.abs(hover)} ${unit}`,
          rows: lines.map((line) => {
            const value = line.path.values[at];
            return { key: line.key, label: lines.length > 1 ? line.label : undefined, value: value == null ? "—" : `${formatNumber(value, locale)}${suffix}`, color: line.color };
          }),
        }
      : null;

  return (
    <MarkFrame ref={ref} marks={marks} reading={reading} label={label} hint={hint} width={width} height={height} asked={asked}>
      {width > 0 && scale ? (
        <svg width={width} height={height} aria-hidden="true" className="block select-none">
          {scale.ticks.map((tick) => (
            <g key={tick}>
              <line x1={margin.left} x2={margin.left + plotWidth} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "var(--border-strong)" : "var(--border)"} />
              <text x={margin.left - 6} y={y(tick) + 3} textAnchor="end" fontSize={10} fill="var(--muted)" className="tabular-nums">
                {formatCompact(tick, locale)}
                {suffix}
              </text>
            </g>
          ))}
          {offsets.map((offset) =>
            offset % step === 0 ? (
              <text key={offset} x={x(offset)} y={height - 6} textAnchor="middle" fontSize={10} fill="var(--muted)" className="tabular-nums">
                {offset > 0 ? `+${offset}` : offset}
              </text>
            ) : null,
          )}
          <rect x={margin.left} y={margin.top} width={Math.max(0, x(0) - margin.left)} height={plotHeight} fill="var(--panel-strong)" opacity={0.7} />
          <line x1={x(0)} x2={x(0)} y1={margin.top - 4} y2={margin.top + plotHeight} stroke="var(--ink)" strokeWidth={1} strokeDasharray="3 3" />
          {lines.map((line) => {
            let d = "";
            let pen = false;
            line.path.values.forEach((value, position) => {
              if (value == null) {
                pen = false;
                return;
              }
              d += `${pen ? "L" : "M"}${x(offsets[position] ?? 0).toFixed(1)},${y(value).toFixed(1)}`;
              pen = true;
            });
            return <path key={line.key} d={d} fill="none" stroke={line.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />;
          })}
          {at >= 0 ? (
            <g pointerEvents="none">
              <line x1={x(hover ?? 0)} x2={x(hover ?? 0)} y1={margin.top} y2={margin.top + plotHeight} stroke="var(--muted)" />
              {lines.map((line) => {
                const value = line.path.values[at];
                return value != null ? <circle key={line.key} cx={x(hover ?? 0)} cy={y(value)} r={4} fill={line.color} stroke="var(--panel)" strokeWidth={2} /> : null;
              })}
            </g>
          ) : null}
          <rect
            x={margin.left}
            y={margin.top}
            width={plotWidth}
            height={plotHeight}
            fill="transparent"
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={marks.leave}
          />
        </svg>
      ) : null}
    </MarkFrame>
  );
}

export function EventBody({ widget, context, table = false }: { widget: WidgetSpec; context: PanelContext; table?: boolean }) {
  const { index, t, locale, today } = context;
  const before = widget.window?.before ?? 12;
  const after = widget.window?.after ?? 12;
  const anchors = useMemo(() => resolveAnchors(widget.anchors ?? [], locale), [widget.anchors, locale]);
  const indexed = widget.transform === "index";

  const data = useMemo(() => {
    const columns = columnsOf(widget, { index, t, today });
    const finest = coarsest(columns.map((item) => item.frequency));
    // A window of twelve days says little, so daily series are read by month.
    const frequency: Frequency = finest === "D" ? "M" : finest;
    const todayDay = dayNumber(today);
    const series = columns.map((item) => ({
      key: seriesRefKey(item.ref),
      label: refTitle(index, item.ref),
      unit: item.unit,
      position: item.position,
      ids: seriesRefIds(item.ref),
      data:
        widget.transform === "index" || widget.transform === "level"
          ? resample(item.column, frequency)
          : alignedSeries(item.column, frequency, widget.transform, item.column.days[0] ?? 0, todayDay),
    }));
    return { frequency, series, daily: finest === "D" };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, t, today, widget.series, widget.transform]);

  const panels = useMemo(() => {
    const single = anchors.length === 1;
    const make = (series: (typeof data.series)[number], anchor: Anchor, color: string, label: string): PathLine => ({
      key: `${series.key}@${anchor.key}`,
      label,
      color,
      path: eventPath(series.data, anchor.day, before, after, indexed),
    });
    const sameUnit = new Set(data.series.map((item) => item.unit.label)).size === 1;
    const first = anchors[0];
    if (single && first && sameUnit) {
      return [{ key: "all", title: "", suffix: data.series[0]?.unit.suffix ?? "", lines: data.series.map((item) => make(item, first, seriesColor(item.position), item.label)) }];
    }
    return data.series.map((item) => ({
      key: item.key,
      title: data.series.length > 1 ? item.label : "",
      suffix: item.unit.suffix,
      lines: anchors.map((anchor, position) => make(item, anchor, seriesColor(single ? item.position : position), single ? item.label : anchor.label)),
    }));
  }, [data, anchors, before, after, indexed]);

  if (data.series.length === 0) return <Note>{t.noneSelected}</Note>;
  if (anchors.length === 0) return <Note>{t.event.none}</Note>;
  const lines = panels.flatMap((panel) => panel.lines.map((line) => ({ ...line, suffix: panel.suffix, panel: panel.title })));
  if (lines.every((line) => line.path.values.every((value) => value == null))) return <Note>{t.event.noData}</Note>;
  const unit = t.periods[data.frequency];
  const legend = panels[0]?.lines ?? [];

  const summary = (
    <div className="mt-2 overflow-x-auto rounded border border-[var(--border)]">
      <table className="w-full text-left text-[11px]">
        <thead className="bg-[var(--panel-strong)] text-[var(--muted-strong)]">
          <tr>
            <th className="px-2 py-1 font-medium" />
            <th className="px-2 py-1 text-right font-medium" title={t.event.meanBefore(before, unit)}>
              {t.event.before}
            </th>
            <th className="px-2 py-1 text-right font-medium" title={t.event.meanAfter(after, unit)}>
              {t.event.after}
            </th>
            <th className="px-2 py-1 text-right font-medium">{t.event.change}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => {
            const a = line.path.before;
            const b = line.path.after;
            const delta = a && b ? b.mean - a.mean : null;
            const percent = a && b && a.mean !== 0 && line.suffix !== "%" ? (b.mean / a.mean - 1) * 100 : null;
            return (
              <tr key={line.key} className="border-t border-[var(--border)] align-top">
                <th scope="row" className="max-w-[6.5rem] px-2 py-1 font-normal text-[var(--muted-strong)] @md:max-w-[11rem]">
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: line.color }} />
                    <span className="truncate" title={line.panel ? `${line.panel} · ${line.label}` : line.label}>
                      {line.panel && line.panel !== line.label ? `${line.panel} · ${line.label}` : line.label}
                    </span>
                  </span>
                </th>
                <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">{a ? `${formatNumber(a.mean, locale)}${line.suffix}` : "—"}</td>
                <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">{b ? `${formatNumber(b.mean, locale)}${line.suffix}` : "—"}</td>
                <td className="px-2 py-1 text-right tabular-nums">
                  {delta == null ? (
                    <span className="text-[var(--muted)]">—</span>
                  ) : (
                    <>
                      <span className="font-semibold text-[var(--ink)]">
                        {formatSigned(delta, locale)}
                        {line.suffix === "%" ? " p.p." : ""}
                      </span>
                      {percent != null ? <span className="block text-[10px] text-[var(--muted-strong)]">{formatSigned(percent, locale, 1)}%</span> : null}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div>
      {/* With one event the lines are the series, so the event is named here. With several, the legend names them. */}
      {anchors.length === 1 && anchors[0] ? (
        <p className="mb-1 text-[11px] leading-snug text-[var(--muted-strong)]">
          <span className="text-[var(--muted)]">{t.event.at}:</span> {anchors[0].label}
        </p>
      ) : null}
      {table ? null : (
        <>
          <Swatches items={legend} />
          {panels.map((panel) => (
            <div key={panel.key}>
              <p className="truncate text-[11px] text-[var(--muted)]">
                {[panel.title, indexed ? t.transformShort.index : (data.series[0]?.unit.label ?? "")].filter(Boolean).join(" · ")}
              </p>
              <OffsetChart
                lines={panel.lines}
                suffix={panel.suffix}
                locale={locale}
                asked={panels.length > 1 ? 140 : widget.span === 1 ? 150 : 200}
                unit={unit}
                hint={t.chart.keys}
                label={`${panel.lines.map((line) => line.label).join(", ")}. ${t.event.axis(unit)}.`}
              />
            </div>
          ))}
          <p className="text-center text-[10px] text-[var(--muted)]">{t.event.axis(unit)}</p>
        </>
      )}
      {summary}
      <div className="mt-2 space-y-0.5 text-[11px] leading-snug text-[var(--muted)]">
        <p>
          {t.event.meanBefore(before, unit)} / {t.event.meanAfter(after, unit).toLowerCase()}.{indexed ? ` ${t.event.base100}` : ""}
          {data.daily ? ` ${t.event.monthlyRead}` : ""}
        </p>
        <p>{t.event.caveat}</p>
        {anchors
          .filter((anchor) => anchor.sourceUrl)
          .map((anchor) => (
            <p key={anchor.key}>
              {t.event.source}:{" "}
              <a href={anchor.sourceUrl} target="_blank" rel="noreferrer" className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink)]">
                {anchor.label}
              </a>
              {anchor.medium ? ` (${t.event.medium})` : ""}
            </p>
          ))}
      </div>
      <Sources ids={data.series.flatMap((item) => item.ids)} context={context} />
    </div>
  );
}

// ── Heatmap ────────────────────────────────────────────────────────────────

const PERIOD_NAMES: Record<Locale, string[]> = {
  es: ["E", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"],
  en: ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"],
};

function heatColor(value: number, min: number, max: number): { background: string; strong: boolean } {
  if (min < 0 && max > 0) return divergingColor(value, Math.max(-min, max));
  // One hue, light to dark. All-negative data darkens toward the most negative value.
  const share = max <= 0 ? (max - value) / (max - min || 1) : (value - min) / (max - min || 1);
  return { background: `color-mix(in srgb, ${PALETTE[0]} ${Math.round(10 + share * 78)}%, var(--panel))`, strong: share > 0.62 };
}

/** The sizes of the heat map at its usual height, in pixels: the names of the periods, a year and the space between cells. */
const HEAT = { names: 34, header: 16, row: 24, gap: 1 };

export function HeatmapBody({ widget, context }: { widget: WidgetSpec; context: PanelContext }) {
  const { index, t, locale, today, range } = context;
  const [ref, width] = useWidth<HTMLDivElement>();
  const built = useMemo(() => {
    const [item] = columnsOf(widget, { index, t, today });
    if (!item) return null;
    const frequency: Frequency = item.frequency === "D" ? "M" : item.frequency;
    const data = alignedSeries(item.column, frequency, widget.transform, dayNumber(range.from), dayNumber(range.to));
    return { item, frequency, grid: seasonGrid(data), label: refTitle(index, item.ref), ids: seriesRefIds(item.ref) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, t, today, widget.series, widget.transform, range.from, range.to]);
  // The cells with a value, year by year. The arrows go from one to the next.
  const cells = useMemo(
    () => (built?.grid?.cells ?? []).flatMap((values, row) => values.flatMap((value, column) => (value == null ? [] : [{ row, column, value }]))),
    [built],
  );
  const marks = useMarks(cells.length, { move: (position, key) => stepInGrid(cells, position, key) });
  const rows = built?.grid?.years.length ?? 0;
  const asked = HEAT.header + rows * (HEAT.row + HEAT.gap);
  const height = useChartHeight(asked);

  if (!built) return <Note>{t.noneSelected}</Note>;
  const { grid, item, frequency } = built;
  if (!grid) return <Note>{frequency === "A" ? t.heat.needsPeriods : t.noData}</Note>;
  if (grid.columns < 2) return <Note>{t.heat.needsPeriods}</Note>;
  const cell = (width - HEAT.names) / grid.columns;
  const tallRow = (height - HEAT.header) / rows;
  const numbers = cell >= 30;
  const names =
    grid.columns === 12
      ? PERIOD_NAMES[locale]
      : Array.from({ length: grid.columns }, (_, position) => `${grid.columns === 4 ? (locale === "es" ? "T" : "Q") : "S"}${position + 1}`);
  const pointed = marks.index != null ? cells[marks.index] : undefined;
  const reading: MarkReading | null =
    pointed && width > 0
      ? {
          x: HEAT.names + cell * (pointed.column + 0.5),
          y: HEAT.header + tallRow * (pointed.row + 0.5),
          title: formatDay(bucketDay((grid.years[pointed.row] ?? 0) * grid.columns + pointed.column, frequency), locale, frequency),
          rows: [
            { key: "value", label: built.label, value: `${formatNumber(pointed.value, locale)}${item.unit.suffix}`, color: heatColor(pointed.value, grid.min, grid.max).background },
          ],
        }
      : null;
  const low = heatColor(grid.min, grid.min, grid.max);
  const high = heatColor(grid.max, grid.min, grid.max);
  return (
    <div>
      <p className="truncate text-[11px] text-[var(--muted)]">{item.unit.label}</p>
      <MarkFrame ref={ref} marks={marks} reading={reading} label={built.label} hint={t.chart.keys} width={width} height={height} asked={asked} role="group">
        <div
          className={`grid h-full gap-px ${tallRow > 34 && cell > 44 ? "text-xs" : "text-[10px]"}`}
          style={{ gridTemplateColumns: `2rem repeat(${grid.columns}, minmax(0, 1fr))`, gridTemplateRows: `${HEAT.header - HEAT.gap}px repeat(${rows}, minmax(0, 1fr))` }}
          role="table"
          aria-label={built.label}
        >
          <span />
          {names.map((name, position) => (
            <span key={position} className={`text-center text-[10px] leading-none ${pointed?.column === position ? "font-semibold text-[var(--ink)]" : "text-[var(--muted)]"}`}>
              {name}
            </span>
          ))}
          {grid.years.map((year, row) => (
            <div key={year} className="contents" role="row">
              <span className={`self-center pr-1 text-right text-[10px] tabular-nums ${pointed?.row === row ? "font-semibold text-[var(--ink)]" : "text-[var(--muted)]"}`} role="rowheader">
                {year}
              </span>
              {(grid.cells[row] ?? []).map((value, column) => {
                if (value == null) return <span key={column} className="rounded-[2px] bg-[var(--panel-strong)]" role="cell" />;
                const tint = heatColor(value, grid.min, grid.max);
                const point = () => marks.point(cells.findIndex((entry) => entry.row === row && entry.column === column));
                return (
                  <span
                    key={column}
                    role="cell"
                    onPointerEnter={point}
                    onPointerDown={point}
                    onPointerLeave={marks.leave}
                    className={`grid place-items-center overflow-hidden rounded-[2px] leading-none tabular-nums ${tint.strong ? "text-white" : "text-[var(--ink)]"} ${
                      pointed?.row === row && pointed.column === column ? CELL_READ : ""
                    }`}
                    style={{ background: tint.background }}
                  >
                    {numbers ? formatCompact(value, locale) : ""}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </MarkFrame>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--muted-strong)]">
        <span className="flex items-center gap-1.5 tabular-nums">
          {formatNumber(grid.min, locale)}
          {item.unit.suffix}
          <span className="h-2.5 w-16 rounded-sm" style={{ background: `linear-gradient(to right, ${low.background}, ${grid.min < 0 && grid.max > 0 ? "#ebe9e6, " : ""}${high.background})` }} />
          {formatNumber(grid.max, locale)}
          {item.unit.suffix}
        </span>
      </div>
      <Sources ids={built.ids} context={context} notes={item.frequency === "D" ? [t.event.monthlyRead] : []} />
    </div>
  );
}
