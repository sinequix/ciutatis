import { useState } from "react";
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  SIGN_UP_ACTION,
  postAccount,
  type AccountConfig,
  type AccountUser,
  type EmailOutcome,
} from "../../lib/account";
import type { Locale } from "../../lib/routes";
import { accountCopy, accountError } from "./copy";
import { Field, Message, SubmitButton, TextButton } from "./fields";
import { Turnstile } from "./Turnstile";

export type AuthMode = "signin" | "signup" | "forgot";

export const passwordFits = (password: string) =>
  password.length >= MIN_PASSWORD_LENGTH && password.length <= MAX_PASSWORD_LENGTH;

/** Sign in, create an account, or ask for a link to recover the password. */
export function AccountAuth({
  locale,
  config,
  operatorHref,
  initialMode = "signin",
  onSignedIn,
  onSignedUp,
}: {
  locale: Locale;
  config: AccountConfig;
  operatorHref: string;
  initialMode?: AuthMode;
  onSignedIn: (user: AccountUser) => void;
  onSignedUp: (user: AccountUser, email: EmailOutcome) => void;
}) {
  const t = accountCopy[locale];
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkRequested, setLinkRequested] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  function changeMode(next: AuthMode) {
    setMode(next);
    setError(null);
    setLinkRequested(false);
    setTurnstileToken(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!email || (mode !== "forgot" && !password) || (mode === "signup" && !name.trim())) {
      return setError(accountError(locale, "required"));
    }
    if (mode === "signup" && !passwordFits(password)) return setError(accountError(locale, "weak_password"));
    if (mode === "signup" && config.turnstileSiteKey && !turnstileToken) {
      return setError(accountError(locale, "turnstile_failed"));
    }

    setBusy(true);
    if (mode === "forgot") {
      const answer = await postAccount("/password-reset", { email, locale });
      if (answer.ok) setLinkRequested(true);
      else setError(accountError(locale, answer.code, answer.waitMinutes));
    } else if (mode === "signin") {
      const answer = await postAccount<{ user: AccountUser }>("/sign-in", { email, password });
      if (answer.ok) onSignedIn(answer.data.user);
      else setError(accountError(locale, answer.code, answer.waitMinutes));
    } else {
      const answer = await postAccount<{ user: AccountUser; verificationEmail?: EmailOutcome }>("/sign-up", {
        name,
        email,
        password,
        locale,
        turnstileToken,
      });
      if (answer.ok) {
        onSignedUp(answer.data.user, answer.data.verificationEmail ?? "unavailable");
      } else {
        setError(accountError(locale, answer.code, answer.waitMinutes));
        setTurnstileToken(null);
        setAttempt((n) => n + 1);
      }
    }
    setBusy(false);
  }

  if (mode === "forgot") {
    return (
      <div className="mx-auto w-full max-w-md space-y-4">
        <h2 className="text-2xl font-medium text-[var(--ink)] font-serif">{t.forgot.title}</h2>
        {!config.emailAvailable ? (
          <Message tone="error">{t.forgot.unavailable}</Message>
        ) : linkRequested ? (
          <Message tone="done">{t.forgot.sent}</Message>
        ) : (
          <form onSubmit={submit} className="space-y-4" noValidate>
            <p className="text-sm text-[var(--muted-strong)]">{t.forgot.body}</p>
            <Field label={t.emailLabel} type="email" value={email} onChange={setEmail} autoComplete="email" />
            {error ? <Message tone="error">{error}</Message> : null}
            <SubmitButton busy={busy} working={t.working}>{t.forgot.cta}</SubmitButton>
          </form>
        )}
        <TextButton onClick={() => changeMode("signin")}>{t.forgot.back}</TextButton>
      </div>
    );
  }

  const tab = (value: "signin" | "signup", label: string) => (
    <button
      type="button"
      aria-pressed={mode === value}
      onClick={() => changeMode(value)}
      className={`flex-1 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
        mode === value ? "bg-[var(--ink)] text-[var(--page)]" : "text-[var(--muted-strong)] hover:text-[var(--ink)]"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="mx-auto w-full max-w-md">
      <div className="mb-6 flex gap-1 rounded-xl border border-[var(--border-strong)] bg-white/40 p-1">
        {tab("signin", t.signInTab)}
        {tab("signup", t.signUpTab)}
      </div>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {mode === "signup" ? <Field label={t.nameLabel} value={name} onChange={setName} autoComplete="name" /> : null}
        <Field label={t.emailLabel} type="email" value={email} onChange={setEmail} autoComplete="email" />
        <Field
          label={t.passwordLabel}
          type="password"
          value={password}
          onChange={setPassword}
          autoComplete={mode === "signin" ? "current-password" : "new-password"}
        />
        {mode === "signup" && config.turnstileSiteKey ? (
          <Turnstile
            key={attempt}
            siteKey={config.turnstileSiteKey}
            action={SIGN_UP_ACTION}
            locale={locale}
            onToken={setTurnstileToken}
            onUnavailable={() => setError(t.turnstileFailed)}
          />
        ) : null}
        {error ? <Message tone="error">{error}</Message> : null}
        <SubmitButton busy={busy} working={t.working}>{mode === "signin" ? t.signInCta : t.signUpCta}</SubmitButton>
      </form>
      {mode === "signin" ? (
        <p className="mt-4 text-center">
          <TextButton onClick={() => changeMode("forgot")}>{t.forgot.link}</TextButton>
        </p>
      ) : null}
      <p className="mt-6 text-center text-xs text-[var(--muted-strong)]">
        {t.operatorNote}{" "}
        <a className="font-medium text-[var(--ink)] underline hover:text-[var(--accent)]" href={operatorHref}>
          {t.operatorCta}
        </a>
      </p>
    </div>
  );
}
