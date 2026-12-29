"use client";

// Child-entity navigation grid shared by the geo entity pages and the claimed
// place pages (RegionPage): everything territorially inside an entity, with
// claimed members badged, instant name search, and jurisdiction / fiscal chips.

import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Layers } from "lucide-react";

import { geoPath, type Locale } from "../../lib/routes";
import { jurisdictionLabel } from "../../lib/geo-labels";
import {
  DEFAULT_CIVIC_SEARCH_FILTERS,
  civicSearchFacets,
  civicSearchableFromGeo,
  fetchAllGeoChildren,
  fetchPublishedFiscalGeoIds,
  filterCivicItems,
  hasActiveCivicFilters,
  type CivicFiscalFilter,
  type CivicJurisdictionFilter,
  type GeoEntity,
} from "../../lib/public-search";
import CivicSearchFilters from "./CivicSearchFilters";

const copy = {
  en: {
    title: "Inside this territory",
    inCiutatis: "In Ciutatis",
    entities: "entities",
    empty: "No territory matches these filters. Clear the filters or try another name.",
    emptyFiscal: "None of these territories have published fiscal data. Try another type, or clear the filters.",
    incomplete: "Some territories could not be loaded. The counts below cover only the rows that arrived.",
    fiscalError: "Published fiscal coverage could not be loaded. Type filters still work.",
  },
  es: {
    title: "Dentro de este territorio",
    inCiutatis: "En Ciutatis",
    entities: "entidades",
    empty: "Ningún territorio coincide con estos filtros. Limpiá los filtros o probá otro nombre.",
    emptyFiscal: "Ninguno de estos territorios tiene datos fiscales publicados. Probá otro tipo o limpiá los filtros.",
    incomplete: "No se pudieron cargar todos los territorios. Los conteos de abajo cubren solo las filas que llegaron.",
    fiscalError: "No se pudo cargar la cobertura fiscal publicada. Los filtros de tipo siguen funcionando.",
  },
};

export default function GeoChildrenSection({
  locale,
  geoId,
  childCount,
}: {
  locale: Locale;
  geoId: string;
  childCount: number;
}) {
  const t = copy[locale];
  const [children, setChildren] = useState<GeoEntity[]>([]);
  const [complete, setComplete] = useState(true);
  const [fiscalIds, setFiscalIds] = useState<ReadonlySet<string>>(new Set());
  const [fiscalReady, setFiscalReady] = useState(false);
  const [fiscalError, setFiscalError] = useState(false);
  const [query, setQuery] = useState("");
  const [jurisdiction, setJurisdiction] = useState<CivicJurisdictionFilter>("all");
  const [fiscal, setFiscal] = useState<CivicFiscalFilter>("all");

  useEffect(() => {
    let cancelled = false;
    setChildren([]);
    setComplete(true);
    setQuery("");
    setJurisdiction("all");
    setFiscal("all");
    if (childCount > 0) {
      void fetchAllGeoChildren(geoId).then((page) => {
        if (cancelled) return;
        setChildren(page.items);
        setComplete(page.complete);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [geoId, childCount]);

  useEffect(() => {
    let cancelled = false;
    void fetchPublishedFiscalGeoIds()
      .then((ids) => {
        if (cancelled) return;
        setFiscalIds(ids);
        setFiscalReady(true);
        setFiscalError(false);
      })
      .catch(() => {
        if (cancelled) return;
        setFiscalIds(new Set());
        setFiscalReady(true);
        setFiscalError(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const searchable = useMemo(() => children.map(civicSearchableFromGeo), [children]);
  const filters = useMemo(
    () => ({ query, jurisdiction, fiscal: fiscalReady && !fiscalError ? fiscal : "all" }),
    [query, jurisdiction, fiscal, fiscalReady, fiscalError],
  );
  const facets = useMemo(() => civicSearchFacets(searchable, filters, fiscalIds), [searchable, filters, fiscalIds]);
  const visible = useMemo(
    () =>
      filterCivicItems(children, filters, fiscalIds, (child) => civicSearchableFromGeo(child)),
    [children, filters, fiscalIds],
  );
  const active = hasActiveCivicFilters({ query, jurisdiction, fiscal });

  function clearFilters() {
    setQuery(DEFAULT_CIVIC_SEARCH_FILTERS.query);
    setJurisdiction(DEFAULT_CIVIC_SEARCH_FILTERS.jurisdiction);
    setFiscal(DEFAULT_CIVIC_SEARCH_FILTERS.fiscal);
  }

  if (childCount === 0) return null;
  if (children.length === 0) return null;

  return (
    <section className="rounded-2xl border border-[var(--border)] bg-white/80 p-6 shadow-sm sm:p-8">
      <div className="mb-6 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--accent)]">
        <Layers className="h-3.5 w-3.5" aria-hidden="true" />
        {t.title}
        <span className="text-[var(--muted)]">
          — {visible.length} {t.entities}
        </span>
      </div>
      <div className="mb-6">
        <CivicSearchFilters
          locale={locale}
          query={query}
          onQueryChange={setQuery}
          jurisdiction={jurisdiction}
          onJurisdictionChange={setJurisdiction}
          fiscal={fiscal}
          onFiscalChange={setFiscal}
          facets={facets}
          onClear={clearFilters}
          searchId={`geo-children-search-${geoId}`}
          active={active}
        />
      </div>
      {!complete ? <p className="mb-4 text-sm text-[var(--muted-strong)]">{t.incomplete}</p> : null}
      {fiscalError ? <p className="mb-4 text-sm text-[var(--muted-strong)]">{t.fiscalError}</p> : null}
      {visible.length === 0 ? (
        <p className="text-sm text-[var(--muted-strong)]">{fiscal === "with_fiscal_data" ? t.emptyFiscal : t.empty}</p>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((child) => (
            <a
              key={child.id}
              href={geoPath(locale, child.pathPrefix)}
              className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3 transition hover:-translate-y-0.5 hover:border-[var(--accent)] hover:shadow-sm"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-[var(--ink)]">{child.name}</span>
                <span className="block truncate text-xs text-[var(--muted-strong)]">
                  {jurisdictionLabel(locale, child.jurisdictionType)}
                </span>
              </span>
              {child.claimed ? (
                <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--accent)]">
                  {t.inCiutatis}
                </span>
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
              )}
            </a>
          ))}
        </div>
      )}
    </section>
  );
}
