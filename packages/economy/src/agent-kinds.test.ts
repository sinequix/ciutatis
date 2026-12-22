import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { assist, type AssistantContext, type AssistantLocale } from "./assistant.js";
import { DEFINITIONS } from "./catalog.js";
import { WIDGET_KINDS, applyActions, seriesRefIds, type DashboardAction, type DashboardState, type WidgetDraft, type WidgetKind, type WidgetSpec } from "./dashboard.js";
import { DECISION_KINDS, type AccountKind, type DecisionAnswers, type DecisionKind, type ShapeAnswers } from "./decision.js";
import { FORMULA_FUNCTIONS } from "./formula.js";
import { SeriesIndex } from "./pack.js";
import { DEFINITION_GROUPS } from "./types.js";

/** Every kind of widget the panel has can be asked for in the chat, in Spanish and in English. */

const index = new SeriesIndex(JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")));
const known = (id: string) => index.has(id);
const TODAY = "2026-12-21";
const blank: DashboardState = { version: 1, range: { from: "2020-01-01", to: TODAY }, compare: null, widgets: [] };
const contextOf = (locale: AssistantLocale, state: DashboardState = blank): AssistantContext => ({ index, state, locale, today: TODAY, extent: { from: "1992-01-01", to: TODAY } });
const added = (actions: DashboardAction[]): WidgetDraft[] => actions.flatMap((action) => (action.type === "addWidget" ? [action.widget] : []));

/** What a model would answer, written by hand. Nothing here calls a model. */
const answers = (part: Partial<DecisionAnswers>): DecisionAnswers => ({
  kind: {}, mark: { unspecified: 0.95 }, transform: { unspecified: 0.95 }, flow: { none: 0.99 }, count: {}, together: 0, event: { none: 0.95 }, series: {}, plan: "each", inputTokens: 0, ...part,
});
const shape = (account: AccountKind = "none"): ShapeAnswers => ({ cuts: [], account: { [account]: 0.95 }, inputTokens: 0 });
const guided = (locale: AssistantLocale, message: string, decision: Partial<DecisionAnswers>) => assist(contextOf(locale), message, { steps: [message], answers: [answers(decision)], shapes: [shape()] });

/** For each kind: the messages, and what the widget has to hold once it is on the panel. A kind added to the panel fails here until it can be asked for. */
const ASKED: Record<WidgetKind, { es: string[]; en: string[]; holds: (widget: WidgetSpec) => boolean }> = {
  chart: { es: ["mostrame el dólar blue", "reservas en barras"], en: ["show me the blue dollar"], holds: (widget) => widget.series.length === 1 },
  stat: { es: ["una tarjeta con el dólar blue"], en: ["a tile with the blue dollar"], holds: (widget) => widget.series.length === 1 && widget.span === 1 },
  table: { es: ["una tabla con la inflación y el dólar blue"], en: ["a table with inflation and the blue dollar"], holds: (widget) => widget.series.length === 2 },
  scatter: { es: ["dispersión entre el dólar blue y las reservas"], en: ["scatter of the blue dollar against reserves"], holds: (widget) => widget.series.length === 2 },
  correlation: { es: ["correlación entre el dólar blue y las reservas"], en: ["correlation between the blue dollar and reserves"], holds: (widget) => widget.series.length === 2 },
  regression: { es: ["regresión de la inflación contra la base monetaria y el dólar oficial"], en: ["regression of inflation on the monetary base and the official dollar"], holds: (widget) => widget.series.length === 3 },
  event: {
    es: ["¿qué pasó con la recaudación cuando se abrió el cepo?"],
    en: ["What happened to tax revenue when the exchange controls were lifted?"],
    holds: (widget) => widget.series.length >= 1 && (widget.anchors ?? []).length >= 1 && widget.window != null,
  },
  heatmap: { es: ["mapa de calor de la inflación"], en: ["heatmap of inflation"], holds: (widget) => widget.series.length === 1 },
  sankey: { es: ["rutas del dinero fiscal"], en: ["fiscal money routes"], holds: (widget) => widget.flow === "fiscal" },
  auctions: { es: ["licitaciones del Tesoro"], en: ["Treasury auctions"], holds: () => true },
  maturities: { es: ["perfil de vencimientos de la deuda"], en: ["debt maturity schedule"], holds: () => true },
  bridge: { es: ["agregá el puente de reservas", "cascada de reservas", "de reservas brutas a netas"], en: ["add the reserves bridge", "reserves waterfall"], holds: () => true },
  flows: { es: ["compras frente al stock", "compras del Banco Central contra el stock de reservas"], en: ["purchases against the stock"], holds: () => true },
  definitions: { es: ["definiciones de reservas", "agregá las definiciones de reservas"], en: ["add the definitions of reserves"], holds: (widget) => widget.group === "reserves" },
  simulation: {
    es: ["Compras en cero desde 2024-01-01", "Tipo de cambio real con año base 2015", "Shock de 20% sobre un stock de 1000 a 1400"],
    en: ["Zero purchases since 2024-01-01", "Real exchange rate with base year 2015", "Shock of 20% on a stock of 1000 at 1400"],
    holds: (widget) => widget.simulation != null,
  },
  sources: { es: ["agregá las fuentes", "sumá un widget con las fuentes"], en: ["add the sources"], holds: () => true },
};

describe("a widget of every kind, asked for in the chat", () => {
  for (const kind of WIDGET_KINDS) {
    it(kind, () => {
      const asked = ASKED[kind];
      assert.ok(asked, `no message asks for ${kind}`);
      for (const locale of ["es", "en"] as const) {
        assert.ok(asked[locale].length > 0, `${kind} has no message in ${locale}`);
        for (const message of asked[locale]) {
          const reply = assist(contextOf(locale), message);
          assert.ok(added(reply.actions).some((draft) => draft.kind === kind), `${message}: ${JSON.stringify(reply.actions)}`);
          // The panel normalises what it is given: what counts is the widget that ends up on it.
          const state = applyActions(blank, reply.actions, known);
          const made = state.widgets.find((widget) => widget.kind === kind);
          assert.ok(made && asked.holds(made), `${message}: ${JSON.stringify(made)}`);
        }
      }
    });
  }

  it("offers definitions of every subject that has them, and says which when none is named", () => {
    const words: Record<string, string> = { reserves: "reservas", fx: "dólar", prices: "precios", money: "dinero", fiscal: "cuentas fiscales", debt: "deuda", activity: "actividad", external: "sector externo", social: "empleo", markets: "mercados" };
    for (const group of DEFINITION_GROUPS) {
      const drafts = added(assist(contextOf("es"), `agregá las definiciones de ${words[group]}`).actions);
      assert.deepEqual(drafts, DEFINITIONS.some((item) => item.group === group) ? [{ kind: "definitions", group }] : [], group);
    }
    const open = assist(contextOf("es"), "agregá las definiciones");
    assert.deepEqual(open.actions, []);
    assert.match(open.text, /qué tema.*reservas/);
    for (const suggestion of open.suggestions) assert.equal(added(assist(contextOf("es"), suggestion).actions)[0]?.kind, "definitions", suggestion);
  });

  it("asks for the numbers of a simulation, with examples that work", () => {
    for (const [locale, message] of [["es", "simulá una devaluación"], ["en", "simulate a devaluation"]] as const) {
      const reply = assist(contextOf(locale), message);
      assert.deepEqual(reply.actions, []);
      assert.ok(reply.suggestions.length >= 3);
      for (const suggestion of reply.suggestions) assert.ok(added(assist(contextOf(locale), suggestion).actions).some((draft) => draft.kind === "simulation"), suggestion);
    }
  });

  it("does not add twice a widget that holds no series, unless another one is asked for", () => {
    const state = applyActions(blank, [{ type: "addWidget", widget: { kind: "bridge" } }], known);
    const again = assist(contextOf("es", state), "puente de reservas");
    assert.deepEqual(again.actions, []);
    assert.match(again.text, /Ya está en el panel/);
    assert.deepEqual(added(assist(contextOf("es", state), "agregá otro puente de reservas").actions), [{ kind: "bridge" }]);
  });

  it("keeps the questions in words: a definition and the sources", () => {
    for (const message of ["definición de reservas netas", "¿qué son las reservas netas?", "¿cuáles son las fuentes?", "¿de dónde salen los datos?"]) {
      const reply = assist(contextOf("es"), message);
      assert.deepEqual(reply.actions, [], message);
      assert.ok(reply.understood && reply.text.length > 40, message);
    }
  });
});

describe("the kinds the closed question offers", () => {
  it("has an option for every kind of widget", () => {
    // "Flow" is the route diagram (`sankey`) and "event" the before and after. The rest have the name of the widget.
    const option = (kind: WidgetKind): string => (kind === "sankey" ? "flow" : kind);
    for (const kind of WIDGET_KINDS) assert.ok((DECISION_KINDS as readonly string[]).includes(option(kind)), kind);
  });

  it("builds the kind the model picked when the words do not name it", () => {
    const cases: Array<[DecisionKind, string, WidgetKind]> = [
      ["bridge", "qué queda si a las brutas les descuento lo que se debe", "bridge"],
      ["flows", "cuánto se llevó el Central de lo que entró", "flows"],
    ];
    for (const [kind, message, widget] of cases) {
      const reply = guided("es", message, { kind: { [kind]: 0.9 } });
      assert.deepEqual(added(reply.actions).map((draft) => draft.kind), [widget], message);
      assert.equal(reply.read, "model");
    }
    const regression = guided("es", "cuánto de la inflación se debe a la base monetaria", { kind: { regression: 0.9 }, count: { "2": 0.9 }, series: { "bcra.monetarias.27": 0.95, "bcra.monetarias.15": 0.95 } });
    const [draft] = added(regression.actions);
    assert.equal(draft?.kind, "regression");
    assert.deepEqual((draft?.series ?? []).flatMap(seriesRefIds).sort(), ["bcra.monetarias.15", "bcra.monetarias.27"]);
  });

  it("does not take the sources widget from a question, whatever the model says", () => {
    const reply = guided("es", "¿cuáles son las fuentes?", { kind: { sources: 0.95 } });
    assert.deepEqual(reply.actions, []);
    assert.match(reply.text, /Fuentes de esta foto/);
  });
});

describe("the help text", () => {
  it("counts the functions of the notation and does not deny the models", () => {
    const count = Object.keys(FORMULA_FUNCTIONS).length;
    for (const [locale, message] of [["es", "ayuda"], ["en", "help"]] as const) {
      const alone = assist(contextOf(locale), message).text;
      assert.match(alone, new RegExp(`${count} (?:funciones|functions)`));
      assert.doesNotMatch(alone, /No uso un modelo de lenguaje|No language model runs/);
      const read = guided(locale, message, { kind: { other: 0.9 } }).text;
      assert.match(read, /modelo de decisión.*modelo de texto|decision model.*text model/);
    }
  });
});
