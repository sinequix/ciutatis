import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { decimate, indexAtOrBefore, type Frequency, type Mark } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { formatCompact, formatDay, formatNumber, niceTicks, timeTicks } from "./lib";

/** The width of an element, kept current as the layout changes. Zero until it is measured. */
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const update = () => setWidth(Math.round(node.getBoundingClientRect().width));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

export interface PlotSeries {
  key: string;
  label: string;
  color: string;
  days: number[];
  values: number[];
  /** Largest step, in days, still drawn as one line. */
  gap: number;
  frequency: Frequency;
  /** This series' own mark. The chart's mark when absent. A stacked chart ignores it. */
  mark?: Mark;
}

/** A dated event drawn as a vertical rule. */
export interface PlotEvent {
  id: string;
  day: number;
  label: string;
}

/**
 * The straight line fitted to a series over the range and its continuation.
 * It is arithmetic on the past, never data: it has no tooltip and no row.
 */
export interface PlotProjection {
  key: string;
  color: string;
  fitted: { days: number[]; values: number[] };
  ahead: { days: number[]; values: number[] };
}

const STEP_DAYS: Record<Frequency, number> = { D: 1, M: 30.44, Q: 91.3, S: 182.6, A: 365.25 };
const FINEST: Frequency[] = ["D", "M", "Q", "S", "A"];

interface TimeChartProps {
  series: PlotSeries[];
  fromDay: number;
  toDay: number;
  mark: Mark;
  height?: number;
  compare?: { aDay: number; bDay: number } | null;
  events?: PlotEvent[];
  locale: Locale;
  /** Goes after each value: "%" or nothing. */
  suffix?: string;
  label: string;
  /** Names the sum row of a stacked chart in the tooltip. */
  totalLabel?: string;
  /** Dashed trend lines drawn over the range and past its end. The x axis grows to their last date. */
  projections?: PlotProjection[];
  /** Another chart of the same widget reaches this far: the axis is the same on both. */
  extendTo?: number;
}

interface Thin extends PlotSeries {
  segments: Array<{ days: number[]; values: number[] }>;
  drawn: Exclude<Mark, "stack">;
}

export function TimeChart({
  series,
  fromDay,
  toDay,
  mark,
  height = 200,
  compare = null,
  events = [],
  locale,
  suffix = "",
  label,
  totalLabel = "Total",
  projections = [],
  extendTo = 0,
}: TimeChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const clip = useId();
  const [hover, setHover] = useState<number | null>(null);
  const stacked = mark === "stack";

  const margin = { left: width < 300 ? 38 : 46, right: 12, top: 12, bottom: 22 };
  let plotWidth = Math.max(10, width - margin.left - margin.right);
  const plotHeight = Math.max(10, height - margin.top - margin.bottom);
  // The axis ends at the range, or at the last date of a trend line when one goes past it.
  const endDay = useMemo(
    () => projections.reduce((end, item) => Math.max(end, item.ahead.days[item.ahead.days.length - 1] ?? end), Math.max(toDay, extendTo)),
    [projections, toDay, extendTo],
  );
  const span = Math.max(1, endDay - fromDay);

  // Holes are found on the published points, before thinning. Thinning first
  // would space the points out and draw a hole the source does not have.
  const thin = useMemo<Thin[]>(
    () =>
      series.map((item) => {
        const segments: Array<{ days: number[]; values: number[] }> = [];
        let current: { days: number[]; values: number[] } = { days: [], values: [] };
        let previous: number | null = null;
        let total = 0;
        for (let index = 0; index < item.days.length; index += 1) {
          const day = item.days[index] ?? 0;
          const value = item.values[index];
          if (value == null || !Number.isFinite(value)) continue;
          if (previous != null && day - previous > item.gap) {
            segments.push(current);
            current = { days: [], values: [] };
          }
          current.days.push(day);
          current.values.push(value);
          previous = day;
          total += 1;
        }
        if (current.days.length > 0) segments.push(current);
        const budget = Math.max(240, plotWidth * 2);
        // A stack adds series up date by date, so every series keeps every date.
        const kept = stacked
          ? segments
          : segments.map((segment) =>
              total > budget ? decimate(segment, Math.max(8, Math.round((budget * segment.days.length) / total))) : segment,
            );
        const drawn: Thin["drawn"] = stacked ? "bars" : item.mark && item.mark !== "stack" ? item.mark : (mark as Thin["drawn"]);
        return { ...item, segments: kept, drawn, days: kept.flatMap((segment) => segment.days), values: kept.flatMap((segment) => segment.values) };
      }),
    [series, plotWidth, stacked, mark],
  );

  // Where each stacked bar starts: above zero for a positive value, below it for a negative one.
  const bases = useMemo(() => {
    if (!stacked) return null;
    const up = new Map<number, number>();
    const down = new Map<number, number>();
    return thin.map((item) =>
      item.days.map((day, index) => {
        const value = item.values[index] ?? 0;
        const side = value >= 0 ? up : down;
        const base = side.get(day) ?? 0;
        side.set(day, base + value);
        return base;
      }),
    );
  }, [thin, stacked]);

  const scale = useMemo(() => {
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    thin.forEach((item, position) => {
      item.values.forEach((value, index) => {
        if (!Number.isFinite(value)) return;
        const top = bases ? (bases[position]?.[index] ?? 0) + value : value;
        if (top < low) low = top;
        if (top > high) high = top;
      });
    });
    for (const item of projections) {
      for (const value of [...item.fitted.values, ...item.ahead.values]) {
        if (!Number.isFinite(value)) continue;
        if (value < low) low = value;
        if (value > high) high = value;
      }
    }
    if (!Number.isFinite(low)) return null;
    // Bars and areas are read from zero, so zero is always on the axis.
    if (thin.some((item) => item.drawn !== "line")) {
      low = Math.min(low, 0);
      high = Math.max(high, 0);
    }
    const ticks = niceTicks(low, high, height < 150 ? 3 : 4);
    return { ticks, low: ticks[0] ?? low, high: ticks[ticks.length - 1] ?? high };
  }, [thin, bases, height, projections]);

  // A long tick ("800 mil M") needs more room than the margin gives: the plot moves right so the label is not cut.
  const room = scale ? Math.max(...scale.ticks.map((tick) => `${formatCompact(tick, locale)}${suffix}`.length)) * 6 + 10 : 0;
  if (room > margin.left) {
    margin.left = room;
    plotWidth = Math.max(10, width - margin.left - margin.right);
  }

  const x = (day: number) => margin.left + ((day - fromDay) / span) * plotWidth;
  const y = (value: number) =>
    scale ? margin.top + (1 - (value - scale.low) / (scale.high - scale.low || 1)) * plotHeight : margin.top + plotHeight;

  const ticksX = useMemo(() => timeTicks(fromDay, endDay, Math.floor(plotWidth / 68), locale), [fromDay, endDay, plotWidth, locale]);
  const finest = FINEST.find((frequency) => series.some((item) => item.frequency === frequency)) ?? "D";
  const shownEvents = useMemo(() => events.filter((event) => event.day >= fromDay && event.day <= toDay), [events, fromDay, toDay]);

  const reading = useMemo(() => {
    if (hover == null) return null;
    // The tooltip reads the published points, not the thinned ones.
    let anchor: number | null = null;
    for (const item of series) {
      const index = indexAtOrBefore(item.days, hover);
      for (const candidate of [item.days[index], item.days[index + 1]]) {
        if (candidate == null) continue;
        if (anchor == null || Math.abs(candidate - hover) < Math.abs(anchor - hover)) anchor = candidate;
      }
    }
    if (anchor == null) return null;
    const rows = series.map((item) => {
      const index = indexAtOrBefore(item.days, anchor);
      const day = item.days[index];
      const value = item.values[index];
      const fresh = day != null && value != null && Number.isFinite(value) && anchor - day <= item.gap;
      return { key: item.key, label: item.label, color: item.color, day: fresh ? day : null, value: fresh ? value : null };
    });
    const reach = (10 / Math.max(1, plotWidth)) * span;
    const near = shownEvents.filter((event) => Math.abs(event.day - hover) <= reach);
    return { day: anchor, rows, events: near };
  }, [hover, series, shownEvents, plotWidth, span]);

  const baseline = scale ? y(Math.max(scale.low, Math.min(scale.high, 0))) : margin.top + plotHeight;
  const bars = thin.filter((item) => item.drawn === "bars");

  function onMove(event: React.PointerEvent<SVGRectElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - box.left) / Math.max(1, box.width);
    const day = fromDay + Math.max(0, Math.min(1, ratio)) * span;
    // Past the range there is only the trend line, which is not data and has no reading.
    setHover(day > toDay ? null : day);
  }

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {width > 0 && scale ? (
        <svg width={width} height={height} role="img" aria-label={label} className="block select-none">
          <defs>
            <clipPath id={clip}>
              <rect x={margin.left} y={margin.top - 4} width={plotWidth} height={plotHeight + 8} />
            </clipPath>
          </defs>
          {scale.ticks.map((tick) => (
            <g key={tick}>
              <line
                x1={margin.left}
                x2={margin.left + plotWidth}
                y1={y(tick)}
                y2={y(tick)}
                stroke={tick === 0 ? "var(--border-strong)" : "var(--border)"}
                strokeWidth={1}
              />
              <text x={margin.left - 6} y={y(tick) + 3} textAnchor="end" fontSize={10} fill="var(--muted)" className="tabular-nums">
                {formatCompact(tick, locale)}
                {suffix}
              </text>
            </g>
          ))}
          {ticksX.map((tick) => (
            <text key={tick.day} x={x(tick.day)} y={height - 6} textAnchor="middle" fontSize={10} fill="var(--muted)">
              {tick.label}
            </text>
          ))}

          <g clipPath={`url(#${clip})`}>
            {shownEvents.map((event) => (
              <line
                key={event.id}
                x1={x(event.day)}
                x2={x(event.day)}
                y1={margin.top}
                y2={margin.top + plotHeight}
                stroke="var(--muted)"
                strokeWidth={1}
                strokeDasharray="2 3"
              />
            ))}
            {thin.map((item, position) => {
              if (item.drawn !== "bars") return null;
              const order = bars.indexOf(item);
              const slot = (STEP_DAYS[item.frequency] / span) * plotWidth;
              const group = Math.max(1, Math.min(44, slot * 0.72));
              const each = stacked ? group : group / bars.length;
              const gapPx = each > 6 ? 2 : 0;
              return (
                <g key={item.key} fill={item.color}>
                  {item.days.map((day, index) => {
                    const value = item.values[index];
                    if (value == null || !Number.isFinite(value)) return null;
                    const from = bases ? (bases[position]?.[index] ?? 0) : 0;
                    const start = bases ? y(from) : baseline;
                    const end = y(from + value);
                    // A stacked segment gives up 2px to the surface so its neighbours stay apart.
                    const tall = Math.max(1, Math.abs(end - start) - (stacked && Math.abs(end - start) > 4 ? 2 : 0));
                    return (
                      <rect
                        key={day}
                        x={x(day) - group / 2 + (stacked ? 0 : order * each)}
                        y={Math.min(start, end)}
                        width={Math.max(1, each - gapPx)}
                        height={tall}
                        rx={!stacked && each > 6 ? 2 : 0}
                      />
                    );
                  })}
                </g>
              );
            })}
            {thin.map((item) => {
              if (item.drawn === "bars") return null;
              const { line, area, lonely } = paths(item.segments, x, y, baseline);
              const dots = item.days.length <= 28;
              return (
                <g key={item.key}>
                  {item.drawn === "area" ? <path d={area} fill={item.color} opacity={thin.length === 1 ? 0.14 : 0.1} /> : null}
                  <path d={line} fill="none" stroke={item.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  {(dots ? item.days.map((day, index) => [day, item.values[index] ?? Number.NaN] as const) : lonely).map(([day, value]) =>
                    Number.isFinite(value) ? (
                      <circle key={day} cx={x(day)} cy={y(value)} r={dots ? 2.5 : 2} fill={item.color} stroke="var(--panel)" strokeWidth={1} />
                    ) : null,
                  )}
                </g>
              );
            })}
            {projections.map((item) => (
              <g key={`trend-${item.key}`} fill="none" stroke={item.color} strokeLinecap="round" pointerEvents="none" aria-hidden="true">
                <path d={straight(item.fitted, x, y)} strokeWidth={1} strokeDasharray="3 3" opacity={0.5} />
                <path d={straight(item.ahead, x, y)} strokeWidth={1.5} strokeDasharray="5 4" opacity={0.85} />
              </g>
            ))}
          </g>

          {shownEvents.map((event) => (
            <path
              key={event.id}
              d={`M${x(event.day) - 4},${margin.top - 6}h8l-4,6z`}
              fill="var(--muted-strong)"
              stroke="var(--panel)"
              strokeWidth={1}
            />
          ))}

          {compare
            ? ([["A", compare.aDay], ["B", compare.bDay]] as const).map(([name, day]) =>
                day >= fromDay && day <= toDay ? (
                  <g key={name}>
                    <line x1={x(day)} x2={x(day)} y1={margin.top} y2={margin.top + plotHeight} stroke="var(--ink)" strokeWidth={1} strokeDasharray="3 3" />
                    <rect x={x(day) - 7} y={margin.top - 10} width={14} height={13} rx={2} fill="var(--ink)" />
                    <text x={x(day)} y={margin.top} textAnchor="middle" fontSize={9} fontWeight={700} fill="var(--panel)">
                      {name}
                    </text>
                  </g>
                ) : null,
              )
            : null}

          {reading ? (
            <g pointerEvents="none">
              <line x1={x(reading.day)} x2={x(reading.day)} y1={margin.top} y2={margin.top + plotHeight} stroke="var(--muted)" strokeWidth={1} />
              {stacked
                ? null
                : reading.rows.map((row) =>
                    row.value != null && row.day != null ? (
                      <circle key={row.key} cx={x(row.day)} cy={y(row.value)} r={4} fill={row.color} stroke="var(--panel)" strokeWidth={2} />
                    ) : null,
                  )}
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
            onPointerLeave={() => setHover(null)}
          />
        </svg>
      ) : null}

      {reading && width > 0 ? (
        <div
          className="pointer-events-none absolute z-10 min-w-[9rem] max-w-[min(16rem,80%)] rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 py-2 text-xs shadow-md"
          style={
            x(reading.day) > width * 0.55
              ? { right: width - x(reading.day) + 10, top: margin.top }
              : { left: x(reading.day) + 10, top: margin.top }
          }
        >
          <p className="font-semibold text-[var(--ink)]">{formatDay(reading.day, locale, finest)}</p>
          <ul className="mt-1 space-y-0.5">
            {reading.rows.map((row) => (
              <li key={row.key} className="flex items-baseline gap-1.5 text-[var(--muted-strong)]">
                <span className="inline-block h-2 w-2 shrink-0 translate-y-[1px] rounded-full" style={{ background: row.color }} />
                {thin.length > 1 ? <span className="min-w-0 flex-1 truncate">{row.label}</span> : null}
                <span className="ml-auto font-semibold tabular-nums text-[var(--ink)]">
                  {row.value == null ? "—" : `${formatNumber(row.value, locale)}${suffix}`}
                </span>
              </li>
            ))}
            {stacked && reading.rows.length > 1 ? (
              <li className="flex items-baseline gap-1.5 border-t border-[var(--border)] pt-0.5 text-[var(--muted-strong)]">
                <span className="min-w-0 flex-1 truncate">{totalLabel}</span>
                <span className="ml-auto font-semibold tabular-nums text-[var(--ink)]">
                  {formatNumber(
                    reading.rows.reduce((sum, row) => sum + (row.value ?? 0), 0),
                    locale,
                  )}
                  {suffix}
                </span>
              </li>
            ) : null}
          </ul>
          {reading.events.length > 0 ? (
            <ul className="mt-1 space-y-0.5 border-t border-[var(--border)] pt-1 text-[11px] leading-snug text-[var(--muted-strong)]">
              {reading.events.map((event) => (
                <li key={event.id}>
                  <span className="tabular-nums text-[var(--muted)]">{formatDay(event.day, locale)}</span> {event.label}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** One unbroken stroke through points that are computed, not published. */
function straight(points: { days: number[]; values: number[] }, x: (day: number) => number, y: (value: number) => number): string {
  let stroke = "";
  points.days.forEach((day, index) => {
    const value = points.values[index];
    if (value == null || !Number.isFinite(value)) return;
    stroke += `${stroke ? "L" : "M"}${x(day).toFixed(1)},${y(value).toFixed(1)}`;
  });
  return stroke;
}

/** One stroke per run of published points. The pen lifts between runs, so a hole in the source stays a hole. */
function paths(
  segments: Array<{ days: number[]; values: number[] }>,
  x: (day: number) => number,
  y: (value: number) => number,
  baseline: number,
): { line: string; area: string; lonely: Array<readonly [number, number]> } {
  let line = "";
  let area = "";
  const lonely: Array<readonly [number, number]> = [];
  for (const segment of segments) {
    const count = segment.days.length;
    if (count === 0) continue;
    let stroke = "";
    for (let index = 0; index < count; index += 1) {
      stroke += `${index === 0 ? "M" : "L"}${x(segment.days[index] ?? 0).toFixed(1)},${y(segment.values[index] ?? 0).toFixed(1)}`;
    }
    line += stroke;
    area += `${stroke}L${x(segment.days[count - 1] ?? 0).toFixed(1)},${baseline.toFixed(1)}L${x(segment.days[0] ?? 0).toFixed(1)},${baseline.toFixed(1)}Z`;
    if (count === 1) lonely.push([segment.days[0] ?? 0, segment.values[0] ?? Number.NaN] as const);
  }
  return { line, area, lonely };
}

export function Sparkline({ days, values, color, height = 36 }: { days: number[]; values: number[]; color: string; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const thin = useMemo(() => decimate({ days, values }, 160), [days, values]);
  let path = "";
  let last: { x: number; y: number } | null = null;
  if (width > 0 && thin.days.length > 1) {
    const from = thin.days[0] ?? 0;
    const to = thin.days[thin.days.length - 1] ?? 1;
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (const value of thin.values) {
      if (!Number.isFinite(value)) continue;
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    const pad = 4;
    thin.days.forEach((day, index) => {
      const value = thin.values[index];
      if (value == null || !Number.isFinite(value)) return;
      const px = pad + ((day - from) / Math.max(1, to - from)) * (width - pad * 2);
      const py = pad + (1 - (value - low) / (high - low || 1)) * (height - pad * 2);
      path += `${path ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`;
      last = { x: px, y: py };
    });
  }
  const end = last as { x: number; y: number } | null;
  return (
    <div ref={ref} className="w-full" style={{ height }} aria-hidden="true">
      {path ? (
        <svg width={width} height={height} className="block">
          <path d={path} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
          {end ? <circle cx={end.x} cy={end.y} r={2.5} fill={color} stroke="var(--panel)" strokeWidth={1} /> : null}
        </svg>
      ) : null}
    </div>
  );
}
