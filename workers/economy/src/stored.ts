import { checkDashboard, type DashboardState, type DroppedParts } from "@ciutatis/economy";

import { Refusal } from "./http.js";

/**
 * A panel as the database has it, read again before it goes anywhere. It was checked when it was saved, but a later version
 * of the validation can refuse what an earlier one took. Null then: its owner has to be told, and not shown an error of ours.
 */
export function readStoredPanel(json: string, known?: (id: string) => boolean): { state: DashboardState; dropped: DroppedParts } | null {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  return checkDashboard(value, known);
}

/** It names the panel, so the page can say which one it is. It can still be renamed, deleted and written over. */
export const unreadable = (id: string, title: string) => new Refusal(422, "unreadable", "the stored panel cannot be read", { id, title });
