import { geoPath, isPublicPath, routePath, type Locale } from "./routes";

export type CountryStatus = "active" | "planned";

export type CountryLayerId = "economy" | "civic-map" | "municipal-finance" | "portal" | "openapi";

export type CountryLayer = {
  id: CountryLayerId;
  name: Record<Locale, string>;
  href: Record<Locale, string>;
};

export type Country = {
  code: string;
  iso: string;
  name: Record<Locale, string>;
  status: CountryStatus;
  available: boolean;
  layers: CountryLayer[];
  missingLayers: CountryLayerId[];
};

export const OPENAPI_HREF = "/api/public/openapi.json";

export const COUNTRY_LAYER_IDS: CountryLayerId[] = [
  "economy",
  "civic-map",
  "municipal-finance",
  "portal",
  "openapi",
];

export const COUNTRY_LAYER_NAMES: Record<CountryLayerId, Record<Locale, string>> = {
  economy: { es: "Panel de economía", en: "Economy panel" },
  "civic-map": { es: "Mapa cívico nacional", en: "National civic map" },
  "municipal-finance": { es: "Finanzas municipales", en: "Municipal finances" },
  portal: { es: "Portal de solicitudes", en: "Requests portal" },
  openapi: { es: "API pública OpenAPI", en: "Public OpenAPI" },
};

export const ARGENTINA_LAYER_NAMES: Record<CountryLayerId, Record<Locale, string>> = {
  economy: { es: "Panel de Economía Argentina", en: "Argentine Economy Panel" },
  "civic-map": { es: "Mapa Cívico Nacional", en: "National Civic Map" },
  "municipal-finance": {
    es: "Finanzas Municipales de Buenos Aires — 135 municipios",
    en: "Buenos Aires Municipal Finances — 135 municipios",
  },
  portal: { es: "Portal de Solicitudes", en: "Requests Portal" },
  openapi: { es: "API Pública OpenAPI", en: "Public OpenAPI" },
};

const ARGENTINA_LAYERS: CountryLayer[] = [
  {
    id: "economy",
    name: ARGENTINA_LAYER_NAMES.economy,
    href: { es: routePath("es", "economy"), en: routePath("en", "economy") },
  },
  {
    id: "civic-map",
    name: ARGENTINA_LAYER_NAMES["civic-map"],
    href: { es: routePath("es", "argentina"), en: routePath("en", "argentina") },
  },
  {
    id: "municipal-finance",
    name: ARGENTINA_LAYER_NAMES["municipal-finance"],
    href: {
      es: geoPath("es", "/ar/provincia/buenos-aires"),
      en: geoPath("en", "/ar/provincia/buenos-aires"),
    },
  },
  {
    id: "portal",
    name: ARGENTINA_LAYER_NAMES.portal,
    href: { es: routePath("es", "portal"), en: routePath("en", "portal") },
  },
  {
    id: "openapi",
    name: ARGENTINA_LAYER_NAMES.openapi,
    href: { es: OPENAPI_HREF, en: OPENAPI_HREF },
  },
];

function plannedCountry(code: string, name: Record<Locale, string>): Country {
  return {
    code,
    iso: code.toUpperCase(),
    name,
    status: "planned",
    available: false,
    layers: [],
    missingLayers: [...COUNTRY_LAYER_IDS],
  };
}

export const COUNTRIES: Country[] = [
  {
    code: "ar",
    iso: "AR",
    name: { es: "Argentina", en: "Argentina" },
    status: "active",
    available: true,
    layers: ARGENTINA_LAYERS,
    missingLayers: [],
  },
  plannedCountry("uy", { es: "Uruguay", en: "Uruguay" }),
  plannedCountry("cl", { es: "Chile", en: "Chile" }),
  plannedCountry("py", { es: "Paraguay", en: "Paraguay" }),
  plannedCountry("bo", { es: "Bolivia", en: "Bolivia" }),
  plannedCountry("br", { es: "Brasil", en: "Brazil" }),
  plannedCountry("pe", { es: "Perú", en: "Peru" }),
  plannedCountry("co", { es: "Colombia", en: "Colombia" }),
  plannedCountry("mx", { es: "México", en: "Mexico" }),
  plannedCountry("es", { es: "España", en: "Spain" }),
];

export const DEFAULT_COUNTRY: Country = COUNTRIES[0]!;

export function countryByCode(value: string | null | undefined): Country | null {
  if (!value) return null;
  const code = value.trim().toLowerCase();
  return COUNTRIES.find((country) => country.code === code) ?? null;
}

export function countryFromPath(pathPrefix: string): Country | null {
  const parts = pathPrefix.split("/").filter(Boolean);
  const code = parts[0];
  if (!code) return null;
  if (parts.length === 1 && (code === "es" || code === "en")) return null;
  return countryByCode(code);
}

export function collaborateCountryHref(locale: Locale, country: Country): string {
  return `${routePath(locale, "collaborate")}?country=${country.iso}`;
}

export function countryFromSearch(search: string): Country | null {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return countryByCode(params.get("country"));
}

export function hrefPathname(href: string): string {
  const withoutHash = href.split("#")[0] ?? href;
  return withoutHash.split("?")[0] ?? withoutHash;
}

export function isLiveCountryHref(href: string): boolean {
  const path = hrefPathname(href);
  if (path === OPENAPI_HREF) return true;
  return isPublicPath(path);
}

export function countryHubHref(locale: Locale, country: Country): string | null {
  if (country.status !== "active") return null;
  return geoPath(locale, `/${country.code}`);
}

export function assertNeverCountryStatus(status: never): never {
  throw new Error(`Unhandled country status: ${String(status)}`);
}

export function countryStatusLabel(locale: Locale, status: CountryStatus): string {
  switch (status) {
    case "active":
      return locale === "es" ? "Activo" : "Active";
    case "planned":
      return locale === "es" ? "Hoja de ruta" : "Roadmap";
    default:
      return assertNeverCountryStatus(status);
  }
}
