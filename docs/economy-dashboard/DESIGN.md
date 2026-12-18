# Panel de economía de Ciutatis

Fecha del relevamiento de fuentes: 2026-12-18. Cada fila de la sección 2 sale de una llamada hecha ese día desde este entorno. Cuando la llamada pidió una ventana de 2024, eso prueba que el endpoint seguía respondiendo el 2026-12-18. No prueba que el último dato publicado sea de 2024. La cobertura reciente, cuando figura, sale de la ficha leída el mismo día (por ejemplo, variable 1 con último dato 2026-12-15). Una fuente que no respondió no se conecta en la fase 1.

El panel muestra definiciones alternativas una al lado de la otra. No elige una como correcta. Cada número lleva fórmula, fuente y fecha. El agente explica la diferencia y cambia la vista de quien lo usa. No escribe series, no toca código de producción y no llama a un modelo pago.

## 1. Qué pide el panel

Casos de uso de partida, más lo que la [sección 5](ECONOMISTAS-X-SECCION-5.md) de la investigación de economistas en X (1/9/2026 al 17/12/2026) agrega. Esa sección está en el repositorio.

1. Reservas brutas, composición publicada y evolución. Puente en cascada de brutas hacia cada definición de netas que se pueda armar con series publicadas.
2. Compras del BCRA (flujo) al lado de la variación del stock.
3. Dólar a los niveles que una fuente abierta publique, y tipo de cambio real con año base elegible, superpuesto con riesgo país cuando exista una serie abierta.
4. Resultado fiscal primario y financiero, con intereses en la serie que el organismo publica, y el hueco explícito de los intereses capitalizados cuando esa serie no existe.
5. Deuda: stock si hay serie abierta, perfil y rollover cuando haya flujo de licitaciones, curva de rendimientos con las cotizaciones de licencia abierta.
6. Comunicaciones del BCRA ligadas a las series que afectan, cuando haya un índice machine-readable.
7. Revisiones: la misma fecha puede tener más de un vintage.
8. Un agente que diga por qué dos definiciones dan distinto y que simule un escenario contra la vista, sin alterar los datos.

## 2. Inventario de fuentes

Leyenda de la columna Estado: **responde** (se puede conectar), **parcial** (el sitio abre pero no hay API usable), **no** (falla o no es usable).

| Fuente | URL probada | Formato | Licencia / términos | Frecuencia y cobertura vistas | Clave | Estado el 2026-12-18 |
|---|---|---|---|---|---|---|
| BCRA Estadísticas monetarias v4 | `https://api.bcra.gob.ar/estadisticas/v4.0/Monetarias` y `.../Monetarias/{id}?desde=&hasta=` | JSON | El JSON no trae un campo de licencia. El uso pide citar al BCRA. No hay un texto de términos machine-readable en la respuesta. Publicar el snapshot es bloqueante hasta confirmar los términos: ver la decisión 6. | Catálogo leído el 2026-12-18: la primera página informa `count` 4037. Variables diarias desde 1996 (reservas, id 1, primer dato 1996-01-03, último 2026-12-15 en la ficha de ese día). | No | **Responde.** HTTP 200 el 2026-12-18. La ventana pedida 2024-01-02 a 2024-01-08 devolvió 5 observaciones. Esa ventana no es la fecha del relevamiento. |
| BCRA Estadísticas v3 y v2 | `.../estadisticas/v3.0/Monetarias`, `.../v2.0/PrincipalesVariables`, `.../v2.0/datosvariable/1/...` | — | — | — | No | **No.** HTTP 410 Gone. No usar. |
| BCRA Estadísticas cambiarias v1 | `https://api.bcra.gob.ar/estadisticascambiarias/v1.0/Maestros/Divisas` y `.../Cotizaciones/USD?fechaDesde=&fechaHasta=` | JSON | Igual que la API de estadísticas: citar al BCRA. Misma decisión de licencia que la API v4. | Divisas maestras y cotización diaria. | No | **Responde.** HTTP 200 el 2026-12-18, pidiendo la ventana 2024-01-02 a 2024-01-05 (ejemplo 812,20 el 2024-01-05). |
| BCRA planilla histórica | `https://www.bcra.gob.ar/archivos/Pdfs/PublicacionesEstadisticas/series.xlsm` | XLSM (ZIP) | Publicación del BCRA. | Archivo binario, HTTP 200. | No | **Parcial.** No se parsea en la fase 1. La API v4 cubre las mismas familias. |
| BCRA comunicaciones | `https://www.bcra.gob.ar/SistemasFinancierosYdePagos/Buscador_de_comunicaciones.asp` | HTML | Publicación oficial. | El buscador abre (HTTP 200). No se encontró un índice JSON. | No | **Parcial.** Fase 1 guarda la ficha de la fuente y el enlace. No scrapea el HTML. |
| BCRA Central de Deudores | `https://api.bcra.gob.ar/centraldeudores/v1.0/Deudas/{cuit}` | — | Datos de personas y empresas. | No se llamó. No se usa un CUIT de ejemplo ni de prueba. | No | **Fuera de alcance.** No se consulta deuda de contribuyentes. |
| Series de tiempo de datos.gob.ar | `https://apis.datos.gob.ar/series/api/series/?ids=` y `.../search/` | JSON. Metadatos también en CSV: `.../dump/series-tiempo-metadatos.csv` | Por dataset. Las series usadas abajo declaran `Creative Commons Attribution 4.0`. Documentación de la API: `https://datosgobar.github.io/series-tiempo-ar-api/` (HTTP 200). | Ver tabla 2.1. | No | **Responde.** HTTP 200. |
| CKAN datos.gob.ar | `https://datos.gob.ar/api/3/action/package_show?id=sspm-titulos-publicos-deuda` | JSON + CSV | CC BY 4.0 en el paquete. | CSV de títulos: HTTP 200, `content-length` 1.587.479, encabezado ancho (225 columnas). | No | **Responde.** |
| INDEC (sitio) | `https://www.indec.gob.ar/` | HTML | Datos oficiales del INDEC. Muchas series se redistribuyen en el catálogo SSPM de datos.gob.ar. | El home responde HTTP 200. No hay una API JSON única de series. | No | **Parcial.** La fase 1 lee INDEC a través de las series SSPM que citan esa fuente (EMAE). El IPC nacional vigente no apareció con un id limpio en la búsqueda (ver 2.2). |
| MECON / SSPM fiscal | Series IMIG en la API de series (dataset 452) | JSON | CC BY 4.0. Editor: Subsecretaría de Programación Macroeconómica (`datoseconomicos@mecon.gov.ar`). Landing del dataset: `https://www.economia.gob.ar/datos/` | Mensual, cobertura en 2.1. | No | **Responde**, vía datos.gob.ar. `https://www.argentina.gob.ar/economia/finanzas` es HTML 200, no una API. |
| Deuda: títulos públicos | `https://infra.datos.gob.ar/catalog/sspm/dataset/179/distribution/179.1/download/titulos-publicos.csv` | CSV ancho: fecha, `{ticker}_cotizacion`, `{ticker}_yield`, `{ticker}_dur`, `{ticker}_ppv_en_anios` | CC BY 4.0 | Histórico de tickers viejos del MERVAL (aa19, aa26, …). No están AL30, GD30, AL29, GD35, TX26 ni AE38. | No | **Responde**, con ese universo de tickers. No es la curva soberana actual. |
| Recaudación | Paquete CKAN `sspm-recursos-tributarios-totales-por-tributo` y `sspm-principales-subgrupos-recaudacion-tributaria` | CSV en `infra.datos.gob.ar` | CC BY 4.0 | Anual, trimestral y mensual. | No | **Responde** como archivo. El total mensual entra por la API de series (sección 2.3). La apertura por tributo queda para la fase 2. |
| Banco Nación | `https://www.bna.com.ar/Personas` y `https://www.bna.com.ar/Cotizador/MonedasHistorico` | HTML | Cotización del banco. No se encontró un contrato de API. | El cotizador histórico devolvió un fragmento HTML (HTTP 200) sin rutas `/Cotizador/` machine-readable. | No | **Parcial.** No se parsea HTML. El tipo de cambio oficial de la fase 1 sale del BCRA (variables 4 y 5, y cambiarias USD). |
| CNV | `https://www.cnv.gov.ar/` falla DNS. `https://www.argentina.gob.ar/cnv` y `https://www.cnv.gov.ar/SitioWeb/Home` | HTML | — | HTTP 200 en el portal de argentina.gob.ar. Sin API JSON encontrada. | No | **Parcial.** No se conecta. |
| BYMA / BYMA Data | `https://open.bymadata.com.ar/` | HTML de una SPA | Cotizaciones de mercado. No hay una licencia abierta verificada para redistribuirlas. | HTTP 200. No se llamó a un endpoint de cotizaciones. | Probable registro | **No se conecta.** Tomar precios de la SPA sin un contrato abierto no entra en este panel. |
| ARCA y AFIP | `https://www.arca.gob.ar/`, `https://www.afip.gob.ar/` | HTML | Publicación oficial. | HTTP 200. La recaudación machine-readable está en los CSV de SSPM, no en un API de ARCA. | No | **Parcial.** |
| FMI DataMapper | `https://www.imf.org/external/datamapper/api/v1/NGDP_RPCH/ARG` | JSON | Copyright del FMI. Redistribuir la serie en un sitio público es bloqueante hasta tener un permiso escrito: ver la decisión 6. El path `/ARG` no filtra: la respuesta trae todos los países (se comprobó la clave `ARG`, 1980 = 0,7). | Anual, desde 1980 en el fragmento leído el 2026-12-18. | No | **Responde.** El conector filtra `ARG`. No se publica el snapshot del FMI hasta la decisión 6. |
| FMI SDMX | `https://dataservices.imf.org/REST/SDMX_JSON.svc/...` | — | — | — | No | **No.** El nombre no resuelve (DNS). `https://sdmx.imf.org/rest/dataflow` dio HTTP 404. |
| Banco Mundial | `https://api.worldbank.org/v2/country/ARG/indicator/NY.GDP.MKTP.KD.ZG?format=json` | JSON | CC BY 4.0 (términos de datos abiertos del Banco Mundial). | La primera llamada, con `per_page=2`, agotó el tiempo. La segunda, con `ARG` y `per_page=1`, respondió HTTP 200. `lastupdated` 2026-12-16. | No | **Responde**, con reintento. |
| dolarapi.com | `https://dolarapi.com/v1/dolares` | JSON | Sitio de terceros. No se verificó una licencia de datos abiertos. El 2026-12-18 el oficial figuraba compra 1595 / venta 1645, `fechaActualizacion` 2026-12-17. | Spot, no es un archivo histórico oficial. | No | **Responde y no se conecta.** Devuelve solo la cotización del día (7 filas el 2026-12-18), sin historia. Sus cotizaciones llegan al panel a través de argentinadatos, que la nombra como origen. |
| argentinadatos.com | `https://api.argentinadatos.com/v1/cotizaciones/dolares/{casa}` y `.../v1/finanzas/indices/riesgo-pais` | JSON | Sitio de terceros. Su página de uso de datos (`/docs/uso.html`, leída el 2026-12-18, fechada 2026-10-15) permite consultar, guardar una copia y publicar un trabajo basado en los datos, con la cita "ArgentinaDatos https://argentinadatos.com". La licencia MIT cubre el programa y no las series. El sitio no cambia la licencia de lo que toma de terceros. | Diaria. Una llamada trae toda la historia de la serie. Pide no repetir una consulta en menos de unas 3 horas. | No | **Conectada como fuente no oficial** desde el 2026-12-18, por decisión de Jorge (decisión 5). Ver la sección 2.4. |

### 2.1 Series que la fase 1 sabe leer

Valores de metadatos tomados de `metadata=full` o de la ficha v4 el 2026-12-18.

| Id interno | Id de origen | Título publicado | Unidad | Frecuencia | Cobertura publicada |
|---|---|---|---|---|---|
| `bcra.monetarias.1` | BCRA 1 | Reservas internacionales | millones de USD | Diaria | 1996-01-03 → 2026-12-15 |
| `bcra.monetarias.4` | BCRA 4 | Tipo de cambio minorista (promedio vendedor) | ARS por USD | Diaria | 2010-06-01 → 2026-12-17 |
| `bcra.monetarias.5` | BCRA 5 | Tipo de cambio mayorista de referencia | ARS por USD | Diaria | 2002-03-04 → 2026-12-17 |
| `bcra.monetarias.15` | BCRA 15 | Base monetaria | millones de ARS | Diaria | 1996-01-02 → 2026-12-15 |
| `bcra.monetarias.47` | BCRA 47 | Efecto monetario de las compras netas de divisas al sector privado y otros | millones de ARS | Diaria | ficha del catálogo |
| `bcra.monetarias.74` | BCRA 74 | Reservas internacionales (excluidas asignaciones DEG 2009) | millones de USD | Diaria | Pedido el 2026-12-18 para el 2024-06-05: coincidió con el id 1 (29368). Es otra definición del stock, no un componente a restar |
| `bcra.monetarias.75` | BCRA 75 | Oro, divisas, colocaciones a plazo y otros activos de reserva | millones de USD | Diaria | Pedido el 2026-12-18 para el 2024-06-05: también 29368. Definición alternativa, no un componente |
| `bcra.monetarias.76` | BCRA 76 | Divisas, pase pasivo en dólares con el exterior | millones de USD | Diaria | Pedido el 2026-12-18 para el 2024-06-05: el valor fue 0 |
| `bcra.monetarias.78` | BCRA 78 | Variación de reservas por compra de divisas | millones de USD | Diaria (flujo) | Pedido el 2026-12-18 para el 2024-06-05: el valor fue 48,1301 |
| `bcra.monetarias.79` | BCRA 79 | Variación de reservas por operaciones con organismos | millones de USD | Diaria (flujo) | ficha del catálogo |
| `bcra.monetarias.80` | BCRA 80 | Variación de reservas por otras operaciones del sector público | millones de USD | Diaria (flujo) | ficha del catálogo |
| `bcra.monetarias.81` | BCRA 81 | Variación de reservas por efectivo mínimo | millones de USD | Diaria (flujo) | Pedido el 2026-12-18 para el 2024-06-05: el valor fue 16,7626 |
| `bcra.monetarias.82` | BCRA 82 | Variación de reservas por otras operaciones | millones de USD | Diaria (flujo) | ficha del catálogo |
| `bcra.monetarias.83` | BCRA 83 | Asignaciones de DEG de 2009 | millones de USD | Diaria | ficha del catálogo |
| `bcra.monetarias.158` | BCRA 158 | LEBAC, LEDIV y BOPREAL | millones de USD | Diaria | ficha del catálogo |
| `bcra.monetarias.1245` | BCRA 1245 | Oro, divisas, colocaciones a plazo y otros activos incluidos en las reservas | millones de USD | Diaria | ficha del catálogo |
| `bcra.cambiarias.USD` | Cambiarias USD | Cotización de referencia USD | ARS por USD | Diaria | El endpoint respondió el 2026-12-18 para una ventana de enero 2024 |
| `sspm.174.1_RRVAS_IDOS_0_0_36` | datos.gob.ar | Reservas internacionales BCRA, saldos | millones de USD | Mensual | 1940-01-01 en adelante (1036 puntos en el conteo de la serie) |
| `sspm.452.3_RESULTADO_RIO_0_M_18_54` | IMIG | Resultado primario | millones de pesos | Mensual | 2016-01-01 → 2026-08-01 |
| `sspm.452.3_RESULTADO_ERO_0_M_20_25` | IMIG | Resultado financiero | millones de pesos | Mensual | hasta 2026-08-01 |
| `sspm.452.3_INTERESES_TOS_0_M_15_62` | IMIG | Intereses netos | millones de pesos | Mensual | hasta 2026-08-01 |
| `sspm.116.4_TCRZE_2015_D_36_4` | SSPM | Índice de tipo de cambio real multilateral | índice 17-dic-2015 = 100 | Diaria | 1997-01-01 → 2026-01-28 |
| `sspm.143.3_NO_PR_2004_A_31` | EMAE, vía SSPM | EMAE desestacionalizado, base 2004 | índice 2004 = 100 | Mensual | 2004-01-01 → 2026-07-01 |
| `imf.NGDP_RPCH.ARG` | DataMapper | Crecimiento del PIB real | porcentaje | Anual | desde 1980, clave `ARG` |
| `wb.NY.GDP.MKTP.KD.ZG.ARG` | Banco Mundial | GDP growth (annual %) | porcentaje | Anual | el API informa 66 observaciones |
| `sspm.179.{ticker}.yield` | CSV 179 | Yield del ticker publicado | la unidad del CSV | la fecha del CSV | solo tickers presentes en el archivo |

### 2.2 Lo que se pidió y no está como serie abierta

El catálogo v4 se recorrió completo (páginas de 1000) buscando en la descripción: neta, swap, encaje, oro, deg, pase, tesoro, bopreal. No hay una variable llamada reservas netas, ni swap con China, ni encajes en USD, ni depósitos del Tesoro en el BCRA, como serie propia.

Por eso estas definiciones se documentan y no se calculan con un número inventado:

| Definición pedida | Por qué no hay número |
|---|---|
| Reservas netas "de mercado" (brutas menos encajes, swap China, pases, depósitos del Tesoro, BOPREAL) | Faltan las patas. BOPREAL sí está (id 158). El pase pasivo con el exterior está (id 76) y el día probado valía 0. El resto no está en el catálogo. |
| Reservas netas definición FMI | Vive en el memorándum técnico de cada programa. No es una serie de la API v4. |
| "Súper netas" | Es una cuenta de analistas. No hay fuente abierta reproducible. |
| Dólar MEP, CCL y blue | No hay API oficial abierta. Desde el 2026-12-18 el panel los muestra desde una fuente no oficial, marcados (sección 2.4). |
| Dólar futuro | No hay una API abierta de futuros con licencia verificada. Sigue sin número. |
| Riesgo país EMBI y "riesgo país 2027" | La búsqueda `riesgo pais` en datos.gob.ar no devolvió el índice. El panel muestra el riesgo país que releva la fuente no oficial (sección 2.4), que no dice qué índice es. "Riesgo país 2027" sigue sin número. |
| Intereses capitalizados por separado del primario | IMIG publica "intereses netos". No publica en esa serie la apertura pagados vs capitalizados. La nota metodológica lo dice. La variación del stock de deuda como contraste queda para cuando haya stock abierto. |
| Curva AL30 / GD30 / TX26 | Esos tickers no están en el CSV 179. BYMA no se scrapea. |
| Pobreza INDEC vs ODSA-UCA | ODSA no es un API abierto verificado en este pase. La fase 1 no mete una encuesta privada. |
| IPC nacional, apertura de estacionales | El nivel general, el núcleo y los regulados entraron con el panel ampliado (sección 2.3), con id del dataset 148. La apertura de estacionales no se sumó. |
| Rollover de licitaciones | No se encontró un CSV de licitaciones con adjudicado y vencimiento en este pase. |
| Resoluciones del BCRA con mercado afectado | El buscador es HTML. Sin índice JSON no hay vínculo automático serie ↔ comunicación. |

### 2.3 Series que suma el panel ampliado

El panel de la sección 6 lee 98 series: las 48 de la fase 1, 46 más de fuentes oficiales y 4 de una fuente no oficial (sección 2.4). Las 46 no traen un organismo nuevo. Son más variables de las mismas APIs que ya respondían (BCRA v4, la API de series de datos.gob.ar y el Banco Mundial), con la misma licencia que su fuente en la tabla de arriba. La lista completa, con id, unidad y fórmula, es `packages/economy/src/catalog.ts`. La cobertura es la del snapshot `panel.json` generado el 2026-12-18.

| Grupo | Series nuevas | Fuente | Frecuencia | Cobertura en el snapshot |
|---|---|---|---|---|
| Dinero y tasas | Circulación monetaria, billetes y monedas en poder del público, depósitos en efectivo y a plazo, M2 y su variación interanual, préstamos al sector privado en pesos y en dólares, depósitos en dólares, pases pasivos, LELIQ y NOTALQ, tasas BADLAR, TAMAR, depósitos a 30 días, préstamos personales y de política monetaria (BCRA 7, 12, 14, 16, 17, 21, 24, 25, 26, 44, 108, 109, 125, 152, 155, 160) | BCRA v4 | Diaria | Desde 2003-01-02, o desde el primer dato de la variable. La tasa de política monetaria termina el 2025-07-10 |
| Precios | Inflación mensual, interanual y esperada a 12 meses (REM), CER y UVA (BCRA 27, 28, 29, 30, 31). IPC nacional: nivel general, núcleo y regulados (dataset 148) | BCRA v4. INDEC, vía SSPM | Mensual. CER y UVA diarias | Inflación desde 1992. IPC nacional desde 2016-12 |
| Actividad | EMAE serie original, IPI manufacturero (original y desestacionalizado), ISAC, PIB a precios de 2004. PIB y PIB per cápita en USD corrientes | INDEC, vía SSPM. Banco Mundial | Mensual, trimestral y anual | Según la serie, desde 2004, 2012 o 2016. Banco Mundial desde 1992 |
| Fiscal | Recaudación tributaria total, resultado primario con P.I.P. | SSPM | Mensual | Recaudación desde 1997. IMIG desde 2016 |
| Sector externo | Exportaciones e importaciones totales. Cuenta corriente e importaciones como porcentaje del PIB | INDEC, vía SSPM. Banco Mundial | Mensual y anual | Desde 1992 |
| Empleo e ingresos | Índice de salarios, RIPTE, línea de pobreza, tasas de desocupación y de empleo, población bajo la línea de pobreza. Gini, desocupación OIT y población | INDEC y Secretaría de Trabajo, vía SSPM. Banco Mundial | Mensual, trimestral, semestral y anual | Según la serie. RIPTE desde 1994 |

Dos indicadores del Banco Mundial no entraron porque la llamada agotó el tiempo las veces que se probó: `NE.EXP.GNFS.ZS` y `GC.DOD.TOTL.GD.ZS`.

El snapshot del panel guarda la historia desde 2003 para las series diarias y desde 1992 para las de menor frecuencia. Las proyecciones del FMI posteriores a la fecha del snapshot no se dibujan.

### 2.4 Fuente no oficial: dólar blue, MEP, CCL y riesgo país

El 2026-12-18 Jorge pidió sumar las cotizaciones paralelas y el riesgo país aunque ningún organismo público los publique. Eso cambia la decisión 5. Entran cuatro series, todas desde `api.argentinadatos.com`:

| Serie | Id | Endpoint | Origen que nombra la API | Unidad | Cobertura en el snapshot |
|---|---|---|---|---|---|
| Dólar blue (venta) | `ad.dolar.blue` | `cotizaciones/dolares/blue` | DolarApi | ARS por USD | 2011-01-03 a 2026-12-17 |
| Dólar MEP (venta) | `ad.dolar.mep` | `cotizaciones/dolares/bolsa` | DolarApi | ARS por USD | 2018-10-29 a 2026-12-17 |
| Dólar contado con liquidación (venta) | `ad.dolar.ccl` | `cotizaciones/dolares/contadoconliqui` | DolarApi | ARS por USD | 2013-01-02 a 2026-12-17 |
| Riesgo país | `ad.riesgo-pais` | `finanzas/indices/riesgo-pais` | Ámbito | puntos básicos | 2003-01-02 a 2026-12-17 |

Qué se guarda y qué no:

- Cada fila de dólar trae `compra` y `venta`. Se guarda `venta`, igual que el minorista del BCRA es el promedio vendedor. La compra no se guarda.
- El riesgo país empieza en 1999 en la API. El snapshot lo corta en 2003, como el resto de las series diarias.
- El blue viene en pesos enteros. Hasta 2017 se mueve en escalones de 5 % o más: figura en 4 de enero a octubre de 2011 y en 5 desde el 2011-11-01. La brecha contra el mayorista calculada con ese dato no sirve antes de 2018. El MEP y el CCL traen decimales.
- Las tres cotizaciones traen una fila por día calendario. El sábado y el domingo repiten el último valor (en el blue, los 832 domingos y 798 de los 832 sábados). No son operaciones de ese día. El riesgo país tiene días sin fila (6.756 filas en 8.751 días).
- La descarga manda el `User-Agent` del script de backfill, que nombra el proyecto y su repositorio, igual que con las demás fuentes.
- La API no dice qué índice es el riesgo país. El panel no lo llama EMBI.
- No se sumaron `oficial` (ya está la serie del BCRA), `cripto` ni `tarjeta`.

Cómo se marcan. El catálogo tiene una sola fuente no oficial (`argentinadatos`) y una función, `isUnofficialSeries`, que la pantalla consulta. El editor de cada serie dice "ArgentinaDatos, origen … (no oficial)", así que la marca viaja con el número al pie del gráfico, a la tarjeta, al CSV y a la cita de la guía. Además, cada widget que usa una de estas series lleva la etiqueta "No oficial" en el título y una línea al pie, y la misma etiqueta aparece en el constructor, en las definiciones y en el widget de fuentes. Una serie combinada con una de estas (la brecha blue / mayorista) también queda marcada. "Dólar" a secas en la guía sigue siendo el mayorista del BCRA.

Licencia. La cita que pide el sitio está en el campo de licencia de cada serie. El sitio no relicencia lo que toma de DolarApi y de Ámbito, y ninguno de los dos declara una licencia en lo que se leyó. Un índice de riesgo país suele ser propiedad de quien lo calcula. Por eso estas cuatro series entran en la lista bloqueante de la decisión 6 antes de un despliegue público.

Actualización. `pnpm backfill --only argentinadatos --packed --merge-into <panel.json>` lee solo esta fuente (cuatro llamadas) y deja las demás series del archivo como estaban. Las dos fechas tienen que coincidir: un archivo empaquetado tiene una sola vintage. Si la lectura de una fuente falla, entera o en parte, el archivo conserva las series y el registro que esa fuente ya tenía, y el comando termina con código 1.

Una serie paginada de datos.gob.ar que pasa de 100.000 filas, o cuya página llena no avanza la fecha, se marca como fallida en vez de guardarse cortada. El comando de backfill termina con código 1 cuando alguna fuente queda en `ok: false`, aunque escriba el archivo: quien publique un snapshot tiene que mirar ese código.

Efecto fuera del panel. Un `pnpm backfill` sin `--only` ahora también lee esta fuente, así que el próximo `phase1.json` que se genere va a traer las cuatro series, y con él el worker que lo carga. El `phase1.json` que está en el repositorio no se regeneró y no las tiene. Con ese archivo, `guide()` del worker responde "sin número" para las cuatro y dice que falta la fuente no oficial. Para generar un snapshot solo con fuentes oficiales hay que pasar `--only` con las otras seis.

## 3. Definiciones, lado a lado

El panel no marca una fila como "la" reserva o "el" resultado. Cada fila es una definición.

### 3.1 Reservas

| Id de definición | Fórmula | Fuente | Cuándo hay número |
|---|---|---|---|
| `reserves.gross` | Stock de la variable 1 | BCRA v4 | Siempre que la serie tenga dato |
| `reserves.ex-deg-2009` | Stock de la variable 74, tal como el BCRA la nombra | BCRA v4 | Siempre que haya dato. Si coincide con la 1, el gráfico lo muestra: no se fuerza una resta |
| `reserves.gold-fx-placements` | Stock de la variable 75 | BCRA v4 | Igual. El 2024-06-05 coincidió con la bruta |
| `reserves.gold-fx-placements-1245` | Stock de la variable 1245, título distinto al de la 75 | BCRA v4 | Cuando haya dato |
| `reserves.fx-swap-liability` | Stock de la variable 76 | BCRA v4 | Cuando haya dato |
| `reserves.deg-2009` | Stock de la variable 83 | BCRA v4 | Cuando haya dato |
| `reserves.bopreal-and-legacy` | Stock de la variable 158 (LEBAC, LEDIV y BOPREAL, título conjunto) | BCRA v4 | Cuando haya dato. No se parte en tres |
| `reserves.net.market` | Brutas − encajes − swap China − pases − depósitos del Tesoro − BOPREAL | — | Sin número. Faltan patas |
| `reserves.net.imf` | La resta que fije el memorándum del programa vigente | FMI, texto del programa, no el DataMapper | Sin número |
| `reserves.super-net` | Una resta más estricta que la neta, publicada por analistas | — | Sin número |

Puente (cascada) en una fecha `t`. Las variables 74, 75 y 1245 son definiciones alternativas del mismo stock. No se restan, aunque difieran de la variable 1. Se dibujan al lado, con su propio título.

| Variable | Papel en el puente | Signo |
|---|---|---|
| 1 | Total de apertura | El stock publicado, positivo, es la barra inicial |
| 76 | Componente a restar | Se resta solo si el valor publicado es mayor que cero. Cero o ausente se muestra y no se resta. Un valor negativo se muestra y no se resta: no se invierte el puente |
| 83 | Componente a restar | Asignaciones de DEG de 2009, el stock que publica el BCRA. Misma regla que la 76: solo se resta un valor estrictamente positivo |
| 158 | Componente a restar | LEBAC, LEDIV y BOPREAL en el título conjunto que publica el BCRA. No se parte en tres. Misma regla: solo se resta un valor estrictamente positivo |
| 74, 75, 1245 | Definiciones alternativas | Nunca entran en la resta. Si coinciden con la 1, la nota lo dice. Si difieren, siguen al lado |

El resto = variable 1 − suma de 76, 83 y 158 que sí se restaron ese día. El escalón cierra la cascada. No se llama "netas".

Compras contra stock, en una ventana `[from, to]` con `from` ≤ `to`:

- Barras: variable 78 (compra de divisas), 79, 80, 81, 82. Son flujos en millones de USD.
- La suma de flujos excluye el día `from`. Ese flujo ya está dentro del stock inicial. Entran los días estrictamente posteriores a `from` y hasta `to`. Es la misma regla que la simulación de compras apagadas.
- Línea: diferencia del stock de la variable 1 entre los extremos de la ventana (último valor publicado menos el primero).
- La suma de los flujos no tiene por qué igualar al cambio del stock (valuación del oro, DEG, otros). El residuo se dibuja y se nombra "resto no abierto en estos cinco flujos".

### 3.2 Dólar y tipo de cambio real

| Id | Fórmula | Fuente |
|---|---|---|
| `fx.retail` | Variable 4, promedio vendedor minorista | BCRA |
| `fx.wholesale` | Variable 5, mayorista de referencia | BCRA |
| `fx.reference-usd` | `tipoCotizacion` de cambiarias USD | BCRA |
| `fx.retail-wholesale-gap` | variable 4 / variable 5 − 1, el día en que ambas existen | cálculo sobre series publicadas |
| `fx.mep` `fx.ccl` `fx.blue` | Precio de venta que releva ArgentinaDatos | no oficial (sección 2.4) |
| `fx.gap.blue` `fx.gap.ccl` | blue o CCL / variable 5 − 1 | cálculo con un lado no oficial |
| `fx.risk` | Riesgo país en puntos básicos, como lo releva ArgentinaDatos | no oficial (sección 2.4) |
| `fx.card` | — | dólar tarjeta y dólar cripto: la fuente no oficial los releva y no se conectaron |
| `fx.futures` | — | sin fuente abierta |
| `fx.reer` | Serie `116.4_TCRZE_2015_D_36_4`, base publicada 17-dic-2015 = 100 | SSPM, CC BY 4.0 |
| `fx.reer.rebased` | `indice(t) / promedio(indice en el año base elegido) × 100` | la misma serie. El selector de año no cambia la serie guardada |

El riesgo país se dibuja desde la fuente no oficial, con su marca. Un snapshot generado sin esa fuente lo muestra como un hueco, con el motivo.

### 3.3 Fiscal

| Id | Fórmula | Fuente |
|---|---|---|
| `fiscal.primary` | IMIG resultado primario, millones de pesos corrientes | `452.3_RESULTADO_RIO_0_M_18_54` |
| `fiscal.financial` | IMIG resultado financiero | `452.3_RESULTADO_ERO_0_M_20_25` |
| `fiscal.interest-net` | IMIG intereses netos | `452.3_INTERESES_TOS_0_M_15_62` |
| `fiscal.interest-paid` | intereses pagados en efectivo | no está como serie propia |
| `fiscal.interest-capitalized` | intereses capitalizados, bajo la línea | no está como serie propia |
| `fiscal.ex-privatizations` | primario sin ingresos de privatizaciones | no está separado en IMIG |
| `fiscal.debt-stock-change` | contraste por variación del stock | sin stock abierto en este pase |

Nota que el panel muestra junto a las tres series IMIG: son base caja, en pesos corrientes, y los intereses capitalizados no están en "intereses netos". Quien compare con un superávit "financiero de devengado" está usando otra definición. El panel no convierte una en la otra.

### 3.4 Deuda, rollover y curva

| Id | Qué es | Estado |
|---|---|---|
| `debt.stock.gross` `debt.stock.net-intrasector` `debt.stock.consolidated` | Stocks que discuten las cuentas públicas | Sin serie abierta conectada |
| `debt.amortization-profile` | Vencimientos por moneda | Sin CSV de perfil en este pase |
| `debt.rollover` | Adjudicado / vencido, con y sin los bonos que pagan el mismo día | Sin microdato de licitación |
| `debt.yield.{ticker}` | `yield` del CSV 179 | Conectado para los tickers del archivo. No es la curva AL30/GD30 |
| `debt.price.{ticker}` | cotización del mismo CSV | Igual |
| `debt.years.{ticker}` | `ppv_en_anios` del mismo CSV | Sirve para ordenar una curva en una fecha, dentro de ese universo |

### 3.5 Precios, salarios, pobreza, actividad

| Id | Estado |
|---|---|
| `activity.emae-sa` | Conectado. EMAE desestacionalizado base 2004, vía SSPM |
| `activity.gdp-growth.imf` | Conectado. DataMapper `NGDP_RPCH` de ARG |
| `activity.gdp-growth.wb` | Conectado. `NY.GDP.MKTP.KD.ZG` |
| IPC nivel, núcleo, estacionales, regulados, IPIM | Sin id inequívoco en este pase |
| Salario real deflactado por IPC y por ENGHo | Sin las dos canastas como series limpias |
| Pobreza EPH nacional y ODSA | No conectado |

### 3.6 Normas

Tabla `economy_documents`. En la fase 1 tiene una fila por fuente normativa (buscador de comunicaciones) con URL y la lista de series que *esa fuente debería* poder vincular el día que exista índice. No se inventan números de comunicación.

## 4. Modelo de series

Una observación es única por `(series_id, period, vintage)`.

- `period` es la fecha de la observación, `YYYY-MM-DD` (el día, el primer día del mes, o el 1 de enero si el dato es anual).
- `vintage` es la fecha en que esta corrida vio el valor, `YYYY-MM-DD`. Una corrección posterior inserta otra fila. No pisa el vintage viejo.
- La lectura por defecto usa, para cada período, el vintage máximo. La lectura puede pedir un vintage fijo.
- `value` es numérico. Un hueco de la fuente no se guarda como cero.
- La serie guarda unidad, frecuencia, fórmula en texto, grupo de definición, rol (`published`, `reconstruction`, `unavailable`), editor, licencia y URL.

Reconstrucción (`fx.reer.rebased`, brecha minorista/mayorista, puente) se calcula al leer. No se guarda como si fuera un dato del organismo. La respuesta incluye la fórmula y los ids de entrada.

Ingesta idempotente. `vintage` es la fecha de la corrida, así que una corrida diaria no puede insertar una fila nueva solo porque el día cambió.

1. Traer la ventana.
2. Para cada `(series_id, period)`, mirar el último vintage ya guardado.
3. Insertar una fila nueva solo si el valor difiere de ese último vintage. Si el valor es el mismo, no se escribe, aunque el vintage de la corrida sea otro día.
4. Si la clave `(series_id, period, vintage)` ya existe y el valor cambió dentro de esa misma corrida, se actualiza esa fila. No se pisa un vintage anterior.
5. Correr dos veces la misma ventana no duplica filas y no hace crecer D1 cuando la fuente no revisó el número.

Sin la regla 3, un refresco diario de las 4037 variables monetarias escribiría de nuevo cada observación y pasaría el cupo de escrituras de D1 que describe la sección 5.3.

El backfill histórico parte la historia en ventanas (1000 días en el BCRA, que pagina de a 1000). Se puede reanudar: la ventana ya cargada no cambia el conteo.

## 5. Arquitectura Cloudflare

Este pull request es el diseño. No trae el esquema, el worker ni el panel. La implementación propuesta está en [#23](https://github.com/sinequix/ciutatis/pull/23) (series, snapshot y worker) y [#25](https://github.com/sinequix/ciutatis/pull/25) (panel). No se crea ningún recurso de Cloudflare en esos cambios. El `wrangler.toml` de #23 nombra lo que habría que crear. El worker no tiene `routes` hacia `ciutatis.com`: un deploy accidental no se cuelga del dominio.

```text
apps/landing  /economy y /es/economia
    lee el snapshot de fase 1 (estático)
    y, si el worker existe, /api/economy/*
        |
workers/economy   (Hono, todavía no desplegado)
    D1  ciutatis-db   (la base que ya usa workers/api)
    R2  ciutatis-economy-raw   (no creado)
    Queue ciutatis-economy-ingest   (no creada)
    Cron  (definido, apagado por variable)
    Durable Object EconomyGuide   (clase en código, no migrada en la cuenta)
        |
packages/economy
    conectores, consulta, definiciones, simulación, agente determinista
```

Por qué cada pieza:

| Pieza | Uso | Por qué no otra |
|---|---|---|
| Worker `ciutatis-economy` | HTTP de consulta y el cron de refresco | Separado del admin API para que un bug de ingesta no comparta el proceso de la sesión cívica. Misma cuenta, otra script. |
| D1 `ciutatis-db` | Series, observaciones, vintages, corridas, fichas de documentos | El volumen de la fase 1 (ventana corta de unas decenas de series, más el CSV 179 recortado) entra en D1. Es la base que ya usan los datos de municipios. Analytics Engine no sirve: es un log de eventos, no una consulta de historia con vintage. |
| R2 `ciutatis-economy-raw` | CSV y JSON crudos de cada corrida | El archivo 179 pesa 1,6 MB. Los crudos no van a D1. |
| Queue | Un mensaje por fuente y por ventana de backfill | El cron solo encola. El consumidor pagina. Si la cola no existe, el backfill es el script de Node. |
| Cron | No se registra hasta que la ingesta esté aprobada | Un cron cuyo handler vuelve enseguida es un disparador vacío. El `wrangler.toml` lo deja comentado. |
| Durable Object `EconomyGuide` | Clase en código, sin instancia por visita | El SDK de Agents puede guardar una vista. La petición pública no crea un objeto por cada `x-economy-session` que elija el cliente. La vista viaja en la respuesta. |

La ingesta de producción queda apagada hasta el OK. El script `backfill` corre en una máquina, escribe un snapshot JSON y, si alguien aplica la migración en local, puede volcar SQL. No llama a `wrangler d1 execute --remote`.

### 5.1 Consulta

`GET /api/economy/series?group=`
`GET /api/economy/observations?ids=&from=&to=&vintage=latest`
`GET /api/economy/definitions?group=`
`GET /api/economy/bridge?date=`
`POST /api/economy/guide` con mensaje y estado de vista. Las simulaciones (año base, shock, compras en cero) corren dentro de esa función o en el panel. No hay un `POST /api/economy/simulate` público: abrirlo exigiría el mismo límite que `/guide`.

Límites: a lo sumo 12 ids, a lo sumo 5000 filas. Si la página viene truncada, la derivación y las citas fallan. No devuelven un total parcial. Ids que matchean `^[A-Za-z0-9._-]{1,80}$` (las series `USD`, `NGDP_RPCH` y las de SSPM tienen mayúsculas), fechas `YYYY-MM-DD`. SQL solo con placeholders. Un id inválido o un JSON inválido es HTTP 400.

`POST /api/economy/ingest` responde 404 si no está la variable `ECONOMY_INGEST_TOKEN` o si el token no coincide. La comparación es en tiempo constante. Con el token, la fase 1 igual responde 409: la escritura sigue en el script de backfill. No es un proxy abierto.

### 5.2 Seguridad

- Validación de ids, fechas, grupos y tamaño del mensaje (500 caracteres).
- Consultas con parámetros ligados. El `IN` se arma con un `?` por id ya validado.
- El worker de economía manda `content-security-policy: default-src 'none'; frame-ancestors 'none'`, `x-content-type-options: nosniff`, `referrer-policy: no-referrer` en las respuestas JSON.
- No hay secretos en el repo. El token de ingesta y cualquier clave futura van por `wrangler secret`, y el código no los escribe en logs.
- El agente no recibe una herramienta de escritura a D1 ni al repositorio.
- Central de Deudores queda fuera.
- Límite de `POST /api/economy/guide`, y de un futuro `POST /api/economy/simulate` si se agrega: 30 requests cada 10 minutos por dirección IP (`cf-connecting-ip`). No es por clave de sesión. El cliente no elige la clave. Si falta la IP, esas requests comparten un solo balde, más estricto, no uno infinito.
- Ese contador vive en la memoria del isolate. No es global: otro isolate tiene el suyo. Antes de colgar `/guide` o `/simulate` de un hostname público hace falta una regla de rate limiting de Cloudflare sobre esas rutas, o un solo contador de cuenta. No se usa un Durable Object nuevo por sesión para contar.
- CORS: las respuestas no envían `Access-Control-Allow-Origin`. El panel es same-origin. Un origen distinto no puede leer el JSON.
- No hay Workers AI. No hay endpoint que dispare gasto de modelo.

La CSP de todo el sitio de landing no se cambia en esta fase: el sitio carga mapas y otros orígenes, y una CSP global a ciegas lo rompe. El JSON del panel sí la lleva.

### 5.3 Costo, si se prende la cuenta

Precios de lista leídos el 2026-12-18 en la documentación de Cloudflare. Fuentes: [Durable Objects](https://developers.cloudflare.com/durable-objects/), [precios de Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/), [precios de R2](https://developers.cloudflare.com/r2/pricing/), [precios de Workers](https://developers.cloudflare.com/workers/platform/pricing/). Este markdown no cambia el plan ni crea recursos.

| Recurso | Qué habría que crear | Lista publicada | Qué pasa con la fase 1 |
|---|---|---|---|
| Workers | Worker nuevo `ciutatis-economy`, sin ruta de producción en el `wrangler.toml` | Workers Free existe, con CPU corta por invocación. Workers Paid es un mínimo de 5 USD por mes e incluye 10 millones de requests | La consulta chica entra en el free. El backfill largo corre el script de Node, no el worker |
| D1 | Ninguna base nueva. Migración `0011_economy.sql` sobre `ciutatis-db` | Free: 5 millones de filas leídas por día, 100.000 escritas por día, 5 GB. Pago: primeras 50 millones de escrituras del mes incluidas, después 1 USD por millón; almacenamiento 0,75 USD por GB después de 5 GB | La fase 1 queda lejos de 5 GB. Un backfill diario completo de las 4037 variables puede pasar las 100.000 escrituras del free. Por eso el cron queda comentado |
| R2 | Bucket `ciutatis-economy-raw` | Ver la página de precios de R2. Hay un cupo free (almacenamiento y operaciones de clase A/B) y, por encima, almacenamiento estándar de pago. El egress a internet figura en cero en esa página | Unos pocos MB de CSV y JSON. Se crea solo si el cupo free alcanza. No se contrata almacenamiento de pago |
| Queues | Cola `ciutatis-economy-ingest` | Free: 10.000 operaciones por día. Pago: 1 millón por mes, después 0,40 USD por millón | Sobran para un refresco diario de unas decenas de series. El consumer de la fase 1 solo confirma el mensaje |
| Durable Objects | Clase SQLite `EconomyGuide` | Los Durable Objects SQLite están en Workers Free y en Paid. En Free solo se pueden crear clases con backend SQLite (el de key-value es de pago). Free incluye 5 millones de lecturas de fila por día, 100.000 escrituras de fila por día y 5 GB almacenados, y no cobra ese almacenamiento. Pasarse del cupo hace fallar la request. Workers Paid (mínimo 5 USD por mes) no hace falta para crear la clase | La petición pública no instancia un objeto por sesión. La clase puede existir en el plan free. No se sube la cuenta a Paid para publicarla |
| Workers AI | No se usa | Queda en cero | El agente es determinista |

Costo previsto de la fase 1: 0 USD, dentro de los cupos free. El mínimo de 5 USD por mes es el plan Workers Paid, y no es un requisito para crear la clase SQLite. No se activa un plan pago.

## 6. UI

Ruta en inglés `/economy` y en español `/es/economia`, dentro de la app de landing (Next.js 16, React 19, Tailwind 4), al lado de los datos de municipios. `/economia` redirige a `/economy` para no dejar colgado el enlace corto. El nav público gana un enlace.

La pantalla es un tablero que arma quien lo usa. Tiene tres zonas:

- **Línea temporal, arriba.** Una franja con toda la historia del snapshot y los cambios de gobierno marcados. El rango se elige arrastrando la selección o sus bordes, con los atajos (1M a Máx) o escribiendo las fechas. "Comparar" pone dos puntos, A y B, que también se arrastran. Queda fija al hacer scroll.
- **Widgets, en una grilla de cuatro columnas.** Se agregan con el constructor, se reordenan arrastrando, se duplican, se combinan y cambian de tamaño. Hay ocho tipos: gráfico, indicador, tabla, puente de reservas, compras contra stock, definiciones de un grupo, simulación y fuentes. Diez vistas armadas (panorama, reservas, dólar, precios, dinero y tasas, fiscal, actividad, sector externo, empleo e ingresos, deuda) reemplazan los widgets de una vez.
- **Guía, a la derecha.** El chat de la sección 7. En pantallas angostas es un cajón que se abre con un botón.

Reglas de los widgets:

- Un gráfico acepta hasta ocho series. Si las unidades difieren, dibuja un panel por unidad. Nunca dos ejes en el mismo panel. La alternativa es el cálculo "base 100".
- Una serie puede ser una combinación de dos, fecha por fecha: cociente, diferencia, suma o producto. La combinación lleva la etiqueta "se calcula acá" y usa el último dato publicado de la serie más lenta mientras no sea viejo.
- Cálculos sobre la serie: valor publicado, variación contra el período anterior, variación interanual, diferencia, acumulado y base 100. Un hueco de la fuente no se lee como una variación y la línea se corta ahí.
- Con una comparación activa, cada widget muestra el dato publicado en A y en B (el último en esa fecha o antes, con su fecha real) y la diferencia. La base 100 se apoya en A.
- Cada gráfico tiene su tabla y su descarga CSV, y debajo la fuente y la fecha del último dato.

El estado del tablero es un objeto (`DashboardState`: rango, comparación y lista de widgets) que solo cambia con acciones tipadas (`DashboardAction`) a través de un reductor puro en `@ciutatis/economy`. La línea temporal, el constructor y la guía despachan las mismas acciones, así que deshacer y rehacer valen para las tres. El tablero se guarda en `localStorage` del navegador. "Copiar enlace" lo pone en el fragmento de la URL, que no viaja al servidor. Un tablero que no entra en un enlace que la página aceptaría abrir (24.000 caracteres) no se copia, y el botón lo dice. Abrir un enlace compartido no pisa el tablero guardado del lector: mientras el aviso está en pantalla no se guarda nada, y el lector elige entre quedarse con el tablero compartido o volver al suyo. Un tablero leído de un enlace o del almacenamiento pasa por el mismo validador y pierde lo que el catálogo no tiene.

El snapshot del panel (`panel.json`, formato por columnas: 98 series, unas 227.000 observaciones, alrededor de 635 KB comprimido) se carga solo en esa ruta con un import dinámico. No entra en el bundle inicial del resto de las páginas públicas. El snapshot `phase1.json` sigue siendo el que usa el worker. La pantalla funciona aunque el worker no esté desplegado. Cuando el worker exista, la misma UI puede leer `/api/economy`.

### 6.1 ui-sdk (`vercel-labs/ui`)

Qué es: un kit de comportamientos accesibles (foco, selección, pestañas, listbox, slider) para que un agente arme interfaz. No es una librería de gráficos. Repositorio `https://github.com/vercel-labs/ui`, licencia Apache-2.0. Versiones fijadas: `@ui-sdk/react@0.1.0-beta.25` y `@ui-sdk/core@0.1.0-beta.25`. Siguen en beta: un control primario puede cambiar de API. Peer `react >= 19`. El landing ya usa React 19. Encaja para los controles.

La fase 1 lo usó en las pestañas del grupo, el selector de año base y el slider del shock cambiario. El tablero ampliado no lo usa: sus controles son botones, campos y menús nativos, y el arrastre de widgets usa `@dnd-kit`, que el landing ya tenía. Los gráficos son SVG propio: ui-sdk no trae charts, y sumar otra librería de charts no hace falta para líneas, barras y cascada.

No se usa como "el agente que modifica el frontend en producción". El readme empuja a darle el skill al agente de código. Eso editaría el repositorio. Acá el agente de la pantalla solo devuelve un parche de vista.

## 7. Agente

La guía del tablero es `assist()` en `@ciutatis/economy`. Corre en el navegador, sobre el snapshot. Lee el mensaje con un vocabulario fijo en español e inglés y devuelve un texto, las citas (serie, valor, unidad, fecha, editor) y una lista de `DashboardAction`. El tablero aplica esas acciones con el mismo reductor que usa el resto de la pantalla, y cada respuesta trae un "Deshacer". Sigue sin modelo de lenguaje (decisión 4): un texto que no reconoce no produce ninguna acción, y la respuesta lo dice y sugiere pedidos que sí entiende.

Qué entiende:

| Pedido | Ejemplo | Acción |
|---|---|---|
| Rango | "últimos 5 años", "desde marzo de 2024", "el gobierno de Macri", "toda la historia" | `setRange` |
| Comparación | "compará diciembre 2023 con hoy", "sacá la comparación" | `setCompare`, `clearCompare` |
| Agregar | "agregá inflación mensual en barras", "tabla de reservas", "agregá el dólar blue", "agregá el riesgo país", "agregá la brecha cambiaria" | `addWidget` |
| Combinar | "base monetaria en dólares", "exportaciones menos importaciones", "juntá salarios e IPC en base 100" | `addWidget` con una serie combinada, o `mergeWidgets` |
| Editar y quitar | "pasá reservas a área", "sacá el gráfico de tasas" | `updateWidget`, `removeWidget` |
| Vistas | "cargá la vista fiscal", "vaciá el panel", "reiniciá" | `replaceWidgets` |
| Simulaciones | "año base 2015", "compras en cero desde el 13/12/2023" | `addWidget` de simulación |
| Preguntas | "¿cuánto valía el dólar el 13/12/2023?" | Ninguna. Responde con el dato y su cita |

Un mensaje puede traer varios pedidos ("mostrame los últimos 5 años y sacá la comparación"). Se leen de a uno, cada uno contra el tablero que deja el anterior. El mensaje tiene el mismo tope de 500 caracteres que en el worker. El límite de 30 pedidos cada 10 minutos de la sección 5.2 no se aplica acá: la guía corre en la página y no llama a ningún servicio, así que no hay un recurso que cuidar. Ese límite sigue valiendo para la ruta del worker.

Del lado del worker siguen las dos capas de la fase 1, con la misma función pura en el medio.

1. `guide()` en `@ciutatis/economy`. Lee el store, cita serie, fuente y fecha, devuelve un texto y un parche de vista (`group`, `seriesIds`, `from`, `to`, `baseYear`, `fxShockPct`). No escribe.
2. Durable Object `EconomyGuide`, subclase de `Agent` del paquete `agents` (Cloudflare Agents SDK, MIT). Versión fijada: `agents@0.37.1`. `onRequest` llama a `guide()` y, si el JSON es inválido o la entrada no pasa la validación, responde 400. La ruta pública no llama a `getAgentByName` con un id elegido por el cliente: `guide()` corre en el worker y la vista vuelve en la respuesta. El paquete declara peers de IA como opcionales. No se instala Workers AI ni una API key de modelo.

Simulaciones, todas etiquetadas como contabilidad sobre series publicadas, no como un modelo causal:

| Pedido | Qué hace |
|---|---|
| Año base del TCR | `indice(t) / promedio del año × 100` |
| Shock del tipo de cambio sobre un stock en pesos | El usuario pasa el stock en pesos. USD = stock / tipo de cambio. USD' = stock / (tipo de cambio × (1 + shock)). No inventa el stock de deuda |
| Compras apagadas desde una fecha | `stock_sim(t) = stock(t) − suma de la variable 78 desde el día siguiente a la fecha`. El resto de los flujos queda igual. El gráfico compara las dos líneas |

Si el mensaje pide netas FMI o dólar futuro, la respuesta dice que no hay serie y muestra las definiciones vecinas que sí tienen número. Blue, MEP ("dólar bolsa"), CCL ("contado con liqui", "cable") y riesgo país tienen número desde la fuente no oficial, y la respuesta que dibuja o cita uno de ellos agrega una línea que dice que no es un dato oficial. "Brecha" a secas sigue siendo minorista sobre mayorista. "Brecha cambiaria" es blue sobre mayorista. "Brecha entre el blue y el oficial" o "entre el CCL y el MEP" arma un solo cociente con las dos cotizaciones nombradas, en ese orden. El dólar tarjeta y el dólar cripto se responden como huecos (`fx.card`): la fuente los releva y no se conectaron. Con un snapshot sin esa fuente, los cuatro vuelven a responderse como huecos.

Límite de uso: el de la sección 5.2, 30 requests cada 10 minutos por IP, no por clave de sesión. Mensaje de más de 500 caracteres: 400. Un `EconomyInputError` del Durable Object también sale como 400.

## 8. Fases

**Fase 1 (implementación propuesta en [#23](https://github.com/sinequix/ciutatis/pull/23) y [#25](https://github.com/sinequix/ciutatis/pull/25); este pull request solo trae el diseño).** Esquema D1, conectores de lo que respondió, backfill a snapshot, API de consulta en el worker, panel, agente determinista, clase DO en código. Cron comentado y cola sin escritura.

**Tablero ampliado.** Línea temporal con rango y comparación, widgets que se arman y se combinan, guía a la derecha que modifica el tablero, las 4 series no oficiales de la sección 2.4 y las 46 series de la sección 2.3, entre ellas el IPC nacional y la recaudación total que estaban anotados para la fase 2. Todo corre en el navegador sobre `panel.json`. No cambia el worker ni el esquema D1.

**Fase 2.** Apertura de estacionales del IPC, recaudación por tributo (CSV 142/172), stock y perfil de deuda si la Secretaría de Finanzas publica un archivo estable, índice de comunicaciones si aparece un JSON, y los términos de uso del riesgo país y de las cotizaciones paralelas por escrito antes de un despliegue público.

**Fase 3.** Backfill largo de las 4037 variables monetarias a R2 + D1, con el cron prendido y el plan que alcance para las escrituras. Cola por ventanas. Revisiones comparadas entre vintages en la UI.

**Fase 4.** La curva soberana vigente solo si hay un proveedor con licencia, y un proveedor con licencia para MEP, CCL y blue que reemplace a la fuente no oficial. Riesgo país y TCR ya se pueden superponer en un widget en base 100.

## 9. Decisiones

1. Aplicar `0011_economy.sql` en el D1 `ciutatis-db` de la cuenta. Es la base que ya está en producción para el portal cívico. La migración solo agrega tablas `economy_*`.
2. Crear el worker, el bucket R2 y la cola si entran en el plan free. La clase Durable Object SQLite también entra en el plan free. No se activa Workers Paid.
3. El panel vive en el sitio público: inglés en `/economy`, español en `/es/economia`.
4. El agente sigue sin modelo de lenguaje. Un modelo suma costo y una superficie de prompt injection.
5. Netas FMI, dólar futuro y la curva AL30/GD30 se muestran como definiciones sin número hasta tener fuente. **Cambiada el 2026-12-18 por Jorge:** blue, MEP, CCL y riesgo país dejaron de ser huecos y se muestran desde una fuente no oficial, marcados en cada lugar donde aparece el número (sección 2.4). Antes de esa fecha esta decisión los dejaba sin número.
6. **Bloqueante para tratar las series del BCRA y del FMI como contenido público redistribuible.** Desde el 2026-12-18 también alcanza a las cuatro series de la fuente no oficial: ArgentinaDatos permite el uso con cita, pero no relicencia lo que toma de DolarApi y de Ámbito, y falta saber de quién es el índice de riesgo país. El JSON del BCRA no trae licencia machine-readable y pide citar la fuente. El DataMapper del FMI está bajo copyright del FMI. El snapshot de la fase 1 las incluye para la revisión interna. Antes de presentarlas como un producto de datos abiertos hace falta el texto legal del BCRA y un permiso escrito del FMI. El Banco Mundial y la SSPM (CC BY 4.0) pueden mostrarse con atribución. Central de Deudores no se llama.

## 10. Qué no hace este diseño

- Este pull request no corre `wrangler deploy`, `d1 execute --remote`, ni crea buckets, colas o clases. Eso, si Jorge lo pide, es un paso aparte del markdown.
- No cambia el plan de Cloudflare y no activa un plan pago.
- No agrega runners self-hosted a los workflows.
- No commitea secretos.
- No scrapea BYMA, BNA ni el buscador de comunicaciones.
- No recomienda probar Central de Deudores.
- No publica un endpoint que llame a un modelo pago.
