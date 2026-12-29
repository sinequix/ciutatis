import { BOND_YIELD_SOURCE_ID } from "./bonds.js";
import { debtRowKey } from "./debt-bulletin.js";
import { DEBT_QUARTERLY_SHEETS, debtQuarterlyKey, type DebtQuarterlyMeasure } from "./debt-quarterly.js";
import { PANEL_MIN_STOCKS } from "./markets.js";
import type { DefinitionRecord, SeriesMeta } from "./types.js";

const BCRA_TERMS = "https://api.bcra.gob.ar/estadisticas/v4.0/Monetarias";
const BCRA_LICENSE = "BCRA public statistics. Cite the BCRA. The JSON has no license field.";
const SSPM = "Subsecretaría de Programación Macroeconómica";
const SSPM_LICENSE = "Creative Commons Attribution 4.0";
const SERIES_API = "https://apis.datos.gob.ar/series/api/";
/** The one source that relays quotes no public body publishes. */
export const UNOFFICIAL_SOURCE_ID = "argentinadatos";

function bcra(
  id: number,
  title: string,
  unit: string,
  group: SeriesMeta["group"],
  formula: string,
  frequency: SeriesMeta["frequency"] = "D",
): SeriesMeta {
  return {
    id: `bcra.monetarias.${id}`,
    sourceId: "bcra-monetarias",
    sourceKey: String(id),
    title,
    unit,
    frequency,
    formula,
    methodology: "Published stock or flow from BCRA estadísticas v4. Not a reconstructed net figure.",
    group,
    role: "published",
    license: BCRA_LICENSE,
    publisher: "Banco Central de la República Argentina",
    termsUrl: BCRA_TERMS,
    datasetUrl: `${BCRA_TERMS}/${id}`,
  };
}

function sspm(
  sourceKey: string,
  title: string,
  unit: string,
  frequency: SeriesMeta["frequency"],
  group: SeriesMeta["group"],
  /** The body that produces the number, when it is not SSPM itself. */
  origin?: string,
): SeriesMeta {
  return {
    id: `sspm.${sourceKey}`,
    sourceId: "datosgobar-series",
    sourceKey,
    title,
    unit,
    frequency,
    formula: `Published series ${sourceKey} on the Series de Tiempo API.`,
    methodology: origin
      ? `Produced by ${origin} and redistributed by SSPM through datos.gob.ar. Value as published.`
      : "Value as published by SSPM through datos.gob.ar. Nominal pesos are not inflation-adjusted.",
    group,
    role: "published",
    license: SSPM_LICENSE,
    publisher: origin ? `${origin}, vía SSPM` : SSPM,
    termsUrl: "https://datosgobar.github.io/series-tiempo-ar-api/",
    datasetUrl: `${SERIES_API}series/?ids=${sourceKey}&metadata=full`,
  };
}

const INDEC = "INDEC";
const HACIENDA = "Secretaría de Hacienda";

/** `title` is the indicator's name as the World Bank publishes it in Spanish (`api.worldbank.org/v2/es/indicator/<code>`). */
function worldBank(code: string, title: string, unit: string, group: SeriesMeta["group"]): SeriesMeta {
  return {
    id: `wb.${code}.ARG`,
    sourceId: "world-bank",
    sourceKey: code,
    title,
    unit,
    frequency: "A",
    formula: `World Bank indicator ${code} for ARG.`,
    methodology: "Annual value as published. Null World Bank observations are skipped.",
    group,
    role: "published",
    license: "CC BY 4.0",
    publisher: "World Bank",
    termsUrl: "https://data.worldbank.org/summary-terms-of-use",
    datasetUrl: `https://api.worldbank.org/v2/country/ARG/indicator/${code}?format=json`,
  };
}

const ARGENTINADATOS = "https://argentinadatos.com";
/** The citation the ArgentinaDatos data-use page (read 2026-12-18) asks for. The origin keeps its own terms. */
const ARGENTINADATOS_LICENSE = `Cite ArgentinaDatos ${ARGENTINADATOS}. It does not relicense what it relays.`;

/** A quote relayed by a private site. No public body publishes it, and the catalog says so in the publisher. */
function relayed(
  key: string,
  path: string,
  title: string,
  unit: string,
  formula: string,
  /** The origin the ArgentinaDatos reference page names for this endpoint. */
  origin: string,
  docs: string,
): SeriesMeta {
  return {
    id: `ad.${key}`,
    sourceId: UNOFFICIAL_SOURCE_ID,
    sourceKey: path,
    title,
    unit,
    frequency: "D",
    formula,
    methodology: `Relayed by ArgentinaDatos, which names ${origin} as its source. Not published by a public body. Value as relayed.`,
    group: "fx",
    role: "published",
    license: `${ARGENTINADATOS_LICENSE} Origin named by the API: ${origin}, with no licence stated.`,
    publisher: `ArgentinaDatos, origen ${origin} (no oficial)`,
    termsUrl: `${ARGENTINADATOS}/docs/uso.html`,
    datasetUrl: `${ARGENTINADATOS}/docs/operations/${docs}.html`,
  };
}

const DOLLAR_DOCS = "get-cotizaciones-dolares-casa";

const TRABAJO = "Secretaría de Trabajo, Empleo y Seguridad Social (SIPA)";
const BCRA_NAME = "Banco Central de la República Argentina";

/** A second relay of market quotes. It does not say where its prices come from or under which licence. */
export const MARKET_RELAY_SOURCE_ID = "data912";
const DATA912 = "https://data912.com";

/** A closing price relayed by data912. No exchange publishes it as open data. */
function quoted(path: string, ticker: string, title: string, kind: string, unit: "ARS" | "USD" = "ARS"): SeriesMeta {
  return {
    id: `d912.${ticker.toLowerCase()}`,
    sourceId: MARKET_RELAY_SOURCE_ID,
    sourceKey: path,
    title,
    unit,
    frequency: "D",
    formula: `${kind} ${ticker}: closing price of each session, field c of ${DATA912}/historical/${path}.`,
    methodology: "Relayed by data912, which does not name its origin. Not published as open data by BYMA or any public body. Value as relayed, without adjusting for splits or coupons.",
    group: "markets",
    role: "published",
    license: "data912 states no licence and does not name the origin of its prices. The exchange that produces them keeps its own terms.",
    publisher: "data912, origen no declarado (no oficial)",
    termsUrl: DATA912,
    datasetUrl: `${DATA912}/historical/${path}`,
  };
}

export const TREASURY_SOURCE_ID = "us-treasury-yield-curve";
export const NYFED_SOURCE_ID = "nyfed-reference-rates";
export const FED_H10_SOURCE_ID = "fed-h10";
export const ECB_SOURCE_ID = "ecb-euro-reference";
export const BCB_SOURCE_ID = "bcb-sgs";
/** The index of the leader panel that this project calculates from the data912 closes. No public body publishes it. */
export const PANEL_INDEX_SOURCE_ID = "calc-panel-lider";
/** Column of the Treasury file that holds each par yield, by series id. */
export const TREASURY_COLUMNS: Record<string, string> = { "ust.2y": "2 Yr", "ust.10y": "10 Yr" };
/** The series id of the broad dollar index inside the H.10 download. */
export const FED_H10_COLUMN = "JRXWTFB_N.B";
/**
 * The FRED series that carries the same H.10 column. The Board's own data download
 * answered with no such column on 2026-12-28, and its download pages are being retired.
 */
export const FED_H10_FRED_ID = "DTWEXBGS";
export const PANEL_INDEX_ID = "calc.panel-lider";

const TREASURY_PAGE = "https://home.treasury.gov/policy-issues/financing-the-government/interest-rate-statistics";
const TREASURY_TERMS = "https://home.treasury.gov/subfooter/site-policies-and-notices";
// The Treasury pages checked on 2026-12-19 state no licence and no attribution rule. A US federal work is not under copyright in the US.
const TREASURY_LICENSE = "The Treasury page states no licence. Data of the US Treasury is a US government work. Cite the US Department of the Treasury, Daily Treasury Par Yield Curve Rates.";

function treasury(id: string, column: string, title: string): SeriesMeta {
  return {
    id,
    sourceId: TREASURY_SOURCE_ID,
    sourceKey: column,
    title,
    unit: "% anual",
    frequency: "D",
    formula: `Column "${column}" of the Daily Treasury Par Yield Curve Rates file, one CSV per calendar year.`,
    methodology: "Par yield read from the Treasury yield curve, which the Treasury fits to the closing bid prices of the most recently auctioned securities. Days without a value stay empty.",
    group: "markets",
    role: "published",
    license: TREASURY_LICENSE,
    publisher: "US Department of the Treasury",
    termsUrl: TREASURY_TERMS,
    datasetUrl: TREASURY_PAGE,
  };
}

const NYFED_TERMS = "https://www.newyorkfed.org/privacy/termsofuse";
// The Terms of Use allow republication with these notices shown. The panel shows this text next to the source, so the notices are written out and not described.
const NYFED_LICENSE =
  "The reference rate data is subject to the Terms of Use posted at newyorkfed.org. The New York Fed is not responsible for the publication of these rates by this site, does not sanction or endorse any particular republication, and has no liability for their use. SOFR is calculated with data from DTCC Solutions LLC, an affiliate of The Depository Trust & Clearing Corporation, which has no liability for it.";

function nyfed(kind: "unsecured/effr" | "secured/sofr", name: "EFFR" | "SOFR", title: string, note: string): SeriesMeta {
  return {
    id: `nyfed.${name.toLowerCase()}`,
    sourceId: NYFED_SOURCE_ID,
    sourceKey: kind,
    title,
    unit: "% anual",
    frequency: "D",
    formula: `Field percentRate of the ${name} on the New York Fed Markets API (${kind}), by effectiveDate.`,
    methodology: `${note} Published by the New York Fed. A rate may be revised after it is first published.`,
    group: "markets",
    role: "published",
    license: NYFED_LICENSE,
    publisher: "Federal Reserve Bank of New York",
    termsUrl: NYFED_TERMS,
    datasetUrl: `https://markets.newyorkfed.org/api/rates/${kind}/last/1.json`,
  };
}

const FED_H10_PAGE = "https://www.federalreserve.gov/releases/h10/";

const BCB_TERMS = "https://dadosabertos.bcb.gov.br/pages/perguntas-frequentes";
// The catalog of the open-data portal lists series 1 and 432 under this licence. It does not list the IPCA (433), which IBGE produces, so that one is not carried.
const BCB_LICENSE = "Open Database License (ODbL), as the BCB open-data catalog lists this series. Cite the Banco Central do Brasil, Sistema Gerenciador de Séries Temporais.";

function bcb(id: number, key: string, title: string, unit: string, frequency: SeriesMeta["frequency"], what: string): SeriesMeta {
  return {
    id: `bcb.${key}`,
    sourceId: BCB_SOURCE_ID,
    sourceKey: String(id),
    title,
    unit,
    frequency,
    formula: `BCB SGS series ${id}: ${what}`,
    methodology: "Value as published by the BCB in its time-series system. Rows dated after the day of the read are dropped.",
    group: "markets",
    role: "published",
    license: BCB_LICENSE,
    publisher: "Banco Central do Brasil",
    termsUrl: BCB_TERMS,
    datasetUrl: `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${id}/dados?formato=json`,
  };
}

export const COMMODITY_SOURCE_ID = "world-bank-commodities";
const COMMODITY_PAGE = "https://www.worldbank.org/en/research/commodity-markets";

/** A monthly price from the World Bank commodity file. `column` is the name the sheet gives the column. */
function commodity(key: string, column: string, title: string, unit: string): SeriesMeta {
  return {
    id: `wbc.${key}`,
    sourceId: COMMODITY_SOURCE_ID,
    sourceKey: column,
    title,
    unit,
    frequency: "M",
    formula: `Column "${column}" of the sheet Monthly Prices in the World Bank commodity price file. Monthly average, nominal US dollars.`,
    methodology: "World Bank Commodity Price Data (The Pink Sheet). Nominal dollars, not adjusted for US inflation. The World Bank compiles some of these prices from third parties it names in the file.",
    group: "markets",
    role: "published",
    license: "CC BY 4.0. Cite World Bank Commodity Price Data (The Pink Sheet).",
    publisher: "World Bank",
    termsUrl: "https://datacatalog.worldbank.org/public-licenses#cc-by",
    datasetUrl: COMMODITY_PAGE,
  };
}

export const WORLD_BANK_GEM_SOURCE_ID = "world-bank-gem";
const WORLD_BANK_GEM_PAGE = "https://datacatalog.worldbank.org/search/dataset/0037798/global-economic-monitor";

/** A monthly indicator of the World Bank's Global Economic Monitor, database 15 of its API. */
function monitor(code: string, title: string, unit: string, formula: string, methodology: string): SeriesMeta {
  return {
    id: `wbgem.${code}.ARG`,
    sourceId: WORLD_BANK_GEM_SOURCE_ID,
    sourceKey: code,
    title,
    unit,
    frequency: "M",
    formula,
    methodology,
    group: "markets",
    role: "published",
    license: "CC BY 4.0. Cite World Bank, Global Economic Monitor.",
    publisher: "World Bank",
    termsUrl: WORLD_BANK_GEM_PAGE,
    datasetUrl: `https://api.worldbank.org/v2/country/ARG/indicator/${code}?source=15&format=json&date=1992M01:2030M12&per_page=1000`,
  };
}

export const DEBT_BULLETIN_SOURCE_ID = "finanzas-boletin-deuda";
const DEBT_BULLETIN_PAGE = "https://www.argentina.gob.ar/economia/finanzas/datos-mensuales-de-la-deuda";

const DEBT_METHODOLOGY =
  "Secretaría de Finanzas, Ministerio de Economía, monthly public-debt bulletin (gross debt of the central administration). Millions of US dollars. Debt in pesos and other currencies is converted at the exchange rate of the last business day of each month, so the dollar stock moves with the exchange rate and not only with new borrowing. The latest months are preliminary and are revised in later editions.";
const DEBT_PAYMENTS_METHODOLOGY =
  "Secretaría de Finanzas, Ministerio de Economía, monthly public-debt bulletin, sheet A.5. Millions of US dollars. Unlike the stock sheets, payments in pesos are converted at the exchange rate of the payment date, not the month-end rate. The latest months are preliminary and are revised in later editions.";

/**
 * A monthly series read from one row of the debt bulletin. `path` is the row
 * address inside `sheet`: parent labels, then the label of the row itself.
 */
function debt(
  key: string,
  sheet: string,
  path: string[],
  title: string,
  what: string,
  methodology: string = DEBT_METHODOLOGY,
): SeriesMeta {
  return {
    id: `sfin.debt.${key}`,
    sourceId: DEBT_BULLETIN_SOURCE_ID,
    sourceKey: debtRowKey(sheet, path),
    title,
    unit: "millones de USD",
    frequency: "M",
    formula: `Row "${path[path.length - 1]!.trim()}" of sheet ${sheet} of the monthly debt bulletin: ${what}`,
    methodology,
    group: "debt",
    role: "published",
    license: "Creative Commons Attribution 4.0 International. Cite Secretaría de Finanzas, Ministerio de Economía.",
    publisher: "Secretaría de Finanzas, Ministerio de Economía",
    termsUrl: DEBT_BULLETIN_PAGE,
    datasetUrl: DEBT_BULLETIN_PAGE,
  };
}

export const DEBT_QUARTERLY_SOURCE_ID = "finanzas-deuda-trimestral";
export const DEBT_QUARTERLY_PAGE = "https://www.argentina.gob.ar/economia/finanzas/datos-trimestrales-de-la-deuda";

const DEBT_QUARTERLY_METHODOLOGY =
  "Secretaría de Finanzas, Ministerio de Economía, quarterly public-debt workbook (deuda_publica_DD-MM-YYYY.xlsx), debt of the central administration. One value per workbook, dated the first day of the quarter the workbook closes. Amounts in pesos and other currencies are converted at the exchange rate of the closing day. Each quarter keeps the value of its own workbook: later workbooks do not revise it here.";

/**
 * A quarterly series read from the debt workbook the Secretaría de Finanzas
 * publishes every quarter. `measure` names the figure and, through
 * `DEBT_QUARTERLY_SHEETS`, the sheet it is read from.
 */
function debtQuarterly(
  key: string,
  measure: DebtQuarterlyMeasure,
  title: string,
  unit: string,
  what: string,
  methodology: string = DEBT_QUARTERLY_METHODOLOGY,
): SeriesMeta {
  const sheet = DEBT_QUARTERLY_SHEETS[measure];
  return {
    id: `sfin.debtq.${key}`,
    sourceId: DEBT_QUARTERLY_SOURCE_ID,
    sourceKey: debtQuarterlyKey(measure),
    title,
    unit,
    frequency: "Q",
    formula: `Sheet ${sheet} of the quarterly debt workbook: ${what}`,
    methodology: `${methodology} Read from sheet ${sheet}.`,
    group: "debt",
    role: "published",
    license: "Creative Commons Attribution 4.0 International. Cite Secretaría de Finanzas, Ministerio de Economía.",
    publisher: "Secretaría de Finanzas, Ministerio de Economía",
    termsUrl: DEBT_QUARTERLY_PAGE,
    datasetUrl: DEBT_QUARTERLY_PAGE,
  };
}

const DEBT_RATE_METHODOLOGY =
  "Secretaría de Finanzas, Ministerio de Economía, quarterly public-debt workbook. Weighted average rate of the performing debt, percent a year, one value per workbook, dated the first day of the quarter the workbook closes. The rate of debt adjusted by CER is the rate over the adjustment, not a nominal rate, and the total averages nominal peso rates, rates over CER and foreign-currency rates together, so it is not comparable with a market yield. The published peso rate moves sharply between some workbooks (4.3 % in June 2024, 46.8 % in September 2024); it is shown as published.";
const DEBT_PROFILE_METHODOLOGY =
  "Secretaría de Finanzas, Ministerio de Economía, quarterly public-debt workbook. Capital or interest of the performing debt that falls due in the twelve months after the closing day of the workbook, in millions of US dollars at the exchange rate of that day. It is the schedule of the debt outstanding that day: it counts no debt issued later, and it includes debt held by public-sector agencies. Dated the first day of the quarter the workbook closes.";
const DEBT_RESIDENCE_METHODOLOGY =
  "Secretaría de Finanzas, Ministerio de Economía, quarterly public-debt workbook. Gross debt of the central administration, excluding debt eligible for and not tendered in the exchanges, split by the residence of the holder as the Secretaría estimates it. Millions of US dollars (the sheet prints billions). The whole history is read from the latest workbook, which reprints every period; the years before 1998 have one value, for December, dated the fourth quarter.";

const LONG_TERM = "MEDIANO Y LARGO PLAZO";
const SHORT_TERM = "CORTO PLAZO";
const VALUATION = "d) Ajustes de valuación y saldo al inicio - Excluyendo la deuda no presentada al canje";
const BY_RATE = "COMPOSICIÓN POR TASA";
const PAID_BY_CREDITOR = "TOTAL PAGADO POR TIPO DE ACREEDOR E INSTRUMENTO";

/** The lines of the monthly revenue and spending report the fiscal flow graph reads. Titles as Hacienda publishes them. */
const IMIG_LINES: Array<[string, string]> = [
  ["2_IVA_NETO_RROS_0_T_19_67", "Ingresos tributarios. IVA neto de reintegros"],
  ["2_APORTES_COIAL_0_T_39_29", "Ingresos tributarios. Aportes y contribuciones a la seguridad social"],
  ["2_GANANCIASIAS_0_T_9_51", "Ingresos tributarios. Ganancias"],
  ["2_DEBITOS_CRTOS_0_T_16_22", "Ingresos tributarios. Débitos y créditos"],
  ["2_DERECHOS_EION_0_T_20_42", "Ingresos tributarios. Derechos de exportación"],
  ["2_DERECHOS_IION_0_T_20_60", "Ingresos tributarios. Derechos de importación"],
  ["2_COMBUSTIBLLES_0_T_12_97", "Ingresos tributarios. Combustibles"],
  ["2_IMPUESTOS_NOS_0_T_18_87", "Ingresos tributarios. Impuestos internos"],
  ["2_BIENES_PERLES_0_T_17_26", "Ingresos tributarios. Bienes personales"],
  ["2_RESTO_TRIBIOS_0_T_17_0", "Ingresos tributarios. Resto"],
  ["2_FGS_COBRADERO_0_T_53_90", "Rentas de la propiedad. FGS cobradas al sector privado y público financiero"],
  ["2_RESTO_RENTDAD_0_T_22_24", "Rentas de la propiedad. Resto"],
  ["2_INGRESOS_NIOS_0_T_23_2", "Otros ingresos corrientes. Ingresos no tributarios"],
  ["2_TRANSFERENTES_0_T_25_22", "Otros ingresos corrientes. Transferencias corrientes"],
  ["2_RESTO_INGRTES_0_T_25_96", "Otros ingresos corrientes. Resto"],
  ["2_INGRESOS_CTAL_0_T_16_75", "Ingresos de capital"],
  ["2_JUBILACIONVAS_0_T_36_18", "Prestaciones sociales. Jubilaciones y pensiones contributivas"],
  ["2_ASIGNACIONIJO_0_T_26_67", "Prestaciones sociales. Asignaciones familiares y por hijo"],
  ["2_PENSIONES_VAS_0_T_26_164", "Prestaciones sociales. Pensiones no contributivas"],
  ["2_PRESTACIONSJP_0_T_19_86", "Prestaciones sociales. Prestaciones del INSSJP"],
  ["2_OTROS_PROGMAS_0_T_15_11", "Prestaciones sociales. Otros programas"],
  ["2_ENERGIAGIA_0_T_7_56", "Subsidios económicos. Energía"],
  ["2_TRANSPORTERTE_0_T_10_32", "Subsidios económicos. Transporte"],
  ["2_OTRAS_FUNCNES_0_T_15_25", "Subsidios económicos. Otras funciones"],
  ["2_SALARIOSIOS_0_T_8_22", "Gastos de funcionamiento. Salarios"],
  ["2_OTROS_GASTNTO_0_T_27_55", "Gastos de funcionamiento. Otros"],
  ["2_TRANSFERENIAL_0_T_53_66", "Transferencias corrientes a provincias. Seguridad social"],
  ["2_TRANSFERENIAL_0_T_54_58", "Transferencias corrientes a provincias. Desarrollo social"],
  ["2_TRANSFERENION_0_T_46_94", "Transferencias corrientes a provincias. Educación"],
  ["2_TRANSFERENLUD_0_T_42_88", "Transferencias corrientes a provincias. Salud"],
  ["2_TRANSFERENRAS_0_T_42_55", "Transferencias corrientes a provincias. Otras"],
  ["2_OTROS_CORRDES_0_T_45_79", "Otros gastos corrientes. Transferencias a universidades"],
  ["2_OTROS_CORRCAS_0_T_52_16", "Otros gastos corrientes. Déficit operativo de empresas públicas"],
  ["2_OTROS_CORRSTO_0_T_22_78", "Otros gastos corrientes. Resto"],
  ["2_CAPITAL_ENION_0_T_22_35", "Gastos de capital. Energía. Nación"],
  ["3_CAPITAL_TRION_0_M_25_82", "Gastos de capital. Transporte. Nación"],
  ["3_CAPITAL_EDION_0_M_24_92", "Gastos de capital. Educación. Nación"],
  ["3_CAPITAL_VIION_0_M_23_52", "Gastos de capital. Vivienda. Nación"],
  ["3_CAPITAL_AGION_0_M_41_40", "Gastos de capital. Agua potable y alcantarillado. Nación"],
  ["3_CAPITAL_OTION_0_M_20_10", "Gastos de capital. Otros. Nación"],
  ["3_CAPITAL_ENIAS_0_M_40_18", "Gastos de capital. Energía. Transferencias a provincias"],
  ["3_CAPITAL_TRIAS_0_M_43_35", "Gastos de capital. Transporte. Transferencias a provincias"],
  ["3_CAPITAL_EDIAS_0_M_42_42", "Gastos de capital. Educación. Transferencias a provincias"],
  ["3_CAPITAL_VIIAS_0_M_41_41", "Gastos de capital. Vivienda. Transferencias a provincias"],
  ["3_CAPITAL_AGIAS_0_M_59_12", "Gastos de capital. Agua potable y alcantarillado. Transferencias a provincias"],
  ["3_CAPITAL_OTIAS_0_M_38_72", "Gastos de capital. Otros. Transferencias a provincias"],
  ["3_FONDO_FEDERIO_0_M_23_90", "Gastos de capital. Fondo Federal Solidario"],
];

export const PUBLISHED_SERIES: SeriesMeta[] = [
  bcra(1, "Reservas internacionales", "millones de USD", "reserves", "BCRA variable 1, international reserves, stock, millions of USD."),
  bcra(74, "Reservas internacionales (excluidas asignaciones DEG 2009)", "millones de USD", "reserves", "BCRA variable 74, as named by the BCRA."),
  bcra(75, "Oro, divisas, colocaciones a plazo y otros activos de reserva", "millones de USD", "reserves", "BCRA variable 75, as named by the BCRA."),
  bcra(76, "Divisas, pase pasivo en dólares con el exterior", "millones de USD", "reserves", "BCRA variable 76, as named by the BCRA."),
  bcra(78, "Variación de reservas por compra de divisas", "millones de USD", "reserves", "BCRA variable 78, daily flow, millions of USD."),
  bcra(79, "Variación de reservas por operaciones con organismos", "millones de USD", "reserves", "BCRA variable 79, daily flow, millions of USD."),
  bcra(80, "Variación de reservas por otras operaciones del sector público", "millones de USD", "reserves", "BCRA variable 80, daily flow, millions of USD."),
  bcra(81, "Variación de reservas por efectivo mínimo", "millones de USD", "reserves", "BCRA variable 81, daily flow, millions of USD."),
  bcra(82, "Variación de reservas por otras operaciones", "millones de USD", "reserves", "BCRA variable 82, daily flow, millions of USD."),
  bcra(83, "Asignaciones de DEG de 2009", "millones de USD", "reserves", "BCRA variable 83, as named by the BCRA."),
  bcra(158, "LEBAC, LEDIV y BOPREAL", "millones de USD", "reserves", "BCRA variable 158. The BCRA publishes these three names as one series."),
  bcra(1245, "Oro, divisas y colocaciones incluidos en las reservas", "millones de USD", "reserves", "BCRA variable 1245, as named by the BCRA."),
  bcra(4, "Tipo de cambio minorista (promedio vendedor)", "ARS por USD", "fx", "BCRA variable 4, retail seller average."),
  bcra(5, "Tipo de cambio mayorista de referencia", "ARS por USD", "fx", "BCRA variable 5, wholesale reference."),
  bcra(15, "Base monetaria", "millones de ARS", "reserves", "BCRA variable 15, monetary base, millions of ARS."),
  {
    id: "bcra.cambiarias.USD",
    sourceId: "bcra-cambiarias",
    sourceKey: "USD",
    title: "Cotización de referencia USD",
    unit: "ARS por USD",
    frequency: "D",
    formula: "tipoCotizacion of USD on estadisticascambiarias v1.",
    methodology: "BCRA reference quotation. A zero quotation is stored when the BCRA publishes zero.",
    group: "fx",
    role: "published",
    license: BCRA_LICENSE,
    publisher: "Banco Central de la República Argentina",
    termsUrl: "https://api.bcra.gob.ar/estadisticascambiarias/v1.0/Cotizaciones",
    datasetUrl: "https://api.bcra.gob.ar/estadisticascambiarias/v1.0/Cotizaciones/USD",
  },
  sspm("174.1_RRVAS_IDOS_0_0_36", "Reservas internacionales BCRA, saldos", "millones de USD", "M", "reserves"),
  sspm("452.3_RESULTADO_RIO_0_M_18_54", "IMIG. Resultado primario", "millones de pesos", "M", "fiscal"),
  sspm("452.3_RESULTADO_ERO_0_M_20_25", "IMIG. Resultado financiero", "millones de pesos", "M", "fiscal"),
  sspm("452.3_INTERESES_TOS_0_M_15_62", "IMIG. Intereses netos", "millones de pesos", "M", "fiscal"),
  sspm("116.4_TCRZE_2015_D_36_4", "Índice de tipo de cambio real multilateral", "índice 17-dic-2015=100", "D", "fx"),
  sspm("143.3_NO_PR_2004_A_31", "EMAE desestacionalizado, base 2004", "índice 2004=100", "M", "activity"),
  {
    id: "imf.NGDP_RPCH.ARG",
    sourceId: "imf-datamapper",
    sourceKey: "NGDP_RPCH",
    title: "Crecimiento del PIB real",
    unit: "porcentaje",
    frequency: "A",
    formula: "IMF DataMapper indicator NGDP_RPCH, country key ARG.",
    methodology: "The API returns every country. The connector keeps ARG only. Later years in the same payload are WEO projections, kept with their period and not treated as observed GDP.",
    group: "activity",
    role: "published",
    license: "IMF DataMapper. Cite the IMF.",
    publisher: "International Monetary Fund",
    termsUrl: "https://www.imf.org/en/About/copyright-and-usage",
    datasetUrl: "https://www.imf.org/external/datamapper/api/v1/NGDP_RPCH/ARG",
  },
  {
    id: "wb.NY.GDP.MKTP.KD.ZG.ARG",
    sourceId: "world-bank",
    sourceKey: "NY.GDP.MKTP.KD.ZG",
    title: "Crecimiento del PIB (% anual)",
    unit: "porcentaje",
    frequency: "A",
    formula: "World Bank indicator NY.GDP.MKTP.KD.ZG for ARG.",
    methodology: "Null World Bank observations are skipped.",
    group: "activity",
    role: "published",
    license: "CC BY 4.0",
    publisher: "World Bank",
    termsUrl: "https://data.worldbank.org/summary-terms-of-use",
    datasetUrl: "https://api.worldbank.org/v2/country/ARG/indicator/NY.GDP.MKTP.KD.ZG?format=json",
  },

  // Phase 2. Every id below was read from its source on 2026-12-18: the BCRA
  // v4 catalog page, `metadata=full` on the Series de Tiempo API, or the World
  // Bank indicator endpoint. Titles are the published ones.

  // Prices (BCRA principales variables, INDEC through SSPM).
  bcra(27, "Inflación mensual", "porcentaje", "prices", "BCRA variable 27, monthly change of the national CPI.", "M"),
  bcra(28, "Inflación interanual", "porcentaje", "prices", "BCRA variable 28, twelve-month change of the national CPI.", "M"),
  bcra(29, "Inflación esperada a 12 meses (mediana REM)", "porcentaje", "prices", "BCRA variable 29, median of the market expectations survey for the next 12 months.", "M"),
  bcra(30, "Coeficiente de estabilización de referencia (CER)", "índice 2-feb-2002=1", "prices", "BCRA variable 30, CER, base 2 Feb 2002 = 1."),
  bcra(31, "Unidad de valor adquisitivo (UVA)", "ARS", "prices", "BCRA variable 31, UVA, base 31 Mar 2016 = 14.05."),
  sspm("148.3_INIVELNAL_DICI_M_26", "IPC nacional, nivel general", "índice dic-2016=100", "M", "prices", INDEC),
  sspm("148.3_INUCLEONAL_DICI_M_19", "IPC nacional, núcleo", "índice dic-2016=100", "M", "prices", INDEC),
  sspm("148.3_IREGULANAL_DICI_M_22", "IPC nacional, regulados", "índice dic-2016=100", "M", "prices", INDEC),

  // Money and interest rates (BCRA).
  bcra(7, "Tasa BADLAR de bancos privados", "porcentaje nominal anual", "money", "BCRA variable 7, BADLAR, private banks."),
  bcra(44, "Tasa TAMAR de bancos privados", "porcentaje nominal anual", "money", "BCRA variable 44, TAMAR, private banks. Published from 2024-10-01."),
  bcra(12, "Tasa de depósitos a 30 días", "porcentaje nominal anual", "money", "BCRA variable 12, 30-day deposit rate."),
  bcra(14, "Tasa de préstamos personales", "porcentaje nominal anual", "money", "BCRA variable 14, personal loan rate."),
  bcra(160, "Tasa de política monetaria", "porcentaje nominal anual", "money", "BCRA variable 160. The BCRA stopped publishing it on 2025-07-10."),
  bcra(16, "Circulación monetaria", "millones de ARS", "money", "BCRA variable 16, currency in circulation."),
  bcra(17, "Billetes y monedas en poder del público", "millones de ARS", "money", "BCRA variable 17."),
  bcra(109, "M2", "millones de ARS", "money", "BCRA variable 109, M2."),
  bcra(25, "M2 privado, variación interanual del promedio móvil de 30 días", "porcentaje", "money", "BCRA variable 25, as named by the BCRA."),
  bcra(21, "Depósitos en efectivo en las entidades financieras", "millones de ARS", "money", "BCRA variable 21."),
  bcra(24, "Depósitos a plazo en efectivo", "millones de ARS", "money", "BCRA variable 24. Includes investments and excludes CEDROs, as the BCRA names it."),
  bcra(26, "Préstamos de las entidades financieras al sector privado", "millones de ARS", "money", "BCRA variable 26."),
  bcra(108, "Depósitos en dólares del sector privado no financiero", "millones de USD", "money", "BCRA variable 108, the USD line of private non-financial deposits."),
  bcra(125, "Préstamos en dólares al sector privado", "millones de USD", "money", "BCRA variable 125, the USD line of loans to the private sector."),
  bcra(152, "Pases pasivos para el BCRA", "millones de ARS", "money", "BCRA variable 152. Includes pases with mutual funds."),
  bcra(155, "LELIQ y NOTALQ", "millones de ARS", "money", "BCRA variable 155, stock of LELIQ and NOTALQ."),

  // Fiscal (Hacienda through SSPM).
  sspm("452.3_RESULTADO_PIP_0_M_22_71", "IMIG. Resultado primario con P.I.P. (meta FMI)", "millones de pesos", "M", "fiscal", HACIENDA),
  sspm("172.3_TL_RECAION_M_0_0_17", "Recaudación tributaria total", "millones de pesos", "M", "fiscal", HACIENDA),

  // Activity (INDEC through SSPM).
  sspm("143.3_NO_PR_2004_A_21", "EMAE, serie original, base 2004", "índice 2004=100", "M", "activity", INDEC),
  sspm("453.1_SERIE_ORIGNAL_0_0_14_46", "IPI manufacturero, serie original", "índice 2004=100", "M", "activity", INDEC),
  sspm("453.1_SERIE_DESEADA_0_0_24_58", "IPI manufacturero, desestacionalizado", "índice 2004=100", "M", "activity", INDEC),
  sspm("33.2_ISAC_SIN_EDAD_0_M_23_56", "ISAC construcción, sin estacionalidad", "índice 2004=100", "M", "activity", INDEC),
  sspm("4.2_OGP_2004_T_17", "PIB a precios de comprador", "millones de pesos de 2004", "Q", "activity", INDEC),
  worldBank("NY.GDP.MKTP.CD", "PIB (US$ a precios actuales)", "USD corrientes", "activity"),
  worldBank("NY.GDP.PCAP.CD", "PIB per cápita (US$ a precios actuales)", "USD corrientes", "activity"),

  // External sector.
  sspm("74.3_IET_0_M_16", "Exportaciones totales", "millones de USD", "M", "external", INDEC),
  sspm("74.3_IIT_0_M_25", "Importaciones totales", "millones de USD", "M", "external", INDEC),
  worldBank("NE.IMP.GNFS.ZS", "Importaciones de bienes y servicios (% del PIB)", "porcentaje del PIB", "external"),
  worldBank("BN.CAB.XOKA.GD.ZS", "Saldo en cuenta corriente (% del PIB)", "porcentaje del PIB", "external"),

  // Labour, wages and poverty.
  sspm("42.3_EPH_PUNTUATAL_0_M_30", "Tasa de desocupación", "proporción de la PEA", "Q", "social", INDEC),
  sspm("44.2_ECTET_0_T_30", "Tasa de empleo", "proporción de la población", "Q", "social", INDEC),
  sspm("64.2_POBLACION_NUA_0_0_34_74", "Población bajo la línea de pobreza", "proporción de la población", "S", "social", INDEC),
  sspm("150.1_LA_POBREZA_0_D_13", "Línea de pobreza de un hogar tipo", "pesos corrientes", "M", "social", INDEC),
  sspm("158.1_REPTE_0_0_5", "RIPTE", "pesos corrientes", "M", "social", "Secretaría de Trabajo, Empleo y Seguridad Social"),
  sspm("149.1_TL_INDIIOS_OCTU_0_21", "Índice de salarios", "índice oct-2016=100", "M", "social", INDEC),
  worldBank("SL.UEM.TOTL.ZS", "Desempleo, total (% de la fuerza laboral total) (estimación modelada de la OIT)", "porcentaje", "social"),
  worldBank("SI.POV.GINI", "Índice de Gini", "índice 0-100", "social"),
  worldBank("SP.POP.TOTL", "Población, total", "personas", "social"),

  // Phase 3. Ids read on 2026-12-19 from the BCRA v4 catalog, the Series de
  // Tiempo metadata file, or `metadata=full` on the series endpoint.

  // What moved the monetary base (BCRA, daily flows).
  bcra(46, "Total de factores de explicación de la base monetaria", "millones de ARS", "money", "BCRA variable 46, daily flow: the sum of the factors behind the change in the monetary base."),
  bcra(47, "Efecto monetario de las compras de divisas al sector privado", "millones de ARS", "money", "BCRA variable 47, daily flow."),
  bcra(48, "Efecto monetario de las compras de divisas al Tesoro", "millones de ARS", "money", "BCRA variable 48, daily flow."),
  bcra(49, "Efecto monetario de los adelantos transitorios al Tesoro", "millones de ARS", "money", "BCRA variable 49, daily flow."),
  bcra(50, "Efecto monetario de la transferencia de utilidades al Tesoro", "millones de ARS", "money", "BCRA variable 50, daily flow."),
  bcra(51, "Efecto monetario del resto de operaciones con el Tesoro", "millones de ARS", "money", "BCRA variable 51, daily flow."),
  bcra(52, "Efecto monetario de las operaciones de pases", "millones de ARS", "money", "BCRA variable 52, daily flow."),
  bcra(53, "Efecto monetario de las LELIQ y NOTALIQ", "millones de ARS", "money", "BCRA variable 53, daily flow."),
  bcra(54, "Efecto monetario de redescuentos y adelantos", "millones de ARS", "money", "BCRA variable 54, daily flow."),
  bcra(55, "Efecto monetario de los intereses de pasivos del BCRA", "millones de ARS", "money", "BCRA variable 55, daily flow: interest, premiums and remuneration tied to pases and LELIQ."),
  bcra(56, "Efecto monetario de las LEBAC y NOBAC", "millones de ARS", "money", "BCRA variable 56, daily flow."),
  bcra(57, "Efecto monetario del rescate de cuasimonedas", "millones de ARS", "money", "BCRA variable 57, daily flow."),
  bcra(58, "Efecto monetario de las letras fiscales de liquidez", "millones de ARS", "money", "BCRA variable 58, daily flow."),
  bcra(59, "Efecto monetario de otras operaciones", "millones de ARS", "money", "BCRA variable 59, daily flow."),
  bcra(1268, "Adelantos transitorios del BCRA al gobierno nacional", "millones de ARS", "debt", "BCRA variable 1268, stock."),
  bcra(1264, "Depósitos del gobierno en el BCRA", "millones de ARS", "debt", "BCRA variable 1264, stock."),

  // Where the national government's money comes from and goes (IMIG, cash basis).
  ...IMIG_LINES.map(([key, title]) => sspm(`452.${key}`, `IMIG. ${title}`, "millones de pesos", "M", "fiscal", HACIENDA)),

  // Treasury financing below the line (AIF account of the Tesoro Nacional, cash basis).
  sspm("373.9_FTES_FIN_E017__47_91", "Tesoro. Endeudamiento en moneda local", "millones de pesos", "M", "debt", HACIENDA),
  sspm("373.9_FTES_FIN_E017__49_69", "Tesoro. Endeudamiento en moneda extranjera", "millones de pesos", "M", "debt", HACIENDA),
  sspm("373.9_AP_FIN_AMO017__50_63", "Tesoro. Amortización de deuda en moneda local", "millones de pesos", "M", "debt", HACIENDA),
  sspm("373.9_AP_FIN_AMO017__52_56", "Tesoro. Amortización de deuda en moneda extranjera", "millones de pesos", "M", "debt", HACIENDA),
  sspm("373.9_GTOS_CORR_017__40_43", "Tesoro. Intereses netos", "millones de pesos", "M", "debt", HACIENDA),
  worldBank("DT.DOD.DECT.CD", "Deuda externa acumulada, total (DOD, US$ a precios actuales)", "USD corrientes", "debt"),
  worldBank("DT.TDS.DECT.CD", "Servicio de la deuda externa, total (TSD, US$ a precios corrientes)", "USD corrientes", "debt"),
  worldBank("DT.DOD.DIMF.CD", "Uso de créditos del FMI (DOD, US$ a precios actuales)", "USD corrientes", "debt"),

  // Tax revenue by tax (Hacienda). Collection before the provinces' share, so it is larger than national revenue.
  sspm("142.3_IVA_2001_M_3", "Recaudación. IVA", "millones de pesos", "M", "fiscal", HACIENDA),
  sspm("142.3_GANAN_2001_M_9", "Recaudación. Ganancias", "millones de pesos", "M", "fiscal", HACIENDA),
  sspm("142.3_DEREC_2001_M_20", "Recaudación. Derechos de exportación", "millones de pesos", "M", "fiscal", HACIENDA),
  sspm("142.3_DEREC_2001_M_26", "Recaudación. Derechos de importación y otros", "millones de pesos", "M", "fiscal", HACIENDA),
  sspm("142.3_CREDI_2001_M_24", "Recaudación. Créditos y débitos en cuenta corriente", "millones de pesos", "M", "fiscal", HACIENDA),
  sspm("142.3_BIENE_2001_M_17", "Recaudación. Bienes personales", "millones de pesos", "M", "fiscal", HACIENDA),
  sspm("142.3_IMPUESTO_PAIS_0_M_13_92", "Recaudación. Impuesto PAIS", "millones de pesos", "M", "fiscal", HACIENDA),
  sspm("142.3_TOTAL_COMBLES_0_M_18_80", "Recaudación. Combustibles", "millones de pesos", "M", "fiscal", HACIENDA),

  // Employment.
  sspm("151.1_AARIADOTAC_2012_M_26", "Asalariados registrados del sector privado, sin estacionalidad", "miles de personas", "M", "social", TRABAJO),
  sspm("151.1_AARIADOTAC_2012_M_25", "Asalariados registrados del sector público, sin estacionalidad", "miles de personas", "M", "social", TRABAJO),
  sspm("151.1_TL_SIN_TAC_2012_M_15", "Total de trabajadores registrados, sin estacionalidad", "miles de personas", "M", "social", TRABAJO),
  sspm("151.1_IPENDIETAC_2012_M_36", "Monotributistas, sin estacionalidad", "miles de personas", "M", "social", TRABAJO),
  sspm("152.1_ISTRIASEST_2009_M_33", "Asalariados privados en la industria, sin estacionalidad", "miles de personas", "M", "social", TRABAJO),
  sspm("152.1_CTRUCCIEST_2009_M_20", "Asalariados privados en la construcción, sin estacionalidad", "miles de personas", "M", "social", TRABAJO),
  sspm("152.1_CRCIO_REST_2009_M_29", "Asalariados privados en el comercio, sin estacionalidad", "miles de personas", "M", "social", TRABAJO),
  sspm("42.3_EPH_PUNTUATAL_0_M_27", "Tasa de actividad", "proporción de la población", "Q", "social", INDEC),
  sspm("46.2_ECTST_0_T_36", "Tasa de subocupación", "proporción de la PEA", "Q", "social", INDEC),
  sspm("52.2_ASDJ_0_0_37", "Asalariados sin descuento jubilatorio", "proporción de los asalariados", "Q", "social", INDEC),
  sspm("149.1_SOR_PRIADO_OCTU_0_25", "Índice de salarios, sector privado registrado", "índice oct-2016=100", "M", "social", INDEC),
  sspm("149.1_SOR_PUBICO_OCTU_0_14", "Índice de salarios, sector público", "índice oct-2016=100", "M", "social", INDEC),
  sspm("58.1_MP_0_M_24", "Haber mínimo jubilatorio", "pesos corrientes", "M", "social", "ANSES"),
  sspm("150.1_CSTA_BATAL_0_D_20", "Canasta básica total, adulto equivalente", "pesos corrientes", "M", "social", INDEC),
  sspm("150.1_CSTA_BARIA_0_D_26", "Canasta básica alimentaria, adulto equivalente", "pesos corrientes", "M", "social", INDEC),

  // Activity by sector and demand.
  sspm("11.3_VMASD_2004_M_23", "EMAE. Industria manufacturera", "índice 2004=100", "M", "activity", INDEC),
  sspm("11.3_VMATC_2004_M_12", "EMAE. Construcción", "índice 2004=100", "M", "activity", INDEC),
  sspm("11.3_AGCS_2004_M_41", "EMAE. Comercio", "índice 2004=100", "M", "activity", INDEC),
  sspm("11.3_ISOM_2004_M_39", "EMAE. Agricultura y ganadería", "índice 2004=100", "M", "activity", INDEC),
  sspm("31.3_UNG_2004_M_18", "Utilización de la capacidad instalada en la industria", "porcentaje", "M", "activity", INDEC),
  sspm("455.1_VENTAS_PREADA_0_M_44_44", "Ventas en supermercados a precios constantes, sin estacionalidad", "índice 2017=100", "M", "activity", INDEC),
  sspm("330.3_PRODUCCIONLES__22", "Producción de automóviles", "unidades", "M", "activity", "ADEFA"),
  sspm("367.3_DEMANDA_TOTAL__13", "Demanda de electricidad", "GWh", "M", "activity", "CAMMESA"),
  sspm("380.3_ICC_NACIONNAL_0_T_12", "Índice de confianza del consumidor", "índice", "M", "activity", "Universidad Torcuato Di Tella"),

  // Prices by division and wholesale.
  sspm("146.3_IALIMENNAL_DICI_M_45", "IPC nacional. Alimentos y bebidas", "índice dic-2016=100", "M", "prices", INDEC),
  sspm("146.3_IVIVIENNAL_DICI_M_52", "IPC nacional. Vivienda, agua, electricidad y combustibles", "índice dic-2016=100", "M", "prices", INDEC),
  sspm("146.3_ITRANSPNAL_DICI_M_23", "IPC nacional. Transporte", "índice dic-2016=100", "M", "prices", INDEC),
  sspm("449.1_NIVEL_GENERAL_0_0_13_97", "Precios internos básicos al por mayor (IPIB)", "índice dic-2015=100", "M", "prices", INDEC),

  // External sector.
  sspm("74.3_IEPP_0_M_35", "Exportaciones de productos primarios", "millones de USD", "M", "external", INDEC),
  sspm("74.3_IEMOA_0_M_48", "Exportaciones de manufacturas de origen agropecuario", "millones de USD", "M", "external", INDEC),
  sspm("74.3_IEMOI_0_M_46", "Exportaciones de manufacturas de origen industrial", "millones de USD", "M", "external", INDEC),
  sspm("74.3_IECE_0_M_35", "Exportaciones de combustibles y energía", "millones de USD", "M", "external", INDEC),
  sspm("74.3_ISC_0_M_19", "Saldo comercial", "millones de USD", "M", "external", INDEC),
  sspm("349.2_ACUM_MENSUAL__13", "Liquidación de divisas del agro", "millones de USD", "M", "external", "CIARA-CEC"),
  sspm("160.2_TL_CUENNTE_0_T_22", "Balance de pagos. Cuenta corriente", "millones de USD", "Q", "external", INDEC),
  sspm("160.2_CTA_FINCTA_0_T_41", "Balance de pagos. Inversión directa", "millones de USD", "Q", "external", INDEC),
  sspm("182.1_C_K_FINC_CINC_0_M_56", "Balance cambiario. Formación de activos externos del sector privado no financiero", "millones de USD", "M", "external", BCRA_NAME),
  sspm("185.1_COBRO_SERVJES_0_M_30", "Balance cambiario. Cobros por turismo y viajes", "millones de USD", "M", "external", BCRA_NAME),
  sspm("185.1_PAGO_SERVIJES_0_M_29", "Balance cambiario. Pagos por turismo y viajes", "millones de USD", "M", "external", BCRA_NAME),
  sspm("82.2_ITI_2004_T_27", "Índice de términos del intercambio", "índice 2004=100", "Q", "external", INDEC),
  sspm("80.2_IIPENG_0_T_45", "Índice de precios de las exportaciones", "índice 2004=100", "Q", "external", INDEC),

  // Markets. The official series stop on 2024-04-18: SSPM no longer updates them.
  sspm("169.1_MALVAL_0_0_6", "Índice Merval (discontinuado en abril de 2024)", "índice en pesos", "D", "markets", "IAMC"),
  // The only open equity index that is still updated. The publisher labels it in dollars; for Argentina it is not.
  monitor(
    "DSTKMKTXD",
    // No publisher in the title: "según el Banco Mundial" in a request must not name this series.
    "Índice bursátil de Argentina, promedio mensual",
    "índice",
    'World Bank Global Economic Monitor indicator DSTKMKTXD ("Stock Markets, US$") for ARG, monthly, as published.',
    "The World Bank describes it as a local equity market index valued in US dollars, from its staff calculations based on Datastream and IMF International Finance Statistics. " +
      "For Argentina the published level is not in dollars: it is 0.0427 times the monthly average of the Merval in pesos in every June that the official daily series covers " +
      "(2005 to 2015, 2022 and 2023), while the peso lost most of its value. Read it as the Merval in pesos, monthly average, on another base. It comes some months late.",
  ),
  sspm("168.1_FRO_ROF1M_D_0_0_19", "Dólar futuro ROFEX a 1 mes (discontinuado en abril de 2024)", "ARS por USD", "D", "markets", "ROFEX"),
  sspm("168.1_T_CAMBIDRS_D_0_0_29", "Tipo de cambio implícito en ADR (discontinuado en abril de 2024)", "ARS por USD", "D", "markets", "IAMC"),
  commodity("soybeans", "Soybeans", "Soja (poroto), precio internacional", "USD por tonelada"),
  commodity("soybean-oil", "Soybean oil", "Aceite de soja, precio internacional", "USD por tonelada"),
  commodity("soybean-meal", "Soybean meal", "Harina de soja, precio internacional", "USD por tonelada"),
  commodity("maize", "Maize", "Maíz, precio internacional", "USD por tonelada"),
  commodity("wheat", "Wheat, US HRW", "Trigo (US HRW), precio internacional", "USD por tonelada"),
  commodity("beef", "Beef", "Carne vacuna, precio internacional", "USD por kg"),
  commodity("brent", "Crude oil, Brent", "Petróleo Brent", "USD por barril"),
  commodity("wti", "Crude oil, WTI", "Petróleo WTI", "USD por barril"),
  commodity("gas-us", "Natural gas, US", "Gas natural (Henry Hub)", "USD por MMBtu"),
  commodity("gold", "Gold", "Oro", "USD por onza troy"),
  commodity("copper", "Copper", "Cobre", "USD por tonelada"),
  commodity("sunflower-oil", "Sunflower oil", "Aceite de girasol, precio internacional", "USD por tonelada"),
  commodity("gas-eu", "Natural gas, Europe", "Gas natural (Europa)", "USD por MMBtu"),
  commodity("lng-jp", "Liquefied natural gas, Japan", "Gas natural licuado (GNL, Japón)", "USD por MMBtu"),
  commodity("urea", "Urea", "Urea (fertilizante)", "USD por tonelada"),
  commodity("dap", "DAP", "Fosfato diamónico DAP (fertilizante)", "USD por tonelada"),
  commodity("aluminum", "Aluminum", "Aluminio", "USD por tonelada"),
  commodity("silver", "Silver", "Plata", "USD por onza troy"),

  // Monthly public-debt bulletin. Stock sheets A.1 to A.3, flows A.4, payments A.5.
  debt("gross", "A.1", ["A- DEUDA BRUTA ( I + II + III)"], "Deuda bruta de la Administración Central", "total gross debt, including debt in deferred payment and eligible debt pending restructuring."),
  debt("bonds", "A.1", [LONG_TERM, "TÍTULOS PÚBLICOS"], "Títulos públicos (mediano y largo plazo)", "medium- and long-term public bonds, all currencies."),
  debt("bonds-local", "A.1", [LONG_TERM, "TÍTULOS PÚBLICOS", "- Moneda nacional"], "Títulos públicos en moneda nacional", "medium- and long-term bonds in local currency, with and without CER adjustment."),
  debt("bonds-foreign", "A.1", [LONG_TERM, "TÍTULOS PÚBLICOS", "- Moneda extranjera"], "Títulos públicos en moneda extranjera", "medium- and long-term bonds in foreign currency."),
  debt("cer", "A.1", [LONG_TERM, "TÍTULOS PÚBLICOS", "Deuda ajustable por CER"], "Títulos públicos ajustables por CER", "bonds in pesos whose principal is adjusted by the CER index."),
  debt("bills", "A.1", [SHORT_TERM, "LETRAS DEL TESORO"], "Letras del Tesoro de corto plazo", "short-term Treasury bills. Bills with a medium- or long-term maturity sit in a separate row of the sheet and are not included."),
  debt("multilateral", "A.1", [LONG_TERM, "ORGANISMOS INTERNACIONALES"], "Préstamos de organismos internacionales", "loans from international organizations, including the IMF."),
  debt("imf", "A.1", [LONG_TERM, "ORGANISMOS INTERNACIONALES", "FMI"], "Deuda con el FMI", "loans from the International Monetary Fund, valued in dollars from SDR."),
  // Bonds, loans, medium-term bills, extraordinary advances, the short-term block, deferred and pending debt add up to the gross debt of row A in every month.
  debt("short", "A.1", [SHORT_TERM], "Deuda de corto plazo: letras, adelantos del BCRA y otros", "the whole short-term block: Treasury bills, ordinary central bank advances, short-term bonds, notes and guarantees."),
  debt("advances-extra", "A.1", [LONG_TERM, "ADELANTOS TRANSITORIOS BCRA - Extraordinarios"], "Adelantos transitorios extraordinarios del BCRA en la deuda bruta", "extraordinary temporary advances from the central bank to the Treasury, counted as medium- and long-term debt."),
  debt("loans", "A.1", [LONG_TERM, "PRÉSTAMOS"], "Préstamos a mediano y largo plazo, de todos los acreedores", "medium- and long-term loans: international organizations (the IMF among them), official creditors, commercial banks, Treasury notes and guarantees."),
  debt("bills-long", "A.1", [LONG_TERM, "LETRAS DEL TESORO"], "Letras del Tesoro de mediano y largo plazo", "Treasury bills with a medium- or long-term maturity, mostly dollar bills held as guarantee."),
  debt("advances", "A.1", [SHORT_TERM, "ADELANTOS TRANSITORIOS BCRA - Ordinarios"], "Adelantos transitorios ordinarios del BCRA en la deuda bruta", "ordinary temporary advances from the central bank to the Treasury, as the debt bulletin counts them."),
  debt("deferred", "A.1", ["II- DEUDA EN SITUACIÓN DE PAGO DIFERIDO"], "Deuda en situación de pago diferido", "debt in deferred payment, principal and interest."),
  debt("pending", "A.1", ["III- DEUDA ELEGIBLE PENDIENTE DE REESTRUCTURACIÓN"], "Deuda elegible pendiente de reestructuración", "debt eligible for the 2005 and 2010 swaps that was not tendered, principal and interest."),
  debt("law-local", "A.2", ["I- LEGISLACIÓN ARGENTINA"], "Deuda bruta bajo legislación argentina", "gross debt under Argentine law, all payment situations."),
  debt("law-foreign", "A.2", ["II- LEGISLACIÓN EXTRANJERA"], "Deuda bruta bajo legislación extranjera", "gross debt under foreign law, all payment situations."),
  debt("pesos-nominal", "A.3", ["COMPOSICIÓN POR MONEDA", "Pesos no ajustable por CER"], "Deuda en pesos no ajustable por CER", "debt in pesos without CER adjustment, normal payment situation, in dollars."),
  debt("pesos-cer", "A.3", ["COMPOSICIÓN POR MONEDA", "Pesos ajustable por CER"], "Deuda en pesos ajustable por CER", "debt in pesos with CER adjustment, normal payment situation, in dollars."),
  debt("dollars", "A.3", ["COMPOSICIÓN POR MONEDA", "Dólares"], "Deuda en dólares", "debt in US dollars, normal payment situation."),
  // With the three rows above, these four add up to the debt in normal payment situation.
  debt("euros", "A.3", ["COMPOSICIÓN POR MONEDA", "Euros"], "Deuda en euros", "debt in euros, normal payment situation, in dollars."),
  debt("yen", "A.3", ["COMPOSICIÓN POR MONEDA", "Yenes"], "Deuda en yenes", "debt in yen, normal payment situation, in dollars."),
  debt("sdr", "A.3", ["COMPOSICIÓN POR MONEDA", "DEG"], "Deuda en derechos especiales de giro (DEG)", "debt in special drawing rights, which is the debt with the IMF, normal payment situation, in dollars."),
  debt("other-currencies", "A.3", ["COMPOSICIÓN POR MONEDA", "Otras monedas"], "Deuda en otras monedas extranjeras", "debt in other foreign currencies (sterling, Swiss franc and others), normal payment situation, in dollars."),
  debt("rate-fixed", "A.3", [BY_RATE, "Tasa Fija"], "Deuda a tasa fija", "debt at a fixed rate, normal payment situation."),
  debt("rate-zero", "A.3", [BY_RATE, "Tasa Cero"], "Deuda a tasa cero", "zero-coupon debt, normal payment situation."),
  debt("rate-variable", "A.3", [BY_RATE, "Tasa Variable"], "Deuda a tasa variable", "debt at a variable rate, normal payment situation."),
  debt("flow.financing", "A.4", ["1 - Financiamiento, canjes y emisiones"], "Deuda: financiamiento, canjes y emisiones del mes", "gross new financing in the month, including swaps and rollovers of bills. It is not cash."),
  debt("flow.repayments", "A.4", ["2 - Amortizaciones, canjes y cancelaciones"], "Deuda: amortizaciones, canjes y cancelaciones del mes", "gross repayments in the month, including swaps and rollovers of bills. It is not cash."),
  debt("flow.net", "A.4", ["a) Operaciones netas del período ( 1 - 2 )"], "Deuda: operaciones netas del mes", "financing minus repayments in the month."),
  debt("flow.capitalization", "A.4", [VALUATION, "Capitalización de Bonos, Letras y otros préstamos"], "Deuda: capitalización de bonos, letras y préstamos", "interest added to the principal in the month."),
  debt("flow.cer", "A.4", [VALUATION, "Variación de la deuda ajustable por CER (efectos tipo de cambio y CER)"], "Deuda: variación de la deuda ajustable por CER", "change in CER-adjusted debt from the exchange rate and the CER index."),
  debt("flow.fx", "A.4", [VALUATION, "Tipo de Cambio (excluye deudas ajustables por CER)"], "Deuda: efecto del tipo de cambio", "change in the dollar value of other debt from exchange-rate moves, excluding CER-adjusted debt."),
  // With net operations, capitalization, CER and the exchange rate, these four rows add up to the total of row IV in every month.
  debt("flow.other", "A.4", [VALUATION, "Otras Operaciones (Registro CCF, amparos, excepciones, avales (2) y otros ajustes)"], "Deuda: otras operaciones y ajustes", "other operations and adjustments: CCF records, court-ordered payments, exceptions and guarantees."),
  debt("flow.guarantees", "A.4", ["b) Avales netos de cancelaciones"], "Deuda: avales netos de cancelaciones", "guarantees net of cancellations in the month."),
  debt("flow.consolidation", "A.4", ["c) Emisión Bonos de Consolidación"], "Deuda: emisión de bonos de consolidación", "consolidation bonds issued in the month."),
  debt("flow.untendered", "A.4", ["e) Ajustes de valuación sobre deuda no presentada al canje"], "Deuda: ajustes de valuación de la deuda no presentada al canje", "valuation adjustments on debt that was not tendered in the 2005 and 2010 swaps."),
  debt("flow.total", "A.4", ["IV - TOTAL VARIACIONES (a+b+c+d+e)"], "Deuda: total de variaciones del mes", "total change in gross debt in the month."),
  debt("paid.total", "A.5", ["TOTAL PAGADO POR MONEDA"], "Deuda: total pagado en el mes", "total paid in the month, principal and interest, all currencies.", DEBT_PAYMENTS_METHODOLOGY),
  debt("paid.principal", "A.5", [PAID_BY_CREDITOR, "CAPITAL"], "Deuda: capital pagado en el mes", "principal paid in the month, all creditors and instruments.", DEBT_PAYMENTS_METHODOLOGY),
  debt("paid.interest", "A.5", [PAID_BY_CREDITOR, "INTERES"], "Deuda: intereses pagados en el mes", "interest paid in the month, all creditors and instruments.", DEBT_PAYMENTS_METHODOLOGY),
  debtQuarterly("avg-life", "average-life", "Vida promedio de la deuda de la Administración Central", "años", 'row "VIDA PROMEDIO TOTAL", the average life of the performing debt in years. The years 2000 to 2018, before the first workbook, are the yearly values of row "Vida Promedio de la Deuda Bruta" of sheet A.4.7 of the latest workbook, dated the fourth quarter.'),
  debtQuarterly("gdp-share", "gdp-share", "Deuda bruta de la Administración Central como porcentaje del PIB", "porcentaje", 'first row "Deuda Bruta de la Administración Central" under "Como % del PIB", the column of the quarter the workbook closes. The years 2000 to 2018, before the first workbook, are the yearly columns of the latest workbook, dated the fourth quarter. A quarter keeps the value of its own workbook, so later revisions of GDP are not applied to it.'),
  debtQuarterly("avg-rate", "average-rate", "Tasa promedio ponderada de la deuda de la Administración Central", "% anual", 'row "TASA PROMEDIO PONDERADA TOTAL".', DEBT_RATE_METHODOLOGY),
  debtQuarterly("avg-rate-pesos", "average-rate-pesos", "Tasa promedio ponderada de la deuda en pesos no ajustable por CER", "% anual", 'row "Deuda en pesos no ajustables por CER", a nominal rate.', DEBT_RATE_METHODOLOGY),
  debtQuarterly("avg-rate-cer", "average-rate-cer", "Tasa promedio ponderada de la deuda en pesos ajustable por CER", "% anual", 'row "Deuda en pesos ajustables por CER", the rate over the CER adjustment.', DEBT_RATE_METHODOLOGY),
  debtQuarterly("avg-rate-dollars", "average-rate-dollars", "Tasa promedio ponderada de la deuda en dólares", "% anual", 'row "Deuda en dólares estadounidenses".', DEBT_RATE_METHODOLOGY),
  debtQuarterly("capital-12m", "capital-12m", "Vencimientos de capital de la deuda en los próximos doce meses", "millones de USD", 'row "CAPITAL" of the block "TOTAL", last column: capital due in the twelve months after the closing day.', DEBT_PROFILE_METHODOLOGY),
  debtQuarterly("interest-12m", "interest-12m", "Vencimientos de interés de la deuda en los próximos doce meses", "millones de USD", 'row "INTERÉS" of the block "TOTAL", last column: interest due in the twelve months after the closing day.', DEBT_PROFILE_METHODOLOGY),
  debtQuarterly("official", "official-lenders", "Préstamos de organismos oficiales (acreedores bilaterales)", "millones de USD", 'row "ORGANISMOS OFICIALES", column in US dollars: loans from governments and their agencies, the bilateral lenders.'),
  debtQuarterly("external", "residence-external", "Deuda bruta en manos de no residentes (deuda externa)", "millones de USD", 'column "Deuda Externa": debt held by non-residents.', DEBT_RESIDENCE_METHODOLOGY),
  debtQuarterly("internal", "residence-internal", "Deuda bruta en manos de residentes (deuda interna)", "millones de USD", 'column "Deuda Interna": debt held by residents.', DEBT_RESIDENCE_METHODOLOGY),
  quoted("stocks/GGAL", "GGAL", "Grupo Financiero Galicia (GGAL), cierre", "Acción"),
  quoted("stocks/YPFD", "YPFD", "YPF (YPFD), cierre", "Acción"),
  quoted("bonds/AL30", "AL30", "Bonar 2030 ley argentina (AL30), cierre en pesos", "Bono"),
  quoted("bonds/GD30", "GD30", "Global 2030 ley extranjera (GD30), cierre en pesos", "Bono"),
  // Leading shares of the Merval panel. Closing price in pesos, not adjusted for splits or dividends.
  quoted("stocks/BMA", "BMA", "Banco Macro (BMA), cierre", "Acción"),
  quoted("stocks/BBAR", "BBAR", "BBVA Argentina (BBAR), cierre", "Acción"),
  quoted("stocks/SUPV", "SUPV", "Grupo Supervielle (SUPV), cierre", "Acción"),
  quoted("stocks/BYMA", "BYMA", "Bolsas y Mercados Argentinos (BYMA), cierre", "Acción"),
  quoted("stocks/PAMP", "PAMP", "Pampa Energía (PAMP), cierre", "Acción"),
  quoted("stocks/CEPU", "CEPU", "Central Puerto (CEPU), cierre", "Acción"),
  quoted("stocks/EDN", "EDN", "Edenor (EDN), cierre", "Acción"),
  quoted("stocks/TGSU2", "TGSU2", "Transportadora de Gas del Sur (TGSU2), cierre", "Acción"),
  quoted("stocks/TECO2", "TECO2", "Telecom Argentina (TECO2), cierre", "Acción"),
  quoted("stocks/LOMA", "LOMA", "Loma Negra (LOMA), cierre", "Acción"),
  quoted("stocks/TXAR", "TXAR", "Ternium Argentina (TXAR), cierre", "Acción"),
  quoted("stocks/ALUA", "ALUA", "Aluar (ALUA), cierre", "Acción"),
  quoted("stocks/CRES", "CRES", "Cresud (CRES), cierre", "Acción"),
  quoted("stocks/COME", "COME", "Sociedad Comercial del Plata (COME), cierre", "Acción"),
  quoted("stocks/MIRG", "MIRG", "Mirgor (MIRG), cierre", "Acción"),
  // Hard-dollar sovereign bonds. The pesos line is the local quote in pesos, the D line the quote in dollars.
  quoted("bonds/AL29", "AL29", "Bonar 2029 ley argentina (AL29), cierre en pesos", "Bono"),
  quoted("bonds/AL35", "AL35", "Bonar 2035 ley argentina (AL35), cierre en pesos", "Bono"),
  quoted("bonds/AE38", "AE38", "Bonar 2038 ley argentina (AE38), cierre en pesos", "Bono"),
  quoted("bonds/AL41", "AL41", "Bonar 2041 ley argentina (AL41), cierre en pesos", "Bono"),
  quoted("bonds/GD29", "GD29", "Global 2029 ley extranjera (GD29), cierre en pesos", "Bono"),
  quoted("bonds/GD35", "GD35", "Global 2035 ley extranjera (GD35), cierre en pesos", "Bono"),
  quoted("bonds/GD38", "GD38", "Global 2038 ley extranjera (GD38), cierre en pesos", "Bono"),
  quoted("bonds/GD41", "GD41", "Global 2041 ley extranjera (GD41), cierre en pesos", "Bono"),
  quoted("bonds/GD46", "GD46", "Global 2046 ley extranjera (GD46), cierre en pesos", "Bono"),
  // The titles leave "ley argentina" and "ley extranjera" to the peso quotes, so those words still name one series.
  quoted("bonds/AL30D", "AL30D", "AL30D, Bonar 2030 con cotización en dólares, cierre", "Bono", "USD"),
  quoted("bonds/GD30D", "GD30D", "GD30D, Global 2030 con cotización en dólares, cierre", "Bono", "USD"),
  // Pesos bonds adjusted by CER and the 2005 restructuring bonds in pesos.
  quoted("bonds/TX28", "TX28", "Bono del Tesoro CER 2028 (TX28), cierre en pesos", "Bono"),
  quoted("bonds/DICP", "DICP", "Discount en pesos (DICP), cierre", "Bono"),
  quoted("bonds/PARP", "PARP", "Par en pesos (PARP), cierre", "Bono"),

  // Rates and exchange rates abroad, read on 2026-12-19 from each source's own file or API.
  // The years are written in words: the guide never reads a number alone as part of a name, so "2" and "10" would not tell the two apart.
  treasury("ust.2y", "2 Yr", "Bono del Tesoro de EE.UU. a dos años (UST 2Y), rendimiento par"),
  treasury("ust.10y", "10 Yr", "Bono del Tesoro de EE.UU. a diez años (UST 10Y), rendimiento par"),
  nyfed("unsecured/effr", "EFFR", "Tasa de fondos federales efectiva (EFFR)", "Effective federal funds rate, the volume-weighted median of overnight unsecured loans between banks."),
  nyfed("secured/sofr", "SOFR", "Tasa SOFR (financiamiento garantizado a un día)", "Secured Overnight Financing Rate. It starts in April 2018."),
  {
    id: "fed.usd-broad",
    sourceId: FED_H10_SOURCE_ID,
    sourceKey: FED_H10_COLUMN,
    title: "Índice amplio del dólar de EE.UU. (Reserva Federal, nominal)",
    unit: "índice",
    frequency: "D",
    formula: `Column ${FED_H10_COLUMN} of the H.10 release, read from FRED series ${FED_H10_FRED_ID}: Nominal Broad Dollar Index, daily.`,
    methodology: "Weighted average of the exchange value of the dollar against the currencies of the main US trading partners, as the Federal Reserve Board publishes it. The daily values are read from FRED, the St. Louis Fed's database, which carries the H.10 series unchanged. Days with no quote are skipped.",
    group: "markets",
    role: "published",
    license: "Federal Reserve Board: information on its website is in the public domain. Cite the Board as the source.",
    publisher: "Board of Governors of the Federal Reserve System",
    termsUrl: "https://www.federalreserve.gov/disclaimer.htm",
    datasetUrl: FED_H10_PAGE,
  },
  {
    id: "ecb.eurusd",
    sourceId: ECB_SOURCE_ID,
    sourceKey: "D.USD.EUR.SP00.A",
    title: "Euro en dólares, tipo de referencia del BCE",
    unit: "USD por EUR",
    frequency: "D",
    formula: "ECB reference exchange rate, US dollar per euro (EXR D.USD.EUR.SP00.A), set around 14:15 Frankfurt time.",
    methodology: "Reference rate as the ECB publishes it, one per TARGET business day. It is not a trading price.",
    group: "markets",
    role: "published",
    license: "ECB reuse policy: free reuse if the data is reproduced accurately, the ECB is cited as the source and any change is stated.",
    publisher: "European Central Bank",
    termsUrl: "https://www.ecb.europa.eu/services/disclaimer/html/index.en.html",
    datasetUrl: "https://data.ecb.europa.eu/data/datasets/EXR/EXR.D.USD.EUR.SP00.A",
  },
  bcb(1, "brlusd", "Real brasileño por dólar, PTAX venta", "BRL por USD", "D", "PTAX exchange rate, selling, Brazilian reais per US dollar."),
  bcb(432, "selic", "Tasa Selic meta (Brasil)", "% anual", "D", "Selic target set by the Copom, percent per year."),
  {
    id: PANEL_INDEX_ID,
    sourceId: PANEL_INDEX_SOURCE_ID,
    sourceKey: "stocks",
    title: "Índice del panel líder, calculado (no es el Merval)",
    unit: "índice, base 100",
    frequency: "D",
    formula: `Equal-weighted chain of the daily closes of the d912 stocks (sourceKey stocks/...), from 100 on the first day with at least ${PANEL_MIN_STOCKS} stocks. Each day moves by the simple average of the daily returns of the stocks with a close on that day and on the previous session.`,
    methodology:
      "Calculated by this project from the unofficial data912 closes. It is an equal-weighted chain and not the S&P Merval. It has no dividends, no split or other corporate-action adjustments, and its level changes when the set of stocks changes. The level depends on the first day read: it is 100 on that day and not comparable across reads that start on another day.",
    group: "markets",
    // Calculated here, as the definitions of derived numbers are marked.
    role: "reconstruction",
    license: "No public body publishes this number. It inherits the terms of its inputs: data912 states no licence and does not name the origin of its prices.",
    publisher: "calculada por Ciutatis sobre cierres de data912 (no oficial)",
    termsUrl: DATA912,
    datasetUrl: DATA912,
  },

  relayed("dolar.blue", "cotizaciones/dolares/blue", "Dólar blue (venta)", "ARS por USD", "Informal retail quote, selling price. The buying price is not stored. The relay gives whole pesos, so the series moves in steps of 5% or more before 2018 and reads 4 from January to October 2011. It has a row for every calendar day, and a weekend repeats the last quote.", "DolarApi", DOLLAR_DOCS),
  relayed("dolar.mep", "cotizaciones/dolares/bolsa", "Dólar MEP (venta)", "ARS por USD", "Exchange rate implied by buying a bond in pesos and selling it in dollars locally, selling price. The API calls it bolsa. It has a row for every calendar day, and a weekend repeats the last quote.", "DolarApi", DOLLAR_DOCS),
  relayed("dolar.ccl", "cotizaciones/dolares/contadoconliqui", "Dólar contado con liquidación (venta)", "ARS por USD", "Exchange rate implied by buying a security in pesos and selling it in dollars abroad, selling price. It has a row for every calendar day, and a weekend repeats the last quote.", "DolarApi", DOLLAR_DOCS),
  relayed("dolar.oficial", "cotizaciones/dolares/oficial", "Dólar oficial relevado por DolarApi (venta)", "ARS por USD", "Retail quote at the official rate, selling price, as relayed. The API calls it oficial and does not say which bank's board it reads. The central bank's own retail average is the series bcra.monetarias.4. The relay gives whole pesos before 2018, so the series reads 4 for all of 2011 and moves in steps. It has a row for every calendar day, and a weekend repeats the last quote.", "DolarApi", DOLLAR_DOCS),
  relayed("dolar.tarjeta", "cotizaciones/dolares/tarjeta", "Dólar tarjeta (venta)", "ARS por USD", "Official retail rate plus the taxes and advance tax payments charged on card purchases in foreign currency, selling price, as relayed. Which taxes are included changed over the years and the API does not say which apply on each day.", "DolarApi", DOLLAR_DOCS),
  relayed("dolar.cripto", "cotizaciones/dolares/cripto", "Dólar cripto (venta)", "ARS por USD", "Exchange rate implied by the peso price of dollar stablecoins, selling price, as relayed. The API does not say which coin or which exchanges it reads.", "DolarApi", DOLLAR_DOCS),
  relayed("riesgo-pais","finanzas/indices/riesgo-pais", "Riesgo país", "puntos básicos", "Sovereign spread over US Treasuries, in basis points, as relayed. The API does not say which index it is.", "Ámbito", "get-finanzas-indices-riesgo-pais"),
];

/** The open site of the exchange: its own indices, twenty minutes late, with no key and no sign-up. */
export const BYMA_SOURCE_ID = "byma-open";
const BYMA_OPEN = "https://open.bymadata.com.ar";
const BYMA_TERMS = "https://byma.com.ar/terminos";
export const BYMA_HISTORY = `${BYMA_OPEN}/vanoms-be-core/rest/api/bymadata/free/chart/index-historical-series/history`;
// Read on 2026-12-20. The two texts pull apart: the open site says its access is open and unlimited, and the terms of
// byma.com.ar ask for BYMA's leave for any use of its content. The open site has no terms of its own. So the series are read
// on their owner's machine only, and whether to keep even that is the owner's call.
const BYMA_LICENSE =
  'Open BYMADATA says: "El acceso a datos financieros del mercado local con 20 minutos de demora es abierto e ilimitado." The terms of byma.com.ar say: "El Contenido no podrá ser utilizado por persona distinta a BYMA sin su previa y expresa autorización." No written leave from BYMA is held. Read on one machine for private study only: never republished, never deployed.';
/** The days of history the site's own chart asks for (28 Nov 2024 to 20 Dec 2026 when read). The connector asks for no more. */
export const BYMA_HISTORY_DAYS = 752;

/**
 * S&P stopped calculating BYMA's indices on Friday 2026-10-16 and MSCI began on Monday 2026-10-19 (La Nación, Bloomberg
 * Línea and Ámbito, October 2026). BYMA serves both under one symbol: MMSCI goes from 2,848,945.27 to 98,214.66 and GMSCI
 * from 124,245,213.1 to 98,165.4. They are different indices, with different members, so each is its own series here.
 */
export const BYMA_SWITCH_DAY = "2026-10-19";
/** The sessions of the symbol's history that belong to each series: from the switch on, or before it. */
export const BYMA_SPANS: Record<string, "from-switch" | "before-switch"> = {
  "byma.index.merval": "from-switch",
  "byma.index.merval-previo": "before-switch",
  "byma.index.general": "from-switch",
  "byma.index.general-previo": "before-switch",
};

function bymaIndex(symbol: string, key: string, title: string, what: string): SeriesMeta {
  const span = BYMA_SPANS[`byma.index.${key}`] === "before-switch" ? `sessions before ${BYMA_SWITCH_DAY}` : `sessions from ${BYMA_SWITCH_DAY} on`;
  return {
    id: `byma.index.${key}`,
    sourceId: BYMA_SOURCE_ID,
    sourceKey: symbol,
    title,
    // "índice", not "puntos": the guide reads a unit in points as a rate, whose change is measured in points and not in percent.
    unit: "índice",
    frequency: "D",
    formula: `${what}: closing level of each session, field c of the history of symbol ${symbol} that the open BYMADATA site charts, ${span}.`,
    methodology:
      "Published by BYMA, the exchange, on its open site. The site keeps about two years of daily history. The address is the one the site itself calls: BYMA does not document it and can change it. Level as published. S&P calculated the index until 2026-10-16 and MSCI calculates it from 2026-10-19, with other members and another base, and BYMA serves both under one symbol: the sessions before and after are two series.",
    group: "markets",
    role: "published",
    license: BYMA_LICENSE,
    publisher: "BYMA, Bolsas y Mercados Argentinos (uso privado, no redistribuible)",
    termsUrl: BYMA_TERMS,
    datasetUrl: `${BYMA_OPEN}/#/dashboard`,
  };
}

/** The two Merval series of BYMA joined into one, by this project. Nobody publishes it. */
export const MERVAL_SPLICE_SOURCE_ID = "calc-merval-empalmado";
export const MERVAL_SPLICE_ID = "calc.merval-empalmado";
/** The base the press reported for the MSCI Merval. This project takes it as the level at the close of 2026-10-16. */
export const MERVAL_SPLICE_BASE = 100_000;

/**
 * Series whose terms keep them out of anything public. They are never in `PUBLISHED_SERIES`, in the snapshot file of this
 * repository or in a public deploy: a backfill reads them only when asked, and their numbers live in the private bucket.
 */
export const RESTRICTED_SERIES: SeriesMeta[] = [
  bymaIndex("MMSCI", "merval", "Índice MSCI Merval (BYMA, desde el 19/10/2026)", "The MSCI Merval, the name BYMA's open site gives the symbol"),
  bymaIndex("MMSCI", "merval-previo", "Índice S&P Merval (BYMA, hasta el 16/10/2026)", "The S&P Merval, which the same symbol carries for the sessions S&P calculated"),
  bymaIndex("GMSCI", "general", "Índice MSCI BYMA General (desde el 19/10/2026)", "The MSCI BYMA General, the name BYMA's open site gives the symbol"),
  bymaIndex("GMSCI", "general-previo", "Índice General BYMA de S&P (hasta el 16/10/2026)", "The general index S&P calculated for BYMA, which the same symbol carries for those sessions"),
  {
    id: MERVAL_SPLICE_ID,
    sourceId: MERVAL_SPLICE_SOURCE_ID,
    sourceKey: "byma.index.merval-previo+byma.index.merval",
    title: "Merval empalmado (calculado: S&P Merval y MSCI Merval)",
    // "índice", not "puntos": the guide reads a unit in points as a rate, whose change is measured in points and not in percent.
    unit: "índice",
    frequency: "D",
    formula: `Before ${BYMA_SWITCH_DAY}: close of the S&P Merval × ${MERVAL_SPLICE_BASE} / its last close (2026-10-16). From ${BYMA_SWITCH_DAY} on: close of the MSCI Merval.`,
    methodology: `Calculated by this project so that the Merval can be read across the change of index. The two are different indices, with different members: this is an approximation and not a series anyone publishes. It assumes the MSCI Merval stood at ${MERVAL_SPLICE_BASE} at the close of 2026-10-16. The press reported that the new index began with a base of ${MERVAL_SPLICE_BASE}; BYMA's open site does not say on which day. With that base the joined series falls 1.79% on ${BYMA_SWITCH_DAY}, and the index this panel calculates from the leader-panel closes fell 1.92% that day. The levels before ${BYMA_SWITCH_DAY} are rescaled and are not the ones BYMA published; the changes from one session to the next, before and after that day, are the published ones.`,
    group: "markets",
    role: "reconstruction",
    license: `Nobody publishes this number. It inherits the terms of its inputs. ${BYMA_LICENSE}`,
    publisher: "calculada por Ciutatis sobre índices de BYMA (no oficial, uso privado, no redistribuible)",
    termsUrl: BYMA_TERMS,
    datasetUrl: `${BYMA_OPEN}/#/dashboard`,
  },
];

/**
 * Where the snapshot that holds the private series lives in the bucket. `snapshots/panel.json` never has them, so a worker
 * that is not told to serve this file cannot give them out.
 */
export const PRIVATE_PANEL_KEY = "snapshots/panel-private.json";

/** True for a series that may be read in private and not republished. */
export function isRestrictedSeries(series: Pick<SeriesMeta, "sourceId">): boolean {
  return series.sourceId === BYMA_SOURCE_ID || series.sourceId === MERVAL_SPLICE_SOURCE_ID;
}

/** True for a series no public body publishes. The panel marks these wherever their numbers show. */
export function isUnofficialSeries(series: Pick<SeriesMeta, "sourceId">): boolean {
  return (
    series.sourceId === UNOFFICIAL_SOURCE_ID ||
    series.sourceId === MARKET_RELAY_SOURCE_ID ||
    series.sourceId === PANEL_INDEX_SOURCE_ID ||
    series.sourceId === MERVAL_SPLICE_SOURCE_ID ||
    series.sourceId === BOND_YIELD_SOURCE_ID
  );
}

/** Sources the panel can read, with the terms a visitor needs to see. */
export const SOURCES = [
  {
    id: "bcra-monetarias",
    name: "BCRA. Estadísticas monetarias v4",
    license: BCRA_LICENSE,
    url: BCRA_TERMS,
  },
  {
    id: "bcra-cambiarias",
    name: "BCRA. Estadísticas cambiarias v1",
    license: BCRA_LICENSE,
    url: "https://api.bcra.gob.ar/estadisticascambiarias/v1.0/Cotizaciones",
  },
  {
    id: "datosgobar-series",
    name: "Series de Tiempo de datos.gob.ar (SSPM, INDEC, Hacienda, Trabajo)",
    license: SSPM_LICENSE,
    url: SERIES_API,
  },
  {
    id: "sspm-bond-csv",
    name: "SSPM. Títulos públicos (dataset 179)",
    license: SSPM_LICENSE,
    url: "https://datos.gob.ar/dataset/sspm-titulos-publicos-deuda",
  },
  {
    id: "imf-datamapper",
    name: "IMF DataMapper",
    license: "IMF copyright. Cite the IMF.",
    url: "https://www.imf.org/external/datamapper/",
  },
  {
    id: "world-bank",
    name: "World Bank Open Data",
    license: "CC BY 4.0",
    url: "https://data.worldbank.org/country/argentina",
  },
  {
    id: WORLD_BANK_GEM_SOURCE_ID,
    name: "World Bank Global Economic Monitor",
    license: "CC BY 4.0. Cite World Bank, Global Economic Monitor.",
    url: WORLD_BANK_GEM_PAGE,
  },
  {
    id: UNOFFICIAL_SOURCE_ID,
    name: "ArgentinaDatos (no oficial): dólar blue, MEP, CCL y riesgo país",
    license: `${ARGENTINADATOS_LICENSE} It names DolarApi and Ámbito as origins.`,
    url: `${ARGENTINADATOS}/docs/uso.html`,
  },
  {
    id: COMMODITY_SOURCE_ID,
    name: "World Bank Commodity Price Data (The Pink Sheet)",
    license: "CC BY 4.0",
    url: COMMODITY_PAGE,
  },
  {
    id: DEBT_BULLETIN_SOURCE_ID,
    name: "Secretaría de Finanzas. Boletín mensual de deuda",
    license: "Creative Commons Attribution 4.0",
    url: DEBT_BULLETIN_PAGE,
  },
  {
    id: DEBT_QUARTERLY_SOURCE_ID,
    name: "Secretaría de Finanzas. Datos trimestrales de la deuda",
    license: "Creative Commons Attribution 4.0",
    url: DEBT_QUARTERLY_PAGE,
  },
  {
    id: MARKET_RELAY_SOURCE_ID,
    name: "data912 (no oficial): cierres de acciones y bonos",
    license: "No licence stated and no origin named. Shown as relayed, marked unofficial.",
    url: DATA912,
  },
  {
    id: PANEL_INDEX_SOURCE_ID,
    name: "Índice del panel líder, calculado por Ciutatis sobre cierres de data912 (no oficial)",
    license: "Calculated here, equal-weighted, not the S&P Merval. Inputs are unofficial data912 closes with no licence stated.",
    url: DATA912,
  },
  {
    id: BYMA_SOURCE_ID,
    name: "BYMA. Open BYMADATA: índices con 20 minutos de demora (uso privado, sin autorización escrita de BYMA, no redistribuible)",
    license: BYMA_LICENSE,
    url: BYMA_TERMS,
  },
  {
    id: MERVAL_SPLICE_SOURCE_ID,
    name: "Merval empalmado, calculado por Ciutatis sobre el S&P Merval y el MSCI Merval de BYMA (no oficial, uso privado)",
    license: `Calculated here. It assumes the MSCI Merval stood at ${MERVAL_SPLICE_BASE} at the close of 2026-10-16. Inputs are BYMA's, read without written leave from BYMA: for private study on one machine, never republished.`,
    url: BYMA_TERMS,
  },
  {
    id: TREASURY_SOURCE_ID,
    name: "US Department of the Treasury. Daily Treasury Par Yield Curve Rates",
    license: TREASURY_LICENSE,
    url: TREASURY_PAGE,
  },
  {
    id: NYFED_SOURCE_ID,
    name: "Federal Reserve Bank of New York. Reference rates (EFFR, SOFR)",
    license: NYFED_LICENSE,
    url: NYFED_TERMS,
  },
  {
    id: FED_H10_SOURCE_ID,
    name: "Federal Reserve Board. H.10 Foreign Exchange Rates",
    license: "Federal Reserve Board: information on its website is in the public domain. Cite the Board as the source.",
    url: "https://www.federalreserve.gov/disclaimer.htm",
  },
  {
    id: ECB_SOURCE_ID,
    name: "European Central Bank. Euro foreign exchange reference rates",
    license: "ECB reuse policy: free reuse if the data is reproduced accurately, the ECB is cited as the source and any change is stated.",
    url: "https://www.ecb.europa.eu/services/disclaimer/html/index.en.html",
  },
  {
    id: BCB_SOURCE_ID,
    name: "Banco Central do Brasil. Sistema Gerenciador de Séries Temporais (SGS)",
    license: BCB_LICENSE,
    url: BCB_TERMS,
  },
] as const;

const GAP_NET =
  "The BCRA v4 catalog (scanned 2026-12-18) has no separate series for bank reserve requirements in USD, the China swap, or Treasury deposits at the BCRA. This definition is shown with its formula and without a number.";

const UNOFFICIAL_NOTE = "No public body publishes this number.";

export const DEFINITIONS: DefinitionRecord[] = [
  def("reserves.gross", "reserves", "Reservas brutas", "Stock of BCRA variable 1.", "bcra.monetarias.1", "published", null),
  def("reserves.ex-deg-2009", "reserves", "Reservas excluidas DEG 2009", "Stock of BCRA variable 74, under that published name.", "bcra.monetarias.74", "published", null),
  def("reserves.gold-fx", "reserves", "Oro, divisas y colocaciones (variable 75)", "Stock of BCRA variable 75.", "bcra.monetarias.75", "published", null),
  def("reserves.gold-fx-1245", "reserves", "Oro, divisas y colocaciones (variable 1245)", "Stock of BCRA variable 1245. A different published line from variable 75.", "bcra.monetarias.1245", "published", null),
  def("reserves.fx-swap", "reserves", "Pase pasivo en dólares con el exterior", "Stock of BCRA variable 76.", "bcra.monetarias.76", "published", null),
  def("reserves.deg-2009", "reserves", "Asignaciones de DEG de 2009", "Stock of BCRA variable 83.", "bcra.monetarias.83", "published", null),
  def("reserves.bopreal-line", "reserves", "LEBAC, LEDIV y BOPREAL", "Stock of BCRA variable 158. One published series for three names.", "bcra.monetarias.158", "published", null),
  def("reserves.net.market", "reserves", "Reservas netas (reconstrucción de mercado)", "Gross reserves minus reserve requirements, the China swap, repo liabilities, Treasury deposits, and BOPREAL.", null, "unavailable", GAP_NET),
  def("reserves.net.imf", "reserves", "Reservas netas (definición FMI)", "The subtraction written in the program technical memorandum. It is not a DataMapper series.", null, "unavailable", "No open BCRA or IMF series with this name was found on 2026-12-18."),
  def("reserves.super-net", "reserves", "Reservas súper netas", "A stricter analyst subtraction than net reserves.", null, "unavailable", "No open reproducible source. Analyst posts are not a data source."),
  def("fx.retail", "fx", "Dólar minorista vendedor", "BCRA variable 4.", "bcra.monetarias.4", "published", null),
  def("fx.wholesale", "fx", "Dólar mayorista de referencia", "BCRA variable 5.", "bcra.monetarias.5", "published", null),
  def("fx.reference", "fx", "Cotización de referencia USD", "BCRA estadisticas cambiarias, USD tipoCotizacion.", "bcra.cambiarias.USD", "published", null),
  def("fx.gap", "fx", "Brecha minorista / mayorista", "Variable 4 divided by variable 5, minus 1, on days when both exist.", null, "reconstruction", null),
  def("fx.mep", "fx", "Dólar MEP", `Implicit exchange rate from bond settlement in pesos and dollars. Selling price relayed by ArgentinaDatos. ${UNOFFICIAL_NOTE}`, "ad.dolar.mep", "published", null),
  def("fx.ccl", "fx", "Dólar CCL", `Implicit cable exchange rate. Selling price relayed by ArgentinaDatos. ${UNOFFICIAL_NOTE}`, "ad.dolar.ccl", "published", null),
  def("fx.blue", "fx", "Dólar blue", `Informal retail quote. Selling price relayed by ArgentinaDatos. ${UNOFFICIAL_NOTE}`, "ad.dolar.blue", "published", null),
  def("fx.gap.blue", "fx", "Brecha blue / mayorista", "Blue selling price divided by BCRA variable 5, minus 1. One side is not official.", null, "reconstruction", null),
  def("fx.gap.ccl", "fx", "Brecha CCL / mayorista", "CCL selling price divided by BCRA variable 5, minus 1. One side is not official.", null, "reconstruction", null),
  def("fx.card", "fx", "Dólar tarjeta", `Official retail rate plus the taxes charged on card purchases in foreign currency. Selling price relayed by ArgentinaDatos. ${UNOFFICIAL_NOTE}`, "ad.dolar.tarjeta", "published", null),
  def("fx.crypto", "fx", "Dólar cripto", `Exchange rate implied by the peso price of dollar stablecoins. Selling price relayed by ArgentinaDatos, which does not say which coin or exchanges. ${UNOFFICIAL_NOTE}`, "ad.dolar.cripto", "published", null),
  def("fx.futures", "fx", "Dólar futuro", "Futures prices.", null, "unavailable", "No open futures API with a verified license."),
  def("fx.reer", "fx", "Tipo de cambio real multilateral", "SSPM series 116.4_TCRZE_2015_D_36_4. Published base 17 Dec 2015 = 100.", "sspm.116.4_TCRZE_2015_D_36_4", "published", null),
  def("fx.reer.rebased", "fx", "Tipo de cambio real, otro año base", "Index(t) / average(index in the selected year) × 100. The stored series does not change.", null, "reconstruction", null),
  def("fx.risk", "fx", "Riesgo país", `Sovereign spread in basis points, relayed by ArgentinaDatos from Ámbito. The API does not name the index. ${UNOFFICIAL_NOTE}`, "ad.riesgo-pais", "published", null),
  def("fiscal.primary", "fiscal", "Resultado primario", "IMIG primary balance, millions of current pesos.", "sspm.452.3_RESULTADO_RIO_0_M_18_54", "published", null),
  def("fiscal.financial", "fiscal", "Resultado financiero", "IMIG financial balance, millions of current pesos.", "sspm.452.3_RESULTADO_ERO_0_M_20_25", "published", null),
  def("fiscal.interest-net", "fiscal", "Intereses netos", "IMIG net interest, millions of current pesos. This is the published name, not a split of paid versus capitalized interest.", "sspm.452.3_INTERESES_TOS_0_M_15_62", "published", null),
  def("fiscal.interest-paid", "fiscal", "Intereses pagados", "Cash interest paid.", null, "unavailable", "IMIG does not publish this split next to net interest."),
  def("fiscal.interest-capitalized", "fiscal", "Intereses capitalizados", "Capitalized interest, below the line.", null, "unavailable", "Not a separate IMIG series in the connected catalog."),
  def("fiscal.ex-privatizations", "fiscal", "Primario sin privatizaciones", "Primary balance excluding privatization receipts.", null, "unavailable", "IMIG does not publish that exclusion as its own series."),
  def("fiscal.debt-stock-change", "fiscal", "Variación del stock de deuda", "Change in the gross debt stock, as a contrast to the fiscal balance. Row IV of sheet A.4 of the monthly debt bulletin, in millions of US dollars: it includes the valuation effect of the exchange rate and CER, so it is not the deficit.", "sfin.debt.flow.total", "published", null),
  def("debt.stock.gross", "debt", "Deuda bruta", "Gross debt of the central administration, row A of sheet A.1 of the monthly debt bulletin. Millions of US dollars at the month-end exchange rate, so peso debt moves with the exchange rate. Monthly since January 2019.", "sfin.debt.gross", "published", null),
  def("debt.capitalization", "debt", "Intereses capitalizados", "Interest added to principal instead of paid in cash, sheet A.4 of the monthly debt bulletin. It is how zero-coupon peso bills and bonds accrue.", "sfin.debt.flow.capitalization", "published", null),
  def("debt.stock.net", "debt", "Deuda neta de intrasector público", "Gross debt minus intra-public holdings.", null, "unavailable", "No open series."),
  def("debt.stock.consolidated", "debt", "Deuda consolidada Tesoro + BCRA", "Treasury plus BCRA, net of intra-public holdings.", null, "unavailable", "No open series."),
  def("debt.rollover", "debt", "Rollover de licitaciones", "Allotted amount divided by maturing amount. The ratio changes if same-day bond payments are included.", null, "unavailable", "The Treasury publishes every placement since 2021, but not the maturity each one covers, the amount bid or the cut rate. The auctions widget reads the rollover by month instead: Treasury borrowing divided by amortisation paid."),
  def("debt.yields", "debt", "Curva de yields publicados", "Yield columns of SSPM dataset 179 (MERVAL tickers in that file).", null, "published", "AL30, GD30, and TX26 are not columns of this file. This is not today's sovereign curve. AL30 and GD30 closing prices in pesos come from data912, an unofficial relay: prices, not yields. The yields of AL30 and GD30 in dollars (calc.tir.al30, calc.tir.gd30) are calculated by this panel from their dollar closes and their terms, and are not official."),
  def("activity.emae", "activity", "EMAE desestacionalizado", "Seasonally adjusted EMAE, base 2004.", "sspm.143.3_NO_PR_2004_A_31", "published", null),
  def("activity.gdp.imf", "activity", "Crecimiento del PIB real (FMI)", "IMF NGDP_RPCH for ARG.", "imf.NGDP_RPCH.ARG", "published", null),
  def("activity.gdp.wb", "activity", "Crecimiento del PIB real (Banco Mundial)", "World Bank NY.GDP.MKTP.KD.ZG for ARG.", "wb.NY.GDP.MKTP.KD.ZG.ARG", "published", null),
  def("activity.emae.original", "activity", "EMAE, serie original", "EMAE without seasonal adjustment, base 2004.", "sspm.143.3_NO_PR_2004_A_21", "published", null),
  def("activity.ipi", "activity", "IPI manufacturero", "Industrial production index, original series.", "sspm.453.1_SERIE_ORIGNAL_0_0_14_46", "published", null),
  def("activity.isac", "activity", "ISAC construcción", "Construction activity indicator, seasonally adjusted.", "sspm.33.2_ISAC_SIN_EDAD_0_M_23_56", "published", null),
  def("activity.gdp.level", "activity", "PIB trimestral a precios de 2004", "Quarterly GDP at 2004 prices.", "sspm.4.2_OGP_2004_T_17", "published", null),
  def("activity.gdp.usd", "activity", "PIB en dólares corrientes", "World Bank NY.GDP.MKTP.CD for ARG. Converted by the World Bank at its own exchange rate.", "wb.NY.GDP.MKTP.CD.ARG", "published", null),
  def("prices.cpi.monthly", "prices", "Inflación mensual", "BCRA variable 27. Monthly change of the national CPI.", "bcra.monetarias.27", "published", null),
  def("prices.cpi.yoy", "prices", "Inflación interanual", "BCRA variable 28. Twelve-month change of the national CPI.", "bcra.monetarias.28", "published", null),
  def("prices.cpi.index", "prices", "IPC nacional, nivel general", "INDEC index, December 2016 = 100. Starts in December 2016.", "sspm.148.3_INIVELNAL_DICI_M_26", "published", null),
  def("prices.cpi.core", "prices", "IPC núcleo", "INDEC core index, December 2016 = 100.", "sspm.148.3_INUCLEONAL_DICI_M_19", "published", null),
  def("prices.cpi.regulated", "prices", "IPC regulados", "INDEC regulated-prices index, December 2016 = 100.", "sspm.148.3_IREGULANAL_DICI_M_22", "published", null),
  def("prices.cpi.seasonal", "prices", "IPC estacionales", "INDEC seasonal-prices index.", null, "unavailable", "The national seasonal index did not come back with an unambiguous id in the 2026-12-18 search."),
  def("prices.expected", "prices", "Inflación esperada a 12 meses", "BCRA variable 29, median of the REM survey. An expectation, not a measured price change.", "bcra.monetarias.29", "published", null),
  def("prices.cer", "prices", "CER", "BCRA variable 30. Daily coefficient built from the CPI.", "bcra.monetarias.30", "published", null),
  def("prices.uva", "prices", "UVA", "BCRA variable 31. Daily unit that follows the CER.", "bcra.monetarias.31", "published", null),
  def("money.base", "money", "Base monetaria", "BCRA variable 15.", "bcra.monetarias.15", "published", null),
  def("money.m2", "money", "M2", "BCRA variable 109.", "bcra.monetarias.109", "published", null),
  def("money.badlar", "money", "BADLAR de bancos privados", "BCRA variable 7, nominal annual rate.", "bcra.monetarias.7", "published", null),
  def("money.tamar", "money", "TAMAR de bancos privados", "BCRA variable 44, nominal annual rate. Starts on 2024-10-01.", "bcra.monetarias.44", "published", null),
  def("money.policy-rate", "money", "Tasa de política monetaria", "BCRA variable 160. The series ends on 2025-07-10.", "bcra.monetarias.160", "published", null),
  def("money.real-rate", "money", "Tasa real", "A nominal rate minus an inflation measure. The result changes with the rate and the inflation window chosen.", null, "reconstruction", null),
  def("money.remunerated", "money", "Pasivos remunerados del BCRA", "Pases pasivos (variable 152) plus LELIQ and NOTALQ (variable 155).", null, "reconstruction", null),
  def("external.exports", "external", "Exportaciones", "INDEC, Intercambio Comercial Argentino, millions of USD.", "sspm.74.3_IET_0_M_16", "published", null),
  def("external.imports", "external", "Importaciones", "INDEC, Intercambio Comercial Argentino, millions of USD.", "sspm.74.3_IIT_0_M_25", "published", null),
  def("external.balance", "external", "Saldo comercial", "Exports minus imports in the months when both exist.", null, "reconstruction", null),
  def("external.current-account", "external", "Cuenta corriente (% del PIB)", "World Bank BN.CAB.XOKA.GD.ZS for ARG.", "wb.BN.CAB.XOKA.GD.ZS.ARG", "published", null),
  def("social.unemployment", "social", "Tasa de desocupación (EPH)", "INDEC, EPH continua, quarterly. Published as a proportion.", "sspm.42.3_EPH_PUNTUATAL_0_M_30", "published", null),
  def("social.unemployment.ilo", "social", "Desocupación (estimación OIT, Banco Mundial)", "World Bank SL.UEM.TOTL.ZS. A modeled estimate, not the EPH number.", "wb.SL.UEM.TOTL.ZS.ARG", "published", null),
  def("social.poverty", "social", "Pobreza (EPH)", "INDEC, share of people below the poverty line, half-yearly.", "sspm.64.2_POBLACION_NUA_0_0_34_74", "published", null),
  def("social.poverty.odsa", "social", "Pobreza (ODSA-UCA)", "A private survey with its own basket and sample.", null, "unavailable", "ODSA is not an open API verified in this pass."),
  def("social.wages", "social", "Índice de salarios", "INDEC wage index, October 2016 = 100.", "sspm.149.1_TL_INDIIOS_OCTU_0_21", "published", null),
  def("social.ripte", "social", "RIPTE", "Average taxable wage of stable workers, current pesos.", "sspm.158.1_REPTE_0_0_5", "published", null),
  def("social.real-wage", "social", "Salario real", "A wage series divided by a price index. The result changes with the deflator chosen.", null, "reconstruction", null),
];

function def(
  id: string,
  group: DefinitionRecord["group"],
  title: string,
  formula: string,
  seriesId: string | null,
  role: DefinitionRecord["role"],
  gap: string | null,
): DefinitionRecord {
  const series = seriesId ? PUBLISHED_SERIES.find((item) => item.id === seriesId) : undefined;
  return {
    id,
    group,
    title,
    formula,
    seriesId,
    role,
    publisher: series?.publisher ?? "—",
    license: series?.license ?? "—",
    datasetUrl: series?.datasetUrl ?? "",
    gap,
  };
}

export const FLOW_SERIES_IDS = [
  "bcra.monetarias.78",
  "bcra.monetarias.79",
  "bcra.monetarias.80",
  "bcra.monetarias.81",
  "bcra.monetarias.82",
] as const;

/** Stock lines the bridge may subtract. Alternate totals (74, 75, 1245) stay beside the waterfall. */
export const BRIDGE_SUBTRACT_IDS = ["bcra.monetarias.76", "bcra.monetarias.83", "bcra.monetarias.158"] as const;

export const BRIDGE_ALTERNATE_IDS = ["bcra.monetarias.74", "bcra.monetarias.75", "bcra.monetarias.1245"] as const;

export const DOCUMENTS = [
  {
    id: "bcra.communications-search",
    sourceId: "bcra-communications",
    title: "Buscador de comunicaciones del BCRA",
    url: "https://www.bcra.gob.ar/SistemasFinancierosYdePagos/Buscador_de_comunicaciones.asp",
    note: "The search page responded HTTP 200 on 2026-12-18. No JSON index was found, so communications are not linked to series yet.",
    affects: ["bcra.monetarias.1", "bcra.monetarias.4", "bcra.monetarias.5", "bcra.monetarias.76", "bcra.monetarias.81"],
  },
];

export function seriesById(id: string): SeriesMeta | undefined {
  return PUBLISHED_SERIES.find((series) => series.id === id) ?? RESTRICTED_SERIES.find((series) => series.id === id);
}

export function definitionsFor(group?: DefinitionRecord["group"]): DefinitionRecord[] {
  if (!group) return DEFINITIONS;
  return DEFINITIONS.filter((item) => item.group === group);
}
