import assert from "node:assert/strict";
import { test } from "node:test";

import { SNAPSHOT_PATH, blockingPaths, isOutsideThePageBuild } from "../economy-page-deploy-scope.mjs";

test("the snapshot, docs, workflows and tests do not block the page deploy", () => {
  const paths = [
    SNAPSHOT_PATH,
    "docs/DEPLOY.md",
    "doc/DEVELOPING.md",
    ".github/workflows/economy-data-refresh.yml",
    "packages/economy/README.md",
    "packages/economy/src/snapshot-integrity.test.ts",
    "apps/landing/app/economy/model.test.ts",
    "apps/landing/app/portal/RequestFormView.test.tsx",
    "workfiles/economy-research/notes.txt",
  ];
  assert.deepEqual(blockingPaths(paths), []);
});

test("a path that a page build can read blocks the page deploy", () => {
  const paths = [
    SNAPSHOT_PATH,
    "apps/landing/app/economy/snapshot.ts",
    "packages/economy/src/pack.ts",
    "packages/economy/snapshots/phase1.json",
    "packages/shared/src/index.ts",
    "pnpm-lock.yaml",
    "package.json",
    "workers/economy/src/app.ts",
    "",
  ];
  assert.deepEqual(blockingPaths(paths), paths.slice(1, -1));
});

test("a directory name inside another path is not an unread directory", () => {
  assert.equal(isOutsideThePageBuild("apps/landing/docs/page.tsx"), false);
  assert.equal(isOutsideThePageBuild("apps/landing/AGENTS.md"), true);
});

test("markdown passes only at the root of the repo or with a name for people who work on it", () => {
  assert.equal(isOutsideThePageBuild("CLOUDFLARE-MIGRATION.md"), true);
  assert.equal(isOutsideThePageBuild("packages/shared/CHANGELOG.md"), true);
  assert.equal(isOutsideThePageBuild("apps/landing/content/guide.md"), false);
  assert.equal(isOutsideThePageBuild("packages/economy/src/notes.md"), false);
});

test("a file that the site serves as it is blocks the page deploy", () => {
  assert.equal(isOutsideThePageBuild("apps/landing/public/fonts/NOTICE.md"), false);
});
