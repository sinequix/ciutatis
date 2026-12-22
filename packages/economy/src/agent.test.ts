import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { assist, assistWithModel, messageSteps, stepStarts, type AssistantContext, type AssistantLocale, type AssistantReply, type GuideModel } from "./assistant.js";
import { MAX_WIDGETS, applyActions, comparePoints, presetWidgets, seriesRefIds, type DashboardAction, type DashboardState, type WidgetDraft, type WidgetSpec } from "./dashboard.js";
import { pairRef } from "./bands.js";
import { DECISION_KINDS, type AccountKind, type DecisionAnswers, type ShapeAnswers } from "./decision.js";
import { SeriesIndex } from "./pack.js";

/**
 * The failures seen live on 21 December 2026, on the debt view in Spanish. Each message is read with the words alone and
 * again with a model's answers that point the wrong way: the reply has to be the same.
 */

const index = new SeriesIndex(JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")));
const known = (id: string) => index.has(id);
const TODAY = "2026-12-21";

const GD29 = "d912.gd29";
const AL29 = "d912.al29";
const BLUE = "ad.dolar.blue";
const CCL = "ad.dolar.ccl";
const RISK_GAP = "[ad.riesgo-pais] / ma([ad.riesgo-pais], 250) - 1";

const start: DashboardState = { version: 1, range: { from: "2020-01-01", to: TODAY }, compare: null, widgets: [] };
/** The panel the failures were seen on: the debt view, a chart of GD29 (w19) and two charts of the country risk against its average (w20, w21). */
const panel: DashboardState = applyActions(
  start,
  [
    { type: "replaceWidgets", widgets: presetWidgets("debt") },
    { type: "addWidget", widget: { kind: "chart", series: [{ id: GD29 }] } },
    { type: "addWidget", widget: { kind: "chart", series: [{ expr: RISK_GAP }] } },
    { type: "addWidget", widget: { kind: "chart", series: [{ expr: RISK_GAP }], mark: "bars" } },
  ],
  known,
);
const contextOf = (state: DashboardState, locale: AssistantLocale = "es"): AssistantContext => ({ index, state, locale, today: TODAY, extent: { from: "1992-01-01", to: TODAY } });
const context = contextOf(panel);
const english = contextOf(panel, "en");

/** What a model would answer, written by hand. Nothing here calls a model. */
function answers(part: Partial<DecisionAnswers>): DecisionAnswers {
  return { kind: {}, mark: { unspecified: 0.95 }, transform: { unspecified: 0.95 }, flow: { none: 0.99 }, count: {}, together: 0, event: { none: 0.95 }, series: {}, plan: "each", inputTokens: 0, ...part };
}
const shape = (account: AccountKind = "none"): ShapeAnswers => ({ cuts: [], account: { [account]: 0.95 }, inputTokens: 0 });
const withModel = (from: AssistantContext, message: string, decision: Partial<DecisionAnswers>) => assist(from, message, { steps: [message], answers: [answers(decision)], shapes: [shape()] });

/** The message read with the words, and with models that are sure of the wrong thing. */
function readings(message: string, from: AssistantContext = context): Array<[string, AssistantReply]> {
  return [
    ["words", assist(from, message)],
    ["model: chart", withModel(from, message, { kind: { chart: 0.95 }, series: { [GD29]: 0.9 }, count: { "1": 0.9 } })],
    ["model: event", withModel(from, message, { kind: { event: 0.95 }, event: { "fx-regime.2025-04-11": 0.9 }, series: { [GD29]: 0.9 } })],
    ["model: edit", withModel(from, message, { kind: { edit: 0.95 } })],
  ];
}

const added = (actions: DashboardAction[]): WidgetDraft[] => actions.flatMap((action) => (action.type === "addWidget" ? [action.widget] : []));
const idsOf = (drafts: WidgetDraft[]): string[] => [...new Set(drafts.flatMap((draft) => (draft.series ?? []).flatMap(seriesRefIds)))].sort();
const after = (reply: AssistantReply, state: DashboardState = panel): DashboardState => applyActions(state, reply.actions, known);
const widget = (state: DashboardState, id: string): WidgetSpec | undefined => state.widgets.find((item) => item.id === id);

describe("a ratio of two tickers", () => {
  it("reads what already read well", () => {
    const score = added(assist(context, "Z-score del ratio GD30/AL30 en 60 ruedas").actions);
    assert.deepEqual(score.map((draft) => draft.series?.map((item) => ("expr" in item ? item.expr : item))), [["zscore([d912.gd30] / [d912.al30], 60)"]]);
  });

  it("divides one by the other, whichever way the division is said", () => {
    for (const message of ["GD29 dividido AL29", "GD29 / AL29", "ratio GD29/AL29", "Ratio entre GD29 y AL29", "GD29 sobre AL29", "GD29 dividido por AL29"]) {
      const drafts = added(assist(context, message).actions);
      assert.equal(drafts.length, 1, message);
      assert.equal(drafts[0]?.kind, "chart", message);
      assert.deepEqual(drafts[0]?.series?.map((item) => ("op" in item ? [item.op, item.a, item.b] : item)), [["ratio", GD29, AL29]], message);
    }
  });

  it("draws the ratio with its mean and its bands, over the dates asked (failures 1 and 2)", () => {
    const ranged = "Ratio GD29/AL29 con su media y bandas de 1 y 2 desvíos, últimos 3 meses";
    const plain = "Ratio GD29/AL29 con su media y bandas de 1 y 2 desvíos";
    for (const message of [ranged, plain]) {
      for (const [how, reply] of readings(message)) {
        const drafts = added(reply.actions);
        assert.deepEqual(drafts.map((draft) => draft.kind), ["chart"], `${how}: ${message}`);
        assert.deepEqual(drafts[0]?.series, [pairRef(GD29, AL29, "ratio", "GD29/AL29")], `${how}: ${message}`);
        assert.deepEqual(drafts[0]?.bands, { mode: "rolling", window: 20, levels: [1, 2] }, how);
        assert.equal(drafts[0]?.period, message === ranged ? "3m" : undefined, how);
        // The panel keeps its dates: the ones said are the chart's.
        assert.equal(reply.actions.length, 1, how);
        assert.match(reply.text, /media.*±1σ y ±2σ.*20 /, how);
        assert.match(reply.text, /dispersión.*no.*(?:compra|venta)/, how);
        assert.doesNotMatch(reply.text, /todavía no|flotación|No usé/, how);
        assert.equal(/propio rango/.test(reply.text), message === ranged, how);
      }
    }
  });

  it("still reads the bands as the exchange-rate measure when that is what is said", () => {
    const reply = assist(context, "qué pasó con el dólar blue cuando se largaron las bandas en abril del 2025");
    assert.deepEqual(added(reply.actions).map((draft) => [draft.kind, draft.anchors]), [["event", ["fx-regime.2025-04-11"]]]);
  });

  it("never reads bands asked beside a series as the milestone", () => {
    for (const message of ["Ratio GD29/AL29 con bandas", "GD29/AL29 con su media y sus bandas", "el dólar blue con bandas de 2 sigmas", "el dólar blue con bandas"]) {
      const reply = assist(context, message);
      assert.deepEqual(added(reply.actions).map((draft) => draft.kind), ["chart"], message);
      assert.ok(added(reply.actions)[0]?.bands, message);
      assert.doesNotMatch(reply.text, /flotación/, message);
    }
    // The exchange-rate bands are asked for with words of their own, with or without a series.
    for (const message of ["el dólar blue con las bandas cambiarias", "reservas alrededor de las bandas de flotación"]) {
      assert.ok(!added(assist(context, message).actions).some((draft) => draft.bands), message);
    }
  });

  it("draws nothing when one side of the ratio is no series, and says which", () => {
    const reply = assist(context, "ratio GD30/XX99");
    assert.deepEqual(reply.actions, []);
    assert.match(reply.text, /xx99/i);
  });
});

describe("a chart the panel does not have (failure 3)", () => {
  it("names the form, says it is not there yet and says what was drawn instead", () => {
    const cases: Array<[string, RegExp, string[], Partial<WidgetDraft>]> = [
      ["Dólar blue con sus bandas de confianza del 95%", /bandas de confianza/i, [BLUE], { kind: "chart" }],
      ["Histograma de las variaciones diarias del dólar CCL", /histograma/i, [CCL], { kind: "chart", transform: "pct" }],
    ];
    for (const [message, name, ids, draft] of cases) {
      const all = readings(message);
      // The "model: chart" of `readings` is sure of GD29, which this message does not name. Whatever it draws, the form is named.
      const wrong = all.find(([label]) => label === "model: chart")?.[1];
      assert.match(wrong?.text ?? "", name);
      assert.match(wrong?.text ?? "", /todavía no/);
      // The likely answer: a chart, of the series that was named.
      const right = withModel(context, message, { kind: { chart: 0.95 }, series: { [ids[0] as string]: 0.95 }, count: { "1": 0.9 } });
      for (const [how, reply] of [...all.filter(([label]) => label !== "model: chart"), ["model: chart of its series", right] as [string, AssistantReply]]) {
        const drafts = added(reply.actions);
        assert.deepEqual(idsOf(drafts), ids, `${how}: ${message}`);
        assert.equal(drafts[0]?.kind, draft.kind, `${how}: ${message}`);
        if (draft.transform) assert.equal(drafts[0]?.transform, draft.transform, how);
        assert.match(reply.text, name, how);
        assert.match(reply.text, /todavía no/, how);
        assert.match(reply.text, /en su lugar/i, how);
      }
    }
  });


  it("says a pie was asked for and that stacked bars were drawn", () => {
    // On the debt view the stack is already there, and the reply says that it is what stands in for the pie.
    const there = assist(context, "Gráfico de torta de la deuda por moneda");
    assert.deepEqual(there.actions, []);
    assert.match(there.text, /torta.*todavía no.*ya está en el panel: barras apiladas de Deuda en pesos/);
    const reply = assist(contextOf(start), "Gráfico de torta de la deuda por moneda");
    const drafts = added(reply.actions);
    assert.equal(drafts.length, 1);
    assert.equal(drafts[0]?.mark, "stack");
    assert.match(reply.text, /torta/);
    assert.match(reply.text, /todavía no/);
    assert.match(reply.text, /apiladas/);
    const inEnglish = assist(english, "Pie chart of the debt by currency");
    assert.match(inEnglish.text, /pie chart/i);
    assert.match(inEnglish.text, /not available yet/);
  });

  it("draws nothing where the stand-in would mislead", () => {
    const reply = assist(context, "Mapa de la pobreza por provincia");
    assert.deepEqual(reply.actions, []);
    assert.match(reply.text, /mapa/i);
    assert.match(reply.text, /no dibujé nada/i);
  });
});

describe("the mean and the bands of a series", () => {
  const rolling = (window: number, ...levels: Array<1 | 2 | 3>) => ({ mode: "rolling" as const, window, levels });
  const fixed = (...levels: Array<1 | 2 | 3>) => ({ mode: "static" as const, window: 20, levels });

  it("reads the levels, the kind and the window, wherever they are said", () => {
    const cases: Array<[AssistantLocale, string, string[], NonNullable<WidgetDraft["bands"]>]> = [
      ["es", "Bandas de Bollinger del dólar blue, 20 ruedas y 2 desvíos", [BLUE], rolling(20, 2)],
      ["es", "Bollinger del dólar blue a 2 desvíos", [BLUE], rolling(20, 2)],
      ["es", "Bandas de Bollinger de 30 ruedas y 1 desvío del dólar blue", [BLUE], rolling(30, 1)],
      ["es", "bollinger (50, 2) del dólar blue", [BLUE], rolling(50, 2)],
      ["es", "Bandas de Bollinger del dólar blue", [BLUE], rolling(20, 2)],
      ["es", "dólar blue con bandas", [BLUE], rolling(20, 1, 2)],
      ["es", "dólar blue con bandas estáticas", [BLUE], fixed(1, 2)],
      ["es", "dólar blue con bandas móviles de 60 ruedas", [BLUE], rolling(60, 1, 2)],
      ["es", "dólar blue con su media móvil de 50 ruedas y bandas de 2 desvíos", [BLUE], rolling(50, 2)],
      ["es", "dólar blue con su media y ±3σ", [BLUE], rolling(20, 3)],
      ["es", "dólar blue con bandas de uno, dos y tres desvíos", [BLUE], rolling(20, 1, 2, 3)],
      ["es", "mostrame el dólar blue con bandas fijas de 1 desvío", [BLUE], fixed(1)],
      ["en", "blue dollar with its mean and bands of 1 and 2 standard deviations", [BLUE], rolling(20, 1, 2)],
      ["en", "Bollinger bands of the blue dollar, 20 sessions and 2 deviations", [BLUE], rolling(20, 2)],
      ["en", "blue dollar with static bands", [BLUE], fixed(1, 2)],
      ["en", "blue dollar with 60-day rolling bands", [BLUE], rolling(60, 1, 2)],
      ["en", "GD29/AL29 ratio with bands", [AL29, GD29], rolling(20, 1, 2)],
      ["en", "blue dollar with static ±2σ bands", [BLUE], fixed(2)],
      ["en", "GD29/AL29 ratio with its mean and 1 and 2 standard deviation bands", [AL29, GD29], rolling(20, 1, 2)],
    ];
    for (const [locale, message, series, bands] of cases) {
      const reply = assist(contextOf(panel, locale), message);
      const drafts = added(reply.actions);
      assert.equal(drafts.length, 1, `${message}: ${reply.text}`);
      assert.deepEqual([drafts[0]?.kind, idsOf(drafts), drafts[0]?.bands], ["chart", series, bands], message);
      assert.ok(drafts[0]?.series?.every((item) => !("expr" in item)), message);
      assert.match(reply.text, bands.mode === "static" ? /estátic|static/ : new RegExp(`(?:móviles|rolling).*${bands.window} `), message);
      assert.match(reply.text, /dispersión|dispersion/, message);
      assert.doesNotMatch(reply.text, /todavía no|not available yet|No usé|Not used/, message);
      assert.equal(reply.settled, true, message);
      assert.deepEqual(after(reply).widgets.at(-1)?.bands, bands, message);
    }
  });

  it("stays one request wherever the model cuts it", async () => {
    const [first] = added(assist(contextOf(start), "ratio GD29/AL29 con bandas").actions);
    for (const [message, series, bands, period] of [
      ["Ratio GD29/AL29 con su media y bandas de 1 y 2 desvíos, últimos 3 meses", first?.series, rolling(20, 1, 2), "3m"],
      ["Ratio GD29/AL29 con su media y bandas de 1 y 3 desvíos", first?.series, rolling(20, 1, 3), undefined],
      ["Ratio GD29/AL29, con su media y bandas de ±1, ±2 y ±3σ", first?.series, rolling(20, 1, 2, 3), undefined],
      ["Bandas de Bollinger del dólar blue, 20 ruedas y 2 desvíos", [{ id: BLUE }], rolling(20, 2), undefined],
      ["Dólar blue con bandas móviles de 60 ruedas, últimos 6 meses", [{ id: BLUE }], rolling(60, 1, 2), "6m"],
      ["dólar blue, últimos 6 meses", [{ id: BLUE }], undefined, "6m"],
      ["blue dollar, with its mean and bands of 1 and 2 deviations, last 3 months", [{ id: BLUE }], rolling(20, 1, 2), "3m"],
    ] as const) {
      const places = stepStarts(message);
      assert.ok(places.length > 0, message);
      for (const only of [null, ...places.keys()]) {
        const cuts = places.map((_, at) => (only == null || at === only ? 0.99 : 0));
        const model: GuideModel = { decide: async () => null, shape: async () => ({ ...shape(), cuts }) };
        const { reply } = await assistWithModel(contextOf(start), message, model);
        const drafts = added(reply.actions);
        const where = `${message}: cut at ${only ?? "all"}: ${reply.text}`;
        assert.equal(reply.actions.length, 1, where);
        assert.deepEqual([drafts[0]?.kind, drafts[0]?.series, drafts[0]?.bands, drafts[0]?.period], ["chart", series, bands, period], where);
      }
    }
    // Another request after the bands is still another request.
    const two = "Bandas de Bollinger del dólar blue y la inflación mensual";
    assert.equal(messageSteps(two, stepStarts(two).map(() => 0.99), index).length, 2);
    const each = "Reservas, y bandas de Bollinger del dólar blue";
    assert.equal(messageSteps(each, stepStarts(each).map(() => 0.99), index).length, 2);
    // Dates belong to the chart said before them, and to the panel after an order that draws nothing.
    const cutAll = (message: string) => messageSteps(message, stepStarts(message).map(() => 0.99), index);
    assert.deepEqual(cutAll("agregá el blue. Inflación mensual, este año"), ["agregá el blue", "Inflación mensual, este año"]);
    for (const message of ["sacá el último, últimos 3 meses", "sacá el dólar blue, últimos 3 meses"]) assert.equal(cutAll(message).length, 2, message);
  });

  it("reads the same whatever kind the model is sure of", () => {
    const kinds = ["chart", "event", "stat", "table", "range", "edit", "compare", "answer", "correlation", "bridge"] as const;
    for (const kind of kinds) {
      for (const [message, bands, period] of [
        ["Bandas de Bollinger del dólar blue, 20 ruedas y 2 desvíos", rolling(20, 2), undefined],
        ["dólar blue con bandas estáticas, últimos 3 meses", fixed(1, 2), "3m"],
        ["dólar blue, últimos 6 meses", undefined, "6m"],
      ] as const) {
        // The kinds that draw something else are a reading of their own when the message asks for no bands.
        if (!bands && kind !== "chart" && kind !== "range") continue;
        const reply = withModel(context, message, { kind: { [kind]: 0.97 }, series: { [BLUE]: 0.95 }, count: { "1": 0.95 } });
        const drafts = added(reply.actions);
        assert.deepEqual([drafts.length, drafts[0]?.kind, drafts[0]?.bands, drafts[0]?.period, reply.actions.length], [1, "chart", bands, period, 1], `${kind}: ${message}: ${reply.text}`);
        assert.deepEqual(idsOf(drafts), [BLUE], `${kind}: ${message}`);
      }
    }
  });

  it("reads a spread of two bonds as the panel's own spread", () => {
    const [draft] = added(assist(context, "spread GD30/AL30 con bandas").actions);
    assert.deepEqual(draft?.series, [pairRef("d912.gd30", "d912.al30", "spread", "GD30/AL30")]);
    assert.match(assist(context, "spread GD30/AL30 con bandas").text, /porcentaje/);
  });

  it("says when a figure is past what the bands take, and never changes it in silence", () => {
    const short = assist(context, "dólar blue con bandas móviles de 3 ruedas");
    assert.deepEqual(added(short.actions)[0]?.bands, rolling(5, 1, 2));
    assert.match(short.text, /entre 5 y 500/);
    const wide = assist(context, "dólar blue con bandas de 2,5 desvíos");
    assert.deepEqual(added(wide.actions)[0]?.bands, rolling(20, 1, 2));
    assert.match(wide.text, /1, 2 o 3 desvíos/);
  });

  it("asks for the series when none is named, and draws no bands on stacked bars", () => {
    const none = assist(contextOf(start), "bandas de Bollinger");
    assert.deepEqual(none.actions, []);
    assert.match(none.text, /qué serie/);
    const stacked = assist(contextOf(start), "barras apiladas de la deuda por moneda con bandas de 2 desvíos");
    assert.equal(added(stacked.actions)[0]?.mark, "stack");
    assert.equal(added(stacked.actions)[0]?.bands, undefined);
    assert.match(stacked.text, /bandas.*apiladas/);
  });

  it("puts them on the series they were said of, and adds a chart when the one there has none", () => {
    const two = added(assist(contextOf(start), "mostrame el dólar blue con bandas y las reservas").actions);
    assert.deepEqual(two.map((draft) => [idsOf([draft]), draft.bands != null]), [[[BLUE], true], [["bcra.monetarias.1"], false]]);
    const plain = applyActions(start, [{ type: "addWidget", widget: { kind: "chart", series: [{ id: BLUE }] } }], known);
    const once = assist(contextOf(plain), "dólar blue con bandas de 2 desvíos");
    assert.equal(added(once.actions).length, 1);
    const again = assist(contextOf(after(once, plain)), "dólar blue con bandas de 2 desvíos");
    assert.deepEqual(again.actions, []);
    assert.match(again.text, /Ya está en el panel/);
  });
});

describe("a chart with its own range", () => {
  const ranges = (message: string, locale: AssistantLocale = "es", state = start) => {
    const reply = assist(contextOf(state, locale), message);
    return { reply, periods: added(reply.actions).map((draft) => draft.period), moved: reply.actions.some((action) => action.type === "setRange") };
  };

  it("takes the length said in a request for one chart, and leaves the panel's range", () => {
    const cases: Array<[AssistantLocale, string, WidgetDraft["period"]]> = [
      ["es", "Ratio GD29/AL29, últimos 3 meses", "3m"],
      ["es", "el dólar blue en 6 meses", "6m"],
      ["es", "el dólar blue en 6 meses, en barras", "6m"],
      ["es", "el dólar blue en 6 meses con bandas", "6m"],
      ["es", "reservas del último año", "12m"],
      ["es", "mostrame el riesgo país en los últimos 12 meses", "12m"],
      ["es", "dólar blue del último trimestre", "3m"],
      ["es", "volatilidad del dólar CCL en 30 ruedas, últimos 6 meses", "6m"],
      ["es", "reservas de los últimos 5 años", { from: "2021-12-21", to: TODAY }],
      ["en", "blue dollar over the last 3 months", "3m"],
      ["en", "reserves for the last year", "12m"],
    ];
    for (const [locale, message, period] of cases) {
      const { reply, periods, moved } = ranges(message, locale);
      assert.deepEqual([periods, moved], [[period], false], `${message}: ${reply.text}`);
      assert.match(reply.text, /propio rango|its own range/, message);
      assert.doesNotMatch(reply.text, /línea temporal|timeline|No usé|Not used/, message);
    }
  });

  it("still moves the panel for an order about it, for several widgets and for one that is not a chart", () => {
    for (const message of ["poné el panel en los últimos 3 meses", "mostrá todo desde 2023", "mostrame los últimos 3 meses", "reservas e inflación, últimos 3 meses", "rutas del dinero fiscal de los últimos 2 años"]) {
      const { reply, periods, moved } = ranges(message);
      assert.equal(moved, true, `${message}: ${reply.text}`);
      assert.ok(periods.every((period) => period == null), message);
    }
  });

  it("starts the panel where the order says, in both languages", () => {
    for (const [locale, message] of [["es", "mostrá todo desde 2023"], ["en", "show everything since 2023"]] as const) {
      assert.deepEqual(ranges(message, locale).reply.actions, [{ type: "setRange", from: "2023-01-01", to: TODAY }], message);
    }
    assert.deepEqual(ranges("show everything", "en").reply.actions, [{ type: "setRange", ...contextOf(start).extent }]);
  });

  it("does not take the length of a window, a lag or a forecast for a range", () => {
    for (const message of ["volatilidad del dólar CCL en 30 ruedas", "media móvil de 6 meses de las exportaciones", "inflación acumulada en 12 meses", "Pronóstico de la inflación mensual a 12 meses"]) {
      const { reply, periods, moved } = ranges(message);
      assert.deepEqual([periods.every((period) => period == null), moved], [true, false], `${message}: ${reply.text}`);
    }
  });

  it("ends today when the panel's range ends in the past", () => {
    const old = { ...start, range: { from: "2015-01-01", to: "2019-12-31" } };
    assert.deepEqual(ranges("dólar blue, últimos 3 meses", "es", old).periods, [{ from: "2026-09-21", to: TODAY }]);
  });
});

describe("a horizon is not the name of a series (failure 4)", () => {
  it("reads the horizon of a forecast and lists no debt series", () => {
    for (const message of ["Pronóstico de la inflación mensual para los próximos 12 meses", "Pronóstico de la inflación mensual a 12 meses"]) {
      const reply = assist(context, message);
      const [draft, ...more] = added(reply.actions);
      assert.equal(more.length, 0, message);
      assert.deepEqual(draft?.forecast, { method: "auto", horizon: 12, level: 80 }, message);
      assert.deepEqual(idsOf([draft as WidgetDraft]), ["bcra.monetarias.27"], message);
      assert.doesNotMatch(reply.text, /puede ser más de una serie/, message);
      assert.doesNotMatch(reply.text, /doce meses/, message);
      assert.match(reply.text, /pronóstico/, message);
      assert.doesNotMatch(reply.text, /todavía no/, message);
    }
  });
});

describe("a forecast", () => {
  const INFLATION = "bcra.monetarias.27";
  const WHOLESALE = "bcra.monetarias.5";
  const REVENUE = "sspm.172.3_TL_RECAION_M_0_0_17";
  type Forecast = NonNullable<WidgetSpec["forecast"]>;
  const ahead = (horizon: number, method: Forecast["method"] = "auto", level: Forecast["level"] = 80): Forecast => ({ method, horizon, level });

  it("reads the horizon, the method and the level, wherever they are said", () => {
    const cases: Array<[AssistantLocale, string, string, Forecast]> = [
      ["es", "pronóstico de la inflación mensual a 12 meses", INFLATION, ahead(12)],
      ["es", "Pronóstico de la inflación mensual para los próximos 6 meses", INFLATION, ahead(6)],
      ["es", "pronosticá el dólar oficial 30 ruedas", WHOLESALE, ahead(30)],
      ["es", "pronosticame la recaudación un año", REVENUE, ahead(12)],
      ["es", "la recaudación con un pronóstico a 6 meses", REVENUE, ahead(6)],
      ["es", "recaudación, pronóstico a 6 meses, con Holt-Winters, al 95%", REVENUE, ahead(6, "holt-winters", 95)],
      ["es", "pronóstico de la recaudación con Holt a 24 meses", REVENUE, ahead(24, "holt")],
      ["es", "pronóstico de la recaudación con el método Holt amortiguado", REVENUE, ahead(12, "holt-damped")],
      ["es", "pronóstico ingenuo estacional de la recaudación", REVENUE, ahead(12, "snaive")],
      ["es", "pronóstico ingenuo de la recaudación", REVENUE, ahead(12, "naive")],
      ["es", "pronóstico de la recaudación con deriva, 3 meses", REVENUE, ahead(3, "drift")],
      ["es", "pronóstico de la recaudación con un modelo autorregresivo", REVENUE, ahead(12, "ar")],
      ["es", "pronóstico de la recaudación con bandas de confianza del 95%", REVENUE, ahead(12, "auto", 95)],
      ["es", "pronóstico de la recaudación a 6 meses con su intervalo", REVENUE, ahead(6)],
      ["es", "¿cuál es el pronóstico de la recaudación a 6 meses?", REVENUE, ahead(6)],
      ["es", "mostrame la recaudación y pronosticala 6 meses", REVENUE, ahead(6)],
      ["en", "forecast of tax revenue for the next 6 months", REVENUE, ahead(6)],
      ["en", "forecast tax revenue 12 months ahead", REVENUE, ahead(12)],
      ["en", "12-month forecast of tax revenue at 95%", REVENUE, ahead(12, "auto", 95)],
      ["en", "tax revenue with a seasonal naive forecast for 6 months", REVENUE, ahead(6, "snaive")],
      ["en", "tax revenue forecast with damped Holt", REVENUE, ahead(12, "holt-damped")],
    ];
    for (const [locale, message, id, forecast] of cases) {
      const reply = assist(contextOf(start, locale), message);
      const state = after(reply, start);
      assert.equal(state.widgets.length, 1, `${message}: ${reply.text}`);
      assert.deepEqual([state.widgets[0]?.kind, state.widgets[0]?.series, state.widgets[0]?.forecast], ["chart", [{ id }], forecast], message);
      assert.equal(state.widgets[0]?.projection, undefined, message);
      // Thirty sessions or three months are a sliver over the years of the panel, so those two charts have their own dates.
      const short = id === WHOLESALE ? "6m" : forecast.horizon === 3 ? { from: "2025-03-22", to: TODAY } : undefined;
      assert.deepEqual(state.widgets[0]?.period, short, message);
      assert.deepEqual(state.range, start.range, message);
      assert.equal(reply.settled, true, message);
      assert.match(reply.text, locale === "es" ? /Con un pronóstico / : /With a (?:\d|forecast)/, message);
      assert.doesNotMatch(reply.text, /todavía no|not available yet|No usé|Not used|puede ser más de una/, message);
    }
  });

  it("takes the default horizon of the calendar of the series", () => {
    const horizon = (message: string) => added(assist(contextOf(start), message).actions)[0]?.forecast?.horizon;
    assert.equal(horizon("pronóstico del dólar blue"), 60);
    assert.equal(horizon("pronóstico de la recaudación"), 12);
    assert.equal(horizon("pronóstico del dólar blue a 3 meses"), 63);
  });

  it("says it is calculated, points at the card for the method, and states no figure of it", () => {
    const { text } = assist(contextOf(start), "pronóstico de la inflación mensual a 12 meses");
    assert.match(text, /pronóstico.*12 meses/);
    assert.match(text, /[Ll]o calcula Ciutatis/);
    assert.match(text, /no es un dato publicado/);
    assert.match(text, /tarjeta dice qué método/);
    assert.match(text, /80%/);
    const inEnglish = assist(contextOf(start, "en"), "forecast of tax revenue for the next 6 months").text;
    assert.match(inEnglish, /6 months/);
    assert.match(inEnglish, /calculated by Ciutatis/);
    assert.match(inEnglish, /not published data/);
    assert.match(inEnglish, /card says which method/);
  });

  it("says when a horizon or a level is not one it has, and never changes it in silence", () => {
    const far = assist(contextOf(start), "pronóstico del dólar blue a 3 años");
    assert.equal(added(far.actions)[0]?.forecast?.horizon, 250);
    assert.match(far.text, /250/);
    const odd = assist(contextOf(start), "pronóstico de la recaudación al 90%");
    assert.deepEqual(added(odd.actions)[0]?.forecast, ahead(12));
    assert.match(odd.text, /90.*80.*95/);
  });

  it("asks for the series when none is named, and draws none where it does not go", () => {
    const none = assist(contextOf(start), "haceme un pronóstico a 12 meses");
    assert.deepEqual(none.actions, []);
    assert.match(none.text, /serie/);
    const stacked = assist(contextOf(start), "pronóstico de la deuda por moneda en barras apiladas");
    assert.ok(added(stacked.actions).every((draft) => draft.forecast == null));
    assert.match(stacked.text, /apiladas/);
  });

  it("goes on the first series of a chart of several, and says which", () => {
    const reply = assist(contextOf(start), "pronóstico del dólar blue y el CCL a 30 ruedas");
    const [draft] = added(reply.actions);
    assert.deepEqual(draft?.series, [{ id: BLUE }, { id: CCL }]);
    assert.deepEqual(draft?.forecast, ahead(30));
    assert.match(reply.text, /primera serie.*Dólar blue/);
  });

  it("goes with bands, dates of its own and an account", () => {
    const [banded] = added(assist(contextOf(start), "dólar blue con bandas de 2 desvíos y pronóstico a 30 ruedas, últimos 6 meses").actions);
    assert.deepEqual([banded?.bands, banded?.forecast, banded?.period], [{ mode: "rolling", window: 20, levels: [2] }, ahead(30), "6m"]);
    const [ratio] = added(assist(contextOf(start), "ratio GD30/AL30 con pronóstico a 20 ruedas").actions);
    assert.equal(ratio?.series?.length, 1);
    assert.deepEqual(ratio?.forecast, ahead(20));
    const [average] = added(assist(contextOf(start), "pronóstico de la media móvil de 20 ruedas del dólar blue a 30 ruedas").actions);
    assert.match(JSON.stringify(average?.series), /ma\(\[ad\.dolar\.blue\], 20\)/);
    assert.deepEqual(average?.forecast, ahead(30));
  });

  it("leaves the trend line as it was", () => {
    for (const message of ["proyectá la recaudación 6 meses", "la recaudación con su recta de tendencia", "tendencia de la recaudación"]) {
      const reply = assist(contextOf(start), message);
      const [draft] = added(reply.actions);
      assert.ok((draft?.projection ?? 0) > 0, message);
      assert.equal(draft?.forecast, undefined, message);
      assert.match(reply.text, /no (?:es )?un pronóstico/, message);
    }
  });

  it("goes on the series it is said of, in a request for several", () => {
    const horizons = (message: string) => added(assist(contextOf(start), message).actions).map((draft) => [(draft.series?.[0] as { id: string }).id, draft.forecast?.horizon]);
    assert.deepEqual(horizons("mostrame el blue y el pronóstico de la inflación a 6 meses"), [[BLUE, undefined], ["bcra.monetarias.27", 6]]);
    assert.deepEqual(horizons("pronóstico del blue y pronóstico de la inflación"), [[BLUE, 60], ["bcra.monetarias.27", 12]]);
    const { text } = assist(contextOf(start), "pronóstico del blue y pronóstico de la inflación");
    assert.doesNotMatch(text, /No usé|primera serie/);
  });

  it("goes up to the end of the year, or to a date", () => {
    // Today is 2026-12-21: eight sessions are left in the year, counted from the last figure.
    for (const message of ["pronóstico de la recaudación hasta diciembre 2027", "pronóstico de la recaudación para fin de 2027"]) {
      const reply = assist(contextOf(start), message);
      const horizon = added(reply.actions)[0]?.forecast?.horizon ?? 0;
      assert.ok(horizon >= 12 && horizon <= 16, `${message}: ${horizon}`);
      assert.doesNotMatch(reply.text, /No usé/, message);
      assert.equal(reply.actions.length, 1, message);
    }
    const year = assist(contextOf(start), "quiero un pronóstico de reservas para fin de año");
    assert.doesNotMatch(year.text, /No usé/);
    assert.ok((added(year.actions)[0]?.forecast?.horizon ?? 99) < 30, year.text);
    assert.equal(added(assist(contextOf(start), "pronóstico de la recaudación para el año que viene").actions)[0]?.forecast?.horizon, 12);
  });

  it("does not calculate one in place of the survey of the Central Bank", () => {
    const reply = assist(contextOf(start), "pronóstico de inflación del REM");
    assert.ok(added(reply.actions).every((draft) => draft.forecast == null), reply.text);
  });

  it("keeps the confidence bands of a series with no forecast as missing", () => {
    assert.match(assist(contextOf(start), "dólar blue con bandas de confianza del 95%").text, /todavía no/);
  });

  it("never says it added one to a full panel", () => {
    let full = panel;
    while (full.widgets.length < MAX_WIDGETS) full = applyActions(full, [{ type: "addWidget", widget: { kind: "stat", series: [{ id: "bcra.monetarias.1" }] } }], known);
    const reply = assist(contextOf(full), "pronóstico de la recaudación a 6 meses");
    assert.deepEqual(reply.actions, []);
    assert.match(reply.text, /habría/i);
    assert.doesNotMatch(reply.text, /(?:^|\n|\. )(?:Agregué|Dibujé|Puse)/);
  });

  it("reads the same whatever the model is sure of, and wherever it cuts", async () => {
    const message = "Pronóstico de la recaudación, próximos 12 meses, con Holt y al 95%";
    const expected = [[{ id: REVENUE }], ahead(12, "holt", 95)];
    for (const kind of ["chart", "event", "stat", "range", "edit", "compare", "answer", "regression"] as const) {
      const reply = assist(contextOf(start), message, {
        steps: [message],
        answers: [answers({ kind: { [kind]: 0.97 }, series: { [REVENUE]: 0.95 }, count: { "1": 0.95 } })],
        shapes: [{ ...shape(), statistic: { projection: 0.95 } } as ShapeAnswers],
      });
      const drafts = added(reply.actions);
      assert.deepEqual([drafts.length, reply.actions.length, drafts[0]?.kind, drafts[0]?.projection], [1, 1, "chart", undefined], `${kind}: ${reply.text}`);
      assert.deepEqual([drafts[0]?.series, drafts[0]?.forecast], expected, kind);
    }
    const places = stepStarts(message);
    for (const only of [null, ...places.keys()]) {
      const cuts = places.map((_, at) => (only == null || at === only ? 0.99 : 0));
      const { reply } = await assistWithModel(contextOf(start), message, { decide: async () => null, shape: async () => ({ ...shape(), cuts }) });
      const state = after(reply, start);
      assert.deepEqual([state.widgets.length, state.widgets[0]?.series, state.widgets[0]?.forecast], [1, ...expected], `cut at ${only ?? "all"}: ${reply.text}`);
      assert.deepEqual(state.range, start.range);
    }
  });
});

describe("a comparison of up to four dates", () => {
  const FOUR = ["2023-12-31", "2024-06-30", "2024-12-31", TODAY];
  const pointsOf = (state: DashboardState) => comparePoints(state.compare);
  const on = (...points: string[]): DashboardState => applyActions(start, [{ type: "setComparePoints", points }], known);
  const says = (message: string, state: DashboardState, locale: AssistantLocale = "es", extra: Partial<AssistantContext> = {}) => {
    const reply = assist({ ...contextOf(state, locale), ...extra }, message);
    return { reply, state: applyActions(state, reply.actions, known) };
  };

  it("takes three or four dates, and two as it did", () => {
    const four = assist(contextOf(start), "compará diciembre 2023, junio 2024, diciembre 2024 y hoy");
    assert.deepEqual(four.actions, [{ type: "setComparePoints", points: FOUR }]);
    for (const [at, date] of FOUR.entries()) assert.match(four.text, new RegExp(`${date} \\(${"ABCD"[at]}\\)`));
    assert.match(four.text, /cambio entre/);
    assert.match(four.text, /en vez de la serie/);
    assert.deepEqual(assist(contextOf(start, "en"), "compare December 2023, June 2024 and today").actions, [{ type: "setComparePoints", points: ["2023-12-31", "2024-06-30", TODAY] }]);
    const two = assist(contextOf(start), "compará diciembre 2023 con hoy");
    assert.deepEqual(two.actions, [{ type: "setCompare", a: "2023-12-31", b: TODAY }]);
    assert.match(two.text, /cambio entre.*en vez de la serie/);
  });

  it("grows the range to hold every date, and keeps the series that is named", () => {
    const { state } = says("compará diciembre 2015, diciembre 2019 y diciembre 2023", start);
    assert.deepEqual([pointsOf(state), state.range.from], [["2015-12-31", "2019-12-31", "2023-12-31"], "2015-12-31"]);
    const { state: withSeries } = says("compará el dólar blue en diciembre 2023, junio 2024 y hoy", start);
    assert.deepEqual([pointsOf(withSeries), withSeries.widgets.map((widget) => widget.series)], [["2023-12-31", "2024-06-30", TODAY], [[{ id: BLUE }]]]);
  });

  it("says which four it took when more are named", () => {
    const { reply, state } = says("compará diciembre 2021, diciembre 2022, diciembre 2023, diciembre 2024 y hoy", start);
    assert.deepEqual(pointsOf(state), ["2021-12-31", "2022-12-31", "2023-12-31", "2024-12-31"]);
    assert.match(reply.text, /cuatro/);
    assert.match(reply.text, new RegExp(`afuera.*${TODAY}`));
  });

  it("adds, takes off and changes a date", () => {
    const three = on("2023-12-31", "2024-06-30", TODAY);
    const cases: Array<[AssistantLocale, string, string[]]> = [
      ["es", "agregá marzo 2025 a la comparación", ["2023-12-31", "2024-06-30", "2025-03-31", TODAY]],
      ["en", "add March 2025 to the comparison", ["2023-12-31", "2024-06-30", "2025-03-31", TODAY]],
      ["es", "sacá junio 2024 de la comparación", ["2023-12-31", TODAY]],
      ["en", "remove June 2024 from the comparison", ["2023-12-31", TODAY]],
      ["es", "sacá el punto B de la comparación", ["2023-12-31", TODAY]],
      ["es", "cambiá el punto B a enero 2025", ["2023-12-31", "2025-01-31", TODAY]],
      ["es", "cambiá junio 2024 por enero 2025 en la comparación", ["2023-12-31", "2025-01-31", TODAY]],
      ["en", "change point B to January 2025", ["2023-12-31", "2025-01-31", TODAY]],
      ["es", "dejá de comparar", []],
      ["es", "sacá la comparación", []],
      ["en", "stop comparing", []],
    ];
    for (const [locale, message, points] of cases) {
      const { reply, state } = says(message, three, locale);
      assert.deepEqual(pointsOf(state), points, `${message}: ${reply.text}`);
      assert.deepEqual(state.widgets, [], message);
      for (const [at, date] of points.entries()) assert.match(reply.text, new RegExp(`${date} \\(${"ABCD"[at]}\\)`), message);
    }
  });

  it("changes nothing when the order cannot be done, and says why", () => {
    const four = on(...FOUR);
    for (const [message, state, words] of [
      ["agregá marzo 2025 a la comparación", four, /cuatro/],
      ["agregá marzo 2025 a la comparación", start, /comparación/],
      ["sacá marzo 2025 de la comparación", four, /2025-03/],
      ["sacá el punto D de la comparación", on("2023-12-31", TODAY), /D/],
      ["cambiá el punto B a enero 2025", start, /comparación/],
      ["dejá de comparar", start, /comparación/],
    ] as Array<[string, DashboardState, RegExp]>) {
      const { reply, state: next } = says(message, state);
      assert.deepEqual(next, state, `${message}: ${reply.text}`);
      assert.match(reply.text, words, message);
      assert.equal(reply.understood, true, message);
    }
    // One date left is no comparison.
    const { reply, state } = says("sacá diciembre 2023 de la comparación", on("2023-12-31", TODAY));
    assert.deepEqual(pointsOf(state), []);
    assert.match(reply.text, /dos fechas/);
  });

  it("answers how much changed between two points, from the series", () => {
    const base = applyActions(on(...FOUR), [{ type: "addWidget", widget: { kind: "chart", series: [{ id: BLUE }] } }], known);
    const direct = assist(contextOf(base), "¿cuánto cambió el dólar blue entre 2023-12-31 y 2024-12-31?").text.split("\n")[0] as string;
    assert.match(direct, /2023-12-31.*2024-12-31.*Diferencia/);
    for (const [locale, message, extra] of [
      ["es", "¿cuánto cambió el dólar blue entre A y C?", {}],
      ["es", "¿cuánto cambió entre A y C?", { focus: "w1" }],
      ["es", "¿cuánto cambió de A a C?", { focus: "w1" }],
      ["es", "¿cuánto cambió entre el punto A y el punto C?", { focus: "w1" }],
    ] as Array<[AssistantLocale, string, Partial<AssistantContext>]>) {
      const { reply } = says(message, base, locale, extra);
      assert.deepEqual(reply.actions, [], message);
      assert.ok(reply.text.startsWith(direct), `${message}: ${reply.text}`);
      assert.ok(reply.citations.length > 0, message);
      assert.match(reply.text, /No es un dato oficial/, message);
    }
    assert.match(says("how much did it change between A and C?", base, "en", { focus: "w1" }).reply.text, /2023-12-31.*2024-12-31/);
    assert.match(says("¿cuánto valía en B?", base, "es", { focus: "w1" }).reply.text, /2024-06-30/);
    // With no series said and none in focus, it asks. With no such point, it says so.
    assert.match(says("¿cuánto cambió entre A y C?", on(...FOUR)).reply.text, /serie/);
    assert.match(says("¿cuánto cambió el dólar blue entre A y D?", on("2023-12-31", TODAY)).reply.text, /D/);
  });

  it("stays one request wherever the model cuts it, whatever kind it is sure of", async () => {
    const message = "compará diciembre 2023, junio 2024, diciembre 2024 y hoy";
    const places = stepStarts(message);
    assert.equal(places.length, 3);
    for (const only of [null, ...places.keys()]) {
      const cuts = places.map((_, at) => (only == null || at === only ? 0.99 : 0));
      const { reply } = await assistWithModel(contextOf(start), message, { decide: async () => null, shape: async () => ({ ...shape(), cuts }) });
      assert.deepEqual(reply.actions, [{ type: "setComparePoints", points: FOUR }], `cut at ${only ?? "all"}`);
    }
    for (const kind of ["compare", "range", "chart", "event", "edit", "answer", "table"] as const) {
      const reply = withModel(contextOf(start), message, { kind: { [kind]: 0.97 } });
      assert.deepEqual(reply.actions, [{ type: "setComparePoints", points: FOUR }], `${kind}: ${reply.text}`);
      const order = withModel(contextOf(on(...FOUR.slice(0, 3))), "agregá hoy a la comparación", { kind: { [kind]: 0.97 } });
      assert.deepEqual(order.actions, [{ type: "setComparePoints", points: FOUR }], `${kind}: ${order.text}`);
    }
  });
});

describe("a full panel (failure 5)", () => {
  let full = panel;
  while (full.widgets.length < MAX_WIDGETS) full = applyActions(full, [{ type: "addWidget", widget: { kind: "stat", series: [{ id: "bcra.monetarias.1" }] } }], known);

  it("never says it added what it did not", () => {
    for (const message of ["agregá el dólar blue", "Volatilidad del dólar CCL en 30 ruedas", "agregá el mapa del dinero", "GD29 dividido AL29", "Bandas de Bollinger del dólar blue"]) {
      const reply = assist(contextOf(full), message);
      assert.deepEqual(reply.actions, [], message);
      assert.match(reply.text, /no agregué ninguno/, message);
      assert.doesNotMatch(reply.text, /(?:^|\n|\. )(?:Agregué|Dibujé|Puse)/, message);
      assert.match(reply.text, /habría/, message);
    }
    const inEnglish = assist(contextOf(full, "en"), "add the blue dollar");
    assert.deepEqual(inEnglish.actions, []);
    assert.doesNotMatch(inEnglish.text, /(?:^|\n|\. )(?:Added|Drew)/);
    assert.match(inEnglish.text, /would have/);
  });

  it("still says it added what fits after one is taken out", () => {
    const reply = assist(contextOf(full), "sacá el último widget y agregá el dólar blue");
    assert.equal(after(reply, full).widgets.length, MAX_WIDGETS);
    assert.match(reply.text, /Agregué/);
  });
});

describe("widgets named by place and by what they draw (failure 6)", () => {
  it("removes the last three", () => {
    for (const [how, reply] of readings("Sacá los últimos tres widgets")) {
      assert.deepEqual(after(reply).widgets.map((item) => item.id), panel.widgets.slice(0, -3).map((item) => item.id), how);
    }
  });

  it("removes the chart of a ticker and leaves the rest", () => {
    for (const [how, reply] of readings("Sacá el gráfico de GD29")) assert.deepEqual(reply.actions, [{ type: "removeWidget", id: "w19" }], how);
  });

  it("finds a series inside a formula", () => {
    for (const [how, reply] of readings("Quitá los gráficos de riesgo país")) {
      assert.deepEqual(reply.actions, [{ type: "removeWidget", id: "w20" }, { type: "removeWidget", id: "w21" }], how);
    }
  });

  it("keeps removing the charts of several series", () => {
    const state = applyActions(start, [{ type: "addWidget", widget: { kind: "chart", series: [{ id: "sspm.74.3_IET_0_M_16" }] } }, { type: "addWidget", widget: { kind: "chart", series: [{ id: "sspm.74.3_IIT_0_M_25" }] } }, { type: "addWidget", widget: { kind: "chart", series: [{ id: BLUE }] } }], known);
    assert.deepEqual(after(assist(contextOf(state), "Quitá los gráficos de exportaciones e importaciones"), state).widgets.map((item) => item.series), [[{ id: BLUE }]]);
  });

  it("takes the sources widget off instead of listing the sources", () => {
    const state = applyActions(panel, [{ type: "addWidget", widget: { kind: "sources" } }], known);
    for (const message of ["quitá las fuentes", "sacá el widget de fuentes"]) {
      const reply = assist(contextOf(state), message);
      assert.deepEqual(reply.actions, [{ type: "removeWidget", id: "w22" }], message);
    }
    // Asked about, they are still an answer in words.
    const told = assist(context, "¿cuáles son las fuentes?");
    assert.deepEqual(told.actions, []);
    assert.match(told.text, /Fuentes de esta foto/);
  });
});

describe("two edits of one widget (failure 7)", () => {
  it("widens the last chart and gives it the title said", () => {
    for (const [how, reply] of readings("Hacé más ancho el último gráfico y ponele de título Arbitraje 2030")) {
      const state = after(reply);
      assert.equal(state.widgets.length, panel.widgets.length, how);
      assert.equal(widget(state, "w21")?.title, "Arbitraje 2030", how);
      assert.ok((widget(state, "w21")?.span ?? 0) > (widget(panel, "w21")?.span ?? 0), how);
      assert.doesNotMatch(reply.text, /No entendí|Ya está en el panel/, how);
      assert.deepEqual(widget(state, "w19"), widget(panel, "w19"), how);
    }
    const reply = assist(english, "Make the last chart wider and title it Arbitrage 2030");
    assert.equal(widget(after(reply), "w21")?.title, "Arbitrage 2030");
  });
});

describe("a model that is sure of another kind", () => {
  it("changes nothing of a forecast, a comparison, or what is marked on a chart", async () => {
    const compared = applyActions(panel, [{ type: "setComparePoints", points: ["2023-12-31", "2024-06-30", "2024-12-31"] }], known);
    const cases: Array<[string, AssistantContext]> = [
      ["pronóstico de la inflación mensual a 12 meses", context],
      ["pronosticá el dólar oficial 30 ruedas", context],
      ["forecast of country risk for the next 30 days", english],
      ["dólar blue con una línea en 1.500", context],
      ["riesgo país con bandas de 2 desvíos, pronóstico a 20 ruedas y una línea en 700", context],
      ["compará diciembre 2023, junio 2024, diciembre 2024 y hoy", context],
      ["compare December 2023, June 2024 and today", english],
      ["agregá marzo 2025 a la comparación", contextOf(compared)],
      ["sacá junio 2024 de la comparación", contextOf(compared)],
      ["dejá de comparar", contextOf(compared)],
      ["agregale un pronóstico a 12 meses", { ...context, focus: "w19" }],
      ["marcá el 14/04/2025 como «salida del cepo»", { ...context, focus: "w19" }],
      ["agregale una línea en 1.500", { ...context, focus: "w19" }],
      ["agregale el promedio de 200 ruedas en punteado", { ...context, focus: "w19" }],
      ["más ancho y título Arbitraje", { ...context, focus: "w19" }],
    ];
    for (const [message, from] of cases) {
      const words = assist(from, message).actions;
      assert.ok(words.length > 0, message);
      for (const kind of DECISION_KINDS) {
        const decision = answers({ kind: { [kind]: 0.97 }, series: { [GD29]: 0.9 }, count: { "1": 0.9 }, event: { "fx-regime.2025-04-11": 0.9 } });
        const { reply } = await assistWithModel(from, message, { decide: async () => decision, shape: async () => shape() });
        assert.deepEqual(reply.actions, words, `${kind}: ${message}`);
      }
    }
  });
});
