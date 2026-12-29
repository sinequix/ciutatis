import type { Locale } from "../../lib/routes";
import { PRINT_COPY, type PrintAppendix, type PrintReportMeta } from "./print-report";

/** Executive header of the printed economy report. Hidden on screen. */
export function PrintReportHeader({ locale, meta }: { locale: Locale; meta: PrintReportMeta }) {
  const copy = PRINT_COPY[locale];
  return (
    <header className="print-only print-report-header">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--ink)]">{meta.brand}</p>
      <p className="mt-1 text-xs text-[var(--muted-strong)]">{meta.reportLabel}</p>
      <h1 className="mt-1 font-serif text-2xl leading-tight text-[var(--ink)]">{meta.viewTitle}</h1>
      <dl className="mt-3 grid gap-1 text-xs text-[var(--ink)] sm:grid-cols-2">
        <div>
          <dt className="text-[var(--muted-strong)]">{copy.range}</dt>
          <dd className="tabular-nums">{meta.rangeLabel}</dd>
        </div>
        <div>
          <dt className="text-[var(--muted-strong)]">{copy.vintage}</dt>
          <dd className="tabular-nums">{meta.vintageLabel}</dd>
        </div>
        <div>
          <dt className="text-[var(--muted-strong)]">{copy.generated}</dt>
          <dd className="tabular-nums">{meta.generatedLabel}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-[var(--muted-strong)]">{copy.permalink}</dt>
          <dd className="break-all">
            <a href={meta.permalink} className="underline decoration-[var(--border-strong)] underline-offset-2">
              {meta.permalink}
            </a>
          </dd>
        </div>
      </dl>
    </header>
  );
}

/** Methodological appendix of the printed report. Hidden on screen. */
export function PrintReportAppendix({ locale, appendix }: { locale: Locale; appendix: PrintAppendix }) {
  const copy = PRINT_COPY[locale];
  return (
    <section className="print-only print-report-appendix" aria-labelledby="economy-print-appendix">
      <h2 id="economy-print-appendix" className="font-serif text-xl text-[var(--ink)]">
        {appendix.title}
      </h2>
      <p className="mt-1 text-xs leading-relaxed text-[var(--muted-strong)]">{appendix.hint}</p>
      {appendix.entries.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--ink)]">{copy.emptyAppendix}</p>
      ) : (
        <ol className="mt-3 space-y-3">
          {appendix.entries.map((entry) => (
            <li key={entry.id} className="break-inside-avoid text-xs leading-relaxed text-[var(--ink)]">
              <p className="font-medium">
                {entry.title}
                {entry.unofficial ? <span className="font-normal text-[var(--muted-strong)]"> · {copy.unofficial}</span> : null}
                {entry.restricted ? <span className="font-normal text-[var(--muted-strong)]"> · {copy.restricted}</span> : null}
              </p>
              <p>
                <span className="text-[var(--muted-strong)]">{copy.definition}: </span>
                {entry.definition}
              </p>
              <p>
                <span className="text-[var(--muted-strong)]">{copy.unit}: </span>
                {entry.unit}
              </p>
              <p>
                <span className="text-[var(--muted-strong)]">{copy.source}: </span>
                {entry.source}
                {entry.datasetUrl ? (
                  <>
                    {" · "}
                    <a href={entry.datasetUrl} className="underline decoration-[var(--border-strong)] underline-offset-2">
                      {entry.datasetUrl}
                    </a>
                  </>
                ) : null}
              </p>
            </li>
          ))}
        </ol>
      )}
      {appendix.extraSources.length > 0 ? (
        <div className="mt-4">
          <h3 className="text-sm font-medium text-[var(--ink)]">{copy.extraSources}</h3>
          <ul className="mt-1 list-disc pl-5 text-xs text-[var(--ink)]">
            {appendix.extraSources.map((source) => (
              <li key={source}>{source}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
