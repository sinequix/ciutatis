import assert from "node:assert/strict";
import { test } from "node:test";
import {
  OG_IMAGE_CACHE_CONTROL,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_WIDTH,
  escapeXml,
  ogCardFromSearch,
  ogSvgResponse,
  renderOgSvg,
} from "./og-image";
import { handleOgRequest } from "./og-card";

test("escapeXml writes the five XML entities and leaves ordinary text alone", () => {
  assert.equal(escapeXml(`Tandil & "PBA" <municipio> 'AR'`), "Tandil &amp; &quot;PBA&quot; &lt;municipio&gt; &apos;AR&apos;");
  assert.equal(escapeXml("Economía"), "Economía");
});

test("the SVG card is 1200x630 and carries the escaped title and subtitle", () => {
  const svg = renderOgSvg({
    locale: "es",
    path: "/ar/municipio/7000-tandil",
    title: `Tandil <script>alert(1)</script>`,
    subtitle: `Pedidos & datos "públicos"`,
    kicker: "municipio",
  });
  assert.match(svg, new RegExp(`width="${OG_IMAGE_WIDTH}"`));
  assert.match(svg, new RegExp(`height="${OG_IMAGE_HEIGHT}"`));
  assert.match(svg, /Tandil &lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(svg, /Pedidos &amp; datos &quot;públicos&quot;/);
  assert.doesNotMatch(svg, /<script>/);
  assert.match(svg, /\/ar\/municipio\/7000-tandil/);
});

test("a query without a title still names the route", () => {
  const economy = ogCardFromSearch(new URLSearchParams("path=/es/economia"));
  assert.equal(economy.locale, "es");
  assert.match(economy.title, /Economía/);
  const tandil = ogCardFromSearch(new URLSearchParams("path=/ar/municipio/7000-tandil"));
  assert.equal(tandil.kicker, "Jurisdicción");
  assert.match(tandil.title, /Tandil/);
});

test("GET /og and /api/og answer 200 with a PNG, cache headers, and escaped SVG text", async () => {
  const url = new URL("https://ciutatis.com/og");
  url.searchParams.set("path", "/economy");
  url.searchParams.set("locale", "en");
  url.searchParams.set("title", `Economy <b>& more`);
  url.searchParams.set("subtitle", `BCRA & IMF`);
  const png = await handleOgRequest(url);
  assert.equal(png.status, 200);
  assert.equal(png.headers.get("content-type"), "image/png");
  assert.equal(png.headers.get("cache-control"), OG_IMAGE_CACHE_CONTROL);
  assert.equal(png.headers.get("x-content-type-options"), "nosniff");
  const bytes = new Uint8Array(await png.arrayBuffer());
  assert.equal(bytes[0], 0x89);
  assert.equal(bytes[1], 0x50);
  assert.equal(bytes[2], 0x4e);
  assert.equal(bytes[3], 0x47);

  const alias = new URL("https://ciutatis.com/api/og");
  alias.search = url.search;
  const aliasPng = await handleOgRequest(alias);
  assert.equal(aliasPng.status, 200);
  assert.equal(aliasPng.headers.get("content-type"), "image/png");

  url.searchParams.set("format", "svg");
  const svg = ogSvgResponse(url);
  assert.equal(svg.status, 200);
  assert.equal(svg.headers.get("content-type"), "image/svg+xml; charset=utf-8");
  assert.equal(svg.headers.get("cache-control"), OG_IMAGE_CACHE_CONTROL);
  const body = await svg.text();
  assert.match(body, /<svg /);
  assert.match(body, /Economy &lt;b&gt;&amp; more/);
  assert.match(body, /BCRA &amp; IMF/);
  assert.doesNotMatch(body, /<b>/);
});
