// The form to send a public request to an institution: holds what is typed, who is signed in and what the API answered.
// It runs in the browser as part of `InstitutionPortal`, which is the "use client" entry of this folder.
import { useCallback, useEffect, useState } from "react";

import { accountHref, readSession } from "../../lib/account";
import { routePath, type Locale } from "../../lib/routes";
import {
  EMPTY_REQUEST_DRAFT,
  requestBody,
  submitRequest,
  validateRequestDraft,
  type PublicIntakeMode,
  type RequestDraft,
  type RequestField,
  type RequestFieldError,
  type RequestMode,
  type SubmitOutcome,
} from "../../lib/institution-portal";
import { RequestFormView } from "./RequestFormView";

type Failure = Exclude<SubmitOutcome, { ok: true }>;

export default function RequestForm({
  locale,
  slug,
  institutionName,
  intakeMode,
  onChanged,
}: {
  locale: Locale;
  slug: string;
  institutionName: string;
  intakeMode?: PublicIntakeMode | null;
  /** The list of requests may have changed: one was sent, or one may have been. */
  onChanged: () => void;
}) {
  const [draft, setDraft] = useState<RequestDraft>(EMPTY_REQUEST_DRAFT);
  const [errors, setErrors] = useState<Partial<Record<RequestField, RequestFieldError>>>({});
  const [account, setAccount] = useState<string | null>(null);
  const [mode, setMode] = useState<RequestMode>("anonymous");
  const [signIn, setSignIn] = useState(() => routePath(locale, "account"));
  const [status, setStatus] = useState<"idle" | "sending">("idle");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [sent, setSent] = useState<{ reference: string; mode: RequestMode } | null>(null);

  useEffect(() => {
    let current = true;
    setSignIn(accountHref(routePath(locale, "account"), window.location));
    readSession().then((session) => {
      if (!current || !session.known || !session.user) return;
      // Somebody who is signed in sends as themselves unless they say otherwise.
      setAccount(session.user.email || session.user.name);
      setMode("account");
    });
    return () => {
      current = false;
    };
  }, [locale]);

  const change = useCallback((field: RequestField, value: string) => {
    setDraft((before) => ({ ...before, [field]: value }));
    // A field stops being marked as soon as it is touched; it is looked at again on the next send.
    setErrors((before) => {
      if (!before[field]) return before;
      const { [field]: _gone, ...rest } = before;
      return rest;
    });
  }, []);

  const submit = useCallback(async () => {
    if (status === "sending") return;
    const found = validateRequestDraft(draft);
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0) {
      const first = (["title", "description", "category", "locationLabel"] as const).find((field) => found[field]);
      if (first) document.getElementById(`portal-send-${first}`)?.focus();
      return;
    }
    setStatus("sending");
    const outcome = await submitRequest(requestBody(draft, { slug, locale, mode, sourcePath: window.location.pathname }));
    setStatus("idle");
    if (outcome.ok) {
      // The public id: the reference the list of requests shows for it.
      setSent({ reference: outcome.publicId, mode });
      setDraft(EMPTY_REQUEST_DRAFT);
      onChanged();
      return;
    }
    setFailure(outcome);
    if (outcome.reason === "signIn") {
      // The session is gone: the form stops offering it.
      setAccount(null);
      setMode("anonymous");
    }
    // Without an answer the request may have been created: the list is read again so the person can look.
    if (outcome.reason === "failed") onChanged();
  }, [draft, locale, mode, onChanged, slug, status]);

  return (
    <RequestFormView
      locale={locale}
      slug={slug}
      institutionName={institutionName}
      intakeMode={intakeMode ?? null}
      draft={draft}
      errors={errors}
      mode={mode}
      account={account}
      accountHref={account ? routePath(locale, "account") : signIn}
      status={status}
      failure={failure}
      sent={sent}
      onChange={change}
      onMode={setMode}
      onSubmit={submit}
      onAnother={() => {
        setSent(null);
        setFailure(null);
      }}
    />
  );
}
