import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEBT_QUARTERLY_PAGE } from "./catalog.js";
import { debtProfileTotals } from "./debt-profile.js";
import { debtProfileOf, debtWorkbookLinks, parseDebtQuarterly } from "./debt-quarterly.js";
import { inflateRaw } from "./inflate-node.js";
import { rawKey, workerRawStore } from "./raw-store.js";
import { readWorkbook } from "./xlsx.js";

/**
 * Writes `debt-profile.json`: the maturity schedule of the latest quarterly
 * debt workbook. It asks the source nothing. The page and the workbook are
 * read from the raw store, where a backfill of `finanzas-deuda-trimestral`
 * with `--raw-store` keeps them.
 *
 *   tsx --env-file=../../workers/economy/.dev.vars src/debt-profile-cli.ts --raw-store http://127.0.0.1:8791 --vintage 2026-12-18 [--out <file>]
 */

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const at = arg("raw-store");
const vintage = arg("vintage");
const token = process.env.ECONOMY_INGEST_TOKEN ?? "";
if (!at || !vintage || !token) {
  console.error("Usage: tsx src/debt-profile-cli.ts --raw-store <worker origin> --vintage <day> [--out <file>], with ECONOMY_INGEST_TOKEN in the environment");
  process.exit(2);
}
const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = arg("out") ?? join(packageRoot, "debt-profile.json");
const store = workerRawStore(at, token);

const page = await store.get(await rawKey(vintage, DEBT_QUARTERLY_PAGE));
if (!page) throw new Error(`the raw store has no copy of ${DEBT_QUARTERLY_PAGE} for ${vintage}`);
const links = debtWorkbookLinks(new TextDecoder().decode(page));
const latest = links[links.length - 1];
if (!latest) throw new Error("the stored page links no deuda_publica_*.xlsx");
const bytes = await store.get(await rawKey(vintage, latest.url));
if (!bytes) throw new Error(`the raw store has no copy of ${latest.url} for ${vintage}`);

const parsed = parseDebtQuarterly(readWorkbook(bytes, inflateRaw));
const profile = debtProfileOf(parsed, { url: latest.url, name: latest.name });
for (const check of parsed.checks) {
  console.log(`${Math.abs(check.published - check.computed).toFixed(4)} apart | ${check.what}`);
}
const years = debtProfileTotals(profile);
const capital = years.reduce((total, year) => total + year.capital, 0);
const interest = years.reduce((total, year) => total + year.interest, 0);
console.log(`rows add up to capital ${capital.toFixed(3)} (published ${profile.published.capital}) and interest ${interest.toFixed(3)} (published ${profile.published.interest})`);
writeFileSync(out, `${JSON.stringify(profile)}\n`);
console.log(`Wrote ${profile.rows.length} rows and ${profile.groupRows.length} group rows of ${latest.name}, as of ${profile.asOf}, to ${out}`);
