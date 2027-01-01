import type { DeletePreview } from "../../lib/account";
import type { Locale } from "../../lib/routes";
import { accountCopy } from "./copy";
import { Field, Message, TextButton } from "./fields";

export interface DeleteAccountViewProps {
  locale: Locale;
  /** `closed`: one button. `loading` and `unread`: the worker is being asked, or did not say. `ready`: `preview` is what it said. */
  stage: "closed" | "loading" | "unread" | "ready";
  preview: DeletePreview | null;
  password: string;
  withdrawText: boolean;
  busy: boolean;
  error: string | null;
  onOpen: () => void;
  onClose: () => void;
  onRetry: () => void;
  onPassword: (value: string) => void;
  onWithdraw: (value: boolean) => void;
  onSubmit: () => void;
}

/**
 * The block of the account page that deletes the account. It says what goes and what stays before it asks for
 * the password, and it asks for the password every time: the session alone deletes nothing.
 */
export function DeleteAccountView(props: DeleteAccountViewProps) {
  const t = accountCopy[props.locale];
  const d = t.deleteAccount;
  if (props.stage === "closed") {
    return (
      <div className="border-t border-[var(--border)] pt-6">
        <TextButton onClick={props.onOpen}>{d.open}</TextButton>
      </div>
    );
  }

  const { preview } = props;
  return (
    <section className="space-y-4 rounded-2xl border border-[var(--border-strong)] bg-white/60 p-5">
      <h2 className="text-lg font-medium text-[var(--ink)] font-serif">{d.title}</h2>
      {props.stage === "loading" ? <p className="text-sm text-[var(--muted-strong)]">{t.working}</p> : null}
      {props.stage === "unread" ? (
        <>
          <Message tone="error">{d.unread}</Message>
          <div className="flex flex-wrap items-center gap-4">
            <TextButton onClick={props.onRetry}>{d.retry}</TextButton>
            <TextButton onClick={props.onClose}>{d.cancel}</TextButton>
          </div>
        </>
      ) : null}
      {props.stage === "ready" && preview && !preview.allowed ? (
        <>
          <p className="text-sm text-[var(--ink)]">{d.operator}</p>
          <TextButton onClick={props.onClose}>{d.cancel}</TextButton>
        </>
      ) : null}
      {props.stage === "ready" && preview?.allowed ? (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            props.onSubmit();
          }}
        >
          <p className="text-sm text-[var(--ink)]">{d.gone}</p>
          {preview.requests > 0 ? <p className="text-sm text-[var(--ink)]">{d.requests(preview.requests, preview.openRequests)}</p> : null}
          {preview.contributions > 0 ? <p className="text-sm text-[var(--ink)]">{d.contributions(preview.contributions)}</p> : null}
          {preview.requests > 0 ? (
            <label className="flex items-start gap-3 text-sm text-[var(--ink)]">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ink)]"
                checked={props.withdrawText}
                onChange={(event) => props.onWithdraw(event.target.checked)}
                disabled={props.busy}
              />
              <span>
                <span className="block font-medium">{d.withdraw}</span>
                <span className="block text-[var(--muted-strong)]">{d.withdrawHint}</span>
              </span>
            </label>
          ) : null}
          {/* "new-password" and not "current-password": the password is asked again so that a browser left open
              cannot delete the account, and a browser that fills in the saved one would answer for the person. It
              is a hint to the browser and not a lock: a password manager can still fill the field when asked to,
              and a browser may offer to make up a new password here. */}
          <Field label={d.passwordLabel} type="password" autoComplete="new-password" value={props.password} onChange={props.onPassword} />
          {props.error ? <Message tone="error">{props.error}</Message> : null}
          <div className="flex flex-wrap items-center gap-4">
            <button type="submit" disabled={props.busy} className="hero-button-solid justify-center disabled:opacity-60">
              {props.busy ? t.working : d.cta}
            </button>
            <TextButton onClick={props.onClose} disabled={props.busy}>{d.cancel}</TextButton>
          </div>
        </form>
      ) : null}
    </section>
  );
}
