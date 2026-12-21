// Reads the Treasury auction communiqués of 2017 to March 2020, which were published as running text with no table:
// "Para las LECAPs con vencimiento 30 de abril de 2019 se adjudicó un total de VNO $ 25.000 millones, el precio de
// corte fue de $1.167,50 por cada VNO $1.000, lo cual representa una TNA de 39,79% y una TIREA de 46,14%."
// It gives the same rows as the table reader, so both feed one dataset. The figures are as printed: amounts in
// millions of face value, rates in percent. What a sentence does not say stays null.
import type { AuctionResult, AuctionResultKind, AuctionResultRow } from "./auction-results.js";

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

const ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  quot: '"',
  aacute: "á",
  eacute: "é",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  Aacute: "Á",
  Eacute: "É",
  Iacute: "Í",
  Oacute: "Ó",
  Uacute: "Ú",
  ntilde: "ñ",
  Ntilde: "Ñ",
  bull: "•",
};

/** The communiqué's own text: from "… informa" to the related news, with the page's typing slips mended. */
export function proseOf(html: string): string {
  const start = html.indexOf("<main");
  const end = html.indexOf("</main>");
  const main = (start >= 0 && end > start ? html.slice(start, end) : html).replace(/<(script|style)[\s\S]*?<\/\1>/gi, "");
  const plain = main
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&([a-zA-Z]+);/g, (whole, name: string) => ENTITIES[name] ?? whole)
    .replace(/\*\*/g, "")
    .replace(/\s+/g, " ");
  const from = plain.search(/(?:Ministerio|Secretar[ií]a) de [A-Za-zÁ-ú]+ informa/);
  const to = plain.search(/Noticias relacionadas/i);
  return plain
    .slice(from < 0 ? 0 : from, to > from ? to : undefined)
    // "millone s", "$ 978,0 4", "USD 960,2 5": a stray space inside a word or a figure.
    .replace(/millone s\b/g, "millones")
    .replace(/(\d,\d+) (\d)\b(?!\s*(?:d[ií]as|meses|%))/g, "$1$2")
    .replace(/t asa/g, "tasa")
    .trim();
}

/** "1.209", "18.223,4", "5,48", "41.73" (a decimal point, in a rate): a number in the Argentine way. */
function figure(raw: string, rate = false): number | null {
  const value = raw.replace(/\s/g, "").replace(/[.,]$/, "");
  if (rate && /^-?\d{1,3}\.\d{1,2}$/.test(value)) return Number(value);
  // "$ 1.042.41": a price with a point for its decimal mark too.
  if (/^\d{1,3}\.\d{3}\.\d{2}$/.test(value)) return Number(value.replace(".", ""));
  if (!/^-?\d{1,3}(?:\.\d{3})*(?:,\d+)?$|^-?\d+(?:,\d+)?$/.test(value)) return null;
  const number = Number(value.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(number) ? number : null;
}

const CURRENCY = String.raw`(USD|U\$S|\$)`;
const FIGURE = String.raw`(\d[\d.,]*)`;
const UNIT = String.raw`(mil millones|millones)?`;

function money(currency: string, raw: string, unit: string | undefined): { currency: "ARS" | "USD"; value: number } | null {
  const value = figure(raw);
  if (value == null) return null;
  return { currency: /USD|U\$S/.test(currency) ? "USD" : "ARS", value: unit?.toLowerCase() === "mil millones" ? value * 1000 : value };
}

function day(dayOfMonth: string, month: string, year: string): string | null {
  const number = MONTHS[month.toLowerCase()];
  return number ? `${year}-${number}-${dayOfMonth.padStart(2, "0")}` : null;
}

/** Every maturity the text names: "vencimiento 16 de agosto de 2019", "vto. 25/10/2019", "(11 de mayo de 2018)". */
function datesIn(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(/(\d{1,2}) de ([A-Za-zé]+) (?:de )?(\d{4})/gi)) {
    const iso = day(match[1]!, match[2]!, match[3]!);
    if (iso) found.push(iso);
  }
  for (const match of text.matchAll(/vto\.?\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})/gi)) {
    const year = match[3]!.length === 2 ? `20${match[3]}` : match[3]!;
    found.push(`${year}-${match[2]!.padStart(2, "0")}-${match[1]!.padStart(2, "0")}`);
  }
  return found;
}

const DAY_MS = 86_400_000;

/**
 * The maturity of an instrument named by its term ("las LETES a 210 días", "a 7 meses"): the date the page names
 * nearest to the auction day plus the term, settlement being a few days after the auction.
 */
function maturityFor(term: { days?: number; months?: number }, auction: string, candidates: string[]): string | null {
  const target = Date.parse(`${auction}T00:00:00Z`) + (term.days ?? (term.months ?? 0) * 30.44) * DAY_MS;
  const slack = term.days != null ? 10 : 20;
  let best: string | null = null;
  let distance = Infinity;
  for (const candidate of candidates) {
    const gap = Math.abs(Date.parse(`${candidate}T00:00:00Z`) - target) / DAY_MS;
    if (gap <= slack && gap < distance) {
      best = candidate;
      distance = gap;
    }
  }
  return best;
}

const plain = (text: string) => text.toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/**
 * The instrument family a description names: its short name in the communiqués ("LECAP", "BONCER"…), or "LETRA" and
 * "BONO" when it says only "Letras del Tesoro" or "Bonos". Bonds before letters: "BONOS … CON AJUSTE POR CER" is a
 * BONCER, "Letras … Ajustables por CER" a LECER.
 */
type Family = "LELINK" | "LECER" | "BONCER" | "BOTAPO" | "BOTE" | "BONTE" | "DUAL" | "BONAR" | "LEBAD" | "LECAP" | "LETES" | "BONO" | "LETRA";
const BONDS = new Set<Family>(["BONCER", "BOTAPO", "BOTE", "BONTE", "DUAL", "BONAR", "BONO"]);
function familyOf(described: string): Family | null {
  const upper = plain(described);
  if (/LELINK|VINCULAD/.test(upper)) return "LELINK";
  if (/LEBAD/.test(upper)) return "LEBAD";
  if (/BONTE/.test(upper)) return "BONTE";
  if (/MONEDA DUAL|\bDUAL\b/.test(upper)) return "DUAL";
  if (/BOTAPO|POLITICA MONETARIA/.test(upper)) return "BOTAPO";
  if (/BONCER|BONOS?\b[^.;]*\bCER\b/.test(upper)) return "BONCER";
  if (/LECER|LETRAS?\b[^.;]*\bCER\b/.test(upper)) return "LECER";
  if (/\bBOTE\b|BONOS? DEL TESORO[^.;]*TASA FIJA/.test(upper)) return "BOTE";
  if (/BONAR|BONOS? DE LA NACION[^.;]*BADLAR/.test(upper)) return "BONAR";
  if (/LECAP|CAPITALIZABLE/.test(upper)) return "LECAP";
  if (/LETES|LETRAS? DEL TESORO EN DOLARES|LETRA[^.;]*\bD[OÓ]LARES/.test(upper)) return "LETES";
  if (/\bBONOS?\b/.test(upper)) return "BONO";
  if (/\bLETRAS?\b/.test(upper)) return "LETRA";
  return null;
}

function kindOf(family: Family, described: string, clause: string, currency: "ARS" | "USD"): AuctionResultKind {
  if (family === "DUAL") return "dual";
  if (family === "LELINK") return "linked";
  if (family === "LECER" || family === "BONCER") return "cer";
  if (family === "BOTAPO" || family === "BONAR" || family === "LEBAD" || /BADLAR|TAMAR/.test(plain(described)) || /margen de corte/i.test(clause)) return "floating";
  if (currency === "USD") return "usd";
  return "fixed";
}

/**
 * A name for an instrument the communiqué gives no ticker for: a bond by its family and year, "BOTE 2020"; a letter by
 * its family and maturity, "LETES 19-08-16", or its term when no maturity is known, "LECAP 71d".
 */
function tickerOf(family: Family, described: string, matures: string | null, term: { days?: number; months?: number }, currency: "ARS" | "USD"): string {
  if (BONDS.has(family)) {
    const year = /\b(20\d{2})\b/.exec(described)?.[1] ?? matures?.slice(0, 4);
    return year ? `${family} ${year}` : family;
  }
  const letter = family === "LETES" && currency === "ARS" ? "LETRA" : family;
  const when = matures ? matures.slice(2) : term.days != null ? `${term.days}d` : term.months != null ? `${term.months}m` : null;
  return when ? `${letter} ${when}` : letter;
}

/**
 * The opening sentence often says what was bid for each instrument and when it matures, the sentence per instrument
 * then naming it only by family ("Para las LETES se adjudicó…"). Each amount goes with the instruments named after it
 * until the next amount; each date with the instrument named last before it.
 */
interface Bid {
  families: Family[];
  value: number | null;
  currency: "ARS" | "USD" | null;
  dates: Array<{ family: Family; iso: string }>;
}
const OPENING_TOKEN = new RegExp(
  [
    String.raw`(?<amount>VNO?\s*(?:USD|U\$S|\$)\s*\d[\d.,]*\s*(?:mil millones|millones)?)`,
    String.raw`(?<date>\d{1,2} de [A-Za-zé]+ (?:de )?\d{4}|vto\.?\s*\d{1,2}\/\d{1,2}\/\d{2,4})`,
    // A long name ends before its maturity, so that the date is a token of its own.
    String.raw`(?<family>LELINKs?|LECERs?|LECAPs?|LEBADs?|LETES|BONCER|BOTAPO|BONTE|BOTE|BONAR|(?:Letras?|BONOS?|Bonos?)(?:(?!\s(?:con vencimiento|vto|a \d)|\s\d{1,2} de )[^,.;(])*)`,
  ].join("|"),
  "g",
);
function bidsIn(opening: string): Bid[] {
  const bids: Bid[] = [];
  let current: Bid | null = null;
  for (const token of opening.matchAll(OPENING_TOKEN)) {
    const groups = token.groups!;
    if (groups.amount) {
      const parsed = /(USD|U\$S|\$)\s*(\d[\d.,]*)\s*(mil millones|millones)?/.exec(groups.amount)!;
      const amount = money(parsed[1]!, parsed[2]!, parsed[3]);
      current = { families: [], value: amount?.value ?? null, currency: amount?.currency ?? null, dates: [] };
      bids.push(current);
    } else if (groups.family) {
      const family = familyOf(groups.family);
      if (!family) continue;
      if (!current) {
        current = { families: [], value: null, currency: null, dates: [] };
        bids.push(current);
      }
      if (current.families[current.families.length - 1] !== family) current.families.push(family);
    } else if (groups.date && current && current.families.length > 0) {
      const family = current.families[current.families.length - 1]!;
      for (const iso of datesIn(groups.date)) current.dates.push({ family, iso });
    }
  }
  return bids.filter((bid) => bid.families.length > 0);
}

function rateAfter(clause: string, pattern: RegExp): number | null {
  const match = pattern.exec(clause);
  return match ? figure(match[1]!, true) : null;
}

/** The rates and the price one instrument's sentence gives. */
function ratesIn(clause: string) {
  return {
    price: (() => {
      const match = /precio (?:m[aá]ximo |m[ií]nimo )?(?:anunciado |de corte |de suscripci[oó]n |de adjudicaci[oó]n )?(?:sin intereses devengados )?(?:fue )?de:?\s*(?:USD|U\$S|\$)?\s*(\d[\d.,]*)\s*(?:por cada|\()/i.exec(clause);
      const value = match ? figure(match[1]!) : null;
      return value != null && value >= 50 ? value : null;
    })(),
    nominalRate:
      rateAfter(clause, /(?:\bTNA\b|T\.N\.A\.|tasa nominal anual)(?:\s*\([^)]*\))?\s*de\s*(-?\d[\d.,]*)\s*%/i) ??
      rateAfter(clause, /tasa de corte de\s*(-?\d[\d.,]*)\s*%\s*nominal anual/i),
    effectiveRate:
      rateAfter(clause, /(?:\bTIREA\b|tasa interna de retorno efectiva anual|tasa efectiva anual(?: sobre CER)?)\s*de\s*(-?\d[\d.,]*)\s*%/i) ??
      rateAfter(clause, /rendimiento equivalente a\s*(-?\d[\d.,]*)\s*%/i),
    semiannualYield:
      rateAfter(clause, /rendimiento (?:anual )?en base semestral(?: anualizado)?\s*de\s*(-?\d[\d.,]*)\s*%/i) ??
      rateAfter(clause, /\bYIELD de\s*(-?\d[\d.,]*)\s*%/i),
    monthlyRate: rateAfter(clause, /(-?\d[\d.,]*)\s*%\s*nominal mensual/i),
  };
}

function termIn(text: string): { days?: number; months?: number } {
  const days = /\ba (\d{1,4}) d[ií]as/.exec(text) ?? /\((\d{1,4}) d[ií]as de plazo/.exec(text);
  if (days) return { days: Number(days[1]) };
  const months = /\ba (\d{1,2}) meses/.exec(text);
  return months ? { months: Number(months[1]) } : {};
}

interface Found {
  described: string;
  clause: string;
  awarded: { currency: "ARS" | "USD"; value: number };
  offered: number | null;
}

const AWARDED = new RegExp(
  String.raw`(?:fueron adjudicados|se adjudic(?:ó|aron)(?: por licitaci[oó]n)?(?: un total de)?|la totalidad de lo licitado,|adjudic[aá]ndose(?: un total de)?)\s*(?:VNO?\s*)?${CURRENCY}\s*${FIGURE}\s*${UNIT}`,
  "i",
);
const OFFERED = new RegExp(
  String.raw`(?:se recibieron (?:\d[\d.]* )?(?:[oó]rdenes|ofertas)(?: por| de)?(?: un total(?: en conjunto)? de)?|ofertas por(?: un total de)?|monto de [oó]rdenes recibidas de)\s*(?:VNO?\s*)?${CURRENCY}\s*${FIGURE}\s*${UNIT}`,
  "i",
);

/** 2018 to March 2020: one sentence per instrument, "Para las …" or "De las ofertas recibidas de …". */
function clauses(text: string): Found[] {
  const starts = [...text.matchAll(new RegExp(CLAUSE_START.source, "g"))];
  const found: Found[] = [];
  for (const [at, start] of starts.entries()) {
    // The last sentence runs to the end of the text: stop it at the order count and the footnotes after it.
    const whole = text.slice(start.index!, starts[at + 1]?.index ?? text.length);
    const tail = whole.search(/\s(?:Se recibieron (?:un total de |entre todos los instrumentos )?\d|\[i+\]\s*Factor|\d\s+Factor de prorrateo)/);
    const clause = tail > 0 ? whole.slice(0, tail) : whole;
    const awarded = AWARDED.exec(clause);
    const amount = awarded ? money(awarded[1]!, awarded[2]!, awarded[3]) : null;
    const allTaken = /se adjudicaron en su totalidad/i.test(clause);
    const offered = OFFERED.exec(clause);
    const offer = offered ? money(offered[1]!, offered[2]!, offered[3] ?? "millones") : null;
    if (!amount && !(allTaken && offer)) continue;
    const described = clause.slice(start[0].length).split(/\s(?:se recibieron|se adjudic|fueron adjudicados|,)/)[0] ?? "";
    found.push({ described, clause, awarded: amount ?? offer!, offered: offer && offer.currency === (amount ?? offer).currency ? offer.value : null });
  }
  return found;
}

/**
 * 2017: the instruments one after another, "VN USD 400 millones a 210 días (11 de mayo de 2018) a una tasa nominal
 * anual de 2,83%", or "por VN $ 9.281 millones a 84 días (…) sobre un monto de órdenes recibidas de $ 13.254 millones,
 * a un precio de corte de 942,51 …". What was bid for each comes apart: "USD 2.073 millones para la Letra a 217 días".
 */
function listed(text: string): Found[] {
  const bids = new Map<number, number>();
  for (const bid of text.matchAll(/(USD|\$)\s*(\d[\d.,]*)\s*millones para la Letra a (\d{1,4}) d[ií]as/g)) {
    const value = figure(bid[2]!);
    if (value != null) bids.set(Number(bid[3]), value);
  }
  const found: Found[] = [];
  const item = new RegExp(
    String.raw`VNO?\s*${CURRENCY}\s*${FIGURE}\s*(mil millones|millones)\s*(?:de valor nominal\s*)?((?:(?:en|para|de)\s+(?:la reapertura de\s+)?(?:las\s+)?Letras del Tesoro\s*)?a\s*\d{1,4}\s*d[ií]as[^;•]*?)(?=;|•|,?\s(?:y )?(?:por )?VNO?\s*(?:USD|U\$S|\$)|\.\s+[A-ZÁÉÍÓÚ]|$)`,
    "gi",
  );
  for (const match of text.matchAll(item)) {
    const amount = money(match[1]!, match[2]!, match[3]);
    if (!amount) continue;
    const clause = match[4]!;
    const term = termIn(clause);
    const offered = OFFERED.exec(clause);
    const offer = offered ? money(offered[1]!, offered[2]!, offered[3] ?? "millones") : null;
    found.push({
      // "a 210 días (…)" or "en las Letras del Tesoro a 210 días (…)": the name is the letters and their term, said once.
      described: `Letras del Tesoro ${(clause.split(/\s(?:a una|sobre|,)/)[0] ?? "").replace(/^(?:en|para|de)\s+(?:la reapertura de\s+)?(?:las\s+)?Letras del Tesoro\s*/i, "")}`.trim(),
      clause,
      awarded: amount,
      offered: offer?.value ?? (term.days != null ? (bids.get(term.days) ?? null) : null),
    });
  }
  return found;
}

/**
 * Reads a prose communiqué. Swaps and conversions, which are paid for with other securities, give no rows; nor do
 * auctions declared void.
 */
/**
 * One instrument told in one sentence: "en la licitación de Letras del Tesoro en Dólares Estadounidenses a 217 días
 * de plazo, con vencimiento 16 de agosto de 2019 conducida en el día de la fecha, se recibieron … y se adjudicó …".
 * With no name in the text ("en la licitación del día de la fecha se recibieron…"), the page title names it.
 */
function single(text: string, title: string): Found[] {
  const awarded = AWARDED.exec(text);
  const amount = awarded ? money(awarded[1]!, awarded[2]!, awarded[3]) : null;
  const offered = OFFERED.exec(text);
  const offer = offered ? money(offered[1]!, offered[2]!, offered[3] ?? "millones") : null;
  const allTaken = /se adjudicaron en su totalidad/i.test(text);
  if (!amount && !(allTaken && offer)) return [];
  const named = /licitaci[oó]n (?:del d[ií]a de la fecha |de hoy |del hoy )?(?:de (?:las |los )?)?(.*?)(?:,? (?:conducida|realizada|efectuada)|,? se recibieron)/.exec(text)?.[1]?.trim() ?? "";
  // "…ofertas por un total de VNO $ 5.885 millones para los Bonos del Tesoro … (BOTE 2020), las cuales…"
  const later = /\b(?:para|por|de) (?:las|los|la|el) ((?:LE[A-Z]+|BO[A-Z]+|Letras?|Bonos?|BONOS?)\b[^,;]*)/.exec(text)?.[1] ?? "";
  const described = familyOf(named) ? named : familyOf(later) ? later : title;
  return [{ described, clause: text, awarded: amount ?? offer!, offered: offer && offer.currency === (amount ?? offer).currency ? offer.value : null }];
}

// A sentence of its own per instrument: "Para las LETES se adjudicó…", "Por último, para las…". The opening's own
// "…para la LETES con vencimiento…" is lowercase and is not one.
/**
 * 2017's bond told after the letters, named only in the lead: "El monto total de las órdenes recibidas en la
 * licitación de bonos alcanzó un valor nominal de $ 37.766 millones y se adjudicaron VN $ 29.399 millones a un precio
 * de corte de $ 1.060 …", the lead saying "… y VN $ 29.399 millones de los BONOS DEL TESORO EN PESOS A TASA DE
 * POLÍTICA MONETARIA".
 */
function bondsAfterLetters(text: string): Found[] {
  const told = /licitaci[oó]n de bonos alcanz[oó] un valor nominal de \$\s*(\d[\d.,]*)\s*millones y se adjudicaron VN\s*\$\s*(\d[\d.,]*)\s*millones(.*?)(?:\.\s|$)/.exec(text);
  if (!told) return [];
  const offered = figure(told[1]!);
  const awarded = figure(told[2]!);
  if (awarded == null) return [];
  // The capitals run on into the next amount ("…MONETARIA, VN USD 500 millones"): the name stops before it.
  const described = /\b(BONOS (?:DEL TESORO|DE LA NACI[OÓ]N)[A-ZÁÉÍÓÚ0-9 ,%]*)/.exec(text)?.[1]?.replace(/,?\s*(?:VN|VNO)\b.*$/, "").trim() ?? "BONOS";
  return [{ described, clause: told[3]!, awarded: { currency: "ARS", value: awarded }, offered }];
}

/**
 * The instrument's name for the table, out of the words that described it: no leading amount ("VN USD 450 millones de
 * las Letras…"), no sentence after it ("…de 2019). Se recibieron órdenes…") and no direct award told alongside it.
 */
function nameOf(described: string): string {
  return described
    .replace(/^(?:VNO?\s*)?(?:USD|U\$S|\$)\s*\d[\d.,]*\s*(?:mil millones|millones)?\s*(?:de|en)?\s*(?:las|los|la|el)?\s*/i, "")
    .replace(/\.\s+[A-ZÁÉÍÓÚ].*$/, "")
    .replace(/\s+y por adjudicaci[oó]n directa.*$/i, "")
    .trim();
}

/**
 * October 2020's one-instrument page, laid out as label and value: "BONO DEL TESORO NACIONAL VINCULADO AL DOLAR con
 * vencimiento 30 de noviembre de 2021 (nuevo) Cantidad de Ofertas Recibidas 1.362 Total VNO Ofertado en USD
 * 1.767.774.986 Tasa de Corte 0,10% Total VNO Adjudicado en USD 1.766.417.715 …". The amounts are in units.
 */
function labelled(text: string): Found[] {
  const offered = /Total VNO Ofertado en (USD|ARS)\s*(\d[\d.]*)/.exec(text);
  const awarded = /Total VNO Adjudicado en (USD|ARS)\s*(\d[\d.]*)/.exec(text);
  if (!offered || !awarded) return [];
  const described = /fecha:\s*(.*?)\s*Cantidad de Ofertas/.exec(text)?.[1] ?? "";
  const units = (raw: string) => Number(raw.replace(/\./g, "")) / 1e6;
  const currency = awarded[1] === "USD" ? "USD" : "ARS";
  const rate = /Tasa de Corte\s*(-?\d[\d.,]*)\s*%/.exec(text);
  return [
    {
      described,
      clause: rate ? `TNA de ${rate[1]}%` : "",
      awarded: { currency, value: Math.round(units(awarded[2]!) * 100) / 100 },
      offered: offered[1] === awarded[1] ? Math.round(units(offered[2]!) * 100) / 100 : null,
    },
  ];
}

const CLAUSE_START = /(?:\bPara|Por [uú]ltimo, para) (?:las|los|la|el) (?!(?:[oó]rdenes|ofertas|tramo|caso)\b)|De las ofertas recibidas de (?:las )?|En cuanto a(?:l| la| los| las)? /;

/**
 * Reads a prose communiqué. Swaps and conversions, which are paid for with other securities, give no rows; nor do
 * auctions declared void. Each row's maturity is the one its sentence names, else the one the opening sentence gives
 * for its family, else the date on the page nearest to the auction day plus its term.
 */
export function parseAuctionProse(html: string, date: string | null): AuctionResult {
  const text = proseOf(html);
  const title = (/<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").replace(/\|.*$/, "").replace(/\s+/g, " ").trim();
  const lead = text.slice(0, 400);
  if (!date || /\bcanje\b|conversi[oó]n|tramo por especie|tramo por efectivo y en especie|desierta/i.test(lead)) return { date, rows: [] };
  const found = clauses(text);
  // Early 2018 tells bonds in sentences and letters in a list on one page: take the listed ones the sentences miss.
  // Two letters can share an amount (VN USD 400 millones each): only what the sentences already told is left out.
  const told = (item: Found) => found.some((other) => other.awarded.currency === item.awarded.currency && other.awarded.value === item.awarded.value);
  const items = [...found, ...[...listed(text), ...bondsAfterLetters(text)].filter((item) => !told(item))];
  const all = items.length > 0 ? items : /Total VNO Adjudicado en/.test(text) ? labelled(text) : single(text, title);
  const firstClause = text.search(CLAUSE_START);
  const bids = found.length > 0 ? bidsIn(text.slice(0, firstClause < 0 ? text.length : firstClause)) : [];
  const candidates = [...datesIn(text), ...datesIn(title)].filter((iso) => iso > date);
  const families = all.map(({ described, awarded }) => {
    const family = familyOf(described) ?? familyOf(title) ?? "LETRA";
    // "Letras del Tesoro a 126 días" for VN USD: the dollar letters.
    return family === "LETRA" && awarded.currency === "USD" ? "LETES" : family;
  });
  const rows: AuctionResultRow[] = [];
  const seen = new Set<string>();
  for (const [at, { described, clause, awarded, offered }] of all.entries()) {
    const family = families[at]!;
    // A bond's sentence never gives a term; a term in it belongs to a letter told nearby.
    const term = BONDS.has(family) ? {} : termIn(described.length > 0 ? `${described} ${clause}` : clause);
    const named = datesIn(described).filter((iso) => iso > date)[0] ?? null;
    const opened = bids.flatMap((bid) => bid.dates.filter((dated) => dated.family === family && dated.iso > date).map((dated) => dated.iso));
    const matures =
      named ??
      (opened.length === 1 ? opened[0]! : null) ??
      (term.days != null || term.months != null ? maturityFor(term, date, opened.length > 1 ? opened : candidates) : null) ??
      (all.length === 1 ? ([...datesIn(clause), ...datesIn(title)].filter((iso) => iso > date)[0] ?? null) : null);
    // What was bid, when the sentence does not say: the opening's amount for this one instrument alone.
    const sameFamily = families.filter((other) => other === family).length;
    const bid = bids.find(
      (candidate) =>
        candidate.families.length === 1 &&
        candidate.families[0] === family &&
        candidate.currency === awarded.currency &&
        (sameFamily === 1 || (candidate.dates.length === 1 && candidate.dates[0]!.iso === matures)),
    );
    const bidFor = offered ?? bid?.value ?? null;
    const ticker = tickerOf(family, `${described} ${family === familyOf(title) ? title : ""}`, matures, term, awarded.currency);
    const key = `${ticker}|${awarded.value}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({
      ticker,
      name: nameOf(described),
      // A peso letter's title says what the sentence leaves out: "LETRAS DEL TESORO EN PESOS BADLAR + MARGEN".
      kind: kindOf(family, `${described} ${awarded.currency === "ARS" && (family === "LETES" || family === "LETRA") ? title : ""}`, clause, awarded.currency),
      currency: awarded.currency,
      matures,
      issue: /reapertura|ampliaci[oó]n/i.test(clause) ? "reapertura" : "",
      group: "",
      offered: bidFor != null && bidFor >= awarded.value * 0.999 ? bidFor : null,
      awarded: awarded.value,
      cash: null,
      outstanding: null,
      ...ratesIn(clause),
    });
  }
  return { date, rows };
}
