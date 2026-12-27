import { createApp } from "./app.js";

export { PUBLIC_OPENAPI_DOCUMENT, publicOpenApiRoutes } from "./routes/public-openapi.js";

const app = createApp();

export default {
  fetch: app.fetch,
};
