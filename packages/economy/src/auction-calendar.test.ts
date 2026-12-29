import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  AUCTION_ADJUSTMENTS,
  adjustmentFromKind,
  auctionCalendarSummary,
  cutAdjustment,
  filterAuctionCuts,
  filterPlacements,
  instrumentStocks,
  maturityCalendar,
  maturityCalendarPeak,
  placementAdjustment,
} from "./auction-calendar.js";
import { AUCTION_RESULTS_FROM, readAuctionResults, type AuctionCut } from "./auction-results.js";
import { readAuctions, type AuctionRecord } from "./auctions.js";

const cut = (patch: Partial<AuctionCut>): AuctionCut => ({
  date: "2024-03-15",
  url: "https://www.argentina.gob.ar/noticias/resultado",
  ticker: "S31Y4",
  name: "LETRA DEL TESORO NACIONAL CAPITALIZABLE EN PESOS",
  kind: "fixed",
  currency: "ARS",
  matures: "2024-05-31",
  issue: "nueva",
  group: "",
  offered: 100,
  awarded: 80,
  cash: 80,
  price: null,
  monthlyRate: 2,
  nominalRate: null,
  effectiveRate: 26.8,
  semiannualYield: null,
  outstanding: 80,
  ...patch,
});

const placement = (patch: Partial<AuctionRecord>): AuctionRecord => ({
  settled: "2024-03-18",
  sheet: "letras",
  instrument: "LECAP/$/31-05-2024",
  family: "LECAP",
  issued: "2024-03-18",
  matures: "2024-05-31",
  coupon: "Cupón cero",
  currency: "ARP",
  nominal: 80,
  effective: 70,
  price: 875,
  life: 74,
  reopening: false,
  ...patch,
});

describe("auction calendar classification and filters", () => {
  it("maps each communiqué kind onto an adjustment, with dollar letters as other", () => {
    assert.equal(adjustmentFromKind("fixed"), "fixed");
    assert.equal(adjustmentFromKind("cer"), "cer");
    assert.equal(adjustmentFromKind("linked"), "linked");
    assert.equal(adjustmentFromKind("dual"), "dual");
    assert.equal(adjustmentFromKind("floating"), "floating");
    assert.equal(adjustmentFromKind("usd"), "other");
    assert.deepEqual(AUCTION_ADJUSTMENTS, ["fixed", "cer", "linked", "dual", "floating", "other"]);
    assert.equal(cutAdjustment({ kind: "cer" }), "cer");
  });

  it("classifies placements by family, coupon and origin currency", () => {
    assert.equal(placementAdjustment(placement({})), "fixed");
    assert.equal(placementAdjustment(placement({ family: "BONCER", instrument: "BONCER/UCP/2026", currency: "UCP", coupon: "Ajuste CER" })), "cer");
    assert.equal(placementAdjustment(placement({ family: "LELINK", instrument: "LELINK/DLK/2024", currency: "DLK" })), "linked");
    assert.equal(placementAdjustment(placement({ family: "BONAR DUAL", instrument: "BONAR DUAL/USD/2024", currency: "USD" })), "dual");
    assert.equal(placementAdjustment(placement({ family: "BONTE", instrument: "BONTE/ARP/2025", coupon: "TAMAR + 2%" })), "floating");
    assert.equal(placementAdjustment(placement({ family: "LETES", instrument: "LETES/USD/2024", currency: "USD" })), "other");
  });

  it("filters communiqués by currency, adjustment and auction day", () => {
    const rows = [
      cut({ ticker: "A", kind: "fixed", currency: "ARS", date: "2024-01-10" }),
      cut({ ticker: "B", kind: "cer", currency: "ARS", date: "2024-02-10" }),
      cut({ ticker: "C", kind: "linked", currency: "USD", date: "2024-03-10" }),
      cut({ ticker: "D", kind: "usd", currency: "USD", date: "2024-04-10" }),
      cut({ ticker: "E", kind: "fixed", currency: "ARS", date: "2023-12-10" }),
    ];
    assert.deepEqual(
      filterAuctionCuts(rows, { currency: "ARS" }).map((row) => row.ticker),
      ["A", "B", "E"],
    );
    assert.deepEqual(
      filterAuctionCuts(rows, { currency: "USD", adjustment: "linked" }).map((row) => row.ticker),
      ["C"],
    );
    assert.deepEqual(
      filterAuctionCuts(rows, { currency: "ALL", adjustment: "other" }).map((row) => row.ticker),
      ["D"],
    );
    assert.deepEqual(
      filterAuctionCuts(rows, { from: "2024-01-01", to: "2024-03-31" }).map((row) => row.ticker),
      ["A", "B", "C"],
    );
    assert.equal(filterAuctionCuts(rows, { currency: "ALL", adjustment: "ALL" }).length, 5);
  });

  it("filters placements with the same currency and adjustment keys", () => {
    const rows = [
      placement({ instrument: "LECAP/$/1", family: "LECAP", currency: "ARP" }),
      placement({ instrument: "BONCER/UCP/1", family: "BONCER", currency: "UCP" }),
      placement({ instrument: "LETES/USD/1", family: "LETES", currency: "USD" }),
    ];
    assert.equal(filterPlacements(rows, { currency: "ARS", adjustment: "cer" }).length, 1);
    assert.equal(filterPlacements(rows, { currency: "USD" }).length, 1);
    assert.equal(filterPlacements(rows, { currency: "ALL" }).length, 3);
  });
});

describe("auction calendar metrics and missing fields", () => {
  it("sums awarded amounts and weights the effective rate, skipping missing cells", () => {
    const summary = auctionCalendarSummary(
      [
        cut({ ticker: "A", awarded: 100, outstanding: 100, effectiveRate: 20, monthlyRate: null }),
        cut({ ticker: "B", awarded: 50, outstanding: 50, effectiveRate: 40, monthlyRate: null }),
        cut({ ticker: "C", awarded: null, outstanding: null, effectiveRate: 10, monthlyRate: null }),
        cut({ ticker: "D", awarded: 25, outstanding: 25, effectiveRate: null, monthlyRate: null, nominalRate: null, semiannualYield: null, price: null }),
      ],
      { currency: "ARS", from: "2024-01-01", to: "2024-12-31" },
    );
    assert.equal(summary.count, 4);
    assert.equal(summary.awarded, 175);
    assert.equal(summary.withAwarded, 3);
    assert.equal(summary.withoutAwarded, 1);
    assert.equal(summary.withoutRate, 1);
    assert.ok(summary.effectiveRate != null);
    assert.ok(Math.abs(summary.effectiveRate - (0.2 * 100 + 0.4 * 50) / 150) < 1e-12);
    assert.equal(summary.mixedCurrency, false);
  });

  it("does not invent an awarded total, a rate or a rollover when the cells are missing", () => {
    const summary = auctionCalendarSummary(
      [cut({ awarded: null, outstanding: null, effectiveRate: null, monthlyRate: null, nominalRate: null, cash: null, matures: null })],
      { currency: "ARS" },
    );
    assert.equal(summary.awarded, null);
    assert.equal(summary.effectiveRate, null);
    assert.equal(summary.rollover, null);
    assert.equal(summary.maturing, null);
    assert.equal(summary.withoutAwarded, 1);
    assert.equal(summary.withoutRate, 1);
    assert.equal(summary.withoutMaturity, 1);
  });

  it("refuses to add pesos and dollars into one awarded total or one rollover", () => {
    const summary = auctionCalendarSummary(
      [
        cut({ ticker: "P", currency: "ARS", awarded: 100, outstanding: 100 }),
        cut({ ticker: "D", currency: "USD", kind: "usd", awarded: 40, outstanding: 40 }),
      ],
      { currency: "ALL" },
    );
    assert.equal(summary.mixedCurrency, true);
    assert.equal(summary.awarded, null);
    assert.equal(summary.effectiveRate, null);
    assert.equal(summary.rollover, null);
  });

  it("computes rollover as awarded in the window over stock that matures in the window", () => {
    const rows = [
      cut({ date: "2023-11-01", ticker: "OLD", awarded: 200, outstanding: 200, matures: "2024-06-15" }),
      cut({ date: "2024-06-10", ticker: "NEW", awarded: 150, outstanding: 150, matures: "2024-12-15" }),
    ];
    const summary = auctionCalendarSummary(rows, { currency: "ARS", from: "2024-01-01", to: "2024-12-31" });
    assert.equal(summary.awarded, 150);
    // Both tickers mature in 2024: the one placed in 2023 and the one placed in June.
    assert.equal(summary.maturing, 350);
    assert.ok(summary.rollover != null);
    assert.ok(Math.abs(summary.rollover - 150 / 350) < 1e-12);
  });

  it("leaves rollover empty when a maturing instrument has no published amount", () => {
    const rows = [
      cut({ date: "2023-11-01", ticker: "OLD", awarded: null, outstanding: null, matures: "2024-06-15" }),
      cut({ date: "2024-06-10", ticker: "NEW", awarded: 150, outstanding: 150, matures: "2024-12-15" }),
    ];
    const summary = auctionCalendarSummary(rows, { currency: "ARS", from: "2024-01-01", to: "2024-12-31" });
    assert.equal(summary.awarded, 150);
    assert.equal(summary.rollover, null);
  });

  it("uses the last outstanding of a reopened ticker, and not the sum of its awards", () => {
    const stocks = instrumentStocks([
      cut({ date: "2024-01-10", ticker: "S31Y4", awarded: 80, outstanding: 80, issue: "nueva" }),
      cut({ date: "2024-02-10", ticker: "S31Y4", awarded: 40, outstanding: 120, issue: "reapertura" }),
    ]);
    assert.equal(stocks.length, 1);
    assert.equal(stocks[0]?.amount, 120);
  });

  it("leaves a reopened ticker without outstanding out of the stock", () => {
    const stocks = instrumentStocks([
      cut({ date: "2024-01-10", ticker: "S31Y4", awarded: 80, outstanding: null }),
      cut({ date: "2024-02-10", ticker: "S31Y4", awarded: 40, outstanding: null }),
    ]);
    assert.equal(stocks[0]?.amount, null);
  });
});

describe("monthly maturity calendar", () => {
  it("groups unique instruments by month, currency and adjustment, in chronological order", () => {
    const calendar = maturityCalendar(
      [
        cut({ date: "2024-01-10", ticker: "B", kind: "cer", matures: "2024-08-15", outstanding: 30, awarded: 30 }),
        cut({ date: "2024-01-12", ticker: "A", kind: "fixed", matures: "2024-05-31", outstanding: 80, awarded: 80 }),
        cut({ date: "2024-02-01", ticker: "A", kind: "fixed", matures: "2024-05-31", outstanding: 100, awarded: 20, issue: "reapertura" }),
        cut({ date: "2024-02-10", ticker: "C", kind: "linked", currency: "USD", matures: "2024-05-20", outstanding: 12, awarded: 12 }),
        cut({ date: "2024-03-01", ticker: "D", kind: "fixed", matures: null, outstanding: 9, awarded: 9 }),
      ],
      { currency: "ALL", from: "2024-01-01", to: "2024-12-31" },
    );
    assert.equal(calendar.withoutMaturity, 1);
    assert.deepEqual(
      calendar.rows.map((row) => [row.month, row.currency, row.adjustment, row.amount, row.instruments]),
      [
        ["2024-05", "ARS", "fixed", 100, 1],
        ["2024-05", "USD", "linked", 12, 1],
        ["2024-08", "ARS", "cer", 30, 1],
      ],
    );
    assert.equal(maturityCalendarPeak(calendar.rows), 100);
  });

  it("keeps a month whose instruments have no amount, with a null total", () => {
    const calendar = maturityCalendar([cut({ awarded: null, outstanding: null, matures: "2025-01-31" })], { currency: "ARS" });
    assert.equal(calendar.rows.length, 1);
    assert.equal(calendar.rows[0]?.amount, null);
    assert.equal(calendar.rows[0]?.withoutAmount, 1);
    assert.equal(maturityCalendarPeak(calendar.rows), 0);
  });

  it("reads the packed 2017–2026 communiqués and classifies every row", () => {
    const cuts = readAuctionResults(JSON.parse(readFileSync(new URL("../auction-results.json", import.meta.url), "utf8")));
    assert.ok(cuts.length > 1000);
    const first = cuts.reduce((low, item) => (item.date < low ? item.date : low), "9999");
    const last = cuts.reduce((high, item) => (item.date > high ? item.date : high), "0000");
    assert.ok(first >= AUCTION_RESULTS_FROM, first);
    assert.ok(last.startsWith("2026"), last);
    const kinds = new Set(cuts.map((item) => cutAdjustment(item)));
    for (const adjustment of AUCTION_ADJUSTMENTS) assert.ok(kinds.has(adjustment), adjustment);
    const pesos = auctionCalendarSummary(cuts, { currency: "ARS", from: "2017-01-01", to: "2026-12-31" });
    const dollars = auctionCalendarSummary(cuts, { currency: "USD", from: "2017-01-01", to: "2026-12-31" });
    assert.ok(pesos.count > 0 && dollars.count > 0);
    assert.ok(pesos.awarded != null && pesos.awarded > 0);
    assert.ok(dollars.awarded != null && dollars.awarded > 0);
    const calendar = maturityCalendar(cuts, { currency: "ALL", from: "2017-01-01", to: "2026-12-31" });
    assert.ok(calendar.rows.length > 12);
    for (let i = 1; i < calendar.rows.length; i += 1) {
      const prev = calendar.rows[i - 1]!;
      const row = calendar.rows[i]!;
      assert.ok(prev.month < row.month || (prev.month === row.month && (prev.currency < row.currency || (prev.currency === row.currency && AUCTION_ADJUSTMENTS.indexOf(prev.adjustment) <= AUCTION_ADJUSTMENTS.indexOf(row.adjustment)))));
    }
    const placements = readAuctions(JSON.parse(readFileSync(new URL("../auctions.json", import.meta.url), "utf8")));
    assert.ok(placements.some((record) => placementAdjustment(record) === "fixed"));
    assert.ok(placements.some((record) => placementAdjustment(record) === "cer"));
  });
});
