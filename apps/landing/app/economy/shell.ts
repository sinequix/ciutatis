/**
 * The one container of the economy route: site header, title line, timeline,
 * views, grid and footer all take it, so their edges line up at every width.
 * It is a file of its own because the site header imports it, and the header
 * must not pull the panel's code into every page.
 */
export const ECONOMY_SHELL = "mx-auto w-full min-w-0 max-w-[112rem] px-3 sm:px-5 lg:px-6";

/** The same visible focus on every control of the shell. */
export const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]";

export function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** `html` scrolls smoothly by default in globals.css, so "auto" is not still: a reader who asked for less motion needs "instant". */
export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? "instant" : "smooth";
}

const EDGE = 16;
/** Longer than any smooth scroll a browser makes. For the browsers without `scrollend`. */
const SCROLL_TIMEOUT_MS = 1100;

/**
 * Brings a card into the part of the window that `covered` pixels of sticky
 * bars leave free, and calls `arrived` when the page stops. A card that is
 * already whole on screen does not move. Returns what cancels the wait.
 */
export function revealCard(widgetId: string, covered: number, arrived: () => void): () => void {
  const card = document.getElementById(`economy-widget-${widgetId}`);
  if (!card) return () => {};
  const box = card.getBoundingClientRect();
  const room = window.innerHeight - covered;
  if (box.top >= covered && box.bottom <= window.innerHeight) {
    arrived();
    return () => {};
  }
  // A card that fits goes to the middle of the free part. A taller one starts right under the bars.
  const margin = Math.max(EDGE, (room - box.height) / 2);
  const limit = document.documentElement.scrollHeight - window.innerHeight;
  const top = Math.max(0, Math.min(limit, window.scrollY + box.top - covered - margin));
  if (Math.abs(top - window.scrollY) < 2) {
    arrived();
    return () => {};
  }
  let timer = 0;
  const stop = () => {
    window.clearTimeout(timer);
    document.removeEventListener("scrollend", done);
  };
  const done = () => {
    stop();
    arrived();
  };
  timer = window.setTimeout(done, SCROLL_TIMEOUT_MS);
  document.addEventListener("scrollend", done);
  window.scrollTo({ top, behavior: scrollBehavior() });
  return stop;
}
