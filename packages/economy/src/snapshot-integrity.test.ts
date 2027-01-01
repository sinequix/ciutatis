import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { PUBLISHED_SERIES, RESTRICTED_SERIES } from "./catalog.js";
import { dayNumber } from "./pack.js";
import {
  formatVintageSummary,
  inspectPackedSnapshot,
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

  it("rejects a snapshot that drops a published series", () => {
    const packed = packedFixture();
    packed.series = packed.series.slice(1);
    packed.data = packed.data.slice(1);
    assert.throws(() => inspectPackedSnapshot(packed), /missing from the snapshot/);
  });
});
