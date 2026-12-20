import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { assist, assistWithModel, formulaFromText, messageClauses, refColumn, refFrequency, refTitle, refUnit, FORMULA_UNIT, type AssistantContext, type GuideModel } from "./assistant.js";
import { applyActions, normalizeWidget, seriesRefIds, seriesRefKey, type DashboardAction, type DashboardState, type SeriesRef, type WidgetDraft } from "./dashboard.js";
import type { DecisionAnswers } from "./decision.js";
import { MAX_FORMULA_CHARS, evaluateFormula, formatFormula, formulaIds, parseFormula, type FormulaNode } from "./formula.js";
import { SeriesIndex } from "./pack.js";
import type { Column } from "./transform.js";
import type { Frequency } from "./types.js";

/** Days since the epoch of the first day of a month, the way monthly series are dated. */
const month = (year: number, monthOfYear: number) => Math.floor(Date.UTC(year, monthOfYear - 1, 1) / 86_400_000);

function parsed(text: string): FormulaNode {
  const result = parseFormula(text);
  assert.equal(result.ok, true, `${text}: ${result.ok ? "" : result.error}`);
  return (result as { node: FormulaNode }).node;
}

/** Evaluates over hand-written columns. */
function run(text: string, data: Record<string, { frequency: Frequency; days: number[]; values: number[] }>) {
  return evaluateFormula(
    parsed(text),
    (id): Column | undefined => data[id],
    (id) => data[id]?.frequency,
  );
}

const months = Array.from({ length: 14 }, (_, position) => month(2024 + Math.floor(position / 12), (position % 12) + 1));

describe("formula text", () => {
  it("reads arithmetic with the usual precedence and keeps the reader's grouping", () => {
    assert.equal(formatFormula(parsed("[a] - [b] / [c]")), "[a] - [b] / [c]");
    assert.equal(formatFormula(parsed("([a] - [b]) / [c] * 100")), "([a] - [b]) / [c] * 100");
    assert.equal(formatFormula(parsed("[a] - ([b] - [c])")), "[a] - ([b] - [c])");
    assert.equal(formatFormula(parsed("[a] / ([b] * [c])")), "[a] / ([b] * [c])");
    assert.equal(formatFormula(parsed("  ma( [a] ,12 )/lag([a],12)  ")), "ma([a], 12) / lag([a], 12)");
    assert.deepEqual(formulaIds(parsed("([b] - [a]) / [b] + [c]")), ["b", "a", "c"]);
  });

  it("writes a formula back in a spelling that parses to the same formula", () => {
    for (const text of ["([a] - [b]) / [c] * 100", "-[a] + 2.5", "[a] ^ 2 / [b]", "max([a], [b]) - min([a], 0)", "yoy(ma([a], 3))", "[a] - ([b] + [c]) * 2", "change([sspm.74.3_IET_0_M_16], 12)"]) {
      const once = formatFormula(parsed(text));
      assert.equal(formatFormula(parsed(once)), once, text);
    }
  });

  it("names the series by a caller's label", () => {
    assert.equal(formatFormula(parsed("([x] - [y]) / [y]"), (id) => id.toUpperCase()), "(X - Y) / Y");
  });

  it("refuses what is not a formula over series, and says why", () => {
    for (const text of ["", "2 + 2", "[a] +", "([a] - [b]", "[a] [b]", "ma([a])", "ma([a], [b])", "ma([a], 0)", "ma([a], 1501)", "ma([a], 1.5)", "run([a])", "[a]; drop", "[a b]", "alert(1)", "[a] && [b]", "[a] / [a].constructor"]) {
      const result = parseFormula(text);
      assert.equal(result.ok, false, text);
      if (!result.ok) assert.ok(result.error.length > 0, text);
    }
  });

  it("holds the limits on length, on how many parts and on how many series", () => {
    assert.equal(parseFormula(`[a] + ${"1 + ".repeat(120)}1`).ok, false);
    assert.equal(parseFormula(`[a] + ${"1".repeat(MAX_FORMULA_CHARS)}`).ok, false);
    assert.equal(parseFormula("[a] + [b] + [c] + [d] + [e] + [f]").ok, true);
    assert.equal(parseFormula("[a] + [b] + [c] + [d] + [e] + [f] + [g]").ok, false);
    // Parentheses alone add no part: the length limit is what bounds how deep they nest.
    assert.equal(parseFormula(`${"(".repeat(70)}[a]${")".repeat(70)}`).ok, true);
  });
});

describe("formula values", () => {
  const a = { frequency: "M" as const, days: months, values: months.map((_, position) => 100 + position * 10) };
  const b = { frequency: "M" as const, days: months, values: months.map((_, position) => 50 + position) };

  it("computes period by period", () => {
    const result = run("([a] - [b]) / [b] * 100", { a, b });
    assert.equal(result?.frequency, "M");
    assert.deepEqual(result?.days, months);
    assert.equal(result?.values[0], 100);
    assert.ok(Math.abs((result?.values[13] ?? 0) - ((230 - 63) / 63) * 100) < 1e-9);
  });

  it("counts windows in periods and gives nothing until a window is full", () => {
    const mean = run("ma([a], 3)", { a });
    assert.deepEqual(mean?.days, months.slice(2));
    assert.deepEqual(mean?.values.slice(0, 2), [110, 120]);
    const total = run("sum([a], 12)", { a });
    assert.deepEqual(total?.days, months.slice(11));
    assert.equal(total?.values[0], 12 * 100 + 10 * 66);
    assert.deepEqual(run("lag([a], 12)", { a })?.values, [100, 110]);
    assert.deepEqual(run("diff([a])", { a })?.values, Array.from({ length: 13 }, () => 10));
    // Month 13 is 220 against 100 a year before, month 14 is 230 against 110.
    for (const text of ["change([a], 12)", "yoy([a])"]) {
      const values = run(text, { a })?.values ?? [];
      assert.equal(values.length, 2, text);
      assert.ok(Math.abs((values[0] ?? 0) - 120) < 1e-9, text);
      assert.ok(Math.abs((values[1] ?? 0) - (230 / 110 - 1) * 100) < 1e-9, text);
    }
    assert.equal(run("cumsum([a])", { a })?.values[2], 330);
    const based = run("index([a])", { a })?.values ?? [];
    assert.equal(based[0], 100);
    assert.ok(Math.abs((based[1] ?? 0) - 110) < 1e-9);
  });

  it("drops the days where the arithmetic has no answer", () => {
    const zero = { frequency: "M" as const, days: months.slice(0, 3), values: [0, 2, 4] };
    const top = { frequency: "M" as const, days: months.slice(0, 3), values: [8, 8, 8] };
    const ratio = run("[top] / [zero]", { top, zero });
    assert.deepEqual(ratio?.days, months.slice(1, 3));
    assert.deepEqual(ratio?.values, [4, 2]);
    const negative = { frequency: "M" as const, days: months.slice(0, 3), values: [-1, 1, Math.E] };
    assert.deepEqual(run("log([negative])", { negative })?.days, months.slice(1, 3));
    assert.deepEqual(run("sqrt([negative])", { negative })?.days, months.slice(1, 3));
  });

  it("leaves out a window that has a missing period inside", () => {
    const gappy = { frequency: "M" as const, days: months.slice(0, 6), values: [1, 2, 0, 4, 5, 6] };
    const one = { frequency: "M" as const, days: months.slice(0, 6), values: [1, 1, 1, 1, 1, 1] };
    // The third month has no ratio, so no three-month mean holds it.
    const mean = run("ma([one] / [gappy], 3)", { one, gappy });
    assert.deepEqual(mean?.days, [months[5]]);
  });

  it("evaluates on the calendar of the least frequent series and reads the others at or before each day", () => {
    const daily = {
      frequency: "D" as const,
      days: [month(2024, 1) - 2, month(2024, 1) + 1, month(2024, 2) - 1, month(2024, 3) - 20],
      values: [7, 8, 9, 10],
    };
    const monthly = { frequency: "M" as const, days: [month(2024, 1), month(2024, 2), month(2024, 3)], values: [100, 200, 300] };
    const result = run("[monthly] / [daily]", { monthly, daily });
    assert.equal(result?.frequency, "M");
    // 1 January reads the quote of two days before; 1 February reads the day before; 1 March has no quote close enough.
    assert.deepEqual(result?.days, [month(2024, 1), month(2024, 2)]);
    assert.deepEqual(result?.values, [100 / 7, 200 / 9]);
  });

  it("gives nothing when a series is not there", () => {
    assert.equal(run("[a] + [missing]", { a }), null);
  });
});

describe("formula statistics", () => {
  const twelve = months.slice(0, 12);
  const near = (actual: number | undefined, expected: number, tolerance = 1e-9) =>
    assert.ok(actual !== undefined && Math.abs(actual - expected) < tolerance, `${actual} is not ${expected}`);

  it("finds the highest and the lowest of a window, and of everything up to each date", () => {
    const x = { frequency: "M" as const, days: twelve.slice(0, 6), values: [3, 5, 2, 4, 1, 6] };
    // The first window ends at the third month.
    assert.deepEqual(run("high([x], 3)", { x })?.days, twelve.slice(2, 6));
    assert.deepEqual(run("high([x], 3)", { x })?.values, [5, 5, 4, 6]);
    assert.deepEqual(run("low([x], 3)", { x })?.values, [2, 2, 1, 1]);
    // The all-time high and low as they stood at each date, from the first one.
    assert.deepEqual(run("cummax([x])", { x })?.values, [3, 5, 5, 5, 5, 6]);
    assert.deepEqual(run("cummin([x])", { x })?.values, [3, 3, 2, 2, 1, 1]);
    // How far below its all-time high the series is.
    assert.deepEqual(
      run("([x] / cummax([x]) - 1) * 100", { x })?.values.map((value) => Math.round(value)),
      [0, 0, -60, -20, -80, 0],
    );
    // A window of one period is the series, and a window that asks for none is not a formula.
    assert.deepEqual(run("high([x], 1)", { x })?.values, x.values);
  });

  it("measures the spread of a window and how far the last value is from its mean", () => {
    const x = { frequency: "M" as const, days: twelve.slice(0, 5), values: [2, 4, 4, 4, 6] };
    const spread = run("std([x], 3)", { x });
    assert.deepEqual(spread?.days, twelve.slice(2, 5));
    // 2, 4, 4: mean 10/3, sample variance 4/3.
    near(spread?.values[0], Math.sqrt(4 / 3));
    assert.equal(spread?.values[1], 0);
    const score = run("zscore([x], 3)", { x });
    // A window that does not move has no score, so the middle month is left out.
    assert.deepEqual(score?.days, [twelve[2], twelve[4]]);
    near(score?.values[1], (6 - 14 / 3) / Math.sqrt(4 / 3));
  });

  it("correlates two series over a moving window and gives the slope of one on the other", () => {
    const x = { frequency: "M" as const, days: twelve.slice(0, 6), values: [1, 2, 3, 4, 5, 6] };
    const y = { frequency: "M" as const, days: twelve.slice(0, 6), values: [3, 5, 7, 9, 8, 7] };
    const together = run("corr([y], [x], 4)", { x, y });
    assert.deepEqual(together?.days, twelve.slice(3, 6));
    near(together?.values[0], 1);
    assert.ok((together?.values[2] ?? 1) < 0);
    const slope = run("beta([y], [x], 4)", { x, y });
    // y = 1 + 2x over the first four months.
    near(slope?.values[0], 2);
    // The order matters: the slope of x on y is the inverse there.
    near(run("beta([x], [y], 4)", { x, y })?.values[0], 0.5);
  });

  it("draws the straight line that fits a series", () => {
    const x = { frequency: "M" as const, days: twelve.slice(0, 8), values: [10, 13, 16, 19, 22, 25, 28, 31] };
    const line = run("trend([x])", { x });
    assert.deepEqual(line?.days, twelve.slice(0, 8));
    line?.values.forEach((value, position) => near(value, 10 + 3 * position, 1e-6));
    const bumpy = { frequency: "M" as const, days: twelve.slice(0, 8), values: [10, 14, 15, 20, 21, 26, 27, 32] };
    const gap = run("[bumpy] - trend([bumpy])", { bumpy });
    // What is left around a least-squares line adds up to nothing.
    near(gap?.values.reduce((total, value) => total + value, 0), 0, 1e-6);
  });

  it("fits one series on others and gives what the fit leaves out", () => {
    const a = { frequency: "M" as const, days: twelve, values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] };
    const b = { frequency: "M" as const, days: twelve, values: [5, 3, 8, 1, 9, 2, 7, 4, 6, 0, 3, 8] };
    const noise = [0.2, -0.1, 0.05, -0.2, 0.1, 0.15, -0.05, -0.15, 0.1, -0.1, 0.05, -0.05];
    const y = { frequency: "M" as const, days: twelve, values: a.values.map((value, position) => 4 + 2 * value - 3 * (b.values[position] as number) + (noise[position] as number)) };
    const fitted = run("fit([y], [a], [b])", { y, a, b });
    const left = run("resid([y], [a], [b])", { y, a, b });
    assert.equal(fitted?.values.length, 12);
    fitted?.values.forEach((value, position) => near(value + (left?.values[position] ?? Number.NaN), y.values[position] as number, 1e-6));
    assert.ok((left?.values ?? []).every((value) => Math.abs(value) < 0.3));
    near(left?.values.reduce((total, value) => total + value, 0), 0, 1e-6);
  });

  it("gives nothing when the fit has no single answer", () => {
    const a = { frequency: "M" as const, days: twelve, values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] };
    const twice = { frequency: "M" as const, days: twelve, values: a.values.map((value) => value * 2 + 1) };
    const y = { frequency: "M" as const, days: twelve, values: [3, 1, 4, 1, 5, 9, 2, 6, 5, 3, 5, 8] };
    // One explaining series is the other on another scale.
    assert.deepEqual(run("fit([y], [a], [twice])", { y, a, twice })?.values, []);
    // Five months are too few to fit anything.
    const short = { frequency: "M" as const, days: twelve.slice(0, 5), values: [1, 2, 4, 3, 5] };
    assert.deepEqual(run("trend([short])", { short })?.values, []);
  });

  it("checks how many arguments each takes and that the window comes last", () => {
    assert.equal(parseFormula("corr([a], [b], 12)").ok, true);
    assert.equal(parseFormula("fit([y], [a], [b], [c], [d])").ok, true);
    assert.equal(parseFormula("corr([a], [b])").ok, false);
    assert.equal(parseFormula("corr([a], 12, [b])").ok, false);
    assert.equal(parseFormula("fit([y])").ok, false);
    assert.equal(parseFormula("fit([y], [a], [b], [c], [d], [e])").ok, false);
    assert.equal(parseFormula("trend([a], 12)").ok, false);
    assert.equal(formatFormula(parsed("beta( [y],[x] ,24)")), "beta([y], [x], 24)");
  });
});

const index = new SeriesIndex(JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")));
const TODAY = "2026-12-18";
const blank: DashboardState = { version: 1, range: { from: "2020-01-01", to: TODAY }, compare: null, widgets: [] };
const context: AssistantContext = { index, state: blank, locale: "es", today: TODAY, extent: { from: "1992-01-01", to: TODAY } };
const known = (id: string) => index.has(id);
const added = (actions: DashboardAction[]): WidgetDraft[] => actions.flatMap((action) => (action.type === "addWidget" ? [action.widget] : []));
const ask = (message: string, decision?: Parameters<typeof assist>[2]) => assist(context, message, decision);

const EXPORTS = "sspm.74.3_IET_0_M_16";
const IMPORTS = "sspm.74.3_IIT_0_M_25";
const RESERVES = "bcra.monetarias.1";
const BASE = "bcra.monetarias.15";
const CASH = "bcra.monetarias.16";
const REVENUE = "sspm.172.3_TL_RECAION_M_0_0_17";
const INTEREST = "sspm.452.3_INTERESES_TOS_0_M_15_62";
const BLUE = "ad.dolar.blue";
const WHOLESALE = "bcra.monetarias.5";
const CCL = "ad.dolar.ccl";
const CPI_MONTHLY = "bcra.monetarias.27";

function answers(part: Partial<DecisionAnswers>): DecisionAnswers {
  return { kind: {}, mark: { unspecified: 0.95 }, transform: { unspecified: 0.95 }, flow: { none: 0.99 }, count: {}, together: 0, event: { none: 0.95 }, series: {}, plan: "each", inputTokens: 0, ...part };
}

describe("accounts over series in the dashboard", () => {
  const ref: SeriesRef = { expr: `([${EXPORTS}] - [${IMPORTS}]) / [${RESERVES}] * 100` };

  it("keeps an account in a widget only when it parses and every series is known", () => {
    const widget = normalizeWidget({ kind: "chart", series: [ref, { expr: "[nope] * 2" }, { expr: "2 +" }, { expr: `[${EXPORTS}]; fetch()` }] }, "w1", known);
    assert.deepEqual(widget?.series, [ref]);
    assert.deepEqual(seriesRefIds(ref), [EXPORTS, IMPORTS, RESERVES]);
    assert.equal(seriesRefKey(ref), `expr(${ref.expr})`);
  });

  it("stores the canonical spelling, so the same account written twice is one series", () => {
    const widget = normalizeWidget({ kind: "chart", series: [{ expr: `( [${EXPORTS}]-[${IMPORTS}] )/[${RESERVES}]*100` }, ref] }, "w1", known);
    assert.deepEqual(widget?.series, [ref]);
  });

  it("titles it with the names of its series, gives it a unit and a calendar, and computes it", () => {
    assert.match(refTitle(index, ref), /^\(.*Exportaciones.* - .*Importaciones.*\) \/ .*Reservas.* \* 100$/i);
    assert.equal(refUnit(index, ref), FORMULA_UNIT);
    assert.equal(refUnit(index, { expr: `[${BASE}] - [${CASH}]` }), index.get(BASE)?.unit);
    assert.equal(refFrequency(index, ref), "M");
    assert.equal(refFrequency(index, { expr: `[${BLUE}] / [${WHOLESALE}]` }), "D");
    const column = refColumn(index, ref);
    assert.ok(column && column.days.length > 200);
    for (const value of Array.from(column.values)) assert.ok(Number.isFinite(value));
  });
});

describe("the guide read as an account", () => {
  const exprOf = (message: string, decision?: Parameters<typeof assist>[2]) => {
    const drafts = added(ask(message, decision).actions);
    assert.equal(drafts.length, 1, message);
    return drafts[0]?.series;
  };

  it("reads typed arithmetic with parentheses and numbers", () => {
    assert.deepEqual(exprOf("(exportaciones - importaciones) / reservas"), [{ expr: `([${EXPORTS}] - [${IMPORTS}]) / [${RESERVES}]` }]);
    assert.deepEqual(exprOf("calculame (dolar blue / dolar mayorista - 1) * 100 en barras"), [{ expr: `([${BLUE}] / [${WHOLESALE}] - 1) * 100` }]);
    assert.equal(added(ask("calculame (dolar blue / dolar mayorista - 1) * 100 en barras").actions)[0]?.mark, "bars");
  });

  it("reads an account written in words when it has more than two terms", () => {
    assert.deepEqual(exprOf("reservas menos base monetaria menos circulante"), [{ expr: `[${RESERVES}] - [${BASE}] - [${CASH}]` }]);
    assert.deepEqual(exprOf("la suma de exportaciones, importaciones y reservas"), [{ expr: `[${EXPORTS}] + [${IMPORTS}] + [${RESERVES}]` }]);
  });

  it("reads windows and shares", () => {
    assert.deepEqual(exprOf("promedio móvil de 12 meses de la recaudación"), [{ expr: `ma([${REVENUE}], 12)` }]);
    assert.deepEqual(exprOf("exportaciones acumuladas 12 meses"), [{ expr: `sum([${EXPORTS}], 12)` }]);
    assert.deepEqual(exprOf("gasto en intereses como porcentaje de la recaudación"), [{ expr: `[${INTEREST}] / [${REVENUE}] * 100` }]);
  });

  it("keeps two series joined by one operation as the combination the builder already makes", () => {
    assert.deepEqual(exprOf("base monetaria / dólar ccl"), [{ op: "ratio", a: BASE, b: CCL }]);
    assert.deepEqual(exprOf("base monetaria dividida por el dólar ccl"), [{ op: "ratio", a: BASE, b: CCL }]);
  });

  it("says in the reply that the result is computed here and is no official figure", () => {
    const reply = ask("(exportaciones - importaciones) / reservas");
    assert.match(reply.text, /cuenta/);
    assert.match(reply.text, /no es un dato oficial/i);
    assert.match(assist({ ...context, locale: "en" }, "(exports - imports) / reserves").text, /not an official figure/i);
  });

  it("does not take for an account what only looks like one", () => {
    // A dash before a range, a date with slashes, a title that holds the words of a window, "más" as "more".
    assert.deepEqual(added(ask("mostrame el dólar blue - últimos 5 años").actions).map((draft) => draft.series), [[{ id: BLUE }]]);
    assert.equal(added(ask("¿Cuánto valía el dólar blue el 13/12/2023?").actions).length, 0);
    assert.deepEqual(added(ask("M2 privado, variación interanual del promedio móvil de 30 días").actions).map((draft) => draft.series), [[{ id: "bcra.monetarias.25" }]]);
    for (const draft of added(ask("quiero ver más datos de reservas y exportaciones").actions)) {
      for (const item of draft.series ?? []) assert.equal("expr" in item, false);
    }
    assert.equal(added(ask("sacá el widget de reservas").actions).length, 0);
  });

  it("refuses an account whose term names no series or more than one", () => {
    assert.equal(formulaFromText("(unicornios - importaciones) / reservas", index), null);
    assert.equal(formulaFromText("(exportaciones - importaciones) / ", index), null);
    assert.equal(formulaFromText("", index), null);
    assert.deepEqual(formulaFromText("(exportaciones - importaciones) / reservas * 100", index), { expr: `([${EXPORTS}] - [${IMPORTS}]) / [${RESERVES}] * 100` });
  });

  it("lets the model name the one term the words do not", () => {
    const decision = answers({ kind: { chart: 0.9 }, series: { [EXPORTS]: 0.9, [IMPORTS]: 0.9, [RESERVES]: 0.92 } });
    const text = "(exportaciones - importaciones) / el colchón de dólares del Central";
    assert.equal(added(ask(text).actions).some((draft) => (draft.series ?? []).some((item) => "expr" in item)), false);
    assert.deepEqual(exprOf(text, decision), [{ expr: `([${EXPORTS}] - [${IMPORTS}]) / [${RESERVES}]` }]);
  });
});

describe("a message with several requests", () => {
  it("is split where a new request starts and nowhere else", () => {
    assert.deepEqual(messageClauses("poneme la inflación, después cruzala con el dólar blue y de paso mostrame las rutas del dinero fiscal"), [
      "poneme la inflación",
      "cruzala con el dólar blue",
      "mostrame las rutas del dinero fiscal",
    ]);
    assert.deepEqual(messageClauses("salarios y precios en base 100"), ["salarios y precios en base 100"]);
    assert.deepEqual(messageClauses("  reservas  "), ["reservas"]);
  });

  it("reads each request against what the ones before it left, and a pointer back takes their series", () => {
    const reply = ask("poneme la inflación, después cruzala con el dólar blue y de paso mostrame las rutas del dinero fiscal");
    assert.equal(reply.understood, true);
    const drafts = added(reply.actions);
    assert.deepEqual(drafts.map((draft) => draft.kind), ["chart", "scatter", "correlation", "sankey"]);
    assert.deepEqual(drafts[0]?.series, [{ id: CPI_MONTHLY }]);
    assert.deepEqual(new Set((drafts[1]?.series ?? []).flatMap(seriesRefIds)), new Set([CPI_MONTHLY, BLUE]));
    assert.equal(drafts[3]?.flow, "fiscal");
    assert.equal(applyActions(blank, reply.actions, known).widgets.length, 4);
  });

  it("carries an account into the request that points back at it", () => {
    const account = { expr: `([${EXPORTS}] - [${IMPORTS}]) / [${RESERVES}]` };
    const drafts = added(ask("calculá (exportaciones - importaciones) / reservas y después cruzala con el dólar blue").actions);
    assert.deepEqual(drafts.map((draft) => draft.kind), ["chart", "scatter", "correlation"]);
    assert.deepEqual(drafts[1]?.series, [account, { id: BLUE }]);
  });

  it("builds an account step by step on what the request before drew", () => {
    const gap = { expr: `[${BLUE}] - [${WHOLESALE}]` };
    const drafts = added(ask("poné el dólar blue, restale el dólar mayorista y cruzalo con el riesgo país").actions);
    assert.deepEqual(drafts.map((draft) => draft.kind), ["chart", "chart", "scatter", "correlation"]);
    assert.deepEqual(drafts[1]?.series, [gap]);
    assert.deepEqual(drafts[2]?.series, [gap, { id: "ad.riesgo-pais" }]);
    assert.deepEqual(added(ask("mostrame la base monetaria y después dividila por el dólar ccl").actions)[1]?.series, [{ expr: `[${BASE}] / [${CCL}]` }]);
  });

  it("puts what a request names on the chart of what it points back at", () => {
    const drafts = added(ask("poneme el riesgo país y graficalo junto con el merval").actions);
    assert.deepEqual(drafts[1]?.series, [{ id: "ad.riesgo-pais" }, { id: "sspm.169.1_MALVAL_0_0_6" }]);
  });

  it("does not take a greeting for a request", () => {
    assert.deepEqual(messageClauses("che, cruzame la soja con el dólar"), ["che, cruzame la soja con el dólar"]);
    assert.deepEqual(messageClauses("hola, mostrame las reservas y después poné los últimos 5 años"), ["mostrame las reservas", "poné los últimos 5 años"]);
  });

  it("mixes a plain request with an account", () => {
    const drafts = added(ask("mostrame las reservas y después calculá (exportaciones - importaciones) / reservas * 100").actions);
    assert.deepEqual(drafts.map((draft) => draft.series), [[{ id: RESERVES }], [{ expr: `([${EXPORTS}] - [${IMPORTS}]) / [${RESERVES}] * 100` }]]);
  });

  it("reads each request with its own answer from the model", () => {
    const text = "mostrame cuánto junta la AFIP y después graficá el colchón de dólares del Central";
    assert.deepEqual(messageClauses(text).length, 2);
    const reply = ask(text, [answers({ kind: { chart: 0.9 }, series: { [REVENUE]: 0.93 } }), answers({ kind: { chart: 0.9 }, series: { [RESERVES]: 0.93 } })]);
    assert.equal(reply.read, "model");
    assert.deepEqual(added(reply.actions).map((draft) => draft.series), [[{ id: REVENUE }], [{ id: RESERVES }]]);
  });

  it("does the requests it could read and names the one it could not, when the model answered", () => {
    const text = "mostrame las reservas y después graficá el humor de los mercados";
    const reply = ask(text, [answers({ kind: { chart: 0.9 }, series: { [RESERVES]: 0.93 } }), answers({ kind: { other: 0.9 } })]);
    assert.deepEqual(added(reply.actions).map((draft) => draft.series), [[{ id: RESERVES }]]);
    assert.match(reply.text, /No entendí esta parte del pedido: «graficá el humor de los mercados»|No entendí esta parte del pedido: «grafica el humor de los mercados»/);
  });

  it("reads the message whole, as before, when one request fails and there is no model", () => {
    const reply = ask("mostrame las reservas y después graficá el humor de los mercados");
    assert.doesNotMatch(reply.text, /No entendí esta parte/);
  });

  it("takes one answer for a one-request message given as a list", () => {
    const reply = ask("¿cuánto junta la AFIP?", [answers({ kind: { chart: 0.9 }, series: { [REVENUE]: 0.93 } })]);
    assert.equal(reply.read, "model");
    assert.deepEqual(added(reply.actions).map((draft) => draft.series), [[{ id: REVENUE }]]);
  });
});

describe("a formula written by hand", () => {
  const RISK = "ad.riesgo-pais";
  const seriesOf = (message: string) => added(ask(message).actions).map((draft) => draft.series);

  it("draws it as written, whatever functions it stacks", () => {
    // Each of these was read as words before, and came out as something else.
    const cases: Array<[string, string]> = [
      [`= ma([${BLUE}], 30) / [${WHOLESALE}]`, `ma([${BLUE}], 30) / [${WHOLESALE}]`],
      [`fórmula: zscore(resid(log([${CCL}]), log([${BASE}])), 250)`, `zscore(resid(log([${CCL}]), log([${BASE}])), 250)`],
      [`graficá log([${RISK}]) - log(lag([${RISK}], 21))`, `log([${RISK}]) - log(lag([${RISK}], 21))`],
      [`max(0, [${BLUE}]/[${WHOLESALE}]-1)*100`, `max(0, [${BLUE}] / [${WHOLESALE}] - 1) * 100`],
      [`sum([${REVENUE}], 12) / lag(sum([${REVENUE}], 12), 12) - 1`, `sum([${REVENUE}], 12) / lag(sum([${REVENUE}], 12), 12) - 1`],
      [`resid([${CCL}], [${BASE}], [${RESERVES}])`, `resid([${CCL}], [${BASE}], [${RESERVES}])`],
      [`Calculá std(pct([${CCL}]), 20) * sqrt(252).`, `std(pct([${CCL}]), 20) * sqrt(252)`],
    ];
    for (const [message, expr] of cases) {
      assert.deepEqual(seriesOf(message), [[{ expr }]], message);
      const reply = ask(message);
      assert.match(reply.text, /tal como la escribiste/, message);
      // What is drawn has values.
      const column = refColumn(index, { expr });
      assert.ok(column && Array.from(column.values).some((value) => Number.isFinite(value)), message);
    }
  });

  it("takes a series by its id, in any case, or by a name that means one series, in brackets or bare", () => {
    assert.deepEqual(seriesOf("ma([dólar blue], 30) / [mayorista] - 1"), [[{ expr: `ma([${BLUE}], 30) / [${WHOLESALE}] - 1` }]]);
    assert.deepEqual(seriesOf("ma(blue, 30)/oficial"), [[{ expr: `ma([${BLUE}], 30) / [${WHOLESALE}]` }]]);
    assert.deepEqual(seriesOf("MA([AD.DOLAR.BLUE], 30)"), [[{ expr: `ma([${BLUE}], 30)` }]]);
    assert.deepEqual(seriesOf("ma(reservas - 5000, 3)"), [[{ expr: `ma([${RESERVES}] - 5000, 3)` }]]);
    assert.deepEqual(seriesOf(`corr(pct([${CCL}]), diff(riesgo pais), 60)`), [[{ expr: `corr(pct([${CCL}]), diff([${RISK}]), 60)` }]]);
    // One series in brackets is that series.
    assert.deepEqual(seriesOf(`[${BLUE}]`), [[{ id: BLUE }]]);
  });

  it("names the result, puts several on one chart or on one each, and reads what follows the formula", () => {
    assert.deepEqual(seriesOf(`ma([${BLUE}], 30) / [${WHOLESALE}] - 1 como "Brecha suavizada"`), [[{ expr: `ma([${BLUE}], 30) / [${WHOLESALE}] - 1`, label: "Brecha suavizada" }]]);
    const pair = [{ expr: `corr(pct([d912.ggal]), pct([${CCL}]), 60)` }, { expr: `beta(pct([d912.ypfd]), pct([calc.panel-lider]), 120)` }];
    assert.deepEqual(seriesOf(`corr(pct([d912.ggal]), pct([${CCL}]), 60) y beta(pct([d912.ypfd]), pct([calc.panel-lider]), 120)`), [pair]);
    assert.deepEqual(seriesOf(`corr(pct([d912.ggal]), pct([${CCL}]), 60); beta(pct([d912.ypfd]), pct([calc.panel-lider]), 120)`), [[pair[0]], [pair[1]]]);

    const ranged = ask(`ma([${BLUE}], 30) desde 2020`);
    assert.deepEqual(added(ranged.actions).map((draft) => draft.series), [[{ expr: `ma([${BLUE}], 30)` }]]);
    assert.ok(ranged.actions.some((action) => action.type === "setRange" && action.from.startsWith("2020")));
    assert.equal(added(ask(`ma([${BLUE}], 30) en barras`).actions)[0]?.mark, "bars");
    const lost = ask(`ma([${BLUE}], 30) abracadabra`);
    assert.equal(added(lost.actions).length, 1);
    assert.match(lost.text, /No entendí lo que sigue: «abracadabra»/);
  });

  it("says what is wrong with a formula it cannot draw, and draws nothing", () => {
    const wrong: Array<[string, RegExp]> = [
      ["ma([dolar futuro], 30)", /no encontré la serie «dolar futuro»/],
      [`ma([${BLUE}] 30)`, /falta una coma o un signo antes de «30\)»/],
      [`ma([${BLUE}], 30) blah ma([${CCL}], 30)`, /no sé qué hacer con «blah/],
      [`mediana([${BLUE}], 30)`, /no encontré la serie|no la pude calcular/],
      [`ma([${BLUE}], 30`, /no la pude calcular/],
      [`ma([${BLUE}], 99999)`, /no la pude calcular \(ma takes a whole number of periods/],
      // The logarithm of a negative number does not exist: the formula reads and has nothing to draw.
      [`log(0 - [${BLUE}])`, /no da ningún valor/],
    ];
    for (const [message, said] of wrong) {
      const reply = ask(message);
      assert.equal(reply.understood, false, message);
      assert.deepEqual(reply.actions, [], message);
      assert.match(reply.text, said, message);
    }
  });

  it("does not ask the model, and leaves every sentence that is not a formula to the reading there was", async () => {
    let asked = 0;
    const model: GuideModel = {
      decide: async () => {
        asked += 1;
        return null;
      },
      shape: async () => {
        asked += 1;
        return null;
      },
    };
    const { reply, answered } = await assistWithModel(context, `ma([${BLUE}], 30) / [${WHOLESALE}]`, model);
    assert.equal(asked, 0);
    assert.equal(answered, false);
    assert.deepEqual(added(reply.actions).map((draft) => draft.series), [[{ expr: `ma([${BLUE}], 30) / [${WHOLESALE}]` }]]);
    await assistWithModel(context, "agregá el dólar blue", model);
    assert.ok(asked > 0);

    // Arithmetic over names, with no function and no bracket, is the account it always was.
    assert.deepEqual(seriesOf("=blue/oficial - 1"), [[{ expr: `[${BLUE}] / [${WHOLESALE}] - 1` }]]);
    assert.doesNotMatch(ask("=blue/oficial - 1").text, /tal como la escribiste/);
    assert.deepEqual(seriesOf("mostrame el m2 (promedio 30 días)"), [[{ id: "bcra.monetarias.109" }]]);
    // The builder's formula box reads the same notation.
    assert.deepEqual(formulaFromText(`zscore(pct([${CCL}]), 60)`, index), { expr: `zscore(pct([${CCL}]), 60)` });
    assert.deepEqual(formulaFromText("blue / mayorista", index), { op: "ratio", a: BLUE, b: WHOLESALE });
  });
});
