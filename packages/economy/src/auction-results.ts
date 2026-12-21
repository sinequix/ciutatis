/**
 * Reads the result communiqué of a Treasury auction, the page the Secretaría de Finanzas publishes on argentina.gob.ar
 * the day of each auction. It has what the placements file does not: the cut price or cut rate of each instrument.
 * Amounts are as printed, in millions of the instrument's currency (the "(*)" of the page).
 */

/**
 * What an instrument pays, read from its published name: a fixed rate, CER (inflation), the official dollar
 * ("dollar linked"), the better of two ("dual"), a floating rate (BADLAR, TAMAR, the policy rate), or dollars.
 */
export type AuctionResultKind = "fixed" | "cer" | "linked" | "dual" | "floating" | "usd";

/** Which published rate a cell holds. */
type RateField = "monthly" | "nominal" | "effective" | "semiannual";
export const AUCTION_RESULT_KINDS: AuctionResultKind[] = ["fixed", "cer", "linked", "dual", "floating", "usd"];

export interface AuctionResultRow {
  ticker: string;
  /** The instrument's name as published, without the "(TICKER - nueva)" part. */
  name: string;
  kind: AuctionResultKind;
  /**
   * The currency of the face values (offered, awarded, outstanding): "USD" when the cells say so, the table is for
   * dollars, or the bond is dollar linked or dual. The cash of a dollar linked row is in pesos all the same.
   */
  currency: "ARS" | "USD";
  /** The maturity day the name gives ("VENCIMIENTO 31 DE MARZO DE 2021"), ISO; null when it gives only a month. */
  matures: string | null;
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
  // A few communiqués print a rate with a decimal point ("86.68%"): a point before one or two last digits of a
  // percentage is the decimal mark, not a thousands mark.
  // Footnote marks after the figure: "8,66% (3)", "39,39% (1)", "1.234 (*)", "$ 1.090,00 (b)", "3.95% (**)".
  const bare = cell.replace(/\((?:\d{1,2}|\*+|[a-z])\)\s*$/, "").replace(/\*+\s*$/, "");
  const point = /^\s*(-?\d{1,3})\.(\d{1,2})\s*%\s*$/.exec(bare);
  if (point) return Number(`${point[1]}.${point[2]}`);
  const digits = bare.replace(/USD|US\$|\$|%|\s/g, "");
  if (!/^-?[\d.]+(?:,\d+)?$/.test(digits)) return null;
  const value = Number(digits.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

/** Upper case without accents, for matching the published names. */
function plain(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
}

/**
 * Instruments whose communiqué name does not say what they pay. TG25 is the BONTE 2025, which pays the central
 * bank's policy rate: the 2023 communiqués call it only "BONO DEL TESORO NACIONAL EN PESOS".
 */
const FLOATING_TICKERS = new Set(["TG25", "BONTE 25"]);

export function resultKind(name: string, currency: "ARS" | "USD", ticker = ""): AuctionResultKind {
  if (FLOATING_TICKERS.has(ticker)) return "floating";
  const upper = plain(name);
  if (/\bDUAL\b/.test(upper)) return "dual";
  if (/VINCULAD[OA] AL DOLAR|DOLAR LINKED|\bLELINK\b/.test(upper)) return "linked";
  if (/\bCER\b|\bLECER\b|\bBONCER\b/.test(upper)) return "cer";
  if (/BADLAR|\bLEBADS?\b|TAMAR|TASA DE POLITICA MONETARIA|TASA VARIABLE/.test(upper)) return "floating";
  if (currency === "USD" || /EN DOLARES|\bLETES\b|\bUSD\b/.test(upper)) return "usd";
  return "fixed";
}

/**
 * "… VENCIMIENTO 31 DE MARZO DE 2021 (…)" -> 2021-03-31, and 2020's "vto. 31 de julio de 2020", "Vto 16-06-20";
 * null when the name gives no day.
 */
export function maturityOf(name: string): string | null {
  const upper = plain(name);
  const found = /(?:VENCIMIENTO(?: EL)?|VTO\.?)\s*(\d{1,2}) DE ([A-Z]+) (?:DE )?(\d{4})/.exec(upper);
  const month = found ? MONTHS[found[2]!.toLowerCase()] : undefined;
  if (found && month) return `${found[3]}-${month}-${found[1]!.padStart(2, "0")}`;
  const short = /VTO\.?\s*(\d{1,2})-(\d{1,2})-(\d{2})\b/.exec(upper);
  return short ? `20${short[3]}-${short[2]!.padStart(2, "0")}-${short[1]!.padStart(2, "0")}` : null;
}

function cells(row: string): string[] {
  return [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((match) => text(match[1] ?? ""));
}

export function parseAuctionResult(html: string): AuctionResult {
  const body = html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, "");
  // The page's <time> is its date; the first date in the text can be a maturity in the title ("Resultado de licitación
  // del Bono … con vencimiento 30 de noviembre de 2029"). Pages with no <time> fall back to the text.
  const spoken = /(\d{1,2}) de (enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre) de (\d{4})/i;
  const stamped = /<time[^>]*>([\s\S]*?)<\/time>/i.exec(body);
  const dated = (stamped ? spoken.exec(text(stamped[1] ?? "")) : null) ?? spoken.exec(text(body.replace(/<title[\s\S]*?<\/title>/i, "")));
  const date = dated ? `${dated[3]}-${MONTHS[dated[2]!.toLowerCase()]}-${dated[1]!.padStart(2, "0")}` : null;
  // The footnotes say which rate a marked cell is: "(1) Representa la Tasa Efectiva Mensual", "(2) Representa la Tasa
  // Nominal Anual", "(***) Representa el rendimiento semestral anualizado". From December 2023 one column holds several
  // rates, one per row, and the mark is what tells them apart.
  const notes = new Map<string, RateField>();
  for (const note of text(body).matchAll(/\((\d{1,2}|\*{2,4})\)\s*Representa (?:la |el )?([^.]{0,60})/gi)) {
    const says = note[2]!;
    const field: RateField | null = /tasa efectiva mensual/i.test(says)
      ? "monthly"
      : /tasa nominal anual/i.test(says)
        ? "nominal"
        : /semestral/i.test(says)
          ? "semiannual"
          : /TIREA|tasa interna|rendimiento/i.test(says)
            ? "effective"
            : null;
    if (field && !notes.has(note[1]!)) notes.set(note[1]!, field);
  }
  const noted = (cell: string): RateField | undefined => {
    const mark = /\((\d{1,2}|\*{2,4})\)\s*$/.exec(cell);
    return mark ? notes.get(mark[1]!) : undefined;
  };
  const rows: AuctionResultRow[] = [];
  for (const table of body.match(/<table[\s\S]*?<\/table>/gi) ?? []) {
    const lines = (table.match(/<tr[\s\S]*?<\/tr>/gi) ?? []).map(cells);
    // From 2021 a table has the offered and the awarded face value. 2020's cash auctions print only what was awarded,
    // with the cut price ("Instrumento | VNO adjudicado | Precio de corte | TNA | Nuevo VNO en circulación").
    const header = lines.findIndex(
      (line) =>
        (line.some((cell) => /VNO Ofertado/i.test(cell)) && line.some((cell) => /Adjudicado/i.test(cell))) ||
        (/^I ?nstrumentos?$/i.test(line[0] ?? "") && line.some((cell) => /VNO adjudicado/i.test(cell)) && line.some((cell) => /Precio de corte/i.test(cell))),
    );
    if (header < 0) continue;
    const awardedOnly = !lines[header]!.some((cell) => /VNO Ofertado/i.test(cell));
    // A basket ("canasta") is bid for as a whole and its rows list the parts with fewer cells: its columns do not
    // line up with the header, and its offered amount is the basket's, not each instrument's.
    if (lines[header]!.some((cell) => /canasta/i.test(cell))) continue;
    // A conversion pays with another instrument, not cash ("Detalle del Instrumento a ser suscriptos con LELINK
    // D30O6"): what is bid there is a swap, not demand for new debt, and its price is not a cut rate.
    // Nor a buyback paid in new bonds ("VNO a rescatar de BONCER TZX26", "Valor Efectivo Equivalente").
    if (lines[header]!.some((cell) => /suscript[oa]s? con|conversi[oó]n|canje|t[ií]tulos? elegibles?|a rescatar|efectivo equivalente/i.test(cell))) continue;
    const head = lines[header]!;
    const column = (pattern: RegExp) => head.findIndex((cell) => pattern.test(cell));
    const at = {
      offered: column(/VNO Ofertado/i),
      awarded: column(/VNO Adjudicado/i),
      cash: column(/Efectivo Adjudicado/i),
      // "Precio de corte", "Precio de adhesión", and from 2025 one column for two things: "Precio / TEM de corte",
      // "Precio / Margen de corte", "Margen / Precio de corte". Each cell says which it holds (see below).
      price: column(/precio/i),
      semiannual: column(/Rendimiento Semestral/i),
      outstanding: column(/Circulaci/i),
    };
    // A price column that can hold a rate instead ("Tasa / Precio de corte", "Precio / TEM de corte"): a cell with "%"
    // there is the monthly rate. In "Precio / Margen de corte" it is a margin over TAMAR or BADLAR, not a rate.
    const rateInPrice = at.price >= 0 && /tasa|\bTEM\b/i.test(head[at.price] ?? "");
    // The other rate columns, with the rates each can hold. Most hold one ("TEM", "TNA", "TIREA", "YIELD"); from
    // December 2023 some hold one of several, by row ("TEM / YIELD", "TEM / TNA / YIELD", "TEM/TNA", "TNA/ TEM").
    const rateColumns = head.flatMap((cell, index) => {
      if (index === at.price || index === at.semiannual || index === 0) return [];
      const holds = new Set<"monthly" | "nominal" | "effective">();
      if (/\bTEM\b/i.test(cell)) holds.add("monthly");
      if (/\bTNA\b/i.test(cell)) holds.add("nominal");
      if (/TIREA|YIELD(?!\s*\(TNA\))/i.test(cell)) holds.add("effective");
      return holds.size > 0 ? [{ index, holds }] : [];
    });
    const value = (line: string[], index: number) => (index < 0 ? null : amount(line[index] ?? ""));
    // A table for dollar instruments says so in its first header cell ("Instrumentos denominados en dólares").
    const dollarTable = /d[oó]lares/i.test(head[0] ?? "");
    for (const raw of lines.slice(header + 1)) {
      // Some pages split the instrument's name over two cells ("… 15 DE DICIEMBRE" | "DE 2028 (TXMD8 – reapertura)"),
      // which pushes every figure one column right: join them back.
      const marks = (cell: string | undefined) => /\([^)]*\b(?:nuev[oa]|reapertura)\b[^)]*\)/i.test(cell ?? "");
      const split = !marks(raw[0]) && marks(raw[1]);
      const line = split ? [`${raw[0]} ${raw[1]}`, ...raw.slice(2)] : raw;
      // "(S31O3 - nueva)", "( X18O3 - reapertura)", "(T3X5 - nuevo)", "(BONTE 25 -nuevo)", and from 2026 the other way
      // round, "(nuevo – TZXS7)": the dash is a hyphen in most communiqués and an en or em dash in some. The liquidity
      // letters (LELITE) and some 2026 letters have no ticker: "(nueva)".
      const first = /\(\s*([A-Z0-9]{2,8}(?: \d{2})?)\s*[-–—]\s*(nuev[oa]|reapertura)[^)]*\)/i.exec(line[0] ?? "");
      const after = first ? null : /\(\s*(nuev[oa]|reapertura)\s*[-–—]\s*([A-Z0-9]{2,8})\s*\)/i.exec(line[0] ?? "");
      const bare = first || after ? null : /\(\s*(nuev[oa]|reapertura)\s*\)/i.exec(line[0] ?? "");
      // 2020's tables: a ticker alone in brackets ("… vto. 1 de julio de 2020 (S01L0)"), or no bracket at all, only
      // the kind and the maturity ("LEDES Vto 16-06-20"); either way it is not said whether the issue is new.
      // From July 2020 the tables have the offered column too, with the same bare names ("… DE DICIEMBRE DE 2020
      // (X04D0)", "BONO … VINCULADO AL DÓLAR … vencimiento 29 de abril de 2022").
      const bareNames = awardedOnly || (date != null && date < "2021-01-01");
      const lone = first || after || bare || !bareNames ? null : /\(\s*([A-Z][A-Z0-9]{3,6})\s*\)/.exec(line[0] ?? "");
      const plainRow = !first && !after && !bare && !lone && bareNames && /^(?:LETRA|BONO|LE[A-Z]+|BON[A-Z]+)/i.test(line[0] ?? "") && maturityOf(line[0] ?? "") != null;
      if (!first && !after && !bare && !lone && !plainRow) continue;
      const named = (first ?? after ?? bare ?? lone)?.[0] ?? "";
      const tagged = first ? { ticker: first[1]! } : after ? { ticker: after[2]! } : lone ? { ticker: lone[1]! } : null;
      const issue = first ? first[2]!.toLowerCase().replace(/^nuevo$/, "nueva") : after || bare ? (after ?? bare)![1]!.toLowerCase().replace(/^nuevo$/, "nueva") : "";
      // An auction cannot award more than it was offered: a row that says so was read off the wrong columns.
      const offered = value(line, at.offered);
      const awarded = value(line, at.awarded);
      if (offered != null && awarded != null && awarded > offered * 1.001) continue;
      const name = (named ? (line[0] ?? "").replace(named, "") : (line[0] ?? "")).replace(/[;\s]+$/, "").trim();
      const printed = [at.offered, at.awarded].map((index) => (index < 0 ? "" : (line[index] ?? ""))).join(" ");
      const marked = /USD|US\$/.test(printed) || dollarTable ? "USD" : "ARS";
      const matures = maturityOf(name);
      // A letter with no ticker is named by its kind and maturity: "LELITE 23-06-16".
      // 2020's short names lead with the kind ("LEDES Vto 16-06-20", "LEBAD …"): that word, else LETRA or BONO.
      const lead = /^(LEDES|LEBADS?|LECER|LECAPS?|LELINK|BONCER|BONTE|LETES)\b/.exec(plain(name))?.[1];
      const ticker = tagged ? tagged.ticker : `${/LIQUIDEZ/.test(plain(name)) ? "LELITE" : (lead ?? (/^BONO/.test(plain(name)) ? "BONO" : "LETRA"))} ${matures?.slice(2) ?? "?"}`;
      // A table headed "Instrumentos Dólar Linked" says what its rows are, even where a name only says "en dólares".
      // 2020's short names do not say a letter is CER-adjusted ("LETRAS A DESCUENTO vto 13-10-20"); the page's lead
      // does ("… AJUSTADAS POR CER vto. 13 de octubre de 2020").
      const spelled = matures ? `${Number(matures.slice(8))} DE ${Object.keys(MONTHS).find((month) => MONTHS[month] === matures.slice(5, 7))?.toUpperCase()} DE ${matures.slice(0, 4)}` : null;
      const cerByLead = awardedOnly && spelled != null && new RegExp(`\\bCER\\b[^.;]{0,30}?VTO\\.?\\s*${spelled}`).test(plain(text(body)));
      const kind = /d[oó]lar linked/i.test(head[0] ?? "") && !/\bDUAL\b/.test(plain(name)) ? "linked" : cerByLead ? "cer" : resultKind(name, marked, ticker);
      // A dollar-linked note's face value is in dollars, even where the row prints no marker. A dual bond is in
      // dollars when one of its legs is the dollar: 2023's "BONO DUAL" / "EN MONEDA DUAL" (dollar linked or fixed),
      // whose names do not say "dólar". The CER / TAMAR duals of 2025 on are pesos, and their names say so.
      const currency = kind === "linked" || (kind === "dual" && !/\bCER\b|\bTAMAR\b/.test(plain(name))) ? "USD" : marked;
      const bond = /^BONO/i.test(name);
      const rates: Record<RateField, number | null> = { monthly: null, nominal: null, effective: null, semiannual: value(line, at.semiannual) };
      const priceCell = at.price < 0 ? "" : (line[at.price] ?? "");
      // 2022's "Precio de corte / Tasa de corte" gave a bond's annual rate there (BOTE 27: "43,25%").
      const priceRate = rateInPrice && /%/.test(priceCell) ? amount(priceCell) : null;
      if (priceRate != null) rates[noted(priceCell) ?? (Math.abs(priceRate) <= 15 ? "monthly" : "nominal")] = priceRate;
      for (const { index, holds } of rateColumns) {
        const rate = value(line, index);
        if (rate == null) continue;
        // One rate per cell: what its footnote says it is; else a bond's yield where the column can hold one; a
        // fixed-rate instrument's monthly rate when it is small enough to be monthly (2024's letters paid 2–10% a
        // month, 30–120% a year); else the annual rate.
        const which =
          noted(line[index] ?? "") ??
          (holds.size === 1
            ? [...holds][0]!
            : bond && holds.has("effective")
              ? "effective"
              : holds.has("monthly") && (!holds.has("nominal") || (kind === "fixed" && Math.abs(rate) <= 15))
                ? "monthly"
                : holds.has("nominal")
                  ? "nominal"
                  : "effective");
        rates[which] ??= rate;
      }
      rows.push({
        ticker,
        name,
        kind,
        currency,
        matures,
        issue,
        group: head[0] ?? "",
        offered,
        awarded,
        // The BONTE 2030, a peso bond, was paid for in dollars ("USD 500 (a)"): that cash is not in the row's pesos.
        cash: currency === "ARS" && /USD|US\$/.test(line[at.cash] ?? "") ? null : value(line, at.cash),
        // A price per 1,000 of face value has no "%" and is well above 50; in a shared column a cell with "%" is the
        // monthly rate or the margin instead.
        price: /%/.test(priceCell) || (amount(priceCell) ?? 0) < 50 ? null : amount(priceCell),
        monthlyRate: rates.monthly,
        nominalRate: rates.nominal,
        effectiveRate: rates.effective,
        semiannualYield: rates.semiannual,
        outstanding: value(line, at.outstanding),
      });
    }
  }
  // Some pages print a table twice (2026-02-25 repeats its CER bonds): a row is kept once.
  const seen = new Set<string>();
  const unique = rows.filter((row) => {
    const key = `${row.ticker}|${row.offered}|${row.awarded}|${row.price}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { date, rows: unique };
}

// ── Where the communiqués are kept, and the packed dataset the panel reads ──────────────────────────────────

export const AUCTION_RESULTS_SITE = "https://www.argentina.gob.ar";
/** The private bucket's folder for the communiqués, each page as it came. */
export const AUCTION_RESULTS_PREFIX = "raw/research/licitaciones/resultados";
/** The yearly pages that link to each result communiqué, up to 2023. From 2024 on, see AUCTION_RESULTS_LISTING. */
export const AUCTION_RESULT_INDEXES = [
  "/economia/licitaciones/2017",
  "/economia/licitaciones/2018",
  "/economia/licitaciones/2019",
  "/economia/licitaciones/2020",
  "/economia/finanzas/licitaciones-de-letras-y-bonos-del-tesoro/ano-2021",
  "/economia/finanzas/licitaciones-de-letras-y-bonos-del-tesoro/ano-2022",
  "/economia/finanzas/licitaciones-de-letras-y-bonos-del-tesoro/ano-2023",
  "/economia/finanzas/licitaciones-de-letras-y-bonos-del-tesoro/ano-2024",
  "/economia/finanzas/licitaciones-de-letras-y-bonos-del-tesoro/cronograma-2025",
  "/economia/finanzas/licitaciones-de-letras-y-bonos-del-tesoro/cronograma-2026",
];
/**
 * The first day the packed dataset keeps: the yearly pages start in 2017. Up to March 2020 the communiqués are running
 * text, read by `parseAuctionProse`; from April 2020 tables, read here. Those from 2021 on match the placements file
 * (same amounts, settled two days later).
 */
export const AUCTION_RESULTS_FROM = "2017-01-01";
export const AUCTION_RESULTS_SOURCE = "Secretaría de Finanzas, comunicados de resultado de cada licitación (argentina.gob.ar).";

/**
 * From 2024 on no yearly page links to the result communiqués: they are found in the Ministry of Economy's news
 * listing (/node/50691/noticias?page=N, newest first), whose pages are kept in the bucket under these keys, page 0
 * first. A listing page is a snapshot: the same communiqué moves to later pages as news is posted.
 */
export const AUCTION_RESULTS_LISTING = "/node/50691/noticias";
export function auctionListingKey(page: number): string {
  return `${AUCTION_RESULTS_PREFIX}/listing/economia-noticias-page-${page}.html`;
}

/** The bucket key of a page: its path, made safe for a key. */
export function auctionResultKey(address: string): string {
  const slug = address.replace(/^https?:\/\/[^/]+/, "").replace(/^\/+/, "").replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 150);
  return `${AUCTION_RESULTS_PREFIX}/${/^[A-Za-z0-9]/.test(slug) ? slug : `x${slug}`}.html`;
}

/** The result communiqués an index page links to, as full addresses. */
export function auctionResultLinks(html: string): string[] {
  const found = new Set<string>();
  // Most are "/noticias/resultado…"; a few in 2024 were announcements: "/noticias/anuncio-del-ministerio-de-economia-
  // resultados-de-la-licitacion-…", "/noticias/anuncio-de-la-secretaria-de-finanzas-resultado-de-la-licitacion-…".
  const page = /href="((?:https:\/\/www\.argentina\.gob\.ar)?\/noticias\/(?:resultado|anuncio-[^"#?]*?resultados?-de-la-licitacion)[^"#?]*)"/g;
  for (const match of html.matchAll(page)) {
    found.add(match[1]!.startsWith("http") ? match[1]! : `${AUCTION_RESULTS_SITE}${match[1]}`);
  }
  return [...found];
}

/** One instrument of one auction, with the auction day and the page it was read from. */
export interface AuctionCut extends AuctionResultRow {
  date: string;
  url: string;
}

const COLUMNS = [
  "page",
  "ticker",
  "name",
  "kind",
  "currency",
  "matures",
  "issue",
  "offered",
  "awarded",
  "cash",
  "price",
  "monthlyRate",
  "nominalRate",
  "effectiveRate",
  "semiannualYield",
  "outstanding",
] as const;

/** Columnar, like the placements file, so the JSON stays small. */
export interface AuctionResultsDataset {
  version: 1;
  generatedAt: string;
  source: string;
  license: string;
  from: string;
  pages: Array<{ date: string; url: string }>;
  columns: string[];
  rows: Array<Array<string | number | null>>;
}

export function packAuctionResults(pages: Array<{ url: string; result: AuctionResult }>, generatedAt: string, license: string): AuctionResultsDataset {
  const kept = pages
    .filter((page): page is { url: string; result: AuctionResult & { date: string } } => page.result.date != null && page.result.date >= AUCTION_RESULTS_FROM && page.result.rows.length > 0)
    .sort((x, y) => (x.result.date < y.result.date ? -1 : x.result.date > y.result.date ? 1 : x.url < y.url ? -1 : 1));
  const rows: AuctionResultsDataset["rows"] = [];
  kept.forEach((page, at) => {
    for (const row of page.result.rows) {
      rows.push(COLUMNS.map((column) => (column === "page" ? at : (row[column] ?? null))));
    }
  });
  return {
    version: 1,
    generatedAt,
    source: AUCTION_RESULTS_SOURCE,
    license,
    from: AUCTION_RESULTS_FROM,
    pages: kept.map((page) => ({ date: page.result.date, url: page.url })),
    columns: [...COLUMNS],
    rows,
  };
}

const KINDS = new Set<string>(AUCTION_RESULT_KINDS);

/** The rows of a packed dataset. Throws on a file that is not one; skips a row it cannot read. */
export function readAuctionResults(dataset: unknown): AuctionCut[] {
  const file = dataset as Partial<AuctionResultsDataset> | null;
  if (!file || file.version !== 1 || !Array.isArray(file.pages) || !Array.isArray(file.columns) || !Array.isArray(file.rows)) {
    throw new Error("not an auction results dataset");
  }
  const at = new Map(file.columns.map((column, position) => [column, position]));
  const cell = (row: unknown[], column: (typeof COLUMNS)[number]) => row[at.get(column) ?? -1];
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  const number = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null);
  const cuts: AuctionCut[] = [];
  for (const row of file.rows) {
    if (!Array.isArray(row)) continue;
    const page = file.pages[number(cell(row, "page")) ?? -1];
    const ticker = text(cell(row, "ticker"));
    const kind = text(cell(row, "kind"));
    const currency = text(cell(row, "currency"));
    if (!page || !ticker || !kind || !KINDS.has(kind) || (currency !== "ARS" && currency !== "USD")) continue;
    cuts.push({
      date: page.date,
      url: page.url,
      ticker,
      name: text(cell(row, "name")) ?? ticker,
      kind: kind as AuctionResultKind,
      currency,
      matures: text(cell(row, "matures")),
      issue: text(cell(row, "issue")) ?? "",
      group: "",
      offered: number(cell(row, "offered")),
      awarded: number(cell(row, "awarded")),
      cash: number(cell(row, "cash")),
      price: number(cell(row, "price")),
      monthlyRate: number(cell(row, "monthlyRate")),
      nominalRate: number(cell(row, "nominalRate")),
      effectiveRate: number(cell(row, "effectiveRate")),
      semiannualYield: number(cell(row, "semiannualYield")),
      outstanding: number(cell(row, "outstanding")),
    });
  }
  return cuts;
}

// ── Readings ───────────────────────────────────────────────────────────────────────────────────────────────

const DAY_MS = 86_400_000;

/** Days from the auction to the maturity; null when the name gives no day. */
export function cutDays(cut: Pick<AuctionCut, "date" | "matures">): number | null {
  if (!cut.matures) return null;
  const days = Math.round((Date.parse(`${cut.matures}T00:00:00Z`) - Date.parse(`${cut.date}T00:00:00Z`)) / DAY_MS);
  return days > 0 ? days : null;
}

/**
 * The cut rate as an effective annual rate (a fraction), and which printed figure it comes from. TIREA as printed;
 * TEM compounded over twelve months; a semiannual yield compounded twice; a TNA compounded over the days to maturity.
 * For CER instruments it is a rate over inflation, for dollar linked over the official dollar.
 */
export function cutAnnualRate(cut: AuctionCut): { annual: number; basis: "tirea" | "tem" | "semiannual" | "tna" } | null {
  if (cut.effectiveRate != null) return { annual: cut.effectiveRate / 100, basis: "tirea" };
  if (cut.monthlyRate != null) return { annual: (1 + cut.monthlyRate / 100) ** 12 - 1, basis: "tem" };
  // A floating-rate bond's semiannual yield is not its cut rate: the BONTE TG25 printed one of −23.39% (2024-03-21).
  if (cut.semiannualYield != null && cut.kind !== "floating") return { annual: (1 + cut.semiannualYield / 200) ** 2 - 1, basis: "semiannual" };
  const days = cutDays(cut);
  // A floating-rate bond cuts at a margin over its reference rate (TG25: −0.31%), printed where a TNA would be:
  // it is not a rate of its own.
  if (cut.kind === "floating" && cut.nominalRate != null && Math.abs(cut.nominalRate) < 10) return null;
  if (cut.nominalRate != null && days != null) return { annual: (1 + (cut.nominalRate / 100) * (days / 365)) ** (365 / days) - 1, basis: "tna" };
  return null;
}

/** One auction day in one currency: what was offered and what was awarded, in face value, and the cash raised. */
export interface AuctionDemand {
  date: string;
  currency: "ARS" | "USD";
  offered: number;
  awarded: number;
  /** Cash raised, where the communiqué prints it; on a dollar day only hard-dollar rows (dollar linked and dual are paid in pesos). */
  cash: number;
  /** Offered ÷ awarded, on face value: above 1 the Treasury turned bids away. */
  cover: number | null;
  instruments: number;
  /** Awarded face value of first issues. */
  fresh: number;
}

export function auctionDemand(cuts: AuctionCut[]): AuctionDemand[] {
  const days = new Map<string, AuctionDemand>();
  for (const cut of cuts) {
    // Demand needs what was offered: 2020's tables give only what was awarded, so they show in the cut rates alone.
    if (cut.offered == null) continue;
    const key = `${cut.date}|${cut.currency}`;
    const day = days.get(key) ?? { date: cut.date, currency: cut.currency, offered: 0, awarded: 0, cash: 0, cover: null, instruments: 0, fresh: 0 };
    day.offered += cut.offered ?? 0;
    day.awarded += cut.awarded ?? 0;
    // A dollar-linked or dollar dual instrument is paid in pesos: its cash is not in the face value's currency.
    if (!(cut.currency === "USD" && (cut.kind === "linked" || cut.kind === "dual"))) day.cash += cut.cash ?? 0;
    day.instruments += 1;
    if (cut.issue === "nueva") day.fresh += cut.awarded ?? 0;
    days.set(key, day);
  }
  return [...days.values()]
    .map((day) => ({ ...day, cover: day.awarded > 0 ? day.offered / day.awarded : null }))
    .sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.currency < y.currency ? -1 : 1));
}
