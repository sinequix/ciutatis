"use client";

import { ArrowRight, CheckCircle2 } from "lucide-react";
import type { Locale, PublicRoute } from "../../lib/routes";
import { ECONOMY_SHELL } from "../economy/shell";
import { copy } from "./copy";

/** The site's container. The economy panel has a wider one, and the header and the footer take it there. */
export const SITE_SHELL = "mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-12";

export const adminShellUrl = process.env.NEXT_PUBLIC_ADMIN_SHELL_URL ?? "https://admin.ciutatis.com";

export function shellFor(route: PublicRoute): string {
  return route === "economy" ? ECONOMY_SHELL : SITE_SHELL;
}

export function Hero({ eyebrow, title, subtitle, icon, primary, secondary }: { eyebrow: string; title: string; subtitle: string; icon: React.ReactNode; primary?: { href: string; label: string }; secondary?: { href: string; label: string } }) {
  return (
    <section className="mx-auto flex max-w-4xl flex-col items-center space-y-7 text-center sm:space-y-10">
      <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-white/50 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--muted-strong)] backdrop-blur-md">
        {icon}
        {eyebrow}
      </div>
      <h1 className="text-4xl font-normal leading-tight text-[var(--ink)] sm:text-5xl md:text-7xl font-serif">{title}</h1>
      <p className="max-w-2xl text-lg leading-relaxed text-[var(--muted-strong)] md:text-xl font-serif">{subtitle}</p>
      {(primary || secondary) ? (
        <div className="flex w-full flex-col items-stretch justify-center gap-3 pt-4 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
          {primary ? <a className="hero-button-solid" href={primary.href}>{primary.label}<ArrowRight className="h-4 w-4" /></a> : null}
          {secondary ? <a className="ghost-button" href={secondary.href}>{secondary.label}</a> : null}
        </div>
      ) : null}
    </section>
  );
}

export function SectionIntro({
  eyebrow,
  title,
  subtitle,
  titleId,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  titleId?: string;
}) {
  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--accent)]">{eyebrow}</p>
      <h2 id={titleId} className="text-3xl font-normal tracking-tight text-[var(--ink)] md:text-4xl font-serif">
        {title}
      </h2>
      <p className="max-w-2xl text-base leading-relaxed text-[var(--muted-strong)] font-serif">{subtitle}</p>
    </div>
  );
}

export function Principles({ locale }: { locale: Locale }) {
  const t = copy[locale].principles;
  return (
    <section className="grid grid-cols-1 gap-12 border-t border-[var(--border)] pt-16 lg:grid-cols-[1fr_2fr] lg:items-start">
      <div className="lg:sticky lg:top-24">
        <h2 className="text-2xl font-normal tracking-tight text-[var(--ink)] font-serif">{t.eyebrow}</h2>
      </div>
      <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
        {t.cards.map((principle) => (
          <article key={principle.title} className="principle-card">
            <CheckCircle2 className="mb-4 h-5 w-5 text-[var(--accent)]" />
            <h3 className="text-base font-medium text-[var(--ink)] font-serif">{principle.title}</h3>
            <p className="mt-3 text-sm leading-relaxed text-[var(--muted-strong)]">{principle.body}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

export function Divider() {
  return <div className="mx-auto my-16 h-[1px] w-full max-w-3xl bg-gradient-to-r from-transparent via-[var(--border-strong)] to-transparent lg:my-32" />;
}
