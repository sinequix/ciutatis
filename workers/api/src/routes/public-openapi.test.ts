import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import type { Env } from "../lib/types.js";
import { PUBLIC_OPENAPI_DOCUMENT } from "./public-openapi.js";

const KEY_PATHS = [
  "/api/public/openapi.json",
  "/api/health",
  "/api/public/institutions",
  "/api/public/institutions/{institutionSlug}",
  "/api/public/requests",
  "/api/public/feeds/requests.xml",
  "/api/public/institutions/{institutionSlug}/feed.xml",
  "/api/public/requests/{publicId}",
  "/api/public/requests/{publicId}/comments",
  "/api/public/auth/session",
  "/api/public/auth/sign-up",
  "/api/public/auth/sign-in",
  "/api/public/auth/delete-account",
  "/api/economy/health",
  "/api/economy/panel",
  "/api/economy/series",
  "/api/economy/definitions",
] as const;

describe("GET /api/public/openapi.json", () => {
  it("returns a cacheable OpenAPI 3.1 document with open CORS", async () => {
    const app = createApp();
    const response = await app.request(
      "https://ciutatis.com/api/public/openapi.json",
      { method: "GET" },
      {
        DEPLOYMENT_MODE: "authenticated",
        CIUTATIS_SESSIONS: { get: async () => null, put: async () => undefined },
      } as unknown as Env,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toMatch(/^application\/json\b/);
    expect(response.headers.get("cache-control")).toBe("public, max-age=300");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");

    const body = (await response.json()) as typeof PUBLIC_OPENAPI_DOCUMENT;
    expect(body.openapi).toBe("3.1.0");
    expect(body.info).toBeTruthy();
    expect(body.servers.length).toBeGreaterThan(0);
    expect(body.paths).toBeTruthy();
    expect(body.components.schemas).toBeTruthy();

    for (const path of KEY_PATHS) {
      expect(body.paths[path], path).toBeTruthy();
    }
  });

  it("documents bilingual descriptions and curl examples on key routes", () => {
    const institutions = PUBLIC_OPENAPI_DOCUMENT.paths["/api/public/institutions"].get.description;
    const requests = PUBLIC_OPENAPI_DOCUMENT.paths["/api/public/requests"].get.description;
    const comments = PUBLIC_OPENAPI_DOCUMENT.paths["/api/public/requests/{publicId}/comments"].post.description;
    const health = PUBLIC_OPENAPI_DOCUMENT.paths["/api/economy/health"].get.description;
    const panel = PUBLIC_OPENAPI_DOCUMENT.paths["/api/economy/panel"].get.description;
    const series = PUBLIC_OPENAPI_DOCUMENT.paths["/api/economy/series"].get.description;
    const documents = PUBLIC_OPENAPI_DOCUMENT.paths["/api/economy/definitions"].get.description;

    for (const description of [institutions, requests, comments, health, panel, series, documents]) {
      expect(description).toMatch(/curl -sS/);
      expect(description.toLowerCase()).toMatch(/[áéíóúñ]|lista|devuelve|salud|solicitud/);
      expect(description).toMatch(/List|Returns|Status|Adds|Search|Request/);
    }
  });

  it("documents list pagination, filters and total-count headers", () => {
    const institutions = PUBLIC_OPENAPI_DOCUMENT.paths["/api/public/institutions"].get;
    const requests = PUBLIC_OPENAPI_DOCUMENT.paths["/api/public/requests"].get;
    const institutionParams = institutions.parameters.map((parameter) => ("name" in parameter ? parameter.name : parameter.$ref));
    const requestParams = requests.parameters.map((parameter) => ("name" in parameter ? parameter.name : parameter.$ref));

    expect(institutionParams).toEqual(expect.arrayContaining(["#/components/parameters/q", "#/components/parameters/limit", "#/components/parameters/cursor"]));
    expect(requestParams).toEqual(
      expect.arrayContaining([
        "institutionSlug",
        "institution",
        "publicStatus",
        "status",
        "#/components/parameters/q",
        "#/components/parameters/limit",
        "#/components/parameters/cursor",
      ]),
    );
    expect(institutions.responses["200"].headers["X-Total-Count"]).toBeTruthy();
    expect(institutions.responses["200"].headers.Link).toBeTruthy();
    expect(requests.responses["200"].headers["X-Total-Count"]).toBeTruthy();
    expect(requests.responses["200"].headers.Link).toBeTruthy();
    expect(PUBLIC_OPENAPI_DOCUMENT.components.parameters.limit.schema.default).toBe(20);
    expect(PUBLIC_OPENAPI_DOCUMENT.components.parameters.limit.schema.maximum).toBe(100);
  });
});
