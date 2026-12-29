// Filters, summaries and the monthly maturity calendar of the Treasury auctions.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/auction-calendar.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  auctionCalendarSummary,
  filterAuctionCuts,
  maturityCalendar,
  readAuctionResults,
  type AuctionCut,
} from "@ciutatis/economy";
import { COPY } from "./lib";

const cuts = readAuctionResults(JSON.parse(readFileSync(new URL("../../../../packages/economy/auction-results.json", import.meta.url), "utf8")));

test("the auction calendar copy is bilingual and names the official source", () => {
  for (const locale of ["es", "en"] as const) {
    const r = COPY[locale].auctions.results;
    assert.ok(r.clearFilters.length > 0);
    assert.ok(r.calendarTitle.length > 0);
    assert.match(r.sourceCalendar, /Secretaría de Finanzas/);
    assert.match(r.sourceCalendar, /Ministerio de Economía/);
    assert.equal(COPY[locale].auctions.views.calendar.length > 0, true);
  }
  assert.equal(COPY.es.auctions.results.clearFilters, "Limpiar filtros");
  assert.equal(COPY.en.auctions.results.clearFilters, "Clear filters");
});

test("filtering the packed communiqués by currency and adjustment stays inside 2017–2026", () => {
  const pesosFixed = filterAuctionCuts(cuts, { currency: "ARS", adjustment: "fixed", from: "2017-01-01", to: "2026-12-31" });
  const dollars = filterAuctionCuts(cuts, { currency: "USD", from: "2017-01-01", to: "2026-12-31" });
  assert.ok(pesosFixed.length > 0);
  assert.ok(dollars.length > 0);
  assert.ok(pesosFixed.every((cut: AuctionCut) => cut.currency === "ARS" && cut.kind === "fixed"));
  assert.ok(dollars.every((cut: AuctionCut) => cut.currency === "USD"));
  const summary = auctionCalendarSummary(cuts, { currency: "ARS", adjustment: "cer", from: "2024-01-01", to: "2024-12-31" });
  if (summary.withAwarded === 0) assert.equal(summary.awarded, null);
  else assert.ok(summary.awarded != null);
  const calendar = maturityCalendar(cuts, { currency: "ALL", adjustment: "ALL", from: "2024-01-01", to: "2026-12-31" });
  assert.ok(calendar.rows.length > 0);
  assert.ok(calendar.rows.every((row) => /^\d{4}-\d{2}$/.test(row.month)));
});
