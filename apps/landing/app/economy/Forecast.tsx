import { X, ZoomIn } from "lucide-react";
import {
  FORECAST_METHODS,
  MAX_FORECAST,
  WIDGET_PERIODS,
  dayNumber,
  forecastSeries,
  widgetRange,
  type ForecastFailure,
  type ForecastMethod,
  type ForecastResult,
  type ForecastSpec,
  type Frequency,
  type Points,
  type WidgetPeriod,
  type WidgetSpec,
} from "@ciutatis/economy";
import { LineSwatch, type PlotEdge, type PlotFan } from "./Chart";
import { Pills, type LegendItem } from "./Controls";
import { cardDigits, formatDay, formatEdge, formatNumber, formatValue, isoDay, yearlyHistory, type BuiltSeries, type Copy, type PanelContext } from "./lib";

/**
 * The forecast of a chart's first series. The engine is `forecastSeries` in
 * the package. This file decides what of it is drawn and which words go under
 * it. Like the bands, it is a reading made for the screen: the table view and
 * the download never see it.
 */

export const FORECAST_KEY = "forecast";

/** The lengths offered for each calendar, in its own periods. */
const HORIZONS: Record<Frequency, number[]> = { D: [5, 20, 60, 120], M: [3, 6, 12, 24], Q: [2, 4, 8], S: [1, 2, 4], A: [1, 3, 5] };
const DEFAULT_HORIZON: Record<Frequency, number> = { D: 20, M: 12, Q: 4, S: 2, A: 3 };
const LEVELS: Array<ForecastSpec["level"]> = [80, 95];

export function defaultForecast(frequency: Frequency): ForecastSpec {
  return { method: "auto", horizon: DEFAULT_HORIZON[frequency], level: 80 };
}

/** The dates a chart takes with its first forecast. A few weeks past years of daily data would be a sliver, so a daily chart without dates of its own gets shorter ones. */
export function forecastPeriod(frequency: Frequency, period: WidgetPeriod | undefined): WidgetPeriod | undefined {
  return period ?? (frequency === "D" ? "6m" : undefined);
}

/** Under this share of the axis a forecast is a sliver, and its card offers to zoom in. */
const SLIVER = 0.12;
/** The share it takes after that. */
const ROOM = 0.2;

/** How much of the axis the forecast takes on a chart of these dates. */
export function forecastShare({ startDay, days }: Pick<PlotFan, "startDay" | "days">, fromDay: number, toDay: number): number {
  const end = days.at(-1) ?? startDay;
  return (end - startDay) / Math.max(1, Math.max(end, toDay) - fromDay);
}

/**
 * The dates that make a forecast readable, or null when it already is. A length
 * is better than two dates, because it moves on with the data: the longest one
 * that gives the forecast about a fifth of the axis and not half of it. Without
 * one, the chart starts four times the length of the forecast before it.
 */
export function forecastZoom(fan: Pick<PlotFan, "startDay" | "days">, fromDay: number, toDay: number, range: PanelContext["range"]): WidgetPeriod | null {
  if (forecastShare(fan, fromDay, toDay) >= SLIVER) return null;
  for (const period of [...WIDGET_PERIODS].reverse()) {
    const dates = widgetRange(period, range);
    // A chart that ends before the last datum has no forecast to show.
    if (dayNumber(dates.to) < fan.startDay) continue;
    const share = forecastShare(fan, dayNumber(dates.from), dayNumber(dates.to));
    if (share >= ROOM * 0.9 && share <= ROOM * 2) return period;
  }
  const end = fan.days.at(-1) ?? fan.startDay;
  const long = end - fan.startDay;
  return { from: isoDay(fan.startDay - Math.round(long * (1 / ROOM - 1))), to: isoDay(Math.min(end, toDay)) };
}

const cache = new WeakMap<Points, Map<string, ForecastResult | ForecastFailure>>();

/** Fitting and testing every method takes some milliseconds, so each request is answered once. A history is the same object while the data is. */
function forecastOf(points: Points, frequency: Frequency, { method, horizon, level }: ForecastSpec): ForecastResult | ForecastFailure {
  let known = cache.get(points);
  if (!known) {
    known = new Map();
    cache.set(points, known);
  }
  const key = `${frequency}|${method}|${horizon}|${level}`;
  let made = known.get(key);
  if (!made) {
    made = forecastSeries(points, frequency, { method, horizon, level });
    known.set(key, made);
  }
  return made;
}

/** A band is weak when it held this many points less than it aims to. */
const WEAK = 15;
const isWeak = (made: ForecastResult) => made.score.coverage != null && made.score.coverage < made.level - WEAK;

export interface ForecastPlot {
  made: ForecastResult | ForecastFailure;
  /** What is drawn. Null when there is no forecast, or when the chart ends before the last datum. */
  fan: PlotFan | null;
  edges: PlotEdge[];
  legend: LegendItem;
  /** Decimals of every figure of the card. */
  digits?: number;
  write: (value: number) => string;
  /** The last datum, when the chart ends before it. */
  outside: number | null;
  /** An edge of the band is below zero and no value of the history is. */
  negative: boolean;
  /** Coverage of the band on the year-over-year change, when the band is weak here and is not there. */
  yearly: number | null;
}

export function forecastPlot(
  item: BuiltSeries,
  spec: ForecastSpec,
  transform: WidgetSpec["transform"],
  toDay: number,
  context: Pick<PanelContext, "t" | "locale" | "index" | "today">,
  /** The decimals of the card, when its bands already set them. */
  cardWide?: number,
): ForecastPlot | null {
  const { history } = item;
  if (!history) return null;
  const { t, locale } = context;
  const made = forecastOf(history.points, item.frequency, spec);
  const plot: ForecastPlot = {
    made,
    fan: null,
    edges: [],
    legend: { key: FORECAST_KEY, label: t.forecast.mark, color: item.color, style: "dashed" },
    write: (value) => `${formatNumber(value, locale)}${item.unit.suffix}`,
    outside: null,
    negative: false,
    yearly: null,
  };
  if (!made.ok) return plot;

  // Base 100 and a running total are the same forecast in another scale.
  const { scale, shift } = history;
  const place = (values: number[]) => (scale === 1 && shift === 0 ? values : values.map((value) => value * scale + shift));
  const values = place(made.mean);
  const [lower, upper] = scale < 0 ? [place(made.upper), place(made.lower)] : [place(made.lower), place(made.upper)];
  const last = made.horizon - 1;
  const low = lower[last] ?? Number.NaN;
  const high = upper[last] ?? Number.NaN;
  const middle = values[last] ?? Number.NaN;
  const digits = cardWide ?? cardDigits(item.points.values, (high - low) / 4);
  plot.digits = digits;
  plot.write = (value) => `${formatValue(value, locale, digits)}${item.unit.suffix}`;

  // A change can be negative whatever its past. A level that never was has no reason to be.
  plot.negative = (transform === "level" || transform === "index") && scale > 0 && made.lower.some((value) => value < 0) && history.points.values.every((value) => value >= 0);
  if (transform === "level" && item.unit.suffix !== "%" && isWeak(made)) {
    const points = yearlyHistory(context, item);
    const yearly = points ? forecastOf(points, item.frequency, spec) : null;
    if (yearly?.ok && yearly.score.coverage != null && !isWeak(yearly)) plot.yearly = yearly.score.coverage;
  }
  if (made.to > toDay) {
    plot.outside = made.to;
    return plot;
  }
  // The series ends before the dates drawn: there is no line for the forecast to follow, and the card already says it has no data here.
  if (item.points.days.length === 0) return plot;

  const startValue = (history.points.values.at(-1) ?? Number.NaN) * scale + shift;
  plot.fan = {
    key: FORECAST_KEY,
    label: t.forecast.mark,
    interval: t.forecast.interval(made.level),
    color: item.color,
    startDay: made.to,
    startValue,
    days: made.days,
    values,
    lower,
    upper,
  };
  const day = made.days[last];
  const brief = (value: number) => `${formatEdge(value, locale, digits)}${item.unit.suffix}`;
  // The central value first: with no room for the three, it is the one that stays.
  plot.edges = [
    { key: `${FORECAST_KEY}-center`, value: middle, text: brief(middle), color: item.color, tone: "var(--ink)", ahead: "center", day },
    { key: `${FORECAST_KEY}-upper`, value: high, text: brief(high), color: item.color, tone: "var(--muted-strong)", ahead: "edge", day },
    { key: `${FORECAST_KEY}-lower`, value: low, text: brief(low), color: item.color, tone: "var(--muted-strong)", ahead: "edge", day },
  ];
  return plot;
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Horizon, method and level. The card and the builder use the same ones. */
export function ForecastControls({
  value,
  frequency,
  made,
  context,
  onChange,
}: {
  value: ForecastSpec;
  frequency: Frequency;
  /** The forecast these choices gave, when there is one. It says which methods and lengths the history allows. */
  made: ForecastResult | ForecastFailure | null;
  context: PanelContext;
  onChange: (value: ForecastSpec) => void;
}) {
  const { t } = context;
  const cap = made?.ok ? Math.min(MAX_FORECAST, Math.floor(made.n / 3)) : MAX_FORECAST;
  const allowed = made?.ok ? new Set<ForecastMethod>(["auto", value.method, ...made.candidates.map((item) => item.method)]) : null;
  // A length asked for in the chat may not be one of these. It is offered too, so what is on always shows.
  const horizons = [...new Set([...HORIZONS[frequency].filter((item) => item <= cap), value.horizon])].sort((a, b) => a - b);
  return (
    <>
      <Pills
        label={t.forecast.horizon[frequency]}
        options={horizons.map((item) => ({ value: String(item), label: String(item) }))}
        value={String(value.horizon)}
        onPick={(next) => Number(next) !== value.horizon && onChange({ ...value, horizon: Number(next) })}
      />
      <Pills
        label={t.forecast.level}
        options={LEVELS.map((item) => ({ value: String(item), label: `${item}%`, hint: t.forecast.band(item) }))}
        value={String(value.level)}
        onPick={(next) => Number(next) !== value.level && onChange({ ...value, level: next === "95" ? 95 : 80 })}
      />
      <label className="flex min-w-0 max-w-full items-center gap-1.5 text-[11px] text-[var(--muted)]">
        {t.forecast.method}
        {/* Eight names do not fit in a row of pills, so this one opens. */}
        <select
          value={value.method}
          onChange={(event) => onChange({ ...value, method: event.target.value as ForecastMethod })}
          className="h-6 min-w-0 max-w-full truncate rounded-full border border-[var(--ink)] bg-[var(--panel)] pl-2 pr-1 text-[11px] font-semibold text-[var(--ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {FORECAST_METHODS.map((item) => (
            <option key={item} value={item} disabled={allowed != null && !allowed.has(item)}>
              {capital(t.forecast.methods[item])}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

/** The choices of the forecast on its card. Each one is written to the widget, so undo and a shared link keep it. */
export function ForecastBar({
  widget,
  spec,
  item,
  made,
  zoom,
  context,
}: {
  widget: WidgetSpec;
  spec: ForecastSpec;
  item: BuiltSeries;
  made: ForecastResult | ForecastFailure;
  /** Dates on which the forecast can be read, when on the ones drawn it cannot. */
  zoom: WidgetPeriod | null;
  context: PanelContext;
}) {
  const { t, dispatch } = context;
  const update = (forecast: ForecastSpec | undefined) => dispatch({ type: "updateWidget", id: widget.id, patch: { forecast } });
  return (
    <div role="group" aria-label={t.forecast.mark} className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
      <span className="flex items-center gap-1 text-[11px] font-semibold text-[var(--ink)]">
        <LineSwatch color={item.color} style="dashed" />
        <span className="ml-0.5">{t.forecast.mark}</span>
        <button
          type="button"
          aria-label={t.forecast.remove}
          title={t.forecast.remove}
          onClick={() => update(undefined)}
          className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[var(--muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <X className="h-3 w-3" />
        </button>
      </span>
      <ForecastControls value={spec} frequency={item.frequency} made={made} context={context} onChange={update} />
      {zoom ? (
        <button
          type="button"
          title={t.forecast.zoomHint}
          onClick={() => dispatch({ type: "updateWidget", id: widget.id, patch: { period: zoom } })}
          className="flex h-6 items-center gap-1 whitespace-nowrap rounded-full bg-[var(--ink)] px-2.5 text-[11px] font-semibold text-[var(--panel)] transition-opacity hover:opacity-85 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <ZoomIn className="h-3 w-3" />
          {t.forecast.zoom}
        </button>
      ) : null}
    </div>
  );
}

/** How it was made. "The smallest error" is only true of a method that won the tests. */
function methodLine(made: ForecastResult, frequency: Frequency, t: Copy, locale: PanelContext["locale"]): string {
  const words = t.forecast;
  const parts = [words.methods[made.method], formatNumber(made.n, locale, 0), formatDay(made.from, locale, frequency), formatDay(made.to, locale, frequency)] as const;
  if (!made.auto) return words.usedAsked(...parts);
  return made.score.beatsNaive ? words.usedBest(...parts) : words.used(...parts);
}

/** How it did on the dates it was tested from, or that it was not. */
function scoreLine({ score, auto, method }: ForecastResult, t: Copy, locale: PanelContext["locale"]): string {
  const words = t.forecast;
  // The engine gives no warning here, so this goes before anything a warning says.
  if (score.origins === 0) return words.untested;
  const base = words.base[score.baseline];
  const coverage = formatNumber(score.coverage ?? Number.NaN, locale, 0);
  // The baseline does not beat itself, and that is no fault of it.
  if (!auto && method === score.baseline) return words.yardstick(score.origins, base, coverage);
  if (score.beatsNaive && score.relative != null) return words.beats(score.origins, formatNumber(100 * (1 - score.relative), locale, 0), base, coverage);
  return auto ? words.noneBeats(score.origins, base, coverage) : words.askedLoses(score.origins, base, coverage);
}

/** The words that go with a forecast, wherever it is drawn: that it is not data, how it was made and how far to trust it. */
export function forecastText(plot: ForecastPlot, frequency: Frequency, context: Pick<PanelContext, "t" | "locale" | "today">): { method: string; score: string; cautions: string[] } | null {
  const { made } = plot;
  if (!made.ok) return null;
  const { t, locale } = context;
  const words = t.forecast;
  const cautions: string[] = [];
  if ((made.days.at(-1) ?? 0) < dayNumber(context.today)) cautions.push(words.past(formatDay(made.to, locale, frequency)));
  if (made.warnings.includes("horizon-capped")) cautions.push(words.capped(made.horizon));
  if (made.warnings.includes("wide-interval")) cautions.push(words.wide);
  if (made.warnings.includes("level-shift")) cautions.push(words.shift);
  if (plot.negative) cautions.push(words.negative);
  return { method: `${methodLine(made, frequency, t, locale)} ${words.band(made.level)}`, score: scoreLine(made, t, locale), cautions };
}

export function ForecastCaption({
  plot,
  item,
  widget,
  noTrend,
  context,
  readOnly,
}: {
  plot: ForecastPlot;
  item: BuiltSeries;
  widget: WidgetSpec;
  /** The chart also asks for the trend line of this series, which gives way to the forecast. */
  noTrend: boolean;
  context: PanelContext;
  readOnly: boolean;
}) {
  const { t, locale, dispatch, extent, range } = context;
  const { made, fan } = plot;
  const update = (patch: Partial<Omit<WidgetSpec, "id">>) => dispatch({ type: "updateWidget", id: widget.id, patch });
  const box = "mt-1.5 space-y-1 text-[11px] leading-snug text-[var(--muted-strong)]";
  const action = "font-medium text-[var(--ink)] underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--ink)]";
  if (!made.ok) return <p className={box}>{t.forecast.failures[made.reason]}</p>;
  if (plot.outside != null) {
    const { from } = widgetRange(widget.period, range);
    return (
      <p className={box}>
        {t.forecast.outside(formatDay(plot.outside, locale, item.frequency))}{" "}
        {readOnly ? null : (
          <button type="button" className={action} onClick={() => update({ period: { from, to: extent.to } })}>
            {t.forecast.outsideShow}
          </button>
        )}
      </p>
    );
  }
  const text = forecastText(plot, item.frequency, context);
  if (!text || !fan) return <p className={box}>{t.forecast.noLine}</p>;
  const last = fan.days.length - 1;
  return (
    <div className={box}>
      <p className="font-semibold text-[var(--ink)]">{t.forecast.label}</p>
      <p className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
        <span>{formatDay(fan.days[last] ?? 0, locale, item.frequency)}</span>
        <span aria-hidden="true">·</span>
        <span className="text-sm font-semibold text-[var(--ink)]">{plot.write(fan.values[last] ?? Number.NaN)}</span>
        <span aria-hidden="true">·</span>
        <span>
          {fan.interval}: {plot.write(fan.lower[last] ?? Number.NaN)} – {plot.write(fan.upper[last] ?? Number.NaN)}
        </span>
      </p>
      <p>{text.score}</p>
      {text.cautions.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {plot.yearly != null ? (
        <p>
          {t.forecast.yearly(formatNumber(plot.yearly, locale, 0))}{" "}
          {readOnly ? null : (
            <button type="button" className={action} onClick={() => update({ transform: "yoy" })}>
              {t.forecast.yearlyShow}
            </button>
          )}
        </p>
      ) : null}
      <p className="text-[var(--muted)]">{text.method}</p>
      {noTrend ? <p className="text-[var(--muted)]">{t.forecast.noTrend}</p> : null}
    </div>
  );
}
