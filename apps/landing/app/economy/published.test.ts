// What the server draws of a published panel and of the notice about an email that is not confirmed. What a press does is not here.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/published.test.ts
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { BCB_SOURCE_ID, ODBL_NOTICE, PRESET_IDS, REPORT_REASONS, SOURCES, applyActions, planShare, presetWidgets, type DashboardState, type PackedSnapshot } from "@ciutatis/economy";
import packed from "@ciutatis/economy/panel.json";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { accountCopy } from "../account/copy";
import { COPY } from "./lib";
import type { Shared } from "./shared";
import { reportShared } from "./shared-api";
import { SHARED_COPY } from "./shared-copy";
import { readSnapshot } from "./snapshot";

// The components are compiled here without the settings of the page, and then they look for React by its name.
Object.assign(globalThis, { React });
const { VerifyEmailNotice } = await import("../account/AccountLinks");
const { CardFrame } = await import("./Card");
const { WidgetBody } = await import("./Widgets");
const { default: SharedPanel } = await import("./SharedPanel");

const snapshot = readSnapshot(packed as unknown as PackedSnapshot);
const empty: DashboardState = { version: 1, range: { from: "2021-12-18", to: snapshot.today }, compare: null, widgets: [] };
const buttons = (html: string) => [...html.matchAll(/<button[^>]*?(?:aria-label="([^"]*)"[^>]*)?>(.*?)<\/button>/gs)].map((match) => (match[1] ?? match[2]!.replace(/<[^>]+>/g, "")).trim());
/** As it is in the page: React writes some characters another way. */
const written = (text: string) => renderToStaticMarkup(React.createElement("i", null, text)).slice(3, -4);

test("when the site cannot send email the notice says so, and has no button that would fail", () => {
  for (const locale of ["es", "en"] as const) {
    const { verify } = accountCopy[locale];
    const notice = (emailAvailable: boolean) => renderToStaticMarkup(React.createElement(VerifyEmailNotice, { locale, emailAvailable, signUpOutcome: null, onVerified: () => {} }));
    assert.ok(notice(false).includes(written(verify.outcome.unavailable)));
    assert.deepEqual(buttons(notice(false)), []);
    assert.ok(!notice(true).includes(written(verify.outcome.unavailable)));
    assert.deepEqual(buttons(notice(true)), [verify.resend]);
  }
});

test("a published panel names the sources of its photo with their licence, and no others", () => {
  const shared: Shared = {
    id: "0123456789",
    title: "Reservas",
    note: "",
    author: null,
    state: empty,
    locale: "es",
    vintage: snapshot.today,
    sourceIds: ["bcra-monetarias", BCB_SOURCE_ID],
    hasUnofficial: false,
    publishedAt: "2026-12-18T12:00:00.000Z",
    expiresAt: null,
  };
  const draw = (locale: "es" | "en", sourceIds = shared.sourceIds) => renderToStaticMarkup(React.createElement(SharedPanel, { id: shared.id, locale, initial: { ok: true, shared: { ...shared, sourceIds } } }));
  for (const locale of ["es", "en"] as const) {
    const html = draw(locale);
    for (const source of SOURCES) assert.equal(html.includes(`href="${written(source.url)}" target="_blank" rel="noreferrer"`) && html.includes(written(source.license)), shared.sourceIds.includes(source.id), source.id);
    // The Banco Central do Brasil asks for this sentence beside its numbers.
    assert.ok(html.includes(written(ODBL_NOTICE[locale])));
    assert.ok(!draw(locale, ["bcra-monetarias"]).includes(written(ODBL_NOTICE[locale])));
    assert.ok(buttons(html).includes(SHARED_COPY[locale].report));
  }
});

test("a card of a published panel only has the controls that read it", () => {
  const t = COPY.es;
  const EDITS = /Más opciones|Mover|Preguntar|Descargar|Quitar|Agregar|Volver al rango/i;
  const BOXES = /<(input|select|textarea)/;
  /** The same cards in the economy page do have them, so this would see one. */
  let editable = 0;
  for (const preset of PRESET_IDS) {
    const { state } = planShare(applyActions(empty, [{ type: "replaceWidgets", widgets: presetWidgets(preset) }]), (id) => snapshot.index.get(id)?.sourceId);
    const context = { ...snapshot, locale: "es" as const, t, range: state.range, compare: null, state, dispatch: () => assert.fail("a photo was changed"), published: true };
    for (const widget of state.widgets) {
      const draw = (published: boolean) =>
        renderToStaticMarkup(React.createElement(CardFrame, { widget, context: { ...context, published }, children: ({ table, expanded }) => React.createElement(WidgetBody, { widget, context: { ...context, published }, table, tall: expanded }) }));
      const names = buttons(draw(true));
      assert.ok(names.some((name) => name.startsWith(t.info.open)), `${preset} ${widget.id}`);
      for (const name of names) assert.doesNotMatch(name, EDITS, `${preset} ${widget.id}`);
      assert.doesNotMatch(draw(true), BOXES, `${preset} ${widget.id}`);
      if (BOXES.test(draw(false)) || buttons(draw(false)).length > names.length) editable += 1;
    }
  }
  assert.ok(editable > 0);
});

test("a report says apart that it went, that there were too many, and that it could not be sent", async () => {
  const sent: unknown[] = [];
  let status = 200;
  mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    sent.push([init.method, init.credentials, JSON.parse(String(init.body))]);
    if (status === 0) throw new TypeError("offline");
    return new Response("{}", { status });
  });
  try {
    for (const [answer, expected] of [[200, "sent"], [429, "wait"], [400, "failed"], [404, "failed"], [503, "failed"], [0, "failed"]] as const) {
      status = answer;
      assert.equal(await reportShared("0123456789", "spam"), expected, String(answer));
    }
    // Without the session: who reports is not known, and it is not asked for.
    assert.deepEqual(sent[0], ["POST", "omit", { reason: "spam" }]);
  } finally {
    mock.restoreAll();
  }
  for (const locale of ["es", "en"] as const) for (const reason of REPORT_REASONS) assert.ok(SHARED_COPY[locale].reasons[reason]);
});
