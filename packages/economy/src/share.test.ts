import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { BOND_YIELD_SERIES } from "./bonds.js";
import { RESTRICTED_SERIES, SOURCES } from "./catalog.js";
import { PRESET_IDS, SERIES, applyActions, presetWidgets, type DashboardState, type SeriesRef, type WidgetDraft } from "./dashboard.js";
import { purchaseVersusStock, purchasesOff, rebaseRealExchangeRate, reservesBridge } from "./derive.js";
import { IndexedStore, SeriesIndex } from "./pack.js";
import {
  SHARE_TERMS,
  cleanLine,
  freezeSeries,
  hasAddress,
  isHandle,
  isOnlyReservedName,
  isShareable,
  planShare,
  reservedHandle,
  shareTerms,
  signsAsReserved,
  usesReservedName,
  widgetSeriesIds,
  writtenIn,
} from "./share.js";
import { DEFINITION_GROUPS, type ObservationQuery, type PackedSnapshot } from "./types.js";

const packed = JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")) as PackedSnapshot;
const sources = new Map(packed.series.map((series) => [series.id, series.sourceId]));
const sourceOf = (id: string) => sources.get(id);

const empty: DashboardState = { version: 1, range: { from: "2024-01-01", to: "2026-12-18" }, compare: null, widgets: [] };
const withWidgets = (widgets: WidgetDraft[]): DashboardState => applyActions(empty, [{ type: "replaceWidgets", widgets }]);
const chart = (...series: SeriesRef[]): WidgetDraft => ({ kind: "chart", series });

const IMF = packed.series.find((series) => series.sourceId === "imf-datamapper")!.id;
const RELAYED = packed.series.find((series) => series.sourceId === "data912")!.id;
const INDEX = packed.series.find((series) => series.sourceId === "calc-panel-lider")!.id;
const secret = RESTRICTED_SERIES[0]!;

describe("what each source lets us spread", () => {
  it("has a line for every source of the catalog and of the data file", () => {
    for (const id of [...SOURCES.map((source) => source.id), ...packed.series.map((series) => series.sourceId), ...BOND_YIELD_SERIES.map((series) => series.sourceId)]) {
      assert.ok(Object.hasOwn(SHARE_TERMS, id), id);
    }
  });

  it("refuses a source without a line, whatever its name", () => {
    for (const id of ["a-new-source", "", "constructor", "__proto__"]) assert.equal(isShareable({ sourceId: id }), false, id);
  });

  it("keeps in the IMF, the relay of quotes, what is calculated from it, and BYMA", () => {
    for (const id of ["imf-datamapper", "data912", "calc-panel-lider", "calc-bond-yield"]) assert.equal(shareTerms(id), "refused", id);
    for (const series of RESTRICTED_SERIES) assert.equal(shareTerms(series.sourceId), "never", series.id);
  });
});

describe("a panel that is going to be published", () => {
  it("leaves out whole a widget with a series that cannot go, wherever the series is", () => {
    const good = { id: SERIES.reserves };
    const refused: Array<[string, WidgetDraft]> = [
      ["alone", chart({ id: RELAYED })],
      ["beside another", chart(good, { id: RELAYED })],
      ["in an operation", chart({ op: "ratio", a: SERIES.reserves, b: RELAYED })],
      ["in a formula", chart({ expr: `[${SERIES.reserves}] / [${RELAYED}]` })],
      ["in a line over it", { ...chart(good), layers: [{ type: "line", ref: { id: RELAYED } }] }],
      ["in a band over it", { ...chart(good), layers: [{ type: "band", lower: good, upper: { id: RELAYED } }] }],
      ["the IMF", chart({ id: IMF })],
      ["the index", { kind: "stat", series: [{ id: INDEX }] }],
      ["a yield, which the file does not describe", chart({ id: BOND_YIELD_SERIES[0]!.id })],
    ];
    for (const [name, widget] of refused) {
      const state = withWidgets([widget, chart(good)]);
      assert.equal(state.widgets.length, 2, name);
      const plan = planShare(state, sourceOf);
      assert.deepEqual(plan.state.widgets, [state.widgets[1]], name);
      assert.deepEqual(plan.seriesIds, [SERIES.reserves], name);
      assert.equal(plan.leftOut.length, 1, name);
      assert.equal(plan.leftOut[0]!.id, state.widgets[0]!.id, name);
      assert.equal(plan.leftOut[0]!.reason, "terms", name);
      assert.equal(plan.leftOut[0]!.sourceIds.length, 1, name);
    }
  });

  it("never lets a BYMA series out, not even when the caller says it is another source's", () => {
    for (const series of RESTRICTED_SERIES) {
      const state = withWidgets([chart({ id: series.id })]);
      for (const plan of [planShare(state, sourceOf), planShare(state, () => "world-bank")]) {
        assert.deepEqual(plan.state.widgets, []);
        assert.deepEqual(plan.seriesIds, []);
        assert.equal(plan.leftOut[0]!.reason, "private");
      }
    }
  });

  it("leaves out what keeps no date, and the list of sources", () => {
    const plan = planShare(withWidgets([{ kind: "auctions" }, { kind: "maturities" }, { kind: "sources" }]), sourceOf);
    assert.deepEqual(plan.leftOut.map((item) => item.reason), ["undated", "undated", "listed"]);
    assert.deepEqual(plan.state.widgets, []);
  });

  it("publishes a table of definitions and says how many of its numbers do not go", () => {
    const without: string[] = [];
    for (const group of DEFINITION_GROUPS) {
      const state = withWidgets([{ kind: "definitions", group }]);
      const plan = planShare(state, sourceOf);
      assert.equal(plan.state.widgets.length, 1, group);
      const rows = widgetSeriesIds(state.widgets[0]!).filter((id) => !isShareable({ sourceId: sourceOf(id) ?? "unknown" }));
      assert.equal(plan.leftOut[0]?.rows ?? 0, rows.length, group);
      for (const id of rows) assert.ok(!plan.seriesIds.includes(id), id);
      without.push(...rows);
    }
    assert.ok(without.length > 0);
  });

  it("names the sources it uses, and says when one is not official", () => {
    const official = planShare(withWidgets([chart({ id: SERIES.reserves })]), sourceOf);
    assert.deepEqual(official.sourceIds, ["bcra-monetarias"]);
    assert.equal(official.hasUnofficial, false);
    const relayed = planShare(withWidgets([chart({ id: SERIES.blue })]), sourceOf);
    assert.deepEqual(relayed.sourceIds, ["argentinadatos"]);
    assert.equal(relayed.hasUnofficial, true);
  });
});

describe("the numbers of a photo", () => {
  it("are the ones its widgets read and no others, for every view", () => {
    for (const preset of PRESET_IDS) {
      const plan = planShare(withWidgets(presetWidgets(preset)), sourceOf);
      const frozen = freezeSeries(packed, new Set(plan.seriesIds));
      assert.deepEqual(frozen.data.map((item) => item.id).sort(), plan.seriesIds, preset);
      assert.deepEqual(frozen.series.map((item) => item.id).sort(), plan.seriesIds, preset);
      assert.equal(frozen.vintage, packed.vintage);
      assert.deepEqual(frozen.runs, []);
      for (const id of plan.seriesIds) assert.deepEqual(frozen.data.find((item) => item.id === id), packed.data.find((item) => item.id === id));
    }
  });

  it("do not take a series that cannot go, whoever asks", () => {
    assert.throws(() => freezeSeries(packed, new Set([RELAYED])));
    assert.throws(() => freezeSeries({ ...packed, series: [...packed.series, secret], data: [...packed.data, { id: secret.id, t: [1], v: [1] }] }, new Set([secret.id])));
    assert.throws(() => freezeSeries({ ...packed, data: [...packed.data, { id: "no.source", t: [1], v: [1] }] }, new Set(["no.source"])));
  });

  it("are all that the calculated widgets ask for", async () => {
    class Watched extends IndexedStore {
      asked = new Set<string>();
      override async observations(query: ObservationQuery) {
        for (const id of query.seriesIds) this.asked.add(id);
        return super.observations(query);
      }
    }
    const runs: Array<[WidgetDraft, (store: Watched) => Promise<unknown>]> = [
      [{ kind: "bridge" }, (store) => reservesBridge(store, "2026-12-16")],
      [{ kind: "flows" }, (store) => purchaseVersusStock(store, "2026-01-01", "2026-12-16")],
      [{ kind: "simulation", simulation: { kind: "fx-rebase", baseYear: 2015 } }, (store) => rebaseRealExchangeRate(store, 2015)],
      [{ kind: "simulation", simulation: { kind: "reserve-purchases-off", from: "2026-01-01" } }, (store) => purchasesOff(store, "2026-01-01")],
    ];
    for (const [draft, run] of runs) {
      const ids = widgetSeriesIds(withWidgets([draft]).widgets[0]!);
      const whole = await run(new Watched(new SeriesIndex(packed)));
      const store = new Watched(new SeriesIndex(freezeSeries(packed, new Set(ids))));
      assert.deepEqual(await run(store), whole, draft.kind);
      for (const id of store.asked) assert.ok(ids.includes(id), `${draft.kind} reads ${id}`);
    }
  });
});

describe("what a person writes", () => {
  it("cannot have an address in it", () => {
    for (const text of ["mirá https://x.test/a", "www.ejemplo", "entrá a ejemplo.com", "EJEMPLO.COM.AR", "ejemplo．com", "bit.ly/abc", "t.me/canal", "escribime a ana@ejemplo.es", "ejem\u200bplo.com", "(ejemplo.net)"]) {
      assert.equal(hasAddress(text), true, text);
    }
    for (const text of ["Reservas del BCRA: dos años en un gráfico", "Subió 3.5 % en EE.UU.", "Pasaron de 32.257 a 50.251 millones.", "Bajó.El resto no", "S.A. y Cía.", "IPC/tipo de cambio", "¿Y ahora?...", "a las 10:30"]) {
      assert.equal(hasAddress(text), false, text);
    }
  });

  it("can be about an institution and cannot sign as one", () => {
    for (const name of ["BCRA", "Prensa BCRA", "Índec", "Ministerio de Economía", "ｂｃｒａ", "Ciu\u200btatis", "Banco  Central"]) assert.equal(usesReservedName(name), true, name);
    for (const name of ["Ana Pérez", "Administración"]) assert.equal(usesReservedName(name), false, name);
    for (const title of ["BCRA", "El INDEC: comunicado", "Ciutatis — informe", "Informe por el Ministerio de Economía"]) assert.equal(signsAsReserved(title), true, title);
    for (const title of ["Reservas del BCRA: dos años en un gráfico", "Qué mide el INDEC", "BCRA y Tesoro, las cuentas"]) assert.equal(signsAsReserved(title), false, title);
  });

  it("does not hide a reserved name behind a separator, another word or a letter that looks the same", () => {
    // The first letters of the third row are Cyrillic, and those of the fourth are Greek.
    const hidden = [
      ...["BCRAoficial", "PrensaBCRA", "Banco-Central", "B.C.R.A.", "B C R A", "I_N_D_E_C", "Banco · Central", "MinisterioDeEconomía"],
      ...["BCR\u034fA", "BC\u3164RA", "ʙᴄʀᴀ", "1NDEC", "lNDEC", "C1utat1s"],
      ...["ВСRА", "ІNDЕС", "\u0421iutatis", "Вanco Сentral"],
      ...["ΒCRΑ", "ΙΝDΕC", "Βanco Central", "Μinisterio de Obras"],
    ];
    for (const name of hidden) assert.equal(usesReservedName(name), true, name);
    for (const name of hidden) assert.equal(signsAsReserved(`Publicado por ${name}`), true, name);
    // Words and names of people that only have the letters in a row.
    for (const name of ["Martín de Cabo", "Joaquín de Castro", "Indeciso", "Indecisión y mercado", "Ministra Pérez", "Abc Rama", "Δημήτρης", "Иван Петров"]) {
      assert.equal(usesReservedName(name), false, name);
      assert.equal(signsAsReserved(`Publicado por ${name}`), false, name);
    }
    for (const text of ["Datos según el INDEC", "Reservas brutas, BCRA", "Fuente: BCRA", "Medidas por Martín de Cabo", "Gasto por ministerio", "Gasto por ministerio, 2025", "Spending by ministry","La inflación que mide el Índec por mes"]) assert.equal(signsAsReserved(text), false, text);
  });

  it("inside a panel can name its source in any way, and cannot be only the name", () => {
    for (const text of ["BCRA", "El INDEC", "by the Central Bank", "Por el BCRA.", "«Ciutatis»", "B.C.R.A.", "ВСRА", "BCRAoficial", "Ministerio"]) assert.equal(isOnlyReservedName(text), true, text);
    for (const text of ["INDEC: IPC mensual", "BCRA - reservas", "Dólares comprados por el BCRA", "Reservas del BCRA", "Fuente: BCRA", "Por ministerio", "By ministry", "Indeciso", ""]) assert.equal(isOnlyReservedName(text), false, text);
  });

  it("goes out of a panel clean, wherever it is", () => {
    const dirty = "Do\u202elar\n\tof\u200bicial\u3164";
    const state: DashboardState = {
      ...empty,
      widgets: [
        {
          ...withWidgets([chart({ id: SERIES.reserves })]).widgets[0]!,
          title: dirty,
          series: [{ op: "ratio", a: SERIES.reserves, b: SERIES.base, label: dirty }],
          layers: [
            { type: "line", ref: { expr: `[${SERIES.reserves}] * 2`, label: dirty }, label: dirty },
            { type: "band", lower: { id: SERIES.reserves }, upper: { op: "sum", a: SERIES.reserves, b: SERIES.base, label: dirty }, label: "\u200b\u2060" },
            { type: "note", at: "2025-01-01", text: dirty },
            { type: "note", at: "2025-01-01", text: "\u200b" },
          ],
        },
      ],
    };
    const out = planShare(state, sourceOf).state;
    assert.deepEqual(writtenIn(out), [{ id: out.widgets[0]!.id, text: "Dolar oficial" }]);
    assert.equal(JSON.stringify(out).split('"Dolar oficial"').length - 1, 6);
    // What has nothing left to read is as if it had never been written.
    assert.deepEqual(out.widgets[0]!.layers!.map((layer) => [layer.type, "label" in layer]), [["line", true], ["band", false], ["note", false]]);
    assert.equal(state.widgets[0]!.title, dirty);
  });

  it("has a handle nobody mistakes", () => {
    for (const handle of ["ana_perez", "abc", "a".repeat(30)]) assert.ok(isHandle(handle) && !reservedHandle(handle), handle);
    for (const handle of ["ab", "a".repeat(31), "Ana", "ana perez", "ana.perez", "аna"]) assert.equal(isHandle(handle), false, handle);
    for (const handle of ["bcra", "b_c_r_a", "bcra_oficial", "elministerio", "banco_central"]) assert.equal(reservedHandle(handle), true, handle);
  });

  it("is one line without characters that hide", () => {
    assert.equal(cleanLine("  Reservas\n\ty \u202Edólar\u200b  "), "Reservas y dólar");
  });

  it("is looked for in every place of a panel", () => {
    const state = withWidgets([
      {
        ...chart({ op: "ratio", a: SERIES.reserves, b: SERIES.base, label: "uno" }),
        title: "dos",
        layers: [
          { type: "line", ref: { expr: `[${SERIES.reserves}] * 2`, label: "tres" }, label: "cuatro" },
          { type: "band", lower: { id: SERIES.reserves }, upper: { op: "sum", a: SERIES.reserves, b: SERIES.base, label: "cinco" }, label: "seis" },
          { type: "rule", value: 1, label: "siete" },
          { type: "note", at: "2025-01-01", text: "ocho" },
        ],
      },
    ]);
    assert.deepEqual(writtenIn(state).map((item) => item.text).sort(), ["cinco", "cuatro", "dos", "ocho", "seis", "siete", "tres", "uno"]);
    const two = withWidgets([{ ...chart({ id: SERIES.reserves }), title: "uno" }, { ...chart({ id: SERIES.reserves }), title: "dos" }]);
    assert.deepEqual(writtenIn(two), two.widgets.map((widget) => ({ id: widget.id, text: widget.title })));
  });

  it("lets every view of the site through", () => {
    for (const preset of PRESET_IDS) {
      for (const { text } of writtenIn(withWidgets(presetWidgets(preset)))) {
        assert.equal(hasAddress(text), false, text);
        assert.equal(isOnlyReservedName(text), false, text);
      }
    }
  });
});
