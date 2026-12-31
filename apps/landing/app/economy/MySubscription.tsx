import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { Locale } from "../../lib/routes";
import { SUBSCRIPTION_ANCHOR } from "./model";
import { SAVING } from "./saved-api";
import { savedDate } from "./saved-copy";
import {
  cancelSubscription,
  readSubscription,
  returnedAs,
  stageOf,
  startSubscription,
  withoutReturn,
  type ReturnedAs,
  type SubscriptionFailure,
  type SubscriptionStage,
  type SubscriptionView,
} from "./subscription-api";
import { SUBSCRIPTION_COPY, money } from "./subscription-copy";

/**
 * How many times, and how far apart, the page looks again for a payment the worker has not heard of. A minute and
 * two looks more in all: at a minute the worker, with no notice of the payment, asks the provider itself
 * (`workers/economy/src/billing.ts`, `RECOVER_MS`), and it asks after it answered, so what the provider says is in
 * the look after that one.
 */
const LOOKS = 14;
export const LOOK_MS = 5000;
/**
 * How many times the page reads again after the worker said it was asking the provider (`refreshing`). The worker
 * may go on asking for 30 seconds after its answer, and only the first answer says so: the reads go on past that
 * time whatever the later answers say. They end before a minute, when the worker asks again about a checkout
 * (`RECOVER_MS`) and says `refreshing` again: reads that lasted that long would never stop on an open page.
 */
export const REFRESH_LOOKS = 7;

type Busy = "start" | "cancel" | "check";

/**
 * What to say of how the provider's page sent the person back. Its word is not proof: that a payment went through is
 * said only once the worker shows the subscription, and until then the block says it is being confirmed.
 */
export function returnedNotice(returned: ReturnedAs | null, stage: SubscriptionStage, words: Record<ReturnedAs, string>): string {
  if (!returned) return "";
  if (stage === "active") return returned === "rejected" ? "" : words.approved;
  if (returned === "rejected") return words.rejected;
  return returned === "pending" && stage === "confirming" ? words.pending : "";
}

/** What is drawn of a subscription. What a press does is in `MySubscription`. */
export function SubscriptionCard({
  locale,
  view,
  stage,
  failure,
  busy,
  asking,
  looking,
  notice,
  onStart,
  onCheck,
  onAsk,
  onCancel,
  onKeep,
}: {
  locale: Locale;
  view: SubscriptionView | null;
  stage: SubscriptionStage;
  failure: SubscriptionFailure | null;
  busy: Busy | null;
  /** The person pressed "cancel" and is asked whether they mean it. */
  asking: boolean;
  /** The page is looking again by itself for a payment that is being confirmed. */
  looking: boolean;
  notice: string;
  onStart: () => void;
  onCheck: () => void;
  onAsk: () => void;
  onCancel: () => void;
  onKeep: () => void;
}) {
  const t = SUBSCRIPTION_COPY[locale];
  const heading = useId();
  const shown = view?.subscription ?? null;
  const date = shown?.paidUntil ? savedDate(shown.paidUntil, locale) : "";
  const charges = stage === "active" || stage === "pastDue" || stage === "paused";

  return (
    <section id={SUBSCRIPTION_ANCHOR} aria-labelledby={heading} className="scroll-mt-24">
      <h2 id={heading} className="mb-3 font-serif text-lg font-medium text-[var(--ink)]">
        {t.title}
      </h2>
      <div className="space-y-3 rounded-2xl border border-[var(--border-strong)] bg-white/60 p-5 text-sm leading-relaxed text-[var(--ink)]">
        {failure && failure !== "off" ? (
          <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-2 text-xs leading-relaxed">
            <p className="min-w-0 flex-1 basis-48">{t.failures[failure]}</p>
            {!view ? (
              <button type="button" className="ghost-button !px-3 !py-1.5" disabled={busy !== null} onClick={onCheck}>
                {t.retry}
              </button>
            ) : null}
          </div>
        ) : null}
        <p role="status" className="font-medium empty:hidden">
          {notice}
        </p>

        {stage === "offer" || stage === "ended" ? (
          <>
            {stage === "ended" ? <p>{t.ended}</p> : null}
            {view?.canStart ? (
              <>
                <p>{t.offer}</p>
                <p className="text-[var(--muted-strong)]">{t.how}</p>
                <button type="button" className="hero-button-solid !px-4 !py-2" disabled={busy !== null} onClick={onStart}>
                  {busy === "start" ? t.starting : stage === "ended" ? t.startAgain : t.start}
                </button>
              </>
            ) : null}
          </>
        ) : null}

        {stage === "resume" ? (
          <>
            <p>{t.resume}</p>
            <button type="button" className="hero-button-solid !px-4 !py-2" disabled={busy !== null} onClick={onStart}>
              {busy === "start" ? t.starting : t.resumeStart}
            </button>
          </>
        ) : null}

        {stage === "confirming" ? (
          <>
            <p>{looking ? t.confirming : t.confirmingStill}</p>
            {looking ? null : (
              <button type="button" className="ghost-button !px-4 !py-2" disabled={busy !== null} onClick={onCheck}>
                {busy === "check" ? t.checking : t.check}
              </button>
            )}
          </>
        ) : null}

        {stage === "active" ? <p>{t.active(date)}</p> : null}
        {stage === "pastDue" ? (
          <p>
            {t.pastDue} {view?.access ? t.pastDueAccess : null}
          </p>
        ) : null}
        {stage === "paused" ? <p>{t.paused}</p> : null}
        {stage === "ending" ? <p>{t.ending(date)}</p> : null}

        {shown && (charges || stage === "ending") ? (
          <p className="text-xs text-[var(--muted-strong)]">
            {shown.amountCents != null ? t.amount(money(shown.amountCents, shown.currency, locale)) : null}
            {shown.amountCents != null && shown.test ? " · " : null}
            {shown.test ? t.test : null}
          </p>
        ) : null}

        {charges ? (
          asking ? (
            <div className="space-y-2">
              <p>{t.cancelAsk(date)}</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="ghost-button !px-4 !py-2" disabled={busy !== null} onClick={onCancel}>
                  {busy === "cancel" ? t.cancelling : t.cancelYes}
                </button>
                <button type="button" className="hero-button-solid !px-4 !py-2" disabled={busy !== null} onClick={onKeep}>
                  {t.cancelNo}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="ghost-button !px-4 !py-2" disabled={busy !== null} onClick={onAsk}>
              {t.cancel}
            </button>
          )
        ) : null}
      </div>
    </section>
  );
}

/**
 * "Suscripción" in the account page. It asks for itself when it is drawn, and draws nothing on a site that has no
 * subscription to offer or to show: one where the worker was not told how to charge.
 */
export function MySubscription({ locale, person, onOtherPerson }: { locale: Locale; person: string; /** The session is another person's by now. */ onOtherPerson: () => void }) {
  const t = SUBSCRIPTION_COPY[locale];
  const [view, setView] = useState<SubscriptionView | null>(null);
  const [failure, setFailure] = useState<SubscriptionFailure | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState("");
  /** How the provider's page sent the person back here, when it did. */
  const [returned, setReturned] = useState<ReturnedAs | null>(null);
  /** The person paid, by the provider's word or the worker's, and the worker has no subscription yet. */
  const [confirming, setConfirming] = useState(false);
  const [looks, setLooks] = useState(0);
  /** Reads the page still owes because the worker was asking the provider when it answered. */
  const [owed, setOwed] = useState(0);
  const root = useRef<HTMLDivElement>(null);

  const changedPerson = useRef(onOtherPerson);
  useEffect(() => {
    changedPerson.current = onOtherPerson;
  });
  const failed = useCallback((reason: SubscriptionFailure) => {
    setFailure(reason);
    if (reason !== "other-person") return;
    setView(null);
    changedPerson.current();
  }, []);

  const refresh = useCallback(async () => {
    const answer = await readSubscription(person);
    if (!answer.ok) return failed(answer.failure);
    setView(answer.data);
    setFailure(null);
    if (answer.data.refreshing) setOwed(REFRESH_LOOKS);
  }, [person, failed]);

  useEffect(() => {
    if (!SAVING) return;
    const back = returnedAs(window.location.search);
    if (back) {
      // What the provider's page added is read once and does not stay in the address or in the history.
      window.history.replaceState(window.history.state, "", withoutReturn(window.location));
      setReturned(back);
      // A payment that is pending is not offered again either: whether its link can still be paid is not known.
      if (back !== "rejected") {
        setConfirming(true);
        setLooks(LOOKS);
      }
    }
    void refresh();
  }, [refresh]);

  const stage: SubscriptionStage = view ? stageOf(view, confirming) : "none";
  const looking = stage === "confirming" && looks > 0;

  // A payment that is being confirmed: look again a few times, and then leave it to the person.
  useEffect(() => {
    if (!looking) return;
    const timer = window.setTimeout(() => {
      setLooks((left) => left - 1);
      void refresh();
    }, LOOK_MS);
    return () => window.clearTimeout(timer);
  }, [looking, looks, refresh]);

  // The worker answered with what it had and went on to ask the provider: what the provider said is in a later
  // answer. Without this a renewal whose notice was lost would show as unpaid until the person loaded the page again.
  useEffect(() => {
    // While a payment is being confirmed the page is reading already: these wait until that is over.
    if (owed === 0 || looking) return;
    const timer = window.setTimeout(() => {
      setOwed((left) => Math.max(0, left - 1));
      void refresh();
    }, LOOK_MS);
    return () => window.clearTimeout(timer);
  }, [looking, owed, refresh]);

  // The chat's link comes here before this block is drawn, so the browser found nothing to go to.
  const drawn = stage !== "none";
  useEffect(() => {
    if (drawn && window.location.hash === `#${SUBSCRIPTION_ANCHOR}`) root.current?.scrollIntoView({ block: "start" });
  }, [drawn]);

  async function start() {
    if (busy) return;
    setBusy("start");
    setFailure(null);
    setNotice("");
    setReturned(null);
    const answer = await startSubscription(person, locale);
    if (answer.ok) {
      // The provider's page. `busy` stays until the browser leaves this one.
      window.location.assign(answer.data);
      return;
    }
    setBusy(null);
    if (answer.failure === "payment-confirming") {
      setConfirming(true);
      setLooks(LOOKS);
      return;
    }
    // The table knows more than this page did.
    if (answer.failure === "already-subscribed" || answer.failure === "off") return void refresh();
    failed(answer.failure);
  }

  async function check() {
    if (busy) return;
    setBusy("check");
    await refresh();
    setBusy(null);
  }

  async function cancel() {
    if (busy) return;
    setBusy("cancel");
    setFailure(null);
    setNotice("");
    const answer = await cancelSubscription(person);
    setBusy(null);
    setAsking(false);
    if (answer.ok) {
      setView(answer.data);
      setNotice(t.cancelled);
      return;
    }
    // Nothing to cancel any more: show what there is.
    if (answer.failure === "off") return void refresh();
    failed(answer.failure);
  }

  if (!SAVING) return null;
  // Until the worker answers, and on a site without subscriptions, there is nothing here. A person the provider's
  // page sent back is told why they see nothing.
  if (stage === "none" && !(returned && failure && failure !== "off")) return null;

  const told = notice || returnedNotice(returned, stage, t.returned);
  return (
    <div ref={root}>
      <SubscriptionCard
        locale={locale}
        view={view}
        stage={stage}
        failure={failure}
        busy={busy}
        asking={asking}
        looking={looking}
        notice={told}
        onStart={() => void start()}
        onCheck={() => void check()}
        onAsk={() => {
          setNotice("");
          setAsking(true);
        }}
        onCancel={() => void cancel()}
        onKeep={() => setAsking(false)}
      />
    </div>
  );
}
