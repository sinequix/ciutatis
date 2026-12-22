import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { animate, motion, useReducedMotion } from "motion/react";

/**
 * The panel's motion. Each effect marks a change the reader made: a chart
 * drawn again for new dates, a figure that moved, a card the chat points at.
 * Nothing here runs while the pointer moves over a chart, and with reduced
 * motion every element goes straight to where it ends.
 */

const EASE_OUT = [0.22, 1, 0.36, 1] as const;

type Playing = { stop: () => void };

interface Reveal {
  /** The rectangle of a clip path that covers the drawing. It opens from its left edge. */
  clip: RefObject<SVGRectElement | null>;
  /** What belongs to the end of the line: its marker and the labels past it. It appears when the line arrives. */
  tail: RefObject<SVGGElement | null>;
}

/**
 * Draws a chart from left to right when it first appears, and again when its
 * dates change. `replay` is false while the reader drags the timeline: the
 * chart then follows the drag as it is, instead of starting over at each step.
 *
 * `after` is the key of a drawing this one continues, such as the line a
 * forecast starts from. When that one plays, this one waits for it. When only
 * this one changes, it plays at once.
 */
export function useReveal(ready: boolean, rangeKey: string, replay: boolean, after?: string): Reveal {
  const clip = useRef<SVGRectElement | null>(null);
  const tail = useRef<SVGGElement | null>(null);
  const shown = useRef<string | null>(null);
  const followed = useRef<string | undefined>(undefined);
  const playing = useRef<Playing | null>(null);
  const still = useReducedMotion();

  // React owns the size of the rectangle. The effect only adds a transform on top, and takes it away when it ends.
  function paint(progress: number) {
    const rect = clip.current;
    if (rect) {
      if (progress >= 1) rect.removeAttribute("transform");
      else rect.setAttribute("transform", `translate(${rect.x.baseVal.value * (1 - progress)} 0) scale(${progress} 1)`);
    }
    if (tail.current) tail.current.style.opacity = progress >= 1 ? "" : String(Math.max(0, (progress - 0.8) / 0.2));
  }

  useLayoutEffect(() => {
    if (!ready || shown.current === rangeKey) return;
    const first = shown.current === null;
    const waits = followed.current !== after;
    shown.current = rangeKey;
    followed.current = after;
    playing.current?.stop();
    playing.current = null;
    paint(1);
    if (still || (!first && !replay) || (!clip.current && !tail.current)) return;
    paint(0);
    const duration = first ? 0.9 : 0.65;
    playing.current = animate(0, 1, {
      duration,
      // The line slows down as it arrives, so what follows it starts a little before it stops.
      delay: waits ? duration * 0.7 : 0,
      ease: EASE_OUT,
      onUpdate: paint,
      onComplete: () => {
        playing.current = null;
        paint(1);
      },
    });
  }, [ready, rangeKey, replay, still, after]);

  useEffect(
    () => () => {
      playing.current?.stop();
      playing.current = null;
      shown.current = null;
      followed.current = undefined;
    },
    [],
  );

  return { clip, tail };
}

/** A figure that counts from the last one shown to the new one. The first time it counts from `from`. */
export function CountUp({ value, from, format, live }: { value: number; from: number; format: (value: number) => string; live: boolean }) {
  const node = useRef<HTMLSpanElement | null>(null);
  const shown = useRef<number | null>(null);
  const write = useRef(format);
  write.current = format;
  const still = useReducedMotion();

  useLayoutEffect(() => {
    const target = node.current;
    if (!target) return;
    const start = shown.current ?? from;
    if (still || !live || !Number.isFinite(start) || !Number.isFinite(value) || start === value) {
      shown.current = value;
      target.textContent = write.current(value);
      return;
    }
    target.textContent = write.current(start);
    const playing = animate(start, value, {
      duration: 0.7,
      ease: EASE_OUT,
      onUpdate: (current) => {
        shown.current = current;
        target.textContent = write.current(current);
      },
      onComplete: () => {
        shown.current = value;
        target.textContent = write.current(value);
      },
    });
    return () => playing.stop();
    // `from` only matters the first time, and a new format function is not a new figure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, live, still]);

  return (
    <>
      <span ref={node} aria-hidden="true">
        {format(value)}
      </span>
      <span className="sr-only">{format(value)}</span>
    </>
  );
}

/** The ring a card plays when something points at it. A new `tick` plays it again. */
export function HighlightRing({ tick }: { tick: number }) {
  const still = useReducedMotion();
  const shape = "pointer-events-none absolute -inset-px z-10 rounded-md border-2 border-[var(--accent)]";
  if (still) return <span aria-hidden="true" className={shape} />;
  return (
    <motion.span
      key={tick}
      aria-hidden="true"
      className={shape}
      initial={{ opacity: 0, boxShadow: "0 0 0 0px var(--accent-soft)" }}
      animate={{
        opacity: [0, 1, 1, 1, 0],
        boxShadow: ["0 0 0 0px var(--accent-soft)", "0 0 0 7px var(--accent-soft)", "0 0 0 1px var(--accent-soft)", "0 0 0 6px var(--accent-soft)", "0 0 0 0px var(--accent-soft)"],
      }}
      transition={{ duration: 2.2, times: [0, 0.14, 0.4, 0.6, 1], ease: "easeInOut" }}
    />
  );
}
