// WCAG 2.1 AA helpers and public-site landmarks.
// Run: pnpm run test:tsx -- lib/a11y.test.ts
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  MAIN_CONTENT_ID,
  NAV_LANDMARK_LABELS,
  PUBLIC_PALETTE,
  SKIP_LINK_COPY,
  ariaCurrentPage,
  contrastRatio,
  headingSkips,
  meetsWcagAaText,
  meetsWcagAaUi,
  navLandmarkLabels,
  parseHexColor,
  skipLinkLabel,
} from "./a11y";

const landingRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const appRoot = join(landingRoot, "app");

test("skip-link copy is Spanish on es and English on en", () => {
  assert.equal(skipLinkLabel("es"), "Saltar al contenido");
  assert.equal(skipLinkLabel("en"), "Skip to content");
  assert.equal(SKIP_LINK_COPY.es, "Saltar al contenido");
  assert.equal(SKIP_LINK_COPY.en, "Skip to content");
  assert.equal(MAIN_CONTENT_ID, "main-content");
});

test("primary navigation landmarks are named in each language", () => {
  assert.equal(navLandmarkLabels("es").primary, "Principal");
  assert.equal(navLandmarkLabels("en").primary, "Primary");
  assert.equal(NAV_LANDMARK_LABELS.es.mobile, "Menú principal");
  assert.equal(NAV_LANDMARK_LABELS.en.footer, "Footer");
});

test("aria-current is page only for the active item", () => {
  assert.equal(ariaCurrentPage(true), "page");
  assert.equal(ariaCurrentPage(false), undefined);
});

test("contrast helpers follow the WCAG relative-luminance formula", () => {
  assert.deepEqual(parseHexColor("#fff"), { r: 255, g: 255, b: 255 });
  assert.equal(parseHexColor("nope"), null);
  assert.equal(Number(contrastRatio("#000000", "#ffffff").toFixed(2)), 21);
  assert.equal(meetsWcagAaText("#1c1917", "#fdfcfb"), true);
  assert.equal(meetsWcagAaText("#b39b56", "#fdfcfb"), false);
  assert.equal(meetsWcagAaUi("#8a847c", "#ffffff"), true);
  assert.equal(meetsWcagAaUi("#dbdada", "#ffffff"), false);
});

test("the public palette meets WCAG AA for text and input borders", () => {
  const { page, panel, ink, muted, mutedStrong, accent, accentSoft, success, borderStrong } = PUBLIC_PALETTE;
  assert.equal(meetsWcagAaText(ink, page), true);
  assert.equal(meetsWcagAaText(muted, page), true);
  assert.equal(meetsWcagAaText(muted, panel), true);
  assert.equal(meetsWcagAaText(mutedStrong, page), true);
  assert.equal(meetsWcagAaText(accent, page), true);
  assert.equal(meetsWcagAaText(accent, panel), true);
  assert.equal(meetsWcagAaText(accent, accentSoft), true);
  assert.equal(meetsWcagAaText(success, page), true);
  assert.equal(meetsWcagAaText("#ffffff", ink), true);
  assert.equal(meetsWcagAaUi(borderStrong, panel), true);
  assert.equal(meetsWcagAaUi(borderStrong, page), true);
});

test("headingSkips flags a jump of more than one level", () => {
  assert.equal(headingSkips([1, 2, 3]), false);
  assert.equal(headingSkips([1, 2, 2, 3]), false);
  assert.equal(headingSkips([1, 3]), true);
  assert.equal(headingSkips([2, 4]), true);
  assert.equal(headingSkips([1]), false);
});

test("globals.css keeps the audited palette, skip-link, focus-visible, and reduced motion", async () => {
  const css = await readFile(join(appRoot, "globals.css"), "utf8");
  assert.match(css, /--accent:\s*#6f5c30/);
  assert.match(css, /--border-strong:\s*#8a847c/);
  assert.match(css, /--muted:\s*#78716c/);
  assert.match(css, /\.skip-link:focus/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
  assert.doesNotMatch(css, /:focus\s*\{\s*outline:\s*none/);
});

test("the document skip link points at main content in both languages", async () => {
  const document = await readFile(join(appRoot, "SiteDocument.tsx"), "utf8");
  const spanish = await readFile(join(appRoot, "(site)", "layout.tsx"), "utf8");
  const english = await readFile(join(appRoot, "(en)", "layout.tsx"), "utf8");
  assert.match(document, /className="skip-link"/);
  assert.match(document, /href=\{`#\$\{MAIN_CONTENT_ID\}`\}/);
  assert.match(document, /skipLinkLabel\(lang\)/);
  assert.match(spanish, /<SiteDocument lang="es"/);
  assert.match(english, /<SiteDocument lang="en"/);
});

test("public shells expose header, named nav, main, and footer landmarks", async () => {
  const publicApp = await readFile(join(appRoot, "PublicApp.tsx"), "utf8");
  const publicShell = await readFile(join(appRoot, "views", "PublicShell.tsx"), "utf8");
  const shared = await readFile(join(appRoot, "economy", "SharedFrame.tsx"), "utf8");
  const embed = await readFile(join(appRoot, "economy", "EconomyEmbed.tsx"), "utf8");
  const notFound = await readFile(join(appRoot, "NotFoundView.tsx"), "utf8");
  assert.match(publicShell, /<header /);
  assert.match(publicShell, /aria-label=\{landmarks\.primary\}/);
  assert.match(publicApp, /id=\{MAIN_CONTENT_ID\}/);
  assert.match(publicApp, /tabIndex=\{-1\}/);
  assert.match(publicShell, /<footer /);
  assert.match(publicShell, /aria-current=\{ariaCurrentPage\(/);
  assert.match(publicShell, /aria-expanded=\{mobileOpen\}/);
  assert.match(publicShell, /aria-controls="mobile-nav"/);
  assert.match(publicShell, /aria-label=\{t\.nav\.account\}/);
  assert.match(shared, /id=\{MAIN_CONTENT_ID\}/);
  assert.match(shared, /aria-current="page"/);
  assert.match(shared, /<footer /);
  assert.match(embed, /id=\{MAIN_CONTENT_ID\}/);
  assert.match(embed, /"--accent".*#6f5c30/);
  assert.match(embed, /"--border-strong".*#8a847c/);
  assert.match(notFound, /id=\{MAIN_CONTENT_ID\}/);
});

test("marketing pages no longer jump from h1 to h3", async () => {
  const govops = await readFile(join(appRoot, "views", "GovOpsView.tsx"), "utf8");
  const portal = await readFile(join(appRoot, "views", "PortalView.tsx"), "utf8");
  assert.match(govops, /<h2 className="text-xl font-medium text-\[var\(--ink\)\] font-serif">\{card\.title\}<\/h2>/);
  assert.match(portal, /<h2 className="text-xl font-medium text-\[var\(--ink\)\] font-serif">\{step\.title\}<\/h2>/);
  assert.equal(headingSkips([1, 2, 2]), false);
});
