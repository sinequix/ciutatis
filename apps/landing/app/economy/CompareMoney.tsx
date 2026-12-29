import { useMemo, useState } from "react";
import {
  AUCTION_RESULT_KINDS,
  SERIES,
  auctionChannel,
  auctionCalendarSummary,
  auctionDemand,
  auctionSummary,
  compareFlow,
  comparePoints,
  cutAnnualRate,
  isoDay,
  paymentCurrency,
  purchaseVersusStock,
  readAuctionResults,
  readAuctions,
  reservesBridge,
  type AuctionCut,
  type AuctionRecord,
  type CompareStretch,
  type FlowRow,
  type FlowSide,
  type PaymentCurrency,
  type WidgetSpec,
} from "@ciutatis/economy";
import type { Locale } from "../../lib/routes";
import { Note, Sources } from "./Analytics";
import { CompareTable, Loading, Notes, PointHead, StretchBadge, StretchHead, Switch, formatNumber, stretchFill, useLoaded, useStretches, type CompareCell, type CompareRow, type CompareSection, type Comparing } from "./CompareParts";
import { fillOf } from "./ComparePoints";
import { COMPARE_COPY } from "./compare-copy";
import { loadDebtProfile } from "./Money";
import { dayNumber, formatDay, type PanelContext } from "./lib";
import { FOCUS_RING } from "./shell";

/**
 * Money. A stock is read at each point. What moves is summed over each
 * stretch between two points, and stretches of different length are compared
 * by what moved per month: a longer one always adds up to more.
 */

const MONTH = 365.25 / 12;

const largest = (rows: Array<{ cells: CompareCell[] }>) => Math.max(0, ...rows.flatMap((row) => row.cells.map((cell) => Math.abs(cell.value ?? 0)))) || undefined;

/** An amount, always in full. Shortening the ones over a million left "790.609" beside "12,8 M" in one row, under a unit that is millions already. */
const amountOf = (value: number, locale: Locale) => formatNumber(value, locale, Math.abs(value) < 10 ? 1 : 0);

/** What is left unexplained is often the rounding of the source. Under 1/10,000 of the largest figure shown it is a zero. */
const settledRest = (value: number | null, top: number) => (value != null && Math.abs(value) < 1e-4 * top ? 0 : value);

function StretchedTable({ sections, stretches, comparing, corner }: { sections: CompareSection[]; stretches: CompareStretch[]; comparing: Comparing; corner: string }) {
  const { c, points } = comparing;
  return (
    <CompareTable
      comparing={comparing}
      corner={corner}
      heads={stretches.map((stretch) => (
        <StretchHead key={stretch.start} stretch={stretch} comparing={comparing} />
      ))}
      fills={stretches.map(stretchFill)}
      ends={points.length > 2 ? c.changes : null}
      sections={sections}
    />
  );
}

const stretchNotes = ({ points, c, context: { index } }: Comparing, ids: string[] = []) =>
  [c.stretchReading, ids.some((id) => index.get(id) && index.get(id)?.frequency !== "D") ? c.wholePeriods : "", points.length === 2 ? c.priorHint : ""].filter(Boolean);

// ── Money flows ────────────────────────────────────────────────────────────

const SIDES: FlowSide[] = ["in", "out", "move", "result", "rest"];

export function CompareSankey({ widget, comparing }: { widget: WidgetSpec; comparing: Comparing }) {
  const { c, locale, context } = comparing;
  const { index, t } = context;
  const stretches = useStretches(comparing);
  const [per, setPer] = useState<"month" | "total">("month");
  const [open, setOpen] = useState(false);
  const flow = widget.flow ?? "reserves";
  const { rows, graphs } = useMemo(() => compareFlow(index, flow, stretches, locale), [index, flow, stretches, locale]);
  if (rows.length === 0) return <Note>{t.noData}</Note>;

  const sideName: Record<FlowSide, string> = { in: c.in, out: c.out, move: c.moves, result: c.results, rest: c.rest };
  // The largest of its own currency: the money circuit has pesos and dollars, and next to pesos every remainder in dollars is small.
  const topOf = (unit: FlowRow["unit"]) => Math.max(0, ...rows.flatMap((row) => (row.unit === unit ? row.amounts.map((amount) => Math.abs((per === "month" ? amount?.perMonth : amount?.total) ?? 0)) : [])));
  const settled = (row: FlowRow, value: number | null) => (row.side === "rest" ? settledRest(value, topOf(row.unit)) : value);
  const toRow = (row: FlowRow): CompareRow => ({
    id: row.id,
    label: row.label,
    inside: row.parent != null,
    strong: row.side === "result" || rows.some((other) => other.parent === row.id),
    cells: row.amounts.map((amount, at) => {
      if (!amount) return { value: null };
      const whole = Math.abs(amount.months - (stretches[at]?.months ?? 0)) < 1;
      return {
        value: settled(row, per === "month" ? amount.perMonth : amount.total),
        // A source that is behind covers less of the last stretch than its length says.
        ...(whole ? {} : { note: c.covered(formatNumber(amount.months, locale, 1)) }),
      };
    }),
    kind: "amount",
    unit: { suffix: "", digits: 0 },
    format: (value) => amountOf(value, locale),
  });

  const grouped = rows.some((row) => row.parent);
  const units = [...new Set(rows.map((row) => row.unit))];
  const sections = units.flatMap((unit) => {
    const own = rows.filter((row) => row.unit === unit);
    const band = graphs.flatMap((graph) => graph.bands ?? []).find((item) => item.unit === unit)?.label;
    const made = SIDES.flatMap((side): CompareSection[] => {
      const top = own.filter((row) => row.side === side && !row.parent);
      if (top.length === 0) return [];
      const listed = top.flatMap((row) => [row, ...(open ? own.filter((other) => other.parent === row.id) : [])]);
      return [{ id: `${unit ?? ""}${side}`, title: band ? `${band} · ${sideName[side]}` : sideName[side], rows: listed.map(toRow) }];
    });
    // One scale for the whole currency, so a bar of what comes in can be read against one of what goes out.
    const max = largest(made.flatMap((section) => section.rows));
    return made.map((section) => ({ ...section, rows: section.rows.map((row) => ({ ...row, max })) }));
  });
  const last = graphs[graphs.length - 1];
  const ids = [...new Set(graphs.flatMap((graph) => graph.seriesIds))];
  const missing = [...new Set(graphs.flatMap((graph) => graph.missing))];
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Switch
          label={c.show}
          value={per}
          onChange={setPer}
          options={[
            { id: "month", name: c.perMonth },
            { id: "total", name: c.totals },
          ]}
        />
        {grouped ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className={`min-h-7 pointer-coarse:min-h-10 rounded border border-[var(--border)] px-2 text-[11px] font-medium text-[var(--muted-strong)] transition-colors hover:border-[var(--ink)] hover:text-[var(--ink)] ${FOCUS_RING}`}
          >
            {open ? c.noDetail : c.detail}
          </button>
        ) : null}
      </div>
      <StretchedTable sections={sections} stretches={stretches} comparing={comparing} corner={last?.unit ?? ""} />
      <Sources
        ids={ids}
        context={context}
        notes={[...(per === "month" && stretches.length > 2 ? [c.perMonthHint] : []), ...stretchNotes(comparing, ids), ...(missing.length > 0 ? [`${c.notRead}: ${missing.join(", ")}.`] : []), ...(last?.notes ?? [])]}
      />
    </div>
  );
}

type StretchFlows = Awaited<ReturnType<typeof purchaseVersusStock>> & { months: number };

export function CompareFlows({comparing }: { comparing: Comparing }) {
  const { c, locale, context } = comparing;
  const { store, index, t } = context;
  const stretches = useStretches(comparing);
  const key = stretches.map((item) => item.from + item.to).join();
  const { data, error } = useLoaded(
    () =>
      Promise.all(
        stretches.map(async ({ from, to }): Promise<StretchFlows | null> => {
          // The stock on the first day is the last one published by then. Counted from the day after, one stretch ends where the next begins.
          const start = index.at(SERIES.reserves, dayNumber(from));
          const end = index.at(SERIES.reserves, dayNumber(to));
          if (!start || !end || end.day <= start.day) return null;
          return { ...(await purchaseVersusStock(store, isoDay(start.day), isoDay(end.day))), months: (end.day - start.day) / MONTH };
        }),
      ),
    key,
  );
  if (error) return <Note>{error}</Note>;
  if (!data) return <Loading />;
  // The points moved and their figures are on the way.
  if (data.length !== stretches.length) return <Loading />;
  const model = data.find((item) => item != null);
  if (!model) return <Note>{c.noData}</Note>;
  const row = (id: string, label: string, pick: (item: StretchFlows) => number | null, strong = false): CompareRow => ({
    id,
    label,
    strong,
    cells: data.map((item) => {
      const value = item ? pick(item) : null;
      return { value: value == null || !item ? null : value / item.months, ...(value == null ? {} : { title: `${c.totals}: ${formatNumber(value, locale, 0)}` }) };
    }),
    kind: "amount",
    unit: { suffix: "", digits: 0 },
    format: (value) => formatNumber(value, locale, 0),
  });
  const flows = [
    ...model.flows.map((flow) => row(flow.id, flow.title, (item) => item.flows.find((other) => other.id === flow.id)?.sum ?? null)),
    row("stock", t.stockChange, (item) => item.stockChange, true),
  ];
  const rest = row("residual", t.residual, (item) => item.residual);
  const top = largest(flows) ?? 0;
  const rows = [...flows, { ...rest, cells: rest.cells.map((cell) => ({ ...cell, value: settledRest(cell.value, top) })) }];
  const max = largest(rows);
  return (
    <div>
      <StretchedTable sections={[{ id: "all", rows: rows.map((item) => ({ ...item, max })) }]} stretches={stretches} comparing={comparing} corner={`${t.usdMillions} · ${c.perMonth.toLowerCase()}`} />
      <Sources ids={[SERIES.reserves, ...model.flows.map((flow) => flow.id)]} context={context} notes={[...(comparing.points.length > 2 ? [c.perMonthHint] : []), ...stretchNotes(comparing), c.calculated]} />
    </div>
  );
}

// ── Reserves bridge ────────────────────────────────────────────────────────

export function CompareBridge({ comparing }: { comparing: Comparing }) {
  const { c, locale, context, points } = comparing;
  const { store, index, t } = context;
  const { data, error } = useLoaded(
    () =>
      Promise.all(
        points.map(async (date) => {
          const found = index.at(SERIES.reserves, dayNumber(date));
          return found ? { day: found.day, steps: await reservesBridge(store, isoDay(found.day)) } : null;
        }),
      ),
    points.join(),
  );
  if (error) return <Note>{error}</Note>;
  if (!data) return <Loading />;
  // The points moved and their figures are on the way.
  if (data.length !== points.length) return <Loading />;
  const model = data.find((item) => item != null);
  if (!model) return <Note>{c.noData}</Note>;
  // A subtracted line with no datum that day is not taken off, so the remainder of that point says it is not like the others.
  const partial = data.map((item) => item != null && item.steps.some((step) => step.operation === "subtract" && step.value == null));
  const rows = model.steps.map(
    (step): CompareRow => ({
      id: step.id,
      label: `${step.title} (${(t.operation[step.operation] ?? step.operation).toLowerCase()})`,
      strong: step.operation === "total" || step.operation === "remainder",
      cells: data.map((item, at) => {
        const value = item?.steps.find((other) => other.id === step.id)?.value ?? null;
        if (value == null || !item) return { value: null };
        const note = step.operation === "total" ? formatDay(item.day, locale) : step.operation === "remainder" && partial[at] ? c.notAllSubtracted : undefined;
        return { value, day: item.day, note };
      }),
      kind: "amount",
      unit: { suffix: "", digits: 0 },
      format: (value) => formatNumber(value, locale, 0),
    }),
  );
  const max = largest(rows);
  return (
    <div>
      <CompareTable
        comparing={comparing}
        corner={context.t.usdMillions}
        heads={points.map((date, at) => (
          <PointHead key={at} at={at} date={date} locale={locale} />
        ))}
        fills={points.map((_, at) => fillOf(at))}
        ends={<StretchBadge stretch={{ start: 0, end: points.length - 1 }} c={c} />}
        byPoint
        sections={[{ id: "all", rows: rows.map((row) => ({ ...row, max })) }]}
      />
      <Sources ids={[SERIES.reserves]} context={context} notes={[c.reading, ...(partial.some(Boolean) ? [c.notAllSubtractedHint] : []), c.calculated]} />
    </div>
  );
}

// ── Treasury auctions ──────────────────────────────────────────────────────

let placements: Promise<AuctionRecord[]> | null = null;
let results: Promise<AuctionCut[]> | null = null;

/** The same files the card reads without a comparison, each its own chunk. */
function loadPlacements(): Promise<AuctionRecord[]> {
  placements ??= import("@ciutatis/economy/auctions.json").then((mod) => readAuctions((mod as { default?: unknown }).default ?? mod));
  return placements;
}

function loadResults(): Promise<AuctionCut[]> {
  results ??= import("@ciutatis/economy/auction-results.json").then((mod) => readAuctionResults((mod as { default?: unknown }).default ?? mod));
  return results;
}

/** The months of a stretch a file covers, from its first record on. Null when the stretch ends before it. */
function coveredMonths({ from, to }: CompareStretch, first: string): number | null {
  const start = Math.max(dayNumber(from), dayNumber(first) - 1);
  const days = dayNumber(to) - start;
  return days > 0 ? days / MONTH : null;
}

const within = (date: string, { from, to }: CompareStretch) => date > from && date <= to;

export function CompareAuctions({ widget, comparing }: { widget: WidgetSpec; comparing: Comparing }) {
  const { c, locale, context } = comparing;
  const { t, index } = context;
  const a = t.auctions;
  const r = a.results;
  const stretches = useStretches(comparing);
  const [currency, setCurrency] = useState<PaymentCurrency>("ARS");
  const view = widget.view ?? "placed";
  const communiques = view === "demand" || view === "cuts" || view === "calendar";
  const { data, error } = useLoaded(
    async () => (view === "rollover" ? {} : communiques ? { cuts: await loadResults() } : { records: await loadPlacements() }) as { cuts?: AuctionCut[]; records?: AuctionRecord[] },
    view === "rollover" ? "none" : communiques ? "results" : "placements",
  );
  const read = useMemo((): { sections: CompareSection[]; first: string | null; corner: string; notes: string[]; ids: string[] } | null => {
    if (!data) return null;
    const amount = (id: string, label: string, values: Array<number | null>, strong = false): CompareRow => ({
      id,
      label,
      strong,
      cells: values.map((value) => ({ value })),
      kind: "amount",
      unit: { suffix: "", digits: 0 },
      format: (value) => amountOf(value, locale),
    });
    const percent = (id: string, label: string, values: Array<number | null>): CompareRow => ({
      ...amount(id, label, values),
      kind: "rate",
      unit: { suffix: c.points100, digits: 1 },
      format: (value) => `${formatNumber(value, locale, 1)}%`,
    });
    const scaled = (rows: CompareRow[]) => {
      const max = largest(rows);
      return rows.map((row) => ({ ...row, max }));
    };
    const times100 = (value: number | null) => (value == null ? null : value * 100);

    if (view === "rollover") {
      const { rows, graphs } = compareFlow(index, "debt", stretches, locale);
      const side = (wanted: FlowSide) =>
        stretches.map((_, at) => {
          const found = rows.filter((row) => row.side === wanted).flatMap((row) => row.amounts[at] ?? []);
          return found.length > 0 ? found.reduce((sum, item) => sum + (item.perMonth ?? 0), 0) : null;
        });
      const [borrowed, repaid] = [side("in"), side("out")];
      const both = (join: (one: number, other: number) => number) => borrowed.map((one, at) => (one != null && repaid[at] != null ? join(one, repaid[at] as number) : null));
      return {
        sections: [
          { id: "ratio", rows: [percent("ratio", a.rolloverRatio, both((one, other) => (one / other) * 100))] },
          { id: "money", title: c.perMonth, rows: scaled([amount("borrowed", a.borrowed, borrowed), amount("repaid", a.repaid, repaid), amount("net", a.net, both((one, other) => one - other), true)]) },
        ],
        first: null,
        corner: graphs[0]?.unit ?? "",
        notes: [a.rolloverNote],
        ids: [...new Set(graphs.flatMap((graph) => graph.seriesIds))],
      };
    }

    if (data.cuts) {
      const all = data.cuts.filter((cut) => cut.currency === currency);
      const first = all.reduce<string | null>((low, cut) => (low == null || cut.date < low ? cut.date : low), null);
      if (!first) return { sections: [], first: null, corner: "", notes: [], ids: [] };
      const parts = stretches.map((stretch) => ({ months: coveredMonths(stretch, first), cuts: all.filter((cut) => within(cut.date, stretch)) }));
      if (view === "calendar") {
        // The stretch bounds, not the first and last auction inside it: a month with no auction still has maturities.
        const byStretch = stretches.map((stretch) => auctionCalendarSummary(data.cuts ?? [], { currency, from: stretch.from, to: stretch.to }));
        return {
          sections: [
            {
              id: "calendar",
              rows: [
                percent("rate", r.effectiveRate, byStretch.map((sum) => (sum.effectiveRate == null ? null : sum.effectiveRate * 100))),
                percent("rollover", r.rolloverRatio, byStretch.map((sum) => (sum.rollover == null ? null : sum.rollover * 100))),
              ],
            },
            {
              id: "money",
              title: c.perMonth,
              rows: scaled([
                amount("awarded", r.awardedAmount, byStretch.map((sum) => sum.awarded)),
                amount("maturing", r.amountDue, byStretch.map((sum) => sum.maturing)),
              ]),
            },
          ],
          first,
          corner: r.faceValue(currency),
          notes: [r.calendarNote, r.sourceCalendar],
          ids: [],
        };
      }
      if (view === "demand") {
        const sums = parts.map(({ months, cuts }) => {
          if (months == null) return null;
          const days = auctionDemand(cuts);
          const total = (pick: (day: (typeof days)[number]) => number) => days.reduce((sum, day) => sum + pick(day), 0);
          return { count: days.length / months, offered: total((day) => day.offered) / months, awarded: total((day) => day.awarded) / months };
        });
        return {
          sections: [
            {
              id: "cover",
              rows: [
                {
                  ...amount("cover", `${r.cover} (${r.coverHint})`, sums.map((sum) => (sum && sum.awarded > 0 ? sum.offered / sum.awarded : null)), true),
                  kind: "rate",
                  unit: { suffix: "", digits: 2 },
                  format: (value: number) => formatNumber(value, locale, 2),
                },
              ],
            },
            { id: "money", title: c.perMonth, rows: scaled([amount("offered", r.offered, sums.map((sum) => sum?.offered ?? null)), amount("awarded", r.awarded, sums.map((sum) => sum?.awarded ?? null))]) },
            { id: "count", rows: [{ ...amount("count", c.auctionCount, sums.map((sum) => sum?.count ?? null)), format: (value: number) => formatNumber(value, locale, 1) }] },
          ],
          first,
          corner: r.faceValue(currency),
          notes: [r.source],
          ids: [],
        };
      }
      const kinds = AUCTION_RESULT_KINDS.filter((kind) => parts.some((part) => part.cuts.some((cut) => cut.kind === kind && cutAnnualRate(cut))));
      return {
        sections: [
          {
            id: "cuts",
            rows: kinds.map((kind) =>
              percent(
                kind,
                r.kinds[kind] ?? kind,
                parts.map(({ cuts }) => {
                  let weight = 0;
                  let sum = 0;
                  for (const cut of cuts) {
                    const rate = cut.kind === kind ? cutAnnualRate(cut) : null;
                    if (!rate || !cut.awarded) continue;
                    weight += cut.awarded;
                    sum += rate.annual * 100 * cut.awarded;
                  }
                  return weight > 0 ? sum / weight : null;
                }),
              ),
            ),
          },
        ],
        first,
        corner: r.kinds ? c.series : "",
        notes: [c.cutWeight, r.basisNote, r.source],
        ids: [],
      };
    }

    const routes = view === "routes";
    const all = (data.records ?? []).filter((record) => auctionChannel(record) === (routes ? "conversion" : "auction") && (routes || paymentCurrency(record) === currency));
    // The file covers every channel from its first record, whether or not this one has placements that day.
    const first = (data.records ?? []).reduce<string | null>((low, record) => (low == null || record.settled < low ? record.settled : low), null);
    if (!first) return { sections: [], first: null, corner: "", notes: [], ids: [] };
    const parts = stretches.map((stretch) => {
      const months = coveredMonths(stretch, first);
      if (months == null) return null;
      const records = all.filter((record) => within(record.settled, stretch));
      return { months, records, sum: auctionSummary(records), real: auctionSummary(records, { real: true }) };
    });
    const each = (pick: (part: NonNullable<(typeof parts)[number]>) => number | null) => parts.map((part) => (part ? pick(part) : null));
    const count = { ...amount("count", routes ? c.conversions : c.count, each((part) => part.records.length / part.months)), format: (value: number) => formatNumber(value, locale, 1) };
    if (routes) {
      return { sections: [{ id: "count", rows: [count] }], first, corner: "", notes: [a.routesNote, a.source], ids: [] };
    }
    const money: CompareSection = { id: "money", title: c.perMonth, rows: scaled([amount("raised", a.raised, each((part) => part.sum.effective / part.months), true)]) };
    const rates: CompareSection = {
      id: "rates",
      title: a.views.rates,
      rows: [
        percent("rate", a.rate, each((part) => times100(part.sum.rate))),
        ...(currency === "ARS" ? [percent("real", a.rateReal, each((part) => times100(part.real.rate)))] : []),
      ],
    };
    const terms: CompareSection = {
      id: "terms",
      title: c.terms,
      rows: [
        { ...amount("term", `${a.term} (${a.days})`, each((part) => part.sum.termDays)) },
        percent("fresh", c.freshShare, each((part) => (part.sum.effective > 0 ? (part.sum.firstIssue / part.sum.effective) * 100 : null))),
        count,
      ],
    };
    return {
      sections: view === "rates" ? [rates, money, terms] : [money, terms, rates],
      first,
      corner: a.millions(currency),
      notes: [c.auctionsOnly, a.source],
      ids: [],
    };
  }, [data, view, currency, stretches, index, locale, a, r, c]);

  if (error) return <Note>{communiques ? r.failed : a.failed}</Note>;
  if (!read) return <Loading />;
  const empty = read.sections.every((section) => section.rows.every((row) => row.cells.every((cell) => cell.value == null)));
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-[var(--ink)]">{a.views[view]}</p>
        {view === "rollover" || view === "routes" ? null : (
          <Switch
            label={a.currency}
            value={currency}
            onChange={setCurrency}
            options={[
              { id: "ARS", name: a.pesos },
              { id: "USD", name: a.dollars },
            ]}
          />
        )}
      </div>
      {empty ? <Note>{t.noData}</Note> : <StretchedTable sections={read.sections} stretches={stretches} comparing={comparing} corner={read.corner} />}
      {read.ids.length > 0 ? <Sources ids={read.ids} context={context} /> : null}
      <Notes
        items={[
          ...read.notes,
          // Only when it bears on what is shown.
          read.first && stretches.some((stretch) => stretch.from < (read.first as string)) ? c.starts(formatDay(dayNumber(read.first), locale)) : "",
          ...stretchNotes(comparing, read.ids),
          c.calculated,
        ]}
      />
    </div>
  );
}

// ── Maturities ─────────────────────────────────────────────────────────────

/** Goes above the maturity profile, which is one photograph and is drawn as always. Nothing without a comparison. */
export function MaturitiesNotice({ context }: { context: PanelContext }) {
  const c = COMPARE_COPY[context.locale];
  const { data } = useLoaded(loadDebtProfile, "profile");
  if (!data || comparePoints(context.compare).length === 0) return null;
  return (
    <p role="note" className="mb-2 rounded bg-[var(--panel-strong)] px-3 py-2 text-[11px] leading-snug text-[var(--muted-strong)]">
      {c.oneProfile(formatDay(dayNumber(data.asOf), context.locale))}
    </p>
  );
}
