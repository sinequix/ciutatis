import { applyActions, type DashboardAction, type DashboardState, type WidgetSpec } from "@ciutatis/economy";
import type { Serials } from "./views";

/** What a reply did to one widget. The names are those of the actions, so the labels are too. */
export type ChangeKind = "addWidget" | "duplicateWidget" | "mergeWidgets" | "updateWidget" | "moveWidget";

/** A widget a reply changed, with the number that tells it from a later widget with the same id. */
export interface ChangedWidget {
  id: string;
  serial: number;
  kind: ChangeKind;
}

export interface PanelChanges {
  widgets: ChangedWidget[];
  removed: number;
}

/**
 * The widgets a reply added, changed or moved, and how many it removed, read
 * from the panel before and after its actions. The actions only say which kind
 * of change it was: an action that did nothing leaves no trace here.
 */
export function panelChanges(before: DashboardState, after: DashboardState, actions: DashboardAction[], serials: Serials, known: (id: string) => boolean): PanelChanges {
  // A view loaded whole is one change, not twenty new widgets. What came after it is compared with that view.
  const whole = actions.findLastIndex((action) => action.type === "replaceWidgets" || action.type === "load");
  const base = whole >= 0 ? applyActions(before, actions.slice(0, whole + 1), known) : before;
  const rest = actions.slice(whole + 1);

  // A reply that takes the last widget out and adds another gives the new one the same id. Only a widget that was there
  // after every action is the same widget.
  const same = new Set(base.widgets.map((widget) => widget.id));
  let step = base;
  for (const action of rest) {
    step = applyActions(step, [action], known);
    const ids = new Set(step.widgets.map((widget) => widget.id));
    for (const id of same) if (!ids.has(id)) same.delete(id);
  }

  const old = new Map(base.widgets.filter((widget) => same.has(widget.id)).map((widget) => [widget.id, JSON.stringify(widget)]));
  const merged = new Set(rest.flatMap((action) => (action.type === "mergeWidgets" ? [action.targetId] : [])));
  const absorbed = new Set(rest.flatMap((action) => (action.type === "mergeWidgets" ? [action.sourceId] : [])));
  const named = new Set(rest.flatMap((action) => (action.type === "moveWidget" ? [action.id] : [])));
  const copies = rest.some((action) => action.type === "duplicateWidget") && !rest.some((action) => action.type === "addWidget");

  // Adding or removing a widget shifts the others without moving them: the order is compared among those that stayed.
  const order = (list: WidgetSpec[]) => list.map((widget) => widget.id).filter((id) => same.has(id)).join(" ");
  const reordered = order(base.widgets) !== order(after.widgets);

  const widgets: ChangedWidget[] = [];
  for (const widget of after.widgets) {
    const was = old.get(widget.id);
    const kind: ChangeKind | null =
      was == null
        ? copies
          ? "duplicateWidget"
          : "addWidget"
        : was !== JSON.stringify(widget)
          ? merged.has(widget.id)
            ? "mergeWidgets"
            : "updateWidget"
          : reordered && named.has(widget.id)
            ? "moveWidget"
            : null;
    const serial = serials[widget.id];
    if (kind && serial != null) widgets.push({ id: widget.id, serial, kind });
  }
  const removed = base.widgets.filter((widget) => !same.has(widget.id) && !absorbed.has(widget.id)).length;
  return { widgets, removed };
}
