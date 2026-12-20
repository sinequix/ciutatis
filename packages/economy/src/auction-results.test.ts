import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseAuctionResult } from "./auction-results.js";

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
});
