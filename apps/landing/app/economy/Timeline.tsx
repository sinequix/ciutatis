import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GitCompareArrows, Plus, X } from "lucide-react";
import {
  MAX_COMPARE_POINTS,
  MILESTONES,
  SERIES,
  comparePoints,
  decimate,
  nextComparePoint,
  placeComparePoint,
  sliceColumn,
  type CompareSpec,
  type SeriesIndex,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { useWidth } from "./Chart";
import { ENTER } from "./CompareParts";
import { POINT_TEXT, PointBadge, fillOf, letterOf, useKeptPoints } from "./ComparePoints";
import { COMPARE_COPY } from "./compare-copy";
import { clampIso, dayNumber, formatDay, isoDay, timeTicks, type Copy } from "./lib";
import { FOCUS_RING } from "./shell";

type Range = { from: string; to: string };
type DragMode = "from" | "to" | "body" | "new" | "point";

interface Drag {
  mode: DragMode;
  startDay: number;
  startX: number;
  startRange: Range;
  /** Past the threshold. A press that never gets there is a click. */
  moved: boolean;
  threshold: number;
  /** For a point: its number, its day when the drag began and the other points, which stay. */
  point?: { id: number; day: number; others: string[] };
}

interface TimelineProps {
  index: SeriesIndex;
  locale: Locale;
  t: Copy;
  extent: Range;
  today: string;
  range: Range;
  compare: CompareSpec | null;
  /** `final` is false while a drag is still moving. */
  onRange: (range: Range, final: boolean) => void;
  /** Two to four dates in order. None ends the comparison. */
  onCompare: (points: string[], final: boolean) => void;
}

const MIN_SPAN = 7;
/** Pixels a press may wander and still be a click. A finger is less steady than a mouse. */
const CLICK_SLOP = { mouse: 4, touch: 9 };
/** Width of a pin's head, and how far from its line a press still takes it. */
const HEAD = 17;
const REACH = 15;
/** How long a message about the points stays instead of the hint. */
const NOTICE_MS = 6000;
const HEIGHT = 62;
/**
 * Room on each side for half a handle and half a pin. The drawing takes the same room outside the container
 * (`-mx-2.5`, 10 px), so its first and last day fall on the edges of the header and of the grid.
 */
const PAD = 10;

const BACKDROPS = [
  { id: SERIES.reserves, es: "Reservas", en: "Reserves", log: false },
  { id: SERIES.wholesale, es: "Dólar oficial (log)", en: "Official dollar (log)", log: true },
  { id: SERIES.cpiMonthly, es: "Inflación mensual", en: "Monthly inflation", log: false },
  { id: SERIES.emaeSa, es: "Actividad (EMAE)", en: "Activity (EMAE)", log: false },
] as const;

const INPUT_CLASS =
  "h-8 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2 text-xs tabular-nums text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]";

/**
 * A date field that only reports a finished date inside the snapshot's range.
 * A browser fires a change for every keystroke of the year ("2" is the year
 * 0002), so a half-typed date stays in the field until it is one the panel has.
 */
function DateField({
  value,
  min,
  max,
  onCommit,
  label,
  inputRef,
  className = "",
}: {
  value: string;
  min: string;
  max: string;
  onCommit: (value: string) => void;
  label?: string;
  inputRef?: (node: HTMLInputElement | null) => void;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const valid = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`)) && text >= min && text <= max;
  return (
    <input
      ref={inputRef}
      type="date"
      aria-label={label}
      className={`${INPUT_CLASS} ${className}`}
      value={draft}
      min={min}
      max={max}
      onChange={(event) => {
        setDraft(event.target.value);
        if (valid(event.target.value) && event.target.value !== value) onCommit(event.target.value);
      }}
      onBlur={() => {
        if (!valid(draft)) setDraft(value);
      }}
    />
  );
}

function shiftMonths(iso: string, months: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

/** Where each head goes so none covers another. The heads keep their order; a line joins each one to its day. */
function spreadHeads(lines: number[], low: number, high: number): number[] {
  const heads: number[] = [];
  lines.forEach((px, i) => heads.push(Math.max(px, i > 0 ? (heads[i - 1] as number) + HEAD + 1 : low)));
  for (let i = heads.length - 1, limit = high; i >= 0; i -= 1, limit = (heads[i + 1] as number) - HEAD - 1) heads[i] = Math.min(heads[i] as number, limit);
  return heads;
}

export function Timeline({ index, locale, t, extent, today, range, compare, onRange, onCompare }: TimelineProps) {
  const c = COMPARE_COPY[locale];
  const [ref, width] = useWidth<HTMLDivElement>();
  const [backdrop, setBackdrop] = useState<string>(BACKDROPS[0].id);
  const drag = useRef<Drag | null>(null);
  const frame = useRef<number | null>(null);
  const points = useMemo(() => comparePoints(compare), [compare]);
  const kept = useKeptPoints(points);
  const latest = useRef({ range, points });
  latest.current = { range, points };
  /** The point being dragged. The others glide when a point is added or a date is typed; under a drag they stay put. */
  const [held, setHeld] = useState<number | null>(null);
  /** The day under the mouse where a click would add a point. */
  const [ghost, setGhost] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ text: string; tick: number } | null>(null);
  const say = (text: string) => setNotice((current) => ({ text, tick: (current?.tick ?? 0) + 1 }));
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // A point that passes another one changes its place in the page, and an element that is moved loses the focus.
  // `wanted` is what had it, or what a new point gives it to.
  const pins = useRef(new Map<number, SVGRectElement>());
  const fields = useRef(new Map<number, HTMLInputElement>());
  const wanted = useRef<{ in: "pin" | "field"; date: string } | null>(null);
  useLayoutEffect(() => {
    const target = wanted.current;
    const id = target ? kept.find((point) => point.date === target.date)?.id : undefined;
    if (!target || id == null) return;
    wanted.current = null;
    const node = (target.in === "pin" ? pins : fields).current.get(id);
    if (node && document.activeElement !== node) node.focus({ preventScroll: true });
  }, [kept]);

  const minDay = dayNumber(extent.from);
  const maxDay = dayNumber(extent.to);
  const inner = Math.max(10, width - PAD * 2);
  const x = (day: number) => PAD + ((day - minDay) / Math.max(1, maxDay - minDay)) * inner;
  const dayAt = (px: number) => Math.round(minDay + ((px - PAD) / inner) * (maxDay - minDay));
  const fromDay = dayNumber(range.from);
  const toDay = dayNumber(range.to);

  const presets = useMemo(() => {
    const list: Array<{ key: string; label: string; from: string }> = [
      { key: "1m", label: "1M", from: shiftMonths(today, -1) },
      { key: "3m", label: "3M", from: shiftMonths(today, -3) },
      { key: "6m", label: "6M", from: shiftMonths(today, -6) },
      { key: "ytd", label: t.ytd, from: `${today.slice(0, 4)}-01-01` },
      { key: "1y", label: locale === "es" ? "1A" : "1Y", from: shiftMonths(today, -12) },
      { key: "2y", label: locale === "es" ? "2A" : "2Y", from: shiftMonths(today, -24) },
      { key: "5y", label: locale === "es" ? "5A" : "5Y", from: shiftMonths(today, -60) },
      { key: "10y", label: locale === "es" ? "10A" : "10Y", from: shiftMonths(today, -120) },
      { key: "max", label: t.max, from: extent.from },
    ];
    return list.map((item) => ({ ...item, from: clampIso(item.from, extent.from, today) }));
  }, [today, extent.from, locale, t]);

  const backdropPath = useMemo(() => {
    const option = BACKDROPS.find((item) => item.id === backdrop) ?? BACKDROPS[0];
    const column = index.column(option.id);
    if (!column || width === 0) return "";
    const points = decimate(sliceColumn(column, minDay, maxDay), Math.max(200, inner));
    const values = option.log ? points.values.map((value) => (value > 0 ? Math.log10(value) : Number.NaN)) : points.values;
    let low = Number.POSITIVE_INFINITY;
    let high = Number.NEGATIVE_INFINITY;
    for (const value of values) {
      if (!Number.isFinite(value)) continue;
      low = Math.min(low, value);
      high = Math.max(high, value);
    }
    if (!Number.isFinite(low)) return "";
    const top = 16;
    const bottom = HEIGHT - 18;
    let path = "";
    let first: number | null = null;
    let last = 0;
    points.days.forEach((day, i) => {
      const value = values[i];
      if (value == null || !Number.isFinite(value)) return;
      const px = PAD + ((day - minDay) / Math.max(1, maxDay - minDay)) * inner;
      const py = top + (1 - (value - low) / (high - low || 1)) * (bottom - top);
      path += `${path ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`;
      if (first == null) first = px;
      last = px;
    });
    return first == null ? "" : `${path}L${last.toFixed(1)},${bottom}L${(first as number).toFixed(1)},${bottom}Z`;
  }, [backdrop, index, width, inner, minDay, maxDay]);

  const ticks = useMemo(() => timeTicks(minDay, maxDay, Math.floor(inner / 58), locale), [minDay, maxDay, inner, locale]);

  const marks = useMemo(() => {
    let labelEnd = 0;
    return MILESTONES.filter((item) => item.date >= extent.from && item.date <= extent.to).map((item) => {
      const px = PAD + ((dayNumber(item.date) - minDay) / Math.max(1, maxDay - minDay)) * inner;
      const short = item.kind === "term" ? (locale === "es" ? item.es.replace("Asume ", "") : item.en.replace(" takes office", "")) : "";
      const widthPx = short.length * 5.2;
      const show = short !== "" && px > labelEnd + 6 && px + widthPx < PAD + inner;
      if (show) labelEnd = px + widthPx;
      return { ...item, px, short: show ? short : "", text: `${locale === "es" ? item.es : item.en} · ${item.date}` };
    });
  }, [extent.from, extent.to, minDay, maxDay, inner, locale]);

  useEffect(
    () => () => {
      if (frame.current != null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  const spoken = (date: string) => formatDay(dayNumber(date), locale);

  /** Moves a point to the free day closest to the one wanted, and says so when that is another day. Returns where it went. */
  function putPoint(others: string[], day: number, final: boolean): string {
    const date = placeComparePoint(others, day, minDay, maxDay);
    emit({ points: [...others, date].sort() }, final);
    return date;
  }

  function addPoint(day: number | null, focus: "pin" | "field") {
    const current = latest.current.points;
    if (current.length >= MAX_COMPARE_POINTS) return say(c.full);
    const date = day == null ? nextComparePoint(current, minDay, maxDay) : placeComparePoint(current, day, minDay, maxDay);
    if (date == null) return say(c.noRoom);
    const next = [...current, date].sort();
    wanted.current = { in: focus, date };
    onCompare(next, true);
    say(c.added(letterOf(next.indexOf(date)), spoken(date)));
  }

  function removePoint(date: string) {
    const rest = latest.current.points.filter((item) => item !== date);
    if (rest.length < 2) return say(c.last);
    // The focus goes to the point beside the one that left.
    wanted.current = { in: document.activeElement instanceof SVGElement ? "pin" : "field", date: rest[Math.min(points.indexOf(date), rest.length - 1)] as string };
    onCompare(rest, true);
    say(c.removed(spoken(date)));
  }

  function toggleCompare() {
    onCompare(points.length > 0 ? [] : [range.from, range.to], true);
    setGhost(null);
    say(points.length > 0 ? c.ended : c.started);
  }

  function setPointDate(from: string, to: string) {
    const others = latest.current.points.filter((item) => item !== from);
    const date = placeComparePoint(others, dayNumber(to), minDay, maxDay);
    wanted.current = { in: "field", date };
    onCompare([...others, date].sort(), true);
    if (date !== to) say(c.taken(spoken(date)));
  }

  function emit(next: { range?: Range; points?: string[] }, final: boolean) {
    if (frame.current != null) cancelAnimationFrame(frame.current);
    const send = () => {
      frame.current = null;
      if (next.range) onRange(next.range, final);
      if (next.points) onCompare(next.points, final);
    };
    if (final) send();
    else frame.current = requestAnimationFrame(send);
  }

  function moved(day: number, final: boolean) {
    const state = drag.current;
    if (!state) return;
    const clamped = Math.max(minDay, Math.min(maxDay, day));
    const start = { from: dayNumber(state.startRange.from), to: dayNumber(state.startRange.to) };
    if (state.mode === "from") {
      emit({ range: { from: isoDay(Math.min(clamped, start.to - MIN_SPAN)), to: state.startRange.to } }, final);
    } else if (state.mode === "to") {
      emit({ range: { from: state.startRange.from, to: isoDay(Math.max(clamped, start.from + MIN_SPAN)) } }, final);
    } else if (state.mode === "body") {
      const delta = Math.max(minDay - start.from, Math.min(maxDay - start.to, day - state.startDay));
      emit({ range: { from: isoDay(start.from + delta), to: isoDay(start.to + delta) } }, final);
    } else if (state.mode === "new") {
      const low = Math.min(state.startDay, clamped);
      const high = Math.max(state.startDay, clamped);
      if (high - low >= MIN_SPAN) emit({ range: { from: isoDay(low), to: isoDay(high) } }, final);
      else if (final && state.moved) emit({ range: latest.current.range }, true);
    } else if (state.point) {
      // From where the point was, not from where it was taken: a head may stand beside its line.
      putPoint(state.point.others, state.point.day + day - state.startDay, final);
    }
  }

  function onPointerDown(event: React.PointerEvent<SVGSVGElement>) {
    if (event.button !== 0 || drag.current) return;
    const target = event.target as Element;
    const role = target.getAttribute("data-role") as DragMode | null;
    const px = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const day = dayAt(px);
    const id = role === "point" ? Number(target.getAttribute("data-point")) : null;
    const point = id == null ? undefined : kept.find((item) => item.id === id);
    drag.current = {
      mode: role ?? "new",
      startDay: role === "point" ? day : Math.max(minDay, Math.min(maxDay, day)),
      startX: px,
      startRange: latest.current.range,
      moved: false,
      threshold: event.pointerType === "mouse" ? CLICK_SLOP.mouse : CLICK_SLOP.touch,
      ...(point ? { point: { id: point.id, day: dayNumber(point.date), others: points.filter((date) => date !== point.date) } } : {}),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    // The press was kept from the browser, which would have moved the focus. The keys go on from what was taken.
    if (target instanceof SVGElement && target.tabIndex >= 0) target.focus({ preventScroll: true });
    setGhost(null);
  }

  function onPointerMove(event: React.PointerEvent<SVGSVGElement>) {
    const px = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const state = drag.current;
    if (!state) {
      const role = (event.target as Element).getAttribute("data-role");
      const free = points.length > 0 && points.length < MAX_COMPARE_POINTS && event.pointerType === "mouse" && (role == null || role === "body");
      setGhost(free ? Math.max(minDay, Math.min(maxDay, dayAt(px))) : null);
      return;
    }
    if (!state.moved && Math.abs(px - state.startX) < state.threshold) return;
    if (!state.moved && state.point) setHeld(state.point.id);
    state.moved = true;
    moved(dayAt(px), false);
  }

  function onPointerUp(event: React.PointerEvent<SVGSVGElement>) {
    const state = drag.current;
    if (!state) return;
    const px = event.clientX - event.currentTarget.getBoundingClientRect().left;
    if (state.moved) moved(dayAt(px), true);
    // A press the browser took over for itself is not a click.
    else if (event.type === "pointerup" && points.length > 0 && (state.mode === "new" || state.mode === "body")) addPoint(dayAt(px), "pin");
    drag.current = null;
    setHeld(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  const keyStep = (event: React.KeyboardEvent): number => {
    const step = event.key === "PageUp" || event.key === "PageDown" ? 365 : event.shiftKey ? 30 : 7;
    return event.key === "ArrowRight" || event.key === "PageUp" ? step : event.key === "ArrowLeft" || event.key === "PageDown" ? -step : 0;
  };

  function onHandleKey(event: React.KeyboardEvent, mode: "from" | "to") {
    const step = keyStep(event);
    if (step === 0) return;
    event.preventDefault();
    const base = mode === "from" ? fromDay : toDay;
    drag.current = { mode, startDay: base, startX: 0, startRange: range, moved: true, threshold: 0 };
    moved(base + step, true);
    drag.current = null;
  }

  function onPointKey(event: React.KeyboardEvent, date: string) {
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      removePoint(date);
      return;
    }
    const step = keyStep(event);
    const day = event.key === "Home" ? minDay : event.key === "End" ? maxDay : dayNumber(date) + step;
    if (day === dayNumber(date)) return;
    event.preventDefault();
    const others = points.filter((item) => item !== date);
    wanted.current = { in: "pin", date: placeComparePoint(others, day, minDay, maxDay) };
    putPoint(others, day, true);
  }

  function setDate(field: "from" | "to", date: string) {
    const day = dayNumber(date);
    if (field === "from") onRange({ from: isoDay(Math.min(day, toDay - MIN_SPAN)), to: range.to }, true);
    else onRange({ from: range.from, to: isoDay(Math.max(day, fromDay + MIN_SPAN)) }, true);
  }

  const lines = kept.map((point) => x(Math.max(minDay, Math.min(maxDay, dayNumber(point.date)))));
  const heads = spreadHeads(lines, PAD - 1, PAD + inner + 1);
  /** Half way to the next head, so two points close together split the space between them. */
  const reach = (at: number) => {
    const head = heads[at] as number;
    const left = at > 0 ? (head + (heads[at - 1] as number)) / 2 : head - REACH;
    const right = at < heads.length - 1 ? (head + (heads[at + 1] as number)) / 2 : head + REACH;
    return { left: Math.max(head - REACH, left), right: Math.min(head + REACH, right) };
  };
  const full = points.length >= MAX_COMPARE_POINTS;

  const dateField = (field: "from" | "to", value: string) => (
    <DateField value={value} min={extent.from} max={extent.to} onCommit={(date) => setDate(field, date)} />
  );

  return (
    <section aria-label={t.timeline}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t.timeline}>
          {presets.map((preset) => {
            const active = range.from === preset.from && range.to === today;
            return (
              <button
                key={preset.key}
                type="button"
                onClick={() => onRange({ from: preset.from, to: today }, true)}
                aria-pressed={active}
                className={`h-8 min-w-9 rounded px-2 text-xs font-semibold transition-colors ${
                  active ? "bg-[var(--ink)] text-white" : "text-[var(--muted-strong)] hover:bg-[var(--border)] hover:text-[var(--ink)]"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-xs text-[var(--muted-strong)]">
          <label className="flex items-center gap-1.5">
            <span>{t.from}</span>
            {dateField("from", range.from)}
          </label>
          <label className="flex items-center gap-1.5">
            <span>{t.to}</span>
            {dateField("to", range.to)}
          </label>
        </div>

        <button
          type="button"
          onClick={toggleCompare}
          className={`inline-flex h-8 items-center gap-1.5 rounded border px-2.5 text-xs font-semibold transition-colors ${FOCUS_RING} ${
            points.length > 0
              ? "border-[var(--ink)] bg-[var(--ink)] text-white hover:bg-[var(--muted-strong)]"
              : "border-[var(--border-strong)] bg-[var(--panel)] text-[var(--ink)] hover:bg-[var(--panel-strong)]"
          }`}
        >
          {points.length > 0 ? <X aria-hidden="true" className="h-3.5 w-3.5" /> : <GitCompareArrows aria-hidden="true" className="h-3.5 w-3.5" />}
          {points.length > 0 ? c.end : c.start}
        </button>

        <label className="ml-auto hidden items-center gap-1.5 text-xs text-[var(--muted)] sm:flex">
          <span>{t.context}</span>
          <select className={INPUT_CLASS} value={backdrop} onChange={(event) => setBackdrop(event.target.value)}>
            {BACKDROPS.map((item) => (
              <option key={item.id} value={item.id}>
                {locale === "es" ? item.es : item.en}
              </option>
            ))}
          </select>
        </label>
      </div>

      <p role="status" className="sr-only">
        {notice?.text}
      </p>
      {points.length > 0 ? (
        <div role="group" aria-label={c.points} className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-[var(--muted-strong)]">
          <ol className="grid w-full grid-cols-2 gap-x-3 gap-y-2 sm:flex sm:w-auto sm:flex-wrap">
            {kept.map((point, at) => (
              <li key={point.id} className={`flex min-w-0 items-center gap-1.5 ${ENTER}`}>
                <PointBadge at={at} />
                <DateField
                  value={point.date}
                  min={extent.from}
                  max={extent.to}
                  label={c.pointDate(letterOf(at))}
                  className="min-w-0 flex-1 sm:flex-none"
                  inputRef={(node) => {
                    if (node) fields.current.set(point.id, node);
                    else fields.current.delete(point.id);
                  }}
                  onCommit={(date) => setPointDate(point.date, date)}
                />
                {points.length > 2 ? (
                  <button
                    type="button"
                    onClick={() => removePoint(point.date)}
                    aria-label={c.remove(letterOf(at), spoken(point.date))}
                    title={c.remove(letterOf(at), spoken(point.date))}
                    className={`grid h-8 w-6 shrink-0 place-items-center rounded text-[var(--muted)] transition-colors hover:bg-[var(--border)] hover:text-[var(--ink)] ${FOCUS_RING}`}
                  >
                    <X aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </li>
            ))}
          </ol>
          {/* With four points it stays, and says why it adds nothing. */}
          <button
            type="button"
            aria-disabled={full}
            aria-label={c.add}
            onClick={() => addPoint(null, "field")}
            className={`inline-flex h-8 items-center gap-1 rounded border border-dashed px-2 font-semibold transition-colors ${FOCUS_RING} ${
              full ? "border-[var(--border)] text-[var(--muted)]" : "border-[var(--border-strong)] text-[var(--ink)] hover:border-[var(--ink)] hover:bg-[var(--panel-strong)]"
            }`}
          >
            <Plus aria-hidden="true" className="h-3.5 w-3.5" />
            {c.addShort}
          </button>
          <span
            key={notice?.tick ?? "hint"}
            aria-hidden={notice != null}
            className={`min-w-0 flex-1 basis-40 text-[11px] leading-snug ${ENTER} ${notice ? "font-medium text-[var(--ink)]" : "text-[var(--muted)]"}`}
          >
            {notice?.text ?? (full ? c.hintFull : c.hint(points.length))}
          </span>
        </div>
      ) : null}

      <div ref={ref} className="-mx-2.5 mt-1" style={{ height: HEIGHT }}>
        {width > 0 ? (
          <svg
            width={width}
            height={HEIGHT}
            className="block touch-none select-none overflow-visible"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={() => setGhost(null)}
            style={{ cursor: "crosshair" }}
          >
            {points.length > 0 ? null : <title>{t.timelineHint}</title>}
            <rect x={PAD} y={14} width={inner} height={HEIGHT - 32} fill="var(--panel-strong)" rx={3} />
            <path d={backdropPath} fill="var(--muted)" opacity={0.28} />

            {ticks.map((tick) => (
              <g key={tick.day} pointerEvents="none">
                <line x1={x(tick.day)} x2={x(tick.day)} y1={14} y2={HEIGHT - 18} stroke="var(--border)" strokeWidth={1} />
                <text x={x(tick.day)} y={HEIGHT - 5} textAnchor="middle" fontSize={10} fill="var(--muted)">
                  {tick.label}
                </text>
              </g>
            ))}

            {marks.map((mark) => (
              <g key={mark.id}>
                <title>{mark.text}</title>
                <line
                  x1={mark.px}
                  x2={mark.px}
                  y1={mark.kind === "term" ? 10 : 14}
                  y2={mark.kind === "term" ? HEIGHT - 18 : 22}
                  stroke={mark.kind === "term" ? "var(--accent)" : "var(--muted-strong)"}
                  strokeWidth={mark.kind === "term" ? 1 : 2}
                  strokeDasharray={mark.kind === "term" ? "2 3" : undefined}
                />
                {mark.short ? (
                  <text x={mark.px + 3} y={9} fontSize={9} fill="var(--muted-strong)" pointerEvents="none">
                    {mark.short}
                  </text>
                ) : null}
              </g>
            ))}

            {/* Everything outside the selected range is dimmed. */}
            <rect x={PAD} y={14} width={Math.max(0, x(fromDay) - PAD)} height={HEIGHT - 32} fill="var(--page)" opacity={0.72} pointerEvents="none" />
            <rect x={x(toDay)} y={14} width={Math.max(0, PAD + inner - x(toDay))} height={HEIGHT - 32} fill="var(--page)" opacity={0.72} pointerEvents="none" />

            <rect
              data-role="body"
              x={x(fromDay)}
              y={14}
              width={Math.max(2, x(toDay) - x(fromDay))}
              height={HEIGHT - 32}
              fill="var(--accent)"
              fillOpacity={0.12}
              stroke="var(--ink)"
              strokeWidth={1}
              style={{ cursor: "grab" }}
            />
            {(["from", "to"] as const).map((side) => {
              const px = x(side === "from" ? fromDay : toDay);
              return (
                <g key={side}>
                  <rect x={px - 3} y={24} width={6} height={HEIGHT - 52} rx={3} fill="var(--ink)" pointerEvents="none" />
                  <rect
                    data-role={side}
                    x={px - 9}
                    y={12}
                    width={18}
                    height={HEIGHT - 28}
                    fill="transparent"
                    style={{ cursor: "ew-resize" }}
                    tabIndex={0}
                    role="slider"
                    aria-label={side === "from" ? t.rangeHandleFrom : t.rangeHandleTo}
                    aria-valuemin={minDay}
                    aria-valuemax={maxDay}
                    aria-valuenow={side === "from" ? fromDay : toDay}
                    aria-valuetext={formatDay(side === "from" ? fromDay : toDay, locale)}
                    onKeyDown={(event) => onHandleKey(event, side)}
                    className="focus:outline-none focus-visible:stroke-[var(--accent)] focus-visible:[stroke-width:2]"
                  />
                </g>
              );
            })}

            {ghost != null && points.length > 0 && !full ? (
              <g pointerEvents="none" transform={`translate(${x(ghost)} 0)`}>
                <line x1={0} x2={0} y1={15} y2={HEIGHT - 18} stroke="var(--muted-strong)" strokeWidth={1} strokeDasharray="2 3" />
                <rect x={-8} y={0} width={16} height={15} rx={3} fill="var(--panel)" stroke="var(--muted-strong)" strokeDasharray="2 2" />
                <path d="M-3.5,7.5H3.5M0,4V11" stroke="var(--ink)" strokeWidth={1.5} />
                <text
                  x={x(ghost) > PAD + inner - 90 ? -12 : 12}
                  y={11}
                  textAnchor={x(ghost) > PAD + inner - 90 ? "end" : "start"}
                  fontSize={10}
                  fontWeight={600}
                  fill="var(--ink)"
                  stroke="var(--page)"
                  strokeWidth={3}
                  paintOrder="stroke"
                >
                  {formatDay(ghost, locale)}
                </text>
              </g>
            ) : null}

            {kept.map((point, at) => {
              const px = lines[at] as number;
              const head = (heads[at] as number) - px;
              const { left, right } = reach(at);
              // Under the head, an edge of the range that is this close keeps its own handle.
              const shared = [fromDay, toDay].some((day) => Math.abs(x(day) - px) < REACH + 9);
              return (
                <g
                  key={point.id}
                  style={{ transform: `translateX(${px}px)` }}
                  // `transform` is the day, and `translate` the few pixels a new pin drops from.
                  className={held == null ? "motion-safe:transition-[transform,translate] motion-safe:duration-300 motion-safe:ease-out starting:-translate-y-2" : undefined}
                >
                  <path d={`M${head},14L0,21V${HEIGHT - 18}`} fill="none" stroke={fillOf(at)} strokeWidth={2} pointerEvents="none" />
                  <rect
                    x={head - HEAD / 2}
                    y={held === point.id ? -1.5 : 0}
                    width={HEAD}
                    height={held === point.id ? 17 : 15}
                    rx={3}
                    fill={fillOf(at)}
                    stroke="var(--page)"
                    strokeWidth={1}
                    pointerEvents="none"
                  />
                  <text x={head} y={11} textAnchor="middle" fontSize={10} fontWeight={700} fill={POINT_TEXT[at]} pointerEvents="none">
                    {letterOf(at)}
                  </text>
                  <rect
                    ref={(node) => {
                      if (node) pins.current.set(point.id, node);
                      else pins.current.delete(point.id);
                    }}
                    data-role="point"
                    data-point={point.id}
                    x={left - px}
                    y={-2}
                    width={right - left}
                    height={shared ? 22 : HEIGHT - 14}
                    rx={3}
                    fill="transparent"
                    style={{ cursor: "ew-resize" }}
                    tabIndex={0}
                    role="slider"
                    aria-label={c.point(letterOf(at))}
                    aria-description={c.sliderHelp}
                    aria-valuemin={minDay}
                    aria-valuemax={maxDay}
                    aria-valuenow={dayNumber(point.date)}
                    aria-valuetext={spoken(point.date)}
                    onKeyDown={(event) => onPointKey(event, point.date)}
                    className="focus:outline-none focus-visible:stroke-[var(--accent)] focus-visible:[stroke-width:2]"
                  />
                </g>
              );
            })}
          </svg>
        ) : null}
      </div>
    </section>
  );
}
