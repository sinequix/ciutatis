import assert from "node:assert/strict";
import { test } from "node:test";
import { buildGeoSitemapXml, geoSitemapLastmod, municipiosRetrievedAt } from "./geo-sitemap.ts";

test("geo sitemap lastmod prefers the municipios dataset date when it is newer", () => {
  const seed = Date.parse("2026-07-10T00:07:24.108Z");
  assert.equal(geoSitemapLastmod(seed, "2026-12-21"), "2026-12-21");
  assert.equal(municipiosRetrievedAt({ retrievedAt: "2026-12-21" }), "2026-12-21");
  const xml = buildGeoSitemapXml(
    [{ path_prefix: "/ar/municipio/060427-la-matanza", updated_at: seed }],
    "2026-12-21",
  );
  assert.match(xml, /<lastmod>2026-12-21<\/lastmod>/);
  assert.doesNotMatch(xml, /2026-07-10/);
  const undated = buildGeoSitemapXml([{ path_prefix: "/ar/municipio/060427-la-matanza", updated_at: 0 }], null);
  assert.doesNotMatch(undated, /<lastmod>/);
});
