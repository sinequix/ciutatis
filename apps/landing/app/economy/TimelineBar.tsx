import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ChevronDown, GitCompareArrows, X } from "lucide-react";
import { comparePoints, type CompareSpec } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { PointBadge, fillOf } from "./ComparePoints";
import { COMPARE_COPY } from "./compare-copy";
import { dayNumber, formatDay } from "./lib";
import { ECONOMY_SHELL, FOCUS_RING } from "./shell";

type Range = { from: string; to: string };

/** Where the bar sticks: Tailwind's `md`. Under it, the timeline scrolls away with the page. */
const STICKS = "(min-width: 48rem)";
/** How far the page goes past the bar before it folds. */
const SLACK = 8;
/** The mouse has to rest this long on the folded bar to open it, so one that crosses it on its way to a button does not. */
const REST_MS = 120;
/** How long the bar stays open once the mouse leaves it. */
const LEAVE_MS = 350;
/** The border over the bar and the one under it. */
const BORDERS = 2;
/** The bar and its row move together. Not with `motion`: to animate from a height of `auto` it scrolls the page back to where it was, in the middle of the reader's own scroll. */
const FOLD_MS = 280;
const FOLD = "duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none";

interface TimelineBarProps {
  /** Height of the site header, which the bar sticks under. */
  top: number;
  locale: Locale;
  extent: Range;
  range: Range;
  compare: CompareSpec | null;
  onCompare: (points: string[], final: boolean) => void;
  /** Height of the bar while the page is scrolled and nobody uses it. Zero where it does not stick. */
  onResting: (height: number) => void;
  /** The timeline and its controls. */
  children: ReactNode;
}

/**
 * The bar the timeline is in. At the top of the page it is whole. Once the
 * page scrolls it folds to one row, and it opens over the cards while it is
 * used: under a resting mouse, with the keyboard in it, or after a tap.
 *
 * The space it takes in the page is always the whole one. A bar that gave its
 * height back while it folds would move the page under the reader, and the
 * page would scroll back to where the bar unfolds.
 *
 * The controls are never taken out: they are cut by the bar, under the row.
 * The timeline keeps its drag and its focus, and the Tab key finds the same
 * controls folded or not, and opens the bar when it reaches one. The row
 * repeats what is in them for whoever looks, so it is hidden from a screen
 * reader and takes no focus.
 */
export function TimelineBar({ top, locale, extent, range, compare, onCompare, onResting, children }: TimelineBarProps) {
  const c = COMPARE_COPY[locale];
  const points = useMemo(() => comparePoints(compare), [compare]);
  const mark = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const whole = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ whole: 0, row: 0 });
  /** The size the bar was last drawn at. While it is another one, the bar takes its new height at once: only folding is animated. */
  const [drawn, setDrawn] = useState(size);
  /** The page is scrolled past the bar. */
  const [stuck, setStuck] = useState(false);
  const [open, setOpen] = useState(false);
  const hovered = useRef(false);
  const timer = useRef(0);
  const folded = stuck && !open && size.row > 0;
  /** When the bar last folded or opened. */
  const turned = useRef(Number.NEGATIVE_INFINITY);
  useLayoutEffect(() => {
    turned.current = performance.now();
  }, [folded]);

  /** Keys are being used in the bar, or a date is being typed. A button that was clicked keeps the focus too, and does not count. */
  const typing = useCallback(() => {
    const active = document.activeElement;
    return active != null && bar.current != null && bar.current.contains(active) && active.matches(":focus-visible");
  }, []);

  const turn = useCallback((to: boolean, wait = 0) => {
    window.clearTimeout(timer.current);
    if (wait === 0) setOpen(to);
    else timer.current = window.setTimeout(() => setOpen(to || typing()), wait);
  }, [typing]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    const heightOf = (node: HTMLElement | null) => (node ? Math.ceil(node.getBoundingClientRect().height) : 0);
    const measure = () => {
      const next = { whole: heightOf(whole.current) + BORDERS, row: window.matchMedia(STICKS).matches ? heightOf(row.current) + BORDERS : 0 };
      setSize((last) => {
        if (last.whole === next.whole && last.row === next.row) return last;
        // "Comparar" in the row opens the bar and adds the points to it: the bar goes on to its new height from where it is.
        if (performance.now() - turned.current < FOLD_MS) setDrawn(next);
        return next;
      });
      onResting(next.row);
    };
    measure();
    // Before the browser paints, so a row that was just added is never seen cut.
    const observer = new ResizeObserver(() => flushSync(measure));
    for (const node of [whole.current, row.current]) if (node) observer.observe(node);
    return () => observer.disconnect();
  }, [onResting]);

  useLayoutEffect(() => {
    // Reading the height settles the new one before the transition is back.
    void bar.current?.offsetHeight;
    setDrawn(size);
  }, [size]);

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      if (mark.current) setStuck(window.matchMedia(STICKS).matches && mark.current.getBoundingClientRect().top < top - SLACK);
    };
    const later = () => {
      if (!frame) frame = window.requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", later, { passive: true });
    window.addEventListener("resize", later);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", later);
      window.removeEventListener("resize", later);
    };
  }, [top]);

  // The page scrolls with keys too, and what has the focus stays in sight.
  useLayoutEffect(() => turn(stuck && typing()), [stuck, turn, typing]);

  // Open over the cards, it closes with a press outside it or with Escape.
  useEffect(() => {
    if (!stuck || !open) return;
    const onDown = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && !bar.current?.contains(event.target)) turn(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (bar.current?.contains(document.activeElement)) (document.activeElement as HTMLElement | SVGElement).blur();
      turn(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [stuck, open, turn]);

  function onPointerMove(event: PointerEvent) {
    // A press that comes from outside is a card being dragged.
    if (event.pointerType !== "mouse" || event.buttons !== 0) return;
    hovered.current = true;
    if (!stuck) return;
    // The button of the row is pressed where it is, so the row does not leave from under the mouse.
    if (folded && (event.target as Element).closest("button")) window.clearTimeout(timer.current);
    else turn(true, open ? 0 : REST_MS);
  }

  function onPointerLeave(event: PointerEvent) {
    if (event.pointerType !== "mouse") return;
    hovered.current = false;
    if (stuck) turn(false, LEAVE_MS);
  }

  function onFocus(event: FocusEvent) {
    if (stuck && event.target.matches(":focus-visible")) turn(true);
  }

  function onBlur(event: FocusEvent) {
    if (stuck && !hovered.current && !event.currentTarget.contains(event.relatedTarget)) turn(false, LEAVE_MS);
  }

  function toggleCompare() {
    onCompare(points.length > 0 ? [] : [range.from, range.to], true);
    // The points are placed on the timeline.
    if (points.length === 0) turn(true);
  }

  const [low, high] = [dayNumber(extent.from), dayNumber(extent.to)];
  const at = (date: string) => Math.max(0, Math.min(100, ((dayNumber(date) - low) / Math.max(1, high - low)) * 100));

  return (
    <>
      <div ref={mark} aria-hidden="true" />
      <div className="pointer-events-none z-[35] md:sticky" style={{ top, minHeight: size.whole || undefined }}>
        <div
          ref={bar}
          data-folded={folded}
          // On a phone it never folds, and its height is its own.
          style={{ height: size.row === 0 ? undefined : folded ? size.row : size.whole }}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
          onFocus={onFocus}
          onBlur={onBlur}
          className={`pointer-events-auto relative overflow-clip border-y border-[var(--border)] bg-[var(--page)]/95 backdrop-blur-sm ${drawn === size ? `transition-[height] ${FOLD}` : ""}`}
        >
          <div ref={whole} className={`${ECONOMY_SHELL} py-2 ${folded ? "pointer-events-none" : ""}`}>
            {children}
          </div>

          <div
            ref={row}
            aria-hidden="true"
            // A press here must not take the focus into what is hidden from a screen reader.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => turn(true)}
            className={`absolute inset-x-0 top-0 cursor-pointer bg-[var(--page)] transition-[translate,visibility] ${FOLD} max-md:hidden ${
              folded ? "" : "pointer-events-none invisible -translate-y-full"
            }`}
          >
            <div className={ECONOMY_SHELL}>
              <div className="relative flex h-11 items-center gap-x-3 whitespace-nowrap text-xs tabular-nums text-[var(--muted-strong)] lg:gap-x-5">
                <span className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--muted)]" />
                  {formatDay(dayNumber(range.from), locale)} – {formatDay(dayNumber(range.to), locale)}
                </span>
                {points.map((date, position) => (
                  <span key={position} className="flex items-center gap-1 text-[11px] lg:gap-1.5 lg:text-xs">
                    <PointBadge at={position} />
                    {formatDay(dayNumber(date), locale)}
                  </span>
                ))}
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(event) => {
                    event.stopPropagation();
                    toggleCompare();
                  }}
                  className={`ml-auto inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--panel-strong)] pointer-coarse:h-10 ${FOCUS_RING}`}
                >
                  {points.length > 0 ? <X className="h-3.5 w-3.5" /> : <GitCompareArrows className="h-3.5 w-3.5" />}
                  {points.length > 0 ? c.endShort : c.start}
                </button>

                {/* The whole timeline as a line: the range, and where each point is. */}
                <span className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-sm bg-[var(--panel-strong)]">
                  <span className="absolute inset-y-0 min-w-[2px] bg-[var(--accent)] opacity-50" style={{ left: `${at(range.from)}%`, width: `${at(range.to) - at(range.from)}%` }} />
                  {points.map((date, position) => (
                    <span key={position} className="absolute bottom-0 h-[7px] w-[3px] -translate-x-1/2 rounded-t-sm" style={{ left: `${at(date)}%`, background: fillOf(position) }} />
                  ))}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
