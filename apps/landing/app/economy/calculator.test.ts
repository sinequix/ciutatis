import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { calculateEconomy, SeriesIndex, type PackedSnapshot } from "@ciutatis/economy";
import {
  CALCULATOR_COPY,
  calculatorPresets,
  formatCalculatorResult,
  parseCalculatorAmount,
} from "./calculator-ui";

const packed = JSON.parse(readFileSync(new URL("../../../../packages/economy/snapshots/panel.json", import.meta.url), "utf8")) as PackedSnapshot;
const index = new SeriesIndex(packed);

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
