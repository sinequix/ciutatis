import { useId, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import { isRestrictedSeries, isUnofficialSeries, normalizeText, type SeriesMeta } from "@ciutatis/economy";
import { formatDay, type PanelContext } from "./lib";

/** The series that have every word typed, in their title, id, unit or publisher. */
export function searchSeries(catalog: SeriesMeta[], query: string): SeriesMeta[] {
  const words = normalizeText(query).split(" ").filter(Boolean);
  if (words.length === 0) return catalog;
  return catalog.filter((item) => {
    const haystack = normalizeText(`${item.title} ${item.id} ${item.unit} ${item.publisher}`);
    return words.every((word) => haystack.includes(word));
  });
}

/** What tells one series from another in a list: its title, what it is measured in and since when, and its id. */
export function SeriesSummary({ item, context }: { item: SeriesMeta; context: PanelContext }) {
  const { t, index, locale } = context;
  const bounds = index.bounds(item.id);
  return (
    <span className="min-w-0 flex-1">
      <span className="block truncate text-xs font-medium text-[var(--ink)]">{item.title}</span>
      <span className="block truncate text-[11px] text-[var(--muted)]">
        {isUnofficialSeries(item) ? `${t.unofficial} · ` : ""}
        {isRestrictedSeries(item) ? `${t.restricted} · ` : ""}
        {t.groups[item.group]} · {item.unit} · {t.frequencies[item.frequency]}
        {bounds ? ` · ${t.coverage(formatDay(bounds.from, locale, item.frequency), formatDay(bounds.to, locale, item.frequency))}` : ""}
      </span>
      {/* The id is what a formula names the series by. */}
      <span className="block truncate font-mono text-[10px] text-[var(--muted)]">[{item.id}]</span>
    </span>
  );
}

/** One series, found by typing. The field shows the one picked, and its list opens under it while it has the focus. */
export function SeriesPicker({
  label,
  value,
  catalog,
  context,
  onPick,
  autoFocus = false,
}: {
  label: string;
  /** The id of the series picked, or empty. */
  value: string;
  catalog: SeriesMeta[];
  context: PanelContext;
  onPick: (id: string) => void;
  autoFocus?: boolean;
}) {
  const { t, index } = context;
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // The row the arrow keys are on. None until one is pressed or something is typed.
  const [active, setActive] = useState(-1);
  const matches = useMemo(() => (open ? searchSeries(catalog, query) : []), [open, catalog, query]);
  const title = value ? (index.get(value)?.title ?? value) : "";

  function show() {
    if (open) return;
    setOpen(true);
    setQuery("");
    setActive(-1);
  }

  function pick(item: SeriesMeta | undefined) {
    if (!item) return;
    onPick(item.id);
    setOpen(false);
  }

  function move(to: number) {
    const next = Math.max(0, Math.min(matches.length - 1, to));
    setActive(next);
    list.current?.children[next]?.scrollIntoView({ block: "nearest" });
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) show();
      else move(active + (event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Enter" && open) {
      event.preventDefault();
      pick(matches[active]);
    } else if (event.key === "Escape" && open) {
      // Only the list closes: the builder listens for the same key.
      event.stopPropagation();
      setOpen(false);
    }
  }

  return (
    <div className="relative min-w-0">
      <label htmlFor={id} className="mb-1 block text-xs text-[var(--muted-strong)]">
        {label}
      </label>
      <Search className="pointer-events-none absolute bottom-[11px] left-2.5 h-3.5 w-3.5 text-[var(--muted)]" aria-hidden="true" />
      <input
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && matches[active] ? `${id}-${active}` : undefined}
        value={open ? query : title}
        placeholder={title || t.search}
        title={title || undefined}
        onFocus={show}
        onClick={show}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setOpen(true);
          setQuery(event.target.value);
          setActive(event.target.value.trim() ? 0 : -1);
          if (list.current) list.current.scrollTop = 0;
        }}
        onKeyDown={onKeyDown}
        className="h-9 w-full min-w-0 truncate rounded border border-[var(--border-strong)] bg-[var(--panel)] pl-8 pr-2 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
      />
      {open ? (
        <ul
          ref={list}
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          // A press on the list, or on its scrollbar, leaves the focus in the field.
          onMouseDown={(event) => event.preventDefault()}
          className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded border border-[var(--border-strong)] bg-[var(--panel)] shadow-lg"
        >
          {matches.map((item, position) => (
            <li
              key={item.id}
              id={`${id}-${position}`}
              role="option"
              aria-selected={item.id === value}
              onClick={() => pick(item)}
              className={`flex cursor-pointer border-l-2 border-t border-t-[var(--border)] px-2.5 py-2 first:border-t-0 hover:bg-[var(--panel-strong)] ${
                position === active ? "bg-[var(--panel-strong)]" : ""
              } ${item.id === value ? "border-l-[var(--ink)]" : "border-l-transparent"}`}
            >
              <SeriesSummary item={item} context={context} />
            </li>
          ))}
          {matches.length === 0 ? (
            <li role="presentation" className="px-3 py-3 text-xs text-[var(--muted)]">
              {t.noMatches}
            </li>
          ) : null}
        </ul>
      ) : null}
    </div>
  );
}
