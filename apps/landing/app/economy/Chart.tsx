import { createContext, memo, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { motion, useReducedMotion } from "motion/react";
import { decimate, indexAtOrBefore, type Frequency, type LineStyle, type Mark } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { POINT_TEXT, fillOf, letterOf } from "./ComparePoints";
import { useReveal } from "./Motion";
import { formatCompact, formatDay, formatEdge, formatFixed, formatNumber, formatValue, niceTicks, spreadLabels, stackLabels, timeTicks } from "./lib";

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

/** How much taller than asked the time charts under it are drawn. An expanded card sets it so they take the height it has left. */
export const ChartScale = createContext(1);

/**
 * The scale at which the charts of an expanded card fill it. The ref goes on
 * the body of the card, inside the element that scrolls. What is not a chart
 * keeps its height, so one reading is enough whatever the scale was before.
 */
export function useChartScale<T extends HTMLElement>(expanded: boolean): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const body = ref.current;
    const card = body?.offsetParent;
    if (!expanded || !body || !card) {
      setScale(1);
      return;
    }
    const update = () => {
      let asked = 0;
      let drawn = 0;
      for (const chart of body.querySelectorAll<HTMLElement>("[data-chart-height]")) {
        asked += Number(chart.dataset.chartHeight);
        drawn += chart.offsetHeight;
      }
      const below = Number.parseFloat(getComputedStyle(body.parentElement ?? body).paddingBottom) || 0;
      const room = card.clientHeight - body.offsetTop - below - (body.offsetHeight - drawn) - 1;
      setScale(asked > 0 ? Math.max(1, room / asked) : 1);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(card);
    observer.observe(body);
    return () => observer.disconnect();
  }, [expanded]);
  return [ref, expanded ? scale : 1];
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

/** A line drawn over the series: a mean, an edge of a band, or another published series. */
export interface PlotLine {
  key: string;
  label: string;
  color: string;
  days: number[];
  values: number[];
  /** Largest step, in days, still drawn as one line. */
  gap: number;
  style?: LineStyle;
  width?: number;
  /** Gives the line a row in the tooltip. */
  read?: boolean;
}

/** The area between two lines, read on the same days. */
export interface PlotBand {
  key: string;
  label: string;
  color: string;
  days: number[];
  lower: number[];
  upper: number[];
  gap: number;
  opacity?: number;
  /** Gives the band a row in the tooltip, with its two edges. */
  read?: boolean;
}

/** A horizontal line at one value. Its label goes on the right edge. */
export interface PlotRule {
  key: string;
  value: number;
  label?: string;
  style?: LineStyle;
  color?: string;
}

/** A dated note. The text is drawn beside its date when there is room, and is always in the tooltip. */
export interface PlotNote {
  key: string;
  day: number;
  text: string;
}

/**
 * A forecast: its central line and the interval around it, drawn past a
 * vertical rule on the last datum. Hatched, so it is never taken for data.
 */
export interface PlotFan {
  key: string;
  /** Written beside the rule, and the name of the central value in the tooltip. */
  label: string;
  /** Names the interval in the tooltip: "80% band". */
  interval: string;
  color: string;
  /** The last datum, where the fan opens. */
  startDay: number;
  startValue: number;
  days: number[];
  values: number[];
  lower: number[];
  upper: number[];
}

/** A value written on the right edge, level with it. */
export interface PlotEdge {
  key: string;
  value: number;
  text: string;
  /** Used on a narrow chart. */
  short?: string;
  color: string;
  /** The color of the text, when the line's own is too light to read. */
  tone?: string;
  /** Drawn as a filled tag. */
  strong?: boolean;
  /** Belongs to a forecast: it appears with it, and its tag is an outline, so it is not taken for a last value. */
  ahead?: "center" | "edge";
  /** The day its line ends. Short of the right edge, a dotted leader joins them. */
  day?: number;
  /** Names a horizontal line and not a value of the series: it goes on a grey tag, behind a piece of that line. */
  rule?: LineStyle;
}

const DASH: Record<LineStyle, string | undefined> = { solid: undefined, dashed: "5 4", dotted: "1 4" };

let ruler: CanvasRenderingContext2D | null | undefined;
const measured = new Map<string, number>();
/**
 * Width of an edge label, which is set in the page's own font at 10px. That
 * font is the one of the reader's system, so the width is measured: a "%" or a
 * bold figure can be half again as wide as the average letter.
 */
function textWidth(text: string, weight: 500 | 600 | 700): number {
  const key = `${weight}|${text}`;
  const hit = measured.get(key);
  if (hit != null) return hit;
  // On the server there is nothing to measure with.
  if (typeof document === "undefined") return text.length * 6.6;
  if (ruler === undefined) {
    ruler = document.createElement("canvas").getContext("2d");
  }
  let width = text.length * 6.6;
  if (ruler) {
    ruler.font = `${weight} 10px ${getComputedStyle(document.body).fontFamily}`;
    // The figures of the labels all take the width of a zero.
    width = ruler.measureText(text.replace(/\d/g, "0")).width;
  }
  if (measured.size > 2000) measured.clear();
  measured.set(key, width);
  return width;
}

const tagged = (edge: PlotEdge) => edge.strong || edge.ahead === "center";
const edgeText = (edge: PlotEdge) => textWidth(edge.text, edge.strong ? 700 : edge.ahead === "center" ? 600 : 500);
/** The last value of a line, or where its forecast ends. */
const isMain = (edge: PlotEdge) => tagged(edge) || edge.key.startsWith("last-");
/** The piece of its line that goes before the text of a rule's label. */
const RULE_SWATCH = 15;
/** What a label takes from the plot to the edge of the drawing: the leader, the tag's padding and the text. */
const edgeRoom = (edge: PlotEdge) => Math.ceil(edgeText(edge)) + (edge.rule ? RULE_SWATCH + 19 : tagged(edge) ? 22 : 16);
/** Height of the filled tag of a last value. The labels next to it keep 3px more away than they do from each other. */
const FLAG = 16;
const RULE_TAG = 14;
const edgeSize = (edge: PlotEdge) => (edge.rule ? RULE_TAG + 2 : tagged(edge) ? FLAG + 6 : 12);
/** Lines of text at the top of a chart, and the height of each. */
const TOP_ROWS = 3;
const TOP_LINE = 12;
/** Half of the room a mark at the top of the plot takes: the letter of a comparison, an event or a note. */
const TOP_MARK = 8;
const NONE: never[] = [];

/** A rule's name and its value. The name is cut to fit, and the value goes once when the name already says it. */
function ruleText(rule: PlotRule, locale: Locale, suffix: string): { text: string; short: string } {
  const value = `${formatEdge(rule.value, locale)}${suffix}`;
  const label = rule.label?.trim();
  if (!label) return { text: value, short: value };
  const name = label.length > 14 ? `${label.slice(0, 13)}…` : label;
  const text = label.includes(formatEdge(rule.value, locale)) ? name : `${name} ${value}`;
  return { text, short: text.length <= 10 ? text : value };
}

const STEP_DAYS: Record<Frequency, number> = { D: 1, M: 30.44, Q: 91.3, S: 182.6, A: 365.25 };
const FINEST: Frequency[] = ["D", "M", "Q", "S", "A"];

interface TimeChartProps {
  series: PlotSeries[];
  fromDay: number;
  toDay: number;
  mark: Mark;
  height?: number;
  /** The days of a comparison, in order, marked with their letters. */
  points?: number[];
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
  lines?: PlotLine[];
  bands?: PlotBand[];
  rules?: PlotRule[];
  notes?: PlotNote[];
  fans?: PlotFan[];
  /** Values written on the right edge. The margin grows to fit them. */
  edges?: PlotEdge[];
  /** Rings the last value of each line. */
  marker?: boolean;
  /** A line under the tooltip's rows, for one day: how far it is from its mean. */
  hoverNote?: (day: number) => string | null;
  /** Decimals of the figures in the tooltip. Absent, each one takes the ones its size asks for. */
  digits?: number;
  /** Draws the chart again when its dates change. False while the reader drags the timeline. */
  replay?: boolean;
}

interface Thin extends PlotSeries {
  segments: Array<{ days: number[]; values: number[] }>;
  drawn: Exclude<Mark, "stack">;
}

/**
 * Series over time, with the layers drawn over them. This component draws
 * everything that stays put. What follows the pointer is `HoverLayer`, which
 * keeps its own state, so a pointer move never builds a path again.
 */
export const TimeChart = memo(function TimeChart({
  series,
  fromDay,
  toDay,
  mark,
  height: asked = 200,
  points = NONE,
  events = NONE,
  locale,
  suffix = "",
  label,
  totalLabel = "Total",
  projections = NONE,
  extendTo = 0,
  lines = NONE,
  bands = NONE,
  rules = NONE,
  notes = NONE,
  fans = NONE,
  edges = NONE,
  marker = false,
  hoverNote,
  digits,
  replay = false,
}: TimeChartProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const clip = useId();
  const still = useReducedMotion();
  const stacked = mark === "stack";
  const height = useChartHeight(asked);

  // Under 220px the labels would take the room of the line they name.
  const narrow = width < 360;
  const long: PlotEdge[] =
    width < 220
      ? []
      : [
          // The rules after the last value and before the rest: a line the reader asked for keeps its name when there is no room for all.
          ...edges.filter(isMain),
          ...rules.map((rule) => ({ key: `rule-${rule.key}`, value: rule.value, ...ruleText(rule, locale, suffix), color: rule.color ?? "var(--muted-strong)", rule: rule.style ?? "dashed" })),
          ...edges.filter((edge) => !isMain(edge)),
        ];
  // The short labels go in when the long ones would take over a third of the chart. The margin then fits the ones used, so none is cut.
  const brief = narrow || long.some((edge) => edgeRoom(edge) > width * 0.36);
  const labels = brief ? long.map((edge) => (edge.short ? { ...edge, text: edge.short } : edge)) : long;
  const margin = { left: width < 300 ? 38 : 46, right: labels.reduce((most, edge) => Math.max(most, edgeRoom(edge)), 12), top: 12, bottom: 22 };
  let plotWidth = Math.max(10, width - margin.left - margin.right);
  const plotHeight = Math.max(10, height - margin.top - margin.bottom);
  // The axis ends at the range, or at the last date of a trend line or a forecast when one goes past it.
  const endDay = useMemo(() => {
    let end = Math.max(toDay, extendTo);
    for (const item of projections) end = Math.max(end, item.ahead.days[item.ahead.days.length - 1] ?? end);
    for (const item of fans) end = Math.max(end, item.days[item.days.length - 1] ?? end);
    return end;
  }, [projections, fans, toDay, extendTo]);
  const span = Math.max(1, endDay - fromDay);

  // Holes are found on the published points, before thinning. Thinning first
  // would space the points out and draw a hole the source does not have.
  const thin = useMemo<Thin[]>(
    () =>
      series.map((item) => {
        const segments = runs(item.days, item.values, item.gap);
        const total = segments.reduce((sum, segment) => sum + segment.days.length, 0);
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
    const layers = [
      ...projections.flatMap((item) => [item.fitted.values, item.ahead.values]),
      ...lines.map((item) => item.values),
      ...bands.flatMap((item) => [item.lower, item.upper]),
      ...fans.flatMap((item) => [item.values, item.lower, item.upper]),
      rules.map((item) => item.value),
    ];
    for (const values of layers) {
      for (const value of values) {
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
    const ticks = niceTicks(low, high, height < 150 ? 3 : Math.max(4, Math.min(8, Math.round(height / 90))));
    return { ticks, low: ticks[0] ?? low, high: ticks[ticks.length - 1] ?? high };
  }, [thin, bases, height, projections, lines, bands, fans, rules]);

  // Ticks closer than a hundredth take the decimals that keep two of them from reading the same.
  const tickStep = scale ? (scale.ticks[1] ?? 0) - (scale.ticks[0] ?? 0) : 0;
  const tickText = (tick: number) => `${tickStep > 0 && tickStep < 0.0099 ? formatFixed(tick, locale, Math.min(6, Math.ceil(-Math.log10(tickStep) - 1e-9))) : formatCompact(tick, locale)}${suffix}`;
  // A long tick ("800 mil M") needs more room than the margin gives: the plot moves right so the label is not cut.
  const room = scale ? Math.max(...scale.ticks.map((tick) => tickText(tick).length)) * 6 + 10 : 0;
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

  const shownNotes = useMemo(() => notes.filter((note) => note.day >= fromDay && note.day <= endDay).sort((a, b) => a.day - b.day), [notes, fromDay, endDay]);
  const bandPaths = useMemo(() => bands.map((item) => ({ item, runs: bandRuns(item, Math.max(240, plotWidth * 2)) })), [bands, plotWidth]);
  const lineRuns = useMemo(() => {
    const budget = Math.max(240, plotWidth * 2);
    return lines.map((item) => ({ item, runs: runs(item.days, item.values, item.gap).map((run) => (item.days.length > budget ? decimate(run, budget) : run)) }));
  }, [lines, plotWidth]);

  const ready = width > 0 && scale != null;
  // The line plays again when its dates change, and the forecast after it. Another horizon only plays the forecast.
  const lineKey = `${fromDay}|${toDay}|${projections.map((item) => item.ahead.days.length).join()}`;
  const fanKey = fans.map((item) => [item.startDay, item.days.length, item.values.at(-1), item.lower.at(-1), item.upper.at(-1)].join()).join("|");
  const reveal = useReveal(ready, lineKey, replay);
  const unfold = useReveal(ready, `${lineKey}|${fanKey}`, replay, lineKey);
  const fanStart = fans.reduce((start, item) => Math.min(start, item.startDay), endDay);

  // The last value of each line, where the ring and the leader to its label start.
  const ends = thin.flatMap((item) => {
    const position = item.days.length - 1;
    const value = item.values[position];
    return item.drawn !== "bars" && value != null ? [{ key: item.key, color: item.color, day: item.days[position] ?? 0, value }] : [];
  });
  const placed = scale
    ? spreadLabels(
        labels.filter((edge) => Number.isFinite(edge.value)).map((edge) => ({ ...edge, y: y(edge.value), size: edgeSize(edge) })),
        margin.top - 4,
        margin.top + plotHeight + 4,
      )
    : [];

  // The marks above the plot: the letters of a comparison, the events and the notes. A note whose date another mark has goes down to the first line of text.
  const shownPoints = points.flatMap((day, at) => (day >= fromDay && day <= toDay ? [{ day, at }] : []));
  const marked = [...shownPoints.map((point) => x(point.day)), ...shownEvents.map((event) => x(event.day))];
  const lowered = new Set(shownNotes.filter((note) => marked.some((at) => Math.abs(at - x(note.day)) < TOP_MARK + 4)).map((note) => note.key));
  const taken = [...shownPoints.map((point) => x(point.day)), ...shownNotes.filter((note) => lowered.has(note.key)).map((note) => x(note.day))];
  // The words at the top: the name of a forecast first, then each note. Every one goes where it covers no other, and a note with no room is only its mark.
  const written = stackLabels(
    [
      ...fans.map((item) => ({ at: x(item.startDay), after: textWidth(item.label, 600) + 10, before: textWidth(`${item.label} →`, 600) + 10 })),
      ...(narrow ? [] : shownNotes.map((note) => ({ at: x(note.day), after: textWidth(note.text, 500) + 11, before: textWidth(note.text, 500) + 11 }))),
    ],
    margin.left,
    margin.left + plotWidth,
    TOP_ROWS,
    taken.map((at) => [at - TOP_MARK, at + TOP_MARK]),
  );
  const topLine = (row: number) => margin.top + 10 + row * TOP_LINE;
  // The name of a forecast is always written, over the data when it fits nowhere else.
  const placedFans = fans.map((item, position) => ({ item, ...(written[position] ?? { row: 0, before: true }) }));
  const placedNotes = shownNotes.map((note, position) => ({ note, at: x(note.day), low: lowered.has(note.key), spot: written[fans.length + position] ?? null }));

  const baseline = scale ? y(Math.max(scale.low, Math.min(scale.high, 0))) : margin.top + plotHeight;
  const bars = thin.filter((item) => item.drawn === "bars");

  const drawEdge = (edge: (typeof placed)[number]) => {
    const from = margin.left + plotWidth;
    // The last value sits where its line ends, which can be short of the edge.
    const day = edge.day ?? ends.find((item) => `last-${item.key}` === edge.key)?.day;
    const level = y(edge.value);
    const tag = tagged(edge);
    if (edge.rule) {
      return (
        <g key={edge.key}>
          <path d={`M${from + 1},${level.toFixed(1)}h3L${from + 9},${edge.y.toFixed(1)}`} fill="none" stroke="var(--border-strong)" strokeWidth={1} />
          <rect x={from + 9} y={edge.y - RULE_TAG / 2} width={edgeText(edge) + RULE_SWATCH + 9} height={RULE_TAG} rx={2} fill="var(--panel-strong)" stroke="var(--border-strong)" strokeWidth={1} />
          <line
            x1={from + 13}
            x2={from + 13 + RULE_SWATCH - 4}
            y1={edge.y}
            y2={edge.y}
            stroke={edge.color}
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeDasharray={edge.rule === "dashed" ? "4 3" : DASH[edge.rule]}
          />
          <text x={from + 13 + RULE_SWATCH} y={edge.y + 3.5} fontSize={10} fontWeight={500} fill={edge.color} className="tabular-nums">
            {edge.text}
          </text>
        </g>
      );
    }
    return (
      <g key={edge.key}>
        {day != null && x(day) + 8 < from ? (
          <line x1={x(day) + (edge.ahead ? 2 : 7)} x2={from} y1={level} y2={level} stroke={edge.color} strokeWidth={1} strokeDasharray="1 3" strokeLinecap="round" />
        ) : null}
        <path d={`M${from + 1},${level.toFixed(1)}h3L${from + 10},${edge.y.toFixed(1)}`} fill="none" stroke={edge.color} strokeWidth={edge.tone && !edge.ahead ? 2 : 1} />
        {tag ? (
          <rect
            x={from + 10}
            y={edge.y - FLAG / 2}
            width={edgeText(edge) + 9}
            height={FLAG}
            rx={2}
            fill={edge.strong ? edge.color : "var(--panel)"}
            stroke={edge.strong ? undefined : edge.color}
            strokeDasharray={edge.strong ? undefined : "3 2"}
          />
        ) : null}
        <text
          x={from + (tag ? 14.5 : 13)}
          y={edge.y + 3.5}
          fontSize={10}
          fontWeight={edge.strong ? 700 : tag ? 600 : 500}
          fill={edge.strong ? "var(--panel)" : (edge.tone ?? edge.color)}
          className="tabular-nums"
        >
          {edge.text}
        </text>
      </g>
    );
  };

  return (
    <div ref={ref} className="relative w-full" style={{ height }} data-chart-height={asked}>
      {width > 0 && scale ? (
        <svg width={width} height={height} role="img" aria-label={label} className="block select-none">
          <defs>
            <clipPath id={clip}>
              <rect ref={reveal.clip} x={margin.left} y={margin.top - 4} width={plotWidth} height={plotHeight + 8} />
            </clipPath>
            {fans.length > 0 ? (
              <clipPath id={`${clip}-ahead`}>
                <rect ref={unfold.clip} x={x(fanStart) - 1} y={margin.top - 4} width={Math.max(0, margin.left + plotWidth - x(fanStart)) + 1} height={plotHeight + 8} />
              </clipPath>
            ) : null}
            {fans.map((item, position) => (
              <pattern key={item.key} id={`${clip}-fan-${position}`} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1={0} x2={0} y1={0} y2={5} stroke={item.color} strokeWidth={1.4} opacity={0.5} />
              </pattern>
            ))}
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
                {tickText(tick)}
              </text>
            </g>
          ))}
          {ticksX.map((tick) => (
            <text key={tick.day} x={x(tick.day)} y={height - 6} textAnchor="middle" fontSize={10} fill="var(--muted)">
              {tick.label}
            </text>
          ))}

          <g clipPath={`url(#${clip})`}>
            {bandPaths.map(({ item, runs: parts }) => (
              <motion.path
                key={item.key}
                initial={still ? false : { opacity: 0 }}
                animate={{ opacity: item.opacity ?? 0.12 }}
                transition={{ duration: still ? 0 : 0.5 }}
                d={parts.map((part) => bandPath(part, x, y)).join("")}
                fill={item.color}
              />
            ))}
            {rules.map((rule) => (
              <line
                key={rule.key}
                x1={margin.left}
                x2={margin.left + plotWidth}
                y1={y(rule.value)}
                y2={y(rule.value)}
                stroke={rule.color ?? "var(--muted-strong)"}
                strokeWidth={1.25}
                strokeDasharray={DASH[rule.style ?? "dashed"]}
                strokeLinecap="round"
              />
            ))}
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
            {lineRuns.map(({ item, runs: parts }) => {
              const { line, lonely } = paths(parts, x, y, baseline);
              return (
                <motion.g key={item.key} initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: still ? 0 : 0.5 }}>
                  <path
                    d={line}
                    fill="none"
                    stroke={item.color}
                    strokeWidth={item.width ?? 1.5}
                    strokeDasharray={DASH[item.style ?? "solid"]}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {lonely.map(([day, value]) => (
                    <circle key={day} cx={x(day)} cy={y(value)} r={1.75} fill={item.color} />
                  ))}
                </motion.g>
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

          {/* The lines of the notes go under every word at the top, so none is struck through. */}
          {placedNotes.map(({ note, at, low }) => {
            const middle = low ? margin.top + 7 : margin.top - 3;
            return (
              <g key={note.key}>
                <line x1={at} x2={at} y1={margin.top} y2={margin.top + plotHeight} stroke="var(--accent)" strokeWidth={1} />
                <path d={`M${at},${middle - 4}l4,4l-4,4l-4,-4z`} fill="var(--accent)" stroke="var(--panel)" strokeWidth={1} />
              </g>
            );
          })}

          {shownPoints.map(({ day, at }) => (
            <g key={letterOf(at)}>
              <line x1={x(day)} x2={x(day)} y1={margin.top} y2={margin.top + plotHeight} stroke="var(--ink)" strokeWidth={1} strokeDasharray="3 3" />
              <rect x={x(day) - 7} y={margin.top - 10} width={14} height={13} rx={2} fill={fillOf(at)} />
              <text x={x(day)} y={margin.top} textAnchor="middle" fontSize={9} fontWeight={700} fill={POINT_TEXT[at]}>
                {letterOf(at)}
              </text>
            </g>
          ))}

          {fans.length > 0 ? (
            <g clipPath={`url(#${clip}-ahead)`}>
              {fans.map((item, position) => {
                const fan = { days: [item.startDay, ...item.days], lower: [item.startValue, ...item.lower], upper: [item.startValue, ...item.upper] };
                const area = bandPath(fan, x, y);
                return (
                  <g key={item.key}>
                    <path d={area} fill={item.color} opacity={0.06} />
                    <path d={area} fill={`url(#${clip}-fan-${position})`} />
                    <path
                      d={straight({ days: fan.days, values: [item.startValue, ...item.values] }, x, y)}
                      fill="none"
                      stroke={item.color}
                      strokeWidth={2}
                      strokeDasharray="6 4"
                      strokeLinecap="round"
                    />
                    <line x1={x(item.startDay)} x2={x(item.startDay)} y1={margin.top} y2={margin.top + plotHeight} stroke="var(--ink)" strokeWidth={1} />
                  </g>
                );
              })}
            </g>
          ) : null}
          {fans.length > 0 ? (
            <g ref={unfold.tail}>
              {placedFans.map(({ item, row, before }) => (
                // Over the forecast when it is wide enough, else before its rule, with an arrow: that side is data.
                <text
                  key={item.key}
                  data-top-label=""
                  x={x(item.startDay) + (before ? -5 : 5)}
                  y={topLine(row)}
                  textAnchor={before ? "end" : "start"}
                  fontSize={10}
                  fontWeight={600}
                  fill="var(--ink)"
                  {...HALO}
                >
                  {before ? `${item.label} →` : item.label}
                </text>
              ))}
              {placed.filter((edge) => edge.ahead).map(drawEdge)}
            </g>
          ) : null}

          {placedNotes.map(({ note, at, spot }) =>
            spot ? (
              <text
                key={note.key}
                data-top-label=""
                x={at + (spot.before ? -6 : 6)}
                y={topLine(spot.row)}
                textAnchor={spot.before ? "end" : "start"}
                fontSize={10}
                fill="var(--muted-strong)"
                {...HALO}
              >
                {note.text}
              </text>
            ) : null,
          )}

          <g ref={reveal.tail}>
            {placed.filter((edge) => !edge.ahead).map(drawEdge)}
            {marker
              ? ends.map((end) => (
                  <g key={end.key}>
                    <circle cx={x(end.day)} cy={y(end.value)} r={7.5} fill={end.color} opacity={0.16} />
                    <circle cx={x(end.day)} cy={y(end.value)} r={3.75} fill="var(--panel)" stroke={end.color} strokeWidth={2} />
                  </g>
                ))
              : null}
          </g>
        </svg>
      ) : null}

      {ready ? (
        <HoverLayer
          series={series}
          lines={lines}
          bands={bands}
          fans={fans}
          events={shownEvents}
          notes={shownNotes}
          geometry={{ width, height, left: margin.left, top: margin.top, plotWidth, plotHeight, fromDay, toDay, span, x, y }}
          stacked={stacked}
          finest={finest}
          locale={locale}
          suffix={suffix}
          totalLabel={totalLabel}
          hoverNote={hoverNote}
          digits={digits}
        />
      ) : null}
    </div>
  );
});

/** Keeps a label legible over a line: the panel's color around each letter. */
const HALO = { stroke: "var(--panel)", strokeWidth: 3, strokeLinejoin: "round", paintOrder: "stroke" } as const;

interface HoverLayerProps {
  series: PlotSeries[];
  lines: PlotLine[];
  bands: PlotBand[];
  fans: PlotFan[];
  events: PlotEvent[];
  notes: PlotNote[];
  geometry: {
    width: number;
    height: number;
    left: number;
    top: number;
    plotWidth: number;
    plotHeight: number;
    fromDay: number;
    toDay: number;
    span: number;
    x: (day: number) => number;
    y: (value: number) => number;
  };
  stacked: boolean;
  finest: Frequency;
  locale: Locale;
  suffix: string;
  totalLabel: string;
  hoverNote?: (day: number) => string | null;
  digits?: number;
}

/** The entry of `days` closest to `day`, or -1. */
function nearest(days: number[], day: number): number {
  const index = indexAtOrBefore(days, day);
  const before = days[index];
  const after = days[index + 1];
  if (after == null) return index;
  return before == null || after - day < day - before ? index + 1 : index;
}

/** The crosshair and its reading. It snaps to the nearest point, and only it is drawn again when the pointer moves. */
function HoverLayer({ series, lines, bands, fans, events, notes, geometry, stacked, finest, locale, suffix, totalLabel, hoverNote, digits }: HoverLayerProps) {
  const { width, height, left, top, plotWidth, plotHeight, fromDay, toDay, span, x, y } = geometry;
  const write = (value: number) => `${formatValue(value, locale, digits)}${suffix}`;
  // `day` is a point of a series, or of a forecast. `at` is where the pointer was when it got there, for the events near it.
  const [hover, setHover] = useState<{ day: number; at: number; ahead: boolean } | null>(null);
  const reach = (10 / Math.max(1, plotWidth)) * span;

  function onMove(event: React.PointerEvent<SVGRectElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - box.left) / Math.max(1, box.width);
    const at = fromDay + Math.max(0, Math.min(1, ratio)) * span;
    let day: number | null = null;
    let ahead = false;
    for (const fan of fans) {
      const point = fan.days[nearest(fan.days, at)];
      if (point != null && at > (fan.startDay + (fan.days[0] ?? fan.startDay)) / 2) {
        day = point;
        ahead = true;
      }
    }
    // Past the range there is only the trend line, which is not data and has no reading.
    if (day == null && at <= toDay) {
      for (const item of series.length > 0 ? series : lines) {
        const candidate = item.days[nearest(item.days, at)];
        if (candidate != null && (day == null || Math.abs(candidate - at) < Math.abs(day - at))) day = candidate;
      }
    }
    if (day == null) return setHover(null);
    const next = { day, at, ahead };
    // The same point is the same reading, unless an event or a note comes into reach or leaves it.
    const marks = [...events, ...notes];
    setHover((current) =>
      current && current.day === day && current.ahead === ahead && marks.every((item) => Math.abs(item.day - current.at) <= reach === Math.abs(item.day - at) <= reach) ? current : next,
    );
  }

  let reading = null;
  // A point that left the chart when its dates changed has no reading.
  if (hover && hover.day >= fromDay && hover.day <= fromDay + span) {
    const { day } = hover;
    const near = [
      ...events.filter((event) => Math.abs(event.day - hover.at) <= reach).map((event) => ({ key: event.id, day: event.day, text: event.label })),
      ...notes.filter((note) => Math.abs(note.day - hover.at) <= reach).map((note) => ({ key: note.key, day: note.day, text: note.text })),
    ];
    const at = (item: { days: number[]; gap: number }) => {
      const index = indexAtOrBefore(item.days, day);
      return index >= 0 && day - (item.days[index] ?? 0) <= item.gap ? index : -1;
    };
    const number = (value: number | null | undefined) => (value == null || !Number.isFinite(value) ? null : value);
    const rows = hover.ahead
      ? fans.flatMap((fan) => {
          const index = fan.days.indexOf(day);
          const value = number(fan.values[index]);
          return value == null ? [] : [{ key: fan.key, label: fan.label, color: fan.color, day, value }];
        })
      : series.map((item) => {
          // The tooltip reads the published points, not the thinned ones.
          const index = at(item);
          const value = index < 0 ? null : number(item.values[index]);
          return { key: item.key, label: item.label, color: item.color, day: value == null ? null : (item.days[index] ?? null), value };
        });
    const extra = hover.ahead
      ? fans.flatMap((fan) => {
          const index = fan.days.indexOf(day);
          const low = number(fan.lower[index]);
          const high = number(fan.upper[index]);
          return low == null || high == null ? [] : [{ key: `${fan.key}-interval`, label: fan.interval, color: fan.color, style: "dashed" as LineStyle, values: [low, high] }];
        })
      : [
          ...lines.flatMap((item) => {
            const value = item.read ? number(item.values[at(item)]) : null;
            return value == null ? [] : [{ key: item.key, label: item.label, color: item.color, style: item.style ?? "solid", values: [value] }];
          }),
          // Bands are painted widest first and read narrowest first.
          ...[...bands].reverse().flatMap((item) => {
            const index = item.read ? at(item) : -1;
            const low = number(item.lower[index]);
            const high = number(item.upper[index]);
            return low == null || high == null ? [] : [{ key: item.key, label: item.label, color: item.color, style: "dashed" as LineStyle, values: [low, high] }];
          }),
        ];
    reading = { day, rows, extra, near, note: hover.ahead ? null : (hoverNote?.(day) ?? null) };
  }
  const named = series.length + (reading?.extra.length ?? 0) > 1 || hover?.ahead;

  return (
    <>
      <svg width={width} height={height} aria-hidden="true" className="absolute inset-0 block select-none">
        {reading ? (
          <g pointerEvents="none">
            <line x1={x(reading.day)} x2={x(reading.day)} y1={top} y2={top + plotHeight} stroke="var(--muted)" strokeWidth={1} />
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
          x={left}
          y={top}
          width={plotWidth}
          height={plotHeight}
          fill="transparent"
          // A finger moves the crosshair sideways and still scrolls the page up and down.
          style={{ touchAction: "pan-y" }}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
          onPointerCancel={() => setHover(null)}
        />
      </svg>

      {reading ? (
        <div
          className="pointer-events-none absolute z-10 min-w-[9rem] max-w-[min(17rem,80%)] rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 py-2 text-xs shadow-md"
          style={x(reading.day) > width * 0.5 ? { right: width - x(reading.day) + 10, top } : { left: x(reading.day) + 10, top }}
        >
          <p className="font-semibold text-[var(--ink)]">{formatDay(reading.day, locale, finest)}</p>
          <ul className="mt-1 space-y-0.5">
            {reading.rows.map((row) => (
              <li key={row.key} className="flex items-baseline gap-1.5 text-[var(--muted-strong)]">
                <span className="inline-block h-2 w-2 shrink-0 translate-y-[1px] rounded-full" style={{ background: row.color }} />
                {named ? <span className="min-w-0 flex-1 truncate">{row.label}</span> : null}
                <span className="ml-auto font-semibold tabular-nums text-[var(--ink)]">
                  {row.value == null ? "—" : write(row.value)}
                </span>
              </li>
            ))}
            {reading.extra.map((row) => (
              <li key={row.key} className="flex items-center gap-1.5 text-[var(--muted-strong)]">
                <LineSwatch color={row.color} style={row.style} short />
                <span className="min-w-0 flex-1 truncate">{row.label}</span>
                <span className="ml-auto whitespace-nowrap tabular-nums text-[var(--ink)]">
                  {row.values.map(write).join(" – ")}
                </span>
              </li>
            ))}
            {stacked && reading.rows.length > 1 ? (
              <li className="flex items-baseline gap-1.5 border-t border-[var(--border)] pt-0.5 text-[var(--muted-strong)]">
                <span className="min-w-0 flex-1 truncate">{totalLabel}</span>
                <span className="ml-auto font-semibold tabular-nums text-[var(--ink)]">
                  {write(reading.rows.reduce((sum, row) => sum + (row.value ?? 0), 0))}
                </span>
              </li>
            ) : null}
          </ul>
          {reading.note ? <p className="mt-1 border-t border-[var(--border)] pt-1 text-[11px] tabular-nums text-[var(--muted-strong)]">{reading.note}</p> : null}
          {reading.near.length > 0 ? (
            <ul className="mt-1 space-y-0.5 border-t border-[var(--border)] pt-1 text-[11px] leading-snug text-[var(--muted-strong)]">
              {reading.near.map((item) => (
                <li key={item.key}>
                  <span className="tabular-nums text-[var(--muted)]">{formatDay(item.day, locale)}</span> {item.text}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

// ── Charts of marks ────────────────────────────────────────────────────────

/** What one mark says: a point, a bar, a cell or a flow. `x` and `y` are where it is on the drawing. */
export interface MarkReading {
  x: number;
  y: number;
  title: string;
  rows: Array<{ key: string; label?: string; value: string; color?: string }>;
  note?: string;
}

const MARK_STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, PageDown: 10, PageUp: -10 };

/**
 * The mark being read, from the pointer or from the keyboard. A chart is one
 * stop of the Tab key, and inside it the arrows go from mark to mark in the
 * order they are listed. `onPick` is what a press on a mark does, if it does
 * something. `move` replaces the arrows where the marks are not in one line.
 */
export function useMarks(count: number, { onPick, move }: { onPick?: (index: number) => void; move?: (index: number, key: string) => number } = {}) {
  const [read, setRead] = useState<{ index: number; keyed: boolean } | null>(null);
  // A mark that left the chart when its data changed has no reading.
  const index = read && read.index < count ? read.index : null;
  const point = (next: number | null) => setRead((current) => (next == null ? null : current?.index === next && !current.keyed ? current : { index: next, keyed: false }));
  function onKeyDown(event: React.KeyboardEvent) {
    if (count === 0 || event.metaKey || event.ctrlKey || event.altKey) return;
    const { key } = event;
    let next: number | null = null;
    if (key in MARK_STEPS) {
      const step = MARK_STEPS[key] ?? 0;
      if (index == null) next = step > 0 ? 0 : count - 1;
      else next = move && key.startsWith("Arrow") ? move(index, key) : index + step;
    } else if (key === "Home") next = 0;
    else if (key === "End") next = count - 1;
    else if (index != null && key === "Escape") {
      // The first Escape closes the reading, not the card around it.
      event.preventDefault();
      event.stopPropagation();
      setRead(null);
      return;
    } else if (index != null && onPick && (key === "Enter" || key === " ")) {
      event.preventDefault();
      onPick(index);
      return;
    }
    if (next == null) return;
    event.preventDefault();
    setRead({ index: Math.max(0, Math.min(count - 1, next)), keyed: true });
  }
  // A finger leaves the screen as soon as it taps: its reading stays until the next tap, here or outside the chart.
  const leave = (event: React.PointerEvent) => {
    if (event.pointerType !== "touch") setRead((current) => (current?.keyed ? current : null));
  };
  return { index, keyed: read?.keyed ?? false, point, leave, frame: { tabIndex: 0, onKeyDown, onBlur: () => setRead(null) } };
}

/** The mark closest to the pointer, when one is within forty pixels of it. The event is of a rectangle that starts at `left` and `top` of the drawing. */
export function nearestMark(event: React.PointerEvent<SVGRectElement>, left: number, top: number, count: number, spot: (index: number) => { x: number; y: number }): number | null {
  const box = event.currentTarget.getBoundingClientRect();
  const px = event.clientX - box.left + left;
  const py = event.clientY - box.top + top;
  let best: number | null = null;
  let distance = 40 * 40;
  for (let index = 0; index < count; index += 1) {
    const { x, y } = spot(index);
    const gap = (x - px) ** 2 + (y - py) ** 2;
    if (gap >= distance) continue;
    distance = gap;
    best = index;
  }
  return best;
}

/**
 * The box of a chart of marks, with the reading of the one under the pointer or
 * the keyboard over it. `asked` is the height the chart wants on a card of
 * normal size, for the charts that grow with an expanded card.
 */
export function MarkFrame({
  ref,
  marks,
  reading,
  label,
  hint,
  width,
  height,
  asked,
  role = "application",
  children,
}: {
  ref?: RefObject<HTMLDivElement | null>;
  marks: ReturnType<typeof useMarks>;
  reading: MarkReading | null;
  label: string;
  /** Says that the arrows read the chart. */
  hint: string;
  width: number;
  height: number;
  asked?: number;
  /** A drawing takes the arrows for itself, so a screen reader has to let them through. A table is a group: it can be read without them. */
  role?: "application" | "group";
  children: ReactNode;
}) {
  const right = reading != null && reading.x > width / 2;
  const low = reading != null && reading.y > height / 2;
  return (
    <div
      ref={ref}
      role={role}
      aria-label={`${label.replace(/\.$/, "")}. ${hint}`}
      {...marks.frame}
      style={role === "group" && asked == null ? undefined : { height }}
      data-chart-height={asked}
      className="relative w-full rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
    >
      {children}
      {reading ? (
        <div
          aria-hidden="true"
          data-reading=""
          className="pointer-events-none absolute z-10 min-w-[9rem] rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 py-2 text-xs shadow-md"
          style={{
            [right ? "right" : "left"]: (right ? width - reading.x : reading.x) + 12,
            [low ? "bottom" : "top"]: (low ? height - reading.y : reading.y) + 8,
            width: "max-content",
            maxWidth: Math.max(144, Math.min(272, (right ? reading.x : width - reading.x) - 12)),
          }}
        >
          <p className="font-semibold text-[var(--ink)]">{reading.title}</p>
          <ul className="mt-1 space-y-0.5">
            {reading.rows.map((row) => (
              <li key={row.key} className="flex items-baseline gap-1.5 text-[var(--muted-strong)]">
                {row.color ? <span className="inline-block h-2 w-2 shrink-0 translate-y-[1px] rounded-full" style={{ background: row.color }} /> : null}
                {row.label ? <span className="min-w-0 flex-1 truncate">{row.label}</span> : null}
                <span className="ml-auto whitespace-nowrap font-semibold tabular-nums text-[var(--ink)]">{row.value}</span>
              </li>
            ))}
          </ul>
          {reading.note ? <p className="mt-1 border-t border-[var(--border)] pt-1 text-[11px] leading-snug text-[var(--muted-strong)]">{reading.note}</p> : null}
        </div>
      ) : null}
      <p className="sr-only" aria-live="polite">
        {reading && marks.keyed ? [reading.title, ...reading.rows.map((row) => (row.label ? `${row.label}: ${row.value}` : row.value)), reading.note].filter(Boolean).join(". ") : ""}
      </p>
    </div>
  );
}

/** The height a chart of marks is drawn at: the one it asks for, or more on an expanded card. */
export function useChartHeight(asked: number): number {
  return Math.floor(asked * useContext(ChartScale));
}

/** A short piece of a line, drawn the way the chart draws it. */
export function LineSwatch({ color, style = "solid", short = false }: { color: string; style?: LineStyle; short?: boolean }) {
  const long = short ? 10 : 18;
  return (
    <svg width={long} height={8} aria-hidden="true" className="shrink-0">
      <line x1={1} x2={long - 1} y1={4} y2={4} stroke={color} strokeWidth={2} strokeLinecap="round" strokeDasharray={style === "dashed" ? "4 3" : DASH[style]} />
    </svg>
  );
}

/** The points of a line as unbroken runs. A step longer than `gap` is a hole in the source, and so is a value that is not a number. */
function runs(days: number[], values: number[], gap: number): Array<{ days: number[]; values: number[] }> {
  const segments: Array<{ days: number[]; values: number[] }> = [];
  let current: { days: number[]; values: number[] } = { days: [], values: [] };
  let previous: number | null = null;
  for (let index = 0; index < days.length; index += 1) {
    const day = days[index] ?? 0;
    const value = values[index];
    if (value == null || !Number.isFinite(value)) continue;
    if (previous != null && day - previous > gap) {
      segments.push(current);
      current = { days: [], values: [] };
    }
    current.days.push(day);
    current.values.push(value);
    previous = day;
  }
  if (current.days.length > 0) segments.push(current);
  return segments;
}

interface BandRun {
  days: number[];
  lower: number[];
  upper: number[];
}

/** The unbroken runs of a band. A long one keeps every nth point: its two edges have to stay on the same days. */
function bandRuns(band: PlotBand, budget: number): BandRun[] {
  const out: BandRun[] = [];
  let current: BandRun = { days: [], lower: [], upper: [] };
  let previous: number | null = null;
  const step = Math.max(1, Math.ceil(band.days.length / budget));
  band.days.forEach((day, index) => {
    const low = band.lower[index];
    const high = band.upper[index];
    if (low == null || high == null || !Number.isFinite(low) || !Number.isFinite(high)) return;
    const breaks = previous != null && day - previous > band.gap;
    previous = day;
    if (breaks) {
      out.push(current);
      current = { days: [], lower: [], upper: [] };
    } else if (current.days.length > 0 && index % step !== 0 && index !== band.days.length - 1) return;
    current.days.push(day);
    current.lower.push(low);
    current.upper.push(high);
  });
  out.push(current);
  return out.filter((run) => run.days.length > 1);
}

/** Along the top edge and back along the bottom one. */
function bandPath(run: BandRun, x: (day: number) => number, y: (value: number) => number): string {
  const point = (day: number, value: number) => `${x(day).toFixed(1)},${y(value).toFixed(1)}`;
  const top = run.days.map((day, index) => point(day, run.upper[index] ?? 0));
  const bottom = run.days.map((day, index) => point(day, run.lower[index] ?? 0)).reverse();
  return `M${[...top, ...bottom].join("L")}Z`;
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

interface SparklineProps {
  days: number[];
  values: number[];
  color: string;
  height?: number;
  locale: Locale;
  frequency?: Frequency;
  suffix?: string;
  replay?: boolean;
}

/** The small line of a stat card. It has no axes, so its reading comes from pointing at it. */
export const Sparkline = memo(function Sparkline({ days, values, color, height = 40, locale, frequency = "D", suffix = "", replay = false }: SparklineProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const clip = useId();
  // Only what was published can be drawn or read.
  const points = useMemo(() => {
    const kept: { days: number[]; values: number[] } = { days: [], values: [] };
    days.forEach((day, index) => {
      const value = values[index];
      if (value == null || !Number.isFinite(value)) return;
      kept.days.push(day);
      kept.values.push(value);
    });
    return kept;
  }, [days, values]);
  const shape = useMemo(() => {
    if (width <= 0 || points.days.length < 2) return null;
    const from = points.days[0] ?? 0;
    const to = points.days[points.days.length - 1] ?? 1;
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (const value of points.values) {
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    const pad = 5;
    const x = (day: number) => pad + ((day - from) / Math.max(1, to - from)) * (width - pad * 2);
    const y = (value: number) => pad + (1 - (value - low) / (high - low || 1)) * (height - pad * 2);
    return { from, to, x, y, path: straight(decimate(points, 160), x, y), end: { day: to, value: points.values[points.values.length - 1] ?? 0 } };
  }, [points, width, height]);
  const reveal = useReveal(shape != null, `${points.days[0] ?? 0}|${points.days[points.days.length - 1] ?? 0}`, replay);
  return (
    <div ref={ref} className="relative w-full" style={{ height }} aria-hidden="true">
      {shape ? (
        <>
          <svg width={width} height={height} className="block">
            <defs>
              <clipPath id={clip}>
                <rect ref={reveal.clip} x={0} y={0} width={width} height={height} />
              </clipPath>
            </defs>
            <g clipPath={`url(#${clip})`}>
              <path d={`${shape.path}L${shape.x(shape.to).toFixed(1)},${height}L${shape.x(shape.from).toFixed(1)},${height}Z`} fill={color} opacity={0.08} />
              <path d={shape.path} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
            </g>
            <g ref={reveal.tail}>
              <circle cx={shape.x(shape.end.day)} cy={shape.y(shape.end.value)} r={2.75} fill="var(--panel)" stroke={color} strokeWidth={1.75} />
            </g>
          </svg>
          <SparkHover points={points} shape={shape} width={width} height={height} color={color} locale={locale} frequency={frequency} suffix={suffix} />
        </>
      ) : null}
    </div>
  );
});

function SparkHover({
  points,
  shape,
  width,
  height,
  color,
  locale,
  frequency,
  suffix,
}: {
  points: { days: number[]; values: number[] };
  shape: { from: number; to: number; x: (day: number) => number; y: (value: number) => number };
  width: number;
  height: number;
  color: string;
  locale: Locale;
  frequency: Frequency;
  suffix: string;
}) {
  const [index, setIndex] = useState(-1);
  function onMove(event: React.PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const left = shape.x(shape.from);
    const ratio = (event.clientX - box.left - left) / Math.max(1, shape.x(shape.to) - left);
    setIndex(nearest(points.days, shape.from + Math.max(0, Math.min(1, ratio)) * (shape.to - shape.from)));
  }
  const day = points.days[index];
  const value = points.values[index];
  const read = day != null && value != null;
  // The reading stays inside the card: half of its usual width on each side.
  const half = Math.min(72, width / 2);
  return (
    <>
      <svg
        width={width}
        height={height}
        className="absolute inset-0 block"
        style={{ touchAction: "pan-y" }}
        onPointerMove={onMove}
        onPointerDown={onMove}
        onPointerLeave={() => setIndex(-1)}
        onPointerCancel={() => setIndex(-1)}
      >
        <rect width={width} height={height} fill="transparent" />
        {read ? (
          <g pointerEvents="none">
            <line x1={shape.x(day)} x2={shape.x(day)} y1={0} y2={height} stroke="var(--muted)" strokeWidth={1} />
            <circle cx={shape.x(day)} cy={shape.y(value)} r={3.5} fill={color} stroke="var(--panel)" strokeWidth={1.5} />
          </g>
        ) : null}
      </svg>
      {read ? (
        <p
          // Under the line, over the name of the publisher. Above it are the card's own figures.
          className="pointer-events-none absolute top-full z-10 -translate-x-1/2 whitespace-nowrap rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2 py-1 text-[11px] leading-none text-[var(--muted-strong)] shadow-md"
          style={{ left: Math.max(half, Math.min(width - half, shape.x(day))) }}
        >
          {formatDay(day, locale, frequency)}{" "}
          <span className="font-semibold tabular-nums text-[var(--ink)]">
            {formatNumber(value, locale)}
            {suffix}
          </span>
        </p>
      ) : null}
    </>
  );
}
