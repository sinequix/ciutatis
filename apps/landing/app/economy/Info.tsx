import { useState } from "react";
import { ExternalLink, Info, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Popover } from "radix-ui";
import {
  AUCTION_SOURCE,
  DEBT_PROFILE_SOURCE,
  DEFINITIONS,
  DEFINITION_TEXT_ES,
  MERVAL_SPLICE_SOURCE_ID,
  SERIES_FORMULA_ES,
  formatFormula,
  isRestrictedSeries,
  isUnofficialSeries,
  parseFormula,
  refTitle,
  seriesRefIds,
  seriesRefKey,
  widgetSeriesIds,
  type SeriesMeta,
  type SeriesRef,
  type WidgetSpec,
} from "@ciutatis/economy";
import { Dialog } from "./Dialog";
import { groupSourceFreshness, type FreshnessStatus, type PanelFreshness, type SourceFreshnessRow } from "./freshness";
import { dayNumber, drawnRefs, formatDay, refFrequency, shortName, type Copy, type PanelContext } from "./lib";
import { FOCUS_RING } from "./shell";

/** The calculation of a combined series, with the names a reader knows in place of the ids. */
function calculation(context: PanelContext, ref: SeriesRef): string | null {
  const name = (id: string) => shortName(context.index, id);
  if ("id" in ref) return null;
  if ("op" in ref) return `${name(ref.a)} ${{ ratio: "÷", diff: "−", sum: "+", product: "×" }[ref.op]} ${name(ref.b)}`;
  const parsed = parseFormula(ref.expr);
  return parsed.ok ? formatFormula(parsed.node, name) : ref.expr;
}

/** The (i) of a card: what it shows, what it is computed with, and who publishes it. */
export function InfoButton({ widget, title, context, className }: { widget: WidgetSpec; title: string; context: PanelContext; className: string }) {
  const { t } = context;
  const [open, setOpen] = useState(false);
  const still = useReducedMotion();
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" className={`no-print ${className}`} aria-label={`${t.info.open}: ${title}`} title={t.info.open}>
          <Info className="h-3.5 w-3.5" />
        </button>
      </Popover.Trigger>
      <AnimatePresence>
        {open ? (
          <Popover.Portal forceMount>
            <Popover.Content
              asChild
              forceMount
              align="end"
              sideOffset={6}
              collisionPadding={10}
              aria-label={`${t.info.open}: ${title}`}
              // Escape closes this and not the card behind it, which also listens for it when it fills the screen.
              onEscapeKeyDown={(event) => event.stopPropagation()}
            >
              <motion.div
                initial={still ? false : { opacity: 0, y: -4, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, transition: { duration: still ? 0 : 0.1 } }}
                transition={{ duration: still ? 0 : 0.16, ease: "easeOut" }}
                className="z-50 flex max-h-[min(30rem,var(--radix-popover-content-available-height))] w-[min(23rem,calc(100vw-1.25rem))] flex-col rounded-md border border-[var(--border-strong)] bg-[var(--panel)] text-xs text-[var(--muted-strong)] shadow-xl focus:outline-none"
              >
                <InfoContent widget={widget} title={title} context={context} />
              </motion.div>
            </Popover.Content>
          </Popover.Portal>
        ) : null}
      </AnimatePresence>
    </Popover.Root>
  );
}

function InfoContent({ widget, title, context }: { widget: WidgetSpec; title: string; context: PanelContext }) {
  const { t, index } = context;
  const metas = widgetSeriesIds(widget).flatMap((id) => index.get(id) ?? []);
  const computed = drawnRefs(widget).flatMap((ref) => {
    const text = calculation(context, ref);
    return text ? [{ key: seriesRefKey(ref), title: refTitle(index, ref), text }] : [];
  });
  const bands = widget.kind === "chart" ? widget.bands : undefined;
  // A stacked chart draws none.
  const forecast = widget.kind === "chart" && widget.mark !== "stack" ? widget.forecast : undefined;
  const first = widget.series[0];
  const daily = first != null && refFrequency(index, first) === "D";
  const pairedIds = bands && first ? [...new Set(seriesRefIds(first))] : [];
  const paired = pairedIds.length > 1 && pairedIds.every((id) => index.get(id)?.frequency === "D");
  const source = widget.kind === "auctions" ? AUCTION_SOURCE : widget.kind === "maturities" ? DEBT_PROFILE_SOURCE : null;
  return (
    <>
      <header className="flex items-start gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-[var(--muted)]">{t.kinds[widget.kind]}</p>
          <h3 className="font-serif text-base leading-snug text-[var(--ink)]">{title}</h3>
        </div>
        <Popover.Close asChild>
          <button type="button" aria-label={t.close} className="-mr-1 grid h-6 w-6 shrink-0 place-items-center rounded text-[var(--muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]">
            <X className="h-3.5 w-3.5" />
          </button>
        </Popover.Close>
      </header>
      <div className="min-h-0 space-y-3 overflow-y-auto px-3.5 py-3 leading-relaxed">
        <p className="text-[var(--ink)]">{t.kindHints[widget.kind]}</p>

        {bands ? (
          <div className="space-y-1.5">
            <p>{bands.mode === "rolling" ? t.bands.explainRolling(bands.window) : t.bands.explainStatic}</p>
            {paired ? <p>{t.bands.explainPaired}</p> : null}
            <p>{t.bands.explainCaveat}</p>
          </div>
        ) : null}

        {forecast ? (
          <section className="space-y-1.5">
            <h4 className="font-semibold text-[var(--ink)]">{t.forecast.mark}</h4>
            <p>{t.forecast.label}</p>
            <p>{t.forecast.explain}</p>
            <p>
              {t.forecast.explainBand} {t.forecast.band(forecast.level)}
            </p>
            <p>{t.forecast.explainTest}</p>
            {daily ? <p>{t.forecast.explainDates}</p> : null}
            <p>{t.forecast.explainData}</p>
          </section>
        ) : null}

        {computed.length > 0 || (widget.series.length > 0 && widget.transform !== "level") ? (
          <section>
            <h4 className="font-semibold text-[var(--ink)]">{t.info.calculation}</h4>
            {computed.map((item) => (
              <p key={item.key} className="mt-0.5 break-words">
                {item.title === item.text ? null : <span className="block">{item.title}</span>}
                <span className="font-mono text-[11px] text-[var(--ink)]">{item.text}</span>
              </p>
            ))}
            {widget.series.length > 0 && widget.transform !== "level" ? <p className="mt-0.5">{t.transforms[widget.transform]}</p> : null}
            <p className="mt-0.5 text-[11px] text-[var(--muted)]">{t.viewNote}</p>
          </section>
        ) : null}

        {source ? (
          <p>
            {t.source}: {source}
          </p>
        ) : null}

        {metas.length > 0 ? (
          <section>
            <h4 className="font-semibold text-[var(--ink)]">{t.info.series}</h4>
            {metas.length <= 2 ? (
              <ul className="mt-1 space-y-3">
                {metas.map((meta) => (
                  <li key={meta.id}>
                    <p className="font-medium text-[var(--ink)]">{meta.title}</p>
                    <SeriesFacts meta={meta} context={context} />
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="mt-1 divide-y divide-[var(--border)] border-y border-[var(--border)]">
                {metas.map((meta) => (
                  <li key={meta.id}>
                    <details>
                      <summary className="cursor-pointer py-1.5 text-[var(--ink)] hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]">
                        {meta.title}
                        {isUnofficialSeries(meta) ? <span className="text-[var(--muted)]"> · {t.unofficial}</span> : null}
                      </summary>
                      <div className="pb-2">
                        <SeriesFacts meta={meta} context={context} />
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            )}
            {t.info.linesHint ? <p className="mt-2 text-[11px] text-[var(--muted)]">{t.info.linesHint}</p> : null}
          </section>
        ) : null}
      </div>
    </>
  );
}

function SeriesFacts({ meta, context }: { meta: SeriesMeta; context: PanelContext }) {
  const { t, locale, index } = context;
  const definition = locale === "es" ? DEFINITIONS.find((item) => item.seriesId === meta.id) : undefined;
  const translated = (definition ? DEFINITION_TEXT_ES[definition.id]?.formula : undefined) ?? (locale === "es" ? SERIES_FORMULA_ES[meta.id] : undefined);
  const bounds = index.bounds(meta.id);
  const row = (name: string, value: React.ReactNode, lang?: string) => (
    <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-2">
      <dt className="text-[var(--muted)]">{name}</dt>
      <dd lang={lang} className="break-words">
        {value}
      </dd>
    </div>
  );
  return (
    <>
      <dl className="mt-1 space-y-0.5 text-[11px] leading-snug">
        {row(t.info.unit, meta.unit)}
        {row(t.info.frequency, t.frequencies[meta.frequency])}
        {bounds ? row(t.info.coverage, `${formatDay(bounds.from, locale, meta.frequency)} – ${formatDay(bounds.to, locale, meta.frequency)}`) : null}
        {row(t.info.publisher, meta.publisher)}
        {translated ? row(t.info.formula, translated) : row(t.info.formula, meta.formula, "en")}
        {row(t.info.methodology, meta.methodology, "en")}
      </dl>
      <p className="mt-1 text-[11px] leading-snug">
        {isUnofficialSeries(meta) ? t.unofficialNote : isRestrictedSeries(meta) ? null : t.info.official}
        {isRestrictedSeries(meta) ? ` ${t.restrictedNote}` : ""}
        {meta.sourceId === MERVAL_SPLICE_SOURCE_ID ? ` ${t.splicedNote}` : ""}
      </p>
      {/^https?:\/\//.test(meta.datasetUrl) ? (
        <a href={meta.datasetUrl} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-[11px] text-[var(--ink)] underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--ink)]">
          {t.info.dataset}
          <ExternalLink className="h-3 w-3" />
        </a>
      ) : null}
    </>
  );
}

const STATUS_DOT: Record<FreshnessStatus, string> = {
  current: "bg-[var(--success)]",
  pending: "bg-[var(--accent)]",
  stale: "bg-[#a63d2f]",
  unknown: "bg-[var(--muted)]",
};

export function freshnessLabel(status: FreshnessStatus, t: Copy): string {
  switch (status) {
    case "current":
      return t.freshness.current;
    case "pending":
      return t.freshness.pending;
    case "stale":
      return t.freshness.stale;
    case "unknown":
      return t.freshness.unknown;
    default: {
      const exhaustive: never = status;
      return exhaustive;
    }
  }
}

/** The vintage, the lag against today, and the three-state mark. */
export function FreshnessMark({ freshness, t, locale }: { freshness: PanelFreshness; t: Copy; locale: PanelContext["locale"] }) {
  const date = freshness.vintage ? formatDay(dayNumber(freshness.vintage), locale) : t.freshness.unknown;
  const lag = freshness.lagDays == null ? t.freshness.lagUnknown : t.freshness.lag(freshness.lagDays);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <span>{t.freshness.vintage(date)}</span>
      <span aria-hidden="true">·</span>
      <span>{lag}</span>
      <span className={`inline-flex items-center gap-1 rounded-full border border-[var(--border-strong)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink)]`}>
        <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[freshness.status]}`} aria-hidden="true" />
        {freshnessLabel(freshness.status, t)}
      </span>
    </span>
  );
}

function SourceRow({ row, t, locale }: { row: SourceFreshnessRow; t: Copy; locale: PanelContext["locale"] }) {
  const last = row.lastObserved ? formatDay(dayNumber(row.lastObserved), locale, row.frequency ?? "D") : t.freshness.noDate;
  const lag = row.lagDays == null ? t.freshness.lagUnknown : t.freshness.lag(row.lagDays);
  return (
    <li className="border-b border-[var(--border)] py-3 last:border-b-0">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 font-medium text-[var(--ink)]">
          {row.url ? (
            <a href={row.url} target="_blank" rel="noreferrer" className={`underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--ink)] ${FOCUS_RING}`}>
              {row.name}
            </a>
          ) : (
            row.name
          )}
          {row.unofficial ? <span className="ml-1.5 text-[11px] font-normal text-[var(--muted)]">{t.freshness.unofficial}</span> : null}
        </p>
        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink)]">
          <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[row.status]}`} aria-hidden="true" />
          {freshnessLabel(row.status, t)}
        </span>
      </div>
      <p className="mt-1 text-[11px] tabular-nums text-[var(--muted-strong)]">
        {t.freshness.series(row.seriesCount)}
        {" · "}
        {t.freshness.lastObserved}: {last}
        {" · "}
        {lag}
        {row.runOk == null ? null : ` · ${row.runOk ? t.freshness.runOk : t.freshness.runFailed}`}
      </p>
      {row.url ? (
        <a href={row.url} target="_blank" rel="noreferrer" className={`mt-1 inline-flex items-center gap-1 text-[11px] text-[var(--ink)] underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--ink)] ${FOCUS_RING}`}>
          {t.freshness.sourceLink}
          <ExternalLink className="h-3 w-3" />
        </a>
      ) : null}
    </li>
  );
}

/** Lists every source in the snapshot, with its last observation and a link a reader can open. */
export function SourceFreshnessDrawer({
  context,
  today,
  onClose,
}: {
  context: PanelContext;
  today: string;
  onClose: () => void;
}) {
  const { t, locale, index, runs } = context;
  const rows = groupSourceFreshness(index, today, runs);
  return (
    <Dialog title={t.freshness.open} closeLabel={t.close} onClose={onClose} wide>
      <p className="mb-3 text-xs leading-relaxed text-[var(--muted-strong)]">{t.freshness.hint}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-[var(--muted-strong)]">{t.freshness.unknown}</p>
      ) : (
        <ul>{rows.map((row) => <SourceRow key={row.key} row={row} t={t} locale={locale} />)}</ul>
      )}
    </Dialog>
  );
}
