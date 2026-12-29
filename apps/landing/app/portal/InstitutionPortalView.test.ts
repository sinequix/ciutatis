// What the portal of an institution draws for each thing the API can answer. What a press does is not here.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/portal/InstitutionPortalView.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { InstitutionLookup, PublicInstitutionSummary, PublicRequestSummary } from "../../lib/institution-portal";

// The component is compiled here without the settings of the page, and then it looks for React by its name.
Object.assign(globalThis, { React });
const { InstitutionPortalView } = await import("./InstitutionPortalView");

const institution: PublicInstitutionSummary = {
  id: "61cd16c1-36b7-4147-bd36-e15f273d8b80",
  name: "Municipalidad de Tandil",
  slug: "mun-municipalidad-de-tandil",
  description: "Gobierno municipal de Tandil.",
  brandColor: "#2563eb",
  logoUrl: null,
  issuePrefix: "MUN",
};

function request(over: Partial<PublicRequestSummary>): PublicRequestSummary {
  return {
    publicId: "mun-12-abcdef",
    issueId: "i-1",
    institutionId: institution.id,
    institutionName: institution.name,
    institutionSlug: institution.slug,
    publicTitle: "Bache en la esquina",
    publicSummary: "Hay un bache grande frente a la escuela.",
    publicStatus: "in_progress",
    category: "infrastructure",
    locationLabel: "Barrio Centro",
    submissionMode: "anonymous",
    piiDetected: false,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-02T10:00:00.000Z",
    ...over,
  };
}

function draw(locale: "es" | "en", lookup: InstitutionLookup | null, requests?: PublicRequestSummary[] | null) {
  return renderToStaticMarkup(
    React.createElement(InstitutionPortalView, {
      locale,
      slug: institution.slug,
      lookup,
      requests,
      onRetry: () => {},
      onRetryRequests: () => {},
      onRequestsChanged: () => {},
    }),
  );
}
/** The buttons of the page that are not the one that sends the form. */
const buttons = (html: string) =>
  [...html.matchAll(/<button([^>]*)>(.*?)<\/button>/gs)].filter((match) => !match[1]!.includes('type="submit"')).map((match) => match[2]!.replace(/<[^>]+>/g, "").trim());
const links = (html: string) => [...html.matchAll(/<a[^>]*href="([^"]*)"/g)].map((match) => match[1]);
const found: InstitutionLookup = { status: "found", institution };

test("while the institution is being read the page says so and names nobody", () => {
  const html = draw("es", null);
  assert.ok(html.includes("Cargando el portal…"));
  assert.ok(!html.includes("<h1"));
  assert.ok(draw("en", null).includes("Loading the portal…"));
});

test("an institution that does not exist is a page that says so and leads to the search", () => {
  const html = draw("es", { status: "missing" });
  assert.ok(html.includes("No encontramos esta institución"));
  assert.ok(html.includes(institution.slug));
  // Nothing to try again: asking again gives the same answer.
  assert.deepEqual(buttons(html), []);
  assert.deepEqual(links(html), ["/es/portal", "/es/escrutinio"]);
  const english = draw("en", { status: "missing" });
  assert.ok(english.includes("We could not find this institution"));
  assert.deepEqual(links(english), ["/portal", "/scrutiny"]);
});

test("an institution that could not be read is not said to be missing, and can be asked again", () => {
  const html = draw("es", { status: "failed" });
  assert.ok(html.includes("No pudimos cargar el portal"));
  assert.ok(!html.includes("No encontramos esta institución"));
  assert.ok(html.includes('role="alert"'));
  assert.deepEqual(buttons(html), ["Reintentar"]);
  assert.deepEqual(buttons(draw("en", { status: "failed" })), ["Try again"]);
});

test("the portal names the institution, with its description and the prefix of its requests", () => {
  const html = draw("es", found, []);
  assert.match(html, /<h1[^>]*>Municipalidad de Tandil<\/h1>/);
  assert.ok(html.includes("Gobierno municipal de Tandil."));
  assert.ok(html.includes("MUN"));
  assert.ok(html.includes("border-color:#2563eb"));
  assert.ok(html.includes('aria-current="page"'));

  const bare = draw("es", { status: "found", institution: { ...institution, description: "  ", brandColor: "red; x", logoUrl: "https://example.com/x.png" } }, []);
  assert.ok(bare.includes("Esta institución todavía no publicó una descripción."));
  assert.ok(!bare.includes("red; x"));
  assert.ok(!bare.includes("<img"));

  const logo = draw("es", { status: "found", institution: { ...institution, logoUrl: "/api/assets/9f1c2a-77/content" } }, []);
  assert.ok(logo.includes('<img src="/api/assets/9f1c2a-77/content"'));
  assert.ok(logo.includes('width="64"'));
  assert.ok(logo.includes('height="64"'));
  assert.ok(logo.includes('decoding="async"'));
  assert.ok(logo.includes('fetchPriority="high"') || logo.includes('fetchpriority="high"'));
});

test("requests being read, not read and none at all are three different things", () => {
  const reading = draw("es", found, undefined);
  assert.ok(reading.includes("Cargando los pedidos…"));
  assert.ok(!reading.includes("todavía no tiene pedidos"));

  const failed = draw("es", found, null);
  assert.ok(failed.includes("No pudimos cargar los pedidos de esta institución."));
  assert.ok(!failed.includes("todavía no tiene pedidos"));
  assert.deepEqual(buttons(failed), ["Reintentar"]);

  const none = draw("es", found, []);
  assert.ok(none.includes("Esta institución todavía no tiene pedidos públicos."));
  assert.deepEqual(buttons(none), []);
  assert.ok(draw("en", found, []).includes("This institution has no public requests yet."));
});

test("each request shows its title, summary, status, category, place and reference, in the language of the page", () => {
  const list = [request({}), request({ publicId: "mun-13-ffffff", publicTitle: "Luminaria rota", publicStatus: "resolved", category: "safety", locationLabel: null })];
  const html = draw("es", found, list);
  for (const text of ["Bache en la esquina", "Hay un bache grande frente a la escuela.", "En curso", "Infraestructura", "Barrio Centro", "mun-12-abcdef", "Luminaria rota", "Resuelto", "Seguridad", "mun-13-ffffff"]) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(html.includes("2 pedidos, 1 abierto"));
  assert.equal([...html.matchAll(/<li/g)].length, 2);
  assert.ok(html.includes('href="/es/portal/mun-municipalidad-de-tandil/r/mun-12-abcdef"'));
  assert.ok(draw("en", found, list).includes('href="/portal/mun-municipalidad-de-tandil/r/mun-12-abcdef"'));

  const english = draw("en", found, list);
  for (const text of ["In progress", "Infrastructure", "Resolved", "Safety", "2 requests, 1 open"]) assert.ok(english.includes(text), text);

  assert.ok(draw("es", found, [request({})]).includes("1 pedido, abierto"));
  assert.ok(draw("es", found, [request({ publicStatus: "closed" })]).includes("1 pedido, terminado"));
  assert.ok(draw("en", found, [request({ publicStatus: "closed" })]).includes("1 request, finished"));
});

test("the page says what is published of a request, and has the form to send one to this institution", () => {
  const html = draw("es", found, []);
  assert.ok(html.includes("Qué se publica"));
  assert.equal([...html.matchAll(/<form/g)].length, 1);
  assert.ok(html.includes('href="#portal-send"'));
  assert.ok(html.includes('id="portal-send"'));
  assert.ok(html.includes("Contale a Municipalidad de Tandil qué pasa."));
  assert.ok(draw("en", found, []).includes("Tell Municipalidad de Tandil what is happening."));
});

test("a page without an institution has no form", () => {
  for (const lookup of [null, { status: "missing" } as const, { status: "failed" } as const]) {
    assert.ok(!draw("es", lookup).includes("<form"), JSON.stringify(lookup));
  }
});

test("an institution that takes no requests now has no form and no link to send one, and says why", () => {
  const closed: InstitutionLookup = { status: "found", institution: { ...institution, acceptingRequests: false } };
  const html = draw("es", closed, []);
  assert.ok(!html.includes("<form"));
  assert.ok(html.includes("Por ahora no toma pedidos nuevos"));
  // A link that says "send a request" must not lead to a notice that says it takes none.
  assert.ok(!html.includes('href="#portal-send"'));
  assert.ok(!html.includes("Enviar un pedido"));
  assert.ok(!draw("en", closed, []).includes("Send a request"));
  // With requests listed, their count stays where the link was.
  assert.ok(draw("es", closed, [request({})]).includes("1 pedido"));
  assert.ok(draw("en", closed, []).includes("Not taking new requests for now"));
  // Without the field, as an older API answers, the form stays.
  assert.equal([...draw("es", found, []).matchAll(/<form/g)].length, 1);
});

test("an institution in human triage still has the form, and says that a person reviews the request", () => {
  const human: InstitutionLookup = {
    status: "found",
    institution: { ...institution, acceptingRequests: true, intakeMode: "human_triage" },
  };
  const html = draw("es", human, []);
  assert.equal([...html.matchAll(/<form/g)].length, 1);
  assert.ok(html.includes('href="#portal-send"'));
  assert.ok(html.includes("Triaje humano"));
  assert.ok(html.includes("Una persona lo revisa"));
  assert.ok(html.includes("número de seguimiento"));
  assert.ok(html.includes("Una persona de la institución lo revisa"));
  const english = draw("en", human, []);
  assert.ok(english.includes("Human triage"));
  assert.ok(english.includes("A person reviews it"));
  assert.ok(english.includes("tracking number"));
  assert.ok(!html.includes("Por ahora no toma pedidos nuevos"));
});
