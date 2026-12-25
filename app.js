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

function cardHtml(right, today) {
  const status = getStatus(right, today);
  const ratio = right.ratioPercent ?? (right.ratioPerShare == null ? null : right.ratioPerShare * 100);
  const capitalIncrease = right.capital?.increase ?? "غير متاح";
  const lastClose = right.lastClose?.price == null
    ? ""
    : `<p class="last-price">آخر إغلاق مسجل: ${formatNumber(right.lastClose.price)} جنيه${right.lastClose.date ? ` · ${formatDate(right.lastClose.date)}` : ""}</p>`;
  const notes = Array.isArray(right.notes) ? right.notes : [];

  return `<article class="right-card">
    <div class="right-card-head">
      <div class="company">
        <span class="monogram">${escapeHtml(right.monogram || right.company?.[0] || "ح")}</span>
        <div>
          <h2>${escapeHtml(right.shortName || right.company || "شركة غير معروفة")}</h2>
          <span class="ticker">${escapeHtml(right.ticker || "")}</span>
        </div>
      </div>
      <span class="status-badge ${status.tone}">${status.label}</span>
    </div>
    <p class="right-name">${escapeHtml(right.rightName || "حق اكتتاب")}</p>
    <div class="metrics">
      <div class="metric"><span>سعر الاكتتاب</span><strong>${right.subPrice == null ? "غير متاح" : `${formatNumber(right.subPrice, 4)} جنيه`}</strong></div>
      <div class="metric"><span>نسبة الاستحقاق</span><strong>${ratio == null ? "غير متاح" : `${formatNumber(ratio, 2)}٪`}</strong></div>
      <div class="metric"><span>قيمة الزيادة</span><strong>${escapeHtml(capitalIncrease)}</strong></div>
    </div>
    <div class="date-strip">
      <div class="date-item"><span>فترة تداول الحق</span><strong>${formatDate(right.tradingStart)} — ${formatDate(right.tradingEnd)}</strong></div>
      <div class="date-item"><span>فترة الاكتتاب</span><strong>${formatDate(right.subStart)} — ${formatDate(right.subEnd)}</strong></div>
    </div>
    <details>
      <summary>تفاصيل الحق</summary>
      <div class="details-body">
        <p>${escapeHtml(right.highlight || right.priceBreakdown || "راجع نشرة الاكتتاب لمعرفة التفاصيل.")}</p>
        ${right.rightsCount ? `<p><strong>عدد الحقوق:</strong> ${escapeHtml(right.rightsCount)}</p>` : ""}
        ${right.nominalValue ? `<p><strong>القيمة الاسمية:</strong> ${escapeHtml(right.nominalValue)}</p>` : ""}
        ${right.ratioNote ? `<p><strong>النسبة:</strong> ${escapeHtml(right.ratioNote)}</p>` : ""}
        ${lastClose}
        ${notes.length ? `<ul>${notes.map((note) => `<li>${escapeHtml(note)}</li>`).join("")}</ul>` : ""}
      </div>
    </details>
  </article>`;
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
  });

  document.querySelector("#totalRights").textContent = formatNumber(allRights.length, 0);
  document.querySelector("#openRights").textContent =
    formatNumber(allRights.filter((right) => getStatus(right, today).relevant).length, 0);
  document.querySelector("#rightsGrid").innerHTML = filtered.length
    ? filtered.map((right) => cardHtml(right, today)).join("")
    : '<div class="empty">لا توجد حقوق تطابق البحث أو التصفية.</div>';

  const select = document.querySelector("#calculatorRight");
  const selectedId = select.value;
  select.innerHTML = allRights.map((right) =>
    `<option value="${escapeHtml(right.id)}">${escapeHtml(right.shortName || right.company)} · ${escapeHtml(right.ticker || "")}</option>`
  ).join("");
  if (allRights.some((right) => right.id === selectedId)) select.value = selectedId;
  updateCalculator();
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
    document.querySelector("#rightsGrid").innerHTML =
      '<div class="empty">تعذر تحميل بيانات الحقوق. أعد المحاولة بعد قليل.</div>';
    console.error("Could not load EGX rights data:", error);
  }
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
document.querySelector("#calculatorRight").addEventListener("change", updateCalculator);
document.querySelector("#ownedShares").addEventListener("input", updateCalculator);

loadRights();
window.setInterval(loadRights, 60_000);
