import { useCallback, useEffect, useId, useRef, useState } from "react";
import { CalendarClock, Check, Link2, Unlink } from "lucide-react";
import { SHARE_EXPIRY_DAYS } from "@ciutatis/economy";
import { sharePath, type Locale } from "../../lib/routes";
import { savedDate } from "./saved-copy";
import { changeShare, listShares, type ShareChange, type ShareFailure, type ShareList, type ShareSummary } from "./share-api";
import { SHARE_COPY, type ShareCopy } from "./share-copy";
import { FOCUS_RING } from "./shell";

const BUTTON = `inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--panel-strong)] aria-disabled:opacity-60 ${FOCUS_RING}`;
const SOLID = `${BUTTON} !border-[var(--ink)] !bg-[var(--ink)] !text-[var(--panel)] hover:!bg-[var(--muted-strong)]`;

/** The address of a published panel, in the language it was published in. */
export const shareUrl = (share: Pick<ShareSummary, "id" | "locale">) => `${window.location.origin}${sharePath(share.locale, share.id)}`;

export function CopyButton({ url, label, t, solid }: { url: string; label?: string; t: ShareCopy; solid?: boolean }) {
  const [state, setState] = useState<"" | "ok" | "failed">("");
  useEffect(() => {
    if (!state) return;
    const timer = window.setTimeout(() => setState(""), 4000);
    return () => window.clearTimeout(timer);
  }, [state]);
  return (
    <>
      <button
        type="button"
        aria-label={label}
        className={solid ? SOLID : BUTTON}
        onClick={() => {
          // Without `https:` there is no clipboard, and the call itself throws.
          void Promise.resolve()
            .then(() => navigator.clipboard.writeText(url))
            .then(() => setState("ok"), () => setState("failed"));
        }}
      >
        {state === "ok" ? <Check aria-hidden="true" className="h-3.5 w-3.5" /> : <Link2 aria-hidden="true" className="h-3.5 w-3.5" />}
        {t.copy}
      </button>
      <span role="status" className="text-xs text-[var(--muted-strong)] empty:hidden">
        {state === "ok" ? t.copied : state === "failed" ? t.copyFailed : ""}
      </span>
    </>
  );
}

/** "Mis publicaciones": the same list in the panel's dialog and in the account page. It asks for itself when it is drawn. */
export function MyShares({
  locale,
  person,
  onSignedOut,
  onOtherPerson,
}: {
  locale: Locale;
  /** Whose links these are. Whoever draws this gives it the same `key`: the list of one person is not for the next one. */
  person: string;
  onSignedOut?: () => void;
  /** The session is another person's by now: the page has to ask who is here. */
  onOtherPerson: () => void;
}) {
  const t = SHARE_COPY[locale];
  const heading = useId();
  const root = useRef<HTMLElement>(null);
  const [list, setList] = useState<ShareList | null>(null);
  const [failure, setFailure] = useState<ShareFailure | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  /** The one whose expiry is being chosen. Zero days is without one. */
  const [expiring, setExpiring] = useState<{ id: string; days: number } | null>(null);
  const [said, setSaid] = useState("");
  /** What takes the focus when the control that had it goes away. */
  const next = useRef<string | null>(null);

  const changedPerson = useRef(onOtherPerson);
  useEffect(() => {
    changedPerson.current = onOtherPerson;
  });
  const failed = useCallback((reason: ShareFailure) => {
    setFailure(reason);
    if (reason !== "other-person") return;
    setList(null);
    changedPerson.current();
  }, []);

  const refresh = useCallback(async () => {
    const answer = await listShares(person);
    if (!answer.ok) return failed(answer.failure);
    setList(answer.data);
    setFailure(null);
  }, [person, failed]);
  useEffect(() => void refresh(), [refresh]);

  useEffect(() => {
    if (!next.current) return;
    const target = root.current?.querySelector<HTMLElement>(`[data-focus="${next.current}"]`);
    if (!target) return;
    next.current = null;
    target.focus();
  });

  async function change(share: ShareSummary, body: ShareChange) {
    if (busy) return;
    setBusy(share.id);
    setFailure(null);
    setSaid("");
    const answer = await changeShare(person, share.id, body);
    setBusy(null);
    setAsking(null);
    setExpiring(null);
    const retiring = "retire" in body;
    next.current = retiring ? (answer.ok ? "shares" : `retire-${share.id}`) : `expiry-${share.id}`;
    if (!answer.ok) {
      if (answer.failure === "gone" || answer.failure === "not-found") await refresh();
      failed(answer.failure);
      if (answer.failure === "signed-out") onSignedOut?.();
      return;
    }
    const { data } = answer;
    setList((now) => now && { ...now, live: now.live - (retiring ? 1 : 0), shares: now.shares.map((item) => (item.id === data.id ? data : item)) });
    setSaid(retiring ? t.retired(share.title) : t.expirySaved(share.title));
  }

  return (
    <section ref={root} aria-labelledby={heading} className="space-y-3 text-sm text-[var(--ink)]">
      <h3 id={heading} data-focus="shares" tabIndex={-1} className="font-serif text-lg font-medium focus:outline-none">
        {t.mine}
      </h3>
      {failure ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2 text-xs leading-relaxed">
          <p className="min-w-0 flex-1 basis-48">{t.failures[failure]}</p>
          {!list ? (
            <button type="button" className={BUTTON} onClick={() => void refresh()}>
              {t.retry}
            </button>
          ) : null}
        </div>
      ) : null}
      {/* Always there, so a screen reader hears what is written in it. */}
      <p role="status" className="text-xs leading-relaxed [overflow-wrap:anywhere] empty:hidden">
        {said}
      </p>
      {!list ? (
        failure ? null : <p className="text-[var(--muted-strong)]">{t.loading}</p>
      ) : list.shares.length === 0 ? (
        <p className="text-xs leading-relaxed text-[var(--muted-strong)]">{t.empty}</p>
      ) : (
        <>
          <p className="text-xs leading-relaxed text-[var(--muted-strong)]">
            {t.liveCount(list.live, list.limit)}. {t.mineText}
          </p>
          <ul className="divide-y divide-[var(--border)] rounded-md border border-[var(--border-strong)] bg-[var(--panel)]">
            {list.shares.map((share) => (
              <li key={share.id} className="space-y-2 px-3 py-3" aria-busy={busy === share.id}>
                <div className="min-w-0">
                  <p className="font-medium [overflow-wrap:anywhere]">
                    {share.status === "live" ? (
                      <a href={sharePath(share.locale, share.id)} target="_blank" rel="noreferrer" className={`rounded underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--ink)] ${FOCUS_RING}`}>
                        {share.title}
                      </a>
                    ) : (
                      share.title
                    )}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[var(--muted-strong)]">
                    {[
                      share.status === "live" ? null : t.status[share.status],
                      t.publishedOn(savedDate(share.createdAt, locale)),
                      share.expiresAt && share.status !== "retired" ? (share.status === "expired" ? t.expiredOn : t.expiresOn)(savedDate(share.expiresAt, locale)) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                {share.status === "retired" || share.status === "expired" ? null : asking === share.id ? (
                  <div role="group" aria-label={t.retireNamed(share.title)} className="flex flex-wrap items-center gap-2">
                    <p className="min-w-0 flex-1 basis-48 text-xs leading-relaxed [overflow-wrap:anywhere]">{t.retireAsk(share.title)}</p>
                    <button type="button" className={SOLID} onClick={() => void change(share, { retire: true })} aria-disabled={busy != null}>
                      {t.retire}
                    </button>
                    <button
                      type="button"
                      data-focus={`keep-${share.id}`}
                      className={BUTTON}
                      onClick={() => {
                        next.current = `retire-${share.id}`;
                        setAsking(null);
                      }}
                    >
                      {t.cancel}
                    </button>
                  </div>
                ) : expiring?.id === share.id ? (
                  // It is saved with a button: in some browsers each arrow key on a `select` is already a change.
                  <form
                    className="flex flex-wrap items-center gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void change(share, { expiresInDays: expiring.days || null });
                    }}
                  >
                    <select
                      autoFocus
                      aria-label={t.expiryNamed(share.title)}
                      value={expiring.days}
                      onChange={(event) => setExpiring({ id: share.id, days: Number(event.target.value) })}
                      className={`h-8 max-w-full rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2 text-base font-medium sm:text-xs ${FOCUS_RING}`}
                    >
                      <option value={0}>{t.noExpiry}</option>
                      {SHARE_EXPIRY_DAYS.map((days) => (
                        <option key={days} value={days}>
                          {t.fromToday(days)}
                        </option>
                      ))}
                    </select>
                    <button type="submit" className={SOLID} aria-disabled={busy != null}>
                      {t.save}
                    </button>
                    <button
                      type="button"
                      className={BUTTON}
                      onClick={() => {
                        next.current = `expiry-${share.id}`;
                        setExpiring(null);
                      }}
                    >
                      {t.cancel}
                    </button>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    {share.status === "live" ? <CopyButton url={shareUrl(share)} label={t.copyNamed(share.title)} t={t} /> : null}
                    <button
                      type="button"
                      data-focus={`expiry-${share.id}`}
                      aria-label={t.expiryNamed(share.title)}
                      className={BUTTON}
                      onClick={() => {
                        setAsking(null);
                        setExpiring({ id: share.id, days: 0 });
                      }}
                    >
                      <CalendarClock aria-hidden="true" className="h-3.5 w-3.5" />
                      {t.expiryChange}
                    </button>
                    <button
                      type="button"
                      data-focus={`retire-${share.id}`}
                      aria-label={t.retireNamed(share.title)}
                      className={BUTTON}
                      onClick={() => {
                        next.current = `keep-${share.id}`;
                        setExpiring(null);
                        setAsking(share.id);
                      }}
                    >
                      <Unlink aria-hidden="true" className="h-3.5 w-3.5" />
                      {t.retire}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
