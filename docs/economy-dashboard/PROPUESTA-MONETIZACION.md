# Monetización de Ciutatis: suscripción a la IA avanzada

Fecha: 2026-12-30, actualizado el 2026-12-31. Estado: **para decidir, con la puerta de pago y el cobro con Rebill ya construidos, desplegados en producción el 2026-12-31 y sin prender** (pasos 3 y 4 de la sección 7: migraciones, acceso, cupo, rutas de suscripción y webhook, con pruebas; secciones 4 y 5). El cobro está probado contra un Rebill simulado; **contra el modo de prueba real de Rebill están probados crear y leer un enlace de pago, pagarlo (aprobado y rechazado), una renovación aprobada y la baja, y los avisos firmados por Rebill de un primer pago, una renovación y una baja** (recibidos por el código del worker en una máquina local, sección 3.3), no la renovación rechazada ni la devolución (sección 7, paso 4). **La página está construida** (bloque "Suscripción" en la cuenta y oferta en el chat, sección 5) y no muestra nada mientras el cobro esté apagado; tiene pruebas y no se miró en un navegador. **Un primer pago cuyos avisos se pierden ya se recupera solo** (el worker lo busca en Rebill; construido y visto contra el modo de prueba el 2026-12-30, sección 3.3). En Rebill hay solo un plan en el modo de prueba (sección 8); en Mercado Pago no hay nada.

Pedido de Jorge: cobrar desde The Hipster Cloud S.A. una suscripción de 10 dólares por mes, en pesos, procesada con Rebill, que habilite las opciones de IA avanzadas (el agente), y que también se pueda pagar con Mercado Pago.

## En corto

- **Qué se vende:** un solo plan, "Ciutatis Plus", que habilita la lectura con modelos del chat del panel de economía (`/api/economy/decide`, `/decide/shape` y `/decide/formula`). Todo lo demás sigue gratis.
- **Precio recomendado:** $ 16.500 por mes, IVA incluido. Son 10 dólares al tipo de cambio minorista del BCRA ($ 1.649,18 el 2026-12-18). El precio es un monto fijo en pesos que se revisa a mano, con aviso previo.
- **Dos medios de cobro y un solo derecho de acceso.** Rebill cobra con tarjeta y renueva solo. Mercado Pago se integra directo, con su API de suscripciones, porque **Rebill no renueva solo los pagos hechos con Mercado Pago** (sección 3). El panel mira una sola tabla para saber si alguien pagó.
- **El acceso lo dan los webhooks verificados, nunca la página de retorno.** Cada aviso se verifica con su firma y después se vuelve a consultar al proveedor.
- **Workers AI sigue apagado.** Este diseño agrega la puerta de pago delante de los modelos. Prenderlos es otra decisión de Jorge (decisión 7).
- **Hay dos bloqueos que no son de código** (sección 8): el alta de Rebill no está terminada, así que todavía no hay claves de producción; y falta una cuenta de Mercado Pago a nombre de THC.

## 1. Qué hay hoy

| Qué | Estado | Dónde |
|---|---|---|
| Modelos del chat | Tres rutas que llaman a Workers AI. Apagadas en producción desde el PR 43 (`ECONOMY_DECIDE_ENABLED="false"`, tope diario 0) | `workers/economy/src/app.ts:105-145`, `workers/economy/wrangler.toml` |
| Límites de gasto | Por dirección IP (30 pedidos cada 10 minutos) y un tope diario de corridas para todo el worker. No hay límite por persona | `workers/economy/src/budget.ts`, `rate-limit.ts` |
| Costo medido | Un mensaje nuevo de un solo pedido: unos 0,013 USD y hasta 11 corridas. Lo ya respondido en el día sale de caché y no cuesta | `DESIGN.md`, sección 5.3 |
| Cuentas | Registro, ingreso, email verificado y recuperación de contraseña, en `workers/api`. El worker de economía pregunta quién es por un service binding | `workers/economy/src/session.ts` |
| Datos por persona | Paneles guardados y enlaces publicados, con la persona como límite | migraciones `0013` y `0014`, `rules/company-scope-exceptions.mdc` |
| Cobros | **No hay nada.** Ni tablas, ni rutas, ni claves | búsqueda en el repositorio |

La guía que lee el mensaje por vocabulario (`POST /api/economy/guide`) no llama a ningún modelo y hoy es lo que usa el chat. Eso queda gratis.

## 2. Qué se vende y a qué precio

### 2.1 Qué queda gratis y qué es pago

| Gratis, sin cuenta | Gratis, con cuenta | Ciutatis Plus |
|---|---|---|
| El panel completo, las vistas, comparar, pronósticos, calculadora, exportar, imprimir | Guardar paneles y publicar enlaces | El chat entiende texto libre con los modelos: arma el panel, parte un mensaje en varios pedidos y escribe fórmulas |
| El chat con la lectura por vocabulario | | Lo que venga después que llame a un modelo |

La regla para lo que venga: **es pago lo que le cuesta dinero a la cuenta en cada uso.** Los datos públicos no se cobran.

### 2.2 Precio

- **$ 16.500 por mes, precio final con IVA.** THC es responsable inscripto: de esos $ 16.500, $ 13.636 son netos y $ 2.864 son IVA.
- **De dónde sale.** 10 dólares por el tipo de cambio minorista, promedio vendedor, del BCRA (serie `bcra.monetarias.4` del panel): $ 1.649,18 el 2026-12-18, el último dato del snapshot publicado. Da $ 16.492 y se redondea. Con el mayorista de referencia (`bcra.monetarias.5`, $ 1.622,94) serían $ 16.229.
- **Monto fijo en pesos, revisado a mano.** Rebill y Mercado Pago guardan un monto fijo en pesos; ninguno sigue al dólar. La alternativa de recalcular todos los meses obliga a avisar el cambio a cada suscriptor todos los meses. Recomiendo revisar el precio cuando esa misma serie se mueva más de 10 % desde la última vez, y avisar por mail 30 días antes.
- **Para probar en sandbox:** el formulario de plan de Rebill tiene un interruptor "Price based on USD". Su documentación no lo explica: no dice si cada cobro se convierte a pesos, con qué tipo de cambio, ni si le avisa al suscriptor. Si hiciera eso, el plan seguiría al dólar solo. Hasta saberlo, vale el monto fijo.
- **Sin período de prueba al arrancar.** El chat gratis ya deja probar el panel. Una prueba gratis con modelos es gasto sin cobro.

### 2.3 Cuánto queda y cuánto uso cubre

Cuentas estimadas, para confirmar con el estudio contable y con las comisiones reales de cada cuenta:

| Concepto | Monto |
|---|---|
| Precio final | $ 16.500 |
| IVA (21 %) | − $ 2.864 |
| Comisión del procesador (supuesto: 7 % del total, con su IVA) | − $ 1.155 |
| Ingresos Brutos (supuesto: 4 % del neto) | − $ 545 |
| Queda | **cerca de $ 11.900, unos 7,2 USD** |

**El cupo se cuenta en corridas de modelo, no en mensajes.** Un mensaje no cuesta siempre lo mismo: uno de un solo pedido son hasta 11 corridas y unos 0,013 USD, y uno que el modelo parte en tres pedidos cuesta cerca de 0,04 USD (`DESIGN.md`, sección 5.3). Un cupo de 300 mensajes podría costar 12 USD, más de lo que queda. La corrida es además lo que `meterModel` ya cuenta. A unos 0,0012 USD por corrida:

| Cupo por persona | Corridas | Costo máximo | Equivale a |
|---|---|---|---|
| Por mes | 3.300 | cerca de 4 USD | unos 300 mensajes de un pedido, o 100 de tres |
| Por día | 600 | cerca de 0,7 USD | unos 55 mensajes de un pedido |

Lo que sale de caché no descuenta. El costo por corrida es un promedio de mediciones hechas en local: hay que medirlo de nuevo con uso real antes de dar el cupo por bueno.

**El tope diario del worker tiene que crecer con los suscriptores.** Hoy es un solo número para todos (`ECONOMY_DECIDE_DAILY_CAP`). Con el valor que tuvo, 4.000 corridas, siete personas que agoten su cupo diario dejan sin servicio a todas las demás que pagaron. Recomiendo fijarlo en 330 corridas por suscriptor activo (tres veces el uso diario promedio de un cupo completo), con 4.000 de piso, y cambiarlo a mano mientras sean pocos.

## 3. Cómo se cobra

### 3.1 Lo que permite cada proveedor

| | Rebill | Mercado Pago (API de suscripciones) |
|---|---|---|
| Renovación automática | Solo con tarjeta | Con tarjeta de crédito, débito o dinero en cuenta |
| Pagar con Mercado Pago | Solo como transferencia por QR ("Transferencia 3.0"). **No renueva sola:** cada mes le llega un mail al suscriptor para que pague de nuevo | Sí, es su medio nativo |
| Dónde paga la persona | Página alojada por Rebill (`pay.rebill.com/...`) | Página alojada por Mercado Pago (`init_point`) |
| Cómo se ata el cobro a nuestra cuenta | Un enlace de pago por persona; guardamos su id | `external_reference` por suscripción |
| Avisos | Webhooks firmados (`x-rebill-signature`, HMAC-SHA256 del cuerpo) | Webhooks firmados (`x-signature`, con `ts` y `v1`) |
| Ambiente de prueba | Organización sandbox, lista al crear la cuenta | Credenciales de prueba y cuentas de prueba |
| Requisito para producción | Formulario KYB aprobado | Cuenta vendedora con los datos verificados |

### 3.2 Opciones

| Opción | A favor | En contra |
|---|---|---|
| **A. Rebill con tarjeta y Mercado Pago directo (recomendada)** | Los dos medios renuevan solos. Cumple lo pedido | Dos integraciones y dos juegos de webhooks. Necesita una cuenta de Mercado Pago de THC |
| B. Solo Rebill: tarjeta, y Mercado Pago por QR | Una sola integración y una sola liquidación | Quien paga con Mercado Pago tiene que volver a pagar a mano todos los meses. Es un pase mensual, no una suscripción |
| C. Solo Mercado Pago | Una sola integración. Es el medio más usado en Argentina | Deja afuera a Rebill, que es lo que se pidió usar |

Con la opción A conviene **construir primero Rebill**, que no depende de abrir una cuenta nueva, y sumar Mercado Pago después sobre la misma tabla.

### 3.3 Recorrido con Rebill

1. La persona, con sesión y email verificado, elige "Suscribirme con tarjeta" en `/es/cuenta`.
2. El worker crea un enlace de pago de un solo uso (`POST /v3/payment-links`) para el plan mensual en pesos, solo con `card`, con el email ya cargado y las direcciones de retorno. Guarda el id del enlace junto a la persona.
3. La persona paga en la página de Rebill y vuelve a `/es/cuenta`. La página dice "estamos confirmando tu pago" hasta que llegue el aviso.
4. Llega `payment.created`. El worker verifica la firma sobre los bytes del aviso antes de leerlo, descarta el aviso repetido (`webhook.logId`) y del cuerpo toma solo el nombre del evento y los ids. **Consulta a Rebill el pago y la suscripción** (`GET /v3/payments/{id}` y `GET /v3/subscriptions/{id}`), comprueba que sea del plan, busca el enlace para saber de quién es y anota la suscripción en la fila. El acceso lo da recién cuando Rebill dice que la suscripción está `active` y cuándo cobra otra vez.
5. Cada aviso que sigue (`payment.created` de una renovación, `payment.updated`, `subscription.updated`) vuelve a consultar la suscripción: la fecha paga es la del próximo cobro que dice Rebill, y nunca retrocede salvo por una devolución o un contracargo.
6. Si un aviso se pierde (Rebill reintenta tres veces en un día), la cuenta de la persona vuelve a preguntarle a Rebill. Por una renovación: cuando la fecha paga ya pasó, a lo sumo cada quince minutos. Por un primer pago: mientras haya un pago empezado sin confirmar, a lo sumo una vez por minuto y durante una semana; el worker busca en Rebill la suscripción que lleva la referencia de la fila (sección 3.3). Al mirar la cuenta el worker no espera a Rebill: responde con lo que dice la tabla, le pregunta a Rebill después de responder, y la página vuelve a leer sola siete veces, cada cinco segundos, para mostrar lo que Rebill dijo. Son 35 segundos: más que los 30 que el worker puede seguir preguntando después de responder, y menos que el minuto en que volvería a preguntar por un pago empezado. Antes de dar otro enlace y antes de una baja sí espera la respuesta de Rebill. Las rutas de los modelos nunca llaman a Rebill: leen la tabla.

Lo que la documentación de Rebill no dice, y lo que mostró su modo de prueba el 2026-12-30 con un pago aprobado y uno rechazado:

- **Visto.** Con el pago aprobado, la suscripción nace `active` en el mismo instante que el pago, con el próximo cobro a un mes. Con el pago rechazado no hay suscripción: el pago nombra una que Rebill no tiene, y el worker ignora ese aviso. No se vio un pago que quede pendiente, así que sigue sin saberse si una suscripción puede figurar `active` antes de que su primer pago esté aprobado (el código da el acceso por el estado de la suscripción).
- **Visto.** La referencia que se manda con el enlace llega a la suscripción y al pago, y la suscripción trae además el id del enlace. El enlace de un solo uso queda `expired` cuando el pago se aprueba y sigue `active` cuando se rechaza, así que la persona reintenta con el mismo.
- **Visto.** Rebill vuelve a la cuenta con `?subscription=approved` o `?subscription=rejected` y no agrega ningún id.
- **Visto.** Una renovación aprobada, adelantada con `POST /v3/subscriptions/{id}/sandbox/advance`: deja un pago `recurring_subscription_payment` y corre el próximo cobro un mes desde la fecha agendada.
- **Visto, y resuelto en el código.** En esa renovación el pago existió un cuarto de segundo antes de que la suscripción dijera la fecha nueva. Un aviso `payment.created` que llegara en ese intervalo leería la fecha vieja. Ahora, cuando un pago aprobado es más de un minuto posterior al último cobro que muestra su suscripción y la fecha del próximo cobro no pasó de la que el worker ya tenía, el worker espera un segundo y vuelve a leer; si sigue igual responde 503 sin anotar el aviso, y Rebill lo reenvía (a los 5 minutos, a la hora y al día). Límites: se apoya en dos campos que la documentación no describe (`createdAt` del pago y `lastChargeDate` de la suscripción; si faltan, se comporta como antes), no cubre una renovación rechazada, y si los tres reintentos fallan queda la página de la cuenta, que vuelve a preguntar. Probado contra el Rebill simulado y con los dos campos leídos del Rebill de prueba. En la única renovación vista con un aviso real, las horas indican que el aviso llegó cuando la suscripción ya mostraba el cobro: no se vio un aviso de Rebill caer en ese intervalo.
- **Visto, y resuelto en el código.** Un enlace de un solo uso queda `expired` apenas se paga. Antes, quien pagaba y volvía a apretar "suscribirme" antes de que llegara el aviso recibía un enlace nuevo, y podía pagar dos veces. Ahora, cuando un enlace terminó, el worker primero busca en Rebill si se pagó (el punto que sigue): si encuentra la suscripción responde 409 `already-subscribed`; si no la encuentra y el enlace terminó antes de cumplir su día, lo toma como pagado, responde 409 `payment-confirming` y no crea otro. Si no puede preguntarle a Rebill responde 503 y tampoco crea otro. El costo: un enlace que terminó antes por otra razón (desactivado en Rebill, por ejemplo) deja a quien no pagó sin botón hasta que el enlace cumple el día.
- **Visto, y resuelto en el código (2026-12-30).** Si los avisos del primer pago se pierden (los tres reintentos), nada unía la fila con su suscripción: el enlace pagado no dice qué suscripción creó. Ahora el worker la busca (`recover` en `billing.ts`, `findSubscription` en `billing-rebill.ts`): si el enlace ya no acepta pagos, recorre las suscripciones del plan creadas mientras el enlace se podía pagar, toma la que lleva en `metadata.reference` el id de la fila (esa referencia solo la pone el worker), la vuelve a leer por su id y hace con ella lo mismo que con un aviso. Lo hace en tres momentos: cuando la persona mira su cuenta (a lo sumo una vez por minuto, durante una semana desde que empezó el pago; el primer minuto es del aviso), antes de darle otro enlace, y antes de una baja. Un aviso que llega tarde encuentra la fila ya unida y no la toma por un segundo pago del enlace. Si Rebill no contesta o rechaza la búsqueda, no se une nada y nada se toma como "no pagó".
  - **La búsqueda, como la aceptó el modo de prueba, que no es como la describe la documentación:** `POST /v3/subscriptions/search` responde 201 con `records` y `pagination`. Los filtros van dentro de `filters` (`planId`, `createdAt` con `startDate` y `endDate`, las dos fechas incluidas) y el paginado dentro de `pagination` (`limit` hasta 100, `offset` en ítems, `sort: "created_at"`, `order`). Los mismos nombres en el primer nivel dan 400 "should not exist", y no hay filtro por referencia ni por enlace. Como esa forma puede cambiar, un 400 queda en el registro del worker y no une nada. El worker lee hasta mil suscripciones por búsqueda; con más que eso en el día y diez minutos que abarca la búsqueda, falla en vez de adivinar.
  - **Visto contra el modo de prueba, sin webhook creado** (así que ningún aviso llegó): un pago de prueba aprobado quedó "confirmando" durante el primer minuto y, a la siguiente mirada, la fila quedó `active` con la suscripción real y la fecha paga a un mes. En un segundo pago, la baja pedida catorce segundos después de pagar encontró la suscripción, anotó la fecha paga y la canceló en Rebill; la persona conserva el acceso que pagó. Las dos suscripciones de esa corrida quedaron canceladas en Rebill.
  - **Visto también, sin webhook creado:** quien paga y pide otro enlace catorce segundos después, sin haber mirado antes su cuenta, recibe 409 `already-subscribed`; el pedido encontró la suscripción, dejó la fila `active` con la fecha paga a un mes y no creó un segundo enlace. Esa suscripción de prueba quedó cancelada.
  - **Sin ver contra el modo de prueba:** una búsqueda de más de una página (tiene pruebas contra el Rebill simulado).
- **Visto.** La baja corta en el momento: la suscripción queda `cancelled`, conserva la fecha del cobro que ya no va a hacer, y Rebill se niega a cobrarla de nuevo. Que la persona conserve el acceso hasta la fecha que pagó lo decide el worker.
- **Sin probar.** A qué hora cobra sola la renovación respecto de la fecha anunciada (quien renueva tiene un día de margen hasta que llegue el aviso; hay que ver si alcanza): adelantarla no lo dice.
- **Sin probar.** La renovación rechazada (`retrying`). El modo de prueba tiene una tarjeta que aprueba el primer cobro y rechaza las renovaciones.
- **Sin probar.** Con qué evento avisa una devolución o un contracargo.
- **Visto: avisos firmados por Rebill, de punta a punta en el modo de prueba.** El webhook de prueba se creó por la API (`POST /v3/webhooks` con `url` y `events`; la respuesta trae el secreto en `signingSecret` esa única vez, y la organización del webhook lleva el prefijo `test_`). Apuntaba a un receptor local que corre el código del worker en modo de prueba detrás de un túnel con nombre, sin tocar producción; el webhook, el túnel y el secreto se borraron al terminar la prueba. El worker verificó con ese secreto la firma de cada aviso de Rebill y los aceptó todos. El rechazo (401) de un aviso sin firma o con una firma inventada se vio por la misma dirección pública, pero antes de cargar ese secreto, cuando el receptor tenía uno propio. Lo que mandó Rebill:
  - **Aviso de prueba** (`POST /v3/webhooks/{id}/test`): un `payment.created` firmado con un pago que no existe. El worker lo verificó y lo ignoró (200).
  - **Primer pago:** `subscription.created` y `payment.created`, los dos alrededor de un segundo después del cobro. La fila quedó `active` con la fecha paga a un mes. No llegó ningún `payment.updated` ni `subscription.updated`.
  - **Renovación adelantada:** un solo aviso, `payment.created`, menos de un segundo después del cobro; no llegó `subscription.updated`. La fecha paga corrió un mes. Por las horas (la suscripción se actualizó seis décimas de segundo antes de que el worker anotara el aviso), la suscripción ya mostraba el cobro cuando el aviso llegó y la espera del punto de la renovación no habría hecho falta; el worker no deja registro de si esperó. El `lastChargeDate` de la suscripción pasó a ser el momento de ese cobro, que es lo que ese arreglo supone.
  - **Baja** por la ruta del worker: `subscription.updated`, en el mismo segundo. La fila quedó `cancelled` y conserva el acceso hasta la fecha paga.
  - **De paso:** el `advance` del modo de prueba tardó cinco minutos en cobrar, y pedirlo de nuevo mientras tanto da 409 ("already being charged").
- **Sin probar todavía con avisos reales:** que Rebill reintente un aviso que recibió un error (ninguno falló). Qué pasa cuando no llega ninguno está visto más arriba.
- **Visto en esa corrida, y resuelto después.** Con todos los avisos perdidos hasta después de la baja, la fila quedaba `cancelled` sin fecha paga y la persona no tenía acceso aunque había pagado; y si la baja llegaba antes de unir la fila, la suscripción seguía cobrando en Rebill. Ahora la baja busca primero la suscripción, anota lo pagado y recién entonces la cancela (visto contra el modo de prueba). Si no puede preguntarle a Rebill responde 503 y no dice que canceló. Y si el enlace terminó antes de su día pero Rebill todavía no muestra la suscripción, responde 409 `payment-confirming` y deja la fila como está: cancelada en ese momento, nadie volvería a buscar ese pago.
- **Visto, y resuelto en el código (2026-12-31, hora UTC).** Quien cancelaba un pago empezado y sin pagar dejaba su enlace abierto en Rebill hasta que cumplía el día. Si lo pagaba igual y los avisos se perdían, nadie buscaba ese pago: una fila cancelada no se vuelve a mirar. Ahora la baja **cierra el enlace en Rebill** antes de marcar la fila (`closeLink` en `billing-rebill.ts`), y después busca una vez un pago que pudiera haber entrado en el instante anterior al cierre; si lo encuentra, anota lo pagado y corta el cobro. Si Rebill no cierra el enlace, responde 503 y no dice que canceló.
  - **Cómo se cierra, visto en el modo de prueba:** `PATCH /v3/payment-links/{id}` con `{"archive": true}` y nada más (lo que se manda reemplaza lo que el enlace tiene, y su `metadata` lleva la referencia de la fila). La respuesta muestra el enlace como estaba, todavía `active`; recién la lectura siguiente da 404, y por eso el worker lo vuelve a leer para saber que cerró. La documentación dice que un enlace archivado se sigue pudiendo leer: no es así. Su página dice "Payment link not found". La otra forma, `{"status": "expired"}`, también cierra (la página dice "Payment link expired") pero deja el enlace igual a uno pagado, y el worker lo tomaría por un pago que se está confirmando; por eso no se usa.
  - **Un enlace que Rebill ya no tiene** se trata como uno que terminó: el worker busca su pago antes de soltar la fila. Así, una baja que cerró el enlace y no pudo buscar (503) no deja a nadie en "confirmando": al reintentar la baja, o al pedir otro enlace, busca y sigue.
  - **Visto contra el modo de prueba:** un enlace pedido y cancelado sin pagar quedó cerrado en Rebill (404 al leerlo y "not found" en su página), y el pedido siguiente dio un enlace nuevo. **Una página de pago que ya estaba abierta antes de la baja tampoco cobra:** con el formulario cargado, se canceló y después se apretó "Subscribe" con los datos de prueba; la página pasó a "Payment link expired", Rebill anotó un pago `rejected` sin suscripción y la fila siguió `cancelled`. **Sin ver ahí:** el pago que entra en el instante del cierre (tiene pruebas contra el Rebill simulado). **Solo visto en el modo de prueba:** al prender el cobro hay que repetir la baja de un pago sin pagar con la clave real (`docs/DEPLOY.md`); si el modo real leyera un enlace archivado, como dice la documentación, esa baja respondería 503.
- **La página** vuelve a preguntar sola cada cinco segundos durante setenta segundos cuando la persona vuelve de pagar, para pasar el minuto en que el worker le pregunta a Rebill; después queda el botón "Volver a mirar". Pasada la semana, la cuenta ya no pregunta sola, pero el botón de retomar el pago sí lo hace antes de dar otro enlace.

### 3.4 Recorrido con Mercado Pago

1. La persona elige "Suscribirme con Mercado Pago" y confirma el email de su cuenta de Mercado Pago, que puede no ser el de Ciutatis (si no coincide, Mercado Pago rechaza el pago).
2. El worker crea una suscripción sin plan en estado `pending` (`POST /preapproval`), con el monto, `ARS`, frecuencia mensual, `back_url` y un `external_reference` que es el id de nuestra fila. Ese campo no puede llevar datos personales.
3. La persona elige el medio de pago en el `init_point`. La suscripción pasa a `authorized`.
4. Llegan `subscription_preapproval` y `subscription_authorized_payment`. Traen solo un id: el worker verifica la firma y consulta `GET /preapproval/{id}` y `GET /authorized_payments/{id}`.
5. Una suscripción que queda `pending` más de tres meses la cancela Mercado Pago.

Dos cosas de Mercado Pago que hay que probar con cuentas de prueba antes de escribir contra ellas, porque la documentación no las deja claras: si los webhooks de suscripciones se configuran desde el panel de la aplicación, y el texto exacto que se firma en `x-signature`.

### 3.5 Baja, cambios de medio y fallas de cobro

- **Baja desde la cuenta, en un clic.** El worker cancela en el proveedor (`PATCH /v3/subscriptions/{id}` con `cancelled`, o `PUT /preapproval/{id}` con `cancelled`). El acceso sigue hasta el final del mes pago.
- **Cobro rechazado.** Los dos proveedores reintentan. Mientras reintentan, la persona conserva el acceso tres días después de la fecha paga. Después lo pierde hasta que el cobro entre.
- **Devolución, contracargo o arrepentimiento.** El acceso termina en el momento: `paid_until` pasa a ser la fecha del aviso. El arrepentimiento dentro de los diez días cancela la suscripción y devuelve el cobro completo. La devolución la hace Jorge desde el panel del proveedor; el worker solo la registra cuando llega el aviso.
- **Una sola suscripción viva por persona.** Quien tiene una suscripción activa o con cobro pendiente, en cualquiera de los dos medios, no puede empezar otra: para cambiar de medio primero da de baja la que tiene. Un intento que quedó sin pagar se reutiliza en vez de crear otro, y la base no acepta dos pagos empezados de la misma persona (migración `0017`): si dos pedidos llegan en el mismo instante, uno solo crea el enlace.
- **Borrar la cuenta** cancela primero la suscripción en el proveedor. Cómo, en [BAJA-DE-CUENTA.md](BAJA-DE-CUENTA.md).
- **Cambio de precio.** En Mercado Pago se actualiza cada suscripción (`PUT` con `auto_recurring.transaction_amount`). En Rebill hay que probar en sandbox si editar el plan cambia las suscripciones que ya existen.

## 4. Datos

Migraciones `0015_account_subscriptions.sql`, `0016_billing_events.sql` y `0017_account_subscriptions_open.sql`, en `packages/db-cloudflare`. Las tres están **aplicadas en la base de producción desde el 2026-12-31**. Cuando se aplicó la `0017` la tabla no tenía filas. La `0018_user_keep_while_charged.sql` (la regla que no deja borrar a una persona con una suscripción que cobra, más abajo) se aplica con el deploy del cambio que la trae: está aplicada cuando `wrangler d1 migrations list ciutatis-db --remote` no muestra ninguna por aplicar.

**`account_subscriptions`** (construida): una fila por intento de suscripción de una persona.

| Columna | Qué guarda |
|---|---|
| `id` | Id propio. Es el `external_reference` de Mercado Pago |
| `user_id` | La persona. Borrarla borra la fila, y la base no deja borrarla mientras una fila suya esté `pending`, `active`, `past_due` o `paused` |
| `provider` | `rebill` o `mercadopago` |
| `checkout_ref` | Id del enlace de pago de Rebill o de la `preapproval` de Mercado Pago |
| `provider_subscription_id` | Id de la suscripción en el proveedor, cuando existe |
| `status` | `pending`, `active`, `past_due`, `paused`, `cancelled` |
| `paid_until` | Hasta cuándo está pago: la fecha del próximo cobro que dice el proveedor |
| `amount_cents`, `currency` | Lo que se pactó, en centavos, cuando el proveedor lo dice, para mostrarlo en la cuenta |
| `test` | La fila se hizo con el modo de prueba del proveedor. Solo da acceso en un worker que está en modo de prueba |
| `created_at`, `updated_at`, `cancelled_at` | Fechas |

La base misma rechaza una segunda suscripción que cobre o pueda volver a cobrar (`active`, `past_due` o `paused`) de la misma persona (las del modo de prueba se cuentan aparte), un proveedor o un estado que no sean los de la tabla, y dos filas con el mismo enlace o la misma suscripción del proveedor. Desde la migración `0017` rechaza también un segundo pago empezado de la misma persona: una fila `pending` que todavía no tiene suscripción del proveedor. Sin eso, dos pedidos simultáneos creaban dos enlaces de pago, y quien pagaba los dos recibía dos cobros.

**`billing_events`** (construida): un aviso por fila, con `provider` y el id del aviso (`webhook.logId` en Rebill) como clave. Sirve para no procesar dos veces el mismo aviso y para auditar. Guarda el evento, la fecha, el id del pago o la suscripción, la fila nuestra y qué se hizo; no guarda el cuerpo, que trae datos de la tarjeta y del pagador. La fila se escribe después de procesar el aviso: si algo falla a mitad, Rebill lo manda de nuevo. Se borran solas a los 90 días.

**Quién tiene acceso** (`hasAccess` en `workers/economy/src/entitlement.ts`): la persona con una fila cuyo `paid_until` todavía no pasó, sea cual sea su estado salvo `pending`. Así quien se da de baja conserva lo que pagó. Una fila `active` tiene además un día después de `paid_until`: esa fecha es el momento en que el proveedor cobra la renovación, y el aviso del cobro llega después, así que sin ese día todo el que paga quedaría afuera en cada renovación hasta que llegue su aviso. Una fila `past_due` tiene tres días, mientras el proveedor reintenta. Es una consulta por `user_id`.

**El cupo no está en la base.** Las corridas del día y del mes de cada persona las cuenta un Durable Object de la misma clase que ya lleva el tope diario (`DecideBudget`), una instancia por persona. Guarda dos números y ningún dato de la persona.

La tabla no guarda números de tarjeta, documento ni domicilio: eso queda en el proveedor. Pertenece a la persona y no a una compañía, igual que los paneles guardados. Eso pide cambiar una regla del repositorio (decisión 8): el cambio está en `rules/company-scope-exceptions.mdc`, con el visto bueno de Jorge del 2026-12-31.

Borrar a la persona borra sus filas. Si eso pasa con una suscripción que cobra, el cobro sigue en el proveedor y ya no queda con qué encontrarlo. Por eso la base lo rechaza (migración `0018`, disparador `user_keep_while_charged`): un `DELETE` sobre `user` falla mientras la persona tenga una fila `pending`, `active`, `past_due` o `paused`, sea de prueba o no, y vale igual para el código y para un borrado a mano. Se destraba cancelando: `POST /api/economy/me/subscription/cancel` corta el cobro en Rebill, cierra el enlace de un pago empezado y sin pagar, y recién entonces deja las filas en `cancelled`. La baja de cuenta cancela antes de borrar: el worker de cuentas le pide a este `POST /api/economy/me/leave`, que corre esa misma cancelación para las filas del modo en que cobra y responde 409 si queda abierta una que no puede cancelar. Si algo falla, la base frena el borrado (sección 7).

## 5. Dónde va el código

Todo en `workers/economy`, que es donde están los modelos, la base y la consulta de sesión:

| Archivo | Qué hace | Estado |
|---|---|---|
| `src/entitlement.ts` | La puerta: de dónde viene el pedido, quién es y qué pagó | Construido |
| `src/quota.ts` | El cupo por persona, del día y del mes | Construido |
| `src/app.ts` | `modelRoute` pregunta el acceso antes de leer el mensaje | Construido |
| `src/paid.test.ts` | Las pruebas de todo lo anterior, sobre las migraciones reales | Construido |
| `src/billing.ts` | Rutas `/api/economy/me/subscription` (ver, empezar con `POST`, cancelar con `POST /cancel`), con `signedIn` y `writesFromHere` como los paneles, y la única función que hace que una fila diga lo que dice Rebill | Construido |
| `src/billing-rebill.ts` | Lo propio de Rebill: crear, leer y cerrar el enlace, leer el pago y la suscripción, buscar la suscripción de una fila, cancelar, verificar la firma | Construido |
| `src/billing-webhooks.ts` | `POST /api/economy/billing/rebill`. Sin sesión: la firma es la credencial | Construido para Rebill |
| `src/billing.test.ts` | Las pruebas del cobro, con un Rebill simulado detrás de `fetch` y las migraciones reales | Construido |
| `src/billing-mercadopago.ts` | Lo propio de Mercado Pago, y `/billing/mercadopago` | Pendiente |

**Lo que hacen las rutas de la suscripción:**

- `GET /api/economy/me/subscription` dice qué tiene la persona: la suscripción (estado, hasta cuándo está pago, monto), si tiene acceso, si hay un pago empezado y con qué medios puede pagar. Funciona también con el cobro apagado. Con el cobro prendido, cuando hay una renovación o un primer pago que ningún aviso confirmó (sección 3.3, punto 6), responde con lo que dice la tabla, avisa con `refreshing` que le está preguntando a Rebill, y le pregunta después de responder: lo que Rebill diga queda en la tabla para la mirada siguiente. Así la cuenta nunca espera a Rebill, que entre todas las consultas puede tardar medio minuto. Si Rebill no contesta, no cambia nada.
- `POST` empieza: pide sesión, email verificado y que el pedido salga de una página del sitio. Responde la dirección de la página de pago de Rebill. Quien vuelve a pedir antes de pagar recibe el mismo enlace mientras Rebill lo acepte. Cuando el enlace terminó, el worker busca en Rebill si se pagó: quien ya pagó recibe 409 `already-subscribed` (o 409 `payment-confirming` si Rebill todavía no muestra la suscripción), igual que quien ya tiene una suscripción; si Rebill no contesta, 503 y ningún enlace nuevo. Si otro pedido de la misma persona está creando su enlace en ese instante, responde 409 `checkout-starting` y no crea un segundo enlace; pedido de nuevo unos segundos después, devuelve el enlace que ya hay. Un pago empezado que nunca recibió su enlace se descarta al minuto. Cinco intentos cada diez minutos por persona.
- `POST /cancel` corta los cobros en Rebill y después marca la fila. De un pago empezado y sin pagar cierra el enlace, para que nadie lo pague después. Si Rebill no responde, responde 503 y no dice que canceló. Diez pedidos cada diez minutos por persona. Es el único límite del worker que no rechaza cuando el contador no responde: quien no puede darse de baja sigue pagando. En ese caso el worker cuenta en su propia memoria, que es un límite más flojo (cada copia del worker lleva su cuenta) pero no deja la baja sin límite.
- Si alguien paga dos enlaces, la segunda suscripción se cancela sola en Rebill y queda anotada en el registro del worker para devolverle el cobro a mano.
- Una devolución total o un contracargo cortan el acceso en el momento y cancelan la suscripción.

**El modo de prueba no abre producción.** Rebill tiene una sola API: lo que cambia es la organización de la clave, y los ids de la de prueba empiezan con `test_`. `BILLING_MODE` dice cuál usa el worker. En `"test"` solo acepta el plan y los objetos `test_`, y una fila hecha así lleva `test = 1`: la puerta la ignora salvo en un worker que también está en `"test"`. Sin `BILLING_MODE`, que es como queda `wrangler.toml`, no se cobra nada y las rutas que cobran responden 404.

**La puerta en `modelRoute`**, en este orden. Cada paso que no pasa responde sin llamar a ningún modelo:

| Paso | Qué mira | Si no pasa |
|---|---|---|
| 1 | `ECONOMY_DECIDE_ENABLED` | 404, como hoy. No consulta la sesión ni la tabla |
| 2 | El pedido viene de una página del sitio | 403, `reason: "origin"` |
| 3 | La sesión | 401, `reason: "signed-out"` |
| 4 | Se pudo consultar la sesión | 503, `reason: "session-unavailable"`. Nunca pasa por las dudas |
| 5 | La página la abrió la misma persona de la sesión | 403, `reason: "other-person"` |
| 6 | Se pudo leer la tabla | 503, `reason: "subscription-unavailable"` |
| 7 | Tiene acceso (sección 4) | 402, `reason: "subscription-required"` |

Con acceso, tres límites, y solo cuando hay que correr un modelo (una respuesta guardada no cuesta nada):

- **Ventana de diez minutos por persona,** no por IP: 429 con `reason: "rate-limit"`.
- **Cupo de la persona,** del día y del mes: 429 con `reason: "user-quota"` y `period` (`day` o `month`). Las corridas de una decisión se toman todas o ninguna.
- **Tope diario del worker,** que sigue como techo de todo: 429 con `reason: "daily-cap"`. Si rechaza, a la persona se le devuelven las corridas que no se hicieron.

`ECONOMY_DECIDE_PAID` dice si la puerta está puesta. Solo el valor `"false"` la saca: con cualquier otro, o sin la variable, el worker no llama a un modelo para quien no pagó. Los dos cupos valen 0 si faltan.

**Lo que no se construyó: el tope del worker que crece con los suscriptores** (sección 2.3). `ECONOMY_DECIDE_DAILY_CAP` sigue en 0 y fijo. Hacerlo crecer solo sería prender Workers AI desde el código, y eso es la decisión 7.

**En la página** (construido el 2026-12-30, en `apps/landing/app/economy/`, con pruebas; no se miró en un navegador):

- **El chat** (`model.ts`, `Chat.tsx`) manda los pedidos al modelo con la sesión y con la persona que la página tiene a la vista. Si la puerta responde 401 o 402, la respuesta del chat dice que la leyó el vocabulario fijo y por qué, con un enlace a la cuenta: "Iniciar sesión" o "Ver la suscripción". Después de un no, la página no vuelve a preguntarle al worker por esa persona durante dos minutos. El cupo propio agotado (429 `user-quota`) tiene su texto, del día o del mes. Todo esto corre solo si la página se construye con `NEXT_PUBLIC_ECONOMY_DECIDE_ENABLED=true`; hoy está en `false` y el chat no llama a nada.
- **La cuenta** (`MySubscription.tsx`, `subscription-api.ts`, `subscription-copy.ts`) suma el bloque "Suscripción" arriba de "Mis paneles": la oferta con el botón que lleva a la página de Rebill, el pago que se está confirmando (sin botón para pagar de nuevo), la suscripción activa con la fecha de renovación y el monto que informa Rebill, la baja con una pregunta antes, y lo que queda después de cancelar. Lee `?subscription=approved|rejected|pending` al volver de Rebill, lo saca de la dirección y no lo toma como prueba de pago: muestra lo que dice el worker. Cuando el worker avisa que le está preguntando a Rebill (`refreshing`), el bloque vuelve a leer solo siete veces, cada cinco segundos. **No dibuja nada** si el worker no tiene las rutas o no sabe cobrar (`available` vacío), que es lo que pasa en producción hoy.
- Los textos no dicen el precio: antes de suscribirse lo muestra la página de Rebill, y después el bloque muestra el monto que Rebill informa. No se muestra el medio de pago.
- Si se prende el cobro con los modelos apagados, el bloque ofrecería algo que no anda: `BILLING_MODE` y los modelos se prenden juntos.

**Configuración** (`wrangler.toml`, sin secretos). Ya están: `ECONOMY_DECIDE_PAID` (`"true"`), `ECONOMY_DECIDE_USER_DAILY` (`"600"`) y `ECONOMY_DECIDE_USER_MONTHLY` (`"3300"`), en corridas. Para cobrar faltan `BILLING_MODE` (`"live"`, o `"test"` contra la organización de prueba) y `REBILL_PLAN_ID`: no están en `wrangler.toml` a propósito, porque todavía no hay plan de producción. El precio no es una variable: es el del plan en Rebill.

**Secretos** (`wrangler secret put`, nunca en el repositorio ni en un chat): `REBILL_API_KEY` (la clave privada `sk_`), `REBILL_WEBHOOK_SECRET` (`whsec_`, se muestra una sola vez), `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET`. Sin los dos de Rebill, el plan y el modo, las rutas de cobro responden 404: sin el secreto de los avisos nadie podría decir que alguien pagó, así que tampoco se manda a nadie a pagar.

## 6. Quién cobra: The Hipster Cloud S.A.

Quien vende y factura es The Hipster Cloud S.A., responsable inscripto en IVA. Este repositorio es público, así que la ficha de la sociedad tomada de Google Drive (CUIT, forma jurídica, actividad, representante, banco y el domicilio a confirmar) no está acá: quedó en `workfiles/monetizacion/THC-y-cuentas.md`, que no entra en git. Lo que la página tenga que publicar (razón social, CUIT y domicilio al pie de los términos) se copia de ahí cuando esté confirmado.

Lo que hay que resolver con el estudio contable antes de cobrar el primer peso. Son puntos a confirmar, no un dictamen:

- **Factura.** A un consumidor final le corresponde factura B electrónica de THC por cada cobro. Hay que ver si Rebill o Mercado Pago la emiten o si hay que emitirla aparte (a mano al principio, o con el servicio de facturación de ARCA).
- **Precio publicado.** El precio que se muestra es el final, con IVA.
- **Botón de baja y botón de arrepentimiento.** Los servicios contratados por internet tienen que ofrecer la baja por el mismo medio y un botón de arrepentimiento visible, con diez días para revocar. El diseño ya trae la baja en un clic; falta el texto legal y el enlace en la página.
- **Términos y condiciones** de la suscripción, con la razón social, el CUIT y el domicilio de THC al pie.
- **Ingresos Brutos** y las retenciones que hagan los procesadores.

## 7. Pasos

1. Decidir lo de la sección 9.
2. Terminar el alta de Rebill. El plan de prueba ya está creado.
3. Migración `0015`, la tabla de acceso y la puerta en `modelRoute`, con pruebas. **Construido el 2026-12-30**, sin ningún proveedor. **La migración está aplicada en la base de producción desde el 2026-12-31**, junto con la `0016`.
4. Rebill en sandbox de punta a punta: enlace, pago con tarjeta de prueba, webhook, renovación y baja. **El código está construido el 2026-12-30** (migración `0016`, rutas de suscripción y webhook, con pruebas contra un Rebill simulado). **Contra el modo de prueba real están probados dos tramos:** el cliente del worker creó un enlace de pago del plan de prueba y lo volvió a leer, con la clave de prueba guardada en 1Password y entregada en memoria (`op run`), sin escribirla en disco; y se pagó ese enlace en la página de Rebill con los datos de prueba que la propia página completa, una vez aprobado y una vez rechazado, y el cliente del worker leyó bien la suscripción y el pago reales (sección 3.3). También se adelantó una renovación, que se aprobó, y se dio la baja con el cliente del worker. El orden de la renovación y el segundo enlace de quien ya pagó quedaron resueltos en el código (sección 3.3). **Los avisos firmados por Rebill también están probados** (2026-12-30): se creó el webhook de prueba por la API, con su secreto guardado en 1Password sin mostrarlo, apuntando a un receptor local que corre el código del worker en modo de prueba detrás de un túnel con nombre, sin tocar producción; un primer pago, una renovación adelantada y una baja llegaron firmados y dejaron la fila como corresponde (sección 3.3). El webhook y el túnel de esa prueba se borraron al terminar. **La recuperación de un primer pago cuyos avisos se pierden también está construida y vista** (2026-12-30, sección 3.3): sin webhook creado, un pago de prueba se unió solo a su fila, y una baja sin avisos frenó el cobro en Rebill. **Falta el resto:** la renovación rechazada, la devolución y el contracargo.
5. Bloque "Suscripción" en la cuenta y oferta en el chat. **Construido el 2026-12-30** (sección 5), con pruebas y sin verlo en un navegador. No muestra nada con el cobro apagado.
6. Mercado Pago con cuentas de prueba, sobre la misma tabla.
7. Textos legales, factura y botón de arrepentimiento.
8. Claves de producción, webhooks de producción y un cobro real de prueba hecho por Jorge.
9. Prender los modelos, si Jorge lo decide.

**Condiciones antes de cobrar en serio** (`BILLING_MODE=live`), de la revisión del código del cobro del 2026-12-31:

- **Baja de cuenta.** Una cuenta con una suscripción que cobra, o con un pago empezado que todavía se puede pagar, no se puede borrar: la base lo rechaza hasta que esté cancelada en Rebill (migración `0018`, sección 4). Vale también para un borrado a mano. La `0018` está aplicada en producción desde el 2026-12-31. La baja de cuenta ([BAJA-DE-CUENTA.md](BAJA-DE-CUENTA.md)) cancela antes de borrar las filas del modo en que cobra el worker; con una fila hecha en el otro modo (prueba o real) responde que no puede, y hay que cancelarla con las claves de ese modo. Antes de cobrar en serio no tiene que quedar en producción ninguna fila de prueba abierta (`test = 1` y un estado que no sea `cancelled`): el worker en modo real no la ve y su baja no la puede cerrar. Hoy no hay ninguna, porque producción nunca corrió en modo de prueba. Se decidió el 2026-12-31 que alcanza con ese control a mano, que está en `docs/DEPLOY.md`: la baja no cierra filas del otro modo.
- **Comprobar en producción las llamadas a Rebill que su documentación no describe** y que solo se vieron en el modo de prueba: la búsqueda de suscripciones y el cierre de un enlace. El paso está en `docs/DEPLOY.md`.

Quedaron resueltos en el código el 2026-12-31, con pruebas: el doble enlace de dos pedidos simultáneos (índice único, migración `0017`, aplicada ese día), el límite de pedidos en la baja, y la cuenta que esperaba a Rebill para responder. De la revisión de ese arreglo se resolvieron dos puntos más: la baja ya no se cierra cuando el contador del límite no responde, y la página relee durante 35 segundos en vez de 10.

Quedan anotados, sin cambiar, dos puntos menores de esa revisión. La inserción del pago empezado ignora cualquier choque de unicidad y no solo el del índice nuevo; hoy ningún otro índice puede chocar ahí. Y si la fila de un pago empezado desaparece después de que Rebill creó el enlace, ese enlace queda sin cerrar en Rebill: no se le entrega a nadie y vence en un día.

## 8. Estado de las cuentas el 2026-12-30

El detalle de cada cuenta no está en este repositorio, que es público: quedó en `workfiles/monetizacion/`, que no entra en git. En resumen:

- **Rebill, la sociedad.** La organización es la de The Hipster Cloud S.A. Cobra como sociedad argentina.
- **Rebill, el alta.** No está terminada. Hasta que lo esté no hay claves de producción.
- **Rebill, el modo de prueba.** Tiene un plan creado el 2026-12-30 por pedido de Jorge: "Ciutatis Plus", $ 16.500 por mes en pesos, con renovación automática. Tiene además lo que dejaron las pruebas: enlaces de pago, pagos y suscripciones de prueba (canceladas). El webhook de prueba, su túnel y su dirección temporal se borraron al terminar. Hay una clave de prueba.
- **Mercado Pago.** No se creó nada. Hace falta una cuenta de Mercado Pago a nombre de THC: la suscripción no se cobra en una cuenta personal.
- **Domicilio de THC.** Antes de publicarlo en los términos conviene tener una constancia de ARCA vigente.
- **Claves.** Las claves privadas de producción las carga Jorge con `wrangler secret put`, para que no pasen por un chat ni por una captura.

## 9. Decisiones

1. **Medios de cobro:** ¿opción A (Rebill y Mercado Pago directo), B o C?
2. **Precio:** ¿$ 16.500 finales con IVA, revisado a mano? ¿O los 10 dólares son netos de IVA (serían $ 19.965)?
3. **Cuenta de Mercado Pago:** ¿existe una de THC, o hay que abrirla?
4. **Qué es pago:** ¿solo los modelos del chat de economía, como propone la sección 2.1?
5. **Cupo:** ¿3.300 corridas de modelo por mes y 600 por día por persona, con el tope del worker en 330 por suscriptor activo?
6. **Factura:** ¿quién la emite y cómo, al arrancar?
7. **Prender Workers AI en producción** cuando la puerta de pago esté desplegada y probada. Hoy está apagado por decisión de Jorge y este diseño no lo cambia.
8. **Cambiar `rules/company-scope-exceptions.mdc`.** La tabla nueva es de la persona y no de una compañía, así que hay que sumarla a la lista de excepciones en el mismo PR. Esa regla decía que una excepción no puede cambiar lo que alguien tiene permitido hacer, y esta sí lo cambia: da acceso a los modelos. El cambio ya está escrito en la regla, tal cual: la suscripción habilita una función paga del sitio público para la propia persona y no da ninguna autoridad sobre datos de otros ni sobre una compañía. Con el cobro, la regla dice además quién escribe qué: la persona puede empezar un pago y cortar sus cobros, y la fecha paga sale solo de lo que responde el proveedor. **Aprobado por Jorge el 2026-12-31**; el cambio está en `main`.