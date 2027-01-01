# Baja de cuenta: qué pasa con los pedidos y los aportes

Fecha: 22 de diciembre de 2026, actualizado el 1 de enero de 2027. Estado: **en producción desde el 1 de enero de 2027.** Las cinco decisiones se tomaron el 2026-12-31, todas por la opción recomendada. La regla de la base que no deja borrar a una persona con una suscripción que cobra (migración `0018`) está en producción desde ese día.

Completa la sección 8.5 de [PROPUESTA-GUARDAR-COMPARTIR.md](PROPUESTA-GUARDAR-COMPARTIR.md).

## Qué hace

Una persona borra su cuenta desde la página de cuenta, con su contraseña, y la cuenta se borra en el momento.

- **Cuenta:** se borra todo lo que cuelga de ella: sesiones, contraseña, paneles guardados, enlaces compartidos, nombre público y suscripción.
- **Pedidos:** quedan en la institución y dejan de decir de quién son. Si la persona lo pide, también se reemplaza su texto.
- **Aportes:** el documento queda. Se borra la fila que une a la persona con él.
- **Quien tiene un rol o una membresía en una institución** no puede borrarse desde ahí: la página lo manda a quien administra la institución.

Así la institución no pierde el expediente que está trabajando ni el público el seguimiento, y nadie puede llegar a la persona desde Ciutatis.

## Cómo corre

Dos rutas del worker de cuentas (`ciutatis-admin-api`):

- `GET /api/public/auth/delete-account` dice si la cuenta puede borrarse desde ahí y cuántos pedidos, pedidos abiertos y aportes deja. La página lo muestra antes de pedir la contraseña.
- `POST /api/public/auth/delete-account`, con `password` y `withdrawText`, borra.

El orden de la segunda es lo que importa:

1. Sesión y contraseña. Los intentos se cuentan por cuenta (5 contraseñas mal en 15 minutos) y por conexión. Antes de una contraseña correcta no se le pide nada a nadie.
2. Con rol o membresía, responde 409 (`needs_admin`) y no sigue.
3. Le pide al worker de economía que cierre lo que solo él alcanza: `POST /api/economy/me/leave`, por un enlace de servicio, con la cookie de la persona. Ese worker corta el cobro en Rebill con la misma lógica de `/cancel`, y borra del bucket los números de los enlaces compartidos. Antes de cortar nada mira si hay una fila abierta que no puede cancelar (de otro modo o de otro proveedor): si la hay responde 409 y no toca Rebill. Si no contesta 200, no se borra nada. La ruta no hace nada que la persona no pueda hacer ya desde su cuenta, de a una cosa por vez: por eso alcanza con la sesión.
4. Saca el id de la persona de los manifiestos de sus aportes pendientes en R2.
5. Un solo lote en la base: o pasa todo, o no pasa nada. La fila de la cuenta va última; si la base la rechaza por una suscripción abierta, lo anterior tampoco pasó y la respuesta es 409 (`subscription_open`).
6. Borra las copias de las sesiones en KV y la cookie.

Los pasos 3 y 4 se pueden repetir sin daño. Si el paso 5 falla después de ellos, la persona queda con la cuenta abierta, la suscripción cancelada y los enlaces cerrados, y puede volver a intentar. El diálogo se lo dice: la cuenta sigue abierta, y lo que ya se canceló y se cerró no vuelve atrás. Cuando el que no contesta es el worker de economía, dice que puede que ya estén cancelados y cerrados, porque no se sabe hasta dónde llegó. En esos casos el diálogo conserva la contraseña tipeada; solo la vacía cuando la respuesta es que la contraseña está mal.

### El lote

El lote del paso 5 es uno solo a propósito. Partirlo en varios dejaría pedidos sin nombre, o con el texto ya retirado, en una cuenta que la base después se niega a borrar.

- **Tamaño:** no crece con la cantidad de pedidos. Las sentencias buscan los pedidos de la cuenta en el momento en que corren. La única sentencia por pedido es la que reescribe su descripción, y solo cuando hay algo de la persona que sacar de ahí: las líneas de contacto, o el texto si pidió retirarlo.
- **Límites de D1:** un lote cuenta como una sola consulta del worker, y cada sentencia tiene sus propios límites. El límite que queda es el tiempo: 30 segundos. No se probó contra D1 con una cuenta de miles de pedidos.

### Un pedido mandado mientras se borra la cuenta

El alta de un pedido escribe dos filas, una después de la otra, y la baja no la frena. Hay tres momentos posibles:

- **Las dos filas llegan después de que la baja leyó los pedidos y antes del lote.** El lote lo encuentra igual: le saca el dueño, el contacto y el id de la persona, y deja la entrada en el historial. La descripción se reescribe apenas termina el lote, porque un lote no puede leer. Si esa escritura falla, la cuenta ya está borrada: el error queda en el registro y esa descripción conserva lo que tenía.
- **Alguna de las dos filas llega después del lote.** Apenas escribe las dos, el alta mira si la cuenta sigue. Si no está, deja el pedido sin la persona ella misma: sin dueño, sin contacto, sin las líneas de contacto en la descripción, y con la entrada en el historial. El texto del pedido queda aunque la baja haya pedido retirarlo: el alta no sabe qué se pidió. Solo toca una fila que todavía nombra a la cuenta: un pedido que el lote sí encontró queda como el lote lo dejó. Este control corre solo para quien inició sesión.
- **El worker se corta entre escribir las filas y ese control.** No está cubierto. Es el mismo corte que hoy puede dejar un pedido a medio escribir.

Un comentario mandado en ese mismo instante no tiene este control: puede quedar con el id de la cuenta borrada como autor, y con su texto aunque la baja haya pedido retirarlo. El id ya no lleva a nadie.

## Dónde hay datos de la persona

| Lugar | Qué guarda | Con la baja |
| --- | --- | --- |
| `user`, `account`, `session` y su copia en KV | Nombre, email, hash de la contraseña, sesiones | Se borra |
| `verification` | Enlaces de un solo uso con el id de la persona | Se borra |
| `economy_panels`, `economy_shares`, `economy_profiles` | Paneles guardados, enlaces compartidos y nombre público | Se borran con la cuenta |
| Bucket de los enlaces compartidos (`shares/<id de la persona>/`) | Los números de cada enlace. El id de la persona está en el nombre de la carpeta | Se borran antes de la cuenta, también los archivos que ninguna fila nombra. Si el bucket no contesta, la cuenta no se borra |
| `public_requests` | `owner_user_id`, `contact_name`, `contact_email` | Quedan vacíos |
| `public_requests` | Título, resumen y descripción públicos, ya pasados por el filtro de datos personales | Quedan. Con `withdrawText` se reemplazan |
| Pedido interno de la institución: descripción | **Copia del nombre y el email de contacto**, más el texto original sin filtrar | Se sacan las dos líneas de contacto. El texto queda. Con `withdrawText` se reemplaza lo que está debajo de «Citizen report» |
| Pedido interno de la institución: título y `created_by_user_id` | Título original e id de la persona | El id queda vacío. El título queda. Con `withdrawText` se reemplaza |
| Comentarios del pedido | Texto e id de quien escribió | El id queda vacío. El texto queda. Con `withdrawText` se reemplaza, también su copia pública en `public_request_updates` |
| `public_contributions` | Id de la persona, nombre del archivo, huella y fecha | Se borra la fila |
| Manifiesto de un aporte pendiente, en R2 (`collaborate/pending/<id>/manifest.json`) | **Id de la persona**, nombre del archivo, título y notas | Se saca el id. Lo demás queda con el documento |
| `join_requests` | Id y email de quien pidió sumarse a una institución, y la dirección IP del pedido | El id y el email quedan vacíos. La IP queda. Un pedido sin aprobar que después se aprueba ya no le da la membresía a nadie |
| `account_subscriptions` (ver [PROPUESTA-MONETIZACION.md](PROPUESTA-MONETIZACION.md)) | Proveedor, id del enlace de pago y de la suscripción en el proveedor, estado, hasta cuándo está pago y monto. `billing_events` guarda qué aviso del proveedor se procesó y sobre qué fila, sin el cuerpo | Se borran con la cuenta, después de cancelar en Rebill. La base no deja borrar la fila de `user` mientras haya una fila `pending`, `active`, `past_due` o `paused` (migración `0018`). En Rebill quedan el cliente, su email y sus pagos: borrarlos ahí es un paso aparte |
| Contador de uso de los modelos, en el worker de economía (un objeto por persona, `person:<id>`) | Cuántas corridas hizo la persona en el día y en el mes | **Queda.** Son dos números que solo el id de la cuenta encuentra. `/me/leave` no los borra a propósito: esa ruta se puede pedir desde una página con la sesión sola, y borrarlos sería una forma de empezar de nuevo la cuota del día y del mes |
| Ventanas de límite de intentos, en el mismo worker (`rate:<ruta>:user:<id>`) | Las horas de los últimos intentos de la persona en cada ruta | Quedan. No tienen más que horas, y solo el id de la cuenta las encuentra |
| `activity_log`, `agent_wakeup_requests` | El id de la cuenta como autor de «creó un pedido» o «comentó», y los ids del pedido y del comentario. Ningún texto | **Queda.** Es el registro de lo que se hizo. Sin la cuenta, el id no lleva a nadie |
| Historial del pedido | Nada de la persona | Se agrega una entrada del sistema, «quien hizo el pedido borró su cuenta», para que la institución sepa por qué nadie contesta |
| Superparser, servicio aparte | El documento y su nombre de archivo. El worker nunca le manda quién lo subió | Queda. Hoy producción no lo usa: `SUPERPARSER_URL` está vacío y todo aporte va a R2 para revisión |

Lo que más fácil se pasa por alto es el pedido interno. Vaciar solo las columnas de `public_requests` dejaría el nombre y el email escritos en la descripción que ve la institución.

## Lo que se decidió

Las cinco el 2026-12-31, por la opción recomendada.

### 1. Los pedidos quedan sin la persona

| Opción | A favor | En contra |
| --- | --- | --- |
| **A. Quedan sin la persona (elegida)** | La institución conserva el expediente y el enlace público sigue andando | La persona puede haber escrito datos suyos en el texto |
| B. Se borran | No queda nada | Desaparece un reclamo que quizá ya tiene respuesta, y con él lo que hizo la institución |
| C. Quedan los abiertos y se borran los cerrados | Protege lo que está en trámite | Es difícil de explicar, y lo cerrado es lo que sirve para rendir cuentas |

La institución ya no puede contactar a la persona. El diálogo de baja lo dice y muestra cuántos pedidos abiertos hay. Abierto es todo pedido cuyo estado público no es `resolved` ni `closed`.

### 2. La persona puede pedir que se borre el texto de sus pedidos

El filtro tapa datos en la versión pública, no en la interna. El diálogo ofrece «También quiero que borren el texto de mis pedidos». Reemplaza el título, la descripción y los comentarios de la persona por «Texto retirado a pedido de quien lo escribió», en la versión interna y en la pública. Las líneas que el portal escribe arriba de la descripción (categoría, idioma, de qué página vino, lugar) quedan.

### 3. Los documentos aportados quedan

Son documentos públicos y otra persona pudo aportar el mismo: la huella detecta los repetidos. El nombre del archivo está en la fila que se borra, y queda en el manifiesto del documento.

### 4. La baja es inmediata

Con la contraseña pedida de nuevo. El campo le dice al navegador que no complete la contraseña guardada (`autocomplete="new-password"`): si la completara, un navegador abierto alcanzaría para borrar la cuenta. Es una indicación al navegador y no una traba: un gestor de contraseñas puede completar el campo igual si la persona se lo pide, y el navegador puede ofrecer ahí una contraseña nueva. No se probó todavía en un navegador. Un plazo para arrepentirse obliga a guardar los datos que la persona pidió borrar. La propuesta anota 5 días hábiles como plazo legal para una supresión.

### 5. Quien tiene un rol o una membresía no se da de baja sin ayuda

Su nombre figura en decisiones que hay que poder rastrear. La página lo deriva a quien administra la institución. Vale para una membresía en cualquier estado.

## Lo que no cubre

- **Los días pagos que quedaban.** Borrar la cuenta cancela la suscripción y la persona pierde lo que le quedaba del período pago. El diálogo lo dice. No hay reembolso.
- **Lo que otros escribieron.** Retirar el texto reemplaza lo que escribió la persona. Una respuesta de la institución que la cite queda como está.
- **Pedidos mandados sin cuenta.** Un pedido hecho con nombre y email de contacto, sin iniciar sesión, no pertenece a ninguna cuenta: la baja no lo toca aunque el email sea el mismo.
- **Una suscripción del otro modo.** Con una fila abierta hecha en modo de prueba, un worker en modo real no la puede cancelar y la baja responde 409. Que no quede ninguna antes de cobrar en serio es un control a mano de `docs/DEPLOY.md`.
- **Los datos en Rebill.** El cliente, su email y sus pagos quedan en Rebill.
- Los respaldos de la base conservan los datos hasta que vencen. Hay que decirlo en la política de privacidad, con el plazo real.
- Sentry recibe datos de quienes visitan el sitio (`sendDefaultPii` está activado). Tiene su propio plazo de retención.
- El plazo legal y el criterio de «queda sin la persona» los tiene que confirmar un abogado.
