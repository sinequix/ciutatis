import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  CRITICAL_FONT_PRELOADS,
  INSTITUTION_LOGO_SIZE,
  LOCAL_FONT_FACES,
  RESIDUAL_PAPERCLIP_ASSETS,
} from "./critical-assets";

const landingRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const publicRoot = join(landingRoot, "public");
const appRoot = join(landingRoot, "app");

function walkFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const entries = readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === ".next" || entry.name === ".open-next") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(path));
    else files.push(path);
  }
  return files;
}

test("each preloaded font exists as a real WOFF2 file under public/", () => {
  for (const font of CRITICAL_FONT_PRELOADS) {
    const fontPath = join(publicRoot, "fonts", font.fileName);
    assert.equal(existsSync(fontPath), true, `${font.fileName} should exist`);
    assert.equal(statSync(fontPath).isFile(), true);
    assert.equal(readFileSync(fontPath).subarray(0, 4).toString("ascii"), "wOF2");
    assert.equal(font.href, `/fonts/${font.fileName}`);
    assert.equal(font.type, "font/woff2");
  }
});

test("local @font-face files exist and globals.css uses font-display: swap", () => {
  const css = readFileSync(join(appRoot, "globals.css"), "utf8");
  for (const face of LOCAL_FONT_FACES) {
    const fontPath = join(publicRoot, "fonts", face.fileName);
    assert.equal(existsSync(fontPath), true, `${face.fileName} should exist`);
    assert.match(css, new RegExp(`url\\("${face.href}"\\)\\s+format\\("woff2"\\)`));
  }
  const faces = css.split("@font-face").slice(1);
  assert.ok(faces.length >= LOCAL_FONT_FACES.length);
  for (const face of faces) {
    assert.match(face, /font-display:\s*swap/);
  }
  assert.match(css, /--font-sans:\s*"InterVariable"/);
});

test("SiteDocument preloads each critical font with the required attributes", () => {
  const document = readFileSync(join(appRoot, "SiteDocument.tsx"), "utf8");
  const helper = readFileSync(join(landingRoot, "lib", "critical-assets.ts"), "utf8");
  assert.match(document, /CRITICAL_FONT_PRELOADS/);
  assert.match(document, /rel="preload"/);
  assert.match(document, /as="font"/);
  assert.match(document, /crossOrigin="anonymous"/);
  assert.match(helper, /\/fonts\/InterVariable\.woff2/);
  for (const font of CRITICAL_FONT_PRELOADS) {
    assert.match(document, /type=\{font\.type\}/);
    assert.match(document, /href=\{font\.href\}/);
    assert.equal(font.type, "font/woff2");
  }
});

test("residual Paperclip public assets are gone and unreferenced", () => {
  const repoRoot = join(landingRoot, "..", "..");
  const publicFiles = walkFiles(publicRoot).map((path) => path.slice(publicRoot.length + 1));
  for (const residual of RESIDUAL_PAPERCLIP_ASSETS) {
    assert.equal(existsSync(join(publicRoot, residual)), false, `${residual} should be removed`);
    assert.equal(publicFiles.includes(residual), false);
  }
  assert.equal(existsSync(join(publicRoot, "public-site")), false);

  const allowListed = new Set([
    join(landingRoot, "lib", "critical-assets.ts"),
    join(landingRoot, "lib", "assets-cwv.test.ts"),
  ]);
  const searchRoots = ["apps/landing", "ui", "docs", "doc"];
  for (const residual of RESIDUAL_PAPERCLIP_ASSETS) {
    const needle = residual.split("/").pop() ?? residual;
    for (const root of searchRoots) {
      const dir = join(repoRoot, root);
      if (!existsSync(dir)) continue;
      for (const file of walkFiles(dir)) {
        if (allowListed.has(file)) continue;
        if (!/\.(ts|tsx|js|jsx|css|html|json|md|webmanifest)$/.test(file)) continue;
        const text = readFileSync(file, "utf8");
        assert.equal(text.includes(needle), false, `${file} still references ${needle}`);
      }
    }
  }
});

test("paperclip-thinking.svg stays only while a source file still references it", () => {
  const asset = join(publicRoot, "paperclip-thinking.svg");
  const boardChat = readFileSync(join(landingRoot, "src", "admin", "pages", "BoardChat.tsx"), "utf8");
  if (existsSync(asset)) {
    assert.match(boardChat, /\/paperclip-thinking\.svg/);
  } else {
    assert.doesNotMatch(boardChat, /\/paperclip-thinking\.svg/);
  }
});

test("the institution logo image declares size and decoding attributes", () => {
  const view = readFileSync(join(appRoot, "portal", "InstitutionPortalView.tsx"), "utf8");
  assert.match(view, /width=\{INSTITUTION_LOGO_SIZE\}/);
  assert.match(view, /height=\{INSTITUTION_LOGO_SIZE\}/);
  assert.match(view, /decoding="async"/);
  assert.match(view, /fetchPriority="high"/);
  assert.equal(INSTITUTION_LOGO_SIZE, 64);
});
