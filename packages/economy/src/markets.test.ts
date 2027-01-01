import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { backfill } from "./backfill.js";
import {
  BCB_SOURCE_ID,
  BYMA_HISTORY_DAYS,
  BYMA_SOURCE_ID,
  MERVAL_SPLICE_BASE,
  MERVAL_SPLICE_ID,
  MERVAL_SPLICE_SOURCE_ID,
  RESTRICTED_SERIES,
  isRestrictedSeries,
  seriesById,
  ECB_SOURCE_ID,
  FED_H10_SOURCE_ID,
  NYFED_SOURCE_ID,
  PANEL_INDEX_ID,
  PANEL_INDEX_SOURCE_ID,
  PUBLISHED_SERIES,
  SOURCES,
  TREASURY_COLUMNS,
  TREASURY_SOURCE_ID,
  isUnofficialSeries,
} from "./catalog.js";
import { brazilDate, dayWindows, panelIndex, parseBcbSgs, parseBymaHistory, parseEcbCsv, parseFedH10, parseFredCsv, parseNyFedRates, parseTreasuryCsv, spliceIndex, usDate } from "./markets.js";
import { carrySeries, withoutSeries } from "./pack.js";
import { MemoryStore } from "./store.js";
import type { Observation, PackedSnapshot } from "./types.js";

const VINTAGE = "2026-12-19";

describe("US Treasury par yields", () => {
  const csv = [
    'Date,"1 Mo","1.5 Month","2 Mo","3 Mo","4 Mo","6 Mo","1 Yr","2 Yr","3 Yr","5 Yr","7 Yr","10 Yr","20 Yr","30 Yr"',
    "12/18/2026,4.31,4.35,4.44,4.42,4.52,4.61,4.74,4.81,4.82,4.82,4.88,4.98,5.41,5.37",
    "12/17/2026,4.31,4.34,4.44,4.40,4.52,4.60,4.73,,4.81,4.82,4.89,4.99,5.41,5.38",
    "12/16/2026,4.30,4.34,4.40,4.39,4.50,4.58,4.69,4.71,4.70,4.73,4.80,4.90,5.33,5.30",
  ].join("\n");

  it("reads rows newest first, sorts them oldest first and skips an empty cell", () => {
    const rows = parseTreasuryCsv(csv, TREASURY_COLUMNS, VINTAGE);
    assert.deepEqual(
      rows.map((row) => `${row.seriesId} ${row.period} ${row.value}`),
      [
        "ust.10y 2026-12-16 4.9",
        "ust.2y 2026-12-16 4.71",
        "ust.10y 2026-12-17 4.99",
        "ust.10y 2026-12-18 4.98",
        "ust.2y 2026-12-18 4.81",
      ],
    );
  });

  it("reads an older file that has no 1 Mo column, and refuses a file with no Date column", () => {
    const old = 'Date,"3 Mo","6 Mo","1 Yr","2 Yr","3 Yr","5 Yr","7 Yr","10 Yr","30 Yr"\n12/31/1990,6.63,6.73,6.82,7.15,7.40,7.68,8.00,8.08,8.26';
    assert.deepEqual(
      parseTreasuryCsv(old, TREASURY_COLUMNS, VINTAGE).map((row) => `${row.seriesId} ${row.period} ${row.value}`),
      ["ust.10y 1990-12-31 8.08", "ust.2y 1990-12-31 7.15"],
    );
    assert.throws(() => parseTreasuryCsv("<html>blocked</html>", TREASURY_COLUMNS, VINTAGE), /no Date column/);
  });
});

describe("New York Fed reference rates", () => {
  const body = {
    refRates: [
      { effectiveDate: "2026-12-17", type: "SOFR", percentRate: 4.17, percentPercentile1: 4.13, volumeInBillions: 3257, revisionIndicator: "" },
      { effectiveDate: "2026-12-16", type: "SOFR", percentRate: 4.18, volumeInBillions: 3297, revisionIndicator: "" },
      { effectiveDate: "2026-12-15", type: "SOFR", percentRate: null },
    ],
  };

  it("reads effectiveDate and percentRate, oldest first", () => {
    assert.deepEqual(parseNyFedRates("nyfed.sofr", body, VINTAGE), [
      { seriesId: "nyfed.sofr", period: "2026-12-16", vintage: VINTAGE, value: 4.18 },
      { seriesId: "nyfed.sofr", period: "2026-12-17", vintage: VINTAGE, value: 4.17 },
    ]);
    assert.deepEqual(parseNyFedRates("nyfed.sofr", { refRates: [] }, VINTAGE), []);
    assert.throws(() => parseNyFedRates("nyfed.sofr", { error: "bad" }, VINTAGE), /no refRates/);
  });
});

describe("Federal Reserve H.10", () => {
  const csv = [
    '"Series Description","Broad Dollar Index -- Nominal, Daily","Major Dollar Index -- Nominal, Daily","OITP Dollar Index -- Nominal, Daily"',
    '"Unit:","Number","Number","Number"',
    '"Multiplier:","1","1","1"',
    '"Currency:","NA","NA","NA"',
    '"Unique Identifier: ","H10/H10/JRXWTFB_N.B","H10/H10/JRXWTFN_N.B","H10/H10/JRXWTFO_N.B"',
    '"Time Period","JRXWTFB_N.B","JRXWTFN_N.B","JRXWTFO_N.B"',
    "2026-12-03,124.6154,117.7387,133.3789",
    "2026-12-04,ND,117.4684,133.6213",
    "2026-12-07,124.5827,117.4530,133.6245",
  ].join("\n");

  it("finds the column by its series id and skips ND", () => {
    assert.deepEqual(parseFedH10(csv, "fed.usd-broad", "JRXWTFB_N.B", VINTAGE), [
      { seriesId: "fed.usd-broad", period: "2026-12-03", vintage: VINTAGE, value: 124.6154 },
      { seriesId: "fed.usd-broad", period: "2026-12-07", vintage: VINTAGE, value: 124.5827 },
    ]);
    // The same file read for another column proves that no position is assumed.
    assert.equal(parseFedH10(csv, "x", "JRXWTFO_N.B", VINTAGE)[0]?.value, 133.3789);
    assert.throws(() => parseFedH10(csv, "x", "JRXWTFZ_N.B", VINTAGE), /no column JRXWTFZ_N.B/);
  });
});

describe("FRED graph download", () => {
  it("reads observation_date and the series column by name, and skips a day with no value", () => {
    const csv = ["observation_date,DTWEXBGS", "2026-12-03,124.6154", "2026-12-04,.", "2026-12-07,", "2026-12-08,124.5827"].join("\n");
    assert.deepEqual(parseFredCsv(csv, "fed.usd-broad", "DTWEXBGS", VINTAGE), [
      { seriesId: "fed.usd-broad", period: "2026-12-03", vintage: VINTAGE, value: 124.6154 },
      { seriesId: "fed.usd-broad", period: "2026-12-08", vintage: VINTAGE, value: 124.5827 },
    ]);
    // An HTML error page, or a file for another series, is refused and not read as empty.
    assert.throws(() => parseFredCsv("<html>Not found</html>", "x", "DTWEXBGS", VINTAGE), /no observation_date and DTWEXBGS/);
    assert.throws(() => parseFredCsv("observation_date,DEXUSEU\n2026-12-03,1.1", "x", "DTWEXBGS", VINTAGE), /DTWEXBGS/);
  });
});

describe("ECB euro reference rate", () => {
  it("reads TIME_PERIOD and OBS_VALUE by name and skips an empty value", () => {
    const csv = [
      "KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE,OBS_STATUS,TITLE",
      'EXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-12-10,1.0855,A,"US dollar/Euro ECB reference exchange rate"',
      "EXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-12-11,1.082,A,x",
      "EXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-12-12,,A,x",
    ].join("\r\n");
    assert.deepEqual(parseEcbCsv(csv, "ecb.eurusd", VINTAGE).map((row) => `${row.period} ${row.value}`), ["2026-12-10 1.0855", "2026-12-11 1.082"]);
    assert.throws(() => parseEcbCsv("a,b\n1,2", "ecb.eurusd", VINTAGE), /TIME_PERIOD/);
  });
});

describe("Banco Central do Brasil SGS", () => {
  it("reads dd/mm/yyyy dates and text values, and drops rows dated after the last day asked", () => {
    const rows = parseBcbSgs(
      "bcb.selic",
      [
        { data: "17/12/2026", valor: "13.75" },
        { data: "19/12/2026", valor: "13.75" },
        { data: "20/12/2026", valor: "13.50" },
        { data: "31/01/2027", valor: "13.50" },
        { data: "18/12/2026", valor: "" },
      ],
      VINTAGE,
      "2026-12-19",
    );
    assert.deepEqual(rows.map((row) => `${row.period} ${row.value}`), ["2026-12-17 13.75", "2026-12-19 13.75"]);
  });

  it("fails on the refusal the API gives for a window over ten years", () => {
    assert.throws(
      () => parseBcbSgs("bcb.brlusd", { error: "O sistema aceita uma janela de consulta de, no máximo, 10 anos em séries de periodicidade diária" }, VINTAGE, "2026-12-19"),
      /10 anos/,
    );
  });

  it("splits a long range into windows under ten years with no gap and no overlap", () => {
    const windows = dayWindows("1994-07-01", "2026-12-19", 9 * 365);
    assert.equal(windows[0]?.from, "1994-07-01");
    assert.equal(windows.at(-1)?.to, "2026-12-19");
    assert.equal(windows.length, 4);
    for (const [index, window] of windows.entries()) {
      const days = (Date.parse(`${window.to}T00:00:00Z`) - Date.parse(`${window.from}T00:00:00Z`)) / 86_400_000 + 1;
      assert.ok(days <= 9 * 365 && days >= 1, `${window.from}..${window.to}`);
      if (index > 0) {
        const previous = Date.parse(`${windows[index - 1]!.to}T00:00:00Z`);
        assert.equal(Date.parse(`${window.from}T00:00:00Z`) - previous, 86_400_000);
      }
    }
    assert.deepEqual(dayWindows("2026-12-19", "2026-12-19", 3285), [{ from: "2026-12-19", to: "2026-12-19" }]);
    assert.deepEqual(dayWindows("2026-12-20", "2026-12-19", 3285), []);
    assert.equal(brazilDate("2026-12-09"), "09/12/2026");
    assert.equal(usDate("2026-12-09"), "12/09/2026");
  });
});

function closes(rows: Record<string, Record<string, number>>): Observation[] {
  return Object.entries(rows).flatMap(([seriesId, days]) =>
    Object.entries(days).map(([period, value]) => ({ seriesId, period, vintage: VINTAGE, value })),
  );
}

describe("calculated panel index", () => {
  const six = ["a", "b", "c", "d", "e"].map((id) => `d912.${id}`);
  const flat = (prices: number[]) => Object.fromEntries(["2026-01-05", "2026-01-06", "2026-01-07", "2026-01-08"].map((day, index) => [day, prices[index]!]));

  it("starts at 100 on the first day with five stocks and moves by the average return", () => {
    const rows = closes({
      [six[0]!]: flat([10, 11, 11, 11]),
      [six[1]!]: flat([10, 9, 9, 9]),
      [six[2]!]: flat([10, 10, 10, 11]),
      [six[3]!]: flat([10, 10, 10, 10]),
      [six[4]!]: flat([10, 10, 10, 10]),
    });
    const index = panelIndex(PANEL_INDEX_ID, rows, VINTAGE);
    assert.deepEqual(index.map((row) => `${row.period} ${row.value}`), ["2026-01-05 100", "2026-01-06 100", "2026-01-07 100", "2026-01-08 102"]);
  });

  it("does not jump when a stock enters in the middle of the series", () => {
    const rows = closes({
      [six[0]!]: flat([10, 10, 10, 10]),
      [six[1]!]: flat([10, 10, 10, 10]),
      [six[2]!]: flat([10, 10, 10, 10]),
      [six[3]!]: flat([10, 10, 10, 10]),
      [six[4]!]: flat([10, 10, 10, 10]),
      // Enters on the third day at a price ten times the others: its first day adds no return.
      "d912.new": { "2026-01-07": 100, "2026-01-08": 100 },
    });
    const index = panelIndex(PANEL_INDEX_ID, rows, VINTAGE);
    assert.deepEqual(index.map((row) => row.value), [100, 100, 100, 100]);
  });

  it("waits for five stocks and skips a day with fewer than two returns", () => {
    const four = closes({
      [six[0]!]: { "2026-01-05": 10, "2026-01-06": 11 },
      [six[1]!]: { "2026-01-05": 10, "2026-01-06": 11 },
      [six[2]!]: { "2026-01-05": 10, "2026-01-06": 11 },
      [six[3]!]: { "2026-01-05": 10, "2026-01-06": 11 },
    });
    assert.deepEqual(panelIndex(PANEL_INDEX_ID, four, VINTAGE), []);
    // Five stocks close on both days, but only one of them closed on the first day.
    const switched = closes({
      [six[0]!]: { "2026-01-05": 10, "2026-01-06": 12, "2026-01-07": 12 },
      [six[1]!]: { "2026-01-05": 10, "2026-01-06": 12, "2026-01-07": 12 },
      [six[2]!]: { "2026-01-05": 10, "2026-01-06": 12, "2026-01-07": 12 },
      [six[3]!]: { "2026-01-05": 10, "2026-01-06": 12, "2026-01-07": 12 },
      [six[4]!]: { "2026-01-05": 10, "2026-01-06": 12, "2026-01-07": 12 },
      "d912.x": { "2026-01-06": 5, "2026-01-07": 5 },
    });
    assert.deepEqual(panelIndex(PANEL_INDEX_ID, switched, VINTAGE).map((row) => `${row.period} ${row.value}`), ["2026-01-05 100", "2026-01-06 120", "2026-01-07 120"]);
    const lone = closes({
      [six[0]!]: { "2026-01-05": 10, "2026-01-06": 12 },
      [six[1]!]: { "2026-01-05": 10 },
      [six[2]!]: { "2026-01-05": 10 },
      [six[3]!]: { "2026-01-05": 10 },
      [six[4]!]: { "2026-01-05": 10 },
      "d912.x": { "2026-01-06": 5 },
      "d912.y": { "2026-01-06": 5 },
      "d912.z": { "2026-01-06": 5 },
      "d912.w": { "2026-01-06": 5 },
    });
    // On the second day five stocks close but only one has a previous close: the day is skipped.
    assert.deepEqual(panelIndex(PANEL_INDEX_ID, lone, VINTAGE).map((row) => row.period), ["2026-01-05"]);
  });
});

describe("catalog entries", () => {
  it("lists the ten series in the markets group, each with a source line and its terms", () => {
    const ids = ["ust.2y", "ust.10y", "nyfed.effr", "nyfed.sofr", "fed.usd-broad", "ecb.eurusd", "bcb.brlusd", "bcb.selic", PANEL_INDEX_ID];
    for (const id of ids) {
      const item = PUBLISHED_SERIES.find((series) => series.id === id);
      assert.ok(item, id);
      assert.equal(item.group, "markets", id);
      assert.ok(item.license.length > 0 && item.termsUrl.startsWith("https://") && item.datasetUrl.startsWith("https://"), id);
      assert.ok(SOURCES.some((source) => source.id === item.sourceId), id);
    }
    const panel = PUBLISHED_SERIES.find((series) => series.id === PANEL_INDEX_ID)!;
    assert.equal(isUnofficialSeries(panel), true);
    assert.equal(panel.role, "reconstruction");
    assert.match(panel.publisher, /no oficial/);
    assert.match(panel.methodology, /not the S&P Merval/);
    for (const id of ids.filter((item) => item !== PANEL_INDEX_ID)) {
      assert.equal(isUnofficialSeries(PUBLISHED_SERIES.find((series) => series.id === id)!), false, id);
    }
  });
});

describe("backfill of the market sources", () => {
  const stockIds = PUBLISHED_SERIES.filter((item) => item.sourceId === "data912" && item.sourceKey.startsWith("stocks/"));

  it("reads each year of the Treasury once for both series, and windows the BCB and the rate searches", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      const url = String(input);
      urls.push(url);
      if (url.includes("daily-treasury-rates.csv/2025/")) return new Response('Date,"2 Yr","10 Yr"\n01/03/2025,4.28,4.57\n01/02/2025,4.25,,\n', { status: 200 });
      if (url.includes("daily-treasury-rates.csv/2026/")) return new Response('Date,"2 Yr","10 Yr"\n01/02/2026,3.50,4.10\n', { status: 200 });
      if (url.includes("newyorkfed")) return new Response(JSON.stringify({ refRates: [{ effectiveDate: "2025-06-02", percentRate: 4.3 }] }), { status: 200 });
      if (url.includes("fred.stlouisfed.org/graph/fredgraph.csv?id=DTWEXBGS&cosd=2025-01-01&coed=2026-06-15")) {
        return new Response("observation_date,DTWEXBGS\n2025-06-02,.\n2025-06-03,120.5\n", { status: 200 });
      }
      if (url.includes("ecb.europa")) return new Response("TIME_PERIOD,OBS_VALUE\n2025-06-03,1.14\n", { status: 200 });
      if (url.includes("sgs.432")) return new Response(JSON.stringify([{ data: "03/06/2025", valor: "14.75" }, { data: "30/06/2026", valor: "14.50" }]), { status: 200 });
      if (url.includes("api.bcb.gov.br")) return new Response(JSON.stringify([{ data: "03/06/2025", valor: "5.5" }]), { status: 200 });
      return new Response("[]", { status: 404 });
    }) as typeof fetch;
    const snapshot = await backfill(new MemoryStore(), {
      from: "2025-01-01",
      to: "2026-06-15",
      vintage: VINTAGE,
      fetchImpl,
      only: [TREASURY_SOURCE_ID, NYFED_SOURCE_ID, FED_H10_SOURCE_ID, ECB_SOURCE_ID, BCB_SOURCE_ID],
    });
    assert.ok(snapshot.runs.every((run) => run.ok), JSON.stringify(snapshot.runs));
    const treasury = urls.filter((url) => url.includes("daily-treasury-rates"));
    assert.equal(treasury.length, 2);
    assert.ok(treasury[0]?.includes("/2025/all?type=daily_treasury_yield_curve&field_tdr_date_value=2025&page&_format=csv"));
    const value = (id: string, period: string) => snapshot.observations.find((row) => row.seriesId === id && row.period === period)?.value;
    assert.equal(value("ust.2y", "2025-01-03"), 4.28);
    assert.equal(value("ust.10y", "2025-01-02"), undefined);
    assert.equal(value("ust.10y", "2026-01-02"), 4.1);
    assert.equal(value("fed.usd-broad", "2025-06-03"), 120.5);
    assert.equal(value("fed.usd-broad", "2025-06-02"), undefined);
    assert.equal(value("ecb.eurusd", "2025-06-03"), 1.14);
    assert.equal(value("bcb.selic", "2025-06-03"), 14.75);
    // The mocked Selic answer carries a row dated 2026-06-30, after `to`: it is cut.
    assert.equal(value("bcb.selic", "2026-06-30"), undefined);
    assert.ok(urls.some((url) => url.includes("sgs.1/dados?formato=json&dataInicial=01/01/2025&dataFinal=15/06/2026")));
    // The IPCA (433) is not carried: the BCB catalog lists no licence for it.
    assert.ok(!urls.some((url) => url.includes("sgs.433")));
    assert.ok(urls.some((url) => url.includes("secured/sofr/search.json?startDate=2025-01-01&endDate=2026-06-15")));
    assert.ok(snapshot.series.some((item) => item.id === "nyfed.effr"));
  });

  /** Reads the Treasury alone. A year with no entry in `answers` is answered 404, as the Treasury does for a year with no file. */
  const treasuryRun = async (to: string, answers: Record<string, [status: number, body: string]>, from = "2026-12-01") => {
    const progress: string[] = [];
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      const year = /daily-treasury-rates\.csv\/(\d{4})\//.exec(String(input))?.[1] ?? "";
      const [status, body] = answers[year] ?? [404, "Not Found"];
      return new Response(body, { status });
    }) as typeof fetch;
    const snapshot = await backfill(new MemoryStore(), {
      from,
      to,
      vintage: to,
      fetchImpl,
      only: [TREASURY_SOURCE_ID],
      onProgress: (line) => progress.push(line),
    });
    return {
      run: snapshot.runs[0],
      rows: snapshot.observations.map((row) => `${row.seriesId} ${row.period} ${row.value}`).sort(),
      progress,
    };
  };
  const LAST_DAY_OF_2026: [number, string] = [200, 'Date,"2 Yr","10 Yr"\n12/31/2026,4.98,5.21\n'];

  it("takes a 404 for the year that just began as a year with no rows yet", async () => {
    // The Treasury has no file for a year until it publishes the first business day of that year.
    const read = await treasuryRun("2027-01-01", { "2026": LAST_DAY_OF_2026 });
    assert.deepEqual(read.run, { sourceId: TREASURY_SOURCE_ID, ok: true, detail: "fetched", rows: 2 });
    assert.deepEqual(read.rows, ["ust.10y 2026-12-31 5.21", "ust.2y 2026-12-31 4.98"]);
    assert.ok(read.progress.includes("treasury 2027 no rows yet"), JSON.stringify(read.progress));
    // The last day of the first week is still inside the wait.
    assert.equal((await treasuryRun("2027-01-07", { "2026": LAST_DAY_OF_2026 })).run?.ok, true);
  });

  it("still fails the Treasury for a missing earlier year, a year missing after its first week, and a bad answer", async () => {
    // These two 404s are asked three times each, like any other fault. They run together because the wait is the slow part.
    const [earlier, late] = await Promise.all([
      treasuryRun("2027-01-01", { "2025": [200, 'Date,"2 Yr","10 Yr"\n12/31/2025,3.47,4.18\n'] }, "2025-12-01"),
      treasuryRun("2027-01-08", { "2026": LAST_DAY_OF_2026 }),
    ]);
    // 2026 has no file, and it is not the year that just began.
    assert.equal(earlier.run?.ok, false);
    assert.match(earlier.run?.detail ?? "", /^partial\. 2026: 404 /);
    assert.doesNotMatch(earlier.run?.detail ?? "", /2027/);
    // By 8 January the first business day of the year has been published, so a 404 is a fault.
    assert.equal(late.run?.ok, false);
    assert.match(late.run?.detail ?? "", /^partial\. 2027: 404 /);
    // A page that is not the file is a fault in any year.
    const blocked = await treasuryRun("2027-01-01", { "2026": LAST_DAY_OF_2026, "2027": [200, "<html>blocked</html>"] });
    assert.equal(blocked.run?.ok, false);
    assert.match(blocked.run?.detail ?? "", /^partial\. 2027: .*no Date column/);
  });

  it("skips BCB windows that fail before the first row, and fails the series when none answers or one fails later", async () => {
    const answer = (refuse: (url: string) => boolean) =>
      (async (input: Parameters<typeof fetch>[0]) => {
        const url = String(input);
        if (refuse(url)) return new Response("not found", { status: 404 });
        return new Response(JSON.stringify([{ data: "03/06/2010", valor: "1.9" }]), { status: 200 });
      }) as typeof fetch;
    const run = (fetchImpl: typeof fetch, from = "1990-01-01") =>
      backfill(new MemoryStore(), { from, to: "2026-06-15", vintage: VINTAGE, fetchImpl, only: [BCB_SOURCE_ID], series: ["bcb.brlusd"], concurrency: 1 });
    const early = await run(answer((url) => url.includes("dataFinal=") && /dataFinal=\d\d\/\d\d\/(19\d\d)/.test(url)));
    assert.equal(early.runs[0]?.ok, true);
    // Five windows cover 1990 to 2026. The first one is refused, the other four answer with one row each.
    assert.equal(early.observations.length, 4);
    // Two windows from 2024: one is a single window, so the whole series is refused. The wait between retries is the slow part.
    const none = await run(answer(() => true), "2024-01-01");
    assert.equal(none.runs[0]?.ok, false);
    assert.equal(none.series.length, 0);
    // Two windows from 2010; the second one is refused after the first one gave a row.
    const later = await run(answer((url) => /dataInicial=\d\d\/\d\d\/20(1[89]|2\d)/.test(url)), "2010-01-01");
    assert.equal(later.runs[0]?.ok, false);
  });

  it("calculates the panel index from the data912 closes of the same run, and from its own read when data912 was not asked", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      urls.push(String(input));
      // Every stock closes at 10, 11 on its second day.
      return new Response(JSON.stringify([{ date: "2026-01-05", c: 10 }, { date: "2026-01-06", c: 11 }]), { status: 200 });
    }) as typeof fetch;
    const same = await backfill(new MemoryStore(), {
      from: "2026-01-01",
      to: "2026-12-19",
      vintage: VINTAGE,
      fetchImpl,
      only: ["data912", PANEL_INDEX_SOURCE_ID],
    });
    assert.ok(same.runs.every((run) => run.ok), JSON.stringify(same.runs));
    assert.equal(urls.length, PUBLISHED_SERIES.filter((item) => item.sourceId === "data912").length);
    const panel = same.observations.filter((row) => row.seriesId === PANEL_INDEX_ID);
    assert.deepEqual(panel.map((row) => `${row.period} ${row.value}`), ["2026-01-05 100", "2026-01-06 110"]);

    urls.length = 0;
    const alone = await backfill(new MemoryStore(), { from: "2026-01-01", to: "2026-12-19", vintage: VINTAGE, fetchImpl, only: [PANEL_INDEX_SOURCE_ID] });
    assert.equal(urls.length, stockIds.length);
    assert.deepEqual(alone.observations.map((row) => row.value), [100, 110]);
    assert.equal(alone.series.length, 1);
  });
});

describe("the indices of the exchange, kept private", () => {
  // 2026-12-17 and 2026-12-18 at 17:00 in Buenos Aires, as seconds since 1970.
  const answer = { s: "ok", t: [1797537600, 1797624000], c: [91019.3, 93080.29], o: [0, 0], h: [0, 0], l: [0, 0], v: [0, 0] };

  it("reads each session under its day in Buenos Aires, and an answer with no data as no rows", () => {
    assert.deepEqual(
      parseBymaHistory("byma.index.merval", answer, VINTAGE).map((row) => `${row.period} ${row.value}`),
      ["2026-12-17 91019.3", "2026-12-18 93080.29"],
    );
    // A session stamped at midnight UTC belongs to the evening before in Buenos Aires.
    assert.deepEqual(parseBymaHistory("x", { s: "ok", t: [Date.UTC(2026, 11, 18) / 1000], c: [5] }, VINTAGE).map((row) => row.period), ["2026-12-17"]);
    assert.deepEqual(parseBymaHistory("x", { s: "no_data" }, VINTAGE), []);
    assert.throws(() => parseBymaHistory("x", { s: "error" }, VINTAGE));
    assert.throws(() => parseBymaHistory("x", { s: "ok", t: [1], c: [] }, VINTAGE));
  });

  it("keeps them out of the public catalog and out of the snapshot file of the repository", () => {
    assert.ok(RESTRICTED_SERIES.length > 0);
    for (const item of RESTRICTED_SERIES) {
      assert.ok(isRestrictedSeries(item), item.id);
      assert.equal(PUBLISHED_SERIES.some((entry) => entry.id === item.id), false, item.id);
      assert.equal(seriesById(item.id), item);
      // What the exchange publishes is its own figure, so it is not marked unofficial: what it carries is the limit on its
      // use. The series this project joins from them is nobody's figure, and is marked.
      assert.equal(isUnofficialSeries(item), item.sourceId === MERVAL_SPLICE_SOURCE_ID);
      assert.match(item.publisher, /no redistribuible/);
      assert.match(item.license, /abierto e ilimitado/);
      assert.match(item.license, /previa y expresa autorización/);
      assert.ok(SOURCES.some((source) => source.id === item.sourceId));
    }
    for (const item of PUBLISHED_SERIES) assert.equal(isRestrictedSeries(item), false, item.id);
    const file = JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")) as PackedSnapshot;
    const ids = new Set(RESTRICTED_SERIES.map((item) => item.id));
    assert.equal(file.series.some((item) => ids.has(item.id) || isRestrictedSeries(item)), false);
    assert.equal(file.data.some((entry) => ids.has(entry.id)), false);
  });

  it("asks the exchange only when the run says so, one request per index", async () => {
    const urls: string[] = [];
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      urls.push(String(input));
      return new Response(JSON.stringify(answer), { status: 200 });
    }) as typeof fetch;
    const asked = { from: "2026-12-01", to: "2026-12-19", vintage: VINTAGE, fetchImpl, only: [BYMA_SOURCE_ID] };
    const without = await backfill(new MemoryStore(), asked);
    assert.equal(urls.length, 0);
    assert.equal(without.series.length, 0);

    const withThem = await backfill(new MemoryStore(), { ...asked, restricted: true });
    // Two series share each symbol, and a symbol is asked once.
    assert.equal(urls.length, new Set(RESTRICTED_SERIES.filter((item) => item.sourceId === BYMA_SOURCE_ID).map((item) => item.sourceKey)).size);
    assert.ok(urls.every((url) => url.startsWith("https://open.bymadata.com.ar/") && url.includes("resolution=D")));
    assert.ok(urls.some((url) => url.includes("symbol=MMSCI")));
    assert.deepEqual(withThem.series.map((item) => item.id).sort(), RESTRICTED_SERIES.filter((item) => item.sourceId === BYMA_SOURCE_ID).map((item) => item.id).sort());
    assert.equal(withThem.observations.filter((row) => row.seriesId === "byma.index.merval").length, 2);
    assert.equal(withThem.observations.filter((row) => row.seriesId === "byma.index.merval-previo").length, 0);

    // Asked for twenty years, it asks for no more days than the site's own chart does.
    urls.length = 0;
    await backfill(new MemoryStore(), { ...asked, from: "2003-01-01", restricted: true });
    const day = 24 * 60 * 60;
    for (const url of urls) {
      const query = new URL(url).searchParams;
      assert.equal(Number(query.get("to")), Date.parse("2026-12-20T00:00:00Z") / 1000);
      assert.equal(Number(query.get("to")) - Number(query.get("from")), BYMA_HISTORY_DAYS * day);
    }
  });

  it("keeps the index before the change of scale and the one after as two series, and joins them only under a stated base", async () => {
    // 2026-10-15, 2026-10-16, 2026-10-19 and 2026-10-20 at 17:00 in Buenos Aires: the symbol changes scale in between.
    const at = (day: string) => Date.parse(`${day}T20:00:00Z`) / 1000;
    const across = { s: "ok", t: ["2026-10-15", "2026-10-16", "2026-10-19", "2026-10-20"].map(at), c: [2859051.19, 2848945.27, 98214.66, 97942.65] };
    const urls: string[] = [];
    const fetchImpl = (async (input: Parameters<typeof fetch>[0]) => {
      urls.push(String(input));
      return new Response(JSON.stringify(across), { status: 200 });
    }) as typeof fetch;
    const read = await backfill(new MemoryStore(), {
      from: "2026-10-01",
      to: "2026-12-19",
      vintage: VINTAGE,
      fetchImpl,
      restricted: true,
      only: [BYMA_SOURCE_ID, MERVAL_SPLICE_SOURCE_ID],
    });
    assert.ok(read.runs.every((run) => run.ok), JSON.stringify(read.runs));
    assert.equal(urls.length, 2);
    const of = (id: string) => read.observations.filter((row) => row.seriesId === id).map((row) => `${row.period} ${row.value}`);
    assert.deepEqual(of("byma.index.merval-previo"), ["2026-10-15 2859051.19", "2026-10-16 2848945.27"]);
    assert.deepEqual(of("byma.index.merval"), ["2026-10-19 98214.66", "2026-10-20 97942.65"]);
    const joined = read.observations.filter((row) => row.seriesId === MERVAL_SPLICE_ID);
    assert.deepEqual(joined.map((row) => row.period), ["2026-10-15", "2026-10-16", "2026-10-19", "2026-10-20"]);
    // The last close of the earlier index becomes the base; the change before it is the published one.
    assert.equal(joined[1]?.value, MERVAL_SPLICE_BASE);
    assert.ok(Math.abs(joined[0]!.value / joined[1]!.value - 2859051.19 / 2848945.27) < 1e-12);
    assert.deepEqual(joined.slice(2).map((row) => row.value), [98214.66, 97942.65]);

    const meta = seriesById(MERVAL_SPLICE_ID)!;
    assert.ok(isRestrictedSeries(meta) && isUnofficialSeries(meta));
    assert.match(meta.methodology, /assumes/);
    // Nothing to join when one of the two is missing, or when they overlap.
    const row = (period: string, value: number): Observation => ({ seriesId: "x", period, vintage: VINTAGE, value });
    assert.deepEqual(spliceIndex("j", [], [row("2026-10-19", 1)], 100, VINTAGE), []);
    assert.deepEqual(spliceIndex("j", [row("2026-10-19", 5)], [row("2026-10-19", 1)], 100, VINTAGE), []);
  });

  it("takes them out of a file meant for others, and keeps them in the one the private bucket already serves", () => {
    const meta = RESTRICTED_SERIES[0]!;
    const open = PUBLISHED_SERIES[0]!;
    const run = (sourceId: string) => ({ sourceId, ok: true, rows: 1, detail: "" });
    const closed: PackedSnapshot = {
      format: "packed-1",
      generatedAt: "2026-12-20T00:00:00.000Z",
      vintage: "2026-12-18",
      series: [open, meta],
      data: [
        { id: meta.id, t: [20000], v: [93080.29] },
        { id: open.id, t: [20000], v: [1] },
      ],
      runs: [run(open.sourceId), run(meta.sourceId)],
    };
    const ids = new Set(RESTRICTED_SERIES.map((item) => item.id));
    const shown = withoutSeries(closed, ids);
    assert.deepEqual(shown.series, [open]);
    assert.deepEqual(shown.data.map((entry) => entry.id), [open.id]);
    assert.deepEqual(shown.runs.map((item) => item.sourceId), [open.sourceId]);
    // A later run that did not read them publishes what the bucket had.
    const again = carrySeries(shown, closed, ids);
    assert.deepEqual(again.series.map((item) => item.id).sort(), [open.id, meta.id].sort());
    assert.deepEqual(again.data.find((entry) => entry.id === meta.id)?.v, [93080.29]);
    assert.equal(again.runs.filter((item) => item.sourceId === meta.sourceId).length, 1);
    // One that did read them keeps its own numbers.
    assert.equal(carrySeries(closed, { ...closed, data: [{ id: meta.id, t: [1], v: [2] }] }, ids), closed);
  });
});
