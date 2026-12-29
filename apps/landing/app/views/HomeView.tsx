"use client";

import { ArrowRight, BarChart3, Building2, Landmark, LineChart, Scale, UploadCloud } from "lucide-react";
import { routePath, type Locale } from "../../lib/routes";
import { HOME_VIEWS, homeViewHref } from "../economy/home-views";
import { CountryCoveragePanel } from "../components/CountryCoverage";
import { copy } from "./copy";
import GovOpsView from "./GovOpsView";
import { Divider, Hero, SectionIntro } from "./shared";

export default function HomeView({ locale }: { locale: Locale }) {
  const t = copy[locale];
  return (
    <>
      <Hero
        eyebrow={t.home.eyebrow}
        title={t.home.title}
        subtitle={t.home.subtitle}
        icon={<Scale className="h-3.5 w-3.5 text-[var(--accent)]" />}
        primary={{ href: routePath(locale, "govops"), label: t.home.ctaPrimary }}
        secondary={{ href: routePath(locale, "economy"), label: t.home.ctaSecondary }}
      />
      <Divider />
      <EconomyHighlight locale={locale} />
      <Divider />
      <CountryCoveragePanel locale={locale} />
      <Divider />
      <PublicSurfaces locale={locale} />
      <Divider />
      <GovOpsView locale={locale} compact />
    </>
  );
}

/** What the economy panel is, on the home page: what it holds, its views as links, and the municipal finances beside it. */
function EconomyHighlight({ locale }: { locale: Locale }) {
  const t = copy[locale].economy;
  return (
    <section id="economy" className="scroll-mt-24 space-y-10" aria-labelledby="economy-title">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <SectionIntro eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} titleId="economy-title" />
        <a className="hero-button-solid w-fit shrink-0" href={routePath(locale, "economy")}>
          {t.cta}
          <ArrowRight className="h-4 w-4" />
        </a>
      </div>

      <nav aria-label={t.viewsLabel} className="space-y-3">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted-strong)]">
          <LineChart className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
          {t.viewsLabel}
        </p>
        <ul className="flex flex-wrap gap-2">
          {HOME_VIEWS.map((view) => (
            <li key={view.id}>
              <a
                href={homeViewHref(locale, view)}
                className="inline-flex rounded-full border border-[var(--border-strong)] bg-white/70 px-3.5 py-1.5 text-sm text-[var(--ink)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/40"
              >
                {view.label[locale]}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <div className="grid gap-x-10 gap-y-8 border-t border-[var(--border)] pt-10 sm:grid-cols-2 lg:grid-cols-3">
        {t.features.map((feature) => (
          <article key={feature.title} className="principle-card">
            <h3 className="text-base font-medium text-[var(--ink)] font-serif">{feature.title}</h3>
            <p className="mt-3 text-sm leading-relaxed text-[var(--muted-strong)]">{feature.body}</p>
          </article>
        ))}
      </div>

      <article className="service-card gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-3xl">
          <p className="mb-3 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
            <Building2 className="h-4 w-4" aria-hidden="true" /> {t.municipal.tag}
          </p>
          <h3 className="text-2xl font-medium text-[var(--ink)] font-serif">{t.municipal.title}</h3>
          <p className="mt-3 text-sm leading-relaxed text-[var(--muted-strong)]">{t.municipal.body}</p>
        </div>
        <a className="hero-button w-fit shrink-0" href={routePath(locale, "argentina")}>
          {t.municipal.cta}
          <ArrowRight className="h-4 w-4" />
        </a>
      </article>
    </section>
  );
}

function PublicSurfaces({ locale }: { locale: Locale }) {
  const t = copy[locale].distinction;
  const citizens = copy[locale].forCitizens;
  return (
    <section id="for-citizens" className="scroll-mt-24 space-y-10">
      <SectionIntro eyebrow={citizens.eyebrow} title={citizens.title} subtitle={citizens.subtitle} />
      <div className="grid gap-6 lg:grid-cols-3">
        <article className="service-card group flex flex-col">
          <p className="mb-4 inline-flex w-fit items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
            <BarChart3 className="h-4 w-4" /> {t.explore.tag}
          </p>
          <h3 className="text-2xl font-medium text-[var(--ink)] font-serif">{t.explore.title}</h3>
          <p className="mt-3 flex-1 text-sm leading-relaxed text-[var(--muted-strong)]">{t.explore.body}</p>
          <a className="hero-button mt-6 w-fit" href={routePath(locale, "scrutiny")}>
            {t.explore.cta}
            <ArrowRight className="h-4 w-4" />
          </a>
        </article>
        <article className="service-card group flex flex-col">
          <p className="mb-4 inline-flex w-fit items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
            <UploadCloud className="h-4 w-4" /> {t.contribute.tag}
          </p>
          <h3 className="text-2xl font-medium text-[var(--ink)] font-serif">{t.contribute.title}</h3>
          <p className="mt-3 flex-1 text-sm leading-relaxed text-[var(--muted-strong)]">{t.contribute.body}</p>
          <a className="hero-button mt-6 w-fit" href={routePath(locale, "collaborate")}>
            {t.contribute.cta}
            <ArrowRight className="h-4 w-4" />
          </a>
        </article>
        <article className="service-card group flex flex-col">
          <p className="mb-4 inline-flex w-fit items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
            <Landmark className="h-4 w-4" /> {t.act.tag}
          </p>
          <h3 className="text-2xl font-medium text-[var(--ink)] font-serif">{t.act.title}</h3>
          <p className="mt-3 flex-1 text-sm leading-relaxed text-[var(--muted-strong)]">{t.act.body}</p>
          <a className="hero-button-solid mt-6 w-fit" href={routePath(locale, "portal")}>
            {t.act.cta}
            <ArrowRight className="h-4 w-4" />
          </a>
        </article>
      </div>
    </section>
  );
}
