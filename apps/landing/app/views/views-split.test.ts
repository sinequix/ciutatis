// PublicApp is a thin dispatcher: each marketing view lives in its own module.
// Run: pnpm run test:tsx -- app/views/views-split.test.ts
import assert from "node:assert/strict";
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { allLocalizedPaths, portalPath, portalRequestPath, resolveRoute, routePath } from "../../lib/routes";
import { PUBLIC_VIEW_MODULES, publicViewId } from "./dispatch";

const viewsRoot = dirname(fileURLToPath(import.meta.url));
const appRoot = join(viewsRoot, "..");
const ORIGINAL_PUBLIC_APP_BYTES = 121_434;

const VIEW_FILES = [
  "HomeView.tsx",
  "GovOpsView.tsx",
  "ScrutinyView.tsx",
  "ExploreView.tsx",
  "PortalView.tsx",
  "CollaborateView.tsx",
  "AccountView.tsx",
  "PublicShell.tsx",
  "shared.tsx",
  "copy.ts",
  "dispatch.ts",
] as const;

test("PublicApp.tsx is substantially smaller than the former monolith", async () => {
  const publicApp = await stat(join(appRoot, "PublicApp.tsx"));
  assert.ok(
    publicApp.size < ORIGINAL_PUBLIC_APP_BYTES / 4,
    `PublicApp.tsx is ${publicApp.size} bytes; expected less than ${ORIGINAL_PUBLIC_APP_BYTES / 4}`,
  );
  const source = await readFile(join(appRoot, "PublicApp.tsx"), "utf8");
  assert.doesNotMatch(source, /function HomePage\(/);
  assert.doesNotMatch(source, /function ExplorePage\(/);
  assert.doesNotMatch(source, /function AccountPage\(/);
  assert.doesNotMatch(source, /const copy = \{/);
});

test("each public view lives in its own module under app/views", async () => {
  const names = new Set(await readdir(viewsRoot));
  for (const file of VIEW_FILES) {
    assert.equal(names.has(file), true, `missing ${file}`);
    const info = await stat(join(viewsRoot, file));
    assert.ok(info.size > 0, `${file} is empty`);
  }
  for (const file of Object.values(PUBLIC_VIEW_MODULES)) {
    const source = await readFile(join(viewsRoot, file), "utf8");
    assert.match(source, /export default function /);
  }
});

test("PublicApp loads each view with next/dynamic and keeps SSR on", async () => {
  const source = await readFile(join(appRoot, "PublicApp.tsx"), "utf8");
  for (const file of Object.values(PUBLIC_VIEW_MODULES)) {
    const mod = file.replace(/\.tsx$/, "");
    assert.match(source, new RegExp(`dynamic\\(\\(\\) => import\\("\\./views/${mod}"\\), \\{ ssr: true \\}\\)`));
  }
  assert.match(source, /dynamic\(\(\) => import\("\.\/geo\/GeoEntityPage"\), \{ ssr: true \}\)/);
  assert.match(source, /dynamic\(\(\) => import\("\.\/economy\/EconomyDashboard"\), \{ ssr: true \}\)/);
  assert.match(source, /id=\{MAIN_CONTENT_ID\}/);
  assert.match(source, /tabIndex=\{-1\}/);
  assert.match(source, /no-print h-1 w-full/);
});

test("the public shell keeps skip-target landmarks, nav, and the command palette", async () => {
  const shell = await readFile(join(viewsRoot, "PublicShell.tsx"), "utf8");
  assert.match(shell, /<header /);
  assert.match(shell, /aria-label=\{landmarks\.primary\}/);
  assert.match(shell, /<footer /);
  assert.match(shell, /aria-current=\{ariaCurrentPage\(/);
  assert.match(shell, /aria-expanded=\{mobileOpen\}/);
  assert.match(shell, /aria-controls="mobile-nav"/);
  assert.match(shell, /aria-label=\{t\.nav\.account\}/);
  assert.match(shell, /CommandPaletteTrigger/);
  assert.match(shell, /<header className="no-print /);
  assert.match(shell, /<footer className="no-print /);
});

test("route dispatch resolves every content view in Spanish and English", () => {
  const cases: Array<{ path: string; locale: "es" | "en"; view: ReturnType<typeof publicViewId> }> = [
    { path: "/", locale: "es", view: "home" },
    { path: "/en", locale: "en", view: "home" },
    { path: "/es/govops", locale: "es", view: "govops" },
    { path: "/govops", locale: "en", view: "govops" },
    { path: "/es/escrutinio", locale: "es", view: "scrutiny" },
    { path: "/scrutiny", locale: "en", view: "scrutiny" },
    { path: "/es/explorar", locale: "es", view: "explore" },
    { path: "/explore", locale: "en", view: "explore" },
    { path: "/es/portal", locale: "es", view: "portal" },
    { path: "/portal", locale: "en", view: "portal" },
    { path: "/es/colaborar", locale: "es", view: "collaborate" },
    { path: "/collaborate", locale: "en", view: "collaborate" },
    { path: "/es/cuenta", locale: "es", view: "account" },
    { path: "/account", locale: "en", view: "account" },
    { path: "/ar", locale: "es", view: "argentina" },
    { path: "/en/ar", locale: "en", view: "argentina" },
    { path: "/es/economia", locale: "es", view: "economy" },
    { path: "/economy", locale: "en", view: "economy" },
    { path: "/ar/municipio/7000-tandil", locale: "es", view: "region" },
    { path: "/en/ar/municipio/7000-tandil", locale: "en", view: "region" },
    { path: portalPath("es", "mun-tandil"), locale: "es", view: "institution-portal" },
    { path: portalPath("en", "mun-tandil"), locale: "en", view: "institution-portal" },
    { path: portalRequestPath("es", "mun-tandil", "mun-12-abcdef"), locale: "es", view: "request-detail" },
    { path: portalRequestPath("en", "mun-tandil", "mun-12-abcdef"), locale: "en", view: "request-detail" },
  ];

  for (const item of cases) {
    const state = resolveRoute(item.path);
    assert.equal(state.locale, item.locale, item.path);
    assert.equal(publicViewId(state), item.view, item.path);
  }

  for (const path of allLocalizedPaths()) {
    const state = resolveRoute(path);
    const view = publicViewId(state);
    assert.ok(view, path);
    if (state.route !== "region" && state.route !== "portal") {
      assert.equal(routePath(state.locale, state.route).length > 0, true);
    }
  }
});

test("explore keeps civic search filters after the split", async () => {
  const explore = await readFile(join(viewsRoot, "ExploreView.tsx"), "utf8");
  assert.match(explore, /CivicSearchFilters/);
  assert.match(explore, /fetchPublishedFiscalGeoIds/);
  assert.match(explore, /emptyFiltered/);
});

test("country coverage from main stays on the split views", async () => {
  const shell = await readFile(join(viewsRoot, "PublicShell.tsx"), "utf8");
  const home = await readFile(join(viewsRoot, "HomeView.tsx"), "utf8");
  const explore = await readFile(join(viewsRoot, "ExploreView.tsx"), "utf8");
  const collaborate = await readFile(join(viewsRoot, "CollaborateView.tsx"), "utf8");
  assert.match(shell, /CountrySelector/);
  assert.match(home, /CountryCoveragePanel/);
  assert.match(explore, /CountryCoveragePanel/);
  assert.match(collaborate, /CollaborateCountryNotice/);
});
