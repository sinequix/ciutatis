// The views the home page links to are the views of the panel, and each link opens its view.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/home-views.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { PRESET_IDS } from "@ciutatis/economy";
import { resolveRoute } from "../../lib/routes";
import { HOME_VIEWS, homeViewHref } from "./home-views";
import { COPY } from "./lib";
import { readView, viewSearch } from "./views";

test("the home page lists the views of the panel, in the panel's order", () => {
  assert.deepEqual(HOME_VIEWS.map((view) => view.id), PRESET_IDS);
});

test("each view has the name the panel gives it", () => {
  for (const locale of ["es", "en"] as const) {
    for (const view of HOME_VIEWS) {
      assert.equal(view.label[locale], COPY[locale].presets[view.id as (typeof PRESET_IDS)[number]], `${locale} ${view.id}`);
    }
  }
});

test("each link is the address the panel itself writes for that view, and opens it", () => {
  for (const locale of ["es", "en"] as const) {
    for (const view of HOME_VIEWS) {
      const href = homeViewHref(locale, view);
      const [path, search] = href.split("?");
      assert.deepEqual(resolveRoute(path), { locale, route: "economy" }, href);
      assert.equal(readView(`?${search}`), view.id, href);
      assert.equal(`?${search}`, viewSearch("", view.id as (typeof PRESET_IDS)[number], locale), href);
    }
  }
});
