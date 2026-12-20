/**
 * Reads the result communiqué of a Treasury auction, the page the Secretaría de Finanzas publishes on argentina.gob.ar
 * the day of each auction. It has what the placements file does not: the cut price or cut rate of each instrument.
 * Amounts are as printed, in millions of the instrument's currency (the "(*)" of the page).
 */

export interface AuctionResultRow {
  ticker: string;
  /** "nueva" for a first issue, "reapertura" for more of one already out. */
  issue: string;
  /** The first header cell of the table the row is in: "Instrumento a Tasa Fija", "Instrumentos ajustados por CER"… */
  group: string;
  offered: number | null;
  awarded: number | null;
  cash: number | null;
  /** Cut price per 1,000 of face value. */
  price: number | null;
  /** Cut effective monthly rate (TEM), in percent. */
  monthlyRate: number | null;
  /** Annual nominal rate (TNA), in percent. */
  nominalRate: number | null;
  /** Effective annual rate (TIREA), in percent. */
  effectiveRate: number | null;
  /** Yield annualized from a semiannual rate ("Rendimiento Semestral Anualizado"), in percent: the CER bonds of 2023. */
  semiannualYield: number | null;
  outstanding: number | null;
}

export interface AuctionResult {
  /** The day printed under the title, ISO; null when the page has none. */
  date: string | null;
  rows: AuctionResultRow[];
}

const MONTHS: Record<string, string> = {
  enero: "01",
  febrero: "02",
  marzo: "03",
  abril: "04",
  mayo: "05",
  junio: "06",
  julio: "07",
  agosto: "08",
  septiembre: "09",
  setiembre: "09",
  octubre: "10",
  noviembre: "11",
  diciembre: "12",
};

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", quot: '"', lt: "<", gt: ">", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ntilde: "Ñ" };

function text(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&([a-zA-Z]+);/g, (whole, name: string) => ENTITIES[name] ?? whole)
    .replace(/\s+/g, " ")
    .trim();
}

/** "$ 5.422.043", "929,85", "38,25%", "USD 114": a number in the Argentine way. Null for an empty or dashed cell. */
function amount(cell: string): number | null {
  const digits = cell.replace(/USD|US\$|\$|%|\s/g, "");
  if (!/^-?[\d.]+(?:,\d+)?$/.test(digits)) return null;
  const value = Number(digits.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

function cells(row: string): string[] {
  return [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((match) => text(match[1] ?? ""));
}

export function parseAuctionResult(html: string): AuctionResult {
  const body = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "");
  const dated = /(\d{1,2}) de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre) de (\d{4})/i.exec(text(body));
  const date = dated ? `${dated[3]}-${MONTHS[dated[2]!.toLowerCase()]}-${dated[1]!.padStart(2, "0")}` : null;
  const rows: AuctionResultRow[] = [];
  for (const table of body.match(/<table[\s\S]*?<\/table>/gi) ?? []) {
    const lines = (table.match(/<tr[\s\S]*?<\/tr>/gi) ?? []).map(cells);
    const header = lines.findIndex((line) => line.some((cell) => /VNO Ofertado/i.test(cell)) && line.some((cell) => /Adjudicado/i.test(cell)));
    if (header < 0) continue;
    const head = lines[header]!;
    const column = (pattern: RegExp) => head.findIndex((cell) => pattern.test(cell));
    const at = {
      offered: column(/VNO Ofertado/i),
      awarded: column(/VNO Adjudicado/i),
      cash: column(/Efectivo Adjudicado/i),
      price: column(/Precio de corte/i),
      monthly: column(/TEM/i),
      nominal: column(/^TNA/i),
      effective: column(/TIREA/i),
      semiannual: column(/Rendimiento Semestral/i),
      outstanding: column(/Circulaci/i),
    };
    const value = (line: string[], index: number) => (index < 0 ? null : amount(line[index] ?? ""));
    for (const line of lines.slice(header + 1)) {
      // The dash is a hyphen in most communiqués and an en or em dash in some.
      const named = /\(([A-Z0-9]{3,8})\s*[-–—]\s*(nueva|reapertura)[^)]*\)/i.exec(line[0] ?? "");
      if (!named) continue;
      rows.push({
        ticker: named[1]!,
        issue: named[2]!.toLowerCase(),
        group: head[0] ?? "",
        offered: value(line, at.offered),
        awarded: value(line, at.awarded),
        cash: value(line, at.cash),
        price: value(line, at.price),
        monthlyRate: value(line, at.monthly),
        nominalRate: value(line, at.nominal),
        effectiveRate: value(line, at.effective),
        semiannualYield: value(line, at.semiannual),
        outstanding: value(line, at.outstanding),
      });
    }
  }
  return { date, rows };
}
