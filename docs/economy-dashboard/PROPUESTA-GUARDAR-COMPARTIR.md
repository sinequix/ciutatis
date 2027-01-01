# Guardar y compartir en el panel de economía: propuestas

Fecha: 2026-12-21. Es la propuesta que se presentó para elegir, y el texto de abajo quedó como estaba ese día. Lo que está hecho lo dice la actualización.

Actualización del 2026-12-22: se eligió la opción "Recomendada".

- **Paso 1, las cuentas:** escrito y desplegado (configuración en `workers/api/README.md`). La baja de cuenta está decidida y escrita, sin desplegar: [BAJA-DE-CUENTA.md](BAJA-DE-CUENTA.md).
- **Paso 2, los paneles guardados (3.1 a 3.5):** escrito y desplegado el 2026-12-22. Cómo quedó está en [DESIGN.md](DESIGN.md), sección 6.4. La migración es `0013_economy_panels.sql` y no `0012`, que ya estaba usada. Trae una sola tabla, `economy_panels`, sin `draft_of`: perfiles y publicaciones llegan con el paso de compartir. Se sumó una ruta para deshacer el borrado.
- **Enlaces compartidos (sección 4):** escritos y sin desplegar. Cómo quedaron está en [DESIGN.md](DESIGN.md), sección 6.5. La migración es `0014_economy_shares.sql`. Es una foto y no hay modo en vivo. No tienen imagen de vista previa, diálogo por red, "Basado en un panel de…" ni pantalla de moderación. Las licitaciones y el perfil de vencimientos no se publican, porque sus archivos no guardan versiones anteriores.

Las citas `archivo:línea` valen para el commit `9b13d7b4f1`. Ese día otras sesiones estaban editando `dashboard.ts`, `Widgets.tsx` y `lib.ts`, así que en la copia de trabajo esas líneas ya se corrieron.

Las maquetas están en `workfiles/economy-consolidation/share/`. Esa carpeta no entra en git en esta máquina (la excluye el `.gitignore` global), así que no van a viajar con un commit de este documento:

| Archivo | Qué muestra |
|---|---|
| `a-barra.html` | La barra para quien no tiene cuenta y para quien ingresó |
| `b-guardar.html` | El diálogo de guardar y la lista "Mis paneles" |
| `c-compartir.html` | El diálogo de compartir, con la vista previa por red |
| `d-pagina-publica.html` | La página pública de un panel compartido |
| `e-imagenes.html` | Las imágenes: 1200×630, la variante para X, la cuadrada y la vertical |

## En corto

- **Recomiendo la opción "Recomendada" (sección 9):** cualquiera puede probar el panel, pero guardar, compartir y usar el modelo pago piden cuenta. Lo guardado se actualiza con los datos. Lo compartido es una foto con fecha.
- **Cada panel compartido tiene su URL** (`/es/economia/p/<id>`) y su imagen. El servidor dibuja la imagen con los datos publicados. El navegador no la sube, así que nadie puede publicar un número inventado con la marca de Ciutatis.
- **El formato por red es posible, con un límite:** una URL tiene un solo juego de etiquetas. Alcanza para X y para el resto, porque X tiene su propia etiqueta de imagen. WhatsApp necesita una segunda dirección (`/p/<id>/wa`), y hay que probarla en un teléfono antes de darla por buena.
- **Antes hay que arreglar las cuentas.** Hoy la sesión dura 24 horas, no se verifica el email y no se puede recuperar la contraseña.
- **Dos decisiones condicionan todo:** qué series se pueden publicar en una imagen (decisión 6 de `DESIGN.md`) y si la cuenta de Cloudflare pasa a Workers Paid (USD 5 por mes).

## 1. Qué hay hoy y hasta dónde llega

### 1.1 El panel

| Qué | Cómo funciona | Límite | Dónde |
|---|---|---|---|
| Estado | Un JSON con rango, comparación y widgets | 24 widgets, 8 series por widget, títulos de 120 caracteres | `packages/economy/src/dashboard.ts:74-82`, `:146-152` |
| Validación | `normalizeWidget` y `dashboardFromUnknown` limpian cualquier entrada y descartan las series que el catálogo no conoce | Descartan en silencio: el lector no se entera de que faltan widgets | `dashboard.ts:260`, `:480-503` |
| Guardado | Un solo panel por navegador, en `localStorage`, 300 ms después de cada cambio | Sin nombre, sin copias, sin otro dispositivo | `apps/landing/app/economy/EconomyDashboard.tsx:34`, `:201-212` |
| Deshacer | Hasta 60 pasos en memoria | Se pierde al recargar | `EconomyDashboard.tsx:35`, `:70-86` |
| Vistas armadas | Doce. Elegir una **reemplaza** los widgets, y eso se autoguarda | Un clic en "Reservas" pisa lo que armaste. Se deshace, pero solo hasta recargar | `dashboard.ts:578`, `EconomyDashboard.tsx:338-345` |
| "Copiar enlace" | Mete todo el panel en la URL, después de `#panel=` | 24.000 caracteres. Más largo, no se copia | `dashboard.ts:86-88`, `:528-531`, `EconomyDashboard.tsx:347-362` |
| Abrir un enlace | Muestra el panel ajeno y no toca el propio hasta que el lector elige | Ya funciona bien y se conserva | `dashboard.ts:545-560`, `EconomyDashboard.tsx:470-480` |

Tres consecuencias:

- **El enlace actual no puede tener vista previa propia.** Lo que va después del `#` no viaja al servidor (`DESIGN.md:613`), así que ninguna red sabe qué panel es.
- **El enlace lleva la receta, no los números.** Quien lo abre en marzo ve los datos de marzo. No hay forma de citar "lo que decía el panel ese día".
- **El rango es fijo.** `range` son dos fechas (`dashboard.ts:148`) y `withinLimits` solo las recorta (`EconomyDashboard.tsx:59-68`). Un panel guardado hoy sigue terminando en diciembre de 2026 aunque lleguen datos nuevos.

### 1.2 Etiquetas e imagen

- `buildMetadata` arma título, descripción, `og:*` y pide la tarjeta grande de X, pero **no pone ninguna imagen** (`apps/landing/lib/site-meta.ts:129-160`). El layout tampoco (`apps/landing/app/layout.tsx:16-24`). Hoy todo `ciutatis.com` se comparte sin imagen propia.
- En español sale `og:locale` `es_ES` (`site-meta.ts:152`). Para este sitio corresponde `es_AR`. (Corregido el 2026-12-23: `OG_LOCALE` en `site-meta.ts`.)
- El `<html>` dice siempre `lang="en"` (`layout.tsx:69`), también en las páginas en español. Un lector de pantalla las lee con pronunciación inglesa.
- `/es/economia/p/abc` **hoy muestra la portada**: `resolveRoute` manda ahí todo lo que no reconoce (`apps/landing/lib/routes.ts:197-212`). Una URL más corta, como `/es/p/abc`, se tomaría por una página de región (`routes.ts:180-182`). La ruta nueva necesita su propia carpeta en Next.
- Ya hay un precedente de metadatos leídos del servidor: `geoMetadata`, con 4 segundos de espera máxima (`apps/landing/app/[[...slug]]/page.tsx:24-50`).

### 1.3 Cuentas

La cuenta existe y es pública: `/es/cuenta` permite registrarse e ingresar con email y contraseña (`apps/landing/app/PublicApp.tsx:1837-1988`). Las rutas están en `workers/api/src/routes/public-auth.ts`. Es una "cuenta ciudadana": usa la misma tabla `user` que el admin, pero sin rol ni institución (`public-auth.ts:9-13`).

| Qué | Estado | Dónde |
|---|---|---|
| Registro, ingreso, salida, sesión actual | Existe | `public-auth.ts:46`, `:63`, `:127`, `:177` |
| "Lo mío" (pedidos y aportes) | Existe. Es el lugar natural para "Mis paneles" | `workers/api/src/routes/me.ts:31`, `:50`; `PublicApp.tsx:1990-2100` |
| Duración de la sesión | 24 horas, sin renovación | `public-auth.ts:15`, `workers/api/src/auth/cookies.ts:15` |
| Verificación del email | **No hay.** La cuenta nace con `emailVerified: false` y nada lo cambia | `public-auth.ts:104-111` |
| Recuperar la contraseña | **No hay** ruta ni pantalla | búsqueda en `workers/api/src` y `apps/landing/app` |
| Freno a registros masivos | **No hay** límite ni captcha en `/sign-up` ni en `/sign-in` | `public-auth.ts:63`, `:127` |
| Volver a donde estabas después de ingresar | **No hay.** Te quedás en Cuenta | `PublicApp.tsx:1870-1878` |
| Borrar la cuenta | **No hay** | `public-auth.ts`, `me.ts` |
| Nombre público, alias, organización | **No hay.** Solo `name`, `email` e `image` | `packages/db-cloudflare/src/migrations/0000_warm_human_robot.sql:235-243` |

El admin (`admin.ciutatis.com`) es otra puerta, para operadores (`PublicApp.tsx:57`, `:982`). No hace falta tocarlo, salvo para moderar.

### 1.4 Infraestructura

- **El worker de economía ya tiene** D1 (`ciutatis-db`, la misma base de las cuentas), R2, Workers AI y dos Durable Objects (`workers/economy/wrangler.toml:46-91`). **No sabe quién es el usuario:** no lee la sesión.
- La cookie de sesión no fija dominio y vale para todo el sitio (`cookies.ts:61-77`). El navegador ya la manda a `ciutatis.com/api/economy/*`. Falta leerla.
- La landing solo tiene sus archivos estáticos (`apps/landing/wrangler.toml`): ni D1 ni R2.
- El worker responde con `frame-ancestors 'none'`, `X-Frame-Options: DENY` y `Cross-Origin-Resource-Policy: same-origin` en todo (`workers/economy/src/app.ts:97-104`). Las imágenes compartidas y un `<iframe>` necesitan una excepción acotada.
- El bucket `ciutatis-economy-raw` tiene que seguir privado (`DESIGN.md:512`). Las imágenes van a otro bucket.
- La única regla de rate limiting que admite el plan Free de la zona ya está usada en `/decide*` (`DESIGN.md:510`). Los límites de guardar y compartir hay que contarlos en la base.

### 1.5 Marca

El logo del sitio es el ícono `Landmark` en dorado y "CIUTATIS" en serif, mayúsculas y espaciado (`PublicApp.tsx:795-797`). Los colores están en `apps/landing/app/globals.css:3-16`. Dos hallazgos:

- El sitio público **no declara ninguna tipografía propia**: usa la sans y la serif del sistema de cada lector. Una imagen generada en el servidor no tiene "letra del sistema": hay que elegir una y embeberla.
- El favicon (`apps/landing/public/favicon.svg`) sigue siendo el clip de Paperclip.

### 1.6 Lo que otras sesiones están cambiando

Leído de la copia de trabajo el 2026-12-21, sin commit. Puede cambiar.

- **Las vistas pasan a tener dirección propia** (`?vista=reservas`, archivo nuevo `apps/landing/app/economy/views.ts`), una marca "con tus cambios" y "Volver a la vista". Eso atenúa el problema de pisar lo armado, y le sirve a esta propuesta: un panel guardado es un caso más de "la dirección abre algo que no es tu borrador". Cada vista también podría tener su imagen fija. Ojo con una palabra: esos textos nuevos llaman "tu panel guardado" al del navegador (`apps/landing/app/economy/shell-copy.ts`), y acá "guardado" es el de la cuenta. Conviene que el local se llame "borrador".
- **Los widgets suman período, bandas, pronóstico y capas con notas** (`packages/economy/src/dashboard.ts`). Las notas son más texto público para moderar. Un pronóstico compartido tiene que llevar su marca en la imagen, igual que "No oficial": es una estimación, no un dato.
- **El idioma de la página se corrige con un script en el navegador** (`apps/landing/app/layout.tsx`). El HTML que sale del servidor sigue diciendo `en`. La página compartida lo necesita bien desde el servidor.
- **`DESIGN.md` registra cierres de data912 con saltos falsos.** Es otra razón para no difundir esas series en imágenes (8.1).

## 2. Quién puede hacer qué

### 2.1 Bloquear los botones de la barra no alcanza

El panel se modifica por seis caminos y todos despachan las mismas acciones (`DESIGN.md:613`): la barra, el menú de cada tarjeta, arrastrar, las doce vistas, el chat y Ctrl/Cmd+Z. Si "+ Widget" pide cuenta y el chat no, "agregá un gráfico de reservas" se saltea el bloqueo.

Además, armar el panel ocurre en el navegador. Ahí el bloqueo es una decisión de producto, no una defensa. Lo único que se puede cerrar de verdad es lo que pasa por el servidor: guardar, compartir, generar imágenes y llamar al modelo.

### 2.2 Tres modelos

| Función | Hoy | A. Abierto | **B. Probar sin cuenta** | C. Solo lectura |
|---|---|---|---|---|
| Ver, mover la línea de tiempo, comparar, cambiar de vista | Todos | Todos | **Todos** | Todos |
| Agregar y editar widgets, arrastrar | Todos | Todos | **Todos, como borrador** | Con cuenta |
| Deshacer, rehacer, volver al inicio | Todos | Todos | **Todos, sobre el borrador** | Con cuenta |
| Descargar CSV | Todos | Todos | **Todos** | Todos |
| Chat con vocabulario fijo (sin costo) | Todos | Todos | **Todos** | Con cuenta |
| Chat con el modelo pago | Todos, hasta el tope diario común | Todos | **Con cuenta, con cupo por persona** | Con cuenta |
| Copiar enlace | Todos | Todos (el largo) | **Con cuenta (el corto)** | Con cuenta |
| Guardar con nombre | No existe | Con cuenta | **Con cuenta** | Con cuenta |
| Compartir con URL e imagen | No existe | Con cuenta | **Con cuenta y email verificado** | Con cuenta |

| | A. Abierto | **B. Probar sin cuenta** | C. Solo lectura |
|---|---|---|---|
| Alcance | El mayor | Alto: la cuenta aparece cuando ya armaste algo que querés conservar | El menor: pide cuenta antes de mostrar para qué sirve |
| Costo del modelo | Sin dueño: cualquiera gasta el cupo de todos | Atado a una cuenta | Atado a una cuenta |
| Abuso | El modelo queda expuesto | Todo lo que cuesta o se publica tiene un responsable | Igual que B |
| Lo que pediste ("para usuarios registrados") | Lo cumple a medias | Lo cumple en guardar, compartir, copiar enlace y el modelo. **No** en agregar, deshacer y volver al inicio | Lo cumple al pie de la letra |
| Trabajo | El menor | Mediano | Mediano: hay que cerrar los seis caminos |

**Recomiendo B.** Se aparta de tu pedido literal en "+ Widget", deshacer, rehacer y volver al inicio, que quedan abiertos sobre un borrador. El motivo: armar no le cuesta nada al servidor y es lo que convence a alguien de registrarse. Si preferís el sentido estricto, es C. Conviene escribir los permisos en un solo lugar (`puede(usuario, acción)`), para que pasar de B a C sea cambiar una tabla.

En B, el borrador de quien no tiene cuenta se sigue guardando en su navegador, como hoy. Sacarlo borraría lo que los lectores ya armaron.

### 2.3 El modelo pago

El tope actual es de 500 llamadas por día para todo el worker, cerca de USD 5. Un mensaje usa de 2 a 5 (`workers/economy/wrangler.toml:33-36`), así que alcanza para unos 100 a 250 mensajes diarios entre todos. Una sola persona puede agotarlo.

Propuesta: 20 mensajes por persona y por día, y el tope común como techo. Quien no tiene cuenta, o pasó su cupo, sigue con el vocabulario fijo, que ya es el comportamiento del chat cuando el modelo no responde (`DESIGN.md:510`). Otra sesión está rehaciendo el chat; esto se coordina con ese trabajo. El worker va a distinguir dos motivos en su respuesta 429 (`rate-limit` y `daily-cap`); el cupo por persona necesita un tercero.

## 3. Paneles guardados

### 3.1 La idea

**Panel** y **publicación** son dos cosas distintas:

- Un **panel** es tuyo, privado y editable. Siempre muestra los datos más nuevos.
- Una **publicación** es una foto de ese panel, con fecha y URL. No cambia si después seguís editando.

Con eso "privado, no listado, público" deja de ser un estado confuso del panel. El panel es siempre privado. Cada publicación es *no listada* (la ve quien tiene el enlace) o *pública* (además aparece en tu perfil y en buscadores, solo en la opción Completa).

### 3.2 Tablas nuevas

En `ciutatis-db`, con una migración `0012_economy_panels.sql` (la última es la `0011`). (**Corregido el 2026-12-22:** es la `0013`, y solo crea `economy_panels`.)

**`economy_profiles`**: lo que el usuario acepta mostrar.

| Campo | Notas |
|---|---|
| `user_id` | Clave. Apunta a `user` y se borra con ella |
| `handle` | Único. 3 a 30 caracteres. Con lista de reservados |
| `display_name` | 60 caracteres. Se confirma antes de publicar por primera vez |
| `organization`, `role` | Opcionales, 80 y 60 caracteres, declarados por el autor |
| `locale`, `created_at`, `updated_at` | |

**`economy_panels`**: el panel privado.

| Campo | Notas |
|---|---|
| `id`, `user_id` | Índice por `user_id` y `updated_at` |
| `title`, `note` | 120 y 500 caracteres |
| `state_json` | El `DashboardState` ya validado. Tope de 64 KB |
| `follow_latest` | Si el rango terminaba en el último dato, al abrir se corre hasta el último dato de ese día. Resuelve el problema del rango fijo (1.1) |
| `draft_of` | Publicación de la que se copió, si vino de una |
| `created_at`, `updated_at`, `deleted_at` | El borrado espera 30 días en papelera |

**`economy_shares`**: la publicación.

| Campo | Notas |
|---|---|
| `id` | Público. 10 caracteres al azar de un alfabeto de 62: unas 8 × 10¹⁷ combinaciones, no se adivina |
| `panel_id`, `user_id` | De dónde salió y de quién es |
| `state_json`, `title`, `note`, `author_json` | Copias congeladas al publicar |
| `headline_widget_id` | El widget que protagoniza la imagen |
| `vintage`, `data_key` | Fecha de los datos y archivo con los números de ese día |
| `source_ids_json`, `has_unofficial` | Para mostrar avisos y para **retirar de una vez todo lo que use una fuente** si un organismo lo pide |
| `revision`, `image_status` | La imagen lleva la revisión en su URL |
| `visibility`, `expires_at`, `revoked_at`, `moderation` | Ver sección 4 |

**`economy_share_reports`**: denuncias (publicación, motivo, fecha).

El repositorio pide que todo dato pertenezca a una institución, y las excepciones se anotan en una lista (`rules/company-scope-exceptions.mdc`). Un panel es de una persona y no de una institución, igual que los pedidos públicos. El mismo pull request tiene que sumar estas tablas a esa lista con el motivo.

### 3.3 Dónde vive cada cosa

| | D1 | R2 | Durable Object |
|---|---|---|---|
| A favor | Está al lado de `user`. Lista, filtra, cuenta y borra en cascada | Barato para archivos, sin costo de salida | Edición simultánea |
| En contra | Tope de 2 MB por fila | No se puede consultar | Nadie pidió editar de a dos. Complica listar |
| Uso propuesto | **Paneles, publicaciones y perfiles** | **Imágenes y los números congelados**, en un bucket nuevo y privado, `ciutatis-economy-shares` | Ninguno |

Un panel que entra en el enlace actual pesa menos de 18 KB. Los cupos gratis de D1 (5 millones de lecturas y 100.000 escrituras de fila por día) quedan muy lejos.

### 3.4 Rutas

En el worker de economía, que ya tiene la base, el bucket y el código que valida paneles. Para saber quién es el usuario le pregunta a `workers/api` por un *service binding* (una llamada interna entre workers) a `GET /api/public/auth/session`. Así hay una sola implementación de la sesión.

| Ruta | Quién | Qué hace |
|---|---|---|
| `GET`, `POST /api/economy/me/panels` | Dueño | Listar y crear |
| `GET`, `PUT`, `DELETE /api/economy/me/panels/:id` | Dueño | Abrir, guardar y borrar. `PUT` manda la fecha de la versión que editó. Si otra pestaña guardó antes, responde 409 |
| `GET`, `PUT /api/economy/me/profile` | Dueño | Datos públicos del autor |
| `POST /api/economy/me/panels/:id/shares` | Dueño con email verificado | Publica: congela, dibuja y devuelve la URL |
| `PATCH /api/economy/me/shares/:id` | Dueño | Retirar, poner vencimiento, rehacer la imagen |
| `GET /api/economy/shares/:id` | Todos | La foto, sin email ni id de usuario |
| `GET /api/economy/shares/:id/:rev/:formato.png` | Todos | La imagen |
| `POST /api/economy/shares/:id/report` | Todos | Denunciar |

Reglas del servidor:

- **Vuelve a validar el panel** contra el catálogo público. Nunca confía en lo que manda el navegador.
- **Si algo se descarta, lo dice:** "Se quitaron 2 widgets porque usan series que no se pueden publicar". Hoy eso pasa en silencio.
- Exige JSON y revisa el encabezado `Origin` en toda escritura.
- El worker y la landing tienen que usar la misma versión de `@ciutatis/economy`. Si el worker queda atrás, al guardar borraría los campos que no conoce, como las bandas y los pronósticos que se están sumando estos días. Se despliega primero el worker.

**Topes por persona:** 50 paneles, 100 publicaciones vigentes, 20 publicaciones por día. Se cuentan con una consulta a D1.

### 3.5 Vistas armadas, `localStorage` y el primer ingreso

- **Las doce vistas siguen siendo plantillas.** No se guardan ni pertenecen a nadie. Con un panel guardado abierto, elegir una vista empieza un borrador nuevo en vez de pisarlo.
- **Guardar es explícito.** Si se autoguardara como hoy, un clic en "Reservas" borraría el panel de la cuenta. La barra muestra "Cambios sin guardar".
- **`localStorage` queda como borrador.** Se conserva la clave `ciutatis.economy.panel.v1` y se agrega otra que dice qué panel de la cuenta está abierto y sobre qué versión se editó. Si se corta la conexión, no se pierde el trabajo.
- **Al ingresar por primera vez** con un panel armado: "Tenés un panel en este navegador. ¿Lo guardamos en tu cuenta?", con *Guardarlo*, *Ahora no* y *Descartarlo*. No se sube nada sin preguntar, porque la computadora puede ser compartida.
- **Al apretar "Guardar" sin cuenta,** se ingresa en un diálogo sobre el panel, sin ir a `/es/cuenta`, y el guardado sigue donde quedó.

## 4. Enlaces compartidos

### 4.1 La URL

- Español: `ciutatis.com/es/economia/p/<id>`. Inglés: `ciutatis.com/economy/p/<id>`. Es el mismo id. Cambia el idioma de la página, no el título ni la nota, que son del autor.
- La canónica es la del idioma del panel.
- El título no va en la URL: se puede corregir sin romper enlaces.
- No recomiendo un dominio corto. El id ya es breve y `ciutatis.com` a la vista es parte de la marca.

### 4.2 Foto o en vivo

| | **Foto** | En vivo |
|---|---|---|
| Qué ve el visitante | Los números del día en que se publicó | Los de hoy |
| Cita y discusión | Se puede citar. Si el organismo revisa el dato, la foto no cambia | El gráfico puede contradecir el texto que lo acompaña |
| La imagen en la red | Coincide siempre con la página | Se desactualiza: las redes no la vuelven a pedir en posteos viejos |
| Costo | Un archivo chico por publicación | Redibujar las imágenes con cada actualización |

**Recomiendo solo la foto.** La página ofrece "Ver con los datos de hoy", que abre el mismo panel actualizado. Con eso se cubre casi todo el uso del modo en vivo. En vivo queda para la opción Completa.

Congelar cuesta poco: al publicar, el worker copia solo las series usadas del `snapshots/panel.json` vigente a un archivo propio. La página compartida baja ese archivo en vez del snapshot entero, que pesa 4,9 MB.

Un pendiente técnico: las licitaciones y el perfil de vencimientos no salen de ese snapshot. Salen de tres archivos del repositorio (`auctions.json`, `auction-results.json` y `debt-profile.json`, unos 800 KB) que no se guardan por fecha. Para congelarlos hay que subir una copia por versión, compartida por todas las publicaciones que la usen.

### 4.3 Qué ve el visitante

De arriba hacia abajo (maqueta `d-pagina-publica.html`):

1. Título, nota del autor y firma: nombre, rol y organización si los cargó, y fecha de publicación.
2. Una línea fija: "Foto con datos al 18/12/2026. Ciutatis publica las series; la selección y los comentarios son de quien armó el panel".
3. El panel en solo lectura: se puede pasar el cursor, ampliar una tarjeta y ver la tabla. No hay chat ni menú de edición. Falta bastante para eso: `WidgetBody` recibe `readOnly` (`apps/landing/app/economy/Widgets.tsx:294-306`), pero en ese commit solo lo respetan las definiciones y la simulación, y la tarjeta que lo envuelve no lo tiene.
4. **Abrir y editar mi copia:** abre el panel como borrador, sin cuenta. Tu panel anterior queda a salvo con el aviso de "quedarte con este o volver al tuyo", que ya existe. Al publicar una copia figura "Basado en un panel de …".
5. El aviso de series no oficiales, si hay alguna, en la tarjeta y al pie.
6. Fuentes con su licencia, y "Denunciar".

### 4.4 Autor, retiro, vencimiento y moderación

- **Autor:** se muestra el nombre público, nunca el email. Si el autor cambia de nombre, se actualiza en la página. En las imágenes ya publicadas queda el anterior hasta que las rehaga.
- **Retirar:** la página pasa a decir "Este panel ya no está publicado" (HTTP 410), y la imagen y los datos se borran del bucket. **Lo que ya está copiado en una red no se puede borrar**, y el diálogo lo avisa.
- **Vencimiento:** por defecto no vence, porque un enlace citado que muere es peor que uno viejo con fecha. Opcional: 7, 30 o 90 días.
- **Moderación:** el riesgo es el texto. Título, nota, nombre, títulos de widgets, etiquetas de series y las notas sobre gráficos que se están sumando se publican bajo `ciutatis.com`. Propuesta:
  - Todo se muestra como texto plano, sin HTML y sin enlaces activos.
  - Se rechazan títulos o nombres con direcciones web y nombres reservados: Ciutatis, BCRA, INDEC, ministerios.
  - Email verificado antes de publicar.
  - Botón de denuncia. Tres denuncias de personas distintas ocultan la publicación hasta que alguien la mire.
  - Una pantalla mínima en el admin para ver denuncias, ocultar y bloquear a un autor. **Alguien tiene que mirarla:** es una tarea nueva y es tuya hasta que la delegues.

### 4.5 Los enlaces `#panel=`

Siguen abriendo para siempre: el código que los lee no se toca. "Copiar enlace" pasa a dar la URL corta. El enlace largo no se ofrece más. Si alguien abre uno e ingresa, puede guardarlo.

## 5. La imagen de vista previa

### 5.1 Qué muestra

**Un widget principal, no un collage.** En el teléfono una vista previa mide unos 300 píxeles de ancho: seis gráficos chicos no se leen. La imagen lleva:

- El título del panel, en dos líneas como máximo.
- El número principal con unidad y variación en el rango.
- El gráfico del widget principal.
- El autor, con rol y organización si los cargó.
- "Datos al …" y la fuente.
- La marca **NO OFICIAL** si alguna serie de la imagen no es oficial. Va pegada al número, porque una captura suelta tiene que seguir avisando.
- El logo y `ciutatis.com/economia`.

El autor elige el widget principal. Por defecto, el primer gráfico con una serie y su último valor. Los tipos que no se resumen en un número (rutas del dinero, matriz, definiciones) salen con el título y la lista de lo que contiene el panel.

### 5.2 Cómo se genera

| | 1. `next/og` en la landing | **2. Tarjeta SVG propia + resvg en el worker** | 3. La arma el navegador y la sube | 4. Captura con Browser Run |
|---|---|---|---|---|
| Cómo | Satori convierte JSX en SVG y resvg en PNG | Una función pura arma el SVG. En el navegador se ve tal cual; en el worker resvg lo pasa a PNG | Los gráficos de la página se exportan a PNG | Un Chrome de Cloudflare fotografía una página nuestra |
| Fidelidad | Media: solo flexbox, y los gráficos hay que rehacerlos | Alta en gráficos de línea, área, barras e indicador | La mayor | La mayor, con los 16 tipos de widget |
| **¿Se puede confiar en el número?** | Sí | **Sí** | **No** | Sí |
| Latencia (estimada, sin medir) | 0,3 a 1,5 s | 0,3 a 1,5 s por imagen | Casi nula | 2 a 5 s por imagen |
| Costo | CPU | CPU. Con 1 s por imagen y tres por publicación, los 30 millones de ms de Workers Paid alcanzan para unas 10.000 publicaciones al mes | Solo R2 | Free: 10 min por día. Paid: 10 h por mes, después USD 0,09 la hora |
| ¿Entra en Workers Free? | No: hay 10 ms de CPU por pedido | No, por lo mismo | Sí | Sí, con un pedido cada 10 s |
| Si falla | Imagen genérica | Imagen genérica y botón para rehacerla | El autor no puede publicar | Cola y reintento |
| En contra | La landing no tiene D1 ni R2. El tope de 500 KB incluye las letras | Hay que escribir una versión estática de cuatro gráficos | **Cualquiera puede subir un número falso con nuestra marca** | Lento y atado a un cupo |

La opción 3 queda descartada. El servidor no puede comprobar qué dice un PNG. Además, un navegador conectado al worker privado podría subir un gráfico de BYMA.

**Recomiendo la 2.** Una sola función, `shareCard(panel, datos, formato)`, en `packages/economy`, sirve para todo: la vista previa del diálogo, "Descargar imagen" (el navegador la convierte y no le cuesta nada al servidor) y la imagen oficial del worker. Lo que ves es lo que sale. No reutiliza `TimeChart` tal cual, porque ese componente mide su ancho en la página (`apps/landing/app/economy/Chart.tsx:7-20`, `:96`), pero sí sus reglas de ejes, colores y cortes.

Depende de activar Workers Paid. Si no querés, la misma tarjeta se fotografía con la opción 4: con 3 s por imagen y tres imágenes, los 10 minutos gratis alcanzan para unas 65 publicaciones por día. El diseño no cambia; solo cambia quién convierte el SVG en PNG. **El primer paso de la implementación es medir** el tiempo de CPU, que hoy es una estimación.

### 5.3 Caché y fallas

- El servidor dibuja tres imágenes por publicación: general, titular y cuadrada. La vertical nunca es una vista previa de enlace, así que la hace el navegador al descargarla.
- Se dibujan **al publicar**, no cuando la red las pide. El enlace se entrega recién cuando están listas, porque las redes guardan lo primero que ven.
- La URL lleva la revisión (`/3/og.png`) y no cambia nunca: se puede guardar en caché por un año. Rehacer una imagen crea otra URL, que es lo que pide Facebook para actualizarla.
- Si el dibujo falla, se puede publicar igual con una imagen genérica de Ciutatis Economía, y el diálogo lo dice.
- Cada imagen se rechaza si pasa los 500 KB. El límite más estricto es el de WhatsApp: 600 KB.
- La ruta de la imagen responde con `Cross-Origin-Resource-Policy: cross-origin`. El resto del worker queda como está.
- De paso, esa imagen genérica arregla las páginas que hoy no tienen ninguna (1.2).

Almacenamiento, estimando 550 KB por publicación entre imágenes y datos: los 10 GB gratis de R2 alcanzan para unas 18.000.

## 6. Formatos por red

### 6.1 El mecanismo

Una URL devuelve un solo juego de etiquetas, así que "un formato por red" necesita un truco. Las alternativas:

- **Varias `og:image` en la misma página.** No sirve: según el estándar gana la primera, y Discord arma una galería.
- **Detectar qué red pide la página.** Frágil: depende de nombres que cambian sin aviso.
- **Una marca por red (`?r=wa`) con `og:url` apuntando a la URL limpia.** No sirve en Facebook: su rastreador sigue `og:url` y usa las etiquetas de esa página [18]. WhatsApp, que también es de Meta, la llama canónica, pero no dice si la sigue [8].
- **Dos direcciones, cada una con sus propias etiquetas** (recomendada):
  - `/p/<id>` es la de siempre. `og:image` lleva el diseño general y `twitter:image` el titular, para X. LinkedIn, Facebook, Telegram y los enlaces copiados usan esta.
  - `/p/<id>/wa` es la que abre el botón de WhatsApp. Muestra la misma página, con la imagen cuadrada y el número en el título. Su `og:url` apunta a sí misma, sin parámetros, como pide WhatsApp [8]. Para buscadores declara como canónica a la primera.

Quedan dos dudas. Slack y Discord leen las etiquetas de las dos familias [9][10], así que pueden mostrar el titular en vez del general; los dos sirven. Y no está comprobado que X use `twitter:image` cuando difiere de `og:image`, ni que WhatsApp muestre mejor la cuadrada. **Se prueba con una página de ejemplo antes de construir el resto.** Si la prueba falla, se comparte siempre el diseño general, y los otros quedan como imagen para descargar.

Hacen falta cuatro diseños:

| Diseño | Tamaño | Para |
|---|---|---|
| General | 1200×630 | LinkedIn, Facebook, Telegram, Slack, Discord y enlaces copiados |
| Titular | 1200×630, con el número más grande y el borde inferior libre | X |
| Cuadrado | 1200×1200 | WhatsApp y posteo de Instagram |
| Vertical | 1080×1920 | Historias |

### 6.2 Qué pide cada red

Consultado el 2026-12-21. "Terceros" quiere decir que el dato sale de guías ajenas a la red.

| Red | Imagen | Peso | Etiquetas | Caché y cómo refrescar | Qué mostramos |
|---|---|---|---|---|---|
| **X** | **No verificado en fuente oficial:** la documentación de tarjetas respondió 402 o 404. Terceros: relación entre 1,91:1 y 2:1, mínimo 300×157 [1] | No verificado. Terceros: 5 MB [2] | No verificado. Terceros: `twitter:card` = `summary_large_image`, y `twitter:image` | No verificado. Terceros: unos 7 días | Un gráfico y el número. Terceros dicen que X escribe el título sobre la imagen, abajo a la izquierda: ese borde queda libre. Texto sugerido corto, con el dato |
| **LinkedIn** | Mínimo 1200×627, relación 1,91:1. Con menos de 401 px de ancho sale como miniatura [3] | 5 MB [3] | `og:title`, `og:image`, `og:description`, `og:url` [3] | Post Inspector refresca, solo para posteos nuevos [4]. Duración: no verificada | Título, autor con rol y organización, y una frase de contexto |
| **Facebook** | Recomendado 1200×630. Mínimo 200×200. Relación 1,91:1 [5] | 8 MB [5] | `og:url`, `og:title`, `og:description`, `og:image` y sus medidas [6] | Actualiza cada 24 h [7]. La imagen queda atada a su URL [5]. Sharing Debugger la vuelve a pedir | Igual que LinkedIn, con el autor más chico |
| **WhatsApp** | 300 px de ancho o más, relación de hasta 4:1 [8]. Que el cuadrado se vea mejor que el apaisado: **no verificado** | **600 KB** [8] | `og:title`, `og:description`, `og:url`, `og:image`, dentro de los primeros 300 KB. Unos 80 caracteres de descripción [8] | No lo documenta | Cuadrado: número enorme, gráfico simple y nombre |
| **Telegram** | **No verificado.** No encontramos medidas oficiales | No verificado | No verificado. Suponemos `og:*` | No verificado. Terceros: se refresca desde Telegram [19] | El general |
| **Slack** | No publica medidas | No publica | oEmbed, X y Open Graph [9] | Unos 30 minutos [9] | El general |
| **Discord** | No publica mínimos. Pide ancho y alto en las etiquetas. Hasta 4 imágenes [10] | No publica | Open Graph y `twitter:*`. `summary_large_image` da la imagen grande. Título de 70 bytes [10] | Unos 30 minutos. Se refresca con otro parámetro en la URL [10] | El general |
| **Instagram, historias** | Mínimo 720×1280, 9:16 o 9:18, JPG o PNG [11]. Usamos 1080×1920. Zona segura según terceros: 250 px arriba y 340 abajo [12] | No publica | No aplica: se comparte una imagen | No aplica | Vertical: número, gráfico, epígrafe corto y `ciutatis.com/economia` escrito |

Instagram tiene un límite de fondo: compartir directo a historias solo está documentado para apps de iPhone y Android [11], no para una página web. En el teléfono abrimos el menú de compartir del sistema con la imagen. En la computadora se descarga. El menú del sistema existe para cerca del 94 % del uso global, pero no en Firefox de escritorio [13]; que acepte imágenes en cada navegador no lo pudimos verificar, así que siempre queda "Descargar". El enlace lo agrega el autor a mano.

### 6.3 El diálogo de compartir

Maqueta `c-compartir.html`. En orden:

1. **Qué se publica:** título, nota (280 caracteres para la descripción) y widget principal.
2. **Con qué firma:** nombre público, y si se muestran rol y organización.
3. **Red:** X, LinkedIn, Facebook, WhatsApp, Telegram e Historias. Al elegir una cambia la vista previa: es la misma tarjeta que se va a publicar.
4. **Acciones:** abrir la red con el texto sugerido (editable), copiar enlace, descargar imagen e insertar.

El diálogo aclara que la vista previa es nuestra y que cada red puede recortarla distinto. Nunca publicamos en nombre del usuario: abrimos la red con el texto cargado y publica la persona.

Para abrir cada red: WhatsApp (`wa.me/?text=`) [14] y Telegram (`t.me/share/url`) [15] están documentados. En X el intent existe [16], pero sus parámetros `text` y `url` no los pudimos leer. Las direcciones de LinkedIn y Facebook tampoco se verificaron: hay que probarlas a mano.

### 6.4 Otras salidas

- **Imagen:** PNG en los cuatro diseños, generado en el navegador. Usa las mismas reglas que la publicación: si el panel tiene series que no se pueden publicar, no se descarga.
- **PDF:** primero una hoja de impresión prolija de la página pública ("Guardar como PDF" del navegador). Un PDF hecho en el servidor queda para la opción Completa.
- **Insertar (`<iframe>`):** una página `/p/<id>/insertar` con un solo widget, la fuente, el logo y el enlace. La sirve la landing, porque el worker prohíbe los marcos. Es la salida más útil para medios y la más delicada por licencias: va en la opción Completa.

## 7. Lo que depende de quién lo creó

| Dato | Propuesta |
|---|---|
| Nombre público | Obligatorio para publicar. **No se toma solo del nombre de la cuenta:** la primera vez se pregunta, porque alguien pudo registrarse con su nombre completo sin pensar en publicarlo |
| Alias | Opcional. Aparece en la tarjeta de X |
| Rol y organización | Opcionales. En la página se lee "Economista, según su perfil". LinkedIn los muestra; WhatsApp y X no |
| Avatar | Iniciales. Subir fotos suma moderación y no aporta a la imagen |
| Nota | 280 caracteres. Es la descripción que muestra la red |
| Idioma | El del panel al publicar. Define fechas, separadores y textos de la imagen |
| Insignia de "periodista" o "economista" | **No.** Ciutatis pasaría a certificar personas, y alguien tendría que verificar y sostener cada caso. Más adelante, si hace falta, "Organización verificada" por el dominio del email, que se comprueba solo |
| Privacidad | Todo empieza privado. Publicar es un acto explícito, con el nombre a la vista antes de confirmar |

**Nunca se muestra:** el email, el id interno, los otros paneles, lo que escribiste en el chat, la IP, la ubicación ni si estás conectado.

Lo que cambia por red: X lleva número y alias; LinkedIn, título, rol y organización; WhatsApp, número y nombre; Historias, número, epígrafe y nombre.

## 8. Riesgos y restricciones

### 8.1 Licencias

Es el punto más importante. Cada publicación, y más todavía una imagen que circula sola, **redistribuye** las series. La decisión 6 (`DESIGN.md:1115`) dice que falta el texto legal del BCRA y un permiso escrito del FMI, y que data912 es lo de mayor riesgo. Compartir agranda ese problema. Propuesta:

| Grupo | Series | En la publicación | En la imagen y al insertar |
|---|---|---|---|
| Verde | SSPM/datos.gob.ar, Banco Mundial y Finanzas (CC BY 4.0). Tesoro de EE. UU., Reserva Federal y BCE (uso libre con cita) | Sí, con atribución | Sí, con atribución |
| Verde con condiciones | Fed de Nueva York (pide mostrar sus avisos). Banco Central de Brasil (ODbL, revisar qué obliga a compartir) | Sí, con el aviso completo | Solo si el aviso entra. Si no, no |
| Amarillo | BCRA; ArgentinaDatos (blue, MEP, CCL, riesgo país) | Sí, con cita. ArgentinaDatos marcada "No oficial" | Sí, con lo mismo, **si aceptás el riesgo que la decisión 6 deja abierto** |
| Rojo | FMI; data912 y lo que se calcula con ella (índice del panel líder, TIR de los bonos 2030) | No, hasta tener permiso | No |
| Nunca | BYMA y el Merval empalmado | No | No |

La clasificación es nuestra. Se apoya en la licencia que el catálogo anota por fuente, en `packages/economy/src/catalog.ts`: BCRA `:8`, SSPM `:10`, Banco Mundial `:86`, ArgentinaDatos `:95`, data912 `:148`, Tesoro de EE. UU. `:171`, Fed de Nueva York `:194`, Brasil `:220`, Finanzas `:318`, FMI `:476` y `:983`, Reserva Federal `:798`, BCE `:814`, índice del panel líder `:834` y BYMA `:857`. El rojo es más estricto que el panel actual, que ya muestra esas series. Tiene lógica: una cosa es mostrarlas y otra dar una herramienta para difundirlas. No reemplaza una opinión legal.

En la página compartida no se ofrece el CSV.

### 8.2 BYMA

Las series privadas tienen cuatro barreras: `isRestrictedSeries` las reconoce (`packages/economy/src/catalog.ts:939`), el servidor las rechaza al guardar y al publicar, los números se copian de `snapshots/panel.json`, que no las tiene (`DESIGN.md:544`), y el navegador no exporta un panel que las incluya. Hace falta una prueba automática que intente publicar una y falle.

### 8.3 Costos

| Rubro | Estimación |
|---|---|
| Workers Paid | USD 5 por mes, con 30 millones de ms de CPU incluidos |
| Imágenes | Sin costo extra hasta unas 10.000 publicaciones por mes (supone 1 s de CPU por imagen, sin medir) |
| R2 | Gratis hasta unas 18.000 publicaciones guardadas |
| Modelo del chat | Igual que hoy: unos USD 5 por día de techo. El cupo por persona lo reparte, no lo sube |
| Envío de emails (verificación y contraseña) | Hay que elegir proveedor. Sin cotizar |

### 8.4 Abuso y límites

- Registro e ingreso: Turnstile (el captcha de Cloudflare, gratis) y un contador por IP. Hoy no hay nada.
- La ruta de la imagen solo entrega archivos ya hechos. No acepta parámetros que obliguen a dibujar.
- `next/og` abierto a cualquier texto en la URL sería una fábrica de imágenes con nuestra marca. Por eso no se propone.

### 8.5 Datos personales

Según la AAIP, un pedido de acceso se responde en 10 días corridos, y uno de rectificación o supresión en 5 días hábiles [17]. Hoy no hay forma de borrar una cuenta. Hace falta:

- "Descargar mis datos" y "Borrar mi cuenta" en `/es/cuenta`. Borrar elimina paneles, publicaciones e imágenes.
- Una política de privacidad que nombre los paneles y la firma pública.
- Consultar con un abogado la inscripción de la base y el tratamiento de lectores de la Unión Europea. No lo verificamos.

### 8.6 Buscadores

Las publicaciones salen con `noindex` y fuera del sitemap. Son contenido de terceros, muchas serán casi iguales y arrastrarían la reputación del sitio. `robots.txt` no se toca (`apps/landing/app/robots.ts`): si se bloqueara la ruta, las redes que lo respetan no mostrarían la vista previa. En la opción Completa se indexan solo las públicas revisadas.

### 8.7 Accesibilidad

- `lang` correcto por idioma, y arreglar el del sitio.
- `og:image:alt` con título, número, unidad y fecha.
- Cada gráfico de la página compartida con su tabla.
- El dorado `#b39b56` sobre blanco tiene un contraste cercano a 2,7:1. Sirve para el ícono, no para texto.
- El diálogo se maneja con teclado, y "Enlace copiado" se anuncia.

## 9. Tres opciones

| | Mínima | **Recomendada** | Completa |
|---|---|---|---|
| Permisos | A | **B** (o C, si lo preferís) | B |
| Guardar | Hasta 10 paneles | **50 paneles, "Mis paneles", aviso de cambios sin guardar** | Además, historial de versiones |
| Compartir | URL corta con foto | **URL corta con foto, retiro, vencimiento y denuncia** | Además, en vivo, perfil público y galería |
| Imagen | Una, general | **Cuatro diseños** | Además, en vivo |
| Diálogo | Copiar enlace | **Botones por red con vista previa, texto sugerido y descarga** | Además, insertar y PDF |
| Autor | Nombre | **Nombre, alias, rol, organización y nota** | Además, organización verificada |
| Modelo del chat | Como hoy | **Con cuenta y cupo por persona** | Cupos por tipo de cuenta |
| ¿Cumple lo que pediste? | No en el formato por red ni en lo que depende del autor | **Sí, salvo que deja probar el armado sin cuenta** | Sí, y suma lo que no pediste |
| Tamaño | Chico: 2 o 3 pull requests | **Mediano: 5 o 6** | Grande: 10 o más, por etapas |
| Qué posterga | Redes, perfil, moderación con pantalla | **En vivo, insertar, PDF, versiones, galería** | Nada de este documento |

**Áreas que toca cada una**

| Área | Mínima | Recomendada | Completa |
|---|---|---|---|
| `workers/api/src/routes/public-auth.ts`, `auth/cookies.ts` | Sesión más larga, email verificado, contraseña | Igual, más Turnstile y borrar cuenta | Igual, más organizaciones |
| `packages/db-cloudflare` | Paneles y publicaciones | Igual, más perfiles y denuncias | Igual, más versiones |
| `packages/economy` | `shareCard`, un formato | Cuatro formatos, reglas por licencia | Más tipos de widget en la imagen |
| `workers/economy` | Sesión, rutas, bucket, resvg | Igual, más cupos | Igual, más cola de redibujo |
| `apps/landing/app/economy` | Botón Guardar | Barra nueva, diálogos, tarjeta en solo lectura | Igual, más insertar |
| `apps/landing/app/es/economia/p/[id]` y `app/economy/p/[id]` (nuevas) | Página pública | Igual | Igual, más `/insertar` |
| `apps/landing/lib/site-meta.ts`, `layout.tsx` | Imagen genérica, `es_AR`, `lang` | Igual | Igual, más indexación |
| `PublicApp.tsx` | Separar `Header` y `SiteFooter` para poder usarlos en la página nueva | Igual, más "Mis paneles" en Cuenta | Igual, más perfil público |
| Admin | Ocultar por base de datos | Pantalla de denuncias | Igual, más verificación |

**Orden sugerido de la Recomendada**

1. Cuentas: sesión de 30 días, email verificado, recuperar contraseña, Turnstile, ingreso dentro del panel.
2. Guardar y "Mis paneles".
3. `shareCard`, la medición de CPU y la prueba de la vista previa en cada red. Ahí se confirman el motor de la imagen y las dos direcciones.
4. Publicar: foto, página pública, imagen general, retiro y denuncia.
5. Diálogo por red y los otros tres diseños.
6. Cupo del modelo por persona.

Después del paso 2 ya hay algo útil en producción, y cada paso siguiente se puede frenar sin romper el anterior.

## 10. Lo que tenés que decidir

| # | Decisión | Mi recomendación |
|---|---|---|
| 1 | ¿Qué opción? | **Recomendada** |
| 2 | ¿Se puede armar sin cuenta (B) o solo leer (C)? | **B.** C es tu pedido literal; B trae más registros |
| 3 | ¿El modelo pago pide cuenta? ¿Con qué cupo? | **Sí, 20 mensajes por día** |
| 4 | ¿Lo compartido es foto o en vivo? | **Foto**, con el botón "Ver con los datos de hoy" |
| 5 | ¿Activás Workers Paid (USD 5 por mes)? | **Sí.** Si no, las imágenes salen con Browser Run, más lentas y con tope diario |
| 6 | ¿Qué series se pueden publicar? | **La tabla de 8.1:** FMI y data912 afuera hasta tener permiso; BYMA nunca |
| 7 | ¿Aceptás el riesgo del BCRA y ArgentinaDatos en imágenes? | **BCRA sí, con cita. ArgentinaDatos sí, con "No oficial"**, y con un interruptor para retirarlas. Conviene pedir los permisos ya |
| 8 | ¿Insignias profesionales? | **No.** Rol declarado por el autor |
| 9 | ¿Email verificado para publicar? | **Sí** |
| 10 | ¿Qué proveedor manda los emails? | A definir: hay que cotizar |
| 11 | ¿Quién revisa las denuncias? | **Vos al principio**, con aviso por email |
| 12 | ¿Las publicaciones aparecen en Google? | **No** en la primera versión |
| 13 | ¿Qué tipografía usa la marca en las imágenes? | **Inter** (ya está en el repositorio, licencia OFL) y una serif libre, como Source Serif 4 |
| 14 | ¿Reemplazamos el favicon de Paperclip? | **Sí**, por el ícono de Ciutatis |
| 15 | Hoy cualquiera puede usar "Copiar enlace". Con B, quien no tiene cuenta lo pierde. ¿Va? | **Sí**, porque lo pediste para registrados. Los enlaces ya repartidos siguen abriendo. Si preferís no quitar nada, queda el enlace largo, sin imagen, para quien no tiene cuenta |

## Fuentes

Todas consultadas el 2026-12-21.

1. X, tarjetas (terceros): <https://kb.theseoframework.com/kb/twitter-cards-and-x-sharing/>. Las páginas oficiales de `developer.x.com` y `docs.x.com` sobre tarjetas no se pudieron leer.
2. X, peso y caché (terceros): <https://screenhance.com/blog/twitter-card-dimensions-2026>, <https://link.boo/guides/x-link-card-not-showing>. Leídas a través del buscador.
3. LinkedIn: <https://www.linkedin.com/help/linkedin/answer/a521928>
4. LinkedIn, Post Inspector: <https://www.linkedin.com/help/linkedin/answer/a6233775>
5. Meta, imágenes: <https://developers.facebook.com/docs/sharing/webmasters/images/>
6. Meta, etiquetas: <https://developers.facebook.com/docs/sharing/webmasters/>
7. Meta, buenas prácticas: <https://developers.facebook.com/docs/sharing/best-practices/>
8. WhatsApp: <https://developers.facebook.com/docs/whatsapp/link-previews/>
9. Slack: <https://api.slack.com/robots>, <https://docs.slack.dev/messaging/unfurling-links-in-messages/>
10. Discord: <https://docs.discord.com/developers/link-previews/overview>
11. Instagram: <https://developers.facebook.com/docs/instagram-platform/sharing-to-stories/>
12. Historias, zona segura (terceros, leída a través del buscador): <https://www.shopify.com/blog/instagram-story-size>
13. Menú de compartir del sistema: <https://caniuse.com/web-share>, <https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share>
14. WhatsApp, `wa.me`: <https://faq.whatsapp.com/5913398998672934>
15. Telegram, compartir: <https://core.telegram.org/widgets/share>
16. X, intents: <https://docs.x.com/x-for-websites/web-intents/overview>
17. AAIP: <https://www.argentina.gob.ar/aaip/datospersonales/derechos>
18. Meta, URL canónica: <https://developers.facebook.com/docs/sharing/webmasters/getting-started/versioned-link>
19. Telegram, refresco (terceros): <https://support.wix.com/en/article/updating-your-pages-link-preview-image-in-telegram>

Para la infraestructura: [límites de Workers](https://developers.cloudflare.com/workers/platform/limits/) (10 ms de CPU en Free, 128 MB de memoria, 64 MiB de código), [precios de Workers](https://developers.cloudflare.com/workers/platform/pricing/), [R2](https://developers.cloudflare.com/r2/pricing/), [D1](https://developers.cloudflare.com/d1/platform/limits/), [Browser Run](https://developers.cloudflare.com/browser-run/pricing/) y [sus límites](https://developers.cloudflare.com/browser-run/limits/), [Turnstile](https://developers.cloudflare.com/turnstile/plans/), [`ImageResponse` de Next](https://nextjs.org/docs/app/api-reference/functions/image-response), [Satori](https://github.com/vercel/satori) y [Open Graph](https://ogp.me/).

## Lo que no se pudo verificar

- **X:** ninguna medida, peso ni caché de fuente oficial. Tampoco los parámetros del intent.
- **Telegram:** medidas, caché y refresco. **LinkedIn:** duración de la caché y dirección para compartir. **Facebook:** dirección para compartir.
- **El formato por red (6.1), que es el centro del pedido:** si X respeta una `twitter:image` distinta de `og:image`, si WhatsApp sigue o no el `og:url`, y si la imagen cuadrada se ve mejor que la apaisada. Hay que probarlo en un teléfono, con una página de ejemplo.
- **Historias:** la zona segura, y qué navegadores comparten archivos.
- **El plan de Cloudflare de la cuenta.** `DESIGN.md:1111` dice que no se activa Workers Paid; no se consultó la cuenta.
- **El tiempo y el peso de las imágenes.** Son estimaciones.
- **Que `resvg` corra bien en este worker.** OpenNext 1.20.20 trae un ajuste para la librería equivalente de Next, pero nadie lo probó en este proyecto.
