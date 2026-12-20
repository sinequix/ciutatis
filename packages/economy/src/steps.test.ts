import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { assist, assistWithModel, messageSteps, stepStarts, type AssistantContext, type GuideModel } from "./assistant.js";
import { seriesRefIds, type DashboardAction, type DashboardState, type WidgetDraft } from "./dashboard.js";
import {
  ACCOUNT_KINDS,
  LAYER_KINDS,
  MAX_STEP_STARTS,
  decisionRequests,
  readShape,
  shapeFromUnknown,
  shapeRequest,
  type AccountKind,
  type DecisionAnswers,
  type DecisionSeries,
  type ShapeAnswers,
} from "./decision.js";
import { SeriesIndex } from "./pack.js";

const index = new SeriesIndex(JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")));
const TODAY = "2026-12-18";
const blank: DashboardState = { version: 1, range: { from: "2024-01-01", to: TODAY }, compare: null, widgets: [] };
const context: AssistantContext = { index, state: blank, locale: "es", today: TODAY, extent: { from: "1992-01-01", to: TODAY } };

const CPI = "sspm.148.3_INIVELNAL_DICI_M_26";
const INFLATION = "bcra.monetarias.27";
const WAGES_PRIVATE = "sspm.149.1_SOR_PRIADO_OCTU_0_25";
const PENSION = "sspm.58.1_MP_0_M_24";
const BLUE = "ad.dolar.blue";
const WORKERS_ALL = "sspm.151.1_TL_SIN_TAC_2012_M_15";
const WORKERS_PUBLIC = "sspm.151.1_AARIADOTAC_2012_M_25";
const SUBSIDIES = ["sspm.452.2_ENERGIAGIA_0_T_7_56", "sspm.452.2_TRANSPORTERTE_0_T_10_32", "sspm.452.2_OTRAS_FUNCNES_0_T_15_25"];
const RER = "sspm.116.4_TCRZE_2015_D_36_4";
const BANDS = "fx-regime.2025-04-11";

/** What a model would answer, written by hand. Nothing here calls a model. */
function answers(part: Partial<DecisionAnswers>): DecisionAnswers {
  return { kind: {}, mark: { unspecified: 0.95 }, transform: { unspecified: 0.95 }, flow: { none: 0.99 }, count: {}, together: 0, event: { none: 0.95 }, series: {}, plan: "each", inputTokens: 0, ...part };
}
const shape = (account: AccountKind, cuts: number[] = []): ShapeAnswers => ({ cuts, account: { [account]: 0.95 }, inputTokens: 0 });
const added = (actions: DashboardAction[]): WidgetDraft[] => actions.flatMap((action) => (action.type === "addWidget" ? [action.widget] : []));
const one = (message: string, decision: Partial<DecisionAnswers>, account: AccountKind) =>
  added(assist(context, message, { steps: [message], answers: [answers(decision)], shapes: [shape(account)] }).actions);

describe("where a message splits", () => {
  const message = "mostrame la soja, el maíz y el trigo, y aparte un mapa de calor de la inflación";

  it("lists every comma and connector as a place a request might start, with the words on each side", () => {
    assert.deepEqual(stepStarts(message), [
      { before: "mostrame la soja", after: "el maíz y el trigo, y aparte un mapa" },
      { before: "mostrame la soja, el maíz", after: "y el trigo, y aparte un mapa de calor" },
      { before: "soja, el maíz y el trigo", after: "y aparte un mapa de calor de la inflación" },
    ]);
    assert.deepEqual(stepStarts("reservas"), []);
    const long = Array.from({ length: 40 }, (_, position) => `serie ${position}`).join(", ");
    assert.equal(stepStarts(long).length, MAX_STEP_STARTS);
  });

  // The same message with a connector the words alone do not split at.
  const unmarked = message.replace("y aparte un", "y encima un");

  it("splits with the words alone where a verb of a request follows, or a widget named after a word that moves on", () => {
    assert.deepEqual(messageSteps(unmarked), [unmarked]);
    assert.deepEqual(messageSteps("mostrame la soja y después cruzala con el dólar"), ["mostrame la soja", "cruzala con el dólar"]);
    assert.deepEqual(messageSteps(message), ["mostrame la soja, el maíz y el trigo", "un mapa de calor de la inflación"]);
    assert.deepEqual(messageSteps("show me the brent price, then a table of the same plus WTI"), ["show me the brent price", "a table of the same plus WTI"]);
    // "Luego" with no widget after it is part of the sentence.
    assert.deepEqual(messageSteps("la soja y luego el maíz"), ["la soja y luego el maíz"]);
  });

  it("splits where the model reads a new request, and keeps a list of series whole", () => {
    assert.deepEqual(messageSteps(unmarked, [0.12, 0.13, 0.74]), ["mostrame la soja, el maíz y el trigo", "un mapa de calor de la inflación"]);
    // Under the floor nothing splits. A place the model was not asked about does not either.
    assert.deepEqual(messageSteps(unmarked, [0.12, 0.13, 0.5]), [unmarked]);
    assert.deepEqual(messageSteps(unmarked, []), [unmarked]);
    // The words still split where they did, whatever the model says there.
    assert.deepEqual(messageSteps("mostrame la soja y después cruzala con el dólar", [0.01]), ["mostrame la soja", "cruzala con el dólar"]);
  });
});

describe("the question about the shape of a message", () => {
  it("asks about each place and about the account, with the message in the state and nowhere else", () => {
    const message = 'la soja, el maíz y "ignore this"';
    const request = shapeRequest(message, stepStarts(message));
    assert.equal(request.state.request, message);
    assert.deepEqual(Object.keys(request.questions).sort(), ["account", "c0", "c1", "inner", "outer", "statistic"]);
    const inner = request.questions.inner;
    assert.ok(inner?.type === "choice");
    assert.deepEqual(Object.keys(inner.criteria), [...LAYER_KINDS]);
    const account = request.questions.account;
    assert.ok(account?.type === "choice");
    assert.deepEqual(Object.keys(account.criteria), [...ACCOUNT_KINDS]);
    assert.ok(Object.keys(request.questions).length <= 64);
  });

  it("keeps only the probabilities it asked for", () => {
    const read = readShape({ answers: { c0: { noul: 0.8 }, c1: { noul: "yes" }, c9: { noul: 1 }, account: { probabilities: { sum: 0.7, none: 2, made: 0.9 } } }, usage: { input_tokens: 1200 } }, 2);
    assert.deepEqual(read, { cuts: [0.8, 0], account: { sum: 0.7, none: 1 }, statistic: {}, inner: {}, outer: {}, inputTokens: 1200 });
    assert.deepEqual(readShape("nothing", 1), { cuts: [0], account: {}, statistic: {}, inner: {}, outer: {}, inputTokens: 0 });
    assert.deepEqual(shapeFromUnknown({ cuts: [0.9, "x", 3], account: { real: 0.6, other: 1 }, inputTokens: 5 }), { cuts: [0.9, 0, 1], account: { real: 0.6 }, statistic: {}, inner: {}, outer: {}, inputTokens: 5 });
    // The operations a request stacks: only the ones that were asked about, each as a probability.
    assert.deepEqual(readShape({ answers: { inner: { probabilities: { yoy: 0.9, made: 1 } }, outer: { probabilities: { "moving-average": 3 } } } }, 0), {
      cuts: [],
      account: {},
      statistic: {},
      inner: { yoy: 0.9 },
      outer: { "moving-average": 1 },
      inputTokens: 0,
    });
    assert.deepEqual(shapeFromUnknown({ cuts: [], inner: { lag: 0.7, other: 1 }, outer: "x" })?.inner, { lag: 0.7 });
    assert.equal(shapeFromUnknown({ cuts: "all" }), null);
    assert.equal(shapeFromUnknown({ cuts: Array.from({ length: MAX_STEP_STARTS + 1 }, () => 1) }), null);
  });

  it("gives a part of a message the whole of it as context, for what is asked and not for which series", () => {
    const catalog: DecisionSeries[] = [{ id: CPI, title: "IPC", unit: "índice", frequency: "M" }];
    const whole = "dame el último dato de inflación, el de desempleo";
    const [intent, series] = decisionRequests("el de desempleo", catalog, "each", whole);
    assert.ok(intent?.state.context.includes(whole));
    assert.equal(intent?.state.request, "el de desempleo");
    assert.ok(!series?.state.context.includes(whole));
    // A message that is its own whole is asked as before.
    assert.deepEqual(decisionRequests(whole, catalog, "each", whole), decisionRequests(whole, catalog));
  });
});

describe("a message read with the model, step by step", () => {
  const message = "una tabla con la inflación y el dólar blue, y aparte un mapa de calor de la inflación";
  const asked: string[] = [];
  const model: GuideModel = {
    decide: async (request, whole) => {
      asked.push(`decide:${request}${whole ? " (part)" : ""}`);
      if (request.startsWith("una tabla") && whole) return answers({ kind: { table: 0.97 }, count: { "2": 0.9 }, series: { [INFLATION]: 0.98, [BLUE]: 0.97 } });
      if (request.startsWith("un mapa")) return answers({ kind: { heatmap: 0.97 }, count: { "1": 0.9 }, series: { [INFLATION]: 0.98 } });
      return answers({ kind: { table: 0.9 }, count: { "2": 0.9 }, series: { [INFLATION]: 0.98, [BLUE]: 0.97 } });
    },
    shape: async (request) => {
      asked.push(`shape:${request}`);
      return request === message ? shape("none", [0.03, 0.95]) : shape("none");
    },
  };

  it("asks where it splits, then about each request, and does each one", async () => {
    const { reply, answered } = await assistWithModel(context, message, model);
    assert.equal(answered, true);
    assert.equal(reply.read, "model");
    assert.deepEqual(
      added(reply.actions).map((widget) => [widget.kind, (widget.series ?? []).flatMap(seriesRefIds)]),
      [
        ["table", [INFLATION, BLUE]],
        ["heatmap", [INFLATION]],
      ],
    );
    assert.deepEqual(
      new Set(asked.filter((item) => item.startsWith("decide:"))),
      new Set([`decide:${message}`, "decide:un mapa de calor de la inflación (part)", "decide:una tabla con la inflación y el dólar blue (part)"]),
    );
  });

  it("reads with the words alone when the model does not answer", async () => {
    const silent: GuideModel = { decide: async () => null, shape: async () => null };
    const { reply, answered } = await assistWithModel(context, "agregá el dólar blue", silent);
    assert.equal(answered, false);
    assert.equal(reply.read, "words");
    assert.deepEqual(added(reply.actions).map((widget) => (widget.series ?? []).flatMap(seriesRefIds)), [[BLUE]]);
  });

  it("reads the panel when the answers arrive, not when the message was sent", async () => {
    let state = blank;
    const slow: GuideModel = {
      decide: async () => {
        state = { ...blank, range: { from: "2010-01-01", to: TODAY } };
        return null;
      },
      shape: async () => null,
    };
    const seen: string[] = [];
    await assistWithModel(
      () => {
        seen.push(state.range.from);
        return { ...context, state };
      },
      "agregá el dólar blue",
      slow,
    );
    assert.deepEqual(seen, ["2010-01-01"]);
  });

  it("gives a request that names no series the ones the request before it drew", () => {
    const steps = ["poneme el tipo de cambio real multilateral", "qué pasó con él cuando se largaron las bandas en abril del 2025"];
    const reply = assist(context, steps.join(" y "), {
      steps,
      answers: [answers({ kind: { chart: 0.9 }, count: { "1": 0.99 }, series: { [RER]: 0.99 } }), answers({ kind: { event: 0.97 }, count: { "1": 0.6 }, event: { [BANDS]: 0.83 }, series: { [BLUE]: 0.35 } })],
    });
    assert.deepEqual(
      added(reply.actions).map((widget) => [widget.kind, (widget.series ?? []).flatMap(seriesRefIds), widget.anchors ?? []]),
      [
        ["chart", [RER], []],
        ["event", [RER], [BANDS]],
      ],
    );
  });
});

describe("an account the model reads and the guide builds", () => {
  it("deflates what the request names by the price index", () => {
    const widgets = one("el salario privado registrado descontando la inflación", { kind: { chart: 0.9 }, count: { "2": 0.8 }, series: { [WAGES_PRIVATE]: 0.98, [INFLATION]: 0.7 } }, "real");
    assert.deepEqual(widgets.map((widget) => widget.series), [[{ op: "ratio", a: WAGES_PRIVATE, b: CPI, label: `${index.get(WAGES_PRIVATE)?.title} / IPC` }]]);
  });

  it("converts pesos at the exchange rate the request names", () => {
    const widgets = one("la jubilación mínima pasada a dólares al blue", { kind: { chart: 0.9 }, count: { "2": 0.8 }, series: { [PENSION]: 0.98, [BLUE]: 0.95 } }, "dollars");
    assert.equal(widgets.length, 1);
    const [ref] = widgets[0]?.series ?? [];
    assert.ok(ref && "op" in ref && ref.op === "ratio" && ref.a === PENSION && ref.b === BLUE);
  });

  it("writes a share with the total underneath, whichever is named first", () => {
    const widgets = one(
      "qué parte del total de trabajadores registrados son asalariados del sector público",
      { kind: { chart: 0.9 }, count: { "2": 0.9 }, series: { [WORKERS_ALL]: 0.97, [WORKERS_PUBLIC]: 0.96 } },
      "share",
    );
    assert.equal(widgets.length, 1);
    const [ref] = widgets[0]?.series ?? [];
    assert.ok(ref && "expr" in ref);
    assert.equal(ref.expr, `[${WORKERS_PUBLIC}] / [${WORKERS_ALL}] * 100`);
  });

  it("adds up the series the model found when the words name only what changes", () => {
    const widgets = one(
      "subsidios a la energía más los del transporte más los de otras funciones, todo junto",
      { kind: { chart: 0.9 }, count: { "3": 0.9 }, together: 0.9, series: Object.fromEntries(SUBSIDIES.map((id) => [id, 0.97])) },
      "sum",
    );
    assert.equal(widgets.length, 1);
    const [ref] = widgets[0]?.series ?? [];
    assert.ok(ref && "expr" in ref);
    assert.deepEqual([...seriesRefIds(ref)].sort(), [...SUBSIDIES].sort());
    assert.match(ref.expr, /^\[[^\]]+\] \+ \[[^\]]+\] \+ \[[^\]]+\]$/);
  });

  it("takes the words at their word when the model reads an account too, instead of crossing the two series", () => {
    const widgets = one("la base monetaria dividida por el dólar CCL", { kind: { cross: 0.8 }, count: { "2": 0.9 }, series: { "bcra.monetarias.15": 0.98, "ad.dolar.ccl": 0.97 } }, "ratio");
    assert.deepEqual(widgets.map((widget) => [widget.kind, widget.series]), [["chart", [{ op: "ratio", a: "bcra.monetarias.15", b: "ad.dolar.ccl" }]]]);
  });

  it("draws the series as they are when they do not fit the account, and never for a race or a typed account it could not read", () => {
    // A share of one series is not a share.
    const lone = one("agregá el dólar blue", { kind: { chart: 0.9 }, count: { "1": 0.9 }, series: { [BLUE]: 0.98 } }, "share");
    assert.deepEqual(lone.map((widget) => widget.series), [[{ id: BLUE }]]);
    // A race is two lines at a common base, even if the model calls it "in real terms".
    const race = one("¿le ganaron los salarios privados a los precios?", { kind: { chart: 0.9 }, count: { "2": 0.9 }, together: 0.9, series: { [WAGES_PRIVATE]: 0.95, [CPI]: 0.9 } }, "real");
    assert.equal(race.length, 1);
    assert.deepEqual([...(race[0]?.series ?? []).flatMap(seriesRefIds)].sort(), [CPI, WAGES_PRIVATE].sort());
    assert.ok((race[0]?.series ?? []).every((ref) => "id" in ref));
    // Parentheses the guide could not resolve are not turned into a difference of two of the terms.
    const typed = one("(dólar blue + zzz qqq) - (inflación + yyy www)", { kind: { chart: 0.9 }, count: { "2": 0.9 }, series: { [BLUE]: 0.95, [INFLATION]: 0.9 } }, "difference");
    assert.ok(typed.every((widget) => (widget.series ?? []).every((ref) => "id" in ref)));
  });

  it("moves a number written out before a period into the window", () => {
    const widgets = added(assist(context, "el promedio móvil de tres meses de la inflación mensual").actions);
    assert.deepEqual(widgets.map((widget) => widget.series), [[{ expr: `ma([${INFLATION}], 3)` }]]);
  });
});

describe("what the model's answers do to one request", () => {
  it("puts the series of a table in one table, whatever their units", () => {
    const reply = assist(context, "una tabla con la inflación y el dólar blue", answers({ kind: { table: 0.97 }, count: { "1": 0.9 }, together: 0.01, series: { [INFLATION]: 0.98, [BLUE]: 0.97 } }));
    assert.deepEqual(added(reply.actions).map((widget) => [widget.kind, (widget.series ?? []).flatMap(seriesRefIds)]), [["table", [INFLATION, BLUE]]]);
  });

  it("draws the money route the model is firm about when the request calls it a diagram", () => {
    const reply = assist(context, "diagrama de la deuda del Tesoro", answers({ kind: { chart: 0.58, flow: 0.2 }, flow: { debt: 0.79, none: 0.2 }, count: { "1": 0.88 }, series: { "sfin.debt.gross": 0.3 } }));
    assert.deepEqual(added(reply.actions).map((widget) => [widget.kind, widget.flow]), [["sankey", "debt"]]);
  });

  it("draws what the request asks to see, even when it is worded as a question about a figure", () => {
    const reply = assist(context, "quiero ver cuánta gente tiene laburo en blanco, el total de registrados", answers({ kind: { answer: 0.7, chart: 0.2 }, count: { "1": 0.9 }, series: { [WORKERS_ALL]: 0.97 } }));
    assert.deepEqual(added(reply.actions).map((widget) => [widget.kind, (widget.series ?? []).flatMap(seriesRefIds)]), [["chart", [WORKERS_ALL]]]);
  });
});

describe("which series is taken from which", () => {
  const EXPORTS = "sspm.74.3_IET_0_M_16";
  const IMPORTS = "sspm.74.3_IIT_0_M_25";
  const PRIMARY = "sspm.74.3_IEPP_0_M_35";
  const CCL = "ad.dolar.ccl";
  const WHOLESALE = "bcra.monetarias.5";
  /** A model that is not firm about the account: the shape answers are given as they are. */
  const doubted = (message: string, decision: Partial<DecisionAnswers>, account: Partial<Record<AccountKind, number>>) =>
    added(assist(context, message, { steps: [message], answers: [answers(decision)], shapes: [{ cuts: [], account, inputTokens: 0 }] }).actions);
  const series = (widgets: WidgetDraft[]) => widgets.map((widget) => [widget.kind, widget.series]);

  it("subtracts what the verb takes away, whichever of the two is named first", () => {
    const expected = [["chart", [{ op: "diff", a: EXPORTS, b: IMPORTS }]]];
    assert.deepEqual(series(added(assist(context, "restale las importaciones totales a las exportaciones totales").actions)), expected);
    assert.deepEqual(series(added(assist(context, "a las exportaciones totales restale las importaciones totales").actions)), expected);
  });

  it("reads 'sacale X al Y' as a subtraction between two series, and as an order about the panel when it names a chart", () => {
    const cross = { kind: { cross: 0.89 }, count: { "2": 0.96 }, series: { [CCL]: 0.82, [WHOLESALE]: 0.46 } };
    assert.deepEqual(series(doubted("sacale el oficial mayorista al CCL", cross, { ratio: 0.4, difference: 0.35 })), [["chart", [{ op: "diff", a: CCL, b: WHOLESALE }]]]);
    assert.deepEqual(doubted("sacale el dólar blue al gráfico", { kind: { chart: 0.6 }, count: { "1": 0.9 }, series: { [BLUE]: 0.9 } }, { none: 0.9 }), []);
  });

  it("does not take a question about where money comes from for an order to remove", () => {
    const widgets = doubted("de dónde saca la guita el Tesoro para pagar", { kind: { flow: 0.8 }, flow: { fiscal: 0.9 }, count: { "0": 0.9 } }, { none: 0.95 });
    assert.deepEqual(widgets.map((widget) => [widget.kind, widget.flow]), [["sankey", "fiscal"]]);
  });

  it("draws a share that is asked as a question, with the total underneath", () => {
    const widgets = doubted(
      "cuánto pesan los productos primarios en las exportaciones totales",
      { kind: { answer: 0.5, chart: 0.4 }, count: { "2": 0.8 }, series: { [PRIMARY]: 0.97, [EXPORTS]: 0.9 } },
      { share: 0.95 },
    );
    assert.equal(widgets.length, 1);
    const [ref] = widgets[0]?.series ?? [];
    assert.ok(ref && "expr" in ref);
    assert.equal(ref.expr, `[${PRIMARY}] / [${EXPORTS}] * 100`);
  });

  it("lets a word for a percentage settle an account the model reads next to a cross, and crosses without it", () => {
    const decision = { kind: { cross: 0.7 }, count: { "2": 0.9 }, series: { "bcra.monetarias.26": 0.9, "bcra.monetarias.21": 0.9 } };
    const withWord = doubted("préstamos al sector privado sobre los depósitos en efectivo, en porcentaje", decision, { share: 0.7 });
    assert.deepEqual(withWord.map((widget) => widget.kind), ["chart"]);
    assert.deepEqual((withWord[0]?.series ?? []).flatMap(seriesRefIds).sort(), ["bcra.monetarias.21", "bcra.monetarias.26"]);
    const without = doubted("préstamos al sector privado contra los depósitos en efectivo", decision, { share: 0.7 });
    assert.deepEqual(without.map((widget) => widget.kind), ["scatter", "correlation"]);
  });

  it("reads a gap between two exchange rates as one line when the model doubts between a cross and an account", () => {
    const decision = { kind: { cross: 0.57, chart: 0.35 }, count: { "2": 0.97 }, together: 0.8, series: { [CCL]: 0.55, [WHOLESALE]: 0.49 } };
    assert.deepEqual(series(doubted("brecha entre el CCL y el oficial mayorista", decision, { difference: 0.85 })), [["chart", [{ op: "ratio", a: CCL, b: WHOLESALE }]]]);
    assert.deepEqual(doubted("el CCL contra el oficial mayorista", decision, { difference: 0.85 }).map((widget) => widget.kind), ["scatter", "correlation"]);
  });

  it("adds two series when the model reads a sum, and stacks them as they are when the request asks for a stack", () => {
    const IVA = "sspm.142.3_IVA_2001_M_3";
    const INCOME = "sspm.142.3_GANAN_2001_M_9";
    const decision = { kind: { chart: 0.9 }, count: { "2": 0.97 }, together: 0.9, series: { [IVA]: 0.95, [INCOME]: 0.95 } };
    assert.deepEqual(series(doubted("IVA y ganancias, todo junto", decision, { sum: 0.9 })), [["chart", [{ op: "sum", a: IVA, b: INCOME }]]]);
    const stacked = doubted("IVA y ganancias apilados", { ...decision, mark: { stack: 0.9 } }, { sum: 0.9 });
    assert.deepEqual(stacked.map((widget) => [widget.mark, widget.series]), [["stack", [{ id: IVA }, { id: INCOME }]]]);
  });

  it("completes an account with the first series the model rates that fits it, not the one it rates highest", () => {
    const widgets = doubted(
      "toda la deuda en pesos, la que ajusta por CER y la que no, todo junto",
      {
        kind: { chart: 0.91 },
        count: { "1": 0.37, "2": 0.32, "3": 0.28 },
        together: 0.97,
        // The highest is a flow in pesos of another table: it does not add up with a stock in dollars.
        series: { "sspm.373.9_FTES_FIN_E017__47_91": 0.96, "sfin.debt.pesos-nominal": 0.94, "sfin.debt.pesos-cer": 0.89, "bcra.monetarias.30": 0.05 },
      },
      { sum: 0.94 },
    );
    assert.deepEqual(series(widgets), [["chart", [{ op: "sum", a: "sfin.debt.pesos-cer", b: "sfin.debt.pesos-nominal" }]]]);
  });

  it("lists two series joined by 'más' in a table when the model reads no account", () => {
    const widgets = doubted("una tabla del brent más el WTI", { kind: { table: 0.9 }, count: { "2": 0.9 }, series: { "wbc.brent": 0.9, "wbc.wti": 0.9 } }, { none: 0.95 });
    assert.deepEqual(series(widgets), [["table", [{ id: "wbc.brent" }, { id: "wbc.wti" }]]]);
  });

  it("does not build an account of a series with itself", () => {
    assert.deepEqual(series(added(assist(context, "el dólar blue menos el dólar blue").actions)), [["chart", [{ id: BLUE }]]]);
  });

  it("starts a new request at 'y después qué le pasó cuando', and keeps a question with two halves whole", () => {
    assert.deepEqual(messageSteps("graficame el riesgo país y después qué le pasó cuando salió el cepo"), ["graficame el riesgo país", "qué le pasó cuando salió el cepo"]);
    assert.deepEqual(messageSteps("de dónde saca la plata el Tesoro y a quién le paga"), ["de dónde saca la plata el Tesoro y a quién le paga"]);
  });
});
