import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { bucketDay, bucketOf, projectTrend } from "./analysis.js";
import {
  FORECAST_MODELS,
  MAX_FORECAST,
  MIN_HISTORY,
  forecastSeries,
  type ForecastModel,
  type ForecastOptions,
  type ForecastResult,
} from "./forecast.js";
import type { Points } from "./transform.js";
import type { Frequency } from "./types.js";

/** Consecutive periods from January 2010. Daily series skip weekends, like a market calendar. */
function series(values: number[], frequency: Frequency): Points {
  if (frequency !== "D") {
    const first = bucketOf(14610, frequency);
    return { days: values.map((_, index) => bucketDay(first + index, frequency)), values };
  }
  const days: number[] = [];
  // 14613 is Monday 4 January 2010.
  for (let day = 14613; days.length < values.length; day += 1) if ((day - 14613) % 7 < 5) days.push(day);
  return { days, values };
}

/** mulberry32: a small seeded generator, so every simulated series is the same on every run. */
function uniform(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(seed: number): () => number {
  const next = uniform(seed);
  return () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
}

function walk(seed: number, length: number): number[] {
  const noise = normal(seed);
  let level = 100;
  return Array.from({ length }, () => (level += noise()));
}

const SHAPE = [0, 3, 8, 4, -2, -6, -9, -4, 1, 5, 2, -2];
const seasonal = (length: number, slope: number, noise: () => number = () => 0) =>
  Array.from({ length }, (_, index) => 100 + slope * index + (SHAPE[index % 12] as number) + noise());

function run(points: Points, frequency: Frequency, options: Partial<ForecastOptions> = {}): ForecastResult {
  const result = forecastSeries(points, frequency, { method: "auto", horizon: 6, level: 80, ...options });
  assert.ok(result.ok, result.ok ? "" : result.reason);
  return result;
}

function near(actual: number | undefined, expected: number, tolerance = 1e-9): void {
  assert.ok(actual != null && Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected}`);
}

const maseOf = (result: ForecastResult, method: ForecastModel) => result.candidates.find((candidate) => candidate.method === method)?.mase ?? null;

describe("the simple forecasts, by hand", () => {
  // Up 2, down 1, twelve times over: 24 changes, from 10 to 22. The mean squared change is (4 + 1) / 2.
  const values = [10];
  for (let index = 0; index < 24; index += 1) values.push((values[index] as number) + (index % 2 === 0 ? 2 : -1));
  const points = series(values, "A");

  it("naive repeats the last value and its error grows with the square root of the horizon", () => {
    const result = run(points, "A", { method: "naive", horizon: 4, level: 95 });
    assert.deepEqual(result.mean, [22, 22, 22, 22]);
    assert.equal(result.method, "naive");
    assert.equal(result.auto, false);
    assert.equal(result.n, 25);
    result.upper.forEach((upper, index) => near(upper - 22, 1.959964 * Math.sqrt(2.5 * (index + 1)), 1e-5));
  });

  it("drift continues the average change", () => {
    const result = run(points, "A", { method: "drift", horizon: 3 });
    [22.5, 23, 23.5].forEach((expected, index) => near(result.mean[index], expected));
    // Changes sit 1.5 away from their mean of 0.5, over 23 degrees of freedom.
    const variance = (24 * 2.25) / 23;
    near((result.upper[2] as number) - 23.5, 1.281552 * Math.sqrt(variance * 3 * (1 + 3 / 24)), 1e-5);
  });

  it("seasonal naive repeats the last season", () => {
    const quarters = Array.from({ length: 24 }, (_, index) => ([10, 20, 30, 40][index % 4] as number) + Math.floor(index / 4));
    const result = run(series(quarters, "Q"), "Q", { method: "snaive", horizon: 6 });
    assert.equal(result.season, 4);
    assert.deepEqual(result.mean, [15, 25, 35, 45, 15, 25]);
  });
});

describe("the fitted forecasts", () => {
  it("Holt continues a straight line, and so does the automatic choice", () => {
    const line = series(Array.from({ length: 40 }, (_, index) => 5 + 3 * index), "Q");
    const holt = run(line, "Q", { method: "holt", horizon: 5 });
    holt.mean.forEach((value, index) => near(value, 5 + 3 * (40 + index), 1e-6));
    assert.ok(holt.score.beatsNaive);
    const auto = run(line, "Q", { horizon: 5 });
    auto.mean.forEach((value, index) => near(value, 5 + 3 * (40 + index), 1e-6));
  });

  it("damped Holt flattens where Holt keeps going", () => {
    const line = series(Array.from({ length: 60 }, (_, index) => 5 + 3 * index), "Q");
    const damped = run(line, "Q", { method: "holt-damped", horizon: 12 });
    const steps = damped.mean.slice(1).map((value, index) => value - (damped.mean[index] as number));
    assert.ok((steps[10] as number) < (steps[0] as number));
    assert.ok((steps[10] as number) > 0);
  });

  it("Holt-Winters continues a trend with a season exactly", () => {
    const result = run(series(seasonal(96, 0.5), "M"), "M", { method: "holt-winters", horizon: 14 });
    result.mean.forEach((value, index) => near(value, 100 + 0.5 * (96 + index) + (SHAPE[(96 + index) % 12] as number), 1e-6));
  });

  it("the seasonal methods beat the naive forecast on a seasonal series", () => {
    const result = run(series(seasonal(120, 0.4, normal(7)), "M"), "M", { horizon: 12 });
    assert.equal(result.method, "holt-winters");
    assert.equal(result.auto, true);
    assert.ok(result.score.beatsNaive);
    assert.ok(!result.warnings.includes("does-not-beat-naive"));
    const naive = maseOf(result, "naive") as number;
    assert.ok((maseOf(result, "holt-winters") as number) < naive);
    assert.ok((maseOf(result, "snaive") as number) < naive);
  });

  it("the autoregression picks up momentum in the changes", () => {
    let claims = 0;
    let relative = 0;
    for (let seed = 1; seed <= 30; seed += 1) {
      const noise = normal(seed);
      let change = 0;
      let level = 0;
      const values = Array.from({ length: 400 }, () => {
        change = 0.8 * change + noise();
        return (level += change);
      });
      const { score } = run(series(values, "A"), "A", { method: "ar", horizon: 3 });
      if (score.beatsNaive) claims += 1;
      relative += (score.relative as number) / 30;
    }
    assert.ok(relative < 0.8, `error is ${relative} of the baseline's`);
    assert.ok(claims >= 20, `${claims} of 30 were recognised`);
  });

  it("the autoregression stays finite on an explosive series", () => {
    const values = Array.from({ length: 120 }, (_, index) => 1.08 ** index);
    const result = run(series(values, "M"), "M", { method: "ar", horizon: 40 });
    assert.ok([...result.mean, ...result.lower, ...result.upper].every(Number.isFinite));
  });
});

describe("the score", () => {
  it("does not claim to beat a random walk, and answers with the baseline", () => {
    let claims = 0;
    for (let seed = 1; seed <= 100; seed += 1) {
      const result = run(series(walk(seed, 160), "A"), "A", { horizon: 6 });
      if (result.score.beatsNaive) claims += 1;
      else {
        assert.equal(result.method, "naive");
        assert.ok(result.warnings.includes("does-not-beat-naive"));
        assert.equal(result.score.relative, 1);
      }
    }
    assert.ok(claims <= 20, `${claims} of 100 random walks were called predictable`);
  });

  it("does not take last week for the baseline of a daily walk", () => {
    let seasons = 0;
    for (let seed = 1; seed <= 40; seed += 1) if (run(series(walk(seed, 260), "D"), "D", { horizon: 20 }).score.baseline === "snaive") seasons += 1;
    assert.ok(seasons <= 3, `${seasons} of 40`);
  });

  it("scores every candidate on the same history whichever method is asked for", () => {
    const points = series(seasonal(120, 0.4, normal(3)), "M");
    const auto = run(points, "M", { horizon: 12 });
    const drift = run(points, "M", { horizon: 12, method: "drift" });
    assert.deepEqual(auto.candidates, drift.candidates);
    assert.deepEqual(auto.candidates.map((candidate) => candidate.method).sort(), [...FORECAST_MODELS].sort());
    assert.equal(drift.score.mase, maseOf(auto, "drift"));
  });

  it("reports no ratio against a baseline that made no error", () => {
    const result = run(series(seasonal(96, 0), "M"), "M");
    assert.equal(result.method, "snaive");
    assert.equal(result.score.baseline, "snaive");
    assert.equal(result.score.relative, null);
    assert.equal(result.score.mase, null);
    assert.equal(result.score.beatsNaive, false);
  });

  it("leaves sMAPE out when the series lives around zero", () => {
    const noise = normal(5);
    const around = series(Array.from({ length: 120 }, () => noise()), "M");
    assert.equal(run(around, "M").score.smape, null);
    const away = run(series(walk(5, 120), "M"), "M").score.smape;
    assert.ok(away != null && away > 0 && away < 20);
  });

  it("does not read the held-out end when it scores", () => {
    // The last value is only ever a target. Moving it must not change what the earlier origins forecast.
    const values = walk(21, 160);
    const moved = [...values.slice(0, -1), (values[159] as number) + 0.5];
    const a = run(series(values, "A"), "A", { method: "holt", horizon: 1 });
    const b = run(series(moved, "A"), "A", { method: "holt", horizon: 1 });
    // One absolute error among `origins` can move by at most 0.5.
    const scale = (a.score.mae as number) - (b.score.mae as number);
    assert.ok(Math.abs(scale) <= 0.5 / a.score.origins + 1e-12, String(scale));
  });
});

describe("the interval", () => {
  it("never narrows, holds the forecast, and is wider at 95 than at 80", () => {
    const noise = normal(13);
    const points = series(seasonal(150, 0.3, () => 2 * noise()), "M");
    for (const method of FORECAST_MODELS) {
      const narrow = run(points, "M", { method, horizon: 24, level: 80 });
      const wide = run(points, "M", { method, horizon: 24, level: 95 });
      assert.deepEqual(narrow.mean, wide.mean);
      for (let index = 0; index < 24; index += 1) {
        const [mean, lower, upper] = [narrow.mean[index] as number, narrow.lower[index] as number, narrow.upper[index] as number];
        assert.ok(lower < mean && mean < upper, method);
        assert.ok((wide.lower[index] as number) <= lower && (wide.upper[index] as number) >= upper, method);
        if (index === 0) continue;
        const before = index - 1;
        assert.ok(upper - mean >= (narrow.upper[before] as number) - (narrow.mean[before] as number) - 1e-9, method);
        assert.ok(mean - lower >= (narrow.mean[before] as number) - (narrow.lower[before] as number) - 1e-9, method);
      }
      const width = (at: number) => (narrow.upper[at] as number) - (narrow.lower[at] as number);
      assert.ok(width(23) > width(0), method);
    }
  });

  it("holds about as many future values as it says, on simulated AR(1) series", () => {
    for (const level of [80, 95] as const) {
      let inside = 0;
      let total = 0;
      for (let seed = 1; seed <= 150; seed += 1) {
        const noise = normal(1000 + seed);
        let state = 0;
        const values = Array.from({ length: 172 }, () => (state = 0.7 * state + noise()));
        const result = run(series(values.slice(0, 160), "A"), "A", { method: "ar", horizon: 12, level });
        values.slice(160).forEach((actual, index) => {
          if (actual >= (result.lower[index] as number) && actual <= (result.upper[index] as number)) inside += 1;
          total += 1;
        });
      }
      const coverage = (100 * inside) / total;
      // Widening to the backtest errors errs on the wide side, never far on the narrow one.
      assert.ok(coverage > level - 4 && coverage < level + 13, `${coverage} at ${level}`);
    }
  });

  it("is as wide as the series is noisy now, not as it was on average", () => {
    const noise = normal(23);
    let level = 1000;
    const values = Array.from({ length: 400 }, (_, index) => (level += index < 330 ? noise() : 10 * noise()));
    const result = run(series(values, "A"), "A", { method: "naive", horizon: 1 });
    // The last 60 changes have a deviation of about 10. Over all 400 it is about 4.
    assert.ok((result.upper[0] as number) - (result.mean[0] as number) > 1.28 * 7.5);
  });

  it("reports the coverage the interval had in the backtest", () => {
    let sum = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
      const coverage = run(series(walk(300 + seed, 300), "A"), "A", { method: "naive", horizon: 6, level: 80 }).score.coverage;
      assert.ok(coverage != null && coverage >= 0 && coverage <= 100);
      sum += coverage;
    }
    assert.ok(Math.abs(sum / 40 - 80) < 10, String(sum / 40));
  });
});

describe("refusals and warnings", () => {
  const refuse = (points: Points, frequency: Frequency, options: Partial<ForecastOptions> = {}) => {
    const result = forecastSeries(points, frequency, { method: "auto", horizon: 3, level: 80, ...options });
    assert.equal(result.ok, false);
    return result.ok ? null : result.reason;
  };

  it("refuses short, constant and non-finite history", () => {
    assert.equal(refuse(series(walk(1, MIN_HISTORY - 1), "M"), "M"), "short-history");
    assert.equal(refuse({ days: [], values: [] }, "D"), "short-history");
    assert.equal(refuse(series(Array.from({ length: 60 }, () => 7), "M"), "M"), "constant");
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const values = walk(1, 60);
      values[30] = bad;
      assert.equal(refuse(series(values, "M"), "M"), "non-finite");
    }
    assert.equal(refuse(series(walk(1, 60), "M"), "M", { horizon: Number.NaN }), "non-finite");
  });

  it("asks three seasons of a seasonal method, and a season to begin with", () => {
    for (const method of ["snaive", "holt-winters"] as const) {
      assert.equal(refuse(series(walk(2, 35), "M"), "M", { method }), "short-history");
      assert.ok(forecastSeries(series(walk(2, 36), "M"), "M", { method, horizon: 3, level: 80 }).ok);
      assert.equal(refuse(series(walk(2, 60), "A"), "A", { method }), "no-season");
    }
  });

  it("forecasts without a score when the history is enough to fit and not to test", () => {
    const result = run(series(seasonal(36, 0.2, normal(4)), "M"), "M", { method: "holt-winters", horizon: 6 });
    assert.equal(result.score.origins, 0);
    assert.equal(result.score.mase, null);
    assert.equal(result.score.coverage, null);
    assert.equal(result.score.beatsNaive, false);
    assert.ok(!result.warnings.includes("does-not-beat-naive"));
  });

  it("caps the horizon to a third of the history and to the maximum", () => {
    const short = run(series(walk(4, 60), "A"), "A", { horizon: 40 });
    assert.equal(short.horizon, 20);
    assert.equal(short.mean.length, 20);
    assert.ok(short.warnings.includes("horizon-capped"));
    const long = run(series(walk(4, 1300), "D"), "D", { horizon: 999 });
    assert.equal(long.horizon, MAX_FORECAST);
    assert.ok(long.warnings.includes("horizon-capped"));
    assert.ok(!run(series(walk(4, 60), "A"), "A", { horizon: 20 }).warnings.includes("horizon-capped"));
  });

  it("flags a jump at the end and not an ordinary walk", () => {
    const values = walk(9, 200);
    assert.ok(!run(series(values, "D"), "D").warnings.includes("level-shift"));
    const jumped = values.map((value, index) => (index >= 198 ? value + 25 : value));
    assert.ok(run(series(jumped, "D"), "D").warnings.includes("level-shift"));
    const old = values.map((value, index) => (index >= 120 ? value + 25 : value));
    assert.ok(!run(series(old, "D"), "D").warnings.includes("level-shift"));
    // Noise that grew years ago is not a jump today.
    const noise = normal(29);
    let level = 1000;
    const louder = Array.from({ length: 400 }, (_, index) => (level += index < 300 ? 0.1 * noise() : 10 * noise()));
    assert.ok(!run(series(louder, "D"), "D").warnings.includes("level-shift"));
  });

  it("flags an interval wider than everything the series has done", () => {
    const noise = normal(17);
    const flat = Array.from({ length: 90 }, () => 50 + noise());
    assert.ok(run(series(flat, "A"), "A", { method: "naive", horizon: 30, level: 95 }).warnings.includes("wide-interval"));
    const trend = Array.from({ length: 90 }, (_, index) => 50 + 2 * index + noise());
    assert.ok(!run(series(trend, "A"), "A", { method: "drift", horizon: 3 }).warnings.includes("wide-interval"));
  });
});

describe("the calendar", () => {
  it("dates the forecast exactly as the projection does", () => {
    for (const frequency of ["D", "M", "Q", "S", "A"] as const) {
      const points = series(walk(6, 90), frequency);
      assert.deepEqual(run(points, frequency, { horizon: 7 }).days, projectTrend(points, frequency, 7)?.ahead.days.slice(1), frequency);
    }
  });

  it("steps over a daily series with holes by its average gap", () => {
    const whole = series(walk(6, 120), "D");
    const keep = (_: number, index: number) => index % 11 !== 0 && (index < 50 || index > 60);
    const points = { days: whole.days.filter(keep), values: whole.values.filter(keep) };
    const result = run(points, "D", { horizon: 9 });
    assert.deepEqual(result.days, projectTrend(points, "D", 9)?.ahead.days.slice(1));
    assert.equal(result.n, points.days.length);
  });

  it("reads a monthly series from its last hole on, so a season keeps its months", () => {
    const whole = series(seasonal(120, 0.4), "M");
    const early = { days: whole.days.filter((_, index) => index !== 20), values: whole.values.filter((_, index) => index !== 20) };
    const result = run(early, "M", { method: "holt-winters", horizon: 12 });
    assert.equal(result.n, 99);
    assert.equal(result.from, whole.days[21]);
    result.mean.forEach((value, index) => near(value, 100 + 0.4 * (120 + index) + (SHAPE[(120 + index) % 12] as number), 1e-6));
    // With the hole too recent, all the history is used and no season is assumed.
    const late = { days: whole.days.filter((_, index) => index !== 110), values: whole.values.filter((_, index) => index !== 110) };
    const loose = run(late, "M");
    assert.equal(loose.season, 1);
    assert.equal(loose.n, 119);
    assert.ok(loose.candidates.every((candidate) => candidate.method !== "snaive" && candidate.method !== "holt-winters"));
  });
});

describe("the engine", () => {
  it("gives the same answer twice and leaves its input alone", () => {
    const points = series(seasonal(120, 0.4, normal(8)), "M");
    const copy = structuredClone(points);
    Object.freeze(points.days);
    Object.freeze(points.values);
    const first = run(points, "M", { horizon: 12 });
    assert.deepEqual(run(points, "M", { horizon: 12 }), first);
    assert.deepEqual(points, copy);
  });

  it("scores every method on 1,300 daily points without being felt", () => {
    const points = series(walk(12, 1300), "D");
    const options: ForecastOptions = { method: "auto", horizon: 60, level: 95 };
    let best = Number.POSITIVE_INFINITY;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const start = performance.now();
      forecastSeries(points, "D", options);
      best = Math.min(best, performance.now() - start);
    }
    // The target is well under 50 ms. The guard is loose because this runs next to other work.
    assert.ok(best < 120, `${best.toFixed(1)} ms`);
  });
});
