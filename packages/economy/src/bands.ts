import { BAND_LEVELS, type BandsSpec, type SeriesRef } from "./dashboard.js";
import { parseFormula } from "./formula.js";
import type { Points } from "./transform.js";
import type { SeriesMeta } from "./types.js";

/**
 * Mean and ±kσ of a series, and the ratio of two series they are usually read
 * on. Every number here is a reading of the past, computed for the screen.
 * None of it is data, and none of it says what the series does next.
 */

/** The lines of one level. A point without a band holds NaN in both. */
export interface SigmaLevel {
  level: BandsSpec["levels"][number];
  upper: number[];
  lower: number[];
}

export interface SigmaBands {
  days: number[];
  values: number[];
  /** NaN where the point has no band. */
  mean: number[];
  /** Sample standard deviation (n − 1). NaN where the point has no band. */
  sd: number[];
  levels: SigmaLevel[];
  /** Observations shown. A static band reads all of them; a rolling one reads `window` before each. */
  n: number;
  /** The last observation against its own band. `z` is null when there is no band or it has no width. */
  last: { day: number; value: number; mean: number | null; sd: number | null; z: number | null } | null;
}

/** Mean and sample σ of `values[start … end − 1]`. Fewer than two values have no σ. */
function moments(values: number[], start: number, end: number): { mean: number; sd: number } {
  const count = end - start;
  if (count < 2) return { mean: Number.NaN, sd: Number.NaN };
  let total = 0;
  for (let index = start; index < end; index += 1) total += values[index] as number;
  const mean = total / count;
  let squares = 0;
  for (let index = start; index < end; index += 1) squares += ((values[index] as number) - mean) ** 2;
  const sd = Math.sqrt(squares / (count - 1));
  // Equal values can leave a residue of rounding in the mean. That is not a spread.
  return { mean, sd: sd <= Math.abs(mean) * 1e-12 ? 0 : sd };
}

/**
 * The bands of a series over the points from `fromDay` on (all of them when it
 * is absent). Points before `fromDay` are not shown: they only fill the first
 * rolling windows, so a band can start at the left edge.
 *
 * - `static`: one mean and one σ over the points shown.
 * - `rolling`: for point i, the mean and σ of the `window` observations before
 *   it (i − window … i − 1), so an observation is never inside its own band. A
 *   point without a full window has none.
 */
export function sigmaBands(points: Points, spec: BandsSpec, fromDay: number = Number.NEGATIVE_INFINITY): SigmaBands {
  const days: number[] = [];
  const values: number[] = [];
  points.days.forEach((day, index) => {
    const value = points.values[index];
    if (value == null || !Number.isFinite(value)) return;
    days.push(day);
    values.push(value);
  });
  let start = 0;
  while (start < days.length && (days[start] as number) < fromDay) start += 1;

  const shownDays = days.slice(start);
  const shownValues = values.slice(start);
  const whole = spec.mode === "static" ? moments(values, start, values.length) : null;
  const mean: number[] = [];
  const sd: number[] = [];
  for (let index = start; index < days.length; index += 1) {
    const own = whole ?? (index >= spec.window ? moments(values, index - spec.window, index) : { mean: Number.NaN, sd: Number.NaN });
    mean.push(own.mean);
    sd.push(own.sd);
  }
  const levels = BAND_LEVELS.filter((level) => spec.levels.includes(level)).map((level) => ({
    level,
    upper: mean.map((value, index) => value + level * (sd[index] as number)),
    lower: mean.map((value, index) => value - level * (sd[index] as number)),
  }));

  const end = shownDays.length - 1;
  const value = shownValues[end];
  const lastMean = mean[end];
  const lastSd = sd[end];
  const has = lastMean != null && Number.isFinite(lastMean) && lastSd != null && Number.isFinite(lastSd);
  return {
    days: shownDays,
    values: shownValues,
    mean,
    sd,
    levels,
    n: shownDays.length,
    last:
      value == null
        ? null
        : {
            day: shownDays[end] as number,
            value,
            mean: has ? lastMean : null,
            sd: has ? lastSd : null,
            z: has && lastSd > 0 ? (value - lastMean) / lastSd : null,
          },
  };
}

// ── The ratio of two series ────────────────────────────────────────────────

/** `ratio` is a / b. `spread` is how far a is above b, in percent: (a / b − 1) · 100. */
export type PairForm = "ratio" | "spread";

/** The percentage spread is stored as a formula, in the one spelling the formula parser writes. */
function spreadText(a: string, b: string): string {
  return `([${a}] / [${b}] - 1) * 100`;
}

export function pairRef(a: string, b: string, form: PairForm, label?: string): SeriesRef {
  const named = label ? { label } : {};
  return form === "ratio" ? { op: "ratio", a, b, ...named } : { expr: spreadText(a, b), ...named };
}

/** The two series of a ratio or of a percentage spread, or null when the reference is something else. */
export function pairOf(ref: SeriesRef | undefined): { a: string; b: string; form: PairForm } | null {
  if (!ref || "id" in ref) return null;
  if ("op" in ref) return ref.op === "ratio" ? { a: ref.a, b: ref.b, form: "ratio" } : null;
  const parsed = parseFormula(ref.expr);
  if (!parsed.ok) return null;
  const [a, b] = parsed.ids;
  return a && b && parsed.ids.length === 2 && parsed.text === spreadText(a, b) ? { a, b, form: "spread" } : null;
}

const isBond = (meta: SeriesMeta) => meta.sourceKey.startsWith("bonds/");

/** Two bonds quoted in one unit are read as a spread. Any other pair is read as a plain ratio. */
export function defaultPairForm(a: SeriesMeta, b: SeriesMeta): PairForm {
  return isBond(a) && isBond(b) && a.unit === b.unit ? "spread" : "ratio";
}
