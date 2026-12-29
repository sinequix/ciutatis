// The language that the server writes on <html>, and the root layout that owns each public address.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/lib/html-lang.test.ts
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { allLocalizedPaths, htmlLang, isPublicPath, resolveRoute, sharePath } from "./routes";

const landingRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const appRoot = join(landingRoot, "app");

const PUBLIC_PATHS = [
  ...allLocalizedPaths(),
  "/ar/municipio/7000-tandil",
  "/en/ar/municipio/7000-tandil",
  "/ar/provincia/buenos-aires",
  "/en/ar/provincia/buenos-aires",
  "/us/municipio/new-york",
  "/portal/ciu-ciutatis",
  "/en/portal/ciu-ciutatis",
  "/es/portal/ciu-ciutatis",
  "/portal/requests/abc-123",
  "/es/portal/requests/abc-123",
  "/portal/ciu-ciutatis/r/tan-1",
  "/en/portal/ciu-ciutatis/r/tan-1",
  "/es/portal/ciu-ciutatis/r/tan-1",
  sharePath("en", "x1"),
  sharePath("es", "x1"),
  "/economy/embed",
  "/en/economy/embed",
  "/es/economia/embed",
];

test("htmlLang is en on English addresses and es on Spanish ones", () => {
  const spanish = [
    "/",
    "/es",
    "/es/",
    "/es/govops",
    "/es/economia",
    "/es/economia/p/x1",
    "/es/economia/embed",
    "/ar",
    "/ar/municipio/7000-tandil",
    "/es/portal",
    "/es/portal/ciu-ciutatis",
    "/es/portal/ciu-ciutatis/r/tan-1",
    "/es/cuenta",
    "/es/economia/p/x1",
    "/no-such-page",
    "/english",
  ];
  const english = [
    "/en",
    "/en/",
    "/govops",
    "/en/govops",
    "/scrutiny",
    "/explore",
    "/portal",
    "/en/portal",
    "/portal/ciu-ciutatis",
    "/portal/ciu-ciutatis/r/tan-1",
    "/en/portal/ciu-ciutatis/r/tan-1",
    "/collaborate",
    "/economy",
    "/en/economy",
    "/economy/p/x1",
    "/en/economy/p/x1",
    "/economy/embed",
    "/en/economy/embed",
    "/account",
    "/en/ar",
    "/en/ar/municipio/7000-tandil",
    "/en/no-such-page",
  ];
  for (const path of spanish) assert.equal(htmlLang(path), "es", path);
  for (const path of english) assert.equal(htmlLang(path), "en", path);
  for (const path of PUBLIC_PATHS) assert.equal(htmlLang(path), resolveRoute(path).locale, path);
});

test("the English root layout emits lang=en and the Spanish one emits lang=es", async () => {
  const english = await readFile(join(appRoot, "(en)", "layout.tsx"), "utf8");
  const spanish = await readFile(join(appRoot, "(site)", "layout.tsx"), "utf8");
  const document = await readFile(join(appRoot, "SiteDocument.tsx"), "utf8");
  assert.match(english, /<SiteDocument lang="en"/);
  assert.match(spanish, /<SiteDocument lang="es"/);
  assert.match(document, /<html lang=\{lang\}/);
});

async function pageFiles(dir: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const next = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...(await pageFiles(join(dir, entry.name), next)));
    else if (entry.name === "page.tsx") files.push(next);
  }
  return files;
}

function matchesPage(pathname: string, page: string): boolean {
  const parts = pathname.split("/").filter(Boolean);
  const route = page
    .replace(/\/page\.tsx$/, "")
    .split("/")
    .filter((segment) => segment && !segment.startsWith("("));
  let i = 0;
  for (const segment of route) {
    if (segment.startsWith("[[...") && segment.endsWith("]]")) return true;
    if (segment.startsWith("[...") && segment.endsWith("]")) return i < parts.length;
    if (segment.startsWith("[") && segment.endsWith("]")) {
      if (i >= parts.length) return false;
      i += 1;
      continue;
    }
    if (parts[i] !== segment) return false;
    i += 1;
  }
  return i === parts.length;
}

function ownerOf(pathname: string, pages: { group: "en" | "site"; file: string }[]): "en" | "site" | null {
  const ranked = pages
    .filter((page) => matchesPage(pathname, page.file))
    .sort((left, right) => right.file.split("/").length - left.file.split("/").length);
  return ranked[0]?.group ?? null;
}

test("English public addresses are served by the English root layout, and Spanish ones by the Spanish layout", async () => {
  const englishPages = (await pageFiles(join(appRoot, "(en)"))).map((file) => ({ group: "en" as const, file: `(en)/${file}` }));
  const spanishPages = (await pageFiles(join(appRoot, "(site)"))).map((file) => ({ group: "site" as const, file: `(site)/${file}` }));
  const pages = [...englishPages, ...spanishPages];

  for (const path of PUBLIC_PATHS) {
    assert.equal(isPublicPath(path) || path.includes("/p/") || path.endsWith("/embed"), true, path);
    const owner = ownerOf(path, pages);
    const locale = resolveRoute(path).locale;
    assert.equal(owner, locale === "en" ? "en" : "site", `${path} is served by ${owner ?? "no page"}`);
  }

  assert.equal(ownerOf("/economy/p/x1", pages), "en");
  assert.equal(ownerOf("/es/economia/p/x1", pages), "site");
  assert.equal(ownerOf("/economy/embed", pages), "en");
  assert.equal(ownerOf("/en/economy/embed", pages), "en");
  assert.equal(ownerOf("/es/economia/embed", pages), "site");
});

test("the not-found documents keep a language the address can correct", async () => {
  const notFound = await readFile(join(appRoot, "not-found.tsx"), "utf8");
  const globalNotFound = await readFile(join(appRoot, "global-not-found.tsx"), "utf8");
  const siteNotFound = await readFile(join(appRoot, "(site)", "not-found.tsx"), "utf8");
  const englishNotFound = await readFile(join(appRoot, "(en)", "not-found.tsx"), "utf8");
  const proxy = await readFile(join(landingRoot, "proxy.ts"), "utf8");
  assert.match(notFound, /<SiteDocument lang="es" langScript=\{langScript\(\)\}>/);
  assert.match(globalNotFound, /<SiteDocument lang="es" langScript=\{langScript\(\)\}>/);
  assert.match(siteNotFound, /<NotFoundView \/>/);
  assert.match(englishNotFound, /<NotFoundView \/>/);
  assert.match(proxy, /notFoundHtml\(htmlLang\(request\.nextUrl\.pathname\)\)/);
});
