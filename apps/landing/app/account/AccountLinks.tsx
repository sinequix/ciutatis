import { useState } from "react";
import { postAccount, type EmailOutcome } from "../../lib/account";
import type { Locale } from "../../lib/routes";
import { passwordFits } from "./AccountAuth";
import { accountCopy, accountError } from "./copy";
import { Field, Message, SubmitButton, TextButton } from "./fields";

/** Opened from the recovery email. */
export function NewPassword({
  locale,
  token,
  onChanged,
  onAskAgain,
}: {
  locale: Locale;
  token: string;
  onChanged: () => void;
  onAskAgain: () => void;
}) {
  const t = accountCopy[locale];
  const [password, setPassword] = useState("");
  const [repeated, setRepeated] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [waitMinutes, setWaitMinutes] = useState(1);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!passwordFits(password)) return setErrorCode("weak_password");
    if (password !== repeated) return setErrorCode("password_mismatch");
    setErrorCode(null);
    setBusy(true);
    const answer = await postAccount("/password-reset/confirm", { token, password });
    setBusy(false);
    if (answer.ok) return onChanged();
    setWaitMinutes(answer.waitMinutes);
    setErrorCode(answer.code);
  }

  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-md space-y-4" noValidate>
      <h2 className="text-2xl font-medium text-[var(--ink)] font-serif">{t.reset.title}</h2>
      <p className="text-sm text-[var(--muted-strong)]">{t.reset.body}</p>
      <Field label={t.reset.label} type="password" value={password} onChange={setPassword} autoComplete="new-password" />
      <Field label={t.reset.repeatLabel} type="password" value={repeated} onChange={setRepeated} autoComplete="new-password" />
      {errorCode ? <Message tone="error">{accountError(locale, errorCode, waitMinutes)}</Message> : null}
      <SubmitButton busy={busy} working={t.working}>{t.reset.cta}</SubmitButton>
      {errorCode === "invalid_link" ? <TextButton onClick={onAskAgain}>{t.reset.again}</TextButton> : null}
    </form>
  );
}

/** Opened from the verification email. It asks for a click because some mail scanners open the links and run the page. */
export function ConfirmEmail({
  locale,
  token,
  onConfirmed,
  onClose,
}: {
  locale: Locale;
  token: string;
  onConfirmed: () => void;
  onClose: () => void;
}) {
  const t = accountCopy[locale];
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    const answer = await postAccount("/verify-email", { token });
    setBusy(false);
    if (answer.ok) onConfirmed();
    else setError(accountError(locale, answer.code, answer.waitMinutes));
  }

  return (
    <form onSubmit={submit} className="mx-auto w-full max-w-md space-y-4">
      <h2 className="text-2xl font-medium text-[var(--ink)] font-serif">{t.verify.title}</h2>
      <p className="text-sm text-[var(--muted-strong)]">{t.verify.body}</p>
      {error ? <Message tone="error">{error}</Message> : null}
      <SubmitButton busy={busy} working={t.working}>{t.verify.cta}</SubmitButton>
      {error ? <TextButton onClick={onClose}>{t.forgot.back}</TextButton> : null}
    </form>
  );
}

/** Shown to someone signed in whose email is not confirmed. */
export function VerifyEmailNotice({
  locale,
  emailAvailable,
  signUpOutcome,
  onVerified,
}: {
  locale: Locale;
  emailAvailable: boolean;
  /** What happened with the email sent on sign-up, when they have just signed up. */
  signUpOutcome: EmailOutcome | null;
  onVerified: () => void;
}) {
  const t = accountCopy[locale];
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<EmailOutcome | null>(signUpOutcome);
  const [error, setError] = useState<string | null>(null);

  async function resend() {
    setError(null);
    setBusy(true);
    const answer = await postAccount<{ verificationEmail: EmailOutcome }>("/verify-email/send", { locale });
    setBusy(false);
    if (!answer.ok) return setError(accountError(locale, answer.code, answer.waitMinutes));
    if (answer.data.verificationEmail === "already_verified") return onVerified();
    setOutcome(answer.data.verificationEmail);
  }

  const problem = error ?? (outcome === "failed" || outcome === "unavailable" ? t.verify.outcome[outcome] : null);
  return (
    <div className="space-y-3 rounded-2xl border border-[var(--border-strong)] bg-white/60 p-5">
      <p className="text-sm text-[var(--ink)]">{t.verify.pending}</p>
      {problem ? <Message tone="error">{problem}</Message> : null}
      {!problem && outcome === "sent" ? <Message tone="done">{t.verify.outcome.sent}</Message> : null}
      {emailAvailable ? (
        <TextButton onClick={resend} disabled={busy}>{busy ? t.working : t.verify.resend}</TextButton>
      ) : !problem ? (
        <p className="text-sm text-[var(--muted-strong)]">{t.verify.outcome.unavailable}</p>
      ) : null}
    </div>
  );
}
