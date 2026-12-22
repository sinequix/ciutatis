import { useMemo, useState, type ReactElement } from "react";
import {
  changeKind,
  compareColumn,
  comparePoints,
  widgetRange,
  type CompareChange,
  type ComparedSeries,
  type KeptPoint,
  type WidgetKind,
  type WidgetSpec,
} from "@ciutatis/economy";
import { Note, Sources } from "./Analytics";
import { CompareAuctions, CompareBridge, CompareFlows, CompareSankey, MaturitiesNotice } from "./CompareMoney";
import {
  Bar,
  Change,
  CompareTable,
  ENTER,
  GLIDE,
  Gliding,
  PART,
  PointHead,
  PointKey,
  StretchBadge,
  Switch,
  TRACK,
  formatNumber,
  useComparing,
  zeroScale,
  type ChangeUnit,
  type CompareRow,
  type Comparing,
  type Scale,
} from "./CompareParts";
import { POINT_TEXT, PointBadge, fillOf, letterOf, useKeptPoints } from "./ComparePoints";
import { CompareCorrelation, CompareEvent, CompareHeatmap, CompareRegression, CompareScatter } from "./CompareStretches";
import { CountUp } from "./Motion";
import { buildSeries, dayNumber, formatDay, formatSigned, niceTicks, scaledColumn, type BuiltSeries, type PanelContext } from "./lib";

/**
 * What a card shows while a comparison is on: the figures at each point, or
 * between one point and the next, instead of how they got there. `CompareBody`
 * takes the place of the body of the card, and only for the kinds that have
 * something to compare.
 */

/** Kinds that show the same with a comparison on: a definition, a source and a simulation are not read at a date. */
const UNCHANGED: ReadonlySet<WidgetKind> = new Set(["definitions", "sources", "simulation", "maturities"]);

/** True when a comparison is on and this widget has a comparative body. */
export function isCompared(widget: Pick<WidgetSpec, "kind">, compare: PanelContext["compare"]): boolean {
  return comparePoints(compare).length > 0 && !UNCHANGED.has(widget.kind);
}

export { MaturitiesNotice };

export function CompareBody({ widget, context, table = false }: { widget: WidgetSpec; context: PanelContext; table?: boolean }) {
  const comparing = useComparing(context);
  return <div className="@container">{bodyOf(widget, comparing, table)}</div>;
}

function bodyOf(widget: WidgetSpec, comparing: Comparing, table: boolean): ReactElement | null {
  switch (widget.kind) {
    case "chart":
      return table ? <CompareRows widget={widget} comparing={comparing} /> : <CompareChart widget={widget} comparing={comparing} />;
    case "stat":
      return <CompareStat widget={widget} comparing={comparing} />;
    case "table":
      return <CompareRows widget={widget} comparing={comparing} />;
    case "scatter":
      return <CompareScatter widget={widget} comparing={comparing} />;
    case "correlation":
      return <CompareCorrelation widget={widget} comparing={comparing} />;
    case "regression":
      return <CompareRegression widget={widget} comparing={comparing} />;
    case "event":
      return <CompareEvent widget={widget} comparing={comparing} />;
    case "heatmap":
      return <CompareHeatmap widget={widget} comparing={comparing} />;
    case "sankey":
      return <CompareSankey widget={widget} comparing={comparing} />;
    case "auctions":
      return <CompareAuctions widget={widget} comparing={comparing} />;
    case "bridge":
      return <CompareBridge comparing={comparing} />;
    case "flows":
      return <CompareFlows comparing={comparing} />;
    // The ones of `UNCHANGED`. With no default, a new kind does not compile until it is decided what it compares.
    case "definitions":
    case "sources":
    case "simulation":
    case "maturities":
      return null;
  }
}

// ── Series read at each point ──────────────────────────────────────────────

interface Compared extends ComparedSeries {
  item: BuiltSeries;
  unit: ChangeUnit;
}

function useCompared(widget: WidgetSpec, { context, points, c }: Comparing): Compared[] {
  const { index, t, today, range: panel } = context;
  const range = widgetRange(widget.period, panel);
  const key = points.join();
  return useMemo(
    () =>
      buildSeries({ index, t, today }, widget, panel).flatMap((item): Compared[] => {
        const column = scaledColumn(index, item.ref, item.unit.scale, item.paired);
        if (!column) return [];
        const rate = item.unit.suffix === "%";
        const compared = compareColumn(column, { transform: widget.transform, frequency: item.frequency, points, range, rate, gap: item.gap });
        return [{ ...compared, item, unit: { suffix: rate ? c.points100 : "" } }];
      }),
    // The parts of the widget that change the numbers, and every date.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [index, t, today, widget.series, widget.transform, widget.layers, widget.bands != null, range.from, range.to, key],
  );
}

const anyDatum = (series: Compared[]) => series.some((item) => item.readings.some((reading) => reading.point));

/** The date a value is from, the way its frequency reads, or why there is none. */
function dateOf({ item, readings }: Compared, at: number, { c, locale }: Comparing): string {
  const reading = readings[at];
  if (!reading?.point) return c.missing;
  if (reading.origin) return c.origin;
  const date = formatDay(reading.point.day, locale, item.frequency);
  return reading.stale ? c.stale(date) : date;
}

const valueOf = ({ item }: Compared, value: number, { locale }: Comparing) => `${formatNumber(value, locale)}${item.unit.suffix}`;

function Empty({ series, comparing: { c, locale } }: { series: Compared[]; comparing: Comparing }) {
  const found = series.find((item) => item.item.bounds);
  const bounds = found?.item.bounds;
  return (
    <Note>
      {c.noData}
      {bounds ? <span className="mt-1 block text-[var(--muted)]">{c.dataFrom(formatDay(bounds.from, locale, found.item.frequency), formatDay(bounds.to, locale, found.item.frequency))}</span> : null}
    </Note>
  );
}

function SeriesNotes({ widget, series, comparing }: { widget: WidgetSpec; series: Compared[]; comparing: Comparing }) {
  const { c, locale, context, points } = comparing;
  const running = widget.transform === "cumsum";
  const notes = [
    c.reading,
    running && points[0] && series.some((item) => item.readings[0]?.origin) ? c.running(formatDay(dayNumber(points[0]), locale)) : "",
    ...series.flatMap((item) => (item.base ? [(running ? c.runningLate : c.index100)(item.item.label, formatDay(item.base.day, locale, item.item.frequency))] : [])),
    widget.kind === "chart" && (widget.bands || widget.layers?.length || widget.forecast || widget.projection) ? c.setAside : "",
    c.calculated,
  ].filter(Boolean);
  return <Sources ids={series.flatMap((item) => item.item.ids)} context={context} notes={notes} />;
}

function rowsOf(series: Compared[], widget: WidgetSpec, comparing: Comparing): CompareRow[] {
  return series.map((item) => ({
    id: item.item.key,
    label: item.item.label,
    title: `${item.item.label} (${item.item.unit.label})`,
    cells: item.readings.map((reading, at) => ({ value: reading.point?.value ?? null, day: reading.point?.day, note: dateOf(item, at, comparing) })),
    kind: changeKind(widget.transform, item.item.unit.suffix === "%"),
    unit: item.unit,
    format: (value) => valueOf(item, value, comparing),
  }));
}

function SeriesTable({ widget, series, comparing, apart = false }: { widget: WidgetSpec; series: Compared[]; comparing: Comparing; apart?: boolean }) {
  const { points, locale, c } = comparing;
  // Rows of one unit go together under its name. A single unit needs no heading of its own.
  const units = [...new Set(series.map((item) => item.item.unit.label))];
  return (
    <CompareTable
      comparing={comparing}
      corner={units.length === 1 && units[0] ? units[0] : c.series}
      heads={points.map((date, at) => (
        <PointHead key={at} at={at} date={date} locale={locale} />
      ))}
      fills={points.map((_, at) => fillOf(at))}
      ends={<StretchBadge stretch={{ start: 0, end: points.length - 1 }} c={c} />}
      apart={apart}
      byPoint
      sections={units.map((unit) => ({ id: unit || "-", title: units.length > 1 ? unit : undefined, rows: rowsOf(series.filter((item) => item.item.unit.label === unit), widget, comparing) }))}
    />
  );
}

function CompareRows({ widget, comparing }: { widget: WidgetSpec; comparing: Comparing }) {
  const series = useCompared(widget, comparing);
  if (!anyDatum(series)) return <Empty series={series} comparing={comparing} />;
  return (
    <div>
      <SeriesTable widget={widget} series={series} comparing={comparing} apart />
      <SeriesNotes widget={widget} series={series} comparing={comparing} />
    </div>
  );
}

// ── Chart ──────────────────────────────────────────────────────────────────

/** Up to this many series of a unit, each point has a bar of its own. Past it the bars are a wall, and the points share a line per series. */
const BARRED = 3;

/** The columns of `PointBars`, for the element that shares a scale: letter, date, bar and value. With `steps` a wide card has one more for the change. */
const pointLines = (steps: boolean) =>
  `grid grid-cols-[1rem_minmax(0,1fr)] gap-x-2 @3xs:grid-cols-[1rem_4.75rem_minmax(0,1fr)_auto] ${steps ? "@md:grid-cols-[1rem_6.5rem_minmax(0,1fr)_auto_auto]" : "@md:grid-cols-[1rem_6.5rem_minmax(0,1fr)_auto]"}`;

/** One bar per point, with the date it reads, its value and the change since the point before: beside the value in a wide card, and under it in the rest. Goes inside `pointLines`. */
function PointBars({ series, kept, scale, comparing, steps }: { series: Compared; kept: KeptPoint[]; scale: Scale; comparing: Comparing; steps: boolean }) {
  const order = kept.map((point) => point.id).join();
  return (
    <ol className={`${PART} gap-y-2 @3xs:gap-y-1.5 @md:gap-y-1`}>
      {kept.map((point, at) => {
        const value = series.readings[at]?.point?.value ?? null;
        const step = series.steps[at - 1];
        return (
          <Gliding key={point.id} order={order} className={`${PART} items-center text-[11px] tabular-nums`}>
            <PointBadge at={at} label={comparing.c.point(letterOf(at))} />
            <span className="truncate text-[var(--muted)]" title={dateOf(series, at, comparing)}>
              {dateOf(series, at, comparing)}
            </span>
            <span className={TRACK}>
              <Bar value={value} scale={scale} fill={fillOf(at)} />
            </span>
            <span className="col-span-full flex flex-wrap items-baseline justify-between gap-x-2 @3xs:col-span-1 @3xs:block @3xs:text-right @md:contents">
              <span className="block whitespace-nowrap font-semibold text-[var(--ink)]">{value == null ? "—" : valueOf(series, value, comparing)}</span>
              {steps && step ? (
                <span className="block">
                  <Change change={step} unit={series.unit} comparing={comparing} />
                </span>
              ) : null}
            </span>
          </Gliding>
        );
      })}
    </ol>
  );
}

/** One line per series and the points on it. It shows distances and not sizes, so it does not have to reach zero, and says so when it does not. */
function PointDots({ series, kept, comparing }: { series: Compared[]; kept: KeptPoint[]; comparing: Comparing }) {
  const { locale, c } = comparing;
  const values = series.flatMap((item) => item.readings.flatMap((reading) => (reading.point ? [reading.point.value] : [])));
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = (high - low || Math.abs(high) || 1) * 0.06;
  // The ends as drawn. A value close to zero brings zero into the margin, with its own mark.
  const drawn = { low: low - pad, high: high + pad };
  const at = (value: number) => ((value - drawn.low) / (drawn.high - drawn.low)) * 100;
  const ticks = niceTicks(low, high, 4).filter((tick) => tick >= drawn.low && tick <= drawn.high);
  return (
    <div>
      <ul className="relative space-y-2">
        <li aria-hidden="true" className="absolute inset-0">
          {ticks.map((tick) => (
            <span key={tick} className={`absolute inset-y-0 w-px ${tick === 0 ? "bg-[var(--border-strong)]" : "bg-[var(--border)]"} ${GLIDE}`} style={{ left: `${at(tick)}%` }} />
          ))}
        </li>
        {series.map((item) => {
          const read = item.readings.flatMap((reading) => (reading.point ? [at(reading.point.value)] : []));
          return (
            <li key={item.item.key} className="relative">
              <p className="w-fit max-w-full truncate bg-[var(--panel)] pr-1 text-[11px] text-[var(--muted-strong)]" title={item.item.label}>
                {item.item.label}
              </p>
              <div className="relative h-5">
                {read.length > 0 ? (
                  <span aria-hidden="true" className={`absolute top-[9px] h-[2px] bg-[var(--border-strong)] ${GLIDE}`} style={{ left: `${Math.min(...read)}%`, width: `${Math.max(...read) - Math.min(...read)}%` }} />
                ) : null}
                {kept.map((point, position) => {
                  const reading = item.readings[position]?.point;
                  if (!reading) return null;
                  const text = `${c.point(letterOf(position))}, ${dateOf(item, position, comparing)}: ${valueOf(item, reading.value, comparing)}`;
                  return (
                    <span
                      key={point.id}
                      role="img"
                      aria-label={text}
                      title={text}
                      className={`absolute top-0.5 grid h-4 w-4 -translate-x-1/2 place-items-center rounded-full text-[9px] font-bold ring-2 ring-[var(--panel)] starting:scale-0 ${GLIDE}`}
                      style={{ left: `${at(reading.value)}%`, background: fillOf(position), color: POINT_TEXT[position], zIndex: position + 1 }}
                    >
                      {letterOf(position)}
                    </span>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
      <div aria-hidden="true" className="relative h-4 text-[10px] tabular-nums text-[var(--muted)]">
        {ticks.map((tick) => (
          <span key={tick} className={`absolute -translate-x-1/2 ${GLIDE}`} style={{ left: `${at(tick)}%` }}>
            {formatNumber(tick, locale)}
          </span>
        ))}
      </div>
      {drawn.low > 0 || drawn.high < 0 ? <p className="text-[10px] text-[var(--muted)]">{c.notFromZero}</p> : null}
    </div>
  );
}

function ValuePanels({ series, kept, comparing, steps }: { series: Compared[]; kept: KeptPoint[]; comparing: Comparing; steps: boolean }) {
  const units = [...new Set(series.map((item) => item.item.unit.label))];
  return (
    <div className={`${pointLines(steps)} gap-y-4`}>
      {units.map((unit) => {
        const own = series.filter((item) => item.item.unit.label === unit && item.readings.some((reading) => reading.point));
        if (own.length === 0) return null;
        const scale = zeroScale(own.flatMap((item) => item.readings.map((reading) => reading.point?.value)));
        return (
          <section key={unit} className={PART}>
            <p className="col-span-full mb-1.5 truncate text-[11px] text-[var(--muted)]" title={unit}>
              {unit}
            </p>
            {own.length > BARRED ? (
              <div className="col-span-full min-w-0">
                <PointDots series={own} kept={kept} comparing={comparing} />
              </div>
            ) : (
              <div className={`${PART} gap-y-3`}>
                {own.map((item) => (
                  <div key={item.item.key} className={PART}>
                    {series.length > 1 ? (
                      <p className="col-span-full mb-1 truncate text-xs font-medium text-[var(--ink)]" title={item.item.label}>
                        {item.item.label}
                      </p>
                    ) : null}
                    <PointBars series={item} kept={kept} scale={scale} comparing={comparing} steps={steps} />
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** The change of a series over the points that have a figure. It carries its own points, which are not always the first and the last. */
const endsOf = ({ known, total }: Compared): CompareChange => known ?? total;

/** What a change is drawn in. Percentages, points and amounts never share a scale. */
const measureOf = (series: Compared, change: CompareChange) => (change.percent != null ? "%" : series.unit.suffix ? series.unit.suffix.trim() : series.item.unit.label);
const sizeOf = (change: CompareChange) => (change.status === "ok" ? (change.percent ?? change.absolute) : null);

function ChangePanels({ series, comparing }: { series: Compared[]; comparing: Comparing }) {
  const { c, points } = comparing;
  const last = points.length - 1;
  // With many series, only from the first point to the last. The steps between are in the table.
  const every = series.length <= BARRED;
  const lines = series.flatMap((item) => {
    const steps = every && last > 1 ? item.steps : [];
    const ends = endsOf(item);
    // With a figure missing at an end, what is left can be one of the steps, which is there already.
    const repeated = steps.some((step) => step.from === ends.from && step.to === ends.to);
    return [...steps, ...(repeated ? [] : [ends])].map((change) => ({ item, change, whole: change === ends, measure: measureOf(item, change) }));
  });
  const scales = new Map([...new Set(lines.map((line) => line.measure))].map((measure) => [measure, zeroScale(lines.filter((line) => line.measure === measure).map((line) => sizeOf(line.change)))]));
  return (
    <div className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-2 gap-y-3 @3xs:grid-cols-[3.25rem_minmax(0,1fr)_minmax(5.5rem,auto)]">
      {series.map((item) => (
        <div key={item.item.key} className={PART}>
          {series.length > 1 ? (
            <p className="col-span-full mb-1 truncate text-xs font-medium text-[var(--ink)]" title={item.item.label}>
              {item.item.label}
            </p>
          ) : null}
          <ol className={`${PART} gap-y-1`}>
            {lines
              .filter((line) => line.item === item)
              .map(({ change, whole, measure }) => (
                <li key={`${change.from}-${change.to}`} className={`${PART} items-center text-[11px] ${whole && every && last > 1 ? "border-t border-[var(--border)] pt-1" : ""}`}>
                  <StretchBadge stretch={{ start: change.from, end: change.to }} c={c} />
                  <span className={TRACK}>
                    <Bar value={sizeOf(change)} scale={scales.get(measure) ?? { low: 0, high: 1 }} fill={fillOf(change.to)} />
                  </span>
                  <span className={`text-right ${whole ? "font-semibold" : ""}`}>
                    <Change change={change} unit={item.unit} comparing={comparing} annual />
                  </span>
                </li>
              ))}
          </ol>
        </div>
      ))}
      {scales.size > 1 ? <p className="col-span-full text-[10px] text-[var(--muted)]">{c.ownScaleChanges}</p> : null}
    </div>
  );
}

function CompareChart({ widget, comparing }: { widget: WidgetSpec; comparing: Comparing }) {
  const { c, points } = comparing;
  const series = useCompared(widget, comparing);
  const kept = useKeptPoints(points);
  const [view, setView] = useState<"values" | "changes">("values");
  if (!anyDatum(series)) return <Empty series={series} comparing={comparing} />;
  const units = new Set(series.map((item) => item.item.unit.label)).size;
  const [only] = series;
  const alone = series.length === 1 && only;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <PointKey comparing={comparing} />
        <Switch
          label={c.show}
          value={view}
          onChange={setView}
          options={[
            { id: "values", name: c.values },
            { id: "changes", name: c.changes },
          ]}
        />
      </div>
      <div key={view} className={ENTER}>
        {view === "changes" ? <ChangePanels series={series} comparing={comparing} /> : <ValuePanels series={series} kept={kept} comparing={comparing} steps={Boolean(alone) && points.length > 2} />}
      </div>
      {view === "values" && units > 1 ? <p className="mt-2 text-[10px] text-[var(--muted)]">{c.ownScale}</p> : null}
      {alone && view === "values" ? (
        <p className="mt-2 flex items-start justify-between gap-3 border-t border-[var(--border)] pt-2 text-xs">
          <StretchBadge stretch={{ start: endsOf(alone).from, end: endsOf(alone).to }} c={c} />
          <span className="text-right font-semibold">
            <Change change={endsOf(alone)} unit={alone.unit} comparing={comparing} annual />
          </span>
        </p>
      ) : null}
      {alone ? null : (
        <div className="mt-3">
          <SeriesTable widget={widget} series={series} comparing={comparing} />
        </div>
      )}
      <SeriesNotes widget={widget} series={series} comparing={comparing} />
    </div>
  );
}

// ── Figure ─────────────────────────────────────────────────────────────────

/** The panel shows the dates it has saved: the reader is not dragging a point. */
const isStill = ({ points, context: { state } }: Comparing) => comparePoints(state.compare).join() === points.join();

/** 26 px from a card of 200 px on. In half a phone it shrinks with the card, so "+166.569,8" is not cut. */
const HEADLINE = "mt-0.5 text-[clamp(18px,13cqi,26px)] font-semibold leading-tight tracking-tight tabular-nums text-[var(--ink)]";

function CompareStat({ widget, comparing }: { widget: WidgetSpec; comparing: Comparing }) {
  const { c, locale, points } = comparing;
  const series = useCompared(widget, comparing);
  const kept = useKeptPoints(points);
  const [item] = series;
  if (!item || !anyDatum([item])) return <Empty series={series} comparing={comparing} />;
  const ends = endsOf(item);
  // With a figure at one point only there is no change, so the figure is what is shown.
  const only = item.known ? -1 : item.readings.findIndex((reading) => reading.point);
  const alone = item.readings[only]?.point?.value;
  const main = ends.percent ?? ends.absolute;
  const suffix = ends.percent != null ? "%" : item.unit.suffix;
  const digits = ends.percent != null ? 1 : 2;
  const missing = item.readings.flatMap((reading, at) => (reading.point ? [] : [letterOf(at)]));
  return (
    <div>
      <p className="flex items-center gap-2 text-[11px] text-[var(--muted)]">
        {alone == null ? <StretchBadge stretch={{ start: ends.from, end: ends.to }} c={c} /> : <PointBadge at={only} label={c.point(letterOf(only))} />}
        <span className="truncate" title={item.item.unit.label}>
          {item.item.unit.label}
        </span>
      </p>
      {alone != null ? (
        <p className={HEADLINE}>{valueOf(item, alone, comparing)}</p>
      ) : main != null && ends.status === "ok" ? (
        <p className={HEADLINE}>
          <CountUp value={main} from={0} format={(value) => formatSigned(value, locale, digits)} live={isStill(comparing)} />
          <span className="text-[0.7em]">{suffix}</span>
        </p>
      ) : (
        <p className="mt-0.5 text-lg font-semibold leading-tight text-[var(--muted-strong)]" title={ends.status === "same" ? c.sameHint : undefined}>
          {ends.status === "same" ? c.same : c.missingChange}
        </p>
      )}
      {ends.status === "ok" ? (
        <p className="text-[11px] tabular-nums text-[var(--muted-strong)]">
          {[
            ends.percent != null ? `${formatSigned(ends.absolute ?? 0, locale)}${item.item.unit.suffix}` : "",
            ends.annual != null ? c.annual(`${formatSigned(ends.annual, locale, 1)}%`) : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
      ) : null}
      {missing.length > 0 ? <p className="text-[11px] leading-snug text-[var(--muted-strong)]">{alone != null ? c.onlyAt(letterOf(only)) : c.missingAt(missing)}</p> : null}
      <div className={`mt-3 ${pointLines(points.length > 2)}`}>
        <PointBars series={item} kept={kept} scale={zeroScale(item.readings.map((reading) => reading.point?.value))} comparing={comparing} steps={points.length > 2} />
      </div>
      <SeriesNotes widget={widget} series={[item]} comparing={comparing} />
    </div>
  );
}
