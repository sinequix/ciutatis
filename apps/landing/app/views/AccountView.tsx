"use client";

import { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { ArrowRight, FileText, ScrollText, UserCircle } from "lucide-react";
import { requestStatusLabel } from "../../lib/institution-portal";
import {
  fetchAccountConfig,
  fetchAccountUser,
  readSession,
  returnPathFrom,
  takeAccountLink,
  type AccountConfig,
  type AccountLink,
  type AccountUser,
  type EmailOutcome,
} from "../../lib/account";
import { AccountAuth, type AuthMode } from "../account/AccountAuth";
import { ConfirmEmail, NewPassword, VerifyEmailNotice } from "../account/AccountLinks";
import { accountCopy } from "../account/copy";
import { DeleteAccount } from "../account/DeleteAccount";
import { Message } from "../account/fields";
import { routePath, type Locale } from "../../lib/routes";
import { copy } from "./copy";
import { adminShellUrl, Hero } from "./shared";

const AccountPanels = dynamic(() => import("../economy/AccountPanels"), { ssr: true });

type MeRequest = {
  publicId: string;
  institutionSlug: string;
  category: string;
  title: string;
  status: string;
  createdAt: string;
};
type MeContribution = {
  filename: string;
  status: string;
  documentId: string | null;
  classificationLabel: string | null;
  createdAt: string;
};

function formatDate(value: string, locale: Locale): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(locale === "es" ? "es-AR" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function AccountView({ locale }: { locale: Locale }) {
  const t = copy[locale].account;
  const forms = accountCopy[locale];
  // `undefined` until the worker answers who is here.
  const [user, setUser] = useState<AccountUser | null | undefined>(undefined);
  const [config, setConfig] = useState<AccountConfig>({ turnstileSiteKey: null, emailAvailable: false });
  const [link, setLink] = useState<AccountLink | null>(null);
  const [returnPath, setReturnPath] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [signUpEmail, setSignUpEmail] = useState<EmailOutcome | null>(null);
  const [authMode, setAuthMode] = useState<AuthMode>("signin");

  useEffect(() => {
    let active = true;
    setReturnPath(returnPathFrom(window.location));
    const readLink = () => {
      const opened = takeAccountLink();
      if (!opened) return;
      setDone(null);
      setLink(opened);
    };
    readLink();
    // A link pasted in a tab that already shows this page does not reload it.
    window.addEventListener("hashchange", readLink);
    Promise.all([fetchAccountUser(), fetchAccountConfig()]).then(([current, settings]) => {
      if (!active) return;
      setConfig(settings);
      setUser(current);
    });
    return () => {
      active = false;
      window.removeEventListener("hashchange", readLink);
    };
  }, []);

  // Somebody else can sign in from another tab while this one shows the account of the person before them.
  const shown = user?.id;
  const lookAgain = useCallback(async () => {
    const session = await readSession();
    if (!session.known) return;
    setUser((now) => {
      if (!now || now.id !== shown || now.id === session.user?.id) return now;
      setSignUpEmail(null);
      return session.user;
    });
  }, [shown]);
  useEffect(() => {
    if (!shown) return;
    const onReturn = () => {
      if (document.visibilityState === "visible") void lookAgain();
    };
    document.addEventListener("visibilitychange", onReturn);
    return () => document.removeEventListener("visibilitychange", onReturn);
  }, [shown, lookAgain]);

  // The link may be for an account other than the one signed in, so ask again who is here.
  async function finishLink(message: string) {
    const current = await fetchAccountUser();
    setUser(current);
    setAuthMode("signin");
    setDone(message);
    setLink(null);
  }

  function content() {
    if (link?.kind === "reset") {
      return (
        <NewPassword
          key={link.token}
          locale={locale}
          token={link.token}
          onChanged={() => finishLink(forms.reset.done)}
          onAskAgain={() => {
            setUser(null);
            setAuthMode("forgot");
            setLink(null);
          }}
        />
      );
    }
    if (link?.kind === "verify") {
      return (
        <ConfirmEmail
          key={link.token}
          locale={locale}
          token={link.token}
          onConfirmed={() => finishLink(forms.verify.done)}
          onClose={() => setLink(null)}
        />
      );
    }
    if (user === undefined) return <p className="text-center text-sm text-[var(--muted-strong)]">{t.loading}</p>;
    if (!user) {
      return (
        <AccountAuth
          key={authMode}
          locale={locale}
          config={config}
          operatorHref={`${adminShellUrl}/admin/auth`}
          initialMode={authMode}
          onSignedIn={(signedIn) => {
            if (returnPath) return window.location.assign(returnPath);
            setDone(null);
            setUser(signedIn);
          }}
          onSignedUp={(created, email) => {
            // Stays here, even with a page to return to, so the notice about the email is seen.
            setDone(null);
            setSignUpEmail(email);
            setUser(created);
          }}
        />
      );
    }
    return (
      <div className="mx-auto w-full max-w-2xl space-y-8">
        <h1 className="text-4xl font-normal leading-tight text-[var(--ink)] sm:text-5xl font-serif">{t.title}</h1>
        {returnPath ? (
          <a className="ghost-button" href={returnPath}>
            {forms.returnLink}
            <ArrowRight className="h-4 w-4" />
          </a>
        ) : null}
        {user.emailVerified === false ? (
          <VerifyEmailNotice
            key={`verify-${user.id}`}
            locale={locale}
            emailAvailable={config.emailAvailable}
            signUpOutcome={signUpEmail}
            onVerified={() => setUser({ ...user, emailVerified: true })}
          />
        ) : null}
        <AccountDashboard
          key={user.id}
          locale={locale}
          user={user}
          onOtherPerson={lookAgain}
          onSignedOut={() => {
            setDone(null);
            setSignUpEmail(null);
            setAuthMode("signin");
            setUser(null);
          }}
          onDeleted={() => {
            // The worker closed every session of the account with it: nobody is signed in here any more.
            setDone(forms.deleteAccount.done);
            setSignUpEmail(null);
            setAuthMode("signin");
            setUser(null);
          }}
        />
      </div>
    );
  }

  return (
    <section className="space-y-12">
      <Hero eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} icon={<UserCircle className="h-3.5 w-3.5 text-[var(--accent)]" />} />
      {done ? (
        <div className="mx-auto w-full max-w-md">
          <Message tone="done">{done}</Message>
        </div>
      ) : null}
      {content()}
    </section>
  );
}

function AccountDashboard({
  locale,
  user,
  onSignedOut,
  onDeleted,
  onOtherPerson,
}: {
  locale: Locale;
  user: AccountUser;
  onSignedOut: () => void;
  onDeleted: () => void;
  onOtherPerson: () => void;
}) {
  const t = copy[locale].account;
  const [requests, setRequests] = useState<MeRequest[] | null>(null);
  const [contributions, setContributions] = useState<MeContribution[] | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  // Before the session is closed, the saved panels say whether this browser has edits that are not in the account.
  const [panelsReady, setPanelsReady] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const onPanelsReady = useCallback(() => setPanelsReady(true), []);

  useEffect(() => {
    let active = true;
    (async () => {
      const [reqs, contribs] = await Promise.all([
        fetch("/api/public/me/requests", { credentials: "include" })
          .then((r) => (r.ok ? r.json() : []))
          .catch(() => []),
        fetch("/api/public/me/contributions", { credentials: "include" })
          .then((r) => (r.ok ? r.json() : []))
          .catch(() => []),
      ]);
      if (!active) return;
      setRequests(reqs as MeRequest[]);
      setContributions(contribs as MeContribution[]);
    })();
    return () => {
      active = false;
    };
  }, []);

  async function signOut() {
    setSigningOut(true);
    try {
      await fetch("/api/public/auth/sign-out", { method: "POST", credentials: "include" });
    } catch {
      // ignore
    } finally {
      onSignedOut();
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl space-y-8">
      <div className="flex items-center justify-between gap-4 rounded-2xl border border-[var(--border-strong)] bg-white/60 p-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">{t.greeting}</p>
          <p className="text-base font-medium text-[var(--ink)]">{user.name}</p>
          <p className="text-sm text-[var(--muted-strong)]">{user.email}</p>
        </div>
        <button type="button" className="ghost-button" onClick={() => (panelsReady ? setLeaving(true) : void signOut())} disabled={signingOut}>
          {t.signOut}
        </button>
      </div>

      <AccountPanels
        locale={locale}
        owner={user.id}
        leaving={leaving}
        onReady={onPanelsReady}
        onLeave={() => {
          setLeaving(false);
          void signOut();
        }}
        onStay={() => setLeaving(false)}
        onOtherPerson={onOtherPerson}
      />

      <section>
        <h2 className="mb-3 text-lg font-medium text-[var(--ink)] font-serif">{t.requestsTitle}</h2>
        {requests === null ? (
          <p className="text-sm text-[var(--muted-strong)]">{t.loading}</p>
        ) : requests.length ? (
          <ul className="space-y-2">
            {requests.map((req) => (
              <li key={req.publicId} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-white/50 px-4 py-3 text-sm">
                <span className="flex min-w-0 items-center gap-2 text-[var(--ink)]">
                  <ScrollText className="h-4 w-4 shrink-0 text-[var(--muted-strong)]" />
                  <span className="truncate">{req.title}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="hidden text-xs text-[var(--muted)] sm:inline">{formatDate(req.createdAt, locale)}</span>
                  <span className="rounded-full border border-[var(--border-strong)] px-3 py-0.5 text-xs text-[var(--muted-strong)]">{requestStatusLabel(locale, req.status)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed border-[var(--border-strong)] bg-white/30 px-4 py-6 text-center text-sm text-[var(--muted-strong)]">{t.requestsEmpty}</p>
        )}
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-lg font-medium text-[var(--ink)] font-serif">{t.contributionsTitle}</h2>
          <a className="ghost-button" href={routePath(locale, "collaborate")}>
            {t.contributeCta}
            <ArrowRight className="h-4 w-4" />
          </a>
        </div>
        {contributions === null ? (
          <p className="text-sm text-[var(--muted-strong)]">{t.loading}</p>
        ) : contributions.length ? (
          <ul className="space-y-2">
            {contributions.map((item, index) => (
              <li key={`${item.filename}-${index}`} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-white/50 px-4 py-3 text-sm">
                <span className="flex min-w-0 items-center gap-2 text-[var(--ink)]">
                  <FileText className="h-4 w-4 shrink-0 text-[var(--muted-strong)]" />
                  <span className="truncate">{item.filename}</span>
                  {item.classificationLabel ? (
                    <span className="shrink-0 text-xs text-[var(--muted)]">· {item.classificationLabel}</span>
                  ) : null}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="hidden text-xs text-[var(--muted)] sm:inline">{formatDate(item.createdAt, locale)}</span>
                  <span className="rounded-full border border-[var(--border-strong)] px-3 py-0.5 text-xs text-[var(--muted-strong)]">
                    {item.status === "duplicate" ? t.statusDuplicate : t.statusIngested}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed border-[var(--border-strong)] bg-white/30 px-4 py-6 text-center text-sm text-[var(--muted-strong)]">{t.contributionsEmpty}</p>
        )}
      </section>

      <DeleteAccount locale={locale} onDeleted={onDeleted} />
    </div>
  );
}
