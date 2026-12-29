import { DEFINITIONS, MERVAL_SPLICE_SOURCE_ID, PANEL_INDEX_SOURCE_ID, SOURCES, isRestrictedSeries, isUnofficialSeries } from "./catalog.js";
import {
  BAND_LEVELS,
  BAND_WINDOW,
  MAX_ANCHORS,
  MAX_COMPARE_POINTS,
  MAX_FORECAST,
  MAX_LAG,
  MAX_LAYERS,
  MAX_NOTE_CHARS,
  MAX_PROJECTION,
  MAX_REGRESSORS,
  MAX_WIDGET_SERIES,
  MAX_WIDGETS,
  MAX_WINDOW,
  PRESET_IDS,
  SERIES,
  WIDGET_PERIODS,
  applyActions,
  comparePoints,
  presetWidgets,
  seriesRefIds,
  seriesRefKey,
  widgetRange,
  type BandsSpec,
  type ChartLayer,
  type DashboardAction,
  type DashboardState,
  type AuctionView,
  type FlowId,
  type ForecastMethod,
  type ForecastSpec,
  type LineStyle,
  type Mark,
  type PresetId,
  type SeriesRef,
  type Transform,
  type WidgetDraft,
  type WidgetKind,
  type WidgetPeriod,
  type WidgetSpan,
  type WidgetSpec,
} from "./dashboard.js";
import { coarsest } from "./analysis.js";
import { defaultPairForm, pairOf, pairRef } from "./bands.js";
import { accruedNote, answerCard, nextQuestions, readCardQuestion, withoutSlips, type CardSeries, type DatesSaid, type Stretch } from "./card-answer.js";
import { DEFINITION_TEXT_ES, SERIES_FORMULA_ES } from "./definitions-es.js";
import { AUCTION_RESULTS_FROM } from "./auction-results.js";
import { AUCTION_COVERAGE_FROM } from "./auctions.js";
import { BOND_TERMS, BOND_YIELD_SOURCE_ID } from "./bonds.js";
import { carriesNothing, operationsSaid, readComposition, saysOnlyOperations, type ComposeName, type Composition } from "./compose.js";
import { debtProfileTotals, type DebtProfile } from "./debt-profile.js";
import { FORMULA_FUNCTIONS, MAX_FORMULA_SERIES, evaluateFormula, formatFormula, parseFormula, type FormulaNode } from "./formula.js";
import { MAX_STEP_STARTS, top, type AccountKind, type DecisionAnswers, type DecisionKind, type LayerKind, type ShapeAnswers, type StatisticKind, type StepStart } from "./decision.js";
import { POLICY_EVENTS, eventById } from "./events.js";
import { TERMS } from "./milestones.js";
import { dayNumber, isoDay, type SeriesIndex } from "./pack.js";
import { matchSeriesNames, matchSibling, namingWordCount, narrowsTitle, normalizeText, type NameChoice } from "./series-names.js";
import { combineColumns, combineLag, sliceColumn, transformColumn, valueAt, type Column } from "./transform.js";
import { DEFINITION_GROUPS, MAX_GUIDE_CHARS, type Citation, type DefinitionGroup, type Frequency, type SeriesMeta } from "./types.js";
import { EconomyInputError, addDays } from "./validate.js";

/**
 * The panel's chat. It reads a message, answers in text and returns the
 * actions that change the panel. The replies and the actions are always built
 * here, by a fixed vocabulary matched in code. Two models can take part, and
 * neither is called from this file: a decision model picks among the options
 * of `decision.ts`, and a text model proposes a formula that `formula-writer.ts`
 * checks. So a message cannot make the guide do anything the action list does
 * not allow. What it does not recognise, it says so.
 */

export type AssistantLocale = "es" | "en";

export interface AssistantContext {
  index: SeriesIndex;
  state: DashboardState;
  locale: AssistantLocale;
  /** The last date the panel treats as "today". Projections after it are ignored. */
  today: string;
  /** The widest range the timeline offers. */
  extent: { from: string; to: string };
  /**
   * The series the request before this one drew, when this request points
   * back at them ("cruzala con el dólar"). The guide sets it between the
   * requests of one message; a caller leaves it out.
   */
  carried?: SeriesRef[];
  /**
   * The widgets an earlier request of this same message added. A later request
   * of the message adds beside them and never changes them: "las colocaciones;
   * a qué tasas se colocó" is two widgets. The guide sets it; a caller leaves it out.
   */
  fresh?: ReadonlySet<string>;
  /**
   * What the message before this one drew, as the chat remembers it. It is
   * only used while those series are still on the panel, and only by a request
   * that points back at them ("y ahora cruzala con el dólar") or names a
   * statistic and no series of its own ("¿y su volatilidad?"). It stays in the
   * page: nothing of it goes to the decision route.
   */
  previous?: SeriesRef[];
  /**
   * The id of the widget the reader has selected on the panel, when there is
   * one. A request that names no widget ("pasalo a barras", "hacelo más ancho",
   * "¿qué muestra esto?", "sacalo", "en dólares") is about it. One that names a
   * widget, by place, title, kind or series, is about that one instead. An id
   * that is not on the panel counts as none. It stays in the page: nothing of
   * it goes to the decision route.
   */
  focus?: string;
  /**
   * The widgets the requests before this one added or changed, in this same
   * message: "hacé más ancho el último gráfico y ponele de título X" is two
   * requests about one widget. The guide sets it; a caller leaves it out.
   */
  touched?: string[];
  /**
   * The maturity schedule of the debt, when the page has loaded it. With it
   * the guide says in words what falls due in a year the request names;
   * without it the guide only adds the widget.
   */
  debt?: DebtProfile;
}

export interface AssistantReply {
  text: string;
  actions: DashboardAction[];
  citations: Citation[];
  understood: boolean;
  suggestions: string[];
  /**
   * Who chose what the reply does: "model" when a decision model's answers were used,
   * "words" when the fixed vocabulary read the message alone, which it also does with a
   * decision at hand for an order to remove or edit and for several requests in one message.
   */
  read?: "model" | "words";
  /**
   * The reply is final as it stands: an edit of a widget, an answer about one, a widget that holds no series, or a
   * request for a chart the panel does not have. The page does not ask the formula writer to read it again.
   */
  settled?: boolean;
  /** Where the request asked for its new widget, and the line that says it. A reply that takes this one's place puts its widget there too. */
  placed?: { at: number; line: string };
}

interface Topic {
  keys: string[];
  /** The idea in loose words, for a figure people ask about without its name: "qué tasa paga el Estado por lo que debe". It is tried before the names. */
  said?: string;
  refs?: SeriesRef[];
  /** Series the name means when the panel in front has them. They are private ones: a public panel never does, and `refs` stands. */
  prefer?: SeriesRef[];
  /** Definition id of something asked for that no open source publishes. */
  unavailable?: string;
  preset?: PresetId;
  transform?: Transform;
  /** The name stands for a set ("recaudación por tributo", "bonos"): its series go in one chart, not one chart each. */
  together?: boolean;
  /** How that set is drawn when the message names no mark: the parts of one total are a stack. */
  mark?: Mark;
  /** A caveat the reply adds when it draws this set. */
  note?: "debtChange" | "accrued";
  /** The name is this panel's own and means one series: the model's doubt about it does not take it out. */
  settled?: boolean;
}

const ref = (id: string): SeriesRef => ({ id });

/** A figure asked for each period, not for today: "por mes", "cada año", "a lo largo del tiempo". */
const OVER_TIME =
  "por (?:mes|ano|trimestre|semana|dia)|cada (?:mes|ano|trimestre|semana|dia)|mes a mes|ano a ano|mensual\\w*|anual\\w*|trimestral\\w*|a lo largo|en el tiempo|historic\\w*|" +
  "(?:per|each|every|a|by) (?:month|year|quarter|week|day)|monthly|yearly|annual\\w*|quarterly|over time|month[ -](?:to|over|by)[ -]month|year[ -](?:to|over|by)[ -]year";

/** The interest of the debt in a month: what was paid in cash and what was added to the principal. */
const ACCRUED_INTEREST: SeriesRef[] = [ref(SERIES.debtPaidInterest), ref(SERIES.debtCapitalization)];

/**
 * The readings of the Treasury placements a request can name, in its own words. "Placed" has no
 * words of its own: it is where the widget opens when the request names no other.
 */
const AUCTION_VIEW_WORDS: Array<[Exclude<AuctionView, "placed">, string]> = [
  ["rollover", "roll.?over\\w*|rolle\\w*|refinanci\\w*|renov\\w+(?: de)?(?: la| los)? (?:deuda|vencimientos)"],
  // How much was bid: what the market offered against what the Treasury took.
  // Only read once the request is about the auctions, so "ofert…" cannot be the money supply here.
  ["demand", "demanda|ofert\\w*|cobertura|bid.to.cover|bids?|demand|oversubscri\\w+"],
  // The rate each auction cut at, as the communiqué printed it, and the curve of one auction.
  ["cuts", "tasas? de corte|cortes?|curvas?(?: de (?:tasas|rendimientos?))?|cut.?off rates?|cut rates?|yield curves?|curves?"],
  // The monthly calendar of instruments the auctions placed. Not the yearly debt-profile schedule.
  ["calendar", "calendario de (?:las )?licitaciones|vencimientos de (?:las )?(?:licitaciones|letras licitadas)|maturity calendar of (?:the )?auctions|auction maturity calendar"],
  ["rates", "tasas?(?! de corte)|(?<!cut.?off |cut )rates?|rendimientos?|yields?(?! curves?)|costo"],
  // "De dónde venía esa deuda": the instruments that were handed in for the new ones.
  ["routes", "canjes?|conversion(?:es)?|swaps?|de donde (?:venia|venian|vino|vinieron|viene|vienen|provenia|provino|salio|salieron)|where (?:it|that debt|the debt) came from"],
  ["table", "deuda n\\w{4}|new debt|emision(?:es)? nuevas?|reapertura\\w*|new issues?|reopening\\w*|una por una|cada (?:licitacion|colocacion)|one by one|each (?:auction|placement)"],
];

/** Taking money in the market, said without the word for a rate: "a cuánto toma plata", "a cuánto se financia". No accents. */
const BORROWS = "toma|tomo|tomaba|se financia|se financio|se endeuda|se endeudo|consigue|consiguio|coloca|coloco|pide|pidio";

const TOPICS: Topic[] = [
  { keys: ["reservas netas", "net reserves", "reservas super netas"], unavailable: "reserves.net.market" },
  {
    // "Reservas del BCRA" is the everyday name of the daily series. The monthly one answers to its whole title.
    keys: [
      "reservas internacionales", "reservas brutas", "reservas del bcra", "reservas del banco central", "reservas",
      "international reserves", "central bank reserves", "bcra reserves", "reserves",
      // Everyday shorthand: people say the bank when they mean its reserve stock.
      "bcra", "banco central", "central bank",
    ],
    refs: [ref(SERIES.reserves)],
  },
  { keys: ["compras del bcra", "compras del banco central", "compra de divisas", "compras de divisas", "compras", "fx purchases", "purchases"], refs: [ref(SERIES.purchases)] },
  // These four have a series only when the snapshot carries the unofficial source. Without it they answer as gaps.
  { keys: ["brecha cambiaria", "brecha del blue", "brecha blue", "brecha con el blue", "blue gap"], refs: [{ op: "ratio", a: SERIES.blue, b: SERIES.wholesale, label: "Blue / mayorista" }], unavailable: "fx.blue" },
  { keys: ["brecha del ccl", "brecha ccl", "brecha con el ccl", "ccl gap"], refs: [{ op: "ratio", a: SERIES.ccl, b: SERIES.wholesale, label: "CCL / mayorista" }], unavailable: "fx.ccl" },
  { keys: ["brecha del mep", "brecha mep", "brecha con el mep", "mep gap"], refs: [{ op: "ratio", a: SERIES.mep, b: SERIES.wholesale, label: "MEP / mayorista" }], unavailable: "fx.mep" },
  { keys: ["dolares financieros", "dolar financiero", "financial dollars"], refs: [ref(SERIES.mep), ref(SERIES.ccl)], unavailable: "fx.mep" },
  { keys: ["dolar blue", "blue dollar", "blue", "dolar paralelo", "parallel dollar", "paralelo", "dolar informal"], refs: [ref(SERIES.blue)], unavailable: "fx.blue" },
  { keys: ["dolar mep", "mep dollar", "mep", "dolar bolsa"], refs: [ref(SERIES.mep)], unavailable: "fx.mep" },
  { keys: ["contado con liquidacion", "contado con liqui", "dolar ccl", "ccl dollar", "ccl", "dolar cable", "cable"], refs: [ref(SERIES.ccl)], unavailable: "fx.ccl" },
  { keys: ["dolar futuro", "futuros", "futures"], unavailable: "fx.futures" },
  { keys: ["dolar tarjeta", "dolar turista", "dolar solidario", "card dollar"], refs: [ref(SERIES.card)], unavailable: "fx.card" },
  { keys: ["dolar cripto", "dolar crypto", "crypto dollar"], refs: [ref(SERIES.crypto)], unavailable: "fx.crypto" },
  { keys: ["riesgo pais", "country risk", "embi"], refs: [ref(SERIES.risk)], unavailable: "fx.risk" },
  { keys: ["dolar minorista", "minorista", "retail dollar", "retail"], refs: [ref(SERIES.retail)] },
  {
    keys: ["dolar mayorista", "mayorista", "dolar oficial", "tipo de cambio oficial", "oficial", "wholesale", "official dollar", "official exchange rate", "official rate", "official", "tipo de cambio", "exchange rate", "dolar", "dollar"],
    refs: [ref(SERIES.wholesale)],
  },
  { keys: ["brecha", "fx gap", "exchange rate gap", "exchange gap", "dollar gap", "currency gap"], refs: [{ op: "ratio", a: SERIES.retail, b: SERIES.wholesale, label: "Minorista / mayorista" }] },
  { keys: ["tipo de cambio real multilateral", "tipo de cambio real", "tcrm", "tcr", "real exchange rate", "competitividad"], refs: [ref(SERIES.reer)] },
  // "Inflación mensual e interanual" names the two published rates. It is not the monthly one read year over year.
  {
    keys: ["inflacion mensual e interanual", "inflacion mensual y la interanual", "inflacion mensual y anual", "inflacion interanual y mensual", "monthly and annual inflation", "monthly and yearly inflation"],
    refs: [ref(SERIES.cpiMonthly), ref(SERIES.cpiYoy)],
    together: true,
    transform: "level",
  },
  { keys: ["inflacion interanual", "inflacion anual", "annual inflation", "yearly inflation", "inflation yoy"], refs: [ref(SERIES.cpiYoy)] },
  { keys: ["expectativas de inflacion", "inflacion esperada", "expected inflation", "inflation expectations", "rem"], refs: [ref(SERIES.rem)] },
  { keys: ["ipc nucleo", "inflacion nucleo", "nucleo", "core inflation", "core cpi", "core"], refs: [ref(SERIES.cpiCore)] },
  { keys: ["ipc regulados", "regulados", "regulated prices", "regulated"], refs: [ref(SERIES.cpiRegulated)] },
  { keys: ["inflacion mensual", "tasa de inflacion", "inflacion", "ipc mensual", "monthly inflation", "inflation"], refs: [ref(SERIES.cpiMonthly)] },
  // "El núcleo menos el nivel general": said next to another index, the general level is the whole index.
  { keys: ["indice de precios al consumidor", "indice de precios", "nivel de precios", "ipc nivel general", "ipc general", "nivel general", "ipc", "price index", "headline cpi", "cpi", "consumer prices", "consumer price index"], refs: [ref(SERIES.cpi)] },
  { keys: ["cer"], refs: [ref(SERIES.cer)] },
  { keys: ["uva", "uvas"], refs: [ref(SERIES.uva)] },
  { keys: ["base monetaria", "la base", "monetary base"], refs: [ref(SERIES.base)] },
  { keys: ["m2"], refs: [ref(SERIES.m2)] },
  { keys: ["circulacion monetaria", "circulante", "currency in circulation"], refs: [ref("bcra.monetarias.16")] },
  { keys: ["badlar"], refs: [ref(SERIES.badlar)] },
  { keys: ["tamar"], refs: [ref(SERIES.tamar)] },
  { keys: ["tasa de politica monetaria", "tasa de politica", "tasa de referencia", "policy rate"], refs: [ref(SERIES.policy)] },
  { keys: ["tasa de plazo fijo", "tasa de depositos", "deposit rate"], refs: [ref("bcra.monetarias.12")] },
  { keys: ["tasa de prestamos personales", "tasa de prestamos", "loan rate"], refs: [ref("bcra.monetarias.14")] },
  { keys: ["tasas de interes", "tasa de interes", "tasas", "tasa", "interest rates", "interest rate", "rates"], refs: [ref(SERIES.badlar)] },
  { keys: ["depositos en dolares", "dollar deposits"], refs: [ref(SERIES.usdDeposits)] },
  { keys: ["prestamos en dolares", "dollar loans"], refs: [ref("bcra.monetarias.125")] },
  { keys: ["plazos fijos", "plazo fijo", "depositos a plazo", "time deposits"], refs: [ref("bcra.monetarias.24")] },
  { keys: ["depositos", "deposits"], refs: [ref(SERIES.deposits)] },
  { keys: ["prestamos", "creditos", "credito", "loans", "credit"], refs: [ref(SERIES.loans)] },
  { keys: ["pasivos remunerados", "remunerated liabilities"], refs: [{ op: "sum", a: SERIES.pases, b: SERIES.leliq, label: "Pases pasivos + LELIQ" }] },
  { keys: ["pases pasivos", "pases"], refs: [ref(SERIES.pases)] },
  { keys: ["leliqs", "leliq"], refs: [ref(SERIES.leliq)] },
  { keys: ["resultado primario", "superavit primario", "deficit primario", "primario", "primary balance", "primary surplus", "primary deficit"], refs: [ref(SERIES.primary)] },
  {
    keys: ["resultado financiero", "superavit financiero", "deficit financiero", "resultado fiscal", "superavit fiscal", "deficit fiscal", "financiero", "superavit", "deficit", "fiscal balance", "fiscal surplus", "fiscal deficit", "surplus", "deficit", "fiscal"],
    refs: [ref(SERIES.financial)],
  },
  { keys: ["intereses de la deuda", "intereses", "interest payments"], refs: [ref(SERIES.interest)] },
  { keys: ["recaudacion tributaria", "recaudacion", "impuestos", "tax revenue", "taxes"], refs: [ref(SERIES.revenue)] },
  { keys: ["pib per capita", "gdp per capita"], refs: [ref(SERIES.gdpPerCapita)] },
  { keys: ["pib en dolares", "gdp in dollars", "gdp in usd"], refs: [ref(SERIES.gdpUsd)] },
  { keys: ["crecimiento del pib", "crecimiento economico", "crecimiento", "gdp growth", "growth"], refs: [ref(SERIES.gdpImf), ref(SERIES.gdpWb)] },
  { keys: ["pib trimestral", "producto bruto", "pib", "pbi", "gdp"], refs: [ref(SERIES.gdp)] },
  { keys: ["actividad economica", "actividad", "emae", "economic activity"], refs: [ref(SERIES.emaeSa)] },
  { keys: ["produccion industrial", "industria", "ipi", "industrial production", "industry", "manufacturing"], refs: [ref(SERIES.ipi)] },
  { keys: ["construccion", "isac", "construction"], refs: [ref(SERIES.isac)] },
  { keys: ["saldo comercial", "balanza comercial", "trade balance", "trade surplus", "trade deficit", "superavit comercial", "deficit comercial"], refs: [{ op: "diff", a: SERIES.exports, b: SERIES.imports, label: "Saldo comercial" }] },
  { keys: ["exportaciones", "expo", "exports"], refs: [ref(SERIES.exports)] },
  { keys: ["importaciones", "impo", "imports"], refs: [ref(SERIES.imports)] },
  { keys: ["cuenta corriente", "current account"], refs: [ref(SERIES.currentAccount)] },
  // The export headings by the initials everyone uses.
  { keys: ["exportaciones moa", "moa"], refs: [ref("sspm.74.3_IEMOA_0_M_48")] },
  { keys: ["exportaciones moi", "moi"], refs: [ref("sspm.74.3_IEMOI_0_M_46")] },
  { keys: ["tasa de desocupacion", "tasa de desempleo", "desocupacion", "desempleo", "unemployment rate", "unemployment"], refs: [ref(SERIES.unemployment)] },
  { keys: ["tasa de empleo", "empleo", "employment rate", "employment"], refs: [ref(SERIES.employment)] },
  { keys: ["linea de pobreza", "poverty line"], refs: [ref(SERIES.povertyLine)] },
  // The basket by its own name is the series published under it (per adult). The poverty line is that basket for a household.
  { keys: ["canasta basica total", "canasta basica", "canasta", "basic basket"], refs: [ref("sspm.150.1_CSTA_BATAL_0_D_20"), ref(SERIES.povertyLine)].slice(0, 1) },
  { keys: ["pobreza", "poverty"], refs: [ref(SERIES.poverty)] },
  { keys: ["salario real", "salarios reales", "real wages", "real wage"], refs: [{ op: "ratio", a: SERIES.wages, b: SERIES.cpi, label: "Índice de salarios / IPC" }], transform: "index" },
  { keys: ["ripte"], refs: [ref(SERIES.ripte)] },
  { keys: ["indice de salarios", "salarios", "salario", "sueldos", "sueldo", "wages", "wage"], refs: [ref(SERIES.wages)] },
  { keys: ["desigualdad", "gini", "inequality"], refs: [ref(SERIES.gini)] },
  { keys: ["poblacion", "population"], refs: [ref("wb.SP.POP.TOTL.ARG")] },
  // Jobs and income.
  {
    keys: ["empleo registrado", "empleo privado", "empleo formal", "asalariados privados", "asalariados registrados", "trabajo registrado", "registered employment", "private employment", "formal employment"],
    refs: [ref(SERIES.privateJobs)],
  },
  { keys: ["empleo publico", "asalariados publicos", "public employment"], refs: [ref(SERIES.publicJobs)] },
  // Jobs by sector, as people name them: "empleo industrial" is the count of private employees in industry.
  {
    keys: ["empleo industrial", "empleo en la industria", "empleo de la industria", "empleo manufacturero", "industrial employment", "manufacturing employment", "manufacturing jobs"],
    refs: [ref("sspm.152.1_ISTRIASEST_2009_M_33")],
  },
  { keys: ["empleo en la construccion", "empleo de la construccion", "empleo en construccion", "construction employment", "construction jobs"], refs: [ref("sspm.152.1_CTRUCCIEST_2009_M_20")] },
  { keys: ["empleo en el comercio", "empleo del comercio", "empleo en comercio", "empleo comercial", "retail employment", "commerce employment"], refs: [ref("sspm.152.1_CRCIO_REST_2009_M_29")] },
  { keys: ["trabajadores registrados", "registered workers"], refs: [ref("sspm.151.1_TL_SIN_TAC_2012_M_15")] },
  { keys: ["monotributistas", "monotributo"], refs: [ref("sspm.151.1_IPENDIETAC_2012_M_36")] },
  { keys: ["tasa de actividad", "activity rate", "participation rate"], refs: [ref("sspm.42.3_EPH_PUNTUATAL_0_M_27")] },
  { keys: ["subocupacion", "underemployment"], refs: [ref("sspm.46.2_ECTST_0_T_36")] },
  { keys: ["empleo informal", "trabajo informal", "informalidad", "informality"], refs: [ref("sspm.52.2_ASDJ_0_0_37")] },
  { keys: ["gasto en jubilaciones", "gasto previsional", "jubilaciones y pensiones", "pension spending"], refs: [ref("sspm.452.2_JUBILACIONVAS_0_T_36_18")] },
  { keys: ["jubilacion minima", "haber minimo", "jubilaciones", "minimum pension"], refs: [ref("sspm.58.1_MP_0_M_24")] },
  { keys: ["canasta alimentaria", "linea de indigencia", "food basket"], refs: [ref("sspm.150.1_CSTA_BARIA_0_D_26")] },
  // Activity and prices.
  { keys: ["capacidad instalada", "capacity utilization", "capacity utilisation"], refs: [ref("sspm.31.3_UNG_2004_M_18")] },
  { keys: ["ventas en supermercados", "supermercados", "consumo", "supermarket sales", "consumption"], refs: [ref("sspm.455.1_VENTAS_PREADA_0_M_44_44")] },
  { keys: ["produccion de autos", "automoviles", "autos", "car production"], refs: [ref("sspm.330.3_PRODUCCIONLES__22")] },
  { keys: ["demanda de electricidad", "demanda electrica", "energia electrica", "electricidad", "electricity demand", "electricity"], refs: [ref("sspm.367.3_DEMANDA_TOTAL__13")] },
  { keys: ["confianza del consumidor", "consumer confidence"], refs: [ref("sspm.380.3_ICC_NACIONNAL_0_T_12")] },
  { keys: ["precios mayoristas", "ipib", "wholesale prices"], refs: [ref("sspm.449.1_NIVEL_GENERAL_0_0_13_97")] },
  { keys: ["alimentos y bebidas", "precio de los alimentos", "alimentos", "food prices"], refs: [ref("sspm.146.3_IALIMENNAL_DICI_M_45")] },
  // External sector.
  {
    keys: ["liquidacion del agro", "liquidacion de divisas", "dolares del agro", "ciara", "agro dollars"],
    said:
      "(?:divisas|dolares)(?: [a-z]+){0,2} (?:que )?(?:liquid\\w+|ingres\\w+|vend\\w+) (?:el |los |las )?(?:agro|campo|cerealeras|exportadores de granos|agroexportadores)|lo que liquid\\w+ (?:el )?(?:agro|campo)|liquidacion(?:es)? del campo|" +
      "(?:dollars|fx|foreign currency)(?: [a-z]+){0,3} (?:sold|brought in|converted) by (?:the )?(?:farm\\w*|agro\\w*|grain) (?:sector|exporters)",
    refs: [ref(SERIES.agroDollars)],
  },
  { keys: ["terminos del intercambio", "terminos de intercambio", "terms of trade"], refs: [ref("sspm.82.2_ITI_2004_T_27")] },
  { keys: ["precios de exportacion", "export prices"], refs: [ref("sspm.80.2_IIPENG_0_T_45")] },
  { keys: ["formacion de activos externos", "fuga de capitales", "atesoramiento", "capital flight"], refs: [ref("sspm.182.1_C_K_FINC_CINC_0_M_56")] },
  { keys: ["turismo", "tourism"], refs: [ref("sspm.185.1_COBRO_SERVJES_0_M_30"), ref("sspm.185.1_PAGO_SERVIJES_0_M_29")] },
  { keys: ["inversion extranjera directa", "inversion directa", "ied", "fdi", "direct investment"], refs: [ref("sspm.160.2_CTA_FINCTA_0_T_41")] },
  // Taxes.
  {
    keys: [
      "recaudacion por tributo",
      "recaudacion por impuesto",
      "recaudacion tributo por tributo",
      "recaudacion impuesto por impuesto",
      "composicion de la recaudacion",
      "tax revenue by tax",
      "revenue by tax",
      "taxes by type",
    ],
    refs: [
      ref(SERIES.vat),
      ref(SERIES.incomeTax),
      ref(SERIES.exportDuties),
      ref("sspm.142.3_DEREC_2001_M_26"),
      ref(SERIES.chequeTax),
      ref("sspm.142.3_BIENE_2001_M_17"),
      ref(SERIES.fuelTax),
      ref("sspm.142.3_IMPUESTO_PAIS_0_M_13_92"),
    ],
    together: true,
  },
  { keys: ["impuesto pais", "pais tax"], refs: [ref("sspm.142.3_IMPUESTO_PAIS_0_M_13_92")] },
  { keys: ["iva", "vat revenue", "vat"], refs: [ref(SERIES.vat)] },
  { keys: ["impuesto a las ganancias", "ganancias", "income tax revenue", "income tax"], refs: [ref(SERIES.incomeTax)] },
  { keys: ["derechos de exportacion", "retenciones a la exportacion", "retenciones a las exportaciones", "retenciones", "export duty revenue", "export duties", "export taxes"], refs: [ref(SERIES.exportDuties)] },
  { keys: ["derechos de importacion", "aranceles", "import duty revenue", "import duties"], refs: [ref("sspm.142.3_DEREC_2001_M_26")] },
  { keys: ["impuesto al cheque", "creditos y debitos", "debitos y creditos", "cheque", "tax on bank debits", "bank debits tax"], refs: [ref(SERIES.chequeTax)] },
  { keys: ["bienes personales", "wealth tax revenue", "wealth tax"], refs: [ref("sspm.142.3_BIENE_2001_M_17")] },
  { keys: ["impuesto a los combustibles", "fuel tax revenue", "fuel taxes", "fuel tax"], refs: [ref(SERIES.fuelTax)] },
  // Debt. The gross stock has no open series; these do.
  { keys: ["adelantos transitorios", "temporary advances"], refs: [ref(SERIES.advances)] },
  { keys: ["depositos del gobierno", "depositos del tesoro", "government deposits"], refs: [ref("bcra.monetarias.1264")] },
  { keys: ["endeudamiento del tesoro", "endeudamiento", "treasury borrowing", "borrowing"], refs: [ref(SERIES.borrowingLocal), ref(SERIES.borrowingForeign)] },
  {
    keys: ["amortizaciones de deuda", "amortizacion de deuda", "amortizaciones", "vencimientos de capital", "debt repayments", "amortization"],
    refs: [ref(SERIES.repaymentLocal), ref(SERIES.repaymentForeign)],
  },
  { keys: ["intereses netos", "net interest"], refs: [ref(SERIES.netInterest)] },
  { keys: ["deuda externa", "external debt"], refs: [ref(SERIES.externalDebt)] },
  { keys: ["servicio de la deuda", "servicios de deuda", "servicio de deuda", "debt service"], refs: [ref(SERIES.debtService)] },
  { keys: ["credito del fmi", "prestamo del fmi", "uso del credito del fmi", "imf credit"], refs: [ref(SERIES.imfCredit)] },
  // Markets and international prices.
  // The series the Secretaría relays stops in April 2024. Where the panel holds BYMA's own indices, the name means the
  // Merval joined across the change of index of October 2026, and the reply says how it is joined.
  { keys: ["merval"], refs: [ref("sspm.169.1_MALVAL_0_0_6")], prefer: [ref("calc.merval-empalmado")] },
  {
    keys: ["msci merval", "merval msci", "merval de byma", "merval byma", "indice merval de byma", "merval actual", "merval nuevo", "current merval"],
    refs: [ref("sspm.169.1_MALVAL_0_0_6")],
    prefer: [ref("byma.index.merval")],
  },
  {
    keys: ["merval anterior", "merval viejo", "merval previo", "merval antes del msci", "previous merval", "old merval"],
    refs: [ref("sspm.169.1_MALVAL_0_0_6")],
    prefer: [ref("byma.index.merval-previo")],
  },
  {
    keys: ["indice general de byma", "byma general", "msci byma general", "indice general byma", "indice general de la bolsa"],
    refs: [ref("wbgem.DSTKMKTXD.ARG")],
    prefer: [ref("byma.index.general")],
  },
  // "Merval diario" is how people ask for a daily index. Without BYMA's, it is the one this panel calculates.
  {
    keys: ["merval diario", "merval por dia", "merval dia a dia", "daily merval"],
    refs: [ref("calc.panel-lider")],
    prefer: [ref("calc.merval-empalmado")],
    settled: true,
  },
  // The official Merval series stops in April 2024. This monthly index is the open one that goes on.
  { keys: ["indice bursatil", "indice de la bolsa", "bolsa argentina", "bolsa portena", "stock market index", "stock market", "equity index"], refs: [ref("wbgem.DSTKMKTXD.ARG")] },
  // The daily index this panel calculates from the closes of the leader panel. It is not the Merval, and the reply says so.
  {
    keys: ["panel lider", "indice diario de acciones", "indice de acciones diario", "acciones lideres", "leader panel", "daily equity index"],
    refs: [ref("calc.panel-lider")],
    // "Merval diario" is how people ask for it, and its title says it is not the Merval: the model would send them to the series that stopped in 2024.
    settled: true,
  },
  // Rates and currencies abroad.
  {
    keys: [
      "treasury a 10 anos", "treasury 10 anos", "treasury de 10 anos", "treasuries a 10 anos", "tasa a 10 anos de estados unidos", "tasa de 10 anos de estados unidos", "tasa a 10 anos de eeuu", "tasa a 10 anos de ee.uu.",
      "bono a 10 anos de estados unidos", "bono del tesoro de estados unidos a 10 anos", "bono del tesoro de ee.uu. a 10 anos", "bono americano a 10 anos", "tasa larga de estados unidos", "tasa larga americana",
      "10 year treasury", "10-year treasury", "ten year treasury", "us 10 year", "us 10y", "ust 10y", "treasury 10y",
      "10 anos yanqui", "10 anos americano", "10 anos de estados unidos", "10 anos de eeuu", "diez anos yanqui", "us 10-year yield", "us 10-year", "10-year yield", "10 year yield",
    ],
    refs: [ref("ust.10y")],
  },
  {
    keys: [
      "treasury a 2 anos", "treasury 2 anos", "treasury de 2 anos", "treasuries a 2 anos", "tasa a 2 anos de estados unidos", "tasa de 2 anos de estados unidos", "tasa a 2 anos de eeuu", "tasa a 2 anos de ee.uu.",
      "bono a 2 anos de estados unidos", "bono del tesoro de estados unidos a 2 anos", "bono del tesoro de ee.uu. a 2 anos", "bono americano a 2 anos", "tasa corta de estados unidos", "tasa corta americana",
      "2 year treasury", "2-year treasury", "two year treasury", "us 2 year", "us 2y", "ust 2y", "treasury 2y",
      "2 anos yanqui", "2 anos americano", "2 anos de estados unidos", "2 anos de eeuu", "dos anos yanqui", "us 2-year yield", "us 2-year", "2-year yield", "2 year yield",
    ],
    refs: [ref("ust.2y")],
  },
  {
    keys: [
      "treasuries", "bonos del tesoro de estados unidos", "bonos del tesoro de ee.uu.", "bonos del tesoro americano", "bonos americanos", "tasas de estados unidos", "tasas de eeuu", "tasas de ee.uu.", "tasas americanas",
      "curva de estados unidos", "us treasuries", "us treasury yields", "treasury yields", "us yields",
    ],
    refs: [ref("ust.2y"), ref("ust.10y")],
    together: true,
  },
  {
    keys: ["tasa de la fed", "tasa de la reserva federal", "tasa de fondos federales", "fondos federales", "fed funds", "federal funds rate", "federal funds", "fed rate", "effr"],
    refs: [ref("nyfed.effr")],
  },
  { keys: ["tasa sofr", "sofr"], refs: [ref("nyfed.sofr")] },
  {
    keys: ["dxy", "indice dolar", "indice del dolar", "indice amplio del dolar", "dolar global", "dolar amplio", "dolar en el mundo", "fortaleza del dolar", "dollar index", "broad dollar"],
    refs: [ref("fed.usd-broad")],
  },
  { keys: ["euro dolar", "euro dollar", "euro-dollar", "euro-dolar", "euro en dolares", "dolares por euro", "eurusd", "eur/usd", "euro"], refs: [ref("ecb.eurusd")] },
  { keys: ["brazilian real per dollar", "real brasileno por dolar", "real per dollar", "real por dolar", "reales por dolar", "el real", "real brasileno", "real de brasil","dolar en brasil", "tipo de cambio de brasil", "brazilian real", "usdbrl", "brlusd", "ptax"], refs: [ref("bcb.brlusd")] },
  { keys: ["tasa selic", "selic", "tasa de brasil", "tasa de interes de brasil", "brazil policy rate", "brazil rate"], refs: [ref("bcb.selic")] },
  { keys: ["galicia", "ggal"], refs: [ref(SERIES.ggal)] },
  { keys: ["ypfd", "ypf"], refs: [ref(SERIES.ypf)] },
  { keys: ["acciones", "stocks", "equities"], refs: [ref(SERIES.ggal), ref(SERIES.ypf)], together: true },
  { keys: ["bonar 2030", "al30"], refs: [ref(SERIES.al30)] },
  { keys: ["global 2030", "gd30"], refs: [ref(SERIES.gd30)] },
  // The same two bonds as they trade in dollars: the ticker with a D.
  { keys: ["al30d", "al30 en dolares", "al30 in dollars"], refs: [ref("d912.al30d")] },
  { keys: ["gd30d", "gd30 en dolares", "gd30 in dollars"], refs: [ref("d912.gd30d")] },
  { keys: ["aceite de soja", "soybean oil"], refs: [ref("wbc.soybean-oil")] },
  { keys: ["harina de soja", "soybean meal"], refs: [ref("wbc.soybean-meal")] },
  { keys: ["precio de la soja", "soja", "soybeans", "soybean", "soy"], refs: [ref(SERIES.soybeans)] },
  { keys: ["maiz", "maize", "corn"], refs: [ref(SERIES.maize)] },
  { keys: ["trigo", "wheat"], refs: [ref(SERIES.wheat)] },
  { keys: ["carne vacuna", "carne", "beef"], refs: [ref("wbc.beef")] },
  { keys: ["petroleo brent", "brent", "petroleo", "crudo", "crude oil", "oil"], refs: [ref(SERIES.brent)] },
  { keys: ["wti"], refs: [ref(SERIES.wti)] },
  { keys: ["gas natural", "henry hub", "natural gas"], refs: [ref("wbc.gas-us")] },
  { keys: ["oro", "gold"], refs: [ref(SERIES.gold)] },
  { keys: ["cobre", "copper"], refs: [ref(SERIES.copper)] },
  {
    keys: ["materias primas", "commodities", "precios internacionales", "international prices"],
    refs: [ref(SERIES.soybeans), ref(SERIES.maize), ref(SERIES.wheat), ref(SERIES.brent)],
  },
  // The monthly debt bulletin. Without that source the stock answers as a gap, as before.
  {
    keys: ["composicion de la deuda", "deuda por moneda", "deuda en pesos y en dolares", "debt by currency", "debt composition"],
    // The seven rows add up to the debt in normal payment situation.
    refs: [
      ref(SERIES.debtPesos), ref(SERIES.debtPesosCer), ref(SERIES.debtDollars), ref(SERIES.debtSdr),
      ref(SERIES.debtEuros), ref(SERIES.debtYen), ref(SERIES.debtOtherCurrencies),
    ],
    together: true,
    mark: "stack",
  },
  {
    keys: ["deuda por instrumento", "debt by instrument"],
    // The seven rows add up to the gross debt.
    refs: [
      ref(SERIES.debtBonds), ref(SERIES.debtLoans), ref(SERIES.debtShort), ref(SERIES.debtBillsLong),
      ref(SERIES.debtAdvancesExtra), ref(SERIES.debtPending), ref(SERIES.debtDeferred),
    ],
    together: true,
    mark: "stack",
  },
  {
    keys: ["deuda por legislacion", "deuda por ley", "debt by law", "debt by governing law"],
    refs: [ref(SERIES.debtLawLocal), ref(SERIES.debtLawForeign)],
    together: true,
    mark: "stack",
  },
  {
    keys: [
      "variacion de la deuda", "variaciones de la deuda", "por que cambio la deuda", "por que subio la deuda", "por que crecio la deuda",
      "factores de la deuda", "cambio de la deuda", "why did the debt rise", "why the debt rose", "why the debt changed", "change in debt", "debt change",
    ],
    // The eight rows add up to the month's total change.
    refs: [
      ref(SERIES.debtNetOperations), ref(SERIES.debtCapitalization), ref(SERIES.debtCerAdjustment), ref(SERIES.debtFxAdjustment),
      ref(SERIES.debtOtherAdjustments), ref(SERIES.debtGuarantees), ref(SERIES.debtConsolidation), ref(SERIES.debtUntendered),
    ],
    together: true,
    mark: "stack",
    note: "debtChange",
  },
  {
    keys: ["emisiones y amortizaciones", "financiamiento y amortizaciones", "deuda tomada y pagada", "refinanciacion de la deuda", "debt issued and repaid"],
    refs: [ref(SERIES.debtFinancing), ref(SERIES.debtRepayments)],
    together: true,
    mark: "bars",
  },
  {
    keys: [
      "pagos de deuda", "pagos de la deuda", "pagos mensuales de deuda", "capital e intereses pagados", "capital e intereses de la deuda", "amortizacion e intereses pagados",
      "principal and interest paid on public debt", "principal and interest paid", "principal and interest", "debt payments",
    ],
    refs: [ref(SERIES.debtPaidPrincipal), ref(SERIES.debtPaidInterest)],
    together: true,
    mark: "stack",
  },
  {
    // What the debt accrues is paid in cash or added to the principal: the monthly bulletin publishes each part, and no single figure.
    keys: ["intereses que devenga la deuda", "intereses devenga la deuda", "intereses devenga", "intereses devengados de la deuda", "intereses devengados", "intereses que devenga", "accrued interest"],
    refs: ACCRUED_INTEREST,
    together: true,
    mark: "stack",
    note: "accrued",
  },
  {
    keys: ["intereses capitalizados de la deuda", "capitalizacion de la deuda", "intereses capitalizados", "capitalizacion de intereses", "capitalized interest"],
    refs: [ref(SERIES.debtCapitalization)],
  },
  {
    keys: ["intereses pagados de la deuda", "intereses pagados", "interest paid"],
    // What was paid, in the past tense, is the monthly bulletin's row. What the debt accrues or what falls due is another.
    said: "intereses(?: (?!devenga)[a-z]+){0,5} (?:que )?se pagaron|intereses(?: [a-z]+){0,4} pagados? en el mes|interest(?: [a-z]+){0,5} (?:that was |that were )?paid (?:in|during|each|every|per) (?:the )?month",
    refs: [ref(SERIES.debtPaidInterest)],
  },
  {
    keys: ["capital pagado de la deuda", "capital pagado", "amortizaciones pagadas", "principal paid", "principal repaid"],
    said:
      "(?:capital|amortizaci\\w+)(?: [a-z]+){0,6} (?:que )?(?:se pago|se pagaron|se cancelo|se cancelaron)|(?:capital|amortizaci\\w+)(?: [a-z]+){0,4} pagad[oa]s? en el mes|" +
      "principal(?: [a-z]+){0,5} (?:that was |that were )?(?:paid|repaid) (?:in|during|each|every|per) (?:the )?month",
    refs: [ref(SERIES.debtPaidPrincipal)],
  },
  // The parts of the stock by the names people give them, which are not the words of the bulletin's rows.
  { keys: ["deuda en pesos cer", "deuda en pesos con cer", "deuda ajustable por cer", "deuda ajustada por cer", "deuda cer", "pesos cer", "cer-linked debt"], refs: [ref(SERIES.debtPesosCer)] },
  {
    keys: ["deuda en pesos sin ajuste", "deuda en pesos nominal", "deuda en pesos nominales", "deuda en pesos a tasa fija", "pesos sin ajuste", "pesos no ajustables", "unadjusted peso debt"],
    refs: [ref(SERIES.debtPesos)],
  },
  {
    keys: ["deuda bajo ley argentina", "deuda bajo ley local", "deuda ley argentina", "deuda ley local", "bajo ley argentina", "bajo ley local", "ley argentina", "ley local", "legislacion argentina", "local-law debt"],
    refs: [ref(SERIES.debtLawLocal)],
  },
  {
    keys: ["deuda bajo ley extranjera", "deuda ley extranjera", "bajo ley extranjera", "ley extranjera", "legislacion extranjera", "foreign-law debt"],
    refs: [ref(SERIES.debtLawForeign)],
  },
  { keys: ["deuda nueva", "endeudamiento neto", "new debt", "net borrowing"], refs: [ref(SERIES.debtNetOperations)] },
  {
    keys: ["deuda con el fmi", "deuda con el fondo", "debe al fmi", "debe al fondo", "debemos al fmi", "debemos al fondo", "debt with the imf", "imf debt", "owed to the imf", "owes the imf"],
    refs: [ref(SERIES.debtImf)],
  },
  // The quarterly workbook, by the names people give its figures. The published ratio to GDP is the one meant: the stock in
  // dollars over the GDP at 2004 prices is not a ratio anyone reads.
  {
    keys: ["deuda sobre pib", "deuda sobre el pib", "deuda pib", "deuda en relacion al pib", "deuda como porcentaje del pib", "deuda en porcentaje del pib", "ratio de deuda", "debt to gdp", "debt-to-gdp", "debt over gdp"],
    said:
      "deuda[a-z ]{0,25} (?:respecto|en relacion|relativ[ao]|comparad[ao]|en terminos|como (?:porcentaje|proporcion|parte)|en puntos|sobre)[a-z ]{0,12} (?:pib|pbi|producto)|" +
      "debt[a-z ]{0,25} (?:relative to|as a (?:share|percentage|percent|fraction) of|compared (?:to|with)|in terms of|over|to)(?: the)? gdp",
    refs: [ref("sfin.debtq.gdp-share")],
  },
  {
    keys: [
      "tasa promedio de la deuda en pesos", "tasa de la deuda en pesos", "tasa de interes de la deuda en pesos", "costo de la deuda en pesos",
      "average rate of the peso debt", "rate on the peso debt", "cost of the peso debt",
    ],
    said:
      "(?:tasa|interes|costo|cuanto (?:paga|cuesta)|a cuanto (?:le )?sale)[a-z ]{0,40} (?:deuda|debe|adeuda)[a-z ]{0,20} en pesos|" +
      "(?:rate|cost)[a-z ]{0,40} peso[a-z -]{0,14} debt|(?:rate|cost)[a-z ]{0,40} (?:debt|owes)[a-z ]{0,20} in pesos",
    refs: [ref("sfin.debtq.avg-rate-pesos")],
  },
  {
    keys: ["tasa promedio de la deuda cer", "tasa de la deuda cer", "tasa de la deuda ajustable por cer", "tasa de la deuda en pesos cer", "costo de la deuda cer", "rate on the cer debt"],
    // "A cuánto toma plata el Tesoro en pesos ajustados por inflación": what it pays on the debt that follows prices.
    said:
      `(?:tasa|interes|costo|cuanto (?:paga|cuesta)|a cuanto (?:le )?sale|a cuanto (?:${BORROWS}))[a-z ]{0,60} (?:cer|ajustad\\w+ (?:por|a) (?:la )?inflacion|indexad\\w+|atad\\w+ a (?:la inflacion|los precios))|` +
      "(?:rate|cost)[a-z ]{0,40} (?:cer|inflation[- ](?:linked|indexed|adjusted))[a-z -]{0,20}(?:debt|bonds?|borrow\\w*)",
    refs: [ref("sfin.debtq.avg-rate-cer")],
  },
  {
    keys: [
      "tasa promedio de la deuda en dolares", "tasa de la deuda en dolares", "tasa de interes de la deuda en dolares", "costo de la deuda en dolares",
      "average rate of the dollar debt", "rate on the dollar debt", "cost of the dollar debt",
    ],
    said:
      "(?:tasa|interes|costo|cuanto (?:paga|cuesta)|a cuanto (?:le )?sale)[a-z ]{0,40} (?:deuda|debe|adeuda)[a-z ]{0,20} en (?:dolares|moneda extranjera)|" +
      "(?:rate|cost)[a-z ]{0,40} (?:dollar|usd|foreign[- ]currency)[a-z -]{0,14} debt|(?:rate|cost)[a-z ]{0,40} (?:debt|owes)[a-z ]{0,20} in (?:dollars|usd|foreign currency)",
    refs: [ref("sfin.debtq.avg-rate-dollars")],
  },
  {
    keys: [
      "tasa promedio ponderada de la deuda", "tasa promedio de la deuda", "tasa de interes de la deuda", "tasa de la deuda", "tasa que paga la deuda", "tasa que paga el tesoro", "costo de la deuda",
      "costo promedio de la deuda", "a que tasa se endeuda", "a que tasa esta la deuda", "average rate of the debt", "average interest rate on the debt", "cost of debt", "cost of the debt",
    ],
    said:
      "(?:que tasa|a que tasa|cuanto (?:le )?cuesta|a cuanto (?:le )?sale|cuanto (?:le )?sale)[a-z ]{0,40} (?:deuda|lo que debe|endeud\\w+)|" +
      // "A cuánto toma plata el Tesoro": the price of its borrowing, said with no word for a rate.
      `a cuanto (?:${BORROWS})[a-z ]{0,30} (?:tesoro|estado|gobierno|hacienda)|a cuanto (?:${BORROWS}) (?:plata|deuda|fondos|pesos|prestad\\w+)|` +
      "(?:what|which|average|avg) (?:interest )?(?:rate|cost)[a-z ]{0,40} (?:debt|owes|borrow\\w*)|how (?:much|expensive)[a-z ]{0,30} debt (?:cost|costs)",
    refs: [ref("sfin.debtq.avg-rate")],
  },
  {
    keys: ["vida promedio de la deuda", "vida promedio", "plazo promedio de la deuda", "plazo promedio", "duracion promedio de la deuda", "average life of the debt", "average life", "average maturity"],
    said:
      "(?:anos|plazo|vida|duracion|madurez)[a-z ]{0,30} (?:promedio|media|medio)[a-z ]{0,30} deuda|a cuantos anos[a-z ]{0,30} deuda|a que plazo[a-z ]{0,30} deuda|" +
      "(?:average|avg|mean) (?:life|maturity|tenor|term|duration)[a-z ]{0,25} debt|how long[a-z ]{0,30} debt[a-z ]{0,25} (?:matur\\w+|last\\w*|run\\w*)",
    refs: [ref("sfin.debtq.avg-life")],
  },
  {
    keys: [
      "vencimientos de los proximos doce meses", "vencimientos de los proximos 12 meses", "vencimientos a doce meses", "vencimientos a 12 meses", "vencimientos del proximo ano",
      "maturities in the next twelve months", "maturities in the next 12 months", "debt due in the next twelve months", "debt due in the next 12 months",
    ],
    refs: [ref("sfin.debtq.capital-12m"), ref("sfin.debtq.interest-12m")],
    together: true,
  },
  {
    // The capital alone, when the request says it is the principal that is asked about.
    keys: ["capital que vence en los proximos 12 meses", "capital que vence en los proximos doce meses", "capital a pagar en 12 meses", "principal due in the next 12 months", "principal due in the next twelve months"],
    said:
      "(?:capital|amortizaci\\w+)[a-z ]{0,60} (?:proximos|siguientes) (?:12|doce) meses|(?:capital|amortizaci\\w+)[a-z ]{0,40} (?:proximo ano|ano que viene)|" +
      "principal[a-z ]{0,70} (?:next|coming|following) (?:12|twelve) months|principal[a-z ]{0,50} (?:next|coming) year",
    refs: [ref("sfin.debtq.capital-12m")],
  },
  {
    keys: ["deuda interna", "deuda en manos de residentes", "deuda con residentes", "domestic debt", "debt held by residents"],
    // "No residentes" is the series after this one: the words between the debt and "residentes" never hold a "no".
    said:
      "deuda(?: (?!no )[a-z]+){0,5} (?:con|en manos de|en poder de|a) (?:los |las )?(?:residentes|locales|argentinos|acreedores (?:locales|internos|del pais))|" +
      "debt(?: (?!non)[a-z]+){0,5} (?:held|owned|owed) (?:by|to) (?:residents|locals|domestic \\w+)|(?:locally|domestically)[- ]held (?:public )?debt",
    refs: [ref("sfin.debtq.internal")],
  },
  {
    keys: ["deuda en manos de no residentes", "deuda con no residentes", "deuda del tesoro con no residentes", "debt held by non-residents", "debt held by nonresidents"],
    said:
      "deuda[a-z ]{0,30} (?:en manos|en poder|en tenencia|tienen|tiene)[a-z ]{0,12} (?:no residentes|extranjeros|exterior|afuera)|deuda[a-z ]{0,20} (?:con|a) (?:los )?(?:no residentes|extranjeros|acreedores (?:del exterior|externos|extranjeros))|" +
      "debt[a-z ]{0,25} (?:held|owned|owed)[a-z ]{0,10} (?:by|to) (?:foreign\\w*|non-?residents|outsiders)|foreign[- ]held (?:public )?debt",
    refs: [ref("sfin.debtq.external")],
  },
  { keys: ["deuda con organismos oficiales", "deuda bilateral", "acreedores bilaterales", "prestamos bilaterales", "club de paris", "bilateral debt", "bilateral lenders", "official lenders"], refs: [ref("sfin.debtq.official")] },
  {
    keys: ["stock de deuda", "deuda soberana", "deuda bruta", "deuda publica", "deuda del tesoro", "deuda", "sovereign debt", "gross debt", "public debt", "debt"],
    refs: [ref(SERIES.debtGross)],
    unavailable: "debt.stock.gross",
  },
  // The two bond prices the panel has. Without that source the word opens the debt view, as before.
  { keys: ["bonos soberanos", "bonos del pais", "bonos", "sovereign bonds", "bonds"], refs: [ref(SERIES.al30), ref(SERIES.gd30)], preset: "debt", together: true },
  // The dollar curve the panel has is the yield of the two 2030 bonds, which it calculates. Read before the debt view the
  // plain "curva" opens, and before "AL30/GD30" is read as a quotient of their prices.
  {
    keys: [
      "curva al30/gd30",
      "curva al30 gd30",
      "curva al30 y gd30",
      "curva del al30 y el gd30",
      "curva soberana",
      "curva soberana en dolares",
      "curva de bonos",
      "curva de los bonos",
      "curva de bonos en dolares",
      "curva de los bonos en dolares",
      "curva de rendimientos de los bonos",
      "curva en dolares",
      "rendimiento de los bonos",
      "rendimientos de los bonos",
      "tir de los bonos",
      "sovereign yield curve",
      "sovereign curve",
      "sovereign dollar bond yield curve",
      "sovereign bond yields",
      "argentine bond yields",
      "al30/gd30 curve",
    ],
    refs: [ref("calc.tir.al30"), ref("calc.tir.gd30")],
    together: true,
  },
  { keys: ["yields", "curva de rendimientos", "curva", "yield curve"], preset: "debt" },
];

/**
 * Dated measures a message can name. The first id is the one meant when the
 * message gives no year; a year in the message picks another of the list.
 * Earlier entries are the more specific ones and are read first.
 */
const CONTROLS = "cepo cambiario|cepo|control de cambios|controles de cambio|controles cambiarios|currency controls|capital controls|exchange controls|fx controls";
const EVENT_WORDS: Array<{ pattern: string; ids: string[]; needsCue?: boolean }> = [
  {
    pattern: `(?:levant\\w+|apertura|abr\\w+|abie\\w+|salida|sali\\w+|sac[ao]\\w*|quit\\w+|fin|final|elimin\\w+|lift\\w*|end|removal)(?: \\w+){0,3} (?:${CONTROLS})`,
    ids: ["fx-controls.2025-04-11", "fx-controls.2015-12-17"],
  },
  { pattern: `(?:${CONTROLS})(?: \\w+){0,3} (?:levant\\w+|abr\\w+|abie\\w+|termin\\w+|lift\\w*|end\\w*)`, ids: ["fx-controls.2025-04-11", "fx-controls.2015-12-17"] },
  { pattern: CONTROLS, ids: ["fx-controls.2025-04-11", "fx-controls.2019-09-01", "fx-controls.2015-12-17", "fx-controls.2011-10-28"] },
  { pattern: "devaluacion\\w*|devaluation|salto cambiario", ids: ["fx-regime.2023-12-12", "fx-regime.2023-08-14", "fx-regime.2002-01-06"] },
  { pattern: "bandas cambiarias|bandas|flotacion|currency bands", ids: ["fx-regime.2025-04-11", "fx-regime.2026-01-01"] },
  { pattern: "crawling peg", ids: ["fx-regime.2023-12-12", "fx-regime.2025-02-01"] },
  { pattern: "dolar soja|soy dollar", ids: ["fx-regime.2022-09-05", "fx-regime.2023-09-05"] },
  { pattern: "fin de la convertibilidad|convertibilidad|convertibility", ids: ["fx-regime.2002-01-06"] },
  { pattern: "pesificacion", ids: ["fx-regime.2002-02-03"] },
  { pattern: "corralito", ids: ["fx-controls.2001-12-01"] },
  { pattern: "default", ids: ["debt.2001-12-23"] },
  { pattern: "reperfilamiento|reprofiling", ids: ["debt.2019-08-29"] },
  { pattern: "canje de (?:la )?deuda|canje|reestructuracion\\w*|debt swap|restructuring", ids: ["debt.2020-08-31", "debt.2005-03-04"] },
  { pattern: "holdouts|fondos buitre", ids: ["debt.2016-04-22"] },
  { pattern: "swap (?:con|del) (?:el )?(?:tesoro|estados unidos|eeuu)|us treasury swap", ids: ["debt.2025-10-09"] },
  {
    pattern: "acuerdo con el fmi|programa (?:con el|del) fmi|stand.?by|imf (?:deal|program|programme|agreement)",
    ids: ["debt.2025-04-11", "debt.2022-03-25", "debt.2018-06-20"],
  },
  { pattern: "las paso|paso de 2019|paso 2019|primarias", ids: ["elections.2019-08-11"] },
  { pattern: "elecciones legislativas|legislativas|elecciones|elections?|midterms?", ids: ["elections.2025-10-26", "elections.2019-08-11"] },
  { pattern: "cuarentena|aislamiento|pandemia|lockdown|pandemic|covid", ids: ["external.2020-03-20"] },
  { pattern: "blanqueo|sinceramiento fiscal|tax amnesty", ids: ["fiscal.2024-07-08", "fiscal.2016-07-22"] },
  // The tax is also a revenue series. Its name is a measure only next to a word that asks for a before and after.
  { pattern: "(?:fin|final|termin\\w+|elimin\\w+|vencimiento|end|expiry)(?: \\w+){0,3} impuesto pais", ids: ["fx-regime.2024-12-23"], needsCue: true },
  { pattern: "impuesto pais|pais tax", ids: ["fx-regime.2019-12-23", "fx-regime.2023-12-13.b", "fx-regime.2024-12-23"], needsCue: true },
];

/** The words that ask for one number on a tile. "Dato" and "indicador" are left out: they also appear in plain questions. */
// "Dólar tarjeta" and "card dollar" are a quote, not a tile.
const STAT_WORDS =
  "(?<!dolar )tarjetas?|kpi|numero|numerito|number|tiles?|cards?(?! dollar)|recuadro|cuadrito|solo el numero|nada mas que el numero|just the number|valor de hoy|valor actual|ultimo valor|latest value|current value|(?:tiene|marca|muestra|vale) hoy|hoy (?:tiene|marca|muestra|vale)|latest(?! (?:auction|data|tender|bulletin|report|news|figures))";

/** The norm an event title cites, as a key: "decreto 526/2025", "com a 8226", "ley 27541", "rg 3550". */
const NORM = /(?<![a-z0-9])(decreto|dnu|ley|comunicacion a|com\.? a|rg|resolucion general)\s+(?:n[.o]?\s+)?(\d[\d.]*(?:\/\d{4})?)/g;
function normKeys(text: string): Array<{ key: string; index: number; length: number }> {
  return [...text.matchAll(NORM)].map((match) => {
    const kind = /^com/.test(match[1] ?? "") ? "com a" : /^(?:rg|resolucion)/.test(match[1] ?? "") ? "rg" : /^(?:decreto|dnu)/.test(match[1] ?? "") ? "decreto" : "ley";
    return { key: `${kind} ${(match[2] ?? "").replace(/\.(?=\d)/g, "").replace(/\.$/, "")}`, index: match.index, length: match[0].replace(/\.$/, "").length };
  });
}
const EVENTS_BY_NORM = new Map<string, string>();
for (const event of POLICY_EVENTS) {
  for (const norm of normKeys(normalizeText(`${event.es} ${event.en.replace(/decree/gi, "decreto").replace(/law/gi, "ley").replace(/comm\./gi, "com.")}`))) {
    if (!EVENTS_BY_NORM.has(norm.key)) EVENTS_BY_NORM.set(norm.key, event.id);
    // "Decreto 609" without its year, when only one measure has that number.
    const bare = norm.key.replace(/\/\d{4}$/, "");
    if (bare !== norm.key) EVENTS_BY_NORM.set(bare, EVENTS_BY_NORM.has(bare) && EVENTS_BY_NORM.get(bare) !== event.id ? "" : event.id);
  }
}
/** Words of an event title that say nothing about which measure it is. */
const EVENT_FILLER = new Set(["del", "las", "los", "por", "con", "una", "que", "para", "sobre", "the", "and", "for", "with", "from", "millones", "million", "usd", "pesos"]);

/** Every event by its title, in both languages, for a message that describes a measure in its own words. */
const EVENT_TITLES = {
  es: POLICY_EVENTS.map((event) => ({ id: event.id, title: event.es })),
  en: POLICY_EVENTS.map((event) => ({ id: event.id, title: event.en })),
};
/** The words after which a message describes a measure: "después de que el BCRA dejó de licitar Leliq". */
const EVENT_CUE =
  /(?<![a-z0-9])(?:antes y despues de(?:l| la| los| las| que)?|despues de(?:l| la| los| las| que)?|luego de(?:l| la| los| las| que)?|tras(?: el| la| los| las)?|a partir de(?:l| la| los| las| que)|desde que|cuando|alrededor de(?:l| la| los| las)?|en torno a(?:l| la| los| las)?|before and after(?: the)?|after(?: the)?|around(?: the)?|when|since(?: the)?)(?![a-z0-9])/g;

interface EventHits {
  ids: string[];
  /** The message with the words that named a measure blanked, so they are not read again as series. */
  rest: string;
  /** Measures the words fit equally. None is picked: the reply lists them. */
  options: string[];
}

/**
 * The milestones a message names. `seen` is the same message with the words of a long series title
 * blanked: "reestructuración" inside "Deuda elegible pendiente de reestructuración" names a series, not the 2020 swap.
 * A measure is named by a word of the list above, by the number of its decree, law or communication,
 * or, after a cue such as "después de que", by the words of its own title.
 */
function findEvents(text: string, seen: string = text): EventHits {
  const years = [...text.matchAll(/(?<![a-z0-9.\-/])((?:19|20)\d{2})(?![a-z0-9\-/%])/g)].map((match) => match[1] ?? "");
  const blank = (value: string, from: number, length: number) => `${value.slice(0, from)}${" ".repeat(length)}${value.slice(from + length)}`;
  let rest = text;
  let left = seen;
  const ids: string[] = [];
  const take = (id: string | undefined, from: number, length: number) => {
    if (id && eventById(id) && !ids.includes(id) && ids.length < MAX_ANCHORS) ids.push(id);
    rest = blank(rest, from, length);
    left = blank(left, from, length);
  };
  for (const norm of normKeys(text)) {
    const id = EVENTS_BY_NORM.get(norm.key);
    if (id) take(id, norm.index, norm.length);
  }
  const cued =
    new RegExp(EVENT_CUE.source).test(text) || has(text, "que paso|como afect\\w+|como impact\\w+|como reaccion\\w+|efecto de|efecto del|impacto de|impacto del|what happened|effect of|impact of");
  for (const entry of EVENT_WORDS) {
    if (entry.needsCue && !cued) continue;
    const match = new RegExp(`(?<![a-z0-9])(?:${entry.pattern})(?![a-z0-9])`).exec(left);
    if (!match) continue;
    take(entry.ids.find((item) => years.some((year) => item.includes(`.${year}-`))) ?? entry.ids[0], match.index, match[0].length);
  }
  const options: string[] = [];
  if (ids.length === 0) {
    for (const cue of left.matchAll(EVENT_CUE)) {
      const from = cue.index + cue[0].length;
      const tail = left.slice(from);
      const found = [EVENT_TITLES.es, EVENT_TITLES.en].map((titles) => matchSeriesNames(tail, titles));
      const hit = found.flatMap((item) => item.hits).sort((a, b) => b.score - a.score || b.matched - a.matched)[0];
      if (hit) {
        take(hit.id, from + hit.index, hit.end - hit.index);
        break;
      }
      const choice = found.flatMap((item) => item.choices)[0];
      if (choice) {
        // A year in the message settles it when only one of the candidates is from that year.
        const dated = choice.ids.filter((id) => years.some((year) => id.includes(`.${year}-`)));
        if (dated.length === 1) take(dated[0], from + choice.index, choice.end - choice.index);
        else options.push(...choice.ids.filter((id) => !options.includes(id)));
        break;
      }
    }
  }
  return { ids, rest, options };
}

const PRESET_WORDS: Array<{ preset: PresetId; keys: string[] }> = [
  { preset: "overview", keys: ["panorama", "resumen", "general", "overview", "inicio", "home"] },
  { preset: "reserves", keys: ["reservas", "reserves"] },
  { preset: "fx", keys: ["dolar", "tipo de cambio", "cambiario", "fx", "exchange rate", "dollar"] },
  { preset: "prices", keys: ["precios", "inflacion", "prices", "inflation"] },
  { preset: "money", keys: ["dinero", "monetario", "monetaria", "tasas", "money", "monetary", "rates"] },
  { preset: "fiscal", keys: ["fiscal", "fiscales"] },
  { preset: "activity", keys: ["actividad", "activity"] },
  { preset: "external", keys: ["externo", "comercio exterior", "comercio", "external", "trade"] },
  { preset: "social", keys: ["social", "empleo", "pobreza", "salarios", "jobs", "labour", "labor"] },
  { preset: "debt", keys: ["deuda", "bonos", "debt", "bonds"] },
  { preset: "markets", keys: ["mercados", "mercado", "acciones", "materias primas", "commodities", "markets", "market"] },
  { preset: "analysis", keys: ["cruces", "analisis", "correlaciones", "analysis", "correlations", "crosses"] },
];
/** The view of the forecasts. "Agregá al tablero un pronóstico" asks for a forecast, so the word has to be said of the view. */
const FORECASTS_VIEW = "(?:(?:vista|view)|(?:vista|tablero|panel|view|dashboard) (?:de|of)) (?:(?:los|the) )?(?:pronosticos?|forecasts?)|forecasts? (?:view|dashboard)";

const MONTHS: Record<string, number> = {
  enero: 1, ene: 1, january: 1, jan: 1,
  febrero: 2, feb: 2, february: 2,
  marzo: 3, mar: 3, march: 3,
  abril: 4, abr: 4, april: 4, apr: 4,
  mayo: 5, may: 5,
  junio: 6, jun: 6, june: 6,
  julio: 7, jul: 7, july: 7,
  agosto: 8, ago: 8, august: 8, aug: 8,
  septiembre: 9, setiembre: 9, sep: 9, sept: 9, september: 9,
  octubre: 10, oct: 10, october: 10,
  noviembre: 11, nov: 11, november: 11,
  diciembre: 12, dic: 12, december: 12, dec: 12,
};

function wordPattern(phrase: string): RegExp {
  return new RegExp(`(?<![a-z0-9])${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`);
}

function has(text: string, pattern: string): boolean {
  return new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`).test(text);
}

// ── Dates ──────────────────────────────────────────────────────────────────

interface DateHit {
  index: number;
  length: number;
  /** First and last day the expression names. A single day has both equal. */
  start: string;
  end: string;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function lastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function validDay(year: number, month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= lastDayOfMonth(year, month) && year >= 1900 && year <= 2100;
}

/** Every date expression in the text, in reading order, without overlaps. */
function findDates(text: string, today: string): DateHit[] {
  const hits: DateHit[] = [];
  const taken: Array<[number, number]> = [];
  const free = (index: number, length: number) => taken.every(([start, end]) => index + length <= start || index >= end);
  const add = (index: number, length: number, start: string, end: string) => {
    if (!free(index, length)) return;
    taken.push([index, index + length]);
    hits.push({ index, length, start, end });
  };
  const monthNames = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");

  for (const match of text.matchAll(/(?<![0-9])(\d{4})-(\d{2})-(\d{2})(?![0-9])/g)) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (validDay(year, month, day)) add(match.index, match[0].length, match[0], match[0]);
  }
  for (const match of text.matchAll(/(?<![0-9])(\d{1,2})\/(\d{1,2})\/(\d{4})(?![0-9])/g)) {
    const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (!validDay(year, month, day)) continue;
    const iso = `${year}-${pad(month)}-${pad(day)}`;
    add(match.index, match[0].length, iso, iso);
  }
  for (const match of text.matchAll(new RegExp(`(?<![a-z0-9])(\\d{1,2}) (?:de )?(${monthNames}) (?:de |del )?(\\d{4})(?![0-9])`, "g"))) {
    const [day, month, year] = [Number(match[1]), MONTHS[match[2] ?? ""] ?? 0, Number(match[3])];
    if (!validDay(year, month, day)) continue;
    const iso = `${year}-${pad(month)}-${pad(day)}`;
    add(match.index, match[0].length, iso, iso);
  }
  // "April 14, 2025", as it is said in English.
  for (const match of text.matchAll(new RegExp(`(?<![a-z0-9])(${monthNames}) (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})(?![0-9])`, "g"))) {
    const [month, day, year] = [MONTHS[match[1] ?? ""] ?? 0, Number(match[2]), Number(match[3])];
    if (!validDay(year, month, day)) continue;
    const iso = `${year}-${pad(month)}-${pad(day)}`;
    add(match.index, match[0].length, iso, iso);
  }
  for (const match of text.matchAll(new RegExp(`(?<![a-z0-9])(${monthNames}) (?:de |del |of )?(\\d{4})(?![0-9])`, "g"))) {
    const [month, year] = [MONTHS[match[1] ?? ""] ?? 0, Number(match[2])];
    if (!validDay(year, month, 1)) continue;
    add(match.index, match[0].length, `${year}-${pad(month)}-01`, `${year}-${pad(month)}-${pad(lastDayOfMonth(year, month))}`);
  }
  for (const match of text.matchAll(/(?<![a-z0-9])(hoy|today|ahora|now|actualidad|la fecha)(?![a-z0-9])/g)) {
    add(match.index, match[0].length, today, today);
  }
  for (const match of text.matchAll(/(?<![a-z0-9.\-/])((?:19|20)\d{2})(?![a-z0-9\-/%]|\.\d)/g)) {
    const year = Number(match[1]);
    const end = `${year}-12-31`;
    add(match.index, match[0].length, `${year}-01-01`, end > today ? today : end);
  }
  return hits.sort((a, b) => a.index - b.index);
}

const UNIT_DAYS: Array<{ pattern: string; days: number }> = [
  { pattern: "dias?|days?", days: 1 },
  { pattern: "semanas?|weeks?", days: 7 },
  { pattern: "mes(?:es)?|months?", days: 30.4375 },
  { pattern: "trimestres?|quarters?", days: 91.3125 },
  { pattern: "anos?|years?", days: 365.25 },
];

/** Small counts written as words: "últimos cinco años", "last five years". */
const COUNT_WORDS: Record<string, number> = {
  dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12, quince: 15, veinte: 20,
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20,
};

function relativeRange(text: string, today: string): { from: string; to: string } | null {
  for (const unit of UNIT_DAYS) {
    const match = new RegExp(`(?:ultim[oa]s?|last|past|pasad[oa]s?)\\s+(\\d{1,3}|${Object.keys(COUNT_WORDS).join("|")})?\\s*(?:${unit.pattern})(?![a-z])`).exec(text);
    if (!match) continue;
    const count = match[1] ? (COUNT_WORDS[match[1]] ?? Number(match[1])) : 1;
    if (count < 1 || count > 600) continue;
    return { from: addDays(today, -Math.round(count * unit.days)), to: today };
  }
  if (has(text, "este ano|en lo que va del ano|this year|ytd|year to date")) {
    return { from: `${today.slice(0, 4)}-01-01`, to: today };
  }
  // "El año pasado" is the previous calendar year. "Último año" stays the trailing twelve months.
  if (has(text, "(?:el )?ano pasado|(?:the )?previous year|(?:the )?prior year") && !has(text, "ultimo ano|last year|past year")) {
    const year = Number(today.slice(0, 4)) - 1;
    return { from: `${year}-01-01`, to: `${year}-12-31` };
  }
  return null;
}

// ── Topics ─────────────────────────────────────────────────────────────────

interface TopicHit {
  index: number;
  /** Where the words that named the topic end. */
  end: number;
  topic: Topic;
  /** Named by the words that carry a list on ("privado y los del público"), or that narrow the name before them. */
  listed?: boolean;
  /** Another series the same words fit, which holds the same figure: the one that was not taken. */
  near?: string;
  /** Named by the idea in loose words (`said`), not by a name. */
  loose?: boolean;
}

/** The series of one tax, as opposed to total tax revenue. */
const isOneTax = (topic: Topic): boolean => (topic.refs ?? []).length === 1 && (topic.refs ?? []).every((item) => "id" in item && item.id.startsWith("sspm.142."));

/**
 * Short names that are also ordinary words. "La base" is the monetary base in "regresá la base contra las reservas",
 * and a base year or a footing in "cambiá la base a 2015", "en la base 100", "sobre la base de las exportaciones":
 * what stands right before or after says which.
 */
const ORDINARY_WORDS: Record<string, { before: RegExp; after: RegExp }> = {
  "la base": { before: /(?:^|\s)(?:sobre|en|a|cambi\w+|mov\w+|pas\w+|pon\w+|us\w+|tom\w+) $/, after: /^ (?:de|del|a|en|\d+)(?:\s|$)/ },
  // "Year-over-year growth of X" and "crecimiento interanual de X" say how X changed: they do not name the growth of the GDP.
  growth: { before: /(?:year[ -]over[ -]year|year on year|yoy|annual|monthly|quarterly|interannual) $/, after: /^ (?:of|in|rate of) (?!$)/ },
  crecimiento: { before: /^\b$/, after: /^ (?:interanual|mensual|trimestral|anual) (?:de|del) / },
};

function findTopics(text: string): TopicHit[] {
  const entries = TOPICS.flatMap((topic) => topic.keys.map((key) => ({ key, topic }))).sort((a, b) => b.key.length - a.key.length);
  let masked = text;
  const hits: TopicHit[] = [];
  // An idea said in loose words takes its whole phrase, so the plain "deuda" inside it is not read as a second series.
  for (const topic of TOPICS) {
    if (!topic.said) continue;
    const match = new RegExp(`(?:^|[^a-z0-9])(${topic.said})(?![a-z0-9])`).exec(masked);
    const phrase = match?.[1];
    if (!match || !phrase) continue;
    const at = match.index + match[0].length - phrase.length;
    hits.push({ index: at, end: at + phrase.length, topic, loose: true });
    masked = `${masked.slice(0, at)}${" ".repeat(phrase.length)}${masked.slice(at + phrase.length)}`;
  }
  for (const entry of entries) {
    const match = wordPattern(entry.key).exec(masked);
    if (!match) continue;
    const ordinary = ORDINARY_WORDS[entry.key];
    if (ordinary && (ordinary.before.test(masked.slice(0, match.index)) || ordinary.after.test(masked.slice(match.index + entry.key.length)))) continue;
    hits.push({ index: match.index, end: match.index + entry.key.length, topic: entry.topic });
    masked = `${masked.slice(0, match.index)}${" ".repeat(entry.key.length)}${masked.slice(match.index + entry.key.length)}`;
  }
  // "tasa badlar" matches two entries that name the same series. It is one series, not two.
  const signature = (topic: TopicHit["topic"]) => (topic.refs ? topic.refs.map(seriesRefKey).join("|") : null);
  const unique: TopicHit[] = [];
  for (const hit of hits.sort((a, b) => a.index - b.index)) {
    const same = signature(hit.topic);
    if (unique.some((item) => item.topic === hit.topic || (same != null && signature(item.topic) === same))) continue;
    unique.push(hit);
  }
  // "Recaudación por derechos de exportación" names one tax. It is not the total and the tax.
  return unique.filter((hit, position) => {
    const next = unique[position + 1];
    if (!next || hit.topic.refs?.length !== 1 || !hit.topic.keys.includes("recaudacion") || !isOneTax(next.topic)) return true;
    return !/^ (?:por|de|del|en|from|of)(?: el| la| los| las| the)? $/.test(text.slice(hit.end, next.index));
  });
}

const catalogCache = new WeakMap<SeriesIndex, SeriesMeta[]>();

/** The series the panel has data for. */
function catalogOf(index: SeriesIndex): SeriesMeta[] {
  const cached = catalogCache.get(index);
  if (cached) return cached;
  const catalog = index.list().filter((meta) => index.has(meta.id));
  catalogCache.set(index, catalog);
  return catalog;
}

/**
 * Every series the text names: by one of the names listed in TOPICS, or by the
 * words of its published title. The listed names are the everyday ones
 * ("dólar", "inflación"), so they win unless a title explains more words of
 * the same stretch: "EMAE construcción" is the construction line of the EMAE,
 * not the EMAE and the construction index. A stretch that fits several titles
 * equally comes back as a choice, and names nothing.
 */
/** The name a source is published under, for a reply that tells two sources apart. */
const sourceName = (id: string): string => SOURCES.find((source) => source.id === id)?.name ?? id;

const sameFigureCache = new WeakMap<SeriesIndex, Map<string, boolean>>();

/**
 * True when two series hold the same figure: on the dates of the one published less often, the other one is within
 * 2% of it at the same date or in the week before. It is how the daily reserves of the central bank and the monthly
 * balance the Ministry republishes are known to be one number, with no list of pairs to keep.
 */
function sameFigure(index: SeriesIndex, a: string, b: string): boolean {
  const cache = sameFigureCache.get(index) ?? new Map<string, boolean>();
  sameFigureCache.set(index, cache);
  const key = a < b ? `${a}|${b}` : `${b}|${a}`;
  const known = cache.get(key);
  if (known != null) return known;
  const first = index.column(a);
  const second = index.column(b);
  let same = false;
  if (first && second && first.days.length > 0 && second.days.length > 0) {
    const [sparse, dense] = first.days.length <= second.days.length ? [first, second] : [second, first];
    const gaps: number[] = [];
    // The other one's value on a day, or in the week before it.
    const near = (day: number): number | null => {
      let low = 0;
      let high = dense.days.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        if ((dense.days[middle] as number) <= day) low = middle + 1;
        else high = middle;
      }
      const at = low - 1;
      return at >= 0 && day - (dense.days[at] as number) <= 7 && Number.isFinite(dense.values[at] as number) ? (dense.values[at] as number) : null;
    };
    for (let position = sparse.days.length - 1; position >= 0 && gaps.length < 60; position -= 1) {
      const day = sparse.days[position] as number;
      const value = sparse.values[position] as number;
      if (!Number.isFinite(value) || value === 0) continue;
      // A month is dated on its first day and may hold the balance of its last one.
      const next = sparse.days[position + 1];
      const found = [near(day), next != null ? near(next - 1) : null].filter((other): other is number => other != null);
      if (found.length === 0) continue;
      gaps.push(Math.min(...found.map((other) => Math.abs(other / value - 1))));
    }
    gaps.sort((x, y) => x - y);
    same = gaps.length >= 6 && (gaps[Math.floor(gaps.length / 2)] as number) < 0.02;
  }
  cache.set(key, same);
  return same;
}

/** The price of silver, whose title is the one word "Plata". */
const SILVER_ID = "wbc.silver";
/** "Plata" said of money: with a verb of getting, owing or spending it, a quantity, or whose it is. The text has no accents. */
const MONEY_PLATA =
  /(?:tom\w+|pid\w+|ped\w+|junt\w+|sac\w+|gast\w+|deb\w+|prest\w+|consig\w+|pon\w+|met\w+|cuest\w+|sale|salen|sobr\w+|falt\w+|entr\w+|qued\w+|mand\w+|emit\w+|imprim\w+|levant\w+|recaud\w+|mucha|poca|cuanta|tanta|mas|menos|esa|esta|toda la|sin|hay|con que|de la|de donde \w+ la) plata(?![a-z])|plata (?:fresca|dulce|que|para|del? (?:el )?(?:tesoro|estado|gobierno|banco|fmi|fondo|mercado|los bancos|la gente))/;
/** "Crecimiento interanual", "year-over-year growth": the word for growth where it says how something changed. */
/** Words that say how a series is read and name nothing by themselves. No accents. */
const READING_WORD =
  "variacion(?:es)?|interanual(?:es)?|mensual(?:es)?|anual(?:es)?|trimestral(?:es)?|semanal(?:es)?|diari[oa]s?|acumulad[oa]s?|promedios?|medias?|movil(?:es)?|crecimiento|cambios?|porcentual(?:es)?|" +
  "nivel(?:es)?|base 100|year[ -]over[ -]year|yoy|monthly|annual|yearly|quarterly|weekly|daily|changes?|growth|percent(?:age)?|levels?|cumulative|moving|rolling|average";
const READING_ONLY = new RegExp(`^(?:(?:${READING_WORD}|de|del|la|el|en|a|of|the|in)(?: |$))+$`);
/** The widgets and marks a follow-up can ask for of what is already drawn. No accents. */
const WIDGET_WORD =
  "tablas?|tables?|graficos?|graficas?|charts?|graphs?|barras?|bars?|lineas?|lines?|areas?|numeros?|numeritos?|tiles?|tarjetas?|stats?|mapa de calor|heatmaps?|calendario de calor|dispersion|scatter|logaritmos?|logs?|terminos reales|real terms|dolares|dollars";
/** A follow-up made only of those words: "ahora en una tabla", "y en variación interanual", "now as a table". It is about what the message before drew. */
const FOLLOW_UP_ONLY = new RegExp(
  `^(?:(?:${READING_WORD}|${WIDGET_WORD}|ahora|now|tambien|ademas|also|y|e|and|en|in|as|como|un|una|el|la|los|las|a|the|de|del|con|with|pero|but|por favor|please|eso|esto|it|them|that|` +
    "pasal[oa]s?|ponel[oa]s?|mostral[oa]s?|mostramel[oa]s?|dejal[oa]s?|quiero|ver|show|put|make|give|me)(?: |$))+$",
);
const GROWTH_READING =/(?<![a-z0-9])crecimiento(?= (?:interanual|mensual|trimestral|anual)(?![a-z]))|(?<=(?:year[ -]over[ -]year|year on year|yoy|annual|monthly|quarterly) )growth(?![a-z])/;
const METAL_PLATA =/(?:^| )(?:oro|metal\w*|onzas?|commodit\w+|materias primas|cobre|silver|precio de la plata|cotizacion de la plata|plata en dolares)(?![a-z])/;

/** Tickers that are also ordinary words ("come", "loma", "cres") or the name of the exchange: they need more than the ticker to be named. */
const ORDINARY_TICKERS = new Set(["come", "loma", "cres", "byma"]);
/** The securities a message names by their ticker and TOPICS does not list: "GD29", "AL41", "TXAR". */
function tickerHits(text: string, index: SeriesIndex, taken: TopicHit[]): TopicHit[] {
  const found: TopicHit[] = [];
  for (const match of text.matchAll(/(?<![a-z0-9.])[a-z]{2,5}\d{0,2}d?(?![a-z0-9])/g)) {
    const ticker = match[0];
    const span = { index: match.index, end: match.index + ticker.length };
    const id = `d912.${ticker}`;
    if (ORDINARY_TICKERS.has(ticker) || !index.has(id)) continue;
    if (taken.some((hit) => hit.index < span.end && hit.end > span.index)) continue;
    found.push({ ...span, topic: { keys: [], refs: [ref(id)] } });
  }
  return found;
}

function findNames(text: string, index: SeriesIndex): { hits: TopicHit[]; choices: NameChoice[] } {
  // A name with private series means them where this panel has them, and its public series everywhere else.
  const held = (item: SeriesRef) => seriesRefIds(item).every((id) => index.has(id));
  const preferred = new Set<string>();
  let hits = findTopics(text)
    .map((hit) => (hit.topic.prefer?.every(held) ? { ...hit, topic: { ...hit.topic, refs: hit.topic.prefer } } : hit))
    // "El merval y el merval diario" are two series on a public panel and one where the private one stands for both: it is named once.
    .filter((hit) => {
      if (!hit.topic.prefer?.every(held)) return true;
      const key = hit.topic.prefer.map(seriesRefKey).join("|");
      if (preferred.has(key)) return false;
      preferred.add(key);
      return true;
    });
  hits.push(...tickerHits(text, index, hits));
  // "Media móvil de 3 meses de la inflación": the months are the window's. Left in, "meses" and "inflación" are two words of
  // the title "Inflación esperada a 12 meses". The length is blanked for the titles only, and the positions stay as they were.
  let titled = text.replace(WINDOW_SAID, (match: string, lead: string, length: string) => `${lead}${" ".repeat(length.length)}${match.slice(lead.length + length.length)}`);
  if (has(text, FORECAST_WORDS)) titled = titled.replace(HORIZON, (match) => " ".repeat(match.length));
  // "PIB: crecimiento interanual": next to a series, the growth is how that series changed. It is not the growth of the
  // GDP that the IMF publishes, nor two words of that title. With no other series named, it is still that one.
  const growth = GROWTH_READING.exec(text);
  if (growth) {
    const word = { index: growth.index, end: growth.index + growth[0].length };
    const isGrowth = (hit: TopicHit) => hit.index < word.end && hit.end > word.index;
    if (hits.some((hit) => !isGrowth(hit) && (hit.topic.refs ?? []).length > 0)) {
      hits = hits.filter((hit) => !isGrowth(hit));
      titled = `${titled.slice(0, word.index)}${" ".repeat(word.end - word.index)}${titled.slice(word.end)}`;
    }
  }
  const names = matchSeriesNames(titled, catalogOf(index));
  const over = (span: { index: number; end: number }) => hits.filter((hit) => hit.index < span.end && hit.end > span.index);
  // "A cuánto toma plata el Tesoro": here "plata" is money. It is the metal where the request speaks of metals or of its price.
  const plataIsMoney = MONEY_PLATA.test(text) && !METAL_PLATA.test(text);
  // "Reservas en dólares": a listed name and then the unit it is asked in. The two are not the title of another series
  // ("Índice amplio del dólar … Reserva Federal") unless they are the whole of that title.
  // A title that says the unit itself ("Deuda en pesos ajustable por CER") is still that series.
  const unitAfter = (hit: TopicHit) => /^ ((?:en|in) (?:dolares|dollars|usd|pesos))(?![a-z])/.exec(text.slice(hit.end))?.[1] ?? null;
  for (const name of names.hits) {
    if (plataIsMoney && name.id === SILVER_ID) continue;
    // "Ahora en variación interanual": words that only say how a series is read name none, though some title has them.
    if (!name.whole && READING_ONLY.test(text.slice(name.index, name.end))) continue;
    // "…on the US 10 year yield": "on the US" is three words of some title and every one of them joins or points.
    // A series is named by a word that carries something.
    if (!name.whole && text.slice(name.index, name.end).split(" ").every(carriesNothing)) continue;
    // "Su variación interanual": an operation and nothing else is in many titles and names none of them.
    if (!name.whole && saysOnlyOperations(text.slice(name.index, name.end))) continue;
    const covered = over(name);
    const title = normalizeText(index.get(name.id)?.title ?? "");
    if (!name.whole && covered.some((hit) => name.index >= hit.index && name.end > hit.end && (unitAfter(hit) ?? "") !== "" && !title.includes(unitAfter(hit) ?? ""))) continue;
    // A whole title wins a tie: "saldo comercial" is the series published under that name.
    const explainsMore = (hit: TopicHit) => {
      const words = namingWordCount(text.slice(hit.index, hit.end));
      // "Índice de salarios privado" has a word more than the listed "índice de salarios": it is the title that has all three.
      return name.score > words || name.matched > words || (name.whole && name.matched >= words);
    };
    // A listed name and a title that fit the same stretch and hold the same figure at another frequency or from another
    // source ("reservas internacionales del BCRA": daily from the bank, monthly from the Ministry). One is drawn. The
    // other is kept, so the reply can say which one was taken and offer the other.
    const oneOf = (hit: TopicHit): string | null => {
      const [only, ...more] = hit.topic.refs ?? [];
      return only && more.length === 0 && "id" in only ? only.id : null;
    };
    // "Minorista" is said and is in one title alone: the words tell the two apart, and there is nothing to disclose.
    const saidOf = (id: string): boolean => {
      const meta = index.get(id);
      const where = normalizeText(`${meta?.title ?? ""} ${sourceName(meta?.sourceId ?? "")}`);
      return text
        .slice(Math.min(name.index, ...covered.map((hit) => hit.index)), Math.max(name.end, ...covered.map((hit) => hit.end)))
        .split(" ")
        .filter((word) => word.length > 3 && !carriesNothing(word))
        .every((word) => where.includes(word.replace(/(?:es|s)$/, "")));
    };
    const twin = covered.map(oneOf).find((id): id is string => id != null && id !== name.id && sameFigure(index, id, name.id) && (!covered.every(explainsMore) || saidOf(id))) ?? null;
    if (!covered.every(explainsMore)) {
      if (twin) for (const hit of covered) if (oneOf(hit) === twin) hit.near = name.id;
      continue;
    }
    hits = hits.filter((hit) => !covered.includes(hit));
    hits.push({ index: name.index, end: name.end, topic: { keys: [], refs: [{ id: name.id }] }, ...(twin ? { near: twin } : {}) });
  }
  // "Crecimiento del PIB": the words fit two titles equally (the IMF's "Crecimiento del PIB real" and the World Bank's
  // "Crecimiento del PIB (% anual)"), and the listed name they are in holds those two series and no other. When the two
  // hold the same figure from two sources, the text names one figure: the first series of the list is drawn, and the
  // other is kept, so the reply can offer it. Two different figures under one name (capital and interest) are both drawn.
  for (const choice of names.choices) {
    const covering = over(choice);
    const hit = covering[0];
    if (covering.length !== 1 || !hit || hit.topic.keys.length === 0 || choice.total !== choice.ids.length) continue;
    const ids = (hit.topic.refs ?? []).map((item) => ("id" in item ? item.id : null));
    if (ids.length !== 2 || ids.some((id) => id == null || !choice.ids.includes(id)) || choice.ids.length !== 2) continue;
    const [first, second] = ids as [string, string];
    if (!sameFigure(index, first, second)) continue;
    hits[hits.indexOf(hit)] = { ...hit, topic: { ...hit.topic, refs: [ref(first)] }, near: second };
  }
  const choices = names.choices.filter((choice) => over(choice).length === 0);
  // A series named twice, once by a listed name and once by its title, is one series.
  const signature = (hit: TopicHit) => (hit.topic.refs ?? []).map(seriesRefKey).join("|");
  const listed = new Set(hits.filter((hit) => hit.topic.keys.length > 0).map(signature));
  const seen = new Set<string>();
  const unique = hits
    .sort((a, b) => a.index - b.index)
    .filter((hit) => {
      if (hit.topic.keys.length > 0) return true;
      const key = signature(hit);
      if (listed.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    // "Bonar 2030 ley argentina": words that continue the title of the series just named belong to that name. They are not another series.
    .filter((hit, position, all) => {
      const before = all[position - 1];
      const [only, ...others] = before?.topic.refs ?? [];
      if (!before || !only || others.length > 0 || !("id" in only) || hit.index - before.end > 1) return true;
      const title = normalizeText(index.get(only.id)?.title ?? "");
      return !title.includes(text.slice(before.index, hit.end).trim());
    })
    // "Precios internacionales de la soja, el maíz y el trigo": a name for a group, followed by two of its members or
    // more, says which of the group are meant. The group is not drawn again beside them.
    .filter((hit, _position, all) => {
      const group = hit.topic.refs ?? [];
      if (group.length < 3 || hit.topic.together) return true;
      const keys = new Set(group.map(seriesRefKey));
      const members = all.filter((other) => other !== hit && (other.topic.refs ?? []).length === 1 && (other.topic.refs ?? []).every((item) => keys.has(seriesRefKey(item))));
      return members.length < 2;
    });
  const catalog = catalogOf(index);
  let open = choices;
  const anchorOf = (hit: TopicHit | undefined): SeriesMeta | undefined => {
    const [only, ...others] = hit?.topic.refs ?? [];
    return only && others.length === 0 && "id" in only ? catalog.find((meta) => meta.id === only.id) : undefined;
  };
  const within = (span: { index: number; end: number }, other: { index: number; end: number }) => other.index >= span.index && other.end <= span.end;
  const crosses = (span: { index: number; end: number }, other: { index: number; end: number }) => other.index < span.end && other.end > span.index;
  for (let position = 0; position < unique.length && unique.length < MAX_WIDGET_SERIES; position += 1) {
    const hit = unique[position];
    let anchor = anchorOf(hit);
    if (!hit || !anchor) continue;
    // "Salarios del sector público": the words after a listed name narrow it to one series of its family.
    const narrowed = hit.topic.keys.length > 0 ? matchSibling(text, hit.end, anchor, catalog, "same") : null;
    if (narrowed && index.has(narrowed.id)) {
      const span = { index: hit.end, end: narrowed.end };
      const others = unique.filter((other) => other !== hit && crosses(span, other));
      if (others.every((other) => within(span, other))) {
        for (const other of others) unique.splice(unique.indexOf(other), 1);
        open = open.filter((choice) => !crosses(span, choice));
        const next: TopicHit = { index: hit.index, end: narrowed.end, topic: { keys: [], refs: [{ id: narrowed.id }] }, listed: true };
        unique[unique.indexOf(hit)] = next;
        anchor = catalog.find((meta) => meta.id === narrowed.id) ?? anchor;
        position = unique.indexOf(next);
      }
    }
    const current = unique[position];
    if (!current) continue;
    // "Privado y los del público": a list that goes on with only the words that change.
    const sibling = matchSibling(text, current.end, anchor, catalog);
    if (!sibling || !index.has(sibling.id) || unique.some((other) => signature(other) === sibling.id)) continue;
    const others = unique.filter((other) => crosses(sibling, other));
    // A one-word listed name inside those words ("la industria") gives way only to a title one word away from the last one.
    if (others.length > 0 && !(sibling.near && others.every((other) => within(sibling, other) && other.topic.keys.length > 0))) continue;
    for (const other of others) unique.splice(unique.indexOf(other), 1);
    open = open.filter((choice) => !crosses(sibling, choice));
    unique.splice(unique.indexOf(current) + 1, 0, { index: sibling.index, end: sibling.end, topic: { keys: [], refs: [{ id: sibling.id }] }, listed: true });
  }
  // "Salarios y precios": "precios" alone is the consumer prices, the wholesale ones or those of the exports. The reply
  // says so and offers the three, rather than drawing one of them.
  for (const match of text.matchAll(/(?<![a-z0-9])(?:(?:los )?precios|(?:the )?prices)(?! (?:de|del|al|a|of|mayoristas?|minoristas?|internacionales|implicitos?|relativos?|wholesale|retail|international|export)(?![a-z]))(?![a-z0-9])/g)) {
    const span = { index: match.index, end: match.index + match[0].length };
    if (unique.some((hit) => crosses(span, hit)) || open.some((choice) => crosses(span, choice))) continue;
    const ids = [SERIES.cpi, "sspm.449.1_NIVEL_GENERAL_0_0_13_97", "sspm.80.2_IIPENG_0_T_45"].filter((id) => index.has(id));
    if (ids.length > 1) open = [...open, { ...span, phrase: match[0], ids, total: ids.length }];
  }
  // "La TIR del AL30 y del GD30": once a yield is named, another 2030 bond named plainly in the same message is its yield
  // too, unless its price is what is said ("el precio del GD30", "en pesos", "cotización"). "AL30D" and "el AL30 en
  // dólares" name the dollar price, and stay the price.
  const yieldOf = new Map(BOND_TERMS.map((terms) => [terms.priceId.replace(/d$/, ""), `calc.tir.${terms.ticker.toLowerCase()}`]));
  const yieldNamed = unique.some((hit) => (hit.topic.refs ?? []).some((ref) => "id" in ref && ref.id.startsWith("calc.tir.")));
  if (yieldNamed && !has(text, "precios?|cierres?|cotizacion(?:es)?|en pesos|price|close")) {
    for (const [position, hit] of unique.entries()) {
      const refs = hit.topic.refs ?? [];
      if (refs.length !== 1) continue;
      const [only] = refs;
      const swap = only && "id" in only ? yieldOf.get(only.id) : undefined;
      if (swap && index.has(swap)) unique[position] = { ...hit, topic: { ...hit.topic, refs: [{ id: swap }] } };
    }
  }
  return { hits: unique, choices: open };
}

/** A series whose published title shares at least two long words with the message. */
function fuzzySeries(text: string, index: SeriesIndex): SeriesRef[] {
  const words = new Set(text.split(" ").filter((word) => word.length > 3));
  let best: { id: string; score: number } | null = null;
  for (const meta of index.list()) {
    if (!index.has(meta.id)) continue;
    const title = new Set(normalizeText(meta.title).split(" ").filter((word) => word.length > 3));
    let score = 0;
    for (const word of words) if (title.has(word)) score += 1;
    if (score >= 2 && (!best || score > best.score)) best = { id: meta.id, score };
  }
  return best ? [{ id: best.id }] : [];
}

// ── Text ───────────────────────────────────────────────────────────────────

/** Said when no model answered about the message. With one that did, `assist` puts `withModel` in its place. */
const WORDS_ONLY: Record<AssistantLocale, string> = {
  es: "Este mensaje lo leí con un vocabulario fijo, sin un modelo.",
  en: "This message was read with a fixed vocabulary, without a model.",
};

/** Said wherever a band is drawn or explained: what it measures, and what it is not. */
const BANDS_ARE: Record<AssistantLocale, string> = {
  es: "Una banda mide dispersión: no es una señal de compra ni de venta.",
  en: "A band measures dispersion: it is not a signal to buy or sell.",
};

/** Said wherever a forecast is drawn or explained. The reply states no figure of it: the card computes it and says how good it was. */
const FORECAST_IS: Record<AssistantLocale, string> = {
  es: "Lo calcula Ciutatis: no es un dato publicado. La tarjeta dice qué método usó y cómo le fue contra el pasado.",
  en: "It is calculated by Ciutatis and is not published data. The card says which method it used and how it did against the past.",
};

const T = {
  es: {
    empty: "Escribí qué querés ver.",
    range: (from: string, to: string) => `Puse la línea temporal entre ${from} y ${to}.`,
    compare: (points: string) => `Marqué ${points} para comparar. Los widgets muestran el valor en esas fechas y el cambio entre ellas en vez de la serie. Cada valor es el dato publicado en la fecha, o el último anterior.`,
    compareOff: "Saqué la comparación.",
    compareWider: (from: string, to: string) => `Amplié el rango del panel para que entren todas: ahora va del ${from} al ${to}, y queda así cuando dejes de comparar.`,
    compareMax: (taken: string, left: string) => `Una comparación lleva hasta cuatro fechas. Tomé las primeras cuatro que nombraste (${taken}) y dejé afuera ${left}.`,
    compareNone: "No hay una comparación en el panel, así que no cambié nada. Para empezar una, pedí «compará diciembre 2023 con hoy».",
    compareFull: (points: string) => `La comparación ya tiene cuatro fechas, que es el máximo: ${points}. No cambié nada: sacá una o cambiala por otra.`,
    compareThere: (date: string, points: string) => `${date} ya está en la comparación: ${points}.`,
    compareNotThere: (date: string, points: string) => `${date} no está en la comparación, así que no cambié nada. Las fechas son ${points}.`,
    compareNoPoint: (letter: string, points: string) => `La comparación no tiene un punto ${letter}. Las fechas son ${points}.`,
    compareLast: "Hacen falta dos fechas para comparar y quedaba una sola, así que saqué la comparación.",
    compareWhich: "¿De qué serie? Nombrala o seleccioná un widget que la dibuje.",
    preset: (name: string) => `Cargué la vista ${name}. Reemplaza los widgets que había.`,
    cleared: "Vacié el panel.",
    added: (titles: string[]) => `Agregué ${titles.length === 1 ? "un widget" : `${titles.length} widgets`}: ${titles.join("; ")}.`,
    together: "Tienen unidades distintas, así que los dibujé en base 100 al inicio del rango. Es una vista, no un índice publicado.",
    unofficial: (titles: string) => `No es un dato oficial: ${titles}. Lo releva un sitio privado (ArgentinaDatos o data912) y ningún organismo público lo publica.`,
    calculated: (titles: string) =>
      `No es un dato oficial ni el S&P Merval: ${titles}. Lo calcula este panel como promedio simple encadenado de los cierres del panel líder que releva data912, sin dividendos ni ajustes.`,
    bondYield: (titles: string) =>
      `No es un dato oficial: ${titles}. Lo calcula este panel con el cierre en dólares que releva data912 y las condiciones de emisión que publica la Secretaría de Finanzas, liquidado al día hábil siguiente, sin feriados ni impuestos. No es la TIR que cotiza un operador y puede diferir de ella.`,
    spliced:
      "El Merval empalmado lo calcula este panel, no BYMA. El 19 de octubre de 2026 MSCI reemplazó a S&P en el cálculo del índice, con otra composición y otra base. Antes de ese día uso el S&P Merval llevado a 100.000 en su último cierre, y desde ese día el MSCI Merval como se publica. Son índices distintos, así que es una aproximación: la variación de ese día sale de suponer que la base 100.000 es el cierre del 16 de octubre.",
    restricted: (titles: string) =>
      `Uso privado: ${titles}. Viene de Open BYMADATA, con 20 minutos de demora y unos dos años de historia. Ese sitio dice que su acceso es abierto e ilimitado, pero los términos generales de BYMA piden su autorización para usar el contenido y no la tenemos. Por eso está solo en este panel local y no se republica.`,
    crossHint: "Para medir cuánto se mueven juntas, empezá el pedido con «cruzá».",
    choose: (phrase: string, titles: string[], more: number) =>
      `«${phrase}» puede ser más de una serie: ${titles.join("; ")}${more > 0 ? `; y ${more} más` : ""}. Nombrá una con más palabras de su título.`,
    debtChangeNote:
      "Las ocho partes suman la variación total que publica el boletín para cada mes. Todo está en dólares al tipo de cambio de fin de mes, así que una devaluación baja la deuda en pesos sin que se pague nada.",
    addNamed: (title: string) => `Agregá ${title}`,
    pairNeedsTwo: "Para cruzar hacen falta dos series con datos. Nombrá las dos, por ejemplo: cruzá empleo registrado con actividad económica.",
    pairRead: (transform: string, lag: number) =>
      `Las dos se leen en ${transform}, en el calendario de la menos frecuente${lag !== 0 ? `, con la segunda ${Math.abs(lag)} períodos ${lag > 0 ? "después" : "antes"} que la primera` : ""}. Que se muevan juntas no dice cuál causa a cuál.`,
    matrixRead: (transform: string) => `Es una matriz: cada celda es la correlación de un par, en ${transform}. Que se muevan juntas no dice cuál causa a cuál.`,
    deflated: "Las series en pesos están divididas por el IPC, para leerlas en términos reales. Pedí \"nominal\" para verlas como se publican.",
    eventAdded: (series: string, events: string, before: number, after: number) =>
      `Agregué un widget de antes y después: ${series}, alrededor de ${events}. Muestra ${before} períodos antes y ${after} después.`,
    eventRead: "Es una lectura descriptiva: otros hechos del mismo momento también mueven la serie.",
    eventNeedsSeries: (events: string) => `Encontré el hecho (${events}). Decime qué serie querés ver alrededor, por ejemplo: recaudación, dólar mayorista o reservas.`,
    eventChoose: (titles: string[]) => `Esas palabras pueden ser más de una medida: ${titles.join("; ")}. Elegí una, o decime la fecha.`,
    eventAround: (title: string, date: string) => `${title} antes y después del ${date}`,
    eventNeedsDate: "Decime alrededor de qué hecho o fecha, por ejemplo: cuando se abrió el cepo, o el 12/12/2023.",
    auctions:
      "Agregué las licitaciones y colocaciones del Tesoro. Tiene ocho vistas: monto colocado por mes y por instrumento, demanda de cada licitación (ofertado contra adjudicado), tasas estimadas, tasas de corte con la curva de cada licitación, calendario mensual de vencimientos de lo licitado, rollover mensual (lo que el Tesoro tomó contra lo que amortizó, y los intereses netos), canjes y conversiones entre instrumentos, y la tabla de cada colocación con si fue emisión nueva o reapertura.",
    maturities:
      "Agregué el perfil de vencimientos de la deuda de la Administración Central: lo que vence cada año en capital y en intereses, por moneda y por instrumento, en millones de USD. Sale del libro trimestral de la Secretaría de Finanzas y es una foto a la fecha de ese libro: no incluye deuda que se tome después.",
    maturitiesYear: (year: number, capital: number, interest: number, asOf: string, from: string | null) =>
      `En ${year} vencen USD ${capital.toLocaleString("es-AR")} millones de capital y USD ${interest.toLocaleString("es-AR")} millones de intereses, según el perfil al ${asOf}${from ? ` (solo lo que vence desde el ${from})` : ""}.`,
    maturitiesNoYear: (year: number, asOf: string) => `El perfil al ${asOf} no abre ${year} como un año aparte.`,
    // The names of the views as the widget writes them on its buttons.
    auctionViews: {
      placed: "Colocado",
      demand: "Demanda",
      rates: "Tasas",
      cuts: "Tasas de corte",
      calendar: "Vencimientos",
      rollover: "Refinanciación",
      routes: "De dónde venía",
      table: "Detalle",
    } as Record<AuctionView, string>,
    auctionsOpened: (views: string[]) => `Hay un widget por cada lectura que pediste, abierto en la vista: ${views.map((view) => `«${view}»`).join(", ")}. En cualquiera podés pasar a las otras.`,
    auctionsMoved: (view: string) => `Las licitaciones del Tesoro quedan en la vista «${view}».`,
    // The widget says it itself: the line in the chat does not travel with a shared link.
    // The caveat goes first: a narrow card cuts a long title at its end, and the caveat is the part that must stay.
    accruedTitle: "Suma propia, no publicada: intereses de la deuda pagados + capitalizados",
    accruedNote:
      "Los intereses de la deuda se pagan en efectivo o se capitalizan (se suman al capital). El boletín mensual publica las dos partes y no una cifra única de lo devengado: el gráfico las apila.",
    auctionsGaps:
      "No se publica por licitación qué vencimiento cubre cada una: el rollover se lee por mes. El archivo de colocaciones no trae el monto ofertado ni la tasa de corte, así que su tasa es una estimación con el precio y el plazo; la demanda y la tasa de corte salen de los comunicados de resultado, desde enero de 2017 (hasta marzo de 2020 son texto corrido y no siempre dan la oferta o la tasa de cada título). Las colocaciones van de enero de 2021 en adelante.",
    flow: (name: string) => `${`Agregué el grafo de ${name}`.replace(" de el ", " del ")}. Tocá un nodo para seguir su ruta: qué lo alimenta y adónde va. Cada enlace es una serie publicada o un resto rotulado como resto.`,
    panels: "Tienen unidades distintas, así que cada unidad va en su propio panel sobre el mismo eje de tiempo. No hay un segundo eje.",
    markersOn: "eventos de política marcados",
    markersOff: "sin eventos marcados",
    heat: (title: string) => `Agregué un mapa de calor de ${title}: una fila por año y una columna por período.`,
    kinds: {
      scatter: "Dispersión",
      correlation: "Correlación",
      event: "Antes y después",
      heatmap: "Mapa de calor",
      sankey: "Rutas del dinero",
      auctions: "Licitaciones del Tesoro",
      maturities: "Perfil de vencimientos de la deuda",
    },
    flows: { reserves: "las reservas", "monetary-base": "la base monetaria", fiscal: "las cuentas fiscales", debt: "la deuda del Tesoro", circuit: "el mapa del dinero" } as Record<FlowId, string>,
    removed: (count: number) => `Saqué ${count === 1 ? "un widget" : `${count} widgets`}.`,
    updated: (count: number, what: string) => `Cambié ${count === 1 ? "un widget" : `${count} widgets`} a ${what}.`,
    merged: (title: string) => `Junté los dos en un solo widget: ${title}.`,
    nothingToChange: "No encontré un widget con esa serie para cambiar.",
    already: (title: string) => `Ya está en el panel: ${title}. Para sumar otro igual, pedí "agregá".`,
    unavailable: (title: string, gap: string) => `${title}: no hay una serie abierta. ${gap}`,
    neighbours: "Lo que sí tiene número en ese grupo:",
    debtPointers:
      "De deuda sí hay: las licitaciones del Tesoro desde 2021, el endeudamiento y las amortizaciones del Tesoro, la deuda externa, y los precios de AL30 y GD30. Pedí «cargá la vista deuda» o «mostrame las licitaciones del Tesoro».",
    valueAt: (title: string, value: string, period: string) => `${title}: ${value} al ${period}.`,
    points: "puntos",
    change: (title: string, a: string, b: string, from: string, to: string, delta: string, pct: string) =>
      `${title}: ${a} al ${from} y ${b} al ${to}. Diferencia ${delta}${pct ? ` (${pct})` : ""}.`,
    noData: (title: string) => `${title}: no hay observaciones en esa fecha.`,
    definition: (title: string, formula: string, publisher: string) => `${title}. ${formula} Fuente: ${publisher}.`,
    sources: "Fuentes de esta foto:",
    simulation: "Agregué la simulación. Es contabilidad sobre series publicadas, no un modelo causal.",
    account: (title: string) =>
      `Agregué un widget con la cuenta: ${title}. La hago período por período sobre las series publicadas, en el calendario de la menos frecuente. El resultado no es un dato oficial.`,
    formulaDrawn: (expr: string) =>
      `Dibujé la fórmula tal como la escribiste: ${expr}. No interpreté nada: las funciones, el orden y los números son los tuyos. La calculo período por período, en el calendario de la serie menos frecuente. El resultado no es un dato oficial.`,
    formulaUnknown: (name: string) =>
      `Leí una fórmula, pero no encontré la serie «${name}». Una serie va entre corchetes, con su id ([ad.dolar.blue]) o con un nombre que signifique una sola serie ([dólar blue]). El id está en la ficha de cada serie y en el constructor de widgets.`,
    formulaBroken: (reason: string | null) =>
      reason
        ? `Leí una fórmula, pero no la pude calcular (${reason}). Revisá paréntesis, comas y funciones. Las funciones son: ${FORMULA_NAME_LIST.join(", ")}.`
        : "Leí la fórmula, pero no da ningún valor con los datos que hay: las series no coinciden en ningún período, o la ventana es más larga que la historia.",
    formulaGap: (rest: string) => `Leí una fórmula, pero falta una coma o un signo antes de «${rest}».`,
    formulaExtra: (rest: string) => `Leí una fórmula, pero no sé qué hacer con «${rest}» antes de la fórmula que sigue. Separá las fórmulas con «y», con coma (van al mismo gráfico) o con punto y coma (un gráfico cada una).`,
    formulaTail: (rest: string) => `La fórmula quedó dibujada. No entendí lo que sigue: «${rest}».`,
    formulaExamples: ["ma([ad.dolar.blue], 30) / [bcra.monetarias.5] - 1", "corr(pct([d912.ggal]), pct([ad.dolar.ccl]), 60)", "zscore(resid(log([dólar ccl]), log([base monetaria])), 250)"],
    statistic: (label: string) => `Agregué: ${label}. Lo calculo sobre las series publicadas, en el calendario de la menos frecuente. No es un dato oficial ni dice qué causa qué.`,
    statisticNeedsTwo: "Para esa cuenta necesito dos series: decime cuál contra cuál.",
    composedPair: (a: string, b: string) => `Puse una contra la otra: ${a}, y ${b}. Las calculo sobre las series publicadas, en el calendario de la menos frecuente. Que se muevan juntas no dice cuál causa a cuál.`,
    otherReading: (label: string) => `La frase también se puede leer así: ${label}. Si era eso, tocá la sugerencia y lo dibujo.`,
    unreadWords: (words: string) => `No sé qué cuenta pide ${words}: lo que dibujé es la cuenta sin eso. Si cambia el cálculo, escribilo como fórmula.`,
    recounted: (said: string, unit: string) => `Pediste ${said} y la serie no se publica tan seguido: conté la ventana en ${unit}, como dice el título. No es la misma ventana.`,
    leftOut: (words: string, built: string) =>
      `No supe aplicar ${words} a lo que pediste, así que no dibujé nada: habría sido otra cuenta. Sin eso quedaría: ${built}. Tocá la sugerencia para dibujarlo así, o escribí la fórmula con la notación del panel, que se dibuja tal cual.`,
    layerOps: { ma: "Media móvil", sum: "Suma móvil", lag: "Rezago", std: "Volatilidad", zscore: "Z-score", detrended: "Desvío de tendencia", yoy: "Variación interanual", pct: "Variación %", diff: "Variación absoluta", log: "Logaritmo", cumsum: "Acumulado" },
    layerPlain: (name: string, inner: string) => `${name} de ${inner}`,
    layerEach: (name: string, inner: string) => `${inner} (${name.toLowerCase()} de cada serie)`,
    layerShare: (names: string, inner: string) => `${inner} (sobre lo que se divide: ${names.toLowerCase()})`,
    regression: (explained: string, explaining: string, levels: boolean) =>
      `Agregué una regresión de ${explained} explicada por ${explaining}, ${levels ? "sobre los valores que pediste" : "sobre sus variaciones interanuales"}, con los períodos del rango elegido. Describe cómo se movieron juntas: no dice qué causa qué.`,
    projection: (titles: string, periods: number, unit: string) =>
      `Agregué ${titles} con la recta que mejor ajusta el rango elegido, extendida ${periods} ${unit}. Es aritmética sobre el pasado, no un pronóstico: ninguna serie tiene por qué seguir a su ritmo promedio.`,
    statisticLabels: {
      volatility: (title: string, periods: number, unit: string, rate: boolean) => `Volatilidad de ${title} (desvío estándar ${rate ? "de la variación en puntos" : "de la variación %"}, ${periods} ${unit})`,
      zscore: (title: string, periods: number, unit: string) => `${title}: desvíos estándar respecto de su promedio de ${periods} ${unit}`,
      correlation: (a: string, b: string, periods: number, unit: string) => `Correlación móvil entre ${a} y ${b} (${periods} ${unit})`,
      beta: (a: string, b: string, periods: number, unit: string) => `Beta de ${a} respecto de ${b} (${periods} ${unit})`,
      detrended: (title: string, rate: boolean) => `${title}: ${rate ? "diferencia con" : "desvío % respecto de"} su tendencia de toda la serie`,
      residual: (explained: string, explaining: string) => `${explained} sin lo que explican ${explaining}`,
    },
    kindNames: {
      chart: "gráfico", stat: "número", table: "tabla", scatter: "dispersión", correlation: "correlación", regression: "regresión", event: "antes y después", heatmap: "mapa de calor",
      sankey: "rutas del dinero", auctions: "licitaciones del Tesoro", maturities: "perfil de vencimientos", bridge: "puente de reservas", flows: "compras frente al stock",
      definitions: "definiciones", simulation: "simulación", sources: "fuentes",
    } as Record<WidgetKind, string>,
    groups: {
      reserves: "reservas", fx: "dólar y tipo de cambio", prices: "precios", money: "dinero y tasas", fiscal: "cuentas fiscales", debt: "deuda", activity: "actividad",
      external: "sector externo", social: "empleo e ingresos", markets: "mercados",
    } as Record<DefinitionGroup, string>,
    unusedWords: (words: string) => `No usé: ${words}. Si cambia lo que pedías, decilo de otra manera.`,
    nameShort: (names: string, more: number) => `${names} y ${more} series más`,
    editTitle: (title: string) => `título «${title}»`,
    editNoTitle: "sin título propio",
    editNoProjection: "sin la recta extendida",
    editSeriesIn: (names: string) => `sumé ${names}`,
    editSeriesOut: (names: string) => `saqué ${names}`,
    editLag: (periods: number) => (periods === 0 ? "sin desfase" : `desfase de ${periods} ${Math.abs(periods) === 1 ? "período" : "períodos"}`),
    editWindow: (before: number, after: number) => `ventana de ${before} períodos antes y ${after} después`,
    editAnchors: (names: string) => `alrededor de ${names}`,
    editProjection: (periods: number, name: string) => `recta de tendencia extendida ${periods} ${name}, que no es un pronóstico`,
    editKind: (name: string) => `ahora es ${name}`,
    editDollars: (rate: string) => `en dólares, dividido por ${rate}`,
    editReal: "en términos reales, dividido por el IPC",
    editRemoved: (names: string[]) => `Saqué ${names.length === 1 ? "este widget" : `${names.length} widgets`}: ${names.join("; ")}.`,
    editChanged: (name: string, changes: string[]) => `Cambié ${name}: ${changes.join("; ")}.`,
    editUseless: (name: string, kind: string, partly: boolean) => `${partly ? "Lo demás que pediste" : "Ese cambio"} no se aplica a ${name} (${kind}): ya está así, o ese tipo de widget no lo admite.`,
    editDuplicated: (name: string) => `Dupliqué ${name}.`,
    editMoved: (name: string, place: number, count: number) => `Moví ${name} al lugar ${place} de ${count}.`,
    editMovedBy: (name: string, before: boolean, anchor: string) => `Moví ${name} ${before ? "antes" : "después"} de ${anchor}.`,
    editInPlace: (name: string) => `${name} ya está en ese lugar.`,
    placedAt: (place: number, count: number) => (place === 1 ? "En el primer lugar del panel." : `En el lugar ${place} de ${count} del panel.`),
    placedBy: (before: boolean, anchor: string) => `En el panel, justo ${before ? "antes" : "después"} de ${anchor}.`,
    compareByDates: "Una comparación de fechas se pide con las fechas: «compará diciembre 2023 con hoy».",
    editPlace: (place: number, name: string) => `${place}. ${name}`,
    editWhich: (names: string[], more: number) => `No cambié nada: decime cuál. ${names.join("; ")}${more > 0 ? `; y ${more} más` : ""}. Podés nombrarlo por su título, por una serie que dibuja o por su lugar («el último», «el widget 3»).`,
    editNoPlace: (count: number) => `No hay un widget en ese lugar: el panel tiene ${count}. No cambié nada.`,
    editNotThere: "No encontré ese widget en el panel, así que no cambié nada.",
    editNoAnchor: (words: string) => `No encontré en el panel el widget «${words}» para ponerlo al lado, así que no moví nada.`,
    aboutWidget: (name: string, what: string) => `${name}: ${/^l[ao]s /.test(what) ? "son" : "es"} ${what}.`,
    aboutReading: (transform: string) => `Las series se leen en ${transform}.`,
    aboutProjection: (periods: number) => `La recta de tendencia sigue ${periods} períodos después del último dato: no es un pronóstico.`,
    aboutLag: (periods: number) => `Tiene un desfase de ${periods} períodos.`,
    aboutAnchors: (names: string) => `Se lee alrededor de ${names}.`,
    aboutAccount: "Es una cuenta del panel sobre series publicadas, no un dato oficial.",
    aboutUnit: (unit: string) => `Unidad: ${unit}.`,
    aboutNoUnit: "la de la cuenta, sin unidad publicada",
    aboutSource: (names: string) => `Fuente: ${names}.`,
    aboutOften: (names: string) => `Frecuencia: ${names}.`,
    aboutValue: (value: string, date: string) => `Último valor: ${value} (${date}).`,
    aboutMore: (count: number) => `Dibuja ${count} series más.`,
    aboutInEnglish: "Su definición está publicada en inglés: la tiene la información de la tarjeta.",
    cardNoWords: (name: string, kind: string) => `${name}: ${kind}. Esta tarjeta todavía no tiene una lectura en palabras: puedo decir qué muestra y de dónde sale.`,
    cardNoData: (name: string, from: string, to: string) => `${name}: no hay datos entre ${from} y ${to}, así que no hay nada que leer en palabras.`,
    cardUnit: (asked: string | null) => `Leí la tarjeta en su unidad.${asked ? ` Para leerla en otra, pedí primero «pasala a ${asked === "terminos reales" || asked === "real terms" ? "términos reales" : "dólares"}» y volvé a preguntar.` : ""}`,
    cardNominal: "Son pesos de cada momento: el cambio incluye la inflación.",
    askWhat: "¿Qué muestra esto?",
    askSource: "¿De dónde sale esto?",
    bridgeAdded: "Agregué el puente de reservas: de las reservas brutas a lo que queda, restando cada pasivo línea por línea. Lo que queda es una cuenta sobre series publicadas, no un dato oficial.",
    flowsAdded: "Agregué las compras frente al stock: cuánto compró el Banco Central en el rango elegido y cuánto cambiaron las reservas.",
    sourcesAdded: "Agregué la lista de fuentes, cada una con su licencia.",
    definitionsAdded: (group: string) => `Agregué las definiciones de ${group}, cada una con su fórmula y su número.`,
    definitionsAsk: (group: string) => `Agregá las definiciones de ${group}`,
    definitionsNone: (group: string, groups: string) => `No hay definiciones cargadas de ${group}. Hay de: ${groups}.`,
    definitionsWhich: (groups: string) => `¿Las definiciones de qué tema? Hay de: ${groups}.`,
    simulationNeeds: "Para simular necesito los números. Hay tres simulaciones: qué reservas habría sin compras desde una fecha, el tipo de cambio con otro año base, y un salto del dólar sobre un stock de deuda en pesos. Es contabilidad sobre series publicadas, no un modelo causal.",
    simulationExamples: ["Compras en cero desde 2024-01-01", "Tipo de cambio real con año base 2015", "Shock de 20% sobre un stock de 1000 a 1400"],
    formMissing: (name: string) => `Pediste ${name}: el panel todavía no tiene eso.`,
    formInstead: (what: string) => `En su lugar dibujé ${what}.`,
    formNothing: "No dibujé nada: ningún widget del panel muestra lo mismo.",
    formOf: (form: string, titles: string) => `${form} de ${titles}`,
    formAlready: (what: string) => `Lo más parecido ya está en el panel: ${what}. Para sumar otro igual, pedí "agregá".`,
    formReading: (transform: string) => `, en ${transform}`,
    formProjection: (periods: number) => `, con la recta de tendencia extendida ${periods} períodos`,
    // Both are written with no verb, so they read the same in a reply that says what would have been drawn.
    bandsDrawn: (what: string, series: string | null) => `Con ${what}${series ? `, alrededor de la primera serie (${series})` : ""}. ${BANDS_ARE.es}`,
    bandsAre: BANDS_ARE.es,
    bandsWhat: (rolling: boolean, levels: string, window: number) =>
      rolling ? `la media y bandas móviles de ${levels}, sobre las ${window} observaciones anteriores a cada punto` : `la media y bandas estáticas de ${levels}: una sola media y un solo desvío para todo el rango`,
    bandsAnd: " y ",
    bandsAbout: (what: string) => `Lleva ${what}. ${BANDS_ARE.es}`,
    bandsOff: "sin bandas",
    bandsSpread: (a: string, b: string) => `El spread es cuánto está ${a} por encima de ${b}, en porcentaje.`,
    bandsWindow: (asked: string, used: number, min: number, max: number) => `Pediste una ventana de ${asked}: va entre ${min} y ${max} observaciones, así que quedó en ${used}.`,
    bandsLevels: (asked: string) => `Las bandas van a 1, 2 o 3 desvíos: ${asked} no está entre esas opciones.`,
    bandsStacked: "No dibujé las bandas: no van sobre barras apiladas, donde la primera serie es una parte del total.",
    bandsNoChart: (kind: string) => `No dibujé las bandas: van sobre un gráfico de líneas, y esto es ${kind}.`,
    bandsWhich: "¿Alrededor de qué serie van las bandas? No dibujé nada: nombrá una serie o un cociente, por ejemplo «dólar blue con bandas de 2 desvíos».",
    bandsExamples: ["Dólar blue con bandas de 2 desvíos", "Ratio GD30/AL30 con su media y bandas de 1 y 2 desvíos", "Riesgo país con bandas estáticas"],
    bandsNone: "Ningún gráfico del panel tiene bandas, así que no cambié nada.",
    // Like the bands, a forecast and what is drawn over a chart are told with no verb.
    forecastWhat: (ahead: string, method: string | null, level: number) => `pronóstico a ${ahead}, con intervalo del ${level}%${method ? ` y el método ${method}` : ""}`,
    forecastRoom: (what: string) => `El pronóstico es corto para el rango del panel, así que el gráfico lleva el suyo: ${what}.`,
    forecastDrawn: (what: string, whose: string) => `Con un ${what}${whose}. ${FORECAST_IS.es}`,
    forecastFirst: (series: string) => `, solo de la primera serie (${series})`,
    forecastOf: (series: string) => ` (${series})`,
    forecastIs: FORECAST_IS.es,
    forecastAbout: (what: string) => `Lleva un ${what}. ${FORECAST_IS.es}`,
    forecastOff: "sin pronóstico",
    forecastLimit: (asked: string, used: string, max: number) => `Pediste ${asked}: un pronóstico llega hasta ${max} períodos, así que quedó en ${used}.`,
    forecastLevel: (asked: string) => `Pediste un intervalo del ${asked}%: va al 80% o al 95%, así que quedó en 80%.`,
    forecastStacked: "No dibujé el pronóstico: no va sobre barras apiladas, donde la primera serie es una parte del total.",
    forecastNoChart: (kind: string) => `No dibujé el pronóstico: va sobre un gráfico de líneas, y esto es ${kind}.`,
    forecastWhich: "¿El pronóstico de qué serie? No dibujé nada: nombrá una, por ejemplo «pronóstico de la inflación mensual a 12 meses».",
    forecastExamples: ["Pronóstico de la inflación mensual a 12 meses", "Pronosticá el dólar oficial 30 ruedas", "Pronóstico de la recaudación con Holt-Winters al 95%"],
    forecastNone: "Ese gráfico no tiene un pronóstico, así que no cambié nada. Para sumarle uno, pedí «agregale un pronóstico».",
    methods: {
      auto: "automático", naive: "último valor", drift: "cambio promedio", snaive: "misma época, temporada anterior", holt: "tendencia suavizada (Holt)",
      "holt-damped": "tendencia que se frena (Holt amortiguado)", "holt-winters": "tendencia y estacionalidad (Holt-Winters)", ar: "autorregresivo (AR)",
    } as Record<ForecastMethod, string>,
    layerRule: (value: string, label: string | undefined, style: string) => `línea en ${value}${label ? ` («${label}»)` : ""}${style}`,
    layerNote: (text: string, at: string) => `nota «${text}» en ${at}`,
    layerLine: (title: string, style: string) => `línea de ${title}${style}`,
    layerBand: (title: string) => `banda entre ${title}`,
    layerStyles: { solid: "continua", dashed: "a rayas", dotted: "punteada" } as Record<LineStyle, string>,
    layersOut: (names: string) => `sin ${names}`,
    layersDrawn: (names: string) => `Con ${names}.`,
    layersAbout: (names: string) => `Tiene marcado: ${names}.`,
    layersFull: (max: number, left: number) => `Un gráfico lleva hasta ${max} líneas y marcas: ${left === 1 ? "quedó una" : `quedaron ${left}`} afuera. Sacá alguna para sumar otra.`,
    layersNone: (name: string) => `${name} no tiene líneas ni notas marcadas, así que no cambié nada.`,
    layersMissing: (name: string, names: string) => `Eso no está marcado en ${name}, así que no cambié nada. Tiene: ${names}.`,
    layerColour: (words: string) => `No usé: «${words}». El color de la línea lo pone el tablero.`,
    layersWhich: "¿Sobre qué gráfico va? No dibujé nada: nombrá una serie, por ejemplo «dólar blue con una línea en 1.500», o seleccioná un gráfico del panel.",
    layersNoChart: (kind: string) => `No lo marqué: las líneas y las notas van sobre un gráfico de series, y esto es ${kind}.`,
    noteCut: (max: number) => `La nota lleva hasta ${max} caracteres: la corté ahí.`,
    noteOutside: (at: string) => `${at} queda fuera del rango que muestra el gráfico: la nota se ve cuando el rango la incluye.`,
    titleDrawn: (title: string) => `Con el título «${title}».`,
    periodNames: { "1m": "el último mes", "3m": "los últimos 3 meses", "6m": "los últimos 6 meses", "12m": "los últimos 12 meses" } as Record<(typeof WIDGET_PERIODS)[number], string>,
    periodDates: (from: string, to: string) => `del ${from} al ${to}`,
    periodOwn: (what: string) => `Con su propio rango: ${what}. El del panel sigue igual.`,
    periodAbout: (what: string) => `Tiene su propio rango: ${what}.`,
    periodSaid: (what: string) => `con su propio rango, ${what}`,
    periodOff: "con el rango del panel",
    ratioUnknown: (side: string) => `No encontré una serie que se llame «${side}», así que no dibujé nada: la otra parte sola no es el cociente que pediste. Probá con el nombre de la serie o con su id.`,
    notUnderstood: `No entendí ese pedido. ${WORDS_ONLY.es} Probá con alguno de estos.`,
    wordsOnly: WORDS_ONLY.es,
    withModel: "Un modelo de decisión lee el pedido y elige entre lo que el panel ya tiene. Si hace falta una cuenta, un modelo de texto puede proponer una fórmula, y el guía la comprueba antes de dibujarla. Ningún modelo escribe las respuestas ni los números.",
    nearSeries: (taken: string, other: string) => `Hay dos series con ese dato. Tomé ${taken}. La otra es ${other}: si querías esa, pedila por su nombre.`,
    published: { D: "diaria", M: "mensual", Q: "trimestral", S: "semestral", A: "anual" } as Record<Frequency, string>,
    partMissed: (parts: string[]) => `No entendí ${parts.length === 1 ? "esta parte" : "estas partes"} del pedido: ${parts.map((part) => `«${part}»`).join(", ")}. Lo demás quedó hecho.`,
    notUnderstoodRead: "No encontré en ese pedido algo que pueda hacer con el panel. Muevo la línea temporal, armo widgets con las series publicadas y leo sus valores. Probá con alguno de estos.",
    notUnderstoodOffer: "No estoy seguro de qué pedís, así que no cambié nada. Puede que busques alguna de estas series.",
    help: `Puedo cambiar el rango de fechas, comparar hasta cuatro fechas, agregar, combinar, cambiar o sacar widgets, cargar una vista, y decir el valor de una serie con su fuente. También cruzar dos series (dispersión y correlación, con desfase), mostrar una serie antes y después de un hecho como la apertura del cepo, dibujar barras y líneas en un mismo gráfico, marcar los eventos de política, abrir las licitaciones del Tesoro y los grafos de rutas del dinero. Hago cuentas entre series y sobre ellas: volatilidad, z-score, correlación móvil, beta, desvío respecto de la tendencia, regresión con varias variables y la tendencia del rango extendida unos períodos, que no es un pronóstico. Si escribís una fórmula con la notación del panel, por ejemplo ma([ad.dolar.blue], 30) / [bcra.monetarias.5] - 1, la dibujo tal cual, sin interpretarla: así se puede armar cualquier cuenta con las ${Object.keys(FORMULA_FUNCTIONS).length} funciones. A un widget que ya está lo nombrás por su lugar («el último»), por su título, por lo que dibuja o seleccionándolo: lo puedo sacar, mover, duplicar, titular, agrandar o achicar, y cambiarle cómo se dibuja y cómo se lee. A un gráfico también le puedo poner su media con bandas de desvíos, un pronóstico calculado, un rango de fechas propio, y líneas en un valor o notas en una fecha. ${WORDS_ONLY.es}`,
    marks: { line: "líneas", area: "área", bars: "barras", stack: "barras apiladas" } as Record<Mark, string>,
    transforms: {
      level: "valores publicados",
      pct: "variación porcentual",
      yoy: "variación interanual",
      index: "base 100",
      diff: "variación absoluta",
      cumsum: "acumulado",
    } as Record<Transform, string>,
    sizes: { 1: "tamaño chico", 2: "tamaño mediano", 3: "tamaño grande", 4: "ancho completo" } as Record<WidgetSpan, string>,
    presets: {
      overview: "Panorama", reserves: "Reservas", fx: "Dólar", prices: "Precios", money: "Dinero y tasas",
      fiscal: "Fiscal", activity: "Actividad", external: "Sector externo", social: "Empleo e ingresos", debt: "Deuda",
      markets: "Mercados", analysis: "Cruces", forecasts: "Pronósticos",
    } satisfies Record<PresetId, string>,
    suggestions: [
      "¿Cómo está la inflación?",
      "¿Cuánto está el dólar?",
      "Mostrame las reservas del BCRA",
      "Riesgo país en el último año",
      "Base monetaria en 2024",
      "Superávit o déficit fiscal",
      "Cargá la vista precios",
      "Dólar MEP y CCL en los últimos 6 meses",
      "Compará diciembre 2023 con hoy",
      "¿Cuánto valía el dólar el 13/12/2023?",
    ],
  },
  en: {
    empty: "Type what you want to see.",
    range: (from: string, to: string) => `The timeline now runs from ${from} to ${to}.`,
    compare: (points: string) => `Marked ${points} to compare. The widgets show the value on those dates and the change between them instead of the series. Each value is the one published on the date, or the last one before it.`,
    compareOff: "Comparison removed.",
    compareWider: (from: string, to: string) => `The panel's range was widened to hold them all: it now runs from ${from} to ${to}, and stays that way when you stop comparing.`,
    compareMax: (taken: string, left: string) => `A comparison holds up to four dates. The first four you named were taken (${taken}) and ${left} was left out.`,
    compareNone: "There is no comparison on the panel, so nothing was changed. To start one, say “compare December 2023 with today”.",
    compareFull: (points: string) => `The comparison already holds four dates, which is the most it can: ${points}. Nothing was changed: remove one or change it for another.`,
    compareThere: (date: string, points: string) => `${date} is already in the comparison: ${points}.`,
    compareNotThere: (date: string, points: string) => `${date} is not in the comparison, so nothing was changed. The dates are ${points}.`,
    compareNoPoint: (letter: string, points: string) => `The comparison has no point ${letter}. The dates are ${points}.`,
    compareLast: "A comparison needs two dates and only one was left, so it was removed.",
    compareWhich: "Of which series? Name it, or select a widget that draws it.",
    preset: (name: string) => `Loaded the ${name} view. It replaces the widgets that were there.`,
    cleared: "The panel is empty.",
    added: (titles: string[]) => `Added ${titles.length === 1 ? "one widget" : `${titles.length} widgets`}: ${titles.join("; ")}.`,
    together: "Their units differ, so they are drawn at base 100 at the start of the range. This is a view, not a published index.",
    unofficial: (titles: string) => `Not an official figure: ${titles}. A private site (ArgentinaDatos or data912) relays it, and no public body publishes it.`,
    calculated: (titles: string) =>
      `Not an official figure and not the S&P Merval: ${titles}. This panel calculates it as an equal-weighted chain of the leader-panel closes that data912 relays, with no dividends or adjustments.`,
    bondYield: (titles: string) =>
      `Not an official figure: ${titles}. This panel calculates it from the dollar close that data912 relays and the terms the Secretaría de Finanzas publishes, settled the next weekday, without holidays or taxes. It is not the yield a broker quotes and can differ from it.`,
    spliced:
      "This panel calculates the joined Merval, not BYMA. On 19 October 2026 MSCI replaced S&P as the calculator of the index, with other members and another base. Before that day I use the S&P Merval set to 100,000 at its last close, and from that day the MSCI Merval as published. They are different indices, so this is an approximation: the change on that day comes from taking the base of 100,000 as the close of 16 October.",
    restricted: (titles: string) =>
      `Private use: ${titles}. It comes from Open BYMADATA, 20 minutes delayed and with about two years of history. That site says its access is open and unlimited, but BYMA's general terms ask for its leave to use the content and we do not hold it. So it is only in this local panel and is not republished.`,
    crossHint: "To measure how far they move together, start the request with “cross”.",
    choose: (phrase: string, titles: string[], more: number) =>
      `“${phrase}” could be more than one series: ${titles.join("; ")}${more > 0 ? `; and ${more} more` : ""}. Name one with more words of its title.`,
    debtChangeNote:
      "The eight parts add up to the total change the bulletin publishes for each month. Everything is in dollars at the month-end exchange rate, so a devaluation lowers peso debt with nothing being paid.",
    addNamed: (title: string) => `Add ${title}`,
    pairNeedsTwo: "A cross needs two series the panel has data for. Name both, for example: cross registered employment with economic activity.",
    pairRead: (transform: string, lag: number) =>
      `Both are read as ${transform}, on the calendar of the less frequent one${lag !== 0 ? `, with the second ${Math.abs(lag)} periods ${lag > 0 ? "after" : "before"} the first` : ""}. Moving together does not say which one causes the other.`,
    matrixRead: (transform: string) => `It is a matrix: each cell is the correlation of one pair, as ${transform}. Moving together does not say which one causes the other.`,
    deflated: "Series in pesos are divided by the CPI, to read them in real terms. Ask for \"nominal\" to see them as published.",
    eventAdded: (series: string, events: string, before: number, after: number) =>
      `Added a before-and-after widget: ${series}, around ${events}. It shows ${before} periods before and ${after} after.`,
    eventRead: "This is a descriptive reading: other things that happened at the same time move the series too.",
    eventNeedsSeries: (events: string) => `Found the event (${events}). Say which series to read around it, for example: tax revenue, the wholesale dollar or reserves.`,
    eventChoose: (titles: string[]) => `Those words could be more than one measure: ${titles.join("; ")}. Pick one, or give me the date.`,
    eventAround: (title: string, date: string) => `${title} before and after ${date}`,
    eventNeedsDate: "Say around which event or date, for example: when the exchange controls were lifted, or 12/12/2023.",
    auctions:
      "Added the Treasury's auctions and placements. It has eight views: amount placed by month and instrument, demand at each auction (bid against awarded), estimated rates, cut-off rates with the curve of each auction, a monthly calendar of what the auctions placed, monthly rollover (what the Treasury borrowed against what it repaid, and net interest), swaps and conversions between instruments, and the table of every placement with whether it was a new issue or a reopening.",
    maturities:
      "Added the maturity schedule of the Central Administration's debt: what falls due each year in capital and in interest, by currency and by instrument, in USD millions. It comes from the Finance Secretariat's quarterly workbook and is a picture as of that workbook's date: debt taken on later is not in it.",
    maturitiesYear: (year: number, capital: number, interest: number, asOf: string, from: string | null) =>
      `In ${year}, USD ${capital.toLocaleString("en-US")} million of capital and USD ${interest.toLocaleString("en-US")} million of interest fall due, by the schedule as of ${asOf}${from ? ` (only what falls due from ${from})` : ""}.`,
    maturitiesNoYear: (year: number, asOf: string) => `The schedule as of ${asOf} does not break out ${year} as a year of its own.`,
    auctionViews: {
      placed: "Placed",
      demand: "Demand",
      rates: "Rates",
      cuts: "Cut rates",
      calendar: "Maturities",
      rollover: "Refinancing",
      routes: "Where it came from",
      table: "Detail",
    } as Record<AuctionView, string>,
    auctionsOpened: (views: string[]) => `There is a widget for each reading you asked for, opened on the view: ${views.map((view) => `“${view}”`).join(", ")}. Any of them can move to the others.`,
    auctionsMoved: (view: string) => `The Treasury auctions are now on the “${view}” view.`,
    accruedTitle: "Our own sum, not published: interest on the debt, paid + capitalized",
    accruedNote:
      "The interest on the debt is paid in cash or capitalized (added to the principal). The monthly bulletin publishes the two parts and no single accrued figure: the chart stacks them.",
    auctionsGaps:
      "Which maturity each auction covers is not published per auction: rollover is read by month. The placements file carries neither the amount bid nor the cut-off rate, so its rate is an estimate from the price and the term; demand and cut-off rates come from the result communiqués, from January 2017 (up to March 2020 they are running text and do not always give each security's bids or rate). The placements start in January 2021.",
    flow: (name: string) => `Added the graph of ${name}. Touch a node to follow its route: what feeds it and where it goes. Every link is a published series or a remainder labelled as one.`,
    panels: "Their units differ, so each unit gets its own panel over the same time axis. There is no second axis.",
    markersOn: "policy events marked",
    markersOff: "no events marked",
    heat: (title: string) => `Added a heatmap of ${title}: one row per year and one column per period.`,
    kinds: {
      scatter: "Scatter",
      correlation: "Correlation",
      event: "Before and after",
      heatmap: "Heatmap",
      sankey: "Money routes",
      auctions: "Treasury auctions",
      maturities: "Debt maturity schedule",
    },
    flows: { reserves: "reserves", "monetary-base": "the monetary base", fiscal: "the fiscal accounts", debt: "Treasury debt", circuit: "the money map" } as Record<FlowId, string>,
    removed: (count: number) => `Removed ${count === 1 ? "one widget" : `${count} widgets`}.`,
    updated: (count: number, what: string) => `Changed ${count === 1 ? "one widget" : `${count} widgets`} to ${what}.`,
    merged: (title: string) => `Merged both into one widget: ${title}.`,
    nothingToChange: "No widget with that series was found to change.",
    already: (title: string) => `Already on the panel: ${title}. To add another one, say "add".`,
    unavailable: (title: string, gap: string) => `${title}: there is no open series. ${gap}`,
    neighbours: "What does have a number in that group:",
    debtPointers:
      "The panel does have debt data: Treasury auctions since 2021, Treasury borrowing and repayments, external debt, and AL30 and GD30 prices. Ask “load the debt view” or “show me the Treasury auctions”.",
    valueAt: (title: string, value: string, period: string) => `${title}: ${value} on ${period}.`,
    points: "points",
    change: (title: string, a: string, b: string, from: string, to: string, delta: string, pct: string) =>
      `${title}: ${a} on ${from} and ${b} on ${to}. Difference ${delta}${pct ? ` (${pct})` : ""}.`,
    noData: (title: string) => `${title}: no observations on that date.`,
    definition: (title: string, formula: string, publisher: string) => `${title}. ${formula} Source: ${publisher}.`,
    sources: "Sources in this snapshot:",
    simulation: "Added the simulation. It is arithmetic over published series, not a causal model.",
    account: (title: string) =>
      `Added a widget with the account: ${title}. It is computed period by period over the published series, on the calendar of the least frequent one. The result is not an official figure.`,
    formulaDrawn: (expr: string) =>
      `Drew the formula as you wrote it: ${expr}. Nothing was interpreted: the functions, the order and the numbers are yours. It is computed period by period, on the calendar of the least frequent series. The result is not an official figure.`,
    formulaUnknown: (name: string) =>
      `That reads as a formula, but there is no series “${name}”. A series goes in brackets, by its id ([ad.dolar.blue]) or by a name that means one series ([blue dollar]). The id is on each series' card and in the widget builder.`,
    formulaBroken: (reason: string | null) =>
      reason
        ? `That reads as a formula, but it could not be computed (${reason}). Check parentheses, commas and functions. The functions are: ${FORMULA_NAME_LIST.join(", ")}.`
        : "The formula reads, but it gives no value with the data there is: the series share no period, or the window is longer than the history.",
    formulaGap: (rest: string) => `That reads as a formula, but a comma or a sign is missing before “${rest}”.`,
    formulaExtra: (rest: string) => `That reads as a formula, but “${rest}” before the next formula means nothing to me. Separate formulas with “and” or a comma (they share a chart) or with a semicolon (a chart each).`,
    formulaTail: (rest: string) => `The formula is drawn. What follows was not understood: “${rest}”.`,
    formulaExamples: ["ma([ad.dolar.blue], 30) / [bcra.monetarias.5] - 1", "corr(pct([d912.ggal]), pct([ad.dolar.ccl]), 60)", "zscore(resid(log([ccl dollar]), log([monetary base])), 250)"],
    statistic: (label: string) => `Added: ${label}. It is computed over the published series, on the calendar of the least frequent one. It is not an official figure and it does not say what causes what.`,
    statisticNeedsTwo: "That needs two series: tell me which one against which.",
    composedPair: (a: string, b: string) => `One is set against the other: ${a}, and ${b}. They are computed over the published series, on the calendar of the least frequent one. Moving together does not say which causes which.`,
    otherReading: (label: string) => `The sentence can also be read as: ${label}. If that was it, pick the suggestion and it is drawn.`,
    unreadWords: (words: string) => `I do not know what ${words} asks for: what I drew is the calculation without it. If it changes the calculation, write it as a formula.`,
    recounted: (said: string, unit: string) => `You asked for ${said} and the series is not published that often: the window is counted in ${unit}, as the title says. It is not the same window.`,
    leftOut: (words: string, built: string) =>
      `I could not apply ${words} to what you asked, so nothing was drawn: it would have been another figure. Without it the result would be: ${built}. Pick the suggestion to draw that, or write the formula in the panel's notation, which is drawn as written.`,
    layerOps: { ma: "Moving average", sum: "Rolling sum", lag: "Lag", std: "Volatility", zscore: "Z-score", detrended: "Deviation from trend", yoy: "Year-over-year change", pct: "% change", diff: "Absolute change", log: "Logarithm", cumsum: "Running total" },
    layerPlain: (name: string, inner: string) => `${name} of ${inner}`,
    layerEach: (name: string, inner: string) => `${inner} (${name.toLowerCase()} of each series)`,
    layerShare: (names: string, inner: string) => `${inner} (on what is divided: ${names.toLowerCase()})`,
    regression: (explained: string, explaining: string, levels: boolean) =>
      `Added a regression of ${explained} explained by ${explaining}, ${levels ? "on the values you asked for" : "on their year-over-year changes"}, over the periods of the selected range. It describes how they moved together: it does not say what causes what.`,
    projection: (titles: string, periods: number, unit: string) =>
      `Added ${titles} with the line that best fits the selected range, extended ${periods} ${unit}. It is arithmetic on the past, not a forecast: no series owes anyone its average pace.`,
    statisticLabels: {
      volatility: (title: string, periods: number, unit: string, rate: boolean) => `Volatility of ${title} (standard deviation of ${rate ? "the change in points" : "the % change"}, ${periods} ${unit})`,
      zscore: (title: string, periods: number, unit: string) => `${title}: standard deviations from its ${periods}-${unit} average`,
      correlation: (a: string, b: string, periods: number, unit: string) => `Rolling correlation of ${a} and ${b} (${periods} ${unit})`,
      beta: (a: string, b: string, periods: number, unit: string) => `Beta of ${a} on ${b} (${periods} ${unit})`,
      detrended: (title: string, rate: boolean) => `${title}: ${rate ? "difference from" : "% deviation from"} its whole-series trend`,
      residual: (explained: string, explaining: string) => `${explained} without what ${explaining} explain`,
    },
    kindNames: {
      chart: "chart", stat: "number", table: "table", scatter: "scatter", correlation: "correlation", regression: "regression", event: "before and after", heatmap: "heatmap",
      sankey: "money routes", auctions: "Treasury auctions", maturities: "maturity schedule", bridge: "reserves bridge", flows: "purchases against the stock",
      definitions: "definitions", simulation: "simulation", sources: "sources",
    } as Record<WidgetKind, string>,
    groups: {
      reserves: "reserves", fx: "exchange rates", prices: "prices", money: "money and interest rates", fiscal: "fiscal accounts", debt: "debt", activity: "activity",
      external: "external sector", social: "jobs and income", markets: "markets",
    } as Record<DefinitionGroup, string>,
    unusedWords: (words: string) => `Not used: ${words}. If that changes what you asked for, say it another way.`,
    nameShort: (names: string, more: number) => `${names} and ${more} more series`,
    editTitle: (title: string) => `title “${title}”`,
    editNoTitle: "no title of its own",
    editNoProjection: "without the extended line",
    editSeriesIn: (names: string) => `${names} added to it`,
    editSeriesOut: (names: string) => `${names} taken out of it`,
    editLag: (periods: number) => (periods === 0 ? "no lag" : `a lag of ${periods} ${Math.abs(periods) === 1 ? "period" : "periods"}`),
    editWindow: (before: number, after: number) => `a window of ${before} periods before and ${after} after`,
    editAnchors: (names: string) => `around ${names}`,
    editProjection: (periods: number, name: string) => `trend line extended ${periods} ${name}, which is not a forecast`,
    editKind: (name: string) => `now a ${name}`,
    editDollars: (rate: string) => `in dollars, divided by ${rate}`,
    editReal: "in real terms, divided by the CPI",
    editRemoved: (names: string[]) => `Removed ${names.length === 1 ? "this widget" : `${names.length} widgets`}: ${names.join("; ")}.`,
    editChanged: (name: string, changes: string[]) => `Changed ${name}: ${changes.join("; ")}.`,
    editUseless: (name: string, kind: string, partly: boolean) => `${partly ? "The rest of what you asked" : "That change"} does not apply to ${name} (${kind}): it is that way already, or that kind of widget does not take it.`,
    editDuplicated: (name: string) => `Duplicated ${name}.`,
    editMoved: (name: string, place: number, count: number) => `Moved ${name} to place ${place} of ${count}.`,
    editMovedBy: (name: string, before: boolean, anchor: string) => `Moved ${name} ${before ? "before" : "after"} ${anchor}.`,
    editInPlace: (name: string) => `${name} is in that place already.`,
    placedAt: (place: number, count: number) => (place === 1 ? "In the first place of the panel." : `In place ${place} of ${count} on the panel.`),
    placedBy: (before: boolean, anchor: string) => `On the panel, right ${before ? "before" : "after"} ${anchor}.`,
    compareByDates: "A comparison of dates is asked for with the dates: “compare December 2023 with today”.",
    editPlace: (place: number, name: string) => `${place}. ${name}`,
    editWhich: (names: string[], more: number) => `Nothing was changed: say which one. ${names.join("; ")}${more > 0 ? `; and ${more} more` : ""}. You can name it by its title, by a series it draws or by its place (“the last one”, “widget 3”).`,
    editNoPlace: (count: number) => `There is no widget in that place: the panel has ${count}. Nothing was changed.`,
    editNotThere: "That widget is not on the panel, so nothing was changed.",
    editNoAnchor: (words: string) => `There is no widget “${words}” on the panel to put it next to, so nothing was moved.`,
    aboutWidget: (name: string, what: string) => `${name}: ${what}.`,
    aboutReading: (transform: string) => `The series are read as ${transform}.`,
    aboutProjection: (periods: number) => `The trend line goes on for ${periods} periods after the last figure: it is not a forecast.`,
    aboutLag: (periods: number) => `It has a lag of ${periods} periods.`,
    aboutAnchors: (names: string) => `It is read around ${names}.`,
    aboutAccount: "It is the panel's own calculation over published series, not an official figure.",
    aboutUnit: (unit: string) => `Unit: ${unit}.`,
    aboutNoUnit: "that of the calculation, with no published unit",
    aboutSource: (names: string) => `Source: ${names}.`,
    aboutOften: (names: string) => `Frequency: ${names}.`,
    aboutValue: (value: string, date: string) => `Last value: ${value} (${date}).`,
    aboutMore: (count: number) => `It draws ${count} more series.`,
    aboutInEnglish: "",
    cardNoWords: (name: string, kind: string) => `${name}: ${kind}. This card has no reading in words yet: the guide can say what it shows and where it comes from.`,
    cardNoData: (name: string, from: string, to: string) => `${name}: there are no data from ${from} to ${to}, so there is nothing to read in words.`,
    cardUnit: (asked: string | null) => `The card was read in its own unit.${asked ? ` To read it in another one, ask first for it «in ${asked === "terminos reales" || asked === "real terms" ? "real terms" : "dollars"}» and ask again.` : ""}`,
    cardNominal: "These are pesos of each moment: the change includes inflation.",
    askWhat: "What does this show?",
    askSource: "What is the source of this?",
    bridgeAdded: "Added the reserves bridge: from gross reserves to what is left, taking out each liability line by line. What is left is a calculation over published series, not an official figure.",
    flowsAdded: "Added the purchases against the stock: how much the Central Bank bought over the selected range and how much reserves changed.",
    sourcesAdded: "Added the list of sources, each with its license.",
    definitionsAdded: (group: string) => `Added the definitions of ${group}, each with its formula and number.`,
    definitionsAsk: (group: string) => `Add the definitions of ${group}`,
    definitionsNone: (group: string, groups: string) => `There are no definitions of ${group}. There are for: ${groups}.`,
    definitionsWhich: (groups: string) => `The definitions of which subject? There are for: ${groups}.`,
    simulationNeeds: "A simulation needs its numbers. There are three: the reserves had there been no purchases since a date, the exchange rate with another base year, and a jump of the dollar over a stock of peso debt. It is arithmetic over published series, not a causal model.",
    simulationExamples: ["Zero purchases since 2024-01-01", "Real exchange rate with base year 2015", "Shock of 20% on a stock of 1000 at 1400"],
    formMissing: (name: string) => `You asked for ${name}: it is not available yet.`,
    formInstead: (what: string) => `Instead I drew ${what}.`,
    formNothing: "Nothing was drawn: no widget of the panel shows the same.",
    formOf: (form: string, titles: string) => `${form} of ${titles}`,
    formAlready: (what: string) => `The closest thing is already on the panel: ${what}. To add another one, say "add".`,
    formReading: (transform: string) => `, as ${transform}`,
    formProjection: (periods: number) => `, with the trend line extended ${periods} periods`,
    bandsDrawn: (what: string, series: string | null) => `With ${what}${series ? `, around the first series (${series})` : ""}. ${BANDS_ARE.en}`,
    bandsAre: BANDS_ARE.en,
    bandsWhat: (rolling: boolean, levels: string, window: number) =>
      rolling ? `the mean and rolling bands of ${levels}, over the ${window} observations before each point` : `the mean and static bands of ${levels}: a single mean and a single deviation for the whole range`,
    bandsAnd: " and ",
    bandsAbout: (what: string) => `It carries ${what}. ${BANDS_ARE.en}`,
    bandsOff: "without bands",
    bandsSpread: (a: string, b: string) => `The spread is how far ${a} is above ${b}, in percent.`,
    bandsWindow: (asked: string, used: number, min: number, max: number) => `A window of ${asked} was asked for: it goes from ${min} to ${max} observations, so it is ${used}.`,
    bandsLevels: (asked: string) => `The bands go at 1, 2 or 3 deviations: ${asked} is not one of the options.`,
    bandsStacked: "The bands were not drawn: they do not go on stacked bars, where the first series is one part of the total.",
    bandsNoChart: (kind: string) => `The bands were not drawn: they go on a line chart, and this is ${kind}.`,
    bandsWhich: "Which series do the bands go around? Nothing was drawn: name a series or a ratio, for example “blue dollar with bands of 2 deviations”.",
    bandsExamples: ["Blue dollar with bands of 2 deviations", "GD30/AL30 ratio with its mean and bands of 1 and 2 deviations", "Country risk with static bands"],
    bandsNone: "No chart of the panel has bands, so nothing was changed.",
    forecastWhat: (ahead: string, method: string | null, level: number) => `forecast of ${ahead}, with ${level === 80 ? "an" : "a"} ${level}% interval${method ? ` and the ${method} method` : ""}`,
    forecastRoom: (what: string) => `The forecast is short for the panel's range, so the chart has its own: ${what}.`,
    forecastDrawn: (what: string, whose: string) => `With a ${what}${whose}. ${FORECAST_IS.en}`,
    forecastFirst: (series: string) => `, of the first series only (${series})`,
    forecastOf: (series: string) => ` (${series})`,
    forecastIs: FORECAST_IS.en,
    forecastAbout: (what: string) => `It carries a ${what}. ${FORECAST_IS.en}`,
    forecastOff: "without a forecast",
    forecastLimit: (asked: string, used: string, max: number) => `${asked} were asked for: a forecast goes up to ${max} periods, so it is ${used}.`,
    forecastLevel: (asked: string) => `An interval of ${asked}% was asked for: it goes at 80% or 95%, so it is 80%.`,
    forecastStacked: "The forecast was not drawn: it does not go on stacked bars, where the first series is one part of the total.",
    forecastNoChart: (kind: string) => `The forecast was not drawn: it goes on a line chart, and this is ${kind}.`,
    forecastWhich: "A forecast of which series? Nothing was drawn: name one, for example “forecast of tax revenue for the next 12 months”.",
    forecastExamples: ["Forecast of monthly inflation for the next 12 months", "Forecast the official dollar 30 sessions ahead", "Forecast of tax revenue with Holt-Winters at 95%"],
    forecastNone: "That chart has no forecast, so nothing was changed. To add one, say “add a forecast”.",
    methods: {
      auto: "automatic", naive: "last value", drift: "average change", snaive: "same point, one season back", holt: "smoothed trend (Holt)",
      "holt-damped": "fading trend (damped Holt)", "holt-winters": "trend and season (Holt-Winters)", ar: "autoregressive (AR)",
    } as Record<ForecastMethod, string>,
    layerRule: (value: string, label: string | undefined, style: string) => `line at ${value}${label ? ` (“${label}”)` : ""}${style}`,
    layerNote: (text: string, at: string) => `note “${text}” on ${at}`,
    layerLine: (title: string, style: string) => `line of ${title}${style}`,
    layerBand: (title: string) => `band between ${title}`,
    layerStyles: { solid: "solid", dashed: "dashed", dotted: "dotted" } as Record<LineStyle, string>,
    layersOut: (names: string) => `without ${names}`,
    layersDrawn: (names: string) => `With ${names}.`,
    layersAbout: (names: string) => `Marked on it: ${names}.`,
    layersFull: (max: number, left: number) => `A chart holds up to ${max} lines and marks: ${left} ${left === 1 ? "was" : "were"} left out. Remove one to add another.`,
    layersNone: (name: string) => `${name} has no lines or notes marked on it, so nothing was changed.`,
    layersMissing: (name: string, names: string) => `That is not marked on ${name}, so nothing was changed. It has: ${names}.`,
    layerColour: (words: string) => `Not used: «${words}». The panel sets the colour of a line.`,
    layersWhich: "On which chart? Nothing was drawn: name a series, for example “blue dollar with a line at 1,500”, or select a chart of the panel.",
    layersNoChart: (kind: string) => `It was not marked: lines and notes go on a chart of series, and this is ${kind}.`,
    noteCut: (max: number) => `A note holds up to ${max} characters: it was cut there.`,
    noteOutside: (at: string) => `${at} is outside the range the chart shows: the note is seen when the range holds it.`,
    titleDrawn: (title: string) => `With the title “${title}”.`,
    periodNames: { "1m": "the last month", "3m": "the last 3 months", "6m": "the last 6 months", "12m": "the last 12 months" } as Record<(typeof WIDGET_PERIODS)[number], string>,
    periodDates: (from: string, to: string) => `from ${from} to ${to}`,
    periodOwn: (what: string) => `With its own range: ${what}. The panel's stays as it was.`,
    periodAbout: (what: string) => `It has its own range: ${what}.`,
    periodSaid: (what: string) => `with its own range, ${what}`,
    periodOff: "with the panel's range",
    ratioUnknown: (side: string) => `There is no series called “${side}”, so nothing was drawn: the other side alone is not the ratio you asked for. Try the name of the series or its id.`,
    notUnderstood: `That request was not recognised. ${WORDS_ONLY.en} Try one of these.`,
    wordsOnly: WORDS_ONLY.en,
    withModel: "A decision model reads the request and picks among what the panel already has. When a calculation is needed, a text model can propose a formula, and the guide checks it before drawing it. No model writes the replies or the numbers.",
    nearSeries: (taken: string, other: string) => `Two series hold that figure. I took ${taken}. The other one is ${other}: if you meant that one, ask for it by name.`,
    published: { D: "daily", M: "monthly", Q: "quarterly", S: "half-yearly", A: "yearly" } as Record<Frequency, string>,
    partMissed: (parts: string[]) => `${parts.length === 1 ? "This part" : "These parts"} of the request could not be read: ${parts.map((part) => `"${part}"`).join(", ")}. The rest is done.`,
    notUnderstoodRead: "Nothing in that request is something the guide can do with the panel. It moves the timeline, builds widgets from the published series and reads their values. Try one of these.",
    notUnderstoodOffer: "It is not clear what that asks for, so nothing was changed. You may be looking for one of these series.",
    help: `The guide can change the date range, compare up to four dates, add, combine, change or remove widgets, load a view, and state the value of a series with its source. It can also cross two series (scatter and correlation, with a lag), show a series before and after an event such as the lifting of exchange controls, draw bars and lines in one chart, mark policy events, and open the Treasury auctions and the money-route graphs. It computes accounts between series and over them: volatility, z-score, moving correlation, beta, deviation from trend, regression on several variables, and the trend of the range extended a few periods, which is not a forecast. A formula typed in the panel's notation, such as ma([ad.dolar.blue], 30) / [bcra.monetarias.5] - 1, is drawn as written, with nothing interpreted: any account the ${Object.keys(FORMULA_FUNCTIONS).length} functions can express can be built that way. A widget already on the panel is named by its place (“the last one”), its title, what it draws, or by selecting it: it can be removed, moved, duplicated, retitled and resized, and drawn or read another way. A chart can also carry its mean with deviation bands, a calculated forecast, a date range of its own, and lines at a value or notes on a date. ${WORDS_ONLY.en}`,
    marks: { line: "lines", area: "area", bars: "bars", stack: "stacked bars" } as Record<Mark, string>,
    transforms: {
      level: "published values",
      pct: "percent change",
      yoy: "year-over-year change",
      index: "base 100",
      diff: "absolute change",
      cumsum: "cumulative",
    } as Record<Transform, string>,
    sizes: { 1: "small size", 2: "medium size", 3: "large size", 4: "full width" } as Record<WidgetSpan, string>,
    presets: {
      overview: "Overview", reserves: "Reserves", fx: "Exchange rate", prices: "Prices", money: "Money and rates",
      fiscal: "Fiscal", activity: "Activity", external: "External sector", social: "Jobs and income", debt: "Debt",
      markets: "Markets", analysis: "Crosses", forecasts: "Forecasts",
    } satisfies Record<PresetId, string>,
    suggestions: [
      "How is inflation?",
      "How much is the dollar?",
      "Show BCRA reserves",
      "Country risk over the last year",
      "Monetary base in 2024",
      "Fiscal surplus or deficit",
      "Load the prices view",
      "MEP and CCL dollars over the last 6 months",
      "Compare December 2023 with today",
      "What was the dollar on 13/12/2023?",
    ],
  },
} as const;

export function presetLabel(preset: PresetId, locale: AssistantLocale): string {
  return T[locale].presets[preset];
}

export function assistantSuggestions(locale: AssistantLocale): string[] {
  return [...T[locale].suggestions];
}

function formatValue(value: number, locale: AssistantLocale): string {
  return new Intl.NumberFormat(locale === "es" ? "es-AR" : "en-US", { maximumFractionDigits: 2 }).format(value);
}

function refTitle(index: SeriesIndex, item: SeriesRef): string {
  if ("id" in item) return index.get(item.id)?.title ?? item.id;
  if (item.label) return item.label;
  if ("expr" in item) {
    const parsed = parseFormula(item.expr);
    return parsed.ok ? formatFormula(parsed.node, (id) => index.get(id)?.title ?? id) : item.expr;
  }
  const sign = { ratio: "/", diff: "−", sum: "+", product: "×" }[item.op];
  return `${index.get(item.a)?.title ?? item.a} ${sign} ${index.get(item.b)?.title ?? item.b}`;
}

function refUnit(index: SeriesIndex, item: SeriesRef): string {
  if ("id" in item) return index.get(item.id)?.unit ?? "";
  if ("expr" in item) {
    // A formula of series in one unit that only adds, subtracts, averages or lags them keeps that unit. Any other has none to show.
    const parsed = parseFormula(item.expr);
    if (!parsed.ok) return "";
    const units = new Set(parsed.ids.map((id) => index.get(id)?.unit ?? ""));
    return units.size === 1 && keepsUnit(parsed.node) ? ([...units][0] ?? "") : FORMULA_UNIT;
  }
  const a = index.get(item.a)?.unit ?? "";
  const b = index.get(item.b)?.unit ?? "";
  if (item.op === "ratio") return a === b ? "ratio" : `${a} / ${b}`;
  if (item.op === "product") return `${a} × ${b}`;
  return a;
}

/**
 * How a published unit is written after a figure, as the cards write it: "1,5%", "53% de la población", "1.025 ARS por
 * USD". A share is published as 0,53 and read as a percentage, so its figures are multiplied by `scale`.
 */
function unitShown(unit: string): { unit: string; scale: number } {
  if (unit.startsWith("proporción")) return { unit: unit.replace("proporción", "%"), scale: 100 };
  return { unit: unit.replace(/^porcentaje/, "%"), scale: 1 };
}
const figureShown = (value: number, published: string, locale: AssistantLocale): string => {
  const { unit, scale } = unitShown(published);
  return `${formatValue(value * scale, locale)}${unit.startsWith("%") || unit.length === 0 ? "" : " "}${unit}`;
};

/** The unit shown for a formula that mixes units or rescales them. */
export const FORMULA_UNIT = "resultado de la cuenta";

/** True when the formula only adds, subtracts, averages, lags or bounds its series, so the result is in their unit. */
function keepsUnit(node: FormulaNode): boolean {
  if (node.type === "series") return true;
  if (node.type === "number") return false;
  if (node.type === "negate") return keepsUnit(node.of);
  if (node.type === "binary") return (node.op === "+" || node.op === "-") && keepsUnit(node.left) && keepsUnit(node.right);
  if (["ma", "sum", "lag", "diff", "cumsum", "abs", "high", "low", "cummax", "cummin"].includes(node.name)) return keepsUnit(node.args[0] as FormulaNode);
  if (node.name === "min" || node.name === "max") return node.args.every(keepsUnit);
  return false;
}

/** The calendar a reference is drawn on: its series' own, the first one's for a pair, the least frequent one's for a formula. */
export function refFrequency(index: SeriesIndex, item: SeriesRef): Frequency {
  if ("id" in item) return index.get(item.id)?.frequency ?? "D";
  if ("expr" in item) {
    const ids = seriesRefIds(item);
    return coarsest(ids.map((id) => index.get(id)?.frequency ?? "D"));
  }
  return index.get(item.a)?.frequency ?? "D";
}

/** The column a reference draws: the published series, or the combination computed now. */
export function refColumn(index: SeriesIndex, item: SeriesRef): Column | null {
  if ("id" in item) return index.column(item.id) ?? null;
  if ("expr" in item) {
    const parsed = parseFormula(item.expr);
    if (!parsed.ok) return null;
    return evaluateFormula(parsed.node, (id) => index.column(id), (id) => index.get(id)?.frequency);
  }
  const a = index.column(item.a);
  const b = index.column(item.b);
  const metaB = index.get(item.b);
  if (!a || !b || !metaB) return null;
  return combineColumns(a, b, item.op, combineLag(metaB.frequency));
}

/** Words that stand for an operator between two series. The text they are read in has no accents and no capitals. */
const FORMULA_WORDS: Array<[RegExp, string]> = [
  // "Over 30 sessions" and "sobre 12 meses" give a window, not a divisor.
  [/\s+(?:dividid[oa]s?\s+(?:por|entre)|dividid[oa]s?|divided\s+by|(?:sobre|over)(?!\s+(?:the\s+|los\s+|las\s+)?(?:last\s+|past\s+|ultim[oa]s\s+)?\d+\s*(?:meses|mes|periodos|dias|trimestres|anos|ruedas|semanas|months?|periods?|days?|quarters?|years?|sessions?|weeks?)(?![a-z0-9])))\s+/g, " / "],
  [/\s+(?:multiplicad[oa]s?\s+por|times)\s+/g, " * "],
  // "La recaudación sin contar los derechos de exportación" takes one from the other. "Descontando" is left out: said of
  // inflation it deflates, and said of an effect it asks for a fit.
  [/\s+(?:menos|minus|restando(?:le)?|restale|sin\s+contar|sin\s+incluir|sin\s+sumar|excluyendo|net[oa]s?\s+de(?!l?\s+efecto)|excluding|not\s+counting|without\s+counting|net\s+of(?!\s+the\s+effect))\s+/g, " - "],
  [/\s+(?:mas|plus|sumando(?:le)?)\s+/g, " + "],
];
/** "Promedio móvil de tres meses": a number written out before a period is the number. */
const NUMBER_WORDS: Record<string, number> = {
  un: 1, una: 1, one: 1,
  dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, dieciocho: 18, veinte: 20, veinticuatro: 24, treinta: 30, sesenta: 60, noventa: 90,
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, eighteen: 18, twenty: 20, thirty: 30, sixty: 60, ninety: 90,
};
const numberWords = (text: string): string =>
  text.replace(new RegExp(`(^|[^a-z0-9])(${Object.keys(NUMBER_WORDS).join("|")})(?=[\\s-]+(?:${PERIOD_WORDS})(?![a-z0-9]))`, "g"), (_, before: string, word: string) => `${before}${NUMBER_WORDS[word] ?? word}`);
const PERIOD_WORDS = "meses|mes|periodos|dias|dia|trimestres|trimestre|anos|ano|ruedas|rueda|semanas|semana|months?|periods?|days?|quarters?|years?|sessions?|weeks?";
/** The length of a window as a request says it: the word of the operation, and then the number with its period. */
const WINDOW_SAID = new RegExp(
  // "Su promedio de dos años", "el máximo de un año": the length in words is the window's too, and not two words of
  // the title "Bono del Tesoro de EE.UU. a dos años".
  `((?:movil(?:es)?|promedio|media|acumulad[oa]s?|suma|volatilidad|desvio(?: estandar)?|z-?score|maximo|minimo|rolling|moving(?: average| sum)?|average|mean|trailing|volatility|high|low)\\s+(?:de\\s+|en\\s+|a\\s+|of\\s+|over\\s+)?(?:los\\s+|las\\s+|the\\s+)?(?:ultim[oa]s\\s+|last\\s+)?)((?:\\d{1,3}|${Object.keys(NUMBER_WORDS).join("|")})\\s*(?:${PERIOD_WORDS}))(?=\\s|$)`,
  "g",
);
/**
 * How far ahead a forecast is asked for: "para los próximos 12 meses", "a 12 meses", "over the next 6 months". Beside a
 * word for a forecast it is a length, and not the words of a title ("Deuda que vence en los próximos doce meses").
 */
const FORECAST_WORDS = "pronostic\\w*|proyec\\w+|extrapol\\w+|predic\\w+|predec\\w+|forecast\\w*|project(?:ion|ions|ed|ing)?|predict\\w*|horizonte|horizon";
const COUNT_SAID = `(?:\\d{1,3}|${Object.keys(NUMBER_WORDS).join("|")})`;
const HORIZON = new RegExp(
  `(?<![a-z0-9])(?:(?:(?:para|en|a|durante) )?(?:los |las )?(?:proxim[oa]s|siguientes) (?:${COUNT_SAID} )?(?:${PERIOD_WORDS})|a ${COUNT_SAID} (?:${PERIOD_WORDS})(?: vista)?|` +
    `(?:(?:for|over|in) )?(?:the )?next (?:${COUNT_SAID} )?(?:${PERIOD_WORDS})|${COUNT_SAID} (?:${PERIOD_WORDS}) ahead)(?![a-z0-9])`,
  "g",
);
/** "Promedio móvil de 12 meses de X" and "acumulado de 12 meses de X": a window over the series that follows, or over the whole account. */
const FORMULA_WINDOWS: Array<{ pattern: RegExp; name: "ma" | "sum" }> = [
  { pattern: new RegExp(`(?:promedio|media)\\s+movil\\s+(?:de\\s+|en\\s+)?(?:los\\s+)?(?:ultimos\\s+)?(\\d{1,3})\\s*(?:${PERIOD_WORDS})?(\\s+del?(?=\\s)|\\s+of(?=\\s))?`), name: "ma" },
  { pattern: new RegExp(`(\\d{1,3})[- ](?:${PERIOD_WORDS})\\s+moving\\s+average(\\s+of(?=\\s))?`), name: "ma" },
  { pattern: new RegExp(`moving\\s+average\\s+of\\s+(\\d{1,3})\\s*(?:${PERIOD_WORDS})?(\\s+of(?=\\s))?`), name: "ma" },
  { pattern: new RegExp(`(?:suma\\s+movil|acumulad[oa]s?|suma\\s+acumulada|suma)\\s+(?:de\\s+|en\\s+)?(?:los\\s+)?(?:ultimos\\s+)?(\\d{1,3})\\s*(?:${PERIOD_WORDS})(\\s+del?(?=\\s)|\\s+of(?=\\s))?`), name: "sum" },
  { pattern: new RegExp(`(?:rolling\\s+)?(\\d{1,3})[- ](?:${PERIOD_WORDS})\\s+(?:rolling\\s+)?sum(\\s+of(?=\\s))?`), name: "sum" },
];
const FORMULA_SHARE = /\s+(?:(?:como|en)\s+(?:porcentaje|%|proporcion|por\s+ciento|fraccion)\s+del?(?:\s+(?:el|la|los|las))?|as\s+(?:a\s+)?(?:share|percentage|percent|%|fraction)\s+of)\s+/;
// "Sumame IVA, Ganancias y Bienes Personales" is the order to add them. "Suma móvil" and "suma de 12 meses" are windows.
const FORMULA_SUM_LIST =
  /(?:^|\s)(?:la\s+)?(?:suma|sumatoria)\s+de(?:l)?\s+|(?:^|\s)(?:the\s+)?sum\s+of\s+|\s+sumad[oa]s(?=\s|$)|\s+added\s+(?:up|together)(?=\s|$)|(?:^|\s)(?:sumame|sumemos|sumar|suma(?!\s+(?:movil|acumulad|corrid|de\s))|add\s+up|add\s+together)\s+(?:el\s+|la\s+|los\s+|las\s+|the\s+)?/;

type FormulaToken =
  | { kind: "open" | "close" | "share" }
  | { kind: "operator"; symbol: string; typed: boolean }
  | { kind: "window"; name: "ma" | "sum"; periods: number; length: string | null }
  | { kind: "text"; text: string };

/**
 * "A menos B dividido por C", said with no comma and no parentheses, divides B only, as written; said aloud it often
 * means the whole difference over C. That other reading, to offer beside the one drawn. Null when the words leave no doubt.
 */
function groupedReading(expr: string, raw: string): FormulaNode | null {
  if (/[()*/]/.test(raw) || /,/.test(raw)) return null;
  const parsed = parseFormula(expr);
  if (!parsed.ok) return null;
  const { node } = parsed;
  if (node.type !== "binary" || (node.op !== "+" && node.op !== "-")) return null;
  const right = node.right;
  if (right.type !== "binary" || (right.op !== "*" && right.op !== "/")) return null;
  return { type: "binary", op: right.op, left: { type: "binary", op: node.op, left: node.left, right: right.left }, right: right.right };
}

/**
 * Reads arithmetic over series out of a message: "(exportaciones − importaciones) / PIB",
 * "reservas menos pasivos menos base", "promedio móvil de 12 meses de la recaudación",
 * "gasto en intereses como porcentaje de la recaudación". Each operand has to name one
 * series; with a model's answers, one operand the words do not resolve takes the series
 * the model is surest of. Null when the message is not an account, so every other reading
 * of the guide stays as it was. Two series joined by one word ("X menos Y") are left to
 * the reading that was already there.
 */
function readFormula(raw: string, index: SeriesIndex, hint: Hint | null, stacked = false): SeriesRef | null {
  const known = (id: string) => index.has(id);
  // The message with its parentheses, commas and signs, which the guide's own reading of words drops.
  const kept = raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[¿?¡!"“”:;=]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  let work = ` ${numberWords(kept)} `;
  // A window keeps its length as it was said ("12 meses", "1 ano"): how many periods that is depends on the calendar the
  // account is computed on, which is known once every series in it is. A length with no unit is a count of periods.
  type Window = { name: "ma" | "sum"; periods: number; length: string | null };
  let whole: Window | null = null;
  const windows: Window[] = [];
  // With several operations stacked, the window is one of them and is written with the rest: only the arithmetic is read here.
  for (const { pattern, name } of stacked ? [] : FORMULA_WINDOWS) {
    const match = pattern.exec(work);
    if (!match) continue;
    const periods = Number(match[1]);
    const length = new RegExp(`\\d{1,3}[\\s-]*(?:${PERIOD_WORDS})(?![a-z0-9])`).exec(match[0])?.[0] ?? null;
    if (!Number.isInteger(periods) || (periods < 2 && length == null)) continue;
    // "M2 privado, variación interanual del promedio móvil de 30 días" is the title of a published series, not a window to compute.
    const phrase = normalizeText(match[0]);
    const titled = (hit: TopicHit) => (hit.topic.refs ?? []).some((item) => "id" in item && normalizeText(index.get(item.id)?.title ?? "").includes(phrase));
    if (findNames(normalizeText(raw), index).hits.some(titled)) continue;
    // Followed by "de": it reads the series that comes next. Otherwise it reads the whole account.
    if (match[2]) {
      windows.push({ name, periods, length });
      work = `${work.slice(0, match.index)} \u0001${windows.length - 1}\u0001 ${work.slice(match.index + match[0].length)}`;
    } else {
      whole = { name, periods, length };
      work = `${work.slice(0, match.index)} ${work.slice(match.index + match[0].length)}`;
    }
    break;
  }
  const listed = FORMULA_SUM_LIST.exec(work);
  if (listed) {
    work = `${work.slice(0, listed.index)} ${work.slice(listed.index + listed[0].length)}`.replace(/\s*,\s*|\s+(?:y|e|and)\s+/g, " + ");
  }
  let words = 0;
  for (const [pattern, symbol] of FORMULA_WORDS) {
    work = work.replace(pattern, () => {
      words += 1;
      return ` \u0003${symbol.trim()}\u0003 `;
    });
  }
  if (listed) words += 2;
  const shareSaid = FORMULA_SHARE.exec(work);
  // "Deuda bruta como porcentaje del PIB" is the title of a published series: the share is already taken, not an account to compute.
  const sharePhrase = shareSaid ? normalizeText(shareSaid[0]) : "";
  const shareAt = sharePhrase === "" ? -1 : normalizeText(raw).indexOf(sharePhrase);
  // The name has to start before the share words and run across them: "exportaciones como porcentaje del PIB" names two series.
  const shareTitled =
    shareAt >= 0 &&
    findNames(normalizeText(raw), index).hits.some(
      // "Public debt as a percentage of GDP" says the same figure in loose words: it is still the published one.
      (hit) => hit.index < shareAt && hit.end > shareAt && (hit.loose === true || (hit.topic.refs ?? []).some((item) => "id" in item && normalizeText(index.get(item.id)?.title ?? "").includes(sharePhrase))),
    );
  const share = shareTitled ? null : shareSaid;
  if (share) work = `${work.slice(0, share.index)} \u0002 ${work.slice(share.index + share[0].length)}`;

  const tokens: FormulaToken[] = [];
  let pending = "";
  const flush = () => {
    const segment = pending.trim();
    pending = "";
    if (segment) tokens.push({ kind: "text", text: segment });
  };
  for (let at = 0; at < work.length; at += 1) {
    const char = work[at] ?? "";
    const before = work[at - 1] ?? " ";
    const after = work[at + 1] ?? " ";
    if (char === "\u0001") {
      const close = work.indexOf("\u0001", at + 1);
      const window = windows[Number(work.slice(at + 1, close))];
      flush();
      if (window) tokens.push({ kind: "window", ...window });
      at = close;
    } else if (char === "\u0003") {
      flush();
      tokens.push({ kind: "operator", symbol: work[at + 1] ?? "+", typed: false });
      at += 2;
    } else if (char === "\u0002") {
      flush();
      tokens.push({ kind: "share" });
    } else if (char === "(" || char === ")") {
      flush();
      tokens.push({ kind: char === "(" ? "open" : "close" });
    } else if (char === "*" || char === "^" || char === "+" || char === "×" || char === "÷" || char === "−") {
      flush();
      tokens.push({ kind: "operator", symbol: char === "×" ? "*" : char === "÷" ? "/" : char === "−" ? "-" : char, typed: true });
    } else if (char === "/" && !(/\d/.test(before) && /\d/.test(after))) {
      // "13/12/2023" is a date. Anywhere else a slash divides.
      flush();
      tokens.push({ kind: "operator", symbol: "/", typed: true });
    } else if ((char === "-" || char === "–") && /[\s)]/.test(before) && /[\s(]/.test(after)) {
      // A hyphen with room on both sides subtracts. "Pre-cepo" and "2020-2024" stay words.
      flush();
      tokens.push({ kind: "operator", symbol: "-", typed: true });
    } else pending += char;
  }
  flush();

  const typed = tokens.some((token) => token.kind === "operator" && token.typed);
  const grouped = tokens.some((token) => token.kind === "open");
  const operators = tokens.filter((token) => token.kind === "operator").length;
  if (operators === 0 && windows.length === 0 && !whole && !share) return null;

  const unresolved: string[] = [];
  let constants = 0;
  const operand = (segment: string): string | null | undefined => {
    if (/^\d+(?:[.,]\d+)?$/.test(segment)) {
      constants += 1;
      return segment.replace(",", ".");
    }
    // "* 100 en barras": a number and then words that name no series is the number.
    const leading = /^(\d+(?:[.,]\d+)?)\s+\D/.exec(segment);
    if (leading?.[1] && findNames(normalizeText(segment.slice(leading[1].length)), index).hits.every((hit) => (hit.topic.refs ?? []).length === 0)) {
      constants += 1;
      return leading[1].replace(",", ".");
    }
    const hits = findNames(normalizeText(segment), index).hits.filter((hit) => (hit.topic.refs ?? []).length > 0 && (hit.topic.refs ?? []).every((item) => seriesRefIds(item).every(known)));
    if (hits.length > 1) return null;
    const refs = hits[0]?.topic.refs ?? [];
    if (refs.length > 1) return null;
    const ref = refs[0];
    if (!ref) return undefined;
    if ("id" in ref) return `[${ref.id}]`;
    if ("expr" in ref) return `(${ref.expr})`;
    return `([${ref.a}] ${{ ratio: "/", diff: "-", sum: "+", product: "*" }[ref.op]} [${ref.b}])`;
  };
  /** The windows written so far. Each one is a mark in the account until its calendar is known. */
  const said: Window[] = [];
  /** Writes one side of the account. Null when the words are not an account after all. */
  const write = (side: FormulaToken[]): string | null => {
    let out = "";
    let wantsOperand = true;
    let depth = 0;
    const open: Array<{ depth: number; slot: number }> = [];
    const closeWindows = () => {
      while (open.length > 0 && (open[open.length - 1]?.depth ?? -1) === depth) out += `, \u0005${open.pop()?.slot}\u0005)`;
    };
    for (let position = 0; position < side.length; position += 1) {
      const token = side[position] as FormulaToken;
      const next = side[position + 1];
      if (token.kind === "text") {
        const found = operand(token.text);
        if (found === null) return null;
        if (!wantsOperand) {
          // Words after a closed group ("... en un gráfico") are not part of the account, unless they name a series.
          if (found !== undefined) return null;
          continue;
        }
        if (found === undefined) {
          // "Calculame (a − b) / c": the words before the group ask, they are not an operand.
          if (next?.kind === "open" || next?.kind === "window") continue;
          if (namingWordCount(normalizeText(token.text)) === 0) return null;
          unresolved.push(token.text);
          out += "\u0004";
        } else out += found;
        wantsOperand = false;
        closeWindows();
      } else if (token.kind === "open") {
        if (!wantsOperand) return null;
        out += "(";
        depth += 1;
      } else if (token.kind === "close") {
        if (wantsOperand || depth === 0) return null;
        out += ")";
        depth -= 1;
        closeWindows();
      } else if (token.kind === "operator") {
        if (wantsOperand && token.symbol !== "-") return null;
        out += ` ${token.symbol} `;
        wantsOperand = true;
      } else if (token.kind === "window") {
        if (!wantsOperand) return null;
        out += `${token.name}(`;
        said.push(token);
        open.push({ depth, slot: said.length - 1 });
      } else return null;
    }
    return wantsOperand || depth !== 0 || open.length > 0 ? null : out;
  };
  const cut = tokens.findIndex((token) => token.kind === "share");
  let written: string | null;
  if (cut >= 0) {
    const part = write(tokens.slice(0, cut));
    const total = write(tokens.slice(cut + 1));
    written = part && total ? `(${part}) / (${total}) * 100` : null;
  } else written = write(tokens);
  if (!written) return null;
  if (whole) {
    said.push(whole);
    written = `${whole.name}(${written}, \u0005${said.length - 1}\u0005)`;
  }

  if (unresolved.length > 0) {
    // One operand the words do not name can take the model's surest series, and only in an account written with symbols or functions.
    const strong = typed || grouped || windows.length > 0 || whole != null || share != null;
    const used = new Set([...written.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1]));
    const spare = (hint?.candidates ?? []).find((candidate) => candidate.p >= HINT_FLOOR.series.each && !used.has(candidate.id) && known(candidate.id));
    if (unresolved.length > 1 || !strong || !spare) return null;
    written = written.replace("\u0004", `[${spare.id}]`);
  }
  // Written with words alone, a term the model all but rules out was misread: "PBI" as the one in constant pesos when the
  // account is in dollars, "créditos" as the loans in "débitos y créditos". The series the model is firm about take its place.
  if (!typed && !grouped && hint?.account) {
    const ids = [...written.matchAll(/\[([^\]]+)\]/g)].map((match) => match[1] ?? "");
    const doubted = ids.filter((id) => (hint.sureness[id] ?? 1) < HINT_FLOOR.doubt);
    const firm = hint.candidates.filter((candidate) => candidate.p >= HINT_FLOOR.firm && !ids.includes(candidate.id) && known(candidate.id)).map((candidate) => candidate.id);
    if (doubted.length > 0 && firm.length > 0) {
      // A sum does not care for the order of its terms. Any other account only changes a term for the one that stands in its place.
      if (/^\[[^\]]+\](?: \+ \[[^\]]+\])+$/.test(written)) written = [...ids.filter((id) => !doubted.includes(id)), ...firm].slice(0, MAX_FORMULA_SERIES).map((id) => `[${id}]`).join(" + ");
      else if (firm.length === doubted.length) doubted.forEach((id, position) => (written = (written as string).replace(`[${id}]`, `[${firm[position]}]`)));
    }
  }
  // "Private wages - public wages" with both names read as the one wage index: a series against itself is a misreading, not an account.
  if (/^\[([^\]]+)\] [-+*/] \[\1\]$/.test(written)) return null;
  // "Media móvil de un año" is 12 months of a monthly series and 252 sessions of a daily one: the account is computed on
  // the calendar of its least frequent series, and the window is counted in it.
  const calendar = coarsest([...written.matchAll(/\[([^\]]+)\]/g)].map((match) => index.get(match[1] ?? "")?.frequency ?? "D"));
  let short = false;
  written = written.replace(/\u0005(\d+)\u0005/g, (_all, slot: string) => {
    const window = said[Number(slot)];
    const periods = window?.length ? (periodsIn(window.length, calendar, true) ?? window.periods) : (window?.periods ?? 0);
    if (periods < 2) short = true;
    return String(Math.min(400, periods));
  });
  if (short) return null;
  const parsed = parseFormula(written);
  if (!parsed.ok) return null;
  const { node } = parsed;
  if (node.type === "series") return null;
  if (node.type === "binary" && node.left.type === "series" && node.right.type === "series" && node.op !== "^") {
    // Two series and one operator is the combination the panel already had. Written with words, the older reading takes it.
    // With the model reading an account too, the words are taken at their word: "X dividida por Y" is the division.
    if (!typed && !hint?.account) return null;
    return { op: ({ "+": "sum", "-": "diff", "*": "product", "/": "ratio" } as const)[node.op], a: node.left.id, b: node.right.id };
  }
  // Words alone make an account only with three operands or more: "más" and "sobre" are also plain words.
  if (!typed && !grouped && windows.length === 0 && !whole && !share && constants === 0 && words < 2 && !hint?.account) return null;
  return { expr: parsed.text };
}

/** An exchange rate: what "en dólares al blue" converts with. */
const isFxRate = (meta: SeriesMeta | undefined) => /ars por usd|pesos por dolar/.test(normalizeText(meta?.unit ?? ""));

/**
 * The account the model read in a request, built with the series the request
 * resolved to. The model says which arithmetic it is and writes none of it.
 * Null when the series do not fit the account (a share needs two series, a
 * conversion needs one in pesos): then they are drawn as they are.
 */
function accountFrom(kind: Exclude<AccountKind, "none">, ids: string[], index: SeriesIndex, raw: string): SeriesRef[] | null {
  const meta = (id: string) => index.get(id);
  const title = (id: string) => meta(id)?.title ?? id;
  const peso = (id: string) => countsPesos(meta(id));
  const [first, second] = ids;
  if (!first) return null;
  if (kind === "real") {
    if (!index.has(SERIES.cpi)) return null;
    const prices = meta(SERIES.cpi)?.group;
    // "Descontando la inflación" names what to deflate with. It is not a series to draw.
    const named = ids.filter((id) => meta(id)?.group !== prices);
    // What is counted in pesos of each moment, or is an index of it (a wage index), loses value with prices. A rate or a dollar figure does not.
    const nominal = (id: string) => {
      const item = meta(id);
      return item != null && !isRate(item) && !/usd|dolar|dollar/.test(normalizeText(item.unit)) && !/constantes|reales?|de \d{4}/.test(normalizeText(`${item.unit} ${item.title}`));
    };
    if (!named.some(nominal)) return null;
    return named.map((id) => (nominal(id) ? { op: "ratio" as const, a: id, b: SERIES.cpi, label: `${title(id)} / IPC` } : { id }));
  }
  if (kind === "dollars") {
    const rate = ids.find((id) => isFxRate(meta(id))) ?? SERIES.wholesale;
    const converted = ids.filter((id) => !isFxRate(meta(id)));
    if (!index.has(rate) || !converted.some(peso)) return null;
    return converted.map((id) => (peso(id) ? { op: "ratio" as const, a: id, b: rate, label: `${title(id)} en dólares (${title(rate)})` } : { id }));
  }
  if (kind === "average") {
    const periods = new RegExp(`(\\d{1,3})[\\s-]*(?:${PERIOD_WORDS})(?![a-z0-9])`).exec(numberWords(normalizeText(raw)));
    const count = Number(periods?.[1]);
    if (ids.length !== 1 || !Number.isInteger(count) || count < 2 || count > 400) return null;
    return [{ expr: `ma([${first}], ${count})` }];
  }
  if (kind === "sum") {
    if (ids.length < 2 || ids.length > MAX_FORMULA_SERIES) return null;
    // Only what is counted in one unit adds up.
    if (new Set(ids.map((id) => normalizeText(meta(id)?.unit ?? ""))).size > 1) return null;
    return second && ids.length === 2 ? [{ op: "sum", a: first, b: second }] : [{ expr: ids.map((id) => `[${id}]`).join(" + ") }];
  }
  if (ids.length !== 2 || !second) return null;
  if (kind === "share") {
    // The whole is the one that says "total", or the larger of the two.
    const last = (id: string) => {
      const column = index.column(id);
      return column ? Math.abs(column.values[column.values.length - 1] ?? 0) : 0;
    };
    const totals = ids.filter((id) => /(?:^| )total(?:es)?(?: |$)/.test(normalizeText(title(id))));
    // "Préstamos sobre depósitos, en porcentaje" says which goes underneath: the one named after "sobre".
    const ordered = /\s(?:sobre|over|dividid[oa]s?|divided by|respecto (?:a|de)|relative to)\s/.test(normalizeText(raw));
    const total = ordered ? second : totals.length === 1 && totals[0] ? totals[0] : last(first) >= last(second) ? first : second;
    const part = total === first ? second : first;
    return [{ expr: `[${part}] / [${total}] * 100`, label: `${title(part)} como % de ${title(total)}` }];
  }
  // "Restale las importaciones a las exportaciones", "subtract imports from exports": the one named second is what is taken from.
  const takenFrom =
    kind === "difference" &&
    /(?:^|\s)(?:rest|descont|sac|quit)\w*\s.+\s(?:a|al|de|del)\s.+|(?:^|\s)subtract\w*\s.+\sfrom\s.+|(?:^|\s)take\s.+\s(?:from|off)\s.+/.test(normalizeText(raw));
  if (takenFrom) return [{ op: "diff", a: second, b: first }];
  return [{ op: kind === "difference" ? "diff" : kind === "ratio" ? "ratio" : "product", a: first, b: second }];
}

/** A series reference as formula text, to build an account on what an earlier request drew. */
function refFormula(ref: SeriesRef): string {
  if ("id" in ref) return `[${ref.id}]`;
  if ("expr" in ref) return `(${ref.expr})`;
  const sign = ref.op === "ratio" ? "/" : ref.op === "diff" ? "-" : ref.op === "sum" ? "+" : "*";
  return `([${ref.a}] ${sign} [${ref.b}])`;
}

/**
 * A statistic over what a request resolved to: published series or accounts
 * built from them. Each statistic is written with the functions of
 * `formula.ts` around the series as they are, so "la volatilidad de la brecha"
 * and "la correlación móvil entre el salario real y el empleo" need no rule of
 * their own. "two" when it takes two series and the request gave one. Null
 * when the series do not fit, and the request is then read as it was before.
 */
function statisticPlan(
  kind: Exclude<StatisticKind, "none">,
  refs: SeriesRef[],
  context: AssistantContext,
  text: string,
  look: { transform: Transform | null; span: WidgetSpan | null },
): { drafts: WidgetDraft[]; line: string } | "two" | null {
  const { index, locale } = context;
  const t = T[locale];
  const [first, second] = refs;
  if (!first) return null;
  const title = (ref: SeriesRef) => refTitle(index, ref);
  const rate = (ref: SeriesRef) => /porcentaje|percent|%|puntos|tasa/.test(normalizeText(refUnit(index, ref)));
  const frequency = coarsest(refs.map((ref) => refFrequency(index, ref)));
  const unit = PERIOD_NAMES[locale][frequency];
  const window = (fallback: Record<Frequency, number>) => Math.min(400, Math.max(3, periodsIn(text, frequency, true) ?? fallback[frequency]));
  // What moves in a series: the change of a level, and the change in points of what is already a rate.
  const moves = (ref: SeriesRef) => (rate(ref) ? `diff(${refFormula(ref)})` : frequency === "D" ? `pct(${refFormula(ref)})` : `yoy(${refFormula(ref)})`);
  const made = (expr: string, label: string): SeriesRef | null => {
    const parsed = parseFormula(expr);
    return parsed.ok ? { expr: parsed.text, label } : null;
  };
  const span = look.span ? { span: look.span } : {};
  const chart = (series: Array<SeriesRef | null>): { drafts: WidgetDraft[]; line: string } | null => {
    const kept = series.filter((item): item is SeriesRef => item != null);
    if (kept.length === 0 || kept.length !== series.length) return null;
    return { drafts: [{ kind: "chart", series: kept, mark: "line", ...span }], line: t.statistic(kept.map(title).join("; ")) };
  };

  if (kind === "volatility") {
    const periods = window(DEFAULT_WINDOW);
    // A rate moves in points, and so does a balance that crosses zero: a percent change of either means nothing.
    const plain = (ref: SeriesRef) => rate(ref) || !positive(index, ref);
    return chart(refs.slice(0, 4).map((ref) => made(`std(${plain(ref) ? `diff(${refFormula(ref)})` : `pct(${refFormula(ref)})`}, ${periods})`, t.statisticLabels.volatility(title(ref), periods, unit, plain(ref)))));
  }
  if (kind === "zscore") {
    const periods = window(DEFAULT_NORMAL);
    return chart(refs.slice(0, 4).map((ref) => made(`zscore(${refFormula(ref)}, ${periods})`, t.statisticLabels.zscore(title(ref), periods, unit))));
  }
  if (kind === "detrended") {
    // A peso amount or a price grows by a rate, so its trend is a line in logarithms. A rate or a balance can cross zero and takes a plain line.
    return chart(
      refs.slice(0, 4).map((ref) => {
        const formula = refFormula(ref);
        const plain = rate(ref) || !positive(index, ref);
        return made(plain ? `${formula} - trend(${formula})` : `(${formula} / exp(trend(log(${formula}))) - 1) * 100`, t.statisticLabels.detrended(title(ref), plain));
      }),
    );
  }
  if (kind === "trend" || kind === "projection") {
    const drawn = refs.slice(0, 3);
    const calendar = coarsest(drawn.map((ref) => refFrequency(index, ref)));
    const asked = periodsIn(text, calendar);
    // A trend line is drawn a little past the last datum, so it reads as a line and not as one more series.
    const ahead = Math.min(MAX_PROJECTION, Math.max(1, asked ?? (kind === "projection" ? DEFAULT_AHEAD[calendar] : Math.max(1, Math.round(DEFAULT_AHEAD[calendar] / 4)))));
    return {
      drafts: [{ kind: "chart", series: drawn, mark: "line", projection: ahead, ...(look.transform ? { transform: look.transform } : {}), ...span }],
      line: t.projection(drawn.map(title).join(", "), ahead, PERIOD_NAMES[locale][calendar]),
    };
  }
  // The rest read one series against others.
  if (!second) return "two";
  if (kind === "moving-correlation" || kind === "beta") {
    const periods = window(DEFAULT_TOGETHER);
    const label = (kind === "beta" ? t.statisticLabels.beta : t.statisticLabels.correlation)(title(first), title(second), periods, unit);
    return chart([made(`${kind === "beta" ? "beta" : "corr"}(${moves(first)}, ${moves(second)}, ${periods})`, label)]);
  }
  if (kind === "residual") {
    const others = refs.slice(1, MAX_REGRESSORS + 1);
    return chart([made(`resid(${[first, ...others].map(moves).join(", ")})`, t.statisticLabels.residual(title(first), others.map(title).join(", ")))]);
  }
  const series = refs.slice(0, MAX_REGRESSORS + 1);
  return {
    drafts: [{ kind: "regression", series, ...(look.transform ? { transform: look.transform } : {}), ...span }],
    line: t.regression(title(first), series.slice(1).map(title).join(", "), look.transform != null && look.transform !== "yoy"),
  };
}

/** Whether every value a reference has is above zero, so its logarithm exists. */
function positive(index: SeriesIndex, ref: SeriesRef): boolean {
  const column = refColumn(index, ref);
  if (!column || column.values.length === 0) return false;
  for (let position = 0; position < column.values.length; position += 1) if (!((column.values[position] ?? 0) > 0)) return false;
  return true;
}

/**
 * The account a reader typed, as a series reference: for the widget builder,
 * where there is no chat. Null when the text is not arithmetic over series the
 * panel has.
 */
export function formulaFromText(text: string, index: SeriesIndex): SeriesRef | null {
  if (text.trim().length === 0 || text.length > MAX_GUIDE_CHARS) return null;
  // A formula in the panel's own notation is taken as written. Arithmetic over names is read as before.
  const written = writtenFormula(text, index);
  if (written && "charts" in written) return written.charts.length === 1 && written.charts[0]?.length === 1 ? (written.charts[0][0] ?? null) : null;
  return readFormula(text, index, null);
}

// ── A formula written out ───────────────────────────────────────────────────

const FORMULA_NAME_LIST = Object.keys(FORMULA_FUNCTIONS);
/** A function of the notation followed by its parenthesis: the sign that a message is a formula and not a sentence. */
const FORMULA_CALL = new RegExp(`(?:^|[^a-z0-9_.])(?:${FORMULA_NAME_LIST.join("|")})\\s*\\(`, "i");
/** The words a reader may put in front of a formula: a greeting, a verb, "la fórmula", an equals sign. */
const FORMULA_LEAD = new RegExp(
  "^\\s*(?:(?:che|dale|bueno|ok|hola|por favor|porfa|please)[\\s,]+)*" +
    "(?:(?:graficame|grafica|graficar|dibujame|dibuja|dibujar|calculame|calcula|calcular|mostrame|mostra|mostrar|agregame|agrega|agregar|poneme|pone|poner|quiero ver|quiero|plot|chart|draw|show me|show|add|compute|calculate)\\s+)?" +
    "(?:(?:la|el|una|un|esta|este|the|this|an|a)\\s+)?" +
    "(?:(?:formula|cuenta|expresion|expression|calculo)\\s*:?\\s*)?" +
    "(?:=\\s*)?",
  "i",
);
/** A name the reader gives the result: `… como "Brecha suavizada"`. */
const FORMULA_LABEL = /^(?:como|as|llamad[oa]|titulad[oa]|con (?:el )?(?:nombre|titulo)|named|titled)\s*:?\s*["“«]([^"”»]{1,80})["”»]/i;
const FORMULA_FILLER = /^(?:el|la|los|las|del|de|al|a|the|of)$/;

/** Whether a text has the signs of a formula: a series in brackets, or a function of the notation with its parenthesis. */
const looksWritten = (text: string): boolean => /\[[^\]]+\]/.test(text) || FORMULA_CALL.test(text.normalize("NFD").replace(/[\u0300-\u036f]/g, ""));

/** What a written formula came to: the series it draws, a name the panel does not have, or why it cannot be read. */
type WrittenFormula =
  | { refs: SeriesRef[]; tail?: string }
  | { unknown: string }
  | { broken: string }
  /** Inside a parenthesis, a value follows a value: a comma or a sign is missing before this. */
  | { gap: string }
  /** Words after a formula, where another formula follows. */
  | { extra: string };

/** The one series a name inside a formula means: an id as it is, or a name the guide knows that means exactly one series. */
function seriesNamed(segment: string, index: SeriesIndex): string | null {
  const name = segment.trim();
  if (index.has(name)) return name;
  // An id typed in another case is still that id.
  if (/^[a-z0-9][a-z0-9._-]*$/i.test(name) && /[._]/.test(name)) {
    const same = index.list().find((meta) => meta.id.toLowerCase() === name.toLowerCase() && index.has(meta.id));
    if (same) return same.id;
  }
  const text = normalizeText(name);
  if (text.length === 0) return null;
  const hits = findNames(text, index).hits.filter((hit) => (hit.topic.refs ?? []).length > 0);
  if (hits.length !== 1) return null;
  const [hit] = hits;
  const [only, ...others] = hit?.topic.refs ?? [];
  if (!hit || !only || others.length > 0 || !("id" in only) || !index.has(only.id)) return null;
  // The name has to be all there is: "blue de marzo" is not the blue.
  const rest = `${text.slice(0, hit.index)} ${text.slice(hit.end)}`.split(/\s+/).filter(Boolean);
  return rest.every((word) => FORMULA_FILLER.test(word)) ? only.id : null;
}

/**
 * One formula, with each name in it replaced by the id of its series. Where a value follows a value with no sign between
 * them, the formula has ended: outside every parenthesis what follows is the `tail` (words after the formula), and inside
 * one it is a `gap` (a comma or a sign is missing).
 */
function writeOne(body: string, index: SeriesIndex): { expr: string; tail?: string } | { unknown: string } | { broken: string } | { gap: string } {
  let out = "";
  // What came last: a value (a series, a number, a closed parenthesis) or something a value may follow.
  let afterValue = false;
  let depth = 0;
  /** What to return when a value starts at `from` right after another value. */
  const second = (from: number) => (depth === 0 ? { expr: out.trim(), tail: body.slice(from).trim() } : { gap: body.slice(from).trim().slice(0, 40) });
  let at = 0;
  while (at < body.length) {
    const char = body[at] ?? "";
    if (/\s/.test(char)) {
      out += char;
      at += 1;
    } else if (char === "[") {
      if (afterValue) return second(at);
      const close = body.indexOf("]", at);
      if (close < 0) return { broken: "a series is not closed with ]" };
      const inside = body.slice(at + 1, close);
      const id = seriesNamed(inside, index);
      if (!id) return { unknown: inside.trim() };
      out += `[${id}]`;
      afterValue = true;
      at = close + 1;
    } else if ("+*/^,(".includes(char) || char === "×" || char === "÷" || char === "·") {
      if (char === "(") depth += 1;
      out += char;
      afterValue = false;
      at += 1;
    } else if (char === ")") {
      depth = Math.max(0, depth - 1);
      out += char;
      afterValue = true;
      at += 1;
    } else if (char === "-" || char === "−" || char === "–") {
      out += "-";
      afterValue = false;
      at += 1;
    } else {
      // A run of words or digits, up to the next sign. A hyphen between two letters stays in it: ids have them.
      let end = at;
      while (end < body.length) {
        const here = body[end] ?? "";
        if ("+*/^,()[]×÷·−–".includes(here)) break;
        if (here === "-" && !(/[a-z0-9]/i.test(body[end - 1] ?? "") && /[a-z0-9]/i.test(body[end + 1] ?? ""))) break;
        end += 1;
      }
      const run = body.slice(at, end).trim();
      const next = body.slice(end).trimStart()[0];
      if (afterValue) return second(at);
      // A number ends where its digits do: "1 como …" is the number and then words.
      const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?(?![a-z0-9_.])/i.exec(body.slice(at, end));
      if (next === "(" && FORMULA_NAME_LIST.includes(run.toLowerCase())) {
        out += run.toLowerCase();
        at = end;
      } else if (number) {
        out += number[0];
        afterValue = true;
        at += number[0].length;
      } else {
        // Words: the name of a series. "blue-oficial" is two names and a minus when it is not an id.
        const named = (text: string): string[] | null => {
          const whole = seriesNamed(text, index);
          if (whole) return [whole];
          if (!text.includes("-")) return null;
          const ids = text.split("-").map((piece) => seriesNamed(piece, index));
          return ids.every((id) => id != null) ? (ids as string[]) : null;
        };
        // The name is the longest run of whole words that means a series. What is left after it follows the formula.
        const stops = [...body.slice(at, end).matchAll(/\s+(?=\S)/g)].map((match) => at + (match.index ?? 0)).filter((stop) => stop > at);
        let found: string[] | null = null;
        let until = end;
        for (const stop of [end, ...stops.reverse()]) {
          found = named(body.slice(at, stop));
          if (found) {
            until = stop;
            break;
          }
        }
        if (!found) return { unknown: run };
        out += found.map((id) => `[${id}]`).join(" - ");
        afterValue = true;
        at = until;
      }
    }
  }
  return { expr: out.trim() };
}

/** The places where a text breaks into formulas: outside every parenthesis and bracket. */
function splitOutside(text: string, breaker: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at] ?? "";
    if (char === "(" || char === "[") depth += 1;
    else if (char === ")" || char === "]") depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      const match = breaker.exec(text.slice(at));
      if (match && match.index === 0) {
        parts.push(text.slice(from, at));
        at += match[0].length - 1;
        from = at + 1;
      }
    }
  }
  parts.push(text.slice(from));
  return parts.map((part) => part.trim()).filter(Boolean);
}

/**
 * A message that is a formula in the panel's own notation, taken as written: `ma([ad.dolar.blue], 30) / [bcra.monetarias.5]`.
 * A series goes in brackets, by id or by a name that means one series; a name the guide knows may also go bare. Nothing is
 * interpreted: the functions, the order and the numbers are the reader's. Several formulas separated by "y" or a comma share
 * one chart, and a semicolon or a new line starts another. Null when the message is not a formula, so every other reading stays.
 */
function writtenFormula(raw: string, index: SeriesIndex): { charts: SeriesRef[][]; tail?: string } | Exclude<WrittenFormula, { refs: SeriesRef[] }> | null {
  if (raw.trim().length === 0 || raw.length > MAX_GUIDE_CHARS) return null;
  // Accents go and case stays: ids are written in both cases. What is between quotes is a label and keeps its accents.
  const unaccented = raw.trim().replace(/(["“«][^"”»]*["”»])|([^"“«]+)/g, (_all, quoted: string | undefined, other: string | undefined) =>
    quoted != null ? quoted : (other ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, ""),
  );
  const body = unaccented.replace(FORMULA_LEAD, "").replace(/[\s.!?]+$/, "");
  if (!/\[[^\]]+\]/.test(body) && !FORMULA_CALL.test(body)) return null;
  const isFormula = (text: string) => /\[[^\]]+\]/.test(text) || FORMULA_CALL.test(text);
  const one = (text: string): WrittenFormula => {
    const written = writeOne(text, index);
    if (!("expr" in written)) return written;
    // What follows the formula: the name the reader gives it, and then anything else.
    const named = written.tail ? FORMULA_LABEL.exec(written.tail) : null;
    const label = named?.[1]?.trim();
    const tail = (named ? (written.tail ?? "").slice(named[0].length) : (written.tail ?? "")).trim();
    const parsed = parseFormula(written.expr);
    if (!parsed.ok) return { broken: parsed.error };
    const missing = parsed.ids.find((id) => !index.has(id));
    if (missing) return { unknown: missing };
    if (parsed.node.type === "series") return { refs: [{ id: parsed.node.id }], ...(tail ? { tail } : {}) };
    const ref: SeriesRef = { expr: formatFormula(parsed.node), ...(label ? { label } : {}) };
    const column = refColumn(index, ref);
    if (!column || !Array.from(column.values).some((item) => Number.isFinite(item))) return { broken: "empty" };
    return { refs: [ref], ...(tail ? { tail } : {}) };
  };
  // Read whole, a text is one formula only when nothing that follows it is another formula.
  const alone = (read: WrittenFormula): read is { refs: SeriesRef[]; tail?: string } => "refs" in read && !(read.tail && isFormula(read.tail));
  const charts: SeriesRef[][] = [];
  let tail: string | undefined;
  const pieces = splitOutside(body, /^(?:\s*;\s*|\s*\n\s*)/);
  for (let position = 0; position < pieces.length; position += 1) {
    const piece = pieces[position] ?? "";
    const last = position === pieces.length - 1;
    const whole = one(piece);
    if (alone(whole) && (last || !whole.tail)) {
      charts.push(whole.refs);
      tail = whole.tail;
      continue;
    }
    // Not one formula: several that share a chart, or a mistake to report as it was found in the whole.
    const several = splitOutside(piece, /^(?:\s*,\s*|\s+(?:y|e|and)\s+)/i);
    const failure: WrittenFormula = "refs" in whole ? { extra: whole.tail ?? "" } : whole;
    if (several.length < 2) return failure;
    const refs: SeriesRef[] = [];
    for (let at = 0; at < several.length; at += 1) {
      const read = one(several[at] ?? "");
      const final = last && at === several.length - 1;
      if (!alone(read) || (read.tail && !final)) return several.every(isFormula) ? ("refs" in read ? { extra: read.tail ?? "" } : read) : failure;
      refs.push(...read.refs);
      if (final) tail = read.tail;
    }
    charts.push(refs);
  }
  return charts.length === 0 ? null : { charts, ...(tail ? { tail } : {}) };
}

/** The reply to a message that is a written formula. Null when it is not one. No model is asked: there is nothing to decide. */
/** "La curva AL30/GD30" names the two bonds of one curve: the slash is not a quotient there. */
function curvePair(text: string): string {
  return text.replace(/(?<![a-z0-9])(curva|curve)( (?:del? |of the )?)(al30|gd30)\/(al30|gd30)(?![a-z0-9])/gi, "$1$2$3 y $4");
}

function writtenReply(context: AssistantContext, message: string): AssistantReply | null {
  if (curvePair(message) !== message) return null;
  const written = writtenFormula(message, context.index);
  if (!written) return null;
  const t = T[context.locale];
  const reply: AssistantReply = { text: "", actions: [], citations: [], understood: true, suggestions: [], read: "words" };
  if ("unknown" in written) return { ...reply, understood: false, text: t.formulaUnknown(written.unknown), suggestions: [...t.formulaExamples] };
  if ("broken" in written) return { ...reply, understood: false, text: t.formulaBroken(written.broken === "empty" ? null : written.broken), suggestions: [...t.formulaExamples] };
  if ("gap" in written) return { ...reply, understood: false, text: t.formulaGap(written.gap), suggestions: [...t.formulaExamples] };
  if ("extra" in written) return { ...reply, understood: false, text: t.formulaExtra(written.extra), suggestions: [...t.formulaExamples] };
  const lines: string[] = [];
  // "… en barras": how to draw it, said right after the formula.
  const marked = /^(?:(?:en|con|como|in|as|a)\s+)?(?:(?:un\s+)?(?:grafico|chart)\s+(?:de\s+)?)?(barras?|columnas?|bars?|areas?|lineas?|lines?|apilad[oa]s?|stacked)$/i.exec(written.tail ?? "")?.[1]?.toLowerCase();
  const mark: Mark | null = !marked ? null : /^(?:apilad|stack)/.test(marked) ? "stack" : /^(?:barra|columna|bar)/.test(marked) ? "bars" : /^area/.test(marked) ? "area" : "line";
  for (const series of written.charts) {
    reply.actions.push({ type: "addWidget", widget: { kind: "chart", series, ...(mark ? { mark } : {}) } });
    lines.push(t.formulaDrawn(series.map((item) => ("expr" in item ? item.expr : refTitle(context.index, item))).join("; ")));
  }
  const drawn = finish(reply, lines, context);
  if (!written.tail || mark) return drawn;
  // What follows the formula ("desde 2020", "y pasalo a barras") is a request of its own, read against the panel with the formula on it.
  const known = (id: string) => context.index.has(id);
  const rest = written.tail.replace(/^(?:(?:y|e|and|then|luego|despues)\s+|[,;:]\s*)+/i, "").trim();
  if (rest.length === 0) return drawn;
  const after = readMessage({ ...context, state: applyActions(context.state, drawn.actions, known), previous: written.charts.flat().slice(0, 2) }, rest);
  if (!after.understood) return { ...drawn, text: `${drawn.text}\n${t.formulaTail(rest)}` };
  return { ...drawn, actions: [...drawn.actions, ...after.actions], citations: [...drawn.citations, ...after.citations], text: `${drawn.text}\n${after.text}` };
}

function widgetTitle(index: SeriesIndex, widget: Pick<WidgetSpec, "title" | "series" | "kind">): string {
  if (widget.title) return widget.title;
  if (widget.series.length === 0) return widget.kind;
  return widget.series.map((item) => refTitle(index, item)).join(", ");
}

/** A widget as the reply names it: its title, the titles of its series, or the name of its kind. */
function widgetName(context: AssistantContext, widget: Pick<WidgetSpec, "title" | "series" | "kind" | "flow" | "group">): string {
  const t = T[context.locale];
  if (!widget.title && widget.series.length > 3) return t.nameShort(widgetTitle(context.index, { ...widget, series: widget.series.slice(0, 2) }), widget.series.length - 2);
  if (widget.title || widget.series.length > 0) return widgetTitle(context.index, widget);
  if (widget.kind === "sankey" && widget.flow) return `${t.kindNames.sankey} (${t.flows[widget.flow]})`;
  return t.kindNames[widget.kind];
}

/** A widget's name where a reply starts with it. The names of the kinds are written to go inside a sentence. */
function nameAtStart(context: AssistantContext, widget: Pick<WidgetSpec, "title" | "series" | "kind" | "flow" | "group">): string {
  const name = widgetName(context, widget);
  return `${name.charAt(0).toLocaleUpperCase(context.locale)}${name.slice(1)}`;
}

function isPesoUnit(unit: string): boolean {
  return /ars|pesos/i.test(unit) && !/usd|por/i.test(unit);
}

/**
 * What "en dólares" divides by an exchange rate: an amount in pesos, or an index made of pesos of each moment (the wage
 * index, the share indices). "Salarios en dólares" is the wage index over the dollar: an index still, with no base of its own.
 */
function countsPesos(meta: SeriesMeta | undefined): boolean {
  if (!meta) return false;
  if (isPesoUnit(meta.unit)) return true;
  if (!/^indice/.test(normalizeText(meta.unit))) return false;
  return meta.sourceId === PANEL_INDEX_SOURCE_ID || isRestrictedSeries(meta) || /^indice de salarios/.test(normalizeText(meta.title));
}

// ── The interpreter ────────────────────────────────────────────────────────

/** Verbs that open a new request, without accents. "mostrame" and "sacale" count too. */
const CLAUSE_VERBS =
  "(?:agrega|anadi|anade|mostra|muestra|pone|saca|quita|borra|elimina|compara|carga|junta|combina|mezcla|cambia|arma|vacia|limpia|reinicia|converti|cruza|calcula|grafica|dibuja|marca|deflacta|dividi|correlaciona|abri|segui|trae|deci|decime|proyecta|extrapola|regresa|explica|subi|baja|move|duplica|clona|achica|agranda|ensancha|titula|renombra)(?:me|le|lo|la|los|las)?|hace(?:lo|la|los|las)|restal[eoa]s?|multiplical[oa]s?|fijate|fijense" +
  "|make it|make the|title it|rename|duplicate|resize|widen|add|show|put|remove|delete|drop|compare|load|merge|combine|change|switch|clear|reset|cross|plot|chart|graph|display|compute|calculate|draw|mark|open|follow|tell me|give me|project|extrapolate|regress|correlate";
const CLAUSE_BREAK = new RegExp(
  `(?:\\s*[;,.?!]\\s+|\\s+)(?:(?:y|e|o|and|or|then|luego|despues|tambien|also|ademas|de paso|por ultimo|al final|aparte|encima|por otro lado|por otra parte|on the other hand),?\\s+)+(?=(?:${CLAUSE_VERBS})(?![a-z0-9]))|\\s*[;,.?!]\\s+(?=(?:${CLAUSE_VERBS})(?![a-z0-9]))` +
    // "Empleo cruzado con actividad, o el momento en que se abre el cepo y cómo afecta a la recaudación" is two requests.
    // "Mostrame el riesgo país y después qué le pasó cuando fueron las PASO": the series, and then a reading around a date.
    `|(?:\\s*[;,.?!]\\s+|\\s+)(?:(?:y|o|and|or|then|luego|despues)\\s+)+(?=(?:el momento en que|el dia en que|que (?:le |les )?paso (?:con|cuando|despues|luego|al|a la|en)|como (?:le |les )?fue (?:con|cuando|despues|luego)|como reaccion\\w+|the moment|the day|what happened|how (?:it|they) reacted|how did (?:it|they) react)(?![a-z0-9]))` +
    // "…y después de qué se compone la creación de pesos", "…por otro lado, de dónde sale la plata del Tesoro": a question about a route opens a request.
    `|(?:\\s*[;,.?!]\\s+|\\s+)(?:(?:y|o|and|or|then|luego|despues|tambien|also|ademas|aparte|por otro lado|por otra parte|on the other hand),?\\s+)+(?=(?:de que se compone|de donde (?:sale|salen|viene|vienen|saca|sacan)|a ?donde (?:va|van|fue|fueron)|en que se (?:gasta|va)|como se (?:compone|financia)|where (?:does|do|did) (?:the )?[a-z ]{2,30} (?:come from|go))(?![a-z0-9]))` +
    // "Show me the Brent price, then a table of the same plus WTI": a word that moves on, and then a widget named with its article.
    `|(?:\\s*[;,.]\\s+|\\s+)(?:(?:y|and)\\s+)?(?:then|luego|despues|aparte|ademas|por otro lado|por ultimo|also)\\s+(?=(?:una?|an?|el|la|the)\\s+(?:tablas?|tables?|graficos?|charts?|mapa de calor|heat ?map|sankey|diagrama|tarjeta|indicador|scatter|dispersion|matriz|regresion|regression)(?![a-z0-9]))`,
);
const MAX_CLAUSES = 6;

/**
 * Splits "show the last 5 years and remove the comparison" into its requests.
 * The break is a connector or a comma followed by a verb from the list, so
 * "salarios y precios" stays one request.
 */
const GREETING = /^(?:che|dale|bueno|ok|okay|hola|buenas|porfa|por favor|gracias|a ver|hey|hi|hello|please|thanks)[\s,.!]*$/;
/** Every comma, full stop or connector: a place where a new request might start. The words alone only break at the ones a verb follows. */
const STEP_START =
  /(?:\s*[;,.?!]\s+|\s+)(?:(?:y|e|o|and|or|then|luego|despues|tambien|also|ademas|de paso|por ultimo|al final|aparte|encima|por otro lado|por otra parte|on the other hand),?\s+)+|\s*[;,.?!]\s+(?:plus\s+(?=(?:an?|the)\s))?/g;
/** How sure the model has to be that a new request starts at a place for the message to be split there. */
const STEP_FLOOR = 0.55;

const plainText = (raw: string): string =>
  raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

interface StepCandidate {
  at: number;
  end: number;
  /** The fixed vocabulary breaks here: a verb of a request follows. */
  byWords: boolean;
}

function stepCandidates(text: string): StepCandidate[] {
  const out: StepCandidate[] = [];
  // What stands between quotes is a text to write as it is ("«salida del cepo, y suba»"), and holds no request.
  const quoted = [...text.matchAll(/"[^"]*"|“[^”]*”|«[^»]*»/g)].map((match) => [match.index, match.index + match[0].length] as const);
  for (const match of text.matchAll(STEP_START)) {
    const at = match.index ?? 0;
    const end = at + match[0].length;
    if (quoted.some(([from, to]) => at > from && at < to)) continue;
    if (text.slice(0, at).trim().length === 0 || text.slice(end).trim().length === 0) continue;
    const sticky = new RegExp(CLAUSE_BREAK.source, "y");
    sticky.lastIndex = at;
    out.push({ at, end, byWords: sticky.test(text) });
  }
  return out;
}

/** The message in the composed form, so that taking the accents off keeps every character in its place. */
function stepSource(message: string): { source: string; text: string } {
  const raw = message.trim().normalize("NFC");
  const text = plainText(raw);
  return { source: text.length === raw.length ? raw : text, text };
}

/**
 * The places in a message where a new request might start, with the words on
 * each side. The decision model is asked about each one (`shapeRequest`), and
 * its answers go to `messageSteps` in the same order.
 */
export function stepStarts(message: string): StepStart[] {
  const { source, text } = stepSource(message);
  const words = (part: string) => part.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  return stepCandidates(text)
    .slice(0, MAX_STEP_STARTS)
    .map((candidate) => ({
      before: words(source.slice(0, candidate.at)).slice(-6).join(" "),
      after: words(source.slice(candidate.at).replace(/^[\s;,.]+/, "")).slice(0, 9).join(" "),
    }));
}

/** "…de ese acumulado", "…of that average": what the request before this one drew, said with a demonstrative. */
const POINTS_AT = /(?<![a-z0-9])(?:de|del|of|contra|against) (?:ese|esa|este|esta|dich[oa]|that|this) [a-z]/;
/** "…de ella", "…between it and the official rate", "…entre sus variaciones": a pronoun for what was said before. */
const PRONOUN = /(?<![a-z0-9])(?:(?:de|contra|desde|from|of|against|above|below) (?:ella|ellas|ellos|it|them)|(?:entre|between) (?:it|ella|el|este|esta|sus|their|ambos|ambas|los dos|las dos|both|the two|them))(?![a-z0-9])/;
/**
 * Whether a part of a message starts as a request about the series said before it: "su variación interanual",
 * "cuánto cayó desde su máximo", "la volatilidad de esa variación", "lo mismo para M2". Without accents.
 */
const pointsAtBefore = (part: string): boolean =>
  /^(?:(?:y|e|and) )?(?:su|sus|its|their) /.test(part) ||
  /^(?:(?:y|e|and) )?(?:cuanto|cuanta|que tan|que tanto|how much|how far) .*(?<![a-z0-9])(?:su|sus|ese|esa|its|their|that)(?![a-z0-9])/.test(part) ||
  /^(?:(?:y|e|and) )?(?:lo mismo|the same|same) (?:pero )?(?:para|con|for|with) /.test(part) ||
  POINTS_AT.test(part) ||
  PRONOUN.test(part);

/** What a part of a message draws when it is read alone: lines that could share a chart with others, or anything else. */
export type PartKind = "lines" | "other";

/** Reads a part of a message alone, on an empty panel, to know whether it is a request by itself and of which kind. */
function drawsAlone(context: AssistantContext, part: string): PartKind | null {
  const { carried: _carried, fresh: _fresh, ...rest } = context;
  let reply: AssistantReply;
  try {
    reply = assistOne({ ...rest, state: { ...context.state, widgets: [] } }, part);
  } catch {
    return null;
  }
  const drafts = reply.actions.flatMap((action): WidgetDraft[] => (action.type === "addWidget" ? [action.widget] : action.type === "replaceWidgets" ? action.widgets : []));
  if (!reply.understood || (drafts.length === 0 && reply.citations.length === 0)) return null;
  return drafts.length > 0 && drafts.every((draft) => draft.kind === "chart" && !has(plainText(part), STAT_WORDS)) ? "lines" : "other";
}

/**
 * Whether a part of a message goes on with the comparison, the forecast, the levels or the title said around it: one
 * more date of a list, "con Holt", "al 95%", "y 1.500", "título X". Without accents.
 */
function chartDetail(before: string, next: string, ahead: string, index?: SeriesIndex): boolean {
  const names = (part: string) => !!index && namesSeries(index, normalizeText(part));
  if (/^(?:(?:con|with|de|el|un|su|the|a) )*(?:titulo|title)(?::| (?!de |del |publicos?|of ))/.test(next)) return true;
  if (has(before, "compar\\w*")) {
    // A date read whole: what is left are joining words.
    const dates = findDates(next, "2026-01-01");
    const left = dates.reduceRight((current, date) => `${current.slice(0, date.index)} ${current.slice(date.index + date.length)}`, next);
    if (dates.length > 0 && !/[a-z0-9]{3,}/.test(left.replace(/(?<![a-z])(?:con|contra|the|los|las|para|and|with)(?![a-z])/g, ""))) return true;
  }
  if (new RegExp(`(?<![a-z])(?:${LEVEL_NOUN}|${NAMED_LEVEL})(?![a-z])[^,;]* ${LEVEL_FIGURE}`).test(before) && new RegExp(`^(?:(?:otr[oa]|another)(?: one)? )?(?:(?:en|a|at|de) )?${LEVEL_FIGURE}(?: *$| (?:en|con|que|with|as|in) )`).test(next)) return true;
  const said = new RegExp(FORECAST_NOUN);
  if (said.test(before)) {
    const detail = forecastSaid(next, { bare: true });
    if (detail && detail.at < 0 && !names(detail.rest) && namingWordCount(normalizeText(detail.rest)) === 0) return true;
  }
  // "Recaudación, pronóstico a 6 meses, con Holt": the forecast of the series said before it.
  const own = new RegExp(`^(?:(?:con|with|y|and|su|un|una|el|its|a|the|haceme|hacele) )*${FORECAST_NOUN}`).test(ahead);
  return own && names(before) && !names(next);
}

/**
 * Whether what follows a place of a message is one more detail of the chart asked for before it, and no request: the
 * rest of the figures of a band ("bandas de 1 | y 2 desvíos"), the mean and the bands of the series just said, or the
 * dates of the chart ("…, últimos 3 meses"). A model that cuts there would send the dates to the whole panel.
 */
function detailAhead(text: string, candidates: StepCandidate[], position: number, index?: SeriesIndex): boolean {
  const { at, end } = candidates[position] as StepCandidate;
  const words = (part: string) => signsInWords(part).replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
  const ahead = words(text.slice(end));
  const next = words(text.slice(end, candidates[position + 1]?.at ?? text.length)).replace(/[.!?]+$/, "");
  if (chartDetail(words(text.slice(0, at)), next, ahead, index)) return true;
  const length = LAST_LENGTH.exec(next) ?? BARE_LENGTH.exec(next);
  if ((length && length[0].trim() === next) || new RegExp(`^(?:en )?(?:${THIS_YEAR})$`).test(next)) {
    // "Sacá el último, últimos 3 meses": an order that draws nothing takes no dates, so they are the panel's.
    const from = candidates.slice(0, position).reduce((start, item) => (item.byWords ? item.end : start), 0);
    const names = !index || findNames(text.slice(0, at), index).hits.some((hit) => (hit.topic.refs ?? []).length > 0);
    return names && !has(words(text.slice(from, at)), `${REMOVE_ORDER}|${DUPLICATE_ORDER}`);
  }
  if (new RegExp(BAND_NOUN).test(words(text.slice(0, at))) && new RegExp(`^(?:(?:de|con|a|of|with|at) )*(?:mas menos )?${FIGURE_WORD}(?:(?: ?, ?| (?:y|e|o|and|or) )+(?:mas menos )?${FIGURE_WORD})*[ -]*(?:${DEVIATIONS}|${OBSERVATIONS})(?![a-z0-9])`).test(ahead)) return true;
  const mean = new RegExp(`^(?:(?:con|with) )?(?:(?:su|la|el|una|its|the|a) )?${MEAN_NAME} (?:(?:y|con|and|with) )+`).exec(ahead)?.[0] ?? "";
  const bands = new RegExp(`^(?:${BAND_PHRASE.source})`).exec(ahead.slice(mean.length))?.[0];
  if (bands == null) return false;
  // "Reservas, y bandas de Bollinger del dólar blue": bands of a series of their own are another request.
  const rest = ahead.slice(mean.length + bands.length).split(/[,;.]| (?:y|and) /)[0] ?? "";
  return !index || !findNames(rest, index).hits.some((hit) => (hit.topic.refs ?? []).length > 0);
}

/**
 * The requests a message holds, in order: the message itself when it is one
 * request. The words break it where a connector or a comma is followed by a
 * verb of a request, so "salarios y precios" stays one request. With the
 * model's answers (`cuts`, one per place of `stepStarts`) it also breaks where
 * the model reads a new request with no verb: "…, y aparte un mapa de calor de
 * la inflación".
 */
export function messageSteps(message: string, cuts?: number[] | null, index?: SeriesIndex, reads?: (part: string) => PartKind | null): string[] {
  const { source, text } = stepSource(message);
  // "1) … 2) … 3) …": whoever numbers the requests has already said where each one starts.
  const numbered = numberedItems(source, text);
  if (numbered) {
    const items = numbered.flatMap((item) => messageSteps(item, null, index, reads));
    if (items.length > 1 && items.length <= MAX_CLAUSES) return items;
    if (numbered.length <= MAX_CLAUSES) return numbered;
  }
  const candidates = stepCandidates(text);
  const cut = candidates.map((_, position) => (cuts?.[position] ?? 0) >= STEP_FLOOR && !detailAhead(text, candidates, position, index));
  // With the catalog, a list also breaks where its shape says so: see `listBreaks`.
  const listed = index ? listBreaks(text, candidates, index) : new Set<number>();
  // "Por un lado el sankey de reservas, por otro el de base monetaria": "el de…" after a widget that is asked for with
  // its subject alone asks for that widget again. After a series it is one more series ("la soja y el del maíz").
  candidates.forEach((candidate, position) => {
    const next = text.slice(candidate.end).replace(/^(?:por otro lado|por otro|por otra parte|por otra|on the other(?: hand)?)[, ]+/, "");
    if (!/^(?:(?:el|la|los|las) (?:de|del) |lo mismo |the one |the same )/.test(next)) return;
    if (has(text.slice(0, candidate.at), "sankey|rutas? del dinero|diagramas?|mapas? de calor|heatmaps?|calendarios? de calor|tablas?|tables?")) listed.add(position);
  });
  // "…y aparte el dato de hoy del riesgo país", "…, por otro lado el Merval en dólares": the connector itself says the
  // next thing goes apart. It breaks when each side names a series of its own.
  if (index) {
    candidates.forEach((candidate, position) => {
      if (listed.has(position) || candidate.byWords) return;
      if (!has(text.slice(candidate.at, candidate.end), "aparte|por otro lado|por otra parte|on the other hand")) return;
      const names = (part: string) => findNames(part, index).hits.some((hit) => (hit.topic.refs ?? []).length > 0);
      const until = candidates.find((other, at) => at > position && (other.byWords || listed.has(at)))?.at ?? text.length;
      if (names(text.slice(0, candidate.at)) && names(text.slice(candidate.end, until))) listed.add(position);
    });
  }
  // "…en un gráfico, después el riesgo país como número": a comma or a full stop and a word that moves on. With no verb
  // after it the words alone do not break there, and what is said of one request ("como número") is read of all of
  // them. It breaks when what stands on each side, read alone, draws something.
  if (reads) {
    const breaks = (position: number) => (candidates[position] as StepCandidate).byWords || cut[position] === true || listed.has(position);
    const moving = (position: number) => {
      const joiner = text.slice((candidates[position] as StepCandidate).at, (candidates[position] as StepCandidate).end);
      // "…y por último la correlación entre los dos": a word that moves on needs no comma before it.
      // "Después de la devaluación" says when, and "y después un promedio de 6 meses" is one more operation on the same
      // series: with no comma the place breaks only before a series of its own or before what points back.
      const strong = has(joiner, "despues|luego|por ultimo|al final|then");
      const punctuated = /[;,.]/.test(joiner);
      const stop = candidates.find((_, at) => at > position)?.at ?? text.length;
      const next = text.slice((candidates[position] as StepCandidate).end, stop);
      // "Su variación diaria y la volatilidad de 21 ruedas de esa variación": with no comma, what points at the request
      // before it with a demonstrative is one more request.
      if (!punctuated && !strong) return POINTS_AT.test(next) && !/^(?:su|sus|its|their) /.test(next) ? ("moves" as const) : null;
      if (!punctuated) {
        const rest = text.slice((candidates[position] as StepCandidate).end);
        if (/^(?:de|del|que|of|a) /.test(rest)) return null;
        const names = index ? findNames(next, index).hits.some((hit) => (hit.topic.refs ?? []).length > 0) : false;
        if (!names && !/^(?:su|sus|its|their) /.test(next) && !has(next, "los dos|las dos|ambas|ambos|both|the two") && !POINTS_AT.test(next)) return null;
      }
      if (/\./.test(joiner) || strong) return "moves" as const;
      // "Reservas, su variación a 3 meses": after a comma, what starts by pointing at the series just said is another
      // request about it. With a mark for each ("…en barras, y su media en línea") it is one chart of both.
      if (pointsAtBefore(next) && !has(next, "(?:en|con|como|in|as) (?:barras?|lineas?|areas?|bars?|lines?)")) return "moves" as const;
      return has(joiner, "ademas|tambien|also|de paso|encima|aparte") ? ("adds" as const) : null;
    };
    // "Recaudación. Bienes personales" is the title of one series: a name that runs across the place is not broken.
    const spans = index ? findNames(text, index).hits : [];
    let start = 0;
    candidates.forEach((candidate, position) => {
      if (breaks(position)) {
        start = candidate.end;
        return;
      }
      // "…, cuánto se aleja de ella en porcentaje, y el dólar MEP": after a request about the series said before it, a
      // comma and a series of its own that points at nothing is one more request.
      const ahead = text.slice(candidate.end, candidates.find((_, at) => at > position)?.at ?? text.length);
      const leaves =
        start > 0 &&
        index != null &&
        /[;,]/.test(text.slice(candidate.at, candidate.end)) &&
        pointsAtBefore(plainText(source.slice(start, candidate.at)).trim()) &&
        !pointsAtBefore(ahead) &&
        !has(ahead, REFERS_BACK) &&
        findNames(ahead, index).hits.some((hit) => (hit.topic.refs ?? []).length > 0);
      const how = moving(position) ?? (leaves ? ("moves" as const) : null);
      if (!how || spans.some((hit) => hit.index < candidate.at && hit.end > candidate.end)) return;
      const until = candidates.find((_, at) => at > position && (breaks(at) || moving(at) != null))?.at ?? text.length;
      const left = source.slice(start, candidate.at);
      const right = source.slice(candidate.end, until);
      if (left.trim().split(/\s+/).length < 2 || right.trim().split(/\s+/).length < 2) return;
      // "Del tipo de cambio real multilateral, qué tan lejos está de su promedio": "de X," says what the question is
      // about. It does not ask for X to be drawn too.
      const topic = /^(?:de|del|de la|de los|de las|of|for|para|sobre) (.+)$/.exec(plainText(left).trim().replace(/^(?:(?:y|e|and) )+/, ""));
      if (topic?.[1] && index && start === 0 && pointsAtBefore(plainText(right).trim())) {
        const stretch = normalizeText(topic[1]).replace(/^(?:el|la|los|las|the) /, "");
        if (findNames(stretch, index).hits.some((hit) => hit.index === 0 && hit.end === stretch.length)) return;
      }
      // What points at the request before it ("su máximo de un año") draws nothing alone, and is a request all the same.
      const before = pointsAtBefore(plainText(left).trim()) ? ("other" as const) : reads(left);
      if (!before) return;
      // "…, después la diferencia entre ambas": what points back at the request before it is a request of its own.
      // So is what starts with "su": "…, luego su variación interanual" is the series before it, changed.
      const after = pointsAtBefore(plainText(right).trim()) || has(plainText(right), REFERS_BACK) ? "other" : reads(right);
      if (!after) return;
      // "El blue, y también el MEP" is one chart of two lines. A table, a figure or a diagram on either side is not.
      const closed = /(?:en|in) (?:un |el |a |the |one )?(?:mismo |solo |unico |same |single )?(?:grafico|chart)\s*$/.test(plainText(left).trim());
      if (how === "adds" && before === "lines" && after === "lines" && !closed) return;
      listed.add(position);
      start = candidate.end;
    });
  }
  const parts: string[] = [];
  let from = 0;
  candidates.forEach((candidate, position) => {
    if (!candidate.byWords && !cut[position] && !listed.has(position)) return;
    parts.push(source.slice(from, candidate.at));
    from = candidate.end;
  });
  parts.push(source.slice(from));
  // "Che, cruzame la soja con…": a greeting before the request is not a request.
  const kept = parts
    // "Tres cosas: …" and "…, dos gráficos" say how many requests there are. They are not part of any of them.
    .map((part) => (listed.size > 0 ? stripListMarker(part) : part).trim())
    .filter((part) => part.length > 0 && !GREETING.test(plainText(part)));
  return kept.length > 1 && kept.length <= MAX_CLAUSES ? kept : [message.trim()];
}

/**
 * The items of a list numbered from one, in order: "1) el blue 2) las reservas", "1. … 2. …". Null when the message
 * has no such list. What stands before the "1" introduces the list ("tres cosas:") and is no request.
 */
function numberedItems(source: string, text: string): string[] | null {
  const marks: Array<{ at: number; end: number }> = [];
  for (const match of text.matchAll(/(?:^|[\s:;,.])(\d)\s?[).]\s+(?=\S)/g)) {
    if (Number(match[1]) !== marks.length + 1) continue;
    const at = match.index ?? 0;
    marks.push({ at, end: at + match[0].length });
  }
  // A lone "1." is a figure or the end of a sentence. Two marks or more, and nothing but an introduction before the first.
  const [first] = marks;
  if (marks.length < 2 || !first || text.slice(0, first.at).trim().split(/\s+/).filter(Boolean).length > 6) return null;
  const items = marks
    .map((mark, position) => source.slice(mark.end, marks[position + 1]?.at ?? source.length))
    .map((item) => item.replace(/[\s,;.]+(?:y|e|and)?\s*$/i, "").trim());
  return items.every((item) => item.length > 0) ? items : null;
}

/** "Dos gráficos", "tres cosas", "por separado": words that say a message holds several requests. No accents. */
const LIST_COUNT: Record<string, number> = { dos: 2, tres: 3, cuatro: 4, cinco: 5, two: 2, three: 3, four: 4, five: 5, "2": 2, "3": 3, "4": 4, "5": 5 };
const LIST_NOUN = "graficos?|charts?|graphs?|cosas|things|widgets?|paneles?|panels?|pedidos|requests|tarjetas|series por separado";
const LIST_MARKER = new RegExp(
  `(?:^|[\\s,;:.])(?:(?:en|in|son|quiero|necesito|i want|i need)\\s+)?(${Object.keys(LIST_COUNT).join("|")})\\s+(?:${LIST_NOUN})(?:\\s+(?:distintos|separados|diferentes|aparte|separate|different))?\\s*[:.]?|` +
    "(?:^|[\\s,;:.])(?:por separado|cada un[oa] (?:en|por) su (?:propio )?grafico|cada un[oa] por su lado|separately|in separate charts|each (?:in|on) its own chart)",
  "i",
);
/** The same words taken out of a request, with the accents the request has. */
function stripListMarker(part: string): string {
  const plain = plainText(part);
  const match = LIST_MARKER.exec(plain);
  if (!match || plain.length !== part.length) return part;
  return `${part.slice(0, match.index)} ${part.slice(match.index + match[0].length)}`.replace(/\s+/g, " ").replace(/^[\s,;:.]+|[\s,;:]+$/g, "");
}

/** A widget that is asked for with no series: its word alone is a request. No accents. */
const LIST_KIND_ALONE =
  "licitacion\\w*|colocacion\\w*|auctions?|roll.?over|perfil(?:es)? de vencimientos?|vencimientos?|que vence\\w*|vence\\w* de (?:la )?deuda|maturit\\w+|(?:calendario|cronograma) de pagos (?:de (?:la |los |las )?(?:deuda|bonos|letras|titulos)|del tesoro)|rutas? del? (?:dinero|plata|fondos)|rutas? de la (?:deuda|plata)|money routes?|sankey(?: fiscal| de (?:la |las |el )?(?:deuda|reservas|base monetaria|base|tesoro))?|(?:flujos?|diagramas?) de (?:la |las |el |los )?(?:deuda|reservas|base monetaria|fondos|tesoro)|de donde (?:sale|salen|viene|vienen) (?:la plata|los pesos|los dolares|el dinero)[a-z ]{0,30}";
/** A widget that is asked for of some series. */
const LIST_KIND_OF = `scatter\\w*|dispersion|nube de puntos|mapas? de calor|heat ?maps?|tablas?|tables?|correlaci\\w+|correlat\\w+|regresi\\w+|regression|cruce|cruza\\w*|cross\\w*|stat|indicador|${STAT_WORDS}`;
/** "En un mismo gráfico", "juntas": the request says outright that it is one widget. */
const LIST_TOGETHER = /(?<![a-z0-9])(?:(?:en )?(?:un|el) mismo (?:grafico|chart|panel|widget)|en un solo (?:grafico|chart|panel|widget)|(?:on|in) (?:the same|one|a single) (?:chart|graph|plot|panel))(?![a-z0-9])/;
/** How a series is read, said with no operation: a unit, a frequency, a level. */
const LIST_READING = "en nivel(?:es)?|in levels?|base 100|en dolares|in dollars|en terminos reales|in real terms|deflactad\\w*|deflated|real(?:es)?|mensual(?:es)?|monthly|anual(?:es)?|trimestral(?:es)?|quarterly|diari[oa]s?|daily|semanal(?:es)?|weekly";
/** Words that set two series against each other. */
const LIST_PAIR =
  "cruza\\w*|cruzad[oa]s?|cruce|cross\\w*|scatter\\w*|dispersion|nube de puntos|correlaci\\w+|correlat\\w+|betas?|regresi\\w+|regress\\w*|residuos?|residuals?|entre|between|se mueven?|compar\\w+|versus|vs|contra|against|brecha|gap|spread|ratio|cociente|relacion|sensibilidad|sensitivity";
/** Words that carry on what came before: what follows them is not a request of its own. */
const LIST_CONTINUES = /^(?:de|del|contra|con|vs|versus|sobre|entre|por|menos|mas|dividid\w*|multiplicad\w*|against|with|over|minus|plus|times|between|que (?!vence)|como|respecto|frente|junto|al|a la|en)(?![a-z0-9])/;

/**
 * The places where a list breaks into requests by its shape, with no verb to say so and no model:
 * "el EMAE interanual, la soja con media móvil de 3 meses y qué vence de deuda". A place breaks when the part on each
 * side names something of its own (a series, or a widget that needs none) and says how it is read, and the two say it
 * differently: one chart cannot hold two readings. "Dos gráficos" or "tres cosas:" says it outright, and then the list
 * breaks at every place that leaves that many parts with something to draw.
 */
function listBreaks(text: string, candidates: StepCandidate[], index: SeriesIndex): Set<number> {
  const out = new Set<number>();
  if (candidates.length === 0) return out;
  // "En un mismo gráfico" keeps the readings of a sentence in one chart. What comes after a full stop is still another request.
  const together = LIST_TOGETHER.test(plainText(text));
  const starts = [0, ...candidates.map((candidate) => candidate.end)];
  const widgetWords = [LIST_KIND_OF, LIST_KIND_ALONE, ...STATISTIC_WORDS.map(([, pattern]) => pattern)].join("|");
  /** The text from the start of one segment to the end of another, and what it names and says. */
  const describe = (from: number, to = from) => {
    const raw = text.slice(starts[from] ?? 0, candidates[to]?.at ?? text.length);
    const marked = LIST_MARKER.test(raw);
    const part = normalizeText(marked ? stripListMarker(raw) : raw);
    const named = findNames(part, index).hits.filter((hit) => (hit.topic.refs ?? []).length > 0 || hit.topic.preset != null);
    const blank = named.reduce((current, hit) => `${current.slice(0, hit.index)}${" ".repeat(hit.end - hit.index)}${current.slice(hit.end)}`, part);
    const alone = has(blank, LIST_KIND_ALONE);
    // What the part says of its reading, in the words it says it with: two parts that say the same share one chart.
    const reading = [...LAYER_WORDS.map(([, pattern]) => pattern), ...STATISTIC_WORDS.map(([, pattern]) => pattern), LIST_READING, LIST_KIND_OF, LIST_KIND_ALONE]
      .map((pattern) => new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`).exec(blank)?.[0] ?? "")
      .filter((found) => found !== "")
      .join("|");
    // A widget of its own: one that is named, or a statistic, which a request holds one of.
    const widget = alone || has(blank, LIST_KIND_OF) || statisticIn(blank) != null;
    const series = named.reduce((count, hit) => count + Math.max(1, (hit.topic.refs ?? []).length), 0);
    // "Correlación entre A": words that set two series against each other, with one named so far. The other is still to come.
    // So does "entre A" with no "y" after it, whatever else the part names: "la brecha entre el CCL | y el oficial".
    const halfPair = (series < 2 && has(blank, LIST_PAIR)) || /(?<![a-z0-9])(?:entre|between) (?!ambos|ambas|los dos|las dos|both|the two|them)(?!.*(?<![a-z0-9])(?:y|e|and) )/.test(part);
    // A widget that stands by itself: it needs no series, or it names the ones it needs (two, where its words set two against each other).
    const standing = alone || (widget && series >= (has(blank, LIST_PAIR) ? 2 : 1));
    // "Un scatter de…", "la correlación entre…": the widget is said first, and what follows is said of it.
    const opens = new RegExp(`^(?:(?:y|e|and|tambien|ademas|aparte|also|then|luego|despues|de paso|por ultimo) )*(?:el |la |los |las |un |una |the |an? )?(?:${widgetWords})(?![a-z0-9])`).test(blank);
    // "El perfil de vencimientos": the widget that needs no series is the last thing said.
    const closes = alone && new RegExp(`(?<![a-z0-9])(?:${LIST_KIND_ALONE})(?: de (?:la )?deuda| del tesoro| of the debt)?$`).test(blank.trimEnd());
    // "Give me its z-score", "proyectala 12 meses": a part about what was just drawn has that for its subject.
    const refers = has(part, REFERS_BACK) || /(?<![a-z0-9])(?:its|their|su|sus)(?![a-z0-9])/.test(part);
    return { part, subject: named.length > 0 || alone, reading, alone, widget, standing, opens, closes, halfPair, refers, continues: LIST_CONTINUES.test(part), empty: part.length === 0 };
  };
  /** Whether a name runs across a place: the comma of "M2 privado, variación interanual del promedio móvil" is inside a title. */
  const insideName = (left: string, right: string) => {
    const joined = `${left} ${right}`;
    return findNames(joined, index).hits.some((hit) => hit.index < left.length && hit.end > left.length + 1);
  };
  const parts = starts.map((_start, position) => describe(position));
  const whole = plainText(text);
  const marker = LIST_MARKER.exec(whole);
  if (marker) {
    // Said outright: the list breaks between the parts that have something to draw, when they are as many as it says.
    // A pair is one part: "dos cosas: la brecha entre el CCL y el mayorista, y un scatter del blue contra el riesgo país".
    const count = marker[1] ? LIST_COUNT[marker[1].toLowerCase()] : undefined;
    const breaks: number[] = [];
    let from = 0;
    candidates.forEach((_candidate, position) => {
      const left = describe(from, position);
      const right = parts[position + 1];
      if (!right || !left.subject || !right.subject || right.continues || left.halfPair || insideName(left.part, right.part)) return;
      breaks.push(position);
      from = position + 1;
    });
    if (breaks.length > 0 && (count == null || count === breaks.length + 1)) return new Set(breaks);
  }
  // The part on the left runs from the last place that broke: "correlación entre A y B, y las licitaciones" breaks once.
  // Two series, each with its reading, are one chart with a formula a side: "la soja interanual y el riesgo país con media
  // móvil de 10 ruedas". The list breaks where a side asks for a widget of its own, or where it has three parts or more.
  const many = parts.filter((part) => part.subject).length >= 3;
  let since = 0;
  let asked = false;
  /** The last segment of the request that starts after a place: it ends where a verb opens the next one, or with the message. */
  const until = (position: number) => {
    const next = candidates.findIndex((candidate, at) => at > position && candidate.byWords);
    return next < 0 ? candidates.length : next;
  };
  candidates.forEach((candidate, position) => {
    // Where a verb opens a request the words already break.
    if (candidate.byWords) {
      since = position + 1;
      return;
    }
    const left = describe(since, position);
    const right = parts[position + 1];
    if (!right || !(left.subject || (since > 0 && left.refers)) || left.halfPair) return;
    const rest = describe(position + 1, until(position));
    // "…en un gráfico, y de los dos también una tabla": a widget asked of what was just drawn is a request of its own.
    // "…, el scatter entre ambos y la brecha del CCL contra el MEP": the same when another request follows it.
    const again = has(right.part, REFERS_BACK) && ((!rest.subject && rest.widget) || (!right.subject && right.widget));
    if (again) {
      out.add(position);
      since = position + 1;
      asked = true;
      return;
    }
    if (!right.subject || right.continues) return;
    // After a widget asked of what was just drawn, what names series of its own is one more request.
    if (asked && !left.subject && left.refers && !insideName(left.part, right.part)) {
      out.add(position);
      since = position + 1;
      asked = false;
      return;
    }
    asked = false;
    // A full stop, a semicolon or a question mark closes a request: what follows with a subject of its own is another.
    const closed = /[.;?!]/.test(text.slice(candidates[position]?.at ?? 0, candidates[position]?.end ?? 0));
    if (left.reading === right.reading && !closed) return;
    const differ = closed || (!together && left.reading !== "" && right.reading !== "" && (many || left.widget || right.widget));
    // "…y también la correlación entre YPF y Galicia": a widget said first, with the series it needs after it, is a request of its own.
    const rightStands = right.opens && rest.standing;
    // "El perfil de vencimientos y la tasa promedio de la deuda": after a widget that needs no series, an article opens another request.
    const leftStands = left.closes && /^(?:el|la|los|las|un|una|the|an?) /.test(right.part);
    if (!differ && !rightStands && !leftStands) return;
    if (insideName(left.part, right.part)) return;
    out.add(position);
    since = position + 1;
  });
  return out;
}

/** The requests of a message as the words alone split it. */
export function messageClauses(message: string): string[] {
  return messageSteps(message);
}

/** A message as the page read it with the decision model: its requests, and the model's answers for each. */
export interface MessageReading {
  steps: string[];
  answers: Array<DecisionAnswers | null>;
  /** The account each request asks for, by the model. */
  shapes?: Array<ShapeAnswers | null>;
}

/** The two things the page can ask the decision model. Each answers null when the model is not there. */
export interface GuideModel {
  /** What one request asks for. `whole` is the message it is a part of, when it is a part. */
  decide(request: string, whole?: string): Promise<DecisionAnswers | null>;
  /** Where the requests of a message start, and which account it asks for. */
  shape(message: string): Promise<ShapeAnswers | null>;
}

/**
 * Reads a message with the decision model: asks where it splits, asks about
 * each request, and hands the answers to `assist`. The same steps run in the
 * page and in the scripts that measure the guide. `answered` says whether the
 * model gave any answer the reading could use.
 */
export async function assistWithModel(
  panel: AssistantContext | (() => AssistantContext),
  message: string,
  model: GuideModel,
): Promise<{ reply: AssistantReply; answered: boolean; asked?: false }> {
  const text = message.trim();
  // A formula written in the panel's notation is drawn as written. The model is not asked: there is nothing to decide.
  // The panel is read for it only when the text has the signs of a formula: every other message reads the panel after the model answers.
  if (text.length > 0 && text.length <= MAX_GUIDE_CHARS && looksWritten(text)) {
    const now = typeof panel === "function" ? panel() : panel;
    const direct = writtenReply(now, text);
    // `asked: false` tells the page that the model was left out on purpose, not that it failed to answer.
    if (direct) return { reply: withRoom(now, direct), answered: false, asked: false };
  }
  // A question about the card in focus is answered from its own data: there is no option for a model to pick, and the
  // answer does not wait for one. The panel is read for it before the model, as for a formula.
  // A message over the limit is not read here: it goes on to the reading that refuses it.
  if (text.length <= MAX_GUIDE_CHARS && asksSomething(text)) {
    const now = typeof panel === "function" ? panel() : panel;
    const answered = focusAnswer(now, text) ?? askedThenOrdered(now, text);
    if (answered) return { reply: withRoom(now, answered), answered: false, asked: false };
  }
  // The whole message is asked about at once with its shape: most messages are one request, and it is the reading to fall back to.
  const [whole, shape] = await Promise.all([model.decide(text), model.shape(text)]);
  // A list also breaks by its shape, which takes the catalog and nothing else of the panel. A message with no place to
  // break at reads the panel once, after the model answers.
  const places = stepCandidates(stepSource(text).text).length > 0;
  const now = places ? (typeof panel === "function" ? panel() : panel) : undefined;
  const steps = messageSteps(text, shape?.cuts, now?.index, now ? (part) => drawsAlone(now, part) : undefined);
  const answers = steps.length === 1 ? [] : await Promise.all(steps.map((step) => model.decide(step, text)));
  const shapes = steps.length === 1 ? [] : await Promise.all(steps.map((step) => model.shape(step)));
  // The panel can change while the model answers. The reply is built on the panel as it is now.
  const context = typeof panel === "function" ? panel() : panel;
  if (steps.length === 1) return { reply: assist(context, text, { steps: [text], answers: [whole], shapes: [shape] }), answered: whole != null };
  const reply = assist(context, text, { steps, answers, shapes });
  const answered = whole != null || answers.some((item) => item != null);
  // No request of the message could be read: the reading of the whole message is what is left.
  if (!reply.understood && whole) return { reply: assist(context, text, { steps: [text], answers: [whole], shapes: [shape] }), answered };
  return { reply, answered };
}

/**
 * Reads a message and returns the reply with the actions to dispatch.
 *
 * A message with several requests is read one request at a time, each against
 * the panel the earlier ones leave. If any part is not understood, the message
 * is read whole instead, as before.
 */
export function assist(context: AssistantContext, message: string, decision?: DecisionAnswers | Array<DecisionAnswers | null> | MessageReading | null): AssistantReply {
  const reply = withRoom(context, readMessage(context, message, decision));
  const answers = !decision ? [] : Array.isArray(decision) ? decision : "steps" in decision ? decision.answers : [decision];
  if (answers.every((item) => !item)) return { ...reply, read: "words" };
  // The help text says who reads the messages. With a decision route, a model does.
  const t = T[context.locale];
  const text = reply.text.includes(t.wordsOnly) ? reply.text.replace(t.wordsOnly, t.withModel) : reply.text;
  return { ...reply, text, read: reply.read ?? "words" };
}

/**
 * The panel holds MAX_WIDGETS widgets and drops any it is given past that. A widget the panel would drop is taken out
 * of the reply, and the reply says so first, so it never claims a widget that is not on the panel. A reply that
 * loads a whole view replaces the widgets and needs no room.
 */
function withRoom(context: AssistantContext, reply: AssistantReply): AssistantReply {
  const adds = (action: DashboardAction) => action.type === "addWidget" || action.type === "duplicateWidget";
  if (reply.actions.some((action) => action.type === "replaceWidgets" || action.type === "load")) return reply;
  const have = context.state.widgets.length;
  // The actions are walked in order, as the panel applies them: a widget taken out first leaves a place for one put in after.
  const known = (id: string) => context.index.has(id);
  let state = context.state;
  const actions: DashboardAction[] = [];
  let wanted = 0;
  const fitted: string[] = [];
  for (const action of reply.actions) {
    if (adds(action)) {
      wanted += 1;
      if (state.widgets.length >= MAX_WIDGETS) continue;
    }
    const before = new Set(state.widgets.map((widget) => widget.id));
    state = applyActions(state, [action], known);
    actions.push(action);
    if (adds(action)) fitted.push(...state.widgets.filter((widget) => !before.has(widget.id)).map((widget) => widgetName(context, widget)));
  }
  const kept = actions.filter(adds).length;
  if (kept === wanted) return reply;
  const left = wanted - kept;
  const notice =
    context.locale === "es"
      ? `El panel tiene ${have} widgets y entran ${MAX_WIDGETS}, así que ${kept === 0 ? "no agregué ninguno" : `no agregué ${left} de los ${wanted} (entró: ${fitted.join("; ")})`}. Lo que sigue es lo que habría agregado. Quitá alguno del panel y volvé a pedirlo.`
      : `The panel has ${have} widgets and holds ${MAX_WIDGETS}, so ${kept === 0 ? "I did not add any" : `I did not add ${left} of the ${wanted} (this one fitted: ${fitted.join("; ")})`}. What follows is what I would have added. Remove one from the panel and ask again.`;
  return { ...reply, actions, text: `${notice}\n\n${asWouldHave(context.locale, reply.text)}` };
}

/**
 * The sentences that say a widget was put on the panel, as what would have been done: "Agregué un widget: …" reads
 * "Habría agregado un widget: …". A sentence about something that did happen ("Puse la línea temporal…") stays.
 */
const WOULD_HAVE: Record<AssistantLocale, Array<[RegExp, string]>> = {
  es: [
    [/(^|\n|[.:!?] )Agregué(?![a-záéíóúñ])/g, "$1Habría agregado"],
    [/(^|\n|[.:!?] )Dibujé(?![a-záéíóúñ])/g, "$1Habría dibujado"],
    [/(^|\n|[.:!?] )Dupliqué(?![a-záéíóúñ])/g, "$1Habría duplicado"],
    [/(^|\n|[.:!?] )Puse una contra la otra/g, "$1Habría puesto una contra la otra"],
    [/(^|\n|[.:!?] )Hay un widget por cada lectura/g, "$1Habría un widget por cada lectura"],
    [/(?<=En su lugar |los )dibujé(?![a-záéíóúñ])/g, "habría dibujado"],
    [/lo que dibujé es/g, "lo que habría dibujado es"],
    [/(?<=En el mismo gráfico )sumé(?![a-záéíóúñ])/g, "habría sumado"],
    [/La fórmula quedó dibujada\./g, "La fórmula habría quedado dibujada."],
  ],
  en: [
    [/(^|\n|[.:!?] )Added(?![a-z])/g, "$1I would have added"],
    [/(^|\n|[.:!?] )Drew(?![a-z])/g, "$1I would have drawn"],
    [/(^|\n|[.:!?] )Duplicated(?![a-z])/g, "$1I would have duplicated"],
    [/(^|\n|[.:!?] )There is a widget for each reading/g, "$1There would have been a widget for each reading"],
    [/(?<=Instead )I drew(?![a-z])/g, "I would have drawn"],
    [/what I drew is/g, "what I would have drawn is"],
    [/The formula is drawn\./g, "The formula would have been drawn."],
  ],
};
function asWouldHave(locale: AssistantLocale, text: string): string {
  return WOULD_HAVE[locale].reduce((current, [said, instead]) => current.replace(said, instead), text);
}

/** "Cruzala con el dólar", "pasalo a barras", "lo mismo desde 2015": a request about what the request before it drew. */
const REFERS_BACK =
  "(?:cruz|compar|correlacion|grafic|mostr|pon|agreg|divid|deflact|pas|marc|med|mir|dibuj|calcul|multiplic|rest|sum|proyect|extrapol|extend|suaviz|regres|explic)[aei](?:me)?l[oae]s?|es[ao]s? (?:series?|datos?|numeros?|curvas?|cuentas?|resultados?)|con es[ao]s?|(?:grafic|mostr|pon|dibuj|pas|cruz|compar|calcul)\\w* (?:eso|esto|es[ae])(?![a-z0-9])|l[oa]s? mism[oa]s?|las dos|los dos|ambas|ambos|(?:cross|plot|chart|compare|divide|show|project|regress|explain|extend|extrapolate) (?:it|them|that)|(?:with|to|of|for) (?:it|them|that)(?![a-z0-9])|the same";

/**
 * "Por un lado el sankey de reservas, por otro el de base monetaria", "ahora lo mismo pero para las cuentas fiscales":
 * a request that asks again for the widget just drawn, of something else. It comes back written with the words for
 * that widget, or null when it is not such a request. Only the widgets that are asked for with a subject and nothing
 * else are taken: a route diagram, a heat map, a table, a tile.
 */
const SAME_WIDGET =
  /^(?:(?:y|e|and|ahora|now|despues|luego|then|por otro lado|por otro|por otra parte|por otra|aparte|tambien|also|on the other)[, ]+)*(el|la|los|las|the one|the same|lo mismo|same)(?: (?:pero|but))? (?:de |del |para |con |for |of |with )(?:el |la |los |las |the )?(.+)$/;
const KIND_PHRASE: Partial<Record<WidgetKind, string>> = { sankey: "rutas del dinero de", heatmap: "mapa de calor de", table: "tabla de", stat: "un numero con" };
function sameWidget(part: string, kind: WidgetKind | undefined, saidSame: boolean): string | null {
  const phrase = kind ? KIND_PHRASE[kind] : undefined;
  const match = phrase ? SAME_WIDGET.exec(normalizeText(part).replace(/[.;:!?]+$/, "").trim()) : null;
  if (!phrase || !match?.[2]) return null;
  if (saidSame && !/^(?:lo mismo|the same|same)$/.test(match[1] ?? "")) return null;
  return `${phrase} ${match[2]}`;
}

/** The requests the words alone split a message into, with the panel's series to tell a list of series from a list of requests. */
export function requestParts(context: AssistantContext, message: string): string[] {
  return messageSteps(message.trim(), null, context.index, (part) => drawsAlone(context, part));
}

function readMessage(context: AssistantContext, message: string, decision?: DecisionAnswers | Array<DecisionAnswers | null> | MessageReading | null): AssistantReply {
  const raw = message.trim();
  if (raw.length === 0) throw new EconomyInputError("message is empty");
  if (raw.length > MAX_GUIDE_CHARS) throw new EconomyInputError(`message is longer than ${MAX_GUIDE_CHARS} characters`);
  // Before the message is split: "¿está subiendo o bajando?" and "entre 2021 y 2024" are one question each.
  const direct = writtenReply(context, raw) ?? focusAnswer(context, raw) ?? askedThenOrdered(context, raw);
  if (direct) return direct;
  const reading = decision &&!Array.isArray(decision) && "steps" in decision ? decision : null;
  const given = reading ? reading.answers : (decision as DecisionAnswers | Array<DecisionAnswers | null> | null | undefined);
  // The page says where the message splits when it asked the model. Otherwise the words do.
  const parts = [...(reading && reading.steps.length > 0 ? reading.steps : messageSteps(raw, null, context.index, (part) => drawsAlone(context, part)))];
  const perPart = Array.isArray(given) ? given : null;
  const whole = Array.isArray(given) ? (given.length === 1 ? (given[0] ?? null) : null) : (given ?? null);
  const shapes = reading?.shapes ?? null;
  const wholeShape = shapes && shapes.length === 1 ? (shapes[0] ?? null) : null;
  // What the message before drew counts only while it is on the panel: undone or removed, there is nothing to point back at.
  const onPanel = new Set(context.state.widgets.flatMap((widget) => widget.series.map(seriesRefKey)));
  // The widget in focus is what the reader is looking at: "cruzala con el dólar" points at its series before what the last message drew.
  const looked = focused(context)?.series ?? [];
  const previous = (looked.length > 0 ? looked : (context.previous ?? [])).filter((item) => onPanel.has(seriesRefKey(item))).slice(0, 2);
  /** Whether a request is about what an earlier message drew: it says so, or it names a statistic and no series. */
  const aboutPrevious = (part: string): boolean => {
    if (previous.length === 0) return false;
    const text = normalizeText(part);
    if (has(text, REFERS_BACK)) return true;
    // "Ahora en una tabla", "y en variación interanual": a widget or a reading and no series is asked of what was just drawn.
    const bare = text.replace(/[¿?¡!.,;:]/g, " ").replace(/\s+/g, " ").trim();
    if (FOLLOW_UP_ONLY.test(bare) && has(bare, `${READING_WORD}|${WIDGET_WORD}`) && !has(bare, "saca\\w*|quita\\w*|borra\\w*|elimina\\w*|remove|delete|drop")) return true;
    const statistic = statisticIn(text);
    const named = findNames(text, context.index).hits.reduce((count, hit) => count + (hit.topic.refs ?? []).length, 0);
    // "Ahora con media móvil de 20 ruedas", "y mostrame el promedio de 3 meses": an operation and no series is done on what was just drawn.
    if (statistic == null) return named === 0 && layersIn(text, 0).layers.length > 0 && !has(text, "saca\\w*|quita\\w*|borra\\w*|elimina\\w*|remove|delete|drop");
    // "Su beta respecto al oficial": a statistic of two series that names one is about that one and the one drawn before.
    const ofTwo = statistic === "moving-correlation" || statistic === "beta" || statistic === "residual" || statistic === "regression";
    return named === 0 || (ofTwo && named === 1 && !has(text, "entre .{1,80} y |between .{1,80} and "));
  };
  if (parts.length > 1 && parts.length <= MAX_CLAUSES) {
    const known = (id: string) => context.index.has(id);
    const merged: AssistantReply = { text: "", actions: [], citations: [], understood: true, suggestions: [] };
    const texts: string[] = [];
    const missed: string[] = [];
    let state = context.state;
    let carried: SeriesRef[] = [];
    let subject: SeriesRef[] = [];
    let lastTwo: SeriesRef[] = [];
    let touched: string[] = [];
    let usedModel = false;
    for (let position = 0; position < parts.length; position += 1) {
      const part = parts[position] as string;
      // "Base monetaria, después su variación interanual, y lo mismo para M2": the requests since the last one that
      // named a series, asked again with the other series in its place.
      const same = /^(?:(?:y|e|and|then|luego|despues) )*(?:lo mismo|the same|same)(?: pero)? (?:para|con|for|with) (.+)$/.exec(normalizeText(part));
      if (same?.[1] && position > 0 && parts.length < 2 * MAX_CLAUSES) {
        const named = (text: string) => findNames(normalizeText(text), context.index).hits.filter((hit) => (hit.topic.refs ?? []).length === 1);
        let from = position - 1;
        while (from >= 0 && named(parts[from] as string).length === 0) from -= 1;
        const hits = from >= 0 ? named(parts[from] as string) : [];
        const [hit] = hits;
        if (hit && hits.length === 1 && named(same[1]).length === 1) {
          const source = normalizeText(parts[from] as string);
          parts.splice(position, 1, `${source.slice(0, hit.index)}${same[1]}${source.slice(hit.end)}`, ...parts.slice(from + 1, position));
          position -= 1;
          continue;
        }
      }
      // "La brecha porcentual entre ambos y su media móvil de 3 meses", "el scatter entre ambos y la brecha del CCL
      // contra el MEP": after what is asked of the two series drawn, "y" starts one more request when what follows
      // points back again or names series of its own.
      const composedPart = part.normalize("NFC");
      const two = carried.length > 0 && parts.length < 2 * MAX_CLAUSES ? /^(.*?(?<![a-z0-9])(?:entre|between|de|of) (?:ambos|ambas|los dos|las dos|both|the two|them)) (?:y|and) (.+)$/.exec(plainText(composedPart)) : null;
      if (two?.[1] && two[2] && plainText(composedPart).length === composedPart.length) {
        const rest = two[2];
        const more = /^(?:su|sus|its|their) /.test(rest) || findNames(normalizeText(rest), context.index).hits.some((hit) => (hit.topic.refs ?? []).length > 0);
        if (more) {
          parts.splice(position, 1, composedPart.slice(0, two[1].length), composedPart.slice(composedPart.length - rest.length));
          position -= 1;
          continue;
        }
      }
      // A request that points back ("cruzala con el dólar") is read with the series the one before it drew.
      // Until a request of this message draws something, the one that points back means what the message before it drew.
      const fromBefore = carried.length === 0 && aboutPrevious(part);
      const pointsBack = fromBefore || (carried.length > 0 && has(normalizeText(part), REFERS_BACK));
      const fresh = new Set(state.widgets.filter((widget) => !context.state.widgets.some((other) => other.id === widget.id)).map((widget) => widget.id));
      // "Primero el EMAE, después el empleo y por último la correlación entre los dos": the two are the last two drawn, one by each request.
      const both = carried.length === 1 && lastTwo.length === 2 && has(normalizeText(part), "los dos|las dos|ambas|ambos|both|the two") ? lastTwo : carried;
      const step: AssistantContext = { ...context, state, ...(touched.length > 0 ? { touched } : {}), ...(fresh.size > 0 ? { fresh } : {}), ...(pointsBack ? { carried: fromBefore ? previous : both } : {}) };
      const own = perPart && perPart.length === parts.length ? (perPart[position] ?? null) : null;
      const shape = shapes && shapes.length === parts.length ? (shapes[position] ?? null) : null;
      const read = (from: AssistantContext) => (own ? readOne(from, part, own, shape) : assistOne(from, part));
      // "…, por otro el de base monetaria": the widget the request before this one added, asked again of something else.
      const lastAdded = [...state.widgets].reverse().find((widget) => fresh.has(widget.id));
      const again = sameWidget(part, lastAdded?.kind, false);
      const repeated = again ? assistOne(step, again) : null;
      // "La recaudación en barras, luego su variación interanual": "su" is the one series the request before this one drew.
      const norm = normalizeText(part).replace(/^(?:(?:y|and|then|luego|despues|tambien|also|por ultimo|al final|finally) )+/, "");
      const startsOwn = carried.length > 0 && /^(?:su|sus|its|their) /.test(norm);
      // "La variación interanual de ese acumulado", "la volatilidad de esa variación": "ese" is what the request before
      // this one drew, whatever it was, and the part reads as "su variación interanual" of it.
      const saysBoth = has(norm, "(?:entre|between|de|of) (?:ambos|ambas|los dos|las dos|ellos|ellas|both|the two|them)|(?:entre|between) (?:sus|their)");
      // "La brecha porcentual entre ambos": the word for an account names no series when it is asked of the two pointed at.
      const accountWord = (hit: { index: number; end: number }) => /^(?:brechas?|gaps?|spreads?|diferencias?|cocientes?|ratios?|relacion)/.test(norm.slice(hit.index, hit.end));
      const namesOwn = findNames(norm, context.index).hits.some((hit) => (hit.topic.refs ?? []).length > 0 && !(saysBoth && accountWord(hit)));
      const last = carried[carried.length - 1];
      const formulaOf = (item: SeriesRef) => ("expr" in item ? item.expr : refFormula(item));
      // The one series the requests are about. "De YPF su media móvil de 200 ruedas" draws a line of YPF and no YPF:
      // what comes after is still about YPF.
      const [only] = subject;
      const inside = only && subject.length === 1 ? seriesRefIds(only) : [];
      const about1: SeriesRef | undefined = only && subject.length === 1 ? ("expr" in only && inside.length === 1 && inside[0] ? { id: inside[0] } : only) : undefined;
      // "Su máximo de un año, cuánto cayó contra ese máximo", "su media móvil de 200 ruedas, cuánto se aleja de ella":
      // how far the series the requests are about stands from the line the request before this one drew of it.
      const measures =
        !startsOwn &&
        !namesOwn &&
        subject.length === 1 &&
        about1 != null &&
        last != null &&
        "expr" in last &&
        last.expr.includes(formulaOf(about1)) &&
        has(norm, "cayo|cae|caida|bajo|subio|sube|retrocedio|aleja|desvia|aparta|separa|lejos|encima|arriba|debajo|abajo|distancia|fell|dropped|rose|deviates?|above|below|far|away") &&
        has(norm, "(?:contra|respecto (?:de|a)|frente a|de|desde|sobre|from|against|above|below|versus|vs) (?:es[ea] [a-z]+|ella|el|eso|that [a-z]+|it)");
      const distance = measures && about1 && last ? composedFrom(step, `brecha entre ${LEAD_WORD} y ${SECOND_WORD} en %`, about1, false, last) : null;
      // "…and then the gap between it and the official rate": an account of the series the requests are about and the one named.
      const withIt = !startsOwn && subject.length === 1 && about1 ? /(?<![a-z0-9])(entre|between) (?:it|el|ella|este|esta) (?:y|and) /.exec(composeText(part)) : null;
      const itAnd = withIt && about1 ? composedFrom(step, composeText(part).replace(withIt[0], `entre ${LEAD_WORD} y `), about1, true) : null;
      const paired = itAnd && itAnd.read.complete && itAnd.read.unread.length === 0 && !itAnd.read.pair && itAnd.read.series.length === 1 && itAnd.refs.length >= 2 ? itAnd : null;
      const that = carried.length > 0 && !startsOwn && !distance && !paired ? /^(?:(?:el|la|los|las|the) )?(.+?) (?:de|del|of|sobre|on) (?:ese|esa|este|esta|dich[oa]|aquel|aquella|that|this) [a-z]+(?: [a-z0-9]+){0,3}$/.exec(norm) : null;
      // "Cuánto cayó desde su máximo de un año", "cuánto se desvía de su tendencia": no series of its own, and a possessive further in.
      const inner = carried.length > 0 && !startsOwn && !that && !distance && !paired && !namesOwn && /(?<![a-z0-9])(?:su|sus|its|their|ese|esa)(?![a-z0-9])/.test(norm);
      const possessive = startsOwn || that != null;
      const asked = that ? `${context.locale === "es" ? "su" : "its"} ${that[1]}` : part;
      // "La recaudación real en barras con su media móvil, luego su variación interanual": the request before drew a
      // series and accounts of that same series, so "su" is still that one series and not its moving average.
      // Two series that are not accounts of each other ("el CCL y el MEP en un gráfico, luego su variación
      // interanual") are both meant: the account is made of each, and the two are drawn together.
      const [head, ...derived] = carried;
      const written = formulaOf;
      // With the possessive further in ("cuánto se desvía de su tendencia"), "su" is the series the requests are about
      // and not the line the one before this drew of it.
      const owners = that && last ? [last] : inner && subject.length > 0 ? subject : head && derived.every((item) => "expr" in item && item.expr.includes(written(head))) ? [head] : carried;
      // "El CCL y el MEP, luego su brecha", "…después la brecha porcentual entre ambos", "la diferencia entre sus
      // variaciones interanuales": an account between the two series the request before drew.
      const pairOf = owners.length === 2 ? owners : subject.length === 2 ? subject : [];
      const [one0, two0] = pairOf;
      const ownAccount = startsOwn && /^(?:su|sus|its|their) (?:brechas?|gaps?|spreads?|diferencias?|differences?|cocientes?|ratios?|relacion|correlacion(?:es)?|correlations?|betas?)(?![a-z])/.test(norm);
      const between = !repeated && !that && !distance && !paired && one0 && two0 && (saysBoth || ownAccount) ? composed(step, part, one0, two0) : null;
      const each = !repeated && !between && !distance && !paired && (possessive || inner) ? owners.map((item) => composed(step, asked, item)) : [];
      const all = each.filter((item): item is NonNullable<typeof item> => item != null && !item.read.pair);
      const theirs = distance
        ? distance
        : paired
          ? paired
          : between
        ? between
        : all.length === 0 || all.length !== owners.length
          ? null
          : all.reduce((joined, next) => ({
              read: {
                ...joined.read,
                series: [...joined.read.series, ...next.read.series.map((item) => (item.name != null ? { ...item, name: item.name + joined.refs.length } : item))],
                alternatives: [...joined.read.alternatives, ...next.read.alternatives],
              },
              refs: [...joined.refs, ...next.refs],
            }));
      const owned = theirs ? composedReply(step, asked, theirs) : null;
      let one =
        repeated?.understood && repeated.actions.length > 0
          ? repeated
          : owned && owned.actions.some((action) => action.type === "addWidget")
            ? { ...owned, read: "words" as const }
            : read(possessive ? { ...step, carried: both } : step);
      // A part that says "su" is about what was drawn before it. A reading that draws some other series is not its
      // reading: the part is named as not read, and nothing is drawn for it.
      // The same for a part that points at them further in ("la brecha porcentual entre ambos", "cuánto cayó contra ese
      // máximo") when it draws something: "brecha" is also the name of a published account of two other series.
      const pointed = (saysBoth || inner || measures) && !namesOwn;
      if ((possessive || pointed) && !owned) {
        const ids = new Set([...both, ...subject].flatMap(seriesRefIds));
        // Every series drawn has to be one pointed at, one the part names, or the price index or the dollar it is deflated by.
        // The word for an account ("brecha", "spread") names no series here: it is asked of the ones pointed at.
        const namedHere = findNames(norm, context.index).hits.filter((hit) => !accountWord(hit));
        const asksAccount = saysBoth && has(norm, "brechas?|gaps?|spreads?|diferencias?|differences?|cocientes?|ratios?|relacion");
        const allowed = new Set([...ids, ...namedHere.flatMap((hit) => (hit.topic.refs ?? []).flatMap(seriesRefIds)), SERIES.cpi, SERIES.wholesale]);
        const drafts = one.actions.flatMap((action) => (action.type === "addWidget" ? [action.widget] : action.type === "replaceWidgets" ? action.widgets : []));
        const about =
          drafts.length > 0 &&
          drafts.every((draft) => (draft.series ?? []).some((item) => seriesRefIds(item).some((id) => ids.has(id))) && (draft.series ?? []).every((item) => seriesRefIds(item).every((id) => allowed.has(id))));
        // An account asked of the two that draws nothing of them ("cambié un widget a variación porcentual") is not read either.
        if (!about && (possessive || drafts.length > 0 || asksAccount)) {
          texts.push(T[context.locale].partMissed([part]));
          continue;
        }
      }
      // "…y qué pasó con él cuando largaron las bandas": a request that names no series of its own is about the ones before it.
      if (!pointsBack && carried.length > 0 && one.actions.length === 0 && one.citations.length === 0) {
        const again = read({ ...step, carried });
        if (again.understood && again.actions.length > 0) one = again;
      }
      if (!one.understood) {
        missed.push(parts[position] as string);
        continue;
      }
      if (one.read === "model") usedModel = true;
      merged.actions.push(...one.actions);
      merged.citations.push(...one.citations);
      merged.suggestions.push(...one.suggestions);
      texts.push(one.text);
      if (one.settled) merged.settled = true;
      const were = new Map(state.widgets.map((widget) => [widget.id, JSON.stringify(widget)]));
      const moved = one.actions.flatMap((action) => (action.type === "moveWidget" ? [action.id] : []));
      state = applyActions(state, one.actions, known);
      const changed = state.widgets.filter((widget) => were.get(widget.id) !== JSON.stringify(widget) || moved.includes(widget.id)).map((widget) => widget.id);
      if (changed.length > 0) touched = changed;
      const drawn = one.actions.flatMap((action) => (action.type === "addWidget" ? (action.widget.series ?? []) : action.type === "replaceWidgets" ? action.widgets.flatMap((widget) => widget.series ?? []) : []));
      if (drawn.length === 1 && carried.length > 0) lastTwo = [carried[carried.length - 1] as SeriesRef, drawn[0] as SeriesRef];
      else if (drawn.length > 0) lastTwo = [];
      if (drawn.length > 0) carried = drawn.slice(0, 2);
      // What the requests after this one are about: the series a request draws when it names them itself.
      if (drawn.length > 0 && !owned && !repeated) subject = drawn.slice(0, 2);
      // "Oro y plata, la relación oro/plata, y su media móvil": the last line is an account of the ones before it, and
      // "su" after it is that account.
      const lastDrawn = drawn[drawn.length - 1];
      const plain = drawn.slice(0, -1);
      if (lastDrawn && "expr" in lastDrawn && plain.length >= 2 && plain.every((item) => "id" in item && lastDrawn.expr.includes(`[${item.id}]`))) {
        carried = [lastDrawn];
        if (!owned && !repeated) subject = plain.slice(0, 2);
      }
    }
    if (missed.length === 0) return { ...merged, text: texts.join("\n"), read: usedModel ? "model" : "words" };
    // With the model's answers for each request, the ones that were read are done and the rest are named. Without them the message is read whole, as before.
    if (perPart && texts.length > 0) {
      const t = T[context.locale];
      return { ...merged, text: [...texts, t.partMissed(missed)].join("\n"), read: usedModel ? "model" : "words" };
    }
  }
  // "Ahora lo mismo pero para las cuentas fiscales": the last widget on the panel, asked again of something else.
  // The last one added has the highest number in its id, wherever it sits on the board.
  const order = (widget: { id: string }) => Number(/^w(\d+)$/.exec(widget.id)?.[1] ?? -1);
  const newest = context.state.widgets.reduce<(typeof context.state.widgets)[number] | undefined>((best, widget) => (!best || order(widget) > order(best) ? widget : best), undefined);
  const same = sameWidget(raw, newest?.kind, true);
  const repeated = same ? assistOne(context, same) : null;
  if (repeated?.understood && repeated.actions.length > 0) return repeated;
  return readOne(aboutPrevious(raw) ? { ...context, carried: previous } : context, raw, whole, wholeShape);
}

/** One request: with the model's answers when there are any, with the words alone otherwise. */
function readOne(context: AssistantContext, raw: string, decision: DecisionAnswers | null, shape: ShapeAnswers | null = null): AssistantReply {
  // "Edit" and "other" are a change to a widget that is already there, or nothing the panel does: the vocabulary reads those alone.
  const asked = decision ? top(decision.kind, HINT_FLOOR.kind)?.key : undefined;
  if (decision && asked !== "edit" && asked !== "other") {
    // One request: read it with the model's answers. What that reading cannot build falls to the fixed vocabulary alone.
    const guided = assistOne(context, raw, hintFrom(decision, shape));
    // A reading that understood the request and did nothing with it ("para cruzar hacen falta dos series") is not
    // better than the words when the words alone draw something: "el Merval en dólares al CCL" read as a cross.
    const idle = guided.understood && guided.actions.length === 0 && guided.citations.length === 0;
    if (guided.understood && !idle) return guided;
    if (idle) {
      const byWords = assistOne(context, raw);
      return byWords.understood && byWords.actions.length > 0 ? byWords : guided;
    }
  }
  const plain = assistOne(context, raw);
  if (!decision || plain.understood) return plain;
  // Neither reading built anything. The series the model half-recognised are offered, not drawn:
  // the reader chooses, and a wrong guess costs a click instead of a wrong widget.
  const t = T[context.locale];
  const near = Object.entries(decision.series)
    .filter(([id, p]) => p >= HINT_FLOOR.offer && context.index.has(id))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([id]) => t.addNamed(context.index.get(id)?.title ?? id));
  return { ...plain, read: "model", text: near.length > 0 ? t.notUnderstoodOffer : t.notUnderstoodRead, suggestions: [...near, ...t.suggestions].slice(0, Math.max(near.length, t.suggestions.length)) };
}

/**
 * What a decision model said about a message, cut down to what the guide will act on.
 * It holds only names the guide already knows: a kind of reading, series ids, an event id, a mark.
 * A field is null when the model was not sure enough, and the fixed vocabulary decides it.
 */
interface Hint {
  kind: DecisionKind | null;
  /** How many series the message names, when the model is sure. */
  count: number | null;
  /** Series the model reads in the message, the surest first. */
  candidates: Array<{ id: string; p: number }>;
  sureness: Record<string, number>;
  event: string | null;
  mark: Mark | null;
  transform: Transform | null;
  flow: FlowId | null;
  together: boolean;
  /** How much of the model's reading says the message asks for a figure in words, not for a widget. */
  answer: number;
  /** How sure the model is of `kind`. */
  kindSure: number;
  /** The model is firm that the request holds no arithmetic between series. */
  noAccount: boolean;
  /** An account the model reads but is not firm about, next to a cross it also reads. The words can settle it. */
  accountDoubted: Exclude<AccountKind, "none"> | null;
  /** The arithmetic between series the model reads in the message, when it is sure there is one. */
  account: Exclude<AccountKind, "none"> | null;
  /** The statistic the model reads in the message, when it is firm about it. The words that name one go first. */
  statistic: Exclude<StatisticKind, "none"> | null;
  /** The operations the model reads stacked on what the message names, the one closest to the series first. The words that name them go first. */
  layers: LayerOp[];
}

/** The series the listed everyday names ("reservas", "inflación") stand for. */
const EVERYDAY_SERIES = new Set(TOPICS.flatMap((topic) => [...(topic.refs ?? []), ...(topic.prefer ?? [])]).flatMap(seriesRefIds));

const FREQUENCY_ORDER: Record<Frequency, number> = { D: 0, M: 1, Q: 2, S: 3, A: 4 };
/** What a candidate for a pair loses for sharing the subject of a chosen series, and for being slower than it. */
const PAIR_PENALTY = 0.15;

/** How sure the model has to be for the guide to take its word. Below these the fixed vocabulary decides. */
const HINT_FLOOR = { kind: 0.55, count: 0.6, event: 0.5, mark: 0.8, transform: 0.9, flow: 0.5, together: 0.6, firm: 0.9, narrower: 0.8, doubt: 0.2, offer: 0.4, account: 0.6, statistic: 0.8, series: { each: 0.5, families: 0.15 } } as const;

function hintFrom(decision: DecisionAnswers, shape: ShapeAnswers | null = null): Hint {
  const account = shape ? top(shape.account, HINT_FLOOR.account)?.key : undefined;
  let kind = top(decision.kind, HINT_FLOOR.kind)?.key ?? null;
  // A regression is a widget and a statistic at once. The reading builds it as the statistic.
  const statistic = kind === "regression" ? "regression" : shape?.statistic ? top(shape.statistic, HINT_FLOOR.statistic)?.key : undefined;
  if (kind === "regression") kind = null;
  if (!kind) {
    // A cross, a scatter and a correlation are one request seen three ways. Split among them, the model is still sure it is one of them.
    const pair = (["scatter", "cross", "correlation"] as const).map((key) => ({ key, p: decision.kind[key] ?? 0 })).sort((a, b) => b.p - a.p);
    if (pair.reduce((sum, item) => sum + item.p, 0) >= HINT_FLOOR.kind && pair[0]) kind = pair[0].key;
  }
  // "Diagrama de la deuda del Tesoro": split on what kind of widget it is, the model is still firm about which money route.
  const route = top(decision.flow, HINT_FLOOR.firm - 0.1);
  if (!kind && route && route.key !== "none" && (decision.kind.flow ?? 0) >= HINT_FLOOR.doubt) kind = "flow";
  const count = top(decision.count, HINT_FLOOR.count)?.key;
  const event = top(decision.event, HINT_FLOOR.event)?.key;
  const mark = top(decision.mark, HINT_FLOOR.mark)?.key;
  const transform = top(decision.transform, HINT_FLOOR.transform)?.key;
  const flow = top(decision.flow, HINT_FLOOR.flow)?.key;
  const floor = HINT_FLOOR.series[decision.plan];
  // The account gives way to what else the model is sure of. A stack shows the parts a sum would add up ("…y Leliq, apilado"),
  // and two series set against each other are a cross unless it is firm that they make one figure ("riesgo país contra el CCL, puntos").
  const pairKind = kind === "cross" || kind === "scatter" || kind === "correlation";
  const unsure = account != null && pairKind && (shape?.account[account] ?? 0) < HINT_FLOOR.firm;
  const reads = account && account !== "none" && !(account === "sum" && mark === "stack") && !unsure ? account : null;
  return {
    kind: kind === "edit" || kind === "other" ? null : kind,
    count: count != null ? Number(count) : null,
    candidates: Object.entries(decision.series)
      .filter(([, p]) => p >= floor)
      .map(([id, p]) => ({ id, p }))
      // Two sources often publish one figure, and the model is as sure of both. The one the everyday names point to goes first.
      .sort((a, b) => b.p + (EVERYDAY_SERIES.has(b.id) ? 0.08 : 0) - (a.p + (EVERYDAY_SERIES.has(a.id) ? 0.08 : 0)) || a.id.localeCompare(b.id)),
    sureness: decision.series,
    event: event && event !== "none" && eventById(event) ? event : null,
    mark: mark && mark !== "unspecified" ? mark : null,
    // Only a common base: the other readings are named by fixed words ("interanual", "acumulado").
    transform: transform === "index" ? "index" : null,
    flow: flow && flow !== "none" ? flow : null,
    together: decision.together >= HINT_FLOOR.together,
    answer: decision.kind.answer ?? 0,
    kindSure: kind ? (decision.kind[kind] ?? 0) : 0,
    noAccount: (shape?.account.none ?? 0) >= HINT_FLOOR.firm,
    accountDoubted: unsure && account && account !== "none" ? account : null,
    account: reads,
    statistic: statistic && statistic !== "none" ? statistic : null,
    layers: modelLayers(shape),
  };
}

const LAYER_OF_KIND: Record<Exclude<LayerKind, "none">, LayerOp> = { "moving-average": "ma", "rolling-sum": "sum", yoy: "yoy", change: "pct", points: "diff", log: "log", lag: "lag", cumulative: "cumsum" };

/** The operations the model is firm about, innermost first. A second one counts only on top of a first. */
function modelLayers(shape: ShapeAnswers | null): LayerOp[] {
  const firm = (answers: Partial<Record<LayerKind, number>> | undefined): LayerOp | null => {
    const best = answers ? top(answers, HINT_FLOOR.statistic)?.key : undefined;
    return best && best !== "none" ? LAYER_OF_KIND[best] : null;
  };
  const inner = firm(shape?.inner);
  const outer = inner ? firm(shape?.outer) : null;
  return [inner, outer].filter((item): item is LayerOp => item != null && item !== undefined);
}

/** An operation that takes one series and gives one series. */
type LayerOp = "ma" | "sum" | "yoy" | "pct" | "diff" | "log" | "lag" | "cumsum" | "std" | "zscore" | "detrended";
interface Layer {
  op: LayerOp;
  /** The length the words give for this operation, in the unit they give it. Null when they give none. */
  length: string | null;
  at: number;
  /** Said once before each series of an account ("logaritmo de A menos logaritmo de B"): it goes on each series, not on the account. */
  each?: boolean;
  /** The step of a change, as the words give it: the "mensual" of a daily series is a change over a month of sessions. */
  step?: string;
  /** The words say the change is a percentage ("variación porcentual", "% change", "retorno"). */
  percent?: boolean;
}

/** The step a change is measured over, when the words name one. */
function stepIn(phrase: string): string | null {
  // "Variación de 3 meses": the step is the length the words give.
  const given = new RegExp(`\\d{1,3}[ -]?(?:${PERIOD_WORDS})`).exec(phrase);
  if (given) return given[0];
  if (/mensual|monthly|month[ -](?:over|to)[ -]month|mes a mes|mom|(?:el |al |the )?(?:mes|month)(?: anterior| previo| pasado)?$/.test(phrase)) return "1 meses";
  if (/trimestral|quarterly|trimestre|quarter/.test(phrase)) return "3 meses";
  if (/(?:ano|year)(?: anterior| previo| pasado)?$/.test(phrase)) return "12 meses";
  if (/(?:semana|week)(?: anterior| previa| pasada)?$/.test(phrase)) return "1 semanas";
  if (/(?:dia|rueda|day|session)(?: anterior| previo| previa| pasado| pasada)?$/.test(phrase)) return "1 dias";
  if (/semanal|weekly/.test(phrase)) return "1 semanas";
  if (/diari[oa]|daily|dia a dia|day[ -]to[ -]day/.test(phrase)) return "1 dias";
  return null;
}

/** "Diferencia contra el trimestre anterior", "change from the previous month": a difference, and the step it is taken over. */
const DIFF_FROM_BEFORE =
  "diferencias? (?:contra|con|respecto (?:de|a)|respecto del?|respecto al?|frente a|frente al|sobre) (?:el |la |al )?(?:trimestre|mes|dia|ano|semana|rueda|periodo|dato|valor) (?:anterior|previo|previa|pasado|pasada)|" +
  "(?:difference|change in points) (?:from|versus|vs|against|over) (?:the )?(?:previous|prior|last|preceding) (?:quarter|month|day|year|week|session|period)";
const WINDOW = `(?: ?(?:de|en|a|con|of|over|with)? ?(?:los |las |the )?(?:ultim[oa]s |last |past )?(\\d{1,3})[ -]?(?:${PERIOD_WORDS}))`;
/** Words that name one operation over a series. The text has no accents and no capitals, and the names of series are blanked out of it. */
const LAYER_WORDS: Array<[LayerOp, string]> = [
  ["ma", `(?:promedio|media)s? movil(?:es)?${WINDOW}?|(?:\\d{1,3})[ -](?:${PERIOD_WORDS}) (?:moving |rolling )?average|moving average${WINDOW}?|(?<!(?:su|sus|its|their) )(?:promedio|media) (?:de|a|en) \\d{1,3}[ -]?(?:${PERIOD_WORDS})|suavizad[oa]s?(?: con (?:una |un )?(?:media|promedio)(?: movil)?)?${WINDOW}?|smoothed(?: (?:over|with|by)(?: a)?(?: moving average)?)?${WINDOW}?`],
  ["sum", `(?:suma movil|sumas moviles|acumulad[oa]s?|suma acumulada|sumad[oa]s?|sumas?|sumando|summed|added up|totali[sz]ed)${WINDOW}|(?:\\d{1,3})[ -](?:${PERIOD_WORDS}) (?:rolling |moving |trailing )?sum|(?:rolling|moving|trailing) sum${WINDOW}?|trailing${WINDOW}`],
  ["cumsum", "acumulad[oa]s?|suma acumulada|sumas? corridas?|running sum|acumul(?:a|ar|ame|alo|ala|arlo|arla)l?[oa]?s?(?= |$)|acumulando|cumulative|running total|(?:ac)?cumulate (?:it|them|that)"],
  ["lag", `rezagad[oa]s?${WINDOW}|(?:corrid|desplazad|atrasad|desfasad)[oa]s?${WINDOW}(?: (?:para|hacia) atras)?|(?:rezagal|desfasal|atrasal|correl)[oa]s?${WINDOW}|shifted(?: back)?(?: by)?${WINDOW}|(?:con )?(?:un )?rezago${WINDOW}|con (?:\\d{1,3})[ -]?(?:${PERIOD_WORDS}) de rezago|lagged(?: by)?${WINDOW}|(?:\\d{1,3})[ -](?:${PERIOD_WORDS}) lag`],
  ["yoy", "variacion(?:es)? interanual(?:es)?|interanual(?:es)?|yoy|year[ -]over[ -]year(?: change| growth)?|year on year(?: change| growth)?|crecimiento interanual|contra el ano anterior"],
  [
    "pct",
    `variacion(?:es)? (?:de|a|en) \\d{1,3}[ -]?(?:${PERIOD_WORDS})|` +
      "variacion(?:es)? (?:mensual|diaria|trimestral|semanal|porcentual)(?:es)?|(?:rendimiento|retorno)s? (?:mensual|diario|trimestral|semanal)(?:es)?|cambios? (?:porcentual|mensual|diario|trimestral|semanal)(?:es)?|" +
      "percent(?:age)? changes?|(?:monthly|daily|quarterly|weekly) (?:percent(?:age)? |% )?(?:changes?|returns?)|month[ -](?:over|to|on)[ -]month(?: change)?|mes a mes|mom|retornos?|returns",
  ],
  ["diff", `variacion(?:es)? absolutas?|${DIFF_FROM_BEFORE}|diferencias?(?= del? logaritmo| de los logaritmos| of (?:the )?logs?)|(?<=(?:y|e|and|con|with) (?:su|sus|la|las|its|their|the) )(?:primeras? |first )?diferencias?(?! entre| con| contra| respecto| between| with)|(?<=(?:y|e|and) )diferenciad[oa]s?|(?<=(?:and|then) )differenced|primeras? diferencias?|log[- ]differences?|diferencias? (?:mensual|diaria|trimestral)(?:es)?|cambios? en puntos|first differences?|absolute changes?|changes? in points`],
  ["log", "logaritmos?|en logs?|logs? of|in logs?|log"],
  ["std", `(?:\\d{1,3})[ -](?:${PERIOD_WORDS}) (?:rolling |moving )?(?:volatility|standard deviation)|(?:volatilidad(?:es)?|desvio estandar|desviacion estandar|standard deviation|(?:rolling |moving )?volatility|(?:rolling |moving )?(?:std|stdev|std dev|st dev))${WINDOW}?`],
  ["zscore", `(?:\\d{1,3})[ -](?:${PERIOD_WORDS}) z[- ]?score|(?:z[- ]?scores?|puntaje z)${WINDOW}?`],
  ["detrended", "desvios? (?:respecto |con respecto )?(?:de |a |al |del )?(?:su |la )?tendencia|deviation from (?:its |the )?trend|detrended"],
];

/**
 * The operations a request stacks, the one applied first at the front. What stands before the first series is said
 * outside in ("media móvil de la variación interanual de X" is a mean of a change), and what stands after it is said
 * in the order it is done ("X interanual, suavizada 3 meses"), before anything said in front.
 */
function layersIn(text: string, firstName: number): { layers: Layer[]; rest: string } {
  const source = numberWords(text);
  let masked = source;
  const found: Array<Layer & { end: number }> = [];
  for (const [op, pattern] of LAYER_WORDS) {
    const words = new RegExp(`(?:^|[^a-z0-9])(${pattern})(?![a-z0-9])`);
    const match = words.exec(masked);
    if (!match || found.some((layer) => layer.op === op)) continue;
    const phrase = match[1] ?? "";
    const at = match.index + match[0].length - phrase.length;
    const length = new RegExp(`\\d{1,3}[ -]?(?:${PERIOD_WORDS})`).exec(phrase)?.[0] ?? null;
    const step = op === "pct" || op === "diff" ? stepIn(phrase) : null;
    masked = `${masked.slice(0, at)}${" ".repeat(phrase.length)}${masked.slice(at + phrase.length)}`;
    // Said again further on, it is said of each series: "logaritmo del blue menos logaritmo del oficial".
    const again = words.exec(masked);
    const repeated = again?.[1] ?? "";
    if (again) {
      const where = again.index + again[0].length - repeated.length;
      masked = `${masked.slice(0, where)}${" ".repeat(repeated.length)}${masked.slice(where + repeated.length)}`;
    }
    const percent = op === "pct" && /porcentual|percent|%|retorno|rendimiento|returns?/.test(phrase);
    found.push({ op, length, at, end: at + phrase.length, ...(again ? { each: true } : {}), ...(step ? { step } : {}), ...(percent ? { percent } : {}) });
  }
  // "La volatilidad de los retornos de X en 20 ruedas": a length said apart, at the end, is the window's when one window has none.
  const open = found.filter((layer) => layer.length == null && (layer.op === "ma" || layer.op === "sum" || layer.op === "std" || layer.op === "zscore"));
  // "Media móvil de cuatro": a count with no unit is in the periods of the series.
  for (const layer of open) {
    const bare = /^ (?:de|of|a|en|con) (\d{1,3})(?= *(?:,|$)| (?:y|e|and|del?|of|sobre|para) )/.exec(masked.slice(layer.end));
    if (!bare?.[1] || Number(bare[1]) < 2) continue;
    layer.length = `${bare[1]} periodos`;
    masked = `${masked.slice(0, layer.end)}${" ".repeat(bare[0].length)}${masked.slice(layer.end + bare[0].length)}`;
  }
  // "Volatilidad móvil de un mes", "desvío móvil anual": one period, said without a number, right after the window.
  for (const layer of open.filter((item) => item.length == null)) {
    const after = masked.slice(layer.end);
    const one = new RegExp(`^(?: (?:${WINDOW_WORD}))? (?:de |del |of |over |en |a )?((?:un|una|a|one|\\d{1,3})[ -](?:${PERIOD_WORDS}))(?![a-z0-9])`).exec(after);
    // The adjective counts beside the word for a window, in the layer's own words or right after them: "volatilidad móvil anual".
    const windowSaid = new RegExp(`(?:^| )(?:${WINDOW_WORD})$`).test(source.slice(layer.at, layer.end));
    const adjective = one ? null : new RegExp(`^${windowSaid ? "" : ` (?:${WINDOW_WORD})`} (${PERIOD_ADJECTIVE})(?![a-z0-9])`).exec(after);
    const words = one ?? adjective;
    if (!words?.[1]) continue;
    layer.length = one ? words[1] : `ventana ${words[1]}`;
    masked = `${masked.slice(0, layer.end)}${" ".repeat(words[0].length)}${masked.slice(layer.end + words[0].length)}`;
  }
  const stillOpen = open.filter((layer) => layer.length == null);
  const apartLength =
    new RegExp(`(?:^| )(?:en|a|con|over|in|within|ventana de|window of) (\\d{1,3}[ -]?(?:${PERIOD_WORDS}))(?![a-z0-9])`).exec(masked) ??
    // "Rolling std of Brent monthly returns, 12 months": the length alone after a comma, at the end.
    new RegExp(`, (\\d{1,3}[ -]?(?:${PERIOD_WORDS}))\\s*$`).exec(masked);
  if (stillOpen.length === 1 && stillOpen[0] && apartLength?.[1] && !/(?:ultim[oa]s|last|past|hace|desde|from|since)\s*$/.test(masked.slice(0, apartLength.index))) {
    stillOpen[0].length = apartLength[1];
    const where = apartLength.index + apartLength[0].length - apartLength[1].length;
    masked = `${masked.slice(0, where)}${" ".repeat(apartLength[1].length)}${masked.slice(where + apartLength[1].length)}`;
  }
  const placed = [...found].sort((a, b) => a.at - b.at);
  // "La variación interanual y la mensual de X" names two readings side by side, not one inside the other.
  const beside = placed.some((layer, position) => {
    const next = placed[position + 1];
    return next != null && /^\s*,?\s*(?:y|e|o|and|or|vs|versus|contra)\s+(?:la |el |las |los |the |su |its )?$/.test(source.slice(layer.end, next.at));
  });
  if (beside) return { layers: [], rest: masked };
  // After a comma, an operation is said of the whole phrase before it: "acumulado de 12 meses de X, variación interanual".
  // So is one said "después" or "encima": "variación de 3 meses de X y después rezagala un mes".
  // So is one said of "it": "el logaritmo de X y su diferencia" takes the difference of the logarithm.
  const later = (layer: Layer) =>
    /(?:^| )(?:despues|luego|encima|then|afterwards|on top)(?: de eso| of that)?,? (?:[a-z]+ ){0,2}$/.test(source.slice(Math.max(0, layer.at - 40), layer.at)) ||
    /(?:^| )(?:y|e|and) (?:su|sus|its|their) (?:primeras? |first )?$/.test(source.slice(Math.max(0, layer.at - 24), layer.at));
  const apart = (layer: Layer) => layer.at > firstName && (source.slice(firstName, layer.at).includes(",") || later(layer));
  // After the series an operation "of" the next one still wraps it: "YPF: la media móvil de 50 ruedas del rendimiento diario".
  const wraps = (outer: { end: number }, inner: { at: number }) => /^\s*(?:de|del|de la|de su|de sus|de los|de las|of|of the|of its|of their)\s*$/.test(source.slice(outer.end, inner.at));
  const runs: Array<Array<Layer & { end: number }>> = [];
  for (const layer of placed.filter((item) => item.at > firstName && !apart(item))) {
    const run = runs[runs.length - 1];
    const last = run?.[run.length - 1];
    if (run && last && wraps(last, layer)) run.push(layer);
    else runs.push([layer]);
  }
  const attached = runs.flatMap((run) => [...run].reverse());
  const before = placed.filter((layer) => layer.at <= firstName).reverse();
  return { layers: [...attached, ...before, ...placed.filter(apart)].map(({ end: _end, ...layer }) => layer), rest: masked };
}

/**
 * The operations each side of a cross names for itself: "la variación interanual del EMAE contra la variación mensual
 * del dólar". Null unless the message names two series, a word sets them against each other, and each side names
 * operations of its own that differ from the other's. One side alone is left to the reading that was there: "variación
 * interanual de X contra Y" says it of both.
 */
function sideLayers(raw: string, index: SeriesIndex): Array<{ id: string; layers: Layer[] }> | null {
  const kept = raw.split(",").map(normalizeText).join(" , ");
  const named = findNames(kept, index)
    .hits.filter((hit) => (hit.topic.refs ?? []).length === 1)
    .sort((a, b) => a.index - b.index);
  const [first, second] = named;
  if (named.length !== 2 || !first || !second) return null;
  const blank = named.reduce((current, hit) => `${current.slice(0, hit.index)}${" ".repeat(hit.end - hit.index)}${current.slice(hit.end)}`, kept);
  // The words of an operation are blanked before the connector is looked for: "suavizada con una media" sets nothing against anything.
  const between = layersIn(blank, first.index).rest.slice(first.end, second.index);
  const connector = /(?:^| )(contra|versus|vs|against|frente a|frente al|respecto del?|respecto al?|junto al?|junto con|al lado del?|next to|alongside|together with|beside)(?= |$)/.exec(between) ?? /(?:^| )(con|with|y|e|and)(?= |$)/.exec(between);
  if (!connector) return null;
  const cut = first.end + connector.index;
  const after = cut + connector[0].length;
  const sides = [layersIn(blank.slice(0, cut), first.index).layers, layersIn(blank.slice(after), second.index - after).layers].map((layers) => layers.filter((layer) => layer.op !== "lag"));
  const [left, right] = sides;
  if (!left || !right || left.length === 0 || right.length === 0) return null;
  const said = (layers: Layer[]) => layers.map((layer) => `${layer.op}:${layer.length ?? ""}:${layer.step ?? ""}`).join(",");
  if (said(left) === said(right)) return null;
  const idOf = (hit: (typeof named)[number]) => seriesRefIds((hit.topic.refs ?? [])[0] as SeriesRef)[0] ?? "";
  return [
    { id: idOf(first), layers: left },
    { id: idOf(second), layers: right },
  ];
}

/** "Como porcentaje de": what divides an account, read in text without accents. */
const SHARE_WORDS = /(?:como|en) (?:porcentaje|%|proporcion|por ciento|fraccion) del?|as (?:a )?(?:share|percentage|percent|%|fraction) of/;

/** How long a smoothing window is when the request gives none. */
const DEFAULT_SMOOTH: Record<Frequency, number> = { D: 20, M: 12, Q: 4, S: 2, A: 3 };

/**
 * One series written as several operations, one inside another: the formula nobody listed. Null with fewer than two
 * operations, which the readings that were already there take, except a logarithm, which had none.
 */
function composePlan(
  layers: Layer[],
  refs: SeriesRef[],
  context: AssistantContext,
  span: WidgetSpan | null,
  numerator = false,
): { drafts: WidgetDraft[]; line: string } | null {
  const { index, locale } = context;
  const t = T[locale];
  const drawn = refs.slice(0, 4);
  // A formula is computed on the calendar of its least frequent series: a daily amount over the monthly price index is monthly.
  const frequency = coarsest(drawn.flatMap((ref) => seriesRefIds(ref).map((id) => index.get(id)?.frequency ?? "D")));
  // One change with no step of its own is the reading that was already there.
  const only = layers.length === 1 ? layers[0] : undefined;
  if (only && (only.op === "pct" || only.op === "diff") && !only.each && (only.step ? (periodsIn(only.step, frequency) ?? 1) : 1) <= 1) return null;
  const series = drawn.map((ref) => composeRef(layers, ref, context, frequency, numerator));
  const kept = series.filter((item): item is { expr: string; label: string } => item != null);
  if (kept.length === 0 || kept.length !== series.length) return null;
  return { drafts: [{ kind: "chart", series: kept, mark: "line", ...(span ? { span } : {}) }], line: t.statistic(kept.map((item) => item.label).join("; ")) };
}

/** One series, or one account, with the operations written around it, the first one innermost. Null when the result is not a formula. */
function composeRef(layers: Layer[], ref: SeriesRef, context: AssistantContext, frequency: Frequency, numerator = false): { expr: string; label: string } | null {
  const { index, locale } = context;
  const t = T[locale];
  const unit = PERIOD_NAMES[locale][frequency];
  const names = t.layerOps;
  let expr = refFormula(ref);
  let label = refTitle(index, ref);
  // What the series is by the time an operation reads it: a level, or already a change.
  let changed = /porcentaje|percent|%|puntos|tasa/.test(normalizeText(refUnit(index, ref))) || !positive(index, ref);
  // "Acumulado de 12 meses de A menos B, como porcentaje de C": the operations are said of what is divided, not of the share.
  const share = numerator && "expr" in ref ? /^(\(.+\)|\[[^\]]+\]) \/ (\[[^\]]+\]|\(.+\)) \* 100$/.exec(ref.expr) : null;
  if (share) expr = share[1] ?? expr;
  // A published rate in percent: the tasa BADLAR, the tasa de política. An index in points (the riesgo país) is not one.
  const rate = "id" in ref && /porcentaje|percent|%|tasa|tna|tea/.test(normalizeText(refUnit(index, ref))) && /tasa|rate|rendimiento|yield/.test(normalizeText(refTitle(index, ref)));
  const write = (layer: Layer, inner: string): { expr: string; name: string } => {
    const asked = layer.length ? periodsIn(layer.length, frequency, layer.op !== "lag") : null;
    const periods = (fallback: Record<Frequency, number>) => Math.min(400, Math.max(2, asked ?? fallback[frequency]));
    const windowed = (n: number) => `${names[layer.op]} (${n} ${unit})`;
    if (layer.op === "ma" || layer.op === "sum") {
      const n = periods(layer.op === "ma" ? DEFAULT_SMOOTH : DEFAULT_WINDOW);
      return { expr: `${layer.op}(${inner}, ${n})`, name: windowed(n) };
    }
    if (layer.op === "lag") {
      const n = Math.min(400, Math.max(1, asked ?? 1));
      return { expr: `lag(${inner}, ${n})`, name: windowed(n) };
    }
    if (layer.op === "std") {
      const n = periods(DEFAULT_WINDOW);
      // A level moves in percent. What is already a change, a rate or a balance is measured as it is.
      return { expr: `std(${changed ? inner : `pct(${inner})`}, ${n})`, name: windowed(n) };
    }
    if (layer.op === "zscore") {
      const n = periods(DEFAULT_NORMAL);
      return { expr: `zscore(${inner}, ${n})`, name: windowed(n) };
    }
    if (layer.op === "detrended") return { expr: changed ? `(${inner} - trend(${inner}))` : `((${inner} / exp(trend(log(${inner}))) - 1) * 100)`, name: names.detrended };
    if (layer.op === "pct" || layer.op === "diff") {
      // "La variación diaria de la tasa" is read in points: a rate that goes from 30% to 33% moved three points, not ten percent.
      // "Variación porcentual" and "% change" keep the percentage.
      const op = layer.op === "pct" && !layer.percent && rate && inner === refFormula(ref) ? "diff" : layer.op;
      // "Variación mensual" of a daily series is a change over a month of sessions, not over one session.
      const n = layer.step ? Math.min(400, periodsIn(layer.step, frequency) ?? 1) : 1;
      if (n > 1) return { expr: op === "pct" ? `change(${inner}, ${n})` : `(${inner} - lag(${inner}, ${n}))`, name: windowed(n) };
      return { expr: `${op}(${inner})`, name: names[op] };
    }
    return { expr: `${layer.op}(${inner})`, name: names[layer.op] };
  };
  // What is said of each series goes on each one first.
  for (const layer of layers.filter((item) => item.each)) {
    let name = "";
    expr = expr.replace(/\[[^\]]+\]/g, (series) => {
      const written = write(layer, series);
      name = written.name;
      return written.expr;
    });
    label = t.layerEach(name, label);
  }
  const applied: string[] = [];
  for (const layer of layers.filter((item) => !item.each)) {
    const written = write(layer, expr);
    expr = written.expr;
    applied.push(written.name);
    if (!share) label = t.layerPlain(written.name, label);
    if (layer.op !== "ma" && layer.op !== "sum" && layer.op !== "lag" && layer.op !== "cumsum") changed = true;
  }
  if (share) {
    expr = `${expr} / ${share[2]} * 100`;
    label = t.layerShare(applied.reverse().join(locale === "es" ? " de " : " of "), label);
  }
  const parsed = parseFormula(expr);
  return parsed.ok ? { expr: parsed.text, label } : null;
}

/** Words that name a statistic. The text they are read in has no accents and no capitals. The narrower names go first. */
const STATISTIC_WORDS: Array<[Exclude<StatisticKind, "none">, string]> = [
  [
    "moving-correlation",
    // "Correlación a 90 ruedas", "60-session correlation": a correlation with a window is one that moves. "En los últimos 90 días" is a range.
    "correlacion(?:es)?(?: (?!ultim|rezag|desfas|adelant)[a-z]+){0,6} (?:a|en|con ventanas? de|en ventanas? de) \\d{1,3} (?:ruedas|dias|meses|semanas|trimestres)(?! (?:de |of )?(?:rezago|desfase|adelanto|lag))|\\d{1,3}[- ](?:day|session|month|week|quarter)s? correlation|correlation(?: (?!last|past)[a-z]+){0,6} (?:over|in|on|with)(?: an?)? \\d{1,3}[- ](?:day|session|month|week|quarter)s?(?: window)?|" +
      "correlacion(?:es)? (?:movil(?:es)?|rodante|en ventanas?|por ventanas?)|rolling correlation|moving correlation|como (?:fue )?(?:cambi|vari|evolucion)\\w* la correlacion|correlacion .{0,60}(?:a lo largo del tiempo|en el tiempo|ano a ano)|correlation .{0,60}over time"],
  ["regression", "regresion\\w*|regression|regress\\w*|minimos cuadrados|least squares|modelo lineal|linear model|cuanto (?:de|del) .{1,80} (?:explica|se explica)\\w{0,2}|explica\\w{0,3} .{1,80} (?:con|usando|a partir de|en funcion de) .{2,}|explica(?:me)?l[oa]s? (?:con|usando|por) .{2,}|en funcion del?|as a function of|regresa\\w* .{1,60} (?:contra|sobre)|how much of .{1,80} (?:is )?explained"],
  // "Sin el efecto de la inflación" asks for real terms, which is an account and not a fit.
  ["residual", "residuos?|residuals?|(?:sac\\w+|quit\\w+|descont\\w+) el efecto (?:del|de)(?! (?:la |los |el )?(?:inflacion|precios|ipc))|lo que (?:sobra|queda) de .{1,60} (?:despues de|una vez|al|si) (?:descont|sac|quit)\\w+|what is left of .{1,60} after|(?:sin el|descontando el|neto del|netos del|neta del) efecto (?:del|de)(?! (?:la |los |el )?(?:inflacion|precios|ipc))|limpi\\w+ del? efecto|controlando por|controlling for|net of the effect of|without the effect of"],
  ["detrended", "se desvi\\w+ de (?:su |la )?tendencia|(?:menos|minus) (?:su |la |its |the )(?:tendencia|trend)|(?:desvio|brecha|distancia)s? (?:respecto |con respecto |contra |frente )?(?:de |a |al |del )?(?:la |su )?tendencia|(?:respecto|contra|frente a|versus|vs) (?:de |a )?(?:la |su )tendencia|sin (?:la |su )?tendencia|detrend\\w*|deviation from (?:its |the )?trend|(?:against|relative to|versus|vs) (?:its |the )?trend"],
  ["projection", "proyect\\w+|proyeccion\\w*|extrapol\\w+|hacia donde va|a donde va|adonde va|donde (?:va a )?termin\\w+|si sigue (?:asi|a este ritmo|igual)|extende\\w* la tendencia|extend\\w* the trend|where is .{1,60} headed|project(?:s|ed|ing|ion|ions)?"],
  ["trend", "tendencias?|trend ?lines?|trends?"],
  ["zscore", "z[- ]?scores?|puntaje z|cuantos desvios|desvios? (?:estandar )?(?:respecto |con respecto )?(?:de|a|al|del) (?:su |la |el )?(?:media|promedio)|que tan lejos .{1,60} de (?:su|lo) (?:promedio|media|normal)|how many standard deviations|how far .{1,60} from (?:its )?(?:average|mean|normal)"],
  ["volatility", "volatil\\w*|desvio estandar|desviacion estandar|standard deviation|que tanto se mueve|cuanto se mueve"],
  ["beta", "betas?|sensibilidad de .{1,60} (?:a|al|ante|respecto)|sensitivity of .{1,60} to|cuanto se mueve .{1,60} por cada"],
];

/** The statistic a request names in so many words. */
function statisticIn(text: string): Exclude<StatisticKind, "none"> | null {
  for (const [kind, pattern] of STATISTIC_WORDS) if (has(text, pattern)) return kind;
  return null;
}

/** Periods a window takes when the request gives none, by the calendar of the series. */
const DEFAULT_WINDOW: Record<Frequency, number> = { D: 60, M: 12, Q: 8, S: 6, A: 5 };
/** A z-score needs a longer memory than a volatility: what counts as normal is read over years. */
const SESSIONS_PER_YEAR = 250;
const DEFAULT_NORMAL: Record<Frequency, number> = { D: SESSIONS_PER_YEAR, M: 36, Q: 12, S: 8, A: 10 };
const DEFAULT_AHEAD: Record<Frequency, number> = { D: 60, M: 12, Q: 4, S: 2, A: 3 };
/** A correlation or a slope over a window needs more periods than a spread does to mean anything. */
const DEFAULT_TOGETHER: Record<Frequency, number> = { D: 60, M: 24, Q: 12, S: 8, A: 8 };
const PERIOD_NAMES: Record<AssistantLocale, Record<Frequency, string>> = {
  es: { D: "ruedas", M: "meses", Q: "trimestres", S: "semestres", A: "años" },
  en: { D: "sessions", M: "months", Q: "quarters", S: "half-years", A: "years" },
};

/**
 * "6 meses", "dos años", "90 días" as periods of a calendar: a year is twelve
 * months of a monthly series and four quarters of a quarterly one. Null when
 * the request gives no length.
 */
/** The word that says a statistic is read over a window that moves. No accents. */
const WINDOW_WORD = "movil(?:es)?|rodante|rolling|moving|ventana|window";
const PERIOD_ADJECTIVE = "anual|annual|yearly|trimestral|quarterly|mensual|monthly|semanal|weekly";

function periodsIn(text: string, frequency: Frequency, counted = false): number | null {
  const match = new RegExp(`(\\d{1,3})[\\s-]*(${PERIOD_WORDS})(?![a-z0-9])`).exec(numberWords(text));
  // One period said without a number: "de un mes", "over a quarter", and the adjective beside the word for a
  // window, "correlación móvil anual", "rolling quarterly beta". The adjective alone is a reading ("variación
  // mensual") or part of a name ("inflación mensual"), so it only counts next to that word.
  const one = match
    ? null
    : (/(?:^| )(?:un|una|1|a|one)[ -](ano|year|trimestre|quarter|mes|month|semana|week)(?: |$)/.exec(text)?.[1] ??
      new RegExp(`(?:^| )(?:${WINDOW_WORD}) (${PERIOD_ADJECTIVE})(?: |$)`).exec(text)?.[1] ??
      new RegExp(`(?:^| )(${PERIOD_ADJECTIVE}) (?:${WINDOW_WORD})(?: |$)`).exec(text)?.[1] ??
      null);
  const said = one ? (/^(?:ano|year|anual|annual|yearly)/.test(one) ? "ano" : /^(?:trimestr|quarter)/.test(one) ? "trimestre" : /^(?:mes|month|mensual)/.test(one) ? "mes" : "semana") : "";
  const unit = match?.[2] ?? (said === "semana" ? said : "");
  const single = said === "ano" ? 12 : said === "trimestre" ? 3 : said === "mes" ? 1 : null;
  const count = match ? Number(match[1]) : 1;
  if (!match && !said) return null;
  // Everything is brought to months first, or to days for what is counted in days.
  const inDays = /^(?:dias?|days?|ruedas?|sessions?|semanas?|weeks?)/.test(unit);
  const days = inDays ? count * (/^(?:semanas?|weeks?)/.test(unit) ? 7 : 1) : 0;
  const months = single ?? (/^(?:anos?|years?)/.test(unit) ? count * 12 : /^(?:trimestres?|quarters?)/.test(unit) ? count * 3 : /^(?:periodos|periods?)/.test(unit) ? Number.NaN : count);
  if (!inDays && Number.isNaN(months)) return count;
  const periods =
    frequency === "D"
      ? inDays
        ? // A week is five sessions. A window "de 20 días" counts observations, as a market average does. A lag or a span in
          // calendar days becomes sessions: five in seven.
          /^(?:semanas?|weeks?)/.test(unit) ? count * 5 : counted || /^(?:ruedas?|sessions?)/.test(unit) ? days : Math.round((days * 5) / 7)
        : // A month is 21 sessions. A year said as a year is 250, the round trading year a z-score reads by default.
          /^(?:anos?|years?)/.test(unit) || single === 12 ? Math.round((months / 12) * SESSIONS_PER_YEAR) : months * 21
      : (inDays ? days / 30 : months) / ({ M: 1, Q: 3, S: 6, A: 12 } as const)[frequency];
  return Math.max(1, Math.round(periods));
}

/** A series measured as a rate or a change. A race is drawn on a common base, which these do not have. */
const isRate = (meta: SeriesMeta) => /porcentaje|percent|%|puntos|tasa/.test(normalizeText(meta.unit));

/** "¿Le ganaron los sueldos a los precios?": two series raced against each other, which is one chart on a common base. */
const RACE_WORDS = "le gan\\w+|les gan\\w+|gan\\w+ (?:a|contra) |quien gano|super\\w+ a |corri\\w+ (?:de atras|por detras)|perdi\\w+ (?:contra|frente)|outpac\\w+|beat|beats|kept up with|keep up with|kept pace|keep pace|lag(?:ged|s)? behind";

/** The text a request is read in when its operations are followed one by one: numbers in digits, the commas kept. */
// What is said in brackets is an aside ("M2 (promedio 30 días)", "(tasa real a ojo)"): it names or glosses, and asks for nothing.
const composeText = (raw: string, asides = false): string =>
  numberWords(
    raw
      // For the check on operations left out, the words in brackets count: "…de su media de 63 ruedas (z-score)" names one.
      .replace(/\(([^()]*)\)/g, (_all, inside: string) => (asides && /^[\p{L} -]+$/u.test(inside) ? ` ${inside} ` : " "))
      // "Soja/maíz" is the soy over the maize: the sign stands apart, as the names on each side of it do.
      .replace(/(?<=[\p{L}\d])\/(?=\p{L})/gu, " / ")
      .split(",")
      .map(normalizeText)
      .join(" , "),
  )
    // "Over a week", "del último año": one period, said without a number.
    .replace(/(?<![a-z0-9])an? (?=(?:week|month|quarter|year|day|session)(?![a-z0-9]))/g, "1 ")
    .replace(/(?<![a-z0-9])(?:ultim[oa]|last|past) (?=(?:ano|mes|semana|trimestre|year|month|week|quarter)(?![a-z0-9]))/g, (word) => `${word}1 `)
    // "La brecha del CCL contra el MEP", "the ratio of gold to silver": an account of two series, said as "entre A y B".
    .replace(
      /(?<![a-z0-9])(brechas?|gaps?|spreads?|diferencias?|differences?|cocientes?|ratios?|relacion) (?:de |del |de la |de los |de las |of the |of )([a-z0-9 .-]{2,50}?) (?:contra|versus|vs|respecto (?:de|del|al?)|frente (?:a|al)|con(?! (?:una? )?(?:media|promedio|ventana|su|rezago|base))|against|over|to) /g,
      "$1 entre $2 y ",
    );

/**
 * The request read as operations stacked over series, to any depth (`compose.ts`), with the series its names mean.
 * Null when a name means several series or none the panel has: then the request is not one line to compute.
 */
/**
 * Words that ask for the whole map of money, the diagram that follows it across more than one step: between the
 * Treasury, the central bank, the reserves and the creditors. Without accents.
 */
const CIRCUIT_WORDS =
  "mapas? de(?:l| la)? (?:dinero|plata)|circuitos? de(?:l| la| los)? (?:dinero|plata|pesos|fondos)|circuito monetario|" +
  "como circulan? (?:el dinero|la plata|los pesos|los fondos)|(?:rutas?|recorrido|flujos?|camino) (?:complet[oa]s?|enter[oa]s?) de(?:l| la)? (?:dinero|plata)|" +
  "(?:dinero|plata|pesos|fondos)[a-z ]{0,30} entre el tesoro y el (?:bcra|banco central)|entre el tesoro,? el (?:bcra|banco central)[a-z, ]{0,30}(?:reservas|acreedores)|" +
  "money (?:map|circuit)|map of (?:the )?money|how (?:the )?money (?:circulates|moves|flows) (?:between|among|through)|money[a-z ]{0,30} between the treasury and the central bank";

/** The word that stands, in the text the composer reads, for the series a request points back at. It is in no title. */
const LEAD_WORD = "zzlead";
/** The same for the second of two series a request points back at ("la brecha entre ambos"). */
const SECOND_WORD = "zzother";

/**
 * A request as operations stacked to any depth. `lead` is the series the request points back at with "su": it is
 * read as if the request had named that series first ("su variación interanual" after a chart of the revenue).
 */
function composed(context: AssistantContext, raw: string, lead?: SeriesRef, second?: SeriesRef): { read: Composition; refs: SeriesRef[] } | null {
  if (!lead) return composedFrom(context, composeText(raw));
  const said = composeText(raw)
    .trim()
    .replace(/^(?:(?:y|and|then|luego|despues|tambien|also|por ultimo|al final|finally) )+/, "");
  if (second) {
    // "La brecha porcentual entre ambos", "su diferencia", "their ratio": an account of the two series pointed at.
    const pair = `entre ${LEAD_WORD} y ${SECOND_WORD}`;
    const between = said
      // "Entre sus variaciones interanuales la diferencia": the account said last is the same account said first.
      .replace(
        /^(?:entre|between) (?:sus|their) (.+?) (?:(?:la|el|las|los|the) )?((?:brecha|diferencia|cociente|ratio|gap|spread|difference)(?: porcentual| en %| en porcentaje| in %)?)$/,
        `$2 entre sus $1`,
      )
      // "La diferencia entre sus variaciones interanuales": the operation is of each, and the account is between the two.
      .replace(/(?:entre|between) (?:sus|their) (.+)$/, `entre $1 de ${LEAD_WORD} y ${SECOND_WORD}`)
      .replace(/(?:entre|between|de|of) (?:ambos|ambas|los dos|las dos|ellos|ellas|both|the two|them)(?![a-z0-9])/, pair);
    const theirs = /^(?:su|sus|its|their) (\S+)(?: (.+))?$/.exec(said);
    const texts = between !== said ? [between] : theirs ? [`${theirs[1]} ${theirs[2] ?? ""} ${pair}`, `${theirs[1]} ${pair} ${theirs[2] ?? ""}`] : [];
    for (const text of texts) {
      const read = composedFrom(context, text.replace(/\s+/g, " ").trim(), lead, false, second);
      const account = read?.read.functions.some((fn) => ["/", "-", "+", "*", "gap", "corr", "beta", "min", "max", "resid", "fit"].includes(fn)) ?? false;
      const both = read != null && read.read.series.every((item) => item.name == null) && read.read.series.some((item) => item.expr.includes(refFormula(lead)) && item.expr.includes(refFormula(second)));
      if (read && account && both && !read.read.pair && read.read.complete && read.read.unread.length === 0) return read;
    }
    return null;
  }
  // "Su variación interanual" is "la variación interanual de" the series pointed at. With a mark or dates after the
  // operation ("su variación interanual en barras desde 2023") the series reads better in front of it.
  const own = /^(?:su|sus|its|their) (.+)$/.exec(said);
  if (!own) {
    // "Cuánto cayó desde su máximo de un año", "mostrame cuánto se desvía de su tendencia": said of the series pointed
    // at, with the possessive further in. It reads as that series, a comma, and what is said of it.
    const read = composedFrom(context, `${LEAD_WORD} , ${said}`, lead);
    return read && read.read.series.length === 1 && read.read.series[0]?.name == null && read.read.complete && read.read.functions.length > 0 && read.read.unread.length === 0 ? read : null;
  }
  for (const text of [`${own[1]} ${context.locale === "es" ? "de" : "of"} ${LEAD_WORD}`, `${LEAD_WORD} ${own[1]}`]) {
    const read = composedFrom(context, text, lead);
    if (read && read.read.complete && read.read.functions.length > 0 && read.read.unread.length === 0) return read;
  }
  // "Su brecha con el oficial" is "la brecha entre" the series pointed at "y el oficial". A correlation, a slope or a
  // fit against another series is left to the reading that already takes the series before it.
  const against = /^((?:[a-z]+ ){0,2}?[a-z]+) (?:con|contra|respecto (?:de|a)|frente a|with|against|versus|vs|over|to) (.+)$/.exec(own[1] as string);
  if (against) {
    const between = context.locale === "es" ? `${against[1]} entre ${LEAD_WORD} y ${against[2]}` : `${against[1]} between ${LEAD_WORD} and ${against[2]}`;
    const read = composedFrom(context, between, lead, true);
    const statistic = read?.read.functions.some((fn) => ["corr", "beta", "resid", "fit"].includes(fn)) ?? false;
    if (read && !statistic && !read.read.pair && read.read.complete && read.read.functions.length > 0 && read.read.unread.length === 0) return read;
  }
  return null;
}

function composedFrom(context: AssistantContext, text: string, lead?: SeriesRef, others = false, second?: SeriesRef): { read: Composition; refs: SeriesRef[] } | null {
  const { index, locale } = context;
  const hits = [...findNames(text, index).hits]
    // "La inflación interanual del IPC núcleo": said of a price index, the word is an operation over that index and
    // not the published inflation series.
    .filter((hit, _at, all) => !(/^inflacion/.test(text.slice(hit.index, hit.end)) && /^ (?:de|del|de la) /.test(text.slice(hit.end)) && all.some((other) => other.index > hit.end && other.index <= hit.end + 8)))
    // "La brecha entre A y B" is an account of the two series it names, not the exchange gap the bare word stands for.
    .filter((hit) => !(hit.topic.keys[0] === "brecha" && /^ (?:(?:porcentual(?:es)?|en %|en porcentaje|%|percentage|percent) )?(?:entre|between) /.test(text.slice(hit.end))))
    // "On the US" is three words of a title and names nothing: a series is named by a word that carries something.
    .filter((hit) => !text.slice(hit.index, hit.end).split(" ").every(carriesNothing));
  // "La soja y el maíz en base 100, y la relación soja / maíz": a series said again is the same series, at its second place.
  for (const hit of [...hits]) {
    const said = text.slice(hit.index, hit.end);
    for (let at = text.indexOf(said, hit.end); at >= 0; at = text.indexOf(said, at + said.length)) {
      const end = at + said.length;
      const bounded = text[at - 1] === " " && (end === text.length || text[end] === " ");
      if (bounded && !hits.some((other) => at < other.end && end > other.index)) hits.push({ ...hit, index: at, end });
    }
  }
  hits.sort((a, b) => a.index - b.index);
  // What points back names nothing of its own: "su correlación con el blue" is read by the words, with both series.
  // With `others` the series pointed at stands first and the ones the request names come after it.
  const leadAt = text.indexOf(LEAD_WORD);
  if (lead ? (others ? hits.length === 0 || hits.some((hit) => hit.index < leadAt) : hits.length > 0) : hits.length === 0) return null;
  const refs: SeriesRef[] = [];
  const names: ComposeName[] = [];
  const named = (item: SeriesRef, at: number, end: number): ComposeName => {
    const unit = normalizeText(refUnit(index, item));
    return {
      at,
      end,
      expr: refFormula(item),
      title: refTitle(index, item),
      level: !/porcentaje|percent|%|puntos|tasa/.test(unit) && positive(index, item),
      rate: "id" in item && /porcentaje|percent|%|tasa|tna|tea/.test(unit) && /tasa|rate|rendimiento|yield/.test(normalizeText(refTitle(index, item))),
    };
  };
  if (lead) {
    if (!seriesRefIds(lead).every((id) => index.has(id))) return null;
    refs.push(lead);
    const at = text.indexOf(LEAD_WORD);
    names.push(named(lead, at, at + LEAD_WORD.length));
    // "La brecha entre ambos": the two series the request before drew, each at its place.
    const other = text.indexOf(SECOND_WORD);
    if (second && other >= 0) {
      if (!seriesRefIds(second).every((id) => index.has(id))) return null;
      refs.push(second);
      names.push(named(second, other, other + SECOND_WORD.length));
    }
  }
  for (const hit of hits) {
    const own = hit.topic.refs ?? [];
    const item = own[0];
    // "US 10 year yield" holds a second name that starts inside the first: the series is the one that started first.
    const before = names[names.length - 1];
    if (before && hit.index < before.end) {
      if (own.length === 1 && item && before.expr === refFormula(item)) before.end = Math.max(before.end, hit.end);
      continue;
    }
    if (own.length !== 1 || !item || !seriesRefIds(item).every((id) => index.has(id))) return null;
    // "El oficial mayorista": two of its names said together are the series said once.
    let end = hit.end;
    for (;;) {
      const more = hit.topic.keys.map(normalizeText).find((key) => text.startsWith(` ${key}`, end) && /^(?: |$)/.test(text.slice(end + 1 + key.length)));
      if (!more) break;
      end += 1 + more.length;
    }
    refs.push(item);
    names.push(named(item, hit.index, end));
  }
  // A formula is computed on the calendar of its least frequent series, and "en términos reales" brings the price index in.
  const deflated = has(text, "en terminos reales|reales?|deflactad\\w+|constantes|in real terms|deflated|inflation.adjusted") && index.has(SERIES.cpi);
  const frequency = coarsest([...refs.flatMap(seriesRefIds), ...(deflated ? [SERIES.cpi] : [])].map((id) => index.get(id)?.frequency ?? "D"));
  const calendar = (of: Frequency) => ({
    periods: (length: string, counted: boolean) => periodsIn(length, of, counted),
    defaults: {
      smooth: DEFAULT_SMOOTH[of],
      window: DEFAULT_WINDOW[of],
      normal: DEFAULT_NORMAL[of],
      together: DEFAULT_TOGETHER[of],
      year: { D: SESSIONS_PER_YEAR, M: 12, Q: 4, S: 2, A: 3 }[of],
    },
    unit: PERIOD_NAMES[locale][of],
  });
  const read = readComposition({
    text,
    names,
    locale,
    ...calendar(frequency),
    // A line among several is computed on the calendar of its own series. With the price index or the dollar brought
    // in by a word ("en términos reales"), which line it lands in is not known here, and the shared calendar stands.
    line: (at) => {
      if (deflated || has(text, "en dolares|in dollars|in usd")) return null;
      const ids = at.flatMap((place) => (refs[place] ? seriesRefIds(refs[place] as SeriesRef) : []));
      return ids.length > 0 ? calendar(coarsest(ids.map((id) => index.get(id)?.frequency ?? "D"))) : null;
    },
    deflator: index.has(SERIES.cpi) ? { expr: `[${SERIES.cpi}]`, title: "IPC" } : null,
    dollar: index.has(SERIES.wholesale) ? { expr: `[${SERIES.wholesale}]`, title: locale === "es" ? "dólar mayorista" : "wholesale dollar" } : null,
  });
  return read ? { read, refs } : null;
}

/** How a request reads as operations stacked to any depth, with the panel's own names. For the tests and the scripts that measure the guide. */
export function composition(context: AssistantContext, raw: string): Composition | null {
  return composed(context, raw)?.read ?? null;
}

/** The range of dates a request says beside an account: "…, últimos 3 meses", "… desde 2023". `rest` is the request without the words of the account. */
function rangeBeside(context: AssistantContext, rest: string, reply: AssistantReply, lines: string[]): void {
  const { state, today } = context;
  const dates = findDates(rest, today);
  const [first, second] = dates;
  const range =
    relativeRange(rest, today) ??
    (first && second
      ? { from: first.start, to: second.end }
      : first
        ? has(rest, "desde|since|from|a partir de")
          ? { from: first.start, to: today }
          : has(rest, "hasta|until|up to")
            ? { from: state.range.from, to: first.end }
            : null
        : null);
  if (!range) return;
  const clamp = (date: string) => (date < context.extent.from ? context.extent.from : date > context.extent.to ? context.extent.to : date);
  const from = clamp(range.from);
  const to = clamp(range.to);
  if (from < to && (from !== state.range.from || to !== state.range.to)) {
    reply.actions.push({ type: "setRange", from, to });
    lines.push(T[context.locale].range(from, to));
  }
}

/** The reply that draws a request read by `composed`: one chart of its lines, or its two series set against each other. */
function composedReply(context: AssistantContext, raw: string, deep: { read: Composition; refs: SeriesRef[] }): AssistantReply {
  const { index, locale } = context;
  const t = T[locale];
  const text = normalizeText(raw);
  const reply: AssistantReply = { text: "", actions: [], citations: [], understood: true, suggestions: [] };
  const lines: string[] = [];
  const series: SeriesRef[] = deep.read.series.map((item) => (item.name != null ? (deep.refs[item.name] as SeriesRef) : { expr: item.expr, label: item.label }));
  rangeBeside(context, deep.read.rest, reply, lines);
  const labels = deep.read.series.map((item) => item.label);
  if (deep.read.pair && series.length === 2) {
    const shared = { series, transform: "level" as const };
    reply.actions.push({ type: "addWidget", widget: { kind: "scatter", ...shared } }, { type: "addWidget", widget: { kind: "correlation", ...shared } });
    lines.push(t.composedPair(labels[0] ?? "", labels[1] ?? ""));
    return finish(reply, lines, context);
  }
  const marks = deep.read.series.map((item) => item.mark);
  const said = marks.filter((item): item is NonNullable<typeof item> => item != null);
  const mixed = series.length > 1 && said.length > 0 && new Set(marks.map((item) => item ?? "line")).size > 1;
  const kind = series.length === 1 && has(text, STAT_WORDS) ? "stat" : has(text, "tablas?|tables?") ? "table" : "chart";
  reply.actions.push({
    type: "addWidget",
    widget: {
      kind,
      series,
      ...(kind === "chart" ? { mark: mixed ? "line" : (said[0] ?? "line") } : {}),
      ...(kind === "chart" && mixed ? { marks: marks.map((item) => item ?? "line") } : {}),
      ...(series.length > 1 ? { span: 2 as const } : {}),
    },
  });
  lines.push(t.statistic(labels.join("; ")));
  if (deep.read.unread.length > 0) lines.push(t.unreadWords(deep.read.unread.map((word) => `«${word}»`).join(", ")));
  for (const item of deep.read.recounted) lines.push(t.recounted(`«${item.said}»`, item.unit));
  if (kind === "chart" && new Set(series.map((item) => refUnit(index, item))).size > 1) lines.push(t.panels);
  for (const other of deep.read.alternatives) {
    lines.push(t.otherReading(other.label));
    reply.suggestions.push(other.expr);
  }
  return finish(reply, lines, context);
}

/** What the widgets of a reply compute, as the names of functions and signs, to check it against what was asked. */
function computedBy(drafts: WidgetDraft[]): Set<string> {
  const have = new Set<string>();
  const walk = (node: FormulaNode): void => {
    if (node.type === "call") {
      have.add(node.name);
      node.args.forEach(walk);
    } else if (node.type === "binary") {
      have.add(node.op);
      walk(node.left);
      walk(node.right);
    } else if (node.type === "negate") walk(node.of);
  };
  for (const draft of drafts) {
    have.add(`kind:${draft.kind}`);
    if (draft.kind === "regression" && (draft.series ?? []).length > 2) have.add("kind:regression:many");
    if (draft.transform) have.add(`transform:${draft.transform}`);
    if (draft.lag) have.add("lag");
    if (draft.projection) have.add("trend");
    for (const item of draft.series ?? []) {
      if ("expr" in item) {
        const parsed = parseFormula(item.expr);
        if (parsed.ok) walk(parsed.node);
      } else if ("op" in item) have.add({ ratio: "/", diff: "-", sum: "+", product: "*" }[item.op]);
    }
  }
  return have;
}

/** Operations over a window: left out of a chart, the line drawn is another one and nothing on it says so. */
const WINDOWED = new Set(["ma", "sum", "std", "zscore", "lag", "high", "low", "corr", "beta"]);

/** Whether what was computed holds an operation the request named. */
function computes(have: Set<string>, fn: string): boolean {
  const fitted = have.has("kind:regression");
  if (fn === "square" || fn === "cube") return have.has("^");
  if (fn === "range") return have.has("high") && have.has("low");
  if (fn === "drawdown") return have.has("high");
  if (fn === "drawdownall") return have.has("cummax");
  // With two series the regression widget shows the fit and what it leaves. With more, "el residuo" is a line of its own.
  if (fn === "resid" || fn === "fit") return have.has(fn) || (fitted && !have.has("kind:regression:many"));
  if (fn === "log") return have.has("log") || have.has("transform:log");
  // The same computation as the widget writes it: a transform over the series.
  if (fn === "yoy" || fn === "index" || fn === "diff" || fn === "cumsum") return have.has(fn) || have.has(`transform:${fn}`);
  if (fn === "pct" || fn === "change") return have.has("pct") || have.has("change") || have.has("transform:pct") || have.has("transform:yoy") || have.has("yoy");
  if (fn === "gap" || fn === "real") return have.has("/");
  if (fn === "above") return have.has("/") || have.has("-");
  if (fn === "sum") return have.has("sum") || have.has("cumsum") || have.has("transform:cumsum");
  return have.has(fn);
}

/**
 * Phrases that ask for one operation and nothing else, beyond the words the composer holds to be unambiguous. A
 * drawing without that operation is another account: "el CCL en términos reales, rebasado a 100" drawn as the CCL in
 * base 100, "promediada a 21 ruedas" drawn without the average, "how much it changed versus a year earlier" drawn as
 * the sum alone. `fn` is checked with `computes`; "real" is any division (by the price index, as the guide writes it).
 */
const SAID_PLAINLY: Array<{ fn: string; said: RegExp }> = [
  { fn: "real", said: /(?<![a-z])(?:en terminos reales|a precios constantes|deflactad[oa]s?|in real terms|inflation[- ]adjusted)(?![a-z])/ },
  { fn: "index", said: /(?<![a-z])(?:rebasad[oa]s? a 100|rebased to 100|(?:en )?base 100|indexed to 100)(?![a-z0-9])/ },
  { fn: "ma", said: /(?<![a-z])(?:promediad[oa]s?|averaged)(?![a-z])/ },
  { fn: "yoy", said: /(?<![a-z])(?:contra (?:hace )?un ano(?: atras)?|contra el ano (?:pasado|anterior)|versus a year (?:earlier|ago|before)|compared (?:with|to) a year (?:earlier|ago))(?![a-z])/ },
  { fn: "change", said: /(?<![a-z])(?:cuanto (?:cambio|cambiaron|subio|subieron|aumento|aumentaron|vario|variaron|bajo|bajaron)|how much (?:it |they )?(?:changed|rose|grew|fell))(?![a-z])/ },
  { fn: "zscore", said: /(?<![a-z])(?:desviaciones? estandar|desvios? estandar|standard deviations?) (?:esta|estan|is|are|from|above|below|por (?:encima|debajo))(?![a-z])/ },
  { fn: "-", said: /(?<![a-z])minus(?![a-z])/ },
  // A gap is between two series: checked only when two were drawn.
  { fn: "gap", said: /(?<![a-z])gap(?![a-z])/ },
];

/**
 * The last check on a reply that draws: every operation the request names in so many words ("raíz cuadrada",
 * "máximo de 12 meses", "residuo") has to be in what was drawn. When one is not, the request is read again as
 * operations stacked to any depth, and if that does not hold it either, nothing is drawn and the reply says which
 * word was left out and what the rest amounts to. A chart of another account, shown as the one asked, is the worse answer.
 */
function nothingLeftOut(context: AssistantContext, raw: string, reply: AssistantReply): AssistantReply {
  const drafts = reply.actions.flatMap((action): WidgetDraft[] => (action.type === "addWidget" ? [action.widget] : []));
  if (!reply.understood || drafts.length === 0) return reply;
  const text = composeText(raw, true);
  const spans: ComposeName[] = findNames(text, context.index).hits.map((hit) => ({ at: hit.index, end: hit.end, expr: "", title: "", level: true, rate: false }));
  const said = operationsSaid(text, spans);
  // "Ventas en supermercados a precios constantes" is a title: words inside a series' name say no operation.
  // "El EMAE en términos reales" is a quantity already: drawn as it is, nothing was left out.
  const drawnIds = drafts.flatMap((draft) => (draft.series ?? []).flatMap(seriesRefIds));
  const pesos = drawnIds.some((id) => id !== SERIES.cpi && (countsPesos(context.index.get(id)) || isFxRate(context.index.get(id))));
  for (const plain of SAID_PLAINLY) {
    const match = plain.said.exec(text);
    if (!match || said.some((item) => item.fn === plain.fn)) continue;
    if (spans.some((span) => match.index < span.end && match.index + match[0].length > span.at)) continue;
    if (plain.fn === "real" && !pesos) continue;
    if (plain.fn === "gap" && new Set(drawnIds).size < 2) continue;
    said.push({ fn: plain.fn, word: match[0].trim() });
  }
  const have = computedBy(drafts);
  const missing = said.filter((item) => !computes(have, item.fn));
  const deep = composed(context, raw);
  if (missing.length === 0) {
    // No word was dropped that could mean one thing only. A window said after an account ("…, suavizada con media
    // móvil de 20 ruedas") can still be: when the whole sentence reads as stacked operations and one of them is
    // in nothing that was drawn, that reading is the one that answers the request.
    const lines = drafts.every((draft) => draft.kind === "chart" || draft.kind === "stat" || draft.kind === "table");
    if (!lines || !deep?.read.complete || !deep.read.whole || deep.read.pair) return reply;
    // Any operation, and not only one over a window: "the daily change of the fed funds rate" drawn as the rate is
    // another line too. A sign between two series is left to the reading that drew it.
    // What was drawn can hold an operation this reading did not see ("…de su media (z-score)", said in brackets):
    // then the drawing read more of the request, and stays.
    const beyond = [...have].some((key) => !/^(?:kind|transform):|^[-+*/^]$|^lag$|^trend$/.test(key) && !deep.read.functions.includes(key));
    if (beyond) return reply;
    const dropped = deep.read.functions.filter((fn) => (WINDOWED.has(fn) || !/^[-+*/^]$/.test(fn)) && !computes(have, fn));
    // "El EMAE, la desocupación y la variación mensual del IPC núcleo": an operation said of one line and drawn over all of them.
    const spread = deep.read.deep && deep.read.series.length > 1 && drafts.length === 1 && (drafts[0]?.transform ?? "level") !== "level" && deep.read.series.some((item) => item.name != null);
    // "El Brent medido en onzas de oro" drawn as the Brent and the gold: the account between them is in no widget.
    const signs = /^[-+*/^]$/;
    // Only when the series of the account were all drawn, each by itself: "reservas en dólares" drawn as the reserves
    // is the reading that knows they are in dollars already, and "el blue menos el blue" is no account.
    const drawnIds = new Set(drafts.flatMap((draft) => (draft.series ?? []).flatMap(seriesRefIds)));
    const accountIds = new Set(deep.refs.flatMap(seriesRefIds));
    const accountLost =
      deep.read.functions.some((fn) => signs.test(fn)) &&
      ![...have].some((key) => signs.test(key)) &&
      accountIds.size >= 2 &&
      [...accountIds].every((id) => drawnIds.has(id)) &&
      drafts.every((draft) => draft.kind === "chart");
    // "El blue en barras y encima su media móvil en línea": a mark said of each line, drawn as lines alike.
    const saidMarks = new Set(deep.read.series.map((item) => item.mark ?? "line"));
    const marksLost = deep.read.series.length > 1 && saidMarks.size > 1 && drafts.every((draft) => draft.kind === "chart" && draft.marks == null);
    // "Smoothed over a week": the same operations with another length, when the length drawn is one the request does not say.
    const shape = (expr: string) => expr.replace(/, \d+\)/g, ", n)");
    const lengths = (expr: string) => [...expr.matchAll(/, (\d+)\)/g)].map((match) => match[1] as string);
    const [onlyDraft] = drafts;
    const [onlyLine] = onlyDraft?.series ?? [];
    const [deepLine] = deep.read.series;
    const numbers = new Set(text.match(/\d+/g) ?? []);
    const lengthLost =
      drafts.length === 1 &&
      onlyDraft?.series?.length === 1 &&
      onlyLine != null &&
      "expr" in onlyLine &&
      deep.read.series.length === 1 &&
      deepLine != null &&
      deepLine.name == null &&
      onlyLine.expr !== deepLine.expr &&
      shape(onlyLine.expr) === shape(deepLine.expr) &&
      lengths(onlyLine.expr).some((length) => !numbers.has(length)) &&
      /(?<![a-z0-9])(?:semanas?|mes(?:es)?|trimestres?|anos?|weeks?|months?|quarters?|years?)(?![a-z0-9])/.test(text);
    if (accountLost || marksLost || lengthLost) return { ...composedReply(context, raw, deep), ...(reply.read ? { read: reply.read } : {}) };
    return dropped.length > 0 || spread || accountLost ? { ...composedReply(context, raw, deep), ...(reply.read ? { read: reply.read } : {}) } : reply;
  }
  if (deep?.read.complete) {
    const own = new Set(deep.read.functions);
    if (said.every((item) => computes(own, item.fn))) return { ...composedReply(context, raw, deep), ...(reply.read ? { read: reply.read } : {}) };
  }
  const t = T[context.locale];
  const built = drafts.flatMap((draft) => draft.series ?? []);
  const words = missing.map((item) => `«${item.word}»`).join(", ");
  return {
    text: t.leftOut(words, built.map((item) => refTitle(context.index, item)).join("; ") || "—"),
    actions: [],
    citations: [],
    understood: false,
    suggestions: built.length > 0 ? [built.map((item) => refFormula(item).replace(/^\((.*)\)$/, "$1")).join(", ")] : [...t.formulaExamples],
    ...(reply.read ? { read: reply.read } : {}),
  };
}

/**
 * "La media móvil de 3 meses y la de 12", "the 3-month and the 12-month moving averages", "sus medias de 20 y 50
 * ruedas": one average said with two lengths. The request is read with the first length, and the line it draws is
 * drawn again with the other, in the same chart.
 */
const LENGTH_UNITS_ES = "meses|mes|ruedas|dias|sesiones|semanas|trimestres|anos";
const LENGTH_UNITS_EN = "months?|days?|sessions?|weeks?|quarters?|years?";
const TWO_AVERAGES_ES = new RegExp(
  `(?<![a-z0-9])(sus |las |los |la |el |su )?(?:medias?|promedios?)(?: movil(?:es)?)? de (\\d+)(?: (${LENGTH_UNITS_ES}))? (?:y|e) (?:(?:la|el|las|los) )?(?:de )?(\\d+)(?: (${LENGTH_UNITS_ES}))?(?![a-z0-9])`,
);
const TWO_AVERAGES_EN = new RegExp(
  `(?<![a-z0-9])(?:the |its |their )?(\\d+)(?:[- ](${LENGTH_UNITS_EN}))? and (?:the )?(\\d+)[- ](${LENGTH_UNITS_EN}) (?:moving )?averages?(?![a-z0-9])`,
);
function twoLengths(raw: string): { text: string; first: number; other: number; unit: string } | null {
  const text = normalizeText(raw);
  const es = TWO_AVERAGES_ES.exec(text);
  if (es) {
    const [whole, article, a, unitA, b, unitB] = es;
    const unit = unitA ?? unitB ?? "";
    // "La de 20 ruedas y la de 3 meses": two units are two readings, and this one would scale one into the other.
    if (a === b || (unitA && unitB && unitA !== unitB)) return null;
    const lead = article === "sus " || article === "su " ? "su " : article ? "la " : "";
    return { text: text.replace(whole, `${lead}media movil de ${a}${unit ? ` ${unit}` : ""}`), first: Number(a), other: Number(b), unit };
  }
  const en = TWO_AVERAGES_EN.exec(text);
  if (en) {
    const [whole, a, unitA, b, unitB = ""] = en;
    const single = (unit: string) => unit.replace(/s$/, "");
    if (a === b || (unitA && single(unitA) !== single(unitB))) return null;
    const unit = single(unitB);
    return { text: text.replace(whole, `the ${a}-${unit} moving average`), first: Number(a), other: Number(b), unit: `${unit}s` };
  }
  return null;
}

function withOtherLength(context: AssistantContext, reply: AssistantReply, said: { first: number; other: number; unit: string }): AssistantReply {
  let added = false;
  const actions = reply.actions.map((action) => {
    if (added || action.type !== "addWidget") return action;
    const lines = action.widget.series ?? [];
    for (const line of lines) {
      if (!("expr" in line)) continue;
      const match = /^ma\((.+), (\d+)\)$/.exec(line.expr);
      if (!match || lines.length >= MAX_WIDGET_SERIES) continue;
      const drawnLength = Number(match[2]);
      // A length said in months on a daily series is drawn in sessions: the other length keeps the same ratio.
      const length = Math.max(1, Math.round((drawnLength * said.other) / said.first));
      const label = line.label?.replace(new RegExp(`(?<![0-9])${drawnLength}(?![0-9])`), String(length));
      added = true;
      return { ...action, widget: { ...action.widget, series: [...lines, { expr: `ma(${match[1]}, ${length})`, ...(label ? { label } : {}) }] } };
    }
    return action;
  });
  if (!added) return reply;
  const unit = said.unit ? ` ${said.unit}` : "";
  const note = context.locale === "es" ? `En el mismo gráfico sumé la misma media con ${said.other}${unit}.` : `The same chart also has that average over ${said.other}${unit}.`;
  return { ...reply, actions, text: `${reply.text}\n\n${note}` };
}

// ── Widgets of the panel, named and edited ─────────────────────────────────

/** The nouns a request names a kind of widget with, for an order about one that is on the panel. No accents. */
const KIND_WORDS: Array<{ pattern: string; kind: WidgetKind }> = [
  { pattern: "licitacion\\w*|colocacion\\w*|auctions?|placements?", kind: "auctions" },
  { pattern: "rutas?|sankey|grafos?|money routes?|mapa del dinero|money map", kind: "sankey" },
  { pattern: "dispersion|scatter\\w*", kind: "scatter" },
  { pattern: "correlac\\w+|correlat\\w+|matriz|matrix", kind: "correlation" },
  { pattern: "regresion(?:es)?|regressions?", kind: "regression" },
  { pattern: "antes y despues|before and after", kind: "event" },
  { pattern: "mapas? de calor|calendarios? de calor|heat ?maps?|heat calendars?", kind: "heatmap" },
  { pattern: "puente|cascada|bridge|waterfall", kind: "bridge" },
  { pattern: "perfil(?:es)? de vencimientos?|vencimientos|maturit\\w+", kind: "maturities" },
  { pattern: "compras (?:frente al?|contra(?: el)?|vs|versus) stock|purchases against (?:the )?stock|flujos|flows", kind: "flows" },
  { pattern: "definicion\\w*|definitions?", kind: "definitions" },
  { pattern: "simulacion\\w*|simulations?", kind: "simulation" },
  { pattern: "fuentes|sources", kind: "sources" },
  { pattern: "tablas?|tables?", kind: "table" },
  { pattern: "tarjetas?|indicador\\w*|tiles?|cards?|stats?|kpis?|numeritos?|numeros|numbers", kind: "stat" },
];
/** What "gráfico" and "chart" mean when they say which widget: the ones that draw, not a number, a table or a text. */
const DRAWN_KINDS: WidgetKind[] = ["chart", "scatter", "correlation", "regression", "event", "heatmap", "sankey", "auctions", "maturities", "simulation"];
const CHART_NOUN = "graficos?|graficas?|charts?|graphs?|plots?";
const WIDGET_NOUN = "widgets?|cuadros?|recuadros?|paneles|bloques?|elementos?|items?";
const KIND_NOUN = KIND_WORDS.map((entry) => entry.pattern).join("|");
const ANY_NOUN = `${CHART_NOUN}|${WIDGET_NOUN}|${KIND_NOUN}`;

/** Which widgets a noun can mean. Null when it means any of them. */
function kindsOf(noun: string | undefined): WidgetKind[] | null {
  if (!noun || has(noun, WIDGET_NOUN)) return null;
  const entry = KIND_WORDS.find((item) => has(noun, item.pattern));
  if (entry) return [entry.kind];
  return has(noun, CHART_NOUN) ? DRAWN_KINDS : null;
}

/** Places said with a word, from the start (1, 2…) or from the end (-1, -2…). */
const PLACE_WORDS: Array<[string, number]> = [
  ["antepenultim[oa]|third to last", -3],
  ["penultim[oa]|anteultim[oa]|second to last|next to last", -2],
  ["ultim[oa]|last", -1],
  ["primer(?:[oa])?|first", 1],
  ["segund[oa]|second", 2],
  ["tercer(?:[oa])?|third", 3],
  ["cuart[oa]|fourth", 4],
  ["quint[oa]|fifth", 5],
  ["sext[oa]|sixth", 6],
  ["septim[oa]|seventh", 7],
  ["octav[oa]|eighth", 8],
  ["noven[oa]|ninth", 9],
  ["decim[oa]|tenth", 10],
];
const PLACE_WORD = PLACE_WORDS.map(([pattern]) => pattern).join("|");
const PLACE_COUNT = `\\d{1,2}|${Object.keys(COUNT_WORDS).join("|")}`;
/**
 * What can follow a place for it to be the place of a widget: the end, or a word that goes on with the order. "Último
 * mes", "last 5 years", "último dato" and "primer trimestre" are none of these, so they never name a widget.
 */
const AFTER_PLACE = "(?= *$| (?:y|e|a|al|en|como|con|por|mas|todo|arriba|abajo|antes|despues|hasta|debajo|encima|and|to|in|as|with|by|wider|narrower|bigger|smaller|larger|full|above|below|before|after|up|down)(?![a-z0-9]))";

interface PlaceSaid {
  /** From the start when positive, from the end when negative. */
  at: number;
  count: number;
  kinds: WidgetKind[] | null;
  index: number;
  end: number;
}

/** The place a request names a widget by: "los últimos tres widgets", "el segundo gráfico", "la última", "chart 3". */
function placeIn(text: string): PlaceSaid | null {
  const make = (match: RegExpExecArray, at: number, count: number, noun: string | undefined): PlaceSaid => ({ at, count, kinds: kindsOf(noun), index: match.index, end: match.index + match[0].length });
  const counted = (word: string | undefined) => (word ? (COUNT_WORDS[word] ?? Number(word)) : 1);
  const edge = (source: string) => new RegExp(`(?<![a-z0-9])${source}`);
  // "Los últimos tres (widgets)", "the last three charts".
  const several = edge(`(?:(?:los|las|the) )?(ultim[oa]s|primer[oa]s|last|first) (${PLACE_COUNT})(?: (${ANY_NOUN})(?![a-z0-9])|${AFTER_PLACE})`).exec(text);
  if (several) return make(several, /^(?:ultim|last)/.test(several[1] ?? "") ? -1 : 1, counted(several[2]), several[3]);
  // "Los tres últimos (gráficos)".
  const turned = edge(`(?:(?:los|las|the) )?(${PLACE_COUNT}) (ultim[oa]s|primer[oa]s|last|first)(?: (${ANY_NOUN})(?![a-z0-9])|${AFTER_PLACE})`).exec(text);
  if (turned) return make(turned, /^(?:ultim|last)/.test(turned[2] ?? "") ? -1 : 1, counted(turned[1]), turned[3]);
  // "El último gráfico", "the second table". With no noun it needs its article: "por último" and "first" alone start a request.
  const one = edge(`(?:(?:el|la|al|del|the) )?(${PLACE_WORD}) (${ANY_NOUN})(?![a-z0-9])`).exec(text) ?? edge(`(?:el|la|al|del|the) (${PLACE_WORD})(?: one)?${AFTER_PLACE}`).exec(text);
  if (one) {
    const at = PLACE_WORDS.find(([pattern]) => new RegExp(`^(?:${pattern})$`).test(one[1] ?? ""))?.[1];
    if (at != null) return make(one, at, 1, one[2]);
  }
  // "El gráfico 3", "widget number 5".
  const numbered = edge(`(?:(?:el|la|al|del|the) )?(${CHART_NOUN}|${WIDGET_NOUN}|tablas?|tables?|tarjetas?|tiles?)(?: (?:numero|nro|n|number))? (\\d{1,2})(?! ?(?:${PERIOD_WORDS}|%|\\d|columnas?|columns?|series))(?![a-z0-9.,%/-])`).exec(text);
  return numbered ? make(numbered, Number(numbered[2]), 1, numbered[1]) : null;
}

interface Target {
  widgets: WidgetSpec[];
  /** How the request says which one. "none" when it says it in a way that finds nothing on the panel. */
  by: "title" | "place" | "series" | "kind" | "focus" | "touched" | "previous";
  /** The words name one widget and several fit: the reply asks which one, and changes none. */
  unsure?: boolean;
}

/** A widget said by pointing at it: "este gráfico", "hacelo", "make it wider". Without accents. */
const POINTS_AT_WIDGET =
  "est[eao]s?|es[eao]s?|aquel|aquella|it|this|that|these|those|them|(?:sac|quit|borr|elimin|pas|pon|hac|hace|mov|sub|baj|duplic|copi|clon|cambi|agrand|achic|ensanch|angost|ampli|reduc|titul|llam|renombr|convert|converti|dej|mostr|llev|mand|corr|proyect|extend|extende|extrapol|marc|dibuj)(?:a|e|i|ar|er|ir)?(?:me|se)?l[oae]s?";

/** The widgets a series named in a request is drawn by: as it is, or inside an account or a formula. */
function widgetsHolding(state: DashboardState, refs: SeriesRef[]): { exact: WidgetSpec[]; inside: WidgetSpec[] } {
  const keys = new Set(refs.map(seriesRefKey));
  const ids = new Set(refs.flatMap(seriesRefIds));
  const exact = state.widgets.filter((widget) => widget.series.some((item) => keys.has(seriesRefKey(item))));
  const inside = state.widgets.filter((widget) => !exact.includes(widget) && widget.series.some((item) => seriesRefIds(item).some((id) => ids.has(id))));
  return { exact, inside };
}

/** The widget the page has in focus, when it is still on the panel. */
const focused = (context: AssistantContext): WidgetSpec | undefined => (context.focus ? context.state.widgets.find((widget) => widget.id === context.focus) : undefined);

/**
 * The widgets a request is about. What it says comes first: a title, a place, a series, a kind. A request that points
 * ("hacelo más ancho") or says none of them is about the widget the request before it changed, then about the one in
 * focus, then about the one that shows what the message before drew.
 */
function targetOf(context: AssistantContext, text: string, implicit = true): Target | null {
  const { state, index } = context;
  const known = (id: string) => index.has(id);
  const titled = state.widgets
    .filter((widget) => widget.title != null && normalizeText(widget.title).length >= 4 && has(text, normalizeText(widget.title).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .sort((a, b) => (b.title ?? "").length - (a.title ?? "").length);
  if (titled[0]) return { widgets: titled.filter((widget) => normalizeText(widget.title ?? "") === normalizeText(titled[0]?.title ?? "")), by: "title" };

  const named = findNames(text, index);
  const refs = named.hits.flatMap((hit) => hit.topic.refs ?? []).filter((item) => seriesRefIds(item).every(known));
  // The words of a series' name are not a noun of a widget: "tasa de corte de las licitaciones", "índice de correlación".
  const unnamed = named.hits.reduce((current, hit) => ((hit.topic.refs ?? []).length > 0 ? `${current.slice(0, hit.index)}${" ".repeat(hit.end - hit.index)}${current.slice(hit.end)}` : current), text);
  const place = placeIn(unnamed.replace(/ +/g, " ").trim()) ?? placeIn(text);
  const fits = (kinds: WidgetKind[] | null) => (widget: WidgetSpec) => kinds == null || kinds.includes(widget.kind);
  if (place) {
    let pool = state.widgets.filter(fits(place.kinds));
    if (refs.length > 0) {
      const held = widgetsHolding(state, refs);
      pool = pool.filter((widget) => held.exact.includes(widget) || held.inside.includes(widget));
    }
    const widgets = place.at < 0 ? pool.slice(Math.max(0, pool.length + place.at - place.count + 1), pool.length + place.at + 1) : pool.slice(place.at - 1, place.at - 1 + place.count);
    return { widgets, by: "place" };
  }
  // "El widget de fuentes", "el gráfico de dispersión": the noun that says which kind goes before "widget" and "gráfico".
  const nounOf = (pattern: string) => new RegExp(`(?<![a-z0-9])(?:(los|las|todos|todas|all|both|ambos|ambas|el|la|un|una|the) )?(?:(?:los|las|the) )?(${pattern})(?![a-z0-9])`).exec(unnamed);
  const noun = nounOf(KIND_NOUN) ?? nounOf(ANY_NOUN);
  const kinds = kindsOf(noun?.[2]);
  const plural = has(text, "todos|todas|all|every|ambos|ambas|both") || (noun != null && (/^(?:los|las|todos|todas|all|both|ambos|ambas)$/.test(noun[1] ?? "") || /(?:s)$/.test(noun[2] ?? "")));
  if (refs.length > 0) {
    const held = widgetsHolding(state, refs);
    const exact = held.exact.filter(fits(kinds));
    const inside = held.inside.filter(fits(kinds));
    if (exact.length > 0) return { widgets: exact, by: "series" };
    if (inside.length > 0) return { widgets: inside, by: "series", ...(inside.length > 1 && !plural ? { unsure: true } : {}) };
    return { widgets: held.exact, by: "series" };
  }
  const points = has(text, POINTS_AT_WIDGET);
  if (noun && kinds && kinds !== DRAWN_KINDS && !(points && has(text, "est[eao]|es[eao]|this|that"))) {
    const widgets = state.widgets.filter(fits(kinds));
    return { widgets, by: "kind", ...(widgets.length > 1 && !plural ? { unsure: true } : {}) };
  }
  if (noun && plural && !points) return { widgets: state.widgets.filter(fits(kinds)), by: "kind" };
  if (!implicit) return null;
  const many = has(text, "(?:[a-z]+)(?:los|las)|estos|estas|esos|esas|these|those|them");
  const touched = (context.touched ?? []).flatMap((id) => state.widgets.find((widget) => widget.id === id) ?? []);
  if (touched.length > 0) return { widgets: many ? touched : touched.slice(-1), by: "touched" };
  const focus = focused(context);
  if (focus) return { widgets: [focus], by: "focus" };
  const previous = new Set((context.previous ?? []).map(seriesRefKey));
  const drawn = [...state.widgets].reverse().find((widget) => widget.series.some((item) => previous.has(seriesRefKey(item))));
  if (drawn && points) return { widgets: [drawn], by: "previous" };
  // "Sacá el gráfico" with one chart on the panel can only mean that one.
  if (noun) {
    const widgets = state.widgets.filter(fits(kinds));
    if (widgets.length > 0) return { widgets, by: "kind", ...(widgets.length > 1 ? { unsure: true } : {}) };
  }
  return null;
}

/** A title said in a request, and the request without it. The title keeps its capitals and accents. */
function titleSaid(raw: string): { title: string; rest: string } | null {
  const source = raw.trim().normalize("NFC");
  const clean = (title: string) => title.trim().replace(/^[\s"'“”«»‘’:]+|[\s"'“”«»‘’.,;]+$/g, "").trim();
  const done = (whole: string, before: string) => {
    let title = whole;
    let rest = before;
    // "Ponele de título Arbitraje al último gráfico": the widget comes after the title.
    const quoted = /^\s*["“«]([^"”»]+)["”»]\s*(.*)$/u.exec(title);
    const tail = quoted ? [quoted[0], quoted[1], quoted[2]] : /^(.+?)\s+((?:al|a la|a este|a esta|to the|to this|on the|for the)\s+.+)$/iu.exec(title);
    if (tail?.[1] && (quoted || has(normalizeText(tail[2] ?? ""), `${ANY_NOUN}|${PLACE_WORD}`))) {
      title = tail[1];
      rest = `${rest} ${tail[2] ?? ""}`;
    }
    const said = clean(title);
    return said.length > 0 ? { title: said, rest: rest.replace(/\s+/g, " ").trim() } : null;
  };
  const letters = "a-záéíóúüñ";
  const start = `(?<![${letters}0-9])`;
  const verb = `(?:p[oó]n(?:e|é|er|ga)?(?:l[ea]s?|me)?|camb[ií](?:a|á|ar|e)?(?:l[ea]s?)?|d[aá](?:l[ea]s?|r(?:l[ea]s?)?)?|us[aá]|dej[aá](?:l[ea]s?)?|quiero|set|change|make|give|use|put)`;
  const to = "(?:\\s+(?:a|por|como|de|to|as|is|sea|que\\s+diga|with)(?=[\\s:]))?(?:\\s*:\\s*|\\s+|(?=[\"“«]))";
  // 'Poné "Base y reservas" de título al primer gráfico': the title first, in quotes.
  const ahead = new RegExp(`^(.*?)${start}${verb}\\s+["“«]([^"”»]+)["”»]\\s+(?:de|como|as)\\s+(?:the\\s+|a\\s+)?(?:t[ií]tulo|nombre|title|name)(.*)$`, "iu").exec(source);
  if (ahead?.[2]) return done(ahead[2], `${ahead[1]} ${ahead[3]}`);
  // The target can stand between the word "título" and the title: "cambiá el título del último gráfico a X".
  const among = `(?:\\s+(?:del?|al?|of|for|a\\s+la|de\\s+la|a\\s+el)\\s+((?:(?!\\s(?:a|por|como|to|as)\\s)[^:"“«])+?)\\s*(?:\\s(?:a|por|como|to|as)\\s|:|(?=["“«])))`;
  const noun = "(?:t[ií]tulo|nombre|title|name)";
  const withTarget = new RegExp(`^(.*?)${start}${verb}([^"“«]*?)\\s(?:(?:de|como|por|el|un|the|a|its)\\s+)*${noun}${among}\\s*(.+)$`, "iu").exec(source);
  if (withTarget?.[3] && withTarget[4] && has(normalizeText(withTarget[3]), `${ANY_NOUN}|${PLACE_WORD}|est[eao]|this|it`)) return done(withTarget[4], `${withTarget[1]} ${withTarget[2]} ${withTarget[3]}`);
  const plain = new RegExp(`^(.*?)${start}${verb}([^"“«]*?)(?:\\s+(?:de|como|por|el|un|the|a|its))*\\s+${noun}${to}(.+)$`, "iu").exec(source);
  if (plain?.[3] && !/^\s*(?:del?|al)\s/i.test(plain[3])) return done(plain[3], `${plain[1]} ${plain[2]}`);
  // "Titulalo X", "renombrá el último gráfico como X", "call it X", "rename the first chart to X".
  const spanish = new RegExp(`^(.*?)${start}(?:titul|renombr|rebautiz|llam)(?:[aá]|ar|[eé])?(?:me)?(l[oae]s?)?(?=\\s)(.*)$`, "iu").exec(source);
  const english = /^(.*?)(?<![a-z])(?:re)?(?:title|name|call)(?=\s)(.*)$/iu.exec(source);
  for (const [before, tail, clitic] of [
    [spanish?.[1], spanish?.[3], spanish?.[2] != null],
    [english?.[1], english?.[2], false],
  ] as Array<[string | undefined, string | undefined, boolean]>) {
    if (tail == null) continue;
    if (clitic) return done(tail.replace(/^\s+(?:a|como|por|:)\s+/i, " "), before ?? "");
    const pointed = /^\s+(it|this|that|este|esta|esto)(?:\s+(?:one|gr[aá]fico|chart|widget))?(?:\s+(?:to|as|a|como|por))?\s+(.+)$/iu.exec(tail);
    if (pointed?.[2]) return done(pointed[2], `${before ?? ""} ${pointed[1]}`);
    const between = /^\s+(.+?)\s*(?:\s(?:a|como|por|to|as)\s|:|(?=["“«]))\s*(.+)$/iu.exec(tail);
    if (between?.[1] && between[2] && has(normalizeText(between[1]), `${ANY_NOUN}|${PLACE_WORD}`)) return done(between[2], `${before ?? ""} ${between[1]}`);
  }
  const called = /^(.*?)(?:que\s+se\s+llamen?|con\s+el\s+t[ií]tulo|titled|with\s+the\s+title)\s+(.+)$/iu.exec(source);
  if (called?.[2] && has(normalizeText(called[1] ?? ""), `${ANY_NOUN}|${PLACE_WORD}|${POINTS_AT_WIDGET}`) && !has(normalizeText(called[1] ?? ""), "agrega\\w*|suma\\w*|mostra\\w*|add|show|draw")) return done(called[2], called[1] ?? "");
  return null;
}

const REMOVE_ORDER = "(?:saca|quita|borra|elimina)(?:r|me|lo|la|los|las|melo|mela|melos|melas|rlo|rla|rlos|rlas)?|remove|delete|drop|get rid of|take (?:off|away|out)";
const DUPLICATE_ORDER = "(?:duplica|clona|copia)(?:r|me|lo|la|los|las|melo|mela|rlo|rla)?|(?:hace|haceme|hacele) una copia|duplicate|clone|copy|make a copy of";
const MOVE_ORDER = "(?:subi|sube|baja|move|mueve|pone|pon|manda|lleva|corre|pasa|trae|coloca|ubica|deja)(?:r|me|lo|la|los|las|melo|mela|rlo|rla|rlos|rlas)?|mover(?:lo|la)?|poner(?:lo|la)?|subir(?:lo|la)?|bajar(?:lo|la)?|put|bring|push|send|place";
const TO_TOP = "arriba de todo|hasta arriba|bien arriba|al (?:principio|comienzo|inicio|tope)|en primer lugar|(?:de|al) primer(?:o|a)? lugar|(?:to|at) the (?:very )?(?:top|beginning|start)|(?<=(?:it|that|this) )first(?= *$)|(?<=[a-z]{2}l[oa] )primer[oa](?= *$)";
const TO_BOTTOM = "abajo de todo|hasta abajo|bien abajo|al (?:final|fondo)|en ultimo lugar|(?:to|at) the (?:very )?(?:bottom|end)|(?<=(?:it|that|this) )last(?= *$)|(?<=[a-z]{2}l[oa] )ultim[oa](?= *$)";
const TO_BEFORE = "(?:justo )?(?:antes|arriba|encima|delante|adelante) del?(?: (?:el|la|los|las))?|(?:right )?(?:above|before|in front of)(?: the)?";
const TO_AFTER = "(?:justo )?(?:despues|abajo|debajo|detras|atras|al lado) del?(?: (?:el|la|los|las))?|(?:right )?(?:below|after|under|next to|behind)(?: the)?";
const WIDER = "mas (?:anch|grande|ampli)[oa]?s?|(?:ensancha|agranda|amplia)(?:r|me|lo|la|los|las)?|wider|bigger|larger|widen|enlarge";
const NARROWER = "mas (?:angost|chic|pequen|finit|corta?)[oa]?s?|menos anch[oa]s?|(?:achica|angosta|reduci|encoge)(?:r|me|lo|la|los|las)?|narrower|smaller|shrink|narrow";
const FULL_WIDTH = "(?:a |de |que ocupe )?todo (?:el |lo )?anch[oa]|(?:a |al )?ancho completo|lo mas anch[oa] (?:posible|que se pueda)|(?:at |to )?full[ -]width|as wide as possible|de lado a lado";
const HALF_WIDTH = "(?:a )?(?:la )?mitad(?: del ancho)?|medio ancho|media pantalla|half(?: the| of the)? (?:width|screen)|half[ -]width|tamano mediano|medium(?: size)?";

/** One change a request asks of a widget: the patch, and the words the reply says it with. */
interface Change {
  patch: (widget: WidgetSpec) => Partial<Omit<WidgetSpec, "id">> | null;
  said: (after: WidgetSpec) => string;
}

/** The kinds a widget can be turned into by words, with the word for each. */
const INTO_KIND: Array<[string, WidgetKind]> = [
  ["tablas?|tables?", "table"],
  ["numeros?|numeritos?|tarjetas?|indicador|tiles?|cards?|numbers?|kpi", "stat"],
  ["mapas? de calor|heat ?maps?", "heatmap"],
  ["dispersion|nube de puntos|scatter(?: ?plots?)?", "scatter"],
  ["correlacion|matriz|correlation|matrix", "correlation"],
  ["regresion|regression", "regression"],
  ["graficos?|graficas?|charts?|graphs?|lineas?|line chart", "chart"],
];

/**
 * An order about widgets that are on the panel: take one off, resize it, retitle it, move it, duplicate it, or change
 * how it is drawn or read. Null when the request is not one, or when the reading that was already there takes it: a
 * series named and drawn as it is ("reservas en barras") is changed further down.
 */
function editReply(context: AssistantContext, raw: string): AssistantReply | null {
  const { index, state, locale, today } = context;
  const t = T[locale];
  if (state.widgets.length === 0) return null;
  const titled = labelsALevel(raw) ? null : (titleSaid(raw) ?? editedTitle(context, raw));
  let text = normalizeText(titled ? titled.rest : raw).replace(/[,;:.!?]+(?= |$)/g, "").replace(/\s+/g, " ").trim();
  const whole = text;
  if (has(text, "vista|preset|dashboard") && has(text, "carga\\w*|load")) return null;
  // A question is answered, further down or by the reading that was there. It changes nothing. "Que use el rango del panel" is an order.
  if (!titled && /^(?:que(?! (?:use|siga|vuelva|tenga|quede|muestre) )|cual|cuales|cuanto|cuanta|cuantos|cuantas|como|por que|donde|de donde|quien|what|which|how|why|where|who|when|cuando) /.test(text)) return null;
  // The bands and the range of a chart are read first: "sacale las bandas" takes no widget off.
  const settings = chartOrder(context, titled ? titled.rest : raw);
  if (settings && "actions" in settings) return settings;
  if (settings) text = settings.rest;
  const aim = (words: string): Target | null => settings?.target ?? targetOf(context, words);
  const known = (id: string) => index.has(id);
  const cut = (pattern: string): string | null => {
    const match = new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`).exec(text);
    if (!match) return null;
    text = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`.replace(/\s+/g, " ").trim();
    return match[0];
  };
  /** The words that ask for a new widget: with one of them, the way it is drawn is said of that new widget. */
  const adds =
    has(text, "(?:agrega|suma|anadi|mostra|muestra|dibuja|grafica|arma|trae|carga)(?:r|me)?|add|show(?: me)?|draw|plot|load|quiero ver|nuev[oa]|otr[oa]|new|another") &&
    // "Add a lag of 3 months to the scatter": what is added is the lag, to a widget that is there.
    !/^(?:agrega|suma|anadi|add) (?:un |una |a )?(?:desfase|rezago|adelanto|lag|\d{1,2} [a-z]+ (?:de |of )?(?:desfase|rezago|lag)|\d{1,2}[ -][a-z]+ lag)(?![a-z0-9])/.test(text);
  const pointsOrPlace = () => has(text, POINTS_AT_WIDGET) || placeIn(text) != null;

  const changes: Change[] = [];
  let order: "remove" | "duplicate" | "move" | null = null;
  let where: { to: "top" | "bottom" | "up" | "down" } | { to: "before" | "after"; anchor: string } | { to: "at"; place: number } | null = null;

  // The marks of the policy events, the drawn line past the last datum and the title are taken off a widget: the widget stays.
  const off = has(text, "(?:saca|quita|borra|elimina)(?:le|les|r|rle)?|sin|remove|hide|without|drop");
  const marksSaid = has(text, "(?:los |las |the )?(?:eventos|hitos|events|milestones)") && has(text, "(?:saca|quita|borra|elimina)(?:le|les|r|rle)?|marca(?:le|les|r)?|mostra(?:le|r)?|pone(?:le|r|rle)?|con|sin|remove|hide|mark|show|with|without");
  const lineOff = off && has(text, "proyeccion|extrapolacion|projection|recta de tendencia|trend line");
  const titleOff = !titled && has(text, "(?:saca|quita|borra)(?:le|les)? (?:el |su )?titulo|remove (?:the|its) title");
  if (settings) changes.push(...settings.changes);
  if (titled) changes.push({ patch: () => ({ title: titled.title }), said: (after) => t.editTitle(after.title ?? titled.title) });
  if (titleOff) {
    cut("(?:saca|quita|borra)(?:le|les)? (?:el |su )?titulo|remove (?:the|its) title");
    changes.push({ patch: (widget) => (widget.title ? { title: "" } : null), said: () => t.editNoTitle });
  }
  if (marksSaid && pointsOrPlaceOrFocus(context, text)) {
    cut("(?:(?:saca|quita|borra|elimina|marca|mostra|pone)(?:le|les|r|rle)?|con|sin|remove|hide|mark|show|with|without)? ?(?:los |las |the )?(?:eventos|hitos|events|milestones)(?: de politica)?");
    const on = !off;
    changes.push({ patch: (widget) => (widget.kind === "chart" ? { events: on } : null), said: () => (on ? t.markersOn : t.markersOff) });
  } else if (marksSaid && !titled) return null;
  if (lineOff) {
    cut("(?:(?:saca|quita|borra|elimina)(?:le|les)?|sin|remove|hide|without|drop)? ?(?:la |the )?(?:proyeccion|extrapolacion|projection|recta de tendencia|trend line)");
    changes.push({ patch: (widget) => (widget.projection ? { projection: 0 } : null), said: () => t.editNoProjection });
  }

  // "Sacale el blue al último gráfico", "agregale el CCL al último gráfico": a series of the widget, and not the widget.
  const seriesOrder = /^(?:y |and )?(sacale|quitale|borrale|sacarle|quitarle|agregale|sumale|agregarle|sumarle|remove|take|drop|add) (.+?) (?:a|al|del|de|from|to|in|on) ((?:el |la |the )?.+)$/.exec(text);
  if (seriesOrder?.[2] && seriesOrder[3]) {
    const place = targetOf(context, seriesOrder[3], false);
    const pointed = place ?? (/^(?:est[eao]|this|it)(?: |$)/.test(seriesOrder[3]) ? targetOf(context, seriesOrder[3]) : null);
    const items = findNames(seriesOrder[2], index).hits.flatMap((hit) => hit.topic.refs ?? []).filter((item) => seriesRefIds(item).every(known));
    if (pointed && (pointed.by === "place" || pointed.by === "title" || pointed.by === "focus" || pointed.by === "touched") && items.length > 0) {
      const takes = /^(?:saca|quita|borra|remove|take|drop)/.test(seriesOrder[1] ?? "");
      return applyEdit(context, pointed, [seriesChange(context, items, takes)]);
    }
  }

  // The order opens the request. "Cuando Macri saca el cepo" and "se eliminara el SIRA" tell what happened.
  const opens = new RegExp(`^(?:(?:y|e|and|then|luego|despues|ahora|now|tambien|also|por favor|please|dale|che|ok|bueno|podes|podrias|me|quiero|quiero que|can you|could you|i want to) )*(?:${REMOVE_ORDER})(?![a-z0-9])`).test(text);
  if (opens && !lineOff && !titleOff && !marksSaid && !settings) {
    // "Sacá todo menos el último": what is named is what stays. When it is not on the panel, nothing is taken off.
    const except = /^(.*?) (?:menos|excepto|salvo|except(?: for)?|but) (.+)$/.exec(text);
    if (except?.[1] && except[2] && has(except[1], "todo|todos|todas|everything|all")) {
      const kept = targetOf(context, except[2], false);
      const nouns = new RegExp(`(?<![a-z0-9])(?:${ANY_NOUN})(?![a-z0-9])`).exec(except[1]);
      const kinds = kindsOf(nouns?.[0]);
      if (!kept || kept.widgets.length === 0 || kept.unsure) return kept?.unsure ? ask(context, kept.widgets) : missing(context, kept ?? { widgets: [], by: "title" });
      const pool = state.widgets.filter((widget) => kinds == null || kinds.includes(widget.kind));
      // "Todos los gráficos menos el primero": the first of the charts.
      const place = placeIn(except[2]);
      const spared = place && place.kinds == null && place.count === 1 && kinds ? [pool[place.at < 0 ? pool.length + place.at : place.at - 1]] : kept.widgets;
      const gone = pool.filter((widget) => !spared.includes(widget));
      if (gone.length === 0) return missing(context, kept);
      const reply: AssistantReply = { text: "", actions: gone.map((widget) => ({ type: "removeWidget" as const, id: widget.id })), citations: [], understood: true, settled: true, suggestions: [], read: "words" };
      return finish(reply, [t.editRemoved(gone.map((widget) => widgetName(context, widget)))], context);
    }
    // "Sacá la comparación", "sacá el cepo", "borrá todo", "sacale la variación a X": none of them takes a widget off.
    if (has(text, `compar\\w*|${CONTROLS}`) || /(?:todo|everything)(?: el panel| los widgets)?$/.test(text) || has(text, "todos los widgets|all (?:the )?widgets")) return null;
    order = "remove";
    if (cut(REMOVE_ORDER)?.match(/l[oa]s?$/)) text = `esto ${text}`.trim();
  } else if (has(text, DUPLICATE_ORDER)) {
    order = "duplicate";
    // "Duplicalo" points at a widget: what is cut from the text keeps the pronoun.
    if (cut(DUPLICATE_ORDER)?.match(/l[oa]s?$/)) text = `esto ${text}`.trim();
  }
  if (!order && !adds && has(text, MOVE_ORDER)) {
    const found = (pattern: string) => new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`).exec(text);
    const top = found(TO_TOP);
    const bottom = found(TO_BOTTOM);
    const slot = /(?<![a-z0-9])(?:en|a|al|to|in) (?:el |la |the )?(?:lugar|puesto|posicion|position|place|spot) (?:numero |number )?(\d{1,2})(?![a-z0-9])/.exec(text);
    const before = found(TO_BEFORE);
    const after = found(TO_AFTER);
    const step = /(?<![a-z0-9])(?:(?:un lugar |un puesto |one place |one spot )?(?:mas |hacia )?(arriba|abajo|up|down)|(subi|sube|baja)(?:lo|la|los|las)|(subi|sube|baja)(?= (?:el|la|los|las|este|esta) ))(?![a-z0-9])/.exec(text);
    const clip = (match: RegExpExecArray) => {
      text = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`.replace(/\s+/g, " ").trim();
    };
    if (top || bottom) {
      where = { to: top ? "top" : "bottom" };
      clip((top ?? bottom) as RegExpExecArray);
    } else if (slot?.[1]) {
      where = { to: "at", place: Number(slot[1]) };
      clip(slot);
    } else if (before || after) {
      const match = (before ?? after) as RegExpExecArray;
      where = { to: before ? "before" : "after", anchor: text.slice(match.index + match[0].length).trim() };
      text = text.slice(0, match.index).trim();
    } else if (step && (step[1] ? pointsOrPlaceOrFocus(context, text) : true)) {
      const up = /^(?:arriba|up|sub)/.test(step[1] ?? step[2] ?? step[3] ?? "");
      where = { to: up ? "up" : "down" };
      if (step[1]) clip(step);
    }
    if (where) order = "move";
  }

  // Sizes. A new widget takes its size from the request that adds it.
  const columns = /(?<![a-z0-9])(?:de |a |en |to |in )?(\d|una|dos|tres|cuatro|one|two|three|four) (?:columnas?|columns?)(?: wide| de ancho)?(?![a-z0-9])/.exec(text);
  const size = (span: (widget: WidgetSpec) => number) =>
    changes.push({ patch: (widget) => ({ span: Math.max(1, Math.min(4, span(widget))) as WidgetSpan }), said: (after) => t.sizes[after.span] });
  if (columns?.[1] && order !== "remove") {
    const count = { una: 1, one: 1, dos: 2, two: 2, tres: 3, three: 3, cuatro: 4, four: 4 }[columns[1]] ?? Number(columns[1]);
    text = text.replace(columns[0], " ").replace(/\s+/g, " ").trim();
    size(() => count);
  } else if (cut(FULL_WIDTH)) size(() => 4);
  else if (cut(HALF_WIDTH)) size(() => 2);
  else {
    const wider = cut(WIDER);
    const narrower = wider ? null : cut(NARROWER);
    if (wider) size((widget) => widget.span + 1);
    if (narrower) size((widget) => widget.span - 1);
    if (/l[oa]s?$/.test(wider ?? narrower ?? "") && /^(?:ensancha|agranda|amplia|achica|angosta|reduci|encoge)/.test(wider ?? narrower ?? "")) text = `esto ${text}`.trim();
  }
  const structural = titled != null || order != null || changes.length > 0;

  // The settings of one kind of widget: the lag of a pair, the dates and the window of a before and after, the line past the last datum.
  const lagSaid =
    /(?:desfase|rezago|lag|adelanto|desfasalo|rezagalo)(?: (?:de|of|a|to|en|by))?(?: los| las)? (-?\d{1,2})(?: (?:mes(?:es)?|trimestres?|periodos?|months?|quarters?|periods?))?/.exec(numberWords(text)) ??
    /(-?\d{1,2}) (?:mes(?:es)?|trimestres?|periodos?|months?|quarters?|periods?) (?:de )?(?:desfase|rezago|adelanto|lag)/.exec(numberWords(text));
  const noLag = has(text, "sin (?:desfase|rezago)|no lag|without (?:the )?lag");
  const sides =
    /(\d{1,3})(?: [a-z]+)? (?:antes|before)(?: y| and)? (\d{1,3})(?: [a-z]+)? (?:despues|after)/.exec(numberWords(text)) ??
    /(\d{1,3})(?: [a-z]+)? (?:antes y despues|before and after|a cada lado|on each side|each side|de ventana)/.exec(numberWords(text)) ??
    /(?:ventana|window) (?:de |of |a |to )*(\d{1,3})/.exec(numberWords(text));
  const reach = /(?:proyecta|extrapola|extende|extendi|project|extrapolate|extend)[a-z]*/.exec(text);
  const target = (): Target | null => aim(text);
  if (!adds || pointsOrPlace()) {
    if (lagSaid?.[1] || noLag) {
      const lag = noLag ? 0 : Math.max(-MAX_LAG, Math.min(MAX_LAG, Number(lagSaid?.[1])));
      const pointed = target();
      const pairs = (pointed?.widgets ?? []).filter((widget) => widget.kind === "scatter" || (widget.kind === "correlation" && widget.series.length === 2));
      if (pointed && (pairs.length > 0 || pointed.by !== "series") && !has(text, "cruza\\w*|cross")) changes.push({ patch: (widget) => (pairs.includes(widget) ? { lag } : null), said: () => t.editLag(lag) });
    }
    const pointed = sides || has(text, "alrededor|around|anclal[oa]|ancla|anchor|fecha|date|hito|hecho") ? target() : null;
    const events = (pointed?.widgets ?? []).filter((widget) => widget.kind === "event");
    if (sides?.[1] && events.length > 0) {
      const before = Math.max(1, Math.min(MAX_WINDOW, Number(sides[1])));
      const after = sides[2] ? Math.max(1, Math.min(MAX_WINDOW, Number(sides[2]))) : before;
      changes.push({ patch: (widget) => (widget.kind === "event" ? { window: { before, after } } : null), said: () => t.editWindow(before, after) });
    } else if (events.length > 0) {
      const { ids } = findEvents(text);
      const anchors = ids.length > 0 ? ids : findDates(text, today).filter((date) => date.start <= today).map((date) => date.start);
      const more = has(text, "suma\\w*|agrega\\w*|tambien|add|also");
      if (anchors.length > 0) {
        const label = anchors.map((anchor) => eventById(anchor)?.[locale] ?? anchor).join("; ");
        changes.push({ patch: (widget) => (widget.kind === "event" ? { anchors: [...new Set([...(more ? (widget.anchors ?? []) : []), ...anchors])].slice(0, MAX_ANCHORS) } : null), said: () => t.editAnchors(label) });
      }
    }
    if (reach && !lineOff) {
      const length = periodsIn(text, "M") != null;
      const pointed = target();
      // "Dame el EMAE y proyectalo", "y ahora proyectala" after a chart: the line is drawn in a chart of its own, as it was.
      const justDrawn = pointed != null && (pointed.by === "previous" || pointed.by === "kind" || (pointed.by === "touched" && pointed.widgets.some((widget) => context.fresh?.has(widget.id))));
      if (pointed && !justDrawn && (pointed.by !== "series" || placeIn(text) != null)) {
        const ahead = (widget: WidgetSpec): number => {
          const calendar = coarsest(widget.series.map((item) => refFrequency(index, item)));
          return Math.max(1, Math.min(MAX_PROJECTION, (length ? periodsIn(text, calendar) : null) ?? DEFAULT_AHEAD[calendar]));
        };
        changes.push({
          patch: (widget) => (widget.kind === "chart" && widget.series.length > 0 ? { projection: ahead(widget) } : null),
          said: (after) => t.editProjection(after.projection ?? 0, PERIOD_NAMES[locale][coarsest(after.series.map((item) => refFrequency(index, item)))]),
        });
      }
    }
  }

  // How it is drawn and how it is read. A series that is on the panel by itself keeps the reading that was there.
  if (order !== "remove" && !(adds && !pointsOrPlace())) {
    const into = new RegExp(`(?<![a-z0-9])(?:a|en|como|in|into|to|as)(?: (?:una?|an?|el|la|the))? (?:(${INTO_KIND.map(([pattern]) => pattern).join("|")}))(?![a-z0-9])`).exec(text);
    const kind = into?.[1] ? INTO_KIND.find(([pattern]) => new RegExp(`^(?:${pattern})$`).test(into[1] ?? ""))?.[1] : undefined;
    const markWord = cutMark(text);
    const reading = readingSaid(text);
    const money = /(?<![a-z0-9])(?:en|a|in|to) (dolares|dollars|usd|terminos reales|real terms|pesos constantes|constant pesos)(?![a-z])|(?<![a-z0-9])(deflacta(?:lo|la|los|las)?|deflate)(?![a-z])/.exec(text);
    if (kind || markWord || reading || money) {
      let left = text;
      for (const word of [into && kind ? into[0] : null, markWord?.word, reading?.word, money?.[0]]) if (word) left = left.replace(word, " ").replace(/\s+/g, " ").trim();
      const pointed = aim(left);
      const asksChange = has(whole, "cambia\\w*|pasa\\w*|pone\\w*|converti\\w*|mostra(?:lo|la|los|las)|hace\\w*|deja\\w*|dibuja(?:lo|la|los|las)|change|switch|make|turn|set|show|draw|convert|deflacta\\w*|deflate|quiero");
      const byWidget = pointed != null && (pointed.by === "place" || pointed.by === "title" || pointed.by === "focus" || (pointed.by === "touched" && !pointed.widgets.some((widget) => context.fresh?.has(widget.id))));
      // "Pasá el gráfico de riesgo país a barras": the series is inside a formula, where the reading by its key does not find it.
      const inside = pointed?.by === "series" && asksChange && has(left, ANY_NOUN) && pointed.widgets.length > 0 && !structural && widgetsHolding(state, pointed.widgets.flatMap((widget) => widget.series)).exact.length > 0 && isInside(context, left);
      const drawnSeries = findNames(left, index).hits.some((hit) => (hit.topic.refs ?? []).length > 0);
      if (byWidget && (pointed.by !== "focus" || !drawnSeries || money != null)) {
        text = left;
      } else if (inside || structural) text = left;
      else if (changes.length === 0) return null;
      if (kind && !(kind === "chart" && markWord)) {
        changes.push({
          patch: (widget) => (widget.series.length > 0 ? { kind, ...(kind === "chart" && widget.span === 1 ? { span: 2 as const } : {}), ...(kind === "stat" ? { span: 1 as const } : {}) } : null),
          said: (after) => t.editKind(t.kindNames[after.kind]),
        });
      }
      if (markWord) {
        changes.push({
          patch: (widget) => (widget.series.length === 0 ? null : { mark: markWord.mark, ...(widget.marks ? { marks: [] } : {}), ...(widget.kind === "stat" || widget.kind === "table" ? { kind: "chart" as const, span: Math.max(2, widget.span) as WidgetSpan } : {}) }),
          said: () => t.marks[markWord.mark],
        });
      }
      if (reading) changes.push({ patch: (widget) => (widget.series.length > 0 ? { transform: reading.transform } : null), said: () => t.transforms[reading.transform] });
      if (money) {
        const real = !/dolares|dollars|usd/.test(money[0]);
        const rate = findNames(left, index).hits.flatMap((hit) => hit.topic.refs ?? []).flatMap((item) => ("id" in item && isFxRate(index.get(item.id)) ? [item.id] : []))[0] ?? SERIES.wholesale;
        const by = real ? SERIES.cpi : rate;
        changes.push({
          patch: (widget) => {
            const next = widget.series.map((item): SeriesRef => {
              const convertible = "id" in item && countsPesos(index.get(item.id)) && item.id !== by && !/constante|de (?:19|20)\d{2}/i.test(index.get(item.id)?.unit ?? "");
              if (!("id" in item) || !convertible) return item;
              return { op: "ratio", a: item.id, b: by, label: real ? `${refTitle(index, item)} / IPC` : `${refTitle(index, item)} en dólares (${refTitle(index, { id: by })})` };
            });
            return known(by) && next.some((item, position) => item !== widget.series[position]) ? { series: next } : null;
          },
          said: () => (real ? t.editReal : t.editDollars(refTitle(index, { id: by }))),
        });
        // The words "al blue" said the rate, not a widget.
        if (pointed && byWidget) return applyEdit(context, pointed, changes);
      }
    }
  }
  if (!order && changes.length === 0) return null;
  // "Agregá el blue a todo el ancho": the size is said of the widget it asks for.
  if (!order && !titled && !settings && adds && !pointsOrPlace()) return null;

  const pointed = aim(text);
  // Orders over a series drawn as it is are the ones that were there: "sacá las reservas". Here goes one that is only
  // inside an account or a formula, and one that says which kind of widget of the series it means ("sacá la tabla de reservas").
  if (order === "remove") {
    if (!pointed) return /^est[eo]$/.test(text) ? ask(context, state.widgets) : null;
    if (pointed.by === "series" && !(pointed.widgets.length > 0 && (isInside(context, text) || pointed.widgets.length < widgetsHolding(state, findNames(text, index).hits.flatMap((hit) => hit.topic.refs ?? [])).exact.length))) return null;
  }
  if (!pointed) {
    if (!order && !titled && !has(whole, POINTS_AT_WIDGET)) return null;
    return ask(context, state.widgets);
  }
  // "Sacá las patitas" with a widget in focus: a word that finds nothing is not a way to say "this one".
  if (order && (pointed.by === "focus" || pointed.by === "touched" || pointed.by === "previous")) {
    const left = text.replace(new RegExp(`(?<![a-z0-9])(?:${POINTS_AT_WIDGET}|${ANY_NOUN}|de|del|el|la|los|las|the|one|por|favor|please|ahora|now|tambien|also|que|panel|aca|ahi|here|from|un|una|a|and|y|entero|nomas|ya|dale)(?![a-z0-9])`, "g"), " ").trim();
    if (left.length > 0) return missing(context, { widgets: [], by: "title" });
  }
  if (order === "remove") {
    if (pointed.widgets.length === 0) return missing(context, pointed);
    if (pointed.unsure) return ask(context, pointed.widgets);
    const reply: AssistantReply = { text: "", actions: pointed.widgets.map((widget) => ({ type: "removeWidget" as const, id: widget.id })), citations: [], understood: true, settled: true, suggestions: [], read: "words" };
    return finish(reply, [t.editRemoved(pointed.widgets.map((widget) => widgetName(context, widget)))], context);
  }
  const reply = applyEdit(context, pointed, changes, order === "duplicate", order === "move" ? where : null);
  if (!settings) return reply;
  const patches = reply.actions.flatMap((action) => (action.type === "updateWidget" ? [action.patch] : []));
  if (patches.length === 0) return reply;
  return { ...reply, text: [reply.text, ...settings.notes, ...(patches.some((patch) => patch.bands != null) ? [t.bandsAre] : []), ...(patches.some((patch) => patch.forecast != null) ? [t.forecastIs] : [])].join("\n") };
}

/** Series put on a widget that is there, or taken off it. A tile holds one, so with a second it becomes a chart. */
function seriesChange(context: AssistantContext, items: SeriesRef[], takes: boolean): Change {
  const t = T[context.locale];
  const keys = new Set(items.map(seriesRefKey));
  const names = items.map((item) => refTitle(context.index, item)).join(", ");
  return {
    patch: (widget) => {
      if (widget.series.length === 0) return null;
      const next = takes ? widget.series.filter((item) => !keys.has(seriesRefKey(item))) : [...widget.series, ...items.filter((item) => !widget.series.some((other) => seriesRefKey(other) === seriesRefKey(item)))];
      if (next.length === 0 || next.length > MAX_WIDGET_SERIES || next.length === widget.series.length) return null;
      return { series: next, ...(widget.marks ? { marks: [] } : {}), ...(!takes && widget.kind === "stat" ? { kind: "chart" as const, span: 2 as const } : {}) };
    },
    said: () => (takes ? t.editSeriesOut(names) : t.editSeriesIn(names)),
  };
}

const POLITE_LEAD = "(?:(?:y|e|and|ahora|now|luego|then|despues|tambien|also|por favor|please|dale|ok|bueno|podes|podrias|can you|could you) )*";
const THIS_WIDGET = `(?:est[eao]|es[eao]|this|that|it)(?: (?:mism[oa] )?(?:${ANY_NOUN}))?`;
/** The orders that put a series on the widget in focus. The first group is what is put on it. */
const SERIES_ON_FOCUS: Array<{ compares: boolean; order: RegExp }> = [
  { compares: false, order: new RegExp(`^${POLITE_LEAD}(?:(?:agrega|suma|anadi|pone)(?:r)?(?:le)?|add|put) (.+) (?:al?|en|to|on|in|into) ${THIS_WIDGET}$`) },
  { compares: false, order: new RegExp(`^${POLITE_LEAD}(?:agrega|suma|anadi|pone)(?:r)?le (.+)$`) },
  { compares: true, order: new RegExp(`^${POLITE_LEAD}(?:compara(?:r)?(?:me)?(?:l[oa]s?)?|compare)(?: (?:al? )?${THIS_WIDGET})? (?:con|contra|with|to|against|versus|vs) (.+)$`) },
];

/**
 * "Agregale el dólar blue", "comparalo con el blue" with a widget in focus: the series goes on that widget. Only when
 * the request says series, and dates for them at most: with a reading or a layer it is read further down, as it was.
 */
function seriesOnFocus(context: AssistantContext, raw: string): AssistantReply | null {
  const { index, state, locale } = context;
  const t = T[locale];
  const changed = context.touched ?? [];
  // After "agregá el riesgo país y…", what points means the widget just drawn.
  if (!focused(context) || changed.some((id) => context.fresh?.has(id))) return null;
  const widget = state.widgets.find((item) => item.id === changed[changed.length - 1]) ?? focused(context);
  const text = orderText(raw);
  for (const { compares, order } of SERIES_ON_FOCUS) {
    const asked = order.exec(text)?.[1];
    if (!asked || !widget) continue;
    // "…el dólar blue desde 2024": the dates are read as "mostralo desde 2024" is, and they are the widget's.
    const dated = compares ? null : /^(.+?) ((?:desde|a partir de|since|from|(?:(?:en|de|in|over|for) )?(?:(?:los|las|the) )?(?:ultim[oa]s|last)) .+)$/.exec(asked);
    const range = dated?.[2] ? chartOrder({ ...context, focus: widget.id, touched: undefined }, `mostralo ${dated[2]}`) : null;
    const period = range && !("actions" in range) ? range : null;
    const words = period && dated?.[1] ? dated[1] : asked;
    const hits = findNames(words, index).hits.filter((hit) => (hit.topic.refs ?? []).length > 0);
    const left = hits.reduce((current, hit) => `${current.slice(0, hit.index)}${" ".repeat(hit.end - hit.index)}${current.slice(hit.end)}`, words);
    if (hits.length === 0 || left.replace(/(?<![a-z0-9])(?:el|la|los|las|the|y|e|and|con|with|tambien|also|too|series?|por favor|please)(?![a-z0-9])/g, " ").trim().length > 0) continue;
    const named = hits.flatMap((hit) => hit.topic.refs ?? []).filter((item) => seriesRefIds(item).every((id) => index.has(id)));
    const items = named.filter((item, position) => named.findIndex((other) => seriesRefKey(other) === seriesRefKey(item)) === position);
    if (items.length === 0) continue;
    const fresh = items.filter((item) => !widget.series.some((other) => seriesRefKey(other) === seriesRefKey(item)));
    const reply = applyEdit(context, { widgets: [widget], by: "focus" }, [seriesChange(context, fresh.length > 0 ? fresh : items, false), ...(period?.changes ?? [])]);
    return compares ? { ...reply, text: `${reply.text}\n${t.compareByDates}` } : reply;
  }
  return null;
}

/** A question, which places and changes nothing. */
const ASKS_FIRST = /^(?:que|cual|cuales|cuanto|cuanta|cuantos|cuantas|como|por que|donde|de donde|quien|what|which|how|why|where|who|when|cuando) /;

/**
 * "Poné un pronóstico de reservas arriba de todo", "agregá el riesgo país después de las licitaciones": a new widget
 * and its place. The place is taken off and the rest is read as if it had not been said. Null when the request moves a
 * widget that is there, when the words are a date ("al final de 2023") and when the rest draws nothing.
 */
function newWithPlace(context: AssistantContext, raw: string, given: Hint | null): AssistantReply | null {
  const { index, state, locale, today } = context;
  const t = T[locale];
  const said = orderText(raw);
  const asksNew = has(said, "(?:agrega|suma|anadi|mostra|muestra|dibuja|grafica|arma|trae)(?:r|me)?|add|show(?: me)?|draw|plot|quiero ver|nuev[oa]|new|otr[oa]|another");
  const puts = has(said, "(?:pone|pon|coloca|ubica)(?:r|me)?|put|place");
  if ((!asksNew && !puts) || ASKS_FIRST.test(said) || has(said, `${PUTS_ON_IT}|${DUPLICATE_ORDER}|${REMOVE_ORDER}`)) return null;

  const cut = cutter(raw, index);
  const count = state.widgets.length;
  let at: number | null = null;
  let where = "";
  const ofPanel = "(?: (?:del?|of)(?: the)? (?:panel|tablero|dashboard))?(?! (?:del?|of)(?![a-z0-9]))";
  if (cut.take(`(?:${TO_TOP})${ofPanel}`)) at = 0;
  else if (cut.take(`(?:${TO_BOTTOM})${ofPanel}`)) at = count;
  else {
    const slot = cut.take("(?:en|a|al|to|in) (?:el |la |the )?(?:lugar|puesto|posicion|position|place|spot) (?:numero |number )?(\\d{1,2})");
    if (slot) at = Math.max(0, Math.min(count, Number(slot[1]) - 1));
  }
  if (at == null) {
    // A series is a place only for an order that puts: "mostrame el CCL debajo del blue" compares the two.
    const placing = puts || has(said, "(?:agrega|suma|anadi)(?:r|me)?|add");
    for (const [before, lead] of [[true, TO_BEFORE], [false, TO_AFTER]] as const) {
      const match = cut.take(`(?<!por )(?:${lead}) (.+)$`, (found) => {
        const words = orderText(cut.source.slice(found.index + found[0].length - (found[1] ?? "").length, found.index + found[0].length));
        if (cut.source.slice(0, found.index).trim().length === 0 || findDates(words, today).length > 0 || findEvents(words).ids.length > 0) return false;
        const target = targetOf({ ...context, focus: undefined, touched: undefined, previous: undefined }, words, false);
        if (!target || target.unsure || target.widgets.length === 0 || (target.by === "series" && !placing)) return false;
        const anchor = (before ? target.widgets[0] : target.widgets[target.widgets.length - 1]) as WidgetSpec;
        at = state.widgets.indexOf(anchor) + (before ? 0 : 1);
        where = t.placedBy(before, widgetName(context, anchor));
        return true;
      });
      if (match) break;
    }
  }
  if (at == null) return null;
  const rest = cut.rest();
  const words = orderText(rest);
  if (words.length === 0 || has(words, POINTS_AT_WIDGET)) return null;
  if (!asksNew && !has(words, `(?:un|una|a|an) (?:[a-z0-9]+ ){0,2}?(?:${ANY_NOUN}|${FORECAST_NOUN})`)) {
    // "Poné las reservas arriba de todo" moves what is there. With nothing of that series on the panel, it asks for it.
    const refs = findNames(words, index).hits.flatMap((hit) => hit.topic.refs ?? []);
    const held = widgetsHolding(state, refs);
    if (refs.length === 0 || held.exact.length + held.inside.length > 0 || has(words, ANY_NOUN) || targetOf(context, words, false)?.by === "title") return null;
  }
  const reply = chartAsked(context, rest, given);
  const added = reply.actions.filter((action) => action.type === "addWidget").length;
  if (added === 0 || reply.actions.some((action) => action.type === "replaceWidgets")) return null;
  return placedFrom(reply, at, where || t.placedAt((at as number) + 1, count + added));
}

/** The reply with its new widgets put from a place of the panel on, and the line that says so. */
function placedFrom(reply: AssistantReply, at: number, line: string): AssistantReply {
  let next = at;
  const actions = reply.actions.map((action): DashboardAction => (action.type === "addWidget" ? { ...action, index: next++ } : action));
  return { ...reply, actions, placed: { at, line }, text: `${reply.text}\n${line}` };
}

/** A reply that takes the place of another, with its widgets where the other one put them. */
export function withPlaceOf(first: AssistantReply, reply: AssistantReply): AssistantReply {
  return first.placed ? placedFrom(reply, first.placed.at, first.placed.line) : reply;
}

/** A title with no verb, beside an order over a widget that is there: "más ancho y título X". Null beside the request for a new one. */
function editedTitle(context: AssistantContext, raw: string): { title: string; rest: string } | null {
  const said = looseTitle(raw);
  if (!said) return null;
  const rest = orderText(said.rest);
  if (rest.length === 0) return focused(context) || (context.touched ?? []).length > 0 ? said : null;
  if (has(rest, "(?:agrega|suma|anadi|mostra|muestra|dibuja|grafica|arma|trae|carga)(?:r|me)?|add|show(?: me)?|draw|plot|load|quiero ver|nuev[oa]|otr[oa]|new|another")) return null;
  // "Riesgo país, título X" asks for a chart. "Al último gráfico, título X" and "agregale bandas al blue y título X" change one.
  return namesSeries(context.index, rest) && !has(rest, `${PUTS_ON_IT}|${POINTS_AT_WIDGET}`) && placeIn(rest) == null ? null : said;
}

/** Whether a request points at a widget in some way, or one is in focus for it to be about. */
function pointsOrPlaceOrFocus(context: AssistantContext, text: string): boolean {
  return placeIn(text) != null || focused(context) != null || (context.touched ?? []).length > 0 || context.state.widgets.some((widget) => widget.title != null && has(text, normalizeText(widget.title).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}

/** Whether the series a request names is on the panel only inside an account or a formula. */
function isInside(context: AssistantContext, text: string): boolean {
  const refs = findNames(text, context.index).hits.flatMap((hit) => hit.topic.refs ?? []);
  const held = widgetsHolding(context.state, refs);
  return held.exact.length === 0 && held.inside.length > 0;
}

/** The mark a request names, with the words that name it. */
function cutMark(text: string): { mark: Mark; word: string } | null {
  const marks: Array<[Mark, string]> = [
    ["stack", "(?:(?:en|a|con|como|in|to|as|with) )?(?:(?:barras|areas) )?apilad[oa]s?|(?:(?:in|to|as|with) )?stacked(?: bars?| areas?)?"],
    ["bars", "(?:(?:en|a|con|como|de|in|to|as|with) )?(?:barras?|columnas?|bars?)(?! de ancho| wide)"],
    ["area", "(?:(?:en|a|con|como|de|in|to|as|with) )?(?:un |an )?areas?"],
    ["line", "(?:(?:en|a|con|como|de|in|to|as|with) )?(?:una |a )?(?:lineas?|lines?)"],
  ];
  for (const [mark, pattern] of marks) {
    const match = new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`).exec(text);
    if (match) return { mark, word: match[0] };
  }
  return null;
}

/** The reading a request names ("interanual", "base 100"), with the words that name it. */
function readingSaid(text: string): { transform: Transform; word: string } | null {
  const lead = "(?:(?:en|a|como|in|to|as) )?(?:(?:su |la |its |the )?(?:variacion|cambio|change) )?";
  const readings: Array<[Transform, string]> = [
    ["yoy", `${lead}(?:interanual(?:es)?|yoy|year[ -]over[ -]year|contra un ano atras)(?: change)?`],
    ["index", `${lead}(?:base 100|indice 100|normalizad[oa]s?|rebased to 100)`],
    ["cumsum", `${lead}(?:acumulad[oa]s?|cumulative)`],
    ["diff", "(?:(?:en|a|como|in|to|as) )?(?:variacion absoluta|absolute change)"],
    ["pct", "(?:(?:en|a|como|in|to|as) )?(?:variacion(?:es)?(?: porcentual(?:es)?| mensual(?:es)?| diarias?)?|cambio porcentual|percent(?:age)? change|% change)"],
    ["level", "(?:(?:en|a|como|in|to|as) )?(?:niveles|nivel|valores (?:originales|publicados)|published values|levels?)"],
  ];
  for (const [transform, pattern] of readings) {
    const match = new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`).exec(text);
    if (match) return { transform, word: match[0] };
  }
  return null;
}

/** The reply that asks which widget, with the ones that fit. Nothing is changed. */
function ask(context: AssistantContext, widgets: WidgetSpec[]): AssistantReply {
  const t = T[context.locale];
  const order = context.state.widgets;
  const named = widgets.slice(0, 6).map((widget) => t.editPlace(order.indexOf(widget) + 1, widgetName(context, widget)));
  return { text: t.editWhich(named, widgets.length - named.length), actions: [], citations: [], understood: true, settled: true, suggestions: [], read: "words" };
}

/** The reply for a target that is not on the panel. */
function missing(context: AssistantContext, target: Target): AssistantReply {
  const t = T[context.locale];
  return { text: target.by === "place" ? t.editNoPlace(context.state.widgets.length) : t.editNotThere, actions: [], citations: [], understood: true, settled: true, suggestions: t.suggestions.slice(0, 4), read: "words" };
}

/**
 * Applies changes to the widgets a request is about, one at a time and on the panel each one leaves, so a change the
 * widget's kind has no use for ("ponele rezago" on a table) is told as not done and never as done.
 */
function applyEdit(
  context: AssistantContext,
  target: Target,
  changes: Change[],
  duplicate = false,
  where: { to: "top" | "bottom" | "up" | "down" } | { to: "before" | "after"; anchor: string } | { to: "at"; place: number } | null = null,
): AssistantReply {
  const t = T[context.locale];
  if (target.widgets.length === 0) return missing(context, target);
  if (target.unsure) return ask(context, target.widgets);
  const known = (id: string) => context.index.has(id);
  const reply: AssistantReply = { text: "", actions: [], citations: [], understood: true, settled: true, suggestions: [], read: "words" };
  const lines: string[] = [];
  let state = context.state;
  const act = (action: DashboardAction): boolean => {
    const next = applyActions(state, [action], known);
    if (JSON.stringify(next) === JSON.stringify(state)) return false;
    state = next;
    reply.actions.push(action);
    return true;
  };
  let anchors: WidgetSpec[] = [];
  if (where && "anchor" in where) {
    const found = targetOf({ ...context, focus: undefined, touched: undefined, previous: undefined }, where.anchor, false);
    anchors = (found?.widgets ?? []).filter((widget) => !target.widgets.some((moved) => moved.id === widget.id));
    if (anchors.length === 0) return { ...reply, text: t.editNoAnchor(where.anchor), suggestions: t.suggestions.slice(0, 4) };
  }
  let last: string | null = null;
  target.widgets.forEach((widget, order) => {
    const name = widgetName(context, widget);
    let id = widget.id;
    if (duplicate) {
      const before = new Set(state.widgets.map((item) => item.id));
      const full = state.widgets.length >= MAX_WIDGETS;
      if (act({ type: "duplicateWidget", id })) id = state.widgets.find((item) => !before.has(item.id))?.id ?? id;
      else if (full) reply.actions.push({ type: "duplicateWidget", id });
      lines.push(t.editDuplicated(name));
      if (full) return;
    }
    const did: string[] = [];
    let useless = 0;
    for (const change of changes) {
      const current = state.widgets.find((item) => item.id === id);
      const patch = current ? change.patch(current) : null;
      const done = patch != null && act({ type: "updateWidget", id, patch });
      const after = state.widgets.find((item) => item.id === id);
      if (done && after) did.push(change.said(after));
      else useless += 1;
    }
    if (did.length > 0) lines.push(t.editChanged(name, did));
    if (useless > 0) lines.push(t.editUseless(name, t.kindNames[widget.kind], did.length > 0));
    if (where) {
      const from = state.widgets.findIndex((item) => item.id === id);
      const others = state.widgets.filter((item) => item.id !== id);
      const at = (other: string | undefined) => others.findIndex((item) => item.id === other);
      let to = from;
      if (where.to === "top") to = order;
      else if (where.to === "bottom") to = others.length;
      else if (where.to === "up") to = from - 1;
      else if (where.to === "down") to = from + 1;
      else if (where.to === "at") to = where.place - 1 + order;
      else if (where.to === "before") to = at(anchors[0]?.id);
      else to = at(last ?? anchors[anchors.length - 1]?.id) + 1;
      to = Math.max(0, Math.min(others.length, to));
      last = id;
      if (act({ type: "moveWidget", id, toIndex: to })) {
        const anchor = where.to === "before" ? anchors[0] : anchors[anchors.length - 1];
        lines.push("anchor" in where && anchor ? t.editMovedBy(name, where.to === "before", widgetName(context, anchor)) : t.editMoved(name, to + 1, state.widgets.length));
      } else lines.push(t.editInPlace(name));
    }
  });
  return finish(reply, lines, context);
}

/** What each kind of widget is, for a reader who asks what the one in front of them shows. */
const ABOUT_KIND: Record<AssistantLocale, Record<WidgetKind, string>> = {
  es: {
    chart: "un gráfico de series en el tiempo",
    stat: "una tarjeta con el último valor publicado de una serie",
    table: "una tabla con los valores de cada período",
    scatter: "una dispersión: cada punto es un período, con una serie en cada eje",
    correlation: "una correlación: cuánto se mueven juntas las series, de −1 a 1. No dice cuál causa a cuál",
    regression: "una regresión: cuánto de la primera serie acompañan las demás en el rango elegido. No dice qué causa qué",
    event: "una lectura de antes y después: las series alrededor de una fecha",
    heatmap: "un mapa de calor: una fila por año y una columna por período",
    sankey: "un grafo de rutas del dinero: de dónde sale y adónde va, con el ancho de cada enlace según el monto",
    auctions: "las licitaciones y colocaciones del Tesoro",
    maturities: "el perfil de vencimientos: cuánto capital y cuántos intereses vencen cada año",
    bridge: "el puente de reservas: de las reservas brutas a lo que queda, restando cada pasivo línea por línea",
    flows: "las compras de divisas del período contra lo que cambió el stock de reservas",
    definitions: "las definiciones de un tema, cada una con su fórmula y su número",
    simulation: "una simulación: contabilidad sobre series publicadas, no un modelo causal",
    sources: "la lista de fuentes con su licencia",
  },
  en: {
    chart: "a chart of series over time",
    stat: "a tile with the last published value of one series",
    table: "a table with the values of each period",
    scatter: "a scatter plot: each point is a period, with one series on each axis",
    correlation: "a correlation: how far the series move together, from −1 to 1. It does not say which causes which",
    regression: "a regression: how much of the first series goes along with the others over the selected range. It does not say what causes what",
    event: "a before-and-after reading: the series around a date",
    heatmap: "a heatmap: one row per year and one column per period",
    sankey: "a graph of money routes: where it comes from and where it goes, each link as wide as its amount",
    auctions: "the Treasury's auctions and placements",
    maturities: "the maturity schedule: how much capital and interest falls due each year",
    bridge: "the reserves bridge: from gross reserves to what is left, taking out each liability line by line",
    flows: "the foreign-currency purchases of the period against the change in the stock of reserves",
    definitions: "the definitions of a subject, each with its formula and number",
    simulation: "a simulation: arithmetic over published series, not a causal model",
    sources: "the list of sources with their licenses",
  },
};

/**
 * "¿Qué muestra esto?", "¿en qué unidad está?", "¿de dónde sale el último gráfico?": a question about a widget that is on
 * the panel, answered from what it draws and from what is published about its series.
 */
function aboutReply(context: AssistantContext, raw: string): AssistantReply | null {
  const { index, today, locale } = context;
  const t = T[locale];
  if (context.state.widgets.length === 0) return null;
  const text = normalizeText(raw).replace(/[¿?¡!.,;:]/g, " ").replace(/\s+/g, " ").trim();
  // "¿Qué son las bandas?" in front of a chart that has them: the ones of the chart, and not the exchange-rate measure.
  const seen = focused(context);
  if (seen?.bands && has(text, `(?:que|para que|como|what|how|explica\\w*|explain) (?:son|es|significan?|miden?|muestran?|dicen|sirven|se (?:leen|calculan)|are|is|do|does)? ?(?:las|los|la|the|estas|these|esas)? ?${BAND_NOUN}`) && !findNames(text, index).hits.some((hit) => (hit.topic.refs ?? []).length > 0)) {
    return finish({ text: "", actions: [], citations: [], understood: true, settled: true, suggestions: [], read: "words" }, [`${widgetName(context, seen)}. ${t.bandsAbout(bandsInWords(locale, seen.bands))}`], context);
  }
  // "¿Qué es el pronóstico?", "¿cuánto da el pronóstico?": how it is made. Its figures are on the card.
  if (seen?.forecast && seen.series[0] && has(text, FORECAST_NOUN) && /^(?:(?:y|and) )?(?:que|cual|cuanto|como|de donde|para que|explica\w*|es|what|how|where|is|explain) /.test(text) && !namesSeries(index, text)) {
    return finish(plainReply(""), [`${widgetName(context, seen)}. ${t.forecastAbout(forecastInWords(context, seen.forecast, seen.series[0]))}`], context);
  }
  // "What is the latest value?" asks for the value, not for what the widget is.
  const one = /^(?:what is|what s) (?:the|its) (?:latest|last|current|unit|source|frequency)(?![a-z])/.test(text);
  const what = !one && has(text, "que (?:muestra|es|mide|dice|significa|representa|grafica|hay|estoy viendo)|explica(?:me|melo|mela|lo|la)?|de que se trata|what (?:is|does|am i)|explain|tell me about|describe");
  const unit = has(text, "unidad(?:es)?|en que (?:esta|viene)|medid[oa]|units?|measured");
  const source = has(text, "fuente|de donde (?:salen?|vienen?|salio|sacan)|quien (?:lo |la )?publica|source|who publishes|where do(?:es)?|where is (?:this|it) from");
  const value = has(text, "ultimo (?:valor|dato)|cuanto (?:vale|esta|da|marca|dio)|valor actual|last value|latest|current value|how much is|cuando (?:se )?actualizo|hasta cuando llega|last updated");
  const often = has(text, "cada cuanto|frecuencia|how often|frequency");
  if (!what && !unit && !source && !value && !often) return null;
  if (has(text, `${REMOVE_ORDER}|agrega\\w*|suma\\w*|add|fuentes|sources`)) return null;
  const target = targetOf(context, text);
  if (!target || target.widgets.length === 0) return null;
  // A series named with no widget is the question that was there: "¿qué es la base monetaria?".
  if (target.by === "series" || (target.by === "kind" && !has(text, "est[eao]|es[eao]|this|that|panel"))) return null;
  if (target.by === "touched" || (target.by === "previous" && !what)) return null;
  if ((target.by === "focus" || target.by === "previous") && !has(text, `${POINTS_AT_WIDGET}|${CHART_NOUN}|${WIDGET_NOUN}`)) {
    // With no word that points, only a question that names nothing else is about the widget in focus.
    const words = text.replace(new RegExp(`(?<![a-z])(?:que|en|es|esta|la|el|los|de|donde|salen?|cual|cuanto|unidad|fuente|muestra|mide|ultimo|valor|datos?|vale|hoy|ahora|cada|frecuencia|vienen?|significa|what|where|is|its|the|do|does|show|unit|source|last|latest|current|value|data|come|from|how|often|much|now|publica|quien|actual|explicame|explain|se|actualizo|cuando)(?![a-z])`, "g"), " ").trim();
    if (words.length > 0) return null;
  }
  // The routes, the auctions and the like name no series: their sources are the list of all of them.
  if (source && !what && target.widgets.every((widget) => widget.series.length === 0)) return null;
  const only = (one: boolean) => one && !what;
  const reply: AssistantReply = { text: "", actions: [], citations: [], understood: true, settled: true, suggestions: [], read: "words" };
  const lines: string[] = [];
  for (const widget of target.widgets.slice(0, 3)) {
    const name = nameAtStart(context, widget);
    if (what || (!unit && !source && !value && !often)) {
      lines.push(t.aboutWidget(name, ABOUT_KIND[locale][widget.kind]));
      const how: string[] = [];
      if (widget.series.length > 0 && widget.transform !== "level") how.push(t.aboutReading(t.transforms[widget.transform]));
      if (widget.bands) how.push(t.bandsAbout(bandsInWords(locale, widget.bands)));
      if (widget.period) how.push(t.periodAbout(periodInWords(locale, widget.period)));
      if (widget.forecast && widget.series[0]) how.push(t.forecastAbout(forecastInWords(context, widget.forecast, widget.series[0])));
      if (widget.layers?.length) how.push(t.layersAbout(layersInWords(context, widget.layers)));
      if (widget.projection) how.push(t.aboutProjection(widget.projection));
      if (widget.lag) how.push(t.aboutLag(widget.lag));
      if (widget.anchors) how.push(t.aboutAnchors(widget.anchors.map((anchor) => eventById(anchor)?.[locale] ?? anchor).join("; ")));
      if (how.length > 0) lines.push(how.join(" "));
    }
    if (widget.series.length === 0) {
      if (!what) lines.push(t.aboutWidget(name, ABOUT_KIND[locale][widget.kind]));
      continue;
    }
    for (const item of widget.series.slice(0, 4)) {
      const title = refTitle(index, item);
      const metas = seriesRefIds(item).flatMap((id) => index.get(id) ?? []);
      const column = refColumn(index, item);
      const found = column ? valueAt(column, dayNumber(today)) : null;
      const parts: string[] = [];
      if (what) {
        const [meta] = metas;
        const entry = meta && "id" in item ? DEFINITIONS.find((one) => one.seriesId === meta.id) : undefined;
        const definition = meta && "id" in item ? (entry?.formula ?? meta.formula) : null;
        // The definitions are published in English. The ones with a Spanish text are given in it, and of the rest a Spanish
        // reply says where they are: it does not go from one language to the other.
        const inSpanish = (entry ? DEFINITION_TEXT_ES[entry.id]?.formula : undefined) ?? (meta && "id" in item ? SERIES_FORMULA_ES[meta.id] : undefined);
        if (!definition) parts.push(...("id" in item ? [] : [t.aboutAccount]));
        else parts.push(locale === "es" ? (inSpanish ?? t.aboutInEnglish) : definition);
      }
      if (what || only(unit)) parts.push(t.aboutUnit(refUnit(index, item) === FORMULA_UNIT ? t.aboutNoUnit : unitShown(refUnit(index, item)).unit));
      if (what || only(source)) parts.push(t.aboutSource([...new Set(metas.map((meta) => meta.publisher))].join(", ")));
      if (only(often)) parts.push(t.aboutOften([...new Set(metas.map((meta) => t.published[meta.frequency]))].join(", ")));
      if ((what || only(value)) && found) {
        const shown = unitShown(refUnit(index, item));
        parts.push(t.aboutValue(`${formatValue(found.value * shown.scale, locale)}${shown.unit.startsWith("%") ? "%" : ""}`, isoDay(found.day)));
      }
      lines.push(`${title}. ${parts.join(" ")}`);
      // A running total has two figures, the one on the card and its last datum. Each is told as what it is.
      if ((what || value) && widget.transform === "cumsum") {
        const range = cardRange(context, widget);
        const read = seriesOfCard(context, widget, item, range);
        if (read) lines.push(accruedNote(read, range, widget.period != null, locale));
        if (reply.suggestions.length === 0) reply.suggestions = nextQuestions(null, read?.adds ?? false, locale);
      }
      for (const meta of metas) {
        const cited = cite(index, meta.id, dayNumber(today));
        if (cited) reply.citations.push(cited);
      }
    }
    if (widget.series.length > 4) lines.push(t.aboutMore(widget.series.length - 4));
  }
  return finish(reply, lines, context);
}

// ── A question about the card in focus ─────────────────────────────────────

/** Series whose data are what moved in each period. Every other one is a level, a price, a rate or an index. */
const PERIOD_AMOUNTS =
  /^(?:sfin\.debt\.(?:flow|paid)\.|bcra\.monetarias\.(?:78|79|80|81|82|46|47|48|49|5\d)$|sspm\.(?:142\.3|172\.3|452|373\.9|74\.3|349\.2|160\.2|182\.1|185\.1|330\.3|367\.3)_?|wb\.DT\.TDS)/;
/** Published as the change of each month: one datum says little of a year, and they do not add up. */
const PERIOD_CHANGES = new Set(["bcra.monetarias.27"]);

/** The opening of a question with no question mark. */
const OPENS_QUESTION = /^(?:(?:y|e|and|pero|but|entonces|so) )*(?:que(?! (?:use|siga|vuelva|tenga|quede|muestre) )|cual|cuales|cuant[oa]s?|como|por ?que|cuando|donde|de donde|quien|quiere decir|significa que|es decir que|what|which|how|why|where|who|when|is|are|was|were|did|does|do|has|have|will|so) /;
const ORDER_STEMS = "agrega|anadi|pone|saca|quita|borra|elimina|dibuja|grafica|hace|pasa|cambia|converti|move|mueve|manda|lleva|corre|duplica|compara|cruza|marca|arma|trae|carga|junta|agranda|achica|ensancha|suma|usa|deja|proyecta|titula|renombra|extende";
const opensQuestion = (raw: string): boolean => OPENS_QUESTION.test(`${normalizeText(raw)} `);
/**
 * A question written with no sign and no question word: "antes pagabamos menos que ahora", "esta subiendo o bajando", "el
 * maximo", "decime si subió". The words are close to those of an order ("ahora más ancho", "bajo Macri"), so they are few,
 * and such a message is only answered when a reading fits it.
 */
const QUESTION_UNMARKED = new RegExp(
  "^(?:(?:y|e|and|pero|but|entonces|so|o sea|osea|creo que|me parece que|i think) )*(?:" +
    "(?:decime|contame|explicame|quiero saber|quisiera saber|necesito saber|me gustaria saber|no entiendo|tell me|explain|i want to know) .+|" +
    "(?:antes|ahora)(?: se| le| les| nos| ya)? (?:pag|deb|gast|cobr|compr|vend|era|es|hay|habia|val|vale|cost|cuest|esta|sub|baj|crec)[a-z]* .+|" +
    "(?:se )?(?:pag|deb|gast|cobr|compr|vend)[a-z]* (?:[a-z]+ ){0,3}(?:mas|menos) .+|" +
    "(?:subio|subieron|bajaron|crecio|crecieron|cayo|cayeron|aumentaron|bajo(?! (?:el|la|los|las|un|una|macri|milei|alberto|cristina)(?![a-z]))|sube o baja|baja o sube)(?: .+)?|" +
    "(?:esta|estan|viene|vienen|sigue|siguen) (?:subiendo|bajando|creciendo|cayendo|aumentando|disminuyendo|en alza|en baja)(?: .+)?|" +
    "(?:(?:el|la|su|the|its) )?(?:maximo|minimo|pico|promedio|total|average|high|low|highest|lowest|maximum|minimum|peak)(?: .+)?|" +
    "(?:we|it|they) (?:used to|pay|paid|were|was|went|is|are|rose|fell|has been|have been) .+" +
    ")$",
);
const asksUnmarked = (raw: string): boolean => QUESTION_UNMARKED.test(withoutSlips(normalizeText(raw).replace(/[.]+(?= |$)/g, "").trim()));
const marksQuestion = (raw: string): boolean => /[¿?]/.test(raw) || opensQuestion(raw);
/** Whether a message may be a question, whatever it is about. Only those read the panel before a model is asked. */
const asksSomething = (raw: string): boolean => marksQuestion(raw) || asksUnmarked(raw);
/** An order says who does it or to what: "¿lo pasás?", "agregale", "ponerlo". The bare "¿qué pasa?", "¿baja?", "¿cuánto suma?" ask. */
const ORDER_SAID = `(?:${ORDER_STEMS})(?:s|r|me|le|les|lo|la|los|las|melo|mela|melos|melas|selo|sela|rle|rles|rlo|rla|rlos|rlas|rme)|(?:can|could|would) you(?! (?:please )?(?:tell|say|explain))|(?:add|put|remove|delete|draw|plot|turn|switch|convert|set|move|rename|duplicate|resize|widen) (?:it|this|that|the|a|an|to|me)|(?:make|change) (?:it|this|that)(?! (?:rise|fall|go|move|change))`;
const ORDER_OPENS = `^(?:(?:y|and|ahora|now|then|despues|please|por favor) )*(?!hace (?:un|\\d|mucho|poco|dos|tres|cuanto))(?:${ORDER_STEMS}|mostra(?:me)?|add|show|put|make|remove|delete|draw|plot|compare|turn) `;
const ORDER_AFTER = `(?:\\?|[.,;] ?| y | and )\\s*(?:y |and )?(?:${ORDER_STEMS}|mostra(?:me)?|add|show me|put|make it|remove|delete|draw|plot)(?:[a-z]*) `;
/** A new widget asked for with a question: "¿me mostrás un gráfico de…?", "¿hay una tabla…?". */
const WIDGET_ASKED = `(?:un|una|otro|otra|nuev[oa]|a|an|another|new) (?:nuev[oa] |new )?(?:${CHART_NOUN}|${WIDGET_NOUN}|tablas?|tables?)`;
/** The guide or the panel. */
const NOT_THE_CARD = "podes|puedes|sabes|ayuda\\w*|help|can i|do i|puedo|panel|tablero|dashboard|vistas?|views?|widgets|graficos|charts|fuentes|sources";
/** What other cards are about: the maturities, the auctions. */
const OTHER_SUBJECT = "venc\\w*|falls? due|maturit\\w*|licitacion\\w*|auctions?";
/** The words a question about any card is asked with. A series is not named by them, though some title has them. */
const QUESTION_WORDS =
  "antes|ahora|hoy|mas|menos|mayor|menor|mucho|poco|tanto|promedio|media|maximo|minimo|total|suma|tendencia|cambio|cambia|variacion|subio|sube|suba|bajo|baja|subiendo|bajando|crecio|crece|pag\\w+|deb(?:e|en|emos|iamos)|gast\\w+|cobr\\w+|vale|valia|mes|meses|mensual(?:es)?|ano|anos|anual(?:es)?|dia|dias|trimestre|ultim[oa]s?|primer[oa]?|alto|alta|decir|significa|problema|interanual|" +
  "pay\\w*|paid|month(?:s|ly)?|years?|yearly|day|days|average|total|high|low|highest|lowest|more|less|than|before|rate|mean|means|value|last|latest|rise|rose|fall|fell|much|now|current|does|did|used|change|changed|trend";
const UNIT_ASKED = "(?:en|in) (?:millones de )?(dolares|usd|pesos|ars|dollars|terminos reales|real terms)";

const datesOutOf = (text: string, dates: DateHit[]): string => dates.reduce((current, hit) => `${current.slice(0, hit.index)}${" ".repeat(hit.length)}${current.slice(hit.index + hit.length)}`, text);
const stemOf = (word: string): string => word.replace(/(?:es|s)$/, "");

/** The words that name the card: its title, the titles of its series and its unit. */
function cardWords(context: AssistantContext, widget: WidgetSpec): Set<string> {
  const { index, locale } = context;
  const units = widget.series.map((item) => normalizeText(refUnit(index, item))).join(" ");
  const money = `${/usd|dolar/.test(units) ? " dolar dolares dollar dollars usd" : ""}${/ars|pesos/.test(units) ? " peso pesos ars" : ""}`;
  const said = normalizeText([widgetName(context, widget), ...widget.series.flatMap((item) => [refTitle(index, item), ...seriesRefIds(item).map((id) => index.get(id)?.title ?? "")]), units].join(" ")).replace(/[./%+-]/g, " ");
  const asEnglish: Array<[RegExp, string]> = locale === "en" ? [[/interes/, " interest"], [/capital/, " principal capital"], [/deuda/, " debt"], [/reserva/, " reserves"], [/inflacion/, " inflation"], [/base monetaria/, " monetary base"]] : [];
  return new Set(`${said}${money}${asEnglish.map(([pattern, words]) => (pattern.test(said) ? words : "")).join("")}`.split(" ").map(stemOf));
}

/** Whether a question names a series, or something the panel knows by a name, that is not on the card. */
function namesAnother(context: AssistantContext, widget: WidgetSpec, text: string): boolean {
  const { index } = context;
  const own = cardWords(context, widget);
  const keys = new Set(widget.series.flatMap((item) => [seriesRefKey(item), ...seriesRefIds(item)]));
  const ofCard = (word: string) => own.has(stemOf(word)) || carriesNothing(word) || has(word, QUESTION_WORDS) || /^\d+$/.test(word);
  const words = (from: number, to: number) => text.slice(from, to).split(/[^a-z0-9]+/).filter(Boolean);
  const subject = new RegExp(`(?<![a-z0-9])(?:${OTHER_SUBJECT})(?![a-z0-9])`).exec(text)?.[0];
  if (subject && ![...own].some((word) => word.slice(0, 4) === subject.slice(0, 4)) && widget.kind !== "auctions") return true;
  const { hits, choices } = findNames(text, index);
  // "Deuda: intereses pagados": the words before the colon are the family and not the series. "¿Bajó la deuda?" asks about
  // the debt, and "¿bajaron los intereses de la deuda?" about the card.
  const titles = widget.series.map((item) => normalizeText(refTitle(index, item).replace(/^[^:.]{3,30}[:.] /, "")));
  const inTitle = new Set(titles.join(" ").split(/[^a-z0-9]+/).filter((word) => !carriesNothing(word)).map(stemOf));
  const saysSeries = words(0, text.length).some((word) => inTitle.has(stemOf(word)) && !has(word, QUESTION_WORDS));
  const family = (from: number, to: number) => !saysSeries && !words(from, to).every((word) => inTitle.has(stemOf(word)) || carriesNothing(word) || has(word, `${QUESTION_WORDS}|usd|ars|dolar(?:es)?|pesos?|dollars?`));
  return (
    hits.some((hit) => {
      const refs = hit.topic.refs ?? [];
      if (refs.length > 0 && refs.every((item) => keys.has(seriesRefKey(item)) || seriesRefIds(item).every((id) => keys.has(id)))) return false;
      return !words(hit.index, hit.end).every(ofCard) || family(hit.index, hit.end);
    }) || choices.some((choice) => !words(choice.index, choice.end).every(ofCard))
  );
}

/** The dates a question names, and what it does with them. */
function datesOfQuestion(context: AssistantContext, text: string): DatesSaid {
  const { today } = context;
  const until = (stretch: Stretch): Stretch => ({ from: stretch.from, to: stretch.to > today ? today : stretch.to });
  // "¿Qué pasó en marzo?": the last March there was. A month with its year is left as it is.
  const monthNames = Object.keys(MONTHS).filter((name) => name.length > 3).join("|");
  const spelled = numberWords(text).replace(new RegExp(`(?<![a-z0-9])(en|de|desde|que|hasta|in|since|from|of|than) (${monthNames})(?![a-z0-9]| (?:de |del |of )?\\d)`, "g"), (_, lead: string, name: string) => {
    const [year, month] = [Number(today.slice(0, 4)), MONTHS[name] ?? 1];
    return `${lead} ${name} ${month > Number(today.slice(5, 7)) ? year - 1 : year}`;
  });
  // "Ahora" and "hoy" are the latest data, which is what a question is read against when it gives no second date.
  const dates = findDates(spelled, today).filter((hit) => !/^[a-z ]+$/.test(spelled.slice(hit.index, hit.index + hit.length)));
  const [first, second] = dates.map((hit) => until({ from: hit.start, to: hit.end }));
  const before = dates[0] ? spelled.slice(0, dates[0].index) : "";
  const than = /(?:^|\s)(?:que|than|contra|vs|versus|respecto (?:de|a)|comparad\w+ (?:con|a)|compared (?:to|with)|against)(?: (?:en|in|el|la|de|lo|the))*\s*$/.test(before);
  if (first && second) {
    if (first.from > second.from) return { base: second, against: first };
    // "¿En 2022 pagamos más que en 2024?" says more of the first year, and the change is read towards the second.
    const between = spelled.slice(dates[0]?.index ?? 0, dates[1]?.index ?? 0);
    return { base: first, against: second, ...(has(between, "que|than") ? { ofBase: true } : {}) };
  }
  if (first) {
    if (than) return { base: first, than: true };
    return /(?:^|\s)(?:desde|a partir de|since|from|starting)(?: (?:el|la|los|fines de|principios de|mediados de|the|in|early|late))*\s*$/.test(before) ? { base: first } : { within: first };
  }
  const year = Number(today.slice(0, 4));
  if (has(spelled, "(?:el )?ano (?:pasado|anterior)|(?:than|in|to|with|since) last year")) {
    const last = { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
    return has(spelled, "(?:en|durante|in|during)(?: el)? (?:ano pasado|ano anterior|last year)") && !has(spelled, "que en|than in") ? { within: last } : { base: last, than: !has(spelled, "desde|since") };
  }
  const ago = /(?:hace|de hace) (\d{1,2}|un) (anos?|mes(?:es)?)|(\d{1,2}|a|one) (years?|months?) ago/.exec(spelled);
  if (ago) {
    const said = ago[1] ?? ago[3] ?? "1";
    const count = (/^\d+$/.test(said) ? Number(said) : 1) * (/^(?:ano|year)/.test(ago[2] ?? ago[4] ?? "") ? 12 : 1);
    const day = new Date(`${today}T00:00:00Z`);
    day.setUTCMonth(day.getUTCMonth() - count);
    const iso = day.toISOString().slice(0, 10);
    return { base: { from: iso, to: iso }, than: true };
  }
  if (has(spelled, "(?:(?:de|del|en|por|para) (?:el |este )?|este )ano(?! (?:pasado|anterior|que))|en lo que va del ano|(?:this|the|current) year|ytd|year to date") && !has(spelled, "ultimo ano|in the last year")) {
    return { within: { from: `${year}-01-01`, to: today } };
  }
  const recent = relativeRange(spelled, today);
  // "El último mes" is the last datum, and not a stretch.
  if (recent && !has(spelled, "(?:ultimo|last|past) (?:mes|month|dia|day)")) return { months: Math.max(1, Math.round((dayNumber(recent.to) - dayNumber(recent.from)) / 30.4375)) };
  if (has(spelled, "interanual|year over year|yoy|contra un ano atras")) return { months: 12 };
  // "El promedio de 12 meses" is the one of the last twelve.
  const long = /(?<![a-z0-9])(?:de|en|of|over|in) (?:los |las |the )?(\d{1,3}) (anos?|mes(?:es)?|years?|months?)(?![a-z])/.exec(spelled);
  if (long) return { months: Number(long[1]) * (/^(?:ano|year)/.test(long[2] ?? "") ? 12 : 1) };
  // A government or a measure is a date: "desde que asumió Milei", "con Macri".
  const term = TERMS.find((entry) => entry.keys.some((key) => has(spelled, key)));
  if (term) {
    // "¿Con Macri pagábamos menos?" measures the whole term against now. "¿Cuánto subió con Macri?" goes from one end to the other.
    if (has(spelled, "mas|menos|mayor|menor|more|less|higher|lower") && !has(spelled, "desde|since")) return { base: { from: term.from, to: term.to ?? today }, than: true };
    if (has(spelled, "(?:con|durante|en el gobierno de|bajo|under|during|with)(?: [a-z]+){0,3}") && !has(spelled, "desde|since")) return { base: { from: term.from, to: term.from }, ...(term.to ? { against: { from: term.to, to: term.to } } : {}) };
    return { base: { from: term.from, to: term.from } };
  }
  const event = new RegExp(EVENT_CUE.source).test(spelled) ? eventById(findEvents(spelled).ids[0] ?? "") : undefined;
  return event ? { base: { from: event.date, to: event.date } } : {};
}

/** A series of a card as the card reads it, in the unit its figures are written in. */
function seriesOfCard(context: AssistantContext, widget: WidgetSpec, item: SeriesRef, range: Stretch): CardSeries | null {
  const { index, locale, today } = context;
  const column = refColumn(index, item);
  if (!column || column.days.length === 0) return null;
  const frequency = refFrequency(index, item);
  // An event chart reads from the day of its event, which is no base for the rest of the range: it is read as published.
  const drawn: Transform = widget.kind === "event" ? "level" : widget.transform;
  const steps: Transform = drawn === "cumsum" ? "level" : drawn;
  const [from, to] = [dayNumber(range.from), Math.min(dayNumber(range.to), dayNumber(today))];
  const history =
    steps === "index"
      ? (() => {
          const base = sliceColumn(column, from, to).values[0];
          const all = sliceColumn(column, 0, to);
          return base ? { days: all.days, values: all.values.map((value) => (value / base) * 100) } : { days: [], values: [] };
        })()
      : transformColumn(column, steps, frequency, Math.min(column.days[0] ?? 0, from), to);
  const published = refUnit(index, item);
  const shown = unitShown(published === FORMULA_UNIT ? "" : published);
  const scale = steps === "level" || steps === "diff" ? shown.scale : 1;
  const amounts = (id: string) => PERIOD_AMOUNTS.test(id);
  // An amount in dollars is still the amount of its month. Over the price index it is too, but its sum is in no unit.
  const converted = "op" in item && item.op === "ratio" && amounts(item.a) && !amounts(item.b);
  const adds =
    drawn === "cumsum" ||
    (steps === "level" &&
      ("id" in item ? amounts(item.id) : "op" in item && (((item.op === "sum" || item.op === "diff") && amounts(item.a) && amounts(item.b)) || (converted && isFxRate(index.get(item.b))))));
  const values = history.values.map((value) => value * scale);
  const inRange = sliceColumn({ days: history.days, values }, from, to).values;
  return {
    title: refTitle(index, item),
    unit: steps === "pct" || steps === "yoy" ? "%" : steps === "index" ? "" : shown.unit,
    frequency,
    adds,
    averaged: adds || converted || steps === "pct" || steps === "diff" || ("id" in item && PERIOD_CHANGES.has(item.id)),
    history: { days: history.days, values },
    reading: steps === "level" ? null : T[locale].transforms[steps],
    accrued: drawn === "cumsum" ? inRange.reduce((total, value) => total + value, 0) : null,
  };
}

const cardRange = (context: AssistantContext, widget: WidgetSpec): Stretch => {
  const range = widgetRange(widget.period, context.state.range);
  return range.to > context.today ? { from: range.from, to: context.today } : range;
};

/**
 * "¿Está subiendo?", "¿cuándo fue el máximo?", "¿antes pagábamos menos que ahora?" with a card in focus: answered in words
 * from the data of the card, and nothing on the panel changes. A question none of the readings fits gets a summary that
 * says so. Null for what is not such a question: an order in the form of one ("¿lo pasás a barras?", "¿y en dólares?"),
 * one that names another series or asks for a widget, and one about the guide or the panel. Those keep their reading.
 */
export function focusAnswer(context: AssistantContext, raw: string): AssistantReply | null {
  const { index, locale } = context;
  const say = T[locale];
  const inFocus = focused(context);
  // After "agregá el riesgo país y…", what is asked is about the widget just drawn.
  if (!inFocus || (context.touched ?? []).some((id) => id !== inFocus.id) || raw.length > MAX_GUIDE_CHARS || !asksSomething(raw)) return null;
  // The signs are taken out first: they tell a second request from the first.
  const signs = raw.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f¿¡]/g, "");
  const text = withoutSlips(normalizeText(raw).replace(/[.]+(?= |$)/g, "").trim());
  const opens = opensQuestion(raw);
  if (has(text, ORDER_SAID) || new RegExp(ORDER_OPENS).test(`${text} `) || new RegExp(ORDER_AFTER).test(`${signs} `) || has(text, WIDGET_ASKED)) return null;
  // The points of a comparison, the bands and the forecast of a chart have their own answers.
  const points = comparePoints(context.state.compare).length > 0 || /(?<![a-z0-9])[a-d](?![a-z0-9])/.test(text) ? compareReply(context, raw, null) : null;
  if (points && points.actions.length === 0) return null;
  if (has(text, BAND_NOUN) || has(text, FORECAST_NOUN)) return null;
  const placed = targetOf(context, text, false);
  const widget = placed && (placed.by === "place" || placed.by === "title") && placed.widgets.length === 1 ? (placed.widgets[0] as WidgetSpec) : inFocus;
  const dates = findDates(text, context.today);
  const named = datesOutOf(text, dates).replace(new RegExp(`(?<![a-z0-9])${UNIT_ASKED}(?![a-z0-9])`, "g"), " ");
  if (namesAnother(context, widget, named)) return null;
  // "El promedio de 200 ruedas", "¿y su volatilidad?": an operation to draw, unless it is asked what it is.
  const windowed = new RegExp(WINDOW_SAID.source).exec(text);
  // "¿Y la tendencia?" asks where it is going, and is read. "¿Con la tendencia?" asks for the line.
  const heading = has(text, "tendencia|trend") && !has(text, "con|sin|with|without|recta|linea|line");
  const operation = (windowed != null && !/ultim|last/.test(windowed[1] ?? "") && (!opens || /rued|dia|day|session|semana|week/.test(windowed[2] ?? ""))) || has(text, `${WINDOW_WORD}|volatilidad|volatility`) || (!heading && statisticIn(text) != null);
  if (operation && !opens) return null;
  // Its last figure, its unit, its source and what it is. An operation it does not hold has no reading, and is said so.
  const question = operation ? null : readCardQuestion(withoutUnit(text), datesOfQuestion(context, text));
  // "¿Y interanual?", "¿en barras?": the way it is drawn and nothing asked of it.
  const draws = cutMark(text) != null || readingSaid(text) != null;
  if (!opens && draws && question?.claim == null && !heading) return null;
  // With no sign of a question, what no reading fits is left as it was.
  if (!question && !marksQuestion(raw)) return null;
  const asked = question && question.reading !== "last" ? null : aboutReply(context, raw);
  if (asked) return { ...asked, read: "words", settled: true };
  if (!question) {
    if (has(text, NOT_THE_CARD)) return null;
    const present = panelReply(context, raw);
    // An edit said as a question, or an answer about something the panel has a text for. What the words would only add to
    // the panel, or move on it, was not asked for: nothing in them names another series or a widget.
    if (present.understood && (present.actions.length === 0 || present.actions.some((action) => action.type === "updateWidget"))) return null;
    // "¿Me explicás qué significa?" asks what the card is.
    const meant = !operation && has(text, "signific\\w*|expli\\w+|que es|de que se trata|de que va|meaning|explain\\w*|what (?:is|does) (?:this|it)") ? aboutReply(context, say.askWhat) : null;
    if (meant) return { ...meant, read: "words", settled: true };
  } else if (question.reading === "last" && has(text, NOT_THE_CARD)) return null;
  const reply = plainReply("");
  const range = cardRange(context, widget);
  const chosen = askedSeries(context, widget, named);
  const all = chosen.flatMap((item) => {
    const read = seriesOfCard(context, widget, item, range);
    return read && sliceColumn(read.history, dayNumber(range.from), dayNumber(range.to)).days.length > 0 ? [{ item, read }] : [];
  });
  if (all.length === 0) {
    reply.suggestions = [say.askWhat, say.askSource];
    return finish(reply, [widget.series.length === 0 ? say.cardNoWords(nameAtStart(context, widget), ABOUT_KIND[locale][widget.kind]) : say.cardNoData(nameAtStart(context, widget), range.from, range.to)], context);
  }
  const series = all.slice(0, 4);
  const answered = question ?? { reading: "summary" as const, high: false, low: false, averages: false, claim: null, dates: {} };
  const { lines, step } = answerCard(series.map(({ read }) => read), answered, range, widget.period != null, locale);
  if (all.length > series.length) lines.push(say.aboutMore(all.length - series.length));
  const asUnit = new RegExp(`(?<![a-z0-9])${UNIT_ASKED}(?![a-z0-9])`).exec(text)?.[1];
  const units = normalizeText(series.map(({ read }) => read.unit).join(" "));
  if (asUnit && !(/^(?:dolares|usd|dollars)$/.test(asUnit) ? /usd|dolar/.test(units) : /^(?:pesos|ars)$/.test(asUnit) && /ars|pesos/.test(units))) lines.push(say.cardUnit(/^(?:pesos|ars)$/.test(asUnit) ? null : asUnit));
  // Pesos of each moment grow with prices: a rise in them is not yet a rise.
  else if (answered.reading !== "last" && !(answered.reading === "at" && answered.dates.within) && series.some(({ item, read }) => "id" in item && read.reading == null && isPesoUnit(read.unit) && !/de \d{4}/.test(read.unit))) lines.push(say.cardNominal);
  for (const { item } of series) {
    for (const id of seriesRefIds(item)) {
      const cited = cite(index, id, dayNumber(range.to));
      if (cited) reply.citations.push(cited);
    }
  }
  const lead = series[0];
  reply.suggestions = nextQuestions(answered.reading, lead?.read.adds ?? false, locale);
  if (step && lead && "id" in lead.item) reply.suggestions = [...reply.suggestions.slice(0, 2), say.eventAround(refTitle(index, lead.item), step)];
  return finish(reply, lines, context);
}

/** "¿Cuándo fue el máximo? y pasalo a barras": the question is answered and what follows its sign is carried out. */
function askedThenOrdered(context: AssistantContext, raw: string): AssistantReply | null {
  const said = /^([^?]+\?)\s*(?:[,.;]\s*)?(?:(?:y|and)\s+)?(\S[\s\S]*)$/i.exec(raw);
  const answered = said?.[1] && focused(context) ? focusAnswer(context, said[1]) : null;
  if (!answered || !said?.[2]) return null;
  const order = readMessage(context, said[2]);
  if (!order.understood) return null;
  return { ...order, text: `${answered.text}\n${order.text}`, citations: [...answered.citations, ...order.citations], settled: true, read: "words" };
}

const withoutUnit = (text: string): string => text.replace(new RegExp(`(?<![a-z0-9])${UNIT_ASKED}(?![a-z0-9])`, "g"), " ").replace(/\s+/g, " ").trim();

/** The series of a card a question means: the ones it names with words the others do not have, or all of them. */
function askedSeries(context: AssistantContext, widget: WidgetSpec, text: string): SeriesRef[] {
  if (widget.series.length < 2) return widget.series;
  const titles = widget.series.map((item) => new Set(cardWords(context, { ...widget, title: refTitle(context.index, item), series: [item] })));
  const said = [...new Set(text.split(/[^a-z0-9]+/).filter((word) => word.length > 2 && !carriesNothing(word) && !has(word, QUESTION_WORDS)).map(stemOf))];
  const telling = said.filter((word) => titles.some((title) => title.has(word)) && !titles.every((title) => title.has(word)));
  const scores = titles.map((title) => telling.filter((word) => title.has(word)).length);
  const best = Math.max(...scores);
  if (best === 0) return widget.series;
  const named = widget.series.filter((_, place) => scores[place] === best);
  if (named.length < 2) return named;
  // "La deuda con el FMI", next to the whole external debt: initials name one of them, and "deuda" is said of both.
  const initials = new Set((widget.series.map((item) => refTitle(context.index, item)).join(" ").match(/(?<![A-Za-z])[A-Z]{3,}(?![A-Za-z])/g) ?? []).map((word) => stemOf(word.toLowerCase())));
  const exact = widget.series.filter((_, place) => telling.some((word) => initials.has(word) && titles[place]?.has(word)));
  return exact.length > 0 ? exact : named;
}

// ── Widgets that name no series ────────────────────────────────────────────

/** The subjects the definitions are kept by, with the words that name each. No accents. */
const GROUP_WORDS: Array<[DefinitionGroup, string]> = [
  ["reserves", "reservas|reserves"],
  ["fx", "dolar(?:es)?|tipos? de cambio|cambiari[oa]s?|brechas?|dollars?|exchange rates?|fx"],
  ["prices", "precios|inflacion|ipc|prices|inflation|cpi"],
  ["money", "dinero|monetari[oa]s?|tasas(?: de interes)?|agregados|money|monetary|interest rates?|rates"],
  ["fiscal", "fiscal(?:es)?|recaudacion|gasto publico|impuestos|tax(?:es)?|spending"],
  ["debt", "deuda|bonos|debt|bonds"],
  ["external", "sector externo|comercio(?: exterior)?|exportaciones|importaciones|balanza|external|trade|exports|imports"],
  ["social", "social(?:es)?|empleo|salarios?|pobreza|trabajo|ingresos|jobs|employment|wages|poverty|income"],
  ["activity", "actividad|pbi|pib|emae|activity|gdp|output"],
  ["markets", "mercados?|acciones|merval|markets?|stocks|shares"],
];

const ADD_ORDER = "(?:agrega|suma|anadi|pone|mostra|muestra|arma|trae|carga|quiero|dame|inclui)\\w*|add|show|put|give me|include|insert|new|nuev[oa]|widget";
const BRIDGE_WORDS =
  "(?:puentes?|cascadas?|escaleras?) (?:de |del |de las |entre )?(?:las )?reservas|(?:puente|cascada) de (?:reservas )?brut[oa]s? a net[oa]s?|(?:de |desde )(?:las )?reservas brutas (?:a|hasta) (?:las )?(?:netas|liquidas)|reservas (?:brutas|netas) (?:linea por linea|paso a paso)|" +
  "(?:reserves?|gross[ -]to[ -]net) (?:bridge|waterfall)|(?:bridge|waterfall) (?:of|for|from) (?:the )?(?:gross )?reserves|(?:from )?gross (?:reserves )?to net reserves";
const FLOWS_WORDS =
  "compras?(?: netas)?(?: de (?:divisas|dolares|reservas))?(?: del? (?:bcra|banco central))? (?:frente al?|contra(?: el)?|vs|versus|y) (?:el )?(?:cambio (?:del |en el |de )?)?stock(?: de reservas)?|(?:cuanto|que parte) de lo que compro (?:el )?(?:bcra|banco central) (?:quedo|se quedo|fue)[a-z ]{0,20}reservas|" +
  "(?:net |fx |dollar |central bank )*purchases (?:against|vs|versus|and) (?:the )?(?:change in (?:the )?)?(?:stock|reserves stock)|how much of what the central bank bought (?:stayed|ended up)[a-z ]{0,16}reserves";

/** The request for a widget that holds no series: the reserves bridge, the purchases against the stock, the definitions of a subject, the sources. */
function ownWidget(context: AssistantContext, raw: string, given: Hint | null): AssistantReply | null {
  const t = T[context.locale];
  const text = normalizeText(raw).replace(/[¿?¡!.,;:]/g, " ").replace(/\s+/g, " ").trim();
  if (has(text, REMOVE_ORDER)) return null;
  const orders = has(text, ADD_ORDER);
  const wants = (kind: WidgetKind) => given?.kind === kind;
  const again = has(text, "otr[oa]|another|nuev[oa]|new");
  const put = (widget: WidgetDraft, line: string): AssistantReply => {
    const there = context.state.widgets.some((item) => item.kind === widget.kind && item.group === widget.group);
    const reply: AssistantReply = { text: "", actions: there && !again ? [] : [{ type: "addWidget", widget }], citations: [], understood: true, settled: true, suggestions: [], read: given ? "model" : "words" };
    const name = widget.group ? `${t.kindNames[widget.kind]} (${t.groups[widget.group]})` : t.kindNames[widget.kind];
    return finish(reply, [there && !again ? t.already(name) : line], context);
  };
  if (has(text, BRIDGE_WORDS) || wants("bridge")) return put({ kind: "bridge" }, t.bridgeAdded);
  if (has(text, FLOWS_WORDS) || wants("flows")) return put({ kind: "flows" }, t.flowsAdded);
  // "¿Cuáles son las fuentes?" and "mostrame las fuentes" are answered in words. An order to put them on the panel makes the widget.
  if ((has(text, "(?:agrega|suma|anadi|pone|inclui)\\w* .*(?:fuentes|sources)|(?:add|put|include|insert) .*sources|(?:widget|lista|panel|cuadro) (?:de |con )(?:las )?fuentes|sources (?:widget|list)|list of (?:the )?sources") && !has(text, "graficos?|charts?")) || (wants("sources") && orders)) {
    return put({ kind: "sources" }, t.sourcesAdded);
  }
  const definitions = has(text, "definiciones|glosario|definitions|glossary") || (has(text, "definicion|definition") && has(text, "widget|ficha|panel"));
  if (definitions || wants("definitions")) {
    const at = (pattern: string) => new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`).exec(text)?.index ?? Number.POSITIVE_INFINITY;
    const [first] = GROUP_WORDS.map(([group, pattern]) => ({ group, at: at(pattern) })).sort((a, b) => a.at - b.at);
    const series = findNames(text, context.index).hits.flatMap((hit) => hit.topic.refs ?? []).flatMap(seriesRefIds)[0] ?? given?.candidates[0]?.id;
    const group = first && Number.isFinite(first.at) ? first.group : series ? context.index.get(series)?.group : undefined;
    const kept = (item: DefinitionGroup) => DEFINITIONS.some((entry) => entry.group === item);
    if (group && kept(group)) return put({ kind: "definitions", group }, t.definitionsAdded(t.groups[group]));
    const offered = DEFINITION_GROUPS.filter(kept);
    const reply: AssistantReply = { text: "", actions: [], citations: [], understood: true, settled: true, suggestions: offered.slice(0, 4).map((item) => t.definitionsAsk(t.groups[item])), read: "words" };
    return finish(reply, [group ? t.definitionsNone(t.groups[group], offered.map((item) => t.groups[item]).join(", ")) : t.definitionsWhich(offered.map((item) => t.groups[item]).join(", "))], context);
  }
  if (wants("simulation") || has(text, "simula\\w*|simulate|simulation")) {
    const read = readRequest(context, raw, null);
    if (read.actions.some((action) => action.type === "addWidget" && action.widget.kind === "simulation")) return { ...read, settled: true };
    const reply: AssistantReply = { text: "", actions: [], citations: [], understood: true, settled: true, suggestions: [...t.simulationExamples], read: given ? "model" : "words" };
    return finish(reply, [t.simulationNeeds], context);
  }
  return null;
}

// ── The bands and the range of one chart ───────────────────────────────────

const DEVIATIONS = "(?:desvios?(?: estandar)?|desviacion(?:es)?(?: estandar)?|sigmas?|std|standard[ -]deviations?|deviations?)";
const FIGURE_WORDS: Record<string, number> = { ...COUNT_WORDS, ...NUMBER_WORDS, uno: 1 };
const FIGURE_WORD = `(?:\\d+(?:[.,]\\d+)?|${Object.keys(FIGURE_WORDS).sort((a, b) => b.length - a.length).join("|")})`;
/** "2", "1 y 2", "uno, dos y tres". */
const FIGURE_LIST = `${FIGURE_WORD}(?:(?: ?, ?(?:(?:y|e|o|and|or) )?| (?:y|e|o|and|or) )${FIGURE_WORD})*`;
const OBSERVATIONS = "(?:ruedas?|dias?|sesion(?:es)?|periodos?|observacion(?:es)?|cierres?|mes(?:es)?|semanas?|sessions?|days?|periods?|observations?|closes?|months?|weeks?)";
const BAND_FIGURE = `(?:(?:mas menos )?${FIGURE_LIST}[ -]*(?:${DEVIATIONS}|${OBSERVATIONS})|mas menos ${FIGURE_LIST})(?![a-z0-9])`;
/** The figures a band is asked with, after its name: "de 1 y 2 desvíos", ", 20 ruedas y 2 desvíos", "(20 sessions)". */
const BAND_FIGURES = `(?:(?: ?[,(] ?| )(?:(?:y|e|o|and|or|con|with|de|of|at|a|una|ventana|movil|window|calculadas?|sobre|over|the|las|los) )*${BAND_FIGURE}\\)?)*`;
const BAND_MODE = "(?:estaticas?|fijas?|moviles|movil|rodantes?|static|fixed|rolling|moving)";
/** The exchange-rate bands of April 2025 and a confidence band are asked for with words of their own. */
const BAND_NOUN =
  "(?:(?:(?:bandas?|bands?) (?:de )?)?bollinger(?: bands?)?|(?:bandas?|canal(?:es)?|(?<!confidence |rate |currency |trading |crawling )bands?|channels?))(?![a-z0-9])" +
  "(?! (?:de |del |estaticas |fijas |moviles )?(?:cambiari|flotacion|tipo de cambio|confianza|exchange))(?! (?:(?:de|of) (?:precios?|\\d{3,}(?!\\d)(?! ?" +
  `${OBSERVATIONS}))|entre|between)(?![a-z]))`;
const BAND_PHRASE = new RegExp(
  `(?<![a-z0-9])(?:(?:(?:sin|without|no|con|y|e|with|and) )?(?:(?:sus?|its|unas?|las?|the|el) )?(?:(?:mas menos )?${FIGURE_LIST}[ -]*(?:${DEVIATIONS}|${OBSERVATIONS})[ -]+)?(?:${BAND_MODE} )?(?:(?:mas menos )?${FIGURE_LIST}[ -]*(?:${DEVIATIONS}|${OBSERVATIONS})[ -]+)?(?:${DEVIATIONS} )?` +
    `${BAND_NOUN}(?: ${BAND_MODE}(?![a-z0-9]))?(?: (?:de|of) (?:los )?${DEVIATIONS}(?![a-z0-9]))?(?: ?\\(?\\d+ ?[,;] ?\\d\\)?(?![a-z0-9])(?: ${DEVIATIONS}(?![a-z0-9]))?)?${BAND_FIGURES}(?:,? ${BAND_MODE}(?![a-z0-9]))?|` +
    `(?:(?:con|y|with|and|a|at) )?mas menos ${FIGURE_LIST}(?:[ -]*${DEVIATIONS})?(?![a-z0-9]))`,
  "g",
);
const MEAN_NAME = `(?:media|promedio|mean|average)(?: (?:movil|simple))*(?: (?:de|a|of) ${FIGURE_LIST} ${OBSERVATIONS})?`;
/** "Con su media y bandas…", "its 50-day moving average and…": the mean is part of the bands and not a reading of the series. */
const MEAN_BEFORE = new RegExp(`(?:^|[ ,]+)(?:(?:con|y|with|and) )?(?:(?:su|la|el|una|its|the|a) )?(?:${FIGURE_LIST}[ -]${OBSERVATIONS} )?(?:(?:moving|rolling|simple) )?${MEAN_NAME}[ ,]*$`);
const MEAN_AFTER = new RegExp(`^[ ,]*(?:y|con|and|with|alrededor de|around|sobre) (?:su|la|its|the) ${MEAN_NAME}(?![a-z0-9])(?! (?:de|of) )`);
/** The same figures away from the name: "…del dólar blue, 20 ruedas y 2 desvíos". They end in deviations, so "últimos 3 meses" is never one. */
const LOOSE_FIGURES = new RegExp(
  `[ ,]+(?:(?:de|a|con|of|at|with|y|and) )*(?:${FIGURE_LIST}[ -]${OBSERVATIONS}[ ,]+(?:(?:y|con|and|with) )?(?:(?:de|a|of|at) )?)?(?:mas menos )?${FIGURE_LIST}[ -]*${DEVIATIONS}(?![a-z0-9])`,
);
const LOOSE_WINDOW = new RegExp(
  `[ ,]+(?:(?:con|with|y|and|en|de|a|in) )*(?:(?:una|la|the) )?(?:ventana|window)(?: movil)? (?:de |of )?${FIGURE_LIST}(?: ${OBSERVATIONS})?(?![a-z0-9])|, ?(?:(?:con|de|a|with|over) )?${FIGURE_LIST} (?:ruedas|sesiones|observaciones|sessions|observations)(?![a-z0-9])`,
);

/** "±3σ", "+/- 2σ" and "2,5 desvíos" in words and figures that survive the taking off of the signs. */
const signsInWords = (raw: string): string =>
  raw
    .replace(/\s*(?:±|\+\s?\/\s?[-−–])\s*/g, " mas menos ")
    .replace(/\s*[σΣ]/g, " sigmas")
    .replace(/(\d),(5|25|75)(?=\s*(?:desv|sigma|std|standard|dev))/gi, "$1.$2");

interface BandsSaid {
  mode?: BandsSpec["mode"];
  /** The length of the window, in the unit it was said in. */
  window?: { count: number; unit: string };
  levels: BandsSpec["levels"];
  /** Deviations asked for that no band is drawn at: 2.5, 4. */
  odd: number[];
  bollinger: boolean;
  /** "Sin bandas". */
  without: boolean;
  /** The request without the words of the bands, and where they were in it. */
  rest: string;
  at: number;
}

/** What a cut leaves at the ends of a request: "de la deuda por moneda", ", últimos 3 meses". */
const tidied = (rest: string): string =>
  rest
    .replace(/\s+/g, " ")
    .replace(/\s+,/g, ",")
    .replace(/^[\s,.;:¿¡]+|[\s,;:]+$/g, "")
    .replace(/^(?:(?:un|una|el|la|a|an|the|gr[aá]ficos?|charts?)\s+)?(?:de|del|of|para|for)\s+/i, "")
    .trim();

const figuresOf = (list: string): number[] =>
  [...list.matchAll(new RegExp(`(?<![a-z0-9])${FIGURE_WORD}(?![a-z0-9])`, "g"))].flatMap(([word]) =>
    /^[1-3],[1-3]$/.test(word) ? word.split(",").map(Number) : [FIGURE_WORDS[word] ?? Number(word.replace(",", "."))],
  );

/**
 * The mean and the bands a request asks for, with the request that is left. Null when it asks for none. "Bandas" by
 * itself is also the exchange-rate measure, so it only counts beside a figure, a mode or a word that joins it to a
 * series ("el blue con bandas"). An order about a chart ("sacale las bandas") has already said what it is about.
 */
function bandsSaid(context: AssistantContext, raw: string, ordered = false): BandsSaid | null {
  const composed = signsInWords(raw.trim().normalize("NFC")).replace(/\s+/g, " ").trim();
  const plain = plainText(composed);
  // Taking the accents off keeps every character in its place, so what is cut from one is cut from the other.
  const source = plain.length === composed.length ? composed : plain;
  const found = [...plain.matchAll(BAND_PHRASE)].find((match) => {
    const words = match[0];
    const deviations = has(words, `${DEVIATIONS}|mas menos .*|bollinger`);
    const joined = /^(?:con|y|e|with|and|sin|without|no) (?!(?:las?|the|el) )/.test(words);
    if (!deviations && !(has(words, "bandas?|bands?") && (ordered || joined || has(words, `${BAND_MODE}|${OBSERVATIONS}`)))) return false;
    const text = normalizeText(plain);
    const at = text.indexOf(normalizeText(words));
    return !findNames(text, context.index).hits.some((hit) => hit.index <= at && hit.end >= at + normalizeText(words).length);
  });
  if (!found) return null;
  const said = [found[0]];
  let start = found.index;
  let end = start + found[0].length;
  const before = MEAN_BEFORE.exec(plain.slice(0, start));
  if (before && (before.index === 0 || /^[ ,]*(?:con|y|with|and|su|la|el|una|its|the) /.test(before[0]))) {
    said.push(before[0]);
    start = before.index;
  }
  const after = MEAN_AFTER.exec(plain.slice(end));
  if (after) {
    said.push(after[0]);
    end += after[0].length;
  }
  let rest = `${source.slice(0, start)} ${source.slice(end)}`;
  for (const pattern of [LOOSE_FIGURES, LOOSE_WINDOW]) {
    const loose = pattern.exec(plainText(rest));
    if (!loose) continue;
    said.push(loose[0]);
    rest = `${rest.slice(0, loose.index)} ${rest.slice(loose.index + loose[0].length)}`;
  }
  const bollinger = has(found[0], "bollinger");
  const levels = new Set<number>();
  let window: BandsSaid["window"];
  for (const words of said) {
    for (const match of words.matchAll(new RegExp(`(?<![a-z0-9])(mas menos )?(${FIGURE_LIST})(?:[ -]*(${DEVIATIONS})|[ -]*(${OBSERVATIONS}))?(?![a-z0-9])`, "g"))) {
      const figures = figuresOf(match[2] ?? "");
      // "Bollinger (20, 2)": with no unit the long one is the window. A bare "una" is an article.
      if (match[4]) window ??= { count: figures[0] ?? 0, unit: match[4] };
      else if (match[1] || match[3] || /\d/.test(match[2] ?? "")) {
        for (const figure of figures) {
          if (figure >= BAND_WINDOW.min && (figures.length > 1 || !match[3])) window ??= { count: figure, unit: "" };
          else levels.add(figure);
        }
      }
    }
  }
  const mode = said.some((words) => has(words, "estaticas?|fijas?|static|fixed")) ? "static" : said.some((words) => has(words, BAND_MODE)) ? "rolling" : undefined;
  return {
    ...(mode ? { mode } : {}),
    ...(window ? { window } : {}),
    levels: BAND_LEVELS.filter((level) => levels.has(level)),
    odd: [...levels].filter((level) => !(BAND_LEVELS as number[]).includes(level)),
    bollinger,
    without: /^(?:sin|without|no) /.test(found[0]),
    rest: tidied(rest),
    at: start,
  };
}

/** The window in observations of the series: a length in calendar months or weeks is counted in its own calendar. */
function bandWindow(window: NonNullable<BandsSaid["window"]>, frequency: Frequency): number {
  const calendar = /^(?:mes|month|semana|week)/.test(window.unit) ? periodsIn(`${window.count} ${/^(?:mes|month)/.test(window.unit) ? "meses" : "semanas"}`, frequency) : null;
  return Math.max(BAND_WINDOW.min, Math.min(BAND_WINDOW.max, Math.round(calendar ?? window.count)));
}

/** What was asked of the bands and could not be: a window past the limits, a level no band is drawn at. */
function bandLimits(context: AssistantContext, said: BandsSaid, frequency: Frequency): string[] {
  const t = T[context.locale];
  const lines: string[] = [];
  if (said.window) {
    const used = bandWindow(said.window, frequency);
    const past = said.window.count < BAND_WINDOW.min || said.window.count > BAND_WINDOW.max;
    if (past && used !== said.window.count && (used === BAND_WINDOW.min || used === BAND_WINDOW.max)) lines.push(t.bandsWindow(`${said.window.count}${said.window.unit ? ` ${said.window.unit}` : ""}`, used, BAND_WINDOW.min, BAND_WINDOW.max));
  }
  if (said.odd.length > 0) lines.push(t.bandsLevels(said.odd.map((level) => formatValue(level, context.locale)).join(", ")));
  return lines;
}

const bandLevels = (locale: AssistantLocale, levels: BandsSpec["levels"]): string => {
  const names = levels.map((level) => `±${level}σ`);
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")}${T[locale].bandsAnd}${names[names.length - 1]}`;
};
const bandsInWords = (locale: AssistantLocale, bands: BandsSpec): string => T[locale].bandsWhat(bands.mode === "rolling", bandLevels(locale, bands.levels), bands.window);

const periodInWords = (locale: AssistantLocale, period: WidgetPeriod): string =>
  typeof period === "string" ? T[locale].periodNames[period] : T[locale].periodDates(period.from, period.to);

/** The units a range is said in, with the months in each and, for the ones shorter than a month, the days. */
const LENGTH_UNITS: Array<{ pattern: string; months: number; days: number }> = [
  { pattern: "dias?|days?", months: 0, days: 1 },
  { pattern: "semanas?|weeks?", months: 0, days: 7 },
  { pattern: "mes(?:es)?|months?", months: 1, days: 30.4375 },
  { pattern: "trimestres?|quarters?", months: 3, days: 91.3125 },
  { pattern: "semestres?", months: 6, days: 182.625 },
  { pattern: "anos?|years?", months: 12, days: 365.25 },
];
const LENGTH_UNIT = LENGTH_UNITS.map((unit) => unit.pattern).join("|");
const LENGTH_COUNT = `\\d{1,3}|${Object.keys(FIGURE_WORDS).sort((a, b) => b.length - a.length).join("|")}|a`;
const LAST_LENGTH = new RegExp(
  `(?<![a-z0-9])(?:(?:en|de|para|por|con|over|for|in|from|during|durante|a) )*(?:(?:los|las|el|la|the|del) )?(?:ultim[oa]s?|last|past|pasad[oa]s?) (?:(${LENGTH_COUNT}) )?(${LENGTH_UNIT})(?![a-z0-9])`,
);
const THIS_YEAR = "este ano|en lo que va del ano|this year|ytd|year to date";
/** "El blue en 6 meses": a length with no word that says it ends today. */
const BARE_LENGTH = new RegExp(`(?<![a-z0-9])(?:en|in|over|for|durante) (${LENGTH_COUNT}) (${LENGTH_UNIT})(?= *$| (?:en|con|como|in|as|with|y|and) )`);

/** A length that ends today as the range of a chart. One the panel offers follows its range; any other is kept as its dates. */
function periodOf(context: AssistantContext, count: number, word: string): WidgetPeriod | null {
  const unit = LENGTH_UNITS.find((item) => new RegExp(`^(?:${item.pattern})$`).test(word));
  if (!unit || count < 1) return null;
  const months = unit.months > 0 ? count * unit.months : ({ 30: 1, 90: 3, 180: 6, 365: 12 }[count * unit.days] ?? 0);
  const named = WIDGET_PERIODS.find((item) => Number.parseInt(item, 10) === months);
  // One of those ends where the panel's range ends, so on a panel that shows the past it would not be the last months.
  if (named && context.state.range.to >= addDays(context.today, -31)) return named;
  const from = addDays(context.today, -Math.round(count * unit.days));
  return { from: from < context.extent.from ? context.extent.from : from, to: context.today };
}
const countSaid = (word: string | undefined): number => (word == null || word === "a" ? 1 : (FIGURE_WORDS[word] ?? Number(word)));

/** The length a request says for what it draws. The words of a name and the length of a window ("volatilidad en 30 ruedas") are not one. */
function lengthSaid(context: AssistantContext, raw: string): { period: WidgetPeriod; last: boolean } | null {
  const text = normalizeText(raw).replace(/[¿?¡!.,;:]+(?= |$)/g, "").trim();
  const blank = (current: string, from: number, to: number) => `${current.slice(0, from)}${" ".repeat(to - from)}${current.slice(to)}`;
  const own = findNames(text, context.index)
    .hits.reduce((current, hit) => blank(current, hit.index, hit.end), text)
    .replace(WINDOW_SAID, (words) => " ".repeat(words.length));
  const last = LAST_LENGTH.exec(own);
  const bare = last ? null : BARE_LENGTH.exec(own);
  const match = last ?? bare;
  if (!match) {
    if (!has(own, THIS_YEAR)) return null;
    return { period: { from: `${context.today.slice(0, 4)}-01-01`, to: context.today }, last: true };
  }
  const period = periodOf(context, countSaid(match[1]), match[2] ?? "");
  return period ? { period, last: last != null } : null;
}

/** A reading in which "en 6 meses" is part of what is measured ("cuánto subió en 6 meses") and not the dates of the chart. */
const MEASURED_OVER =
  "acumulad\\w*|vari\\w*|cambi\\w*|sub\\w*|baj\\w*|cay\\w*|crec\\w*|gan\\w*|perd\\w*|aument\\w*|movil\\w*|media|promedio|volatilidad|suma|proyec\\w*|pronost\\w*|extrapol\\w*|venc\\w*|cumulative|change\\w*|rose|risen|fell|fallen|grew|grown|gain\\w*|lost|moving|rolling|average|mean|volatility|forecast\\w*|project\\w*|due";

const draftsOf = (reply: AssistantReply): WidgetDraft[] => reply.actions.flatMap((action): WidgetDraft[] => (action.type === "addWidget" ? [action.widget] : []));
const sameDraft = (reply: AssistantReply, from: WidgetDraft, to: WidgetDraft): DashboardAction[] =>
  reply.actions.map((action) => (action.type === "addWidget" && action.widget === from ? { ...action, widget: to } : action));

/** Gives the one chart a reply draws a range of its own, in place of moving the panel's. The reply comes back as it was when it draws anything else. */
export function withOwnRange(context: AssistantContext, reply: AssistantReply, period: WidgetPeriod): AssistantReply {
  const t = T[context.locale];
  const [only, ...more] = draftsOf(reply);
  if (!only || only.kind !== "chart" || only.period || more.length > 0) return reply;
  const moved = reply.actions.flatMap((action) => (action.type === "setRange" ? [t.range(action.from, action.to)] : []));
  const text = reply.text
    .split("\n")
    .filter((line) => !moved.includes(line))
    .join("\n");
  return { ...reply, actions: sameDraft(reply, only, { ...only, period }).filter((action) => action.type !== "setRange"), text: `${text}\n${t.periodOwn(periodInWords(context.locale, period))}` };
}

/** "GD30/AL30" for two series with a ticker: the name the panel gives the pair when it is built by hand. */
function pairLabel(index: SeriesIndex, a: string, b: string): string | undefined {
  const names = [a, b].map((id) => /\(([A-Z][A-Z0-9]{1,5})\)/.exec(index.get(id)?.title ?? "")?.[1]);
  return names[0] && names[1] ? names.join("/") : undefined;
}

/**
 * A request for a new chart with its mean and its bands, or with dates of its own ("…, últimos 3 meses"). The rest of
 * it is read as any other request, and the chart that comes out is given what these words say. Null when they say
 * neither. An order over the whole panel, or one that draws several widgets, still moves the panel's range.
 */
function chartWithBands(context: AssistantContext, raw: string, given: Hint | null): AssistantReply | null {
  const { index, state, locale } = context;
  const t = T[locale];
  // "Ponele bandas al riesgo país": an order over a chart that is not on the panel, so it is the request for one.
  const ordered = /^(?:(?:y|and|ahora|now) )*(?:agrega|suma|pone|hace|da|dibuja)(?:r)?les? /.exec(normalizeText(raw)) != null;
  const found = bandsSaid(context, raw, ordered);
  const body = !found ? raw : ordered ? found.rest.replace(/^(?:(?:y|and|ahora|now)\s+)*\S+\s+(?:al?|del?)\s+/i, "") : found.rest;
  const said = found && !found.without ? found : null;
  const length = lengthSaid(context, body);
  if (!found && !length) return null;
  const text = normalizeText(body);
  const names = (words: string) => findNames(normalizeText(words), index).hits.filter((hit) => (hit.topic.refs ?? []).length > 0);
  const named = names(body);
  if (said && named.length === 0 && (context.carried ?? []).length === 0 && namingWordCount(text) === 0) {
    return { text: t.bandsWhich, actions: [], citations: [], understood: true, settled: true, suggestions: [...t.bandsExamples], read: given ? "model" : "words" };
  }
  // The model's kind was read with the words that are gone: a before and after seen in "bandas", a range in "últimos 3 meses".
  const unsaid = given?.kind != null && ((said != null && given.kind !== "chart") || (given.kind === "range" && named.length > 0));
  const hint = given && unsaid ? { ...given, kind: null } : given;
  const bare: AssistantContext = { ...context, state: { ...state, widgets: [] } };
  let reply = readOthers(said ? bare : context, body, hint);
  const holds = (draft: WidgetDraft) => {
    const keys = (draft.series ?? []).map(seriesRefKey);
    return state.widgets.filter((widget) => widget.kind === "chart" && keys.length > 0 && keys.length === widget.series.length && keys.every((key, at) => seriesRefKey(widget.series[at] as SeriesRef) === key));
  };
  if (!said && draftsOf(reply).length === 0 && named.length > 0 && reply.actions.every((action) => action.type === "setRange")) {
    // The series is on the panel already, over the panel's dates. Over other dates it is another chart.
    const fresh = readOthers(bare, body, hint);
    const [only, ...more] = draftsOf(fresh);
    if (only?.kind === "chart" && more.length === 0 && holds(only).length > 0) reply = fresh;
  }
  const lines: string[] = [];
  if (said) {
    // "Spread GD30/AL30": the two as a percentage, the way the panel writes it.
    const spread = /(?<![a-z])spread(?![a-z])/i;
    if (spread.test(body)) {
      const ratio = readOthers(bare, body.replace(spread, "ratio"), hint);
      const [only, ...more] = draftsOf(ratio);
      const pair = more.length === 0 ? pairOf(only?.series?.[0]) : null;
      const [a, b] = [pair && index.get(pair.a), pair && index.get(pair.b)];
      if (only && pair && a && b && only.series?.length === 1) {
        const form = a.unit === b.unit ? "spread" : defaultPairForm(a, b);
        reply = { ...ratio, actions: sameDraft(ratio, only, { ...only, series: [pairRef(pair.a, pair.b, form)] }) };
        if (form === "spread") lines.push(t.bandsSpread(refTitle(index, { id: pair.a }), refTitle(index, { id: pair.b })));
      }
    }
  }
  const period = length && (length.last ? reply.actions.some((action) => action.type === "setRange") : plainLines(reply, text)) ? length.period : null;
  if (period) reply = withOwnRange(context, reply, period);
  if (said && reply.understood) {
    const drafts = draftsOf(reply);
    const charts = drafts.filter((draft) => draft.kind === "chart");
    // "El blue con bandas y las reservas": the bands go on the chart of the series named right before them.
    const before = names(raw.slice(0, said.at)).flatMap((hit) => hit.topic.refs ?? []).flatMap(seriesRefIds);
    const near = [...before].reverse().flatMap((id) => charts.find((draft) => (draft.series ?? []).some((item) => seriesRefIds(item).includes(id))) ?? []);
    const chart = near[0] ?? charts[0];
    const [first] = chart?.series ?? [];
    if (chart && first && chart.mark !== "stack") {
      const frequency = refFrequency(index, first);
      const bands: BandsSpec = {
        mode: said.mode ?? "rolling",
        window: said.window ? bandWindow(said.window, frequency) : BAND_WINDOW.fallback,
        levels: said.levels.length > 0 ? said.levels : said.bollinger ? [2] : [1, 2],
      };
      const quotient = "expr" in first ? /^\[([^\]]+)\] \/ \[([^\]]+)\]$/.exec(first.expr) : null;
      const pair = quotient?.[1] && quotient[2] ? { a: quotient[1], b: quotient[2], form: "ratio" as const } : pairOf(first);
      const series = pair ? [pairRef(pair.a, pair.b, pair.form, pairLabel(index, pair.a, pair.b)), ...(chart.series ?? []).slice(1)] : (chart.series ?? []);
      reply = { ...reply, actions: sameDraft(reply, chart, { ...chart, series, bands }) };
      const which = series.length > 1 || drafts.length > 1 ? refTitle(index, series[0] as SeriesRef) : null;
      lines.push(t.bandsDrawn(bandsInWords(locale, bands), which), ...bandLimits(context, said, frequency));
    } else if (chart) lines.push(t.bandsStacked);
    else if (drafts[0]) lines.push(t.bandsNoChart(t.kindNames[drafts[0].kind]));
  }
  if (!said && !period) return reply;
  const [only, ...more] = draftsOf(reply);
  if (only && more.length === 0 && !has(text, "agrega\\w*|suma\\w*|anadi\\w*|otr[oa]|nuev[oa]|add|another|new")) {
    const same = holds(only).find((widget) => JSON.stringify([widget.bands ?? null, widget.period ?? null]) === JSON.stringify([only.bands ?? null, only.period ?? null]));
    if (same) return { ...reply, actions: reply.actions.filter((action) => action.type !== "addWidget"), text: t.already(widgetName(context, same)), settled: true };
  }
  return { ...reply, text: [reply.text, ...lines].join("\n"), ...(said ? { settled: true } : {}) };
}

/** Whether a reply draws one chart of series as they are published, asked for with no word for a change or an account over a length. */
function plainLines(reply: AssistantReply, text: string): boolean {
  const [only, ...more] = draftsOf(reply);
  return only?.kind === "chart" && more.length === 0 && (only.transform ?? "level") === "level" && !only.projection && (only.series ?? []).every((item) => !("expr" in item)) && !has(text, MEASURED_OVER);
}

interface ChartOrder {
  changes: Change[];
  target: Target;
  /** The request without the words that said these changes. */
  rest: string;
  /** What was asked and could not be, told after the change. */
  notes: string[];
}

/** Takes a field off a widget. It is a null so it is still there after the action goes through JSON; the panel drops it. */
const OFF = null as unknown as undefined;

/** Verbs of an order over a chart that is there. */
const SETTING_VERBS =
  "(?:agrega|suma|anadi|pone|pon|hace|da|dibuja|marca|senala|anota|destaca|resalta|saca|quita|borra|elimina|pasa|cambia|deja|usa|mostra|extende|estira|alarga|lleva)(?:r|me|le|les|lo|la|los|las|rle|rles|rlo|rla)?|add|put|make|set|use|change|switch|turn|give|show|draw|mark|flag|annotate|highlight|extend|remove|delete|drop|hide|take";
const TAKES_OFF = "(?:saca|quita|borra|elimina)(?:r|me|le|les|rle|rles)?|remove|delete|drop|hide|take (?:off|out|away)";
const PUTS_ON = "(?:agrega|suma|anadi|pone|pon|hace|da|dibuja|marca)(?:r|me|le|les|rle|rles)?|add|put|give|draw|mark";
/** "Agregale", "marcale": the pronoun says it is something for a chart that is there. */
const PUTS_ON_IT = "(?:agrega|suma|anadi|pone|hace|da|dibuja|marca)(?:r)?les?";
const orderText = (words: string): string => normalizeText(words).replace(/[,;:.!?]+(?= |$)/g, "").replace(/\s+/g, " ").trim();
const namesSeries = (index: SeriesIndex, words: string): boolean => findNames(words, index).hits.some((hit) => (hit.topic.refs ?? []).length > 0);
const lineCharts = (state: DashboardState): WidgetSpec[] => state.widgets.filter((widget) => widget.kind === "chart" && widget.series.length > 0);
const plainReply = (text: string): AssistantReply => ({ text, actions: [], citations: [], understood: true, settled: true, suggestions: [], read: "words" });

/** Whether a word is left that is no order, no noun of a widget and no way to size, place or draw one: "patitas". */
const unreadWords = (words: string): boolean =>
  words
    .replace(new RegExp(`(?<![a-z0-9])(?:${[FULL_WIDTH, HALF_WIDTH, WIDER, NARROWER, TO_TOP, TO_BOTTOM, MOVE_ORDER, DUPLICATE_ORDER, POINTS_AT_WIDGET, ANY_NOUN, SETTING_VERBS].join("|")}|arriba|abajo|off|out|away|proyeccion|extrapolacion|recta|tendencia|projection|trend|eventos|hitos|events|milestones|titulo|title)(?![a-z0-9])`, "g"), " ")
    .split(" ")
    .some((word) => /^[a-z]{3,}$/.test(word) && !carriesNothing(word) && !IDLE_WORDS.has(word));

/** The widget a request says, or the one it can only mean. A word that finds nothing never means the one in focus. */
function aimAt(context: AssistantContext, words: string): Target | null {
  const found = targetOf(context, words) ?? targetOf(context, `esto ${words}`);
  return found && (found.by === "focus" || found.by === "touched" || found.by === "previous") && unreadWords(words) ? null : found;
}

/** The one chart that fits when the words leave several, or none, to choose from. */
function narrowed(found: Target | null, fits: WidgetSpec[]): Target | null {
  if (found && !found.unsure) return found;
  const pool = found ? fits.filter((widget) => found.widgets.includes(widget)) : fits;
  return pool.length === 1 ? { widgets: pool, by: "kind" } : pool.length > 1 ? { widgets: pool, by: "kind", unsure: true } : found;
}

/**
 * The chart an order over something drawn on it is about: `left` is the request without that something. It is null
 * when the request asks for a new chart, and a reply when it names a widget that is not on the panel.
 */
function chartAimed(context: AssistantContext, left: string, ask: { off: boolean; points: boolean; fits: WidgetSpec[]; none: string }): Target | AssistantReply | null {
  const { index, state } = context;
  const names = namesSeries(index, left);
  if (names && !ask.points) return null;
  let found = aimAt(context, left);
  if (!found && !names && !ask.points && !has(left, SETTING_VERBS)) return null;
  // "Agregale bandas a patitas", "…al widget del Merval": a widget that is not there. It is never another measure.
  if (!found && ask.points && unreadWords(left)) return missing(context, { widgets: [], by: "title" });
  if (found?.by === "series") {
    const drawn = lineCharts(state).filter((widget) => found?.widgets.includes(widget));
    const noun = has(left, `${CHART_NOUN}|${WIDGET_NOUN}`);
    if (found.widgets.length === 0 && (noun || ask.off)) return missing(context, { widgets: [], by: "title" });
    // "Ponele bandas al riesgo país" with no chart of it: a new one is drawn.
    if (drawn.length === 0 && !noun) return null;
    if (drawn.length > 0) found = { ...found, widgets: drawn };
  }
  if (!found || found.unsure) {
    // An order to take something off is about a chart that has it.
    if (ask.off && ask.fits.length === 0) return plainReply(ask.none);
    if (!found && namingWordCount(left.replace(new RegExp(`(?<![a-z0-9])(?:${SETTING_VERBS})(?![a-z0-9])`, "g"), " ")) > 0) return null;
    found = narrowed(found, ask.fits);
  }
  return found;
}

/**
 * The orders over what a chart carries besides its series, read in turn: what is marked on it, its forecast, and its
 * bands and range. Each takes its words out of the request, and the next reads what is left.
 */
function chartOrder(context: AssistantContext, raw: string): ChartOrder | AssistantReply | null {
  let order = null as ChartOrder | null;
  let rest = raw;
  for (const read of [marksOrder, forecastOrder, bandsOrder]) {
    const [one, ...more]: WidgetSpec[] = order?.target.widgets ?? [];
    const found: ChartOrder | AssistantReply | null = read(one && more.length === 0 ? { ...context, touched: [one.id] } : context, rest);
    if (!found) continue;
    // "Agregale una línea en 5 y sacale las bandas" with no bands: what could be done is done, and the rest is told.
    if ("actions" in found) {
      if (!order) return found;
      order.notes.push(found.text);
      continue;
    }
    rest = found.rest;
    order = { changes: [...(order?.changes ?? []), ...found.changes], target: order?.target ?? found.target, rest, notes: [...(order?.notes ?? []), ...found.notes] };
  }
  return order && { ...order, rest: orderText(order.rest) };
}

/** The orders over the forecast of a chart: one more, another horizon, method or level, or none. */
function forecastOrder(context: AssistantContext, raw: string): ChartOrder | AssistantReply | null {
  const { index, state, locale, today } = context;
  const t = T[locale];
  const said = forecastSaid(raw, { index, today, bare: true });
  if (!said) return null;
  const charts = lineCharts(state);
  const drawn = charts.filter((widget) => widget.forecast);
  const left = orderText(bandsSaid(context, said.rest, true)?.rest ?? said.rest);
  const off = said.at >= 0 && (said.without || has(left, TAKES_OFF));
  let target: Target;
  if (said.at < 0) {
    // "Usá Holt", "al 95%", "a 24 meses": with no word for a forecast they are said of a chart that has one.
    if (namesSeries(index, left) || unreadWords(left) || has(left, "mostra\\w*|show|agrega\\w*|add|compar\\w*|proyect\\w*|extend\\w*|ventana|window|desfase|rezago|lag|bandas?|bands?")) return null;
    const only = !said.method && !said.level && !said.odd;
    // "Pasalo a 6 meses" is its range. The bare length, with nothing else, is how far the forecast goes.
    if (only && left.length > 0) return null;
    const found = aimAt(context, left);
    const aimed = only || (found && !found.unsure) ? found : narrowed(found, drawn);
    if (!aimed || aimed.widgets.length === 0) return null;
    if (!aimed.unsure && !aimed.widgets.some((widget) => widget.forecast)) return only || !aimed.widgets.some((widget) => charts.includes(widget)) ? null : plainReply(t.forecastNone);
    target = aimed;
  } else {
    const adds = has(left, PUTS_ON);
    const points = off || said.points || has(left, `${PUTS_ON_IT}|(?:pasa|cambia|deja|usa)(?:r|le|me)?|${POINTS_AT_WIDGET}`) || placeIn(left) != null;
    const aimed = chartAimed(context, left, { off, points, fits: off || (!adds && drawn.length > 0) ? drawn : charts, none: t.forecastNone });
    if (!aimed || "actions" in aimed) return aimed;
    target = aimed;
    if (!target.unsure && target.widgets.length > 0) {
      if (off && !target.widgets.some((widget) => widget.forecast)) return plainReply(t.forecastNone);
      if (!off && target.widgets.every((widget) => widget.kind === "chart" && widget.mark === "stack")) return plainReply(t.forecastStacked);
    }
  }
  // The first forecast of a chart with no dates of its own. Dates said in the same order win: "…y mostralo en 12 meses".
  const dated = lengthSaid(context, said.rest) != null || findDates(left, today).length > 0;
  const roomFor = (widget: WidgetSpec): WidgetPeriod | null =>
    off || dated || widget.forecast || widget.period || widget.kind !== "chart" || widget.mark === "stack" || !widget.series[0] ? null : forecastRoom(context, forecastSpec(context, said, widget.series[0]).spec, widget.series[0]);
  const change: Change = {
    patch: (widget) => {
      const [first] = widget.series;
      if (widget.kind !== "chart" || !first) return null;
      if (off) return widget.forecast ? { forecast: OFF } : null;
      const room = roomFor(widget);
      return widget.mark === "stack" ? null : { forecast: forecastSpec(context, said, first, widget.forecast).spec, ...(room ? { period: room } : {}) };
    },
    said: (after) => {
      const [first] = after.series;
      if (!after.forecast || !first) return t.forecastOff;
      return `${forecastInWords(context, after.forecast, first)}${after.series.length > 1 ? ` (${refTitle(index, first)})` : ""}`;
    },
  };
  const [one] = target.widgets;
  const notes = off || !one?.series[0] ? [] : forecastSpec(context, said, one.series[0], one.forecast).notes;
  const room = one && !target.unsure ? roomFor(one) : null;
  if (room) notes.push(t.forecastRoom(periodInWords(locale, room)));
  return { changes: [change], target, rest: said.rest, notes };
}

/** The orders over what is marked on a chart: a level, a note on a date, an account of its series as one more line, or any of them taken off. */
function marksOrder(context: AssistantContext, raw: string): ChartOrder | AssistantReply | null {
  const { index, state, locale } = context;
  const t = T[locale];
  const plain = orderText(raw);
  const charts = lineCharts(state);
  if (has(plain, `${TAKES_OFF}|sin|without`) && !has(plain, "agrega\\w*|suma\\w*|mostra\\w*|add|show")) {
    const said = marksOff(context, raw) ?? lineMarkOff(context, raw);
    if (!said || (said.loose && !charts.some((widget) => (widget.layers ?? []).some(said.fits)))) return null;
    const marked = charts.filter((widget) => (widget.layers ?? []).length > 0);
    const holding = marked.filter((widget) => widget.layers?.some(said.fits));
    const aimed = chartAimed(context, orderText(said.rest), { off: true, points: true, fits: holding.length > 0 ? holding : marked, none: t.layersNone(locale === "es" ? "El panel" : "The panel") });
    if (!aimed || "actions" in aimed) return aimed;
    const [one] = aimed.widgets;
    if (!aimed.unsure && one && !aimed.widgets.some((widget) => widget.layers?.some(said.fits))) {
      return plainReply(one.layers?.length ? t.layersMissing(widgetName(context, one), layersInWords(context, one.layers)) : t.layersNone(widgetName(context, one)));
    }
    let gone: ChartLayer[] = [];
    const change: Change = {
      patch: (widget) => {
        gone = (widget.layers ?? []).filter(said.fits);
        const kept = (widget.layers ?? []).filter((layer) => !said.fits(layer));
        return gone.length === 0 ? null : { layers: kept.length > 0 ? kept : OFF };
      },
      said: () => t.layersOut(layersInWords(context, gone)),
    };
    // The verb goes with the marks: what is left never takes the widget off.
    return { changes: [change], target: aimed, rest: said.rest.replace(/(?<![\p{L}])(?:sac[aá]|quit[aá]|borr[aá]|elimin[aá]|remove|delete|drop|hide)(?:r?les?|r|me)?(?![\p{L}])/iu, " ").trim(), notes: [] };
  }

  const said = marksSaid(context, raw, true);
  if (!said) return lineMarkOrder(context, raw);
  // "Un pronóstico a 30 ruedas y una línea en 0": the words of the rest of the order do not say which chart.
  const forecastless = forecastSaid(said.rest, { index, today: context.today })?.rest ?? said.rest;
  const left = orderText(bandsSaid(context, forecastless, true)?.rest ?? forecastless);
  // "Agregá el riesgo país con una línea en 1.000" asks for a chart; "dibujá una línea en 1.500 en el dólar blue", for a line.
  const after = !namesSeries(index, normalizeText(raw.slice(0, said.at))) && has(left, `${PUTS_ON}`);
  const points = after || has(left, `${PUTS_ON_IT}|${POINTS_AT_WIDGET}`) || placeIn(left) != null;
  const aimed = chartAimed(context, left, { off: false, points, fits: charts, none: "" });
  if (!aimed || "actions" in aimed) return aimed;
  /** The layers of a chart with the new ones: a level or a note that is there already is said again, and not drawn twice. */
  const joined = (widget: WidgetSpec): { layers: ChartLayer[]; fresh: ChartLayer[]; left: number } => {
    const there = widget.layers ?? [];
    const fresh = marksOn(context, said, widget.series).map((layer): ChartLayer => {
      const same = there.find((item) => sameLayer(item, layer));
      // With no label in the request, the one it had stays.
      return layer.type === "rule" && same?.type === "rule" ? { ...same, ...layer } : layer;
    });
    const replaced = there.map((item) => fresh.find((layer) => sameLayer(item, layer)) ?? item);
    const added = fresh.filter((layer) => !there.some((item) => sameLayer(item, layer)));
    const room = Math.max(0, MAX_LAYERS - there.length);
    return { layers: [...replaced, ...added.slice(0, room)], fresh: fresh.filter((layer) => !added.slice(room).includes(layer)), left: Math.max(0, added.length - room) };
  };
  const [one] = aimed.widgets;
  const full = !aimed.unsure && one?.kind === "chart" ? joined(one) : null;
  if (full && full.left > 0 && full.fresh.length === 0) return plainReply(t.layersFull(MAX_LAYERS, full.left));
  let drawn: ChartLayer[] = [];
  const change: Change = {
    patch: (widget) => {
      if (widget.kind !== "chart" || widget.series.length === 0) return null;
      const next = joined(widget);
      drawn = next.fresh;
      return { layers: next.layers };
    },
    said: () => layersInWords(context, drawn),
  };
  return { changes: [change], target: aimed, rest: said.rest, notes: [...(full && full.left > 0 ? [t.layersFull(MAX_LAYERS, full.left)] : []), ...(one?.kind === "chart" ? marksNotes(context, said, one.period) : [])] };
}

/**
 * "Agregale el promedio de 200 ruedas en punteado": an account of the chart's first series drawn over it as one more
 * line. It takes the words that say it is for a chart that is there, or a way to draw the line. Null for anything else.
 */
function lineMarkOrder(context: AssistantContext, raw: string): ChartOrder | null {
  const { index, state } = context;
  const cut = cutter(raw, index);
  if (!has(cut.seen, OVERLAY_WORDS) || new RegExp(BAND_NOUN).test(cut.seen)) return null;
  const verb = cut.take(`(?:(?:y|and|now|ahora) )*(?:(?:agrega|suma|anadi|pone|dibuja)(?:r)?(?:les?|me)?|add|put|draw)`);
  if (!verb || cut.seen.slice(0, verb.index).trim().length > 0) return null;
  const style = cut.take(STYLE_PHRASE);
  const place = cut.take(`(?:(?:al?|en|to|on|in) )?(?:(?:el|la|este|esta|ese|the|this|that) )?(?:(?:${PLACE_WORD}) )?(?:${CHART_NOUN}|${WIDGET_NOUN})(?: \\d{1,2})?`) ?? cut.take("(?:al?|to) (?:(?:el|la|los|las|the) )?#+");
  // In a message that has just drawn the series, its average is one more request, as it was: a style says it is a line over it.
  const its = /les?$/.test(verb[0]) || /(?<![a-z])(?:su|its) /.test(cut.seen);
  if (!style && !place && !(its && (context.touched ?? []).length === 0)) return null;
  cut.take("(?:(?:una?|an?|la|the) )?(?:linea|line) (?:con|de|del|with|of)");
  const words = cut.rest();
  const target = place ? targetOf(context, normalizeText(place.words)) : targetOf(context, "esto");
  const [one, ...more] = (target?.widgets ?? []).filter((widget) => lineCharts(state).includes(widget));
  if (!target || !one || more.length > 0 || !one.series[0]) return null;
  const line = overlayOf(context, words, one.series[0]);
  if (!line) return null;
  const dressed = styleIn(style?.[0]);
  const layer: ChartLayer = { type: "line", ref: line, ...(dressed ? { style: dressed } : {}) };
  const change: Change = {
    patch: (widget) => {
      const there = (widget.layers ?? []).filter((item) => !sameLayer(item, layer));
      return there.length >= MAX_LAYERS ? null : { layers: [...there, layer] };
    },
    said: () => layersInWords(context, [layer]),
  };
  const full = (one.layers ?? []).length >= MAX_LAYERS && !(one.layers ?? []).some((item) => sameLayer(item, layer));
  return { changes: [change], target: { ...target, widgets: [one], unsure: false }, rest: "", notes: full ? [T[context.locale].layersFull(MAX_LAYERS, 1)] : [] };
}

/** "Sacale el promedio de 200 ruedas": the line drawn over a chart, said by its account. Null when no chart has it. */
function lineMarkOff(context: AssistantContext, raw: string): MarksOff | null {
  const cut = cutter(raw, context.index);
  if (!has(cut.seen, OVERLAY_WORDS)) return null;
  cut.take(`${TAKES_OFF}|sin|without`);
  const place = cut.take(`(?:(?:al?|del?|en|from|of|on) )?(?:(?:el|la|este|esta|the|this) )?(?:(?:${PLACE_WORD}) )?(?:${CHART_NOUN}|${WIDGET_NOUN})`);
  const words = cut.rest();
  const keys = new Set(
    lineCharts(context.state)
      .filter((widget) => widget.layers?.some((layer) => layer.type === "line"))
      .flatMap((widget) => {
        const line = overlayOf(context, words, widget.series[0] as SeriesRef);
        return line ? [seriesRefKey(line)] : [];
      }),
  );
  return keys.size === 0 ? null : { fits: (layer) => layer.type === "line" && keys.has(seriesRefKey(layer.ref)), loose: true, rest: place?.words ?? "" };
}

/**
 * The orders over the bands and the range of a chart that is on the panel: "agregale bandas", "pasalo a bandas
 * estáticas", "ventana de 60", "mostralo en 6 meses", "sacale el rango propio". Null when the request holds none, or
 * when it asks for a new chart.
 */
function bandsOrder(context: AssistantContext, raw: string): ChartOrder | AssistantReply | null {
  const { index, state, locale, today } = context;
  const t = T[locale];
  const clean = orderText;
  const names = (words: string) => namesSeries(index, words);
  const charts = lineCharts(state);
  const banded = charts.filter((widget) => widget.bands);
  const changes: Change[] = [];
  const notes: string[] = [];
  let target: Target | null = null;
  let text = clean(signsInWords(raw));
  const aim = (words: string): Target | null => aimAt(context, words);

  const said = bandsSaid(context, raw, true);
  if (said) {
    const left = clean(said.rest);
    const removes = said.without || has(left, TAKES_OFF);
    const adds = has(left, PUTS_ON);
    const points = removes || has(left, `${PUTS_ON_IT}|${POINTS_AT_WIDGET}`) || placeIn(left) != null;
    // "Sacale las bandas" to a before and after are its own: they are read further down.
    const events = aim(left)?.widgets ?? [];
    if (events.length > 0 && events.every((widget) => widget.kind === "event") && !said.mode && said.levels.length === 0) return null;
    const found = chartAimed(context, left, { off: removes, points, fits: removes || (!adds && banded.length > 0) ? banded : charts, none: t.bandsNone });
    if (!found || "actions" in found) return found;
    target = found;
    const more = has(left, "(?:agrega|suma|anadi)(?:r|me|le|les|rle|rles)?|tambien|add|also");
    changes.push({
      patch: (widget) => {
        const { bands } = widget;
        if (widget.kind !== "chart" || widget.series.length === 0) return null;
        if (removes) {
          const kept = bands?.levels.filter((level) => !said.levels.includes(level)) ?? [];
          if (!bands || (said.levels.length > 0 && kept.length === bands.levels.length)) return null;
          return { bands: said.levels.length > 0 && kept.length > 0 ? { ...bands, levels: kept } : OFF };
        }
        if (widget.mark === "stack") return null;
        const from: BandsSpec = bands ?? { mode: "rolling", window: BAND_WINDOW.fallback, levels: said.bollinger ? [2] : [1, 2] };
        const levels = said.levels.length === 0 ? (said.bollinger ? ([2] as BandsSpec["levels"]) : from.levels) : more && bands ? BAND_LEVELS.filter((level) => bands.levels.includes(level) || said.levels.includes(level)) : said.levels;
        const window = said.window ? bandWindow(said.window, refFrequency(index, widget.series[0] as SeriesRef)) : from.window;
        return { bands: { mode: said.mode ?? (said.window ? "rolling" : from.mode), window, levels } };
      },
      said: (after) => (after.bands ? bandsInWords(locale, after.bands) : t.bandsOff),
    });
    const [first] = found.widgets;
    if (!removes && first?.series[0]) notes.push(...bandLimits(context, said, refFrequency(index, first.series[0])));
    text = left;
  } else if (!has(text, "antes|before|despues|after|agrega|mostrame|add|show me")) {
    // "Ventana de 60", "pasalo a móviles": said of a chart that has bands. The window of a before and after is another one.
    const length = new RegExp(`(?<![a-z0-9])(?:(?:con|with|usa|use|a|una|la|the) )*(?:ventana|window)(?: movil)?(?: (?:de|of|a|to))* (${FIGURE_WORD})(?: (${OBSERVATIONS}))?(?![a-z0-9])|(?<![a-z0-9])(?:(?:a|una) )?(${FIGURE_WORD})[ -](${OBSERVATIONS}) window`).exec(text);
    const mode = /(?<![a-z0-9])(?:(?:a|en|to|como|as) )?(estaticas|moviles|fijas|static|rolling)(?= *$)/.exec(text);
    const match = length ?? mode;
    if (match) {
      const left = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`.replace(/\s+/g, " ").trim();
      const found = aim(left) ?? (state.widgets.some((widget) => widget.kind === "event") ? null : narrowed(null, banded));
      if (found && found.widgets.length > 0 && found.widgets.every((widget) => widget.bands)) {
        target = found;
        const window = length ? { count: countSaid(length[1] ?? length[3]), unit: length[2] ?? length[4] ?? "" } : null;
        const order: BandsSaid = { ...(window ? { window } : {}), levels: [], odd: [], bollinger: false, without: false, rest: left, at: 0 };
        changes.push({
          patch: (widget) => {
            if (!widget.bands) return null;
            if (!window) return { bands: { ...widget.bands, mode: /^(?:est|fij|sta)/.test(mode?.[1] ?? "") ? "static" : "rolling" } };
            return { bands: { ...widget.bands, mode: "rolling", window: bandWindow(window, refFrequency(index, widget.series[0] as SeriesRef)) } };
          },
          said: (after) => (after.bands ? bandsInWords(locale, after.bands) : t.bandsOff),
        });
        if (found.widgets[0]?.series[0]) notes.push(...bandLimits(context, order, refFrequency(index, found.widgets[0].series[0])));
        text = left;
      }
    }
  }

  // Its own range: taken off, then given.
  const shared =
    /(?<![a-z0-9])(?:(?:saca|quita|borra|elimina)(?:le|les|r|rle)?|sin|remove|drop|without) (?:(?:el|su|la|its|the) )?(?:own )?(?:(?:rango|periodo) propio|rango|periodo|(?:own )?(?:date )?range)(?: (?:de fechas|propio))?(?![a-z0-9])|(?<![a-z0-9])(?:(?:que )?(?:usa|use|siga|segui|volve|vuelva|volvelo|pasalo|ponelo|dejalo)(?:lo|la)? (?:a |con |en )?)(?:el |al )?(?:mismo )?(?:rango|periodo)(?: de fechas)? (?:del|que el) panel(?![a-z0-9])|(?<![a-z0-9])(?:(?:use|follow|match|back to|go back to|put it back on) )+(?:the )?(?:panel s|panel|same) (?:date )?(?:range|timeline|dates)(?: as the panel)?(?![a-z0-9])/.exec(
      text,
    );
  if (shared) {
    const left = `${text.slice(0, shared.index)} ${text.slice(shared.index + shared[0].length)}`.replace(/\s+/g, " ").trim();
    const found = target ?? narrowed(aim(left), charts.filter((widget) => widget.period));
    if (found) {
      target = found;
      changes.push({ patch: (widget) => (widget.period ? { period: OFF } : null), said: () => t.periodOff });
      text = left;
    }
  } else {
    const match = LAST_LENGTH.exec(text) ?? new RegExp(`(?<![a-z0-9])(?:en|a|de|in|to|over|for|durante) (?:the )?(${LENGTH_COUNT}) (${LENGTH_UNIT})(?![a-z0-9])`).exec(text);
    const left = match ? `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`.replace(/\s+/g, " ").trim() : text;
    const wide = placeIn(left) == null && has(left, "panel|tablero|dashboard|todo|everything|linea temporal|timeline|rango|range");
    const other = has(left, "desfase|rezago|adelanto|lag|ventana|window|antes|before|despues|after|extend\\w*|compar\\w*|cruza\\w*|cross|base \\d+") || has(left, MEASURED_OVER.replace("sub\\w*|baj\\w*|", "").replace("cambi\\w*|", ""));
    // "Poné el gráfico de reservas en 6 meses": a series with the noun that says it is a widget of the panel.
    const byName = names(left) && has(left, `(?:el|the|al|del) (?:${CHART_NOUN})`) && has(left, "pone|pon|pasa|deja|cambia|put|set|make|change");
    const plainly = targetOf(context, left, false);
    // "Pasá todos los gráficos a 6 meses". "Mostrame los gráficos en los últimos 6 meses" is about the panel, as it was.
    const all = plainly?.by === "kind" && has(left, "todos|todas|all|both|ambos") && has(left, "pone|pon|pasa|deja|cambia|put|set|make|change");
    const points = all || has(left, POINTS_AT_WIDGET) || placeIn(left) != null || plainly?.by === "title";
    if (!wide && !other && (target || byName || (points && !names(left)))) {
      const found = target ?? aim(left);
      const drawn = found?.widgets.filter((widget) => charts.includes(widget)) ?? [];
      // "…un pronóstico a 20 ruedas y mostralo desde 2024": the chart was just given a range, and these are the dates it asks for.
      const ranged = found?.by === "touched" && found.widgets.some((widget) => widget.period != null);
      const direct = found != null && (found.by === "focus" || found.by === "place" || found.by === "title" || ranged);
      let period = match ? periodOf(context, countSaid(match[1]), match[2] ?? "") : null;
      let words = left;
      if (!period && direct) {
        // "Mostralo desde 2024": the dates are said of the widget that is pointed at.
        const [first, second] = findDates(text, today);
        const end = second?.end ?? today;
        if (first && first.start < end && (second || has(text, "desde|since|from|a partir de"))) {
          period = { from: first.start < context.extent.from ? context.extent.from : first.start, to: end > context.extent.to ? context.extent.to : end };
          words = text.slice(0, first.index).replace(/(?:desde|since|from|a partir de|entre|between|de)?(?: (?:el|the))? *$/, "").trim();
        }
      }
      if (period && found && (drawn.length > 0 || direct)) {
        const own = period;
        target = found;
        changes.push({ patch: (widget) => (widget.kind === "chart" && widget.series.length > 0 ? { period: own } : null), said: (after) => (after.period ? t.periodSaid(periodInWords(locale, after.period)) : t.periodOff) });
        text = words;
      }
    }
  }
  return target && changes.length > 0 ? { changes, target, rest: text, notes } : null;
}

// ── The forecast of a chart ────────────────────────────────────────────────

/** What a request says stays aligned in two copies, so words found without their accents are cut out of the request with them. */
interface Cutter {
  /** The request with its accents and capitals, and blanks where words were taken. */
  readonly source: string;
  /** The same without accents or capitals. A series' name is covered with "#", so none of its words is read as something else. */
  readonly seen: string;
  /** Takes the first words that fit out of both copies. */
  take(pattern: string, fits?: (match: RegExpExecArray) => boolean): (RegExpExecArray & { words: string }) | null;
  blank(from: number, to: number): void;
  cover(from: number, to: number): void;
  /** What is left, without the commas and the joining words the cuts leave loose. */
  rest(): string;
}

function cutter(raw: string, index?: SeriesIndex): Cutter {
  const composed = raw.trim().normalize("NFC").replace(/\s+/g, " ");
  const plain = plainText(composed);
  let source = plain.length === composed.length ? composed : plain;
  let seen = plain;
  const over = (text: string, from: number, to: number, fill: string) => `${text.slice(0, from)}${fill.repeat(Math.max(0, to - from))}${text.slice(to)}`;
  const cover = (from: number, to: number) => {
    seen = over(seen, from, to, "#");
  };
  const blank = (from: number, to: number) => {
    source = over(source, from, to, " ");
    seen = over(seen, from, to, " ");
  };
  if (index) {
    // `normalizeText` of the request, with the place each character has in it.
    let text = "";
    const at: number[] = [];
    for (let place = 0; place < plain.length; place += 1) {
      const letter = plain[place] as string;
      if (!/[a-z0-9%/.\-+]/.test(letter) && (text.length === 0 || text.endsWith(" "))) continue;
      text += /[a-z0-9%/.\-+]/.test(letter) ? letter : " ";
      at.push(place);
    }
    for (const hit of findNames(text.trimEnd(), index).hits) {
      if ((hit.topic.refs ?? []).length > 0) cover(at[hit.index] ?? 0, (at[hit.end - 1] ?? plain.length - 1) + 1);
    }
  }
  return {
    get source() {
      return source;
    },
    get seen() {
      return seen;
    },
    take(pattern, fits) {
      const every = new RegExp(`(?<![a-z0-9#])(?:${pattern})(?![a-z0-9#])`, "g");
      for (let match = every.exec(seen); match; match = every.exec(seen)) {
        if (match[0].length === 0) {
          every.lastIndex += 1;
          continue;
        }
        if (fits && !fits(match)) continue;
        const words = source.slice(match.index, match.index + match[0].length);
        blank(match.index, match.index + match[0].length);
        return Object.assign(match, { words });
      }
      return null;
    },
    blank,
    cover,
    rest: () =>
      tidied(source.replace(/\s+/g, " ").replace(/(?:\s*,\s+|\s+,\s*)+/g, ", "))
        .replace(/(?:[\s,]+(?:y|e|and|con|with|de|del|al?|en|at|as|como|usando|using))+[\s,.;:!?]*$/i, "")
        .replace(/^(?:(?:y|e|and|con|with)\s+)+/i, "")
        .trim(),
  };
}

const FORECAST_NOUN = "(?:pronostic[a-z]*|prediccion(?:es)?|predeci[a-z]*|forecast[a-z]*|predict[a-z]*)";
/** A forecast someone else publishes: the survey of the Central Bank is a series, and not something to calculate. */
const FORECAST_SURVEY = "rem|relevamiento de expectativas|expectativas de mercado|analistas|consultoras|survey|analysts|market expectations";
/** The narrower names go first: "Holt-Winters" and "Holt amortiguado" hold the word "Holt". */
const FORECAST_METHOD_WORDS: Array<[ForecastMethod, string]> = [
  ["holt-winters", "holt[ -]?(?:y |and )?winters|suavizado (?:exponencial )?estacional|seasonal (?:exponential )?smoothing"],
  ["holt-damped", "holt (?:con )?(?:amortiguad[oa]|freno)|(?:amortiguad[oa]|damped)(?: holt)?(?: trend)?|tendencia (?:amortiguada|que se frena)|fading trend"],
  ["holt", "holt|tendencia suavizada|smoothed trend|suavizado exponencial|exponential smoothing"],
  ["snaive", "(?:ingenu[oa]|naive) estacional|estacional ingenu[oa]|seasonal[ -]naive|misma epoca(?: del ano pasado| de la temporada anterior)?"],
  ["naive", "ingenu[oa]|naive"],
  ["ar", "auto ?-?r?regres(?:iv[oa]|ion|ive|sion)(?: \\(ar\\))?"],
];
/** Words that name a method only beside "método", "con" or "usá": by themselves they say something else. */
const FORECAST_METHOD_LED: Array<[ForecastMethod, string]> = [
  ["naive", "ultimo valor(?: conocido)?|last value"],
  ["drift", "deriva|drift|cambio promedio|average change"],
  ["snaive", "estacional|seasonal"],
  ["ar", "ar"],
  ["auto", "automatic[oa]?|auto"],
];
const METHOD_WORD = "(?:metodo|modelo|method|model)";
const METHOD_LEAD = `(?:(?:y|e|and|con|with|usando|using|por|segun|mediante|en|by|via|de) )*(?:(?:el|un|una|la|the|a|an|su|its) )*(?:${METHOD_WORD} (?:(?:de|of|a|al|to) )?)?(?:(?:el|un|una|la|the|a|an) )?`;
const INTERVAL_NOUN = "(?:intervalos?(?: de (?:confianza|prediccion))?|bandas? de (?:confianza|prediccion)|(?:confidence|prediction) (?:intervals?|bands?|level)|intervals?|confianza|confidence)";
const PERCENT_SAID = "(\\d{1,3}(?:[.,]\\d+)?) ?(?:%|por ciento|percent|per cent)";
const AHEAD_COUNT = `\\d{1,4}|${Object.keys(FIGURE_WORDS).sort((a, b) => b.length - a.length).join("|")}|an?`;
const AHEAD_UNIT = `${PERIOD_WORDS}|semestres?|half[ -]years?`;
const AHEAD_TAIL = "(?: (?:vista|adelante|hacia adelante|ahead|out))?";

interface ForecastSaid {
  horizon?: { count: number; unit: string; said: string } | { until: string };
  method?: ForecastMethod;
  level?: ForecastSpec["level"];
  /** A level asked for that no interval is drawn at: 90. */
  odd?: string;
  /** The word for a forecast is in the request, and where. -1 when only its horizon, its method or its level is said. */
  at: number;
  /** "Pronosticalo", "forecast it": the word itself points at a chart. */
  points: boolean;
  /** "Sin pronóstico". */
  without: boolean;
  /** "Pronóstico de la inflación": the series comes after the word, and not before it. */
  ahead: string | null;
  /** The word is said more than once: a forecast of each series. */
  each: boolean;
  rest: string;
}

const YEAR_END = "(?:(?:para|hasta|a|by|until|through|for|to|at) )*(?:(?:el|the) )?(?:(?:fin(?:es)?|cierre) (?:de|del)|(?:year[ -])?end of(?: the)?)(?: (?:el|este|this))? (ano que viene|proximo ano|next year|ano|year|(?:19|20)\\d{2})|(?:(?:para|hasta|by|until|for|at|to) )*(?:the )?year[ -]end";

/**
 * The forecast a request asks for, with the request that is left: "pronóstico de X para los próximos 12 meses, con
 * Holt, al 95%". The horizon, the method and the level are taken out before any name or date is read, so "próximos 12
 * meses" is neither the title of a series nor a range. With `bare` the word for a forecast can be missing: "a 24
 * meses", "usá Holt" and "al 95%" are said of a chart that has one. Null when nothing of it is said.
 */
function forecastSaid(raw: string, { index, today, bare = false }: { index?: SeriesIndex; today?: string; bare?: boolean } = {}): ForecastSaid | null {
  const cut = cutter(raw, index);
  const noun = cut.take(
    `(?:(?:cual (?:es|seria|va a ser)|what (?:is|s|would be)|how about) )?(?:(?:y|e|and|con|with|mas|plus|sin|without|no) )*(?:(?:su|un|una|el|la|its|an?|the) )*${FORECAST_NOUN}(?: (?:it|this|that|them)(?![a-z0-9]))?`,
  );
  if (!noun && !bare) return null;
  if (noun && has(plainText(raw), FORECAST_SURVEY)) return null;
  const at = noun?.index ?? -1;
  const end = noun ? at + noun[0].length : -1;
  const ahead = noun && /^\s*(?:de|del|of|for|para|sobre)\s/.test(cut.seen.slice(end)) ? cut.source.slice(end) : null;
  const again = noun ? cut.take(`(?:(?:el|la|un|una|the|an?) )?${FORECAST_NOUN}`) : null;

  let method: ForecastMethod | undefined;
  for (const [name, pattern] of FORECAST_METHOD_WORDS) {
    if (cut.take(`${METHOD_LEAD}(?:${pattern})(?: ${METHOD_WORD})?`)) {
      method = name;
      break;
    }
  }
  if (!method) {
    for (const [name, pattern] of FORECAST_METHOD_LED) {
      const led = `(?:(?:y|e|and) )?(?:(?:con|usando|usa|with|using|use|by|por) (?:(?:el|la|un|una|the|an?) )?(?:${METHOD_WORD} (?:(?:de|of) )?)?|(?:(?:el|la|un|una|the|an?) )?${METHOD_WORD} (?:(?:de|of|a|al|to) )?(?:(?:el|la|the) )?)`;
      if (cut.take(`${led}(?:${pattern})(?: ${METHOD_WORD})?`)) {
        method = name;
        break;
      }
    }
  }

  const lead = "(?:(?:y|con|with|and) )?(?:(?:sus?|un|una|el|la|the|an?|its) )*";
  const percent =
    cut.take(`${lead}(?:(?:${INTERVAL_NOUN}|nivel|level) (?:(?:al|del?|a|of|at|to) )?|(?:al|del|de un|con un|a un|at|with an?|with) )(?:(?:un|el|the) )?${PERCENT_SAID}(?: (?:de )?(?:${INTERVAL_NOUN}|probabilidad|level))*`) ??
    cut.take(`${lead}${PERCENT_SAID} ${INTERVAL_NOUN}`);
  // "Con su intervalo": every forecast has one, so with no figure it is the usual one. "Bandas" alone are the ones of the mean.
  if (!percent && noun) cut.take(`(?:(?:y|con|with|and) )(?:(?:sus?|un|una|el|la|the|an?|its) )*${INTERVAL_NOUN}`);
  const asked = percent?.[1]?.replace(",", ".");
  const level = asked === "80" || asked === "95" ? (Number(asked) as ForecastSpec["level"]) : undefined;

  // The length of a window ("la media móvil de 20 ruedas") and the figures of a band are not how far ahead.
  for (const pattern of [WINDOW_SAID, BAND_PHRASE]) for (const match of [...cut.seen.matchAll(pattern)]) cut.cover(match.index, match.index + match[0].length);
  const past = (match: RegExpExecArray) => /(?:ultim[oa]s?|last|past|pasad[oa]s?|hace|cada|every|esperada|expected) $/.test(cut.seen.slice(0, match.index));
  const after = (match: RegExpExecArray) => !past(match) && match.index >= end;
  const beside = (match: RegExpExecArray) => after(match) || (!past(match) && cut.seen.slice(match.index + match[0].length, Math.max(at, 0)).trim().length === 0);
  const joined = "(?:(?:y|and) )?";
  const close = noun && today ? cut.take(YEAR_END) : null;
  const closing = !close || !today ? null : /^\d/.test(close[1] ?? "") ? Number(close[1]) : Number(today.slice(0, 4)) + (/viene|proximo|next/.test(close[1] ?? "") ? 1 : 0);
  const coming = closing == null && noun ? cut.take("(?:(?:para|en|a|durante|de|del) )*(?:(?:el|la) )?(mes|ano|trimestre|semestre|semana) que viene") : null;
  const span =
    closing != null || coming ? null :
    cut.take(`${joined}(?:(?:para|en|a|durante|de|por|for|over|in|hasta) )*(?:(?:los|las|el|la|the) )?(?:proxim[oa]s?|siguientes?|next|coming|following) (?:(${AHEAD_COUNT})[ -])?(${AHEAD_UNIT})`) ??
    cut.take(`${joined}(?:(?:a|para|por|de|en|con|hasta|for|over|to|of|in|with) )+(?:(?:un|an?) (?:horizonte|horizon) (?:de|of) )?(${AHEAD_COUNT})[ -](${AHEAD_UNIT})${AHEAD_TAIL}`, after) ??
    cut.take(`${joined}(?:(?:con|with) )?(?:(?:un|una|an?|the|su|its|el) )?(${AHEAD_COUNT})[ -](${AHEAD_UNIT})${AHEAD_TAIL}`, beside);
  let horizon: ForecastSaid["horizon"];
  if (closing != null) {
    horizon = { until: `${closing}-12-31` };
  } else if (coming?.[1]) {
    horizon = { count: 1, unit: coming[1], said: coming.words };
  } else if (span?.[2]) {
    const core = `${span[1] ?? ""}${span[1] ? " " : ""}${span[2]}`.length;
    horizon = { count: countSaid(span[1] === "an" ? "a" : span[1]), unit: span[2], said: span.words.replace(AHEAD_WORDS, "").trim().slice(-core) };
  } else if (noun && today) {
    // "Pronóstico de la inflación hasta diciembre 2027": up to a date that has not come.
    const date = findDates(cut.seen, today).find((item) => item.start > today || item.end > today);
    if (date) {
      const before = /(?<![a-z0-9#])(?:(?:para|hasta|a|al|el|la|fines|fin|de|until|through|till|by|for|to|the|end|of) )+$/.exec(cut.seen.slice(0, date.index));
      cut.blank(before ? before.index : date.index, date.index + date.length);
      horizon = { until: date.end > today ? date.end : `${date.start.slice(0, 4)}-12-31` };
    }
  }
  if (!noun && !method && !percent && !horizon) return null;
  return {
    ...(horizon ? { horizon } : {}),
    ...(method ? { method } : {}),
    ...(level ? { level } : {}),
    ...(percent?.[1] && !level ? { odd: percent[1] } : {}),
    at,
    points: noun != null && /pronostic(?:a|ar|e|ame|arme)?l[oae]s?$| (?:it|this|that|them)$/.test(noun[0]),
    without: noun != null && /^(?:(?:y|e|and) )?(?:sin|without|no) /.test(noun[0]),
    ahead,
    each: again != null,
    rest: cut.rest(),
  };
}
const AHEAD_WORDS = /\s+(?:vista|(?:hacia )?adelante|ahead|out)$/i;

/** "12 meses", "1 rueda", "6 months". */
function periodsInWords(locale: AssistantLocale, count: number, frequency: Frequency): string {
  const name = PERIOD_NAMES[locale][frequency];
  return `${count} ${count === 1 ? (locale === "es" && frequency === "M" ? "mes" : name.replace(/(?:(?<=semestre|trimestre|rueda|año|session|month|quarter|year))s$/, "")) : name}`;
}

/** The forecast of a series as the panel takes it, with what was asked and could not be. What is not said keeps the forecast that was there, or the usual one. */
function forecastSpec(context: AssistantContext, said: ForecastSaid, item: SeriesRef, from?: ForecastSpec): { spec: ForecastSpec; notes: string[] } {
  const { index, locale, today } = context;
  const t = T[locale];
  const frequency = refFrequency(index, item);
  const notes: string[] = [];
  let periods = from?.horizon ?? DEFAULT_AHEAD[frequency];
  if (said.horizon && "until" in said.horizon) {
    const days = refColumn(index, item)?.days ?? [];
    const last = days.length > 0 ? isoDay(days[days.length - 1] as number) : today;
    const { until } = said.horizon;
    const months = (Number(until.slice(0, 4)) - Number(last.slice(0, 4))) * 12 + Number(until.slice(5, 7)) - Number(last.slice(5, 7));
    periods = frequency === "D" ? Math.round(((dayNumber(until) - dayNumber(last)) * 5) / 7) : Math.ceil(months / { M: 1, Q: 3, S: 6, A: 12 }[frequency]);
  } else if (said.horizon) {
    const { count, unit } = said.horizon;
    const half = /^(?:semestre|half)/.test(unit);
    periods = periodsIn(`${Math.max(1, Math.min(999, half ? count * 6 : count))} ${half ? "meses" : unit}`, frequency) ?? periods;
  }
  const horizon = Math.max(1, Math.min(MAX_FORECAST, periods));
  if (horizon < periods) {
    const asked = said.horizon && "said" in said.horizon ? said.horizon.said : periodsInWords(locale, periods, frequency);
    notes.push(t.forecastLimit(asked, periodsInWords(locale, horizon, frequency), MAX_FORECAST));
  }
  if (said.odd) notes.push(t.forecastLevel(said.odd));
  // A forecast that says no level is drawn at 80%: the panel's own 95% is for a definition that holds none.
  return { spec: { method: said.method ?? from?.method ?? "auto", horizon, level: said.level ?? (said.odd ? 80 : (from?.level ?? 80)) }, notes };
}

/** The days one period of a calendar takes. A daily series has about 252 sessions a year. */
const PERIOD_DAYS: Record<Frequency, number> = { D: 365.25 / 252, M: 30.4375, Q: 91.3125, S: 182.625, A: 365.25 };
/**
 * Under the first share of the width a forecast is a sliver at the edge of the chart. With a range of its own it takes at
 * least the second, which is the share under which its card offers to zoom in.
 */
const SLIVER = 0.06;
const ROOM = 0.12;

/** The range a chart needs for its forecast to be seen, when the panel's is too long for it: twenty sessions over seven years. Null when it is seen as it is. */
function forecastRoom(context: AssistantContext, spec: ForecastSpec, item: SeriesRef): WidgetPeriod | null {
  const { range } = context.state;
  const frequency = refFrequency(context.index, item);
  const ahead = spec.horizon * PERIOD_DAYS[frequency];
  const behind = dayNumber(range.to) - dayNumber(range.from);
  if (ahead / (ahead + behind) >= SLIVER) return null;
  const month = PERIOD_DAYS.M;
  // Daily series take one of the named lengths. The others start seven times the forecast behind it, and at least eighteen periods.
  const months = frequency === "D" ? ([12, 6].find((length) => ahead / (ahead + length * month) >= ROOM) ?? 3) : Math.round((Math.max(18, spec.horizon * 7) * PERIOD_DAYS[frequency]) / month);
  return months * month < behind ? periodOf(context, months, "meses") : null;
}

const forecastInWords = (context: AssistantContext, spec: ForecastSpec, item: SeriesRef): string => {
  const t = T[context.locale];
  return t.forecastWhat(periodsInWords(context.locale, spec.horizon, refFrequency(context.index, item)), spec.method === "auto" ? null : t.methods[spec.method], spec.level);
};

/**
 * The model's answers for a request some words were taken out of. They were given with those words in it, so a kind that
 * is not a chart, and a statistic seen in them, are not taken.
 */
function withoutTheirKind(given: Hint | null, statistic = false): Hint | null {
  if (!given) return null;
  const { kind } = given;
  // A regression is a kind too, and `hintFrom` hands it over as a statistic. When it is asked for, the words name it.
  const theirs = given.statistic === "regression" || (statistic && (given.statistic === "projection" || given.statistic === "trend"));
  return { ...given, kind: kind === "chart" ? kind : null, ...(theirs ? { statistic: null } : {}) };
}

/** A verb that asks for something with a "de" after it once the thing is cut out: "haceme | de la recaudación". */
const ASKING_LEAD = /^(?:(?:hac[eé]|arm[aá]|calcul[aá]|quiero|quisiera|necesito|dame|dec[ií]me|dibuj[aá]|give|make|show|draw|i\s+want|i\s+need|calculate|compute)(?:me|r)?(?:\s+|$))+(?:me\s+)?(?:(?:de|del|of|para|for)\s+|$)/i;
/** "Agregale … al dólar blue": an order over a chart that is not on the panel is the request for one. */
const ORDER_LEAD = /^(?:(?:y|and|ahora|now)\s+)*(?:(?:agreg|sum|pon|dibuj|marc|haz|hac)[aáeé](?:r)?les?|(?:add|put|draw)(?:\s+(?:it|a))?)\s+(?:(?:al?|to)\s+(?:(?:la|el|los|las|the)\s+)?)?/i;

/** The request for a chart with a forecast: the rest is read as any other request, and the first series of the chart that comes out gets it. */
function chartWithForecast(context: AssistantContext, raw: string, given: Hint | null): AssistantReply | null {
  const { index, state, locale, today } = context;
  const t = T[locale];
  const said = has(normalizeText(raw), FORECASTS_VIEW) ? null : forecastSaid(raw, { index, today });
  if (!said) return null;
  const read = given ? ("model" as const) : ("words" as const);
  const body = said.rest.replace(ASKING_LEAD, "").replace(ORDER_LEAD, "");
  const hint = withoutTheirKind(given, true);
  const read1 = (from: AssistantContext) => chartWithBands(from, body, hint) ?? readOthers(from, body, hint);
  if (said.without) return read1(context);
  const names = (words: string) => findNames(normalizeText(words), index).hits.flatMap((hit) => hit.topic.refs ?? []);
  if (names(body).length === 0 && (context.carried ?? []).length === 0 && namingWordCount(normalizeText(body)) === 0) {
    return { text: t.forecastWhich, actions: [], citations: [], understood: true, settled: true, suggestions: [...t.forecastExamples], read };
  }
  let reply = read1({ ...context, state: { ...state, widgets: [] } });
  if (!reply.understood) return reply;
  const drafts = draftsOf(reply);
  if (drafts.length === 0) return { ...reply, text: `${reply.text}\n${t.forecastWhich}`, settled: true };
  const lines: string[] = [];
  const charts = drafts.filter((draft) => draft.kind === "chart" && (draft.series ?? []).length > 0);
  // "Las reservas y el blue con un pronóstico": it goes on the chart of the series named right before it. Said first, it is of all of them.
  const before = names(raw.slice(0, said.at)).flatMap(seriesRefIds);
  const holding = (ids: string[]) => ids.flatMap((id) => charts.find((draft) => (draft.series ?? []).some((item) => seriesRefIds(item).includes(id))) ?? []);
  // "El blue y el pronóstico de la inflación": it is of the series said after the word, which none of the ones before is.
  const later = said.ahead && names(said.ahead).length > 0 ? charts.filter((draft) => !(draft.series ?? []).some((item) => seriesRefIds(item).some((id) => before.includes(id)))) : [];
  const near = said.each || before.length === 0 ? [] : [...later, ...holding([...before].reverse())];
  for (const chart of near[0] ? [near[0]] : charts) {
    const first = chart.series?.[0] as SeriesRef;
    if (chart.mark === "stack") {
      if (!lines.includes(t.forecastStacked)) lines.push(t.forecastStacked);
      continue;
    }
    const { spec, notes } = forecastSpec(context, said, first);
    // Dates the request names win, whether they are the chart's or the panel's.
    const room = chart.period || reply.actions.some((action) => action.type === "setRange") ? null : forecastRoom(context, spec, first);
    if (room) notes.push(t.forecastRoom(periodInWords(locale, room)));
    reply = { ...reply, actions: sameDraft(reply, chart, { ...chart, forecast: spec, ...(room ? { period: room } : {}) }) };
    const title = refTitle(index, first);
    lines.push(t.forecastDrawn(forecastInWords(context, spec, first), (chart.series ?? []).length > 1 ? t.forecastFirst(title) : drafts.length > 1 ? t.forecastOf(title) : ""), ...notes);
  }
  // Said once, after the last of them.
  const drawn = lines.filter((line) => line.endsWith(` ${t.forecastIs}`)).length;
  if (drawn > 1) lines.splice(0, lines.length, ...lines.map((line) => line.replace(` ${t.forecastIs}`, "")), t.forecastIs);
  if (charts.length === 0) lines.push(t.forecastNoChart(t.kindNames[drafts[0]?.kind ?? "chart"]));
  const [only, ...more] = draftsOf(reply);
  if (only?.forecast && more.length === 0 && !has(normalizeText(body), "agrega\\w*|suma\\w*|anadi\\w*|otr[oa]|nuev[oa]|add|another|new")) {
    const drawn = (widget: Pick<WidgetSpec, "bands" | "period" | "forecast"> & { series?: SeriesRef[] }) => JSON.stringify([(widget.series ?? []).map(seriesRefKey), widget.bands ?? null, widget.period ?? null, widget.forecast?.method, widget.forecast?.horizon, widget.forecast?.level]);
    const same = state.widgets.find((widget) => widget.kind === "chart" && drawn(widget) === drawn(only));
    if (same) return { ...reply, actions: reply.actions.filter((action) => action.type !== "addWidget"), text: t.already(widgetName(context, same)), settled: true };
  }
  return { ...reply, text: [reply.text, ...lines].join("\n"), settled: true };
}

// ── What is marked on a chart ──────────────────────────────────────────────

const LINE_STYLES_SAID: Array<[LineStyle, string]> = [
  ["dotted", "puntead[oa]s?|de puntos|con puntos|dotted"],
  ["dashed", "a rayas|rayad[oa]s?|discontinu[oa]s?|cortad[oa]s?|entrecortad[oa]s?|con guiones|dashed"],
  ["solid", "continu[oa]s?|solid[oa]?s?|llen[oa]s?"],
];
const STYLE_WORD = LINE_STYLES_SAID.map(([, pattern]) => pattern).join("|");
const styleIn = (words: string | undefined): LineStyle | undefined => (words ? LINE_STYLES_SAID.find(([, pattern]) => has(words, pattern))?.[0] : undefined);
const STYLE_PHRASE = `(?:(?:y|and) )?(?:(?:en|como|con|as|in) )?(?:(?:una?|an?|the) )?(?:(?:linea|trazo) )?(?:${STYLE_WORD})(?: lines?)?`;
/** The words for a level that say nothing of it. The others ("piso", "techo") are its label. */
const LEVEL_NOUN = "lineas?|nivel(?:es)?|marcas?|lines?|levels?";
const NAMED_LEVEL = "pisos?|techos?|umbral(?:es)?|metas?|objetivos?|topes?|soportes?|resistencias?|floors?|ceilings?|thresholds?|targets?|supports?|resistances?";
const LEVEL_FIGURE = "(?:(?:cero|zero)(?![a-z])|[-−]?(?:us\\$|\\$)? ?\\d+(?:[.,]\\d+)*(?![.,]?\\d)(?: ?%| (?:mil millones|millones|millon|mil|thousand|million|billion)(?![a-z]))?)";
const LEVEL_FIGURES = `${LEVEL_FIGURE}(?:(?:, | y | e | and )(?:(?:en|a|at) )?${LEVEL_FIGURE})*`;
/** A figure that is a date, a length, a deviation or a size is no level. */
const NOT_A_LEVEL = `(?![.,]?\\d|[/-]\\d| ?(?:${OBSERVATIONS}|${DEVIATIONS}|${PERIOD_WORDS}|columnas?|columns?|series)(?![a-z])| (?:de )?(?:${Object.keys(MONTHS).join("|")})(?![a-z]))`;
/** The layers hold no colour: it is read so the line is drawn, and told as not used. */
const COLOUR_WORD = "roj[oa]s?|verdes?|azul(?:es)?|negr[oa]s?|gris(?:es)?|amarill[oa]s?|naranjas?|celestes?|violetas?|red|green|blue|black|gr[ae]y|yellow|orange|purple";
const LEVEL_AT = `(?: (?:en|a|al|de|del|at|of|in|on|sobre|los|las|el|la|the|valor|value|por|nivel|level))* (${LEVEL_FIGURES})${NOT_A_LEVEL}`;
const LEVEL_SAID =
  `(?:(?:y|con|and|with) )?(?:(?:un|una|unos|unas|el|la|los|las|an?|the|otr[oa]|another|its|su) )*(?:(${STYLE_WORD}) )?(?:(?:${COLOUR_WORD}) )?(?:horizontal )?(${LEVEL_NOUN}|${NAMED_LEVEL})(?: horizontal(?:es)?)?(?: (?:de color |en )?(?:${COLOUR_WORD}))?(?: (${STYLE_WORD}))?(?: (?:de color |en )?(?:${COLOUR_WORD}))?(?: de referencia)?` +
  LEVEL_AT;
/** "…y otra en 1.500": one more level, after one was said. */
const LEVEL_MORE = `(?:(?:y|and) )?(?:otr[oa]s?|another)(?: one)?(?: (${STYLE_WORD}))?${LEVEL_AT}`;
/** Where the words of a level's label stop: at the next level. */
const LEVEL_NEXT = new RegExp(`(?:,| y| and) (?:(?:(?:una?|an?|el|la|the) )?(?:${LEVEL_NOUN}|${NAMED_LEVEL})|otr[oa]|another)(?= [^,]*\\d)`);
const LABEL_LEAD = /^\s*,?\s*(?:que (?:diga|se llame)|llamad[oa]s?|con (?:(?:el|la|un|una) )?(?:nombre|texto|etiqueta|titulo|leyenda|nota)|with (?:the|a) (?:label|name|text|note)|label?led|called|named|saying|diciendo|como|as)(?:\s+|(?=#))|^\s*:\s*|^\s+(?=#)/;
const NOTE_VERB = "(?:marca|senala|anota|destaca|resalta|indica)(?:le|me|r|rle)?|mark|flag|annotate|highlight";
const NOTE_NOUN = "(?:(?:un|una|el|la|an?|the|otra|another) )*(?:nota|anotacion|etiqueta|comentario|(?:linea|marca) vertical|vertical (?:line|mark)|note|annotation|label)";

/** "1,05" and "1.500" as the page writes them: the comma and the point change places with the language. */
function figureSaid(words: string, locale: AssistantLocale): { value: number; scale: number } | null {
  const digits = /\d+(?:[.,]\d+)*/.exec(words)?.[0];
  if (/cero|zero/i.test(words)) return { value: 0, scale: 1 };
  if (!digits) return null;
  const [group, point] = locale === "es" ? ["\\.", ","] : [",", "\\."];
  const signs = digits.match(/[.,]/g) ?? [];
  const grouped = new RegExp(`^\\d{1,3}(?:${group}\\d{3})+(?:${point}\\d+)?$`).test(digits) || (signs.length > 1 && new Set(signs).size === 1);
  const whole = grouped ? digits.replace(new RegExp(signs.length > 1 && new Set(signs).size === 1 ? "[.,]" : group, "g"), "") : digits;
  const last = Math.max(whole.lastIndexOf(","), whole.lastIndexOf("."));
  const value = Number(last < 0 ? whole : `${whole.slice(0, last).replace(/[.,]/g, "")}.${whole.slice(last + 1)}`);
  const plain = plainText(words);
  const scale = /mil millones|billion/.test(plain) ? 1e9 : /millon|million/.test(plain) ? 1e6 : /(?<![a-z])mil(?![a-z])|thousand/.test(plain) ? 1e3 : 1;
  return Number.isFinite(value) ? { value: (/^\s*[-−]/.test(words) ? -value : value) * scale, scale } : null;
}

/** "…«salida del cepo» en el último gráfico": the words that say which chart, taken from the end of a text. */
function withoutPlace(words: string): { text: string; place: string } {
  for (const match of words.matchAll(/\s+(?=(?:en|sobre|al|a la|del?|in|on|to|of)\s)/gi)) {
    const tail = normalizeText(words.slice(match.index));
    if (new RegExp(`^(?:en|sobre|al?|del?|in|on|to|of) (?:(?:el|la|los|las|este|esta|ese|esa|the|this|that) )?(?:(?:${PLACE_WORD}) )?(?:${CHART_NOUN}|${WIDGET_NOUN})(?![a-z0-9])`).test(tail)) return { text: words.slice(0, match.index), place: words.slice(match.index) };
  }
  return { text: words, place: "" };
}

interface MarksSaid {
  /** `label` is the one the request gives, or its noun ("Piso"). A plain line has none: the chart writes its value. */
  rules: Array<{ words: string; label?: string; style?: LineStyle }>;
  notes: Array<{ at: string; text: string }>;
  rest: string;
  at: number;
  /** A colour asked for, which the layers do not hold. */
  colour?: string;
}

/**
 * The levels and the notes a request asks to mark, with the request that is left: "una línea en 1,05", "el nivel
 * 1.500", "el 14/04/2025 como «salida del cepo»". The text of a note is lifted as it was typed before anything looks
 * a name up in it: "salida del cepo" is also a policy event. `ordered` says the request is an order over a chart.
 */
function marksSaid(context: AssistantContext, raw: string, ordered: boolean): MarksSaid | null {
  const { index, today } = context;
  const lifted = cutter(raw);
  const quotes = [...lifted.source.matchAll(/["“«]([^"”»]+)["”»]/g)].map((match) => ({ from: match.index, to: match.index + match[0].length, text: (match[1] ?? "").trim() }));
  const cut = cutter(quotes.reduce((text, quote) => `${text.slice(0, quote.from)}${"#".repeat(quote.to - quote.from)}${text.slice(quote.to)}`, lifted.source), index);
  /** The words after a place that name what is marked there, with where they end. */
  const named = (from: number, until: number): { text: string; end: number } | null => {
    const lead = LABEL_LEAD.exec(cut.seen.slice(from, until));
    if (!lead) return null;
    const start = from + lead[0].length;
    const quote = quotes.find((item) => item.from === start);
    if (quote) return { text: quote.text, end: quote.to };
    const { text } = withoutPlace(cut.source.slice(start, until));
    const said = text.replace(/[\s,;.]+(?:(?:y|e|and)\s*)?$/i, "").trim();
    return said.length > 0 && !/^#+$/.test(said) ? { text: said, end: start + text.length } : null;
  };
  let at = Number.POSITIVE_INFINITY;
  const notes: MarksSaid["notes"] = [];
  const noun = new RegExp(`(?<![a-z0-9#])(?:${NOTE_NOUN})(?![a-z0-9#])`).exec(cut.seen);
  const marks = has(cut.seen, NOTE_VERB);
  const dates = noun || marks ? findDates(cut.seen, today) : [];
  if (dates.length > 0) {
    const starts = dates.map((date) => date.index - (/(?<![a-z0-9#])(?:(?:y|and|el|en|para|al|la|on|at|the|in|dia|fecha|de|del) )+$/.exec(cut.seen.slice(0, date.index))?.[0].length ?? 0));
    const found = dates.map((date, position): { at: string; text: string; from: number; to: number } | null => {
      const from = date.index + date.length;
      const after = named(from, starts[position + 1] ?? cut.seen.length);
      if (after) return { at: date.start, text: after.text, from: starts[position] as number, to: after.end };
      if (dates.length > 1) return null;
      // "La nota «salida del cepo» el 14/04/2025", "marcá «salida del cepo» el 14/04/2025": the text first.
      const quote = quotes.find((item) => item.to <= date.index);
      if (quote) return { at: date.start, text: quote.text, from: quote.from, to: from };
      const between = noun ? cut.source.slice(noun.index + noun[0].length, starts[position]).replace(/^\s*(?::|que diga|de|saying|of)\s*/i, "").trim() : "";
      if (noun && between.length > 0) return { at: date.start, text: between, from: noun.index + noun[0].length, to: from };
      // With no words, one day is its own text. "Marcá diciembre 2023" sets the dates of the panel, as it did.
      const plain = date.start === date.end && /\d/.test(cut.seen.slice(date.index, from));
      return plain && !has(cut.seen, "compar\\w*|desde|since|hasta|until|antes|before|despues|after|alrededor|around") ? { at: date.start, text: date.start, from: starts[position] as number, to: from } : null;
    });
    if (found.every((note) => note != null)) {
      for (const note of found) {
        notes.push({ at: note.at, text: note.text });
        at = Math.min(at, note.from);
        cut.blank(note.from, note.to);
      }
      const lead = /(?:como|con (?:(?:el|la) )?(?:texto|nota)|que diga|as|saying|with the (?:text|note))\s*$/.exec(cut.seen.slice(0, at));
      if (lead) cut.blank(lead.index, at);
      cut.take(`(?:(?:y|con|and|with) )?${NOTE_NOUN}`);
    }
  }
  const rules: MarksSaid["rules"] = [];
  let colour: string | undefined;
  const year = (words: string) => /^\s*(?:19|20)\d{2}\s*$/.test(words);
  const push = (figures: string, word: string, style: LineStyle | undefined, end: number) => {
    const next = LEVEL_NEXT.exec(cut.seen.slice(end));
    const text = named(end, next ? end + next.index : cut.seen.length);
    const styled = text && new RegExp(`^(?:(?:una?|an?|la|the) )?(?:(?:linea|line) )?(?:${STYLE_WORD})(?: lines?)?$`).test(plainText(text.text)) ? styleIn(plainText(text.text)) : undefined;
    if (text) cut.blank(end, text.end);
    const single = word.replace(/(?<=l)es$|s$/, "");
    const label = text && !styled ? text.text : new RegExp(`^(?:${LEVEL_NOUN})$`).test(word) ? undefined : `${single.charAt(0).toUpperCase()}${single.slice(1)}`;
    const dressed = style ?? styled ?? styleIn(cut.take(STYLE_PHRASE)?.[0]);
    for (const [words] of figures.matchAll(new RegExp(LEVEL_FIGURE, "g"))) rules.push({ words, ...(label ? { label } : {}), ...(dressed ? { style: dressed } : {}) });
  };
  for (let count = 0; count < MAX_LAYERS; count += 1) {
    const level = cut.take(LEVEL_SAID, (match) => ordered || !year(match[4] ?? ""));
    if (!level) break;
    at = Math.min(at, level.index);
    colour ??= new RegExp(`(?<![a-z])(?:${COLOUR_WORD})(?![a-z])`).exec(level[0])?.[0];
    push(level[4] ?? "", level[2] ?? "", styleIn(level[1] ?? level[3]), level.index + level[0].length);
  }
  for (let count = rules.length; count > 0 && count < MAX_LAYERS; count += 1) {
    const level = cut.take(LEVEL_MORE);
    if (!level) break;
    push(level[2] ?? "", "nivel", styleIn(level[1]), level.index + level[0].length);
  }
  if (rules.length === 0 && notes.length === 0) {
    // "Marcá 1.500": the verb and the figure alone. "Marcá 2023" says a year.
    const verb = new RegExp(`(?<![a-z0-9#])(?:marca(?:le|me|r|rle)?|mark) (?:(?:el|en|los|at|the) )*(${LEVEL_FIGURES})${NOT_A_LEVEL}(?= *$|,| (?:en|como|con|que|al|on|as|in|with) )`).exec(cut.seen);
    if (verb?.[1] && !year(verb[1])) {
      const end = verb.index + verb[0].length;
      at = end - verb[1].length;
      cut.blank(at, end);
      push(verb[1], "nivel", undefined, end);
    }
  }
  if (rules.length === 0 && notes.length === 0) return null;
  const rest = quotes.reduce((text, quote) => text.replace("#".repeat(quote.to - quote.from), () => `«${quote.text}»`), cut.rest());
  return { rules, notes, rest, at, ...(colour ? { colour } : {}) };
}

/** The layers those marks are on one chart. "40.000 millones" over a series counted in millions is 40.000 of its units. */
function marksOn(context: AssistantContext, said: MarksSaid, series: SeriesRef[]): ChartLayer[] {
  const unit = series[0] ? normalizeText(refUnit(context.index, series[0])) : "";
  const counted = /miles de millones|billions/.test(unit) ? 1e9 : /millones|millions/.test(unit) ? 1e6 : 1;
  return [
    ...said.rules.flatMap((rule): ChartLayer[] => {
      const figure = figureSaid(rule.words, context.locale);
      if (!figure) return [];
      return [{ type: "rule", value: figure.scale >= 1e6 ? figure.value / counted : figure.value, ...(rule.label ? { label: rule.label } : {}), ...(rule.style ? { style: rule.style } : {}) }];
    }),
    ...said.notes.map((note): ChartLayer => ({ type: "note", at: note.at, text: note.text.slice(0, MAX_NOTE_CHARS).trim() })),
  ];
}

const sameLayer = (a: ChartLayer, b: ChartLayer): boolean =>
  (a.type === "rule" && b.type === "rule" && a.value === b.value) || (a.type === "note" && b.type === "note" && a.at === b.at && a.text === b.text) || (a.type === "line" && b.type === "line" && seriesRefKey(a.ref) === seriesRefKey(b.ref));

function layerInWords(context: AssistantContext, layer: ChartLayer): string {
  const t = T[context.locale];
  const style = "style" in layer && layer.style ? `, ${t.layerStyles[layer.style]}` : "";
  if (layer.type === "rule") return t.layerRule(new Intl.NumberFormat(context.locale === "es" ? "es-AR" : "en-US", { maximumFractionDigits: 6 }).format(layer.value), layer.label, style);
  if (layer.type === "note") return t.layerNote(layer.text, layer.at);
  if (layer.type === "band") return t.layerBand(layer.label ?? [layer.lower, layer.upper].map((item) => refTitle(context.index, item)).join(context.locale === "es" ? " y " : " and "));
  return t.layerLine(layer.label ?? refTitle(context.index, layer.ref), style);
}
const layersInWords = (context: AssistantContext, layers: ChartLayer[]): string => layers.map((layer) => layerInWords(context, layer)).join(", ");

/** What was asked of the marks and could not be, or is not on screen: a long note, a date outside the chart, a chart that is full. */
function marksNotes(context: AssistantContext, said: MarksSaid, period: WidgetPeriod | undefined): string[] {
  const t = T[context.locale];
  const { from, to } = widgetRange(period, context.state.range);
  return [...(said.colour ? [t.layerColour(said.colour)] : []), ...(said.notes.some((note) => note.text.length > MAX_NOTE_CHARS) ? [t.noteCut(MAX_NOTE_CHARS)] : []), ...said.notes.filter((note) => note.at < from || note.at > to).map((note) => t.noteOutside(note.at))];
}

/** The request for a new chart with something marked on it: "el dólar blue con una línea en 1.500". */
function chartWithLayers(context: AssistantContext, raw: string, given: Hint | null): AssistantReply | null {
  const { index, state, locale } = context;
  const t = T[locale];
  const plain = normalizeText(raw);
  const said = marksSaid(context, raw, false);
  if (!said || /^(?:que|cual|cuales|cuanto|cuanta|como|por que|what|which|how|why) /.test(plain)) return null;
  const body = said.rest.replace(/^(?:marc[aá]|mark)(?:le|me)?(?=\s|$)\s*/i, "").replace(ORDER_LEAD, "");
  const named = findNames(normalizeText(body), index).hits.some((hit) => (hit.topic.refs ?? []).length > 0);
  const which: AssistantReply = { text: t.layersWhich, actions: [], citations: [], understood: true, settled: true, suggestions: [], read: given ? "model" : "words" };
  if (!named && (context.carried ?? []).length === 0) return namingWordCount(normalizeText(body)) === 0 ? finish(which, [t.layersWhich], context) : null;
  const hint = withoutTheirKind(given);
  const bare: AssistantContext = { ...context, state: { ...state, widgets: [] } };
  const reply = chartWithForecast(bare, body, hint) ?? chartWithBands(bare, body, hint) ?? readOthers(bare, body, hint);
  const drafts = draftsOf(reply);
  if (!reply.understood || drafts.length === 0) return reply;
  const before = findNames(normalizeText(raw.slice(0, said.at)), index).hits.flatMap((hit) => hit.topic.refs ?? []).flatMap(seriesRefIds);
  const charts = drafts.filter((draft) => draft.kind === "chart" && (draft.series ?? []).length > 0);
  const chart = [...before].reverse().flatMap((id) => charts.find((draft) => (draft.series ?? []).some((item) => seriesRefIds(item).includes(id))) ?? [])[0] ?? charts[0];
  if (!chart) return { ...reply, text: `${reply.text}\n${t.layersNoChart(t.kindNames[drafts[0]?.kind ?? "chart"])}`, settled: true };
  const layers = marksOn(context, said, chart.series ?? []).slice(0, MAX_LAYERS);
  return { ...reply, actions: sameDraft(reply, chart, { ...chart, layers }), text: [reply.text, t.layersDrawn(layersInWords(context, layers)), ...marksNotes(context, said, chart.period)].join("\n"), settled: true };
}

/** An operation over a window, which gives a line in the units of the series it is taken of. */
const OVERLAY_WORDS = "(?:media|promedio|mediana|maximo|minimo|suavizad[oa]|mean|average|median|maximum|minimum|high|low|smoothed)";

/** The one line some words ask to draw over a chart: an account of its first series, or a series they name. */
function overlayOf(context: AssistantContext, words: string, first: SeriesRef): SeriesRef | null {
  const phrase = tidied(words).replace(/^(?:(?:el|la|los|las|un|una|sus?|its|the|an?)\s+)+/i, "");
  if (phrase.length === 0) return null;
  const bare: AssistantContext = { index: context.index, locale: context.locale, today: context.today, extent: context.extent, state: { ...context.state, widgets: [] } };
  const named = findNames(normalizeText(phrase), context.index).hits.some((hit) => (hit.topic.refs ?? []).length > 0);
  const whose = `${context.locale === "es" ? "su" : "its"} ${phrase}`;
  const own = named ? null : composed(bare, whose, first);
  const reply = own ? composedReply(bare, phrase, own) : readPlain(named ? bare : { ...bare, carried: [first] }, named ? phrase : whose);
  // A word that was not read ("el promedio de 200 patitas") draws nothing.
  if (!reply.understood || reply.text.includes(T[context.locale].unusedWords("").split(":")[0] as string)) return null;
  const [only, ...more] = draftsOf(reply);
  if (!only || more.length > 0 || only.kind !== "chart" || (only.transform ?? "level") !== "level") return null;
  const lines = (only.series ?? []).filter((item) => seriesRefKey(item) !== seriesRefKey(first));
  // "El promedio de 200 ruedas del CCL" draws the CCL and its mean: the mean is what was asked for.
  const accounts = lines.filter((item) => "expr" in item);
  const [line, ...rest] = accounts.length > 0 ? accounts : lines;
  return line && rest.length === 0 ? line : null;
}

interface MarksOff {
  fits: (layer: ChartLayer) => boolean;
  /** The words are only an order over marks when the chart has some: "las líneas" can be anything. */
  loose: boolean;
  rest: string;
}

/** The marks an order takes off: "sacale la línea de 1,05", "las marcas", "la nota del 14/04/2025", "los niveles". */
function marksOff(context: AssistantContext, raw: string): MarksOff | null {
  const { index, locale, today } = context;
  const lifted = cutter(raw);
  const quote = /["“«]([^"”»]+)["”»]/.exec(lifted.source);
  if (quote) lifted.blank(quote.index, quote.index + quote[0].length);
  const text = quote?.[1] ? normalizeText(quote[1]) : null;
  const cut = cutter(lifted.source, index);
  const the = "(?:(?:la|las|los|el|the|sus?|its|tod[oa]s|all|mis|my) )*";
  const same = (value: number, other: number) => Math.abs(value - other) <= Math.abs(other) * 1e-9 || Math.round(value * 100) === Math.round(other * 100);
  const level = cut.take(LEVEL_SAID);
  // "Sacale la línea de 1,05 y la de 1.500": both go.
  const second = level ? cut.take(`(?:y|and) (?:(?:el|la|the) )?(?:(?:de|del|en|one at|at) )?(${LEVEL_FIGURES})${NOT_A_LEVEL}`) : null;
  if (level?.[4] && second?.[1]) level[4] = `${level[4]}, ${second[1]}`;
  if (level?.[4]) {
    const values = [...level[4].matchAll(new RegExp(LEVEL_FIGURE, "g"))].flatMap(([words]) => figureSaid(words, locale) ?? []);
    return { fits: (layer) => layer.type === "rule" && values.some((item) => same(item.value, layer.value) || (item.scale >= 1e6 && same(item.value / 1e6, layer.value))), loose: false, rest: cut.rest() };
  }
  const labelled = (layer: ChartLayer) => text == null || normalizeText(layer.type === "note" ? layer.text : ("label" in layer && layer.label) || "") === text;
  if (cut.take(`${the}(?:notas?|anotacion(?:es)?|etiquetas?|comentarios?|notes?|annotations?|labels?)`)) {
    const [date] = findDates(cut.seen, today);
    if (date) cut.blank(date.index - (/(?<![a-z0-9#])(?:(?:el|en|de|del|al|on|at|of|from|dia) )+$/.exec(cut.seen.slice(0, date.index))?.[0].length ?? 0), date.index + date.length);
    return { fits: (layer) => layer.type === "note" && labelled(layer) && (!date || (layer.at >= date.start && layer.at <= date.end)), loose: false, rest: cut.rest() };
  }
  if (cut.take(`${the}(?:marcas?|marks?)`)) return { fits: (layer) => (layer.type === "note" || layer.type === "rule") && labelled(layer), loose: false, rest: cut.rest() };
  if (cut.take(`${the}(?:capas|layers)`)) return { fits: () => true, loose: true, rest: cut.rest() };
  if (cut.take(`${the}(?:lineas? horizontal(?:es)?|horizontal lines?|nivel(?:es)?|levels?)`)) return { fits: (layer) => layer.type === "rule" && labelled(layer), loose: true, rest: cut.rest() };
  const named = cut.take(`${the}(${NAMED_LEVEL})`);
  if (named?.[1]) {
    const label = named[1].replace(/(?<=l)es$|s$/, "");
    return { fits: (layer) => layer.type === "rule" && normalizeText(layer.label ?? "").split(" ").includes(label), loose: true, rest: cut.rest() };
  }
  if (cut.take(`${the}(?:lineas?|lines?)(?! (?:de |del )?(?:tendencia|proyeccion|temporal|tiempo)|line)`)) return { fits: (layer) => (layer.type === "rule" || layer.type === "line") && labelled(layer), loose: true, rest: cut.rest() };
  return null;
}

// ── The dates that are compared ────────────────────────────────────────────

const POINT_LETTERS = "ABCD";
/** "2023-12-31 (A), 2024-06-30 (B) y hoy (C)": the dates of a comparison with the letter each widget shows. */
const pointsInWords = (locale: AssistantLocale, points: string[]): string => {
  const named = points.map((point, at) => `${point} (${POINT_LETTERS[at]})`);
  return named.length < 2 ? named.join("") : `${named.slice(0, -1).join(", ")}${T[locale].bandsAnd}${named[named.length - 1]}`;
};

/**
 * What is asked of the comparison itself: three or four dates to compare, one more, one less, one for another, its end,
 * and what changed between two of its points. Two dates are still read by `readRequest`. It goes before every other
 * reading: a model that sees a range or an event in a list of dates would keep two of them and drop the rest in silence.
 */
function compareReply(context: AssistantContext, raw: string, given: Hint | null): AssistantReply | null {
  const { index, state, locale, today, extent } = context;
  const t = T[locale];
  const text = normalizeText(raw).replace(/[,;:!?]+(?= |$)|\.(?= |$)/g, "").trim();
  const on = comparePoints(state.compare);
  const told = (...lines: string[]): AssistantReply => ({ text: lines.join("\n"), actions: [], citations: [], understood: true, settled: true, suggestions: t.suggestions.slice(0, 4), read: "words" });
  const clamp = (date: string) => (date < extent.from ? extent.from : date > extent.to ? extent.to : date);
  const letterAt = (letter: string | undefined) => POINT_LETTERS.indexOf((letter ?? "").toUpperCase());
  const point = "(?:(?:el|la|los|the) )?(?:(?:puntos?|fechas?|points?|dates?) )";
  const asks = has(text, "cuanto|cuanta|que paso|how much|how|what|valia|valor|value|cambio|cambi\\w*|change\\w*|diferencia|difference|vari\\w*|sub\\w*|baj\\w*|cay\\w*|crec\\w*");
  const pair = asks ? new RegExp(`(?<![a-z0-9])(?:entre|de|desde|between|from) ${point}?([a-d]) (?:y|a|al|hasta|and|to) ${point}?([a-d])(?![a-z0-9])`).exec(text) : null;
  const single = asks && !pair ? new RegExp(`(?<![a-z0-9])(?:en|in|at) (?:${point}([a-d])|([b-d]))(?![a-z0-9])`).exec(text) : null;
  if (pair || single) {
    if (on.length === 0) return told(t.compareNone);
    const letters = pair ? [pair[1], pair[2]] : [single?.[1] ?? single?.[2]];
    const lost = letters.find((letter) => on[letterAt(letter)] == null);
    if (lost) return told(t.compareNoPoint(lost.toUpperCase(), pointsInWords(locale, on)));
    const match = (pair ?? single) as RegExpExecArray;
    const left = `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`.replace(/\s+/g, " ").trim();
    const known = (item: SeriesRef) => seriesRefIds(item).every((id) => index.has(id));
    const named = findNames(left, index).hits.flatMap((hit) => hit.topic.refs ?? []).filter(known);
    const refs = named.length > 0 ? named : (focused(context)?.series ?? context.carried ?? []);
    if (refs.length === 0) return told(t.compareWhich);
    const lines: string[] = [];
    const reply = told();
    const dates = letters.map((letter): DateHit => ({ index: 0, length: 0, start: on[letterAt(letter)] as string, end: on[letterAt(letter)] as string })).sort((a, b) => a.end.localeCompare(b.end));
    answer(reply, lines, context, refs, dates, undefined);
    return finish({ ...reply, suggestions: [] }, lines, context);
  }

  const mentions = has(text, "compar\\w*");
  const names = findNames(text, index).hits.filter((hit) => (hit.topic.refs ?? []).length > 0);
  // A year inside a title ("Bonar 2030") is no date, and the positions stay as they were.
  const dated = names.reduce((current, hit) => `${current.slice(0, hit.index)}${"#".repeat(hit.end - hit.index)}${current.slice(hit.end)}`, text).replace(/base (?:100 )?(?:en |igual a )?(?:19|20)\d{2}/g, (words) => "#".repeat(words.length));
  const dates = findDates(dated, today);
  const spot = new RegExp(`(?<![a-z0-9])${point}([a-d])(?![a-z0-9])`).exec(text);
  const removes = has(text, "(?:saca|quita|borra|elimina)(?:r|le|me)?|remove|delete|drop|take (?:off|out|away)");
  const adds = has(text, "(?:agrega|suma|anadi|pone|inclui|meti)(?:r|le|me)?|add|include|put");
  const changes = has(text, "(?:cambia|move|mueve|pasa|reemplaza|corre|pone)(?:r|le|me)?|change|replace|switch|set|make");
  /** The comparison left with these dates, and the line that says so. */
  const keep = (points: string[], ...notes: string[]): AssistantReply => {
    const kept = [...new Set(points.map(clamp))].sort();
    if (kept.length < 2) return { ...told(t.compareLast, ...notes), actions: [{ type: "clearCompare" }] };
    const [first, last] = [kept[0] as string, kept[kept.length - 1] as string];
    const from = first < state.range.from ? first : state.range.from;
    const to = last > state.range.to ? last : state.range.to;
    const wider = from !== state.range.from || to !== state.range.to;
    return {
      ...told(...notes, `${t.compare(pointsInWords(locale, kept))}${wider ? ` ${t.compareWider(from, to)}` : ""}`),
      actions: [{ type: "setComparePoints", points: kept }, ...(wider ? [{ type: "setRange" as const, from, to }] : [])],
      suggestions: [],
    };
  };
  const holding = (date: DateHit) => on.findIndex((item) => item >= date.start && item <= date.end);

  if (names.length === 0) {
    const ends = dates.length === 0 && !spot && has(text, "(?:saca|quita|borra|elimina|cancela|termina|apaga|sin|remove|clear|stop|end|cancel)\\w* (?:de )?(?:la |the )?compar\\w*|(?:deja|para|basta|termina)(?:r)? de compar\\w*");
    if (ends) return on.length > 0 ? { ...told(t.compareOff), actions: [{ type: "clearCompare" }], suggestions: [] } : told(t.compareNone);
    const [first, second] = dates;
    // "Cambiá el punto B a enero 2025", "cambiá junio 2024 por enero 2025 en la comparación".
    if (changes && first && (spot || (mentions && second && !adds))) {
      if (on.length === 0) return told(t.compareNone);
      const at = spot ? letterAt(spot[1]) : holding(first);
      const date = spot ? first : (second as DateHit);
      if (on[at] == null) return told(spot ? t.compareNoPoint((spot[1] ?? "").toUpperCase(), pointsInWords(locale, on)) : t.compareNotThere(clamp(first.end), pointsInWords(locale, on)));
      if (on.includes(clamp(date.end))) return told(t.compareThere(clamp(date.end), pointsInWords(locale, on)));
      return keep(on.map((item, position) => (position === at ? date.end : item)));
    }
    // "Sacá junio 2024 de la comparación", "sacá el punto B".
    if (removes && ((mentions && first) || spot)) {
      if (on.length === 0) return told(t.compareNone);
      const gone = new Set(spot ? [letterAt(spot[1])] : dates.map(holding));
      if (spot && on[letterAt(spot[1])] == null) return told(t.compareNoPoint((spot[1] ?? "").toUpperCase(), pointsInWords(locale, on)));
      const lost = spot ? undefined : dates.find((date) => holding(date) < 0);
      if (lost) return told(t.compareNotThere(clamp(lost.end), pointsInWords(locale, on)));
      return keep(on.filter((_, position) => !gone.has(position)));
    }
    // "Agregá marzo 2025 a la comparación", "compará también con marzo 2025".
    const joins = has(text, "(?:a|en|to|in) (?:la |the )?compar\\w*") && adds;
    if (first && (joins || (on.length > 0 && has(text, "compar\\w* (?:tambien|ademas)|(?:tambien|ademas|also) compar\\w*")))) {
      if (on.length === 0) return dates.length > 1 ? keep(dates.map((date) => date.end)) : told(t.compareNone);
      const fresh = [...new Set(dates.map((date) => clamp(date.end)))].filter((date) => !on.includes(date));
      if (fresh.length === 0) return told(t.compareThere(clamp(first.end), pointsInWords(locale, on)));
      if (on.length + fresh.length > MAX_COMPARE_POINTS) return told(t.compareFull(pointsInWords(locale, on)));
      return keep([...on, ...fresh]);
    }
  }

  // Three dates or more. The first four that are named are taken, and the ones left out are said.
  if (!mentions || dates.length < 3 || removes) return null;
  const points = [...new Set(dates.map((date) => clamp(date.end)))];
  const taken = points.slice(0, MAX_COMPARE_POINTS);
  const left = points.slice(MAX_COMPARE_POINTS);
  const set = keep(taken, ...(left.length > 0 ? [t.compareMax([...taken].sort().join(", "), left.join(", "))] : []));
  if (names.length === 0) return set;
  // "Compará el dólar blue en diciembre 2023, junio 2024 y hoy": the series is asked for too.
  const bare = dates
    .reduceRight((current, date) => `${current.slice(0, date.index)} ${current.slice(date.index + date.length)}`, text)
    .replace(/(?<![a-z0-9])compar\w*(?![a-z0-9])/g, " ")
    .replace(/\s+/g, " ")
    .replace(/(?: (?:y|e|en|entre|con|contra|a|al|de|del|vs|versus|and|in|at|on|between|with|against|to))+ *$/, "")
    .trim();
  const drawn = readOthers(context, bare, withoutTheirKind(given));
  if (!drawn.understood) return set;
  return { ...drawn, actions: [...drawn.actions.filter((action) => action.type !== "setCompare" && action.type !== "setRange"), ...set.actions], text: `${drawn.text}\n${set.text}`, settled: true };
}

// ── A title with no verb ───────────────────────────────────────────────────

/**
 * "Más ancho y título X", "riesgo país, título X": a title joined to another request with no verb of its own. The
 * words before it are the rest of the request. Null in a question, and where "título" is not the word for a caption
 * ("títulos públicos", "el título del Tesoro").
 */
const AFTER_TITLE =
  /(?:\s*[,;]\s*(?:(?:y|e|and|con|with)\s+)?|\s+(?:y|e|and)\s+)(?=(?:(?:con|with)\s+)?(?:(?:un|una|a|an)\s+(?:pron[oó]stico|forecast|l[ií]nea|line|nota|note|piso|techo)|(?:pron[oó]stico|forecast|bandas|bands)\s+(?:a|de|of|with|con)\s+[\d±]|m[aá]s\s+(?:anch|chic|grande|angost)|wider|narrower|bigger|smaller|a\s+todo\s+el\s+ancho|full\s+width|en\s+(?:barras|l[ií]neas?|[aá]reas?)(?:\s|$)))/iu;
/** "Una línea en 1.500 con título Techo": the words are the label of the line, and not the title of the widget. */
const labelsALevel = (raw: string): boolean => /(?:l[ií]nea|nivel|nota|line|level|note|piso|techo)\s[^,;]*\d\S*\s+(?:(?:con|with)\s+(?:(?:el|un|the|a)\s+)?(?:t[ií]tulo|nombre|title|name)|que\s+se\s+llame|called)\s/iu.test(raw);

function looseTitle(raw: string): { title: string; rest: string } | null {
  const source = raw.trim().normalize("NFC");
  if (/^(?:¿|que |qu[eé] |cu[aá]l|c[oó]mo |what |which |how )/i.test(source)) return null;
  const said = /^(.*?)(?:^|[\s,;]+)(?:(?:y|e|and|con|with)\s+)?(?:(?:el|de|un|su|the|a|its)\s+)?(?:t[ií]tulo|title|titulad[oa]|titled)(?:\s*:\s*|\s+(?=["“«])|\s+)(.+)$/iu.exec(source);
  if (!said?.[2]) return null;
  const quoted = /^["“«]/.test(said[2]);
  if (!quoted && /^(?:de|del|al?|to|from|p[uú]blicos?|nacional|soberano|ejecutivo|en|of|is|es)\s/i.test(said[2])) return null;
  // "Sacale el título": it is taken off, and none is given.
  if (new RegExp(`(?<![a-z0-9])(?:${TAKES_OFF}|sin|without)$`).test(orderText(said[1] ?? ""))) return null;
  if (labelsALevel(source)) return null;
  const before = said[1] ?? "";
  const whole = /^["“«]([^"”»]+)["”»]\s*(.*)$/u.exec(said[2]);
  // "Título X, y un pronóstico a 30 ruedas": one more order after the title, and not more of it.
  const more = whole ? null : AFTER_TITLE.exec(said[2]);
  const { text, place } = whole ? { text: whole[1] ?? "", place: whole[2] ?? "" } : more ? { text: said[2].slice(0, more.index), place: said[2].slice(more.index) } : withoutPlace(said[2]);
  const title = text.replace(/^[\s"'“”«»‘’:]+|[\s"'“”«»‘’.,;]+$/g, "").trim();
  return title.length > 0 ? { title, rest: `${before} ${place}`.replace(/\s+/g, " ").trim() } : null;
}

/** The title said beside the request for a new chart is that chart's. */
function chartWithTitle(context: AssistantContext, raw: string, given: Hint | null): AssistantReply | null {
  const said = looseTitle(raw);
  if (!said || !findNames(normalizeText(said.rest), context.index).hits.some((hit) => (hit.topic.refs ?? []).length > 0 || hit.topic.preset != null)) return null;
  const bare: AssistantContext = { ...context, state: { ...context.state, widgets: [] } };
  const reply = chartAsked(bare, said.rest, given);
  const [only, ...more] = draftsOf(reply);
  if (!only || more.length > 0) return null;
  return { ...reply, actions: sameDraft(reply, only, { ...only, title: said.title }), text: `${reply.text}\n${T[context.locale].titleDrawn(said.title)}`, settled: true };
}

// ── What the panel does not have yet ───────────────────────────────────────

/**
 * A chart form or a statistic people ask for that no widget draws. The reply names it, says it is not there yet, and
 * says what was drawn in its place.
 *
 * To make one of them real: take its entry out of this table and read its words where the widget is built. The words
 * then reach `readRequest` as any others do.
 */
interface MissingForm {
  id: string;
  /**
   * The words that ask for it, with the figures that go with them ("20 ruedas y 2 desvíos"). No accents. They are taken
   * out of the request, so none of them is read as something else.
   */
  said: RegExp;
  name: Record<AssistantLocale, string>;
  /** "nothing" where every widget the panel has would show something else than what was asked. */
  instead: "draw" | "nothing";
}

const MISSING_FORMS: MissingForm[] = [
  {
    // The bands of `chartWithBands` measure how far a series strays from its mean. These would say how sure an estimate is.
    // Beside a word for a forecast they are its interval, which `chartWithForecast` has already read.
    id: "confidence",
    said: /(?:(?:con|y|with|and) )?(?:sus |its |las |the )?(?:(?:bandas?|intervalos?) de confianza|confidence (?:bands?|intervals?))(?: (?:de|del|al|of|at) (?:the )?\d+(?:[.,]\d+)? ?%)?/,
    name: { es: "bandas de confianza", en: "confidence bands" },
    instead: "draw",
  },
  {
    id: "pie",
    said: /(?:(?:en|como|in|as) )?(?:(?:un|una|a) )?(?:(?:graficos?|graficas?|diagramas?) (?:de |en )?(?:forma de )?(?:tortas?|donas?|pastel|anillos?|circular(?:es)?)|(?:tortas?|donas?)|(?:pie|donut|doughnut) (?:charts?|graphs?)|(?:as a|in a) pie)/,
    name: { es: "un gráfico de torta", en: "a pie chart" },
    instead: "draw",
  },
  {
    id: "histogram",
    said: /(?:un |an? )?(?:histogramas?|histograms?)|distribucion de frecuencias|frequency distribution/,
    name: { es: "un histograma", en: "a histogram" },
    instead: "draw",
  },
  {
    id: "candles",
    said: /(?:(?:en|con|como|as|with|in) )?(?:(?:graficos?|charts?) (?:de|en) )?(?:velas(?: japonesas)?|candle(?:stick)?s?(?: charts?)?|ohlc(?: charts?)?)/,
    name: { es: "un gráfico de velas", en: "a candlestick chart" },
    instead: "draw",
  },
  {
    id: "boxplot",
    said: /(?:un |an? )?(?:diagramas? de cajas?(?: y bigotes)?|cajas? y bigotes|box ?plots?|box[ -]and[ -]whiskers?(?: plots?| charts?)?|(?:graficos? de )?violin(?: plots?)?)/,
    name: { es: "un diagrama de cajas", en: "a box plot" },
    instead: "draw",
  },
  {
    id: "treemap",
    said: /(?:un |an? )?(?:mapas? de arbol(?:es)?|tree ?maps?)/,
    name: { es: "un mapa de árbol", en: "a treemap" },
    instead: "draw",
  },
  {
    id: "radar",
    said: /(?:(?:un|a) )?(?:(?:graficos?|charts?) )?(?:de |en )?(?:radar(?: charts?)?|telarana|arana|spider charts?)/,
    name: { es: "un gráfico de radar", en: "a radar chart" },
    instead: "draw",
  },
  {
    id: "gauge",
    said: /(?:un |a )?(?:velocimetros?|gauges?(?: charts?)?)/,
    name: { es: "un velocímetro", en: "a gauge" },
    instead: "draw",
  },
  {
    id: "bubbles",
    said: /(?:(?:un|a) )?(?:graficos? de burbujas|burbujas|bubble charts?)/,
    name: { es: "un gráfico de burbujas", en: "a bubble chart" },
    instead: "draw",
  },
  {
    // "Cascada de reservas" is a widget of the panel, the bridge.
    id: "waterfall",
    said: /(?:(?:un|a) )?(?:graficos? de )?(?:cascadas?|waterfalls?(?: charts?)?)(?!.*(?:reserv))(?<!reserves? waterfalls?)/,
    name: { es: "un gráfico de cascada", en: "a waterfall chart" },
    instead: "draw",
  },
  {
    id: "map",
    said: /(?:mapas? (?:geografic\w+|coropletic\w+|politicos?)|choropleths?(?: maps?)?|geographic(?:al)? maps?|mapas? (?:de|del) (?:la |el )?(?:argentina|provincias?|pais)(?![a-z])|mapas?(?! (?:de calor|del? (?:la |el )?(?:dinero|plata)|de arbol))(?: [a-z]+){0,8} por (?:provincias?|regiones|region|jurisdiccion(?:es)?|departamentos?|municipios?)|(?<!heat |tree |money )maps? of (?:argentina|the provinces)|(?<!heat |tree |money )maps?(?: [a-z]+){0,8} by (?:provinces?|regions?|districts?))/,
    name: { es: "un mapa geográfico", en: "a geographic map" },
    instead: "nothing",
  },
  {
    id: "rsi",
    said: /(?:(?:el|the) )?(?:rsi|indice de fuerza relativa|relative strength index|macd|estocastico|stochastic oscillator)(?: (?:de|of) \d+ [a-z]+)?/,
    name: { es: "ese indicador técnico (RSI, MACD, estocástico)", en: "that technical indicator (RSI, MACD, stochastic)" },
    instead: "draw",
  },
  {
    id: "test",
    said: /(?:(?:un|una|el|la|a|the) )?(?:(?:tests?|pruebas?) de )?(?:(?:causalidad|causality)(?: (?:de|of) granger)?|granger(?: causality)?(?: tests?)?|cointegra\w+|raiz unitaria|unit root|garch|arima)/,
    name: { es: "esa prueba estadística", en: "that statistical test" },
    instead: "draw",
  },
];

interface FormsSaid {
  forms: MissingForm[];
  /** The request without the words that asked for them. */
  rest: string;
}

/** The forms of `MISSING_FORMS` a request asks for. The words of a series' title are a name and ask for no chart. */
function missingForms(context: AssistantContext, raw: string): FormsSaid | null {
  const composed = raw.trim().normalize("NFC");
  const plain = plainText(composed);
  // Taking the accents off keeps every character in its place, so what is cut from one is cut from the other.
  const source = plain.length === composed.length ? composed : plain;
  let rest = source;
  const forms: MissingForm[] = [];
  for (const form of MISSING_FORMS) {
    const match = new RegExp(`(?<![a-z0-9])(?:${form.said.source})(?![a-z0-9])`).exec(plainText(rest));
    if (!match || match[0].trim().length === 0) continue;
    const words = normalizeText(match[0]);
    const text = normalizeText(rest);
    const at = text.indexOf(words);
    const titled = findNames(text, context.index).hits.some((hit) => hit.index <= at && hit.end >= at + words.length);
    if (titled) continue;
    forms.push(form);
    rest = `${rest.slice(0, match.index)} ${rest.slice(match.index + match[0].length)}`;
  }
  return forms.length > 0 ? { forms, rest: tidied(rest) } : null;
}

/** What a reply drew, in words: "barras apiladas de X; líneas de Y, en variación porcentual". */
function drawnAs(context: AssistantContext, drafts: WidgetDraft[]): string {
  const t = T[context.locale];
  return drafts
    .map((draft) => {
      const titles = (draft.series ?? []).map((item) => refTitle(context.index, item)).join(", ");
      const form = draft.kind === "chart" ? t.marks[draft.mark ?? "line"] : t.kindNames[draft.kind];
      const read = draft.transform && draft.transform !== "level" ? t.formReading(t.transforms[draft.transform]) : "";
      const ahead = draft.projection ? t.formProjection(draft.projection) : "";
      return titles ? t.formOf(form, `${titles}${read}${ahead}`) : form;
    })
    .join("; ");
}

/**
 * A request for a chart the panel does not have: read without those words, with a first line that names the form and
 * says what was drawn in its place. The model's answers were given about the words that are gone, so a before and after
 * it saw in "bandas" is not taken from it.
 */
function withoutMissing(context: AssistantContext, raw: string, given: Hint | null): AssistantReply | null {
  const asked = missingForms(context, raw);
  if (!asked) return null;
  const t = T[context.locale];
  const told = (forms: MissingForm[]) => forms.map((form) => form.name[context.locale]).join(context.locale === "es" ? " y " : " and ");
  const nothing = (forms: MissingForm[]): AssistantReply => ({ text: `${t.formMissing(told(forms))} ${t.formNothing}`, actions: [], citations: [], understood: true, settled: true, suggestions: t.suggestions.slice(0, 4), read: "words" });
  const barred = asked.forms.filter((form) => form.instead === "nothing");
  if (barred.length > 0) return nothing(barred);
  const { forms } = asked;
  const hint = given?.kind === "event" ? null : given;
  if (namingWordCount(normalizeText(asked.rest)) === 0) return nothing(forms);
  const reply = readPlain(context, asked.rest, hint);
  const drafts = reply.actions.flatMap((action): WidgetDraft[] => (action.type === "addWidget" ? [action.widget] : []));
  if (drafts.length === 0 && reply.understood && reply.actions.length === 0) {
    // "Ya está en el panel": the widget that is there is what stands in for the form asked.
    const fresh = readPlain({ ...context, state: { ...context.state, widgets: [] } }, asked.rest, hint);
    const keys = fresh.actions.flatMap((action) => (action.type === "addWidget" ? (action.widget.series ?? []) : [])).map(seriesRefKey);
    const held = context.state.widgets.find((widget) => widget.kind === "chart" && keys.length > 0 && keys.every((key) => widget.series.some((item) => seriesRefKey(item) === key)));
    if (held) return { ...reply, text: `${t.formMissing(told(forms))} ${t.formAlready(drawnAs(context, [held]))}`, settled: true };
  }
  if (drafts.length === 0) return reply.understood && reply.actions.length > 0 ? { ...reply, text: `${t.formMissing(told(forms))}\n${reply.text}`, settled: true } : { ...nothing(forms), ...(reply.understood ? { text: `${t.formMissing(told(forms))}\n${reply.text}` } : {}) };
  return { ...reply, text: `${t.formMissing(told(forms))} ${t.formInstead(drawnAs(context, drafts))}\n${reply.text}`, settled: true };
}

/**
 * "Ratio GD30/XX99", "ratio entre el blue y patitas": a division with a side that names no series. A chart of the
 * other side alone is not what was asked, so nothing is drawn and the reply says which name it did not find.
 */
function unknownSide(context: AssistantContext, raw: string, reply: AssistantReply): AssistantReply {
  const drafts = reply.actions.flatMap((action): WidgetDraft[] => (action.type === "addWidget" ? [action.widget] : []));
  if (drafts.length === 0 || computedBy(drafts).has("/")) return reply;
  const plain = plainText(raw).replace(/[¿?¡!.,;:]+(?=\s|$)/g, " ");
  const sides =
    /(?<![a-z0-9])(?:ratio|cociente|relacion|division) (?:entre |de |del |between |of )?(.{2,60}?)(?:\s*\/\s*|\s+(?:y|e|sobre|contra|and|over|to)\s+)(.{2,60})$/.exec(plain) ??
    /^(.{2,60}?)\s+(?:dividid[oa]s?(?: por| entre)?|divided by)\s+(.{2,60})$/.exec(plain) ??
    /(?<![a-z0-9/])([a-z]{2,}\d*)\s?\/\s?([a-z]{2,}\d*)(?![a-z0-9/])/.exec(plain);
  if (!sides?.[1] || !sides[2]) return reply;
  const names = (side: string) => findNames(normalizeText(side), context.index).hits.some((hit) => (hit.topic.refs ?? []).length > 0);
  const missing = [sides[1], sides[2]].filter((side) => !names(side) && namingWordCount(normalizeText(side)) > 0);
  if (missing.length !== 1) return reply;
  const t = T[context.locale];
  const side = (missing[0] as string).trim().split(/\s+/).slice(0, 5).join(" ");
  return { text: t.ratioUnknown(side), actions: [], citations: [], understood: true, settled: true, suggestions: t.suggestions.slice(0, 4), ...(reply.read ? { read: reply.read } : {}) };
}

function assistOne(context: AssistantContext, raw: string, given: Hint | null = null): AssistantReply {
  return focusAnswer(context, raw) ?? panelReply(context, raw, given);
}

/** A request read as something to do on the panel, or to say about it. */
function panelReply(context: AssistantContext, raw: string, given: Hint | null = null): AssistantReply {
  return seriesOnFocus(context, raw) ?? compareReply(context, raw, given) ?? newWithPlace(context, raw, given) ?? editReply(context, raw) ?? aboutReply(context, raw) ?? chartAsked(context, raw, given);
}

/**
 * A request for something new on the panel. What a chart is given besides its series is read first and in turn: its
 * title, what is marked on it, its forecast, its bands and its dates. Each takes its own words out of the request, and
 * the rest is read as if they had not been said.
 */
function chartAsked(context: AssistantContext, raw: string, given: Hint | null): AssistantReply {
  return chartWithTitle(context, raw, given) ?? chartWithLayers(context, raw, given) ?? chartWithForecast(context, raw, given) ?? chartWithBands(context, raw, given) ?? readOthers(context, raw, given);
}

/** A request that edits nothing and asks nothing about a widget, with the words of its bands and its dates already read. */
function readOthers(context: AssistantContext, raw: string, given: Hint | null): AssistantReply {
  const missing = withoutMissing(context, raw, given);
  if (missing) return missing;
  const widget = ownWidget(context, raw, given);
  if (widget) return widget;
  // A kind that holds no series and was not built just now says nothing about the series the rest of the reading looks for.
  const spent = given?.kind != null && (["bridge", "flows", "definitions", "simulation", "sources"] as DecisionKind[]).includes(given.kind);
  return readPlain(context, raw, spent && given ? { ...given, kind: null } : given);
}

/**
 * Words that ask for nothing by themselves, besides the ones `carriesNothing` knows: manners, ways to say "draw", and
 * the reading a chart has when none is asked. A reply that leaves one of them out has left nothing out. No accents.
 */
const IDLE_WORDS = new Set(
  (
    "gustaria podrias podes puede puedo pueden puedas pudiera puedas querria deci decime decir contame saber conocer entender analizar analisis mirar mira mire fijate ayudame ayuda pasame pasa paso abri abrir trae traer busca buscar " +
    "mostrame muestren mostras visualizar visualizacion representar representa presenta presentar incluir inclui incluya incluyendo anadi anadir pongas ponerlo ponelos ponelas juntalos meter mete " +
    "evolucion historia historico historica historicos historicas trayectoria comportamiento recorrido movimiento movimientos dinamica curva curvas puntos figura imagen cuadro cuadros recuadro pantalla tablero dashboard " +
    "argentina argentino argentina's argentine pais nacional nacionales oficial oficiales official publicado publicada publicados publicadas published total totales general mensual mensuales monthly anual anuales yearly trimestral quarterly " +
    "siempre solo solamente nada mas menos bien mejor claro rapido asi igual luego despues antes primero segundo ultimo ultima ultimos ultimas entonces porque mientras hasta desde durante dentro partir segun " +
    "cosa cosas tema algo alguna alguno algunas algunos otra otro otras otros nuevo nueva nuevos nuevas ambas parte partes vez veces mano lado forma manera modo tipo tipos medida cantidad monto montos numero numeros cifra cifras " +
    "estan estaba estuvo estoy tengo hay habia haber ser sera hacia tal cual van viene vienen sale salen dice dicen llama llaman hablar respecto relacion acerca vino fueron tenes tenemos somos nosotros quien quienes " +
    "vale valen valia costaba cuesta cuestan cotiza cotizan worth cost costs " +
    "want need would like could can you see view display look let make have has get got into over about time through their them his her our your new another other just only same both each every some any all more less than then next first last since until " +
    // Words of the readings, the forms and the lengths. One of them can repeat what another word says ("media móvil de
    // 20 ruedas"), and an operation that is said and not drawn is caught by `nothingLeftOut`.
    "mes meses dia dias rueda ruedas sesion sesiones semana semanas trimestre trimestres semestre ano anos day days month months week weeks quarter quarters year years session sessions enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre " +
    "termino terminos real reales constante constantes nominal nominales terms variacion variaciones cambio crecimiento growth change changes interanual media medias promedio movil moviles moving rolling average averages suavizada suavizado smoothed retornos rendimientos returns volatil " +
    "barra barras apilada apiladas apilado apilados stacked bars bar area areas tabla tablas table tables mapa calor heat map tarjeta tile card numerito dolares pesos dollars porcentaje porciento percent percentage ratio cociente relativo base sum suma resta acumulado " +
    "efecto descontando descontar sacale sacarle sacandole quitando queda aparte separado separados plus nomas comparar compare comparado comparada comparison proximo proximos proxima proximas next pasado pasada atras adelante medido medida medidos colocado colocados colocada colocadas " +
    "tan away far lejos cerca pesan pesa gana ganan ganaron dos tres cuatro cinco seis two three four five six primera segunda diferencia alrededor bcra indec central banco mundial bank world tesoro treasury ministerio economia gobierno plata " +
    "between against versus evolution history historical series chart line lines trend figure figures number numbers amount amounts data value values level levels think know tell explain happened does did done"
  ).split(" "),
);

/**
 * The words of a request that had no part in what was drawn: taken out, the reading is the same, and they are neither
 * ordinary words nor part of the name of what was drawn. A dropped word is told and never passed over: it can be the
 * one that mattered to the reader.
 */
function withUnused(context: AssistantContext, raw: string, given: Hint | null, reply: AssistantReply): AssistantReply {
  const drafts = reply.actions.flatMap((action): WidgetDraft[] => (action.type === "addWidget" ? [action.widget] : []));
  if (!reply.understood || drafts.length === 0) return reply;
  // A before and after is told with the measure it took, and a widget that holds no series is named by a whole phrase.
  if (drafts.some((draft) => draft.kind === "event" || (draft.series ?? []).length === 0)) return reply;
  const drawn = (read: AssistantReply) => JSON.stringify(read.actions);
  const signature = drawn(reply);
  // What a model read has no words of its own to point at, unless the words alone read the same.
  if (given && drawn(readCore(context, raw, null)) !== signature) return reply;
  const text = normalizeText(raw);
  const blank = findNames(text, context.index).hits.reduce((current, hit) => `${current.slice(0, hit.index)}${" ".repeat(hit.end - hit.index)}${current.slice(hit.end)}`, text);
  const metas = drafts.flatMap((draft) => (draft.series ?? []).flatMap(seriesRefIds)).flatMap((id) => context.index.get(id) ?? []);
  const named = normalizeText([...metas.flatMap((meta) => [meta.id, meta.title, meta.unit, meta.publisher, meta.formula ?? ""]), reply.text].join(" "));
  const candidates: Array<{ word: string; at: number }> = [];
  for (const match of blank.matchAll(/(?<![a-z0-9/.%])[a-z]{3,}(?![a-z0-9/%])/g)) {
    const word = match[0];
    const stem = word.length > 5 ? word.slice(0, -2) : word;
    if (carriesNothing(word) || IDLE_WORDS.has(word) || new RegExp(`(?<![a-z])${stem}`).test(named)) continue;
    candidates.push({ word, at: match.index });
  }
  if (candidates.length === 0 || candidates.length > 12) return reply;
  const without = (gone: Array<{ word: string; at: number }>) => gone.reduceRight((current, item) => `${current.slice(0, item.at)} ${current.slice(item.at + item.word.length)}`, text).replace(/\s+/g, " ").trim();
  const idle = (gone: Array<{ word: string; at: number }>): boolean => {
    const rest = without(gone);
    if (rest.length === 0) return false;
    return drawn(readCore(context, rest, null)) === signature;
  };
  const unused = idle(candidates) ? candidates : candidates.length === 1 ? [] : candidates.filter((item) => idle([item]));
  if (unused.length === 0) return reply;
  // Words said one after the other are told as one phrase.
  const phrases: string[] = [];
  let end = -2;
  for (const item of unused) {
    if (/^ ?$/.test(text.slice(end, item.at)) && phrases.length > 0) phrases[phrases.length - 1] += ` ${item.word}`;
    else phrases.push(item.word);
    end = item.at + item.word.length;
  }
  return { ...reply, text: `${reply.text}\n${T[context.locale].unusedWords([...new Set(phrases)].map((phrase) => `«${phrase}»`).join(", "))}` };
}

/** One request whose words ask for nothing the panel lacks. */
function readPlain(context: AssistantContext, raw: string, given: Hint | null = null): AssistantReply {
  return withUnused(context, raw, given, readCore(context, raw, given));
}

function readCore(context: AssistantContext, raw: string, given: Hint | null = null): AssistantReply {
  const two = twoLengths(raw);
  if (two) return withOtherLength(context, readCore(context, two.text, given), two);
  const curve = curvePair(raw);
  if (curve !== raw) return readCore(context, curve, given);
  return asFigure(raw, unknownSide(context, raw, nothingLeftOut(context, raw, readRequest(context, raw, given))));
}

/**
 * "Qué z-score a un año tiene hoy el riesgo país", "latest 3-month correlation between…": the request asks what an
 * account is worth today. Its one computed line is shown as a figure, with the line it comes from under it.
 */
function asFigure(raw: string, reply: AssistantReply): AssistantReply {
  if (!has(normalizeText(raw), "(?:tiene|marca|muestra|vale|esta|anda) hoy|hoy (?:tiene|marca|muestra|vale)|al dia de hoy|latest(?! (?:auction|data|tender|bulletin|report|news|figures))|as of today|right now")) return reply;
  const drawn = reply.actions.filter((action) => action.type === "addWidget");
  const [only] = drawn;
  if (drawn.length !== 1 || !only || only.type !== "addWidget" || only.widget.kind !== "chart") return reply;
  const [line, ...more] = only.widget.series ?? [];
  if (!line || more.length > 0 || !("expr" in line)) return reply;
  const { mark: _mark, marks: _marks, span: _span, ...rest } = only.widget;
  return { ...reply, actions: reply.actions.map((action) => (action === only ? { type: "addWidget" as const, widget: { ...rest, kind: "stat" as const } } : action)) };
}

function readRequest(context: AssistantContext, raw: string, given: Hint | null = null): AssistantReply {
  const t = T[context.locale];
  const reply: AssistantReply = { text: "", actions: [], citations: [], understood: true, suggestions: [] };

  const { index, state, today } = context;
  const known = (id: string) => index.has(id);
  // "El acumulado de la inflación núcleo, o sea la suma corrida del cambio mensual del IPC núcleo": said again in other
  // words, the second wording is the request. Read with the first, the two name the series twice and stack both readings.
  const restated = /^(.{6,}?)[,;:]? (?:o sea|es decir|vale decir|dicho de otro modo|en otras palabras|i\.e\.|that is to say|that is|in other words)[,:]? (.{6,})$/i.exec(raw.trim());
  if (restated?.[2] && findNames(normalizeText(restated[2]), index).hits.some((hit) => (hit.topic.refs ?? []).length > 0)) return assistOne(context, restated[2], given);
  // "Cuánto le gana el salario a la inflación: variación interanual del RIPTE menos la inflación interanual": what
  // comes after the colon says the account in full, and what comes before it says what the account is for.
  const glossed = /^(.{6,}?): (.{12,})$/.exec(raw.trim());
  if (glossed?.[2]) {
    const account = composed(context, glossed[2])?.read;
    if (account?.complete && account.whole && account.functions.length > 0) return assistOne(context, glossed[2], given);
  }
  // "Qué parte de las exportaciones son manufacturas de origen agropecuario": the second as a share of the first.
  const shareOf =
    /^[¿\s]*(?:que|cual es la|cuanta) (?:parte|porcion|proporcion|fraccion|porcentaje) de (.{3,}?) (?:son|es|representan?|corresponden? a|se llevan?|aportan?|explican?|viene de|vienen de) (.{3,}?)[?\s]*$/.exec(plainText(raw.trim())) ??
    /^\s*(?:what|which) (?:share|part|fraction|portion|percentage|proportion) of (.{3,}?) (?:is|are|comes from|come from|goes to|go to|is made up of) (.{3,}?)[?\s]*$/.exec(plainText(raw.trim()));
  if (shareOf?.[1] && shareOf[2]) {
    const names = (part: string) => findNames(normalizeText(part), index).hits.filter((hit) => (hit.topic.refs ?? []).length === 1).length;
    if (names(shareOf[1]) === 1 && names(shareOf[2]) === 1) return assistOne(context, `${shareOf[2]} ${context.locale === "es" ? "como porcentaje de" : "as a percentage of"} ${shareOf[1]}`, given);
  }
  let text = normalizeText(raw);
  const lines: string[] = [];

  if (has(text, "ayuda|help|que podes hacer|que sabes hacer|what can you do|como funciona")) {
    return { ...reply, text: t.help, suggestions: [...t.suggestions] };
  }

  // 1. Simulations read their own numbers, so they go first and leave the text.
  const baseYear = /(?:ano base|base year)\s+(\d{4})/.exec(text);
  if (baseYear?.[1]) {
    reply.actions.push({ type: "addWidget", widget: { kind: "simulation", simulation: { kind: "fx-rebase", baseYear: Number(baseYear[1]) } } });
    lines.push(t.simulation);
    text = text.replace(baseYear[0], " ");
  }
  const purchasesOff = has(text, "compras?|purchases") && /cero|apag|sin compras|(?<![a-z])(?:zero|off|(?:without|no) purchases)(?![a-z])/.test(text);
  if (purchasesOff) {
    const date = findDates(text, today)[0];
    if (date) {
      reply.actions.push({ type: "addWidget", widget: { kind: "simulation", simulation: { kind: "reserve-purchases-off", from: date.start } } });
      lines.push(t.simulation);
      return finish(reply, lines, context);
    }
  }
  const shock = /(-?\d+(?:[.,]\d+)?)\s*%/.exec(text);
  const shockStock = /(?:stock|pesos)\s+(?:de\s+|of\s+)?(\d+(?:\.\d+)?)/.exec(text);
  const shockFx = /(?<![a-z0-9])(?:a|en|at)\s+(\d+(?:\.\d+)?)(?![0-9%/-])/.exec(text);
  if (shock && shockStock && shockFx && has(text, "shock|salto|sube|devalu|tipo de cambio|dolar")) {
    reply.actions.push({
      type: "addWidget",
      widget: {
        kind: "simulation",
        simulation: {
          kind: "fx-shock-debt",
          pesoStock: Number(shockStock[1]),
          fx: Number(shockFx[1]),
          shockPct: Number((shock[1] ?? "0").replace(",", ".")),
        },
      },
    });
    lines.push(t.simulation);
    return finish(reply, lines, context);
  }

  // 2. Whole-panel requests.
  if (has(text, "reset|reinicia\\w*|restablec\\w*|volve al inicio|empeza de nuevo|start over|restore")) {
    reply.actions.push({ type: "replaceWidgets", widgets: presetWidgets("overview") }, { type: "clearCompare" });
    lines.push(t.preset(t.presets.overview));
    return finish(reply, lines, context);
  }
  if (
    has(text, "(?:borra|limpia|vacia|saca|quita|elimina|clear|remove|delete)\\w* (?:todo|todos|all|everything)(?: los widgets| el panel)?") ||
    has(text, "(?:vacia|limpia|clear|empty)\\w* (?:el |the )?(?:panel|tablero|dashboard)")
  ) {
    reply.actions.push({ type: "replaceWidgets", widgets: [] });
    lines.push(t.cleared);
    return finish(reply, lines, context);
  }
  // Loading a view replaces every widget, so the word has to be the noun: "dejame a la vista la tasa" asks for no view.
  // So does "agregá al tablero la inflación": the dashboard is where it goes. "Pasá al tablero de reservas" names a view.
  const viewWords = text.replace(/(?<![a-z])(?:a la|a simple|a primera|en|punto de|puntos de|con) vista(?![a-z])|in view|point of view/g, " ").replace(
    has(text, "(?:agrega|suma|anadi)(?:r|me)?|add") ? /(?<![a-z])(?:al|en el|a mi|to the|on the|in the|to my) (?:tablero|dashboard)(?![a-z])/g : /(?!)/g,
    " ",
  );
  if (has(viewWords, "vista|tablero|view|dashboard|panel de|panel del")) {
    const found: { preset: PresetId } | undefined = has(viewWords, FORECASTS_VIEW) ? { preset: "forecasts" } : PRESET_WORDS.find((entry) => entry.keys.some((key) => has(text, key)));
    if (found) {
      const debt = index.list("debt").filter((item) => index.has(item.id)).map((item) => item.id);
      reply.actions.push({ type: "replaceWidgets", widgets: presetWidgets(found.preset, debt) });
      lines.push(t.preset(t.presets[found.preset]));
      return finish(reply, lines, context);
    }
  }
  // "De dónde salen los datos" asks for the sources. "De dónde salen los pesos" asks for a route, further down.
  if (has(text, "fuentes|sources|de donde salen (?:los datos|estos datos|los numeros|las series)|where does the data")) {
    lines.push(t.sources);
    for (const source of SOURCES) lines.push(`${source.name}. ${source.license}`);
    return finish(reply, lines, context);
  }

  // 3. What kind of reading the message asks for. These change how its dates and words are taken.
  // "Cuando Macri saca el cepo" lifts a control. It does not take a widget off the panel.
  const liftsMeasure = has(text, `(?:sac[ao]\\w*|quit\\w+|elimin\\w+|remov\\w+|drop\\w*) (?:el |la |los |las |the )?(?:${CONTROLS})`);
  // Only the forms that give an order: "sacá", "quitame", "eliminar". "Se eliminara el SIRA" tells what happened.
  // "De dónde saca la plata el Tesoro" asks where money comes from. It takes nothing off the panel.
  const asksSource = has(text, "(?:de donde|donde|como|cuanto|cuanta|quien|que|de que|a quien) (?:se |le |les )?(?:saca|quita)\\w*");
  // "Sacale el oficial al CCL": one series is taken from another. "Sacale el blue al gráfico" is still an order about the panel.
  const takesFromSeries =
    has(text, "(?:sacale|sacarle|quitale|quitarle) .+ (?:a|al) .+") && !has(text, "graficos?|panel|widgets?|tablas?|tablero|charts?|dashboard") && findNames(text, index).hits.filter((hit) => hit.topic.refs).length === 2;
  // "Sacale la variación interanual a X" asks for a reading of X. Nothing is taken off the panel.
  const takesReading =
    has(text, "(?:sacale|sacarle|sacales|sacarles) (?:la |el |un |una |su |los |las )?(?:variacion|interanual|promedio|media|logaritmo|volatilidad|acumulad|retorno|rendimiento|z-?score|tendencia|desvio|diferencia)") &&
    !has(text, "graficos?|panel|widgets?|tablas?|tablero|charts?|dashboard");
  const wantsRemove =
    !liftsMeasure &&
    !asksSource &&
    !takesFromSeries &&
    !takesReading &&
    has(text, "(?:saca|quita|borra|elimina)(?:r|me|le|lo|la|los|las|melo|mela|rlo|rla|rlos|rlas|les|n|nos)?|sacale|quitale|remove|delete|drop");
  // An order to take something off is about what is on the panel: the model's answers are not used for it.
  // "La soja menos su tendencia" takes a trend off a series: it is not an account between two series, whatever the model read there.
  const minusTrend = has(text, "(?:menos|minus) (?:su |la |its |the )(?:tendencia|trend)");
  const hint = wantsRemove ? null : minusTrend && given ? { ...given, account: null, accountDoubted: null } : given;
  // A statistic named in so many words, or the one the model is firm about. It is computed over what the request resolves to.
  const statistic = statisticIn(text) ?? hint?.statistic ?? null;
  const statisticOfSeveral = statistic === "moving-correlation" || statistic === "beta" || statistic === "residual" || statistic === "regression";
  // Operations one inside another ("media móvil de 3 meses de la variación interanual de X") make a formula of their own.
  // The words that name them go before the model's reading, and the model fills in only what agrees with them.
  const spoken = ((): { layers: Layer[]; rest: string; share: boolean; first: number; source: string } => {
    if (wantsRemove) return { layers: [], rest: "", share: false, first: Number.POSITIVE_INFINITY, source: "" };
    // The commas are kept here: what comes after one is said of the whole phrase before it.
    const kept = raw.split(",").map(normalizeText).join(" , ");
    const named = findNames(kept, index).hits;
    const blank = named.reduce((current, hit) => `${current.slice(0, hit.index)}${" ".repeat(hit.end - hit.index)}${current.slice(hit.end)}`, kept);
    const first = named.length > 0 ? Math.min(...named.map((hit) => hit.index)) : Number.POSITIVE_INFINITY;
    const read = { ...layersIn(blank, first), first, source: numberWords(blank) };
    // "…, como porcentaje de las reservas" after the operations: they are said of what is divided.
    const share = SHARE_WORDS.exec(read.rest);
    // Without a comma, "media móvil de X como porcentaje de Y" smooths the share. A sum of percentages is never what is asked.
    const setApart = share != null && (read.rest.slice(0, share.index).trimEnd().endsWith(",") || read.layers.some((layer) => layer.op === "sum"));
    return { ...read, share: share != null && setApart && read.layers.length > 0 && read.layers.every((layer) => layer.at < share.index) };
  })();
  const stack = ((): Layer[] => {
    if (wantsRemove || statisticOfSeveral || statistic === "projection" || statistic === "trend") return [];
    const read = spoken;
    const overSeries = (layer: Layer) => layer.op !== "std" && layer.op !== "zscore" && layer.op !== "detrended";
    let layers = read.layers;
    const plain = layers.filter(overSeries);
    const fromModel = [...new Set(hint?.layers ?? [])];
    if (layers.length < 2 && fromModel.length > 0 && plain.every((layer) => fromModel.includes(layer.op))) {
      layers = [...fromModel.map((op): Layer => plain.find((layer) => layer.op === op) ?? { op, length: null, at: -1 }), ...layers.filter((layer) => !overSeries(layer))];
    }
    // A statistic said in other words ("qué tan volátil") goes on top of the rest.
    const said = statistic === "volatility" ? "std" : statistic === "zscore" ? "zscore" : statistic === "detrended" ? "detrended" : null;
    if (said && !layers.some((layer) => layer.op === said)) {
      layers = [...layers, { op: said, length: new RegExp(`\\d{1,3}[ -]?(?:${PERIOD_WORDS})`).exec(read.rest)?.[0] ?? null, at: -1 }];
    }
    // One operation alone is the reading that was already there, but for the ones that reading has no place for.
    const alone = layers[0];
    // A window said after what it smooths ("la brecha entre A y B, suavizada 21 ruedas") is one of those: the older reading takes a window said in front.
    // Said after a comma it is said of the whole phrase before it, whatever its words: "el cociente entre A y B, con promedio móvil de 30 ruedas".
    const afterComma = alone != null && alone.at > read.first && read.source.slice(read.first, alone.at).includes(",");
    const windowAfter = alone != null && (alone.op === "ma" || alone.op === "sum") && alone.at > read.first && (afterComma || !FORMULA_WINDOWS.some((entry) => entry.pattern.test(numberWords(text))));
    // A lag of one series had no reading either: only a cross of two took one.
    const lagAlone = alone != null && alone.op === "lag" && alone.length != null;
    // A window with its length in words ("media móvil mensual", "de un año") or with none at all ("la media móvil de X"):
    // the older reading only takes a window with a number, and dropped the operation.
    const windowInWords = alone != null && (alone.op === "ma" || alone.op === "sum") && alone.length != null && !/\d/.test(alone.length);
    const windowUnsaid = alone != null && alone.op === "ma" && alone.length == null && !FORMULA_WINDOWS.some((entry) => entry.pattern.test(numberWords(text)));
    // "Ahora con media móvil de 20 ruedas": the request names no series and is about the ones drawn before it. The older
    // reading looks for the series after the window and finds none.
    const onCarried = alone != null && read.first === Number.POSITIVE_INFINITY && (context.carried?.length ?? 0) > 0 && (alone.op === "ma" || alone.op === "sum" || alone.op === "cumsum" || alone.op === "lag");
    const hasNoPlace =
      alone != null && (onCarried ||alone.op === "log" || alone.each === true || alone.step != null || windowAfter || windowInWords || windowUnsaid || lagAlone || (read.share && (alone.op === "ma" || alone.op === "sum")));
    return layers.length >= 2 || hasNoPlace ? layers : [];
  })();
  // The arithmetic the model reads between the series. The guide builds it, further down, when the words wrote none.
  // "…sobre los depósitos, en porcentaje": the word for a percentage settles what the model read as an account or as a cross.
  const accountRead = hint?.account ?? (hint?.accountDoubted && has(text, "porcentaje|por ciento|percent\\w*|proporcion|share of|brecha|diferencia|gap|spread|difference") ? hint.accountDoubted : null);
  // A moving average the words already wrote as one of the stacked operations is not a second one for the model to add.
  const accountKind = accountRead === "average" && spoken.layers.some((layer) => layer.op === "ma" || layer.op === "sum") ? null : accountRead;
  /** An account that is one figure made of two series or more, which a sentence with one number does not answer. */
  const accountOfSeveral = accountKind != null && accountKind !== "real" && accountKind !== "dollars" && accountKind !== "average";
  // "X dividida por Y": asked what it is, the model sees two series against each other. The account says they are one line.
  const pairByModel = hint?.kind === "cross" || hint?.kind === "scatter" || hint?.kind === "correlation";
  const namesPair = has(text, "cruza\\w*|cruzad[oa]s?|cruce|cross\\w*|dispersion|scatter\\w*|nube de puntos|correlac\\w+|correlat\\w+|se mueven?");
  // The kind of reading the model is sure of. When it is null, each flag below is read from the words.
  // "Diagrama de la deuda del Tesoro": the word says it is a diagram, and the model is firm about which money route.
  const namesDiagram = hint?.flow != null && (hint.kind === "chart" || hint.kind === null) && has(text, "diagramas?|esquemas?|sankey|flujos?|rutas?|circuitos?|flow diagram|money routes?");
  // "…y poneme el dólar mayorista": read as a part of a longer message, the model leans to a number tile.
  // With no word for a figure and no firm answer, a series asked for by name is a chart.
  const leansToTile =
    hint?.kind === "stat" &&
    hint.kindSure < HINT_FLOOR.firm &&
    !has(text, `${STAT_WORDS}|ultim[oa]s?|datos?|cuant[oa]s?|cifras?|valor(?:es)?|hoy|ahora|actual(?:es|mente)?|latest|current|now|today|how much|figures?`);
  // "A cuánto sale en promedio la deuda": the words name one published figure. The model's lean to the auctions, to the
  // profile or to a cross of two series gives way to it, unless the words ask for one of those.
  const namesFigure =
    findTopics(text).some((hit) => hit.loose) &&
    (hint?.kind === "auctions" || hint?.kind === "maturities" || pairByModel) &&
    !namesPair &&
    !has(text, "licitaci\\w+|colocaci\\w+|auctions?|rollover|vencimientos?|perfil|maturit\\w+|cronograma|calendario|schedule");
  const sure = namesDiagram ? "flow" : (accountKind && pairByModel && !namesPair) || leansToTile || namesFigure ? "chart" : (hint?.kind ?? null);
  reply.read = hint ? "model" : "words";

  // Operations stacked in a way the readings below cannot write: each side of an account with operations of its own
  // ("la volatilidad de A menos la de B"), a function with no layer ("raíz cuadrada", "máximo de 12 meses", "residuo"),
  // a line over another ("X en barras con su media móvil en línea"). The words say it whole, so they go before the model.
  if (!wantsRemove && sure !== "event" && sure !== "flow" && sure !== "auctions" && sure !== "range" && sure !== "compare") {
    const deep = composed(context, raw);
    // With a word inside the account that it does not know, the account is still the one the sentence builds, and the reply names the word.
    // "…de su media de las últimas 63 ruedas (z-score)": an operation named in so many words that this reading does not
    // hold is one it lost, and the readings below get the sentence.
    const kept = deep ? new Set(deep.read.functions) : null;
    const lost = kept ? operationsSaid(composeText(raw, true), []).some((item) => !computes(kept, item.fn)) : false;
    if (deep?.read.deep && !lost && (deep.read.complete || deep.read.unread.length > 0)) return { ...composedReply(context, raw, deep), read: reply.read };
  }

  // An account over series ("(exportaciones − importaciones) / PIB", "promedio móvil de 12 meses de X") is one computed line.
  const written = wantsRemove || sure === "event" || sure === "flow" || sure === "auctions" || sure === "range" || sure === "compare" ? null : readFormula(raw, index, hint, stack.length > 0);
  // "A table of the same plus WTI": the word joins two series, it does not add them. Firm that the request holds no account,
  // the model's reading stands, unless the account is typed with signs or the words say it is a sum.
  const joinsOnly = hint?.noAccount === true && !/[()*/+^]|\s[-–]\s/.test(raw) && has(text, "mas|plus") && !has(text, "sum\\w*|total\\w*|added|adding");
  // "La recaudación en términos reales, con media móvil de 3 meses": the account reader knows the window and the series
  // and nothing of "en términos reales" or "en dólares". The window goes over what the request resolves to, further down.
  const windowOnly = written != null && "expr" in written && /^(?:ma|sum)\(\[[^\]]+\], \d+\)$/.test(written.expr);
  const converted =
    windowOnly &&
    spoken.layers.length === 1 &&
    (has(text, "en terminos reales|deflactad\\w*|ajustad\\w* por (?:la )?inflacion|in real terms|deflated|inflation.adjusted|en dolares|in dollars|in usd") || has(spoken.rest, "real(?:es)?"));
  const ops = stack.length > 0 ? stack : converted ? spoken.layers : [];
  const account = joinsOnly || converted ? null : written;
  if (account && stack.length > 0) {
    // "Acumulado de 12 meses de (exportaciones − importaciones)": the operations read the account as they would a series.
    const plan = composePlan(stack, [account], context, null, spoken.share);
    if (plan) {
      for (const widget of plan.drafts) reply.actions.push({ type: "addWidget", widget });
      lines.push(plan.line);
      return finish(reply, lines, context);
    }
  }
  if (account && statistic && !statisticOfSeveral) {
    // "La volatilidad de (exportaciones − importaciones) / PIB": the statistic reads the account as it would a series.
    const plan = statisticPlan(statistic, [account], context, text, { transform: null, span: null });
    if (plan && plan !== "two") {
      for (const widget of plan.drafts) reply.actions.push({ type: "addWidget", widget });
      lines.push(plan.line);
      return finish(reply, lines, context);
    }
  }
  if (account) {
    const asksNumber = sure === "stat" || (!sure && has(text, "cuanto (?:es|da|dan|suma|suman|queda|quedan)|how much (?:is|are)"));
    const mark: Mark = has(text, "barras?|bars?|columnas?") ? "bars" : has(text, "area") ? "area" : "line";
    // "Ratio GD29/AL29, últimos 3 meses": the account and the range it is read over. The length of a window is not a range, nor is a year in a title.
    const beside = findNames(text, index)
      .hits.reduce((current, hit) => `${current.slice(0, hit.index)}${" ".repeat(hit.end - hit.index)}${current.slice(hit.end)}`, text)
      .replace(WINDOW_SAID, (_match: string, lead: string, length: string) => " ".repeat(lead.length + length.length));
    rangeBeside(context, beside, reply, lines);
    reply.actions.push({ type: "addWidget", widget: { kind: asksNumber ? "stat" : sure === "table" || (!sure && has(text, "tabla|table")) ? "table" : "chart", series: [account], mark } });
    lines.push(t.account(refTitle(index, account)));
    const grouped = "expr" in account ? groupedReading(account.expr, raw) : null;
    if (grouped) {
      lines.push(t.otherReading(formatFormula(grouped, (id) => index.get(id)?.title ?? id)));
      reply.suggestions.push(formatFormula(grouped));
    }
    return finish(reply, lines, context);
  }
  // A lag only means something between two series, so naming one asks for a cross.
  const wantsLag = has(text, "rezagos?|desfases?|lags?|rezagad[oa]s?|lagged");
  // The words of a race say what to draw whatever the model calls it: both series on one chart.
  const race = !wantsRemove && has(text, RACE_WORDS);
  const wantsCross = race
    ? false
    : sure
      ? sure === "cross"
      : has(text, "cruza\\w*|cruzad[oa]s?|cruce|cross\\w*") || (wantsLag && !has(text, "dispersion|scatter\\w*|nube de puntos|correlac\\w+|correlat\\w+"));
  const wantsScatter = race
    ? false
    : sure
      ? sure === "scatter"
      : has(text, "dispersion|scatter\\w*|nube de puntos|grafico de puntos|un[oa] (?:contra|vs|versus) (?:el |la )?otr[oa]|against each other");
  const wantsCorrelation = race
    ? false
    : sure
    ? sure === "correlation"
    : has(text, "correlac\\w+|correlat\\w+|se mueven? (?:con|junto|juntos|juntas|igual|a la par)|moves? (?:with|together)|move (?:with|together)|co-?movimiento");
  const wantsPair = !wantsRemove && !(takesFromSeries && !namesPair) && (wantsCross || wantsScatter || wantsCorrelation);
  const markIn = (part: string): Mark | null =>
    has(part, "apilad\\w*|stack\\w*") ? "stack" : has(part, "barras?|columnas?|bars?") ? "bars" : has(part, "area") ? "area" : has(part, "lineas?|lines?") ? "line" : null;
  // The words of a long published title are a name, not a request: "colocaciones" inside
  // "Oro, divisas y colocaciones incluidos en las reservas" asks for no auction.
  const bare = matchSeriesNames(text, catalogOf(index))
    .hits.filter((hit) => hit.score >= 3)
    .reduce((current, hit) => `${current.slice(0, hit.index)}${" ".repeat(hit.end - hit.index)}${current.slice(hit.end)}`, text);
  // The message without the words that name a series: "línea de pobreza" asks for no line, and "poverty line" neither.
  const unnamed = findNames(text, index).hits.reduce((current, hit) => `${current.slice(0, hit.index)}${" ".repeat(hit.end - hit.index)}${current.slice(hit.end)}`, text);
  // "El diagrama de adónde va la plata de la deuda: refinanciación, deuda nueva e intereses" names the route diagram. The
  // refinancing and the new debt are what it shows, not a request for the auctions.
  const routeNamed = has(bare, "diagramas?|sankey|grafos?|rutas?|recorrido|flujos? de|a ?donde (?:va|van|fue|fueron)|de donde (?:sale|salen|viene|vienen)|flow ?(?:diagram|chart)s?|money (?:flows?|routes?|trail)");
  // The verb of the same noun, said of the debt: "a qué tasas se colocó", "a qué tasas viene colocando deuda el Tesoro".
  // The model reads "tasas … deuda" as the average rate of the stock; what was placed is the auctions, so the words go first.
  // Banks, the central bank and companies place things too: with one of them named, the words do not go before the model.
  const placedSaid =
    has(bare, "coloc(?:o|a|an|aron|ando|ado|ada|ados|adas)|licit(?:o|a|an|aron|ando|ado|ada|ados|adas)|placed|auctioned") &&
    has(bare, "deuda|debt|tesoro|treasury|(?:a que|que|at what|what) (?:tasas?|rates?)") &&
    !has(bare, "bancos?|banks?|bcra|banco central|central bank|empresas?|compan\\w+|corporat\\w+|privad[oa]s?|plazos? fijos?|provincias?|leliqs?|pases");
  const wantsAuctions =
    (placedSaid && !wantsRemove) ||
    (sure ? sure === "auctions" : !wantsRemove && (has(bare, "licitacion\\w*|colocacion\\w*|auctions?|placements?") || (!routeNamed && has(bare, "roll.?over|rolle\\w*|refinanci\\w*|deuda nueva|new debt"))));
  // What falls due each year is a schedule, not a series: the words that name it go before the model's reading.
  const wantsMaturities =
    !wantsRemove &&
    (sure === "maturities" ||
      has(
        bare,
        // "Cronograma de pagos de importaciones" is a measure, and the interest the debt accrues is a series of the monthly bulletin: neither is the schedule.
        "perfil(?:es)? de vencimientos?|vencimientos? (?:de |del )(?:la |los |el )?(?:deuda|tesoro|bonos|capital|intereses)|vencimientos? (?:de|del|en|para) (?:el )?(?:ano )?(?:20\\d\\d|ano que viene|proximo ano)|(?:calendario|cronograma) de vencimientos?|(?:calendario|cronograma) de pagos (?:de (?:la )?deuda|del tesoro)|servicios? de (?:la )?deuda|" +
          // What already fell due and was paid is a series of the monthly bulletin: the profile is what is still to come.
          "(?:cuanto|que|cuanta deuda) (?:se )?venc(?!i[oed])\\w+|venc(?!i[oed])\\w+ (?:en|el|este|durante) (?:el )?(?:ano )?(?:20\\d\\d|que viene|proximo)|intereses que vencen|cuantos? intereses vencen|" +
          "cronograma de amortizaciones|(?:cuanto|que) (?:hay que|le toca|toca|tiene que|debe) pagar[a-z ]{0,40} (?:cada ano|por ano|ano por ano|en 20\\d\\d)|" +
          // The schedule said in loose words: what has to be raised or paid over the years to come, and the calendar of the bonds and bills.
          "(?:cuanto|cuanta plata|cuantos (?:dolares|pesos)|que) (?:hay que|le toca|toca|tiene que|tienen que|debe|deben|va a tener que|vamos a tener que) (?:pagar|juntar|conseguir|devolver|cancelar)[a-z ]{0,60} (?:proximos anos|anos que vienen|anos siguientes|para pagar (?:la |su )?deuda)|" +
          "(?:calendario|cronograma) de pagos de (?:los |las )?(?:bonos|letras|titulos|bonares|globales)|cuando vence (?:la |el )?(?:deuda|capital)|" +
          "(?:capital|intereses)[a-z ]{0,60} (?:hay que|toca|tiene que|tienen que|debe|deben) pagar[a-z ]{0,30} (?:cada ano|por ano|ano por ano|ano a ano)|" +
          "when (?:does|do|will|is|are)[a-z' ]{0,40}(?:debt|bonds?)[a-z ]{0,20} (?:come|comes|fall|falls|coming|falling) due|when (?:does|do|will)[a-z' ]{0,40}(?:debt|bonds?) matures?|(?:payment|repayment) (?:schedule|calendar) (?:of|for) the (?:debt|bonds)|" +
          "maturity (?:profile|schedule|wall)|debt (?:maturities|service|repayment schedule)|maturities of the debt|(?:how much|what) (?:debt )?(?:falls due|matures|comes due)|interest (?:due|falling due|the debt (?:accrues|pays))",
      ));
  // A mark ("apilado", "en barras") asks for a chart of the series named, even after "de dónde viene".
  const flowWords =
    !wantsRemove &&
    !markIn(unnamed) &&
    has(
      bare,
      "rutas? del? (?:dinero|fondos)|rutas? de (?:la plata|los fondos)|rutas? de (?:la |el |los |las )?(?:base monetaria|base|reservas|deuda|gasto|recaudacion|tesoro|pesos|dolares)|recorrido de(?:l| la| los| las)? (?:dinero|plata|fondos|pesos|dolares|deuda|reservas|base monetaria)|diagramas? de flujos?|flow ?(?:diagram|chart)s?|flujos? de fondos|flujos? de (?:la |el |los |las )?(?:deuda|base monetaria|reservas|tesoro|plata|dinero)|sankey|grafos?|de que se compone (?:la |el )?(?:creacion|emision|expansion|variacion|cambio|aumento|suba|caida)|de donde (?:sale|viene|salio|vino|salen|vienen|venia|venian|proviene|provienen|provenia|provino)|a ?donde (?:va|fue|van|fueron)|en que se (?:gasta|va)|segui\\w* (?:la plata|el dinero)|que (?:movio|mueve|movieron|mueven|explica) (?:a )?(?:las reservas|la base)|como se financi\\w+ el tesoro|money (?:flows?|routes?|trail)|follow the money|where (?:does|did) the money|what (?:moved|moves|drove|drives) (?:the )?(?:reserves|monetary base)|how (?:is|was) the treasury financed|" +
        // "El diagrama de la deuda", "el flujo fiscal del Tesoro": the diagram named by the account it is of.
        "(?:diagramas?|esquemas?) (?:de|del) (?:la |el |los |las )?(?:deuda|reservas|base monetaria|base|tesoro|gasto|fisco|cuentas fiscales|plata|dinero)|(?:diagramas?|esquemas?|flujos?) (?:fiscal(?:es)?|monetarios?)|(?:debt|fiscal|reserves?|monetary base) (?:flows?|diagrams?)|" +
        // "Por dónde se mueven las reservas" asks for the routes, not for the line.
        "por donde (?:se mueven?|se movio|se movieron|pasan?|circulan?|entran?|salen?|entro|salio)(?![a-z])|" +
        CIRCUIT_WORDS,
    );
  // "Qué empuja la base, apilado" names a mark: it is a chart of the parts, not the route diagram.
  const wantsFlow = sure ? sure === "flow" && !markIn(unnamed) : flowWords;
  const namedByWords = findEvents(text, bare);
  // A measure the words name wins: a decree number is exact. Without one, the measure the model picked from the list.
  const named = sure === "event" && namedByWords.ids.length === 0 && hint?.event ? { ...namedByWords, ids: [hint.event], options: [] } : namedByWords;
  const eventPhrase = has(
    text,
    "antes y despues|before and after|alrededor de|alrededor del|en torno a|around|que paso con|what happened|como afect\\w+|como impact\\w+|como reaccion\\w+|reaccion de|reaccion del|how did|efecto de|efecto del|impacto de|impacto del|effect of|impact of",
  );
  // "Cuánto correlaciona X con Y" and "cuánto se pagó cada mes, en barras" ask for a widget, not for one value.
  const namesWidget =
    wantsPair || markIn(unnamed) != null || has(unnamed, `${STAT_WORDS}|tablas?|tables?|graficos?|graficas?|charts?|graphs?|plots?`);
  const asksFigure = !namesWidget && has(text, "cuanto|cuanta|cuantos|cuantas|a cuanto|cual es|cual fue|que valor|valor de|how much|what is the|what was the|what is|what was");
  // "¿Cuántos dólares hay de reservas hoy?" reads to the model as a number tile or as a figure in words.
  // Asked as a question, with no word for a widget, it is answered in words.
  // "Quiero ver cuánta gente…", "mostrame cuánto…": the verb asks for something on the panel, not for a sentence.
  // "Cuánto varió mes a mes la recaudación de IVA" asks how it moved, which one figure does not say: it is drawn too.
  const asksToSee =
    has(text, "quiero ver|quisiera ver|queria ver|mostra\\w*|muestra\\w*|grafica\\w*|dibuja\\w*|show me|plot|chart") ||
    has(text, "(?:cuanto|como|how much|how) (?:fue |fueron |se |did |has |have )?(?:vari\\w+|cambi\\w+|se movi\\w+|movi\\w+|evolucion\\w+|crec\\w+|cay\\w+|subi\\w+|baj\\w+|changed?|moved?|grew|grown|fell|fallen|rose|risen) (?:mes a mes|mes tras mes|ano a ano|ano tras ano|dia a dia|trimestre a trimestre|a lo largo|en el tiempo|month[ -](?:to|over|on|by)[ -]month|year[ -](?:to|over|on|by)[ -]year|over time|day[ -](?:to|by)[ -]day)");
  // "Cuánto pesan los productos primarios en las exportaciones": the figure asked for is an account, which is drawn.
  const question = !asksToSee && !accountOfSeveral && (sure ? sure === "answer" || (sure === "stat" && asksFigure && (hint?.answer ?? 0) >= HINT_FLOOR.doubt) : asksFigure);

  // 4. Dates. A comparison takes them as two points, anything else as a range.
  const versus = !wantsPair && has(text, "compar\\w*|versus|vs|contra|frente a|against");
  const dropsCompare = has(text, "(?:saca|quita|borra|elimina|sin|remove|clear|stop)\\w* (?:la |the )?compar\\w*");
  // A year inside a title ("Bonar 2030") or after "base 100 en" is not a date, and "2015-2019" is two years.
  const dated = bare
    .replace(/base (?:100 )?(?:en |igual a )?(?:19|20)\d{2}/g, (match) => " ".repeat(match.length))
    .replace(/(?<![0-9/.-])((?:19|20)\d{2})-((?:19|20)\d{2})(?![0-9/.-])/g, "$1 $2");
  const dates = findDates(dated, today);
  // A named measure, or a date after "before and after", is a point to read around, not a range.
  const wantsEvent = sure
    ? sure === "event"
    : !wantsRemove && !wantsPair && !wantsAuctions && !wantsFlow && !question && (named.ids.length > 0 || (eventPhrase && dates.length > 0));
  // The longest name wins, so "cristina kirchner" is not read as "kirchner".
  const term = TERMS.flatMap((entry) => entry.keys.map((key) => ({ key, entry })))
    .sort((a, b) => b.key.length - a.key.length)
    .find((item) => has(text, item.key))?.entry;
  // "Compará la soja con las exportaciones" sets two series side by side. "Compará 2023 con hoy" sets two dates.
  const seriesNamed = findNames(text, index).hits.filter((hit) => (hit.topic.refs ?? []).some((item) => seriesRefIds(item).every(known))).length;
  // One date after "desde" is where the range starts, not a point to compare.
  const sinceOnly = dates.length === 1 && has(text, "desde|since|a partir de");
  const comparesSeries =
    sure === "compare" || sure === "range"
      ? false
      : (versus && !dropsCompare && !wantsEvent && (dates.length === 0 || sinceOnly) && !term && seriesNamed >= 2) || (sure === "chart" && hint?.together === true);
  // "Privado vs público" with no date sets nothing on the timeline: only "compará", a date or a term asks for two points.
  const wantsCompare = sure ? sure === "compare" : versus && !comparesSeries && (dates.length > 0 || term != null || has(text, "compar\\w*"));
  const clamp = (date: string) => (date < context.extent.from ? context.extent.from : date > context.extent.to ? context.extent.to : date);
  const everything = has(text, "todo el periodo|toda la historia|toda la serie|historia completa|maximo|todo el rango|all time|full history|max|everything");
  let range: { from: string; to: string } | null = null;

  if (dropsCompare) {
    reply.actions.push({ type: "clearCompare" });
    lines.push(t.compareOff);
  }
  if (!dropsCompare && wantsCompare && !question) {
    const a = clamp(dates[0]?.end ?? (term ? term.from : state.range.from));
    const b = clamp(dates[1]?.end ?? (dates[0] ? today : term ? (term.to ?? today) : state.range.to));
    const [first, second] = a <= b ? [a, b] : [b, a];
    // A date compared with itself says nothing.
    if (first !== second) {
      reply.actions.push({ type: "setCompare", a: first, b: second });
      // Both points have to be on screen, so the range grows to hold them.
      const from = first < state.range.from ? first : state.range.from;
      const to = second > state.range.to ? second : state.range.to;
      const wider = from !== state.range.from || to !== state.range.to;
      if (wider) reply.actions.push({ type: "setRange", from, to });
      lines.push(`${t.compare(pointsInWords(context.locale, [first, second]))}${wider ? ` ${t.compareWider(from, to)}` : ""}`);
    }
  } else if (!question && !wantsEvent) {
    const relative = relativeRange(text, today);
    if (relative) range = relative;
    // "Show everything since 2023" says where it starts.
    else if (everything && dates.length === 0) range = { ...context.extent };
    else if (term) range = { from: term.from, to: term.to ?? today };
    else if (dates.length >= 2 && dates[0] && dates[1]) range = { from: dates[0].start, to: dates[1].end };
    else if (dates.length === 1 && dates[0]) {
      const only = dates[0];
      if (has(text, "desde|since|from|a partir de")) range = { from: only.start, to: today };
      else if (has(text, "hasta|until|up to")) range = { from: state.range.from, to: only.end };
      else if (only.start !== only.end) range = { from: only.start, to: only.end };
    }
    if (range) {
      const from = clamp(range.from);
      const to = clamp(range.to);
      if (from < to) {
        reply.actions.push({ type: "setRange", from, to });
        lines.push(t.range(from, to));
      }
    }
  }

  // 5. Requests that name a whole dataset instead of a series.
  if (wantsMaturities && !wantsAuctions) {
    if (state.widgets.some((widget) => widget.kind === "maturities")) lines.push(t.already(t.kinds.maturities));
    else {
      reply.actions.push({ type: "addWidget", widget: { kind: "maturities" }, index: 0 });
      lines.push(t.maturities);
    }
    // With the schedule loaded, a year the request names is read out: the workbook's own figures, not a computed one.
    const debt = context.debt;
    if (debt) {
      const totals = debtProfileTotals(debt);
      const asked = [...text.matchAll(/(?<![0-9])(20\d\d)(?![0-9])/g)].map((match) => Number(match[1]));
      const coming = has(text, "ano que viene|proximo ano|next year") ? [Number(today.slice(0, 4)) + 1] : [];
      for (const year of [...new Set([...asked, ...coming])].slice(0, 3)) {
        const entry = totals.find((item) => item.year === year && item.yearTo == null);
        if (entry) lines.push(t.maturitiesYear(year, Math.round(entry.capital), Math.round(entry.interest), debt.asOf, year === Number(debt.firstYearFrom.slice(0, 4)) ? debt.firstYearFrom : null));
        else lines.push(t.maturitiesNoYear(year, debt.asOf));
      }
    }
    return finish(reply, lines, context);
  }
  if (wantsAuctions) {
    // "All of them" starts at the first result communiqué (2017); the placements' views start at their own first day (2021).
    // Where the timeline ends once this request is read: the widget's first view depends on it.
    let shownTo = range?.to ?? state.range.to;
    let history = false;
    if (!range && has(text, "historic\\w*|todas|todos|completo|all|every|full")) {
      const from = clamp(AUCTION_RESULTS_FROM);
      const to = clamp(today);
      shownTo = to;
      history = true;
      if (from < to && (from !== state.range.from || to !== state.range.to)) {
        reply.actions.push({ type: "setRange", from, to });
        lines.push(t.range(from, to));
      }
    }
    // Each question about the placements has its reading: how much was rolled over, at which rates, whether it was new debt.
    // The request gets a widget opened on each one it names, in the order it names them.
    const at = (pattern: string) => new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`).exec(bare)?.index ?? -1;
    // The placements' implied rates start in 2021; the communiqués' cut rates in 2017. The whole history, or a range over
    // before the placements, asks for the cut rates.
    const early = history || shownTo < AUCTION_COVERAGE_FROM;
    const named = AUCTION_VIEW_WORDS.map(([view, words]) => ({ view: (early && view === "rates" ? "cuts" : view) as AuctionView, at: at(words) }))
      .filter((item) => item.at >= 0)
      .filter((item, position, all) => all.findIndex((other) => other.view === item.view) === position);
    // "Todas las licitaciones históricas" and a request that names no reading open on what was placed.
    const overview = at("(?:todas|todos|all|every)(?: [a-z]+){0,2} (?:licitacion\\w*|colocacion\\w*|auctions?|placements?)|(?:licitacion\\w*|colocacion\\w*|auctions?|placements?)(?: [a-z]+){0,2} (?:historic\\w*|complet\\w*)");
    // The placements start in 2021 and the result communiqués in 2017: a range that ends before the placements opens on the demand.
    const start = shownTo < AUCTION_COVERAGE_FROM ? ("demand" as AuctionView) : ("placed" as AuctionView);
    const asked = (named.length === 0 ? [{ view: start, at: 0 }] : overview >= 0 ? [{ view: start, at: overview }, ...named] : named).sort((a, b) => a.at - b.at);
    const open = state.widgets.filter((widget) => widget.kind === "auctions");
    const shown = (view: AuctionView) => open.some((widget) => (widget.view ?? "placed") === view);
    const missing = asked.filter((item) => !shown(item.view));
    const extras: Array<{ at: number; widget: WidgetDraft; line: string }> = [];
    if (has(text, "de donde|origen|rutas?|flujos?|grafos?|where") && !state.widgets.some((widget) => widget.kind === "sankey" && widget.flow === "debt")) {
      extras.push({ at: at("de donde|origen|rutas?|flujos?|grafos?|where"), widget: { kind: "sankey", flow: "debt" }, line: t.flow(t.flows.debt) });
    }
    // "Cuántos intereses devenga": what was paid and what was capitalized, month by month.
    const accrued = at("intereses?(?: [a-z]+){0,3} deveng\\w*|deveng\\w*(?: [a-z]+){0,2} intereses?|accru\\w+ interest|interest(?: [a-z]+){0,3} accru\\w+");
    const drawn = (items: SeriesRef[]) => state.widgets.some((widget) => items.every((item) => widget.series.some((other) => seriesRefKey(other) === seriesRefKey(item))));
    if (accrued >= 0 && ACCRUED_INTEREST.every((item) => seriesRefIds(item).every(known)) && !drawn(ACCRUED_INTEREST)) {
      extras.push({ at: accrued, widget: { kind: "chart", title: t.accruedTitle, series: ACCRUED_INTEREST, mark: "stack", transform: "level", span: 2 }, line: t.accruedNote });
    }
    const [only] = open;
    // A widget this same message added is left as it is: the next request gets its own.
    const movable = only != null && !context.fresh?.has(only.id);
    if (missing.length === 1 && open.length === 1 && only && movable && named.length === 1) {
      // One widget is open and one reading is asked for: the widget moves to it.
      reply.actions.push({ type: "updateWidget", id: only.id, patch: { view: missing[0]?.view } });
      lines.push(t.auctionsMoved(t.auctionViews[missing[0]?.view ?? "placed"]));
    } else if (missing.length === 0) lines.push(t.already(t.kinds.auctions));
    else {
      const placed = [...missing.map((item) => ({ at: item.at, widget: { kind: "auctions", ...(item.view === "placed" ? {} : { view: item.view }) } as WidgetDraft })), ...extras].sort((a, b) => a.at - b.at);
      placed.forEach((item, position) => reply.actions.push({ type: "addWidget", widget: item.widget, index: position }));
      lines.push(t.auctions);
      if (missing.length > 1) lines.push(t.auctionsOpened(missing.map((item) => t.auctionViews[item.view])));
      else if (missing[0] && missing[0].view !== "placed") lines.push(t.auctionsMoved(t.auctionViews[missing[0].view]));
    }
    if (missing.length === 0 || (missing.length === 1 && open.length === 1 && movable && named.length === 1)) {
      extras.forEach((item, position) => reply.actions.push({ type: "addWidget", widget: item.widget, index: position + 1 }));
    }
    for (const item of extras) lines.push(item.line);
    lines.push(t.auctionsGaps);
    return finish(reply, lines, context);
  }
  if (wantsFlow) {
    const flow: FlowId = hint?.flow
      ? hint.flow
      : has(text, CIRCUIT_WORDS)
      ? "circuit"
      : has(text, "reservas|reserves")
      ? "reserves"
      : has(text, "base monetaria|emision|creacion de pesos|monetary base|pesos")
        ? "monetary-base"
        : has(text, "deuda|financi\\w+|vencimientos|debt")
          ? "debt"
          : "fiscal";
    if (state.widgets.some((widget) => widget.kind === "sankey" && widget.flow === flow)) lines.push(t.already(`${t.kinds.sankey}: ${t.flows[flow]}`));
    else {
      reply.actions.push({ type: "addWidget", widget: { kind: "sankey", flow } });
      lines.push(t.flow(t.flows[flow]));
    }
    return finish(reply, lines, context);
  }

  // 6. Series named in the message. The words that named a measure are not read again as a series.
  // A request that only moves the timeline names no series, whatever its words look like.
  const { hits, choices } = sure === "range" ? { hits: [], choices: [] } : findNames(wantsEvent ? named.rest : text, index);
  // Words that fit several titles equally: say which, and let the reader pick.
  for (const choice of choices) {
    const titles = choice.ids.map((id) => index.get(id)?.title ?? id);
    lines.push(t.choose(choice.phrase, titles, choice.total - titles.length));
    reply.suggestions.push(...titles.map((title) => t.addNamed(title)));
  }
  const drawable = (topic: Topic): boolean => (topic.refs ?? []).some((item) => seriesRefIds(item).every(known));
  const unavailable = hits.filter((hit) => hit.topic.unavailable && !drawable(hit.topic));
  for (const hit of unavailable) {
    const definition = DEFINITIONS.find((item) => item.id === hit.topic.unavailable);
    if (!definition) continue;
    lines.push(t.unavailable(definition.title, definition.gap ?? ""));
    const neighbours = DEFINITIONS.filter((item) => item.group === definition.group && item.seriesId && known(item.seriesId)).slice(0, 4);
    if (neighbours.length > 0) lines.push(t.neighbours);
    for (const item of neighbours) {
      if (!item.seriesId) continue;
      const cited = cite(index, item.seriesId, dayNumber(today));
      if (!cited) continue;
      reply.citations.push(cited);
      lines.push(t.valueAt(item.title, figureShown(cited.value, cited.unit, context.locale), cited.period));
    }
    // The stock has no open series, but the panel does have debt data. Say where it is.
    if (definition.id === "debt.stock.gross") lines.push(t.debtPointers);
  }
  const presetHit = hits.find((hit) => hit.topic.preset);
  let refs: SeriesRef[] = hits.flatMap((hit) => hit.topic.refs ?? []).filter((item) => seriesRefIds(item).every(known));
  // "Cruzala con el dólar", "dividila por el CCL": the series the request before this one drew come first.
  const carried = (context.carried ?? []).filter((item) => seriesRefIds(item).every(known));
  if (carried.length > 0) {
    const sign = has(text, "dividi\\w*|divide") ? "/" : has(text, "multiplic\\w*|multiply") ? "*" : has(text, "resta\\w*|subtract") ? "-" : null;
    const [before, ...more] = carried;
    const [named, ...others] = refs;
    const account = sign && before && more.length === 0 && named && others.length === 0 ? parseFormula(`${refFormula(before)} ${sign} ${refFormula(named)}`) : null;
    if (account?.ok) refs = [{ expr: account.text }];
    else {
      const keys = new Set(carried.map(seriesRefKey));
      refs = [...carried, ...refs.filter((item) => !keys.has(seriesRefKey(item)))].slice(0, MAX_WIDGET_SERIES);
    }
  }
  const carriedAccount = carried.length > 0 && refs.length === 1 && refs[0] && "expr" in refs[0] ? refs : null;
  /**
   * The series of the request after the words that named them changed. What the request before it drew stays in front:
   * the model was asked about this request alone, so what it says of those series is no reason to drop them.
   */
  const fromHits = (): SeriesRef[] => {
    if (carriedAccount) return carriedAccount;
    const named = hits.flatMap((hit) => hit.topic.refs ?? []).filter((item) => seriesRefIds(item).every(known));
    if (carried.length === 0) return named;
    const keys = new Set(carried.map(seriesRefKey));
    return [...carried, ...named.filter((item) => !keys.has(seriesRefKey(item)))].slice(0, MAX_WIDGET_SERIES);
  };
  // Words that ask for one figure made of two series, which a list of series cannot say.
  // A stack shows the parts of a total as published: "qué parte está en dólares, apiladas" names a part and asks for no conversion.
  const stacked = has(text, "apilad\\w*|stack\\w*") || hint?.mark === "stack";
  const gapWords =
    has(text, "brecha|gap|spread|dividid[oa]|divided by|menos|minus|diferencia entre|difference between|ratio|relacion entre|cociente|suma de|sum of") ||
    (!stacked && has(text, "en dolares|in dollars|in usd|en terminos reales|in real terms|deflactad\\w*"));

  // A stack of a total and its parts counts the parts twice: "exportaciones apiladas por rubro" leaves the total out.
  if (stacked && refs.length >= 3) {
    const headOf = (title: string) => normalizeText(title).split(" ")[0];
    const total = hits.find((hit) => {
      const [only, ...others] = hit.topic.refs ?? [];
      const meta = only && others.length === 0 && "id" in only ? index.get(only.id) : undefined;
      if (!meta || !/(?<![a-z])total(?:es)?(?![a-z])/.test(normalizeText(meta.title))) return false;
      const parts = refs.filter((item) => "id" in item && item.id !== meta.id && headOf(index.get(item.id)?.title ?? "") === headOf(meta.title));
      return parts.length >= 2;
    });
    if (total) {
      hits.splice(hits.indexOf(total), 1);
      refs = fromHits();
    }
  }
  /** Series the words gave that a narrower one of the model replaced: the model's list does not bring them back. */
  const replaced = new Set<string>();

  // The words found fewer series than the model reads in the message: "más laburo en blanco" has no word
  // of "Total de trabajadores registrados". The series the model is surest of fill the gap, and no more
  // than the number it counted. Every id comes from the panel's own list.
  if (hint && sure !== "range" && sure !== "compare" && sure !== "auctions" && sure !== "flow") {
    // A series the words matched that the model is nearly sure was not asked for ("IPI manufacturero" for
    // "asalariados en industria") gives its place to one the model is very sure of. The words keep every
    // series the model does not rule out: between two close titles the listed names choose better than it does.
    // A name that stands for a calculation or for a set ("brecha", "recaudación por tributo") is left as read.
    // A name whose series the panel does not have is answered with its definition, further down.
    const lacking = (topic: Topic) => topic.unavailable != null && !(topic.refs ?? []).some((item) => seriesRefIds(item).every(known));
    const plainNames = hits.every((hit) => !hit.topic.together && !lacking(hit.topic) && !hit.topic.keys.includes("brecha"));
    if (plainNames && !gapWords) {
      // "Sueldos del Estado": the words name the wage index, and the model is surer of the series that says the same
      // and more, the wage index of the public sector. The narrower one takes the place of the one the words gave.
      for (const hit of hits) {
        const [only, ...others] = hit.topic.refs ?? [];
        const wide = only && others.length === 0 && "id" in only ? index.get(only.id) : undefined;
        if (!wide) continue;
        const taken = new Set(hits.flatMap((item) => item.topic.refs ?? []).flatMap(seriesRefIds));
        const narrower = hint.candidates.find((candidate) => {
          const meta = index.get(candidate.id);
          return meta != null && known(candidate.id) && !taken.has(candidate.id) && candidate.p >= HINT_FLOOR.narrower && candidate.p - (hint.sureness[wide.id] ?? 0) >= PAIR_PENALTY && narrowsTitle(wide, meta);
        });
        if (narrower) {
          hit.topic = { ...hit.topic, refs: [{ id: narrower.id }] };
          replaced.add(wide.id);
        }
      }
      refs = fromHits();
      const named = new Set(refs.flatMap(seriesRefIds));
      const spare = hint.candidates.filter((candidate) => candidate.p >= HINT_FLOOR.firm && known(candidate.id) && !named.has(candidate.id)).length;
      // A series the words gave is doubted when the model all but rules it out, or when the model rates it under
      // even odds and is firm about another series the words did not give. The words that carry a list on
      // ("privado y los del público") say which series it is: that one is only doubted when all but ruled out.
      const doubted = hits.filter((hit) => {
        if (hit.topic.settled) return false;
        const ids = (hit.topic.refs ?? []).flatMap(seriesRefIds);
        const floor = spare > 0 && !hit.listed ? HINT_FLOOR.series.each : HINT_FLOOR.doubt;
        return ids.length > 0 && ids.every((id) => hint.sureness[id] !== undefined && (hint.sureness[id] ?? 0) < floor);
      });
      // One doubted series leaves for each series the model is firm about. All of them leave when the firm ones
      // and the series the words keep already make up the number of series the model counted in the message.
      const counted = Math.max(wantsPair || race || statisticOfSeveral ? 2 : 1, hint.count ?? 0);
      const covered = hits.length - doubted.length + spare >= counted;
      for (const hit of doubted.slice(0, covered ? doubted.length : spare)) hits.splice(hits.indexOf(hit), 1);
      if (doubted.length > 0 && spare > 0) refs = fromHits();
    }
    const least = wantsPair || race || statisticOfSeveral ? 2 : 1;
    const need = Math.min(MAX_WIDGET_SERIES, Math.max(least, hint.count ?? 0));
    const have = new Set(refs.flatMap(seriesRefIds));
    let size = Math.max(refs.length, hits.filter((hit) => (hit.topic.refs ?? []).some((item) => seriesRefIds(item).every(known))).length);
    const open = hint.candidates.filter((candidate) => !have.has(candidate.id) && !replaced.has(candidate.id) && known(candidate.id));
    while (size < need && open.length > 0) {
      // Two series are crossed to see whether two different things move together, on the calendar of the
      // slower one. So next to a series already chosen, one of another subject that is not slower is
      // preferred to a second series of the same subject or to an annual one that leaves a handful of points.
      const chosen = wantsPair || race ? [...have].flatMap((id) => index.get(id) ?? []) : [];
      const slowest = Math.max(-1, ...chosen.map((meta) => FREQUENCY_ORDER[meta.frequency]));
      const worth = (candidate: { id: string; p: number }) => {
        const meta = index.get(candidate.id);
        if (!meta || chosen.length === 0) return candidate.p;
        return (
          candidate.p -
          (chosen.some((item) => item.group === meta.group) ? PAIR_PENALTY : 0) -
          (FREQUENCY_ORDER[meta.frequency] > slowest ? PAIR_PENALTY : 0) -
          (race && chosen.every((item) => isRate(item) !== isRate(meta)) ? PAIR_PENALTY : 0)
        );
      };
      // `open` is in the order of the list, which a tie keeps.
      const best = open.reduce((top, candidate) => (worth(candidate) > worth(top) ? candidate : top));
      open.splice(open.indexOf(best), 1);
      refs.push({ id: best.id });
      hits.push({ index: text.length, end: text.length, topic: { keys: [], refs: [{ id: best.id }] } });
      have.add(best.id);
      size += 1;
    }
    // In a race a rate or a monthly change has no common base. The level of the same subject runs in its place
    // when the model rates it about as high: "los precios" is the price index, not the month's inflation.
    if (race && plainNames && !gapWords) {
      for (const hit of hits) {
        const [only, ...others] = hit.topic.refs ?? [];
        const rate = only && others.length === 0 && "id" in only ? index.get(only.id) : undefined;
        if (!rate || !isRate(rate)) continue;
        const taken = new Set(hits.flatMap((item) => item.topic.refs ?? []).flatMap(seriesRefIds));
        const floor = Math.max(HINT_FLOOR.offer, (hint.sureness[rate.id] ?? 0) - 0.1);
        const level = catalogOf(index)
          .filter((meta) => meta.group === rate.group && !isRate(meta) && !taken.has(meta.id) && (hint.sureness[meta.id] ?? 0) >= floor)
          .sort((a, b) => (hint.sureness[b.id] ?? 0) - (hint.sureness[a.id] ?? 0))[0];
        if (level) hit.topic = { ...hit.topic, refs: [{ id: level.id }] };
      }
      refs = fromHits();
    }
  }

  // "Brecha entre el blue y el oficial" is one ratio of the two rates named, in the order named.
  const gapHit = hits.find((hit) => hit.topic.keys[0] === "brecha");
  if (gapHit) {
    const named = hits
      .filter((hit) => hit !== gapHit)
      .sort((a, b) => a.index - b.index)
      .flatMap((hit) => hit.topic.refs ?? []);
    const [first, second] = named;
    if (named.length === 2 && first && second && "id" in first && "id" in second && known(first.id) && known(second.id)) {
      refs = [{ op: "ratio", a: first.id, b: second.id }];
    }
  }

  // "X en dólares" and "X real" are combinations of X with another series.
  if (has(text, "en dolares|in dollars|in usd|medid[oa]s? en dolares") && refs.length > 0) {
    // The debt stock is already published in dollars, so "la deuda que está en dólares" is its dollar-denominated part.
    const parts: string[] = [SERIES.debtPesos, SERIES.debtPesosCer, SERIES.debtEuros, SERIES.debtYen, SERIES.debtSdr];
    const namesParts = refs.some((item) => "id" in item && parts.includes(item.id));
    if (namesParts && known(SERIES.debtDollars)) refs = refs.map((item) => ("id" in item && item.id === SERIES.debtGross ? { id: SERIES.debtDollars } : item));
    // "En dólares al blue": the exchange rate the request names converts. With none named, the wholesale rate does.
    const rates = refs.flatMap((item) => ("id" in item && isFxRate(index.get(item.id)) ? [item.id] : []));
    const converts = refs.some((item) => "id" in item && !rates.includes(item.id) && countsPesos(index.get(item.id)));
    const rate = converts && rates.length === 1 && rates[0] ? rates[0] : SERIES.wholesale;
    refs = refs
      .filter((item) => !("id" in item && (item.id === SERIES.wholesale || (converts && item.id === rate))))
      .map((item) =>
        "id" in item && countsPesos(index.get(item.id))
          ? {
              op: "ratio" as const,
              a: item.id,
              b: rate,
              label: rate === SERIES.wholesale ? `${refTitle(index, item)} en dólares al mayorista` : `${refTitle(index, item)} en dólares (${refTitle(index, { id: rate })})`,
            }
          : item,
      );
  }
  // "La base monetaria real": the adjective, outside the name of a series, asks for the same as "en términos reales".
  // "Deflactado por el IPC" names the price index as what divides. It is not one more series to draw, and it divides an
  // index as well as an amount in pesos.
  const byPrices =
    known(SERIES.cpi) &&
    has(text, "deflactad\\w* (?:por|con) (?:el |la |los )?(?:ipc|inflacion|precios|indice de precios)|ajustad\\w* por (?:el |la )?(?:ipc|inflacion)|deflated (?:by|with) (?:the )?(?:cpi|prices|inflation|price index)");
  if (byPrices) {
    const others = refs.filter((item) => !("id" in item && (item.id === SERIES.cpi || item.id === SERIES.cpiMonthly)));
    if (others.length > 0 && others.length < refs.length) refs = others;
  }
  if ((has(text, "en terminos reales|deflactad\\w*|ajustad\\w* por inflacion|in real terms|deflated|inflation.adjusted") || has(unnamed, "real(?:es)?")) && refs.length > 0) {
    // A rate is never divided by the price index: "en pesos ajustados por inflación" says which debt a rate is of.
    const rateOf = (id: string) => {
      const meta = index.get(id);
      return meta != null && isRate(meta);
    };
    // An index made of pesos is in pesos too: "el salario privado registrado en términos reales".
    const inPesos = (id: string) => {
      const meta = index.get(id);
      return meta != null && countsPesos(meta);
    };
    refs = refs.map((item) =>
      "id" in item && (inPesos(item.id) || byPrices) && !rateOf(item.id) && known(SERIES.cpi)
        ? { op: "ratio" as const, a: item.id, b: SERIES.cpi, label: `${refTitle(index, item)} / IPC` }
        : item,
    );
    // "Salario real: el índice de salarios deflactado por el IPC" names one series twice. It is drawn once.
    refs = refs.filter((item, position) => refs.findIndex((other) => seriesRefKey(other) === seriesRefKey(item)) === position);
  }
  const operator: Array<{ pattern: string; op: "ratio" | "diff" | "sum" }> = [
    { pattern: "dividid[oa] por|dividid[oa]|sobre|divided by|over|/", op: "ratio" },
    { pattern: "menos|minus|sin contar|sin incluir|sin sumar|excluyendo|net[oa]s? de(?!l? efecto)|excluding|not counting|without counting|net of(?! the effect)", op: "diff" },
    ...(joinsOnly ? [] : [{ pattern: "mas|plus", op: "sum" as const }]),
  ];
  const plain = refs.filter((item): item is { id: string } => "id" in item);
  let combined = false;
  if (!wantsPair && !wantsEvent && plain.length === 2 && refs.length === 2 && plain[0] && plain[1]) {
    const [first, second] = plain;
    const named = hits.filter((hit) => hit.topic.refs);
    // "Year over year" and "month over month" say how a series is read: that "over" divides nothing.
    const between = text.slice(named[0]?.index ?? 0, named[1]?.index ?? 0).replace(/\b(year|month|quarter|week|day)[ -]over[ -]\1\b/g, " ");
    // "diferencia entre X e Y" names the operation before the two series.
    const prefix: Array<{ pattern: string; op: "ratio" | "diff" | "sum" }> = [
      { pattern: "diferencia entre|resta de|difference between", op: "diff" },
      { pattern: "ratio entre|relacion entre|cociente entre|cociente de|ratio of|ratio between", op: "ratio" },
      { pattern: "suma de|sum of", op: "sum" },
    ];
    const found = prefix.find((entry) => has(text, entry.pattern)) ?? operator.find((entry) => has(between, entry.pattern));
    // "Restale las importaciones a las exportaciones": what is taken away is named first. "A las exportaciones restale las importaciones": second.
    const takes = takesFromSeries || has(text, "restale|restarle|restar|restando|descontale|descontarle|subtract");
    const takenFrom = takesFromSeries || has(text, "(?:restale|restarle|restar|restando|descontale|descontarle) .+ (?:a|al|de|del) .+|subtract .+ from .+");
    if (found) {
      refs = [{ op: found.op, a: first.id, b: second.id }];
      combined = true;
    } else if (takes) {
      refs = [takenFrom ? { op: "diff", a: second.id, b: first.id } : { op: "diff", a: first.id, b: second.id }];
      combined = true;
    }
  }

  // The model read an account and the words wrote none: it is built with the series the request resolved to.
  // An account typed with signs or parentheses that could not be read is not guessed from two of its terms.
  const typedAccount = /[()*/+^]|\s[-–]\s/.test(raw.replace(/\d+\/\d+(?:\/\d+)?/g, ""));
  if (accountKind && !combined && !race && !wantsPair && !wantsEvent && !typedAccount && refs.length > 0 && refs.every((item) => "id" in item)) {
    const named = refs.flatMap((item) => ("id" in item ? [item.id] : []));
    // "Cuánto pesan los productos primarios en las exportaciones totales": the words found one of the two. The model's next series is the other.
    // "…la que ajusta por CER y la que no, todo junto": of the series the model rates, the first that fits the account.
    const others = accountOfSeveral && named.length === 1 ? (hint?.candidates ?? []).filter((candidate) => candidate.p >= HINT_FLOOR.series.each && !named.includes(candidate.id) && known(candidate.id)) : [];
    const built =
      others.map((candidate) => accountFrom(accountKind, [...named, candidate.id], index, raw)).find((made) => made != null) ?? (others.length === 0 ? accountFrom(accountKind, named, index, raw) : null);
    if (built) {
      refs = built;
      combined = true;
    }
  }

  // 7. What to do with them.
  const mark = markIn(unnamed) ?? hint?.mark ?? null;
  // The word is read outside the names: "inflación interanual" is a published rate, not the year-over-year change of one.
  const transform: Transform | null = has(unnamed, "interanual\\w*|yoy|year over year|year-over-year|anualizad\\w*")
    ? "yoy"
    : // "Index" is read outside the names: the broad dollar index is a series, not a request for base 100.
      // "La deuda indexada" follows prices: it is a kind of debt, not a request for a common base.
      has(text, "base 100|indice 100|normaliz\\w*|rebased to 100|rebas\\w+ a 100") || has(unnamed, "(?<!(?:deuda|bonos?|titulos?|letras?|pesos|instrumentos?|contratos?|alquiler(?:es)?|salarios?) )indexad\\w*") || has(unnamed, "index")
      ? "index"
      : has(text, "acumulad\\w*|cumulative")
        ? "cumsum"
        : !combined && has(text, "variacion absoluta|diferencia|absolute change")
          ? "diff"
          : has(text, "variacion|variaciones|cambio porcentual|porcentual|percent change|mom|mes a mes|month[ -](?:to|over|on)[ -]month")
            ? "pct"
            : has(text, "nivel|niveles|valores originales|valores publicados|level|levels|raw")
              ? "level"
              : refs.length >= 2 && hint?.transform
                ? hint.transform
                : null;
  const span: WidgetSpan | null = has(text, "ancho completo|todo el ancho|full width|agranda\\w*|mas grande|grande|bigger|larger|wider")
    ? 4
    : has(text, "achica\\w*|mas chico|chico|pequeno|smaller|small")
      ? 1
      : has(text, "mediano|medium")
        ? 2
        : null;
  const kind: WidgetKind = sure === "stat" || sure === "table" || sure === "chart"
    ? sure
    : has(text, `${STAT_WORDS}|indicador|indicadores|dato|stat|figure`)
    ? "stat"
    : has(text, "tabla|table")
      ? "table"
      : // "¿Cuánto está el blue hoy?" is one figure, which is a tile. "Cuánto se paga por mes" is a figure for each month, which is a chart.
        question && !sure && refs.length === 1 && refs[0] && "id" in refs[0] && !has(text, OVER_TIME)
        ? "stat"
        : "chart";

  const wantsChange = has(text, "cambia\\w*|pasa\\w*|pone\\w*|converti\\w*|mostralo|change|switch|make|turn|set");
  const wantsMerge = has(
    text,
    "junta\\w*|combina\\w*|une|unir|uni|mezcla\\w*|merge|combine|mix|together|juntos|juntas|junto a|junto al|junto con|al lado de|al lado del|lado a lado|next to|alongside|side by side|mismo grafico|misma grafica|same (?:chart|graph|plot)|en (?:un|el|un solo|un mismo|el mismo) (?:grafico|panel|widget)|en (?:una|la|una sola|una misma|la misma) grafica|(?:on|in) (?:one|the same|a single) (?:chart|graph|plot)|" +
      // "Un gráfico de la soja y el Brent": one chart is asked for, of everything it names.
      "(?:un|el|a|one) (?:solo |unico |single )?(?:grafico|chart|graph|plot) (?:de|del|con|of|with)",
  ) || /^(?:grafico|chart|graph|plot) (?:de|del|con|of|with) /.test(text);
  // Only these words ask for a new widget when the series is already on screen.
  const explicitAdd = has(text, "agrega\\w*|suma\\w*|anadi\\w*|add|nuev[oa]|otr[oa]|new|another");
  // "Por qué subió la deuda" asks for what moved it, which is a chart. "Por qué" alone asks for a definition.
  const wantsWhy = sure
    ? sure === "define"
    : has(bare, "por que|porque|que es|que son|definicion\\w*|explica\\w*|como se calcula|why|what is|what are|define|explain|how is") &&
      !namesWidget &&
      !has(text, "por que (?:subio|bajo|cambio|crecio|aumento|cayo)|why (?:did )?(?:the )?debt (?:rose|rise|changed?|change|grew|grow)");

  const wantsMarkers = has(
    text,
    "(?:con|marca\\w*|mostra\\w*|suma\\w*|agrega\\w*|saca\\w*|quita\\w*|sin) (?:los |las )?(?:eventos|hitos|medidas)|eventos de politica|with (?:the )?(?:events|milestones)|policy events|(?:mark|show|add|remove|hide) (?:the )?(?:events|milestones)",
  );
  // "Sin estacionalidad" is part of a title: a seasonally adjusted series, not a request to see the season.
  const wantsHeat = sure
    ? sure === "heatmap"
    : has(text.replace(/sin estacionalidad|without seasonality/g, " "), "mapas? de calor|calendarios? de calor|heat ?maps?|heat calendars?|estacionalidad|seasonality");

  const namedKind: WidgetKind | null = has(text, "dispersion|scatter\\w*")
    ? "scatter"
    : has(text, "correlac\\w+|correlat\\w+|matriz|matrix")
      ? "correlation"
      : has(text, "antes y despues|before and after")
        ? "event"
        : has(text, "mapas? de calor|calendarios? de calor|heat ?maps?|heat calendars?")
          ? "heatmap"
          : has(text, "graficos?|charts?")
            ? "chart"
            : has(text, "(?<!dolar )tarjetas?|indicador\\w*|tiles?|cards?(?! dollar)")
              ? "stat"
              : has(text, "tablas?|tables?")
                ? "table"
                : null;
  const widgetsWith = (items: SeriesRef[]): WidgetSpec[] => {
    const keys = new Set(items.map(seriesRefKey));
    const found = state.widgets.filter((widget) => widget.series.some((item) => keys.has(seriesRefKey(item))));
    const ofKind = namedKind ? found.filter((widget) => widget.kind === namedKind) : found;
    return ofKind.length > 0 ? ofKind : found;
  };
  const allWidgets = has(text, "todo|todos|todas|all|every");

  // Two series, each with operations of its own: each is written as its own formula. A cross of them is built further down.
  const sided = wantsRemove || wantsEvent || wantsHeat || race || refs.length !== 2 ? null : sideLayers(raw, index);
  // Each side says how it is read, so nothing is added to it: a series in pesos is divided by prices only when the request says so.
  const sidedReal = has(text, "en terminos reales|deflactad\\w*|ajustad\\w* por inflacion|in real terms|deflated|inflation.adjusted");
  const sidedRefs = sided
    ? refs.map((ref) => {
        const side = sided.find((item) => seriesRefIds(ref).includes(item.id));
        const read: SeriesRef = side && !sidedReal ? { id: side.id } : ref;
        return side ? composeRef(side.layers, read, context, coarsest(seriesRefIds(read).map((id) => index.get(id)?.frequency ?? "D"))) : null;
      })
    : [];
  const [sideA, sideB] = sidedRefs;
  const eachSide = sided && sideA && sideB && seriesRefIds(sideA)[0] !== seriesRefIds(sideB)[0] ? ([sideA, sideB] as const) : null;
  if (eachSide && !wantsPair) {
    reply.actions.push({ type: "addWidget", widget: { kind: "chart", series: [...eachSide], mark: "line", ...(span ? { span } : {}) } });
    lines.push(t.statistic(eachSide.map((item) => item.label).join("; ")));
    return finish(reply, lines, context);
  }

  // Several operations, one inside another, over what the request resolved to.
  if (ops.length > 0 && !eachSide && !wantsEvent && !wantsHeat && !(wantsPair && refs.length >= 2) && !race && refs.length > 0) {
    const plan = composePlan(ops, refs, context, span, spoken.share);
    if (plan) {
      for (const widget of plan.drafts) reply.actions.push({ type: "addWidget", widget });
      lines.push(plan.line);
      return finish(reply, lines, context);
    }
  }

  // One window said in front of two series or more that are drawn side by side: it is said of each of them, as a change
  // would be. The reading that was there had no place for it and dropped it.
  const window = spoken.layers.length === 1 ? spoken.layers[0] : undefined;
  // The same goes for a window said after one account in real terms: "la base monetaria real, con promedio móvil de 3 meses".
  const several = refs.length >= 2 && refs.every((item) => "id" in item);
  const realAccount = refs.length === 1 && refs.every((item) => "op" in item && item.op === "ratio" && item.b === SERIES.cpi) && window != null && window.at > spoken.first;
  if (stack.length === 0 && window && (window.op === "ma" || window.op === "sum") && (several || realAccount) && !eachSide && !statistic && !wantsRemove && !wantsEvent && !wantsHeat && !wantsPair && !race) {
    const plan = composePlan([window], refs, context, span);
    if (plan) {
      for (const widget of plan.drafts) reply.actions.push({ type: "addWidget", widget });
      lines.push(plan.line);
      return finish(reply, lines, context);
    }
  }

  // A statistic over what the request resolved to, series or accounts. The words that name one go before the model's reading.
  if (statistic && !eachSide && !wantsRemove && !wantsEvent && !wantsHeat && refs.length > 0) {
    // The window is read outside the names: the "10 años" of a ten-year bond is not a length.
    const plan = statisticPlan(statistic, refs, context, unnamed, { transform, span });
    if (plan === "two") {
      lines.push(t.statisticNeedsTwo);
      return finish(reply, lines, context);
    }
    if (plan) {
      // "Promedio móvil de 6 meses del residuo de X contra Y": what is said in front of a residual is done to it.
      const first = plan.drafts[0];
      const residual = statistic === "residual" && plan.drafts.length === 1 && first?.kind === "chart" && first.series?.length === 1 ? first.series[0] : undefined;
      const onTop = spoken.layers.filter((layer) => layer.op === "ma" || layer.op === "sum" || layer.op === "cumsum" || layer.op === "zscore");
      const wrapped = residual && onTop.length > 0 ? composeRef(onTop, residual, context, coarsest(refs.map((ref) => refFrequency(index, ref)))) : null;
      if (wrapped && first) {
        reply.actions.push({ type: "addWidget", widget: { ...first, series: [wrapped] } });
        lines.push(t.statistic(wrapped.label));
        return finish(reply, lines, context);
      }
      for (const widget of plan.drafts) reply.actions.push({ type: "addWidget", widget });
      lines.push(plan.line);
      return finish(reply, lines, context);
    }
  }

  if (question && refs.length > 0) {
    answer(reply, lines, context, refs, dates, term);
    // A figure on a date or over a presidency is the whole answer. A figure as it stands today is also put on the
    // panel, as the widget further down: a tile for one figure, a chart for one of each month or for an account.
    // "Hoy" is a date too, and it is the one the panel shows.
    if (dates.some((hit) => hit.end !== today) || term) return finish(reply, lines, context);
  }

  if (wantsWhy && (refs.length > 0 || unavailable.length > 0)) {
    for (const item of refs) {
      for (const id of seriesRefIds(item)) {
        const definition = DEFINITIONS.find((entry) => entry.seriesId === id);
        const meta = index.get(id);
        if (!meta) continue;
        lines.push(t.definition(definition?.title ?? meta.title, definition?.formula ?? meta.formula, meta.publisher));
        const cited = cite(index, id, dayNumber(today));
        if (cited) reply.citations.push(cited);
      }
    }
    return finish(reply, lines, context);
  }

  // Peso amounts rise with prices, so a cross or a before-and-after of them is read in real terms.
  const nominal = has(text, "nominal\\w*|pesos corrientes|current pesos");
  const inRealTerms = (items: SeriesRef[]): { refs: SeriesRef[]; changed: boolean } => {
    if (nominal || !known(SERIES.cpi)) return { refs: items, changed: false };
    let changed = false;
    const next = items.map((item) => {
      const unit = "id" in item ? (index.get(item.id)?.unit ?? "") : "";
      if (!("id" in item) || !isPesoUnit(unit) || /de (?:19|20)\d{2}|constante/i.test(unit)) return item;
      changed = true;
      return { op: "ratio" as const, a: item.id, b: SERIES.cpi, label: `${refTitle(index, item)} / IPC` };
    });
    return { refs: changed ? next : items, changed };
  };
  const names = (items: SeriesRef[]) => items.map((item) => refTitle(index, item)).join(", ");

  if (wantsPair) {
    if (refs.length < 2) {
      lines.push(t.pairNeedsTwo);
      return finish(reply, lines, context);
    }
    const real = inRealTerms(refs.slice(0, MAX_WIDGET_SERIES));
    const lagMatch =
      /(?:desfase|rezago|lag|adelanto)\s+(?:de\s+|of\s+)?(-?\d{1,2})/.exec(text) ??
      /(-?\d{1,2})\s+(?:mes(?:es)?|trimestres?|periodos?|months?|quarters?|periods?)\s+(?:de\s+)?(?:desfase|rezago|lag|despues|later)/.exec(text) ??
      /(?:rezagad[oa]s?|lagged)\s+(?:en\s+|by\s+)?(\d{1,2})\s+(?:mes(?:es)?|trimestres?|periodos?|months?|quarters?|periods?)/.exec(numberWords(text));
    const lag = lagMatch?.[1] ? Math.max(-MAX_LAG, Math.min(MAX_LAG, Number(lagMatch[1]))) : 0;
    const two = real.refs.length === 2;
    // Each side with operations of its own is written as its own formula, and the pair is then read as it is.
    const sides = two ? sided : null;
    // Each side says how it is read: it is divided by prices only when the request says so.
    const written = sides
      ? (sidedReal ? real.refs : refs.slice(0, MAX_WIDGET_SERIES)).map((ref) => {
          const side = sides.find((item) => seriesRefIds(ref).includes(item.id));
          return side ? composeRef(side.layers, ref, context, coarsest(seriesRefIds(ref).map((id) => index.get(id)?.frequency ?? "D"))) : null;
        })
      : [];
    const [left, right] = written;
    if (sides && left && right && seriesRefIds(left)[0] !== seriesRefIds(right)[0]) {
      const drafts: WidgetDraft[] = [];
      const each = { series: [left, right], transform: "level" as const, ...(lag !== 0 ? { lag } : {}), ...(span ? { span } : {}) };
      if (wantsScatter || wantsCross) drafts.push({ kind: "scatter", ...each });
      if (wantsCorrelation || wantsCross) drafts.push({ kind: "correlation", ...each });
      for (const widget of drafts) reply.actions.push({ type: "addWidget", widget });
      lines.push(t.added(drafts.map((draft) => `${t.kinds[draft.kind as "scatter" | "correlation"]}: ${left.label}, ${right.label}`)));
      lines.push(t.pairRead(t.transforms.level, lag));
      if (sidedReal && real.changed) lines.push(t.deflated);
      return finish(reply, lines, context);
    }
    const shared ={ series: real.refs, ...(transform ? { transform } : {}), ...(two && lag !== 0 ? { lag } : {}), ...(span ? { span } : {}) };
    const drafts: WidgetDraft[] = [];
    if (two && (wantsScatter || wantsCross)) drafts.push({ kind: "scatter", ...shared });
    if (!two || wantsCorrelation || wantsCross) drafts.push({ kind: "correlation", ...shared });
    for (const widget of drafts) reply.actions.push({ type: "addWidget", widget });
    lines.push(t.added(drafts.map((draft) => `${t.kinds[draft.kind as "scatter" | "correlation"]}: ${names(real.refs)}`)));
    lines.push(two ? t.pairRead(t.transforms[transform ?? "yoy"], lag) : t.matrixRead(t.transforms[transform ?? "yoy"]));
    if (real.changed) lines.push(t.deflated);
    return finish(reply, lines, context);
  }

  // The words after "después de" fit more than one measure: list them instead of picking one.
  if (!sure && !wantsEvent && named.options.length > 0 && !question && !wantsRemove && dates.length === 0) {
    const options = named.options.slice(0, 6).flatMap((id) => {
      const event = eventById(id);
      return event ? [event] : [];
    });
    lines.push(t.eventChoose(options.map((event) => `${event[context.locale]} (${event.date})`)));
    const subject = refs[0] ? refTitle(index, refs[0]) : null;
    if (subject) reply.suggestions.push(...options.map((event) => t.eventAround(subject, event.date)));
    return finish(reply, lines, context);
  }

  if (wantsEvent) {
    // "En diciembre de 2015" gives a month, not a day. A measure of that month that the message names by its words gives the day.
    const dayOf = (date: DateHit): string => {
      if (date.start === date.end || date.start.slice(0, 7) !== date.end.slice(0, 7)) return date.start;
      const said = new Set(text.split(" "));
      const scored = POLICY_EVENTS.filter((event) => event.date >= date.start && event.date <= date.end)
        .map((event) => {
          const words = new Set(normalizeText(event[context.locale]).split(" ").filter((word) => word.length >= 3 && !/^\d/.test(word) && !EVENT_FILLER.has(word)));
          return { id: event.id, shared: [...words].filter((word) => said.has(word)).length };
        })
        .sort((a, b) => b.shared - a.shared);
      const [first, second] = scored;
      return first && first.shared >= 2 && (!second || second.shared < first.shared) ? first.id : date.start;
    };
    const anchors = named.ids.length > 0 ? named.ids : dates.filter((date) => date.start < today).map(dayOf).slice(0, MAX_ANCHORS);
    const label = anchors.map((anchor) => eventById(anchor)?.[context.locale] ?? anchor).join("; ");
    if (anchors.length === 0) {
      lines.push(t.eventNeedsDate);
      return finish(reply, lines, context);
    }
    if (refs.length === 0) {
      lines.push(t.eventNeedsSeries(label));
      return finish(reply, lines, context);
    }
    const real = inRealTerms(refs.slice(0, MAX_WIDGET_SERIES));
    const sized = /(\d{1,3})\s*(?:mes(?:es)?|trimestres?|periodos?|months?|quarters?|periods?)\s+(?:antes y despues|before and after|a cada lado|de ventana|each side)/.exec(text) ?? /(?:ventana|window)\s+(?:de\s+|of\s+)?(\d{1,3})/.exec(text);
    const side = sized?.[1] ? Math.max(1, Math.min(MAX_WINDOW, Number(sized[1]))) : 12;
    // A rate is read as it is published. Anything else starts at 100 on the date, so several series fit one scale.
    const rates = real.refs.every((item) => /porcentaje|proporcion|puntos|tasa|%/i.test(refUnit(index, item)));
    reply.actions.push({
      type: "addWidget",
      widget: {
        kind: "event",
        series: real.refs,
        anchors,
        window: { before: side, after: side },
        transform: transform ?? (rates ? "level" : "index"),
        ...(span ? { span } : {}),
      },
    });
    lines.push(t.eventAdded(names(real.refs), label, side, side));
    if (real.changed) lines.push(t.deflated);
    lines.push(t.eventRead);
    return finish(reply, lines, context);
  }

  // "Sacá los eventos" takes the marks off the charts. It does not remove a widget.
  if (wantsMarkers && refs.length === 0) {
    const on = !wantsRemove && !has(text, "sin|hide");
    const charts = state.widgets.filter((item) => item.kind === "chart" && (item.events === true) !== on);
    const chosen = allWidgets || charts.length <= 1 ? charts : kindTargets(text, state).filter((item) => charts.includes(item));
    const targets = chosen.length > 0 ? chosen : charts;
    for (const widget of targets) reply.actions.push({ type: "updateWidget", id: widget.id, patch: { events: on } });
    lines.push(targets.length > 0 ? t.updated(targets.length, on ? t.markersOn : t.markersOff) : t.nothingToChange);
    return finish(reply, lines, context);
  }

  if (wantsRemove && !dropsCompare) {
    const targets = refs.length > 0 ? widgetsWith(refs) : kindTargets(text, state);
    for (const widget of targets) reply.actions.push({ type: "removeWidget", id: widget.id });
    lines.push(targets.length > 0 ? t.removed(targets.length) : t.nothingToChange);
    return finish(reply, lines, context);
  }

  if (wantsHeat && refs.length > 0 && refs[0]) {
    const first = refs[0];
    reply.actions.push({ type: "addWidget", widget: { kind: "heatmap", series: [first], transform: transform ?? "level", ...(span ? { span } : {}) } });
    lines.push(t.heat(refTitle(index, first)));
    return finish(reply, lines, context);
  }

  // "Exportaciones en barras e importaciones en línea": one chart, each series with the mark named after it.
  const withSeries = hits.filter((hit) => (hit.topic.refs ?? []).some((item) => seriesRefIds(item).every(known))).sort((a, b) => a.index - b.index);
  const ownMarks = withSeries.map((hit, position) => markIn(text.slice(hit.index, withSeries[position + 1]?.index ?? text.length)));
  if (!combined && withSeries.length >= 2 && new Set(ownMarks.filter((item) => item && item !== "stack")).size >= 2) {
    const series: SeriesRef[] = [];
    const marks: Mark[] = [];
    withSeries.forEach((hit, position) => {
      for (const item of hit.topic.refs ?? []) {
        if (!seriesRefIds(item).every(known) || series.length >= MAX_WIDGET_SERIES) continue;
        series.push(item);
        const own = ownMarks[position];
        marks.push(own && own !== "stack" ? own : "line");
      }
    });
    reply.actions.push({
      type: "addWidget",
      widget: { kind: "chart", series, marks, mark: "line", transform: transform ?? "level", span: span ?? 2, ...(wantsMarkers ? { events: true } : {}) },
    });
    lines.push(t.added([names(series)]));
    if (new Set(series.map((item) => refUnit(index, item))).size > 1 && !transform) lines.push(t.panels);
    return finish(reply, lines, context);
  }

  // "Tabla con X, Y y Z para comparar" names its widget: the table branch below draws it.
  if ((wantsMerge || comparesSeries || race || mark === "stack") && refs.length >= 2 && (kind === "chart" || mark != null)) {
    // Stacked bars are a new chart of their own; a merge joins two widgets that are already there.
    const owners = mark === "stack" || comparesSeries || race ? [] : refs.map((item) => widgetsWith([item])[0]);
    const [target, source] = owners;
    if (target && source && target.id !== source.id && owners.length === 2) {
      reply.actions.push({ type: "mergeWidgets", sourceId: source.id, targetId: target.id });
      if (transform) reply.actions.push({ type: "updateWidget", id: target.id, patch: { transform } });
      lines.push(t.merged(refs.map((item) => refTitle(index, item)).join(", ")));
      return finish(reply, lines, context);
    }
    const units = new Set(refs.map((item) => refUnit(index, item)));
    // Bars stacked at base 100 would add up indexes, which means nothing: a stack keeps the published values.
    const mixed = units.size > 1 && !transform && mark !== "stack";
    reply.actions.push({
      type: "addWidget",
      widget: {
        kind: "chart",
        series: refs,
        mark: mark ?? "line",
        transform: transform ?? (mixed || (race && mark !== "stack") ? "index" : "level"),
        span: span ?? 2,
        ...(wantsMarkers ? { events: true } : {}),
      },
    });
    lines.push(t.added([refs.map((item) => refTitle(index, item)).join(", ")]));
    if (mixed) lines.push(t.together);
    else if (units.size > 1 && mark === "stack") lines.push(t.panels);
    if (comparesSeries && refs.length === 2) lines.push(t.crossHint);
    return finish(reply, lines, context);
  }

  if (wantsChange && !explicitAdd && refs.length === 0 && (mark || transform || span)) {
    const targets = allWidgets ? state.widgets.filter((item) => item.kind === "chart") : kindTargets(text, state);
    const patch = { ...(mark ? { mark } : {}), ...(transform ? { transform } : {}), ...(span ? { span } : {}) };
    for (const widget of targets) reply.actions.push({ type: "updateWidget", id: widget.id, patch });
    const what = [mark ? t.marks[mark] : "", transform ? t.transforms[transform] : "", span ? t.sizes[span] : ""].filter(Boolean).join(", ");
    lines.push(targets.length > 0 ? t.updated(targets.length, what) : t.nothingToChange);
    return finish(reply, lines, context);
  }

  if (presetHit?.topic.preset && refs.length === 0) {
    const debt = index.list("debt").filter((item) => index.has(item.id)).map((item) => item.id);
    reply.actions.push({ type: "replaceWidgets", widgets: presetWidgets(presetHit.topic.preset, debt) });
    lines.push(t.preset(t.presets[presetHit.topic.preset]));
    return finish(reply, lines, context);
  }

  if (refs.length > 0) {
    // A change request about a series that is already on screen edits that widget.
    const existing = widgetsWith(refs);
    if ((mark || transform || span || wantsMarkers) && existing.length > 0 && !explicitAdd) {
      const patch = { ...(mark ? { mark } : {}), ...(transform ? { transform } : {}), ...(span ? { span } : {}), ...(wantsMarkers ? { events: true } : {}) };
      for (const widget of existing) reply.actions.push({ type: "updateWidget", id: widget.id, patch });
      const what = [mark ? t.marks[mark] : "", transform ? t.transforms[transform] : "", span ? t.sizes[span] : "", wantsMarkers ? t.markersOn : ""]
        .filter(Boolean)
        .join(", ");
      lines.push(t.updated(existing.length, what));
      return finish(reply, lines, context);
    }
    // "Inflación desde 2020" with inflation already drawn only moves the timeline.
    const drawn = refs.every((item) => state.widgets.some((widget) => widget.kind === kind && widget.series.some((other) => seriesRefKey(other) === seriesRefKey(item))));
    if (drawn && !explicitAdd && !mark && !transform && !span && !wantsMarkers) {
      lines.push(t.already(refs.map((item) => refTitle(index, item)).join(", ")));
      return finish(reply, lines, context);
    }
    const topicTransform = hits.find((hit) => hit.topic.transform)?.topic.transform;
    // A name that stands for a set ("recaudación por tributo", "bonos") is one chart of its series, not a chart for each.
    const byName = hits
      .flatMap((hit) => {
        const drawable = (hit.topic.refs ?? []).filter((item) => seriesRefIds(item).every(known));
        return hit.topic.together ? [drawable] : drawable.map((item) => [item]);
      })
      .filter((group) => group.length > 0);
    // "En dólares" and the like rewrite the series, so the names no longer say how to group them.
    const untouched = byName.flat().map(seriesRefKey).join("|") === refs.map(seriesRefKey).join("|");
    // Several series named in one request share a chart when they can share a scale:
    // one unit ("badlar y tamar"), or a reading that gives them one ("brent y soja en base 100").
    const sameScale = new Set(refs.map((item) => refUnit(index, item))).size === 1 || transform === "index" || transform === "yoy" || transform === "pct";
    // A name that already stands for two sources of one figure ("dólares financieros") keeps a chart for each.
    const eachNamed = hits.filter((hit) => drawable(hit.topic)).every((hit) => (hit.topic.refs ?? []).length === 1);
    const oneChart = kind === "chart" && eachNamed && untouched && byName.length >= 2 && refs.length <= MAX_WIDGET_SERIES && sameScale;
    // "Comparala con el Merval": what the request before drew and what this one names share a chart.
    const withCarried = carried.length > 0 && kind === "chart" && refs.length >= 2;
    // A table has a column for each series, whatever its unit: the series of one request share it.
    const oneTable = kind === "table" && refs.length >= 2 && refs.length <= MAX_WIDGET_SERIES;
    const groups: SeriesRef[][] = oneChart || withCarried || oneTable ? [refs] : kind === "chart" && untouched ? byName : refs.map((item) => [item]);
    // Parts of one total read as a stack unless the message asks for another mark.
    const partsOf = (series: SeriesRef[]): Mark | undefined =>
      hits.find((hit) => hit.topic.mark && (hit.topic.refs ?? []).filter((item) => seriesRefIds(item).every(known)).map(seriesRefKey).join("|") === series.map(seriesRefKey).join("|"))?.topic.mark;
    const drafts: WidgetDraft[] =
      kind === "table"
        ? [{ kind: "table", series: refs, transform: transform ?? "level", span: span ?? 2 }]
        : groups.map((series) => ({
            kind,
            series,
            mark: mark ?? (transform || kind !== "chart" ? undefined : partsOf(series)) ?? "line",
            transform: transform ?? topicTransform ?? "level",
            ...(span ? { span } : series.length > 2 ? { span: 2 as const } : {}),
            ...(wantsMarkers && kind === "chart" ? { events: true } : {}),
          }));
    // The stack of paid and capitalized interest is a sum the panel makes: the widget's own title says so.
    const accruedKeys = ACCRUED_INTEREST.map(seriesRefKey).join("|");
    for (const widget of drafts) {
      if (widget.kind === "chart" && widget.mark === "stack" && (widget.series ?? []).map(seriesRefKey).join("|") === accruedKeys) widget.title = t.accruedTitle;
    }
    for (const widget of drafts) reply.actions.push({ type: "addWidget", widget });
    lines.push(t.added(drafts.map((draft) => (draft.series ?? []).map((item) => refTitle(index, item)).join(", "))));
    // Two series the same words fit and that hold the same figure: say which one was taken, and offer the other.
    const shown = new Set(drafts.flatMap((draft) => (draft.series ?? []).flatMap(seriesRefIds)));
    for (const hit of hits) {
      const [taken] = hit.topic.refs ?? [];
      const other = hit.near ? index.get(hit.near) : undefined;
      if (!other || !taken || !("id" in taken) || !shown.has(taken.id) || shown.has(other.id)) continue;
      const mine = index.get(taken.id);
      if (!mine) continue;
      lines.push(t.nearSeries(`${mine.title} (${t.published[mine.frequency]}, ${sourceName(mine.sourceId)})`, `${other.title} (${t.published[other.frequency]}, ${sourceName(other.sourceId)})`));
      reply.suggestions.push(t.addNamed(other.title));
    }
    if (hits.some((hit) => hit.topic.note === "debtChange" && drawable(hit.topic))) lines.push(t.debtChangeNote);
    if (hits.some((hit) => hit.topic.note === "accrued" && drawable(hit.topic))) lines.push(t.accruedNote);
    for (const item of refs) {
      const cited = "id" in item ? cite(index, item.id, dayNumber(today)) : null;
      if (cited) reply.citations.push(cited);
    }
    return finish(reply, lines, context);
  }

  if ((mark || transform || span) && allWidgets) {
    const targets = state.widgets.filter((item) => item.kind === "chart");
    const patch = { ...(mark ? { mark } : {}), ...(transform ? { transform } : {}), ...(span ? { span } : {}) };
    for (const widget of targets) reply.actions.push({ type: "updateWidget", id: widget.id, patch });
    const what = [mark ? t.marks[mark] : "", transform ? t.transforms[transform] : "", span ? t.sizes[span] : ""].filter(Boolean).join(", ");
    lines.push(targets.length > 0 ? t.updated(targets.length, what) : t.nothingToChange);
    return finish(reply, lines, context);
  }

  // Last resort: a message that names nothing else but reads like a series title.
  if (lines.length === 0 && reply.actions.length === 0 && unavailable.length === 0) {
    // "Su variación interanual", "promedio móvil": an operation with no series is no title, though some title has its words.
    const guess = saysOnlyOperations(text) ? [] : fuzzySeries(text, index);
    if (guess.length > 0) {
      reply.actions.push({ type: "addWidget", widget: { kind, series: guess, mark: mark ?? "line", transform: transform ?? "level" } });
      lines.push(t.added(guess.map((item) => refTitle(index, item))));
    }
  }

  return finish(reply, lines, context);
}

function kindTargets(text: string, state: DashboardState): WidgetSpec[] {
  const byKind: Array<{ pattern: string; kind: WidgetKind }> = [
    { pattern: "licitacion\\w*|colocacion\\w*|auctions?|placements?", kind: "auctions" },
    { pattern: "rutas?|sankey|grafos?|money routes?", kind: "sankey" },
    { pattern: "dispersion|scatter\\w*", kind: "scatter" },
    { pattern: "correlac\\w+|correlat\\w+|matriz|matrix", kind: "correlation" },
    { pattern: "antes y despues|before and after", kind: "event" },
    { pattern: "mapas? de calor|calendarios? de calor|heat ?maps?|heat calendars?", kind: "heatmap" },
    { pattern: "puente|cascada|bridge|waterfall", kind: "bridge" },
    { pattern: "perfil(?:es)? de vencimientos?|vencimientos|maturit\\w+", kind: "maturities" },
    { pattern: "flujos|flows", kind: "flows" },
    { pattern: "definicion\\w*|definitions?", kind: "definitions" },
    { pattern: "simulacion\\w*|simulations?", kind: "simulation" },
    { pattern: "fuentes|sources", kind: "sources" },
    { pattern: "tablas?|tables?", kind: "table" },
    { pattern: "tarjetas?|indicador\\w*|tiles?|cards?|stats?", kind: "stat" },
  ];
  for (const entry of byKind) {
    if (has(text, entry.pattern)) return state.widgets.filter((item) => item.kind === entry.kind);
  }
  if (has(text, "ultimo|ultima|last")) return state.widgets.slice(-1);
  if (has(text, "primero|primera|first")) return state.widgets.slice(0, 1);
  return [];
}

function cite(index: SeriesIndex, id: string, day: number): Citation | null {
  const meta = index.get(id);
  const found = index.at(id, day);
  if (!meta || !found) return null;
  const shown = unitShown(meta.unit);
  return {
    seriesId: id,
    title: meta.title,
    publisher: meta.publisher,
    period: isoDay(found.day),
    vintage: index.vintage,
    value: found.value * shown.scale,
    unit: shown.unit,
  };
}

function answer(
  reply: AssistantReply,
  lines: string[],
  context: AssistantContext,
  refs: SeriesRef[],
  dates: DateHit[],
  term: (typeof TERMS)[number] | undefined,
): void {
  const { index, locale, today } = context;
  const t = T[locale];
  const span =
    dates.length >= 2 && dates[0] && dates[1]
      ? { from: dates[0].end, to: dates[1].end }
      : term
        ? { from: term.from, to: term.to ?? today }
        : null;
  for (const item of refs.slice(0, 4)) {
    const column = refColumn(index, item);
    const title = refTitle(index, item);
    const unit = refUnit(index, item);
    if (!column) continue;
    if (span) {
      const a = valueAt(column, dayNumber(span.from));
      const b = valueAt(column, dayNumber(span.to));
      if (!a || !b) {
        lines.push(t.noData(title));
        continue;
      }
      const pct = a.value !== 0 ? `${formatValue((b.value / a.value - 1) * 100, locale)}%` : "";
      const shown = unitShown(unit);
      // The unit is said once. Between two percentages the difference is in points, and "%" goes on both.
      const share = shown.unit.startsWith("%");
      const delta = `${formatValue((b.value - a.value) * shown.scale, locale)}${share ? ` ${t.points}` : ""}`;
      lines.push(
        t.change(title, figureShown(a.value, unit, locale), `${formatValue(b.value * shown.scale, locale)}${share ? "%" : ""}`, isoDay(a.day), isoDay(b.day), delta, pct),
      );
    } else {
      const day = dayNumber(dates[0]?.end ?? today);
      const found = valueAt(column, day);
      // A window keeps "the last observation before" from reaching back years.
      if (!found || sliceColumn(column, day - 400, day).days.length === 0) {
        lines.push(t.noData(title));
        continue;
      }
      lines.push(t.valueAt(title, figureShown(found.value, unit, locale), isoDay(found.day)));
    }
    for (const id of seriesRefIds(item)) {
      const cited = cite(index, id, dayNumber(span?.to ?? dates[0]?.end ?? today));
      if (cited) reply.citations.push(cited);
    }
  }
}

function finish(reply: AssistantReply, lines: string[], context: AssistantContext): AssistantReply {
  if (lines.length === 0 && reply.actions.length === 0) {
    return { ...reply, understood: false, text: T[context.locale].notUnderstood, suggestions: [...T[context.locale].suggestions] };
  }
  const seen = new Set<string>();
  const citations = reply.citations.filter((item) => {
    const key = `${item.seriesId}|${item.period}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  // A reply that changes nothing still leaves a next step: draw what it cited, or one of the usual requests.
  if (reply.actions.length === 0 && reply.suggestions.length === 0) {
    const cited = [...new Set(citations.map((item) => item.title))].slice(0, 3);
    reply = { ...reply, suggestions: cited.length > 0 ? cited.map((title) => T[context.locale].addNamed(title)) : T[context.locale].suggestions.slice(0, 4) };
  }
  // A reply that shows or draws a number no public body publishes says so in its text.
  const drafts = reply.actions.flatMap((action) =>
    action.type === "addWidget" ? [action.widget] : action.type === "replaceWidgets" ? action.widgets : [],
  );
  // So does an edit that puts one on a widget that did not have it.
  const put = reply.actions.flatMap((action) => {
    if (action.type !== "updateWidget") return [];
    const had = new Set((context.state.widgets.find((widget) => widget.id === action.id)?.series ?? []).flatMap(seriesRefIds));
    return (action.patch.series ?? []).flatMap(seriesRefIds).filter((id) => !had.has(id));
  });
  const ids = new Set([...citations.map((item) => item.seriesId), ...drafts.flatMap((draft) => (draft.series ?? []).flatMap(seriesRefIds)), ...put]);
  const marked = [...ids].map((id) => context.index.get(id)).filter((meta): meta is SeriesMeta => meta != null && isUnofficialSeries(meta));
  // What a site relays and what this panel calculates from it are told apart: the second is nobody's figure but ours.
  const relayed = marked
    .filter((meta) => meta.sourceId !== PANEL_INDEX_SOURCE_ID && meta.sourceId !== MERVAL_SPLICE_SOURCE_ID && meta.sourceId !== BOND_YIELD_SOURCE_ID)
    .map((meta) => meta.title);
  const calculated = marked.filter((meta) => meta.sourceId === PANEL_INDEX_SOURCE_ID).map((meta) => meta.title);
  const yields = marked.filter((meta) => meta.sourceId === BOND_YIELD_SOURCE_ID).map((meta) => meta.title);
  const spliced = marked.some((meta) => meta.sourceId === MERVAL_SPLICE_SOURCE_ID);
  // A series whose terms keep it private says so too: it is on this screen and must not leave it.
  const kept = [...ids].map((id) => context.index.get(id)).filter((meta): meta is SeriesMeta => meta != null && isRestrictedSeries(meta));
  const text = [
    ...lines,
    ...(relayed.length > 0 ? [T[context.locale].unofficial(relayed.join(", "))] : []),
    ...(calculated.length > 0 ? [T[context.locale].calculated(calculated.join(", "))] : []),
    ...(yields.length > 0 ? [T[context.locale].bondYield(yields.join(", "))] : []),
    ...(spliced ?[T[context.locale].spliced] : []),
    ...(kept.length > 0 ? [T[context.locale].restricted(kept.map((meta) => meta.title).join(", "))] : []),
  ];
  return { ...reply, citations, text: text.join("\n") };
}

export { PRESET_IDS, normalizeText, refTitle, refUnit, widgetTitle };
