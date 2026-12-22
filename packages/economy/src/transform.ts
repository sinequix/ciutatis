import type { CombineOp, Transform } from "./dashboard.js";
import type { Frequency } from "./types.js";

/**
 * Views over published series. Nothing here is stored: every function takes
 * columns as they were published and returns a new column for the screen.
 */

export interface Column {
  days: ArrayLike<number>;
  values: ArrayLike<number>;
}

export interface Points {
  days: number[];
  values: number[];
}

/** Largest gap, in days, still read as the same observation one period back. */
const STEP_DAYS: Record<Frequency, number> = { D: 1, M: 31, Q: 92, S: 184, A: 366 };

/** Index of the last entry with day <= `day`, or -1. */
export function indexAtOrBefore(days: ArrayLike<number>, day: number): number {
  let low = 0;
  let high = days.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((days[mid] ?? 0) <= day) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

export function sliceColumn(column: Column, fromDay: number, toDay: number): Points {
  const start = indexAtOrBefore(column.days, fromDay - 1) + 1;
  const end = indexAtOrBefore(column.days, toDay) + 1;
  const days: number[] = [];
  const values: number[] = [];
  for (let index = start; index < end; index += 1) {
    days.push(column.days[index] ?? 0);
    values.push(column.values[index] ?? Number.NaN);
  }
  return { days, values };
}

/**
 * The value read at a date: the last observation on or before it. A monthly
 * series read on the 20th answers with the 1st. Nothing is interpolated.
 */
export function valueAt(column: Column, day: number): { day: number; value: number } | null {
  const index = indexAtOrBefore(column.days, day);
  if (index < 0) return null;
  return { day: column.days[index] ?? 0, value: column.values[index] ?? Number.NaN };
}

/**
 * Combines two series point by point on the days of `a`. For each of those
 * days it reads `b` at the same day, or at its last observation before it when
 * `b` is published less often. A day where `b` is older than `maxLagDays` is
 * left out, so a stale number is never carried forward silently.
 */
export function combineColumns(a: Column, b: Column, op: CombineOp, maxLagDays: number): Points {
  const days: number[] = [];
  const values: number[] = [];
  for (let index = 0; index < a.days.length; index += 1) {
    const day = a.days[index] ?? 0;
    const left = a.values[index] ?? Number.NaN;
    const other = indexAtOrBefore(b.days, day);
    if (other < 0) continue;
    if (day - (b.days[other] ?? 0) > maxLagDays) continue;
    const right = b.values[other] ?? Number.NaN;
    let value: number;
    if (op === "ratio") {
      if (right === 0) continue;
      value = left / right;
    } else if (op === "diff") value = left - right;
    else if (op === "sum") value = left + right;
    else value = left * right;
    if (!Number.isFinite(value)) continue;
    days.push(day);
    values.push(value);
  }
  return { days, values };
}

/**
 * The same columns, cut to the days on which every one of them has a value.
 * Whatever is computed from the result reads closes of one same day: a day one
 * of them did not trade is left out, never filled with the close before it.
 */
export function sharedDays(columns: Column[]): Points[] {
  const [first, ...rest] = columns;
  if (!first) return [];
  const kept: Points[] = columns.map(() => ({ days: [], values: [] }));
  for (let index = 0; index < first.days.length; index += 1) {
    const day = first.days[index] ?? 0;
    const row = [first.values[index] ?? Number.NaN];
    for (const column of rest) {
      const found = indexAtOrBefore(column.days, day);
      row.push(found >= 0 && column.days[found] === day ? (column.values[found] ?? Number.NaN) : Number.NaN);
    }
    if (!row.every(Number.isFinite)) continue;
    row.forEach((value, position) => {
      kept[position]?.days.push(day);
      kept[position]?.values.push(value);
    });
  }
  return kept;
}

/** Combines two daily series only on the days both have a close ("cierres coincidentes"). */
export function combineSameDay(a: Column, b: Column, op: CombineOp): Points {
  const [left, right] = sharedDays([a, b]);
  return left && right ? combineColumns(left, right, op, 0) : { days: [], values: [] };
}

/** How old the second series may be when two frequencies are combined. */
export function combineLag(frequencyB: Frequency): number {
  return frequencyB === "D" ? 7 : STEP_DAYS[frequencyB] + 5;
}

/**
 * Applies a transform over the whole history and then cuts the window, so the
 * first point of the window already has a previous period to compare with.
 * `index` is 100 at `baseDay`. With `baseRule` "first" the base is the first
 * observation on or after that day, so a window opens at 100. With "last" it
 * is the last observation on or before it, which is how a comparison date
 * reads a value, so the index is 100 at the comparison's first point.
 */
export function transformColumn(
  column: Column,
  transform: Transform,
  frequency: Frequency,
  fromDay: number,
  toDay: number,
  baseDay: number = fromDay,
  baseRule: "first" | "last" = "first",
): Points {
  if (transform === "level") return sliceColumn(column, fromDay, toDay);

  if (transform === "index") {
    const window = sliceColumn(column, fromDay, toDay);
    const base = (baseRule === "last" ? valueAt(column, baseDay) : null) ?? firstAtOrAfter(column, baseDay, toDay);
    if (!base || base.value === 0) return { days: [], values: [] };
    return { days: window.days, values: window.values.map((value) => (value / base.value) * 100) };
  }

  if (transform === "cumsum") {
    const window = sliceColumn(column, fromDay, toDay);
    let total = 0;
    return { days: window.days, values: window.values.map((value) => (total += value)) };
  }

  const days: number[] = [];
  const values: number[] = [];
  const start = indexAtOrBefore(column.days, fromDay - 1) + 1;
  const end = indexAtOrBefore(column.days, toDay) + 1;
  for (let index = start; index < end; index += 1) {
    const day = column.days[index] ?? 0;
    const value = column.values[index] ?? Number.NaN;
    let previous: number | undefined;
    if (transform === "yoy") {
      const back = indexAtOrBefore(column.days, day - 365);
      // A year back must land on the same period: within a week for daily data, within a month otherwise.
      const tolerance = frequency === "D" ? 7 : 31;
      if (back >= 0 && day - 365 - (column.days[back] ?? 0) <= tolerance) previous = column.values[back];
    } else if (index > 0) {
      // A previous observation further away than one period is a gap, not a change.
      const gap = day - (column.days[index - 1] ?? 0);
      const limit = frequency === "D" ? 10 : STEP_DAYS[frequency] + 5;
      if (gap <= limit) previous = column.values[index - 1];
    }
    if (previous == null || !Number.isFinite(previous)) continue;
    if (transform === "diff") {
      days.push(day);
      values.push(value - previous);
    } else if (previous !== 0) {
      days.push(day);
      values.push((value / previous - 1) * 100);
    }
  }
  return { days, values };
}

function firstAtOrAfter(column: Column, day: number, limitDay: number): { day: number; value: number } | null {
  const index = indexAtOrBefore(column.days, day - 1) + 1;
  if (index >= column.days.length) return null;
  const found = column.days[index] ?? 0;
  if (found > limitDay) return null;
  return { day: found, value: column.values[index] ?? Number.NaN };
}

/**
 * Keeps the shape of a long line with far fewer points: each bucket keeps its
 * first, lowest, highest and last observation. Peaks survive, which a plain
 * every-nth sample would drop.
 */
export function decimate(points: Points, maxPoints: number): Points {
  const length = points.days.length;
  if (length <= maxPoints || maxPoints < 8) return points;
  const buckets = Math.floor(maxPoints / 4);
  const size = length / buckets;
  const days: number[] = [];
  const values: number[] = [];
  for (let bucket = 0; bucket < buckets; bucket += 1) {
    const start = Math.floor(bucket * size);
    const end = Math.min(length, Math.floor((bucket + 1) * size));
    if (start >= end) continue;
    let low = start;
    let high = start;
    for (let index = start; index < end; index += 1) {
      if ((points.values[index] ?? 0) < (points.values[low] ?? 0)) low = index;
      if ((points.values[index] ?? 0) > (points.values[high] ?? 0)) high = index;
    }
    const picked = [...new Set([start, low, high, end - 1])].sort((a, b) => a - b);
    for (const index of picked) {
      days.push(points.days[index] ?? 0);
      values.push(points.values[index] ?? Number.NaN);
    }
  }
  return { days, values };
}

/** Largest step, in days, still drawn as one line. A longer step is a gap in the source. */
export function gapLimit(frequency: Frequency): number {
  if (frequency === "D") return 12;
  return STEP_DAYS[frequency] * 2 + 5;
}
