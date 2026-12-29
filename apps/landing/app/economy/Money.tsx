import { useEffect, useMemo, useState } from "react";
import {
  AUCTION_CHANNELS,
  AUCTION_VIEWS,
  DEBT_PROFILE_CURRENCIES,
  auctionChannel,
  auctionMonths,
  auctionSummary,
  buildFlow,
  conversionGraph,
  debtProfileGroupTotals,
  debtProfileTotals,
  impliedRate,
  layoutCircuit,
  layoutFlow,
  paymentCurrency,
  readAuctions,
  readDebtProfile,
  termDays,
  traceFlow,
  type AuctionChannel,
  type AuctionRecord,
  type AuctionView,
  type CircuitBar,
  type CircuitUnit,
  type DebtProfile,
  type DebtProfileCurrency,
  type FlowGraph,
  type FlowLink,
  type FlowNode,
  type PaymentCurrency,
  type PlacedNode,
  type WidgetSpec,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { Note, Sources, Stat } from "./Analytics";
import { AuctionResultsView } from "./AuctionResults";
import { MarkFrame, TimeChart, nearestMark, useChartHeight, useMarks, useWidth, type MarkReading, type PlotSeries } from "./Chart";
import { PALETTE, dayNumber, formatCompact, formatDay, formatNumber, niceTicks, seriesColor, timeTicks, type PanelContext } from "./lib";

// ── Flow graph ─────────────────────────────────────────────────────────────

const INFLOW = PALETTE[0];
const OUTFLOW = PALETTE[1];
const RESULT = PALETTE[2];
const REST = "#a8a29e";
const HUB = "#57534e";

function nodeColor(node: Pick<PlacedNode, "role" | "layer">, hubLayer: number | null): string {
  if (node.role === "remainder") return REST;
  if (node.role === "hub") return HUB;
  if (node.role === "result") return RESULT;
  if (hubLayer == null) return node.role === "use" ? OUTFLOW : INFLOW;
  return node.layer < hubLayer ? INFLOW : OUTFLOW;
}

function clip(text: string, room: number): string {
  // 11 px text with capitals and brackets runs near 6.4 px a character: a smaller guess lets the end run past its room.
  const max = Math.max(4, Math.floor(room / 6.4));
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

interface FlowLabel {
  node: PlacedNode;
  x: number;
  y: number;
  onLeft: boolean;
  name: string;
  value: string | null;
  /** Estimated extent of the text, for the collision test. */
  x0: number;
  x1: number;
}

/** A node's label before it is given a height: the last layer reads to the left of its node, the others to the right. */
function flowLabel(node: PlacedNode, layers: number, step: number, locale: Locale, withValue: boolean, total: number): Omit<FlowLabel, "y"> {
  const onLeft = node.layer === layers - 1 && layers > 1;
  const x = onLeft ? node.x - 5 : node.x + node.width + 5;
  // The text must end before the next layer of nodes and inside the graph. The amount goes first when both do not fit.
  const room = Math.max(40, Math.min(step - node.width - 12, onLeft ? x - 2 : total - x - 2));
  const amount = withValue || node.height >= 22 ? formatCompact(node.value, locale) : null;
  const amountWidth = amount ? (amount.length + 1) * 6.4 : 0;
  const value = amount && room - amountWidth >= 54 ? amount : null;
  const name = clip(node.label, value ? room - amountWidth : room);
  const width = (name.length + (value ? value.length + 1 : 0)) * 6.4;
  return { node, x, onLeft, name, value, x0: onLeft ? x - width : x, x1: onLeft ? x : x + width };
}

/** The middle of a ribbon. Its path is one symmetric curve, so that is halfway between its two ends. */
function ribbonMiddle(path: string): { x: number; y: number } {
  const numbers = (path.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const [x0 = 0, y0 = 0] = numbers;
  const [x1 = 0, y1 = 0] = numbers.slice(-2);
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
}

/** A thin ribbon is hard to point at, so each one answers over at least this many pixels. */
const RIBBON_REACH = 9;

/** What is lit while one ribbon is read: the ribbon and its two ends. */
function ribbonTrace(link: FlowLink, position: number): ReturnType<typeof traceFlow> {
  return { nodes: new Set([link.source, link.target]), links: new Set([position]), before: new Map(), after: new Map() };
}

/** The box of the pressed account on an expanded card: always one height, so the graph above does not change size when it fills. */
const ROUTE_BOX = "h-36 overflow-y-auto";

/** What the pointer touches to read a ribbon. The thinnest go last, on top, or a wide one beside them would answer for them. */
function RibbonTargets({ ribbons, marks }: { ribbons: Array<{ path: string; wide: number; index: number }>; marks: ReturnType<typeof useMarks> }) {
  return (
    <g fill="none" stroke="transparent">
      {[...ribbons]
        .sort((a, b) => b.wide - a.wide)
        .map((ribbon) => (
          <path
            key={ribbon.index}
            d={ribbon.path}
            strokeWidth={Math.max(RIBBON_REACH, ribbon.wide)}
            pointerEvents="stroke"
            onPointerEnter={() => marks.point(ribbon.index)}
            onPointerDown={() => marks.point(ribbon.index)}
            onPointerLeave={marks.leave}
          />
        ))}
    </g>
  );
}

interface FlowChartProps {
  nodes: FlowNode[];
  links: FlowLink[];
  unit: string;
  context: PanelContext;
  label: string;
  /** Draws the list even when there is room for the graph. */
  list?: boolean;
  tall?: boolean;
}

/**
 * A graph of money moving between accounts. Touching a node lights every
 * route that passes through it: what feeds it and what it feeds.
 */
export function FlowChart({ nodes, links, unit, context, label, list = false, tall = false }: FlowChartProps) {
  const { t, locale } = context;
  const [ref, width] = useWidth<HTMLDivElement>();
  const [pinned, setPinned] = useState<string | null>(null);
  const graph = useMemo(() => ({ nodes, links }), [nodes, links]);
  const narrow = width > 0 && width < 520;

  const asked = useMemo(() => {
    if (width <= 0) return 0;
    const probe = layoutFlow(graph, width, 100);
    const perLayer = new Map<number, number>();
    for (const node of probe.nodes) perLayer.set(node.layer, (perLayer.get(node.layer) ?? 0) + 1);
    const fullest = Math.max(1, ...perLayer.values());
    return Math.max(260, Math.min(620, fullest * 26));
  }, [graph, width]);
  const height = useChartHeight(asked);
  const layout = useMemo(() => (height > 0 ? layoutFlow(graph, width, height, { nodeWidth: 12, gap: 10 }) : null), [graph, width, height]);

  // The arrows go through the accounts, column by column, and then through the flows between them.
  const order = useMemo(() => [...(layout?.nodes ?? [])].sort((a, b) => a.layer - b.layer || a.y - b.y), [layout]);
  const pin = (id: string) => setPinned((current) => (current === id ? null : id));
  const marks = useMarks(order.length + (layout?.links.length ?? 0), {
    onPick: (index) => {
      const node = order[index];
      if (node) pin(node.id);
    },
  });
  const pointed = marks.index != null ? order[marks.index] : undefined;
  const ribbon = marks.index != null && marks.index >= order.length ? marks.index - order.length : null;
  const active = pointed?.id ?? (ribbon == null ? pinned : null);
  const trace = useMemo(() => {
    const link = ribbon != null ? graph.links[ribbon] : undefined;
    if (link && ribbon != null) return ribbonTrace(link, ribbon);
    return active ? traceFlow(graph, active) : null;
  }, [graph, active, ribbon]);

  // Labels are placed largest node first. One that would cover another is moved
  // along its own node, and left out when there is no free place: the node still
  // answers to a touch, and the table view lists every link.
  const labels = useMemo<FlowLabel[]>(() => {
    if (!layout) return [];
    const step = layout.layers > 1 ? (layout.width - 12) / (layout.layers - 1) : layout.width;
    const taken: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
    const placed: FlowLabel[] = [];
    for (const node of [...layout.nodes].sort((a, b) => b.value - a.value)) {
      const label = flowLabel(node, layout.layers, step, locale, false, layout.width);
      const middle = node.y + node.height / 2;
      const reach = Math.max(0, node.height / 2 - 7);
      const tries = [0];
      for (let shift = 13; shift <= reach; shift += 13) tries.push(-shift, shift);
      for (const shift of tries) {
        const y = middle + shift;
        if (y < 7 || y > layout.height - 5) continue;
        const box = { x0: label.x0 - 2, x1: label.x1 + 2, y0: y - 7, y1: y + 7 };
        if (taken.some((other) => other.x0 < box.x1 && other.x1 > box.x0 && other.y0 < box.y1 && other.y1 > box.y0)) continue;
        taken.push(box);
        placed.push({ ...label, y });
        break;
      }
    }
    return placed;
  }, [layout, locale]);
  // The node under the pointer always shows its name and amount, on top of the rest.
  const activeLabel = useMemo<FlowLabel | null>(() => {
    const node = active ? layout?.nodes.find((item) => item.id === active) : undefined;
    if (!layout || !node) return null;
    const step = layout.layers > 1 ? (layout.width - 12) / (layout.layers - 1) : layout.width;
    const shown = labels.find((item) => item.node.id === node.id);
    return { ...flowLabel(node, layout.layers, step, locale, true, layout.width), y: shown?.y ?? Math.min(layout.height - 5, Math.max(7, node.y + node.height / 2)) };
  }, [layout, labels, active, locale]);
  const byId = useMemo(() => new Map((layout?.nodes ?? []).map((node) => [node.id, node])), [layout]);
  const hubLayer = layout?.nodes.find((node) => node.role === "hub")?.layer ?? null;
  const hubValue = layout?.nodes.find((node) => node.role === "hub")?.value ?? null;
  const names = useMemo(() => new Map(nodes.map((node) => [node.id, node.label])), [nodes]);
  const amount = (value: number) => `${formatNumber(value, locale, 0)} ${unit}`;

  const linkColor = (link: FlowLink): string => {
    if (link.remainder) return REST;
    const source = byId.get(link.source);
    const target = byId.get(link.target);
    if (source?.role === "result" || target?.role === "result") return RESULT;
    const side = source && source.role !== "hub" ? source : target;
    return side ? nodeColor(side, hubLayer) : INFLOW;
  };

  const rows = useMemo(() => {
    const top = Math.max(1e-9, ...links.map((link) => link.value));
    return links.map((link, position) => ({ link, position, share: link.value / top })).sort((a, b) => b.link.value - a.link.value);
  }, [links]);

  // The box under the graph follows the account that was pressed, not the pointer: a box that changed
  // its height on the way would move the graph under it.
  const selected = pinned ? byId.get(pinned) : undefined;
  const feeding = selected ? links.filter((link) => link.target === selected.id).sort((a, b) => b.value - a.value) : [];
  const fed = selected ? links.filter((link) => link.source === selected.id).sort((a, b) => b.value - a.value) : [];

  const reading = useMemo<MarkReading | null>(() => {
    if (pointed) {
      const share = hubValue && pointed.role !== "hub" ? `${formatNumber((pointed.value / hubValue) * 100, locale, 1)}%` : null;
      return {
        x: pointed.x + pointed.width / 2,
        y: pointed.y + pointed.height / 2,
        title: pointed.label,
        rows: [{ key: "value", value: `${formatNumber(pointed.value, locale, 0)} ${unit}` }, ...(share ? [{ key: "share", label: t.flow.share, value: share }] : [])],
      };
    }
    const link = ribbon != null ? layout?.links[ribbon] : undefined;
    if (!link) return null;
    return {
      ...ribbonMiddle(link.path),
      title: `${names.get(link.source)} → ${names.get(link.target)}`,
      rows: [{ key: "value", value: `${formatNumber(link.value, locale, 0)} ${unit}` }],
      note: link.remainder ? t.flow.remainder : undefined,
    };
  }, [pointed, ribbon, layout, names, hubValue, unit, locale, t]);
  const pointer = (id: string) => ({
    // A finger pins the account, and the box under the graph says the rest.
    onPointerEnter: (event: React.PointerEvent) => marks.point(event.pointerType === "touch" ? null : order.findIndex((node) => node.id === id)),
    onPointerLeave: marks.leave,
    onClick: () => pin(id),
  });

  const asList = list || narrow;
  return (
    <div>
      <div ref={ref} className="w-full">
        {asList ? (
          <ul className="space-y-1.5">
            {rows.map(({ link, position, share }) => (
              <li key={position} className="text-[11px]">
                <div className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 leading-snug text-[var(--muted-strong)]">
                    {names.get(link.source)} → {names.get(link.target)}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-[var(--ink)]">{formatCompact(link.value, locale)}</span>
                </div>
                <div className="mt-0.5 h-1.5 rounded-sm bg-[var(--panel-strong)]">
                  <div className="h-1.5 rounded-sm" style={{ width: `${Math.max(1, share * 100)}%`, background: linkColor(link) }} />
                </div>
              </li>
            ))}
          </ul>
        ) : layout ? (
          <MarkFrame marks={marks} reading={reading} label={label} hint={t.chart.keys} width={layout.width} height={layout.height} asked={asked}>
          <svg width={layout.width} height={layout.height} aria-hidden="true" className="block select-none">
            <g fill="none">
              {layout.links.map((link, position) => {
                const lit = !trace || trace.links.has(position);
                return (
                  <path
                    key={position}
                    d={link.path}
                    stroke={linkColor(link)}
                    strokeWidth={link.thickness}
                    strokeOpacity={trace ? (lit ? 0.6 : 0.07) : 0.32}
                    strokeDasharray={link.remainder ? "4 3" : undefined}
                    className="motion-safe:transition-[stroke-opacity] motion-safe:duration-150"
                  />
                );
              })}
            </g>
            <RibbonTargets ribbons={layout.links.map((link, position) => ({ path: link.path, wide: link.thickness, index: order.length + position }))} marks={marks} />
            {layout.nodes.map((node) => {
              const lit = !trace || trace.nodes.has(node.id);
              return (
                <rect
                  key={node.id}
                  x={node.x}
                  y={node.y}
                  width={node.width}
                  height={node.height}
                  rx={2}
                  fill={nodeColor(node, hubLayer)}
                  fillOpacity={lit ? 1 : 0.2}
                  stroke={node.id === pinned ? "var(--ink)" : "none"}
                  strokeWidth={1.5}
                />
              );
            })}
            {[...labels.filter((item) => item.node.id !== activeLabel?.node.id), ...(activeLabel ? [activeLabel] : [])].map((item) => {
              const lit = !trace || trace.nodes.has(item.node.id);
              return (
                <text
                  key={item.node.id}
                  x={item.x}
                  y={item.y + 3.5}
                  textAnchor={item.onLeft ? "end" : "start"}
                  fontSize={11}
                  fill={lit ? "var(--ink)" : "var(--muted)"}
                  fillOpacity={lit ? 1 : 0.5}
                  stroke="var(--panel)"
                  strokeWidth={3}
                  paintOrder="stroke"
                  className="cursor-pointer"
                  {...pointer(item.node.id)}
                >
                  {item.name}
                  {item.value ? (
                    <tspan fill="var(--muted-strong)" className="tabular-nums">
                      {" "}
                      {item.value}
                    </tspan>
                  ) : null}
                </text>
              );
            })}
            {layout.nodes.map((node) => (
              <rect
                key={node.id}
                x={node.x - 6}
                y={node.y - 2}
                width={node.width + 12}
                height={node.height + 4}
                fill="transparent"
                className="cursor-pointer"
                {...pointer(node.id)}
              />
            ))}
          </svg>
          </MarkFrame>
        ) : null}
      </div>
      {asList ? null : (
        <div className={`mt-2 rounded border border-[var(--border)] px-2 py-1.5 text-[11px] ${tall ? ROUTE_BOX : ""}`}>
          {selected ? (
            <>
              <p className="text-[var(--ink)]">
                <span className="text-[var(--muted)]">{t.flow.selected}</span> <span className="font-semibold">{selected.label}</span>{" "}
                <span className="tabular-nums">· {amount(selected.value)}</span>
                {hubValue && selected.role !== "hub" ? <span className="tabular-nums text-[var(--muted-strong)]"> · {formatNumber((selected.value / hubValue) * 100, locale, 1)}%</span> : null}
              </p>
              <div className="mt-1 grid gap-x-4 gap-y-1 sm:grid-cols-2">
                {[
                  { title: t.flow.inflow, items: feeding, other: "source" as const },
                  { title: t.flow.outflow, items: fed, other: "target" as const },
                ].map((side) =>
                  side.items.length > 0 ? (
                    <div key={side.title}>
                      <p className="text-[10px] uppercase tracking-wide text-[var(--muted)]">{side.title}</p>
                      <ul>
                        {side.items.slice(0, 6).map((link) => (
                          <li key={`${link.source}>${link.target}`} className="flex items-baseline gap-2 text-[var(--muted-strong)]">
                            <span className="min-w-0 flex-1 truncate">{names.get(link[side.other])}</span>
                            <span className="shrink-0 tabular-nums text-[var(--ink)]">{formatCompact(link.value, locale)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null,
                )}
              </div>
            </>
          ) : (
            <p className="text-[var(--muted)]">{t.flow.hint}</p>
          )}
        </div>
      )}
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--muted-strong)]">
        {[
          { color: INFLOW, name: t.flow.inflow, show: true },
          { color: OUTFLOW, name: t.flow.outflow, show: true },
          { color: RESULT, name: nodes.find((node) => node.role === "result")?.label ?? "", show: nodes.some((node) => node.role === "result") },
          { color: REST, name: t.flow.remainder, show: nodes.some((node) => node.role === "remainder") },
        ]
          .filter((item) => item.show)
          .map((item) => (
            <li key={item.name} className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full" style={{ background: item.color }} />
              {item.name}
            </li>
          ))}
        {narrow && !list ? <li className="text-[var(--muted)]">{t.flow.asList}</li> : null}
      </ul>
    </div>
  );
}

// ── Money map ──────────────────────────────────────────────────────────────

/** Each currency keeps one colour. The accounts that are not counterparties are told apart by colour and by the legend. */
const CURRENCY_COLOR: Record<CircuitUnit, string> = { ARS: INFLOW, USD: OUTFLOW };
const MILLIONS = { es: "millones de", en: "millions of" } as const;

function circuitFill(node: FlowNode): string {
  if (node.role === "hub") return HUB;
  if (node.role === "result") return RESULT;
  if (node.role === "remainder") return REST;
  return CURRENCY_COLOR[node.unit ?? "ARS"];
}

interface CircuitLabel {
  bar: CircuitBar;
  y: number;
  x: number;
  onLeft: boolean;
  name: string;
  value: string;
  /** The label sits away from its bar, so a short line joins them. */
  leader: boolean;
}

/**
 * The map of money between accounts. Each currency is a band with its own
 * scale: who pays on the left, who receives on the right, and a ribbon as wide
 * as the amount between them. Touching an account lights every route that
 * reaches it and every one it reaches, however many steps away.
 */
function CircuitChart({ graph, context, label, list = false, tall = false }: { graph: FlowGraph; context: PanelContext; label: string; list?: boolean; tall?: boolean }) {
  const { t, locale } = context;
  const c = t.flow.circuit;
  const [ref, width] = useWidth<HTMLDivElement>();
  const [pinned, setPinned] = useState<string | null>(null);
  const narrow = width > 0 && width < 520;
  const asList = list || narrow;
  const names = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node.label])), [graph]);
  const amount = (value: number, unit: CircuitUnit | undefined) => `${formatNumber(value, locale, 0)} ${MILLIONS[locale]} ${unit ?? "ARS"}`;
  const bandLabel = (unit: CircuitUnit) => graph.bands?.find((band) => band.unit === unit)?.label ?? unit;

  // The names of the accounts are long ("Acreedores de la deuda"), so the labels get a third of the width on each side.
  const options = useMemo(() => ({ rowHeight: 26, header: 40, margin: Math.min(240, Math.max(120, width * 0.34)) }), [width]);
  const base = useMemo(() => (width > 0 && !asList ? layoutCircuit(graph, width, options) : null), [graph, width, asList, options]);
  const asked = Math.round(base?.height ?? 0);
  const height = useChartHeight(asked);
  const layout = useMemo(() => {
    if (!base || height <= asked) return base;
    // The map takes a height for each account rather than one for the whole, so the one that fills the card is looked for.
    let low = options.rowHeight;
    let high = height;
    for (let pass = 0; pass < 24; pass += 1) {
      const middle = (low + high) / 2;
      if (layoutCircuit(graph, width, { ...options, rowHeight: middle }).height > height) high = middle;
      else low = middle;
    }
    return layoutCircuit(graph, width, { ...options, rowHeight: low });
  }, [base, height, asked, graph, width, options]);

  // The arrows go through the accounts, payers first in each currency, and then through the flows between them.
  const order = layout?.bars ?? [];
  const pin = (id: string) => setPinned((current) => (current === id ? null : id));
  const marks = useMarks(order.length + (layout?.ribbons.length ?? 0), {
    onPick: (index) => {
      const bar = order[index];
      if (bar) pin(bar.id);
    },
  });
  const pointed = marks.index != null ? order[marks.index] : undefined;
  const ribbon = marks.index != null ? layout?.ribbons[marks.index - order.length] : undefined;
  const active = pointed?.id ?? (ribbon ? null : pinned);
  const trace = useMemo(() => (ribbon ? ribbonTrace(ribbon.link, ribbon.position) : active ? traceFlow(graph, active) : null), [graph, active, ribbon]);

  // Labels are placed top to bottom in each column of each band. One that would sit on the one above is
  // pushed down, and a short line joins it to its bar.
  const labels = useMemo<CircuitLabel[]>(() => {
    if (!layout) return [];
    const placed: CircuitLabel[] = [];
    for (const band of layout.bands) {
      for (const side of ["out", "in"] as const) {
        const column = layout.bars
          .filter((bar) => (bar.node.unit ?? "ARS") === band.unit && bar.side === side)
          .sort((a, b) => a.y - b.y);
        const centers = column.map((bar) => bar.y + bar.height / 2);
        const ys = [...centers];
        const spacing = 13;
        const floor = band.bodyTop + 6;
        const ceiling = band.bodyTop + band.height - 4;
        ys.forEach((center, at) => {
          ys[at] = Math.max(center, at > 0 ? (ys[at - 1] as number) + spacing : floor);
        });
        for (let at = ys.length - 1; at >= 0; at -= 1) ys[at] = Math.min(ys[at] as number, at < ys.length - 1 ? (ys[at + 1] as number) - spacing : ceiling);
        column.forEach((bar, at) => {
          const onLeft = side === "out";
          const room = onLeft ? bar.x - 10 : layout.width - (bar.x + bar.width) - 10;
          const value = formatCompact(bar.value, locale);
          const name = clip(bar.node.label, room - (value.length + 1) * 6);
          const y = ys[at] as number;
          placed.push({ bar, y, x: onLeft ? bar.x - 6 : bar.x + bar.width + 6, onLeft, name, value, leader: Math.abs(y - (centers[at] as number)) > 2 });
        });
      }
    }
    return placed;
  }, [layout, locale]);

  const lit = (position: number) => !trace || trace.links.has(position);
  // Like the other graph: the box follows the account that was pressed, not the pointer.
  const selected = pinned ? graph.nodes.find((node) => node.id === pinned) : undefined;
  const route = useMemo(() => (pinned ? traceFlow(graph, pinned) : null), [graph, pinned]);
  const feeding = selected ? graph.links.filter((link) => link.target === selected.id).sort((a, b) => b.value - a.value) : [];
  const fed = selected ? graph.links.filter((link) => link.source === selected.id).sort((a, b) => b.value - a.value) : [];
  const reach = (hops: Map<string, number>) =>
    [...hops.entries()]
      .sort((a, b) => a[1] - b[1])
      .map(([id, count]) => `${names.get(id) ?? id} (${c.hops(count)})`);
  const before = route ? reach(route.before) : [];
  const after = route ? reach(route.after) : [];

  const rows = useMemo(() => {
    const tops = new Map<CircuitUnit, number>();
    for (const link of graph.links) tops.set(link.unit ?? "ARS", Math.max(tops.get(link.unit ?? "ARS") ?? 1e-9, link.value));
    return graph.links
      .map((link, position) => ({ link, position, share: link.value / (tops.get(link.unit ?? "ARS") ?? 1) }))
      .sort((a, b) => b.link.value - a.link.value);
  }, [graph]);

  const pointer = (bar: CircuitBar) => ({
    onPointerEnter: (event: React.PointerEvent) => marks.point(event.pointerType === "touch" ? null : order.indexOf(bar)),
    onPointerLeave: marks.leave,
    onClick: () => pin(bar.id),
  });
  // An account that pays and receives has a bar on each side. Both amounts are read on either.
  const reading: MarkReading | null = pointed
    ? {
        x: pointed.x + pointed.width / 2,
        y: pointed.y + pointed.height / 2,
        title: pointed.node.label,
        rows: order
          .filter((bar) => bar.id === pointed.id)
          .map((bar) => ({ key: bar.side, label: bar.side === "out" ? c.pays : c.receives, value: amount(bar.value, bar.node.unit) })),
      }
    : ribbon
      ? {
          ...ribbonMiddle(ribbon.path),
          title: `${names.get(ribbon.link.source)} → ${names.get(ribbon.link.target)}`,
          rows: [{ key: "value", value: amount(ribbon.link.value, ribbon.link.unit) }],
          note: ribbon.link.remainder ? t.flow.remainder : ribbon.link.label || undefined,
        }
      : null;

  return (
    <div className="min-w-0">
      <label className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted-strong)]">
        {c.follow}
        <select
          value={pinned ?? ""}
          onChange={(event) => setPinned(event.target.value === "" ? null : event.target.value)}
          className="min-w-0 max-w-full rounded border border-[var(--border-strong)] bg-[var(--panel)] px-1.5 py-1 text-[11px] text-[var(--ink)]"
        >
          <option value="">{c.none}</option>
          {graph.nodes
            .filter((node) => node.role !== "remainder")
            .map((node) => (
              <option key={node.id} value={node.id}>
                {node.label} ({node.unit ?? "ARS"})
              </option>
            ))}
        </select>
      </label>
      <div ref={ref} className="w-full min-w-0">
        {asList ? (
          <div className="space-y-3">
            {(graph.bands ?? []).map((band) => (
              <div key={band.unit}>
                <p className="mb-1 text-[11px] font-semibold text-[var(--ink)]">{band.label}</p>
                <ul className="space-y-1.5">
                  {rows
                    .filter(({ link }) => (link.unit ?? "ARS") === band.unit)
                    .map(({ link, position, share }) => (
                      <li key={position} className={`text-[11px] ${lit(position) ? "" : "opacity-40"}`}>
                        <div className="flex items-baseline gap-2">
                          <span className="min-w-0 flex-1 break-words leading-snug text-[var(--muted-strong)]">
                            {names.get(link.source)} → {names.get(link.target)}
                            {link.label && !link.remainder ? <span className="block text-[10px] text-[var(--muted)]">{link.label}</span> : null}
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums text-[var(--ink)]">{formatCompact(link.value, locale)}</span>
                        </div>
                        <div className="mt-0.5 h-1.5 rounded-sm bg-[var(--panel-strong)]">
                          <div
                            className="h-1.5 rounded-sm"
                            style={{ width: `${Math.max(1, share * 100)}%`, background: link.remainder ? REST : CURRENCY_COLOR[band.unit] }}
                          />
                        </div>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        ) : layout ? (
          <MarkFrame marks={marks} reading={reading} label={label} hint={t.chart.keys} width={layout.width} height={height} asked={asked}>
          <svg width={layout.width} height={height} aria-hidden="true" className="block select-none">
            {layout.bands.map((band, at) => (
              <g key={band.unit}>
                {at > 0 ? <line x1={0} x2={layout.width} y1={band.top - 9} y2={band.top - 9} stroke="var(--border)" /> : null}
                <text x={0} y={band.top + 13} fontSize={11} fontWeight={600} fill="var(--ink)">
                  {bandLabel(band.unit)}
                </text>
                <text x={layout.bars.find((bar) => bar.side === "out" && (bar.node.unit ?? "ARS") === band.unit)?.x ?? 0} y={band.top + 32} fontSize={10} fill="var(--muted)">
                  {c.pays}
                </text>
                <text
                  x={(layout.bars.find((bar) => bar.side === "in" && (bar.node.unit ?? "ARS") === band.unit)?.x ?? layout.width) + 12}
                  y={band.top + 32}
                  textAnchor="end"
                  fontSize={10}
                  fill="var(--muted)"
                >
                  {c.receives}
                </text>
              </g>
            ))}
            <g fill="none">
              {layout.ribbons.map((ribbon) => (
                <path
                  key={ribbon.position}
                  d={ribbon.path}
                  stroke={ribbon.link.remainder ? REST : CURRENCY_COLOR[ribbon.link.unit ?? "ARS"]}
                  strokeWidth={ribbon.stroke}
                  strokeOpacity={trace ? (lit(ribbon.position) ? 0.6 : 0.07) : 0.32}
                  strokeDasharray={ribbon.link.remainder ? "4 3" : undefined}
                  className="motion-safe:transition-[stroke-opacity] motion-safe:duration-150"
                />
              ))}
            </g>
            <RibbonTargets ribbons={layout.ribbons.map((item, at) => ({ path: item.path, wide: item.stroke, index: order.length + at }))} marks={marks} />
            {layout.bars.map((bar) => {
              const on = !trace || bar.links.some((position) => trace.links.has(position));
              return (
                <rect
                  key={bar.key}
                  x={bar.x}
                  y={bar.y}
                  width={bar.width}
                  height={bar.height}
                  rx={2}
                  fill={circuitFill(bar.node)}
                  fillOpacity={on ? 1 : 0.2}
                  stroke={bar.id === pinned ? "var(--ink)" : "none"}
                  strokeWidth={1.5}
                />
              );
            })}
            {labels.map((item) => {
              const on = !trace || item.bar.links.some((position) => trace.links.has(position));
              return (
                <g key={item.bar.key}>
                  {item.leader ? (
                    <line
                      x1={item.onLeft ? item.bar.x : item.bar.x + item.bar.width}
                      x2={item.onLeft ? item.bar.x - 5 : item.bar.x + item.bar.width + 5}
                      y1={item.bar.y + item.bar.height / 2}
                      y2={item.y}
                      stroke="var(--border-strong)"
                      strokeOpacity={on ? 1 : 0.4}
                    />
                  ) : null}
                  <text
                    x={item.x}
                    y={item.y + 3.5}
                    textAnchor={item.onLeft ? "end" : "start"}
                    fontSize={11}
                    fill={on ? "var(--ink)" : "var(--muted)"}
                    fillOpacity={on ? 1 : 0.5}
                    stroke="var(--panel)"
                    strokeWidth={3}
                    paintOrder="stroke"
                    className="cursor-pointer"
                    {...pointer(item.bar)}
                  >
                    {/* A name cut to fit is said in full in the reading, with the whole amount. */}
                    {item.name}
                    <tspan fill="var(--muted-strong)" className="tabular-nums">
                      {" "}
                      {item.value}
                    </tspan>
                  </text>
                </g>
              );
            })}
            {layout.bars.map((bar) => (
              <rect key={bar.key} x={bar.x - 6} y={bar.y - 2} width={bar.width + 12} height={bar.height + 4} fill="transparent" className="cursor-pointer" {...pointer(bar)} />
            ))}
          </svg>
          </MarkFrame>
        ) : null}
      </div>
      <div className={`mt-2 rounded border border-[var(--border)] px-2 py-1.5 text-[11px] ${tall && !asList ? ROUTE_BOX : ""}`}>
        {selected ? (
          <>
            <p className="text-[var(--ink)]">
              <span className="text-[var(--muted)]">{t.flow.selected}</span> <span className="font-semibold">{selected.label}</span>{" "}
              <span className="tabular-nums">
                · {c.reaches(route?.before.size ?? 0, route?.after.size ?? 0)}
              </span>
            </p>
            <div className="mt-1 grid gap-x-4 gap-y-1 sm:grid-cols-2">
              {[
                { title: t.flow.inflow, items: feeding, other: "source" as const },
                { title: t.flow.outflow, items: fed, other: "target" as const },
              ].map((side) =>
                side.items.length > 0 ? (
                  <div key={side.title} className="min-w-0">
                    <p className="text-[10px] uppercase tracking-wide text-[var(--muted)]">{side.title}</p>
                    <ul>
                      {side.items.slice(0, 6).map((link, at) => (
                        <li key={`${link.id}${at}`} className="flex items-baseline gap-2 text-[var(--muted-strong)]">
                          <span className="min-w-0 flex-1 truncate">{names.get(link[side.other])}</span>
                          <span className="shrink-0 tabular-nums text-[var(--ink)]">{formatCompact(link.value, locale)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null,
              )}
            </div>
            {before.length > 0 ? (
              <p className="mt-1 break-words text-[var(--muted-strong)]">
                <span className="text-[var(--muted)]">{c.before}:</span> {before.slice(0, 8).join(" · ")}
                {before.length > 8 ? " …" : ""}
              </p>
            ) : null}
            {after.length > 0 ? (
              <p className="mt-0.5 break-words text-[var(--muted-strong)]">
                <span className="text-[var(--muted)]">{c.after}:</span> {after.slice(0, 8).join(" · ")}
                {after.length > 8 ? " …" : ""}
              </p>
            ) : null}
            <p className="mt-1 text-[10px] text-[var(--muted)]">{c.routeNote}</p>
          </>
        ) : (
          <p className="text-[var(--muted)]">{asList ? c.listHint : t.flow.hint}</p>
        )}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--muted-strong)]">
        {(graph.bands ?? []).map((band) => (
          <li key={band.unit} className="flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-2 w-2 rounded-sm" style={{ background: CURRENCY_COLOR[band.unit] }} />
            {band.label}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-2 w-2 rounded-sm" style={{ background: HUB }} />
          {c.account}
        </li>
        {graph.nodes.some((node) => node.role === "result") ? (
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-2 w-2 rounded-sm" style={{ background: RESULT }} />
            {c.stock}
          </li>
        ) : null}
        {graph.nodes.some((node) => node.role === "remainder") ? (
          <li className="flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-2 w-2 rounded-sm border border-dashed border-[var(--muted-strong)]" style={{ background: REST }} />
            {t.flow.remainder}
          </li>
        ) : null}
        {narrow && !list ? <li className="text-[var(--muted)]">{t.flow.asList}</li> : null}
      </ul>
      <p className="mt-1 text-[11px] leading-snug text-[var(--muted)]">{c.scales}</p>
    </div>
  );
}

export function SankeyBody({ widget, context, table = false, tall = false }: { widget: WidgetSpec; context: PanelContext; table?: boolean; tall?: boolean }) {
  const { index, t, locale, range } = context;
  const flow = widget.flow ?? "reserves";
  const graph = useMemo(() => buildFlow(index, flow, range, locale), [index, flow, range, locale]);
  const fromDay = dayNumber(range.from);
  const toDay = dayNumber(range.to);
  return (
    <div>
      <p className="mb-1 text-[11px] text-[var(--muted)]">
        {graph.unit} · {t.flow.range(formatDay(fromDay, locale), formatDay(toDay, locale))}
      </p>
      {graph.links.length === 0 ? (
        <Note>{t.flow.empty}</Note>
      ) : flow === "circuit" ? (
        <CircuitChart graph={graph} context={context} label={`${graph.title}. ${graph.unit}.`} list={table} tall={tall} />
      ) : (
        <FlowChart nodes={graph.nodes} links={graph.links} unit={graph.unit} context={context} label={`${graph.title}. ${graph.unit}.`} list={table} tall={tall} />
      )}
      {graph.missing.length > 0 ? (
        <p className="mt-2 text-[11px] text-[var(--muted-strong)]">
          {t.flow.missing}: {graph.missing.join(", ")}.
        </p>
      ) : null}
      <Sources ids={graph.seriesIds} context={context} notes={graph.notes} />
    </div>
  );
}

// ── Treasury placements ────────────────────────────────────────────────────

let auctionsFile: Promise<AuctionRecord[]> | null = null;

/** The placements file is its own chunk: only a panel that shows them downloads it. */
function loadAuctions(): Promise<AuctionRecord[]> {
  auctionsFile ??= import("@ciutatis/economy/auctions.json").then((mod) => {
    const file = mod as { default?: unknown };
    return readAuctions(file.default ?? mod);
  });
  return auctionsFile;
}


const TREASURY = {
  borrowed: ["sspm.373.9_FTES_FIN_E017__47_91", "sspm.373.9_FTES_FIN_E017__49_69"],
  repaid: ["sspm.373.9_AP_FIN_AMO017__50_63", "sspm.373.9_AP_FIN_AMO017__52_56"],
  interest: ["sspm.373.9_GTOS_CORR_017__40_43"],
};

function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ id: T; name: string }>; onChange: (value: T) => void; label: string }) {
  return (
    // The chips wrap: a row that scrolls sideways hides its last views on a phone.
    <div role="group" aria-label={label} className="flex max-w-full flex-wrap gap-1">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={`shrink-0 rounded px-2 py-1 text-[11px] font-medium ${
            value === option.id ? "bg-[var(--ink)] text-white" : "bg-[var(--panel-strong)] text-[var(--muted-strong)] hover:text-[var(--ink)]"
          }`}
        >
          {option.name}
        </button>
      ))}
    </div>
  );
}

interface RateDot {
  day: number;
  rate: number;
  real: boolean;
  record: AuctionRecord;
  monthly: number;
  days: number;
}

function RateDots({ dots, fromDay, toDay, context, label, asked }: { dots: RateDot[]; fromDay: number; toDay: number; context: PanelContext; label: string; asked: number }) {
  const { t, locale } = context;
  const a = t.auctions;
  const [ref, width] = useWidth<HTMLDivElement>();
  const marks = useMarks(dots.length);
  const hover = marks.index;
  const height = useChartHeight(asked);
  const margin = { left: width < 300 ? 38 : 46, right: 12, top: 10, bottom: 22 };
  const plotWidth = Math.max(10, width - margin.left - margin.right);
  const plotHeight = height - margin.top - margin.bottom;
  const span = Math.max(1, toDay - fromDay);
  const scale = useMemo(() => {
    let low = 0;
    let high = Number.NEGATIVE_INFINITY;
    for (const dot of dots) {
      low = Math.min(low, dot.rate);
      high = Math.max(high, dot.rate);
    }
    const ticks = niceTicks(low, high, height > 400 ? 6 : 4);
    return { ticks, low: ticks[0] ?? 0, high: ticks[ticks.length - 1] ?? 1 };
  }, [dots, height]);
  const x = (day: number) => margin.left + ((day - fromDay) / span) * plotWidth;
  const y = (value: number) => margin.top + (1 - (value - scale.low) / (scale.high - scale.low || 1)) * plotHeight;
  const ticksX = timeTicks(fromDay, toDay, Math.floor(plotWidth / 68), locale);

  const spot = (dot: RateDot) => ({ x: x(dot.day), y: y(dot.rate) });
  const onMove = (event: React.PointerEvent<SVGRectElement>) => marks.point(nearestMark(event, margin.left, margin.top, dots.length, (index) => spot(dots[index] as RateDot)));
  const read = hover != null ? dots[hover] : undefined;
  const reading: MarkReading | null =
    read && width > 0
      ? {
          ...spot(read),
          title: read.record.instrument,
          rows: [
            { key: "tea", label: "TEA", value: `${formatNumber(read.rate, locale, 1)}%${read.real ? " + CER" : ""}`, color: read.real ? PALETTE[1] : PALETTE[0] },
            { key: "tem", label: "TEM", value: `${formatNumber(read.monthly, locale, 2)}%` },
            { key: "term", label: a.results.term, value: `${formatNumber(read.days, locale, 0)} ${a.days}` },
          ],
          note: `${a.settled}: ${formatDay(read.day, locale)}`,
        }
      : null;

  return (
    <MarkFrame ref={ref} marks={marks} reading={reading} label={label} hint={t.chart.keys} width={width} height={height} asked={asked}>
      {width > 0 ? (
        <svg width={width} height={height} aria-hidden="true" className="block select-none">
          {scale.ticks.map((tick) => (
            <g key={tick}>
              <line x1={margin.left} x2={margin.left + plotWidth} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "var(--border-strong)" : "var(--border)"} />
              <text x={margin.left - 6} y={y(tick) + 3} textAnchor="end" fontSize={10} fill="var(--muted)" className="tabular-nums">
                {formatCompact(tick, locale)}%
              </text>
            </g>
          ))}
          {ticksX.map((tick) => (
            <text key={tick.day} x={x(tick.day)} y={height - 6} textAnchor="middle" fontSize={10} fill="var(--muted)">
              {tick.label}
            </text>
          ))}
          {dots.map((dot, position) => (
            <circle
              key={position}
              cx={x(dot.day)}
              cy={y(dot.rate)}
              r={position === hover ? 5.5 : 4}
              fill={dot.real ? PALETTE[1] : PALETTE[0]}
              fillOpacity={position === hover ? 1 : 0.6}
              stroke="var(--panel)"
              strokeWidth={1}
            />
          ))}
          <rect
            x={margin.left}
            y={margin.top}
            width={plotWidth}
            height={plotHeight}
            fill="transparent"
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={marks.leave}
          />
        </svg>
      ) : null}
    </MarkFrame>
  );
}

export function AuctionsBody({ widget, context, tall = false }: { widget: WidgetSpec; context: PanelContext; tall?: boolean }) {
  const { index, t, locale, range } = context;
  const a = t.auctions;
  const [records, setRecords] = useState<AuctionRecord[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [currency, setCurrency] = useState<PaymentCurrency>("ARS");
  const [channel, setChannel] = useState<AuctionChannel | "all">("auction");
  // The widget says which reading it opens on. The reader moves between them freely, and a new
  // opening reading (the guide answering another question) takes the widget there.
  const opening: AuctionView = widget.view ?? "placed";
  const [view, setView] = useState<AuctionView>(opening);
  const [opened, setOpened] = useState<AuctionView>(opening);
  if (opened !== opening) {
    setOpened(opening);
    setView(opening);
  }

  useEffect(() => {
    let cancelled = false;
    loadAuctions().then(
      (loaded) => {
        if (!cancelled) setRecords(loaded);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const fromDay = dayNumber(range.from);
  const toDay = dayNumber(range.to);

  const scoped = useMemo(() => {
    const inRange = (records ?? []).filter((record) => record.settled >= range.from && record.settled <= range.to);
    const inCurrency = inRange.filter((record) => paymentCurrency(record) === currency);
    const filtered = channel === "all" ? inCurrency : inCurrency.filter((record) => auctionChannel(record) === channel);
    return { inRange, filtered };
  }, [records, range.from, range.to, currency, channel]);

  const summary = useMemo(() => auctionSummary(scoped.filtered), [scoped.filtered]);
  const realRate = useMemo(() => (currency === "ARS" ? auctionSummary(scoped.filtered, { real: true }).rate : null), [scoped.filtered, currency]);
  const measure = channel === "conversion" || channel === "other" ? ("nominal" as const) : ("effective" as const);

  const placed = useMemo(() => {
    const months = auctionMonths(scoped.filtered, (record) => record.family, { measure, top: 6, other: locale === "es" ? "Otros" : "Other" });
    const days = months.months.map((month) => dayNumber(month));
    const series: PlotSeries[] = months.keys.map((key, position) => {
      const values = months.values[position] ?? [];
      const kept = days.map((day, at) => [day, values[at] ?? 0] as const).filter(([, value]) => value > 0);
      return { key, label: key, color: seriesColor(position), days: kept.map(([day]) => day), values: kept.map(([, value]) => value), gap: 4000, frequency: "M" };
    });
    return { series, skipped: months.skipped };
  }, [scoped.filtered, measure, locale]);

  const dots = useMemo<RateDot[]>(
    () =>
      scoped.filtered.flatMap((record) => {
        const rate = impliedRate(record);
        return rate ? [{ day: dayNumber(record.settled), rate: rate.annual * 100, real: rate.real, record, monthly: rate.monthly * 100, days: rate.days }] : [];
      }),
    [scoped.filtered],
  );

  const treasury = useMemo(() => {
    const monthly = (ids: string[]) => {
      const sums = new Map<number, number>();
      for (const id of ids) {
        const column = index.column(id);
        if (!column) continue;
        for (let at = 0; at < column.days.length; at += 1) {
          const day = column.days[at] ?? 0;
          const value = column.values[at] ?? Number.NaN;
          if (day < fromDay || day > toDay || !Number.isFinite(value)) continue;
          sums.set(day, (sums.get(day) ?? 0) + value);
        }
      }
      return sums;
    };
    const borrowed = monthly(TREASURY.borrowed);
    const repaid = monthly(TREASURY.repaid);
    const interest = monthly(TREASURY.interest);
    const days = [...new Set([...borrowed.keys(), ...repaid.keys()])].sort((x, y) => x - y);
    const total = (sums: Map<number, number>) => [...sums.values()].reduce((sum, value) => sum + value, 0);
    return {
      days,
      borrowed: days.map((day) => borrowed.get(day) ?? 0),
      repaid: days.map((day) => repaid.get(day) ?? 0),
      net: days.map((day) => (borrowed.get(day) ?? 0) - (repaid.get(day) ?? 0)),
      totals: { borrowed: total(borrowed), repaid: total(repaid), interest: total(interest) },
    };
  }, [index, fromDay, toDay]);

  const routes = useMemo(() => conversionGraph(scoped.inRange, { out: t.flow.outflow, into: t.flow.inflow }), [scoped.inRange, t]);

  if (failed) return <Note>{a.failed}</Note>;
  if (!records) return <Note>{a.loading}</Note>;

  const money = currency === "ARS" ? "ARS" : "USD";
  const pct = (value: number | null) => (value == null ? "—" : `${formatNumber(value * 100, locale, 1)}%`);
  const share = (part: number) => (summary.effective > 0 ? `${formatNumber((part / summary.effective) * 100, locale, 0)}%` : "—");
  const first = records.reduce<string | null>((low, record) => (low == null || record.settled < low ? record.settled : low), null);
  const last = records.reduce<string | null>((high, record) => (high == null || record.settled > high ? record.settled : high), null);
  const rows = [...scoped.filtered].sort((x, y) => (x.settled < y.settled ? 1 : x.settled > y.settled ? -1 : 0)).slice(0, 80);
  const ratio = treasury.totals.repaid > 0 ? treasury.totals.borrowed / treasury.totals.repaid : null;
  // Demand and cut rates come from the result communiqués, not from the placements file: the placements'
  // channel filter, figures and notes do not apply to them.
  const results = view === "demand" || view === "cuts" || view === "calendar";
  // A range that ends before the first placement has no placements to sum: say so rather than show zeros.
  const before = first != null && range.to < first;
  // The placements' own charts start at the first placement: a range back to 2017 (the communiqués) would leave years blank.
  const placedFrom = first ? Math.min(toDay, Math.max(fromDay, dayNumber(first))) : fromDay;

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Chips
          label={a.currency}
          value={currency}
          onChange={setCurrency}
          options={[
            { id: "ARS", name: a.pesos },
            { id: "USD", name: a.dollars },
          ]}
        />
        {results ? null : (
          <label className="flex items-center gap-1.5 text-[11px] text-[var(--muted-strong)]">
            {a.channel}
            <select
              value={channel}
              onChange={(event) => setChannel(event.target.value as AuctionChannel | "all")}
              className="rounded border border-[var(--border-strong)] bg-[var(--panel)] px-1.5 py-1 text-[11px] text-[var(--ink)]"
            >
              {(["all", ...AUCTION_CHANNELS] as const).map((item) => (
                <option key={item} value={item}>
                  {a.channels[item]}
                </option>
              ))}
            </select>
          </label>
        )}
        {results ? null : <span className="text-[11px] tabular-nums text-[var(--muted)]">{scoped.filtered.length}</span>}
      </div>

      {results || !before ? null : <p className="mt-2 text-[11px] text-[var(--muted)]">{a.before(formatDay(dayNumber(first!), locale))}</p>}
      {results || before ? null : (
        <dl className="mt-2 flex flex-wrap gap-1.5">
          <Stat label={a.raised} value={formatCompact(summary.effective, locale)} hint={a.millions(money)} />
          <Stat label={a.firstIssue} value={share(summary.firstIssue)} hint={`${a.reopened}: ${share(summary.reopened)}`} />
          <Stat label={a.term} value={summary.termDays == null ? "—" : `${formatNumber(summary.termDays, locale, 0)} ${a.days}`} />
          <Stat label={a.rate} value={pct(summary.rate)} hint={realRate != null ? `${a.rateReal}: ${pct(realRate)}` : undefined} />
          <Stat label={a.interest} value={summary.impliedInterest > 0 ? formatCompact(summary.impliedInterest, locale) : "—"} hint={a.millions(money)} />
        </dl>
      )}

      <div className="mt-3">
        <Chips label={t.kinds.auctions} value={view} onChange={setView} options={AUCTION_VIEWS.map((id) => ({ id, name: a.views[id] ?? id }))} />
      </div>

      <div className="mt-2">
        {results ? <AuctionResultsView view={view as "demand" | "cuts" | "calendar"} currency={currency} context={context} tall={tall} /> : null}

        {view === "placed" ? (
          placed.series.length === 0 ? (
            <Note>{t.noData}</Note>
          ) : (
            <>
              <p className="text-[11px] text-[var(--muted)]">
                {a.monthly} · {measure === "effective" ? a.raised : a.nominal} · {a.millions(money)}
              </p>
              <ul className="mb-1 mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--muted-strong)]">
                {placed.series.map((item) => (
                  <li key={item.key} className="flex items-center gap-1.5">
                    <span className="inline-block h-2 w-2 rounded-full" style={{ background: item.color }} />
                    {item.label}
                  </li>
                ))}
              </ul>
              <TimeChart series={placed.series} fromDay={placedFrom} toDay={toDay} mark="stack" height={tall ? 380 : 230} locale={locale} label={a.monthly} totalLabel={t.total} />
            </>
          )
        ) : null}

        {view === "rates" ? (
          dots.length === 0 ? (
            <Note>{a.ratesEmpty}</Note>
          ) : (
            <>
              <p className="text-[11px] text-[var(--muted)]">{a.ratesTitle}</p>
              {currency === "ARS" && dots.some((dot) => dot.real) ? (
                <ul className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-[var(--muted-strong)]">
                  <li className="flex items-center gap-1.5">
                    <span className="inline-block h-2 w-2 rounded-full" style={{ background: PALETTE[0] }} />
                    {a.rate}
                  </li>
                  <li className="flex items-center gap-1.5">
                    <span className="inline-block h-2 w-2 rounded-full" style={{ background: PALETTE[1] }} />
                    {a.rateReal}
                  </li>
                </ul>
              ) : null}
              <RateDots dots={dots} fromDay={placedFrom} toDay={toDay} context={context} label={a.ratesTitle} asked={tall ? 320 : 210} />
            </>
          )
        ) : null}

        {view === "rollover" ? (
          treasury.days.length === 0 ? (
            <Note>{t.noData}</Note>
          ) : (
            <>
              <p className="text-[11px] text-[var(--muted)]">{a.rolloverTitle}</p>
              <dl className="mt-1 flex flex-wrap gap-1.5">
                <Stat label={a.rolloverRatio} value={ratio == null ? "—" : `${formatNumber(ratio * 100, locale, 0)}%`} />
                <Stat label={a.borrowed} value={formatCompact(treasury.totals.borrowed, locale)} hint={a.millions("ARS")} />
                <Stat label={a.repaid} value={formatCompact(treasury.totals.repaid, locale)} hint={a.millions("ARS")} />
                <Stat
                  label={a.net}
                  value={`${treasury.totals.borrowed >= treasury.totals.repaid ? "+" : "−"}${formatCompact(Math.abs(treasury.totals.borrowed - treasury.totals.repaid), locale)}`}
                  hint={a.millions("ARS")}
                />
                <Stat label={a.interestPaid} value={formatCompact(treasury.totals.interest, locale)} hint={a.millions("ARS")} />
              </dl>
              <ul className="mb-1 mt-2 flex flex-wrap gap-x-3 text-[11px] text-[var(--muted-strong)]">
                <li className="flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ background: PALETTE[0] }} />
                  {a.borrowed}
                </li>
                <li className="flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-full" style={{ background: PALETTE[1] }} />
                  {a.repaid}
                </li>
              </ul>
              <TimeChart
                series={[
                  { key: "borrowed", label: a.borrowed, color: PALETTE[0], days: treasury.days, values: treasury.borrowed, gap: 80, frequency: "M" },
                  { key: "repaid", label: a.repaid, color: PALETTE[1], days: treasury.days, values: treasury.repaid, gap: 80, frequency: "M" },
                ]}
                fromDay={fromDay}
                toDay={toDay}
                mark="bars"
                height={tall ? 300 : 190}
                locale={locale}
                label={a.rolloverTitle}
              />
              <p className="mt-2 text-[11px] text-[var(--muted)]">
                {a.net} · {a.millions("ARS")}
              </p>
              <TimeChart
                series={[{ key: "net", label: a.net, color: PALETTE[2], days: treasury.days, values: treasury.net, gap: 80, frequency: "M" }]}
                fromDay={fromDay}
                toDay={toDay}
                mark="bars"
                height={130}
                locale={locale}
                label={a.net}
              />
              <p className="mt-1 text-[11px] leading-snug text-[var(--muted)]">{a.rolloverNote}</p>
            </>
          )
        ) : null}

        {view === "routes" ? (
          routes.links.length === 0 ? (
            <Note>{a.routesEmpty}</Note>
          ) : (
            <>
              <p className="mb-1 text-[11px] text-[var(--muted)]">
                {a.routesTitle} · {routes.count}
              </p>
              <FlowChart nodes={routes.nodes} links={routes.links} unit="VN" context={context} label={a.routesTitle} tall={tall} />
              <p className="mt-1 text-[11px] leading-snug text-[var(--muted)]">{a.routesNote}</p>
            </>
          )
        ) : null}

        {view === "table" ? (
          // Eight columns do not fit a phone: a narrow widget lists each placement as a card instead.
          <div className="@container">
            <ul className={`${tall ? "max-h-[32rem]" : "max-h-80"} divide-y divide-[var(--border)] overflow-y-auto rounded border border-[var(--border)] text-[11px] @xl:hidden`}>
              {rows.map((record, position) => {
                const rate = impliedRate(record);
                const term = termDays(record);
                return (
                  <li key={`${record.settled}${record.instrument}${position}`} className="px-2 py-1.5">
                    <div className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 font-medium text-[var(--ink)]">{record.instrument}</span>
                      <span className="shrink-0 tabular-nums text-[var(--ink)]">{rate ? `${formatNumber(rate.annual * 100, locale, 1)}%${rate.real ? " + CER" : ""}` : "—"}</span>
                    </div>
                    <p className="text-[var(--muted-strong)]">
                      <span className="tabular-nums">{record.settled}</span> · {a.channels[auctionChannel(record)]} · {record.reopening ? a.isReopening : a.isNew}
                      {record.retired ? ` · ${a.replaces} ${record.retired}` : ""}
                    </p>
                    <p className="tabular-nums text-[var(--muted)]">
                      {a.nominal} {formatNumber(record.nominal, locale, 0)} · {a.raised} {record.effective == null ? "—" : formatNumber(record.effective, locale, 0)}
                      {record.price == null ? "" : ` · ${a.price} ${formatNumber(record.price, locale, 1)}`}
                      {record.matures ? ` · ${a.matures} ${record.matures}${term != null ? ` (${term} ${a.days})` : ""}` : ""}
                    </p>
                  </li>
                );
              })}
            </ul>
            <div className={`${tall ? "max-h-[32rem]" : "max-h-80"} hidden overflow-auto rounded border border-[var(--border)] @xl:block`}>
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 bg-[var(--panel-strong)] text-[var(--muted-strong)]">
                  <tr>
                    <th className="px-2 py-1 font-medium">{a.settled}</th>
                    <th className="px-2 py-1 font-medium">{a.instrument}</th>
                    <th className="px-2 py-1 font-medium">{a.kind}</th>
                    <th className="px-2 py-1 text-right font-medium">{a.nominal}</th>
                    <th className="px-2 py-1 text-right font-medium">{a.raised}</th>
                    <th className="px-2 py-1 text-right font-medium">{a.price}</th>
                    <th className="px-2 py-1 text-right font-medium">TEA ({a.estimated})</th>
                    <th className="px-2 py-1 text-right font-medium">{a.matures}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((record, position) => {
                    const rate = impliedRate(record);
                    const term = termDays(record);
                    return (
                      <tr key={`${record.settled}${record.instrument}${position}`} className="border-t border-[var(--border)] align-top">
                        <td className="whitespace-nowrap px-2 py-1 tabular-nums text-[var(--muted-strong)]">{record.settled}</td>
                        <td className="px-2 py-1 text-[var(--ink)] [overflow-wrap:anywhere]">
                          {record.instrument}
                          {record.retired ? (
                            <span className="block text-[10px] text-[var(--muted)]">
                              {a.replaces} {record.retired}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-2 py-1 text-[var(--muted-strong)]">
                          {a.channels[auctionChannel(record)]}
                          <span className="block text-[10px] text-[var(--muted)]">{record.reopening ? a.isReopening : a.isNew}</span>
                        </td>
                        <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">{formatNumber(record.nominal, locale, 0)}</td>
                        <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">{record.effective == null ? "—" : formatNumber(record.effective, locale, 0)}</td>
                        <td className="px-2 py-1 text-right tabular-nums text-[var(--muted-strong)]">{record.price == null ? "—" : formatNumber(record.price, locale, 1)}</td>
                        <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">
                          {rate ? `${formatNumber(rate.annual * 100, locale, 1)}%${rate.real ? " + CER" : ""}` : "—"}
                        </td>
                        <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums text-[var(--muted-strong)]">
                          {record.matures ?? "—"}
                          {term != null ? <span className="block text-[10px] text-[var(--muted)]">{term} {a.days}</span> : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-1 text-[11px] text-[var(--muted)]">{a.more(rows.length, scoped.filtered.length)}</p>
          </div>
        ) : null}
      </div>

      {results ? null : (
        <>
          <div className="mt-2 space-y-0.5 text-[11px] leading-snug text-[var(--muted)]">
            {view === "placed" && placed.skipped > 0 ? <p>{locale === "es" ? `${placed.skipped} colocaciones sin columna de efectivo no entran en la suma.` : `${placed.skipped} placements with no cash column are left out of the sum.`}</p> : null}
            {summary.rate != null ? <p>{a.rateNote(formatNumber(summary.rateCoverage * 100, locale, 0))}</p> : null}
            {summary.impliedInterest > 0 ? <p>{a.interestNote}</p> : null}
            {currency === "USD" ? <p>{a.dlk}</p> : null}
            <p>
              {a.source} {first && last ? a.coverage(first, last, records.length) : ""}.
            </p>
          </div>
          <details className="mt-1 text-[11px] text-[var(--muted-strong)]">
            <summary className="cursor-pointer select-none text-[var(--muted)] hover:text-[var(--ink)]">{a.notPublished}</summary>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {a.notPublishedList.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </details>
        </>
      )}
    </div>
  );
}

// ── Debt maturities ────────────────────────────────────────────────────────

let debtFile: Promise<DebtProfile> | null = null;

/** The schedule is its own chunk: only a panel that shows it, or a chat that is asked about it, downloads it. */
export function loadDebtProfile(): Promise<DebtProfile> {
  debtFile ??= import("@ciutatis/economy/debt-profile.json").then((mod) => {
    const file = mod as { default?: unknown };
    return readDebtProfile(file.default ?? mod);
  });
  return debtFile;
}

type MaturityView = "service" | "currency" | "instrument" | "table";
const MATURITY_VIEWS: MaturityView[] = ["service", "currency", "instrument", "table"];
/** At most this many instrument groups get a colour of their own. The others are drawn together, as the rest. */
const MAX_GROUPS = 6;

interface MaturityBar {
  year: number;
  yearTo?: number;
  parts: number[];
  total: number;
}
interface MaturityStack {
  names: string[];
  colors: string[];
  bars: MaturityBar[];
}

/** What each bar is made of, in one of the three ways the workbook splits a year. */
function maturityStack(profile: DebtProfile, view: Exclude<MaturityView, "table">, names: { capital: string; interest: string; rest: string; currencies: Record<DebtProfileCurrency, string> }): MaturityStack {
  const years = debtProfileTotals(profile);
  const span = (entry: { year: number; yearTo?: number }) => ({ year: entry.year, ...(entry.yearTo == null ? {} : { yearTo: entry.yearTo }) });
  if (view === "service") {
    return { names: [names.capital, names.interest], colors: [PALETTE[0], PALETTE[1]], bars: years.map((entry) => ({ ...span(entry), parts: [entry.capital, entry.interest], total: entry.total })) };
  }
  if (view === "currency") {
    const split = DEBT_PROFILE_CURRENCIES.map((currency) => new Map(debtProfileTotals(profile, currency).map((entry) => [entry.year, entry.total])));
    return {
      names: DEBT_PROFILE_CURRENCIES.map((currency) => names.currencies[currency]),
      colors: DEBT_PROFILE_CURRENCIES.map((_, position) => seriesColor(position)),
      bars: years.map((entry) => ({ ...span(entry), parts: split.map((part) => part.get(entry.year) ?? 0), total: entry.total })),
    };
  }
  // The top-level groups add up to the year. A colour stays with its group: the order is the workbook's, not the ranking.
  const top = profile.groups.filter((group) => group.parent == null);
  const totals = top.map((group) => ({ group, byYear: new Map(debtProfileGroupTotals(profile, group.key).map((entry) => [entry.year, entry.total])) }));
  const sized = totals.map((item) => ({ ...item, size: [...item.byYear.values()].reduce((sum, value) => sum + Math.abs(value), 0) }));
  const largest = new Set(
    [...sized]
      .sort((a, b) => b.size - a.size)
      .slice(0, sized.length > MAX_GROUPS ? MAX_GROUPS - 1 : MAX_GROUPS)
      .map((item) => item.group.key),
  );
  const kept = sized.filter((item) => largest.has(item.group.key));
  const folded = kept.length < sized.length;
  return {
    names: [...kept.map((item) => item.group.label), ...(folded ? [names.rest] : [])],
    colors: [...kept.map((_, position) => seriesColor(position)), ...(folded ? [REST] : [])],
    bars: years.map((entry) => {
      const parts = kept.map((item) => item.byYear.get(entry.year) ?? 0);
      // The rest is what the year holds beyond the groups drawn, so the bar is still the year's total.
      return { ...span(entry), parts: folded ? [...parts, entry.total - parts.reduce((sum, value) => sum + value, 0)] : parts, total: entry.total };
    }),
  };
}

const barLabel = (bar: { year: number; yearTo?: number }) => (bar.yearTo == null ? String(bar.year) : `${bar.year}–${bar.yearTo}`);

function MaturityBars({ stack, context, label, asked }: { stack: MaturityStack; context: PanelContext; label: string; asked: number }) {
  const { t, locale } = context;
  const [ref, width] = useWidth<HTMLDivElement>();
  const marks = useMarks(stack.bars.length);
  const hover = marks.index;
  const height = useChartHeight(asked);
  const margin = { left: 40, right: 6, top: 8, bottom: 20 };
  const plotWidth = Math.max(10, width - margin.left - margin.right);
  const plotHeight = height - margin.top - margin.bottom;
  const slot = plotWidth / Math.max(1, stack.bars.length);
  const ticks = niceTicks(0, Math.max(1, ...stack.bars.map((bar) => bar.total)), height > 400 ? 6 : 4).filter((tick) => tick >= 0);
  const top = ticks[ticks.length - 1] ?? 1;
  const y = (value: number) => margin.top + (1 - value / top) * plotHeight;
  const wide = Math.max(2, Math.min(34, slot - (slot > 12 ? 4 : 1)));
  // A year label needs about thirty pixels. Narrower than that, every second or third one is written.
  const every = Math.max(1, Math.ceil(30 / Math.max(1, slot)));
  const read = hover != null ? stack.bars[hover] : undefined;
  const money = (value: number) => formatNumber(value, locale, 0);
  const reading: MarkReading | null =
    read && hover != null && width > 0
      ? {
          x: margin.left + slot * (hover + 0.5),
          y: margin.top,
          title: barLabel(read),
          rows: [
            ...stack.names.flatMap((name, position) => {
              const part = read.parts[position] ?? 0;
              return Math.round(part) === 0 ? [] : [{ key: name, label: name, value: money(part), color: stack.colors[position] }];
            }),
            { key: "total", label: t.maturities.total, value: money(read.total) },
          ],
        }
      : null;
  return (
    <MarkFrame ref={ref} marks={marks} reading={reading} label={label} hint={t.chart.keys} width={width} height={height} asked={asked}>
      {width > 0 ? (
        <svg width={width} height={height} aria-hidden="true" className="block select-none">
          {ticks.map((tick) => (
            <g key={tick}>
              <line x1={margin.left} x2={margin.left + plotWidth} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "var(--border-strong)" : "var(--border)"} />
              <text x={margin.left - 5} y={y(tick) + 3} textAnchor="end" fontSize={10} fill="var(--muted)">
                {formatCompact(tick, locale)}
              </text>
            </g>
          ))}
          {stack.bars.map((bar, position) => {
            const cx = margin.left + slot * (position + 0.5);
            let base = 0;
            const last = position === stack.bars.length - 1;
            return (
              <g key={bar.year}>
                {bar.parts.map((part, layer) => {
                  const from = base;
                  base += Math.max(0, part);
                  const tall = y(from) - y(base);
                  if (tall < 0.5) return null;
                  // Two pixels of surface between the parts of one bar.
                  const gap = tall > 4 && layer > 0 ? 2 : 0;
                  return <rect key={layer} x={cx - wide / 2} y={y(base)} width={wide} height={Math.max(0.5, tall - gap)} fill={stack.colors[layer]} fillOpacity={hover == null || hover === position ? 1 : 0.45} />;
                })}
                {/* The last label is always written, so one that would sit within forty pixels of it is left out. */}
                {last || (position % every === 0 && (stack.bars.length - 1 - position) * slot >= 40) ? (
                  <text x={last && bar.yearTo != null ? margin.left + plotWidth : cx} y={height - 6} textAnchor={last && bar.yearTo != null ? "end" : "middle"} fontSize={10} fill="var(--muted)">
                    {bar.yearTo == null ? bar.year : `${bar.year}+`}
                  </text>
                ) : null}
                <rect
                  x={cx - slot / 2}
                  y={margin.top}
                  width={slot}
                  height={plotHeight}
                  fill="transparent"
                  onPointerEnter={() => marks.point(position)}
                  onPointerDown={() => marks.point(position)}
                  onPointerLeave={marks.leave}
                />
              </g>
            );
          })}
        </svg>
      ) : null}
    </MarkFrame>
  );
}

export function MaturitiesBody({ context, tall = false, table = false }: { context: PanelContext; tall?: boolean; table?: boolean }) {
  const { t, locale } = context;
  const m = t.maturities;
  const [profile, setProfile] = useState<DebtProfile | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<MaturityView>("service");
  const view: MaturityView = table ? "table" : chosen;

  useEffect(() => {
    let cancelled = false;
    loadDebtProfile().then(
      (loaded) => {
        if (!cancelled) setProfile(loaded);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const names = useMemo(() => ({ capital: m.capital, interest: m.interest, rest: m.rest, currencies: m.currencies }), [m]);
  const stack = useMemo(() => (profile && view !== "table" ? maturityStack(profile, view, names) : null), [profile, view, names]);
  const years = useMemo(() => (profile ? debtProfileTotals(profile) : []), [profile]);
  const byCurrency = useMemo(
    () => (profile ? DEBT_PROFILE_CURRENCIES.map((currency) => new Map(debtProfileTotals(profile, currency).map((entry) => [entry.year, entry.total]))) : []),
    [profile],
  );

  if (failed) return <Note>{m.failed}</Note>;
  if (!profile) return <Note>{m.loading}</Note>;

  const money = (value: number) => formatNumber(value, locale, 0);
  const capital = years.reduce((sum, entry) => sum + entry.capital, 0);
  const interest = years.reduce((sum, entry) => sum + entry.interest, 0);
  const firstYear = Number(profile.firstYearFrom.slice(0, 4));
  // The first year of the schedule is a part of a year, so the first whole one is the one after it.
  const next = years.find((entry) => entry.year > firstYear && entry.yearTo == null);
  const lastSpan = years.find((entry) => entry.yearTo != null);

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        {table ? null : <Chips value={chosen} options={MATURITY_VIEWS.map((id) => ({ id, name: m.views[id] }))} onChange={setChosen} label={m.view} />}
      </div>
      <dl className="mb-2 flex flex-wrap gap-2">
        <Stat label={m.totalCapital} value={money(capital)} hint={m.whole} />
        <Stat label={m.totalInterest} value={money(interest)} hint={m.whole} />
        {next ? <Stat label={m.nextYear(next.year)} value={money(next.total)} hint={m.both} /> : null}
      </dl>

      {stack ? (
        <>
          <MaturityBars stack={stack} context={context} label={m.chart} asked={tall ? 360 : 220} />
          <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--muted-strong)]">
            {stack.names.map((name, position) => (
              <li key={name} className="flex items-center gap-1">
                <span aria-hidden className="inline-block h-2 w-2 rounded-sm" style={{ background: stack.colors[position] }} />
                {name}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className={`${tall ? "max-h-[32rem]" : "max-h-80"} overflow-auto rounded border border-[var(--border)]`}>
          <table className="w-full min-w-[36rem] text-left text-[11px]">
            <thead className="sticky top-0 bg-[var(--panel-strong)] text-[var(--muted-strong)]">
              <tr>
                <th className="px-2 py-1 font-medium">{m.year}</th>
                <th className="px-2 py-1 text-right font-medium">{m.capital}</th>
                <th className="px-2 py-1 text-right font-medium">{m.interest}</th>
                <th className="px-2 py-1 text-right font-medium">{m.total}</th>
                {DEBT_PROFILE_CURRENCIES.map((currency) => (
                  <th key={currency} className="px-2 py-1 text-right font-medium">
                    {m.currencies[currency]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {years.map((entry) => (
                <tr key={entry.year} className="border-t border-[var(--border)]">
                  <td className="whitespace-nowrap px-2 py-1 tabular-nums text-[var(--muted-strong)]">{barLabel(entry)}</td>
                  <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">{money(entry.capital)}</td>
                  <td className="px-2 py-1 text-right tabular-nums text-[var(--ink)]">{money(entry.interest)}</td>
                  <td className="px-2 py-1 text-right font-semibold tabular-nums text-[var(--ink)]">{money(entry.total)}</td>
                  {byCurrency.map((part, position) => (
                    <td key={DEBT_PROFILE_CURRENCIES[position]} className="px-2 py-1 text-right tabular-nums text-[var(--muted-strong)]">
                      {money(part.get(entry.year) ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-2 space-y-0.5 text-[11px] leading-snug text-[var(--muted)]">
        <p>{m.asOf(formatDay(dayNumber(profile.asOf), locale))}</p>
        <p>
          {m.firstYear(firstYear, formatDay(dayNumber(profile.firstYearFrom), locale))} {lastSpan?.yearTo != null ? m.lastSpan(lastSpan.year, lastSpan.yearTo) : ""}
        </p>
        <p>{m.snapshot}</p>
        <p>
          {t.source}: {profile.source} {profile.license}. {m.sheets(profile.sheets.capital, profile.sheets.interest)}
        </p>
      </div>
    </div>
  );
}
