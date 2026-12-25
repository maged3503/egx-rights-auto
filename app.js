const feedUrl = "data/feed.json";
let refreshTimer;

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium" }).format(date);
}

function safeHttpUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

async function loadFeed() {
  const statusText = document.querySelector("#statusText");
  const rows = document.querySelector("#rightsRows");
  const notice = document.querySelector("#feedNotice");

  statusText.textContent = "جاري التحديث...";

  try {
    const response = await fetch(`${feedUrl}?v=${Date.now()}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const feed = await response.json();
    const rights = Array.isArray(feed.rights) ? feed.rights : [];

    if (!rights.length) {
      rows.innerHTML = '<tr><td colspan="7" class="empty">لا توجد بيانات حقوق اكتتاب نشطة</td></tr>';
      notice.classList.remove("hidden");
    } else {
      rows.innerHTML = rights.map((item) => {
        const sourceName = escapeHtml(item.source || "غير محدد");
        const safeSourceUrl = safeHttpUrl(item.source_url);
        const sourceLink = safeSourceUrl
          ? `<a href="${escapeHtml(safeSourceUrl)}" target="_blank" rel="noreferrer">${sourceName}</a>`
          : sourceName;

        return `<tr>
          <td><strong>${escapeHtml(item.symbol || "-")}</strong></td>
          <td>${escapeHtml(item.name || "-")}</td>
          <td>${item.rights_price == null ? "-" : escapeHtml(item.rights_price)}</td>
          <td>${escapeHtml(item.subscription_ratio || "-")}</td>
          <td>${formatDate(item.subscription_start)}</td>
          <td>${formatDate(item.subscription_end)}</td>
          <td>${sourceLink}</td>
        </tr>`;
      }).join("");
      notice.classList.add("hidden");
    }

    document.querySelector("#lastUpdated").textContent =
      feed.updated_at ? new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "medium" }).format(new Date(feed.updated_at)) : "-";
    statusText.textContent = "متصل وتحديث تلقائي";
  } catch (error) {
    rows.innerHTML = '<tr><td colspan="7" class="empty">تعذر تحميل بيانات حقوق الاكتتاب</td></tr>';
    statusText.textContent = "المصدر غير متاح";
  }

  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(loadFeed, 60_000);
}

function createTradingViewWidget(container, symbol) {
  const script = document.createElement("script");
  script.type = "text/javascript";
  script.async = true;
  script.src = "https://s3.tradingview.com/external-embedding/embed-widget-mini-symbol-overview.js";
  script.innerHTML = JSON.stringify({
    symbol,
    width: "100%",
    height: "220",
    locale: "ar",
    dateRange: "1D",
    colorTheme: "light",
    isTransparent: false,
    autosize: false,
    largeChartUrl: ""
  });
  container.appendChild(script);
}

document.querySelector("#refreshButton").addEventListener("click", loadFeed);

const marketContainers = document.querySelectorAll(".tradingview-widget-container");
createTradingViewWidget(marketContainers[0], "EGX:EGX30");
createTradingViewWidget(marketContainers[1], "EGX:EGX70");

loadFeed();
