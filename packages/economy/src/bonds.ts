/**
 * Yields of the 2030 dollar bonds, calculated from their dollar closes and the terms the Secretaría de Finanzas
 * publishes. No public body publishes these yields as a series: the panel calculates them when it loads, from series it
 * already has, and marks them as calculated and not official.
 */
import type { SeriesMeta } from "./types.js";

export const BOND_YIELD_SOURCE_ID = "calc-bond-yield";

const TERMS_URL = "https://www.argentina.gob.ar/economia/finanzas/estructura-financiera-de-titulos-publicos";
const DATA912 = "https://data912.com";

export interface BondTerms {
  ticker: string;
  /** The series with the bond's close in dollars, per 100 of original face value. */
  priceId: string;
  issued: string;
  /** Day of each payment, interest and principal alike. */
  payments: string[];
  /** Principal paid on a payment day, per 100 of original face value. */
  principal: Record<string, number>;
  /** Annual rate from a day on, until the next entry. Interest accrues 30/360. */
  rates: Array<[string, number]>;
}

function semiannual(from: string, to: string): string[] {
  const days: string[] = [];
  for (let year = Number(from.slice(0, 4)); year <= Number(to.slice(0, 4)); year += 1) {
    for (const monthDay of ["01-09", "07-09"]) {
      const day = `${year}-${monthDay}`;
      if (day >= from && day <= to) days.push(day);
    }
  }
  return days;
}

// "TRECE (13) cuotas semestrales, siendo la primera cuota representativa del 4% del capital, y las restantes doce
// equivalentes al 8% cada una, el 9 de enero y 9 de julio de cada año, con la primera cuota el 9 de julio de 2024 y la
// última cuota el 9 de julio de 2030." Rates 0,125% to 2021-07-09, 0,50% to 2023-07-09, 0,75% to 2027-07-09 and 1,75%
// to maturity, base 30/360, paid each 9 January and 9 July from 2021-07-09. Sheet A.1 of the Estructura financiera de
// los títulos públicos (30-11-2026); the law of New York bond (GD30) and the Argentine law one (AL30) share them.
const STEP_UP_2030 = {
  issued: "2020-09-04",
  payments: semiannual("2021-07-09", "2030-07-09"),
  principal: Object.fromEntries([["2024-07-09", 4], ...semiannual("2025-01-09", "2030-07-09").map((day) => [day, 8])]) as Record<string, number>,
  rates: [
    ["2020-09-04", 0.00125],
    ["2021-07-09", 0.005],
    ["2023-07-09", 0.0075],
    ["2027-07-09", 0.0175],
  ] as Array<[string, number]>,
};

export const BOND_TERMS: BondTerms[] = [
  { ticker: "AL30", priceId: "d912.al30d", ...STEP_UP_2030 },
  { ticker: "GD30", priceId: "d912.gd30d", ...STEP_UP_2030 },
];

function days30360(from: string, to: string): number {
  const [y1, m1, d1] = from.split("-").map(Number) as [number, number, number];
  const [y2, m2, d2] = to.split("-").map(Number) as [number, number, number];
  return (y2 - y1) * 360 + (m2 - m1) * 30 + (Math.min(d2, 30) - Math.min(d1, 30));
}

export interface CashFlow {
  date: string;
  interest: number;
  principal: number;
}

/** What the bond pays on each payment day, per 100 of original face value. */
export function cashFlows(terms: BondTerms): CashFlow[] {
  let left = 100;
  let start = terms.issued;
  const flows: CashFlow[] = [];
  for (const date of terms.payments) {
    let rate = 0;
    for (const [from, value] of terms.rates) if (from <= start) rate = value;
    const principal = terms.principal[date] ?? 0;
    flows.push({ date, interest: (left * rate * days30360(start, date)) / 360, principal });
    left -= principal;
    start = date;
  }
  return flows;
}

const DAY_MS = 86_400_000;

/** The next weekday after `day`. Holidays are not known here, so a close before one settles a day early. */
export function settlementDay(day: string): string {
  let time = Date.parse(`${day}T00:00:00Z`) + DAY_MS;
  while ([0, 6].includes(new Date(time).getUTCDay())) time += DAY_MS;
  return new Date(time).toISOString().slice(0, 10);
}

/**
 * The yield, in percent a year compounded once a year, that prices at `price` the payments the buyer of a close on
 * `day` gets. The close settles the next weekday (T+1), so a payment on that day is already the seller's: the session
 * before each payment trades without it. The close is taken as the price with interest accrued in it. Null when no rate
 * between -50% and 500% gives the price.
 */
export function bondYield(terms: BondTerms, day: string, price: number, flows: CashFlow[] = cashFlows(terms)): number | null {
  if (!(price > 0)) return null;
  const settles = settlementDay(day);
  const ahead = flows.filter((flow) => flow.date > settles);
  if (ahead.length === 0) return null;
  const start = Date.parse(`${settles}T00:00:00Z`);
  const years = ahead.map((flow) => (Date.parse(`${flow.date}T00:00:00Z`) - start) / DAY_MS / 365);
  const value = (rate: number) => ahead.reduce((sum, flow, index) => sum + (flow.interest + flow.principal) / (1 + rate) ** (years[index] ?? 0), 0);
  let low = -0.5;
  let high = 5;
  if (value(low) < price || value(high) > price) return null;
  for (let step = 0; step < 100; step += 1) {
    const mid = (low + high) / 2;
    if (value(mid) > price) low = mid;
    else high = mid;
  }
  return Math.round(((low + high) / 2) * 1e8) / 1e6;
}

function yieldMeta(terms: BondTerms): SeriesMeta {
  const law = terms.ticker.startsWith("GD") ? "ley Nueva York" : "ley argentina";
  return {
    id: `calc.tir.${terms.ticker.toLowerCase()}`,
    sourceId: BOND_YIELD_SOURCE_ID,
    sourceKey: terms.priceId,
    title: `TIR (rendimiento, yield) del ${terms.ticker} en dólares, ${law}, calculada`,
    unit: "% anual",
    frequency: "D",
    formula: `Yield to maturity, compounded once a year, that prices the remaining payments of ${terms.ticker} at the dollar close of ${terms.priceId}. Payments from the terms of sheet A.1 of the Estructura financiera de los títulos públicos: 13 semiannual instalments (4% on 2024-07-09, then 8%), step-up rates 0.125%, 0.50%, 0.75% and 1.75%, 30/360.`,
    methodology:
      "Calculated by this project when the panel loads. The close is read as the price per 100 of original face value, with accrued interest in it, settled the next weekday: a payment on that day is not counted, so the session before each payment trades without it. Holidays are not known, so a close before one settles a day early, and taxes are not modelled. It is not the yield a broker quotes and can differ from it. It inherits every gap and error of the unofficial data912 close.",
    group: "markets",
    role: "reconstruction",
    license: "No public body publishes this number. The terms are from the Secretaría de Finanzas; the prices are data912's, which states no licence and does not name the origin of its prices.",
    publisher: "calculada por Ciutatis sobre cierres de data912 (no oficial)",
    termsUrl: TERMS_URL,
    datasetUrl: DATA912,
  };
}

export const BOND_YIELD_SERIES: SeriesMeta[] = BOND_TERMS.map(yieldMeta);

/**
 * The yield series of each bond whose dollar close is in `closes`, day by day. A day whose close gives no yield is left
 * out, as a gap.
 */
export function bondYieldColumns(close: (id: string) => { days: Int32Array; values: Float64Array } | undefined, dayToIso: (day: number) => string) {
  const out: Array<{ meta: SeriesMeta; days: Int32Array; values: Float64Array }> = [];
  for (const terms of BOND_TERMS) {
    const prices = close(terms.priceId);
    if (!prices || prices.days.length === 0) continue;
    const flows = cashFlows(terms);
    const days: number[] = [];
    const values: number[] = [];
    for (let index = 0; index < prices.days.length; index += 1) {
      const day = prices.days[index]!;
      const result = bondYield(terms, dayToIso(day), prices.values[index]!, flows);
      if (result == null) continue;
      days.push(day);
      values.push(result);
    }
    if (days.length > 0) out.push({ meta: yieldMeta(terms), days: Int32Array.from(days), values: Float64Array.from(values) });
  }
  return out;
}
