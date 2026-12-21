import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  auctionDemand,
  auctionResultKey,
  auctionResultLinks,
  cutAnnualRate,
  cutDays,
  maturityOf,
  packAuctionResults,
  parseAuctionResult,
  readAuctionResults,
  resultKind,
} from "./auction-results.js";

// The two shapes of the result communiqués of the Secretaría de Finanzas, cut to one row of each table.
const OLD = `<h1>Resultados de la licitación de LEDES, LEPASE, LECER y BONCER</h1><p>14 de enero de 2021</p>
<table><tr><td>Cantidad de Ofertas Recibidas</td><td>293</td></tr><tr><td>Total VNO Ofertado (*)</td><td>65.505</td></tr></table>
<table><tr><th>Instrumento</th><th>VNO Ofertado (*)</th><th>VNO Adjudicado (*)</th><th>Valor Efectivo Adjudicado (*)</th><th>Precio de Corte por cada VNO $1.000</th><th>TNA (**)</th><th>VNO Total en Circulación (*)</th></tr>
<tr><td>LETRA DEL TESORO NACIONAL EN PESOS A DESCUENTO CON VENCIMIENTO 31 DE MARZO DE 2021 (SM311 - reapertura)</td><td>33.015</td><td>25.548</td><td>23.756</td><td>929,85</td><td>38,25%</td><td>50.635</td></tr></table>`;

const NEW = `<h1>Resultado de la licitación por efectivo de instrumentos del Tesoro Nacional</h1><p>28 de abril de 2026</p>
<table><tr><td></td><td>Resultados de la Licitación por instrumentos denominados en pesos</td></tr><tr><td>Cantidad de Ofertas Recibidas</td><td>3.437</td></tr></table>
<table><tr><td>Instrumento a Tasa Fija</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>TEM de corte por cada VNO $ 1.000 (**)</td><td>TIREA</td><td>VNO Total en Circulación (*)</td></tr>
<tr><td>LETRA DEL TESORO NACIONAL CAPITALIZABLE EN PESOS CON VENCIMIENTO 12 DE JUNIO DE 2026 (S12J6 - nueva)</td><td>$ 5.422.043</td><td>$ 4.937.002</td><td>$ 4.937.002</td><td>2,10%</td><td>28,32%</td><td>$ 4.937.002</td></tr></table>
<table><tr><td>Instrumentos ajustados por CER</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Precio de corte por cada VNO $ 1.000</td><td>TIREA</td><td>VNO Total en Circulación (*)</td></tr>
<tr><td>BONO DEL TESORO NACIONAL EN PESOS CERO CUPÓN CON AJUSTE POR CER VENCIMIENTO 29 DE SEPTIEMBRE DE 2028 (TZXS8 - reapertura)</td><td>$ 1.354.169</td><td>$ 1.220.149</td><td>$ 1.036.517</td><td>$ 849,50</td><td>8,41%</td><td>$ 8.908.480</td></tr></table>`;

describe("auction result communiqués", () => {
  it("reads the date and one row per instrument from the 2021 shape", () => {
    const result = parseAuctionResult(OLD);
    assert.equal(result.date, "2021-01-14");
    assert.deepEqual(result.rows, [
      {
        ticker: "SM311",
        name: "LETRA DEL TESORO NACIONAL EN PESOS A DESCUENTO CON VENCIMIENTO 31 DE MARZO DE 2021",
        kind: "fixed",
        currency: "ARS",
        matures: "2021-03-31",
        issue: "reapertura",
        group: "Instrumento",
        offered: 33015,
        awarded: 25548,
        cash: 23756,
        price: 929.85,
        monthlyRate: null,
        nominalRate: 38.25,
        effectiveRate: null,
        semiannualYield: null,
        outstanding: 50635,
      },
    ]);
  });

  it("reads the cut monthly rate, the effective annual rate and the price from the 2026 shape", () => {
    const result = parseAuctionResult(NEW);
    assert.equal(result.date, "2026-04-28");
    assert.equal(result.rows.length, 2);
    const [lecap, boncer] = result.rows;
    assert.deepEqual([lecap?.ticker, lecap?.issue, lecap?.group, lecap?.monthlyRate, lecap?.effectiveRate, lecap?.price], ["S12J6", "nueva", "Instrumento a Tasa Fija", 2.1, 28.32, null]);
    assert.deepEqual([boncer?.ticker, boncer?.price, boncer?.effectiveRate, boncer?.awarded, boncer?.cash], ["TZXS8", 849.5, 8.41, 1220149, 1036517]);
  });

  it("reads the 2023 shape, with an en dash before the issue and a semiannual yield", () => {
    const html = `<p>26 de diciembre de 2023</p><table><tr><td>Instrumento denominado en pesos</td><td>Cantidad de Ofertas Recibidas</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Precio de Corte por cada VNO $ 1.000</td><td>Rendimiento Semestral Anualizado</td><td>VNO Total en Circulación (*)</td></tr>
<tr><td>BONO DEL TESORO NACIONAL EN PESOS AJUSTADO POR CER 4,25% VENCIMIENTO 14 DE FEBRERO DE 2025 (T2X5 – reapertura);</td><td>471</td><td>$ 1.577.325</td><td>$ 171.475</td><td>$ 500.000</td><td>$ 2.915,88</td><td>-21,72%</td><td>$ 2.613.539</td></tr></table>`;
    const [row] = parseAuctionResult(html).rows;
    assert.deepEqual([row?.ticker, row?.issue, row?.offered, row?.price, row?.semiannualYield], ["T2X5", "reapertura", 1577325, 2915.88, -21.72]);
  });

  it("gives no rows for a page that is not a result, such as the error page the site serves when it stops answering", () => {
    assert.deepEqual(parseAuctionResult("<h1>500 - Error</h1>").rows, []);
  });

  it("reads what each instrument pays from its name, and counts dollar linked and dual face values in dollars", () => {
    const [fixed, cer] = parseAuctionResult(NEW).rows;
    assert.deepEqual([fixed?.kind, fixed?.currency, fixed?.matures], ["fixed", "ARS", "2026-06-12"]);
    assert.deepEqual([cer?.kind, cer?.matures], ["cer", "2028-09-29"]);
    // 2021: the dollar linked row prints its face value with no "USD", and its cash in pesos.
    const linked = parseAuctionResult(`<p>19 de mayo de 2021</p><table><tr><td>Instrumento</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Precio de Corte</td></tr>
<tr><td>BONO DEL TESORO NACIONAL VINCULADO AL DÓLAR ESTADOUNIDENSE VENCIMIENTO 29 DE ABRIL DE 2022 (TV22D - reapertura)</td><td>115</td><td>44</td><td>4.109</td><td>997</td></tr></table>`).rows[0];
    assert.deepEqual([linked?.kind, linked?.currency, linked?.awarded, linked?.cash], ["linked", "USD", 44, 4109]);
    assert.equal(resultKind("BONO DE LA NACION ARGENTINA EN MONEDA DUAL VENCIMIENTO JUNIO DE 2023", "USD"), "dual");
    assert.equal(resultKind("LETRA DEL TESORO NACIONAL EN PESOS A TASA VARIABLE MÁS 3,20% CON VENCIMIENTO 31 DE MARZO DE 2021", "ARS"), "floating");
    assert.equal(resultKind("LETRA DEL TESORO NACIONAL EN DÓLARES ESTADOUNIDENSES", "USD"), "usd");
    assert.equal(maturityOf("BONO DUAL VENCIMIENTO JUNIO DE 2023"), null);
    // The BONTE 2025 pays the policy rate, which its name does not say; its printed "TNA" is a margin, not a rate.
    assert.equal(resultKind("BONO DEL TESORO NACIONAL EN PESOS CON VENCIMIENTO 23 DE AGOSTO DE 2025", "ARS", "TG25"), "floating");
    const [margin] = readAuctionResults(
      packAuctionResults(
        [{ url: "u", result: { date: "2023-07-14", rows: [{ ...parseAuctionResult(OLD).rows[0]!, ticker: "TG25", kind: "floating", nominalRate: -0.31, matures: "2025-08-23" }] } }],
        "t",
        "l",
      ),
    );
    assert.equal(cutAnnualRate(margin!), null);
  });

  it("reads a rate printed with a decimal point, and leaves out baskets and rows read off the wrong columns", () => {
    // 2023-02-24: "86.68%" is 86.68, not 8,668.
    const [dotted] = parseAuctionResult(`<p>24 de febrero de 2023</p><table><tr><td>Instrumento</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Precio de Corte por cada VNO 1.000</td><td>TNA</td></tr>
<tr><td>LETRA DEL TESORO NACIONAL EN PESOS A DESCUENTO CON VENCIMIENTO 31 DE MAYO DE 2023 (S31Y3 –reapertura)</td><td>$ 266.067</td><td>$ 167.309</td><td>$ 137.310</td><td>$ 820,70</td><td>86.68%</td></tr></table>`).rows;
    assert.deepEqual([dotted?.offered, dotted?.nominalRate], [266067, 86.68]);
    // 2022-05-20: a basket table, whose part rows have fewer cells than its header.
    const basket = parseAuctionResult(`<p>20 de mayo de 2022</p><table><tr><td>Instrumento</td><td>VNO Ofertado de la Canasta (*)</td><td>VNO Adjudicado de la Canasta (*)</td><td>TNA de la Canasta</td></tr>
<tr><td>LETRA DEL TESORO NACIONAL EN PESOS AJUSTADA POR CER A DESCUENTO VENCIMIENTO 21 DE ABRIL DE 2023 (X21A3- reapertura)</td><td>$ 12.988</td><td>$ 240.657</td></tr></table>`);
    assert.deepEqual(basket.rows, []);
    // Awarded above offered cannot be: the row is dropped rather than shown.
    const crossed = parseAuctionResult(`<p>20 de mayo de 2022</p><table><tr><td>Instrumento</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td></tr>
<tr><td>LETRA DEL TESORO NACIONAL EN PESOS A DESCUENTO CON VENCIMIENTO 30 DE SEPTIEMBRE DE 2022 (S30S2 - reapertura)</td><td>$ 80</td><td>$ 167.941</td></tr></table>`);
    assert.deepEqual(crossed.rows, []);
  });

  it("reads a masculine 'nuevo', a space inside the bracket, and a liquidity letter with no ticker", () => {
    const rows = parseAuctionResult(`<p>29 de mayo de 2023</p><table><tr><td>Instrumentos denominados en pesos</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Precio de Corte por cada VNO 1.000</td><td>TNA</td></tr>
<tr><td>LETRA DE LIQUIDEZ DEL TESORO NACIONAL EN PESOS A DESCUENTO CON VENCIMIENTO 16 DE JUNIO DE 2023 (reapertura)</td><td>$ 6.020</td><td>$ 6.020</td><td>$ 5.792</td><td>$ 962,05</td><td>90,00%</td></tr>
<tr><td>LETRA DEL TESORO NACIONAL EN PESOS AJUSTADA POR CER A DESCUENTO CON VENCIMIENTO 18 DE OCTUBRE DE 2023 ( X18O3 - reapertura)</td><td>$ 129.973</td><td>$ 129.480</td><td>$ 131.811</td><td>$ 1.018,00</td><td>-2,00%</td></tr>
<tr><td>BONO DEL TESORO NACIONAL EN PESOS AJUSTADO POR CER 4,50% VENCIMIENTO 18 DE JUNIO DE 2025 (T3X5 - nuevo)</td><td>$ 374.232</td><td>$ 154.609</td><td>$ 139.921</td><td>$ 905,00</td><td>9,72% (**)</td></tr></table>`).rows;
    assert.deepEqual(
      rows.map((row) => [row.ticker, row.kind, row.issue, row.offered, row.nominalRate]),
      [
        ["LELITE 23-06-16", "fixed", "reapertura", 6020, 90],
        ["X18O3", "cer", "reapertura", 129973, -2],
        ["T3X5", "cer", "nueva", 374232, 9.72],
      ],
    );
  });

  it("reads a ticker with a space, and a name split over two cells", () => {
    const [bonte] = parseAuctionResult(`<p>17 de mayo de 2023</p><table><tr><td>Instrumento</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Precio de Corte por cada VNO 1.000</td><td>TNA</td></tr>
<tr><td>BONO DEL TESORO NACIONAL EN PESOS CON VENCIMIENTO 23 DE AGOSTO DE 2025 (BONTE 25 -nuevo)</td><td>$ 304.364</td><td>$ 304.364</td><td>$ 304.364</td><td>$ 1.000,00</td><td>0,00%</td></tr></table>`).rows;
    assert.deepEqual([bonte?.ticker, bonte?.kind, bonte?.issue, bonte?.offered], ["BONTE 25", "floating", "nueva", 304364]);
    const [split] = parseAuctionResult(`<p>29 de julio de 2026</p><table><tr><td>Bono dual Tamar/CER</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Precio de corte por cada VNO $ 1.000</td><td>TIREA (Pata CER)</td><td>VNO Total en Circulación (*)</td></tr>
<tr><td>BONO DEL TESORO NACIONAL EN PESOS DUAL CER / TAMAR CON VENCIMIENTO 15 DE DICIEMBRE</td><td>DE 2028 (TXMD8 – reapertura)</td><td>$ 1.055.869</td><td>$ 947.748</td><td>$ 867.189</td><td>$ 915,00</td><td>5,40%</td><td>$ 3.807.626</td></tr></table>`).rows;
    assert.deepEqual([split?.ticker, split?.matures, split?.offered, split?.awarded, split?.cash, split?.effectiveRate], ["TXMD8", "2028-12-15", 1055869, 947748, 867189, 5.4]);
  });

  it("reads 2020's awarded-only tables: no ticker, a short maturity, or a ticker alone in brackets", () => {
    const rows = parseAuctionResult(`<p>10 de junio de 2020</p><table><tr><td>Instrumento</td><td>VNO adjudicado(*)</td><td>Precio de corte</td><td>TNA</td><td>Nuevo Total VN en circulación (*)</td></tr>
<tr><td>LEDES Vto 16-06-20</td><td>9.845</td><td>959,50</td><td>31,44%</td><td>33.764</td></tr>
<tr><td>LETRAS DEL TESORO AJUSTABLES POR CER A DESCUENTO vto.4 de diciembre de 2020 (X04D0)</td><td>62.196</td><td>$ 1.000,00</td><td>1,50%</td><td>94.507</td></tr>
<tr><td>LETRAS DEL TESORO EN PESOS A DESCUENTO vto. 31 de julio de 2020 (reapertura)</td><td>25.366</td><td>$ 969,94</td><td>29,00%</td><td>53.888</td></tr></table>
<table><tr><td>Especie</td><td>VNO Pesos recibido</td><td>Valor Técnico en Pesos recibido</td><td>Cantidad de Ofertas Recibidas</td></tr><tr><td>Lecap S30S9</td><td>40.077</td><td>44.480</td><td>14</td></tr></table>`).rows;
    assert.deepEqual(
      rows.map((row) => [row.ticker, row.kind, row.matures, row.issue, row.offered, row.awarded, row.price, row.nominalRate]),
      [
        ["LEDES 20-06-16", "fixed", "2020-06-16", "", null, 9845, 959.5, 31.44],
        ["X04D0", "cer", "2020-12-04", "", null, 62196, 1000, 1.5],
        ["LETRA 20-07-31", "fixed", "2020-07-31", "reapertura", null, 25366, 969.94, 29],
      ],
    );
  });

  it("reads the late-2020 tables that add the offered column but keep the bare names", () => {
    const rows = parseAuctionResult(`<p>27 de octubre de 2020</p><table><tr><td>Instrumento</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado en Pesos (*)</td><td>Precio/Tasa de Corte</td><td>TNA</td><td>VNO Total en Circulación (*)</td></tr>
<tr><td>LETRAS DEL TESORO NACIONAL EN PESOS A DESCUENTO VENCIMIENTO 30 DE DICIEMBRE DE 2020 (S30D0)</td><td>51.355</td><td>51.355</td><td>48.473</td><td>943,88</td><td>35,00%</td><td>167.677</td></tr>
<tr><td>BONO DEL TESORO NACIONAL VINCULADO AL DÓLAR ESTADOUNIDENSE vencimiento 29 de abril de 2022</td><td>1.661</td><td>1.660</td><td>129.804</td><td>0,10%</td><td>0,10%</td><td>1.660</td></tr>
<tr><td>Total</td><td>53.016</td><td>53.015</td><td>178.277</td><td></td><td></td><td></td></tr></table>`).rows;
    assert.deepEqual(
      rows.map((row) => [row.ticker, row.kind, row.currency, row.matures, row.offered, row.awarded, row.price, row.nominalRate]),
      [
        ["S30D0", "fixed", "ARS", "2020-12-30", 51355, 51355, 943.88, 35],
        ["BONO 22-04-29", "linked", "USD", "2022-04-29", 1661, 1660, null, 0.1],
      ],
    );
  });

  it("leaves out the dollar cash of a peso bond paid for in dollars, and reads a letter footnote", () => {
    const [row] = parseAuctionResult(`<p>13 de junio de 2025</p><table><tr><td>Instrumentos denominados en pesos</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Precio / TEM de Corte por cada VNO $ 1.000</td><td>TIREA</td></tr>
<tr><td>BONO DEL TESORO NACIONAL EN PESOS A TASA FIJA CON VENCIMIENTO 30 DE MAYO DE 2030 (TY30P - reapertura)</td><td>$ 1.199.782</td><td>$ 543.807</td><td>USD 500 (a)</td><td>$ 1.090,00 (b)</td><td>28,46%</td></tr></table>`).rows;
    assert.deepEqual([row?.currency, row?.cash, row?.price, row?.effectiveRate], ["ARS", null, 1090, 28.46]);
  });

  it("splits 2025's shared \"Precio / TEM\" and \"Precio / Margen\" columns by what each cell holds", () => {
    const rows = parseAuctionResult(`<p>13 de junio de 2025</p><table><tr><td>Instrumentos denominados en pesos</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Precio / TEM de Corte por cada VNO $ 1.000</td><td>TIREA</td></tr>
<tr><td>LETRA DEL TESORO NACIONAL CAPITALIZABLE EN PESOS CON VENCIMIENTO 10 DE JULIO DE 2025 (S10L5 - nueva)</td><td>$ 3.132.361</td><td>$ 2.826.144</td><td>$ 2.826.144</td><td>2,58% (1)</td><td>35,75%</td></tr>
<tr><td>LETRA DEL TESORO NACIONAL CAPITALIZABLE EN PESOS CON VENCIMIENTO 15 DE AGOSTO DE 2025 (S15G5 - reapertura) (2)</td><td>$ 1.214.636</td><td>$ 814.692</td><td>$ 1.138.940</td><td>$ 1.398,00</td><td>36,11%</td></tr></table>
<table><tr><td>Instrumentos a tasa TAMAR</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Precio / Margen de Corte por cada VNO $ 1.000</td></tr>
<tr><td>LETRA DEL TESORO NACIONAL EN PESOS A TASA TAMAR CON VENCIMIENTO 10 DE NOVIEMBRE DE 2025 (M10N5 - nueva)</td><td>$ 1.311.844</td><td>$ 1.149.492</td><td>$ 1.149.492</td><td>6,00%</td></tr></table>`).rows;
    assert.deepEqual(
      rows.map((row) => [row.ticker, row.price, row.monthlyRate]),
      [["S10L5", null, 2.58], ["S15G5", 1398, null], ["M10N5", null, null]],
    );
  });

  it("reads 2024's mixed rate columns row by row", () => {
    const rows = parseAuctionResult(`<p>29 de mayo de 2024</p><table><tr><td>Instrumentos denominados en pesos</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Tasa / Precio de Corte por cada VNO $ 1.000</td><td>TEM/TNA</td></tr>
<tr><td>LETRA DEL TESORO NACIONAL CAPITALIZABLE EN PESOS CON VENCIMIENTO 14 DE JUNIO DE 2024 (S14J4 - reapertura)</td><td>$ 9.863.776</td><td>$ 1.500.000</td><td>$ 1.520.715</td><td>$ 1.013,81</td><td>4,20% (**)</td></tr>
<tr><td>LETRA DEL TESORO NACIONAL CAPITALIZABLE EN PESOS CON VENCIMIENTO 12 DE JULIO DE 2024 (S12L4 - nueva)</td><td>$ 4.021.178</td><td>$ 1.000.000</td><td>$ 1.000.000</td><td>3,57% (**)</td><td>43,14%</td></tr></table>
<table><tr><td>Instrumentos denominados en pesos</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Precio de Corte por cada VNO $ 1.000</td><td>TEM / TNA / YIELD</td></tr>
<tr><td>LETRA DEL TESORO NACIONAL EN PESOS AJUSTADA POR CER A DESCUENTO CON VENCIMIENTO 20 DE MAYO DE 2024 (X20Y4 - nueva);</td><td>$ 1.715.152</td><td>$ 1.003.937</td><td>$ 1.586.220</td><td>$ 1.580,00</td><td>-108,32% (2)</td></tr>
<tr><td>BONO DEL TESORO NACIONAL EN PESOS CERO CUPÓN CON AJUSTE POR CER VENCIMIENTO 30 DE JUNIO 2026 (TZX26 - nuevo);</td><td>$ 2.041.826</td><td>$ 1.145.579</td><td>$ 1.202.858</td><td>$ 1.050,00</td><td>-1,97% (1)</td></tr></table>`).rows;
    assert.deepEqual(
      rows.map((row) => [row.ticker, row.price, row.monthlyRate, row.nominalRate, row.effectiveRate]),
      [
        ["S14J4", 1013.81, 4.2, null, null],
        ["S12L4", null, 3.57, 43.14, null],
        ["X20Y4", 1580, null, -108.32, null],
        ["TZX26", 1050, null, null, -1.97],
      ],
    );
    const [dotted] = parseAuctionResult(`<table><tr><td>Instrumentos denominados en pesos</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Precio de Corte por cada VNO $ 1.000 / TEM de corte</td><td>TNA/ TEM</td></tr>
<tr><td>LETRA DEL TESORO NACIONAL CAPITALIZABLE EN PESOS CON VENCIMIENTO 18 DE JUNIO DE 2025 (S18J5 – nueva)</td><td>$ 1.869.040</td><td>$ 1.588.534</td><td>3.95% (**)</td><td>56,86%</td></tr></table>`).rows;
    assert.deepEqual([dotted?.monthlyRate, dotted?.nominalRate], [3.95, 56.86]);
    const [bote] = parseAuctionResult(`<table><tr><td>Instrumento</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Precio de Corte por cada VNO 1.000 / Tasa de Corte</td><td>TNA (**)</td></tr>
<tr><td>BONOS DEL TESORO NACIONAL EN PESOS VENCIMIENTO 23 DE MAYO DE 2027 (BOTE 27) (TY27P - nuevo)</td><td>$ 466.053</td><td>$ 466.053</td><td>43,25%</td><td>43,25%</td></tr></table>`).rows;
    assert.deepEqual([bote?.monthlyRate, bote?.nominalRate], [null, 43.25]);
  });

  it("reads which rate a marked cell is from the page's footnotes", () => {
    const rows = parseAuctionResult(`<p>27 de noviembre de 2024</p><table><tr><td>Instrumentos denominados en pesos</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Precio de Corte por cada VNO $ 1.000 / TEM de corte</td><td>TNA</td></tr>
<tr><td>BONO DEL TESORO NACIONAL CAPITALIZABLE EN PESOS CON VENCIMIENTO 17 DE OCTUBRE DE 2025 (T17O5 - reapertura)</td><td>$ 793.148</td><td>$ 710.915</td><td>$ 1.197,50</td><td>2,70% (2)</td></tr>
<tr><td>BONO DEL TESORO NACIONAL EN PESOS CON VENCIMIENTO 23 DE AGOSTO DE 2025 (TG25 -reapertura)</td><td>$ 91.324</td><td>$ 68.985</td><td>$ 3.956,30</td><td>-23,39% (***)</td></tr></table>
<p>(*) Montos expresados en millones.</p><p>(2) Representa la tasa efectiva mensual al precio de corte. El BONCAP T17O5 capitaliza a una TEM de 3,90%.</p><p>(***)Representa el rendimiento semestral anualizado.</p>`).rows;
    assert.deepEqual(
      rows.map((row) => [row.ticker, row.monthlyRate, row.nominalRate, row.semiannualYield]),
      [["T17O5", 2.7, null, null], ["TG25", null, null, -23.39]],
    );
    // A floating bond's semiannual yield is not a cut rate.
    assert.equal(cutAnnualRate({ ...rows[1]!, date: "2024-11-27", url: "u" }), null);
  });

  it("finds the result pages the listing links, including 2024's announcements", () => {
    const links = auctionResultLinks(`<a href="/noticias/resultado-de-la-licitacion-de-lecap">a</a>
<a href="/noticias/anuncio-del-ministerio-de-economia-resultados-de-la-licitacion-de-lecer-y-boncer">b</a>
<a href="/noticias/anuncio-de-la-secretaria-de-finanzas-resultado-de-la-licitacion-de-lecap-bono-dolar-linked">c</a>
<a href="/noticias/anuncio-de-la-secretaria-de-finanzas-llamado-a-licitacion-de-lecap">d</a>`);
    assert.deepEqual(
      links.map((link) => link.replace("https://www.argentina.gob.ar/noticias/", "")),
      [
        "resultado-de-la-licitacion-de-lecap",
        "anuncio-del-ministerio-de-economia-resultados-de-la-licitacion-de-lecer-y-boncer",
        "anuncio-de-la-secretaria-de-finanzas-resultado-de-la-licitacion-de-lecap-bono-dolar-linked",
      ],
    );
  });

  it("takes a 2020 letter's CER adjustment from the page's lead when its row does not say it", () => {
    const rows = parseAuctionResult(`<p>11 de mayo de 2020</p><p>LETRAS DEL TESORO EN PESOS A DESCUENTO vto. 13 de julio de 2020 (nueva) y LETRAS DEL TESORO EN PESOS A DESCUENTO AJUSTADAS POR CER vto. 13 de octubre de 2020 (nueva)</p>
<table><tr><td>Instrumento</td><td>VNO adjudicado (millones de $)</td><td>Precio de corte</td><td>TNA</td></tr>
<tr><td>LETRAS A DESCUENTO Vto 13-07-20</td><td>13.000</td><td>$ 954,50</td><td>28,52%</td></tr>
<tr><td>LETRAS A DESCUENTO vto 13-10-20</td><td>1.000</td><td>$ 991,74</td><td>2,00%</td></tr></table>`).rows;
    assert.deepEqual(rows.map((row) => [row.ticker, row.kind]), [["LETRA 20-07-13", "fixed"], ["LETRA 20-10-13", "cer"]]);
  });

  it("dates a page by its <time>, not by a maturity in its title", () => {
    const result = parseAuctionResult(`<html><head><title>Resultado de licitación del Bono del Tesoro Nacional en dólares estadounidenses 6,50% con vencimiento 30 de noviembre de 2029</title></head><body><time datetime="">10 de diciembre de 2025</time><p>Se recibieron ofertas.</p></body></html>`);
    assert.equal(result.date, "2025-12-10");
    assert.equal(parseAuctionResult(`<title>Con vencimiento 30 de noviembre de 2029</title><p>14 de enero de 2021</p>`).date, "2021-01-14");
  });

  it("keeps a table printed twice once, and takes 'Dólar Linked' from the table's header", () => {
    const table = `<table><tr><td>Instrumentos ajustados por CER</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Precio de corte por cada VNO $ 1.000</td><td>TIREA</td></tr>
<tr><td>BONO DEL TESORO NACIONAL EN PESOS CERO CUPÓN CON AJUSTE POR CER VENCIMIENTO 30 DE JUNIO 2027 (TZX27 – reapertura)</td><td>$ 235.911</td><td>$ 219.349</td><td>$ 3.190,00</td><td>7,19%</td></tr></table>`;
    const linked = `<table><tr><td>Instrumentos Dólar Linked</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Precio de corte por cada VNO USD 1.000</td><td>TIREA</td></tr>
<tr><td>BONO DEL TESORO NACIONAL EN DOLARES ESTADOUNIDENSES CERO CUPON CON VENCIMIENTO 30 DE JUNIO DE 2027 (TZV27 - nuevo)</td><td>USD 168</td><td>USD 118</td><td>USD 904,00</td><td>7,81%</td></tr></table>`;
    const rows = parseAuctionResult(`<p>25 de febrero de 2026</p>${table}${table}${linked}`).rows;
    assert.deepEqual(rows.map((row) => [row.ticker, row.kind, row.currency]), [["TZX27", "cer", "ARS"], ["TZV27", "linked", "USD"]]);
  });

  it("reads 2026's '(nuevo – TZXS7)' and leaves out a buyback paid in new bonds", () => {
    const result = parseAuctionResult(`<p>27 de marzo de 2026</p><table><tr><td>Instrumentos ajustados por CER</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Precio de corte por cada VNO $ 1.000</td><td>TIREA</td><td>VNO Total en Circulación (*)</td></tr>
<tr><td>BONO DEL TESORO NACIONAL EN PESOS CERO CUPÓN CON AJUSTE POR CER VENCIMIENTO 30 DE SEPTIEMBRE DE 2027 (nuevo – TZXS7)</td><td>$ 1.536.050</td><td>$ 1.218.541</td><td>$ 1.141.163</td><td>$ 936,50</td><td>4,47%</td><td>$ 1.218.541</td></tr></table>
<table><tr><td>Detalle Nuevos Instrumentos</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Equivalente (*)</td><td>Margen / Precio de Corte por cada VNO $ 1.000</td><td>TIREA</td><td>VNO a rescatar de BONCER TZX26</td></tr>
<tr><td>BONO DEL TESORO NACIONAL EN PESOS A TASA TAMAR CON VENCIMIENTO 31 DE AGOSTO DE 2027 (nuevo - OPCIÓN 1 – TMG27)</td><td>$ 1.171.684</td><td>$ 1.171.673</td><td>$ 1.171.673</td><td>6,00%</td><td>38,65%</td><td>$ 317.068</td></tr></table>`);
    assert.deepEqual(result.rows.map((row) => [row.ticker, row.issue, row.offered, row.effectiveRate]), [["TZXS7", "nueva", 1536050, 4.47]]);
  });

  it("keeps 2026's CER / TAMAR duals in pesos and leaves out a conversion paid with another instrument", () => {
    const [dual] = parseAuctionResult(`<p>11 de diciembre de 2026</p><table><tr><td>INSTRUMENTOS DUAL CER / TAMAR</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Precio de Corte por cada VNO $ 1.000</td><td>TIREA</td></tr>
<tr><td>BONO DEL TESORO NACIONAL EN PESOS DUAL CER / TAMAR CON VENCIMIENTO 15 DE DICIEMBRE DE 2028 (TXMD8 - reapertura)</td><td>$ 2.784.917</td><td>$ 2.703.409</td><td>$ 2.600.680</td><td>$ 962,00</td><td>8,20%</td></tr></table>`).rows;
    assert.deepEqual([dual?.kind, dual?.currency, dual?.effectiveRate], ["dual", "ARS", 8.2]);
    // A 2020 row gives no offered amount, so it is left out of demand.
    assert.deepEqual(auctionDemand(readAuctionResults(packAuctionResults([{ url: "u", result: { date: "2020-06-10", rows: [{ ...dual!, offered: null }] } }], "t", "l"))), []);
    // 2023's dual names never say "dólar", and the bond is in dollars.
    const [old] = parseAuctionResult(`<p>21 de noviembre de 2023</p><table><tr><td>Instrumentos denominados en pesos</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Precio de Corte por cada VNO USD 1.000</td><td>TNA</td></tr>
<tr><td>BONO DE LA NACION ARGENTINA EN MONEDA DUAL VENCIMIENTO 30 DE JUNIO DE 2024 (TDJ24 - reapertura)</td><td>USD 500</td><td>USD 400</td><td>$ 140.000</td><td>USD 1.010,00</td><td>-40,10%</td></tr></table>`).rows;
    assert.deepEqual([old?.kind, old?.currency], ["dual", "USD"]);
    const [day] = auctionDemand(readAuctionResults(packAuctionResults([{ url: "u", result: { date: "2026-12-11", rows: [dual!] } }], "t", "l")));
    assert.equal(day?.cash, 2600680);
    const conversion = parseAuctionResult(`<p>20 de octubre de 2026</p><table><tr><td>Detalle del Instrumento a ser suscriptos con LELINK D30O6</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Precio de Corte por cada VNO USD 1.000</td></tr>
<tr><td>LETRA DEL TESORO NACIONAL VINCULADA AL DÓLAR ESTADOUNIDENSE CERO CUPÓN CON VENCIMIENTO 30 DE NOVIEMBRE DE 2026 (D30N6 - reapertura)</td><td>USD 2.829</td><td>USD 2.681</td><td>USD 992,07</td></tr></table>`);
    assert.deepEqual(conversion.rows, []);
  });

  it("reads the December 2023 shape: footnote marks, and one TEM / YIELD column for bills and bonds", () => {
    const [bill, bond] = parseAuctionResult(`<p>20 de diciembre de 2023</p><table><tr><td>Instrumentos denominados en pesos</td><td>VNO Ofertado (*)</td><td>VNO Adjudicado (*)</td><td>Valor Efectivo Adjudicado (*)</td><td>Factor de Prorrateo</td><td>Precio de Corte por cada VNO $ 1.000</td><td>TEM / YIELD</td><td>VNO Total en Circulación (*)</td></tr>
<tr><td>LETRA DEL TESORO NACIONAL EN PESOS A DESCUENTO CON VENCIMIENTO 18 DE ENERO DE 2024 (S18E4 - nueva);</td><td>$ 11.722.123</td><td>$ 2.155.219</td><td>$ 2.000.000</td><td>39,39% (1)</td><td>$ 927,98</td><td>8,66% (3)</td><td>$ 2.155.219</td></tr>
<tr><td>BONO DEL TESORO NACIONAL EN PESOS AJUSTADO POR CER 4,25% VENCIMIENTO 14 DE FEBRERO DE 2025 (T2X5 – reapertura);</td><td>$ 1.322.329</td><td>$ 333.133</td><td>$ 893.630</td><td>11,16% (2)</td><td>$ 2.682,50</td><td>-15,95% (4)</td><td>$ 2.442.064</td></tr></table>`).rows;
    assert.deepEqual([bill?.ticker, bill?.monthlyRate, bill?.effectiveRate, bill?.offered], ["S18E4", 8.66, null, 11722123]);
    assert.deepEqual([bond?.ticker, bond?.kind, bond?.monthlyRate, bond?.effectiveRate], ["T2X5", "cer", null, -15.95]);
  });
});

describe("the packed auction results", () => {
  const pages = [
    { url: "https://www.argentina.gob.ar/noticias/resultado-a", result: parseAuctionResult(NEW) },
    { url: "https://www.argentina.gob.ar/noticias/resultado-b", result: parseAuctionResult(OLD) },
    // Before 2017 the dataset keeps nothing: no yearly page links to those communiqués.
    { url: "https://www.argentina.gob.ar/noticias/resultado-c", result: { date: "2016-06-10", rows: parseAuctionResult(OLD).rows } },
  ];
  const dataset = packAuctionResults(pages, "2026-12-20T00:00:00.000Z", "CC BY 4.0");

  it("keeps the pages from 2017 on, oldest first, and reads back every row with its auction day", () => {
    assert.deepEqual(
      dataset.pages.map((page) => page.date),
      ["2021-01-14", "2026-04-28"],
    );
    const cuts = readAuctionResults(JSON.parse(JSON.stringify(dataset)));
    assert.deepEqual(
      cuts.map((cut) => [cut.date, cut.ticker, cut.kind, cut.awarded]),
      [
        ["2021-01-14", "SM311", "fixed", 25548],
        ["2026-04-28", "S12J6", "fixed", 4937002],
        ["2026-04-28", "TZXS8", "cer", 1220149],
      ],
    );
    assert.equal(cuts[0]?.url, "https://www.argentina.gob.ar/noticias/resultado-b");
    assert.throws(() => readAuctionResults({ version: 2 }));
  });

  it("turns each printed rate into an effective annual rate", () => {
    const cuts = readAuctionResults(dataset);
    const tirea = cutAnnualRate(cuts[2]!);
    assert.equal(tirea?.basis, "tirea");
    assert.ok(Math.abs((tirea?.annual ?? 0) - 0.0841) < 1e-12);
    // 38.25% TNA over the 76 days from 14 January to 31 March.
    const tna = cutAnnualRate(cuts[0]!);
    assert.equal(tna?.basis, "tna");
    assert.equal(cutDays(cuts[0]!), 76);
    assert.ok(Math.abs((tna?.annual ?? 0) - ((1 + 0.3825 * (76 / 365)) ** (365 / 76) - 1)) < 1e-12);
    const tem = cutAnnualRate({ ...cuts[1]!, effectiveRate: null });
    assert.ok(Math.abs((tem?.annual ?? 0) - (1.021 ** 12 - 1)) < 1e-12);
  });

  it("adds up each auction day: offered against awarded, the cash, and the first issues", () => {
    const days = auctionDemand(readAuctionResults(dataset));
    assert.equal(days.length, 2);
    const last = days[1]!;
    assert.deepEqual([last.date, last.currency, last.offered, last.awarded, last.cash, last.instruments, last.fresh], ["2026-04-28", "ARS", 5422043 + 1354169, 4937002 + 1220149, 4937002 + 1036517, 2, 4937002]);
    assert.ok(Math.abs((last.cover ?? 0) - (5422043 + 1354169) / (4937002 + 1220149)) < 1e-12);
  });

  it("finds the communiqués an index page links to, and keeps each one under its own key", () => {
    // Same links as the crawler that stored the pages takes, so the keys match: none with a query.
    const html = `<a href="/noticias/resultado-de-la-licitacion-de-letras">a</a><a href="https://www.argentina.gob.ar/noticias/resultado-x">b</a><a href="/noticias/otra">c</a><a href="/noticias/resultado-y?page=2">d</a>`;
    assert.deepEqual(auctionResultLinks(html), ["https://www.argentina.gob.ar/noticias/resultado-de-la-licitacion-de-letras", "https://www.argentina.gob.ar/noticias/resultado-x"]);
    assert.equal(auctionResultKey("https://www.argentina.gob.ar/noticias/resultado-x"), "raw/research/licitaciones/resultados/noticias-resultado-x.html");
  });
});
