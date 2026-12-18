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
    title: "GDP growth (annual %)",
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
  worldBank("NY.GDP.MKTP.CD", "GDP (current US$)", "USD corrientes", "activity"),
  worldBank("NY.GDP.PCAP.CD", "GDP per capita (current US$)", "USD corrientes", "activity"),

  // External sector.
  sspm("74.3_IET_0_M_16", "Exportaciones totales", "millones de USD", "M", "external", INDEC),
  sspm("74.3_IIT_0_M_25", "Importaciones totales", "millones de USD", "M", "external", INDEC),
  worldBank("NE.IMP.GNFS.ZS", "Imports of goods and services (% of GDP)", "porcentaje del PIB", "external"),
  worldBank("BN.CAB.XOKA.GD.ZS", "Current account balance (% of GDP)", "porcentaje del PIB", "external"),

  // Labour, wages and poverty.
  sspm("42.3_EPH_PUNTUATAL_0_M_30", "Tasa de desocupación", "proporción de la PEA", "Q", "social", INDEC),
  sspm("44.2_ECTET_0_T_30", "Tasa de empleo", "proporción de la población", "Q", "social", INDEC),
  sspm("64.2_POBLACION_NUA_0_0_34_74", "Población bajo la línea de pobreza", "proporción de la población", "S", "social", INDEC),
  sspm("150.1_LA_POBREZA_0_D_13", "Línea de pobreza (canasta básica total, adulto equivalente)", "pesos corrientes", "M", "social", INDEC),
  sspm("158.1_REPTE_0_0_5", "RIPTE", "pesos corrientes", "M", "social", "Secretaría de Trabajo, Empleo y Seguridad Social"),
  sspm("149.1_TL_INDIIOS_OCTU_0_21", "Índice de salarios", "índice oct-2016=100", "M", "social", INDEC),
  worldBank("SL.UEM.TOTL.ZS", "Unemployment, total (% of total labor force, modeled ILO estimate)", "porcentaje", "social"),
  worldBank("SI.POV.GINI", "Gini index", "índice 0-100", "social"),
  worldBank("SP.POP.TOTL", "Population, total", "personas", "social"),
  relayed("dolar.blue", "cotizaciones/dolares/blue", "Dólar blue (venta)", "ARS por USD", "Informal retail quote, selling price. The buying price is not stored. The relay gives whole pesos, so the series moves in steps of 5% or more before 2018 and reads 4 from January to October 2011. It has a row for every calendar day, and a weekend repeats the last quote.", "DolarApi", DOLLAR_DOCS),
  relayed("dolar.mep", "cotizaciones/dolares/bolsa", "Dólar MEP (venta)", "ARS por USD", "Exchange rate implied by buying a bond in pesos and selling it in dollars locally, selling price. The API calls it bolsa. It has a row for every calendar day, and a weekend repeats the last quote.", "DolarApi", DOLLAR_DOCS),
  relayed("dolar.ccl", "cotizaciones/dolares/contadoconliqui", "Dólar contado con liquidación (venta)", "ARS por USD", "Exchange rate implied by buying a security in pesos and selling it in dollars abroad, selling price. It has a row for every calendar day, and a weekend repeats the last quote.", "DolarApi", DOLLAR_DOCS),
  relayed("riesgo-pais", "finanzas/indices/riesgo-pais", "Riesgo país", "puntos básicos", "Sovereign spread over US Treasuries, in basis points, as relayed. The API does not say which index it is.", "Ámbito", "get-finanzas-indices-riesgo-pais"),
];

/** True for a series no public body publishes. The panel marks these wherever their numbers show. */
export function isUnofficialSeries(series: Pick<SeriesMeta, "sourceId">): boolean {
  return series.sourceId === UNOFFICIAL_SOURCE_ID;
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
    id: UNOFFICIAL_SOURCE_ID,
    name: "ArgentinaDatos (no oficial): dólar blue, MEP, CCL y riesgo país",
    license: `${ARGENTINADATOS_LICENSE} It names DolarApi and Ámbito as origins.`,
    url: `${ARGENTINADATOS}/docs/uso.html`,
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
  def("fx.card", "fx", "Dólar tarjeta y dólar cripto", "Retail rate with taxes for card purchases, and the rate implied by stablecoin prices.", null, "unavailable", "ArgentinaDatos relays both. They were not connected: the request was for blue, MEP, CCL and country risk."),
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
  def("fiscal.debt-stock-change", "fiscal", "Variación del stock de deuda", "Change in the public debt stock, as a contrast to the fiscal balance.", null, "unavailable", "No open debt-stock series was connected in this pass."),
  def("debt.stock.gross", "debt", "Deuda bruta", "Gross public debt stock.", null, "unavailable", "No open stock file was connected. The SSPM bond CSV is prices and yields, not the stock."),
  def("debt.stock.net", "debt", "Deuda neta de intrasector público", "Gross debt minus intra-public holdings.", null, "unavailable", "No open series."),
  def("debt.stock.consolidated", "debt", "Deuda consolidada Tesoro + BCRA", "Treasury plus BCRA, net of intra-public holdings.", null, "unavailable", "No open series."),
  def("debt.rollover", "debt", "Rollover de licitaciones", "Allotted amount divided by maturing amount. The ratio changes if same-day bond payments are included.", null, "unavailable", "No auction microdata file was found in this pass."),
  def("debt.yields", "debt", "Curva de yields publicados", "Yield columns of SSPM dataset 179 (MERVAL tickers in that file).", null, "published", "AL30, GD30, and TX26 are not columns of this file. This is not today's sovereign curve."),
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
  return PUBLISHED_SERIES.find((series) => series.id === id);
}

export function definitionsFor(group?: DefinitionRecord["group"]): DefinitionRecord[] {
  if (!group) return DEFINITIONS;
  return DEFINITIONS.filter((item) => item.group === group);
}
