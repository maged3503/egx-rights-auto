#!/usr/bin/env node
import assert from "node:assert/strict";
import {
  parsePrices,
  parseListing,
  parseRightIssue,
  validIssueDates,
  parseDmy,
  nextTradingDay,
  formatEgp,
} from "./update-data.mjs";

const priceHtml = `
Last update: 2026-12-24 14:30:32
<td class="egid-company-cell"><strong>Subscription Rights Of Delta Insurance -1</strong><small>EGS924T1C019</small></td><td>6.39</td>
<td class="egid-company-cell"><strong>Rights Issue Of QALA For Financial Invest For Common Stocks2</strong><small>EGS924R1C011</small></td><td>0.67</td>
<td class="egid-company-cell"><strong>Normal Stock</strong><small>EGS000000000</small></td><td>10.00</td>
`;
const prices = parsePrices(priceHtml);
assert.equal(prices.priceDate, "2026-12-24");
assert.equal(prices.prices.EGS924T1C019.price, 6.39);
assert.equal(prices.prices.EGS924R1C011.price, 0.67);
assert.equal(Object.keys(prices.prices).length, 2);

const listingText = `
QALA For Financial Investments EGX: CCAP Listing the Pre-Emptive Subscription Rights of QALA for Financial Investments Separately from its Underlying Shares (Main Market)
The company's issued rights amounted to 773,536,000 rights resulting from the company's issued capital increase from EGP 21,132,320,000 to EGP 25 billion.
Such increase amounting EGP 3,867,680,000 distributed on 773,536,000 shares at a par value of EGP 5 per share, without issuance expenses.
It is paid in cash subscriptions of the company existing shareholders (owner of the shares by the end of 08/12/2026 trading session within 0.1830220250308532 New Share for each outstanding share.
The Pre-emptive Subscription Rights shall be added to EGX database to be traded (separately from the underlying shares) Starting 13/12/2026 till the end of 06/01/2027 trading session only if the market price were higher than the subscription price using the following ISIN Codes:- Subscription rights of the common shares: EGS924R1C011. Subscription rights of the preferred shares: EGS924S1C010.
Ending Date of Subscription to Rights Issue : 12/01/2027
`;
const listing = parseListing(listingText, "https://6ix.com/news/example");
assert.equal(listing.ticker, "CCAP");
assert.deepEqual(listing.isins, ["EGS924R1C011", "EGS924S1C010"]);
assert.equal(listing.capitalAfter, 25e9);
assert.equal(listing.increaseValue, 3867680000);
assert.equal(listing.nominal, 5);
assert.equal(listing.fees, 0);
assert.equal(listing.entitlementDate, "2026-12-08");
assert.equal(listing.tradingStart, "2026-12-13");
assert.equal(listing.tradingEnd, "2027-01-06");
assert.equal(listing.subEnd, "2027-01-12");
assert.ok(Math.abs(listing.ratioPerShare - 0.1830220250308532) < 1e-12);

const rightIssueText = `
Company Name : Delta Insurance ISIN Code : EGS63031C016 Reuters Code : DEIN.CA Subscription Price : EGP 4 Entitled to Rights Issue till : 13/12/2026 Beginning Date Of Subscription to Rights Issue : 16/12/2026 Ending Date of Subscription to Rights Issue : 31/12/2026 Number of Shares Prior to Right Offering : 137,500,000 shares Number of Shares Pursuant to Rights Offering : 187,500,000 shares Number of Shares Increased : 50,000,000 shares
`;
const rightIssue = parseRightIssue(rightIssueText, "https://6ix.com/news/delta");
assert.equal(rightIssue.ticker, "DEIN");
assert.equal(rightIssue.subPrice, 4);
assert.equal(rightIssue.subStart, "2026-12-16");
assert.equal(rightIssue.subEnd, "2026-12-31");
assert.ok(Math.abs(rightIssue.ratioPerShare - 50 / 137.5) < 1e-12);

assert.equal(parseDmy("31/02/2027"), null);
assert.equal(nextTradingDay("2026-12-24"), "2026-12-27"); // Thursday -> Sunday
assert.equal(nextTradingDay("2026-12-27"), "2026-12-28");
assert.equal(formatEgp(3867680000), "3.87 مليار جنيه");
assert.ok(validIssueDates({ ...listing, subStart: listing.tradingStart }));
assert.ok(!validIssueDates({ ...listing, subEnd: listing.tradingEnd }));

console.log("scripts/self-test: PASS");
