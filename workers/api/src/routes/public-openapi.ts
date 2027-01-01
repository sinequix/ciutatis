import { Hono } from "hono";
import type { AppEnv } from "../lib/types.js";

const json = { "application/json": { schema: { $ref: "#/components/schemas/Error" } } };

function bilingual(es: string, en: string, curl: string) {
  return `${es}\n\n${en}\n\n\`\`\`\n${curl}\n\`\`\``;
}

export const PUBLIC_OPENAPI_DOCUMENT = {
  openapi: "3.1.0",
  info: {
    title: "Ciutatis Public API",
    version: "1.0.0",
    summary: "API pública de Ciutatis para periodistas y desarrolladores. Public Ciutatis API for journalists and developers.",
    description:
      "Especificación OpenAPI 3.1 de los endpoints públicos de Ciutatis en ciutatis.com. Cubre el portal ciudadano (`/api/public/*`), la salud del worker (`/api/health`) y el panel de economía (`/api/economy/*`). Las rutas de operadores (`/api/companies`, `/api/auth`) no forman parte de esta API.\n\nOpenAPI 3.1 specification of Ciutatis public endpoints on ciutatis.com. It covers the citizen portal (`/api/public/*`), worker health (`/api/health`) and the economy panel (`/api/economy/*`). Operator routes (`/api/companies`, `/api/auth`) are outside this API.",
  },
  servers: [
    { url: "https://ciutatis.com", description: "Sitio público / Public site" },
    { url: "https://www.ciutatis.com", description: "Alias www / www alias" },
  ],
  tags: [
    { name: "health", description: "Salud del servicio / Service health" },
    { name: "institutions", description: "Instituciones públicas / Public institutions" },
    { name: "requests", description: "Solicitudes ciudadanas / Citizen requests" },
    { name: "feeds", description: "Feeds Atom de solicitudes / Atom feeds of requests" },
    { name: "comments", description: "Comentarios y seguimientos / Comments and follow-ups" },
    { name: "auth", description: "Cuentas ciudadanas / Citizen accounts" },
    { name: "me", description: "Actividad de la cuenta firmada / Signed-in account activity" },
    { name: "geo", description: "Búsqueda geográfica / Geographic search" },
    { name: "collaborate", description: "Aportes de documentos / Document contributions" },
    { name: "contact", description: "Formulario de contacto / Contact form" },
    { name: "economy", description: "Series, panel y documentos de economía / Economy series, panel and documents" },
    { name: "openapi", description: "Esta especificación / This specification" },
  ],
  paths: {
    "/api/public/openapi.json": {
      get: {
        tags: ["openapi"],
        operationId: "getPublicOpenApi",
        summary: "Especificación OpenAPI / OpenAPI specification",
        description: bilingual(
          "Devuelve este documento OpenAPI 3.1. Cacheable 5 minutos. CORS abierto.",
          "Returns this OpenAPI 3.1 document. Cacheable for 5 minutes. Open CORS.",
          "curl -sS https://ciutatis.com/api/public/openapi.json",
        ),
        responses: {
          "200": {
            description: "Documento OpenAPI 3.1 / OpenAPI 3.1 document",
            content: { "application/json": { schema: { type: "object" } } },
          },
        },
      },
    },
    "/api/health": {
      get: {
        tags: ["health"],
        operationId: "getApiHealth",
        summary: "Salud del worker de API / API worker health",
        description: bilingual(
          "Estado del worker de la API pública y de administración.",
          "Status of the public and admin API worker.",
          "curl -sS https://ciutatis.com/api/health",
        ),
        responses: {
          "200": {
            description: "Worker en servicio / Worker is serving",
            content: { "application/json": { schema: { $ref: "#/components/schemas/ApiHealth" } } },
          },
        },
      },
    },
    "/api/public/search": {
      get: {
        tags: ["institutions", "geo"],
        operationId: "searchPublic",
        summary: "Buscar instituciones y lugares / Search institutions and places",
        description: bilingual(
          "Busca instituciones y lugares públicos por texto.",
          "Search public institutions and places by text.",
          "curl -sS 'https://ciutatis.com/api/public/search?q=tandil'",
        ),
        parameters: [{ $ref: "#/components/parameters/q" }],
        responses: {
          "200": {
            description: "Resultados mixtos / Mixed results",
            content: {
              "application/json": {
                schema: { type: "array", items: { $ref: "#/components/schemas/PublicSearchResult" } },
              },
            },
          },
        },
      },
    },
    "/api/public/institutions": {
      get: {
        tags: ["institutions"],
        operationId: "listPublicInstitutions",
        summary: "Listar instituciones / List institutions",
        description: bilingual(
          "Lista las instituciones activas o en pausa que el portal publica. Sin `limit` ni `cursor` devuelve la lista completa. Con paginación, `limit` por defecto es 20 y el máximo 100. `X-Total-Count` es el total filtrado. `Link` con `rel=\"next\"` aparece cuando hay otra página.",
          "Lists active or paused institutions that the portal publishes. Without `limit` or `cursor` it returns the full list. With pagination, `limit` defaults to 20 and caps at 100. `X-Total-Count` is the filtered total. `Link` with `rel=\"next\"` is present when another page exists.",
          "curl -sS 'https://ciutatis.com/api/public/institutions?q=tandil&limit=20'",
        ),
        parameters: [
          { $ref: "#/components/parameters/q" },
          { $ref: "#/components/parameters/limit" },
          { $ref: "#/components/parameters/cursor" },
        ],
        responses: {
          "200": {
            description: "Instituciones / Institutions",
            headers: {
              "X-Total-Count": { $ref: "#/components/headers/XTotalCount" },
              Link: { $ref: "#/components/headers/LinkNext" },
            },
            content: {
              "application/json": {
                schema: { type: "array", items: { $ref: "#/components/schemas/PublicInstitution" } },
              },
            },
          },
        },
      },
    },
    "/api/public/institutions/{institutionSlug}": {
      get: {
        tags: ["institutions"],
        operationId: "getPublicInstitution",
        summary: "Detalle de una institución / Institution detail",
        description: bilingual(
          "Devuelve una institución por slug, con si acepta solicitudes y el modo de ingreso (`agent` o `human_triage`).",
          "Returns one institution by slug, including whether it accepts requests and the intake mode (`agent` or `human_triage`).",
          "curl -sS https://ciutatis.com/api/public/institutions/tan-municipalidad-de-tandil",
        ),
        parameters: [{ $ref: "#/components/parameters/institutionSlug" }],
        responses: {
          "200": {
            description: "Institución / Institution",
            content: { "application/json": { schema: { $ref: "#/components/schemas/PublicInstitutionDetail" } } },
          },
          "404": { description: "No encontrada / Not found", content: json },
        },
      },
    },
    "/api/public/places/{pathPrefix}": {
      get: {
        tags: ["geo"],
        operationId: "getPublicPlace",
        summary: "Lugar por path / Place by path",
        description: bilingual(
          "Devuelve un lugar público por su prefijo de ruta, por ejemplo `/ar/municipio/7000-tandil`.",
          "Returns a public place by its path prefix, for example `/ar/municipio/7000-tandil`.",
          "curl -sS 'https://ciutatis.com/api/public/places/%2Far%2Fmunicipio%2F7000-tandil'",
        ),
        parameters: [
          {
            name: "pathPrefix",
            in: "path",
            required: true,
            schema: { type: "string" },
            description: "Prefijo de ruta URL-encoded / URL-encoded path prefix",
          },
        ],
        responses: {
          "200": {
            description: "Lugar / Place",
            content: { "application/json": { schema: { $ref: "#/components/schemas/PublicPlace" } } },
          },
          "404": { description: "No encontrado / Not found", content: json },
        },
      },
    },
    "/api/public/places": {
      post: {
        tags: ["geo"],
        operationId: "createPublicPlace",
        summary: "Crear un lugar desde Nominatim / Create a place from Nominatim",
        description: bilingual(
          "Crea o reutiliza un lugar a partir de un resultado de Nominatim.",
          "Creates or reuses a place from a Nominatim result.",
          "curl -sS -X POST https://ciutatis.com/api/public/places -H 'content-type: application/json' -d '{\"osm_type\":\"relation\",\"osm_id\":\"123\"}'",
        ),
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", additionalProperties: true } } },
        },
        responses: {
          "201": {
            description: "Lugar creado / Place created",
            content: { "application/json": { schema: { $ref: "#/components/schemas/PublicPlace" } } },
          },
          "400": { description: "Cuerpo inválido / Invalid body", content: json },
        },
      },
    },
    "/api/public/geo/search": {
      get: {
        tags: ["geo"],
        operationId: "searchPublicGeo",
        summary: "Buscar entidades geográficas / Search geographic entities",
        description: bilingual(
          "Busca provincias, municipios y localidades en la capa geográfica canónica.",
          "Search provinces, municipalities and localities in the canonical geographic layer.",
          "curl -sS 'https://ciutatis.com/api/public/geo/search?q=tandil&country=ar'",
        ),
        parameters: [
          { name: "q", in: "query", schema: { type: "string" }, description: "Texto de búsqueda / Search text" },
          { name: "country", in: "query", schema: { type: "string", default: "ar" } },
          { name: "levels", in: "query", schema: { type: "string" }, description: "Niveles separados por coma / Comma-separated levels" },
          { name: "max", in: "query", schema: { type: "integer" } },
        ],
        responses: {
          "200": {
            description: "Entidades / Entities",
            content: {
              "application/json": {
                schema: { type: "array", items: { $ref: "#/components/schemas/PublicGeoEntity" } },
              },
            },
          },
        },
      },
    },
    "/api/public/geo/by-path": {
      get: {
        tags: ["geo"],
        operationId: "getPublicGeoByPath",
        summary: "Entidad geográfica por path / Geographic entity by path",
        description: bilingual(
          "Devuelve una entidad geográfica y su cadena de padres.",
          "Returns a geographic entity and its parent chain.",
          "curl -sS 'https://ciutatis.com/api/public/geo/by-path?path=/ar/municipio/7000-tandil'",
        ),
        parameters: [{ name: "path", in: "query", required: true, schema: { type: "string" } }],
        responses: {
          "200": {
            description: "Entidad / Entity",
            content: { "application/json": { schema: { $ref: "#/components/schemas/PublicGeoEntityDetail" } } },
          },
          "400": { description: "Falta path / path is required", content: json },
          "404": { description: "No encontrada / Not found", content: json },
        },
      },
    },
    "/api/public/geo/children": {
      get: {
        tags: ["geo"],
        operationId: "listPublicGeoChildren",
        summary: "Hijos de una entidad geográfica / Children of a geographic entity",
        description: bilingual(
          "Lista los hijos de una entidad, con paginación.",
          "Lists the children of an entity, with pagination.",
          "curl -sS 'https://ciutatis.com/api/public/geo/children?id=ar-06'",
        ),
        parameters: [
          { name: "id", in: "query", required: true, schema: { type: "string" } },
          { name: "level", in: "query", schema: { type: "string" } },
          { name: "offset", in: "query", schema: { type: "integer" } },
          { name: "max", in: "query", schema: { type: "integer" } },
        ],
        responses: {
          "200": {
            description: "Página de hijos / Children page",
            content: { "application/json": { schema: { $ref: "#/components/schemas/PublicGeoChildrenPage" } } },
          },
          "400": { description: "Falta id / id is required", content: json },
        },
      },
    },
    "/api/public/nominatim/search": {
      get: {
        tags: ["geo"],
        operationId: "searchNominatim",
        summary: "Buscar en Nominatim / Search Nominatim",
        description: bilingual(
          "Proxy de búsqueda OpenStreetMap Nominatim usado por el portal.",
          "OpenStreetMap Nominatim search proxy used by the portal.",
          "curl -sS 'https://ciutatis.com/api/public/nominatim/search?q=tandil&country=ar'",
        ),
        parameters: [
          { name: "q", in: "query", required: true, schema: { type: "string" } },
          { name: "country", in: "query", schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Resultados Nominatim / Nominatim results", content: { "application/json": { schema: { type: "array", items: { type: "object" } } } } },
          "400": { description: "Falta q / Query required", content: json },
        },
      },
    },
    "/api/public/nominatim/lookup": {
      get: {
        tags: ["geo"],
        operationId: "lookupNominatim",
        summary: "Lookup Nominatim por OSM / Nominatim lookup by OSM id",
        description: bilingual(
          "Recupera un objeto OSM por tipo e id.",
          "Fetches an OSM object by type and id.",
          "curl -sS 'https://ciutatis.com/api/public/nominatim/lookup?osm_type=R&osm_id=123'",
        ),
        parameters: [
          { name: "osm_type", in: "query", required: true, schema: { type: "string" } },
          { name: "osm_id", in: "query", required: true, schema: { type: "string" } },
        ],
        responses: {
          "200": { description: "Objeto OSM / OSM object", content: { "application/json": { schema: { type: "object" } } } },
          "400": { description: "Faltan parámetros / Missing parameters", content: json },
          "404": { description: "No encontrado / Not found", content: json },
        },
      },
    },
    "/api/public/requests": {
      get: {
        tags: ["requests"],
        operationId: "listPublicRequests",
        summary: "Listar solicitudes públicas / List public requests",
        description: bilingual(
          "Lista solicitudes publicadas. Se puede filtrar por institución, estado, categoría y texto. `institution` es alias de `institutionSlug` y `status` de `publicStatus`. Sin `limit` ni `cursor` devuelve la lista completa. Con paginación, `limit` por defecto es 20 y el máximo 100. `X-Total-Count` es el total filtrado. `Link` con `rel=\"next\"` aparece cuando hay otra página.",
          "Lists published requests. Filter by institution, status, category and text. `institution` aliases `institutionSlug` and `status` aliases `publicStatus`. Without `limit` or `cursor` it returns the full list. With pagination, `limit` defaults to 20 and caps at 100. `X-Total-Count` is the filtered total. `Link` with `rel=\"next\"` is present when another page exists.",
          "curl -sS 'https://ciutatis.com/api/public/requests?institution=tan-municipalidad-de-tandil&status=triage&limit=20'",
        ),
        parameters: [
          { name: "institutionSlug", in: "query", schema: { type: "string" }, description: "Slug de la institución / Institution slug" },
          { name: "institution", in: "query", schema: { type: "string" }, description: "Alias de institutionSlug / Alias of institutionSlug" },
          { name: "publicStatus", in: "query", schema: { $ref: "#/components/schemas/PublicRequestStatus" } },
          { name: "status", in: "query", schema: { $ref: "#/components/schemas/PublicRequestStatus" }, description: "Alias de publicStatus / Alias of publicStatus" },
          { name: "category", in: "query", schema: { $ref: "#/components/schemas/PublicRequestCategory" } },
          { $ref: "#/components/parameters/q" },
          { $ref: "#/components/parameters/limit" },
          { $ref: "#/components/parameters/cursor" },
        ],
        responses: {
          "200": {
            description: "Solicitudes / Requests",
            headers: {
              "X-Total-Count": { $ref: "#/components/headers/XTotalCount" },
              Link: { $ref: "#/components/headers/LinkNext" },
            },
            content: {
              "application/json": {
                schema: { type: "array", items: { $ref: "#/components/schemas/PublicRequestSummary" } },
              },
            },
          },
        },
      },
      post: {
        tags: ["requests"],
        operationId: "createPublicRequest",
        summary: "Crear una solicitud / Create a request",
        description: bilingual(
          "Publica una solicitud ciudadana. El modo puede ser `anonymous`, `guest` o `account`. Hay límite por conexión.",
          "Publishes a citizen request. Mode may be `anonymous`, `guest` or `account`. There is a per-connection limit.",
          "curl -sS -X POST https://ciutatis.com/api/public/requests -H 'content-type: application/json' -d '{\"institutionSlug\":\"tan-municipalidad-de-tandil\",\"submissionMode\":\"anonymous\",\"title\":\"Bache en la esquina\",\"description\":\"Hay un bache grande frente a la escuela.\",\"category\":\"infrastructure\",\"locale\":\"es\",\"sourcePath\":\"/es/portal/tan-municipalidad-de-tandil\"}'",
        ),
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/PublicRequestCreate" } } },
        },
        responses: {
          "201": {
            description: "Solicitud creada / Request created",
            content: { "application/json": { schema: { $ref: "#/components/schemas/PublicRequestCreateResult" } } },
          },
          "400": { description: "Cuerpo inválido / Invalid body", content: json },
          "429": { description: "Límite de intentos / Rate limited", content: json },
        },
      },
    },
    "/api/public/feeds/requests.xml": {
      get: {
        tags: ["feeds", "requests"],
        operationId: "getPublicRequestsAtomFeed",
        summary: "Feed Atom de solicitudes / Atom feed of requests",
        description: bilingual(
          "Devuelve las últimas solicitudes públicas en Atom 1.0. Cacheable 5 minutos. CORS abierto.",
          "Returns the latest public requests as Atom 1.0. Cacheable for 5 minutes. Open CORS.",
          "curl -sS https://ciutatis.com/api/public/feeds/requests.xml",
        ),
        responses: {
          "200": {
            description: "Feed Atom 1.0 / Atom 1.0 feed",
            content: { "application/atom+xml": { schema: { type: "string" } } },
          },
        },
      },
    },
    "/api/public/institutions/{institutionSlug}/feed.xml": {
      get: {
        tags: ["feeds", "institutions", "requests"],
        operationId: "getPublicInstitutionAtomFeed",
        summary: "Feed Atom de una institución / Institution Atom feed",
        description: bilingual(
          "Devuelve las últimas solicitudes públicas de una institución en Atom 1.0. Responde 404 si la institución no existe.",
          "Returns the latest public requests of one institution as Atom 1.0. Answers 404 when the institution does not exist.",
          "curl -sS https://ciutatis.com/api/public/institutions/tan-municipalidad-de-tandil/feed.xml",
        ),
        parameters: [{ $ref: "#/components/parameters/institutionSlug" }],
        responses: {
          "200": {
            description: "Feed Atom 1.0 / Atom 1.0 feed",
            content: { "application/atom+xml": { schema: { type: "string" } } },
          },
          "404": { description: "No encontrada / Not found", content: json },
        },
      },
    },
    "/api/public/requests/{publicId}": {
      get: {
        tags: ["requests"],
        operationId: "getPublicRequest",
        summary: "Detalle de una solicitud / Request detail",
        description: bilingual(
          "Devuelve el texto publicado, el estado, las actualizaciones, la línea de tiempo verificable y las métricas de tiempo de una solicitud.",
          "Returns the published text, status, updates, verifiable timeline and time metrics of a request.",
          "curl -sS https://ciutatis.com/api/public/requests/TAN-1-abc",
        ),
        parameters: [{ $ref: "#/components/parameters/publicId" }],
        responses: {
          "200": {
            description: "Detalle / Detail",
            content: { "application/json": { schema: { $ref: "#/components/schemas/PublicRequestDetail" } } },
          },
          "404": { description: "No encontrada / Not found", content: json },
        },
      },
    },
    "/api/public/requests/{publicId}/comments": {
      post: {
        tags: ["comments"],
        operationId: "addPublicRequestComment",
        summary: "Agregar un comentario / Add a comment",
        description: bilingual(
          "Agrega un seguimiento a una solicitud. Las anónimas no aceptan comentarios. El modo guest usa `recoveryToken`.",
          "Adds a follow-up to a request. Anonymous requests do not accept comments. Guest mode uses `recoveryToken`.",
          "curl -sS -X POST https://ciutatis.com/api/public/requests/TAN-1-abc/comments -H 'content-type: application/json' -d '{\"body\":\"Sigue igual esta mañana.\",\"recoveryToken\":\"token-de-recupero\"}'",
        ),
        parameters: [{ $ref: "#/components/parameters/publicId" }],
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/PublicRequestComment" } } },
        },
        responses: {
          "201": {
            description: "Comentario aceptado / Comment accepted",
            content: { "application/json": { schema: { type: "object", properties: { ok: { type: "boolean" } } } } },
          },
          "400": { description: "Cuerpo inválido / Invalid body", content: json },
          "429": { description: "Límite de intentos / Rate limited", content: json },
        },
      },
    },
    "/api/public/auth/config": {
      get: {
        tags: ["auth"],
        operationId: "getPublicAuthConfig",
        summary: "Configuración de cuentas / Account configuration",
        description: bilingual(
          "Indica la clave pública de Turnstile y si el sitio puede enviar email.",
          "Reports the Turnstile site key and whether the site can send email.",
          "curl -sS https://ciutatis.com/api/public/auth/config",
        ),
        responses: {
          "200": {
            description: "Configuración / Configuration",
            content: { "application/json": { schema: { $ref: "#/components/schemas/PublicAuthConfig" } } },
          },
        },
      },
    },
    "/api/public/auth/session": {
      get: {
        tags: ["auth"],
        operationId: "getPublicAuthSession",
        summary: "Sesión ciudadana / Citizen session",
        description: bilingual(
          "Devuelve el usuario firmado o `{ user: null }` si no hay sesión. No responde 401.",
          "Returns the signed-in user or `{ user: null }` when anonymous. It does not answer 401.",
          "curl -sS https://ciutatis.com/api/public/auth/session -H 'cookie: ciutatis_session=...'",
        ),
        responses: {
          "200": {
            description: "Sesión / Session",
            content: { "application/json": { schema: { $ref: "#/components/schemas/PublicAuthSession" } } },
          },
        },
      },
    },
    "/api/public/auth/sign-up": {
      post: {
        tags: ["auth"],
        operationId: "publicAuthSignUp",
        summary: "Crear cuenta ciudadana / Create a citizen account",
        description: bilingual(
          "Registra una cuenta con nombre, email y contraseña. Puede exigir Turnstile.",
          "Registers an account with name, email and password. Turnstile may be required.",
          "curl -sS -X POST https://ciutatis.com/api/public/auth/sign-up -H 'content-type: application/json' -d '{\"name\":\"Ana\",\"email\":\"ana@example.com\",\"password\":\"correct horse\",\"locale\":\"es\"}'",
        ),
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/PublicSignUp" } } },
        },
        responses: {
          "200": {
            description: "Cuenta creada / Account created",
            content: { "application/json": { schema: { $ref: "#/components/schemas/PublicAuthSession" } } },
          },
          "400": { description: "Datos inválidos / Invalid data", content: json },
          "403": { description: "Turnstile rechazado / Turnstile rejected", content: json },
          "409": { description: "El email ya existe / Email already exists", content: json },
          "429": { description: "Límite de intentos / Rate limited", content: json },
        },
      },
    },
    "/api/public/auth/sign-in": {
      post: {
        tags: ["auth"],
        operationId: "publicAuthSignIn",
        summary: "Iniciar sesión / Sign in",
        description: bilingual(
          "Abre una sesión ciudadana con email y contraseña.",
          "Opens a citizen session with email and password.",
          "curl -sS -X POST https://ciutatis.com/api/public/auth/sign-in -H 'content-type: application/json' -d '{\"email\":\"ana@example.com\",\"password\":\"correct horse\"}'",
        ),
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/PublicSignIn" } } },
        },
        responses: {
          "200": {
            description: "Sesión abierta / Session opened",
            content: { "application/json": { schema: { $ref: "#/components/schemas/PublicAuthSession" } } },
          },
          "400": { description: "Credenciales inválidas / Invalid credentials", content: json },
          "429": { description: "Límite de intentos / Rate limited", content: json },
        },
      },
    },
    "/api/public/auth/sign-out": {
      post: {
        tags: ["auth"],
        operationId: "publicAuthSignOut",
        summary: "Cerrar sesión / Sign out",
        description: bilingual(
          "Cierra la sesión ciudadana y borra la cookie.",
          "Closes the citizen session and clears the cookie.",
          "curl -sS -X POST https://ciutatis.com/api/public/auth/sign-out -H 'cookie: ciutatis_session=...'",
        ),
        responses: {
          "200": {
            description: "Sesión cerrada / Session closed",
            content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" } } } } },
          },
          "429": { description: "Límite de intentos / Rate limited", content: json },
        },
      },
    },
    "/api/public/auth/verify-email/send": {
      post: {
        tags: ["auth"],
        operationId: "publicAuthSendVerifyEmail",
        summary: "Reenviar verificación de email / Resend email verification",
        description: bilingual(
          "Envía de nuevo el enlace de verificación a la cuenta firmada.",
          "Sends the verification link again to the signed-in account.",
          "curl -sS -X POST https://ciutatis.com/api/public/auth/verify-email/send -H 'content-type: application/json' -H 'cookie: ciutatis_session=...' -d '{\"locale\":\"es\"}'",
        ),
        responses: {
          "200": { description: "Resultado del envío / Send outcome", content: { "application/json": { schema: { type: "object" } } } },
          "401": { description: "No hay sesión / Not signed in", content: json },
          "429": { description: "Límite de intentos / Rate limited", content: json },
        },
      },
    },
    "/api/public/auth/verify-email": {
      post: {
        tags: ["auth"],
        operationId: "publicAuthVerifyEmail",
        summary: "Confirmar email / Confirm email",
        description: bilingual(
          "Confirma el email con el token del enlace. Abrir el enlace solo no consume el token.",
          "Confirms the email with the token from the link. Opening the link alone does not consume the token.",
          "curl -sS -X POST https://ciutatis.com/api/public/auth/verify-email -H 'content-type: application/json' -d '{\"token\":\"...\"}'",
        ),
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", required: ["token"], properties: { token: { type: "string" } } } } },
        },
        responses: {
          "200": { description: "Email verificado / Email verified", content: { "application/json": { schema: { type: "object", properties: { verified: { type: "boolean" } } } } } },
          "400": { description: "Enlace inválido / Invalid link", content: json },
          "429": { description: "Límite de intentos / Rate limited", content: json },
        },
      },
    },
    "/api/public/auth/password-reset": {
      post: {
        tags: ["auth"],
        operationId: "publicAuthPasswordReset",
        summary: "Pedir recupero de contraseña / Request a password reset",
        description: bilingual(
          "Pide un enlace de recupero. La respuesta no revela si el email tiene cuenta.",
          "Requests a reset link. The answer does not reveal whether the email has an account.",
          "curl -sS -X POST https://ciutatis.com/api/public/auth/password-reset -H 'content-type: application/json' -d '{\"email\":\"ana@example.com\",\"locale\":\"es\"}'",
        ),
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", required: ["email"], properties: { email: { type: "string" }, locale: { type: "string" } } } } },
        },
        responses: {
          "200": { description: "Pedido aceptado / Request accepted", content: { "application/json": { schema: { type: "object", properties: { requested: { type: "boolean" } } } } } },
          "400": { description: "Email inválido / Invalid email", content: json },
          "429": { description: "Límite de intentos / Rate limited", content: json },
          "503": { description: "El sitio no puede enviar email / Site cannot send email", content: json },
        },
      },
    },
    "/api/public/auth/password-reset/confirm": {
      post: {
        tags: ["auth"],
        operationId: "publicAuthPasswordResetConfirm",
        summary: "Confirmar nueva contraseña / Confirm a new password",
        description: bilingual(
          "Cambia la contraseña con el token del enlace y cierra las sesiones.",
          "Changes the password with the token from the link and closes sessions.",
          "curl -sS -X POST https://ciutatis.com/api/public/auth/password-reset/confirm -H 'content-type: application/json' -d '{\"token\":\"...\",\"password\":\"new correct horse\"}'",
        ),
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", required: ["token", "password"], properties: { token: { type: "string" }, password: { type: "string" } } },
            },
          },
        },
        responses: {
          "200": { description: "Contraseña cambiada / Password changed", content: { "application/json": { schema: { type: "object", properties: { changed: { type: "boolean" } } } } } },
          "400": { description: "Enlace o contraseña inválidos / Invalid link or password", content: json },
          "429": { description: "Límite de intentos / Rate limited", content: json },
        },
      },
    },
    "/api/public/auth/delete-account": {
      get: {
        tags: ["auth"],
        operationId: "publicAuthDeleteAccountPreview",
        summary: "Qué deja una cuenta al borrarse / What an account leaves behind",
        description: bilingual(
          "Dice si la cuenta firmada puede borrarse desde acá y cuántos pedidos y documentos quedan sin ella. Una cuenta con rol o membresía en una institución no puede: la quita quien administra la institución.",
          "Says whether the signed-in account can be deleted from here, and how many requests and documents stay without it. An account with a role or a membership in an institution cannot: whoever administers the institution removes it.",
          "curl -sS https://ciutatis.com/api/public/auth/delete-account -H 'cookie: ciutatis_session=...'",
        ),
        responses: {
          "200": {
            description: "Lo que queda / What stays",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    allowed: { type: "boolean" },
                    reason: { type: ["string", "null"], enum: ["operator", null] },
                    requests: { type: "integer" },
                    openRequests: { type: "integer" },
                    contributions: { type: "integer" },
                  },
                },
              },
            },
          },
          "401": { description: "No hay sesión / Not signed in", content: json },
        },
      },
      post: {
        tags: ["auth"],
        operationId: "publicAuthDeleteAccount",
        summary: "Borrar la cuenta / Delete the account",
        description: bilingual(
          "Borra la cuenta firmada en el momento, con su contraseña. Cancela su suscripción y cierra sus enlaces compartidos antes. Los pedidos quedan en la institución sin decir de quién son; con `withdrawText` también se reemplaza su texto. Los documentos aportados quedan.",
          "Deletes the signed-in account at once, given its password. It cancels its subscription and closes its shared links first. Requests stay with the institution and stop saying whose they are; with `withdrawText` their text is replaced too. Contributed documents stay.",
          "curl -sS -X POST https://ciutatis.com/api/public/auth/delete-account -H 'content-type: application/json' -H 'cookie: ciutatis_session=...' -d '{\"password\":\"correct horse\",\"withdrawText\":false}'",
        ),
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", required: ["password"], properties: { password: { type: "string" }, withdrawText: { type: "boolean" } } },
            },
          },
        },
        responses: {
          "200": { description: "Cuenta borrada / Account deleted", content: { "application/json": { schema: { type: "object", properties: { deleted: { type: "boolean" } } } } } },
          "400": { description: "Contraseña incorrecta o faltante / Wrong or missing password", content: json },
          "401": { description: "No hay sesión / Not signed in", content: json },
          "409": { description: "Rol en una institución, o suscripción abierta / A role in an institution, or an open subscription", content: json },
          "429": { description: "Límite de intentos / Rate limited", content: json },
          "503": { description: "No se pudo cerrar lo que la cuenta tiene fuera de esta base; no se borró / What the account has outside this database could not be closed; it was not deleted", content: json },
        },
      },
    },
    "/api/public/me": {
      get: {
        tags: ["me"],
        operationId: "getPublicMe",
        summary: "Identidad de la cuenta / Account identity",
        description: bilingual(
          "Devuelve id, nombre y email de la cuenta ciudadana firmada.",
          "Returns id, name and email of the signed-in citizen account.",
          "curl -sS https://ciutatis.com/api/public/me -H 'cookie: ciutatis_session=...'",
        ),
        responses: {
          "200": { description: "Cuenta / Account", content: { "application/json": { schema: { $ref: "#/components/schemas/PublicUser" } } } },
          "401": { description: "No hay sesión / Not signed in", content: json },
        },
      },
    },
    "/api/public/me/requests": {
      get: {
        tags: ["me", "requests"],
        operationId: "listPublicMeRequests",
        summary: "Solicitudes de la cuenta / Account requests",
        description: bilingual(
          "Lista las solicitudes creadas con la cuenta firmada.",
          "Lists requests created with the signed-in account.",
          "curl -sS https://ciutatis.com/api/public/me/requests -H 'cookie: ciutatis_session=...'",
        ),
        responses: {
          "200": { description: "Solicitudes propias / Own requests", content: { "application/json": { schema: { type: "array", items: { type: "object" } } } } },
          "401": { description: "No hay sesión / Not signed in", content: json },
        },
      },
    },
    "/api/public/me/contributions": {
      get: {
        tags: ["me", "collaborate"],
        operationId: "listPublicMeContributions",
        summary: "Aportes de la cuenta / Account contributions",
        description: bilingual(
          "Lista los documentos aportados por la cuenta firmada.",
          "Lists documents contributed by the signed-in account.",
          "curl -sS https://ciutatis.com/api/public/me/contributions -H 'cookie: ciutatis_session=...'",
        ),
        responses: {
          "200": { description: "Aportes / Contributions", content: { "application/json": { schema: { type: "array", items: { type: "object" } } } } },
          "401": { description: "No hay sesión / Not signed in", content: json },
        },
      },
    },
    "/api/public/collaborate": {
      post: {
        tags: ["collaborate"],
        operationId: "uploadPublicContribution",
        summary: "Aportar un documento / Contribute a document",
        description: bilingual(
          "Aporta un documento público. Si Superparser está configurado, reenvía el archivo y responde 200. Si SUPERPARSER_URL está vacío, guarda el PDF, CSV o enlace en R2 bajo collaborate/pending/ para revisión manual y responde 202 con submissionId y mode=manual_review. El PDF o CSV debe coincidir en extensión y MIME, y no superar 10 MB. El mismo límite de intentos por conexión que el resto de escrituras públicas aplica a ambos modos.",
          "Contributes a public document. When Superparser is configured, the file is forwarded and the route answers 200. When SUPERPARSER_URL is empty, a PDF, CSV or public link is stored in R2 under collaborate/pending/ for manual review and the route answers 202 with submissionId and mode=manual_review. A PDF or CSV must match in extension and MIME type, and must be at most 10 MB. The same per-connection attempt limit as the other public writes applies in both modes.",
          "curl -sS -X POST https://ciutatis.com/api/public/collaborate -F 'file=@documento.pdf;type=application/pdf'",
        ),
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": {
              schema: {
                type: "object",
                properties: {
                  file: { type: "string", format: "binary" },
                  url: { type: "string", format: "uri" },
                  title: { type: "string" },
                  notes: { type: "string" },
                },
              },
            },
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  url: { type: "string", format: "uri" },
                  title: { type: "string" },
                  notes: { type: "string" },
                },
              },
            },
          },
        },
        responses: {
          "200": { description: "Documento procesado / Document processed", content: { "application/json": { schema: { type: "object" } } } },
          "202": {
            description: "Aporte en cola de revisión manual / Contribution queued for manual review",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["submissionId", "mode"],
                  properties: {
                    submissionId: { type: "string" },
                    mode: { type: "string", enum: ["manual_review"] },
                    status: { type: "string" },
                  },
                },
              },
            },
          },
          "400": { description: "Falta el archivo o el enlace / Missing file or link", content: json },
          "413": { description: "Archivo demasiado grande / File too large", content: json },
          "415": { description: "Tipo, MIME o contenido inválido / Invalid type, MIME or contents", content: json },
          "429": { description: "Límite de intentos / Rate limited", content: json },
          "503": { description: "Almacenamiento no disponible / Storage unavailable", content: json },
        },
      },
    },
    "/api/contact": {
      post: {
        tags: ["contact"],
        operationId: "submitContact",
        summary: "Enviar el formulario de contacto / Submit the contact form",
        description: bilingual(
          "Crea un ticket de contacto con nombre, email y mensaje.",
          "Creates a contact ticket with name, email and message.",
          "curl -sS -X POST https://ciutatis.com/api/contact -H 'content-type: application/json' -d '{\"name\":\"Ana\",\"email\":\"ana@example.com\",\"message\":\"Consulta sobre el portal.\"}'",
        ),
        requestBody: {
          required: true,
          content: { "application/json": { schema: { $ref: "#/components/schemas/ContactForm" } } },
        },
        responses: {
          "200": { description: "Ticket creado / Ticket created", content: { "application/json": { schema: { $ref: "#/components/schemas/ContactResult" } } } },
          "400": { description: "Validación fallida / Validation failed", content: json },
        },
      },
    },
    "/api/economy/health": {
      get: {
        tags: ["economy", "health"],
        operationId: "getEconomyHealth",
        summary: "Salud del worker de economía / Economy worker health",
        description: bilingual(
          "Estado del worker de economía. `ingest` indica si la ingesta está habilitada.",
          "Status of the economy worker. `ingest` says whether ingest is enabled.",
          "curl -sS https://ciutatis.com/api/economy/health",
        ),
        responses: {
          "200": {
            description: "Worker en servicio / Worker is serving",
            content: { "application/json": { schema: { $ref: "#/components/schemas/EconomyHealth" } } },
          },
        },
      },
    },
    "/api/economy/panel": {
      get: {
        tags: ["economy"],
        operationId: "getEconomyPanel",
        summary: "Snapshot del panel / Panel snapshot",
        description: bilingual(
          "Devuelve el snapshot empaquetado que dibuja el panel de economía. Cacheable 5 minutos.",
          "Returns the packaged snapshot that the economy panel draws. Cacheable for 5 minutes.",
          "curl -sS https://ciutatis.com/api/economy/panel",
        ),
        responses: {
          "200": { description: "Snapshot JSON / JSON snapshot", content: { "application/json": { schema: { type: "object" } } } },
          "404": { description: "Snapshot ausente / Snapshot missing", content: json },
        },
      },
    },
    "/api/economy/series": {
      get: {
        tags: ["economy"],
        operationId: "listEconomySeries",
        summary: "Listar series / List series",
        description: bilingual(
          "Lista las series publicadas. `group` filtra por grupo.",
          "Lists published series. `group` filters by group.",
          "curl -sS 'https://ciutatis.com/api/economy/series?group=reservas'",
        ),
        parameters: [{ name: "group", in: "query", schema: { type: "string" } }],
        responses: {
          "200": {
            description: "Series / Series",
            content: { "application/json": { schema: { type: "object", properties: { series: { type: "array", items: { $ref: "#/components/schemas/EconomySeries" } } } } } },
          },
          "400": { description: "Grupo inválido / Invalid group", content: json },
        },
      },
    },
    "/api/economy/definitions": {
      get: {
        tags: ["economy"],
        operationId: "listEconomyDefinitions",
        summary: "Definiciones y documentos / Definitions and documents",
        description: bilingual(
          "Devuelve las definiciones de las series y los documentos de fuente, incluido el buscador de comunicaciones del BCRA.",
          "Returns series definitions and source documents, including the BCRA communications search.",
          "curl -sS https://ciutatis.com/api/economy/definitions",
        ),
        parameters: [{ name: "group", in: "query", schema: { type: "string" } }],
        responses: {
          "200": {
            description: "Definiciones y documentos / Definitions and documents",
            content: { "application/json": { schema: { $ref: "#/components/schemas/EconomyDefinitions" } } },
          },
        },
      },
    },
    "/api/economy/observations": {
      get: {
        tags: ["economy"],
        operationId: "listEconomyObservations",
        summary: "Observaciones de series / Series observations",
        description: bilingual(
          "Devuelve observaciones de una o más series, con rango de fechas y vintage.",
          "Returns observations for one or more series, with a date range and vintage.",
          "curl -sS 'https://ciutatis.com/api/economy/observations?ids=bcra.cambiarias.USD&from=2024-01-01&to=2024-12-31'",
        ),
        parameters: [
          { name: "ids", in: "query", required: true, schema: { type: "string" }, description: "Ids separados por coma / Comma-separated ids" },
          { name: "from", in: "query", schema: { type: "string", format: "date" } },
          { name: "to", in: "query", schema: { type: "string", format: "date" } },
          { name: "vintage", in: "query", schema: { type: "string", default: "latest" } },
          { name: "limit", in: "query", schema: { type: "integer" } },
        ],
        responses: {
          "200": { description: "Página de observaciones / Observations page", content: { "application/json": { schema: { type: "object" } } } },
          "400": { description: "Parámetros inválidos / Invalid parameters", content: json },
        },
      },
    },
    "/api/economy/bridge": {
      get: {
        tags: ["economy"],
        operationId: "getEconomyBridge",
        summary: "Puente de reservas / Reserves bridge",
        description: bilingual(
          "Devuelve los pasos del puente de reservas para una fecha.",
          "Returns the reserves bridge steps for a date.",
          "curl -sS 'https://ciutatis.com/api/economy/bridge?date=2024-06-05'",
        ),
        parameters: [{ name: "date", in: "query", required: true, schema: { type: "string", format: "date" } }],
        responses: {
          "200": { description: "Pasos del puente / Bridge steps", content: { "application/json": { schema: { type: "object" } } } },
          "400": { description: "Fecha inválida / Invalid date", content: json },
        },
      },
    },
    "/api/economy/flows": {
      get: {
        tags: ["economy"],
        operationId: "getEconomyFlows",
        summary: "Compras versus stock / Purchases versus stock",
        description: bilingual(
          "Compara compras y stock de reservas en un rango de fechas.",
          "Compares reserve purchases and stock over a date range.",
          "curl -sS 'https://ciutatis.com/api/economy/flows?from=2024-01-01&to=2024-12-31'",
        ),
        parameters: [
          { name: "from", in: "query", required: true, schema: { type: "string", format: "date" } },
          { name: "to", in: "query", required: true, schema: { type: "string", format: "date" } },
        ],
        responses: {
          "200": { description: "Flujos / Flows", content: { "application/json": { schema: { type: "object" } } } },
          "400": { description: "Fechas inválidas / Invalid dates", content: json },
        },
      },
    },
    "/api/economy/guide": {
      post: {
        tags: ["economy"],
        operationId: "postEconomyGuide",
        summary: "Guía del panel / Panel guide",
        description: bilingual(
          "Interpreta un mensaje del chat del panel con el vocabulario fijo. Tiene límite por IP. No llama a Workers AI.",
          "Interprets a panel chat message with the fixed vocabulary. Rate-limited per IP. It does not call Workers AI.",
          "curl -sS -X POST https://ciutatis.com/api/economy/guide -H 'content-type: application/json' -d '{\"message\":\"reservas internacionales\"}'",
        ),
        requestBody: {
          required: true,
          content: { "application/json": { schema: { type: "object", properties: { message: { type: "string" } } } } },
        },
        responses: {
          "200": { description: "Lectura de la guía / Guide reading", content: { "application/json": { schema: { type: "object" } } } },
          "429": { description: "Límite de intentos / Rate limited", content: json },
        },
      },
    },
    "/api/economy/shares/{id}": {
      get: {
        tags: ["economy"],
        operationId: "getEconomyShare",
        summary: "Panel publicado / Published panel",
        description: bilingual(
          "Lee un panel publicado con enlace. No incluye email ni id de usuario.",
          "Reads a panel published with a link. It does not include email or user id.",
          "curl -sS https://ciutatis.com/api/economy/shares/SHARE_ID",
        ),
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": { description: "Panel publicado / Published panel", content: { "application/json": { schema: { $ref: "#/components/schemas/EconomyShare" } } } },
          "403": { description: "En revisión / Under review", content: json },
          "404": { description: "No encontrado / Not found", content: json },
          "410": { description: "Retirado o vencido / Retired or expired", content: json },
        },
      },
    },
    "/api/economy/shares/{id}/data": {
      get: {
        tags: ["economy"],
        operationId: "getEconomyShareData",
        summary: "Datos de un panel publicado / Published panel data",
        description: bilingual(
          "Devuelve los datos congelados del panel publicado. No se cachea.",
          "Returns the frozen data of the published panel. Not cached.",
          "curl -sS https://ciutatis.com/api/economy/shares/SHARE_ID/data",
        ),
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: {
          "200": { description: "Datos / Data", content: { "application/json": { schema: { type: "object" } } } },
          "404": { description: "No encontrado / Not found", content: json },
        },
      },
    },
  },
  components: {
    parameters: {
      q: { name: "q", in: "query", schema: { type: "string" }, description: "Texto de búsqueda / Search text" },
      limit: {
        name: "limit",
        in: "query",
        schema: { type: "integer", minimum: 1, maximum: 100, default: 20 },
        description:
          "Tamaño de página. Si se omite junto con cursor, se devuelve la lista completa. Un valor inválido usa 20. Un valor mayor a 100 se recorta a 100. / Page size. If omitted together with cursor, the full list is returned. An invalid value uses 20. A value above 100 is capped at 100.",
      },
      cursor: {
        name: "cursor",
        in: "query",
        schema: { type: "string" },
        description:
          "Desplazamiento entero de la página siguiente, tomado de Link rel=next. Un valor inválido empieza en 0. / Integer offset of the next page, taken from Link rel=next. An invalid value starts at 0.",
      },
      institutionSlug: { name: "institutionSlug", in: "path", required: true, schema: { type: "string" } },
      publicId: { name: "publicId", in: "path", required: true, schema: { type: "string" } },
    },
    headers: {
      XTotalCount: {
        description: "Total de ítems que coinciden con el filtro / Total items matching the filter",
        schema: { type: "integer" },
      },
      LinkNext: {
        description: "Enlace a la página siguiente cuando existe / Link to the next page when it exists",
        schema: { type: "string" },
      },
    },
    schemas: {
      Error: {
        type: "object",
        properties: {
          error: { type: "string" },
          code: { type: "string" },
        },
      },
      ApiHealth: {
        type: "object",
        properties: {
          status: { type: "string" },
          version: { type: "string" },
          runtime: { type: "string" },
          deploymentMode: { type: "string" },
          deploymentExposure: { type: "string" },
        },
      },
      PublicInstitution: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          slug: { type: "string" },
          description: { type: ["string", "null"] },
          brandColor: { type: ["string", "null"] },
          logoUrl: { type: ["string", "null"] },
          issuePrefix: { type: "string" },
        },
      },
      PublicInstitutionDetail: {
        allOf: [
          { $ref: "#/components/schemas/PublicInstitution" },
          {
            type: "object",
            properties: {
              acceptingRequests: { type: "boolean" },
              intakeMode: { type: ["string", "null"], enum: ["agent", "human_triage", null] },
            },
          },
        ],
      },
      PublicPlace: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          municipalityName: { type: "string" },
          countryCode: { type: "string" },
          pathPrefix: { type: "string" },
          url: { type: "string" },
        },
      },
      PublicSearchResult: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["institution", "place"] },
          id: { type: "string" },
          name: { type: "string" },
        },
      },
      PublicGeoEntity: {
        type: "object",
        properties: {
          id: { type: "string" },
          countryCode: { type: "string" },
          level: { type: "string" },
          name: { type: "string" },
          slug: { type: "string" },
          pathPrefix: { type: "string" },
        },
      },
      PublicGeoEntityDetail: {
        allOf: [
          { $ref: "#/components/schemas/PublicGeoEntity" },
          {
            type: "object",
            properties: {
              parents: { type: "array", items: { $ref: "#/components/schemas/PublicGeoEntity" } },
              childCount: { type: "integer" },
            },
          },
        ],
      },
      PublicGeoChildrenPage: {
        type: "object",
        properties: {
          total: { type: "integer" },
          offset: { type: "integer" },
          items: { type: "array", items: { $ref: "#/components/schemas/PublicGeoEntity" } },
        },
      },
      PublicRequestStatus: {
        type: "string",
        enum: ["received", "triage", "routed", "in_progress", "waiting_on_city", "resolved", "closed"],
      },
      PublicRequestCategory: {
        type: "string",
        enum: ["infrastructure", "sanitation", "mobility", "safety", "permits", "housing", "environment", "corruption", "other"],
      },
      PublicRequestSummary: {
        type: "object",
        properties: {
          publicId: { type: "string" },
          institutionSlug: { type: "string" },
          publicTitle: { type: "string" },
          publicSummary: { type: "string" },
          publicStatus: { $ref: "#/components/schemas/PublicRequestStatus" },
          category: { $ref: "#/components/schemas/PublicRequestCategory" },
          locationLabel: { type: ["string", "null"] },
          createdAt: { type: "string" },
          updatedAt: { type: "string" },
        },
      },
      PublicRequestDetail: {
        allOf: [
          { $ref: "#/components/schemas/PublicRequestSummary" },
          {
            type: "object",
            properties: {
              publicDescription: { type: "string" },
              updates: { type: "array", items: { type: "object" } },
              replyMode: { type: "string", enum: ["account", "guest", "none"] },
              viewerCanReply: { type: "boolean" },
              timeline: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    id: { type: "string" },
                    kind: {
                      type: "string",
                      enum: ["received", "human_triage", "triage", "status_change", "comment", "responded", "closed"],
                    },
                    at: { type: "string" },
                    actorLabel: { type: "string" },
                    body: { type: "string" },
                    status: { type: ["string", "null"] },
                  },
                },
              },
              metrics: {
                type: "object",
                properties: {
                  elapsedMs: { type: "integer" },
                  firstResponseMs: { type: ["integer", "null"] },
                  resolvedMs: { type: ["integer", "null"] },
                },
              },
            },
          },
        ],
      },
      PublicRequestCreate: {
        type: "object",
        required: ["submissionMode", "title", "description", "category", "locale", "sourcePath"],
        properties: {
          institutionId: { type: ["string", "null"] },
          institutionSlug: { type: ["string", "null"] },
          submissionMode: { type: "string", enum: ["account", "guest", "anonymous"] },
          title: { type: "string", minLength: 4, maxLength: 180 },
          description: { type: "string", minLength: 12, maxLength: 8000 },
          category: { $ref: "#/components/schemas/PublicRequestCategory" },
          locationLabel: { type: ["string", "null"] },
          contactName: { type: ["string", "null"] },
          contactEmail: { type: ["string", "null"] },
          locale: { type: "string", enum: ["en", "es"] },
          sourcePath: { type: "string" },
        },
      },
      PublicRequestCreateResult: {
        type: "object",
        properties: {
          publicId: { type: "string" },
          identifier: { type: ["string", "null"] },
          recoveryToken: { type: ["string", "null"] },
        },
      },
      PublicRequestComment: {
        type: "object",
        required: ["body"],
        properties: {
          body: { type: "string", minLength: 1, maxLength: 4000 },
          recoveryToken: { type: ["string", "null"] },
        },
      },
      PublicUser: {
        type: "object",
        properties: {
          id: { type: "string" },
          email: { type: "string" },
          name: { type: "string" },
          emailVerified: { type: "boolean" },
        },
      },
      PublicAuthConfig: {
        type: "object",
        properties: {
          turnstileSiteKey: { type: ["string", "null"] },
          emailAvailable: { type: "boolean" },
        },
      },
      PublicAuthSession: {
        type: "object",
        properties: {
          user: { oneOf: [{ $ref: "#/components/schemas/PublicUser" }, { type: "null" }] },
        },
      },
      PublicSignUp: {
        type: "object",
        required: ["name", "email", "password"],
        properties: {
          name: { type: "string" },
          email: { type: "string" },
          password: { type: "string", minLength: 8, maxLength: 256 },
          locale: { type: "string" },
          turnstileToken: { type: "string" },
        },
      },
      PublicSignIn: {
        type: "object",
        required: ["email", "password"],
        properties: {
          email: { type: "string" },
          password: { type: "string" },
        },
      },
      ContactForm: {
        type: "object",
        required: ["name", "email", "message"],
        properties: {
          name: { type: "string" },
          email: { type: "string" },
          message: { type: "string" },
        },
      },
      ContactResult: {
        type: "object",
        properties: {
          success: { type: "boolean" },
          message: { type: "string" },
          ticketId: { type: "string" },
        },
      },
      EconomyHealth: {
        type: "object",
        properties: {
          ok: { type: "boolean" },
          ingest: { type: "boolean" },
        },
      },
      EconomySeries: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string" },
        },
      },
      EconomyDefinitions: {
        type: "object",
        properties: {
          definitions: { type: "array", items: { type: "object" } },
          documents: { type: "array", items: { $ref: "#/components/schemas/EconomyDocument" } },
        },
      },
      EconomyDocument: {
        type: "object",
        properties: {
          id: { type: "string" },
          sourceId: { type: "string" },
          title: { type: "string" },
          url: { type: "string" },
          note: { type: "string" },
        },
      },
      EconomyShare: {
        type: "object",
        properties: {
          share: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              note: { type: ["string", "null"] },
              locale: { type: "string" },
              publishedAt: { type: "string" },
            },
          },
        },
      },
    },
  },
} as const;

export const PUBLIC_OPENAPI_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "public, max-age=300",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "*",
} as const;

export function publicOpenApiRoutes() {
  const app = new Hono<AppEnv>();

  app.options("/openapi.json", (c) => c.body(null, 204, PUBLIC_OPENAPI_HEADERS));

  app.get("/openapi.json", (c) => c.body(JSON.stringify(PUBLIC_OPENAPI_DOCUMENT), 200, PUBLIC_OPENAPI_HEADERS));

  return app;
}
