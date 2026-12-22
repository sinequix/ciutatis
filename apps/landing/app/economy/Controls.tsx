import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { WIDGET_PERIODS, dayNumber, widgetRange, type LineStyle, type WidgetPeriod, type WidgetSpec } from "@ciutatis/economy";
import { LineSwatch } from "./Chart";
import { formatDay, type PanelContext } from "./lib";

/** A field that commits on Enter or on leaving it, so each keystroke is not an undo step. */
export function CommitInput({ value, type, label, onCommit, min, max }: { value: string; type: "number" | "date"; label: string; onCommit: (value: string) => void; min?: string; max?: string }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <label className="flex flex-col gap-1 text-[11px] text-[var(--muted-strong)]">
      {label}
      <input
        type={type}
        value={draft}
        min={min}
        max={max}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => draft !== value && onCommit(draft)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        className="h-8 w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2 text-xs tabular-nums text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
      />
    </label>
  );
}

export interface PillOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

/** One choice among a few, in a row. The outline slides to the one that is picked. */
export function Pills<T extends string>({ label, options, value, onPick }: { label: string; options: Array<PillOption<T>>; value: T | null; onPick: (value: T) => void }) {
  const id = useId();
  const still = useReducedMotion();
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-wrap items-center gap-x-0.5 gap-y-1">
      <span className="mr-1 text-[11px] text-[var(--muted)]">{label}</span>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            title={option.hint}
            onClick={() => onPick(option.value)}
            className={`relative h-6 whitespace-nowrap rounded-full px-2 text-[11px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              active ? "font-semibold text-[var(--ink)]" : "text-[var(--muted-strong)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
            }`}
          >
            {active ? (
              <motion.span
                layoutId={id}
                layoutDependency={value}
                aria-hidden="true"
                className="absolute inset-0 rounded-full border border-[var(--ink)]"
                transition={still ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 40 }}
              />
            ) : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

type PeriodPick = "panel" | (typeof WIDGET_PERIODS)[number] | "dates";

/**
 * The dates one chart draws: the panel's, a length that ends with the panel's
 * range, or two dates of its own. `dates` leaves the last choice out.
 */
export function PeriodPills({ period, onPick, context, dates = true }: { period: WidgetPeriod | undefined; onPick: (period: WidgetPeriod | undefined) => void; context: PanelContext; dates?: boolean }) {
  const { t, extent } = context;
  const own = period != null && typeof period !== "string";
  const [open, setOpen] = useState(false);
  const range = widgetRange(period, context.range);
  const value: PeriodPick | null = open || own ? (dates ? "dates" : null) : typeof period === "string" ? period : "panel";
  const isDate = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text);
  const options: Array<PillOption<PeriodPick>> = [
    { value: "panel", label: t.chart.panelRange, hint: t.chart.panelRangeHint },
    ...WIDGET_PERIODS.map((item) => ({ value: item, label: t.chart.periods[item] })),
    ...(dates ? [{ value: "dates" as const, label: t.chart.dates }] : []),
  ];
  return (
    <div className="min-w-0">
      <Pills
        label={t.chart.range}
        options={options}
        value={value}
        onPick={(next) => {
          // The dates open on what is drawn now. Nothing changes until one of them does.
          setOpen(next === "dates");
          if (next !== "dates") onPick(next === "panel" ? undefined : next);
        }}
      />
      {dates && (open || own) ? (
        <div className="mt-1.5 grid max-w-xs grid-cols-2 gap-2">
          <CommitInput type="date" label={t.from} value={range.from} min={extent.from} max={range.to} onCommit={(from) => isDate(from) && onPick({ from, to: range.to })} />
          <CommitInput type="date" label={t.to} value={range.to} min={range.from} max={extent.to} onCommit={(to) => isDate(to) && onPick({ from: range.from, to })} />
        </div>
      ) : null}
    </div>
  );
}

/** Says that a chart does not follow the panel's range, and goes back to it. */
export function OwnRange({ widget, context, readOnly = false }: { widget: WidgetSpec; context: PanelContext; readOnly?: boolean }) {
  const { t, locale, dispatch } = context;
  const { period } = widget;
  if (widget.kind !== "chart" || !period) return null;
  const range = widgetRange(period, context.range);
  if (range.from === context.range.from && range.to === context.range.to) return null;
  const from = formatDay(dayNumber(range.from), locale);
  const to = formatDay(dayNumber(range.to), locale);
  return (
    <p className="mb-1 flex w-fit max-w-full items-center gap-1 rounded-full border border-[var(--border-strong)] py-0.5 pl-2 pr-1 text-[11px] text-[var(--muted-strong)]" title={t.chart.ownRangeHint(from, to)}>
      <span className="truncate pr-1">
        {t.chart.ownRange}: {typeof period === "string" ? t.chart.periods[period] : `${from} – ${to}`}
      </span>
      {readOnly ? null : (
        <button
          type="button"
          aria-label={t.chart.panelRangeHint}
          title={t.chart.panelRangeHint}
          onClick={() => dispatch({ type: "updateWidget", id: widget.id, patch: { period: undefined } })}
          className="grid h-4 w-4 shrink-0 place-items-center rounded-full text-[var(--muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </p>
  );
}

export interface LegendItem {
  key: string;
  label: string;
  color: string;
  /** How its line is drawn. Absent for a series that is not a line. */
  style?: LineStyle;
}

/** What is left on after a click. Hiding the last one shows them all again, so a chart is never empty by accident. */
function nextHidden(keys: string[], hidden: ReadonlySet<string>, key: string, alone: boolean): ReadonlySet<string> {
  const others = keys.filter((item) => item !== key);
  if (alone) return !hidden.has(key) && others.every((item) => hidden.has(item)) ? new Set() : new Set(others);
  const next = new Set(hidden);
  if (!next.delete(key)) next.add(key);
  return keys.every((item) => next.has(item)) ? new Set() : next;
}

/** The names of what a chart draws. A click hides one or shows it; a double click, or Shift and a click, leaves it alone. */
export function Legend({ items, hidden, onChange, context }: { items: LegendItem[]; hidden: ReadonlySet<string>; onChange: (hidden: ReadonlySet<string>) => void; context: PanelContext }) {
  const { t } = context;
  // What was off before the first click of a double one, which already hid or showed the series.
  const before = useRef(hidden);
  if (items.length < 2) return null;
  const keys = items.map((item) => item.key);
  return (
    <ul aria-label={t.chart.legend} className="-ml-1 mb-1 flex flex-wrap gap-x-1.5 gap-y-0.5 text-[11px] text-[var(--muted-strong)]">
      {items.map((item) => {
        const off = hidden.has(item.key);
        return (
          <li key={item.key} className="min-w-0 max-w-full">
            <button
              type="button"
              aria-pressed={!off}
              title={`${item.label}. ${t.chart.legendHint}`}
              onClick={(event) => {
                if (event.detail > 1) return;
                before.current = hidden;
                onChange(nextHidden(keys, hidden, item.key, event.shiftKey));
              }}
              onDoubleClick={(event) => !event.shiftKey && onChange(nextHidden(keys, before.current, item.key, true))}
              className={`flex max-w-full select-none items-center gap-1.5 rounded px-1 py-0.5 transition-opacity hover:bg-[var(--panel-strong)] hover:text-[var(--ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${off ? "opacity-50" : ""}`}
            >
              {item.style ? <LineSwatch color={item.color} style={item.style} /> : <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: item.color }} />}
              <span className={`truncate ${off ? "line-through" : ""}`}>{item.label}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
