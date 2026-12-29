// Print report metadata, methodological appendix, and @media print rules of the economy panel.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/print-report.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { SeriesMeta, WidgetSpec } from "@ciutatis/economy";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  PRINT_BRAND,
  PRINT_COPY,
  formatGeneratedAt,
  printAppendix,
  printPermalink,
  printReportMeta,
  visibleSeriesIds,
} from "./print-report";

Object.assign(globalThis, { React });
const { PrintReportAppendix, PrintReportHeader } = await import("./PrintReportHeader");

const here = dirname(fileURLToPath(import.meta.url));
const printCss = readFileSync(join(here, "print.css"), "utf8");
const globalsCss = readFileSync(join(here, "../globals.css"), "utf8");
const dashboard = readFileSync(join(here, "EconomyDashboard.tsx"), "utf8");

function meta(partial: Partial<SeriesMeta> & Pick<SeriesMeta, "id" | "title" | "unit" | "publisher" | "sourceId">): SeriesMeta {
  return {
    sourceKey: partial.id,
    frequency: "D",
    formula: "Published stock.",
    methodology: "Published by the source.",
    group: "reserves",
    role: "published",
    license: "public",
    termsUrl: "https://example.test/terms",
    datasetUrl: "https://example.test/dataset",
    ...partial,
  };
}

const reserves = meta({
  id: "bcra.monetarias.1",
  title: "Reservas internacionales",
  unit: "millones de USD",
  publisher: "Banco Central de la República Argentina",
  sourceId: "bcra-monetarias",
  formula: "Stock of BCRA variable 1.",
  datasetUrl: "https://api.bcra.gob.ar/estadisticas/v4.0/Monetarias/1",
});

const blue = meta({
  id: "ad.dolar.blue",
  title: "Dólar blue",
  unit: "ARS por USD",
  publisher: "ArgentinaDatos, origen informal (no oficial)",
  sourceId: "argentinadatos",
  formula: "Informal retail quote.",
  group: "fx",
  datasetUrl: "https://argentinadatos.com/",
});

const index = {
  get(id: string) {
    if (id === reserves.id) return reserves;
    if (id === blue.id) return blue;
    return undefined;
  },
};

const widgets: WidgetSpec[] = [
  { id: "w1", kind: "chart", span: 2, series: [{ id: "bcra.monetarias.1" }], transform: "level", mark: "line" },
  { id: "w2", kind: "stat", span: 1, series: [{ id: "ad.dolar.blue" }], transform: "level", mark: "line" },
  { id: "w3", kind: "chart", span: 2, series: [{ id: "bcra.monetarias.1" }], transform: "level", mark: "line" },
];

test("print button copy is Spanish on es and English on en", () => {
  assert.equal(PRINT_COPY.es.button, "Imprimir / PDF");
  assert.equal(PRINT_COPY.en.button, "Print / PDF");
});

test("printReportMeta writes brand, view, range, vintage, generation date and permalink", () => {
  const metaEs = printReportMeta({
    locale: "es",
    viewTitle: "Panorama",
    from: "2024-01-01",
    to: "2024-01-31",
    vintage: "2026-12-18",
    generatedAt: "2026-12-29T18:17:00.000Z",
    permalink: "https://ciutatis.com/es/economia?vista=panorama&desde=2024-01-01&hasta=2024-01-31",
  });
  assert.equal(metaEs.brand, PRINT_BRAND);
  assert.equal(metaEs.viewTitle, "Panorama");
  assert.equal(metaEs.from, "2024-01-01");
  assert.equal(metaEs.to, "2024-01-31");
  assert.match(metaEs.rangeLabel, /2024/);
  assert.match(metaEs.rangeLabel, /–/);
  assert.equal(metaEs.vintage, "2026-12-18");
  assert.match(metaEs.vintageLabel, /2026/);
  assert.equal(metaEs.permalink, "https://ciutatis.com/es/economia?vista=panorama&desde=2024-01-01&hasta=2024-01-31");
  assert.match(metaEs.generatedLabel, /2026/);

  const metaEn = printReportMeta({
    locale: "en",
    viewTitle: "Overview",
    from: "2024-01-01",
    to: "2024-01-31",
    vintage: "2026-12-18",
    generatedAt: "2026-12-29T18:17:00.000Z",
    permalink: "https://ciutatis.com/economy?view=overview&from=2024-01-01&to=2024-01-31",
  });
  assert.equal(metaEn.reportLabel, "Executive report");
  assert.equal(metaEn.viewTitle, "Overview");
  assert.match(metaEn.rangeLabel, /Jan/);
});

test("printPermalink uses the canonical economy path of each language", () => {
  assert.equal(printPermalink("es", "?vista=panorama&desde=2024-01-01&hasta=2024-01-31"), "https://ciutatis.com/es/economia?vista=panorama&desde=2024-01-01&hasta=2024-01-31");
  assert.equal(printPermalink("en", "view=overview"), "https://ciutatis.com/economy?view=overview");
  assert.equal(printPermalink("es", ""), "https://ciutatis.com/es/economia");
});

test("formatGeneratedAt keeps an invalid stamp and writes an Argentina date otherwise", () => {
  assert.equal(formatGeneratedAt("ayer", "es"), "ayer");
  const written = formatGeneratedAt("2026-12-29T18:17:00.000Z", "en");
  assert.match(written, /2026/);
  assert.match(written, /ART|GMT-3|UTC-3|-03|Argentina/i);
});

test("visibleSeriesIds keeps the first appearance of each series", () => {
  assert.deepEqual(visibleSeriesIds(widgets), ["bcra.monetarias.1", "ad.dolar.blue"]);
});

test("printAppendix lists definitions, units and official sources in Spanish", () => {
  const appendix = printAppendix("es", widgets, index);
  assert.equal(appendix.title, "Apéndice metodológico");
  assert.equal(appendix.entries.length, 2);
  const first = appendix.entries[0];
  assert.equal(first?.id, "bcra.monetarias.1");
  assert.equal(first?.title, "Reservas brutas");
  assert.equal(first?.unit, "millones de USD");
  assert.equal(first?.source, "Banco Central de la República Argentina");
  assert.match(first?.definition ?? "", /variable 1 del BCRA/);
  assert.equal(first?.unofficial, false);
  const second = appendix.entries[1];
  assert.equal(second?.id, "ad.dolar.blue");
  assert.equal(second?.unofficial, true);
  assert.match(second?.definition ?? "", /informal|Ningún organismo público/i);
  assert.equal(appendix.extraSources.length, 0);
});

test("printAppendix lists definitions, units and official sources in English", () => {
  const appendix = printAppendix("en", widgets, index);
  assert.equal(appendix.title, "Methodological appendix");
  const first = appendix.entries[0];
  assert.equal(first?.title, "Reservas internacionales");
  assert.equal(first?.definition, "Stock of BCRA variable 1.");
  assert.equal(first?.unit, "millones de USD");
  assert.equal(first?.source, "Banco Central de la República Argentina");
  const second = appendix.entries[1];
  assert.match(second?.definition ?? "", /Informal retail quote|No public body publishes/);
});

test("printAppendix adds auction and debt-profile sources when those widgets are visible", () => {
  const extra: WidgetSpec[] = [
    { id: "a1", kind: "auctions", span: 2, series: [], transform: "level", mark: "line" },
    { id: "m1", kind: "maturities", span: 2, series: [], transform: "level", mark: "line" },
  ];
  const appendix = printAppendix("es", extra, index);
  assert.equal(appendix.entries.length, 0);
  assert.equal(appendix.extraSources.length, 2);
  assert.match(appendix.extraSources[0] ?? "", /Crédito Público|Finanzas/);
  assert.match(appendix.extraSources[1] ?? "", /Finanzas|deuda/);
});

test("print CSS hides chrome and paginates cards on a white page", () => {
  assert.match(globalsCss, /@import "\.\/economy\/print\.css"/);
  assert.match(printCss, /@media print/);
  assert.match(printCss, /\.no-print/);
  assert.match(printCss, /\.print-only/);
  assert.match(printCss, /\.skip-link/);
  assert.match(printCss, /\[role="dialog"\]/);
  assert.match(printCss, /break-inside:\s*avoid/);
  assert.doesNotMatch(printCss, /^\s*footer,/m);
  assert.match(printCss, /page-break-inside:\s*avoid/);
  assert.match(printCss, /print-color-adjust:\s*exact/);
  assert.match(printCss, /background:\s*#ffffff\s*!important/);
  assert.match(printCss, /color:\s*#1c1917\s*!important/);
  assert.match(printCss, /max-width:\s*100%\s*!important/);
  assert.match(printCss, /\.print-card svg/);
  assert.match(dashboard, /className="no-print contents"/);
  assert.match(dashboard, /<TimelineBar /);
  assert.doesNotMatch(dashboard, /CARD_GRID\} print-card/);
});

test("print header and appendix render only with print-only classes", () => {
  const header = printReportMeta({
    locale: "es",
    viewTitle: "Panorama",
    from: "2024-01-01",
    to: "2024-01-31",
    vintage: "2026-12-18",
    generatedAt: "2026-12-29T18:17:00.000Z",
    permalink: "https://ciutatis.com/es/economia?vista=panorama",
  });
  const headerHtml = renderToStaticMarkup(React.createElement(PrintReportHeader, { locale: "es", meta: header }));
  assert.match(headerHtml, /print-only/);
  assert.match(headerHtml, /Ciutatis/);
  assert.match(headerHtml, /Panorama/);
  assert.match(headerHtml, /https:\/\/ciutatis.com\/es\/economia\?vista=panorama/);
  assert.match(headerHtml, /Fecha de corte/);

  const appendixHtml = renderToStaticMarkup(
    React.createElement(PrintReportAppendix, { locale: "en", appendix: printAppendix("en", widgets, index) }),
  );
  assert.match(appendixHtml, /print-only/);
  assert.match(appendixHtml, /Methodological appendix/);
  assert.match(appendixHtml, /Banco Central de la República Argentina/);
  assert.match(appendixHtml, /millones de USD/);
});
