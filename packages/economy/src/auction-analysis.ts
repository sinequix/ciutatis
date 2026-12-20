import type { AuctionRecord } from "./auctions.js";
import type { FlowLink, FlowNode } from "./flows.js";

/**
 * Arithmetic over the Treasury's placement records. The files publish the
 * instrument, its dates, its face value, the cash raised and the price. They
 * do not publish the auction date, the bids, the cut rate, or the maturities a
 * placement was meant to cover. Everything here that is not a published cell
 * says how it was worked out.
 */

/** How a placement reached its holder. */
export type AuctionChannel = "auction" | "intra" | "exchange" | "conversion" | "other";
export const AUCTION_CHANNELS: AuctionChannel[] = ["auction", "intra", "exchange", "conversion", "other"];

export function auctionChannel(record: Pick<AuctionRecord, "sheet">): AuctionChannel {
  if (record.sheet === "bonos" || record.sheet === "letras") return "auction";
  if (record.sheet === "intra") return "intra";
  if (record.sheet === "canje") return "exchange";
  if (record.sheet === "conversion") return "conversion";
  return "other";
}

/** The currency the cash column is in. */
export type PaymentCurrency = "ARS" | "USD";

/**
 * ARP is pesos and UCP is pesos adjusted by CER: both raise pesos. USD is
 * dollars. DLK is dollar-linked: its face and cash columns are in dollars
 * though it settles in pesos at the official rate.
 */
export function paymentCurrency(record: Pick<AuctionRecord, "currency">): PaymentCurrency {
  return record.currency === "USD" || record.currency === "DLK" ? "USD" : "ARS";
}

const DAY_MS = 86_400_000;

function days(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** Days from settlement to maturity. Null when the file gives no maturity. */
export function termDays(record: Pick<AuctionRecord, "settled" | "matures">): number | null {
  if (!record.matures) return null;
  const term = days(record.settled, record.matures);
  return term > 0 ? term : null;
}

/** Months between two dates on a 30/360 count, the count the capitalising bills use. */
function months360(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number) as [number, number, number];
  const [ty, tm, td] = to.split("-").map(Number) as [number, number, number];
  return ((ty - fy) * 360 + (tm - fm) * 30 + (Math.min(td, 30) - Math.min(fd, 30))) / 30;
}

export interface ImpliedRate {
  /** Effective annual rate, as a fraction: 0.42 is 42%. */
  annual: number;
  /** Effective monthly rate, as a fraction. */
  monthly: number;
  /** `discount`: bought below 1000 and paid 1000. `capitalising`: paid 1000 plus the monthly rate of its terms, compounded. */
  method: "discount" | "capitalising";
  /** What 1000 of face value pays at maturity. */
  redemption: number;
  days: number;
  /** True for a CER instrument: the rate is on top of inflation. */
  real: boolean;
}

const CAPITALISING = /tasa efectiva mensual capitalizable\s+([\d.,]+)\s*%/i;
const DISCOUNT = /descuento|cero cup[oó]n|cup[oó]n cero|tasa cero/i;

/**
 * The yield a placement's own price implies, held to maturity. This is an
 * estimate, not the cut rate of the auction, which the files do not carry.
 *
 * It exists for two cases only: an instrument sold at a discount that pays
 * 1000 at maturity, and a capitalising bill whose terms state the monthly
 * rate. A coupon bond, a floating rate, a dual bond and a placement without a
 * price have no estimate. Neither has a reopened CER instrument: its price is
 * already adjusted by an index the file does not give.
 */
export function impliedRate(record: AuctionRecord): ImpliedRate | null {
  const term = termDays(record);
  if (term == null || term < 7 || record.price == null || !(record.price > 0)) return null;
  let redemption: number | null = null;
  let method: ImpliedRate["method"] = "discount";
  const capitalising = CAPITALISING.exec(record.coupon);
  if (capitalising && record.issued && record.matures) {
    const monthlyRate = Number(capitalising[1]?.replace(/\./g, "").replace(",", ".")) / 100;
    if (!(monthlyRate > 0) || monthlyRate > 1) return null;
    redemption = 1000 * (1 + monthlyRate) ** months360(record.issued, record.matures);
    method = "capitalising";
  } else if (DISCOUNT.test(record.coupon) && record.price < 1000) {
    if (record.currency === "UCP" && record.reopening) return null;
    redemption = 1000;
  }
  if (redemption == null || !(redemption > record.price)) return null;
  const growth = redemption / record.price;
  const annual = growth ** (365 / term) - 1;
  if (!Number.isFinite(annual) || annual > 50) return null;
  return { annual, monthly: growth ** (30 / term) - 1, method, redemption, days: term, real: record.currency === "UCP" };
}

/** Cash raised, or the face value where the sheet has no cash column. */
function amountOf(record: AuctionRecord, measure: "effective" | "nominal"): number | null {
  if (measure === "nominal") return record.nominal;
  return record.effective;
}

export interface AuctionMonths {
  /** First day of each month, ISO, in order and without holes. */
  months: string[];
  keys: string[];
  /** One row per key, one value per month. */
  values: number[][];
  /** Placements left out because the sheet gives them no amount. */
  skipped: number;
}

function monthOf(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

function nextMonth(iso: string): string {
  const year = Number(iso.slice(0, 4));
  const month = Number(iso.slice(5, 7));
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
}

/**
 * Adds placements up by month and by a key. The largest `top` keys keep their
 * name; the rest go into `other`. Amounts in different currencies must not
 * reach this function together: filter by `paymentCurrency` first.
 */
export function auctionMonths(
  records: AuctionRecord[],
  key: (record: AuctionRecord) => string,
  options: { measure?: "effective" | "nominal"; top?: number; other?: string } = {},
): AuctionMonths {
  const measure = options.measure ?? "effective";
  const totals = new Map<string, number>();
  const cells = new Map<string, Map<string, number>>();
  let first: string | null = null;
  let last: string | null = null;
  let skipped = 0;
  for (const record of records) {
    const amount = amountOf(record, measure);
    if (amount == null || !(amount > 0)) {
      skipped += 1;
      continue;
    }
    const month = monthOf(record.settled);
    if (first == null || month < first) first = month;
    if (last == null || month > last) last = month;
    const name = key(record);
    totals.set(name, (totals.get(name) ?? 0) + amount);
    let row = cells.get(name);
    if (!row) {
      row = new Map();
      cells.set(name, row);
    }
    row.set(month, (row.get(month) ?? 0) + amount);
  }
  const months: string[] = [];
  if (first != null && last != null) {
    for (let month = first; month <= last && months.length < 1200; month = nextMonth(month)) months.push(month);
  }
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const top = options.top ?? ranked.length;
  const kept = ranked.slice(0, top);
  const folded = ranked.slice(top);
  const keys = folded.length > 0 ? [...kept, options.other ?? "other"] : kept;
  const values = keys.map((name, position) =>
    months.map((month) =>
      position < kept.length
        ? (cells.get(name)?.get(month) ?? 0)
        : folded.reduce((sum, item) => sum + (cells.get(item)?.get(month) ?? 0), 0),
    ),
  );
  return { months, keys, values, skipped };
}

export interface AuctionSummary {
  count: number;
  /** Cash raised, where the sheet has a cash column. */
  effective: number;
  nominal: number;
  /** Cash raised by instruments issued on the settlement date. */
  firstIssue: number;
  /** Cash raised by reopening an instrument that already existed. */
  reopened: number;
  /** Mean days to maturity, weighted by cash raised. */
  termDays: number | null;
  /** Mean estimated annual rate, weighted by cash raised, over the placements that have an estimate. */
  rate: number | null;
  /** Share of the cash raised that the rate covers, 0 to 1. */
  rateCoverage: number;
  /** Redemption value minus cash raised, over the placements that have an estimate. */
  impliedInterest: number;
  /** Placements with no cash column. */
  withoutCash: number;
}

/** One currency at a time: filter by `paymentCurrency` before calling. `real` picks CER instruments or leaves them out of the rate. */
export function auctionSummary(records: AuctionRecord[], options: { real?: boolean } = {}): AuctionSummary {
  const summary: AuctionSummary = {
    count: records.length,
    effective: 0,
    nominal: 0,
    firstIssue: 0,
    reopened: 0,
    termDays: null,
    rate: null,
    rateCoverage: 0,
    impliedInterest: 0,
    withoutCash: 0,
  };
  let termWeight = 0;
  let termSum = 0;
  let rateWeight = 0;
  let rateSum = 0;
  for (const record of records) {
    summary.nominal += record.nominal;
    if (record.effective == null) {
      summary.withoutCash += 1;
      continue;
    }
    summary.effective += record.effective;
    if (record.reopening) summary.reopened += record.effective;
    else summary.firstIssue += record.effective;
    const term = termDays(record);
    if (term != null) {
      termWeight += record.effective;
      termSum += term * record.effective;
    }
    const rate = impliedRate(record);
    if (rate && rate.real === (options.real ?? false)) {
      rateWeight += record.effective;
      rateSum += rate.annual * record.effective;
      summary.impliedInterest += (record.nominal * rate.redemption) / 1000 - record.effective;
    }
  }
  if (termWeight > 0) summary.termDays = termSum / termWeight;
  if (rateWeight > 0) summary.rate = rateSum / rateWeight;
  summary.rateCoverage = summary.effective > 0 ? rateWeight / summary.effective : 0;
  return summary;
}

function familyOf(instrument: string): string {
  return (instrument.split("/")[0] ?? instrument).trim().toUpperCase();
}

/**
 * Conversions as a graph: the family of the instrument taken out on the left,
 * the family of the one handed over on the right. A conversion refinances
 * without cash. The width is the face value taken out, in the units each
 * instrument was issued in, so it compares sizes and is not a sum of money.
 */
export function conversionGraph(records: AuctionRecord[], labels: { out: string; into: string }): { nodes: FlowNode[]; links: FlowLink[]; count: number } {
  const weights = new Map<string, number>();
  let count = 0;
  for (const record of records) {
    if (auctionChannel(record) !== "conversion" || !record.retired || !(record.retiredNominal != null && record.retiredNominal > 0)) continue;
    count += 1;
    const key = `${familyOf(record.retired)}\u0000${record.family}`;
    weights.set(key, (weights.get(key) ?? 0) + record.retiredNominal);
  }
  const outTotals = new Map<string, number>();
  const inTotals = new Map<string, number>();
  for (const [key, value] of weights) {
    const [out, into] = key.split("\u0000") as [string, string];
    outTotals.set(out, (outTotals.get(out) ?? 0) + value);
    inTotals.set(into, (inTotals.get(into) ?? 0) + value);
  }
  const ranked = (totals: Map<string, number>) => [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const nodes: FlowNode[] = [
    ...ranked(outTotals).map((name) => ({ id: `out:${name}`, label: `${labels.out} ${name}`, role: "source" as const })),
    ...ranked(inTotals).map((name) => ({ id: `in:${name}`, label: `${labels.into} ${name}`, role: "use" as const })),
  ];
  const links: FlowLink[] = [...weights.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([key, value]) => {
      const [out, into] = key.split("\u0000") as [string, string];
      return { source: `out:${out}`, target: `in:${into}`, value };
    });
  return { nodes, links, count };
}
