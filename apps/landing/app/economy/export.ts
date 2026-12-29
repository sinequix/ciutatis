// Advanced exports of the economy panel: CSV with metadata, structured JSON,
// and a report-ready SVG wrapper. Pure helpers stay free of React so Node
// tests can run them. Chart rasterizing and file download run in the browser.

import { widgetRange, type WidgetSpec } from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { routePath } from "../../lib/routes";
import { panelPermalink as seriesPanelPermalink } from "./embed";
import { buildSeries, isoDay, type BuiltSeries, type PanelContext } from "./lib";

export const CIUTATIS_ATTRIBUTION = "Ciutatis";
export const EXPORT_ORIGIN = "https://ciutatis.com";
export const EXPORT_BACKGROUND = "#fafaf9";
export const PNG_SCALE = 2;

const TITLE_BAND = 36;
const FOOTER_BAND = 44;
const PAD_X = 16;

export interface ExportObservation {
  series: string;
  label: string;
  unit: string;
  period: string;
  value: number | null;
  publisher: string;
}

export interface CardExportMeta {
  id: string;
  title: string;
  source: string;
  unit: string;
  frequency: string;
  vintage: string;
  attribution: string;
  url: string;
  permalink: string;
  from: string;
  to: string;
}

export interface CardExport {
  meta: CardExportMeta;
  observations: ExportObservation[];
}

export interface PanelExportMeta {
  title: string;
  vintage: string;
  attribution: string;
  permalink: string;
  from: string;
  to: string;
  locale: Locale;
}

export interface PanelExport {
  meta: PanelExportMeta;
  cards: CardExport[];
}

export interface ChartSvgWrap {
  svg: string;
  width: number;
  height: number;
  title: string;
  source: string;
  attribution?: string;
  background?: string;
}

const FORMULA_START = /^[=+\-@\t\r]/;

/** Spreadsheet-safe CSV cell. Formula-like text gets a leading apostrophe. Numbers stay numbers. */
export function csvCell(value: string | number | null | undefined): string {
  if (value == null) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let text = value;
  if (FORMULA_START.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** One metadata comment. Newlines become spaces, and a formula start is defused. */
export function csvComment(key: string, value: string): string {
  const text = value.replace(/[\r\n]+/g, " ").trim();
  const safe = FORMULA_START.test(text) ? `'${text}` : text;
  return `# ${key}: ${safe}`;
}

export function filterObservations(observations: ExportObservation[], from: string, to: string): ExportObservation[] {
  const start = from <= to ? from : to;
  const end = from <= to ? to : from;
  return observations.filter((row) => row.period >= start && row.period <= end);
}

export function observationsFromSeries(series: BuiltSeries[], from: string, to: string): ExportObservation[] {
  const rows: ExportObservation[] = [];
  for (const item of series) {
    if (item.restricted) continue;
    for (let i = 0; i < item.points.days.length; i += 1) {
      const value = item.points.values[i];
      rows.push({
        series: item.key,
        label: item.label,
        unit: item.unit.label,
        period: isoDay(item.points.days[i] ?? 0),
        value: value == null || !Number.isFinite(value) ? null : value,
        publisher: item.publisher,
      });
    }
  }
  return filterObservations(rows, from, to);
}

function uniqueJoin(values: string[]): string {
  return [...new Set(values.map((item) => item.trim()).filter(Boolean))].join(" · ");
}

function officialUrl(context: Pick<PanelContext, "index">, series: BuiltSeries[]): string {
  const urls = series.flatMap((item) => item.ids.map((id) => context.index.get(id)?.datasetUrl ?? "")).filter((url) => /^https?:\/\//.test(url));
  return uniqueJoin(urls);
}

function cardFrequency(series: BuiltSeries[]): string {
  return uniqueJoin(series.map((item) => item.frequency));
}

export function cardPermalink(
  locale: Locale,
  input: { seriesId: string | null; from: string; to: string },
  origin = EXPORT_ORIGIN,
): string {
  if (input.seriesId) return seriesPanelPermalink(locale, { seriesId: input.seriesId, from: input.from, to: input.to }, origin);
  const params = new URLSearchParams();
  if (locale === "es") {
    params.set("desde", input.from);
    params.set("hasta", input.to);
  } else {
    params.set("from", input.from);
    params.set("to", input.to);
  }
  return `${origin.replace(/\/$/, "")}${routePath(locale, "economy")}?${params.toString()}`;
}

export function panelPermalink(locale: Locale, range: { from: string; to: string }, origin = EXPORT_ORIGIN): string {
  return cardPermalink(locale, { seriesId: null, from: range.from, to: range.to }, origin);
}

/** Builds the export of one card from the series the panel already drew. */
export function cardExportOf(
  widget: WidgetSpec,
  context: Pick<PanelContext, "index" | "t" | "today" | "range" | "locale">,
  title: string,
): CardExport | null {
  const range = widgetRange(widget.period, context.range);
  const series = buildSeries(context, widget, context.range).filter((item) => !item.restricted);
  if (series.length === 0) return null;
  const firstId = series[0]?.ids[0] ?? null;
  return {
    meta: {
      id: widget.id,
      title,
      source: uniqueJoin(series.map((item) => item.publisher)),
      unit: uniqueJoin(series.map((item) => item.unit.label)),
      frequency: cardFrequency(series),
      vintage: context.index.vintage,
      attribution: CIUTATIS_ATTRIBUTION,
      url: officialUrl(context, series),
      permalink: cardPermalink(context.locale, { seriesId: firstId, from: range.from, to: range.to }),
      from: range.from,
      to: range.to,
    },
    observations: observationsFromSeries(series, range.from, range.to),
  };
}

export function panelExportOf(
  widgets: WidgetSpec[],
  context: Pick<PanelContext, "index" | "t" | "today" | "range" | "locale">,
  titleOf: (widget: WidgetSpec) => string,
  panelTitle: string,
): PanelExport {
  const cards = widgets.flatMap((widget) => {
    const card = cardExportOf(widget, context, titleOf(widget));
    return card ? [card] : [];
  });
  return {
    meta: {
      title: panelTitle,
      vintage: context.index.vintage,
      attribution: CIUTATIS_ATTRIBUTION,
      permalink: panelPermalink(context.locale, context.range),
      from: context.range.from,
      to: context.range.to,
      locale: context.locale,
    },
    cards,
  };
}

const CARD_COLUMNS = ["series", "label", "unit", "period", "value", "publisher"] as const;
const PANEL_COLUMNS = ["widget", "title", ...CARD_COLUMNS] as const;

function cardMetaLines(meta: CardExportMeta): string[] {
  return [
    csvComment("series", meta.id),
    csvComment("source", meta.source),
    csvComment("unit", meta.unit),
    csvComment("vintage", meta.vintage),
    csvComment("url", meta.url),
    csvComment("title", meta.title),
    csvComment("frequency", meta.frequency),
    csvComment("from", meta.from),
    csvComment("to", meta.to),
    csvComment("attribution", meta.attribution),
    csvComment("permalink", meta.permalink),
  ];
}

export function cardCsv(card: CardExport): string {
  const header = CARD_COLUMNS.map((column) => csvCell(column)).join(",");
  const rows = card.observations.map((row) =>
    [row.series, row.label, row.unit, row.period, row.value, row.publisher].map((cell) => csvCell(cell)).join(","),
  );
  return `${[...cardMetaLines(card.meta), header, ...rows].join("\n")}\n`;
}

export function cardJson(card: CardExport): string {
  return `${JSON.stringify(card, null, 2)}\n`;
}

export function panelCsv(panel: PanelExport): string {
  const comments = [
    csvComment("panel", panel.meta.title),
    csvComment("vintage", panel.meta.vintage),
    csvComment("from", panel.meta.from),
    csvComment("to", panel.meta.to),
    csvComment("attribution", panel.meta.attribution),
    csvComment("permalink", panel.meta.permalink),
  ];
  const header = PANEL_COLUMNS.map((column) => csvCell(column)).join(",");
  const rows = panel.cards.flatMap((card) =>
    card.observations.map((row) =>
      [card.meta.id, card.meta.title, row.series, row.label, row.unit, row.period, row.value, row.publisher]
        .map((cell) => csvCell(cell))
        .join(","),
    ),
  );
  return `${[...comments, header, ...rows].join("\n")}\n`;
}

export function panelJson(panel: PanelExport): string {
  return `${JSON.stringify(panel, null, 2)}\n`;
}

/** A download name with no path, no spaces and no punctuation a filesystem would refuse. */
export function safeFilename(base: string, ext: string): string {
  const slug = base
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");
  const name = slug || "ciutatis-export";
  const suffix = ext.replace(/^\./, "").toLowerCase().replace(/[^a-z0-9]+/g, "") || "txt";
  return `${name}.${suffix}`;
}

export function cardFilename(meta: Pick<CardExportMeta, "id" | "from" | "to">, ext: string): string {
  return safeFilename(`ciutatis-${meta.id}-${meta.from}-${meta.to}`, ext);
}

export function panelFilename(meta: Pick<PanelExportMeta, "from" | "to">, ext: string): string {
  return safeFilename(`ciutatis-economia-${meta.from}-${meta.to}`, ext);
}

export function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function innerSvgMarkup(svg: string): string {
  const trimmed = svg.trim();
  const open = /^<svg\b[^>]*>/i.exec(trimmed);
  if (!open) return trimmed;
  const close = trimmed.toLowerCase().lastIndexOf("</svg>");
  if (close < 0) return trimmed.slice(open[0].length);
  return trimmed.slice(open[0].length, close);
}

function footerText(source: string, attribution: string): string {
  const cite = attribution.trim() || CIUTATIS_ATTRIBUTION;
  const from = source.trim();
  return from ? `${from} · ${cite}` : cite;
}

/**
 * Wraps a chart SVG with explicit dimensions, a solid background, the card
 * title and a source line that names Ciutatis. The inner drawing keeps its
 * own width and height.
 */
export function wrapChartSvg(input: ChartSvgWrap): string {
  const width = Math.max(1, Math.round(input.width));
  const chartHeight = Math.max(1, Math.round(input.height));
  const height = TITLE_BAND + chartHeight + FOOTER_BAND;
  const background = input.background?.trim() || EXPORT_BACKGROUND;
  const attribution = input.attribution?.trim() || CIUTATIS_ATTRIBUTION;
  const inner = innerSvgMarkup(input.svg);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">`,
    `<rect width="${width}" height="${height}" fill="${escapeXml(background)}"/>`,
    `<text x="${PAD_X}" y="24" font-family="Georgia, 'Times New Roman', serif" font-size="16" fill="#1c1917">${escapeXml(input.title)}</text>`,
    `<svg x="0" y="${TITLE_BAND}" width="${width}" height="${chartHeight}" viewBox="0 0 ${width} ${chartHeight}">${inner}</svg>`,
    `<text x="${PAD_X}" y="${TITLE_BAND + chartHeight + 26}" font-family="ui-sans-serif, system-ui, sans-serif" font-size="11" fill="#57534e">${escapeXml(footerText(input.source, attribution))}</text>`,
    `</svg>`,
  ].join("");
}

const STYLE_PROPS = [
  "fill",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "opacity",
  "font-size",
  "font-weight",
  "font-family",
  "text-anchor",
] as const;

function paintClone(source: Element, clone: Element): void {
  if (typeof getComputedStyle === "function") {
    const computed = getComputedStyle(source);
    for (const prop of STYLE_PROPS) {
      const value = computed.getPropertyValue(prop);
      if (value) clone.setAttribute(prop, value);
    }
  }
  const sourceKids = source.children;
  const cloneKids = clone.children;
  const count = Math.min(sourceKids.length, cloneKids.length);
  for (let i = 0; i < count; i += 1) {
    const from = sourceKids[i];
    const to = cloneKids[i];
    if (from && to) paintClone(from, to);
  }
}

/** The chart SVG of a card: the one with `role="img"`, never the hover overlay. */
export function findChartSvg(root: ParentNode): SVGSVGElement | null {
  return root.querySelector('svg[role="img"]');
}

/** Serializes a live chart SVG with CSS variables resolved to computed colors. */
export function serializeChartSvg(svg: SVGSVGElement): { markup: string; width: number; height: number } {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  paintClone(svg, clone);
  const width = Number(svg.getAttribute("width")) || svg.clientWidth || 640;
  const height = Number(svg.getAttribute("height")) || svg.clientHeight || 200;
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(height));
  return { markup: new XMLSerializer().serializeToString(clone), width, height };
}

export function downloadBlob(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function downloadTextFile(name: string, text: string, type: string): void {
  downloadBlob(name, new Blob([text], { type }));
}

export function downloadCsv(name: string, text: string): void {
  downloadTextFile(name, text, "text/csv;charset=utf-8");
}

export function downloadJson(name: string, text: string): void {
  downloadTextFile(name, text, "application/json;charset=utf-8");
}

export function downloadSvg(name: string, markup: string): void {
  downloadTextFile(name, markup, "image/svg+xml;charset=utf-8");
}

/** Rasterizes an SVG string to a PNG at `scale` times the CSS size. */
export function rasterizeSvgToPng(svg: string, width: number, height: number, scale = PNG_SCALE): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        URL.revokeObjectURL(url);
        reject(new Error("canvas"));
        return;
      }
      ctx.fillStyle = EXPORT_BACKGROUND;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        URL.revokeObjectURL(url);
        if (blob) resolve(blob);
        else reject(new Error("png"));
      }, "image/png");
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("svg"));
    };
    image.src = url;
  });
}

export function wrappedChartSize(width: number, height: number): { width: number; height: number } {
  return { width: Math.max(1, Math.round(width)), height: TITLE_BAND + Math.max(1, Math.round(height)) + FOOTER_BAND };
}
