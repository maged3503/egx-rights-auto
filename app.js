const feedUrl = "data/rights.json";
let allRights = [];
let selectedFilter = "all";

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function parseDate(value) {
  if (!value) return null;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value) {
  const date = parseDate(value);
  return date
    ? new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeZone: "Africa/Cairo" }).format(date)
    : "غير متاح";
}

function formatNumber(value, maximumFractionDigits = 2) {
  if (value == null || !Number.isFinite(Number(value))) return "غير متاح";
  return new Intl.NumberFormat("ar-EG", { maximumFractionDigits }).format(Number(value));
}

function currentIsoDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function previousBusinessDay(value) {
  const date = parseDate(value);
  if (!date) return null;
  do {
    date.setUTCDate(date.getUTCDate() - 1);
  } while (date.getUTCDay() === 5 || date.getUTCDay() === 6);
  return date.toISOString().slice(0, 10);
}

function getStatus(right, today) {
  if (right.tradingStart <= today && right.tradingEnd >= today) {
    return { label: "تداول الحق قائم", tone: "active", relevant: true };
  }
  if (right.subStart <= today && right.subEnd >= today) {
    return { label: "الاكتتاب قائم", tone: "active", relevant: true };
  }
  const endDate = [right.tradingEnd, right.subEnd].filter(Boolean).sort().at(-1);
  if (endDate && endDate < today) return { label: "انتهت المواعيد", tone: "closed", relevant: false };
  return { label: "موعد قادم", tone: "soon", relevant: true };
}

function rowHtml(right, today) {
  const status = getStatus(right, today);
  const ratio = right.ratioPercent ?? (right.ratioPerShare == null ? null : right.ratioPerShare * 100);
  const notes = Array.isArray(right.notes) ? right.notes : [];
  const lastClose = right.lastClose?.price == null
    ? "غير متاح"
    : `${formatNumber(right.lastClose.price, 4)}${right.lastClose.date ? `<small>${formatDate(right.lastClose.date)}</small>` : ""}`;
  const details = [
    right.highlight || right.priceBreakdown,
    right.rightsCount ? `عدد الحقوق: ${right.rightsCount}` : "",
    right.nominalValue ? `القيمة الاسمية: ${right.nominalValue}` : "",
    ...notes
  ].filter(Boolean);

  return `<tr>
    <td class="company-cell"><strong>${escapeHtml(right.shortName || right.company || "شركة غير معروفة")}</strong><small dir="ltr">${escapeHtml(right.ticker || "")}</small></td>
    <td>${lastClose}</td>
    <td>${right.subPrice == null ? "غير متاح" : formatNumber(right.subPrice, 4)}</td>
    <td>${ratio == null ? "غير متاح" : `${formatNumber(ratio, 2)}٪`}</td>
    <td>${formatDate(right.tradingStart)}</td>
    <td>${formatDate(right.tradingEnd)}</td>
    <td>${formatDate(right.subStart)}</td>
    <td>${formatDate(right.subEnd)}</td>
    <td><span class="status-badge ${status.tone}">${status.label}</span></td>
    <td>${details.length ? `<details class="row-details"><summary>عرض</summary><ul>${details.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul></details>` : "—"}</td>
  </tr>`;
}

function renderRights() {
  const today = currentIsoDate();
  const query = document.querySelector("#searchInput").value.trim().toLocaleLowerCase("ar");
  const filtered = allRights.filter((right) => {
    const status = getStatus(right, today);
    const matchesFilter = selectedFilter === "all" ||
      (selectedFilter === "active" && status.relevant) ||
      (selectedFilter === "closed" && !status.relevant);
    const searchText = `${right.company ?? ""} ${right.shortName ?? ""} ${right.companyEn ?? ""} ${right.ticker ?? ""}`.toLocaleLowerCase("ar");
    return matchesFilter && searchText.includes(query);
  }).sort((a, b) =>
    String(b.tradingStart ?? b.entitlementDate ?? "").localeCompare(
      String(a.tradingStart ?? a.entitlementDate ?? ""),
    ),
  );

  document.querySelector("#rightsTableBody").innerHTML = filtered.length
    ? filtered.map((right) => rowHtml(right, today)).join("")
    : '<tr><td colspan="10" class="empty">لا توجد حقوق تطابق البحث أو التصفية.</td></tr>';

  const select = document.querySelector("#calculatorRight");
  const selectedId = select.value;
  select.innerHTML = allRights.map((right) =>
    `<option value="${escapeHtml(right.id)}">${escapeHtml(right.shortName || right.company)} · ${escapeHtml(right.ticker || "")}</option>`
  ).join("");
  if (allRights.some((right) => right.id === selectedId)) select.value = selectedId;
  updateCalculator();
  checkBrowserAlerts();
}

function updateCalculator() {
  const right = allRights.find((item) => item.id === document.querySelector("#calculatorRight").value);
  const owned = Math.max(0, Number(document.querySelector("#ownedShares").value) || 0);
  if (!right || right.ratioPerShare == null) {
    document.querySelector("#entitledShares").textContent = "غير متاح";
    document.querySelector("#subscriptionCost").textContent = "راجع نشرة الاكتتاب";
    return;
  }
  const entitled = owned * Number(right.ratioPerShare);
  document.querySelector("#entitledShares").textContent = formatNumber(entitled, 3);
  document.querySelector("#subscriptionCost").textContent = right.subPrice == null
    ? "سعر الاكتتاب غير متاح"
    : `التكلفة التقريبية ${formatNumber(entitled * Number(right.subPrice), 2)} جنيه`;
}

async function loadRights() {
  const connection = document.querySelector("#connection");
  const connectionText = document.querySelector("#connectionText");
  connection.className = "connection";
  connectionText.textContent = "جاري تحديث البيانات";
  try {
    const response = await fetch(`${feedUrl}?v=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const feed = await response.json();
    if (!Array.isArray(feed.rights)) throw new Error("Invalid rights data.");
    allRights = feed.rights;
    renderRights();
    connection.classList.add("ready");
    connectionText.textContent = "البيانات متاحة للتحديث";
    const updated = feed.updated_at ? new Date(feed.updated_at) : null;
    document.querySelector("#lastUpdated").textContent =
      updated && !Number.isNaN(updated.getTime())
        ? new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(updated)
        : "وقت التحديث غير متاح";
  } catch (error) {
    connection.classList.add("error");
    connectionText.textContent = "تعذر تحميل البيانات";
    document.querySelector("#rightsTableBody").innerHTML =
      '<tr><td colspan="10" class="empty">تعذر تحميل بيانات الحقوق. أعد المحاولة بعد قليل.</td></tr>';
    console.error("Could not load EGX rights data:", error);
  }
}

function checkBrowserAlerts() {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const today = currentIsoDate();
  const alerted = JSON.parse(localStorage.getItem("egx-rights-alerts") || "{}");
  let changed = false;

  for (const right of allRights) {
    for (const [field, label] of [
      ["tradingEnd", "نهاية تداول الحق"],
      ["subEnd", "نهاية الاكتتاب"],
    ]) {
      const deadline = right[field];
      if (!deadline || previousBusinessDay(deadline) !== today) continue;
      const key = `${right.id}:${field}:${deadline}`;
      if (alerted[key]) continue;
      new Notification("EGX-RIGHTS — تنبيه موعد", {
        body: `${right.shortName || right.company}: ${label} بتاريخ ${formatDate(deadline)}.`,
        icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 36 32'%3E%3Crect x='8' y='2' width='26' height='28' rx='3' fill='%2314253d'/%3E%3Crect x='2' y='4' width='7' height='23' rx='2' fill='%23bc301e'/%3E%3C/svg%3E",
      });
      alerted[key] = new Date().toISOString();
      changed = true;
    }
  }

  if (changed) localStorage.setItem("egx-rights-alerts", JSON.stringify(alerted));
}

async function enableBrowserAlerts() {
  if (!("Notification" in window)) {
    document.querySelector("#notificationNote").textContent = "هذا المتصفح لا يدعم الإشعارات.";
    return;
  }
  const permission = await Notification.requestPermission();
  const note = document.querySelector("#notificationNote");
  if (permission === "granted") {
    note.textContent = "تم تفعيل تنبيهات المتصفح. يجب أن يكون الموقع مفتوحًا وقت موعد التنبيه.";
    checkBrowserAlerts();
  } else {
    note.textContent = "لم يتم السماح بالإشعارات. يمكنك تفعيلها من إعدادات المتصفح.";
  }
}

function exportCsv() {
  const today = currentIsoDate();
  const headers = ["الشركة", "الرمز", "آخر سعر للحق", "سعر الاكتتاب", "نسبة الاستحقاق", "بداية تداول الحق", "نهاية تداول الحق", "بداية الاكتتاب", "نهاية الاكتتاب", "الحالة"];
  const records = [...allRights].sort((a, b) =>
    String(b.tradingStart ?? b.entitlementDate ?? "").localeCompare(
      String(a.tradingStart ?? a.entitlementDate ?? ""),
    ),
  );
  const rows = records.map((right) => [
    right.shortName || right.company || "",
    right.ticker || "",
    right.lastClose?.price ?? "",
    right.subPrice ?? "",
    right.ratioPercent ?? (right.ratioPerShare == null ? "" : right.ratioPerShare * 100),
    right.tradingStart || "",
    right.tradingEnd || "",
    right.subStart || "",
    right.subEnd || "",
    getStatus(right, today).label,
  ]);
  const csv = [headers, ...rows]
    .map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))
    .join("\r\n");
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `EGX-RIGHTS-${today}.csv`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

document.querySelector("#searchInput").addEventListener("input", renderRights);
document.querySelectorAll(".filter").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelector(".filter.active")?.classList.remove("active");
    button.classList.add("active");
    selectedFilter = button.dataset.filter;
    renderRights();
  });
});
document.querySelector("#refreshButton").addEventListener("click", loadRights);
document.querySelector("#notificationButton").addEventListener("click", enableBrowserAlerts);
document.querySelector("#exportButton").addEventListener("click", exportCsv);
document.querySelector("#calculatorRight").addEventListener("change", updateCalculator);
document.querySelector("#ownedShares").addEventListener("input", updateCalculator);

loadRights();
window.setInterval(loadRights, 60_000);
