"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { CalendarClock, Check, Flag, Link2, PencilLine, RotateCcw } from "lucide-react";
import { BCB_SOURCE_ID, ODBL_NOTICE, REPORT_REASONS, SOURCES, dashboardFromUnknown, panelFragment, type ReportReason } from "@ciutatis/economy";
import { routePath, sharePath, type Locale } from "../../lib/routes";
import { CARD_GRID, CardFrame } from "./Card";
import { Dialog } from "./Dialog";
import { SharedFrame, SharedMissing } from "./SharedFrame";
import { WidgetBody } from "./Widgets";
import { COPY, type PanelContext } from "./lib";
import type { Shared, SharedAnswer } from "./shared";
import { readShared, readSharedData, reportShared, type ReportAnswer } from "./shared-api";
import { SHARED_COPY, sharedDay } from "./shared-copy";
import { FOCUS_RING } from "./shell";
import { loadSnapshot, type Snapshot } from "./snapshot";

/**
 * The page of a published panel: a photo, with the numbers it was published with. It is read and not
 * changed. It never reads nor writes what this browser keeps, so a reader with a draft finds it where it
 * was; "Abrir y editar mi copia" goes to the economy page, which asks before it replaces anything.
 */

const TOOL = `inline-flex min-h-9 items-center justify-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-1.5 text-sm font-medium text-[var(--ink)] transition-colors hover:bg-[var(--panel-strong)] aria-disabled:opacity-60 ${FOCUS_RING}`;
const SOLID = `${TOOL} !border-[var(--ink)] !bg-[var(--ink)] !text-[var(--panel)] hover:!bg-[var(--muted-strong)]`;
const LINK = `rounded underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--ink)] ${FOCUS_RING}`;

const nothing = () => {};

/** `initial` is what the page's server read. Null when it could not, and then the browser asks. */
export default function SharedPanel({ id, locale, initial }: { id: string; locale: Locale; initial: SharedAnswer | null }) {
  const [answer, setAnswer] = useState<SharedAnswer | null>(initial);

  const read = useCallback(async () => {
    setAnswer(null);
    setAnswer(await readShared(id));
  }, [id]);
  useEffect(() => {
    if (!initial) void read();
  }, [initial, read]);

  const t = SHARED_COPY[locale];
  return (
    <SharedFrame locale={locale} other={sharePath(locale === "es" ? "en" : "es", id)}>
      {!answer ? (
        <p role="status" className="py-16 text-center text-sm text-[var(--muted-strong)]">
          {t.loading}
        </p>
      ) : answer.ok ? (
        <Photo shared={answer.shared} locale={locale} onGone={(problem) => setAnswer({ ok: false, problem })} />
      ) : (
        <SharedMissing locale={locale} which={answer.problem}>
          {answer.problem === "unavailable" ? (
            <button type="button" className={`hero-button-solid ${FOCUS_RING}`} onClick={() => void read()}>
              {t.retry}
            </button>
          ) : null}
        </SharedMissing>
      )}
    </SharedFrame>
  );
}

function Photo({ shared, locale, onGone }: { shared: Shared; locale: Locale; onGone: (problem: "gone" | "hidden") => void }) {
  const t = SHARED_COPY[locale];
  const [photo, setPhoto] = useState<Snapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** The numbers of today, once they were asked for, and whether they are the ones on screen. */
  const [latest, setLatest] = useState<{ snapshot: Snapshot | null; shown: boolean; state: "ready" | "loading" | "failed" }>({ snapshot: null, shown: false, state: "ready" });
  const [reporting, setReporting] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    void readSharedData(shared.id).then((answer) => {
      if (!active) return;
      if (answer.ok) setPhoto(answer.snapshot);
      else if (answer.problem === "unavailable") setFailed(true);
      else onGone(answer.problem);
    });
    return () => {
      active = false;
    };
    // `onGone` is new on every render and always does the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared.id, attempt]);

  async function toggleToday() {
    if (latest.state === "loading") return;
    if (latest.shown || latest.snapshot) return setLatest({ ...latest, shown: !latest.shown, state: "ready" });
    setLatest({ snapshot: null, shown: false, state: "loading" });
    try {
      setLatest({ snapshot: await loadSnapshot(), shown: true, state: "ready" });
    } catch {
      setLatest({ snapshot: null, shown: false, state: "failed" });
    }
  }

  const live = latest.shown ? latest.snapshot : null;
  const drawn = live ?? photo;
  const context = useMemo<PanelContext | null>(() => {
    if (!drawn) return null;
    // With the data of today a panel that ended on its last day ends on today's. A series that is not published any more is left out.
    const state = live
      ? { ...(dashboardFromUnknown(shared.state, (id) => live.index.has(id)) ?? shared.state), range: { ...shared.state.range, to: shared.state.range.to === shared.vintage ? live.today : shared.state.range.to } }
      : shared.state;
    return {
      ...drawn,
      locale,
      t: { ...COPY[locale], rowsShown: t.rowsShown },
      range: state.range,
      compare: state.compare,
      state,
      dispatch: nothing,
      published: true,
    };
  }, [drawn, live, shared, locale, t]);

  const author = shared.author?.displayName ?? null;
  const day = sharedDay(shared.vintage, locale);
  return (
    <>
      <article>
        <Head shared={shared} locale={locale} />

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <a href={`${routePath(locale, "economy")}#${panelFragment(shared.state)}`} className={SOLID}>
            <PencilLine aria-hidden="true" className="h-4 w-4" />
            {t.edit}
          </a>
          <button type="button" className={TOOL} onClick={() => void toggleToday()} aria-disabled={latest.state === "loading"}>
            <CalendarClock aria-hidden="true" className="h-4 w-4" />
            {latest.shown ? t.backToPhoto : t.today}
          </button>
          <CopyLink locale={locale} path={sharePath(locale, shared.id)} />
          <p className="basis-full text-xs text-[var(--muted-strong)] sm:basis-auto">{t.editHint}</p>
        </div>

        <div role="status" className="mt-4 empty:mt-0">
          {live ? (
            <p className="rounded-md border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2 text-sm">{t.live(sharedDay(live.today, locale))}</p>
          ) : latest.state === "loading" ? (
            <p className="text-sm text-[var(--muted-strong)]">{t.loadingToday}</p>
          ) : latest.state === "failed" ? (
            <p className="text-sm">{t.todayFailed}</p>
          ) : null}
        </div>

        <section aria-label={t.panel} className="@container mt-4">
          {context ? (
            // Another set of numbers is another panel: its charts start again.
            <div key={live ? "today" : "photo"} className={CARD_GRID}>
              {context.state.widgets.map((widget) => (
                <CardFrame key={widget.id} widget={widget} context={context}>
                  {({ table, expanded }) => <WidgetBody widget={widget} context={context} table={table} tall={expanded} />}
                </CardFrame>
              ))}
            </div>
          ) : (
            <div className="grid min-h-72 place-items-center rounded-md border border-[var(--border)] bg-[var(--panel)] px-4 py-10 text-center text-sm">
              {failed ? (
                <div role="alert" className="space-y-3">
                  <p>{t.loadFailed}</p>
                  <button type="button" className={TOOL} onClick={() => setAttempt((count) => count + 1)}>
                    <RotateCcw aria-hidden="true" className="h-4 w-4" />
                    {t.retry}
                  </button>
                </div>
              ) : (
                <p role="status" className="text-[var(--muted-strong)]">
                  {t.loading}
                </p>
              )}
            </div>
          )}
        </section>
      </article>

      <footer className="mt-10 grid gap-8 border-t border-[var(--border-strong)] pt-6 text-sm leading-relaxed md:grid-cols-2">
        <Sources shared={shared} locale={locale} />
        <div className="space-y-6">
          <Block title={t.about}>
            <p>{t.aboutText}</p>
            <p className="mt-2">{t.aboutInfo}</p>
            <button type="button" className={`mt-3 inline-flex items-center gap-1.5 font-medium ${LINK}`} onClick={() => setReporting(true)} aria-haspopup="dialog">
              <Flag aria-hidden="true" className="h-3.5 w-3.5" />
              {t.report}
            </button>
          </Block>
          <Block title={t.cite}>
            <p className="[overflow-wrap:anywhere]">{t.citation(author, shared.title, day, `ciutatis.com${sharePath(shared.locale, shared.id)}`)}</p>
          </Block>
        </div>
      </footer>
      {reporting ? <Report id={shared.id} locale={locale} onClose={() => setReporting(false)} /> : null}
    </>
  );
}

function initials(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return [words[0], words.length > 1 ? words.at(-1) : undefined].map((word) => (word ? ([...word][0] ?? "") : "")).join("").toUpperCase();
}

/** The title, the note and the name are what a person wrote, as plain text. The line under them is ours, and it is always there. */
function Head({ shared, locale }: { shared: Shared; locale: Locale }) {
  const t = SHARED_COPY[locale];
  const { author } = shared;
  const written = shared.locale === locale ? undefined : shared.locale;
  return (
    <header className="max-w-3xl">
      <h1 lang={written} className="font-serif text-2xl leading-tight [overflow-wrap:anywhere] sm:text-4xl">
        {shared.title}
      </h1>
      {shared.note ? (
        <p lang={written} className="mt-3 text-base leading-relaxed text-[var(--muted-strong)] [overflow-wrap:anywhere]">
          {shared.note}
        </p>
      ) : null}
      <div className="mt-4 flex items-start gap-3 text-sm">
        {author ? (
          <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-xs font-semibold">
            {initials(author.displayName)}
          </span>
        ) : null}
        <div className="min-w-0 leading-relaxed">
          {author ? <p className="font-semibold [overflow-wrap:anywhere]">{author.displayName}</p> : null}
          <p className="text-[var(--muted-strong)] [overflow-wrap:anywhere]">
            {[author && (author.role || author.organization) ? t.writtenBy(author.role, author.organization) : null, t.publishedOn(sharedDay(shared.publishedAt, locale))].filter(Boolean).join(" · ")}
          </p>
        </div>
      </div>
      <p className="mt-4 border-l-2 border-[var(--accent)] pl-3 text-sm leading-relaxed">
        {t.photo(sharedDay(shared.vintage, locale))} {t.photoStill}
        {shared.expiresAt ? ` ${t.expiresOn(sharedDay(shared.expiresAt, locale))}` : ""}
      </p>
      {shared.hasUnofficial ? <p className="mt-3 text-sm leading-relaxed text-[var(--muted-strong)]">{t.unofficial}</p> : null}
    </header>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="font-serif text-lg">{title}</h2>
      <div className="mt-2 text-[var(--muted-strong)]">{children}</div>
    </section>
  );
}

function Sources({ shared, locale }: { shared: Shared; locale: Locale }) {
  const t = SHARED_COPY[locale];
  return (
    <Block title={t.sources}>
      <ul className="space-y-3">
        {SOURCES.filter((source) => shared.sourceIds.includes(source.id)).map((source) => (
          <li key={source.id}>
            <a href={source.url} target="_blank" rel="noreferrer" className={`font-medium text-[var(--ink)] ${LINK}`}>
              {source.name}
            </a>
            <p className="text-xs">
              {t.license}: {source.license}
            </p>
            {source.id === BCB_SOURCE_ID ? <p className="mt-1 text-xs [overflow-wrap:anywhere]">{ODBL_NOTICE[locale]}</p> : null}
          </li>
        ))}
      </ul>
      {shared.hasUnofficial ? <p className="mt-3">{t.unofficial}</p> : null}
    </Block>
  );
}

function CopyLink({ locale, path }: { locale: Locale; path: string }) {
  const t = SHARED_COPY[locale];
  const [copied, setCopied] = useState<"" | "ok" | "failed">("");
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(""), 4000);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <>
      <button
        type="button"
        className={TOOL}
        onClick={() => {
          // Without `https:` there is no clipboard, and the call itself throws.
          void Promise.resolve()
            .then(() => navigator.clipboard.writeText(`${window.location.origin}${path}`))
            .then(() => setCopied("ok"), () => setCopied("failed"));
        }}
      >
        {copied === "ok" ? <Check aria-hidden="true" className="h-4 w-4" /> : <Link2 aria-hidden="true" className="h-4 w-4" />}
        {t.copy}
      </button>
      <span role="status" className="text-xs text-[var(--muted-strong)]">
        {copied === "ok" ? t.copied : copied === "failed" ? t.copyFailed : ""}
      </span>
    </>
  );
}

function Report({ id, locale, onClose }: { id: string; locale: Locale; onClose: () => void }) {
  const t = SHARED_COPY[locale];
  const [reason, setReason] = useState<ReportReason>(REPORT_REASONS[0]);
  const [state, setState] = useState<"asking" | "sending" | ReportAnswer>("asking");
  const said = { asking: "", sending: "", sent: t.reported, wait: t.reportWait, unsure: t.reportUnsure, failed: t.reportFailed }[state];

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (state === "sending") return;
    setState("sending");
    setState(await reportShared(id, reason));
  }

  return (
    <Dialog title={t.reportTitle} closeLabel={t.close} onClose={onClose}>
      <form onSubmit={(event) => void submit(event)} className="space-y-4 text-sm">
        {state === "sent" ? null : (
          <fieldset aria-describedby="shared-report-text">
            <p id="shared-report-text" className="leading-relaxed">
              {t.reportText}
            </p>
            <div className="mt-3 space-y-2">
              {REPORT_REASONS.map((item) => (
                <label key={item} className="flex items-start gap-2">
                  <input type="radio" name="reason" value={item} checked={reason === item} onChange={() => setReason(item)} className={`mt-0.5 h-4 w-4 shrink-0 accent-[var(--ink)] ${FOCUS_RING}`} />
                  {t.reasons[item]}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {/* Always there, so a screen reader hears what is written in it. */}
        <p role="status" className="leading-relaxed empty:hidden">
          {said}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={TOOL} onClick={onClose}>
            {state === "sent" ? t.close : t.cancel}
          </button>
          {state === "sent" ? null : (
            <button type="submit" className={SOLID} aria-disabled={state === "sending"}>
              {state === "sending" ? t.sending : t.send}
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
