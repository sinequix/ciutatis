// CSV, JSON, SVG wrapper and filenames of the economy panel exports.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/export.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CIUTATIS_ATTRIBUTION,
  cardCsv,
  cardFilename,
  cardJson,
  cardPermalink,
  csvCell,
  csvComment,
  filterObservations,
  panelCsv,
  panelFilename,
  panelJson,
  safeFilename,
  wrapChartSvg,
  type CardExport,
  type PanelExport,
} from "./export";

const card: CardExport = {
  meta: {
    id: "w1",
    title: "Reservas internacionales",
    source: "BCRA",
    unit: "millones de USD",
    frequency: "D",
    vintage: "2026-12-18",
    attribution: CIUTATIS_ATTRIBUTION,
    url: "https://www.bcra.gob.ar/",
    permalink: "https://ciutatis.com/es/economia?series=bcra.monetarias.1&desde=2024-01-01&hasta=2024-01-31",
    from: "2024-01-01",
    to: "2024-01-31",
  },
  observations: [
    {
      series: "bcra.monetarias.1",
      label: "Reservas internacionales",
      unit: "millones de USD",
      period: "2024-01-02",
      value: 23000.5,
      publisher: "BCRA",
    },
    {
      series: "bcra.monetarias.1",
      label: "=Reservas",
      unit: "millones de USD",
      period: "2024-01-03",
      value: -12.25,
      publisher: "+BCRA",
    },
    {
      series: "bcra.monetarias.1",
      label: "Reservas, brutas",
      unit: "millones de USD",
      period: "2023-12-29",
      value: 1,
      publisher: "BCRA",
    },
    {
      series: "bcra.monetarias.1",
      label: "Reservas internacionales",
      unit: "millones de USD",
      period: "2024-02-01",
      value: 2,
      publisher: "BCRA",
    },
  ],
};

test("csvCell quotes commas and quotes, and leaves finite numbers as numbers", () => {
  assert.equal(csvCell("plain"), "plain");
  assert.equal(csvCell('a "quoted"'), '"a ""quoted"""');
  assert.equal(csvCell("a,b"), '"a,b"');
  assert.equal(csvCell(23000.5), "23000.5");
  assert.equal(csvCell(-12.25), "-12.25");
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(Number.NaN), "");
});

test("csvCell defuses spreadsheet formulas that start with = + - or @", () => {
  assert.equal(csvCell("=1+1"), "'=1+1");
  assert.equal(csvCell("+SUM(A1)"), "'+SUM(A1)");
  assert.equal(csvCell("-CMD"), "'-CMD");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("\t=1+1"), "'\t=1+1");
});

test("csvComment writes the required metadata keys and defuses a formula value", () => {
  assert.equal(csvComment("series", "w1"), "# series: w1");
  assert.equal(csvComment("source", "BCRA"), "# source: BCRA");
  assert.equal(csvComment("unit", "millones de USD"), "# unit: millones de USD");
  assert.equal(csvComment("vintage", "2026-12-18"), "# vintage: 2026-12-18");
  assert.equal(csvComment("url", "https://www.bcra.gob.ar/"), "# url: https://www.bcra.gob.ar/");
  assert.equal(csvComment("source", "=HYPERLINK()"), "# source: '=HYPERLINK()");
  assert.equal(csvComment("title", "Line\nbreak"), "# title: Line break");
});

test("filterObservations keeps only the active from/to range", () => {
  const kept = filterObservations(card.observations, "2024-01-01", "2024-01-31");
  assert.deepEqual(
    kept.map((row) => row.period),
    ["2024-01-02", "2024-01-03"],
  );
  const swapped = filterObservations(card.observations, "2024-01-31", "2024-01-01");
  assert.equal(swapped.length, 2);
});

test("card CSV starts with commented metadata, then escaped rows in range", () => {
  const ranged: CardExport = { ...card, observations: filterObservations(card.observations, card.meta.from, card.meta.to) };
  const csv = cardCsv(ranged);
  const lines = csv.trimEnd().split("\n");
  assert.equal(lines[0], "# series: w1");
  assert.equal(lines[1], "# source: BCRA");
  assert.equal(lines[2], "# unit: millones de USD");
  assert.equal(lines[3], "# vintage: 2026-12-18");
  assert.equal(lines[4], "# url: https://www.bcra.gob.ar/");
  assert.match(csv, /^# attribution: Ciutatis$/m);
  assert.match(csv, /^series,label,unit,period,value,publisher$/m);
  assert.match(csv, /bcra\.monetarias\.1,'=Reservas,millones de USD,2024-01-03,-12\.25,'\+BCRA/);
  assert.doesNotMatch(csv, /2023-12-29/);
  assert.doesNotMatch(csv, /2024-02-01/);
  assert.match(csv, /"Reservas, brutas"|Reservas internacionales/);
});

test("card JSON keeps meta fields and observations", () => {
  const ranged: CardExport = { ...card, observations: filterObservations(card.observations, card.meta.from, card.meta.to) };
  const parsed = JSON.parse(cardJson(ranged)) as CardExport;
  assert.equal(parsed.meta.id, "w1");
  assert.equal(parsed.meta.title, "Reservas internacionales");
  assert.equal(parsed.meta.source, "BCRA");
  assert.equal(parsed.meta.unit, "millones de USD");
  assert.equal(parsed.meta.frequency, "D");
  assert.equal(parsed.meta.vintage, "2026-12-18");
  assert.equal(parsed.meta.attribution, "Ciutatis");
  assert.equal(parsed.meta.url, "https://www.bcra.gob.ar/");
  assert.match(parsed.meta.permalink, /series=bcra\.monetarias\.1/);
  assert.equal(parsed.observations.length, 2);
  assert.equal(parsed.observations[0]?.period, "2024-01-02");
  assert.equal(parsed.observations[1]?.value, -12.25);
});

test("panel CSV and JSON consolidate every visible card", () => {
  const ranged: CardExport = { ...card, observations: filterObservations(card.observations, card.meta.from, card.meta.to) };
  const panel: PanelExport = {
    meta: {
      title: "Argentina - Indicadores Económicos",
      vintage: "2026-12-18",
      attribution: CIUTATIS_ATTRIBUTION,
      permalink: "https://ciutatis.com/es/economia?desde=2024-01-01&hasta=2024-01-31",
      from: "2024-01-01",
      to: "2024-01-31",
      locale: "es",
    },
    cards: [ranged],
  };
  const csv = panelCsv(panel);
  assert.match(csv, /^# panel: Argentina - Indicadores Económicos$/m);
  assert.match(csv, /^# vintage: 2026-12-18$/m);
  assert.match(csv, /^widget,title,series,label,unit,period,value,publisher$/m);
  assert.match(csv, /^w1,Reservas internacionales,bcra\.monetarias\.1,/m);
  const parsed = JSON.parse(panelJson(panel)) as PanelExport;
  assert.equal(parsed.cards.length, 1);
  assert.equal(parsed.meta.attribution, "Ciutatis");
  assert.equal(parsed.cards[0]?.observations.length, 2);
});

test("wrapChartSvg writes explicit size, a solid background, the title and Ciutatis", () => {
  const inner = '<svg width="320" height="180" role="img"><path d="M0,0L10,10" stroke="var(--ink)"/></svg>';
  const wrapped = wrapChartSvg({
    svg: inner,
    width: 320,
    height: 180,
    title: 'Reservas <BCRA> & "hoy"',
    source: "BCRA",
  });
  assert.match(wrapped, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="320" height="260"/);
  assert.match(wrapped, /<rect width="320" height="260" fill="#fafaf9"\/>/);
  assert.match(wrapped, /Reservas &lt;BCRA&gt; &amp; &quot;hoy&quot;/);
  assert.match(wrapped, /BCRA · Ciutatis/);
  assert.match(wrapped, /<path d="M0,0L10,10" stroke="var\(--ink\)"\/>/);
  assert.doesNotMatch(wrapped, /<svg width="320" height="180"/);
});

test("safe filenames drop path characters and keep a usable fallback", () => {
  assert.equal(safeFilename("ciutatis-w1-2024-01-01-2024-01-31", "csv"), "ciutatis-w1-2024-01-01-2024-01-31.csv");
  assert.equal(safeFilename("../etc/passwd", "json"), "etc-passwd.json");
  assert.equal(safeFilename("Reservas / BCRA", ".PNG"), "reservas-bcra.png");
  assert.equal(safeFilename("@@@", "csv"), "ciutatis-export.csv");
  assert.equal(cardFilename({ id: "w1", from: "2024-01-01", to: "2024-01-31" }, "svg"), "ciutatis-w1-2024-01-01-2024-01-31.svg");
  assert.equal(panelFilename({ from: "2024-01-01", to: "2024-01-31" }, "json"), "ciutatis-economia-2024-01-01-2024-01-31.json");
});

test("card permalink restores the series and the day range", () => {
  assert.equal(
    cardPermalink("es", { seriesId: "bcra.monetarias.1", from: "2024-01-01", to: "2024-01-31" }),
    "https://ciutatis.com/es/economia?series=bcra.monetarias.1&desde=2024-01-01&hasta=2024-01-31",
  );
  assert.equal(
    cardPermalink("en", { seriesId: null, from: "2024-01-01", to: "2024-01-31" }),
    "https://ciutatis.com/economy?from=2024-01-01&to=2024-01-31",
  );
});
