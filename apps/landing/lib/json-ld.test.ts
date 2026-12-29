// Schema.org JSON-LD for the public pages, in Spanish and in English.
// Run: pnpm exec tsx --test lib/json-ld.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  jsonLdForPath,
  layoutJsonLd,
  pageJsonLd,
  serializeJsonLd,
  type JsonLdGraph,
  type JsonLdNode,
} from "./json-ld";
import { SITE_NAME, SITE_REPOSITORY, SITE_URL } from "./site-meta";

function typesOf(graph: JsonLdGraph): string[] {
  return graph["@graph"].map((node) => String(node["@type"]));
}

function nodeOf(graph: JsonLdGraph, type: string): JsonLdNode {
  const node = graph["@graph"].find((item) => item["@type"] === type);
  assert.ok(node, `missing @type ${type}`);
  return node;
}

function parseSerialized(html: string): JsonLdGraph {
  assert.equal(html.includes("<"), false, "serialized JSON-LD must not contain a raw <");
  return JSON.parse(html) as JsonLdGraph;
}

test("serializeJsonLd escapes < as \\u003c so a script tag cannot break out", () => {
  const html = serializeJsonLd({
    "@context": "https://schema.org",
    "@graph": [{ "@type": "WebPage", name: `Tandil </script><script>alert(1)</script>` }],
  });
  assert.match(html, /\\u003c\/script>/);
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(html, /<\/script>/);
  const parsed = parseSerialized(html);
  assert.equal(parsed["@graph"][0]?.name, "Tandil </script><script>alert(1)</script>");
});

test("the layout graph names Ciutatis and Sinequix as Organization plus WebSite", () => {
  for (const locale of ["es", "en"] as const) {
    const graph = layoutJsonLd(locale);
    assert.equal(graph["@context"], "https://schema.org");
    const org = nodeOf(graph, "Organization");
    const site = nodeOf(graph, "WebSite");
    assert.equal(org.name, SITE_NAME);
    assert.equal(org.url, SITE_URL);
    assert.equal(org["@id"], `${SITE_URL}/#organization`);
    const parent = org.parentOrganization as { name?: string } | undefined;
    assert.equal(parent?.name, "Sinequix");
    assert.ok(Array.isArray(org.sameAs) && org.sameAs.includes(SITE_REPOSITORY));
    assert.equal(site.name, SITE_NAME);
    assert.equal(site.publisher && typeof site.publisher === "object" ? (site.publisher as { "@id"?: string })["@id"] : null, `${SITE_URL}/#organization`);
    assert.equal(typeof org.description, "string");
    assert.ok(String(org.description).length > 20);
    if (locale === "es") assert.match(String(org.description), /código abierto|instituciones/i);
    if (locale === "en") assert.match(String(org.description), /open source|public institutions/i);
  }
});

test("home pages reuse the layout Organization and WebSite and do not emit a second graph", () => {
  for (const path of ["/", "/es", "/en"]) {
    assert.equal(pageJsonLd(path), null, path);
    const combined = jsonLdForPath(path);
    assert.deepEqual(typesOf(combined).filter((type) => type === "Organization").length, 1, path);
    assert.deepEqual(typesOf(combined).filter((type) => type === "WebSite").length, 1, path);
    assert.ok(typesOf(combined).includes("Organization"), path);
    assert.ok(typesOf(combined).includes("WebSite"), path);
  }
});

test("the economy panel is a Dataset in Spanish and in English", () => {
  const cases = [
    ["/es/economia", "es", /Economía|series/i],
    ["/economia", "es", /Economía|series/i],
    ["/economy", "en", /Economy|series/i],
    ["/en/economy", "en", /Economy|series/i],
  ] as const;
  for (const [path, locale, name] of cases) {
    const graph = pageJsonLd(path);
    assert.ok(graph, path);
    const dataset = nodeOf(graph, "Dataset");
    assert.match(String(dataset.name), name, path);
    assert.equal(typeof dataset.description, "string", path);
    assert.ok(String(dataset.description).length > 40, path);
    assert.equal(dataset.inLanguage, locale, path);
    assert.ok(dataset.creator, path);
    assert.ok(dataset.license, path);
    assert.ok(dataset.variableMeasured, path);
    assert.ok(dataset.distribution, path);
    assert.ok(dataset.url, path);
    const serialized = serializeJsonLd(graph);
    parseSerialized(serialized);
    const combined = jsonLdForPath(path);
    assert.equal(typesOf(combined).filter((type) => type === "Organization").length, 1, path);
    assert.equal(typesOf(combined).filter((type) => type === "Dataset").length, 1, path);
  }
});

test("the PBA municipios catalog and ranking are a Dataset", () => {
  const cases = [
    ["/ar", "es"],
    ["/en/ar", "en"],
    ["/ar/provincia/buenos-aires", "es"],
    ["/en/ar/provincia/buenos-aires", "en"],
  ] as const;
  for (const [path, locale] of cases) {
    const graph = pageJsonLd(path);
    assert.ok(graph, path);
    const dataset = nodeOf(graph, "Dataset");
    assert.equal(dataset.inLanguage, locale, path);
    assert.ok(dataset.name, path);
    assert.ok(dataset.description, path);
    assert.ok(dataset.creator, path);
    assert.ok(dataset.license, path);
    assert.ok(dataset.variableMeasured, path);
    assert.ok(dataset.distribution, path);
    const distribution = dataset.distribution;
    const urls = JSON.stringify(distribution);
    assert.match(urls, /\/data\/municipios\/index\.json/, path);
    parseSerialized(serializeJsonLd(graph));
  }
});

test("a municipio page is a GovernmentOrganization with a BreadcrumbList", () => {
  const tandil = {
    name: "Tandil",
    jurisdictionType: "municipio",
    pathPrefix: "/ar/municipio/060791-tandil",
    parents: [{ name: "Buenos Aires" }, { name: "Argentina" }],
  };
  for (const [path, locale] of [
    ["/ar/municipio/060791-tandil", "es"],
    ["/en/ar/municipio/060791-tandil", "en"],
    ["/ar/municipio/7000-tandil", "es"],
  ] as const) {
    const graph = pageJsonLd(path, { geo: tandil });
    assert.ok(graph, path);
    const org = nodeOf(graph, "GovernmentOrganization");
    const crumbs = nodeOf(graph, "BreadcrumbList");
    assert.equal(org.name, "Tandil", path);
    assert.equal(org.inLanguage, locale, path);
    assert.ok(Array.isArray(crumbs.itemListElement), path);
    const items = crumbs.itemListElement as Array<{ position: number; name: string; item: string }>;
    assert.ok(items.length >= 3, path);
    assert.equal(items[0]?.position, 1, path);
    assert.match(items.map((item) => item.name).join(" "), /Tandil/, path);
    parseSerialized(serializeJsonLd(graph));
  }
});

test("the requests portal is a WebPage with a BreadcrumbList", () => {
  for (const [path, locale, crumb] of [
    ["/es/portal", "es", /Portal|Inicio/i],
    ["/portal", "en", /Portal|Home/i],
    ["/en/portal", "en", /Portal|Home/i],
    ["/es/portal/requests/abc-123", "es", /Portal|pedido/i],
    ["/portal/requests/abc-123", "en", /Portal|request/i],
    ["/es/portal/ciu-ciutatis/r/tan-1", "es", /Portal|pedido/i],
    ["/portal/ciu-ciutatis/r/tan-1", "en", /Portal|request/i],
  ] as const) {
    const graph = pageJsonLd(path);
    assert.ok(graph, path);
    const page = nodeOf(graph, "WebPage");
    const crumbs = nodeOf(graph, "BreadcrumbList");
    assert.equal(page.inLanguage, locale, path);
    assert.ok(page.name, path);
    assert.ok(page.url, path);
    assert.ok(Array.isArray(crumbs.itemListElement), path);
    assert.match(JSON.stringify(crumbs.itemListElement), crumb, path);
    parseSerialized(serializeJsonLd(graph));
    const combined = jsonLdForPath(path);
    assert.equal(typesOf(combined).filter((type) => type === "WebSite").length, 1, path);
  }
});

test("a municipio name with < is escaped in the serialized graph", () => {
  const graph = pageJsonLd("/ar/municipio/060791-tandil", {
    geo: {
      name: `Tandil <script>`,
      jurisdictionType: "municipio",
      pathPrefix: "/ar/municipio/060791-tandil",
      parents: [{ name: "Buenos Aires" }],
    },
  });
  assert.ok(graph);
  const html = serializeJsonLd(graph);
  assert.match(html, /\\u003cscript>/);
  assert.doesNotMatch(html, /<script>/);
  const parsed = parseSerialized(html);
  assert.equal(nodeOf(parsed, "GovernmentOrganization").name, "Tandil <script>");
});
