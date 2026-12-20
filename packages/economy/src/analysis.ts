import type { Transform } from "./dashboard.js";
import { transformColumn, type Column, type Points } from "./transform.js";
import type { Frequency } from "./types.js";

/**
 * Arithmetic that reads two or more published series together: a common
 * calendar, a correlation, a fitted line, a window around a date. Every
 * result carries the number of periods it used, so a figure built on six
 * quarters is never shown like one built on two hundred months. None of this
 * says what caused what.
 */

/** Finest first. Two series are read together on the coarser of their calendars. */
export const FREQUENCY_ORDER: Frequency[] = ["D", "M", "Q", "S", "A"];

export function coarsest(frequencies: Frequency[]): Frequency {
  let rank = 0;
  for (const frequency of frequencies) rank = Math.max(rank, FREQUENCY_ORDER.indexOf(frequency));
  return FREQUENCY_ORDER[rank] ?? "D";
}

/** Periods in a year, used to label a lag or a window. */
export const PERIODS_PER_YEAR: Record<Frequency, number> = { D: 365, M: 12, Q: 4, S: 2, A: 1 };

function civil(day: number): { year: number; month: number } {
  const z = day + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const month = mp < 10 ? mp + 3 : mp - 9;
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month };
}

function daysFromCivil(year: number, month: number, date: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + date - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

const MONTHS_IN: Record<Exclude<Frequency, "D">, number> = { M: 1, Q: 3, S: 6, A: 12 };

/** The period a day falls in, as a running number: months since year 0 for monthly data, and so on. */
export function bucketOf(day: number, frequency: Frequency): number {
  if (frequency === "D") return day;
  const { year, month } = civil(day);
  return Math.floor((year * 12 + month - 1) / MONTHS_IN[frequency]);
}

/** First day of a period. */
export function bucketDay(bucket: number, frequency: Frequency): number {
  if (frequency === "D") return bucket;
  const months = bucket * MONTHS_IN[frequency];
  return daysFromCivil(Math.floor(months / 12), (months % 12) + 1, 1);
}

/** A series on a period calendar: one value per period, in order. */
export interface Bucketed {
  frequency: Frequency;
  buckets: number[];
  values: number[];
}

/**
 * Puts a series on a coarser calendar: the value of a period is the mean of
 * the observations published inside it. A series already on that calendar
 * keeps its values. A period with no observation is left out, never filled.
 */
export function resample(column: Column, to: Frequency): Bucketed {
  const buckets: number[] = [];
  const values: number[] = [];
  let current: number | null = null;
  let total = 0;
  let count = 0;
  const flush = () => {
    if (current != null && count > 0) {
      buckets.push(current);
      values.push(total / count);
    }
  };
  for (let index = 0; index < column.days.length; index += 1) {
    const value = column.values[index] ?? Number.NaN;
    if (!Number.isFinite(value)) continue;
    const bucket = bucketOf(column.days[index] ?? 0, to);
    if (bucket !== current) {
      flush();
      current = bucket;
      total = 0;
      count = 0;
    }
    total += value;
    count += 1;
  }
  flush();
  return { frequency: to, buckets, values };
}

/**
 * A series on the calendar `to`, with the transform applied on that calendar
 * and cut to the window. A year-over-year change of a daily series read with a
 * quarterly one is the change of its quarterly mean.
 */
export function alignedSeries(column: Column, to: Frequency, transform: Transform, fromDay: number, toDay: number): Bucketed {
  const coarse = resample(column, to);
  const asColumn: Column = { days: coarse.buckets.map((bucket) => bucketDay(bucket, to)), values: coarse.values };
  const from = bucketDay(bucketOf(fromDay, to), to);
  const points = transformColumn(asColumn, transform, to, from, toDay, from, "first");
  return { frequency: to, buckets: points.days.map((day) => bucketOf(day, to)), values: points.values };
}

export interface Pair {
  /** First day of the period `x` is read in. */
  day: number;
  x: number;
  y: number;
}

/**
 * Joins two series period by period. With a positive `lag`, `y` is read that
 * many periods after `x`, so the pair asks whether `x` moves first.
 */
export function pairUp(x: Bucketed, y: Bucketed, lag = 0): Pair[] {
  const other = new Map<number, number>();
  for (let index = 0; index < y.buckets.length; index += 1) other.set(y.buckets[index] ?? 0, y.values[index] ?? Number.NaN);
  const pairs: Pair[] = [];
  for (let index = 0; index < x.buckets.length; index += 1) {
    const bucket = x.buckets[index] ?? 0;
    const left = x.values[index] ?? Number.NaN;
    const right = other.get(bucket + lag);
    if (right == null || !Number.isFinite(left) || !Number.isFinite(right)) continue;
    pairs.push({ day: bucketDay(bucket, x.frequency), x: left, y: right });
  }
  return pairs;
}

export interface Fit {
  /** Periods where both series have a value. */
  n: number;
  /** Pearson correlation, from -1 to 1. */
  r: number;
  r2: number;
  /** y = intercept + slope × x, by least squares. */
  slope: number;
  intercept: number;
}

/** Fewer pairs than this and no correlation is reported. */
export const MIN_PAIRS = 6;

/** Null when there are too few pairs or one of the series does not move. */
export function linearFit(pairs: Pair[]): Fit | null {
  const n = pairs.length;
  if (n < MIN_PAIRS) return null;
  let sumX = 0;
  let sumY = 0;
  for (const pair of pairs) {
    sumX += pair.x;
    sumY += pair.y;
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const pair of pairs) {
    const dx = pair.x - meanX;
    const dy = pair.y - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  if (sxx <= 0 || syy <= 0) return null;
  const r = Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
  const slope = sxy / sxx;
  return { n, r, r2: r * r, slope, intercept: meanY - slope * meanX };
}

export interface Regression {
  /** Periods where the explained series and every explaining one have a value. */
  n: number;
  /** The constant first, then one coefficient per explaining series, in the order given. */
  coefficients: number[];
  /** Standard error of each coefficient, in the same order. */
  errors: number[];
  /** Coefficient over its standard error. */
  t: number[];
  r2: number;
  /** R² penalised by the number of explaining series. */
  adjustedR2: number;
  fitted: number[];
  residuals: number[];
}

/** A fit is reported only with this many periods for each explaining series, and never with fewer than a correlation needs. */
export const MIN_PERIODS_PER_REGRESSOR = 5;

/**
 * Least squares of `y` on a constant and the columns of `xs`, over rows that
 * are already complete. Null when there are too few rows, `y` does not move,
 * or the explaining series repeat each other (one is a combination of the
 * rest), where no single set of coefficients is the answer.
 */
export function leastSquares(y: number[], xs: number[][]): Regression | null {
  const n = y.length;
  const k = xs.length + 1;
  if (xs.length === 0 || xs.some((column) => column.length !== n)) return null;
  if (n < Math.max(MIN_PAIRS, MIN_PERIODS_PER_REGRESSOR * xs.length) || n <= k) return null;
  // Each column is centred and scaled first, so pesos in millions next to a rate in percent do not lose precision.
  const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / n;
  const spread = (values: number[], centre: number) => Math.sqrt(values.reduce((total, value) => total + (value - centre) ** 2, 0) / n);
  const meanY = mean(y);
  const means = xs.map(mean);
  const spreads = xs.map((column, index) => spread(column, means[index] as number));
  if (spreads.some((value) => !(value > 0))) return null;
  const z = xs.map((column, index) => column.map((value) => (value - (means[index] as number)) / (spreads[index] as number)));
  const size = xs.length;
  // Normal equations of the scaled columns: their correlation matrix against the centred y.
  const matrix = Array.from({ length: size }, (_, row) =>
    Array.from({ length: size + 1 }, (_, column) => {
      const left = z[row] as number[];
      if (column === size) return left.reduce((total, value, index) => total + value * ((y[index] as number) - meanY), 0) / n;
      const right = z[column] as number[];
      return left.reduce((total, value, index) => total + value * (right[index] as number), 0) / n;
    }),
  );
  const inverse = invert(matrix.map((row) => row.slice(0, size)));
  if (!inverse) return null;
  const scaled = inverse.map((row) => row.reduce((total, value, index) => total + value * ((matrix[index] as number[])[size] as number), 0));
  const slopes = scaled.map((value, index) => value / (spreads[index] as number));
  const intercept = meanY - slopes.reduce((total, value, index) => total + value * (means[index] as number), 0);
  const fitted = y.map((_, row) => intercept + slopes.reduce((total, value, index) => total + value * ((xs[index] as number[])[row] as number), 0));
  const residuals = y.map((value, row) => value - (fitted[row] as number));
  const sse = residuals.reduce((total, value) => total + value * value, 0);
  const sst = y.reduce((total, value) => total + (value - meanY) ** 2, 0);
  if (!(sst > 0)) return null;
  const variance = sse / (n - k);
  // Var(b) = s² (X'X)⁻¹. For the scaled columns X'X = n × the matrix inverted above.
  const slopeErrors = slopes.map((_, index) => Math.sqrt((variance * ((inverse[index] as number[])[index] as number)) / n) / (spreads[index] as number));
  let interceptVariance = variance / n;
  for (let a = 0; a < size; a += 1) {
    for (let b = 0; b < size; b += 1) {
      interceptVariance +=
        ((means[a] as number) * (means[b] as number) * variance * ((inverse[a] as number[])[b] as number)) / (n * (spreads[a] as number) * (spreads[b] as number));
    }
  }
  const coefficients = [intercept, ...slopes];
  const errors = [Math.sqrt(Math.max(0, interceptVariance)), ...slopeErrors];
  const r2 = Math.max(0, 1 - sse / sst);
  return {
    n,
    coefficients,
    errors,
    t: coefficients.map((value, index) => ((errors[index] as number) > 0 ? value / (errors[index] as number) : Number.NaN)),
    r2,
    adjustedR2: 1 - ((1 - r2) * (n - 1)) / (n - k),
    fitted,
    residuals,
  };
}

export interface AlignedRegression extends Regression {
  /** First day of each period the fit used, in order. */
  days: number[];
  /** The explained series over those periods. */
  actual: number[];
}

/**
 * Explains the first series with the others, over the periods where all of
 * them have a value. The series are already on one calendar (`alignedSeries`).
 * Null on the same grounds as `leastSquares`.
 */
export function regressSeries(explained: Bucketed, explaining: Bucketed[]): AlignedRegression | null {
  const lookups = explaining.map((series) => {
    const byBucket = new Map<number, number>();
    for (let index = 0; index < series.buckets.length; index += 1) byBucket.set(series.buckets[index] ?? 0, series.values[index] ?? Number.NaN);
    return byBucket;
  });
  const days: number[] = [];
  const actual: number[] = [];
  const columns: number[][] = explaining.map(() => []);
  for (let index = 0; index < explained.buckets.length; index += 1) {
    const bucket = explained.buckets[index] ?? 0;
    const value = explained.values[index] ?? Number.NaN;
    const others = lookups.map((byBucket) => byBucket.get(bucket));
    if (!Number.isFinite(value) || others.some((other) => other == null || !Number.isFinite(other))) continue;
    days.push(bucketDay(bucket, explained.frequency));
    actual.push(value);
    others.forEach((other, position) => (columns[position] as number[]).push(other as number));
  }
  const regression = leastSquares(actual, columns);
  return regression ? { ...regression, days, actual } : null;
}

export interface TrendProjection {
  /** The fitted line over the periods it was fitted on. */
  fitted: Points;
  /** The same line continued past the last period. Its first point is the line at the last period, so the two join. */
  ahead: Points;
  /** Change of the line from one period to the next, in the unit of the series. */
  slope: number;
  r2: number;
  n: number;
}

/**
 * The straight line that fits a series over the periods given, continued
 * `periods` further. The line knows nothing but those past values: it is what
 * the series would do if it kept the average pace of the range, which no
 * series owes anyone. Null with too few periods or a series that does not move.
 */
export function projectTrend(points: Points, frequency: Frequency, periods: number): TrendProjection | null {
  const n = points.days.length;
  if (periods < 1) return null;
  const regression = leastSquares(
    points.values,
    [points.values.map((_, position) => position)],
  );
  if (!regression) return null;
  const intercept = regression.coefficients[0] as number;
  const slope = regression.coefficients[1] as number;
  const last = points.days[n - 1] as number;
  // A daily series moves by sessions: the step ahead is the average gap between the observations fitted.
  const step = frequency === "D" ? Math.max(1, (last - (points.days[0] as number)) / (n - 1)) : 0;
  const days = [last];
  const values = [intercept + slope * (n - 1)];
  for (let ahead = 1; ahead <= periods; ahead += 1) {
    days.push(frequency === "D" ? Math.round(last + step * ahead) : bucketDay(bucketOf(last, frequency) + ahead, frequency));
    values.push(intercept + slope * (n - 1 + ahead));
  }
  return { fitted: { days: [...points.days], values: regression.fitted }, ahead: { days, values }, slope, r2: regression.r2, n };
}

/** The inverse of a small symmetric matrix by Gauss-Jordan with pivoting. Null when it is singular or close to it. */
function invert(matrix: number[][]): number[][] | null {
  const size = matrix.length;
  const work = matrix.map((row, index) => [...row, ...Array.from({ length: size }, (_, column) => (column === index ? 1 : 0))]);
  for (let column = 0; column < size; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < size; row += 1) {
      if (Math.abs((work[row] as number[])[column] as number) > Math.abs((work[pivot] as number[])[column] as number)) pivot = row;
    }
    const lead = (work[pivot] as number[])[column] as number;
    // The columns are scaled to unit variance, so a pivot this small means one series is the others combined.
    if (Math.abs(lead) < 1e-8) return null;
    [work[column], work[pivot]] = [work[pivot] as number[], work[column] as number[]];
    const top = work[column] as number[];
    for (let index = 0; index < top.length; index += 1) top[index] = (top[index] as number) / lead;
    for (let row = 0; row < size; row += 1) {
      if (row === column) continue;
      const line = work[row] as number[];
      const factor = line[column] as number;
      if (factor === 0) continue;
      for (let index = 0; index < line.length; index += 1) line[index] = (line[index] as number) - factor * (top[index] as number);
    }
  }
  return work.map((row) => row.slice(size));
}

export interface LagPoint {
  lag: number;
  r: number | null;
  n: number;
}

/** The correlation at each lag from -maxLag to maxLag. A positive lag reads `y` after `x`. */
export function lagProfile(x: Bucketed, y: Bucketed, maxLag: number): LagPoint[] {
  const profile: LagPoint[] = [];
  for (let lag = -maxLag; lag <= maxLag; lag += 1) {
    const pairs = pairUp(x, y, lag);
    profile.push({ lag, r: linearFit(pairs)?.r ?? null, n: pairs.length });
  }
  return profile;
}

/** The lag with the strongest correlation, by absolute value. Null when no lag has enough pairs. */
export function strongestLag(profile: LagPoint[]): LagPoint | null {
  let best: LagPoint | null = null;
  for (const point of profile) {
    if (point.r == null) continue;
    if (!best || Math.abs(point.r) > Math.abs(best.r ?? 0)) best = point;
  }
  return best;
}

/** The correlation over a moving window of `window` pairs, dated at the window's last pair. */
export function rollingCorrelation(pairs: Pair[], window: number): Points {
  const days: number[] = [];
  const values: number[] = [];
  if (window < MIN_PAIRS) return { days, values };
  for (let end = window; end <= pairs.length; end += 1) {
    const fit = linearFit(pairs.slice(end - window, end));
    const last = pairs[end - 1];
    if (!fit || !last) continue;
    days.push(last.day);
    values.push(fit.r);
  }
  return { days, values };
}

/** Every pair of series against each other. The diagonal is null. */
export function correlationMatrix(series: Bucketed[]): Array<Array<Pick<Fit, "r" | "n"> | null>> {
  return series.map((row, i) =>
    series.map((column, j) => {
      if (i === j) return null;
      const fit = linearFit(pairUp(row, column));
      return fit ? { r: fit.r, n: fit.n } : null;
    }),
  );
}

export interface EventPath {
  /** Periods from the event: -3 is three periods before it, 0 is the period it falls in. */
  offsets: number[];
  values: Array<number | null>;
  /** The value read as 100 when `indexed` is on: the last period before the event. */
  base: { day: number; value: number } | null;
  /** Mean of the periods before the event and of the periods after it. The event's own period is in neither. */
  before: { mean: number; n: number } | null;
  after: { mean: number; n: number } | null;
}

/**
 * The path of a series around a date, in periods of the series' calendar.
 * With `indexed`, every value is divided by the last period before the event
 * and multiplied by 100, so paths around different dates can be laid over
 * each other. It describes what happened before and after. It does not say
 * the event is the reason.
 */
export function eventPath(series: Bucketed, eventDay: number, before: number, after: number, indexed: boolean): EventPath {
  const at = bucketOf(eventDay, series.frequency);
  const lookup = new Map<number, number>();
  for (let index = 0; index < series.buckets.length; index += 1) lookup.set(series.buckets[index] ?? 0, series.values[index] ?? Number.NaN);
  // Daily data has no row on a weekend or a holiday, so a day reads its last published value within a week.
  const reach = series.frequency === "D" ? 7 : 0;
  const read = (bucket: number): number | null => {
    for (let back = 0; back <= reach; back += 1) {
      const value = lookup.get(bucket - back);
      if (value != null && Number.isFinite(value)) return value;
    }
    return null;
  };
  let base: EventPath["base"] = null;
  for (let back = 1; back <= 3 && !base; back += 1) {
    const value = read(at - back);
    if (value != null) base = { day: bucketDay(at - back, series.frequency), value };
  }
  const scale = indexed ? (base && base.value !== 0 ? 100 / base.value : null) : 1;
  const offsets: number[] = [];
  const values: Array<number | null> = [];
  const sides = { before: { total: 0, n: 0 }, after: { total: 0, n: 0 } };
  for (let offset = -before; offset <= after; offset += 1) {
    const raw = read(at + offset);
    const value = raw != null && scale != null ? raw * scale : null;
    offsets.push(offset);
    values.push(value);
    if (value == null || offset === 0) continue;
    const side = offset < 0 ? sides.before : sides.after;
    side.total += value;
    side.n += 1;
  }
  const mean = (side: { total: number; n: number }) => (side.n > 0 ? { mean: side.total / side.n, n: side.n } : null);
  return { offsets, values, base, before: mean(sides.before), after: mean(sides.after) };
}

export interface SeasonGrid {
  /** Columns in a year: 12 for months, 4 for quarters, 2 for half-years. */
  columns: number;
  years: number[];
  /** One row per year, one cell per column. Null where the source has nothing. */
  cells: Array<Array<number | null>>;
  min: number;
  max: number;
}

/** A series laid out as years by periods of the year. Daily data is read as monthly means. */
export function seasonGrid(series: Bucketed): SeasonGrid | null {
  const frequency = series.frequency;
  if (frequency === "D" || series.buckets.length === 0) return null;
  const columns = PERIODS_PER_YEAR[frequency];
  const byYear = new Map<number, Array<number | null>>();
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < series.buckets.length; index += 1) {
    const bucket = series.buckets[index] ?? 0;
    const value = series.values[index] ?? Number.NaN;
    if (!Number.isFinite(value)) continue;
    const year = Math.floor(bucket / columns);
    let row = byYear.get(year);
    if (!row) {
      row = Array.from({ length: columns }, () => null);
      byYear.set(year, row);
    }
    row[bucket - year * columns] = value;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  if (byYear.size === 0) return null;
  const years = [...byYear.keys()].sort((a, b) => a - b);
  return { columns, years, cells: years.map((year) => byYear.get(year) ?? []), min, max };
}
