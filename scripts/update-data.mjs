#!/usr/bin/env node
/**
 * EGX Rights data updater.
 *
 * Sources:
 * - Prices: Themar / EAC market summary (delayed EGX quotes, includes subscription rights).
 * - Terms / new issues: 6ix mirrors of EGX Listing Committee decisions and FRA right-issue releases.
 *
 * Writes:
 * - data/overrides.json
 * - data/discovered.json
 * - data/update-log.json
 *
 * Safety:
 * - Never invents prices.
 * - Keeps the last confirmed value when a source fails.
 * - Only accepts a new/updated issue when the core dates validate.
 *
 * CLI:
 *   node scripts/update-data.mjs [--dry-run] [--json] [--strict] [--offline]
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(new URL("..", import.meta.url).pathname);
const DATA = path.join(ROOT, "data");
const UA = "Mozilla/5.0 (compatible; egx-rights-updater/2.0; +https://egx-rights-updated.deed.page)";
export const PRICE_URL = "https://eac-finance.com/en/market-summary/";
export const SITEMAP_URL = "https://6ix.com/sitemap.xml";

export const KNOWN = {
  "delta-insurance": { ticker: "DEIN", rightIsins: ["EGS924T1C019"], stockIsin: "EGS63031C016" },
  "golden-tex": { ticker: "GTWL", rightIsins: ["EGS924Q1C012"], stockIsin: "EGS32161C019" },
  qalaa: { ticker: "CCAP", rightIsins: ["EGS924R1C011", "EGS924S1C010"], stockIsin: "EGS73541C012" },
  rubex: { ticker: "RUBX", rightIsins: ["EGS924U1C016"], stockIsin: "EGS3A221C018" },
  "electro-cables": { ticker: "ELEC", rightIsins: [], stockIsin: "EGS3G231C011" },
};
const TICKER_TO_ID = Object.fromEntries(Object.entries(KNOWN).map(([id, v]) => [v.ticker, id]));
const ISIN_TO_ID = Object.fromEntries(
  Object.entries(KNOWN).flatMap(([id, v]) => v.rightIsins.map((isin) => [isin, id])),
);

const log = (...args) => console.log("[egx-update]", ...args);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function cairoDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export async function fetchText(url, tries = 3, timeoutMs = 30000) {
  let lastError;
  for (let attempt = 0; attempt < tries; attempt += 1) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA, Accept: "text/html,application/xml,application/json" },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "follow",
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (error) {
      lastError = error;
      if (attempt < tries - 1) await sleep(1000 * (attempt + 1));
    }
  }
  throw lastError ?? new Error("fetch failed");
}

export function decodeEntities(value) {
  return String(value)
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

export function htmlToText(html) {
  const article = String(html).match(/<article[\s\S]*?<\/article>/i)?.[0] ?? String(html);
  return decodeEntities(
    article
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

export function parseNumber(value) {
  if (value == null) return null;
  const match = String(value).match(/[\d,]+(?:\.\d+)?/);
  if (!match) return null;
  let number = Number(match[0].replace(/,/g, ""));
  if (/billion/i.test(String(value))) number *= 1e9;
  else if (/million/i.test(String(value))) number *= 1e6;
  return Number.isFinite(number) ? number : null;
}

export function parseDmy(value) {
  const match = String(value ?? "").match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!match) return null;
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  if (date.toISOString().slice(0, 10) !== iso) return null;
  return iso;
}

export function nextTradingDay(iso) {
  const date = new Date(`${iso}T00:00:00Z`);
  do {
    date.setUTCDate(date.getUTCDate() + 1);
  } while (date.getUTCDay() === 5 || date.getUTCDay() === 6);
  return date.toISOString().slice(0, 10);
}

export function formatEgp(value) {
  if (value == null) return null;
  if (value >= 1e9) return `${(value / 1e9).toFixed(2).replace(/\.?0+$/, "")} مليار جنيه`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(2).replace(/\.?0+$/, "")} مليون جنيه`;
  return `${value.toLocaleString("en-US")} جنيه`;
}

async function pool(items, limit, worker) {
  const results = [];
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      try {
        results[index] = await worker(items[index]);
      } catch (error) {
        results[index] = { error: String(error?.message ?? error), url: items[index] };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

export function parsePrices(html) {
  const source = String(html);
  const rows = [
    ...source.matchAll(
      /<td class="egid-company-cell"><strong>([\s\S]*?)<\/strong><small>(EGS[A-Z0-9]+)<\/small><\/td>\s*<td>([\d.,]+)<\/td>/g,
    ),
  ];
  const stamps = [...source.matchAll(/Last update:\s*(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/g)]
    .map((match) => `${match[1]}T${match[2]}`)
    .sort();
  const latest = stamps.at(-1) ?? null;
  const prices = {};
  for (const [, rawName, isin, rawPrice] of rows) {
    const name = decodeEntities(rawName.replace(/<[^>]+>/g, "")).trim();
    if (!/^EGS924/.test(isin) && !/rights/i.test(name)) continue;
    const price = Number(rawPrice.replace(/,/g, ""));
    if (!Number.isFinite(price) || price <= 0) continue;
    if (!prices[isin]) prices[isin] = { isin, name, price };
  }
  return { prices, latest, priceDate: latest ? latest.slice(0, 10) : null };
}

export function parseListing(text, url = "") {
  const source = String(text);
  const ticker =
    source.match(/EGX:\s*([A-Z0-9]+)/)?.[1] ??
    source.match(/Reuters Code\s*:\s*([A-Z0-9]+)\.CA/i)?.[1] ??
    null;
  if (!ticker) return null;

  const isins = [...new Set([...source.matchAll(/EGS924[A-Z0-9]{6}/g)].map((match) => match[0]))];
  const company =
    source.match(/Company Name\s*:\s*([\s\S]+?)\s+ISIN Code/i)?.[1]?.trim() ??
    source.match(/Listing the Pre-Emptive Subscription Rights of ([\s\S]+?) Separately/i)?.[1]?.trim() ??
    ticker;
  const capital = source.match(
    /capital increase from EGP ([\d,.]+)\s*(million|billion)? to EGP ([\d,.]+)\s*(million|billion)?/i,
  );
  const trading = source.match(/Starting (\d{2}\/\d{2}\/\d{4}) till the end of (\d{2}\/\d{2}\/\d{4})/i);
  const ratio = source.match(/(?:within\s+)?([\d.]+)\s*New Share for each outstanding share/i);
  const entitlement = source.match(/by the end of (\d{2}\/\d{2}\/\d{4}) trading session/i);
  const nominal = source.match(/par value of EGP ([\d.]+)/i);
  const rightsCount = parseNumber(source.match(/issued rights amounted to ([\d,]+)/i)?.[1]);
  const before = capital ? parseNumber(`${capital[1]}${capital[2] ? ` ${capital[2]}` : ""}`) : null;
  const after = capital ? parseNumber(`${capital[3]}${capital[4] ? ` ${capital[4]}` : ""}`) : null;

  return {
    kind: "listing",
    url,
    ticker,
    company,
    companyClean: company.replace(/[,\s]+$/, ""),
    isins,
    rightsCount,
    capitalBefore: before,
    capitalAfter: after,
    increaseValue: before != null && after != null ? after - before : null,
    nominal: nominal ? Number(nominal[1]) : null,
    fees: /without issuance expenses/i.test(source)
      ? 0
      : parseNumber(source.match(/issuance expenses? of EGP ([\d.]+)/i)?.[1]),
    ratioPerShare: ratio ? Number(ratio[1]) : null,
    entitlementDate: parseDmy(entitlement?.[1]),
    tradingStart: parseDmy(trading?.[1]),
    tradingEnd: parseDmy(trading?.[2]),
    subEnd: parseDmy(
      source.match(/Ending Date of Subscription to Rights Issue\s*:\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1],
    ),
  };
}

export function parseRightIssue(text, url = "") {
  const source = String(text);
  const ticker = source.match(/Reuters Code\s*:\s*([A-Z0-9]+)\.CA/i)?.[1];
  if (!ticker) return null;
  const prior = parseNumber(source.match(/Number of Shares Prior to Right Offering\s*:\s*([\d,]+)/i)?.[1]);
  const increased = parseNumber(source.match(/Number of Shares Increased\s*:\s*([\d,]+)/i)?.[1]);
  return {
    kind: "right-issue",
    url,
    ticker,
    company: source.match(/Company Name\s*:\s*([\s\S]+?)\s+ISIN Code/i)?.[1]?.trim() ?? ticker,
    stockIsin: source.match(/ISIN Code\s*:\s*(EGS[A-Z0-9]+)/i)?.[1] ?? null,
    subPrice: parseNumber(source.match(/Subscription Price\s*:\s*EGP ([\d.]+)/i)?.[1]),
    entitlementDate: parseDmy(source.match(/Entitled to Rights Issue till\s*:\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1]),
    subStart: parseDmy(
      source.match(/Beginning Date Of Subscription to Rights Issue\s*:\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1],
    ),
    subEnd: parseDmy(
      source.match(/Ending Date of Subscription to Rights Issue\s*:\s*(\d{2}\/\d{2}\/\d{4})/i)?.[1],
    ),
    sharesPrior: prior,
    sharesIncreased: increased,
    ratioPerShare: prior && increased ? increased / prior : null,
  };
}

export function validIssueDates(issue) {
  return Boolean(
    issue.entitlementDate &&
      issue.tradingStart &&
      issue.tradingEnd &&
      issue.subStart &&
      issue.subEnd &&
      issue.entitlementDate < issue.tradingStart &&
      issue.tradingStart <= issue.tradingEnd &&
      issue.tradingEnd < issue.subEnd &&
      issue.subStart <= issue.subEnd,
  );
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(path.join(DATA, file), "utf8"));
  } catch {
    return fallback;
  }
}

export async function runUpdate(options = {}) {
  const { dryRun = false, offline = false } = options;
  await mkdir(DATA, { recursive: true });
  const overrides = await readJson("overrides.json", { issues: {} });
  overrides.issues ??= {};
  const discovered = await readJson("discovered.json", []);
  const errors = [];
  let pricesUpdated = 0;
  let termsUpdated = 0;
  let newIssues = 0;
  const today = cairoDate();
  let priceDate = overrides.priceDate ?? null;

  if (!offline) {
    try {
      const html = await fetchText(PRICE_URL);
      const parsed = parsePrices(html);
      if (parsed.priceDate) priceDate = parsed.priceDate <= today ? parsed.priceDate : today;
      overrides.priceSource = PRICE_URL;
      overrides.lastChecked = new Date().toISOString();
      for (const [isin, quote] of Object.entries(parsed.prices)) {
        const id =
          ISIN_TO_ID[isin] ?? discovered.find((issue) => issue.rightIsins?.includes(isin))?.id;
        if (!id) continue;
        const target = overrides.issues[id] ?? (overrides.issues[id] = {});
        target.lastClose = { price: quote.price, date: priceDate };
        pricesUpdated += 1;
      }
      log(`prices: ${Object.keys(parsed.prices).length} rights found, ${pricesUpdated} matched, date ${priceDate}`);
    } catch (error) {
      errors.push(`prices: ${error.message}`);
      log("prices failed:", error.message);
    }
  }

  let listingUrls = [];
  let issueUrls = [];
  if (!offline) {
    try {
      const index = await fetchText(SITEMAP_URL);
      const maps = [...index.matchAll(/<loc>(https:\/\/6ix\.com\/sitemap-news-a-recent-30d-\d+\.xml)<\/loc>/g)]
        .map((match) => match[1])
        .slice(0, 2);
      for (const map of maps) {
        const xml = await fetchText(map);
        const urls = [...xml.matchAll(/<loc>(https:\/\/6ix\.com\/news\/[^<]+)<\/loc>/g)].map((match) => match[1]);
        listingUrls.push(
          ...urls.filter((url) => /subscription-rights-of/.test(url) && /(main-market|smes-market|sme-s-market|nilex)/.test(url)),
        );
        issueUrls.push(...urls.filter((url) => /-right-issue(-|$)/.test(url)));
      }
      listingUrls = [...new Set(listingUrls)].slice(0, 12);
      issueUrls = [...new Set(issueUrls)].slice(0, 30);
      log(`discovery: ${listingUrls.length} listing pages, ${issueUrls.length} right-issue pages`);
    } catch (error) {
      errors.push(`sitemap: ${error.message}`);
      log("sitemap failed:", error.message);
    }
  }

  const listings = (
    await pool(listingUrls, 3, async (url) => parseListing(htmlToText(await fetchText(url)), url))
  ).filter((item) => item && !item.error);
  const rightIssues = (
    await pool(issueUrls, 3, async (url) => parseRightIssue(htmlToText(await fetchText(url)), url))
  ).filter((item) => item && !item.error);
  const issueByTicker = Object.fromEntries(rightIssues.map((issue) => [issue.ticker, issue]));

  for (const listing of listings) {
    const rightIssue = issueByTicker[listing.ticker] ?? {};
    const nominal = listing.nominal;
    const subPrice =
      rightIssue.subPrice ?? (nominal != null && listing.fees != null ? nominal + listing.fees : undefined);
    const fees =
      nominal != null && subPrice != null
        ? Math.max(0, Number((subPrice - nominal).toFixed(4)))
        : listing.fees;
    const merged = {
      companyEn: listing.companyClean ?? listing.company,
      ticker: `${listing.ticker}.CA`,
      rightIsins: listing.isins.length ? listing.isins : undefined,
      subPrice,
      entitlementDate: rightIssue.entitlementDate ?? listing.entitlementDate,
      subStart: rightIssue.subStart ?? listing.tradingStart,
      subEnd: rightIssue.subEnd ?? listing.subEnd,
      tradingStart: listing.tradingStart,
      tradingEnd: listing.tradingEnd,
      ratioPerShare: listing.ratioPerShare ?? rightIssue.ratioPerShare,
      rightsCount: listing.rightsCount,
      capitalBefore: listing.capitalBefore,
      capitalAfter: listing.capitalAfter,
      increaseValue: listing.increaseValue,
      nominal,
      fees,
      sources: [listing.url, rightIssue.url].filter(Boolean),
    };
    if (merged.ratioPerShare) merged.ratioPercent = Number((merged.ratioPerShare * 100).toFixed(4));
    if (!validIssueDates(merged)) {
      log(`skip ${listing.ticker}: incomplete dates`, merged.entitlementDate, merged.tradingStart, merged.tradingEnd, merged.subEnd);
      continue;
    }

    const id = TICKER_TO_ID[listing.ticker] ?? ISIN_TO_ID[listing.isins[0]] ?? listing.ticker.toLowerCase();
    const patch = {
      companyEn: merged.companyEn,
      ticker: merged.ticker,
      entitlementDate: merged.entitlementDate,
      exRightDate: nextTradingDay(merged.entitlementDate),
      tradingStart: merged.tradingStart,
      tradingEnd: merged.tradingEnd,
      subStart: merged.subStart,
      subEnd: merged.subEnd,
      ratioCalculated: false,
    };
    if (merged.subPrice != null) patch.subPrice = merged.subPrice;
    if (merged.ratioPerShare != null) {
      patch.ratioPerShare = merged.ratioPerShare;
      patch.ratioPercent = merged.ratioPercent;
    }
    if (merged.rightIsins) patch.rightIsins = merged.rightIsins;
    if (merged.increaseValue != null) {
      patch.increaseValue = merged.increaseValue;
      patch.capital = {
        before: formatEgp(merged.capitalBefore),
        after: formatEgp(merged.capitalAfter),
        increase: formatEgp(merged.increaseValue),
      };
    }
    if (merged.rightsCount != null) patch.rightsCount = `${merged.rightsCount.toLocaleString("en-US")} حق`;
    if (merged.nominal != null) patch.nominalValue = `${merged.nominal.toFixed(2)} جنيه للسهم`;
    if (merged.fees != null) {
      patch.fees = merged.fees === 0 ? "لا توجد مصاريف إصدار" : `${merged.fees} جنيه مصاريف إصدار لكل سهم`;
    }

    if (KNOWN[id]) {
      overrides.issues[id] = { ...(overrides.issues[id] ?? {}), ...patch };
      termsUpdated += 1;
      log(`terms updated: ${id}`);
    } else if (!discovered.some((issue) => issue.id === id)) {
      const accents = ["sky", "emerald", "amber", "violet", "rose"];
      discovered.push({
        id,
        company: merged.companyEn,
        shortName: merged.companyEn,
        companyEn: merged.companyEn,
        ticker: merged.ticker,
        sector: "غير محدد",
        rightName: `حق اكتتاب ${merged.companyEn}`,
        rightIsins: merged.rightIsins ?? [],
        accent: accents[discovered.length % accents.length],
        monogram: merged.companyEn.trim()[0] ?? "ح",
        ...patch,
        subPrice: merged.subPrice ?? 0,
        priceBreakdown:
          merged.fees === 0 ? "القيمة الاسمية دون مصاريف إصدار." : "القيمة الاسمية مضافًا إليها مصاريف الإصدار.",
        marketOpenPrice: null,
        lastClose: null,
        ratioPercent: merged.ratioPercent ?? 0,
        ratioPerShare: merged.ratioPerShare ?? 0,
        ratioNote: "نسبة الاستحقاق من إعلان القيد الرسمي.",
        capital: patch.capital ?? { before: "غير متاح", after: "غير متاح", increase: "غير متاح" },
        increaseValue: merged.increaseValue ?? 0,
        rightsCount: patch.rightsCount ?? "غير متاح",
        nominalValue: patch.nominalValue ?? "غير متاح",
        fees: patch.fees ?? "غير متاح",
        banks: [],
        funding: "اكتتاب نقدي لقدامى المساهمين وفق إعلان الشركة.",
        purpose: "راجع نشرة الاكتتاب الرسمية.",
        notes: [
          "أضيف تلقائيًا من إعلان قيد رسمي. تاريخ أول جلسة دون الحق محسوب كأقرب يوم تداول تالٍ للاستحقاق.",
          "راجع نشرة الاكتتاب والبنك متلقي الاكتتاب قبل التعامل.",
        ],
        highlight: `زيادة ${formatEgp(merged.increaseValue) ?? "معلنة"} عبر حقوق اكتتاب منفصلة.`,
        sources: merged.sources.map((url) => ({ title: "إعلان رسمي عبر 6ix / EGX", publisher: "6ix", date: today, url })),
      });
      newIssues += 1;
      log(`new issue: ${id}`);
    }
  }

  for (const rightIssue of rightIssues) {
    const id = TICKER_TO_ID[rightIssue.ticker];
    if (!id || !KNOWN[id]) continue;
    const target = overrides.issues[id] ?? (overrides.issues[id] = {});
    let changed = false;
    if (rightIssue.subPrice != null && rightIssue.subPrice !== target.subPrice) {
      target.subPrice = rightIssue.subPrice;
      changed = true;
    }
    for (const key of ["entitlementDate", "subStart", "subEnd"]) {
      if (rightIssue[key] && rightIssue[key] !== target[key]) {
        target[key] = rightIssue[key];
        changed = true;
      }
    }
    if (rightIssue.ratioPerShare != null) {
      target.ratioPerShare = Number(rightIssue.ratioPerShare.toFixed(6));
      target.ratioPercent = Number((rightIssue.ratioPerShare * 100).toFixed(4));
      target.ratioCalculated = false;
      changed = true;
    }
    if (rightIssue.stockIsin) target.stockIsin = rightIssue.stockIsin;
    target.ticker = `${rightIssue.ticker}.CA`;
    target.companyEn = rightIssue.company.replace(/[,\s]+$/, "");
    if (changed) {
      termsUpdated += 1;
      log(`subscription terms updated: ${id}`);
    }
  }

  overrides.lastUpdated = termsUpdated || newIssues ? today : overrides.lastUpdated;
  overrides.priceDate = priceDate ?? overrides.priceDate;
  const entry = {
    lastRun: new Date().toISOString(),
    status: offline ? "offline" : errors.length ? "partial" : "ok",
    pricesUpdated,
    termsUpdated,
    newIssues,
    errors,
    dryRun,
  };

  if (!dryRun) {
    await writeFile(path.join(DATA, "overrides.json"), `${JSON.stringify(overrides, null, 2)}\n`);
    await writeFile(path.join(DATA, "discovered.json"), `${JSON.stringify(discovered, null, 2)}\n`);
    await writeFile(path.join(DATA, "update-log.json"), `${JSON.stringify(entry, null, 2)}\n`);
  }
  log("done", entry);
  return entry;
}

const isDirect = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isDirect) {
  const args = new Set(process.argv.slice(2));
  const entry = await runUpdate({ dryRun: args.has("--dry-run"), offline: args.has("--offline") });
  if (args.has("--json")) console.log(JSON.stringify(entry));
  if (args.has("--strict") && entry.errors.length) process.exitCode = 1;
  else if (entry.errors.length && !entry.pricesUpdated && !entry.termsUpdated && !entry.newIssues) process.exitCode = 1;
}
