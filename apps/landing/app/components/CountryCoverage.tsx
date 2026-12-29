"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Globe2 } from "lucide-react";
import {
  COUNTRIES,
  DEFAULT_COUNTRY,
  COUNTRY_LAYER_NAMES,
  collaborateCountryHref,
  countryHubHref,
  countryStatusLabel,
  type Country,
} from "../../lib/countries";
import { geoPath, type Locale } from "../../lib/routes";

const copy = {
  es: {
    country: "País",
    countryCurrent: (name: string) => `País: ${name}`,
    countryOpen: "Provincias y municipios",
    panelTitle: "Cobertura por país",
    panelLead:
      "Argentina está activa. Los demás países de la lista están en la hoja de ruta: todavía no tienen capas publicadas.",
    activeLayers: "Capas operativas",
    missingLayers: "Capas pendientes",
    propose: "Proponer datasets oficiales",
    plannedNote: "Este país todavía no tiene mapa ni panel. Podés proponer datasets oficiales.",
    selectorHint: "Elegí un país. Argentina abre el mapa. Un país en hoja de ruta abre Colaborá con ese país en el enlace.",
    proposalFor: (name: string, iso: string) => `Propuesta para: ${name} (${iso}).`,
    plannedCountry: "Este país está en la hoja de ruta.",
    activeCountry: "Este país ya está activo.",
  },
  en: {
    country: "Country",
    countryCurrent: (name: string) => `Country: ${name}`,
    countryOpen: "Provinces and municipios",
    panelTitle: "Coverage by country",
    panelLead:
      "Argentina is active. The other countries on the list are on the roadmap: they do not have published layers yet.",
    activeLayers: "Operating layers",
    missingLayers: "Missing layers",
    propose: "Propose official datasets",
    plannedNote: "This country does not have a map or a panel yet. You can propose official datasets.",
    selectorHint: "Choose a country. Argentina opens the map. A roadmap country opens Collaborate with that country in the link.",
    proposalFor: (name: string, iso: string) => `Proposal for: ${name} (${iso}).`,
    plannedCountry: "This country is on the roadmap.",
    activeCountry: "This country is already active.",
  },
} as const;

export function CountrySelector({ locale }: { locale: Locale }) {
  const t = copy[locale];
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = DEFAULT_COUNTRY;

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={ref} className="sm:relative">
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded border border-[var(--border-strong)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)]"
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls="country-menu"
        aria-label={t.countryCurrent(current.name[locale])}
        onClick={() => setOpen((value) => !value)}
      >
        <Globe2 className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
        <span className="hidden sm:inline">{current.name[locale]}</span>
        <span className="uppercase tracking-widest sm:hidden">{current.iso}</span>
        <ChevronDown className={`h-3.5 w-3.5 text-[var(--muted-strong)] transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      <nav
        id="country-menu"
        aria-label={t.country}
        hidden={!open}
        className="absolute left-4 right-4 top-full z-50 mt-1 max-h-[70vh] overflow-y-auto rounded border border-[var(--border)] bg-white py-1.5 shadow-sm sm:left-auto sm:right-0 sm:w-80"
      >
        <p className="px-3.5 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--muted-strong)]">{t.country}</p>
        <p className="px-3.5 pb-2 text-xs leading-relaxed text-[var(--muted-strong)]">{t.selectorHint}</p>
        <ul>
          {COUNTRIES.map((country) => (
            <li key={country.code}>
              <CountryMenuItem locale={locale} country={country} current={current} open={open} onChoose={() => setOpen(false)} />
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

function CountryMenuItem({
  locale,
  country,
  current,
  open,
  onChoose,
}: {
  locale: Locale;
  country: Country;
  current: Country;
  open: boolean;
  onChoose: () => void;
}) {
  const t = copy[locale];
  const href = country.status === "active" ? countryHubHref(locale, country) : collaborateCountryHref(locale, country);
  if (!href) return null;
  const selected = country.code === current.code;
  return (
    <a
      href={href}
      tabIndex={open ? 0 : -1}
      aria-current={selected ? "true" : undefined}
      className="flex items-center justify-between gap-3 px-3.5 py-2 text-sm transition-colors hover:bg-[var(--panel-strong)]"
      onClick={onChoose}
    >
      <span className={`flex items-center gap-2 ${selected ? "font-semibold text-[var(--ink)]" : "text-[var(--ink)]"}`}>
        <Check className={`h-3.5 w-3.5 text-[var(--accent)] ${selected ? "" : "invisible"}`} aria-hidden="true" />
        {country.name[locale]}
      </span>
      <span className="rounded-full border border-[var(--border-strong)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-strong)]">
        {country.status === "active" ? t.countryOpen : countryStatusLabel(locale, country.status)}
      </span>
    </a>
  );
}

export function CountryCoveragePanel({ locale }: { locale: Locale }) {
  const t = copy[locale];
  const active = COUNTRIES.filter((country) => country.status === "active");
  const planned = COUNTRIES.filter((country) => country.status === "planned");

  return (
    <section className="space-y-8" aria-labelledby="country-coverage-title">
      <div className="max-w-3xl space-y-3">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--accent)]">{t.country}</p>
        <h2 id="country-coverage-title" className="text-3xl font-normal tracking-tight text-[var(--ink)] font-serif">
          {t.panelTitle}
        </h2>
        <p className="text-base leading-relaxed text-[var(--muted-strong)] font-serif">{t.panelLead}</p>
      </div>

      {active.map((country) => (
        <article key={country.code} className="rounded-2xl border border-[var(--border)] bg-white/80 p-6 shadow-sm sm:p-8">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-2xl font-medium text-[var(--ink)] font-serif">{country.name[locale]}</h3>
            <span className="rounded-full border border-[var(--border-strong)] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--success)]">
              {countryStatusLabel(locale, country.status)}
            </span>
          </div>
          <p className="mt-4 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted-strong)]">{t.activeLayers}</p>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {country.layers.map((layer) => (
              <li key={layer.id}>
                <a
                  href={layer.href[locale]}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-strong)] bg-[var(--panel)] px-4 py-3 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--accent)]"
                >
                  {layer.name[locale]}
                </a>
              </li>
            ))}
          </ul>
        </article>
      ))}

      <div className="grid gap-4 md:grid-cols-2">
        {planned.map((country) => (
          <article key={country.code} className="rounded-2xl border border-[var(--border)] bg-white/80 p-5 shadow-sm">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-xl font-medium text-[var(--ink)] font-serif">{country.name[locale]}</h3>
              <span className="rounded-full border border-[var(--border-strong)] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-strong)]">
                {countryStatusLabel(locale, country.status)}
              </span>
            </div>
            <p className="mt-3 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted-strong)]">{t.missingLayers}</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[var(--muted-strong)]">
              {country.missingLayers.map((layerId) => (
                <li key={layerId}>{COUNTRY_LAYER_NAMES[layerId][locale]}</li>
              ))}
            </ul>
            <a
              href={collaborateCountryHref(locale, country)}
              className="mt-4 inline-flex text-sm font-semibold text-[var(--accent)] underline-offset-2 hover:underline"
            >
              {t.propose}
            </a>
          </article>
        ))}
      </div>
    </section>
  );
}

export function PlannedCountryNotice({ locale, country }: { locale: Locale; country: Country }) {
  const t = copy[locale];
  return (
    <section className="mx-auto flex max-w-3xl flex-col items-start space-y-6">
      <p className="inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-white/50 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--muted-strong)]">
        <Globe2 className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
        {countryStatusLabel(locale, country.status)}
      </p>
      <h1 className="text-4xl font-normal leading-tight text-[var(--ink)] font-serif">{country.name[locale]}</h1>
      <p className="text-lg leading-relaxed text-[var(--muted-strong)] font-serif">{t.plannedNote}</p>
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted-strong)]">{t.missingLayers}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-[var(--muted-strong)]">
        {country.missingLayers.map((layerId) => (
          <li key={layerId}>{COUNTRY_LAYER_NAMES[layerId][locale]}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-3">
        <a className="hero-button-solid" href={collaborateCountryHref(locale, country)}>
          {t.propose}
        </a>
        <a className="ghost-button" href={geoPath(locale, "/ar")}>
          {DEFAULT_COUNTRY.name[locale]}
        </a>
      </div>
    </section>
  );
}

export function CollaborateCountryNotice({ locale, country }: { locale: Locale; country: Country }) {
  const t = copy[locale];
  const status = country.status === "planned" ? t.plannedCountry : t.activeCountry;
  return (
    <p className="mx-auto max-w-2xl rounded-xl border border-[var(--border-strong)] bg-white/70 px-4 py-3 text-sm text-[var(--ink)]" role="status">
      {t.proposalFor(country.name[locale], country.iso)} {status}
      {country.status === "planned" ? ` ${t.plannedNote}` : null}
    </p>
  );
}
