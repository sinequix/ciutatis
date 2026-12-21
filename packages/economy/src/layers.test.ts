import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { assist, refColumn, type AssistantContext } from "./assistant.js";
import { applyActions, type DashboardAction, type DashboardState, type WidgetDraft } from "./dashboard.js";
import type { DecisionAnswers, LayerKind, ShapeAnswers } from "./decision.js";
import { parseFormula } from "./formula.js";
import { SeriesIndex } from "./pack.js";

const index = new SeriesIndex(JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")));
const TODAY = "2026-12-18";
const blank: DashboardState = { version: 1, range: { from: "2020-01-01", to: TODAY }, compare: null, widgets: [] };
const context: AssistantContext = { index, state: blank, locale: "es", today: TODAY, extent: { from: "1992-01-01", to: TODAY } };
const added = (actions: DashboardAction[]): WidgetDraft[] => actions.flatMap((action) => (action.type === "addWidget" ? [action.widget] : []));
const ask = (message: string, from: AssistantContext = context) => added(assist(from, message).actions);
const exprOf = (draft: WidgetDraft | undefined) => (draft?.series ?? []).map((item) => ("expr" in item ? item.expr : JSON.stringify(item)));
const labelOf = (draft: WidgetDraft | undefined) => (draft?.series ?? []).map((item) => ("label" in item ? item.label : undefined));

const CCL = "ad.dolar.ccl";
const WHOLESALE = "bcra.monetarias.5";
const BLUE = "ad.dolar.blue";
const RISK = "ad.riesgo-pais";
const INFLATION = "bcra.monetarias.27";
const BASE = "bcra.monetarias.15";
const CPI = "sspm.148.3_INIVELNAL_DICI_M_26";
const REVENUE = "sspm.172.3_TL_RECAION_M_0_0_17";
const EMAE = "sspm.143.3_NO_PR_2004_A_31";
const EXPORTS = "sspm.74.3_IET_0_M_16";
const IMPORTS = "sspm.74.3_IIT_0_M_25";
const RESERVES = "bcra.monetarias.1";

/** What a model would answer, written by hand. Nothing here calls a model. */
function answers(part: Partial<DecisionAnswers>): DecisionAnswers {
  return { kind: {}, mark: { unspecified: 0.95 }, transform: { unspecified: 0.95 }, flow: { none: 0.99 }, count: {}, together: 0, event: { none: 0.95 }, series: {}, plan: "each", inputTokens: 0, ...part };
}
const shaped = (inner: Partial<Record<LayerKind, number>>, outer: Partial<Record<LayerKind, number>>): ShapeAnswers => ({
  cuts: [],
  account: { none: 0.95 },
  statistic: { none: 0.95 },
  inner,
  outer,
  inputTokens: 0,
});
const withModel = (message: string, decision: Partial<DecisionAnswers>, inner: Partial<Record<LayerKind, number>>, outer: Partial<Record<LayerKind, number>>) =>
  added(assist(context, message, { steps: [message], answers: [answers(decision)], shapes: [shaped(inner, outer)] }).actions);

describe("operations a request stacks on what it names", () => {
  it("writes what is said in front of a series from the outside in, each with its own length", () => {
    const [chart] = ask("media móvil de 3 meses de la variación interanual de la recaudación, nominal");
    assert.equal(chart?.kind, "chart");
    assert.deepEqual(exprOf(chart), [`ma(yoy([${REVENUE}]), 3)`]);
    assert.deepEqual(labelOf(chart), ["Media móvil (3 meses) de Variación interanual de Recaudación tributaria total"]);
    assert.deepEqual(exprOf(ask("12-month moving average of the year-over-year change in tax revenue")[0]), [`ma(yoy([${REVENUE}]), 12)`]);
    // Three deep, with the lengths each in the unit of the series.
    assert.deepEqual(exprOf(ask("30-session volatility of the daily change in the blue dollar, smoothed over 10 sessions")[0]), [`ma(std(pct([${BLUE}]), 30), 10)`]);
  });

  it("writes what is said after a series in the order it is said, and after a comma on top of everything", () => {
    assert.deepEqual(exprOf(ask("recaudación interanual, suavizada 6 meses")[0]), [`ma(yoy([${REVENUE}]), 6)`]);
    // The comma sets the change apart: it is the change of the twelve-month sum, not a sum of changes.
    assert.deepEqual(exprOf(ask("acumulado de 12 meses de las exportaciones, variación interanual")[0]), [`yoy(sum([${EXPORTS}], 12))`]);
    assert.deepEqual(exprOf(ask("exportaciones con 3 meses de rezago, variación interanual")[0]), [`yoy(lag([${EXPORTS}], 3))`]);
    assert.deepEqual(exprOf(ask("log of the wholesale dollar, first difference")[0]), [`diff(log([${WHOLESALE}]))`]);
  });

  it("puts a statistic on top of the operations, and measures a change as it is", () => {
    // The gap is smoothed first: the z-score reads the smoothed gap.
    assert.deepEqual(exprOf(ask("z-score de la brecha entre el CCL y el oficial suavizada con una media de 20 ruedas")[0]), [`zscore(ma([${CCL}] / [${WHOLESALE}], 20), 250)`]);
    assert.deepEqual(exprOf(ask("the z-score of the 20-session moving average of country risk")[0]), [`zscore(ma([${RISK}], 20), 250)`]);
    // A change is already a change: the volatility does not take its percent change again.
    assert.deepEqual(exprOf(ask("volatilidad de la variación interanual de la recaudación, nominal")[0]), [`std(yoy([${REVENUE}]), 12)`]);
    assert.deepEqual(exprOf(ask("desvío respecto de la tendencia del promedio móvil de 12 meses del EMAE")[0]), [`(ma([${EMAE}], 12) / exp(trend(log(ma([${EMAE}], 12)))) - 1) * 100`]);
  });

  it("reads an account under the operations as it would a series, on the calendar of its slowest series", () => {
    assert.deepEqual(exprOf(ask("variación interanual de la suma móvil de 12 meses de exportaciones menos importaciones")[0]), [`yoy(sum([${EXPORTS}] - [${IMPORTS}], 12))`]);
    assert.deepEqual(exprOf(ask("z-score de (exportaciones - importaciones) / reservas, suavizado 3 meses")[0]), [`ma(zscore(([${EXPORTS}] - [${IMPORTS}]) / [${RESERVES}], 36), 3)`]);
    // The base is daily and the price index monthly: the account is monthly, and so is the window.
    const [real] = ask("volatilidad de la variación interanual de la base monetaria real");
    assert.deepEqual(exprOf(real), [`std(yoy([${BASE}] / [${CPI}]), 12)`]);
    assert.match(labelOf(real)[0] ?? "", /12 meses/);
    assert.deepEqual(exprOf(ask("media móvil de 3 meses de la variación interanual de la recaudación en términos reales")[0]), [`ma(yoy([${REVENUE}] / [${CPI}]), 3)`]);
  });

  it("puts an operation said before each series on each one, not on the account", () => {
    const [chart] = ask("logaritmo del blue menos logaritmo del oficial");
    assert.deepEqual(exprOf(chart), [`log([${BLUE}]) - log([${WHOLESALE}])`]);
    assert.match(labelOf(chart)[0] ?? "", /logaritmo de cada serie/);
    // Said once, it is the logarithm of the account.
    assert.deepEqual(exprOf(ask("logaritmo de la base monetaria dividida por el IPC")[0]), [`log([${BASE}] / [${CPI}])`]);
    assert.deepEqual(exprOf(ask("logaritmo del blue")[0]), [`log([${BLUE}])`]);
  });

  it("says the operations of what is divided when the share comes after them", () => {
    const [chart] = ask("acumulado de 12 meses de exportaciones menos importaciones, como porcentaje de las reservas");
    assert.deepEqual(exprOf(chart), [`sum([${EXPORTS}] - [${IMPORTS}], 12) / [${RESERVES}] * 100`]);
    assert.match(labelOf(chart)[0] ?? "", /sobre lo que se divide: suma móvil \(12 meses\)/);
  });

  it("measures a change over the step the words name, in the calendar of the series", () => {
    // A month of a daily series is twenty-one sessions.
    assert.deepEqual(exprOf(ask("variación mensual del blue")[0]), [`change([${BLUE}], 21)`]);
    assert.deepEqual(exprOf(ask("cumulative sum of the monthly change in reserves")[0]), [`cumsum(change([${RESERVES}], 21))`]);
    // A month of a monthly series is one period: the reading that was already there.
    const [monthly] = ask("variación mensual de la recaudación");
    assert.deepEqual(monthly?.series, [{ id: REVENUE }]);
    assert.equal(monthly?.transform, "pct");
  });

  it("does to a residual what is said in front of it", () => {
    const [chart] = ask("promedio móvil de 6 meses del residuo de la recaudación contra el EMAE");
    assert.deepEqual(exprOf(chart), [`ma(resid(yoy([${REVENUE}]), yoy([${EMAE}])), 6)`]);
  });

  it("leaves one operation, and two said side by side, to the readings that were already there", () => {
    assert.deepEqual(exprOf(ask("promedio móvil de 12 meses de la recaudación")[0]), [`ma([${REVENUE}], 12)`]);
    const [yoy] = ask("recaudación interanual");
    assert.equal(yoy?.transform, "yoy");
    assert.ok((yoy?.series ?? []).every((item) => "id" in item));
    // "Inflación interanual" is the name of a published rate. It was drawn as the year-over-year change of that rate.
    const [rate] = ask("inflación interanual");
    assert.deepEqual(rate?.series, [{ id: "bcra.monetarias.28" }]);
    assert.notEqual(rate?.transform, "yoy");
    assert.deepEqual(ask("graficame inflación mensual e interanual").map((draft) => [draft.series, draft.transform ?? "level"]), [[[{ id: INFLATION }, { id: "bcra.monetarias.28" }], "level"]]);
    // "La interanual y la mensual" are two readings of one series, not one inside the other.
    assert.ok(ask("la variación interanual y la mensual de la recaudación").every((draft) => (draft.series ?? []).every((item) => !("expr" in item))));
    // A lag between two series is still the lag of a cross.
    const [scatter] = ask("la inflación mensual rezagada 3 meses contra el dólar oficial");
    assert.equal(scatter?.kind, "scatter");
    assert.equal(scatter?.lag, 3);
  });

  it("takes the model's word for operations the words do not name, only when it is firm and agrees with the words", () => {
    const series = { [REVENUE]: 0.97 };
    const message = "cómo viene la recaudación contra un año atrás, sacándole el ruido";
    // Firm on both: the change first, the smoothing on top.
    const [chart] = withModel(message, { kind: { chart: 0.9 }, series }, { yoy: 0.93 }, { "moving-average": 0.9 });
    assert.deepEqual(exprOf(chart), [`ma(yoy([${REVENUE}]), 12)`]);
    // Not firm on the second one: nothing is stacked.
    assert.ok(withModel(message, { kind: { chart: 0.9 }, series }, { yoy: 0.93 }, { "moving-average": 0.5 }).every((draft) => (draft.series ?? []).every((item) => !("expr" in item))));
    // The words name a smoothing: a model that reads two other operations does not replace it.
    const [worded] = withModel("recaudación suavizada 6 meses", { kind: { chart: 0.9 }, series }, { yoy: 0.93 }, { log: 0.9 });
    assert.ok(!exprOf(worded).some((expr) => expr.includes("log(")));
  });

  it("writes each side of a comparison with the operations that side names", () => {
    // A cross whose sides name different operations is a cross of two formulas, read as they are.
    const crossed = ask("cruzá la variación interanual del EMAE con la variación mensual del dólar oficial");
    assert.deepEqual(crossed.map((draft) => [draft.kind, draft.transform]), [["scatter", "level"], ["correlation", "level"]]);
    assert.deepEqual(exprOf(crossed[0]), [`yoy([${EMAE}])`, `change([${WHOLESALE}], 21)`]);
    assert.deepEqual(exprOf(ask("scatter de la volatilidad del blue contra la media móvil de 20 ruedas del riesgo país")[0]), [`std(pct([${BLUE}]), 60)`, `ma([${RISK}], 20)`]);
    // Without a word for a cross they are two lines of one chart.
    const lines = ask("media móvil de 3 meses de la inflación contra la variación interanual de la recaudación");
    assert.deepEqual(lines.map((draft) => draft.kind), ["chart"]);
    assert.deepEqual(exprOf(lines[0]), [`ma([${INFLATION}], 3)`, `yoy([${REVENUE}])`]);
    assert.deepEqual(exprOf(ask("3-month moving average of inflation against the year-over-year change in tax revenue", { ...context, locale: "en" })[0]), [`ma([${INFLATION}], 3)`, `yoy([${REVENUE}])`]);
    // The same operation on both sides is the reading that was there: one transform for the pair.
    const same = ask("correlación entre la variación interanual de las exportaciones y la variación interanual de las importaciones");
    assert.deepEqual(same.map((draft) => [draft.kind, draft.transform, draft.series]), [["correlation", "yoy", [{ id: EXPORTS }, { id: IMPORTS }]]]);
  });

  it("says one window of each series it stands in front of, and keeps a window's months out of a name", () => {
    assert.deepEqual(exprOf(ask("promedio móvil de 20 ruedas del blue y del CCL")[0]), [`ma([${BLUE}], 20)`, `ma([${CCL}], 20)`]);
    assert.deepEqual(exprOf(ask("acumulado de 12 meses de exportaciones e importaciones")[0]), [`sum([${EXPORTS}], 12)`, `sum([${IMPORTS}], 12)`]);
    // "3 meses de la inflación" is not the title "Inflación esperada a 12 meses", which is still named by its own words.
    assert.deepEqual(exprOf(ask("media móvil de 3 meses de la inflación")[0]), [`ma([${INFLATION}], 3)`]);
    assert.deepEqual(ask("inflación esperada a 12 meses")[0]?.series, [{ id: "bcra.monetarias.29" }]);
    // "Year-over-year" between two names divides nothing.
    const yoy = ask("inflation against the year-over-year change in tax revenue", { ...context, locale: "en" });
    assert.ok(yoy.every((draft) => (draft.series ?? []).every((item) => !("op" in item))), JSON.stringify(yoy));
  });

  // What the fourth blind set (K) showed. Each rule is tested with words the set does not use.
  it("reads what is said after a series from the outside in when one operation is said of the next", () => {
    assert.deepEqual(exprOf(ask("Galicia: la media móvil de 10 ruedas del retorno diario")[0]), ["ma(pct([d912.ggal]), 10)"]);
    assert.deepEqual(exprOf(ask("one-quarter volatility of the daily returns of YPF", { ...context, locale: "en" })[0]), ["std(pct([d912.ypfd]), 63)"]);
    // Said one after the other, they are done in that order.
    assert.deepEqual(exprOf(ask("EMAE: sacale la variación interanual y después un promedio móvil de 6 meses")[0]), [`ma(yoy([${EMAE}]), 6)`]);
  });

  it("counts a window in days as observations, a length said as 'un mes', and a week as five sessions", () => {
    assert.deepEqual(exprOf(ask("5-day average of the daily change in the blue dollar", { ...context, locale: "en" })[0]), [`ma(pct([${BLUE}]), 5)`]);
    assert.deepEqual(exprOf(ask("volatilidad a un mes de la variación diaria del blue")[0]), [`std(pct([${BLUE}]), 21)`]);
    assert.deepEqual(exprOf(ask("promedio de 6 meses de la variación interanual del EMAE")[0]), [`ma(yoy([${EMAE}]), 6)`]);
    // "Su promedio de 24 meses" is what a deviation is measured from. It is not a smoothing.
    assert.deepEqual(exprOf(ask("a cuántos desvíos de su promedio de 24 meses está la recaudación")[0]), [`zscore([${REVENUE}], 24)`]);
  });

  it("knows a lag said as 'corrido', a difference of logarithms and a growth that is not the GDP's", () => {
    assert.deepEqual(exprOf(ask("variación interanual de la base monetaria corrida 6 meses para atrás")[0]), [`yoy(lag([${BASE}], 126))`]);
    assert.deepEqual(exprOf(ask("diferencia del logaritmo del blue")[0]), [`diff(log([${BLUE}]))`]);
    assert.deepEqual(exprOf(ask("year-over-year growth of the 3-month moving average of exports", { ...context, locale: "en" })[0]), [`yoy(ma([${EXPORTS}], 3))`]);
  });

  it("reads 'sacale la variación' as a reading of the series, and 'sacale el blue al gráfico' as an order about the panel", () => {
    assert.equal(ask("EMAE: sacale la variación interanual y después un promedio móvil de 6 meses").length, 1);
    assert.equal(ask("sacale el blue al gráfico").length, 0);
  });

  it("measures the change of a rate in points unless the words say percent", () => {
    assert.deepEqual(exprOf(ask("volatilidad de 3 meses de la variación diaria de la tasa BADLAR")[0]), ["std(diff([bcra.monetarias.7]), 63)"]);
    assert.deepEqual(exprOf(ask("volatilidad de 3 meses de la variación porcentual diaria de la tasa BADLAR")[0]), ["std(pct([bcra.monetarias.7]), 63)"]);
  });

  it("sets two series side by side with 'junto a', and adds nothing to a side that says how it is read", () => {
    assert.deepEqual(exprOf(ask("variación mensual del blue junto al riesgo país suavizado a 21 ruedas")[0]), [`change([${BLUE}], 21)`, `ma([${RISK}], 21)`]);
    // Two amounts in pesos, each with its own reading: they are not divided by prices unless the request says so.
    const [scatter] = ask("cruzá la variación interanual de la recaudación de IVA con el logaritmo de la recaudación de Ganancias");
    assert.equal(scatter?.kind, "scatter");
    assert.deepEqual(exprOf(scatter), ["yoy([sspm.142.3_IVA_2001_M_3])", "log([sspm.142.3_GANAN_2001_M_9])"]);
  });

  it("smooths an account when the window is said after it, and takes the price index named as what divides", () => {
    assert.deepEqual(exprOf(ask("la diferencia entre exportaciones e importaciones, suavizada 6 meses")[0]), [`ma([${EXPORTS}] - [${IMPORTS}], 6)`]);
    const real = ask("recaudación deflactada por el IPC, suavizada 6 meses");
    assert.equal(real.length, 1);
    assert.deepEqual(exprOf(real[0]), [`ma([${REVENUE}] / [${CPI}], 6)`]);
    // An index is divided too when the request names the deflator, and the series named twice is drawn once.
    const wages = ask("salario real: el índice de salarios deflactado por el IPC, en variación interanual");
    assert.equal(wages.length, 1);
    assert.deepEqual(wages[0]?.series, [{ op: "ratio", a: "sspm.149.1_TL_INDIIOS_OCTU_0_21", b: CPI, label: "Índice de salarios / IPC" }]);
    assert.equal(wages[0]?.transform, "yoy");
    // The window said in front still goes to the reading that was there.
    assert.deepEqual(exprOf(ask("exportaciones acumuladas 12 meses")[0]), [`sum([${EXPORTS}], 12)`]);
  });

  it("does not add a second moving average when the model reads one the words already stack", () => {
    const message = "media móvil de 30 ruedas de la variación interanual del blue";
    const reply = assist(context, message, {
      steps: [message],
      answers: [answers({ kind: { chart: 0.97 }, series: { [BLUE]: 0.92 } })],
      shapes: [{ cuts: [], account: { average: 0.96 }, statistic: { none: 0.95 }, inner: { none: 0.9 }, outer: { none: 0.9 }, inputTokens: 0 }],
    });
    assert.deepEqual(exprOf(added(reply.actions)[0]), [`ma(yoy([${BLUE}]), 30)`]);
  });

  // What the fifth blind set (L) showed, again with words of its own.
  it("gives a window the length said apart at the end, a change the step said in numbers, and a lag its own line", () => {
    assert.deepEqual(exprOf(ask("volatilidad de los retornos diarios del blue en 30 ruedas")[0]), [`std(pct([${BLUE}]), 30)`]);
    // "Rendimiento" with its step is a change, as "retorno" is.
    assert.deepEqual(exprOf(ask("de Galicia quiero la media móvil de 50 ruedas del rendimiento diario")[0]), ["ma(pct([d912.ggal]), 50)"]);
    // A length that is a range of dates is not a window.
    assert.ok(ask("inflación de los últimos 5 años").every((draft) => (draft.series ?? []).every((item) => !("expr" in item))));
    assert.deepEqual(exprOf(ask("el EMAE desfasado un año")[0]), [`lag([${EMAE}], 12)`]);
    // A lag in calendar days over a daily series is counted in sessions.
    assert.deepEqual(exprOf(ask("riesgo país rezagado 30 días")[0]), [`lag([${RISK}], 21)`]);
    // "Y después" puts the operation on top of what was said in front of the series.
    assert.deepEqual(exprOf(ask("variación de tres meses de la soja y después rezagala un mes")[0]), ["lag(change([wbc.soybeans], 3), 1)"]);
  });

  it("writes formulas the panel can compute", () => {
    const messages = [
      "media móvil de 3 meses de la variación interanual de la recaudación en términos reales",
      "z-score de la brecha entre el CCL y el oficial suavizada con una media de 20 ruedas",
      "logaritmo del blue menos logaritmo del oficial",
      "acumulado de 12 meses de exportaciones menos importaciones, como porcentaje de las reservas",
      "promedio móvil de 6 meses del residuo de la recaudación contra el EMAE",
      "variación mensual del blue",
    ];
    for (const message of messages) {
      const [chart] = ask(message);
      const [item] = chart?.series ?? [];
      assert.ok(item && "expr" in item, message);
      assert.ok(parseFormula(item.expr).ok, message);
      const column = refColumn(index, item);
      assert.ok(column && Array.from(column.values).some((value) => Number.isFinite(value)), message);
    }
    assert.ok(index.has(INFLATION));
  });
});

describe("readings corrected by their cause", () => {
  const WAGES = "sspm.149.1_TL_INDIIOS_OCTU_0_21";
  const GDP = "sspm.4.2_OGP_2004_T_17";
  const UNEMPLOYMENT = "sspm.42.3_EPH_PUNTUATAL_0_M_30";
  const seriesOf = (message: string) => ask(message).map((draft) => draft.series);
  const said = (message: string) => assist(context, message).text;

  it("counts a window in the calendar of the series: a year is 250 sessions, 12 months or 4 quarters", () => {
    // The window kept its number and lost its unit: "un año" was one period and was dropped, "3 meses" of a daily series was three sessions.
    assert.deepEqual(exprOf(ask("media móvil de un año del blue")[0]), [`ma([${BLUE}], 250)`]);
    // A year said as a year is the round trading year, the same one a z-score reads when no length is said.
    assert.deepEqual(exprOf(ask("z-score a un año del dólar CCL")[0]), [`zscore([${CCL}], 250)`]);
    assert.deepEqual(exprOf(ask("z-score del dólar CCL")[0]), [`zscore([${CCL}], 250)`]);
    assert.deepEqual(exprOf(ask("media móvil de 1 año de la recaudación")[0]), [`ma([${REVENUE}], 12)`]);
    assert.deepEqual(exprOf(ask("promedio móvil de 3 meses del dólar blue")[0]), [`ma([${BLUE}], 63)`]);
    assert.deepEqual(exprOf(ask("promedio móvil de 12 meses del PIB")[0]), [`ma([${GDP}], 4)`]);
    // Counted in what the series is counted in, the number stands.
    assert.deepEqual(exprOf(ask("media móvil de 30 días del blue")[0]), [`ma([${BLUE}], 30)`]);
    assert.deepEqual(exprOf(ask("media móvil de 20 ruedas del ccl")[0]), [`ma([${CCL}], 20)`]);
    assert.deepEqual(exprOf(ask("promedio móvil de 12 meses de la recaudación")[0]), [`ma([${REVENUE}], 12)`]);
  });

  it("keeps 'en términos reales' and 'en dólares' when one window is said with them", () => {
    // The account reader took the window and the series and knew nothing of the conversion.
    assert.deepEqual(exprOf(ask("recaudación deflactada, acumulado de 12 meses")[0]), [`sum([${REVENUE}] / [${CPI}], 12)`]);
    assert.deepEqual(exprOf(ask("recaudación en términos reales con media móvil de 3 meses")[0]), [`ma([${REVENUE}] / [${CPI}], 3)`]);
    assert.deepEqual(exprOf(ask("media móvil de 3 meses de la recaudación en términos reales")[0]), [`ma([${REVENUE}] / [${CPI}], 3)`]);
    // Over the monthly price index the daily base is monthly: three months are three periods.
    assert.deepEqual(exprOf(ask("base monetaria real, con promedio móvil de 3 meses")[0]), [`ma([${BASE}] / [${CPI}], 3)`]);
    assert.deepEqual(exprOf(ask("base monetaria en dólares, media móvil de 30 días")[0]), [`ma([${BASE}] / [${WHOLESALE}], 30)`]);
    // With no conversion the window alone is what it was.
    assert.deepEqual(exprOf(ask("recaudación con media móvil de 3 meses")[0]), [`ma([${REVENUE}], 3)`]);
  });

  it("reads 'sumadas en 12 meses' as a rolling sum and 'y su diferencia' as the difference of what was just said", () => {
    assert.deepEqual(exprOf(ask("exportaciones sumadas en 12 meses")[0]), [`sum([${EXPORTS}], 12)`]);
    assert.deepEqual(exprOf(ask("suma de 12 meses de las importaciones")[0]), [`sum([${IMPORTS}], 12)`]);
    assert.deepEqual(exprOf(ask("exports summed over 12 months")[0]), [`sum([${EXPORTS}], 12)`]);
    // With no window, "sumadas" still adds the series named.
    assert.deepEqual(seriesOf("exportaciones e importaciones sumadas"), [[{ op: "sum", a: EXPORTS, b: IMPORTS }]]);
    assert.deepEqual(exprOf(ask("logaritmo del ccl y su diferencia")[0]), [`diff(log([${CCL}]))`]);
    assert.deepEqual(exprOf(ask("logaritmo del ccl y su primera diferencia")[0]), [`diff(log([${CCL}]))`]);
    // "La diferencia entre" two series is still their difference.
    assert.deepEqual(seriesOf("la diferencia entre el blue y el oficial"), [[{ op: "diff", a: BLUE, b: WHOLESALE }]]);
  });

  it("takes 'plata' for money where it is said of money, and for the metal where it is said of metals", () => {
    assert.match(said("a cuánto toma plata el Tesoro"), /Tasa promedio ponderada de la deuda de la Administración Central/);
    const indexed = assist(context, "a cuánto toma plata el Tesoro en pesos ajustados por inflación");
    assert.match(indexed.text, /Tasa promedio ponderada de la deuda en pesos ajustable por CER: /);
    // A rate is not divided by the price index.
    assert.doesNotMatch(indexed.text, /IPC/);
    assert.doesNotMatch(said("cuánta plata debe el Tesoro"), /onza troy/);
    assert.deepEqual(seriesOf("mostrame la plata"), [[{ id: "wbc.silver" }]]);
    assert.deepEqual(seriesOf("oro y plata"), [[{ id: "wbc.gold" }, { id: "wbc.silver" }]]);
    assert.deepEqual(seriesOf("precio de la plata"), [[{ id: "wbc.silver" }]]);
  });

  it("converts an index made of pesos to dollars, and leaves a unit after a name out of other titles", () => {
    const [wages] = ask("salarios en dólares")[0]?.series ?? [];
    assert.ok(wages && "op" in wages && wages.op === "ratio" && wages.a === WAGES && wages.b === WHOLESALE);
    const [leaders] = ask("panel líder en dólares ccl")[0]?.series ?? [];
    assert.ok(leaders && "op" in leaders && leaders.op === "ratio" && leaders.a === "calc.panel-lider" && leaders.b === CCL);
    // "Reservas" and "dólares" are two words of "Índice amplio del dólar … (Reserva Federal)", which is not what was asked.
    assert.deepEqual(seriesOf("reservas en dólares"), [[{ id: RESERVES }]]);
    // A title that says the unit is still that series.
    assert.deepEqual(seriesOf("deuda en pesos"), [[{ id: "sfin.debt.pesos-cer" }]]);
    // "La deuda indexada" is a kind of debt, not a request for base 100.
    assert.equal(ask("tasa de la deuda indexada")[0]?.transform ?? "level", "level");
    assert.equal(ask("blue y ccl indexados")[0]?.transform, "index");
  });

  it("reads operations said one after another, after the series and a colon", () => {
    // The name ends at the colon: "PIB: crecimiento" is not the title "Crecimiento del PIB real".
    assert.deepEqual(exprOf(ask("PIB: crecimiento interanual, con media móvil de cuatro trimestres")[0]), [`ma(yoy([${GDP}]), 4)`]);
    // With no other series named, the growth is still the series of that name.
    assert.deepEqual(seriesOf("crecimiento del pib"), [[{ id: "imf.NGDP_RPCH.ARG" }]]);
    // The World Bank publishes the same figure as "Crecimiento del PIB (% anual)": the reply offers it.
    assert.match(assist(context, "crecimiento del pib").text, /Crecimiento del PIB \(% anual\)/);
    // "Reservas del BCRA" is the daily series, and "acumulala" adds up what was just said.
    assert.deepEqual(exprOf(ask("reservas del BCRA: la diferencia diaria y después acumulala")[0]), [`cumsum(diff([${RESERVES}]))`]);
    assert.deepEqual(seriesOf("agregá Reservas internacionales BCRA, saldos"), [[{ id: "sspm.174.1_RRVAS_IDOS_0_0_36" }]]);
    // "Contra el trimestre anterior" is a difference over one quarter, and a count with no unit is in the periods of the series.
    assert.deepEqual(exprOf(ask("tasa de desocupación: diferencia contra el trimestre anterior, después media móvil de cuatro")[0]), [`ma(diff([${UNEMPLOYMENT}]), 4)`]);
    assert.deepEqual(exprOf(ask("blue: diferencia contra el mes anterior, después media móvil de 5")[0]), [`ma([${BLUE}] - lag([${BLUE}], 21), 5)`]);
  });

  it("puts a window said after a comma on the whole account before it", () => {
    assert.deepEqual(exprOf(ask("el cociente entre el blue y el mayorista, con promedio móvil de 30 ruedas")[0]), [`ma([${BLUE}] / [${WHOLESALE}], 30)`]);
    // Said in front of one series it is that series' window, as before.
    assert.deepEqual(exprOf(ask("promedio móvil de 30 ruedas del blue")[0]), [`ma([${BLUE}], 30)`]);
    // "Std" is a standard deviation, and a length alone after the comma is its window.
    assert.deepEqual(exprOf(ask("rolling std of Brent monthly returns, 12 months")[0]), ["std(pct([wbc.brent]), 12)"]);
  });

  it("breaks a list into its requests by its shape, with no verb and no model", () => {
    const kinds = (message: string) => ask(message).map((draft) => draft.kind);
    // A widget of its own on one side.
    assert.deepEqual(kinds("poneme el blue con media móvil de 30 ruedas y también el perfil de vencimientos"), ["chart", "maturities"]);
    assert.deepEqual(kinds("give me year-over-year CPI, plus a scatter of the blue dollar against country risk"), ["chart", "scatter"]);
    // Three parts, each with its reading.
    const three = ask("el EMAE interanual, la soja con media móvil de 3 meses y qué vence de deuda");
    assert.deepEqual(three.map((draft) => draft.kind), ["chart", "chart", "maturities"]);
    assert.deepEqual(three[0]?.series, [{ id: EMAE }]);
    assert.equal(three[0]?.transform, "yoy");
    assert.deepEqual(exprOf(three[1]), ["ma([wbc.soybeans], 3)"]);
    // Said outright: "tres cosas:", "dos gráficos", "por separado".
    assert.deepEqual(kinds("tres cosas: reservas en nivel, el riesgo país en variación mensual y las licitaciones"), ["chart", "chart", "auctions"]);
    assert.deepEqual(seriesOf("deuda sobre PIB y tasa promedio de la deuda, dos gráficos"), [[{ id: "sfin.debtq.gdp-share" }], [{ id: "sfin.debtq.avg-rate" }]]);
    assert.deepEqual(seriesOf("blue y ccl por separado"), [[{ id: BLUE }], [{ id: CCL }]]);
    // A pair is one part of the count.
    assert.deepEqual(kinds("dos cosas: la brecha entre el CCL y el mayorista, y un scatter del dólar blue contra el riesgo país"), ["chart", "scatter"]);
    // A widget said first, with the series it needs after it, is a request of its own, whatever came before it.
    assert.deepEqual(kinds("quiero ver el ratio del dólar MEP sobre el blue y también la correlación entre YPF y Galicia"), ["chart", "correlation"]);
    // After a widget that needs no series, an article opens another request.
    const mixed = ask("necesito exportaciones menos importaciones acumulado de 12 meses, el perfil de vencimientos y la tasa promedio de la deuda");
    assert.deepEqual(mixed.map((draft) => draft.kind), ["chart", "maturities", "chart"]);
    assert.deepEqual(mixed[2]?.series, [{ id: "sfin.debtq.avg-rate" }]);
  });

  it("breaks at a full stop, at a question of its own and at a widget asked of what was just drawn", () => {
    const kinds = (message: string) => ask(message).map((draft) => draft.kind);
    // A full stop, a semicolon or a question mark closes a request.
    assert.deepEqual(kinds("poneme el riesgo pais. Y el flujo de la deuda"), ["chart", "sankey"]);
    assert.deepEqual(kinds("tabla de exportaciones e importaciones totales; tambien el saldo comercial en un grafico"), ["table", "chart"]);
    assert.deepEqual(kinds("dolar blue, MEP, CCL y oficial mayorista en un solo grafico. despues tabla del riesgo pais"), ["chart", "table"]);
    // "Com. A 8226" is a name with a full stop in it.
    assert.deepEqual(kinds("el dólar mayorista alrededor de la Com. A 8226"), ["event"]);
    // A number tile, said first, is a request of its own.
    assert.deepEqual(kinds("graficame el dolar blue, y aparte un numero con las reservas"), ["chart", "stat"]);
    assert.deepEqual(kinds("show me the soybean price, and also a tile for Brent oil, then the treasury auctions"), ["chart", "stat", "auctions"]);
    // A question about a route opens a request, and so does "fijate".
    assert.deepEqual(kinds("reservas del central. por otro lado, de donde sale la plata del Tesoro"), ["chart", "sankey"]);
    assert.deepEqual(kinds("mostrame la base monetaria y M2 juntas, y despues de que se compone la creacion de pesos"), ["chart", "sankey"]);
    assert.deepEqual(kinds("primero graficame el dolar MEP, y despues fijate que le paso cuando se levanto el cepo a las personas"), ["chart", "event"]);
    // A widget asked of what was just drawn takes its series.
    const both = ask("salario del sector privado registrado y del publico en un grafico, y de los dos tambien una tabla");
    assert.deepEqual(both.map((draft) => [draft.kind, draft.series?.length]), [["chart", 2], ["table", 2]]);
    assert.deepEqual(kinds("show Brent on a chart, give me its z-score, and a table of soybeans"), ["chart", "chart", "table"]);
    // "En un mismo gráfico" keeps two readings in one chart.
    const same = ask("poné en un mismo gráfico el interanual de la recaudación total y la media móvil de 3 meses de las exportaciones totales");
    assert.deepEqual(exprOf(same[0]), [`yoy([${REVENUE}])`, `ma([${EXPORTS}], 3)`]);
    assert.equal(same.length, 1);
  });

  it("writes the accounts said with 'sin contar', 'sumame' and 'qué parte de'", () => {
    assert.deepEqual(seriesOf("la recaudacion total sin contar los derechos de exportacion"), [[{ op: "diff", a: REVENUE, b: "sspm.142.3_DEREC_2001_M_20" }]]);
    assert.deepEqual(exprOf(ask("sumame iva, ganancias y bienes personales")[0]), ["[sspm.142.3_IVA_2001_M_3] + [sspm.142.3_GANAN_2001_M_9] + [sspm.142.3_BIENE_2001_M_17]"]);
    // "Suma móvil" and "suma de 12 meses" are still windows.
    assert.deepEqual(exprOf(ask("suma de 12 meses de las importaciones")[0]), [`sum([${IMPORTS}], 12)`]);
    assert.deepEqual(exprOf(ask("que parte de las exportaciones son manufacturas de origen agropecuario")[0]), [`[sspm.74.3_IEMOA_0_M_48] / [${EXPORTS}] * 100`]);
    // An index made of pesos is deflated when the request asks for real terms. A quantity index is not.
    assert.deepEqual(seriesOf("el salario privado registrado en terminos reales"), [
      [{ op: "ratio", a: "sspm.149.1_SOR_PRIADO_OCTU_0_25", b: CPI, label: "Índice de salarios, sector privado registrado / IPC" }],
    ]);
    assert.deepEqual(seriesOf("el EMAE en términos reales"), [[{ id: EMAE }]]);
  });

  it("reads the route diagram over the auctions when the diagram is named, and names said in loose words", () => {
    const kinds = (message: string) => ask(message).map((draft) => [draft.kind, draft.flow]);
    assert.deepEqual(kinds("quiero ver el diagrama de a donde va la plata de la deuda del tesoro, refinanciacion, deuda nueva e intereses"), [["sankey", "debt"]]);
    // With no diagram named, the refinancing is still read in the auctions.
    assert.deepEqual(ask("cuánto refinanció el Tesoro y cuánta deuda nueva tomó")[0]?.kind, "auctions");
    const cross = ask("cruzame el precio internacional de la soja contra las divisas que liquida el agro, dispersion");
    assert.deepEqual(cross[0]?.series, [{ id: "wbc.soybeans" }, { id: "sspm.349.2_ACUM_MENSUAL__13" }]);
    // A correlation with a window is one that moves. With a lag it is still a cross.
    assert.match(exprOf(ask("correlación entre YPF y Galicia a 90 ruedas")[0])[0] ?? "", /^corr\(.+, 90\)$/);
    assert.deepEqual(ask("correlación entre actividad económica y empleo registrado con rezago de 3 meses").map((draft) => draft.kind), ["correlation"]);
  });

  it("reads a second wording as the request, and a question about how something moved as a chart", () => {
    assert.deepEqual(exprOf(ask("acumulado de la inflación mensual del núcleo, o sea la suma corrida del cambio mensual del IPC núcleo")[0]), ["cumsum(pct([sspm.148.3_INUCLEONAL_DICI_M_19]))"]);
    const moved = ask("cuánto varió mes a mes la recaudación de IVA");
    assert.deepEqual(moved.map((draft) => [draft.kind, draft.transform, draft.series]), [["chart", "pct", [{ id: "sspm.142.3_IVA_2001_M_3" }]]]);
    // A question about one figure is answered with the figure and its source, and the figure goes on the panel as a tile.
    assert.deepEqual(ask("cuánto es el stock de deuda bruta").map((draft) => [draft.kind, draft.series]), [["stat", [{ id: "sfin.debt.gross" }]]]);
    assert.match(said("cuánto es el stock de deuda bruta"), /Deuda bruta de la Administración Central: /);
    // A figure for each month is a chart, and a figure on a date is only said.
    assert.deepEqual(ask("cuánto se paga de intereses de la deuda por mes").map((draft) => [draft.kind, draft.series]), [["chart", [{ id: "sfin.debt.paid.interest" }]]]);
    assert.deepEqual(ask("¿cuánto valía el dólar el 13 de diciembre de 2023?"), []);
  });

  it("leaves whole what is one request: a pair, a title with a comma, two series with a reading each", () => {
    // Two series, each with its reading, are one chart with a formula a side.
    assert.deepEqual(exprOf(ask("la soja en variación interanual y el riesgo país con media móvil de 10 ruedas")[0]), ["yoy([wbc.soybeans])", `ma([${RISK}], 10)`]);
    // A list that shares one reading is one chart.
    assert.deepEqual(seriesOf("blue, ccl y mep en base 100"), [[{ id: BLUE }, { id: CCL }, { id: "ad.dolar.mep" }]]);
    // "Entre A y B" is one pair, however each is read.
    assert.deepEqual(ask("z-score de la brecha entre el CCL y el oficial suavizada con una media de 20 ruedas").length, 1);
    assert.deepEqual(ask("correlación entre actividad económica y empleo registrado con rezago de 3 meses").map((draft) => draft.kind), ["correlation"]);
    // A widget said after its series is said of all of them, and a statistic said of each series is one chart.
    assert.deepEqual(ask("blue y ccl en una tabla").map((draft) => [draft.kind, draft.series?.length]), [["table", 2]]);
    assert.deepEqual(exprOf(ask("volatilidad del blue y volatilidad del ccl")[0]), [`std(pct([${BLUE}]), 60)`, `std(pct([${CCL}]), 60)`]);
    assert.deepEqual(exprOf(ask("el blue y su volatilidad")[0]), [`std(pct([${BLUE}]), 60)`]);
    // The comma of a published title is not a break.
    assert.equal(ask("cruzá M2 privado, variación interanual del promedio móvil de 30 días con Préstamos de las entidades financieras al sector privado")[0]?.kind, "scatter");
  });

  it("reads the schedule of the debt in loose words, and which debt a question is about", () => {
    const kinds = (message: string) => ask(message).map((draft) => draft.kind);
    assert.deepEqual(kinds("cuánta plata tiene que juntar el Tesoro en los próximos años para pagar la deuda?"), ["maturities"]);
    assert.deepEqual(kinds("when does Argentina's debt come due, and in which currencies?"), ["maturities"]);
    assert.deepEqual(kinds("mostrame el calendario de pagos de bonos y letras del Tesoro año por año"), ["maturities"]);
    // What has to be paid on imports is still a measure, not the schedule.
    assert.deepEqual(kinds("cronograma de pagos de importaciones").includes("maturities"), false);
    assert.deepEqual(kinds("cuánto de capital y cuánto de intereses hay que pagar cada año, separado por moneda"), ["maturities"]);
    // What was already paid is a row of the monthly bulletin, and what the debt accrues is another.
    assert.deepEqual(seriesOf("los intereses de la deuda que se pagaron en el mes"), [[{ id: "sfin.debt.paid.interest" }]]);
    assert.deepEqual(seriesOf("capital de la deuda que venció y se pagó en el mes"), [[{ id: "sfin.debt.paid.principal" }]]);
    assert.deepEqual(seriesOf("intereses que devenga la deuda"), [[{ id: "sfin.debt.paid.interest" }, { id: "sfin.debt.flow.capitalization" }]]);
    assert.match(said("cuánta deuda tenemos con residentes del país"), /Deuda bruta en manos de residentes/);
    assert.match(said("cuánta deuda tenemos con no residentes"), /Deuda bruta en manos de no residentes/);
    assert.match(said("how much principal does the Treasury have to repay within the next 12 months?"), /Vencimientos de capital de la deuda en los próximos doce meses/);
  });
});

describe("kinds of request that writers who never saw the guide kept sending", () => {
  const known = (id: string) => index.has(id);
  const YPF = "d912.ypfd";
  const GGAL = "d912.ggal";
  /** A message, and then another one sent after it on the panel the first one left. */
  const after = (first: string, then: string) => {
    const before = assist(context, first);
    const state = applyActions(blank, before.actions, known);
    const previous = added(before.actions).flatMap((draft) => draft.series ?? []).slice(0, 2);
    return assist({ ...context, state, previous }, then).actions;
  };

  it("reads a window said in words: one period, or its adjective beside the word for a window", () => {
    assert.deepEqual(exprOf(ask("volatilidad móvil de un mes de los retornos diarios de YPF")[0]), [`std(pct([${YPF}]), 21)`]);
    assert.deepEqual(exprOf(ask("correlación móvil anual entre los retornos diarios de YPF y los de Galicia")[0]), [`corr(pct([${YPF}]), pct([${GGAL}]), 250)`]);
    assert.deepEqual(exprOf(ask("rolling quarterly beta of YPF daily returns against Galicia daily returns")[0]), [`beta(pct([${YPF}]), pct([${GGAL}]), 63)`]);
    assert.deepEqual(exprOf(ask("media móvil mensual del riesgo país")[0]), [`ma([${RISK}], 21)`]);
    assert.deepEqual(exprOf(ask("promedio móvil anual del blue")[0]), [`ma([${BLUE}], 250)`]);
    assert.deepEqual(exprOf(ask("volatilidad del blue en una semana")[0]), [`std(pct([${BLUE}]), 5)`]);
    // The adjective alone is still part of a name, or a reading of the series.
    assert.deepEqual(ask("inflación mensual").map((draft) => [draft.series, draft.transform]), [[[{ id: INFLATION }], "level"]]);
    assert.deepEqual(ask("variación mensual de la recaudación").map((draft) => [draft.series, draft.transform]), [[[{ id: REVENUE }], "pct"]]);
  });

  it("applies a follow-up that names no series to what the message before drew", () => {
    assert.deepEqual(after("mostrame el riesgo país", "ahora en una tabla"), [{ type: "addWidget", widget: { kind: "table", series: [{ id: RISK }], transform: "level", span: 2 } }]);
    // "Variación interanual" is in the title of a published series. Here it is how the one already drawn is read.
    assert.deepEqual(after("la recaudación tributaria", "ahora en variación interanual"), [{ type: "updateWidget", id: "w1", patch: { transform: "yoy" } }]);
    assert.deepEqual(after("blue y ccl", "y en barras?"), [{ type: "updateWidget", id: "w1", patch: { mark: "bars" } }]);
    assert.deepEqual(added(after("show me soybeans", "now as a table")).map((draft) => [draft.kind, draft.series?.length]), [["table", 1]]);
    // With nothing drawn before, the same words are read as they always were.
    assert.deepEqual(ask("ahora en una tabla"), []);
  });

  it("splits a list its writer numbered, and reads each item as a request", () => {
    assert.deepEqual(
      ask("1) cuánto está el blue hoy 2) la inflación mensual en un gráfico 3) calendario de calor del riesgo país").map((draft) => [draft.kind, draft.series]),
      [
        ["stat", [{ id: BLUE }]],
        ["chart", [{ id: INFLATION }]],
        ["heatmap", [{ id: RISK }]],
      ],
    );
    assert.deepEqual(ask("Tres cosas: 1. el blue, 2. las reservas y 3. el riesgo país.").map((draft) => draft.series), [[{ id: BLUE }], [{ id: RESERVES }], [{ id: RISK }]]);
    // A figure with a decimal point, or a year, numbers nothing.
    assert.equal(ask("el blue desde 2024. el ccl desde 2025").length <= 2, true);
  });

  it("gives each request of one message its own auctions widget, and moves only one that was already there", () => {
    const views = (actions: DashboardAction[]) => added(actions).map((draft) => [draft.kind, draft.view]);
    assert.deepEqual(views(assist(context, "quiero ver las colocaciones del tesoro; a qué tasas se colocó; y además lo que vence cada año").actions), [
      ["auctions", undefined],
      ["auctions", "rates"],
      ["maturities", undefined],
    ]);
    // Asked in a later message, the same question moves the widget that is open.
    assert.deepEqual(after("las licitaciones del tesoro", "a qué tasas se colocó"), [{ type: "updateWidget", id: "w1", patch: { view: "rates" } }]);
    assert.deepEqual(views(assist(context, "a qué tasas viene colocando deuda el Tesoro").actions), [["auctions", "rates"]]);
    // Other things that are placed are not the Treasury's auctions.
    assert.deepEqual(ask("plazos fijos colocados por los bancos").map((draft) => draft.kind), ["chart"]);
  });

  it("does an operation that names no series on what the message before drew", () => {
    assert.deepEqual(exprOf(added(after("gráfico de Galicia", "ahora con media móvil de 20 ruedas"))[0]), [`ma([${GGAL}], 20)`]);
    assert.deepEqual(exprOf(added(after("riesgo país", "y mostrame el promedio de 3 meses"))[0]), [`ma([${RISK}], 63)`]);
    assert.deepEqual(exprOf(added(after("el blue", "rezagalo 5 ruedas"))[0]), [`lag([${BLUE}], 5)`]);
    // With a series of its own, the operation is of that series.
    assert.deepEqual(exprOf(added(after("el blue", "media móvil de 20 ruedas del riesgo país"))[0]), [`ma([${RISK}], 20)`]);
  });

  it("asks again for the widget just drawn when a request says 'el de…' or 'lo mismo para…'", () => {
    const flows = (actions: DashboardAction[]) => added(actions).map((draft) => [draft.kind, draft.flow]);
    assert.deepEqual(flows(assist(context, "por un lado el sankey de reservas, por otro el de base monetaria").actions), [
      ["sankey", "reserves"],
      ["sankey", "monetary-base"],
    ]);
    assert.deepEqual(flows(after("sankey de la deuda", "ahora lo mismo pero para las cuentas fiscales")), [["sankey", "fiscal"]]);
    // "Lo mismo" is the widget added last, wherever it sits on the board, and nothing when that one takes no subject.
    const board = ["tabla de las reservas", "sankey de la deuda"].reduce((state, message) => applyActions(state, assist({ ...context, state }, message).actions, known), blank);
    const moved = { ...board, widgets: [...board.widgets].reverse() };
    assert.deepEqual(flows(assist({ ...context, state: moved }, "ahora lo mismo pero para las cuentas fiscales").actions), [["sankey", "fiscal"]]);
    const withAuctions = applyActions(board, assist({ ...context, state: board }, "las licitaciones del tesoro").actions, known);
    assert.deepEqual(flows(assist({ ...context, state: withAuctions }, "ahora lo mismo pero para las cuentas fiscales").actions), []);
    assert.deepEqual(ask("mapa de calor del blue y después el del riesgo país").map((draft) => [draft.kind, draft.series]), [
      ["heatmap", [{ id: BLUE }]],
      ["heatmap", [{ id: RISK }]],
    ]);
    // After a series, "el del…" is one more series of the same chart.
    assert.deepEqual(ask("el precio de la soja y el del maíz").map((draft) => draft.series?.length), [2]);
  });

  it("breaks where the connector says the next thing goes apart, when each side names a series", () => {
    assert.deepEqual(
      ask("poneme un gráfico de las reservas y aparte el dato de hoy del riesgo país").map((draft) => [draft.kind, draft.series]),
      [
        ["chart", [{ id: RESERVES }]],
        ["stat", [{ id: RISK }]],
      ],
    );
    assert.deepEqual(ask("exportaciones por un lado y por otro lado importaciones en barras").map((draft) => [draft.series, draft.mark]), [
      [[{ id: EXPORTS }], "line"],
      [[{ id: IMPORTS }], "bars"],
    ]);
    // "Aparte" at the end sets nothing apart: there is no series after it.
    assert.deepEqual(ask("blue y ccl aparte").map((draft) => draft.series?.length), [2]);
  });

  it("reads the auctions before 2021 from the communiqués with the model's reading too", () => {
    const views = (drafts: ReturnType<typeof withModel>) => drafts.map((draft) => [draft.kind, draft.view]);
    const auctions = { kind: { auctions: 0.95 } };
    // The whole history goes back to 2017: the rates are the communiqués' cut rates.
    assert.deepEqual(views(withModel("quiero ver todas las licitaciones historicas, cuanto rollearon de deuda y a que tasas", auctions, {}, {})), [
      ["auctions", undefined],
      ["auctions", "rollover"],
      ["auctions", "cuts"],
    ]);
    // A year before the placements opens on the demand.
    assert.deepEqual(views(withModel("mostrame las licitaciones del tesoro de 2018", auctions, {}, {})), [["auctions", "demand"]]);
    // An account read by the model keeps the other grouping on offer.
    const trade = assist(context, "las exportaciones menos las importaciones dividido por las reservas", {
      steps: ["las exportaciones menos las importaciones dividido por las reservas"],
      answers: [answers({ kind: { chart: 0.9 } })],
      shapes: [shaped({}, {})],
    });
    assert.deepEqual(trade.suggestions, [`([${EXPORTS}] - [${IMPORTS}]) / [${RESERVES}]`]);
  });

  it("puts the placements before the model's reading, and draws the members of a group once", () => {
    // The model reads "tasas … deuda" as a chart of the average rate of the stock.
    const asChart = withModel("a qué tasas se colocó la deuda?", { kind: { chart: 0.9 } }, {}, {});
    assert.deepEqual(asChart.map((draft) => [draft.kind, draft.view]), [["auctions", "rates"]]);
    // What banks, the central bank or companies place is not the Treasury's auctions, with the model or without it.
    for (const message of ["la tasa de los plazos fijos colocados por los bancos", "letras colocadas por el BCRA", "bonos colocados por empresas"]) {
      assert.equal(ask(message).some((draft) => draft.kind === "auctions"), false, message);
      assert.equal(withModel(message, { kind: { chart: 0.9 } }, {}, {}).some((draft) => draft.kind === "auctions"), false, message);
    }
    assert.deepEqual(ask("precios internacionales de la soja, el maíz y el trigo").map((draft) => draft.series), [[{ id: "wbc.soybeans" }, { id: "wbc.maize" }, { id: "wbc.wheat" }]]);
    assert.equal(ask("precios internacionales").length, 4);
  });

  it("falls to the words when the model's reading understood the request and drew nothing", () => {
    // The model takes "en dólares al CCL" for a cross of two series. A cross of one series draws nothing; the words write the account.
    const asCross = withModel("YPF en dólares al CCL", { kind: { scatter: 0.9 } }, {}, {});
    assert.deepEqual(
      asCross.map((draft) => [draft.kind, (draft.series ?? []).map((item) => ("op" in item ? [item.op, item.a, item.b] : item))]),
      [["chart", [["ratio", YPF, CCL]]]],
    );
    assert.deepEqual(withModel("el riesgo país", { kind: { scatter: 0.9 } }, {}, {}).map((draft) => [draft.kind, draft.series]), [["chart", [{ id: RISK }]]]);
  });

  it("says on the widget itself that the stack of paid and capitalized interest is the panel's own sum", () => {
    const [stack] = ask("cuántos intereses devenga la deuda");
    assert.equal(stack?.mark, "stack");
    // The caveat opens the title: a narrow card cuts a long title at its end.
    assert.match(stack?.title ?? "", /^Suma propia, no publicada/);
    const extra = ask("las licitaciones del tesoro y los intereses devengados").find((draft) => draft.kind === "chart");
    assert.match(extra?.title ?? "", /^Suma propia, no publicada/);
    const english = added(assist({ ...context, locale: "en" }, "accrued interest on the debt").actions)[0];
    assert.match(english?.title ?? "", /^Our own sum, not published/);
  });
});
