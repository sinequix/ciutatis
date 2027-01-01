import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  CALCULATOR_IPC_ID,
  CALCULATOR_MEP_FX_ID,
  CALCULATOR_OFFICIAL_FX_ID,
  CALCULATOR_US_CPI_IDS,
  calculateEconomy,
  updateByIpc,
  convertByFx,
} from "./calculator.js";
import { SeriesIndex, isoDay } from "./pack.js";
import type { PackedSnapshot } from "./types.js";
import { addDays } from "./validate.js";

const packed = JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")) as PackedSnapshot;
const index = new SeriesIndex(packed);

const IPC_DEC_2023 = 3533.1922;
const IPC_JAN_2024 = 4261.5324;
const IPC_OCT_2026 = 12785.9321;
const FX_OFFICIAL_DEC_2023 = 379.18;
const FX_OFFICIAL_JAN_2024 = 851.25;
const MEP_DEC_2023 = 907.67;
const MEP_JAN_2024 = 991.77;

const near = (value: number, wanted: number, digits = 8) =>
  assert.ok(Math.abs(value - wanted) < 10 ** -digits, `${value} is not ${wanted}`);

describe("IPC update", () => {
  it("updates an ARS amount forward from December 2023 to January 2024 with the INDEC index", () => {
    const result = updateByIpc(index, { amount: 1000, from: "2023-12-01", to: "2024-01-01" });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const factor = IPC_JAN_2024 / IPC_DEC_2023;
    near(result.factor, factor);
    near(result.updatedAmount, 1000 * factor, 6);
    near(result.totalChangePct, (factor - 1) * 100, 6);
    near(result.monthlyCompoundRate, factor - 1, 8);
    assert.equal(result.months, 1);
    assert.equal(result.from.seriesId, CALCULATOR_IPC_ID);
    assert.equal(result.to.seriesId, CALCULATOR_IPC_ID);
    assert.equal(result.from.usedDate, "2023-12-01");
    assert.equal(result.to.usedDate, "2024-01-01");
    assert.equal(result.from.adjusted, false);
    assert.equal(result.to.adjusted, false);
    assert.match(result.from.title, /IPC nacional/);
    assert.match(result.from.source, /INDEC/);
  });

  it("updates an ARS amount backward from January 2024 to December 2023", () => {
    const result = updateByIpc(index, { amount: 1000, from: "2024-01-15", to: "2023-12-20" });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    const factor = IPC_DEC_2023 / IPC_JAN_2024;
    near(result.factor, factor);
    near(result.updatedAmount, 1000 * factor, 6);
    assert.equal(result.months, -1);
    assert.equal(result.from.usedDate, "2024-01-01");
    assert.equal(result.to.usedDate, "2023-12-01");
    assert.equal(result.from.adjusted, false);
    assert.equal(result.to.adjusted, false);
  });

  it("uses the published month when the requested day is inside that month", () => {
    const result = updateByIpc(index, { amount: 250, from: "2023-12-31", to: "2024-01-02" });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.from.requestedDate, "2023-12-31");
    assert.equal(result.from.usedDate, "2023-12-01");
    assert.equal(result.from.adjusted, false);
    near(result.from.value, IPC_DEC_2023);
    near(result.to.value, IPC_JAN_2024);
  });

  it("snaps a month after the last IPC print and warns that the date was adjusted", () => {
    const result = updateByIpc(index, { amount: 1000, from: "2024-01-01", to: "2026-11-15" });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.to.requestedDate, "2026-11-15");
    assert.equal(result.to.usedDate, "2026-10-01");
    assert.equal(result.to.adjusted, true);
    assert.equal(result.to.outOfRange, true);
    near(result.to.value, IPC_OCT_2026);
    assert.ok(result.warnings.some((warning) => warning.includes("2026-11-15") && warning.includes("2026-10-01")));
  });

  it("snaps a month before the IPC series starts and warns", () => {
    const result = updateByIpc(index, { amount: 100, from: "2016-11-01", to: "2016-12-01" });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.from.usedDate, "2016-12-01");
    assert.equal(result.from.adjusted, true);
    assert.equal(result.from.outOfRange, true);
    near(result.factor, 1);
    near(result.updatedAmount, 100);
  });

  it("rejects a non-positive or non-finite amount", () => {
    for (const amount of [0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
      const result = updateByIpc(index, { amount, from: "2023-12-01", to: "2024-01-01" });
      assert.equal(result.ok, false);
      if (result.ok) return;
      assert.equal(result.reason, "invalid-amount");
    }
  });

  it("rejects a date that is not a calendar day", () => {
    const result = updateByIpc(index, { amount: 100, from: "2023-13-01", to: "2024-01-01" });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.reason, "invalid-date");
  });
});

describe("FX conversion", () => {
  it("converts ARS at the official BCRA rate on both dates and reports purchasing power", () => {
    const result = convertByFx(index, {
      amount: 1000,
      currency: "ARS",
      market: "official",
      from: "2023-12-01",
      to: "2024-01-02",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    near(result.from.fx.value, FX_OFFICIAL_DEC_2023);
    near(result.to.fx.value, FX_OFFICIAL_JAN_2024);
    near(result.from.usd, 1000 / FX_OFFICIAL_DEC_2023, 8);
    near(result.to.usd, 1000 / FX_OFFICIAL_JAN_2024, 8);
    near(result.from.ars, 1000);
    near(result.to.ars, 1000);
    near(result.purchasingPowerRatio, (1000 / FX_OFFICIAL_JAN_2024) / (1000 / FX_OFFICIAL_DEC_2023), 8);
    assert.equal(result.from.fx.seriesId, CALCULATOR_OFFICIAL_FX_ID);
    assert.equal(result.to.fx.seriesId, CALCULATOR_OFFICIAL_FX_ID);
    assert.match(result.from.fx.source, /Banco Central/);
    assert.equal(result.realExchange.available, false);
    assert.equal(result.realExchange.reason, "missing-us-cpi");
  });

  it("converts USD at the MEP rate and cites the unofficial series", () => {
    const result = convertByFx(index, {
      amount: 10,
      currency: "USD",
      market: "mep",
      from: "2023-12-01",
      to: "2024-01-02",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    near(result.from.fx.value, MEP_DEC_2023);
    near(result.to.fx.value, MEP_JAN_2024);
    near(result.from.ars, 10 * MEP_DEC_2023, 8);
    near(result.to.ars, 10 * MEP_JAN_2024, 8);
    near(result.from.usd, 10);
    near(result.to.usd, 10);
    assert.equal(result.from.fx.seriesId, CALCULATOR_MEP_FX_ID);
    assert.match(result.from.fx.source, /no oficial/i);
  });

  it("snaps a weekend official quote and a date after the last MEP print, and warns", () => {
    const weekend = convertByFx(index, {
      amount: 1000,
      currency: "ARS",
      market: "official",
      from: "2023-12-03",
      to: "2024-01-02",
    });
    assert.equal(weekend.ok, true);
    if (!weekend.ok) return;
    assert.equal(weekend.from.fx.requestedDate, "2023-12-03");
    assert.equal(weekend.from.fx.usedDate, "2023-12-04");
    assert.equal(weekend.from.fx.adjusted, true);
    assert.ok(weekend.warnings.some((warning) => warning.includes("2023-12-03") && warning.includes("2023-12-04")));

    // The last MEP print is read from the file: every refresh moves it.
    const mep = index.bounds(CALCULATOR_MEP_FX_ID);
    assert.ok(mep);
    const lastPrint = isoDay(mep.to);
    const dayAfter = addDays(lastPrint, 1);
    const afterLast = convertByFx(index, {
      amount: 1000,
      currency: "ARS",
      market: "mep",
      from: "2023-12-01",
      to: dayAfter,
    });
    assert.equal(afterLast.ok, true);
    if (!afterLast.ok) return;
    assert.equal(afterLast.to.fx.requestedDate, dayAfter);
    assert.equal(afterLast.to.fx.usedDate, lastPrint);
    assert.equal(afterLast.to.fx.adjusted, true);
    assert.equal(afterLast.to.fx.outOfRange, true);
    assert.ok(afterLast.warnings.some((warning) => warning.includes(dayAfter) && warning.includes(lastPrint)));
  });

  it("snaps a date before the official FX series and marks it out of range", () => {
    const result = convertByFx(index, {
      amount: 100,
      currency: "ARS",
      market: "official",
      from: "2010-01-01",
      to: "2010-06-01",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.from.fx.usedDate, "2010-06-01");
    assert.equal(result.from.fx.outOfRange, true);
    assert.equal(result.from.fx.adjusted, true);
  });

  it("rejects invalid FX amounts", () => {
    const result = convertByFx(index, {
      amount: -1,
      currency: "ARS",
      market: "official",
      from: "2023-12-01",
      to: "2024-01-02",
    });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.reason, "invalid-amount");
  });
});

describe("combined calculator", () => {
  it("updates USD by IPC after converting at the official rate on the origin date", () => {
    const result = calculateEconomy(index, {
      amount: 10,
      currency: "USD",
      mode: "ipc",
      from: "2023-12-01",
      to: "2024-01-01",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.mode, "ipc");
    const arsAtOrigin = 10 * FX_OFFICIAL_DEC_2023;
    near(result.originArs, arsAtOrigin, 6);
    near(result.updatedAmount, arsAtOrigin * (IPC_JAN_2024 / IPC_DEC_2023), 4);
    assert.equal(result.citations.some((item) => item.seriesId === CALCULATOR_IPC_ID), true);
    assert.equal(result.citations.some((item) => item.seriesId === CALCULATOR_OFFICIAL_FX_ID), true);
  });

  it("computes a bilateral real exchange rate when a US CPI series is present", () => {
    const withUs = structuredClone(packed);
    const usId = CALCULATOR_US_CPI_IDS[0];
    assert.ok(usId);
    withUs.series.push({
      id: usId,
      sourceId: "test-us-cpi",
      sourceKey: "CPI",
      title: "US CPI",
      unit: "index",
      frequency: "M",
      formula: "test",
      methodology: "test",
      group: "prices",
      role: "published",
      license: "test",
      publisher: "BLS",
      termsUrl: "https://example.test",
      datasetUrl: "https://example.test",
    });
    const day = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / 86_400_000);
    withUs.data.push({
      id: usId,
      t: [day("2023-12-01"), day("2024-01-02") - day("2023-12-01")],
      v: [100, 110],
    });
    const local = new SeriesIndex(withUs);
    const result = convertByFx(local, {
      amount: 1000,
      currency: "ARS",
      market: "official",
      from: "2023-12-01",
      to: "2024-01-02",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.realExchange.available, true);
    if (!result.realExchange.available) return;
    const ipcFrom = index.at(CALCULATOR_IPC_ID, day("2023-12-01"));
    const ipcTo = index.at(CALCULATOR_IPC_ID, day("2024-01-02"));
    const fxFrom = index.at(CALCULATOR_OFFICIAL_FX_ID, day("2023-12-01"));
    const fxTo = index.at(CALCULATOR_OFFICIAL_FX_ID, day("2024-01-02"));
    assert.ok(ipcFrom && ipcTo && fxFrom && fxTo);
    const rerFrom = fxFrom.value * (100 / ipcFrom.value);
    const rerTo = fxTo.value * (110 / ipcTo.value);
    near(result.realExchange.from, rerFrom, 8);
    near(result.realExchange.to, rerTo, 8);
    near(result.realExchange.changePct, (rerTo / rerFrom - 1) * 100, 6);
    assert.equal(result.realExchange.citation.seriesId, usId);
  });
});
