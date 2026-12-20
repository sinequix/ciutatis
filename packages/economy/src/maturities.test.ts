import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { assist, type AssistantContext } from "./assistant.js";
import { applyActions, type DashboardAction, type DashboardState, type WidgetDraft } from "./dashboard.js";
import { debtProfileTotals, readDebtProfile, type DebtProfile } from "./debt-profile.js";
import type { DecisionAnswers, ShapeAnswers } from "./decision.js";
import { SeriesIndex } from "./pack.js";

const index = new SeriesIndex(JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")));
const TODAY = "2026-12-18";
const blank: DashboardState = { version: 1, range: { from: "2020-01-01", to: TODAY }, compare: null, widgets: [] };
const context: AssistantContext = { index, state: blank, locale: "es", today: TODAY, extent: { from: "1992-01-01", to: TODAY } };
const added = (actions: DashboardAction[]): WidgetDraft[] => actions.flatMap((action) => (action.type === "addWidget" ? [action.widget] : []));

/** A schedule written by hand, of the shape the workbook gives. The figures are made up. */
const profile: DebtProfile = readDebtProfile({
  asOf: "2026-06-30",
  unit: "millones de USD",
  firstYearFrom: "2026-07-01",
  source: "Secretaría de Finanzas",
  license: "CC BY 4.0",
  url: "https://example.org/deuda.xlsx",
  file: "deuda_publica_30-06-2026.xlsx",
  sheets: { capital: "A.3.7", interest: "A.3.8" },
  published: { capital: 600, interest: 90 },
  rows: [
    { year: 2026, currency: "pesos", capital: 100, interest: 10 },
    { year: 2026, currency: "extranjera", capital: 50, interest: 5 },
    { year: 2027, currency: "pesos", capital: 120, interest: 20 },
    { year: 2027, currency: "pesos-cer", capital: 30, interest: 5 },
    { year: 2027, currency: "extranjera", capital: 100, interest: 20 },
    { year: 2028, yearTo: 2040, currency: "extranjera", capital: 200, interest: 30 },
  ],
  groups: [
    { key: "titulos", label: "Títulos públicos", parent: null },
    { key: "organismos", label: "Organismos internacionales", parent: null },
    { key: "fmi", label: "FMI", parent: "organismos" },
  ],
  groupRows: [
    { year: 2027, group: "titulos", capital: 200, interest: 35 },
    { year: 2027, group: "organismos", capital: 50, interest: 10 },
    { year: 2027, group: "fmi", capital: 40, interest: 8 },
  ],
});

function answers(part: Partial<DecisionAnswers>): DecisionAnswers {
  return { kind: {}, mark: { unspecified: 0.95 }, transform: { unspecified: 0.95 }, flow: { none: 0.99 }, count: {}, together: 0, event: { none: 0.95 }, series: {}, plan: "each", inputTokens: 0, ...part };
}
const shape: ShapeAnswers = { cuts: [], account: { none: 0.95 }, statistic: { none: 0.95 }, inputTokens: 0 };

describe("the maturity schedule of the debt", () => {
  it("adds the schedule for the words that name it, once", () => {
    for (const message of [
      "perfil de vencimientos de la deuda",
      "mostrame los vencimientos de deuda de los próximos años",
      "cuántos intereses vencen cada año",
      "calendario de pagos del Tesoro",
      // Were not read on 2026-12-20: "del" instead of "de", and a year right after the word.
      "vencimientos del tesoro de 2027",
      "vencimientos de 2027",
      "debt maturity profile",
      "how much debt falls due each year",
    ]) {
      const reply = assist(context, message);
      assert.deepEqual(added(reply.actions), [{ kind: "maturities" }], message);
      assert.ok(reply.understood, message);
    }
    const withIt = applyActions(blank, assist(context, "perfil de vencimientos").actions, (id) => index.has(id));
    assert.equal(withIt.widgets[0]?.kind, "maturities");
    const again = assist({ ...context, state: withIt }, "perfil de vencimientos");
    assert.equal(added(again.actions).length, 0);
    assert.match(again.text, /Ya está en el panel/);
  });

  it("reads out a year the request names from the schedule the page loaded, and only then", () => {
    const loaded = assist({ ...context, debt: profile }, "cuánto vence en 2027");
    assert.deepEqual(added(loaded.actions), [{ kind: "maturities" }]);
    // Capital and interest of the year, summed over the three currencies, with the date of the schedule.
    assert.match(loaded.text, /En 2027 vencen USD 250 millones de capital y USD 45 millones de intereses, según el perfil al 2026-06-30\./);
    // The first year is a part of a year, and the answer says from when.
    assert.match(assist({ ...context, debt: profile }, "qué vence en 2026").text, /solo lo que vence desde el 2026-07-01/);
    // A year inside the span the workbook does not break out is not invented.
    assert.match(assist({ ...context, debt: profile }, "cuánto vence en 2033").text, /no abre 2033 como un año aparte/);
    // Without the schedule the guide adds the widget and says no figure.
    assert.doesNotMatch(assist(context, "cuánto vence en 2027").text, /USD \d/);
    assert.equal(debtProfileTotals(profile).find((entry) => entry.year === 2027)?.total, 295);
  });

  it("names the figures of the quarterly workbook by the words people use for them", () => {
    const seriesOf = (message: string) => added(assist(context, message).actions).map((draft) => [draft.kind, draft.series]);
    for (const [message, id] of [
      ["deuda sobre PIB", "sfin.debtq.gdp-share"],
      ["Deuda bruta de la Administración Central como porcentaje del PIB", "sfin.debtq.gdp-share"],
      ["costo de la deuda", "sfin.debtq.avg-rate"],
      ["a qué tasa se endeuda el tesoro", "sfin.debtq.avg-rate"],
      ["tasa promedio de la deuda en pesos", "sfin.debtq.avg-rate-pesos"],
      ["tasa de la deuda en dólares", "sfin.debtq.avg-rate-dollars"],
      ["plazo promedio de la deuda", "sfin.debtq.avg-life"],
      ["deuda interna", "sfin.debtq.internal"],
      // The stock keeps its own words, with or without the workbook's series next to it.
      ["deuda en pesos ajustable por CER", "sfin.debt.pesos-cer"],
      ["deuda", "sfin.debt.gross"],
    ] as const) {
      assert.deepEqual(seriesOf(message), [["chart", [{ id }]]], message);
    }
    assert.deepEqual(seriesOf("vencimientos de los próximos doce meses"), [["chart", [{ id: "sfin.debtq.capital-12m" }, { id: "sfin.debtq.interest-12m" }]]]);
    // A share of another series is still an account.
    const share = added(assist(context, "exportaciones como porcentaje del PIB").actions)[0]?.series?.[0];
    assert.ok(share && "expr" in share && share.expr.includes("* 100"), JSON.stringify(share));
  });

  it("finds those figures by the idea when nobody uses their name, and keeps the model's lean from replacing them", () => {
    const seriesOf = (message: string, locale: "es" | "en" = "es") => added(assist({ ...context, locale }, message).actions).map((draft) => [draft.kind, draft.series]);
    for (const [message, id, locale] of [
      ["qué tasa de interés paga el Tesoro por su deuda en dólares", "sfin.debtq.avg-rate-dollars", "es"],
      ["en promedio, a qué plazo está tomada la deuda", "sfin.debtq.avg-life", "es"],
      ["deuda pública como proporción del producto", "sfin.debtq.gdp-share", "es"],
      ["public debt as a percentage of GDP", "sfin.debtq.gdp-share", "en"],
      ["qué parte de la deuda tienen los no residentes", "sfin.debtq.external", "es"],
    ] as const) {
      assert.deepEqual(seriesOf(message, locale), [["chart", [{ id }]]], message);
    }
    // A share of the GDP that no series publishes is still an account, in either language.
    const share = added(assist({ ...context, locale: "en" }, "exports as a percentage of GDP").actions)[0]?.series?.[0];
    assert.ok(share && "expr" in share && share.expr.includes("* 100"), JSON.stringify(share));
    // The model leans to the auctions, to the profile or to a cross: the figure the words name is drawn all the same.
    for (const [message, id, kind] of [
      ["a cuánto le sale en promedio la deuda al Tesoro", "sfin.debtq.avg-rate", "auctions"],
      ["cuántos años de plazo promedio tiene la deuda", "sfin.debtq.avg-life", "maturities"],
      ["deuda pública en relación al PIB", "sfin.debtq.gdp-share", "cross"],
    ] as const) {
      const read = assist(context, message, { steps: [message], answers: [answers({ kind: { [kind]: 0.9 }, series: { [id]: 0.9 } })], shapes: [shape] });
      assert.deepEqual(added(read.actions).map((draft) => [draft.kind, draft.series]), [["chart", [{ id }]]], message);
    }
    // Asked for by name, the profile is still the profile.
    const named = "perfil de vencimientos y plazo promedio de la deuda";
    assert.ok(added(assist(context, named, { steps: [named], answers: [answers({ kind: { maturities: 0.9 } })], shapes: [shape] }).actions).some((draft) => draft.kind === "maturities"));
  });

  it("gives the schedule for what is still to be paid, and a series for what already fell due", () => {
    for (const message of ["cronograma de amortizaciones de la deuda", "cuánto tiene que pagar el Tesoro cada año"]) {
      assert.deepEqual(added(assist(context, message).actions).map((draft) => draft.kind), ["maturities"], message);
    }
    assert.ok(added(assist(context, "capital de la deuda que venció el mes pasado").actions).every((draft) => draft.kind !== "maturities"));
    assert.deepEqual(added(assist(context, "variación mes a mes de la recaudación de IVA").actions).map((draft) => [draft.kind, draft.transform]), [["chart", "pct"]]);
  });

  it("leaves the auctions, the measures and the series of the debt to what they were", () => {
    assert.deepEqual(added(assist(context, "licitaciones del tesoro").actions).map((draft) => draft.kind), ["auctions"]);
    // The interest the debt accrues is a series of the monthly bulletin, and a payment schedule for imports is a dated measure.
    assert.deepEqual(added(assist(context, "mostrame los intereses que devenga la deuda").actions).map((draft) => draft.kind), ["chart"]);
    assert.deepEqual(added(assist(context, "importaciones después de que se eliminara el SIRA, el cronograma de pagos de importaciones").actions).map((draft) => draft.kind), ["event"]);
    const stock = added(assist(context, "deuda pública total").actions);
    assert.ok(stock.length > 0 && stock.every((draft) => draft.kind !== "maturities"));
  });

  it("takes the model's word for a schedule the words do not name, and takes it off by name", () => {
    const message = "qué tiene que pagar el Tesoro de acá a diez años";
    const read = assist(context, message, { steps: [message], answers: [answers({ kind: { maturities: 0.92 } })], shapes: [shape] });
    assert.deepEqual(added(read.actions), [{ kind: "maturities" }]);
    const withIt = applyActions(blank, read.actions, (id) => index.has(id));
    const off = assist({ ...context, state: withIt }, "sacá el perfil de vencimientos");
    assert.deepEqual(off.actions.map((action) => action.type), ["removeWidget"]);
  });
});
