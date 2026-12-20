import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import {
  excelDate,
  packAuctions,
  parseColocaciones,
  readAuctions,
  type AuctionFile,
} from "./auctions.js";
import { inflateRaw } from "./inflate-node.js";
import { readWorkbook, readZip, type Sheet } from "./xlsx.js";

/** A zip holding the given files with method 0 (stored). The reader does not check CRCs, so they stay 0. */
function storedZip(files: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = Buffer.from(name);
    const data = Buffer.from(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    locals.push(local, nameBytes, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const centralBytes = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBytes, end]);
}

test("excelDate converts serials to ISO dates", () => {
  assert.equal(excelDate(46038), "2026-01-16");
  assert.equal(excelDate(45898), "2025-08-29");
});

test("readZip reads stored entries", () => {
  const zip = readZip(storedZip({ "a.txt": "hola", "dir/b.xml": "<x/>" }), inflateRaw);
  assert.deepEqual([...zip.keys()], ["a.txt", "dir/b.xml"]);
  assert.equal(new TextDecoder().decode(zip.get("a.txt")), "hola");
  assert.throws(() => readZip(new Uint8Array(10), inflateRaw), /Not a zip/);
});

test("readWorkbook places sparse cells, shared and inline strings, and entities", () => {
  const zip = storedZip({
    "xl/workbook.xml": '<workbook><sheets><sheet name="Datos &amp; más" sheetId="1" r:id="rId1"/></sheets></workbook>',
    "xl/_rels/workbook.xml.rels":
      '<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>',
    "xl/sharedStrings.xml":
      '<sst><si><t>uno</t></si><si><r><t>do</t></r><r><t xml:space="preserve">s &lt;2&gt;</t></r></si></sst>',
    "xl/worksheets/sheet1.xml":
      '<worksheet><sheetData><row r="2"><c r="B2" t="s"><v>1</v></c><c r="D2"><v>46038</v></c>' +
      '<c r="E2" t="inlineStr"><is><t>en línea</t></is></c></row><row r="3"><c r="A3" t="s"><v>0</v></c></row></sheetData></worksheet>',
  });
  const sheets = readWorkbook(zip, inflateRaw);
  assert.equal(sheets.length, 1);
  assert.equal(sheets[0]!.name, "Datos & más");
  assert.deepEqual(sheets[0]!.rows, [[], [null, "dos <2>", null, 46038, "en línea"], ["uno"]]);
});

const HEADER = [
  "Nombre del Instrumento",
  "Fecha de emisión",
  "Vencimiento",
  "Cupón/Ajuste de capital",
  "Amortización",
  "Tipo Moneda (*)",
  "Moneda de Origen (**)",
  "Fecha colocación/      liquidación",
  "Valor Nominal",
  "Valor Efectivo",
  "Precio de emisión c/1000",
  "Vida Promedio (días remanentes)",
  "Resolución",
  "Número",
];

function sheets(): Sheet[] {
  return [
    { name: "Portada", rows: [[null, "COLOCACIONES DE DEUDA 2026"]] },
    {
      name: "Letras",
      rows: [
        ["Emisiones de deuda pública"],
        [],
        HEADER,
        ["LECAP/$/27-02-2026", 45898, 46080, "3,95%", "x", "MONEDA NACIONAL", "ARP", 46038, 2370217.831039, 2849949.92004, 1202.4, 42, "RESOL", "41/2025"],
        ["LELINK/U$D/27-02-2026", 46038, 46080, "Cero cupón", "x", "MONEDA NACIONAL", "USD", 46038, 128.047343, 126.76687, 990, 42, "RESOL", "3/2026"],
        // text dates: one dd/mm/yyyy, one impossible date, one with a footnote mark
        ["LETES/$/28-2-2022", "17/12/2021", "31/11/2031", "a Descuento", "x", "MONEDA NACIONAL", "ARP", "31/12/2021(***)", 6464, 6081.65, 940.85, 59, "RESOL", 46],
        [],
        ["Total", null, null, null, null, null, null, null, 99999],
        ["(*) Refiere a la moneda de pago"],
        ["(**) Refiere a la moneda de denominación"],
      ],
    },
    {
      name: "Canjes - Conversiones",
      rows: [
        ["Emisiones"],
        ["Canje"],
        [],
        ["Nombre del Instrumento", "Fecha de emisión", "Vencimiento", "Cupón", "Amortización", "Tipo Moneda (*)", "Moneda de Origen (**)", "Fecha colocación/liquidación", "Valor Nominal", "Valor Técnico Adjudicado", "Precio de emisión c/1000", "Vida Promedio", "Norma", "Número"],
        ["BONCER/$/CER/30-06-2027", 46000, 46568, "c", "a", "MONEDA NACIONAL", "UCP", 46100, 500, 650, 1300, 1.5, "RESOL", 7],
        ["(*) Refiere a la moneda de pago"],
        [],
        ["Conversiones"],
        [],
        ["Nombre del Instrumento a entregar", "Fecha de emisión", "Vencimiento", "Cupón", "Amortización", "Tipo Moneda (*)", "Moneda de Origen (**)", "Fecha colocación/liquidación", "Valor Nominal a entregar nuevos instrumentos", "Instrumento  a dar de baja", "Valor a dar de baja", "Vida Promedio", "Resolución", "Número"],
        ["LELINK/U$D/30-01-2026", 45947, 46052, "Cero cupón", "a", "MONEDA NACIONAL", "USD", 46034, 2355.707035, "LELINK/U$D/16-01-2026", 2338.13, 0.05, "RESOL", "1/2026"],
      ],
    },
    {
      name: "Otras Operaciones",
      rows: [
        [],
        [],
        ["Nombre del Instrumento", "Fecha de emisión", "Vencimiento", "Cupón/Ajuste de capital", "Amortización", "Tipo Moneda (*)", "Moneda de Origen (**)", "Fecha colocación/liquidación", "Valor Nominal", "Vida Promedio", "Norma", "Número"],
        ["PAGARE CUT 2022-INTA", 44910, 45000, "Cupón cero", "a", "MONEDA NACIONAL", "ARP", 44910, 75000, 0.25, "DNU", 829],
      ],
    },
  ];
}

test("parseColocaciones maps columns by header text and skips notes, blanks and totals", () => {
  const records = parseColocaciones(sheets(), 2026);
  assert.equal(records.length, 6);

  const [lecap, lelink, letes, canje, conversion, pagare] = records;
  assert.equal(lecap!.instrument, "LECAP/$/27-02-2026");
  assert.equal(lecap!.family, "LECAP");
  assert.equal(lecap!.sheet, "letras");
  assert.equal(lecap!.settled, "2026-01-16");
  assert.equal(lecap!.issued, "2025-08-29");
  assert.equal(lecap!.matures, "2026-02-27");
  assert.equal(lecap!.price, 1202.4);
  assert.equal(lecap!.life, 42);
  assert.equal(lecap!.reopening, true);
  assert.equal(lelink!.currency, "USD");
  assert.equal(lelink!.reopening, false, "issued the day it settled");

  assert.equal(letes!.settled, "2021-12-31");
  assert.equal(letes!.issued, "2021-12-17");
  assert.equal(letes!.matures, null, "31/11/2031 is not a date");

  assert.equal(canje!.sheet, "canje");
  assert.equal(canje!.effective, 650);
  assert.equal(canje!.retired, undefined);

  assert.equal(conversion!.sheet, "conversion");
  assert.equal(conversion!.retired, "LELINK/U$D/16-01-2026");
  assert.equal(conversion!.retiredNominal, 2338.13);
  assert.equal(conversion!.effective, null);
  assert.equal(conversion!.price, null);

  assert.equal(pagare!.sheet, "otras");
  assert.equal(pagare!.family, "PAGARE CUT 2022-INTA");
  assert.equal(pagare!.effective, null);
  assert.equal(pagare!.life, 0.25);
});

test("pack then read returns the same records", () => {
  const records = parseColocaciones(sheets(), 2026);
  const files: AuctionFile[] = [{ year: 2026, file: "x.xlsx", cutoff: null, rows: records.length }];
  const dataset = packAuctions(records, files, "2026-12-19T00:00:00.000Z");
  assert.equal(dataset.version, 1);
  assert.equal(dataset.rows.length, records.length);
  const back = readAuctions(JSON.parse(JSON.stringify(dataset)));
  // Packing keeps 10 significant digits, so compare everything else exactly and the rounded numbers by value.
  assert.equal(back.length, records.length);
  records.forEach((r, i) => {
    const b = back[i]!;
    assert.deepEqual({ ...b, nominal: 0, effective: null }, { ...r, nominal: 0, effective: null });
    assert.equal(b.nominal, Number(r.nominal.toPrecision(10)));
  });
  const again = readAuctions(JSON.parse(JSON.stringify(packAuctions(back, files, dataset.generatedAt))));
  assert.deepEqual(again, back, "packing is stable");
  assert.throws(() => readAuctions({ version: 2 }), /version/);
  assert.throws(() => readAuctions({ ...dataset, rows: [["bad"]] }), /wrong length/);
});

const REAL_2026 =
  "/Users/tebayoso/code/ciutatis/workfiles/economy-research/raw/licitaciones/colocaciones_30-11-26.xlsx";

test("the 2026 file matches the cross-check against the communiqué of 2026-11-11", (t) => {
  if (!existsSync(REAL_2026)) {
    t.skip("the 2026 workbook is not downloaded");
    return;
  }
  const records = parseColocaciones(readWorkbook(readFileSync(REAL_2026), inflateRaw), 2026);
  const day = records.filter((r) => r.settled === "2026-11-13");
  const near = (a: number | null, b: number) => a !== null && Math.abs(a - b) < 0.01;

  assert.ok(
    day.some((r) => near(r.nominal, 2032261.65) && near(r.effective, 2154197.35) && r.price === 1060),
    "LECAP 29-01-2027",
  );
  const boncap = day.find((r) => r.instrument === "BONCAP/$/30-06-2027");
  assert.ok(boncap && near(boncap.nominal, 1223802.74) && boncap.price === 1320.17);
  const lelink = day.find((r) => r.instrument === "LELINK/U$D/15-01-2027");
  assert.ok(lelink && near(lelink.nominal, 767.91) && lelink.price === 992);
});
