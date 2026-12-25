import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { getDueDeadlineAlerts } from "./alert-logic.mjs";
import { cairoDate } from "./business-days.mjs";

const root = new URL("../", import.meta.url);
const rightsFile = new URL("data/rights.json", root);
const recipients = (process.env.ALERT_EMAILS ?? "")
  .split(",")
  .map((email) => email.trim())
  .filter(Boolean);
const apiKey = process.env.RESEND_API_KEY;
const from = process.env.RESEND_FROM || "onboarding@resend.dev";

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

const feed = JSON.parse(await readFile(rightsFile, "utf8"));
if (!Array.isArray(feed.rights)) throw new Error("data/rights.json must contain a rights array.");

const today = cairoDate();
const events = getDueDeadlineAlerts(feed.rights, today);

if (events.length === 0) {
  console.log(`No rights deadlines require an alert on ${today}.`);
  process.exit(0);
}

if (recipients.length === 0) throw new Error("ALERT_EMAILS is required when rights deadline alerts are due.");
if (!apiKey) throw new Error("RESEND_API_KEY is required when rights deadline alerts are due.");
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(from)) throw new Error("RESEND_FROM must be a valid sender email.");
if (recipients.some((email) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))) {
  throw new Error("ALERT_EMAILS must contain valid comma-separated email addresses.");
}

for (const event of events) {
  const subject = `EGX-RIGHTS: ${event.label} — ${event.company}`;
  const text = [
    `تنبيه من EGX-RIGHTS: ${event.label} لحق ${event.company} (${event.ticker}).`,
    `تاريخ الانتهاء: ${event.deadline}.`,
    "هذا التنبيه مُرسل في يوم العمل السابق للموعد النهائي.",
    "تحقق من إعلان الشركة والجدول المحدث على الموقع قبل اتخاذ أي قرار.",
  ].join("\n");
  const html = `<div dir="rtl" lang="ar" style="font-family:Arial,sans-serif">
    <h2>تنبيه موعد حق اكتتاب — EGX-RIGHTS</h2>
    <p><strong>${escapeHtml(event.company)} (${escapeHtml(event.ticker)})</strong></p>
    <p>${escapeHtml(event.label)}: <strong>${escapeHtml(event.deadline)}</strong></p>
    <p>هذا التنبيه مُرسل في يوم العمل السابق للموعد النهائي.</p>
    <p>تحقق من إعلان الشركة والجدول المحدث على الموقع قبل اتخاذ أي قرار.</p>
  </div>`;
  const idempotencyKey = createHash("sha256").update(event.key).digest("hex");

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `egx-rights-${idempotencyKey}`,
    },
    body: JSON.stringify({ from, to: recipients, subject, text, html }),
    signal: AbortSignal.timeout(30_000),
  });
  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(`Resend email request failed with HTTP ${response.status}: ${responseText.slice(0, 500)}`);
  }
  try {
    JSON.parse(responseText);
  } catch {
    throw new Error("Resend returned a successful status with an invalid JSON response.");
  }
}

console.log(`Sent ${events.length} rights deadline alert(s) to ${recipients.length} recipient(s).`);
