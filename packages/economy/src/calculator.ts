import { dayNumber, isoDay, type SeriesIndex } from "./pack.js";
import type { SeriesMeta } from "./types.js";
import { parseIsoDate } from "./validate.js";

export const CALCULATOR_IPC_ID = "sspm.148.3_INIVELNAL_DICI_M_26";
export const CALCULATOR_OFFICIAL_FX_ID = "bcra.monetarias.4";
export const CALCULATOR_MEP_FX_ID = "ad.dolar.mep";
export const CALCULATOR_US_CPI_IDS = ["fred.CPIAUCSL", "bls.CUSR0000SA0", "wb.FP.CPI.TOTL.USA"] as const;

export type CalculatorCurrency = "ARS" | "USD";
export type CalculatorMode = "ipc" | "official" | "mep";
export type CalculatorMarket = "official" | "mep";
export type CalculatorFailureReason = "invalid-amount" | "invalid-date" | "missing-series" | "invalid-value";

export interface SeriesCitation {
  seriesId: string;
  title: string;
  source: string;
  requestedDate: string;
  usedDate: string;
  adjusted: boolean;
  outOfRange: boolean;
  value: number;
}

export interface CalculatorFailure {
  ok: false;
  reason: CalculatorFailureReason;
  message: string;
}

export interface IpcSuccess {
  ok: true;
  amount: number;
  updatedAmount: number;
  factor: number;
  totalChangePct: number;
  monthlyCompoundRate: number;
  months: number;
  from: SeriesCitation;
  to: SeriesCitation;
  warnings: string[];
}

export interface FxSide {
  fx: SeriesCitation;
  ars: number;
  usd: number;
}

export interface RealExchangeAvailable {
  available: true;
  from: number;
  to: number;
  changePct: number;
  citation: SeriesCitation;
}

export interface RealExchangeMissing {
  available: false;
  reason: "missing-us-cpi" | "missing-ipc" | "out-of-range";
  message: string;
}

export type RealExchangeReading = RealExchangeAvailable | RealExchangeMissing;

export interface FxSuccess {
  ok: true;
  amount: number;
  currency: CalculatorCurrency;
  market: CalculatorMarket;
  from: FxSide;
  to: FxSide;
  purchasingPowerRatio: number;
  purchasingPowerChangePct: number;
  realExchange: RealExchangeReading;
  warnings: string[];
}

export interface CombinedSuccess {
  ok: true;
  mode: CalculatorMode;
  amount: number;
  currency: CalculatorCurrency;
  originArs: number;
  updatedAmount: number;
  ipc: IpcSuccess | null;
  fx: FxSuccess | null;
  citations: SeriesCitation[];
  warnings: string[];
}

export type IpcResult = IpcSuccess | CalculatorFailure;
export type FxResult = FxSuccess | CalculatorFailure;
export type CombinedResult = CombinedSuccess | CalculatorFailure;

export interface IpcInput {
  amount: number;
  from: string;
  to: string;
}

export interface FxInput {
  amount: number;
  currency: CalculatorCurrency;
  market: CalculatorMarket;
  from: string;
  to: string;
}

export interface CombinedInput {
  amount: number;
  currency: CalculatorCurrency;
  mode: CalculatorMode;
  from: string;
  to: string;
}

function fail(reason: CalculatorFailureReason, message: string): CalculatorFailure {
  return { ok: false, reason, message };
}

function readAmount(amount: number): CalculatorFailure | null {
  if (!Number.isFinite(amount) || amount <= 0) return fail("invalid-amount", "amount must be a finite number greater than zero");
  return null;
}

function readDate(value: string, label: string): { ok: true; iso: string; day: number } | CalculatorFailure {
  try {
    const iso = parseIsoDate(value, label);
    return { ok: true, iso, day: dayNumber(iso) };
  } catch {
    return fail("invalid-date", `${label} must be a real calendar day in YYYY-MM-DD`);
  }
}

function monthKey(iso: string): number {
  return Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;
}

function citationOf(meta: SeriesMeta | undefined, seriesId: string, requestedDate: string, usedDay: number, value: number, adjusted: boolean, outOfRange: boolean): SeriesCitation {
  return {
    seriesId,
    title: meta?.title ?? seriesId,
    source: meta?.publisher ?? seriesId,
    requestedDate,
    usedDate: isoDay(usedDay),
    adjusted,
    outOfRange,
    value,
  };
}

function nearestIndex(days: ArrayLike<number>, day: number): number {
  const length = days.length;
  if (length === 0) return -1;
  let low = 0;
  let high = length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((days[mid] ?? 0) < day) low = mid + 1;
    else high = mid;
  }
  if (low <= 0) return 0;
  if (low >= length) return length - 1;
  const before = low - 1;
  const after = low;
  const beforeDist = Math.abs((days[before] ?? 0) - day);
  const afterDist = Math.abs((days[after] ?? 0) - day);
  if (afterDist < beforeDist) return after;
  return before;
}

function resolveMonthly(index: SeriesIndex, seriesId: string, requestedDate: string, requestedDay: number): SeriesCitation | CalculatorFailure {
  const column = index.column(seriesId);
  const meta = index.get(seriesId);
  if (!column || column.days.length === 0) return fail("missing-series", `series ${seriesId} is missing from the panel`);
  const wantedMonth = monthKey(requestedDate);
  let found = -1;
  for (let i = 0; i < column.days.length; i += 1) {
    if (monthKey(isoDay(column.days[i] ?? 0)) === wantedMonth) {
      found = i;
      break;
    }
  }
  const firstDay = column.days[0] ?? 0;
  const lastDay = column.days[column.days.length - 1] ?? 0;
  const firstMonth = monthKey(isoDay(firstDay));
  const lastMonth = monthKey(isoDay(lastDay));
  const outOfRange = wantedMonth < firstMonth || wantedMonth > lastMonth;
  if (found < 0) found = nearestIndex(column.days, requestedDay);
  const usedDay = column.days[found] ?? 0;
  const value = column.values[found] ?? Number.NaN;
  if (!Number.isFinite(value) || value <= 0) return fail("invalid-value", `series ${seriesId} has no usable value near ${requestedDate}`);
  const usedMonth = monthKey(isoDay(usedDay));
  return citationOf(meta, seriesId, requestedDate, usedDay, value, usedMonth !== wantedMonth, outOfRange);
}

function resolveDaily(index: SeriesIndex, seriesId: string, requestedDate: string, requestedDay: number): SeriesCitation | CalculatorFailure {
  const column = index.column(seriesId);
  const meta = index.get(seriesId);
  if (!column || column.days.length === 0) return fail("missing-series", `series ${seriesId} is missing from the panel`);
  const found = nearestIndex(column.days, requestedDay);
  const usedDay = column.days[found] ?? 0;
  const value = column.values[found] ?? Number.NaN;
  if (!Number.isFinite(value) || value <= 0) return fail("invalid-value", `series ${seriesId} has no usable value near ${requestedDate}`);
  const firstDay = column.days[0] ?? 0;
  const lastDay = column.days[column.days.length - 1] ?? 0;
  return citationOf(meta, seriesId, requestedDate, usedDay, value, usedDay !== requestedDay, requestedDay < firstDay || requestedDay > lastDay);
}

function dateWarnings(point: SeriesCitation): string[] {
  if (!point.adjusted && !point.outOfRange) return [];
  const range = point.outOfRange ? " La fecha pedida queda fuera del rango publicado." : "";
  return [`${point.seriesId}: se pidió ${point.requestedDate} y se usó ${point.usedDate}.${range}`];
}

function marketId(market: CalculatorMarket): string {
  return market === "official" ? CALCULATOR_OFFICIAL_FX_ID : CALCULATOR_MEP_FX_ID;
}

function findUsCpi(index: SeriesIndex): string | null {
  for (const id of CALCULATOR_US_CPI_IDS) {
    if (index.has(id)) return id;
  }
  return null;
}

function readRealExchange(index: SeriesIndex, fromFx: SeriesCitation, toFx: SeriesCitation): RealExchangeReading {
  const usId = findUsCpi(index);
  if (!usId) {
    return {
      available: false,
      reason: "missing-us-cpi",
      message: "El panel no tiene una serie de IPC de EE.UU.; el tipo de cambio real bilateral no se calcula.",
    };
  }
  const ipcFrom = resolveMonthly(index, CALCULATOR_IPC_ID, fromFx.usedDate, dayNumber(fromFx.usedDate));
  const ipcTo = resolveMonthly(index, CALCULATOR_IPC_ID, toFx.usedDate, dayNumber(toFx.usedDate));
  const usFrom = resolveMonthly(index, usId, fromFx.usedDate, dayNumber(fromFx.usedDate));
  const usTo = resolveMonthly(index, usId, toFx.usedDate, dayNumber(toFx.usedDate));
  if (!("seriesId" in ipcFrom) || !("seriesId" in ipcTo)) {
    return { available: false, reason: "missing-ipc", message: "Falta el IPC nacional para el tipo de cambio real bilateral." };
  }
  if (!("seriesId" in usFrom) || !("seriesId" in usTo)) {
    return { available: false, reason: "out-of-range", message: "El IPC de EE.UU. no cubre alguna de las fechas usadas." };
  }
  const from = fromFx.value * (usFrom.value / ipcFrom.value);
  const to = toFx.value * (usTo.value / ipcTo.value);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from <= 0) {
    return { available: false, reason: "out-of-range", message: "El tipo de cambio real bilateral no se pudo calcular con las series disponibles." };
  }
  return {
    available: true,
    from,
    to,
    changePct: (to / from - 1) * 100,
    citation: usTo,
  };
}

export function updateByIpc(index: SeriesIndex, input: IpcInput): IpcResult {
  const amountError = readAmount(input.amount);
  if (amountError) return amountError;
  const fromDate = readDate(input.from, "from");
  if (!fromDate.ok) return fromDate;
  const toDate = readDate(input.to, "to");
  if (!toDate.ok) return toDate;
  const from = resolveMonthly(index, CALCULATOR_IPC_ID, fromDate.iso, fromDate.day);
  if (!("seriesId" in from)) return from;
  const to = resolveMonthly(index, CALCULATOR_IPC_ID, toDate.iso, toDate.day);
  if (!("seriesId" in to)) return to;
  const factor = to.value / from.value;
  const months = monthKey(to.usedDate) - monthKey(from.usedDate);
  const monthlyCompoundRate = months === 0 ? 0 : factor ** (1 / months) - 1;
  return {
    ok: true,
    amount: input.amount,
    updatedAmount: input.amount * factor,
    factor,
    totalChangePct: (factor - 1) * 100,
    monthlyCompoundRate,
    months,
    from,
    to,
    warnings: [...dateWarnings(from), ...dateWarnings(to)],
  };
}

export function convertByFx(index: SeriesIndex, input: FxInput): FxResult {
  const amountError = readAmount(input.amount);
  if (amountError) return amountError;
  if (input.currency !== "ARS" && input.currency !== "USD") return fail("invalid-amount", "currency must be ARS or USD");
  const fromDate = readDate(input.from, "from");
  if (!fromDate.ok) return fromDate;
  const toDate = readDate(input.to, "to");
  if (!toDate.ok) return toDate;
  const seriesId = marketId(input.market);
  const fromFx = resolveDaily(index, seriesId, fromDate.iso, fromDate.day);
  if (!("seriesId" in fromFx)) return fromFx;
  const toFx = resolveDaily(index, seriesId, toDate.iso, toDate.day);
  if (!("seriesId" in toFx)) return toFx;
  const fromArs = input.currency === "ARS" ? input.amount : input.amount * fromFx.value;
  const fromUsd = input.currency === "USD" ? input.amount : input.amount / fromFx.value;
  const toArs = input.currency === "ARS" ? input.amount : input.amount * toFx.value;
  const toUsd = input.currency === "USD" ? input.amount : input.amount / toFx.value;
  const purchasingPowerRatio = input.currency === "ARS" ? toUsd / fromUsd : toArs / fromArs;
  const realExchange = readRealExchange(index, fromFx, toFx);
  const warnings = [...dateWarnings(fromFx), ...dateWarnings(toFx)];
  if (!realExchange.available) warnings.push(realExchange.message);
  return {
    ok: true,
    amount: input.amount,
    currency: input.currency,
    market: input.market,
    from: { fx: fromFx, ars: fromArs, usd: fromUsd },
    to: { fx: toFx, ars: toArs, usd: toUsd },
    purchasingPowerRatio,
    purchasingPowerChangePct: (purchasingPowerRatio - 1) * 100,
    realExchange,
    warnings,
  };
}

export function calculateEconomy(index: SeriesIndex, input: CombinedInput): CombinedResult {
  const amountError = readAmount(input.amount);
  if (amountError) return amountError;
  if (input.mode === "ipc") {
    if (input.currency === "ARS") {
      const ipc = updateByIpc(index, { amount: input.amount, from: input.from, to: input.to });
      if (!ipc.ok) return ipc;
      return {
        ok: true,
        mode: "ipc",
        amount: input.amount,
        currency: input.currency,
        originArs: input.amount,
        updatedAmount: ipc.updatedAmount,
        ipc,
        fx: null,
        citations: [ipc.from, ipc.to],
        warnings: ipc.warnings,
      };
    }
    const fx = convertByFx(index, { amount: input.amount, currency: "USD", market: "official", from: input.from, to: input.to });
    if (!fx.ok) return fx;
    const ipc = updateByIpc(index, { amount: fx.from.ars, from: input.from, to: input.to });
    if (!ipc.ok) return ipc;
    return {
      ok: true,
      mode: "ipc",
      amount: input.amount,
      currency: input.currency,
      originArs: fx.from.ars,
      updatedAmount: ipc.updatedAmount,
      ipc,
      fx,
      citations: [ipc.from, ipc.to, fx.from.fx, fx.to.fx],
      warnings: [...ipc.warnings, ...fx.warnings],
    };
  }
  const market: CalculatorMarket = input.mode === "mep" ? "mep" : "official";
  const fx = convertByFx(index, { amount: input.amount, currency: input.currency, market, from: input.from, to: input.to });
  if (!fx.ok) return fx;
  return {
    ok: true,
    mode: input.mode,
    amount: input.amount,
    currency: input.currency,
    originArs: fx.from.ars,
    updatedAmount: input.currency === "ARS" ? fx.to.usd : fx.to.ars,
    ipc: null,
    fx,
    citations: [fx.from.fx, fx.to.fx],
    warnings: fx.warnings,
  };
}
