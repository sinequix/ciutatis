import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch } from "react";
import { lostSomething, type DashboardState, type DroppedParts } from "@ciutatis/economy";
import { readSession, type AccountUser, type Session } from "../../lib/account";
import type { Locale } from "../../lib/routes";
import {
  DRAFT_KEY,
  SHELF_KEY,
  afterLook,
  asksAboutDraft,
  draftAfter,
  isUnsaved,
  leftBehind,
  onScreen,
  pressedOn,
  pressedToSave,
  readShelf,
  saveBody,
  settled,
  settledAlone,
  shelfAfter,
  shelfAsked,
  shelfHolds,
  stillOn,
  unsavedIn,
  type DraftOnDisk,
  type OpenSaved,
  type Pressed,
  type SavedSummary,
  type ShareFields,
} from "./saved";
import { SAVING, changePanel, createPanel, readPanel, type Failure } from "./saved-api";
import { SAVED_COPY } from "./saved-copy";
import { readKey, usePanelList, writeKey } from "./usePanelList";
import { hasOwnWork, hasPanelQuery, readSaved, readView, type DraftPanel, type PanelHistory, type PanelHistoryAction, type PanelRules } from "./views";

/**
 * The panels of the account on the economy page: the calls, the dialogs and the two keys of the
 * browser. What each step does to the draft and to an open panel is in `views.ts` and `saved.ts`.
 *
 * The account is written from two places here, `put` and `create`, and both run only from a press of
 * the reader: "Guardar", the save dialog, "Guardar encima", or signing in to finish one of them.
 */

/** Why a panel that the address names, or that was open the last time, is not on screen. */
export interface NotOpened {
  /** Null when the session could not be read, so the page does not know which one it was. */
  id: string | null;
  title: string;
  why: Failure | "left-behind";
}

/** What the page opened with. */
export interface Opening {
  session: Session | Promise<Session>;
  panel: OpenSaved | null;
  dropped: DroppedParts | null;
  notOpened: NotOpened | null;
  /** The panel is still being looked for, and the page opens without it. `id` is the one in the address, if it names one. */
  late: { id: string | null; found: Promise<Opening> } | null;
}

/** How long an empty page waits for a panel of the account. An account that answers takes less, and the draft is not seen before it. */
const START_WAIT_MS = 1_200;

const NOTHING = { panel: null, dropped: null, notOpened: null, late: null };

interface Start {
  search: string;
  shared: boolean;
  rules: PanelRules;
  today: string;
}

/**
 * The panel of the account to open the page with, if there is one: the one in the address, or the one that was open the
 * last time when the address names nothing. Only then does the page wait for the account, and not for long: a slow one
 * finds the page already in use. A page without any opens at once.
 */
export async function openAtStart({ search, shared, rules, today }: Start): Promise<Opening> {
  if (!SAVING) return { ...NOTHING, session: { known: false } };
  const session = readSession();
  const named = shared ? null : readSaved(search);
  const last = !shared && !named && !readView(search) && !hasPanelQuery(search) && shelfHolds(readKey(SHELF_KEY)).open;
  if (!named && !last) return { ...NOTHING, session };
  const found = lookFor(named, session, rules, today);
  let timer = 0;
  const enough = new Promise<Opening>((resolve) => {
    timer = window.setTimeout(() => resolve({ ...NOTHING, session, late: { id: named, found } }), START_WAIT_MS);
  });
  return Promise.race([found, enough]).finally(() => window.clearTimeout(timer));
}

async function lookFor(named: string | null, asked: Promise<Session>, rules: PanelRules, today: string): Promise<Opening> {
  const nothing = NOTHING;
  const session = await asked;
  // Read after the wait: another tab can have written there meanwhile.
  const stored = readKey(SHELF_KEY);
  if (!session.known) return { ...nothing, session, notOpened: { id: named, title: "", why: "unavailable" } };
  if (!session.user) return { ...nothing, session, notOpened: named ? { id: named, title: "", why: "signed-out" } : null };
  const shelf = readShelf(stored, session.user.id);
  const id = named ?? shelf.open?.id;
  if (!id) return { ...nothing, session };
  const copy = shelf.copies[id] ?? null;
  const answer = await readPanel(session.user.id, id);
  if (answer.ok) {
    const opened = settled(answer.data.panel, copy, rules, today, answer.data.dropped);
    if (opened) return { ...nothing, session, ...opened };
  }
  const alone = !answer.ok && answer.failure === "not-found" && copy ? settledAlone(id, copy, rules, today) : null;
  const title = (answer.ok ? answer.data.panel.title : answer.title) || copy?.title || (shelf.open?.id === id ? shelf.open.title : "");
  // It came, and this page cannot read it: a page older than the panel, for one.
  const notOpened: NotOpened = { id, title, why: answer.ok ? "unreadable" : answer.failure };
  return alone ? { ...nothing, session, ...alone } : { ...nothing, session, notOpened };
}

/**
 * Whether the reader does anything from now on: press, type, move the page or go back. A page they are using does not change
 * under their hands. A scroll can also be the browser putting a reloaded page where it was: then the panel is offered, and not lost.
 */
function watchReader(): { pressed: boolean; stop: () => void } {
  const events = ["pointerdown", "click", "keydown", "wheel", "touchstart", "scroll", "input", "paste", "popstate"] as const;
  const watch = { pressed: false, stop: () => events.forEach((name) => window.removeEventListener(name, note, true)) };
  function note() {
    watch.pressed = true;
  }
  for (const name of events) window.addEventListener(name, note, true);
  return watch;
}

/** What signing in was for. A save always says what it was of. */
export type After = { kind: "save"; on: Pressed } | { kind: "open"; id: string | null } | { kind: "share" };

export interface SaveFields {
  title: string;
  note: string;
  followLatest: boolean;
}

export type SavedDialog =
  | { kind: "signin"; after: After; ended: boolean }
  | { kind: "save"; how: "draft" | "copy"; reason?: string }
  | { kind: "conflict"; id: string; updatedAt: string }
  | { kind: "panels" }
  /** What is on screen is not in the account as it is, and only what is there can be published. */
  | { kind: "share-first" }
  | { kind: "share"; id: string };

export interface Notice {
  text: string;
  tone: "done" | "error";
  action?: { label: string; run: () => void };
}

interface Page {
  history: PanelHistory | null;
  loaded: { rules: PanelRules; today: string } | null;
  /** The person whose panels this tab has open. While those are on screen it stays, also without a session, so their edits keep being stored for them. */
  owner: string | null;
  dialog: SavedDialog | null;
}

export function useSavedPanels({
  locale,
  loaded,
  history,
  send,
}: {
  locale: Locale;
  loaded: Page["loaded"];
  history: PanelHistory | null;
  send: Dispatch<PanelHistoryAction>;
}) {
  const t = SAVED_COPY[locale];
  /** Null for nobody, "unknown" when the account did not answer, undefined until it does. */
  const [who, setWho] = useState<AccountUser | null | "unknown" | undefined>(undefined);
  const [owner, setOwner] = useState<string | null>(null);
  const [arrived, setArrived] = useState(false);
  const [question, setQuestion] = useState(false);
  const [dialog, setDialog] = useState<SavedDialog | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [notOpened, setNotOpened] = useState<NotOpened | null>(null);
  /** The panel to open the page with is taking long, and the page opened without it. */
  const [lookingFor, setLookingFor] = useState<{ id: string | null } | null>(null);
  /** The panel that came late and opened by itself, until the address has it. That is not a step the reader can go back from. */
  const cameLate = useRef<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notStored, setNotStored] = useState(false);
  /** What was typed in the save dialog, when it had to give its place to the sign-in. */
  const [fields, setFields] = useState<SaveFields | null>(null);
  /** The same, of the dialog that publishes. */
  const [shareFields, setShareFields] = useState<ShareFields | null>(null);
  /** "Compartir" was pressed, and the panel is being saved on the way there. */
  const sharing = useRef(false);

  // What an answer that took a while finds on the page when it arrives.
  const page = useRef<Page>({ history, loaded, owner, dialog });
  useLayoutEffect(() => {
    page.current = { history, loaded, owner, dialog };
  });
  /**
   * Who the page believes is here, in every request to the account. It changes in the same step that changes what is on screen,
   * `arrive`, `adopt` and `signedOut`, and never from an answer alone: a request about one person's panel must not say it is another's.
   */
  const believed = useRef<string | null>(null);
  const looks = useRef(0);
  const tab = useRef("");
  const disk = useRef<DraftOnDisk>({ draft: undefined, text: null });
  const writing = useRef(false);
  const turn = useRef(0);

  // ── The browser's storage ────────────────────────────────────────────────

  /** False when the browser did not keep something of what is on the page. */
  const persist = useCallback((): boolean => {
    const { history: now, loaded: ready, owner: whose } = page.current;
    if (!now || !ready) return true;
    let kept = true;
    const draft = draftAfter(readKey(DRAFT_KEY), disk.current, now.draft);
    if (draft !== undefined) {
      kept = writeKey(DRAFT_KEY, draft);
      if (kept) disk.current = { draft: now.draft, text: draft };
    }
    if (whose) {
      tab.current ||= crypto.randomUUID?.() ?? String(Math.random());
      const shelf = shelfAfter(readKey(SHELF_KEY), whose, now, tab.current, ready.today);
      if (shelf != null) kept = writeKey(SHELF_KEY, shelf) && kept;
    }
    setNotStored(!kept);
    return kept;
  }, []);

  useEffect(() => {
    if (!history) return;
    const timer = window.setTimeout(persist, 300);
    return () => window.clearTimeout(timer);
  }, [history, owner, persist]);

  // The last change does not wait for its turn when the page goes away. When it comes back, somebody else can have signed in.
  const onReturn = useRef(() => {});
  useLayoutEffect(() => {
    // While the page still waits to know who is here, or could not know it, there is nobody to compare with.
    onReturn.current = () => void (who !== undefined && who !== "unknown" && lookAgain(false));
  });
  useEffect(() => {
    const onVisibility = () => (document.visibilityState === "hidden" ? persist() : onReturn.current());
    window.addEventListener("pagehide", persist);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", persist);
      document.removeEventListener("visibilitychange", onVisibility);
      persist();
    };
  }, [persist]);

  // ── What the page says ───────────────────────────────────────────────────

  const say = useCallback((text: string, action?: Notice["action"]) => setNotice({ text, tone: "done", action }), []);
  const fail = useCallback((text: string, action?: Notice["action"]) => setNotice({ text, tone: "error", action }), []);

  // A notice with something to press, or of something that failed, stays until it is closed.
  useEffect(() => {
    if (!notice || notice.action || notice.tone === "error") return;
    const timer = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const close = useCallback(() => {
    sharing.current = false;
    setDialog(null);
    setProblem(null);
    setFields(null);
    setShareFields(null);
  }, []);

  /** After a save that went well: the dialog goes away, or gives its place to the one that publishes. */
  function finish(id: string) {
    const goesOn = sharing.current;
    close();
    if (goesOn) setDialog({ kind: "share", id });
  }

  // ── Who is here ──────────────────────────────────────────────────────────

  /**
   * The person who signed in. When the panels of this tab are another person's, they go off the screen: their edits stay
   * stored for whoever made them. When the browser cannot store them, these are the only ones there are: the page stays as it
   * is, of whoever made them, until it can or until the one who is here chooses to `discard` them. True when what was on
   * screen was another person's, so nothing that was asked for goes on with it.
   */
  function adopt(user: AccountUser, discard = false): boolean {
    const { history: now, loaded: ready, owner: before } = page.current;
    // A question about who is here that is still on its way was asked before this.
    looks.current += 1;
    const others = now && ready && before && before !== user.id ? now : null;
    const lost = others != null && !persist() && Object.values(others.panels).some(isUnsaved);
    if (lost && !discard) {
      close();
      setWho(null);
      fail(t.otherNotStored, { label: t.discardOthers, run: () => void adopt(user, true) });
      return true;
    }
    believed.current = user.id;
    setOwner(user.id);
    setWho(user);
    setNotOpened(null);
    setArrived(true);
    if (!others || !ready) return false;
    const theirs = others.present.panel != null;
    putAway(ready.rules);
    if (theirs && !lost) say(t.otherAccount);
    return theirs;
  }

  /** Takes off the screen everything of the person who was here, after `persist` stored it for them. */
  function putAway(rules: PanelRules) {
    // A dialog about a panel of theirs, what they typed in it, a panel on its way, and a button that would bring one back.
    close();
    turn.current += 1;
    setOpening(null);
    setNotice(null);
    // Whoever comes is asked about the draft on their own account, when they arrive, if they were not yet.
    setQuestion(false);
    lastRemoved.current = null;
    send({ type: "newPerson", rules });
  }

  /** The session was closed in another tab, or it ended. The next person to read this one can be somebody else. */
  function signedOut() {
    const { history: now, loaded: ready, dialog: over } = page.current;
    setWho(null);
    if (!now || !ready) return;
    const edits = Object.values(now.panels).some(isUnsaved);
    // The browser could not keep their edits: these are the only ones there are.
    if (!persist() && edits) return;
    believed.current = null;
    setOwner(null);
    setNotOpened(null);
    putAway(ready.rules);
    // Also when they had gone on to a view: a "Guardar" of theirs can have failed because of this, and its notice names the panel.
    if (now.present.panel != null || over || edits) say(t.signedOut, { label: t.signIn, run: () => setDialog({ kind: "signin", after: { kind: "open", id: null }, ended: false }) });
  }

  // The sign-in was open, and it went away without anybody signing in: they closed it, or Back did. Their panel does not stay
  // behind it. Before the page is drawn, so it is not seen for an instant.
  useLayoutEffect(() => {
    if (who === null && afterLook({ here: null, believed: believed.current, signingIn: dialog?.kind === "signin" }) === "signed-out") signedOut();
    // It is about these two only. The browser that could not keep the edits is asked again when the tab comes back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [who, dialog]);

  /**
   * Asks again who is here: when the tab comes back, and after the account refused a request because the session is another
   * person's. The page then becomes theirs, or nobody's. What was refused is not sent again: whoever is here now did not ask for it.
   */
  async function lookAgain(refused: boolean) {
    const mine = ++looks.current;
    const session = await readSession();
    if (mine !== looks.current || !session.known) return;
    const { user } = session;
    const next = afterLook({ here: user?.id ?? null, believed: believed.current, signingIn: page.current.dialog?.kind === "signin" });
    if (next === "signed-out") return signedOut();
    if (!user || next === "same") return setWho(user);
    const wanted = believed.current ? null : notOpened?.id;
    const theirs = adopt(user);
    if (refused && !theirs) fail(t.failures["other-person"]);
    // They signed in from another tab, and this one was waiting for that to open a panel.
    if (wanted) void open(wanted);
  }

  /** Once, after the page opened. `onDisk` is the stored draft it opened with, and `lost` that it could not be read. */
  const arrive = useCallback(async (start: Opening, onDisk: DraftOnDisk, lost: boolean) => {
    disk.current = onDisk;
    setNotOpened(start.notOpened);
    if (lost) setNotice({ text: SAVED_COPY[locale].draftLost, tone: "error", action: undefined });
    else if (start.dropped && lostSomething(start.dropped)) setNotice({ text: SAVED_COPY[locale].dropped(start.dropped), tone: "done", action: undefined });
    if (!SAVING) return;
    const late = start.late ? await waitFor(start.late) : null;
    const session = await start.session;
    // They signed in by themselves while the page waited. When it was somebody else, what was found is not theirs.
    if (believed.current && !(session.known && session.user?.id === believed.current)) return;
    if (late) placeLate(late.start, late.pressed);
    if (!session.known) return setWho("unknown");
    setWho(session.user);
    if (session.user) {
      believed.current = session.user.id;
      setOwner(session.user.id);
      setArrived(true);
    } else if (shelfHolds(readKey(SHELF_KEY)).unsaved) {
      setNotOpened((now) => now ?? { id: null, title: "", why: "left-behind" });
    }
    // The page opens once, in the language it opened in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function waitFor({ id, found }: NonNullable<Opening["late"]>): Promise<{ start: Opening; pressed: boolean }> {
    setLookingFor({ id });
    const reader = watchReader();
    const start = await found.catch((): Opening => ({ ...NOTHING, session: { known: false }, notOpened: { id, title: "", why: "generic" } }));
    reader.stop();
    setLookingFor(null);
    return { start, pressed: reader.pressed };
  }

  /**
   * A panel that came when the page was already open. It takes its place as if it had come in time when nobody touched the
   * page, and otherwise it is offered: the reader is on something else by now. Until here nobody owned what this tab has, so
   * nothing was written about which panel was open the last time.
   */
  function placeLate({ panel, dropped, notOpened: why }: Opening, pressed: boolean) {
    const { history: now, loaded: ready } = page.current;
    setNotOpened(why);
    if (!panel || !now || !ready || now.present.panel != null) return;
    if (pressed) return send({ type: "beside", left: { id: panel.id, title: panel.title, chosen: false } });
    cameLate.current = panel.id;
    send({ type: "init", state: now.present.state, view: now.present.view, panel, draft: now.draft, rules: ready.rules });
    if (dropped && lostSomething(dropped)) say(SAVED_COPY[locale].dropped(dropped));
  }

  // What the browser has for the person who arrived: a panel left with edits, and a draft that is not in the account.
  useEffect(() => {
    if (!arrived || !owner || !history || !loaded) return;
    setArrived(false);
    const stored = readKey(SHELF_KEY);
    const left = leftBehind(stored, owner, notOpened?.id);
    if (left) send({ type: "beside", left });
    if (asksAboutDraft(stored, owner, history.draft, loaded.rules)) setQuestion(true);
  }, [arrived, owner, history, loaded, notOpened, send]);

  function answered() {
    setQuestion(false);
    const { owner: whose } = page.current;
    if (whose) writeKey(SHELF_KEY, shelfAsked(readKey(SHELF_KEY), whose));
  }

  /** The panel that was on screen when it was deleted, to put it back there. */
  const lastRemoved = useRef<OpenSaved | null>(null);
  const panels = usePanelList(owner, {
    onRemoving: persist,
    onRemoved: (id) => {
      const { history: now, loaded: ready } = page.current;
      lastRemoved.current = now?.present.panel === id ? (now.panels[id] ?? null) : null;
      if (ready) send({ type: "forget", id, rules: ready.rules });
    },
    onRestored: (id) => {
      const { loaded: ready } = page.current;
      const back = lastRemoved.current;
      lastRemoved.current = null;
      if (ready && back?.id === id) send({ type: "open", panel: back, rules: ready.rules });
    },
    onRenamed: (panel, from) => send({ type: "renamed", id: panel.id, title: panel.title, note: panel.note, from, updatedAt: panel.updatedAt }),
    onSignedOut: () => {
      setWho(null);
      setDialog({ kind: "signin", after: { kind: "open", id: null }, ended: true });
    },
    onOtherPerson: () => void lookAgain(true),
  });
  const { refresh } = panels;

  // ── Opening ──────────────────────────────────────────────────────────────

  /** `seen` is the version the list has. */
  async function open(id: string, { seen }: { seen?: string } = {}) {
    const { history: now, loaded: ready } = page.current;
    const person = believed.current;
    if (!now || !ready || !person) return;
    const { rules, today } = ready;
    const here = now.panels[id];
    if (here && (isUnsaved(here) || now.present.panel === id)) {
      if (seen && seen !== here.updatedAt && isUnsaved(here)) send({ type: "newer", id, updatedAt: seen });
      send({ type: "panel", id, rules });
      setNotOpened(null);
      return close();
    }
    const mine = ++turn.current;
    persist();
    setOpening(id);
    setProblem(null);
    const answer = await readPanel(person, id);
    // They pressed something else while this one was on its way, or it is another person by now.
    if (mine !== turn.current) return;
    setOpening(null);
    if (!answer.ok && answer.failure === "other-person") {
      if (dialog?.kind === "panels") setProblem(t.failures[answer.failure]);
      else setNotOpened({ id, title: "", why: answer.failure });
      return lookAgain(true);
    }
    const later = page.current.history?.panels[id];
    if (later && isUnsaved(later)) {
      send({ type: "panel", id, rules });
      return close();
    }
    const copy = readShelf(readKey(SHELF_KEY), person).copies[id] ?? null;
    const result = answer.ok ? settled(answer.data.panel, copy, rules, today, answer.data.dropped) : answer.failure === "not-found" && copy ? settledAlone(id, copy, rules, today) : null;
    if (result) {
      send({ type: "open", panel: result.panel, rules });
      setNotOpened(null);
      if (!answer.ok) fail(t.deletedElsewhere);
      else if (lostSomething(result.dropped)) say(t.dropped(result.dropped));
      return close();
    }
    const failure = answer.ok ? "unreadable" : answer.failure;
    if (here) {
      // It opened before in this visit, and nothing in it was changed since.
      send({ type: "panel", id, rules });
      return close();
    }
    if (failure === "signed-out" && dialog?.kind === "panels") {
      setWho(null);
      return setDialog({ kind: "signin", after: { kind: "open", id }, ended: true });
    }
    const title = (answer.ok ? answer.data.panel.title : answer.title) ?? "";
    if (dialog?.kind === "panels") return setProblem(failure === "unreadable" ? t.openFailed(t.failures[failure], title) : t.failures[failure]);
    setNotOpened({ id, title, why: failure });
  }

  // ── Saving ───────────────────────────────────────────────────────────────

  /** Writes the open panel in the account. `over` is the newer version the reader chose to replace. */
  async function put(panel: OpenSaved, over?: string) {
    const { loaded: ready } = page.current;
    const person = believed.current;
    if (!ready || !person || writing.current) return;
    writing.current = true;
    setWorking(true);
    setProblem(null);
    const sent: DashboardState = panel.work;
    const on = pressedToSave(panel);
    const body = saveBody(panel, ready.today);
    const answer = await changePanel(person, panel.id, over ? { ...body, updatedAt: over } : body);
    writing.current = false;
    setWorking(false);
    // The page is another person's by now. It was saved for whoever asked, or their edits wait in this browser.
    if (believed.current !== person) return;
    // They can go on to something else while it travels. The answer is still about this panel.
    const away = page.current.history?.present.panel !== panel.id;
    if (answer.ok) {
      const back = settled(answer.data.panel, null, ready.rules, ready.today, answer.data.dropped);
      if (back) {
        const whole = !lostSomething(back.dropped);
        send({ type: "saved", panel: back.panel, sent, whole });
        const done = away ? t.savedIn(back.panel.title) : t.saved;
        say(whole ? done : `${done}. ${t.dropped(back.dropped)}`);
        return away ? close() : finish(panel.id);
      }
    }
    const failure = answer.ok ? "generic" : answer.failure;
    const newer = !answer.ok && answer.failure === "conflict" ? answer.updatedAt : undefined;
    if (newer) send({ type: "newer", id: panel.id, updatedAt: newer });
    if (failure === "signed-out") setWho(null);
    if (failure === "other-person") void lookAgain(true);
    if (away) {
      // The dialogs below are about what is on screen, and this panel is not: it is said, with the way back to it.
      close();
      return fail(t.notSaved(panel.title), { label: t.backToPanel, run: () => send({ type: "panel", id: panel.id, rules: ready.rules }) });
    }
    if (newer) return setDialog({ kind: "conflict", id: panel.id, updatedAt: newer });
    if (failure === "signed-out") return setDialog({ kind: "signin", after: { kind: "save", on }, ended: true });
    if (failure === "not-found") return setDialog({ kind: "save", how: "copy", reason: t.deletedElsewhere });
    const why = `${t.failures[failure]} ${t.notLost}`;
    // In a dialog it is said there: the page behind is out of reach.
    if (over || dialog?.kind === "share-first") return setProblem(why);
    sharing.current = false;
    fail(why);
  }

  /** Saves what is on screen as a new panel. */
  async function create(values: SaveFields) {
    const { history: now, loaded: ready } = page.current;
    const person = believed.current;
    if (!now || !ready || !person || writing.current) return;
    writing.current = true;
    setWorking(true);
    setProblem(null);
    setFields(values);
    const sent = now.present.state;
    const wasDraft = now.present.panel == null && !now.present.kept;
    const answer = await createPanel(person, { ...values, state: sent });
    writing.current = false;
    setWorking(false);
    if (believed.current !== person) return;
    const back = answer.ok ? settled(answer.data.panel, null, ready.rules, ready.today, answer.data.dropped) : null;
    if (back) {
      const whole = !lostSomething(back.dropped);
      send({ type: "saved", panel: back.panel, sent, whole });
      if (wasDraft) answered();
      say(whole ? t.savedIn(back.panel.title) : `${t.savedIn(back.panel.title)}. ${t.dropped(back.dropped)}`);
      return finish(back.panel.id);
    }
    const failure = answer.ok ? "generic" : answer.failure;
    if (failure === "signed-out") {
      setWho(null);
      // What was sent, and not what is on screen by now: the name they typed is for that.
      return setDialog({ kind: "signin", after: { kind: "save", on: pressedOn(now) }, ended: true });
    }
    setProblem(`${t.failures[failure]} ${t.notLost}`);
    if (failure === "other-person") void lookAgain(true);
  }

  function nameIt(how: "draft" | "copy") {
    setProblem(null);
    setDialog({ kind: "save", how });
    void refresh(believed.current ?? undefined);
  }

  /** Whether there is somebody signed in to go on with. If there is nobody, it asks them to, for `after`. */
  async function somebody(after: After): Promise<boolean> {
    if (who && who !== "unknown") return true;
    if (who !== null) {
      writing.current = true;
      setWorking(true);
      const session = await readSession();
      writing.current = false;
      setWorking(false);
      if (!session.known) {
        fail(`${t.failures.unavailable} ${t.notLost}`);
        return false;
      }
      if (session.user) return !adopt(session.user);
      setWho(null);
    }
    setDialog({ kind: "signin", after, ended: false });
    return false;
  }

  /** What is on screen is not what "Guardar" was pressed on. It is not saved in its place: they press again if they want it. */
  function somethingElse() {
    close();
    fail(t.somethingElse);
  }

  /** "Guardar": a panel of the account is saved where it was, and anything else gets a name first. */
  async function save() {
    const { history: before } = page.current;
    if (!before || writing.current) return;
    const on = pressedOn(before);
    if (!(await somebody({ kind: "save", on }))) return;
    const { history: now } = page.current;
    if (!now || !stillOn(on, now)) return somethingElse();
    const panel = onScreen(now);
    if (!panel) return nameIt("draft");
    if (!isUnsaved(panel)) return say(t.nothingToSave);
    await put(panel);
  }

  // ── Publishing ───────────────────────────────────────────────────────────

  /** What goes out is the panel as the account has it. One with edits, or that is not there, is saved first. */
  function shareWhatIsHere() {
    const { history: now } = page.current;
    const panel = now && onScreen(now);
    setProblem(null);
    if (panel && !isUnsaved(panel)) return setDialog({ kind: "share", id: panel.id });
    sharing.current = true;
    setDialog({ kind: "share-first" });
  }

  /** "Compartir". Nothing is published from here: the dialog says what would go out, and has the button. */
  async function share() {
    if (writing.current || !(await somebody({ kind: "share" }))) return;
    shareWhatIsHere();
  }

  function saveFirst() {
    const { history: now } = page.current;
    const panel = now && onScreen(now);
    if (panel) void put(panel);
    else nameIt("draft");
  }

  /** The session ended while they were publishing. What they typed waits for them. */
  function shareSignedOut(typed: ShareFields) {
    setWho(null);
    setShareFields(typed);
    setDialog({ kind: "signin", after: { kind: "share" }, ended: true });
  }

  /** The account has a newer version than the one they were about to publish. */
  function shareConflict(id: string, updatedAt: string) {
    send({ type: "newer", id, updatedAt });
    sharing.current = true;
    setDialog({ kind: "conflict", id, updatedAt });
  }

  /** Goes on with what the sign-in was for. */
  function signedIn(user: AccountUser) {
    const after: After = dialog?.kind === "signin" ? dialog.after : { kind: "open", id: null };
    setDialog(null);
    const now = page.current.history;
    if (adopt(user) || !now) return;
    const panel = onScreen(now);
    if (after.kind === "share") return shareWhatIsHere();
    if (after.kind === "save") {
      if (!stillOn(after.on, now)) return somethingElse();
      // What was typed is still there, for a session that ended in the middle of a "Guardar como…".
      if (!panel || fields) return nameIt(panel ? "copy" : "draft");
      return isUnsaved(panel) ? void put(panel) : say(t.nothingToSave);
    }
    const id = after.id ?? (now.present.panel == null ? readShelf(readKey(SHELF_KEY), user.id).open?.id : undefined);
    if (id) void open(id);
  }

  // ── The two versions of a conflict ───────────────────────────────────────

  async function seeNewest() {
    const { history: now, loaded: ready } = page.current;
    const mine = now && onScreen(now);
    const person = believed.current;
    if (!mine || !ready || !person || writing.current) return;
    if (dialog?.kind !== "conflict" || dialog.id !== mine.id) return close();
    writing.current = true;
    setWorking(true);
    setProblem(null);
    const answer = await readPanel(person, mine.id);
    writing.current = false;
    setWorking(false);
    if (believed.current !== person) return;
    const newest = answer.ok ? settled(answer.data.panel, null, ready.rules, ready.today, answer.data.dropped) : null;
    if (!newest) {
      const failure = answer.ok ? "generic" : answer.failure;
      setProblem(`${t.failures[failure]} ${t.notLost}`);
      return failure === "other-person" ? lookAgain(true) : undefined;
    }
    send({ type: "open", panel: newest.panel, rules: ready.rules });
    say(t.newestOpen, { label: t.backToMine, run: () => send({ type: "open", panel: { ...mine, newer: newest.panel.updatedAt }, rules: ready.rules }) });
    close();
  }

  function saveOver() {
    const now = page.current.history;
    const mine = now && onScreen(now);
    // Back can have changed the panel behind the dialog, and the version in it is of the other one.
    if (dialog?.kind !== "conflict" || dialog.id !== mine?.id) return close();
    void put(mine, dialog.updatedAt);
  }

  // ── The draft of this browser ────────────────────────────────────────────

  function toDraft() {
    const { history: now, loaded: ready } = page.current;
    if (!now || !ready) return;
    send(now.present.kept ? { type: "own", rules: ready.rules } : { type: "draft", rules: ready.rules });
  }

  function saveDraft() {
    toDraft();
    nameIt("draft");
  }

  function discardDraft() {
    const { history: now, loaded: ready } = page.current;
    const draft: DraftPanel | null = now?.draft ?? null;
    answered();
    if (!ready || !draft) return;
    send({ type: "discard", rules: ready.rules });
    say(t.discarded, { label: t.undo, run: () => send({ type: "recover", draft, rules: ready.rules }) });
  }

  // ── What the page draws ──────────────────────────────────────────────────

  const panel = history ? onScreen(history) : null;
  const unsaved = useMemo(() => (panel ? isUnsaved(panel) : false), [panel]);
  const draftWork = history?.draft && loaded && hasOwnWork(history.draft.state.widgets, loaded.rules) ? history.draft : null;
  const left = history?.present.left ?? null;
  const leftPanel = left ? history?.panels[left.id] : undefined;
  // A panel that was not opened in this visit has its edits in the storage only.
  const leftUnsaved = useMemo(() => {
    if (!left) return false;
    return leftPanel ? isUnsaved(leftPanel) : owner != null && readShelf(readKey(SHELF_KEY), owner).copies[left.id] != null;
  }, [left, leftPanel, owner]);

  /** The panels with edits that are only here. Read when the list opens. */
  function withEdits(): ReadonlySet<string> {
    const ids = new Set(owner ? unsavedIn(readKey(SHELF_KEY), owner).map((item) => item.id) : []);
    for (const item of Object.values(history?.panels ?? {})) {
      if (isUnsaved(item)) ids.add(item.id);
      else ids.delete(item.id);
    }
    return ids;
  }

  return {
    t,
    who,
    owner,
    /** The account refused something because the session is another person's. */
    otherPerson: () => void lookAgain(true),
    signedIn: who != null && who !== "unknown",
    present: history?.present.state ?? null,
    panel,
    unsaved,
    draftWork,
    left: left && left.id !== notOpened?.id && (leftUnsaved || !left.chosen) ? { ...left, unsaved: leftUnsaved } : null,
    question: question && draftWork != null,
    dialog,
    notice,
    notOpened,
    lookingFor,
    cameLate,
    opening,
    working,
    problem,
    fields,
    shareFields,
    notStored: notStored && (unsaved || draftWork != null),
    panels,
    withEdits,
    arrive,
    persist,
    open,
    save,
    saveAs: () => nameIt("copy"),
    create,
    share,
    saveFirst,
    shareSignedOut,
    shareConflict,
    onSignedIn: signedIn,
    close,
    seeNewest,
    saveOver,
    toDraft,
    saveDraft,
    keepDraft: answered,
    discardDraft,
    showPanels: () => {
      persist();
      setProblem(null);
      setDialog({ kind: "panels" });
      void refresh();
    },
    signIn: (after: After) => setDialog({ kind: "signin", after, ended: false }),
    showConflict: () => {
      if (panel?.newer) setDialog({ kind: "conflict", id: panel.id, updatedAt: panel.newer });
    },
    closeNotice: () => setNotice(null),
    closeNotOpened: () => setNotOpened(null),
    /** Tries again to open what did not open. Without knowing who is here, the page starts again: it cannot tell whose edits to put on the panel. */
    retry: () => {
      if (notOpened?.id && owner) void open(notOpened.id);
      else window.location.reload();
    },
  };
}

export type SavedPanels = ReturnType<typeof useSavedPanels>;
export type { SavedSummary };
