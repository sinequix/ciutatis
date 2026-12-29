// Print and PDF report of the economy panel. Pure helpers stay free of React so
// Node tests can assemble the header metadata and the methodological appendix.

import {
  AUCTION_SOURCE,
  DEFINITIONS,
  DEFINITION_TEXT_ES,
  DEBT_PROFILE_SOURCE,
  SERIES_FORMULA_ES,
  isRestrictedSeries,
  isUnofficialSeries,
  widgetSeriesIds,
  type SeriesIndex,
  type SeriesMeta,
  type WidgetSpec,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { routePath } from "../../lib/routes";
import { EXPORT_ORIGIN } from "./export";
import { COPY, dayNumber, formatDay } from "./lib";

export const PRINT_BRAND = "Ciutatis";

export const PRINT_COPY = {
  es: {
    button: "Imprimir / PDF",
    report: "Informe ejecutivo",
    view: "Vista",
    range: "Rango",
    vintage: "Fecha de corte",
    generated: "Fecha de generación",
    permalink: "Enlace permanente",
    appendix: "Apéndice metodológico",
    appendixHint: "Definiciones, unidades y fuentes oficiales de las series visibles en esta vista.",
    definition: "Definición",
    unit: "Unidad",
    source: "Fuente",
    unofficial: "No oficial",
    restricted: "Uso privado",
    extraSources: "Otras fuentes de esta vista",
    emptyAppendix: "Esta vista no muestra series con ficha publicada.",
  },
  en: {
    button: "Print / PDF",
    report: "Executive report",
    view: "View",
    range: "Range",
    vintage: "Cutoff date",
    generated: "Generated",
    permalink: "Canonical permalink",
    appendix: "Methodological appendix",
    appendixHint: "Definitions, units and official sources of the series visible in this view.",
    definition: "Definition",
    unit: "Unit",
    source: "Source",
    unofficial: "Unofficial",
    restricted: "Private use",
    extraSources: "Other sources in this view",
    emptyAppendix: "This view shows no series with a published record.",
  },
} as const;

export type PrintCopy = (typeof PRINT_COPY)[Locale];

export interface PrintReportInput {
  locale: Locale;
  viewTitle: string;
  from: string;
  to: string;
  vintage: string;
  generatedAt: string;
  permalink: string;
}

export interface PrintReportMeta {
  brand: string;
  reportLabel: string;
  viewTitle: string;
  from: string;
  to: string;
  rangeLabel: string;
  vintage: string;
  vintageLabel: string;
  generatedAt: string;
  generatedLabel: string;
  permalink: string;
}

export interface PrintAppendixEntry {
  id: string;
  title: string;
  definition: string;
  unit: string;
  source: string;
  datasetUrl: string;
  unofficial: boolean;
  restricted: boolean;
}

export interface PrintAppendix {
  title: string;
  hint: string;
  entries: PrintAppendixEntry[];
  extraSources: string[];
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function isoDayOrEmpty(value: string): string {
  const day = value.trim().slice(0, 10);
  return ISO_DAY.test(day) ? day : "";
}

function formatIsoDay(value: string, locale: Locale): string {
  const day = isoDayOrEmpty(value);
  return day ? formatDay(dayNumber(day), locale) : value.trim();
}

/** Canonical public URL of the panel that is on screen. */
export function printPermalink(locale: Locale, search: string, origin = EXPORT_ORIGIN): string {
  const query = search.startsWith("?") || search === "" ? search : `?${search}`;
  return `${origin.replace(/\/$/, "")}${routePath(locale, "economy")}${query}`;
}

/** Header fields of the printed report. Dates are written in the page language. */
export function printReportMeta(input: PrintReportInput): PrintReportMeta {
  const copy = PRINT_COPY[input.locale];
  const from = isoDayOrEmpty(input.from) || input.from.trim();
  const to = isoDayOrEmpty(input.to) || input.to.trim();
  const vintage = isoDayOrEmpty(input.vintage) || input.vintage.trim();
  return {
    brand: PRINT_BRAND,
    reportLabel: copy.report,
    viewTitle: input.viewTitle.trim() || COPY[input.locale].title,
    from,
    to,
    rangeLabel: `${formatIsoDay(from, input.locale)} – ${formatIsoDay(to, input.locale)}`,
    vintage,
    vintageLabel: formatIsoDay(vintage, input.locale),
    generatedAt: input.generatedAt,
    generatedLabel: formatGeneratedAt(input.generatedAt, input.locale),
    permalink: input.permalink.trim(),
  };
}

export function formatGeneratedAt(value: string, locale: Locale): string {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value.trim();
  return new Intl.DateTimeFormat(locale === "es" ? "es-AR" : "en-GB", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "America/Argentina/Buenos_Aires",
    timeZoneName: "short",
  }).format(parsed);
}

function definitionOf(seriesId: string) {
  return DEFINITIONS.find((item) => item.seriesId === seriesId);
}

function definitionText(meta: SeriesMeta, locale: Locale): string {
  const definition = definitionOf(meta.id);
  if (locale === "es") {
    return (definition ? DEFINITION_TEXT_ES[definition.id]?.formula : undefined) ?? SERIES_FORMULA_ES[meta.id] ?? meta.formula;
  }
  return definition?.formula ?? meta.formula;
}

function seriesTitle(meta: SeriesMeta, locale: Locale): string {
  const definition = definitionOf(meta.id);
  if (locale === "es" && definition?.title) return definition.title;
  return meta.title;
}

/** Series ids of the widgets on screen, in the order they first appear. */
export function visibleSeriesIds(widgets: readonly WidgetSpec[]): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const widget of widgets) {
    for (const id of widgetSeriesIds(widget)) {
      if (seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

function extraSourcesOf(widgets: readonly WidgetSpec[]): string[] {
  const sources: string[] = [];
  if (widgets.some((widget) => widget.kind === "auctions")) sources.push(AUCTION_SOURCE);
  if (widgets.some((widget) => widget.kind === "maturities")) sources.push(DEBT_PROFILE_SOURCE);
  return sources;
}

/** Definitions, units and official sources of the series visible in the current view. */
export function printAppendix(
  locale: Locale,
  widgets: readonly WidgetSpec[],
  index: Pick<SeriesIndex, "get">,
): PrintAppendix {
  const copy = PRINT_COPY[locale];
  const entries: PrintAppendixEntry[] = [];
  for (const id of visibleSeriesIds(widgets)) {
    const meta = index.get(id);
    if (!meta) continue;
    entries.push({
      id: meta.id,
      title: seriesTitle(meta, locale),
      definition: definitionText(meta, locale),
      unit: meta.unit,
      source: meta.publisher,
      datasetUrl: /^https?:\/\//.test(meta.datasetUrl) ? meta.datasetUrl : "",
      unofficial: isUnofficialSeries(meta),
      restricted: isRestrictedSeries(meta),
    });
  }
  return {
    title: copy.appendix,
    hint: copy.appendixHint,
    entries,
    extraSources: extraSourcesOf(widgets),
  };
}
