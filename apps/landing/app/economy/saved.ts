import { MAX_SHARE_TITLE, NOTHING_DROPPED, canonicalJson, checkDashboard, endsAtLatest, followLatest, type DashboardState, type DroppedParts } from "@ciutatis/economy";
import { hasOwnWork, withinLimits, type DraftPanel, type LeftPanel, type OpenedPanel, type PanelHistory, type PanelRules } from "./views";

/**
 * Panels of the reader's account on this page: which edits are not saved yet, what this browser
 * keeps of them, and what opens after a reload. Everything here is a pure function, like
 * `views.ts`. The account itself is behind `saved-api.ts`.
 *
 * Two keys in the browser, and neither one is ever written with the other's panel:
 * - `DRAFT_KEY`: the draft, which needs no account.
 * - `SHELF_KEY`: for each person who signed in on this browser, which of their panels is open,
 *   on what version, and the edits of any of them that are not saved yet.
 */
export const DRAFT_KEY = "ciutatis.economy.panel.v1";
export const SHELF_KEY = "ciutatis.economy.account.v1";

/** A panel as the list of the account gives it. */
export interface SavedSummary {
  id: string;
  title: string;
  note: string;
  followLatest: boolean;
  widgets: number;
  createdAt: string;
  updatedAt: string;
}

/** A panel as the account gives it when it opens or is saved. */
export type SavedPanel = SavedSummary & { state: DashboardState };

/** A panel of the account on this page. */
export interface OpenSaved {
  id: string;
  title: string;
  note: string;
  followLatest: boolean;
  /** The version these edits were made on. A write names it, and the account refuses it when it has another one. */
  updatedAt: string;
  /** As the account has it, with its range at today's last date when it follows the data. */
  saved: DashboardState;
  /** As the reader left it. */
  work: DashboardState;
  /** The version the account has, when it is not the one these edits were made on. */
  newer: string | null;
}

/** Two panels that look the same, whatever ids their widgets have. */
export function sameContent(a: DashboardState, b: DashboardState): boolean {
  if (a === b) return true;
  const key = (state: DashboardState) => canonicalJson({ range: state.range, compare: state.compare, widgets: state.widgets.map((widget) => ({ ...widget, id: "" })) });
  return key(a) === key(b);
}

/** "Cambios sin guardar". */
export const isUnsaved = (panel: OpenSaved): boolean => !sameContent(panel.work, panel.saved);

/** The panel of the account that is on screen. */
export function onScreen(history: PanelHistory): OpenSaved | null {
  const { panel } = history.present;
  return panel == null ? null : (history.panels[panel] ?? null);
}

/** What was on screen when "Guardar" was pressed: a panel of the account, or the draft when `panel` is null, with its content. */
export interface Pressed {
  panel: string | null;
  state: DashboardState;
}

export const pressedOn = (history: PanelHistory): Pressed => ({ panel: history.present.panel, state: history.present.state });

/** The same, of a panel that goes to the account: what was sent, whatever the reader does to it while it travels. */
export const pressedToSave = (panel: OpenSaved): Pressed => ({ panel: panel.id, state: panel.work });

/** Whether that is still what is on screen. The browser's Back button works behind a dialog, and can bring something else. */
export const stillOn = (pressed: Pressed, history: PanelHistory): boolean => pressed.panel === history.present.panel && sameContent(pressed.state, history.present.state);

/** What the dialog that publishes has typed in it. */
export interface ShareFields {
  /** The panel it was typed for. */
  panel: string;
  title: string;
  note: string;
  /** Zero is without an expiry. */
  days: number;
  author: { displayName: string; handle: string; role: string; organization: string };
}

/**
 * What that dialog starts with. What was typed before a sign-in comes back for the same panel. Back can have brought another
 * one behind it, and then only the signature does: that is of the person.
 */
export function shareFieldsFor(typed: ShareFields | null, panel: OpenSaved, author: ShareFields["author"]): ShareFields {
  if (typed?.panel === panel.id) return typed;
  return { panel: panel.id, title: panel.title.slice(0, MAX_SHARE_TITLE), note: "", days: 0, author: typed?.author ?? author };
}

/**
 * What a tab does when it asks again who is here. `believed` is whose panels it has. With nobody signed in those go off the
 * screen: it can be another person who reads it next. Not while the sign-in is open, which says that their panel waits
 * behind it. A session that ran out looks the same as one that was closed.
 */
export function afterLook({ here, believed, signingIn }: { here: string | null; believed: string | null; signingIn: boolean }): "same" | "other" | "signed-out" | "nobody" {
  if (here) return here === believed ? "same" : "other";
  return believed && !signingIn ? "signed-out" : "nobody";
}

// ── What this browser keeps ────────────────────────────────────────────────

/** Edits of a panel that are not in the account. */
export interface PanelCopy {
  title: string;
  updatedAt: string;
  /** The last published date when they were made: a range that ended there still follows the data. */
  latest: string;
  state: unknown;
  /** The tab that wrote them. Another one does not take them away. */
  tab: string;
}

export interface OpenPointer {
  id: string;
  title: string;
  updatedAt: string;
}

interface OwnShelf {
  open: OpenPointer | null;
  /** They were asked what to do with the draft of this browser. It is asked once. */
  asked: boolean;
  copies: Record<string, PanelCopy>;
}

type Shelf = Record<string, OwnShelf>;

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** The stored text is as untrusted as an address: what does not read as a shelf is an empty one. */
function readAll(stored: string | null): Shelf {
  let owners: Record<string, unknown> = {};
  try {
    owners = record(record(stored ? JSON.parse(stored) : null).owners);
  } catch {
    owners = {};
  }
  const shelf: Shelf = {};
  for (const [owner, value] of Object.entries(owners)) {
    const own = record(value);
    const open = record(own.open);
    const copies: Record<string, PanelCopy> = {};
    for (const [id, item] of Object.entries(record(own.copies))) {
      const copy = record(item);
      if (copy.state && text(copy.updatedAt)) copies[id] = { title: text(copy.title), updatedAt: text(copy.updatedAt), latest: text(copy.latest), state: copy.state, tab: text(copy.tab) };
    }
    shelf[owner] = { open: text(open.id) ? { id: text(open.id), title: text(open.title), updatedAt: text(open.updatedAt) } : null, asked: own.asked === true, copies };
  }
  return shelf;
}

const EMPTY: OwnShelf = { open: null, asked: false, copies: {} };

export const readShelf = (stored: string | null, owner: string): OwnShelf => readAll(stored)[owner] ?? EMPTY;

function written(shelf: Shelf, owner: string, own: OwnShelf): string {
  return JSON.stringify({ version: 1, owners: { ...shelf, [owner]: own } });
}

/** The panels of this person with edits that are only in this browser. */
export function unsavedIn(stored: string | null, owner: string): Array<{ id: string; title: string }> {
  return Object.entries(readShelf(stored, owner).copies).map(([id, copy]) => ({ id, title: copy.title }));
}

/**
 * The panel to offer beside what the page opened with: the one that was open the last time, or else one with edits that
 * nobody saved. The second is `chosen`: the reader had gone on from it, so it is offered and it is not what opens next time.
 */
export function leftBehind(stored: string | null, owner: string, notOpened: string | null = null): LeftPanel | null {
  const { open, copies } = readShelf(stored, owner);
  if (open && (copies[open.id] || notOpened === open.id)) return { id: open.id, title: open.title, chosen: false };
  const other = unsavedIn(stored, owner)[0];
  return other ? { ...other, chosen: true } : null;
}

/** Somebody left a panel open or edits behind. It says so without a name: whoever reads it may be another person. */
export function shelfHolds(stored: string | null): { open: boolean; unsaved: boolean } {
  const owners = Object.values(readAll(stored));
  return { open: owners.some((own) => own.open != null), unsaved: owners.some((own) => Object.keys(own.copies).length > 0) };
}

/**
 * What the browser keeps after a change on the page. It starts from what is stored now, and not from what this tab read
 * when it opened, so two tabs with two panels keep the edits of both. Null when there is nothing to write.
 */
export function shelfAfter(stored: string | null, owner: string, history: PanelHistory, tab: string, latest: string): string | null {
  const shelf = readAll(stored);
  const own = shelf[owner] ?? EMPTY;
  const { present, panels } = history;

  const copies = { ...own.copies };
  for (const panel of Object.values(panels)) {
    const there = copies[panel.id];
    // Edits another tab made later stay, unless this panel is the one on screen here.
    const mine = !there || there.tab === tab;
    if (isUnsaved(panel)) {
      if (mine || present.panel === panel.id) copies[panel.id] = { title: panel.title, updatedAt: panel.updatedAt, latest, state: panel.work, tab };
    } else if (mine) {
      delete copies[panel.id];
    }
  }

  const id = present.panel ?? (present.left && !present.left.chosen ? present.left.id : null);
  const panel = id == null ? undefined : panels[id];
  const open = id == null ? null : panel ? { id, title: panel.title, updatedAt: panel.updatedAt } : own.open?.id === id ? own.open : { id, title: present.left?.title ?? "", updatedAt: "" };

  const next: OwnShelf = { ...own, open, copies };
  return canonicalJson(next) === canonicalJson(own) ? null : written(shelf, owner, next);
}

/** Without the edits of a panel: the reader deleted it. */
export function shelfWithout(stored: string | null, owner: string, id: string): string {
  const shelf = readAll(stored);
  const own = shelf[owner] ?? EMPTY;
  const copies = Object.fromEntries(Object.entries(own.copies).filter(([key]) => key !== id));
  return written(shelf, owner, { ...own, open: own.open?.id === id ? null : own.open, copies });
}

/** With them again: the reader took the deletion back. */
export function shelfWith(stored: string | null, owner: string, id: string, copy: PanelCopy): string {
  const shelf = readAll(stored);
  const own = shelf[owner] ?? EMPTY;
  return written(shelf, owner, { ...own, copies: { ...own.copies, [id]: copy } });
}

/** The panel has another name, and with it another version. The edits made on the version that got the name follow it. */
export function shelfRenamed(stored: string | null, owner: string, id: string, title: string, from: string, updatedAt: string): string | null {
  const shelf = readAll(stored);
  const own = shelf[owner] ?? EMPTY;
  const copy = own.copies[id];
  if (!copy && own.open?.id !== id) return null;
  const moved = <T extends { title: string; updatedAt: string }>(item: T): T => ({ ...item, title, updatedAt: item.updatedAt === from ? updatedAt : item.updatedAt });
  return written(shelf, owner, { ...own, open: own.open?.id === id ? moved(own.open) : own.open, copies: copy ? { ...own.copies, [id]: moved(copy) } : own.copies });
}

/** The draft as this tab last read or wrote it. */
export interface DraftOnDisk {
  /** Undefined until this tab writes one, when what it opened with was not the draft as it is on screen. */
  draft: DraftPanel | null | undefined;
  text: string | null;
}

/**
 * What to do with the stored draft after a change on the page: the text to write, null to take it away, undefined to
 * leave it. A tab on a panel of the account does not write the draft it opened with over the one another tab changed
 * since, and does not take away a draft that is not the one it saved.
 */
export function draftAfter(stored: string | null, last: DraftOnDisk, draft: DraftPanel | null): string | null | undefined {
  if (last.draft !== undefined && (last.draft === draft || (last.draft && draft && last.draft.state === draft.state && last.draft.view === draft.view))) return undefined;
  if (draft) return JSON.stringify({ ...draft.state, view: draft.view });
  return stored != null && stored === last.text ? null : undefined;
}

/** Whether a stored draft has nothing in it this page can show: a damaged text, or widgets of which none is known here. */
function cannotRead(stored: string | null, rules: PanelRules): boolean {
  if (!stored) return false;
  try {
    const checked = checkDashboard(JSON.parse(stored), rules.known);
    return !checked || (checked.state.widgets.length === 0 && checked.dropped.widgets > 0);
  } catch {
    return true;
  }
}

/**
 * The draft the page starts with, and what this tab knows of the stored one. `opened` is what the address and the stored
 * draft give, and `panel` says that a panel of the account is on screen in its place.
 *
 * A draft that cannot be read is `lost`: the page says so, and what opened in its place is not written over it until the
 * reader changes something. When the draft is what opens, it is stored again as it is on screen.
 */
export function draftAtStart(opened: OpenedPanel, stored: string | null, panel: boolean, rules: PanelRules): { draft: DraftPanel | null; disk: DraftOnDisk; lost: boolean } {
  const lost = cannotRead(stored, rules);
  const shown: DraftPanel = { state: opened.state, view: opened.view };
  const draft = opened.kept ?? (panel && stored && !lost ? shown : null);
  const known = lost ? (panel ? null : shown) : panel || opened.kept ? draft : undefined;
  return { draft, disk: { draft: known, text: stored }, lost };
}

export function shelfAsked(stored: string | null, owner: string): string {
  const shelf = readAll(stored);
  return written(shelf, owner, { ...(shelf[owner] ?? EMPTY), asked: true });
}

// ── Opening and saving ─────────────────────────────────────────────────────

export const copyOf = (panel: OpenSaved, latest: string, tab: string): PanelCopy => ({ title: panel.title, updatedAt: panel.updatedAt, latest, state: panel.work, tab });

const plus = (a: DroppedParts, b: DroppedParts): DroppedParts => ({ widgets: a.widgets + b.widgets, changed: a.changed + b.changed, compare: a.compare || b.compare });

/**
 * A panel of the account, ready to open. With edits of this browser that were not saved, those are what opens. Edits
 * made on an older version than the account has now keep the version they were made on, so saving them asks first.
 * Null when what came is not a panel.
 */
export function settled(panel: SavedPanel, copy: PanelCopy | null, rules: PanelRules, latest: string, dropped: DroppedParts = NOTHING_DROPPED): { panel: OpenSaved; dropped: DroppedParts } | null {
  const checked = checkDashboard(panel.state, rules.known);
  if (!checked) return null;
  // Following the data and fitting the snapshot are not edits, so both go in what the edits are compared with.
  const saved = withinLimits(followLatest(checked.state, panel.followLatest, latest), rules.limits);
  const edited = copy ? checkDashboard(copy.state, rules.known) : null;
  let work = saved;
  if (copy && edited) {
    const follows = panel.followLatest && endsAtLatest(edited.state, copy.latest);
    const state = withinLimits(followLatest(edited.state, follows, latest), rules.limits);
    if (!sameContent(state, saved)) work = state;
  }
  const own = work !== saved;
  const { id, title, note, followLatest: follows, updatedAt } = panel;
  return {
    panel: { id, title, note, followLatest: follows, updatedAt: own && copy ? copy.updatedAt : updatedAt, saved, work, newer: own && copy && copy.updatedAt !== updatedAt ? updatedAt : null },
    dropped: plus(dropped, own && edited ? edited.dropped : checked.dropped),
  };
}

/**
 * Edits of a panel that is no longer in the account: deleted from another tab or device. They open on their own, all of
 * them not saved, so the reader can save them as a new panel. Null when the copy is not a panel.
 */
export function settledAlone(id: string, copy: PanelCopy, rules: PanelRules, latest: string): { panel: OpenSaved; dropped: DroppedParts } | null {
  const checked = checkDashboard(copy.state, rules.known);
  if (!checked) return null;
  const follows = endsAtLatest(checked.state, copy.latest);
  const work = withinLimits(followLatest(checked.state, follows, latest), rules.limits);
  return { panel: { id, title: copy.title, note: "", followLatest: follows, updatedAt: copy.updatedAt, saved: { ...work, compare: null, widgets: [] }, work, newer: null }, dropped: checked.dropped };
}

/** What "Guardar" sends for a panel that is already in the account: the version it was edited from goes with it. */
export function saveBody(panel: OpenSaved, latest: string): { updatedAt: string; state: DashboardState; followLatest: boolean } {
  // A reader who moved the end back wants it there the next time.
  return { updatedAt: panel.updatedAt, state: panel.work, followLatest: panel.followLatest && endsAtLatest(panel.work, latest) };
}

/** The question of the first sign-in: whether the draft of this browser goes to the account. Nothing is sent without an answer. */
export function asksAboutDraft(stored: string | null, owner: string, draft: DraftPanel | null, rules: PanelRules): boolean {
  return draft != null && hasOwnWork(draft.state.widgets, rules) && !readShelf(stored, owner).asked;
}
