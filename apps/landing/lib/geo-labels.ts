import type { Locale } from "./routes";

/**
 * The words for the kinds of territory of the geo layer. The API sends the kind as a key ("ciudad-autonoma",
 * "nacion"): this is what a reader sees. A kind that is not here is shown as its key, with spaces.
 */
const LABELS: Record<string, Record<Locale, string>> = {
  pais: { es: "País", en: "Country" },
  nacion: { es: "Nación", en: "Country" },
  provincia: { es: "Provincia", en: "Province" },
  "ciudad-autonoma": { es: "Ciudad autónoma", en: "Autonomous city" },
  departamento: { es: "Departamento", en: "Departamento" },
  partido: { es: "Partido", en: "Partido" },
  comuna: { es: "Comuna", en: "Comuna" },
  municipio: { es: "Municipio", en: "Municipio" },
  localidad: { es: "Localidad", en: "Locality" },
  barrio: { es: "Barrio", en: "Neighbourhood" },
};

export function jurisdictionLabel(locale: Locale, type: string): string {
  const known = LABELS[type.trim().toLowerCase()];
  if (known) return known[locale];
  const words = type.trim().replace(/[-_]+/g, " ");
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : words;
}
