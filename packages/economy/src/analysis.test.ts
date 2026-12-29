import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  MIN_PAIRS,
  alignedSeries,
  bucketDay,
  bucketOf,
  coarsest,
  correlationMatrix,
  eventPath,
  lagProfile,
  leastSquares,
  linearFit,
  pairUp,
  projectTrend,
  regressSeries,
  resample,
  rollingCorrelation,
  seasonGrid,
  strongestLag,
  type Bucketed,
} from "./analysis.js";
import { assist, type AssistantContext } from "./assistant.js";
import {
  auctionChannel,
  auctionMonths,
  auctionSummary,
  conversionGraph,
  impliedRate,
  paymentCurrency,
  termDays,
} from "./auction-analysis.js";
import { AUCTION_RESULTS_FROM } from "./auction-results.js";
import { AUCTION_COVERAGE_FROM, readAuctions, type AuctionRecord } from "./auctions.js";
import { COMMODITY_SOURCE_ID, MARKET_RELAY_SOURCE_ID, PUBLISHED_SERIES, SOURCES, isUnofficialSeries } from "./catalog.js";
import {
  FLOW_IDS,
  MAX_PROJECTION,
  MAX_REGRESSORS,
  PRESET_IDS,
  SERIES,
  applyActions,
  dashboardFromUnknown,
  normalizeWidget,
  presetWidgets,
  reduceDashboard,
  seriesRefIds,
  type DashboardAction,
  type DashboardState,
  type WidgetDraft,
} from "./dashboard.js";
import { EVENT_CATEGORIES, POLICY_EVENTS, eventById } from "./events.js";
import { buildFlow, flowSeriesIds, layoutFlow, traceFlow } from "./flows.js";
import { SeriesIndex, dayNumber, isoDay, mergePacked } from "./pack.js";
import { parseCommoditySheet, parseData912 } from "./parse.js";
import type { PackedSnapshot } from "./types.js";

const TODAY = "2026-12-18";

function months(from: string, values: number[]): Bucketed {
  const start = bucketOf(dayNumber(from), "M");
  return { frequency: "M", buckets: values.map((_, position) => start + position), values };
}

describe("analysis engine", () => {
  it("names the period a day falls in and its first day", () => {
    const day = dayNumber("2025-04-14");
    assert.equal(isoDay(bucketDay(bucketOf(day, "M"), "M")), "2025-04-01");
    assert.equal(isoDay(bucketDay(bucketOf(day, "Q"), "Q")), "2025-04-01");
    assert.equal(isoDay(bucketDay(bucketOf(dayNumber("2025-03-31"), "Q"), "Q")), "2025-01-01");
    assert.equal(isoDay(bucketDay(bucketOf(day, "S"), "S")), "2025-01-01");
    assert.equal(isoDay(bucketDay(bucketOf(day, "A"), "A")), "2025-01-01");
    assert.equal(bucketOf(day, "D"), day);
    assert.equal(coarsest(["D", "M", "Q"]), "Q");
    assert.equal(coarsest(["M"]), "M");
  });

  it("reads a faster series as the mean of each period and never fills a hole", () => {
    const column = {
      days: [dayNumber("2024-01-10"), dayNumber("2024-01-20"), dayNumber("2024-03-05")],
      values: [10, 20, 7],
    };
    const monthly = resample(column, "M");
    assert.deepEqual(monthly.values, [15, 7]);
    // February has no observation, so it has no period: the two buckets are two apart.
    assert.equal((monthly.buckets[1] ?? 0) - (monthly.buckets[0] ?? 0), 2);
    assert.deepEqual(resample(column, "Q").values, [37 / 3]);
  });

  it("applies the calculation on the shared calendar", () => {
    const days: number[] = [];
    const values: number[] = [];
    for (let month = 0; month < 30; month += 1) {
      const date = new Date(Date.UTC(2023, month, 1));
      days.push(dayNumber(date.toISOString().slice(0, 10)));
      values.push(100 * 1.02 ** month);
    }
    const yoy = alignedSeries({ days, values }, "M", "yoy", dayNumber("2024-01-01"), dayNumber("2025-06-01"));
    assert.equal(yoy.frequency, "M");
    assert.equal(isoDay(bucketDay(yoy.buckets[0] ?? 0, "M")), "2024-01-01");
    for (const value of yoy.values) assert.ok(Math.abs(value - (1.02 ** 12 - 1) * 100) < 1e-6);
  });

  it("pairs period by period, with a lag when asked", () => {
    const x = months("2024-01-01", [1, 2, 3, 4, 5, 6, 7, 8]);
    const y = months("2024-01-01", [0, 0, 2, 4, 6, 8, 10, 12]);
    assert.equal(pairUp(x, y).length, 8);
    // With a lag of two, January of x meets March of y.
    const lagged = pairUp(x, y, 2);
    assert.equal(lagged.length, 6);
    assert.deepEqual(lagged[0], { day: dayNumber("2024-01-01"), x: 1, y: 2 });
    const fit = linearFit(lagged);
    assert.ok(fit);
    assert.ok(Math.abs(fit.r - 1) < 1e-9);
    assert.ok(Math.abs(fit.slope - 2) < 1e-9);
    assert.equal(fit.n, 6);
  });

  it("gives no correlation for too few pairs or a flat series", () => {
    const x = months("2024-01-01", [1, 2, 3, 4, 5]);
    assert.equal(linearFit(pairUp(x, x)), null);
    assert.ok(MIN_PAIRS > 5);
    const flat = months("2024-01-01", [3, 3, 3, 3, 3, 3, 3, 3]);
    const rising = months("2024-01-01", [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.equal(linearFit(pairUp(flat, rising)), null);
  });

  it("fits one series on one other the way a correlation does, with the textbook standard errors", () => {
    const xs = [1, 2, 3, 4, 5, 6, 7, 8];
    const ys = [2.1, 3.9, 6.2, 7.8, 10.1, 12.2, 13.8, 16.1];
    const fit = linearFit(xs.map((x, position) => ({ day: position, x, y: ys[position] as number })));
    const regression = leastSquares(ys, [xs]);
    assert.ok(fit && regression);
    assert.ok(Math.abs((regression.coefficients[1] as number) - fit.slope) < 1e-9);
    assert.ok(Math.abs((regression.coefficients[0] as number) - fit.intercept) < 1e-9);
    assert.ok(Math.abs(regression.r2 - fit.r2) < 1e-9);
    const meanX = 4.5;
    const sxx = xs.reduce((total, x) => total + (x - meanX) ** 2, 0);
    const variance = regression.residuals.reduce((total, value) => total + value * value, 0) / (8 - 2);
    assert.ok(Math.abs((regression.errors[1] as number) - Math.sqrt(variance / sxx)) < 1e-9);
    assert.ok(Math.abs((regression.errors[0] as number) - Math.sqrt(variance * (1 / 8 + meanX ** 2 / sxx))) < 1e-9);
    assert.ok(Math.abs((regression.t[1] as number) - fit.slope / Math.sqrt(variance / sxx)) < 1e-6);
  });

  it("fits one series on two others and matches the normal equations solved by hand", () => {
    const a = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const b = [5, 3, 8, 1, 9, 2, 7, 4, 6, 0, 3, 8];
    const noise = [0.4, -0.3, 0.2, -0.5, 0.1, 0.3, -0.2, -0.4, 0.5, -0.1, 0.2, -0.2];
    const y = a.map((value, position) => 4 + 2 * value - 3 * (b[position] as number) + (noise[position] as number));
    const regression = leastSquares(y, [a, b]);
    assert.ok(regression);
    assert.equal(regression.n, 12);
    // (X'X)⁻¹ X'y with X = [1, a, b], inverted by cofactors.
    const rows = a.map((value, position) => [1, value, b[position] as number]);
    const xtx = [0, 1, 2].map((i) => [0, 1, 2].map((j) => rows.reduce((total, row) => total + (row[i] as number) * (row[j] as number), 0)));
    const xty = [0, 1, 2].map((i) => rows.reduce((total, row, position) => total + (row[i] as number) * (y[position] as number), 0));
    const m = (i: number, j: number) => (xtx[i] as number[])[j] as number;
    const cofactor = (i: number, j: number) => {
      const [r1, r2] = [0, 1, 2].filter((row) => row !== i) as [number, number];
      const [c1, c2] = [0, 1, 2].filter((column) => column !== j) as [number, number];
      return ((i + j) % 2 === 0 ? 1 : -1) * (m(r1, c1) * m(r2, c2) - m(r1, c2) * m(r2, c1));
    };
    const determinant = [0, 1, 2].reduce((total, j) => total + m(0, j) * cofactor(0, j), 0);
    const inverse = [0, 1, 2].map((i) => [0, 1, 2].map((j) => cofactor(j, i) / determinant));
    const expected = inverse.map((row) => row.reduce((total, value, j) => total + value * (xty[j] as number), 0));
    const variance = regression.residuals.reduce((total, value) => total + value * value, 0) / (12 - 3);
    for (const position of [0, 1, 2]) {
      assert.ok(Math.abs((regression.coefficients[position] as number) - (expected[position] as number)) < 1e-8, `coefficient ${position}`);
      assert.ok(Math.abs((regression.errors[position] as number) - Math.sqrt(variance * ((inverse[position] as number[])[position] as number))) < 1e-8, `error ${position}`);
    }
    assert.ok(regression.adjustedR2 < regression.r2 && regression.r2 > 0.99);
    regression.fitted.forEach((value, position) => assert.ok(Math.abs(value + (regression.residuals[position] as number) - (y[position] as number)) < 1e-9));
  });

  it("reports no fit for too few periods, a flat series or explaining series that repeat each other", () => {
    const a = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const y = [3, 1, 4, 1, 5, 9, 2, 6, 5, 3, 5, 8];
    assert.equal(leastSquares(y.slice(0, 5), [a.slice(0, 5)]), null);
    // Two explaining series need ten periods.
    assert.equal(leastSquares(y.slice(0, 9), [a.slice(0, 9), [2, 7, 1, 8, 2, 8, 1, 8, 2]]), null);
    assert.equal(leastSquares(y.map(() => 7), [a]), null);
    assert.equal(leastSquares(y, [a, a.map((value) => 3 * value - 1)]), null);
    assert.equal(leastSquares(y, [a, a.map(() => 4)]), null);
    assert.equal(leastSquares(y, []), null);
  });

  it("explains a series with others over the periods all of them have", () => {
    const explained = months("2024-01-01", [5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27]);
    const driver = months("2024-03-01", [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const result = regressSeries(explained, [driver]);
    assert.ok(result);
    // The driver starts in March, so the fit has ten periods and dates them from March.
    assert.equal(result.n, 10);
    assert.equal(isoDay(result.days[0] ?? 0), "2024-03-01");
    assert.ok(Math.abs((result.coefficients[1] as number) - 2) < 1e-9);
    assert.deepEqual(result.actual.slice(0, 2), [9, 11]);
    assert.equal(regressSeries(explained, [months("2025-06-01", [1, 2, 3, 4, 5, 6, 7])]), null);
  });

  it("continues the line fitted to a range and dates the periods ahead on the series' calendar", () => {
    const series = months("2024-01-01", [10, 12, 14, 16, 18, 20, 22, 24]);
    const points = { days: series.buckets.map((bucket) => bucketDay(bucket, "M")), values: series.values };
    const projection = projectTrend(points, "M", 3);
    assert.ok(projection);
    assert.equal(projection.n, 8);
    assert.ok(Math.abs(projection.slope - 2) < 1e-9);
    // The first point ahead is the line at the last period, so the two lines join.
    assert.deepEqual(projection.ahead.days.map(isoDay), ["2024-08-01", "2024-09-01", "2024-10-01", "2024-11-01"]);
    projection.ahead.values.forEach((value, position) => assert.ok(Math.abs(value - (24 + 2 * position)) < 1e-9));
    assert.equal(projection.fitted.days.length, 8);
    const daily = { days: [100, 101, 102, 105, 106, 107, 108, 109], values: [1, 2, 3, 4, 5, 6, 7, 8] };
    const sessions = projectTrend(daily, "D", 2);
    assert.ok(sessions && (sessions.ahead.days[1] ?? 0) > 109 && (sessions.ahead.days[2] ?? 0) > (sessions.ahead.days[1] ?? 0));
    assert.equal(projectTrend({ days: points.days.slice(0, 4), values: points.values.slice(0, 4) }, "M", 3), null);
    assert.equal(projectTrend(points, "M", 0), null);
  });

  it("finds the lag at which two series move most together", () => {
    const wave = Array.from({ length: 40 }, (_, position) => Math.sin(position / 3) + position * 0.01);
    const x = months("2020-01-01", wave);
    // y repeats x three months later.
    const y: Bucketed = { frequency: "M", buckets: x.buckets.map((bucket) => bucket + 3), values: wave };
    const profile = lagProfile(x, y, 6);
    assert.equal(profile.length, 13);
    assert.deepEqual(profile.map((point) => point.lag), [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6]);
    const best = strongestLag(profile);
    assert.equal(best?.lag, 3);
    assert.ok(Math.abs((best?.r ?? 0) - 1) < 1e-9);
  });

  it("moves a window over the pairs and reads a matrix", () => {
    const x = months("2020-01-01", Array.from({ length: 30 }, (_, position) => position));
    const y = months("2020-01-01", Array.from({ length: 30 }, (_, position) => (position < 15 ? position : 30 - position)));
    const rolling = rollingCorrelation(pairUp(x, y), 8);
    assert.equal(rolling.days.length, 30 - 8 + 1);
    assert.ok(Math.abs((rolling.values[0] ?? 0) - 1) < 1e-9);
    assert.ok(Math.abs((rolling.values[rolling.values.length - 1] ?? 0) + 1) < 1e-9);
    const matrix = correlationMatrix([x, y, x]);
    assert.equal(matrix.length, 3);
    assert.ok(Math.abs((matrix[0]?.[2]?.r ?? 0) - 1) < 1e-9);
    assert.equal(matrix[0]?.[1]?.n, 30);
    assert.equal(matrix[1]?.[0]?.r, matrix[0]?.[1]?.r);
  });

  it("reads a series around a date without counting the period of the date", () => {
    const series = months("2025-01-01", [100, 110, 120, 200, 210, 220, 230]);
    const path = eventPath(series, dayNumber("2025-04-14"), 3, 3, false);
    assert.deepEqual(path.offsets, [-3, -2, -1, 0, 1, 2, 3]);
    assert.deepEqual(path.values, [100, 110, 120, 200, 210, 220, 230]);
    assert.deepEqual(path.before, { mean: 110, n: 3 });
    assert.deepEqual(path.after, { mean: 220, n: 3 });
    assert.deepEqual(path.base, { day: dayNumber("2025-03-01"), value: 120 });
    // Indexed: the last period before the date is 100.
    const indexed = eventPath(series, dayNumber("2025-04-14"), 2, 1, true);
    assert.deepEqual(indexed.values.map((value) => (value == null ? null : Math.round(value * 100) / 100)), [91.67, 100, 166.67, 175]);
    // Outside the series there is nothing to read.
    const early = eventPath(series, dayNumber("2020-01-01"), 2, 2, true);
    assert.ok(early.values.every((value) => value == null));
    assert.equal(early.before, null);
  });

  it("lays a monthly series out as years by months", () => {
    const grid = seasonGrid(months("2023-11-01", [1, 2, 3, 4]));
    assert.ok(grid);
    assert.equal(grid.columns, 12);
    assert.deepEqual(grid.years, [2023, 2024]);
    assert.equal(grid.cells[0]?.[10], 1);
    assert.equal(grid.cells[0]?.[11], 2);
    assert.equal(grid.cells[1]?.[0], 3);
    assert.equal(grid.cells[1]?.[5], null);
    assert.equal(grid.min, 1);
    assert.equal(grid.max, 4);
    assert.equal(seasonGrid({ frequency: "D", buckets: [1], values: [1] }), null);
  });
});

describe("package index", () => {
  it("reaches no Node module, because the panel bundles it for the browser", () => {
    const seen = new Set<string>();
    const queue = ["index.ts"];
    while (queue.length > 0) {
      const file = queue.pop() as string;
      if (seen.has(file)) continue;
      seen.add(file);
      const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
      for (const match of source.matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)) {
        const target = match[1] ?? "";
        assert.ok(!target.startsWith("node:"), `${file} imports ${target}`);
        if (target.startsWith("./")) queue.push(target.slice(2).replace(/\.js$/, ".ts"));
      }
    }
    assert.ok(seen.has("xlsx.ts") && seen.has("assistant.ts"));
    assert.ok(!seen.has("inflate-node.ts"));
  });
});

describe("widget model for the new kinds", () => {
  const known = () => true;
  const a = { id: SERIES.exports };
  const b = { id: SERIES.imports };

  it("keeps one mark per series only when a chart mixes them", () => {
    const mixed = normalizeWidget({ kind: "chart", series: [a, b], marks: ["bars", "line"] }, "w1", known);
    assert.deepEqual(mixed?.marks, ["bars", "line"]);
    const same = normalizeWidget({ kind: "chart", series: [a, b], marks: ["line", "line"] }, "w1", known);
    assert.equal(same?.marks, undefined);
    // A mark stays with its series when an earlier series is dropped.
    const dropped = normalizeWidget({ kind: "chart", series: [{ id: "nope" }, a, b], marks: ["area", "bars", "line"] }, "w1", (id) => id !== "nope");
    assert.deepEqual(dropped?.series, [a, b]);
    assert.deepEqual(dropped?.marks, ["bars", "line"]);
    // A stack is one mark for the whole chart.
    assert.equal(normalizeWidget({ kind: "chart", series: [a, b], mark: "stack", marks: ["bars", "line"] }, "w1", known)?.marks, undefined);
  });

  it("validates a pair, a lag, the dates of an event and a flow", () => {
    assert.equal(normalizeWidget({ kind: "scatter", series: [a] }, "w1", known), null);
    const scatter = normalizeWidget({ kind: "scatter", series: [a, b, { id: SERIES.reserves }], lag: 3 }, "w1", known);
    assert.equal(scatter?.series.length, 2);
    assert.equal(scatter?.lag, 3);
    assert.equal(scatter?.transform, "yoy");
    assert.equal(normalizeWidget({ kind: "scatter", series: [a, b], lag: 99 }, "w1", known)?.lag, undefined);
    // A matrix has no single lag.
    assert.equal(normalizeWidget({ kind: "correlation", series: [a, b, { id: SERIES.reserves }], lag: 2 }, "w1", known)?.lag, undefined);

    assert.equal(normalizeWidget({ kind: "event", series: [a] }, "w1", known), null);
    assert.equal(normalizeWidget({ kind: "event", series: [a], anchors: ["<script>"] }, "w1", known), null);
    const event = normalizeWidget({ kind: "event", series: [a], anchors: ["fx-controls.2025-04-11", "2023-12-13", "2023-12-13", "no good"], window: { before: 6, after: 9999 } }, "w1", known);
    assert.deepEqual(event?.anchors, ["fx-controls.2025-04-11", "2023-12-13"]);
    assert.deepEqual(event?.window, { before: 6, after: 12 });
    assert.equal(event?.transform, "index");

    assert.equal(normalizeWidget({ kind: "sankey" }, "w1", known), null);
    assert.equal(normalizeWidget({ kind: "sankey", flow: "nope" }, "w1", known), null);
    assert.deepEqual(normalizeWidget({ kind: "sankey", flow: "fiscal" }, "w1", known), { id: "w1", kind: "sankey", span: 4, series: [], transform: "level", mark: "line", flow: "fiscal" });
    assert.equal(normalizeWidget({ kind: "heatmap", series: [a, b] }, "w1", known)?.series.length, 1);
    assert.equal(normalizeWidget({ kind: "auctions", series: [a] }, "w1", known)?.series.length, 0);
  });

  it("validates a regression and the periods a chart projects", () => {
    assert.equal(normalizeWidget({ kind: "regression", series: [a] }, "w1", known), null);
    const regression = normalizeWidget({ kind: "regression", series: [a, b] }, "w1", known);
    assert.equal(regression?.series.length, 2);
    // Like a pair: levels of peso series fit each other whatever else they do.
    assert.equal(regression?.transform, "yoy");
    const many = Array.from({ length: 8 }, (_, position) => ({ expr: `[${SERIES.reserves}] * ${position + 1}` }));
    assert.equal(normalizeWidget({ kind: "regression", series: many }, "w1", known)?.series.length, MAX_REGRESSORS + 1);

    assert.equal(normalizeWidget({ kind: "chart", series: [a], projection: 6 }, "w1", known)?.projection, 6);
    for (const projection of [0, -3, 2.5, MAX_PROJECTION + 1, "6"]) {
      assert.equal(normalizeWidget({ kind: "chart", series: [a], projection }, "w1", known)?.projection, undefined, String(projection));
    }
    // Only a chart draws it.
    assert.equal(normalizeWidget({ kind: "table", series: [a], projection: 6 }, "w1", known)?.projection, undefined);
  });

  it("opens a panel saved before these kinds existed exactly as it was", () => {
    const stored = {
      version: 1,
      range: { from: "2024-01-01", to: "2025-01-01" },
      compare: null,
      widgets: [
        { id: "w1", kind: "chart", span: 2, series: [a, b], transform: "level", mark: "bars" },
        { id: "w2", kind: "stat", span: 1, series: [a], transform: "yoy", mark: "line" },
        { id: "w3", kind: "definitions", span: 4, series: [], transform: "level", mark: "line", group: "fiscal" },
      ],
    };
    assert.deepEqual(dashboardFromUnknown(stored, known), stored);
  });

  it("keeps each series' mark when two charts are merged", () => {
    const state = applyActions(
      { version: 1, range: { from: "2024-01-01", to: TODAY }, compare: null, widgets: [] },
      [
        { type: "addWidget", widget: { kind: "chart", series: [a], mark: "bars" } },
        { type: "addWidget", widget: { kind: "chart", series: [b], mark: "line" } },
        { type: "mergeWidgets", sourceId: "w2", targetId: "w1" },
      ],
      known,
    );
    assert.equal(state.widgets.length, 1);
    assert.deepEqual(state.widgets[0]?.series, [a, b]);
    assert.deepEqual(state.widgets[0]?.marks, ["bars", "line"]);
  });
});

describe("policy events", () => {
  it("are dated, sourced, unique and in order", () => {
    const ids = new Set<string>();
    let previous = "";
    for (const event of POLICY_EVENTS) {
      assert.match(event.date, /^\d{4}-\d{2}-\d{2}$/, event.id);
      assert.ok(event.id.startsWith(`${event.category}.${event.date}`), event.id);
      assert.ok(EVENT_CATEGORIES.includes(event.category), event.id);
      assert.match(event.sourceUrl, /^https:\/\//, event.id);
      assert.ok(event.es.length > 0 && event.en.length > 0 && event.note.length > 0, event.id);
      assert.ok(!ids.has(event.id), event.id);
      ids.add(event.id);
      assert.ok(event.date >= previous, event.id);
      previous = event.date;
    }
    assert.equal(eventById("fx-controls.2025-04-11")?.date, "2025-04-11");
    assert.equal(eventById("nope"), undefined);
  });
});

describe("new sources", () => {
  it("reads data912 closes and refuses its error object", () => {
    const rows = parseData912(
      "d912.ggal",
      [
        { date: "2024-01-03", o: 1, h: 2, l: 1, c: 1500.5, v: 10 },
        { date: "2024-01-02", o: 1, h: 2, l: 1, c: 1490, v: 10 },
        { date: "2024-01-03", o: 1, h: 2, l: 1, c: 1501, v: 10 },
        { date: "2024-01-04", c: 0 },
        { date: "2024-01-05", c: null },
        { c: 3 },
      ],
      TODAY,
    );
    assert.deepEqual(rows.map((row) => [row.period, row.value]), [["2024-01-02", 1490], ["2024-01-03", 1501]]);
    assert.throws(() => parseData912("d912.nope", { Error: "Ticker not found" }, TODAY), /Ticker not found/);
    assert.throws(() => parseData912("d912.nope", null, TODAY), /not a list/);
  });

  it("reads the commodity sheet by column name and skips cells with no price", () => {
    const sheet: Array<Array<string | number | null>> = [
      ["World Bank Commodity Price Data (The Pink Sheet)", null, null],
      [null, "Crude oil, Brent", "Soybeans **", "Gold"],
      [null, "($/bbl)", "($/mt)", "($/troy oz)"],
      ["1960M01", "…", 94, 35.27],
      ["2026M11", 64.1, 421.5, 4100],
      ["note", 1, 2, 3],
    ];
    const wanted = new Map([["crude oil, brent", "wbc.brent"], ["soybeans", "wbc.soybeans"]]);
    const rows = parseCommoditySheet(sheet, wanted, TODAY);
    assert.deepEqual(
      rows.map((row) => `${row.seriesId} ${row.period} ${row.value}`),
      ["wbc.soybeans 1960-01-01 94", "wbc.brent 2026-11-01 64.1", "wbc.soybeans 2026-11-01 421.5"],
    );
    assert.throws(() => parseCommoditySheet(sheet, new Map([["lithium", "wbc.lithium"], ["crude oil, brent", "wbc.brent"]]), TODAY), /lithium/);
    assert.throws(() => parseCommoditySheet([["nothing"]], wanted, TODAY), /header/);
  });

  it("reads headers padded or starred the way the Pink Sheet writes them", () => {
    const sheet: Array<Array<string | number | null>> = [
      [null, "Crude oil, Brent", "Urea ", "Natural gas, Europe", "Beef **"],
      [null, "($/bbl)", "($/mt)", "($/mmbtu)", "($/kg)"],
      ["2026M11", 95.3, 414.4, 28.37, "…"],
    ];
    const wanted = new Map([["urea", "wbc.urea"], ["natural gas, europe", "wbc.gas-eu"]]);
    assert.deepEqual(
      parseCommoditySheet(sheet, wanted, TODAY).map((row) => `${row.seriesId} ${row.value}`),
      ["wbc.urea 414.4", "wbc.gas-eu 28.37"],
    );
  });

  it("lists the market series with unique ids, the dollar quotes in dollars, and the relayed quotes marked unofficial", () => {
    const ids = PUBLISHED_SERIES.map((item) => item.id);
    assert.equal(new Set(ids).size, ids.length);
    const byId = (id: string) => PUBLISHED_SERIES.find((item) => item.id === id);
    for (const id of ["d912.al30d", "d912.gd30d"]) assert.equal(byId(id)?.unit, "USD", id);
    for (const id of ["d912.bma", "d912.gd46", "d912.tx28", "d912.dicp"]) {
      assert.equal(byId(id)?.unit, "ARS", id);
      assert.equal(byId(id)?.sourceId, MARKET_RELAY_SOURCE_ID, id);
    }
    const wanted = PUBLISHED_SERIES.filter((item) => item.sourceId === COMMODITY_SOURCE_ID).map((item) => item.sourceKey);
    for (const column of ["Sunflower oil", "Natural gas, Europe", "Liquefied natural gas, Japan", "Urea", "DAP", "Aluminum", "Silver"]) {
      assert.ok(wanted.includes(column), column);
    }
  });

  it("says which sources are not official and gives every source a licence line", () => {
    const relayed = PUBLISHED_SERIES.filter((item) => item.sourceId === MARKET_RELAY_SOURCE_ID);
    assert.ok(relayed.length > 0);
    for (const item of relayed) {
      assert.ok(isUnofficialSeries(item), item.id);
      assert.match(item.publisher, /no oficial/, item.id);
    }
    const commodities = PUBLISHED_SERIES.filter((item) => item.sourceId === COMMODITY_SOURCE_ID);
    assert.ok(commodities.length > 0);
    for (const item of commodities) assert.equal(isUnofficialSeries(item), false, item.id);
    for (const sourceId of new Set(PUBLISHED_SERIES.map((item) => item.sourceId))) {
      const source = SOURCES.find((item) => item.id === sourceId);
      assert.ok(source && source.license.length > 0, sourceId);
    }
  });

  it("replaces only the series a partial read brought", () => {
    const meta = (id: string) => {
      const found = PUBLISHED_SERIES.find((item) => item.id === id);
      assert.ok(found, id);
      return found;
    };
    const base: PackedSnapshot = {
      format: "packed-1",
      generatedAt: "2026-12-18T00:00:00.000Z",
      vintage: TODAY,
      series: [meta(SERIES.reserves), meta(SERIES.base)],
      data: [
        { id: SERIES.base, t: [20000], v: [5] },
        { id: SERIES.reserves, t: [20000], v: [40000] },
      ],
      runs: [{ sourceId: "bcra-monetarias", ok: true, detail: "fetched", rows: 2 }],
    };
    const addition: PackedSnapshot = {
      format: "packed-1",
      generatedAt: "2026-12-18T09:00:00.000Z",
      vintage: TODAY,
      series: [meta(SERIES.advances), meta(SERIES.soybeans)],
      data: [
        { id: SERIES.advances, t: [20000], v: [9] },
        { id: SERIES.soybeans, t: [19000], v: [420] },
      ],
      runs: [
        { sourceId: "bcra-monetarias", ok: true, detail: "fetched", rows: 1 },
        { sourceId: COMMODITY_SOURCE_ID, ok: true, detail: "fetched", rows: 1 },
      ],
    };
    const merged = mergePacked(base, addition, { partial: true });
    // The same source was read for one new series: the two it already had stay.
    assert.deepEqual(merged.data.map((entry) => entry.id).sort(), [SERIES.advances, SERIES.base, SERIES.reserves, SERIES.soybeans].sort());
    assert.deepEqual(merged.runs.map((run) => `${run.sourceId} ${run.rows}`), ["bcra-monetarias 2", `${COMMODITY_SOURCE_ID} 1`]);
    // Without the option the whole source is replaced, which is what a full read means.
    assert.equal(mergePacked(base, addition).data.some((entry) => entry.id === SERIES.reserves), false);
  });
});

describe("money-flow graphs against the shipped snapshot", () => {
  const packed = JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")) as PackedSnapshot;
  const index = new SeriesIndex(packed);
  const range = { from: "2025-01-01", to: "2025-12-31" };

  it("every series a flow reads is in the catalog and in the snapshot", () => {
    for (const flow of FLOW_IDS) {
      for (const id of flowSeriesIds(flow)) {
        assert.ok(PUBLISHED_SERIES.some((item) => item.id === id), `${flow}: ${id}`);
        assert.ok(index.has(id), `${flow}: ${id}`);
      }
    }
  });

  it("builds every flow with links that are published series or a labelled remainder", () => {
    for (const flow of FLOW_IDS) {
      const graph = buildFlow(index, flow, range, "es");
      assert.ok(graph.links.length > 0, flow);
      assert.deepEqual(graph.missing, [], flow);
      const ids = new Set(graph.nodes.map((node) => node.id));
      assert.equal(ids.size, graph.nodes.length, flow);
      for (const link of graph.links) {
        assert.ok(ids.has(link.source) && ids.has(link.target), `${flow}: ${link.source} > ${link.target}`);
        assert.ok(link.value > 0 && Number.isFinite(link.value), `${flow}: ${link.source} > ${link.target}`);
      }
      // What is not a published series is a hub, a group, a result or a remainder, and says so.
      for (const node of graph.nodes) {
        if (node.role === "source" || node.role === "use") assert.ok((node.seriesIds ?? []).length > 0 || node.id.startsWith("group."), `${flow}: ${node.id}`);
      }
      for (const link of graph.links.filter((item) => item.remainder)) {
        const ends = [link.source, link.target].map((id) => graph.nodes.find((node) => node.id === id)?.role);
        assert.ok(ends.includes("remainder"), `${flow}: ${link.source} > ${link.target}`);
      }
    }
  });

  it("balances the hub of the fiscal flow: what comes in is what goes out", () => {
    const graph = buildFlow(index, "fiscal", range, "es");
    const into = graph.links.filter((link) => link.target === "hub").reduce((sum, link) => sum + link.value, 0);
    const out = graph.links.filter((link) => link.source === "hub").reduce((sum, link) => sum + link.value, 0);
    assert.ok(into > 0);
    assert.ok(Math.abs(into - out) / into < 1e-6, `${into} vs ${out}`);
  });

  it("lays a flow out inside its box and follows a route both ways", () => {
    const graph = buildFlow(index, "fiscal", range, "es");
    for (const [width, height] of [[900, 520], [360, 420]] as const) {
      const layout = layoutFlow(graph, width, height);
      assert.equal(layout.nodes.length, graph.nodes.length);
      assert.equal(layout.links.length, graph.links.length);
      for (const node of layout.nodes) {
        assert.ok(node.x >= 0 && node.x + node.width <= width + 0.5, `${node.id} x`);
        assert.ok(node.y >= -0.5 && node.y + node.height <= height + 0.5, `${node.id} y`);
        assert.ok(node.height > 0, node.id);
      }
      for (const link of layout.links) assert.ok(link.thickness > 0 && link.path.startsWith("M"));
    }
    const hub = traceFlow(graph, "hub");
    assert.equal(hub.links.size, graph.links.length);
    const leaf = graph.links.find((link) => link.target !== "hub" && link.source !== "hub");
    assert.ok(leaf);
    const route = traceFlow(graph, leaf.source);
    assert.ok(route.nodes.has(leaf.source) && route.nodes.has("hub"));
    assert.ok(route.links.size < graph.links.length);
  });

  it("gives an empty graph, not a wrong one, for a range with no data", () => {
    const graph = buildFlow(index, "fiscal", { from: "1990-01-01", to: "1990-12-31" }, "en");
    assert.equal(graph.links.length, 0);
  });
});

describe("Treasury placements", () => {
  const records = readAuctions(JSON.parse(readFileSync(new URL("../auctions.json", import.meta.url), "utf8")));
  const record = (patch: Partial<AuctionRecord>): AuctionRecord => ({
    settled: "2026-01-15",
    sheet: "letras",
    instrument: "LECAP/$/15-07-2026",
    family: "LECAP",
    issued: "2026-01-15",
    matures: "2026-07-15",
    coupon: "Cupón cero",
    currency: "ARP",
    nominal: 1000,
    effective: 900,
    price: 900,
    life: 181,
    ...patch,
  } as AuctionRecord);

  it("covers the dates the chat promises", () => {
    assert.ok(records.length > 1500);
    const first = records.reduce((low, item) => (item.settled < low ? item.settled : low), "9999");
    assert.ok(first >= AUCTION_COVERAGE_FROM, first);
    assert.equal(first.slice(0, 7), AUCTION_COVERAGE_FROM.slice(0, 7));
  });

  it("sorts each record into a channel and a currency of payment", () => {
    const channels = new Set(records.map(auctionChannel));
    assert.deepEqual([...channels].sort(), ["auction", "conversion", "exchange", "intra", "other"]);
    assert.equal(paymentCurrency({ currency: "ARP" }), "ARS");
    assert.equal(paymentCurrency({ currency: "UCP" }), "ARS");
    assert.equal(paymentCurrency({ currency: "USD" }), "USD");
    assert.equal(paymentCurrency({ currency: "DLK" }), "USD");
    assert.equal(termDays({ settled: "2026-01-15", matures: "2026-07-15" }), 181);
    assert.equal(termDays({ settled: "2026-01-15", matures: null }), null);
  });

  it("estimates the rate of a discount bill from its price and term", () => {
    const rate = impliedRate(record({}));
    assert.ok(rate);
    assert.equal(rate.method, "discount");
    assert.equal(rate.days, 181);
    assert.ok(Math.abs(rate.annual - ((1000 / 900) ** (365 / 181) - 1)) < 1e-9);
    assert.ok(Math.abs(rate.monthly - ((1000 / 900) ** (30 / 181) - 1)) < 1e-9);
    assert.equal(rate.redemption, 1000);
    assert.equal(rate.real, false);
    // No price, a price above par, or a week to maturity: no estimate.
    assert.equal(impliedRate(record({ price: null })), null);
    assert.equal(impliedRate(record({ price: 1010 })), null);
    assert.equal(impliedRate(record({ matures: "2026-01-18" })), null);
    // A coupon bond says nothing about its yield through the price alone.
    assert.equal(impliedRate(record({ coupon: "Tasa fija 5% anual", price: 950 })), null);
  });

  it("reads a capitalising bill through the monthly rate it publishes", () => {
    const rate = impliedRate(
      record({ coupon: "Tasa efectiva mensual capitalizable 2,5%", issued: "2026-01-15", settled: "2026-03-16", matures: "2026-07-15", price: 1040 }),
    );
    assert.ok(rate);
    assert.equal(rate.method, "capitalising");
    assert.ok(rate.redemption > 1150 && rate.redemption < 1165, String(rate.redemption));
    assert.ok(rate.annual > 0.2 && rate.annual < 0.6, String(rate.annual));
  });

  it("sums a month by family with no holes, and folds the tail into one bucket", () => {
    const sample = [
      record({ settled: "2026-01-15", family: "LECAP", effective: 100 }),
      record({ settled: "2026-01-20", family: "BONCER", effective: 50 }),
      record({ settled: "2026-03-02", family: "LECAP", effective: 30 }),
      record({ settled: "2026-03-05", family: "LELINK", effective: 5 }),
      record({ settled: "2026-03-06", family: "TAMAR", effective: null }),
    ];
    const months = auctionMonths(sample, (item) => item.family, { measure: "effective", top: 2, other: "Otros" });
    assert.deepEqual(months.months, ["2026-01-01", "2026-02-01", "2026-03-01"]);
    assert.deepEqual(months.keys, ["LECAP", "BONCER", "Otros"]);
    assert.deepEqual(months.values, [[100, 0, 30], [50, 0, 0], [0, 0, 5]]);
    assert.equal(months.skipped, 1);
  });

  it("summarises what was raised, how much was a new issue and at what rate", () => {
    const summary = auctionSummary([
      record({ effective: 900, nominal: 1000, reopening: false } as Partial<AuctionRecord>),
      record({ effective: 450, nominal: 500, reopening: true } as Partial<AuctionRecord>),
      record({ effective: null, nominal: 200 }),
    ]);
    assert.equal(summary.count, 3);
    assert.equal(summary.effective, 1350);
    assert.equal(summary.nominal, 1700);
    assert.equal(summary.firstIssue + summary.reopened, 1350);
    assert.equal(summary.withoutCash, 1);
    assert.ok(summary.rate != null && Math.abs(summary.rate - ((1000 / 900) ** (365 / 181) - 1)) < 1e-9);
    assert.ok(summary.rateCoverage > 0.99);
    assert.ok(Math.abs(summary.impliedInterest - 150) < 1e-6);
    const none = auctionSummary([]);
    assert.equal(none.count, 0);
    assert.equal(none.rate, null);
    assert.equal(none.termDays, null);
  });

  it("draws conversions as routes from the instrument retired to the one delivered", () => {
    const graph = conversionGraph(records, { out: "Sale", into: "Entra" });
    assert.ok(graph.count > 0);
    assert.ok(graph.links.length > 0);
    const ids = new Set(graph.nodes.map((node) => node.id));
    for (const link of graph.links) {
      assert.ok(link.source.startsWith("out:") && link.target.startsWith("in:"));
      assert.ok(ids.has(link.source) && ids.has(link.target));
      assert.ok(link.value > 0);
    }
    assert.equal(conversionGraph([], { out: "a", into: "b" }).links.length, 0);
  });
});

describe("chat grammar for crosses, events, auctions and routes", () => {
  const packed = JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")) as PackedSnapshot;
  const index = new SeriesIndex(packed);
  const known = (id: string) => index.has(id);
  const blank: DashboardState = { version: 1, range: { from: "2024-01-01", to: TODAY }, compare: null, widgets: [] };
  const context = (state: DashboardState, locale: "es" | "en" = "es"): AssistantContext => ({
    index,
    state,
    locale,
    today: TODAY,
    extent: { from: "2003-01-02", to: TODAY },
  });
  const ask = (message: string, state: DashboardState = blank, locale: "es" | "en" = "es") => assist(context(state, locale), message);
  const added = (actions: DashboardAction[]): WidgetDraft[] => actions.flatMap((action) => (action.type === "addWidget" ? [action.widget] : []));

  it("crosses two series as a scatter and a correlation, on changes", () => {
    const reply = ask("quiero ver empleo cruzado con actividad economica");
    assert.equal(reply.understood, true);
    const widgets = added(reply.actions);
    assert.deepEqual(widgets.map((item) => item.kind), ["scatter", "correlation"]);
    assert.deepEqual(widgets[0]?.series, [{ id: SERIES.employment }, { id: SERIES.emaeSa }]);
    assert.equal(widgets[0]?.transform, undefined);
    assert.match(reply.text, /variación interanual/);
    assert.match(reply.text, /no dice cuál causa a cuál/);
    // The reducer gives both the year-over-year default.
    const state = applyActions(blank, reply.actions, known);
    assert.deepEqual(state.widgets.map((item) => `${item.kind} ${item.transform}`), ["scatter yoy", "correlation yoy"]);
  });

  it("reads a lag, a named kind and three series as a matrix", () => {
    const lagged = added(ask("correlación entre actividad económica y empleo registrado con rezago de 3 meses").actions);
    assert.deepEqual(lagged.map((item) => item.kind), ["correlation"]);
    assert.equal(lagged[0]?.lag, 3);
    assert.deepEqual(lagged[0]?.series, [{ id: SERIES.emaeSa }, { id: SERIES.privateJobs }]);
    assert.deepEqual(added(ask("dispersión de exportaciones e importaciones").actions).map((item) => item.kind), ["scatter"]);
    const matrix = ask("correlacioná inflación, dólar mayorista y base monetaria");
    assert.deepEqual(added(matrix.actions).map((item) => `${item.kind} ${item.series?.length}`), ["correlation 3"]);
    assert.match(matrix.text, /matriz/);
    assert.deepEqual(added(ask("Cross registered employment with economic activity", blank, "en").actions).map((item) => item.kind), ["scatter", "correlation"]);
  });

  it("puts peso amounts in real terms before crossing them, unless asked for nominal", () => {
    const real = ask("cruzá recaudación con base monetaria");
    assert.deepEqual(added(real.actions)[0]?.series, [
      { op: "ratio", a: SERIES.revenue, b: SERIES.cpi, label: "Recaudación tributaria total / IPC" },
      { op: "ratio", a: SERIES.base, b: SERIES.cpi, label: "Base monetaria / IPC" },
    ]);
    assert.match(real.text, /divididas por el IPC/);
    const nominal = ask("cruzá recaudación nominal con base monetaria");
    assert.deepEqual(added(nominal.actions)[0]?.series, [{ id: SERIES.revenue }, { id: SERIES.base }]);
    assert.doesNotMatch(nominal.text, /divididas por el IPC/);
  });

  it("asks for the second series instead of guessing it", () => {
    const reply = ask("correlacioná la inflación");
    assert.equal(reply.understood, true);
    assert.deepEqual(reply.actions, []);
    assert.match(reply.text, /dos series/);
  });

  it("reads a series around the lifting of the exchange controls", () => {
    for (const message of [
      "el momento en que se abre el cepo y como afecta a la recaudacion",
      "¿Qué pasó con la recaudación cuando se abrió el cepo?",
      "recaudación antes y después del levantamiento del cepo",
    ]) {
      const reply = ask(message);
      assert.equal(reply.understood, true, message);
      const widgets = added(reply.actions);
      assert.equal(widgets.length, 1, message);
      assert.equal(widgets[0]?.kind, "event", message);
      assert.deepEqual(widgets[0]?.anchors, ["fx-controls.2025-04-11"], message);
      assert.deepEqual(widgets[0]?.series, [{ op: "ratio", a: SERIES.revenue, b: SERIES.cpi, label: "Recaudación tributaria total / IPC" }], message);
      assert.equal(widgets[0]?.transform, "index", message);
      // The date is a point to read around: the timeline does not move.
      assert.equal(reply.actions.some((action) => action.type === "setRange"), false, message);
      assert.match(reply.text, /lectura descriptiva/, message);
      assert.equal(reduceDashboard(blank, reply.actions[0] as DashboardAction, known).widgets.length, 1, message);
    }
    const english = added(ask("What happened to tax revenue when the exchange controls were lifted?", blank, "en").actions);
    assert.deepEqual(english[0]?.anchors, ["fx-controls.2025-04-11"]);
  });

  it("picks the measure by the year named, reads rates as published and takes a plain date", () => {
    assert.deepEqual(added(ask("reservas antes y después del levantamiento del cepo de 2015").actions)[0]?.anchors, ["fx-controls.2015-12-17"]);
    assert.deepEqual(added(ask("qué pasó con el dólar blue con el cepo de 2019").actions)[0]?.anchors, ["fx-controls.2019-09-01"]);
    const rate = added(ask("cómo afectó la devaluación a la inflación mensual").actions)[0];
    assert.deepEqual(rate?.anchors, ["fx-regime.2023-12-12"]);
    assert.equal(rate?.transform, "level");
    const dated = ask("reservas antes y después del 12/12/2023, 6 meses antes y después");
    const widget = added(dated.actions)[0];
    assert.deepEqual(widget?.anchors, ["2023-12-12"]);
    assert.deepEqual(widget?.window, { before: 6, after: 6 });
    assert.equal(dated.actions.some((action) => action.type === "setRange"), false);
    // A measure with no series named asks which one.
    const bare = ask("qué pasó cuando se abrió el cepo");
    assert.deepEqual(bare.actions, []);
    assert.match(bare.text, /qué serie/);
  });

  it("opens the Treasury auctions with their limits stated, once", () => {
    const reply = ask("quiero ver todas las licitaciones historicas del ministerio de economia, cuanto rollearon de deuda y a que tasas");
    assert.equal(reply.understood, true);
    // A widget for each reading the request names: every placement, what was rolled over, and the rates. The range goes
    // back to 2017, before the placements, so the rates are the communiqués' cut rates.
    assert.deepEqual(added(reply.actions), [{ kind: "auctions" }, { kind: "auctions", view: "rollover" }, { kind: "auctions", view: "cuts" }]);
    // From the first result communiqué (2017), not the first placement (2021).
    assert.deepEqual(reply.actions.find((action) => action.type === "setRange"), { type: "setRange", from: AUCTION_RESULTS_FROM, to: TODAY });
    assert.match(reply.text, /No se publica por licitación qué vencimiento cubre/);
    assert.match(reply.text, /comunicados de resultado/);
    assert.doesNotMatch(reply.text, /no hay una serie abierta/);
    const state = applyActions(blank, reply.actions, known);
    assert.equal(state.widgets[0]?.kind, "auctions");
    const again = ask("mostrame las licitaciones", state);
    assert.deepEqual(added(again.actions), []);
    assert.match(again.text, /Ya está en el panel/);
    const routes = ask("licitaciones del tesoro y de dónde venía esa deuda");
    // "De dónde venía" is a view of the placements (what was handed in for the new instruments) and the route graph of the debt.
    assert.deepEqual(added(routes.actions), [{ kind: "auctions", view: "routes" }, { kind: "sankey", flow: "debt" }]);
    assert.deepEqual(added(ask("Show all the Treasury auctions", blank, "en").actions), [{ kind: "auctions" }]);
    // Before the placements start, the widget opens on the demand, which the communiqués cover from 2017.
    const early = ask("mostrame las licitaciones del tesoro de 2018");
    assert.deepEqual(added(early.actions), [{ kind: "auctions", view: "demand" }]);
    // "All of them" moves the timeline to today in the same request, so it asks for the placements too.
    const all = ask("quiero ver todas las licitaciones historicas", applyActions(blank, early.actions, known));
    assert.deepEqual(added(all.actions), [{ kind: "auctions" }]);
    const rolled = ask("mostrame el rollover y las tasas de las licitaciones de 2018");
    assert.deepEqual(rolled.actions.filter((action) => action.type === "setRange"), [{ type: "setRange", from: "2018-01-01", to: "2018-12-31" }]);
    assert.deepEqual(added(rolled.actions), [{ kind: "auctions", view: "rollover" }, { kind: "auctions", view: "cuts" }]);
    assert.ok(AUCTION_COVERAGE_FROM > "2018-12-31");
  });

  it("draws a money-route graph for the account named", () => {
    assert.deepEqual(added(ask("rutas del dinero fiscal").actions), [{ kind: "sankey", flow: "fiscal" }]);
    assert.deepEqual(added(ask("de dónde salen los pesos de la base monetaria").actions), [{ kind: "sankey", flow: "monetary-base" }]);
    assert.deepEqual(added(ask("grafo de las reservas").actions), [{ kind: "sankey", flow: "reserves" }]);
    assert.deepEqual(added(ask("seguí la plata de la deuda").actions), [{ kind: "sankey", flow: "debt" }]);
    assert.deepEqual(added(ask("Follow the money", blank, "en").actions), [{ kind: "sankey", flow: "fiscal" }]);
    const reply = ask("rutas del dinero fiscal en 2025");
    assert.deepEqual(reply.actions.map((action) => action.type), ["setRange", "addWidget"]);
  });

  it("mixes bars and lines in one chart and stacks bars", () => {
    const mixed = ask("exportaciones en barras e importaciones en línea");
    assert.deepEqual(added(mixed.actions), [
      { kind: "chart", series: [{ id: SERIES.exports }, { id: SERIES.imports }], marks: ["bars", "line"], mark: "line", transform: "level", span: 2 },
    ]);
    assert.deepEqual(applyActions(blank, mixed.actions, known).widgets[0]?.marks, ["bars", "line"]);
    const panels = ask("recaudación en barras e inflación mensual en línea");
    assert.equal(added(panels.actions).length, 1);
    assert.match(panels.text, /No hay un segundo eje/);
    const stacked = added(ask("IVA, ganancias y retenciones en barras apiladas").actions);
    assert.equal(stacked.length, 1);
    assert.equal(stacked[0]?.mark, "stack");
    assert.equal(stacked[0]?.series?.length, 3);
    assert.equal(stacked[0]?.transform, "level");
  });

  it("marks policy events on a chart and takes them off without removing it", () => {
    const withEvents = ask("agregá el dólar mayorista con los eventos");
    assert.equal(added(withEvents.actions)[0]?.events, true);
    const state = applyActions(blank, withEvents.actions, known);
    assert.equal(state.widgets[0]?.events, true);
    const off = ask("sacá los eventos", state);
    assert.deepEqual(off.actions, [{ type: "updateWidget", id: "w1", patch: { events: false } }]);
    const cleared = applyActions(state, off.actions, known);
    assert.equal(cleared.widgets.length, 1);
    assert.equal(cleared.widgets[0]?.events, undefined);
    const on = ask("marcá los eventos", cleared);
    assert.deepEqual(on.actions, [{ type: "updateWidget", id: "w1", patch: { events: true } }]);
  });

  it("adds a heatmap and removes the new kinds by name", () => {
    assert.deepEqual(added(ask("mapa de calor de la inflación mensual").actions), [{ kind: "heatmap", series: [{ id: SERIES.cpiMonthly }], transform: "level" }]);
    let state = applyActions(
      blank,
      [
        { type: "addWidget", widget: { kind: "auctions" } },
        { type: "addWidget", widget: { kind: "sankey", flow: "fiscal" } },
        { type: "addWidget", widget: { kind: "stat", series: [{ id: SERIES.emaeSa }] } },
        { type: "addWidget", widget: { kind: "correlation", series: [{ id: SERIES.emaeSa }, { id: SERIES.privateJobs }] } },
      ],
      known,
    );
    assert.equal(state.widgets.length, 4);
    state = applyActions(state, ask("sacá las licitaciones", state).actions, known);
    assert.deepEqual(state.widgets.map((item) => item.kind), ["sankey", "stat", "correlation"]);
    state = applyActions(state, ask("sacá el grafo", state).actions, known);
    assert.deepEqual(state.widgets.map((item) => item.kind), ["stat", "correlation"]);
    // Only the correlation goes, not the tile that shows one of its series.
    state = applyActions(state, ask("sacá la correlación de actividad económica", state).actions, known);
    assert.deepEqual(state.widgets.map((item) => item.kind), ["stat"]);
  });

  it("reads the new series by their everyday names", () => {
    const one = (message: string) => added(ask(message).actions).flatMap((item) => item.series ?? []);
    assert.deepEqual(one("agregá la soja"), [{ id: SERIES.soybeans }]);
    assert.deepEqual(one("agregá el petróleo"), [{ id: SERIES.brent }]);
    assert.deepEqual(one("agregá retenciones"), [{ id: SERIES.exportDuties }]);
    assert.deepEqual(one("agregá la deuda externa"), [{ id: SERIES.externalDebt }]);
    assert.deepEqual(one("agregá empleo registrado"), [{ id: SERIES.privateJobs }]);
    const quote = ask("agregá galicia");
    assert.deepEqual(added(quote.actions)[0]?.series, [{ id: SERIES.ggal }]);
    assert.match(quote.text, /No es un dato oficial/);
  });

  it("sets two series side by side when a comparison names series and no dates", () => {
    for (const message of ["compará el precio de la soja con las exportaciones", "quiero ver la soja contra las exportaciones", "soja vs exportaciones"]) {
      const reply = ask(message);
      assert.deepEqual(reply.actions.map((action) => action.type), ["addWidget"], message);
      const [chart] = added(reply.actions);
      assert.equal(chart?.kind, "chart");
      assert.deepEqual(chart?.series, [{ id: "wbc.soybeans" }, { id: SERIES.exports }]);
      // Dollars per tonne and millions of dollars do not share a scale.
      assert.equal(chart?.transform, "index");
      assert.match(reply.text, /cruzá/);
    }
    // The same units stay as published.
    assert.equal(added(ask("ypf vs galicia").actions)[0]?.transform, "level");
    // "Desde 2020" is where the range starts.
    const since = ask("compará reservas con base monetaria desde 2020");
    assert.deepEqual(since.actions.map((action) => action.type), ["setRange", "addWidget"]);
    assert.deepEqual(since.actions[0], { type: "setRange", from: "2020-01-01", to: TODAY });
    // Two dates are still two points on the timeline.
    assert.deepEqual(ask("compará enero 2025 con hoy").actions.map((action) => action.type), ["setCompare"]);
    assert.equal(ask("compará reservas con base monetaria entre enero 2025 y hoy").actions[0]?.type, "setCompare");
  });

  it("reads what moved a stock as its route graph", () => {
    const flowOf = (message: string, locale: "es" | "en" = "es") => added(ask(message, blank, locale).actions).map((draft) => `${draft.kind}:${draft.flow}`);
    assert.deepEqual(flowOf("qué movió las reservas"), ["sankey:reserves"]);
    assert.deepEqual(flowOf("qué movió la base monetaria en 2024"), ["sankey:monetary-base"]);
    assert.deepEqual(flowOf("cómo se financia el tesoro"), ["sankey:debt"]);
    assert.deepEqual(flowOf("what moved the reserves", "en"), ["sankey:reserves"]);
    // The series by its name is still the series.
    assert.deepEqual(added(ask("agregá reservas").actions).map((draft) => draft.kind), ["chart"]);
  });

  it("draws a breakdown as one chart and names one tax as one series", () => {
    const taxes = added(ask("recaudación por tributo").actions);
    assert.equal(taxes.length, 1);
    assert.equal(taxes[0]?.series?.length, 8);
    assert.equal(taxes[0]?.mark, "line");
    assert.equal(added(ask("recaudación por tributo en barras apiladas").actions)[0]?.mark, "stack");
    assert.equal(added(ask("tabla de recaudación por tributo").actions)[0]?.kind, "table");

    assert.deepEqual(added(ask("agregá la recaudación por derechos de exportación").actions).map((draft) => draft.series), [[{ id: SERIES.exportDuties }]]);
    assert.deepEqual(added(ask("agregá la recaudación de iva").actions).map((draft) => draft.series), [[{ id: SERIES.vat }]]);
    assert.deepEqual(added(ask("agregá la recaudación").actions).map((draft) => draft.series), [[{ id: SERIES.revenue }]]);
    // Named apart, the total and a tax are two series. They share a unit, so they share a chart.
    assert.deepEqual(added(ask("agregá la recaudación y el iva").actions).map((draft) => draft.series), [[{ id: SERIES.revenue }, { id: SERIES.vat }]]);

    const english = added(ask("correlate the blue dollar with inflation", blank, "en").actions);
    assert.deepEqual(english[0]?.series, [{ id: SERIES.blue }, { id: "bcra.monetarias.27" }]);
  });

  it("reads the request as it was written: two asks in one sentence, with its typos", () => {
    const reply = ask("Quiero ver cosas como empleo cruzado con actividad economia, o el momento en que se abre el cepo y como afecta a la recaudacion, y cosas asi.");
    const drafts = added(reply.actions);
    assert.deepEqual(drafts.map((draft) => draft.kind), ["scatter", "correlation", "event"]);
    assert.deepEqual(drafts[0]?.series, [{ id: SERIES.employment }, { id: SERIES.emaeSa }]);
    assert.deepEqual(drafts[2]?.anchors, ["fx-controls.2025-04-11"]);
    assert.deepEqual(drafts[2]?.series?.map((item) => ("label" in item ? item.label : "")), ["Recaudación tributaria total / IPC"]);

    const auctions = ask(
      "quiero ver todas las licitaciones historicas del ministerio de economia, quiero ver cuanto rollearon de deuda, a que tasas de donde venia esa deuda, si fue deuda neuva, cuantos intereses devenga, etc.",
    );
    // Each question has its widget, in the order asked: every placement, what was rolled over, at which rates,
    // where the debt came from, whether it was new debt, and the interest it accrues. "Históricas" goes back to 2017, so the
    // rates are the communiqués' cut rates.
    assert.deepEqual(added(auctions.actions).map((draft) => `${draft.kind}:${draft.view ?? draft.flow ?? draft.mark ?? ""}`), [
      "auctions:",
      "auctions:rollover",
      "auctions:cuts",
      "auctions:routes",
      "sankey:debt",
      "auctions:table",
      "chart:stack",
    ]);
    assert.deepEqual(added(auctions.actions).at(-1)?.series, [{ id: SERIES.debtPaidInterest }, { id: SERIES.debtCapitalization }]);
    assert.deepEqual(auctions.actions[0], { type: "setRange", from: AUCTION_RESULTS_FROM, to: TODAY });
    // One question opens the widget on its reading, and moves the widget that is already there.
    assert.deepEqual(added(ask("cuánto rollearon de deuda").actions).map((draft) => draft.view), ["rollover"]);
    assert.deepEqual(added(ask("a qué tasas colocó deuda el Tesoro en las licitaciones").actions).map((draft) => draft.view), ["rates"]);
    // What the communiqués add: how much was bid, and the rate each auction cut at. "Tasa de corte" is not "tasas".
    assert.deepEqual(added(ask("cuánto se ofertó en las licitaciones del tesoro").actions).map((draft) => draft.view), ["demand"]);
    assert.deepEqual(added(ask("las tasas de corte de las licitaciones").actions).map((draft) => draft.view), ["cuts"]);
    assert.deepEqual(added(ask("el calendario de licitaciones del tesoro").actions).map((draft) => draft.view), ["calendar"]);
    assert.deepEqual(added(ask("la demanda y la curva de las licitaciones").actions).map((draft) => draft.view), ["demand", "cuts"]);
    assert.deepEqual(added(ask("Treasury auctions: bid to cover and cut-off rates", blank, "en").actions).map((draft) => draft.view), ["demand", "cuts"]);
    assert.deepEqual(added(ask("licitaciones del tesoro").actions).map((draft) => [draft.kind, draft.view]), [["auctions", undefined]]);
    const open = applyActions(blank, ask("licitaciones del tesoro").actions, known);
    const widget = open.widgets.find((item) => item.kind === "auctions");
    const moved = ask("cuánto fue deuda nueva en las licitaciones", open);
    assert.deepEqual(moved.actions, [{ type: "updateWidget", id: widget?.id, patch: { view: "table" } }]);
    assert.equal(applyActions(open, moved.actions, known).widgets.find((item) => item.kind === "auctions")?.view, "table");
    assert.deepEqual(added(ask("de dónde venía esa deuda").actions).map((draft) => [draft.kind, draft.flow]), [["sankey", "debt"]]);
  });

  it("draws the bonds and the stocks it has as one chart each, and says what debt data exists", () => {
    assert.deepEqual(added(ask("quiero ver bonos del pais").actions).map((draft) => draft.series), [[{ id: SERIES.al30 }, { id: SERIES.gd30 }]]);
    assert.deepEqual(added(ask("acciones y bonos").actions).map((draft) => draft.series), [
      [{ id: SERIES.ggal }, { id: SERIES.ypf }],
      [{ id: SERIES.al30 }, { id: SERIES.gd30 }],
    ]);
    // Two sources for one figure stay one chart each, as before.
    assert.equal(added(ask("agregá los dólares financieros").actions).length, 2);
  });

  it("draws the sovereign debt stock, what it is made of and why it moved", () => {
    assert.deepEqual(added(ask("deuda soberana").actions).map((draft) => draft.series), [[{ id: SERIES.debtGross }]]);
    assert.deepEqual(added(ask("composición de la deuda en barras apiladas").actions).map((draft) => [draft.mark, draft.series?.length]), [["stack", 7]]);
    // A stack is read as a total, so its parts have to add up to the published one in every month of the snapshot.
    const months = index.column(SERIES.debtGross)!;
    const partsOf = (message: string) => (added(ask(message).actions)[0]?.series ?? []).flatMap(seriesRefIds);
    const total = (ids: string[], day: number) => ids.reduce((sum, id) => sum + (index.at(id, day)?.value ?? Number.NaN), 0);
    const byCurrency = partsOf("deuda por moneda");
    const byInstrument = partsOf("deuda por instrumento");
    const byLaw = partsOf("deuda por legislación");
    assert.equal(byInstrument.length, 7);
    assert.equal(byLaw.length, 2);
    assert.ok(months.days.length >= 94);
    months.days.forEach((day, position) => {
      const gross = months.values[position]!;
      const outsideNormalPayment = total([SERIES.debtDeferred, SERIES.debtPending], day);
      assert.ok(Math.abs(total(byInstrument, day) - gross) < 1, `${isoDay(day)}: instruments ${total(byInstrument, day)} vs ${gross}`);
      assert.ok(Math.abs(total(byLaw, day) - gross) < 1, `${isoDay(day)}: laws ${total(byLaw, day)} vs ${gross}`);
      assert.ok(Math.abs(total(byCurrency, day) - (gross - outsideNormalPayment)) < 1, `${isoDay(day)}: currencies ${total(byCurrency, day)} vs ${gross - outsideNormalPayment}`);
    });
    // The reasons the stock moved add up to the month's published change, and the reply says what the unit does to peso debt.
    const reasons = partsOf("por qué subió la deuda");
    assert.equal(reasons.length, 8);
    const change = index.column(SERIES.debtChange)!;
    change.days.forEach((day, position) => {
      assert.ok(Math.abs(total(reasons, day) - change.values[position]!) < 1, `${isoDay(day)}: reasons ${total(reasons, day)} vs ${change.values[position]}`);
    });
    assert.match(ask("por qué subió la deuda").text, /suman la variación total/);
    assert.match(ask("why did the debt rise", blank, "en").text, /add up to the total change/);
    // The parts of one total are stacked unless the message asks for another mark.
    assert.deepEqual(added(ask("por qué subió la deuda").actions).map((draft) => [draft.mark, draft.series]), [
      [
        "stack",
        [
          { id: SERIES.debtNetOperations }, { id: SERIES.debtCapitalization }, { id: SERIES.debtCerAdjustment }, { id: SERIES.debtFxAdjustment },
          { id: SERIES.debtOtherAdjustments }, { id: SERIES.debtGuarantees }, { id: SERIES.debtConsolidation }, { id: SERIES.debtUntendered },
        ],
      ],
    ]);
    assert.deepEqual(added(ask("deuda por moneda en líneas").actions).map((draft) => draft.mark), ["line"]);
    // What the debt accrues is paid in cash or added to the principal: the two published parts, stacked.
    assert.deepEqual(added(ask("mostrame los intereses que devenga la deuda").actions).map((draft) => [draft.mark, draft.series]), [
      ["stack", [{ id: SERIES.debtPaidInterest }, { id: SERIES.debtCapitalization }]],
    ]);
    assert.deepEqual(added(ask("intereses capitalizados de la deuda").actions).map((draft) => draft.series), [[{ id: SERIES.debtCapitalization }]]);
    // "Cuántos" asks for the figure: the reply cites both parts, and puts them on the panel too.
    const figure = ask("cuántos intereses devenga la deuda");
    assert.deepEqual(added(figure.actions).map((draft) => [draft.kind, draft.mark, draft.series?.length]), [["chart", "stack", 2]]);
    assert.deepEqual(figure.citations.map((item) => item.seriesId), [SERIES.debtPaidInterest, SERIES.debtCapitalization]);
    const crossed = added(ask("cruzá la deuda bruta con el dólar mayorista").actions);
    assert.deepEqual(crossed.map((draft) => draft.kind), ["scatter", "correlation"]);
    assert.deepEqual(crossed[0]?.series, [{ id: SERIES.debtGross }, { id: SERIES.wholesale }]);
    // A snapshot without the debt bulletin says the stock has no series and where the other debt data is.
    const without = new SeriesIndex({ ...packed, series: packed.series.filter((item) => !item.id.startsWith("sfin.")), data: packed.data.filter((item) => !item.id.startsWith("sfin.")) });
    const gap = assist({ ...context(blank, "es"), index: without }, "deuda soberana");
    assert.equal(gap.actions.length, 0);
    assert.match(gap.text, /no hay una serie abierta/);
    assert.match(gap.text, /licitaciones del Tesoro desde 2021/);
  });

  it("names any series by the words of its published title", () => {
    const list = index.list().filter((meta) => index.has(meta.id));
    // Every title, as published, adds that series and nothing else.
    const missed = list.filter((meta) => {
      const drafts = added(ask(`agregá ${meta.title}`).actions);
      return !(drafts.length === 1 && drafts[0]?.series?.length === 1 && (drafts[0].series[0] as { id?: string }).id === meta.id);
    });
    assert.deepEqual(missed.map((meta) => meta.title), []);
    // So does every widget kind that reads one series, and a cross of two neighbours in the catalog.
    for (const meta of list) {
      assert.deepEqual(added(ask(`mapa de calor de ${meta.title}`).actions).map((draft) => [draft.kind, draft.series]), [["heatmap", [{ id: meta.id }]]], meta.title);
      assert.deepEqual(added(ask(`${meta.title} en barras`).actions).map((draft) => [draft.mark, draft.series]), [["bars", [{ id: meta.id }]]], meta.title);
    }
    // A cross and a before-and-after read the same names. A series in pesos comes back divided by the CPI, so the check is on the ids.
    const ids = (draft: WidgetDraft | undefined) => (draft?.series ?? []).flatMap(seriesRefIds);
    const crossMissed: string[] = [];
    const eventMissed: string[] = [];
    list.forEach((meta, position) => {
      const other = list[(position + 1) % list.length]!;
      const cross = added(ask(`cruzá ${meta.title} con ${other.title}`).actions);
      if (!(cross[0]?.kind === "scatter" && ids(cross[0]).includes(meta.id) && ids(cross[0]).includes(other.id))) crossMissed.push(`${meta.title} × ${other.title}`);
      const around = added(ask(`${meta.title} antes y después del 12/08/2019`).actions);
      if (!(around.length === 1 && around[0]?.kind === "event" && ids(around[0]).includes(meta.id))) eventMissed.push(meta.title);
    });
    assert.deepEqual(crossMissed, []);
    assert.deepEqual(eventMissed, []);
    // Part of a title is enough when no other title has those words.
    assert.deepEqual(added(ask("cruzá EMAE construcción con asalariados en la construcción").actions)[0]?.series, [
      { id: "sspm.11.3_VMATC_2004_M_12" },
      { id: "sspm.152.1_CTRUCCIEST_2009_M_20" },
    ]);
    assert.deepEqual(added(ask("subsidios a la energía en barras").actions).map((draft) => draft.series), [[{ id: "sspm.452.2_ENERGIAGIA_0_T_7_56" }]]);
    // Words that fit several titles equally add nothing: the reply lists the titles, and each one offered works.
    const unsure = ask("agregá transferencias a provincias");
    assert.equal(unsure.actions.length, 0);
    assert.match(unsure.text, /puede ser más de una serie/);
    assert.ok(unsure.suggestions.length >= 2);
    for (const offered of unsure.suggestions) assert.equal(added(ask(offered).actions).length, 1, offered);
    // The words that say how to read a series do not name one.
    assert.deepEqual(added(ask("variación interanual del dólar mayorista").actions).map((draft) => [draft.transform, draft.series]), [["yoy", [{ id: SERIES.wholesale }]]]);
  });

  // One test per class of free phrasing that the held-out requests showed. Some phrases are close to the held-out ones.
  const seriesOf = (message: string, locale: "es" | "en" = "es") => added(ask(message, blank, locale).actions).map((draft) => (draft.series ?? []).flatMap(seriesRefIds));
  const kindsOf = (message: string, locale: "es" | "en" = "es") => added(ask(message, blank, locale).actions).map((draft) => draft.kind);

  it("puts series named in one request on one chart when they can share a scale", () => {
    assert.deepEqual(seriesOf("badlar y tamar"), [[SERIES.badlar, SERIES.tamar]]);
    // Different units share a chart once a reading gives them one scale.
    const indexed = added(ask("soja y brent en base 100").actions);
    assert.deepEqual(indexed.map((draft) => [draft.transform, (draft.series ?? []).flatMap(seriesRefIds)]), [["index", [SERIES.soybeans, SERIES.brent]]]);
    assert.deepEqual(seriesOf("put imports and exports on one chart", "en"), [[SERIES.imports, SERIES.exports]]);
    // Different units and no reading: one chart each, as before.
    assert.equal(seriesOf("reservas y badlar").length, 2);
    // A name that is already two sources of one figure keeps a chart for each.
    assert.equal(seriesOf("agregá los dólares financieros").length, 2);
  });

  it("goes on with a list that only says what changes", () => {
    assert.deepEqual(seriesOf("asalariados registrados del sector privado y los del público, juntos"), [[SERIES.privateJobs, SERIES.publicJobs]]);
    assert.deepEqual(seriesOf("canasta básica total por adulto equivalente y la alimentaria en un gráfico"), [["sspm.150.1_CSTA_BATAL_0_D_20", "sspm.150.1_CSTA_BARIA_0_D_26"]]);
    // Words after a listed name narrow it to one series of its family.
    assert.deepEqual(seriesOf("salarios del sector público"), [["sspm.149.1_SOR_PUBICO_OCTU_0_14"]]);
    assert.deepEqual(seriesOf("índice de salarios privado vs público, base 100"), [["sspm.149.1_SOR_PRIADO_OCTU_0_25", "sspm.149.1_SOR_PUBICO_OCTU_0_14"]]);
    // A comma leaves no joining word: only a title one word away from the last one counts.
    assert.deepEqual(seriesOf("empleo en la construcción, la industria y el comercio, los tres juntos"), [
      ["sspm.152.1_CTRUCCIEST_2009_M_20", "sspm.152.1_ISTRIASEST_2009_M_33", "sspm.152.1_CRCIO_REST_2009_M_29"],
    ]);
    // "Con" starts another name: industry here is industrial production, not jobs in industry.
    assert.deepEqual(seriesOf("cruzá el empleo en la construcción con la industria")[0]?.includes("sspm.152.1_ISTRIASEST_2009_M_33"), false);
    // A title with a "no" the request does not have is the other one of the pair.
    assert.deepEqual(seriesOf("deuda en pesos ajustable por CER"), [[SERIES.debtPesosCer]]);
    assert.deepEqual(seriesOf("deuda en pesos no ajustable por CER"), [[SERIES.debtPesos]]);
  });

  it("does not read a year inside a name, a year span or a versus as two dates to compare", () => {
    const bond = ask("Bonar 2030 ley argentina y Global 2030 ley extranjera en base 100");
    assert.equal(bond.actions.some((action) => action.type === "setCompare" || action.type === "setRange"), false);
    assert.deepEqual(added(bond.actions).map((draft) => (draft.series ?? []).flatMap(seriesRefIds)), [[SERIES.al30, SERIES.gd30]]);
    assert.equal(ask("salarios privado vs público, base 100 en 2017").actions.some((action) => action.type === "setCompare"), false);
    assert.deepEqual(ask("poné el rango 2015-2019").actions, [{ type: "setRange", from: "2015-01-01", to: "2019-12-31" }]);
    // "Compará" with two dates still marks two points.
    assert.equal(ask("compará 2019 con 2023").actions.some((action) => action.type === "setCompare"), true);
    for (const action of ask("compará hoy con hoy").actions) if (action.type === "setCompare") assert.notEqual(action.a, action.b);
  });

  it("draws the widget a question names, and answers a plain question with the value", () => {
    assert.deepEqual(kindsOf("cuánto correlaciona la soja con las exportaciones"), ["correlation"]);
    assert.deepEqual(added(ask("cuánto se recaudó de IVA cada mes, en barras").actions).map((draft) => [draft.kind, draft.mark]), [["chart", "bars"]]);
    assert.deepEqual(kindsOf("a cuánto está el blue hoy, nomás el numerito"), ["stat"]);
    assert.deepEqual(kindsOf("what is the latest country risk? just the number", "en"), ["stat"]);
    const plain = ask("¿cuánto valía el blue el 13/12/2023?");
    assert.deepEqual(plain.actions, []);
    assert.equal(plain.citations[0]?.seriesId, SERIES.blue);
    // A reply that changes nothing still offers a next step.
    assert.ok(plain.suggestions.length > 0);
    // A table that says "para comparar" is still a table.
    assert.deepEqual(kindsOf("tabla con el blue, el MEP y el CCL para comparar"), ["table"]);
  });

  it("finds a measure by its decree, by the words of its title or by the month it names", () => {
    const anchorsOf = (message: string) => added(ask(message).actions).map((draft) => [draft.kind, draft.anchors]);
    assert.deepEqual(anchorsOf("retenciones antes y después del decreto 526/2025"), [["event", ["fiscal.2025-07-31"]]]);
    assert.deepEqual(anchorsOf("el dólar mayorista alrededor de la Com. A 8226"), [["event", ["fx-controls.2025-04-11"]]]);
    assert.deepEqual(anchorsOf("base monetaria después de que el BCRA dejó de licitar Leliq"), [["event", ["monetary.2023-12-18"]]]);
    assert.deepEqual(anchorsOf("importaciones antes y después de que se creó el impuesto PAIS"), [["event", ["fx-regime.2019-12-23"]]]);
    // "Sacó el cepo" lifts a control: it is the measure, not an order to take a widget off.
    assert.deepEqual(anchorsOf("reservas cuando Macri sacó el cepo en diciembre de 2015"), [["event", ["fx-controls.2015-12-17"]]]);
    assert.deepEqual(anchorsOf("importaciones después de que se eliminara el SIRA, el cronograma de pagos de importaciones"), [["event", ["fx-controls.2023-12-13"]]]);
    // A month and the words of a measure of that month give its day.
    assert.deepEqual(anchorsOf("cómo afectó a los derechos de exportación que los pusieran en 0 en diciembre de 2015"), [["event", ["fiscal.2015-12-16"]]]);
    assert.deepEqual(anchorsOf("cómo reaccionó el AL30 en las legislativas de 2025"), [["event", ["elections.2025-10-26"]]]);
    // An order to remove still removes.
    const withChart = reduceDashboard(blank, { type: "addWidget", widget: { kind: "chart", series: [{ id: SERIES.reserves }] } }, known);
    assert.equal(ask("sacá las reservas", withChart).actions[0]?.type, "removeWidget");
    assert.equal(ask("eliminar las reservas", withChart).actions[0]?.type, "removeWidget");
  });

  it("keeps a word that is part of a series name from being read as an order, a measure or a mark", () => {
    const pais = "sspm.142.3_IMPUESTO_PAIS_0_M_13_92";
    // The PAIS tax is a revenue series and a dated measure. Without a before-and-after word it is the series.
    assert.deepEqual(seriesOf("agregá el impuesto PAIS"), [[pais]]);
    assert.deepEqual(kindsOf("importaciones antes y después del impuesto PAIS"), ["event"]);
    // "Sacá las retenciones" takes the chart off. Only an exchange control is "lifted" by that verb.
    for (const [message, id] of [["sacá las retenciones", SERIES.exportDuties], ["sacá el impuesto pais", pais]] as const) {
      const withChart = reduceDashboard(blank, { type: "addWidget", widget: { kind: "chart", series: [{ id }] } }, known);
      assert.deepEqual(ask(message, withChart).actions.map((action) => action.type), ["removeWidget"], message);
    }
    // "Línea" inside "línea de pobreza" names no mark, so a question stays a question: the figure, and its tile.
    const value = ask("¿cuánto es la línea de pobreza?");
    assert.deepEqual(added(value.actions).map((draft) => [draft.kind, draft.series]), [["stat", [{ id: SERIES.povertyLine }]]]);
    assert.equal(value.citations[0]?.seriesId, SERIES.povertyLine);
    // A figure on a date is the whole answer: the panel shows today.
    const dated = ask("¿cuánto era la línea de pobreza en marzo de 2024?");
    assert.deepEqual(dated.actions, []);
    assert.equal(dated.citations[0]?.seriesId, SERIES.povertyLine);
    assert.deepEqual(ask("¿qué es la línea de indigencia?").actions, []);
    assert.deepEqual(ask("what is the poverty line?", blank, "en").actions, []);
    assert.deepEqual(added(ask("línea de pobreza en barras").actions).map((draft) => draft.mark), ["bars"]);
  });

  it("lists the measures when the words fit more than one, and each one it offers works", () => {
    const reply = ask("reservas después de la revisión del FMI");
    assert.deepEqual(reply.actions, []);
    assert.match(reply.text, /más de una medida/);
    assert.ok(reply.suggestions.length >= 2);
    for (const message of reply.suggestions) {
      const drafts = added(ask(message).actions);
      assert.deepEqual(drafts.map((draft) => draft.kind), ["event"], message);
      for (const action of ask(message).actions) assert.notEqual(reduceDashboard(blank, action, known), blank, message);
    }
  });

  it("reads a route by the stock it follows, and a mark as a chart of the series named", () => {
    const flowsOf = (message: string, locale: "es" | "en" = "es") => added(ask(message, blank, locale).actions).map((draft) => `${draft.kind}:${draft.flow ?? ""}`);
    assert.deepEqual(flowsOf("seguí la ruta de la base monetaria"), ["sankey:monetary-base"]);
    assert.deepEqual(flowsOf("el flujo de la deuda del tesoro"), ["sankey:debt"]);
    assert.deepEqual(flowsOf("reservas en un diagrama de flujo"), ["sankey:reserves"]);
    assert.deepEqual(flowsOf("flow diagram of the monetary base", "en"), ["sankey:monetary-base"]);
    const stacked = added(ask("de dónde viene la deuda: bajo ley argentina vs ley extranjera, apilado").actions);
    assert.deepEqual(stacked.map((draft) => [draft.kind, draft.mark, (draft.series ?? []).flatMap(seriesRefIds)]), [["chart", "stack", [SERIES.debtLawLocal, SERIES.debtLawForeign]]]);
  });

  it("reads a lag as a cross, and the names people give to parts of the debt, jobs by sector and taxes", () => {
    const lagged = added(ask("soja y exportaciones con 2 meses de rezago").actions);
    assert.deepEqual(lagged.map((draft) => draft.kind), ["scatter", "correlation"]);
    assert.equal(lagged[0]?.lag, 2);
    assert.deepEqual(seriesOf("cuánta deuda está en dólares, cuánta en pesos CER y cuánta en pesos sin ajuste, apilado"), [[SERIES.debtDollars, SERIES.debtPesosCer, SERIES.debtPesos]]);
    assert.deepEqual(seriesOf("empleo industrial"), [["sspm.152.1_ISTRIASEST_2009_M_33"]]);
    assert.deepEqual(seriesOf("tabla de IVA, ganancias y cheque"), [[SERIES.vat, SERIES.incomeTax, SERIES.chequeTax]]);
    assert.deepEqual(seriesOf("fuel tax revenue", "en"), [[SERIES.fuelTax]]);
    assert.deepEqual(seriesOf("exportaciones de productos primarios, MOA y MOI apiladas"), [["sspm.74.3_IEPP_0_M_35", "sspm.74.3_IEMOA_0_M_48", "sspm.74.3_IEMOI_0_M_46"]]);
    // Other ways of asking for a cross, a tile, a heat map and a range, and a publisher's name that names no series.
    assert.deepEqual(kindsOf("¿la badlar se mueve con la inflación mensual?"), ["scatter", "correlation"].slice(1));
    assert.deepEqual(kindsOf("reservas y base monetaria, una contra la otra"), ["scatter"]);
    assert.deepEqual(kindsOf("riesgo país en un recuadro"), ["stat"]);
    assert.deepEqual(kindsOf("calendario de calor de la recaudación de IVA"), ["heatmap"]);
    assert.equal(ask("zoom to the last five years", blank, "en").actions[0]?.type, "setRange");
    assert.deepEqual(added(ask("reservas alrededor del decreto 609").actions).map((draft) => draft.anchors), [["fx-controls.2019-09-01"]]);
    assert.deepEqual(added(ask("deuda con el FMI antes y después del acuerdo de marzo 2022").actions).map((draft) => draft.anchors), [["debt.2022-03-25"]]);
    assert.equal(seriesOf("deuda externa total según el Banco Mundial").flat().includes("wbgem.DSTKMKTXD.ARG"), false);
    // The stock index that is still updated, and the proof that it is the Merval in pesos and not a dollar index.
    assert.deepEqual(seriesOf("índice bursátil"), [["wbgem.DSTKMKTXD.ARG"]]);
    const monthly = index.column("wbgem.DSTKMKTXD.ARG")!;
    const merval = index.column("sspm.169.1_MALVAL_0_0_6")!;
    const month = (day: number) => isoDay(day).slice(0, 7);
    for (const june of ["2005-06", "2010-06", "2015-06", "2023-06"]) {
      const closes = merval.values.filter((_value, position) => month(merval.days[position]!) === june);
      const average = closes.reduce((sum, value) => sum + value, 0) / closes.length;
      const level = monthly.values[monthly.days.findIndex((day) => month(day) === june)]!;
      assert.ok(Math.abs(level / average - 0.0427) < 0.0002, `${june}: ${level / average}`);
    }
  });

  it("only returns actions the reducer accepts, and the suggestions it offers work", () => {
    for (const locale of ["es", "en"] as const) {
      const offered = assist(context(blank, locale), "ayuda").suggestions;
      assert.ok(offered.length >= 6);
      let state = blank;
      for (const message of offered) {
        const reply = assist(context(state, locale), message);
        assert.equal(reply.understood, true, message);
        for (const action of reply.actions) {
          const next = reduceDashboard(state, action, known);
          if (action.type === "addWidget") assert.notEqual(next, state, `${message}: ${action.type}`);
          state = next;
        }
      }
      assert.ok(state.widgets.length >= 5, locale);
    }
  });

  it("loads the new views with every widget they list", () => {
    for (const preset of ["markets", "analysis", "debt", "fiscal", "forecasts"] as const) {
      assert.ok(PRESET_IDS.includes(preset));
      const drafts = presetWidgets(preset);
      const state = reduceDashboard(blank, { type: "replaceWidgets", widgets: drafts }, known);
      assert.equal(state.widgets.length, drafts.length, preset);
    }
    assert.deepEqual(added(ask("cargá la vista de cruces").actions), []);
    assert.equal(ask("cargá la vista de cruces").actions[0]?.type, "replaceWidgets");
    assert.equal(ask("cargá la vista de mercados").actions[0]?.type, "replaceWidgets");
  });
});
