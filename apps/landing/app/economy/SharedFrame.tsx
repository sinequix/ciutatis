import type { ReactNode } from "react";
import { ArrowRight, Landmark } from "lucide-react";
import { CommandPaletteTrigger } from "../components/CommandPalette";
import { MAIN_CONTENT_ID, navLandmarkLabels } from "../../lib/a11y";
import { routePath, type Locale } from "../../lib/routes";
import { SHARED_COPY, type SharedCopy } from "./shared-copy";
import { ECONOMY_SHELL, FOCUS_RING } from "./shell";

/** The page around a published panel. Its header is short on purpose: whoever arrives came to read one panel. */
export function SharedFrame({ locale, other, children }: { locale: Locale; /** The same page in the other language. */ other: string; children: ReactNode }) {
  const t = SHARED_COPY[locale];
  return (
    <div className="flex min-h-screen flex-col bg-[var(--page)] font-sans text-[var(--ink)]">
      <div className="h-1 w-full bg-[var(--ink)]" />
      <header className="border-b border-[var(--border)]">
        <div className={`${ECONOMY_SHELL} flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3`}>
          <a href={routePath(locale, "home")} className={`flex items-center gap-2.5 rounded font-serif text-sm font-semibold uppercase tracking-[0.2em] ${FOCUS_RING}`}>
            <Landmark aria-hidden="true" className="h-5 w-5 text-[var(--accent)]" />
            Ciutatis
          </a>
          <nav aria-label={navLandmarkLabels(locale).primary} className="flex items-center gap-4 text-sm text-[var(--muted-strong)]">
            <CommandPaletteTrigger locale={locale} />
            <a href={routePath(locale, "economy")} aria-current="page" className={`rounded hover:text-[var(--ink)] ${FOCUS_RING}`}>
              {t.panelLink}
            </a>
            <a href={other} hrefLang={locale === "es" ? "en" : "es"} lang={locale === "es" ? "en" : "es"} className={`rounded hover:text-[var(--ink)] ${FOCUS_RING}`}>
              {t.otherLanguage}
            </a>
          </nav>
        </div>
      </header>
      <main id={MAIN_CONTENT_ID} tabIndex={-1} className={`${ECONOMY_SHELL} flex-1 pb-16 pt-6 sm:pt-8`}>{children}</main>
      <footer className="border-t border-[var(--border)]">
        <nav aria-label={navLandmarkLabels(locale).footer} className={`${ECONOMY_SHELL} flex flex-wrap items-center justify-between gap-3 py-4 text-sm text-[var(--muted-strong)]`}>
          <a href={routePath(locale, "home")} className={`rounded hover:text-[var(--ink)] ${FOCUS_RING}`}>
            Ciutatis
          </a>
          <a href={routePath(locale, "economy")} className={`rounded hover:text-[var(--ink)] ${FOCUS_RING}`}>
            {t.panelLink}
          </a>
        </nav>
      </footer>
    </div>
  );
}

/** In place of a panel that cannot be read. It says why, and where the data is. */
export function SharedMissing({ locale, which, children }: { locale: Locale; which: "gone" | "hidden" | "unavailable"; children?: ReactNode }) {
  const t: SharedCopy = SHARED_COPY[locale];
  return (
    <div className="mx-auto max-w-xl py-16 text-center">
      <h1 className="font-serif text-2xl leading-tight sm:text-3xl">{t[which]}</h1>
      <p className="mt-3 text-sm leading-relaxed text-[var(--muted-strong)]">{which === "gone" ? t.goneText : which === "hidden" ? t.hiddenText : t.unavailableText}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {children}
        <a href={routePath(locale, "economy")} className={`hero-button ${FOCUS_RING}`}>
          {t.toPanel}
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </a>
      </div>
    </div>
  );
}
