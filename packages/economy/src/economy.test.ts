import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PUBLISHED_SERIES } from "./catalog.js";
import { fxShockOnPesoStock, purchasesOff, rebaseRealExchangeRate, reservesBridge } from "./derive.js";
import { allowRequest, guide } from "./guide.js";
import { parseBcraDetail, parseBcraFx, parseBondCsv, parseDatosGobAr, parseImfGrowth, parseWorldBankGrowth } from "./parse.js";
import { MemoryStore } from "./store.js";
import { EconomyInputError, parseSeriesIds, tokensMatch } from "./validate.js";

const VINTAGE = "2026-12-18";

async function seeded(): Promise<MemoryStore> {
  const store = new MemoryStore();
  await store.upsertSeries(PUBLISHED_SERIES);
  await store.upsertObservations([
    { seriesId: "bcra.monetarias.1", period: "2024-06-03", vintage: VINTAGE, value: 29134 },
    { seriesId: "bcra.monetarias.1", period: "2024-06-04", vintage: VINTAGE, value: 29289 },
    { seriesId: "bcra.monetarias.1", period: "2024-06-05", vintage: VINTAGE, value: 29368 },
    { seriesId: "bcra.monetarias.1", period: "2024-06-05", vintage: "2026-12-01", value: 29000 },
    { seriesId: "bcra.monetarias.74", period: "2024-06-05", vintage: VINTAGE, value: 29368 },
    { seriesId: "bcra.monetarias.75", period: "2024-06-05", vintage: VINTAGE, value: 29368 },
    { seriesId: "bcra.monetarias.76", period: "2024-06-05", vintage: VINTAGE, value: 0 },
    { seriesId: "bcra.monetarias.78", period: "2024-06-04", vintage: VINTAGE, value: 10 },
    { seriesId: "bcra.monetarias.78", period: "2024-06-05", vintage: VINTAGE, value: 48 },
    { seriesId: "bcra.monetarias.83", period: "2024-06-05", vintage: VINTAGE, value: 100 },
    { seriesId: "bcra.monetarias.158", period: "2024-06-05", vintage: VINTAGE, value: 20 },
    { seriesId: "bcra.monetarias.4", period: "2024-06-05", vintage: VINTAGE, value: 1200 },
    { seriesId: "bcra.monetarias.5", period: "2024-06-05", vintage: VINTAGE, value: 1100 },
    { seriesId: "sspm.116.4_TCRZE_2015_D_36_4", period: "2015-06-01", vintage: VINTAGE, value: 80 },
    { seriesId: "sspm.116.4_TCRZE_2015_D_36_4", period: "2015-06-02", vintage: VINTAGE, value: 120 },
    { seriesId: "sspm.116.4_TCRZE_2015_D_36_4", period: "2024-06-05", vintage: VINTAGE, value: 90 },
    { seriesId: "sspm.452.3_RESULTADO_RIO_0_M_18_54", period: "2024-06-01", vintage: VINTAGE, value: 1500 },
  ]);
  return store;
}

describe("parsers", () => {
  it("reads a BCRA detail payload", () => {
    const rows = parseBcraDetail(
      "bcra.monetarias.1",
      { results: [{ detalle: [{ fecha: "2024-01-08", valor: 23233 }, { fecha: "2024-01-07", valor: null }] }] },
      VINTAGE,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.value, 23233);
  });

  it("reads the USD reference quote", () => {
    const rows = parseBcraFx(
      { results: [{ fecha: "2024-01-05", detalle: [{ codigoMoneda: "USD", tipoCotizacion: 812.2 }] }] },
      VINTAGE,
    );
    assert.equal(rows[0]?.seriesId, "bcra.cambiarias.USD");
    assert.equal(rows[0]?.value, 812.2);
  });

  it("skips nulls from datos.gob.ar", () => {
    const rows = parseDatosGobAr("sspm.x", { data: [["2024-01-01", 1], ["2024-02-01", null]] }, VINTAGE);
    assert.equal(rows.length, 1);
  });

  it("keeps only ARG from the IMF payload", () => {
    const rows = parseImfGrowth({ values: { NGDP_RPCH: { SDN: { "1980": 2.5 }, ARG: { "1980": 0.7 } } } }, VINTAGE);
    assert.deepEqual(rows, [{ seriesId: "imf.NGDP_RPCH.ARG", period: "1980-01-01", vintage: VINTAGE, value: 0.7 }]);
  });

  it("reads the World Bank row list", () => {
    const rows = parseWorldBankGrowth([{}, [{ date: "2023", value: -1.6 }, { date: "2022", value: null }]], VINTAGE);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.value, -1.6);
  });

  it("parses bond yield columns and skips empty cells", () => {
    const csv = [
      "indice_tiempo,aa26_cotizacion,aa26_yield,aa26_ppv_en_anios",
      "2024-06-05,100,12.5,3",
      "2024-06-06,,13,",
    ].join("\n");
    const parsed = parseBondCsv(csv, VINTAGE, { maxTickers: 8 });
    const yields = parsed.observations.filter((row) => row.seriesId.endsWith(".yield"));
    assert.equal(yields.length, 2);
    assert.equal(parsed.series[0]?.license, "Creative Commons Attribution 4.0");
  });
});

describe("store", () => {
  it("is idempotent and keeps an older vintage", async () => {
    const store = await seeded();
    const again = await store.upsertObservations([
      { seriesId: "bcra.monetarias.1", period: "2024-06-05", vintage: VINTAGE, value: 29368 },
    ]);
    assert.equal(again.unchanged, 1);
    assert.equal(again.inserted, 0);
    const changed = await store.upsertObservations([
      { seriesId: "bcra.monetarias.1", period: "2024-06-05", vintage: VINTAGE, value: 30000 },
    ]);
    assert.equal(changed.updated, 1);
    const latest = await store.observations({ seriesIds: ["bcra.monetarias.1"], from: "2024-06-05", to: "2024-06-05" });
    assert.equal(latest.observations[0]?.value, 30000);
    const older = await store.observations({
      seriesIds: ["bcra.monetarias.1"],
      from: "2024-06-05",
      to: "2024-06-05",
      vintage: "2026-12-01",
    });
    assert.equal(older.observations[0]?.value, 29000);
  });
});

describe("definitions", () => {
  it("does not invent net reserves", async () => {
    const bridge = await reservesBridge(await seeded(), "2024-06-05");
    const remainder = bridge.find((step) => step.operation === "remainder");
    assert.equal(remainder?.value, 29368 - 100 - 20);
    assert.match(remainder?.note ?? "", /not net reserves/);
    const alternate = bridge.find((step) => step.id === "bcra.monetarias.74");
    assert.match(alternate?.note ?? "", /Same number as gross/);
    const names = bridge.map((step) => step.title).join(" ");
    assert.equal(/súper netas|definicion fmi/i.test(names), false);
  });

  it("rebases the real exchange rate without writing a new series", async () => {
    const store = await seeded();
    const before = await store.countSeries();
    const result = await rebaseRealExchangeRate(store, 2015);
    assert.equal(await store.countSeries(), before);
    const point = result.series[0]?.points.find((item) => item.period === "2024-06-05");
    assert.equal(point?.value, 90);
  });

  it("turns purchases off only by the published purchase flow", async () => {
    const result = await purchasesOff(await seeded(), "2024-06-03");
    const simulated = result.series[1]?.points.find((point) => point.period === "2024-06-05");
    assert.equal(simulated?.value, 29368 - 10 - 48);
  });

  it("needs an explicit peso stock for an exchange-rate shock", () => {
    const result = fxShockOnPesoStock(1_000_000, 1000, 10);
    assert.equal(result.series[0]?.points[0]?.value, 1000);
    assert.ok(Math.abs((result.series[0]?.points[1]?.value ?? 0) - 1_000_000 / 1100) < 1e-9);
    assert.throws(() => fxShockOnPesoStock(0, 1000, 10), EconomyInputError);
  });
});

describe("guide", () => {
  it("explains why net reserves have no number and does not write", async () => {
    const store = await seeded();
    const before = (await store.observations({ seriesIds: ["bcra.monetarias.1"] })).observations.length;
    const reply = await guide(store, "por qué las reservas netas dan distinto");
    const after = (await store.observations({ seriesIds: ["bcra.monetarias.1"] })).observations.length;
    assert.equal(before, after);
    assert.match(reply.text, /sin número/);
    assert.equal(reply.view.group, "reserves");
    assert.ok(reply.citations.some((item) => item.seriesId === "bcra.monetarias.1" && item.period === "2024-06-05"));
  });

  it("rebases when asked for a base year", async () => {
    const reply = await guide(await seeded(), "mostrame el tipo de cambio real con año base 2015");
    assert.equal(reply.view.baseYear, 2015);
    assert.equal(reply.simulation?.kind, "fx-rebase");
  });

  it("simulates a shock only with a stock and a rate", async () => {
    const reply = await guide(await seeded(), "si el tipo de cambio sube 10% con stock pesos 1000000 a 1000");
    assert.equal(reply.simulation?.kind, "fx-shock-debt");
  });
});

describe("limits", () => {
  it("rejects ids that are not safe to bind", () => {
    assert.throws(() => parseSeriesIds("bcra.monetarias.1; drop table"), EconomyInputError);
    assert.throws(() => parseSeriesIds(Array.from({ length: 13 }, (_, i) => `bcra.monetarias.${i}`).join(",")), EconomyInputError);
  });

  it("stops the 31st call inside the window", () => {
    let hits: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      const next = allowRequest(hits, 1_000 + i, 30, 10_000);
      assert.equal(next.ok, true);
      hits = next.hits;
    }
    assert.equal(allowRequest(hits, 2_000, 30, 10_000).ok, false);
  });

  it("compares tokens without matching a different length", () => {
    assert.equal(tokensMatch("abc", "abc"), true);
    assert.equal(tokensMatch("abc", "abd"), false);
    assert.equal(tokensMatch("abc", "abcd"), false);
  });
});
