// What the tracking page of a public request draws. What a press does is not here.
// Run: cd apps/landing && pnpm exec tsx --test app/portal/RequestDetailView.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PublicRequestDetail, RequestLookup } from "../../lib/institution-portal";

Object.assign(globalThis, { React });
const { RequestDetailView } = await import("./RequestDetailView");

const request: PublicRequestDetail = {
  publicId: "tan-1",
  issueId: "i-1",
  institutionId: "inst-1",
  institutionName: "Municipalidad de Tandil",
  institutionSlug: "tan-municipalidad-de-tandil",
  publicTitle: "Bache en la esquina",
  publicSummary: "Hay un bache grande frente a la escuela.",
  publicDescription: "Hay un bache grande frente a la escuela 12.",
  publicStatus: "received",
  category: "infrastructure",
  locationLabel: "Barrio Centro",
  submissionMode: "account",
  piiDetected: false,
  createdAt: "2026-12-23T12:00:00.000Z",
  updatedAt: "2026-12-23T12:30:00.000Z",
  updates: [],
  replyMode: "account",
  viewerCanReply: false,
  timeline: [
    {
      id: "u1",
      kind: "received",
      at: "2026-12-23T12:00:00.000Z",
      actorLabel: "Ciutatis Portal",
      body: "Request received and published after privacy protection.",
      status: "received",
    },
    {
      id: "u2",
      kind: "human_triage",
      at: "2026-12-23T12:00:00.000Z",
      actorLabel: "Ciutatis Portal",
      body: "The request is waiting for a person of the institution to review it.",
      status: "received",
    },
    {
      id: "u3",
      kind: "comment",
      at: "2026-12-23T12:30:00.000Z",
      actorLabel: "Citizen follow-up",
      body: "Sigue igual esta semana.",
      status: null,
    },
  ],
  metrics: { elapsedMs: 2 * 60 * 60 * 1000, firstResponseMs: null, resolvedMs: null },
};

function draw(locale: "es" | "en", lookup: RequestLookup | null, copied = false) {
  return renderToStaticMarkup(
    React.createElement(RequestDetailView, {
      locale,
      slug: request.institutionSlug,
      publicId: request.publicId,
      lookup,
      copied,
      onRetry: () => {},
      onCopy: () => {},
    }),
  );
}

test("while the request is being read the page says so", () => {
  assert.ok(draw("es", null).includes("Cargando el pedido…"));
  assert.ok(draw("en", null).includes("Loading the request…"));
});

test("a missing request says so and leads back to the portal of the institution", () => {
  const html = draw("es", { status: "missing" });
  assert.ok(html.includes("No encontramos este pedido"));
  assert.ok(html.includes("tan-1"));
  assert.ok(html.includes('href="/es/portal/tan-municipalidad-de-tandil"'));
});

test("the tracking page shows the number, the institution, the status, the permalink, the feed, the timeline and the comments", () => {
  const html = draw("es", { status: "found", request });
  for (const text of [
    "tan-1",
    "Municipalidad de Tandil",
    "Recibido",
    "Bache en la esquina",
    "Copiar enlace",
    "Feed Atom de la institución",
    "/api/public/institutions/tan-municipalidad-de-tandil/feed.xml",
    "Línea de tiempo",
    "Recibida",
    "Triaje humano",
    "Comentarios públicos",
    "Sigue igual esta semana.",
    "2 horas",
    "Todavía no",
  ]) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(html.includes("/es/portal/tan-municipalidad-de-tandil/r/tan-1"));
  const english = draw("en", { status: "found", request });
  assert.ok(english.includes("Copy link"));
  assert.ok(english.includes("Human triage"));
  assert.ok(english.includes("Public comments"));
  assert.ok(draw("es", { status: "found", request }, true).includes("Enlace copiado"));
});
