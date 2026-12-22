// What each answer of the account means, and that there are words for it in both languages.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/saved-api.test.ts
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { PERSON_HEADER, type DashboardState } from "@ciutatis/economy";
import { FAILURES, changePanel, createPanel, deletePanel, failureFrom, listPanels, readPanel, renamePanel, restorePanel, summaryFrom } from "./saved-api";
import { SAVED_COPY, savedDate } from "./saved-copy";
import { changeShare, listShares, publishPanel, readProfile, writeProfile } from "./share-api";
import { SHELL_COPY } from "./shell-copy";
import { COPY } from "./lib";

test("every request to the account says who the page believes is signed in, and a refusal for that is told apart", async () => {
  const sent: { what: string; person: string | null }[] = [];
  mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    sent.push({ what: `${init.method} ${url}`, person: new Headers(init.headers).get(PERSON_HEADER) });
    return Response.json({ error: "another person is signed in", reason: "other-person" }, { status: 403 });
  });
  const hadWindow = "window" in globalThis;
  if (!hadWindow) Object.assign(globalThis, { window: globalThis });
  try {
    const state: DashboardState = { version: 1, range: { from: "2024-01-01", to: "2026-12-18" }, compare: null, widgets: [] };
    const answers = await Promise.all([
      listPanels("ana"),
      readPanel("ana", "p"),
      createPanel("ana", { title: "x", note: "", followLatest: true, state }),
      changePanel("ana", "p", { updatedAt: "v1", state }),
      renamePanel("ana", "p", { updatedAt: "v1", title: "x" }),
      deletePanel("ana", "p"),
      restorePanel("ana", "p"),
      readProfile("ana"),
      writeProfile("ana", { displayName: "Ana", handle: null, role: null, organization: null }, "es"),
      publishPanel("ana", "p", { title: "x", note: "", locale: "es", expiresInDays: null, updatedAt: "v1", accepts: [] }),
      listShares("ana"),
      changeShare("ana", "s", { retire: true }),
    ]);
    for (const answer of answers) assert.deepEqual(answer, { ok: false, failure: "other-person" });
    assert.equal(sent.length, answers.length);
    for (const { what, person } of sent) assert.equal(person, "ana", what);
  } finally {
    if (!hadWindow) Reflect.deleteProperty(globalThis, "window");
    mock.restoreAll();
  }
});

test("a publication without an answer has the same name when it is sent again, and anything else has another one", async () => {
  const names: unknown[] = [];
  let answers = false;
  mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    names.push(JSON.parse(String(init.body)).requestId);
    if (!answers) throw new Error("the connection was lost");
    return Response.json({ share: { id: "0123456789", title: "x", locale: "es", vintage: "2026-12-18", status: "live", createdAt: "v1", expiresAt: null } }, { status: 201 });
  });
  const hadWindow = "window" in globalThis;
  if (!hadWindow) Object.assign(globalThis, { window: globalThis });
  const body = { title: "x", note: "", locale: "es" as const, expiresInDays: null, updatedAt: "v1", accepts: [] };
  try {
    assert.deepEqual(await publishPanel("ana", "p", body), { ok: false, failure: "offline" });
    answers = true;
    // What the worker reads as the same request: `workers/economy/src/shares.ts`.
    assert.equal((await publishPanel("ana", "p", { ...body })).ok, true);
    assert.ok(typeof names[0] === "string" && /^[\w.-]{8,64}$/.test(names[0]), `the name is ${names[0]}`);
    assert.equal(names[1], names[0]);
    // It was answered, so publishing the same panel once more is a wish for another link.
    answers = false;
    await publishPanel("ana", "p", body);
    await publishPanel("ana", "p", { ...body, title: "y" });
    await publishPanel("ana", "q", { ...body, title: "y" });
    await publishPanel("beto", "q", { ...body, title: "y" });
    assert.equal(new Set(names).size, 5);
  } finally {
    if (!hadWindow) Reflect.deleteProperty(globalThis, "window");
    mock.restoreAll();
  }
});

test("every answer of the worker that is not a panel has its own reason", () => {
  const reason = (status: number, body: unknown) => failureFrom(status, body).failure;
  assert.equal(reason(401, { reason: "signed-out" }), "signed-out");
  assert.deepEqual(failureFrom(409, { reason: "conflict", updatedAt: "v2" }), { ok: false, failure: "conflict", updatedAt: "v2" });
  // Without a version there is nothing to compare with, or to save over.
  assert.equal(reason(409, null), "generic");
  assert.equal(reason(413, null), "too-large");
  assert.equal(reason(403, { reason: "panel-limit", limit: 50 }), "panel-limit");
  assert.equal(reason(404, { reason: "not-found" }), "not-found");
  // The routes are not there: that is not a deleted panel, and the page must not say so.
  assert.equal(reason(404, { error: "Not found" }), "unavailable");
  assert.equal(reason(404, null), "unavailable");
  for (const name of ["title", "note", "nothing-left", "restricted-series"]) assert.equal(reason(400, { reason: name }), name);
  for (const body of [{ reason: "session-unavailable" }, { reason: "unavailable" }, null, "<html>"]) assert.equal(reason(503, body), "unavailable");
  assert.equal(reason(500, { error: "internal error" }), "unavailable");
  assert.equal(reason(403, { reason: "origin" }), "generic");
  assert.equal(reason(400, { reason: "invalid" }), "generic");
});

test("a stored panel that cannot be read says which one it is, and can still get another name", async () => {
  assert.deepEqual(failureFrom(422, { reason: "unreadable", id: "p", title: "Reservas" }), { ok: false, failure: "unreadable", title: "Reservas" });
  const panel = { id: "p", title: "Otro", note: "", followLatest: false, widgets: 2, createdAt: "v1", updatedAt: "v2" };
  mock.method(globalThis, "fetch", async () => Response.json({ panel }));
  const hadWindow = "window" in globalThis;
  if (!hadWindow) Object.assign(globalThis, { window: globalThis });
  try {
    assert.deepEqual(await renamePanel("ana", "p", { updatedAt: "v1", title: "Otro" }), { ok: true, data: panel });
  } finally {
    if (!hadWindow) Reflect.deleteProperty(globalThis, "window");
    mock.restoreAll();
  }
  for (const copy of [SAVED_COPY.es, SAVED_COPY.en]) {
    assert.match(copy.openFailed(copy.failures.unreadable, "Reservas"), /Reservas/);
    // Trying again gives the same: the words do not send anybody to do that.
    assert.doesNotMatch(copy.failures.unreadable, /Probá de nuevo|Try again/);
  }
});

test("an item that is not a panel is left out of the list", () => {
  assert.equal(summaryFrom(null), null);
  assert.equal(summaryFrom({ id: "a" }), null);
  assert.deepEqual(summaryFrom({ id: "a", updatedAt: "v1", title: 3, widgets: "2" }), { id: "a", title: "", note: "", followLatest: false, widgets: 0, createdAt: "", updatedAt: "v1" });
});

test("there are words for every failure, and the same texts in both languages", () => {
  const { es, en } = SAVED_COPY;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(es).sort());
  for (const failure of FAILURES) {
    assert.ok(es.failures[failure] && en.failures[failure]);
    assert.notEqual(es.failures[failure], en.failures[failure]);
  }
  assert.equal(es.dropped({ widgets: 2, changed: 1, compare: false }), "No incluimos 2 widgets: usan series que no publicamos. Un widget quedó con menos series.");
});

test("the panel of the browser is a draft in every notice, and never a saved panel", () => {
  const notices = (["es", "en"] as const).flatMap((locale) => [COPY[locale].sharedNotice, COPY[locale].sharedBack, SHELL_COPY[locale].viewOver("X"), SHELL_COPY[locale].otherOver]);
  for (const text of notices) {
    assert.match(text, /borrador|draft/);
    assert.doesNotMatch(text, /guardad|saved/i);
  }
});

test("a date that cannot be read is not written", () => {
  assert.equal(savedDate("", "es"), "");
  assert.match(savedDate("2026-12-22T15:04:00.000Z", "es", true), /2026 a las /);
});
