#!/usr/bin/env node
// The economy refresh deploys the landing page with no person in between. It
// may do that only when the page that is live was built from a commit that
// differs from the new one in the snapshot and in files no page build reads.
// Any other changed path means that `main` holds work nobody has seen on a
// preview, and a person must deploy it.
//
// Reads changed paths from stdin, one on each line. Prints the paths that
// block the deploy and exits 1 when there is one.

import { pathToFileURL } from "node:url";

export const SNAPSHOT_PATH = "packages/economy/snapshots/panel.json";

// Directories that no build of apps/landing reads.
const UNREAD_DIRECTORIES = [".github/", "doc/", "docs/", "maps/", "rules/", "workfiles/"];
const UNREAD_SUFFIXES = [".test.ts", ".test.tsx", ".test.mjs"];
// Markdown that is for people who work on the repo. Any other `.md` file can
// be content: apps/landing imports files as text (`?raw`, `import.meta.glob`).
const UNREAD_MARKDOWN_NAMES = ["AGENTS.md", "CHANGELOG.md", "README.md"];

/** True when a change to this path can't change the landing page that a build makes. */
export function isOutsideThePageBuild(path) {
  if (path === SNAPSHOT_PATH) return true;
  if (UNREAD_DIRECTORIES.some((directory) => path.startsWith(directory))) return true;
  const segments = path.split("/");
  // A build copies every file under a `public` directory to the site, whatever its name.
  if (segments.includes("public")) return false;
  if (path.endsWith(".md")) {
    // At the root of the repo, or one of the names above in any directory.
    return segments.length === 1 || UNREAD_MARKDOWN_NAMES.includes(segments.at(-1));
  }
  return UNREAD_SUFFIXES.some((suffix) => path.endsWith(suffix));
}

/** The changed paths that a person must deploy. An empty list lets the workflow deploy. */
export function blockingPaths(paths) {
  return paths.filter((path) => path !== "" && !isOutsideThePageBuild(path));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  let input = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) input += chunk;
  const blocking = blockingPaths(input.split("\n").map((line) => line.trim()));
  for (const path of blocking) process.stdout.write(`${path}\n`);
  process.exit(blocking.length > 0 ? 1 : 0);
}
