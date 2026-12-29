"use client";

import { useMemo, useState } from "react";
import { Copy } from "lucide-react";
import {
  calculateEconomy,
  isUnofficialSeries,
  type CalculatorCurrency,
  type CalculatorMode,
  type SeriesIndex,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import {
  CALCULATOR_COPY,
  calculatorPresets,
  failureMessage,
  formatCalculatorResult,
  localizeRealExchangeMessage,
  localizeWarning,
  parseCalculatorAmount,
} from "./calculator-ui";
import { formatNumber } from "./lib";
import { FOCUS_RING } from "./shell";

const FIELD = "h-8 w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2 text-xs tabular-nums text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]";
const LABEL = "flex flex-col gap-1 text-[11px] text-[var(--muted-strong)]";
const PILL = `h-7 rounded-full border px-2.5 text-[11px] ${FOCUS_RING}`;

export function Calculator({ index, locale, today }: { index: SeriesIndex; locale: Locale; today: string }) {
  const t = CALCULATOR_COPY[locale];
  const presets = useMemo(() => calculatorPresets(today), [today]);
  const [amountText, setAmountText] = useState("1000");
  const [currency, setCurrency] = useState<CalculatorCurrency>("ARS");
  const [mode, setMode] = useState<CalculatorMode>("ipc");
  const [from, setFrom] = useState("2023-12-01");
  const [to, setTo] = useState(today);
  const [copied, setCopied] = useState<"" | "ok" | "failed">("");

  const amount = parseCalculatorAmount(amountText);
  const result = amount == null ? null : calculateEconomy(index, { amount, currency, mode, from, to });
  const copyText = result?.ok ? formatCalculatorResult(result, locale) : "";

  return (
    <section className="mb-4 rounded-md border border-[var(--border-strong)] bg-[var(--panel)] p-3 sm:p-4" aria-labelledby="economy-calculator-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="economy-calculator-title" className="font-serif text-lg text-[var(--ink)]">
          {t.title}
        </h2>
        <p className="max-w-3xl text-xs leading-relaxed text-[var(--muted-strong)]">{t.lede}</p>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <label className={LABEL}>
          {t.amount}
          <input className={FIELD} inputMode="decimal" value={amountText} onChange={(event) => setAmountText(event.target.value)} />
        </label>
        <label className={LABEL}>
          {t.currency}
          <select className={FIELD} value={currency} onChange={(event) => setCurrency(event.target.value as CalculatorCurrency)}>
            <option value="ARS">ARS</option>
            <option value="USD">USD</option>
          </select>
        </label>
        <label className={LABEL}>
          {t.mode}
          <select className={FIELD} value={mode} onChange={(event) => setMode(event.target.value as CalculatorMode)}>
            <option value="ipc">{t.modes.ipc}</option>
            <option value="official">{t.modes.official}</option>
            <option value="mep">{t.modes.mep}</option>
          </select>
        </label>
        <label className={LABEL}>
          {t.from}
          <input className={FIELD} type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label className={LABEL}>
          {t.to}
          <input className={FIELD} type="date" value={to} onChange={(event) => setTo(event.target.value)} />
        </label>
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {presets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`${PILL} border-[var(--border-strong)] text-[var(--ink)] hover:bg-[var(--panel-strong)]`}
            onClick={() => {
              setFrom(preset.from);
              setTo(preset.to);
            }}
          >
            {t.presets[preset.id]}
          </button>
        ))}
      </div>

      <div className="mt-3 rounded border border-[var(--border)] bg-[var(--panel-strong)] p-3 text-xs text-[var(--ink)]">
        {amount == null ? <p>{t.invalidAmount}</p> : null}
        {result && !result.ok ? <p>{failureMessage(result.reason, locale)}</p> : null}
        {result?.ok ? (
          <div className="grid gap-2">
            {result.ipc ? (
              <dl className="grid gap-1 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="text-[11px] text-[var(--muted)]">{t.updatedAmount}</dt>
                  <dd className="tabular-nums">{formatNumber(result.ipc.updatedAmount, locale, 2)} ARS</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[var(--muted)]">{t.factor}</dt>
                  <dd className="tabular-nums">{formatNumber(result.ipc.factor, locale, 6)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[var(--muted)]">{t.totalChange}</dt>
                  <dd className="tabular-nums">{formatNumber(result.ipc.totalChangePct, locale, 2)}%</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[var(--muted)]">{t.monthlyRate}</dt>
                  <dd className="tabular-nums">{formatNumber(result.ipc.monthlyCompoundRate * 100, locale, 2)}%</dd>
                </div>
              </dl>
            ) : null}
            {result.fx ? (
              <dl className="grid gap-1 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <dt className="text-[11px] text-[var(--muted)]">{t.usdAtOrigin}</dt>
                  <dd className="tabular-nums">{formatNumber(result.fx.from.usd, locale, 2)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[var(--muted)]">{t.usdAtDest}</dt>
                  <dd className="tabular-nums">{formatNumber(result.fx.to.usd, locale, 2)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[var(--muted)]">{t.arsAtOrigin}</dt>
                  <dd className="tabular-nums">{formatNumber(result.fx.from.ars, locale, 2)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[var(--muted)]">{t.arsAtDest}</dt>
                  <dd className="tabular-nums">{formatNumber(result.fx.to.ars, locale, 2)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[var(--muted)]">{t.purchasingPower}</dt>
                  <dd className="tabular-nums">{formatNumber(result.fx.purchasingPowerChangePct, locale, 2)}%</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-[var(--muted)]">{t.realFx}</dt>
                  <dd>{result.fx.realExchange.available ? `${formatNumber(result.fx.realExchange.changePct, locale, 2)}%` : localizeRealExchangeMessage(result.fx.realExchange.message, locale)}</dd>
                </div>
              </dl>
            ) : null}
            <ul className="grid gap-1 text-[11px] text-[var(--muted-strong)]">
              {result.citations.map((citation) => {
                const meta = index.get(citation.seriesId);
                return (
                  <li key={`${citation.seriesId}-${citation.requestedDate}-${citation.usedDate}`}>
                    {citation.seriesId} · {citation.title} · {citation.source}
                    {meta && isUnofficialSeries(meta) ? ` · ${t.unofficial}` : ""}
                    {citation.adjusted || citation.outOfRange ? ` · ${t.requested} ${citation.requestedDate}, ${t.used} ${citation.usedDate}` : ` · ${citation.usedDate}`}
                  </li>
                );
              })}
            </ul>
            {result.warnings.length > 0 ? (
              <ul className="grid gap-1 text-[11px] text-[var(--muted-strong)]">
                {result.warnings.map((warning) => (
                  <li key={warning}>{localizeWarning(warning, locale)}</li>
                ))}
              </ul>
            ) : null}
            <div>
              <button
                type="button"
                className={`inline-flex h-8 items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--panel-strong)] ${FOCUS_RING}`}
                onClick={() => {
                  void navigator.clipboard.writeText(copyText).then(
                    () => setCopied("ok"),
                    () => setCopied("failed"),
                  );
                }}
              >
                <Copy className="h-3.5 w-3.5" />
                {copied === "ok" ? t.copied : copied === "failed" ? t.copyFailed : t.copy}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
