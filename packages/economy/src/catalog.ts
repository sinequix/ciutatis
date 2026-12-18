import type { DefinitionRecord, SeriesMeta } from "./types.js";

const BCRA_TERMS = "https://api.bcra.gob.ar/estadisticas/v4.0/Monetarias";
const BCRA_LICENSE = "BCRA public statistics. Cite the BCRA. The JSON has no license field.";
const SSPM = "Subsecretaría de Programación Macroeconómica";
const SSPM_LICENSE = "Creative Commons Attribution 4.0";
const SERIES_API = "https://apis.datos.gob.ar/series/api/";

function bcra(id: number, title: string, unit: string, group: SeriesMeta["group"], formula: string): SeriesMeta {
  return {
    id: `bcra.monetarias.${id}`,
    sourceId: "bcra-monetarias",
    sourceKey: String(id),
    title,
    unit,
    frequency: "D",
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
): SeriesMeta {
  return {
    id: `sspm.${sourceKey}`,
    sourceId: "datosgobar-series",
    sourceKey,
    title,
    unit,
    frequency,
    formula: `Published series ${sourceKey} on the Series de Tiempo API.`,
    methodology: "Value as published by SSPM through datos.gob.ar. Nominal pesos are not inflation-adjusted.",
    group,
    role: "published",
    license: SSPM_LICENSE,
    publisher: SSPM,
    termsUrl: "https://datosgobar.github.io/series-tiempo-ar-api/",
    datasetUrl: `${SERIES_API}series/?ids=${sourceKey}&metadata=full`,
  };
}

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
];

const GAP_NET =
  "The BCRA v4 catalog (scanned 2026-12-18) has no separate series for bank reserve requirements in USD, the China swap, or Treasury deposits at the BCRA. This definition is shown with its formula and without a number.";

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
  def("fx.mep", "fx", "Dólar MEP", "Implicit exchange rate from bond settlement in pesos and dollars.", null, "unavailable", "No official open API. Third-party quote sites were not connected."),
  def("fx.ccl", "fx", "Dólar CCL", "Implicit cable exchange rate.", null, "unavailable", "No official open API. Third-party quote sites were not connected."),
  def("fx.blue", "fx", "Dólar blue", "Informal retail quote.", null, "unavailable", "No official series."),
  def("fx.futures", "fx", "Dólar futuro", "Futures prices.", null, "unavailable", "No open futures API with a verified license."),
  def("fx.reer", "fx", "Tipo de cambio real multilateral", "SSPM series 116.4_TCRZE_2015_D_36_4. Published base 17 Dec 2015 = 100.", "sspm.116.4_TCRZE_2015_D_36_4", "published", null),
  def("fx.reer.rebased", "fx", "Tipo de cambio real, otro año base", "Index(t) / average(index in the selected year) × 100. The stored series does not change.", null, "reconstruction", null),
  def("fx.risk", "fx", "Riesgo país", "EMBI or a published sovereign spread.", null, "unavailable", "EMBI is proprietary. datos.gob.ar search did not return an open country-risk index."),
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
