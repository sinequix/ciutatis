"use client";

import {
  ArrowRight,
  Building2,
  CheckCircle2,
  FileSignature,
  Globe2,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { sectionHref, type Locale } from "../../lib/routes";
import { copy } from "./copy";
import { Divider, Hero, Principles, SectionIntro } from "./shared";

export default function GovOpsView({ locale, compact = false }: { locale: Locale; compact?: boolean }) {
  const t = copy[locale];
  return (
    <section className="space-y-16">
      {!compact ? (
        <Hero eyebrow={t.govops.eyebrow} title={t.govops.title} subtitle={t.govops.subtitle} icon={<Building2 className="h-3.5 w-3.5 text-[var(--accent)]" />} />
      ) : (
        <SectionIntro eyebrow={t.govops.eyebrow} title={t.govops.title} subtitle={t.govops.subtitle} />
      )}
      <div className="grid gap-8 lg:grid-cols-3">
        {t.govops.cards.map((card, index) => (
          <article key={card.title} className="service-card group">
            <p className="mb-6 text-xs font-semibold uppercase tracking-[0.15em] text-[var(--muted)]">{card.eyebrow}</p>
            {index === 0 ? <FileSignature className="mb-4 h-6 w-6 text-[var(--ink)] opacity-80" /> : null}
            {index === 1 ? <Lock className="mb-4 h-6 w-6 text-[var(--ink)] opacity-80" /> : null}
            {index === 2 ? <Globe2 className="mb-4 h-6 w-6 text-[var(--ink)] opacity-80" /> : null}
            {compact ? (
              <h3 className="text-xl font-medium text-[var(--ink)] font-serif">{card.title}</h3>
            ) : (
              <h2 className="text-xl font-medium text-[var(--ink)] font-serif">{card.title}</h2>
            )}
            <div className="my-4 h-[1px] w-12 bg-[var(--accent)] opacity-50 transition-all duration-500 ease-out group-hover:w-full" />
            <p className="text-sm leading-relaxed text-[var(--muted-strong)]">{card.description}</p>
          </article>
        ))}
      </div>
      {!compact ? (
        <>
          <Principles locale={locale} />
          <Divider />
          <HowItWorksSection locale={locale} />
          <Divider />
          <FeaturesSection locale={locale} />
          <Divider />
          <ForGovernmentsSection locale={locale} />
        </>
      ) : null}
    </section>
  );
}

function FeaturesSection({ locale }: { locale: Locale }) {
  const t = copy[locale].features;
  return (
    <section id="features" className="scroll-mt-24 space-y-10" aria-labelledby="features-heading">
      <SectionIntro eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} titleId="features-heading" />
      <div className="space-y-14">
        {t.groups.map((group) => (
          <div key={group.tag} className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_2fr] lg:items-start">
            <div className="lg:sticky lg:top-24">
              <h3 className="text-2xl font-normal tracking-tight text-[var(--ink)] font-serif">{group.tag}</h3>
            </div>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {group.items.map((item) => (
                <article key={item.title} className="principle-card">
                  <CheckCircle2 className="mb-4 h-5 w-5 text-[var(--accent)]" />
                  <h4 className="text-base font-medium text-[var(--ink)] font-serif">{item.title}</h4>
                  <p className="mt-3 text-sm leading-relaxed text-[var(--muted-strong)]">{item.body}</p>
                </article>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function HowItWorksSection({ locale }: { locale: Locale }) {
  const t = copy[locale].howItWorks;
  return (
    <section id="how-it-works" className="scroll-mt-24 space-y-10" aria-labelledby="how-it-works-heading">
      <SectionIntro eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} titleId="how-it-works-heading" />
      <ol className="mx-auto w-full max-w-3xl space-y-6">
        {t.steps.map((step) => (
          <li key={step.eyebrow} className="service-card flex gap-5">
            <span className="font-serif text-2xl font-medium text-[var(--accent)]">{step.eyebrow}</span>
            <div>
              <h3 className="text-xl font-medium text-[var(--ink)] font-serif">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[var(--muted-strong)]">{step.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function ForGovernmentsSection({ locale }: { locale: Locale }) {
  const t = copy[locale].forGovernments;
  const icons = [Building2, ShieldCheck, Lock, Globe2];
  return (
    <section id="for-governments" className="scroll-mt-24 space-y-10" aria-labelledby="for-governments-heading">
      <SectionIntro eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} titleId="for-governments-heading" />
      <div className="grid gap-8 sm:grid-cols-2">
        {t.points.map((point, index) => {
          const Icon = icons[index] ?? CheckCircle2;
          return (
            <article key={point.title} className="service-card">
              <Icon className="mb-4 h-6 w-6 text-[var(--ink)] opacity-80" />
              <h3 className="text-xl font-medium text-[var(--ink)] font-serif">{point.title}</h3>
              <p className="mt-3 text-sm leading-relaxed text-[var(--muted-strong)]">{point.body}</p>
            </article>
          );
        })}
      </div>
      <div className="flex justify-center">
        <a className="hero-button-solid" href={sectionHref(locale, { route: "govops", hash: "how-it-works" })}>
          {t.cta}
          <ArrowRight className="h-4 w-4" />
        </a>
      </div>
    </section>
  );
}
