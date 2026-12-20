import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { PUBLISHED_SERIES, DEBT_QUARTERLY_SOURCE_ID } from "./catalog.js";
import { DEBT_PROFILE_CURRENCIES, debtProfileGroupTotals, debtProfileTotals, readDebtProfile } from "./debt-profile.js";
import {
  DEBT_QUARTERLY_SHEETS,
  debtFigureObservations,
  debtHistoryObservations,
  debtProfileOf,
  debtQuarterlyFromKey,
  debtQuarterlyKey,
  debtResidenceObservations,
  debtWorkbookLinks,
  parseDebtQuarterly,
  quarterStart,
  type DebtQuarterlySpec,
} from "./debt-quarterly.js";
import type { Cell, Sheet } from "./xlsx.js";

/** A sheet with the two title rows every sheet of the workbook has, then `rows`. Labels go in column B. */
function sheet(name: string, title: string[], rows: Cell[][]): Sheet {
  return { name, rows: [["Indice"], [null, "MINISTERIO DE ECONOMÍA"], [null, "SECRETARÍA DE FINANZAS"], [], ...title.map((line) => [null, line]), [], ...rows] };
}

const YEARS: Cell[] = [null, null, 2026, 2027, 2028, "2029-2089", "Total"];

/** A by-instrument schedule in millions: capital or interest by year, with the currency rows at the foot. */
function schedule(name: string, what: "CAPITAL" | "INTERÉS", scale: number): Sheet {
  const row = (label: string, values: number[]): Cell[] => [null, label, ...values.map((value) => value * scale), values.reduce((a, b) => a + b, 0) * scale];
  return sheet(name, [`PERFIL ANUAL DE VENCIMIENTOS DE ${what} DE LA DEUDA BRUTA DE LA ADMINISTRACIÓN CENTRAL`, "(En millones de U$S - Stock de deuda y tipo de cambio 30/06/2026)"], [
    YEARS,
    [null, "PERFIL DE VENCIMIENTOS DE LA DEUDA EN SITUACIÓN DE PAGO NORMAL"],
    row("TOTAL ", [100, 80, 60, 40]),
    row("   CORTO PLAZO", [50, 0, 0, 0]),
    row("PRÉSTAMOS", [10, 20, 30, 20]),
    row("Organismos Internacionales", [8, 15, 25, 20]),
    row(" . BIRF", [2, 3, 5, 10]),
    row(" . FMI", [6, 12, 20, 10]),
    row("Organismos Oficiales ", [2, 5, 5, 0]),
    row("ADELANTOS TRANSITORIOS BCRA", [5, 0, 0, 0]),
    row("TÍTULOS PÚBLICOS Y LETRAS DEL TESORO", [85, 60, 30, 20]),
    row("LETRAS DEL TESORO", [40, 0, 0, 0]),
    row(" . En moneda nacional", [40, 0, 0, 0]),
    [],
    row("TOTAL DEUDA DENOMINADA EN PESOS", [70, 30, 10, 0]),
    row("     · Deuda ajustable por CER", [20, 20, 10, 0]),
    row("     · Deuda no ajustable por CER", [50, 10, 0, 0]),
    row("TOTAL DEUDA EN MONEDA EXTRANJERA", [30, 50, 50, 40]),
    [null, "(1) Incluye bonos de consolidación, amparos y excepciones."],
  ]);
}

/** A by-creditor sheet in thousands with its TOTAL block. `values` are the cells of the TOTAL row in millions. */
function byCreditor(name: string, title: string[], total: number[], capital: number[], interest: number[]): Sheet {
  const thousands = (values: number[]): number[] => values.map((value) => value * 1000);
  return sheet(name, [...title, "DEUDA EN SITUACIÓN DE PAGO NORMAL (1)", "(En miles de U$S - Tipo de cambio 30/06/2026)"], [
    [null, " TÍTULOS PÚBLICOS", ...thousands(total.map((value) => value / 2))],
    [null, "    CAPITAL", ...thousands(capital.map((value) => value / 2))],
    [null, "    INTERÉS", ...thousands(interest.map((value) => value / 2))],
    [],
    [null, " TOTAL", ...thousands(total)],
    [null, "  Como % del total de servicios (2)", 1],
    [null, "    CAPITAL", ...thousands(capital)],
    [null, "    INTERÉS", ...thousands(interest)],
  ]);
}

function workbook(): Sheet[] {
  return [
    sheet("A.1.1", ["DEUDA DE LA ADMINISTRACIÓN CENTRAL", " POR INSTRUMENTO Y POR TIPO DE PLAZO", "Datos al 30/06/2026"], [
      [null, null, "Miles de u$s", "Miles de $"],
      [null, "II- DEUDA BRUTA (III + IV + V)", 290_000, 400_000_000],
      [null, "III- DEUDA EN SITUACIÓN DE PAGO NORMAL", 280_000, 390_000_000],
      [null, "    ORGANISMOS INTERNACIONALES", 96_000, 1],
      [null, "    ORGANISMOS OFICIALES", 2_822.5, 1],
    ]),
    sheet("A.1.5", ["TASA PROMEDIO PONDERADA (1)", " POR MONEDA E INSTRUMENTO", "Datos al  30/06/2026"], [
      [null, "    TASA PROMEDIO PONDERADA TOTAL", 0.0841],
      [null, "     Deuda en pesos no ajustables por CER", 0.3326],
      [null, "       Títulos Públicos ", 0.36],
      [null, "     Deuda en pesos ajustables por CER", 0.0051],
      [null, "    Deuda en dólares estadounidenses", 0.0331],
    ]),
    sheet("A.1.6", ["VIDA PROMEDIO (1)", " POR INSTRUMENTO", "Datos al  30/06/2026"], [
      [null, "VIDA PROMEDIO TOTAL", 4.57],
      [null, " Títulos Públicos ", 4.5],
    ]),
    byCreditor(
      "A.3.1",
      ["PERFIL DE VENCIMIENTOS DE CAPITAL E INTERÉS ", "PERIODO PROYECTADO JULIO 2026 A JUNIO 2027"],
      // Six months, a subtotal, six months, a subtotal, the grand total.
      [60, 86, 62, 148],
      [55, 81, 56, 137],
      [5, 5, 6, 11],
    ),
    byCreditor("A.3.6", ["PERFIL ANUAL DE VENCIMIENTOS DE CAPITAL E INTERÉS"], [130, 105, 75, 50, 360], [100, 80, 60, 40, 280], [30, 25, 15, 10, 80]),
    schedule("A.3.7", "CAPITAL", 1),
    schedule("A.3.8", "INTERÉS", 0.25),
    sheet("A.4.5", ["DEUDA BRUTA DE LA ADMINISTRACIÓN CENTRAL", "POR RESIDENCIA DEL TENEDOR", "(En miles de millones de u$s)"], [
      [null, "Período", "Total Deuda", "Deuda Externa", "Deuda Interna", "% Deuda Externa "],
      [null, 34669, 80.68, 60.89, 19.79, 0.75],
      [null, 37346, 112.62, "n/d", "n/d", "n/d"],
      [null, 46112, 481.44, 154.58, 326.86, 0.32],
      [null, 46203, 471.8, 159.36, 312.44, 0.34],
      [null, "Fuente: elaboración propia"],
    ]),
    {
      name: "A.4.7",
      rows: [
        ["Indice"],
        [null, "INDICADORES DE SOSTENIBILIDAD DE LA DEUDA BRUTA DE LA ADMINISTRACIÓN CENTRAL"],
        [],
        [null, null, "INDICADORES ", 2000, "2005 (1)", "2025 (1)", "1er. Trim. 2026", "2do. Trim- 2026 (1)"],
        [null, "Como % del PIB(*)", "Deuda Bruta de la Administración Central (Excluida la elegible pendiente de reestructuración)", 0.45, 0.68, 0.77, 0.72, 0.7],
        [null, null, "Deuda Bruta de la Administración Central", 0.46, 0.81, 0.78, 0.73, 0.71],
        [null, "Como % Deuda Bruta", "Deuda en Moneda Extranjera", 0.94, 0.51, 0.58, 0.54, 0.52],
        [null, null, "Vida Promedio de la Deuda Bruta", 7.56, 12.29, 4.95, 4.61, 4.57],
      ],
    },
  ];
}

const spec = (measure: DebtQuarterlySpec["measure"]): DebtQuarterlySpec => ({ seriesId: `test.${measure}`, measure });
const close = (actual: number | undefined, expected: number, what: string): void => {
  assert.ok(actual != null && Math.abs(actual - expected) < 1e-9, `${what}: ${actual} is not ${expected}`);
};

describe("the quarterly debt workbook", () => {
  it("reads the figures of the cut-off day in years, percent a year and millions of dollars", () => {
    const parsed = parseDebtQuarterly(workbook());
    assert.equal(parsed.asOf, "2026-06-30");
    assert.deepEqual(parsed.gaps, []);
    close(parsed.figures["average-life"], 4.57, "average life");
    close(parsed.figures["average-rate"], 8.41, "total rate");
    close(parsed.figures["average-rate-pesos"], 33.26, "peso rate");
    close(parsed.figures["average-rate-cer"], 0.51, "CER rate");
    close(parsed.figures["average-rate-dollars"], 3.31, "dollar rate");
    // The sheet is in thousands, and the grand total is the last column, after the two subtotals.
    close(parsed.figures["capital-12m"], 137, "capital in twelve months");
    close(parsed.figures["interest-12m"], 11, "interest in twelve months");
    close(parsed.figures["official-lenders"], 2.8225, "official lenders");
    close(parsed.figures["gdp-share"], 71, "debt as a share of GDP");
  });

  it("dates one observation per figure at the first day of the quarter", () => {
    const parsed = parseDebtQuarterly(workbook());
    const rows = debtFigureObservations(parsed, [spec("average-life"), spec("capital-12m"), spec("residence-external")], "2026-12-18");
    assert.deepEqual(rows, [
      { seriesId: "test.average-life", period: "2026-04-01", vintage: "2026-12-18", value: 4.57 },
      { seriesId: "test.capital-12m", period: "2026-04-01", vintage: "2026-12-18", value: 137 },
    ]);
    assert.equal(quarterStart("2025-12-31"), "2025-10-01");
    assert.equal(quarterStart("2026-03-31"), "2026-01-01");
  });

  it("reads the schedule by year, by currency and by instrument, and its sums close", () => {
    const parsed = parseDebtQuarterly(workbook());
    const read = parsed.schedule;
    assert.ok(read);
    assert.deepEqual(read.years, [{ year: 2026 }, { year: 2027 }, { year: 2028 }, { year: 2029, yearTo: 2089 }]);
    assert.deepEqual(read.total.capital, [100, 80, 60, 40]);
    assert.deepEqual(read.total.interest, [25, 20, 15, 10]);
    assert.deepEqual(read.published, { capital: 280, interest: 70 });
    assert.deepEqual(read.currencies.pesos.capital, [50, 10, 0, 0]);
    assert.deepEqual(read.currencies["pesos-cer"].capital, [20, 20, 10, 0]);
    assert.deepEqual(read.currencies.extranjera.interest, [7.5, 12.5, 12.5, 10]);
    assert.deepEqual(read.groups.map((group) => [group.key, group.parent]), [
      ["prestamos", null],
      ["organismos-internacionales", "prestamos"],
      ["fmi", "organismos-internacionales"],
      ["organismos-oficiales", "prestamos"],
      ["adelantos-bcra", null],
      ["titulos-y-letras", null],
      ["letras-del-tesoro", "titulos-y-letras"],
    ]);
    assert.deepEqual(read.groups.find((group) => group.key === "fmi")?.capital, [6, 12, 20, 10]);
    // Every check compares a printed total with the parts read. The interest of A.3.6 is the one planted mismatch: 80 against 70.
    const apart = parsed.checks.filter((check) => Math.abs(check.published - check.computed) > 1e-9);
    assert.deepEqual(apart.map((check) => [check.what, check.published, check.computed]), [["A.3.6: its total interest equals the total of A.3.8", 80, 70]]);
    assert.ok(parsed.checks.some((check) => check.what.includes("performing debt of A.1.1") && check.published === 280 && check.computed === 280));
    assert.ok(parsed.checks.length >= 11);
  });

  it("folds the last buckets into one span when the two sheets cut the far years differently", () => {
    const sheets = workbook();
    const interest = sheets.find((item) => item.name === "A.3.8")!;
    const header = interest.rows.findIndex((row) => row.includes("Total"));
    // The interest sheet prints 2028 and later as one span, and so every row has one cell less.
    interest.rows = interest.rows.map((row, position) => {
      if (position === header) return [null, null, 2026, 2027, "2028/2089 (2)", "Total"];
      if (position < header || typeof row[2] !== "number") return row;
      return [row[0]!, row[1]!, row[2]!, row[3]!, (row[4] as number) + (row[5] as number), row[6]!];
    });
    const read = parseDebtQuarterly(sheets).schedule;
    assert.ok(read);
    assert.deepEqual(read.years, [{ year: 2026 }, { year: 2027 }, { year: 2028, yearTo: 2089 }]);
    assert.deepEqual(read.total.capital, [100, 80, 100]);
    assert.deepEqual(read.total.interest, [25, 20, 25]);
  });

  it("finds a sheet by its title when the workbook renumbers it, and names what it could not read", () => {
    const renumbered = workbook().map((item) => (item.name === "A.3.7" ? { ...item, name: "A.3.9" } : item));
    const moved = parseDebtQuarterly(renumbered);
    assert.deepEqual(moved.gaps, []);
    assert.equal(moved.schedule?.sheets.capital, "A.3.9");

    const without = parseDebtQuarterly(workbook().filter((item) => item.name !== "A.3.8" && item.name !== "A.1.6"));
    assert.equal(without.schedule, null);
    assert.equal(without.figures["average-life"], undefined);
    close(without.figures["average-rate"], 8.41, "total rate");
    assert.equal(without.gaps.length, 2);
    assert.match(without.gaps.join(" "), /Vida promedio/);
    assert.match(without.gaps.join(" "), /vencimientos de interés/);
    assert.deepEqual(debtFigureObservations(without, [spec("average-life")], "2026-12-18"), []);

    assert.throws(() => parseDebtQuarterly([{ name: "A.1.6", rows: [[null, "VIDA PROMEDIO TOTAL", 4.5]] }]), /Datos al/);
  });

  it("reads the residence of the holder for every dated period, in millions, and skips a period without both parts", () => {
    const parsed = parseDebtQuarterly(workbook());
    assert.deepEqual(parsed.residence.map((row) => row.period), ["1994-10-01", "2026-01-01", "2026-04-01"]);
    close(parsed.residence[0]?.external, 60_890, "external debt of 1994");
    close(parsed.residence[2]?.internal, 312_440, "internal debt of June 2026");
    const rows = debtResidenceObservations(parsed, [spec("residence-external"), spec("average-life")], "2026-12-18");
    assert.deepEqual(rows.map((row) => [row.seriesId, row.period, Math.round(row.value)]), [
      ["test.residence-external", "1994-10-01", 60_890],
      ["test.residence-external", "2026-01-01", 154_580],
      ["test.residence-external", "2026-04-01", 159_360],
    ]);
  });

  it("reads the yearly history of the indicator sheet, a quarter written with a dash, and both stacked tables of the old layout", () => {
    const parsed = parseDebtQuarterly(workbook());
    assert.deepEqual(parsed.history["gdp-share"]?.map((point) => [point.period, Math.round(point.value)]), [
      ["2000-10-01", 46],
      ["2005-10-01", 81],
      ["2025-10-01", 78],
      ["2026-01-01", 73],
      ["2026-04-01", 71],
    ]);
    // A quarter that has a value from its own workbook keeps it.
    const have = new Set(["test.gdp-share|2025-10-01", "test.gdp-share|2026-04-01"]);
    assert.deepEqual(debtHistoryObservations(parsed, [spec("gdp-share")], "2026-12-18", have).map((row) => row.period), ["2000-10-01", "2005-10-01", "2026-01-01"]);

    // Until 2021 the sheet stacked two tables, and the workbook of March 2023 headed its quarter "2023".
    const old = workbook();
    const indicators = old.find((item) => item.name === "A.4.7")!;
    indicators.rows = [
      [null, "INDICADORES DE SOSTENIBILIDAD DE LA DEUDA BRUTA"],
      [null, null, "INDICADORES ", 2000, "2005 (1)"],
      [null, "Como % del PIB(*)", "Deuda Bruta de la Administración Central", 0.46, 0.81],
      [null, null, "Vida Promedio de la Deuda Bruta", 7.56, 12.29],
      [],
      [null, null, "INDICADORES ", "2025 (1)", "2026 (1)"],
      [null, "Como % del PIB(*)", "Deuda Bruta de la Administración Central", 0.78, 0.71],
      [null, null, "Vida Promedio de la Deuda Bruta", 4.95, 4.57],
    ];
    const stacked = parseDebtQuarterly(old);
    assert.deepEqual(stacked.gaps, []);
    assert.deepEqual(stacked.history["average-life"], [
      { period: "2000-10-01", value: 7.56 },
      { period: "2005-10-01", value: 12.29 },
      { period: "2025-10-01", value: 4.95 },
      { period: "2026-04-01", value: 4.57 },
    ]);
    close(stacked.figures["gdp-share"], 71, "share of the quarter under a year heading");
  });

  it("lists the workbooks of the page once per cut-off day, oldest first, on the host that answers", () => {
    const html = `
      <a href="https://www.argentina.gob.ar/sites/default/files/sin_cod_2003-para_el_sitio_basesigade_2026-30-06.zip">base</a>
      <a href="https://back.argentina.gob.ar/sites/default/files/deuda_publica_30-06-2026_0.xlsx">II T 2026</a>
      <a href="https://www.argentina.gob.ar/sites/default/files/presentacion_grafica_2do_trim_26.pdf">pdf</a>
      <a href="/sites/default/files/2019/12/deuda_publica_31-03-2019_1.xlsx">I T 2019</a>
      <a href="https://www.argentina.gob.ar/sites/default/files/deuda_publica_30-06-2026_0.xlsx">again</a>
      <a href="https://www.argentina.gob.ar/sites/default/files/deuda_publica_31-02-2020.xlsx">not a day</a>`;
    assert.deepEqual(debtWorkbookLinks(html), [
      { url: "https://www.argentina.gob.ar/sites/default/files/2019/12/deuda_publica_31-03-2019_1.xlsx", name: "deuda_publica_31-03-2019_1.xlsx", cutoff: "2019-03-31" },
      { url: "https://www.argentina.gob.ar/sites/default/files/deuda_publica_30-06-2026_0.xlsx", name: "deuda_publica_30-06-2026_0.xlsx", cutoff: "2026-06-30" },
    ]);
  });

  it("gives every catalog series of the source a figure of the workbook", () => {
    const series = PUBLISHED_SERIES.filter((item) => item.sourceId === DEBT_QUARTERLY_SOURCE_ID);
    assert.ok(series.length >= 10);
    const measures = series.map((item) => debtQuarterlyFromKey(item.id, item.sourceKey).measure);
    assert.equal(new Set(measures).size, measures.length);
    for (const item of series) {
      const { measure } = debtQuarterlyFromKey(item.id, item.sourceKey);
      assert.equal(item.sourceKey, debtQuarterlyKey(measure));
      assert.equal(item.frequency, "Q");
      assert.ok(item.methodology.includes(DEBT_QUARTERLY_SHEETS[measure]), `${item.id} names its sheet`);
    }
    assert.throws(() => debtQuarterlyFromKey("x", "A.1.6|no-such-figure"), /not a figure/);
  });
});

describe("the maturity profile file", () => {
  it("turns a parsed workbook into the shape of debt-profile.json, and reads it back", () => {
    const parsed = parseDebtQuarterly(workbook());
    const profile = debtProfileOf(parsed, { url: "https://www.argentina.gob.ar/sites/default/files/deuda_publica_30-06-2026_0.xlsx", name: "deuda_publica_30-06-2026_0.xlsx" });
    assert.deepEqual(readDebtProfile(JSON.parse(JSON.stringify(profile))), profile);
    assert.equal(profile.asOf, "2026-06-30");
    assert.equal(profile.firstYearFrom, "2026-07-01");
    assert.equal(profile.unit, "millones de USD");
    assert.deepEqual(profile.sheets, { capital: "A.3.7", interest: "A.3.8" });
    assert.equal(profile.rows.length, 4 * DEBT_PROFILE_CURRENCIES.length);
    assert.deepEqual(debtProfileTotals(profile), [
      { year: 2026, capital: 100, interest: 25, total: 125 },
      { year: 2027, capital: 80, interest: 20, total: 100 },
      { year: 2028, capital: 60, interest: 15, total: 75 },
      { year: 2029, yearTo: 2089, capital: 40, interest: 10, total: 50 },
    ]);
    assert.deepEqual(debtProfileTotals(profile, "pesos").map((year) => year.capital), [50, 10, 0, 0]);
    assert.deepEqual(debtProfileGroupTotals(profile, "fmi").map((year) => year.total), [7.5, 15, 25, 12.5]);
    assert.deepEqual(debtProfileGroupTotals(profile, "nothing"), []);
  });

  it("refuses a file of another shape", () => {
    const good = debtProfileOf(parseDebtQuarterly(workbook()), { url: "https://example.org/x.xlsx", name: "x.xlsx" });
    assert.throws(() => readDebtProfile(null), /not an object/);
    assert.throws(() => readDebtProfile({ ...good, rows: [] }), /no rows/);
    assert.throws(() => readDebtProfile({ ...good, rows: [{ ...good.rows[0], currency: "euros" }] }), /currency/);
    assert.throws(() => readDebtProfile({ ...good, rows: [{ ...good.rows[0], capital: "12" }] }), /not a number/);
    assert.throws(() => readDebtProfile({ ...good, asOf: "30/06/2026" }), /not a day/);
    assert.throws(() => readDebtProfile({ ...good, groupRows: [{ year: 2026, group: "otro", capital: 1, interest: 1 }] }), /not in the file/);
    const noSchedule = parseDebtQuarterly(workbook().filter((item) => item.name !== "A.3.7"));
    assert.throws(() => debtProfileOf(noSchedule, { url: "u", name: "n" }), /no maturity schedule/);
  });

  it("carries a committed file whose rows add up to the totals the workbook prints", () => {
    const profile = readDebtProfile(JSON.parse(readFileSync(new URL("../debt-profile.json", import.meta.url), "utf8")));
    const years = debtProfileTotals(profile);
    assert.ok(years.length >= 20);
    assert.equal(years[0]?.year, Number(profile.asOf.slice(0, 4)));
    assert.ok(years[years.length - 1]?.yearTo != null, "the last bucket is a span of years");
    const capital = years.reduce((total, year) => total + year.capital, 0);
    const interest = years.reduce((total, year) => total + year.interest, 0);
    // Rows are rounded to the thousand dollars, so ninety of them can drift a few thousand from the printed total.
    assert.ok(Math.abs(capital - profile.published.capital) < 0.05, `capital ${capital} against ${profile.published.capital}`);
    assert.ok(Math.abs(interest - profile.published.interest) < 0.05, `interest ${interest} against ${profile.published.interest}`);
    const top = profile.groups.filter((group) => group.parent == null).map((group) => debtProfileGroupTotals(profile, group.key));
    years.forEach((year, position) => {
      const groups = top.reduce((total, rows) => total + (rows[position]?.total ?? 0), 0);
      assert.ok(Math.abs(groups - year.total) < 0.01, `${year.year}: groups ${groups} against ${year.total}`);
    });
  });
});
