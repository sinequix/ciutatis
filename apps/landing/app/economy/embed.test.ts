// Embed URLs, iframe snippets and framing headers of the economy panel.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/embed.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_EMBED_SERIES,
  embedPath,
  embedSearch,
  embedUrl,
  escapeHtmlAttr,
  headersAllowEmbedding,
  iframeSnippet,
  isEmbedPath,
  isYearMonth,
  monthEnd,
  monthStart,
  panelPermalink,
  parseEmbedQuery,
  resolveEmbedRange,
} from "./embed";

const known = (id: string) => id === "bcra.monetarias.1" || id === "ad.dolar.blue";

test("embed paths are the English and Spanish chart addresses", () => {
  assert.equal(embedPath("en"), "/economy/embed");
  assert.equal(embedPath("es"), "/es/economia/embed");
  assert.equal(isEmbedPath("/economy/embed"), true);
  assert.equal(isEmbedPath("/economy/embed/"), true);
  assert.equal(isEmbedPath("/en/economy/embed"), true);
  assert.equal(isEmbedPath("/es/economia/embed"), true);
  assert.equal(isEmbedPath("/economy"), false);
  assert.equal(isEmbedPath("/es/economia"), false);
});

test("a missing or invalid series falls back to the principal series", () => {
  assert.equal(parseEmbedQuery("").seriesId, DEFAULT_EMBED_SERIES);
  assert.equal(parseEmbedQuery("?s=").seriesId, DEFAULT_EMBED_SERIES);
  assert.equal(parseEmbedQuery("?s=not a series").seriesId, DEFAULT_EMBED_SERIES);
  assert.equal(parseEmbedQuery("?s=unknown.series", known).seriesId, DEFAULT_EMBED_SERIES);
  assert.equal(parseEmbedQuery("?s=ad.dolar.blue", known).seriesId, "ad.dolar.blue");
  assert.equal(parseEmbedQuery("?series=ad.dolar.blue", known).seriesId, "ad.dolar.blue");
});

test("from and to keep YYYY-MM and drop invalid months", () => {
  assert.equal(isYearMonth("2024-01"), true);
  assert.equal(isYearMonth("2024-13"), false);
  assert.equal(isYearMonth("2024-00"), false);
  assert.equal(isYearMonth("24-01"), false);
  assert.equal(monthStart("2024-02"), "2024-02-01");
  assert.equal(monthEnd("2024-02"), "2024-02-29");
  assert.equal(monthEnd("2023-02"), "2023-02-28");
  const query = parseEmbedQuery("?from=2020-01&to=2024-12&theme=dark");
  assert.equal(query.from, "2020-01");
  assert.equal(query.to, "2024-12");
  assert.equal(query.theme, "dark");
  const invalid = parseEmbedQuery("?from=2020-13&to=yesterday&theme=blue");
  assert.equal(invalid.from, null);
  assert.equal(invalid.to, null);
  assert.equal(invalid.theme, "light");
  assert.equal(parseEmbedQuery("?desde=2021-06&hasta=2022-01").from, "2021-06");
});

test("embed URLs round-trip series, months and theme", () => {
  const search = embedSearch({ seriesId: "ad.dolar.blue", from: "2020-01", to: "2024-12", theme: "dark" });
  assert.equal(search, "?s=ad.dolar.blue&from=2020-01&to=2024-12&theme=dark");
  const parsed = parseEmbedQuery(search, known);
  assert.deepEqual(parsed, { seriesId: "ad.dolar.blue", from: "2020-01", to: "2024-12", theme: "dark" });
  assert.equal(
    embedUrl("es", { seriesId: "bcra.monetarias.1", from: "2021-01", to: "2026-12", theme: "light" }),
    "https://ciutatis.com/es/economia/embed?s=bcra.monetarias.1&from=2021-01&to=2026-12",
  );
  assert.match(embedUrl("en", { seriesId: DEFAULT_EMBED_SERIES, from: null, to: null, theme: "light" }), /^https:\/\/ciutatis.com\/economy\/embed\?s=/);
});

test("the month query becomes a day range inside the snapshot", () => {
  const limits = { from: "2003-01-01", to: "2026-12-18" };
  assert.deepEqual(resolveEmbedRange({ from: "2020-01", to: "2024-12" }, limits), { from: "2020-01-01", to: "2024-12-31" });
  assert.deepEqual(resolveEmbedRange({ from: "1999-01", to: "2030-01" }, limits), { from: "2003-01-01", to: "2026-12-18" });
  const fallback = resolveEmbedRange({ from: null, to: null }, limits);
  assert.equal(fallback.to, "2026-12-18");
  assert.equal(fallback.from, "2021-12-18");
  assert.deepEqual(resolveEmbedRange({ from: "2024-12", to: "2020-01" }, limits), { from: "2020-01-01", to: "2024-12-31" });
});

test("the iframe snippet escapes attributes and points at the public embed", () => {
  const snippet = iframeSnippet({
    locale: "es",
    seriesId: "ad.dolar.blue",
    from: "2020-01",
    to: "2024-12",
    title: 'Blue "hoy" <script>',
  });
  assert.match(snippet, /^<iframe src="https:\/\/ciutatis.com\/es\/economia\/embed\?s=ad\.dolar\.blue&amp;from=2020-01&amp;to=2024-12"/);
  assert.match(snippet, /title="Blue &quot;hoy&quot; &lt;script&gt;"/);
  assert.doesNotMatch(snippet, /<script>/);
  assert.equal(escapeHtmlAttr(`a&b"c'd<e>`), "a&amp;b&quot;c&#39;d&lt;e&gt;");
});

test("the permalink opens the full panel on the same series and days", () => {
  assert.equal(
    panelPermalink("es", { seriesId: "bcra.monetarias.1", from: "2020-01-01", to: "2024-12-31" }),
    "https://ciutatis.com/es/economia?series=bcra.monetarias.1&desde=2020-01-01&hasta=2024-12-31",
  );
  assert.equal(
    panelPermalink("en", { seriesId: "bcra.monetarias.1", from: "2020-01-01", to: "2024-12-31" }),
    "https://ciutatis.com/economy?series=bcra.monetarias.1&from=2020-01-01&to=2024-12-31",
  );
});

test("embeddable headers allow any ancestor and refuse DENY or SAMEORIGIN", () => {
  assert.equal(
    headersAllowEmbedding({
      "Content-Security-Policy": "default-src 'self'; frame-ancestors *",
    }),
    true,
  );
  assert.equal(
    headersAllowEmbedding({
      "Content-Security-Policy": "default-src 'self'; frame-ancestors *",
      "X-Frame-Options": "DENY",
    }),
    false,
  );
  assert.equal(
    headersAllowEmbedding({
      "Content-Security-Policy": "default-src 'self'; frame-ancestors 'self'",
      "X-Frame-Options": "SAMEORIGIN",
    }),
    false,
  );
  const headers = new Headers({ "content-security-policy": "frame-ancestors *" });
  assert.equal(headersAllowEmbedding(headers), true);
});
