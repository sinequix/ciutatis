"use client";

import { ArrowRight, FileSignature, Landmark, ScrollText, Search } from "lucide-react";
import { routePath, type Locale } from "../../lib/routes";
import { copy } from "./copy";
import { Hero } from "./shared";

export default function PortalView({ locale }: { locale: Locale }) {
  const t = copy[locale].portal;
  return (
    <section className="space-y-12">
      <Hero eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} icon={<Landmark className="h-3.5 w-3.5 text-[var(--accent)]" />} />
      <div className="grid gap-8 lg:grid-cols-3">
        {t.steps.map((step, index) => (
          <article key={step.title} className="service-card group">
            <p className="mb-6 text-xs font-semibold uppercase tracking-[0.15em] text-[var(--muted)]">{`0${index + 1}`}</p>
            {index === 0 ? <Search className="mb-4 h-6 w-6 text-[var(--ink)] opacity-80" /> : null}
            {index === 1 ? <ScrollText className="mb-4 h-6 w-6 text-[var(--ink)] opacity-80" /> : null}
            {index === 2 ? <FileSignature className="mb-4 h-6 w-6 text-[var(--ink)] opacity-80" /> : null}
            <h2 className="text-xl font-medium text-[var(--ink)] font-serif">{step.title}</h2>
            <div className="my-4 h-[1px] w-12 bg-[var(--accent)] opacity-50 transition-all duration-500 ease-out group-hover:w-full" />
            <p className="text-sm leading-relaxed text-[var(--muted-strong)]">{step.body}</p>
          </article>
        ))}
      </div>
      <div className="flex justify-center">
        <a className="hero-button-solid" href={routePath(locale, "scrutiny")}>
          {t.cta}
          <ArrowRight className="h-4 w-4" />
        </a>
      </div>
    </section>
  );
}
