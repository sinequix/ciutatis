import { useLayoutEffect, useMemo, useRef } from "react";
import { keepComparePoints, type KeptPoint } from "@ciutatis/economy";

/**
 * What a point of a comparison looks like, on the timeline and on every card:
 * a letter in date order and its colour. The colours are one ramp of the
 * site's tokens, from the oldest date (light) to the newest (dark), so they
 * also say the order. Colour never goes alone: the letter is always beside it.
 */
export const POINT_LETTERS = ["A", "B", "C", "D"] as const;

export const POINT_FILL = [
  "color-mix(in srgb, var(--accent) 75%, white)",
  "color-mix(in srgb, var(--accent) 70%, var(--ink))",
  "var(--success)",
  "var(--ink)",
] as const;

/** The letter over each fill. */
export const POINT_TEXT = ["var(--ink)", "var(--panel)", "var(--panel)", "var(--panel)"] as const;

export const letterOf = (position: number): string => POINT_LETTERS[position] ?? "";
export const fillOf = (position: number): string => POINT_FILL[position] ?? "var(--muted)";

/** `label` reads the letter aloud where no text beside it does. */
export function PointBadge({ at, label }: { at: number; label?: string }) {
  return (
    <span
      className="inline-grid h-4 w-4 shrink-0 place-items-center rounded-sm text-[9px] font-bold leading-none transition-colors duration-300 motion-reduce:transition-none"
      style={{ background: fillOf(at), color: POINT_TEXT[at] }}
      {...(label ? { role: "img", "aria-label": label } : {})}
    >
      {letterOf(at)}
    </span>
  );
}

/** The points with a number that follows each one when it moves, for React keys: a mark then slides to its new place instead of being drawn again. */
export function useKeptPoints(dates: string[]): KeptPoint[] {
  const last = useRef<KeptPoint[]>([]);
  const key = dates.join();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` holds every date.
  const kept = useMemo(() => keepComparePoints(last.current, dates), [key]);
  useLayoutEffect(() => {
    last.current = kept;
  }, [kept]);
  return kept;
}
