import { dayNumber, isoDay } from "./pack.js";
import { sliceColumn, valueAt, type Points } from "./transform.js";
import type { Frequency } from "./types.js";

/**
 * What a card says, in words. A question about a card is read into one of a few readings, and the reading is written from
 * figures computed here over the series of the card. No model writes any of it, and nothing here says why a figure moved.
 * `assistant.ts` decides whether a message is such a question, and hands over the series and the dates it names.
 */

type Locale = "es" | "en";

export interface CardSeries {
  title: string;
  /** As it is written after a figure: "millones de USD", "% de la población". Empty for an account with no unit. */
  unit: string;
  frequency: Frequency;
  /** Each datum is what moved in its period (what was paid in the month), so data can be added up. */
  adds: boolean;
  /** Each datum is read next to its neighbours and not alone: one month against another says little of what is paid in a year. */
  averaged: boolean;
  /** The whole history, period by period, in the reading of the card. A running total is given as what each period adds. */
  history: Points;
  /** The name of the reading, when it is not the published value. */
  reading: string | null;
  /** The running total the card shows. */
  accrued: number | null;
}

/** First and last day of a stretch, both inside. */
export interface Stretch {
  from: string;
  to: string;
}

export interface DatesSaid {
  /** The period the question starts from ("desde 2022") or measures against ("que en 2022"). */
  base?: Stretch;
  /** The second of two periods ("entre 2022 y 2024"). Without it, the base is read against the latest data. */
  against?: Stretch;
  /** The period the question stays in: "en 2024", "del año". */
  within?: Stretch;
  /** The length of a stretch that ends at the last datum: "en el último año". */
  months?: number;
  /** The base is only a point to measure against, and not where a stretch starts. */
  than?: boolean;
  /** "¿En 2022 fue más que en 2024?": what the question holds is said of the first period. */
  ofBase?: boolean;
}

export type CardReading = "future" | "why" | "extremes" | "years" | "average" | "total" | "trend" | "change" | "at" | "last" | "summary";

export interface CardQuestion {
  reading: CardReading;
  high: boolean;
  low: boolean;
  /** Year by year, the averages and not the totals. */
  averages: boolean;
  /** What the question takes for granted or asks to confirm: that it is more now (1) or less (-1). */
  claim: 1 | -1 | null;
  dates: DatesSaid;
}

// ── The question ───────────────────────────────────────────────────────────

const has = (text: string, pattern: string): boolean => new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`).test(text);

/** Words a slip of the finger is read as, and the ones close to them that are words of their own. */
const MEANT = ["maximo", "minimo", "promedio", "tendencia", "subiendo", "bajando", "cuanto", "cuando", "antes", "ahora", "menos", "total", "average", "highest", "lowest", "trend"];
const THEIR_OWN = new Set([...MEANT, "menor", "meses", "bajado", "subido", "cuanta", "tantas", "ahorra", "ahorro", "maxima", "minima", "trends", "totals", "tanto", "canto", "manto", "metas"]);

function oneSlip(word: string, meant: string): boolean {
  if (Math.abs(word.length - meant.length) > 1) return false;
  let at = 0;
  while (at < word.length && word[at] === meant[at]) at += 1;
  const [a, b] = [word.slice(at), meant.slice(at)];
  return a.slice(1) === b.slice(1) || a.slice(1) === b || a === b.slice(1) || (a[0] === b[1] && a[1] === b[0] && a.slice(2) === b.slice(2));
}

/** The question with its slips read as what they are close to: "maxmo", "cunado", "promdio". */
export const withoutSlips = (text: string): string =>
  text.replace(/[a-z]{5,}/g, (word) => (THEIR_OWN.has(word) ? word : (MEANT.find((meant) => oneSlip(word, meant)) ?? word)));

const RISES = "subi(?:o|a|endo|do|mos|eron)|suben?|aument\\w*|crec\\w*|increment\\w*|en alza|para arriba|rose|risen?|rises|rising|up|increas\\w*|grew|grow\\w*|climb\\w*";
const FALLS = "baj(?:o|a|an|aba|aron|ando|ado|amos)|cay(?:o|endo|eron)|caen?|caido|disminu\\w*|reduj\\w*|reduc\\w*|en baja|para abajo|fell|fall(?:en|ing|s)?|drop(?:ped|ping|s)?|decreas\\w*|declin\\w*|down";
const LESS = "mas (?:baj|chic|barat)[oa]s?|menos|menor(?:es)?|less|lower|fewer|smaller|cheaper";
const MORE = "mas|mayor(?:es)?|more|higher|greater|bigger|larger";
const THEN = "antes|en ese entonces|en aquel entonces|before|back then|used to|previously|\\w+(?:abamos|iamos)|era|eran|habia";
const NOW = "ahora|hoy|actual(?:es|mente)?|now|today|currently|en este momento|nowadays";
const MOVING = "tendencia|cada vez (?:mas|menos)|more and more|less and less|suben?|baja|bajan|crecen?|caen?|subiendo|bajando|creciendo|cayendo|aumentando|disminuyendo|(?:viene|sigue|va|esta) (?:en alza|en baja|para arriba|para abajo)|trend\\w*|rising|falling|increasing|decreasing|growing|going (?:up|down)|climbing|dropping";
const HIGH = "maxim[oa]s?|picos?|records?|techo|peak\\w*|highest|maximum|(?:el|la|lo|los|las) (?:mas alt[oa]s?|mayor(?:es)?)|the (?:high|most|biggest|largest)|(?:mes|ano|dia|momento|cuando|when)(?: [a-z]+){0,4} (?:mas|most)";
const LOW = "minim[oa]s?|valle|lowest|minimum|trough|(?:el|la|lo|los|las) (?:mas baj[oa]s?|menor(?:es)?)|the (?:low|least|smallest)|(?:mes|ano|dia|momento|cuando|when)(?: [a-z]+){0,4} (?:menos|least)";
const AMOUNT = "cuant[oa]s?|por que|cuando|cual|como|how|why|when|what|which";

/** Whether the question has it that there is more now, or less. Null when it says neither, or both. */
function claimIn(text: string): 1 | -1 | null {
  // "¿No bajó?" is answered with the direction: a bare yes to it says two things.
  if (has(text, `${AMOUNT}|no|not|nunca|never|[a-z]+n[' ]t|mas o menos|more or less|menos o mas|less or more`)) return null;
  const less = new RegExp(`(?<![a-z0-9])(?:${LESS})(?![a-z0-9])`).exec(text);
  const more = new RegExp(`(?<![a-z0-9])(?:${MORE})(?![a-z0-9])`).exec(text);
  const said = less && more ? (less.index <= more.index ? less : more) : (less ?? more);
  if (said) {
    const way = said === less ? -1 : 1;
    const flip = (way === 1 ? -1 : 1) as 1 | -1;
    const than = /(?<![a-z])(?:que|than)(?![a-z])(.*)$/.exec(text.slice(said.index + said[0].length));
    // "Menos que ahora" is said of the past, so there is more now. "Menos que antes" and "menos que en 2022" are said of now.
    if (than) return has(than[1] ?? "", NOW) && !has(than[1] ?? "", "antes|before") ? flip : way;
    if (has(text, THEN)) return has(text, NOW) ? null : flip;
    return has(text, "fue|fueron|was|were") ? null : way;
  }
  const [up, down] = [has(text, RISES), has(text, FALLS)];
  return up === down ? null : up ? 1 : -1;
}

/** The reading a question asks for, or null when it asks for none of them. `text` is normalized and has no punctuation. */
export function readCardQuestion(said: string, dates: DatesSaid): CardQuestion | null {
  const text = said.replace(/(?<![a-z])(?:no (?:entiendo|entendi|comprendo|se(?! [a-z]+(?:o|io)(?![a-z]))|me queda claro)|mas o menos(?! que)|(?:al|por lo) menos|more or less(?! than)|at least)(?![a-z])/g, " ").replace(/\s+/g, " ").trim();
  const held = claimIn(text);
  const claim = held != null && dates.ofBase ? ((held === 1 ? -1 : 1) as 1 | -1) : held;
  const as = (reading: CardReading, more: Partial<CardQuestion> = {}): CardQuestion => ({ reading, high: false, low: false, averages: false, claim, dates, ...more });
  if (has(text, "va(?:n)? a (?:seguir|subir|bajar|pasar|crecer|caer|aumentar|ser|haber|llegar)|vamos a \\w+|(?:sub|baj|segu|aument|crec|pag|deb|lleg)(?:ir|ar|er)(?:a|an|emos)|futuro|will|going to|gonna|next (?:year|month)|(?:el|la) (?:ano|mes) que viene|proxim[oa]s?")) return as("future");
  if (has(text, "por ?que(?! (?:no )?(?:me|lo|la) )|a que se debe\\w*|motivos?|caus[ao]\\w*|razon(?:es)?|why|how come|reasons?|caused?|due to what")) return as("why");
  const compares = has(text, `(?:${LESS}|${MORE})(?: [a-z0-9]+){0,5} (?:que|than)`) || (has(text, `${LESS}|${MORE}`) && has(text, `${THEN}|${NOW}`));
  const strong = has(text, "maxim[oa]s?|minim[oa]s?|picos?|records?|peak\\w*|highest|lowest|maximum|minimum|trough");
  const [high, low] = [has(text, HIGH), has(text, LOW)];
  // "¿Cuál fue el año con más pagos?" asks for a year, and not for the month that had the most.
  if ((high || low) && has(text, "(?:que|cual|which|what)(?: [a-z]+){0,2} (?:ano|year)")) return as("years", { high, low });
  if ((high || low) && (strong || !compares)) return as("extremes", { high, low });
  // "¿Está más alto que nunca?" is answered with the high next to the last figure.
  if (has(text, "que nunca|than ever|how (?:high|low)(?= (?:did|has|was))")) return as("extremes", has(text, `${LESS}|mas baj[oa]s?|low`) ? { low: true } : { high: true });
  const average = has(text, "promedi\\w*|(?:la|en|una) media|average\\w*|the mean|mean value|on average");
  const total = has(text, "totale?s?|suma\\w*|sumad\\w*|acumul\\w*|cuanto llevamos|altogether|the sum|add(?:s)? up|cumulative|in all");
  if (has(text, "(?:por|cada|ano (?:a|por)|todos los) anos?|anual(?:es|mente)?|(?:per|by|each|every) year|year by year|yearly|annual\\w*")) return as("years", { averages: average });
  if (average || (!compares && claim == null && has(text, `${AMOUNT}`) && has(text, "(?:por|al|a el) (?:mes|dia|trimestre|semana)|(?:per|a|each|every) (?:month|day|quarter|week)") && !has(text, `${RISES}|${FALLS}|cambio`))) return as("average");
  if (total) return as("total");
  const based = dates.base != null || dates.months != null || dates.within != null;
  if (has(text, MOVING) && !based) return as("trend");
  const moved = claim != null || compares || has(text, `antes|duplic\\w*|triplic\\w*|doubled?|tripled?|halved|${MOVING}|${RISES}|${FALLS}|${LESS}|cambi(?:o|aron|ado|a|an)|vari(?:o|a|acion|aciones|ado|aron)|diferencias?|evolucion\\w*|comparad\\w+|respecto|que (?:paso|pasa)|chang\\w*|differ\\w*|compared?|versus|vs|what happened|interanual|year over year`);
  if (!moved && !dates.than && (dates.base || dates.months != null) && has(text, "cuant[oa]s?|how (?:much|many)")) return as("at");
  if (moved || dates.base || dates.months != null) return as("change");
  if (dates.within) return as("at");
  if (has(text, `${NOW}|de cuando (?:es|son)|(?:que|a que) fecha|as of when|how recent|(?:este|ultimo) (?:mes|dia|trimestre|dato|valor)|(?:this|last|latest) (?:month|day|quarter|value|figure)|cuant[oa]s?(?: [a-z]+){0,2} (?:es|son|hay|pagan?|pagamos|pago|debemos|debe|deben)|how much (?:is|do we|are we|did we)`)) return as("last");
  return null;
}

// ── The figures ────────────────────────────────────────────────────────────

interface Side {
  value: number;
  from: number;
  to: number;
}

const MONTHS_OF: Record<Frequency, number> = { D: 1, M: 1, Q: 3, S: 6, A: 12 };

function monthsLater(day: number, count: number): number {
  const date = new Date(`${isoDay(day)}T00:00:00Z`);
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + count, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), last));
  return dayNumber(target.toISOString().slice(0, 10));
}

const sum = (points: Points): number => points.values.reduce((total, value) => total + value, 0);
const firstDay = (points: Points): number => points.days[0] ?? 0;
const lastDay = (points: Points): number => points.days[points.days.length - 1] ?? 0;
const lastValue = (points: Points): number => points.values[points.values.length - 1] ?? Number.NaN;
const cut = (points: Points, stretch: Stretch): Points => sliceColumn(points, dayNumber(stretch.from), dayNumber(stretch.to));
const averageOf = (points: Points): Side | null => (points.days.length === 0 ? null : { value: sum(points) / points.days.length, from: firstDay(points), to: lastDay(points) });
/** The average of the months that end at a day, that one included. */
const endingAt = (points: Points, day: number, months: number): Side | null => averageOf(sliceColumn(points, monthsLater(day, -months) + 1, day));
const startingAt = (points: Points, day: number, months: number): Side | null => averageOf(sliceColumn(points, day, monthsLater(day, months) - 1));
const at = (points: Points, day: number): Side | null => {
  const found = valueAt(points, day);
  return found ? { value: found.value, from: found.day, to: found.day } : null;
};

/** How many months go in each of two stretches of the points: twelve, so both hold every month of a year, or half of what there is. */
function windowOf(points: Points, frequency: Frequency): number {
  const step = MONTHS_OF[frequency];
  const [from, to] = [isoDay(firstDay(points)), isoDay(lastDay(points))];
  const months = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + (frequency === "D" ? 0 : step);
  return Math.floor(Math.min(12, months / 2) / step) * step;
}

/** The two sides a change is measured between: two averages for what moves in each period, two values for a level. */
function sidesOf(series: CardSeries, shown: Points, dates: DatesSaid): [Side | null, Side | null] {
  const { history, averaged, frequency } = series;
  const last = lastDay(shown);
  if (dates.months != null) {
    const months = Math.max(dates.months, MONTHS_OF[frequency]);
    return averaged ? [endingAt(history, monthsLater(last, -months), months), endingAt(history, last, months)] : [at(history, monthsLater(last, -months)), at(history, last)];
  }
  // "¿Cuánto subió en 2024?": a flow against the same months of the year before, and a level against the datum it came from.
  if (dates.within) {
    const [from, to] = [dayNumber(dates.within.from), Math.min(dayNumber(dates.within.to), last)];
    if (from > to) return [null, null];
    return averaged && to - from > 31 ? [averageOf(sliceColumn(history, monthsLater(from, -12), monthsLater(to, -12))), averageOf(sliceColumn(history, from, to))] : [at(history, from - 1), at(history, to)];
  }
  if (!dates.base) {
    if (!averaged) return [at(history, firstDay(shown)), at(history, last)];
    const months = windowOf(shown, frequency);
    return months < 1 ? [at(history, firstDay(shown)), at(history, last)] : [startingAt(history, firstDay(shown), months), endingAt(history, last, months)];
  }
  const from = dayNumber(dates.base.from);
  const to = dates.against ? dayNumber(dates.against.to) : last;
  if (from > last) return [null, null];
  // A year, or a term of office: every datum in it counts. A month or a day is read with the year that ends there.
  const isYear = (stretch: Stretch) => dayNumber(stretch.to) - dayNumber(stretch.from) > 31;
  if (averaged) {
    const side = (stretch: Stretch): Side | null => {
      if (isYear(stretch)) return averageOf(cut(history, stretch));
      const day = Math.min(dayNumber(stretch.to), last);
      // With less than a year published before the date, the year that starts there.
      return firstDay(history) > monthsLater(day, -11) ? startingAt(history, day, 12) : endingAt(history, day, 12);
    };
    // Two dates less than a year apart share months: each is read by its own datum.
    if (dates.against && !isYear(dates.base) && dayNumber(dates.against.to) - from < 365) return [at(history, dayNumber(dates.base.to)), at(history, to)];
    return [side(dates.base), dates.against ? side(dates.against) : endingAt(history, last, 12)];
  }
  if (dates.than) return [at(history, Math.min(dayNumber(dates.base.to), last)), at(history, to)];
  // "Desde 2022" starts at its first datum, and "desde el 10 de diciembre" at the last one published by then.
  const opened = cut(history, dates.base);
  const start = opened.days.length > 0 && dates.base.from !== dates.base.to ? at(history, firstDay(opened)) : (at(history, from) ?? at(history, firstDay(history)));
  return [start, at(history, to)];
}

// ── The words ──────────────────────────────────────────────────────────────

const PERIOD_NAMES: Record<Locale, Record<Frequency, { per: string; one: string }>> = {
  es: { D: { per: "por día", one: "día" }, M: { per: "por mes", one: "mes" }, Q: { per: "por trimestre", one: "trimestre" }, S: { per: "por semestre", one: "semestre" }, A: { per: "por año", one: "año" } },
  en: { D: { per: "per day", one: "day" }, M: { per: "per month", one: "month" }, Q: { per: "per quarter", one: "quarter" }, S: { per: "per half-year", one: "half-year" }, A: { per: "per year", one: "year" } },
};

/** Past this many years the list says the latest ones. */
const YEARS_LISTED = 10;
/** A change under this percentage is told as none. */
const FLAT = 1;

const figure = (value: number, locale: Locale): string => new Intl.NumberFormat(locale === "es" ? "es-AR" : "en-US", { maximumFractionDigits: 2 }).format(value);

/** A datum's date as people say it: "octubre de 2026", "3.er trimestre de 2026", "2026-12-18". */
function dateSaid(day: number, frequency: Frequency, locale: Locale): string {
  const iso = isoDay(day);
  if (frequency === "D") return iso;
  const [year, month] = [iso.slice(0, 4), Number(iso.slice(5, 7))];
  if (frequency === "A") return year;
  if (frequency === "M") {
    const name = new Intl.DateTimeFormat(locale === "es" ? "es-AR" : "en-US", { month: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
    return locale === "es" ? `${name} de ${year}` : `${name} ${year}`;
  }
  const part = Math.ceil(month / MONTHS_OF[frequency]);
  if (locale === "en") return `${frequency === "Q" ? "Q" : "H"}${part} ${year}`;
  return `${part}.${part === 1 || part === 3 ? "er" : "º"} ${PERIOD_NAMES.es[frequency].one} de ${year}`;
}

/** Writes the readings of one series. */
class Teller {
  readonly shown: Points;
  private readonly es: boolean;

  constructor(
    readonly series: CardSeries,
    readonly range: Stretch,
    readonly locale: Locale,
  ) {
    this.shown = cut(series.history, range);
    this.es = locale === "es";
  }

  private get share(): boolean {
    return this.series.unit.startsWith("%");
  }
  date(day: number): string {
    return dateSaid(day, this.series.frequency, this.locale);
  }
  /** A figure with its unit. */
  full(value: number): string {
    const { unit } = this.series;
    return `${figure(value, this.locale)}${unit === "" || this.share ? "" : " "}${unit}`;
  }
  /** A figure whose unit was said already. The percent sign stays. */
  bare(value: number): string {
    return `${figure(value, this.locale)}${this.share ? "%" : ""}`;
  }
  /** An average, or what one period moved: "862,01 millones de USD por mes". */
  private paced(value: number): string {
    return `${this.full(value)}${this.series.adds ? ` ${PERIOD_NAMES[this.locale][this.series.frequency].per}` : ""}`;
  }
  private stretch(side: Side): string {
    if (side.from === side.to) return `${this.es ? (this.series.frequency === "D" ? "el" : "en") : this.series.frequency === "D" ? "on" : "in"} ${this.date(side.from)}`;
    const year = isoDay(side.to).slice(0, 4);
    if (this.series.frequency === "M" && isoDay(side.from).startsWith(year)) {
      const opens = this.date(side.from).replace(this.es ? ` de ${year}` : ` ${year}`, "");
      return this.es ? `entre ${opens} y ${this.date(side.to)}` : `from ${opens} to ${this.date(side.to)}`;
    }
    return this.es ? `entre ${this.date(side.from)} y ${this.date(side.to)}` : `from ${this.date(side.from)} to ${this.date(side.to)}`;
  }
  /** "240,18 más (38,62%)", "4,5 puntos menos". */
  private gap(a: number, b: number): string {
    const more = b >= a;
    const way = this.es ? (more ? "más" : "menos") : more ? "more" : "less";
    const size = figure(Math.abs(b - a), this.locale);
    if (this.share) return `${size} ${this.es ? "puntos" : "points"} ${way}`;
    // Between figures of two signs, or from zero, a percentage says nothing.
    return `${size} ${way}${a > 0 && b > 0 ? ` (${figure(Math.abs(b / a - 1) * 100, this.locale)}%)` : ""}`;
  }
  private wayOf(a: number, b: number): 1 | -1 | 0 {
    const size = this.share ? Math.abs(b - a) * 20 : a === 0 ? (b === 0 ? 0 : 100) : Math.abs(b / a - 1) * 100;
    return size < FLAT ? 0 : b > a ? 1 : -1;
  }
  private opening(way: 1 | -1 | 0, claim: 1 | -1 | null, words: [none: string, up: string, down: string]): string {
    const said = words[way === 0 ? 0 : way === 1 ? 1 : 2];
    if (claim == null || way === 0) return `${said.charAt(0).toUpperCase()}${said.slice(1)}`;
    return `${claim === way ? (this.es ? "Sí" : "Yes") : "No"}, ${said}`;
  }
  get nothing(): string {
    return this.es ? "La tarjeta no tiene datos en ese período." : "The card has no data in that period.";
  }

  change({ claim, dates }: Pick<CardQuestion, "claim" | "dates">): string {
    const [a, b] = sidesOf(this.series, this.shown, dates);
    if (!a || !b) return this.nothing;
    if (a.from === b.from && a.to === b.to) return this.es ? `Hay un solo dato para comparar: ${this.full(b.value)} (${this.date(b.to)}).` : `There is only one figure to compare: ${this.full(b.value)} (${this.date(b.to)}).`;
    const now = !dates.against && !dates.within;
    const words: [string, string, string] = this.es
      ? ["casi no cambió", now ? "ahora es más" : "subió", now ? "ahora es menos" : "bajó"]
      : ["it hardly changed", now ? "it is more now" : "it rose", now ? "it is less now" : "it fell"];
    const lead = this.opening(this.wayOf(a.value, b.value), claim, words);
    if (a.from !== a.to || b.from !== b.to) {
      return this.es
        ? `${lead}: el promedio fue ${this.paced(b.value)} ${this.stretch(b)}, contra ${this.bare(a.value)} ${this.stretch(a)}. Son ${this.gap(a.value, b.value)}.`
        : `${lead}: the average was ${this.paced(b.value)} ${this.stretch(b)}, against ${this.bare(a.value)} ${this.stretch(a)}. That is ${this.gap(a.value, b.value)}.`;
    }
    return this.es
      ? `${lead}: pasó de ${this.bare(a.value)} (${this.date(a.to)}) a ${this.full(b.value)} (${this.date(b.to)}). Son ${this.gap(a.value, b.value)}.`
      : `${lead}: it went from ${this.bare(a.value)} (${this.date(a.to)}) to ${this.full(b.value)} (${this.date(b.to)}). That is ${this.gap(a.value, b.value)}.`;
  }

  trend(claim: 1 | -1 | null): string {
    const { history, averaged, frequency } = this.series;
    const last = lastDay(this.shown);
    const months = averaged ? windowOf(this.shown, frequency) : 12;
    const back = monthsLater(last, -months);
    // A year back when the range holds it, and its first datum when it does not.
    const a = averaged && months >= 1 ? endingAt(history, back, months) : at(history, Math.max(back, firstDay(this.shown)));
    const b = averaged && months >= 1 ? endingAt(history, last, months) : at(history, last);
    if (!a || !b || a.from === b.from) return this.change({ claim: null, dates: {} });
    const lead = this.opening(this.wayOf(a.value, b.value), claim, this.es ? ["está casi igual", "está subiendo", "está bajando"] : ["it is almost flat", "it is going up", "it is going down"]);
    return this.es
      ? `${lead}: ${averaged ? "el promedio fue " : "vale "}${averaged ? this.paced(b.value) : this.full(b.value)} ${this.stretch(b)}, contra ${this.bare(a.value)} ${this.stretch(a)}. Son ${this.gap(a.value, b.value)}.`
      : `${lead}: ${averaged ? "the average was " : "it stands at "}${averaged ? this.paced(b.value) : this.full(b.value)} ${this.stretch(b)}, against ${this.bare(a.value)} ${this.stretch(a)}. That is ${this.gap(a.value, b.value)}.`;
  }

  extremes(high: boolean, low: boolean, within?: Stretch): string {
    const points = within ? cut(this.series.history, within) : this.shown;
    if (points.days.length === 0) return this.nothing;
    const pick = (better: (a: number, b: number) => boolean) => points.values.reduce((best, value, place) => (better(value, points.values[best] ?? 0) ? place : best), 0);
    const one = (place: number, name: string) => {
      const [value, day] = [this.full(points.values[place] ?? 0), this.date(points.days[place] ?? 0)];
      return this.es ? `El ${name} fue ${value} (${day}).` : `The ${name} was ${value} (${day}).`;
    };
    const lines = [...(high ? [one(pick((a, b) => a > b), this.es ? "máximo" : "high")] : []), ...(low ? [one(pick((a, b) => a < b), this.es ? "mínimo" : "low")] : [])];
    // Next to a running total the note says the last datum already.
    return [...lines, ...(this.series.accrued == null ? [this.last()] : [])].join(" ");
  }

  last(): string {
    if (this.shown.days.length === 0) return this.nothing;
    const [value, day] = [this.full(lastValue(this.shown)), this.date(lastDay(this.shown))];
    return this.es ? `El último dato es ${value} (${day}).` : `The last figure is ${value} (${day}).`;
  }

  average(within?: Stretch): string {
    const side = averageOf(within ? cut(this.series.history, within) : this.shown);
    if (!side) return this.nothing;
    return this.es ? `El promedio fue ${this.paced(side.value)} ${this.stretch(side)}.` : `The average was ${this.paced(side.value)} ${this.stretch(side)}.`;
  }

  total(within?: Stretch): string {
    const points = within ? cut(this.series.history, within) : this.shown;
    const side = averageOf(points);
    if (!side) return this.nothing;
    if (!this.series.adds) {
      return `${this.es ? "Esta serie no se suma: sus datos son niveles o tasas, no el monto de cada período." : "This series does not add up: its figures are levels or rates, not the amount of each period."} ${this.average(within)}`;
    }
    return this.es ? `Suma ${this.full(sum(points))} ${this.stretch(side)}.` : `It adds up to ${this.full(sum(points))} ${this.stretch(side)}.`;
  }

  at(within: Stretch): string {
    const points = cut(this.series.history, within);
    if (this.series.adds && points.days.length > 1) return `${this.total(within)} ${this.average(within)}`;
    const found = at(this.series.history, dayNumber(within.to));
    // The last datum before a day is its value, unless it is from another time: nothing is said of 2027 with a figure of 2026.
    // A datum of a month, a quarter or a year is the one of every day in it, and a daily one lasts over a long weekend.
    const until = found && (this.series.frequency === "D" ? found.to + 10 : monthsLater(found.to, MONTHS_OF[this.series.frequency]) - 1);
    if (!found || !until || (points.days.length === 0 && dayNumber(within.from) > until)) return this.nothing;
    const one = this.es ? `Fue ${this.full(found.value)} (${this.date(found.to)}).` : `It was ${this.full(found.value)} (${this.date(found.to)}).`;
    return points.days.length > 1 ? `${one} ${this.average(within)}` : one;
  }

  years({ averages, high, low }: Pick<CardQuestion, "averages" | "high" | "low">): string {
    const points = this.shown;
    if (points.days.length === 0) return this.nothing;
    const names = [...new Set(points.days.map((day) => isoDay(day).slice(0, 4)))];
    const sums = this.series.adds && !averages;
    const read = names.map((year) => {
      const part = cut(points, { from: `${year}-01-01`, to: `${year}-12-31` });
      const side = averageOf(part) as Side;
      return { year, part: this.partOf(side), value: sums ? sum(part) : averages || this.series.averaged ? side.value : lastValue(part) };
    });
    const list = read.slice(-YEARS_LISTED).map(({ year, part, value }) => `${year}${part}: ${this.bare(value)}`);
    // The least of a sum is looked for among whole years: ten months are less than twelve.
    const pick = (way: 1 | -1) => read.filter(({ part }) => way === 1 || !sums || part === "").reduce<(typeof read)[number] | null>((best, one) => (!best || (one.value - best.value) * way > 0 ? one : best), null);
    const named = [high ? pick(1) : null, low ? pick(-1) : null].map((one, place) => (one ? `${this.es ? (place === 0 ? "El mayor fue" : "El menor fue") : place === 0 ? "The highest was" : "The lowest was"} ${one.year} (${this.bare(one.value)}). ` : ""));
    const what = this.es
      ? sums ? "Total por año" : averages || this.series.averaged ? "Promedio por año" : "Último dato de cada año"
      : sums ? "Total per year" : averages || this.series.averaged ? "Average per year" : "Last figure of each year";
    return `${named.join("")}${what}${this.series.unit ? ` (${this.series.unit})` : ""}: ${list.join("; ")}.`;
  }
  /** " (hasta octubre)": ten months are not a year. */
  private partOf(side: Side): string {
    const { frequency } = this.series;
    if (frequency === "A") return "";
    const step = MONTHS_OF[frequency];
    const month = (day: number) => (frequency === "D" ? isoDay(day) : new Intl.DateTimeFormat(this.es ? "es-AR" : "en-US", { month: "long", timeZone: "UTC" }).format(new Date(`${isoDay(day)}T00:00:00Z`)));
    const until = frequency === "D" ? isoDay(side.to).slice(5) < "12-24" : Number(isoDay(side.to).slice(5, 7)) + step <= 12;
    const since = frequency === "D" ? isoDay(side.from).slice(5) > "01-10" : Number(isoDay(side.from).slice(5, 7)) > step;
    const said = [...(since ? [`${this.es ? "desde" : "from"} ${month(side.from)}`] : []), ...(until ? [`${this.es ? "hasta" : "to"} ${month(side.to)}`] : [])];
    return said.length > 0 ? ` (${said.join(" ")})` : "";
  }

  /** The largest steps from one datum to the next, the largest first. */
  moves(count: number, dates: DatesSaid = {}): Array<{ day: number; from: number; to: number }> {
    const within = dates.within ?? this.spanned(dates);
    const { days, values } = within ? this.series.history : this.shown;
    return Array.from(days)
      .slice(1)
      .map((day, place) => ({ day, from: values[place] ?? 0, to: values[place + 1] ?? 0 }))
      .filter(({ day }) => !within || (day >= dayNumber(within.from) && day <= dayNumber(within.to)))
      .sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from))
      .slice(0, count);
  }
  why(dates: DatesSaid): string {
    const moves = this.moves(3, dates).map(({ day, from, to }) => {
      const size = `${figure(Math.abs(to - from), this.locale)}${this.share ? (this.es ? " puntos" : " points") : ""} ${this.es ? (to >= from ? "más" : "menos") : to >= from ? "more" : "less"}`;
      return this.es ? `${this.date(day)}, ${size} (de ${this.bare(from)} a ${this.bare(to)})` : `${this.date(day)}, ${size} (from ${this.bare(from)} to ${this.bare(to)})`;
    });
    if (moves.length === 0) return this.last();
    const one = PERIOD_NAMES[this.locale][this.series.frequency].one;
    return this.es ? `Los saltos más grandes de un ${one} al siguiente: ${moves.join("; ")}.` : `The largest steps from one ${one} to the next: ${moves.join("; ")}.`;
  }

  summary(): string {
    if (this.shown.days.length === 0) return this.nothing;
    return `${this.change({ claim: null, dates: {} })} ${this.extremes(true, true)} ${this.average()}`;
  }

  read(question: CardQuestion): string {
    const { reading, claim, dates, high, low } = question;
    if (reading === "future" || reading === "trend") return this.trend(reading === "trend" ? claim : null);
    if (reading === "why") return `${this.why(dates)} ${this.change({ claim: null, dates })}`;
    if (reading === "extremes") return this.extremes(high, low, dates.within ?? this.spanned(dates));
    if (reading === "years") return this.years(question);
    if (reading === "average") return this.average(dates.within ?? this.spanned(dates));
    if (reading === "total") return this.total(dates.within ?? this.spanned(dates));
    if (reading === "change") return this.change(question);
    if (reading === "at" && dates.within) return this.at(dates.within);
    // "¿Cuánto pagamos entre 2022 y 2024?": what moves in each period is added up, and a level is read at both ends.
    if (reading === "at") return this.series.adds ? `${this.total(this.spanned(dates))} ${this.average(this.spanned(dates))}` : this.change(question);
    return reading === "summary" ? this.summary() : this.last();
  }
  /** "Desde 2022", "entre 2022 y 2024", "en los últimos seis meses", as one stretch. */
  private spanned(dates: DatesSaid): Stretch | undefined {
    const last = lastDay(this.shown);
    if (dates.months != null) return { from: isoDay(monthsLater(last, -dates.months) + 1), to: isoDay(last) };
    return dates.base ? { from: dates.base.from, to: dates.against?.to ?? isoDay(last) } : undefined;
  }

  /** What was read: the series, the reading and the dates. A card with a running total has two figures, and both are named. */
  note(own: boolean): string {
    const { title, reading, adds, frequency, accrued } = this.series;
    const { from, to } = this.range;
    const one = PERIOD_NAMES[this.locale][frequency].one;
    const how = [reading, adds ? (this.es ? `dato de cada ${one}` : `the figure of each ${one}`) : null].filter(Boolean).join(", ");
    const data = this.shown.days.length > 0 ? (this.es ? `, con datos de ${this.date(firstDay(this.shown))} a ${this.date(lastDay(this.shown))}` : `, with data from ${this.date(firstDay(this.shown))} to ${this.date(lastDay(this.shown))}`) : "";
    const where = this.es ? `${own ? "rango de la tarjeta" : "rango del panel"}: ${from} a ${to}` : `${own ? "range of the card" : "range of the panel"}: ${from} to ${to}`;
    const base = `${title}${how ? ` (${how})` : ""}, ${where}${data}.`;
    if (accrued == null || this.shown.days.length === 0) return base;
    return this.es
      ? `${base} La tarjeta muestra el acumulado de ese rango, ${this.full(accrued)}; el último ${one}, ${this.date(lastDay(this.shown))}, fue ${this.bare(lastValue(this.shown))}.`
      : `${base} The card shows the cumulative total of that range, ${this.full(accrued)}; the last ${one}, ${this.date(lastDay(this.shown))}, was ${this.bare(lastValue(this.shown))}.`;
  }
}

const CANNOT = {
  es: { future: "Los datos no dicen qué va a pasar. Hasta ahora:", why: "Los datos no dicen por qué. Dicen cuándo se movió más.", summary: "No tengo una lectura para esa pregunta. Puedo decir cuánto cambió, la tendencia, el máximo y el mínimo, el promedio, el total y los saltos más grandes. Este es un resumen:", outside: "Parte de esas fechas está fuera del rango. Las leí igual y el panel no se movió." },
  en: { future: "The data do not say what will happen. So far:", why: "The data do not say why. They say when it moved the most.", summary: "I have no reading for that question. I can say how much it changed, the trend, the high and the low, the average, the total and the largest steps. This is a summary:", outside: "Part of those dates is outside the range. They were read all the same, and the panel did not move." },
};

/** The answer to a question about a card, and the date of its largest step when it asks why. */
export function answerCard(series: CardSeries[], question: CardQuestion, range: Stretch, own: boolean, locale: Locale): { lines: string[]; step: string | null } {
  const say = CANNOT[locale];
  const tellers = series.map((item) => new Teller(item, range, locale));
  const { reading, dates } = question;
  const lines: string[] = reading === "future" || reading === "why" || reading === "summary" ? [say[reading]] : [];
  const many = tellers.length > 1;
  const readings = tellers.map((teller) => teller.read(question));
  readings.forEach((text, place) => lines.push(`${many ? `${tellers[place]?.series.title}. ` : ""}${text}`));
  const said = [dates.base, dates.against, dates.within].filter((stretch) => stretch != null);
  // The year of the first day of the range is mostly inside it. A date before it is not.
  if (said.some((stretch) => stretch.to < range.from) && readings.some((text, place) => text !== tellers[place]?.nothing)) lines.push(say.outside);
  for (const teller of tellers) lines.push(teller.note(own));
  const step = reading === "why" ? tellers[0]?.moves(1, dates)[0] : undefined;
  return { lines, step: step ? isoDay(step.day) : null };
}

/** What a card shows next to its last figure, when it shows a running total: which figure is which. */
export function accruedNote(series: CardSeries, range: Stretch, own: boolean, locale: Locale): string {
  return new Teller(series, range, locale).note(own);
}

/** Two or three questions the card can answer, none of them the one just asked. */
export function nextQuestions(reading: CardReading | null, adds: boolean, locale: Locale): string[] {
  const offers: Array<[CardReading, string, string]> = [
    ["trend", "¿Está subiendo o bajando?", "Is it going up or down?"],
    ["extremes", "¿Cuándo fue el máximo?", "When was the high?"],
    ["change", "¿Es más o menos que antes?", "Is it more or less than before?"],
    ["years", adds ? "¿Cuánto suma por año?" : "¿Cuánto fue por año?", adds ? "How much does it add up to per year?" : "How much was it per year?"],
    ["why", "¿Por qué cambió?", "Why did it change?"],
  ];
  return offers.filter(([kind]) => kind !== reading).slice(0, 3).map(([, es, en]) => (locale === "es" ? es : en));
}
