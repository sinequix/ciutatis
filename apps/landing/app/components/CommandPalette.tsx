"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Search } from "lucide-react";
import {
  COMMAND_PALETTE_OPEN_EVENT,
  MUNICIPIOS_INDEX_HREF,
  defaultCommands,
  filterCommands,
  isAdminPath,
  isCommandPaletteShortcut,
  jurisdictionCommands,
  localeFromPath,
  mergeCommandItems,
  municipioCommands,
  parseGeoHits,
  parseMunicipioIndex,
  shortcutLabel,
  staticCommandItems,
  type CommandItem,
} from "../../lib/command-palette";
import type { Locale } from "../../lib/routes";
import { isEmbedPath } from "../economy/embed";

const COPY = {
  es: {
    open: "Buscar en el sitio",
    placeholder: "Buscar páginas, series o municipios",
    empty: "No hay resultados para esa búsqueda.",
    loading: "Cargando municipios…",
    dialog: "Búsqueda rápida",
    hint: "Flechas para moverte, Enter para abrir, Esc para cerrar",
  },
  en: {
    open: "Search the site",
    placeholder: "Search pages, series or municipios",
    empty: "No results for that search.",
    loading: "Loading municipios…",
    dialog: "Quick search",
    hint: "Arrow keys to move, Enter to open, Esc to close",
  },
} as const;

function currentPath(): string {
  return typeof window === "undefined" ? "/" : window.location.pathname;
}

function paletteDisabled(pathname: string): boolean {
  return isAdminPath(pathname) || isEmbedPath(pathname);
}

function platformName(): string {
  if (typeof navigator === "undefined") return "";
  return navigator.platform || navigator.userAgent;
}

export function openCommandPalette() {
  window.dispatchEvent(new Event(COMMAND_PALETTE_OPEN_EVENT));
}

export function CommandPaletteTrigger({ locale }: { locale: Locale }) {
  const t = COPY[locale];
  const [label, setLabel] = useState("Ctrl K");

  useEffect(() => {
    setLabel(shortcutLabel(platformName()));
  }, []);

  return (
    <button
      type="button"
      onClick={() => openCommandPalette()}
      aria-label={`${t.open} (${label})`}
      title={`${t.open} (${label})`}
      className="inline-flex items-center gap-1.5 rounded border border-[var(--border-strong)] px-2 py-1.5 text-xs font-medium text-[var(--muted-strong)] transition-colors hover:text-[var(--ink)]"
    >
      <Search className="h-3.5 w-3.5" aria-hidden="true" />
      <kbd className="hidden font-sans text-[10px] font-semibold uppercase tracking-widest sm:inline">{label}</kbd>
    </button>
  );
}

export default function CommandPalette() {
  const titleId = useId();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [locale, setLocale] = useState<Locale>("es");
  const [municipios, setMunicipios] = useState<CommandItem[]>([]);
  const [jurisdictions, setJurisdictions] = useState<CommandItem[]>([]);
  const [loadingIndex, setLoadingIndex] = useState(false);
  const indexLoaded = useRef(false);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setActive(0);
    setJurisdictions([]);
    const restore = previousFocus.current;
    previousFocus.current = null;
    queueMicrotask(() => restore?.focus());
  }, []);

  const show = useCallback(() => {
    if (paletteDisabled(currentPath())) return;
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setLocale(localeFromPath(currentPath()));
    setOpen(true);
    setQuery("");
    setActive(0);
  }, []);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (paletteDisabled(currentPath())) return;
      if (isCommandPaletteShortcut(event)) {
        event.preventDefault();
        if (open) close();
        else show();
        return;
      }
      if (!open) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
      }
    }
    function onOpen() {
      show();
    }
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener(COMMAND_PALETTE_OPEN_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener(COMMAND_PALETTE_OPEN_EVENT, onOpen);
    };
  }, [close, open, show]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      document.body.style.overflow = previousOverflow;
      window.cancelAnimationFrame(frame);
    };
  }, [open]);

  useEffect(() => {
    if (!open || indexLoaded.current) return;
    let cancelled = false;
    setLoadingIndex(true);
    fetch(MUNICIPIOS_INDEX_HREF)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancelled) return;
        const parsed = parseMunicipioIndex(data);
        if (parsed) setMunicipios(municipioCommands(parsed, locale));
        indexLoaded.current = true;
      })
      .catch(() => {
        if (!cancelled) indexLoaded.current = true;
      })
      .finally(() => {
        if (!cancelled) setLoadingIndex(false);
      });
    return () => {
      cancelled = true;
    };
  }, [locale, open]);

  useEffect(() => {
    if (!open) return;
    const needle = query.trim();
    if (needle.length < 2) {
      setJurisdictions([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(`/api/public/geo/search?q=${encodeURIComponent(needle)}&max=8`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (!data) return;
          setJurisdictions(jurisdictionCommands(parseGeoHits(data), locale));
        })
        .catch(() => {
          if (!controller.signal.aborted) setJurisdictions([]);
        });
    }, 120);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [locale, open, query]);

  const catalog = useMemo(
    () => mergeCommandItems(staticCommandItems(locale), municipios, jurisdictions),
    [jurisdictions, locale, municipios],
  );

  const results = useMemo(() => {
    if (!query.trim()) return defaultCommands(catalog);
    return filterCommands(catalog, query);
  }, [catalog, query]);

  useEffect(() => {
    setActive(0);
  }, [query, results.length]);

  const go = useCallback(
    (item: CommandItem | undefined) => {
      if (!item) return;
      close();
      window.location.assign(item.href);
    },
    [close],
  );

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((index) => (results.length === 0 ? 0 : (index + 1) % results.length));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((index) => (results.length === 0 ? 0 : (index - 1 + results.length) % results.length));
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(results[active]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "Tab") {
      event.preventDefault();
      inputRef.current?.focus();
    }
  }

  if (!mounted || paletteDisabled(currentPath())) return null;

  const t = COPY[locale];
  const activeId = results[active] ? `${listId}-${results[active]!.id}` : undefined;

  return createPortal(
    open ? (
      <div className="fixed inset-0 z-[80] flex items-start justify-center bg-[var(--ink)]/40 px-4 pt-[12vh]" onMouseDown={close}>
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          className="w-full max-w-xl overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--panel)] shadow-xl"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <h2 id={titleId} className="sr-only">
            {t.dialog}
          </h2>
          <div className="flex items-center gap-2 border-b border-[var(--border)] px-3">
            <Search className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" />
            <input
              ref={inputRef}
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={activeId}
              aria-autocomplete="list"
              aria-label={t.placeholder}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder={t.placeholder}
              className="h-12 w-full bg-transparent text-sm text-[var(--ink)] outline-none placeholder:text-[var(--muted)]"
            />
          </div>
          <ul id={listId} role="listbox" aria-label={t.dialog} className="max-h-80 overflow-y-auto py-2">
            {results.length === 0 ? (
              <li className="px-4 py-6 text-sm text-[var(--muted-strong)]" role="presentation">
                {loadingIndex ? t.loading : t.empty}
              </li>
            ) : (
              results.map((item, index) => (
                <li
                  key={item.id}
                  id={`${listId}-${item.id}`}
                  role="option"
                  aria-selected={index === active}
                  className={`cursor-pointer px-4 py-2 ${index === active ? "bg-[var(--accent-soft)]" : ""}`}
                  onMouseEnter={() => setActive(index)}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    go(item);
                  }}
                >
                  <p className="text-sm font-medium text-[var(--ink)]">{item.title}</p>
                  <p className="text-xs text-[var(--muted-strong)]">
                    {item.group} · {item.subtitle}
                  </p>
                </li>
              ))
            )}
          </ul>
          <p className="border-t border-[var(--border)] px-4 py-2 text-[11px] text-[var(--muted)]">{t.hint}</p>
        </div>
      </div>
    ) : null,
    document.body,
  );
}
