"use client";

// The public tracking page of one request: reads it from the API and offers a permalink.
import { useCallback, useEffect, useState } from "react";

import type { Locale } from "../../lib/routes";
import { fetchPublicRequest, type RequestLookup } from "../../lib/institution-portal";
import { RequestDetailView } from "./RequestDetailView";

export default function RequestDetail({ locale, slug, publicId }: { locale: Locale; slug: string; publicId: string }) {
  const [lookup, setLookup] = useState<RequestLookup | null>(null);
  const [copied, setCopied] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLookup(null);
    fetchPublicRequest(publicId, { slug, signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) setLookup(result);
    });
    return () => controller.abort();
  }, [slug, publicId, attempt]);

  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  const copy = useCallback(() => {
    const href = window.location.href;
    void navigator.clipboard?.writeText(href).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  }, []);

  return (
    <RequestDetailView
      locale={locale}
      slug={slug}
      publicId={publicId}
      lookup={lookup}
      copied={copied}
      onRetry={retry}
      onCopy={copy}
    />
  );
}
