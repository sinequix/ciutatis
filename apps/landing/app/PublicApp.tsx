"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { alternatePath, resolveRoute, type RouteState } from "../lib/routes";
import { MAIN_CONTENT_ID } from "../lib/a11y";
import { prefersReducedMotion } from "./economy/shell";
import { Header, SiteFooter } from "./views/PublicShell";
import { publicViewId } from "./views/dispatch";

const HomeView = dynamic(() => import("./views/HomeView"), { ssr: true });
const GovOpsView = dynamic(() => import("./views/GovOpsView"), { ssr: true });
const ScrutinyView = dynamic(() => import("./views/ScrutinyView"), { ssr: true });
const ExploreView = dynamic(() => import("./views/ExploreView"), { ssr: true });
const PortalView = dynamic(() => import("./views/PortalView"), { ssr: true });
const CollaborateView = dynamic(() => import("./views/CollaborateView"), { ssr: true });
const AccountView = dynamic(() => import("./views/AccountView"), { ssr: true });
const GeoRegionRouter = dynamic(() => import("./geo/GeoEntityPage"), { ssr: true });
const EconomyDashboard = dynamic(() => import("./economy/EconomyDashboard"), { ssr: true });
const InstitutionPortal = dynamic(() => import("./portal/InstitutionPortal"), { ssr: true });
const RequestDetail = dynamic(() => import("./portal/RequestDetail"), { ssr: true });

export default function PublicApp({ initialRouteState }: { initialRouteState: RouteState }) {
  const [{ locale, route, regionPath, portalSlug, portalPublicId }, setRouteState] = useState<RouteState>(initialRouteState);

  useEffect(() => {
    setRouteState(resolveRoute(window.location.pathname));
  }, []);

  // Honor #section deep links after navigation / client hydrate (SEO-friendly anchors).
  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, "");
    if (!hash) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(hash)?.scrollIntoView({
        behavior: prefersReducedMotion() ? "instant" : "smooth",
        block: "start",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [route]);

  const altPath = alternatePath(locale, route, regionPath, portalSlug, portalPublicId);
  const view = publicViewId({ locale, route, regionPath, portalSlug, portalPublicId });

  return (
    <div className="min-h-screen bg-[var(--page)] text-[var(--ink)] font-sans selection:bg-[var(--accent-soft)] selection:text-slate-900">
      <div className="no-print h-1 w-full bg-[var(--ink)]" />
      <div className="no-print pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(circle_at_top,rgba(196,169,98,0.05),transparent_40%),linear-gradient(180deg,rgba(255,255,255,0)_0%,#fdfcfb_100%)]" />
      <Header locale={locale} route={route} alternatePath={altPath} />
      {/* The economy panel lays out its own full-width columns: timeline, widgets and guide. */}
      <main
        id={MAIN_CONTENT_ID}
        tabIndex={-1}
        className={
          route === "economy"
            ? "flex w-full flex-col"
            : "mx-auto flex w-full max-w-7xl flex-col px-4 pb-20 pt-10 sm:px-6 lg:px-12 lg:pb-32 lg:pt-24"
        }
      >
        {view === "home" ? <HomeView locale={locale} /> : null}
        {view === "govops" ? <GovOpsView locale={locale} /> : null}
        {view === "scrutiny" ? <ScrutinyView locale={locale} /> : null}
        {view === "explore" ? <ExploreView locale={locale} /> : null}
        {view === "portal" ? <PortalView locale={locale} /> : null}
        {view === "request-detail" && portalSlug && portalPublicId ? (
          <RequestDetail locale={locale} slug={portalSlug} publicId={portalPublicId} />
        ) : null}
        {view === "institution-portal" && portalSlug ? <InstitutionPortal locale={locale} slug={portalSlug} /> : null}
        {view === "collaborate" ? <CollaborateView locale={locale} /> : null}
        {view === "account" ? <AccountView locale={locale} /> : null}
        {view === "region" && regionPath ? <GeoRegionRouter locale={locale} pathPrefix={regionPath} /> : null}
        {view === "argentina" ? <GeoRegionRouter locale={locale} pathPrefix="/ar" /> : null}
        {view === "economy" ? <EconomyDashboard locale={locale} /> : null}
      </main>
      <SiteFooter locale={locale} route={route} />
    </div>
  );
}
