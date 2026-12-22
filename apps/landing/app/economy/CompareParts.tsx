import { useEffect, useMemo, useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { changesOf, comparePoints, compareStretches, type ChangeKind, type CompareChange, type CompareStretch } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { PointBadge, fillOf, letterOf } from "./ComparePoints";
import { COMPARE_COPY, type CompareCopy } from "./compare-copy";
import { dayNumber, formatCompact as intlCompact, formatDay, formatNumber as intlNumber, formatSigned, type PanelContext } from "./lib";
import { FOCUS_RING } from "./shell";

/**
 * What every card of a comparison is made of. A point is always its letter
 * and its colour, the text is always in the ink of the page, and a bar never
 * says something the text beside it does not.
 */

/** `Intl` writes a hyphen and a change a minus sign. Here a value goes beside its change, so both have the sign: every comparative body takes its figures from these two. */
const withMinus = (text: string) => text.replace(/^-/, "−");
export const formatNumber = (value: number, locale: Locale, digits?: number): string => withMinus(intlNumber(value, locale, digits));
export const formatCompact = (value: number, locale: Locale): string => withMinus(intlCompact(value, locale));

/** Marks move to their new value, and grow from their base when they first appear. Nothing moves with reduced motion. */
export const GLIDE = "transition-[left,width,background-color,scale,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";

/**
 * How text comes in: it slides a few pixels and is never faded. A transition
 * stops where it is while the page is not being painted, and text that is
 * half way to its place is still read, while text half way to its colour is not.
 */
export const ENTER = "motion-safe:transition-[translate] motion-safe:duration-300 motion-safe:ease-out starting:-translate-y-1";

export interface Comparing {
  points: string[];
  c: CompareCopy;
  locale: Locale;
  context: PanelContext;
}

export function useComparing(context: PanelContext): Comparing {
  const points = useMemo(() => comparePoints(context.compare), [context.compare]);
  return { points, c: COMPARE_COPY[context.locale], locale: context.locale, context };
}

/** Data read outside the snapshot. What was shown stays while the next reading arrives, so a drag does not blink. */
export function useLoaded<T>(run: () => Promise<T>, key: string): { data: T | null; error: string } {
  const [state, setState] = useState<{ data: T | null; error: string }>({ data: null, error: "" });
  useEffect(() => {
    let cancelled = false;
    run().then(
      (data) => {
        if (!cancelled) setState({ data, error: "" });
      },
      (error: unknown) => {
        if (!cancelled) setState({ data: null, error: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` holds what `run` reads.
  }, [key]);
  return state;
}

export function Loading() {
  return <div className="h-32 animate-pulse rounded bg-[var(--panel-strong)] motion-reduce:animate-none" />;
}

export function Notes({ items }: { items: Array<string | false | null | undefined> }) {
  const shown = items.filter((item): item is string => Boolean(item));
  if (shown.length === 0) return null;
  return (
    <div className="mt-2 space-y-0.5 text-[11px] leading-snug text-[var(--muted)]">
      {[...new Set(shown)].map((note) => (
        <p key={note}>{note}</p>
      ))}
    </div>
  );
}

/** Two readings of the same card. */
export function Switch<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ id: T; name: string }>; onChange: (value: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded border border-[var(--border)] p-0.5">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === value}
          onClick={() => onChange(option.id)}
          className={`min-h-6 rounded-sm px-2 pointer-coarse:min-h-10 pointer-coarse:px-3 text-[11px] font-medium transition-colors ${FOCUS_RING} ${
            option.id === value ? "bg-[var(--ink)] text-white" : "text-[var(--muted-strong)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
          }`}
        >
          {option.name}
        </button>
      ))}
    </div>
  );
}

// ── Points and stretches ───────────────────────────────────────────────────

/** The key of the card: which letter is which date. */
export function PointKey({ comparing: { points, locale, c } }: { comparing: Comparing }) {
  return (
    <ul aria-label={c.points} className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] tabular-nums text-[var(--muted-strong)]">
      {points.map((date, at) => (
        <li key={letterOf(at)} className="flex items-center gap-1.5">
          <PointBadge at={at} />
          {formatDay(dayNumber(date), locale)}
        </li>
      ))}
    </ul>
  );
}

/** A stretch takes the colour of the point it ends at. The one before A is no point's, so it is grey. */
export const stretchFill = (stretch: Pick<CompareStretch, "start" | "end">): string => (stretch.start < 0 ? "var(--muted)" : fillOf(stretch.end));

export function useStretches({ points }: Comparing): CompareStretch[] {
  const key = points.join();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` holds every date.
  return useMemo(() => compareStretches(points), [key]);
}

export function StretchBadge({ stretch, c }: { stretch: Pick<CompareStretch, "start" | "end">; c: CompareCopy }) {
  if (stretch.start < 0) return <span className="font-semibold text-[var(--ink)]">{c.prior}</span>;
  return (
    <span className="inline-flex items-center gap-1" role="img" aria-label={c.stretch(letterOf(stretch.start), letterOf(stretch.end))}>
      <PointBadge at={stretch.start} />
      <span aria-hidden="true" className="text-[var(--muted)]">
        →
      </span>
      <PointBadge at={stretch.end} />
    </span>
  );
}

export function StretchHead({ stretch, comparing: { c, locale } }: { stretch: CompareStretch; comparing: Comparing }) {
  return (
    <span className="block">
      <StretchBadge stretch={stretch} c={c} />
      <span className="mt-0.5 block whitespace-nowrap font-normal tabular-nums text-[var(--muted-strong)]">
        {formatDay(dayNumber(stretch.from), locale)} – {formatDay(dayNumber(stretch.to), locale)}
      </span>
      <span className="block font-normal tabular-nums text-[var(--muted)]">{c.months(formatNumber(stretch.months, locale, 1))}</span>
    </span>
  );
}

export function PointHead({ at, date, locale }: { at: number; date: string; locale: Locale }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
      <PointBadge at={at} />
      {formatDay(dayNumber(date), locale)}
    </span>
  );
}

// ── Changes ────────────────────────────────────────────────────────────────

export interface ChangeUnit {
  /** After an absolute change: " p.p." for a percentage, nothing for the rest. */
  suffix: string;
  /** Decimals of an absolute change. */
  digits?: number;
}

const amountText = (value: number, { suffix, digits = 2 }: ChangeUnit, locale: Locale): string => `${formatSigned(value, locale, digits)}${suffix}`;

export function changeText(change: CompareChange, unit: ChangeUnit, locale: Locale, c: CompareCopy): string {
  if (change.status === "missing") return c.missingChange;
  if (change.status === "same") return c.same;
  if (change.percent != null) return `${formatSigned(change.percent, locale, 1)}%`;
  return amountText(change.absolute ?? 0, unit, locale);
}

function changeHint(change: CompareChange, unit: ChangeUnit, locale: Locale, c: CompareCopy): string | undefined {
  if (change.status === "same") return c.sameHint;
  if (change.status === "missing") return undefined;
  if (change.percent != null) return amountText(change.absolute ?? 0, unit, locale);
  return change.noPercent ? c.noPercent[change.noPercent] : undefined;
}

/** A change in words and an arrow. The arrow says up or down and nothing about good or bad. */
export function Change({ change, unit, comparing: { c, locale }, annual = false }: { change: CompareChange; unit: ChangeUnit; comparing: Comparing; annual?: boolean }) {
  const moved = change.status === "ok";
  const sign = Math.sign(change.absolute ?? 0);
  return (
    <span className={`tabular-nums ${moved ? "text-[var(--muted-strong)]" : "text-[var(--muted)]"}`} title={changeHint(change, unit, locale, c)}>
      {moved ? (
        <span aria-hidden="true" className="mr-0.5 text-[8px]">
          {sign > 0 ? "▲" : sign < 0 ? "▼" : "■"}
        </span>
      ) : null}
      {changeText(change, unit, locale, c)}
      {annual && change.annual != null ? (
        <span className="block text-[10px] text-[var(--muted)]" title={c.annualHint}>
          {c.annual(`${formatSigned(change.annual, locale, 1)}%`)}
        </span>
      ) : null}
    </span>
  );
}

// ── The table ──────────────────────────────────────────────────────────────

export interface CompareCell {
  value: number | null;
  /** The observation it reads, for the rate per year and for two dates that read the same one. */
  day?: number;
  /** Under the value: the date it is from, or why there is none. */
  note?: string;
  title?: string;
}

export interface CompareRow {
  id: string;
  label: string;
  title?: string;
  /** A line of the group above it. */
  inside?: boolean;
  strong?: boolean;
  cells: CompareCell[];
  kind: ChangeKind;
  unit: ChangeUnit;
  format: (value: number) => string;
  /** Draws a bar under each value, against the largest of its kind. */
  max?: number;
  /** No change is read: a count of periods, for one. */
  plain?: boolean;
}

export interface CompareSection {
  id: string;
  title?: string;
  rows: CompareRow[];
}

/**
 * One column per point, or per stretch, with the change since the one before
 * it under each value, and a last column from the first to the last. With
 * `apart` the changes have columns of their own. With `byPoint` the columns
 * are the points, and a row with no figure at an end gives its change between
 * the points that have one, and names them.
 */
export function CompareTable({
  heads,
  sections,
  fills,
  comparing,
  corner,
  ends,
  apart = false,
  byPoint = false,
}: {
  heads: ReactNode[];
  sections: CompareSection[];
  /** The colour of the bars of each column. */
  fills: string[];
  comparing: Comparing;
  corner: string;
  /** The names of the first and the last column, for the last one. */
  ends: ReactNode;
  apart?: boolean;
  byPoint?: boolean;
}) {
  const { c } = comparing;
  const many = heads.length > 2;
  const columns = heads.length + (apart ? heads.length - 1 : 0) + (many ? 1 : 0) + 1;
  const head = "whitespace-nowrap px-2 py-1.5 text-right align-bottom font-medium";
  return (
    // The table can be wider than its card, so it takes the focus and scrolls with the keys.
    <div tabIndex={0} role="region" aria-label={c.table} className={`max-h-[26rem] overflow-auto overscroll-x-contain rounded border border-[var(--border)] ${FOCUS_RING}`}>
      <table className="w-full text-left text-[11px] leading-snug">
        <thead className="sticky top-0 z-[2] bg-[var(--panel-strong)] text-[var(--muted-strong)]">
          <tr>
            <th scope="col" className="sticky left-0 z-[1] bg-[var(--panel-strong)] px-2 py-1.5 align-bottom font-medium">
              {corner}
            </th>
            {heads.map((item, at) => (
              <th key={at} scope="col" className={head}>
                {item}
              </th>
            ))}
            {apart
              ? heads.slice(1).map((_, at) => (
                  <th key={`change-${at}`} scope="col" className={`${head} ${at === 0 ? "border-l border-[var(--border)]" : ""}`}>
                    <StretchBadge stretch={{ start: at, end: at + 1 }} c={c} />
                  </th>
                ))
              : null}
            {many ? (
              <th scope="col" className={`${head} border-l border-[var(--border)]`}>
                {ends}
              </th>
            ) : null}
          </tr>
        </thead>
        {sections.map((section) => (
          <tbody key={section.id}>
            {section.title ? (
              <tr className="border-t border-[var(--border)] bg-[var(--panel-strong)]/60">
                <th scope="colgroup" colSpan={columns} className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                  <span className="sticky left-2">{section.title}</span>
                </th>
              </tr>
            ) : null}
            {section.rows.map((row) => {
              const { steps, total, known } = changesOf(
                row.cells.map((cell, at) => (cell.value == null ? null : { day: cell.day ?? at, value: cell.value })),
                row.kind,
              );
              const partial = byPoint && total.status === "missing" ? known : null;
              return (
                <tr key={row.id} className="border-t border-[var(--border)] align-top">
                  <th
                    scope="row"
                    title={row.title ?? row.label}
                    className={`sticky left-0 z-[1] min-w-[6.5rem] max-w-[9rem] bg-[var(--panel)] py-1.5 pr-2 @lg:max-w-[14rem] ${row.inside ? "pl-5" : "pl-2"} ${
                      row.strong ? "font-semibold text-[var(--ink)]" : "font-normal text-[var(--muted-strong)]"
                    }`}
                  >
                    <span className="line-clamp-3">{row.label}</span>
                  </th>
                  {row.cells.map((cell, at) => {
                    const step = steps[at - 1];
                    return (
                      <td key={at} title={cell.title} className="min-w-[5rem] px-2 py-1.5 text-right tabular-nums">
                        {cell.value == null ? (
                          <span className="text-[var(--muted)]">{cell.note ?? c.missing}</span>
                        ) : (
                          <>
                            <span className={`whitespace-nowrap text-[var(--ink)] ${row.strong ? "font-semibold" : "font-medium"}`}>{row.format(cell.value)}</span>
                            {row.max ? (
                              // As wide as the narrowest cell and not as its column, or the same length would be another amount in the next one.
                              <span aria-hidden="true" className="ml-auto mt-0.5 flex h-[3px] w-16 justify-end">
                                <span className={`h-full origin-right rounded-full starting:scale-x-0 ${GLIDE}`} style={{ width: `${Math.min(100, (Math.abs(cell.value) / row.max) * 100)}%`, background: fills[at] }} />
                              </span>
                            ) : null}
                            {cell.note ? <span className="block whitespace-nowrap text-[10px] text-[var(--muted)]">{cell.note}</span> : null}
                          </>
                        )}
                        {step && !apart && !row.plain && cell.value != null ? (
                          <span className="block">
                            <Change change={step} unit={row.unit} comparing={comparing} annual={!many} />
                          </span>
                        ) : null}
                      </td>
                    );
                  })}
                  {apart
                    ? steps.map((step, at) => (
                        <td key={`change-${at}`} className={`min-w-[5rem] px-2 py-1.5 text-right ${at === 0 ? "border-l border-[var(--border)]" : ""}`}>
                          {row.plain ? null : <Change change={step} unit={row.unit} comparing={comparing} annual />}
                        </td>
                      ))
                    : null}
                  {many ? (
                    <td className="min-w-[5rem] border-l border-[var(--border)] px-2 py-1.5 text-right font-medium">
                      {partial && !row.plain ? <StretchBadge stretch={{ start: partial.from, end: partial.to }} c={c} /> : null}
                      {row.plain ? null : (
                        <span className={partial ? "block" : undefined}>
                          <Change change={partial ?? total} unit={row.unit} comparing={comparing} annual />
                        </span>
                      )}
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

// ── Bars ───────────────────────────────────────────────────────────────────

export interface Scale {
  low: number;
  high: number;
}

/** From zero, whatever the sign of the values: a bar's length is its value. */
export function zeroScale(values: Array<number | null | undefined>): Scale {
  const known = values.filter((value): value is number => value != null && Number.isFinite(value));
  const low = Math.min(0, ...known);
  const high = Math.max(0, ...known);
  return low === high ? { low: 0, high: 1 } : { low, high };
}

const share = (value: number, { low, high }: Scale) => ((value - low) / (high - low)) * 100;

/**
 * Bars on one scale also need one track, or the same length is two amounts.
 * So the columns belong to the outermost element that shares the scale, and
 * every element from there to the row is a `PART`, which takes them as they
 * are. A grid on each row would size its last column by its own text.
 */
export const PART = "col-span-full grid grid-cols-subgrid";

/** A card of half a phone has no room for a bar beside the text, so there it goes under it, across the row. */
export const TRACK = "order-last col-span-full @3xs:order-none @3xs:col-span-1";

/** The columns of rows that go by stretch: its letters, the bar and the figure. */
export const STRETCH_LINES = "grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-2 @3xs:grid-cols-[4.5rem_minmax(0,1fr)_fit-content(7rem)] @md:grid-cols-[4.5rem_minmax(0,1fr)_auto]";

/** One bar from zero. The zero has a line when the scale has both signs. */
export function Bar({ value, scale, fill }: { value: number | null; scale: Scale; fill: string }) {
  const zero = share(0, scale);
  const end = value == null ? zero : share(value, scale);
  return (
    <span aria-hidden="true" className="relative block h-3 min-w-0">
      <span className="absolute inset-y-[5px] inset-x-0 rounded-full bg-[var(--panel-strong)]" />
      {value == null ? null : (
        <span
          className={`absolute inset-y-0 min-w-[2px] starting:scale-x-0 ${GLIDE} ${end >= zero ? "origin-left rounded-r" : "origin-right rounded-l"}`}
          style={{ left: `${Math.min(zero, end)}%`, width: `${Math.abs(end - zero)}%`, background: fill }}
        />
      )}
      {scale.low < 0 ? <span className={`absolute -inset-y-0.5 w-px bg-[var(--muted-strong)] ${GLIDE}`} style={{ left: `${zero}%` }} /> : null}
    </span>
  );
}

/** A row that glides to its new place when its point passes another one. */
export function Gliding({ order, className, children }: { order: string; className?: string; children: ReactNode }) {
  const still = useReducedMotion();
  return (
    <motion.li className={className} {...(still ? {} : { layout: "position" as const, layoutDependency: order, transition: { duration: 0.35, ease: [0.22, 1, 0.36, 1] as const } })}>
      {children}
    </motion.li>
  );
}
