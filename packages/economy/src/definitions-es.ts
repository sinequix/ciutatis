const GAP_NET_ES =
  "El catálogo v4 del BCRA (relevado el 2026-12-18) no tiene series separadas para los encajes bancarios en USD, el swap con China ni los depósitos del Tesoro en el BCRA. Esta definición se muestra con su fórmula y sin un número.";

const UNOFFICIAL_NOTE_ES = "Ningún organismo público publica este número.";

/** Spanish text of each definition's formula and gap, by definition id. The English text stays in catalog.ts. */
export const DEFINITION_TEXT_ES: Record<string, { formula: string; gap: string | null }> = {
  "reserves.gross": { formula: "Stock de la variable 1 del BCRA.", gap: null },
  "reserves.ex-deg-2009": { formula: "Stock de la variable 74 del BCRA, con ese nombre publicado.", gap: null },
  "reserves.gold-fx": { formula: "Stock de la variable 75 del BCRA.", gap: null },
  "reserves.gold-fx-1245": { formula: "Stock de la variable 1245 del BCRA. Es una línea publicada distinta de la variable 75.", gap: null },
  "reserves.fx-swap": { formula: "Stock de la variable 76 del BCRA.", gap: null },
  "reserves.deg-2009": { formula: "Stock de la variable 83 del BCRA.", gap: null },
  "reserves.bopreal-line": { formula: "Stock de la variable 158 del BCRA. Una sola serie publicada para tres nombres.", gap: null },
  "reserves.net.market": {
    formula: "Reservas brutas menos encajes, swap con China, pasivos por pases, depósitos del Tesoro y BOPREAL.",
    gap: GAP_NET_ES,
  },
  "reserves.net.imf": {
    formula: "La resta escrita en el memorando técnico del programa. No es una serie de DataMapper.",
    gap: "El 2026-12-18 no se encontró ninguna serie abierta del BCRA ni del FMI con este nombre.",
  },
  "reserves.super-net": {
    formula: "Una resta de analistas más estricta que la de las reservas netas.",
    gap: "No hay una fuente abierta reproducible. Las publicaciones de analistas no son una fuente de datos.",
  },
  "fx.retail": { formula: "Variable 4 del BCRA.", gap: null },
  "fx.wholesale": { formula: "Variable 5 del BCRA.", gap: null },
  "fx.reference": { formula: "Estadísticas cambiarias del BCRA, USD tipoCotizacion.", gap: null },
  "fx.gap": { formula: "Variable 4 dividida por la variable 5, menos 1, en los días en que existen ambas.", gap: null },
  "fx.mep": {
    formula: `Tipo de cambio implícito en la liquidación de bonos en pesos y en dólares. Precio de venta retransmitido por ArgentinaDatos. ${UNOFFICIAL_NOTE_ES}`,
    gap: null,
  },
  "fx.ccl": {
    formula: `Tipo de cambio cable implícito. Precio de venta retransmitido por ArgentinaDatos. ${UNOFFICIAL_NOTE_ES}`,
    gap: null,
  },
  "fx.blue": {
    formula: `Cotización minorista informal. Precio de venta retransmitido por ArgentinaDatos. ${UNOFFICIAL_NOTE_ES}`,
    gap: null,
  },
  "fx.gap.blue": {
    formula: "Precio de venta del blue dividido por la variable 5 del BCRA, menos 1. Uno de los dos lados no es oficial.",
    gap: null,
  },
  "fx.gap.ccl": {
    formula: "Precio de venta del CCL dividido por la variable 5 del BCRA, menos 1. Uno de los dos lados no es oficial.",
    gap: null,
  },
  "fx.card": {
    formula: `Tipo de cambio minorista oficial más los impuestos que se cobran en las compras con tarjeta en moneda extranjera. Precio de venta retransmitido por ArgentinaDatos. ${UNOFFICIAL_NOTE_ES}`,
    gap: null,
  },
  "fx.crypto": {
    formula: `Tipo de cambio implícito en el precio en pesos de las stablecoins en dólares. Precio de venta retransmitido por ArgentinaDatos, que no indica qué moneda ni qué casas de cambio. ${UNOFFICIAL_NOTE_ES}`,
    gap: null,
  },
  "fx.futures": {
    formula: "Precios de futuros.",
    gap: "No hay una API abierta de futuros con licencia verificada.",
  },
  "fx.reer": {
    formula: "Serie 116.4_TCRZE_2015_D_36_4 de la SSPM. Base publicada: 17 dic 2015 = 100.",
    gap: null,
  },
  "fx.reer.rebased": {
    formula: "Índice(t) / promedio(índice en el año elegido) × 100. La serie almacenada no cambia.",
    gap: null,
  },
  "fx.risk": {
    formula: `Spread soberano en puntos básicos, retransmitido por ArgentinaDatos desde Ámbito. La API no nombra el índice. ${UNOFFICIAL_NOTE_ES}`,
    gap: null,
  },
  "fiscal.primary": { formula: "Resultado primario del IMIG, en millones de pesos corrientes.", gap: null },
  "fiscal.financial": { formula: "Resultado financiero del IMIG, en millones de pesos corrientes.", gap: null },
  "fiscal.interest-net": {
    formula: "Intereses netos del IMIG, en millones de pesos corrientes. Es el nombre publicado, no una división entre intereses pagados y capitalizados.",
    gap: null,
  },
  "fiscal.interest-paid": {
    formula: "Intereses pagados en efectivo.",
    gap: "El IMIG no publica esta división junto a los intereses netos.",
  },
  "fiscal.interest-capitalized": {
    formula: "Intereses capitalizados, por debajo de la línea.",
    gap: "No es una serie separada del IMIG en el catálogo conectado.",
  },
  "fiscal.ex-privatizations": {
    formula: "Resultado primario sin los ingresos por privatizaciones.",
    gap: "El IMIG no publica esa exclusión como serie propia.",
  },
  "fiscal.debt-stock-change": {
    formula: "Variación del stock de deuda bruta, como contraste con el resultado fiscal. Fila IV de la hoja A.4 del boletín mensual de la deuda, en millones de dólares: incluye el efecto de valuación del tipo de cambio y del CER, por lo que no es el déficit.",
    gap: null,
  },
  "debt.stock.gross": {
    formula: "Deuda bruta de la administración central, fila A de la hoja A.1 del boletín mensual de la deuda. Millones de dólares al tipo de cambio de fin de mes, por lo que la deuda en pesos se mueve con el tipo de cambio. Mensual desde enero de 2019.",
    gap: null,
  },
  "debt.capitalization": {
    formula: "Intereses sumados al capital en lugar de pagarse en efectivo, hoja A.4 del boletín mensual de la deuda. Es la forma en que se devengan las letras y los bonos en pesos cupón cero.",
    gap: null,
  },
  "debt.stock.net": {
    formula: "Deuda bruta menos las tenencias intra sector público.",
    gap: "No hay una serie abierta.",
  },
  "debt.stock.consolidated": {
    formula: "Tesoro más BCRA, neto de las tenencias intra sector público.",
    gap: "No hay una serie abierta.",
  },
  "debt.rollover": {
    formula: "Monto adjudicado dividido por el monto que vence. El cociente cambia si se incluyen los pagos de bonos del mismo día.",
    gap: "El Tesoro publica todas las colocaciones desde 2021, pero no el vencimiento que cubre cada una, el monto ofertado ni la tasa de corte. El widget de licitaciones lee en cambio el rollover por mes: endeudamiento del Tesoro dividido por amortizaciones pagadas.",
  },
  "debt.yields": {
    formula: "Columnas de rendimientos del dataset 179 de la SSPM (tickers del MERVAL en ese archivo).",
    gap: "AL30, GD30 y TX26 no son columnas de este archivo. No es la curva soberana de hoy. Los precios de cierre en pesos del AL30 y el GD30 provienen de data912, un servicio de retransmisión no oficial: son precios, no rendimientos. La TIR en dólares del AL30 y del GD30 (calc.tir.al30, calc.tir.gd30) la calcula este panel con su cierre en dólares y sus condiciones de emisión, y no es oficial.",
  },
  "activity.emae": { formula: "EMAE desestacionalizado, base 2004.", gap: null },
  "activity.gdp.imf": { formula: "NGDP_RPCH del FMI para ARG.", gap: null },
  "activity.gdp.wb": { formula: "NY.GDP.MKTP.KD.ZG del Banco Mundial para ARG.", gap: null },
  "activity.emae.original": { formula: "EMAE sin ajuste estacional, base 2004.", gap: null },
  "activity.ipi": { formula: "Índice de producción industrial, serie original.", gap: null },
  "activity.isac": { formula: "Indicador sintético de la actividad de la construcción, desestacionalizado.", gap: null },
  "activity.gdp.level": { formula: "PIB trimestral a precios de 2004.", gap: null },
  "activity.gdp.usd": {
    formula: "NY.GDP.MKTP.CD del Banco Mundial para ARG. Convertido por el Banco Mundial a su propio tipo de cambio.",
    gap: null,
  },
  "prices.cpi.monthly": { formula: "Variable 27 del BCRA. Variación mensual del IPC nacional.", gap: null },
  "prices.cpi.yoy": { formula: "Variable 28 del BCRA. Variación a doce meses del IPC nacional.", gap: null },
  "prices.cpi.index": { formula: "Índice del INDEC, diciembre de 2016 = 100. Comienza en diciembre de 2016.", gap: null },
  "prices.cpi.core": { formula: "Índice núcleo del INDEC, diciembre de 2016 = 100.", gap: null },
  "prices.cpi.regulated": { formula: "Índice de precios regulados del INDEC, diciembre de 2016 = 100.", gap: null },
  "prices.cpi.seasonal": {
    formula: "Índice de precios estacionales del INDEC.",
    gap: "La búsqueda del 2026-12-18 no devolvió un id inequívoco para el índice estacional nacional.",
  },
  "prices.expected": {
    formula: "Variable 29 del BCRA, mediana de la encuesta REM. Una expectativa, no una variación de precios medida.",
    gap: null,
  },
  "prices.cer": { formula: "Variable 30 del BCRA. Coeficiente diario construido a partir del IPC.", gap: null },
  "prices.uva": { formula: "Variable 31 del BCRA. Unidad diaria que sigue al CER.", gap: null },
  "money.base": { formula: "Variable 15 del BCRA.", gap: null },
  "money.m2": { formula: "Variable 109 del BCRA.", gap: null },
  "money.badlar": { formula: "Variable 7 del BCRA, tasa nominal anual.", gap: null },
  "money.tamar": { formula: "Variable 44 del BCRA, tasa nominal anual. Comienza el 2024-10-01.", gap: null },
  "money.policy-rate": { formula: "Variable 160 del BCRA. La serie termina el 2025-07-10.", gap: null },
  "money.real-rate": {
    formula: "Una tasa nominal menos una medida de inflación. El resultado cambia con la tasa y con la ventana de inflación elegidas.",
    gap: null,
  },
  "money.remunerated": {
    formula: "Pases pasivos (variable 152) más LELIQ y NOTALQ (variable 155).",
    gap: null,
  },
  "external.exports": { formula: "INDEC, Intercambio Comercial Argentino, millones de USD.", gap: null },
  "external.imports": { formula: "INDEC, Intercambio Comercial Argentino, millones de USD.", gap: null },
  "external.balance": { formula: "Exportaciones menos importaciones en los meses en que existen ambas.", gap: null },
  "external.current-account": { formula: "BN.CAB.XOKA.GD.ZS del Banco Mundial para ARG.", gap: null },
  "social.unemployment": { formula: "INDEC, EPH continua, trimestral. Publicada como proporción.", gap: null },
  "social.unemployment.ilo": {
    formula: "SL.UEM.TOTL.ZS del Banco Mundial. Una estimación modelada, no el número de la EPH.",
    gap: null,
  },
  "social.poverty": {
    formula: "INDEC, proporción de personas por debajo de la línea de pobreza, semestral.",
    gap: null,
  },
  "social.poverty.odsa": {
    formula: "Una encuesta privada con su propia canasta y su propia muestra.",
    gap: "ODSA no es una API abierta verificada en esta pasada.",
  },
  "social.wages": { formula: "Índice de salarios del INDEC, octubre de 2016 = 100.", gap: null },
  "social.ripte": { formula: "Remuneración imponible promedio de los trabajadores estables, en pesos corrientes.", gap: null },
  "social.real-wage": {
    formula: "Una serie de salarios dividida por un índice de precios. El resultado cambia con el deflactor elegido.",
    gap: null,
  },
};

/**
 * Spanish text of the formula of a series that has no definition of its own, by series id. It is read after
 * DEFINITION_TEXT_ES. A series with no text in either keeps its published formula, which is in English.
 */
export const SERIES_FORMULA_ES: Record<string, string> = {
  "sfin.debt.paid.interest":
    "Fila «INTERES» de la hoja A.5 del boletín mensual de la deuda: intereses pagados en el mes, a todos los acreedores y por todos los instrumentos.",
  "sfin.debt.paid.principal":
    "Fila «CAPITAL» de la hoja A.5 del boletín mensual de la deuda: capital pagado en el mes, a todos los acreedores y por todos los instrumentos.",
  "sfin.debt.paid.total":
    "Fila «TOTAL PAGADO POR MONEDA» de la hoja A.5 del boletín mensual de la deuda: total pagado en el mes, capital e intereses, en todas las monedas.",
};
