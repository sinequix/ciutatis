// Pure helpers for the public command palette. No React and no fetch, so the
// filter, the ranking and the bilingual addresses can be tested on their own.

import { HOME_VIEWS, homeViewHref } from "../app/economy/home-views";
import { fallbackMunicipioPath } from "../app/geo/provinceRanking";
import { geoPath, resolveRoute, routePath, type Locale } from "./routes";

export const STATUS_PAGE_HREF = "https://status.ciutatis.com";
export const OPENAPI_HREF = "/api/public/openapi.json";
export const MUNICIPIOS_INDEX_HREF = "/data/municipios/index.json";
export const COMMAND_PALETTE_OPEN_EVENT = "ciutatis:command-palette-open";
export const COMMAND_PALETTE_LIMIT = 20;

export type CommandKind = "section" | "economy-view" | "economy-series" | "municipio" | "jurisdiction";

export type CommandItem = {
  id: string;
  kind: CommandKind;
  title: string;
  subtitle: string;
  href: string;
  keywords: string[];
  group: string;
};

export type MunicipioIndexLite = {
  municipios: Array<{ geoId: string; name: string; partidoCode: string }>;
};

export type GeoHit = {
  name: string;
  pathPrefix: string;
  jurisdictionType?: string;
  provinceName?: string | null;
};

const GROUP: Record<Locale, Record<CommandKind, string>> = {
  es: {
    section: "Secciones",
    "economy-view": "Economía",
    "economy-series": "Series",
    municipio: "Municipios",
    jurisdiction: "Jurisdicciones",
  },
  en: {
    section: "Sections",
    "economy-view": "Economy",
    "economy-series": "Series",
    municipio: "Municipios",
    jurisdiction: "Jurisdictions",
  },
};

/** Case-insensitive, accent-insensitive text used for matching. */
export function foldQuery(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export function isAdminPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return path === "/admin" || path.startsWith("/admin/");
}

export function localeFromPath(pathname: string): Locale {
  return resolveRoute(pathname).locale;
}

export function isApplePlatform(platform: string): boolean {
  return /mac|iphone|ipad|ipod/i.test(platform);
}

/** The shortcut shown on the trigger. Mac uses ⌘K; Windows and Linux use Ctrl K. */
export function shortcutLabel(platform: string): string {
  return isApplePlatform(platform) ? "⌘K" : "Ctrl K";
}

export function isCommandPaletteShortcut(event: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}): boolean {
  if (event.altKey) return false;
  if (event.key.toLowerCase() !== "k") return false;
  return event.metaKey || event.ctrlKey;
}

function item(
  locale: Locale,
  kind: CommandKind,
  id: string,
  title: string,
  subtitle: string,
  href: string,
  keywords: string[],
): CommandItem {
  return { id, kind, title, subtitle, href, keywords, group: GROUP[locale][kind] };
}

function seriesHref(locale: Locale, seriesId: string): string {
  return `${routePath(locale, "economy")}?series=${encodeURIComponent(seriesId)}`;
}

/** Main public sections, in the language of the page. */
export function sectionCommands(locale: Locale): CommandItem[] {
  if (locale === "es") {
    return [
      item(locale, "section", "section-home", "Inicio", "Página principal", routePath(locale, "home"), ["home", "portada"]),
      item(locale, "section", "section-economy", "Economía Argentina", "Panel de series publicadas", routePath(locale, "economy"), [
        "economia",
        "economy",
        "panel",
      ]),
      item(locale, "section", "section-map", "Mapa Cívico / Argentina", "Provincias, municipios y localidades", routePath(locale, "argentina"), [
        "mapa",
        "civico",
        "argentina",
        "explore",
      ]),
      item(locale, "section", "section-ranking", "Ranking PBA", "Municipios de Buenos Aires", geoPath(locale, "/ar/provincia/buenos-aires"), [
        "ranking",
        "pba",
        "buenos aires",
        "provincia",
      ]),
      item(locale, "section", "section-portal", "Portal de Solicitudes", "Pedidos públicos", routePath(locale, "portal"), [
        "portal",
        "solicitudes",
        "pedidos",
      ]),
      item(locale, "section", "section-collaborate", "Colaborar", "Aportar documentos públicos", routePath(locale, "collaborate"), [
        "colaborar",
        "aportar",
        "documentos",
      ]),
      item(locale, "section", "section-status", "Estado del servicio", "Disponibilidad de Ciutatis", STATUS_PAGE_HREF, [
        "estado",
        "status",
        "servicio",
      ]),
      item(locale, "section", "section-openapi", "API OpenAPI", "Especificación pública", OPENAPI_HREF, ["api", "openapi", "json"]),
    ];
  }
  return [
    item(locale, "section", "section-home", "Home", "Main page", routePath(locale, "home"), ["inicio", "home"]),
    item(locale, "section", "section-economy", "Argentine Economy", "Published series panel", routePath(locale, "economy"), [
      "economy",
      "economia",
      "panel",
    ]),
    item(locale, "section", "section-map", "Civic Map / Argentina", "Provinces, municipios and localities", routePath(locale, "argentina"), [
      "map",
      "civic",
      "argentina",
      "explore",
    ]),
    item(locale, "section", "section-ranking", "PBA Ranking", "Municipios of Buenos Aires", geoPath(locale, "/ar/provincia/buenos-aires"), [
      "ranking",
      "pba",
      "buenos aires",
      "province",
    ]),
    item(locale, "section", "section-portal", "Requests Portal", "Public requests", routePath(locale, "portal"), [
      "portal",
      "requests",
      "solicitudes",
    ]),
    item(locale, "section", "section-collaborate", "Collaborate", "Contribute public documents", routePath(locale, "collaborate"), [
      "collaborate",
      "colaborar",
      "documents",
    ]),
    item(locale, "section", "section-status", "Service status", "Ciutatis availability", STATUS_PAGE_HREF, ["status", "estado", "service"]),
    item(locale, "section", "section-openapi", "OpenAPI", "Public API specification", OPENAPI_HREF, ["api", "openapi", "json"]),
  ];
}

export function economyViewCommands(locale: Locale): CommandItem[] {
  return HOME_VIEWS.map((view) =>
    item(locale, "economy-view", `view-${view.id}`, view.label[locale], locale === "es" ? "Vista del panel" : "Panel view", homeViewHref(locale, view), [
      view.id,
      view.slug.es,
      view.slug.en,
      view.label.es,
      view.label.en,
    ]),
  );
}

type SeriesDef = { id: string; seriesId: string; es: string; en: string; keywords: string[] };

const KEY_SERIES: SeriesDef[] = [
  { id: "cpi", seriesId: "sspm.148.3_INIVELNAL_DICI_M_26", es: "Inflación / IPC", en: "Inflation / CPI", keywords: ["ipc", "cpi", "inflacion", "inflation", "precios"] },
  { id: "cpi-yoy", seriesId: "bcra.monetarias.28", es: "IPC interanual", en: "CPI year over year", keywords: ["ipc", "cpi", "interanual", "yoy"] },
  { id: "fx-retail", seriesId: "bcra.monetarias.4", es: "Dólar oficial minorista", en: "Official retail dollar", keywords: ["dolar", "dollar", "oficial", "retail"] },
  { id: "fx-blue", seriesId: "ad.dolar.blue", es: "Dólar blue", en: "Blue dollar", keywords: ["dolar", "dollar", "blue", "brecha"] },
  { id: "fx-mep", seriesId: "ad.dolar.mep", es: "Dólar MEP", en: "MEP dollar", keywords: ["dolar", "dollar", "mep", "bolsa"] },
  { id: "fx-ccl", seriesId: "ad.dolar.ccl", es: "Dólar CCL", en: "CCL dollar", keywords: ["dolar", "dollar", "ccl", "contado"] },
  { id: "reserves", seriesId: "bcra.monetarias.1", es: "Reservas internacionales", en: "International reserves", keywords: ["reservas", "reserves", "bcra"] },
  { id: "emae", seriesId: "sspm.143.3_NO_PR_2004_A_21", es: "Actividad / EMAE", en: "Activity / EMAE", keywords: ["actividad", "activity", "emae"] },
  { id: "wages", seriesId: "sspm.149.1_TL_INDIIOS_OCTU_0_21", es: "Salarios", en: "Wages", keywords: ["salarios", "wages", "ingresos"] },
  { id: "ripte", seriesId: "sspm.158.1_REPTE_0_0_5", es: "RIPTE", en: "RIPTE wages", keywords: ["ripte", "salarios", "wages"] },
  { id: "fiscal-primary", seriesId: "sspm.452.3_RESULTADO_RIO_0_M_18_54", es: "Resultado primario", en: "Primary fiscal result", keywords: ["fiscal", "primario", "primary", "finanzas"] },
  { id: "fiscal-financial", seriesId: "sspm.452.3_RESULTADO_ERO_0_M_20_25", es: "Resultado financiero", en: "Financial fiscal result", keywords: ["fiscal", "financiero", "financial", "finanzas"] },
];

export function economySeriesCommands(locale: Locale): CommandItem[] {
  return KEY_SERIES.map((series) =>
    item(
      locale,
      "economy-series",
      `series-${series.id}`,
      locale === "es" ? series.es : series.en,
      locale === "es" ? "Serie del panel" : "Panel series",
      seriesHref(locale, series.seriesId),
      [...series.keywords, series.es, series.en, series.seriesId],
    ),
  );
}

export function staticCommandItems(locale: Locale): CommandItem[] {
  return [...sectionCommands(locale), ...economyViewCommands(locale), ...economySeriesCommands(locale)];
}

export function parseMunicipioIndex(data: unknown): MunicipioIndexLite | null {
  if (!data || typeof data !== "object") return null;
  const municipios = (data as { municipios?: unknown }).municipios;
  if (!Array.isArray(municipios)) return null;
  const rows: MunicipioIndexLite["municipios"] = [];
  for (const entry of municipios) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as { geoId?: unknown; name?: unknown; partidoCode?: unknown };
    if (typeof row.geoId !== "string" || typeof row.name !== "string" || typeof row.partidoCode !== "string") continue;
    rows.push({ geoId: row.geoId, name: row.name, partidoCode: row.partidoCode });
  }
  return rows.length > 0 ? { municipios: rows } : null;
}

export function municipioCommands(index: MunicipioIndexLite, locale: Locale): CommandItem[] {
  return index.municipios.map((entry) => {
    const path = fallbackMunicipioPath(entry);
    return item(
      locale,
      "municipio",
      `municipio-${entry.geoId}`,
      entry.name,
      locale === "es" ? "Municipio de Buenos Aires" : "Buenos Aires municipio",
      geoPath(locale, path),
      [entry.name, entry.partidoCode, entry.geoId, "municipio", "pba"],
    );
  });
}

export function parseGeoHits(data: unknown): GeoHit[] {
  const list = Array.isArray(data) ? data : data && typeof data === "object" && Array.isArray((data as { items?: unknown }).items) ? (data as { items: unknown[] }).items : [];
  const hits: GeoHit[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as { name?: unknown; pathPrefix?: unknown; jurisdictionType?: unknown; provinceName?: unknown };
    if (typeof row.name !== "string" || typeof row.pathPrefix !== "string") continue;
    hits.push({
      name: row.name,
      pathPrefix: row.pathPrefix,
      jurisdictionType: typeof row.jurisdictionType === "string" ? row.jurisdictionType : undefined,
      provinceName: typeof row.provinceName === "string" ? row.provinceName : null,
    });
  }
  return hits;
}

export function jurisdictionCommands(hits: GeoHit[], locale: Locale): CommandItem[] {
  return hits.map((hit) =>
    item(
      locale,
      "jurisdiction",
      `geo-${hit.pathPrefix}`,
      hit.name,
      hit.provinceName || hit.jurisdictionType || (locale === "es" ? "Jurisdicción" : "Jurisdiction"),
      geoPath(locale, hit.pathPrefix),
      [hit.name, hit.pathPrefix, hit.jurisdictionType ?? "", hit.provinceName ?? ""],
    ),
  );
}

function haystack(item: CommandItem): string {
  return foldQuery([item.title, item.subtitle, item.href, ...item.keywords].join(" "));
}

/** Higher is a better match. Zero means the item does not match. */
export function scoreCommand(item: CommandItem, query: string): number {
  const needle = foldQuery(query);
  if (!needle) return 1;
  const title = foldQuery(item.title);
  if (title === needle) return 100;
  if (title.startsWith(needle)) return 80;
  if (title.includes(needle)) return 60;
  const words = needle.split(/\s+/).filter(Boolean);
  const text = haystack(item);
  if (words.length > 1 && words.every((word) => text.includes(word))) return 45;
  if (text.includes(needle)) return 40;
  return 0;
}

const KIND_ORDER: Record<CommandKind, number> = {
  section: 0,
  "economy-view": 1,
  "economy-series": 2,
  municipio: 3,
  jurisdiction: 4,
};

export function filterCommands(items: CommandItem[], query: string, limit = COMMAND_PALETTE_LIMIT): CommandItem[] {
  const needle = foldQuery(query);
  const ranked = items
    .map((entry, index) => ({ entry, index, score: scoreCommand(entry, needle) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (KIND_ORDER[a.entry.kind] !== KIND_ORDER[b.entry.kind]) return KIND_ORDER[a.entry.kind] - KIND_ORDER[b.entry.kind];
      return a.index - b.index;
    });
  const seen = new Set<string>();
  const out: CommandItem[] = [];
  for (const row of ranked) {
    if (seen.has(row.entry.href) || seen.has(row.entry.id)) continue;
    seen.add(row.entry.href);
    seen.add(row.entry.id);
    out.push(row.entry);
    if (out.length >= limit) break;
  }
  return out;
}

/** Empty query shows sections and economy views. A typed query searches the full index. */
export function defaultCommands(items: CommandItem[]): CommandItem[] {
  return items.filter((entry) => entry.kind === "section" || entry.kind === "economy-view");
}

export function mergeCommandItems(...groups: CommandItem[][]): CommandItem[] {
  const seen = new Set<string>();
  const out: CommandItem[] = [];
  for (const group of groups) {
    for (const entry of group) {
      if (seen.has(entry.id) || seen.has(entry.href)) continue;
      seen.add(entry.id);
      seen.add(entry.href);
      out.push(entry);
    }
  }
  return out;
}
