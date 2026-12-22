import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  changeBetween,
  changeKind,
  changesOf,
  compareColumn,
  compareFlow,
  compareStretches,
  cutStretch,
  keepComparePoints,
  nextComparePoint,
  placeComparePoint,
  type CompareOptions,
} from "./compare.js";
import { bucketOf } from "./analysis.js";
import { SeriesIndex, dayNumber, isoDay } from "./pack.js";
import type { Column } from "./transform.js";

const column = (rows: Array<[string, number]>): Column => ({ days: rows.map(([date]) => dayNumber(date)), values: rows.map(([, value]) => value) });
const RANGE = { from: "2022-01-01", to: "2026-12-18" };
const options = (points: string[], more: Partial<CompareOptions> = {}): CompareOptions => ({ transform: "level", frequency: "M", points, range: RANGE, rate: false, gap: 67, ...more });
const near = (value: number | null | undefined, wanted: number, digits = 6) => assert.ok(value != null && Math.abs(value - wanted) < 10 ** -digits, `${value} is not ${wanted}`);

/** Monthly, 100 in January 2022 and 2% more each month. */
const growing = column(Array.from({ length: 48 }, (_, month) => [new Date(Date.UTC(2022, month, 1)).toISOString().slice(0, 10), 100 * 1.02 ** month]));

describe("a series read at two to four dates", () => {
  it("reads the last observation on or before each date and says which one it was", () => {
    const { readings } = compareColumn(growing, options(["2022-03-20", "2023-03-01", "2024-02-28"]));
    assert.deepEqual(readings.map((item) => isoDay(item.point!.day)), ["2022-03-01", "2023-03-01", "2024-02-01"]);
    near(readings[0]?.point?.value, 100 * 1.02 ** 2);
    assert.deepEqual(readings.map((item) => item.stale), [false, false, false]);
  });

  it("gives the change between each point and the next, and from the first to the last", () => {
    const { steps, total } = compareColumn(growing, options(["2022-01-01", "2022-07-01", "2024-01-01", "2025-01-01"]));
    assert.deepEqual(steps.map((item) => [item.from, item.to]), [[0, 1], [1, 2], [2, 3]]);
    near(steps[0]?.percent, (1.02 ** 6 - 1) * 100);
    near(total.percent, (1.02 ** 36 - 1) * 100);
    near(steps.reduce((sum, item) => sum + (item.absolute ?? 0), 0), total.absolute as number);
    assert.deepEqual([total.from, total.to], [0, 3]);
  });

  it("annualises only over more than a year, by the days between the observations", () => {
    const { steps, total } = compareColumn(growing, options(["2022-01-01", "2023-01-01", "2025-01-01"]));
    // A year exactly: the change already is the yearly rate.
    assert.equal(steps[0]?.annual, null);
    near(steps[1]?.annual, (1.02 ** (24 * (365.25 / 731)) - 1) * 100);
    near(total.annual, 26.8, 0);
    // Asked for more than a year apart, but the two observations are eleven months apart.
    const [step] = compareColumn(column([["2022-02-01", 10], ["2023-01-01", 20]]), options(["2022-02-01", "2024-01-01"])).steps;
    assert.equal(step?.days, 334);
    assert.equal(step?.annual, null);
  });

  it("says a point has no datum, and gives no change from it or to it", () => {
    const late = column([["2024-01-01", 50], ["2025-01-01", 75]]);
    const { readings, steps, total } = compareColumn(late, options(["2023-01-01", "2024-06-01", "2025-06-01"]));
    assert.equal(readings[0]?.point, null);
    assert.deepEqual(steps.map((item) => item.status), ["missing", "ok"]);
    assert.equal(total.status, "missing");
    assert.equal(total.absolute, null);
    near(steps[1]?.percent, 50);
    const hole = compareColumn(column([["2024-01-01", Number.NaN]]), options(["2024-01-01", "2025-01-01"]));
    assert.deepEqual(hole.readings.map((item) => item.point), [null, null]);
    const none = compareColumn({ days: [], values: [] }, options(["2024-01-01", "2025-01-01"], { transform: "yoy" }));
    assert.equal(none.total.status, "missing");
  });

  it("marks an observation too old for its date", () => {
    const { readings } = compareColumn(growing, options(["2025-12-20", "2026-12-18"]));
    assert.deepEqual(readings.map((item) => item.stale), [false, true]);
  });

  it("does not call it zero when two dates read the same observation", () => {
    const quarterly = column([["2024-01-01", 10], ["2024-04-01", 12]]);
    const { steps, total } = compareColumn(quarterly, options(["2024-01-15", "2024-02-20", "2024-04-02"], { frequency: "Q", gap: 189 }));
    assert.deepEqual(steps.map((item) => item.status), ["same", "ok"]);
    assert.equal(steps[0]?.absolute, null);
    near(total.percent, 20);
    // Two observations with the same value did not change, and that is a zero.
    const flat = changeBetween({ day: 1, value: 5 }, { day: 2, value: 5 });
    assert.deepEqual([flat.status, flat.absolute, flat.percent], ["ok", 0, 0]);
  });

  it("gives no percentage over a zero or a negative base, nor to a negative value", () => {
    for (const [a, b] of [[0, 5], [-4, 5], [-4, -8], [5, -1]] as const) {
      const change = changeBetween({ day: 0, value: a }, { day: 900, value: b });
      assert.deepEqual([change.status, change.absolute, change.percent, change.annual, change.noPercent], ["ok", b - a, null, null, "base"]);
    }
    const lost = changeBetween({ day: 0, value: 5 }, { day: 900, value: 0 });
    assert.deepEqual([lost.percent, lost.annual], [-100, null]);
  });

  it("tells every change of a figure that crosses zero in its unit, not some as a percentage", () => {
    const { steps, total } = changesOf([{ day: 0, value: -10 }, { day: 400, value: 20 }, { day: 800, value: 30 }, null], "amount");
    assert.deepEqual(steps.map((item) => [item.status, item.absolute, item.percent, item.annual, item.noPercent]), [
      ["ok", 30, null, null, "base"],
      ["ok", 10, null, null, "base"],
      ["missing", null, null, null, null],
    ]);
    assert.equal(total.status, "missing");
    near(changesOf([{ day: 0, value: 10 }, { day: 1, value: 20 }]).total.percent, 100);
  });

  it("gives points of difference to a percentage, never a percent of a percent", () => {
    const rates = column([["2022-01-01", 40], ["2025-01-01", 30]]);
    const { total } = compareColumn(rates, options(["2022-01-01", "2025-01-01"], { rate: true }));
    assert.deepEqual([total.absolute, total.percent, total.annual, total.noPercent], [-10, null, null, "rate"]);
    const yearly = compareColumn(growing, options(["2023-06-01", "2024-06-01"], { transform: "yoy" }));
    near(yearly.readings[0]?.point?.value, (1.02 ** 12 - 1) * 100);
    near(yearly.total.absolute, 0);
    assert.equal(yearly.total.noPercent, "rate");
    assert.deepEqual([changeKind("pct", false), changeKind("index", false), changeKind("diff", false), changeKind("cumsum", false), changeKind("level", true)], ["rate", "amount", "running", "running", "rate"]);
  });

  it("puts base 100 on what the first point reads", () => {
    const { readings, base, total } = compareColumn(growing, options(["2023-03-20", "2024-03-20"], { transform: "index" }));
    assert.equal(readings[0]?.point?.value, 100);
    assert.equal(isoDay(base!.day), "2023-03-01");
    near(total.percent, (1.02 ** 12 - 1) * 100);
    // A series that starts after the first point has its base on its first datum, and says so.
    const late = compareColumn(column([["2024-01-01", 50], ["2025-01-01", 75]]), options(["2023-01-01", "2025-01-01"], { transform: "index" }));
    assert.equal(late.readings[0]?.point, null);
    assert.equal(isoDay(late.base!.day), "2024-01-01");
    assert.equal(late.readings[1]?.point?.value, 150);
  });

  describe("a running total", () => {
    const ones = column(Array.from({ length: 36 }, (_, month) => [new Date(Date.UTC(2022, month, 1)).toISOString().slice(0, 10), 1] as [string, number]));
    const read = (points: string[], from = "2022-07-01", more: Partial<CompareOptions> = {}) => compareColumn(ones, options(points, { transform: "cumsum", range: { from, to: RANGE.to }, ...more }));

    it("starts from zero at the first point, wherever the range starts", () => {
      for (const from of ["2022-01-01", "2022-07-01", "2023-06-01"]) {
        const { readings, steps, total, base } = read(["2022-12-31", "2023-06-30", "2024-01-01"], from);
        assert.deepEqual(readings.map((item) => item.point?.value), [0, 6, 13]);
        assert.deepEqual(readings.map((item) => item.origin ?? false), [true, false, false]);
        // Each change is what was added between two points, and they add up to the whole.
        assert.deepEqual(steps.map((item) => item.absolute), [6, 7]);
        assert.deepEqual([total.absolute, total.percent, total.noPercent, base], [13, null, "running", null]);
      }
    });

    it("leaves out the datum of the first day and takes the one of the last, like a stretch", () => {
      assert.deepEqual(read(["2023-01-01", "2024-01-01"]).readings.map((item) => item.point?.value), [0, 12]);
    });

    it("does not call it a zero when nothing was published between two points", () => {
      const { steps, total } = read(["2023-01-05", "2023-01-20", "2023-02-20"]);
      assert.deepEqual(steps.map((item) => item.status), ["same", "ok"]);
      assert.equal(total.absolute, 1);
    });

    it("has no zero at a point before the series starts, and says where the sum does", () => {
      const { readings, total, known, base } = read(["2020-01-01", "2022-06-15", "2023-06-15"], "2019-01-01");
      assert.deepEqual(readings.map((item) => item.point?.value ?? null), [null, 6, 18]);
      assert.equal(readings[0]?.origin, undefined);
      assert.equal(total.status, "missing");
      assert.deepEqual([known?.from, known?.to, known?.absolute], [1, 2, 12]);
      assert.equal(isoDay(base!.day), "2022-01-01");
    });
  });

  it("gives the change over the points that have a datum when the first one has none", () => {
    const late = column([["2024-01-01", 50], ["2025-01-01", 75], ["2026-01-01", 100]]);
    const { total, known } = compareColumn(late, options(["2023-01-01", "2024-06-01", "2025-06-01", "2026-06-01"]));
    assert.equal(total.status, "missing");
    assert.deepEqual([known?.from, known?.to, known?.percent], [1, 3, 100]);
    // With every datum there, it is the total. With one there is nothing to measure.
    const whole = compareColumn(late, options(["2024-06-01", "2025-06-01"]));
    assert.deepEqual(whole.known, whole.total);
    assert.equal(compareColumn(late, options(["2022-01-01", "2023-01-01", "2024-06-01"])).known, null);
    assert.equal(changesOf([null, null]).known, null);
    // It is told the same way as the rest of its row.
    assert.equal(changesOf([null, { day: 0, value: -5 }, { day: 400, value: 5 }, { day: 800, value: 10 }]).known?.noPercent, "base");
    assert.deepEqual([changesOf([{ day: 0, value: 5 }, null, { day: 800, value: 10 }]).known?.percent], [100]);
  });

  it("reads series of different frequency each at its own observation", () => {
    const points = ["2024-05-20", "2025-05-20"];
    const daily = column([["2024-05-17", 880], ["2025-05-20", 1130]]);
    const quarterly = column([["2024-04-01", 100], ["2025-04-01", 106]]);
    assert.deepEqual(compareColumn(daily, options(points, { frequency: "D", gap: 12 })).readings.map((item) => isoDay(item.point!.day)), ["2024-05-17", "2025-05-20"]);
    assert.deepEqual(compareColumn(quarterly, options(points, { frequency: "Q", gap: 189 })).readings.map((item) => isoDay(item.point!.day)), ["2024-04-01", "2025-04-01"]);
  });
});

describe("the stretches between points", () => {
  it("takes one between each point and the next, and with two points the same days before them", () => {
    assert.deepEqual(compareStretches([]), []);
    assert.deepEqual(compareStretches(["2024-01-01"]), []);
    const two = compareStretches(["2024-01-01", "2024-12-31"]);
    assert.deepEqual(two.map((item) => [item.from, item.to, item.start, item.end, item.days]), [["2023-01-01", "2024-01-01", -1, 0, 365], ["2024-01-01", "2024-12-31", 0, 1, 365]]);
    near(two[0]?.months, 365 / 30.4375);
    const four = compareStretches(["2021-01-01", "2022-01-01", "2023-01-01", "2024-01-01"]);
    assert.deepEqual(four.map((item) => [item.start, item.end]), [[0, 1], [1, 2], [2, 3]]);
  });

  it("puts each period in one stretch only", () => {
    const buckets = growing.days as number[];
    const data = { frequency: "M" as const, buckets: buckets.map((day) => bucketOf(day, "M")), values: [...(growing.values as number[])] };
    const cuts = compareStretches(["2022-01-15", "2023-01-01", "2023-06-30"]).map((item) => cutStretch(data, item));
    assert.deepEqual(cuts.map((item) => item.buckets.length), [12, 5]);
    assert.equal(new Set(cuts.flatMap((item) => item.buckets)).size, 17);
    assert.equal(cuts[0]?.buckets[0], bucketOf(dayNumber("2022-02-01"), "M"));
  });
});

describe("a money flow over each stretch, on the shipped snapshot", () => {
  const index = new SeriesIndex(JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")));
  const stretches = compareStretches(["2023-01-01", "2024-01-01", "2025-01-01", "2026-01-01"]);
  const close = (value: number, wanted: number) => assert.ok(Math.abs(value - wanted) <= 1e-6 * Math.max(1, Math.abs(wanted)), `${value} is not ${wanted}`);

  it("closes: what moved an account adds up to the change of its stock", () => {
    for (const flow of ["reserves", "monetary-base"] as const) {
      const { rows } = compareFlow(index, flow, stretches, "es");
      stretches.forEach((_, at) => {
        const total = (side: string) => rows.filter((row) => row.side === side).reduce((sum, row) => sum + (row.amounts[at]?.total ?? 0), 0);
        close(total("move") + total("rest"), total("result"));
      });
    }
  });

  it("keeps the budget's lines positive, inside their groups, and each month in one stretch", () => {
    const { rows } = compareFlow(index, "fiscal", stretches, "es");
    const top = rows.filter((row) => !row.parent);
    stretches.forEach((_, at) => {
      const of = (side: string) => top.filter((row) => row.side === side).reduce((sum, row) => sum + (row.amounts[at]?.total ?? 0), 0);
      const interest = rows.find((row) => /Intereses netos/.test(row.label))!.amounts[at]!.total;
      const balance = (id: string) => rows.find((row) => row.id === id)!.amounts[at]!.total;
      close(of("in") - (of("out") - interest) + of("rest"), balance("balance"));
      close(balance("balance") - interest, balance("final"));
      assert.equal(top.find((row) => row.id === "group.tax")?.amounts[at]?.months, 12);
      for (const group of top.filter((row) => row.id.startsWith("group."))) {
        close(rows.filter((row) => row.parent === group.id).reduce((sum, row) => sum + (row.amounts[at]?.total ?? 0), 0), group.amounts[at]?.total ?? 0);
      }
    });
    assert.ok(rows.filter((row) => row.side === "in" || row.side === "out").every((row) => row.amounts.every((amount) => !amount || amount.total > 0)));
  });

  it("divides by the months the source has published, not by the length of the stretch", () => {
    const { rows } = compareFlow(index, "fiscal", compareStretches(["2024-12-31", "2025-12-31", "2027-12-31"]), "es");
    const amount = rows.find((row) => row.id === "group.tax")!.amounts[1]!;
    assert.ok(amount.months >= 9 && amount.months <= 12);
    close(amount.perMonth as number, amount.total / amount.months);
  });

  it("has nothing for a stretch before the data, and says it with null", () => {
    const { rows } = compareFlow(index, "fiscal", compareStretches(["1980-01-01", "1981-01-01", "2025-01-01"]), "es");
    assert.ok(rows.length > 0 && rows.every((row) => row.amounts[0] === null));
  });

  it("reads the money map line by line, each in its currency", () => {
    const { rows, graphs } = compareFlow(index, "circuit", stretches, "en");
    assert.ok(rows.length > 5 && rows.every((row) => row.unit === "ARS" || row.unit === "USD"));
    graphs.forEach((graph, at) => {
      for (const link of graph.links) {
        const row = rows.find((item) => item.id === (link.id ?? "").replace(/^(rest\..+)\.(in|out)$/, "$1"));
        close(Math.abs(row!.amounts[at]!.total), link.value);
      }
    });
  });
});

describe("moving points", () => {
  const day = dayNumber;
  const [min, max] = [day("2020-01-01"), day("2026-12-18")];

  it("never puts two points on one date", () => {
    assert.equal(placeComparePoint(["2024-01-01"], day("2023-05-05"), min, max), "2023-05-05");
    assert.equal(placeComparePoint(["2024-01-01"], day("2024-01-01"), min, max), "2024-01-02");
    assert.equal(placeComparePoint(["2026-12-18", "2026-12-17"], day("2030-01-01"), min, max), "2026-12-16");
    assert.equal(placeComparePoint(["2020-01-01"], day("1990-01-01"), min, max), "2020-01-02");
  });

  it("adds in the middle of the widest stretch, up to four", () => {
    assert.equal(nextComparePoint(["2022-01-01", "2022-01-31", "2023-01-31"], min, max), "2022-08-01");
    assert.equal(nextComparePoint(["2021-01-01", "2022-01-01", "2023-01-01", "2024-01-01"], min, max), null);
    assert.equal(nextComparePoint([isoDay(min), isoDay(min + 1)], min, min + 1), null);
  });

  it("knows which point moved, also past another one", () => {
    const start = keepComparePoints([], ["2021-01-01", "2023-01-01", "2025-01-01"]);
    assert.deepEqual(start.map((item) => item.id), [0, 1, 2]);
    const crossed = keepComparePoints(start, ["2023-01-01", "2024-01-01", "2025-01-01"]);
    assert.deepEqual(crossed.map((item) => item.id), [1, 0, 2]);
    const added = keepComparePoints(crossed, ["2020-01-01", "2023-01-01", "2024-01-01", "2025-01-01"]);
    assert.deepEqual(added.map((item) => item.id), [3, 1, 0, 2]);
    const removed = keepComparePoints(added, ["2023-01-01", "2025-01-01"]);
    assert.deepEqual(removed.map((item) => item.id), [1, 2]);
    // The number of a point that went away is free again.
    assert.deepEqual(keepComparePoints(removed, ["2023-01-01", "2024-06-01", "2025-01-01"]).map((item) => item.id), [1, 0, 2]);
  });
});
