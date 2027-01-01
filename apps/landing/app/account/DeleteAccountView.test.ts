// What the block to delete an account draws in each of its states. What a press does is not here.
// Run: cd apps/landing && pnpm run test:tsx -- app/account/DeleteAccountView.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { accountCopy, deleteAccountError } from "./copy";
import type { DeleteAccountViewProps } from "./DeleteAccountView";

// The component is compiled here without the settings of the page, and then it looks for React by its name.
Object.assign(globalThis, { React });
const { DeleteAccountView } = await import("./DeleteAccountView");

const es = accountCopy.es.deleteAccount;

function draw(over: Partial<DeleteAccountViewProps> = {}) {
  const props: DeleteAccountViewProps = {
    locale: "es",
    stage: "ready",
    preview: { allowed: true, reason: null, requests: 0, openRequests: 0, contributions: 0 },
    password: "",
    withdrawText: false,
    busy: false,
    error: null,
    onOpen: () => {},
    onClose: () => {},
    onRetry: () => {},
    onPassword: () => {},
    onWithdraw: () => {},
    onSubmit: () => {},
    ...over,
  };
  return renderToStaticMarkup(React.createElement(DeleteAccountView, props));
}

test("closed, it is one button and asks for nothing", () => {
  const html = draw({ stage: "closed", preview: null });
  assert.ok(html.includes(es.open));
  assert.ok(!html.includes('type="password"'));
  assert.ok(!html.includes(es.gone));
});

test("says what goes, how many requests stay and how many of them the institution can no longer write about", () => {
  const html = draw({ preview: { allowed: true, reason: null, requests: 3, openRequests: 2, contributions: 1 } });
  assert.ok(html.includes(es.gone));
  assert.ok(html.includes("Tus 3 pedidos quedan en la institución"));
  assert.ok(html.includes("2 siguen abiertos"));
  assert.ok(html.includes("ya no va a poder escribirte"));
  assert.ok(html.includes(es.contributions(1)));
  // The text of the requests goes only if the person asks for it.
  assert.ok(html.includes('type="checkbox"'));
  assert.ok(!html.includes("checked"));
  assert.ok(html.includes(es.withdraw));
  assert.ok(html.includes("Texto retirado a pedido de quien lo escribió"));
  assert.ok(html.includes('type="password"'));
  // The browser is told not to put the saved password here: the person types it, or picks it themselves.
  assert.match(html, /autocomplete="new-password"/i);
  assert.doesNotMatch(html, /current-password/i);
  assert.ok(html.includes(es.cta));
});

test("one request, and a request that is closed, are said as they are", () => {
  assert.ok(draw({ preview: { allowed: true, reason: null, requests: 1, openRequests: 1, contributions: 0 } }).includes("Tu pedido queda en la institución"));
  const closed = draw({ preview: { allowed: true, reason: null, requests: 2, openRequests: 0, contributions: 0 } });
  assert.ok(closed.includes("Tus 2 pedidos"));
  assert.ok(!closed.includes("escribirte"));
});

test("offers nothing about requests or documents to somebody who has none", () => {
  const html = draw();
  assert.ok(!html.includes('type="checkbox"'));
  assert.ok(!html.includes("pedido"));
  assert.ok(!html.includes("documento"));
  assert.ok(html.includes('type="password"'));
});

test("sends somebody with a role to whoever administers their institution, and asks them for no password", () => {
  const html = draw({ preview: { allowed: false, reason: "operator", requests: 1, openRequests: 1, contributions: 0 } });
  assert.ok(html.includes(es.operator));
  assert.ok(!html.includes('type="password"'));
  assert.ok(!html.includes(es.cta));
});

test("says so when it could not read the account, and when the worker said no", () => {
  const unread = draw({ stage: "unread", preview: null });
  assert.ok(unread.includes(es.unread));
  assert.ok(unread.includes(es.retry));
  assert.ok(!unread.includes('type="password"'));
  const refused = draw({ error: deleteAccountError("es", "invalid_credentials") });
  assert.ok(refused.includes('role="alert"'));
  assert.ok(refused.includes("La contraseña no es correcta."));
});

test("tells a person whose account stayed what was stopped before the failure, since that does not come back", () => {
  // After these two answers the economy worker has already cancelled the subscription and closed the links.
  for (const code of ["storage_unavailable", "failed"]) {
    assert.match(deleteAccountError("es", code), /sigue abierta.*ya quedaron cancelados y cerrados.*no vuelve/, `es ${code}`);
    assert.match(deleteAccountError("en", code), /still open.*already cancelled and closed.*do not come back/, `en ${code}`);
  }
  // After this one nobody knows how far the economy worker got.
  assert.match(deleteAccountError("es", "economy_unavailable"), /sigue abierta.*puede que ya estén cancelados y cerrados/);
  assert.match(deleteAccountError("en", "economy_unavailable"), /still open.*may already be cancelled and closed/);
});

test("has words for every answer of the worker, in both languages", () => {
  for (const locale of ["es", "en"] as const) {
    const generic = accountCopy[locale].errors.generic;
    for (const code of ["invalid_credentials", "required", "needs_admin", "subscription_open", "payment_confirming", "economy_unavailable", "storage_unavailable", "failed"]) {
      assert.notEqual(deleteAccountError(locale, code), generic, `${locale} ${code}`);
    }
    assert.equal(deleteAccountError(locale, "signed_out"), accountCopy[locale].errors.signed_out);
    assert.equal(deleteAccountError(locale, "rate_limited", 3), accountCopy[locale].rateLimited(3));
    assert.equal(deleteAccountError(locale, "something-new"), generic);
  }
});
