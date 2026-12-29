"use client";

// Instant civic search bar and facet chips shared by the explorer and the
// territory children grid. Counts come from civicSearchFacets so a chip
// always shows how many rows remain if the reader picks that facet.

import { Search } from "lucide-react";

import { jurisdictionLabel } from "../../lib/geo-labels";
import type { Locale } from "../../lib/routes";
import {
  CIVIC_JURISDICTION_FILTERS,
  type CivicFiscalFilter,
  type CivicJurisdictionFilter,
  type CivicSearchFacets,
} from "../../lib/public-search";

const copy = {
  en: {
    search: "Filter by name",
    searchPlaceholder: "Search without accents, e.g. Bahia",
    type: "Jurisdiction type",
    fiscal: "Fiscal coverage",
    all: "All",
    withFiscal: "With fiscal data",
    withoutFiscal: "Without fiscal data",
    clear: "Clear filters",
    results: (matched: number, total: number) => `${matched} of ${total}`,
  },
  es: {
    search: "Filtrar por nombre",
    searchPlaceholder: "Buscá sin tildes, p. ej. Bahia",
    type: "Tipo de jurisdicción",
    fiscal: "Cobertura fiscal",
    all: "Todas",
    withFiscal: "Con datos fiscales",
    withoutFiscal: "Sin datos fiscales",
    clear: "Limpiar filtros",
    results: (matched: number, total: number) => `${matched} de ${total}`,
  },
};

function chipClass(active: boolean): string {
  return active
    ? "rounded-full border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-1 text-xs font-semibold text-[var(--ink)]"
    : "rounded-full border border-[var(--border)] bg-[var(--panel)] px-3 py-1 text-xs font-medium text-[var(--muted-strong)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink)]";
}

export default function CivicSearchFilters({
  locale,
  query,
  onQueryChange,
  jurisdiction,
  onJurisdictionChange,
  fiscal,
  onFiscalChange,
  facets,
  onClear,
  searchId,
  showSearch = true,
  active,
}: {
  locale: Locale;
  query: string;
  onQueryChange: (value: string) => void;
  jurisdiction: CivicJurisdictionFilter;
  onJurisdictionChange: (value: CivicJurisdictionFilter) => void;
  fiscal: CivicFiscalFilter;
  onFiscalChange: (value: CivicFiscalFilter) => void;
  facets: CivicSearchFacets;
  onClear: () => void;
  searchId: string;
  showSearch?: boolean;
  active: boolean;
}) {
  const t = copy[locale];
  const typeChips = CIVIC_JURISDICTION_FILTERS.filter(
    (value) => value === "all" || value === jurisdiction || facets.jurisdiction[value] > 0,
  );

  return (
    <div className="space-y-4">
      {showSearch ? (
        <div>
          <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--accent)]" htmlFor={searchId}>
            {t.search}
          </label>
          <div className="relative mt-3">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden="true" />
            <input
              id={searchId}
              className="w-full rounded border border-[var(--border-strong)] bg-white py-3 pl-11 pr-4 text-base transition focus:border-[var(--accent)]"
              placeholder={t.searchPlaceholder}
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
            />
          </div>
        </div>
      ) : null}

      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--muted)]" id={`${searchId}-type`}>
          {t.type}
        </p>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-labelledby={`${searchId}-type`}>
          {typeChips.map((value) => {
            const label = value === "all" ? t.all : jurisdictionLabel(locale, value);
            return (
              <button
                key={value}
                type="button"
                className={chipClass(jurisdiction === value)}
                aria-pressed={jurisdiction === value}
                onClick={() => onJurisdictionChange(value)}
              >
                {label} ({facets.jurisdiction[value]})
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--muted)]" id={`${searchId}-fiscal`}>
          {t.fiscal}
        </p>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-labelledby={`${searchId}-fiscal`}>
          <button
            type="button"
            className={chipClass(fiscal === "all")}
            aria-pressed={fiscal === "all"}
            onClick={() => onFiscalChange("all")}
          >
            {t.all} ({facets.fiscal.all})
          </button>
          <button
            type="button"
            className={chipClass(fiscal === "with_fiscal_data")}
            aria-pressed={fiscal === "with_fiscal_data"}
            onClick={() => onFiscalChange("with_fiscal_data")}
          >
            {t.withFiscal} ({facets.fiscal.with_fiscal_data})
          </button>
          <button
            type="button"
            className={chipClass(fiscal === "without_fiscal_data")}
            aria-pressed={fiscal === "without_fiscal_data"}
            onClick={() => onFiscalChange("without_fiscal_data")}
          >
            {t.withoutFiscal} ({facets.fiscal.without_fiscal_data})
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[var(--muted-strong)]">{t.results(facets.matched, facets.total)}</p>
        {active ? (
          <button type="button" className="ghost-button" onClick={onClear}>
            {t.clear}
          </button>
        ) : null}
      </div>
    </div>
  );
}
