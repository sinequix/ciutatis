// What the form to send a public request draws in each of its states. What a press does is not here.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/portal/RequestFormView.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EMPTY_REQUEST_DRAFT, REQUEST_CATEGORIES, requestCategoryLabel } from "../../lib/institution-portal";
import type { RequestFormViewProps } from "./RequestFormView";

// The component is compiled here without the settings of the page, and then it looks for React by its name.
Object.assign(globalThis, { React });
const { RequestFormView } = await import("./RequestFormView");

function draw(over: Partial<RequestFormViewProps> = {}) {
  const props: RequestFormViewProps = {
    locale: "es",
    slug: "tan-municipalidad-de-tandil",
    institutionName: "Municipalidad de Tandil",
    intakeMode: null,
    draft: EMPTY_REQUEST_DRAFT,
    errors: {},
    mode: "anonymous",
    account: null,
    accountHref: "/es/cuenta?volver=%2Fes%2Fportal%2Ftan",
    status: "idle",
    failure: null,
    sent: null,
    onChange: () => {},
    onMode: () => {},
    onSubmit: () => {},
    onAnother: () => {},
    ...over,
  };
  return renderToStaticMarkup(React.createElement(RequestFormView, props));
}
/** As it is in the page: React writes some characters another way. */
const written = (text: string) => renderToStaticMarkup(React.createElement("i", null, text)).slice(3, -4);
const tag = (html: string, id: string) => new RegExp(`<(?:input|textarea|select)[^>]*id="${id}"[^>]*>`).exec(html)?.[0] ?? "";

test("every field has a label of its own, and the form names nobody's contact", () => {
  const html = draw();
  for (const field of ["title", "description", "category", "locationLabel"]) {
    assert.ok(html.includes(`<label for="portal-send-${field}"`), field);
    assert.ok(tag(html, `portal-send-${field}`), field);
  }
  // The heading is not a field: a label that pointed at it would name nothing.
  assert.equal([...html.matchAll(/id="portal-send-title"/g)].length, 1);
  assert.ok(tag(html, "portal-send-title").startsWith("<input"));
  assert.ok(!/name="(contactName|contactEmail|email|name)"/.test(html));
  assert.ok(!html.includes('type="email"'));
});

test("the categories of the form are the ones of the API, named in the language of the page", () => {
  for (const locale of ["es", "en"] as const) {
    const html = draw({ locale });
    const options = [...html.matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((match) => [match[1], match[2]]);
    assert.deepEqual(options.slice(1), REQUEST_CATEGORIES.map((category) => [category, written(requestCategoryLabel(locale, category))]));
    assert.equal(options[0]![0], "");
  }
});

test("before sending, the form says that the institution gets the text as written and that a copy is published", () => {
  const html = draw();
  assert.ok(html.includes("La institución recibe el texto tal como lo escribís."));
  assert.ok(html.includes("se publica una copia"));
  assert.ok(html.includes("El filtro puede no encontrar todo"));
  assert.ok(html.includes("El pedido queda publicado en esta página."));
  // The place keeps an address: the form says so in the notice and next to the field.
  assert.ok(html.includes("del lugar quita correos, teléfonos y enlaces, pero no una dirección"));
  assert.ok(html.includes("Una dirección que escribas acá se publica."));
  assert.ok(!html.includes("sin filtrar"));
  assert.ok(tag(html, "portal-send-locationLabel").includes("portal-send-locationLabel-hint"));
  const english = draw({ locale: "en" });
  assert.ok(english.includes("The institution receives the text as you write it."));
  assert.ok(english.includes("The filter may not find everything"));
  assert.ok(english.includes("from the place it removes emails, phone numbers and links, but not an address"));
  assert.ok(english.includes("An address that you write here is published."));
});

test("nobody signed in: the request goes without a name, and the form offers to sign in and come back", () => {
  const html = draw();
  assert.ok(!html.includes('type="radio"'));
  assert.ok(html.includes("Lo enviás sin identificarte."));
  assert.ok(html.includes('href="/es/cuenta?volver=%2Fes%2Fportal%2Ftan"'));
  // The link leaves the page: it comes before the fields, not after what was typed in them.
  assert.ok(html.indexOf("Lo enviás sin identificarte.") < html.indexOf("<form"));
});

test("somebody signed in chooses between their account and no name, and the account is the one marked", () => {
  const html = draw({ account: "ana@example.com", mode: "account", accountHref: "/es/cuenta" });
  const radios = [...html.matchAll(/<input[^>]*type="radio"[^>]*>/g)].map((match) => match[0]);
  assert.equal(radios.length, 2);
  assert.ok(radios[0]!.includes('value="account"') && radios[0]!.includes("checked"));
  assert.ok(radios[1]!.includes('value="anonymous"') && !radios[1]!.includes("checked"));
  assert.ok(html.includes("Con mi cuenta (ana@example.com)"));
  assert.ok(!html.includes("Lo enviás sin identificarte."));

  const other = draw({ account: "ana@example.com", mode: "anonymous" });
  assert.ok(/<input[^>]*value="anonymous"[^>]*checked/.test(other) || /<input[^>]*checked[^>]*value="anonymous"/.test(other));
});

test("a field that is wrong is marked, says why and points at its message", () => {
  const html = draw({ errors: { title: "tooShort", category: "required" } });
  const title = tag(html, "portal-send-title");
  assert.ok(title.includes('aria-invalid="true"'));
  assert.ok(title.includes("portal-send-title-error"));
  assert.ok(html.includes('id="portal-send-title-error"'));
  assert.ok(html.includes("Escribí al menos 4 caracteres."));
  assert.ok(html.includes("Elegí una categoría."));
  // A field that is right is not marked.
  const description = tag(html, "portal-send-description");
  assert.ok(!description.includes("aria-invalid"));
  assert.ok(!html.includes('id="portal-send-description-error"'));
  assert.ok(draw({ locale: "en", errors: { description: "tooLong" } }).includes("Up to 8000 characters."));
});

test("while it is being sent the button cannot be pressed again", () => {
  const idle = draw();
  assert.match(idle, /<button type="submit"[^>]*>Enviar pedido<\/button>/);
  // The attribute, not the class that styles a disabled button.
  assert.ok(!/<button type="submit"[^>]* disabled=""/.test(idle));
  const sending = draw({ status: "sending" });
  assert.match(sending, /<button type="submit"[^>]* disabled=""[^>]*>Enviando…<\/button>/);
});

test("each thing that can stop a request has its own words", () => {
  const said = (reason: NonNullable<RequestFormViewProps["failure"]>["reason"], waitMinutes = 0, locale: "es" | "en" = "es") =>
    draw({ locale, failure: { ok: false, reason, waitMinutes } });
  assert.ok(said("unavailable").includes("Esta institución no puede recibir pedidos en este momento."));
  assert.ok(said("missing").includes("Esta institución ya no está disponible."));
  assert.ok(said("signIn").includes("Tu sesión venció."));
  assert.ok(said("invalid").includes("Revisá los campos"));
  assert.ok(said("rateLimited", 25).includes("Probá de nuevo en 25 minutos."));
  assert.ok(said("rateLimited", 1).includes("Probá de nuevo en 1 minuto."));
  assert.ok(said("rateLimited", 1, "en").includes("Try again in 1 minute."));
  // Without an answer nobody knows whether it arrived: the form does not say that it did not.
  const failed = said("failed");
  assert.ok(failed.includes("No pudimos confirmar el envío."));
  assert.ok(failed.includes("fijate si ya aparece en la lista"));
  // A refusal is an answer: the form says that nothing was created.
  const refused = said("refused");
  assert.ok(refused.includes("No se pudo enviar el pedido y no se creó nada."));
  assert.ok(!refused.includes("fijate si ya aparece"));
  assert.ok(said("refused", 0, "en").includes("The request could not be sent, and nothing was created."));
  for (const reason of ["unavailable", "missing", "signIn", "invalid", "rateLimited", "refused", "failed"] as const) {
    const html = said(reason, 3);
    assert.ok(html.includes('role="alert"'), reason);
    // What was written is still there to send again.
    assert.ok(html.includes("<form"), reason);
  }
});

test("in human triage the form says that a person reviews the request, and the receipt asks to keep the tracking number", () => {
  const html = draw({ intakeMode: "human_triage" });
  assert.ok(html.includes("Una persona de la institución lo revisa"));
  assert.ok(html.includes("número de seguimiento"));
  assert.ok(html.includes("<form"));
  const english = draw({ locale: "en", intakeMode: "human_triage" });
  assert.ok(english.includes("A person of the institution reviews it"));
  assert.ok(english.includes("tracking number"));

  const sent = draw({ intakeMode: "human_triage", sent: { reference: "TAN-12", mode: "anonymous" } });
  assert.ok(sent.includes("TAN-12"));
  assert.ok(sent.includes("Guardá este número de seguimiento."));
  assert.ok(draw({ locale: "en", intakeMode: "human_triage", sent: { reference: "TAN-12", mode: "anonymous" } }).includes("Keep this tracking number."));
});

test("a request that was sent shows its reference and where it is, and the form is gone until another is asked for", () => {
  const html = draw({ sent: { reference: "TAN-12", mode: "anonymous" } });
  assert.ok(html.includes("Pedido enviado"));
  assert.ok(html.includes("TAN-12"));
  assert.ok(html.includes("Ya está en la lista de pedidos de esta institución."));
  assert.ok(html.includes('href="/es/portal/tan-municipalidad-de-tandil/r/tan-12"'));
  assert.ok(html.includes("Ver el seguimiento"));
  assert.ok(!html.includes("<form"));
  assert.ok(html.includes("Enviar otro pedido"));
  assert.ok(!html.includes("También lo vas a ver en tu cuenta."));
  assert.ok(html.includes('role="status"'));

  const mine = draw({ sent: { reference: "TAN-13", mode: "account" }, account: "ana@example.com", accountHref: "/es/cuenta" });
  assert.ok(mine.includes("También lo vas a ver en tu cuenta."));
  assert.ok(mine.includes('href="/es/cuenta"'));
  assert.ok(draw({ locale: "en", sent: { reference: "TAN-12", mode: "anonymous" } }).includes("Request sent"));
});
