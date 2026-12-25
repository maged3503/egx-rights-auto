import { previousBusinessDay } from "./business-days.mjs";

export function getDueDeadlineAlerts(rights, today, sent = {}) {
  if (!Array.isArray(rights)) throw new Error("Rights data must be an array.");
  const due = [];

  for (const right of rights) {
    for (const [field, label] of [
      ["tradingEnd", "نهاية تداول الحق"],
      ["subEnd", "نهاية الاكتتاب"],
    ]) {
      const deadline = right[field];
      if (!deadline || previousBusinessDay(deadline) !== today) continue;
      const key = `${right.id}:${field}:${deadline}`;
      if (sent[key]) continue;
      due.push({
        key,
        company: right.shortName || right.company || right.ticker || right.id,
        ticker: right.ticker || "",
        label,
        deadline,
      });
    }
  }

  return due;
}
