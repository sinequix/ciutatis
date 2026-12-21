import { useEffect, useMemo, useState } from "react";
import {
  AUCTION_RESULT_KINDS,
  auctionDemand,
  cutAnnualRate,
  cutDays,
  readAuctionResults,
  type AuctionCut,
  type AuctionDemand,
  type AuctionResultKind,
  type PaymentCurrency,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { Note, Stat } from "./Analytics";
import { TimeChart, useWidth, type PlotSeries } from "./Chart";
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
  height,
  label,
  selected,
  onRead,
  onPick,
}: {
  points: Array<Point<T>>;
  from: number;
  to: number;
  ticksX: (from: number, to: number, count: number) => Array<{ value: number; label: string }>;
  formatY: (value: number) => string;
  /** A horizontal reference, such as a cover of 1. */
  rule?: number;
  height: number;
  label: string;
  selected?: string | null;
  onRead: (point: Point<T> | null) => void;
  onPick?: (point: Point<T>) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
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
    const ticks = niceTicks(Math.min(low, 0), high, 4);
    return { ticks, low: ticks[0] ?? 0, high: ticks[ticks.length - 1] ?? 1 };
  }, [points, rule]);
  const x = (value: number) => margin.left + ((value - from) / span) * plotWidth;
  const y = (value: number) => margin.top + (1 - (value - scale.low) / (scale.high - scale.low || 1)) * plotHeight;
  const ticks = ticksX(from, to, Math.max(2, Math.floor(plotWidth / 68)));
  const tagged = points.length <= 14;

  function nearest(event: React.PointerEvent<SVGRectElement>): number | null {
    const box = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - box.left + margin.left;
    const py = event.clientY - box.top + margin.top;
    let best = -1;
    let distance = Number.POSITIVE_INFINITY;
    points.forEach((point, position) => {
      const gap = (x(point.x) - px) ** 2 + (y(point.y) - py) ** 2;
      if (gap < distance) {
        distance = gap;
        best = position;
      }
    });
    return best >= 0 && distance < 40 * 40 ? best : null;
  }

  function onMove(event: React.PointerEvent<SVGRectElement>) {
    const found = nearest(event);
    setHover(found);
    onRead(found != null ? (points[found] ?? null) : null);
  }

  return (
    <div ref={ref} className="w-full" style={{ height }}>
      {width > 0 ? (
        <svg width={width} height={height} role="img" aria-label={label} className="block select-none">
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
                <circle cx={x(point.x)} cy={y(point.y)} r={lit ? 5.5 : 4} fill={point.color} fillOpacity={lit ? 1 : 0.65} stroke="var(--panel)" strokeWidth={2} />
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
            onPointerMove={onMove}
            onPointerDown={(event) => {
              onMove(event);
              const found = nearest(event);
              const point = found != null ? points[found] : undefined;
              if (point && onPick) onPick(point);
            }}
            onPointerLeave={() => {
              setHover(null);
              onRead(null);
            }}
          />
        </svg>
      ) : null}
    </div>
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

export function AuctionResultsView({ view, currency, context, tall }: { view: "demand" | "cuts"; currency: PaymentCurrency; context: PanelContext; tall: boolean }) {
  const { t, locale, range } = context;
  const r = t.auctions.results;
  const [cuts, setCuts] = useState<AuctionCut[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [readDemand, setReadDemand] = useState<AuctionDemand | null>(null);
  const [readCut, setReadCut] = useState<AuctionCut | null>(null);
  const [picked, setPicked] = useState<string | null>(null);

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
  const scoped = useMemo(() => (cuts ?? []).filter((cut) => cut.date >= range.from && cut.date <= range.to && cut.currency === currency), [cuts, range.from, range.to, currency]);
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
  if (scoped.length === 0) {
    return (
      <>
        <Note>{r.empty}</Note>
        {footer}
      </>
    );
  }

  const pct = (value: number) => `${formatNumber(value, locale, 1)}%`;

  if (view === "demand") {
    const offered = days.reduce((sum, day) => sum + day.offered, 0);
    const awarded = days.reduce((sum, day) => sum + day.awarded, 0);
    const fresh = days.reduce((sum, day) => sum + day.fresh, 0);
    const unit = r.faceValue(currency);
    const coverPoints: Array<Point<AuctionDemand>> = days
      .filter((day) => day.cover != null)
      .map((day) => ({ key: `${day.date}|${day.currency}`, x: dayNumber(day.date), y: day.cover ?? 0, color: PALETTE[2], item: day }));
    return (
      <div>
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
          height={tall ? 240 : 170}
          label={r.coverTitle}
          onRead={(point) => setReadDemand(point?.item ?? null)}
        />
        <p className="min-h-4 text-[11px] tabular-nums text-[var(--ink)]">
          {readDemand
            ? `${formatDay(dayNumber(readDemand.date), locale)} · ${r.offered} ${formatCompact(readDemand.offered, locale)} · ${r.awarded} ${formatCompact(readDemand.awarded, locale)} · ${r.cover} ${formatNumber(readDemand.cover ?? 0, locale, 2)} · ${readDemand.instruments}`
            : ""}
        </p>
        <div className="mt-1 space-y-0.5 text-[11px] leading-snug text-[var(--muted)]">
          <p>{r.coverNote}</p>
          {currency === "USD" ? <p>{r.linkedCash}</p> : null}
        </div>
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

  return (
    <div>
      <p className="text-[11px] text-[var(--muted)]">{r.cutsTitle}</p>
      <Legend items={kinds.map((kind) => ({ key: kind, label: r.kinds[kind] ?? kind, color: kindColor(kind) }))} />
      <Scatter
        points={timePoints}
        from={fromDay}
        to={toDay}
        ticksX={dateTicks(locale)}
        formatY={(value) => `${formatCompact(value, locale)}%`}
        height={tall ? 320 : 220}
        label={r.cutsTitle}
        selected={null}
        onRead={(point) => setReadCut(point?.item ?? null)}
        onPick={(point) => setPicked(point.item.date)}
      />
      <p className="min-h-4 text-[11px] tabular-nums text-[var(--ink)]">
        {readCut ? (
          <>
            {describe(readCut)} ·{" "}
            <a href={readCut.url} target="_blank" rel="noreferrer" className="underline decoration-[var(--border-strong)] hover:text-[var(--accent)]">
              {r.open}
            </a>
          </>
        ) : (
          ""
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
          height={tall ? 280 : 200}
          label={r.curveTitle}
          onRead={(point) => setReadCut(point?.item ?? null)}
        />
      )}
      <p className="mt-1 text-[11px] leading-snug text-[var(--muted)]">{r.basisNote}</p>
      {footer}
    </div>
  );
}
