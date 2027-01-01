import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  calculateEconomy,
  CALCULATOR_IPC_ID,
  CALCULATOR_MEP_FX_ID,
  CALCULATOR_OFFICIAL_FX_ID,
  isoDay,
  SeriesIndex,
  withoutSeries,
  type CalculatorCurrency,
  type CalculatorMode,
  type PackedSnapshot,
} from "@ciutatis/economy";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CALCULATOR_COPY,
  CALCULATOR_DEFAULTS,
  calculatorCoverage,
  calculatorPresets,
  formatCalculatorResult,
  parseCalculatorAmount,
  summarizeCalculator,
  type CalculatorInputs,
} from "./calculator-ui";

Object.assign(globalThis, { React });
const { CalculatorPanel } = await import("./Calculator");

const packed = JSON.parse(readFileSync(new URL("../../../../packages/economy/snapshots/panel.json", import.meta.url), "utf8")) as PackedSnapshot;
const index = new SeriesIndex(packed);

/** The last day the snapshot has for a series. The tests read it, so a refresh of the snapshot does not break them. */
function lastDay(id: string): string {
  const bounds = index.bounds(id);
  assert.ok(bounds, `${id} is in the snapshot`);
  return isoDay(bounds.to);
}

function firstDay(id: string): string {
  const bounds = index.bounds(id);
  assert.ok(bounds, `${id} is in the snapshot`);
  return isoDay(bounds.from);
}

function render(inputs: CalculatorInputs, locale: "es" | "en" = "es"): string {
  return renderToStaticMarkup(React.createElement(CalculatorPanel, { index, locale, inputs, onInputs: () => {} }));
}

const EVERY_CASE: [CalculatorMode, CalculatorCurrency][] = [
  ["ipc", "ARS"],
  ["ipc", "USD"],
  ["official", "ARS"],
  ["official", "USD"],
  ["mep", "ARS"],
  ["mep", "USD"],
];

test("the calculation ends on the last day that every series of the mode has", () => {
  assert.deepEqual(calculatorCoverage(index, "ipc", "ARS"), { from: firstDay(CALCULATOR_IPC_ID), to: lastDay(CALCULATOR_IPC_ID) });
  assert.deepEqual(calculatorCoverage(index, "official", "ARS"), { from: firstDay(CALCULATOR_OFFICIAL_FX_ID), to: lastDay(CALCULATOR_OFFICIAL_FX_ID) });
  assert.deepEqual(calculatorCoverage(index, "mep", "USD"), { from: firstDay(CALCULATOR_MEP_FX_ID), to: lastDay(CALCULATOR_MEP_FX_ID) });
  // An amount in dollars under the CPI reads two series: the range is what both have.
  const both = calculatorCoverage(index, "ipc", "USD");
  assert.ok(both);
  assert.equal(both.from, [firstDay(CALCULATOR_IPC_ID), firstDay(CALCULATOR_OFFICIAL_FX_ID)].sort().at(-1));
  assert.equal(both.to, [lastDay(CALCULATOR_IPC_ID), lastDay(CALCULATOR_OFFICIAL_FX_ID)].sort()[0]);
});

test("a mode whose series is not in the snapshot has no range", () => {
  const without = new SeriesIndex(withoutSeries(packed, new Set([CALCULATOR_OFFICIAL_FX_ID])));
  assert.equal(calculatorCoverage(without, "official", "ARS"), null);
  // The CPI alone is still there. With an amount in dollars it needs the official rate too.
  assert.ok(calculatorCoverage(without, "ipc", "ARS"));
  assert.equal(calculatorCoverage(without, "ipc", "USD"), null);
  // The panel then names the missing series. It does not call the dates wrong.
  const html = renderToStaticMarkup(
    React.createElement(CalculatorPanel, { index: without, locale: "es", inputs: { ...CALCULATOR_DEFAULTS, mode: "official" }, onInputs: () => {} }),
  );
  assert.ok(html.includes(CALCULATOR_COPY.es.missingSeries));
  // The end-date field is empty: it does not show the start date as if a person chose it.
  assert.equal(html.split(`value="${CALCULATOR_DEFAULTS.from}"`).length - 1, 1);
});

test("with no end date of the person's own, no mode asks a series for a day it does not have", () => {
  for (const [mode, currency] of EVERY_CASE) {
    const coverage = calculatorCoverage(index, mode, currency);
    assert.ok(coverage, `${mode} ${currency}`);
    const result = calculateEconomy(index, { amount: 1000, currency, mode, from: CALCULATOR_DEFAULTS.from, to: coverage.to });
    assert.equal(result.ok, true, `${mode} ${currency}`);
    if (!result.ok) continue;
    for (const citation of result.citations) assert.equal(citation.outOfRange, false, `${mode} ${currency} ${citation.seriesId}`);
  }
  // The calendar's today is what the calculator used before: the snapshot is newer than the last CPI month.
  const late = calculateEconomy(index, { amount: 1000, currency: "ARS", mode: "ipc", from: CALCULATOR_DEFAULTS.from, to: index.vintage });
  assert.equal(late.ok, true);
  if (late.ok && index.vintage > lastDay(CALCULATOR_IPC_ID)) assert.equal(late.citations.at(-1)?.outOfRange, true);
});

test("the summary gives one figure to read first, in the currency of the result", () => {
  const to = lastDay(CALCULATOR_IPC_ID);
  const ipc = calculateEconomy(index, { amount: 1000, currency: "ARS", mode: "ipc", from: "2023-12-01", to });
  assert.equal(ipc.ok, true);
  if (!ipc.ok) return;
  const summary = summarizeCalculator(ipc, "es");
  assert.equal(summary.label, CALCULATOR_COPY.es.updatedAmount);
  assert.equal(summary.unit, "ARS");
  assert.ok(Math.abs((parseCalculatorAmount(summary.value) ?? 0) - ipc.updatedAmount) < 0.006, summary.value);
  assert.match(summary.caption, /^1\.000,00 ARS · dic 2023 → /);
  assert.deepEqual(
    summary.stats.map((stat) => stat.label),
    [CALCULATOR_COPY.es.totalChange, CALCULATOR_COPY.es.monthlyRate, CALCULATOR_COPY.es.factor],
  );
  assert.match(summary.stats[0]?.value ?? "", /^\+/);

  const pesos = calculateEconomy(index, { amount: 1000, currency: "ARS", mode: "official", from: "2023-12-01", to: lastDay(CALCULATOR_OFFICIAL_FX_ID) });
  assert.equal(pesos.ok, true);
  if (!pesos.ok || !pesos.fx) return;
  const toDollars = summarizeCalculator(pesos, "en");
  assert.equal(toDollars.label, CALCULATOR_COPY.en.usdAtDest);
  assert.equal(toDollars.unit, "USD");
  assert.equal(toDollars.stats[0]?.label, CALCULATOR_COPY.en.usdAtOrigin);
  // The rate this snapshot cannot work out is a note under the figures, not a figure.
  assert.equal(toDollars.stats.some((stat) => stat.label === CALCULATOR_COPY.en.realFx), pesos.fx.realExchange.available);

  // Dollars under the CPI: the one path with an exchange rate and the CPI. The result is in pesos, and the pesos at the start are the first figure.
  const both = calculatorCoverage(index, "ipc", "USD");
  assert.ok(both);
  const mixed = calculateEconomy(index, { amount: 100, currency: "USD", mode: "ipc", from: "2023-12-01", to: both.to });
  assert.equal(mixed.ok, true);
  if (!mixed.ok) return;
  const updated = summarizeCalculator(mixed, "es");
  assert.equal(updated.label, CALCULATOR_COPY.es.updatedAmount);
  assert.equal(updated.unit, "ARS");
  assert.match(updated.caption, /^100,00 USD · dic 2023 → /);
  assert.deepEqual(
    updated.stats.map((stat) => stat.label),
    [CALCULATOR_COPY.es.arsAtOrigin, CALCULATOR_COPY.es.totalChange, CALCULATOR_COPY.es.monthlyRate, CALCULATOR_COPY.es.factor],
  );
  assert.ok(Math.abs((parseCalculatorAmount(updated.stats[0]?.value.replace(" ARS", "") ?? "") ?? 0) - mixed.originArs) < 0.006);

  const dollars = calculateEconomy(index, { amount: 100, currency: "USD", mode: "mep", from: "2023-12-01", to: lastDay(CALCULATOR_MEP_FX_ID) });
  assert.equal(dollars.ok, true);
  if (!dollars.ok) return;
  const toPesos = summarizeCalculator(dollars, "es");
  assert.equal(toPesos.label, CALCULATOR_COPY.es.arsAtDest);
  assert.equal(toPesos.unit, "ARS");
  assert.equal(toPesos.stats[0]?.label, CALCULATOR_COPY.es.arsAtOrigin);
});

test("the panel opens on a result with no out-of-range note, and keeps the sources behind a disclosure", () => {
  const html = render(CALCULATOR_DEFAULTS);
  assert.doesNotMatch(html, /fuera del rango/);
  assert.doesNotMatch(html, /se pidió/);
  // The end date field shows the day the calculation ends on.
  assert.ok(html.includes(`value="${lastDay(CALCULATOR_IPC_ID)}"`));
  assert.ok(html.includes(CALCULATOR_COPY.es.updatedAmount));
  // The series id is on the page once, inside the closed disclosure, for each of the two dates.
  assert.match(html, /<details[^>]*>/);
  assert.doesNotMatch(html, /<details[^>]*\bopen\b/);
  assert.ok(html.indexOf(CALCULATOR_IPC_ID) > html.indexOf("<details"));
  assert.equal(html.split(CALCULATOR_IPC_ID).length - 1, 2);
});

test("a date of the person's own outside the data still says so", () => {
  const html = render({ ...CALCULATOR_DEFAULTS, to: "2099-01-01" });
  assert.match(html, /fuera del rango/);
});

test("an end date that is half typed stays as typed, and the panel asks for a real date", () => {
  // The field reports "" while a part of the date is empty. The last day with data must not come back by itself.
  const html = render({ ...CALCULATOR_DEFAULTS, to: "" });
  assert.ok(html.includes(CALCULATOR_COPY.es.invalidDate));
  assert.equal(html.includes(`value="${lastDay(CALCULATOR_IPC_ID)}"`), false);
  assert.doesNotMatch(html, /<details/);
});

test("the panel says what is wrong with an amount, and gives no figure for it", () => {
  const html = render({ ...CALCULATOR_DEFAULTS, amountText: "abc" }, "en");
  assert.ok(html.includes(CALCULATOR_COPY.en.invalidAmount));
  assert.doesNotMatch(html, /<details/);
});

test("calculator presets cover one year back, January 2024 and December 2023", () => {
  const presets = calculatorPresets("2026-12-18");
  assert.deepEqual(
    presets.map((item) => item.id),
    ["year", "jan2024", "dec2023"],
  );
  assert.equal(presets[0]?.from, "2025-12-18");
  assert.equal(presets[0]?.to, "2026-12-18");
  assert.equal(presets[1]?.from, "2024-01-01");
  assert.equal(presets[1]?.to, "2026-12-18");
  assert.equal(presets[2]?.from, "2023-12-01");
  assert.equal(presets[2]?.to, "2026-12-18");
  assert.equal(CALCULATOR_COPY.es.presets.year, "Hace 1 año");
  assert.equal(CALCULATOR_COPY.es.presets.jan2024, "Ene 2024");
  assert.equal(CALCULATOR_COPY.es.presets.dec2023, "Dic 2023");
  assert.equal(CALCULATOR_COPY.en.presets.year, "1 year ago");
});

test("parseCalculatorAmount accepts a positive number and rejects empty or invalid text", () => {
  assert.equal(parseCalculatorAmount("1000"), 1000);
  assert.equal(parseCalculatorAmount("1.000,5"), 1000.5);
  assert.equal(parseCalculatorAmount("1,000.5"), 1000.5);
  assert.equal(parseCalculatorAmount(""), null);
  assert.equal(parseCalculatorAmount("0"), null);
  assert.equal(parseCalculatorAmount("-3"), null);
  assert.equal(parseCalculatorAmount("abc"), null);
});

test("the copied IPC result cites the INDEC series, the factor and the dates used", () => {
  const result = calculateEconomy(index, {
    amount: 1000,
    currency: "ARS",
    mode: "ipc",
    from: "2023-12-01",
    to: "2024-01-01",
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const text = formatCalculatorResult(result, "es");
  assert.match(text, /sspm\.148\.3_INIVELNAL_DICI_M_26/);
  assert.match(text, /INDEC/);
  assert.match(text, /2023-12-01/);
  assert.match(text, /2024-01-01/);
  assert.match(text, /1[.\s]?206|1206/);
  const english = formatCalculatorResult(result, "en");
  assert.match(english, /Updated amount/);
  assert.match(english, /INDEC/);
});

test("the English FX copy translates the missing US CPI warning", () => {
  const result = calculateEconomy(index, {
    amount: 1000,
    currency: "ARS",
    mode: "official",
    from: "2023-12-01",
    to: "2024-01-02",
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const english = formatCalculatorResult(result, "en");
  assert.match(english, /The panel has no US CPI series/);
  assert.doesNotMatch(english, /El panel no tiene/);
});

test("the copied FX result cites the official series and the missing US CPI degradation", () => {
  const result = calculateEconomy(index, {
    amount: 1000,
    currency: "ARS",
    mode: "official",
    from: "2023-12-01",
    to: "2024-01-02",
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const text = formatCalculatorResult(result, "es");
  assert.match(text, /bcra\.monetarias\.4/);
  assert.match(text, /Banco Central/);
  assert.match(text, /IPC de EE\.UU/);
});
