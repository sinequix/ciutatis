#!/usr/bin/env node
// Decides whether a pull request has to run the Paperclip PR suite
// (pr-trusted.yml). It does when the pull request changes any path outside
// the Ciutatis-only list below. pr.yml calls this with the changed paths.
//
// The list names the paths that no Paperclip package depends on. A path that
// is not on it counts as Paperclip, so a new directory runs the suite until
// someone adds it here.
//
// The suite's Build job runs `pnpm -r build`, which also builds the Ciutatis
// packages. A pull request that skips the suite skips that build too.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const CIUTATIS_DIRECTORIES = [
  "apps/",
  "workers/",
  "packages/economy/",
  "packages/civic-shared/",
  "packages/db-cloudflare/",
  "docs/",
  ".cursor/",
  "workfiles/",
];

export const CIUTATIS_FILES = ["CLOUDFLARE-MIGRATION.md"];

// The workspace shares one lockfile and one install, so a Ciutatis manifest
// reaches Paperclip through everything except the fields below.
const MANIFEST_FIELDS_OUTSIDE_INSTALL = ["description", "exports", "files"];
// pnpm runs these scripts of a workspace package during `pnpm install`.
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall", "prepare"];

function isCiutatisPath(changed) {
  return CIUTATIS_FILES.includes(changed) ||
    CIUTATIS_DIRECTORIES.some((directory) => changed.startsWith(directory));
}

function isManifest(changed) {
  return changed === "package.json" || changed.endsWith("/package.json");
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
}

/**
 * The part of a package manifest that the workspace install reads, as text
 * that is equal for two manifests exactly when that part is equal.
 * @param {string} text Contents of a package.json.
 */
export function manifestInstallInputs(text) {
  const manifest = JSON.parse(text);
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) {
    throw new Error("a package manifest must be a JSON object");
  }
  const inputs = { ...manifest };
  for (const field of MANIFEST_FIELDS_OUTSIDE_INSTALL) delete inputs[field];
  const scripts = manifest.scripts;
  if (scripts !== null && typeof scripts === "object" && !Array.isArray(scripts)) {
    inputs.scripts = Object.fromEntries(
      INSTALL_SCRIPTS.filter((name) => name in scripts).map((name) => [name, scripts[name]]),
    );
  }
  return JSON.stringify(sortKeys(inputs));
}

function manifestChangesInstall(changed, readManifest) {
  try {
    const versions = readManifest(changed);
    if (!versions || typeof versions.base !== "string" || typeof versions.head !== "string") return true;
    return manifestInstallInputs(versions.base) !== manifestInstallInputs(versions.head);
  } catch {
    return true;
  }
}

/**
 * @param {unknown} paths Repository-relative paths the pull request changes.
 * @param {(path: string) => { base?: string, head?: string } | null | undefined} [readManifest]
 *   Returns the contents of a package.json before and after the pull request.
 *   Without it, every changed manifest counts as Paperclip.
 * @returns {{ core: boolean, reason: string, corePaths: string[] }}
 */
export function classify(paths, readManifest = () => null) {
  if (!Array.isArray(paths) || paths.some((changed) => typeof changed !== "string")) {
    return { core: true, reason: "the changed paths could not be read", corePaths: [] };
  }
  const changedPaths = paths.filter((changed) => changed.trim() !== "");
  if (changedPaths.length === 0) {
    return { core: true, reason: "no changed path was found", corePaths: [] };
  }
  const corePaths = changedPaths.filter((changed) =>
    !isCiutatisPath(changed) || (isManifest(changed) && manifestChangesInstall(changed, readManifest)));
  if (corePaths.length === 0) {
    return {
      core: false,
      reason: `all ${changedPaths.length} changed paths belong to Ciutatis`,
      corePaths,
    };
  }
  return {
    core: true,
    reason: `${corePaths.length} of ${changedPaths.length} changed paths reach Paperclip`,
    corePaths,
  };
}

function gitShow(revision, file) {
  return execFileSync("git", ["show", `${revision}:${file}`], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    stdio: ["ignore", "pipe", "ignore"],
  });
}

function main() {
  // `git diff --name-only -z` separates paths with NUL, so a path can hold a
  // line break without becoming two paths.
  const paths = readFileSync(0, "utf8").split("\0").filter((changed) => changed !== "");
  // pr.yml checks out the merge commit: its first parent is the base branch.
  // A manifest the pull request adds or removes has only one version, and
  // `git show` then fails, which counts as Paperclip.
  const verdict = classify(paths, (file) => ({ base: gitShow("HEAD^1", file), head: gitShow("HEAD", file) }));
  const examples = verdict.corePaths.slice(0, 5).map((changed) => JSON.stringify(changed)).join(", ");
  const detail = examples ? ` (${examples}${verdict.corePaths.length > 5 ? ", ..." : ""})` : "";
  const action = verdict.core ? "running the Paperclip suite" : "skipping the Paperclip suite";
  console.log(`::notice title=PR scope::${verdict.reason}${detail}; ${action}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `core=${verdict.core}\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
