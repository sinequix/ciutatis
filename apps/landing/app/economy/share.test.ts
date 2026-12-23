// The answers of the economy worker to publishing a panel, and the words the page has for them.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/share.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_DISPLAY_NAME, MAX_ORGANIZATION, MAX_ROLE, MAX_SHARE_NOTE, MAX_SHARE_TITLE, SOURCES } from "@ciutatis/economy";
import { SHARE_FAILURES, shareFailureFrom, shareSummaryFrom } from "./share-api";
import { SHARE_COPY, TEXTS_SHOWN, textsToShow, whyLeftOut } from "./share-copy";

test("a refusal says what it is about, and what is not ours is not taken for one", () => {
  assert.deepEqual(shareFailureFrom(401, { reason: "signed-out" }), { ok: false, failure: "signed-out" });
  assert.deepEqual(shareFailureFrom(403, { reason: "email-unverified" }), { ok: false, failure: "email-unverified" });
  assert.deepEqual(shareFailureFrom(400, { reason: "address", field: "note" }), { ok: false, failure: "address", field: "note" });
  assert.deepEqual(shareFailureFrom(400, { reason: "address", field: "panel" }), { ok: false, failure: "address", field: "panel" });
  assert.deepEqual(shareFailureFrom(400, { reason: "organization" }), { ok: false, failure: "organization", field: "organization" });
  assert.deepEqual(shareFailureFrom(409, { reason: "handle-taken" }), { ok: false, failure: "handle-taken", field: "handle" });
  assert.deepEqual(shareFailureFrom(409, { reason: "conflict", updatedAt: "2026-12-20" }), { ok: false, failure: "conflict", updatedAt: "2026-12-20" });
  assert.deepEqual(shareFailureFrom(409, { reason: "conflict" }), { ok: false, failure: "generic" });
  assert.deepEqual(shareFailureFrom(409, { reason: "left-out", leftOut: [{ id: "w1" }] }), { ok: false, failure: "left-out", leftOut: [{ id: "w1" }] });
  assert.deepEqual(shareFailureFrom(503, { reason: "sharing-unavailable" }), { ok: false, failure: "sharing-unavailable" });
  // A site without these routes, a firewall and a fault.
  assert.deepEqual(shareFailureFrom(404, null), { ok: false, failure: "unavailable" });
  assert.deepEqual(shareFailureFrom(503, null), { ok: false, failure: "unavailable" });
  assert.deepEqual(shareFailureFrom(400, { reason: "expiry" }), { ok: false, failure: "generic" });
});

test("a refusal about the panel brings the texts it is about", () => {
  const texts = [{ id: "w1", text: "BCRA" }, { id: "w2", text: "INDEC" }];
  for (const reason of ["reserved-name", "address"]) assert.deepEqual(shareFailureFrom(400, { reason, field: "panel", texts }), { ok: false, failure: reason, field: "panel", texts });
  assert.deepEqual(shareFailureFrom(400, { reason: "address", field: "panel", texts: [null, 7, { id: "w1" }, texts[1]] }), { ok: false, failure: "address", field: "panel", texts: [texts[1]] });
});

test("the dialog lists the first refused texts and counts the others", () => {
  const texts = Array.from({ length: 300 }, (_, i) => ({ id: `w${i}`, text: `BCRA ${i}` }));
  assert.deepEqual(textsToShow(texts.slice(0, 2)), { shown: texts.slice(0, 2), more: 0 });
  assert.deepEqual(textsToShow(texts.slice(0, TEXTS_SHOWN)), { shown: texts.slice(0, TEXTS_SHOWN), more: 0 });
  assert.deepEqual(textsToShow(texts), { shown: texts.slice(0, TEXTS_SHOWN), more: 300 - TEXTS_SHOWN });
  assert.deepEqual(textsToShow([]), { shown: [], more: 0 });
  assert.equal(SHARE_COPY.es.moreTexts(1), "y 1 texto más");
  assert.equal(SHARE_COPY.es.moreTexts(280), "y 280 textos más");
  assert.equal(SHARE_COPY.en.moreTexts(1), "and 1 more text");
  assert.equal(SHARE_COPY.en.moreTexts(280), "and 280 more texts");
});

test("a link of the list is read whole or not at all", () => {
  const share = { id: "Ab3dE6gH9k", title: "Dólar", locale: "en", vintage: "2026-12-18", status: "live", createdAt: "2026-12-19", expiresAt: null, panelId: "p" };
  assert.deepEqual(shareSummaryFrom(share), { id: "Ab3dE6gH9k", title: "Dólar", locale: "en", vintage: "2026-12-18", status: "live", createdAt: "2026-12-19", expiresAt: null });
  assert.equal(shareSummaryFrom({ ...share, status: "other" }), null);
  assert.equal(shareSummaryFrom({ ...share, id: "../x" }), null);
});

test("every failure has words in both languages, and the limits they name are the ones of the package", () => {
  for (const locale of ["es", "en"] as const) {
    const t = SHARE_COPY[locale];
    for (const failure of SHARE_FAILURES) assert.ok(t.failures[failure], `${locale} ${failure}`);
    for (const [failure, max] of [["displayName", MAX_DISPLAY_NAME], ["role", MAX_ROLE], ["organization", MAX_ORGANIZATION], ["title", MAX_SHARE_TITLE], ["note", MAX_SHARE_NOTE]] as const) {
      assert.ok(t.failures[failure].includes(String(max)), `${locale} ${failure}`);
    }
  }
});

test("what stays out is said with the name of its source", () => {
  const nameOf = (id: string) => SOURCES.find((source) => source.id === id)?.name;
  const t = SHARE_COPY.es;
  assert.ok(whyLeftOut({ reason: "terms", sourceIds: ["imf-datamapper"] }, t, nameOf).includes(nameOf("imf-datamapper")!));
  assert.match(whyLeftOut({ reason: "terms", sourceIds: ["unknown"] }, t, nameOf), /otra fuente/);
  assert.match(whyLeftOut({ reason: "terms", sourceIds: ["imf-datamapper"], rows: 1 }, t, nameOf), /Sale sin un número/);
  assert.equal(whyLeftOut({ reason: "private", sourceIds: ["byma-open"] }, t, nameOf), t.outPrivate);
  assert.equal(whyLeftOut({ reason: "undated", sourceIds: [] }, t, nameOf), t.outUndated);
});
