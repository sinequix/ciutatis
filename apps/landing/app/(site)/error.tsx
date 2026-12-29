"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect, useState } from "react";
import { MAIN_CONTENT_ID } from "../../lib/a11y";
import { resolveRoute, type Locale } from "../../lib/routes";

const copy: Record<Locale, { title: string; body: string; retry: string }> = {
  es: { title: "Algo salió mal", body: "Ya nos llegó el aviso del error.", retry: "Probar de nuevo" },
  en: { title: "Something went wrong", body: "The error was reported to us.", retry: "Try again" },
};

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // The pages of this layout are in the language of their address. Spanish until the address is read.
  const [locale, setLocale] = useState<Locale>("es");

  useEffect(() => {
    setLocale(resolveRoute(window.location.pathname).locale);
  }, []);

  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  const t = copy[locale];
  return (
    <main id={MAIN_CONTENT_ID} tabIndex={-1} className="mx-auto flex min-h-[50vh] max-w-lg flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="font-serif text-2xl text-[var(--ink)]">{t.title}</h1>
      <p className="text-sm text-[var(--muted-strong)]">{t.body}</p>
      <button type="button" className="hero-button-solid" onClick={reset}>
        {t.retry}
      </button>
    </main>
  );
}
