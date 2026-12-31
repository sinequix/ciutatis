import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { classify, manifestInstallInputs } from "../ciutatis-pr-scope.mjs";

const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "ciutatis-pr-scope.mjs");

const manifest = (overrides = {}) => JSON.stringify({
  name: "ciutatis-web",
  private: true,
  scripts: { build: "next build", test: "node --test lib/a.test.ts" },
  dependencies: { next: "~16.5.0" },
  devDependencies: { "@types/node": "^24.0.0" },
  engines: { node: ">=24.11.0" },
  ...overrides,
}, null, 2);

test("a pull request that changes only Ciutatis paths skips the Paperclip suite", () => {
  const verdict = classify([
    "apps/landing/app/economy/Chat.tsx",
    "apps/landing/tsconfig.json",
    "workers/economy/src/app.ts",
    "workers/economy/wrangler.toml",
    "packages/economy/src/model.ts",
    "packages/civic-shared/src/index.ts",
    "packages/db-cloudflare/src/migrations/0015_account_subscriptions.sql",
    "docs/DEPLOY.md",
    ".cursor/feature/sentry-public-landing.mdc",
    "workfiles/economy-research/notes.md",
    "CLOUDFLARE-MIGRATION.md",
  ]);
  assert.equal(verdict.core, false);
  assert.deepEqual(verdict.corePaths, []);
});

test("one Paperclip path is enough to run the Paperclip suite", () => {
  const verdict = classify(["apps/landing/app/page.tsx", "ui/src/lib/sentry.ts"]);
  assert.equal(verdict.core, true);
  assert.deepEqual(verdict.corePaths, ["ui/src/lib/sentry.ts"]);
});

test("every path outside the Ciutatis list counts as Paperclip", () => {
  for (const changed of [
    "server/src/index.ts",
    "cli/src/index.ts",
    "packages/shared/src/index.ts",
    "packages/db/src/schema/index.ts",
    "packages/adapters/cloudflare-workers-ai/package.json",
    "scripts/smoke-prod.mjs",
    "tests/e2e/playwright.config.ts",
    "doc/DEVELOPING.md",
    "rules/company-scope-exceptions.mdc",
    "README.md",
    "AGENTS.md",
    "Dockerfile",
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "turbo.json",
    ".claude/launch.json",
    ".github/workflows/pr.yml",
    ".github/workflows/civic-data-refresh.yml",
    ".github/scripts/ciutatis-pr-scope.mjs",
  ]) {
    assert.equal(classify([changed]).core, true, changed);
  }
});

test("a path that only looks like a Ciutatis path counts as Paperclip", () => {
  for (const changed of [
    "apps",
    "apps-old/landing/page.tsx",
    "packages/economy-tools/index.ts",
    "packages/db-cloudflare.json",
    "docs.md",
    "server/apps/landing/page.tsx",
    "Apps/landing/page.tsx",
    "nested/CLOUDFLARE-MIGRATION.md",
  ]) {
    assert.equal(classify([changed]).core, true, changed);
  }
});

test("an empty or unreadable list of paths runs the Paperclip suite", () => {
  assert.equal(classify([]).core, true);
  assert.equal(classify(["", "  "]).core, true);
  assert.equal(classify(undefined).core, true);
  assert.equal(classify([42]).core, true);
});

test("a Ciutatis manifest that changes only its own scripts skips the Paperclip suite", () => {
  const changed = "apps/landing/package.json";
  const base = manifest();
  for (const head of [
    manifest({ scripts: { build: "next build", test: "node --test lib/a.test.ts lib/b.test.ts", "test:portal": "node --test app/portal/*.test.ts" } }),
    manifest({ exports: { "./auction-results.json": "./auction-results.json" }, files: ["dist"], description: "Public site" }),
    // The same manifest with its keys in another order.
    JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(base)).reverse())),
  ]) {
    assert.equal(classify([changed], () => ({ base, head })).core, false, head);
  }
});

test("a Ciutatis manifest that changes what the workspace installs runs the Paperclip suite", () => {
  const changed = "apps/landing/package.json";
  const base = manifest();
  for (const head of [
    manifest({ dependencies: { next: "~16.6.0" } }),
    manifest({ dependencies: { next: "~16.5.0", "@ui-sdk/core": "0.1.0-beta.25" } }),
    manifest({ devDependencies: { "@types/node": "^22.0.0" } }),
    manifest({ engines: { node: ">=22" } }),
    manifest({ name: "ciutatis-site" }),
    manifest({ pnpm: { overrides: { react: "19.2.0" } } }),
    manifest({ scripts: { build: "next build", postinstall: "node scripts/setup.mjs" } }),
    manifest({ scripts: { build: "next build", prepare: "pnpm build" } }),
  ]) {
    const verdict = classify(["apps/landing/app/page.tsx", changed], () => ({ base, head }));
    assert.equal(verdict.core, true, head);
    assert.deepEqual(verdict.corePaths, [changed]);
  }
});

test("a Ciutatis manifest that cannot be compared runs the Paperclip suite", () => {
  const changed = "workers/economy/package.json";
  const text = manifest();
  // No reader at all.
  assert.equal(classify([changed]).core, true);
  for (const readManifest of [
    () => null,
    // A manifest the pull request adds or removes has one version only.
    () => ({ head: text }),
    () => ({ base: text }),
    () => ({ base: text, head: "{ not json" }),
    () => ({ base: "[]", head: "[]" }),
    () => { throw new Error("git show failed"); },
  ]) {
    assert.equal(classify([changed], readManifest).core, true, String(readManifest));
  }
});

test("only a file named package.json is compared as a manifest", () => {
  let reads = 0;
  const verdict = classify(
    ["apps/landing/my-package.json", "apps/landing/package.json.bak", "apps/landing/public/data/package.json/index.json"],
    () => { reads += 1; return null; },
  );
  assert.equal(verdict.core, false);
  assert.equal(reads, 0);
});

test("the install inputs of a manifest ignore its ordinary scripts and keep its install scripts", () => {
  assert.equal(
    manifestInstallInputs(manifest({ scripts: { test: "a" } })),
    manifestInstallInputs(manifest({ scripts: { test: "b", lint: "c" } })),
  );
  assert.notEqual(
    manifestInstallInputs(manifest({ scripts: { test: "a" } })),
    manifestInstallInputs(manifest({ scripts: { test: "a", preinstall: "node check.mjs" } })),
  );
});

function repository(files) {
  const directory = mkdtempSync(path.join(tmpdir(), "ciutatis-pr-scope-"));
  const git = (...args) => execFileSync("git", args, { cwd: directory, stdio: "ignore" });
  const commit = (contents, message) => {
    for (const [file, text] of Object.entries(contents)) {
      mkdirSync(path.dirname(path.join(directory, file)), { recursive: true });
      writeFileSync(path.join(directory, file), text);
    }
    git("add", "-A");
    git("-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-q", "--no-gpg-sign", "-m", message);
  };
  git("init", "-q");
  commit(files.base, "base");
  commit(files.head, "head");
  return directory;
}

function run(input, cwd) {
  const directory = mkdtempSync(path.join(tmpdir(), "ciutatis-pr-scope-output-"));
  const output = path.join(directory, "output");
  try {
    const result = spawnSync(process.execPath, [script], {
      cwd,
      input,
      encoding: "utf8",
      env: { ...process.env, GITHUB_OUTPUT: output },
    });
    return { ...result, output: result.status === 0 ? readFileSync(output, "utf8") : "" };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("the command reads NUL-separated paths and writes the verdict for the workflow", () => {
  const own = run("apps/landing/app/page.tsx\0docs/DEPLOY.md\0");
  assert.equal(own.status, 0, own.stderr);
  assert.equal(own.output, "core=false\n");
  assert.match(own.stdout, /^::notice title=PR scope::/);

  const core = run("apps/landing/app/page.tsx\0server/src/index.ts\0");
  assert.equal(core.status, 0, core.stderr);
  assert.equal(core.output, "core=true\n");
  assert.match(core.stdout, /server\/src\/index\.ts/);
});

test("a path with a line break stays one path", () => {
  const result = run("apps/landing/a\nserver/b.ts\0");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output, "core=false\n");
});

test("the command with no paths asks for the Paperclip suite", () => {
  const result = run("");
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.output, "core=true\n");
});

test("the command compares a changed manifest between the base and the merge commit", () => {
  const changed = "apps/landing/package.json";
  const scriptsOnly = repository({
    base: { [changed]: manifest() },
    head: { [changed]: manifest({ scripts: { build: "next build", test: "node --test lib/*.test.ts" } }) },
  });
  const dependency = repository({
    base: { [changed]: manifest() },
    head: { [changed]: manifest({ dependencies: { next: "~16.6.0" } }) },
  });
  const added = repository({
    base: { "apps/landing/app/page.tsx": "export default null;\n" },
    head: { [changed]: manifest() },
  });
  try {
    assert.equal(run(`${changed}\0`, scriptsOnly).output, "core=false\n");
    assert.equal(run(`${changed}\0`, dependency).output, "core=true\n");
    assert.equal(run(`${changed}\0`, added).output, "core=true\n");
  } finally {
    for (const directory of [scriptsOnly, dependency, added]) rmSync(directory, { recursive: true, force: true });
  }
});
