import { readFile, writeFile } from "node:fs/promises";

const feedPath = new URL("../data/feed.json", import.meta.url);
const sourceUrl = process.env.DATA_FEED_URL?.trim();

if (!sourceUrl) {
  console.log("DATA_FEED_URL is not configured; preserving the current feed.");
  process.exit(0);
}

const response = await fetch(sourceUrl, { headers: { "Accept": "application/json" } });
if (!response.ok) throw new Error(`Feed request failed: HTTP ${response.status}`);

const feed = await response.json();
if (!Array.isArray(feed.rights)) throw new Error("Feed must contain a rights array.");

const current = JSON.parse(await readFile(feedPath, "utf8"));
const normalized = {
  rights: feed.rights,
  updated_at: new Date().toISOString(),
  source_status: "Updated from configured feed",
  source_url: sourceUrl
};

if (JSON.stringify(normalized.rights) !== JSON.stringify(current.rights)) {
  console.log(`Updated ${normalized.rights.length} rights records.`);
} else {
  console.log("Feed data is unchanged.");
}

await writeFile(feedPath, `${JSON.stringify(normalized, null, 2)}\n`);
