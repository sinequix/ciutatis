// Freshness of the economy panel vintage, and of each source in the snapshot.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/app/economy/freshness.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Frequency, SeriesMeta } from "@ciutatis/economy";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  calendarToday,
  groupSourceFreshness,
  lagDays,
  panelFreshness,
  parseIsoDay,
  statusFromLag,
  windowsFor,
} from "./freshness";
import { COPY } from "./lib";

Object.assign(globalThis, { React });
const { FreshnessMark } = await import("./Info");

test("parseIsoDay accepts a calendar day and the date part of a timestamp", () => {
  assert.equal(parseIsoDay("2026-12-18"), "2026-12-18");
  assert.equal(parseIsoDay(" 2026-12-18T10:40:59.189Z "), "2026-12-18");
  assert.equal(parseIsoDay("2026-02-29"), null);
  assert.equal(parseIsoDay("2026-13-01"), null);
  assert.equal(parseIsoDay("hoy"), null);
  assert.equal(parseIsoDay(""), null);
  assert.equal(parseIsoDay(null), null);
  assert.equal(parseIsoDay(undefined), null);
});

test("lagDays is a whole number of days and never NaN", () => {
  assert.equal(lagDays("2026-12-18", "2026-12-27"), 9);
  assert.equal(lagDays("2026-12-27", "2026-12-27"), 0);
  assert.equal(lagDays("2026-12-28", "2026-12-27"), 0);
  assert.equal(lagDays("2026-12-18T00:00:00Z", "2026-12-19"), 1);
  assert.equal(lagDays("nope", "2026-12-27"), null);
  assert.equal(lagDays("2026-12-18", "ayer"), null);
  assert.equal(lagDays(null, "2026-12-27"), null);
  assert.equal(lagDays("2026-12-18", null), null);
  assert.equal(Number.isNaN(lagDays("bad", "also-bad") as unknown as number), false);
});

test("statusFromLag maps the three panel states and unknown", () => {
  assert.equal(statusFromLag(0, 2, 7), "current");
  assert.equal(statusFromLag(2, 2, 7), "current");
  assert.equal(statusFromLag(3, 2, 7), "pending");
  assert.equal(statusFromLag(7, 2, 7), "pending");
  assert.equal(statusFromLag(8, 2, 7), "stale");
  assert.equal(statusFromLag(null, 2, 7), "unknown");
  assert.equal(statusFromLag(Number.NaN, 2, 7), "unknown");
});

test("panelFreshness uses the vintage against today", () => {
  assert.deepEqual(panelFreshness("2026-12-26", "2026-12-27"), {
    vintage: "2026-12-26",
    today: "2026-12-27",
    lagDays: 1,
    status: "current",
  });
  assert.equal(panelFreshness("2026-12-22", "2026-12-27").status, "pending");
  assert.equal(panelFreshness("2026-12-18", "2026-12-27").status, "stale");
  assert.equal(panelFreshness("2026-12-18", "2026-12-27").lagDays, 9);
  assert.deepEqual(panelFreshness("ayer", "2026-12-27"), {
    vintage: null,
    today: "2026-12-27",
    lagDays: null,
    status: "unknown",
  });
  assert.equal(panelFreshness(null, "nope").status, "unknown");
});

test("calendarToday writes a local ISO day and ignores an invalid Date", () => {
  assert.equal(calendarToday(new Date(2026, 11, 27, 15, 0, 0)), "2026-12-27");
  assert.match(calendarToday(new Date("invalid")), /^\d{4}-\d{2}-\d{2}$/);
});

test("windowsFor is wider for slower frequencies", () => {
  assert.deepEqual(windowsFor("D"), { currentMax: 3, pendingMax: 7 });
  assert.ok(windowsFor("M").pendingMax > windowsFor("D").pendingMax);
  assert.ok(windowsFor("A").pendingMax > windowsFor("Q").pendingMax);
  assert.deepEqual(windowsFor(null), { currentMax: 2, pendingMax: 7 });
});

function meta(partial: Partial<SeriesMeta> & Pick<SeriesMeta, "id" | "sourceId" | "publisher" | "frequency">): SeriesMeta {
  return {
    sourceKey: partial.id,
    title: partial.id,
    unit: "u",
    formula: "",
    methodology: "",
    group: "fx",
    role: "published",
    license: "",
    termsUrl: "https://example.test/terms",
    datasetUrl: "https://example.test/data",
    ...partial,
  };
}

function fakeIndex(rows: Array<{ meta: SeriesMeta; last: string | null }>) {
  const series = rows.map((row) => row.meta);
  const last = new Map(rows.map((row) => [row.meta.id, row.last]));
  return {
    list: () => series,
    has: (id: string) => last.get(id) != null,
    bounds: (id: string) => {
      const day = last.get(id);
      if (!day) return null;
      const n = Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
      return Number.isFinite(n) ? { from: n, to: n } : null;
    },
  };
}

test("groupSourceFreshness counts series, keeps the latest observation and splits datos.gob.ar by publisher", () => {
  const index = fakeIndex([
    { meta: meta({ id: "bcra.1", sourceId: "bcra-monetarias", publisher: "Banco Central de la República Argentina", frequency: "D" }), last: "2026-12-24" },
    { meta: meta({ id: "bcra.2", sourceId: "bcra-monetarias", publisher: "Banco Central de la República Argentina", frequency: "M" }), last: "2026-11-01" },
    { meta: meta({ id: "sspm.indec", sourceId: "datosgobar-series", publisher: "INDEC, vía SSPM", frequency: "M" }), last: "2026-10-01" },
    { meta: meta({ id: "sspm.mecon", sourceId: "datosgobar-series", publisher: "Subsecretaría de Programación Macroeconómica", frequency: "M" }), last: "2026-08-01" },
    { meta: meta({ id: "imf.1", sourceId: "imf-datamapper", publisher: "International Monetary Fund", frequency: "A" }), last: "2026-01-01" },
    { meta: meta({ id: "wb.1", sourceId: "world-bank", publisher: "World Bank", frequency: "A" }), last: "2024-01-01" },
    { meta: meta({ id: "ad.1", sourceId: "argentinadatos", publisher: "ArgentinaDatos", frequency: "D" }), last: "2026-12-26" },
    { meta: meta({ id: "empty", sourceId: "bcra-cambiarias", publisher: "Banco Central de la República Argentina", frequency: "D" }), last: null },
  ]);
  const rows = groupSourceFreshness(index, "2026-12-27", [{ sourceId: "bcra-monetarias", ok: true, detail: "", rows: 2 }]);
  const byKey = Object.fromEntries(rows.map((row) => [row.key, row]));

  assert.equal(byKey["bcra-monetarias"]?.seriesCount, 2);
  assert.equal(byKey["bcra-monetarias"]?.lastObserved, "2026-12-24");
  assert.equal(byKey["bcra-monetarias"]?.lagDays, 3);
  assert.equal(byKey["bcra-monetarias"]?.status, "current");
  assert.equal(byKey["bcra-monetarias"]?.runOk, true);
  assert.match(byKey["bcra-monetarias"]?.url ?? "", /^https:\/\/api\.bcra\.gob\.ar\//);

  assert.equal(byKey["datosgobar-series:INDEC, vía SSPM"]?.seriesCount, 1);
  assert.equal(byKey["datosgobar-series:INDEC, vía SSPM"]?.lastObserved, "2026-10-01");
  assert.equal(byKey["datosgobar-series:Subsecretaría de Programación Macroeconómica"]?.lastObserved, "2026-08-01");
  assert.match(byKey["datosgobar-series:INDEC, vía SSPM"]?.url ?? "", /datos\.gob\.ar/);

  assert.equal(byKey["imf-datamapper"]?.status, "current");
  assert.equal(byKey["world-bank"]?.frequency, "A");
  assert.equal(byKey["argentinadatos"]?.unofficial, true);
  assert.equal(byKey["bcra-cambiarias"], undefined);

  assert.equal(rows.at(-1)?.unofficial, true);
});

test("groupSourceFreshness marks a source unknown when its last day cannot be read", () => {
  const broken = {
    list: () => [meta({ id: "x", sourceId: "bcra-monetarias", publisher: "BCRA", frequency: "D" as Frequency })],
    has: () => true,
    bounds: () => ({ from: Number.NaN, to: Number.NaN }),
  };
  const [row] = groupSourceFreshness(broken, "2026-12-27");
  assert.equal(row?.lastObserved, null);
  assert.equal(row?.lagDays, null);
  assert.equal(row?.status, "unknown");
});

test("FreshnessMark writes the vintage, the lag and the state, and never NaN", () => {
  const current = renderToStaticMarkup(React.createElement(FreshnessMark, { freshness: panelFreshness("2026-12-26", "2026-12-27"), t: COPY.es, locale: "es" }));
  assert.match(current, /Corte/);
  assert.match(current, /1 día de atraso/);
  assert.match(current, /Al día/);
  assert.doesNotMatch(current, /NaN/);

  const stale = renderToStaticMarkup(React.createElement(FreshnessMark, { freshness: panelFreshness("2026-12-18", "2026-12-27"), t: COPY.es, locale: "es" }));
  assert.match(stale, /9 días de atraso/);
  assert.match(stale, /Atrasado/);

  const unknown = renderToStaticMarkup(React.createElement(FreshnessMark, { freshness: panelFreshness("ayer", "hoy"), t: COPY.en, locale: "en" }));
  assert.match(unknown, /lag unknown/);
  assert.match(unknown, /No date/);
  assert.doesNotMatch(unknown, /NaN/);
});

test("groupSourceFreshness with an invalid today never yields NaN lag", () => {
  const index = fakeIndex([
    { meta: meta({ id: "bcra.1", sourceId: "bcra-monetarias", publisher: "BCRA", frequency: "D" }), last: "2026-12-24" },
  ]);
  const [row] = groupSourceFreshness(index, "hoy");
  assert.equal(row?.lagDays, null);
  assert.equal(row?.status, "unknown");
});

test("groupSourceFreshness uses the last observation on or before today, not a later forecast", () => {
  const observed = Math.round(Date.parse("2026-01-01T00:00:00Z") / 86_400_000);
  const forecast = Math.round(Date.parse("2031-01-01T00:00:00Z") / 86_400_000);
  const index = {
    list: () => [meta({ id: "imf.1", sourceId: "imf-datamapper", publisher: "International Monetary Fund", frequency: "A" as Frequency })],
    has: () => true,
    bounds: () => ({ from: observed, to: forecast }),
    at: (_id: string, day: number) => (day >= observed ? { day: observed, value: 1 } : null),
  };
  const [row] = groupSourceFreshness(index, "2026-12-27");
  assert.equal(row?.lastObserved, "2026-01-01");
  assert.equal(row?.lagDays, 360);
  assert.equal(row?.status, "current");
  assert.doesNotMatch(String(row?.lagDays), /NaN/);
});
