/** Anything with a published title: a series of the catalog, or a dated policy event. */
export interface Named {
  id: string;
  title: string;
}

/** Lower case, no accents, single spaces. Dates and digits survive. */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9%/.\-+ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Words that join the words of a name and carry no meaning of their own. */
const STOP = new Set(["de", "del", "la", "el", "los", "las", "en", "a", "al", "por", "para", "un", "una", "su", "sus", "lo", "the", "of", "in", "to", "for"]);

/** Words that separate two names: "X con Y", "X contra Y". A name does not run across one, unless its published title has it at that place. */
const BREAK = new Set(["y", "e", "o", "u", "con", "contra", "versus", "vs", "frente", "entre", "sobre", "and", "or", "with", "against"]);

/**
 * Words that say how to read a series, not which series. They belong to many
 * titles ("sin estacionalidad", "base 2004") and to many requests ("variación
 * interanual"), so they match a title but two of them alone do not name one.
 */
const MODIFIER = new Set(
  [
    "variacion", "var", "interanual", "mensual", "anual", "diario", "diaria", "trimestral", "acumulado", "acumulada",
    "nivel", "indice", "base", "real", "nominal", "total", "promedio", "sin", "estacionalidad", "desestacionalizado",
    "desestacionalizada", "serie", "original", "imig", "millon", "porcentaje", "neto", "neta",
  ].map(stem),
);

/** Singular form, roughly: "exportaciones" and "exportación" are one word, and so are "intereses" and "interés". */
function stem(word: string): string {
  let current = word;
  for (let pass = 0; pass < 2; pass += 1) {
    if (current.length > 5 && current.endsWith("es")) current = current.slice(0, -2);
    else if (current.length > 4 && current.endsWith("s")) current = current.slice(0, -1);
    else break;
  }
  return current;
}

interface Token {
  /** Position of the word in the normalized text. */
  index: number;
  end: number;
  /** The word as written, and its singular form. */
  raw: string;
  word: string;
  kind: "word" | "stop" | "break" | "skip";
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const match of text.matchAll(/[a-z0-9%/.\-+]+/g)) {
    const raw = match[0].replace(/^[.\-/+%]+|[.\-/+%]+$/g, "");
    if (!raw) continue;
    const index = match.index + match[0].indexOf(raw);
    // A number alone is a date or an amount, never part of a name. "m2" and "al30" are names.
    const kind = BREAK.has(raw) ? "break" : STOP.has(raw) ? "stop" : /^[0-9.,/\-%+]+$/.test(raw) || raw.length < 2 ? "skip" : "word";
    tokens.push({ index, end: index + raw.length, raw, word: stem(raw), kind });
  }
  return tokens;
}

interface TitleWords {
  /** Every word of the title, singular. */
  all: Set<string>;
  /** The words that say which series it is. */
  naming: Set<string>;
  /** "potable y alcantarillado": the pairs of words the title joins with a separator. */
  joins: Set<string>;
}

const titleCache = new WeakMap<Named, TitleWords>();

function titleWords(meta: Named): TitleWords {
  const cached = titleCache.get(meta);
  if (cached) return cached;
  const tokens = tokenize(normalizeText(meta.title));
  const words = tokens.filter((token) => token.kind === "word");
  const joins = new Set<string>();
  tokens.forEach((token, position) => {
    if (token.kind !== "break") return;
    const before = tokens.slice(0, position).reverse().find((item) => item.kind === "word");
    const after = tokens.slice(position + 1).find((item) => item.kind === "word");
    if (before && after) joins.add(`${before.word} ${token.raw} ${after.word}`);
  });
  const result: TitleWords = {
    all: new Set(words.map((token) => token.word)),
    naming: new Set(words.map((token) => token.word).filter((word) => !MODIFIER.has(word))),
    joins,
  };
  titleCache.set(meta, result);
  return result;
}

/** Whether `narrow` is `wide` with more said: "Índice de salarios, sector público" narrows "Índice de salarios". */
export function narrowsTitle(wide: Named, narrow: Named): boolean {
  const own = titleWords(wide).all;
  const other = titleWords(narrow).all;
  return own.size > 0 && other.size > own.size && [...own].every((word) => other.has(word));
}

interface Run {
  id: string;
  /** First and last token of the run. */
  first: number;
  last: number;
  /** Naming words matched, every word matched, and whether the run has every naming word of the title. */
  score: number;
  matched: number;
  whole: boolean;
}

/** The longest stretches of the text whose every word is a word of this title. */
function runsFor(meta: Named, tokens: Token[]): Run[] {
  const title = titleWords(meta);
  const runs: Run[] = [];
  let position = 0;
  while (position < tokens.length) {
    const start = tokens[position];
    if (!start || start.kind !== "word" || !title.all.has(start.word)) {
      position += 1;
      continue;
    }
    const seen = new Set<string>([start.word]);
    let last = position;
    let cursor = position + 1;
    while (cursor < tokens.length) {
      const token = tokens[cursor];
      if (!token) break;
      if (token.kind === "word") {
        if (!title.all.has(token.word)) break;
        seen.add(token.word);
        last = cursor;
        cursor += 1;
        continue;
      }
      if (token.kind === "break") {
        // "Agua potable y alcantarillado" is one name: the title joins those two words with that separator.
        const next = tokens.slice(cursor + 1).find((item) => item.kind !== "stop");
        const previous = tokens[last];
        if (!next || !previous || next.kind !== "word" || !title.joins.has(`${previous.word} ${token.raw} ${next.word}`)) break;
      }
      // A joining word or a number stays in the run only if a word of the title follows it.
      cursor += 1;
    }
    const score = [...seen].filter((word) => title.naming.has(word)).length;
    runs.push({ id: meta.id, first: position, last, score, matched: seen.size, whole: score > 0 && score === title.naming.size });
    position = last + 1;
  }
  return runs;
}

export interface NameHit {
  /** Where the words that named the series start and end in the text. */
  index: number;
  end: number;
  id: string;
  /** How many naming words of the title the text has, how many of its words in all, and whether it has every naming word. */
  score: number;
  matched: number;
  whole: boolean;
}

export interface NameChoice {
  index: number;
  end: number;
  /** The words as the text has them. */
  phrase: string;
  /** The series those words could name, closest title first. At most six are listed. */
  ids: string[];
  /** How many series fit, listed or not. */
  total: number;
}

export interface NameMatches {
  hits: NameHit[];
  choices: NameChoice[];
}

const MAX_CHOICES = 6;
/** The numbers a title spells out: "a diez años", "a dos años". Without accents. */
const NUMBER_NAMES: Record<string, string> = {
  "1": "un[oa]?", "2": "dos", "3": "tres", "5": "cinco", "7": "siete", "10": "diez", "12": "doce", "20": "veinte", "30": "treinta",
};

/**
 * The published series the text names by the words of their titles.
 *
 * A stretch of the text names a series when it has two of the title's naming
 * words, or every one of them. When several titles fit a stretch equally the
 * text does not say which is meant: that stretch comes back as a choice, and
 * nothing is guessed. `text` is the output of `normalizeText`.
 */
export function matchSeriesNames(text: string, catalog: Named[]): NameMatches {
  const tokens = tokenize(text);
  const runs = catalog
    .flatMap((meta) => runsFor(meta, tokens))
    // One word names a series only when it is the whole name: "oro", "m2".
    .filter((run) => run.score >= 2 || run.whole);
  const rank = (a: Run, b: Run) => b.score - a.score || b.matched - a.matched || Number(b.whole) - Number(a.whole) || a.first - b.first;
  runs.sort(rank);
  const coverage = (run: Run) => {
    const meta = catalog.find((item) => item.id === run.id);
    return meta ? run.matched / Math.max(1, titleWords(meta).all.size) : 0;
  };
  const taken: Array<[number, number]> = [];
  const free = (run: Run) => taken.every(([first, last]) => run.last < first || run.first > last);
  const hits: NameHit[] = [];
  const choices: NameChoice[] = [];
  for (const run of runs) {
    if (!free(run)) continue;
    const overlaps = (other: Run) => other.first <= run.last && other.last >= run.first;
    // Another title that fits the same words just as well. The text does not say which one is meant.
    const rivals = runs.filter((other) => other.id !== run.id && overlaps(other) && other.score === run.score && other.matched === run.matched && other.whole === run.whole);
    const first = tokens[run.first];
    const last = tokens[run.last];
    if (!first || !last) continue;
    taken.push([run.first, run.last]);
    // "Pesos ajustable por CER" and "pesos no ajustable por CER" fit the same words. A text without the "no" means the first.
    const said = new Set(tokens.slice(run.first, run.last + 1).map((token) => token.word));
    const negated = (item: Run) => {
      const meta = catalog.find((entry) => entry.id === item.id);
      return meta != null && titleWords(meta).all.has("no") && !said.has("no");
    };
    const plain = [run, ...rivals].filter((item) => !negated(item));
    // "Deuda en pesos ajustable por CER" and "Tasa promedio ponderada de la deuda en pesos ajustable por CER" fit the same
    // words too. A text that says nothing of the rate means the title the others only add words to.
    const metaOf = (item: Run) => catalog.find((entry) => entry.id === item.id);
    const widest = plain.filter((item) => {
      const wide = metaOf(item);
      return wide != null && plain.every((other) => other.id === item.id || (metaOf(other) != null && narrowsTitle(wide, metaOf(other) as Named)));
    });
    // "El bono de EE.UU. a 10 años": a number alone names nothing, but among titles that fit the same words it says
    // which one is meant when one of them alone has that number, in figures or in words ("a diez años", "UST 10Y").
    const numbers = tokens
      .slice(run.first, Math.min(tokens.length, run.last + 7))
      .map((token) => token.raw)
      .filter((raw) => /^\d{1,3}$/.test(raw));
    const hasNumber = (item: Run) => {
      const meta = metaOf(item);
      if (!meta) return false;
      const title = normalizeText(meta.title);
      return numbers.some((number) => new RegExp(`(?:^|[^a-z0-9])(?:${number}|${NUMBER_NAMES[number] ?? number})(?:y|[^a-z0-9]|$)`).test(title));
    };
    const numbered = numbers.length > 0 ? plain.filter(hasNumber) : [];
    const only =
      rivals.length === 0 ? null : plain.length === 1 ? plain[0] : numbered.length === 1 ? numbered[0] : plain.length > 1 && widest.length === 1 ? widest[0] : null;
    if (only) {
      for (const rival of rivals) taken.push([rival.first, rival.last]);
      const from = tokens[only.first];
      const to = tokens[only.last];
      if (from && to) hits.push({ index: from.index, end: to.end, id: only.id, score: only.score, matched: only.matched, whole: only.whole });
      continue;
    }
    if (rivals.length === 0) {
      hits.push({ index: first.index, end: last.end, id: run.id, score: run.score, matched: run.matched, whole: run.whole });
      continue;
    }
    const ids = [run, ...rivals]
      .sort((a, b) => coverage(b) - coverage(a))
      .map((item) => item.id)
      .filter((id, position, list) => list.indexOf(id) === position);
    for (const rival of rivals) taken.push([rival.first, rival.last]);
    choices.push({ index: first.index, end: last.end, phrase: text.slice(first.index, last.end), ids: ids.slice(0, MAX_CHOICES), total: ids.length });
  }
  return { hits: hits.sort((a, b) => a.index - b.index), choices: choices.sort((a, b) => a.index - b.index) };
}

/** The joining words after which a list goes on with only the words that change: "privado y público". */
const LIST_JOIN = new Set(["y", "e", "o", "u", "vs", "versus", "and", "or"]);

export interface SiblingHit {
  id: string;
  index: number;
  end: number;
  /** The title is the last one's with one word changed: "en la construcción" and "en la industria". */
  near: boolean;
}

/**
 * The series a few loose words name, read against the series named just before them. `from` is where that name ended.
 *
 * `next`: a list that goes on with only the words that change. "Sector privado y los del público", "canasta total y
 * la alimentaria": after a joining word, the series whose title starts like the last one and has those words. Without
 * a joining word (a comma leaves none in the text) only a title one word away from the last one counts.
 *
 * `same`: words that narrow the name just given. "Salarios del sector público" is the wage index of the public sector:
 * the series whose title has every word of the last one, and those words too.
 *
 * Nothing comes back when no title fits, or when two fit equally.
 */
export function matchSibling(text: string, from: number, anchor: Named, catalog: Named[], as: "next" | "same" = "next"): SiblingHit | null {
  const tokens = tokenize(text.slice(from));
  const joined = as === "next" && tokens[0]?.kind === "break" && LIST_JOIN.has(tokens[0].raw);
  // "Con" and "contra" start another name, not the next item of a list.
  if (!joined && tokens[0]?.kind === "break") return null;
  const headOf = (meta: Named) => tokenize(normalizeText(meta.title)).find((token) => token.kind === "word")?.word;
  const head = headOf(anchor);
  const own = titleWords(anchor).all;
  // "Salarios y precios": the wage index was named by a word of its own, and "índice", which starts its title, was not
  // said. "Índice de precios de las exportaciones" shares only that word with it: the list does not go on there.
  // "Salario del sector privado y del público" does: the public sector's wage index shares "salarios" and "sector".
  const headSaid = head != null && tokenize(normalizeText(text.slice(0, from))).some((token) => token.kind === "word" && token.word === head);
  const kin = (meta: Named) => headSaid || [...titleWords(meta).all].some((word) => word !== head && own.has(word));
  const shared = (meta: Named) => [...titleWords(meta).all].filter((word) => own.has(word)).length;
  const isNear = (meta: Named) => shared(meta) >= own.size - 1 && titleWords(meta).all.size <= own.size + 1 && own.size >= 2;
  const pool = catalog.filter((meta) => {
    if (meta.id === anchor.id) return false;
    if (as === "same") return shared(meta) === own.size;
    return headOf(meta) === head && (joined || isNear(meta)) && kin(meta);
  });
  const words: Token[] = [];
  let best: SiblingHit | null = null;
  for (const token of joined ? tokens.slice(1) : tokens) {
    if (token.kind === "stop") continue;
    if (token.kind !== "word" || words.length >= 3) break;
    const next = [...words, token];
    const said = new Set(next.map((item) => item.word));
    const fits = pool
      .filter((meta) => next.every((item) => titleWords(meta).all.has(item.word)))
      // A title with a "no" the text does not have is the other one of a pair.
      .filter((meta, _position, list) => list.length === 1 || said.has("no") || !titleWords(meta).all.has("no"))
      .sort((a, b) => shared(b) - shared(a));
    const [first, second] = fits;
    if (!first) break;
    words.push(token);
    const start = next[0];
    best = start && (!second || shared(first) > shared(second)) ? { id: first.id, index: from + start.index, end: from + token.end, near: isNear(first) } : null;
  }
  // The words have to say what changes. A word of the last title alone names nothing new, and neither does a reading word.
  return best && words.some((token) => !own.has(token.word) && !MODIFIER.has(token.word)) ? best : null;
}

/** How many words of a phrase say something: every word but the joining ones. */
export function namingWordCount(phrase: string): number {
  return tokenize(phrase).filter((token) => token.kind === "word").length;
}
