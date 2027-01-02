import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { PUBLISHED_SERIES, RESTRICTED_SERIES } from "./catalog.js";
import { dayNumber } from "./pack.js";
import {
  formatVintageSummary,
  inspectPackedSnapshot,
  planPublish,
  refreshRegressions,
  snapshotContentKey,
  snapshotsDiffer,
  summarizeVintage,
} from "./snapshot-integrity.js";
import type { PackedSnapshot } from "./types.js";
import { EconomyInputError } from "./validate.js";

function packedFixture(overrides: Partial<PackedSnapshot> = {}): PackedSnapshot {
  const series = PUBLISHED_SERIES.map((item) => item);
  const data = series.map((item) => ({
    id: item.id,
    t: [dayNumber("2024-01-02"), 1],
    v: [1, 2],
  }));
  return {
    format: "packed-1",
    generatedAt: "2026-12-18T00:00:00.000Z",
    vintage: "2026-12-18",
    series,
    data,
    runs: [{ sourceId: "bcra-monetarias", ok: true, detail: "fetched", rows: data.length * 2 }],
    ...overrides,
  };
}

describe("packed snapshot integrity", () => {
  it("does not use Workers AI", () => {
    assert.notEqual(process.env.ECONOMY_DECIDE_ENABLED, "true");
  });

  it("accepts the shipped panel snapshot", () => {
    const packed = JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")) as PackedSnapshot;
    const report = inspectPackedSnapshot(packed);
    assert.equal(report.vintage, packed.vintage);
    assert.equal(report.series, packed.series.length);
    assert.ok(report.observations > 0);
    assert.ok(report.lastPeriods["bcra.monetarias.1"]);
    assert.equal(
      packed.series.some((item) => RESTRICTED_SERIES.some((restricted) => restricted.id === item.id)),
      false,
    );
  });

  it("accepts a complete synthetic snapshot", () => {
    const report = inspectPackedSnapshot(packedFixture());
    assert.equal(report.series, PUBLISHED_SERIES.length);
    assert.equal(report.observations, PUBLISHED_SERIES.length * 2);
  });

  it("rejects a file that is not packed-1", () => {
    assert.throws(() => inspectPackedSnapshot({ vintage: "2026-12-18" }), EconomyInputError);
  });

  it("rejects a restricted series", () => {
    const secret = RESTRICTED_SERIES[0]!;
    const packed = packedFixture();
    packed.series = [...packed.series, secret];
    packed.data = [...packed.data, { id: secret.id, t: [dayNumber("2024-01-02")], v: [1] }];
    assert.throws(() => inspectPackedSnapshot(packed), /restricted series/);
  });

  it("rejects mismatched columns, non-increasing days and a failed source", () => {
    const mismatched = packedFixture();
    mismatched.data = mismatched.data.map((entry, index) => (index === 0 ? { ...entry, v: [1] } : entry));
    assert.throws(() => inspectPackedSnapshot(mismatched), /days and/);

    const unsorted = packedFixture();
    unsorted.data = unsorted.data.map((entry, index) => (index === 0 ? { ...entry, t: [dayNumber("2024-01-03"), -1] } : entry));
    assert.throws(() => inspectPackedSnapshot(unsorted), /strictly increasing/);

    const failed = packedFixture({
      runs: [{ sourceId: "bcra-monetarias", ok: false, detail: "timeout", rows: 0 }],
    });
    assert.throws(() => inspectPackedSnapshot(failed), /not ok/);
  });

  it("ignores vintage and generatedAt when comparing content", () => {
    const before = packedFixture();
    const after = packedFixture({ vintage: "2026-12-27", generatedAt: "2026-12-27T12:00:00.000Z" });
    assert.equal(snapshotsDiffer(before, after), false);
    assert.equal(snapshotContentKey(before), snapshotContentKey(after));

    const changed = packedFixture({ vintage: "2026-12-27" });
    changed.data = changed.data.map((entry, index) => (index === 0 ? { ...entry, v: [1, 3] } : entry));
    assert.equal(snapshotsDiffer(before, changed), true);
    const summary = summarizeVintage(changed, before);
    assert.equal(summary.previousVintage, "2026-12-18");
    assert.equal(summary.vintage, "2026-12-27");
    assert.ok(summary.changedSeries.length >= 1);
    assert.match(formatVintageSummary(summary), /Vintage: 2026-12-18 → 2026-12-27/);
  });

  it("ignores the order of the lists when comparing content", () => {
    // The refresh of 2027-01-01 wrote the same 337 series with 21 of them in other places, and a pull request with no new data.
    const before = packedFixture({
      runs: [
        { sourceId: "bcra-monetarias", ok: true, detail: "fetched", rows: 2 },
        { sourceId: "datosgobar-series", ok: true, detail: "fetched", rows: 2 },
      ],
    });
    const after: PackedSnapshot = {
      ...before,
      generatedAt: "2026-12-18T04:00:00.000Z",
      series: [...before.series].reverse(),
      data: [...before.data].reverse(),
      runs: [...before.runs].reverse(),
    };
    assert.equal(snapshotsDiffer(before, after), false);

    // A changed field of one series is still a change.
    const retitled: PackedSnapshot = { ...after, series: after.series.map((item, index) => (index === 0 ? { ...item, title: `${item.title} (rev.)` } : item)) };
    assert.equal(snapshotsDiffer(before, retitled), true);
  });

  it("lets a refresh add days and revise values", () => {
    const before = packedFixture();
    const after: PackedSnapshot = {
      ...before,
      vintage: "2026-12-21",
      // One more day for every series, and the earlier value revised.
      data: before.data.map((entry) => ({ ...entry, t: [...entry.t, 1], v: [1, 2.5, 3] })),
    };
    assert.deepEqual(refreshRegressions(before, after), []);
    assert.deepEqual(refreshRegressions(before, before), []);
  });

  it("names a series that a refresh drops, ends earlier or cuts short", () => {
    const ids = PUBLISHED_SERIES.slice(0, 4).map((item) => item.id).sort();
    const [gone, earlier, shorter, kept] = ids as [string, string, string, string];
    const long = { t: [dayNumber("2024-01-02"), ...Array.from({ length: 19 }, () => 1)], v: Array.from({ length: 20 }, (_, index) => index) };
    const before = packedFixture();
    before.data = before.data.map((entry) => (ids.includes(entry.id) ? { id: entry.id, ...long } : entry));

    const after: PackedSnapshot = {
      ...before,
      data: before.data
        .filter((entry) => entry.id !== gone)
        .map((entry) => {
          // The last day is 2024-01-20 and not 2024-01-21.
          if (entry.id === earlier) return { id: entry.id, t: long.t.slice(0, 19), v: long.v.slice(0, 19) };
          // The same last day, with 3 of the 20 days gone from the start: more than a tenth.
          if (entry.id === shorter) return { id: entry.id, t: [dayNumber("2024-01-05"), ...long.t.slice(4)], v: long.v.slice(3) };
          // The same last day, with 2 of the 20 days gone: a tenth, which is allowed.
          if (entry.id === kept) return { id: entry.id, t: [dayNumber("2024-01-04"), ...long.t.slice(3)], v: long.v.slice(2) };
          return entry;
        }),
    };

    assert.deepEqual(refreshRegressions(before, after), [
      `${gone}: the series is gone (it had 20 observations)`,
      `${earlier}: the last day moved back from 2024-01-21 to 2024-01-20`,
      `${shorter}: 3 of 20 observations are gone`,
    ]);
  });

  it("publishes only a file that differs from the served copy and loses nothing", () => {
    const candidate = packedFixture({ vintage: "2026-12-21", generatedAt: "2026-12-21T12:00:00.000Z" });
    const candidateText = `${JSON.stringify(candidate)}\n`;

    // The same bytes: nothing to do.
    assert.deepEqual(planPublish(candidateText, candidateText), { publish: false, regressions: [] });

    // The same content written at another time: the bytes differ, so the repo file replaces it.
    const earlier = `${JSON.stringify({ ...candidate, generatedAt: "2026-12-18T00:00:00.000Z" })}\n`;
    assert.deepEqual(planPublish(earlier, candidateText), { publish: true, regressions: [] });

    // The served copy is ahead of the repo file: the plan names each series that would go back.
    const ahead = { ...candidate, data: candidate.data.map((entry) => ({ ...entry, t: [...entry.t, 1], v: [...entry.v, 3] })) };
    const plan = planPublish(JSON.stringify(ahead), candidateText);
    assert.equal(plan.publish, true);
    assert.equal(plan.regressions.length, candidate.data.length);
    assert.match(plan.regressions[0] ?? "", /the last day moved back from 2024-01-04 to 2024-01-03/);
  });

  it("refuses to plan a publish of a file that fails the checks", () => {
    const served = JSON.stringify(packedFixture());
    const restricted = RESTRICTED_SERIES[0];
    assert.ok(restricted);
    const withRestricted = packedFixture();
    withRestricted.series = [...withRestricted.series, restricted];
    withRestricted.data = [...withRestricted.data, { id: restricted.id, t: [dayNumber("2024-01-02")], v: [1] }];
    assert.throws(() => planPublish(served, JSON.stringify(withRestricted)), /restricted series/);
    assert.throws(() => planPublish("{}", JSON.stringify(packedFixture({ vintage: "2026-12-21" }))), EconomyInputError);
  });

  it("rejects a snapshot that drops a published series", () => {
    const packed = packedFixture();
    packed.series = packed.series.slice(1);
    packed.data = packed.data.slice(1);
    assert.throws(() => inspectPackedSnapshot(packed), /missing from the snapshot/);
  });
});
