import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { refColumn } from "./assistant.js";
import { defaultPairForm, pairOf, pairRef, sigmaBands } from "./bands.js";
import { type BandsSpec } from "./dashboard.js";
import { SeriesIndex, dayNumber, isoDay } from "./pack.js";
import { combineColumns, combineSameDay, sharedDays } from "./transform.js";
import type { PackedSnapshot } from "./types.js";

const days = (count: number, from = 100) => Array.from({ length: count }, (_, index) => from + index);
const near = (actual: number | null | undefined, expected: number, note?: string) => assert.ok(actual != null && Math.abs(actual - expected) < 1e-9, `${note ?? ""} ${actual} ≠ ${expected}`);
const rolling = (window: number, levels: BandsSpec["levels"] = [1, 2]): BandsSpec => ({ mode: "rolling", window, levels });
const fixed = (levels: BandsSpec["levels"] = [1, 2]): BandsSpec => ({ mode: "static", window: 20, levels });

describe("sigma bands", () => {
  it("reads one mean and one sample σ over the range when static", () => {
    // Mean 5. Squares 9 + 1 + 1 + 1 + 0 + 0 + 4 + 16 = 32. σ = √(32 / 7), and not √(32 / 8) = 2.
    const bands = sigmaBands({ days: days(8), values: [2, 4, 4, 4, 5, 5, 7, 9] }, fixed());
    const sd = Math.sqrt(32 / 7);
    assert.equal(bands.n, 8);
    assert.deepEqual(bands.mean, Array(8).fill(5));
    bands.sd.forEach((value) => near(value, sd));
    near(bands.levels[0]?.upper[0], 5 + sd);
    near(bands.levels[1]?.lower[7], 5 - 2 * sd);
    assert.equal(bands.last?.value, 9);
    near(bands.last?.z, 4 / sd);
  });

  it("leaves what is before the range out of a static band", () => {
    const bands = sigmaBands({ days: days(5), values: [1000, 1000, 1, 2, 3] }, fixed([1]), 102);
    assert.equal(bands.n, 3);
    assert.deepEqual(bands.days, [102, 103, 104]);
    assert.deepEqual(bands.mean, [2, 2, 2]);
    assert.deepEqual(bands.sd, [1, 1, 1]);
    assert.deepEqual(bands.levels, [{ level: 1, upper: [3, 3, 3], lower: [1, 1, 1] }]);
  });

  it("reads the observations before each point, never the point itself, when rolling", () => {
    const bands = sigmaBands({ days: days(5), values: [1, 2, 3, 100, 5] }, rolling(3));
    // The first point with three observations before it is the fourth. Its own 100 is not in its band.
    assert.ok([0, 1, 2].every((index) => Number.isNaN(bands.mean[index])));
    assert.ok([0, 1, 2].every((index) => Number.isNaN(bands.levels[0]?.upper[index])));
    assert.equal(bands.mean[3], 2);
    assert.equal(bands.sd[3], 1);
    assert.equal(bands.levels[1]?.upper[3], 4);
    // The next one reads 2, 3 and 100: mean 35, squares 33² + 32² + 65² = 6338 over 2.
    near(bands.mean[4], 35);
    near(bands.sd[4], Math.sqrt(3169));
    near(bands.last?.z, (5 - 35) / Math.sqrt(3169));
    assert.equal(bands.n, 5);
  });

  it("fills the first windows with what came before the range, and does not count it", () => {
    const points = { days: days(6), values: [1, 2, 3, 4, 5, 6] };
    const bands = sigmaBands(points, rolling(3), 103);
    assert.deepEqual(bands.days, [103, 104, 105]);
    assert.deepEqual(bands.mean, [2, 3, 4]);
    assert.deepEqual(bands.sd, [1, 1, 1]);
    assert.equal(bands.n, 3);
    // One observation short of a window: that point has no band and the next one does.
    const short = sigmaBands(points, rolling(4), 103);
    assert.ok(Number.isNaN(short.mean[0]));
    assert.equal(short.mean[1], 2.5);
  });

  it("skips values that are not numbers and has no z where there is no width", () => {
    const flat = sigmaBands({ days: days(5), values: [0.1, Number.NaN, 0.1, 0.1, 0.1] }, fixed());
    assert.equal(flat.n, 4);
    assert.equal(flat.last?.sd, 0);
    assert.equal(flat.last?.z, null);
    const single = sigmaBands({ days: [100], values: [3] }, fixed());
    assert.deepEqual(single.last, { day: 100, value: 3, mean: null, sd: null, z: null });
    assert.equal(sigmaBands({ days: [], values: [] }, rolling(5)).last, null);
  });

  it("gives the levels in order, whatever order they are asked in", () => {
    const bands = sigmaBands({ days: days(3), values: [1, 2, 3] }, fixed([3, 1]));
    assert.deepEqual(bands.levels.map((item) => item.level), [1, 3]);
  });
});

describe("same-day pairing", () => {
  const a = { days: [100, 101, 102, 104], values: [10, 20, 30, 50] };
  const b = { days: [100, 102, 103, 104], values: [5, 10, 8, 25] };

  it("keeps only the days both have a close, where the usual ratio carries the last one forward", () => {
    assert.deepEqual(combineSameDay(a, b, "ratio"), { days: [100, 102, 104], values: [2, 3, 2] });
    assert.deepEqual(combineColumns(a, b, "ratio", 7).days, [100, 101, 102, 104]);
  });

  it("leaves out a day whose close is not a number, and a division by zero", () => {
    const holes = { days: [100, 102, 104], values: [Number.NaN, 0, 25] };
    assert.deepEqual(combineSameDay(a, holes, "ratio"), { days: [104], values: [2] });
    assert.deepEqual(sharedDays([a, holes]).map((item) => item.days), [[102, 104], [102, 104]]);
    assert.deepEqual(sharedDays([]), []);
  });
});

describe("the ratio of two series", () => {
  const packed = JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")) as PackedSnapshot;
  const index = new SeriesIndex(packed);

  it("writes a spread the formula parser reads back, and tells both forms from anything else", () => {
    assert.deepEqual(pairOf(pairRef("d912.gd30", "d912.al30", "spread")), { a: "d912.gd30", b: "d912.al30", form: "spread" });
    assert.deepEqual(pairOf(pairRef("d912.gd30", "d912.al30", "ratio", "GD30/AL30")), { a: "d912.gd30", b: "d912.al30", form: "ratio" });
    assert.deepEqual(pairOf({ expr: "([d912.gd30]/[d912.al30]-1)*100" }), { a: "d912.gd30", b: "d912.al30", form: "spread" });
    assert.equal(pairOf({ id: "d912.gd30" }), null);
    assert.equal(pairOf({ op: "diff", a: "d912.gd30", b: "d912.al30" }), null);
    assert.equal(pairOf({ expr: "[d912.gd30] / [d912.al30] - 1" }), null);
    assert.equal(pairOf(undefined), null);
  });

  it("starts two bonds in one unit as a spread and any other pair as a ratio", () => {
    const meta = (id: string) => {
      const found = index.get(id);
      assert.ok(found, id);
      return found;
    };
    assert.equal(defaultPairForm(meta("d912.gd30"), meta("d912.al30")), "spread");
    assert.equal(defaultPairForm(meta("d912.gd30"), { ...meta("d912.al30"), unit: "USD" }), "ratio");
    assert.equal(defaultPairForm(meta("bcra.monetarias.1"), meta("bcra.monetarias.15")), "ratio");
  });

  it("reads GD29 over AL29 in the shipped snapshot as it is read by hand", () => {
    const column = refColumn(index, pairRef("d912.gd29", "d912.al29", "spread"));
    assert.ok(column);
    const bands = sigmaBands({ days: [...Array.from(column.days)], values: [...Array.from(column.values)] }, rolling(20), dayNumber("2026-09-18"));
    const gd = index.column("d912.gd29");
    const al = index.column("d912.al29");
    assert.ok(gd && al && bands.last);
    const at = (item: typeof gd, day: number) => item.values[Array.from(item.days).indexOf(day)] ?? Number.NaN;
    near(bands.last.value, (at(gd, bands.last.day) / at(al, bands.last.day) - 1) * 100, isoDay(bands.last.day));
    // Every point shown has twenty closes before it, so the band starts at the left edge.
    assert.ok(bands.mean.every(Number.isFinite));
  });
});
