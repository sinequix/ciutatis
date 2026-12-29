"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Globe2,
  Landmark,
  UserCircle,
} from "lucide-react";
import {
  NAV_GROUPS,
  NAV_TOP_LINKS,
  geoPath,
  isNavGroupActive,
  isNavItemActive,
  navItemHref,
  routePath,
  sectionHref,
  type Locale,
  type NavGroup,
  type PublicRoute,
} from "../../lib/routes";
import { accountHref } from "../../lib/account";
import { CommandPaletteTrigger } from "../components/CommandPalette";
import { COUNTRIES, DEFAULT_COUNTRY } from "../../lib/countries";
import { SITE_REPOSITORY } from "../../lib/site-meta";
import { ariaCurrentPage, navLandmarkLabels } from "../../lib/a11y";
import { copy } from "./copy";
import { adminShellUrl, shellFor } from "./shared";

/** Adds the current page to a link to the account, to come back after signing in. Read on click: some pages keep their state in the address. */
function rememberPage(event: React.MouseEvent<HTMLAnchorElement>) {
  event.currentTarget.href = accountHref(event.currentTarget.pathname, window.location);
}

export function Header({ locale, route, alternatePath }: { locale: Locale; route: PublicRoute; alternatePath: string }) {
  const t = copy[locale];
  const landmarks = navLandmarkLabels(locale);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [hash, setHash] = useState("");
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const readHash = () => setHash(window.location.hash.replace(/^#/, ""));
    readHash();
    window.addEventListener("hashchange", readHash);
    return () => window.removeEventListener("hashchange", readHash);
  }, []);

  useEffect(() => {
    function onPointerDown(event: MouseEvent) {
      if (!navRef.current?.contains(event.target as Node)) setOpenGroup(null);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenGroup(null);
        setMobileOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--page)]/95 backdrop-blur-sm">
      <div className={`${shellFor(route)} flex items-center justify-between gap-4 py-3 lg:py-4`}>
        <a href={routePath(locale, "home")} className="flex shrink-0 items-center gap-2.5 text-sm uppercase tracking-[0.2em] text-[var(--ink)] font-serif">
          <Landmark className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
          <span className="font-semibold">Ciutatis</span>
        </a>

        <nav ref={navRef} className="hidden items-center gap-1 md:flex" aria-label={landmarks.primary}>
          {NAV_GROUPS.map((group) => (
            <NavDropdown
              key={group.id}
              group={group}
              locale={locale}
              route={route}
              hash={hash}
              open={openGroup === group.id}
              onOpenChange={(next) => setOpenGroup(next ? group.id : null)}
              labels={t.nav}
            />
          ))}
          {NAV_TOP_LINKS.map((r) => (
            <a
              key={r}
              href={routePath(locale, r)}
              aria-current={ariaCurrentPage(route === r)}
              className={`rounded px-3 py-2 text-sm transition-colors ${
                route === r ? "font-semibold text-[var(--ink)]" : "text-[var(--muted-strong)] hover:text-[var(--ink)]"
              }`}
            >
              {t.nav[r]}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-3 sm:gap-4">
          <CommandPaletteTrigger locale={locale} />
          <CountrySelector locale={locale} />
          <a
            href={alternatePath}
            hrefLang={locale === "es" ? "en" : "es"}
            lang={locale === "es" ? "en" : "es"}
            aria-label={t.nav.langSwitchLabel}
            title={t.nav.langSwitchLabel}
            className="text-xs font-semibold uppercase tracking-widest text-[var(--muted-strong)] transition-colors hover:text-[var(--ink)]"
          >
            {t.nav.langSwitch}
          </a>
          <a className="hidden text-sm font-medium text-[var(--muted-strong)] transition-colors hover:text-[var(--ink)] lg:block" href={SITE_REPOSITORY} target="_blank" rel="noreferrer">
            {t.nav.github}
          </a>
          <a
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--ink)] transition-colors hover:text-[var(--accent)]"
            href={routePath(locale, "account")}
            aria-label={t.nav.account}
            aria-current={ariaCurrentPage(route === "account")}
            onClick={rememberPage}
          >
            <UserCircle className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t.nav.account}</span>
          </a>
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded border border-[var(--border-strong)] px-2.5 py-1.5 text-xs font-semibold uppercase tracking-widest text-[var(--muted-strong)] md:hidden"
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav"
            aria-label={mobileOpen ? t.nav.close : t.nav.menu}
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? t.nav.close : t.nav.menu}
          </button>
        </div>
      </div>

      <nav
        id="mobile-nav"
        hidden={!mobileOpen}
        aria-label={landmarks.mobile}
        className="border-t border-[var(--border)] bg-[var(--page)] md:hidden"
      >
        <div className={`${shellFor(route)} flex flex-col gap-4 py-4`}>
          {NAV_GROUPS.map((group) => (
            <div key={group.id} className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--accent)]">{t.nav[group.labelKey]}</p>
              <div className="flex flex-col gap-1">
                {group.items.map((item) => {
                  const href = navItemHref(locale, item);
                  const label = t.nav[item.labelKey];
                  const active = isNavItemActive(route, item, hash);
                  return (
                    <a
                      key={href + item.labelKey}
                      href={href}
                      aria-current={ariaCurrentPage(active)}
                      className={`rounded px-2 py-2 text-sm ${active ? "font-semibold text-[var(--ink)]" : "text-[var(--muted-strong)]"}`}
                      onClick={() => setMobileOpen(false)}
                    >
                      {label}
                    </a>
                  );
                })}
              </div>
            </div>
          ))}
          {NAV_TOP_LINKS.map((r) => (
            <a
              key={r}
              href={routePath(locale, r)}
              aria-current={ariaCurrentPage(route === r)}
              className="text-sm font-medium text-[var(--ink)]"
              onClick={() => setMobileOpen(false)}
            >
              {t.nav[r]}
            </a>
          ))}
        </div>
      </nav>
    </header>
  );
}

function NavDropdown({
  group,
  locale,
  route,
  hash,
  open,
  onOpenChange,
  labels,
}: {
  group: NavGroup;
  locale: Locale;
  route: PublicRoute;
  hash: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  labels: (typeof copy)[keyof typeof copy]["nav"];
}) {
  const active = isNavGroupActive(route, group);
  const panelId = `nav-${group.id}`;

  return (
    <div className="relative">
      <button
        type="button"
        className={`inline-flex items-center gap-1 rounded px-3 py-2 text-sm transition-colors ${
          active ? "font-semibold text-[var(--ink)]" : "text-[var(--muted-strong)] hover:text-[var(--ink)]"
        }`}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={panelId}
        onClick={() => onOpenChange(!open)}
        onMouseEnter={() => onOpenChange(true)}
      >
        {labels[group.labelKey]}
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      <div
        id={panelId}
        role="menu"
        aria-hidden={!open}
        className={`absolute left-0 top-full z-50 mt-1 min-w-[13.5rem] rounded border border-[var(--border)] bg-white py-1.5 shadow-sm ${
          open ? "" : "invisible pointer-events-none"
        }`}
        onMouseLeave={() => onOpenChange(false)}
      >
        {group.items.map((item) => {
          const href = navItemHref(locale, item);
          const label = labels[item.labelKey];
          const active = isNavItemActive(route, item, hash);
          return (
            <a
              key={href + item.labelKey}
              role="menuitem"
              href={href}
              tabIndex={open ? 0 : -1}
              aria-current={ariaCurrentPage(active)}
              className={`block px-3.5 py-2 text-sm transition-colors hover:bg-[var(--panel-strong)] ${
                active ? "font-semibold text-[var(--ink)]" : "text-[var(--muted-strong)]"
              }`}
              onClick={() => onOpenChange(false)}
            >
              {label}
            </a>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The country whose data the site shows. Argentina is the only one with data: it is the one chosen, and its
 * row opens its map of provinces and municipios. The others are listed as coming and cannot be chosen.
 */
function CountrySelector({ locale }: { locale: Locale }) {
  const t = copy[locale].nav;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = DEFAULT_COUNTRY;

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    // On a phone the button sits mid-row, so a panel hung from it would run off
    // the screen: there the panel hangs from the header and spans its width.
    <div ref={ref} className="sm:relative">
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded border border-[var(--border-strong)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--accent)]"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="country-menu"
        aria-label={t.countryCurrent(current.name[locale])}
        onClick={() => setOpen((value) => !value)}
      >
        <Globe2 className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
        <span className="hidden sm:inline">{current.name[locale]}</span>
        <span className="uppercase tracking-widest sm:hidden">{current.code}</span>
        <ChevronDown className={`h-3.5 w-3.5 text-[var(--muted-strong)] transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      <div
        id="country-menu"
        role="menu"
        aria-label={t.country}
        aria-hidden={!open}
        className={`absolute left-4 right-4 top-full z-50 mt-1 rounded sm:left-auto sm:right-0 sm:w-64 border border-[var(--border)] bg-white py-1.5 shadow-sm ${open ? "" : "invisible pointer-events-none"}`}
      >
        <p className="px-3.5 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--muted-strong)]">{t.country}</p>
        {COUNTRIES.map((country) =>
          country.available ? (
            <a
              key={country.code}
              role="menuitemradio"
              aria-checked={country.code === current.code}
              href={geoPath(locale, `/${country.code}`)}
              tabIndex={open ? 0 : -1}
              className="flex items-center justify-between gap-3 px-3.5 py-2 text-sm font-semibold text-[var(--ink)] transition-colors hover:bg-[var(--panel-strong)]"
              onClick={() => setOpen(false)}
            >
              <span className="flex items-center gap-2">
                <Check className={`h-3.5 w-3.5 text-[var(--accent)] ${country.code === current.code ? "" : "invisible"}`} aria-hidden="true" />
                {country.name[locale]}
              </span>
              <span className="text-[11px] font-medium text-[var(--muted-strong)]">{t.countryOpen}</span>
            </a>
          ) : (
            <div
              key={country.code}
              role="menuitemradio"
              aria-checked={false}
              aria-disabled="true"
              className="flex cursor-not-allowed items-center justify-between gap-3 px-3.5 py-2 text-sm text-[var(--muted-strong)]"
            >
              <span className="pl-[1.375rem]">{country.name[locale]}</span>
              <span className="rounded-full border border-[var(--border-strong)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted-strong)]">
                {t.comingSoon}
              </span>
            </div>
          ),
        )}
      </div>
    </div>
  );
}

export function SiteFooter({ locale, route }: { locale: Locale; route: PublicRoute }) {
  const t = copy[locale];
  const core: Array<Exclude<PublicRoute, "region" | "home" | "account">> = [
    "govops",
    "scrutiny",
    "explore",
    "portal",
    "collaborate",
    "argentina",
    "economy",
  ];
  return (
    <footer className="w-full border-t border-[var(--border)]">
      <div className={`${shellFor(route)} flex flex-col gap-6 py-10`}>
        <nav className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3 text-sm text-[var(--muted-strong)]" aria-label={navLandmarkLabels(locale).footer}>
          {core.map((r) => (
            <a key={r} href={routePath(locale, r)} className="transition-colors hover:text-[var(--ink)]">
              {t.nav[r]}
            </a>
          ))}
          <a href={sectionHref(locale, { route: "govops", hash: "features" })} className="transition-colors hover:text-[var(--ink)]">
            {t.nav.features}
          </a>
          <a href={sectionHref(locale, { route: "govops", hash: "how-it-works" })} className="transition-colors hover:text-[var(--ink)]">
            {t.nav["how-it-works"]}
          </a>
          <a href={SITE_REPOSITORY} target="_blank" rel="noreferrer" className="transition-colors hover:text-[var(--ink)]">
            {t.nav.github}
          </a>
          <a href={routePath(locale, "account")} onClick={rememberPage} className="transition-colors hover:text-[var(--ink)]">
            {t.nav.account}
          </a>
          <a href={`${adminShellUrl}/admin/auth`} className="transition-colors hover:text-[var(--ink)]">
            {t.nav.operatorSignIn}
          </a>
        </nav>
        <p className="text-center text-xs uppercase tracking-widest text-[var(--muted)] font-medium">{t.footer}</p>
      </div>
    </footer>
  );
}
