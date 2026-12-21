import { DEFINITIONS, MERVAL_SPLICE_SOURCE_ID, PANEL_INDEX_SOURCE_ID, SOURCES, isRestrictedSeries, isUnofficialSeries } from "./catalog.js";
import {
  MAX_ANCHORS,
  MAX_LAG,
  MAX_PROJECTION,
  MAX_REGRESSORS,
  MAX_WIDGET_SERIES,
  MAX_WIDGETS,
  MAX_WINDOW,
  PRESET_IDS,
  SERIES,
  applyActions,
  presetWidgets,
  seriesRefIds,
  seriesRefKey,
  type DashboardAction,
  type DashboardState,
  type AuctionView,
  type FlowId,
  type Mark,
  type PresetId,
  type SeriesRef,
  type Transform,
  type WidgetDraft,
  type WidgetKind,
  type WidgetSpan,
  type WidgetSpec,
} from "./dashboard.js";
import { coarsest } from "./analysis.js";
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
import { combineColumns, combineLag, sliceColumn, valueAt, type Column } from "./transform.js";
import { MAX_GUIDE_CHARS, type Citation, type Frequency, type SeriesMeta } from "./types.js";
import { EconomyInputError, addDays } from "./validate.js";

/**
 * The panel's chat. It reads a message, answers in text and returns the
 * actions that change the panel. It is a fixed vocabulary matched in code: no
 * language model runs, so a message cannot make it do anything the action
 * list does not allow. What it does not recognise, it says so.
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
    keys: ["reservas internacionales", "reservas brutas", "reservas del bcra", "reservas del banco central", "reservas", "international reserves", "central bank reserves", "bcra reserves", "reserves"],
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
  { keys: ["brecha"], refs: [{ op: "ratio", a: SERIES.retail, b: SERIES.wholesale, label: "Minorista / mayorista" }] },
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
  { keys: ["indice de precios al consumidor", "indice de precios", "nivel de precios", "ipc nivel general", "ipc general", "nivel general", "ipc", "price index", "headline cpi", "cpi"], refs: [ref(SERIES.cpi)] },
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
    keys: ["resultado financiero", "superavit financiero", "deficit financiero", "resultado fiscal", "superavit fiscal", "deficit fiscal", "financiero", "superavit", "deficit", "fiscal balance", "fiscal"],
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
  { keys: ["saldo comercial", "balanza comercial", "trade balance"], refs: [{ op: "diff", a: SERIES.exports, b: SERIES.imports, label: "Saldo comercial" }] },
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
  { preset: "social", keys: ["social", "empleo", "pobreza", "salarios", "labour", "labor"] },
  { preset: "debt", keys: ["deuda", "bonos", "debt", "bonds"] },
  { preset: "markets", keys: ["mercados", "mercado", "acciones", "materias primas", "commodities", "markets", "market"] },
  { preset: "analysis", keys: ["cruces", "analisis", "correlaciones", "analysis", "correlations"] },
];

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
  // "Media móvil de 3 meses de la inflación": the months are the window's. Left in, "meses" and "inflación" are two words of
  // the title "Inflación esperada a 12 meses". The length is blanked for the titles only, and the positions stay as they were.
  let titled = text.replace(WINDOW_SAID, (match: string, lead: string, length: string) => `${lead}${" ".repeat(length.length)}${match.slice(lead.length + length.length)}`);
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
  for (const match of text.matchAll(/(?<![a-z0-9])(?:los )?precios(?! (?:de|del|al|a|mayoristas?|minoristas?|internacionales|implicitos?|relativos?)(?![a-z]))(?![a-z0-9])/g)) {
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

const T = {
  es: {
    empty: "Escribí qué querés ver.",
    range: (from: string, to: string) => `Puse la línea temporal entre ${from} y ${to}.`,
    compare: (a: string, b: string) => `Marqué ${a} (A) y ${b} (B) para comparar. Cada widget muestra el dato publicado en cada fecha, o el último anterior.`,
    compareOff: "Saqué la comparación.",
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
      "Agregué las licitaciones y colocaciones del Tesoro. Tiene siete vistas: monto colocado por mes y por instrumento, demanda de cada licitación (ofertado contra adjudicado), tasas estimadas, tasas de corte con la curva de cada licitación, rollover mensual (lo que el Tesoro tomó contra lo que amortizó, y los intereses netos), canjes y conversiones entre instrumentos, y la tabla de cada colocación con si fue emisión nueva o reapertura.",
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
    valueAt: (title: string, value: string, unit: string, period: string) => `${title}: ${value} ${unit} al ${period}.`,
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
    notUnderstood: "No entendí ese pedido. No uso un modelo de lenguaje: reconozco un vocabulario fijo. Probá con alguno de estos.",
    wordsOnly: "No uso un modelo de lenguaje: reconozco un vocabulario fijo.",
    withModel: "Un modelo de decisión lee el pedido y elige entre lo que el panel ya tiene: no escribe texto ni números.",
    nearSeries: (taken: string, other: string) => `Hay dos series con ese dato. Tomé ${taken}. La otra es ${other}: si querías esa, pedila por su nombre.`,
    published: { D: "diaria", M: "mensual", Q: "trimestral", S: "semestral", A: "anual" } as Record<Frequency, string>,
    partMissed: (parts: string[]) => `No entendí ${parts.length === 1 ? "esta parte" : "estas partes"} del pedido: ${parts.map((part) => `«${part}»`).join(", ")}. Lo demás quedó hecho.`,
    notUnderstoodRead: "No encontré en ese pedido algo que pueda hacer con el panel. Muevo la línea temporal, armo widgets con las series publicadas y leo sus valores. Probá con alguno de estos.",
    notUnderstoodOffer: "No estoy seguro de qué pedís, así que no cambié nada. Puede que busques alguna de estas series.",
    help: "Puedo cambiar el rango de fechas, comparar dos fechas, agregar, combinar, cambiar o sacar widgets, cargar una vista, y decir el valor de una serie con su fuente. También cruzar dos series (dispersión y correlación, con desfase), mostrar una serie antes y después de un hecho como la apertura del cepo, dibujar barras y líneas en un mismo gráfico, marcar los eventos de política, abrir las licitaciones del Tesoro y los grafos de rutas del dinero. Hago cuentas entre series y sobre ellas: volatilidad, z-score, correlación móvil, beta, desvío respecto de la tendencia, regresión con varias variables y la tendencia del rango extendida unos períodos, que no es un pronóstico. Si escribís una fórmula con la notación del panel, por ejemplo ma([ad.dolar.blue], 30) / [bcra.monetarias.5] - 1, la dibujo tal cual, sin interpretarla: así se puede armar cualquier cuenta con las 22 funciones. No uso un modelo de lenguaje: reconozco un vocabulario fijo.",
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
      markets: "Mercados", analysis: "Cruces",
    } as Record<PresetId, string>,
    suggestions: [
      "Cruzá empleo registrado con actividad económica",
      "¿Qué pasó con la recaudación cuando se abrió el cepo?",
      "Mostrame todas las licitaciones del Tesoro",
      "Rutas del dinero fiscal",
      "Exportaciones en barras e importaciones en línea",
      "Regresión de la inflación contra la base monetaria y el dólar oficial",
      "Volatilidad del dólar CCL en 30 ruedas",
      "¿Por qué subió la deuda?",
      "Compará diciembre 2023 con hoy",
      "¿Cuánto valía el dólar el 13/12/2023?",
    ],
  },
  en: {
    empty: "Type what you want to see.",
    range: (from: string, to: string) => `The timeline now runs from ${from} to ${to}.`,
    compare: (a: string, b: string) => `Marked ${a} (A) and ${b} (B) to compare. Each widget shows the value published on each date, or the last one before it.`,
    compareOff: "Comparison removed.",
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
      "Added the Treasury's auctions and placements. It has seven views: amount placed by month and instrument, demand at each auction (bid against awarded), estimated rates, cut-off rates with the curve of each auction, monthly rollover (what the Treasury borrowed against what it repaid, and net interest), swaps and conversions between instruments, and the table of every placement with whether it was a new issue or a reopening.",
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
    valueAt: (title: string, value: string, unit: string, period: string) => `${title}: ${value} ${unit} on ${period}.`,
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
    notUnderstood: "That request was not recognised. No language model runs here: the guide matches a fixed vocabulary. Try one of these.",
    wordsOnly: "No language model runs here: it matches a fixed vocabulary.",
    withModel: "A decision model reads the request and picks among what the panel already has: it writes no text and no numbers.",
    nearSeries: (taken: string, other: string) => `Two series hold that figure. I took ${taken}. The other one is ${other}: if you meant that one, ask for it by name.`,
    published: { D: "daily", M: "monthly", Q: "quarterly", S: "half-yearly", A: "yearly" } as Record<Frequency, string>,
    partMissed: (parts: string[]) => `${parts.length === 1 ? "This part" : "These parts"} of the request could not be read: ${parts.map((part) => `"${part}"`).join(", ")}. The rest is done.`,
    notUnderstoodRead: "Nothing in that request is something the guide can do with the panel. It moves the timeline, builds widgets from the published series and reads their values. Try one of these.",
    notUnderstoodOffer: "It is not clear what that asks for, so nothing was changed. You may be looking for one of these series.",
    help: "The guide can change the date range, compare two dates, add, combine, change or remove widgets, load a view, and state the value of a series with its source. It can also cross two series (scatter and correlation, with a lag), show a series before and after an event such as the lifting of exchange controls, draw bars and lines in one chart, mark policy events, and open the Treasury auctions and the money-route graphs. It computes accounts between series and over them: volatility, z-score, moving correlation, beta, deviation from trend, regression on several variables, and the trend of the range extended a few periods, which is not a forecast. A formula typed in the panel's notation, such as ma([ad.dolar.blue], 30) / [bcra.monetarias.5] - 1, is drawn as written, with nothing interpreted: any account the 22 functions can express can be built that way. No language model runs here: it matches a fixed vocabulary.",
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
      markets: "Markets", analysis: "Crosses",
    } as Record<PresetId, string>,
    suggestions: [
      "Cross registered employment with economic activity",
      "What happened to tax revenue when the exchange controls were lifted?",
      "Show all the Treasury auctions",
      "Fiscal money routes",
      "Exports as bars and imports as a line",
      "Regression of inflation on the monetary base and the official dollar",
      "Volatility of the CCL dollar over 30 sessions",
      "Why did the debt rise?",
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
  "(?:agrega|anadi|anade|mostra|muestra|pone|saca|quita|borra|elimina|compara|carga|junta|combina|mezcla|cambia|arma|vacia|limpia|reinicia|converti|cruza|calcula|grafica|dibuja|marca|deflacta|dividi|correlaciona|abri|segui|trae|deci|decime|proyecta|extrapola|regresa|explica)(?:me|le|lo|la|los|las)?|restal[eoa]s?|multiplical[oa]s?|fijate|fijense" +
  "|add|show|put|remove|delete|drop|compare|load|merge|combine|change|switch|clear|reset|cross|plot|chart|graph|display|compute|calculate|draw|mark|open|follow|tell me|give me|project|extrapolate|regress|correlate";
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
  for (const match of text.matchAll(STEP_START)) {
    const at = match.index ?? 0;
    const end = at + match[0].length;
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
    const breaks = (position: number) => (candidates[position] as StepCandidate).byWords || (cuts?.[position] ?? 0) >= STEP_FLOOR || listed.has(position);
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
    if (!candidate.byWords && !((cuts?.[position] ?? 0) >= STEP_FLOOR) && !listed.has(position)) return;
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
  for (const action of reply.actions) {
    if (adds(action)) {
      wanted += 1;
      if (state.widgets.length >= MAX_WIDGETS) continue;
    }
    state = applyActions(state, [action], known);
    actions.push(action);
  }
  const kept = actions.filter(adds).length;
  if (kept === wanted) return reply;
  const left = wanted - kept;
  const notice =
    context.locale === "es"
      ? `El panel tiene ${have} widgets y entran ${MAX_WIDGETS}, así que ${kept === 0 ? "no agregué ninguno" : `no agregué ${left} de los ${wanted}`}: lo que sigue es lo que habría agregado. Quitá alguno del panel y volvé a pedirlo.`
      : `The panel has ${have} widgets and holds ${MAX_WIDGETS}, so ${kept === 0 ? "I did not add any" : `I did not add ${left} of the ${wanted}`}: what follows is what I would have added. Remove one from the panel and ask again.`;
  return { ...reply, actions, text: `${notice}\n\n${reply.text}` };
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
  const direct = writtenReply(context, raw);
  if (direct) return direct;
  const reading = decision && !Array.isArray(decision) && "steps" in decision ? decision : null;
  const given = reading ? reading.answers : (decision as DecisionAnswers | Array<DecisionAnswers | null> | null | undefined);
  // The page says where the message splits when it asked the model. Otherwise the words do.
  const parts = [...(reading && reading.steps.length > 0 ? reading.steps : messageSteps(raw, null, context.index, (part) => drawsAlone(context, part)))];
  const perPart = Array.isArray(given) ? given : null;
  const whole = Array.isArray(given) ? (given.length === 1 ? (given[0] ?? null) : null) : (given ?? null);
  const shapes = reading?.shapes ?? null;
  const wholeShape = shapes && shapes.length === 1 ? (shapes[0] ?? null) : null;
  // What the message before drew counts only while it is on the panel: undone or removed, there is nothing to point back at.
  const onPanel = new Set(context.state.widgets.flatMap((widget) => widget.series.map(seriesRefKey)));
  const previous = (context.previous ?? []).filter((item) => onPanel.has(seriesRefKey(item))).slice(0, 2);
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
      const step: AssistantContext = { ...context, state, ...(fresh.size > 0 ? { fresh } : {}), ...(pointsBack ? { carried: fromBefore ? previous : both } : {}) };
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
      state = applyActions(state, one.actions, known);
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
  const statistic = shape?.statistic ? top(shape.statistic, HINT_FLOOR.statistic)?.key : undefined;
  let kind = top(decision.kind, HINT_FLOOR.kind)?.key ?? null;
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
  ["projection", "proyect\\w+|proyeccion\\w*|extrapol\\w+|pronostic\\w+|forecast\\w*|hacia donde va|a donde va|adonde va|donde (?:va a )?termin\\w+|si sigue (?:asi|a este ritmo|igual)|extende\\w* la tendencia|extend\\w* the trend|where is .{1,60} headed|project(?:s|ed|ing|ion|ions)?"],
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

/** The reply that draws a request read by `composed`: one chart of its lines, or its two series set against each other. */
function composedReply(context: AssistantContext, raw: string, deep: { read: Composition; refs: SeriesRef[] }): AssistantReply {
  const { index, locale, today, state } = context;
  const t = T[locale];
  const text = normalizeText(raw);
  const reply: AssistantReply = { text: "", actions: [], citations: [], understood: true, suggestions: [] };
  const lines: string[] = [];
  const series: SeriesRef[] = deep.read.series.map((item) => (item.name != null ? (deep.refs[item.name] as SeriesRef) : { expr: item.expr, label: item.label }));
  // What the request says besides the account: a range of dates.
  const rest = deep.read.rest;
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
  if (range) {
    const clamp = (date: string) => (date < context.extent.from ? context.extent.from : date > context.extent.to ? context.extent.to : date);
    const from = clamp(range.from);
    const to = clamp(range.to);
    if (from < to && (from !== state.range.from || to !== state.range.to)) {
      reply.actions.push({ type: "setRange", from, to });
      lines.push(t.range(from, to));
    }
  }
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

function assistOne(context: AssistantContext, raw: string, given: Hint | null = null): AssistantReply {
  const two = twoLengths(raw);
  if (two) return withOtherLength(context, assistOne(context, two.text, given), two);
  const curve = curvePair(raw);
  if (curve !== raw) return assistOne(context, curve, given);
  return asFigure(raw, nothingLeftOut(context, raw, readRequest(context, raw, given)));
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
  const purchasesOff = has(text, "compras?") && /cero|apag|sin compras|zero|off/.test(text);
  if (purchasesOff) {
    const date = findDates(text, today)[0];
    if (date) {
      reply.actions.push({ type: "addWidget", widget: { kind: "simulation", simulation: { kind: "reserve-purchases-off", from: date.start } } });
      lines.push(t.simulation);
      return finish(reply, lines, context);
    }
  }
  const shock = /(-?\d+(?:[.,]\d+)?)\s*%/.exec(text);
  const shockStock = /(?:stock|pesos)\s+(?:de\s+)?(\d+(?:\.\d+)?)/.exec(text);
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
  const viewWords = text.replace(/(?<![a-z])(?:a la|a simple|a primera|en|punto de|puntos de|con) vista(?![a-z])|in view|point of view/g, " ");
  if (has(viewWords, "vista|tablero|view|dashboard|panel de|panel del")) {
    const found = PRESET_WORDS.find((entry) => entry.keys.some((key) => has(text, key)));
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
      if (from !== state.range.from || to !== state.range.to) reply.actions.push({ type: "setRange", from, to });
      lines.push(t.compare(first, second));
    }
  } else if (!question && !wantsEvent) {
    const relative = relativeRange(text, today);
    if (relative) range = relative;
    else if (everything) range = { ...context.extent };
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
      lines.push(t.valueAt(item.title, formatValue(cited.value, context.locale), cited.unit, cited.period));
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
  return {
    seriesId: id,
    title: meta.title,
    publisher: meta.publisher,
    period: isoDay(found.day),
    vintage: index.vintage,
    value: found.value,
    unit: meta.unit,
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
      lines.push(
        t.change(title, `${formatValue(a.value, locale)} ${unit}`, formatValue(b.value, locale), isoDay(a.day), isoDay(b.day), formatValue(b.value - a.value, locale), pct),
      );
    } else {
      const day = dayNumber(dates[0]?.end ?? today);
      const found = valueAt(column, day);
      // A window keeps "the last observation before" from reaching back years.
      if (!found || sliceColumn(column, day - 400, day).days.length === 0) {
        lines.push(t.noData(title));
        continue;
      }
      lines.push(t.valueAt(title, formatValue(found.value, locale), unit, isoDay(found.day)));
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
  const ids = new Set([...citations.map((item) => item.seriesId), ...drafts.flatMap((draft) => (draft.series ?? []).flatMap(seriesRefIds))]);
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
