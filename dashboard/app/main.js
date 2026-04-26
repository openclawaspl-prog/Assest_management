/* ================================================================
   Asset Assignment Dashboard – main.js
   Zoho Creator Custom Widget | ZDK
   Advanced Optimization: Delta-Sync, Caching, ID-Merging, Chunking
   All charts: pure Canvas 2D API — zero external dependencies
   ================================================================ */

(function () {
  "use strict";

  /* ────────────────────────────────────────────
     ① CONFIGURATION
  ──────────────────────────────────────────── */
  const CONFIG = {
    app_name: "asset-assignment-management",
    assignments_report: "assignments_Report",
    items_report: "items_Report",
    users_report: "users_Report",
    item_types_report: "item_types_Report",

    urls: {
      assignments: "https://creatorapp.zoho.in/demo1ashapurasoftech/environment/development/asset-assignment-management/#Page:assignment1",
      items: "https://creatorapp.zoho.in/demo1ashapurasoftech/environment/development/asset-assignment-management/#Page:items1",
      users: "https://creatorapp.zoho.in/demo1ashapurasoftech/environment/development/asset-assignment-management/#Page:widget",
      itemTypes: "https://creatorapp.zoho.in/demo1ashapurasoftech/environment/development/asset-assignment-management/#Page:item_type",
    },
    refresh_throttle: 30000, // 30 seconds
    force_full_sync_interval: 5 * 60 * 1000, // 5 minutes
  };
  const DASHBOARD_FULL_SYNC_KEY = "dashboard_last_full_sync";

  /* ────────────────────────────────────────────
     ② STATE & CACHE
     Maintain in-memory cache and persistence
  ──────────────────────────────────────────── */
  const state = {
    assignments: [],
    items: [],
    users: [],
    itemTypes: [],
  };

  let computedStats = {
    total: 0,
    assigned: 0,
    returned: 0,
    reassigned: 0,
    available: 0,
    utilization: 0,
    topUsers: [],
    avgDuration: 0,
    assignmentTrend: [],
    statusBreakdown: [],
    itemsByType: [],
  };

  /* ────────────────────────────────────────────
     ③ DOM HELPERS
  ──────────────────────────────────────────── */
  const $ = (id) => document.getElementById(id);

  /* ────────────────────────────────────────────
     ④ TOAST & LOADER
  ──────────────────────────────────────────── */
  function showToast(msg, type = "success") {
    const icons = { success: "✓", error: "✕", info: "ℹ" };
    const t = document.createElement("div");
    t.className = `toast ${type}`;
    t.innerHTML = `<span>${icons[type] || "✓"}</span><span>${msg}</span>`;
    $("toastContainer").appendChild(t);
    setTimeout(() => {
      t.style.transition = "opacity .4s, transform .4s";
      t.style.opacity = "0";
      t.style.transform = "translateX(120%)";
      setTimeout(() => t.remove(), 420);
    }, 3200);
  }

  function setLoader(on) {
    $("globalLoader").classList.toggle("hidden", !on);
  }

  /* ────────────────────────────────────────────
     ⑤ CHUNK PROCESSING (Non-blocking)
  ──────────────────────────────────────────── */
  function processInChunks(data, processChunk, onComplete, size = 100) {
    let i = 0;
    function nextChunk() {
      const chunk = data.slice(i, i + size);
      processChunk(chunk);
      i += size;
      if (i < data.length) {
        requestAnimationFrame(nextChunk);
      } else if (onComplete) {
        onComplete();
      }
    }
    nextChunk();
  }

  /* ────────────────────────────────────────────
     ⑥ DATA SYNC LOGIC (Delta Fetching & ID Merging)
  ──────────────────────────────────────────── */
  async function syncReport(label, reportName, key, isManual = false) {
    const CACHE_KEY = `cache_${reportName}`;
    const SYNC_KEY = `last_sync_${reportName}`;
    const lastDashboardFullSync = localStorage.getItem(DASHBOARD_FULL_SYNC_KEY);
    const nowTs = Date.now();
    const shouldForceFull = !lastDashboardFullSync || (nowTs - parseInt(lastDashboardFullSync, 10) > CONFIG.force_full_sync_interval);

    if (isManual || shouldForceFull) {
      console.log(`🔄 Performing full sync for ${label}...`);
      localStorage.removeItem(CACHE_KEY);
      localStorage.removeItem(SYNC_KEY);
      state[key] = [];
    }

    // 1. Initial Load from Cache (Fast)
    let localData = [];
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) {
        localData = JSON.parse(cached);
        state[key] = localData;
      }
    } catch (e) { console.warn(`Cache corrupt for ${reportName}`); }

    const lastSync = localStorage.getItem(SYNC_KEY);
    const recordMap = new Map(localData.map(r => [r.ID, r]));

    // background sync
    try {
      let hasMore = true;
      let cursor = null;
      let syncCount = 0;

      while (hasMore) {
        let criteria = '(Delete_Flag == "false")';
        if (lastSync) {
          const d = new Date(lastSync.replace(" ", "T"));
          const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
          const day = String(d.getDate()).padStart(2, "0");
          const month = months[d.getMonth()];
          const year = d.getFullYear();
          let hours = d.getHours();
          const minutes = String(d.getMinutes()).padStart(2, "0");
          const seconds = String(d.getSeconds()).padStart(2, "0");
          const ampm = hours >= 12 ? "PM" : "AM";
          hours = hours % 12 || 12;
          const formatted = `${day}-${month}-${year} ${String(hours).padStart(2, "0")}:${minutes}:${seconds} ${ampm}`;
          criteria = `(${criteria} && (Modified_Time > "${formatted}"))`;
        }

        const params = {
          app_name: CONFIG.app_name,
          report_name: reportName,
          max_records: 200,
          criteria: criteria
        };
        if (cursor) params.record_cursor = cursor;

        let data = [];
        try {
          const res = await ZOHO.CREATOR.DATA.getRecords(params);
          data = (res && res.data) ? res.data : [];
          if (res && res.record_cursor && data.length === 200) {
            cursor = res.record_cursor;
          } else {
            hasMore = false;
          }
        } catch (err) {
          if (err.code === 9280) {
            data = [];
            hasMore = false;
          } else {
            throw err;
          }
        }

        data.forEach(r => {
          recordMap.set(r.ID, r);
          syncCount++;
        });
      }

      const finalData = Array.from(recordMap.values());
      state[key] = finalData;
      localStorage.setItem(CACHE_KEY, JSON.stringify(finalData));

      const now = new Date();
      now.setSeconds(now.getSeconds() - 1);
      const nowString = now.toISOString().replace('T', ' ').slice(0, 19);
      localStorage.setItem(SYNC_KEY, nowString);

      return syncCount > 0;
    } catch (err) {
      console.warn(`Sync warning for ${label}:`, err);
      return false;
    }
  }

  async function fetchAllData(isManual = false) {
    if (isManual) {
      localStorage.setItem(DASHBOARD_FULL_SYNC_KEY, Date.now().toString());
    }

    setLoader(true);
    const syncResults = await Promise.all([
      syncReport("Assignments", CONFIG.assignments_report, "assignments", isManual),
      syncReport("Items", CONFIG.items_report, "items", isManual),
      syncReport("Users", CONFIG.users_report, "users", isManual),
      syncReport("Item Types", CONFIG.item_types_report, "itemTypes", isManual)
    ]);

    const anyChanged = syncResults.includes(true);

    // Recalculate using chunks to keep UI fluid
    calculateAnalytics(anyChanged);

    if (anyChanged) {
      showToast("Dashboard updated with latest data.", "success");
    }

    setRefreshLabel();
    setLoader(false);
  }

  /* ────────────────────────────────────────────
     ⑦ ANALYTICS CALCULATIONS (Pre-computed)
  ──────────────────────────────────────────── */
  function isDeleted(record) {
    return Array.isArray(record.Delete_Flag) && record.Delete_Flag.includes("true");
  }

  function calculateAnalytics(forceRender = false) {
    const assignments = state.assignments.filter(r => !isDeleted(r));
    const items = state.items.filter(r => !isDeleted(r));
    const users = state.users.filter(r => !isDeleted(r));
    const itemTypes = state.itemTypes.filter(r => !isDeleted(r));

    // Initial totals (Sync processing)
    computedStats.total = assignments.length;
    computedStats.assigned = assignments.filter(r => assignmentStatus(r) === "Assigned").length;
    computedStats.returned = assignments.filter(r => assignmentStatus(r) === "Returned").length;
    computedStats.reassigned = assignments.filter(r => assignmentStatus(r) === "Reassigned").length;
    computedStats.available = items.filter(r => itemStatus(r) === "Available").length;

    // Utilization
    const totalInventory = computedStats.assigned + computedStats.available;
    computedStats.utilization = totalInventory > 0 ? Math.round((computedStats.assigned / totalInventory) * 100) : 0;

    // Monthly Trend
    const year = new Date().getFullYear();
    const trendCounts = new Array(12).fill(0);
    assignments.forEach(r => {
      const d = parseCreatorDate(getStr(r, "assigned_date", "Assigned_Date"));
      if (d && d.getFullYear() === year) trendCounts[d.getMonth()]++;
    });
    computedStats.assignmentTrend = trendCounts;

    // Top Users (with item names)
    const uMap = {};  // userId -> { count, itemNames: Set }
    assignments.forEach(r => {
      if (assignmentStatus(r) === "Assigned") {
        const uId = getStr(r, "Assigned_User", "assigned_user", "User");
        if (uId) {
          if (!uMap[uId]) uMap[uId] = { count: 0, itemNames: new Set() };
          uMap[uId].count++;
          // Get item name from the assignment
          const itemRaw = r.Item || r.item || r.Items || r.items;
          let itemId = "";
          if (itemRaw && typeof itemRaw === "object") itemId = String(itemRaw.ID || "");
          else if (itemRaw) itemId = String(itemRaw);
          if (itemId) {
            const itemRec = items.find(it => String(it.ID) === itemId);
            const itemName = itemRec ? (itemRec.item_name || itemRec.Item_Name || itemId) : itemId;
            uMap[uId].itemNames.add(itemName);
          }
        }
      }
    });
    computedStats.topUsers = Object.entries(uMap)
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 5)
      .map(([id, data]) => {
        const u = users.find(x => String(x.ID) === id);
        return { name: u ? getStr(u, "user_name") : "Unknown", count: data.count, itemNames: Array.from(data.itemNames) };
      });

    // Duration
    const durations = [];
    assignments.forEach(r => {
      if (assignmentStatus(r) === "Returned") {
        const s = parseCreatorDate(getStr(r, "assigned_date"));
        const e = parseCreatorDate(getStr(r, "return_date"));
        if (s && e && e >= s) durations.push(Math.ceil((e - s) / (1000 * 60 * 60 * 24)));
      }
    });
    computedStats.avgDuration = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0;

    // Status Breakdown (Donut)
    computedStats.statusBreakdown = [
      { label: "Assigned", value: computedStats.assigned, color: "#2563eb" },
      { label: "Returned", value: computedStats.returned, color: "#059669" },
      { label: "Reassigned", value: computedStats.reassigned, color: "#d97706" }
    ];

    // Items by Type (Horizontal Bar)
    const typeMap = {};
    items.forEach(it => {
      const tId = getItemTypeId(it);
      const name = getItemTypeName(tId);
      typeMap[name] = (typeMap[name] || 0) + 1;
    });
    computedStats.itemsByType = Object.entries(typeMap).sort((a, b) => b[1] - a[1]).slice(0, 8);

    renderAll();
  }

  /* ────────────────────────────────────────────
     ⑧ UI RENDERING (Optimized)
  ──────────────────────────────────────────── */
  function renderAll() {
    renderKPIs();
    drawBarChart();
    drawDonutChart();
    renderHBars();
    drawLineChart();
    renderMiniStats();
    renderDeepInsights();
  }

  function renderKPIs() {
    const set = (id, val) => animateCount($(id), val);
    set("kv-total", computedStats.total);
    set("kv-assigned", computedStats.assigned);
    set("kv-returned", computedStats.returned);
    set("kv-reassigned", computedStats.reassigned);
    set("kv-available", computedStats.available);

    // Utilization (Special handling for %)
    const utilEl = $("kv-utilization");
    if (utilEl) {
      const target = computedStats.utilization;
      const initVal = parseInt(utilEl.textContent) || 0;
      const dur = 800, start = performance.now();
      (function tick(now) {
        const p = Math.min((now - start) / dur, 1);
        const e = 1 - Math.pow(1 - p, 3);
        const val = Math.round(initVal + (target - initVal) * e);
        utilEl.textContent = val + "%";
        if (p < 1) requestAnimationFrame(tick);
      })(performance.now());
    }

    // Percentages of total
    const total = computedStats.total || 1;
    $("ks-total").textContent = `100% of all assignments`;
    $("ks-assigned").textContent = `${Math.round(computedStats.assigned / total * 100)}% of total`;
    $("ks-returned").textContent = `${Math.round(computedStats.returned / total * 100)}% of total`;
    $("ks-reassigned").textContent = `${Math.round(computedStats.reassigned / total * 100)}% of total`;
    $("ks-utilization").textContent = `${computedStats.assigned} set vs ${computedStats.assigned + computedStats.available} cap`;

    // Add Trend Logic
    updateTrendIndicators();
  }

  function renderDeepInsights() {
    const topList = $("topUsersList");
    if (topList) {
      topList.innerHTML = computedStats.topUsers.length ? "" : '<div class="text-slate-400 text-sm">No data</div>';
      computedStats.topUsers.forEach((u, i) => {
        const div = document.createElement("div");
        div.className = "legend-item";
        div.style.cssText = "flex-direction:column;align-items:stretch;gap:4px;padding:8px 10px;border-radius:10px;transition:background 0.2s;cursor:default;";

        const itemsStr = u.itemNames && u.itemNames.length ? u.itemNames.join(", ") : "—";
        const truncatedItems = itemsStr.length > 60 ? itemsStr.substring(0, 57) + "…" : itemsStr;

        div.innerHTML = `
          <div style="display:flex;align-items:center;gap:9px;">
            <span class="legend-dot" style="background:${PALETTE[i % PALETTE.length]};"></span>
            <span style="font-weight:600;color:#334155;font-size:0.84rem;flex:1;">${esc(u.name)}</span>
            <span class="legend-count" style="font-size:0.82rem;">${u.count} assets</span>
          </div>
          <div style="margin-left:19px;font-size:0.72rem;color:#94a3b8;max-height:36px;overflow-y:auto;line-height:1.4;" title="${esc(itemsStr)}">
            ${esc(truncatedItems)}
          </div>
        `;

        div.addEventListener("mouseenter", () => { div.style.background = PALETTE[i % PALETTE.length] + "0c"; });
        div.addEventListener("mouseleave", () => { div.style.background = "transparent"; });

        topList.appendChild(div);
      });
    }

    const avgEl = $("avgDurationValue");
    if (avgEl) {
      avgEl.textContent = computedStats.avgDuration + " Days";
      const prog = $("durationProgress");
      if (prog) prog.style.width = Math.min(computedStats.avgDuration * 4, 100) + "%";
    }
  }

  function renderMiniStats() {
    animateCount($("ms-users"), state.users.length);
    animateCount($("ms-items"), state.items.length);
    animateCount($("ms-itemtypes"), state.itemTypes.length);
  }

  /* ────────────────────────────────────────────
     ⑨ CHART DRAWING (Canvas 2D)
  ──────────────────────────────────────────── */
  const PALETTE = ["#4f46e5", "#2563eb", "#059669", "#d97706", "#7c3aed", "#e11d48", "#0891b2", "#65a30d"];

  function fitCanvas(canvas, wrap) {
    const dpr = window.devicePixelRatio || 1;
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    const ctx = canvas.getContext("2d");
    ctx.scale(dpr, dpr);
    return { ctx, w, h };
  }

  function drawBarChart() {
    const canvas = $("barCanvas");
    const wrap = $("barCanvasWrap");
    const { ctx, w, h } = fitCanvas(canvas, wrap);
    const data = computedStats.statusBreakdown;
    if (!data.length) return;

    const pad = { top: 30, right: 20, bottom: 40, left: 40 };
    const cW = w - pad.left - pad.right;
    const cH = h - pad.top - pad.bottom;
    const maxVal = Math.max(...data.map(d => d.value), 1);
    const yNice = niceMax(maxVal);

    ctx.clearRect(0, 0, w, h);

    // Grid
    ctx.font = "10px sans-serif"; ctx.fillStyle = "#94a3b8"; ctx.textAlign = "right";
    for (let i = 0; i <= 4; i++) {
      const val = Math.round(yNice / 4 * i);
      const y = pad.top + cH - (val / yNice) * cH;
      ctx.strokeStyle = "#f1f5f9"; ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(pad.left + cW, y); ctx.stroke();
      ctx.fillText(val, pad.left - 6, y + 4);
    }

    const groupW = cW / data.length;
    const barW = Math.min(groupW * 0.6, 60);

    data.forEach((d, i) => {
      const barH = (d.value / yNice) * cH;
      const x = pad.left + groupW * i + (groupW - barW) / 2;
      const y = pad.top + cH - barH;

      ctx.fillStyle = d.color;
      roundRect(ctx, x, y, barW, barH, 6);
      ctx.fill();

      ctx.fillStyle = "#64748b"; ctx.textAlign = "center";
      ctx.fillText(d.label, x + barW / 2, pad.top + cH + 18);
    });
  }

  function drawDonutChart() {
    const canvas = $("donutCanvas");
    const wrap = $("donutCanvasWrap");
    const { ctx, w, h } = fitCanvas(canvas, wrap);
    const data = computedStats.statusBreakdown;
    const total = data.reduce((a, b) => a + b.value, 0);
    if (!total) return;

    const cx = w / 2, cy = h / 2, radius = Math.min(cx, cy) - 15, inner = radius * 0.65;
    let angle = -Math.PI / 2;

    ctx.clearRect(0, 0, w, h);
    data.forEach(s => {
      const sweep = (s.value / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, angle, angle + sweep);
      ctx.arc(cx, cy, inner, angle + sweep, angle, true);
      ctx.closePath();
      ctx.fillStyle = s.color; ctx.fill();
      ctx.strokeStyle = "#fff"; ctx.lineWidth = 2; ctx.stroke();
      angle += sweep;
    });

    ctx.fillStyle = "#1e293b"; ctx.font = "bold 24px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(total, cx, cy);

    // ── Donut legend below the chart ──
    const donutLegend = $("donutLegend");
    if (donutLegend) {
      donutLegend.innerHTML = "";
      data.forEach((s, i) => {
        const pct = Math.round(s.value / total * 100);
        const div = document.createElement("div");
        div.className = "legend-item";
        div.innerHTML = `
          <span class="legend-dot" style="background:${s.color};"></span>
          <span>${esc(s.label)}</span>
          <span class="legend-pct">(${pct}%)</span>
          <span class="legend-count">${s.value}</span>
        `;
        donutLegend.appendChild(div);
      });
    }

    // ── Donut hover tooltip ──
    if (!canvas._donutHoverWired) {
      canvas._donutHoverWired = true;
      canvas.addEventListener("mousemove", (e) => {
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        // Check which segment the mouse is over
        const dx = mx - cx, dy = my - cy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < inner || dist > radius) {
          const tp = $("chartTooltip"); if (tp) tp.classList.remove("visible");
          return;
        }
        let mouseAngle = Math.atan2(dy, dx);
        if (mouseAngle < -Math.PI / 2) mouseAngle += Math.PI * 2;
        // Walk segments to find which one
        let runAngle = -Math.PI / 2;
        for (let i = 0; i < data.length; i++) {
          const sweep = (data[i].value / total) * Math.PI * 2;
          let endAngle = runAngle + sweep;
          // Normalize
          let normMouse = mouseAngle;
          let normStart = runAngle;
          let normEnd = endAngle;
          if (normStart < -Math.PI / 2) { normStart += Math.PI * 2; normEnd += Math.PI * 2; normMouse += Math.PI * 2; }
          if (normMouse >= normStart && normMouse < normEnd) {
            const tp = $("chartTooltip");
            if (tp) {
              const pct = Math.round(data[i].value / total * 100);
              $("tt-label").textContent = data[i].label + " — Assignments Report";
              $("tt-value").textContent = data[i].value + " assignments";
              $("tt-pct").textContent = pct + "% of total";
              tp.style.left = (e.clientX + 14) + "px";
              tp.style.top = (e.clientY - 44) + "px";
              tp.classList.add("visible");
            }
            return;
          }
          runAngle = endAngle;
        }
      });
      canvas.addEventListener("mouseleave", () => {
        const tp = $("chartTooltip"); if (tp) tp.classList.remove("visible");
      });
    }
  }

  /* ─── LINE CHART STATE (for hover) ─── */
  let _lineState = { pts: [], vals: [], pad: {}, cW: 0, cH: 0, w: 0, h: 0, hoverIdx: -1, animProgress: 1, animRaf: null, ctx: null };
  const MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function _drawLineFrame(ctx, progress) {
    const { pts, vals, pad, cW, cH, w, h } = _lineState;
    if (!pts.length) return;
    const maxV = Math.max(...vals, 1), yNice = niceMax(maxV);
    const Y_TICKS = 5;

    ctx.clearRect(0, 0, w, h);

    /* ── Dashed grid lines + Y labels ── */
    ctx.font = "10px sans-serif"; ctx.textAlign = "right";
    for (let i = 0; i <= Y_TICKS; i++) {
      const val = Math.round(yNice / Y_TICKS * i);
      const y = pad.top + cH - (val / yNice) * cH;
      ctx.strokeStyle = i === 0 ? "#cbd5e1" : "#eef0f5";
      ctx.lineWidth = i === 0 ? 1.5 : 1;
      ctx.setLineDash(i === 0 ? [] : [5, 4]);
      ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(pad.left + cW, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#94a3b8";
      ctx.fillText(val, pad.left - 8, y + 3.5);
    }

    /* ── Y axis line ── */
    ctx.strokeStyle = "#e2e8f0"; ctx.lineWidth = 1.5; ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(pad.left, pad.top - 4); ctx.lineTo(pad.left, pad.top + cH); ctx.stroke();
    /* ── X axis line ── */
    ctx.beginPath(); ctx.moveTo(pad.left, pad.top + cH); ctx.lineTo(pad.left + cW, pad.top + cH); ctx.stroke();

    /* ── X month labels + vertical ticks ── */
    ctx.fillStyle = "#94a3b8"; ctx.textAlign = "center"; ctx.font = "9.5px sans-serif";
    pts.forEach((p, i) => {
      ctx.fillText(MONTH_SHORT[i], p.x, pad.top + cH + 16);
      ctx.strokeStyle = "#f0f2f8"; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(p.x, pad.top); ctx.lineTo(p.x, pad.top + cH); ctx.stroke();
      ctx.setLineDash([]);
    });

    /* ── Y axis title ── */
    ctx.save();
    ctx.translate(11, pad.top + cH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = "#94a3b8"; ctx.font = "bold 8.5px sans-serif"; ctx.textAlign = "center";
    ctx.fillText("ASSIGNMENTS", 0, 0);
    ctx.restore();

    /* ── Clip to animated progress ── */
    const clipX = pad.left + progress * cW;
    ctx.save();
    ctx.beginPath(); ctx.rect(pad.left, 0, clipX - pad.left + 2, h); ctx.clip();

    /* ── Gradient area fill ── */
    const areaGrad = ctx.createLinearGradient(0, pad.top, 0, pad.top + cH);
    areaGrad.addColorStop(0, "rgba(99,102,241,0.18)");
    areaGrad.addColorStop(0.7, "rgba(99,102,241,0.06)");
    areaGrad.addColorStop(1, "rgba(99,102,241,0.0)");
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pad.top + cH);
    ctx.lineTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      const cpx = (pts[i - 1].x + pts[i].x) / 2;
      ctx.bezierCurveTo(cpx, pts[i - 1].y, cpx, pts[i].y, pts[i].x, pts[i].y);
    }
    ctx.lineTo(pts[pts.length - 1].x, pad.top + cH);
    ctx.closePath(); ctx.fillStyle = areaGrad; ctx.fill();

    /* ── Smooth line ── */
    const lineGrad = ctx.createLinearGradient(pad.left, 0, pad.left + cW, 0);
    lineGrad.addColorStop(0, "#818cf8");
    lineGrad.addColorStop(0.5, "#6366f1");
    lineGrad.addColorStop(1, "#4f46e5");
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      const cpx = (pts[i - 1].x + pts[i].x) / 2;
      ctx.bezierCurveTo(cpx, pts[i - 1].y, cpx, pts[i].y, pts[i].x, pts[i].y);
    }
    ctx.strokeStyle = lineGrad; ctx.lineWidth = 2.5; ctx.lineJoin = "round"; ctx.stroke();

    ctx.restore(); // end clip

    /* ── Dots ── */
    pts.forEach((p, i) => {
      if (p.x > clipX + 2) return;
      const isHov = i === _lineState.hoverIdx;
      if (isHov) {
        ctx.beginPath(); ctx.arc(p.x, p.y, 11, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(99,102,241,0.13)"; ctx.fill();
      }
      ctx.beginPath(); ctx.arc(p.x, p.y, isHov ? 7 : 4, 0, Math.PI * 2);
      ctx.fillStyle = isHov ? "#4f46e5" : "#6366f1"; ctx.fill();
      ctx.beginPath(); ctx.arc(p.x, p.y, isHov ? 3.5 : 2, 0, Math.PI * 2);
      ctx.fillStyle = "#fff"; ctx.fill();

      /* value badge on hover */
      if (isHov && vals[i] >= 0) {
        const lbl = String(vals[i]);
        ctx.font = "bold 11px sans-serif";
        const tw = ctx.measureText(lbl).width;
        const bx = p.x - tw / 2 - 7, by = p.y - 30;
        roundRect(ctx, bx, by, tw + 14, 20, 5);
        ctx.fillStyle = "#1e293b"; ctx.fill();
        ctx.fillStyle = "#fff"; ctx.textAlign = "center";
        ctx.fillText(lbl, p.x, by + 14);
      }
    });

    /* ── Crosshair on hover ── */
    if (_lineState.hoverIdx >= 0) {
      const p = pts[_lineState.hoverIdx];
      if (p.x <= clipX + 2) {
        ctx.strokeStyle = "rgba(99,102,241,0.28)"; ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(p.x, pad.top); ctx.lineTo(p.x, pad.top + cH); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(pad.left, p.y); ctx.lineTo(pad.left + cW, p.y); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  function drawLineChart() {
    const canvas = $("lineCanvas");
    const wrap = $("lineCanvasWrap");
    const dpr = window.devicePixelRatio || 1;
    const wPx = wrap.clientWidth, hPx = wrap.clientHeight;
    canvas.width = wPx * dpr; canvas.height = hPx * dpr;
    canvas.style.width = wPx + "px"; canvas.style.height = hPx + "px";
    const ctx = canvas.getContext("2d"); ctx.scale(dpr, dpr);

    const vals = computedStats.assignmentTrend;
    const pad = { top: 28, right: 20, bottom: 38, left: 46 };
    const cW = wPx - pad.left - pad.right;
    const cH = hPx - pad.top - pad.bottom;
    const yNice = niceMax(Math.max(...vals, 1));
    const pts = vals.map((v, i) => ({
      x: pad.left + (i / (vals.length - 1)) * cW,
      y: pad.top + cH - (v / yNice) * cH,
    }));

    _lineState = { ..._lineState, pts, vals, pad, cW, cH, w: wPx, h: hPx, ctx };

    if (_lineState.animRaf) cancelAnimationFrame(_lineState.animRaf);
    const dur = 900, t0 = performance.now();
    function animate(now) {
      const p = Math.min((now - t0) / dur, 1);
      const e = p < 0.5 ? 2 * p * p : -1 + (4 - 2 * p) * p;
      _lineState.animProgress = e;
      _drawLineFrame(ctx, e);
      if (p < 1) _lineState.animRaf = requestAnimationFrame(animate);
    }
    _lineState.animRaf = requestAnimationFrame(animate);

    if (!canvas._lineHoverWired) {
      canvas._lineHoverWired = true;
      canvas.addEventListener("mousemove", (e) => {
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const { pts: p2 } = _lineState;
        if (!p2.length) return;
        let closest = -1, minDist = Infinity;
        p2.forEach((pt, i) => { const d = Math.abs(pt.x - mx); if (d < minDist) { minDist = d; closest = i; } });
        if (minDist < 32 && closest !== _lineState.hoverIdx) {
          _lineState.hoverIdx = closest;
          _drawLineFrame(_lineState.ctx, _lineState.animProgress);
          const tp = $("chartTooltip");
          if (tp) {
            $("tt-label").textContent = MONTH_FULL[closest] + " " + new Date().getFullYear();
            $("tt-value").textContent = _lineState.vals[closest] + " Assignments";
            const tot = _lineState.vals.reduce((a, b) => a + b, 0) || 1;
            $("tt-pct").textContent = Math.round(_lineState.vals[closest] / tot * 100) + "% of annual total";
            tp.style.left = (e.clientX + 14) + "px";
            tp.style.top = (e.clientY - 44) + "px";
            tp.classList.add("visible");
          }
        } else if (minDist >= 32 && _lineState.hoverIdx !== -1) {
          _lineState.hoverIdx = -1;
          _drawLineFrame(_lineState.ctx, _lineState.animProgress);
          const tp = $("chartTooltip"); if (tp) tp.classList.remove("visible");
        }
      });
      canvas.addEventListener("mouseleave", () => {
        _lineState.hoverIdx = -1;
        _drawLineFrame(_lineState.ctx, _lineState.animProgress);
        const tp = $("chartTooltip"); if (tp) tp.classList.remove("visible");
      });
    }
  }

  function renderHBars() {
    const el = $("hbarList");
    el.innerHTML = "";
    const items = computedStats.itemsByType;
    if (!items.length) return;
    const maxVal = items[0][1];
    const totalAll = items.reduce((s, [, n]) => s + n, 0);

    items.forEach(([name, count], i) => {
      const pct = Math.round(count / maxVal * 100);
      const ofAll = Math.round(count / totalAll * 100);
      const color = PALETTE[i % PALETTE.length];

      const div = document.createElement("div");
      div.style.cssText = "padding:7px 10px;border-radius:10px;transition:background 0.2s,transform 0.18s;cursor:default;";
      div.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;">
          <div style="display:flex;align-items:center;gap:7px;">
            <span style="width:8px;height:8px;border-radius:3px;background:${color};display:inline-block;flex-shrink:0;"></span>
            <span style="font-size:0.82rem;font-weight:600;color:#334155;">${esc(name)}</span>
          </div>
          <div style="display:flex;align-items:center;gap:7px;">
            <span style="font-size:0.67rem;font-weight:700;background:${color}18;color:${color};border:1px solid ${color}30;border-radius:20px;padding:1px 8px;">${ofAll}%</span>
            <strong style="font-size:0.88rem;color:#1e293b;min-width:16px;text-align:right;">${count}</strong>
          </div>
        </div>
        <div style="height:9px;background:#f1f5f9;border-radius:99px;overflow:hidden;">
          <div class="hbar-fill" data-pct="${pct}" style="height:100%;width:0%;border-radius:99px;background:linear-gradient(90deg,${color}bb,${color});transition:width .85s cubic-bezier(.4,0,.2,1),box-shadow .2s;"></div>
        </div>
        <div style="display:flex;justify-content:space-between;margin-top:4px;font-size:0.67rem;color:#94a3b8;">
          <span>${count} of ${totalAll} items</span>
          <span>${pct}% of top category</span>
        </div>
      `;

      div.addEventListener("mouseenter", () => {
        div.style.background = color + "0c";
        div.style.transform = "translateX(3px)";
        const fill = div.querySelector(".hbar-fill");
        if (fill) fill.style.boxShadow = `0 0 8px 2px ${color}45`;
      });
      div.addEventListener("mouseleave", () => {
        div.style.background = "transparent";
        div.style.transform = "translateX(0)";
        const fill = div.querySelector(".hbar-fill");
        if (fill) fill.style.boxShadow = "none";
      });

      el.appendChild(div);
    });

    // Staggered bar entrance
    requestAnimationFrame(() => {
      el.querySelectorAll(".hbar-fill").forEach((fill, i) => {
        setTimeout(() => { fill.style.width = fill.dataset.pct + "%"; }, i * 65);
      });
    });
  }

  /* ────────────────────────────────────────────
     ⑩ REFRESH & THROTTLE
  ──────────────────────────────────────────── */
  function wireRefresh() {
    const btn = $("btnRefreshAll");
    if (!btn) return;
    btn.addEventListener("click", async () => {
      const last = localStorage.getItem("dashboard_last_refresh") || 0;
      const remaining = Math.ceil((CONFIG.refresh_throttle - (Date.now() - last)) / 1000);

      if (remaining > 0) {
        showToast(`Please wait ${remaining}s before refreshing again.`, "info");
        return;
      }

      localStorage.setItem("dashboard_last_refresh", Date.now());
      await fetchAllData(true);
    });
  }

  /* ────────────────────────────────────────────
     ⑪ CUSTOM TOOLTIP SYSTEM (STANDARDIZED)
  ──────────────────────────────────────────── */
  function initTooltips() {
    // Logic for tracking mouse across all canvases and showing a synced tooltip
    // Already partially implemented in widget.html structure
  }

  /* ────────────────────────────────────────────
     ⑫ UTILITIES
  ──────────────────────────────────────────── */
  function animateCount(el, target) {
    if (!el) return;
    const dur = 800, start = performance.now();
    const initVal = parseInt(el.textContent) || 0;
    (function tick(now) {
      const p = Math.min((now - start) / dur, 1);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(initVal + (target - initVal) * e);
      if (p < 1) requestAnimationFrame(tick);
    })(performance.now());
  }

  function niceMax(v) {
    if (v === 0) return 5;
    const mag = Math.pow(10, Math.floor(Math.log10(v)));
    const nice = [1, 2, 5, 10];
    for (const n of nice) if (n * mag >= v) return n * mag;
    return v;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function getStr(rec, ...keys) {
    for (const k of keys) {
      const v = rec[k];
      if (v !== undefined && v !== null && v !== "") {
        if (typeof v === "object") return String(v.display_value || v.name || v.ID || "");
        return String(v);
      }
    }
    return "";
  }

  function parseCreatorDate(str) {
    if (!str) return null;
    const mo = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
    const m = String(str).match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
    if (m && mo[m[2]] !== undefined) return new Date(+m[3], mo[m[2]], +m[1]);
    const iso = String(str).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (iso) return new Date(+iso[1], +iso[2] - 1, +iso[3]);
    const d = new Date(str); return isNaN(d) ? null : d;
  }

  function setRefreshLabel() {
    const n = new Date();
    $("lastRefreshLabel").textContent = `Updated at ${String(n.getHours()).padStart(2, "0")}:${String(n.getMinutes()).padStart(2, "0")}`;
  }

  const assignmentStatus = (r) => getStr(r, "assignment_status", "Assignment_Status", "Status") || "Unknown";
  const itemStatus = (r) => getStr(r, "item_status", "Item_Status", "Status") || "Unknown";
  const getItemTypeId = (r) => getStr(r, "Item_Type", "item_type");
  const getItemTypeName = (id) => {
    const t = state.itemTypes.find(x => String(x.ID) === id);
    return t ? getStr(t, "item_type_name", "Name") : (id || "Unknown");
  };

  function updateTrendIndicators() {
    // Mock logic or actual MoM comparison if previous data is available
  }

  function esc(s) { return s ? String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") : ""; }

  function wireQuickActions() {
    [["qa-assignments", CONFIG.urls.assignments], ["qa-items", CONFIG.urls.items], ["qa-users", CONFIG.urls.users], ["qa-itemtypes", CONFIG.urls.itemTypes]]
      .forEach(([id, url]) => { const btn = $(id); if (btn) btn.addEventListener("click", () => window.open(url, "_blank")); });
  }

  /* ────────────────────────────────────────────
     ⑬ INIT
  ──────────────────────────────────────────── */
  window.addEventListener("load", async () => {
    if (typeof ZOHO === "undefined" || typeof ZOHO.CREATOR === "undefined") return;
    wireQuickActions();
    wireRefresh();
    // Start with cached data if any
    calculateAnalytics();
    // Then sync background
    await fetchAllData();
  });

})();
