const state = {
  currency: "SAR",
  currencySelected: false,
  scans: [],
  scanMode: "single", // "single" = one watch, "tray" = tray list (step 6)
};

const VALID_VERDICTS = new Set(["BUY", "CHECK_FIRST", "PASS", "RETAKE"]);

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeVerdict(value) {
  return VALID_VERDICTS.has(value) ? value : "PASS";
}

function safeHttpUrl(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : "";
}

function safeImageDataUrl(raw) {
  if (typeof raw !== "string") return "";
  return /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(raw) ? raw : "";
}

const scanForm = document.getElementById("scanForm");
const dialInput = document.getElementById("dialInput");
const casebackInput = document.getElementById("casebackInput");
const dialPreview = document.getElementById("dialPreview");
const casebackPreview = document.getElementById("casebackPreview");
const dialPlaceholder = document.getElementById("dialPlaceholder");
const casebackPlaceholder = document.getElementById("casebackPlaceholder");
const askingPriceInput = document.getElementById("askingPrice");
const currencyPrefix = document.getElementById("currencyPrefix");
const scanBtn = document.getElementById("scanBtn");
const scanSpinner = document.getElementById("scanSpinner");
const scanBtnText = document.getElementById("scanBtnText");
const formError = document.getElementById("formError");
const modePill = document.getElementById("modePill");
const offlineBanner = document.getElementById("offlineBanner");
const offlineBannerText = document.getElementById("offlineBannerText");
const flushQueueBtn = document.getElementById("flushQueueBtn");
const formNotice = document.getElementById("formNotice");
const passcodeBar = document.getElementById("passcodeBar");
const passcodeInput = document.getElementById("passcodeInput");
const passcodeSaveBtn = document.getElementById("passcodeSaveBtn");
const trayCard = document.getElementById("trayCard");
const traySummary = document.getElementById("traySummary");
const trayList = document.getElementById("trayList");

// Track A: tray photo with tappable watch boxes.
const trayPhotoCard = document.getElementById("trayPhotoCard");
const trayPhotoTitle = document.getElementById("trayPhotoTitle");
const trayPhotoCount = document.getElementById("trayPhotoCount");
const trayPhotoCloseBtn = document.getElementById("trayPhotoCloseBtn");
const trayPhotoImg = document.getElementById("trayPhotoImg");
const trayPhotoPins = document.getElementById("trayPhotoPins");
const trayPhotoError = document.getElementById("trayPhotoError");

const resultCard = document.getElementById("resultCard");
const resultMockPill = document.getElementById("resultMockPill");
const confidencePill = document.getElementById("confidencePill");
const watchTitle = document.getElementById("watchTitle");
const watchEra = document.getElementById("watchEra");
const movementHint = document.getElementById("movementHint");
const verdictBadge = document.getElementById("verdictBadge");
const workingRangeText = document.getElementById("workingRangeText");
const partsRangeText = document.getElementById("partsRangeText");
const workingBar = document.getElementById("workingBar");
const partsBar = document.getElementById("partsBar");
const compsSource = document.getElementById("compsSource");
const ebayLink = document.getElementById("ebayLink");
const netProfitWorking = document.getElementById("netProfitWorking");
const netProfitParts = document.getElementById("netProfitParts");
const walkAwayPrice = document.getElementById("walkAwayPrice");
const walkAwaySub = document.getElementById("walkAwaySub");
const breakdownStrip = document.getElementById("breakdownStrip");
const uncertaintyNote = document.getElementById("uncertaintyNote");
const redFlagsList = document.getElementById("redFlagsList");
const checklistList = document.getElementById("checklistList");
const checklistProgress = document.getElementById("checklistProgress");
const compsBlock = document.getElementById("compsBlock");
const compsList = document.getElementById("compsList");
const dealHeadline = document.getElementById("dealHeadline");
const dealAsk = document.getElementById("dealAsk");
const dealResale = document.getElementById("dealResale");

const historyDrawer = document.getElementById("historyDrawer");
const drawerBackdrop = document.getElementById("drawerBackdrop");
const openHistoryBtn = document.getElementById("openHistoryBtn");
const closeHistoryBtn = document.getElementById("closeHistoryBtn");
const historyList = document.getElementById("historyList");
const historyCount = document.getElementById("historyCount");
const exportHistoryBtn = document.getElementById("exportHistoryBtn");
const tripSummary = document.getElementById("tripSummary");

const visibleCondition = document.getElementById("visibleCondition");
const authenticityNotice = document.getElementById("authenticityNotice");
const historyNotice = document.getElementById("historyNotice");
const clearCaseback = document.getElementById("clearCaseback");
const shell = document.querySelector(".app-shell");
const symbols = { USD: "$", INR: "₹", SAR: "SAR" };

function formatMoney(value, currency) {
  if (!Number.isFinite(value)) return "—";
  const code = Object.hasOwn(symbols, currency) ? currency : "SAR";
  return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", {
    style: "currency", currency: code,
    minimumFractionDigits: code === "INR" ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function pricingLabel(scan) {
  if (scan.is_mock || scan.pricing_basis === "demo") return "Demo";
  if (scan.verdict === "RETAKE") return "No estimate";
  if (scan.pricing_basis === "saved_sales" || (scan.comps?.length && !scan.is_mock)) return "Saved sales";
  return "AI estimate";
}

function verdictText(scan) {
  if (scan.asking_price == null && scan.verdict !== "RETAKE") return "NO PRICE";
  return safeVerdict(scan.verdict).replace("_", " ");
}

function profitStyle(amount) {
  return !Number.isFinite(amount) ? "profit-neutral" : amount >= 0 ? "profit-positive" : "profit-negative";
}

function showCard() {
  resultCard.focus({ preventScroll: true });
  resultCard.scrollIntoView({ block: "start" });
}

function wirePreview(inputEl, imgEl, placeholderEl) {
  inputEl.addEventListener("change", () => {
    const file = inputEl.files && inputEl.files[0];
    if (inputEl === casebackInput) clearCaseback.classList.toggle("hidden", !file);
    if (!file) {
      imgEl.removeAttribute("src");
      imgEl.classList.add("hidden");
      placeholderEl.classList.remove("hidden");
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      imgEl.src = e.target.result;
      imgEl.classList.remove("hidden");
      placeholderEl.classList.add("hidden");
    };
    reader.readAsDataURL(file);
  });
}

function setCurrency(nextCurrency) {
  if (!Object.hasOwn(symbols, nextCurrency)) return;
  state.currency = nextCurrency;
  currencyPrefix.textContent = symbols[nextCurrency];
  document.querySelectorAll(".seg-btn[data-currency]").forEach((btn) => {
    const selected = btn.dataset.currency === nextCurrency;
    btn.classList.toggle("active", selected);
    btn.setAttribute("aria-pressed", String(selected));
  });
}

document.querySelectorAll(".seg-btn[data-currency]").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.currencySelected = true;
    setCurrency(btn.dataset.currency);
  });
});

function scanButtonLabel() {
  return state.scanMode === "tray" ? "Analyze tray" : "Analyze watch";
}

function chooseMode(mode) {
  state.scanMode = mode === "tray" ? "tray" : "single";
  const tray = state.scanMode === "tray";
  document.querySelectorAll(".mode-btn").forEach((button) => {
    const selected = button.dataset.mode === state.scanMode;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  document.getElementById("dialLabel").textContent = tray ? "Whole tray" : "Watch dial";
  document.getElementById("casebackDropzone").classList.toggle("hidden", tray);
  clearCaseback.classList.toggle("hidden", tray || !casebackInput.files.length);
  document.querySelector(".upload-row").classList.toggle("tray", tray);
  document.getElementById("askLabel").textContent = tray ? "Total lot price (optional)" : "Asking price (optional)";
  scanBtnText.textContent = scanButtonLabel();
}

document.querySelectorAll(".mode-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (state.scanMode === btn.dataset.mode) return;
    askingPriceInput.value = "";
    chooseMode(btn.dataset.mode);
    trayCard.classList.add("hidden");
    closeTrayPhoto();
  });
});

clearCaseback.addEventListener("click", () => {
  casebackInput.value = "";
  casebackInput.dispatchEvent(new Event("change"));
});

const copySummary = document.getElementById("copySummary");
const copyStatus = document.getElementById("copyStatus");
const reportWrongResult = document.getElementById("reportWrongResult");
let copyTimer;
let copyRequest = 0;

document.getElementById("copySummaryBtn").addEventListener("click", async () => {
  const request = ++copyRequest;
  clearTimeout(copyTimer);
  copyStatus.textContent = "";

  // Use the displayed values, including the currency and any missing walk-away price.
  const summary = [
    watchTitle.textContent,
    resultMockPill.textContent,
    compsSource.textContent,
    "Authenticity and running condition are unverified.",
    `Ask: ${dealAsk.textContent}`,
    `Resale (working): ${workingRangeText.textContent}`,
    `Est. net profit (working): ${netProfitWorking.textContent}`,
    `Walk-away price: ${walkAwayPrice.textContent}`,
    `Verdict: ${verdictBadge.textContent}`,
  ].join("\n");

  let message;
  try {
    await navigator.clipboard.writeText(summary);
    message = "Copied";
  } catch {
    message = "Could not copy. Check clipboard access.";
  }
  if (request !== copyRequest) return;
  copyStatus.textContent = message;
  copyTimer = setTimeout(() => { copyStatus.textContent = ""; }, 3000);
});

function renderResult(scan) {
  resultCard.classList.remove("hidden");
  resultCard.dataset.scanId = scan.scan_id || "";
  reportWrongResult.classList.toggle("hidden", Boolean(scan.photo_retake));
  if (!scan.photo_retake) {
    const watch = [scan.brand, scan.model].filter(Boolean).join(" ");
    const mode = scan.is_mock ? "mock" : "vision_api";
    const report = new URL("https://github.com/Abhaii11/watch-scanner-mvp/issues/new");
    report.searchParams.set("template", "bug_report.yml");
    report.searchParams.set("title", "[Bug]: Wrong scan result" + (watch ? ` for ${watch}` : ""));
    // The bug form calls its description field "summary". Share only these four details.
    report.searchParams.set("summary", [
      `Scan mode: ${mode}`,
      `Watch: ${watch}`,
      `Verdict: ${scan.verdict}`,
      `Currency: ${scan.currency}`,
    ].join("\n"));
    reportWrongResult.href = report.href;
  }
  // Keep the last shown result so it still opens without a network call.
  // A local photo-check retake is not a scan result, so do not cache it.
  if (!scan.photo_retake && !scan.scan_id?.startsWith("tray-")) writeStore(LAST_SCAN_KEY, scan);
  if (scan.photo_retake) {
    resultMockPill.classList.add("hidden");
  } else if (scan.is_mock) {
    resultMockPill.textContent = "Demo · sample result";
    resultMockPill.className = "pill pill-mock";
    resultMockPill.classList.remove("hidden");
  } else {
    const modelLabel = scan.model_used ? ` • ${scan.model_used}` : "";
    resultMockPill.textContent = `${pricingLabel(scan)}${modelLabel}`;
    resultMockPill.className = "pill pill-live";
    resultMockPill.classList.remove("hidden");
  }
  confidencePill.textContent = `${scan.confidence.toUpperCase()} ID CONFIDENCE`;
  confidencePill.classList.toggle("hidden", Boolean(scan.photo_retake));
  visibleCondition.classList.toggle("hidden", !scan.visible_condition);
  visibleCondition.textContent = scan.visible_condition || "";
  authenticityNotice.classList.toggle("hidden", Boolean(scan.photo_retake));

  watchTitle.textContent = `${scan.brand} — ${scan.model}`;
  watchEra.textContent = scan.era;
  if (scan.movement_hint) {
    movementHint.textContent = `Movement hint: ${scan.movement_hint}`;
    movementHint.classList.remove("hidden");
  } else {
    movementHint.classList.add("hidden");
  }

  verdictBadge.textContent = verdictText(scan);
  verdictBadge.className = `verdict-badge verdict-${scan.verdict}`;

  workingRangeText.textContent = `${formatMoney(scan.resale_working_min, scan.currency)} – ${formatMoney(scan.resale_working_max, scan.currency)}`;
  partsRangeText.textContent = `${formatMoney(scan.resale_parts_min, scan.currency)} – ${formatMoney(scan.resale_parts_max, scan.currency)}`;

  const maxRange = Math.max(scan.resale_working_max, 1);
  workingBar.style.width = `${Math.min(100, (scan.resale_working_max / maxRange) * 100)}%`;
  partsBar.style.width = `${Math.min(100, (scan.resale_parts_max / maxRange) * 100)}%`;
  if (!scan.resale_parts_max) partsRangeText.textContent = "Unavailable";

  const basis = scan.is_mock
    ? "Demo prices are illustrative. They do not value the uploaded watch."
    : pricingLabel(scan) === "Saved sales"
      ? scan.comps_source + " Parts values are AI estimates."
      : scan.verdict === "RETAKE" ? "" : "AI price estimate. No matching completed sales were used.";
  const exchange = scan.currency !== "USD" && scan.usd_to_currency && scan.verdict !== "RETAKE"
    ? ` Conversion uses ${scan.usd_to_currency} ${scan.currency} per USD.` : "";
  compsSource.textContent = basis + exchange;
  const hasValidQuery =
    scan.is_single_watch !== false &&
    Boolean(scan.ebay_query && scan.ebay_query.trim()) &&
    scan.resale_working_max > 0;
  if (hasValidQuery) {
    const ebayUrl = `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(scan.ebay_query)}&LH_Sold=1&LH_Complete=1`;
    ebayLink.href = ebayUrl;
    ebayLink.classList.remove("hidden");
  } else {
    ebayLink.removeAttribute("href");
    ebayLink.classList.add("hidden");
  }

  const isRetake = scan.verdict === "RETAKE";
  // Ignore pending clipboard feedback from the previous scan.
  copyRequest++;
  clearTimeout(copyTimer);
  copyStatus.textContent = "";
  copySummary.classList.toggle("hidden", isRetake);
  if (isRetake) {
    // Step 9: a clear title instead of "Unknown — Unknown". The AI note still shows below.
    // A local photo-check retake says why the photo was not sent.
    const naText = "Unavailable";
    watchTitle.textContent = scan.photo_retake
      ? "Please retake the photo"
      : "A clearer view is needed";
    watchEra.textContent = scan.photo_retake
      ? "This photo was not clear enough, so no scan was sent."
      : "Try a closer photo of one watch, with all markings in focus.";
    movementHint.classList.add("hidden");
    // A RETAKE has no resale estimate (ranges are 0), so do not show "₹0 – ₹0".
    workingRangeText.textContent = naText;
    partsRangeText.textContent = naText;
    workingBar.style.width = "0%";
    partsBar.style.width = "0%";
    netProfitWorking.textContent = naText;
    netProfitWorking.className = "profit-value profit-neutral";
    netProfitParts.textContent = naText;
    netProfitParts.className = "profit-value profit-neutral";
    walkAwayPrice.textContent = naText;
    walkAwayPrice.className = "profit-value profit-neutral";
    walkAwaySub.textContent = "Highest offer that keeps the target margin";
    breakdownStrip.classList.add("hidden");
    dealHeadline.classList.add("hidden");
  } else {
    // An omitted price still allows a model match and resale estimate.
    dealAsk.textContent = scan.asking_price == null ? "Not entered" : formatMoney(scan.asking_price, scan.currency);
    dealResale.textContent = `${formatMoney(scan.resale_working_min, scan.currency)} – ${formatMoney(scan.resale_working_max, scan.currency)}`;
    dealHeadline.classList.remove("hidden");

    const marginPct = typeof scan.target_margin_pct === "number" ? scan.target_margin_pct : 30;
    if (typeof scan.walk_away_price === "number") {
      walkAwayPrice.textContent = formatMoney(scan.walk_away_price, scan.currency);
      walkAwayPrice.className = "profit-value";
    } else {
      // Older saved scans have no walk-away price yet.
      walkAwayPrice.textContent = "—";
      walkAwayPrice.className = "profit-value profit-neutral";
    }
    walkAwaySub.textContent = `Highest offer that keeps a ${marginPct}% target margin (from low working resale)`;

    netProfitWorking.textContent = formatMoney(scan.estimated_net_profit_working, scan.currency);
    netProfitWorking.className = `profit-value ${profitStyle(scan.estimated_net_profit_working)}`;

    netProfitParts.textContent = formatMoney(scan.estimated_net_profit_parts, scan.currency);
    netProfitParts.className = `profit-value ${profitStyle(scan.estimated_net_profit_parts)}`;

    netProfitWorking.nextElementSibling.textContent = scan.asking_price == null
      ? "Enter a price when scanning to estimate profit." : "Low working estimate less ask, fees and repair buffer";
    netProfitParts.nextElementSibling.textContent = scan.asking_price == null
      ? "No purchase price entered" : scan.estimated_net_profit_parts == null ? "No parts estimate available" : "Low parts estimate less ask and fees";
    const fixedLabel =
      scan.fixed_order_fee_usd && scan.fixed_order_fee_usd > 0
        ? ` + ${formatMoney(scan.fixed_order_fee_usd, "USD")} USD`
        : "";
    breakdownStrip.textContent =
      `Ask: ${formatMoney(scan.asking_price, scan.currency)} • ` +
      `Working fee (${scan.marketplace_fee_pct}%${fixedLabel}): ${formatMoney(scan.marketplace_fee_amount, scan.currency)} • ` +
      `Parts fee: ${formatMoney(scan.marketplace_fee_parts_amount ?? 0, scan.currency)} • ` +
      `Repair buffer: ${formatMoney(scan.repair_buffer, scan.currency)} • ` +
      `Target margin: ${marginPct}%`;
    breakdownStrip.classList.remove("hidden");
  }

  if (scan.uncertainty_note) {
    uncertaintyNote.textContent = `Note: ${scan.uncertainty_note}`;
    uncertaintyNote.classList.remove("hidden");
  } else {
    uncertaintyNote.classList.add("hidden");
  }

  // Sample rows and saved sales use visibly different headings.
  const comps = Array.isArray(scan.comps) ? scan.comps : [];
  if (!isRetake && comps.length) {
    document.getElementById("salesTitle").textContent = scan.is_mock ? "Illustrative sales · Demo" : "Saved sales";
    compsList.innerHTML = "";
    comps.forEach((comp) => {
      const li = document.createElement("li");
      const url = safeHttpUrl(comp.url);
      const titleEl = document.createElement(url ? "a" : "span");
      titleEl.textContent = comp.title;
      if (url) {
        titleEl.href = url;
        titleEl.target = "_blank";
        titleEl.rel = "noopener noreferrer";
      }
      const meta = document.createElement("span");
      meta.className = "comp-meta";
      meta.textContent = `$${Number(comp.price_usd).toFixed(2)} USD • sold ${comp.sold_date} • ${comp.source}`;
      li.appendChild(titleEl);
      li.appendChild(meta);
      compsList.appendChild(li);
    });
    compsBlock.classList.remove("hidden");
  } else {
    compsBlock.classList.add("hidden");
  }

  redFlagsList.innerHTML = "";
  scan.red_flags.forEach((flag) => {
    const li = document.createElement("li");
    li.textContent = flag;
    redFlagsList.appendChild(li);
  });

  checklistList.innerHTML = "";
  const totalChecks = scan.inspection_checklist.length;
  const updateProgress = () => {
    const checked = checklistList.querySelectorAll("input:checked").length;
    checklistProgress.textContent = `${checked}/${totalChecks} checked`;
  };
  scan.inspection_checklist.forEach((item) => {
    const li = document.createElement("li");
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.addEventListener("change", updateProgress);
    const span = document.createElement("span");
    span.textContent = item;
    label.appendChild(checkbox);
    label.appendChild(span);
    li.appendChild(label);
    checklistList.appendChild(li);
  });
  updateProgress();

  // A local photo-check retake has no watch details, so hide those two blocks.
  const hideDetails = Boolean(scan.photo_retake);
  redFlagsList.closest(".section-block").classList.toggle("hidden", hideDetails);
  checklistList.closest(".section-block").classList.toggle("hidden", hideDetails);
}

// Step 7: compare one sold price with the AI working range.
function dealCompare(scan) {
  if (typeof scan.sold_price !== "number" || scan.verdict === "RETAKE" || scan.resale_working_max <= 0) {
    return "";
  }
  if (scan.sold_price < scan.resale_working_min) return "Sold below the estimate";
  if (scan.sold_price > scan.resale_working_max) return "Sold above the estimate";
  return "Sold inside the estimate";
}

// Step 7: small trip summary from the saved deal prices.
function renderTripSummary() {
  const dealt = state.scans.filter(
    (s) => typeof s.bought_price === "number" || typeof s.sold_price === "number"
  );
  if (!dealt.length) {
    tripSummary.classList.add("hidden");
    return;
  }
  tripSummary.replaceChildren();
  for (const currency of new Set(dealt.map((scan) => scan.currency))) {
    const line = document.createElement("div");
    line.textContent = summarizeDeals(dealt, currency);
    tripSummary.appendChild(line);
  }
  tripSummary.classList.remove("hidden");
}

function summarizeDeals(dealt, currency) {
  let boughtN = 0, boughtTotal = 0, soldN = 0, soldTotal = 0, profit = 0;
  let inner = 0, inside = 0, below = 0, above = 0, matched = 0;
  dealt.filter((s) => s.currency === currency).forEach((s) => {
    if (typeof s.bought_price === "number") {
      boughtN += 1;
      boughtTotal += s.bought_price;
    }
    if (typeof s.sold_price === "number") {
      soldN += 1;
      soldTotal += s.sold_price;
      if (typeof s.bought_price === "number") { profit += s.sold_price - s.bought_price; matched += 1; }
      if (s.verdict !== "RETAKE" && s.resale_working_max > 0) {
        inner += 1;
        if (s.sold_price < s.resale_working_min) below += 1;
        else if (s.sold_price > s.resale_working_max) above += 1;
        else inside += 1;
      }
    }
  });
  let text =
    `${boughtN} bought (${formatMoney(boughtTotal, currency)}) • ` +
    `${soldN} sold (${formatMoney(soldTotal, currency)})`;
  if (matched) text += ` • Gross difference before costs (${matched}) ${formatMoney(profit, currency)}`;
  if (inner) text += ` • vs estimate: ${inside} inside, ${below} below, ${above} above`;
  return text;
}

function csvCell(value) {
  let text = String(value ?? "");
  // Keep watch names read as text in spreadsheets, even if they look like formulas.
  if (typeof value === "string" && /^[\s]*[=+@-]/.test(value)) text = "'" + text;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function exportHistory() {
  if (!state.scans.length) return;
  const rows = [["date", "watch", "verdict", "currency", "asking price", "bought price", "sold price", "pricing basis", "visible condition"]];
  for (const scan of state.scans) {
    const watch = [scan.brand, scan.model].filter(Boolean).join(" ");
    rows.push([scan.created_at, watch, scan.verdict, scan.currency,
      scan.asking_price, scan.bought_price, scan.sold_price, pricingLabel(scan), scan.visible_condition]);
  }
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const download = document.createElement("a");
  download.href = url;
  download.download = "luqta-history.csv";
  document.body.appendChild(download);
  download.click();
  download.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderHistory() {
  historyCount.textContent = String(state.scans.length);
  exportHistoryBtn.hidden = state.scans.length === 0;
  renderTripSummary();
  if (!state.scans.length) {
    historyList.innerHTML = '<p class="empty-history">No scans saved yet.</p>';
    return;
  }
  historyList.innerHTML = "";
  state.scans.forEach((scan) => {
    const card = document.createElement("div");
    card.className = "history-item";
    const safeThumb = safeImageDataUrl(scan.thumbnail);
    const thumb = safeThumb
      ? `<img class="history-thumb" src="${escapeHtml(safeThumb)}" alt="Watch photo" />`
      : "";
    const verdict = safeVerdict(scan.verdict);
    const safeScanId = escapeHtml(scan.scan_id);
    const boughtVal = typeof scan.bought_price === "number" ? scan.bought_price : "";
    const soldVal = typeof scan.sold_price === "number" ? scan.sold_price : "";
    card.innerHTML = `
      ${thumb}
      <small class="source-label">${escapeHtml(pricingLabel(scan))} · ${escapeHtml(scan.currency)} · ${escapeHtml(new Date(scan.created_at).toLocaleString())}</small>
      <div class="history-item-top">
        <strong>${escapeHtml(scan.brand)}</strong>
        <span class="verdict-badge verdict-${verdict}" style="padding:3px 8px;font-size:0.72rem;">${escapeHtml(verdictText(scan))}</span>
      </div>
      <div style="font-size:0.82rem;color:var(--muted);">${escapeHtml(scan.model)} • Ask ${escapeHtml(formatMoney(scan.asking_price, scan.currency))}</div>
      <small class="history-observation">${escapeHtml(scan.visible_condition || "")}</small>
      <div class="history-deal">
        <input type="number" min="0" step="any" inputmode="decimal" data-bought placeholder="Bought" value="${escapeHtml(boughtVal)}" aria-label="Bought price" />
        <input type="number" min="0" step="any" inputmode="decimal" data-sold placeholder="Sold" value="${escapeHtml(soldVal)}" aria-label="Sold price" />
        <button type="button" class="btn-link" data-save>Save</button>
      </div>
      <div class="deal-compare">${escapeHtml(dealCompare(scan))}</div>
      <div class="history-item-actions">
        <button type="button" class="btn-link" data-load="${safeScanId}">View card</button>
        <button type="button" class="btn-delete" data-delete="${safeScanId}">Delete</button>
      </div>
    `;
    card.querySelector("[data-load]").addEventListener("click", () => {
      closeDrawer();
      openSavedScan(scan);
    });
    card.querySelector("[data-save]").addEventListener("click", async () => {
      const boughtRaw = card.querySelector("[data-bought]").value.trim();
      const soldRaw = card.querySelector("[data-sold]").value.trim();
      const body = {
        bought_price: boughtRaw === "" ? null : Number(boughtRaw),
        sold_price: soldRaw === "" ? null : Number(soldRaw),
      };
      try {
        const res = await apiFetch(`/api/scans/${scan.scan_id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          setHistoryNotice("Check both prices and try again.");
          return;
        }
      } catch {
        setHistoryNotice("You are offline. Prices were not saved.");
        return;
      }
      setHistoryNotice("Prices saved.");
      await loadHistory();
    });
    card.querySelector("[data-delete]").addEventListener("click", async () => {
      try {
        const res = await apiFetch(`/api/scans/${scan.scan_id}`, { method: "DELETE" });
        if (!res.ok && res.status !== 404) return;
      } catch {
        setHistoryNotice("You are offline. The saved scan is still in your history.");
        return;
      }
      if (resultCard.dataset.scanId === scan.scan_id) {
        resultCard.classList.add("hidden");
        resultCard.dataset.scanId = "";
        writeStore(LAST_SCAN_KEY, null);
      }
      if (location.hash === "#scan=" + encodeURIComponent(scan.scan_id)) {
        history.replaceState(null, "", "#history");
      }
      await loadHistory();
    });
    historyList.appendChild(card);
  });
}

async function loadHistory() {
  try {
    const res = await apiFetch("/api/scans", { cache: "no-store" });
    if (res.ok) {
      state.scans = await res.json();
      // Save a copy so the History drawer opens without a network call.
      writeStore(HISTORY_KEY, state.scans);
      renderHistory();
    }
  } catch {
    // Offline: keep showing the cached history.
  }
}

function applyHealth(data) {
  const demo = data.scan_mode === "mock";
  const ready = data.scan_mode === "vision_api" && data.gemini_configured !== false;
  modePill.textContent = demo ? "Demo" : ready ? "Gemini" : "Setup";
  modePill.className = ready ? "pill pill-live" : "pill pill-mock";
  document.getElementById("modeDescription").textContent = demo
    ? "Demo uses sample results for every photo."
    : ready ? "Selected photos are sent to Gemini for analysis."
    : "Set up Gemini on the server to analyze photos.";
  if (!state.currencySelected) setCurrency(data.default_currency);
  if (data.passcode_required && !getPasscode()) showPasscodeBar(true);
}

async function loadHealth() {
  try {
    const res = await apiFetch("/api/health");
    if (!res.ok) return;
    const data = await res.json();
    writeStore(HEALTH_KEY, data);
    applyHealth(data);
  } catch {
    // Offline: use the last known server details, if saved.
    const cached = readStore(HEALTH_KEY, null);
    if (cached) applyHealth(cached);
  }
}

function setHistoryNotice(message) {
  historyNotice.textContent = message;
  historyNotice.classList.toggle("hidden", !message);
}

function openDrawer() {
  if (!passcodeBar.classList.contains("hidden")) {
    passcodeInput.focus();
    return;
  }
  setHistoryNotice("");
  historyDrawer.inert = false;
  shell.inert = true;
  historyDrawer.classList.add("open");
  document.body.classList.add("drawer-open");
  drawerBackdrop.classList.remove("hidden");
  closeHistoryBtn.focus();
}

function closeDrawer() {
  if (location.hash === "#history") history.replaceState(null, "", location.pathname + location.search);
  const opened = historyDrawer.classList.contains("open");
  historyDrawer.classList.remove("open");
  historyDrawer.inert = true;
  shell.inert = false;
  document.body.classList.remove("drawer-open");
  drawerBackdrop.classList.add("hidden");
  if (opened) openHistoryBtn.focus({ preventScroll: true });
}

function openSavedScan(scan) {
  if (!scan) return;
  history.replaceState(null, "", "#scan=" + encodeURIComponent(scan.scan_id));
  showFormNotice("");
  renderResult(scan);
  showCard();
}

function showLinkedView() {
  if (location.hash === "#history") {
    openDrawer();
    return;
  }
  closeDrawer();
  const id = new URLSearchParams(location.hash.slice(1)).get("scan");
  if (!id || !passcodeBar.classList.contains("hidden")) return;
  const scan = state.scans.find((record) => record.scan_id === id);
  if (scan) {
    openSavedScan(scan);
  } else {
    resultCard.classList.add("hidden");
    showFormNotice("This scan could not be found. Open History to view the available scans.");
  }
}

window.addEventListener("hashchange", showLinkedView);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && historyDrawer.classList.contains("open")) closeDrawer();
});
openHistoryBtn.addEventListener("click", openDrawer);
closeHistoryBtn.addEventListener("click", closeDrawer);
exportHistoryBtn.addEventListener("click", exportHistory);
drawerBackdrop.addEventListener("click", closeDrawer);

scanForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  formError.classList.add("hidden");
  showFormNotice("");

  if (!dialInput.files || !dialInput.files[0]) {
    formError.textContent = "Please upload or snap a front dial photo first.";
    formError.classList.remove("hidden");
    return;
  }

  const dialFile = dialInput.files[0];
  const casebackFile =
    casebackInput.files && casebackInput.files[0] ? casebackInput.files[0] : null;

  const askingPrice = askingPriceInput.value === "" ? null : Number(askingPriceInput.value);
  const currency = state.currency;
  resultCard.classList.add("hidden");
  trayCard.classList.add("hidden");
  closeTrayPhoto();
  history.replaceState(null, "", location.pathname + location.search);
  scanForm.querySelectorAll("input, button").forEach((field) => { field.disabled = true; });
  scanSpinner.classList.remove("hidden");
  const runningLabel = state.scanMode === "tray" ? "Analyzing tray..." : "Analyzing watch...";
  scanBtnText.textContent = `${runningLabel} 0s`;
  // Show elapsed seconds so the user knows the scan is still running.
  const startedAt = Date.now();
  const formTimer = setInterval(() => {
    const secs = Math.round((Date.now() - startedAt) / 1000);
    scanBtnText.textContent = `${runningLabel} ${secs}s`;
  }, 500);
  try {
    if (state.scanMode === "tray") {
      const trayAsk = askingPrice;
      const trayName = dialFile.name || "tray.jpg";
      // Track A: find watch boxes first. If the server has no CV packages (503),
      // fall back to the older text tray list (step 6).
      const detected = await detectTrayPhoto({
        imageBlob: dialFile,
        fileName: trayName,
        askingPrice: trayAsk,
        currency,
      });
      if (detected.fallback) {
        const items = await runTrayScan({
          imageBlob: dialFile,
          fileName: trayName,
          askingPrice,
          currency,
        });
        renderTray(items, trayAsk, currency);
        trayCard.scrollIntoView({ block: "start" });
      } else {
        renderTrayPhoto(dialFile, trayName, trayAsk, currency, detected.data);
      }
    } else {
      const outcome = await runScan({
        imageBlob: dialFile,
        fileName: dialFile.name || "dial.jpg",
        casebackBlob: casebackFile,
        casebackName: casebackFile ? casebackFile.name : "caseback.jpg",
        askingPrice,
        currency,
      });
      if (outcome.queued) {
        showFormNotice("No signal. Scan saved on this phone. It will send when you are back online.");
      } else if (outcome.retake) {
        // Photo check failed: show the retake card instead of calling the AI.
        renderResult(outcome.retake);
        resultCard.scrollIntoView({ behavior: "smooth", block: "start" });
      } else {
        openSavedScan(outcome.data);
        await loadHistory();
      }
    }
  } catch (err) {
    formError.textContent = err.message || "Unexpected error during scan.";
    formError.classList.remove("hidden");
  } finally {
    clearInterval(formTimer);
    scanForm.querySelectorAll("input, button").forEach((field) => { field.disabled = false; });
    scanSpinner.classList.add("hidden");
    scanBtnText.textContent = scanButtonLabel();
  }
});

/* ===== Offline mode: saved result, saved history, scan queue ===== */
// The browser's localStorage keeps four small lists:
// - the last shown result, so the card still opens without a network call
// - the last seen history, so the History drawer opens offline
// - the last server health info, to show the mode pill offline
// - scans that could not be sent yet, each with a small copy of the photo
const LAST_SCAN_KEY = "watchScanner.lastScan";
const HISTORY_KEY = "watchScanner.history";
const HEALTH_KEY = "watchScanner.health";
const QUEUE_KEY = "watchScanner.queue";

let queueFlushing = false;
let queueProblem = "";

function readStore(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeStore(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Phone storage is full or blocked.
    return false;
  }
}

function loadQueue() {
  const queue = readStore(QUEUE_KEY, []);
  return Array.isArray(queue) ? queue : [];
}

function saveQueue(queue) {
  return writeStore(QUEUE_KEY, queue);
}

function showFormNotice(message) {
  if (!message) {
    formNotice.textContent = "";
    formNotice.classList.add("hidden");
    return;
  }
  formNotice.textContent = message;
  formNotice.classList.remove("hidden");
}

function fileToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Could not read the photo."));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl) {
  const [meta, base64] = dataUrl.split(",");
  const mime = (meta.match(/data:(.*?);/) || [])[1] || "image/jpeg";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

async function shrinkImageToDataUrl(blob) {
  // Shrink the photo before saving it, because localStorage is small.
  const sourceUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode the photo."));
      el.src = sourceUrl;
    });
    const maxSide = 768;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    // Fallback: store the original bytes.
    return fileToDataUrl(blob);
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

async function postScanForm(url, formData) {
  // Shared POST helper for single-watch and tray scans.
  const res = await apiFetch(url, { method: "POST", body: formData });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(scanErrorMessage(res.status, data.detail));
    err.status = res.status;
    throw err;
  }
  return data;
}

function scanFormData(blob, fileName, askingPrice, currency, casebackBlob, casebackName) {
  const formData = new FormData();
  formData.append("dial_photo", blob, fileName || "photo.jpg");
  if (casebackBlob) formData.append("caseback_photo", casebackBlob, casebackName || "caseback.jpg");
  if (askingPrice != null && askingPrice !== "") formData.append("asking_price", String(askingPrice));
  formData.append("currency", currency);
  return formData;
}

function sendScan({ blob, fileName, casebackBlob, casebackName, askingPrice, currency }) {
  const formData = scanFormData(blob, fileName, askingPrice, currency, casebackBlob, casebackName);
  return postScanForm("/api/scan", formData);
}

async function checkPhotoQuality(blob, fileName) {
  // Ask the local server to check the photo first (Pillow only, no AI call).
  // If the check itself fails, let the scan go on so it never blocks a scan.
  try {
    const formData = new FormData();
    formData.append("dial_photo", blob, fileName || "photo.jpg");
    const res = await apiFetch("/api/check-photo", { method: "POST", body: formData });
    if (!res.ok) return { ok: true, issues: [] };
    const data = await res.json().catch(() => ({}));
    return { ok: data.ok !== false, issues: Array.isArray(data.issues) ? data.issues : [] };
  } catch {
    return { ok: true, issues: [] };
  }
}

function photoRetakeResult(askingPrice, currency, issues) {
  // Local RETAKE result for a photo that failed the quality check. It has the
  // same shape as a scan result so the card can show it. It is not
  // saved to history and makes no AI call.
  const messages = issues.map((issue) => issue.message).filter(Boolean);
  return {
    scan_id: "",
    created_at: new Date().toISOString(),
    brand: "Photo check",
    model: "",
    era: "",
    confidence: "low",
    resale_working_min: 0,
    resale_working_max: 0,
    resale_parts_min: 0,
    resale_parts_max: 0,
    currency,
    asking_price: askingPrice,
    marketplace_fee_pct: 0,
    fixed_order_fee_usd: 0,
    marketplace_fee_amount: 0,
    marketplace_fee_parts_amount: 0,
    repair_buffer: 0,
    estimated_net_profit_working: null,
    estimated_net_profit_parts: null,
    target_margin_pct: 30,
    walk_away_price: null,
    verdict: "RETAKE",
    red_flags: [],
    inspection_checklist: [],
    comps_source: "",
    ebay_query: "",
    is_mock: false,
    is_single_watch: false,
    uncertainty_note: messages.join(" "),
    photo_retake: true,
  };
}

async function runTrayScan({ imageBlob, fileName, askingPrice, currency }) {
  // Step 6: tray scan sends one photo and gets a list of watches back.
  const formData = scanFormData(imageBlob, fileName || "tray.jpg", askingPrice, currency);
  try {
    return await postScanForm("/api/scan-tray", formData);
  } catch (err) {
    if (typeof err.status !== "number") {
      throw new Error("No signal. Tray list needs a connection. Try again when you have signal.");
    }
    throw err;
  }
}

function renderTray(items, lotAsk, currency) {
  trayCard.classList.remove("hidden");
  const list = Array.isArray(items) ? items : [];
  const count = list.length === 1 ? "1 watch" : `${list.length} watches`;
  traySummary.textContent = lotAsk == null || !list.length
    ? count : `${count} · Lot split equally at ${formatMoney(list[0].asking_price, currency)} each`;
  trayList.innerHTML = "";
  if (!list.length) {
    trayList.innerHTML = '<p class="empty-history">No watches found in this photo. Try a closer photo of the tray.</p>';
    return;
  }
  list.forEach((item) => {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "tray-row";
    const isRetake = item.verdict === "RETAKE";
    const rangeText = isRetake
      ? "Unavailable"
      : `${formatMoney(item.resale_working_min, item.currency)} – ${formatMoney(item.resale_working_max, item.currency)}`;
    const netText = typeof item.estimated_net_profit_working === "number"
      ? formatMoney(item.estimated_net_profit_working, item.currency)
      : "—";
    const netClass = profitStyle(item.estimated_net_profit_working);
    const verdict = safeVerdict(item.verdict);
    row.innerHTML = `
      <div class="tray-row-main">
        <strong>${escapeHtml(item.brand)} — ${escapeHtml(item.model)}</strong>
        <span>${escapeHtml(pricingLabel(item))} · ${escapeHtml(String(item.confidence ?? ""))} ID confidence</span>
        <span>${escapeHtml(item.visible_condition || "")}</span>
      </div>
      <div class="tray-row-nums">
        <span>Working ${escapeHtml(rangeText)}</span>
        <span class="${netClass}">Net ${escapeHtml(netText)}</span>
        <span class="verdict-badge verdict-${verdict}" style="padding:3px 8px;font-size:0.72rem;">${escapeHtml(verdictText(item))}</span>
      </div>
    `;
    row.addEventListener("click", () => {
      renderResult(item);
      resultCard.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    trayList.appendChild(row);
  });
}

/* ===== Track A: wide tray photo with tappable watch boxes ===== */
// The server finds watch boxes with YOLOE-26. We draw one pill per box and
// label the share of the lot price if the user provided one.
// Tap a box: crop it with 15% padding and send the crop to POST /api/scan,
// so it uses the same Gemini/comps/pricing/history path as any other scan.
let trayPhotoState = null;
let trayPhotoBusy = false;

function closeTrayPhoto() {
  trayPhotoCard.classList.add("hidden");
  trayPhotoPins.innerHTML = "";
  trayPhotoError.classList.add("hidden");
  if (trayPhotoState && trayPhotoState.imageUrl) {
    URL.revokeObjectURL(trayPhotoState.imageUrl);
  }
  trayPhotoState = null;
}

function trayPhotoSummary(ask, currency, count) {
  const noun = count === 1 ? "watch" : "watches";
  return `${count} ${noun} detected` + (ask == null ? "" : ` · Total ${formatMoney(ask, currency)}`);
}

async function detectTrayPhoto({ imageBlob, fileName, askingPrice, currency }) {
  // Ask the server for watch boxes. A 503 means the optional CV packages are
  // not installed, so the caller should use the old text tray list.
  const formData = new FormData();
  formData.append("dial_photo", imageBlob, fileName || "tray.jpg");
  if (askingPrice != null && askingPrice !== "") formData.append("default_ask", String(askingPrice));
  formData.append("currency", currency);
  let res;
  try {
    res = await apiFetch("/api/detect-tray", { method: "POST", body: formData });
  } catch {
    throw new Error("No signal. Tray detection needs a connection. Try again when you have signal.");
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 503) return { fallback: true };
  if (!res.ok) {
    throw new Error(scanErrorMessage(res.status, data.detail));
  }
  return { data };
}

function renderTrayPhoto(blob, fileName, ask, currency, data) {
  closeTrayPhoto();
  const watches = Array.isArray(data.watches) ? data.watches : [];
  const imageUrl = URL.createObjectURL(blob);
  const share = watches.length && ask != null ? Number((ask / watches.length).toFixed(2)) : null;
  trayPhotoState = { blob, fileName, ask, share, currency, watches, imageUrl };
  trayPhotoImg.src = imageUrl;
  trayPhotoTitle.textContent = "Market scan";
  trayPhotoCount.textContent = trayPhotoSummary(ask, currency, watches.length);
  trayPhotoPins.innerHTML = "";
  if (!watches.length) {
    trayPhotoError.textContent = "No watches found in this photo. Try a closer photo of the tray.";
    trayPhotoError.classList.remove("hidden");
  }
  watches.forEach((box) => {
    const pin = document.createElement("button");
    pin.type = "button";
    pin.className = "tray-pin";
    pin.style.left = `${box.x1 * 100}%`;
    pin.style.top = `${box.y1 * 100}%`;
    pin.style.width = `${(box.x2 - box.x1) * 100}%`;
    pin.style.height = `${(box.y2 - box.y1) * 100}%`;
    pin.setAttribute(
      "aria-label",
      `Scan watch ${box.index + 1}` + (share == null ? "" : ` at ${formatMoney(share, currency)}`)
    );
    const tag = document.createElement("span");
    tag.className = "tray-pin-tag";
    tag.textContent = share == null ? `#${box.index + 1}` : formatMoney(share, currency);
    pin.appendChild(tag);
    pin.addEventListener("click", () => scanTrayPin(box));
    trayPhotoPins.appendChild(pin);
  });
  trayPhotoCard.classList.remove("hidden");
  trayPhotoCard.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function cropTrayWatch(blob, box) {
  // Crop one box on an offscreen canvas, with 15% padding around it.
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not read the tray photo."));
      el.src = url;
    });
    const w = img.naturalWidth || 1;
    const h = img.naturalHeight || 1;
    const padX = (box.x2 - box.x1) * 0.15;
    const padY = (box.y2 - box.y1) * 0.15;
    const sx = Math.max(0, Math.floor((box.x1 - padX) * w));
    const sy = Math.max(0, Math.floor((box.y1 - padY) * h));
    const ex = Math.min(w, Math.ceil((box.x2 + padX) * w));
    const ey = Math.min(h, Math.ceil((box.y2 + padY) * h));
    const sw = Math.max(1, ex - sx);
    const sh = Math.max(1, ey - sy);
    const scale = Math.min(1, 1024 / Math.max(sw, sh));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    canvas.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) =>
      canvas.toBlob((cropped) => resolve(cropped), "image/jpeg", 0.85)
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function scanTrayPin(box) {
  if (trayPhotoBusy || !trayPhotoState) return;
  trayPhotoBusy = true;
  trayPhotoPins.classList.add("busy");
  trayPhotoError.classList.add("hidden");
  trayPhotoCount.textContent = `Scanning watch ${box.index + 1}…`;
  try {
    const selected = trayPhotoState;
    const crop = await cropTrayWatch(selected.blob, box);
    if (selected !== trayPhotoState) return;
    if (!crop) throw new Error("Could not crop the watch photo.");
    const outcome = await runScan({
      imageBlob: crop,
      fileName: `tray_watch_${box.index + 1}.jpg`,
      askingPrice: selected.share,
      currency: selected.currency,
    });
    if (selected !== trayPhotoState) return;
    if (outcome.queued) {
      showFormNotice("No signal. Scan saved on this phone. It will send when you are back online.");
    } else if (outcome.retake) {
      renderResult(outcome.retake);
      resultCard.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      openSavedScan(outcome.data);
      await loadHistory();
      resultCard.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  } catch (err) {
    trayPhotoError.textContent = err.message || "Could not scan this watch. Try again.";
    trayPhotoError.classList.remove("hidden");
  } finally {
    trayPhotoBusy = false;
    trayPhotoPins.classList.remove("busy");
    if (trayPhotoState) {
      trayPhotoCount.textContent = trayPhotoSummary(
        trayPhotoState.ask,
        trayPhotoState.currency,
        trayPhotoState.watches.length
      );
    }
  }
}

trayPhotoCloseBtn.addEventListener("click", closeTrayPhoto);

function scanErrorMessage(status, detail) {
  // Step 9: friendly, clear messages for scan errors.
  if (status === 401 && typeof detail === "string" && detail.includes("Gemini")) return detail;
  if (status === 401) return "Passcode is wrong or missing. Enter the shared passcode above and try again.";
  if (status === 413) return "Photo is too large. Use a smaller photo (max 15 MB).";
  if (status === 429) return "Scan service is busy right now (rate limit). Wait a minute and try again.";
  if (status === 503 && typeof detail === "string" && detail.includes("GEMINI_API_KEY")) return "Gemini is not configured. Add its API key on the server and restart.";
  if (status === 503) return "Scan service is busy or not set up. Check the server and try again.";
  if (status === 504) return "Scan took too long. Try again with a closer, sharper photo.";
  if (status === 400) return detail || "The photo or price was not accepted. Check them and try again.";
  if (typeof status === "number" && status >= 500) return "Server problem while scanning. Try again in a moment.";
  return detail || (status ? `Scan failed (${status}).` : "Scan failed. Try again.");
}

/* ===== Shared passcode (step 8) ===== */
const PASSCODE_KEY = "watchScanner.passcode";

function getPasscode() {
  try {
    return localStorage.getItem(PASSCODE_KEY) || "";
  } catch {
    return "";
  }
}

function showPasscodeBar(show) {
  passcodeBar.classList.toggle("hidden", !show);
  // preventScroll keeps the top bar visible on a phone when the bar opens.
  if (show) {
    if (historyDrawer.classList.contains("open")) closeDrawer();
    passcodeInput.focus({ preventScroll: true });
  }
}

function apiFetch(url, options) {
  // Add the shared passcode header to every API call when one is saved.
  const opts = Object.assign({}, options || {});
  const headers = Object.assign({}, opts.headers || {});
  const passcode = getPasscode();
  if (passcode) headers["X-App-Passcode"] = passcode;
  opts.headers = headers;
  return fetch(url, opts).then(async (res) => {
    if (res.status === 401) {
      const body = await res.clone().json().catch(() => ({}));
      if (body.detail === "Passcode required.") showPasscodeBar(true);
    }
    return res;
  });
}

passcodeInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") passcodeSaveBtn.click();
});
passcodeSaveBtn.addEventListener("click", () => {
  try {
    localStorage.setItem(PASSCODE_KEY, passcodeInput.value.trim());
  } catch {
    // Storage blocked: the passcode only lasts for this page view.
  }
  showPasscodeBar(false);
  passcodeInput.value = "";
  Promise.all([loadHealth(), loadHistory()]).then(showLinkedView);
});

async function queueScan({ imageBlob, casebackBlob, askingPrice, currency }) {
  const image = await shrinkImageToDataUrl(imageBlob);
  const casebackImage = casebackBlob ? await shrinkImageToDataUrl(casebackBlob) : null;
  const queue = loadQueue();
  queue.push({
    askingPrice,
    currency,
    image,
    casebackImage,
  });
  if (!saveQueue(queue)) {
    throw new Error("Phone storage is full. The scan was not saved.");
  }
  updateOfflineBanner();
  // Try to send right away in case the signal came back.
  if (navigator.onLine) await flushQueue();
}

async function runScan(options) {
  // Send the scan now. If there is no connection, save it to the queue.
  if (!navigator.onLine) {
    await queueScan(options);
    return { queued: true };
  }
  try {
    // Photo check first: no AI cost, and a bad photo gets a clear retake hint.
    const check = await checkPhotoQuality(options.imageBlob, options.fileName);
    if (!check.ok && check.issues.length) {
      return { retake: photoRetakeResult(options.askingPrice, options.currency, check.issues) };
    }
    const data = await sendScan({
      blob: options.imageBlob,
      fileName: options.fileName,
      casebackBlob: options.casebackBlob,
      casebackName: options.casebackName,
      askingPrice: options.askingPrice,
      currency: options.currency,
    });
    return { data };
  } catch (err) {
    if (typeof err.status !== "number") {
      // Fetch failed (no connection or server unreachable): save for later.
      await queueScan(options);
      return { queued: true };
    }
    throw err;
  }
}

async function flushQueue() {
  if (queueFlushing) return;
  if (!navigator.onLine || loadQueue().length === 0) {
    updateOfflineBanner();
    return;
  }
  queueFlushing = true;
  queueProblem = "";
  updateOfflineBanner();
  let latestResult = null;
  try {
    while (navigator.onLine) {
      const queue = loadQueue();
      if (queue.length === 0) break;
      const item = queue[0];
      try {
        latestResult = await sendScan({
          blob: dataUrlToBlob(item.image),
          fileName: "queued_scan.jpg",
          casebackBlob: item.casebackImage ? dataUrlToBlob(item.casebackImage) : null,
          casebackName: "queued_caseback.jpg",
          askingPrice: item.askingPrice,
          currency: item.currency,
        });
      } catch (err) {
        if ([400, 413, 422].includes(err.status)) {
          // Bad image or price: this item will never work, so drop it.
          queueProblem = `One queued scan could not be sent (${err.message}) and was removed.`;
        } else {
          // Network or server problem: keep it and try again later.
          queueProblem = "Could not send saved scans yet. They will send when the connection is stable.";
          break;
        }
      }
      // Remove the item that was just sent or dropped.
      saveQueue(loadQueue().slice(1));
      updateOfflineBanner();
    }
  } finally {
    queueFlushing = false;
    updateOfflineBanner();
  }
  if (latestResult && !location.hash) {
    renderResult(latestResult);
  }
  if (queueProblem) showFormNotice(queueProblem);
  await loadHistory();
}

function updateOfflineBanner() {
  const count = loadQueue().length;
  const online = navigator.onLine;
  if (!online) {
    offlineBanner.classList.remove("hidden");
    offlineBannerText.textContent = count
      ? `Offline. ${count} scan(s) saved on this phone. They will send when signal returns.`
      : "Offline. History and the last result still work. New scans are saved and sent later.";
    flushQueueBtn.classList.add("hidden");
    return;
  }
  if (count === 0) {
    offlineBanner.classList.add("hidden");
    return;
  }
  offlineBanner.classList.remove("hidden");
  offlineBannerText.textContent = queueFlushing
    ? `Sending ${count} saved scan(s)…`
    : `${count} saved scan(s) waiting to send.`;
  flushQueueBtn.classList.toggle("hidden", queueFlushing);
}

function restoreOfflineState() {
  // Restore stored scans locally only when the browser is offline.
  const cachedHistory = readStore(HISTORY_KEY, null);
  if (!navigator.onLine && Array.isArray(cachedHistory)) {
    state.scans = cachedHistory;
    renderHistory();
  }
  const cachedLastScan = readStore(LAST_SCAN_KEY, null);
  if (!location.hash && !navigator.onLine && cachedLastScan && typeof cachedLastScan === "object") {
    renderResult(cachedLastScan);
  }
  updateOfflineBanner();
  if (navigator.onLine && loadQueue().length > 0) {
    flushQueue();
  }
}

flushQueueBtn.addEventListener("click", () => {
  flushQueue();
});
window.addEventListener("online", () => {
  updateOfflineBanner();
  flushQueue();
});
window.addEventListener("offline", updateOfflineBanner);

wirePreview(dialInput, dialPreview, dialPlaceholder);
wirePreview(casebackInput, casebackPreview, casebackPlaceholder);
chooseMode("single");
setCurrency(state.currency);
restoreOfflineState();
Promise.all([loadHealth(), loadHistory()]).then(showLinkedView);
