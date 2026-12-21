import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { assist, composition, type AssistantContext } from "./assistant.js";
import { type DashboardAction, type DashboardState, type WidgetDraft } from "./dashboard.js";
import { parseFormula } from "./formula.js";
import { SeriesIndex } from "./pack.js";

const index = new SeriesIndex(JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")));
const TODAY = "2026-12-18";
const blank: DashboardState = { version: 1, range: { from: "2020-01-01", to: TODAY }, compare: null, widgets: [] };
const context: AssistantContext = { index, state: blank, locale: "es", today: TODAY, extent: { from: "1992-01-01", to: TODAY } };
const english: AssistantContext = { ...context, locale: "en" };
const added = (actions: DashboardAction[]): WidgetDraft[] => actions.flatMap((action) => (action.type === "addWidget" ? [action.widget] : []));
const ask = (message: string, from: AssistantContext = context) => added(assist(from, message).actions);
/** What one widget draws, each line as a formula or as the id of a published series. */
const lines = (draft: WidgetDraft | undefined) => (draft?.series ?? []).map((item) => ("expr" in item ? item.expr : "id" in item ? item.id : JSON.stringify(item)));
/** The lines of the one chart a sentence draws. */
const chart = (message: string, from: AssistantContext = context) => {
  const drafts = ask(message, from);
  assert.equal(drafts.length, 1, `${message}: ${drafts.length} widgets`);
  assert.equal(drafts[0]?.kind, "chart", message);
  return lines(drafts[0]);
};

const BLUE = "ad.dolar.blue";
const CCL = "ad.dolar.ccl";
const MEP = "ad.dolar.mep";
const WHOLESALE = "bcra.monetarias.5";
const RISK = "ad.riesgo-pais";
const BASE = "bcra.monetarias.15";
const REVENUE = "sspm.172.3_TL_RECAION_M_0_0_17";
const EMAE = "sspm.143.3_NO_PR_2004_A_31";
const EXPORTS = "sspm.74.3_IET_0_M_16";
const IMPORTS = "sspm.74.3_IIT_0_M_25";
const RESERVES = "bcra.monetarias.1";
const GGAL = "d912.ggal";
const YPF = "d912.ypfd";
const MERVAL = "sspm.169.1_MALVAL_0_0_6";
const UST10 = "ust.10y";
const RIPTE = "sspm.158.1_REPTE_0_0_5";
const INFLATION_YOY = "bcra.monetarias.28";

describe("a request read as operations stacked to any depth", () => {
  it("reads 'la de B' as the phrase it agrees with, said of another series", () => {
    // "El de" agrees with "el logaritmo", "la de" with "la suma móvil".
    assert.deepEqual(chart("el logaritmo de las reservas menos el de la base monetaria"), [`log([${RESERVES}]) - log([${BASE}])`]);
    assert.deepEqual(chart("la suma movil de 12 meses de las exportaciones menos la de las importaciones"), [`sum([${EXPORTS}], 12) - sum([${IMPORTS}], 12)`]);
    assert.deepEqual(chart("the 12-month rolling sum of exports divided by that of imports", english), [`sum([${EXPORTS}], 12) / sum([${IMPORTS}], 12)`]);
    // Joined by "y", the same phrase over each series is two lines of one chart.
    assert.deepEqual(chart("variacion interanual de la recaudacion y la del emae"), [`yoy([${REVENUE}])`, `yoy([${EMAE}])`]);
  });

  it("reads 'su' as what was just said, and an operation with nothing after it as said of the same series", () => {
    assert.deepEqual(chart("el blue con su media movil de 50 ruedas"), [BLUE, `ma([${BLUE}], 50)`]);
    assert.deepEqual(chart("el riesgo pais menos su media movil de 200 ruedas"), [`[${RISK}] - ma([${RISK}], 200)`]);
    assert.deepEqual(chart("the 20-day moving average of the blue dollar minus the 200-day moving average", english), [`ma([${BLUE}], 20) - ma([${BLUE}], 200)`]);
    // The same operation said again with "its" reads what the first one read, not the first one's result.
    assert.deepEqual(
      chart("the 60-day volatility of YPF returns relative to its 250-day volatility", english),
      [`std(pct([${YPF}]), 60) / std(pct([${YPF}]), 250)`],
    );
    // What is said of the name stays with it under "its".
    assert.deepEqual(
      chart("the Merval in dollars minus its 200-day moving average", english),
      [`[${MERVAL}] / [${WHOLESALE}] - ma([${MERVAL}] / [${WHOLESALE}], 200)`],
    );
  });

  it("reads the highest and lowest of a window, of all time, and the fall from each", () => {
    assert.deepEqual(chart("la caida desde el maximo de 250 ruedas de ypf"), [`([${YPF}] / high([${YPF}], 250) - 1) * 100`]);
    assert.deepEqual(chart("el rango de 20 ruedas del blue"), [`high([${BLUE}], 20) - low([${BLUE}], 20)`]);
    assert.deepEqual(chart("drawdown of YPF from its 250-day high", english), [`([${YPF}] / high([${YPF}], 250) - 1) * 100`]);
    // "Histórico" is the highest value up to each date, not the highest of a year of sessions.
    assert.deepEqual(chart("maximo historico del merval"), [`cummax([${MERVAL}])`]);
    assert.deepEqual(chart("caida desde el maximo historico de ypf"), [`([${YPF}] / cummax([${YPF}]) - 1) * 100`]);
    assert.deepEqual(chart("drawdown of Galicia from its all-time high", english), [`([${GGAL}] / cummax([${GGAL}]) - 1) * 100`]);
    assert.deepEqual(chart("el blue contra su maximo historico"), [BLUE, `cummax([${BLUE}])`]);
  });

  it("reads powers, roots, absolute values and the greater or the mean of several series", () => {
    assert.deepEqual(chart("el cubo del riesgo pais"), [`[${RISK}] ^ 3`]);
    assert.deepEqual(chart("valor absoluto de la variacion mensual del dolar mayorista"), [`abs(change([${WHOLESALE}], 21))`]);
    assert.deepEqual(chart("the absolute value of the monthly change of reserves", english), [`abs(change([${RESERVES}], 21))`]);
    assert.deepEqual(chart("el maximo entre el blue y el ccl"), [`max([${BLUE}], [${CCL}])`]);
    assert.deepEqual(chart("the greater of the blue and the CCL", english), [`max([${BLUE}], [${CCL}])`]);
    assert.deepEqual(chart("el promedio entre el blue, el mep y el ccl"), [`([${BLUE}] + [${MEP}] + [${CCL}]) / 3`]);
  });

  it("groups what comes before a comma, and offers the other reading where a sentence has two", () => {
    assert.deepEqual(chart("el blue menos el ccl, todo dividido por el mayorista"), [`([${BLUE}] - [${CCL}]) / [${WHOLESALE}]`]);
    assert.deepEqual(chart("exports minus imports, all divided by reserves", english), [`([${EXPORTS}] - [${IMPORTS}]) / [${RESERVES}]`]);
    // "La raíz cuadrada de A por B" is the root of the product. The product of the roots is offered, as a formula to click.
    const reply = assist(context, "la raiz cuadrada del blue por el ccl");
    assert.deepEqual(lines(added(reply.actions)[0]), [`sqrt([${BLUE}] * [${CCL}])`]);
    assert.deepEqual(reply.suggestions, [`sqrt([${BLUE}]) * sqrt([${CCL}])`]);
    assert.match(reply.text, /también se puede leer así/);
    // "A menos B dividido por C" with no comma divides B only, as written. The whole difference over C is offered.
    const trade = assist(context, "las exportaciones menos las importaciones dividido por las reservas");
    assert.deepEqual(lines(added(trade.actions)[0]), [`[${EXPORTS}] - [${IMPORTS}] / [${RESERVES}]`]);
    assert.deepEqual(trade.suggestions, [`([${EXPORTS}] - [${IMPORTS}]) / [${RESERVES}]`]);
    assert.match(trade.text, /también se puede leer así/);
    // A share, a number and a window say how they group: no other reading is offered for them.
    for (const message of [
      "las exportaciones menos las importaciones como porcentaje de las reservas",
      "las reservas menos la base monetaria por 2",
      "la suma movil de 12 meses de las exportaciones menos la de las importaciones",
      "el blue menos el ccl, todo dividido por el mayorista",
    ]) {
      const reply = assist(context, message);
      assert.equal(lines(added(reply.actions)[0]).length > 0, true, message);
      assert.deepEqual({ message, drawn: lines(added(reply.actions)[0]), suggestions: reply.suggestions }, { message, drawn: lines(added(reply.actions)[0]), suggestions: [] });
    }
    // "Por favor" is not a product.
    assert.deepEqual(composition(context, "mostrame por favor el blue menos el ccl")?.series.map((item) => item.expr), [`[${BLUE}] - [${CCL}]`]);
  });

  it("gives a participle to what it agrees with", () => {
    // "Suavizado" does not agree with "la correlación": it reads the last series. With no window, a correlation is a pair.
    const pair = ask("correlación entre la variación mensual de Galicia y el riesgo país suavizado a 5 ruedas");
    assert.deepEqual(
      pair.map((draft) => draft.kind),
      ["scatter", "correlation"],
    );
    assert.deepEqual(lines(pair[0]), [`change([${GGAL}], 21)`, `ma([${RISK}], 5)`]);
    // "Suavizado" does not agree with "la brecha" either. "Suavizada" does, and reads the whole of it.
    assert.deepEqual(chart("la brecha entre el ccl y el blue suavizado a 20 ruedas"), [`[${CCL}] / ma([${BLUE}], 20)`]);
    assert.deepEqual(chart("la brecha entre el ccl y el oficial mayorista suavizada con media movil de 20 ruedas"), [`ma([${CCL}] / [${WHOLESALE}], 20)`]);
  });

  it("does not take the change of an amount less a rate", () => {
    // The wage index is an amount and year-over-year inflation is a rate already: the change is of the first alone.
    assert.deepEqual(chart("variacion interanual del RIPTE menos la inflacion interanual"), [`yoy([${RIPTE}]) - [${INFLATION_YOY}]`]);
    // What comes before a colon says what the account is for. The account is what comes after it.
    assert.deepEqual(
      chart("cuanto le gana el salario a la inflacion: variacion interanual del RIPTE menos la inflacion interanual"),
      [`yoy([${RIPTE}]) - [${INFLATION_YOY}]`],
    );
  });

  it("reads an English participle before its series, and words that only join as no series", () => {
    assert.deepEqual(
      chart("square root of the 63-day rolling sum of squared daily returns of the CCL", english),
      [`sqrt(sum(pct([${CCL}]) ^ 2, 63))`],
    );
    // "On the US" is three words of some title. It names no series.
    assert.deepEqual(
      chart("z-score over 250 days of the residual of country risk on the US 10 year yield", english),
      [`zscore(resid(diff([${RISK}]), diff([${UST10}])), 250)`],
    );
    assert.deepEqual(
      chart("the ratio of the 12-month rolling sum of exports to the 12-month rolling sum of imports", english),
      [`sum([${EXPORTS}], 12) / sum([${IMPORTS}], 12)`],
    );
  });

  it("keeps the mark said of each line and the dates said after the account", () => {
    const [mixed] = ask("media movil de 12 meses de las exportaciones en barras y las importaciones en linea");
    assert.deepEqual(lines(mixed), [`ma([${EXPORTS}], 12)`, `ma([${IMPORTS}], 12)`]);
    assert.deepEqual(mixed?.marks, ["bars", "line"]);
    const dated = assist(context, "el blue menos su media movil de 200 ruedas desde 2023");
    assert.deepEqual(dated.actions[0], { type: "setRange", from: "2023-01-01", to: TODAY });
    assert.deepEqual(lines(added(dated.actions)[0]), [`[${BLUE}] - ma([${BLUE}], 200)`]);
  });

  it("names a word it does not know inside an account, and draws nothing when an operation would be left out", () => {
    // "Anualizada" is not an operation this reading knows. The account is drawn without it, and the reply says so.
    const reply = assist(context, "la volatilidad anualizada del blue menos la del ccl");
    assert.deepEqual(lines(added(reply.actions)[0]), [`std(pct([${BLUE}]), 60) - std(pct([${CCL}]), 60)`]);
    assert.match(reply.text, /No sé qué cuenta pide «anualizada»/);
    // A root with nothing it can be taken of: no widget, the word named, and what the rest amounts to as a suggestion.
    const none = assist(context, "la raiz cuadrada de lo de siempre con el blue");
    if (added(none.actions).length > 0) assert.ok(lines(added(none.actions)[0]).some((line) => /sqrt\(/.test(line)), none.text);
    else {
      assert.equal(none.understood, false);
      assert.match(none.text, /«raiz cuadrada»/);
    }
  });

  it("splits a message where a comma and a word that moves on stand between two things that draw alone", () => {
    const drawn = (message: string, from: AssistantContext = context) => ask(message, from).map((draft) => [draft.kind, ...lines(draft)]);
    // "Como número" is said of the base alone, and "una tabla" of the exports alone.
    assert.deepEqual(drawn("el ccl y el mep en un grafico, despues la base monetaria como numero, y una tabla de las exportaciones"), [
      ["chart", CCL, MEP],
      ["stat", BASE],
      ["table", EXPORTS],
    ]);
    assert.deepEqual(drawn("galicia e ypf en un mismo grafico, ademas cuanto esta hoy el riesgo pais"), [
      ["chart", GGAL, YPF],
      ["stat", RISK],
    ]);
    assert.deepEqual(drawn("show me the blue dollar as a chart, then country risk as a table", english), [
      ["chart", BLUE],
      ["table", RISK],
    ]);
    // Two series joined by a word that only adds are one chart, and "después de" says when.
    assert.deepEqual(drawn("el blue, y tambien el mep"), [["chart", BLUE, MEP]]);
    assert.equal(ask("que paso con el ccl despues de la devaluacion de diciembre de 2023")[0]?.kind, "event");
    // The title of one series holds a full stop. It is not two requests.
    assert.deepEqual(drawn("Recaudación. Bienes personales").length, 1);
  });

  it("reads 'su' and 'los dos' in a later part as what the parts before it drew", () => {
    const drawn = (message: string, from: AssistantContext = context) => ask(message, from).map((draft) => [draft.kind, ...lines(draft)]);
    assert.deepEqual(drawn("la recaudacion en barras, luego su variacion interanual"), [
      ["chart", REVENUE],
      ["chart", `yoy([${REVENUE}])`],
    ]);
    assert.deepEqual(drawn("el merval, y despues su caida desde el maximo historico"), [
      ["chart", MERVAL],
      ["chart", `([${MERVAL}] / cummax([${MERVAL}]) - 1) * 100`],
    ]);
    assert.deepEqual(drawn("show the blue dollar, then its 60-day volatility", english), [
      ["chart", BLUE],
      ["chart", `std(pct([${BLUE}]), 60)`],
    ]);
    // One series by each of two parts, and then the two of them.
    const three = drawn("primero el emae, despues la recaudacion y por ultimo la correlacion entre los dos");
    assert.deepEqual(three.slice(0, 2), [
      ["chart", EMAE],
      ["chart", REVENUE],
    ]);
    // Revenue in pesos is set against activity net of prices, as it is when the two are named in one request.
    assert.deepEqual(three[2]?.slice(0, 2), ["correlation", EMAE]);
    assert.ok(three[2]?.[2]?.includes(REVENUE), JSON.stringify(three[2]));
    // A mark or dates after the operation, and "su X con Y", are still about the series before.
    assert.deepEqual(drawn("la recaudacion, luego su variacion interanual en barras"), [
      ["chart", REVENUE],
      ["chart", `yoy([${REVENUE}])`],
    ]);
    const dated = assist(context, "la recaudacion, luego su variacion interanual desde 2023");
    assert.ok(dated.actions.some((action) => action.type === "setRange" && action.from === "2023-01-01"));
    assert.deepEqual(lines(added(dated.actions)[1]), [`yoy([${REVENUE}])`]);
    assert.deepEqual(drawn("el blue, luego su brecha con el oficial"), [
      ["chart", BLUE],
      ["chart", `[${BLUE}] / [${WHOLESALE}]`],
    ]);
    assert.deepEqual(drawn("country risk, then its yoy change in bars", english), [
      ["chart", RISK],
      ["chart", `yoy([${RISK}])`],
    ]);
    // What "su" cannot be read of is named as not read. No other series is drawn in its place.
    const missed = assist(context, "el riesgo pais, despues su promedio");
    assert.deepEqual(added(missed.actions).map(lines), [[RISK]]);
    assert.match(missed.text, /su promedio/);
    // An operation with no series names none, though the words are in some title.
    for (const bare of ["variacion interanual", "su variacion interanual", "promedio movil"]) {
      assert.deepEqual(added(assist(context, bare).actions), [], bare);
    }
    // "Su" inside one request is still the series named in it.
    assert.deepEqual(drawn("el blue con su media movil de 50 ruedas, despues el riesgo pais"), [
      ["chart", BLUE, `ma([${BLUE}], 50)`],
      ["chart", RISK],
    ]);
  });

  it("reads 'su' after a series drawn with its own accounts as that series, and after two series as both", () => {
    const drawn = (message: string, from: AssistantContext = context) => ask(message, from).map((draft) => [draft.kind, ...lines(draft)]);
    const CPI = "sspm.148.3_INIVELNAL_DICI_M_26";
    // The moving average is an account of the blue: "su" after the two of them is the blue.
    assert.deepEqual(drawn("el blue con su media movil de 20 dias, despues su volatilidad a 60 ruedas"), [
      ["chart", BLUE, `ma([${BLUE}], 20)`],
      ["chart", `std(pct([${BLUE}]), 60)`],
    ]);
    // The series before may itself be an account: the revenue over prices.
    assert.deepEqual(drawn("la recaudacion real en barras con su media movil de 12 meses en linea, luego su variacion interanual"), [
      ["chart", `[${REVENUE}] / [${CPI}]`, `ma([${REVENUE}] / [${CPI}], 12)`],
      ["chart", `yoy([${REVENUE}] / [${CPI}])`],
    ]);
    assert.deepEqual(drawn("the merval with its 50 day moving average, then its drawdown from the all-time high", english), [
      ["chart", MERVAL, `ma([${MERVAL}], 50)`],
      ["chart", `([${MERVAL}] / cummax([${MERVAL}]) - 1) * 100`],
    ]);
    // Two series that are not accounts of each other are both meant, each with the account, in one chart.
    assert.deepEqual(drawn("el ccl y el mep en un grafico, luego su variacion interanual"), [
      ["chart", CCL, MEP],
      ["chart", `yoy([${CCL}])`, `yoy([${MEP}])`],
    ]);
    assert.deepEqual(drawn("galicia e ypf en un mismo grafico, despues su caida desde el maximo historico"), [
      ["chart", GGAL, YPF],
      ["chart", `([${GGAL}] / cummax([${GGAL}]) - 1) * 100`, `([${YPF}] / cummax([${YPF}]) - 1) * 100`],
    ]);
  });

  it("says which of two series with the same figure it took, and offers the other by name", () => {
    // The reserves are published daily by the central bank and monthly by the Ministry: the words fit both.
    const reply = assist(context, "reservas internacionales del bcra");
    assert.deepEqual(lines(added(reply.actions)[0]), ["sspm.174.1_RRVAS_IDOS_0_0_36"]);
    assert.match(reply.text, /Hay dos series con ese dato\. Tomé Reservas internacionales BCRA, saldos \(mensual, .+\)\. La otra es Reservas internacionales \(diaria, BCRA/);
    assert.deepEqual(reply.suggestions, ["Agregá Reservas internacionales"]);
    // The suggestion, clicked, draws the other one.
    assert.deepEqual(lines(added(assist(context, reply.suggestions[0] as string).actions)[0]), [RESERVES]);
    // The everyday name of the official dollar is the wholesale rate, and an unofficial site relays the same number.
    const official = assist(context, "el dolar oficial");
    assert.deepEqual(lines(added(official.actions)[0]), [WHOLESALE]);
    assert.match(official.text, /La otra es Dólar oficial relevado por DolarApi/);
    // The titles are published in Spanish, so the words that fit one are Spanish words, whatever the reply's language.
    assert.match(assist(english, "dolar oficial").text, /Two series hold that figure/);
    // "Minorista" is in one title alone, so the words already say which: nothing to disclose. Nor for a name with one series.
    for (const plain of ["el tipo de cambio minorista", "las reservas", "el riesgo pais", "la base monetaria"]) {
      assert.doesNotMatch(assist(context, plain).text, /Hay dos series/, plain);
    }
  });

  it("names a series by a number its title spells out, and a diagram by the account it is of", () => {
    assert.deepEqual(chart("el rendimiento del bono de eeuu a 10 años"), [UST10]);
    assert.deepEqual(chart("el rendimiento del bono de eeuu a 2 años"), ["ust.2y"]);
    // With no number the words fit both, and the reply asks which.
    assert.deepEqual(ask("el rendimiento del bono del tesoro"), []);
    assert.deepEqual(chart("evolución de lo que se le debe al FMI"), ["sfin.debt.imf"]);
    assert.equal(JSON.stringify(ask("el al30 en pesos dividido el al30d")[0]?.series), JSON.stringify([{ op: "ratio", a: "d912.al30", b: "d912.al30d" }]));
    const flows = (message: string) => ask(message).map((draft) => [draft.kind, draft.flow]);
    assert.deepEqual(flows("dibujame el diagrama de la deuda, refinanciacion, deuda nueva e intereses"), [["sankey", "debt"]]);
    assert.deepEqual(flows("el flujo fiscal del tesoro y después el de deuda"), [
      ["sankey", "fiscal"],
      ["sankey", "debt"],
    ]);
  });

  it("writes only formulas the parser takes back as they are", () => {
    const sentences = [
      "el logaritmo de las reservas menos el de la base monetaria",
      "la caida desde el maximo historico de ypf",
      "el promedio entre el blue, el mep y el ccl",
      "el rango de 20 ruedas del blue",
      "la brecha entre el ccl y el blue suavizado a 20 ruedas",
      "el cubo del riesgo pais",
    ];
    for (const sentence of sentences) {
      const read = composition(context, sentence);
      assert.ok(read?.complete, sentence);
      for (const item of read.series) {
        const parsed = parseFormula(item.expr);
        assert.ok(parsed.ok, `${sentence}: ${item.expr}`);
        assert.equal(parsed.ok ? parsed.text : "", item.expr, sentence);
        assert.ok(item.label.length > 0, sentence);
      }
    }
  });
});
