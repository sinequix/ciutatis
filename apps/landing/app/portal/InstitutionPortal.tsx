"use client";

// The public portal of one institution: reads it and its public requests from the API.
// A request can be sent from it: that is `RequestForm`.
import { useCallback, useEffect, useState } from "react";

import type { Locale } from "../../lib/routes";
import { fetchInstitution, fetchInstitutionRequests, type InstitutionLookup, type PublicRequestSummary } from "../../lib/institution-portal";
import { InstitutionPortalView } from "./InstitutionPortalView";

export default function InstitutionPortal({ locale, slug }: { locale: Locale; slug: string }) {
  const [lookup, setLookup] = useState<InstitutionLookup | null>(null);
  // undefined: not read yet. null: could not be read.
  const [requests, setRequests] = useState<PublicRequestSummary[] | null | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLookup(null);
    setRequests(undefined);
    fetchInstitution(slug, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      setLookup(result);
      if (result.status !== "found") return;
      fetchInstitutionRequests(slug, { signal: controller.signal }).then((list) => {
        if (!controller.signal.aborted) setRequests(list);
      });
    });
    return () => controller.abort();
  }, [slug, attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  const retryRequests = useCallback(() => {
    setRequests(undefined);
    fetchInstitutionRequests(slug).then(setRequests);
  }, [slug]);

  // After a request is sent the list is read again without emptying it first: what is on screen stays until the new one arrives.
  const refreshRequests = useCallback(() => {
    fetchInstitutionRequests(slug).then((list) => {
      if (list) setRequests(list);
    });
  }, [slug]);

  return (
    <InstitutionPortalView
      locale={locale}
      slug={slug}
      lookup={lookup}
      requests={requests}
      onRetry={retry}
      onRetryRequests={retryRequests}
      onRequestsChanged={refreshRequests}
    />
  );
}
