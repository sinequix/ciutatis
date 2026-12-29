"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  ChevronRight,
  Globe2,
  Landmark,
  MapPin,
  Search,
} from "lucide-react";
import {
  DEFAULT_CIVIC_SEARCH_FILTERS,
  civicSearchFacetsFromRegionResults,
  createPlaceFromOsm,
  fetchGeoByPath,
  fetchPublishedFiscalGeoIds,
  filterRegionSearchResults,
  hasActiveCivicFilters,
  placeHref,
  searchExplorer,
  type CivicFiscalFilter,
  type CivicJurisdictionFilter,
  type ExplorerResults,
  type NominatimResult,
  type RegionSearchResult,
} from "../../lib/public-search";
import CivicSearchFilters from "../geo/CivicSearchFilters";
import { lookupOsmBoundary, markersFromRegionResults, regionResultMarkerId } from "../../lib/geo";
import CivicMap from "../components/CivicMap";
import { CountryCoveragePanel } from "../components/CountryCoverage";
import { jurisdictionLabel } from "../../lib/geo-labels";
import { geoPath, portalPath, type Locale } from "../../lib/routes";
import { copy } from "./copy";
import { Hero } from "./shared";

function resultName(result: RegionSearchResult): string {
  if (result.kind === "place") return result.place.name;
  if (result.kind === "geo") return result.entity.name;
  return result.result.display_name.split(",")[0]?.trim() ?? result.result.display_name;
}

export default function ExploreView({ locale }: { locale: Locale }) {
  const t = copy[locale].explore;
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ExplorerResults>({ institutions: [], places: [] });
  const [jurisdiction, setJurisdiction] = useState<CivicJurisdictionFilter>("all");
  const [fiscal, setFiscal] = useState<CivicFiscalFilter>("all");
  const [fiscalIds, setFiscalIds] = useState<ReadonlySet<string>>(new Set());
  const [fiscalReady, setFiscalReady] = useState(false);
  const [fiscalError, setFiscalError] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [boundary, setBoundary] = useState<unknown | null>(null);
  const [creatingKey, setCreatingKey] = useState<string | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  // When set, the next search result auto-selects its best match — used when
  // arriving via ?q= (breadcrumbs, shared links) so the boundary draws
  // without an extra click. Typing never sets it.
  const autoSelectRef = useRef(false);

  // Shareable searches: seed the query from /explore?q=... on mount, and keep
  // the URL in sync as the query changes (replaceState — no history spam).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) {
      autoSelectRef.current = true;
      setQuery(q);
    }
  }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (query.trim()) url.searchParams.set("q", query.trim());
    else url.searchParams.delete("q");
    window.history.replaceState(null, "", url);
  }, [query]);

  // Debounced search; an empty query loads the default Ciutatis listing.
  useEffect(() => {
    let cancelled = false;
    const timeout = window.setTimeout(async () => {
      setLoading(true);
      try {
        const next = await searchExplorer(query);
        if (!cancelled) {
          setResults(next);
          const autoSelect = autoSelectRef.current;
          autoSelectRef.current = false;
          if (autoSelect && next.places.length > 0) {
            // Rank: Ciutatis places beat raw OSM rows (they carry the "open
            // place" affordance), exact name match beats containment
            // ("Provincia de Buenos Aires" → OSM's "Buenos Aires").
            const normalized = query.trim().toLowerCase();
            const exact = (r: RegionSearchResult) => resultName(r).toLowerCase() === normalized;
            const contains = (r: RegionSearchResult) => {
              const name = resultName(r).toLowerCase();
              return normalized.includes(name) || name.includes(normalized);
            };
            const best =
              next.places.find((r) => r.kind === "place" && exact(r)) ??
              next.places.find((r) => r.kind === "place" && contains(r)) ??
              next.places.find(exact) ??
              next.places.find(contains) ??
              next.places[0];
            void selectPlaceResult(best);
          } else {
            setSelectedId(null);
            selectedIdRef.current = null;
            setBoundary(null);
          }
        }
      } catch {
        if (!cancelled) setResults({ institutions: [], places: [] });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [query]);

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

  // The explorer query already ran on the server (accent-insensitive). Client
  // filters only narrow those hits by jurisdiction type and fiscal coverage.
  const civicFilters = useMemo(
    () => ({ query: "", jurisdiction, fiscal: fiscalReady && !fiscalError ? fiscal : "all" }),
    [jurisdiction, fiscal, fiscalReady, fiscalError],
  );
  const filteredPlaces = useMemo(
    () => filterRegionSearchResults(results.places, civicFilters, fiscalIds),
    [results.places, civicFilters, fiscalIds],
  );
  const facets = useMemo(
    () => civicSearchFacetsFromRegionResults(results.places, civicFilters, fiscalIds),
    [results.places, civicFilters, fiscalIds],
  );
  const filtersActive = hasActiveCivicFilters({ query: "", jurisdiction, fiscal });
  const visibleInstitutions = jurisdiction === "all" && fiscal === "all" ? results.institutions : [];

  const markers = useMemo(() => markersFromRegionResults(filteredPlaces), [filteredPlaces]);

  const selectedResult = useMemo(
    () => filteredPlaces.find((r) => regionResultMarkerId(r) === selectedId) ?? null,
    [filteredPlaces, selectedId]
  );

  useEffect(() => {
    if (!selectedId) return;
    if (filteredPlaces.some((result) => regionResultMarkerId(result) === selectedId)) return;
    setSelectedId(null);
    selectedIdRef.current = null;
    setBoundary(null);
  }, [filteredPlaces, selectedId]);

  // Parent admin entities of the selected result, outermost first. Each is a
  // breadcrumb that re-queries the explorer and auto-selects the parent, so
  // users can walk up the hierarchy (city → province → country) on the map.
  const parentTrail = useMemo(() => {
    if (!selectedResult) return [];
    if (selectedResult.kind === "place") {
      const p = selectedResult.place;
      return [p.countryName ?? p.countryCode.toUpperCase(), p.parentSubdivisionName].filter(
        (v): v is string => Boolean(v)
      );
    }
    if (selectedResult.kind === "geo") {
      const e = selectedResult.entity;
      const own = e.name.toLowerCase();
      const chain: (string | null)[] = e.level === "provincia" ? ["Argentina"] : ["Argentina", e.provinceName];
      if (e.parentName && e.parentName !== e.provinceName) chain.push(e.parentName);
      return chain.filter((v): v is string => Boolean(v) && v!.toLowerCase() !== own);
    }
    const addr = selectedResult.result.address;
    const own = resultName(selectedResult).toLowerCase();
    return [addr?.country, addr?.state, addr?.state_district ?? addr?.county].filter(
      (v): v is string => Boolean(v) && v!.toLowerCase() !== own
    );
  }, [selectedResult]);

  function goToParent(name: string) {
    autoSelectRef.current = true;
    setQuery(name);
  }

  async function selectPlaceResult(result: RegionSearchResult) {
    const id = regionResultMarkerId(result);
    setSelectedId(id);
    selectedIdRef.current = id;
    let osm: { type: string; id: string | number } | null = null;
    if (result.kind === "nominatim") {
      osm = { type: result.result.osm_type, id: result.result.osm_id };
    } else if (result.kind === "place") {
      osm = result.place.osmType && result.place.osmId ? { type: result.place.osmType, id: result.place.osmId } : null;
    } else if (result.entity.osmType && result.entity.osmId) {
      osm = { type: result.entity.osmType, id: result.entity.osmId };
    } else {
      // Geo entity without an OSM anchor yet: the detail endpoint backfills it
      // server-side (one cached Nominatim search) and returns the ids.
      const detail = await fetchGeoByPath(result.entity.pathPrefix);
      if (selectedIdRef.current !== id) return;
      osm = detail?.osmType && detail?.osmId ? { type: detail.osmType, id: detail.osmId } : null;
    }
    if (!osm) {
      setBoundary(null);
      return;
    }
    const lookup = await lookupOsmBoundary(osm.type, osm.id);
    // Ignore stale lookups if the selection moved on.
    if (selectedIdRef.current === id) setBoundary(lookup?.geojson ?? null);
  }

  function selectByMarkerId(id: string) {
    const result = filteredPlaces.find((r) => regionResultMarkerId(r) === id);
    if (result) void selectPlaceResult(result);
  }

  // Keyboard navigation from the search input: ↑/↓ walk the place results
  // (the map follows), Enter opens the selected Ciutatis place.
  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (filteredPlaces.length === 0) return;
      const ids = filteredPlaces.map(regionResultMarkerId);
      const currentIndex = selectedId ? ids.indexOf(selectedId) : -1;
      const delta = event.key === "ArrowDown" ? 1 : -1;
      const nextIndex = Math.min(Math.max(currentIndex + delta, 0), ids.length - 1);
      void selectPlaceResult(filteredPlaces[nextIndex]);
    } else if (event.key === "Enter") {
      const selected = filteredPlaces.find((r) => regionResultMarkerId(r) === selectedId);
      if (selected?.kind === "place") window.location.href = placeHref(locale, selected.place);
      else if (selected?.kind === "geo") window.location.href = geoPath(locale, selected.entity.pathPrefix);
    }
  }

  async function claimPlace(result: NominatimResult) {
    const key = `${result.osm_type}-${result.osm_id}`;
    setCreatingKey(key);
    setClaimError(null);
    const outcome = await createPlaceFromOsm(result);
    setCreatingKey(null);
    if (outcome.ok) {
      window.location.href = placeHref(locale, outcome.place);
      return;
    }
    setClaimError(outcome.error);
  }

  const hasResults = filteredPlaces.length > 0 || visibleInstitutions.length > 0;

  function clearExploreFilters() {
    setJurisdiction(DEFAULT_CIVIC_SEARCH_FILTERS.jurisdiction);
    setFiscal(DEFAULT_CIVIC_SEARCH_FILTERS.fiscal);
  }

  return (
    <section className="space-y-12">
      <Hero eyebrow={t.eyebrow} title={t.title} subtitle={t.subtitle} icon={<MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />} />
      <CountryCoveragePanel locale={locale} />
      {/* Mobile flow: search → map → results. On lg the map moves to a sticky
          right column spanning both left-column cards. Base grid-cols-1 keeps
          the implicit column from stretching to intrinsic content width. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start">
        <div className="rounded-2xl border border-[var(--border)] bg-white/80 p-5 shadow-sm sm:p-6 lg:col-start-1 lg:row-start-1">
          <label className="text-xs font-semibold uppercase tracking-[0.2em] text-[var(--accent)]" htmlFor="explore-search">
            {t.searchLabel}
          </label>
          <div className="relative mt-4">
            <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
            <input
              id="explore-search"
              className="w-full rounded border border-[var(--border-strong)] bg-white py-3 pl-11 pr-4 text-base transition focus:border-[var(--accent)]"
              placeholder={t.searchPlaceholder}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleSearchKeyDown}
            />
          </div>
          {loading ? <p className="mt-4 text-sm text-[var(--muted-strong)]">{t.loading}</p> : null}
          {fiscalError ? <p className="mt-4 text-sm text-[var(--muted-strong)]">{t.fiscalError}</p> : null}
          <div className="mt-5">
            <CivicSearchFilters
              locale={locale}
              query={query}
              onQueryChange={setQuery}
              jurisdiction={jurisdiction}
              onJurisdictionChange={setJurisdiction}
              fiscal={fiscal}
              onFiscalChange={setFiscal}
              facets={facets}
              onClear={clearExploreFilters}
              searchId="explore-filter-search"
              showSearch={false}
              active={filtersActive}
            />
          </div>
        </div>

        <div className="min-w-0 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-6">
          {selectedResult && parentTrail.length > 0 ? (
            <nav aria-label={locale === "es" ? "Migas de pan" : "Breadcrumb"} className="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
              {parentTrail.map((name) => (
                <span key={name} className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => goToParent(name)}
                    className="rounded-full border border-[var(--border)] bg-[var(--panel)] px-3 py-1 font-medium text-[var(--muted-strong)] transition hover:border-[var(--border-strong)] hover:text-[var(--ink)]"
                  >
                    {name}
                  </button>
                  <ChevronRight className="h-3 w-3 text-[var(--muted)]" />
                </span>
              ))}
              <span className="rounded-full border border-[var(--accent)] bg-[var(--accent-soft)]/60 px-3 py-1 font-semibold text-[var(--ink)]">
                {resultName(selectedResult)}
              </span>
            </nav>
          ) : null}
          <CivicMap locale={locale} className="h-[45vh] min-h-[340px] lg:h-[640px]" markers={markers} boundary={boundary} selectedId={selectedId} onSelect={selectByMarkerId} />
          <p className="mt-3 text-center text-xs text-[var(--muted-strong)]">{t.mapHint}</p>
        </div>

        {hasResults || claimError || !loading ? (
        <div className="rounded-2xl border border-[var(--border)] bg-white/80 p-5 shadow-sm sm:p-6 lg:col-start-1 lg:row-start-2">
          {!loading && !hasResults ? (
            <p className="text-sm text-[var(--muted-strong)]">
              {fiscal === "with_fiscal_data" ? t.emptyFiscal : filtersActive ? t.emptyFiltered : t.empty}
            </p>
          ) : null}
          {filtersActive && results.institutions.length > 0 ? (
            <p className="mt-3 text-sm text-[var(--muted-strong)]">{t.institutionsHidden}</p>
          ) : null}
          {claimError ? (
            <p className="flex items-center gap-2 text-sm text-[var(--red)]">
              <AlertCircle className="h-4 w-4" />
              {claimError}
            </p>
          ) : null}

          {filteredPlaces.length > 0 ? (
            <div className="mt-6 first:mt-0">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
                <MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />
                {t.placesGroup}
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2">
                {filteredPlaces.map((result) => {
                  const id = regionResultMarkerId(result);
                  const selected = id === selectedId;
                  const name = resultName(result);
                  const inCiutatis = result.kind === "place" || (result.kind === "geo" && result.entity.claimed);
                  const subtitle =
                    result.kind === "place"
                      ? [result.place.jurisdictionLabel, result.place.parentSubdivisionName, result.place.countryName ?? result.place.countryCode.toUpperCase()].filter(Boolean).join(" · ")
                      : result.kind === "geo"
                        ? [...new Set([result.entity.parentName, result.entity.provinceName, "Argentina"].filter((v) => v && v !== result.entity.name))].join(" · ")
                        : result.result.display_name;
                  const badge =
                    result.kind === "geo" && !result.entity.claimed
                      ? jurisdictionLabel(locale, result.entity.jurisdictionType)
                      : inCiutatis
                        ? t.inCiutatis
                        : t.notInCiutatis;
                  const openHref =
                    result.kind === "place" ? placeHref(locale, result.place) : result.kind === "geo" ? geoPath(locale, result.entity.pathPrefix) : null;
                  const creating = result.kind === "nominatim" && creatingKey === `${result.result.osm_type}-${result.result.osm_id}`;
                  return (
                    <div
                      key={id}
                      className={`rounded-xl border p-3 transition ${selected ? "border-[var(--accent)] bg-[var(--accent-soft)]/40" : "border-[var(--border)] bg-[var(--panel)] hover:-translate-y-0.5 hover:shadow-sm"}`}
                    >
                      <button type="button" className="w-full text-left" onClick={() => void selectPlaceResult(result)}>
                        <span className="flex items-center gap-2">
                          {inCiutatis ? <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" /> : <Globe2 className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />}
                          <span className="min-w-0 truncate font-medium text-[var(--ink)]">{name}</span>
                          <span
                            className={`ml-auto shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] ${inCiutatis ? "bg-[var(--accent-soft)] text-[var(--accent)]" : "border border-[var(--border-strong)] bg-white text-[var(--muted-strong)]"}`}
                          >
                            {badge}
                          </span>
                        </span>
                        <span className="mt-1 block truncate text-xs text-[var(--muted-strong)]">{subtitle}</span>
                      </button>
                      {selected ? (
                        <div className="mt-2 flex items-center justify-end gap-3 border-t border-[var(--border)] pt-2">
                          {openHref ? (
                            <a href={openHref} className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--accent)]">
                              {t.openPlace}
                              <ArrowRight className="h-3.5 w-3.5" />
                            </a>
                          ) : result.kind === "nominatim" ? (
                            <button
                              type="button"
                              onClick={() => void claimPlace(result.result)}
                              disabled={creating}
                              className="inline-flex items-center gap-1.5 rounded bg-[var(--ink)] px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-white transition hover:opacity-90 disabled:opacity-50"
                            >
                              <MapPin className="h-3.5 w-3.5" />
                              {creating ? t.creating : t.claim}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {visibleInstitutions.length > 0 ? (
            <div className="mt-6 first:mt-0">
              <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
                <Landmark className="h-3.5 w-3.5 text-[var(--accent)]" />
                {t.institutionsGroup}
              </p>
              <div className="mt-3 grid grid-cols-1 gap-2">
                {visibleInstitutions.map((institution) => (
                  <a
                    key={institution.id}
                    href={portalPath(locale, institution.slug)}
                    className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3 transition hover:-translate-y-0.5 hover:shadow-sm"
                  >
                    <span className="flex items-center gap-2">
                      <Landmark className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                      <span className="min-w-0 truncate font-medium text-[var(--ink)]">{institution.name}</span>
                      <span className="ml-auto shrink-0 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">{institution.issuePrefix}</span>
                    </span>
                    {institution.description ? (
                      <span className="mt-1 block truncate text-xs text-[var(--muted-strong)]">{institution.description}</span>
                    ) : null}
                  </a>
                ))}
              </div>
            </div>
          ) : null}
        </div>
        ) : null}
      </div>
    </section>
  );
}
