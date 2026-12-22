import { bucketOf, type Bucketed } from "./analysis.js";
import { MAX_COMPARE_POINTS, type FlowId, type Transform } from "./dashboard.js";
import { buildFlow, flowSeriesIds, type CircuitUnit, type FlowGraph } from "./flows.js";
import { dayNumber, isoDay, type SeriesIndex } from "./pack.js";
import { indexAtOrBefore, transformColumn, valueAt, type Column } from "./transform.js";
import type { Frequency } from "./types.js";

/**
 * Two to four dates read side by side. Every figure here is a calculation of
 * the panel over published data: none of it is a datum, so none of it goes in
 * a download of the series.
 *
 * What a figure reads at a date is the last observation on or before it, never
 * an interpolation. Each reading carries the day of the observation it used,
 * and the changes are measured between those days, not between the dates asked
 * for.
 */

export interface CompareReading {
  /** The date asked for. */
  date: string;
  day: number;
  /** The observation read, or null when the series has none on or before the date. */
  point: { day: number; value: number } | null;
  /** The observation is older than the longest step the series still draws as one line. */
  stale: boolean;
  /** The first point of a running total: the zero the sum starts from, and not a datum. Its day is the last observation left out of the sum. */
  origin?: true;
}

/**
 * `same`: both dates read one and the same observation, so there is no change
 * to speak of. That is not a change of zero.
 */
export type ChangeStatus = "ok" | "missing" | "same";

/**
 * Why a change has no percentage. `rate`: the figure is itself a percentage,
 * so its change is in points. `base`: the first value is zero or negative, or
 * the second one is negative. `running`: a running total, which starts from
 * zero, or a difference, which can be of either sign.
 */
export type NoPercent = "rate" | "base" | "running";

export interface CompareChange {
  /** Positions of the two readings. */
  from: number;
  to: number;
  status: ChangeStatus;
  absolute: number | null;
  percent: number | null;
  /** The constant yearly rate that gives the same percent change. Only over more than a year. */
  annual: number | null;
  /** Days between the two observations. */
  days: number | null;
  noPercent: NoPercent | null;
}

/** How the change of a figure may be told. */
export type ChangeKind = "amount" | "rate" | "running";

/** The changes of a row of figures. */
export interface Changes {
  /** One change between each point and the next. */
  steps: CompareChange[];
  /** From the first point to the last. With two points it is the same as the only step. */
  total: CompareChange;
  /** From the first point that has a figure to the last one that has it: `total`, unless a figure is missing at an end. Null with fewer than two. */
  known: CompareChange | null;
}

export interface ComparedSeries extends Changes {
  readings: CompareReading[];
  /** For base 100, the observation that reads 100. For a running total of a series that starts after the first point, its first observation. */
  base: { day: number } | null;
}

/** A leap year. A span longer than this is over a year whatever year it is. */
const YEAR_DAYS = 366;

/** `rate` is true when the figure on screen is a percentage. The unit decides it, and the caller knows the unit. */
export function changeKind(transform: Transform, rate: boolean): ChangeKind {
  if (rate || transform === "pct" || transform === "yoy") return "rate";
  return transform === "cumsum" || transform === "diff" ? "running" : "amount";
}

type Dated = { day: number; value: number } | null | undefined;

const finite = (point: Dated): point is { day: number; value: number } => point != null && Number.isFinite(point.value);

export function changeBetween(a: Dated, b: Dated, kind: ChangeKind = "amount", positions: { from: number; to: number } = { from: 0, to: 1 }): CompareChange {
  const none = { ...positions, absolute: null, percent: null, annual: null, days: null, noPercent: null };
  if (!finite(a) || !finite(b)) return { ...none, status: "missing" };
  if (a.day === b.day) return { ...none, status: "same" };
  const absolute = b.value - a.value;
  const days = b.day - a.day;
  const noPercent: NoPercent | null = kind !== "amount" ? kind : a.value > 0 && b.value >= 0 ? null : "base";
  if (noPercent) return { ...none, status: "ok", absolute, days, noPercent };
  const ratio = b.value / a.value;
  return {
    ...none,
    status: "ok",
    absolute,
    percent: (ratio - 1) * 100,
    // A value that fell to zero lost all of it, and no yearly rate says that.
    annual: days > YEAR_DAYS && ratio > 0 ? (ratio ** (365.25 / days) - 1) * 100 : null,
    days,
  };
}

/**
 * The change between each figure and the next, and from the first to the last.
 * They are read together, so all are told the same way: when one of them has
 * no percentage because the figure is zero or negative, none has it.
 */
export function changesOf(points: Dated[], kind: ChangeKind = "amount"): Changes {
  const between = (from: number, to: number) => changeBetween(points[from], points[to], kind, { from, to });
  const steps = points.slice(1).map((_, position) => between(position, position + 1));
  const total = between(0, points.length - 1);
  const known = points.flatMap((point, position) => (finite(point) ? [position] : []));
  const widest = known.length > 1 ? between(known[0] as number, known[known.length - 1] as number) : null;
  if (![...steps, total, widest].some((change) => change?.noPercent === "base")) return { steps, total, known: widest };
  const inAmounts = (change: CompareChange): CompareChange => (change.status === "ok" ? { ...change, percent: null, annual: null, noPercent: "base" } : change);
  return { steps: steps.map(inAmounts), total: inAmounts(total), known: widest && inAmounts(widest) };
}

export interface CompareOptions {
  transform: Transform;
  frequency: Frequency;
  /** ISO dates, ascending, as `comparePoints` gives them. */
  points: string[];
  /** The range on screen. */
  range: { from: string; to: string };
  /** The figure on screen is a percentage. */
  rate: boolean;
  /** Largest step, in days, still drawn as one line. */
  gap: number;
}

/**
 * A series read at each date. The transform runs over the whole history and
 * the reading comes after it, so a year-over-year change is read at the date
 * like any published figure. The first point is where a comparison starts from,
 * wherever the range does: base 100 is what it reads, so it is exactly 100,
 * and a running total adds what comes after it, so it is exactly zero and
 * each change is what was added between two points.
 */
export function compareColumn(column: Column, { transform, frequency, points, range, rate, gap }: CompareOptions): ComparedSeries {
  const days = points.map(dayNumber);
  const first = days[0] ?? 0;
  const last = days[days.length - 1] ?? first;
  const fromDay = Math.min(dayNumber(range.from), first);
  const toDay = Math.max(dayNumber(range.to), last);
  const start = Math.min(fromDay, column.days[0] ?? fromDay);
  // Null when the series starts after the first point. That point then has no datum, and not a zero.
  const before = valueAt(column, first);
  const origin = transform === "cumsum" ? before : null;
  const read = transform === "level" ? column : transform === "cumsum" ? runningTotal(column, frequency, first, toDay, origin) : transformColumn(column, transform, frequency, start, toDay, first, "last");
  const readings = days.map((day, position): CompareReading => {
    const found = valueAt(read, day);
    const point = finite(found) ? found : null;
    if (origin && position === 0) return { date: points[position] as string, day, point, stale: false, origin: true };
    return { date: points[position] as string, day, point, stale: point != null && day - point.day > gap };
  });
  const base = transform === "index" || (transform === "cumsum" && !origin) ? (before ?? valueAfter(column, first, toDay)) : null;
  return { readings, ...changesOf(readings.map((item) => item.point), changeKind(transform, rate)), base: base ? { day: base.day } : null };
}

/** What a series adds up to after a day. The zero goes on the last observation left out, so two dates with nothing new between them read the same one. */
function runningTotal(column: Column, frequency: Frequency, after: number, toDay: number, origin: { day: number } | null): Column {
  const sum = transformColumn(column, "cumsum", frequency, after + 1, toDay);
  return origin ? { days: [origin.day, ...sum.days], values: [0, ...sum.values] } : sum;
}

/** The first observation after a date, which is where a series that starts after the first point is read from. */
function valueAfter(column: Column, day: number, limit: number): { day: number } | null {
  for (let index = 0; index < column.days.length; index += 1) {
    const found = column.days[index] ?? 0;
    if (found > day) return found <= limit ? { day: found } : null;
  }
  return null;
}

// ── Stretches between points ───────────────────────────────────────────────

/**
 * The time between two points. A correlation, a sum of flows or an average
 * needs a stretch of time and not a date, so those are read once per stretch.
 * A stretch takes what comes after its first day, up to its last day: no
 * observation is in two stretches.
 */
export interface CompareStretch {
  from: string;
  to: string;
  /** Positions of its two points. The stretch before the first point has -1 as `start`. */
  start: number;
  end: number;
  days: number;
  /** Its length in average months. Sums over stretches of different length are compared per month. */
  months: number;
}

function stretch(from: string, to: string, start: number, end: number): CompareStretch {
  const days = dayNumber(to) - dayNumber(from);
  return { from, to, start, end, days, months: days / (365.25 / 12) };
}

/**
 * One stretch between each point and the next. Two points leave only one, and
 * one figure alone compares nothing, so the same number of days before the
 * first point goes with it.
 */
export function compareStretches(points: string[]): CompareStretch[] {
  const [a, b] = points;
  if (a == null || b == null) return [];
  const between = points.slice(1).map((to, position) => stretch(points[position] as string, to, position, position + 1));
  if (points.length > 2) return between;
  return [stretch(isoDay(2 * dayNumber(a) - dayNumber(b)), a, -1, 0), ...between];
}

/** The periods of a series that fall in a stretch: the ones after the period of its first day, up to the period of its last. */
export function cutStretch(data: Bucketed, { from, to }: Pick<CompareStretch, "from" | "to">): Bucketed {
  const after = bucketOf(dayNumber(from), data.frequency);
  const until = bucketOf(dayNumber(to), data.frequency);
  const buckets: number[] = [];
  const values: number[] = [];
  data.buckets.forEach((bucket, index) => {
    if (bucket <= after || bucket > until) return;
    buckets.push(bucket);
    values.push(data.values[index] ?? Number.NaN);
  });
  return { frequency: data.frequency, buckets, values };
}

// ── Flows over each stretch ────────────────────────────────────────────────

/**
 * `move`: a signed line, positive when it adds to the account. `in` and `out`:
 * a line of a ledger, always positive. `result`: a balance or the change of a
 * stock, with its own sign. `rest`: what the published lines leave unexplained.
 */
export type FlowSide = "move" | "in" | "out" | "result" | "rest";

export interface FlowAmount {
  total: number;
  /** Months of the stretch the source has published. A sum over fewer months is a smaller sum, so the comparison is per month. */
  months: number;
  perMonth: number | null;
}

export interface FlowRow {
  id: string;
  /** Both names when the line changes its name with its sign: a rise in one stretch and a fall in another. */
  label: string;
  side: FlowSide;
  unit?: CircuitUnit;
  /** The group it is a part of, which is a row of its own. */
  parent?: string;
  /** One per stretch. Null when the source has nothing there, or, in a ledger, when the line adds up to zero or less. */
  amounts: Array<FlowAmount | null>;
}

interface ReadLine {
  label: string;
  side: FlowSide;
  value: number;
  unit?: CircuitUnit;
  parent?: string;
  seriesIds: string[];
  /** On the money map, the way the money went. A line that turned around is negative against the first stretch that has it. */
  way?: string;
}

function linesOf(graph: FlowGraph): Map<string, ReadLine> {
  const lines = new Map<string, ReadLine>();
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  if (graph.flow === "circuit") {
    for (const link of graph.links) {
      const rest = /^(rest\..+)\.(in|out)$/.exec(link.id ?? "");
      lines.set(rest?.[1] ?? link.id ?? `${link.source}>${link.target}`, {
        label: link.label ?? link.id ?? "",
        side: rest ? "rest" : "move",
        value: rest?.[2] === "out" ? -link.value : link.value,
        unit: link.unit,
        seriesIds: link.seriesIds ?? [],
        ...(rest ? {} : { way: `${link.source}>${link.target}` }),
      });
    }
    return lines;
  }
  const hub = graph.nodes.find((node) => node.role === "hub")?.id;
  const ledger = graph.flow === "fiscal" || graph.flow === "debt";
  let interest = 0;
  for (const link of graph.links) {
    const incoming = link.target === hub;
    const outside = incoming || link.source === hub;
    // Off the hub, a link joins a group to one of its lines, or pays the interest out of the balance and the financing.
    const target = nodes.get(link.target);
    const grouped = nodes.get(link.source)?.role === "group" || target?.role === "group";
    if (!outside && !grouped && target?.role !== "use") continue;
    const id = outside ? (incoming ? link.source : link.target) : target?.role === "group" ? link.source : link.target;
    const node = nodes.get(id);
    if (!node) continue;
    if (!outside && !grouped) interest += link.value;
    const signed = incoming ? link.value : -link.value;
    const known = lines.get(id);
    if (known && !outside && !grouped) {
      known.value += link.value;
      continue;
    }
    const entering = incoming || (!outside && target?.role === "group");
    const side: FlowSide = node.role === "remainder" ? "rest" : node.role === "result" ? "result" : ledger ? (entering ? "in" : "out") : "move";
    lines.set(id, {
      label: node.label,
      side,
      // A surplus leaves the account to be a balance: as a result it is positive.
      value: side === "result" ? -signed : side === "in" || side === "out" ? link.value : signed,
      seriesIds: node.seriesIds ?? [],
      ...(grouped && !outside ? { parent: target?.role === "group" ? link.target : link.source } : {}),
    });
  }
  // The graph draws the financial balance only as the part that pays the interest. Its figure is the balance less all of it.
  const final = nodes.get("final");
  if (final) lines.set("final", { label: final.label, side: "result", value: (lines.get("balance")?.value ?? 0) - interest, seriesIds: [] });
  return lines;
}

const MONTHS_PER: Record<Exclude<Frequency, "D">, number> = { M: 1, Q: 3, S: 6, A: 12 };

/** Months of a stretch that a source has published, by the series that has the most. */
function publishedMonths(index: SeriesIndex, ids: string[], { from, to }: Pick<CompareStretch, "from" | "to">): number {
  const [fromDay, toDay] = [dayNumber(from), dayNumber(to)];
  let most = 0;
  for (const id of ids) {
    const column = index.column(id);
    const frequency = index.get(id)?.frequency;
    if (!column || !frequency || column.days.length === 0) continue;
    if (frequency === "D") {
      const start = Math.max(fromDay, (column.days[0] ?? fromDay) - 1);
      const end = Math.min(toDay, column.days[column.days.length - 1] ?? toDay);
      most = Math.max(most, (end - start) / (365.25 / 12));
    } else {
      most = Math.max(most, (indexAtOrBefore(column.days, toDay) - indexAtOrBefore(column.days, fromDay)) * MONTHS_PER[frequency]);
    }
  }
  return most;
}

/** The lines of a money flow, summed over each stretch. The lines of the last stretch come first, in the order of its graph. */
export function compareFlow(index: SeriesIndex, flow: FlowId, stretches: Array<Pick<CompareStretch, "from" | "to">>, locale: "es" | "en"): { rows: FlowRow[]; graphs: FlowGraph[] } {
  // A monthly flow is dated on the first day of its month, and a graph counts every month dated in its range, both ends
  // included. A point on that day would put the month in two stretches, so an all-monthly graph starts a day later.
  const monthly = flowSeriesIds(flow).every((id) => index.get(id)?.frequency !== "D");
  const graphs = stretches.map(({ from, to }) => buildFlow(index, flow, { from: monthly ? isoDay(dayNumber(from) + 1) : from, to }, locale));
  const read = graphs.map(linesOf);
  const ids = [...new Set([...read].reverse().flatMap((lines) => [...lines.keys()]))];
  const rows = ids.map((id): FlowRow => {
    const found = read.map((lines) => lines.get(id));
    const present = found.filter((line) => line != null);
    const model = present[0] as ReadLine;
    const way = model.way;
    const labels = [...new Set(present.map((line) => line.label))];
    const seriesIds = [...new Set(present.flatMap((line) => line.seriesIds))];
    const signed = model.side === "move" || model.side === "rest" || model.side === "result";
    return {
      id,
      label: labels.join(" / "),
      side: model.side,
      ...(model.unit ? { unit: model.unit } : {}),
      ...(model.parent ? { parent: model.parent } : {}),
      amounts: found.map((line, position) => {
        const graph = graphs[position] as FlowGraph;
        const months = publishedMonths(index, seriesIds.length > 0 ? seriesIds : graph.seriesIds, stretches[position] as CompareStretch);
        // A signed line that was read and is not drawn adds up to zero.
        const quiet = signed && graph.links.length > 0 && !labels.some((label) => graph.missing.includes(label)) && seriesIds.every((series) => graph.seriesIds.includes(series));
        if (!line && !quiet) return null;
        const total = line ? line.value * (way && line.way !== way ? -1 : 1) : 0;
        return { total, months, perMonth: months > 0 ? total / months : null };
      }),
    };
  });
  return { rows, graphs };
}

// ── Moving points ──────────────────────────────────────────────────────────

/**
 * The free day closest to the one wanted. Two points never share a date, so a
 * point dragged over another one passes it instead of falling into it.
 */
export function placeComparePoint(others: string[], day: number, minDay: number, maxDay: number): string {
  const taken = new Set(others.map(dayNumber));
  const wanted = Math.max(minDay, Math.min(maxDay, Math.round(day)));
  for (let step = 0; step <= maxDay - minDay; step += 1) {
    for (const found of [wanted + step, wanted - step]) if (found >= minDay && found <= maxDay && !taken.has(found)) return isoDay(found);
  }
  return isoDay(wanted);
}

/** Where a point added without a date goes: the middle of the widest stretch between points. Null when there is no room for one more. */
export function nextComparePoint(points: string[], minDay: number, maxDay: number): string | null {
  if (points.length >= MAX_COMPARE_POINTS) return null;
  const days = points.map(dayNumber);
  let widest = { size: 0, day: Math.round((minDay + maxDay) / 2) };
  for (let position = 1; position < days.length; position += 1) {
    const from = days[position - 1] as number;
    const size = (days[position] as number) - from;
    if (size > widest.size) widest = { size, day: from + Math.floor(size / 2) };
  }
  const placed = placeComparePoint(points, widest.day, minDay, maxDay);
  return points.includes(placed) ? null : placed;
}

/** A point with a number that stays with it while its date, and so its letter, changes. */
export interface KeptPoint {
  id: number;
  date: string;
}

/**
 * Tells which point each date is, from the points of a moment ago. A date
 * that was there keeps its number. A date that was not there is the point
 * that moved, when one is missing, and a new point otherwise.
 */
export function keepComparePoints(previous: KeptPoint[], dates: string[]): KeptPoint[] {
  const byDate = new Map(previous.map((point) => [point.date, point.id]));
  const moved = previous.filter((point) => !dates.includes(point.date)).map((point) => point.id);
  const used = new Set(previous.map((point) => point.id));
  return dates.map((date) => {
    let id = byDate.get(date) ?? moved.shift();
    if (id == null) {
      id = 0;
      while (used.has(id)) id += 1;
      used.add(id);
    }
    return { id, date };
  });
}
