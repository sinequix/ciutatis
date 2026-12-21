import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseAuctionProse, proseOf } from "./auction-prose.js";

// Excerpts of the Treasury's result communiqués (argentina.gob.ar), as the pages wrap them.
const page = (title: string, body: string) => `<html><head><title>${title} | Argentina.gob.ar</title></head><body><main><h1>${title}</h1><p>${body}</p></main><p>Noticias relacionadas</p></body></html>`;
const pick = (rows: ReturnType<typeof parseAuctionProse>["rows"]) =>
  rows.map((row) => [row.ticker, row.kind, row.currency, row.matures, row.offered, row.awarded, row.price, row.nominalRate, row.effectiveRate]);

describe("the prose auction communiqués (2017 to March 2020)", () => {
  it("reads a one-instrument communiqué: what was bid and awarded, the cut price and both rates", () => {
    const html = page(
      "Resultado de la licitación de Letras del Tesoro",
      "Ministerio de Hacienda informa que en la licitación de Letras del Tesoro en Dólares Estadounidenses a 217 días de plazo, con vencimiento 16 de agosto de 2019 conducida en el día de la fecha, se recibieron 7.185 órdenes por un total de VNO USD 974 millones , y se adjudicó un total de VNO USD 950 millones al precio máximo de corte de USD 972,54 por cada VNO USD 1.000, lo cual representa una TNA de 4,75% y una TIREA de 4,79%. Para las ofertas del Tramo Competitivo se aplicó un prorrateo de 97,8173480922570%.",
    );
    assert.deepEqual(pick(parseAuctionProse(html, "2019-01-08").rows), [["LETES 19-08-16", "usd", "USD", "2019-08-16", 974, 950, 972.54, 4.75, 4.79]]);
  });

  it("takes each instrument's maturity and bid from the opening sentence when its own sentence names only the family", () => {
    const html = page(
      "Resultados de la licitación de LETES, LECAPs y LECER",
      "Ministerio de Hacienda informa que en la licitación del día de la fecha se recibieron ofertas por VNO USD 1.269 millones para la LETES con vencimiento 27 de septiembre de 2019; VNO $ 33.166 millones para las LECAPs con vencimiento 31 de mayo 2019 y 28 de febrero 2020; y VNO $ 27.016 millones de las LECER con vencimiento 31 de mayo de 2019 . Para las LETES se adjudicó un total de VNO USD 950 millones , el precio de corte fue de $973,94 por cada VNO $1.000, lo cual representa una TNA de 4,50% y una TIREA de 4,54% . Para las LECAPs a 98 días se adjudicó un total de VNO $22.230 millones , el precio de corte fue de $1.171,50 por cada VNO $1.000, lo cual representa una TNA de 38,01% y una TIREA de 43,55% . Para las LECAPs a 371 días se adjudicó un total de VNO $ 7.936 millones , el precio de corte fue de $990,34 por cada VNO $1.000, lo cual representa una TNA de 38,29% y una TIREA de 38,18% . Para las LECER se adjudicó un total de VNO $15 mil millones , el precio de corte fue de $990,00 por cada VNO $1.000, lo cual representa una TNA de 3,67% y una TIREA de 3,72% . Se recibieron un total de 11.208 órdenes de compra.",
    );
    assert.deepEqual(pick(parseAuctionProse(html, "2019-02-19").rows), [
      ["LETES 19-09-27", "usd", "USD", "2019-09-27", 1269, 950, 973.94, 4.5, 4.54],
      // Two LECAPs share one bid in the opening: neither gets it. Each term picks the nearer of the two maturities.
      ["LECAP 19-05-31", "fixed", "ARS", "2019-05-31", null, 22230, 1171.5, 38.01, 43.55],
      ["LECAP 20-02-28", "fixed", "ARS", "2020-02-28", null, 7936, 990.34, 38.29, 38.18],
      ["LECER 19-05-31", "cer", "ARS", "2019-05-31", 27016, 15000, 990, 3.67, 3.72],
    ]);
  });

  it("does not give a bond the term of a letter in the footnote after it", () => {
    const html = page(
      "Resultado de la licitación de Letras del Tesoro y Boncer",
      "Ministerio de Finanzas informa que en el día de la fecha se refinanciaron la totalidad de los vencimientos de Letras del Tesoro. Se adjudicaron por licitación VN USD 400 millones de las Letras del Tesoro en Dólares Estadounidenses a 364 días (con vencimiento el 26 de abril de 2019). Para las Letras del Tesoro en Dólares Estadounidenses a 364 días se recibieron órdenes por VN USD 458 millones de los cuales fueron adjudicados VN USD 400 millones a un precio de corte de USD 964,51 por cada VN USD 1.000, lo cual representa una tasa nominal anual de 3,69% . Adicionalmente, se adjudicaron por licitación VN $ 29.098 millones de BONOS DEL TESORO NACIONAL EN PESOS CON AJUSTE POR CER 4% 2025 (BONCER 2025) . Para los Boncer 2025 se recibieron órdenes por VN $ 32.326 millones de los cuales fueron adjudicados VN $ 29.098 millones a un precio de corte de $ 955,50 por cada VN $ 1.000, lo cual representa una tasa efectiva anual sobre CER de 4,81%. Se recibieron 4.673 órdenes de compra. [i] Factor de prorrateo del Tramo Competitivo para la Letra del Tesoro en Dólares a 364 días: 76,639080000%",
    );
    assert.deepEqual(pick(parseAuctionProse(html, "2018-04-25").rows), [
      ["LETES 19-04-26", "usd", "USD", "2019-04-26", 458, 400, 964.51, 3.69, null],
      ["BONCER 2025", "cer", "ARS", null, 32326, 29098, 955.5, null, 4.81],
    ]);
  });

  it("reads 2017's list of letters, two of the same amount, with the bids split by term", () => {
    const html = page(
      "Resultado de la licitación de Letras del Tesoro",
      "Ministerio de Finanzas informa que en el día de la fecha se refinanciaron la totalidad de los vencimientos de Letras del Tesoro. Se adjudicaron por licitación VN USD 450 millones en la reapertura de las Letras del Tesoro a 217 días (con vencimiento el 29 de junio de 2018) y VN USD 450 millones en la reapertura de las Letras del Tesoro a 357 días (con vencimiento el 16 de noviembre de 2018). El monto total de las órdenes recibidas para la licitación de Letras del Tesoro alcanzó un valor nominal de USD 3.243 millones , distribuido en USD 2.073 millones para la Letra a 217 días y USD 1.171 millones para la Letra a 357 días. Se recibieron 4.368 órdenes de compra.",
    );
    const { rows } = parseAuctionProse(html, "2017-11-22");
    assert.deepEqual(pick(rows), [
      ["LETES 18-06-29", "usd", "USD", "2018-06-29", 2073, 450, null, null, null],
      ["LETES 18-11-16", "usd", "USD", "2018-11-16", 1171, 450, null, null, null],
    ]);
    assert.deepEqual(rows.map((row) => row.issue), ["reapertura", "reapertura"]);
  });

  it("reads 2017's bond told after the letters, named only in the lead", () => {
    const html = page(
      "Resultado de la licitación de letras del tesoro y de bonos del tesoro en pesos a tasa de política monetaria",
      "Ministerio de Finanzas informa que en el día de la fecha se refinanciaron la totalidad de los vencimientos de Letras del Tesoro por USD 750 millones. Como resultado de las colocaciones del día de la fecha se adjudicaron VN USD 450 millones en Letras del Tesoro a 203 días (16 de marzo de 2018) y VN $ 29.399 millones de los BONOS DEL TESORO EN PESOS A TASA DE POLÍTICA MONETARIA. El monto total de las órdenes recibidas para las Letras del Tesoro alcanzó un valor nominal de USD 1.112 millones , distribuido en USD 1.112 millones para la Letra a 203 días. El monto total de las órdenes recibidas en la licitación de bonos alcanzó un valor nominal de $ 37.766 millones y se adjudicaron VN $ 29.399 millones a un precio de corte de $ 1.060 por cada VN $ 1.000 lo que representa un rendimiento de Tasa de Política Monetaria - 69 pb. Se recibieron en total 271 órdenes de compra.",
    );
    const { rows } = parseAuctionProse(html, "2017-08-23");
    assert.deepEqual(pick(rows), [
      ["LETES 18-03-16", "usd", "USD", "2018-03-16", 1112, 450, null, null, null],
      ["BOTAPO", "floating", "ARS", null, 37766, 29399, 1060, null, null],
    ]);
    // The name keeps the instrument's words, not the amount or the sentence around it.
    assert.deepEqual(rows.map((row) => row.name), ["Letras del Tesoro a 203 días (16 de marzo de 2018)", "BONOS DEL TESORO EN PESOS A TASA DE POLÍTICA MONETARIA"]);
  });

  it("names an instrument from the page title when the text does not, and reads a margin auction as floating", () => {
    const html = page(
      "Resultados de la licitación de LETRAS DEL TESORO EN PESOS BADLAR + MARGEN VTO. 22 DE JUNIO 2020",
      "Ministerio de Economía informa que en la licitación del día de la fecha se recibieron ofertas por un total de VNO $ 21.501 millones, de los que se adjudicó un total de VNO $ 18.846 millones, el margen de corte fue de 300 puntos básicos, lo cual representa una TNA de 44,76% y una TIREA de 49,80%. Se recibieron un total de 184 órdenes de compra.",
    );
    assert.deepEqual(pick(parseAuctionProse(html, "2019-12-20").rows), [["LETRA 20-06-22", "floating", "ARS", "2020-06-22", 21501, 18846, null, 44.76, 49.8]]);
  });

  it("reads October 2020's label-and-value page, whose amounts are in units", () => {
    const html = page(
      "Resultados de la licitación del Bono del Tesoro Nacional vinculado al dólar",
      'Ministerio de Economía informa los resultados de la licitación del día de la fecha: BONO DEL TESORO NACIONAL VINCULADO AL DOLAR con vencimiento 30 de noviembre de 2021 (nuevo) Cantidad de Ofertas Recibidas 1.362 Total VNO Ofertado en USD 1.767.774.986 Tasa de Corte 0,10% Total VNO Adjudicado en USD 1.766.417.715 Precio de emisión c/ VNO USD 100 A la par. 100%',
    );
    assert.deepEqual(pick(parseAuctionProse(html, "2020-10-06").rows), [["LELINK 21-11-30", "linked", "USD", "2021-11-30", 1767.77, 1766.42, null, 0.1, null]]);
  });

  it("reads a price printed with a point for its decimal mark", () => {
    const html = page(
      "RESULTADOS DE LA LICITACIÓN DE LETRAS DEL TESORO EN PESOS BADLAR PRIVADA + 175 pbs",
      "Ministerio de Economía informa que en la licitación del día de la fecha se recibieron 845 órdenes de compra por un total en conjunto de VNO $ 27.455 millones. Para las LEBAD Vto. 28 de mayo de 2020, se adjudicó un total de VNO $ 2.588 millones. El precio de corte fue de $ 1.042.41 por cada VNO $ 1.000, lo cual representa una TNA de 37,39% y una TIREA de 42,95%.",
    );
    assert.deepEqual(pick(parseAuctionProse(html, "2020-02-20").rows), [["LEBAD 20-05-28", "floating", "ARS", "2020-05-28", null, 2588, 1042.41, 37.39, 42.95]]);
  });

  it("gives no rows for a void auction or a swap", () => {
    assert.deepEqual(parseAuctionProse(page("Resultados", "Ministerio de Hacienda informa que la licitación del día de la fecha se ha declarado desierta."), "2019-08-28").rows, []);
    assert.deepEqual(
      parseAuctionProse(page("Resultado de la licitación de canje de LECAPS por nuevas LEBADS", "Ministerio de Economía informa el resultado de la licitación de canje de LECAPS por nuevas LEBADS: se adjudicaron VNO $ 1.000 millones."), "2020-01-20").rows,
      [],
    );
  });

  it("keeps only the communiqué's text: from the ministry's line to the related news, with no markup", () => {
    assert.equal(proseOf(page("T", "<strong>Ministerio de Hacienda informa</strong> que se adjudic** ó")), "Ministerio de Hacienda informa que se adjudic ó");
  });
});
