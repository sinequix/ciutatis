"use client";

// Interactive civic map built on Leaflet + OpenStreetMap raster tiles.
// Leaflet is loaded inside an effect (never during SSR/SSG), so this component
// is safe to render from prerendered pages. Reused by the /explore page and
// the region pages; styled with the public site's design tokens.
// When `choropleth` is set, the 135 PBA partidos are filled by a fiscal indicator.

import { useEffect, useMemo, useRef, useState } from "react";
import type { Map as LeafletMap, LayerGroup, GeoJSON as LeafletGeoJSON, Path } from "leaflet";
import "leaflet/dist/leaflet.css";
import type { CivicMapMarker } from "../../lib/geo";
import { geoPath, DEFAULT_LOCALE, type Locale } from "../../lib/routes";
import {
  CENSUS_2022_PATH,
  CHOROPLETH_INDICATORS,
  MUNICIPIO_INDEX_PATH,
  PBA_PARTIDOS_GEOJSON_PATH,
  buildChoroplethScale,
  choroplethAriaLabel,
  choroplethRowsFromIndex,
  choroplethTooltipHtml,
  classRangeLabel,
  colorForValue,
  indicatorLabel,
  indicatorValue,
  isChoroplethIndicator,
  legendCaption,
  missingValueLabel,
  rankChoroplethRows,
  type Census2022File,
  type ChoroplethIndicator,
  type ChoroplethRow,
  type ChoroplethScale,
  type MunicipioIndexLike,
} from "../../lib/choropleth";

type CivicMapProps = {
  center?: [number, number];
  zoom?: number;
  markers?: CivicMapMarker[];
  // GeoJSON geometry (e.g. Nominatim polygon_geojson) drawn as the admin boundary.
  boundary?: unknown | null;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  className?: string;
  /** The language of the map's own label. Spanish, as the site, when the page does not say. */
  locale?: Locale;
  /** Fill the 135 Buenos Aires partidos by a fiscal indicator. */
  choropleth?: boolean;
};

const MAP_LABEL: Record<Locale, string> = { es: "Mapa cívico", en: "Civic map" };
const CHOROPLETH_COPY = {
  es: {
    indicator: "Indicador",
    legend: "Leyenda",
    min: "Mín.",
    median: "Mediana",
    max: "Máx.",
    loading: "Cargando indicadores de los municipios…",
    unavailable: "No se pudieron cargar los indicadores fiscales.",
    censusNote: "Los valores per cápita usan la población del Censo 2022.",
  },
  en: {
    indicator: "Indicator",
    legend: "Legend",
    min: "Min.",
    median: "Median",
    max: "Max.",
    loading: "Loading municipio indicators…",
    unavailable: "Fiscal indicators could not be loaded.",
    censusNote: "Per-capita values use the 2022 census population.",
  },
} as const;

const DEFAULT_CENTER: [number, number] = [-37.32, -59.13]; // Tandil — first claimed Ciutatis
const DEFAULT_ZOOM = 11;

function markerHtml(kind: CivicMapMarker["kind"], selected: boolean): string {
  const size = selected ? 18 : 12;
  const ring = selected ? "box-shadow: 0 0 0 6px rgba(196,169,98,0.25);" : "";
  if (kind === "place") {
    return `<span style="display:block;width:${size}px;height:${size}px;border-radius:9999px;background:var(--accent);border:2px solid #fff;${ring}"></span>`;
  }
  return `<span style="display:block;width:${size}px;height:${size}px;border-radius:9999px;background:#fff;border:2px dashed var(--muted);${ring}"></span>`;
}

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url, { headers: { Accept: "application/json" } });
    if (!response.ok) return null;
    if (!(response.headers.get("content-type") ?? "").includes("json") && !url.endsWith(".geojson")) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export default function CivicMap({
  center,
  zoom = DEFAULT_ZOOM,
  markers = [],
  boundary = null,
  selectedId = null,
  onSelect,
  className,
  locale = DEFAULT_LOCALE,
  choropleth = false,
}: CivicMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const markersLayerRef = useRef<LayerGroup | null>(null);
  const boundaryLayerRef = useRef<LeafletGeoJSON | null>(null);
  const choroplethLayerRef = useRef<LeafletGeoJSON | null>(null);
  const choroplethFittedRef = useRef(false);
  const leafletRef = useRef<typeof import("leaflet") | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const [indicator, setIndicator] = useState<ChoroplethIndicator>("autonomy");
  const [index, setIndex] = useState<MunicipioIndexLike | null>(null);
  const [census, setCensus] = useState<Census2022File | null>(null);
  const [partidos, setPartidos] = useState<unknown | null>(null);
  const [choroplethState, setChoroplethState] = useState<"idle" | "loading" | "ready" | "error">(choropleth ? "loading" : "idle");

  const rankedRows = useMemo(() => {
    if (!index) return [] as ChoroplethRow[];
    return rankChoroplethRows(choroplethRowsFromIndex(index, census), indicator);
  }, [index, census, indicator]);
  const rowsById = useMemo(() => {
    const map = new Map<string, ChoroplethRow>();
    for (const row of rankedRows) map.set(row.geoId, row);
    return map;
  }, [rankedRows]);
  const scale = useMemo(
    () => buildChoroplethScale(rankedRows.map((row) => indicatorValue(row, indicator))),
    [rankedRows, indicator],
  );
  const caption = legendCaption(scale, indicator, locale);
  const copy = CHOROPLETH_COPY[locale];

  // Latest sync closures, so the async Leaflet init never paints stale props.
  const syncRef = useRef<{ markers: () => void; boundary: () => void; choropleth: () => void }>({
    markers: () => {},
    boundary: () => {},
    choropleth: () => {},
  });
  syncRef.current = { markers: syncMarkers, boundary: syncBoundary, choropleth: syncChoropleth };

  // Init once, client-only.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = await import("leaflet");
      if (cancelled || !containerRef.current || mapRef.current) return;
      leafletRef.current = L;
      const map = L.map(containerRef.current, {
        center: center ?? DEFAULT_CENTER,
        zoom,
        scrollWheelZoom: true,
        zoomControl: true,
        attributionControl: true,
      });
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
      markersLayerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      syncRef.current.markers();
      syncRef.current.boundary();
      syncRef.current.choropleth();
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
      boundaryLayerRef.current = null;
      choroplethLayerRef.current = null;
      choroplethFittedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!choropleth) {
      setChoroplethState("idle");
      return;
    }
    let cancelled = false;
    setChoroplethState("loading");
    Promise.all([
      fetchJson<MunicipioIndexLike>(MUNICIPIO_INDEX_PATH),
      fetchJson<Census2022File>(CENSUS_2022_PATH),
      fetchJson<unknown>(PBA_PARTIDOS_GEOJSON_PATH),
    ]).then(([nextIndex, nextCensus, nextPartidos]) => {
      if (cancelled) return;
      if (!nextIndex?.municipios || !nextCensus || !nextPartidos) {
        setChoroplethState("error");
        return;
      }
      setIndex(nextIndex);
      setCensus(nextCensus);
      setPartidos(nextPartidos);
      setChoroplethState("ready");
    });
    return () => {
      cancelled = true;
    };
  }, [choropleth]);

  function syncMarkers() {
    const L = leafletRef.current;
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!L || !map || !layer) return;
    layer.clearLayers();
    for (const marker of markers) {
      const selected = marker.id === selectedId;
      const icon = L.divIcon({
        className: "civic-map-marker",
        html: markerHtml(marker.kind, selected),
        iconSize: selected ? [18, 18] : [12, 12],
        iconAnchor: selected ? [9, 9] : [6, 6],
      });
      const leafletMarker = L.marker([marker.lat, marker.lon], { icon, zIndexOffset: selected ? 1000 : 0 });
      const subtitle = marker.subtitle ? `<div style="color:#6b6b6b;font-size:11px;margin-top:2px;">${marker.subtitle}</div>` : "";
      const link = marker.href
        ? `<a href="${marker.href}" style="display:inline-block;margin-top:6px;font-size:11px;font-weight:600;color:var(--accent);text-transform:uppercase;letter-spacing:0.1em;">Open →</a>`
        : "";
      leafletMarker.bindPopup(
        `<div style="font-family:inherit;min-width:160px;"><div style="font-weight:600;">${marker.name}</div>${subtitle}${link}</div>`,
        { closeButton: false }
      );
      leafletMarker.on("click", () => onSelectRef.current?.(marker.id));
      leafletMarker.addTo(layer);
    }
  }

  function syncBoundary() {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    if (boundaryLayerRef.current) {
      boundaryLayerRef.current.remove();
      boundaryLayerRef.current = null;
    }
    if (!boundary || choropleth) return;
    try {
      const layer = L.geoJSON(boundary as Parameters<typeof L.geoJSON>[0], {
        style: { color: "#c4a962", weight: 2, opacity: 0.9, fillColor: "#c4a962", fillOpacity: 0.07 },
      }).addTo(map);
      boundaryLayerRef.current = layer;
      const bounds = layer.getBounds();
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24] });
    } catch {
      // Malformed geometry — leave the map without a boundary overlay.
    }
  }

  function openMunicipio(row: ChoroplethRow) {
    onSelectRef.current?.(row.geoId);
    window.location.assign(geoPath(locale, row.pathPrefix));
  }

  function bindKeyboard(path: Path, row: ChoroplethRow) {
    const element = path.getElement();
    if (!(element instanceof Element)) return;
    element.setAttribute("tabindex", "0");
    element.setAttribute("role", "link");
    element.setAttribute("aria-label", choroplethAriaLabel(row, indicator, locale));
    const open = () => path.openTooltip();
    const close = () => path.closeTooltip();
    element.addEventListener("focus", open);
    element.addEventListener("blur", close);
    element.addEventListener("keydown", (event) => {
      if (!(event instanceof KeyboardEvent)) return;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openMunicipio(row);
      }
    });
  }

  function syncChoropleth() {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    if (choroplethLayerRef.current) {
      choroplethLayerRef.current.remove();
      choroplethLayerRef.current = null;
    }
    if (!choropleth || !partidos) {
      choroplethFittedRef.current = false;
      return;
    }
    try {
      const layer = L.geoJSON(partidos as Parameters<typeof L.geoJSON>[0], {
        style: (feature) => {
          const geoId = typeof feature?.properties?.geoId === "string" ? feature.properties.geoId : "";
          const row = rowsById.get(geoId);
          const value = row ? indicatorValue(row, indicator) : null;
          return {
            color: "#57534e",
            weight: 1,
            opacity: 0.7,
            fillColor: colorForValue(value, scale),
            fillOpacity: 0.82,
          };
        },
        onEachFeature: (feature, featureLayer) => {
          const geoId = typeof feature.properties?.geoId === "string" ? feature.properties.geoId : "";
          const row = rowsById.get(geoId);
          if (!row) return;
          const href = geoPath(locale, row.pathPrefix);
          featureLayer.bindTooltip(choroplethTooltipHtml(row, indicator, locale, href), {
            sticky: true,
            direction: "top",
            opacity: 0.96,
            className: "civic-map-choropleth-tooltip",
          });
          featureLayer.on("mouseover", () => {
            (featureLayer as Path).setStyle({ weight: 2, color: "#1c1917" });
          });
          featureLayer.on("mouseout", () => {
            (featureLayer as Path).setStyle({ weight: 1, color: "#57534e" });
          });
          featureLayer.on("click", () => openMunicipio(row));
          featureLayer.on("add", () => bindKeyboard(featureLayer as Path, row));
        },
      }).addTo(map);
      choroplethLayerRef.current = layer;
      if (!choroplethFittedRef.current) {
        const bounds = layer.getBounds();
        if (bounds.isValid()) map.fitBounds(bounds, { padding: [24, 24] });
        choroplethFittedRef.current = true;
      }
    } catch {
      // Malformed GeoJSON — leave the map without the choropleth overlay.
    }
  }

  // Sync markers when data or selection changes.
  useEffect(() => {
    syncMarkers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markers, selectedId]);

  // Sync boundary; fit bounds when it changes.
  useEffect(() => {
    syncBoundary();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boundary, choropleth]);

  useEffect(() => {
    syncChoropleth();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choropleth, partidos, rankedRows, indicator, locale, scale]);

  // Recenter when the caller moves the focus point (no boundary case).
  useEffect(() => {
    if (!mapRef.current || !center) return;
    if (boundary || choropleth) return; // boundary or choropleth fit wins
    mapRef.current.setView(center, zoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center?.[0], center?.[1]]);

  // Fit to markers when there's no boundary and no explicit center.
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map || boundary || choropleth || center || markers.length === 0) return;
    const bounds = L.latLngBounds(markers.map((m) => [m.lat, m.lon] as [number, number]));
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 12 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markers, boundary, center, choropleth]);

  return (
    <div className={`flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm ${className ?? ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--panel)] px-4 py-3">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.15em] text-[var(--muted)]">
          <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
          {MAP_LABEL[locale]}
        </div>
        {choropleth ? (
          <label className="flex items-center gap-2 text-xs font-medium text-[var(--muted-strong)]">
            {copy.indicator}
            <select
              value={indicator}
              onChange={(event) => {
                const next = event.target.value;
                if (isChoroplethIndicator(next)) setIndicator(next);
              }}
              className="rounded-lg border border-[var(--border)] bg-white px-2 py-1 text-sm text-[var(--ink)]"
            >
              {CHOROPLETH_INDICATORS.map((key) => (
                <option key={key} value={key}>
                  {indicatorLabel(key, locale)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <span className="text-xs font-medium text-[var(--muted-strong)]">OpenStreetMap</span>
        )}
      </div>
      <div ref={containerRef} className="min-h-0 w-full flex-1" role="application" aria-label={MAP_LABEL[locale]} />
      {choropleth ? (
        <ChoroplethLegend
          locale={locale}
          indicator={indicator}
          scale={scale}
          caption={caption}
          state={choroplethState}
        />
      ) : null}
    </div>
  );
}

function ChoroplethLegend({
  locale,
  indicator,
  scale,
  caption,
  state,
}: {
  locale: Locale;
  indicator: ChoroplethIndicator;
  scale: ChoroplethScale;
  caption: { min: string; median: string; max: string; missing: string };
  state: "idle" | "loading" | "ready" | "error";
}) {
  const copy = CHOROPLETH_COPY[locale];
  if (state === "loading") {
    return <p className="border-t border-[var(--border)] px-4 py-3 text-xs text-[var(--muted-strong)]">{copy.loading}</p>;
  }
  if (state === "error") {
    return <p className="border-t border-[var(--border)] px-4 py-3 text-xs text-[var(--muted-strong)]">{copy.unavailable}</p>;
  }
  return (
    <div className="border-t border-[var(--border)] px-4 py-3" aria-label={copy.legend}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted-strong)]">
        <span className="font-semibold uppercase tracking-[0.12em] text-[var(--muted)]">{copy.legend}</span>
        <span>
          {copy.min} {caption.min} · {copy.median} {caption.median} · {copy.max} {caption.max}
        </span>
      </div>
      <ol className="mt-2 flex overflow-hidden rounded-md border border-[var(--border)]">
        {scale.colors.map((color, index) => (
          <li key={`${color}-${index}`} className="min-w-0 flex-1">
            <div className="h-3" style={{ background: color }} title={classRangeLabel(scale, index, indicator, locale)} />
          </li>
        ))}
      </ol>
      <p className="mt-2 flex items-center gap-2 text-xs text-[var(--muted-strong)]">
        <span className="inline-block h-3 w-3 rounded-sm border border-[var(--border)]" style={{ background: scale.missingColor }} />
        {missingValueLabel(locale)}
      </p>
      {indicator === "transfersPerCapita" || indicator === "ownResourcesPerCapita" ? (
        <p className="mt-1 text-xs text-[var(--muted)]">{copy.censusNote}</p>
      ) : null}
    </div>
  );
}
