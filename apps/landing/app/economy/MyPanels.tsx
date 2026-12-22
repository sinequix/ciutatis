import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { Pencil, Trash2, Undo2 } from "lucide-react";
import { MAX_PANEL_TITLE } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import type { SavedSummary } from "./saved";
import { SAVED_COPY, savedDate } from "./saved-copy";
import { FOCUS_RING } from "./shell";
import type { PanelListState } from "./usePanelList";

const BUTTON = `inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--panel-strong)] disabled:opacity-40 ${FOCUS_RING}`;
const SOLID = `${BUTTON} !border-[var(--ink)] !bg-[var(--ink)] !text-[var(--panel)] hover:!bg-[var(--muted-strong)]`;

/** "Mis paneles": the same list in the panel's dialog and in the account page. */
export function MyPanels({
  locale,
  panels,
  openId,
  opening,
  unsaved,
  problem,
  href,
  onOpen,
}: {
  locale: Locale;
  panels: PanelListState;
  /** The one on screen, in the panel. */
  openId?: string | null;
  opening?: string | null;
  /** The ones with edits that are only in this browser. */
  unsaved: ReadonlySet<string>;
  /** Why the last one that was pressed did not open. */
  problem?: string | null;
  href: (id: string) => string;
  /** Without it, a panel is a link like any other. */
  onOpen?: (panel: SavedSummary) => void;
}) {
  const t = SAVED_COPY[locale];
  const root = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  /** What takes the focus when the control that had it goes away. */
  const next = useRef<string | null>(null);
  const { list, failure, busy, gone, said } = panels;

  useEffect(() => {
    if (!next.current) return;
    const target = root.current?.querySelector<HTMLElement>(`[data-focus="${next.current}"]`);
    if (!target) return;
    next.current = null;
    target.focus();
  });

  async function submit(event: FormEvent, panel: SavedSummary) {
    event.preventDefault();
    const title = editing?.title.trim();
    if (!title || busy) return;
    if (title === panel.title || (await panels.rename(panel, title))) {
      next.current = `rename-${panel.id}`;
      setEditing(null);
    }
  }

  async function remove(panel: SavedSummary) {
    if (busy) return;
    if (await panels.remove(panel)) next.current = "restore";
    else next.current = `remove-${panel.id}`;
    setAsking(null);
  }

  async function restore() {
    const id = gone?.panel.id;
    if (busy || !id) return;
    if (await panels.restore()) next.current = `open-${id}`;
  }

  function press(event: MouseEvent<HTMLAnchorElement>, panel: SavedSummary) {
    // A click meant for another tab or window stays the browser's.
    if (!onOpen || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    if (!opening) onOpen(panel);
  }

  const problems = problem ?? (failure ? t.failures[failure] : null);

  return (
    <div ref={root} className="space-y-3 text-sm text-[var(--ink)]">
      {problems ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2 text-xs leading-relaxed">
          <p className="min-w-0 flex-1 basis-48">{problems}</p>
          {!list ? (
            <button type="button" className={BUTTON} onClick={() => void panels.refresh()}>
              {t.retry}
            </button>
          ) : null}
        </div>
      ) : null}
      {/* Always there, so a screen reader hears what is written in it. */}
      <div role="status" className={gone || said ? "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2 text-xs leading-relaxed" : undefined}>
        {gone ? (
          <>
            <p className="min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]">{t.removed(gone.panel.title)}</p>
            <button type="button" data-focus="restore" className={BUTTON} onClick={() => void restore()} aria-disabled={busy != null}>
              <Undo2 className="h-3.5 w-3.5" />
              {t.undo}
            </button>
          </>
        ) : said ? (
          <p className="[overflow-wrap:anywhere]">{said.kind === "renamed" ? t.renamed : t.restored(said.title)}</p>
        ) : null}
      </div>

      {!list ? (
        failure ? null : <p className="text-[var(--muted-strong)]">{t.loading}</p>
      ) : (
        <>
          <p className="text-xs tabular-nums text-[var(--muted-strong)]">{t.count(list.panels.length, list.limit)}</p>
          {list.panels.length === 0 ? (
            <p className="rounded-md border border-dashed border-[var(--border-strong)] px-4 py-6 text-center text-[var(--muted-strong)]">{t.empty}</p>
          ) : (
            <ul className="divide-y divide-[var(--border)] rounded-md border border-[var(--border-strong)] bg-[var(--panel)]">
              {list.panels.map((panel) => (
                <li key={panel.id} className="space-y-2 px-3 py-3" aria-busy={busy === panel.id || opening === panel.id}>
                  {editing?.id === panel.id ? (
                    <form
                      onSubmit={(event) => void submit(event, panel)}
                      onKeyDown={(event) => {
                        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
                        // It closes the field, and not the dialog the list is in.
                        event.preventDefault();
                        event.stopPropagation();
                        next.current = `rename-${panel.id}`;
                        setEditing(null);
                      }}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <input
                        autoFocus
                        aria-label={t.titleLabel}
                        value={editing.title}
                        maxLength={MAX_PANEL_TITLE}
                        onChange={(event) => setEditing({ id: panel.id, title: event.target.value })}
                        className="h-9 min-w-0 flex-1 basis-48 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2 text-base text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] sm:text-sm"
                      />
                      <button type="submit" className={SOLID} disabled={!editing.title.trim()} aria-disabled={busy != null}>
                        {busy === panel.id ? t.saving : t.save}
                      </button>
                      <button
                        type="button"
                        className={BUTTON}
                        onClick={() => {
                          next.current = `rename-${panel.id}`;
                          setEditing(null);
                        }}
                      >
                        {t.cancel}
                      </button>
                    </form>
                  ) : (
                    <div className="min-w-0">
                      <p className="font-medium [overflow-wrap:anywhere]">
                        {panel.title}
                        {openId === panel.id ? <span className="ml-2 inline-block rounded-full bg-[var(--accent-soft)] px-2 py-0.5 align-middle text-xs font-medium">{t.openNow}</span> : null}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-[var(--muted-strong)]">
                        {[t.widgets(panel.widgets), t.savedOn(savedDate(panel.updatedAt, locale)), panel.followLatest ? t.follows : t.fixed].join(" · ")}
                      </p>
                      {unsaved.has(panel.id) ? <p className="mt-0.5 text-xs font-medium">{t.unsaved}</p> : null}
                      {panel.note ? <p className="mt-1 text-xs leading-relaxed text-[var(--muted-strong)] [overflow-wrap:anywhere]">{panel.note}</p> : null}
                    </div>
                  )}
                  {editing?.id === panel.id ? null : asking === panel.id ? (
                    <div role="group" aria-label={t.removeNamed(panel.title)} className="flex flex-wrap items-center gap-2">
                      <p className="min-w-0 flex-1 basis-48 text-xs leading-relaxed [overflow-wrap:anywhere]">{t.removeAsk(panel.title, unsaved.has(panel.id))}</p>
                      <button type="button" className={SOLID} onClick={() => void remove(panel)} aria-disabled={busy != null}>
                        {t.remove}
                      </button>
                      <button
                        type="button"
                        data-focus={`keep-${panel.id}`}
                        className={BUTTON}
                        onClick={() => {
                          next.current = `remove-${panel.id}`;
                          setAsking(null);
                        }}
                      >
                        {t.cancel}
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <a href={href(panel.id)} data-focus={`open-${panel.id}`} aria-label={t.openNamed(panel.title)} onClick={(event) => press(event, panel)} className={BUTTON}>
                        {opening === panel.id ? t.opening : t.open}
                      </a>
                      <button
                        type="button"
                        data-focus={`rename-${panel.id}`}
                        aria-label={t.renameNamed(panel.title)}
                        className={BUTTON}
                        onClick={() => {
                          setAsking(null);
                          setEditing({ id: panel.id, title: panel.title });
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        {t.rename}
                      </button>
                      <button
                        type="button"
                        data-focus={`remove-${panel.id}`}
                        aria-label={t.removeNamed(panel.title)}
                        className={BUTTON}
                        onClick={() => {
                          next.current = `keep-${panel.id}`;
                          setAsking(panel.id);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {t.remove}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
