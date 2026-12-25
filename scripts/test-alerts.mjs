import assert from "node:assert/strict";
import { previousBusinessDay } from "./business-days.mjs";
import { getDueDeadlineAlerts } from "./alert-logic.mjs";

assert.equal(previousBusinessDay("2026-12-21"), "2026-12-20");
assert.equal(previousBusinessDay("2026-12-20"), "2026-12-17");
assert.equal(previousBusinessDay("2026-12-19"), "2026-12-17");
assert.equal(previousBusinessDay("2026-12-18"), "2026-12-17");
assert.throws(() => previousBusinessDay("2026-02-30"), /Invalid calendar date/);

const rights = [{
  id: "sample",
  company: "Sample Co",
  ticker: "TEST.CA",
  tradingEnd: "2026-12-21",
  subEnd: "2026-12-20",
}];
assert.deepEqual(getDueDeadlineAlerts(rights, "2026-12-20").map(({ label }) => label), ["نهاية تداول الحق"]);
assert.deepEqual(getDueDeadlineAlerts(rights, "2026-12-17").map(({ label }) => label), ["نهاية الاكتتاب"]);
assert.throws(() => getDueDeadlineAlerts([{ id: "bad", subEnd: "2026-02-30" }], "2026-02-26"), /Invalid calendar date/);

console.log("scripts/test-alerts: PASS");
