import {
  CALCULATOR_IPC_ID,
  CALCULATOR_MEP_FX_ID,
  CALCULATOR_OFFICIAL_FX_ID,
  dayNumber,
  isoDay,
  type CalculatorCurrency,
  type CalculatorMode,
  type CombinedSuccess,
  type SeriesCitation,
  type SeriesIndex,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { formatDay } from "./lib";

export type CalculatorPresetId = "year" | "jan2024" | "dec2023";

export interface CalculatorPreset {
  id: CalculatorPresetId;
  from: string;
  to: string;
}

/** What the person typed. It lives above the dialog, so a close and a reopen keep it. */
export interface CalculatorInputs {
  amountText: string;
  currency: CalculatorCurrency;
  mode: CalculatorMode;
  from: string;
  /** Null is the last day that the series of the mode have: the start, and a preset. Text is what the person typed in the field, and can be "". */
  to: string | null;
}

export const CALCULATOR_DEFAULTS: CalculatorInputs = { amountText: "1000", currency: "ARS", mode: "ipc", from: "2023-12-01", to: null };

const es = {
  open: "Calculadora",
  title: "Calculadora de inflación y tipo de cambio",
  lede: "Actualizá un monto con el IPC nacional o convertilo al dólar oficial o MEP. Cada resultado cita la serie, la fuente y las fechas usadas.",
  amount: "Monto",
  currency: "Moneda",
  mode: "Modo",
  from: "Fecha origen",
  to: "Fecha destino",
  modes: {
    ipc: "IPC",
    official: "Dólar oficial",
    mep: "Dólar MEP",
  },
  presets: {
    year: "Hace 1 año",
    jan2024: "Ene 2024",
    dec2023: "Dic 2023",
  },
  copy: "Copiar resultado",
  copied: "Resultado copiado",
  copyFailed: "No se pudo copiar",
  invalidAmount: "Ingresá un monto mayor que cero.",
  invalidDate: "Usá fechas reales en formato AAAA-MM-DD.",
  missingSeries: "Falta una serie del panel para este cálculo.",
  invalidValue: "La serie no tiene un valor usable cerca de esa fecha.",
  updatedAmount: "Monto actualizado",
  factor: "Factor acumulado",
  totalChange: "Variación total",
  monthlyRate: "Tasa mensual promedio compuesta",
  usdAtOrigin: "USD en origen",
  usdAtDest: "USD en destino",
  arsAtOrigin: "ARS en origen",
  arsAtDest: "ARS en destino",
  purchasingPower: "Poder adquisitivo relativo",
  realFx: "Tipo de cambio real bilateral",
  citations: "Series usadas",
  unofficial: "No oficial",
  requested: "pedida",
  used: "usada",
  missingUsCpi: "El panel no tiene una serie de IPC de EE.UU.; el tipo de cambio real bilateral no se calcula.",
  missingIpcForRer: "Falta el IPC nacional para el tipo de cambio real bilateral.",
  usCpiOutOfRange: "El IPC de EE.UU. no cubre alguna de las fechas usadas.",
  rerUnavailable: "El tipo de cambio real bilateral no se pudo calcular con las series disponibles.",
  outOfRange: "La fecha pedida queda fuera del rango publicado.",
};

const en: typeof es = {
  open: "Calculator",
  title: "Inflation and exchange-rate calculator",
  lede: "Update an amount with the national CPI, or convert it at the official or MEP dollar. Each result cites the series, the source and the dates used.",
  amount: "Amount",
  currency: "Currency",
  mode: "Mode",
  from: "Start date",
  to: "End date",
  modes: {
    ipc: "CPI",
    official: "Official dollar",
    mep: "MEP dollar",
  },
  presets: {
    year: "1 year ago",
    jan2024: "Jan 2024",
    dec2023: "Dec 2023",
  },
  copy: "Copy result",
  copied: "Result copied",
  copyFailed: "Could not copy",
  invalidAmount: "Enter an amount greater than zero.",
  invalidDate: "Use real dates in YYYY-MM-DD format.",
  missingSeries: "A panel series needed for this calculation is missing.",
  invalidValue: "The series has no usable value near that date.",
  updatedAmount: "Updated amount",
  factor: "Cumulative factor",
  totalChange: "Total change",
  monthlyRate: "Average compound monthly rate",
  usdAtOrigin: "USD at start",
  usdAtDest: "USD at end",
  arsAtOrigin: "ARS at start",
  arsAtDest: "ARS at end",
  purchasingPower: "Relative purchasing power",
  realFx: "Bilateral real exchange rate",
  citations: "Series used",
  unofficial: "Unofficial",
  requested: "requested",
  used: "used",
  missingUsCpi: "The panel has no US CPI series, so the bilateral real exchange rate is not calculated.",
  missingIpcForRer: "The national CPI is missing, so the bilateral real exchange rate is not calculated.",
  usCpiOutOfRange: "The US CPI does not cover one of the dates used.",
  rerUnavailable: "The bilateral real exchange rate could not be calculated from the available series.",
  outOfRange: "The requested date is outside the published range.",
};

export const CALCULATOR_COPY: Record<Locale, typeof es> = { es, en };

function shiftMonths(iso: string, months: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

/** Each preset ends on `last`: the last day the calculation has data for. */
export function calculatorPresets(last: string): CalculatorPreset[] {
  return [
    { id: "year", from: shiftMonths(last, -12), to: last },
    { id: "jan2024", from: "2024-01-01", to: last },
    { id: "dec2023", from: "2023-12-01", to: last },
  ];
}

/** The series a calculation reads. An amount in dollars is put in pesos at the official rate before the CPI updates it. */
export function calculatorSeriesIds(mode: CalculatorMode, currency: CalculatorCurrency): string[] {
  if (mode === "mep") return [CALCULATOR_MEP_FX_ID];
  if (mode === "official") return [CALCULATOR_OFFICIAL_FX_ID];
  return currency === "USD" ? [CALCULATOR_IPC_ID, CALCULATOR_OFFICIAL_FX_ID] : [CALCULATOR_IPC_ID];
}

/** The days that every series of the calculation has. Null when one of them has no data. */
export function calculatorCoverage(index: SeriesIndex, mode: CalculatorMode, currency: CalculatorCurrency): { from: string; to: string } | null {
  let from = Number.NEGATIVE_INFINITY;
  let to = Number.POSITIVE_INFINITY;
  for (const id of calculatorSeriesIds(mode, currency)) {
    const bounds = index.bounds(id);
    if (!bounds) return null;
    from = Math.max(from, bounds.from);
    to = Math.min(to, bounds.to);
  }
  return from <= to ? { from: isoDay(from), to: isoDay(to) } : null;
}

export function parseCalculatorAmount(raw: string): number | null {
  const text = raw.trim().replace(/\s/g, "");
  if (!text) return null;
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  let normalized = text;
  if (lastComma >= 0 && lastDot >= 0) {
    normalized = lastComma > lastDot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  } else if (lastComma >= 0) {
    const decimals = text.length - lastComma - 1;
    normalized = decimals > 0 && decimals !== 3 ? text.replace(",", ".") : text.replace(/,/g, "");
  } else if (lastDot >= 0) {
    const decimals = text.length - lastDot - 1;
    if (decimals === 3 && /^\d{1,3}(\.\d{3})+$/.test(text)) normalized = text.replace(/\./g, "");
  }
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

function tag(locale: Locale): string {
  return locale === "es" ? "es-AR" : "en-US";
}

function num(value: number, locale: Locale, digits = 2): string {
  return new Intl.NumberFormat(tag(locale), { maximumFractionDigits: digits, minimumFractionDigits: Math.min(digits, 2) }).format(value);
}

function pct(value: number, locale: Locale): string {
  return `${num(value, locale, 2)}%`;
}

function citeLine(point: SeriesCitation, locale: Locale): string {
  const t = CALCULATOR_COPY[locale];
  const adjusted = point.adjusted || point.outOfRange ? ` (${t.requested} ${point.requestedDate}, ${t.used} ${point.usedDate})` : ` (${point.usedDate})`;
  return `${point.seriesId} · ${point.title} · ${point.source}${adjusted} · ${num(point.value, locale, 4)}`;
}

export function failureMessage(reason: string, locale: Locale): string {
  const t = CALCULATOR_COPY[locale];
  if (reason === "invalid-amount") return t.invalidAmount;
  if (reason === "invalid-date") return t.invalidDate;
  if (reason === "missing-series") return t.missingSeries;
  return t.invalidValue;
}

export function localizeWarning(warning: string, locale: Locale): string {
  const t = CALCULATOR_COPY[locale];
  if (warning.includes("IPC de EE.UU.") && warning.includes("no se calcula")) return t.missingUsCpi;
  if (warning.includes("Falta el IPC nacional")) return t.missingIpcForRer;
  if (warning.includes("no cubre alguna de las fechas")) return t.usCpiOutOfRange;
  if (warning.includes("no se pudo calcular")) return t.rerUnavailable;
  const snap = warning.match(/^(.+): se pidió (.+) y se usó (.+)\.(.*)$/);
  if (!snap) return warning;
  const range = snap[4]?.includes("fuera del rango") ? ` ${t.outOfRange}` : "";
  if (locale === "es") return warning;
  return `${snap[1]}: requested ${snap[2]}, used ${snap[3]}.${range}`;
}

export function localizeRealExchangeMessage(message: string, locale: Locale): string {
  return localizeWarning(message, locale);
}

export interface CalculatorSummary {
  /** What the large figure is. */
  label: string;
  value: string;
  unit: CalculatorCurrency;
  /** The amount that went in, and the two dates the series gave a value for. */
  caption: string;
  stats: { label: string; value: string }[];
}

function signedPct(value: number, locale: Locale): string {
  return `${value > 0 ? "+" : ""}${pct(value, locale)}`;
}

function dayText(iso: string, locale: Locale, monthly: boolean): string {
  return formatDay(dayNumber(iso), locale, monthly ? "M" : "D");
}

/** One figure to read first, and the few that explain it. The sources and the notes are not part of it. */
export function summarizeCalculator(result: CombinedSuccess, locale: Locale): CalculatorSummary {
  const t = CALCULATOR_COPY[locale];
  const entered = `${num(result.amount, locale, 2)} ${result.currency}`;
  const { ipc, fx } = result;
  if (ipc) {
    const stats = [
      { label: t.totalChange, value: signedPct(ipc.totalChangePct, locale) },
      { label: t.monthlyRate, value: pct(ipc.monthlyCompoundRate * 100, locale) },
      { label: t.factor, value: num(ipc.factor, locale, 4) },
    ];
    if (fx) stats.unshift({ label: t.arsAtOrigin, value: `${num(result.originArs, locale, 2)} ARS` });
    return {
      label: t.updatedAmount,
      value: num(ipc.updatedAmount, locale, 2),
      unit: "ARS",
      caption: `${entered} · ${dayText(ipc.from.usedDate, locale, true)} → ${dayText(ipc.to.usedDate, locale, true)}`,
      stats,
    };
  }
  if (!fx) return { label: t.updatedAmount, value: num(result.updatedAmount, locale, 2), unit: result.currency, caption: entered, stats: [] };
  const toDollars = result.currency === "ARS";
  const stats = [
    toDollars
      ? { label: t.usdAtOrigin, value: `${num(fx.from.usd, locale, 2)} USD` }
      : { label: t.arsAtOrigin, value: `${num(fx.from.ars, locale, 2)} ARS` },
    { label: t.purchasingPower, value: signedPct(fx.purchasingPowerChangePct, locale) },
  ];
  if (fx.realExchange.available) stats.push({ label: t.realFx, value: signedPct(fx.realExchange.changePct, locale) });
  return {
    label: toDollars ? t.usdAtDest : t.arsAtDest,
    value: num(toDollars ? fx.to.usd : fx.to.ars, locale, 2),
    unit: toDollars ? "USD" : "ARS",
    caption: `${entered} · ${dayText(fx.from.fx.usedDate, locale, false)} → ${dayText(fx.to.fx.usedDate, locale, false)}`,
    stats,
  };
}

export function formatCalculatorResult(result: CombinedSuccess, locale: Locale): string {
  const t = CALCULATOR_COPY[locale];
  const lines = [t.title];
  if (result.ipc) {
    lines.push(`${t.updatedAmount}: ${num(result.ipc.updatedAmount, locale, 2)} ARS`);
    lines.push(`${t.factor}: ${num(result.ipc.factor, locale, 6)}`);
    lines.push(`${t.totalChange}: ${pct(result.ipc.totalChangePct, locale)}`);
    lines.push(`${t.monthlyRate}: ${pct(result.ipc.monthlyCompoundRate * 100, locale)}`);
  }
  if (result.fx) {
    lines.push(`${t.usdAtOrigin}: ${num(result.fx.from.usd, locale, 2)}`);
    lines.push(`${t.usdAtDest}: ${num(result.fx.to.usd, locale, 2)}`);
    lines.push(`${t.arsAtOrigin}: ${num(result.fx.from.ars, locale, 2)}`);
    lines.push(`${t.arsAtDest}: ${num(result.fx.to.ars, locale, 2)}`);
    lines.push(`${t.purchasingPower}: ${pct(result.fx.purchasingPowerChangePct, locale)}`);
    if (result.fx.realExchange.available) {
      lines.push(`${t.realFx}: ${num(result.fx.realExchange.from, locale, 6)} → ${num(result.fx.realExchange.to, locale, 6)} (${pct(result.fx.realExchange.changePct, locale)})`);
    } else {
      lines.push(localizeRealExchangeMessage(result.fx.realExchange.message, locale));
    }
  }
  lines.push(t.citations);
  for (const citation of result.citations) lines.push(citeLine(citation, locale));
  for (const warning of result.warnings) lines.push(localizeWarning(warning, locale));
  return lines.join("\n");
}
