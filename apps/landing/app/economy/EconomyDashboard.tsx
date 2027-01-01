"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { Check, Download, Link2, MessageSquareText, Plus, Printer, Redo2, RotateCcw, Undo2 } from "lucide-react";
import { FreshnessMark, SourceFreshnessDrawer } from "./Info";
import { calendarToday, panelFreshness } from "./freshness";
import { compareOf, shareFragment, type CompareSpec, type DashboardAction, type DashboardState, type PresetId, type WidgetSpec } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { Builder } from "./Builder";
import { CalculatorTool } from "./Calculator";
import { CARD_GRID, titleFor } from "./Card";
import { downloadCsv, downloadJson, panelCsv, panelExportOf, panelFilename, panelJson } from "./export";
import { ChatPanel } from "./Chat";
import { Timeline } from "./Timeline";
import { TimelineBar } from "./TimelineBar";
import { ViewsBar } from "./ViewsBar";
import { WidgetCard } from "./Widgets";
import { COPY, clampIso, formatDay, dayNumber, type PanelContext } from "./lib";
import { holdStill } from "./modal";
import { ECONOMY_SHELL, FOCUS_RING, revealCard } from "./shell";
import { SHELL_COPY } from "./shell-copy";
import { DRAFT_KEY, draftAtStart } from "./saved";
import { SAVING } from "./saved-api";
import { SaveTools, SavedDialogs, SavedMark, SavedNotice, SavedStrips } from "./SavedParts";
import { loadSnapshot, shiftMonths, type Snapshot } from "./snapshot";
import { readKey } from "./usePanelList";
import { openAtStart, useSavedPanels } from "./useSavedPanels";
import { applyPanelQuery, hasPanelQuery, hasSharedPanel, isModified, openPanel, panelHistoryReducer, panelRules, panelSearch, readPanelQuery, readSaved, readView, shownInstead, type PanelRules } from "./views";
import { PrintReportAppendix, PrintReportHeader } from "./PrintReportHeader";
import { PRINT_COPY, printAppendix, printPermalink, printReportMeta } from "./print-report";

type Range = { from: string; to: string };
type Loaded = Snapshot & { rules: PanelRules };

/** Where the chat stops being a drawer and is a column beside the grid: Tailwind's `lg`. */
const DOCKED = "(min-width: 64rem)";

function onDocked(changed: () => void): () => void {
  const query = window.matchMedia(DOCKED);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
}

/** Free under the docked chat, for the site's floating button at the bottom right. */
const DOCK_GAP = 64;
/** The docked chat is never shorter than this, on any window. */
const DOCK_MIN = 256;
/** How long a card stays marked after a chat link: longer than the ring's own animation. */
const HIGHLIGHT_MS = 3000;

export default function EconomyDashboard({ locale }: { locale: Locale }) {
  const t = COPY[locale];
  const s = SHELL_COPY[locale];
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [history, send] = useReducer(panelHistoryReducer, null);
  // The draft of this browser and the panels of the account: what is stored of each, and the dialogs to save and open them.
  const saved = useSavedPanels({ locale, loaded, history, send });
  const { arrive, open: openSaved } = saved;
  const [preview, setPreview] = useState<{ range?: Range; compare?: CompareSpec } | null>(null);
  const [builder, setBuilder] = useState<{ widget: WidgetSpec | null } | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [copied, setCopied] = useState<"" | "ok" | "failed" | "tooLong">("");
  const [exportOpen, setExportOpen] = useState(false);
  const exportMenu = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [printGeneratedAt, setPrintGeneratedAt] = useState(() => new Date().toISOString());
  /** What the timeline's bar covers while the page is scrolled: its folded row, and nothing where it does not stick. */
  const [barHeight, setBarHeight] = useState(0);
  // Set when the element is drawn: the panel renders a loading shell first, so a ref read on load would still be empty.
  const [columnEl, setColumnEl] = useState<HTMLDivElement | null>(null);
  const chat = useRef<HTMLElement>(null);
  const chatButton = useRef<HTMLButtonElement>(null);
  const dockButton = useRef<HTMLButtonElement>(null);
  const docked = useSyncExternalStore(onDocked, () => window.matchMedia(DOCKED).matches, () => true);
  // Below `lg` the chat is a drawer over the page. There it takes the keyboard while it is open.
  const drawer = !docked && drawerOpen;
  // The card a chat link points at. A new object for every click, so the same card is shown again.
  const [reveal, setReveal] = useState<{ id: string; fromDrawer: boolean } | null>(null);
  const [highlight, setHighlight] = useState<{ id: string; serial: number; tick: number } | null>(null);
  /** The card the chat is asked about, with its number: another widget that takes the same id is not it. */
  const [asked, setAsked] = useState<{ id: string; serial: number; tick: number } | null>(null);
  /** Never starts again: the chat remembers the press it already answered, also after its card was let go. */
  const askCount = useRef(0);

  // Load the snapshot in its own chunk, then the panel the reader last had.
  useEffect(() => {
    let cancelled = false;
    void loadSnapshot()
      .then(async (snapshot) => {
        if (cancelled) return;
        const { index, today, extent } = snapshot;
        const rules = panelRules((id) => index.has(id), extent);
        const fallback: DashboardState = { version: 1, range: { from: clampIso(shiftMonths(today, -60), extent.from, today), to: today }, compare: null, widgets: [] };
        const { search, hash } = window.location;
        const start = await openAtStart({ search, shared: hasSharedPanel(hash), rules, today });
        if (cancelled) return;
        // Read after the wait for the account: another tab can have changed the draft meanwhile.
        const stored = readKey(DRAFT_KEY);
        const opened = openPanel({ search, hash, stored }, rules, fallback);
        const { draft, disk, lost } = draftAtStart(opened, stored, start.panel != null, rules);
        void arrive(start, disk, lost);
        setLoaded({ ...snapshot, rules });
        send({ type: "init", state: opened.state, view: opened.view, kept: opened.kept, panel: start.panel ?? undefined, draft, rules });
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [arrive]);

  const entry = history?.present ?? null;
  const present = entry?.state ?? null;
  const view = entry?.view ?? null;
  /** The panel of the account on screen. */
  const panelId = entry?.panel ?? null;
  const serials = entry?.serials;
  // The reader's own panel while another one is over it: one from the address, or a view they pressed or asked the chat for. Nothing is saved until they choose.
  const kept = entry?.kept ?? null;
  const modified = loaded && entry ? isModified(entry, loaded.rules) : false;

  // ── The address ──────────────────────────────────────────────────────────

  /** Writes the view, the panel of the account and the rest of the permalink. Next copies its own keys into the entry when the state is null. */
  const writeAddress = useCallback(
    (to: PresetId | null, how: "push" | "replace", panel: string | null = null, state: DashboardState | null = present) => {
      if (!state || !loaded) return;
      const { pathname, search, hash } = window.location;
      const published = to != null && loaded.rules.viewOf(state.widgets) === to;
      const url = `${pathname}${panelSearch(search, { view: to, panel, state, published }, locale)}${hasSharedPanel(hash) ? "" : hash}`;
      if (how === "push") window.history.pushState(null, "", url);
      else window.history.replaceState(null, "", url);
    },
    [locale, present, loaded],
  );

  // The address follows the panel, whatever changed the view: a link of the row, the chat, undo. A change of view is a
  // step the browser can go back from. Range, comparison and series stay on the same step, with replaceState.
  const addressed = useRef(false);
  const shown = useRef<{ view: PresetId | null; panelId: string | null; search: string }>({ view: null, panelId: null, search: "" });
  // The panel the address names did not open. It stays there while the page says so, and a reload tries again.
  // The same while it is still being looked for.
  const missing = panelId == null && (saved.notOpened?.id != null || saved.lookingFor?.id != null);
  const { cameLate } = saved;
  const undecided = kept?.over === "panel" || missing;
  useEffect(() => {
    if (!loaded || !present) return;
    const published = view != null && loaded.rules.viewOf(present.widgets) === view;
    const nextSearch = panelSearch(window.location.search, { view, panel: panelId, state: present, published }, locale);
    if (!addressed.current) {
      addressed.current = true;
      // A shared panel the reader has not decided on stays in the address, so a reload shows it again.
      if (!undecided) writeAddress(view, "replace", panelId, present);
      shown.current = { view, panelId, search: nextSearch };
      return;
    }
    const sameView = shown.current.view === view && shown.current.panelId === panelId;
    const sameSearch = shown.current.search === nextSearch;
    shown.current = { view, panelId, search: nextSearch };
    if (sameView && sameSearch && missing) return;
    // The panel the page was to open with came late, and nobody pressed anything: Back is still the page before this one.
    const byItself = panelId != null && cameLate.current === panelId;
    if (byItself) cameLate.current = null;
    const { search } = window.location;
    const current = search || "";
    if (current === nextSearch) return;
    if (!sameView || readView(search) !== view || readSaved(search) !== panelId) writeAddress(view, byItself ? "replace" : "push", panelId, present);
    else writeAddress(view, "replace", panelId, present);
  }, [loaded, present, view, panelId, undecided, missing, writeAddress, cameLate, locale]);

  /** The reader closed the notice of a panel that did not open: the address is of what is on screen again. */
  function letGo() {
    saved.closeNotOpened();
    if (missing) writeAddress(view, "replace", panelId);
  }

  const openView = useCallback(
    (to: PresetId | null) => {
      if (loaded) send({ type: "view", view: to, rules: loaded.rules });
    },
    [loaded],
  );

  const popped = useRef(() => {});
  useEffect(() => {
    popped.current = () => {
      const { search, hash } = window.location;
      const id = SAVING ? readSaved(search) : null;
      // A shared panel opens the way it does on arrival, with the reader's own one kept.
      if (hasSharedPanel(hash)) window.location.reload();
      else if (id) void openSaved(id);
      else {
        const named = readView(search);
        openView(named);
        if (loaded && present && hasPanelQuery(search)) {
          const query = readPanelQuery(search, loaded.rules.known);
          // A published view writes series and not widgets. Start from that view, or those series become generic charts.
          const base = named && !query.widgets ? { ...present, widgets: loaded.rules.widgetsOf(named) } : present;
          const applied = applyPanelQuery(base, named, search, loaded.rules);
          const actions: DashboardAction[] = [
            { type: "setRange", from: applied.state.range.from, to: applied.state.range.to },
            applied.state.compare
              ? { type: "setComparePoints", points: [applied.state.compare.a, applied.state.compare.b, ...(applied.state.compare.more ?? [])] }
              : { type: "clearCompare" },
          ];
          // Widgets and series in the address win. A view-only step leaves the widgets to `openView`.
          if (query.widgets || query.series) actions.push({ type: "replaceWidgets", widgets: applied.state.widgets });
          send({ type: "apply", actions, rules: loaded.rules });
        }
      }
    };
  });
  useEffect(() => {
    const onPop = () => popped.current();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  /** A panel of the account goes back to what is saved, and anything else to its view as published. */
  function resetView() {
    if (loaded) send(panelId ? { type: "revert", rules: loaded.rules } : { type: "view", view: view ?? "overview", clean: true, rules: loaded.rules });
  }

  function keepThisPanel() {
    send({ type: "keep" });
    writeAddress(view, "replace");
  }

  function backToOwnPanel() {
    if (!kept || !loaded) return;
    // Takes the shared panel out of the address. A view leaves it like any other change of view, as a step to go back from.
    if (kept.over === "panel") writeAddress(kept.view, "replace");
    send({ type: "own", rules: loaded.rules });
  }

  // ── The chat's place ─────────────────────────────────────────────────────

  // The timeline sticks under the site header, and the chat under both.
  useEffect(() => {
    const header = document.querySelector("header");
    if (!header) return;
    const update = () => setHeaderHeight(Math.round(header.getBoundingClientRect().height));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  const chatTop = headerHeight + barHeight + 12;

  // The docked chat fills what is free of its column: from where the column starts, or the sticky bars, to where the
  // column or the window ends. So its text box is on screen before the page scrolls, while it scrolls and next to the
  // footer. The column's own height does not depend on it, or the page would grow while it scrolls. The height goes
  // straight to the element: a scroll must not draw the panel again.
  useEffect(() => {
    const node = chat.current;
    if (!columnEl || !node || !docked || !dockOpen) return;
    let frame = 0;
    const fit = () => {
      frame = 0;
      const column = columnEl.getBoundingClientRect();
      const free = Math.min(window.innerHeight - DOCK_GAP, column.bottom) - Math.max(chatTop, column.top);
      node.style.setProperty("--dock-h", `${Math.max(DOCK_MIN, Math.round(free))}px`);
    };
    const later = () => {
      if (!frame) frame = window.requestAnimationFrame(fit);
    };
    fit();
    const observer = new ResizeObserver(later);
    observer.observe(columnEl);
    window.addEventListener("scroll", later, { passive: true });
    window.addEventListener("resize", later);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", later);
      window.removeEventListener("resize", later);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [columnEl, docked, dockOpen, chatTop]);

  const returnFocus = useRef(false);
  const closeDrawer = useCallback(() => {
    returnFocus.current = true;
    setDrawerOpen(false);
  }, []);

  // While the drawer is open the page behind it stays still, the keyboard stays inside and Escape closes it.
  useEffect(() => {
    const node = chat.current;
    if (!drawer || !node) return;
    const release = holdStill(document.documentElement);
    if (!node.contains(document.activeElement)) node.focus({ preventScroll: true });

    // The on-screen keyboard covers part of the window without resizing it: the drawer takes the part that is seen.
    const seen = window.visualViewport;
    const fit = () => {
      if (!seen || seen.scale !== 1) return;
      node.style.setProperty("--drawer-top", `${Math.round(seen.offsetTop)}px`);
      node.style.setProperty("--drawer-h", `${Math.round(seen.height)}px`);
      // The site's floating button is behind the keyboard, so the room left for it is not needed.
      node.style.setProperty("--drawer-gap", window.innerHeight - seen.height > 120 ? "0.5rem" : "5rem");
    };
    fit();
    seen?.addEventListener("resize", fit);
    seen?.addEventListener("scroll", fit);

    // Before the page's own listeners, so Escape closes the drawer and not also an expanded card under it.
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        closeDrawer();
      } else if (event.key === "Tab") {
        const stops = [...node.querySelectorAll<HTMLElement>("button:not(:disabled), textarea, a[href], [tabindex='0']")];
        const first = stops[0];
        const last = stops[stops.length - 1];
        const at = document.activeElement;
        if (!first || !last) return;
        if (event.shiftKey ? at === first || at === node || !node.contains(at) : at === last || !node.contains(at)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      release();
      seen?.removeEventListener("resize", fit);
      seen?.removeEventListener("scroll", fit);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [drawer, closeDrawer]);

  // Whoever closes the chat is left on the button that opens it again.
  useEffect(() => {
    if (!returnFocus.current) return;
    returnFocus.current = false;
    (docked ? dockButton : chatButton).current?.focus({ preventScroll: true });
  }, [drawerOpen, dockOpen, docked]);

  // A window that grows past the breakpoint has the chat in its column: nothing is left open behind.
  useEffect(() => {
    if (docked) setDrawerOpen(false);
  }, [docked]);

  // ── From the chat to a card, and from a card to the chat ─────────────────

  const showWidget = useCallback((id: string) => {
    setReveal({ id, fromDrawer: chat.current?.getAttribute("aria-modal") === "true" });
    setDrawerOpen(false);
  }, []);

  // After the drawer's effect lets the page scroll again. The card is highlighted once it is in sight.
  useEffect(() => {
    if (!reveal) return;
    const header = document.querySelector("header");
    const bars = (header && window.getComputedStyle(header).position === "sticky" ? header.getBoundingClientRect().height : 0) + barHeight;
    // The link that was pressed is in the closed drawer: the focus goes to the card it named.
    if (reveal.fromDrawer) document.getElementById(`economy-widget-${reveal.id}`)?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    const serial = serials?.[reveal.id];
    if (serial == null) return;
    return revealCard(reveal.id, bars, () => setHighlight((current) => ({ id: reveal.id, serial, tick: (current?.tick ?? 0) + 1 })));
    // The bars are measured when a link is pressed. A later change of the timeline must not scroll the page again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal]);

  // The mark goes away by itself. Left on, it would stay for whoever asked for less motion, and play again on every return to its view.
  useEffect(() => {
    if (!highlight) return;
    const timer = window.setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlight]);

  const askAbout = useCallback(
    (id: string) => {
      const serial = serials?.[id];
      if (serial == null) return;
      askCount.current += 1;
      setAsked({ id, serial, tick: askCount.current });
      setDockOpen(true);
      setDrawerOpen(!docked);
    },
    [serials, docked],
  );
  const stopAsking = useCallback(() => setAsked(null), []);

  // The question ends with its widget: removed, or gone with its view.
  const asking = asked && serials?.[asked.id] === asked.serial ? asked : null;
  useEffect(() => {
    if (asked && !asking) setAsked(null);
  }, [asked, asking]);

  const dispatch = useCallback(
    (actions: DashboardAction | DashboardAction[]) => {
      if (loaded) send({ type: "apply", actions: Array.isArray(actions) ? actions : [actions], rules: loaded.rules });
    },
    [loaded],
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable || target.closest("dialog"))) return;
      event.preventDefault();
      send({ type: event.shiftKey ? "redo" : "undo" });
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const liveRange = preview?.range ?? present?.range ?? null;
  const liveCompare = preview?.compare ?? present?.compare ?? null;
  // The brush moves at once. The widgets follow a beat later, so a drag stays smooth.
  const drawnRange = useDeferredValue(liveRange);
  const drawnCompare = useDeferredValue(liveCompare);

  const context = useMemo<PanelContext | null>(() => {
    if (!loaded || !present || !drawnRange) return null;
    return {
      index: loaded.index,
      store: loaded.store,
      runs: loaded.runs,
      locale,
      t,
      today: loaded.today,
      extent: loaded.extent,
      range: drawnRange,
      compare: drawnCompare,
      state: present,
      dispatch,
      // Another widget that took the id of the one that was shown is not lit up.
      highlightId: highlight && serials?.[highlight.id] === highlight.serial ? highlight.id : null,
      highlightTick: highlight?.tick ?? 0,
      askingId: asking?.id ?? null,
      onAskAbout: askAbout,
    };
  }, [loaded, present, drawnRange, drawnCompare, locale, t, dispatch, highlight, serials, asking?.id, askAbout]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onRange = useCallback(
    (range: Range, final: boolean) => {
      if (final) {
        setPreview((current) => (current?.compare ? { compare: current.compare } : null));
        dispatch({ type: "setRange", from: range.from, to: range.to });
      } else {
        setPreview((current) => ({ ...current, range }));
      }
    },
    [dispatch],
  );

  const onCompare = useCallback(
    (points: string[], final: boolean) => {
      const compare = compareOf(points);
      if (final || !compare) {
        setPreview((current) => (current?.range ? { range: current.range } : null));
        dispatch(compare ? { type: "setComparePoints", points } : { type: "clearCompare" });
      } else {
        setPreview((current) => ({ ...current, compare }));
      }
    },
    [dispatch],
  );

  function onDragEnd(event: DragEndEvent) {
    if (!present || !event.over || event.active.id === event.over.id) return;
    const toIndex = present.widgets.findIndex((item) => item.id === event.over?.id);
    if (toIndex >= 0) dispatch({ type: "moveWidget", id: String(event.active.id), toIndex });
  }

  async function share() {
    if (!present) return;
    // A link the page would refuse to open is not copied.
    const fragment = shareFragment(present);
    if (!fragment) {
      setCopied("tooLong");
    } else {
      try {
        // The permalink restores view, range, comparison and series. The fragment keeps the exact widgets of a shared panel.
        const published = view != null && loaded?.rules.viewOf(present.widgets) === view;
        const query = panelSearch("", { view, panel: panelId, state: present, published }, locale);
        await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}${query}#${fragment}`);
        setCopied("ok");
      } catch {
        setCopied("failed");
      }
    }
    window.setTimeout(() => setCopied(""), fragment ? 2200 : 5000);
  }

  useEffect(() => {
    function stampPrintTime() {
      flushSync(() => setPrintGeneratedAt(new Date().toISOString()));
    }
    window.addEventListener("beforeprint", stampPrintTime);
    return () => window.removeEventListener("beforeprint", stampPrintTime);
  }, []);

  useEffect(() => {
    if (!exportOpen) return;
    function close(event: MouseEvent | KeyboardEvent) {
      if (event instanceof KeyboardEvent ? event.key === "Escape" : !exportMenu.current?.contains(event.target as Node)) {
        setExportOpen(false);
      }
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [exportOpen]);

  function exportView(kind: "csv" | "json") {
    if (!present || !context) return;
    const panel = panelExportOf(present.widgets, context, (widget) => titleFor(widget, context), saved.panel?.title ?? t.title);
    if (kind === "csv") downloadCsv(panelFilename(panel.meta, "csv"), panelCsv(panel));
    else downloadJson(panelFilename(panel.meta, "json"), panelJson(panel));
    setExportOpen(false);
  }

  if (loadFailed) {
    return <p className={`${ECONOMY_SHELL} py-24 text-center text-sm text-[var(--muted-strong)]`}>{t.loadFailed}</p>;
  }
  if (!loaded || !present || !serials || !context || !liveRange) {
    return (
      <div className={`${ECONOMY_SHELL} py-10`} aria-busy="true">
        <p className="text-sm text-[var(--muted-strong)]">{t.loading}</p>
        <div className="mt-4 h-24 animate-pulse rounded-md bg-[var(--panel-strong)]" />
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, position) => (
            <div key={position} className="h-36 animate-pulse rounded-md bg-[var(--panel-strong)]" />
          ))}
        </div>
      </div>
    );
  }

  const shell = ECONOMY_SHELL;
  const tool = `inline-flex h-8 items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--panel-strong)] disabled:opacity-40 ${FOCUS_RING}`;
  const instead = kept ? shownInstead(kept, view) : null;
  const resetLabel = saved.panel ? saved.t.revert : view ? s.viewResetNamed(t.presets[view]) : t.reset;
  const printCopy = PRINT_COPY[locale];
  const published = view != null && loaded.rules.viewOf(present.widgets) === view;
  const printMeta = printReportMeta({
    locale,
    viewTitle: saved.panel?.title ?? (view ? t.presets[view] : t.title),
    from: present.range.from,
    to: present.range.to,
    vintage: loaded.index.vintage,
    generatedAt: printGeneratedAt,
    permalink: printPermalink(locale, panelSearch("", { view, panel: panelId, state: present, published }, locale)),
  });
  const appendix = printAppendix(locale, present.widgets, loaded.index);

  return (
    <div className="economy-print-root w-full pb-16">
      <div className={shell}>
        <PrintReportHeader locale={locale} meta={printMeta} />
      </div>
      {/* One line: the title and what the data is as of, and the panel's own tools on the right. */}
      <div className={`${shell} no-print flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3 md:flex-nowrap`}>
        <div className="flex w-full min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 md:w-auto md:flex-1">
          <h1 className="font-serif text-xl leading-tight text-[var(--ink)] [overflow-wrap:anywhere] sm:text-2xl">{saved.panel?.title ?? t.title}</h1>
          <p className="text-[11px] tabular-nums text-[var(--muted)]">
            {t.snapshot(
              formatDay(dayNumber(loaded.today), locale),
              loaded.index.list().filter((item) => loaded.index.has(item.id)).length,
              new Intl.NumberFormat(locale === "es" ? "es-AR" : "en-US").format(loaded.points),
            )}
            {SAVING ? <SavedMark saved={saved} /> : null}
          </p>
          <FreshnessMark freshness={panelFreshness(loaded.index.vintage, calendarToday())} t={t} locale={locale} />
          <button type="button" className={`${tool} h-7`} onClick={() => setSourcesOpen(true)}>
            {t.freshness.open}
          </button>
          {/* The calculator reads the panel's series and changes nothing in the panel: it opens over the page and leaves the cards where they are. */}
          <CalculatorTool index={loaded.index} locale={locale} className={`${tool} h-7`} />
        </div>
        {/* On a phone the tools take their own line and wrap inside it; from md they sit beside the title, whole. */}
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 md:shrink-0">
          <button type="button" className={`${tool} !border-[var(--ink)] !bg-[var(--ink)] !text-white hover:!bg-black`} onClick={() => setBuilder({ widget: null })}>
            <Plus className="h-3.5 w-3.5" />
            {t.addWidget}
          </button>
          <button type="button" className={tool} onClick={() => send({ type: "undo" })} disabled={history?.past.length === 0} aria-label={t.undo} title={t.undo}>
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button type="button" className={tool} onClick={() => send({ type: "redo" })} disabled={history?.future.length === 0} aria-label={t.redo} title={t.redo}>
            <Redo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            className={tool}
            onClick={() => {
              flushSync(() => setPrintGeneratedAt(new Date().toISOString()));
              window.print();
            }}
            title={printCopy.button}
            aria-label={printCopy.button}
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{printCopy.button}</span>
          </button>
          <button type="button" className={tool} onClick={() => void share()} title={t.share}>
            {copied === "ok" ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
            <span className={copied === "failed" || copied === "tooLong" ? undefined : "hidden sm:inline"} aria-live="polite">
              {copied === "ok" ? t.shared : copied === "failed" ? t.shareFailed : copied === "tooLong" ? t.shareTooLong : t.share}
            </span>
          </button>
          <div ref={exportMenu} className="relative">
            <button
              type="button"
              className={tool}
              onClick={() => setExportOpen((value) => !value)}
              title={t.exportPanel}
              aria-label={t.exportPanel}
              aria-expanded={exportOpen}
              aria-haspopup="menu"
              disabled={present.widgets.length === 0}
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.exportPanel}</span>
            </button>
            {exportOpen ? (
              <div role="menu" className="absolute right-0 z-30 mt-1 min-w-44 rounded border border-[var(--border-strong)] bg-[var(--panel)] py-1 shadow-md">
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full px-2 py-1.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--panel-strong)]"
                  onClick={() => exportView("csv")}
                >
                  {t.exportPanelCsv}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full px-2 py-1.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--panel-strong)]"
                  onClick={() => exportView("json")}
                >
                  {t.exportPanelJson}
                </button>
              </div>
            ) : null}
          </div>
          <button type="button" className={tool} onClick={resetView} disabled={saved.panel ? !saved.unsaved : view != null && !modified} title={resetLabel} aria-label={resetLabel}>
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          {SAVING ? <SaveTools saved={saved} locale={locale} /> : null}
          {!dockOpen ? (
            <button
              ref={dockButton}
              type="button"
              className={`${tool} hidden lg:inline-flex`}
              onClick={() => {
                setDockOpen(true);
                // This button goes away: the focus moves to what it opened.
                window.requestAnimationFrame(() => chat.current?.focus({ preventScroll: true }));
              }}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              {t.chatTitle}
            </button>
          ) : null}
        </div>
      </div>

      <div className="no-print contents">
      <TimelineBar top={headerHeight} locale={locale} extent={loaded.extent} range={liveRange} compare={liveCompare} onCompare={onCompare} onResting={setBarHeight}>
        <Timeline
          index={loaded.index}
          locale={locale}
          t={t}
          extent={loaded.extent}
          today={loaded.today}
          range={liveRange}
          compare={liveCompare}
          onRange={onRange}
          onCompare={onCompare}
        />
      </TimelineBar>
      </div>

      <div className={`${shell} flex items-start gap-4 pt-3`}>
        <div className="@container min-w-0 flex-1">
          <div className="no-print">
            <ViewsBar locale={locale} t={t} view={view} modified={modified} onView={openView} onReset={resetView} />
          </div>

          {kept ? (
            <div role="status" className="no-print mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2 text-xs text-[var(--ink)]">
              <p className="min-w-0 flex-1 basis-64 leading-relaxed">{instead === "panel" ? t.sharedNotice : instead ? s.viewOver(t.presets[instead]) : s.otherOver}</p>
              <button type="button" className={tool} onClick={backToOwnPanel}>
                {t.sharedBack}
              </button>
              <button type="button" className={`${tool} !border-[var(--ink)] !bg-[var(--ink)] !text-white hover:!bg-black`} onClick={keepThisPanel}>
                {instead === "panel" || !instead ? t.sharedKeep : s.viewKeep}
              </button>
            </div>
          ) : null}
          {SAVING ? (
            <div className="no-print">
              <SavedStrips saved={saved} onClose={letGo} onBack={(id) => (history?.panels[id] ? send({ type: "panel", id, rules: loaded.rules }) : void openSaved(id))} />
            </div>
          ) : null}

          {present.widgets.length === 0 ? (
            <div className="grid min-h-56 place-items-center rounded-md border border-dashed border-[var(--border-strong)] px-6 py-12 text-center text-sm text-[var(--muted-strong)]">
              <p className="max-w-sm">{t.emptyPanel}</p>
            </div>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={present.widgets.map((item) => item.id)} strategy={rectSortingStrategy}>
                <div className={CARD_GRID}>
                  {present.widgets.map((widget) => (
                    <WidgetCard key={widget.id} widget={widget} context={context} onEdit={(item) => setBuilder({ widget: item })} />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
          <PrintReportAppendix locale={locale} appendix={appendix} />
        </div>

        {/* Behind the drawer. A press closes it; the keyboard has Escape and the chat's own button. */}
        <div
          aria-hidden="true"
          onClick={closeDrawer}
          className={`no-print fixed inset-0 z-40 bg-[rgba(28,25,23,0.35)] transition-opacity duration-300 motion-reduce:transition-none lg:hidden ${drawer ? "opacity-100" : "pointer-events-none opacity-0"}`}
        />
        {/* The column is at least as tall as the chat ever gets, so the page keeps its length while the chat fits itself to the window. */}
        <div
          ref={setColumnEl}
          style={{ "--chat-top": `${chatTop}px` } as CSSProperties}
          className={`no-print contents ${dockOpen ? "lg:block" : "lg:hidden"} lg:min-h-[calc(100dvh-var(--chat-top)-4rem)] lg:w-80 lg:shrink-0 lg:self-stretch xl:w-[23rem]`}
        >
          <aside
            ref={chat}
            tabIndex={-1}
            aria-label={t.chatTitle}
            role={docked ? undefined : "dialog"}
            aria-modal={drawer ? true : undefined}
            inert={!docked && !drawerOpen}
            className={`outline-none max-lg:fixed max-lg:right-0 max-lg:top-[var(--drawer-top,0px)] max-lg:z-50 max-lg:h-[var(--drawer-h,100dvh)] max-lg:w-[min(92vw,23rem)] max-lg:p-2 max-lg:pb-[var(--drawer-gap,5rem)] max-lg:duration-300 max-lg:ease-[cubic-bezier(0.32,0.72,0,1)] max-lg:motion-reduce:transition-none lg:sticky lg:top-[var(--chat-top)] lg:z-10 lg:h-[var(--dock-h,calc(100dvh-var(--chat-top)-7.5rem))] ${
              drawerOpen ? "max-lg:transition-transform" : "max-lg:invisible max-lg:translate-x-full max-lg:transition-[translate,visibility]"
            }`}
          >
            <ChatPanel
              context={context}
              person={saved.owner}
              serials={serials}
              asking={asking}
              onStopAsking={stopAsking}
              onShow={showWidget}
              // The chat in its column leaves the grid in sight: what a reply changed is shown at once. The drawer covers it, and there the reader presses its link.
              onChanged={docked && dockOpen ? showWidget : undefined}
              onHide={() => {
                returnFocus.current = true;
                if (docked) setDockOpen(false);
                else setDrawerOpen(false);
              }}
            />
          </aside>
        </div>
      </div>

      {!drawerOpen ? (
        <button
          ref={chatButton}
          type="button"
          onClick={() => setDrawerOpen(true)}
          // Below an open card menu (z-30) and an expanded card (z-40), which it would otherwise cover on a phone.
          className="no-print fixed bottom-20 right-4 z-20 inline-flex h-11 items-center gap-2 rounded-full bg-[var(--ink)] px-4 text-sm font-medium text-white shadow-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)] lg:hidden"
        >
          <MessageSquareText className="h-4 w-4" />
          {t.chatTitle}
        </button>
      ) : null}

      {builder ? (
        <div className="no-print">
          <Builder context={context} initial={builder.widget} onClose={() => setBuilder(null)} />
        </div>
      ) : null}
      {sourcesOpen ? (
        <div className="no-print">
          <SourceFreshnessDrawer context={context} today={calendarToday()} onClose={() => setSourcesOpen(false)} />
        </div>
      ) : null}
      {SAVING ? (
        <div className="no-print">
          <SavedDialogs saved={saved} locale={locale} today={loaded.today} name={view ? t.presets[view] : null} context={context} />
        </div>
      ) : null}
      <div className="no-print">
        <SavedNotice saved={saved} />
      </div>
    </div>
  );
}
