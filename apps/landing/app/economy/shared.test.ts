// The answer of the economy worker about a published panel, as its page reads it.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/shared.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_SHARE_CHARS, applyActions, openDashboard, panelFragment, presetWidgets, shareFragment, type DashboardState } from "@ciutatis/economy";
import { sharePath } from "../../lib/routes";
import { answerFrom, problemFrom, sharedFrom } from "./shared";
import { sharedDay } from "./shared-copy";

const state: DashboardState = applyActions({ version: 1, range: { from: "2024-01-01", to: "2026-12-18" }, compare: null, widgets: [] }, [{ type: "replaceWidgets", widgets: presetWidgets("fx") }]);
const share = {
  id: "Ab3dE6gH9k",
  title: "Dólar",
  note: "",
  author: { displayName: "Ana Pérez", handle: "ana", role: "Economista", organization: null },
  state,
  locale: "es",
  vintage: "2026-12-18",
  sourceIds: ["bcra-monetarias", 3],
  hasUnofficial: true,
  publishedAt: "2026-12-19T01:30:00.000Z",
  expiresAt: null,
};

test("only an answer about the panel says that it is gone or under review", () => {
  assert.equal(problemFrom(404, { reason: "not-found" }), "gone");
  assert.equal(problemFrom(410, { reason: "retired" }), "gone");
  assert.equal(problemFrom(410, { reason: "expired" }), "gone");
  assert.equal(problemFrom(403, { reason: "hidden" }), "hidden");
  // A site without the route, a firewall in front of it and a fault are not the panel's.
  assert.equal(problemFrom(404, null), "unavailable");
  assert.equal(problemFrom(403, null), "unavailable");
  assert.equal(problemFrom(503, { reason: "sharing-unavailable" }), "unavailable");
});

test("a panel is read whole or not at all", async () => {
  const shared = sharedFrom({ share });
  assert.ok(shared);
  assert.deepEqual(shared.author, { displayName: "Ana Pérez", role: "Economista", organization: null });
  assert.deepEqual(shared.sourceIds, ["bcra-monetarias"]);
  assert.equal(shared.state.widgets.length, state.widgets.length);
  assert.equal(sharedFrom({ share: { ...share, author: null } })?.author, null);
  assert.equal(sharedFrom({ share: { ...share, id: "../me" } }), null);
  assert.equal(sharedFrom({ share: { ...share, vintage: "hoy" } }), null);
  assert.equal(sharedFrom({ share: { ...share, state: "x" } }), null);
  assert.equal(sharedFrom(null), null);
  assert.deepEqual(await answerFrom(new Response("<html>", { status: 200 })), { ok: false, problem: "unavailable" });
  assert.equal((await answerFrom(Response.json({ share }))).ok, true);
});

test("the copy opens over the reader's draft, which is kept, also when it is too long to copy as a link", () => {
  const long: DashboardState = { ...state, widgets: Array.from({ length: 24 }, (_, position) => ({ ...state.widgets[0]!, id: `w${position + 1}`, title: `${position} ${"á".repeat(118)}`, layers: Array.from({ length: 6 }, () => ({ type: "note" as const, at: "2025-01-01", text: "é".repeat(100) })) })) };
  const fragment = panelFragment(long);
  assert.ok(fragment.length > MAX_SHARE_CHARS, `${fragment.length}`);
  assert.equal(shareFragment(long), null);
  const opened = openDashboard({ hash: `#${fragment}`, stored: JSON.stringify(state) });
  assert.equal(opened.fromLink, true);
  assert.equal(opened.state?.widgets.length, 24);
  assert.deepEqual(opened.kept, state);
});

test("the address is the same id in both languages, and the day is Argentina's", () => {
  assert.equal(sharePath("es", "x1"), "/es/economia/p/x1");
  assert.equal(sharePath("en", "x1"), "/economy/p/x1");
  assert.equal(sharedDay("2026-12-18", "es"), "18 de diciembre de 2026");
  // 1:30 in London is still the day before in Buenos Aires.
  assert.equal(sharedDay("2026-12-19T01:30:00.000Z", "en"), "December 18, 2026");
  assert.equal(sharedDay("", "es"), "");
});
