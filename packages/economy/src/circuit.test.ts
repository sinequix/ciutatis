import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { assist } from "./assistant.js";
import { PUBLISHED_SERIES } from "./catalog.js";
import { FLOW_IDS, type DashboardState } from "./dashboard.js";
import { CIRCUIT_ORDER, FLOW_SPECS, buildFlow, flowSeriesIds, layoutCircuit, traceFlow, type FlowGraph } from "./flows.js";
import { SeriesIndex, dayNumber } from "./pack.js";
import type { PackedSnapshot } from "./types.js";

const packed = JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8")) as PackedSnapshot;
const index = new SeriesIndex(packed);
const RANGES = [
  { from: "2025-01-01", to: "2025-12-31" },
  { from: "2016-01-01", to: "2026-12-31" },
];
const range = RANGES[0] as { from: string; to: string };

/** The sum of a series over the range, read straight from the snapshot columns and not through the builder. */
function sumOf(id: string, from: string, to: string): number | null {
  const meta = index.get(id);
  const column = index.column(id);
  if (!meta || !column) return null;
  const fromDay = dayNumber(from);
  const toDay = dayNumber(to);
  let total = 0;
  let count = 0;
  for (let at = 0; at < column.days.length; at += 1) {
    const day = column.days[at] as number;
    // A daily flow counts the days after the first one, a monthly flow every month dated inside the range.
    const inside = meta.frequency === "D" ? day > fromDay && day <= toDay : day >= fromDay && day <= toDay;
    if (!inside) continue;
    total += column.values[at] as number;
    count += 1;
  }
  return count > 0 ? total : null;
}

/** Every series the four one-hop flows read, with the ledger it belongs to. */
function ledgerOf(): Map<string, string> {
  const owner = new Map<string, string>();
  for (const [flow, spec] of Object.entries(FLOW_SPECS)) {
    const lines = spec.type === "balance" ? [...spec.factors] : [...spec.receipts, ...spec.payments, ...(spec.below ? [spec.below] : [])];
    for (const line of lines) for (const id of Array.isArray(line.series) ? line.series : [line.series]) owner.set(id, flow);
    if (spec.type === "balance") owner.set(spec.stock.series, flow);
    else if (spec.balance) owner.set(spec.balance, flow);
  }
  return owner;
}

const incoming = (graph: FlowGraph, id: string) => graph.links.filter((link) => link.target === id).reduce((sum, link) => sum + link.value, 0);
const outgoing = (graph: FlowGraph, id: string) => graph.links.filter((link) => link.source === id).reduce((sum, link) => sum + link.value, 0);

describe("the money map", () => {
  it("is one of the flows and every series it reads is published and in the snapshot", () => {
    assert.ok((FLOW_IDS as readonly string[]).includes("circuit"));
    const owner = ledgerOf();
    const ids = flowSeriesIds("circuit");
    assert.ok(ids.length > 0);
    for (const id of ids) {
      assert.ok(PUBLISHED_SERIES.some((item) => item.id === id), id);
      assert.ok(index.has(id), id);
      // No new data source: each one is already read by one of the four ledgers.
      assert.ok(owner.has(id), id);
    }
  });

  it("gives every link the amount of the series it reads, added over the range", () => {
    for (const span of RANGES) {
      const graph = buildFlow(index, "circuit", span, "es");
      assert.deepEqual(graph.missing, [], `${span.from}`);
      const published = graph.links.filter((link) => !link.remainder);
      assert.ok(published.length > 15);
      const [base, reserves] = [FLOW_SPECS["monetary-base"], FLOW_SPECS.reserves].map((spec) => (spec.type === "balance" ? spec.stock.series : ""));
      for (const link of published) {
        const ids = link.seriesIds ?? [];
        assert.ok(ids.length > 0, `${link.id}`);
        if (link.id === "base.delta" || link.id === "reserves.delta") {
          const stock = link.id === "base.delta" ? base : reserves;
          const column = index.column(stock);
          assert.ok(column);
          const at = (day: number) => {
            let found = Number.NaN;
            for (let position = 0; position < column.days.length; position += 1) if ((column.days[position] as number) <= day) found = column.values[position] as number;
            return found;
          };
          const change = at(dayNumber(span.to)) - at(dayNumber(span.from));
          assert.ok(Math.abs(link.value - Math.abs(change)) <= 1e-6 * Math.max(1, Math.abs(change)), `${link.id}`);
          continue;
        }
        const expected = ids.reduce((sum, id) => sum + (sumOf(id, span.from, span.to) ?? 0), 0);
        assert.ok(Math.abs(link.value - Math.abs(expected)) <= 1e-6 * Math.max(1, Math.abs(expected)), `${link.id}: ${link.value} vs ${expected}`);
      }
    }
  });

  it("balances every central account with its remainder, and a remainder is only a remainder", () => {
    for (const span of RANGES) {
      const graph = buildFlow(index, "circuit", span, "es");
      for (const account of ["treasury", "bcra", "reserves"]) {
        const into = incoming(graph, account);
        const out = outgoing(graph, account);
        assert.ok(into > 0 && out > 0, `${account} ${span.from}`);
        // A gap under half a million rounds to zero in the figures and gets no remainder of its own.
        assert.ok(Math.abs(into - out) <= Math.max(0.5, 1e-6 * Math.max(into, out)), `${account} ${span.from}: ${into} vs ${out}`);
      }
      const roles = new Map(graph.nodes.map((node) => [node.id, node.role]));
      for (const link of graph.links.filter((item) => item.remainder)) {
        const ends = [roles.get(link.source), roles.get(link.target)];
        assert.ok(ends.includes("remainder"), `${link.id}`);
        assert.deepEqual(link.seriesIds, [], `${link.id}`);
      }
      // A remainder node is only joined to the account it closes, and never to another remainder.
      for (const node of graph.nodes.filter((item) => item.role === "remainder")) {
        const touching = graph.links.filter((link) => link.source === node.id || link.target === node.id);
        assert.equal(touching.length, 1, node.id);
      }
    }
  });

  it("keeps pesos and dollars apart: no link, node or scale crosses between them", () => {
    const graph = buildFlow(index, "circuit", range, "en");
    const unitOf = new Map(graph.nodes.map((node) => [node.id, node.unit]));
    for (const link of graph.links) {
      assert.ok(link.unit === "ARS" || link.unit === "USD", `${link.id}`);
      assert.equal(unitOf.get(link.source), link.unit, `${link.id}`);
      assert.equal(unitOf.get(link.target), link.unit, `${link.id}`);
    }
    assert.deepEqual(graph.bands?.map((band) => band.unit), ["ARS", "USD"]);
    // The nodes of one currency are not reachable from the other: the trace stops at the band.
    const route = traceFlow(graph, "treasury");
    for (const id of route.nodes) assert.equal(unitOf.get(id), "ARS", id);
    const reserves = traceFlow(graph, "reserves");
    for (const id of reserves.nodes) assert.equal(unitOf.get(id), "USD", id);
    // The note on the widget says so.
    assert.ok(graph.notes.some((note) => /ARS/.test(note) && /USD/.test(note) && /converted/.test(note)));
  });

  it("joins ledgers only where a published series is a flow between the accounts", () => {
    const graph = buildFlow(index, "circuit", range, "es");
    const owner = ledgerOf();
    const between = (a: string, b: string) => graph.links.filter((link) => !link.remainder && [link.source, link.target].sort().join() === [a, b].sort().join());
    // The Treasury and the BCRA meet through the base's four operations with the Treasury, and nothing else.
    const treasuryBcra = between("treasury", "bcra");
    assert.ok(treasuryBcra.length >= 2);
    const operations = new Set([48, 49, 50, 51].map((id) => `bcra.monetarias.${id}`));
    for (const link of treasuryBcra) {
      assert.equal(link.seriesIds?.length, 1);
      assert.ok(operations.has((link.seriesIds as string[])[0] as string), `${link.id}`);
    }
    // The Treasury and its creditors: debt taken and repaid, and the interest of the fiscal report.
    const creditors = between("treasury", "creditors");
    assert.ok(creditors.some((link) => link.source === "creditors"));
    assert.ok(creditors.some((link) => link.target === "creditors"));
    for (const link of creditors) assert.ok((link.seriesIds ?? []).every((id) => owner.get(id) === "debt" || owner.get(id) === "fiscal"), `${link.id}`);
    // Every other link stays inside its own ledger: no series is made to stand for a flow it does not describe.
    for (const link of graph.links.filter((item) => !item.remainder && !/\.delta$/.test(item.id ?? ""))) {
      assert.equal(new Set((link.seriesIds ?? []).map((id) => owner.get(id))).size, 1, `${link.id}`);
    }
    // A pair of accounts can be joined in both directions.
    assert.ok(RANGES.some((span) => {
      const wide = buildFlow(index, "circuit", span, "es");
      const pair = wide.links.filter((link) => !link.remainder && [link.source, link.target].sort().join() === "bcra,treasury");
      return pair.some((link) => link.source === "bcra") && pair.some((link) => link.source === "treasury");
    }));
  });

  it("follows a route across more than one hop, in both directions, and ends on a cycle", () => {
    const graph = buildFlow(index, "circuit", range, "es");
    const down = traceFlow(graph, "in.tax");
    assert.equal(down.after.get("treasury"), 1);
    assert.equal(down.after.get("out.social"), 2);
    assert.ok([...down.after.values()].some((hops) => hops >= 3));
    assert.equal(down.before.size, 0);
    const up = traceFlow(graph, "out.social");
    assert.equal(up.before.get("treasury"), 1);
    assert.equal(up.before.get("in.tax"), 2);
    assert.equal(up.after.size, 0);
    // Every link on the route joins two nodes of the route, and the route is not the whole graph.
    for (const position of down.links) {
      const link = graph.links[position];
      assert.ok(link && down.nodes.has(link.source) && down.nodes.has(link.target));
    }
    assert.ok(down.links.size < graph.links.length);
    // The Treasury and its creditors lend and are repaid: the trace comes back to where it started and stops.
    const loop = traceFlow(graph, "creditors");
    assert.ok(loop.nodes.has("creditors") && loop.nodes.has("treasury"));
    assert.ok(loop.after.has("treasury") && loop.before.has("treasury"));
    assert.ok(!loop.after.has("creditors"));
  });

  it("has every label in both languages", () => {
    for (const span of RANGES) {
      const es = buildFlow(index, "circuit", span, "es");
      const en = buildFlow(index, "circuit", span, "en");
      assert.deepEqual(es.nodes.map((node) => node.id), en.nodes.map((node) => node.id));
      assert.deepEqual(es.links.map((link) => link.id), en.links.map((link) => link.id));
      for (const [a, b] of [
        [es.title, en.title],
        [es.unit, en.unit],
        ...es.nodes.map((node, position) => [node.label, (en.nodes[position] as { label: string }).label]),
        ...es.links.map((link, position) => [link.label ?? "", (en.links[position] as { label?: string }).label ?? ""]),
        ...(es.bands ?? []).map((band, position) => [band.label, (en.bands?.[position] as { label: string }).label]),
        ...es.notes.map((note, position) => [note, en.notes[position] as string]),
      ] as Array<[string, string]>) {
        assert.ok(a.trim().length > 0 && b.trim().length > 0, `${a} | ${b}`);
        assert.notEqual(a, b, a);
      }
      assert.equal(es.notes.length, en.notes.length);
    }
    assert.equal(buildFlow(index, "circuit", range, "es").title, "Mapa del dinero");
    assert.equal(buildFlow(index, "circuit", range, "en").title, "Money map");
    // Every account the map can draw has a place in the order of the columns.
    const graph = buildFlow(index, "circuit", RANGES[1] as { from: string; to: string }, "es");
    for (const node of graph.nodes) assert.ok(CIRCUIT_ORDER.includes(node.id), node.id);
  });

  it("lays each currency out on its own scale, inside the box, with space between bars", () => {
    const graph = buildFlow(index, "circuit", range, "es");
    for (const width of [560, 900, 1400]) {
      const layout = layoutCircuit(graph, width);
      assert.equal(layout.ribbons.length, graph.links.length);
      assert.deepEqual(layout.bands.map((band) => band.unit), ["ARS", "USD"]);
      assert.notEqual(layout.bands[0]?.scale, layout.bands[1]?.scale);
      for (const bar of layout.bars) {
        assert.ok(bar.x >= 0 && bar.x + bar.width <= width + 0.5, `${bar.key} x`);
        assert.ok(bar.y >= 0 && bar.y + bar.height <= layout.height + 0.5, `${bar.key} y`);
        assert.ok(bar.height >= 2, bar.key);
      }
      // Two pixels or more between the bars of one column, and between the bands.
      for (const side of ["out", "in"] as const) {
        for (const band of layout.bands) {
          const column = layout.bars.filter((bar) => bar.side === side && bar.y >= band.bodyTop && bar.y < band.bodyTop + band.height).sort((a, b) => a.y - b.y);
          for (let at = 1; at < column.length; at += 1) {
            const above = column[at - 1] as { y: number; height: number };
            assert.ok((column[at] as { y: number }).y - (above.y + above.height) >= 2 - 1e-9, `${side} ${at}`);
          }
        }
      }
      // A ribbon is as wide as its amount on the scale of its band: the same amount is the same width.
      for (const ribbon of layout.ribbons) {
        const band = layout.bands.find((item) => item.unit === ribbon.link.unit);
        assert.ok(band);
        assert.ok(Math.abs(ribbon.thickness - Math.max(1, ribbon.link.value * band.scale)) < 1e-9, `${ribbon.link.id}`);
        assert.ok(ribbon.stroke <= ribbon.thickness && ribbon.path.startsWith("M"));
      }
      // The two bars of a closed account are as tall as each other: what comes in is what goes out.
      for (const account of ["treasury", "bcra", "reserves"]) {
        const [out, into] = (["out", "in"] as const).map((side) => layout.bars.find((bar) => bar.id === account && bar.side === side));
        assert.ok(out && into, account);
        assert.ok(Math.abs(out.height - into.height) < 0.5, `${account} ${out.height} vs ${into.height}`);
      }
    }
  });

  it("is what the guide draws when it is asked for by its name or by what it shows", () => {
    const state: DashboardState = { version: 1, range, compare: null, widgets: [] };
    const drawn = (message: string, locale: "es" | "en" = "es") =>
      assist({ index, state, locale, today: "2026-12-18", extent: { from: "1992-01-01", to: "2026-12-18" } }, message).actions.flatMap((action) =>
        action.type === "addWidget" ? [[action.widget.kind, action.widget.flow ?? null]] : [],
      );
    for (const message of ["mostrame el mapa del dinero", "el circuito de la plata", "cómo circula la plata entre el Tesoro y el BCRA", "quiero seguir la ruta completa del dinero"]) {
      assert.deepEqual(drawn(message), [["sankey", "circuit"]], message);
    }
    for (const message of ["show me the money map", "how money moves between the Treasury and the central bank"]) {
      assert.deepEqual(drawn(message, "en"), [["sankey", "circuit"]], message);
    }
    // One account asked about is still that account's diagram.
    assert.deepEqual(drawn("de dónde sale la plata del Tesoro"), [["sankey", "fiscal"]]);
    assert.deepEqual(drawn("por dónde se mueven las reservas"), [["sankey", "reserves"]]);
    // And the map is one request among others.
    assert.deepEqual(drawn("el mapa del dinero y después el riesgo país"), [
      ["sankey", "circuit"],
      ["chart", null],
    ]);
  });

  it("gives an empty graph, not a wrong one, for a range with no data", () => {
    const graph = buildFlow(index, "circuit", { from: "1990-01-01", to: "1990-12-31" }, "en");
    assert.equal(graph.links.length, 0);
    assert.equal(layoutCircuit(graph, 800).height, 0);
  });
});
