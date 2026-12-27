import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  checkEconomyHealth,
  checkEconomyPanel,
  checkMunicipiosIndex,
  overallServiceStatus,
} from "./economy-checks.ts";

const NOW = new Date("2026-12-27T02:00:00.000Z");

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function fetchStub(handler: (url: string) => Response | Promise<Response>): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    return handler(url);
  }) as typeof fetch;
}

describe("economy and data checks", () => {
  it("marks economy health ok when the worker returns ok=true", async () => {
    const result = await checkEconomyHealth("https://ciutatis.com/api/economy/health", {
      fetchImpl: fetchStub(() => jsonResponse({ ok: true, ingest: false })),
    });

    assert.equal(result.status, "ok");
    assert.equal(result.httpStatus, 200);
    assert.equal(typeof result.latencyMs, "number");
    assert.equal(result.freshness, null);
  });

  it("marks economy health down when the probe fails", async () => {
    const result = await checkEconomyHealth("https://ciutatis.com/api/economy/health", {
      fetchImpl: fetchStub(() => jsonResponse({ ok: false }, 503)),
    });

    assert.equal(result.status, "down");
    assert.equal(result.httpStatus, 503);
  });

  it("marks the economy panel ok when the vintage is fresh", async () => {
    const result = await checkEconomyPanel("https://ciutatis.com/api/economy/panel", {
      now: NOW,
      maxAgeDays: 7,
      fetchImpl: fetchStub(() =>
        jsonResponse({
          format: "packed-1",
          generatedAt: "2026-12-26T11:30:54.774Z",
          vintage: "2026-12-26",
          series: [],
        }),
      ),
    });

    assert.equal(result.status, "ok");
    assert.equal(result.httpStatus, 200);
    assert.equal(result.freshness?.vintage, "2026-12-26");
    assert.equal(result.freshness?.stale, false);
  });

  it("marks the economy panel degraded when the vintage is stale", async () => {
    const result = await checkEconomyPanel("https://ciutatis.com/api/economy/panel", {
      now: NOW,
      maxAgeDays: 7,
      fetchImpl: fetchStub(() =>
        jsonResponse({
          format: "packed-1",
          generatedAt: "2026-12-21T11:30:54.774Z",
          vintage: "2026-12-18",
          series: [],
        }),
      ),
    });

    assert.equal(result.status, "degraded");
    assert.equal(result.httpStatus, 200);
    assert.equal(result.freshness?.vintage, "2026-12-18");
    assert.equal(result.freshness?.stale, true);
    assert.match(result.details, /older than 7 days/);
  });

  it("marks the economy panel down when the snapshot is missing", async () => {
    const result = await checkEconomyPanel("https://ciutatis.com/api/economy/panel", {
      now: NOW,
      fetchImpl: fetchStub(() => jsonResponse({ error: "not found" }, 404)),
    });

    assert.equal(result.status, "down");
    assert.equal(result.httpStatus, 404);
  });

  it("marks the municipios index ok when the collection is present", async () => {
    const result = await checkMunicipiosIndex("https://ciutatis.com/data/municipios/index.json", {
      now: NOW,
      fetchImpl: fetchStub(() =>
        jsonResponse({
          schema: "ciutatis.municipio-finance-index/2",
          retrievedAt: "2026-12-21",
          municipios: [{ geoId: "ar:060007" }],
        }),
      ),
    });

    assert.equal(result.status, "ok");
    assert.equal(result.httpStatus, 200);
    assert.equal(result.freshness?.retrievedAt, "2026-12-21");
  });

  it("marks the municipios index down when the file is unavailable", async () => {
    const result = await checkMunicipiosIndex("https://ciutatis.com/data/municipios/index.json", {
      fetchImpl: fetchStub(() => new Response("missing", { status: 404 })),
    });

    assert.equal(result.status, "down");
    assert.equal(result.httpStatus, 404);
  });

  it("rolls service statuses up to down before degraded", () => {
    assert.equal(overallServiceStatus(["ok", "ok"]), "ok");
    assert.equal(overallServiceStatus(["ok", "degraded"]), "degraded");
    assert.equal(overallServiceStatus(["degraded", "down"]), "down");
  });
});
