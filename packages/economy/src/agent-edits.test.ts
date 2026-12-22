import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { assist, assistWithModel, presetLabel, type AssistantContext, type AssistantLocale, type AssistantReply } from "./assistant.js";
import { MAX_WIDGETS, PRESET_IDS, applyActions, presetWidgets, seriesRefIds, type DashboardState, type WidgetSpec } from "./dashboard.js";
import { assistWithWriter } from "./formula-writer.js";
import { SeriesIndex } from "./pack.js";

/** Orders about widgets that are on the panel: which one they mean, and what they change. Everything is asserted on the panel they leave. */

const index = new SeriesIndex(JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")));
const known = (id: string) => index.has(id);
const TODAY = "2026-12-21";
const RESERVES = "bcra.monetarias.1";
const BASE = "bcra.monetarias.15";
const INFLATION = "bcra.monetarias.27";
const WHOLESALE = "bcra.monetarias.5";
const BLUE = "ad.dolar.blue";
const CCL = "ad.dolar.ccl";
const RISK = "ad.riesgo-pais";

const blank: DashboardState = { version: 1, range: { from: "2020-01-01", to: TODAY }, compare: null, widgets: [] };
const panel: DashboardState = applyActions(
  blank,
  [
    { type: "addWidget", widget: { kind: "stat", series: [{ id: RESERVES }] } }, // w1
    { type: "addWidget", widget: { kind: "chart", series: [{ id: BASE }] } }, // w2
    { type: "addWidget", widget: { kind: "chart", series: [{ id: BLUE }, { id: CCL }], title: "Dólares libres" } }, // w3
    { type: "addWidget", widget: { kind: "auctions" } }, // w4
    { type: "addWidget", widget: { kind: "scatter", series: [{ id: BLUE }, { id: RISK }] } }, // w5
    { type: "addWidget", widget: { kind: "event", series: [{ id: INFLATION }], anchors: ["2023-12-13"], window: { before: 12, after: 12 } } }, // w6
    { type: "addWidget", widget: { kind: "table", series: [{ id: RESERVES }, { id: INFLATION }] } }, // w7
    { type: "addWidget", widget: { kind: "chart", series: [{ expr: `ma([${INFLATION}], 3)` }] } }, // w8
  ],
  known,
);
const contextOf = (extra: Partial<AssistantContext> = {}, locale: AssistantLocale = "es"): AssistantContext => ({ index, state: panel, locale, today: TODAY, extent: { from: "1992-01-01", to: TODAY }, ...extra });
const ids = (state: DashboardState): string[] => state.widgets.map((widget) => widget.id);
const find = (state: DashboardState, id: string): WidgetSpec => {
  const widget = state.widgets.find((item) => item.id === id);
  assert.ok(widget, id);
  return widget;
};

/** Sends a message and returns the reply with the panel it leaves. */
function send(message: string, extra: Partial<AssistantContext> = {}, locale: AssistantLocale = "es"): { reply: AssistantReply; state: DashboardState } {
  const reply = assist(contextOf(extra, locale), message);
  return { reply, state: applyActions(extra.state ?? panel, reply.actions, known) };
}

/** The message changes that widget as said and leaves every other one as it was. */
function changes(message: string, id: string, expected: Partial<WidgetSpec>, extra: Partial<AssistantContext> = {}, locale: AssistantLocale = "es"): void {
  const { reply, state } = send(message, extra, locale);
  const was = extra.state ?? panel;
  assert.deepEqual(ids(state), ids(was), `${message}: ${reply.text}`);
  for (const [field, value] of Object.entries(expected)) assert.deepEqual(find(state, id)[field as keyof WidgetSpec], value, `${message}: ${field}. ${reply.text}`);
  for (const widget of was.widgets) if (widget.id !== id) assert.deepEqual(find(state, widget.id), widget, `${message}: ${widget.id} changed`);
  assert.notDeepEqual(find(state, id), find(was, id), message);
}
const without = (...gone: string[]) => ids(panel).filter((id) => !gone.includes(id));

describe("which widget an order means", () => {
  it("by its place", () => {
    const cases: Array<[string, string[]]> = [
      ["sacá el último", ["w8"]],
      ["Sacá los últimos tres widgets", ["w6", "w7", "w8"]],
      ["sacá los dos últimos", ["w7", "w8"]],
      ["quitá el primero", ["w1"]],
      ["borrá el penúltimo", ["w7"]],
      // "Gráfico" counts what draws: the tile and the table are not charts.
      ["sacá el primer gráfico", ["w2"]],
      ["eliminá el segundo gráfico", ["w3"]],
      ["sacá el widget 4", ["w4"]],
      ["sacá la primera tabla", ["w7"]],
    ];
    for (const [message, gone] of cases) assert.deepEqual(ids(send(message).state), without(...gone), message);
    const english: Array<[string, string[]]> = [["remove the last one", ["w8"]], ["delete the last two widgets", ["w7", "w8"]], ["drop the first chart", ["w2"]], ["remove widget 4", ["w4"]]];
    for (const [message, gone] of english) assert.deepEqual(ids(send(message, {}, "en").state), without(...gone), message);
  });

  it("by its kind, its title and any series it draws", () => {
    const cases: Array<[string, string[]]> = [
      ["sacá las licitaciones", ["w4"]],
      ["sacá la dispersión", ["w5"]],
      ["sacá la tabla", ["w7"]],
      ["sacá Dólares libres", ["w3"]],
      ["sacá la tabla de reservas", ["w7"]],
      ["sacá el gráfico de la base monetaria", ["w2"]],
    ];
    for (const [message, gone] of cases) assert.deepEqual(ids(send(message).state), without(...gone), message);
    changes("poné más ancho el gráfico de la base monetaria", "w2", { span: 3 });
    // Only inside a formula.
    const inside = applyActions(blank, [{ type: "addWidget", widget: { kind: "chart", series: [{ expr: `ma([${INFLATION}], 3)` }] } }, { type: "addWidget", widget: { kind: "chart", series: [{ id: BLUE }] } }], known);
    assert.deepEqual(ids(send("sacá el gráfico de la inflación", { state: inside }).state), ["w2"]);
  });

  it("asks which one when the words fit several, and changes nothing", () => {
    for (const message of ["sacá el gráfico", "sacalo", "hacelo más ancho", "ponele de título Prueba"]) {
      const { reply } = send(message);
      assert.deepEqual(reply.actions, [], message);
      assert.match(reply.text, /decime cuál/, message);
    }
    const none = send("sacá el gráfico 20");
    assert.deepEqual(none.reply.actions, []);
    assert.match(none.reply.text, /No hay un widget en ese lugar/);
  });

  it("keeps what an order to remove leaves out", () => {
    assert.deepEqual(ids(send("sacá todo menos el último").state), ["w8"]);
    assert.deepEqual(ids(send("borrá todos los widgets excepto las licitaciones").state), ["w4"]);
    assert.deepEqual(ids(send("sacá todos los gráficos menos el primero").state), ["w1", "w2", "w7"]);
    assert.deepEqual(ids(send("remove everything except the last two widgets", {}, "en").state), ["w7", "w8"]);
    // What is to be kept is not on the panel: nothing is removed.
    assert.deepEqual(send("sacá todo menos las patitas").reply.actions, []);
  });

  it("never removes the widget in focus for a word it did not find", () => {
    for (const message of ["sacá las patitas", "borrá el cosito verde", "duplicá las patitas"]) {
      const { reply } = send(message, { focus: "w2" });
      assert.deepEqual(reply.actions, [], `${message}: ${reply.text}`);
    }
    assert.deepEqual(ids(send("borrá los números", { focus: "w2" }).state), without("w1"));
    assert.deepEqual(ids(send("sacá este gráfico", { focus: "w2" }).state), without("w2"));
  });

  it("does not take a date, a length or a figure for a place", () => {
    for (const message of ["mostrame el último dato de reservas", "reservas del último año", "últimos 3 años", "inflación del último mes", "reservas del primer trimestre de 2024", "show me the last 5 years"]) {
      const { reply, state } = send(message);
      assert.ok(!reply.actions.some((action) => action.type === "removeWidget" || action.type === "updateWidget"), `${message}: ${JSON.stringify(reply.actions)}`);
      for (const widget of panel.widgets) assert.deepEqual(find(state, widget.id), widget, message);
    }
  });
});

describe("what an order changes", () => {
  it("the size", () => {
    changes("hacé más ancho el último gráfico", "w8", { span: 3 });
    changes("el último gráfico a todo el ancho", "w8", { span: 4 });
    changes("hacé más chico el segundo gráfico", "w3", { span: 1 });
    changes("achicá las licitaciones", "w4", { span: 3 });
    changes("make the first chart full width", "w2", { span: 4 }, {}, "en");
  });

  it("the title, with its capitals and accents", () => {
    changes("ponele de título Inflación núcleo al último gráfico", "w8", { title: "Inflación núcleo" });
    changes("cambiá el título del último gráfico a Media de 3 meses", "w8", { title: "Media de 3 meses" });
    changes('poné "Base y reservas" de título al primer gráfico', "w2", { title: "Base y reservas" });
    changes("renombrá el primer gráfico como Emisión", "w2", { title: "Emisión" });
    changes("rename the first chart to Money base", "w2", { title: "Money base" }, {}, "en");
    changes("sacale el título al segundo gráfico", "w3", { title: undefined });
  });

  it("the title beside another change, with no verb of its own", () => {
    const focus = { focus: "w2" };
    changes("más ancho y título Arbitraje 2030", "w2", { span: 3, title: "Arbitraje 2030" }, focus);
    changes("hacelo más ancho y con título «Arbitraje, 2030»", "w2", { span: 3, title: "Arbitraje, 2030" }, focus);
    changes("hacelo más ancho, título: Arbitraje 2030", "w2", { span: 3, title: "Arbitraje 2030" }, focus);
    changes("título Arbitraje 2030", "w2", { title: "Arbitraje 2030" }, focus);
    changes("hacé más ancho el último gráfico y título Arbitraje 2030", "w8", { span: 3, title: "Arbitraje 2030" });
    changes("bandas de 3 desvíos y título Arbitraje 2030", "w2", { bands: { mode: "rolling", window: 20, levels: [3] }, title: "Arbitraje 2030" }, focus);
    changes("en barras y título Arbitraje 2030", "w2", { mark: "bars", title: "Arbitraje 2030" }, focus);
    changes("wider and title Arbitrage 2030", "w2", { span: 3, title: "Arbitrage 2030" }, focus, "en");
    assert.match(send("más ancho y título Arbitraje 2030", focus).reply.text, /Arbitraje 2030/);
    // What is asked after the title is not part of it. "Dólar y bandas" is.
    changes("título Base, y más ancho", "w2", { span: 3, title: "Base" }, focus);
    changes("título Base y un pronóstico a 30 ruedas", "w2", { forecast: { method: "auto", horizon: 30, level: 80 }, title: "Base" }, focus);
    changes("título Base, y una línea en 1.500", "w2", { layers: [{ type: "rule", value: 1500 }], title: "Base" }, focus);
    changes("título Dólar y bandas", "w2", { title: "Dólar y bandas" }, focus);
    // Asked with a new chart, the title is the new chart's, and the one in focus keeps its own.
    for (const message of ["agregá el riesgo país con título Arbitraje 2030", "riesgo país, título Arbitraje 2030"]) {
      const { reply, state } = send(message, focus);
      assert.deepEqual([state.widgets.at(-1)?.series, state.widgets.at(-1)?.title], [[{ id: RISK }], "Arbitraje 2030"], message);
      assert.deepEqual(find(state, "w2"), find(panel, "w2"), message);
      assert.match(reply.text, /Arbitraje 2030/);
      assert.doesNotMatch(reply.text, /No usé/);
    }
  });

  it("the place", () => {
    const cases: Array<[string, string[]]> = [
      ["subí el último arriba de todo", ["w8", "w1", "w2", "w3", "w4", "w5", "w6", "w7"]],
      ["mandá el primero al final", ["w2", "w3", "w4", "w5", "w6", "w7", "w8", "w1"]],
      ["poné el último después de las licitaciones", ["w1", "w2", "w3", "w4", "w8", "w5", "w6", "w7"]],
      ["poné las licitaciones antes de la base monetaria", ["w1", "w4", "w2", "w3", "w5", "w6", "w7", "w8"]],
      ["mové el último al lugar 2", ["w1", "w8", "w2", "w3", "w4", "w5", "w6", "w7"]],
      ["poné las licitaciones al principio", ["w4", "w1", "w2", "w3", "w5", "w6", "w7", "w8"]],
      ["bajá el primero", ["w2", "w1", "w3", "w4", "w5", "w6", "w7", "w8"]],
    ];
    for (const [message, order] of cases) assert.deepEqual(ids(send(message).state), order, message);
    assert.deepEqual(ids(send("move the last chart to the top", {}, "en").state)[0], "w8");
    const lost = send("poné el último después de las patitas");
    assert.deepEqual(lost.reply.actions, []);
    assert.match(lost.reply.text, /no moví nada/);
  });

  it("a copy, next to the one it copies", () => {
    assert.deepEqual(ids(send("duplicá el segundo gráfico").state), ["w1", "w2", "w3", "w9", "w4", "w5", "w6", "w7", "w8"]);
    let full = panel;
    while (full.widgets.length < MAX_WIDGETS) full = applyActions(full, [{ type: "addWidget", widget: { kind: "stat", series: [{ id: RESERVES }] } }], known);
    const { reply } = send("duplicá el segundo gráfico", { state: full });
    assert.deepEqual(reply.actions, []);
    assert.match(reply.text, /Habría duplicado/);
    assert.doesNotMatch(reply.text, /(?:^|\n)Dupliqué/);
  });

  it("the drawing and the reading", () => {
    changes("pasá el segundo gráfico a barras", "w3", { mark: "bars" });
    changes("pasá el segundo gráfico a base 100", "w3", { transform: "index" });
    changes("convertí el segundo gráfico en tabla", "w3", { kind: "table" });
    changes("turn the second chart into bars", "w3", { mark: "bars" }, {}, "en");
  });

  it("the lag, the dates, the window and the projection", () => {
    changes("ponele un desfase de 3 meses a la dispersión", "w5", { lag: 3 });
    changes("cambiá la ventana del antes y después a 6 meses antes y 18 después", "w6", { window: { before: 6, after: 18 } });
    changes("poné el antes y después alrededor del 14/04/2025", "w6", { anchors: ["2025-04-14"] });
    changes("proyectá el último gráfico 6 meses", "w8", { projection: 6 });
    // Six months of a daily series are more sessions than the panel extends: the reply says how many it drew.
    changes("proyectá el primer gráfico 6 meses", "w2", { projection: 60 });
    assert.match(send("proyectá el primer gráfico 6 meses").reply.text, /extendida 60 /);
    const state = applyActions(panel, [{ type: "updateWidget", id: "w8", patch: { projection: 6 } }], known);
    changes("sacale la proyección al último gráfico", "w8", { projection: undefined }, { state });
  });

  it("the same in every form the notes list", () => {
    changes("pasá el segundo gráfico a área", "w3", { mark: "area" });
    changes("cambialo a área", "w2", { mark: "area" }, { focus: "w2" });
    const area = applyActions(panel, [{ type: "updateWidget", id: "w2", patch: { mark: "area", span: 4 } }], known);
    changes("pasalo a líneas", "w2", { mark: "line" }, { focus: "w2", state: area });
    changes("ponelo a la mitad", "w2", { span: 2 }, { focus: "w2", state: area });
    changes("hacelo de 3 columnas", "w2", { span: 3 }, { focus: "w2" });
    changes("add a lag of 3 months to the scatter", "w5", { lag: 3 }, {}, "en");
    changes("agregá un desfase de 3 meses a la dispersión", "w5", { lag: 3 });
    changes("change the window of the before and after to 6 before and 18 after", "w6", { window: { before: 6, after: 18 } }, {}, "en");
    changes("project the last chart 6 months", "w8", { projection: 6 }, {}, "en");
    changes("remove the CCL from the second chart", "w3", { series: [{ id: BLUE }] }, {}, "en");
    changes("add reserves to the first chart", "w2", { series: [{ id: BASE }, { id: RESERVES }] }, {}, "en");
    changes("make the second chart smaller", "w3", { span: 1 }, {}, "en");
    changes("title it Money base", "w2", { title: "Money base" }, { focus: "w2" }, "en");
    assert.deepEqual(ids(send("subilo", { focus: "w3" }).state), ["w1", "w3", "w2", "w4", "w5", "w6", "w7", "w8"]);
    assert.deepEqual(ids(send("bajalo", { focus: "w3" }).state), ["w1", "w2", "w4", "w3", "w5", "w6", "w7", "w8"]);
    assert.deepEqual(ids(send("move the last chart before the auctions", {}, "en").state), ["w1", "w2", "w3", "w8", "w4", "w5", "w6", "w7"]);
    assert.deepEqual(ids(send("put the last chart after the auctions", {}, "en").state), ["w1", "w2", "w3", "w4", "w8", "w5", "w6", "w7"]);
    assert.deepEqual(ids(send("duplicate the first chart", {}, "en").state), ["w1", "w2", "w9", "w3", "w4", "w5", "w6", "w7", "w8"]);
  });

  it("never takes widgets off for an order about the series of one", () => {
    for (const message of ["sacale todo menos el CCL al segundo gráfico", "sacale todas las series menos el blue al segundo gráfico"]) assert.deepEqual(ids(send(message).state), ids(panel), message);
  });

  it("the series of one widget", () => {
    changes("sacale el CCL al segundo gráfico", "w3", { series: [{ id: BLUE }] });
    changes("agregale las reservas al primer gráfico", "w2", { series: [{ id: BASE }, { id: RESERVES }] });
  });

  it("says so when the widget cannot take the change, and does nothing", () => {
    const { reply } = send("ponele un desfase de 3 meses a la tabla");
    assert.deepEqual(reply.actions, []);
    assert.match(reply.text, /no se aplica a .*tabla/);
  });
});

describe("the bands and the range of a chart that is there", () => {
  const spec = (mode: "static" | "rolling", window: number, ...levels: Array<1 | 2 | 3>) => ({ mode, window, levels });
  const banded = applyActions(panel, [{ type: "updateWidget", id: "w2", patch: { bands: spec("rolling", 20, 1, 2), period: "3m" } }], known);

  it("changes them, for the widget in focus or the one named", () => {
    const on = { focus: "w2", state: banded };
    const cases: Array<[AssistantLocale, string, Partial<WidgetSpec>]> = [
      ["es", "pasalo a bandas estáticas", { bands: spec("static", 20, 1, 2) }],
      ["en", "make the bands static", { bands: spec("static", 20, 1, 2) }],
      ["es", "ventana de 60", { bands: spec("rolling", 60, 1, 2) }],
      ["es", "pasalo a bandas móviles de 60 ruedas", { bands: spec("rolling", 60, 1, 2) }],
      ["en", "window of 60 sessions", { bands: spec("rolling", 60, 1, 2) }],
      ["es", "agregale ±3σ", { bands: spec("rolling", 20, 1, 2, 3) }],
      ["en", "add ±3σ", { bands: spec("rolling", 20, 1, 2, 3) }],
      ["es", "pasalo a bandas de 2 desvíos", { bands: spec("rolling", 20, 2) }],
      ["es", "sacale la banda de 1 desvío", { bands: spec("rolling", 20, 2) }],
      ["es", "sacale las bandas", { bands: undefined, period: "3m" }],
      ["en", "remove the bands", { bands: undefined, period: "3m" }],
      ["es", "mostralo en 6 meses", { period: "6m", bands: spec("rolling", 20, 1, 2) }],
      ["en", "show it over the last 6 months", { period: "6m" }],
      ["es", "mostralo en los últimos 12 meses", { period: "12m" }],
      ["es", "mostralo desde 2024", { period: { from: "2024-01-01", to: TODAY } }],
      ["es", "sacale el rango propio", { period: undefined, bands: spec("rolling", 20, 1, 2) }],
      ["es", "que use el rango del panel", { period: undefined }],
      ["en", "use the panel's range", { period: undefined }],
    ];
    for (const [locale, message, expected] of cases) changes(message, "w2", expected, on, locale);
    changes("sacale las bandas al primer gráfico", "w2", { bands: undefined }, { state: banded });
    changes("poné el último gráfico en 6 meses", "w8", { period: "6m" });
    // One chart has bands: with none in focus, the order about the bands is about it.
    changes("sacá las bandas", "w2", { bands: undefined }, { state: banded });
  });

  it("puts bands on a chart that has none", () => {
    changes("agregale bandas", "w2", { bands: spec("rolling", 20, 1, 2) }, { focus: "w2" });
    changes("agregale bandas de 2 desvíos", "w2", { bands: spec("rolling", 20, 2) }, { focus: "w2" });
    changes("add bands to it", "w2", { bands: spec("rolling", 20, 1, 2) }, { focus: "w2" }, "en");
    changes("agregale bandas estáticas al último gráfico", "w8", { bands: spec("static", 20, 1, 2) });
    changes("ponele bandas al gráfico de la base monetaria", "w2", { bands: spec("rolling", 20, 1, 2) });
    assert.match(send("agregale bandas", { focus: "w2" }).reply.text, /±1σ y ±2σ.*20 .*\n.*dispersión/);
    // On the chart the same message, or a formula, has just drawn.
    assert.deepEqual(send("mostrame las exportaciones y agregale bandas").state.widgets.at(-1)?.bands, spec("rolling", 20, 1, 2));
    const formula = send(`[${BLUE}] / [${WHOLESALE}] con bandas de 2 desvíos`).state.widgets.at(-1);
    assert.deepEqual([formula?.kind, formula?.bands], ["chart", spec("rolling", 20, 2)]);
  });

  it("says so when the widget takes no bands, and leaves the window of a before and after alone", () => {
    for (const focus of ["w1", "w4", "w5"]) assert.deepEqual(send("agregale bandas", { focus }).reply.actions, [], focus);
    assert.match(send("agregale bandas", { focus: "w1" }).reply.text, /no se aplica/);
    changes("ventana de 6 meses antes y 6 después", "w6", { window: { before: 6, after: 6 } }, { focus: "w6" });
    assert.deepEqual(send("mostralo en 6 meses", { focus: "w4" }).reply.actions, []);
  });

  it("does them beside another change, and to every chart when it says all of them", () => {
    changes("hacelo más ancho y con bandas estáticas", "w2", { bands: spec("static", 20, 1, 2), span: 3 }, { focus: "w2" });
    changes("mostralo en barras en los últimos 3 meses", "w2", { period: "3m", mark: "bars" }, { focus: "w2" });
    const extended = applyActions(banded, [{ type: "updateWidget", id: "w2", patch: { projection: 6 } }], known);
    changes("sacá las bandas y la proyección", "w2", { bands: undefined, projection: undefined, period: "3m" }, { focus: "w2", state: extended });
    changes("cambiá la ventana a 60", "w2", { bands: spec("rolling", 60, 1, 2) }, { focus: "w2", state: banded });
    changes("window of 60", "w2", { bands: spec("rolling", 60, 1, 2) }, { focus: "w2", state: banded }, "en");
    changes("add ±3σ", "w2", { bands: spec("rolling", 20, 1, 2, 3) }, { focus: "w2", state: banded }, "en");
    const { state } = send("pasá todos los gráficos a 6 meses");
    assert.ok(state.widgets.every((widget) => (widget.kind === "chart") === (widget.period === "6m")));
  });

  it("never takes the bands of a chart for the milestone, and says when the widget is not there", () => {
    for (const message of ["agregale bandas a patitas", "agregale bandas al widget del Merval", "ponele bandas al gráfico del Merval"]) {
      const { reply } = send(message, { focus: "w2" });
      assert.deepEqual(reply.actions, [], `${message}: ${reply.text}`);
      assert.match(reply.text, /No encontré ese widget/, message);
    }
    // With no word for a widget, a series that is not on the panel is drawn with them.
    const { reply } = send("ponele bandas al riesgo país", { state: applyActions(panel, [{ type: "removeWidget", id: "w5" }], known) });
    assert.deepEqual(reply.actions.map((action) => (action.type === "addWidget" ? [action.widget.kind, action.widget.bands] : action.type)), [["chart", spec("rolling", 20, 1, 2)]]);
    assert.doesNotMatch(reply.text, /No usé/);
    for (const message of ["¿qué son las bandas?", "¿qué significan las bandas?", "explicame las bandas"]) {
      const asked = send(message, { focus: "w2", state: banded }).reply;
      assert.deepEqual(asked.actions, [], message);
      assert.match(asked.text, /±1σ y ±2σ.*dispersión/, message);
    }
    assert.match(send("what are the bands?", { focus: "w2", state: banded }, "en").reply.text, /±1σ and ±2σ.*dispersion/);
    assert.match(send("¿qué son las bandas cambiarias?", { focus: "w2", state: banded }).reply.text, /flotación/);
  });

  it("explains the mean, the bands and the range", () => {
    const { text } = send("¿qué muestra esto?", { focus: "w2", state: banded }).reply;
    assert.match(text, /media/);
    assert.match(text, /±1σ y ±2σ/);
    assert.match(text, /dispersión/);
    assert.match(text, /rango propio|propio rango/);
    assert.match(send("what does this show?", { focus: "w2", state: banded }, "en").reply.text, /mean.*±1σ and ±2σ/);
    assert.doesNotMatch(send("¿qué muestra esto?", { focus: "w2" }).reply.text, /σ|propio rango/);
  });

  it("keeps an order about the panel for the panel", () => {
    for (const message of ["poné el panel en los últimos 3 meses", "mostrá todo desde 2023"]) {
      const { reply } = send(message, { focus: "w2", state: banded });
      assert.deepEqual(reply.actions.map((action) => action.type), ["setRange"], message);
    }
  });
});

describe("the forecast of a chart that is there", () => {
  type Forecast = NonNullable<WidgetSpec["forecast"]>;
  const spec = (horizon: number, method: Forecast["method"] = "auto", level: Forecast["level"] = 80): Forecast => ({ method, horizon, level });
  const ahead = applyActions(panel, [{ type: "updateWidget", id: "w8", patch: { forecast: spec(12) } }], known);

  it("puts one on a chart that has none", () => {
    changes("agregale un pronóstico a 12 meses", "w8", { forecast: spec(12), period: undefined }, { focus: "w8" });
    changes("agregale un pronóstico", "w2", { forecast: spec(60) }, { focus: "w2" });
    changes("agregale un pronóstico a 6 meses al último gráfico", "w8", { forecast: spec(6) });
    changes("agregale un pronóstico a 30 ruedas con Holt al 95% a la base monetaria", "w2", { forecast: spec(30, "holt", 95) });
    changes("pronosticalo 30 ruedas", "w2", { forecast: spec(30) }, { focus: "w2" });
    changes("add a 6 month forecast", "w8", { forecast: spec(6) }, { focus: "w8" }, "en");
    const { reply } = send("agregale un pronóstico a 12 meses", { focus: "w8" });
    assert.match(reply.text, /12 meses/);
    assert.match(reply.text, /calcula Ciutatis/);
    assert.match(reply.text, /no es un dato publicado/);
    assert.match(reply.text, /tarjeta dice qué método/);
    assert.equal(send("mostrame las exportaciones y agregale un pronóstico a 6 meses").state.widgets.at(-1)?.forecast?.horizon, 6);
    // With no chart of the series, it is the request for one.
    assert.deepEqual(send("agregale un pronóstico a 6 meses a la recaudación").state.widgets.at(-1)?.forecast, spec(6));
  });

  it("changes the horizon, the method and the level, and takes it off", () => {
    const cases: Array<[AssistantLocale, string, Partial<WidgetSpec>]> = [
      ["es", "pasá el pronóstico a 24 meses", { forecast: spec(24) }],
      ["es", "a 24 meses", { forecast: spec(24) }],
      ["es", "usá Holt", { forecast: spec(12, "holt") }],
      ["es", "usá Holt-Winters", { forecast: spec(12, "holt-winters") }],
      ["es", "cambiá el método a ingenuo estacional", { forecast: spec(12, "snaive") }],
      ["es", "usá el método AR", { forecast: spec(12, "ar") }],
      ["es", "al 95%", { forecast: spec(12, "auto", 95) }],
      ["es", "poné el intervalo al 95%", { forecast: spec(12, "auto", 95) }],
      ["es", "pasá el pronóstico a 24 meses con Holt y al 95%", { forecast: spec(24, "holt", 95) }],
      ["es", "sacale el pronóstico", { forecast: undefined }],
      ["en", "extend the forecast to 24 months", { forecast: spec(24) }],
      ["en", "use damped Holt", { forecast: spec(12, "holt-damped") }],
      ["en", "at 95%", { forecast: spec(12, "auto", 95) }],
      ["en", "remove the forecast", { forecast: undefined }],
    ];
    for (const [locale, message, expected] of cases) {
      changes(message, "w8", expected, { focus: "w8", state: ahead }, locale);
      // The only chart with a forecast is the one meant when none is in focus.
      if (/pron[oó]stico|forecast/.test(message)) changes(message, "w8", expected, { state: ahead }, locale);
    }
    changes("hacelo más ancho y sacale el pronóstico", "w8", { span: 3, forecast: undefined }, { focus: "w8", state: ahead });
  });

  it("says so where it does not go, and reads nothing into a chart that has none", () => {
    for (const focus of ["w1", "w4", "w5"]) {
      const { reply } = send("agregale un pronóstico a 12 meses", { focus });
      assert.deepEqual(reply.actions, [], focus);
      assert.match(reply.text, /no se aplica/, focus);
    }
    const stacked = applyActions(panel, [{ type: "updateWidget", id: "w3", patch: { mark: "stack" } }], known);
    assert.deepEqual(send("agregale un pronóstico a 12 meses", { focus: "w3", state: stacked }).reply.actions, []);
    assert.match(send("agregale un pronóstico a 12 meses", { focus: "w3", state: stacked }).reply.text, /apiladas/);
    assert.match(send("sacale el pronóstico", { focus: "w2" }).reply.text, /pronóstico/);
    assert.deepEqual(send("sacale el pronóstico").reply.actions, []);
    for (const message of ["usá Holt", "al 95%"]) assert.deepEqual(send(message, { focus: "w2" }).reply.actions, [], message);
    assert.deepEqual(send("agregale un pronóstico a patitas").reply.actions, []);
    // The trend line keeps its own words.
    changes("proyectá el último gráfico 6 meses", "w8", { projection: 6, forecast: undefined });
  });

  it("is mentioned when the chart is asked about", () => {
    const { text } = send("¿qué muestra esto?", { focus: "w8", state: ahead }).reply;
    assert.match(text, /pronóstico.*12 meses/);
    assert.match(text, /no es un dato publicado/);
    assert.match(send("what does this show?", { focus: "w8", state: ahead }, "en").reply.text, /forecast.*12 months/);
    assert.match(send("¿qué es el pronóstico?", { focus: "w8", state: ahead }).reply.text, /calcula Ciutatis/);
    assert.doesNotMatch(send("¿qué muestra esto?", { focus: "w8" }).reply.text, /pronóstico/);
  });
});

describe("the rules, notes and lines of a chart", () => {
  const on = { focus: "w2" };
  const layersOf = (state: DashboardState, id = "w2") => find(state, id).layers;

  it("draws a level, with the number read in the language of the page", () => {
    changes("agregale una línea en 1,05", "w2", { layers: [{ type: "rule", value: 1.05 }], mark: "line" }, on);
    changes("marcá el nivel 1.500", "w2", { layers: [{ type: "rule", value: 1500 }], transform: "level" }, on);
    changes("agregale una línea punteada en 1.500,5", "w2", { layers: [{ type: "rule", value: 1500.5, style: "dotted" }] }, on);
    changes("agregale una línea en 1.500 que diga techo de la banda", "w2", { layers: [{ type: "rule", value: 1500, label: "techo de la banda" }] }, on);
    changes("agregale un piso en 1000", "w2", { layers: [{ type: "rule", value: 1000, label: "Piso" }] }, on);
    changes("marcá los niveles 1.000 y 1.500", "w2", { layers: [{ type: "rule", value: 1000 }, { type: "rule", value: 1500 }] }, on);
    changes("agregale una línea en 1.500 al último gráfico", "w8", { layers: [{ type: "rule", value: 1500 }] });
    changes("agregale una línea en 1.200 y otra en 1.500", "w2", { layers: [{ type: "rule", value: 1200 }, { type: "rule", value: 1500 }] }, on);
    // A colour is the page's to choose: the line is drawn, and the reply says the colour was not used.
    changes("agregale una línea punteada roja en 1000 que diga alerta", "w2", { layers: [{ type: "rule", value: 1000, label: "alerta", style: "dotted" }] }, on);
    assert.match(send("agregale una línea roja en 1000", on).reply.text, /«roja»/);
    changes("add a line at 1.05", "w2", { layers: [{ type: "rule", value: 1.05 }] }, on, "en");
    changes("mark the level 1,500", "w2", { layers: [{ type: "rule", value: 1500 }] }, on, "en");
    assert.match(send("agregale una línea en 1,05", on).reply.text, /1,05/);
    assert.match(send("marcá el nivel 1.500", on).reply.text, /1\.500/);
  });

  it("has no label but the one it was given, and is still found by its value", () => {
    const two = send("agregale una línea en 1.200 y otra en 1.300", on);
    const rules = [{ type: "rule" as const, value: 1200 }, { type: "rule" as const, value: 1300 }];
    assert.deepEqual(layersOf(two.state), rules);
    // Not even an empty one: the panel is saved as JSON and compared field by field.
    for (const layer of layersOf(two.state) ?? []) assert.equal("label" in layer, false);
    assert.match(two.reply.text, /línea en 1\.200, línea en 1\.300/);
    assert.doesNotMatch(two.reply.text, /nivel/i);
    const whole = send("Riesgo país con bandas de 2 desvíos, pronóstico a 20 ruedas y una línea en 700");
    assert.deepEqual(whole.state.widgets.at(-1)?.layers, [{ type: "rule", value: 700 }]);
    assert.match(whole.reply.text, /línea en 700/);
    assert.doesNotMatch(whole.reply.text, /«Nivel»/);
    assert.doesNotMatch(send("add a line at 1,200 and another at 1,300", on, "en").reply.text, /level/i);

    const there = { focus: "w2", state: two.state };
    changes("sacale la línea de 1.200", "w2", { layers: [rules[1] as (typeof rules)[number]] }, there);
    changes("sacale los niveles", "w2", { layers: undefined }, there);
    const none = send("sacale la línea de 7", there).reply;
    assert.deepEqual(none.actions, []);
    assert.match(none.text, /línea en 1\.200, línea en 1\.300/);

    // A label given stays, also when the same level is asked for again without one.
    const named = send("agregale una línea en 1.500 que diga techo", there);
    assert.deepEqual(layersOf(named.state), [...rules, { type: "rule", value: 1500, label: "techo" }]);
    changes("agregale una línea punteada en 1.500", "w2", { layers: [...rules, { type: "rule", value: 1500, label: "techo", style: "dotted" }] }, { focus: "w2", state: named.state });
    changes("agregale una línea en 1.200 que diga Nivel", "w2", { layers: [{ type: "rule", value: 1200, label: "Nivel" }, rules[1] as (typeof rules)[number]] }, there);
  });

  it("goes with a forecast and bands in one order, in any place of it", () => {
    const zero = [{ type: "rule" as const, value: 0 }];
    const forecast = { method: "auto" as const, horizon: 30, level: 80 as const };
    changes("agregale un pronóstico a 30 ruedas y una línea en 0", "w2", { forecast, layers: zero }, on);
    changes("agregale una línea en 0 y un pronóstico a 30 ruedas", "w2", { forecast, layers: zero }, on);
    changes("agregale bandas de 2 desvíos, pronóstico a 30 ruedas y una línea en cero", "w2", { forecast, layers: zero, bands: { mode: "rolling", window: 20, levels: [2] } }, on);
    changes("agregale un pronóstico a 30 ruedas, una línea en 0 y título Base", "w2", { forecast, layers: zero, title: "Base" }, on);
    // The last chart is monthly: 30 sessions are counted as one of its months.
    changes("agregale una línea en 0 y un pronóstico a 30 ruedas al último gráfico", "w8", { forecast: { ...forecast, horizon: 1 }, layers: zero });
    changes("draw a dashed line at zero", "w2", { layers: [{ type: "rule", value: 0, style: "dashed" }] }, on, "en");
  });

  it("writes a note on a date, with the words as they were typed", () => {
    const note = (text: string, at = "2025-04-14") => ({ layers: [{ type: "note" as const, at, text }] });
    changes("marcá el 14/04/2025 como «salida del cepo»", "w2", note("salida del cepo"), on);
    changes("marcá el 14/04/2025 como Salida del cepo", "w2", note("Salida del cepo"), on);
    changes("agregale una nota el 14/04/2025: salida del cepo, y suba", "w2", note("salida del cepo, y suba"), on);
    changes("agregale la nota «Salida, y suba» el 14/04/2025", "w2", note("Salida, y suba"), on);
    changes("marcá el 14/04/2025 como «salida del cepo» en el último gráfico", "w8", note("salida del cepo"));
    changes("marcá abril 2025 como «salida del cepo»", "w2", note("salida del cepo", "2025-04-01"), on);
    changes("agregale una nota que diga suba del capital el 14/04/2025", "w2", note("suba del capital"), on);
    changes("agregale una línea vertical el 14/04/2025", "w2", note("2025-04-14"), on);
    changes("marcá el 14 de abril de 2025 como salida del cepo", "w2", note("salida del cepo"), on);
    changes("mark April 14, 2025 as end of controls", "w2", note("end of controls"), on, "en");
    changes("mark 2025-04-14 as “end of controls”", "w2", note("end of controls"), on, "en");
    changes("add a note on 14/04/2025: end of controls", "w2", note("end of controls"), on, "en");
    const { reply } = send("marcá el 14/04/2025 como «salida del cepo»", on);
    assert.match(reply.text, /salida del cepo.*2025-04-14/);
    const long = "a".repeat(100);
    const cut = send(`marcá el 14/04/2025 como «${long}»`, on);
    assert.equal((layersOf(cut.state)?.[0] as { text: string }).text.length, 80);
    assert.match(cut.reply.text, /80/);
  });

  it("draws an account of the chart's series as a line over it", () => {
    const drawn = (message: string, extra: Partial<AssistantContext> = on, locale: AssistantLocale = "es") => {
      const { reply, state } = send(message, extra, locale);
      assert.deepEqual(ids(state), ids(panel), `${message}: ${reply.text}`);
      return layersOf(state)?.[0];
    };
    const dotted = drawn("agregale el promedio de 200 ruedas en punteado");
    assert.deepEqual([dotted?.type, dotted?.type === "line" && "expr" in dotted.ref && dotted.ref.expr, dotted?.type === "line" && dotted.style], ["line", `ma([${BASE}], 200)`, "dotted"]);
    const dashed = drawn("add its 200-day average as a dashed line", on, "en");
    assert.equal(dashed?.type === "line" && dashed.style, "dashed");
    assert.match(send("agregale el promedio de 200 ruedas en punteado", on).reply.text, /200.*punteada/);
  });

  it("keeps the ones that were there, and takes off the ones asked", () => {
    const state = applyActions(
      panel,
      [
        {
          type: "updateWidget",
          id: "w2",
          patch: {
            layers: [
              { type: "rule", value: 1.05 },
              { type: "rule", value: 1500, label: "Techo" },
              { type: "note", at: "2025-04-14", text: "salida del cepo" },
              { type: "line", ref: { expr: `ma([${BASE}], 200)` }, style: "dotted" },
              { type: "band", lower: { expr: `min([${BASE}], 20)` }, upper: { expr: `max([${BASE}], 20)` } },
            ],
          },
        },
      ],
      known,
    );
    const all = layersOf(state) ?? [];
    assert.equal(all.length, 5);
    const left = (...at: number[]) => ({ layers: all.filter((_, position) => !at.includes(position)) });
    const cases: Array<[AssistantLocale, string, number[]]> = [
      ["es", "sacale la línea de 1,05", [0]],
      ["es", "sacá la línea de 1.500", [1]],
      ["es", "sacale el techo", [1]],
      ["es", "sacale las líneas horizontales", [0, 1]],
      ["es", "sacale los niveles", [0, 1]],
      ["es", "sacale la nota", [2]],
      ["es", "sacale la nota del 14/04/2025", [2]],
      ["es", "sacale la nota «salida del cepo»", [2]],
      ["es", "sacale las marcas", [0, 1, 2]],
      ["es", "sacale el promedio de 200 ruedas", [3]],
      ["en", "remove the line at 1.05", [0]],
      ["en", "remove the marks", [0, 1, 2]],
      ["en", "remove the notes", [2]],
    ];
    for (const [locale, message, gone] of cases) {
      changes(message, "w2", left(...gone), { focus: "w2", state }, locale);
      changes(message, "w2", left(...gone), { state }, locale);
    }
    changes("agregale una línea en 2.000", "w2", { layers: [...all, { type: "rule", value: 2000 }] }, { focus: "w2", state });
    // One that is not there is said, and nothing is taken off.
    const { reply } = send("sacale la línea de 7", { focus: "w2", state });
    assert.deepEqual(reply.actions, []);
    assert.match(reply.text, /1,05/);
    assert.deepEqual(send("sacale las marcas", on).reply.actions, []);
    const { text } = send("¿qué muestra esto?", { focus: "w2", state }).reply;
    assert.match(text, /1,05/);
    assert.match(text, /salida del cepo/);
  });

  it("holds twelve, says so, and goes on charts only", () => {
    const full = applyActions(panel, [{ type: "updateWidget", id: "w2", patch: { layers: Array.from({ length: 12 }, (_, at) => ({ type: "rule" as const, value: at + 1 })) } }], known);
    const { reply } = send("agregale una línea en 50", { focus: "w2", state: full });
    assert.deepEqual(reply.actions, []);
    assert.match(reply.text, /12/);
    for (const focus of ["w1", "w4", "w7"]) {
      for (const message of ["agregale una línea en 50", "marcá el 14/04/2025 como «salida del cepo»"]) {
        const none = send(message, { focus }).reply;
        assert.deepEqual(none.actions, [], `${focus}: ${message}`);
        assert.match(none.text, /no se aplica/, `${focus}: ${message}`);
      }
    }
  });

  it("goes on a chart asked for in the same message, wherever the model cuts", () => {
    const added = send("mostrame el riesgo país y marcá el 14/04/2025 como «salida del cepo»").state.widgets.at(-1);
    assert.deepEqual([added?.series, added?.layers], [[{ id: RISK }], [{ type: "note", at: "2025-04-14", text: "salida del cepo" }]]);
    const ruled = send("mostrame el riesgo país con una línea en 1.000").state.widgets.at(-1);
    assert.deepEqual([ruled?.series, ruled?.layers], [[{ id: RISK }], [{ type: "rule", value: 1000 }]]);
  });

  it("leaves the marks of the policy events, the drawing and the dates as they were", () => {
    changes("pasalo a línea punteada en barras", "w2", { mark: "bars", layers: undefined }, on);
    changes("sacale los eventos", "w2", { events: undefined }, { focus: "w2", state: applyActions(panel, [{ type: "updateWidget", id: "w2", patch: { events: true } }], known) });
    changes("agregale bandas de 2 desvíos", "w2", { layers: undefined }, on);
    assert.deepEqual(send("marcá diciembre 2023").reply.actions, [{ type: "setRange", from: "2023-12-01", to: "2023-12-31" }]);
  });
});

describe("the widget in focus", () => {
  it("takes the orders that name none", () => {
    changes("pasalo a barras", "w2", { mark: "bars" }, { focus: "w2" });
    changes("hacelo más ancho", "w2", { span: 3 }, { focus: "w2" });
    changes("a todo el ancho", "w2", { span: 4 }, { focus: "w2" });
    changes("titulalo Emisión", "w2", { title: "Emisión" }, { focus: "w2" });
    changes("interanual", "w2", { transform: "yoy" }, { focus: "w2" });
    changes("make it wider", "w2", { span: 3 }, { focus: "w2" }, "en");
    changes("turn it into bars", "w2", { mark: "bars" }, { focus: "w2" }, "en");
    assert.deepEqual(ids(send("sacalo", { focus: "w2" }).state), without("w2"));
    assert.deepEqual(ids(send("remove it", { focus: "w2" }, "en").state), without("w2"));
    assert.deepEqual(ids(send("subilo arriba de todo", { focus: "w5" }).state)[0], "w5");
    const { state } = send("en dólares", { focus: "w2" });
    assert.deepEqual(find(state, "w2").series.flatMap(seriesRefIds), [BASE, WHOLESALE]);
  });

  it("gives way to a widget the message names, and counts for nothing when it is not on the panel", () => {
    changes("hacé más ancho el último gráfico", "w8", { span: 3 }, { focus: "w2" });
    assert.deepEqual(ids(send("sacá las licitaciones", { focus: "w2" }).state), without("w4"));
    assert.deepEqual(send("hacelo más ancho", { focus: "w99" }).reply.actions, []);
    // A new widget is still a new widget.
    const { state } = send("mostrame las exportaciones en barras", { focus: "w2" });
    assert.equal(state.widgets.length, panel.widgets.length + 1);
    assert.deepEqual(find(state, "w2"), find(panel, "w2"));
  });

  it("answers what it shows, its unit, its source and its last value", () => {
    const whole = send("¿qué muestra esto?", { focus: "w2" }).reply;
    assert.deepEqual(whole.actions, []);
    assert.match(whole.text, /gráfico/);
    assert.match(whole.text, /Unidad: /);
    assert.match(whole.text, /Fuente: BCRA|Fuente: Banco Central/);
    assert.match(whole.text, /Último valor: [\d.,]+ \(\d{4}-\d{2}-\d{2}\)/);
    assert.ok(whole.citations.some((item) => item.seriesId === BASE));
    const unit = send("¿en qué unidad está?", { focus: "w2" }).reply.text;
    assert.match(unit, /Unidad: /);
    assert.doesNotMatch(unit, /Fuente: /);
    assert.match(send("¿de dónde sale?", { focus: "w2" }).reply.text, /Fuente: /);
    assert.match(send("what does this show?", { focus: "w5" }, "en").reply.text, /scatter plot/);
    // One that holds no series is told by its kind, and one named by its place needs no focus.
    assert.match(send("¿qué muestra esto?", { focus: "w4" }).reply.text, /licitaciones/);
    assert.match(send("¿qué muestra el último gráfico?").reply.text, /cuenta del panel/);
    // A question about something else is that question.
    assert.match(send("¿qué es la inflación núcleo?", { focus: "w2" }).reply.text, /núcleo/i);
  });
});

describe("the questions the chat offers for the widget in focus", () => {
  it("answers the source and the last value of that widget, and nothing else", () => {
    for (const [locale, message] of [["es", "¿De dónde salen los datos?"], ["en", "Where does the data come from?"]] as const) {
      const { reply } = send(message, { focus: "w2" }, locale);
      assert.deepEqual(reply.actions, [], message);
      assert.match(reply.text, /^Base monetaria\. (?:Fuente|Source): Banco Central/, message);
      // A widget with no series, or none in focus: the list of every source, as it was.
      for (const focus of ["w4", undefined]) assert.match(send(message, focus ? { focus } : {}, locale).reply.text, /Fuentes de esta foto|Sources in this snapshot/, message);
    }
    for (const [locale, message] of [["es", "¿Cuál es el último dato?"], ["en", "What is the latest value?"], ["en", "What is the last value?"]] as const) {
      const { reply } = send(message, { focus: "w2" }, locale);
      assert.match(reply.text, /^Base monetaria\. (?:Último valor|Last value): [\d.,]+ \(\d{4}-\d{2}-\d{2}\)/, message);
      assert.doesNotMatch(reply.text, /Unidad|Unit:/, message);
    }
  });

  it("explains it in a sentence that agrees", () => {
    assert.match(send("Explicame este widget", { focus: "w4" }).reply.text, /: son las licitaciones/);
    assert.match(send("Explicame este widget", { focus: "w2" }).reply.text, /: es un gráfico/);
    assert.match(send("Explain this widget", { focus: "w5" }, "en").reply.text, /scatter plot/);
  });

  it("changes that widget alone, also when another one draws the same series", () => {
    const twice = applyActions(panel, [{ type: "addWidget", widget: { kind: "chart", series: [{ id: BASE }] } }, { type: "addWidget", widget: { kind: "heatmap", series: [{ id: INFLATION }] } }], known);
    const orders: Array<[string, string, string, Partial<WidgetSpec>]> = [
      ["Mostralo como variación interanual", "Show it as year-over-year change", "w2", { transform: "yoy" }],
      ["Hacelo más grande", "Make it larger", "w2", { span: 3 }],
      ["Mostralo como gráfico", "Show it as a chart", "w1", { kind: "chart" }],
      ["Mostralo como gráfico", "Show it as a chart", "w7", { kind: "chart" }],
      ["Mostralo como gráfico", "Show it as a chart", "w10", { kind: "chart" }],
    ];
    for (const [es, en, focus, expected] of orders) {
      changes(es, focus, expected, { focus, state: twice });
      changes(en, focus, expected, { focus, state: twice }, "en");
    }
    const read = applyActions(twice, [{ type: "updateWidget", id: "w5", patch: { transform: "pct" } }], known);
    changes("Mostralo en niveles", "w5", { transform: "level" }, { focus: "w5", state: read });
    changes("Show it in levels", "w5", { transform: "level" }, { focus: "w5", state: read }, "en");
  });

  it("crosses it with another series in the pair a cross always adds, and leaves it as it was", () => {
    for (const [locale, message] of [["es", "Cruzalo con el dólar oficial"], ["en", "Cross it with the official dollar"]] as const) {
      const { state } = send(message, { focus: "w2" }, locale);
      const made = state.widgets.slice(panel.widgets.length);
      assert.deepEqual(made.map((widget) => widget.kind), ["scatter", "correlation"], message);
      // The one in pesos is divided by the price index, as in any cross.
      for (const widget of made) assert.ok([BASE, WHOLESALE].every((id) => widget.series.flatMap(seriesRefIds).includes(id)), message);
      assert.deepEqual(find(state, "w2"), find(panel, "w2"), message);
    }
  });
});

describe("two requests about one widget", () => {
  it("the second is about the widget the first changed", () => {
    const { state } = send("pasá el segundo gráfico a barras y hacelo más ancho");
    assert.deepEqual([find(state, "w3").mark, find(state, "w3").span], ["bars", 3]);
    const added = send("mostrame el riesgo país y ponele de título Embi").state;
    assert.equal(added.widgets.at(-1)?.title, "Embi");
  });
});

describe("a short forecast over a long range", () => {
  const drawn = (message: string, extra: Partial<AssistantContext> = {}, locale: AssistantLocale = "es") => {
    const { reply, state } = send(message, extra, locale);
    const last = state.widgets.at(-1) as WidgetSpec;
    assert.ok(last.forecast, `${message}: ${reply.text}`);
    return { last, reply };
  };

  it("gives the new chart dates of its own, and says so", () => {
    for (const [message, locale] of [["riesgo país con un pronóstico a 20 ruedas", "es"], ["dólar oficial, pronóstico a 20 ruedas y una línea en 700", "es"], ["forecast of country risk for the next 20 sessions", "en"]] as const) {
      const { last, reply } = drawn(message, {}, locale);
      assert.equal(last.period, "6m", message);
      assert.match(reply.text, locale === "es" ? /corto para el rango del panel.*6 meses/ : /short for the panel's range.*6 months/, message);
      assert.ok(reply.actions.every((action) => action.type !== "setRange"), message);
    }
    // More sessions ahead leave room for more behind.
    assert.equal(drawn("pronóstico del riesgo país a 60 ruedas").last.period, "12m");
    // Six months are too few periods of a monthly series: it gets seven times the forecast.
    assert.deepEqual(drawn("pronóstico de la inflación mensual a 3 meses").last.period, { from: "2025-03-22", to: TODAY });
    // Dates said in a second order win too.
    assert.deepEqual(drawn("riesgo país con un pronóstico a 20 ruedas y mostralo desde 2024").last.period, { from: "2024-01-01", to: TODAY });
  });

  it("leaves the dates alone when the forecast is easy to see, or the request names them", () => {
    assert.equal(drawn("pronóstico de la inflación mensual a 12 meses").last.period, undefined);
    assert.equal(drawn("riesgo país con un pronóstico a 20 ruedas, últimos 12 meses").last.period, "12m");
    const since = drawn("riesgo país desde 2022 con un pronóstico a 20 ruedas");
    assert.equal(since.last.period, undefined);
    assert.ok(since.reply.actions.some((action) => action.type === "setRange"));
    const near: DashboardState = { ...panel, range: { from: "2026-07-01", to: TODAY } };
    assert.equal(drawn("riesgo país con un pronóstico a 20 ruedas", { state: near }).last.period, undefined);
  });

  it("does the same with the first forecast of a chart that is there", () => {
    const { reply, state } = send("agregale un pronóstico a 20 ruedas", { focus: "w2" });
    assert.equal(find(state, "w2").period, "6m");
    assert.match(reply.text, /corto para el rango del panel.*6 meses/);
    changes("agregale un pronóstico a 20 ruedas y mostralo en 12 meses", "w2", { period: "12m" }, { focus: "w2" });
    changes("agregale un pronóstico a 20 ruedas y mostralo desde 2024", "w2", { period: { from: "2024-01-01", to: TODAY } }, { focus: "w2" });
    const own = applyActions(panel, [{ type: "updateWidget", id: "w2", patch: { period: "3m" } }], known);
    changes("agregale un pronóstico a 20 ruedas", "w2", { period: "3m" }, { focus: "w2", state: own });
    // Another method or horizon is a change of the forecast alone.
    const ahead = applyActions(panel, [{ type: "updateWidget", id: "w2", patch: { forecast: { method: "auto", horizon: 250, level: 80 } } }], known);
    changes("pasá el pronóstico a 20 ruedas", "w2", { period: undefined }, { focus: "w2", state: ahead });
  });
});

describe("the range of the panel in a comparison", () => {
  const later: DashboardState = { ...panel, range: { from: "2021-01-01", to: TODAY } };

  it("grows to hold the dates, and the reply says it", () => {
    for (const message of ["compará diciembre 2019, diciembre 2023 y hoy", "compará diciembre 2019 con diciembre 2023"]) {
      const { reply, state } = send(message, { state: later });
      assert.deepEqual(state.range, { from: "2019-12-31", to: TODAY }, message);
      assert.match(reply.text, /Amplié el rango del panel.*2019-12-31.*2026-12-21/, message);
    }
    assert.match(send("compare December 2019, December 2023 and today", { state: later }, "en").reply.text, /range was widened.*2019-12-31/);
  });

  it("does not move when every date is inside it", () => {
    for (const message of ["compará junio 2021, diciembre 2023 y hoy", "compará junio 2021 con diciembre 2023"]) {
      const { reply, state } = send(message, { state: later });
      assert.ok(state.compare, message);
      assert.ok(reply.actions.every((action) => action.type !== "setRange"), message);
      assert.doesNotMatch(reply.text, /rango del panel/, message);
    }
    const compared = applyActions(later, [{ type: "setComparePoints", points: ["2021-06-30", "2023-12-31", TODAY] }], known);
    for (const message of ["sacá diciembre 2023 de la comparación", "agregá marzo 2022 a la comparación", "dejá de comparar"]) {
      assert.deepEqual(send(message, { state: compared }).state.range, later.range, message);
    }
  });
});

describe("the views", () => {
  it("each has its name and its words in both languages", () => {
    for (const preset of PRESET_IDS) {
      const expected = presetWidgets(preset).map((widget) => [widget.kind, widget.series ?? []]);
      for (const [locale, order] of [["es", (name: string) => `cargá la vista ${name}`], ["en", (name: string) => `load the ${name} view`]] as const) {
        const name = presetLabel(preset, locale);
        assert.ok(name, `${preset} has no name in ${locale}`);
        const [action, ...more] = send(order(name), {}, locale).reply.actions;
        assert.ok(action?.type === "replaceWidgets" && more.length === 0, order(name));
        assert.deepEqual(action.widgets.map((widget) => [widget.kind, widget.series ?? []]), expected, order(name));
      }
    }
  });

  it("a word of a series beside the word for the panel loads none", () => {
    for (const [locale, message] of [["es", "ingresos tributarios en el panel de arriba"], ["en", "show tax income on the dashboard"]] as const) {
      assert.ok(send(message, {}, locale).reply.actions.every((action) => action.type !== "replaceWidgets"), message);
    }
  });

  it("the one of the forecasts is not a forecast", () => {
    for (const message of ["cargá la vista de pronósticos", "mostrame la vista de pronósticos", "abrí el tablero de pronósticos"]) {
      assert.equal(send(message).reply.actions[0]?.type, "replaceWidgets", message);
    }
    assert.equal(send("load the forecasts view", {}, "en").reply.actions[0]?.type, "replaceWidgets");
    for (const message of ["pronóstico de la inflación a 12 meses", "agregá al tablero un pronóstico de la inflación"]) {
      assert.deepEqual(send(message).reply.actions.map((action) => action.type), ["addWidget"], message);
    }
  });
});

describe("the unit of a figure", () => {
  it("is a symbol where the cards use one", () => {
    const { reply } = send("¿cuánto es la inflación mensual?");
    assert.match(reply.text, /Inflación mensual: [\d.,]+% al /);
    assert.equal(reply.citations[0]?.unit, "%");
    assert.match(send("¿cuánto es la tasa BADLAR?").reply.text, /: [\d.,]+% nominal anual al /);
    // A share is published as 0,53 and shown as 53%.
    const poverty = send("¿cuánto cambió la pobreza entre 2023 y 2024?").reply;
    assert.match(poverty.text, /: 40,\d+% de la población al .* y 5\d(?:,\d+)?% al .*Diferencia 1\d(?:,\d+)? puntos/);
    assert.match(poverty.citations[0]?.unit ?? "", /^% de la población$/);
    assert.ok((poverty.citations[0]?.value ?? 0) > 1);
    assert.match(send("¿cuánto es el dólar blue?").reply.text, /: [\d.,]+ ARS por USD al /);
    const about = send("¿qué muestra esto?", { focus: "w6" }).reply;
    assert.match(about.text, /Unidad: %\..*Último valor: [\d.,]+% \(/);
    for (const item of [...reply.citations, ...poverty.citations, ...about.citations]) assert.doesNotMatch(item.unit, /porcentaje|proporci/);
  });
});

describe("one more series with a chart in focus", () => {
  it("goes on that chart", () => {
    const more = { series: [{ id: BASE }, { id: BLUE }] };
    for (const message of ["agregale el dólar blue", "sumale el blue", "y agregale también el dólar blue", "agregá el dólar blue a este gráfico", "compará con el blue", "comparalo con el dólar blue", "compará esto con el blue"]) {
      changes(message, "w2", more, { focus: "w2" });
      const { reply, state } = send(message, { focus: "w2" });
      assert.equal(state.compare, null, message);
      assert.match(reply.text, /No es un dato oficial/, message);
    }
    changes("compare it with the blue dollar", "w2", more, { focus: "w2" }, "en");
    changes("add the blue dollar to this chart", "w2", more, { focus: "w2" }, "en");
    changes("agregale el CCL y el MEP", "w2", { series: [{ id: BASE }, { id: CCL }, { id: "ad.dolar.mep" }] }, { focus: "w2" });
    changes("agregale el dólar blue desde 2024", "w2", { ...more, period: { from: "2024-01-01", to: TODAY } }, { focus: "w2" });
    changes("agregale el dólar blue en los últimos 12 meses", "w2", { ...more, period: "12m" }, { focus: "w2" });
    changes("agregale el promedio de 200 ruedas", "w2", { series: [{ id: BASE }] }, { focus: "w2" });
    // A tile holds one series, so it becomes a chart.
    changes("agregale el dólar blue", "w1", { kind: "chart", series: [{ id: RESERVES }, { id: BLUE }] }, { focus: "w1" });
  });

  it("says how a comparison of dates is asked for", () => {
    assert.match(send("compará con el blue", { focus: "w2" }).reply.text, /fechas.*«compará diciembre 2023 con hoy»/);
    assert.match(send("compare with the blue dollar", { focus: "w2" }, "en").reply.text, /dates.*“compare December 2023 with today”/);
    assert.doesNotMatch(send("agregale el blue", { focus: "w2" }).reply.text, /compará diciembre/);
  });

  it("says that it is there already, or that the widget has no series", () => {
    assert.deepEqual(send("agregale el CCL", { focus: "w3" }).reply.actions, []);
    assert.deepEqual(send("agregale el dólar blue", { focus: "w4" }).reply.actions, []);
  });

  it("is only for what points at it: the rest is read as it was", () => {
    for (const message of ["agregá el dólar blue", "agregale el dólar blue al panel", "compará la inflación con el dólar blue"]) {
      const { state } = send(message, { focus: "w2" });
      assert.deepEqual(find(state, "w2"), find(panel, "w2"), message);
    }
    assert.ok(send("compará diciembre 2023 con hoy", { focus: "w2" }).state.compare);
    // With nothing in focus, as before.
    assert.equal(send("agregale el dólar blue").state.widgets.length, panel.widgets.length + 1);
    assert.ok(send("compará con el blue").state.compare);
  });
});

describe("a new widget with its place", () => {
  const placed = (message: string, at: number, series: unknown, extra: Partial<AssistantContext> = {}, locale: AssistantLocale = "es") => {
    const { reply, state } = send(message, extra, locale);
    assert.equal(state.widgets.length, panel.widgets.length + 1, `${message}: ${reply.text}`);
    assert.deepEqual(state.widgets[at]?.series, series, `${message}: ${reply.text}`);
    assert.deepEqual(state.widgets.filter((_, position) => position !== at), panel.widgets, message);
    return { reply, widget: state.widgets[at] as WidgetSpec };
  };

  it("is drawn there", () => {
    const one = placed("poné un pronóstico de reservas a 6 meses arriba de todo", 0, [{ id: RESERVES }]);
    assert.ok(one.widget.forecast);
    assert.match(one.reply.text, /primer lugar/);
    placed("agregá el riesgo país arriba de todo", 0, [{ id: RISK }]);
    placed("arriba de todo poné un gráfico del riesgo país", 0, [{ id: RISK }]);
    placed("mostrame el riesgo país antes de las licitaciones", 3, [{ id: RISK }]);
    placed("agregá el riesgo país después de las licitaciones", 4, [{ id: RISK }]);
    placed("agregá el riesgo país en el lugar 3", 2, [{ id: RISK }]);
    placed("add country risk at the top", 0, [{ id: RISK }], {}, "en");
    placed("put a chart of country risk with a forecast at the top", 0, [{ id: RISK }], {}, "en");
    assert.equal(send("agregá el riesgo país al final").state.widgets.at(-1)?.series.length, 1);
  });

  it("takes no date and no order over a widget for a place", () => {
    assert.deepEqual(ids(send("poné las licitaciones arriba de todo").state)[0], "w4");
    assert.deepEqual(ids(send("poné el último arriba de todo").state)[0], "w8");
    assert.deepEqual(ids(send("subilo arriba de todo", { focus: "w3" }).state)[0], "w3");
    for (const message of ["reservas al final de 2023", "inflación después de la salida del cepo", "reservas al inicio del gobierno de Milei"]) {
      const { state } = send(message);
      assert.deepEqual(state.widgets.slice(0, panel.widgets.length), panel.widgets, message);
    }
    // A widget that is not there is not drawn because it was asked to move.
    assert.deepEqual(send("poné el gráfico del Merval arriba de todo").reply.actions, []);
  });
});

describe("words that are not an edit", () => {
  it("leaves the orders that were there as they were", () => {
    assert.ok(send("sacá la comparación").reply.actions.every((action) => action.type !== "removeWidget"));
    assert.deepEqual(send("borrá todo").state.widgets, []);
    for (const message of ["reservas cuando Macri sacó el cepo", "¿de dónde saca la plata el Tesoro?", "sacale el oficial al CCL", "agregá el dólar blue a todo el ancho"]) {
      const { state } = send(message);
      for (const widget of panel.widgets) assert.deepEqual(find(state, widget.id), widget, message);
    }
    assert.equal(send("agregá el dólar blue a todo el ancho").state.widgets.at(-1)?.span, 4);
  });
});

describe("words that were not used", () => {
  it("lists them, and lists none when every word counted", () => {
    const { reply } = send("mostrame el riesgo país con mariposas violetas");
    assert.match(reply.text, /No usé: «mariposas violetas»/);
    assert.match(send("show me country risk with purple butterflies", {}, "en").reply.text, /Not used: «purple butterflies»/);
    for (const message of ["mostrame el riesgo país", "volatilidad del dólar CCL en 30 ruedas", "reservas en barras desde 2023", "media móvil de 20 ruedas del riesgo país", "recaudación en términos reales"]) {
      assert.doesNotMatch(send(message).reply.text, /No usé/, message);
    }
  });
});

describe("a reply that needs no formula", () => {
  it("is not sent to the formula writer", async () => {
    let asked = 0;
    const model = { decide: async () => null, shape: async () => null, formula: async () => ((asked += 1), null) };
    const messages = ["pasalo a barras", "¿qué muestra esto?", "sacá el último", "agregá el puente de reservas", "Bandas de Bollinger del dólar blue, 20 ruedas y 2 desvíos", "volatilidad del dólar CCL en 30 ruedas con bandas, últimos 6 meses", "media móvil de 30 ruedas del dólar blue con bandas de 2 desvíos", "Mapa de la pobreza por provincia", "pronóstico de la recaudación a 6 meses", "agregale un pronóstico a 30 ruedas", "agregale una línea en 1,05", "marcá el 14/04/2025 como «salida del cepo»", "agregale el promedio de 200 ruedas en punteado", "compará diciembre 2023, junio 2024 y hoy", "riesgo país, título Arbitraje", "dólar blue con una línea en 1.500", "dólar blue con su promedio de 200 ruedas en punteado y un pronóstico"];
    for (const message of messages) assert.equal((await assistWithWriter(contextOf({ focus: "w2" }), message, model)).reply.settled, true, message);
    assert.equal(asked, 0);
    await assistWithWriter(contextOf(), "la brecha entre el blue y el mayorista", model);
    assert.equal(asked, 1);
    // A formula drawn in place of the reading keeps the dates that were asked for.
    const written = `ma([${BLUE}], 30) / [${WHOLESALE}]`;
    const answer = { formula: written, chosen: "formula" as const, model: "a text model", preferred: 0.9 };
    const ranged = await assistWithWriter(contextOf(), "volatilidad del dólar CCL en 30 ruedas, últimos 6 meses", { ...model, formula: async () => answer as never });
    assert.equal(ranged.written?.formula, written);
    assert.deepEqual(ranged.reply.actions.map((action) => (action.type === "addWidget" ? action.widget.period : action.type)), ["6m"]);
    assert.match(ranged.reply.text, /propio rango/);
    // And the place.
    const placed = await assistWithWriter(contextOf(), "agregá la brecha entre el blue y el mayorista arriba de todo", { ...model, formula: async () => answer as never });
    assert.equal(placed.written?.formula, written);
    assert.deepEqual(placed.reply.actions.map((action) => (action.type === "addWidget" ? action.index : action.type)), [0]);
    assert.match(placed.reply.text, /primer lugar/);
    // The page passes the panel as a function: the focus is read when the reply is built.
    const late = await assistWithModel(() => contextOf({ focus: "w2" }), "hacelo más ancho", model);
    assert.deepEqual(late.reply.actions, [{ type: "updateWidget", id: "w2", patch: { span: 3 } }]);
  });
});
