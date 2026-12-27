// Permalinks of the economy panel: query params in, the same panel out, and invalid values ignored.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/permalinks.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { presetWidgets, type DashboardState } from "@ciutatis/economy";
import { isIsoDay } from "./lib";
import { applyPanelQuery, hasPanelQuery, openPanel, panelRules, panelSearch, readPanelQuery, selectedSeries } from "./views";

const limits = { from: "2003-01-01", to: "2026-12-18" };
const known = (id: string) => id === "bcra.monetarias.1" || id === "ad.dolar.blue" || id === "bcra.monetarias.27";
const rules = panelRules(() => true, limits);
const fallback: DashboardState = { version: 1, range: { from: "2021-01-01", to: limits.to }, compare: null, widgets: [] };

const panel = (extra: Partial<DashboardState> = {}): DashboardState => ({
  version: 1,
  range: { from: "2020-01-01", to: "2024-12-31" },
  compare: { a: "2023-12-01", b: "2024-12-01" },
  widgets: [
    { id: "w1", kind: "chart", span: 2, series: [{ id: "bcra.monetarias.1" }, { id: "ad.dolar.blue" }], transform: "level", mark: "line" },
    { id: "w2", kind: "stat", span: 1, series: [{ id: "bcra.monetarias.27" }], transform: "yoy", mark: "line" },
  ],
  ...extra,
});

test("isIsoDay accepts a real calendar day and rejects the rest", () => {
  assert.equal(isIsoDay("2024-02-29"), true);
  assert.equal(isIsoDay("2023-02-29"), false);
  assert.equal(isIsoDay("2024-13-01"), false);
  assert.equal(isIsoDay("24-01-01"), false);
  assert.equal(isIsoDay("2024-1-01"), false);
  assert.equal(isIsoDay(""), false);
});

test("a permalink round-trips view, range, comparison, series and widgets", () => {
  const state = panel();
  const search = panelSearch("?utm=x", { view: null, state, published: false }, "es");
  assert.match(search, /desde=2020-01-01/);
  assert.match(search, /hasta=2024-12-31/);
  assert.match(search, /comparar=2023-12-01%2C2024-12-01|comparar=2023-12-01,2024-12-01/);
  assert.match(search, /series=/);
  assert.match(search, /paneles=/);
  assert.match(search, /utm=x/);
  const query = readPanelQuery(search, known);
  assert.equal(query.from, "2020-01-01");
  assert.equal(query.to, "2024-12-31");
  assert.deepEqual(query.compare, { a: "2023-12-01", b: "2024-12-01" });
  assert.deepEqual(query.series, ["bcra.monetarias.1", "ad.dolar.blue", "bcra.monetarias.27"]);
  assert.equal(query.widgets?.length, 2);
  assert.equal(query.widgets?.[1]?.kind, "stat");
  assert.equal(query.widgets?.[1]?.transform, "yoy");
  const restored = applyPanelQuery({ ...fallback, widgets: rules.widgetsOf("overview") }, "overview", search, rules);
  assert.deepEqual(restored.state.range, state.range);
  assert.deepEqual(restored.state.compare, state.compare);
  assert.equal(restored.state.widgets.length, 2);
  assert.deepEqual(selectedSeries(restored.state.widgets), selectedSeries(state.widgets));
});

test("English names are written on /economy and read on both pages", () => {
  const state = panel({ compare: null });
  const english = panelSearch("", { view: "fx", state, published: false }, "en");
  assert.match(english, /view=fx/);
  assert.match(english, /from=2020-01-01/);
  assert.match(english, /to=2024-12-31/);
  assert.doesNotMatch(english, /compare=/);
  const query = readPanelQuery(english, known);
  assert.equal(query.from, "2020-01-01");
  assert.equal(query.to, "2024-12-31");
  const spanish = readPanelQuery("?desde=2020-01-01&hasta=2024-12-31&series=bcra.monetarias.1", known);
  assert.equal(spanish.from, "2020-01-01");
  assert.deepEqual(spanish.series, ["bcra.monetarias.1"]);
});

test("a published view writes a short link, without the widgets parameter", () => {
  const widgets = rules.widgetsOf("fx");
  const state: DashboardState = { version: 1, range: { from: "2021-01-01", to: limits.to }, compare: null, widgets };
  const search = panelSearch("", { view: "fx", state, published: true }, "es");
  assert.match(search, /vista=dolar/);
  assert.doesNotMatch(search, /paneles=/);
  assert.equal(readPanelQuery(search, known).widgets, null);
  const opened = openPanel({ search, hash: "", stored: null }, rules, fallback);
  assert.equal(opened.view, "fx");
  assert.equal(rules.viewOf(opened.state.widgets), "fx");
  assert.deepEqual(
    opened.state.widgets.map((widget) => ({ kind: widget.kind, series: widget.series, transform: widget.transform, mark: widget.mark })),
    widgets.map((widget) => ({ kind: widget.kind, series: widget.series, transform: widget.transform, mark: widget.mark })),
  );
});

test("invalid or unknown values are ignored and do not break the panel", () => {
  const query = readPanelQuery("?desde=ayer&hasta=2024-99-99&comparar=solo-una&series=no existe,bcra.monetarias.1,missing.series&paneles=nope|9|level|line|bcra.monetarias.1;chart|2|level|line|bcra.monetarias.1", (id) => id === "bcra.monetarias.1");
  assert.equal(query.from, null);
  assert.equal(query.to, null);
  assert.equal(query.compare, null);
  assert.deepEqual(query.series, ["bcra.monetarias.1"]);
  assert.equal(query.widgets?.length, 1);
  assert.equal(query.widgets?.[0]?.series[0] && "id" in query.widgets[0].series[0] ? query.widgets[0].series[0].id : null, "bcra.monetarias.1");

  const opened = openPanel({ search: "?vista=no-such&desde=nope&series=@@@", hash: "", stored: null }, rules, fallback);
  assert.equal(opened.view, "overview");
  assert.ok(opened.state.widgets.length > 0);
  assert.equal(opened.state.range.from, fallback.range.from);
});

test("opening with query params restores range, comparison and series over the draft", () => {
  const stored = JSON.stringify({
    version: 1,
    range: { from: "2018-01-01", to: "2019-01-01" },
    compare: null,
    widgets: presetWidgets("overview"),
    view: "overview",
  });
  const search = "?vista=dolar&desde=2022-01-01&hasta=2023-06-01&comparar=2022-06-01,2022-12-01&series=bcra.monetarias.1,ad.dolar.blue";
  const opened = openPanel({ search, hash: "", stored }, rules, fallback);
  assert.equal(opened.state.range.from, "2022-01-01");
  assert.equal(opened.state.range.to, "2023-06-01");
  assert.deepEqual(opened.state.compare, { a: "2022-06-01", b: "2022-12-01" });
  assert.deepEqual(selectedSeries(opened.state.widgets), ["bcra.monetarias.1", "ad.dolar.blue"]);
});

test("dates outside the snapshot are clamped, and a reversed range is ordered", () => {
  const applied = applyPanelQuery(fallback, "overview", "?desde=1990-01-01&hasta=2099-01-01", rules);
  assert.equal(applied.state.range.from, limits.from);
  assert.equal(applied.state.range.to, limits.to);
  const reversed = applyPanelQuery(fallback, "overview", "?from=2024-12-31&to=2020-01-01", rules);
  assert.equal(reversed.state.range.from, "2020-01-01");
  assert.equal(reversed.state.range.to, "2024-12-31");
});

test("hasPanelQuery is true only when a permalink parameter is present", () => {
  assert.equal(hasPanelQuery(""), false);
  assert.equal(hasPanelQuery("?vista=dolar"), false);
  assert.equal(hasPanelQuery("?desde=2020-01-01"), true);
  assert.equal(hasPanelQuery("?series=bcra.monetarias.1"), true);
});

test("combined series survive a widgets round-trip", () => {
  const state = panel({
    widgets: [{ id: "w1", kind: "chart", span: 2, series: [{ op: "ratio", a: "bcra.monetarias.1", b: "ad.dolar.blue" }], transform: "level", mark: "line" }],
    compare: null,
  });
  const search = panelSearch("", { view: null, state, published: false }, "en");
  const query = readPanelQuery(search, known);
  assert.deepEqual(query.widgets?.[0]?.series[0], { op: "ratio", a: "bcra.monetarias.1", b: "ad.dolar.blue" });
});
