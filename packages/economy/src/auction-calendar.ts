import type { AuctionRecord } from "./auctions.js";
import { cutAnnualRate, type AuctionCut, type AuctionResultKind } from "./auction-results.js";

/**
 * Readings of the Treasury's auction communiqués for a maturity calendar.
 * Amounts stay as published. A missing cell is left out of a sum; it is never
 * filled with a guessed figure.
 */

/** How the instrument is adjusted, as the communiqué classifies it. */
export type AuctionAdjustment = "fixed" | "cer" | "linked" | "dual" | "floating" | "other";
export const AUCTION_ADJUSTMENTS: AuctionAdjustment[] = ["fixed", "cer", "linked", "dual", "floating", "other"];

export type AuctionCurrencyFilter = "ARS" | "USD" | "ALL";
export type AuctionAdjustmentFilter = AuctionAdjustment | "ALL";

export interface AuctionCalendarFilter {
  currency?: AuctionCurrencyFilter;
  adjustment?: AuctionAdjustmentFilter;
  /** Inclusive auction-day bounds, ISO. */
  from?: string;
  to?: string;
}

/** Maps the communiqué kind onto the adjustment filter. Dollar letters are "other". */
export function adjustmentFromKind(kind: AuctionResultKind): AuctionAdjustment {
  switch (kind) {
    case "fixed":
      return "fixed";
    case "cer":
      return "cer";
    case "linked":
      return "linked";
    case "dual":
      return "dual";
    case "floating":
      return "floating";
    case "usd":
      return "other";
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

export function cutAdjustment(cut: Pick<AuctionCut, "kind">): AuctionAdjustment {
  return adjustmentFromKind(cut.kind);
}

function plain(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
}

/**
 * Classifies a placement from its family, coupon and origin currency. The
 * placements file starts in 2021; the communiqués cover 2017–2026.
 */
export function placementAdjustment(record: Pick<AuctionRecord, "family" | "coupon" | "currency" | "instrument">): AuctionAdjustment {
  const text = plain(`${record.family} ${record.coupon} ${record.instrument}`);
  if (/\bDUAL\b/.test(text)) return "dual";
  if (record.currency === "DLK" || /LELINK|DOLAR LINKED|VINCULAD[OA] AL DOLAR/.test(text)) return "linked";
  if (record.currency === "UCP" || /\bCER\b|BONCER|LECER/.test(text)) return "cer";
  if (/TAMAR|BADLAR|\bLEBADS?\b|TASA DE POLITICA|TASA VARIABLE|BOTAPO/.test(text)) return "floating";
  if (record.currency === "USD" || /\bLETES\b|\bLELITES\b/.test(text)) return "other";
  if (/LECAP|BONCAP|LEDES|LETRA|BONCAP|TASA FIJA|CUPON CERO|DESCUENTO/.test(text)) return "fixed";
  if (/\bBONTE\b/.test(text)) return "floating";
  return "other";
}

export function filterAuctionCuts(cuts: readonly AuctionCut[], filter: AuctionCalendarFilter = {}): AuctionCut[] {
  const currency = filter.currency ?? "ALL";
  const adjustment = filter.adjustment ?? "ALL";
  return cuts.filter((cut) => {
    if (filter.from && cut.date < filter.from) return false;
    if (filter.to && cut.date > filter.to) return false;
    if (currency !== "ALL" && cut.currency !== currency) return false;
    if (adjustment !== "ALL" && cutAdjustment(cut) !== adjustment) return false;
    return true;
  });
}

export function filterPlacements(records: readonly AuctionRecord[], filter: AuctionCalendarFilter = {}): AuctionRecord[] {
  const currency = filter.currency ?? "ALL";
  const adjustment = filter.adjustment ?? "ALL";
  return records.filter((record) => {
    if (filter.from && record.settled < filter.from) return false;
    if (filter.to && record.settled > filter.to) return false;
    const paid = record.currency === "USD" || record.currency === "DLK" ? "USD" : "ARS";
    if (currency !== "ALL" && paid !== currency) return false;
    if (adjustment !== "ALL" && placementAdjustment(record) !== adjustment) return false;
    return true;
  });
}

export interface AuctionCalendarSummary {
  count: number;
  /** Sum of awarded face value. Null when no row publishes the amount. */
  awarded: number | null;
  /** Rows that publish an awarded amount. */
  withAwarded: number;
  withoutAwarded: number;
  /**
   * Awarded-weighted average of the cut effective annual rate, as a fraction.
   * Null when no row has both a rate and an awarded amount.
   */
  effectiveRate: number | null;
  withRate: number;
  withoutRate: number;
  /**
   * Awarded in the window ÷ face value of matching instruments that mature in
   * the window. Null when either side is missing or the currencies are mixed.
   */
  rollover: number | null;
  /** Face value falling due in the window, when it can be read. */
  maturing: number | null;
  withoutMaturity: number;
  mixedCurrency: boolean;
}

interface InstrumentStock {
  ticker: string;
  currency: "ARS" | "USD";
  adjustment: AuctionAdjustment;
  matures: string | null;
  amount: number | null;
}

function instrumentKey(cut: Pick<AuctionCut, "ticker" | "currency">): string {
  return `${cut.ticker}|${cut.currency}`;
}

/**
 * One stock per ticker and currency. Outstanding after the last auction is the
 * published stock. A single award with no outstanding uses that award. Several
 * awards and no outstanding leave the amount empty: summing reopenings would
 * invent a stock the file does not give.
 */
export function instrumentStocks(cuts: readonly AuctionCut[]): InstrumentStock[] {
  const ordered = [...cuts].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.ticker < b.ticker ? -1 : 1));
  const map = new Map<
    string,
    InstrumentStock & { outstanding: number | null; awarded: number | null; awards: number }
  >();
  for (const cut of ordered) {
    const key = instrumentKey(cut);
    const prev = map.get(key);
    const next = prev ?? {
      ticker: cut.ticker,
      currency: cut.currency,
      adjustment: cutAdjustment(cut),
      matures: cut.matures,
      amount: null,
      outstanding: null,
      awarded: null,
      awards: 0,
    };
    next.adjustment = cutAdjustment(cut);
    if (cut.matures) next.matures = cut.matures;
    if (cut.outstanding != null) next.outstanding = cut.outstanding;
    if (cut.awarded != null) {
      next.awarded = cut.awarded;
      next.awards += 1;
    }
    map.set(key, next);
  }
  return [...map.values()].map((item) => ({
    ticker: item.ticker,
    currency: item.currency,
    adjustment: item.adjustment,
    matures: item.matures,
    amount: item.outstanding ?? (item.awards === 1 ? item.awarded : null),
  }));
}

function matchingCuts(cuts: readonly AuctionCut[], filter: AuctionCalendarFilter): AuctionCut[] {
  return filterAuctionCuts(cuts, { currency: filter.currency, adjustment: filter.adjustment });
}

function inWindow(day: string, from?: string, to?: string): boolean {
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

function currenciesOf(cuts: readonly AuctionCut[]): Set<"ARS" | "USD"> {
  return new Set(cuts.map((cut) => cut.currency));
}

/**
 * Awarded amount, effective rate and rollover of the filtered auctions.
 * Pass the full communiqué list: the date window is applied here, and the
 * rollover reads maturities of instruments auctioned before the window too.
 */
export function auctionCalendarSummary(cuts: readonly AuctionCut[], filter: AuctionCalendarFilter = {}): AuctionCalendarSummary {
  const matched = matchingCuts(cuts, filter);
  const windowed = matched.filter((cut) => inWindow(cut.date, filter.from, filter.to));
  const mixedCurrency = (filter.currency ?? "ALL") === "ALL" && currenciesOf(windowed).size > 1;
  const summary: AuctionCalendarSummary = {
    count: windowed.length,
    awarded: null,
    withAwarded: 0,
    withoutAwarded: 0,
    effectiveRate: null,
    withRate: 0,
    withoutRate: 0,
    rollover: null,
    maturing: null,
    withoutMaturity: 0,
    mixedCurrency,
  };
  let awarded = 0;
  let rateWeight = 0;
  let rateSum = 0;
  for (const cut of windowed) {
    if (cut.matures == null) summary.withoutMaturity += 1;
    if (cut.awarded == null) {
      summary.withoutAwarded += 1;
    } else {
      summary.withAwarded += 1;
      awarded += cut.awarded;
    }
    const rate = cutAnnualRate(cut);
    if (rate == null) {
      summary.withoutRate += 1;
      continue;
    }
    summary.withRate += 1;
    if (cut.awarded != null && cut.awarded > 0) {
      rateWeight += cut.awarded;
      rateSum += rate.annual * cut.awarded;
    }
  }
  if (!mixedCurrency && summary.withAwarded > 0) summary.awarded = awarded;
  if (!mixedCurrency && rateWeight > 0) summary.effectiveRate = rateSum / rateWeight;

  if (mixedCurrency) return summary;

  const stocks = instrumentStocks(matched.filter((cut) => !filter.to || cut.date <= filter.to));
  let maturing = 0;
  let maturingKnown = 0;
  let maturingMissing = 0;
  for (const stock of stocks) {
    if (stock.matures == null || !inWindow(stock.matures, filter.from, filter.to)) continue;
    if (stock.amount == null) {
      maturingMissing += 1;
      continue;
    }
    maturingKnown += 1;
    maturing += stock.amount;
  }
  if (maturingKnown > 0) summary.maturing = maturing;
  if (summary.awarded != null && summary.maturing != null && summary.maturing > 0 && maturingMissing === 0) {
    summary.rollover = summary.awarded / summary.maturing;
  }
  return summary;
}

export interface MaturityCalendarRow {
  /** `YYYY-MM`. */
  month: string;
  currency: "ARS" | "USD";
  adjustment: AuctionAdjustment;
  /** Face value falling due. Null when no instrument in the bucket publishes an amount. */
  amount: number | null;
  instruments: number;
  withoutAmount: number;
}

export interface MaturityCalendar {
  rows: MaturityCalendarRow[];
  withoutMaturity: number;
}

/**
 * Monthly maturities of instruments already auctioned. Each ticker counts once.
 * Pesos and dollars stay on separate rows. Months are chronological, with no holes
 * filled in: a month with nothing due is absent.
 */
export function maturityCalendar(cuts: readonly AuctionCut[], filter: AuctionCalendarFilter = {}): MaturityCalendar {
  const matched = matchingCuts(cuts, filter).filter((cut) => !filter.to || cut.date <= filter.to);
  const stocks = instrumentStocks(matched);
  const buckets = new Map<string, MaturityCalendarRow>();
  let withoutMaturity = 0;
  for (const stock of stocks) {
    if (stock.matures == null) {
      withoutMaturity += 1;
      continue;
    }
    if (filter.from && stock.matures < filter.from) continue;
    const month = stock.matures.slice(0, 7);
    const key = `${month}|${stock.currency}|${stock.adjustment}`;
    const row = buckets.get(key) ?? {
      month,
      currency: stock.currency,
      adjustment: stock.adjustment,
      amount: null,
      instruments: 0,
      withoutAmount: 0,
    };
    row.instruments += 1;
    if (stock.amount == null) {
      row.withoutAmount += 1;
    } else {
      row.amount = (row.amount ?? 0) + stock.amount;
    }
    buckets.set(key, row);
  }
  const rows = [...buckets.values()].sort((a, b) => {
    if (a.month !== b.month) return a.month < b.month ? -1 : 1;
    if (a.currency !== b.currency) return a.currency < b.currency ? -1 : 1;
    return AUCTION_ADJUSTMENTS.indexOf(a.adjustment) - AUCTION_ADJUSTMENTS.indexOf(b.adjustment);
  });
  return { rows, withoutMaturity };
}

/** Peak published amount in the calendar, for drawing bars. Zero when every amount is missing. */
export function maturityCalendarPeak(rows: readonly MaturityCalendarRow[]): number {
  let peak = 0;
  for (const row of rows) if (row.amount != null && row.amount > peak) peak = row.amount;
  return peak;
}
