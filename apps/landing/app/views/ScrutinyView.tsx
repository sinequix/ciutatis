"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BarChart3, Landmark, MapPin } from "lucide-react";
import { placeHref, searchPublic, type PublicSearchResult } from "../../lib/public-search";
import { portalPath, routePath, type Locale } from "../../lib/routes";
import { copy } from "./copy";
import { Hero } from "./shared";

export default function ScrutinyView({ locale }: { locale: Locale }) {
  const t = copy[locale].scrutiny;
  return (
    <section className="space-y-16">
      <Hero eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} icon={<BarChart3 className="h-3.5 w-3.5 text-[var(--accent)]" />} />
      <div>
        <div className="mb-4 flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--success)]">
          <span className="rounded-full border border-[var(--border-strong)] bg-white/60 px-3 py-1">{t.liveTag}</span>
          <span className="text-[var(--muted-strong)]">{t.live.title}</span>
        </div>
        <InstitutionSearch locale={locale} />
        <p className="mx-auto mt-4 max-w-2xl text-center text-sm text-[var(--muted-strong)]">{t.live.body}</p>
      </div>
      <div>
        <p className="mb-6 text-center text-xs font-semibold uppercase tracking-[0.18em] text-[var(--success)]">{t.liveDataTag}</p>
        <div className="grid gap-8 lg:grid-cols-2">
          {t.liveData.map((card) => (
            <article key={card.title} className="service-card">
              <h2 className="text-xl font-medium text-[var(--ink)] font-serif">{card.title}</h2>
              <p className="mt-4 flex-1 text-sm leading-relaxed text-[var(--muted-strong)]">{card.body}</p>
              <a className="hero-button mt-6 w-fit" href={routePath(locale, card.to)}>
                {card.cta}
                <ArrowRight className="h-4 w-4" />
              </a>
            </article>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-6 text-center text-xs font-semibold uppercase tracking-[0.18em] text-[var(--accent)]">{t.roadmapTag}</p>
        <div className="grid gap-8 lg:grid-cols-2">
          {t.roadmap.map((card) => (
            <article key={card.title} className="service-card">
              <h2 className="text-xl font-medium text-[var(--ink)] font-serif">{card.title}</h2>
              <p className="mt-4 text-sm leading-relaxed text-[var(--muted-strong)]">{card.body}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function InstitutionSearch({ locale }: { locale: Locale }) {
  const t = copy[locale].scrutiny;
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [results, setResults] = useState<PublicSearchResult[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setLoading(true);
      setError(false);
      try {
        setResults(await searchPublic(query, { signal: controller.signal }));
      } catch (searchError) {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [query]);

  const status = useMemo(() => {
    if (loading) return t.loading;
    if (error) return t.error;
    if (results.length === 0) return t.empty;
    return null;
  }, [error, loading, results.length, t.empty, t.error, t.loading]);

  return (
    <section className="mx-auto w-full max-w-4xl rounded-2xl border border-[var(--border)] bg-white/80 p-6 shadow-sm sm:p-8">
      <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--accent)]" htmlFor="institution-search">
        {t.searchLabel}
      </label>
      <input
        id="institution-search"
        className="mt-4 w-full rounded border border-[var(--border-strong)] bg-white px-4 py-3 text-base transition focus:border-[var(--accent)]"
        placeholder={t.searchPlaceholder}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {status ? <p className="mt-4 text-sm text-[var(--muted-strong)]">{status}</p> : null}
      <div className="mt-6 grid grid-cols-1 gap-4">
        {results.map((result) => (
          <a key={`${result.kind}:${result.id}`} href={result.kind === "institution" ? portalPath(locale, result.slug) : placeHref(locale, result)} className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-5 transition hover:-translate-y-0.5 hover:shadow-md">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
                  {result.kind === "institution" ? <Landmark className="h-3.5 w-3.5 text-[var(--accent)]" /> : <MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />}
                  <span>{result.kind === "institution" ? t.institutionKind : t.placeKind}</span>
                  <span aria-hidden="true">/</span>
                  <span>{result.kind === "institution" ? result.issuePrefix : result.jurisdictionLabel}</span>
                </p>
                <h2 className="mt-1 text-xl font-medium font-serif">{result.name}</h2>
              </div>
              <ArrowRight className="h-5 w-5 text-[var(--accent)]" />
            </div>
            {result.kind === "institution" ? (
              result.description ? <p className="mt-3 text-sm leading-relaxed text-[var(--muted-strong)]">{result.description}</p> : null
            ) : (
              <p className="mt-3 text-sm leading-relaxed text-[var(--muted-strong)]">
                {[result.municipalityName, result.parentSubdivisionName, result.countryName ?? result.countryCode.toUpperCase()].filter(Boolean).join(" · ")}
              </p>
            )}
            <p className="mt-4 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">
              {result.kind === "institution" ? t.openInstitution : t.openPlace}
            </p>
          </a>
        ))}
      </div>
      <div className="mt-6 text-center">
        <a
          href={`${routePath(locale, "explore")}${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ""}`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]"
        >
          <MapPin className="h-3.5 w-3.5" />
          {t.mapCta}
          <ArrowRight className="h-3.5 w-3.5" />
        </a>
      </div>
    </section>
  );
}
