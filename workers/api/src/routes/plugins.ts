import { Hono } from "hono";
import type { Context } from "hono";
import { RUNTIME_AVAILABILITY } from "@ciutatis/civic-shared";
import type { AppEnv } from "../lib/types.js";

const SELFHOST_ONLY = {
  error: "Plugin system is not available in the Workers deployment",
  availability: RUNTIME_AVAILABILITY["GET /api/plugins"],
} as const;

function stub(c: Context<AppEnv>) {
  return c.json(SELFHOST_ONLY, 501);
}

export function pluginRoutes() {
  const app = new Hono<AppEnv>();

  app.get("/plugins", (c) => stub(c));
  app.get("/plugins/examples", (c) => stub(c));
  app.get("/plugins/ui-contributions", (c) => stub(c));
  app.get("/companies/:companyId/plugins", (c) => stub(c));
  app.post("/companies/:companyId/plugins/install", (c) => stub(c));
  app.post("/plugins/:pluginId/uninstall", (c) => stub(c));
  app.post("/plugins/:pluginId/enable", (c) => stub(c));
  app.post("/plugins/:pluginId/disable", (c) => stub(c));
  app.post("/plugins/:pluginId/upgrade", (c) => stub(c));
  app.get("/plugins/:pluginId/health", (c) => stub(c));
  app.get("/plugins/:pluginId/logs", (c) => stub(c));
  app.get("/companies/:companyId/plugin-ui-slots", (c) => stub(c));
  app.get("/companies/:companyId/plugin-tools", (c) => stub(c));
  app.post("/companies/:companyId/plugin-tools/:toolId/run", (c) => stub(c));
  app.get("/plugins/:pluginId/webhook-deliveries", (c) => stub(c));
  app.get("/companies/:companyId/plugins/settings", (c) => stub(c));
  app.patch("/companies/:companyId/plugins/:pluginId/settings", (c) => stub(c));

  return app;
}
