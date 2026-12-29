import { useEffect, useMemo, useState } from "react";
import {
  AUCTION_ADJUSTMENTS,
  AUCTION_RESULT_KINDS,
  auctionCalendarSummary,
  auctionDemand,
  cutAnnualRate,
  cutDays,
  filterAuctionCuts,
  maturityCalendar,
  maturityCalendarPeak,
  readAuctionResults,
  type AuctionAdjustmentFilter,
  type AuctionCalendarSummary,
  type AuctionCut,
  type AuctionCurrencyFilter,
  type AuctionDemand,
  type AuctionResultKind,
  type MaturityCalendarRow,
  type PaymentCurrency,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { Note, Stat } from "./Analytics";
import { MarkFrame, TimeChart, nearestMark, useChartHeight, useMarks, useWidth, type MarkReading, type PlotSeries } from "./Chart";
import { PALETTE, dayNumber, formatCompact, formatDay, formatNumber, niceTicks, seriesColor, timeTicks, type PanelContext } from "./lib";

// ── The result communiqué of each auction: how much was bid, and the rate each instrument cut at ────────────

let resultsFile: Promise<AuctionCut[]> | null = null;

/** Its own chunk, like the placements: only a widget open on one of these views downloads it. */
function loadResults(): Promise<AuctionCut[]> {
  resultsFile ??= import("@ciutatis/economy/auction-results.json").then((mod) => {
    const file = mod as { default?: unknown };
    return readAuctionResults(file.default ?? mod);
  });
  return resultsFile;
}

/** Each kind keeps its color whatever the filter leaves: the color follows the kind, not its rank. */
function kindColor(kind: AuctionResultKind): string {
  return seriesColor(AUCTION_RESULT_KINDS.indexOf(kind));
}

interface Point<T> {
  key: string;
  x: number;
  y: number;
  color: string;
  /** Written next to the dot: only where the dots are few. */
  tag?: string;
  item: T;
}

/** Dots on two numeric axes, the nearest one read under the pointer. One axis each way, nothing stacked. */
function Scatter<T>({
  points,
  from,
  to,
  ticksX,
  formatY,
  rule,
  asked,
  label,
  hint,
  selected,
  describe,
  onPick,
}: {
  points: Array<Point<T>>;
  from: number;
  to: number;
  ticksX: (from: number, to: number, count: number) => Array<{ value: number; label: string }>;
  formatY: (value: number) => string;
  /** A horizontal reference, such as a cover of 1. */
  rule?: number;
  /** The height on a card of normal size. An expanded card can give it more. */
  asked: number;
  label: string;
  hint: string;
  /** The key of the dot that was picked, which stays marked. */
  selected?: string | null;
  /** What the reading of a dot says. */
  describe: (item: T) => Pick<MarkReading, "title" | "rows" | "note">;
  /** A press on a dot, or Enter on the one being read. */
  onPick?: (point: Point<T>) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const height = useChartHeight(asked);
  const pick = (index: number) => {
    const point = points[index];
    if (point) onPick?.(point);
  };
  const marks = useMarks(points.length, { onPick: onPick ? pick : undefined });
  const hover = marks.index;
  const margin = { left: width < 300 ? 38 : 46, right: 14, top: 10, bottom: 22 };
  const plotWidth = Math.max(10, width - margin.left - margin.right);
  const plotHeight = height - margin.top - margin.bottom;
  const span = Math.max(1, to - from);
  const scale = useMemo(() => {
    let low = rule ?? Number.POSITIVE_INFINITY;
    let high = rule ?? Number.NEGATIVE_INFINITY;
    for (const point of points) {
      low = Math.min(low, point.y);
      high = Math.max(high, point.y);
    }
    if (!Number.isFinite(low)) return { ticks: [0, 1], low: 0, high: 1 };
    const ticks = niceTicks(Math.min(low, 0), high, height > 400 ? 6 : 4);
    return { ticks, low: ticks[0] ?? 0, high: ticks[ticks.length - 1] ?? 1 };
  }, [points, rule, height]);
  const x = (value: number) => margin.left + ((value - from) / span) * plotWidth;
  const y = (value: number) => margin.top + (1 - (value - scale.low) / (scale.high - scale.low || 1)) * plotHeight;
  const ticks = ticksX(from, to, Math.max(2, Math.floor(plotWidth / 68)));
  const tagged = points.length <= 14;

  const spot = (point: Point<T>) => ({ x: x(point.x), y: y(point.y) });
  const nearest = (event: React.PointerEvent<SVGRectElement>) => nearestMark(event, margin.left, margin.top, points.length, (index) => spot(points[index] as Point<T>));
  const read = hover != null ? points[hover] : undefined;
  const reading: MarkReading | null = read && width > 0 ? { ...spot(read), ...describe(read.item) } : null;

  return (
    <MarkFrame ref={ref} marks={marks} reading={reading} label={label} hint={hint} width={width} height={height} asked={asked}>
      {width > 0 ? (
        <svg width={width} height={height} aria-hidden="true" className="block select-none">
          {scale.ticks.map((tick) => (
            <g key={tick}>
              <line x1={margin.left} x2={margin.left + plotWidth} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "var(--border-strong)" : "var(--border)"} />
              <text x={margin.left - 6} y={y(tick) + 3} textAnchor="end" fontSize={10} fill="var(--muted)" className="tabular-nums">
                {formatY(tick)}
              </text>
            </g>
          ))}
          {rule != null ? <line x1={margin.left} x2={margin.left + plotWidth} y1={y(rule)} y2={y(rule)} stroke="var(--muted)" strokeDasharray="4 3" /> : null}
          {ticks.map((tick) => {
            // A tick at either end would hang half its label past the edge: it is held inside instead.
            const half = (tick.label.length * 5.6) / 2;
            const at = x(tick.value);
            const anchor = at + half > width - 1 ? "end" : at - half < 1 ? "start" : "middle";
            return (
              <text key={tick.value} x={anchor === "end" ? width - 1 : anchor === "start" ? 1 : at} y={height - 6} textAnchor={anchor} fontSize={10} fill="var(--muted)">
                {tick.label}
              </text>
            );
          })}
          {points.map((point, position) => {
            const lit = position === hover || point.key === selected;
            // A name that would run past the right edge ("LETRA 20-06-22" near the longest term) goes to the left of its dot.
            const flip = point.tag != null && x(point.x) + 7 + point.tag.length * 6 > width - 2;
            return (
              <g key={point.key}>
                <circle
                  cx={x(point.x)}
                  cy={y(point.y)}
                  r={lit ? 5.5 : 4}
                  fill={point.color}
                  fillOpacity={lit ? 1 : 0.65}
                  stroke={point.key === selected ? "var(--ink)" : "var(--panel)"}
                  strokeWidth={point.key === selected ? 1.5 : 2}
                />
                {tagged && point.tag ? (
                  <text x={x(point.x) + (flip ? -7 : 7)} y={y(point.y) + 3} textAnchor={flip ? "end" : "start"} fontSize={10} fill="var(--muted-strong)">
                    {point.tag}
                  </text>
                ) : null}
              </g>
            );
          })}
          <rect
            x={margin.left}
            y={margin.top}
            width={plotWidth}
            height={plotHeight}
            fill="transparent"
            className={onPick ? "cursor-pointer" : undefined}
            onPointerMove={(event) => marks.point(nearest(event))}
            onPointerDown={(event) => {
              const found = nearest(event);
              marks.point(found);
              if (found != null) pick(found);
            }}
            onPointerLeave={marks.leave}
          />
        </svg>
      ) : null}
    </MarkFrame>
  );
}

function dateTicks(locale: Locale) {
  return (from: number, to: number, count: number) => timeTicks(from, to, count, locale).map((tick) => ({ value: tick.day, label: tick.label }));
}

function numberTicks(locale: Locale, unit: string) {
  return (from: number, to: number, count: number) =>
    niceTicks(from, to, Math.min(count, 6))
      .filter((value) => value >= from && value <= to)
      .map((value) => ({ value, label: `${formatNumber(value, locale, 0)}${unit}` }));
}

function Legend({ items }: { items: Array<{ key: string; label: string; color: string }> }) {
  return (
    <ul className="mb-1 mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--muted-strong)]">
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: item.color }} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

const FOCUS = "focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1";

function monthLabel(month: string, locale: Locale): string {
  const [year, mm] = month.split("-");
  const date = new Date(Date.UTC(Number(year), Number(mm) - 1, 1));
  return new Intl.DateTimeFormat(locale === "es" ? "es-AR" : "en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

function SummaryStats({
  summary,
  currency,
  locale,
  r,
}: {
  summary: AuctionCalendarSummary;
  currency: "ARS" | "USD";
  locale: Locale;
  r: PanelContext["t"]["auctions"]["results"];
}) {
  const pct = (value: number) => `${formatNumber(value, locale, 1)}%`;
  return (
    <dl className="flex flex-wrap gap-1.5">
      <Stat label={r.auctions} value={formatNumber(summary.count, locale, 0)} />
      <Stat
        label={r.awardedAmount}
        value={summary.awarded == null ? "—" : formatCompact(summary.awarded, locale)}
        hint={r.faceValue(currency)}
      />
      <Stat
        label={r.effectiveRate}
        value={summary.effectiveRate == null ? "—" : pct(summary.effectiveRate * 100)}
        hint={r.rateHint}
      />
      <Stat
        label={r.rolloverRatio}
        value={summary.rollover == null ? "—" : `${formatNumber(summary.rollover * 100, locale, 0)}%`}
        hint={r.rolloverHint}
      />
    </dl>
  );
}

function CalendarTable({
  rows,
  locale,
  r,
  aCurrency,
}: {
  rows: MaturityCalendarRow[];
  locale: Locale;
  r: PanelContext["t"]["auctions"]["results"];
  aCurrency: string;
}) {
  const peak = maturityCalendarPeak(rows);
  return (
    <div className="mt-2 overflow-x-auto rounded border border-[var(--border)]">
      <table className="w-full min-w-[28rem] text-left text-[11px]">
        <caption className="absolute h-px w-px overflow-hidden whitespace-nowrap border-0 p-0 [clip:rect(0,0,0,0)]">{r.calendarTitle}</caption>
        <thead className="bg-[var(--panel-strong)] text-[var(--muted-strong)]">
          <tr>
            <th scope="col" className="px-2 py-1 font-medium">
              {r.month}
            </th>
            <th scope="col" className="px-2 py-1 font-medium">
              {aCurrency}
            </th>
            <th scope="col" className="px-2 py-1 font-medium">
              {r.adjustmentCol}
            </th>
            <th scope="col" className="px-2 py-1 text-right font-medium">
              {r.amountDue}
            </th>
            <th scope="col" className="px-2 py-1 text-right font-medium">
              {r.instrumentsDue}
            </th>
            <th scope="col" className="px-2 py-1 font-medium">
              <span className="absolute h-px w-px overflow-hidden whitespace-nowrap border-0 p-0 [clip:rect(0,0,0,0)]">{r.calendarTitle}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const width = peak > 0 && row.amount != null ? Math.max(4, (row.amount / peak) * 100) : 0;
            return (
              <tr key={`${row.month}|${row.currency}|${row.adjustment}`} className="border-t border-[var(--border)]">
                <td className="whitespace-nowrap px-2 py-1 tabular-nums text-[var(--ink)]">{monthLabel(row.month, locale)}</td>
                <td className="px-2 py-1 text-[var(--muted-strong)]">{row.currency}</td>
                <td className="px-2 py-1 text-[var(--muted-strong)]">{r.adjustments[row.adjustment] ?? row.adjustment}</td>
                <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">
                  {row.amount == null ? "—" : formatCompact(row.amount, locale)}
                  {row.withoutAmount > 0 ? <span className="block text-[10px] text-[var(--muted)]">{r.missingAmount}</span> : null}
                </td>
                <td className="px-2 py-1 text-right tabular-nums text-[var(--muted-strong)]">{formatNumber(row.instruments, locale, 0)}</td>
                <td className="w-24 px-2 py-1">
                  <span className="block h-2 rounded bg-[var(--panel-strong)]" aria-hidden="true">
                    <span className="block h-2 rounded bg-[var(--accent)]" style={{ width: `${width}%` }} />
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function FilterBar({
  currencyFilter,
  adjustment,
  onCurrency,
  onAdjustment,
  onClear,
  dirty,
  a,
  r,
}: {
  currencyFilter: AuctionCurrencyFilter;
  adjustment: AuctionAdjustmentFilter;
  onCurrency: (value: AuctionCurrencyFilter) => void;
  onAdjustment: (value: AuctionAdjustmentFilter) => void;
  onClear: () => void;
  dirty: boolean;
  a: PanelContext["t"]["auctions"];
  r: PanelContext["t"]["auctions"]["results"];
}) {
  return (
    <div role="group" aria-label={r.filters} className="mb-2 flex flex-wrap items-end gap-2">
      <label className="flex flex-col gap-0.5 text-[11px] text-[var(--muted-strong)]">
        {a.currency}
        <select
          value={currencyFilter}
          onChange={(event) => onCurrency(event.target.value as AuctionCurrencyFilter)}
          className={`rounded border border-[var(--border-strong)] bg-[var(--panel)] px-1.5 py-1 text-[11px] text-[var(--ink)] ${FOCUS}`}
        >
          <option value="ALL">{r.currencyAll}</option>
          <option value="ARS">{a.pesos}</option>
          <option value="USD">{a.dollars}</option>
        </select>
      </label>
      <label className="flex flex-col gap-0.5 text-[11px] text-[var(--muted-strong)]">
        {r.adjustment}
        <select
          value={adjustment}
          onChange={(event) => onAdjustment(event.target.value as AuctionAdjustmentFilter)}
          className={`rounded border border-[var(--border-strong)] bg-[var(--panel)] px-1.5 py-1 text-[11px] text-[var(--ink)] ${FOCUS}`}
        >
          <option value="ALL">{r.adjustments.all}</option>
          {AUCTION_ADJUSTMENTS.map((item) => (
            <option key={item} value={item}>
              {r.adjustments[item] ?? item}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        onClick={onClear}
        disabled={!dirty}
        className={`rounded border border-[var(--border-strong)] bg-[var(--panel-strong)] px-2 py-1 text-[11px] font-medium text-[var(--ink)] disabled:opacity-50 ${FOCUS}`}
      >
        {r.clearFilters}
      </button>
    </div>
  );
}

function CalendarSection({
  summaries,
  calendar,
  currencyFilter,
  locale,
  r,
  aCurrency,
}: {
  summaries: Partial<Record<"ARS" | "USD", AuctionCalendarSummary>>;
  calendar: { rows: MaturityCalendarRow[]; withoutMaturity: number };
  currencyFilter: AuctionCurrencyFilter;
  locale: Locale;
  r: PanelContext["t"]["auctions"]["results"];
  aCurrency: string;
}) {
  const blocks: Array<"ARS" | "USD"> = currencyFilter === "ALL" ? ["ARS", "USD"] : [currencyFilter];
  return (
    <div className="mt-3">
      {currencyFilter === "ALL" ? <p className="mb-1 text-[11px] text-[var(--muted)]">{r.mixedCurrency}</p> : null}
      {blocks.map((item) => {
        const summary = summaries[item];
        if (!summary) return null;
        return (
          <div key={item} className="mt-2">
            {currencyFilter === "ALL" ? <p className="mb-1 text-[11px] font-medium text-[var(--ink)]">{item}</p> : null}
            <SummaryStats summary={summary} currency={item} locale={locale} r={r} />
            {summary.withoutAwarded > 0 ? <p className="mt-1 text-[11px] text-[var(--muted)]">{r.missingAwarded(summary.withoutAwarded)}</p> : null}
            {summary.withoutRate > 0 ? <p className="mt-0.5 text-[11px] text-[var(--muted)]">{r.missingRate(summary.withoutRate)}</p> : null}
            {summary.rollover == null ? <p className="mt-0.5 text-[11px] text-[var(--muted)]">{r.noRollover}</p> : null}
          </div>
        );
      })}
      <p className="mt-3 text-[11px] text-[var(--muted)]">{r.calendarTitle}</p>
      {calendar.rows.length === 0 ? <Note>{r.calendarEmpty}</Note> : <CalendarTable rows={calendar.rows} locale={locale} r={r} aCurrency={aCurrency} />}
      {calendar.withoutMaturity > 0 ? <p className="mt-1 text-[11px] text-[var(--muted)]">{r.missingMaturity(calendar.withoutMaturity)}</p> : null}
      <p className="mt-1 text-[11px] leading-snug text-[var(--muted)]">{r.calendarNote}</p>
      <p className="mt-1 text-[11px] leading-snug text-[var(--muted)]">{r.sourceCalendar}</p>
    </div>
  );
}

export function AuctionResultsView({
  view,
  currency,
  context,
  tall,
}: {
  view: "demand" | "cuts" | "calendar";
  currency: PaymentCurrency;
  context: PanelContext;
  tall: boolean;
}) {
  const { t, locale, range } = context;
  const r = t.auctions.results;
  const a = t.auctions;
  const [cuts, setCuts] = useState<AuctionCut[] | null>(null);
  const [failed, setFailed] = useState(false);
  // The dot that was pressed. Its line stays under the chart, because the reading over the chart cannot hold a link.
  const [kept, setKept] = useState<{ key: string; cut: AuctionCut } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [currencyFilter, setCurrencyFilter] = useState<AuctionCurrencyFilter>(currency);
  const [adjustment, setAdjustment] = useState<AuctionAdjustmentFilter>("ALL");
  const [seed, setSeed] = useState<PaymentCurrency>(currency);
  if (seed !== currency) {
    setSeed(currency);
    setCurrencyFilter(currency);
  }

  useEffect(() => {
    let cancelled = false;
    loadResults().then(
      (loaded) => {
        if (!cancelled) setCuts(loaded);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const toDay = dayNumber(range.to);
  const chartCurrency: PaymentCurrency | null = currencyFilter === "ALL" ? null : currencyFilter;
  const scoped = useMemo(
    () =>
      filterAuctionCuts(cuts ?? [], {
        currency: chartCurrency ?? currency,
        adjustment,
        from: range.from,
        to: range.to,
      }),
    [cuts, chartCurrency, currency, adjustment, range.from, range.to],
  );
  const calendarFilter = useMemo(
    () => ({ currency: currencyFilter, adjustment, from: range.from, to: range.to }),
    [currencyFilter, adjustment, range.from, range.to],
  );
  const summaries = useMemo(() => {
    const all = cuts ?? [];
    if (currencyFilter === "ALL") {
      return {
        ARS: auctionCalendarSummary(all, { ...calendarFilter, currency: "ARS" }),
        USD: auctionCalendarSummary(all, { ...calendarFilter, currency: "USD" }),
      };
    }
    return { [currencyFilter]: auctionCalendarSummary(all, calendarFilter) } as Partial<Record<"ARS" | "USD", AuctionCalendarSummary>>;
  }, [cuts, calendarFilter, currencyFilter]);
  const calendar = useMemo(() => maturityCalendar(cuts ?? [], calendarFilter), [cuts, calendarFilter]);
  const days = useMemo(() => auctionDemand(scoped), [scoped]);
  // The axis starts at the first auction the view has, not at the range's start: on "Max" the range goes back to 1992
  // and the communiqués begin in January 2017.
  const first = view === "demand" ? days[0]?.date : scoped.reduce<string | undefined>((low, cut) => (low == null || cut.date < low ? cut.date : low), undefined);
  const fromDay = Math.max(dayNumber(range.from), first ? dayNumber(first) : -Infinity);

  const monthly = useMemo(() => {
    const offered = new Map<number, number>();
    const awarded = new Map<number, number>();
    for (const day of days) {
      const month = dayNumber(`${day.date.slice(0, 7)}-01`);
      offered.set(month, (offered.get(month) ?? 0) + day.offered);
      awarded.set(month, (awarded.get(month) ?? 0) + day.awarded);
    }
    const months = [...offered.keys()].sort((x, y) => x - y);
    const series: PlotSeries[] = [
      { key: "offered", label: r.offered, color: PALETTE[0], days: months, values: months.map((month) => offered.get(month) ?? 0), gap: 80, frequency: "M" },
      { key: "awarded", label: r.awarded, color: PALETTE[1], days: months, values: months.map((month) => awarded.get(month) ?? 0), gap: 80, frequency: "M" },
    ];
    return series;
  }, [days, r]);

  const rated = useMemo(
    () =>
      scoped.flatMap((cut) => {
        const rate = cutAnnualRate(cut);
        return rate ? [{ cut, rate, term: cutDays(cut) }] : [];
      }),
    [scoped],
  );

  // The curve shows one auction: the one picked on the dots, else the latest one with two points to join.
  const auctionsWithCurve = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of rated) if (item.term != null) counts.set(item.cut.date, (counts.get(item.cut.date) ?? 0) + 1);
    return [...counts].filter(([, count]) => count >= 2).map(([date]) => date).sort().reverse();
  }, [rated]);
  const curveDate = picked && rated.some((item) => item.cut.date === picked) ? picked : (auctionsWithCurve[0] ?? null);
  const curve = useMemo(() => rated.filter((item) => item.cut.date === curveDate && item.term != null), [rated, curveDate]);

  if (failed) return <Note>{r.failed}</Note>;
  if (!cuts) return <Note>{r.loading}</Note>;

  const allDates = cuts.map((cut) => cut.date).sort();
  const coverage = r.coverage(allDates[0] ?? "", allDates[allDates.length - 1] ?? "", new Set(allDates).size);
  const footer = (
    <div className="mt-2 space-y-0.5 text-[11px] leading-snug text-[var(--muted)]">
      <p>
        {r.source} {coverage}.
      </p>
      <p>{r.gap}</p>
    </div>
  );
  const filters = (
    <FilterBar
      currencyFilter={currencyFilter}
      adjustment={adjustment}
      dirty={currencyFilter !== currency || adjustment !== "ALL"}
      onCurrency={setCurrencyFilter}
      onAdjustment={setAdjustment}
      onClear={() => {
        setCurrencyFilter(currency);
        setAdjustment("ALL");
      }}
      a={a}
      r={r}
    />
  );
  const calendarBlock = (
    <CalendarSection summaries={summaries} calendar={calendar} currencyFilter={currencyFilter} locale={locale} r={r} aCurrency={a.currency} />
  );

  if (view === "calendar") {
    return (
      <div>
        {filters}
        {calendar.rows.length === 0 && (summaries.ARS?.count ?? 0) + (summaries.USD?.count ?? 0) === 0 ? <Note>{r.empty}</Note> : calendarBlock}
        {footer}
      </div>
    );
  }

  if (currencyFilter === "ALL") {
    return (
      <div>
        {filters}
        <Note>{r.chartsNeedCurrency}</Note>
        {calendarBlock}
        {footer}
      </div>
    );
  }

  if (scoped.length === 0) {
    return (
      <div>
        {filters}
        <Note>{r.empty}</Note>
        {calendarBlock}
        {footer}
      </div>
    );
  }

  const pct = (value: number) => `${formatNumber(value, locale, 1)}%`;
  const unitCurrency = chartCurrency ?? currency;

  if (view === "demand") {
    const offered = days.reduce((sum, day) => sum + day.offered, 0);
    const awarded = days.reduce((sum, day) => sum + day.awarded, 0);
    const fresh = days.reduce((sum, day) => sum + day.fresh, 0);
    const unit = r.faceValue(unitCurrency);
    const coverPoints: Array<Point<AuctionDemand>> = days
      .filter((day) => day.cover != null)
      .map((day) => ({ key: `${day.date}|${day.currency}`, x: dayNumber(day.date), y: day.cover ?? 0, color: PALETTE[2], item: day }));
    return (
      <div>
        {filters}
        <dl className="flex flex-wrap gap-1.5">
          <Stat label={r.auctions} value={formatNumber(days.length, locale, 0)} />
          <Stat label={r.offered} value={formatCompact(offered, locale)} hint={unit} />
          <Stat label={r.awarded} value={formatCompact(awarded, locale)} hint={unit} />
          <Stat label={r.cover} value={awarded > 0 ? formatNumber(offered / awarded, locale, 2) : "—"} hint={r.coverHint} />
          <Stat label={r.fresh} value={awarded > 0 ? `${formatNumber((fresh / awarded) * 100, locale, 0)}%` : "—"} hint={r.freshHint} />
        </dl>
        <p className="mt-3 text-[11px] text-[var(--muted)]">
          {r.demandTitle} · {unit}
        </p>
        <Legend items={monthly.map((item) => ({ key: item.key, label: item.label, color: item.color }))} />
        <TimeChart series={monthly} fromDay={fromDay} toDay={toDay} mark="bars" height={tall ? 300 : 190} locale={locale} label={r.demandTitle} />
        <p className="mt-3 text-[11px] text-[var(--muted)]">
          {r.coverTitle} · {r.coverHint}
        </p>
        <Scatter
          points={coverPoints}
          from={fromDay}
          to={toDay}
          ticksX={dateTicks(locale)}
          formatY={(value) => formatNumber(value, locale, 1)}
          rule={1}
          asked={tall ? 240 : 170}
          label={r.coverTitle}
          hint={t.chart.keys}
          describe={(day) => ({
            title: formatDay(dayNumber(day.date), locale),
            rows: [
              { key: "cover", label: r.cover, value: formatNumber(day.cover ?? 0, locale, 2) },
              { key: "offered", label: r.offered, value: formatCompact(day.offered, locale), color: PALETTE[0] },
              { key: "awarded", label: r.awarded, value: formatCompact(day.awarded, locale), color: PALETTE[1] },
              { key: "instruments", label: r.instruments, value: formatNumber(day.instruments, locale, 0) },
            ],
          })}
        />
        <div className="mt-1 space-y-0.5 text-[11px] leading-snug text-[var(--muted)]">
          <p>{r.coverNote}</p>
          {unitCurrency === "USD" ? <p>{r.linkedCash}</p> : null}
        </div>
        {calendarBlock}
        {footer}
      </div>
    );
  }

  const kinds = AUCTION_RESULT_KINDS.filter((kind) => rated.some((item) => item.cut.kind === kind));
  const timePoints: Array<Point<AuctionCut>> = rated.map((item, position) => ({
    key: `${item.cut.date}|${item.cut.ticker}|${position}`,
    x: dayNumber(item.cut.date),
    y: item.rate.annual * 100,
    color: kindColor(item.cut.kind),
    item: item.cut,
  }));
  const maxTerm = curve.reduce((max, item) => Math.max(max, item.term ?? 0), 0);
  const curvePoints: Array<Point<AuctionCut>> = curve.map((item) => ({
    key: `${item.cut.ticker}|${item.cut.date}`,
    x: item.term ?? 0,
    y: item.rate.annual * 100,
    color: kindColor(item.cut.kind),
    tag: item.cut.ticker,
    item: item.cut,
  }));
  const describe = (cut: AuctionCut) => {
    const rate = cutAnnualRate(cut);
    const term = cutDays(cut);
    return `${cut.ticker} · ${formatDay(dayNumber(cut.date), locale)} · ${r.kinds[cut.kind] ?? cut.kind}${rate ? ` · TEA ${pct(rate.annual * 100)}` : ""}${term != null ? ` · ${term} ${r.days}` : ""}${cut.issue ? ` · ${cut.issue}` : ""}`;
  };
  const readingOf = (cut: AuctionCut) => {
    const rate = cutAnnualRate(cut);
    const term = cutDays(cut);
    return {
      title: `${cut.ticker} · ${formatDay(dayNumber(cut.date), locale)}`,
      rows: [
        { key: "rate", label: r.kinds[cut.kind] ?? cut.kind, value: rate ? `${pct(rate.annual * 100)} TEA` : "—", color: kindColor(cut.kind) },
        ...(term != null ? [{ key: "term", label: r.term, value: `${formatNumber(term, locale, 0)} ${r.days}` }] : []),
      ],
      note: cut.issue || undefined,
    };
  };
  const keep = (point: Point<AuctionCut>) => setKept({ key: `${point.item.date}|${point.item.ticker}`, cut: point.item });
  // The dots of the two charts have keys of their own. What they share is the auction and the ticker.
  const keptIn = (points: Array<Point<AuctionCut>>) => points.find((point) => kept != null && `${point.item.date}|${point.item.ticker}` === kept.key)?.key ?? null;
  const keptCut = kept && scoped.includes(kept.cut) ? kept.cut : null;

  return (
    <div>
      {filters}
      <p className="text-[11px] text-[var(--muted)]">{r.cutsTitle}</p>
      <Legend items={kinds.map((kind) => ({ key: kind, label: r.kinds[kind] ?? kind, color: kindColor(kind) }))} />
      <Scatter
        points={timePoints}
        from={fromDay}
        to={toDay}
        ticksX={dateTicks(locale)}
        formatY={(value) => `${formatCompact(value, locale)}%`}
        asked={tall ? 320 : 220}
        label={r.cutsTitle}
        hint={t.chart.keys}
        selected={keptIn(timePoints)}
        describe={readingOf}
        onPick={(point) => {
          setPicked(point.item.date);
          keep(point);
        }}
      />
      <p className="min-h-4 text-[11px] tabular-nums text-[var(--ink)]">
        {keptCut ? (
          <>
            {describe(keptCut)} ·{" "}
            <a href={keptCut.url} target="_blank" rel="noreferrer" className="underline decoration-[var(--border-strong)] hover:text-[var(--accent)]">
              {r.open}
            </a>
          </>
        ) : (
          <span className="text-[var(--muted)]">{r.pinHint}</span>
        )}
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
        <p className="text-[11px] text-[var(--muted)]">{r.curveTitle}</p>
        {auctionsWithCurve.length > 0 ? (
          <label className="flex items-center gap-1.5 text-[11px] text-[var(--muted-strong)]">
            {r.curvePick}
            <select
              value={curveDate ?? ""}
              onChange={(event) => setPicked(event.target.value)}
              className="rounded border border-[var(--border-strong)] bg-[var(--panel)] px-1.5 py-1 text-[11px] tabular-nums text-[var(--ink)]"
            >
              {auctionsWithCurve.map((date) => (
                <option key={date} value={date}>
                  {formatDay(dayNumber(date), locale)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      {curvePoints.length < 2 ? (
        <Note>{r.curveEmpty}</Note>
      ) : (
        <Scatter
          points={curvePoints}
          from={0}
          to={Math.max(30, Math.ceil(maxTerm * 1.08))}
          ticksX={numberTicks(locale, ` ${r.days}`)}
          formatY={(value) => `${formatCompact(value, locale)}%`}
          asked={tall ? 280 : 200}
          label={r.curveTitle}
          hint={t.chart.keys}
          selected={keptIn(curvePoints)}
          describe={readingOf}
          onPick={keep}
        />
      )}
      <p className="mt-1 text-[11px] leading-snug text-[var(--muted)]">{r.basisNote}</p>
      {calendarBlock}
      {footer}
    </div>
  );
}
