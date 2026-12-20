import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { assist, composition, requestParts, type AssistantContext } from "./assistant.js";
import { applyActions, type DashboardAction, type DashboardState, type WidgetDraft } from "./dashboard.js";
import { MAX_PERIODS, parseFormula } from "./formula.js";
import { SeriesIndex } from "./pack.js";

// Messages with several requests, accounts said in words, and the readings that would draw a confident wrong line.
// Nothing here calls a model.
const index = new SeriesIndex(JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")));
const TODAY = "2026-12-18";
const blank: DashboardState = { version: 1, range: { from: "2020-01-01", to: TODAY }, compare: null, widgets: [] };
const es: AssistantContext = { index, state: blank, locale: "es", today: TODAY, extent: { from: "1992-01-01", to: TODAY } };
const en: AssistantContext = { ...es, locale: "en" };
const added = (actions: DashboardAction[]): WidgetDraft[] => actions.flatMap((action) => (action.type === "addWidget" ? [action.widget] : []));
const ask = (message: string, from: AssistantContext = es) => added(assist(from, message).actions);
const lines = (draft: WidgetDraft | undefined) => (draft?.series ?? []).map((item) => ("expr" in item ? item.expr : "id" in item ? item.id : JSON.stringify(item)));
const drawn = (message: string, from: AssistantContext = es) => ask(message, from).map(lines);
const said = (message: string, from: AssistantContext = es) => assist(from, message).text;

const RISK = "ad.riesgo-pais";
const BLUE = "ad.dolar.blue";
const MEP = "ad.dolar.mep";
const CCL = "ad.dolar.ccl";
const WHOLESALE = "bcra.monetarias.5";
const EMAE = "sspm.143.3_NO_PR_2004_A_31";
const CPI = "sspm.148.3_INIVELNAL_DICI_M_26";
const CORE = "sspm.148.3_INUCLEONAL_DICI_M_19";
const WAGES = "sspm.149.1_TL_INDIIOS_OCTU_0_21";
const BASE = "bcra.monetarias.15";
const M2 = "bcra.monetarias.109";
const TCRM = "sspm.116.4_TCRZE_2015_D_36_4";

describe("a message split into requests", () => {
  it("splits a list whose later parts point back at the first", () => {
    assert.deepEqual(requestParts(es, "riesgo país, su máximo de un año, cuánto cayó contra ese máximo en %, y también el blue"), [
      "riesgo país",
      "su máximo de un año",
      "cuánto cayó contra ese máximo en %",
      "el blue",
    ]);
    // Two series and how they are drawn are one request.
    assert.deepEqual(requestParts(es, "salarios y precios en base 100"), ["salarios y precios en base 100"]);
  });

  it("reads a fall against a high said before, and the series named after it", () => {
    assert.deepEqual(drawn("riesgo país, su máximo de un año, cuánto cayó contra ese máximo en %, y también el blue"), [
      [RISK],
      [`high([${RISK}], 250)`],
      [`([${RISK}] / high([${RISK}], 250) - 1) * 100`],
      [BLUE],
    ]);
  });

  it("reads 'su' further in as the series the requests are about, not the line drawn last", () => {
    assert.deepEqual(drawn("el EMAE, después su variación interanual, y después cuánto se desvía de su tendencia en porcentaje"), [
      [EMAE],
      [`yoy([${EMAE}])`],
      [`([${EMAE}] / exp(trend(log([${EMAE}]))) - 1) * 100`],
    ]);
    // "De ella" is the average drawn just before.
    assert.deepEqual(drawn("de YPF su media móvil de 200 ruedas, cuánto se aleja de ella en porcentaje, y el dólar mep"), [
      ["ma([d912.ypfd], 200)"],
      ["([d912.ypfd] / ma([d912.ypfd], 200) - 1) * 100"],
      [MEP],
    ]);
  });

  it("reads an account between the two series drawn before", () => {
    assert.deepEqual(drawn("el ccl y el mep, luego su brecha"), [[CCL, MEP], [`[${CCL}] / [${MEP}]`]]);
    assert.deepEqual(drawn("AL30 y GD30 en pesos, después la brecha porcentual entre ambos y su media móvil de 3 meses"), [
      ["d912.al30", "d912.gd30"],
      ["([d912.al30] / [d912.gd30] - 1) * 100"],
      ["ma(([d912.al30] / [d912.gd30] - 1) * 100, 63)"],
    ]);
    // The operation is of each series, and the account is between the two, whichever is said first.
    const difference = [`yoy([${WAGES}]) - yoy([${CPI}])`];
    assert.deepEqual(drawn("salarios e IPC, y la diferencia entre sus variaciones interanuales").at(-1), difference);
    assert.deepEqual(drawn("salarios e IPC, y entre sus variaciones interanuales la diferencia").at(-1), difference);
    // "Its moving average" after a ratio of two series is the ratio's, not each series'.
    assert.deepEqual(drawn("oro y plata, la relación oro/plata, y su media móvil de 12 meses"), [
      ["wbc.gold", "wbc.silver", "[wbc.gold] / [wbc.silver]"],
      ["ma([wbc.gold] / [wbc.silver], 12)"],
    ]);
  });

  it("reads 'it' as the series drawn first, and the other side as the one named", () => {
    assert.deepEqual(drawn("plot the blue dollar, then its 21-session moving average, and then the gap between it and the official rate", en), [
      [BLUE],
      [`ma([${BLUE}], 21)`],
      [`[${BLUE}] / [${WHOLESALE}]`],
    ]);
  });

  it("repeats the requests before for another series with 'lo mismo para'", () => {
    assert.deepEqual(drawn("la base monetaria, su variación interanual, y lo mismo para M2"), [[BASE], [`yoy([${BASE}])`], [M2], [`yoy([${M2}])`]]);
  });
});

describe("accounts said in words", () => {
  it("reads a series measured in another as a ratio, and keeps it when the series are drawn apart too", () => {
    assert.deepEqual(drawn("el brent medido en onzas de oro"), [["[wbc.brent] / [wbc.gold]"]]);
  });

  it("reads the year-on-year inflation of two indexes, and 'la del' as the same operation of the other", () => {
    assert.deepEqual(drawn("la inflación interanual del IPC núcleo menos la del nivel general"), [[`yoy([${CORE}]) - yoy([${CPI}])`]]);
  });

  it("reads how far a series is from its own average, with the window in words", () => {
    assert.deepEqual(drawn("del tipo de cambio real multilateral, qué tan lejos está de su promedio de dos años, en %"), [[`([${TCRM}] / ma([${TCRM}], 500) - 1) * 100`]]);
    // A window and nothing it is of names no series: "dos años" is not the two-year Treasury.
    assert.equal(ask("el promedio de dos años").length, 0);
  });

  it("writes each line on the calendar of its own series", () => {
    assert.deepEqual(drawn("la soja en variación interanual y el riesgo país con media móvil de 10 ruedas"), [["yoy([wbc.soybeans])", `ma([${RISK}], 10)`]]);
  });

  it("says when a length counted in sessions is read on a monthly series", () => {
    assert.deepEqual(drawn("la soja con media móvil de 20 ruedas"), [["ma([wbc.soybeans], 2)"]]);
    assert.match(said("la soja con media móvil de 20 ruedas"), /20 ruedas/);
  });

  it("keeps the length said in words, the marks said of each line and an average said with its length", () => {
    assert.deepEqual(drawn("US 10-year minus 2-year Treasury yield, smoothed over a week", en), [["ma([ust.10y] - [ust.2y], 5)"]]);
    const marked = ask("el dólar blue en barras y encima su media móvil de 21 ruedas en línea");
    assert.deepEqual(marked.map(lines), [[BLUE, `ma([${BLUE}], 21)`]]);
    assert.deepEqual(marked[0]?.marks, ["bars", "line"]);
    assert.deepEqual(drawn("la inflación mensual del IPC núcleo desfasada tres meses, con promedio de 3 meses"), [[`ma(lag(pct([${CORE}]), 3), 3)`]]);
    assert.deepEqual(drawn("show the daily change of the effective fed funds rate", en), [["diff([nyfed.effr])"]]);
  });

  it("shows an account asked as of today as a figure", () => {
    const [risk] = ask("que z-score a un año tiene hoy el riesgo pais");
    assert.equal(risk?.kind, "stat");
    assert.deepEqual(lines(risk), [`zscore([${RISK}], 250)`]);
    const [latest] = ask("latest 3-month correlation between the daily returns of the blue and the mep", en);
    assert.equal(latest?.kind, "stat");
    // "Latest" before a kind of release is not a figure.
    assert.equal(ask("the latest auction results", en)[0]?.kind, "auctions");
  });
});

describe("readings that would draw a confident wrong line", () => {
  it("does not take 'precios' for one price index: it offers the three", () => {
    assert.deepEqual(drawn("salarios y precios"), [[WAGES]]);
    assert.match(said("salarios y precios"), /«precios».*IPC.*IPIB.*exportaciones/);
    // Words after it say which one is meant.
    assert.deepEqual(drawn("precios de la soja"), [["wbc.soybeans"]]);
    assert.deepEqual(drawn("índice de precios al consumidor"), [[CPI]]);
  });

  it("does not turn a percent gap between two series into a change of a widget already drawn", () => {
    const reply = assist(es, "AL30 y GD30 en pesos, después la brecha porcentual entre ambos");
    assert.ok(!reply.actions.some((action) => action.type === "updateWidget"));
  });

  it("draws nothing when a phrase that asks for one operation is in nothing drawn, and says which", () => {
    for (const [message, from, word] of [
      ["el dolar ccl en terminos reales, rebasado a 100 al principio", es, "en terminos reales"],
      ["variacion de ggal contra un año atras, promediada a 21 ruedas", es, "promediada"],
      ["cuantas desviaciones estandar esta hoy el brent de su media de 5 años", es, "desviaciones estandar"],
      ["show the 12-month rolling sum of the trade balance and how much it changed versus a year earlier", en, "how much it changed"],
      ["us 10y minus 2y treasury spread, averaged over a month of sessions", en, "minus"],
      ["show the blue-official gap as bars and its one-year average as a line, same chart", en, "gap"],
    ] as const) {
      const reply = assist(from, message);
      assert.equal(added(reply.actions).length, 0, message);
      assert.match(reply.text, new RegExp(word), message);
    }
    // What already holds the operation is drawn: a quantity index needs no deflating, a ratio to the CPI is real terms.
    assert.deepEqual(drawn("el EMAE en términos reales"), [[EMAE]]);
    assert.deepEqual(drawn("el dólar blue en términos reales"), [[`[${BLUE}] / [${CPI}]`]]);
    assert.deepEqual(drawn("the gap between the blue and the official rate", en), [[`[${BLUE}] / [${WHOLESALE}]`]]);
    // Words inside a published title are its name, not an operation.
    assert.equal(ask("ventas en supermercados a precios constantes").length, 1);
  });

  it("puts a figure with a formula line on the panel", () => {
    const state = applyActions(blank, assist(es, "que z-score a un año tiene hoy el riesgo pais").actions);
    assert.equal(state.widgets.length, 1);
    assert.equal(state.widgets[0]?.kind, "stat");
    assert.deepEqual(lines(state.widgets[0]), [`zscore([${RISK}], 250)`]);
  });

  it("refuses a window longer than the formula allows", () => {
    assert.equal(MAX_PERIODS, 1500);
    assert.equal(parseFormula(`ma([${BLUE}], ${MAX_PERIODS})`).ok, true);
    assert.equal(parseFormula(`ma([${BLUE}], ${MAX_PERIODS + 1})`).ok, false);
  });

  it("draws one average per length when a request says two", () => {
    const MONTHLY = "bcra.monetarias.27";
    assert.deepEqual(drawn("la media movil de 3 meses y la de 12 meses de la inflacion mensual"), [[`ma([${MONTHLY}], 3)`, `ma([${MONTHLY}], 12)`]]);
    assert.deepEqual(drawn("the 3-month and the 12-month moving averages of monthly inflation", en), [[`ma([${MONTHLY}], 3)`, `ma([${MONTHLY}], 12)`]]);
    assert.deepEqual(drawn("el blue con sus medias de 20 y 50 ruedas"), [[BLUE, `ma([${BLUE}], 20)`, `ma([${BLUE}], 50)`]]);
    assert.match(said("el blue con sus medias de 20 y 50 ruedas"), /50/);
    assert.deepEqual(drawn("the 50 and 200 day moving averages of the blue", en), [[`ma([${BLUE}], 50)`, `ma([${BLUE}], 200)`]]);
    // One length stays one line.
    assert.deepEqual(drawn("el blue con su media de 20 ruedas"), [[BLUE, `ma([${BLUE}], 20)`]]);
    // Two units are not scaled into each other.
    assert.ok(!drawn("la media de 20 ruedas y la de 3 meses del blue").flat().includes(`ma([${BLUE}], 3)`));
    // What is drawn is what the panel keeps, with a mark for each line.
    const panel = applyActions(blank, assist(es, "el blue en barras y sus medias de 20 y 50 ruedas en linea").actions);
    assert.equal(panel.widgets.length, 1);
    assert.deepEqual(lines(panel.widgets[0]), [BLUE, `ma([${BLUE}], 20)`, `ma([${BLUE}], 50)`]);
    assert.deepEqual(panel.widgets[0]?.marks, ["bars", "line", "line"]);
  });

  it("takes a repeated 'su' of the series, and 'esa relación' of the ratio said before", () => {
    assert.deepEqual(composition(es, "el IPC, su variacion mensual y su variacion interanual")?.series.map((item) => item.expr), [
      `[${CPI}]`,
      `pct([${CPI}])`,
      `yoy([${CPI}])`,
    ]);
    assert.deepEqual(drawn("la soja relativa al trigo"), [["[wbc.soybeans] / [wbc.wheat]"]]);
    assert.deepEqual(drawn("the soy price relative to wheat", en), [["[wbc.soybeans] / [wbc.wheat]"]]);
    assert.deepEqual(drawn("el precio de la soja; la soja relativa al trigo; y la media de 12 meses de esa relacion"), [
      ["wbc.soybeans"],
      ["[wbc.soybeans] / [wbc.wheat]"],
      ["ma([wbc.soybeans] / [wbc.wheat], 12)"],
    ]);
    // A result named again is still what the operation reads.
    assert.deepEqual(drawn("el riesgo pais, su media de 50 ruedas, y el maximo de un año de esa media").at(-1), [`high(ma([${RISK}], 50), 250)`]);
  });

  it("says so when the panel has no room for what it adds", () => {
    const filled = (count: number): AssistantContext => ({
      ...es,
      state: applyActions(blank, Array.from({ length: count }, () => ({ type: "addWidget", widget: { kind: "stat", series: [{ id: RISK }] } }) as DashboardAction)),
    });
    const full = filled(24);
    assert.equal(full.state.widgets.length, 24);
    const reply = assist(full, "el empleo registrado cruzado con el EMAE");
    // Nothing is said to be added that the panel would drop.
    assert.equal(added(reply.actions).length, 0);
    assert.match(reply.text, /24/);
    assert.match(reply.text, /no agregu[eé]/i);
    // One place left: the first widget goes in and the reply says the rest did not.
    const almost = assist(filled(23), "el empleo registrado cruzado con el EMAE");
    assert.equal(added(almost.actions).length, 1);
    assert.equal(applyActions(filled(23).state, almost.actions).widgets.length, 24);
    assert.match(almost.text, /no agregu[eé]/i);
    assert.match(assist({ ...full, locale: "en" }, "registered employment against the EMAE").text, /did not add/i);
    // A widget taken out first leaves a place for the one put in after it.
    const mixed: AssistantContext = {
      ...es,
      state: applyActions(blank, Array.from({ length: 24 }, (_, i) => ({ type: "addWidget", widget: { kind: "chart", series: [{ id: i === 0 ? RISK : MEP }] } }) as DashboardAction)),
    };
    const swap = assist(mixed, "saca el grafico del riesgo pais y pone el blue");
    assert.equal(added(swap.actions).length, 1);
    assert.doesNotMatch(swap.text, /no agregu[eé]/i);
    const swapped = applyActions(mixed.state, swap.actions);
    assert.equal(swapped.widgets.length, 24);
    assert.deepEqual(lines(swapped.widgets.at(-1)), [BLUE]);
    // A view that replaces the panel needs no room.
    assert.doesNotMatch(assist(full, "mostrame la vista de deuda").text, /no agregu[eé]/i);
  });

  it("reads the core and the general level as two indexes, and a comma before 'y' as one list", () => {
    assert.deepEqual(composition(es, "la inflación interanual del nivel general")?.series.map((item) => item.expr), [`yoy([${CPI}])`]);
    assert.deepEqual(drawn("dame el EMAE desestacionalizado, la desocupación, y la variación mensual del IPC núcleo"), [
      [EMAE, "sspm.42.3_EPH_PUNTUATAL_0_M_30", `pct([${CORE}])`],
    ]);
  });
});
