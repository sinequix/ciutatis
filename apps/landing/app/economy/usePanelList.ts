import { useCallback, useRef, useState } from "react";
import { SHELF_KEY, readShelf, shelfRenamed, shelfWith, shelfWithout, type PanelCopy, type SavedSummary } from "./saved";
import { changePanel, deletePanel, listPanels, restorePanel, type Failure, type PanelList } from "./saved-api";

/** The storage can be blocked. Reading it is then the same as finding nothing. */
export function readKey(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** False when the browser did not keep it: the storage is full or blocked. */
export function writeKey(key: string, value: string | null): boolean {
  try {
    if (value == null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export interface PanelListEvents {
  /** Before a panel is deleted: the page stores the edits it still has in hand. */
  onRemoving?: () => void;
  onRemoved?: (id: string) => void;
  onRestored?: (id: string) => void;
  onRenamed?: (panel: SavedSummary, from: string) => void;
  onSignedOut?: () => void;
}

/** The list of panels of the person who is signed in, and what can be done from it. The panel and the account page share it. */
export function usePanelList(owner: string | null, events: PanelListEvents = {}) {
  const [list, setList] = useState<PanelList | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  /** The panel something is being done to. */
  const [busy, setBusy] = useState<string | null>(null);
  const [gone, setGone] = useState<{ panel: SavedSummary; copy: PanelCopy | null } | null>(null);
  const [said, setSaid] = useState<{ kind: "renamed" | "restored"; title: string } | null>(null);
  const asked = useRef(0);
  // Another person signed in: the titles of the one before are not theirs to see, nor to take back.
  const [whose, setWhose] = useState(owner);
  if (whose !== owner) {
    setWhose(owner);
    setList(null);
    setFailure(null);
    setGone(null);
    setSaid(null);
  }

  const refresh = useCallback(async () => {
    const turn = ++asked.current;
    const answer = await listPanels();
    // A later question already has a later answer.
    if (turn !== asked.current) return;
    if (answer.ok) setList(answer.data);
    setFailure(answer.ok ? null : answer.failure);
  }, []);

  const start = (id: string) => {
    asked.current += 1;
    setBusy(id);
    setFailure(null);
    setSaid(null);
  };

  const failed = (reason: Failure) => {
    setFailure(reason);
    if (reason === "signed-out") events.onSignedOut?.();
  };

  async function rename(panel: SavedSummary, title: string): Promise<boolean> {
    start(panel.id);
    const answer = await changePanel(panel.id, { updatedAt: panel.updatedAt, title });
    setBusy(null);
    if (!answer.ok) {
      if (answer.failure === "conflict" || answer.failure === "not-found") await refresh();
      failed(answer.failure);
      return false;
    }
    const { state: _state, ...changed } = answer.data.panel;
    setList((now) => now && { ...now, panels: now.panels.map((item) => (item.id === panel.id ? changed : item)) });
    if (owner) {
      const next = shelfRenamed(readKey(SHELF_KEY), owner, panel.id, changed.title, panel.updatedAt, changed.updatedAt);
      if (next) writeKey(SHELF_KEY, next);
    }
    events.onRenamed?.(changed, panel.updatedAt);
    setSaid({ kind: "renamed", title: changed.title });
    return true;
  }

  async function remove(panel: SavedSummary): Promise<boolean> {
    start(panel.id);
    events.onRemoving?.();
    const answer = await deletePanel(panel.id);
    setBusy(null);
    // Already deleted from somewhere else is what was asked for.
    if (!answer.ok && answer.failure !== "not-found") {
      failed(answer.failure);
      return false;
    }
    const stored = readKey(SHELF_KEY);
    const copy = owner ? (readShelf(stored, owner).copies[panel.id] ?? null) : null;
    if (owner) writeKey(SHELF_KEY, shelfWithout(stored, owner, panel.id));
    setList((now) => now && { ...now, panels: now.panels.filter((item) => item.id !== panel.id) });
    setGone({ panel, copy });
    events.onRemoved?.(panel.id);
    return true;
  }

  /** Takes back the last deletion, with the edits that were not saved. */
  async function restore(): Promise<boolean> {
    if (!gone) return false;
    start(gone.panel.id);
    const answer = await restorePanel(gone.panel.id);
    setBusy(null);
    if (!answer.ok) {
      failed(answer.failure);
      return false;
    }
    if (owner && gone.copy) writeKey(SHELF_KEY, shelfWith(readKey(SHELF_KEY), owner, gone.panel.id, gone.copy));
    setList((now) => now && { ...now, panels: [...now.panels, answer.data].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) });
    setGone(null);
    events.onRestored?.(answer.data.id);
    setSaid({ kind: "restored", title: answer.data.title });
    return true;
  }

  return { list, failure, busy, gone, said, refresh, rename, remove, restore };
}

export type PanelListState = ReturnType<typeof usePanelList>;
