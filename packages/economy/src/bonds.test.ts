import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { assist, type AssistantContext } from "./assistant.js";
import { isUnofficialSeries } from "./catalog.js";
import { BOND_TERMS, BOND_YIELD_SERIES, bondYield, cashFlows, settlementDay } from "./bonds.js";
import { SeriesIndex } from "./pack.js";

const AL30 = BOND_TERMS.find((item) => item.ticker === "AL30")!;
const GD30 = BOND_TERMS.find((item) => item.ticker === "GD30")!;

describe("bond cash flows", () => {
  it("follows the terms of the Secretaría de Finanzas for the 2030 bonds", () => {
    const flows = cashFlows(AL30);
    // Thirteen instalments: 4% on 2024-07-09, then 8% each 9 January and 9 July to 2030-07-09.
    assert.equal(flows.reduce((sum, flow) => sum + flow.principal, 0), 100);
    assert.equal(flows.filter((flow) => flow.principal > 0).length, 13);
    assert.deepEqual(flows.find((flow) => flow.principal > 0), { date: "2024-07-09", interest: 0.375, principal: 4 });
    // First coupon: 0.125% a year from 2020-09-04 to 2021-07-09, 305 days in 30/360.
    assert.equal(flows[0]?.date, "2021-07-09");
    assert.ok(Math.abs((flows[0]?.interest ?? 0) - (100 * 0.00125 * 305) / 360) < 1e-12);
    // From 2027-07-09 the rate is 1.75%, on what is left after the instalment of that day.
    const july2027 = flows.find((flow) => flow.date === "2028-01-09")!;
    assert.ok(Math.abs(july2027.interest - ((100 - 4 - 8 * 6) * 0.0175) / 2) < 1e-12);
    assert.equal(flows.at(-1)?.date, "2030-07-09");
    assert.deepEqual(cashFlows(GD30), flows);
  });

  it("reads back the yield a price was built with", () => {
    // A Friday close settles on Monday, and the payments are discounted from there.
    const day = "2025-03-14";
    const settles = "2025-03-17";
    assert.equal(settlementDay(day), settles);
    const rate = 0.12;
    const price = cashFlows(AL30)
      .filter((flow) => flow.date > settles)
      .reduce((sum, flow) => sum + (flow.interest + flow.principal) / (1 + rate) ** ((Date.parse(flow.date) - Date.parse(settles)) / 86_400_000 / 365), 0);
    assert.ok(Math.abs((bondYield(AL30, day, price) ?? 0) - 12) < 1e-6);
    // The session before a payment settles on the payment day, so that close is already without the payment. Read with
    // the payment still owed, the yield of 2026-07-08 jumped from 7.6% to 16.2% for one session and fell back.
    const before = bondYield(AL30, "2026-07-07", 64.4)!;
    const exDay = bondYield(AL30, "2026-07-08", 55.96)!;
    const after = bondYield(AL30, "2026-07-10", 56.11)!;
    assert.ok(Math.abs(exDay - before) < 0.5 && Math.abs(exDay - after) < 0.5, `${before} ${exDay} ${after}`);
    // A Friday close settles on Monday.
    assert.equal(bondYield(AL30, "2030-07-05", 50), null);
    // No yield after the last payment, or for a price that is not a price.
    assert.equal(bondYield(AL30, "2030-07-09", 50), null);
    assert.equal(bondYield(AL30, day, 0), null);
  });
});

describe("bond yields in the panel", () => {
  const index = new SeriesIndex(JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")));

  it("calculates a yield series from each dollar price the snapshot has, marked as calculated and not official", () => {
    for (const meta of BOND_YIELD_SERIES) {
      assert.ok(index.has(meta.id), meta.id);
      assert.equal(index.get(meta.id)?.unit, "% anual");
      assert.ok(isUnofficialSeries(index.get(meta.id)!));
      const last = index.column(meta.id)!;
      const value = last.values[last.values.length - 1]!;
      // A sovereign dollar bond of Argentina yields somewhere between a few percent and a default.
      assert.ok(value > 2 && value < 60, `${meta.id} ${value}`);
    }
  });

  it("is what the guide draws for a bond's yield, and the price stays the price", () => {
    const today = "2026-12-18";
    const context: AssistantContext = {
      index,
      state: { version: 1, range: { from: "2020-01-01", to: today }, compare: null, widgets: [] },
      locale: "es",
      today,
      extent: { from: "1992-01-01", to: today },
    };
    const drawn = (message: string, locale: AssistantContext["locale"] = "es") =>
      assist({ ...context, locale }, message).actions.flatMap((action) =>
        action.type === "addWidget" ? [(action.widget.series ?? []).map((item) => ("id" in item ? item.id : "op" in item ? `${item.a} ${item.op} ${item.b}` : item.expr))] : [],
      );
    assert.deepEqual(drawn("la TIR del AL30"), [["calc.tir.al30"]]);
    assert.deepEqual(drawn("la TIR del AL30 y del GD30"), [["calc.tir.al30", "calc.tir.gd30"]]);
    assert.deepEqual(drawn("AL30 yield", "en"), [["calc.tir.al30"]]);
    assert.deepEqual(drawn("the GD30 yield minus the AL30 yield", "en"), [["calc.tir.gd30 diff calc.tir.al30"]]);
    assert.deepEqual(drawn("la TIR del AL30 y el precio del GD30"), [["calc.tir.al30"], ["d912.gd30"]]);
    assert.deepEqual(drawn("el AL30 y el GD30"), [["d912.al30", "d912.gd30"]]);
    // The curve of the two bonds is their yields; "AL30/GD30" outside "curva" is still the quotient of their prices.
    for (const message of ["la curva AL30/GD30", "curva de rendimientos de los bonos", "la curva de bonos en dólares"]) {
      assert.deepEqual(drawn(message), [["calc.tir.al30", "calc.tir.gd30"]], message);
    }
    assert.deepEqual(drawn("sovereign dollar bond yield curve", "en"), [["calc.tir.al30", "calc.tir.gd30"]]);
    assert.deepEqual(drawn("el AL30/GD30"), [["d912.al30 ratio d912.gd30"]]);
    // The dollar price named next to a yield stays the price.
    assert.deepEqual(drawn("la TIR del AL30 y el AL30 en dólares"), [["calc.tir.al30"], ["d912.al30d"]]);
    // The reply says the panel calculates the yield, and not that a private site relays it.
    const said = assist(context, "la TIR del AL30").text;
    assert.match(said, /Lo calcula este panel con el cierre en dólares/);
    assert.doesNotMatch(said, /Lo releva un sitio privado/);
    assert.match(assist({ ...context, locale: "en" }, "AL30 yield").text, /This panel calculates it from the dollar close/);
  });
});
