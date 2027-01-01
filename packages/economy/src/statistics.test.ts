import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { assist, refColumn, type AssistantContext } from "./assistant.js";
import { applyActions, type DashboardAction, type DashboardState, type SeriesRef, type WidgetDraft } from "./dashboard.js";
import { STATISTIC_KINDS, readShape, shapeFromUnknown, shapeRequest, type DecisionAnswers, type ShapeAnswers, type StatisticKind } from "./decision.js";
import { parseFormula } from "./formula.js";
import { RESTRICTED_SERIES } from "./catalog.js";
import { SeriesIndex, mergePacked, packSnapshot } from "./pack.js";

const index = new SeriesIndex(JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")));
const TODAY = "2026-12-18";
const blank: DashboardState = { version: 1, range: { from: "2020-01-01", to: TODAY }, compare: null, widgets: [] };
const context: AssistantContext = { index, state: blank, locale: "es", today: TODAY, extent: { from: "1992-01-01", to: TODAY } };
const known =(id: string) => index.has(id);
const added = (actions: DashboardAction[]): WidgetDraft[] => actions.flatMap((action) => (action.type === "addWidget" ? [action.widget] : []));
const ask = (message: string, from: AssistantContext = context) => added(assist(from, message).actions);
const exprOf = (draft: WidgetDraft | undefined) => (draft?.series ?? []).map((item) => ("expr" in item ? item.expr : JSON.stringify(item)));

const CCL = "ad.dolar.ccl";
const WHOLESALE = "bcra.monetarias.5";
const BLUE = "ad.dolar.blue";
const RISK = "ad.riesgo-pais";
const INFLATION = "bcra.monetarias.27";
const BASE = "bcra.monetarias.15";
const REVENUE = "sspm.172.3_TL_RECAION_M_0_0_17";
const EMAE = "sspm.143.3_NO_PR_2004_A_31";
const EXPORTS = "sspm.74.3_IET_0_M_16";
const IMPORTS = "sspm.74.3_IIT_0_M_25";
const RESERVES = "bcra.monetarias.1";
const YPF = "d912.ypfd";
const WAGES_PRIVATE = "sspm.149.1_SOR_PRIADO_OCTU_0_25";

/** What a model would answer, written by hand. Nothing here calls a model. */
function answers(part: Partial<DecisionAnswers>): DecisionAnswers {
  return { kind: {}, mark: { unspecified: 0.95 }, transform: { unspecified: 0.95 }, flow: { none: 0.99 }, count: {}, together: 0, event: { none: 0.95 }, series: {}, plan: "each", inputTokens: 0, ...part };
}
const shaped = (statistic: Partial<Record<StatisticKind, number>>): ShapeAnswers => ({ cuts: [], account: { none: 0.95 }, statistic, inputTokens: 0 });
const withModel = (message: string, decision: Partial<DecisionAnswers>, statistic: Partial<Record<StatisticKind, number>>) =>
  added(assist(context, message, { steps: [message], answers: [answers(decision)], shapes: [shaped(statistic)] }).actions);

describe("a statistic over what a request names", () => {
  it("measures how much a series moves, on its changes, over the window asked for", () => {
    const [chart] = ask("volatilidad del dólar CCL en 30 ruedas");
    assert.equal(chart?.kind, "chart");
    assert.deepEqual(exprOf(chart), [`std(pct([${CCL}]), 30)`]);
    // With no window given, a daily series takes sixty sessions and a monthly one twelve months.
    assert.deepEqual(exprOf(ask("qué tan volátil es el dólar blue")[0]), [`std(pct([${BLUE}]), 60)`]);
    assert.deepEqual(exprOf(ask("volatilidad de la recaudación")[0]), [`std(pct([${REVENUE}]), 12)`]);
    // What is already a rate moves in points.
    assert.deepEqual(exprOf(ask("volatilidad de la inflación mensual")[0]), [`std(diff([${INFLATION}]), 12)`]);
  });

  it("composes with an account the words name and with one typed with signs", () => {
    // "Brecha" is the ratio the panel already builds: the statistic reads it like a series.
    assert.deepEqual(exprOf(ask("volatilidad de la brecha entre el CCL y el oficial mayorista")[0]), [`std(pct([${CCL}] / [${WHOLESALE}]), 60)`]);
    // A balance crosses zero, so it moves in its own units.
    assert.deepEqual(exprOf(ask("volatilidad de (exportaciones - importaciones) / reservas")[0]), [`std(diff(([${EXPORTS}] - [${IMPORTS}]) / [${RESERVES}]), 12)`]);
    assert.deepEqual(exprOf(ask("z-score de (exportaciones - importaciones) / reservas")[0]), [`zscore(([${EXPORTS}] - [${IMPORTS}]) / [${RESERVES}], 36)`]);
  });

  it("reads how far a series is from its usual value, and from its trend", () => {
    assert.deepEqual(exprOf(ask("z-score del riesgo país")[0]), [`zscore([${RISK}], 250)`]);
    assert.deepEqual(exprOf(ask("a cuántos desvíos de su promedio de 24 meses está la recaudación")[0]), [`zscore([${REVENUE}], 24)`]);
    // A peso amount grows by a rate: its trend is a line in logarithms.
    assert.deepEqual(exprOf(ask("la recaudación respecto de su tendencia")[0]), [`([${REVENUE}] / exp(trend(log([${REVENUE}]))) - 1) * 100`]);
    // A rate can be zero or below: it takes a plain line.
    assert.deepEqual(exprOf(ask("la inflación mensual sin tendencia")[0]), [`[${INFLATION}] - trend([${INFLATION}])`]);
  });

  it("reads two series together over a moving window, on what moves in each", () => {
    const [chart] = ask("correlación móvil entre el riesgo país y el dólar CCL");
    assert.equal(chart?.kind, "chart");
    // Country risk is in points and the dollar is a price.
    assert.deepEqual(exprOf(chart), [`corr(diff([${RISK}]), pct([${CCL}]), 60)`]);
    assert.deepEqual(exprOf(ask("correlación móvil de 36 meses entre la recaudación y el EMAE")[0]), [`corr(yoy([${REVENUE}]), yoy([${EMAE}]), 36)`]);
    assert.deepEqual(exprOf(ask("beta de YPF contra el dólar CCL")[0]), [`beta(pct([${YPF}]), pct([${CCL}]), 60)`]);
    // A plain correlation is still the widget it was.
    assert.equal(ask("correlación entre el riesgo país y el dólar CCL")[0]?.kind, "correlation");
  });

  it("explains one series with others, as a widget and as the part they leave out", () => {
    const [regression] = ask("regresión de la inflación contra la base monetaria y el dólar oficial");
    assert.equal(regression?.kind, "regression");
    // The one explained goes first.
    assert.deepEqual(regression?.series, [{ id: INFLATION }, { id: BASE }, { id: WHOLESALE }]);
    assert.equal(regression?.transform, undefined);
    assert.equal(ask("cuánto de la inflación explican la base monetaria y el dólar oficial")[0]?.kind, "regression");
    assert.equal(ask("regresión en niveles de la inflación contra la base monetaria")[0]?.transform, "level");
    assert.deepEqual(exprOf(ask("residuo de la recaudación contra el EMAE")[0]), [`resid(yoy([${REVENUE}]), yoy([${EMAE}]))`]);
    // With one series there is nothing to explain it with, and the guide says so and draws nothing.
    const alone = assist(context, "regresión del riesgo país");
    assert.deepEqual(added(alone.actions), []);
    assert.match(alone.text, /dos series/);
  });

  it("leaves 'sin el efecto de la inflación' to the account in real terms", () => {
    const drafts = ask("el salario privado sin el efecto de la inflación");
    assert.ok(drafts.every((draft) => exprOf(draft).every((expr) => !expr.startsWith("resid("))));
    assert.ok(drafts.some((draft) => (draft.series ?? []).some((item) => "id" in item ? item.id === WAGES_PRIVATE : "a" in item && item.a === WAGES_PRIVATE)));
  });

  it("continues the line fitted to the range, for as long as the request says", () => {
    const [six] = ask("proyectá la recaudación 6 meses");
    assert.equal(six?.kind, "chart");
    assert.deepEqual(six?.series, [{ id: REVENUE }]);
    assert.equal(six?.projection, 6);
    // A year of a monthly series is twelve periods; of a daily one it is more sessions than a chart projects.
    assert.equal(ask("hacia dónde va la recaudación en un año")[0]?.projection, 12);
    assert.equal(ask("proyectá un año el dólar mayorista")[0]?.projection, 60);
    assert.equal(ask("proyección de la recaudación")[0]?.projection, 12);
    // A trend line is the same line, drawn a little past the last datum.
    assert.equal(ask("tendencia del EMAE")[0]?.projection, 3);
    const reply = assist(context, "proyectá la recaudación 6 meses");
    assert.match(reply.text, /no un pronóstico/);
  });

  it("writes only formulas the parser accepts and the snapshot can compute", () => {
    const messages = [
      "volatilidad del dólar CCL en 30 ruedas",
      "z-score del riesgo país",
      "la recaudación respecto de su tendencia",
      "correlación móvil entre el riesgo país y el dólar CCL",
      "beta de YPF contra el dólar CCL",
      "residuo de la recaudación contra el EMAE",
      "volatilidad de (exportaciones - importaciones) / reservas",
    ];
    for (const message of messages) {
      const [draft] = ask(message);
      const ref = draft?.series?.[0] as SeriesRef | undefined;
      assert.ok(ref && "expr" in ref, message);
      assert.equal(parseFormula(ref.expr).ok, true, message);
      const column = refColumn(index, ref);
      assert.ok(column && column.values.length > 20, `${message}: ${column?.values.length}`);
      assert.ok(Array.from(column.values).every((value) => Number.isFinite(value)), message);
      // Every action is one the reducer keeps.
      assert.equal(applyActions(blank, [{ type: "addWidget", widget: draft as WidgetDraft }], known).widgets.length, 1, message);
    }
  });

  it("reads the same requests in English, and a window given with 'over' as a window", () => {
    assert.deepEqual(exprOf(ask("Volatility of the CCL dollar over 30 sessions")[0]), [`std(pct([${CCL}]), 30)`]);
    assert.deepEqual(exprOf(ask("volatilidad del blue sobre 20 ruedas")[0]), [`std(pct([${BLUE}]), 20)`]);
    assert.deepEqual(exprOf(ask("rolling correlation between country risk and the CCL dollar")[0]), [`corr(diff([${RISK}]), pct([${CCL}]), 60)`]);
    assert.equal(ask("project tax revenue 6 months")[0]?.projection, 6);
    assert.equal(ask("Regression of inflation on the monetary base and the official dollar")[0]?.kind, "regression");
    // "Sobre" between two series is still a division.
    assert.deepEqual(ask("exportaciones sobre reservas")[0]?.series, [{ op: "ratio", a: EXPORTS, b: RESERVES }]);
  });

  it("means BYMA's own indices by 'merval' only where the panel holds them, and says they are private and how they are joined", () => {
    // The panel of this repository has none of them: the names keep their public series.
    assert.deepEqual(ask("merval")[0]?.series, [{ id: "sspm.169.1_MALVAL_0_0_6" }]);
    assert.deepEqual(ask("merval diario")[0]?.series, [{ id: "calc.panel-lider" }]);

    // A private panel: the same file plus the private series, with made-up closes.
    // The private series take the vintage of the file: a merge refuses two vintages, and every refresh moves the file's.
    const packed = JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8"));
    const vintage: string = packed.vintage;
    const days = ["2026-10-15", "2026-10-16", "2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22"];
    const rows = (seriesId: string, from: number, to: number, level: number) =>
      days.slice(from, to).map((period, step) => ({ seriesId, period, vintage, value: level + step }));
    const observations = [
      ...rows("byma.index.merval-previo", 0, 2, 2_000_000),
      ...rows("byma.index.merval", 2, 6, 98_000),
      ...rows("byma.index.general", 2, 6, 97_000),
      ...rows("calc.merval-empalmado", 0, 6, 99_000),
    ];
    const held = RESTRICTED_SERIES.filter((item) => observations.some((row) => row.seriesId === item.id));
    const withPrivate = mergePacked(packed, packSnapshot({ generatedAt: `${vintage}T00:00:00Z`, vintage, series: held, observations, runs: [] }), { partial: true });
    const owner: AssistantContext = { ...context, index: new SeriesIndex(withPrivate) };

    const joined = assist(owner, "merval");
    assert.deepEqual(added(joined.actions)[0]?.series, [{ id: "calc.merval-empalmado" }]);
    assert.match(joined.text, /lo calcula este panel, no BYMA/);
    assert.match(joined.text, /Uso privado/);
    // The note says what the two texts of BYMA say, and that no leave is held.
    assert.match(joined.text, /abierto e ilimitado/);
    assert.match(joined.text, /piden su autorización para usar el contenido y no la tenemos/);
    assert.match(joined.text, /es una aproximación/);
    assert.deepEqual(ask("merval diario", owner)[0]?.series, [{ id: "calc.merval-empalmado" }]);

    const published = assist(owner, "msci merval");
    assert.deepEqual(added(published.actions)[0]?.series, [{ id: "byma.index.merval" }]);
    assert.match(published.text, /Uso privado/);
    assert.doesNotMatch(published.text, /lo calcula este panel/);
    assert.deepEqual(ask("merval anterior", owner)[0]?.series, [{ id: "byma.index.merval-previo" }]);
    assert.deepEqual(ask("índice general de byma", owner)[0]?.series, [{ id: "byma.index.general" }]);
    // A formula over the name takes the series the name means here.
    assert.deepEqual(exprOf(ask("volatilidad de 20 ruedas del merval", owner)[0]), ["std(pct([calc.merval-empalmado]), 20)"]);
    assert.match(assist({ ...owner, locale: "en" }, "merval").text, /Private use/);
    // An index made of pesos is divided by the rate the request names, like an amount in pesos.
    const [inDollars] = ask("merval en dólares ccl", owner);
    assert.equal(ask("merval en dólares ccl", owner).length, 1);
    const [converted] = inDollars?.series ?? [];
    assert.ok(converted && "op" in converted && converted.op === "ratio" && converted.a === "calc.merval-empalmado" && converted.b === "ad.dolar.ccl");
    // Both names in one message: the joined index once, not twice.
    assert.deepEqual(
      ask("mostrame el merval y el merval diario", owner).flatMap((draft) => draft.series ?? []),
      [{ id: "calc.merval-empalmado" }],
    );
  });

  it("names the series the panel reads from abroad, and says what the calculated index is", () => {
    assert.deepEqual(ask("la tasa a 10 años de estados unidos")[0]?.series, [{ id: "ust.10y" }]);
    assert.deepEqual(ask("tasa de la fed")[0]?.series, [{ id: "nyfed.effr" }]);
    assert.deepEqual(ask("el DXY")[0]?.series, [{ id: "fed.usd-broad" }]);
    assert.deepEqual(ask("selic")[0]?.series, [{ id: "bcb.selic" }]);
    assert.deepEqual(ask("tasas americanas")[0]?.series, [{ id: "ust.2y" }, { id: "ust.10y" }]);
    const daily = assist(context, "merval diario");
    assert.deepEqual(added(daily.actions)[0]?.series, [{ id: "calc.panel-lider" }]);
    assert.match(daily.text, /ni el S&P Merval/);
    assert.deepEqual(exprOf(ask("beta de galicia contra el panel líder")[0]), ["beta(pct([d912.ggal]), pct([calc.panel-lider]), 60)"]);
    const regression = ask("regresión del riesgo país contra la tasa a 10 años de estados unidos y el dxy")[0];
    assert.deepEqual(regression?.series, [{ id: RISK }, { id: "ust.10y" }, { id: "fed.usd-broad" }]);
  });

  it("reads a length and the word 'index' outside the names of the series", () => {
    // The ten years of the bond are its name. The window is the one a daily series takes by default.
    assert.deepEqual(exprOf(ask("z-score del 10 años yanqui")[0]), ["zscore([ust.10y], 250)"]);
    assert.deepEqual(exprOf(ask("correlación móvil entre el riesgo país y el 10 años yanqui")[0]), [`corr(diff([${RISK}]), diff([ust.10y]), 60)`]);
    assert.deepEqual(exprOf(ask("how many standard deviations is the US 10-year yield away from its average")[0]), ["zscore([ust.10y], 250)"]);
    // "The broad dollar index" names a series: the regression stays on year-over-year changes.
    const regression = ask("regress soybean prices on the broad dollar index and Brent")[0];
    assert.equal(regression?.kind, "regression");
    assert.equal(regression?.transform, undefined);
    assert.deepEqual(regression?.series?.[1], { id: "fed.usd-broad" });
    // So is the euro against the dollar.
    assert.deepEqual(ask("chart the euro-dollar rate and the broad dollar index").flatMap((draft) => draft.series ?? []), [{ id: "ecb.eurusd" }, { id: "fed.usd-broad" }]);
    // A real per dollar is one series, not the real and the dollar.
    assert.deepEqual(ask("regress exports on the Brazilian real per dollar")[0]?.series, [{ id: EXPORTS }, { id: "bcb.brlusd" }]);
  });

  it("reads the other ways people ask for a fit, a residual and a deviation from trend", () => {
    assert.equal(ask("YPF en función del Brent y del CCL")[0]?.kind, "regression");
    assert.deepEqual(ask("regresá la base contra las reservas")[0]?.series, [{ id: BASE }, { id: RESERVES }]);
    // "La base" is the monetary base only where it stands as a name: a base year and a footing are not a series.
    for (const text of ["cambiá la base a 2015", "sobre la base de las exportaciones, mostrame las importaciones", "poné las reservas en la base 100"]) {
      assert.ok(!ask(text).some((draft) => (draft.series ?? []).some((item) => "id" in item && item.id === BASE)), text);
    }
    // Taking a trend off is not an account between two series.
    assert.deepEqual(exprOf(ask("la inflación mensual menos su tendencia")[0]), [`[${INFLATION}] - trend([${INFLATION}])`]);
    assert.deepEqual(exprOf(ask("cuánto se desvía de su tendencia la recaudación")[0]), [`([${REVENUE}] / exp(trend(log([${REVENUE}]))) - 1) * 100`]);
    assert.deepEqual(exprOf(ask("qué queda de la recaudación una vez que le sacás el efecto del EMAE")[0]), [`resid(yoy([${REVENUE}]), yoy([${EMAE}]))`]);
    assert.deepEqual(exprOf(ask("lo que sobra de la recaudación después de descontar el EMAE")[0]), [`resid(yoy([${REVENUE}]), yoy([${EMAE}]))`]);
    // "El real" is the Brazilian currency when it stands as a name.
    assert.deepEqual(ask("scatter entre el real y el oficial").find((draft) => draft.kind === "scatter")?.series, [{ id: "bcb.brlusd" }, { id: WHOLESALE }]);
    // A message with several requests splits at an order to project.
    const drafts = ask("dame el EMAE y proyectalo 6 meses");
    assert.ok(drafts.some((draft) => draft.projection === 6 && (draft.series ?? []).some((item) => "id" in item && item.id === EMAE)));
  });

  it("takes the model's word for a statistic the words do not name, only when it is firm", () => {
    const series = { [BLUE]: 0.95 };
    const message = "cuánto se sacude el dólar blue";
    assert.deepEqual(exprOf(withModel(message, { kind: { chart: 0.9 }, series }, { volatility: 0.93 })[0]), [`std(pct([${BLUE}]), 60)`]);
    // Under the floor the request is drawn as it was.
    assert.deepEqual(withModel(message, { kind: { chart: 0.9 }, series }, { volatility: 0.6, none: 0.4 })[0]?.series, [{ id: BLUE }]);
    assert.deepEqual(withModel(message, { kind: { chart: 0.9 }, series }, { none: 0.97 })[0]?.series, [{ id: BLUE }]);
    // "Merval diario" is the calculated index, even when the model is sure of the official series that stopped in 2024.
    const table = withModel("mostrame el merval diario y la tasa a 10 años de estados unidos en una tabla", { kind: { table: 0.98 }, count: { "2": 1 }, series: { "ust.10y": 1, "sspm.169.1_MALVAL_0_0_6": 0.99, "calc.panel-lider": 0.05 } }, { none: 0.99 });
    assert.deepEqual(new Set(table[0]?.series?.map((item) => ("id" in item ? item.id : ""))), new Set(["calc.panel-lider", "ust.10y"]));
    // A statistic of two series takes the model's second series when the words gave one.
    const pair = withModel("cómo fue cambiando la relación del riesgo país con el CCL", { kind: { chart: 0.7 }, count: { "2": 0.9 }, series: { [RISK]: 0.95, [CCL]: 0.93 } }, { "moving-correlation": 0.9 });
    assert.deepEqual(exprOf(pair[0]), [`corr(diff([${RISK}]), pct([${CCL}]), 60)`]);
  });

  it("asks the model about the statistic in the small request about the shape", () => {
    const request = shapeRequest("volatilidad del blue", []);
    const question = request.questions.statistic;
    assert.equal(question?.type, "choice");
    assert.deepEqual(Object.keys((question as { criteria: Record<string, string> }).criteria), [...STATISTIC_KINDS]);
    const read = readShape({ answers: { statistic: { probabilities: { volatility: 0.8, none: 0.1, nonsense: 0.1 } }, account: { probabilities: { none: 0.9 } } } }, 0);
    assert.equal(read.statistic?.volatility, 0.8);
    assert.equal((read.statistic as Record<string, number>).nonsense, undefined);
    // A reply from a route that does not ask it yet is read as before.
    assert.deepEqual(shapeFromUnknown({ cuts: [], account: { none: 1 }, inputTokens: 3 })?.statistic, {});
    assert.equal(shapeFromUnknown({ cuts: [], account: {}, statistic: { beta: 0.7, other: 2 }, inputTokens: 0 })?.statistic?.beta, 0.7);
  });
});

describe("what the message before drew", () => {
  const drew = (message: string): { state: DashboardState; previous: SeriesRef[] } => {
    const actions = assist(context, message).actions;
    return { state: applyActions(blank, actions, known), previous: added(actions).flatMap((draft) => draft.series ?? []).slice(0, 2) };
  };
  const after = (first: string, second: string) => {
    const before = drew(first);
    return ask(second, { ...context, state: before.state, previous: before.previous });
  };

  it("is what a request that points back means", () => {
    const [cross] = after("graficame el riesgo país", "y ahora cruzalo con el dólar CCL");
    assert.ok(cross?.kind === "scatter" || cross?.kind === "correlation");
    assert.deepEqual(cross?.series?.map((item) => ("id" in item ? item.id : null)), [RISK, CCL]);
    assert.deepEqual(after("graficame la recaudación", "proyectala 6 meses")[0]?.series, [{ id: REVENUE }]);
    assert.equal(after("graficame la recaudación", "proyectala 6 meses")[0]?.projection, 6);
  });

  it("is what a statistic with no series of its own is about", () => {
    assert.deepEqual(exprOf(after("graficame el riesgo país", "¿y su volatilidad?")[0]), [`std(diff([${RISK}]), 60)`]);
    // The account the message before built is read whole.
    assert.deepEqual(exprOf(after("la brecha entre el CCL y el oficial mayorista", "ahora el z-score")[0]), [`zscore([${CCL}] / [${WHOLESALE}], 250)`]);
  });

  it("is the other side of a statistic of two series that names only one", () => {
    assert.deepEqual(exprOf(after("mostrame el dólar CCL", "su beta respecto al oficial")[0]), [`beta(pct([${CCL}]), pct([${WHOLESALE}]), 60)`]);
    assert.deepEqual(exprOf(after("el dólar oficial", "correlación móvil con el blue")[0]), [`corr(pct([${WHOLESALE}]), pct([${BLUE}]), 60)`]);
    const explained = after("mostrame la recaudación", "y explicala con el EMAE")[0];
    assert.equal(explained?.kind, "regression");
    assert.deepEqual(explained?.series, [{ id: REVENUE }, { id: EMAE }]);
    // Two series named between them are the two it is about.
    assert.deepEqual(exprOf(after("graficame el riesgo país", "correlación móvil entre el blue y el CCL")[0]), [`corr(pct([${BLUE}]), pct([${CCL}]), 60)`]);
  });

  it("is left alone by a request that names its own series and does not point back", () => {
    assert.deepEqual(after("graficame el riesgo país", "mostrame la recaudación")[0]?.series, [{ id: REVENUE }]);
    assert.deepEqual(exprOf(after("graficame el riesgo país", "volatilidad del dólar blue")[0]), [`std(pct([${BLUE}]), 60)`]);
  });

  it("is forgotten once it is off the panel", () => {
    const before = drew("graficame el riesgo país");
    // Undone: the panel is blank again, so there is nothing to point back at.
    const gone = assist({ ...context, state: blank, previous: before.previous }, "¿y su volatilidad?");
    assert.deepEqual(added(gone.actions), []);
    const crossed = ask("y ahora cruzalo con el dólar CCL", { ...context, state: blank, previous: before.previous });
    assert.ok(crossed.every((draft) => !(draft.series ?? []).some((item) => "id" in item && item.id === RISK)));
  });
});
