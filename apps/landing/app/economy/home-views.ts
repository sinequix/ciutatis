import { routePath, type Locale } from "../../lib/routes";

/**
 * The views of the economy panel, as the home page links to them. They are written here, and not read from
 * `views.ts` and `lib.ts`, so that the home page does not load the panel to draw thirteen links.
 * `home-views.test.ts` holds this list to the panel's: same views, same order, same names, and every link opens its view.
 */
export type HomeView = { id: string; slug: Record<Locale, string>; label: Record<Locale, string> };

export const HOME_VIEWS: HomeView[] = [
  { id: "overview", slug: { es: "panorama", en: "overview" }, label: { es: "Panorama", en: "Overview" } },
  { id: "reserves", slug: { es: "reservas", en: "reserves" }, label: { es: "Reservas", en: "Reserves" } },
  { id: "fx", slug: { es: "dolar", en: "fx" }, label: { es: "Dólar", en: "Dollar" } },
  { id: "prices", slug: { es: "precios", en: "prices" }, label: { es: "Precios", en: "Prices" } },
  { id: "money", slug: { es: "dinero", en: "money" }, label: { es: "Dinero y tasas", en: "Money and rates" } },
  { id: "fiscal", slug: { es: "fiscal", en: "fiscal" }, label: { es: "Fiscal", en: "Fiscal" } },
  { id: "activity", slug: { es: "actividad", en: "activity" }, label: { es: "Actividad", en: "Activity" } },
  { id: "external", slug: { es: "externo", en: "external" }, label: { es: "Sector externo", en: "External sector" } },
  { id: "social", slug: { es: "empleo", en: "social" }, label: { es: "Empleo e ingresos", en: "Jobs and income" } },
  { id: "debt", slug: { es: "deuda", en: "debt" }, label: { es: "Deuda", en: "Debt" } },
  { id: "markets", slug: { es: "mercados", en: "markets" }, label: { es: "Mercados", en: "Markets" } },
  { id: "analysis", slug: { es: "cruces", en: "analysis" }, label: { es: "Cruces", en: "Crosses" } },
  { id: "forecasts", slug: { es: "pronosticos", en: "forecasts" }, label: { es: "Pronósticos", en: "Forecasts" } },
];

const PARAM: Record<Locale, string> = { es: "vista", en: "view" };

/** The address of the panel on a view, in a language. */
export function homeViewHref(locale: Locale, view: HomeView): string {
  return `${routePath(locale, "economy")}?${PARAM[locale]}=${view.slug[locale]}`;
}
