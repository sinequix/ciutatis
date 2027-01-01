import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { backfill } from "./backfill.js";
import { PUBLISHED_SERIES, UNOFFICIAL_SOURCE_ID, isUnofficialSeries } from "./catalog.js";
import { fxShockOnPesoStock, purchaseVersusStock, purchasesOff, rebaseRealExchangeRate, reservesBridge } from "./derive.js";
import { allowRequest, guide } from "./guide.js";
import { parseArgentinaDatos, parseBcraDetail, parseBcraFx, parseBondCsv, parseDatosGobAr, parseImfGrowth, parseWorldBankGrowth, parseWorldBankMonthly } from "./parse.js";
import { MemoryStore } from "./store.js";
import { EconomyInputError, isSeriesId, parseSeriesIds, todayInArgentina, tokensMatch } from "./validate.js";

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

  it("reads the months of a World Bank monthly indicator and skips its annual rows", () => {
    const rows = parseWorldBankMonthly(
      "wbgem.DSTKMKTXD.ARG",
      [{}, [{ date: "2026M08", value: 129194.9 }, { date: "2026M07", value: null }, { date: "2026", value: 127634.8 }, { date: "2026M13", value: 1 }, { date: "2026Q2", value: 2 }]],
      VINTAGE,
    );
    assert.deepEqual(rows, [{ seriesId: "wbgem.DSTKMKTXD.ARG", period: "2026-08-01", vintage: VINTAGE, value: 129194.9 }]);
  });

  it("stores the selling price of a relayed dollar quote and the level of a relayed index", () => {
    const quotes = parseArgentinaDatos(
      "ad.dolar.blue",
      [
        { casa: "blue", compra: 1210, venta: 1230, fecha: "2024-06-05" },
        { casa: "blue", compra: 1190, venta: 1200, fecha: "2024-06-04" },
        { casa: "blue", compra: 1195, venta: 1215, fecha: "2024-06-04" },
        { casa: "blue", compra: 1180, venta: null, fecha: "2024-06-03" },
        { casa: "blue", compra: 0, venta: 0, fecha: "2024-06-02" },
        { casa: "blue", compra: 1, venta: 2, fecha: "ayer" },
      ],
      VINTAGE,
    );
    assert.deepEqual(quotes, [
      { seriesId: "ad.dolar.blue", period: "2024-06-04", vintage: VINTAGE, value: 1215 },
      { seriesId: "ad.dolar.blue", period: "2024-06-05", vintage: VINTAGE, value: 1230 },
    ]);
    assert.deepEqual(parseArgentinaDatos("ad.riesgo-pais", [{ valor: 937, fecha: "1999-01-22" }], VINTAGE), [
      { seriesId: "ad.riesgo-pais", period: "1999-01-22", vintage: VINTAGE, value: 937 },
    ]);
    assert.deepEqual(parseArgentinaDatos("ad.riesgo-pais", { error: "no" }, VINTAGE), []);
  });

  it("reads only the sources it is asked for and cuts a relayed history at the first day asked", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input);
      urls.push(url);
      const body = url.endsWith("riesgo-pais")
        ? [{ valor: 937, fecha: "1999-01-22" }, { valor: 1900, fecha: "2024-01-02" }]
        : [{ compra: 990, venta: 1000, fecha: "2024-01-02" }, { compra: 995, venta: 1005, fecha: "2024-01-09" }];
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;
    const snapshot = await backfill(new MemoryStore(), {
      from: "2003-01-01",
      to: "2024-01-03",
      vintage: "2024-01-03",
      fetchImpl,
      only: [UNOFFICIAL_SOURCE_ID],
    });
    assert.deepEqual(urls, [
      "https://api.argentinadatos.com/v1/cotizaciones/dolares/blue",
      "https://api.argentinadatos.com/v1/cotizaciones/dolares/bolsa",
      "https://api.argentinadatos.com/v1/cotizaciones/dolares/contadoconliqui",
      "https://api.argentinadatos.com/v1/cotizaciones/dolares/oficial",
      "https://api.argentinadatos.com/v1/cotizaciones/dolares/tarjeta",
      "https://api.argentinadatos.com/v1/cotizaciones/dolares/cripto",
      "https://api.argentinadatos.com/v1/finanzas/indices/riesgo-pais",
    ]);
    assert.deepEqual(snapshot.runs, [{ sourceId: UNOFFICIAL_SOURCE_ID, ok: true, detail: "fetched", rows: 7 }]);
    assert.deepEqual(snapshot.observations.map((row) => `${row.seriesId} ${row.period} ${row.value}`), [
      "ad.dolar.blue 2024-01-02 1000",
      "ad.dolar.mep 2024-01-02 1000",
      "ad.dolar.ccl 2024-01-02 1000",
      "ad.dolar.oficial 2024-01-02 1000",
      "ad.dolar.tarjeta 2024-01-02 1000",
      "ad.dolar.cripto 2024-01-02 1000",
      "ad.riesgo-pais 2024-01-02 1900",
    ]);
    assert.ok(snapshot.series.every(isUnofficialSeries));
    assert.ok(snapshot.series.every((item) => /no oficial/.test(item.publisher) && /argentinadatos\.com/.test(item.license)));
  });

  it("asks the BCRA for quotes up to the day in Argentina, not the day in UTC", async () => {
    assert.equal(todayInArgentina(new Date("2027-01-01T02:59:59Z")), "2026-12-31");
    assert.equal(todayInArgentina(new Date("2027-01-01T03:00:00Z")), "2027-01-01");

    // The BCRA answers 400 to a `fechaHasta` after its own today, and UTC runs three hours ahead of Argentina.
    const run = async (now: string, from: string) => {
      const today = todayInArgentina(new Date(now));
      const asked: string[] = [];
      const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
        const query = String(input).split("?")[1] ?? "";
        asked.push(query);
        const since = /fechaDesde=([\d-]+)/.exec(query)?.[1] ?? "";
        const until = /fechaHasta=([\d-]+)/.exec(query)?.[1] ?? "";
        if (until > today || since > until) {
          return new Response(JSON.stringify({ status: 400, errorMessages: ["Parámetro erróneo: La fecha no puede ser mayor al día actual."] }), { status: 400 });
        }
        return new Response(JSON.stringify({ results: [{ fecha: "2026-12-30", detalle: [{ codigoMoneda: "USD", tipoCotizacion: 1450 }] }] }), { status: 200 });
      }) as typeof fetch;
      const snapshot = await backfill(new MemoryStore(), {
        from,
        to: "2027-01-01",
        vintage: "2027-01-01",
        now: new Date(now),
        fetchImpl,
        only: ["bcra-cambiarias"],
      });
      return { run: snapshot.runs[0], asked };
    };

    // 00:42 UTC on 1 January is 21:42 on 31 December in Argentina.
    const evening = await run("2027-01-01T00:42:00Z", "2026-12-30");
    assert.deepEqual(evening.run, { sourceId: "bcra-cambiarias", ok: true, detail: "fetched", rows: 1 });
    assert.deepEqual(evening.asked, ["fechaDesde=2026-12-30&fechaHasta=2026-12-31&limit=1000"]);

    // At noon UTC both days agree, so the day asked is the one the run was given.
    const noon = await run("2027-01-01T12:00:00Z", "2026-12-30");
    assert.equal(noon.run?.ok, true);
    assert.deepEqual(noon.asked, ["fechaDesde=2026-12-30&fechaHasta=2027-01-01&limit=1000"]);

    // A window that ends on the day in Argentina is the last one: no window starts after it.
    const exact = await run("2027-01-01T00:42:00Z", "2025-12-31");
    assert.equal(exact.run?.ok, true);
    assert.deepEqual(exact.asked, ["fechaDesde=2025-12-31&fechaHasta=2026-12-31&limit=1000"]);
  });

  it("fails a paged series whose full pages do not move forward, and says so in the run", async () => {
    // Every answer is one full page that ends on the same day, as if the API ignored start_date.
    const page = JSON.stringify({
      data: Array.from({ length: 5000 }, (_, row) => [`2003-01-${String((row % 28) + 1).padStart(2, "0")}`, row]),
    });
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response(page, { status: 200 });
    }) as typeof fetch;
    const snapshot = await backfill(new MemoryStore(), {
      from: "2003-01-01",
      to: "2026-12-18",
      vintage: "2026-12-18",
      fetchImpl,
      only: ["datosgobar-series"],
    });
    const paged = PUBLISHED_SERIES.filter((item) => item.sourceId === "datosgobar-series");
    // Two pages each: the second one shows that the date did not advance.
    assert.equal(calls, paged.length * 2);
    assert.equal(snapshot.runs.length, 1);
    assert.equal(snapshot.runs[0]?.ok, false);
    assert.match(snapshot.runs[0]?.detail ?? "", /^partial\. .*a full page ends at 2003-01-\d\d, before its start date/);
    assert.equal(snapshot.series.length, 0);
    assert.equal(snapshot.observations.length, 0);
  });

  it("lists the series of a source in catalog order, whichever answer arrives first", async () => {
    // Series are read a few at a time. The first one asked answers last here, as a slow source does.
    const paged = PUBLISHED_SERIES.filter((item) => item.sourceId === "datosgobar-series");
    const slow = encodeURIComponent(paged[0]?.sourceKey ?? "");
    const answered: string[] = [];
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      const key = /ids=([^&]*)/.exec(String(input))?.[1] ?? "";
      if (key === slow) await new Promise((resolve) => setTimeout(resolve, 40));
      answered.push(key);
      return new Response(JSON.stringify({ data: [["2024-01-02", 1]] }), { status: 200 });
    }) as typeof fetch;
    const snapshot = await backfill(new MemoryStore(), {
      from: "2003-01-01",
      to: "2024-01-03",
      vintage: "2024-01-03",
      fetchImpl,
      only: ["datosgobar-series"],
    });
    assert.equal(snapshot.runs[0]?.ok, true);
    // The test proves nothing unless the first series asked did answer after another one.
    assert.ok(paged.length > 1);
    assert.ok(answered.indexOf(slow) > 0, "the slow series must answer after another one");
    assert.deepEqual(
      snapshot.series.map((item) => item.id),
      paged.map((item) => item.id),
    );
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
    const repeatedVintage = await store.upsertObservations([
      { seriesId: "bcra.monetarias.1", period: "2024-06-05", vintage: "2026-12-19", value: 30000 },
    ]);
    assert.equal(repeatedVintage.unchanged, 1);
    assert.equal(repeatedVintage.inserted, 0);
    const notStored = await store.observations({
      seriesIds: ["bcra.monetarias.1"],
      from: "2024-06-05",
      to: "2024-06-05",
      vintage: "2026-12-19",
    });
    assert.equal(notStored.observations.length, 0);
  });

  it("accepts every published id and every snapshot id", () => {
    const snapshot = JSON.parse(
      readFileSync(new URL("../snapshots/phase1.json", import.meta.url), "utf8"),
    ) as { series: Array<{ id: string }>; observations: Array<{ seriesId: string }> };
    const ids = new Set<string>([
      ...PUBLISHED_SERIES.map((series) => series.id),
      ...snapshot.series.map((series) => series.id),
      ...snapshot.observations.map((row) => row.seriesId),
    ]);
    assert.ok(ids.has("bcra.cambiarias.USD"));
    assert.ok(ids.has("imf.NGDP_RPCH.ARG"));
    assert.ok(ids.has("wb.NY.GDP.MKTP.KD.ZG.ARG"));
    for (const id of ids) {
      assert.equal(isSeriesId(id), true, id);
      assert.doesNotThrow(() => parseSeriesIds(id));
    }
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

  it("leaves the opening day's purchase inside the stock", async () => {
    const result = await purchaseVersusStock(await seeded(), "2024-06-04", "2024-06-05");
    const purchase = result.flows.find((flow) => flow.id === "bcra.monetarias.78");
    assert.equal(purchase?.sum, 48);
    assert.equal(result.stockChange, 29368 - 29289);
    await assert.rejects(
      async () => purchaseVersusStock(await seeded(), "2024-06-05", "2024-06-03"),
      EconomyInputError,
    );
  });

  it("refuses a truncated observation page", async () => {
    const store = await seeded();
    const original = store.observations.bind(store);
    store.observations = async (query) => {
      const page = await original(query);
      return { ...page, truncated: true };
    };
    await assert.rejects(() => reservesBridge(store, "2024-06-05"), EconomyInputError);
    await assert.rejects(() => guide(store, "por qué las reservas netas"), EconomyInputError);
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

  it("writes the notes of a simulation in Spanish, with Argentine numbers", () => {
    const result = fxShockOnPesoStock(1_000_000, 1622.9, 12.5);
    assert.match(result.formula, /^USD = stock en pesos \/ tipo de cambio\./);
    assert.equal(result.notes[0], "Tipo de cambio publicado 1.622,9. Shock 12,5%. Tipo de cambio con shock 1.825,76.");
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

  it("says the unofficial series have no number in a store loaded without that source", async () => {
    const reply = await guide(await seeded(), "explicame el dólar", { group: "fx", seriesIds: [] });
    assert.match(reply.text, /Dólar blue: sin número\. Ningún organismo público lo publica/);
    assert.match(reply.text, /Riesgo país: sin número\. Ningún organismo público lo publica/);
    assert.match(reply.text, /Dólar futuro: sin número\. No open futures API/);
    assert.ok(!reply.citations.some((item) => item.seriesId.startsWith("ad.")));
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

  it("does not match reserve or rate words inside other words", async () => {
    const store = await seeded();
    const kept = await guide(store, "planeta interna", { group: "activity", seriesIds: ["imf.NGDP_RPCH.ARG"] });
    assert.equal(kept.view.group, "activity");
    const noRate = await guide(store, "si el tipo de cambio sube 10% con stock pesos 1000000 para 1000");
    assert.equal(noRate.simulation, null);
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
