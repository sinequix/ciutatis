"use client";

import { useCallback, useDeferredValue, useEffect, useMemo, useReducer, useState, type CSSProperties } from "react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, rectSortingStrategy, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { Check, Link2, MessageSquareText, Plus, Redo2, RotateCcw, Undo2 } from "lucide-react";
import {
  IndexedStore,
  PRESET_IDS,
  SeriesIndex,
  SHARE_KEY,
  applyActions,
  isoDay,
  openDashboard,
  presetWidgets,
  shareFragment,
  type DashboardAction,
  type DashboardState,
  type PackedSnapshot,
  type PresetId,
  type SourceRun,
  type WidgetSpec,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { Builder } from "./Builder";
import { ChatPanel } from "./Chat";
import { Timeline } from "./Timeline";
import { WidgetCard } from "./Widgets";
import { COPY, clampIso, formatDay, dayNumber, type PanelContext } from "./lib";

type Range = { from: string; to: string };
type Compare = { a: string; b: string };

const STORAGE_KEY = "ciutatis.economy.panel.v1";
const MAX_HISTORY = 60;

interface Loaded {
  index: SeriesIndex;
  store: IndexedStore;
  runs: SourceRun[];
  today: string;
  extent: Range;
  points: number;
}

interface History {
  past: DashboardState[];
  present: DashboardState;
  future: DashboardState[];
}

type HistoryAction =
  | { type: "init"; state: DashboardState }
  | { type: "apply"; actions: DashboardAction[]; known: (id: string) => boolean; limits: Range }
  | { type: "undo" }
  | { type: "redo" };

/** Keeps every date inside what the snapshot covers. */
function withinLimits(state: DashboardState, limits: Range): DashboardState {
  const from = clampIso(state.range.from, limits.from, limits.to);
  const to = clampIso(state.range.to, limits.from, limits.to);
  const compare = state.compare
    ? { a: clampIso(state.compare.a, limits.from, limits.to), b: clampIso(state.compare.b, limits.from, limits.to) }
    : null;
  const same =
    from === state.range.from && to === state.range.to && compare?.a === state.compare?.a && compare?.b === state.compare?.b;
  return same ? state : { ...state, range: { from, to }, compare };
}

function historyReducer(history: History | null, action: HistoryAction): History | null {
  if (action.type === "init") return { past: [], present: action.state, future: [] };
  if (!history) return history;
  if (action.type === "apply") {
    const next = withinLimits(applyActions(history.present, action.actions, action.known), action.limits);
    if (next === history.present) return history;
    return { past: [...history.past, history.present].slice(-MAX_HISTORY), present: next, future: [] };
  }
  if (action.type === "undo") {
    const previous = history.past[history.past.length - 1];
    if (!previous) return history;
    return { past: history.past.slice(0, -1), present: previous, future: [history.present, ...history.future] };
  }
  const [next, ...rest] = history.future;
  if (!next) return history;
  return { past: [...history.past, history.present], present: next, future: rest };
}

function shiftMonths(iso: string, months: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

function packedFile(mod: unknown): PackedSnapshot {
  const record = mod as { default?: PackedSnapshot } & Partial<PackedSnapshot>;
  if (record.format === "packed-1") return record as PackedSnapshot;
  if (record.default?.format === "packed-1") return record.default;
  throw new Error("snapshot");
}

/** The path of the economy worker's routes, in a build that has them. Empty otherwise. */
const ECONOMY_API = (process.env.NEXT_PUBLIC_ECONOMY_API ?? "").replace(/\/$/, "");
const SNAPSHOT_TIMEOUT_MS = 6000;

/**
 * The snapshot the economy worker serves from the R2 bucket, in a build with that route.
 * The copy bundled with the page otherwise, and whenever the route does not answer with a snapshot.
 */
async function loadSnapshot(): Promise<unknown> {
  if (ECONOMY_API) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), SNAPSHOT_TIMEOUT_MS);
    try {
      const response = await fetch(`${ECONOMY_API}/panel`, { signal: controller.signal, credentials: "omit" });
      if (response.ok) {
        const body: unknown = await response.json();
        if (body && typeof body === "object" && (body as { format?: unknown }).format === "packed-1") return body;
      }
    } catch {
      // No route, a slow one or a body that is not a snapshot: the bundled copy below.
    } finally {
      window.clearTimeout(timer);
    }
  }
  return import("@ciutatis/economy/panel.json");
}

export default function EconomyDashboard({ locale }: { locale: Locale }) {
  const t = COPY[locale];
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [history, send] = useReducer(historyReducer, null);
  const [preview, setPreview] = useState<{ range?: Range; compare?: Compare } | null>(null);
  const [builder, setBuilder] = useState<{ widget: WidgetSpec | null } | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [copied, setCopied] = useState<"" | "ok" | "failed" | "tooLong">("");
  // The reader's saved panel while a shared link shows another one. Nothing is saved until they choose.
  const [kept, setKept] = useState<DashboardState | null>(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [timelineHeight, setTimelineHeight] = useState(0);
  // Set when the element is drawn: the panel renders a loading shell first, so a ref read on load would still be empty.
  const [timelineEl, setTimelineEl] = useState<HTMLDivElement | null>(null);
  // The docked chat is as tall as the room left under where it starts, so its text box is always on screen: before the
  // page scrolls it starts below the title, and once it sticks, below the timeline.
  const [dockEl, setDockEl] = useState<HTMLElement | null>(null);
  const [dockHeight, setDockHeight] = useState<number | null>(null);

  // Load the snapshot in its own chunk, then the panel the reader last had.
  useEffect(() => {
    let cancelled = false;
    void loadSnapshot()
      .then((mod) => {
        // A run that was cancelled must not read the link: reading it removes it from the address.
        if (cancelled) return;
        const packed = packedFile(mod);
        const index = new SeriesIndex(packed);
        const today = index.vintage;
        const first = index.extent()?.from;
        const extent = { from: first != null ? isoDay(first) : shiftMonths(today, -120), to: today };
        const known = (id: string) => index.has(id);
        const fallback = applyActions(
          { version: 1, range: { from: clampIso(shiftMonths(today, -60), extent.from, today), to: today }, compare: null, widgets: [] },
          [{ type: "replaceWidgets", widgets: presetWidgets("overview") }],
          known,
        );
        let stored: string | null = null;
        try {
          stored = window.localStorage.getItem(STORAGE_KEY);
        } catch {
          // Storage can be blocked. A shared link still opens.
          stored = null;
        }
        const hash = window.location.hash;
        const opened = openDashboard({ hash, stored }, known);
        if (hash.replace(/^#/, "").startsWith(SHARE_KEY)) {
          // A shared link opens once, so a reload does not bring it back over the reader's choice.
          window.history.replaceState(null, "", window.location.pathname + window.location.search);
        }
        setKept(opened.kept ? withinLimits(opened.kept, extent) : null);
        setLoaded({
          index,
          store: new IndexedStore(index),
          runs: packed.runs,
          today,
          extent,
          points: packed.data.reduce((total, item) => total + item.t.length, 0),
        });
        send({ type: "init", state: withinLimits(opened.state ?? fallback, extent) });
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const present = history?.present ?? null;

  useEffect(() => {
    // A panel that came from a link does not replace the saved one until the reader keeps it.
    if (!present || kept) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(present));
      } catch {
        // Storage can be full or blocked. The panel still works for this visit.
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [present, kept]);

  // The timeline sticks under the site header, and the chat under both.
  useEffect(() => {
    const header = document.querySelector("header");
    const timeline = timelineEl;
    const update = () => {
      setHeaderHeight(header ? Math.round(header.getBoundingClientRect().height) : 0);
      setTimelineHeight(timeline ? Math.round(timeline.getBoundingClientRect().height) : 0);
    };
    update();
    const observer = new ResizeObserver(update);
    if (header) observer.observe(header);
    if (timeline) observer.observe(timeline);
    return () => observer.disconnect();
  }, [timelineEl]);

  useEffect(() => {
    const dock = dockEl;
    if (!dock) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      // Clear of the site's floating buttons at the bottom right.
      const room = Math.round(window.innerHeight - Math.max(dock.getBoundingClientRect().top, 0) - 64);
      setDockHeight((before) => (before === room ? before : room));
    };
    const later = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", later, { passive: true });
    window.addEventListener("resize", later);
    return () => {
      window.removeEventListener("scroll", later);
      window.removeEventListener("resize", later);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [dockEl, dockOpen, headerHeight, timelineHeight]);

  const dispatch = useCallback(
    (actions: DashboardAction | DashboardAction[]) => {
      if (!loaded) return;
      send({
        type: "apply",
        actions: Array.isArray(actions) ? actions : [actions],
        known: (id) => loaded.index.has(id),
        limits: loaded.extent,
      });
    },
    [loaded],
  );

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) return;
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
    };
  }, [loaded, present, drawnRange, drawnCompare, locale, t, dispatch]);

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
    (compare: Compare | null, final: boolean) => {
      if (!compare) {
        setPreview(null);
        dispatch({ type: "clearCompare" });
      } else if (final) {
        setPreview((current) => (current?.range ? { range: current.range } : null));
        dispatch({ type: "setCompare", a: compare.a, b: compare.b });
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

  function loadPreset(preset: PresetId) {
    if (!loaded) return;
    const debt = loaded.index
      .list("debt")
      .filter((item) => loaded.index.has(item.id))
      .map((item) => item.id);
    dispatch({ type: "replaceWidgets", widgets: presetWidgets(preset, debt) });
  }

  async function share() {
    if (!present) return;
    // A link the page would refuse to open is not copied.
    const fragment = shareFragment(present);
    if (!fragment) {
      setCopied("tooLong");
    } else {
      try {
        await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}#${fragment}`);
        setCopied("ok");
      } catch {
        setCopied("failed");
      }
    }
    window.setTimeout(() => setCopied(""), fragment ? 2200 : 5000);
  }

  function backToOwnPanel() {
    if (!kept) return;
    send({ type: "init", state: kept });
    setKept(null);
  }

  if (loadFailed) {
    return <p className="mx-auto max-w-3xl px-6 py-24 text-center text-sm text-[var(--muted-strong)]">{t.loadFailed}</p>;
  }
  if (!loaded || !present || !context || !liveRange) {
    return (
      <div className="mx-auto w-full max-w-[112rem] px-3 py-10 sm:px-5 lg:px-6" aria-busy="true">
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

  const shell = "mx-auto w-full max-w-[112rem] px-3 sm:px-5 lg:px-6";
  const tool =
    "inline-flex h-8 items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--panel-strong)] disabled:opacity-40";
  const chatTop = headerHeight + timelineHeight + 12;

  return (
    <div className="w-full pb-16">
      {/* One line: the title and what the data is as of, and the panel's own tools on the right. */}
      <div className={`${shell} flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3 md:flex-nowrap`}>
        <div className="flex w-full min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5 md:w-auto md:flex-1">
          <h1 className="font-serif text-xl leading-tight text-[var(--ink)] sm:text-2xl">{t.title}</h1>
          <p className="text-[11px] tabular-nums text-[var(--muted)]">
            {t.snapshot(
              formatDay(dayNumber(loaded.today), locale),
              loaded.index.list().filter((item) => loaded.index.has(item.id)).length,
              new Intl.NumberFormat(locale === "es" ? "es-AR" : "en-US").format(loaded.points),
            )}
          </p>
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
          <button type="button" className={tool} onClick={() => void share()} title={t.share}>
            {copied === "ok" ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
            <span className={copied === "failed" || copied === "tooLong" ? undefined : "hidden sm:inline"} aria-live="polite">
              {copied === "ok" ? t.shared : copied === "failed" ? t.shareFailed : copied === "tooLong" ? t.shareTooLong : t.share}
            </span>
          </button>
          <button type="button" className={tool} onClick={() => loadPreset("overview")} title={t.reset} aria-label={t.reset}>
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          {!dockOpen ? (
            <button type="button" className={`${tool} hidden lg:inline-flex`} onClick={() => setDockOpen(true)}>
              <MessageSquareText className="h-3.5 w-3.5" />
              {t.chatTitle}
            </button>
          ) : null}
        </div>
      </div>

      <div ref={setTimelineEl} className="z-[35] border-y border-[var(--border)] bg-[var(--page)]/95 backdrop-blur-sm md:sticky" style={{ top: headerHeight }}>
        <div className={`${shell} py-2`}>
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
        </div>
      </div>

      <div className={`${shell} flex items-start gap-4 pt-3`}>
        <div className="@container min-w-0 flex-1">
          <div className="pb-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5" role="group" aria-label={t.views}>
              <span className="mr-1 shrink-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">{t.views}</span>
              {PRESET_IDS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => loadPreset(preset)}
                  className="h-8 shrink-0 rounded px-2.5 text-xs font-medium text-[var(--muted-strong)] transition-colors hover:bg-[var(--border)] hover:text-[var(--ink)]"
                >
                  {t.presets[preset]}
                </button>
              ))}
            </div>
          </div>

          {kept ? (
            <div role="status" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2 text-xs text-[var(--ink)]">
              <p className="min-w-0 flex-1 basis-64 leading-relaxed">{t.sharedNotice}</p>
              <button type="button" className={tool} onClick={backToOwnPanel}>
                {t.sharedBack}
              </button>
              <button type="button" className={`${tool} !border-[var(--ink)] !bg-[var(--ink)] !text-white hover:!bg-black`} onClick={() => setKept(null)}>
                {t.sharedKeep}
              </button>
            </div>
          ) : null}

          {present.widgets.length === 0 ? (
            <div className="grid min-h-56 place-items-center rounded-md border border-dashed border-[var(--border-strong)] px-6 py-12 text-center text-sm text-[var(--muted-strong)]">
              <p className="max-w-sm">{t.emptyPanel}</p>
            </div>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={present.widgets.map((item) => item.id)} strategy={rectSortingStrategy}>
                <div className="grid grid-cols-2 gap-3 @4xl:grid-cols-4">
                  {present.widgets.map((widget) => (
                    <WidgetCard key={widget.id} widget={widget} context={context} onEdit={(item) => setBuilder({ widget: item })} />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </div>

        {drawerOpen ? <button type="button" aria-label={t.chatHide} className="fixed inset-0 z-40 bg-[rgba(28,25,23,0.35)] lg:hidden" onClick={() => setDrawerOpen(false)} /> : null}
        <aside
          ref={setDockEl}
          aria-label={t.chatTitle}
          style={{ "--chat-top": `${chatTop}px`, "--chat-h": dockHeight != null ? `${dockHeight}px` : `calc(100vh - ${chatTop}px - 4rem)` } as CSSProperties}
          className={`fixed inset-y-0 right-0 z-50 w-[min(92vw,23rem)] p-2 pb-20 transition-transform duration-200 lg:sticky lg:inset-auto lg:top-[var(--chat-top)] lg:z-10 lg:h-[var(--chat-h)] lg:min-h-[16rem] lg:w-80 lg:shrink-0 lg:translate-x-0 lg:p-0 lg:pb-0 xl:w-[23rem] ${
            drawerOpen ? "translate-x-0" : "translate-x-full"
          } ${dockOpen ? "lg:block" : "lg:hidden"}`}
        >
          <ChatPanel
            context={context}
            onHide={() => {
              setDockOpen(false);
              setDrawerOpen(false);
            }}
          />
        </aside>
      </div>

      {!drawerOpen ? (
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          // Below an open card menu (z-30) and an expanded card (z-40), which it would otherwise cover on a phone.
          className="fixed bottom-20 right-4 z-20 inline-flex h-11 items-center gap-2 rounded-full bg-[var(--ink)] px-4 text-sm font-medium text-white shadow-lg lg:hidden"
        >
          <MessageSquareText className="h-4 w-4" />
          {t.chatTitle}
        </button>
      ) : null}

      {builder ? <Builder context={context} initial={builder.widget} onClose={() => setBuilder(null)} /> : null}
    </div>
  );
}
