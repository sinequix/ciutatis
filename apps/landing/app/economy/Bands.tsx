import { BAND_MODES, dayNumber, indexAtOrBefore, pairOf, pairRef, sigmaBands, type BandsSpec, type PairForm, type SeriesIndex, type SeriesRef, type SigmaBands, type WidgetSpec } from "@ciutatis/economy";
import type { PlotBand, PlotEdge, PlotLine } from "./Chart";
import { PeriodPills, Pills, type LegendItem } from "./Controls";
import { BAND_COLORS, cardDigits, formatCompact, formatDay, formatEdge, formatValue, shortName, type BuiltSeries, type PanelContext } from "./lib";

/**
 * The chart of one series with its mean and its ±kσ. Everything here is a
 * reading of that series, computed for the screen: the table view and the
 * download never see it.
 */

const levelKey = (level: BandsSpec["levels"][number]) => `sigma-${level}`;
const MEAN_KEY = "sigma-mean";
const LEVEL_STYLE = { 1: "dashed", 2: "dotted", 3: "dotted" } as const;

/** "GD30/AL30" for two series with a ticker. Null for anything else, which already has its own title. */
export function pairName(index: SeriesIndex, ref: SeriesRef | undefined): string | null {
  const pair = pairOf(ref);
  if (!pair) return null;
  const names = [shortName(index, pair.a), shortName(index, pair.b)];
  return names.every((name) => name.length <= 6) ? names.join("/") : null;
}

export interface BandsPlot {
  stats: SigmaBands;
  /** Decimals of every figure of the card. They follow σ, since a ratio whose bands are thousandths apart needs them, and stop at the ones the source publishes. */
  digits: number;
  lines: PlotLine[];
  bands: PlotBand[];
  edges: PlotEdge[];
  legend: LegendItem[];
  note: (day: number) => string | null;
}

/** The layers of a chart with bands, from its first series. */
export function bandsPlot(item: BuiltSeries, spec: BandsSpec, fromDay: number, hidden: ReadonlySet<string>, context: Pick<PanelContext, "t" | "locale">): BandsPlot {
  const { t, locale } = context;
  const { suffix } = item.unit;
  const stats = sigmaBands(item.lead ?? item.points, spec, fromDay);
  const { days, last } = stats;
  const digits = cardDigits(item.points.values, last?.sd ?? Number.NaN);
  const write = (value: number) => `${formatEdge(value, locale, digits)}${suffix}`;
  const lines: PlotLine[] = [];
  const bands: PlotBand[] = [];
  // The value first and the widest level last: with no room for all, the last ones are left out.
  const edges: PlotEdge[] = [];
  const legend: LegendItem[] = [{ key: MEAN_KEY, label: t.bands.mean, color: BAND_COLORS.mean, style: "dashed" }];

  if (last && !hidden.has(item.key)) edges.push({ key: `last-${item.key}`, value: last.value, text: write(last.value), color: item.color, strong: true });
  if (!hidden.has(MEAN_KEY)) {
    lines.push({ key: MEAN_KEY, label: t.bands.mean, color: BAND_COLORS.mean, days, values: stats.mean, gap: item.gap, style: "dashed", width: 1.5, read: true });
    if (last?.mean != null) edges.push({ key: MEAN_KEY, value: last.mean, text: `${t.bands.mean} ${write(last.mean)}`, short: t.bands.mean, color: BAND_COLORS.mean });
  }
  for (const { level, upper, lower } of stats.levels) {
    const key = levelKey(level);
    const color = BAND_COLORS[level];
    const style = LEVEL_STYLE[level];
    legend.push({ key, label: `±${level}σ`, color, style });
    if (hidden.has(key)) continue;
    const width = style === "dotted" ? 1.75 : 1.25;
    lines.push({ key: `${key}-up`, label: `+${level}σ`, color, days, values: upper, gap: item.gap, style, width });
    lines.push({ key: `${key}-down`, label: `−${level}σ`, color, days, values: lower, gap: item.gap, style, width });
    // Widest first, so the narrow band is painted over it.
    bands.unshift({ key, label: `±${level}σ`, color, days, lower, upper, gap: item.gap, opacity: level === 1 ? 0.09 : 0.06, read: true });
    if (last?.mean == null || last.sd == null) continue;
    for (const [sign, value] of [
      ["+", last.mean + level * last.sd],
      ["−", last.mean - level * last.sd],
    ] as const) {
      edges.push({ key: `${key}${sign}`, value, text: `${sign}${level}σ ${write(value)}`, short: `${sign}${level}σ`, color });
    }
  }

  return {
    stats,
    digits,
    lines,
    bands,
    edges,
    legend,
    note: (day) => {
      const index = indexAtOrBefore(days, day);
      if (index < 0 || day - (days[index] ?? 0) > item.gap) return null;
      const sd = stats.sd[index] ?? Number.NaN;
      const z = ((stats.values[index] ?? Number.NaN) - (stats.mean[index] ?? Number.NaN)) / sd;
      return Number.isFinite(z) ? t.bands.distance(formatCompact(Math.abs(z), locale), z >= 0) : null;
    },
  };
}

/** What the chart is, and the choices that change it. Each one is written to the widget, so undo and a shared link keep it. */
export function BandsBar({ widget, item, context, readOnly }: { widget: WidgetSpec & { bands: BandsSpec }; item: BuiltSeries; context: PanelContext; readOnly: boolean }) {
  const { t, index, dispatch } = context;
  const { bands } = widget;
  const pair = pairOf(item.ref);
  const name = pairName(index, item.ref);
  const label = "label" in item.ref ? item.ref.label : undefined;
  // On a card the title above usually names the pair already. The preview in the builder has no title.
  const named = (!readOnly || context.published) && name != null && (widget.title ?? label ?? "").replaceAll(" ", "").includes(name);
  const update = (patch: Partial<Omit<WidgetSpec, "id">>) => dispatch({ type: "updateWidget", id: widget.id, patch });
  return (
    <div className="mb-2">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-[11px] text-[var(--muted)]">{t.bands.history[item.frequency]}</span>
        {name && !named ? <span className="font-serif text-lg leading-tight text-[var(--ink)]">{name}</span> : null}
      </p>
      {readOnly ? null : (
        <div className="mt-1.5 flex flex-wrap items-start gap-x-4 gap-y-1.5">
          <PeriodPills period={widget.period} context={context} onPick={(period) => update({ period })} />
          <Pills
            label={t.bands.label}
            options={BAND_MODES.map((mode) => ({ value: mode, label: t.bands.modes[mode], hint: t.bands.modeHints[mode] }))}
            value={bands.mode}
            onPick={(mode) => mode !== bands.mode && update({ bands: { ...bands, mode } })}
          />
          {pair ? (
            <Pills<PairForm>
              label={t.bands.measure}
              options={(["spread", "ratio"] as const).map((form) => ({ value: form, label: t.bands.forms[form], hint: t.bands.formHints[form] }))}
              value={pair.form}
              onPick={(form) => form !== pair.form && update({ series: [pairRef(pair.a, pair.b, form, label), ...widget.series.slice(1)] })}
            />
          ) : null}
        </div>
      )}
    </div>
  );
}

/** The last reading in words: its value, how many closes it stands on and which ones make the bands. */
export function BandsCaption({ plot, spec, item, context }: { plot: BandsPlot; spec: BandsSpec; item: BuiltSeries; context: PanelContext }) {
  const { t, locale, today } = context;
  const { stats, digits } = plot;
  const { last } = stats;
  if (!last) return null;
  const { suffix } = item.unit;
  // σ is a distance, so for a percentage it is in points and not in percent.
  const spread = suffix === "%" ? " p.p." : suffix;
  const rolling = spec.mode === "rolling";
  return (
    <div className="mt-1.5 space-y-0.5 text-[11px] leading-snug text-[var(--muted-strong)]">
      <p className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
        <span>{formatDay(last.day, locale, item.frequency)}</span>
        <span aria-hidden="true">·</span>
        <span className="text-sm font-semibold text-[var(--ink)]">
          {formatValue(last.value, locale, digits)}
          {suffix}
        </span>
        {last.z != null ? (
          <>
            <span aria-hidden="true">·</span>
            <span>{t.bands.distance(formatCompact(Math.abs(last.z), locale), last.z >= 0)}</span>
          </>
        ) : null}
        {item.frequency === "D" && last.day === dayNumber(today) ? (
          <>
            <span aria-hidden="true">·</span>
            <span title={t.bands.ongoingHint}>{t.bands.ongoing}</span>
          </>
        ) : null}
      </p>
      <p className="tabular-nums">
        {t.bands.count(stats.n, item.paired)}
        {last.mean != null && last.sd != null ? ` · ${t.bands.mean} ${formatValue(last.mean, locale, digits)}${suffix} · σ ${formatValue(last.sd, locale, digits)}${spread}` : ""}
      </p>
      <p>{last.mean == null && rolling ? t.bands.short(spec.window, item.paired) : rolling ? t.bands.rollingNote(spec.window, item.paired) : t.bands.staticNote(item.paired)}</p>
    </div>
  );
}
