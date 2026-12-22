import { RESTRICTED_SERIES } from "./catalog.js";
import { MAX_WIDGETS, dashboardFromUnknown, normalizeWidget, type DashboardState } from "./dashboard.js";

/**
 * Panels a person saves in their account. The worker that stores them and the page that
 * opens them read the same rules here: the limits, what a check took out of a panel, which
 * series can never be stored, and where the range of a panel that follows the data ends.
 */

/** Panels one person can have saved at once. */
export const MAX_SAVED_PANELS = 50;
export const MAX_PANEL_TITLE = 120;
export const MAX_PANEL_NOTE = 500;
/** The stored state, as JSON, in bytes. */
export const MAX_PANEL_STATE_BYTES = 64 * 1024;

/**
 * The id of the person a page believes is signed in, on each of its requests to `/api/economy/me/*`. Somebody else can
 * have signed in from another tab since: the cookie is then theirs and the page is not, and the worker refuses.
 */
export const PERSON_HEADER = "x-ciutatis-person";

/** What a check left out of a panel. All zero when nothing was lost. */
export interface DroppedParts {
  /** Widgets that are not in the panel any more. */
  widgets: number;
  /** Widgets that stayed and lost a part: a series, a layer, a setting this version does not know. */
  changed: number;
  /** The comparison of dates lost a date, or was removed. */
  compare: boolean;
}

export const NOTHING_DROPPED: DroppedParts = { widgets: 0, changed: 0, compare: false };

export const lostSomething = (dropped: DroppedParts): boolean => dropped.widgets > 0 || dropped.changed > 0 || dropped.compare;

/** The same JSON for the same content, whatever the order its keys were written in. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : item,
  );
}

/**
 * Reads a panel with the package's own validation, and says what the validation took out.
 * `dashboardFromUnknown` alone drops in silence, which is right for a link somebody typed
 * and wrong for a panel its owner expects to find whole. Null when it is not a panel.
 */
export function checkDashboard(value: unknown, known?: (id: string) => boolean): { state: DashboardState; dropped: DroppedParts } | null {
  const state = dashboardFromUnknown(value, known);
  if (!state) return null;
  const raw = value as { widgets?: unknown; compare?: unknown };
  const widgets = Array.isArray(raw.widgets) ? raw.widgets : [];
  let changed = 0;
  for (const draft of widgets.slice(0, MAX_WIDGETS)) {
    const kept = normalizeWidget(draft, "w1", known);
    if (kept && canonicalJson({ ...(draft as object), id: "w1" }) !== canonicalJson(kept)) changed += 1;
  }
  return {
    state,
    dropped: {
      widgets: widgets.length - state.widgets.length,
      changed,
      compare: raw.compare != null && canonicalJson(raw.compare) !== canonicalJson(state.compare),
    },
  };
}

/**
 * The series of a panel that can be read in private and never stored or published (BYMA's
 * indices). It looks at every text of the input as it came, before any validation: in a
 * series, an operation, a formula, a layer, or a key this version does not know. The titles
 * a person writes are not looked at, because a title names no series.
 */
export function restrictedSeriesIn(value: unknown): string[] {
  const found = new Set<string>();
  const walk = (item: unknown): void => {
    if (typeof item === "string") {
      for (const series of RESTRICTED_SERIES) if (item.includes(series.id)) found.add(series.id);
    } else if (Array.isArray(item)) {
      for (const part of item) walk(part);
    } else if (item && typeof item === "object") {
      for (const [key, part] of Object.entries(item)) {
        if (key !== "title") walk(part);
        else if (typeof part !== "string") walk(part);
      }
    }
  };
  walk(value);
  return [...found];
}

/** True when a panel saved now should follow the data: its range ends at the last published date, or past it. */
export const endsAtLatest = (state: DashboardState, latest: string): boolean => state.range.to >= latest;

/**
 * The panel as it opens today. One that follows the data ends at the last published date of
 * the day it is opened. Its start stays where its owner put it, so the range gets longer.
 * One that does not follow opens as it was saved. The end never moves back: a snapshot older
 * than the panel, which a cache can give, leaves it alone.
 */
export function followLatest(state: DashboardState, follows: boolean, latest: string): DashboardState {
  if (!follows || state.range.to >= latest) return state;
  return { ...state, range: { from: state.range.from, to: latest } };
}
