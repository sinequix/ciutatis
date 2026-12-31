# Baja de cuenta: qué pasa con los pedidos y los aportes

Fecha: 22 de diciembre de 2026. Estado: **para decidir. La baja de cuenta no está construida.** Lo único construido es una regla de la base (migración `0018`, del 2026-12-31): no deja borrar a una persona con una suscripción que cobra.

Completa la sección 8.5 de [PROPUESTA-GUARDAR-COMPARTIR.md](PROPUESTA-GUARDAR-COMPARTIR.md). Hoy una persona no puede borrar su cuenta. Los paneles guardados se borran con ella. Falta decidir qué pasa con lo que ya le mandó a una institución o aportó al archivo público.

## Recomendación

- **Pedidos:** el pedido queda y la persona deja de figurar en él.
- **Aportes:** se borra el registro que une a la persona con el documento. El documento queda.
- **Cuenta:** se borra todo.

Así la institución no pierde el expediente que está trabajando ni el público el seguimiento, y nadie puede llegar a la persona desde Ciutatis.

## Dónde hay datos de la persona

| Lugar | Qué guarda | Con la baja recomendada |
| --- | --- | --- |
| `user`, `account`, `session` y su copia en KV | Nombre, email, hash de la contraseña, sesiones | Se borra |
| `verification` | Enlaces de un solo uso con el id de la persona | Se borra |
| `public_requests` | `owner_user_id`, `contact_name`, `contact_email` | Quedan vacíos |
| `public_requests` | Título, resumen y descripción públicos, ya pasados por el filtro de datos personales | Quedan |
| Pedido interno de la institución: descripción | **Copia del nombre y el email de contacto**, más el texto original sin filtrar | Se sacan las dos líneas de contacto. El texto queda |
| Pedido interno de la institución: título y `created_by_user_id` | Título original e id de la persona | El id queda vacío. El título queda |
| Comentarios del pedido | Texto e id de quien escribió | El id queda vacío. El texto queda |
| `public_contributions` | Id de la persona, nombre del archivo, huella y fecha | Se borra la fila |
| `account_subscriptions` (desde el 2026-12-30, ver [PROPUESTA-MONETIZACION.md](PROPUESTA-MONETIZACION.md)) | Proveedor, id del enlace de pago y de la suscripción en el proveedor, estado, hasta cuándo está pago y monto. `billing_events` guarda qué aviso del proveedor se procesó y sobre qué fila, sin el cuerpo | Se borran con la persona. **Antes hay que cancelar la suscripción en el proveedor** (lo hace `POST /api/economy/me/subscription/cancel`, que también cierra el enlace de un pago empezado y sin pagar): si no, el cobro sigue, o alguien paga ese enlace, y no queda con qué encontrarlo. Desde la migración `0018` la base lo exige: no deja borrar la fila de `user` mientras la persona tenga una fila `pending`, `active`, `past_due` o `paused`. La baja de cuenta tiene que cancelar primero y, si Rebill no contesta, decirle a la persona que no se pudo y no borrar nada. En Rebill quedan el cliente, su email y sus pagos: borrarlos ahí es un paso aparte |
| Superparser, servicio aparte | El documento | Queda |

Lo que más fácil se pasa por alto es el pedido interno. Vaciar solo las columnas de `public_requests` dejaría el nombre y el email escritos en la descripción que ve la institución.

## Lo que hay que decidir

### 1. ¿Qué pasa con los pedidos?

| Opción | A favor | En contra |
| --- | --- | --- |
| **A. Quedan sin la persona (recomendada)** | La institución conserva el expediente y el enlace público sigue andando | La persona puede haber escrito datos suyos en el texto |
| B. Se borran | No queda nada | Desaparece un reclamo que quizá ya tiene respuesta, y con él lo que hizo la institución |
| C. Quedan los abiertos y se borran los cerrados | Protege lo que está en trámite | Es difícil de explicar, y lo cerrado es lo que sirve para rendir cuentas |

Con A, la institución ya no puede contactar a la persona. El diálogo de baja tiene que decirlo y mostrar cuántos pedidos abiertos hay.

### 2. ¿Y si la persona puso sus datos en el texto del pedido?

El filtro tapa datos en la versión pública, no en la interna. Recomiendo ofrecer en el mismo diálogo "También quiero que borren el texto de mis pedidos", que reemplace el título, la descripción y los comentarios de la persona por "Texto retirado a pedido de quien lo escribió", en la versión interna y en la pública (`public_request_updates` guarda la copia pública de cada comentario).

### 3. ¿Y los documentos aportados?

Recomiendo que queden. Son documentos públicos y otra persona pudo aportar el mismo: la huella detecta los repetidos. El nombre del archivo está en la fila que se borra. No verifiqué si Superparser guarda también el nombre del archivo o quién lo subió: hay que mirarlo antes de construir.

### 4. ¿La baja es inmediata?

Recomiendo que sí, con la contraseña pedida de nuevo. Un plazo para arrepentirse obliga a guardar los datos que la persona pidió borrar. La propuesta anota 5 días hábiles como plazo legal para una supresión.

### 5. ¿Quién no puede darse de baja sin ayuda?

Quien tiene un rol o una membresía en una institución. Su nombre figura en decisiones que hay que poder rastrear. La página lo deriva a quien administra la institución.

## Fuera de este alcance

- Los respaldos de la base conservan los datos hasta que vencen. Hay que decirlo en la política de privacidad, con el plazo real.
- Sentry recibe datos de quienes visitan el sitio (`sendDefaultPii` está activado). Tiene su propio plazo de retención.
- El plazo legal y el criterio de "queda sin la persona" los tiene que confirmar un abogado.
