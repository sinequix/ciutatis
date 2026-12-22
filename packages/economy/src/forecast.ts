import { bucketDay, bucketOf } from "./analysis.js";
import type { Points } from "./transform.js";
import type { Frequency } from "./types.js";

/**
 * Forecasts of one published series from its own past, and nothing else: no
 * other series, no calendar of events, no judgement. Each forecast comes with
 * an interval and with the score it would have had on the history already
 * published, measured against repeating the last value (or the value one
 * season back). When nothing beats that, the answer is that baseline and says
 * so. This is not `projectTrend`, which draws a straight line and claims
 * nothing about the future.
 *
 * Every method reads the observations as a sequence. A daily series has no
 * row on weekends and holidays, so one step is one session and not one day,
 * and a missing session is a step that did not happen. Coarser series are
 * different: a missing month would shift every later month of the season, so
 * those are read from their last hole on (see `usableHistory`).
 *
 * The arithmetic is deterministic: parameters come from a fixed grid and a
 * fixed search, so the same history always gives the same forecast.
 */

export type ForecastModel = "naive" | "drift" | "snaive" | "holt" | "holt-damped" | "holt-winters" | "ar";

/** Simplest first. On a tie the simpler method is kept. */
export const FORECAST_MODELS: ForecastModel[] = ["naive", "drift", "snaive", "holt", "holt-damped", "ar", "holt-winters"];

export interface ForecastOptions {
  method: ForecastModel | "auto";
  /** Periods ahead: sessions for daily data, months for monthly data, and so on. */
  horizon: number;
  level: 80 | 95;
}

/** Longest forecast, in periods: about a year of sessions. */
export const MAX_FORECAST = 250;

/** Fewer observations than this and nothing is forecast. */
export const MIN_HISTORY = 24;

/** A seasonal method needs this many full seasons. */
export const MIN_SEASONS = 3;

/** Observations in one season. Daily data is read in weeks of five sessions, annual data has no season. */
export const SEASON: Record<Frequency, number> = { D: 5, M: 12, Q: 4, S: 2, A: 1 };

export interface ForecastScore {
  /**
   * Mean absolute error of the backtest over the average error of the
   * baseline one step ahead (one season ahead for "snaive") in the history
   * before the backtest. It is measured over every step up to the horizon, so
   * a long forecast is above 1 even when it is the best available. Read
   * `relative` to know whether it beats the baseline.
   */
  mase: number | null;
  /** Symmetric error in percent, 0 to 200. Null when the series lives around zero, where a percentage means nothing. */
  smape: number | null;
  /** Percent of backtest values that fell inside the interval as it stood on the date of each forecast. */
  coverage: number | null;
  /** Past dates the forecast was repeated from. 0 when the history is enough to fit and not to test. */
  origins: number;
  /** `relative` is below 1 by more than chance usually gives. */
  beatsNaive: boolean;
  /** What the method is measured against: the last value repeated, or the value one season back where that is clearly better. */
  baseline: "naive" | "snaive";
  /** Error of this method over the error of the baseline, on the same dates and steps: 0.8 is 20% less error. Null when the baseline made none. */
  relative: number | null;
  /** Mean absolute error of the backtest, in the unit of the series. */
  mae: number | null;
}

export type ForecastWarning = "does-not-beat-naive" | "horizon-capped" | "wide-interval" | "level-shift";

export interface ForecastResult {
  ok: true;
  method: ForecastModel;
  /** The method was chosen by its score, not asked for. */
  auto: boolean;
  /** Observations in the season the methods could use. 1 when there is none. */
  season: number;
  /** Periods forecast, after any cap. */
  horizon: number;
  level: 80 | 95;
  /** Future periods only: the last published period is not repeated. */
  days: number[];
  mean: number[];
  lower: number[];
  upper: number[];
  score: ForecastScore;
  /** Every method the history allows, simplest first, scored on the same dates. */
  candidates: Array<{ method: ForecastModel; mase: number | null; relative: number | null }>;
  /** Observations used, and the day of the first and last of them. */
  n: number;
  from: number;
  to: number;
  warnings: ForecastWarning[];
}

export interface ForecastFailure {
  ok: false;
  /** "no-season": a seasonal method was asked of annual data, or of a series with a recent hole. */
  reason: "short-history" | "constant" | "non-finite" | "no-season";
}

/** Standard normal quantile that leaves (100 - level) / 2 percent above it. */
const Z: Record<80 | 95, number> = { 80: 1.2815515655446004, 95: 1.959963984540054 };

/** Forecast dates of the backtest. More would repeat almost the same errors. */
const MAX_ORIGINS = 40;
const MIN_ORIGINS = 4;
/** Observations before the first date of the backtest. */
const MIN_TRAIN = 12;
/** Observations read by refits of the backtest, which bounds its cost: a short series refits at every date, a long one a few times. */
const REFIT_BUDGET = 4000;
const MAX_AR = 6;
/**
 * The best of several methods beats the baseline by a little on pure noise.
 * A gain counts when it is over 3% and is also twice its standard error over
 * blocks of the backtest.
 */
const MIN_GAIN = 0.03;
const GAIN_ERRORS = 2;
const GAIN_BLOCKS = 5;
/** Robust standard deviations, over the last stretch, read as a jump. */
const SHIFT_SCORE = 5;

export function forecastSeries(points: Points, frequency: Frequency, options: ForecastOptions): ForecastResult | ForecastFailure {
  if (points.days.length !== points.values.length || Number.isNaN(options.horizon)) return { ok: false, reason: "non-finite" };
  if (!points.values.every(Number.isFinite) || !points.days.every(Number.isFinite)) return { ok: false, reason: "non-finite" };
  if (points.days.length < MIN_HISTORY) return { ok: false, reason: "short-history" };
  const { start, season } = usableHistory(points.days, frequency);
  const y = start === 0 ? points.values : points.values.slice(start);
  const n = y.length;
  const range = spread(y);
  if (!(range > 0)) return { ok: false, reason: "constant" };
  if (options.method === "snaive" || options.method === "holt-winters") {
    if (season === 1) return { ok: false, reason: "no-season" };
    if (n < MIN_SEASONS * season) return { ok: false, reason: "short-history" };
  }

  // A forecast reaches a third of the history at most: past that there is too little left to test it on.
  const asked = Math.max(1, Math.floor(options.horizon));
  const horizon = Math.min(asked, MAX_FORECAST, Math.floor(n / 3));
  const methods = FORECAST_MODELS.filter((method) => !isSeasonal(method) || (season > 1 && n >= MIN_SEASONS * season));
  const origins = backtestOrigins(n, horizon, season);
  const first = origins[0] ?? 0;
  const tests = methods.map((method) => (origins.length > 0 && first >= minTrain(method, season) ? backtest(method, y, season, origins, horizon) : null));
  const testOf = (method: ForecastModel) => tests[methods.indexOf(method)] ?? null;

  const naive = testOf("naive");
  const seasonalNaive = testOf("snaive");
  // Last week's closes now and then beat the last one by luck, so the season has to earn its place as the baseline too.
  const baseline = naive && seasonalNaive && clearlyBetter(seasonalNaive, naive) ? "snaive" : "naive";
  const reference = testOf(baseline);
  // An error this small next to the range is rounding, not a miss.
  const negligible = range * 1e-9;
  const relativeOf = (test: Backtest | null) => (test && reference && reference.mae > negligible ? test.mae / reference.mae : null);
  const scale = origins.length > 0 ? stepError(y, first, baseline === "snaive" ? season : 1) : 0;
  const maseOf = (test: Backtest | null) => (test && scale > negligible ? test.mae / scale : null);
  const beats = (test: Backtest | null) => test != null && reference != null && reference.mae > negligible && clearlyBetter(test, reference);

  let method: ForecastModel;
  if (options.method === "auto") {
    method = baseline;
    let best: Backtest | null = null;
    methods.forEach((candidate, index) => {
      const test = tests[index] ?? null;
      if (!test || !beats(test)) return;
      if (best && test.mae >= best.mae - negligible) return;
      best = test;
      method = candidate;
    });
  } else method = options.method;

  const model = MODELS[method];
  const final = model.project(y, n, season, model.fit(y, n, season), horizon);
  const test = testOf(method);
  const errors = Array.from({ length: horizon }, (_, step) => (test ? test.errors.map((row) => row[step] as number).sort((a, b) => a - b) : []));
  const band = interval(final, errors, options.level);
  const lower = final.mean.map((value, step) => value - (band.down[step] as number));
  const upper = final.mean.map((value, step) => value + (band.up[step] as number));
  if (![...lower, ...upper].every(Number.isFinite)) return { ok: false, reason: "non-finite" };

  const beatsNaive = beats(test);
  const warnings: ForecastWarning[] = [];
  if (test && !beatsNaive) warnings.push("does-not-beat-naive");
  if (horizon < asked) warnings.push("horizon-capped");
  // Wider than everything the series has done so far: the interval no longer narrows anything down.
  if ((upper[horizon - 1] as number) - (lower[horizon - 1] as number) > range) warnings.push("wide-interval");
  if (shifted(final.residuals, season, negligible)) warnings.push("level-shift");

  return {
    ok: true,
    method,
    auto: options.method === "auto",
    season,
    horizon,
    level: options.level,
    days: futureDays(points.days, frequency, horizon),
    mean: final.mean,
    lower,
    upper,
    score: {
      mase: maseOf(test),
      smape: test ? smape(test, y) : null,
      coverage: test ? coverage(test, y, options.level) : null,
      origins: test ? origins.length : 0,
      beatsNaive,
      baseline,
      relative: relativeOf(test),
      mae: test ? test.mae : null,
    },
    candidates: methods.map((candidate, index) => ({ method: candidate, mase: maseOf(tests[index] ?? null), relative: relativeOf(tests[index] ?? null) })),
    n,
    from: points.days[start] as number,
    to: points.days[points.days.length - 1] as number,
    warnings,
  };
}

/** The dates `projectTrend` gives the same series, without its joining point. */
function futureDays(days: number[], frequency: Frequency, horizon: number): number[] {
  const last = days[days.length - 1] as number;
  const step = frequency === "D" ? Math.max(1, (last - (days[0] as number)) / (days.length - 1)) : 0;
  return Array.from({ length: horizon }, (_, index) =>
    frequency === "D" ? Math.round(last + step * (index + 1)) : bucketDay(bucketOf(last, frequency) + index + 1, frequency),
  );
}

/**
 * Where to start reading, and the season that can be trusted from there. A
 * series on a period calendar starts after its last hole, when enough is left
 * for the seasonal methods. When the hole is too recent, all of it is read
 * and no season is assumed, because its months no longer line up.
 */
function usableHistory(days: number[], frequency: Frequency): { start: number; season: number } {
  const season = SEASON[frequency];
  if (frequency === "D") return { start: 0, season };
  let start = 0;
  for (let index = 1; index < days.length; index += 1) {
    if (bucketOf(days[index] as number, frequency) - bucketOf(days[index - 1] as number, frequency) !== 1) start = index;
  }
  if (start === 0) return { start, season };
  return days.length - start >= Math.max(MIN_HISTORY, MIN_SEASONS * season) ? { start, season } : { start: 0, season: 1 };
}

/** Highest minus lowest, or 0 when the difference is only rounding. */
function spread(y: number[]): number {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  for (const value of y) {
    if (value < low) low = value;
    if (value > high) high = value;
  }
  return high - low > 1e-12 * Math.max(Math.abs(low), Math.abs(high)) ? high - low : 0;
}

/** Mean absolute change over `lag` observations, before `end`. */
function stepError(y: number[], end: number, lag: number): number {
  let total = 0;
  for (let index = lag; index < end; index += 1) total += Math.abs((y[index] as number) - (y[index - lag] as number));
  return end > lag ? total / (end - lag) : 0;
}

// ---------------------------------------------------------------------------
// Methods
// ---------------------------------------------------------------------------

interface Projection {
  mean: number[];
  /** Standard error of the forecast at each step, from the method's own formula. */
  se: number[];
  /** One-step errors inside the history, oldest first. */
  residuals: number[];
}

/** Both functions read only the first `end` observations, which is what keeps the backtest honest. */
interface Model {
  fit(y: number[], end: number, season: number): number[];
  project(y: number[], end: number, season: number, params: number[], horizon: number): Projection;
}

const isSeasonal = (method: ForecastModel) => method === "snaive" || method === "holt-winters";

function minTrain(method: ForecastModel, season: number): number {
  if (method === "holt-winters") return Math.max(MIN_TRAIN, MIN_SEASONS * season);
  return method === "snaive" ? Math.max(MIN_TRAIN, 2 * season) : MIN_TRAIN;
}

/** Residuals that tell how noisy the series is now. */
const RECENT = 60;

const steps = (horizon: number, at: (step: number) => number) => Array.from({ length: horizon }, (_, index) => at(index + 1));

/**
 * Standard deviation of the one-step errors: over the whole history, or over
 * the last stretch when that one is noisier. A series in pesos moves more
 * pesos each year, and calm old years would make its interval too narrow.
 */
function deviation(residuals: number[], freedom: number): number {
  let total = 0;
  let recent = 0;
  residuals.forEach((residual, index) => {
    total += residual * residual;
    if (index >= residuals.length - RECENT) recent += residual * residual;
  });
  const whole = total / Math.max(1, freedom);
  return Math.sqrt(residuals.length > RECENT ? Math.max(whole, recent / RECENT) : whole);
}

const naiveModel: Model = {
  fit: () => [],
  project(y, end, _season, _params, horizon) {
    const last = y[end - 1] as number;
    const residuals: number[] = [];
    for (let index = 1; index < end; index += 1) residuals.push((y[index] as number) - (y[index - 1] as number));
    const sigma = deviation(residuals, residuals.length);
    return { mean: steps(horizon, () => last), se: steps(horizon, (h) => sigma * Math.sqrt(h)), residuals };
  },
};

const driftModel: Model = {
  fit: () => [],
  project(y, end, _season, _params, horizon) {
    const last = y[end - 1] as number;
    const slope = (last - (y[0] as number)) / (end - 1);
    const residuals: number[] = [];
    for (let index = 1; index < end; index += 1) residuals.push((y[index] as number) - (y[index - 1] as number) - slope);
    const sigma = deviation(residuals, residuals.length - 1);
    // The second term is the doubt about the slope itself.
    return { mean: steps(horizon, (h) => last + slope * h), se: steps(horizon, (h) => sigma * Math.sqrt(h * (1 + h / (end - 1)))), residuals };
  },
};

const seasonalNaiveModel: Model = {
  fit: () => [],
  project(y, end, season, _params, horizon) {
    const residuals: number[] = [];
    for (let index = season; index < end; index += 1) residuals.push((y[index] as number) - (y[index - season] as number));
    const sigma = deviation(residuals, residuals.length);
    return {
      mean: steps(horizon, (h) => y[end - season + ((h - 1) % season)] as number),
      se: steps(horizon, (h) => sigma * Math.sqrt(Math.floor((h - 1) / season) + 1)),
      residuals,
    };
  },
};

/**
 * Exponential smoothing with additive errors, in error-correction form. One
 * recursion covers the three methods: `phi` 1 is Holt, below 1 is damped, and
 * a season of 1 has no seasonal part. The parameters searched are shares, so
 * every point of the box is an admissible model: beta is at most alpha and
 * gamma at most 1 - alpha.
 */
interface Smoothing {
  alpha: number;
  beta: number;
  phi: number;
  gamma: number;
}

interface SmoothingState {
  level: number;
  trend: number;
  seasonal: Float64Array;
}

/** Runs the recursion from `state`, which it advances to the end. Returns the sum of squared one-step errors. */
function smooth(y: number[], end: number, { alpha, beta, phi, gamma }: Smoothing, state: SmoothingState, residuals?: number[]): number {
  const seasonal = state.seasonal;
  const season = seasonal.length;
  let level = state.level;
  let trend = state.trend;
  let slot = 0;
  let sse = 0;
  for (let index = 0; index < end; index += 1) {
    const carried = phi * trend;
    const error = (y[index] as number) - level - carried - (seasonal[slot] as number);
    level += carried + alpha * error;
    trend = carried + beta * error;
    seasonal[slot] = (seasonal[slot] as number) + gamma * error;
    slot = slot + 1 === season ? 0 : slot + 1;
    sse += error * error;
    if (residuals) residuals.push(error);
  }
  state.level = level;
  state.trend = trend;
  return sse;
}

/** The state one step before the history: a line through its first observations, plus the shape of its first two seasons. */
function initialState(y: number[], end: number, season: number): SmoothingState {
  if (season === 1) {
    const count = Math.min(10, end);
    const centre = (count - 1) / 2;
    let total = 0;
    let cross = 0;
    let square = 0;
    for (let index = 0; index < count; index += 1) {
      total += y[index] as number;
      cross += (index - centre) * (y[index] as number);
      square += (index - centre) ** 2;
    }
    const trend = cross / square;
    return { level: total / count - trend * (centre + 1), trend, seasonal: new Float64Array(1) };
  }
  let early = 0;
  let late = 0;
  for (let index = 0; index < season; index += 1) {
    early += (y[index] as number) / season;
    late += (y[index + season] as number) / season;
  }
  const trend = (late - early) / season;
  const level = early - (trend * (season + 1)) / 2;
  const seasonal = new Float64Array(season);
  for (let index = 0; index < season; index += 1) {
    const one = (y[index] as number) - level - trend * (index + 1);
    const two = (y[index + season] as number) - level - trend * (index + season + 1);
    seasonal[index] = (one + two) / 2;
  }
  return { level, trend, seasonal };
}

const copyState = (state: SmoothingState): SmoothingState => ({ ...state, seasonal: state.seasonal.slice() });

interface Axis {
  grid: number[];
  low: number;
  high: number;
  /** First step of the search around the best grid point. */
  step: number;
}

const ALPHA: Axis = { grid: [0.05, 0.2, 0.4, 0.6, 0.8, 0.95], low: 0.01, high: 0.99, step: 0.1 };
const BETA_SHARE: Axis = { grid: [0, 0.05, 0.2, 0.5], low: 0, high: 1, step: 0.1 };
const PHI: Axis = { grid: [0.8, 0.9, 0.95, 0.98], low: 0.8, high: 0.98, step: 0.03 };
const GAMMA_SHARE: Axis = { grid: [0, 0.1, 0.3, 0.6], low: 0, high: 1, step: 0.1 };

/** Lowest `cost` over a grid, then along each axis with halving steps. Fixed order, strict improvement: always the same answer. */
function search(axes: Axis[], cost: (params: number[]) => number): number[] {
  let best = axes.map((axis) => axis.grid[0] as number);
  let lowest = Number.POSITIVE_INFINITY;
  const attempt = (params: number[]) => {
    const value = cost(params);
    if (!(value < lowest)) return;
    lowest = value;
    best = params;
  };
  const visit = (params: number[]) => {
    const axis = axes[params.length];
    if (!axis) attempt(params);
    else for (const value of axis.grid) visit([...params, value]);
  };
  visit([]);
  for (let round = 0; round < 4; round += 1) {
    axes.forEach((axis, index) => {
      const from = best;
      for (const sign of [-1, 1]) {
        const value = Math.min(axis.high, Math.max(axis.low, (from[index] as number) + (sign * axis.step) / 2 ** round));
        if (value !== from[index]) attempt(from.map((current, position) => (position === index ? value : current)));
      }
    });
  }
  return best;
}

function smoothingModel(axes: Axis[], read: (params: number[]) => Smoothing, seasonal: boolean): Model {
  return {
    fit(y, end, season) {
      const start = initialState(y, end, seasonal ? season : 1);
      return search(axes, (params) => smooth(y, end, read(params), copyState(start)));
    },
    project(y, end, season, params, horizon) {
      const period = seasonal ? season : 1;
      const smoothing = read(params);
      const state = initialState(y, end, period);
      const residuals: number[] = [];
      smooth(y, end, smoothing, state, residuals);
      // Two starting values, the season's free ones, and the parameters.
      const sigma = deviation(residuals, end - axes.length - 2 - (period - 1));
      const mean: number[] = [];
      const se: number[] = [];
      let damping = 0;
      let variance = 1;
      for (let step = 1; step <= horizon; step += 1) {
        damping += smoothing.phi ** step;
        mean.push(state.level + damping * state.trend + (state.seasonal[(end + step - 1) % period] as number));
        se.push(sigma * Math.sqrt(variance));
        // What an error made `step` periods earlier still weighs on the forecast.
        const weight = smoothing.alpha + smoothing.beta * damping + (step % period === 0 ? smoothing.gamma : 0);
        variance += weight * weight;
      }
      return { mean, se, residuals };
    },
  };
}

const holtModel = smoothingModel([ALPHA, BETA_SHARE], ([alpha = 0, share = 0]) => ({ alpha, beta: alpha * share, phi: 1, gamma: 0 }), false);

const dampedModel = smoothingModel([ALPHA, BETA_SHARE, PHI], ([alpha = 0, share = 0, phi = 1]) => ({ alpha, beta: alpha * share, phi, gamma: 0 }), false);

const holtWintersModel = smoothingModel(
  [ALPHA, BETA_SHARE, GAMMA_SHARE],
  ([alpha = 0, share = 0, seasonShare = 0]) => ({ alpha, beta: alpha * share, phi: 1, gamma: (1 - alpha) * seasonShare }),
  true,
);

/**
 * An autoregression of the changes around their mean, by least squares. The
 * order is the one with the lowest AIC, all orders judged on the same
 * observations. Order 0 is the drift method. An order whose changes would
 * not die out is dropped: it would explode over a long horizon.
 */
const arModel: Model = {
  fit(y, end) {
    const { changes, mean } = centredChanges(y, end);
    const count = changes.length;
    const cap = Math.min(MAX_AR, Math.floor(count / 8));
    const used = count - cap;
    const products = Array.from({ length: cap + 1 }, (_, i) =>
      Array.from({ length: cap + 1 }, (_, j) => {
        let total = 0;
        for (let index = cap; index < count; index += 1) total += (changes[index - i] as number) * (changes[index - j] as number);
        return total;
      }),
    );
    const own = (products[0] as number[])[0] as number;
    // Changes that are all the same leave nothing to regress.
    if (!(own > 1e-18 * used * mean * mean)) return [];
    let best: number[] = [];
    let lowest = used * Math.log(own / used);
    for (let order = 1; order <= cap; order += 1) {
      const coefficients = solve(products, order);
      if (!coefficients || !diesOut(coefficients)) continue;
      const explained = coefficients.reduce((total, value, index) => total + value * ((products[0] as number[])[index + 1] as number), 0);
      const aic = used * Math.log(Math.max(own - explained, own * 1e-12) / used) + 2 * order;
      if (aic < lowest) {
        lowest = aic;
        best = coefficients;
      }
    }
    return best;
  },
  project(y, end, _season, coefficients, horizon) {
    const { changes, mean: slope } = centredChanges(y, end);
    const count = changes.length;
    const order = coefficients.length;
    const predict = (index: number) => {
      let total = 0;
      for (let lag = 1; lag <= order; lag += 1) total += (coefficients[lag - 1] as number) * (changes[index - lag] as number);
      return total;
    };
    const residuals: number[] = [];
    for (let index = order; index < count; index += 1) residuals.push((changes[index] as number) - predict(index));
    const sigma = deviation(residuals, residuals.length - order - 1);
    const longRun = 1 / (1 - coefficients.reduce((total, value) => total + value, 0));
    const mean: number[] = [];
    const se: number[] = [];
    const psi: number[] = [];
    let level = y[end - 1] as number;
    let weight = 0;
    let variance = 0;
    for (let step = 1; step <= horizon; step += 1) {
      const change = predict(changes.length);
      changes.push(change);
      level += slope + change;
      mean.push(level);
      // Weight of an old error on a change, then on the level, which adds up every change since.
      const ripple = step === 1 ? 1 : coefficients.reduce((total, value, index) => total + value * (psi[step - 2 - index] ?? 0), 0);
      psi.push(ripple);
      weight += ripple;
      variance += weight * weight;
      // The second term is the doubt about the mean change, as in the drift method.
      se.push(sigma * Math.sqrt(variance + (step * longRun) ** 2 / count));
    }
    return { mean, se, residuals };
  },
};

function centredChanges(y: number[], end: number): { changes: number[]; mean: number } {
  const mean = ((y[end - 1] as number) - (y[0] as number)) / (end - 1);
  const changes: number[] = [];
  for (let index = 1; index < end; index += 1) changes.push((y[index] as number) - (y[index - 1] as number) - mean);
  return { changes, mean };
}

/** Coefficients of the first `order` lags from the table of lagged products (lag 0 first), by Gaussian elimination. */
function solve(products: number[][], order: number): number[] | null {
  const rows = Array.from({ length: order }, (_, i) => [
    ...(products[i + 1] as number[]).slice(1, order + 1),
    (products[i + 1] as number[])[0] as number,
  ]);
  const floor = ((products[0] as number[])[0] as number) * 1e-10;
  for (let column = 0; column < order; column += 1) {
    // The table is symmetric and positive, so the diagonal is a safe pivot unless the lags repeat each other.
    const top = rows[column] as number[];
    const pivot = top[column] as number;
    if (!(pivot > floor)) return null;
    for (let row = 0; row < order; row += 1) {
      if (row === column) continue;
      const line = rows[row] as number[];
      const factor = (line[column] as number) / pivot;
      for (let index = column; index <= order; index += 1) line[index] = (line[index] as number) - factor * (top[index] as number);
    }
  }
  return rows.map((row, index) => (row[order] as number) / (row[index] as number));
}

/** Whether an autoregression settles: every partial correlation, read by stepping the order down, stays inside the unit circle. */
function diesOut(coefficients: number[]): boolean {
  let current = coefficients;
  while (current.length > 0) {
    const last = current[current.length - 1] as number;
    if (!(Math.abs(last) < 0.98)) return false;
    const shorter = current.slice(0, -1);
    current = shorter.map((value, index) => (value + last * (shorter[shorter.length - 1 - index] as number)) / (1 - last * last));
  }
  return true;
}

const MODELS: Record<ForecastModel, Model> = {
  naive: naiveModel,
  drift: driftModel,
  snaive: seasonalNaiveModel,
  holt: holtModel,
  "holt-damped": dampedModel,
  "holt-winters": holtWintersModel,
  ar: arModel,
};

// ---------------------------------------------------------------------------
// Backtest
// ---------------------------------------------------------------------------

interface Backtest {
  origins: number[];
  projections: Projection[];
  /** Published minus forecast, one row per origin and one column per step. */
  errors: number[][];
  mae: number;
  /** Mean absolute error of each origin. */
  byOrigin: number[];
}

/**
 * Dates to forecast from: spread over the second half of the history, each
 * with the whole horizon already published after it. The first one waits for
 * the seasonal methods when that still leaves enough dates, so every method
 * is judged on the same ones.
 */
function backtestOrigins(n: number, horizon: number, season: number): number[] {
  const last = n - horizon;
  let first = Math.max(MIN_TRAIN, Math.floor(n / 2));
  if (season > 1) {
    for (const method of ["holt-winters", "snaive"] as const) {
      const needed = minTrain(method, season);
      if (last - needed + 1 < MIN_ORIGINS) continue;
      first = Math.max(first, needed);
      break;
    }
  }
  const available = last - first + 1;
  if (available < MIN_ORIGINS) return [];
  const count = Math.min(MAX_ORIGINS, available);
  const stride = Math.floor((available - 1) / (count - 1));
  return Array.from({ length: count }, (_, index) => last - (count - 1 - index) * stride);
}

function backtest(method: ForecastModel, y: number[], season: number, origins: number[], horizon: number): Backtest {
  const model = MODELS[method];
  const refits = Math.min(origins.length, Math.max(3, Math.round(REFIT_BUDGET / y.length)));
  const every = Math.ceil(origins.length / refits);
  let params: number[] = [];
  const projections = origins.map((origin, index) => {
    // Parameters may be older than the origin, never newer.
    if (index % every === 0) params = model.fit(y, origin, season);
    return model.project(y, origin, season, params, horizon);
  });
  const errors = projections.map((projection, index) => projection.mean.map((value, step) => (y[(origins[index] as number) + step] as number) - value));
  const byOrigin = errors.map((row) => row.reduce((total, error) => total + Math.abs(error), 0) / horizon);
  return { origins, projections, errors, byOrigin, mae: average(byOrigin) };
}

const average = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length;

/**
 * Whether a method's smaller error is more than luck. Neighbouring origins
 * share most of their errors, so the gain is averaged in a few consecutive
 * blocks and compared with how much those blocks disagree.
 */
function clearlyBetter(test: Backtest, reference: Backtest): boolean {
  if (!(test.mae < reference.mae * (1 - MIN_GAIN))) return false;
  const gains = test.byOrigin.map((error, index) => (reference.byOrigin[index] as number) - error);
  const blocks = Math.min(GAIN_BLOCKS, gains.length);
  const means = Array.from({ length: blocks }, (_, block) =>
    average(gains.slice(Math.floor((block * gains.length) / blocks), Math.floor(((block + 1) * gains.length) / blocks))),
  );
  const mean = average(means);
  const error = Math.sqrt(means.reduce((total, value) => total + (value - mean) ** 2, 0) / (blocks - 1) / blocks);
  return mean > GAIN_ERRORS * error;
}

/**
 * Null when the series has both signs, or when over a tenth of the terms are
 * close to zero next to its usual size: a percentage of almost nothing is noise.
 */
function smape(test: Backtest, y: number[]): number | null {
  if (y.some((value) => value > 0) && y.some((value) => value < 0)) return null;
  const small = 0.05 * average(y.map(Math.abs));
  let total = 0;
  let count = 0;
  let dropped = 0;
  test.errors.forEach((row, index) => {
    row.forEach((error, step) => {
      const actual = y[(test.origins[index] as number) + step] as number;
      const size = (Math.abs(actual) + Math.abs(actual - error)) / 2;
      if (size > small) {
        total += Math.abs(error) / size;
        count += 1;
      } else dropped += 1;
    });
  });
  return count === 0 || dropped > (count + dropped) / 10 ? null : (100 * total) / count;
}

// ---------------------------------------------------------------------------
// Intervals
// ---------------------------------------------------------------------------

/**
 * Distance from the forecast to each edge. The method's formula gives the
 * least it can be, and the errors the method really made at that step widen
 * it where they were larger, each side on its own, since a series that rises
 * in jumps misses upwards. An edge never comes closer again further ahead.
 * `errors` holds, for each step, the known errors in ascending order.
 */
function interval(projection: Projection, errors: number[][], level: 80 | 95): { down: number[]; up: number[] } {
  const tail = (1 - level / 100) / 2;
  const down: number[] = [];
  const up: number[] = [];
  let widestDown = 0;
  let widestUp = 0;
  projection.se.forEach((se, step) => {
    const known = errors[step] ?? [];
    // The order statistic that leaves `tail` outside for a new error, not only for the ones seen.
    const rank = Math.max(0, Math.floor((known.length + 1) * tail) - 1);
    widestDown = Math.max(widestDown, Z[level] * se, -(known[rank] ?? 0));
    widestUp = Math.max(widestUp, Z[level] * se, known[known.length - 1 - rank] ?? 0);
    down.push(widestDown);
    up.push(widestUp);
  });
  return { down, up };
}

/**
 * How often the interval held in the backtest. The interval of each origin is
 * widened only with errors already known on that date. Testing the final one
 * on the errors that widened it would always look good.
 */
function coverage(test: Backtest, y: number[], level: 80 | 95): number {
  const horizon = (test.errors[0] as number[]).length;
  const known: number[][] = Array.from({ length: horizon }, () => []);
  const read = new Array<number>(horizon).fill(0);
  let inside = 0;
  test.origins.forEach((origin, index) => {
    for (let step = 0; step < horizon; step += 1) {
      const sorted = known[step] as number[];
      for (let past = read[step] as number; past < index && (test.origins[past] as number) + step < origin; past += 1) {
        const error = (test.errors[past] as number[])[step] as number;
        let at = sorted.length;
        while (at > 0 && (sorted[at - 1] as number) > error) at -= 1;
        sorted.splice(at, 0, error);
        read[step] = past + 1;
      }
    }
    const projection = test.projections[index] as Projection;
    const { down, up } = interval(projection, known, level);
    projection.mean.forEach((mean, step) => {
      const actual = y[origin + step] as number;
      if (actual >= mean - (down[step] as number) && actual <= mean + (up[step] as number)) inside += 1;
    });
  });
  return (100 * inside) / (test.origins.length * horizon);
}

/**
 * Whether the last stretch (one season, and at least three periods) left the
 * path the method expected. Its one-step errors are added up and compared
 * with what the ones just before would add up to by chance. The spread is the
 * median absolute deviation, so an older jump does not hide a new one. It is
 * a cheap alarm for a devaluation or a change of method, not a test: it says
 * the history before the jump may not describe what comes after it.
 */
function shifted(residuals: number[], season: number, negligible: number): boolean {
  const tail = Math.max(3, season);
  const before = residuals.slice(-tail - RECENT, -tail);
  if (before.length < MIN_TRAIN) return false;
  const centre = median(before);
  // A series that rarely moves has a median deviation of zero. Then its ordinary deviation is the yardstick.
  const robust = 1.4826 * median(before.map((value) => Math.abs(value - centre)));
  const usual = robust > negligible ? robust : deviation(before.map((value) => value - centre), before.length);
  const drifted = Math.abs(residuals.slice(-tail).reduce((total, value) => total + value - centre, 0));
  return drifted > negligible && drifted > SHIFT_SCORE * usual * Math.sqrt(tail);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? (sorted[middle] as number) : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}
