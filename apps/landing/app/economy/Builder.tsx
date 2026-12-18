import { useEffect, useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import {
  DEFINITION_GROUPS,
  MARKS,
  MAX_WIDGET_SERIES,
  TRANSFORMS,
  WIDGET_KINDS,
  isUnofficialSeries,
  normalizeText,
  normalizeWidget,
  refTitle,
  seriesRefKey,
  type CombineOp,
  type DefinitionGroup,
  type Mark,
  type SeriesRef,
  type SimulationSpec,
  type Transform,
  type WidgetDraft,
  type WidgetKind,
  type WidgetSpan,
  type WidgetSpec,
} from "@ciutatis/economy";
import { WidgetBody } from "./Widgets";
import { formatDay, seriesColor, type PanelContext } from "./lib";

const OP_SIGN: Record<CombineOp, string> = { ratio: "÷", diff: "−", sum: "+", product: "×" };

const DEFAULT_SIMULATIONS: Record<SimulationSpec["kind"], SimulationSpec> = {
  "fx-rebase": { kind: "fx-rebase", baseYear: 2015 },
  "reserve-purchases-off": { kind: "reserve-purchases-off", from: "2025-04-14" },
  "fx-shock-debt": { kind: "fx-shock-debt", pesoStock: 1_000_000_000_000, fx: 1000, shockPct: 10 },
};

export function Builder({ context, initial, onClose }: { context: PanelContext; initial: WidgetSpec | null; onClose: () => void }) {
  const { t, index, locale, dispatch } = context;
  const [kind, setKind] = useState<WidgetKind>(initial?.kind ?? "chart");
  const [series, setSeries] = useState<SeriesRef[]>(initial?.series ?? []);
  const [transform, setTransform] = useState<Transform>(initial?.transform ?? "level");
  const [mark, setMark] = useState<Mark>(initial?.mark ?? "line");
  const [span, setSpan] = useState<WidgetSpan | null>(initial?.span ?? null);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [group, setGroup] = useState<DefinitionGroup>(initial?.group ?? "reserves");
  const [simulation, setSimulation] = useState<SimulationSpec>(initial?.simulation ?? DEFAULT_SIMULATIONS["fx-rebase"]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<DefinitionGroup | "all">("all");
  const [combine, setCombine] = useState<{ a: string; op: CombineOp; b: string }>({ a: "", op: "ratio", b: "" });

  const needsSeries = kind === "chart" || kind === "stat" || kind === "table";
  const limit = kind === "stat" ? 1 : MAX_WIDGET_SERIES;

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  const catalog = useMemo(() => index.list().filter((item) => index.has(item.id)), [index]);
  const matches = useMemo(() => {
    const words = normalizeText(query).split(" ").filter(Boolean);
    return catalog.filter((item) => {
      if (filter !== "all" && item.group !== filter) return false;
      if (words.length === 0) return true;
      const haystack = normalizeText(`${item.title} ${item.id} ${item.unit} ${item.publisher}`);
      return words.every((word) => haystack.includes(word));
    });
  }, [catalog, query, filter]);
  const groups = useMemo(() => DEFINITION_GROUPS.filter((item) => catalog.some((meta) => meta.group === item)), [catalog]);

  const draft: WidgetDraft = {
    kind,
    series: needsSeries ? series.slice(0, limit) : [],
    transform,
    mark,
    ...(span ? { span } : {}),
    ...(title.trim() ? { title: title.trim() } : {}),
    ...(kind === "definitions" ? { group } : {}),
    ...(kind === "simulation" ? { simulation } : {}),
  };
  const preview = normalizeWidget(draft, initial?.id ?? "preview", (id) => index.has(id));
  const selectedKeys = new Set(series.map(seriesRefKey));

  function add(ref: SeriesRef) {
    if (selectedKeys.has(seriesRefKey(ref))) return;
    setSeries((current) => (limit === 1 ? [ref] : current.length >= limit ? current : [...current, ref]));
  }

  function submit() {
    if (!preview) return;
    if (initial) {
      dispatch({
        type: "updateWidget",
        id: initial.id,
        patch: {
          kind,
          series: preview.series,
          transform,
          mark,
          span: preview.span,
          title: title.trim() || undefined,
          group: kind === "definitions" ? group : undefined,
          simulation: kind === "simulation" ? simulation : undefined,
        },
      });
    } else {
      dispatch({ type: "addWidget", widget: draft });
    }
    onClose();
  }

  const field = "h-9 w-full min-w-0 rounded border border-[var(--border-strong)] bg-[var(--panel)] px-2 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]";
  const chip = (active: boolean) =>
    `rounded px-2.5 py-1.5 text-xs font-medium transition-colors ${
      active ? "bg-[var(--ink)] text-white" : "bg-[var(--panel-strong)] text-[var(--muted-strong)] hover:text-[var(--ink)]"
    }`;
  const heading = "text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--muted)]";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[rgba(28,25,23,0.45)] p-3 sm:p-6" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={initial ? t.builderEdit : t.builderTitle} className="w-full max-w-5xl rounded-lg border border-[var(--border-strong)] bg-[var(--page)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3 sm:px-6">
          <h2 className="font-serif text-xl text-[var(--ink)]">{initial ? t.builderEdit : t.builderTitle}</h2>
          <button type="button" onClick={onClose} aria-label={t.close} className="grid h-8 w-8 place-items-center rounded text-[var(--muted-strong)] hover:bg-[var(--border)] hover:text-[var(--ink)]">
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="grid gap-6 px-4 py-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
          <div className="min-w-0 space-y-5">
            <section>
              <h3 className={heading}>1 · {t.step1}</h3>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {WIDGET_KINDS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={kind === item}
                    onClick={() => setKind(item)}
                    className={`rounded border px-2.5 py-2 text-left transition-colors ${
                      kind === item ? "border-[var(--ink)] bg-[var(--panel)]" : "border-[var(--border)] bg-[var(--panel)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <span className="block text-xs font-semibold text-[var(--ink)]">{t.kinds[item]}</span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-[var(--muted)]">{t.kindHints[item]}</span>
                  </button>
                ))}
              </div>
            </section>

            {needsSeries ? (
              <section>
                <h3 className={heading}>2 · {t.step2}</h3>
                <div className="mt-2 flex flex-wrap gap-1">
                  <button type="button" className={chip(filter === "all")} onClick={() => setFilter("all")}>
                    {t.allGroups}
                  </button>
                  {groups.map((item) => (
                    <button key={item} type="button" className={chip(filter === item)} onClick={() => setFilter(item)}>
                      {t.groups[item]}
                    </button>
                  ))}
                </div>
                <input type="search" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.search} aria-label={t.search} className={`${field} mt-2`} />
                <ul className="mt-2 max-h-56 overflow-y-auto rounded border border-[var(--border)] bg-[var(--panel)]">
                  {matches.length === 0 ? <li className="px-3 py-3 text-xs text-[var(--muted)]">{t.noMatches}</li> : null}
                  {matches.map((item) => {
                    const bounds = index.bounds(item.id);
                    const picked = selectedKeys.has(item.id);
                    return (
                      <li key={item.id} className="border-t border-[var(--border)] first:border-t-0">
                        <button
                          type="button"
                          disabled={picked || (limit > 1 && series.length >= limit)}
                          onClick={() => add({ id: item.id })}
                          className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-[var(--panel-strong)] disabled:cursor-default disabled:opacity-45"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-medium text-[var(--ink)]">{item.title}</span>
                            <span className="block truncate text-[11px] text-[var(--muted)]">
                              {isUnofficialSeries(item) ? `${t.unofficial} · ` : ""}
                              {t.groups[item.group]} · {item.unit} · {t.frequencies[item.frequency]}
                              {bounds ? ` · ${t.coverage(formatDay(bounds.from, locale, item.frequency), formatDay(bounds.to, locale, item.frequency))}` : ""}
                            </span>
                          </span>
                          <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
                        </button>
                      </li>
                    );
                  })}
                </ul>

                <p className="mt-3 text-xs font-medium text-[var(--ink)]">
                  {t.selected} <span className="font-normal text-[var(--muted)]">· {t.maxSeries(limit)}</span>
                </p>
                {series.length === 0 ? <p className="mt-1 text-xs text-[var(--muted)]">{t.noneSelected}</p> : null}
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {series.slice(0, limit).map((ref, position) => (
                    <li key={seriesRefKey(ref)} className="flex max-w-full items-center gap-1.5 rounded border border-[var(--border-strong)] bg-[var(--panel)] py-1 pl-2 pr-1 text-xs text-[var(--ink)]">
                      <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: seriesColor(position) }} />
                      <span className="truncate">{refTitle(index, ref)}</span>
                      <button
                        type="button"
                        aria-label={`${t.remove}: ${refTitle(index, ref)}`}
                        onClick={() => setSeries((current) => current.filter((item) => seriesRefKey(item) !== seriesRefKey(ref)))}
                        className="grid h-5 w-5 shrink-0 place-items-center rounded text-[var(--muted)] hover:bg-[var(--panel-strong)] hover:text-[var(--ink)]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                </ul>

                <details className="mt-3 rounded border border-[var(--border)] bg-[var(--panel)] px-3 py-2">
                  <summary className="cursor-pointer text-xs font-medium text-[var(--ink)]">
                    {t.combine} <span className="font-normal text-[var(--muted)]">· {t.combineHint}</span>
                  </summary>
                  <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_4.5rem_minmax(0,1fr)_auto]">
                    <select aria-label="A" className={field} value={combine.a} onChange={(event) => setCombine((current) => ({ ...current, a: event.target.value }))}>
                      <option value="">A…</option>
                      {catalog.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.title}
                        </option>
                      ))}
                    </select>
                    <select aria-label={t.combine} className={field} value={combine.op} onChange={(event) => setCombine((current) => ({ ...current, op: event.target.value as CombineOp }))}>
                      {(Object.keys(OP_SIGN) as CombineOp[]).map((op) => (
                        <option key={op} value={op}>
                          {OP_SIGN[op]} {t.ops[op]}
                        </option>
                      ))}
                    </select>
                    <select aria-label="B" className={field} value={combine.b} onChange={(event) => setCombine((current) => ({ ...current, b: event.target.value }))}>
                      <option value="">B…</option>
                      {catalog.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!combine.a || !combine.b || combine.a === combine.b}
                      onClick={() => add({ op: combine.op, a: combine.a, b: combine.b })}
                      className="hero-button h-9 !px-3 !py-0 text-xs disabled:opacity-45"
                    >
                      {t.combineAdd}
                    </button>
                  </div>
                </details>
              </section>
            ) : null}

            {kind === "definitions" ? (
              <section>
                <h3 className={heading}>2 · {t.group}</h3>
                <div className="mt-2 flex flex-wrap gap-1">
                  {DEFINITION_GROUPS.map((item) => (
                    <button key={item} type="button" className={chip(group === item)} onClick={() => setGroup(item)}>
                      {t.groups[item]}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {kind === "simulation" ? (
              <section>
                <h3 className={heading}>2 · {t.simulationKind}</h3>
                <div className="mt-2 flex flex-wrap gap-1">
                  {(
                    [
                      ["fx-rebase", t.simRebase],
                      ["reserve-purchases-off", t.simPurchases],
                      ["fx-shock-debt", t.simShock],
                    ] as const
                  ).map(([id, label]) => (
                    <button key={id} type="button" className={chip(simulation.kind === id)} onClick={() => setSimulation(DEFAULT_SIMULATIONS[id])}>
                      {label}
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            <section>
              <h3 className={heading}>3 · {t.step3}</h3>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                {needsSeries ? (
                  <label className="flex flex-col gap-1 text-xs text-[var(--muted-strong)]">
                    {t.transform}
                    <select className={field} value={transform} onChange={(event) => setTransform(event.target.value as Transform)}>
                      {TRANSFORMS.map((item) => (
                        <option key={item} value={item}>
                          {t.transforms[item]}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {kind === "chart" ? (
                  <div className="flex flex-col gap-1 text-xs text-[var(--muted-strong)]">
                    {t.mark}
                    <div className="flex gap-1">
                      {MARKS.map((item) => (
                        <button key={item} type="button" aria-pressed={mark === item} className={`${chip(mark === item)} h-9 flex-1`} onClick={() => setMark(item)}>
                          {t.marks[item]}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
                <div className="flex flex-col gap-1 text-xs text-[var(--muted-strong)]">
                  {t.size}
                  <div className="flex gap-1">
                    {([1, 2, 3, 4] as const).map((item) => (
                      <button key={item} type="button" aria-pressed={(preview?.span ?? span) === item} className={`${chip((preview?.span ?? span) === item)} h-9 flex-1`} onClick={() => setSpan(item)} title={t.sizes[item]}>
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex flex-col gap-1 text-xs text-[var(--muted-strong)]">
                  {t.titleField}
                  <input className={field} value={title} maxLength={120} onChange={(event) => setTitle(event.target.value)} />
                </label>
              </div>
            </section>
          </div>

          <aside className="min-w-0 lg:sticky lg:top-4 lg:self-start">
            <h3 className={heading}>{t.preview}</h3>
            <div className="mt-2 min-h-40 rounded-md border border-[var(--border)] bg-[var(--panel)] p-3">
              {preview ? <WidgetBody widget={preview} context={context} readOnly /> : <p className="py-10 text-center text-xs text-[var(--muted)]">{t.noneSelected}</p>}
            </div>
          </aside>
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-[var(--border)] px-4 py-3 sm:px-6">
          <button type="button" onClick={onClose} className="ghost-button !px-4 !py-2">
            {t.cancel}
          </button>
          <button type="button" onClick={submit} disabled={!preview} className="hero-button-solid !px-4 !py-2 disabled:opacity-45">
            {initial ? t.save : t.add}
          </button>
        </footer>
      </div>
    </div>
  );
}
