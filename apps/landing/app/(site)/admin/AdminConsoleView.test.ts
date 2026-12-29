// What the Phase 1 admin shell draws for each session and each list the API can answer.
// Run: cd apps/landing && pnpm exec tsx --test "app/(site)/admin/AdminConsoleView.test.ts"
import assert from "node:assert/strict";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AdminViewer, ListRead, PublicInstitutionSummary, PublicRequestSummary } from "../../../lib/admin-console";

Object.assign(globalThis, { React });
const { AdminConsoleView } = await import("./AdminConsoleView");

const institution: PublicInstitutionSummary = {
  id: "61cd16c1-36b7-4147-bd36-e15f273d8b80",
  name: "Municipalidad de Tandil",
  slug: "mun-municipalidad-de-tandil",
  description: "Gobierno municipal de Tandil.",
  brandColor: "#2563eb",
  logoUrl: null,
  issuePrefix: "MUN",
};

const request: PublicRequestSummary = {
  publicId: "mun-12-abcdef",
  issueId: "i-1",
  institutionId: institution.id,
  institutionName: institution.name,
  institutionSlug: institution.slug,
  publicTitle: "Bache en la esquina",
  publicSummary: "Hay un bache grande frente a la escuela.",
  publicStatus: "triage",
  category: "infrastructure",
  locationLabel: "Barrio Centro",
  submissionMode: "anonymous",
  piiDetected: false,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-02T10:00:00.000Z",
};

const operator: AdminViewer = {
  kind: "signed-in",
  userId: "u1",
  name: "Operadora",
  email: "op@example.com",
  isInstanceAdmin: true,
  source: "operator",
};

const citizen: AdminViewer = {
  kind: "signed-in",
  userId: "c1",
  name: "Ana",
  email: "ana@example.com",
  isInstanceAdmin: false,
  source: "citizen",
};

function page<T>(items: T[], total = items.length): ListRead<T> {
  return { status: "ok", page: { items, total, nextCursor: null, limit: 20, cursor: 0 } };
}

function draw(over: Partial<Parameters<typeof AdminConsoleView>[0]> = {}) {
  return renderToStaticMarkup(
    React.createElement(AdminConsoleView, {
      viewer: null,
      health: null,
      institutions: null,
      institutionStatuses: {},
      recentRequests: null,
      triageRequests: null,
      receivedRequests: null,
      filters: { institutionQuery: "", requestQuery: "", requestStatus: "" },
      signInError: null,
      signInBusy: false,
      signOutError: null,
      startOnAuth: false,
      onRetrySession: () => {},
      onRetryData: () => {},
      onSignIn: () => {},
      onSignOut: () => {},
      onFilterChange: () => {},
      onInstitutionPage: () => {},
      onRequestPage: () => {},
      ...over,
    }),
  );
}

const links = (html: string) => [...html.matchAll(/<a[^>]*href="([^"]*)"/g)].map((match) => match[1]);

test("while the session is being read the shell names nobody and shows no lists", () => {
  const html = draw();
  assert.ok(html.includes("Leyendo la sesión…"));
  assert.ok(!html.includes("Municipalidad de Tandil"));
  assert.ok(!html.includes("Acceso a la consola"));
});

test("a failed session check is not treated as signed out", () => {
  const html = draw({ viewer: { kind: "unknown" } });
  assert.ok(html.includes("No pudimos comprobar la sesión"));
  assert.ok(html.includes("Reintentar"));
  assert.ok(!html.includes("Entrar"));
});

test("an anonymous visitor gets a clear access screen and no operational data", () => {
  const html = draw({
    viewer: { kind: "anonymous" },
    institutions: page([institution]),
    recentRequests: page([request]),
  });
  assert.ok(html.includes("Acceso a la consola"));
  assert.ok(html.includes("Sin sesión esta pantalla no muestra el resumen."));
  assert.ok(html.includes("Las listas que se leen después son públicas."));
  assert.ok(html.includes('href="/cuenta"'));
  assert.ok(!html.includes("Municipalidad de Tandil"));
  assert.ok(!html.includes("Bache en la esquina"));
});

test("an operator sees institutions, pending human triage, recent requests and the public shortcuts", () => {
  const html = draw({
    viewer: operator,
    health: { status: "ok", version: "0.1.0-workers", deploymentMode: "authenticated" },
    institutions: page([institution], 1),
    institutionStatuses: { [institution.slug]: { acceptingRequests: true, intakeMode: "human_triage" } },
    recentRequests: page([request], 1),
    triageRequests: page([request], 1),
    receivedRequests: page([], 0),
  });
  assert.ok(html.includes("Consola de administración"));
  assert.ok(html.includes("Operadora"));
  assert.ok(html.includes("admin de instancia"));
  assert.ok(html.includes("Municipalidad de Tandil"));
  assert.ok(html.includes("Triaje humano"));
  assert.ok(html.includes("Bache en la esquina"));
  assert.ok(html.includes("pendiente de triaje humano"));
  assert.ok(html.includes("Pendientes de triaje humano"));
  assert.deepEqual(
    links(html).filter((href) => href === "https://status.ciutatis.com" || href === "/api/public/openapi.json"),
    ["https://status.ciutatis.com", "/api/public/openapi.json"],
  );
  assert.ok(html.includes('href="/es/portal/mun-municipalidad-de-tandil"'));
});

test("a citizen session gets the read-only triage view of the same public data", () => {
  const html = draw({
    viewer: citizen,
    health: { status: "ok", version: "0.1.0-workers", deploymentMode: "authenticated" },
    institutions: page([institution], 1),
    institutionStatuses: { [institution.slug]: { acceptingRequests: true, intakeMode: "human_triage" } },
    recentRequests: page([request], 1),
    triageRequests: page([request], 1),
    receivedRequests: page([], 0),
  });
  assert.ok(html.includes("Vista de lectura"));
  assert.ok(html.includes("Ana"));
  assert.ok(html.includes("· lectura"));
  assert.ok(html.includes("Municipalidad de Tandil"));
  assert.ok(!html.includes("admin de instancia"));
});

test("lists that could not be read can be asked again, and empty lists say so", () => {
  const failed = draw({
    viewer: operator,
    health: { status: "failed" },
    institutions: { status: "failed" },
    recentRequests: { status: "failed" },
    triageRequests: { status: "failed" },
    receivedRequests: { status: "failed" },
  });
  assert.ok(failed.includes("No pudimos cargar las instituciones."));
  assert.ok(failed.includes("No pudimos cargar los pedidos."));
  assert.ok(failed.includes("Reintentar"));

  const empty = draw({
    viewer: operator,
    health: { status: "ok", version: "", deploymentMode: "" },
    institutions: page([]),
    recentRequests: page([]),
    triageRequests: page([]),
    receivedRequests: page([]),
  });
  assert.ok(empty.includes("No hay instituciones publicadas con este filtro."));
  assert.ok(empty.includes("No hay pedidos recibidos ni en clasificación."));
  assert.ok(empty.includes("No hay pedidos públicos con estos filtros."));
});
