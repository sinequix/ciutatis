"use client";

// Canonical entity pages for the geo reference layer (Argentina topography):
// country hub, provinces, departamentos/partidos/comunas, municipios and
// localidades. Claimed entities render through RegionPage (tenant data);
// this page covers the unclaimed reference view: breadcrumbs, map with the
// admin boundary, children navigation, and the claim call-to-action.

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronRight, Globe2, MapPin } from "lucide-react";

import { geoPath, routePath, type Locale } from "../../lib/routes";
import { jurisdictionLabel } from "../../lib/geo-labels";
import { fetchGeoByPath, type GeoEntityDetail } from "../../lib/public-search";
import { lookupOsmBoundary } from "../../lib/geo";
import CivicMap from "../components/CivicMap";
import { PlannedCountryNotice } from "../components/CountryCoverage";
import { countryFromPath } from "../../lib/countries";
import GeoChildrenSection from "./GeoChildrenSection";
import MunicipalFinanceSection from "./MunicipalFinanceSection";
import ProvinceRankingSection from "./ProvinceRankingSection";
import { isBuenosAiresProvince } from "./provinceRanking";
import RegionPage from "../region/RegionPage";

const copy = {
  en: {
    home: "Home",
    loading: "Loading civic data...",
    openExplorer: "Open in the civic map",
    claim: "Claim this place",
    claimHint: "This territory hasn't been claimed yet. Be the first to bring it to Ciutatis.",
    unavailableEyebrow: "Argentina",
    unavailableTitle: "Civic map of Argentina",
    unavailableBody:
      "Browse provinces, municipios and localities on the civic map. Search places, open public surfaces, and claim territories that aren't on Ciutatis yet.",
    unavailableRetry: "Try again",
    unavailableStats: "24 provinces · 529 departamentos · 2,082 municipios · 4,037 localities",
  },
  es: {
    home: "Inicio",
    loading: "Cargando datos cívicos...",
    openExplorer: "Abrir en el mapa cívico",
    claim: "Reclamar este lugar",
    claimHint: "Este territorio aún no fue reclamado. Sé el primero en traerlo a Ciutatis.",
    unavailableEyebrow: "Argentina",
    unavailableTitle: "Mapa cívico de Argentina",
    unavailableBody:
      "Explorá provincias, municipios y localidades en el mapa cívico. Buscá lugares, abrí superficies públicas y reclamá territorios que todavía no están en Ciutatis.",
    unavailableRetry: "Reintentar",
    unavailableStats: "24 provincias · 529 departamentos · 2.082 municipios · 4.037 localidades",
  },
};

// Region-path dispatcher: canonical geo entities render here; claimed entities
// and paths outside the geo index fall through to the legacy RegionPage.
export default function GeoRegionRouter({ locale, pathPrefix }: { locale: Locale; pathPrefix: string }) {
  const [state, setState] = useState<"loading" | "geo" | "legacy" | "unavailable">("loading");
  const [detail, setDetail] = useState<GeoEntityDetail | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const planned = countryFromPath(pathPrefix);
    if (planned?.status === "planned") {
      setDetail(null);
      setState("legacy");
      return;
    }

    let cancelled = false;
    setState("loading");
    setDetail(null);

    fetchGeoByPath(pathPrefix).then((d) => {
      if (cancelled) return;
      // Id-based paths resolve to the entity's canonical path (claimed
      // entities live at their tenant path) — redirect instead of rendering
      // a duplicate.
      if (d && d.pathPrefix !== pathPrefix) {
        window.location.replace(`${geoPath(locale, d.pathPrefix)}${window.location.search}`);
        return;
      }
      if (d && !d.claimed) {
        setDetail(d);
        setState("geo");
        return;
      }
      if (d?.claimed) {
        setDetail(d);
        setState("legacy");
        return;
      }
      // No geo payload (API down, empty local DB, or HTML catch-all). Country
      // hub keeps a crawlable static page; other paths use RegionPage.
      setDetail(null);
      setState(pathPrefix === "/ar" ? "unavailable" : "legacy");
    });

    return () => {
      cancelled = true;
    };
  }, [pathPrefix, reloadKey, locale]);

  const plannedCountry = countryFromPath(pathPrefix);
  if (plannedCountry?.status === "planned") {
    return <PlannedCountryNotice locale={locale} country={plannedCountry} />;
  }
  if (state === "loading") {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <p className="text-sm text-[var(--muted-strong)]">{copy[locale].loading}</p>
      </div>
    );
  }
  if (state === "unavailable") {
    return <ArgentinaHubFallback locale={locale} onRetry={() => setReloadKey((n) => n + 1)} />;
  }
  if (state === "geo" && detail) {
    return <GeoEntityPage locale={locale} detail={detail} />;
  }
  return <RegionPage locale={locale} pathPrefix={pathPrefix} geoDetail={detail} />;
}

function ArgentinaHubFallback({ locale, onRetry }: { locale: Locale; onRetry: () => void }) {
  const t = copy[locale];
  return (
    <section className="mx-auto flex max-w-3xl flex-col items-center space-y-8 text-center">
      <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-white/50 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--muted-strong)] backdrop-blur-md">
        <MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />
        {t.unavailableEyebrow}
      </div>
      <h1 className="text-4xl font-normal leading-tight text-[var(--ink)] sm:text-5xl md:text-6xl font-serif">
        {t.unavailableTitle}
      </h1>
      <p className="max-w-2xl text-lg leading-relaxed text-[var(--muted-strong)] font-serif">{t.unavailableBody}</p>
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">{t.unavailableStats}</p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <a className="hero-button-solid" href={routePath(locale, "explore")}>
          <Globe2 className="h-4 w-4" />
          {t.openExplorer}
          <ArrowRight className="h-4 w-4" />
        </a>
        <button type="button" className="ghost-button" onClick={onRetry}>
          {t.unavailableRetry}
        </button>
      </div>
      <CivicMap className="h-[360px] w-full" center={[-38.4161, -63.6167]} zoom={4} markers={[]} boundary={null} />
    </section>
  );
}

function GeoEntityPage({ locale, detail }: { locale: Locale; detail: GeoEntityDetail }) {
  const t = copy[locale];
  const [boundary, setBoundary] = useState<unknown | null>(null);

  useEffect(() => {
    let cancelled = false;
    setBoundary(null);
    if (detail.osmType && detail.osmId) {
      lookupOsmBoundary(detail.osmType, detail.osmId).then((lookup) => {
        if (!cancelled) setBoundary(lookup?.geojson ?? null);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [detail.osmType, detail.osmId]);

  const subtitle = useMemo(
    () => [...detail.parents.map((p) => p.name)].reverse().join(" · "),
    [detail.parents],
  );
  const markers = useMemo(
    () =>
      detail.lat != null && detail.lon != null
        ? [{ id: `geo:${detail.id}`, kind: "osm" as const, name: detail.name, lat: detail.lat, lon: detail.lon }]
        : [],
    [detail],
  );
  const center = useMemo<[number, number] | undefined>(
    () => (detail.lat != null && detail.lon != null ? [detail.lat, detail.lon] : undefined),
    [detail],
  );

  return (
    <div className="space-y-16">
      {/* Breadcrumb: every parent links to its canonical entity page. */}
      <nav aria-label={locale === "es" ? "Migas de pan" : "Breadcrumb"} className="flex flex-wrap items-center gap-2 text-sm">
        <a href={routePath(locale, "home")} className="flex items-center gap-1 text-[var(--muted-strong)] transition-colors hover:text-[var(--ink)]">
          <ArrowLeft className="h-3.5 w-3.5" />
          {t.home}
        </a>
        {detail.parents.map((parent) => (
          <div key={parent.id} className="flex items-center gap-2">
            <ChevronRight className="h-3.5 w-3.5 text-[var(--muted)]" />
            <a href={geoPath(locale, parent.pathPrefix)} className="text-[var(--muted-strong)] transition-colors hover:text-[var(--ink)] hover:underline">
              {parent.name}
            </a>
          </div>
        ))}
        <div className="flex items-center gap-2">
          <ChevronRight className="h-3.5 w-3.5 text-[var(--muted)]" />
          <span aria-current="page" className="font-semibold text-[var(--ink)]">{detail.name}</span>
        </div>
      </nav>

      <section className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_1.2fr] lg:items-start">
        <div className="space-y-8">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-strong)] bg-white/50 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-[var(--muted-strong)] backdrop-blur-md">
              <MapPin className="h-3.5 w-3.5 text-[var(--accent)]" />
              {jurisdictionLabel(locale, detail.jurisdictionType)}
            </div>
            <h1 className="mt-6 text-4xl font-normal leading-tight text-[var(--ink)] sm:text-5xl md:text-6xl font-serif">
              {detail.name}
            </h1>
            {subtitle ? (
              <p className="mt-4 max-w-xl text-lg leading-relaxed text-[var(--muted-strong)] font-serif">{subtitle}</p>
            ) : null}
          </div>

          {detail.level !== "pais" ? (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6">
              <p className="text-sm text-[var(--muted-strong)]">{t.claimHint}</p>
              <div className="mt-4 flex flex-wrap gap-3">
                <a href={`https://admin.ciutatis.com/admin/auth?claim=${encodeURIComponent(detail.pathPrefix)}`} className="hero-button-solid">
                  {t.claim}
                  <ArrowRight className="h-4 w-4" />
                </a>
                <a href={`${routePath(locale, "explore")}?q=${encodeURIComponent(detail.name)}`} className="ghost-button">
                  <Globe2 className="h-4 w-4" />
                  {t.openExplorer}
                </a>
              </div>
            </div>
          ) : (
            <a href={`${routePath(locale, "explore")}`} className="ghost-button inline-flex">
              <Globe2 className="h-4 w-4" />
              {t.openExplorer}
            </a>
          )}
        </div>

        <CivicMap
          locale={locale}
          className={isBuenosAiresProvince(detail) ? "h-[560px]" : "h-[400px]"}
          center={center}
          zoom={detail.level === "pais" ? 4 : detail.level === "provincia" ? 6 : 10}
          markers={markers}
          boundary={boundary}
          choropleth={isBuenosAiresProvince(detail)}
        />
      </section>

      {detail.level === "municipio" ? <MunicipalFinanceSection locale={locale} geoId={detail.id} /> : null}

      {isBuenosAiresProvince(detail) ? <ProvinceRankingSection locale={locale} /> : null}

      <GeoChildrenSection locale={locale} geoId={detail.id} childCount={detail.childCount} />
    </div>
  );
}
