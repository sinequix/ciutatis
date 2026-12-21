import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  AUCTION_RESULT_INDEXES,
  AUCTION_RESULTS_SITE,
  auctionListingKey,
  auctionResultKey,
  auctionResultLinks,
  packAuctionResults,
  parseAuctionResult,
  type AuctionResult,
} from "./auction-results.js";
import { parseAuctionProse } from "./auction-prose.js";
import { AUCTION_LICENSE } from "./auctions.js";
import { workerRawStore } from "./raw-store.js";

/**
 * Packs the Treasury auction result communiqués kept in the private bucket into `auction-results.json`. It reads
 * them through the economy worker's raw store and fetches nothing from the site: the pages get to the bucket first.
 *
 *   ECONOMY_INGEST_TOKEN=… tsx src/auction-results-cli.ts [--worker http://127.0.0.1:8791] [--out <file>]
 */

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const token = process.env.ECONOMY_INGEST_TOKEN ?? "";
if (!token) {
  console.error("ECONOMY_INGEST_TOKEN is not set");
  process.exit(2);
}
const store = workerRawStore(arg("worker") ?? process.env.ECONOMY_WORKER ?? "http://127.0.0.1:8791", token);
const out = arg("out") ?? join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "auction-results.json");
const decoder = new TextDecoder();

const links = new Set<string>();
for (const index of AUCTION_RESULT_INDEXES) {
  const kept = await store.get(auctionResultKey(`${AUCTION_RESULTS_SITE}${index}`));
  if (!kept) {
    console.log(`${index}: not in the bucket`);
    continue;
  }
  for (const link of auctionResultLinks(decoder.decode(kept))) links.add(link);
}
// 2024 on: the news listing pages kept in the bucket, from page 0 until the first one that is not there.
let listingPages = 0;
for (let page = 0; ; page += 1) {
  const kept = await store.get(auctionListingKey(page));
  if (!kept) break;
  listingPages += 1;
  for (const link of auctionResultLinks(decoder.decode(kept))) links.add(link);
}

const pages: Array<{ url: string; result: AuctionResult }> = [];
let missing = 0;
for (const url of [...links].sort()) {
  const kept = await store.get(auctionResultKey(url));
  if (!kept) {
    missing += 1;
    continue;
  }
  // A page with no table the table reader knows is running text (2017 to March 2020, and one page of October 2020).
  const html = decoder.decode(kept);
  const table = parseAuctionResult(html);
  pages.push({ url, result: table.rows.length > 0 ? table : parseAuctionProse(html, table.date) });
}

const dataset = packAuctionResults(pages, new Date().toISOString(), AUCTION_LICENSE);
writeFileSync(out, `${JSON.stringify(dataset)}\n`);
const dates = dataset.pages.map((page) => page.date);
console.log(
  JSON.stringify({ listingPages, links: links.size, inBucket: pages.length, notYetInBucket: missing, kept: dataset.pages.length, rows: dataset.rows.length, from: dates[0], to: dates[dates.length - 1], out }),
);
