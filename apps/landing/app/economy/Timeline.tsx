import { useEffect, useMemo, useRef, useState } from "react";
import { GitCompareArrows, X } from "lucide-react";
import { MILESTONES, SERIES, decimate, sliceColumn, type SeriesIndex } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { useWidth } from "./Chart";
import { clampIso, dayNumber, formatDay, isoDay, timeTicks, type Copy } from "./lib";

type Range = { from: string; to: string };
type Compare = { a: string; b: string };
type DragMode = "from" | "to" | "body" | "new" | "a" | "b";

interface TimelineProps {
  index: SeriesIndex;
  locale: Locale;
  t: Copy;
  extent: Range;
  today: string;
  range: Range;
  compare: Compare | null;
  /** `final` is false while a drag is still moving. */
  onRange: (range: Range, final: boolean) => void;
  onCompare: (compare: Compare | null, final: boolean) => void;
}

const MIN_SPAN = 7;
const HEIGHT = 62;
const PAD = 14;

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
function DateField({ value, min, max, onCommit }: { value: string; min: string; max: string; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const valid = (text: string) => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`)) && text >= min && text <= max;
  return (
    <input
      type="date"
      className={INPUT_CLASS}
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

export function Timeline({ index, locale, t, extent, today, range, compare, onRange, onCompare }: TimelineProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [backdrop, setBackdrop] = useState<string>(BACKDROPS[0].id);
  const drag = useRef<{ mode: DragMode; startDay: number; startRange: Range; moved: boolean } | null>(null);
  const frame = useRef<number | null>(null);
  const latest = useRef<{ range: Range; compare: Compare | null }>({ range, compare });
  latest.current = { range, compare };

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

  function emit(next: { range?: Range; compare?: Compare }, final: boolean) {
    if (frame.current != null) cancelAnimationFrame(frame.current);
    const send = () => {
      frame.current = null;
      if (next.range) onRange(next.range, final);
      if (next.compare) onCompare(next.compare, final);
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
    } else {
      const current = latest.current.compare;
      if (!current) return;
      const a = dayNumber(current.a);
      const b = dayNumber(current.b);
      emit(
        { compare: state.mode === "a" ? { a: isoDay(Math.min(clamped, b)), b: current.b } : { a: current.a, b: isoDay(Math.max(clamped, a)) } },
        final,
      );
    }
  }

  function onPointerDown(event: React.PointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return;
    const role = (event.target as Element).getAttribute("data-role") as DragMode | null;
    const box = event.currentTarget.getBoundingClientRect();
    const day = dayAt(event.clientX - box.left);
    drag.current = { mode: role ?? "new", startDay: Math.max(minDay, Math.min(maxDay, day)), startRange: latest.current.range, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function onPointerMove(event: React.PointerEvent<SVGSVGElement>) {
    if (!drag.current) return;
    drag.current.moved = true;
    const box = event.currentTarget.getBoundingClientRect();
    moved(dayAt(event.clientX - box.left), false);
  }

  function onPointerUp(event: React.PointerEvent<SVGSVGElement>) {
    if (!drag.current) return;
    const box = event.currentTarget.getBoundingClientRect();
    if (drag.current.moved) moved(dayAt(event.clientX - box.left), true);
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function onHandleKey(event: React.KeyboardEvent, mode: "from" | "to" | "a" | "b") {
    const step = event.key === "PageUp" || event.key === "PageDown" ? 365 : event.shiftKey ? 30 : 7;
    const sign = event.key === "ArrowRight" || event.key === "PageUp" ? 1 : event.key === "ArrowLeft" || event.key === "PageDown" ? -1 : 0;
    if (sign === 0) return;
    event.preventDefault();
    const base = mode === "from" ? fromDay : mode === "to" ? toDay : dayNumber(mode === "a" ? (compare?.a ?? range.from) : (compare?.b ?? range.to));
    drag.current = { mode, startDay: base, startRange: range, moved: true };
    moved(base + sign * step, true);
    drag.current = null;
  }

  function setDate(field: "from" | "to" | "a" | "b", date: string) {
    const day = dayNumber(date);
    if (field === "from") onRange({ from: isoDay(Math.min(day, toDay - MIN_SPAN)), to: range.to }, true);
    else if (field === "to") onRange({ from: range.from, to: isoDay(Math.max(day, fromDay + MIN_SPAN)) }, true);
    else if (compare) onCompare(field === "a" ? { a: date, b: compare.b } : { a: compare.a, b: date }, true);
  }

  const dateField = (field: "from" | "to" | "a" | "b", value: string) => (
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

        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted-strong)]">
          <button
            type="button"
            aria-pressed={compare != null}
            onClick={() => onCompare(compare ? null : { a: range.from, b: range.to }, true)}
            className={`inline-flex h-8 items-center gap-1.5 rounded border px-2.5 text-xs font-semibold transition-colors ${
              compare
                ? "border-[var(--ink)] bg-[var(--ink)] text-white"
                : "border-[var(--border-strong)] bg-[var(--panel)] text-[var(--ink)] hover:bg-[var(--panel-strong)]"
            }`}
          >
            {compare ? <X className="h-3.5 w-3.5" /> : <GitCompareArrows className="h-3.5 w-3.5" />}
            {compare ? t.compareOn : t.compare}
          </button>
          {compare ? (
            <>
              <label className="flex items-center gap-1.5">
                <span className="grid h-4 w-4 place-items-center rounded-sm bg-[var(--ink)] text-[9px] font-bold text-white">A</span>
                {dateField("a", compare.a)}
              </label>
              <label className="flex items-center gap-1.5">
                <span className="grid h-4 w-4 place-items-center rounded-sm bg-[var(--ink)] text-[9px] font-bold text-white">B</span>
                {dateField("b", compare.b)}
              </label>
            </>
          ) : null}
        </div>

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

      <div ref={ref} className="mt-1 w-full" style={{ height: HEIGHT }}>
        {width > 0 ? (
          <svg
            width={width}
            height={HEIGHT}
            className="block touch-none select-none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            style={{ cursor: "crosshair" }}
          >
            <title>{t.timelineHint}</title>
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

            {compare
              ? (["a", "b"] as const).map((pin) => {
                  const px = x(Math.max(minDay, Math.min(maxDay, dayNumber(compare[pin]))));
                  return (
                    <g key={pin}>
                      <line x1={px} x2={px} y1={2} y2={HEIGHT - 18} stroke="var(--ink)" strokeWidth={1.5} strokeDasharray="3 3" pointerEvents="none" />
                      <rect x={px - 8} y={0} width={16} height={15} rx={3} fill="var(--ink)" pointerEvents="none" />
                      <text x={px} y={11} textAnchor="middle" fontSize={10} fontWeight={700} fill="var(--panel)" pointerEvents="none">
                        {pin.toUpperCase()}
                      </text>
                      <rect
                        data-role={pin}
                        x={px - 10}
                        y={0}
                        width={20}
                        height={HEIGHT - 16}
                        fill="transparent"
                        style={{ cursor: "ew-resize" }}
                        tabIndex={0}
                        role="slider"
                        aria-label={pin === "a" ? t.pointA : t.pointB}
                        aria-valuemin={minDay}
                        aria-valuemax={maxDay}
                        aria-valuenow={dayNumber(compare[pin])}
                        aria-valuetext={formatDay(dayNumber(compare[pin]), locale)}
                        onKeyDown={(event) => onHandleKey(event, pin)}
                        className="focus:outline-none focus-visible:stroke-[var(--accent)] focus-visible:[stroke-width:2]"
                      />
                    </g>
                  );
                })
              : null}
          </svg>
        ) : null}
      </div>
    </section>
  );
}
