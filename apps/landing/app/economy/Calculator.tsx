// No client directive: like Dialog and Builder, this file is only imported by EconomyDashboard.tsx, which has it.
// A server component that imports it directly fails the build, because of the state below.
import { useState } from "react";
import { Calculator as CalculatorIcon, Copy } from "lucide-react";
import { calculateEconomy, isUnofficialSeries, type CalculatorCurrency, type CalculatorMode, type SeriesIndex } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import {
  CALCULATOR_COPY,
  CALCULATOR_DEFAULTS,
  calculatorCoverage,
  calculatorPresets,
  failureMessage,
  formatCalculatorResult,
  localizeWarning,
  parseCalculatorAmount,
  summarizeCalculator,
  type CalculatorInputs,
} from "./calculator-ui";
import { Dialog } from "./Dialog";
import { COPY } from "./lib";
import { FOCUS_RING } from "./shell";

const FIELD = "h-9 w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2 text-sm tabular-nums text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]";
const LABEL = "flex min-w-0 flex-col gap-1 text-[11px] text-[var(--muted-strong)]";
const PILL = `h-7 rounded-full border border-[var(--border-strong)] px-2.5 text-[11px] text-[var(--ink)] hover:bg-[var(--panel-strong)] ${FOCUS_RING}`;

/** The form and its result. It keeps no input of its own: the inputs come from above. */
export function CalculatorPanel({
  index,
  locale,
  inputs,
  onInputs,
}: {
  index: SeriesIndex;
  locale: Locale;
  inputs: CalculatorInputs;
  onInputs: (next: CalculatorInputs) => void;
}) {
  const t = CALCULATOR_COPY[locale];
  // The text that was copied. A result that changed after it is not the copied one.
  const [copied, setCopied] = useState<{ text: string; ok: boolean } | null>(null);

  const coverage = calculatorCoverage(index, inputs.mode, inputs.currency);
  // With no end date of the person's own, the calculation ends where the data ends. The calendar's today is later than
  // the last CPI month, and a result that opens with an out-of-range note is not one to trust.
  // With no data for the mode the field stays empty: it shows no date that nobody chose. The calculation still gets a
  // real date, so its answer names the missing series and not a wrong date.
  const toField = inputs.to ?? coverage?.to ?? "";
  const to = inputs.to ?? coverage?.to ?? inputs.from;
  const presets = coverage ? calculatorPresets(coverage.to) : [];
  const amount = parseCalculatorAmount(inputs.amountText);
  const result = amount == null ? null : calculateEconomy(index, { amount, currency: inputs.currency, mode: inputs.mode, from: inputs.from, to });
  const summary = result?.ok ? summarizeCalculator(result, locale) : null;
  const copyText = result?.ok ? formatCalculatorResult(result, locale) : "";
  const set = (patch: Partial<CalculatorInputs>) => onInputs({ ...inputs, ...patch });

  return (
    <div className="grid gap-3">
      <p className="text-xs leading-relaxed text-[var(--muted-strong)]">{t.lede}</p>

      <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2 sm:grid-cols-[minmax(0,1fr)_5.5rem_minmax(0,1fr)]">
        <label className={LABEL}>
          {t.amount}
          <input className={FIELD} inputMode="decimal" value={inputs.amountText} onChange={(event) => set({ amountText: event.target.value })} />
        </label>
        <label className={LABEL}>
          {t.currency}
          <select className={FIELD} value={inputs.currency} onChange={(event) => set({ currency: event.target.value as CalculatorCurrency })}>
            <option value="ARS">ARS</option>
            <option value="USD">USD</option>
          </select>
        </label>
        <label className={`${LABEL} col-span-2 sm:col-span-1`}>
          {t.mode}
          <select className={FIELD} value={inputs.mode} onChange={(event) => set({ mode: event.target.value as CalculatorMode })}>
            <option value="ipc">{t.modes.ipc}</option>
            <option value="official">{t.modes.official}</option>
            <option value="mep">{t.modes.mep}</option>
          </select>
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className={LABEL}>
          {t.from}
          <input className={FIELD} type="date" min={coverage?.from} max={coverage?.to} value={inputs.from} onChange={(event) => set({ from: event.target.value })} />
        </label>
        <label className={LABEL}>
          {t.to}
          {/* A date field reports "" while a part of it is empty. That text is kept as it is: putting the last day back would write over what the person is typing. */}
          <input className={FIELD} type="date" min={coverage?.from} max={coverage?.to} value={toField} onChange={(event) => set({ to: event.target.value })} />
        </label>
      </div>

      {presets.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((preset) => (
            <button key={preset.id} type="button" className={PILL} onClick={() => set({ from: preset.from, to: null })}>
              {t.presets[preset.id]}
            </button>
          ))}
        </div>
      ) : null}

      <div className="rounded-md border border-[var(--border)] bg-[var(--panel-strong)] p-3 text-xs text-[var(--ink)] sm:p-4">
        {/* A screen reader hears the figure, or what is wrong. It does not hear the sources again after each key. */}
        <div aria-live="polite">
          {amount == null ? <p>{t.invalidAmount}</p> : null}
          {result && !result.ok ? <p>{failureMessage(result.reason, locale)}</p> : null}
        </div>
        {result?.ok && summary ? (
          <div className="grid gap-3">
            <div aria-live="polite" aria-atomic="true">
              <p className="text-[11px] text-[var(--muted-strong)]">{summary.label}</p>
              <p className="font-serif text-3xl leading-tight tabular-nums text-[var(--ink)] [overflow-wrap:anywhere]">
                {summary.value} <span className="text-base text-[var(--muted-strong)]">{summary.unit}</span>
              </p>
              <p className="mt-0.5 text-[11px] tabular-nums text-[var(--muted-strong)]">{summary.caption}</p>
            </div>
            {summary.stats.length > 0 ? (
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 border-t border-[var(--border)] pt-3 sm:grid-cols-3">
                {summary.stats.map((stat) => (
                  <div key={stat.label}>
                    <dt className="text-[11px] text-[var(--muted-strong)]">{stat.label}</dt>
                    <dd className="text-sm tabular-nums">{stat.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {result.warnings.length > 0 ? (
              <ul className="grid gap-1 text-[11px] leading-relaxed text-[var(--muted-strong)]">
                {result.warnings.map((warning) => (
                  <li key={warning}>{localizeWarning(warning, locale)}</li>
                ))}
              </ul>
            ) : null}
            <details className="text-[11px] text-[var(--muted-strong)]">
              <summary className={`w-fit cursor-pointer rounded ${FOCUS_RING}`}>
                {t.citations} ({result.citations.length})
              </summary>
              <ul className="mt-1.5 grid gap-1 leading-relaxed">
                {result.citations.map((citation) => {
                  const meta = index.get(citation.seriesId);
                  return (
                    <li key={`${citation.seriesId}-${citation.requestedDate}-${citation.usedDate}`} className="[overflow-wrap:anywhere]">
                      {citation.title} · {citation.source}
                      {meta && isUnofficialSeries(meta) ? ` · ${t.unofficial}` : ""}
                      {citation.adjusted || citation.outOfRange ? ` · ${t.requested} ${citation.requestedDate}, ${t.used} ${citation.usedDate}` : ` · ${citation.usedDate}`}
                      {" · "}
                      <span className="font-mono text-[10px]">{citation.seriesId}</span>
                    </li>
                  );
                })}
              </ul>
            </details>
            <div>
              <button
                type="button"
                className={`inline-flex h-8 items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--page)] ${FOCUS_RING}`}
                onClick={() => {
                  void navigator.clipboard.writeText(copyText).then(
                    () => setCopied({ text: copyText, ok: true }),
                    () => setCopied({ text: copyText, ok: false }),
                  );
                }}
              >
                <Copy className="h-3.5 w-3.5" />
                {copied?.text !== copyText ? t.copy : copied.ok ? t.copied : t.copyFailed}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** A button among the panel's own, and the calculator in a dialog. Until a person asks for it, it takes no room on the page. */
export function CalculatorTool({ index, locale, className }: { index: SeriesIndex; locale: Locale; className: string }) {
  const t = CALCULATOR_COPY[locale];
  const [open, setOpen] = useState(false);
  const [inputs, setInputs] = useState<CalculatorInputs>(CALCULATOR_DEFAULTS);

  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <CalculatorIcon className="h-3.5 w-3.5" />
        {t.open}
      </button>
      {open ? (
        <Dialog title={t.title} closeLabel={COPY[locale].close} onClose={() => setOpen(false)} wide>
          <CalculatorPanel index={index} locale={locale} inputs={inputs} onInputs={setInputs} />
        </Dialog>
      ) : null}
    </>
  );
}
