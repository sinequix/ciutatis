import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ChartLine, Check, Code2, Download, Maximize2, Minimize2, Table2 } from "lucide-react";
import { seriesRefIds, widgetTitle, type WidgetSpan, type WidgetSpec } from "@ciutatis/economy";
import { ChartScale, useChartScale } from "./Chart";
import { isCompared } from "./Compare";
import { iframeSnippet, toYearMonth } from "./embed";
import {
  cardCsv,
  cardExportOf,
  cardFilename,
  cardJson,
  downloadCsv,
  downloadJson,
  downloadSvg,
  downloadBlob,
  findChartSvg,
  rasterizeSvgToPng,
  serializeChartSvg,
  wrapChartSvg,
  wrappedChartSize,
} from "./export";
import { InfoButton } from "./Info";
import { HighlightRing } from "./Motion";
import { drawnRefs, refUnofficial, type PanelContext } from "./lib";

/**
 * The card around a widget: its title, what it is, its table, and the whole screen. It changes nothing
 * of the panel. The panel's own card (`Widgets.tsx`) adds the handle to move it, the question to the
 * chat and the menu; a published panel (`SharedPanel.tsx`) shows it as it is.
 */

const SPAN_CLASS: Record<WidgetSpan, string> = {
  1: "col-span-1",
  2: "col-span-2",
  3: "col-span-2 @4xl:col-span-3",
  4: "col-span-2 @4xl:col-span-4",
};

/** The grid the cards go in. Their widths above are columns of it. */
export const CARD_GRID = "grid grid-cols-2 gap-3 @4xl:grid-cols-4";

export const CARD_BUTTON =
  "grid h-6 w-6 shrink-0 place-items-center rounded text-[var(--muted)] transition-colors hover:bg-[var(--panel-strong)] hover:text-[var(--ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]";

export function titleFor(widget: WidgetSpec, context: Pick<PanelContext, "t" | "index">): string {
  const { t, index } = context;
  if (widget.title) return widget.title;
  if (widget.kind === "definitions") return `${t.kinds.definitions}: ${widget.group ? t.groups[widget.group] : ""}`;
  if (widget.kind === "simulation") {
    const kind = widget.simulation?.kind;
    return kind === "fx-rebase" ? t.simRebase : kind === "reserve-purchases-off" ? t.simPurchases : t.simShock;
  }
  if (widget.series.length === 0) return t.kinds[widget.kind];
  const names = widget.series.map((ref) => widgetTitle(index, { kind: widget.kind, series: [ref] }));
  // A regression is named for what it explains: the first series, then what explains it.
  if (widget.kind === "regression" && names.length >= 2) return names.length === 2 ? `${names[0]} ~ ${names[1]}` : `${names[0]} ~ ${names[1]} +${names.length - 2}`;
  return names.length <= 2 ? names.join(" · ") : `${names[0]} +${names.length - 1}`;
}

/** The mark a number carries when no public body publishes it, or, with its own words, when it may not be republished. */
export function UnofficialBadge({ context, label, note }: { context: Pick<PanelContext, "t">; label?: string; note?: string }) {
  return (
    <span
      className="mt-1 block w-fit rounded-sm border border-[var(--border-strong)] px-1 py-0.5 font-sans text-[10px] font-normal uppercase leading-none tracking-wide text-[var(--muted-strong)]"
      title={note ?? context.t.unofficialNote}
    >
      {label ?? context.t.unofficial}
    </span>
  );
}

export interface CardView {
  table: boolean;
  expanded: boolean;
  setTable: (table: boolean) => void;
  setExpanded: (expanded: boolean) => void;
}

export function CardFrame({
  widget,
  context,
  handle,
  before,
  after,
  move,
  children,
}: {
  widget: WidgetSpec;
  context: PanelContext;
  /** Goes before the title. A card that fills the screen does not move, and has none. */
  handle?: ReactNode;
  /** Buttons before and after the card's own. */
  before?: (view: CardView) => ReactNode;
  after?: (view: CardView) => ReactNode;
  /** What moves the card, in a panel that can be put in order. */
  move?: { setNodeRef: (node: HTMLElement | null) => void; style: CSSProperties; dragging: boolean };
  children: (view: CardView) => ReactNode;
}) {
  const { t } = context;
  const [table, setTable] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [embedCopy, setEmbedCopy] = useState<"" | "ok" | "failed">("");
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const exportMenu = useRef<HTMLDivElement>(null);
  const cardNode = useRef<HTMLElement | null>(null);
  const [body, scale] = useChartScale<HTMLDivElement>(expanded);
  const view: CardView = { table, expanded, setTable, setExpanded };
  const embedSeries = widget.series[0] ? seriesRefIds(widget.series[0])[0] : undefined;
  // The kinds that have a second reading as rows. With a comparison on, all but the chart have their figures in the card already.
  const hasTable = widget.kind === "chart" || (!isCompared(widget, context.compare) && ["scatter", "regression", "event", "sankey"].includes(widget.kind));
  const exportable = cardExportOf(widget, context, titleFor(widget, context));

  useEffect(() => {
    if (!expanded) return;
    function close(event: KeyboardEvent) {
      if (event.key === "Escape") setExpanded(false);
    }
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [expanded]);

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

  function failExport() {
    setExportFailed(true);
    window.setTimeout(() => setExportFailed(false), 2200);
  }

  function downloadCard(kind: "csv" | "json" | "svg" | "png") {
    if (!exportable) return;
    try {
      if (kind === "csv") {
        downloadCsv(cardFilename(exportable.meta, "csv"), cardCsv(exportable));
        setExportOpen(false);
        return;
      }
      if (kind === "json") {
        downloadJson(cardFilename(exportable.meta, "json"), cardJson(exportable));
        setExportOpen(false);
        return;
      }
      const svg = cardNode.current ? findChartSvg(cardNode.current) : null;
      if (!svg) {
        failExport();
        return;
      }
      const serialized = serializeChartSvg(svg);
      const wrapped = wrapChartSvg({
        svg: serialized.markup,
        width: serialized.width,
        height: serialized.height,
        title: exportable.meta.title,
        source: exportable.meta.source,
        attribution: exportable.meta.attribution,
      });
      if (kind === "svg") {
        downloadSvg(cardFilename(exportable.meta, "svg"), wrapped);
        setExportOpen(false);
        return;
      }
      const size = wrappedChartSize(serialized.width, serialized.height);
      void rasterizeSvgToPng(wrapped, size.width, size.height).then(
        (blob) => {
          downloadBlob(cardFilename(exportable.meta, "png"), blob);
          setExportOpen(false);
        },
        () => failExport(),
      );
    } catch {
      failExport();
    }
  }

  const title = titleFor(widget, context);
  const asking = context.askingId === widget.id;

  return (
    <article
      ref={(node) => {
        cardNode.current = node;
        move?.setNodeRef(node);
      }}
      id={`economy-widget-${widget.id}`}
      data-widget-id={widget.id}
      style={expanded ? undefined : move?.style}
      className={
        expanded
          ? "print-card fixed inset-2 z-40 flex min-w-0 flex-col overflow-y-auto rounded-md border border-[var(--border-strong)] bg-[var(--panel)] shadow-2xl sm:inset-6"
          : `print-card ${SPAN_CLASS[widget.span]} relative flex min-w-0 flex-col rounded-md border ${asking ? "border-[var(--accent)]" : "border-[var(--border)]"} bg-[var(--panel)] shadow-[0_1px_2px_rgba(28,25,23,0.04)] transition-colors ${
              move?.dragging ? "z-20 opacity-80 shadow-lg" : ""
            }`
      }
    >
      {!expanded && context.highlightId === widget.id ? <HighlightRing tick={context.highlightTick ?? 0} /> : null}
      {/* On a card too narrow for the title and the buttons, the buttons go on a line of their own above it. */}
      <header className="flex flex-wrap-reverse items-end gap-x-1 px-2 pt-2">
        <div className="flex min-w-0 flex-1 basis-40 items-start gap-1">
          {expanded ? null : handle}
          <h2 className={`min-w-0 flex-1 font-serif leading-snug text-[var(--ink)] ${expanded ? "pl-1 text-xl" : `py-0.5 text-[15px] ${handle ? "" : "pl-1"}`}`} title={title}>
            <span className="line-clamp-2">{title}</span>
            {drawnRefs(widget).some((item) => refUnofficial(context.index, item)) ? <UnofficialBadge context={context} /> : null}
          </h2>
        </div>
        <div className="no-print ml-auto flex shrink-0 items-center gap-0.5">
          <InfoButton widget={widget} title={title} context={context} className={CARD_BUTTON} />
          {before?.(view)}
          {embedSeries ? (
            <button
              type="button"
              onClick={() => {
                const snippet = iframeSnippet({
                  locale: context.locale,
                  seriesId: embedSeries,
                  from: toYearMonth(context.range.from),
                  to: toYearMonth(context.range.to),
                  title: titleFor(widget, context),
                });
                void navigator.clipboard.writeText(snippet).then(
                  () => {
                    setEmbedCopy("ok");
                    window.setTimeout(() => setEmbedCopy(""), 2200);
                  },
                  () => {
                    setEmbedCopy("failed");
                    window.setTimeout(() => setEmbedCopy(""), 2200);
                  },
                );
              }}
              className={CARD_BUTTON}
              aria-label={embedCopy === "ok" ? t.embedCopied : embedCopy === "failed" ? t.embedCopyFailed : t.copyEmbed}
              title={embedCopy === "ok" ? t.embedCopied : embedCopy === "failed" ? t.embedCopyFailed : t.copyEmbed}
            >
              {embedCopy === "ok" ? <Check className="h-3.5 w-3.5" /> : <Code2 className="h-3.5 w-3.5" />}
            </button>
          ) : null}
          {exportable ? (
            <div ref={exportMenu} className="relative">
              <button
                type="button"
                onClick={() => setExportOpen((value) => !value)}
                className={CARD_BUTTON}
                aria-label={exportFailed ? t.exportFailed : t.exportMenu}
                title={exportFailed ? t.exportFailed : t.exportMenu}
                aria-expanded={exportOpen}
                aria-haspopup="menu"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
              {exportOpen ? (
                <div
                  role="menu"
                  className="absolute right-0 z-30 mt-1 min-w-44 rounded border border-[var(--border-strong)] bg-[var(--panel)] py-1 shadow-md"
                >
                  {(
                    [
                      ["csv", t.exportCsv],
                      ["json", t.exportJson],
                      ["svg", t.exportSvg],
                      ["png", t.exportPng],
                    ] as const
                  ).map(([kind, label]) => (
                    <button
                      key={kind}
                      type="button"
                      role="menuitem"
                      className="flex w-full px-2 py-1.5 text-left text-xs text-[var(--ink)] hover:bg-[var(--panel-strong)] focus:outline-none focus-visible:bg-[var(--panel-strong)]"
                      onClick={() => downloadCard(kind)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
          {hasTable ? (
            <button
              type="button"
              onClick={() => setTable((value) => !value)}
              className={CARD_BUTTON}
              aria-label={table ? t.showChart : t.showTable}
              title={table ? t.showChart : t.showTable}
              aria-pressed={table}
            >
              {table ? <ChartLine className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
            </button>
          ) : null}
          {widget.kind === "stat" ? null : (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              className={CARD_BUTTON}
              aria-label={expanded ? t.collapse : t.expand}
              title={expanded ? t.collapse : t.expand}
              aria-pressed={expanded}
            >
              {expanded ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          )}
          {after?.(view)}
        </div>
      </header>
      <div className="min-w-0 flex-1 px-3 pb-3 pt-1">
        <div ref={body}>
          <ChartScale value={scale}>{children(view)}</ChartScale>
        </div>
      </div>
    </article>
  );
}
