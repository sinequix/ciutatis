import type { Locale } from "./routes";

/**
 * The countries of the selector in the header. Only Argentina has data: the others are shown as coming and
 * cannot be chosen. To open one, set `available` and give it a hub page as "/ar" is for Argentina.
 */
export type Country = {
  /** ISO 3166-1 alpha-2, in lower case: the first segment of the country's map pages. */
  code: string;
  name: Record<Locale, string>;
  available: boolean;
};

export const COUNTRIES: Country[] = [
  { code: "ar", name: { es: "Argentina", en: "Argentina" }, available: true },
  { code: "uy", name: { es: "Uruguay", en: "Uruguay" }, available: false },
  { code: "cl", name: { es: "Chile", en: "Chile" }, available: false },
  { code: "py", name: { es: "Paraguay", en: "Paraguay" }, available: false },
  { code: "bo", name: { es: "Bolivia", en: "Bolivia" }, available: false },
  { code: "br", name: { es: "Brasil", en: "Brazil" }, available: false },
  { code: "pe", name: { es: "Perú", en: "Peru" }, available: false },
  { code: "co", name: { es: "Colombia", en: "Colombia" }, available: false },
  { code: "mx", name: { es: "México", en: "Mexico" }, available: false },
  { code: "es", name: { es: "España", en: "Spain" }, available: false },
];

/** The country the site opens in. */
export const DEFAULT_COUNTRY: Country = COUNTRIES[0];
