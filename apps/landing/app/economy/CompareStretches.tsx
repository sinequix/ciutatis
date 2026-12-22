import { useMemo, useState } from "react";
import {
  MIN_PAIRS,
  alignedSeries,
  bucketDay,
  bucketOf,
  changeBetween,
  changeKind,
  coarsest,
  cutStretch,
  eventPath,
  indexAtOrBefore,
  linearFit,
  pairUp,
  refTitle,
  regressSeries,
  resample,
  seriesRefIds,
  seriesRefKey,
  sliceColumn,
  type Bucketed,
  type Column,
  type CompareStretch,
  type EventPath,
  type Fit,
  type Frequency,
  type Pair,
  type WidgetSpec,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { Note, Sources } from "./Analytics";
import { useWidth } from "./Chart";
import {
  Bar,
  Change,
  CompareTable,
  GLIDE,
  Gliding,
  PART,
  STRETCH_LINES,
  StretchBadge,
  StretchHead,
  TRACK,
  formatCompact,
  formatNumber,
  stretchFill,
  useStretches,
  zeroScale,
  type CompareCell,
  type CompareRow,
  type Comparing,
} from "./CompareParts";
import { PointBadge, fillOf, letterOf, useKeptPoints } from "./ComparePoints";
import { PALETTE, dayNumber, formatDay, niceTicks, refFrequency, scaledColumn, unitInfo, type UnitInfo } from "./lib";

/**
 * The kinds that need a stretch of time and not a date. A correlation, a
 * dispersion or a regression is computed once for each stretch between two
 * points. A window around an event is read around each point, and a heat map
 * keeps the last year before each one.
 */

interface Source {
  key: string;
  label: string;
  unit: UnitInfo;
  column: Column;
  frequency: Frequency;
  ids: string[];
}

/** The series of a widget up to the snapshot date. */
function useSources(widget: WidgetSpec, { context: { index, t, today } }: Comparing): Source[] {
  return useMemo(() => {
    const last = dayNumber(today);
    return widget.series.flatMap((ref): Source[] => {
      const unit = unitInfo(index, ref, widget.transform, t);
      const raw = scaledColumn(index, ref, unit.scale);
      if (!raw || raw.days.length === 0) return [];
      const column = sliceColumn(raw, raw.days[0] ?? 0, last);
      return [{ key: seriesRefKey(ref), label: refTitle(index, ref), unit, column, frequency: refFrequency(index, ref), ids: seriesRefIds(ref) }];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the parts of the widget that change the numbers.
  }, [index, t, today, widget.series, widget.transform]);
}

interface Cut {
  frequency: Frequency;
  stretches: CompareStretch[];
  series: Array<Source & { cuts: Bucketed[] }>;
}

/** Every series on the calendar of the least frequent one, cut at the points. Base 100 is the first period of the first stretch. */
function useCuts(widget: WidgetSpec, comparing: Comparing): Cut {
  const sources = useSources(widget, comparing);
  const stretches = useStretches(comparing);
  return useMemo(() => {
    const frequency = coarsest(sources.map((item) => item.frequency));
    const from = dayNumber(stretches[0]?.from ?? comparing.context.range.from);
    const to = dayNumber(stretches[stretches.length - 1]?.to ?? comparing.context.range.to);
    const series = sources.map((item) => {
      const data = alignedSeries(item.column, frequency, widget.transform, from, to);
      return { ...item, cuts: stretches.map((stretch) => cutStretch(data, stretch)) };
    });
    return { frequency, stretches, series };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the stretches hold every date.
  }, [sources, stretches, widget.transform]);
}

function StretchTable({ rows, stretches, comparing, corner }: { rows: CompareRow[]; stretches: CompareStretch[]; comparing: Comparing; corner: string }) {
  return (
    <CompareTable
      comparing={comparing}
      corner={corner}
      heads={stretches.map((stretch) => (
        <StretchHead key={stretch.start} stretch={stretch} comparing={comparing} />
      ))}
      fills={stretches.map(stretchFill)}
      ends={comparing.c.changes}
      sections={[{ id: "all", rows }]}
    />
  );
}

const stretchNotes = ({ points, c }: Comparing, frequency: Frequency) => [
  c.stretchReading,
  ...(frequency === "D" ? [] : [c.wholePeriods]),
  ...(points.length === 2 ? [c.priorHint] : []),
];

// ── Scatter ────────────────────────────────────────────────────────────────

interface Domain {
  x: [number, number];
  y: [number, number];
}

function domainOf(groups: Pair[][]): Domain {
  const reach = (values: number[]): [number, number] => {
    const low = Math.min(...values);
    const high = Math.max(...values);
    const pad = (high - low || Math.abs(high) || 1) * 0.06;
    return [low - pad, high + pad];
  };
  const pairs = groups.flat();
  return { x: reach(pairs.map((pair) => pair.x)), y: reach(pairs.map((pair) => pair.y)) };
}

const PLOT = 150;

function SmallScatter({ pairs, fit, domain, fill, label, locale }: { pairs: Pair[]; fit: Fit | null; domain: Domain; fill: string; label: string; locale: Locale }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [left, bottom] = [34, 16];
  const x = (value: number) => left + ((value - domain.x[0]) / (domain.x[1] - domain.x[0])) * (width - left - 4);
  const y = (value: number) => 4 + (1 - (value - domain.y[0]) / (domain.y[1] - domain.y[0])) * (PLOT - bottom - 4);
  const inside = (tick: number, [low, high]: [number, number]) => tick >= low && tick <= high;
  const xs = pairs.map((pair) => pair.x);
  const ends = fit && xs.length > 0 ? [Math.min(...xs), Math.max(...xs)] : null;
  return (
    <div ref={ref} style={{ height: PLOT }}>
      {width > left ? (
        <svg width={width} height={PLOT} role="img" aria-label={label} className="block overflow-hidden">
          {niceTicks(domain.y[0], domain.y[1], 3)
            .filter((tick) => inside(tick, domain.y))
            .map((tick) => (
              <g key={tick}>
                <line x1={left} x2={width - 4} y1={y(tick)} y2={y(tick)} stroke="var(--border)" />
                <text x={left - 4} y={y(tick) + 3} textAnchor="end" fontSize={9} fill="var(--muted)">
                  {formatCompact(tick, locale)}
                </text>
              </g>
            ))}
          {niceTicks(domain.x[0], domain.x[1], 3)
            .filter((tick) => inside(tick, domain.x))
            .map((tick) => (
              <text key={tick} x={x(tick)} y={PLOT - 3} textAnchor="middle" fontSize={9} fill="var(--muted)">
                {formatCompact(tick, locale)}
              </text>
            ))}
          {pairs.map((pair) => (
            <circle
              key={pair.day}
              r={3}
              fill={fill}
              fillOpacity={0.6}
              stroke="var(--panel)"
              strokeWidth={0.5}
              className="motion-safe:transition-[transform,opacity,fill] motion-safe:duration-500 starting:opacity-0"
              style={{ transform: `translate(${x(pair.x)}px, ${y(pair.y)}px)` }}
            />
          ))}
          {ends && fit ? (
            <path
              d={`M${x(ends[0] as number)},${y(fit.intercept + fit.slope * (ends[0] as number))}L${x(ends[1] as number)},${y(fit.intercept + fit.slope * (ends[1] as number))}`}
              stroke="var(--ink)"
              strokeWidth={1.5}
              className="motion-safe:transition-opacity motion-safe:duration-500 starting:opacity-0"
            />
          ) : null}
        </svg>
      ) : null}
    </div>
  );
}

/** A cell for a statistic, or why there is none. */
const statCell = (value: number | null | undefined, why: string): CompareCell => (value == null || !Number.isFinite(value) ? { value: null, note: why } : { value });

export function CompareScatter({ widget, comparing }: { widget: WidgetSpec; comparing: Comparing }) {
  const { c, locale, context } = comparing;
  const { t } = context;
  const { frequency, stretches, series } = useCuts(widget, comparing);
  const lag = widget.lag ?? 0;
  const [first, second] = series;
  const read = useMemo(
    () =>
      first && second
        ? stretches.map((stretch, at) => {
            const pairs = pairUp(first.cuts[at] as Bucketed, second.cuts[at] as Bucketed, lag);
            return { stretch, pairs, fit: linearFit(pairs) };
          })
        : [],
    [first, second, stretches, lag],
  );
  if (!first || !second) return <Note>{t.noneSelected}</Note>;
  if (read.every((item) => item.pairs.length < MIN_PAIRS)) return <Note>{t.analysis.noPairs}</Note>;
  const domain = domainOf(read.map((item) => item.pairs));
  const row = (id: string, label: string, pick: (fit: Fit) => number, digits: number): CompareRow => ({
    id,
    label,
    cells: read.map((item) => statCell(item.fit ? pick(item.fit) : null, c.fewPairs)),
    kind: "rate",
    unit: { suffix: "", digits },
    format: (value) => formatNumber(value, locale, digits),
  });
  return (
    <div>
      <p className="truncate text-[11px] text-[var(--muted)]" title={`${second.label} (${second.unit.label})`}>
        ↑ {second.label} · {second.unit.label}
      </p>
      <div className="mt-1 grid gap-3 @md:grid-cols-2 @3xl:grid-cols-3">
        {read.map(({ stretch, pairs, fit }) => (
          <figure key={stretch.start} className="min-w-0">
            <figcaption className="mb-1 flex items-center justify-between gap-2 text-[11px]">
              <StretchBadge stretch={stretch} c={c} />
              <span className="truncate tabular-nums text-[var(--muted-strong)]">{fit ? `r = ${formatNumber(fit.r, locale)}` : c.noFit}</span>
            </figcaption>
            <SmallScatter
              pairs={pairs}
              fit={fit}
              domain={domain}
              fill={stretchFill(stretch)}
              locale={locale}
              label={`${stretch.start < 0 ? c.prior : c.stretch(letterOf(stretch.start), letterOf(stretch.end))}: ${pairs.length} ${t.periods[frequency]}${fit ? `, r = ${formatNumber(fit.r, locale)}` : ""}`}
            />
          </figure>
        ))}
      </div>
      <p className="mb-3 truncate text-right text-[11px] text-[var(--muted)]" title={`${first.label} (${first.unit.label})`}>
        {first.label} · {first.unit.label} →
      </p>
      <StretchTable
        comparing={comparing}
        stretches={stretches}
        corner=""
        rows={[
          row("r", t.analysis.r, (fit) => fit.r, 2),
          row("slope", t.analysis.slope, (fit) => fit.slope, 3),
          row("r2", t.analysis.r2, (fit) => fit.r2, 2),
          { ...row("n", t.analysis.n, () => 0, 0), cells: read.map((item) => ({ value: item.pairs.length })), plain: true },
        ]}
      />
      <Sources
        ids={[...first.ids, ...second.ids]}
        context={context}
        notes={[c.fitDrawn, ...(lag ? [t.analysis.lagRead(lag, t.periods[frequency], first.label, second.label)] : []), ...stretchNotes(comparing, frequency),t.analysis.caveat]}
      />
    </div>
  );
}

// ── Correlation ────────────────────────────────────────────────────────────

export function CompareCorrelation({ widget, comparing }: { widget: WidgetSpec; comparing: Comparing }) {
  const { c, locale, context } = comparing;
  const { t } = context;
  const { frequency, stretches, series } = useCuts(widget, comparing);
  const lag = series.length === 2 ? (widget.lag ?? 0) : 0;
  const pairs = useMemo(
    () =>
      series.flatMap((one, i) =>
        series.slice(i + 1).map((other) => ({
          id: `${one.key}|${other.key}`,
          label: `${one.label} · ${other.label}`,
          fits: stretches.map((_, at) => linearFit(pairUp(one.cuts[at] as Bucketed, other.cuts[at] as Bucketed, lag))),
        })),
      ),
    [series, stretches, lag],
  );
  if (pairs.length === 0) return <Note>{t.noneSelected}</Note>;
  if (pairs.every((pair) => pair.fits.every((fit) => !fit))) return <Note>{t.analysis.noPairs}</Note>;
  const scale = { low: -1, high: 1 };
  return (
    <div>
      {/* A few pairs have their bars. A whole matrix is read in the table. */}
      {pairs.length <= 6 ? (
        <div className={`mb-3 gap-y-3 ${STRETCH_LINES}`}>
          {pairs.map((pair) => (
            <div key={pair.id} className={PART}>
              <p className="col-span-full mb-1 line-clamp-2 text-xs font-medium text-[var(--ink)]" title={pair.label}>
                {pair.label}
              </p>
              <ol className={`${PART} gap-y-1`}>
                {stretches.map((stretch, at) => {
                  const fit = pair.fits[at];
                  const before = pair.fits[at - 1];
                  return (
                    <li key={stretch.start} className={`${PART} items-center text-[11px] tabular-nums`}>
                      <StretchBadge stretch={stretch} c={c} />
                      <span className={TRACK}>
                        <Bar value={fit?.r ?? null} scale={scale} fill={stretchFill(stretch)} />
                      </span>
                      <span className="text-right">
                        <span className={fit ? "font-semibold text-[var(--ink)]" : "text-[var(--muted)]"}>{fit ? formatNumber(fit.r, locale) : c.fewPairs}</span>
                        {fit && before ? (
                          <span className="ml-1.5 inline-block">
                            <Change change={changeBetween({ day: 0, value: before.r }, { day: 1, value: fit.r }, "rate")} unit={{ suffix: "" }} comparing={comparing} />
                          </span>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
          <div aria-hidden="true" className={`${PART} text-[10px] text-[var(--muted)]`}>
            <span className="col-span-full flex justify-between @3xs:col-span-1 @3xs:col-start-2">
              <span>−1</span>
              <span>0</span>
              <span>1</span>
            </span>
          </div>
        </div>
      ) : null}
      <StretchTable
        comparing={comparing}
        stretches={stretches}
        corner={t.analysis.r}
        rows={pairs.map((pair) => ({
          id: pair.id,
          label: pair.label,
          cells: pair.fits.map((fit) => (fit ? { value: fit.r, note: `n = ${fit.n}` } : { value: null, note: c.fewPairs })),
          kind: "rate",
          unit: { suffix: "" },
          format: (value) => formatNumber(value, locale),
        }))}
      />
      <Sources
        ids={series.flatMap((item) => item.ids)}
        context={context}
        notes={[
          t.analysis.readAs(t.frequencies[frequency]),
          ...(lag ? [t.analysis.lagRead(lag, t.periods[frequency], series[0]?.label ?? "", series[1]?.label ?? "")] : []),
          ...stretchNotes(comparing, frequency),
          t.analysis.caveat,
        ]}
      />
    </div>
  );
}

// ── Regression ─────────────────────────────────────────────────────────────

export function CompareRegression({ widget, comparing }: { widget: WidgetSpec; comparing: Comparing }) {
  const { c, locale, context } = comparing;
  const { t } = context;
  const { frequency, stretches, series } = useCuts(widget, comparing);
  const explained = series[0];
  const explaining = series.slice(1);
  const fits = useMemo(
    () => stretches.map((_, at) => (series[0] && series.length > 1 ? regressSeries(series[0].cuts[at] as Bucketed, series.slice(1).map((item) => item.cuts[at] as Bucketed)) : null)),
    [series, stretches],
  );
  if (!explained || explaining.length === 0) return <Note>{t.noneSelected}</Note>;
  const ids = series.flatMap((item) => item.ids);
  if (fits.every((fit) => !fit)) {
    return (
      <div>
        <Note>{t.analysis.regression.none}</Note>
        <Sources ids={ids} context={context} notes={stretchNotes(comparing, frequency)} />
      </div>
    );
  }
  const row = (id: string, label: string, pick: (at: number) => number | null | undefined, digits: number): CompareRow => ({
    id,
    label,
    cells: stretches.map((_, at) => statCell(pick(at), c.noFit)),
    kind: "rate",
    unit: { suffix: "", digits },
    format: (value) => formatNumber(value, locale, digits),
  });
  return (
    <div>
      <p className="mb-2 text-[11px] text-[var(--muted)]">
        {explained.label} · {explained.unit.label}
      </p>
      <div className={`mb-3 gap-y-3 ${STRETCH_LINES}`}>
        {explaining.map((item, position) => {
          const at = position + 1;
          const reach = fits.flatMap((fit) => (fit ? [(fit.coefficients[at] ?? 0) - 2 * (fit.errors[at] ?? 0), (fit.coefficients[at] ?? 0) + 2 * (fit.errors[at] ?? 0)] : []));
          const scale = zeroScale(reach);
          const place = (value: number) => ((value - scale.low) / (scale.high - scale.low)) * 100;
          return (
            <div key={item.key} className={PART}>
              <p className="col-span-full mb-1 truncate text-xs font-medium text-[var(--ink)]" title={item.label}>
                {c.effect(item.label)}
              </p>
              <ol className={`${PART} gap-y-1`}>
                {stretches.map((stretch, where) => {
                  const fit = fits[where];
                  const value = fit?.coefficients[at];
                  const error = fit?.errors[at] ?? 0;
                  return (
                    <li key={stretch.start} className={`${PART} items-center text-[11px] tabular-nums`}>
                      <StretchBadge stretch={stretch} c={c} />
                      <span aria-hidden="true" className={`relative block h-3 ${TRACK}`}>
                        <span className="absolute inset-x-0 top-[5px] h-[2px] bg-[var(--panel-strong)]" />
                        <span className={`absolute -inset-y-0.5 w-px bg-[var(--muted-strong)] ${GLIDE}`} style={{ left: `${place(0)}%` }} />
                        {value == null ? null : (
                          <>
                            <span
                              className={`absolute top-[4px] h-1 rounded-full opacity-50 starting:scale-x-0 ${GLIDE}`}
                              style={{ left: `${place(value - 2 * error)}%`, width: `${place(value + 2 * error) - place(value - 2 * error)}%`, background: stretchFill(stretch) }}
                            />
                            <span className={`absolute top-0.5 h-2 w-2 -translate-x-1/2 rounded-full ring-2 ring-[var(--panel)] ${GLIDE}`} style={{ left: `${place(value)}%`, background: stretchFill(stretch) }} />
                          </>
                        )}
                      </span>
                      <span className="text-right">
                        {value == null ? (
                          <span className="text-[var(--muted)]">{c.noFit}</span>
                        ) : (
                          <>
                            <span className="font-semibold text-[var(--ink)]">{formatNumber(value, locale, 3)}</span> <span className="text-[var(--muted)]">± {formatNumber(2 * error, locale, 3)}</span>
                          </>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </div>
      <StretchTable
        comparing={comparing}
        stretches={stretches}
        corner={t.analysis.regression.coefficient}
        rows={[
          ...explaining.map((item, position) => row(item.key, item.label, (at) => fits[at]?.coefficients[position + 1], 3)),
          row("constant", t.analysis.regression.constant, (at) => fits[at]?.coefficients[0], 3),
          row("r2", t.analysis.r2, (at) => fits[at]?.r2, 2),
          { ...row("n", t.analysis.n, (at) => fits[at]?.n, 0), plain: true },
        ]}
      />
      <Sources ids={ids} context={context} notes={[c.interval, t.analysis.readAs(t.frequencies[frequency]), ...stretchNotes(comparing, frequency), t.analysis.regression.caveat]} />
    </div>
  );
}

// ── Before and after each point ────────────────────────────────────────────

export function CompareEvent({ widget, comparing }: { widget: WidgetSpec; comparing: Comparing }) {
  const { c, locale, context, points } = comparing;
  const { t } = context;
  const sources = useSources(widget, comparing);
  const kept = useKeptPoints(points);
  const before = widget.window?.before ?? 12;
  const after = widget.window?.after ?? 12;
  const key = points.join();
  const read = useMemo(() => {
    const finest = coarsest(sources.map((item) => item.frequency));
    // A window of twelve days says little, so daily series are read by month, as in the card without a comparison.
    const frequency: Frequency = finest === "D" ? "M" : finest;
    const last = dayNumber(context.today);
    const series = sources.map((item) => {
      const whole = widget.transform === "index" || widget.transform === "level";
      const data = whole ? resample(item.column, frequency) : alignedSeries(item.column, frequency, widget.transform, item.column.days[0] ?? 0, last);
      return { ...item, paths: points.map((date): EventPath => eventPath(data, dayNumber(date), before, after, widget.transform === "index")) };
    });
    return { frequency, series };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` holds every date.
  }, [sources, key, before, after, widget.transform, context.today]);

  if (read.series.length === 0) return <Note>{t.noneSelected}</Note>;
  const shown = read.series.filter((item) => item.paths.some((path) => path.before || path.after));
  if (shown.length === 0) return <Note>{t.event.noData}</Note>;
  const unit = t.periods[read.frequency];
  const order = kept.map((point) => point.id).join();
  return (
    <div>
      <p className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--muted-strong)]">
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full border-2 border-[var(--muted-strong)] bg-[var(--panel)]" />
          {c.before}
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-[var(--muted-strong)]" />
          {c.after}
        </span>
      </p>
      <div className="grid grid-cols-[1rem_minmax(0,1fr)] gap-x-2 gap-y-4 @xs:grid-cols-[1rem_5rem_minmax(0,1fr)_fit-content(9rem)] @md:grid-cols-[1rem_5rem_minmax(0,1fr)_auto]">
        {shown.map((item) => {
          const means = item.paths.flatMap((path) => [path.before?.mean, path.after?.mean]).filter((value): value is number => value != null);
          const low = Math.min(...means);
          const high = Math.max(...means);
          const pad = (high - low || Math.abs(high) || 1) * 0.08;
          const place = (value: number) => ((value - low + pad) / (high - low + pad * 2)) * 100;
          const rate = item.unit.suffix === "%";
          const show = (value: number) => `${formatNumber(value, locale)}${item.unit.suffix}`;
          return (
            <section key={item.key} className={PART}>
              <p className="col-span-full mb-1 truncate text-xs font-medium text-[var(--ink)]" title={item.label}>
                {item.label} <span className="font-normal text-[var(--muted)]">· {item.unit.label}</span>
              </p>
              <ol className={`${PART} gap-y-1.5`}>
                {kept.map((point, at) => {
                  const path = item.paths[at];
                  const a = path?.before;
                  const b = path?.after;
                  const change = changeBetween(a ? { day: 0, value: a.mean } : null, b ? { day: 1, value: b.mean } : null, changeKind(widget.transform, rate));
                  const short = [a && a.n < before ? `${c.before}: ${c.partial(a.n, before, unit)}` : "", b && b.n < after ? `${c.after}: ${c.partial(b.n, after, unit)}` : ""].filter(Boolean).join(" · ");
                  return (
                    <Gliding key={point.id} order={order} className={`${PART} items-center text-[11px] tabular-nums`}>
                      <PointBadge at={at} label={c.point(letterOf(at))} />
                      <span className="truncate text-[var(--muted)]">{formatDay(dayNumber(point.date), locale)}</span>
                      <span aria-hidden="true" className="relative order-last col-span-full block h-3 @xs:order-none @xs:col-span-1">
                        <span className="absolute inset-x-0 top-[5px] h-[2px] bg-[var(--panel-strong)]" />
                        {a && b ? (
                          <span className={`absolute top-[5px] h-[2px] ${GLIDE}`} style={{ left: `${Math.min(place(a.mean), place(b.mean))}%`, width: `${Math.abs(place(b.mean) - place(a.mean))}%`, background: fillOf(at) }} />
                        ) : null}
                        {a ? <span className={`absolute top-px h-2.5 w-2.5 -translate-x-1/2 rounded-full border-2 bg-[var(--panel)] starting:scale-0 ${GLIDE}`} style={{ left: `${place(a.mean)}%`, borderColor: fillOf(at) }} /> : null}
                        {b ? <span className={`absolute top-px h-2.5 w-2.5 -translate-x-1/2 rounded-full starting:scale-0 ${GLIDE}`} style={{ left: `${place(b.mean)}%`, background: fillOf(at) }} /> : null}
                      </span>
                      <span className="col-span-full @xs:col-span-1 @xs:text-right">
                        <span className="text-[var(--ink)]">
                          {a ? show(a.mean) : c.missing} → {b ? show(b.mean) : c.missing}
                        </span>
                        {a && b ? (
                          <span className="block font-semibold">
                            <Change change={change} unit={{ suffix: rate ? c.points100 : "" }} comparing={comparing} />
                          </span>
                        ) : null}
                        {short ? <span className="block text-[10px] text-[var(--muted)]">{short}</span> : null}
                      </span>
                    </Gliding>
                  );
                })}
              </ol>
              {low > 0 || high < 0 ? <p className="col-span-full text-[10px] text-[var(--muted)]">{c.notFromZero}</p> : null}
            </section>
          );
        })}
      </div>
      <Sources ids={shown.flatMap((item) => item.ids)} context={context} notes={[c.around(before, after, unit), c.aroundPoints, c.calculated]} />
    </div>
  );
}

// ── Heat map ───────────────────────────────────────────────────────────────

const PERIODS: Record<Frequency, number> = { D: 12, M: 12, Q: 4, S: 2, A: 1 };
const MONTHS: Record<Locale, string[]> = {
  es: ["E", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"],
  en: ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"],
};

/** The tints of the card without a comparison: one hue for one sign, two poles around zero for both. */
function tintOf(value: number, min: number, max: number): { background: string; strong: boolean } {
  if (min < 0 && max > 0) {
    const share = Math.abs(value) / Math.max(-min, max);
    return { background: `color-mix(in srgb, ${value >= 0 ? PALETTE[0] : PALETTE[1]} ${Math.round(share * 78)}%, #ebe9e6)`, strong: share > 0.72 };
  }
  const share = max <= 0 ? (max - value) / (max - min || 1) : (value - min) / (max - min || 1);
  return { background: `color-mix(in srgb, ${PALETTE[0]} ${Math.round(10 + share * 78)}%, var(--panel))`, strong: share > 0.62 };
}

export function CompareHeatmap({ widget, comparing }: { widget: WidgetSpec; comparing: Comparing }) {
  const { c, locale, context, points } = comparing;
  const { t } = context;
  const [source] = useSources(widget, comparing);
  const kept = useKeptPoints(points);
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState("");
  const key = points.join();
  const read = useMemo(() => {
    if (!source) return null;
    const frequency: Frequency = source.frequency === "D" ? "M" : source.frequency;
    const columns = PERIODS[frequency];
    const days = points.map(dayNumber);
    const from = widget.transform === "index" || widget.transform === "cumsum" ? (days[0] as number) - 366 : (source.column.days[0] ?? 0);
    const data = alignedSeries(source.column, frequency, widget.transform, from, days[days.length - 1] as number);
    const known = new Map(data.buckets.map((bucket, at) => [bucket, data.values[at] ?? Number.NaN]));
    const rows = days.map((day) => {
      // Nothing after the point goes in. A daily series is averaged, so its last period is one that ended by then. Any other reads the last datum on or before the point, as every card does.
      const datum = source.column.days[indexAtOrBefore(source.column.days, day)];
      const limit = source.frequency === "D" ? bucketOf(day + 1, frequency) - 1 : datum == null ? Number.NEGATIVE_INFINITY : bucketOf(datum, frequency);
      const end =[...data.buckets].reverse().find((bucket) => bucket <= limit && bucket > limit - columns && Number.isFinite(known.get(bucket)));
      const cells: Array<{ bucket: number; value: number } | null> = Array.from({ length: columns }, () => null);
      if (end != null) {
        for (let bucket = end - columns + 1; bucket <= end; bucket += 1) {
          const value = known.get(bucket);
          if (value != null && Number.isFinite(value)) cells[((bucket % columns) + columns) % columns] = { bucket, value };
        }
      }
      const values = cells.flatMap((cell) => (cell ? [cell.value] : []));
      return { cells, end, mean: values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null };
    });
    return { frequency, columns, rows };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` holds every date.
  }, [source, key, widget.transform]);

  if (!source || !read) return <Note>{t.noneSelected}</Note>;
  if (read.columns < 2) return <Note>{c.yearly}</Note>;
  const values = read.rows.flatMap((row) => row.cells.flatMap((cell) => (cell ? [cell.value] : [])));
  if (values.length === 0) return <Note>{c.noData}</Note>;
  const [min, max] = [Math.min(...values), Math.max(...values)];
  const { frequency, columns } = read;
  const rate = source.unit.suffix === "%";
  const show = (value: number) => `${formatNumber(value, locale)}${source.unit.suffix}`;
  const numbers = (width - 34) / columns >= 30;
  const names = columns === 12 ? MONTHS[locale] : Array.from({ length: columns }, (_, at) => `${columns === 4 ? (locale === "es" ? "T" : "Q") : "S"}${at + 1}`);
  const ends = read.rows.map((row) => row.end);
  const overlaps = ends.some((end, at) => end != null && ends[at - 1] != null && end - (ends[at - 1] as number) < columns);
  const order = kept.map((point) => point.id).join();
  const kind = changeKind(widget.transform, rate);
  return (
    <div>
      <p className="mb-1 truncate text-[11px] text-[var(--muted)]">{source.unit.label}</p>
      <div ref={ref} role="table" aria-label={`${source.label}. ${c.lastPeriods(columns, t.periods[frequency])}`} className="text-[10px]">
        <div role="row" className="grid gap-px" style={{ gridTemplateColumns: `1.5rem repeat(${columns}, minmax(0, 1fr))` }}>
          <span role="columnheader" aria-label={c.points} />
          {names.map((name, at) => (
            <span key={at} role="columnheader" className="pb-0.5 text-center text-[var(--muted)]">
              {name}
            </span>
          ))}
        </div>
        <ul role="presentation" className="space-y-px">
          {kept.map((point, at) => (
            <Gliding key={point.id} order={order}>
              <div role="row" className="grid items-center gap-px" style={{ gridTemplateColumns: `1.5rem repeat(${columns}, minmax(0, 1fr))` }}>
                <span role="rowheader">
                  <PointBadge at={at} label={`${c.point(letterOf(at))}, ${formatDay(dayNumber(point.date), locale)}`} />
                </span>
                {(read.rows[at]?.cells ?? []).map((cell, column) => {
                  if (!cell) return <span key={column} role="cell" aria-label={c.missing} className="h-7 rounded-[2px] bg-[var(--panel-strong)]" />;
                  const tint = tintOf(cell.value, min, max);
                  const text = `${formatDay(bucketDay(cell.bucket, frequency), locale, frequency)}: ${show(cell.value)}`;
                  return (
                    <span
                      key={column}
                      role="cell"
                      title={text}
                      aria-label={text}
                      onPointerEnter={() => setHover(text)}
                      onPointerDown={() => setHover(text)}
                      className={`grid h-7 place-items-center overflow-hidden rounded-[2px] tabular-nums motion-safe:transition-colors motion-safe:duration-500 ${tint.strong ? "text-white" : "text-[var(--ink)]"}`}
                      style={{ background: tint.background }}
                    >
                      {numbers ? formatCompact(cell.value, locale) : ""}
                    </span>
                  );
                })}
              </div>
            </Gliding>
          ))}
        </ul>
      </div>
      <p className="mt-1 h-4 truncate text-right text-[11px] tabular-nums text-[var(--ink)]">{hover}</p>
      <CompareTable
        comparing={comparing}
        corner={c.mean}
        heads={points.map((date, at) => (
          <span key={at} className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <PointBadge at={at} />
            {formatDay(dayNumber(date), locale)}
          </span>
        ))}
        fills={points.map((_, at) => fillOf(at))}
        ends={<StretchBadge stretch={{ start: 0, end: points.length - 1 }} c={c} />}
        byPoint
        sections={[
          {
            id: "mean",
            rows: [
              {
                id: "mean",
                label: source.label,
                cells: read.rows.map((row) => ({
                  value: row.mean,
                  note: row.end == null ? c.missing : c.until(formatDay(bucketDay(row.end, frequency), locale, frequency)),
                })),
                kind,
                unit: { suffix: rate ? c.points100 : "" },
                format: show,
              },
            ],
          },
        ]}
      />
      <Sources ids={source.ids} context={context} notes={[c.lastPeriods(columns, t.periods[frequency]), overlaps ? c.overlap : "", c.calculated].filter(Boolean)} />
    </div>
  );
}
