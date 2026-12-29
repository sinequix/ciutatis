"use client";

// Native Next.js admin shell. Session comes from ciutatis-admin-api; lists come from the public API.
import { useCallback, useEffect, useState } from "react";

import {
  ADMIN_PAGE_SIZE,
  fetchApiHealth,
  fetchInstitutionStatuses,
  fetchInstitutionsPage,
  fetchRequestsPage,
  readAdminViewer,
  signInAdmin,
  signOutAdmin,
  type AdminViewer,
  type ApiHealthRead,
  type InstitutionStatus,
  type ListRead,
  type PublicInstitutionSummary,
  type PublicRequestSummary,
} from "../../../lib/admin-console";
import { AdminConsoleView, type AdminConsoleFilters } from "./AdminConsoleView";

const EMPTY_FILTERS: AdminConsoleFilters = { institutionQuery: "", requestQuery: "", requestStatus: "" };
const FILTER_DEBOUNCE_MS = 250;

export default function AdminConsole({ startOnAuth = false }: { startOnAuth?: boolean }) {
  const [viewer, setViewer] = useState<AdminViewer | null>(null);
  const [health, setHealth] = useState<ApiHealthRead | null>(null);
  const [institutions, setInstitutions] = useState<ListRead<PublicInstitutionSummary> | null>(null);
  const [institutionStatuses, setInstitutionStatuses] = useState<Record<string, InstitutionStatus>>({});
  const [recentRequests, setRecentRequests] = useState<ListRead<PublicRequestSummary> | null>(null);
  const [triageRequests, setTriageRequests] = useState<ListRead<PublicRequestSummary> | null>(null);
  const [receivedRequests, setReceivedRequests] = useState<ListRead<PublicRequestSummary> | null>(null);
  const [filters, setFilters] = useState<AdminConsoleFilters>(EMPTY_FILTERS);
  const [debouncedFilters, setDebouncedFilters] = useState<AdminConsoleFilters>(EMPTY_FILTERS);
  const [institutionCursor, setInstitutionCursor] = useState(0);
  const [requestCursor, setRequestCursor] = useState(0);
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [dataAttempt, setDataAttempt] = useState(0);
  const [signInBusy, setSignInBusy] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setViewer(null);
    readAdminViewer(controller.signal).then((next) => {
      if (!controller.signal.aborted) setViewer(next);
    });
    return () => controller.abort();
  }, [sessionAttempt]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedFilters(filters), FILTER_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [filters]);

  useEffect(() => {
    if (viewer?.kind !== "signed-in") {
      setHealth(null);
      setTriageRequests(null);
      setReceivedRequests(null);
      return;
    }

    const controller = new AbortController();
    setHealth(null);
    setTriageRequests(null);
    setReceivedRequests(null);

    fetchApiHealth(controller.signal).then((next) => {
      if (!controller.signal.aborted) setHealth(next);
    });
    fetchRequestsPage({ status: "triage", limit: ADMIN_PAGE_SIZE, signal: controller.signal }).then((next) => {
      if (!controller.signal.aborted) setTriageRequests(next);
    });
    fetchRequestsPage({ status: "received", limit: ADMIN_PAGE_SIZE, signal: controller.signal }).then((next) => {
      if (!controller.signal.aborted) setReceivedRequests(next);
    });

    return () => controller.abort();
  }, [viewer, dataAttempt]);

  useEffect(() => {
    if (viewer?.kind !== "signed-in") {
      setInstitutions(null);
      setInstitutionStatuses({});
      return;
    }

    const controller = new AbortController();
    setInstitutions(null);
    setInstitutionStatuses({});

    fetchInstitutionsPage({
      q: debouncedFilters.institutionQuery,
      cursor: institutionCursor,
      limit: ADMIN_PAGE_SIZE,
      signal: controller.signal,
    }).then((next) => {
      if (controller.signal.aborted) return;
      setInstitutions(next);
      if (next.status !== "ok") return;
      fetchInstitutionStatuses(
        next.page.items.map((item) => item.slug),
        controller.signal,
      ).then((statuses) => {
        if (!controller.signal.aborted) setInstitutionStatuses(statuses);
      });
    });

    return () => controller.abort();
  }, [viewer, debouncedFilters.institutionQuery, institutionCursor, dataAttempt]);

  useEffect(() => {
    if (viewer?.kind !== "signed-in") {
      setRecentRequests(null);
      return;
    }

    const controller = new AbortController();
    setRecentRequests(null);

    fetchRequestsPage({
      q: debouncedFilters.requestQuery,
      status: debouncedFilters.requestStatus || undefined,
      cursor: requestCursor,
      limit: ADMIN_PAGE_SIZE,
      signal: controller.signal,
    }).then((next) => {
      if (!controller.signal.aborted) setRecentRequests(next);
    });

    return () => controller.abort();
  }, [viewer, debouncedFilters.requestQuery, debouncedFilters.requestStatus, requestCursor, dataAttempt]);

  const retrySession = useCallback(() => setSessionAttempt((value) => value + 1), []);
  const retryData = useCallback(() => setDataAttempt((value) => value + 1), []);

  const onFilterChange = useCallback((next: Partial<AdminConsoleFilters>) => {
    setFilters((current) => ({ ...current, ...next }));
    if (next.institutionQuery !== undefined) setInstitutionCursor(0);
    if (next.requestQuery !== undefined || next.requestStatus !== undefined) setRequestCursor(0);
  }, []);

  const onSignIn = useCallback(async (email: string, password: string) => {
    setSignInBusy(true);
    setSignInError(null);
    const outcome = await signInAdmin(email.trim(), password);
    setSignInBusy(false);
    if (outcome.ok) {
      setSessionAttempt((value) => value + 1);
      return;
    }
    switch (outcome.reason) {
      case "invalid":
        setSignInError("El correo o la contraseña no coinciden.");
        break;
      case "limited":
        setSignInError(`Demasiados intentos. Probá de nuevo en ${outcome.waitMinutes} min.`);
        break;
      case "failed":
        setSignInError("No pudimos iniciar la sesión. Probá de nuevo en un momento.");
        break;
      default: {
        const exhaustive: never = outcome.reason;
        setSignInError(exhaustive);
      }
    }
  }, []);

  const onSignOut = useCallback(async () => {
    setSignOutError(null);
    const signedOut = await signOutAdmin();
    const next = await readAdminViewer();
    if (next.kind === "signed-in") {
      setViewer(next);
      setSignOutError(signedOut ? "La sesión sigue abierta." : "No pudimos cerrar la sesión.");
      return;
    }
    setSessionAttempt((value) => value + 1);
  }, []);

  return (
    <AdminConsoleView
      viewer={viewer}
      health={health}
      institutions={institutions}
      institutionStatuses={institutionStatuses}
      recentRequests={recentRequests}
      triageRequests={triageRequests}
      receivedRequests={receivedRequests}
      filters={filters}
      signInError={signInError}
      signInBusy={signInBusy}
      signOutError={signOutError}
      startOnAuth={startOnAuth}
      onRetrySession={retrySession}
      onRetryData={retryData}
      onSignIn={onSignIn}
      onSignOut={onSignOut}
      onFilterChange={onFilterChange}
      onInstitutionPage={setInstitutionCursor}
      onRequestPage={setRequestCursor}
    />
  );
}
