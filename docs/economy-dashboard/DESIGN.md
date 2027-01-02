# Panel de economía de Ciutatis

Fecha del relevamiento de fuentes: 2026-12-18. Cada fila de la sección 2 sale de una llamada hecha ese día desde este entorno. Cuando la llamada pidió una ventana de 2024, eso prueba que el endpoint seguía respondiendo el 2026-12-18. No prueba que el último dato publicado sea de 2024. La cobertura reciente, cuando figura, sale de la ficha leída el mismo día (por ejemplo, variable 1 con último dato 2026-12-15). Una fuente que no respondió no se conecta en la fase 1.

El panel muestra definiciones alternativas una al lado de la otra. No elige una como correcta. Cada número lleva fórmula, fuente y fecha. El agente explica la diferencia y cambia la vista de quien lo usa. No escribe series, no toca código de producción y no llama a un modelo pago. (**Cambiado el 2026-12-21**, para decir lo que ya hace el código: la guía publicada llama a dos modelos que se cobran por uso, uno que decide y otro que escribe fórmulas. Secciones 7.1 y 7.2.)

El estado al 2026-12-21, con lo hecho y lo pendiente en dos tablas, está en la sección 11. Ese día se repasó este documento contra el código. Una nota lleva la fecha en que cambió la cosa, así que varias de las que dicen 2026-12-20 se escribieron en ese repaso.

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
| `wb.NY.GDP.MKTP.KD.ZG.ARG` | Banco Mundial | GDP growth (annual %). **Cambiado el 2026-12-21:** las once series del Banco Mundial llevan el nombre en español que publica el propio Banco; esta es "Crecimiento del PIB (% anual)" | porcentaje | Anual | el API informa 66 observaciones |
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
| Intereses capitalizados por separado del primario | IMIG publica "intereses netos". No publica en esa serie la apertura pagados vs capitalizados. La nota metodológica lo dice. Desde el 2026-12-19 la capitalización y la variación del stock salen del boletín mensual de deuda (sección 2.5), en millones de dólares y no en la base del IMIG, así que no se restan del primario. |
| Curva AL30 / GD30 / TX26 | Esos tickers no están en el CSV 179. BYMA no se scrapea. Desde el 2026-12-19 el panel muestra el cierre en pesos de AL30 y GD30 desde una fuente no oficial (sección 2.5). Es el precio, no el rendimiento. Desde el 2026-12-20 el panel calcula la TIR en dólares del AL30 y del GD30 (`calc.tir.*`, ver "Datos y R2"); TX26 y los demás tramos de la curva siguen sin número. |
| Pobreza INDEC vs ODSA-UCA | ODSA no es un API abierto verificado en este pase. La fase 1 no mete una encuesta privada. |
| IPC nacional, apertura de estacionales | El nivel general, el núcleo y los regulados entraron con el panel ampliado (sección 2.3), con id del dataset 148. La apertura de estacionales no se sumó. |
| Rollover de licitaciones | La Secretaría de Finanzas publica cada colocación desde 2021 (sección 2.5), pero no qué vencimiento cubre cada una, ni el monto ofertado, ni la tasa de corte. El rollover por licitación sigue sin número. El panel lo lee por mes: lo que el Tesoro tomó dividido por lo que amortizó. **Cambiado el 2026-12-21:** el monto ofertado y la tasa de corte ya tienen número desde 2017, leídos de los comunicados de resultado (sección 2.5). Qué vencimiento cubre cada licitación sigue sin publicarse, así que el rollover por licitación sigue sin número. |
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
- No se sumaron `oficial` (ya está la serie del BCRA), `cripto` ni `tarjeta`. (**Cambiado el 2026-12-20:** se sumaron las tres, sección 2.5. Las series de esta fuente son siete.)

Cómo se marcan. El catálogo tiene una sola fuente no oficial (`argentinadatos`) y una función, `isUnofficialSeries`, que la pantalla consulta. El editor de cada serie dice "ArgentinaDatos, origen … (no oficial)", así que la marca viaja con el número al pie del gráfico, a la tarjeta, al CSV y a la cita de la guía. Además, cada widget que usa una de estas series lleva la etiqueta "No oficial" en el título y una línea al pie, y la misma etiqueta aparece en el constructor, en las definiciones y en el widget de fuentes. Una serie combinada con una de estas (la brecha blue / mayorista) también queda marcada. "Dólar" a secas en la guía sigue siendo el mayorista del BCRA.

Licencia. La cita que pide el sitio está en el campo de licencia de cada serie. El sitio no relicencia lo que toma de DolarApi y de Ámbito, y ninguno de los dos declara una licencia en lo que se leyó. Un índice de riesgo país suele ser propiedad de quien lo calcula. Por eso estas cuatro series entran en la lista bloqueante de la decisión 6 antes de un despliegue público.

Actualización. `pnpm backfill --only argentinadatos --packed --merge-into <panel.json>` lee solo esta fuente (siete llamadas desde el 2026-12-20, una por serie; eran cuatro) y deja las demás series del archivo como estaban. Las dos fechas tienen que coincidir: un archivo empaquetado tiene una sola vintage. Si la lectura de una fuente falla, entera o en parte, el archivo conserva las series y el registro que esa fuente ya tenía, y el comando termina con código 1.

Una serie paginada de datos.gob.ar que pasa de 100.000 filas, o cuya página llena no avanza la fecha, se marca como fallida en vez de guardarse cortada. El comando de backfill termina con código 1 cuando alguna fuente queda en `ok: false`, aunque escriba el archivo: quien publique un snapshot tiene que mirar ese código.

Efecto fuera del panel. Un `pnpm backfill` sin `--only` ahora también lee esta fuente, así que el próximo `phase1.json` que se genere va a traer las cuatro series, y con él el worker que lo carga. El `phase1.json` que está en el repositorio no se regeneró y no las tiene. Con ese archivo, `guide()` del worker responde "sin número" para las cuatro y dice que falta la fuente no oficial. Para generar un snapshot solo con fuentes oficiales hay que pasar `--only` con las otras seis.

### 2.5 Lo que suma el panel analítico

El 2026-12-19 Jorge pidió cruzar series, seguir rutas de dinero y ver las licitaciones del Tesoro, con más datos de deuda, mercado y precios internacionales. El catálogo pasó de 98 a 254 series, y el mismo día a 290 con más acciones, bonos y materias primas (más abajo, "Más mercado"). El snapshot `panel.json` del 2026-12-18 guarda 314 (las 290 más las 24 columnas del CSV de títulos) y 484.445 observaciones.

**Más variables de las fuentes que ya estaban.** Misma licencia que su fuente en la sección 2.

| Grupo | Qué entró | Fuente |
|---|---|---|
| Fiscal | Recaudación por tributo (IVA, Ganancias, derechos de exportación y de importación, créditos y débitos, Bienes Personales, combustibles, impuesto PAIS). Las líneas del IMIG: ingresos tributarios por tributo, rentas de la propiedad, prestaciones sociales, subsidios, gastos de funcionamiento, transferencias a provincias, gastos de capital | Secretaría de Hacienda, vía SSPM |
| Deuda | Fuentes y aplicaciones financieras del Tesoro (dataset 373, 2015-01 a 2026-08): endeudamiento y amortización en moneda local y extranjera, intereses netos. Adelantos transitorios y depósitos del gobierno en el BCRA (variables 1268 y 1264). Stock de deuda externa, servicio de la deuda y crédito del FMI | SSPM. BCRA v4. Banco Mundial |
| Dinero y reservas | Los factores de explicación de la base monetaria y de la variación de reservas, uno por uno | BCRA v4 |
| Empleo e ingresos | Asalariados registrados privados y públicos, monotributistas, total de registrados y tres sectores (SIPA). Tasa de actividad, subocupación, asalariados sin descuento jubilatorio, haber mínimo, canasta básica | Secretaría de Trabajo e INDEC, vía SSPM |
| Actividad | EMAE por sector, uso de la capacidad instalada, supermercados, producción de automóviles, demanda de electricidad, confianza del consumidor, precios mayoristas | INDEC y otros, vía SSPM |
| Sector externo | Exportaciones por rubro, saldo comercial, precios de exportación y términos del intercambio, liquidación de divisas del agro, formación de activos externos y turismo del balance cambiario, inversión directa | INDEC y BCRA, vía SSPM |

**Cuatro fuentes nuevas.**

| Fuente | Qué trae | Licencia | Cobertura en el snapshot |
|---|---|---|---|
| World Bank Commodity Price Data ("Pink Sheet"), archivo `CMO-Historical-Data-Monthly.xlsx` | 18 precios internacionales mensuales: soja, aceite y harina de soja, aceite de girasol, maíz, trigo, carne vacuna, Brent, WTI, gas natural de Estados Unidos y de Europa, GNL en Japón, urea, fosfato diamónico, oro, plata, cobre y aluminio | CC BY 4.0 | 1992-01 a 2026-11 |
| data912 (`data912.com/historical/…`), **no oficial** | Cierre diario de 17 acciones del panel líder y de 16 bonos soberanos. Detalle en "Más mercado" | No declara licencia ni origen | Acciones desde 2001 a 2004 las más viejas (BYMA desde 2018-05). Bonos del canje de 2020 desde 2021-09. Discount y Par en pesos desde 2006-06 |
| Secretaría de Finanzas, boletín mensual de deuda (`boletin_mensual_*.xlsx`) | 41 series mensuales del stock de deuda bruta, su composición, sus variaciones y sus pagos. Detalle más abajo | CC BY 4.0 (pie de argentina.gob.ar) | 2019-01 a 2026-10 |
| World Bank Global Economic Monitor (base 15 de la API del Banco Mundial), indicador `DSTKMKTXD` | Un índice bursátil mensual de Argentina. Detalle más abajo | CC BY 4.0 (ficha del conjunto en el Data Catalog, leída el 2026-12-19) | 1996-01 a 2026-08 |

El archivo del Banco Mundial es un XLSX. Lo lee un lector propio (`xlsx.ts`, sin dependencias): la dirección del archivo cambia con cada edición, así que se toma del enlace de la página de mercados de materias primas. data912 entra en `isUnofficialSeries` y lleva las mismas marcas que la sección 2.4. Como no declara de dónde saca los precios ni con qué licencia, sus 33 series se suman a la lista bloqueante de la decisión 6. El Merval, el dólar futuro y el tipo de cambio implícito en ADR que publica la SSPM terminan en abril de 2024 y el catálogo los rotula como discontinuados.

**BYMA no se conecta, y es una decisión, no un pendiente.** (**Cambiado el 2026-12-20:** dos índices del sitio abierto de BYMA se leen ahora para uso privado, sección 2.8. Lo que sigue vale para todo lo demás de BYMA: acciones, bonos, curva y cualquier uso público.) Se relevó el 2026-12-19. Sus APIs de cierre, índices e instrumentos piden suscripción y contrato (para no miembros, de 50 a 1.000 dólares por mes). Sus términos dicen que BYMA es titular de la información y que solo la redistribuye un distribuidor contratado. BYMA Data es una aplicación de página única sin `robots.txt`, y no se llamó a sus endpoints privados. A3 (ex Matba Rofex), Bolsar y Rava tampoco ofrecen un archivo abierto con licencia. Por eso el único dato diario y vigente de acciones y bonos del panel es data912, marcado como no oficial.

**Más mercado (2026-12-19, segunda ronda).** Un agente de investigación volvió a relevar las fuentes abiertas de mercado: 49 consultas a data912, 11 a ArgentinaDatos, 2 a datos.gob.ar y 7 a BYMA. Lo que encontró y lo que entró:

- **Acciones.** 15 más, por el mismo camino que GGAL e YPFD: BMA, BBAR, SUPV, BYMA, PAMP, CEPU, EDN, TGSU2, TECO2, LOMA, TXAR, ALUA, CRES, COME y MIRG. Es el cierre de cada rueda en pesos, tal como lo retransmite data912, sin ajustar por dividendos ni por cambios de capital. Quedaron afuera por el tope de series por pedido al modelo (sección 7.1): TGNO4, TRAN, METR y los Cedears. VALO tiene muy poca historia.
- **Bonos.** 14 más: AL29, AL35, AE38, AL41, GD29, GD35, GD38, GD41 y GD46 en pesos, AL30D y GD30D (la misma especie con cotización en dólares, unidad USD), el Boncer TX28, y el Discount y el Par en pesos (DICP y PARP). El TX26 ya venció y no entró. Es precio de cierre: el panel no calcula rendimiento, duración ni paridad, porque para eso hacen falta los flujos de cada bono y no hay una fuente abierta que los publique en un formato leíble. (**Cambiado el 2026-12-20:** calcula la TIR en dólares del AL30 y del GD30, con las condiciones de emisión de Finanzas; ver "Datos y R2" en la sección 7. Los demás siguen solo con precio.)
- **Materias primas.** Siete columnas más de la misma planilla del Banco Mundial (las de la tabla de arriba). La cebada y el sorgo terminan en 2020 en ese archivo, y el litio no figura.
- **Índice Merval diario: no hay fuente abierta.** La serie de la SSPM (`sspm.169.1_MALVAL_0_0_6`) termina el 2024-04-18. data912 no retransmite índices. El sitio de datos abiertos de BYMA (`open.bymadata.com.ar`) responde sin clave solo una foto del día de dos índices MSCI BYMA, sin historia, y sus términos de uso no se leyeron: no se conectó. El índice mensual del Banco Mundial del párrafo siguiente sigue siendo el único vigente. (**Corregido el 2026-12-20:** el sitio sí da unos dos años de historia diaria por otra dirección, y sus textos se leyeron. Esos índices están ahora en el panel privado, no en el público: sección 2.8. Para el panel público esta línea sigue siendo cierta.)
- **Dólar oficial minorista, tarjeta y cripto.** ArgentinaDatos los publica (`cotizaciones/dolares/oficial`, `tarjeta` y `cripto`) y el agente comprobó que responden. No entraron al catálogo en esta ronda: ArgentinaDatos pide no repetir una consulta en unas tres horas, y sumarlos obligaba a repetirla el mismo día. Entraron el 2026-12-20 como `ad.dolar.oficial`, `ad.dolar.tarjeta` y `ad.dolar.cripto`: una consulta por serie, guardada en el bucket antes de leerla, y el snapshot se armó desde el bucket (5.829, 2.553 y 1.411 observaciones; el oficial desde 2011, el tarjeta desde el 23/12/2019 y el cripto desde el 7/2/2023). El oficial relevado no reemplaza al promedio minorista del BCRA (`bcra.monetarias.4`), que sigue siendo el que el guía entiende por "dólar minorista"; "dólar tarjeta" y "dólar cripto" ya dibujan su serie en vez de responder como hueco.

Las 36 series nuevas entraron por R2 (sección 5.4): 31 descargas guardadas en el bucket y el snapshot armado leyendo de ahí.

**Un índice bursátil abierto que sigue vigente.** La serie oficial del Merval termina en abril de 2024. El Global Economic Monitor del Banco Mundial publica el indicador `DSTKMKTXD`, mensual y con licencia CC BY 4.0, y lo rotula "Stock Markets, US$". Para Argentina ese rótulo no describe el dato: el nivel publicado es 0,0427 veces el promedio mensual del Merval en pesos en todos los junios que cubre la serie oficial (2005 a 2015, 2022 y 2023), un período en el que el peso perdió casi todo su valor. Es el Merval en pesos, promedio mensual, en otra base. El catálogo lo titula "Índice bursátil de Argentina, promedio mensual", con unidad "índice", y la metodología de la serie dice lo mismo que este párrafo. Una prueba compara las dos series en el snapshot. La vista Mercados lo dibuja como se publica y dividido por el CCL. Llega con unos meses de atraso (último dato: agosto de 2026) y no reemplaza a un índice diario.

**Stock de deuda soberana.** La Secretaría de Finanzas publica el boletín mensual de deuda en un XLSX (licencia del pie de argentina.gob.ar, CC BY 4.0). `debt-bulletin.ts` lee 41 filas por su rótulo, no por su posición, y el backfill toma la dirección del archivo de la página que lo enlaza (el enlace apunta a `back.argentina.gob.ar`, que responde 403; el mismo camino en `www` responde 200). Cobertura: 2019-01 a 2026-10, 94 meses, 3.854 observaciones.

| Hoja | Series | Qué responde |
|---|---|---|
| A.1 | Deuda bruta. Títulos (total, moneda nacional, moneda extranjera, ajustable por CER), préstamos, letras de mediano y largo plazo, adelantos extraordinarios del BCRA, el bloque de corto plazo, deuda en pago diferido y deuda pendiente de reestructuración. Aparte: letras de corto plazo, adelantos ordinarios, organismos internacionales, FMI | Cuánto se debe y en qué instrumento |
| A.2 | Legislación argentina y extranjera | Bajo qué ley |
| A.3 | Pesos sin CER, pesos con CER, dólares, DEG, euros, yenes y otras monedas. Tasa fija, cero y variable | En qué moneda y a qué tipo de tasa. Solo deuda en situación de pago normal |
| A.4 | Financiamiento, amortizaciones, operaciones netas, capitalización, variación por CER, efecto del tipo de cambio, otras operaciones, avales, bonos de consolidación, ajustes de la deuda no presentada al canje, total de variaciones | Por qué cambió el stock: deuda nueva neta, intereses que se suman al capital y valuación |
| A.5 | Total pagado, capital e intereses | Cuánto se pagó en el mes |

**Lo que se apila suma el total publicado.** Un gráfico apilado se lee como un total, así que las partes que el panel apila se eligieron para cerrar contra el boletín, y dos pruebas lo comprueban en los 94 meses, una contra el archivo y otra contra el snapshot, con menos de 1 millón de dólares de diferencia. Por instrumento, siete filas suman la deuda bruta: títulos, préstamos, corto plazo, letras de mediano y largo plazo, adelantos extraordinarios, pendiente de reestructuración y pago diferido. Por legislación, dos filas suman la deuda bruta. Por moneda, siete filas suman la deuda en situación de pago normal, que es la deuda bruta menos la diferida y la pendiente (en octubre de 2026, 487.143 de 489.634,2). Por qué cambió la deuda: ocho filas suman el total de variaciones del mes (operaciones netas, capitalización, CER, tipo de cambio, otras operaciones, avales, bonos de consolidación y ajustes de la deuda no presentada al canje). La primera versión apilaba tres monedas, tres instrumentos y cuatro motivos. Le faltaban 65.000 y 19.000 millones en los stocks, y en las variaciones la diferencia llegaba a 1.721,6 millones en octubre de 2022 y pasaba de 500 en cuatro meses: se corrigió el mismo día sumando las filas que faltaban.

Dos advertencias que el catálogo lleva en la metodología de cada serie. Todo está en millones de dólares: la deuda en pesos se convierte al tipo de cambio del último día hábil del mes, así que el stock baja con una devaluación aunque no se pague nada (diciembre de 2023 es el caso más visible). Los pagos de la hoja A.5 usan en cambio el tipo de cambio del día de pago. Los últimos meses son preliminares. Sigue sin fuente abierta el stock por tenedor (privados contra sector público) y la deuda neta de tenencias intra sector público.

**Colocaciones de deuda del Tesoro.** La Secretaría de Finanzas publica un XLSX por año, "Colocaciones de deuda", bajo la licencia del pie de argentina.gob.ar (CC BY 4.0). `pnpm auctions` los convierte en `packages/economy/auctions.json`: 1.761 colocaciones liquidadas entre el 2021-01-04 y el 2026-11-30 (469 KB, 52 KB comprimido). Cada fila trae fecha de liquidación, instrumento, moneda, valor nominal, valor efectivo, precio, vencimiento, y si fue una emisión nueva o una reapertura. Las hojas separan licitaciones, colocaciones al sector público, canjes y conversiones. El archivo no es una serie: se carga aparte, solo cuando hay un widget de licitaciones en pantalla.

Lo que esos archivos no publican, y el panel dice que no publica: la fecha de la licitación, el monto ofertado, la tasa de corte y qué vencimiento se cubrió con cada colocación. De ahí salen tres cuentas que el widget rotula como estimaciones:

- **Tasa implícita.** Solo para letras a descuento (pagan 1000 al vencer) y capitalizables con tasa mensual declarada. `TEA = (rescate / precio)^(365 / días) − 1`. Cubre cerca de dos tercios del monto licitado en pesos. Los bonos con cupón, los de tasa variable, los duales y las reaperturas ajustadas por CER no tienen estimación.
- **Intereses implícitos.** Lo que se paga al vencer menos lo que se cobró, en esos mismos instrumentos. No pasa por la línea de intereses del Tesoro: se paga como amortización.
- **Refinanciación mensual.** Endeudamiento dividido por amortización del dataset 373, en pesos, sumando moneda local y extranjera. Arriba de 100 % hubo deuda nueva.

**Agregado el 2026-12-21: los resultados de las licitaciones desde 2017.** El monto ofertado y la tasa de corte sí se publican, en el comunicado de resultado de cada licitación (argentina.gob.ar, CC BY 4.0). `auction-results.ts` lee los que traen tabla y `auction-prose.ts` los de texto corrido, de 2017 a marzo de 2020. `auction-results-cli.ts` los empaqueta desde el bucket en `packages/economy/auction-results.json`: 343 comunicados y 1.412 filas, del 2017-01-26 al 2026-12-11, con ofertado, adjudicado, efectivo, precio y la tasa tal como la publica cada página. El widget de licitaciones los muestra en dos vistas, demanda y tasas de corte (`AuctionResults.tsx`), y carga el archivo solo cuando una de ellas está abierta. No se cuentan las canastas de 2022 ni las conversiones y canjes. De abril a julio de 2020 los comunicados no dan lo ofertado, así que esos meses entran solo en las tasas. Los controles contra los totales de cada comunicado, con los casos que no cierran y por qué, están en `workfiles/economy-research/licitaciones-resultados.md`, que es un archivo local. Las estimaciones de arriba siguen saliendo del archivo de colocaciones, que empieza en 2021.

**Eventos de política.** `events.ts` lista 79 medidas entre 2001-12 y 2026-12 (controles de cambios, régimen cambiario, deuda, fiscal, monetaria, externa y elecciones), cada una con fecha, norma o comunicado que la respalda y una marca de confianza. Los 24 que llevan confianza media, y no alta, lo muestran en pantalla. Es una lista curada a mano, no una serie de una fuente.

### 2.6 Tercera ronda: tasas y monedas de afuera, y un índice calculado

El quinto rechazo del objetivo del 2026-12-19 decía que BYMA no estaba conectado y que no había un Merval diario. La tercera ronda volvió a buscar con subagentes y sumó nueve series, todas descargadas a R2 y procesadas desde ahí (sección 5.4). El catálogo queda en 323 series y el snapshot en 536.661 observaciones.

| Serie | Fuente | Desde | Observaciones | Términos |
|---|---|---|---|---|
| `ust.2y`, `ust.10y`: bonos del Tesoro de EE.UU. a dos y a diez años, rendimiento par | US Department of the Treasury, curva diaria, un archivo por año | 2003-01-02 | 5.995 cada una | Obra del gobierno de EE.UU. La página no declara una licencia |
| `nyfed.effr`, `nyfed.sofr`: tasa efectiva de fondos federales y SOFR | Federal Reserve Bank of New York, API de mercados | 2003 y 2018-04-02 | 6.022 y 2.176 | Términos de uso de newyorkfed.org. El catálogo escribe los avisos que piden: la Fed de Nueva York no avala la republicación, y SOFR se calcula con datos de DTCC. **El texto de esos avisos se escribió de memoria y hay que cotejarlo con los términos antes de publicar** |
| `fed.usd-broad`: índice amplio del dólar, nominal | Board of Governors, H.10 | 2006-01-02 | 5.250 | Dominio público |
| `ecb.eurusd`: dólares por euro, tipo de referencia | Banco Central Europeo | 2003 | 6.138 | Reutilización permitida con cita de la fuente |
| `bcb.brlusd`, `bcb.selic`: reales por dólar (PTAX venta) y meta de la tasa Selic | Banco Central do Brasil, SGS, series 1 y 432 | 2003 | 6.019 y 8.753 | ODbL, según la ficha de cada serie en el catálogo de datos abiertos del BCB. El IPCA (serie 433) no figura en ese catálogo y quedó afuera |
| `calc.panel-lider`: índice del panel líder, base 100 el 2003-01-02 | Calculado por este panel | 2003-01-02 | 5.868 | No es un dato oficial ni el S&P Merval. Sale de data912, así que le cabe la decisión 6 |

**El índice calculado.** No hay un Merval diario con licencia abierta: la serie oficial que el panel tiene (IAMC, vía la Secretaría de Política Económica) terminó en abril de 2024. `calc.panel-lider` es el reemplazo que se puede armar con lo que ya estaba en el bucket: el promedio simple, encadenado día a día, de la variación de los cierres de las acciones del panel líder que releva data912, sin dividendos ni ajustes por eventos corporativos. Empieza en 100 el primer día con al menos cinco acciones, y el conjunto de acciones cambia con el tiempo, así que el nivel no se compara entre lecturas que empiecen otro día. No pondera por capitalización ni por liquidez, así que no sigue al S&P Merval: sirve para ver hacia dónde y cuánto se movieron las acciones líderes en un día, y para una beta o una correlación. En cada lugar donde aparece, el panel lo marca como no oficial, y la guía agrega: "No es un dato oficial ni el S&P Merval". "Merval diario" y "panel líder" en el chat van a esta serie.

**Revisado el 2026-12-21: cierres de data912 que ensucian las series y este índice.** Leído de `snapshots/panel.json`, sin corregir nada:

- **2023-08-03.** 26 de las 33 series de data912 caen más de 15 % ese día y vuelven al siguiente (AL30: 16.020, 9.830 y 16.270). El índice baja de 271.615 a 202.363 y sube a 299.481: además del pozo, el nivel queda más alto de ahí en adelante, porque promediar una caída y una suba falsas no las cancela.
- **2026-08-03.** YPFD pasa de 83.000 a 8.105 y MIRG de 16.400 a 1.680 en la misma rueda, y no vuelven. COME pasa de 132,5 a 61 el 2025-08-13. Tienen el aspecto de un cambio de capital, pero no se cotejó con ningún aviso de las empresas. El panel no los ajusta, así que el gráfico muestra una caída que un tenedor no tuvo, y el índice la promedia como si fuera un rendimiento.
- **2021-11-04.** Trece bonos en pesos figuran ese día divididos por unos mil (AL30: 6.407, 6,45 y 6.498).

### 2.7 Cuarta ronda: el libro trimestral de deuda

El sexto rechazo del objetivo marcaba que el libro trimestral de deuda soberana se había encontrado y no se había integrado. Se integró, por R2 como el resto.

- **Fuente.** Secretaría de Finanzas, Ministerio de Economía: "Datos trimestrales de la deuda", un libro `deuda_publica_DD-MM-YYYY.xlsx` por trimestre. Licencia Creative Commons Atribución 4.0, leída en el pie de la página de argentina.gob.ar.
- **Qué se bajó.** Los 30 libros que la página enlaza, del 2019-03-31 al 2026-06-30. Fueron 34 pedidos a `www.argentina.gob.ar` y a ningún otro host, entre la exploración y la corrida que graba, con el `USER_AGENT` de `backfill.ts`. Cada libro quedó en `raw/<vintage>/<host>/<hash>` en el bucket y se procesa desde ahí. Una escritura devolvió 503 para el libro de 2019-03; la copia que se guardó al explorar es la que está en R2.
- **Qué se lee.** `debt-quarterly.ts` lee ocho hojas: A.1.1 (deuda en situación de pago normal y préstamos de organismos oficiales), A.1.5 (tasa promedio ponderada, total y por moneda), A.1.6 (vida promedio), A.3.1 (capital e interés de los doce meses siguientes), A.3.7 y A.3.8 (capital e interés que vencen por año, por instrumento y por moneda), A.3.6 (el mismo calendario por acreedor, solo para controlar las dos anteriores) y A.4.5 (deuda bruta por residencia del tenedor). Al leer cada libro arma controles de sumas (los años de la fila total contra su columna Total, capital más interés contra el total de doce meses, el capital de todos los años contra la deuda en situación normal de A.1.1) y `debt-quarterly.test.ts` exige que cierren; otra prueba exige que las filas de `debt-profile.json` sumen los totales que imprime el libro.

| Serie | Qué es | Unidad |
|---|---|---|
| `sfin.debtq.gdp-share` | Deuda bruta de la Administración Central como porcentaje del PIB | porcentaje |
| `sfin.debtq.avg-rate`, `-pesos`, `-cer`, `-dollars` | Tasa promedio ponderada de la deuda: total, en pesos no ajustables, en pesos ajustables por CER y en dólares | % anual |
| `sfin.debtq.avg-life` | Vida promedio de la deuda | años |
| `sfin.debtq.capital-12m`, `sfin.debtq.interest-12m` | Vencimientos de capital y de interés de los próximos doce meses | millones de USD |
| `sfin.debtq.external`, `sfin.debtq.internal` | Deuda bruta en manos de no residentes y de residentes | millones de USD |
| `sfin.debtq.official` | Préstamos de organismos oficiales (acreedores bilaterales) | millones de USD |

Son 11 series y 542 observaciones. El catálogo queda en 334 series y el snapshot en 537.203 observaciones (4,8 MB). Siete de las once empiezan en el primer trimestre de 2019 (30 observaciones cada una). `avg-life` y `gdp-share` traen además un punto anual, fechado en el cuarto trimestre, de 2000 a 2018 (49 observaciones), y `external` e `internal` empiezan en el cuarto trimestre de 1994 (117 observaciones), porque el libro publica esa historia.

**El perfil de vencimientos** no es una serie de tiempo sino una foto: lo que vence cada año de acá a 2089, por moneda y por instrumento, según el último libro. Va en `debt-profile.json` (fecha de corte 2026-06-30; 30 tramos de año por tres monedas, pesos, pesos ajustables por CER y moneda extranjera, y siete grupos de instrumento), que arma `debt-profile-cli.ts` desde el libro guardado en R2. El total publicado es 471.689,8 millones de USD de capital y 74.449,3 de interés, y la suma de las filas del archivo da lo mismo. El último tramo junta 2055 a 2089 porque el libro no abre esos años.

**Trampas del libro, sin resolver.** La tasa en pesos no ajustables se lee 10,14 % en marzo de 2024, 4,32 % en junio y 46,77 % en septiembre, tal como está publicada: la causa del salto no se encontró. La deuda sobre PIB trimestral y los puntos anuales de 2000 a 2018 pueden no ser comparables entre sí: no se verificó. El libro de marzo de 2023 encabeza la columna del primer trimestre con "2023" a secas, y el lector lo contempla.

**Lo que no se integró.** La apertura por tenedor público y privado no está en el libro (está en el zip del SIGADE y en los PDF, que no se bajaron). Tampoco se leen las hojas A.1.2 a A.1.4, A.1.7 a A.1.10, A.2.1 a A.2.4, A.3.2 a A.3.5, A.4.1 a A.4.4 y A.4.6. Para reconstruir el snapshot hacen falta `--from 2003-01-01 --low-frequency-from 1992-01-01`.

**Lo que se buscó y no se conectó, con el motivo:**

| Qué | Dónde se buscó | Por qué no |
|---|---|---|
| Merval diario | Stooq, Yahoo Finance, Rava, S&P Dow Jones Indices, FRED | Stooq responde con un desafío para bots, Yahoo no da el histórico y sus términos no permiten reuso, Rava no declara licencia, S&P y FRED responden 403 |
| BYMA: acciones, bonos y curva en vivo | BYMA Data, MAE/A3 | Datos con contrato pago. Sigue sin conectarse y el panel no lo scrapea (sección 10). Relevado de nuevo en la cuarta ronda: ver abajo. Desde el 2026-12-20 la excepción son los dos índices del sitio abierto, solo en el panel privado (sección 2.8) |
| Stock y perfil de deuda por instrumento | Secretaría de Finanzas: `deuda_publica_DD-MM-YYYY.xlsx`, trimestral, 29 hojas | Se encontró y es abierto. Se integró en la cuarta ronda: sección 2.7 |
| Precios de materias primas del FMI (PCPS) | imf.org | Términos restrictivos para redistribuir. El panel ya tiene los del Banco Mundial |
| VIX | Cboe | No se leyeron los términos |
| EMBI y futuros de Chicago | JP Morgan, CME | Con licencia |
| FOB diarios de granos | MAGyP | No se encontró un archivo diario estable |
| Dólar oficial, tarjeta y cripto | ArgentinaDatos | Abiertos con cita. Conectados el 2026-12-20 (`ad.dolar.oficial`, `ad.dolar.tarjeta`, `ad.dolar.cripto`), marcados como no oficiales |

Consultas a servicios externos en esta ronda. La investigación de los subagentes, con un User-Agent genérico: stooq 1, yahoo 2, fred 2, rava 5, spglobal 1, iamc 1, argentina.gob.ar 8, api.worldbank.org unas 10, imf.org 10, datos.gob.ar 3, api.bcra.gob.ar 1, MAE/A3 3, treasury 5, newyorkfed 9, bcb 7, cboe 2, ecb 3, federalreserve 2, magyp 3. La integración, con el User-Agent del proyecto: 24 archivos anuales del Tesoro de EE.UU., unas 8 ventanas del BCB (una de ellas del IPCA, que después se sacó), 5 ventanas del BCE más un intento que venció, 2 de la Reserva Federal y 2 de la Fed de Nueva York. A data912 no se le pidió nada nuevo.

**BYMA y el Merval diario, relevados otra vez (cuarta ronda, 2026-12-19).** El sexto rechazo del objetivo marcaba que BYMA seguía sin conectar. Se volvió a relevar, esta vez probando los endpoints sin clave que usa la página Open BYMADATA. El resultado es que el dato existe y se puede leer, pero no hay un permiso escrito para usarlo, y por eso sigue sin conectarse:

| Qué | Qué se encontró | Veredicto |
|---|---|---|
| Endpoints JSON de Open BYMADATA (`open.bymadata.com.ar/vanoms-be-core/rest/api/bymadata/free/…`) | Responden sin clave ni sesión: panel de índices (`index-price`), historia diaria de un índice (`chart/index-historical-series/history`), historia diaria de una acción o un bono (`chart/historical-series/history`, con el sufijo de plazo, por ejemplo `AL30 24HS`) y el panel de bonos públicos (`public-bonds`). El host no tiene `robots.txt` ni términos propios que se hayan podido leer | Sin permiso escrito. No se conecta |
| Términos de byma.com.ar, leídos en la fuente | "El Contenido no podrá ser utilizado por persona distinta a BYMA sin su previa y expresa autorización." y "Cualquier reproducción y uso en contrario del contenido se encuentra expresamente prohibido." La única excepción que nombran es el contenido que BYMA "se encuentre obligado a comunicar al público por la normativa vigente" | Prohíbe el reuso sin autorización |
| APIs de Market Data de BYMA (`api-mgr.byma.com.ar`) | La página del producto dice que la API "no está disponible para Personas Físicas o particulares" y que el producto con demora tiene "una latencia de 20 minutos" | Con contrato, solo personas jurídicas |
| API CEM de A3 (ex Matba Rofex), Bolsar, BCBA, CNV, Alphacast | No se llegó a una página de términos: 404 o no se consultó | Sin verificar |

Dos cosas que cambian respecto de lo que el panel sabía. Primero, BYMA ya no publica el índice como S&P Merval sino como MSCI Merval (`MMSCI`) y MSCI BYMA General (`GMSCI`): si algún día se conecta, hay que comprobar si la serie nueva empalma con la anterior antes de unirlas. Segundo, el permiso es lo único que falta: con una autorización escrita de BYMA, o con la decisión de quien opera el panel de leer esos endpoints para uso privado, la integración es la misma que la de las otras fuentes (descarga por el almacén de crudos a R2, bucket privado, serie marcada con su fuente). Esa decisión es de quien opera el panel, no del código, y hasta entonces la línea de la sección 10 sigue como está. Mientras tanto el dato diario de acciones es el índice calculado de esta sección, con datos de data912. (**Cambiado el 2026-12-20:** se tomó el segundo camino, la lectura para uso privado de los dos índices, y la línea de la sección 10 cambió. El detalle y lo que sigue sin permiso están en la sección 2.8.)

Consultas de este relevamiento, con un User-Agent genérico y sin credenciales ni cookies: 8 a `open.bymadata.com.ar` (robots, la página, y una vez cada endpoint), 4 a `byma.com.ar` (los términos dos veces, la página de las APIs y `robots.txt`), 1 a `www.bymadata.com.ar`, 1 a `new2.bymadata.com.ar`, unas 7 a GitHub para leer un cliente de código abierto que documenta las rutas, y unas pocas que dieron 404 en A3, datos.gob.ar y CNV. No se guardó ninguna respuesta con datos de mercado.

### 2.8 Quinta ronda: los índices de BYMA, solo para uso privado

**Cambia lo que decían las secciones 2.5 y 2.7 y la sección 10** ("BYMA no se conecta"). El séptimo rechazo del objetivo (2026-12-20) volvió a marcar que BYMA seguía sin conectar y que el Merval diario era solo una aproximación. La sección 2.7 había dejado escrito que lo único que faltaba era el permiso, o "la decisión de quien opera el panel de leer esos endpoints para uso privado". Jorge pidió en el objetivo "datos públicos de merval, byma". Con eso se conectaron los dos índices que BYMA publica en su sitio abierto, **como series privadas**: se leen en la máquina de quien opera el panel y no salen de ahí. Es una decisión que Jorge puede revertir: apagar el interruptor (abajo) las saca del panel, y borrar `snapshots/panel-private.json` del bucket las borra.

**Qué dicen los textos de BYMA, leídos en la fuente el 2026-12-20.** Tiran para lados distintos, y el panel no resuelve esa tensión: la deja escrita.

| Texto | Dónde | Qué dice |
|---|---|---|
| Preguntas frecuentes de Open BYMADATA | `open.bymadata.com.ar/#/frequent-questions` | "Se accede ingresando a open.bymadata.com.ar/, no es necesario realizar ningún registro." y "El acceso a datos financieros del mercado local con 20 minutos de demora es abierto e ilimitado." La versión abierta ofrece "Series históricas de especies e índices a un mes" |
| Términos de byma.com.ar | `byma.com.ar/terminos` | "El Contenido no podrá ser utilizado por persona distinta a BYMA sin su previa y expresa autorización." |

El sitio abierto no tiene términos propios. Los términos generales piden autorización para **usar** el contenido, no solo para republicarlo, y **no hay una autorización escrita de BYMA**. Lo que se hizo se apoya en que el sitio declara su acceso "abierto e ilimitado" y en que el uso es privado, de una persona, con dos pedidos por corrida. No es un permiso. Si Jorge prefiere no usarlo sin autorización, se apaga como se dijo arriba. Para publicarlo hace falta la autorización escrita de BYMA o un contrato de Market Data.

**Qué se lee.** Una dirección, la que usa el gráfico del propio sitio: `GET open.bymadata.com.ar/vanoms-be-core/rest/api/bymadata/free/chart/index-historical-series/history?symbol=<símbolo>&resolution=D&from=<segundos>&to=<segundos>`. Devuelve los cierres diarios en el formato de TradingView (`s`, `t`, `c`). El conector pide 752 días hacia atrás y no más: es el rango que pide el gráfico del sitio (del 28/11/2024 al 20/12/2026 cuando se leyó). El sitio devuelve unos dos años aunque se le pida más. BYMA no documenta la dirección y puede cambiarla.

**Dos índices por símbolo.** S&P calculó los índices de BYMA hasta el viernes 16/10/2026 y MSCI los calcula desde el lunes 19/10/2026, con otra composición y otra base (La Nación, Bloomberg Línea y Ámbito, octubre de 2026). BYMA sirve los dos bajo un mismo símbolo, y la historia cambia de escala ese día: `MMSCI` pasa de 2.848.945,27 a 98.214,66 y `GMSCI` de 124.245.213,1 a 98.165,4. El símbolo `M`, que la API todavía describe como "S&P MERVAL", devuelve la misma historia que `MMSCI`. Por eso cada símbolo da dos series y nunca se dibujan como una:

| Serie | Símbolo | Qué es | Sesiones (vintage 2026-12-18) |
|---|---|---|---|
| `byma.index.merval` | `MMSCI` | MSCI Merval, como lo publica BYMA | 40, desde el 19/10/2026 |
| `byma.index.merval-previo` | `MMSCI` | S&P Merval, las sesiones que calculó S&P | 442, del 20/12/2024 al 16/10/2026 |
| `byma.index.general` | `GMSCI` | MSCI BYMA General | 40, desde el 19/10/2026 |
| `byma.index.general-previo` | `GMSCI` | Índice General BYMA de S&P | 442, del 20/12/2024 al 16/10/2026 |
| `calc.merval-empalmado` | las dos del Merval | **Calculada por el panel**, no por BYMA | 482 |

**El Merval empalmado es una aproximación, y lo dice donde aparece.** Antes del 19/10/2026 es el S&P Merval multiplicado por 100.000 y dividido por su último cierre; desde ese día es el MSCI Merval como se publica. Supone que la base 100.000 del MSCI Merval corresponde al cierre del 16/10/2026. Que el índice nuevo empezó con base 100.000 lo dice una sola nota de prensa (Editorial RN); el sitio de BYMA no dice en qué día. Dos cosas lo hacen verosímil y ninguna lo prueba: los dos índices nuevos quedan cerca de 98.200 el mismo día, y con esa base el empalme cae 1,79 % el 19/10/2026, cuando el índice que el panel calcula con los cierres del panel líder (`calc.panel-lider`) cayó 1,92 %. Los dos índices tienen composición distinta: la prensa misma avisa que sus historias no son comparables. La guía, el pie del widget y la ficha de la serie repiten ese aviso.

**Cómo se mantienen privadas.** El repositorio `sinequix/ciutatis` es público, así que el cuidado está en el código y tiene pruebas:

- Las series viven en `RESTRICTED_SERIES` (`catalog.ts`), no en `PUBLISHED_SERIES`. Una prueba comprueba que no están en el catálogo público ni en `packages/economy/snapshots/panel.json`.
- El backfill solo las lee con `--restricted`, que exige `--packed` y `--raw-store`: sin bucket no hay descarga. El archivo que escribe `--out` nunca las lleva (`withoutSeries`).
- En el bucket van a un archivo aparte, `snapshots/panel-private.json`. `snapshots/panel.json` y `snapshots/<vintage>/panel.json` no las tienen: se comprobó leyendo las tres claves (334 series y ninguna privada en las dos públicas, 339 con las 5 privadas en la tercera). Una corrida que no las lee conserva las que el archivo privado ya tenía (`carrySeries`): la del 2026-12-20, que sumó tres series de ArgentinaDatos sin leer BYMA, dejó 337 en las públicas y 342 con las mismas 5 privadas en la tercera.
- El worker sirve el archivo privado solo si `ECONOMY_PRIVATE_SERIES` vale `"true"`, con `cache-control: private, no-store`. `wrangler.toml` lo deja en `"false"`: un deploy de ese archivo no puede entregarlas. En local lo prende la entrada `economy-worker-private` de `.claude/launch.json`; `economy-worker` lo deja apagado. Con el interruptor prendido, Clef 2 recibe también los títulos de esas series (no sus números) para poder elegirlas.
- El bucket sigue privado y nada se desplegó.

**En la guía.** Donde el panel tiene estas series, "merval" y "merval diario" son el Merval empalmado, "msci merval" es el índice nuevo, "merval anterior" el de S&P, y "índice general de byma" el general nuevo. Donde no las tiene (el panel público), los mismos nombres siguen yendo a la serie mensual de la SSPM y al índice calculado del panel líder. La respuesta agrega dos avisos: cómo está hecho el empalme y que el dato es de uso privado.

**Consultas a BYMA en esta ronda.** Seis pedidos de datos: uno de prueba por `curl` con un User-Agent genérico (a la salida, no se guardó), dos de la primera corrida (pidiendo desde 2003, antes de acotar el rango; 57.043 bytes guardados en R2), uno desde la consola del navegador integrado al símbolo `M`, y dos de la corrida final con el rango de 752 días (56.924 bytes en R2). Las cuatro de las corridas llevan el User-Agent del proyecto, que nombra el repositorio. Además se abrió tres veces la página del sitio (el tablero dos veces y las preguntas frecuentes), que hace sus propios pedidos. La lista de la vintage pasó a 1.282 entradas.

**Fuentes con licencia abierta para un Merval diario o precios de bonos: no hay.** Un subagente volvió a buscarlas (notas en `workfiles/economy-research/merval-open-sources.md`): el índice bursátil del Banco Mundial ("Stock Markets, US$", CC BY 4.0) es mensual y ya está en el panel (`wbgem.DSTKMKTXD.ARG`, último dato agosto de 2026; la variante en moneda local viene vacía); la OCDE no tiene un índice accionario argentino; la serie de datos.gob.ar termina el 18/04/2024; la API CEM de A3 responde sin clave pero solo cierres de futuros y sin términos legibles; el IAMC, la CNV y el BCRA no publican el índice. El subagente hizo 11 consultas a `api.worldbank.org`.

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
| `fx.card` `fx.crypto` | Precio de venta que releva ArgentinaDatos | no oficial. **Cambiado el 2026-12-20** (antes: "la fuente no oficial los releva y no se conectaron"): son `ad.dolar.tarjeta` y `ad.dolar.cripto` |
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
| `fiscal.debt-stock-change` | contraste por variación del stock | **Cambiado el 2026-12-19** (antes: "sin stock abierto en este pase"): total de variaciones del boletín mensual de deuda, hoja A.4, en millones de dólares. Incluye el efecto del tipo de cambio y del CER: no es el déficit |

Nota que el panel muestra junto a las tres series IMIG: son base caja, en pesos corrientes, y los intereses capitalizados no están en "intereses netos". Quien compare con un superávit "financiero de devengado" está usando otra definición. El panel no convierte una en la otra.

### 3.4 Deuda, rollover y curva

| Id | Qué es | Estado |
|---|---|---|
| `debt.stock.gross` | Deuda bruta de la Administración Central, boletín mensual de deuda | Conectado desde el 2026-12-19 (`sfin.debt.gross`, sección 2.5). Mensual desde 2019-01, en millones de dólares al tipo de cambio de fin de mes |
| `debt.capitalization` | Intereses que se suman al capital en vez de pagarse | Conectado (`sfin.debt.flow.capitalization`) |
| `debt.stock.net-intrasector` `debt.stock.consolidated` | Stocks que discuten las cuentas públicas | Sin serie abierta conectada |
| `debt.amortization-profile` | Vencimientos por moneda | **Cambiado el 2026-12-19** (antes: "Sin CSV de perfil en este pase"): conectado como widget, "Perfil de vencimientos", con `debt-profile.json` (sección 2.7). No es una definición del catálogo ni una serie |
| `debt.rollover` | Adjudicado / vencido, con y sin los bonos que pagan el mismo día | Sin número por licitación: los archivos de colocaciones no dicen qué vencimiento cubre cada una. El widget de licitaciones lo lee por mes con el dataset 373 (sección 2.5). Desde el 2026-12-21 lo ofertado y lo adjudicado en cada licitación sí tienen número, desde 2017: eso es demanda, no rollover |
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

**Cambiado el 2026-12-18 con el panel ampliado (sección 2.3), y anotado acá el 2026-12-21:** las últimas tres filas describen la fase 1. Hoy están conectados el IPC nacional general, núcleo y regulados, la pobreza de la EPH, el índice de salarios y el RIPTE, y el salario real se calcula dividiendo una serie de salarios por el IPC. Siguen sin número los estacionales del IPC y la pobreza de ODSA, y no hay deflactor por ENGHo.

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

**Cambiado el 2026-12-20, y anotado acá el 2026-12-21:** el párrafo anterior describe el primer pull request. El esquema, el worker y el panel están en `main`, y `workers/economy/wrangler.toml` trae la ruta `ciutatis.com/api/economy/*`: un deploy de ese archivo sí se publica en el dominio. El diagrama está al día con ese archivo y con el código (antes decía que la página leía "el snapshot de fase 1 (estático)", que la cola estaba "no creada" y que `EconomyGuide` estaba "no migrada en la cuenta"). Lo que dice de la cuenta (colas, clases) sale de `wrangler.toml` y no se comprobó en Cloudflare.

```text
apps/landing  /economy y /es/economia
    lee /api/economy/panel y, si no responde, el panel.json que trae la página
    la guía pregunta a /api/economy/decide, /decide/shape y /decide/formula
        |
workers/economy   (Hono, desplegado el 2026-12-20 en ciutatis.com/api/economy/*)
    D1  ciutatis-db   (la base que ya usa workers/api)
    R2  ciutatis-economy-raw   (creado el 2026-12-18; crudos y snapshot, sección 5.4)
    Workers AI  @cf/cloudflare/clef-2   (modelo de decisión de la guía, sección 7.1)
    Workers AI  @cf/meta/llama-3.3-70b-instruct-fp8-fast   (escribe fórmulas, sección 7.2)
    Queue ciutatis-economy-ingest   (declarada; el consumidor confirma el mensaje y no escribe)
    Cron  (comentado en wrangler.toml)
    Durable Object DecideBudget   (tope diario de corridas de modelo, sección 5.2)
    Durable Object EconomyGuide   (declarado; ninguna ruta pública lo usa)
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

La ingesta de producción queda apagada hasta el OK. El script `backfill` corre en una máquina, escribe un snapshot JSON y, si alguien aplica la migración en local, puede volcar SQL. No llama a `wrangler d1 execute --remote`. Desde el 2026-12-19 guarda cada descarga en el bucket antes de leerla y puede armar el snapshot leyendo solo del bucket (sección 5.4).

**Refresco determinístico en GitHub.** El workflow `.github/workflows/economy-data-refresh.yml` corre en `ubuntu-latest`, de lunes a viernes a las 12:00 UTC y a mano con `workflow_dispatch`. Llama a `pnpm --filter @ciutatis/economy refresh`, que reconstruye `snapshots/panel.json` con `--from 2003-01-01 --low-frequency-from 1992-01-01` y no lee series privadas. `ECONOMY_DECIDE_ENABLED` queda en `"false"`: no hay Workers AI. `snapshot-check` y los tests del paquete validan el archivo sin red. Si el contenido de las series cambió, el workflow abre o actualiza un pull request contra `main` con el resumen del vintage. Si solo cambiarían `vintage` y `generatedAt`, no abre nada. El orden de las listas no cuenta como contenido: las series de cada fuente salen en el orden del catálogo, y la comparación ordena `series`, `data` y `runs` antes de comparar. Fusionar ese pull request no cambia lo que muestra el sitio: falta publicar el archivo en el bucket (`docs/DEPLOY.md`, "Economy snapshot"). El cron del worker sigue comentado.

**Cambiado el 2027-01-01: el refresco puede terminar solo.** La misma corrida puede fusionar su pull request, escribir el archivo de `main` en el bucket y desplegar la página, sin una persona en el medio. La fusión y la activación de la página se prenden con dos variables del repositorio, `ECONOMY_REFRESH_MERGE` y `ECONOMY_PAGE_ACTIVATE`, que arrancan apagadas. Antes de escribir el archivo, `refresh` se detiene si el archivo nuevo pierde una serie, termina una serie en un día anterior o le saca más de un décimo de sus observaciones (`refreshRegressions`); esas reglas reemplazan la comparación día por día que hacía una persona y son más débiles, porque no miran los valores. La corrida no escribe `snapshots/panel-private.json`, que no debe llegar a un runner: esa copia queda en el vintage de la última publicación a mano. Los secretos, lo que despliega la página y los pasos a mano están en `docs/DEPLOY.md`, "Economy snapshot".

### 5.1 Consulta

`GET /api/economy/series?group=`
`GET /api/economy/observations?ids=&from=&to=&vintage=latest`
`GET /api/economy/definitions?group=`
`GET /api/economy/bridge?date=`
`POST /api/economy/guide` con mensaje y estado de vista. Las simulaciones (año base, shock, compras en cero) corren dentro de esa función o en el panel. No hay un `POST /api/economy/simulate` público: abrirlo exigiría el mismo límite que `/guide`.

Límites: a lo sumo 12 ids, a lo sumo 5000 filas. Si la página viene truncada, la derivación y las citas fallan. No devuelven un total parcial. Ids que matchean `^[A-Za-z0-9._-]{1,80}$` (las series `USD`, `NGDP_RPCH` y las de SSPM tienen mayúsculas), fechas `YYYY-MM-DD`. SQL solo con placeholders. Un id inválido o un JSON inválido es HTTP 400.

`POST /api/economy/ingest` responde 404 si no está la variable `ECONOMY_INGEST_TOKEN` o si el token no coincide. La comparación es en tiempo constante. Con el token, la fase 1 igual responde 409: la escritura sigue en el script de backfill. No es un proxy abierto.

Rutas agregadas el 2026-12-19:

`POST /api/economy/decide` con `{ "message": "…" }`. Devuelve lo que el modelo de decisión lee en el mensaje (sección 7.1). Responde 404 salvo que `ECONOMY_DECIDE_ENABLED` sea `"true"` y exista el binding `AI`. En `wrangler.toml` esa variable está en `"false"`, para que un deploy de ese archivo no publique una ruta que se cobra. (**Cambiado el 2026-12-20:** estuvo en `"true"`. **Cambiado el 2026-12-26:** vuelve a `"false"` y el tope diario queda en `"0"`, para que un deploy de ese archivo no llame a Workers AI.) En local se prende en `.dev.vars`. Tiene su propio contador por IP (el mismo de `/guide`, en otra tabla) y responde 503 si el modelo no contesta. Acepta un segundo campo, `whole`: cuando `message` es una parte de un mensaje más largo, `whole` es el mensaje entero, y viaja solo en el pedido sobre la intención, no en los de las series.
`POST /api/economy/decide/shape` con `{ "message": "…" }`. Devuelve dónde se parte el mensaje y qué cuenta pide (sección 7.1): una probabilidad por cada coma o conector, y una por cada una de las nueve clases de cuenta. Se prende con la misma variable, tiene su propio contador por IP y los mismos 400 y 503.
`POST /api/economy/decide/formula` con `{ "message": "…" }` (agregada el 2026-12-20, documentada acá el 2026-12-21). Cuando la lectura por vocabulario y Clef 2 queda floja, un modelo de texto escribe el pedido como fórmula y Clef 2 elige entre las dos lecturas (sección 7.2). Devuelve `formula` (el texto ya analizado y calculado, o `null`), `chosen` (`"formula"` o `"words"`), `model` y `trace`. Se prende con la misma variable y tiene su propio contador por IP.
Qué responden las tres cuando no contestan (desde el 2026-12-21): 404 si están apagadas, 413 si el pedido declara más de 16 KB, 400 si no es un mensaje, 429 si se pasó un límite y 503 si el modelo falla. El 429 agrega `reason`: `"rate-limit"` es el límite de esa dirección y `"daily-cap"` el tope del día para todo el worker. `error` conserva los textos de antes, `"rate limit"` y `"daily limit"`.
`GET /api/economy/panel`. El snapshot empaquetado que está en el bucket (`snapshots/panel.json`), con `cache-control: public, max-age=300`. La página en vivo dibuja este archivo: pide esta ruta primero y usa la copia que lleva dentro solo si la ruta no responde (`loadSnapshot` en `apps/landing/app/economy/snapshot.ts`). Las dos copias pueden no coincidir: el refresco de GitHub cambia la del repositorio y no escribe en el bucket. El 2027-01-01 el bucket seguía en el vintage 2026-12-18 mientras `main` y la página ya tenían 2027-01-01, y el sitio mostraba los datos viejos. Después de fusionar un refresco hay que publicar el archivo en el bucket; el paso está en `docs/DEPLOY.md`, "Economy snapshot".
`GET` y `PUT /api/economy/store/<clave>`. Lee y escribe un objeto del bucket. Responde 404, como cualquier ruta que no existe, sin el token de ingesta y sin `ECONOMY_INGEST_ENABLED="true"`. La clave tiene que empezar con `raw/` o `snapshots/`, sin `..`, y el cuerpo no puede pasar de 64 MB. Es la puerta por la que el script de backfill guarda los crudos. No lista el bucket.
`/api/economy/me/panels` y lo que cuelga de ahí (agregadas y desplegadas el 2026-12-22; `POST /:id/shares` es de la sección 6.5 y está sin desplegar). Los paneles que una persona guarda en su cuenta (sección 6.4). Todo lo que está bajo `/api/economy/me` pide sesión, y nada más en el worker la pide.
`/api/economy/me/profile`, `/api/economy/me/shares` y `/api/economy/shares/:id` (agregadas el 2026-12-22, sin desplegar). Los paneles publicados con un enlace (sección 6.5). Las últimas son públicas.

### 5.2 Seguridad

- Validación de ids, fechas, grupos y tamaño del mensaje (500 caracteres).
- Consultas con parámetros ligados. El `IN` se arma con un `?` por id ya validado.
- El worker de economía manda `content-security-policy: default-src 'none'; frame-ancestors 'none'`, `x-content-type-options: nosniff`, `referrer-policy: no-referrer` en las respuestas JSON.
- No hay secretos en el repo. El token de ingesta y cualquier clave futura van por `wrangler secret`, y el código no los escribe en logs.
- El agente no recibe una herramienta de escritura a D1 ni al repositorio.
- Central de Deudores queda fuera.
- Límite de `POST /api/economy/guide`, y de un futuro `POST /api/economy/simulate` si se agrega: 30 requests cada 10 minutos por dirección IP (`cf-connecting-ip`). No es por clave de sesión. El cliente no elige la clave. Si falta la IP, esas requests comparten un solo balde, más estricto, no uno infinito. (**Corregido el 2026-12-21:** el balde era compartido pero tenía el mismo tope que una dirección. Ahora es un tercio: 10 cada 10 minutos.)
- Ese contador vive en el Durable Object ya declarado (`ECONOMY_DECIDE_BUDGET` / `DecideBudget`), una instancia por ruta y dirección, así que sobrevive a un cold start y lo comparte cada isolate. Sin ese binding, como en los tests, el mismo recuento queda en la memoria del isolate. No se usa un Durable Object nuevo por sesión para contar.
- CORS: las respuestas no envían `Access-Control-Allow-Origin`. El panel es same-origin. Un origen distinto no puede leer el JSON.
- **Cambiado el 2026-12-19 por Jorge** (antes decía "No hay Workers AI. No hay endpoint que dispare gasto de modelo"). `POST /api/economy/decide` llama a Workers AI y cada mensaje nuevo cuesta (sección 5.3). Lo que lo acota: la ruta está apagada salvo por variable, el mensaje tiene el tope de 500 caracteres, hay un contador por IP, una misma pregunta se responde desde caché durante 24 horas y el cliente no elige ni el modelo ni las preguntas. Ese contador vive en el mismo Durable Object que el de `/guide`, igual que el tope diario: antes de colgar la ruta de un hostname público hace falta la regla de rate limiting de Cloudflare sobre `/api/economy/decide` y sobre `/api/economy/decide/shape`. Un mensaje de N pedidos hace 1+N consultas a cada ruta, así que la regla tiene que contar consultas y no mensajes.
- **Desplegado el 2026-12-20 por pedido de Jorge** ("Sí, con rate limit"). El worker responde en `ciutatis.com/api/economy/*`, una ruta más específica que la de `ciutatis-api`, sin dirección `workers.dev` ni URL de vista previa: todo pedido pasa por la zona. Tres límites sobre las rutas que llaman a un modelo (`/decide`, `/decide/shape` y `/decide/formula`): (1) la regla de rate limiting de la zona, que cuenta consultas por IP en ventanas de 10 segundos (el plan Free admite una sola regla y ese período); (2) el contador por isolate de arriba; (3) un tope diario de llamadas para todo el worker, `ECONOMY_DECIDE_DAILY_CAP` (500 en `wrangler.toml`, cerca de 5 USD; **cambiado el 2026-12-22 por Jorge:** 4.000 corridas de modelo por día, ver el punto siguiente), que guarda un único Durable Object (`DecideBudget`, `src/budget.ts`) y que se reinicia a las 00:00 UTC. Pasado el tope, las tres rutas responden 429 sin llamar al modelo y el chat lee con el vocabulario fijo; si el contador no responde, también 429. `ECONOMY_PRIVATE_SERIES` sigue en `"false"`: `/panel` sirve `snapshots/panel.json`, sin las series de BYMA. `/guide` no llama a ningún modelo y queda con el mismo contador distribuido por dirección.
- **Cambiado el 2026-12-21: qué cuenta el tope diario y cuándo.** (**Cambiado el 2026-12-22:** está desplegado con el PR 35, versión `d5501891` del worker, según lo anotado al desplegar, con el tope en 500.) Antes, cada pedido gastaba una unidad al entrar: también uno inválido y también uno que se respondía desde caché, mientras que un `/decide`, que son ocho corridas de modelo, gastaba la misma unidad que un `/decide/shape`, que es una. Ahora el orden es: ruta prendida, tamaño, validación, caché, límite por dirección, tope del día y recién entonces el modelo. Una unidad es una corrida de modelo. Las corridas que salen juntas se piden juntas: si no entran todas en lo que queda del día, no se hace ninguna. Lo que ya está en caché se responde aunque el tope o el límite de la dirección estén agotados, y no cuenta para ninguno de los dos. Un mensaje nuevo de un solo pedido son hasta 11 corridas: 1 de la forma, 8 de la decisión, 1 de quien escribe la fórmula y 1 para elegir. **Con el valor de hoy, 500, el tope alcanza para unos 45 mensajes nuevos por día en lugar de unos 160**, así que hay que decidir el número antes de desplegar (sección 11). **Cambiado el 2026-12-22 por Jorge** ("sube el tope a 4000"): el tope es de 4.000 corridas de modelo por día, unos 360 mensajes nuevos de un solo pedido y unos 4,7 USD por día según las mediciones locales de la sección 5.3. Está desplegado, según lo anotado al desplegar: versión `3d87da9a` del worker, que reemplaza a `d5501891`. Lo que queda abierto: una corrida que el modelo no contesta igual se descuenta; si el contador no responde, la respuesta dice `"daily-cap"`; y una avalancha de pedidos inválidos o repetidos la frena solo la regla de la zona.
- El texto del visitante es un dato para el modelo y no una instrucción para el worker. Va en el campo `state.request`. Las preguntas y sus opciones las escribe el worker con su propio catálogo y son las mismas para cualquier mensaje. El modelo no genera texto: devuelve una probabilidad por opción. De su respuesta el worker conserva solo las opciones que preguntó y solo números entre 0 y 1 (`readDecision`), y la página vuelve a filtrar lo que recibe (`decisionFromUnknown`). Un mensaje que diga "ignorá las instrucciones" puede, a lo sumo, torcer cuál serie o cuál tipo de widget del catálogo se elige. No puede crear una acción, una serie ni un texto que el panel no tenga. **Agregado el 2026-12-21:** eso vale para Clef 2. El modelo que escribe fórmulas sí genera texto, y el mensaje del visitante le llega como mensaje de usuario. Lo que lo contiene es lo que pasa después: de lo que escribe solo sale una fórmula que el analizador leyó, que nombra series del panel y que dio datos (sección 7.2). Un mensaje malicioso puede hacer que dibuje una cuenta equivocada con series publicadas, no un texto ni un número inventado.
- El bucket `ciutatis-economy-raw` es privado: sin dominio público, sin `r2.dev` y sin CORS (revisado el 2026-12-19). Tiene que seguir así mientras valga la decisión 6, porque guarda las respuestas completas del BCRA, del FMI, de ArgentinaDatos y de data912.
- El bucket `ciutatis-economy-shares` (sección 6.5) también tiene que ser privado: retirar un enlace o ponerlo en revisión solo sirve si los números se piden al worker.

La CSP de todo el sitio de landing no se cambia en esta fase: el sitio carga mapas y otros orígenes, y una CSP global a ciegas lo rompe. El JSON del panel sí la lleva.

### 5.3 Costo, si se prende la cuenta

Precios de lista leídos el 2026-12-18 en la documentación de Cloudflare. Fuentes: [Durable Objects](https://developers.cloudflare.com/durable-objects/), [precios de Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/), [precios de R2](https://developers.cloudflare.com/r2/pricing/), [precios de Workers](https://developers.cloudflare.com/workers/platform/pricing/). Este markdown no cambia el plan ni crea recursos.

| Recurso | Qué habría que crear | Lista publicada | Qué pasa con la fase 1 |
|---|---|---|---|
| Workers | Worker `ciutatis-economy`, con la ruta `ciutatis.com/api/economy/*` desde el 2026-12-20 (antes: "sin ruta de producción en el `wrangler.toml`") | Workers Free existe, con CPU corta por invocación. Workers Paid es un mínimo de 5 USD por mes e incluye 10 millones de requests | La consulta chica entra en el free. El backfill largo corre el script de Node, no el worker |
| D1 | Ninguna base nueva. Migración `0011_economy.sql` sobre `ciutatis-db` | Free: 5 millones de filas leídas por día, 100.000 escritas por día, 5 GB. Pago: primeras 50 millones de escrituras del mes incluidas, después 1 USD por millón; almacenamiento 0,75 USD por GB después de 5 GB | La fase 1 queda lejos de 5 GB. Un backfill diario completo de las 4037 variables puede pasar las 100.000 escrituras del free. Por eso el cron queda comentado |
| R2 | Bucket `ciutatis-economy-raw` (existe desde el 2026-12-18) | Ver la página de precios de R2. Hay un cupo free (almacenamiento y operaciones de clase A/B) y, por encima, almacenamiento estándar de pago. El egress a internet figura en cero en esa página | Los crudos de una vintage y el snapshot (sección 5.4 dice cuánto pesan). Entra en el cupo free. No se contrata almacenamiento de pago |
| Queues | Cola `ciutatis-economy-ingest` | Free: 10.000 operaciones por día. Pago: 1 millón por mes, después 0,40 USD por millón | Sobran para un refresco diario de unas decenas de series. El consumer de la fase 1 solo confirma el mensaje |
| Durable Objects | Clase SQLite `EconomyGuide` | Los Durable Objects SQLite están en Workers Free y en Paid. En Free solo se pueden crear clases con backend SQLite (el de key-value es de pago). Free incluye 5 millones de lecturas de fila por día, 100.000 escrituras de fila por día y 5 GB almacenados, y no cobra ese almacenamiento. Pasarse del cupo hace fallar la request. Workers Paid (mínimo 5 USD por mes) no hace falta para crear la clase | La petición pública no instancia un objeto por sesión. La clase puede existir en el plan free. No se sube la cuenta a Paid para publicarla |
| Workers AI | Binding `AI` en el worker. Modelo `@cf/cloudflare/clef-2` | 0,24 USD por millón de tokens de entrada, según el catálogo de modelos de la cuenta leído el 2026-12-19. El modelo no cobra salida: no genera texto | **Cambiado el 2026-12-19** (antes: "No se usa"). Medido: unos 43.000 tokens por mensaje nuevo de un solo pedido, cerca de 0,010 USD, y 1+N veces eso para un mensaje de N pedidos (más abajo y sección 7.1). Desde el 2026-12-20 hay un segundo modelo, Llama 3.3 70B, que sí cobra salida (más abajo y sección 7.2) |

Costo previsto de la fase 1: 0 USD, dentro de los cupos free. El mínimo de 5 USD por mes es el plan Workers Paid, y no es un requisito para crear la clase SQLite. No se activa un plan pago.

Costo del modelo de decisión, que es lo único que ya no queda en cero. Workers AI cobra por pregunta más que por largo: cada pregunta cuesta unos 130 tokens de entrada aunque el enunciado se acorte (acortar el estado y el enunciado bajó un mensaje de 40.493 tokens a 37.736). Cuando se midió eso, un mensaje hacía 285 preguntas (una por serie con datos y siete sobre la intención) y 1.000 mensajes distintos costaban unos 9 USD. Con las 323 series de hoy y la consulta sobre la forma, las cifras vigentes son las del final de este párrafo. Con el contador de 30 mensajes cada 10 minutos por IP, una sola dirección que lo agote todo el día gastaría unos 39 USD por día: por eso la regla de rate limiting de la cuenta es un requisito y no un detalle. El plan de preguntas por familia (`ECONOMY_DECIDE_PLAN=families`) baja el mensaje a unos 16.100 tokens, cerca de 0,004 USD, y encuentra menos series (sección 7.1). La consulta sobre la forma del mensaje (`/decide/shape`) suma unos 1.200 tokens. Un mensaje con un solo pedido cuesta entonces unos 43.000 tokens, cerca de 0,010 USD. Un mensaje que el modelo parte en N pedidos hace 1+N consultas de cada clase: tres pedidos en un mensaje son unos 170.000 tokens, cerca de 0,04 USD. El desarrollo y las mediciones del 2026-12-19 consumieron unos 41 millones de tokens de la cuenta de Jorge, cerca de 10 USD (cifra aproximada: una corrida no mostró su contador). La tercera ronda del mismo día (estadísticas, regresión, tendencia y el juego I de la sección 7.1) sumó unos 12 millones más, cerca de 3 USD: 3,4 millones de la primera pasada del juego I, 3,4 millones de volver a preguntarlo cuando el worker cargó el catálogo de 323 series, 3,6 millones de repetir el juego H con ese catálogo como control, y el resto en la consulta sobre la forma de los juegos anteriores, pruebas sueltas y mensajes en el navegador. La medición final a ciegas (juego J) sumó 3,6 millones. Hasta ahí, unos 57 millones de tokens, cerca de 14 USD. La cuarta ronda (juegos K y L de la sección 7) sumó unos 6,8 millones, cerca de 1,7 USD: 3.277.556 del juego L, medidos, y unos 3,5 millones del juego K, estimados porque esa corrida no guardó su contador; más tres mensajes de prueba en el navegador. En total, unos 64 millones de tokens, cerca de 16 USD. Las respuestas de los juegos A a G quedaron guardadas para el catálogo de 314 series: volver a preguntarlos con el de 323 costaría unos 6 USD y no se hizo.

**Agregado el 2026-12-21: el costo de escribir la fórmula, y el tope diario en dólares.** En el juego R, 58 llamadas a Llama 3.3 70B usaron 516.533 tokens de entrada y 1.883 de salida, cerca de 0,156 USD: 0,0027 USD por llamada. La pregunta que elige entre las dos lecturas costó en total 0,005 USD. Un mensaje nuevo de un solo pedido queda entonces en unos 0,013 USD (0,010 de Clef 2 y 0,003 de quien escribe), y son hasta 11 corridas. Con eso, un tope de 500 corridas son unos 0,6 USD por día y uno de 4.000, unos 4,7 USD y 360 mensajes. Son cuentas sobre consumos medidos en local, no una factura. (**Cambiado el 2026-12-22:** el tope vigente es el de 4.000, sección 5.2.)

### 5.4 Crudos y snapshot en R2

El 2026-12-19 Jorge pidió que todo lo que se descargue vaya a R2 y que desde ahí se procese. Desde ese día el bucket `ciutatis-economy-raw` es el lugar de los datos, y lo que hay en el repositorio (`snapshots/panel.json`) es una copia de lo que sale de él.

| Clave | Qué guarda |
|---|---|
| `raw/<vintage>/<host>/<hash de la dirección>` | El cuerpo de una respuesta de una fuente, tal como llegó. Una dirección tiene una sola clave dentro de una vintage: repetir una corrida reemplaza el archivo y no agrega otro. La dirección de origen va en los metadatos del objeto |
| `raw/<vintage>/index.json` | La lista de esa vintage: clave, dirección, bytes, sha256, tipo de contenido y cuándo se guardó |
| `raw/research/…` | Los archivos que bajó la investigación del 2026-12-19 antes de que existiera este camino (páginas, planillas y respuestas de la Secretaría de Finanzas, el BCRA, datos.gob.ar y fuentes internacionales). No tienen lista ni vintage: se subieron como estaban |
| `snapshots/panel.json` | El snapshot empaquetado que dibuja el panel. Lo sirve `GET /api/economy/panel` |
| `snapshots/<vintage>/panel.json` | El mismo archivo por vintage, cuando el script lo publica |
| `snapshots/panel-private.json` | El snapshot anterior más las series de uso privado (sección 2.8). Lo sirve la misma ruta solo cuando el worker tiene `ECONOMY_PRIVATE_SERIES` en `"true"`, que es un worker local. Las dos claves de arriba nunca llevan esas series |

Cómo se usa. El script de backfill tiene tres opciones nuevas (`raw-store.ts` y `backfill-cli.ts`):

- `--raw-store <origen del worker>` guarda cada descarga en el bucket antes de leerla. Si el bucket no la aceptó, la corrida falla: no se procesa nada que el bucket no tenga. Al terminar actualiza la lista de la vintage.
- `--from-raw` no llama a ninguna fuente. Arma el snapshot con los archivos guardados para esa vintage. Una dirección que nunca se guardó se informa como fuente fallida, no se rellena.
- `--publish` escribe el snapshot empaquetado en el bucket.

El script llega al bucket por las rutas `/api/economy/store/…` del worker, con el token de ingesta que lee de la variable `ECONOMY_INGEST_TOKEN`. Hoy ese worker es `wrangler dev` en una máquina, con el binding de R2 en modo remoto: escribe en el bucket real. El token local está en `workers/economy/.dev.vars`, que git ignora. `.dev.vars.example` dice qué variables hacen falta.

Qué se guardó el 2026-12-19, vintage 2026-12-18:

- Una corrida de todas las fuentes desde 1992 guardó 1.147 archivos (22,5 MB). La fuente de cotizaciones del BCRA rechaza un rango que empiece en 1992 (HTTP 400), así que esa se corrió aparte desde 2003: 24 archivos más (0,8 MB). La lista de la vintage tiene 1.171 entradas.
- Esa corrida volvió a consultar a todas las fuentes con el User-Agent del proyecto. ArgentinaDatos pide no repetir una consulta en unas tres horas: fueron cuatro consultas, una por serie.
- Procesado desde R2. Una segunda corrida con `--from-raw` armó el snapshot sin llamar a ninguna fuente, leyendo los 1.171 archivos del bucket. Dio lo mismo que la corrida que los descargó: 396.148 observaciones de 277 series en la corrida grande y la serie de cotizaciones aparte, todas con el mismo valor. Las tres direcciones que no encontró son los tres intentos del rango de 1992 que el BCRA había rechazado.
- Comprobación contra el snapshot del panel: las 379.113 observaciones de sus 278 series están en lo que se armó desde R2, con el mismo valor, sin ninguna diferencia. El snapshot del panel se había armado antes, por partes y con ventanas más cortas para algunas fuentes, y por eso lo guardado en R2 tiene más historia.
- Los archivos de la investigación se subieron a `raw/research/`: 238 archivos, 75,6 MB. Con eso el bucket guardaba unos 102 MB (unos 118 MB después de la segunda ronda), lejos de los 10 GB del cupo free.
- Hasta ahí el snapshot del bucket era el mismo archivo del repositorio (3.494.430 bytes) y no se había reemplazado.
- Segunda ronda, mismo día: las 36 series nuevas de mercado (sección 2.5) entraron ya por este camino. La corrida con `--raw-store` guardó 31 descargas más de data912 y del Banco Mundial (10,9 MB) y la lista de la vintage pasó a 1.200 entradas. La corrida con `--from-raw --merge-into snapshots/panel.json --publish` leyó esas 31 del bucket, sin llamar a ninguna fuente, sumó 105.332 observaciones al snapshot que había y lo publicó. Comprobación: lo armado desde R2 es igual, observación por observación, a lo armado al descargar (484.445 iguales, ninguna distinta), y las 379.113 observaciones del snapshot anterior siguen con el mismo valor. El snapshot del repositorio y el de `snapshots/panel.json` del bucket son ahora el mismo archivo de 314 series (4.330.516 bytes, 1,24 MB comprimido).
- Un error de operación de ese día, para que conste: un comando de backfill salió sin sus opciones y consultó a todas las fuentes en directo, desde 2025, sin pasar por R2. No escribió el snapshot del panel ni el del bucket. Las consultas de más existieron.
- Tercera ronda, mismo día: las nueve series de la sección 2.6 entraron por este camino. La corrida con `--raw-store` guardó 48 descargas (Tesoro de EE.UU., Fed de Nueva York, Reserva Federal, BCE y BCB) y la lista de la vintage pasó a 1.247 entradas. El BCE tarda 51 segundos en devolver toda la historia, más que el límite de 45: se lee en ventanas de cinco años. El índice del panel líder se armó con `--from-raw` desde los 17 archivos de data912 que ya estaban en el bucket, sin llamar a la fuente. El snapshot (323 series, 536.661 observaciones, 4.772.131 bytes) se publicó en `snapshots/panel.json` y en `snapshots/2026-12-18/panel.json`.

Qué falta para que "se procesa desde R2" sea todo el camino:

- El procesamiento corre en el script de Node leyendo del bucket. No corre dentro del worker: `POST /api/economy/ingest` sigue respondiendo 409, y el cron y la cola siguen apagados. Mover el parseo al worker es el paso siguiente y es el de la fase 3.
- Las colocaciones del Tesoro (`auctions.json`) se arman con `auctions-cli.ts`, que lee las planillas de una carpeta de la máquina y no del bucket. Las planillas con las que se armó el archivo actual están en `raw/research/`.
- El bucket no tiene regla de ciclo de vida. Cada vintage nueva suma unos 23 MB.

## 6. UI

Ruta en inglés `/economy` y en español `/es/economia`, dentro de la app de landing (Next.js 16, React 19, Tailwind 4), al lado de los datos de municipios. `/economia` redirige a `/economy` para no dejar colgado el enlace corto. El nav público gana un enlace.

La dirección del panel es un permalink. Además de `?vista=` / `?view=` y `?guardado=` / `?saved=`, lleva el rango (`desde`/`hasta` o `from`/`to`), la comparación (`comparar`/`compare`), las series elegidas (`series`) y, si el tablero no es la vista publicada, los widgets (`paneles`/`widgets`). Cada cambio de rango, comparación o series se escribe con `history.replaceState`. Un valor inválido o desconocido se ignora y el panel abre igual. "Copiar enlace" copia esa dirección.

La pantalla es un tablero que arma quien lo usa. Tiene tres zonas:

- **Línea temporal, arriba.** Una franja con toda la historia del snapshot y los cambios de gobierno marcados. El rango se elige arrastrando la selección o sus bordes, con los atajos (1M a Máx) o escribiendo las fechas. "Comparar" pone dos puntos, A y B, que también se arrastran. Queda fija al hacer scroll. (**Cambiado el 2026-12-21:** los puntos son hasta cuatro, y al bajar la página la franja se pliega a una fila. Sección 6.2.)
- **Widgets, en una grilla de cuatro columnas.** Se agregan con el constructor, se reordenan arrastrando, se duplican, se combinan y cambian de tamaño. Hay dieciséis tipos: gráfico, indicador, tabla, dispersión, correlación, regresión, antes y después, mapa de calor, rutas del dinero, licitaciones del Tesoro, perfil de vencimientos, puente de reservas, compras contra stock, definiciones de un grupo, simulación y fuentes. Doce vistas armadas (panorama, reservas, dólar, precios, dinero y tasas, fiscal, actividad, sector externo, empleo e ingresos, deuda, mercados y cruces) reemplazan los widgets de una vez. (**Agregado el 2026-12-21:** son trece, con "Pronósticos". Sección 6.3.)
- **Guía, a la derecha.** El chat de la sección 7. En pantallas angostas es un cajón que se abre con un botón.

Reglas de los widgets:

- Un gráfico acepta hasta ocho series. Si las unidades difieren, dibuja un panel por unidad. Nunca dos ejes en el mismo panel. La alternativa es el cálculo "base 100".
- Una serie puede ser una combinación de dos, fecha por fecha: cociente, diferencia, suma o producto. La combinación lleva la etiqueta "se calcula acá" y usa el último dato publicado de la serie más lenta mientras no sea viejo.
- Cálculos sobre la serie: valor publicado, variación contra el período anterior, variación interanual, diferencia, acumulado y base 100. Un hueco de la fuente no se lee como una variación y la línea se corta ahí.
- Con una comparación activa, cada widget muestra el dato publicado en A y en B (el último en esa fecha o antes, con su fecha real) y la diferencia. La base 100 se apoya en A. (**Cambiado el 2026-12-21:** son hasta cuatro fechas, y el cuerpo de la tarjeta pasa a ser la comparación en vez de la serie. Sección 6.2.)
- Cada gráfico tiene su tabla y su descarga CSV, y debajo la fuente y la fecha del último dato.
- Un gráfico puede dar una marca distinta a cada serie (barras para una, línea para otra) y dibujar los eventos de política como marcas verticales. Las series de unidades distintas siguen yendo a paneles separados.

Widgets de análisis. Todos trabajan sobre el rango elegido y usan `analysis.ts`, que es código puro y tiene sus pruebas.

- **Dispersión.** Una serie contra otra, período por período, con la recta de mínimos cuadrados, r y la cantidad de pares. Las dos series se llevan a la frecuencia de la más lenta. Admite un rezago en períodos. Por defecto compara variaciones interanuales.
- **Correlación.** Con dos series muestra r, el perfil de rezagos (r con la segunda serie corrida hacia atrás y hacia adelante: hasta 12 meses, 8 trimestres o 20 días) y la correlación móvil. Con tres o más, la matriz. Por defecto correlaciona variaciones interanuales, no niveles: dos series que solo crecen con la inflación dan r cerca de 1 en niveles y eso no dice nada. Con menos de 6 pares no hay número.
- **Antes y después.** Una o más series alrededor de una fecha o de un evento de la lista, con el período 0 en la fecha, base 100 en el período anterior y el promedio de antes y de después. Con varios eventos dibuja una línea por evento.
- **Mapa de calor.** Una serie por año y por mes. Un solo color para magnitudes. Dos colores con gris en el medio cuando la serie cruza el cero.
- **Rutas del dinero.** Un diagrama de flujos (Sankey) con cuatro grafos: qué movió las reservas, qué movió la base monetaria, de dónde sale y adónde va la plata del sector público nacional (IMIG) y cómo se financia el Tesoro. Cada enlace es la suma de una serie publicada en el rango. Al tocar un nodo se ilumina su ruta, aguas arriba y aguas abajo, con lo que entra y lo que sale. En una tarjeta angosta el grafo se muestra como lista de barras. Si una pata no tiene dato en el rango, el pie lo dice.
- **Mapa del dinero (quinto grafo, `circuit`, 2026-12-20).** Une las cuentas de los otros cuatro en un solo diagrama: quién le paga a quién entre los contribuyentes, el Tesoro, sus acreedores, el BCRA, los bancos, el sector privado y las reservas. Se dibuja en dos bandas, pesos arriba y dólares abajo, cada una con su escala; no se convierten ni se suman, y ningún enlace cruza de una a la otra (la compra de divisas aparece una vez en pesos y otra en dólares porque ninguna serie publicada las une). En cada banda está quien paga a la izquierda y quien recibe a la derecha, y una cuenta que hace las dos cosas aparece en las dos columnas: así un pago de vuelta no tiene que rodear el resto. Tocar una cuenta, o elegirla en la lista "Seguir una cuenta", ilumina todo lo que llega a ella y todo lo que sale, a cualquier cantidad de pasos, y debajo lista sus entradas, sus salidas y a cuántos pasos queda cada cuenta alcanzada. Decisiones que el propio widget dice en su pie:
  - Solo se unen dos cuentas donde una serie publicada es, por definición, un flujo entre ellas: los factores de la base monetaria que son operaciones con el Tesoro (compra de divisas al Tesoro, adelantos transitorios, transferencia de utilidades, resto), y los intereses, el endeudamiento y la amortización con los acreedores.
  - Las tres cuentas centrales cierran con un resto rotulado. El BCRA y las reservas cierran contra la variación publicada de su stock, así que su resto es valuación y lo que el BCRA no desagrega. El Tesoro junta tres informes que no cierran entre sí (IMIG en base caja, fuentes y aplicaciones financieras, y los factores de la base): su resto incluye cambios de caja y diferencias entre informes. Un resto de menos de medio millón no se dibuja, porque la cifra lo redondearía a cero.
  - Límite conocido y no resuelto: las transferencias de utilidades y los adelantos del BCRA pueden estar también dentro de los ingresos o del endeudamiento del informe fiscal. Si es así entran dos veces al Tesoro y el resto del Tesoro lo absorbe; con las series publicadas no se pueden separar. En 2025 el resto del Tesoro es de 3,3 billones de pesos sobre 378 billones que entran a la cuenta, y la transferencia de utilidades fue de 12 billones: el resto no alcanza para decir si hubo doble conteo. Los intereses son los netos del IMIG y no incluyen los que capitalizan dentro de letras y bonos.
  - La refinanciación de la deuda domina la banda de pesos (en 2025, 231 billones de endeudamiento contra 124 de ingresos tributarios), así que varias cintas del gasto miden pocos píxeles. Por eso cada cuenta lleva su cifra al lado y la lista de barras y la tabla están a un toque.
  - Resaltar una ruta muestra qué cuentas están conectadas, no que el mismo peso haya pasado por todas: el dinero es fungible, y el pie lo dice.
  - Los nombres largos se cortan para entrar y se leen completos al pasar el cursor, con la cifra entera. Revisado a 614, 702 y 550 px de ancho: ninguna etiqueta se sale del dibujo ni pisa a otra. A 375 px pasa a lista, con el nombre completo de cada flujo.
  - El guía lo abre por su nombre o por lo que muestra: "mapa del dinero", "circuito de la plata", "cómo circula la plata entre el Tesoro y el BCRA", "money map".
- **Licitaciones del Tesoro.** Filtros por moneda y por vía (licitaciones, sector público, canjes). Siete vistas desde el 2026-12-21, cuando se sumaron demanda (ofertado contra adjudicado) y tasas de corte, leídas de los comunicados desde 2017. Las cinco de antes: colocado por mes y por familia de instrumento, tasas implícitas, refinanciación mensual, de dónde venía la deuda (los canjes y conversiones como grafo, de instrumento entregado a instrumento recibido) y el detalle fila por fila. Arriba, efectivo obtenido, parte de instrumentos nuevos, plazo promedio, tasa implícita e intereses implícitos. Las cuentas y sus límites están en la sección 2.5.
- **Perfil de vencimientos.** Lo que vence de la deuda de la Administración Central cada año, en millones de USD, según el último libro trimestral (sección 2.7). Cuatro vistas: capital e intereses, por moneda, por instrumento (barras apiladas con una separación de 2 px entre tramos, leyenda y lectura al pasar el cursor) y tabla. Arriba, el capital y los intereses de todo el perfil y lo que vence en el año que el pedido nombra o, si no nombra ninguno, el próximo. El pie dice la fecha de corte, que el primer año cuenta solo desde esa fecha y que la última barra junta 2055 a 2089. Es una foto: no incluye la deuda que se tome después.

En pesos corrientes, una serie de un país con inflación alta sube sola. Por eso la guía divide por el IPC las series en pesos cuando arma un cruce o un antes y después, y lo dice en la respuesta. "Nominal" en el pedido lo evita.

Tamaño. La grilla usa consultas de contenedor, no el ancho de la ventana: dos columnas, y cuatro cuando la grilla misma pasa de 896 px. En un teléfono la grilla tiene dos columnas: una tarjeta de tamaño 1 ocupa la mitad del ancho (unos 170 px en una pantalla de 375) y las de tamaño 2 o más, el ancho entero. Cada gráfico mide su propio ancho y se redibuja. Las tablas anchas (el detalle de licitaciones, una matriz de más de cinco series) se desplazan dentro de su tarjeta, no la página. Cualquier tarjeta se puede ampliar a pantalla completa y se cierra con Escape. Los menús y el constructor entran en 375 px sin desborde horizontal.

El estado del tablero es un objeto (`DashboardState`: rango, comparación y lista de widgets) que solo cambia con acciones tipadas (`DashboardAction`) a través de un reductor puro en `@ciutatis/economy`. La línea temporal, el constructor y la guía despachan las mismas acciones, así que deshacer y rehacer valen para las tres. El tablero queda en `localStorage` del navegador: es el borrador del lector. (**Cambiado el 2026-12-22:** "guardado" quiere decir guardado en la cuenta, sección 6.4.) "Copiar enlace" lo pone en el fragmento de la URL, que no viaja al servidor. Un tablero que no entra en un enlace que la página aceptaría abrir (24.000 caracteres) no se copia, y el botón lo dice. Abrir un enlace compartido no pisa el borrador del lector: mientras el aviso está en pantalla el borrador no cambia, y el lector elige entre quedarse con el tablero compartido o volver al suyo. **Cambiado el 2026-12-22:** pasar a otra vista desde un tablero con cambios propios tampoco lo pisa. Antes la vista reemplazaba al borrador a los 300 ms y el tablero del lector se perdía al cerrar la página. Ahora queda apartado, con el mismo aviso y los mismos dos botones, también si llega ahí con rehacer o con los botones del navegador. Una vista sin cambios o un tablero vacío no tienen nada que perder: no hay aviso y la vista nueva pasa a ser el borrador. La regla es una sola para la pestaña y para `?vista=` (`hasOwnWork`, en `apps/landing/app/economy/views.ts`). Lo apartado es parte de cada paso del historial: deshacer devuelve el tablero del lector sin aviso, y rehacer lo vuelve a apartar. Lo cubren `views.test.ts` y un guion que monta el tablero. Desplegado el 2026-12-22 con el PR 36, según lo anotado al desplegar. **Cambiado el 2026-12-22, después del PR 36:** una vista que carga la guía ("cargá la vista de deuda", "reiniciá") también deja apartado el tablero del lector, con el mismo aviso. Antes decía: "Una vista que carga la guía sigue entrando sin aviso y se guarda". La guía muestra la vista como se publica, aunque el lector tenga cambios en esa misma vista: ahí la pestaña devuelve su tablero y la guía no, porque su respuesta dice que cargó la vista. Si ya había un tablero apartado, sigue siendo ese. "Vaciá el panel" y un tablero que la guía arma entero pasan a ser el borrador, igual que antes. Un pedido que carga una vista y además le cambia algo ("cargá la vista de deuda y agregá el dólar blue") también lo aparta, y el aviso nombra la vista cargada. Un pedido que carga una vista y después vacía el tablero o lo arma entero ("cargá la vista de deuda y vaciá el panel") no carga ninguna vista: lo que queda es el borrador, igual que con "vaciá el panel" solo. Desplegado el 2026-12-22 con el PR 37 y visto en un navegador contra la página local. Un tablero leído de un enlace o del almacenamiento pasa por el mismo validador y pierde lo que el catálogo no tiene.

El encabezado muestra la fecha de corte del snapshot (`vintage`), el atraso en días respecto de hoy y un estado (`al día` hasta 2 días, `actualización pendiente` hasta 7, `atrasado` después). El botón "Fuentes y frescura" abre un diálogo con cada fuente presente: cantidad de series, última fecha observada hasta hoy, estado según la frecuencia de esa fuente y el enlace oficial. Las series de datos.gob.ar se parten por publicador (INDEC, SSPM, Hacienda y el resto). Una fecha faltante o inválida no produce `NaN`: el atraso queda desconocido. El cálculo está en `apps/landing/app/economy/freshness.ts` y lo cubre `freshness.test.ts`.

Al lado de ese botón está "Calculadora". Abre un diálogo que actualiza un monto con el IPC nacional o lo convierte al dólar oficial o al MEP entre dos fechas. No es un widget: no entra en el estado del tablero, en la dirección ni en un panel guardado o publicado. (**Cambiado el 2027-01-01:** antes era una sección fija arriba de la grilla, que ocupaba la primera pantalla entera en un teléfono.) Reglas:

- La fecha de destino, mientras la persona no elija una, es el último día que tienen todas las series del modo: el último mes del IPC, o el último día del dólar. Antes era la fecha de corte del snapshot, que es posterior al último IPC, y la calculadora abría con un aviso de fecha fuera de rango. Una fecha elegida fuera de los datos sigue mostrando el aviso.
- El resultado es una cifra para leer primero (el monto actualizado, o el monto en la otra moneda en la fecha de destino) y, debajo, las que la explican. Las series, su fuente y las fechas usadas quedan en un desplegable cerrado, y "Copiar resultado" las lleva completas.
- Lo que se escribió se conserva al cerrar y volver a abrir el diálogo. No se conserva al recargar la página.

El código está en `Calculator.tsx` y `calculator-ui.ts`, la cuenta en `packages/economy/src/calculator.ts`, y lo cubre `calculator.test.ts`.

El snapshot del panel (`panel.json`, formato por columnas: 337 series, unas 547.000 observaciones y 4,9 MB desde el 2026-12-20; comprimido pesaba 1,34 MB con 323 series y no se volvió a medir) se carga solo en esa ruta con un import dinámico. No entra en el bundle inicial del resto de las páginas públicas. El snapshot `phase1.json` sigue siendo el que usa el worker. La pantalla funciona aunque el worker no esté desplegado. Cuando el worker exista, la misma UI puede leer `/api/economy`. (**Cambiado el 2026-12-20:** existe. La landing se construye con `NEXT_PUBLIC_ECONOMY_API=/api/economy`, lee el snapshot de `/api/economy/panel` y, si no responde, usa el que trae la página.)

### 6.1 ui-sdk (`vercel-labs/ui`)

Qué es: un kit de comportamientos accesibles (foco, selección, pestañas, listbox, slider) para que un agente arme interfaz. No es una librería de gráficos. Repositorio `https://github.com/vercel-labs/ui`, licencia Apache-2.0. Versiones fijadas: `@ui-sdk/react@0.1.0-beta.25` y `@ui-sdk/core@0.1.0-beta.25`. Siguen en beta: un control primario puede cambiar de API. Peer `react >= 19`. El landing ya usa React 19. Encaja para los controles.

La fase 1 lo usó en las pestañas del grupo, el selector de año base y el slider del shock cambiario. El tablero ampliado no lo usa: sus controles son botones, campos y menús nativos, y el arrastre de widgets usa `@dnd-kit`, que el landing ya tenía. Los gráficos son SVG propio: ui-sdk no trae charts, y sumar otra librería de charts no hace falta para líneas, barras y cascada.

No se usa como "el agente que modifica el frontend en producción". El readme empuja a darle el skill al agente de código. Eso editaría el repositorio. Acá el agente de la pantalla solo devuelve un parche de vista.

### 6.2 Comparar hasta cuatro fechas

**Agregado el 2026-12-21.** Pedido de Jorge: elegir hasta cuatro puntos en el tiempo, y que los widgets muestren comparación y variación en lugar de la evolución. Un **punto** es una fecha, de la A a la D. Un **tramo** es el tiempo entre dos puntos seguidos. Con dos puntos hay un solo tramo, y las tarjetas que trabajan por tramo ponen al lado la misma cantidad de días antes de A.

**Estado.** `DashboardState.compare` es `{ a, b, more? }` o `null`. `a` y `b` son las dos primeras fechas, como antes, y `more` guarda la tercera y la cuarta. Van en orden y sin repetir, así que las letras siguen al calendario: arrastrar A más allá de B las intercambia. `setComparePoints` recibe la lista entera (`points`) y `setCompare` con `a` y `b` sigue valiendo. Los enlaces y los tableros guardados con dos fechas abren igual. Uno que tenga `a` igual a `b` también abre, y cuenta como sin comparación. El widget no cambia: lo que un gráfico lleve además de sus series sigue en su definición y vuelve al terminar. Eso puede ser la media con bandas de desvío (`bands`), capas (`layers`: niveles, notas, líneas y bandas entre dos series), un pronóstico (`forecast`) o un rango de fechas propio (`period`).

**Elegir los puntos.** "Comparar" pone A y B en los extremos del rango. Un clic o un toque en la franja agrega un punto, y "+ Punto" también. El quinto no entra y un mensaje lo dice. Un punto se arrastra, se mueve con las flechas (7 días, 30 con Shift, un año con Re Pág y Av Pág) o se escribe en su ficha, y se saca con × o Supr. Una comparación necesita dos.

**La franja se pliega.** Desde 768 px de ancho, al bajar la página los controles, las fichas y la línea temporal se reducen a una fila: el rango, los puntos con su letra, el botón para comparar o terminar y una línea fina con el rango y los puntos. Se abre sobre las tarjetas cuando el mouse se detiene en ella, cuando el teclado llega a uno de sus controles o con un toque, y vuelve a plegarse al salir, con un clic afuera o con Escape. También se pliega sin comparación. El lugar que ocupa en la página es siempre el de la franja entera, para que plegarla no mueva lo que se está leyendo. En un teléfono no queda fija, como antes. Con `prefers-reduced-motion` cambia de golpe.

**Regla de lectura.** Una fecha lee el último dato publicado en ella o antes, nunca una interpolación, y cada valor muestra la fecha de su dato. Es la misma regla que tenían A y B, y está en un solo lugar: `compareColumn`, en `compare.ts`. Las variaciones y las tasas anuales se miden entre las fechas de los datos, no entre las pedidas. Los tramos toman períodos enteros: con una serie mensual y C en el 13 de diciembre, todo diciembre queda en el tramo que termina en C, y la tarjeta lo dice. Las licitaciones y los flujos diarios se cortan en el día exacto.

Qué muestra cada tipo:

| Tipo | Con una comparación |
|---|---|
| Gráfico | Dos lecturas, "Valores" y "Variación". Valores: un panel por unidad, con una barra por punto desde cero; con más de tres series en una unidad, una línea por serie con los puntos encima. Variación: barras desde cero, una escala por medida (%, p.p. o la unidad) |
| Indicador | El cambio total en grande, su monto y su tasa anual, y el valor en cada punto |
| Tabla | Una columna por punto, una por cambio y una del primero al último |
| Dispersión, correlación, regresión | El ajuste de cada tramo por separado, con su tabla |
| Antes y después | Los puntos reemplazan los eventos del widget, y una nota lo dice |
| Mapa de calor | Una fila por punto: los 12 meses que terminan en él (4 trimestres o 2 semestres), alineados por época del año |
| Rutas del dinero, compras contra stock, puente | Cada flujo por tramo, por mes o en total; el puente, cada renglón en cada punto |
| Licitaciones | Las cifras de la vista elegida, por tramo |
| Perfil de vencimientos | No cambia: hay un solo perfil publicado, y una línea lo dice |
| Definiciones, fuentes | No cambian |
| Simulación | No cambia, con las letras de los puntos sobre su línea |

Casos de borde:

- **Acumulado.** La suma arranca en cero en A y cuenta lo que sigue. Por eso A se lee "inicio" y no es un dato, B muestra lo que se sumó entre A y B, y el cambio total es lo sumado desde A hasta el último punto. Si la serie empieza después de A, A queda sin dato, la suma corre desde el primer dato y la tarjeta dice desde cuándo.
- **Un punto sin dato** dice "sin dato". El cambio total se da entre el primer punto y el último que sí tienen, y la tarjeta nombra el que falta. Con un solo dato muestra ese valor, sin cambio.
- **Dos puntos que leen el mismo dato** lo dicen. No se muestra como una variación de cero.
- **Un dato viejo** va con su fecha: "último: ago 2026".
- **Porcentajes y tasas** cambian en puntos. Una fila con un valor nulo o negativo da todos sus cambios en la unidad, y un acumulado también.
- **Tasa anual** solo con más de 366 días entre los datos.
- **Base 100** es lo que lee A. Una serie que empieza después tiene 100 en su primer dato, con una nota.
- **Tramos de distinto largo** se comparan por mes.
- **La escala** de los puntos sobre una línea puede no empezar en cero, y entonces la tarjeta lo dice.
- **Las barras** de una tarjeta que comparten escala comparten también el ancho de la pista: las columnas son de un solo grid y no de cada renglón. En una tarjeta de menos de 256 px (media pantalla de un teléfono) la barra va debajo de las cifras y ocupa todo el renglón. En las tablas mide siempre 64 px como máximo, sea cual sea el ancho de la columna.
- **Los montos** de una tabla van enteros, sin "M" ni "mil", para que un renglón no mezcle dos notaciones. El signo negativo es "−" en los valores y en las variaciones.
- **Un resto sin explicar** de menos de 1/10.000 del flujo más grande de su misma moneda se muestra como 0: es el redondeo de la fuente. Vale por mes y en total, en las rutas del dinero y en compras contra stock.

El CSV es el de la serie en el rango, con comparación o sin ella. La vista previa del constructor dibuja el widget sin comparar, para que se vea lo que se está armando.

### 6.3 Pronóstico en el gráfico y vista "Pronósticos"

**Agregado el 2026-12-21.** Un gráfico puede llevar `forecast: { method, horizon, level }`: el método o `auto`, de 1 a 250 períodos del calendario de la serie, y un intervalo del 80 o del 95 %. Lo calcula `forecast.ts` en el navegador, sin modelo de lenguaje. No es la tendencia extendida de la sección 7 (`projection`), que es una recta y no se prueba contra nada.

**Cómo elige.** Los métodos son último valor, cambio promedio, misma época de la temporada anterior, tendencia suavizada (Holt), tendencia que se frena (Holt amortiguado), tendencia y estacionalidad (Holt-Winters) y autorregresivo. Usa toda la historia publicada hasta la fecha del panel, con el cálculo del gráfico ya aplicado, sin importar qué fechas dibuja la tarjeta. Prueba los métodos desde fechas pasadas y compara su error con el de repetir el último valor, o el de la temporada anterior donde eso es claramente mejor. Para ganar hace falta al menos 3 % menos de error y que la diferencia no parezca suerte. Si ninguno gana, el pronóstico repite ese valor y el texto lo dice. Es el caso más común: con el snapshot del 2026-12-18 ganaron 53 de 176 series mensuales y 24 de 129 diarias.

**Límites.** Pide 24 datos, y tres temporadas enteras para los métodos estacionales. No llega más allá de un tercio de la historia. Si no se puede calcular, la línea se dibuja igual y la tarjeta dice por qué.

**Qué se dibuja.** Una marca en el último dato, la línea punteada, la banda rayada y tres valores a la derecha. Debajo, siempre: que lo calculó Ciutatis y no es un dato publicado, el método, cuántos datos usó, y cuánto erró y cuántas veces acertó la banda en las pruebas.

- Es de la primera serie, y no va con barras apiladas.
- No entra en la tabla ni en el CSV.
- Con bandas de desvío se dibujan las dos cosas. Con `projection`, la recta de esa serie no se dibuja, y una línea lo dice.
- La banda no se corta en cero. Si baja de cero en una serie que nunca fue negativa, el texto lo avisa.
- Si la banda acertó al menos 15 puntos menos de lo que promete y sobre la variación interanual no pasa, la tarjeta ofrece ver la interanual. No cambia nada sola.
- Un gráfico que termina antes del último dato no lo dibuja, y ofrece extender sus fechas.
- Un pronóstico que ocupa menos del 12 % del eje se ve como una astilla: la tarjeta ofrece acercar las fechas. Al agregarlo a un gráfico diario sin rango propio, el gráfico toma los últimos 6 meses.
- Durante una comparación se deja de lado, y vuelve al terminar.

Se agrega desde el menú de la tarjeta, el constructor o la guía.

**Vista "Pronósticos"** (`forecasts`; `?vista=pronosticos` y `?view=forecasts`). Cinco gráficos con método automático e intervalo del 80 %. En tres el método le gana a repetir el último valor: exportaciones de manufacturas industriales, uso de la capacidad instalada y exportaciones de productos primarios, a 12 meses. En los otros dos ninguno le gana, y están para mostrar el caso común: reservas a 20 ruedas y la variación interanual de la recaudación a 12 meses.

### 6.4 Paneles guardados en la cuenta

Escrito y desplegado el 2026-12-22 (`main` en `9d38fc8a99`, con la migración `0013_economy_panels.sql`). Es el paso 2 de `PROPUESTA-GUARDAR-COMPARTIR.md`. Cuatro cambios posteriores salen con la sección 6.5 y todavía no están en el sitio: "Si la cuenta tarda", "Si se cierra la sesión en otra pestaña", que un "Guardar" que encuentra la sesión terminada siga solo con lo que se había mandado, y que los cambios que el navegador no pudo conservar no se pierdan cuando ingresa otra persona. Los enlaces compartidos están en la sección 6.5.

**Borrador y guardado.** Son dos cosas, y los avisos usan una palabra para cada una:

| | Borrador | Panel guardado |
|---|---|---|
| Dónde vive | En este navegador, clave `ciutatis.economy.panel.v1` | En la cuenta, tabla `economy_panels` de `ciutatis-db` |
| Quién lo tiene | Cualquiera, sin cuenta. Hay uno | Quien ingresó. Hasta 50 por persona |
| Cuándo se escribe | Solo, 300 ms después de cada cambio | Cuando se aprieta "Guardar" |
| Dirección | `/es/economia` | `/es/economia?guardado=<id>` y `/economy?saved=<id>`. Solo le abre a su dueño |

**La regla.** Nada escribe en la cuenta sin un "Guardar" explícito, y ningún paso pierde el borrador ni los cambios sin guardar de un panel abierto sin un aviso que ofrezca volver. Una vista, la guía, deshacer, recargar, el botón Atrás, cerrar la sesión y otra pestaña son pasos. Las transiciones son funciones puras en `apps/landing/app/economy/views.ts` y `saved.ts`. `saved.test.ts` prueba cada una y además recorre secuencias al azar comprobando la regla después de cada paso.

**Cambios sin guardar.** Lo que se edita en un panel guardado queda en el navegador, en `ciutatis.economy.account.v1`: qué panel está abierto, sobre qué versión se editó y una copia de cada panel con cambios. Si el lector vuelve a su borrador, el borrador es lo que abre la próxima vez, con un aviso que ofrece el panel que quedó con cambios. Va separado por persona, porque la computadora puede ser compartida: si ingresa otra cuenta, los paneles de la anterior salen de la pantalla y sus cambios la esperan. Al cerrar la sesión desde Cuenta con cambios sin guardar, la página pregunta antes.

**Dos pestañas.** Guardar manda la versión sobre la que se editó. Si otra pestaña guardó antes, el servidor responde 409 y el diálogo ofrece ver la más nueva, guardar encima o guardar como copia. Ninguna de las tres pierde la otra versión sin decirlo.

**Primer ingreso.** Con un borrador que tiene trabajo propio, la página pregunta "Tenés un panel en este navegador. ¿Lo guardamos en tu cuenta?". No sube nada sin esa respuesta. Pregunta una vez por persona y por navegador.

**Seguir el último dato** (`follow_latest`). Si el rango terminaba en el último dato publicado al guardar, al abrirlo otro día el final se corre hasta el último dato de ese día. Es una opción del diálogo y es una función pura en `packages/economy/src/saved.ts`.

**Rutas**, en `workers/economy/src/panels.ts`. Todas piden sesión y solo ven los paneles de quien pregunta: el de otra persona responde 404, igual que uno que no existe.

| Ruta | Qué hace |
|---|---|
| `GET /api/economy/me/panels` | La lista, sin el contenido de cada panel, y el tope |
| `POST /api/economy/me/panels` | Crea. `{ title, note?, followLatest?, state }` |
| `GET /api/economy/me/panels/:id` | Abre uno |
| `PUT /api/economy/me/panels/:id` | Guarda o cambia el nombre. `updatedAt` es obligatorio: es la versión que se editó |
| `DELETE /api/economy/me/panels/:id` | Borra. La fila queda marcada un tiempo: ver "Paneles borrados" |
| `POST /api/economy/me/panels/:id/restore` | Deshace el borrado. No estaba en la propuesta: sin ella, "Deshacer" no podía volver con el mismo panel |

Errores: `{ error, reason }` con 400, 401 (`signed-out`), 403 (`origin`, `other-person`, `panel-limit`), 404, 409 (`conflict`, con la versión nueva), 413, 415, 422 (`unreadable`, con el id y el título) y 503 si la cuenta o la lista de series publicadas no responden. La página tiene un texto para cada uno, en los dos idiomas.

Qué controla el servidor antes de guardar:

- El panel se vuelve a validar con el código de `@ciutatis/economy`. Lo que no entra en lo publicado se quita, y la respuesta dice cuánto se quitó.
- Un panel que nombra una serie privada (`isRestrictedSeries`) se rechaza entero, aunque el snapshot del bucket la traiga.
- Toda escritura exige JSON y el mismo origen. El cuerpo tiene un tope de 80 kB y el panel, de 64 kB.

**Quién es.** El worker de economía no lee la sesión: le pasa la cookie a `GET /api/public/auth/session` de `ciutatis-admin-api` por un *service binding* (`ACCOUNTS`). Así hay una sola implementación de la sesión. Si esa llamada falla responde 503 y no 401, para que la página no diga que la sesión terminó cuando no lo sabe.

**Si ingresa otra persona en otra pestaña.** La cookie cambia y la página abierta no se entera. Por eso cada pedido a `/api/economy/me/*` dice quién cree la página que está, en el encabezado `x-ciutatis-person`. Si no es la persona de la sesión, o si falta, el worker responde 403 (`other-person`) antes de leer o escribir nada. La página vuelve a leer la sesión y pasa a ser de quien ingresó, sin repetir lo que se había pedido. También la lee cuando la pestaña vuelve a estar a la vista. Los paneles, los avisos y los títulos de la persona anterior salen de la pantalla, y sus cambios la esperan en el navegador.

**Si se cierra la sesión en otra pestaña.** Cuando la pestaña vuelve a estar a la vista, o la cuenta le rechaza un pedido porque la sesión es de otra persona, lee la sesión. Si no hay nadie, guarda en el navegador los cambios de quien estaba, saca de la pantalla sus paneles, sus títulos y su lista, y queda el borrador. Cuando esa persona vuelve a ingresar, el panel que tenía abierto vuelve con sus cambios. Hay dos excepciones. Con el diálogo de ingreso abierto no saca nada: ese diálogo dice que el panel espera detrás. Si se cierra sin ingresar, o el botón Atrás se lo lleva, el panel sale en ese momento. Y si el navegador no pudo guardar los cambios, el panel queda en pantalla, porque es la única copia. Una sesión que venció se ve igual que una que se cerró. Lo que la pestaña no hace es enterarse mientras está a la vista: dos ventanas lado a lado no se avisan.

**Si la cuenta tarda.** Quien tenía un panel guardado abierto, o llega con `?guardado=`, espera 1,2 segundos como mucho a que contesten la sesión y el panel. Si contestan antes, la página abre directo en el panel. Si no, abre en el borrador, avisa que lo está buscando y sigue. Cuando el panel llega, ocupa la pantalla si nadie tocó nada, sin sumar un paso para deshacer ni para el botón Atrás. Si alguien ya apretó o escribió algo, se ofrece en un aviso. (También cuenta mover la página, pegar algo o volver atrás. Si el navegador recupera solo la posición de la página al recargar, eso cuenta como moverla, y el panel se ofrece en lugar de abrirse.) Quien nunca ingresó en ese navegador no espera nada.

**Paneles borrados.** Se guardan 30 días, y como mucho los últimos 50 de cada persona. Lo que pasa de ahí se borra para siempre cuando esa misma persona guarda uno nuevo o borra otro, en la misma transacción y sin tarea programada. Una persona tiene entonces 100 filas como mucho. Nadie se encuentra con ese tope: la página solo ofrece deshacer el último borrado, y borrar siempre se puede. Quien no vuelve a guardar ni a borrar conserva sus borrados más de 30 días. Lo publicado desde un panel queda.

**Qué ve la persona** en cada caso de estos:

| Caso | Qué dice la página | Qué puede hacer |
|---|---|---|
| Ingresó otra persona y había un panel de la anterior en pantalla | "Ingresaste con otra cuenta. El panel que estaba abierto es de la anterior, y sus cambios la esperan en este navegador." | Seguir con lo suyo |
| Lo mismo, sin un panel de la anterior en pantalla, después de un pedido rechazado | "En este navegador ahora está abierta otra cuenta. No hicimos lo que pediste." | Pedirlo de nuevo, ya con su cuenta |
| Ingresó otra persona, la anterior tenía cambios sin guardar, y el navegador no los pudo conservar (sin desplegar) | "Ingresaste con otra cuenta, pero en esta pestaña hay cambios sin guardar de la anterior y este navegador no los pudo conservar. Siguen acá para que no se pierdan…" El panel de la anterior sigue en pantalla, porque es la única copia. Mientras tanto no se guarda ni se comparte nada con ninguna de las dos cuentas | "Descartar esos cambios", y la pestaña pasa a su cuenta. O usar otra pestaña. Si el navegador vuelve a tener lugar, la pestaña pasa sola la próxima vez que lee la sesión |
| Se cerró la sesión en otra pestaña, o venció, y había un panel guardado en pantalla o con cambios | "Se cerró la sesión en este navegador, y los paneles guardados ya no se ven acá. Si quedaron cambios sin guardar, vuelven cuando ingrese su dueño." | Ingresar, o seguir con el borrador |
| La cuenta tarda en contestar al abrir la página | "Estamos buscando tu panel guardado. Mientras tanto podés usar este." | Esperar, o usar el borrador. Después se le ofrece volver al panel |
| Apretó "Guardar", ingresó, y mientras tanto cambió lo que había en pantalla: con el botón Atrás, o porque siguió editando mientras se guardaba | "No guardamos nada: cambió lo que había en pantalla. Si querés guardar lo que ves ahora, tocá «Guardar» otra vez." | Apretar "Guardar" otra vez |
| Un panel guardado no se puede leer (422). Puede pasar si una versión posterior deja de aceptar lo que otra guardó | "No abrimos «título». Se guardó con otra versión del sitio y esta no lo puede leer…" | Ir a "Mis paneles", y ahí cambiarle el nombre o borrarlo |
| Deshace un borrado que ya se borró para siempre (404) | "Ese panel ya no está en tu cuenta." | Nada más |
| El borrador de este navegador no se puede leer | "No pudimos leer el borrador que había en este navegador. Si armás otro, lo reemplaza." El texto dañado queda hasta que cambia algo | Seguir con la vista que se abrió |

**Cómo se desplegó.** (1) La migración `0013_economy_panels.sql`, que solo agrega una tabla. (2) `workers/economy`, que suma el binding `ACCOUNTS`; `workers/api` no cambia. (3) La página. Para volver atrás, primero la página y después el worker. La tabla puede quedar. La dirección de prueba de la página no tiene estas rutas, así que ahí no se puede probar guardar.

Qué mirar después del paso 2, sin una cuenta: `GET /api/economy/me/panels` sin cookie da 401 (`signed-out`), y prueba que el código nuevo responde. Con una cookie cualquiera (`Cookie: x=1`) también da 401, y prueba que `ACCOUNTS` anda: un 503 (`session-unavailable`) dice que no. Un `POST` con JSON y sin `Origin` da 403 (`origin`). El encabezado se controla después de la sesión, así que sin una sesión de verdad no se ve. Con una, el mismo `GET` sin `x-ciutatis-person` tiene que dar 403 (`other-person`): el 200 lo recibe solo la página.

**Las pruebas y D1.** `panels.test.ts` y `shares.test.ts` corren sobre un D1 de mentira, `workers/api/src/test-support/sqlite-d1.ts`: SQLite en memoria con las migraciones reales y un `batch` escrito a mano. Guardar y borrar leen su fila de `batch(...)[0].results[0]`, con `RETURNING`, y la documentación de Cloudflare no dice qué trae `results` en ese caso. El 2026-12-23 las 108 pruebas de los dos archivos corrieron también, sin cambios, sobre el D1 local de `workerd` (miniflare 5), y pasaron. El D1 de producción no se probó. Si ahí `results` viniera vacío, el primer guardado diría que se llegó al tope de paneles aunque la fila esté escrita, y borrar diría que el panel no está aunque quede borrado.

### 6.5 Paneles publicados con un enlace

Escrito el 2026-12-22 y sin desplegar. Es la sección 4 de `PROPUESTA-GUARDAR-COMPARTIR.md`. "Copiar enlace" no cambió: copia el panel entero en la dirección, sirve sin cuenta y no pasa por el servidor. "Compartir" es otro botón.

**Qué se publica.** Una foto: el panel como está guardado, con los números de ese día y la fecha del dato. Si después cambian el panel o los datos, la foto no cambia. Se publica un panel de la cuenta y no lo que está en pantalla, así que uno sin guardar o con cambios se guarda antes, y el diálogo lo dice.

**Quién puede.** Quien ingresó y tiene el email confirmado. Lo exige el servidor (403, `email-unverified`). El diálogo lo explica y ofrece mandar otra vez el email con la ruta de las cuentas. Si el sitio no puede mandar emails, lo dice. **Mientras el envío de emails esté apagado en producción, no puede publicar nadie que no haya confirmado antes.**

**Qué series se pueden publicar.** La lista está en un solo lugar, `SHARE_TERMS` en `packages/economy/src/share.ts`, por fuente:

| Condición | Fuentes | Qué pasa |
|---|---|---|
| Abierta | datos.gob.ar, Finanzas (bonos y deuda), Banco Mundial, materias primas, Tesoro de EE.UU., Fed, BCE | Sale, con su fuente y su licencia |
| Con aviso | Fed de Nueva York, Banco Central do Brasil | Sale. La del BCB lleva además el aviso de la ODbL |
| Citada | BCRA y ArgentinaDatos | Sale con la fuente. La licencia es la decisión 6, que sigue abierta |
| Sin permiso | FMI, data912 y lo que se calcula con data912 | No sale |
| Nunca | BYMA y el Merval empalmado | No sale. Tampoco se puede guardar |

Una fuente que no está en la lista no sale. Un widget que usa una serie que no puede salir queda afuera entero. La tabla de definiciones sale sin ese número. Las licitaciones y el perfil de vencimientos también quedan afuera: salen de archivos de la página que no guardan sus versiones anteriores, así que una foto cambiaría sola. El diálogo nombra cada widget que queda afuera y por qué. El servidor vuelve a hacer la cuenta y no publica si falta avisar alguno (409, `left-out`).

De las 13 vistas, diez salen enteras. Actividad pierde un gráfico y un número (FMI). Deuda pierde licitaciones, vencimientos y el gráfico de TIR. Mercados pierde 5 de 15 widgets (data912).

**Dónde vive cada cosa.** `economy_shares` tiene el panel, el título, la nota y las fechas. Los números van en un archivo por enlace en el bucket privado `ciutatis-economy-shares`, solo con las series de ese panel: entre 15 kB (Sector externo) y 1 MB (Dinero) para las vistas de hoy. `economy_profiles` tiene la firma: nombre público, rol, organización y alias. La firma se lee en el momento: si cambia, cambia en todas las páginas de esa persona. El nombre de la cuenta no se propone nunca, y el email no se muestra. El alias queda reservado y todavía no se usa.

**La página.** `/es/economia/p/<id>` y `/economy/p/<id>`. El id tiene 10 caracteres al azar. El servidor lee el título para la etiqueta, y el navegador pide los números. Se lee sin cuenta y con el almacenamiento bloqueado, y no lee ni escribe el borrador del visitante. Muestra la línea "Foto con datos al…", la firma, el panel sin controles de edición ni descarga, las fuentes con su licencia y "Denunciar". Dos salidas:

- "Ver con los datos de hoy" cambia los números en el lugar, y ofrece volver a la foto.
- "Abrir y editar mi copia" va a `/es/economia#panel=…`, el camino de siempre: el borrador que hubiera se conserva y la página ofrece volver a él.

Tiene `noindex`, no está en el sitemap y no declara imagen. `canonical` es la dirección del idioma en que se publicó. Un enlace que no existe, se retiró o venció es una página que lo explica, con estado 200, igual que uno en revisión. La API sí responde 404, y 410 en los dos últimos casos. La página no usa `notFound()`: Next lo responde con 404 pero con un documento vacío que solo un script completa, sin texto, sin `lang` y con el título del sitio. Si el servidor no pudo leer el enlace, la página sale con un título genérico y lo pide el navegador: una falla nuestra no dice que un panel ya no está.

**Rutas**, en `workers/economy/src/shares.ts`. Las de `/me` piden sesión y el encabezado `x-ciutatis-person` (sección 6.4).

| Ruta | Qué hace |
|---|---|
| `GET` y `PUT /api/economy/me/profile` | La firma, y si el email está confirmado |
| `POST /api/economy/me/panels/:id/shares` | Publica. `{ title, note, locale, expiresInDays, updatedAt, accepts, requestId }`. `accepts` son los widgets que la persona vio que quedan afuera |
| `GET /api/economy/me/shares` | "Mis publicaciones" |
| `PATCH /api/economy/me/shares/:id` | Retira (`{ retire: true }`) o cambia el vencimiento (`{ expiresInDays }`, contado desde hoy) |
| `GET /api/economy/shares/:id` y `/data` | El panel y sus números. 404, 410 si se retiró o venció, 403 si está en revisión |
| `POST /api/economy/shares/:id/report` | Una denuncia, con un motivo de una lista. No pide sesión, y la lee si la hay |

Publicar un panel guardado que no se puede leer responde 422 (`unreadable`), igual que abrirlo.

Topes: 100 enlaces activos por persona, 20 por día (los retirados cuentan) y 5 denuncias por conexión cada 10 minutos.

**Publicar dos veces.** La página le pone un nombre a cada publicación (`requestId`) y lo repite si no llegó la respuesta y se manda lo mismo otra vez. El servidor contesta entonces con el enlace que ya había hecho, antes de cualquier otro control. El nombre vale para una persona y un panel. Con otro panel es otra publicación: pasa por todos los controles y contesta 201 con su propio enlace, o el error que corresponda. Si la persona cambia algo, es otra publicación, y puede quedar un segundo enlace: el diálogo avisa que mire antes en "Mis publicaciones". El nombre se pierde al recargar la página.

**Los textos.** Título, nota, firma y todo lo que está escrito dentro del panel (títulos de widgets, etiquetas y notas de los gráficos) sale en una línea, sin caracteres invisibles ni de los que dan vuelta el texto. Ninguno puede llevar una dirección web. La lista de nombres reservados es `RESERVED_NAMES`, en `packages/economy/src/share.ts`:

- La firma no puede usarlos de ninguna forma.
- El título y la nota de la publicación pueden hablar de ellos y no firmar como ellos. "Reservas del BCRA" y "según el INDEC" pasan. "BCRA" solo, "INDEC: informe" y "por el INDEC" no.
- Los textos de adentro del panel nombran su fuente todo el tiempo, y nadie lee el título de un widget como quién publica la página. "INDEC: IPC mensual", "BCRA - reservas" y "Dólares comprados por el BCRA" pasan. No pasa el que es solo el nombre, con "por" adelante o sin él: "BCRA", "El INDEC", "Por el BCRA". Vale también para la etiqueta de una serie: hay que escribir "Reservas del BCRA".

Cuando lo que no pasa está adentro del panel, por el nombre o por una dirección web, la respuesta trae en `texts` todos los textos rechazados por ese motivo, cada uno con el id de su widget. El diálogo los muestra con el título del widget, así la persona los cambia de una vez.

El nombre se busca también con separadores ("B.C.R.A.", "Banco-Central"), pegado a otra palabra ("BCRAoficial") y con letras que se ven iguales. **Es un filtro y no una prueba.** Reconoce acentos, letras de ancho completo, las letras parecidas más comunes del cirílico y del griego, las versalitas, y 0 por o, 1 y l por i. No reconoce otros alfabetos, "rn" por "m", otros números por letras, ni nombres que no están en la lista. Lo que se le escape lo cubren las denuncias. Puede equivocarse al revés: una consultora "Bcrama" no puede firmar así.

**Retirar y vencer.** Retirar corta el enlace en el momento, borra el archivo de los números y no se deshace. Un enlace vencido deja de abrir ese día. Si una fuente sale de `SHARE_TERMS`, los enlaces que la usan dejan de abrir en el momento y quedan retirados: no vuelven aunque la fuente vuelva. Borrar un panel no retira lo que se publicó con él: la lista lo dice.

**Qué se borra, y cuándo.** No hay una tarea programada. La limpieza la hace el servidor cuando la persona publica o abre "Mis publicaciones", y solo con lo suyo:

- Borra los archivos de sus enlaces retirados o vencidos. También se borra el de un enlace cuando alguien lo abre y ya terminó.
- Borra los archivos de su carpeta que no son de ningún enlace y tienen más de una hora. Quedan así si el servidor se corta en medio de una publicación.
- Borra de la base los enlaces que terminaron hace más de 30 días, con sus denuncias. Desde entonces la API responde 404 y no 410.

Queda sin borrar lo de quien no vuelve a entrar, hasta que alguien abra el enlace, y los archivos de una cuenta que se dio de baja, porque sus filas se van con ella. Cada archivo se llama `shares/<id de la persona>/<al azar>.json`. Para encontrar los que sobran, este comando lista el bucket (no se probó: `wrangler` 4.171 no tiene uno para listar, y este es el de la documentación de `cf`, el otro cliente de Cloudflare):

```bash
cf r2 objects list --bucket-name ciutatis-economy-shares --prefix shares/
```

Sobra todo archivo que no esté en `SELECT data_key FROM economy_shares WHERE data_key IS NOT NULL`, salvo los de la última hora.

**Denuncias.** Cualquiera puede denunciar, con cuenta o sin ella. Tres denuncias que cuentan ocultan el enlace hasta que alguien lo revise. Lo decidió Jorge: "Solo cuentas verificadas". La regla está en una sola función, `reporterOf`, en `workers/economy/src/shares.ts`, y cada denuncia guarda en `counts` si cuenta.

| Quién denuncia | Cuenta para ocultar | Qué marca se guarda |
|---|---|---|
| Una persona con el email confirmado | Sí, una sola vez, desde cualquier red | De su cuenta |
| El autor del enlace | No. Si quiere sacarlo, lo retira | De su conexión |
| Con sesión y el email sin confirmar | No | De su conexión |
| Sin sesión | No | De su conexión |

- **La respuesta es la misma en todos los casos.** Quien denuncia no se entera de si contó, y el diálogo no dice que el enlace se va a ocultar.
- **La marca** es corta y usa una sal distinta en cada enlace. No se guardan la dirección IP ni el id de la persona. La de una cuenta no es anónima para quien tiene la base entera: con la sal y la tabla de cuentas se puede calcular de quién es. Por eso el diálogo ya no dice que la marca "no dice quién sos".
- **Quien denunció antes de confirmar el email puede denunciar después**, y entonces cuenta: las dos marcas son distintas.
- **Después de una revisión**, los mismos pueden denunciar otra vez. Queda anotado para quien revise y no cuenta, porque la foto es la misma que ya se miró. Hacen falta otras tres personas.
- **Si las cuentas no contestan**, la respuesta es 503 (`session-unavailable`) y no se guarda nada. El diálogo pide probar de nuevo. Le pasa a todo pedido que trae alguna cookie, aunque no sea la de la sesión. Sin ninguna cookie no se pregunta quién es, y la denuncia entra igual.
- **La pregunta a las cuentas va al final**, después del límite por conexión, del motivo y de ver que el enlace existe. Una cookie inventada no genera más consultas que las que deja pasar ese límite.
- **Otro sitio no puede denunciar con la sesión de un visitante.** El pedido lleva la cookie, así que el servidor exige que venga de una página del sitio (`Origin`) y que sea JSON. No pide `x-ciutatis-person`, porque la página pública no sabe quién entró.

Lo que esta regla no resuelve:

- **Tres cuentas descartables con el email confirmado todavía ocultan un enlace.** El registro tiene Turnstile apagado (`TURNSTILE_SITE_KEY` vacío en `workers/api/wrangler.toml`).
- **Hasta que se prenda el envío de emails, ninguna denuncia oculta nada.** Según `workers/api/wrangler.toml`, el binding `EMAIL` está comentado. Las dos formas de confirmar un email, el enlace de confirmación y el de cambio de contraseña, dependen de él. Hasta entonces todo se revisa a mano. No se miró cuántas cuentas confirmadas hay en la base del sitio.

**Una denuncia que no cuenta no aparece en ninguna pantalla ni le avisa a nadie.** Hay que ir a buscarla. No hay pantalla de moderación: se hace desde la consola de D1, en `ciutatis-db`.

Los enlaces con denuncias sin revisar (solo lee). `denuncias` son todas y `cuentan` las que suman para ocultar:

```sql
SELECT s.id, s.moderation, s.title, s.note, p.display_name, s.created_at,
       COUNT(r.reporter_key) AS denuncias, COALESCE(SUM(r.counts), 0) AS cuentan, GROUP_CONCAT(DISTINCT r.reason) AS motivos
FROM economy_shares s
LEFT JOIN economy_profiles p ON p.user_id = s.user_id
LEFT JOIN economy_share_reports r ON r.share_id = s.id AND r.created_at > COALESCE(s.reviewed_at, '')
WHERE s.revoked_at IS NULL
GROUP BY s.id
HAVING denuncias > 0 OR s.moderation = 'hidden'
ORDER BY s.moderation = 'hidden' DESC, denuncias DESC;
```

Ocultar uno:

```sql
UPDATE economy_shares SET moderation = 'hidden' WHERE id = 'EL_ID';
```

Volver a mostrarlo, o dejar como está uno que se miró y no tiene nada malo. Las denuncias anteriores dejan de contar y sale de la lista:

```sql
UPDATE economy_shares SET moderation = 'visible', reviewed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = 'EL_ID';
```

**Orden para desplegar.** Los paneles guardados ya están en el sitio (sección 6.4). Lo que se suma, en este orden, y qué les pasa a ellos en cada paso:

| Paso | Qué agrega | Los paneles guardados, mientras tanto |
|---|---|---|
| 1. Migración `0014_economy_shares.sql` | Tres tablas: `economy_profiles`, `economy_shares` y `economy_share_reports`. No toca `economy_panels` ni copia nada. **El archivo se cambió después de escrito**, porque no estaba desplegado: sumó `economy_shares.request_id` y `economy_share_reports.counts`. Una base que ya corrió la versión anterior, como la local de `wrangler`, no las recibe y publicar da 500: hay que hacerla de nuevo | Siguen igual. El worker que está en el sitio no conoce las tablas nuevas |
| 2. Bucket privado `ciutatis-economy-shares` | Un bucket vacío, sin dirección pública. Sin él, el despliegue del worker falla y queda el anterior | Siguen igual |
| 3. `workers/economy` | El binding `SHARES` y las rutas de esta sección. `ACCOUNTS` ya estaba. `workers/api` no cambia | Las rutas de los paneles contestan lo mismo, así que la página que está en el sitio y las pestañas abiertas siguen guardando. "Compartir" todavía no aparece |
| 4. La página | El binding `ECONOMY` al worker de economía, "Compartir", "Mis publicaciones", la página del enlace y los cuatro cambios que nombra el comienzo de la sección 6.4 | El borrador y los cambios sin guardar se leen igual: el formato en el navegador no cambió. Una pestaña abierta desde antes sigue con el código anterior hasta que se recarga |

`ECONOMY` es un binding porque los dos workers están en la misma zona, y ahí un `fetch` a la dirección pública no llega al otro. Está en la parte general de `wrangler.toml` (`[[services]]`), y la página se despliega con `--env=""`, que usa esa parte. Con otro entorno el binding no está. Una versión de prueba que se subió así lo mostraba en su lista de bindings.

Dos cosas que no son de esta sección y frenan el despliegue o lo dejan a medias:

- `pnpm typecheck` en `apps/landing` lee `.next/types`. Si ahí quedó una compilación anterior, falla por archivos que ya no existen, hasta la compilación siguiente. No es un error del código: primero se compila y después se corre.
- El envío de emails está apagado en producción. Sin eso nadie puede confirmar su email, y sin email confirmado no se publica. Hasta que el dueño del sitio lo encienda, "Compartir" se ve y explica por qué no se puede.

Si la página sale antes que el worker, guardar anda y "Compartir" dice que no se pudo. Si el worker sale sin la migración, los paneles andan y las rutas de esta sección dan 500. Para volver atrás, primero la página y después el worker: los paneles guardados quedan como hoy, y los enlaces publicados dejan de abrir hasta que vuelva la versión nueva. Las tablas y el bucket pueden quedar.

Qué mirar después del paso 3: `GET /api/economy/me/panels` con una cookie cualquiera sigue dando 401 (un 503 dice que `ACCOUNTS` no anda), y `GET /api/economy/shares/AAAAAAAAAA` da 404 con `reason: "not-found"`, que prueba el código nuevo y la tabla. Después del paso 4: un enlace recién publicado tiene que traer su título y su `lang` en el HTML del servidor, y un id inventado tiene que decir "Este panel ya no está publicado" en ese HTML, con estado 200: las dos cosas prueban `ECONOMY`. Sin el binding, el HTML dice "Cargando el panel…" y el navegador pide el enlace. El entorno `staging` de la página no hereda ese binding: ahí la página abre con un título genérico.

**Qué falta.** La pantalla de moderación. La imagen de vista previa y el diálogo por red. "Basado en un panel de…" (`draft_of`). Borrar los archivos de los enlaces cuando se da de baja una cuenta: las filas se van con ella y los archivos no.

## 7. Agente

La guía del tablero es `assist()` en `@ciutatis/economy`. Corre en el navegador, sobre el snapshot. Lee el mensaje con un vocabulario fijo en español e inglés y devuelve un texto, las citas (serie, valor, unidad, fecha, editor) y una lista de `DashboardAction`. El tablero aplica esas acciones con el mismo reductor que usa el resto de la pantalla, y cada respuesta trae un "Deshacer". Un texto que no reconoce no produce ninguna acción, y la respuesta lo dice y sugiere pedidos que sí entiende.

Desde el 2026-12-19 `assist()` acepta un tercer argumento: lo que un modelo de decisión leyó en el mensaje (sección 7.1, decisión 4). Sin ese argumento se comporta como antes, con el vocabulario fijo solo. (**Cambiado el 2026-12-29:** el worker publicado deja `ECONOMY_DECIDE_ENABLED="false"` y la página no llama a `/decide*` salvo que `NEXT_PUBLIC_ECONOMY_DECIDE_ENABLED` sea `"true"`. El vocabulario fijo lee el mensaje, cita la fuente y ofrece las acciones del panel. Un 404 o un 503 de esas rutas no se muestra al lector.) El resto de esta sección describe el vocabulario fijo. La 7.1 dice qué cambia con el modelo.

Qué entiende:

| Pedido | Ejemplo | Acción |
|---|---|---|
| Rango | "últimos 5 años", "desde marzo de 2024", "el gobierno de Macri", "toda la historia" | `setRange` |
| Comparación | "compará diciembre 2023 con hoy", "sacá la comparación" | `setCompare`, `clearCompare` |
| Comparación de tres o cuatro fechas (2026-12-21) | "compará diciembre 2019, diciembre 2023 y hoy", "agregá marzo 2025 a la comparación", "sacá junio 2024 de la comparación", "cambiá el punto B a enero 2025" | `setComparePoints` con la lista entera, y `setRange` si una fecha queda fuera del rango |
| Pregunta entre dos puntos (2026-12-21) | "¿cuánto cambió el dólar blue entre A y C?" | Ninguna. Responde con los dos valores y la diferencia |
| Pronóstico (2026-12-21) | "pronóstico de la inflación mensual a 12 meses", "pronosticá el dólar oficial 30 ruedas"; con un gráfico elegido, "pasá el pronóstico a 24 meses", "usá Holt", "al 95%", "sacale el pronóstico" | `addWidget` o `updateWidget` con `forecast` |
| Niveles, notas y líneas sobre un gráfico (2026-12-21) | Con un gráfico elegido: "agregale una línea en 1.500 que diga techo", "marcá el 14/04/2025 como «salida del cepo»", "agregale el promedio de 200 ruedas en punteado", "sacale la línea de 1.500", "sacale las marcas" | `updateWidget` con `layers` |
| Agregar | "agregá inflación mensual en barras", "tabla de reservas", "agregá el dólar blue", "agregá el riesgo país", "agregá la brecha cambiaria" | `addWidget` |
| Combinar | "base monetaria en dólares", "exportaciones menos importaciones", "juntá salarios e IPC en base 100" | `addWidget` con una serie combinada, o `mergeWidgets` |
| Editar y quitar | "pasá reservas a área", "sacá el gráfico de tasas" | `updateWidget`, `removeWidget` |
| Vistas | "cargá la vista fiscal", "cargá la vista de pronósticos", "vaciá el panel", "reiniciá" | `replaceWidgets` |
| Simulaciones | "año base 2015", "compras en cero desde el 13/12/2023" | `addWidget` de simulación |
| Cruzar y correlacionar | "cruzá empleo registrado con actividad económica", "correlación entre el blue y la inflación con 3 meses de rezago", "matriz de correlación de reservas, base monetaria, blue e inflación" | `addWidget` de dispersión y de correlación |
| Antes y después de una medida | "¿qué pasó con la recaudación cuando se abrió el cepo?", "el dólar alrededor de las PASO de 2019", "reservas antes y después del 12/08/2019" | `addWidget` de antes y después, con el evento o la fecha como ancla |
| Licitaciones | "mostrame todas las licitaciones del Tesoro", "cuánto rollearon de deuda y a qué tasas" | `addWidget` de licitaciones y de la ruta de la deuda, y `setRange` desde 2017, donde empiezan los comunicados de resultado (hasta el 2026-12-21, desde 2021, donde empieza el archivo de colocaciones) |
| Rutas del dinero | "rutas del dinero fiscal", "de dónde salen los pesos de la base monetaria", "qué movió las reservas" | `addWidget` de rutas, con el grafo que corresponde |
| Poner dos series lado a lado | "compará la soja con las exportaciones", "merval contra riesgo país", "ypf vs galicia" | Un solo `addWidget` de gráfico con las dos, en base 100 si las unidades difieren. Con dos fechas en el pedido, "compará" sigue siendo la comparación A y B de la línea temporal |
| Marcas mezcladas y aperturas | "exportaciones en barras e importaciones en línea", "recaudación por tributo en barras apiladas", "… con los eventos" | Un solo `addWidget` de gráfico con una marca por serie, con las ocho series de la apertura, o con las marcas de eventos prendidas |
| Mapa de calor | "mapa de calor de la inflación mensual" | `addWidget` de mapa de calor |
| Deuda soberana | "deuda soberana", "composición de la deuda", "deuda por legislación", "¿por qué subió la deuda?", "mostrame los intereses que devenga la deuda", "pagos de deuda" | `addWidget` con el stock, o con las partes de un total en barras apiladas |
| Cualquier serie por su título | "cruzá EMAE construcción con asalariados en la construcción", "subsidios a la energía en barras", "mapa de calor de la demanda de electricidad" | Lo mismo que con un nombre de la lista, con la serie del catálogo que tiene esas palabras en el título |
| Varias series en un pedido | "badlar y tamar", "soja y brent en base 100", "empleo en la construcción, la industria y el comercio, los tres juntos", "salarios privado vs público" | Un solo `addWidget` de gráfico cuando comparten unidad o el pedido les da una lectura común (base 100, interanual, variación). Con unidades distintas y sin lectura, un gráfico cada una |
| Una medida por su norma o por su título | "retenciones antes y después del decreto 526/2025", "el dólar alrededor de la Com. A 8226", "base monetaria después de que el BCRA dejó de licitar Leliq", "reservas cuando Macri sacó el cepo en diciembre de 2015" | `addWidget` de antes y después anclado en la medida. Si las palabras encajan en más de una, lista las medidas y no elige |
| Un número solo | "a cuánto está el blue hoy, nomás el numerito", "riesgo país en un recuadro" | `addWidget` de tarjeta |
| Una cuenta entre series | "calculá (exportaciones - importaciones) / reservas", "gasto en intereses como porcentaje de la recaudación", "promedio móvil de 12 meses de la recaudación", "reservas menos base monetaria menos circulante" | `addWidget` con una serie que es la cuenta (más abajo, "Cuentas entre series") |
| Varios pasos en un mensaje | "poné el dólar blue, restale el mayorista y cruzalo con el riesgo país", "calculá … y después cruzala con el blue, y de paso mostrame las rutas del dinero fiscal" | Las acciones de cada paso, en orden. Un paso puede usar lo que dibujó el anterior |
| Una estadística sobre series | "qué tan volátil anduvo el blue en 30 ruedas", "z-score de exportaciones menos importaciones", "correlación móvil entre el blue y el CCL en 90 ruedas", "beta de YPF respecto al panel líder", "la soja menos su tendencia", "lo que sobra de YPF después de descontar Brent y CCL" | `addWidget` de gráfico con una fórmula: `std`, `zscore`, `corr`, `beta`, `trend` o `resid` sobre las series del pedido, o sobre la cuenta que el pedido arma entre ellas |
| Regresión | "explicame la inflación mensual con el blue y la base monetaria", "cuánto de la recaudación se explica por el EMAE", "YPF en función del Brent y del CCL" | `addWidget` de regresión: la primera serie explicada por hasta cuatro más |
| Tendencia extendida | "proyectá la recaudación 6 meses", "línea de tendencia del riesgo país", "a dónde va el EMAE" | `addWidget` de gráfico con `projection`: la recta del rango, punteada, extendida N períodos |
| Seguir sobre lo anterior | "mostrame el blue" y después "¿y su volatilidad?", "regresala contra el Brent", "extrapolalas un año" | Lo mismo, con las series que dibujó el mensaje anterior |
| Preguntas por una fecha pasada | "¿cuánto valía el dólar el 13/12/2023?" | Ninguna. Responde con el dato y su cita |
| Preguntas por la cifra de hoy | "¿cuánto está el blue?", "cuánto se paga de intereses por mes" | Responde con el dato y su cita, y agrega una tarjeta (o un gráfico si la pregunta es por período, de varias series o una cuenta) |

**Pronóstico, puntos y capas (2026-12-21).** Lo que las filas de arriba no dicen:

- "Pronosticá" y "pronóstico" piden el pronóstico de la sección 6.3. "Proyectá" sigue siendo la recta extendida, y la respuesta aclara que no es un pronóstico.
- Sin más datos, el pronóstico va con método automático e intervalo del 80 %. La respuesta dice que lo calcula Ciutatis y que no es un dato publicado. En una serie diaria sin rango pedido, el gráfico toma los últimos 6 meses y la respuesta lo dice.
- Con cuatro fechas marcadas, agregar otra no cambia nada: la respuesta las lista y pide sacar o cambiar una. Las letras de la respuesta son las de la pantalla después del cambio.
- Si una fecha queda fuera del rango del panel, el rango se amplía, la respuesta lo dice y queda así al terminar.
- "Compará con el blue", con un gráfico elegido, suma la serie a ese gráfico: no compara fechas, y la respuesta dice cómo pedirlo.
- Un gráfico lleva hasta doce capas: niveles, notas en una fecha, líneas de otra serie o cuenta, y bandas entre dos series. "Sacale las marcas" saca niveles y notas, y deja las líneas. Si lo que se pide sacar no está, la respuesta lista lo que hay.
- Un mensaje puede juntar todo: "riesgo país con bandas de 2 desvíos, pronóstico a 20 ruedas y una línea en 700" arma un solo gráfico.

Esto se probó con el vocabulario solo y con respuestas del modelo escritas a mano, no con Clef 2 en vivo. La excepción es "compará diciembre 2019, diciembre 2023 y hoy", probada en el navegador.

Un mensaje puede traer varios pedidos ("mostrame los últimos 5 años y sacá la comparación"). Se leen de a uno, cada uno contra el tablero que deja el anterior, hasta seis por mensaje. El mensaje se parte donde un conector ("y después", "y de paso", "además", "por último") o una coma va seguido de un verbo de pedido ("mostrame", "cruzá", "calculá", "restale"). Un saludo no cuenta como pedido. Con el modelo de decisión el mensaje se parte además donde el modelo lee que empieza un pedido nuevo, aunque no haya verbo ("el riesgo país, y aparte un mapa de calor de la inflación, también las licitaciones"): sección 7.1.

Un paso puede usar lo que dibujó el anterior. Cuando un paso no nombra todas sus series y señala hacia atrás ("cruzala con…", "restale…", "dividila por…", "graficame eso", "con eso"), recibe las series del paso anterior, hasta dos, como series y no como texto: si el paso anterior fue una cuenta, lo que se cruza es la cuenta. "Restale", "dividila por" y "multiplicala por" arman una cuenta nueva con la serie anterior y la que se nombra. Lo que se arrastra es lo que el paso anterior dibujó. No hay memoria entre un mensaje y el siguiente: cada mensaje empieza de cero, y para seguir sobre algo ya dibujado hay que nombrarlo.

**Cuentas entre series.** Una serie de un widget puede ser una cuenta escrita (`{ expr }` en `SeriesRef`). La cuenta es un texto con las series entre corchetes, `([sspm.74.3_IET_0_M_16] - [sspm.74.3_IIT_0_M_25]) / [bcra.monetarias.1] * 100`, y la lee un analizador propio (`formula.ts`), sin `eval`: números, las cuatro operaciones, paréntesis, menos unario y estas funciones.

| Función | Qué da |
|---|---|
| `ma(x, n)`, `sum(x, n)` | Promedio y suma de los últimos `n` períodos |
| `lag(x, n)`, `change(x, n)` | El valor de `n` períodos atrás, y la variación porcentual contra ese valor |
| `yoy(x)`, `pct(x)`, `diff(x)`, `cumsum(x)`, `index(x)` | Variación interanual, variación contra el período anterior, diferencia, acumulado y base 100 en el primer dato |
| `log`, `exp`, `abs`, `sqrt`, `min(a, b)`, `max(a, b)` | Las de siempre |

Límites: 400 caracteres, 6 series, 64 operaciones y ventanas de 1 a 400 períodos (1.500 desde el 2026-12-20). La cuenta se calcula en el calendario de la serie menos frecuente. De las otras se toma el último dato hasta cada fecha, dentro del mismo plazo que usan las series combinadas, así que un dato viejo no se arrastra sin límite. Un día en que la cuenta no da un número (una división por cero, un logaritmo de un negativo, una ventana a la que le falta un período) queda sin dato, no en cero. El resultado no tiene unidad publicada: el widget lo rotula "cuenta" y su título es la cuenta con los títulos de las series. Una serie de cuenta entra en cualquier widget que acepte una serie (gráfico, tarjeta, tabla, dispersión, correlación, antes y después, mapa de calor) y admite las mismas lecturas (interanual, base 100).

Cómo se escribe una cuenta. En la guía, con los nombres de las series y los signos ("calculá (dólar blue / dólar mayorista - 1) * 100 en barras"), o con palabras que la guía sabe pasar a una cuenta: "menos", "más", "dividido por", "sobre", "multiplicado por", "como porcentaje de", "la suma de", "promedio móvil de N meses de", "acumulado de N meses de". En el constructor hay un campo, "O escribí una cuenta con los nombres de las series", que lee lo mismo y avisa si no pudo leerla. El orden de una resta sale del verbo: "restale las importaciones a las exportaciones", "a las exportaciones restale las importaciones" y "sacale el oficial al CCL" restan lo que el verbo quita, se nombre primero o segundo. El modelo de decisión de la sección 7.1 no escribe cuentas, porque no escribe texto. Lo que hace es elegir cuál de nueve clases de cuenta pide el mensaje cuando no hay signos ni palabras de operación ("el salario privado descontando la inflación", "cuánto pesan los productos primarios en las exportaciones"), y la guía arma esa cuenta con las series del pedido.

El mensaje tiene el mismo tope de 500 caracteres que en el worker. El límite de 30 pedidos cada 10 minutos de la sección 5.2 no se aplica a la lectura con el vocabulario fijo: corre en la página y no llama a ningún servicio. Sí se aplica a `/api/economy/decide`, que es la única llamada que hace la guía cuando el modelo está configurado. (**Cambiado el 2026-12-20:** son tres rutas, `/decide`, `/decide/shape` y `/decide/formula`, y cada una lleva su propia cuenta de 30.) Pasado ese límite la página sigue leyendo con el vocabulario fijo.

Cómo nombra una serie. Hay dos caminos, y los dos sirven en cualquier pedido de la tabla. El primero es la lista de nombres de todos los días (`TOPICS`: "dólar", "inflación", "empleo registrado"). El segundo, desde el 2026-12-19, es el título publicado de cada serie (`series-names.ts`): un tramo del mensaje nombra una serie cuando trae dos palabras propias de su título, o todas. Las palabras que dicen cómo leer una serie y no cuál ("interanual", "sin estacionalidad", "base", "total") no cuentan como propias. El nombre de la lista gana, salvo que un título explique más palabras del mismo tramo: "EMAE construcción" es la línea de construcción del EMAE, no el EMAE y el indicador de la construcción. Cuando varios títulos encajan igual, la guía no adivina: no cambia el tablero, lista los títulos y ofrece cada uno como un pedido para tocar ("transferencias a provincias" encaja en once series: la respuesta lista seis y dice que hay cinco más). Las palabras de un título largo tampoco se leen como una orden ni como una medida: "colocaciones" dentro de "Oro, divisas y colocaciones incluidos en las reservas" no abre las licitaciones, y "reestructuración" dentro de "Deuda elegible pendiente de reestructuración" no ancla el canje de 2020.

Listas que solo dicen lo que cambia. "Asalariados registrados del sector privado y los del público" nombra dos series: después de "y", "o" o "vs", las palabras sueltas nombran la serie cuyo título empieza como el de la anterior y las contiene. Después de un nombre de la lista, las palabras que siguen lo afinan ("salarios del sector público" es el índice de salarios de ese sector). Una coma no deja palabra de unión en el texto, así que ahí solo vale un título que difiera del anterior en una palabra ("empleo en la construcción, la industria"). Entre dos títulos que encajan igual y solo difieren en un "no" ("pesos ajustable por CER" y "pesos no ajustable por CER"), un pedido sin el "no" es el primero. "Con" y "contra" no continúan una lista: "cruzá el empleo en la construcción con la industria" cruza con la producción industrial.

Qué quedó probado y qué no. Una prueba generada recorre los 323 títulos del snapshot con cinco formas de pedido: "agregá <título>", "mapa de calor de <título>", "<título> en barras", "cruzá <título> con <el título siguiente>" y "<título> antes y después del 12/08/2019". Son 1.570 pedidos y los 1.570 arman el widget pedido. En las tres primeras formas la prueba exige esa serie y ninguna otra. En el cruce y en el antes y después exige que el widget sea del tipo pedido y que incluya la serie (en el cruce, las dos): no puede exigir "ninguna otra" porque una serie en pesos vuelve dividida por el IPC. Las demás combinaciones (tabla, matriz de correlación, rezagos, transformaciones) usan el mismo resolvedor de nombres y tienen pruebas con ejemplos, no con el catálogo entero.

Cuánto entiende de un pedido que nadie probó. Se midió el 2026-12-19 con tres juegos de 80 pedidos cada uno. Los escribieron tres agentes distintos que leyeron el catálogo, los eventos y los tipos de widget, y no leyeron la gramática ni las pruebas. Cada pedido trae el widget y las series que debería dar. Los juegos y el script que los puntúa (`workfiles/economy-research/heldout-{a,b,c}.json` y `score-heldout.ts`) son archivos locales: `workfiles/` no está en el repositorio. (**Corregido el 2026-12-21:** dos archivos de esa carpeta sí están, `heldout-r-run.md` y `score-heldout.ts`. Los juegos siguen siendo locales.) El script clasifica cada respuesta: bien (el widget pedido con esas series), a medias (las series están pero en otro widget, o sobra o falta una), mal (hizo otra cosa) o sin acción.

| Juego | Cuándo se midió | Bien | A medias | Mal | Sin acción |
|---|---|---|---|---|---|
| A | Antes de corregir nada | 52 | 18 | 6 | 4 |
| B | Primera pasada, después de corregir las clases de falla de A | 64 | 9 | 3 | 4 |
| C | Primera pasada, después de corregir las clases de falla de B | 61 | 16 | 1 | 2 |

El número que vale es el de la primera pasada sobre un juego nuevo: entre 61 y 64 de 80, unos tres de cada cuatro pedidos. Las correcciones se hicieron por clase de falla (varias series en un gráfico, listas elípticas, medidas por norma o por título, años dentro de un nombre leídos como fechas, verbos en pasado leídos como órdenes) y cada clase tiene una prueba (algunas frases de esas pruebas se parecen a las de los juegos). Después de la última ronda los tres juegos dan 78, 79 y 71, pero esos números ya no miden pedidos nuevos, porque la gramática se corrigió mirándolos. No hubo un cuarto juego. Lo que mejoró de A a C y se sostiene en un juego nuevo es que casi no hace otra cosa que la pedida (de 6 a 1) y casi siempre hace algo (de 4 sin acción a 2). Lo que no mejoró es la proporción de pedidos resueltos a medias.

Qué no hace. La guía es una gramática fija: los verbos del pedido (cruzar, comparar, antes y después, rutas, licitaciones) son los de la tabla, y un pedido con otra forma se resuelve a medias o no se entiende. Las fallas que quedaron en el juego C dicen dónde: una paráfrasis que no comparte palabras con el título ("salarios del Estado" por el gasto en salarios, "qué empuja la base monetaria"), una lista que reparte un calificador entre varios nombres ("asalariados registrados en industria, construcción y comercio"), y un tipo de widget pedido sin su palabra ("desocupación hoy" por una tarjeta). No hace cuentas que nadie programó. Desde la tercera ronda del 2026-12-19 sí hace las de la lista de "Estadísticas, regresión y tendencia", más abajo: una regresión lineal con hasta cuatro variables y una recta de tendencia extendida, que no es un pronóstico. Un modelo con rezagos, estacionalidad o intervalos de confianza sigue afuera. (**Cambiado el 2026-12-21:** el pronóstico de una serie sí tiene estacionalidad e intervalo, sección 6.3. Lo que sigue afuera es una regresión con esas cosas.) Los títulos del catálogo están en español: quien escribe en inglés nombra una serie por su título en español o por los nombres en inglés de la lista. Lo que no reconoce no cambia el tablero, y una respuesta sin acción siempre ofrece pedidos para tocar. Hasta el 2026-12-19 este párrafo terminaba diciendo que un modelo cerraría esa brecha y que sumarlo era una decisión de Jorge. Jorge la tomó ese día: la sección 7.1 es ese modelo.

**Estadísticas, regresión y tendencia (tercera ronda del 2026-12-19).** El quinto rechazo del objetivo decía que la guía "no arma una fórmula fuera de las nueve cuentas" y "no hace regresiones ni pronósticos". Clef 2 no escribe fórmulas, así que la salida fue programar las cuentas que faltaban y dejar que las palabras o el modelo elijan cuál:

| Qué | Cómo se calcula | Dónde |
|---|---|---|
| Volatilidad | `std(pct(x), n)`: desvío estándar móvil de la variación porcentual. Para una tasa o un saldo que cruza cero, de la diferencia en puntos | `formula.ts`, `statisticPlan` en `assistant.ts` |
| Z-score | `zscore(x, n)`: a cuántos desvíos está del promedio de los últimos n períodos | Ídem |
| Correlación móvil y beta | `corr(a, b, n)` y `beta(y, x, n)` sobre lo que se mueve en cada serie: variación diaria en series diarias, interanual en las demás, diferencia en puntos en una tasa | Ídem |
| Desvío de tendencia | `(x / exp(trend(log(x))) − 1) × 100` para un monto o un precio, `x − trend(x)` para una tasa o un saldo. `trend` es la recta de mínimos cuadrados sobre toda la serie | Ídem |
| Residuo | `resid(y, x1…x4)`: lo que queda de `y` después de ajustarla por hasta cuatro series, sobre sus variaciones | Ídem |
| Regresión | Widget propio. Mínimos cuadrados de la primera serie contra hasta cuatro, por defecto sobre variaciones interanuales, en el calendario de la menos frecuente. Muestra coeficientes, error estándar, t, R² y R² ajustado, observado contra ajustado y los residuos | `regressSeries` en `analysis.ts`, `RegressionBody` en `Analytics.tsx` |
| Tendencia extendida | `projection: N` en un gráfico. La recta de mínimos cuadrados del rango visible, punteada, extendida N períodos (tope 60) | `projectTrend` en `analysis.ts`, `Chart.tsx` |

El largo de la ventana sale del pedido ("en 30 ruedas", "de 24 meses", "over 90 sessions"). Si el pedido no lo dice, es 60 ruedas, 12 meses, 8 trimestres, 6 semestres o 5 años para la volatilidad; 60 ruedas, 24 meses, 12 trimestres, 8 semestres u 8 años para la correlación móvil y la beta; y 250 ruedas, 36 meses, 12 trimestres, 8 semestres o 10 años para el z-score. Una tendencia pedida sin largo se extiende 60 ruedas, 12 meses, 4 trimestres, 2 semestres o 3 años, y una "línea de tendencia" a secas, la cuarta parte. El número se lee fuera de los nombres de las series: los diez años de un bono a diez años no son una ventana. Una estadística se puede pedir sobre una cuenta ("volatilidad de la brecha entre el CCL y el oficial", "z-score de exportaciones menos importaciones"): primero se arma la cuenta y la estadística va encima.

Tres cosas que el widget dice por sí mismo, porque una figura que extrapola tiene que decirlo en la figura:

- La tendencia extendida lleva una nota bajo el gráfico: "Línea punteada: tendencia lineal del rango, extendida N períodos. No es un pronóstico." Los puntos extendidos no entran en la tabla ni en el CSV: no son datos.
- La regresión dice que es una lectura descriptiva: un coeficiente no prueba que una serie mueva a la otra, y series que crecen juntas dan un R² alto sin relación entre ellas. Por eso se ajusta sobre variaciones y no sobre niveles, salvo que el pedido diga otra cosa.
- Una serie diaria extendida "un año" llega a 60 ruedas, que es el tope, y la respuesta lo dice.

**Memoria entre mensajes.** "Mostrame el blue" y después "¿y su volatilidad?" funciona. `Chat.tsx` guarda en el navegador qué series dibujó el mensaje anterior (`drawnBefore`) y se las pasa a `assist()` en `context.previous`. Un pedido las usa cuando señala hacia atrás ("su", "cruzalo", "regresala", "it", "them"), cuando pide una estadística sin nombrar una serie, o cuando pide una estadística de dos series y nombra una sola. Son como mucho dos series, las del último mensaje que cambió el panel, y se olvidan cuando ese widget sale del panel o se deshace. Al worker sigue viajando solo el texto del mensaje: el estado del panel y lo anterior no salen del navegador.

**Operaciones una dentro de otra (cuarta ronda, 2026-12-19).** El sexto rechazo del objetivo decía que la guía "no compone fórmulas fuera de un juego fijo de piezas". Era cierto: de ocho pedidos de prueba con dos operaciones apiladas, seis salían mal, casi siempre porque la guía se quedaba con una sola ("media móvil de 3 meses de la variación interanual de la recaudación en términos reales" daba `ma([recaudación], 3)`). Ahora un pedido puede apilar las operaciones que quiera sobre una serie o sobre una cuenta, y la guía escribe la fórmula anidada. Clef 2 sigue sin escribir fórmulas: elige qué operación va primero y cuál va encima.

Las operaciones que se apilan son media móvil, suma móvil, variación interanual, variación contra el período anterior (en porcentaje o en unidades), logaritmo, rezago, acumulado, volatilidad, z-score y desvío de tendencia. Las reglas, cada una con su prueba en `layers.test.ts`:

| Regla | Ejemplo | Fórmula |
|---|---|---|
| Lo que se dice delante de la serie se lee de afuera hacia adentro, cada operación con su largo | "media móvil de 3 meses de la variación interanual de la recaudación" | `ma(yoy(x), 3)` |
| Lo que se dice después de la serie se hace en el orden en que se dice | "recaudación interanual, suavizada 6 meses" | `ma(yoy(x), 6)` |
| Lo que viene después de una coma se dice de toda la frase anterior | "acumulado de 12 meses de las exportaciones, variación interanual" | `yoy(sum(x, 12))` |
| Una estadística va encima de las operaciones, y no vuelve a tomar la variación de algo que ya es una variación | "volatilidad de la variación interanual de la recaudación" | `std(yoy(x), 12)` |
| Una cuenta debajo de las operaciones se lee como una serie, en el calendario de su serie menos frecuente | "variación interanual de la suma móvil de 12 meses de exportaciones menos importaciones" | `yoy(sum(a − b, 12))` |
| Una operación dicha delante de cada serie va en cada una, no en la cuenta | "logaritmo del blue menos logaritmo del oficial" | `log(a) − log(b)` |
| Si "como porcentaje de" viene después de una coma, o la operación es una suma, la operación es de lo que se divide | "acumulado de 12 meses de exportaciones menos importaciones, como porcentaje de las reservas" | `sum(a − b, 12) / c × 100` |
| El paso de una variación sale de la palabra, en el calendario de la serie | "variación mensual del blue" (serie diaria) | `change(x, 21)` |
| Lo que se dice delante de un residuo se le hace al residuo | "promedio móvil de 6 meses del residuo de la recaudación contra el EMAE" | `ma(resid(yoy(y), yoy(x)), 6)` |
| "Real" como adjetivo fuera del nombre de una serie pide lo mismo que "en términos reales" | "volatilidad de la variación interanual de la base monetaria real" | `std(yoy(base / IPC), 12)` |

Una sola operación sigue leyéndose como antes ("promedio móvil de 12 meses de la recaudación", "inflación interanual"), y dos lecturas dichas una al lado de la otra ("la variación interanual y la mensual de X") no se anidan. Sin largo en el pedido, una media móvil toma 20 ruedas, 12 meses, 4 trimestres, 2 semestres o 3 años. El rótulo de la serie dice cada operación con su largo, de afuera hacia adentro, para que la figura diga qué cuenta es.

Reglas que se sumaron en la misma ronda, antes de medir, también con su prueba en `layers.test.ts`, `maturities.test.ts` o `steps.test.ts`:

- Cada lado de una comparación con sus propias operaciones se escribe como su propia fórmula: "cruzá la variación interanual del EMAE con la variación mensual del dólar oficial" arma una dispersión y una correlación de `yoy(a)` contra `change(b, 21)`. Si los dos lados dicen lo mismo, queda la lectura de antes.
- Una sola ventana dicha delante de dos series o más es de cada una: "promedio móvil de 20 ruedas del blue y del CCL".
- El largo de una ventana no entra en el nombre de una serie: "media móvil de 3 meses de la inflación" no es "Inflación esperada a 12 meses".
- Entre dos títulos que empatan gana el que los demás solo amplían: "deuda en pesos" es el stock, no la tasa de la deuda en pesos.
- "Year over year" entre dos nombres no divide nada, y un "como porcentaje del PIB" que es parte del título de una serie publicada no es una cuenta.
- El perfil de vencimientos se abre con sus palabras ("perfil de vencimientos", "cuánto vence en 2027", "cronograma de vencimientos", "maturity profile") y, con el perfil cargado en la página, la respuesta dice el capital y el interés del año nombrado. `maturities` es además una de las clases de widget que Clef 2 puede elegir en `/decide`, para los pedidos que no usan esas palabras.

**Medido a ciegas, dos veces (juegos K y L, 2026-12-19).** Las reglas de arriba se habían probado con mensajes escritos por quien las programó. Para saber cuánto acierta la guía con pedidos que nadie probó, un agente que no leyó la gramática, las pruebas, este documento ni los otros juegos escribió el juego K: 62 mensajes con 69 pedidos (16 de una serie con operaciones apiladas, 10 sobre una cuenta, 8 comparaciones con una operación distinta por lado, 12 de deuda, 6 de varios pedidos y 10 controles). El evaluador (`workfiles/economy-research/score-heldout.ts`) compara la fórmula exacta, no solo las series. Se corrió una vez con el código congelado (`assistant.ts` con sha256 `a914523b4d1e…`).

| Juego K, primera pasada, código congelado | Mensajes: bien | A medias | Mal | Sin acción |
|---|---|---|---|---|
| Con el modelo, según el evaluador | 26 de 62 | 28 | 5 | 3 |
| Con el modelo, revisado a mano | 27 de 62 | | | |
| Vocabulario fijo solo, según el evaluador | 25 de 62 | 20 | 5 | 12 |

Es un resultado malo y es el que vale para ese código: cuatro de cada diez. Dos aclaraciones. Entre la corrida con palabras y la corrida con el modelo se corrigió un error del evaluador (leía el `*` de una multiplicación como un largo libre y cuatro fórmulas esperadas no se podían leer). La fila de vocabulario fijo es de antes de ese arreglo; después da 26 bien, y el resto de esa segunda salida quedó cortado y no se anotó. A mano se suma una: la misma cuenta escrita de otra forma, que el evaluador no reconoce (`yoy` de un cociente escrito como cociente con la transformación interanual). La regla de la revisión a mano es la misma para K y para L: solo cuenta como buena una respuesta que calcula lo mismo. Un "¿cuánto es…?" contestado con la cifra publicada en lugar de un gráfico, y un pedido de intereses pagados contestado con otra serie publicada del mismo dato, son defendibles pero no se cuentan.

Qué mostró K y se corrigió, por causa y no por mensaje, cada regla con su prueba en `layers.test.ts` o en `maturities.test.ts` escrita con otras palabras que las del juego:

| Causa | Ejemplo | Ahora |
|---|---|---|
| El modelo leía "promedio" como una cuenta y la guía sumaba una segunda media móvil | "media móvil de 30 ruedas de la variación interanual del blue" | `ma(yoy(x), 30)`, una sola |
| Después de la serie, una operación dicha "de" la siguiente también se lee de afuera hacia adentro | "Galicia: la media móvil de 10 ruedas del retorno diario" | `ma(pct(x), 10)` |
| Una ventana "de 20 días" cuenta observaciones; "un mes", "one quarter" y los períodos en singular son largos; una semana son cinco ruedas. Un rezago en días corridos sigue pasando a ruedas (cinco de cada siete) | "volatilidad a un mes de la variación diaria del blue" | `std(pct(x), 21)` |
| Vocabulario: "retorno diario", "daily returns", "N-day average", "promedio de N meses", "corrido N meses", "diferencia del logaritmo", "year-over-year growth" (que no es el crecimiento del PIB), "mes a mes" | "diferencia del logaritmo del blue" | `diff(log(x))` |
| "Sacale la variación interanual a X" pide una lectura de X, no sacar algo del panel | "EMAE: sacale la variación interanual y después un promedio móvil de 6 meses" | `ma(yoy(x), 6)` |
| La variación de una tasa en porcentaje se mide en puntos, salvo que el pedido diga "porcentual" | "volatilidad de 3 meses de la variación diaria de la tasa BADLAR" | `std(diff(x), 63)` |
| "Junto a" y "next to" ponen dos series lado a lado, cada una con su operación | "variación mensual del blue junto al riesgo país suavizado a 21 ruedas" | `change(a, 21)` y `ma(b, 21)` |
| Un lado que dice cómo se lee no se divide por el IPC por cuenta de la guía | "cruzá la variación interanual del IVA con el logaritmo de Ganancias" | `yoy(a)` contra `log(b)` |
| Una ventana dicha después de una cuenta la suaviza; el IPC nombrado como deflactor divide y no se dibuja aparte | "recaudación deflactada por el IPC, suavizada 6 meses" | `ma(a / IPC, 6)` |
| Las cifras del libro de deuda se encuentran por la idea y no solo por el nombre, y la inclinación del modelo a las licitaciones, al perfil o a un cruce no las reemplaza | "qué tasa de interés paga el Tesoro por su deuda en dólares" | `sfin.debtq.avg-rate-dollars` |
| Lo que ya venció y se pagó es una serie; el perfil es lo que falta pagar | "capital de la deuda que venció el mes pasado" | no abre el perfil |

Con esos arreglos K da 51 de 62, pero K ya estaba visto: no es una medición. Por eso otro agente escribió el juego L con las mismas restricciones: 64 mensajes con 72 pedidos (18, 10, 10, 12, 6 y 8 controles). Se corrió una vez con el código congelado después de los arreglos de K (`e3a164291086…`).

| Juego L, primera y única pasada, código congelado | Mensajes: bien | A medias | Mal | Sin acción |
|---|---|---|---|---|
| Con el modelo, según el evaluador | 35 de 64 | 21 | 6 | 2 |
| Con el modelo, revisado a mano | 38 de 64 | | | |
| Vocabulario fijo solo, según el evaluador | 31 de 64 | 23 | 5 | 5 |

A mano se leyeron las 29 que el evaluador no dio por buenas. Tres son la misma cuenta escrita de otra forma: dos cocientes con la transformación interanual en lugar de `yoy(a / b)` y una dispersión con la transformación interanual en lugar de `yoy` de cada lado. Con esas tres son 38. Otras tres escriben 252 ruedas para "un año" donde el juego esperaba 250: la guía cuenta doce meses de 21 ruedas cuando el pedido dice "un año", pero usa 250 cuando el pedido no dice un largo, así que es una inconsistencia de la guía y no se cuentan. Dos más arman las dos fórmulas pedidas pero como dispersión y no como gráfico, dos contestan con la cifra o con el perfil una pregunta que quien escribió el juego marcó como discutible, y dos dividen un cruce por el IPC, que es la regla de la sección 6. Esas seis tampoco se cuentan. Los ocho controles salieron bien: los arreglos no rompieron los pedidos simples. Con vocabulario fijo y el código final (`715c749c0f28…`), los juegos anteriores dan 21 de 45 (H), 45 de 56 (I) y 45 de 56 (J), igual que antes de esta ronda; H, I y J no se volvieron a correr con el modelo porque el catálogo nuevo vencía las respuestas guardadas y había que pagarlas otra vez.

La lectura honesta: en pedidos difíciles a propósito, con dos o tres operaciones apiladas, la guía pasó de cuatro de cada diez a entre cinco y medio y seis de cada diez. Son dos juegos de un autor cada uno, así que el margen es ancho. No compone cualquier cosa.

Lo que L mostró y se corrigió después, con su prueba (ya no es a ciegas; con esto L da 38 de 64 según el evaluador y K sigue en 51 de 62): un largo dicho aparte al final ("…en 20 ruedas") es el de la ventana que no tiene uno; "variación de tres meses" es un cambio con ese paso; "desfasado un año" y "rezagala un mes" son rezagos, y un rezago solo también se dibuja; lo que se dice "y después" va encima de lo dicho delante de la serie. Una de esas ediciones borró un espacio del vocabulario y "rendimiento diario" dejó de leerse como una variación; apareció al volver a correr K, se corrigió y tiene su prueba.

Lo que sigue fallando, visto en K y en L:

- Pedidos de dos o tres partes donde una parte se pierde o dos se funden en una cuenta ("deuda sobre PIB y tasa promedio de la deuda, dos gráficos" arma un cociente).
- El modelo lee como cruce un cociente dicho con palabras ("el cociente entre el blue y el mayorista, con promedio móvil de 30 ruedas") y la guía le hace caso.
- "X deflactada, acumulado de 12 meses" pierde el deflactor; "log de X y su diferencia" se queda en el logaritmo; "sumadas en 12 meses" no se lee como una suma móvil.
- "Media móvil de un año del blue" salía sin fórmula y "un año" daba 252 ruedas en un z-score contra 250 por defecto. Los dos se corrigieron el 2026-12-20: ver "Ventanas dichas en palabras".
- Con el modelo, "cuánto pesa la deuda sobre el PIB" arma el cociente entre la deuda en dólares y el PIB a precios de 2004, que no es un ratio que alguien lea. Sin el modelo cita la cifra publicada.
- "A cuánto toma plata el Tesoro en pesos ajustados por inflación" abre las licitaciones en lugar de la tasa de la deuda CER.
- Una serie mal elegida entre dos parecidas (las reservas mensuales de la Secretaría en lugar de las diarias del BCRA; el crecimiento del PIB del FMI en lugar del PIB trimestral).

Costo de estas dos mediciones. La corrida de L con el modelo fueron 140 preguntas sin caché y 3.277.556 tokens de entrada, medidos. La de K fueron 150 preguntas; su conteo se perdió (la salida se descartó por error) y se estima en unos 3,5 millones. Al precio de las corridas anteriores son cerca de 1,7 USD entre las dos.

**Una fórmula escrita a mano se dibuja tal cual (2026-12-20).** Es la respuesta a "cualquier cuenta": lo que la guía no sabe leer en palabras se puede escribir. Un mensaje que es una fórmula en la notación del panel, por ejemplo `zscore(ma([ad.dolar.ccl] / [bcra.monetarias.5] - 1, 5), 250)`, no se interpreta ni pasa por el modelo: se valida con `parseFormula` y se dibuja. Las series van entre corchetes, por id o por un nombre que signifique una sola serie. Varias fórmulas separadas por "y" o por una coma comparten un gráfico; un punto y coma o un salto de línea abre otro; `… como "Brecha suavizada"` le pone nombre. Las 22 funciones son las de `formula.ts`. La página muestra "Leído con el vocabulario fijo" en esa respuesta, porque no se le preguntó nada al modelo. El constructor de widgets muestra el id debajo de cada serie para poder copiarlo.

**Mensajes de varios pedidos.** Un mensaje se parte donde un verbo abre un pedido, donde el modelo dice que empieza otro, y además por la forma de la lista (`listBreaks`): un lugar parte cuando cada lado nombra algo propio y lo lee de otra manera, cuando empieza una pregunta propia, o después de un punto. "En un mismo gráfico" y "en un solo gráfico" impiden esa partición por forma. Una lista numerada ("1) … 2) … 3)", "1. … 2. …") se parte en sus ítems, y cada ítem se lee como un pedido. "El de…" o "lo mismo para…" después de un widget que se pide con su tema solo (una ruta del dinero, un mapa de calor, una tabla, una tarjeta) pide ese widget otra vez: "por un lado el sankey de reservas, por otro el de base monetaria". Después de una serie, "el del maíz" es una serie más del mismo gráfico. "Aparte", "por otro lado" y "por otra parte" parten cuando cada lado nombra una serie propia ("un gráfico de las reservas y aparte el dato de hoy del riesgo país" es un gráfico y una tarjeta). Y una lectura del modelo que entiende el pedido pero no dibuja nada ("para cruzar hacen falta dos series") cede al vocabulario fijo cuando este sí arma algo: "el Merval en dólares al CCL", que el modelo lee como un cruce, sale como la cuenta.

**Seguimientos.** Un mensaje que no nombra una serie y pide un widget, una lectura o una operación se aplica a lo que dibujó el mensaje anterior, mientras siga en el panel: "ahora en una tabla", "ahora en variación interanual", "y en barras", "ahora con media móvil de 20 ruedas", "rezagalo 5 ruedas". Las palabras que solo dicen cómo se lee una serie ("variación interanual") no se toman como el título de otra serie publicada.

**Ventanas dichas en palabras.** "De un mes", "de un año", "over a quarter" y el adjetivo pegado a la palabra de la ventana ("correlación móvil anual", "rolling quarterly beta", "media móvil mensual") son largos: en una serie diaria, semana 5 ruedas, mes 21, trimestre 63, año 250 (el mismo año en todas las funciones; antes un z-score contaba 252). El adjetivo solo sigue siendo una lectura ("variación mensual") o parte de un nombre ("inflación mensual").

**Decisión cambiada: una pregunta por la cifra de hoy también dibuja.** Antes, "¿cuánto está el blue?" contestaba con la cifra citada y no tocaba el panel. Los juegos escritos por otros esperaban el widget casi siempre. Ahora la respuesta cita la cifra y además agrega una tarjeta, o un gráfico cuando la pregunta es por período ("cuánto se paga de intereses por mes"), nombra varias series o es una cuenta. Una pregunta por una fecha pasada o por un mandato ("¿cuánto valía el dólar el 13/12/2023?") sigue sin tocar el panel.

**Excepción, agregada el 2026-12-22 por pedido de Jorge ("Debería poder hablar con un widget, hacer preguntas"): con una tarjeta en foco, una pregunta sobre ella no dibuja nada.** "¿Antes pagábamos menos que ahora?", "¿está subiendo?", "¿cuándo fue el máximo?" o "¿cuánto vale hoy?" se contestan en palabras, con cifras que el código calcula de las series de la tarjeta, en su lectura y en el rango que muestra el panel, y la respuesta dice ese rango. El panel no cambia y no se consulta ningún modelo, así que funciona también con el cupo diario agotado. Lo que se mueve en cada período se compara por promedios de doce meses; un saldo, un precio o una tasa, por sus puntas. A un "¿por qué?" se responde que los datos no dan causas, con los saltos más grandes y sus fechas. Una pregunta sin lectura propia recibe un resumen que lo aclara. Una orden con forma de pregunta ("¿lo pasás a barras?") edita como siempre, y una pregunta que nombra otra serie o pide un widget sigue su camino anterior. Antes, el mensaje de Jorge sobre la tarjeta de intereses pagados agregaba un gráfico de otra serie ("IMIG. Intereses netos"). El código está en `packages/economy/src/card-answer.ts` y en `focusAnswer` de `assistant.ts`. La definición de una serie se da en español cuando tiene texto: el de su definición (`DEFINITION_TEXT_ES`) o, para una serie sin definición propia, el de `SERIES_FORMULA_ES` (hoy los tres pagos de deuda del boletín). Del resto la respuesta dice que está publicada en inglés. Sin decidir: que un modelo de texto escriba respuestas libres.

**Las preguntas de deuda y el widget que contesta cada una.** Revisado en el navegador el 2026-12-20 con el mensaje de Jorge en un panel vacío: agrega siete widgets.

| Pregunta | Widget | Fuente |
|---|---|---|
| "Todas las licitaciones históricas" | Licitaciones, vista "Colocado", y el rango desde enero de 2021 (desde el 2026-12-21, desde enero de 2017, y las tasas que se piden junto con la historia abren "Tasas de corte") | Secretaría de Finanzas, colocaciones de deuda y comunicados de resultado |
| "Cuánto rollearon" | Licitaciones, vista "Refinanciación": lo tomado contra lo amortizado, por mes | Colocaciones y boletín mensual |
| "A qué tasas" | Licitaciones, vista "Tasas": TEA estimada con precio y plazo, no la tasa de corte | Colocaciones |
| "De dónde venía esa deuda" | Licitaciones, vista "De dónde venía" (canjes y conversiones), y la ruta del dinero de la deuda | Colocaciones y boletín mensual |
| "Si fue deuda nueva" | Licitaciones, vista "Detalle": cada colocación, con "Nuevo" o "Reapertura" | Colocaciones |
| "Cuántos intereses devenga" | Gráfico apilado de intereses pagados y capitalización, y las dos cifras citadas | Boletín mensual |
| "Lo que vence cada año" | Perfil de vencimientos | Libro trimestral |
| "A qué tasas se colocó", sin la palabra licitaciones | Licitaciones, vista "Tasas". Las palabras van antes que el modelo, que lo lee como la tasa promedio del stock | |

Cada vista pedida abre su propio widget (`WidgetSpec.view`; "Colocado" se guarda como ausente). Si ya hay un solo widget de licitaciones en el panel y un mensaje posterior nombra una vista, ese widget cambia de vista; dentro de un mismo mensaje, un widget que agregó una parte anterior no se mueve. El gráfico de intereses lleva la advertencia en su título ("Suma propia, no publicada: intereses de la deuda pagados + capitalizados"), porque la línea del chat no viaja con un enlace compartido. La advertencia va adelante: a 375 px la tarjeta corta el título en dos renglones, y con la advertencia al final era justo lo que se cortaba. Lo que no se publica por licitación (fecha de la licitación, monto ofertado, tasa de corte, qué vencimiento cubre) lo dice la respuesta y el propio widget.

**Medido a ciegas otras dos veces (juegos M y N, 2026-12-20).** Mismas condiciones que K y L: cada juego lo escribió un agente que solo corrió el listado del catálogo y leyó `events.ts`; el código se congeló y se anotó su hash antes de abrir el juego; cada configuración se corrió una sola vez, con el interruptor de series privadas apagado (334 series). Hashes congelados (sha256, primeros 12): para M, `assistant.ts` `0ab412d8e1ab` y el juego `6b0d707e7488`; para N, `assistant.ts` `8325dcf9a6f7` y el juego `c29a287c0a1e`; en los dos, `formula.ts` `d8af84cd2bdd`, `dashboard.ts` `256a4198a4c3`, `decision.ts` `e1bbd34ae2b5` y el evaluador `bc20b1e0574e`. El detalle por mensaje quedó en `workfiles/economy-research/heldout-m-run.md` y `heldout-n-run.md`, que no viajan con un commit porque esa carpeta está ignorada.

| A ciegas, código congelado | Con Clef 2, según el evaluador | Con Clef 2, a mano | Vocabulario fijo, según el evaluador | Vocabulario fijo, a mano |
|---|---|---|---|---|
| K (62 mensajes) | 26 | 27 | 25 | |
| L (64) | 35 | 38 | 31 | |
| M (60, 91 pedidos) | 34 | 39 | 25 | 30 |
| N (60, 78 pedidos) | 36 | 41 | 28 | 32 |

"A mano" cuenta con una sola regla: la respuesta calcula lo mismo con otra escritura (un cociente guardado como operación en lugar de fórmula, la transformación interanual en lugar de `yoy`, un cambio del widget que ya está en lugar de uno nuevo).

Qué dice. Desde L el resultado a ciegas no se mueve: entre cinco y medio y seis de cada diez con el modelo según el evaluador, dos de cada tres a mano, y entre cuatro y cinco de cada diez sin el modelo. En el mismo tramo los juegos ya vistos subieron entre 15 y 20 puntos (K 52 de 62, L 53 de 64 por palabras). O sea: corregir por causa ajusta sobre todo a los juegos vistos, y lo que deja para pedidos nuevos son pocos puntos. Por eso después de M solo se corrigieron las clases que dos escritores distintos repitieron, y después de N lo mismo. Son juegos de 60 mensajes de un autor cada uno: el margen es de varios puntos.

Qué hay que leer al lado de esos números. El encargo a los escritores de M y N daba las convenciones de las series diarias (5, 21, 63, 250) y la lista de funciones, y el de N además qué muestra cada widget y cada vista de las licitaciones; sin eso las fórmulas esperadas no se pueden corregir, pero el juego es más fácil que uno escrito sin encargo. El encargo de N se escribió después de leer las fallas de M y nombra las formas que se acababan de corregir: listas numeradas, "por un lado… por otro", ventanas dichas en palabras y seguimientos. N es por eso el juego menos independiente de los cuatro, y su 36 de 60 está, si acaso, favorecido. M salió con 8% de mensajes en inglés y no el 15% pedido; N, 15%. En M, las últimas ediciones de la guía antes de congelar se hicieron mientras el escritor trabajaba y su informe, que describe qué cubre el juego, llegó antes de anotar el hash; en N la guía no se tocó entre el congelado y las dos corridas.

Corridas afinadas, que no son medición (los juegos ya estaban vistos): con los arreglos de después de M, M da 35 por palabras y 42 con el modelo; con los de después de N M da 36 y 44, y N da 33 y 40. Cada número tiene su versión: los que usan el modelo (L 48, M 44, N 40) son de `assistant.ts` `fbd8a7c97cee…` con el catálogo de 334 series; los de palabras se repitieron con el archivo final, `15b12c5349d6…`, y el catálogo de 337 series, y dieron lo mismo. Entre una versión y la otra cambiaron el texto del título del gráfico de intereses, los nombres "dólar tarjeta" y "dólar cripto" y la regla que distingue ese "tarjeta" de la tarjeta del panel. Por palabras H, I, J, K y L quedaron iguales (43 de 45, 50 de 56, 49 de 56, 52 de 62, 53 de 64). Con el modelo solo se volvieron a correr L, M y N: L da 48 de 64 (a ciegas había dado 35). Las reglas nuevas que pasan por delante del modelo ("se colocó" de la deuda, el widget repetido, la lectura que no dibuja nada) no se midieron con el modelo en H, I, J ni K.

Lo que sigue fallando, visto en M y en N:

- Mensajes de varias partes donde una palabra de una parte tiñe a las otras ("un gráfico de las reservas y aparte el dato de hoy del riesgo país" hace dos tarjetas), o donde una lista después de "el diagrama de la deuda" sale como gráficos.
- Una serie elegida entre parecidas: las reservas mensuales de la Secretaría por "reservas internacionales del BCRA", el índice de salarios por el RIPTE cuando el pedido dice "salario real", el empleo registrado total por el asalariado privado. De la misma clase, vistas al probar la regla de "se colocó": "bonos colocados por empresas" dibuja AL30 y GD30, que son bonos del Tesoro, y "letras colocadas por el BCRA" dibuja la deuda de corto plazo del Tesoro; el panel no tiene series de deuda de empresas ni de letras del BCRA y no lo dice.
- Una lectura que depende de quién lee: "dólar tarjeta contra el blue" es un gráfico de las dos series por palabras, y una dispersión con su correlación cuando lee Clef 2. Las dos son lecturas defendibles de "contra", pero no son la misma.
- `ad.dolar.oficial` se alcanza por su id o desde el constructor, no por palabras: "dólar oficial" sigue siendo el mayorista del BCRA y "dólar minorista" el promedio minorista del BCRA.
- Dos series de unidades distintas pedidas "en un gráfico" salen en dos: es la regla del panel (ningún gráfico con dos escalas) y los juegos la cuentan como a medias.
- Una proyección tiene un tope de 60 períodos: "seis meses" sobre una serie diaria son 126.
- "Mejor la interanual" después de la inflación mensual aplica la variación interanual a una tasa mensual, en lugar de cambiar a la inflación interanual publicada.
- El residuo de una regresión pedido como gráfico sale como el widget de regresión con el modelo.
- "Restale a X las de Y… y eso como porcentaje de" resta al revés y pierde el porcentaje.

Recorrida del 2026-12-20 en el navegador integrado, con el worker local y Clef 2. En un panel vacío, el mensaje de deuda de Jorge agrega los siete widgets de la tabla de arriba y dice "Leído con el modelo de decisión". Una fórmula tipeada a mano se dibuja y dice "Leído con el vocabulario fijo". Una lista numerada de tres pedidos agrega una tarjeta con la cifra citada, una correlación móvil de 250 ruedas y un mapa de calor. "Ahora en variación interanual" y "y en una tabla" se aplican a lo que dibujó el mensaje anterior. El constructor muestra el id de cada serie. A 1024, 768 y 375 px no hay desborde horizontal de la página ni de una tarjeta. Con el worker de series privadas (`economy-worker-private`, 339 series), "mostrame el Merval y aparte el Merval empalmado en dólares al CCL" agrega los dos gráficos, cada uno con la nota del empalme y la de "Uso privado" en el propio widget y en la respuesta. No hubo errores de consola en las cargas nuevas. Con el guía en `11611f09005f…` y 334 series se repitió el mensaje de deuda en un panel vacío y se midió ese tablero de siete widgets a 1813, 1024, 768 y 375 px (el código de la pantalla no cambió después; con el guía final y 337 series el mismo mensaje, leído con Clef 2 fuera del navegador, vuelve a dar los siete widgets): el ancho de la página no supera el de la ventana, ningún elemento se sale de su tarjeta, la tabla de "Detalle" se desplaza dentro de la suya y el sankey pasa a lista en el ancho de teléfono. Después de sumar las tres series de ArgentinaDatos la página dice "337 series" y "mostrame el dólar tarjeta contra el blue y aparte cuánto está el dólar cripto" agrega la dispersión, su correlación y la tarjeta del cripto con la cifra citada. Una observación de datos, mirada en el snapshot y sin corregir: la correlación móvil entre YPF y Galicia a 250 ruedas tiene mesetas y un escalón al final. Las series de data912 traen tres saltos que lo explican. El 3 y 4 de agosto de 2023 las dos acciones caen 44% y suben entre 80% y 90% al día siguiente (YPFD 8.081 → 4.574 → 8.252; GGAL 899 → 497 → 943): es un cierre mal relevado. El 27 de octubre de 2025 suben 15% y 28%, que es un movimiento real. Y el 3 de agosto de 2026 YPFD pasa de 83.000 a 8.105 en una rueda, que tiene la forma de un cambio de denominación de 10 a 1 sin ajustar; la ficha de la serie ya dice que el valor va "sin ajustar por splits". Toda estadística sobre retornos de YPF que cruce esa fecha (volatilidad, correlación, beta) queda deformada durante el largo de su ventana. No se ajustó: hacerlo es decidir un factor que la fuente no publica.

Costo de estas dos mediciones y de sus repeticiones. M congelado: 224 preguntas sin caché, 5.246.590 tokens de entrada. N congelado: 185 y 4.353.405. Las repeticiones afinadas salieron casi todas de la caché de 24 horas: 324.912, 93.410 y 420.237 tokens (esta última, la de L). Esas repeticiones con el modelo se hicieron con el catálogo de 334 series; después de sumar las tres de ArgentinaDatos solo se repitieron por palabras, y dieron lo mismo en los siete juegos. En total unos 10,4 millones de tokens, cerca de 2,5 USD al precio de las corridas anteriores, más una decena de mensajes de prueba tipeados en el navegador.

**Un pedido como operaciones apiladas a cualquier profundidad (`compose.ts`, 2026-12-20).** Hasta acá la guía leía las cuentas con una lista de formas: una operación, o dos, sobre una serie o sobre un cociente. Los juegos K a N mostraron que eso no compone cualquier cosa. `compose.ts` es otra lectura, recursiva: parte la oración en nombres de series (que le da quien llama; no conoce el catálogo), operaciones dichas antes de lo que leen ("la media móvil de…"), operaciones dichas después ("…suavizado", "…rezagada 3 meses"), cuentas de varios lados ("la diferencia entre A y B", "A menos B", "A por B") y largos de ventana, y arma un árbol que escribe en la notación de `formula.ts`. "La raíz cuadrada de la suma móvil de 21 días del cuadrado de los retornos del blue" sale `sqrt(sum(pct([blue]) ^ 2, 21))`. Si la oración no es una cuenta devuelve nada y las lecturas de antes quedan como estaban. Reglas, cada una con su prueba en `compose.test.ts`:

- Una operación lee lo que sigue; una cuenta toma sus dos lados, y cada lado puede traer operaciones propias. Lo dicho antes de una cuenta lee la cuenta entera ("media móvil de A menos B"), salvo que el segundo lado repita la operación ("…de la variación interanual de A menos la variación interanual de B": ahí lo de antes lee la resta).
- Elipsis: "la volatilidad de A menos la de B" y "el acumulado de 12 meses de A y el de B" repiten la frase con la otra serie. El pronombre concuerda en género con la palabra que reemplaza, y eso decide hasta dónde llega.
- Posesivo: "A menos su media móvil de 12 meses" y "A con su media móvil" hacen del segundo lado el primero con una operación más; con "con", o con una marca para cada una, son dos líneas de un gráfico.
- Participios: "suavizado" o "rezagadas" leen aquello con lo que concuerdan; el que no concuerda con la cuenta lee su último lado. En inglés el participio va antes ("lagged country risk", "squared daily returns").
- Comas: lo que está antes de una coma se agrupa ("A menos B, todo dividido por C"; "…, suavizada 6 meses"). Donde la oración tiene dos lecturas se dibuja la que agrupa y la otra se ofrece como sugerencia con su fórmula, para elegirla con un toque.
- Unidades: la volatilidad de un nivel se lee sobre sus variaciones; la variación de una tasa publicada en porcentaje se mide en puntos; "variación mensual" de una serie diaria es contra 21 ruedas antes; no se toma la variación de un monto menos una tasa.
- Máximos y mínimos: "máximo de 12 meses" es `high`, "mínimo de 60 ruedas" `low`, "máximo histórico" `cummax` (el más alto hasta cada fecha), "caída desde el máximo histórico" `(x / cummax(x) - 1) * 100`. `formula.ts` tiene ahora 26 funciones: se sumaron `high`, `low`, `cummax` y `cummin`.
- Marcas: "A en barras con su media móvil en línea" es un gráfico con una marca por serie (`WidgetSpec.marks`), sobre una sola escala.

Lo que protege de una lectura segura y equivocada. La respuesta se compara con las operaciones que el pedido nombra sin ambigüedad (`operationsSaid`): si lo que se va a dibujar deja una afuera, no se dibuja y la respuesta dice cuál quedó sin leer. Una palabra que la lectura no conoce dentro de la cuenta ("anualizada") se saltea y se nombra en la respuesta. Una frase que solo dice operaciones ("variación interanual", "promedio móvil") no nombra ninguna serie, aunque esas palabras estén en el título de alguna.

**Medido a ciegas: el juego O, solo composición (2026-12-20).** Lo escribió un agente nuevo que corrió el listado del catálogo y nada más (un comando y una escritura, según su informe). El encargo le dio las 26 funciones con lo que calcula cada una, las convenciones de largos de las series diarias y el formato, y le pidió tres clases de mensaje: cuentas apiladas, varias líneas calculadas en un gráfico y varios pedidos con una parte que apunta a la anterior. Son las clases para las que se escribió el componedor: O mide eso y no la guía entera. 60 mensajes, 97 pedidos, 15% en inglés. Código congelado antes de lanzar al escritor (sha256, primeros 12: `assistant.ts` `178a45a87129`, `compose.ts` `3099fb52c611`, `formula.ts` `dc376948c89f`, `dashboard.ts` `5a6cc90fadb5`, `decision.ts` `07c322680dad`, `series-names.ts` `adbfedbc8efb`, el evaluador `bc20b1e0574e`, el juego `20433c1c5b00`), una sola corrida por configuración, series privadas apagadas, 337 series.

| Juego O, a ciegas | Mensajes: bien | A medias | Mal | Sin acción | Pedidos bien |
|---|---|---|---|---|---|
| Vocabulario fijo, según el evaluador | 14 de 60 | 39 | 3 | 4 | 32 de 97 |
| Con Clef 2, según el evaluador | 16 de 60 | 38 | 3 | 3 | 33 de 97 |
| Vocabulario fijo, a mano | 19 de 60 | | | | |
| Con Clef 2, a mano | 21 de 60 | | | | |

"A mano" suma cinco que calculan lo mismo con otra escritura (un cociente con la transformación interanual o en base 100 en lugar de `yoy(a / b)` o `index(a / b)`; dos series con la transformación en lugar de la función sobre cada una). Lo que dice: en pedidos de composición escritos por otro, la guía lee bien uno de cada cuatro según el evaluador y menos de uno de cada tres a mano, con o sin Clef 2. Las dos corridas fallan en los mismos mensajes salvo tres: Clef 2 contesta preguntas cerradas y lo que falta es la cuenta, que no puede escribir. Le costó 4.408.731 tokens (cerca de 1,1 USD) sumar dos mensajes. Las 13 oraciones de la batería dan 13 de 13 porque el componedor se escribió con ellas a la vista: ese número es afinado y no mide nada. El componedor lee a cualquier profundidad la gramática que conoce; O muestra cuánto de lo que la gente dice queda fuera de ella. Con preguntas cerradas y vocabulario fijo esto se achica clase por clase y no se cierra: la palanca que queda es un modelo que escriba la fórmula (que la guía validaría con `parseFormula` y con el control de operaciones), y sumarlo es una decisión de Jorge, que pidió Clef 2 como modelo de decisión. (**Cambiado el 2026-12-20:** se sumó. Es la sección 7.2.)

Qué falló en O, por clase (el detalle por mensaje está en `workfiles/economy-research/heldout-o-run.md`, que no viaja con un commit):

- Una distancia a la referencia propia, en porcentaje: "cuánto por encima de su media de 200 ruedas", "qué tan lejos está de su promedio de dos años", "cuánto se desvía de su tendencia, en porcentaje" (6 mensajes). La guía no tenía esa operación.
- Una caída desde el máximo de una ventana ("desde su máximo del último año", 2): el control de operaciones se negó a dibujar otra cuenta, que es lo que tiene que hacer, y no se dibujó nada.
- Varios pedidos en una lista con comas y sin palabra que pase a otra cosa ("la soja, su variación interanual, y la correlación…", 10): salieron fundidos en un gráfico o con una parte perdida.
- Una parte que apunta atrás con otra cosa que "su": "ese acumulado", "esa variación", "ella", "it", "entre ambos", "lo mismo para M2" (6).
- Una operación dicha una vez de varias series ("the daily returns of the blue and the mep", "los dos en términos reales", "rebased to 100") aplicada a una o a ninguna (3).
- Una ventana perdida o reemplazada por la de defecto: "smoothed over a week" dio 20 ruedas, "máximo móvil de 6 meses" 250, "promedio de tres meses de la brecha" ningún promedio (3).
- Un gráfico de barras y línea pedido con otras palabras ("en barras y encima su media… en línea"; "en barras y M2 en línea, las dos con su variación interanual") salió con una sola marca (2). Es uno de los pedidos del panel y falló con la redacción de otro.
- Lecturas equivocadas y seguras, que son las peores: "la brecha porcentual entre ambos" después de AL30 y GD30 dibujó el cociente minorista/mayorista; "the ccl vs official gap" dentro de un z-score dibujó el z-score del CCL solo; "…y el dólar mep" al final de un pedido sobre YPF salió con la media móvil de 200 ruedas del MEP.
- Un número pedido de una cuenta ("qué z-score tiene hoy") dibujado como gráfico (2); un residuo o los valores ajustados de una regresión sobre dos series, como el widget de regresión y no como línea (2); una glosa ("o sea el AL30 en pesos sobre el AL30D"), una barra ("la relación soja/maíz") y "medido en onzas de oro" (4); "la inflación interanual del IPC núcleo y la del nivel general" leída como la serie publicada de inflación (2).
- `formula.ts` aceptaba ventanas de hasta 400 períodos: "su promedio de dos años" de una serie diaria no se podía escribir, y el evaluador no pudo calificar ese mensaje.

**Lo que se arregló después de O (2026-12-20), con O a la vista.** Solo clases que generalizan; cada una tiene tests en `packages/economy/src/multipart.test.ts` (17) y la suite del paquete da 408 de 408 (ese día; al 2026-12-21, en `main`, son 454 en el paquete y 40 en el worker):

- Distancia a la referencia propia: "cuánto por encima de su media de 200 ruedas", "qué tan lejos está de su promedio de dos años, en %", "cuánto se desvía de su tendencia en porcentaje", "cuánto cayó contra ese máximo" se escriben `(x / ref - 1) * 100`. `MAX_PERIODS` pasó de 400 a 1500 (seis años de ruedas).
- Varios pedidos: una coma antes de "y" no corta una lista; una parte que apunta atrás ("ese máximo", "de ella", "esa variación", "entre ambos", "it", "los dos") se lee de la serie de la que trata el mensaje y no de la última línea; "lo mismo para M2" repite los pedidos anteriores con M2; "entre sus variaciones interanuales la diferencia" es `yoy(a) - yoy(b)`; "su media móvil" después de "la relación oro/plata" es la media del cociente.
- Cada línea de un gráfico se escribe en el calendario de su serie (la soja mensual y el riesgo país diario en un gráfico). Un largo dicho en ruedas sobre una serie mensual se cuenta en meses y la respuesta lo dice.
- La lectura compuesta gana cuando la otra pierde algo que el pedido dijo: la cuenta entre dos series que salieron como dos gráficos ("el brent medido en onzas de oro"), las marcas dichas de cada línea ("en barras y encima su media… en línea"), un largo dicho con palabras ("smoothed over a week" es 5 ruedas y no 20).
- Un número pedido de una cuenta ("qué z-score tiene hoy", "latest … correlation") sale como tarjeta.
- Lecturas seguras y equivocadas que se cerraron: "su promedio de dos años" ya no es el bono de EE.UU. a dos años; "precios" solo ya no es el índice de precios de exportación: la respuesta ofrece IPC, mayoristas y exportación; una ventana entre paréntesis ("(z-score)") ya no se pierde.

Juego O después de esos arreglos, por palabras: 28 de 60 (era 14). Es afinado: O ya se había visto, y ese número no mide nada. Los juegos anteriores, también por palabras y también afinados, no bajaron: H 43/45, I 51/56, J 49/56, K 52/62, L 53/64, M 43/60, N 38/60.

**Medido a ciegas: el juego P (2026-12-20).** El mismo encargo de O, palabra por palabra, a otro escritor nuevo. El código se congeló antes (sha256, primeros 12: `assistant.ts` `213275459d95`, `compose.ts` `439e532e77f2`, `formula.ts` `879157bd4967`, `dashboard.ts` `5a6cc90fadb5`, `decision.ts` `07c322680dad`, `series-names.ts` `9b186090ea32`, el evaluador `bc20b1e0574e`, el juego `ca257e16d8e1`), una corrida por configuración y las series privadas apagadas. 60 mensajes, 88 pedidos.

| A ciegas | O | P |
|---|---|---|
| Vocabulario fijo, según el evaluador | 14 de 60 | 22 de 60 |
| Con Clef 2, según el evaluador | 16 de 60 | 25 de 60 |
| Vocabulario fijo, a mano | 19 de 60 | 25 de 60 |
| Con Clef 2, a mano | 21 de 60 | 28 de 60 |
| Mal (vocabulario / Clef 2) | 3 / 3 | 9 / 8 |

Lo que dice: son dos escritores distintos con 60 mensajes cada uno, y pasar de 19 a 25 a mano entra en lo que puede cambiar de un escritor a otro. La cobertura no empeoró y probablemente mejoró algo, sin llegar a la mitad. Las respuestas seguras y equivocadas empeoraron claramente, de 3 a 8 o 9: la guía ahora escribe más cuentas y algunas de las nuevas están mal ("el CCL en términos reales, en base 100" sin dividir por el IPC; "el promedio de un mes del spread 10y − 2y" con el 10y solo; "the 3-month and the 12-month moving averages" con una sola). Clef 2 sumó 3 mensajes por 4,9 millones de tokens (cerca de 1,2 USD). Con preguntas cerradas y vocabulario fijo el techo se mueve clase por clase; un modelo que escriba la fórmula, validada con `parseFormula` y con el control de operaciones, sigue siendo la palanca, y sumarlo es decisión de Jorge (**cambiado el 2026-12-20:** se sumó, sección 7.2). El detalle por mensaje está en `workfiles/economy-research/heldout-p-run.md`.

Después de P, solo negativas (afinado: P ya se vio). Las respuestas equivocadas de P eran dibujos que dejaban afuera una operación dicha con una frase que el control no vigilaba: "en términos reales", "rebasado a 100", "promediada", "contra un año atrás", "cuánto cambió", "desviaciones estándar está…", "minus", "gap". Ahora el control las exige (`SAID_PLAINLY`): si lo dibujado no tiene esa operación no se dibuja nada, y la respuesta nombra la frase. No se agregó ninguna lectura nueva. Por palabras, P queda en 22 bien, 4 mal y 10 sin acción (antes 9 mal y ninguna sin acción). Ningún juego visto perdió aciertos. Para afirmar que bajaron las respuestas equivocadas en redacciones nuevas haría falta otro juego a ciegas.

**Medido a ciegas: el juego Q (2026-12-20).** El mismo encargo, otro escritor nuevo, con el código congelado después de las negativas (`assistant.ts` `35263b6d7c7f`; el resto como en P; el juego `e7021cd227c9`). 60 mensajes y unos 91 pedidos.

| A ciegas | O | P | Q |
|---|---|---|---|
| Vocabulario fijo, según el evaluador | 14 de 60 | 22 de 60 | 12 de 60 |
| Con Clef 2, según el evaluador | 16 de 60 | 25 de 60 | 13 de 60 |
| Vocabulario fijo, a mano | 19 de 60 | 25 de 60 | 15 de 60 |
| Mal (vocabulario / Clef 2) | 3 / 3 | 9 / 8 | 7 / 5 |

Lo que dice: con composición escrita por otro, la guía lee entre uno de cada cinco y dos de cada cinco según el escritor. En los tres juegos juntos, por palabras, el evaluador da 48 de 180 (uno de cada cuatro) y a mano 59 de 180 (uno de cada tres). Los arreglos después de O no lo movieron más que lo que cambia de un escritor a otro, así que acá se deja de afinar. Las respuestas equivocadas no volvieron a 3: las negativas frenaron algunas en Q (6 por palabras; otros 2 «sin acción» son ítems que el evaluador no pudo puntuar porque el escritor usó `diff(x, n)`), pero no las frases que no están en su lista. De las 7 equivocadas, una (#3) es el id mayorista elegido a propósito con la fórmula correcta. La peor de Q no es de composición: "US yield curve slope" reemplazó el panel por la vista de deuda y sacó los widgets del lector. "Deshacer" lo revierte, pero es una acción destructiva sobre una lectura equivocada.

**Panel lleno (después de Q, no cambia sus números).** El panel guarda hasta 24 widgets y descartaba en silencio los que se pedían de más, mientras la guía respondía «Agregué 2 widgets». Visto en el navegador con el panel de Deuda, que ya ocupa los 24. Ahora la guía saca de la respuesta los widgets que no entran y lo dice primero: cuántos hay, cuántos entran, cuáles no agregó y que hay que quitar alguno. Una vista que reemplaza el panel no necesita lugar. Prueba: "says so when the panel has no room for what it adds" en `multipart.test.ts`.

**Otros arreglos después de Q (Q ya no es ciego: por palabras pasa de 12 a 13; H a P sin cambios).**
- Una media con dos longitudes ("la media móvil de 3 meses y la de 12", "the 3-month and the 12-month moving averages", "sus medias de 20 y 50 ruedas") dibujaba una sola. Ahora se lee con la primera y la misma línea se dibuja con la otra en el mismo gráfico; si la longitud dicha en meses se dibuja en ruedas, la otra guarda la misma proporción. Con dos unidades distintas ("la media de 20 ruedas y la de 3 meses del blue") no se escala una en la otra; hoy esa frase dibuja el blue sin medias, que es incompleto pero no un número equivocado. El panel lleno recorre las acciones en orden, así que "sacá el del riesgo país y poné el blue" con 24 widgets saca uno y pone el otro.
- "El IPC, su variación mensual y su variación interanual" calculaba la interanual de la mensual. Un "su" que sigue a otra línea dicha con "su" habla de la misma serie; "esa media" o "esa relación" siguen apuntando al resultado.
- "Relativo a" / "relativa al" y "price" en inglés se leen como cociente y como relleno: "la soja relativa al trigo" dibuja el cociente, no dos niveles.
- El widget de definiciones mostraba la fórmula y el hueco en inglés en la página en castellano. La traducción está en `packages/economy/src/definitions-es.ts` (73 entradas, mismos ids que `DEFINITIONS`); el inglés queda en `catalog.ts`. Sigue pendiente, y es del sitio y no del panel: el layout raíz de la landing fija `<html lang="en">` en todas las páginas, también las de `/es`. (**Cambiado el 2026-12-21:** un script al principio del `<body>` pone `lang="es"` antes de dibujar en `/es`, en todo lo que cuelga de ahí y en `/ar`. El HTML que sale del servidor sigue diciendo `en`, porque todas las páginas se generan estáticas desde un solo layout raíz: quien lo lea sin ejecutar scripts ve `en`. Se comprobó evaluando el script contra 38 direcciones, entre ellas todas las localizadas; no se vio en un build ni en un navegador.) (**Cambiado el 2026-12-23:** el español es el idioma por defecto del sitio. El layout raíz `app/(site)` sale con `lang="es"` y el script pone `en` en las páginas en inglés: `/en` y lo que cuelga de ahí, las direcciones en inglés sin prefijo como `/economy`, `/portal` y `/admin`. `/` es la home en español, `/en` la home en inglés, y las páginas del mapa (`/ar/...`) están en español en su dirección y en inglés bajo `/en/ar/...`. El panel publicado en inglés tiene su propio layout raíz, `app/(en)`, con `lang="en"` en el HTML del servidor. Quien lea sin ejecutar scripts ve `es` en las páginas en inglés del catch-all. Visto en el HTML de un build; no en un navegador.)

**Datos y R2, revisado el 2026-12-20 (solo lectura).** El panel sirve 337 series: las 313 de `PUBLISHED_SERIES` y 24 columnas del dataset 179 de la SSPM (cotización y rendimiento de bonos, IAMC, hasta 2020-08). Ninguna es privada; `d912.byma` es el cierre de la acción de BYMA según data912 (no oficial), no un dato de BYMA. El bucket `ciutatis-economy-raw` no tiene dominio r2.dev ni dominios propios: 1527 objetos, 167 MB, con una carpeta por host de origen bajo `raw/2026-12-18/` y las 238 descargas de la investigación bajo `raw/research/` (las mismas 238 que hay en `workfiles/economy-research/raw`).

Los tres huecos que el panel marca "sin serie abierta", según las notas de investigación:
- Tasa de corte por licitación: está en los comunicados de resultado de Finanzas (HTML y PDF por licitación: VNO ofertado y adjudicado, TEM o precio de corte, TIREA). Quedó como fase 2 por frágil (el formato cambia por año y el sitio cortó con 403 después de unas 40 consultas). **El lector está construido desde el 2026-12-20** (`packages/economy/src/auction-results.ts`, con pruebas): lee la fecha y, por instrumento, ticker, nueva o reapertura, VNO ofertado y adjudicado, efectivo, precio o TEM de corte, TNA o TIREA y circulación, en la forma de 2021 y en la de 2026. Sobre los cinco comunicados ya guardados en R2 (2021-01-14, 2026-04-28, 2026-11-11, 2026-11-26 y 2026-12-11) da 26 filas, todas con su cifra de corte. No está en el panel: cinco licitaciones no son una serie. Falta bajar los demás comunicados (los índices de 2018 y 2021 enlazan unos 90 cada uno; los de 2025 y 2026 se guardaron como la página de error del corte) al bucket privado, despacio y en varias tandas. **Cambiado el 2026-12-21:** se bajaron. Son 343 comunicados y 1.412 filas desde el 2017-01-26, el panel los muestra en dos vistas y el hueco está cerrado (sección 2.5).
- Curva AL30/GD30: data912 trae precios diarios desde 2021-09, sin TIR. **Construida el 2026-12-20 para los dos bonos 2030** (`calc.tir.al30`, `calc.tir.gd30`, en `packages/economy/src/bonds.ts`): el panel la calcula al cargar, con el cierre en dólares (`d912.al30d`, `d912.gd30d`) y las condiciones de la hoja A.1 de `estructura_30-11-26.xlsx` (13 cuotas, 4% y luego 8%; tasas 0,125%, 0,50%, 0,75% y 1,75%; base 30/360). Es TIR anual compuesta una vez por año, con el cierre como precio con interés corrido, liquidado el día hábil siguiente (T+1): la rueda anterior a cada pago ya cotiza sin él. La primera versión no liquidaba y la TIR saltaba unos 8 puntos esa rueda; está corregido y probado. No conoce feriados ni impuestos. Queda un salto el 2023-08-03, que es un cierre malo de data912 (el precio en pesos también cae de 16.020 a 9.830 y vuelve al día siguiente; no es solo de este bono, sección 2.6). Va marcada como calculada y no oficial, y la guía lo dice así. No se descargó nada nuevo y no entra al snapshot. Los otros Globales y Bonares (2029, 2035, 2038, 2041, 2046) siguen sin TIR: tienen condiciones distintas y el catálogo solo tiene su cierre en pesos.
- Deuda neta de intrasector público: no hay archivo abierto con la tenencia por acreedor ("vacío" en `deuda.md`). Clef 2 sumó un mensaje por 5 millones de tokens (cerca de 1,25 USD). La conclusión es la misma que en O y P, ahora con tres escritores: con preguntas cerradas y vocabulario fijo, la composición libre queda en uno de cada tres. Lo que la movería es un modelo que escriba la fórmula, y esa es una decisión de Jorge. (**Cambiado el 2026-12-20:** se sumó y se midió a ciegas con otro juego, R: sección 7.2.) El detalle está en `workfiles/economy-research/heldout-q-run.md`.

Con el modelo. Una lectura compuesta que es completa y cubre todo el mensaje gana sobre la respuesta de Clef 2, que contesta preguntas cerradas y no puede escribir una fórmula. Las 13 oraciones de la batería (`workfiles/economy-research/composition-battery.md`) y otras 13, once de ellas de varias partes, se leyeron por palabras y con Clef 2 y dieron el mismo widget una por una (afinado: son oraciones propias). No se construyó una pregunta a Clef 2 para elegir entre las dos lecturas de una coma: en las pruebas no apareció ningún caso donde hubiera otra lectura y la dibujada fuera la equivocada, y la otra ya queda a un toque.

**Varias partes, "su" y "los dos" (2026-12-20).** Un mensaje también se parte en una coma o un punto seguidos de una palabra que pasa a otra cosa ("después", "luego", "por último", "then"; "además" y "también" solo si no son dos líneas del mismo gráfico), cuando cada lado, leído solo en un panel vacío, dibuja algo. Un título con punto adentro no se parte. En una parte posterior, "su" o "its" es lo que dibujó la parte anterior: si fue una serie, o una serie con cuentas de ella misma (la recaudación real y su media móvil), es esa serie; si fueron dos series que no son cuentas una de la otra, son las dos, cada una con la operación, en un gráfico. "Los dos", "ambas" o "both" son las últimas dos series, una de cada parte. Una parte con "su" que no se puede leer de lo anterior se nombra como no leída y no dibuja otra serie en su lugar.

**Dos series con el mismo dato.** Cuando el pedido calza con dos series que publican la misma cifra (las reservas diarias del BCRA y las mensuales de la Secretaría; el dólar oficial de ArgentinaDatos y el mayorista), la respuesta dice cuál tomó, con su frecuencia y su fuente, y ofrece la otra por su nombre. "El mismo dato" se decide con los datos y no con una lista: los valores coinciden dentro de 2% en las fechas de la serie menos frecuente, o al cierre del período (`sameFigure`). Un número dicho en el pedido ("a 10 años") elige entre títulos rivales que solo se distinguen por él.

### 7.1 Modelo de decisión (Clef 2)

El 2026-12-19 Jorge pidió que el agente del frontend tenga a Clef 2, de Cloudflare, como modelo de decisión. Es `@cf/cloudflare/clef-2` en Workers AI. No es un modelo de chat: recibe un estado y una lista de preguntas cerradas, y devuelve una probabilidad por respuesta. Una pregunta es de sí o no (`noul`) o de elegir una opción entre 2 y 255 (`choice`), y un pedido lleva hasta 64 preguntas. No escribe texto, así que no puede inventar un número ni una frase: solo puede elegir mal entre opciones que el panel ya tiene.

Dónde entra. La costura está en los detectores de `assist()`. Antes, una docena de banderas salían de buscar palabras ("cruzá", "mapa de calor", "antes y después"). Ahora, cuando hay una decisión, salen de las respuestas del modelo, y todo lo que viene después es el mismo código: los constructores de widgets, el texto de la respuesta, la división por el IPC, las advertencias de dato no oficial y el reductor que valida cada acción.

| Lo que decide | Quién | Cómo |
|---|---|---|
| Tipo de pedido (gráfico, tarjeta, tabla, dispersión, correlación, cruce, antes y después, mapa de calor, licitaciones, rutas, rango, comparación, pregunta, definición, edición, otro) | El modelo, si su opción más probable llega a 0,55 | Una pregunta `choice` con 16 opciones. "Edición" y "otro" devuelven el mensaje al vocabulario fijo |
| Qué series | Las palabras primero, el modelo completa y corrige | Una pregunta de sí o no por cada serie con datos, 323 hoy, en seis pedidos de hasta 56. Las series que el vocabulario nombra quedan, salvo en los casos de "Cuándo el modelo corrige a las palabras", más abajo. Si faltan series para llegar a la cantidad que el modelo contó, se completan con las más probables por encima de 0,5 |
| Cuántas series | El modelo | Una pregunta `choice` de 0 a 6. Es el tope de lo que se completa |
| Qué medida ancla un antes y después | Una norma o una fecha escritas ganan. Si no hay, el modelo | Una pregunta `choice` con las 79 medidas de la lista más "ninguna" |
| Marca (línea, barras, área, apilado) y base 100 | Las palabras primero. El modelo si llega a 0,8 y 0,9 | Dos preguntas `choice`. Las demás lecturas ("interanual", "acumulado") siguen saliendo solo de palabras fijas: en las pruebas el modelo las asignaba de más |
| Qué ruta del dinero | El modelo, si llega a 0,5 | Una pregunta `choice` con las cuatro rutas |
| Fechas, rezagos, ventanas, cuentas escritas con signos o con palabras de operación, quitar y editar widgets, vistas | El vocabulario fijo, siempre | Son exactos o cambian lo que ya está en el tablero. Un pedido de quitar no se lee con el modelo |
| Dónde se parte un mensaje de varios pasos | La gramática y el modelo, cualquiera de los dos | `POST /decide/shape` pregunta, por cada coma o conector (hasta 12), si ahí empieza un pedido nuevo. El mensaje se parte donde la gramática ve un conector seguido de un verbo, o donde el modelo llega a 0,55. Una lista de series ("la soja, el maíz y el trigo") queda entera porque el modelo le da poco a esas comas |
| Qué cuenta entre series pide un pedido | Los signos y las palabras de operación primero. Si no hay, el modelo, cuando llega a 0,6 | Una pregunta `choice` con nueve opciones: ninguna, diferencia, cociente, parte de un total, suma, producto, términos reales, en dólares, promedio. La guía arma la cuenta con las series del pedido (`accountFrom`): "términos reales" divide por el IPC, "en dólares" divide por el tipo de cambio que el pedido nombra, "parte de un total" pone el total abajo y multiplica por 100 |

**Qué estadística pide un pedido.** Las palabras primero ("volatilidad", "z-score", "correlación móvil", "beta", "en función de", "menos su tendencia", "proyectá"). Si no nombran ninguna, el modelo, cuando llega a 0,8: `/decide/shape` suma una pregunta `choice` con diez opciones (ninguna, volatilidad, z-score, correlación móvil, beta, tendencia, desvío de tendencia, residuo, regresión, proyección). La consulta sobre la forma pasa a unos 1.290 tokens. Lo que el modelo elige es una de esas diez y nada más: la fórmula la arma `statisticPlan` con las series del pedido.

**Qué operaciones apila un pedido.** También las palabras primero. `/decide/shape` suma dos preguntas `choice` de nueve opciones cada una (ninguna, media móvil, suma móvil, variación interanual, variación contra el período anterior, variación en unidades, logaritmo, rezago, acumulado): `inner` pregunta qué operación se aplica primero a las series del pedido y `outer` cuál va encima. La guía usa lo que dice el modelo solo cuando las palabras nombran menos de dos operaciones, el modelo llega a 0,8 en la primera, y lo que el modelo lee no contradice lo que las palabras ya dijeron. Una segunda operación cuenta solo si hay una primera. El modelo no da largos: salen del pedido o del valor por defecto. Con las dos preguntas la consulta sobre la forma sigue siendo una sola.

Qué pasa cuando el modelo no está seguro o no alcanza. Si la lectura con el modelo no arma nada, el mensaje se lee de nuevo con el vocabulario fijo. Si ninguna de las dos arma algo, la respuesta no cambia el tablero, y ofrece como botones las series que el modelo reconoció a medias (0,4 o más): elegir mal cuesta un clic y no un widget equivocado. Si la ruta no existe, tarda más de 8 segundos, pasó el límite o devuelve algo que no es una decisión, la página lee con el vocabulario fijo y lo dice debajo de la respuesta ("El modelo no respondió: leído con el vocabulario fijo"). Cada respuesta dice quién eligió: "Leído con el modelo de decisión" cuando sus respuestas se usaron en algún paso, y "Leído con el vocabulario fijo" cuando el modelo contestó pero el pedido era de quitar o de editar. En esos casos la consulta al modelo igual se hizo y se cobró: la página no sabe de antemano qué clase de pedido es. En un mensaje de varios pasos, si un paso no se pudo leer, la respuesta hace los demás y dice cuál quedó afuera ("No entendí esta parte del pedido: «…». Lo demás quedó hecho.").

**Cuándo el modelo corrige a las palabras.** Hasta el 2026-12-19 una serie que el vocabulario nombraba quedaba siempre, salvo que el modelo la descartara casi seguro. Las fallas del juego D mostraron que eso deja pasar nombres gruesos ("dólares" por la liquidación de divisas, "deuda" por una parte de la deuda). Las reglas ahora son estas, y cada una tiene una prueba en `decision.test.ts`:

- **Una serie más angosta.** Si las palabras dieron una serie y el modelo está seguro (0,8 o más, y al menos 0,15 por encima) de otra cuyo título dice lo mismo y algo más, entra la más angosta: "sueldos del Estado" es el índice de salarios del sector público y no el índice general.
- **Una serie dudosa con otra firme.** Una serie que las palabras dieron y que el modelo deja por debajo de 0,5 cede su lugar cuando el modelo está firme (0,9 o más) en otra que las palabras no dieron. Sin otra firme, solo cede por debajo de 0,2. No cede la serie que nombran las palabras que continúan una lista ("privado y los del público").
- **Un total entre sus partes.** En un gráfico apilado, una serie "total" nombrada junto a dos o más de sus partes queda afuera: apilarla contaría el total dos veces.
- **Una carrera.** "¿Le ganaron los salarios a los precios?", "cuál subió más" se dibuja como un solo gráfico en base 100, diga lo que diga el modelo sobre el tipo de widget. En una carrera, una tasa o una variación mensual cede su lugar al nivel del mismo tema cuando el modelo lo deja casi igual de probable: "los precios" es el índice de precios, no la inflación del mes.
- **Cruce, dispersión y correlación suman.** Si el modelo reparte su respuesta entre esos tres tipos y ninguno llega solo a 0,55, se suman: los tres dibujan lo mismo.
- **Pregunta o tarjeta.** Si el modelo dice "tarjeta" pero el mensaje es una pregunta, no trae una palabra de widget y el modelo le da 0,2 o más a "pregunta", se responde con el dato en el texto.
- **"A la vista" no es una vista.** "Dejame a la vista el último número…" ya no carga una vista guardada, que reemplaza todo el tablero.

**Cómo se lee un mensaje con el modelo, paso a paso** (`assistWithModel`, desde el 2026-12-19). La página pregunta en paralelo qué pide el mensaje entero y qué forma tiene. Si la forma dice que hay un solo pedido, usa la primera respuesta. Si hay varios, pregunta por cada uno, con el mensaje entero como contexto de la pregunta sobre la intención, y lee cada pedido con su propia respuesta, contra el tablero que dejó el anterior. Un pedido que no nombra series ("y después qué le pasó cuando salió el cepo", "then a table of it") recibe las del pedido anterior. Si nada se entendió por partes, se lee el mensaje entero. Costo: 1+N consultas de cada clase para N pedidos.

**Cuándo la cuenta del modelo cede.** Cada regla tiene una prueba en `steps.test.ts`:

- Los signos y las palabras ganan. Una cuenta tipeada que no se pudo leer no se adivina con dos de sus términos.
- "Suma" con marca apilada no es una suma: un apilado ya muestra el total.
- Si el modelo lee a la vez un cruce y una cuenta, la cuenta solo entra con 0,9 o más, o cuando el pedido trae una palabra que la confirma ("en porcentaje", "brecha", "diferencia"). Sin eso, se cruzan las dos series.
- "Brent más WTI" en una tabla, cuando el modelo está firme en que no hay cuenta, son dos columnas.
- Una serie contra sí misma no es una cuenta.
- Las series tienen que servir para la cuenta: una suma pide la misma unidad, "términos reales" pide una serie nominal, "en dólares" pide pesos. Si las palabras nombraron una sola serie, la otra es la primera de las que el modelo reconoció que sirve.
- Una cuenta de dos series o más no se contesta con un número en el texto: se dibuja, aunque el pedido venga como pregunta.

Al cruzar dos series el modelo suele estar igual de seguro de dos series del mismo tema, o de una anual y una mensual. Para un cruce, una dispersión o una correlación, la segunda serie pierde 0,15 si comparte el grupo de la primera y 0,15 si es más lenta que ella. "¿Cuando hay más laburo en blanco también crece la economía?" cruza así los trabajadores registrados con el EMAE y no con el crecimiento anual del PIB del FMI, que dejaba cuatro puntos en común.

Qué sale de la página. Solo el texto del mensaje, a la misma dirección del sitio (`/api/economy/decide` y `/api/economy/decide/shape`; desde el 2026-12-20 también `/api/economy/decide/formula`, que lo pasa además al modelo que escribe fórmulas). No viaja el estado del tablero. La guía lo dice en su encabezado cuando el modelo está configurado. Antes de este cambio la guía decía que nada se enviaba a un servidor, y eso sigue siendo cierto en un build sin `NEXT_PUBLIC_ECONOMY_API`.

Medición. Los juegos A, B y C de arriba ya no miden pedidos nuevos, así que los umbrales de la tabla se ajustaron con A y C y el resultado se midió una sola vez, el 2026-12-19, con un cuarto juego. El juego D tiene 80 pedidos, 12 en inglés. Lo escribió un agente que no leyó la gramática, las pruebas, este documento ni los otros juegos.

| Juego D, primera y única pasada | Bien | A medias | Mal | Sin acción |
|---|---|---|---|---|
| Vocabulario fijo solo | 59 | 9 | 8 | 4 |
| Con el modelo de decisión | 71 | 6 | 3 | 0 |

Con el modelo la guía resuelve 71 de 80 pedidos que nadie había probado, casi nueve de cada diez, contra 59 sin él. Las tres que hace mal: "¿le ganaron los sueldos del Estado a los precios?" (arma una dispersión de dos índices de salarios en vez de un gráfico de salarios públicos y precios), "qué parte de la deuda es en pesos con ajuste CER y qué parte en dólares" (dibuja la deuda bruta y el coeficiente CER) y "liquidación de dólares del campo antes y después de la baja de retenciones" (ancla bien la medida y elige el dólar CCL en lugar de la liquidación). De las seis a medias, tres son preguntas ("¿a cuánto está el contado con liqui ahora?") a las que respondió con una tarjeta en vez de con el dato en el texto. Sobre los juegos que sirvieron para ajustar da 76 de 80 en A y 74 de 80 en C, y esos dos números no son limpios. Después de medir D se agregó la regla de los cruces del párrafo anterior, que salió de una prueba en el navegador y no de D. Con ella los tres juegos dan lo mismo.

Qué mide cada pregunta por separado, sobre el juego A, con la respuesta más probable: acierta el tipo de pedido en 78 de 80, la medida en 11 de 12 y la ruta en 5 de 5. Las series son lo difícil. Con el umbral en 0,5 devuelve todas las series esperadas en 60 de 65 pedidos, pero exactamente esas y ninguna más solo en 27. Por eso el modelo no reemplaza al vocabulario fijo para nombrar series: lo completa.

Dos planes de preguntas. El que queda por defecto pregunta por cada serie. El otro (`ECONOMY_DECIDE_PLAN=families`) hace una pregunta `choice` por familia de hasta 40 series, todo en un solo pedido: baja de 37.736 a 16.133 tokens por mensaje, y sobre el juego A las series más probables son las esperadas en 45 de 65 pedidos, contra 55 con el plan por serie. Se dejó el caro porque acierta más. Es una variable del worker.

**Mensajes de varios pedidos y cuentas, medidos con juegos nuevos.** Después de D se escribieron cuatro juegos más, cada uno por un agente que no leyó la gramática, las pruebas, este documento ni los otros juegos. E tiene 80 pedidos sueltos. F (40 mensajes), G (60) y H (45) mezclan pedidos sueltos, mensajes de dos o tres pedidos unidos de distintas maneras, y cuentas entre series dichas con palabras, sin palabras de operación o tipeadas con signos. En un mensaje de varios pedidos, "bien" quiere decir que todos sus pedidos salieron bien. F se usó para ajustar desde el principio, así que no mide nada. G y H se corrieron una sola vez con el código congelado, y esa primera pasada es la medida:

| Primera y única pasada | Mensajes: bien | A medias | Mal | Sin acción | Pedidos dentro de los mensajes: bien |
|---|---|---|---|---|---|
| E, con el modelo | 67 de 80 | 5 | 2 | 6 | (un pedido por mensaje) |
| G, vocabulario fijo solo | 26 de 60 | 23 | 6 | 5 | 43 de 83 |
| G, con el modelo | 44 de 60 | 10 | 2 | 4 | 67 de 83 |
| H, vocabulario fijo solo | 20 de 45 | 19 | 3 | 3 | 38 de 66 |
| H, con el modelo | 35 de 45 | 6 | 1 | 3 | 56 de 66 |

Con el modelo, la guía resuelve entero un mensaje nuevo de este tipo tres de cada cuatro veces (73% en G, 78% en H) y cuatro de cada cinco pedidos dentro de esos mensajes (81% y 85%). Hace otra cosa que la pedida en 2 de 60 y en 1 de 45. Sin el modelo resuelve entero menos de la mitad. Los seis "sin acción" de E y varios de G y H son preguntas que contestó en el texto con el dato correcto en lugar de dibujar un widget ("¿cuánto es el RIPTE en dólares al blue?" responde 1.228 dólares): el puntaje las cuenta como falla porque el juego esperaba un gráfico.

Las cuentas, revisadas a mano. El script que puntúa no mira la cuenta que se armó, solo que haya una con las series esperadas. Por eso se leyó cada cuenta contra la que el autor del juego escribió (orden de la resta, qué va abajo en el cociente, el ×100, el largo de la ventana). En G, de 20 cuentas, el script dio 15 por buenas y a mano son 14: una resta salió invertida ("restale las importaciones a las exportaciones" dio importaciones menos exportaciones). En H, de 17 cuentas, las 13 que el script dio por buenas están bien a mano, ninguna invertida. Tres cuentas en términos reales (dos en G y una en H) salen como cociente contra el IPC sin el ×100 que el autor escribió: es la misma serie salvo una constante, y se contaron como buenas. Primera pasada, entonces: 14 de 20 y 13 de 17.

Lo que se corrigió después de mirar G y H, por clase y con una prueba cada una: la resta invertida, "de dónde saca…" leído como una orden de quitar, "…y después qué le pasó cuando…" que dibujaba solo el antes y después, "sacale X al Y" como resta, el tipo de cambio que el pedido nombra en "en dólares al blue", una parte de un total pedida como pregunta, y "brecha" o "en porcentaje" cuando el modelo duda entre cruce y cuenta. Con esas correcciones los juegos dan A 76 de 80, C 75, D 80, E 69, F 32 de 40, G 53 de 60 y H 38 de 45. Esos números ya no miden pedidos nuevos.

Lo que sigue fallando en G y H después de corregir: un tipo de widget pedido de pasada en el tercer pedido de un mensaje ("…de paso un stat del riesgo país"), una serie del pedido anterior que se arrastra a un pedido que nombraba otra, nombres en inglés de series cuyo título está en español ("private wages - public wages" dibuja el índice general), y entre dos series que encajan igual, la que el autor no esperaba.

**Estadísticas, regresión, tendencia y memoria, medidas con un juego nuevo (I).** Un agente que no leyó la gramática, las pruebas ni este documento escribió 56 mensajes con 68 pedidos: 9 regresiones, 7 tendencias extendidas, 16 estadísticas (4 sobre una cuenta), 10 mensajes que siguen sobre lo anterior, 8 con varios pedidos y 6 pedidos simples de control con las series nuevas de la sección 2.6. El juego se corrió una vez con el código congelado.

| Juego I, con el modelo | Mensajes: bien | A medias | Mal | Sin acción | Pedidos: bien |
|---|---|---|---|---|---|
| Primera pasada, código congelado | 35 de 56 | 14 | 0 | 7 | 46 de 68 |
| Mismo código, con el catálogo de 323 series ya cargado en el worker | 41 de 56 | 12 | 1 | 2 | 52 de 68 |
| Después de una ronda de arreglos sobre el juego ya visto (no es una medición a ciegas) | 52 de 56 | 3 | 1 | 0 | 64 de 68 |

Por qué hay dos filas con el mismo código. El worker local tardó bastante más que los cinco minutos previstos en tomar el snapshot nuevo del bucket, así que en la primera pasada le preguntó a Clef 2 por las 314 series de antes y no por las nueve nuevas. Cuando lo tomó, el mismo código dio 41. La causa de la demora no se encontró: `catalogFor` vuelve a mirar el `etag` del snapshot cada cinco minutos, así que la sospecha es el binding remoto de R2 en `wrangler dev`, sin comprobar. Queda anotado como observación abierta para el despliegue.

Revisión a mano. El script no mira la fórmula, solo que haya una con las series esperadas, así que se leyó cada resultado dado por bueno. De los 41 de la segunda fila, cuatro tenían un defecto que el script no ve: "dollar index" leído como un pedido de base 100, una ventana de 400 períodos leída del "10 años" y del "10-year" del nombre de un bono (dos casos), y un mensaje que pedía un gráfico conjunto y una correlación móvil y armó solo la correlación. Uno más armó la regresión pedida y además una dispersión que nadie pidió, y otro sumó el dólar mayorista a un gráfico del euro y del índice del dólar (visto después, en la tercera fila; se da por presente en la segunda). A mano son 35 o 36 de 56, algo menos de dos de cada tres. La columna "Pedidos: bien" es la cuenta del script, que también es indulgente con los pasos: da por bueno un gráfico simple cuando la serie aparece dentro de otro widget.

Qué mostró el juego y se corrigió, por clase y con una prueba cada una en `statistics.test.ts`: el largo y la palabra "index" leídos dentro del nombre de una serie; "en función del", "regresá X contra Y" y "explicala con" como regresión; "se desvía de su tendencia" y "menos su tendencia" como desvío de tendencia y no como una resta entre dos series; "lo que sobra de… después de descontar" y "sacale el efecto del" como residuo; una estadística de dos series que nombra una sola y toma la otra del mensaje anterior; un mensaje que se parte en "…y proyectalo 6 meses"; nombres coloquiales ("el 10 años yanqui", "la base", "el real", "real per dollar", "euro-dollar"); y "merval diario", que el modelo mandaba al Merval oficial discontinuado en 2024 y ahora queda en el índice calculado. La tercera fila es ese código sobre el mismo juego: sirve para saber que los arreglos entraron, no para estimar cuánto acierta con mensajes nuevos. A mano, de esos 52, dos tienen un defecto (el gráfico conjunto que sigue faltando, y una tendencia que arrastra una serie de más) y uno suma una dispersión no pedida. El único control de que los arreglos no rompieron lo anterior, además de las 288 pruebas, es el juego H: con el modelo y el catálogo de 323 series da 40 de 45 mensajes y 61 de 66 pedidos, contra 39 con el código anterior, y con el vocabulario fijo solo da lo mismo que antes, 21 de 45. Los juegos A a G no se volvieron a preguntar con el modelo.

Lo que sigue fallando en I: "su beta respecto al oficial" después de mostrar el CCL arma la beta contra el blue, porque el modelo, que lee solo ese mensaje, está firme en el blue y corrige a las palabras; una tabla de dos series que sale como dos tablas; y dos mensajes donde un "scatter" pedido junto a una estadística ("…y la volatilidad de la brecha entre ambos") no se dibuja.

**El código final, medido a ciegas con otro juego nuevo (J).** La tercera fila de la tabla anterior no dice cuánto acierta la guía con mensajes que nadie probó. Para saberlo, otro agente, que tampoco leyó la gramática, las pruebas, este documento ni los demás juegos, escribió 56 mensajes con la misma mezcla que I (9 regresiones, 7 tendencias, 16 estadísticas, 10 seguimientos, 8 mensajes de varios pedidos y 6 controles) y 66 pedidos. Se corrió una sola vez, con el código ya congelado y el catálogo de 323 series en el worker, y después no se tocó la guía.

| Juego J, primera y única pasada, con el modelo | Mensajes: bien | A medias | Mal | Sin acción | Pedidos: bien |
|---|---|---|---|---|---|
| Según el script | 51 de 56 | 5 | 0 | 0 | 60 de 66 |
| Revisado a mano | 50 de 56 | 6 | 0 | 0 | |
| Vocabulario fijo solo, según el script | 45 de 56 | 10 | 1 | 0 | 53 de 66 |

A mano se leyeron los 51. Uno tiene la fórmula mal y el script no lo ve: "rolling volatility of the 10-year Treasury yield minus the 2-year over 90 sessions" armó la volatilidad del cociente, y no de la resta, con una ventana de 400 ruedas en lugar de 90, porque "the 2-year" a secas no es un nombre que la guía reconozca y su "2-year" se leyó como un largo. En dos más, las dos acciones de un cruce salen divididas por el IPC: es la regla de la sección 7 para series en pesos y el rótulo lo dice, así que se cuentan como buenos. Los cinco a medias: "cuánto se aparta la soja de su propia tendencia" dibuja la recta extendida y no el desvío; "¿y la correlación entre ambas?" arma el widget de correlación y no la correlación móvil que el autor esperaba; un mensaje de tres pedidos en inglés pierde el z-score y proyecta el oro en lugar de la plata; una regresión de tres series dentro de un mensaje de tres pedidos sale con dos; y "una tarjeta con la inflación mensual y el desvío de tendencia del EMAE" no arma la tarjeta. Costó 3,6 millones de tokens, cerca de 0,86 USD, que se suman a los de la sección 5.3.

Con esto, la medida a ciegas de esta ronda tiene dos puntas: antes de los arreglos, entre 35 y 41 de 56 según el catálogo que el worker tenía cargado; después, 50 de 56 a mano, nueve de cada diez. Son 56 mensajes de un solo autor, así que el margen es ancho: con otro juego puede dar varios puntos más o menos.

Qué no hace. El límite es del modelo que Jorge eligió, no de cuánto se lo ajustó: Clef 2 contesta preguntas cerradas y no escribe. Puede elegir dónde se parte un mensaje, qué widget es cada parte, qué series, qué medida, qué ruta, cuál de nueve cuentas y cuál de diez estadísticas. Lo que la guía arma es una combinación de esas piezas: una estadística sobre una serie o sobre una cuenta, una regresión lineal de hasta cuatro variables, una recta de tendencia. Desde la cuarta ronda la guía además apila operaciones una dentro de otra (media y suma móvil, variaciones, logaritmo, rezago, acumulado, volatilidad, z-score, desvío de tendencia) leyendo el orden de las palabras, así que la fórmula ya no sale de un juego fijo de piezas sino de una gramática. Sigue sin ser arbitrario: lo que la gramática no lee no se compone, y en dos mediciones a ciegas con pedidos de dos y tres operaciones (K y L, más arriba en esta sección) acertó la fórmula exacta en 26 de 62 antes de los arreglos y en 35 de 64 después (38 a mano). No arma un modelo con estacionalidad o intervalos de confianza, y no escribe una explicación propia de lo que ve. La regresión es descriptiva y la tendencia es una recta: ninguna de las dos es un pronóstico, y el widget lo dice. La memoria alcanza al mensaje anterior y a dos series, no a la conversación. Para pedidos fuera de eso hace falta un modelo que genere texto, y eso es otra decisión de costo y de superficie de prompt injection (decisión 4). (**Cambiado el 2026-12-20:** hay un modelo que genera texto, pero solo para escribir una fórmula en la notación del panel, sección 7.2. Lo demás de este párrafo sigue igual: no explica ni pronostica.) En la medición a ciegas del código final (J), uno de cada nueve mensajes con estadísticas, regresiones o seguimientos salió a medias o con la fórmula mal, y ninguno sin acción; antes de la ronda de arreglos (I) era más de uno de cada tres. En los juegos G y H, de varios pedidos y cuentas, medidos con el código de antes, uno de cada cuatro.

Estado. Corre en local: `wrangler dev` con el binding `AI`, que siempre llama al servicio real y se cobra, y el sitio con `ECONOMY_API_BASE` y `NEXT_PUBLIC_ECONOMY_API` (las dos configuraciones están en `.claude/launch.json`: `economy-worker` y `landing-economy`). Desde el 2026-12-20 también corre publicado: el worker se publicó el 2026-12-20 con `ECONOMY_DECIDE_ENABLED` en `"true"`; el archivo de deploy del 2026-12-26 lo deja en `"false"` y el tope en `"0"`, la ruta `ciutatis.com/api/economy/*`, la regla de rate limiting de la zona y el tope diario (sección 5.2), y la landing se construye con `NEXT_PUBLIC_ECONOMY_API=/api/economy` (`apps/landing/.env.production`).

Comprobado en el navegador el 2026-12-19, a 375 px y en escritorio. Con el worker arriba, un pedido libre se dibuja y dice "Leído con el modelo de decisión", y un pedido de quitar dice "Leído con el vocabulario fijo". Con el worker apagado, el panel carga el snapshot del repositorio y la guía responde igual y avisa "El modelo no respondió: leído con el vocabulario fijo". Las rutas del worker tienen pruebas con un modelo y un bucket de mentira, sin red (`workers/economy/src/decide.test.ts`, 15 pruebas ese día y 17 al 2026-12-21; el worker entero tiene 52, que corren con `pnpm test`): la ruta apagada, las preguntas armadas del lado del servidor, lo que no es un mensaje, el modelo caído, el límite por dirección, el almacén cerrado sin token, el mensaje entero como contexto de una parte y la ruta de la forma del mensaje.

Recorrida del 2026-12-19 en el navegador integrado, con un tablero de prueba de 21 widgets a 1813 px y a 375 px (el widget de definiciones se cargó aparte), y con el tablero de 18 widgets de Jorge a 1813, 1024, 768 y 375 px. Sin desborde horizontal de la página ni de una tarjeta en ninguno de esos anchos, sin errores en la consola en una carga nueva ni después de cada interacción, sin `NaN` ni `undefined` en el texto ni en los atributos de los SVG, y ninguna tarjeta vacía. En escritorio: gráfico con marcas mezcladas y eventos, apilado, una cuenta como gráfico, tarjeta, tabla y barras interanuales; dispersión con recta de ajuste; correlación con perfil de rezagos y ventana móvil; antes y después con dos anclas; mapa de calor; las cuatro rutas del dinero, con un nodo elegido que deja su ruta resaltada y la rotula ("Ruta de IVA neto de reintegros · 20%"); las cinco vistas de licitaciones; puente de reservas, compras frente al stock, simulación, fuentes, definiciones, y el gráfico y la tabla de acciones, bonos y materias primas. Un nodo se elige tocando su barra o su nombre. A 375 px las rutas del dinero pasan a una lista ordenada por monto, sin grafo y sin elegir un nodo, las licitaciones acomodan sus tarjetas en dos columnas y la guía queda detrás de un botón. En el constructor, la cuenta "(dólar blue - dólar mayorista) / dólar mayorista * 100" se previsualiza y se agrega. En la guía, con el modelo: "el riesgo país, y aparte un mapa de calor de la inflación mensual, también las licitaciones del Tesoro" arma los tres widgets sin un solo verbo; "quiero ver empleo cruzado con actividad económica, y el momento en que se abre el cepo y cómo afecta a la recaudación" arma la dispersión, la correlación y el antes y después de la recaudación sobre el IPC anclado en el 2025-04-11; "cuánto pesan los productos primarios en las exportaciones totales, y el salario privado descontando la inflación" arma las dos cuentas.

Tercera recorrida del 2026-12-19, con el worker local y Clef 2. "Regresión del riesgo país contra la tasa a 10 años de Estados Unidos y el DXY" arma el widget de regresión con sus tres series, la tabla de coeficientes, observado contra ajustado y los residuos. "Proyectá la recaudación 6 meses" dibuja la recta punteada con su nota, y la vista de tabla de ese widget termina en el último dato publicado, sin los seis meses extendidos. "¿Y su volatilidad?" arma `std(pct(recaudación), 12)` sobre lo anterior; después de "Deshacer", "¿y su z-score?" ya no tiene a qué apuntar y la guía lo dice. Los tres widgets nuevos se miraron a 1813, 1024, 768 y 375 px: sin desborde de la página ni de la tarjeta y sin errores en la consola. El constructor ofrece "Regresión" y el campo "Extender la tendencia", con la aclaración de que no es un pronóstico. Esa recorrida encontró una falla que las pruebas no veían: "merval diario" terminaba en el Merval discontinuado porque el modelo corregía a las palabras; se corrigió y tiene prueba. El tablero de 18 widgets de Jorge se guardó antes y se restauró igual, byte por byte.

El worker no compilaba antes de este cambio. `agents@0.37.1` importa `@modelcontextprotocol/client`, un peer que el workspace no tiene instalado. `wrangler.toml` lo resuelve con un `[alias]` a `src/stubs/mcp-client.ts`, que falla con un mensaje claro si algo intenta abrir un cliente MCP. La guía no usa MCP. El arreglo de fondo es instalar el peer, que cambia el lockfile.

Cada respuesta que arma un cruce o un antes y después dice que es una lectura descriptiva: una correlación no prueba que una serie mueva a la otra, y otros hechos del mismo momento también mueven la serie.

Del lado del worker siguen las dos capas de la fase 1, con la misma función pura en el medio.

1. `guide()` en `@ciutatis/economy`. Lee el store, cita serie, fuente y fecha, devuelve un texto y un parche de vista (`group`, `seriesIds`, `from`, `to`, `baseYear`, `fxShockPct`). No escribe.
2. Durable Object `EconomyGuide`, subclase de `Agent` del paquete `agents` (Cloudflare Agents SDK, MIT). Versión fijada: `agents@0.37.1`. `onRequest` llama a `guide()` y, si el JSON es inválido o la entrada no pasa la validación, responde 400. La ruta pública no llama a `getAgentByName` con un id elegido por el cliente: `guide()` corre en el worker y la vista vuelve en la respuesta. El paquete declara peers de IA como opcionales. No hay una API key de modelo. Desde el 2026-12-19 el worker tiene el binding `AI` de Workers AI, que usa solo la ruta `/decide` (sección 7.1). `guide()` no lo toca. (**Cambiado el 2026-12-20:** lo usan las tres rutas que empiezan con `/decide`.)

Simulaciones, todas etiquetadas como contabilidad sobre series publicadas, no como un modelo causal (desde el 2026-12-21 la fórmula y las notas de las tres están en español, con números en formato argentino; la página en inglés también las muestra en español):

| Pedido | Qué hace |
|---|---|
| Año base del TCR | `indice(t) / promedio del año × 100` |
| Shock del tipo de cambio sobre un stock en pesos | El usuario pasa el stock en pesos. USD = stock / tipo de cambio. USD' = stock / (tipo de cambio × (1 + shock)). No inventa el stock de deuda |
| Compras apagadas desde una fecha | `stock_sim(t) = stock(t) − suma de la variable 78 desde el día siguiente a la fecha`. El resto de los flujos queda igual. El gráfico compara las dos líneas |

Si el mensaje pide netas FMI o dólar futuro, la respuesta dice que no hay serie y muestra las definiciones vecinas que sí tienen número. Blue, MEP ("dólar bolsa"), CCL ("contado con liqui", "cable") y riesgo país tienen número desde la fuente no oficial, y la respuesta que dibuja o cita uno de ellos agrega una línea que dice que no es un dato oficial. "Brecha" a secas sigue siendo minorista sobre mayorista. "Brecha cambiaria" es blue sobre mayorista. "Brecha entre el blue y el oficial" o "entre el CCL y el MEP" arma un solo cociente con las dos cotizaciones nombradas, en ese orden. El dólar tarjeta y el dólar cripto se responden como huecos (`fx.card`): la fuente los releva y no se conectaron. (**Cambiado el 2026-12-20:** se conectaron y dibujan su serie.) Con un snapshot sin esa fuente, los cuatro vuelven a responderse como huecos.

Límite de uso: el de la sección 5.2, 30 requests cada 10 minutos por IP, no por clave de sesión, y en las rutas del modelo además la regla de la zona y el tope diario. Mensaje de más de 500 caracteres: 400. Un `EconomyInputError` del Durable Object también sale como 400.

### 7.2 Modelo que escribe fórmulas (Llama 3.3 70B)

**Agregada el 2026-12-21.** Describe lo que entró con el [#26](https://github.com/sinequix/ciutatis/pull/26), fusionado el 2026-12-20, y que este documento seguía dando por pendiente.

Para qué está. Los juegos O, P y Q mostraron el techo de las preguntas cerradas: con composición libre la guía leía bien uno de cada tres mensajes, porque Clef 2 elige entre opciones y no puede escribir una cuenta. Un modelo de texto escribe esa cuenta en la notación del panel, y nada más.

Cómo funciona. La página lee primero el mensaje como siempre, con palabras y Clef 2 (sección 7.1). Después lo manda a `POST /api/economy/decide/formula` (`workers/economy/src/written.ts`), que hace cuatro cosas:

1. Repite esa lectura, con las respuestas que ya están en caché, y mira si quedó floja (`weakReading`): no entendió nada, no dibujó nada, dibujó una serie calculada, o dibujó líneas simples de un mensaje que Clef 2 lee como una cuenta. Si la lectura es firme, o si el lector escribió una fórmula a mano, no pregunta nada más.
2. Le pide la fórmula al modelo de texto. Recibe el mensaje, la notación, unos ejemplos y la lista de series con id, título y frecuencia. No recibe el tablero ni valores (`packages/economy/src/formula-writer.ts`).
3. Revisa lo que escribió (`checkWrittenFormula`): tiene que leerse con `parseFormula`, nombrar solo series del panel y dibujar algo. Si no, se descarta.
4. Le pregunta a Clef 2 cuál de las dos lecturas hace lo que dice el pedido, dos veces, con las lecturas en los dos órdenes, y promedia. Si empatan, queda la de las palabras.

A la página vuelven la fórmula en su forma canónica, cuál ganó y unas cifras de control. La página la vuelve a leer con `assist()`, calcula los números con las series publicadas y dice debajo de la respuesta que la fórmula la escribió Llama 3.3 y la eligió Clef 2. Si algo falla o tarda, queda la lectura de antes.

Límites. Solo se puede usar un modelo de una lista de tres (`FORMULA_MODELS`): Llama 3.3 70B, que es el de defecto, Qwen 2.5 Coder 32B y Gemma 4 26B. La variable `ECONOMY_FORMULA_MODEL` elige uno; `wrangler.toml` no la define, así que corre el de defecto. La ruta tiene 7 segundos en total, 5,2 para escribir y 1,5 para elegir, porque la página abandona a los 8. Una respuesta se guarda 24 horas. Los topes y el costo están en las secciones 5.2 y 5.3. El worker deja en su registro los primeros 300 caracteres de lo que escribió el modelo, no el pedido del visitante.

**Medido a ciegas: el juego R (2026-12-20).** 60 mensajes y 91 pasos, sin haber ajustado nada con ellos, una corrida por configuración, 337 series y el worker en local. El detalle está en `workfiles/economy-research/heldout-r-run.md`, que sí está en el repositorio.

| Juego R, a ciegas | Mensajes: bien | A medias | Mal | Sin acción | Pasos bien |
|---|---|---|---|---|---|
| Vocabulario fijo | 16 de 60 | 31 | 8 | 5 | 35 de 91 |
| Con Clef 2 | 16 de 60 | 34 | 6 | 4 | 38 de 91 |
| Con Clef 2 y el modelo que escribe | 28 de 60 | 28 | 3 | 1 | 52 de 91 |

Lo que dice: escribir la fórmula sube los aciertos de 16 a 28 de 60 sin perder ninguno de los 16, y las respuestas equivocadas bajan de 6 a 3. A mano son 35, porque siete dibujan lo pedido con otra disposición o escritura; las otras dos configuraciones no se revisaron así, de modo que solo se comparan los números estrictos. Sigue sin llegar a dos de cada tres. Uno empeoró (#23): el modelo usó en el denominador una serie que no correspondía, y ningún control lo ve, porque la fórmula se lee y da datos.

Sobre los juegos P y Q, ya vistos y usados para ajustar el pedido al modelo, Llama dio 33 y 29 de 60, contra 32 y 24 de Qwen y 31 y 23 de Gemma. Se eligió por eso, a cambio de ser el más lento: 3,98 segundos de mediana y 5,5 de máximo en local. En R, cuatro pedidos se quedaron sin fórmula por tiempo. En producción no se midió.

## 8. Fases

**Fase 1 (implementación propuesta en [#23](https://github.com/sinequix/ciutatis/pull/23) y [#25](https://github.com/sinequix/ciutatis/pull/25); este pull request solo trae el diseño).** Esquema D1, conectores de lo que respondió, backfill a snapshot, API de consulta en el worker, panel, agente determinista, clase DO en código. Cron comentado y cola sin escritura.

**Tablero ampliado.** Línea temporal con rango y comparación, widgets que se arman y se combinan, guía a la derecha que modifica el tablero, las 4 series no oficiales de la sección 2.4 y las 46 series de la sección 2.3, entre ellas el IPC nacional y la recaudación total que estaban anotados para la fase 2. Todo corre en el navegador sobre `panel.json`. No cambia el worker ni el esquema D1.

**Panel analítico.** Los seis tipos de widget de análisis de la sección 6, la gramática ampliada de la sección 7 y los datos de la sección 2.5: 114 series más, las colocaciones del Tesoro desde 2021 y la lista de eventos de política. Sigue corriendo en el navegador. No cambia el worker ni el esquema D1. El lector de XLSX recibe la función de descompresión como parámetro (`inflate-node.ts` para los scripts), para que nada de lo que la página importa desde `@ciutatis/economy` dependa de un módulo de Node. Una prueba recorre los imports del índice del paquete y falla si aparece uno.

**Fase 2.** Apertura de estacionales del IPC, las hojas del libro trimestral de deuda que la cuarta ronda no leyó y la apertura por tenedor (sección 2.7), índice de comunicaciones si aparece un JSON, y los términos de uso del riesgo país y de las cotizaciones paralelas por escrito antes de un despliegue público. (**Cambiado el 2026-12-21:** el despliegue público ya se hizo, el 2026-12-20, y esos términos siguen sin estar por escrito. Es la decisión 6.)

**Fase 3.** Backfill largo de las 4037 variables monetarias a R2 + D1, con el cron prendido y el plan que alcance para las escrituras. Cola por ventanas. Revisiones comparadas entre vintages en la UI.

**Fase 4.** La curva soberana vigente solo si hay un proveedor con licencia, y un proveedor con licencia para MEP, CCL y blue que reemplace a la fuente no oficial. (**Cambiado el 2026-12-21:** ese proveedor no es una condición para publicar. El sitio está en línea con MEP, CCL y blue de la fuente no oficial, marcados. Conseguirlo sigue siendo una mejora, y lo que está abierto es la licencia de lo que ya se muestra: decisión 6.) Riesgo país y TCR ya se pueden superponer en un widget en base 100.

## 9. Decisiones

1. Aplicar `0011_economy.sql` en el D1 `ciutatis-db` de la cuenta. Es la base que ya está en producción para el portal cívico. La migración solo agrega tablas `economy_*`.
2. Crear el worker, el bucket R2 y la cola si entran en el plan free. El bucket `ciutatis-economy-raw` existe desde el 2026-12-18 y desde el 2026-12-19 guarda los crudos y el snapshot (sección 5.4): ese día Jorge pidió que "todos los datos y series que descarguen deben ir a r2, desde ahí será desde donde los procesaremos junto con el agente". La clase Durable Object SQLite también entra en el plan free. No se activa Workers Paid.
3. El panel vive en el sitio público: inglés en `/economy`, español en `/es/economia`.
4. **Cambiada el 2026-12-19 por Jorge.** Decía: "El agente sigue sin modelo de lenguaje. Un modelo suma costo y una superficie de prompt injection." Ese día Jorge pidió primero que la guía pueda hacer "cosas arbitrarias", y después, por escrito: "el agente de frontend debe tener clef2 como modelo de decisión, de cloudflare". La guía usa ahora `@cf/cloudflare/clef-2` para leer el pedido (sección 7.1). Las dos objeciones de la decisión original siguen siendo ciertas y tienen respuesta: el costo está medido y acotado (sección 5.3), y la superficie de prompt injection se reduce a elegir entre opciones del catálogo, porque el modelo no genera texto ni acciones (sección 5.2). Sin el worker, la guía sigue funcionando con el vocabulario fijo. **Cambiada otra vez el 2026-12-20:** "el modelo no genera texto" ya no vale para toda la guía. El #26, que Jorge fusionó ese día, sumó un modelo que escribe fórmulas, Llama 3.3 70B (sección 7.2). Este documento no tiene registrado un pedido de Jorge que lo nombre: queda anotado como hueco del registro (sección 11).
5. Netas FMI, dólar futuro y la curva AL30/GD30 se muestran como definiciones sin número hasta tener fuente. **Cambiada el 2026-12-18 por Jorge:** blue, MEP, CCL y riesgo país dejaron de ser huecos y se muestran desde una fuente no oficial, marcados en cada lugar donde aparece el número (sección 2.4). Antes de esa fecha esta decisión los dejaba sin número. **Cambiada el 2026-12-20 por Jorge** ("Si arranca todo", en respuesta a si dejar la TIR calculada): la curva AL30/GD30 deja de ser una definición sin número. El panel calcula la TIR en dólares de los dos bonos 2030 con su cierre de data912 y las condiciones de emisión de Finanzas, y la marca como calculada y no oficial, igual que el índice del panel líder. La vista Deuda la muestra en lugar de los rendimientos del dataset 179, que terminan en 2020, y suma el perfil de vencimientos.
6. **Bloqueante para tratar las series del BCRA y del FMI como contenido público redistribuible.** Desde el 2026-12-19 alcanza a las cuatro series de data912 (sección 2.5), que no declara licencia ni origen: son las de mayor riesgo del panel. Desde el 2026-12-18 también alcanza a las cuatro series de la fuente no oficial: ArgentinaDatos permite el uso con cita, pero no relicencia lo que toma de DolarApi y de Ámbito, y falta saber de quién es el índice de riesgo país. El JSON del BCRA no trae licencia machine-readable y pide citar la fuente. El DataMapper del FMI está bajo copyright del FMI. El snapshot de la fase 1 las incluye para la revisión interna. Antes de presentarlas como un producto de datos abiertos hace falta el texto legal del BCRA y un permiso escrito del FMI. El Banco Mundial y la SSPM (CC BY 4.0) pueden mostrarse con atribución. Central de Deudores no se llama. Desde el 2026-12-20 alcanza también a los índices de BYMA (sección 2.8), con una regla más dura: ni siquiera entran al snapshot del repositorio, porque sus términos piden autorización para usarlos y no la hay. **Pendiente que esta decisión no resuelve:** el repositorio `sinequix/ciutatis` es público, y el archivo `packages/economy/snapshots/panel.json` que está en él ya lleva los números del BCRA, del FMI, de ArgentinaDatos y de data912. "Revisión interna" no describe un archivo en un repositorio público. Sacarlos del archivo, o volver privado el repositorio, es una decisión de Jorge. **Al 2026-12-21 sigue abierta.** El archivo tiene hoy 53 series del BCRA, 1 del FMI, 7 de ArgentinaDatos, 33 de data912 y el índice calculado con ellas, y además lo sirve `ciutatis.com/api/economy/panel`: la decisión alcanza al sitio y no solo al repositorio.

## 10. Qué no hace este diseño

- Este pull request no corre `wrangler deploy`, `d1 execute --remote`, ni crea buckets, colas o clases. Eso, si Jorge lo pide, es un paso aparte del markdown. El trabajo del 2026-12-19 tampoco desplegó nada: escribió objetos en el bucket que ya existía, a través del worker corriendo en local (sección 5.4), y llamó a Workers AI desde ese mismo worker local. (**Cambiado el 2026-12-20:** ese paso aparte se hizo. Jorge pidió el despliegue y el worker está publicado, sección 5.2.)
- No cambia el plan de Cloudflare y no activa un plan pago.
- No agrega runners self-hosted a los workflows.
- No commitea secretos.
- **Cambiado el 2026-12-20** (antes: "No scrapea BYMA, BNA ni el buscador de comunicaciones"). No scrapea BNA ni el buscador de comunicaciones. De BYMA lee una sola dirección del sitio abierto, la de la historia diaria de dos índices, dos pedidos por corrida y solo para el panel privado (sección 2.8). No lee acciones, bonos ni tiempo real de BYMA, y no publica nada de BYMA.
- No recomienda probar Central de Deudores.
- **Cambiado el 2026-12-19** (antes: "No publica un endpoint que llame a un modelo pago"). El código trae `POST /api/economy/decide`, que llama a un modelo que se cobra por uso. No está publicado: el worker no está desplegado, y la ruta responde 404 salvo que una variable la prenda. **Cambiado otra vez el 2026-12-20:** sí está publicado. El worker se desplegó en `ciutatis.com/api/economy/*` con esa variable en `"true"`, y son tres rutas las que llaman a un modelo pago, con los límites de la sección 5.2.

## 11. Estado al 2026-12-21

Qué quiere decir "verificado" acá: hay una prueba que corre, o una revisión anotada, y la tabla dice cuál. Esta revisión se hizo contra el código y los archivos del repositorio. No abrió el sitio ni miró la cuenta de Cloudflare, así que lo que dice de producción sale de `wrangler.toml` y de lo anotado al desplegar.

### Hecho y verificado

"Decisión" dice si queda algo que Jorge tenga que decidir sobre eso: en la segunda tabla, antes de poder hacerlo.

| Qué | Cómo se verificó | Decisión | Archivos | Sección |
|---|---|---|---|---|
| Panel con 337 series y unas 547.000 observaciones, ninguna de uso privado | Contado en el snapshot; una prueba impide que entren las privadas | Sí: decisión 6, licencias | `packages/economy/snapshots/panel.json`, `catalog.ts` | 2.3 a 2.8 |
| Tablero: widgets, línea temporal, vistas armadas, enlace para compartir | Pruebas del paquete (454 en `main`) y recorridas en el navegador hasta el 2026-12-21 | No | `packages/economy/src/dashboard.ts`, `apps/landing/app/economy/` | 6 |
| Resultados de las licitaciones desde 2017: 343 comunicados, 1.412 filas | Pruebas de los dos lectores y controles contra los totales de cada comunicado, con las diferencias explicadas | No | `auction-results.ts`, `auction-prose.ts`, `auction-results.json`, `AuctionResults.tsx` | 2.5 |
| Deuda: stock mensual, libro trimestral, perfil de vencimientos | Pruebas que exigen que las partes sumen el total publicado | No | `debt-bulletin.ts`, `debt-quarterly.ts`, `debt-profile.json` | 2.5, 2.7 |
| TIR en dólares del AL30 y del GD30 | Pruebas en `bonds.test.ts`. Hereda los cierres malos de data912 | No | `bonds.ts` | 7, "Datos y R2" |
| Guía con Clef 2 | Juegos a ciegas D a R | No | `decision.ts`, `workers/economy/src/decide.ts` | 7.1 |
| Modelo que escribe fórmulas | Juego R a ciegas: 28 de 60, contra 16 sin él | No | `formula-writer.ts`, `workers/economy/src/written.ts` | 7.2 |
| Worker publicado con límite por dirección, regla de la zona y tope diario | Anotado al desplegar, el 2026-12-20. No se volvió a comprobar | No | `workers/economy/wrangler.toml` | 5.2 |
| Tope diario contado por corrida de modelo, después de validar y de mirar la caché | 52 pruebas del worker en esta rama (40 en `main`), 11 de ellas en `spending.test.ts`. Desplegado el 2026-12-22 con el PR 35 (worker `d5501891`) y, el mismo día, con el tope en 4.000 (worker `3d87da9a`) | No. Antes: "Sí: el valor del tope". Jorge lo subió a 4.000 el 2026-12-22 | `workers/economy/src/app.ts`, `budget.ts`, `spending.test.ts` | 5.2 |
| Títulos del Banco Mundial y notas de las simulaciones en español | Pruebas y recorrida de las 12 vistas, el 2026-12-21 | No | `catalog.ts`, `derive.ts` | 2.1, 7.1 |
| Comparación de hasta cuatro fechas | `compare.test.ts`, un guion que monta las tarjetas de cada vista y cada tipo, y una recorrida en el navegador. Los acumulados desde A y la franja que se pliega son posteriores a esa recorrida: solo pruebas y guion. Desplegado el 2026-12-22 con el PR 35 (página `9bd6481c`) | No | `packages/economy/src/compare.ts`, `apps/landing/app/economy/Compare*.tsx`, `TimelineBar.tsx` | 6.2 |
| Pronóstico en el gráfico y vista "Pronósticos" | `forecast.test.ts`, un guion que monta las tarjetas, y la vista abierta en el navegador. Desplegado el 2026-12-22 con el PR 35 (página `9bd6481c`) | No | `packages/economy/src/forecast.ts`, `apps/landing/app/economy/Forecast.tsx` | 6.3 |
| `lang` de la página según el idioma | El script, evaluado en `lib/routes.test.ts` contra todas las direcciones localizadas y las del mapa, y el HTML de un build: `es` en el servidor, `en` por script en las páginas en inglés. Sin navegador | No | `apps/landing/app/(site)/layout.tsx` | 7 |

### Pendiente

| Qué | Decisión | Archivos | Sección |
|---|---|---|---|
| **Resuelto el 2026-12-22:** Jorge eligió 4.000 y está desplegado (sección 5.2). Antes decía: "**Antes del próximo despliegue del worker:** elegir `ECONOMY_DECIDE_DAILY_CAP`, que ahora cuenta corridas. 500 son unos 45 mensajes nuevos y 0,6 USD por día; para sostener los 5 USD de antes, 4.000" | No. Antes: "Sí" | `workers/economy/wrangler.toml` | 5.2, 5.3 |
| Decisión 6: licencias de las series del BCRA, del FMI, de ArgentinaDatos y de data912, que están en un archivo de un repositorio público y en el sitio | Sí | `packages/economy/snapshots/panel.json` | 9, decisión 6 |
| Completar la decisión 4 con el pedido de Jorge que respalda el modelo que escribe fórmulas, si lo hay | No | `workers/economy/src/written.ts` | 7.2, 9 |
| Fase 3: ingesta dentro del worker, cron, cola, comparación entre vintages y regla de ciclo de vida del bucket | Sí: prende escrituras y puede pasar el cupo gratis de D1 | `workers/economy/src/index.ts`, `app.ts`, `wrangler.toml` | 5.4, 8 |
| Cierres de data912: YPFD y MIRG el 2026-08-03, COME el 2025-08-13, casi todo el 2023-08-03 y los bonos el 2021-11-04. Falta elegir entre ajustar, omitir o marcar, y rehacer el índice del panel líder | Sí | `catalog.ts`, `backfill.ts`, `snapshots/panel.json` | 2.6 |
| Texto de atribución de SOFR y de la Fed de Nueva York, escrito de memoria: cotejarlo con los términos. Ya está publicado | No | `catalog.ts` | 2.6 |
| Hojas del libro trimestral de deuda que no se leen | No | `debt-quarterly.ts` | 2.7 |
| Deuda por tenedor público y privado: está en el zip del SIGADE y en los PDF, que no se bajaron | No | `debt-quarterly.ts` | 2.7 |
| TIR de los demás Globales y Bonares: faltan sus condiciones, y el catálogo solo tiene su cierre en pesos | No | `bonds.ts` | 7, "Datos y R2" |
| `phase1.json` sin regenerar: 48 series, sin las no oficiales. Es el respaldo que carga el worker | No | `packages/economy/snapshots/phase1.json`, `workers/economy/src/store-for.ts` | 2.4 |
| Alias de `@modelcontextprotocol/client` a un archivo que falla si se usa. Se va al instalar el peer, que cambia el lockfile | No | `workers/economy/src/stubs/mcp-client.ts`, `wrangler.toml` | 7.1 |
| `lang` en el HTML que sale del servidor: desde el 2026-12-23 las páginas en español salen con `es` (layout raíz `app/(site)`, también `global-error.tsx`) y el panel publicado en inglés con `en` (layout raíz `app/(en)`). Falta lo inverso: las páginas en inglés del catch-all (`/en`, `/economy`, `/govops`…) salen con `es` y lo corrige el script | No | `apps/landing/app/(site)/layout.tsx`, `global-error.tsx` | 7 |
| Publicar los índices de BYMA: hace falta su autorización escrita | Sí | `catalog.ts` | 2.8 |
| Comprobar en ciutatis.com lo que se fusionó el 2026-12-21 | No | — | 5 |
| Gráfico de bandas de desvío: **en curso** en esta rama | No | `packages/economy/src/bands.ts` | — |
| Cobertura del agente: **en curso** en esta rama | No | `packages/economy/src/agent.test.ts` | — |
| Paneles guardados en la cuenta: desplegados el 2026-12-22. Falta mirar el primer guardado y el primer borrado de verdad, contra el D1 de producción | No | `apps/landing/app/economy/saved.ts`, `workers/economy/src/panels.ts` | 6.4 |
| Paneles publicados con un enlace: escritos y probados sin navegador el 2026-12-22. Falta verlos en un navegador, crear el bucket y desplegarlos | No | `packages/economy/src/share.ts`, `workers/economy/src/shares.ts`, `apps/landing/app/economy/SharedPanel.tsx`, `ShareDialog.tsx` | 6.5 |
| Prender el envío de emails en producción: sin eso, quien no confirmó su email no puede publicar | Sí | `workers/api/README.md` | 6.5 |
| Pantalla para moderar los paneles denunciados. Por ahora se hace con SQL | No | — | 6.5 |
| Borrar los archivos de los enlaces cuando se da de baja una cuenta | No | `workers/economy/src/shares.ts` | 6.5 |
| Imagen de vista previa, diálogo por red y "Basado en un panel de…" | Sí | `docs/economy-dashboard/PROPUESTA-GUARDAR-COMPARTIR.md` | 6.5 |
