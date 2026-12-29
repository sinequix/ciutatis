import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  buildGeoSitemapXml,
  decideGeoCanonical,
  geoIndecCode,
  geoSitemapLastmod,
  serializeGeoSearch,
} from "./geo-canonical";
import { municipiosDatasetLastmod } from "./geo-dataset";

const laMatanza = { status: "found" as const, pathPrefix: "/ar/municipio/060427-la-matanza" };

test("a mismatched municipio slug redirects with HTTP 308 to the canonical Spanish path", () => {
  const decision = decideGeoCanonical({
    requestPath: "/ar/municipio/060427-la-plata",
    lookup: laMatanza,
  });
  assert.deepEqual(decision, {
    kind: "redirect",
    location: "/ar/municipio/060427-la-matanza",
    status: 308,
  });
});

test("a mismatched English municipio slug keeps the /en prefix on the 308", () => {
  const decision = decideGeoCanonical({
    requestPath: "/en/ar/municipio/060427-la-plata",
    lookup: laMatanza,
  });
  assert.deepEqual(decision, {
    kind: "redirect",
    location: "/en/ar/municipio/060427-la-matanza",
    status: 308,
  });
});

test("canonical redirects preserve compare and mode query params", () => {
  const searchParams = { compare: "060791,060427", mode: "per_capita" };
  assert.equal(serializeGeoSearch(searchParams), "?compare=060791%2C060427&mode=per_capita");
  assert.deepEqual(
    decideGeoCanonical({
      requestPath: "/ar/municipio/060427-la-plata",
      lookup: laMatanza,
      searchParams,
    }),
    {
      kind: "redirect",
      location: "/ar/municipio/060427-la-matanza?compare=060791%2C060427&mode=per_capita",
      status: 308,
    },
  );
  assert.deepEqual(
    decideGeoCanonical({
      requestPath: "/en/ar/municipio/060427-la-plata",
      lookup: laMatanza,
      searchParams: "?compare=060791&mode=per_capita",
    }),
    {
      kind: "redirect",
      location: "/en/ar/municipio/060427-la-matanza?compare=060791&mode=per_capita",
      status: 308,
    },
  );
});

test("an already canonical slug does not redirect", () => {
  assert.deepEqual(
    decideGeoCanonical({
      requestPath: "/ar/municipio/060427-la-matanza",
      lookup: laMatanza,
      searchParams: { compare: "060791" },
    }),
    { kind: "ok", canonicalPath: "/ar/municipio/060427-la-matanza" },
  );
  assert.deepEqual(
    decideGeoCanonical({
      requestPath: "/en/ar/municipio/060427-la-matanza",
      lookup: laMatanza,
    }),
    { kind: "ok", canonicalPath: "/en/ar/municipio/060427-la-matanza" },
  );
});

test("a province alias with an INDEC code redirects to the canonical province path", () => {
  assert.deepEqual(
    decideGeoCanonical({
      requestPath: "/ar/provincia/06-buenos-aires",
      lookup: { status: "found", pathPrefix: "/ar/provincia/buenos-aires" },
    }),
    {
      kind: "redirect",
      location: "/ar/provincia/buenos-aires",
      status: 308,
    },
  );
  assert.deepEqual(
    decideGeoCanonical({
      requestPath: "/en/ar/provincia/06-capital",
      lookup: { status: "found", pathPrefix: "/ar/provincia/buenos-aires" },
      searchParams: { mode: "per_capita" },
    }),
    {
      kind: "redirect",
      location: "/en/ar/provincia/buenos-aires?mode=per_capita",
      status: 308,
    },
  );
});

test("an unknown INDEC code is a real not-found", () => {
  assert.equal(geoIndecCode("/ar/municipio/999999-no-existe"), "999999");
  assert.deepEqual(
    decideGeoCanonical({
      requestPath: "/ar/municipio/999999-no-existe",
      lookup: { status: "missing" },
    }),
    { kind: "not-found" },
  );
  assert.deepEqual(
    decideGeoCanonical({
      requestPath: "/en/ar/municipio/999999-no-existe",
      lookup: { status: "missing" },
    }),
    { kind: "not-found" },
  );
});

test("sitemap lastmod uses the later of the geo row and the municipios dataset date", () => {
  const geoSeed = Date.parse("2026-07-10T00:07:24.108Z");
  assert.equal(geoSitemapLastmod({ entityUpdatedAt: geoSeed, datasetUpdatedAt: "2026-12-21" }), "2026-12-21");
  assert.equal(geoSitemapLastmod({ entityUpdatedAt: Date.parse("2026-12-22T12:00:00.000Z"), datasetUpdatedAt: "2026-12-21" }), "2026-12-22");
  assert.equal(geoSitemapLastmod({ entityUpdatedAt: geoSeed }), "2026-07-10");
  const xml = buildGeoSitemapXml(
    [{ pathPrefix: "/ar/municipio/060427-la-matanza", updatedAt: geoSeed }],
    "2026-12-21",
  );
  assert.match(xml, /<loc>https:\/\/ciutatis.com\/ar\/municipio\/060427-la-matanza<\/loc>/);
  assert.match(xml, /<lastmod>2026-12-21<\/lastmod>/);
  assert.doesNotMatch(xml, /<lastmod>2026-07-10<\/lastmod>/);
  const undated = buildGeoSitemapXml([{ pathPrefix: "/ar/municipio/060427-la-matanza", updatedAt: 0 }], null);
  assert.doesNotMatch(undated, /<lastmod>/);
});

test("the committed municipios index exposes the dataset retrievedAt used as sitemap lastmod", async () => {
  const raw = await readFile(new URL("../public/data/municipios/index.json", import.meta.url), "utf8");
  const retrievedAt = municipiosDatasetLastmod(JSON.parse(raw) as { retrievedAt?: unknown });
  assert.equal(retrievedAt, "2026-12-21");
  assert.equal(
    geoSitemapLastmod({
      entityUpdatedAt: Date.parse("2026-07-10T00:07:24.108Z"),
      datasetUpdatedAt: retrievedAt,
    }),
    "2026-12-21",
  );
});
