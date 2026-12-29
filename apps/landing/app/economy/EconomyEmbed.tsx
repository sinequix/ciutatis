"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { SOURCES, dayNumber } from "@ciutatis/economy";
import { MAIN_CONTENT_ID } from "../../lib/a11y";
import type { Locale } from "../../lib/routes";
import { TimeChart } from "./Chart";
import { COPY, buildSeries, formatDay, formatNumber, formatSigned, seriesColor } from "./lib";
import { panelPermalink, parseEmbedQuery, resolveEmbedRange, type EmbedTheme } from "./embed";
import { loadSnapshot, type Snapshot } from "./snapshot";
import { FOCUS_RING } from "./shell";

const LIGHT: CSSProperties = {
  colorScheme: "light",
  ["--page" as string]: "#fdfcfb",
  ["--panel" as string]: "#ffffff",
  ["--panel-strong" as string]: "#f9f8f5",
  ["--border" as string]: "rgba(28, 25, 23, 0.08)",
  ["--border-strong" as string]: "#8a847c",
  ["--ink" as string]: "#1c1917",
  ["--muted" as string]: "#78716c",
  ["--muted-strong" as string]: "#57534e",
  ["--accent" as string]: "#6f5c30",
  ["--accent-soft" as string]: "#e2dabc",
  ["--success" as string]: "#285e4b",
};

const DARK: CSSProperties = {
  colorScheme: "dark",
  ["--page" as string]: "#1c1917",
  ["--panel" as string]: "#292524",
  ["--panel-strong" as string]: "#44403c",
  ["--border" as string]: "rgba(250, 250, 249, 0.08)",
  ["--border-strong" as string]: "#8a847c",
  ["--ink" as string]: "#fafaf9",
  ["--muted" as string]: "#a8a29e",
  ["--muted-strong" as string]: "#d6d3d1",
  ["--accent" as string]: "#d4bc7a",
  ["--accent-soft" as string]: "#3f3a2e",
  ["--success" as string]: "#6ee7b7",
};

const COPY_EMBED = {
  es: {
    loading: "Cargando la serie…",
    failed: "No se pudo cargar la serie.",
    empty: "No hay observaciones en este rango.",
    change: "en el rango",
    vintage: (date: string) => `Corte ${date}`,
    source: "Fuente",
    openPanel: "Ver el panel completo en Ciutatis",
    unofficial: "No oficial",
  },
  en: {
    loading: "Loading the series…",
    failed: "The series did not load.",
    empty: "There are no observations in this range.",
    change: "in the range",
    vintage: (date: string) => `Cutoff ${date}`,
    source: "Source",
    openPanel: "See the full panel on Ciutatis",
    unofficial: "Unofficial",
  },
} as const;

function themeStyle(theme: EmbedTheme): CSSProperties {
  return theme === "dark" ? DARK : LIGHT;
}

/** Minimal chart for an iframe. No site navigation and no chat. */
export default function EconomyEmbed({ locale, search }: { locale: Locale; search: string }) {
  const t = COPY[locale];
  const words = COPY_EMBED[locale];
  const query = useMemo(() => parseEmbedQuery(search), [search]);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void loadSnapshot()
      .then((loaded) => {
        if (!cancelled) setSnapshot(loaded);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const resolved = snapshot ? parseEmbedQuery(search, (id) => snapshot.index.has(id)) : query;
  const range = snapshot ? resolveEmbedRange(resolved, snapshot.extent) : null;
  const widget = {
    series: [{ id: resolved.seriesId }],
    transform: "level" as const,
  };
  const built =
    snapshot && range
      ? buildSeries({ index: snapshot.index, t, today: snapshot.today }, widget, range)
      : [];
  const item = built[0];
  const count = item?.points.days.length ?? 0;
  const lastValue = count > 0 ? (item?.points.values[count - 1] ?? Number.NaN) : Number.NaN;
  const lastDay = count > 0 ? (item?.points.days[count - 1] ?? 0) : 0;
  const firstValue = count > 0 ? (item?.points.values[0] ?? Number.NaN) : Number.NaN;
  const delta = lastValue - firstValue;
  const percent =
    item && firstValue !== 0 && item.unit.suffix !== "%" ? (lastValue / firstValue - 1) * 100 : null;
  const arrow = delta > 0 ? "▲" : delta < 0 ? "▼" : "■";
  const meta = snapshot?.index.get(resolved.seriesId);
  const source = SOURCES.find((entry) => entry.id === meta?.sourceId);
  const permalink = range
    ? panelPermalink(locale, { seriesId: resolved.seriesId, from: range.from, to: range.to })
    : panelPermalink(locale, { seriesId: resolved.seriesId, from: "2021-01-01", to: "2026-12-18" });

  return (
    <main
      id={MAIN_CONTENT_ID}
      tabIndex={-1}
      className="min-h-screen bg-[var(--page)] px-3 py-3 font-sans text-[var(--ink)]"
      style={themeStyle(resolved.theme)}
      data-embed-theme={resolved.theme}
    >
      <article className="mx-auto flex min-h-[22rem] max-w-3xl flex-col rounded-md border border-[var(--border)] bg-[var(--panel)] p-3 shadow-[0_1px_2px_rgba(28,25,23,0.04)]">
        {failed ? (
          <p role="status" className="py-16 text-center text-sm text-[var(--muted-strong)]">
            {words.failed}
          </p>
        ) : !snapshot || !item || !range ? (
          <p role="status" className="py-16 text-center text-sm text-[var(--muted-strong)]">
            {words.loading}
          </p>
        ) : (
          <>
            <header className="min-w-0">
              <h1 className="font-serif text-lg leading-snug text-[var(--ink)]">{item.label}</h1>
              {item.unofficial ? (
                <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted-strong)]">{words.unofficial}</p>
              ) : null}
              {count === 0 ? (
                <p className="mt-2 text-sm text-[var(--muted-strong)]">{words.empty}</p>
              ) : (
                <>
                  <p className="mt-2 text-[26px] font-semibold leading-tight tracking-tight tabular-nums">
                    {formatNumber(lastValue, locale)}
                    {item.unit.suffix ? <span className="text-lg">{item.unit.suffix}</span> : null}
                  </p>
                  <p className="truncate text-[11px] text-[var(--muted)]">
                    {item.unit.label} · {formatDay(lastDay, locale, item.frequency)}
                  </p>
                  {count > 1 ? (
                    <p className="mt-1 text-xs tabular-nums text-[var(--muted-strong)]">
                      <span aria-hidden="true" className="mr-1 text-[9px]">
                        {arrow}
                      </span>
                      {percent != null ? `${formatSigned(percent, locale, 1)}%` : `${formatSigned(delta, locale)}${item.unit.suffix === "%" ? " p.p." : ""}`}{" "}
                      <span className="text-[var(--muted)]">{words.change}</span>
                    </p>
                  ) : null}
                </>
              )}
            </header>
            {count > 0 ? (
              <div className="mt-2 min-w-0 flex-1">
                <TimeChart
                  series={[
                    {
                      key: item.key,
                      label: item.label,
                      color: seriesColor(0),
                      days: Array.from(item.points.days),
                      values: Array.from(item.points.values),
                      gap: item.gap,
                      frequency: item.frequency,
                    },
                  ]}
                  fromDay={dayNumber(range.from)}
                  toDay={dayNumber(range.to)}
                  mark="line"
                  height={220}
                  locale={locale}
                  suffix={item.unit.suffix}
                  label={`${item.label}. ${item.unit.label}. ${range.from} – ${range.to}.`}
                />
              </div>
            ) : null}
            <footer className="mt-3 border-t border-[var(--border)] pt-2 text-[11px] leading-relaxed text-[var(--muted-strong)]">
              <p>
                {words.vintage(snapshot.today)}
                {lastDay ? ` · ${formatDay(lastDay, locale, item.frequency)}` : ""}
              </p>
              <p>
                {words.source}:{" "}
                {source ? (
                  <a href={source.url} target="_blank" rel="noreferrer" className={`underline decoration-[var(--border-strong)] underline-offset-2 ${FOCUS_RING}`}>
                    {meta?.publisher || source.name}
                  </a>
                ) : (
                  meta?.publisher || item.publisher
                )}
              </p>
              <p className="mt-1">
                <a href={permalink} target="_blank" rel="noreferrer" className={`font-medium text-[var(--ink)] underline decoration-[var(--border-strong)] underline-offset-2 ${FOCUS_RING}`}>
                  {words.openPanel}
                </a>
              </p>
            </footer>
          </>
        )}
      </article>
    </main>
  );
}
