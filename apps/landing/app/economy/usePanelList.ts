import { useCallback, useLayoutEffect, useRef, useState } from "react";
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
  /** The session is another person's by now, and the account did nothing. The page has to ask who is here. */
  onOtherPerson?: () => void;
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
    setBusy(null);
    setGone(null);
    setSaid(null);
  }
  // What an answer that took a while finds when it arrives: whose list this is, and what the page does with it.
  const latest = useRef({ owner, events });
  useLayoutEffect(() => {
    latest.current = { owner, events };
  });
  /** Somebody else came while the answer to `owner` was on its way: what it says is stored for them, and not drawn. */
  const replaced = () => latest.current.owner !== owner;

  const failed = useCallback((reason: Failure) => {
    setFailure(reason);
    if (reason === "signed-out") latest.current.events.onSignedOut?.();
    if (reason !== "other-person") return;
    // Whoever is here now has no business with these titles.
    setList(null);
    setGone(null);
    latest.current.events.onOtherPerson?.();
  }, []);

  /** `person` is given right after a sign-in, before the page has drawn it. */
  const refresh = useCallback(
    async (person = owner) => {
      if (!person) return;
      const turn = ++asked.current;
      const answer = await listPanels(person);
      // A later question already has a later answer, and the list of one person is not for another.
      if (turn !== asked.current || latest.current.owner !== person) return;
      if (answer.ok) {
        setList(answer.data);
        setFailure(null);
      } else if (answer.failure === "other-person") failed(answer.failure);
      else setFailure(answer.failure);
    },
    [owner, failed],
  );

  const start = (id: string) => {
    asked.current += 1;
    setBusy(id);
    setFailure(null);
    setSaid(null);
  };

  async function rename(panel: SavedSummary, title: string): Promise<boolean> {
    if (!owner) return false;
    start(panel.id);
    const answer = await changePanel(owner, panel.id, { updatedAt: panel.updatedAt, title });
    if (answer.ok) {
      const next = shelfRenamed(readKey(SHELF_KEY), owner, panel.id, answer.data.panel.title, panel.updatedAt, answer.data.panel.updatedAt);
      if (next) writeKey(SHELF_KEY, next);
    }
    if (replaced()) return false;
    setBusy(null);
    if (!answer.ok) {
      if (answer.failure === "conflict" || answer.failure === "not-found") await refresh();
      failed(answer.failure);
      return false;
    }
    const { state: _state, ...changed } = answer.data.panel;
    setList((now) => now && { ...now, panels: now.panels.map((item) => (item.id === panel.id ? changed : item)) });
    events.onRenamed?.(changed, panel.updatedAt);
    setSaid({ kind: "renamed", title: changed.title });
    return true;
  }

  async function remove(panel: SavedSummary): Promise<boolean> {
    if (!owner) return false;
    start(panel.id);
    events.onRemoving?.();
    const answer = await deletePanel(owner, panel.id);
    // Already deleted from somewhere else is what was asked for.
    if (!answer.ok && answer.failure !== "not-found") {
      if (replaced()) return false;
      setBusy(null);
      failed(answer.failure);
      return false;
    }
    const stored = readKey(SHELF_KEY);
    const copy = readShelf(stored, owner).copies[panel.id] ?? null;
    writeKey(SHELF_KEY, shelfWithout(stored, owner, panel.id));
    if (replaced()) return false;
    setBusy(null);
    setList((now) => now && { ...now, panels: now.panels.filter((item) => item.id !== panel.id) });
    setGone({ panel, copy });
    events.onRemoved?.(panel.id);
    return true;
  }

  /** Takes back the last deletion, with the edits that were not saved. */
  async function restore(): Promise<boolean> {
    if (!owner || !gone) return false;
    start(gone.panel.id);
    const answer = await restorePanel(owner, gone.panel.id);
    if (answer.ok && gone.copy) writeKey(SHELF_KEY, shelfWith(readKey(SHELF_KEY), owner, gone.panel.id, gone.copy));
    if (replaced()) return false;
    setBusy(null);
    if (!answer.ok) {
      failed(answer.failure);
      return false;
    }
    setList((now) => now && { ...now, panels: [...now.panels, answer.data].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) });
    setGone(null);
    events.onRestored?.(answer.data.id);
    setSaid({ kind: "restored", title: answer.data.title });
    return true;
  }

  return { list, failure, busy, gone, said, refresh, rename, remove, restore };
}

export type PanelListState = ReturnType<typeof usePanelList>;
