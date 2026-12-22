import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PUBLISHED_SERIES, RESTRICTED_SERIES } from "./catalog.js";
import { PRESET_IDS, applyActions, presetWidgets, type DashboardState, type WidgetDraft } from "./dashboard.js";
import { NOTHING_DROPPED, checkDashboard, endsAtLatest, followLatest, lostSomething, restrictedSeriesIn } from "./saved.js";

const published = new Set(PUBLISHED_SERIES.map((series) => series.id));
const known = (id: string) => published.has(id);
const [first, second] = PUBLISHED_SERIES.map((series) => series.id);
const secret = RESTRICTED_SERIES[0]!.id;

const empty: DashboardState = { version: 1, range: { from: "2024-01-01", to: "2026-12-18" }, compare: null, widgets: [] };
const withWidgets = (widgets: WidgetDraft[]): DashboardState => applyActions(empty, [{ type: "replaceWidgets", widgets }]);

describe("a panel that is checked before it is stored", () => {
  it("loses nothing when the page built it", () => {
    for (const preset of PRESET_IDS) {
      const state = withWidgets(presetWidgets(preset));
      // The debt view uses series of a dataset that is in the snapshot and not in this catalog,
      // so whoever checks a real panel has to know the series of the snapshot.
      const checked = checkDashboard(JSON.parse(JSON.stringify(state)), (id) => !RESTRICTED_SERIES.some((series) => series.id === id));
      assert.deepEqual(checked?.dropped, NOTHING_DROPPED, preset);
      assert.deepEqual(checked?.state, JSON.parse(JSON.stringify(state)), preset);
    }
  });

  it("does not depend on the order of the keys", () => {
    const state = withWidgets([{ kind: "chart", series: [{ id: first! }] }]);
    const turned = { ...state, widgets: state.widgets.map((widget) => Object.fromEntries(Object.entries(widget).reverse())) };
    assert.equal(lostSomething(checkDashboard(turned, known)!.dropped), false);
  });

  it("counts the widgets that go, also those past the most a panel holds", () => {
    const state = withWidgets([{ kind: "chart", series: [{ id: first! }] }, { kind: "chart", series: [{ id: second! }] }]);
    const gone = { ...state, widgets: [...state.widgets, { ...state.widgets[0], id: "w9", series: [{ id: "no.such-series" }] }, { kind: "hologram" }] };
    assert.deepEqual(checkDashboard(gone, known)?.dropped, { widgets: 2, changed: 0, compare: false });
    const many = { ...state, widgets: Array.from({ length: 30 }, () => state.widgets[0]) };
    assert.equal(checkDashboard(many, known)?.dropped.widgets, 6);
  });

  it("counts the widgets that stay without a part: a series, or a setting it does not know", () => {
    const state = withWidgets([{ kind: "chart", series: [{ id: first! }] }]);
    const widget = state.widgets[0]!;
    const series = { ...state, widgets: [{ ...widget, series: [{ id: first }, { id: "no.such-series" }] }] };
    assert.deepEqual(checkDashboard(series, known)?.dropped, { widgets: 0, changed: 1, compare: false });
    // A page newer than the worker sends something the worker has never heard of. It has to say so.
    const newer = { ...state, widgets: [{ ...widget, sparkles: true }] };
    assert.deepEqual(checkDashboard(newer, known)?.dropped, { widgets: 0, changed: 1, compare: false });
  });

  it("says when the comparison lost a date", () => {
    const five = { a: "2024-01-01", b: "2024-02-01", more: ["2024-03-01", "2024-04-01", "2024-05-01"] };
    assert.equal(checkDashboard({ ...empty, compare: five }, known)?.dropped.compare, true);
    assert.equal(checkDashboard({ ...empty, compare: { a: "yesterday", b: "today" } }, known)?.dropped.compare, true);
    assert.equal(checkDashboard({ ...empty, compare: { a: "2024-01-01", b: "2024-02-01" } }, known)?.dropped.compare, false);
  });

  it("is null when it is not a panel", () => {
    for (const value of [null, 3, "panel", [], {}, { range: { from: "x", to: "y" } }]) assert.equal(checkDashboard(value, known), null);
  });
});

describe("the series that are never stored", () => {
  const places: Record<string, unknown> = {
    "a series": { series: [{ id: secret }] },
    "an operation": { series: [{ op: "ratio", a: first, b: secret }] },
    "a formula": { series: [{ expr: `${first} / ${secret}` }] },
    "a formula that does not parse": { series: [{ expr: `((${secret}` }] },
    "a layer": { series: [{ id: first }], layers: [{ kind: "line", ref: { id: secret } }] },
    "the edge of a band": { layers: [{ kind: "band", lower: { id: first }, upper: { id: secret } }] },
    "a key nobody knows": { future: { deep: [{ id: secret }] } },
  };
  for (const [place, widget] of Object.entries(places)) {
    it(`are found in ${place}`, () => {
      assert.ok(restrictedSeriesIn({ ...empty, widgets: [{ kind: "chart", ...(widget as object) }] }).includes(secret));
    });
  }

  it("covers every one of them", () => {
    for (const series of RESTRICTED_SERIES) assert.ok(restrictedSeriesIn({ widgets: [{ series: [{ id: series.id }] }] }).includes(series.id));
  });

  it("are not found in a title, or in a panel of published series", () => {
    assert.deepEqual(restrictedSeriesIn({ widgets: [{ title: secret, series: [{ id: first }] }] }), []);
    assert.deepEqual(restrictedSeriesIn({ widgets: PUBLISHED_SERIES.map((series) => ({ series: [{ id: series.id }] })) }), []);
  });

  it("are found under a title that is not a text", () => {
    assert.ok(restrictedSeriesIn({ title: { id: secret } }).includes(secret));
  });
});

describe("a panel that follows the data", () => {
  const saved: DashboardState = { ...empty, range: { from: "2024-01-01", to: "2026-12-18" } };

  it("follows when its range ends at the last published date", () => {
    assert.equal(endsAtLatest(saved, "2026-12-18"), true);
    assert.equal(endsAtLatest(saved, "2026-12-19"), false);
  });

  it("ends at the last published date of the day it is opened, and starts where it did", () => {
    assert.deepEqual(followLatest(saved, true, "2027-02-03").range, { from: "2024-01-01", to: "2027-02-03" });
  });

  it("stays as it was saved when it does not follow", () => {
    assert.equal(followLatest(saved, false, "2027-02-03"), saved);
  });

  it("never moves its end back", () => {
    assert.equal(followLatest(saved, true, "2026-12-18"), saved);
    assert.equal(followLatest(saved, true, "2026-12-01"), saved);
  });
});
