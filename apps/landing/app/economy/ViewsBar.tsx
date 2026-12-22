import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { RotateCcw } from "lucide-react";
import { PRESET_IDS, type PresetId } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { FOCUS_RING } from "./shell";
import { SHELL_COPY } from "./shell-copy";
import { viewSearch } from "./views";
import type { Copy } from "./lib";

interface Plate {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The row of views. Each one is a link to its own address, so it opens in
 * another tab and its address can be copied. The one the panel is on sits on
 * a brass plate that slides to the next one, and `aria-current` names it.
 */
export function ViewsBar({
  locale,
  t,
  view,
  modified,
  onView,
  onReset,
}: {
  locale: Locale;
  t: Copy;
  view: PresetId | null;
  modified: boolean;
  onView: (view: PresetId) => void;
  onReset: () => void;
}) {
  const s = SHELL_COPY[locale];
  const row = useRef<HTMLElement>(null);
  const [plate, setPlate] = useState<Plate | null>(null);

  // The plate is placed on the current link, wherever the row wrapped it. The first placement does not slide: it mounts there.
  useLayoutEffect(() => {
    const node = row.current;
    if (!node) return;
    const link = node.querySelector<HTMLElement>("a[aria-current]");
    const place = () => setPlate(link ? { x: link.offsetLeft, y: link.offsetTop, width: link.offsetWidth, height: link.offsetHeight } : null);
    place();
    // The row wraps with the width of the page, and a link grows when its font arrives.
    const observer = new ResizeObserver(place);
    observer.observe(node);
    if (link) observer.observe(link);
    return () => observer.disconnect();
  }, [view, modified, locale]);

  function onClick(event: MouseEvent<HTMLAnchorElement>, preset: PresetId) {
    // A click meant for another tab or window stays the browser's.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onView(preset);
  }

  return (
    <nav ref={row} aria-label={t.views} className="relative isolate flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1 pb-3">
      {plate ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0 -z-10 rounded bg-[var(--accent-soft)] shadow-[inset_0_-2px_0_var(--ink)] transition-[transform,width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
          style={{ width: plate.width, height: plate.height, transform: `translate(${plate.x}px, ${plate.y}px)` }}
        />
      ) : null}
      <span aria-hidden="true" className="mr-1 shrink-0 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">
        {t.views}
      </span>
      {PRESET_IDS.map((preset) => {
        const current = preset === view;
        return (
          <a
            key={preset}
            href={viewSearch("", preset, locale)}
            aria-current={current ? "page" : undefined}
            onClick={(event) => onClick(event, preset)}
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded px-2.5 text-xs transition-colors ${FOCUS_RING} ${
              current ? "font-semibold text-[var(--ink)]" : "font-medium text-[var(--muted-strong)] hover:bg-[var(--border)] hover:text-[var(--ink)]"
            }`}
          >
            {t.presets[preset]}
            {current && modified ? (
              <>
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--ink)]" />
                <span className="sr-only">, {s.viewModified}</span>
              </>
            ) : null}
          </a>
        );
      })}
      {view && modified ? (
        <span className="ml-1 inline-flex shrink-0 items-center gap-2 border-l border-[var(--border-strong)] pl-3 text-xs text-[var(--muted-strong)]">
          <span aria-hidden="true">{t.presets[view]} {s.viewModified}</span>
          <button
            type="button"
            title={s.viewResetNamed(t.presets[view])}
            onClick={() => {
              onReset();
              // The button goes away with the changes, so the focus moves to the view it went back to.
              row.current?.querySelector<HTMLElement>("a[aria-current]")?.focus({ preventScroll: true });
            }}
            className={`inline-flex h-8 items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 font-medium text-[var(--ink)] transition-[background-color,scale] hover:bg-[var(--panel-strong)] active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 ${FOCUS_RING}`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {s.viewReset}
          </button>
        </span>
      ) : null}
    </nav>
  );
}
