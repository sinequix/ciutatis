import { BOND_YIELD_SERIES, BOND_YIELD_SOURCE_ID } from "./bonds.js";
import {
  BCB_SOURCE_ID,
  BRIDGE_ALTERNATE_IDS,
  BRIDGE_SUBTRACT_IDS,
  BYMA_SOURCE_ID,
  COMMODITY_SOURCE_ID,
  DEBT_BULLETIN_SOURCE_ID,
  DEBT_QUARTERLY_SOURCE_ID,
  ECB_SOURCE_ID,
  FED_H10_SOURCE_ID,
  FLOW_SERIES_IDS,
  MARKET_RELAY_SOURCE_ID,
  MERVAL_SPLICE_SOURCE_ID,
  NYFED_SOURCE_ID,
  PANEL_INDEX_SOURCE_ID,
  RESTRICTED_SERIES,
  TREASURY_SOURCE_ID,
  UNOFFICIAL_SOURCE_ID,
  WORLD_BANK_GEM_SOURCE_ID,
  definitionsFor,
  isUnofficialSeries,
} from "./catalog.js";
import { SERIES, seriesRefIds, type ChartLayer, type DashboardState, type SeriesRef, type WidgetKind, type WidgetSpec } from "./dashboard.js";
import { simulationSeriesIds } from "./derive.js";
import { flowSeriesIds } from "./flows.js";
import { withoutSeries } from "./pack.js";
import type { PackedSnapshot, SeriesMeta } from "./types.js";
import { EconomyInputError } from "./validate.js";

/**
 * A panel somebody publishes with a link. It is a photo: its numbers are copied the day it is
 * published. The worker that publishes and the dialog that says beforehand what stays out read
 * the same rules here: which series can be spread, what a widget reads, and what a text can say.
 */

// ── What each source lets us spread ────────────────────────────────────────

/**
 * - `open`: with its source named.
 * - `notice`: with its source named and its own notice in full.
 * - `cite`: with its source named. It states no licence to spread it, and publishing it is a risk the owner of the site takes.
 * - `refused`: not without a permission we do not have. The panel shows it; a link does not.
 * - `never`: private series. They are not even stored.
 */
export type ShareTerms = "open" | "notice" | "cite" | "refused" | "never";

/**
 * THE table. To let a source out, or to keep it in, change its line here and nothing else. A source without a line is refused.
 * Taking one out is not undone: the links that use it close at once, and lose their numbers the next time somebody opens them
 * or their author comes.
 */
export const SHARE_TERMS: Readonly<Record<string, ShareTerms>> = {
  "datosgobar-series": "open",
  "sspm-bond-csv": "open",
  "world-bank": "open",
  [COMMODITY_SOURCE_ID]: "open",
  [WORLD_BANK_GEM_SOURCE_ID]: "open",
  [DEBT_BULLETIN_SOURCE_ID]: "open",
  [DEBT_QUARTERLY_SOURCE_ID]: "open",
  [TREASURY_SOURCE_ID]: "open",
  [FED_H10_SOURCE_ID]: "open",
  [ECB_SOURCE_ID]: "open",
  [NYFED_SOURCE_ID]: "notice",
  [BCB_SOURCE_ID]: "notice",
  "bcra-monetarias": "cite",
  "bcra-cambiarias": "cite",
  [UNOFFICIAL_SOURCE_ID]: "cite",
  "imf-datamapper": "refused",
  [MARKET_RELAY_SOURCE_ID]: "refused",
  [PANEL_INDEX_SOURCE_ID]: "refused",
  [BOND_YIELD_SOURCE_ID]: "refused",
  [BYMA_SOURCE_ID]: "never",
  [MERVAL_SPLICE_SOURCE_ID]: "never",
};

export const shareTerms = (sourceId: string): ShareTerms => (Object.hasOwn(SHARE_TERMS, sourceId) ? SHARE_TERMS[sourceId]! : "refused");

export function isShareable(series: Pick<SeriesMeta, "sourceId">): boolean {
  const terms = shareTerms(series.sourceId);
  return terms !== "refused" && terms !== "never";
}

/** The sentence section 4.3 of the ODbL asks for beside anything made with a database under it. */
export const ODBL_NOTICE = {
  es: "Contiene información del Sistema Gerenciador de Séries Temporais (SGS) del Banco Central do Brasil, disponible bajo la Open Database License (ODbL): https://opendatacommons.org/licenses/odbl/1-0/",
  en: "Contains information from the Sistema Gerenciador de Séries Temporais (SGS) of the Banco Central do Brasil, which is made available under the Open Database License (ODbL): https://opendatacommons.org/licenses/odbl/1-0/",
} as const;

// ── What a widget reads ────────────────────────────────────────────────────

/** Every line a chart draws: its own series and the ones of its layers. */
function drawn(widget: Pick<WidgetSpec, "series" | "layers">): SeriesRef[] {
  return [...widget.series, ...(widget.layers ?? []).flatMap((layer) => (layer.type === "line" ? [layer.ref] : layer.type === "band" ? [layer.lower, layer.upper] : []))];
}

/** Every series a widget reads, whatever its kind. A photo carries these numbers and no others. */
export function widgetSeriesIds(widget: WidgetSpec): string[] {
  const ids = (): readonly string[] => {
    switch (widget.kind) {
      case "bridge":
        return [SERIES.reserves, ...BRIDGE_SUBTRACT_IDS, ...BRIDGE_ALTERNATE_IDS];
      case "flows":
        return [SERIES.reserves, ...FLOW_SERIES_IDS];
      case "sankey":
        return flowSeriesIds(widget.flow ?? "fiscal");
      case "definitions":
        return definitionsFor(widget.group).flatMap((item) => (item.seriesId ? [item.seriesId] : []));
      case "simulation":
        return widget.simulation ? simulationSeriesIds(widget.simulation) : [];
      default:
        return drawn(widget).flatMap(seriesRefIds);
    }
  };
  return [...new Set(ids())];
}

// ── What stays out ─────────────────────────────────────────────────────────

/**
 * - `terms`: it uses a source nobody gave us permission to spread.
 * - `private`: it uses a private series.
 * - `undated`: its numbers are in the page and not in the dated file, so a photo of them cannot be kept.
 * - `listed`: the list of sources. The public page has its own, of what the photo uses.
 */
export type LeftOutReason = "terms" | "private" | "undated" | "listed";

export interface LeftOut {
  id: string;
  kind: WidgetKind;
  reason: LeftOutReason;
  /** The sources that keep it out. */
  sourceIds: string[];
  /** For a table of definitions, which goes out: how many of its rows go without their number. */
  rows?: number;
}

export interface SharePlan {
  /** The panel without the widgets that stay out, and with its texts clean. The others keep their ids. */
  state: DashboardState;
  leftOut: LeftOut[];
  seriesIds: string[];
  sourceIds: string[];
  hasUnofficial: boolean;
}

/** The auctions and the debt profile come in files of the page that keep no date. Their past is not stored, so a photo would change. */
const UNDATED: ReadonlySet<WidgetKind> = new Set(["auctions", "maturities"]);

/** Series the data file does not describe: the ones calculated when it is read, and the private ones, which must not be in it. What this says of them wins over any file. */
const UNFILED = new Map([...BOND_YIELD_SERIES, ...RESTRICTED_SERIES].map((series) => [series.id, series.sourceId]));

/**
 * What of a panel can be published. A widget that needs a series that cannot go is left out
 * whole: a chart without one of its lines says something its author did not. The table of
 * definitions is ours, and goes with the numbers it can have.
 */
export function planShare(state: DashboardState, sourceOf: (id: string) => string | undefined): SharePlan {
  const sourceFor = (id: string) => UNFILED.get(id) ?? sourceOf(id) ?? "unknown";
  const leftOut: LeftOut[] = [];
  const seriesIds = new Set<string>();
  const widgets = state.widgets.filter((widget) => {
    const out = (reason: LeftOutReason, sourceIds: string[] = []) => {
      leftOut.push({ id: widget.id, kind: widget.kind, reason, sourceIds });
      return false;
    };
    if (UNDATED.has(widget.kind)) return out("undated");
    if (widget.kind === "sources") return out("listed");
    const ids = widgetSeriesIds(widget);
    const refused = ids.filter((id) => !isShareable({ sourceId: sourceFor(id) }));
    const sources = [...new Set(refused.map(sourceFor))];
    const reason = sources.some((id) => shareTerms(id) === "never") ? "private" : "terms";
    if (refused.length > 0) {
      if (widget.kind !== "definitions") return out(reason, sources);
      leftOut.push({ id: widget.id, kind: widget.kind, reason, sourceIds: sources, rows: refused.length });
    }
    for (const id of ids) if (!refused.includes(id)) seriesIds.add(id);
    return true;
  });
  const sourceIds = [...new Set([...seriesIds].map(sourceFor))].sort();
  return {
    state: { ...state, widgets: mapTexts(widgets, cleanLine) },
    leftOut,
    seriesIds: [...seriesIds].sort(),
    sourceIds,
    hasUnofficial: sourceIds.some((sourceId) => isUnofficialSeries({ sourceId })),
  };
}

/**
 * The numbers of a photo: the series in `ids` with their whole history, and nothing else of the
 * file. It looks at each one again and throws when one cannot be published, whoever asked.
 */
export function freezeSeries(packed: PackedSnapshot, ids: ReadonlySet<string>): PackedSnapshot {
  const others = new Set([...packed.series, ...packed.data].map((item) => item.id).filter((id) => !ids.has(id)));
  const frozen = { ...withoutSeries(packed, others), runs: [] };
  const described = new Set(frozen.series.map((item) => item.id));
  for (const item of frozen.series) if (!isShareable(item)) throw new EconomyInputError(`the terms of ${item.id} do not let it be published`);
  for (const item of frozen.data) if (!described.has(item.id)) throw new EconomyInputError(`${item.id} has numbers and no source`);
  return frozen;
}

// ── What a person writes ───────────────────────────────────────────────────

export const MAX_SHARE_TITLE = 120;
export const MAX_SHARE_NOTE = 280;
export const MAX_DISPLAY_NAME = 60;
export const MAX_ROLE = 60;
export const MAX_ORGANIZATION = 80;
/** Links a person can have published at once, and how many they can publish in 24 hours. */
export const MAX_LIVE_SHARES = 100;
export const MAX_SHARES_PER_DAY = 20;
/** Days a link can last. Null is no end, which is what it has when nobody chooses. */
export const SHARE_EXPIRY_DAYS = [7, 30, 90] as const;
export type ShareExpiry = (typeof SHARE_EXPIRY_DAYS)[number] | null;
/** Different people who have to report a link for it to be hidden until somebody looks at it. */
export const REPORTS_TO_HIDE = 3;
export const REPORT_REASONS = ["false", "impersonation", "offensive", "spam", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

/** THE list of names nobody can sign as. */
export const RESERVED_NAMES = [
  "ciutatis",
  "bcra",
  "banco central",
  "central bank",
  "indec",
  "ministerio",
  "ministerios",
  "ministry",
  "ministries",
] as const;

const SHARE_ID = /^[0-9A-Za-z]{10}$/;
export const isShareId = (value: string): boolean => SHARE_ID.test(value);

const HANDLE = /^[a-z0-9_]{3,30}$/;
export const isHandle = (value: string): boolean => HANDLE.test(value);

/** One line, without the characters that are not seen and can turn a text around. */
export const cleanLine = (value: string): string =>
  value
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    // Also the letters and spaces that are drawn as nothing: the Hangul fillers, the blank of Braille, halves of a character.
    .replace(/[\p{Cf}\p{Cs}\p{Co}\p{Default_Ignorable_Code_Point}\u2800]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Letters that are drawn like one of ours: the common ones of Cyrillic and Greek, the small capitals, and the Latin ones that
 * have no accent to take off. It is a filter and not a proof. Other alphabets, "rn" for "m" and other digits are not here.
 */
const LOOKS_LIKE = new Map(
  Object.entries({
    a: "АаΑαᴀɑ",
    b: "ВвЬьΒβʙ",
    c: "Ссςᴄ",
    d: "Ԁԁᴅđð",
    e: "ЕеΕεᴇ",
    h: "НнΗ",
    i: "ІіΙιıɪ",
    j: "Јј",
    k: "КкΚκᴋ",
    l: "Ӏӏʟł",
    m: "МмΜᴍ",
    n: "ИиΝηɴ",
    o: "ОоΟοᴏø",
    p: "РрΡρᴘ",
    r: "Яяʀ",
    s: "Ѕѕꜱ",
    t: "ТтΤτᴛ",
    u: "υᴜ",
    v: "ν",
    x: "ХхΧχ",
    y: "УуΥʏ",
    z: "Ζᴢ",
  }).flatMap(([letter, others]) => [...others].map((other) => [other, letter] as const)),
);

/** Compared without accents, case, or letters that only look different. */
const plain = (value: string): string => cleanLine([...value.normalize("NFKD").replace(/\p{M}/gu, "")].map((letter) => LOOKS_LIKE.get(letter) ?? LOOKS_LIKE.get(letter.toLowerCase()) ?? letter).join("")).toLowerCase();
/** For the names: a zero is an o, and a one and an l are an i. */
const folded = (value: string): string => plain(value).replaceAll("0", "o").replace(/[1l]/g, "i");

const LETTER = "[\\p{L}\\p{N}]";
const GAP = "[^\\p{L}\\p{N}]";
/** Words of Spanish and English that start as INDEC does: indecente, indecible, indeciso, indeclinable, indecoroso. */
const NOT_INDEC = "(?!enc[ei]|ent|i[bs]|iar|iin|oro)";
/** The name whole, also inside a longer word: "BCRAoficial". */
const WHOLE = RESERVED_NAMES.map((name) => folded(name).split(" ").join(`${GAP}*`) + (name === "indec" ? NOT_INDEC : "")).join("|");
/** The name with something between its letters, "B.C.R.A.". Then it has to start and end where words do: "Martín de Cabo" has the five letters of INDEC in a row. */
const SPACED = `(?<!${LETTER})(?:${RESERVED_NAMES.map((name) => [...folded(name).replaceAll(" ", "")].join(`${GAP}*`)).join("|")})(?!${LETTER})`;
const NAME = `(?:${LETTER}*(?:${WHOLE})${LETTER}*|${SPACED})`;
const HAS_RESERVED = new RegExp(`${WHOLE}|${SPACED}`, "u");
const ARTICLE = `(?:(?:${["el", "la", "the"].map(folded).join("|")})${GAP}+)?`;
/** "Gasto por ministerio" is a way to divide it. "Por el ministerio" and "por Ministerio de" say who. */
const DIVIDED = `(?!(?:ministerios?|ministry|ministries)(?!${LETTER})(?!${GAP}+(?:de|dei|of)(?!${LETTER})))`;
/** The name alone, the name before a colon or a dash, or "por" and the name. "Reservas del BCRA" is about it, and is fine. */
const SIGNS_AS = new RegExp(`^${GAP}*${ARTICLE}${NAME}(?: ?[:|·•–—-]|${GAP}*$)|(?<!${LETTER})(?:por|by)${GAP}+${DIVIDED}${ARTICLE}${NAME}`, "u");

/** Nothing but the name, or "por" and the name. */
const ONLY_NAME = new RegExp(`^${GAP}*(?:(?:por|by)${GAP}+${DIVIDED})?${ARTICLE}${NAME}${GAP}*$`, "u");

/** Endings of an address that are not also a word somebody could write after a full stop. */
const ENDINGS =
  "com|net|org|info|biz|io|co|ar|gob|gov|edu|app|dev|tv|xyz|site|online|shop|store|club|link|live|news|blog|page|web|uy|cl|br|mx|uk|eu|ai|gg|cc|ly|gl|ru|cn|tk|pro|top|vip|fun|lat";
const ADDRESS = new RegExp(`[a-z][a-z0-9+.-]*://|(?:^|[^\\p{L}\\p{N}])www\\.|[\\p{L}\\p{N}_-]\\.(?:${ENDINGS})(?:[^\\p{L}\\p{N}]|$)|[\\p{L}\\p{N}-]\\.\\p{L}{2,}/|[^\\s@]@[^\\s@]+\\.\\p{L}`, "u");

/** True when a text has a web or an email address in it. */
export const hasAddress = (value: string): boolean => ADDRESS.test(plain(value));

/** True when a name, a role or an organisation uses a name that is not theirs to use. */
export const usesReservedName = (value: string): boolean => HAS_RESERVED.test(folded(value));

/** True when the title or the note of a publication speaks as one of the reserved names. */
export const signsAsReserved = (value: string): boolean => SIGNS_AS.test(folded(value));

/**
 * True when a text inside the panel is only a reserved name, as a signature is. There "INDEC: IPC mensual" and "Dólares comprados
 * por el BCRA" say where a number comes from or what it is, and nobody reads the title of a widget as who publishes the page.
 */
export const isOnlyReservedName = (value: string): boolean => ONLY_NAME.test(folded(value));

/** A handle has no spaces, so the name can be anywhere in it. */
export const reservedHandle = (value: string): boolean => {
  const joined = folded(value).replaceAll("_", "");
  return RESERVED_NAMES.some((name) => joined.includes(folded(name).replaceAll(" ", "")));
};

/**
 * The widgets with every text their author wrote changed by `change`: titles, labels of series and notes on the charts. What
 * is left empty goes. This is the only place that knows where those texts are.
 */
function mapTexts(widgets: readonly WidgetSpec[], change: (text: string) => string): WidgetSpec[] {
  const without = <T extends object>(item: T, key: string, text: string | undefined): T => {
    if (text === undefined) return item;
    const next = change(text);
    const { [key]: _old, ...rest } = item as Record<string, unknown>;
    return (next ? { ...rest, [key]: next } : rest) as T;
  };
  const inRef = (ref: SeriesRef): SeriesRef => ("label" in ref ? without(ref, "label", ref.label) : ref);
  return widgets.map((widget) => {
    const layers = widget.layers?.flatMap((layer): ChartLayer[] => {
      if (layer.type === "note") {
        const text = change(layer.text);
        return text ? [{ ...layer, text }] : [];
      }
      const named = "label" in layer ? without(layer, "label", layer.label) : layer;
      if (named.type === "line") return [{ ...named, ref: inRef(named.ref) }];
      return [named.type === "band" ? { ...named, lower: inRef(named.lower), upper: inRef(named.upper) } : named];
    });
    return { ...without(widget, "title", widget.title), series: widget.series.map(inRef), ...(layers ? { layers } : {}) };
  });
}

/** A text the author wrote inside the panel, and the id of the widget it is in. */
export interface WrittenText {
  id: string;
  text: string;
}

/** What the author wrote inside the panel. A text that is twice in a widget is here once. */
export function writtenIn(state: DashboardState): WrittenText[] {
  return state.widgets.flatMap((widget) => {
    const texts = new Set<string>();
    mapTexts([widget], (text) => {
      if (text) texts.add(text);
      return text;
    });
    return [...texts].map((text) => ({ id: widget.id, text }));
  });
}
