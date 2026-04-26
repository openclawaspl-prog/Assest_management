/* ================================================================
   Item Types Management Widget – main.js
   Zoho Creator Custom Widget  |  ZOHO.CREATOR.DATA API
   ================================================================ */

(function () {
  "use strict";

  /* ────────────────────────────────────────────
     ① CONFIGURATION
  ──────────────────────────────────────────── */
  const CONFIG = {
    app_name: "asset-assignment-management",
    report_name: "item_types_Report",
    form_name: "item_types",
    assignments_report: "assignments_Report",
    items_report: "items_Report",
  };

  /* ────────────────────────────────────────────
     ② STATE
  ──────────────────────────────────────────── */
  let allRecords = [];
  let filteredRecords = [];
  let colSorts = [];
  let currentPage = 1;
  let perPage = 10;
  let deleteTargetId = null;
  let deleteTargetName = "";
  let isShowingDeleted = false;
  let assignedUsersModal = null;
  let assignedUsersName = null;
  let assignedUsersList = null;
  let assignedUsersCancelBtn = null;
  let assignedUsersRemoveBtn = null;
  let pendingAssignedUsersAction = null;

  const CACHE_KEY = `cache_${CONFIG.report_name}`;
  const SYNC_KEY = `last_sync_${CONFIG.report_name}`;
  const FULL_SYNC_KEY = `full_sync_${CONFIG.report_name}`;
  const FORCE_FULL_SYNC_INTERVAL = 5 * 60 * 1000; // 5 minutes

  // Debounce timer for search
  // let searchDebounceTimer;

  // Inline Edit State
  let editingRowId = null;
  let originalRowData = {};
  let editedRowData = {};

  /* ────────────────────────────────────────────
     ③ DOM REFERENCES
  ──────────────────────────────────────────── */
  const $ = (id) => document.getElementById(id);

  const btnToggleAdd = $("btnToggleAdd");
  const btnAddIcon = $("btnAddIcon");
  const btnAddText = $("btnAddText");
  const addItemTypePanel = $("addItemTypePanel");
  const addItemTypeForm = $("addItemTypeForm");

  const searchInput = $("searchInput");
  const filterStatus = $("filterStatus");
  const filterDeleted = $("filterDeleted");
  const perPageSelect = $("perPageSelect");
  const btnRefresh = $("btnRefresh");
  // const addItemTypeForm = $("addItemTypeForm");

  const tableBody = $("tableBody");
  const tableWrapper = $("tableWrapper");
  const loadingOverlay = $("loadingOverlay");
  const emptyState = $("emptyState");
  const paginationWrapper = $("paginationWrapper");
  const pageInfo = $("pageInfo");
  const pageButtons = $("pageButtons");

  const statTotal = $("statTotal");
  const statActive = $("statActive");
  const statInactive = $("statInactive");
  const statShowing = $("statShowing");

  const deleteModal = $("deleteModal");
  const deleteUserName = $("deleteUserName");
  const confirmDelete = $("confirmDelete");
  const cancelDelete = $("cancelDelete");

  const cddDeletedTrigger = $("cdd-show-deleted-trigger");
  const cddDeletedList = $("cdd-show-deleted-list");

  const toastContainer = $("toastContainer");

  /* ────────────────────────────────────────────
     ④ TOAST NOTIFICATIONS
  ──────────────────────────────────────────── */
  function showToast(message, type = "success") {
    const icon = type === "success" ? "✓" : "✕";
    const toast = document.createElement("div");
    toast.className = `toast ${type}`;
    toast.innerHTML = `<span>${icon}</span><span>${message}</span>`;
    toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.transition = "opacity 0.4s, transform 0.4s";
      toast.style.opacity = "0";
      toast.style.transform = "translateX(120%)";
      setTimeout(() => toast.remove(), 420);
    }, 3200);
  }

  /* ────────────────────────────────────────────
     ④b FORM VALIDATION ENGINE
  ──────────────────────────────────────────── */
  const RULES = {
    item_type_name: {
      required: true,
      minLength: 2,
      maxLength: 150,
      pattern: /^[A-Za-z0-9\s]+$/,
      patternError: "Only alphabets, numbers, and spaces are allowed (no symbols).",
      label: "Item Type Name",
    },
    description: {
      required: false,
      maxLength: 2000,
      label: "Description",
    },
    status: {
      required: true,
      label: "Status",
    },
  };

  /**
   * Validate a single field value against its rule.
   * Returns an error string or null.
   */
  function validateField(fieldKey, value) {
    const rule = RULES[fieldKey];
    if (!rule) return null;

    if (rule.required && !value) return `${rule.label} is required.`;
    if (!value && !rule.required) return null;

    if (rule.minLength && value.length < rule.minLength)
      return `${rule.label} must be at least ${rule.minLength} characters.`;
    if (rule.maxLength && value.length > rule.maxLength)
      return `${rule.label} must not exceed ${rule.maxLength} characters.`;
    if (rule.pattern && !rule.pattern.test(value))
      return rule.patternError || `${rule.label} is not valid.`;

    return null;
  }

  function showFieldError(errId, inputEl, message) {
    if (inputEl) {
      inputEl.style.borderColor = "#ef4444";
      inputEl.style.boxShadow = "0 0 0 3px rgba(239,68,68,0.12)";
    }
    let errEl = document.getElementById(errId);
    if (!errEl) {
      errEl = document.createElement("p");
      errEl.id = errId;
      errEl.style.cssText = "color:#ef4444;font-size:0.78rem;font-weight:500;margin-top:4px;display:flex;align-items:center;gap:4px;";
      if (inputEl && inputEl.parentElement)
        inputEl.parentElement.appendChild(errEl);
    }
    errEl.innerHTML = `<span>⚠</span> ${message}`;
  }

  function clearFieldError(errId, inputEl) {
    if (inputEl) {
      inputEl.style.borderColor = "";
      inputEl.style.boxShadow = "";
    }
    const errEl = document.getElementById(errId);
    if (errEl) errEl.remove();
  }

  function clearAllErrors(prefix) {
    ["item_type_name", "description", "status"].forEach((key) => {
      const inputEl = document.getElementById(`${prefix}${key}`);
      clearFieldError(`err_${prefix}${key}`, inputEl);
    });
  }

  function validateForm(prefix) {
    const nameEl = document.getElementById(`${prefix}item_type_name`);
    const descEl = document.getElementById(`${prefix}description`);
    const statusEl = document.querySelector(`input[name="${prefix}status"]:checked`);

    let valid = true;

    const nameErr = validateField("item_type_name", (nameEl ? nameEl.value.trim() : ""));
    if (nameErr) { showFieldError(`err_${prefix}item_type_name`, nameEl, nameErr); valid = false; }
    else { clearFieldError(`err_${prefix}item_type_name`, nameEl); }

    const descErr = validateField("description", (descEl ? descEl.value.trim() : ""));
    if (descErr) { showFieldError(`err_${prefix}description`, descEl, descErr); valid = false; }
    else { clearFieldError(`err_${prefix}description`, descEl); }

    if (!statusEl) {
      const radioGroup = document.querySelector(`input[name="${prefix}status"]`);
      const radioWrap = radioGroup ? radioGroup.closest(".flex") : null;
      showFieldError(`err_${prefix}status`, null, "Please select a Status.");
      if (radioWrap) {
        let errEl = document.getElementById(`err_${prefix}status`);
        if (errEl && radioWrap.parentElement) radioWrap.parentElement.appendChild(errEl);
      }
      valid = false;
    } else {
      clearFieldError(`err_${prefix}status`, null);
    }

    return valid;
  }

  function attachLiveClear(prefix) {
    const nameEl = document.getElementById(`${prefix}item_type_name`);
    const descEl = document.getElementById(`${prefix}description`);

    nameEl && nameEl.addEventListener("input", () => clearFieldError(`err_${prefix}item_type_name`, nameEl));
    descEl && descEl.addEventListener("input", () => clearFieldError(`err_${prefix}description`, descEl));

    document.querySelectorAll(`input[name="${prefix}status"]`).forEach((r) =>
      r.addEventListener("change", () => clearFieldError(`err_${prefix}status`, null))
    );
  }

  /* ────────────────────────────────────────────
     ⑤ LOADING STATE
  ──────────────────────────────────────────── */
  function setLoading(state) {
    loadingOverlay.classList.toggle("hidden", !state);
    tableWrapper.classList.toggle("hidden", state);
    emptyState.classList.add("hidden");
    paginationWrapper.classList.toggle("hidden", state);
  }

  /* ────────────────────────────────────────────
     ⑥ ADD PANEL TOGGLE
  ──────────────────────────────────────────── */
  let panelOpen = false;
  btnToggleAdd.addEventListener("click", () => {
    panelOpen = !panelOpen;
    addItemTypePanel.classList.toggle("open", panelOpen);
    btnAddIcon.textContent = panelOpen ? "✕" : "＋";
    btnAddText.textContent = panelOpen ? "Close Panel" : "Add Item Type";
  });

  /* ────────────────────────────────────────────
     ⑦ FETCH ALL RECORDS
  ──────────────────────────────────────────── */
  /* ────────────────────────────────────────────
     ⑦ FETCH / SYNC RECORDS (Delta Fetching & Caching)
  ──────────────────────────────────────────── */
  function loadFromCache() {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) {
        allRecords = JSON.parse(cached);
        console.log(`📦 Loaded ${allRecords.length} item types from cache.`);
        applyFiltersAndRender();
      }
    } catch (e) {
      console.warn("Cache load failed:", e);
    }
  }

  async function fetchAllRecords(isManual = false) {
    const lastFullSync = localStorage.getItem(FULL_SYNC_KEY);
    const nowTs = Date.now();
    const shouldForceFull = !lastFullSync || (nowTs - parseInt(lastFullSync, 10) > FORCE_FULL_SYNC_INTERVAL);

    if (isManual || shouldForceFull) {
      console.log("🔄 Performing full sync (Manual or Periodic) for Item Types...");
      localStorage.removeItem(CACHE_KEY);
      localStorage.removeItem(SYNC_KEY);
      localStorage.setItem(FULL_SYNC_KEY, nowTs.toString());
      allRecords = [];
    }

    if (!isManual && allRecords.length === 0) setLoading(true);
    try {
      const lastSync = localStorage.getItem(SYNC_KEY);
      let hasMore = true;
      let cursor = undefined;
      let newBatchCount = 0;

      const recordMap = new Map(allRecords.map(r => [r.ID, r]));

      while (hasMore) {
        let criteria = isShowingDeleted ? '(Delete_Flag == "true")' : '(Delete_Flag == "false")';
        // if (lastSync) {
        //   const d = new Date(lastSync.replace(" ", "T"));
        //   const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        //   const day = String(d.getDate()).padStart(2, "0");
        //   const month = months[d.getMonth()];
        //   const year = d.getFullYear();
        //   let hours = d.getHours();
        //   const minutes = String(d.getMinutes()).padStart(2, "0");
        //   const seconds = String(d.getSeconds()).padStart(2, "0");
        //   const ampm = hours >= 12 ? "PM" : "AM";
        //   hours = hours % 12 || 12;
        //   const formatted = `${day}-${month}-${year} ${String(hours).padStart(2, "0")}:${minutes}:${seconds} ${ampm}`;
        //   criteria = `(${criteria} && (Modified_Time > "${formatted}"))`;
        // }

        const params = {
          app_name: CONFIG.app_name,
          report_name: CONFIG.report_name,
          max_records: 200,
          criteria: criteria
        };
        if (cursor) params.record_cursor = cursor;

        let data = [];
        try {
          const response = await ZOHO.CREATOR.DATA.getRecords(params);
          data = (response && response.data) ? response.data : [];
          if (response && response.record_cursor && data.length === 200) {
            cursor = response.record_cursor;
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
          newBatchCount++;
        });
      }

      allRecords = Array.from(recordMap.values());
      localStorage.setItem(CACHE_KEY, JSON.stringify(allRecords));

      const now = new Date();
      now.setSeconds(now.getSeconds() - 1);
      const syncStr = now.toISOString().replace('T', ' ').slice(0, 19);
      localStorage.setItem(SYNC_KEY, syncStr);

      console.log(`✅ Item Types Sync complete. ${newBatchCount} records updated.`);
      applyFiltersAndRender();
      setLoading(false);
    } catch (err) {
      console.warn("Sync warning (Item Types):", err);
      setLoading(false);
      applyFiltersAndRender();
    }
  }

  /* ────────────────────────────────────────────
     ⑧ FILTER · SEARCH · SORT
  ──────────────────────────────────────────── */
  function isDeleted(record) {
    return Array.isArray(record.Delete_Flag) && record.Delete_Flag.includes("true");
  }

  function applyFiltersAndRender() {
    const searchText = searchInput.value.trim().toLowerCase();
    const statusVal = filterStatus.value;

    // Step 0 - Filter soft deleted from memory
    let result = allRecords.filter(r => {
      const deleted = isDeleted(r);
      return isShowingDeleted ? deleted : !deleted;
    });

    // Step 1 – Status filter
    result = result.filter((r) => {
      const rStatus = r.Status || r.status || "";
      if (!statusVal) return true;
      return rStatus.toLowerCase() === statusVal.toLowerCase();
    });

    if (searchText) {
      result = result.filter((r) => {
        const haystack = [
          r.item_type_name || "",
          r.description || "",
          r.Item_Type_Code || "",
          r.Status || r.status || "",
        ].join(" ").toLowerCase();
        return haystack.includes(searchText);
      });
    }

    const activeSorts = colSorts.length > 0 ? colSorts : ["created_desc"];

    result.sort((a, b) => {
      for (const sortKey of activeSorts) {
        let cmp = 0;
        switch (sortKey) {
          case "created_desc":
            cmp = new Date(b.Added_Time || 0) - new Date(a.Added_Time || 0);
            break;
          case "created_asc":
            cmp = new Date(a.Added_Time || 0) - new Date(b.Added_Time || 0);
            break;
          case "name_asc":
            cmp = (a.item_type_name || "").localeCompare(b.item_type_name || "");
            break;
          case "name_desc":
            cmp = (b.item_type_name || "").localeCompare(a.item_type_name || "");
            break;
          case "description_asc":
            cmp = (a.description || "").localeCompare(b.description || "");
            break;
          case "description_desc":
            cmp = (b.description || "").localeCompare(a.description || "");
            break;
          case "status_asc":
            cmp = String(a.Status || a.status || "").localeCompare(String(b.Status || b.status || ""));
            break;
          case "status_desc":
            cmp = String(b.Status || b.status || "").localeCompare(String(a.Status || a.status || ""));
            break;
          case "code_asc":
            cmp = String(a.Item_Type_Code || "").localeCompare(String(b.Item_Type_Code || ""));
            break;
          case "code_desc":
            cmp = String(b.Item_Type_Code || "").localeCompare(String(a.Item_Type_Code || ""));
            break;
          default:
            cmp = 0;
        }
        if (cmp !== 0) return cmp;
      }
      return 0;
    });

    filteredRecords = result;
    currentPage = 1;
    updateStats();
    syncInlineSortButtons();
    renderTable();
    renderPagination();
  }

  function syncInlineSortButtons() {
    document.querySelectorAll('.inline-sort-btn[data-inline-sort]').forEach((btn) => {
      btn.classList.toggle('active', colSorts.includes(btn.dataset.inlineSort));
    });
  }

  function initInlineSortControls() {
    document.querySelectorAll('.inline-sort-btn[data-inline-sort]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const sortKey = btn.dataset.inlineSort;
        const sortPrefix = `${sortKey.split('_')[0]}_`;
        const existingIdx = colSorts.findIndex((s) => s.startsWith(sortPrefix));

        if (existingIdx !== -1) {
          if (colSorts[existingIdx] === sortKey) {
            colSorts.splice(existingIdx, 1);
          } else {
            colSorts[existingIdx] = sortKey;
          }
        } else {
          colSorts.push(sortKey);
        }

        applyFiltersAndRender();
      });
    });
  }

  /* ────────────────────────────────────────────
     ⑨ STATS
  ──────────────────────────────────────────── */
  function updateStats() {
    const totalAll = allRecords.length;
    const activeAll = allRecords.filter((r) => (r.Status || r.status) === "Active").length;
    const inactiveAll = allRecords.filter((r) => (r.Status || r.status) === "Inactive").length;

    statTotal.textContent = totalAll;
    statActive.textContent = activeAll;
    statInactive.textContent = inactiveAll;
    statShowing.textContent = filteredRecords.length;
  }

  /* ────────────────────────────────────────────
     ⑩ RENDER TABLE
  ──────────────────────────────────────────── */
  function renderTable() {
    setLoading(false);
    tableBody.innerHTML = "";

    const start = (currentPage - 1) * perPage;
    const end = start + perPage;
    const pageData = filteredRecords.slice(start, end);

    if (pageData.length === 0) {
      tableWrapper.classList.add("hidden");
      emptyState.classList.remove("hidden");
      pageInfo.textContent = "";
      return;
    }

    emptyState.classList.add("hidden");
    tableWrapper.classList.remove("hidden");

    pageData.forEach((record, idx) => {
      const rowNum = start + idx + 1;
      const recStatus = record.Status || record.status || "";
      const isActive = recStatus.toLowerCase() === "active";
      const badgeClass = isActive ? "badge-active" : "badge-inactive";
      const statusLabel = recStatus || "—";
      const createdDate = record.Added_Time ? formatDate(record.Added_Time) : "—";
      const isEditing = record.ID === editingRowId;

      const tr = document.createElement("tr");
      tr.className = `data-row border-b border-slate-100 ${isEditing ? "editing-row" : ""}`;

      if (isEditing) {
        tr.innerHTML = `
          <td class="px-5 py-3.5 text-slate-400 text-sm">${rowNum}</td>
          <td class="px-5 py-3.5"><input type="text" class="row-edit-input" data-field="item_type_name" value="${escapeHtml(editedRowData.item_type_name || "")}"></td>
          <td class="px-5 py-3.5"><textarea class="row-edit-input" data-field="description">${escapeHtml(editedRowData.description || "")}</textarea></td>
          <td class="px-5 py-3.5">
            <span class="px-3 py-1 rounded-full text-xs font-semibold ${badgeClass} cursor-pointer btn-toggle-status" data-id="${record.ID}" data-status="${escapeHtml(recStatus)}">${statusLabel}</span>
          </td>
          <td class="px-5 py-3.5 text-slate-600"><input type="text" class="row-edit-input" data-field="Item_Type_Code" value="${escapeHtml(editedRowData.Item_Type_Code || "")}"></td>
          <td class="px-5 py-3.5 text-slate-400 text-sm">${createdDate}</td>
          <td class="px-5 py-3.5 text-right w-[160px]">
            <div class="flex items-center justify-end gap-2">
              <button class="btn-save-row">Save</button>
              <button class="btn-cancel-row bg-red-400 text-white hover:bg-red-500 px-3 py-1 rounded font-semibold text-xs transition-colors">
                Cancel
              </button>
            </div>
          </td>
        `;
      } else {
        tr.innerHTML = `
          <td class="px-5 py-3.5 text-slate-400 text-sm">${rowNum}</td>
          <td class="px-5 py-3.5 font-semibold text-slate-800 editable-cell cursor-pointer hover:bg-slate-50 transition-colors" data-id="${record.ID}">${escapeHtml(record.item_type_name || "—")}</td>
          <td class="px-5 py-3.5 text-slate-600 editable-cell cursor-pointer hover:bg-slate-50 transition-colors" data-id="${record.ID}">${escapeHtml(record.description || "—")}</td>
          <td class="px-5 py-3.5">
            <span class="px-3 py-1 rounded-full text-xs font-semibold ${badgeClass} cursor-pointer btn-toggle-status" data-id="${record.ID}" data-status="${escapeHtml(recStatus)}">${statusLabel}</span>
          </td>
          <td class="px-5 py-3.5 text-slate-600 editable-cell cursor-pointer hover:bg-slate-50 transition-colors" data-id="${record.ID}">${escapeHtml(record.Item_Type_Code || "—")}</td>
          <td class="px-5 py-3.5 text-slate-400 text-sm">${createdDate}</td>
          <td class="px-5 py-3.5 text-right w-[160px]">
            <div class="flex items-center justify-end gap-2">
              ${isShowingDeleted
            ? `<button class="btn-restore-row" data-id="${record.ID}" data-name="${escapeHtml(record.item_type_name || "")}">RESTORE</button>`
            : `<button class="btn-delete-row bg-rose-50 text-rose-500 hover:bg-rose-100 hover:text-rose-600 px-3 py-1 rounded font-semibold text-xs transition-colors" data-id="${record.ID}" data-name="${escapeHtml(record.item_type_name || "")}">DELETE</button>`
          }
            </div>
          </td>
        `;
      }

      tableBody.appendChild(tr);

      if (isEditing) {
        tr.querySelectorAll(".row-edit-input").forEach((input) => {
          input.addEventListener("input", (e) => {
            editedRowData[e.target.dataset.field] = e.target.value;
          });
          input.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && e.target.tagName !== "TEXTAREA") saveEditedRow();
            if (e.key === "Escape") cancelEditMode();
          });
        });

        const saveBtn = tr.querySelector(".btn-save-row");
        if (saveBtn) saveBtn.addEventListener("click", () => saveEditedRow());

        const cancelBtn = tr.querySelector(".btn-cancel-row");
        if (cancelBtn) cancelBtn.addEventListener("click", () => cancelEditMode());
      } else {
        tr.querySelectorAll(".editable-cell").forEach((cell) => {
          cell.addEventListener("click", () => startInlineEdit(record));
        });
      }

      const statusBtn = tr.querySelector(".btn-toggle-status");
      if (statusBtn) statusBtn.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        const liveStatus = statusBtn.getAttribute("data-status");
        toggleStatus(record.ID, recStatus);
      });

      const delBtn = tr.querySelector(".btn-delete-row");
      if (delBtn) delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openDeleteModal(record.ID, record.item_type_name);
      });

      const restoreBtn = tr.querySelector(".btn-restore-row");
      if (restoreBtn) restoreBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        restoreRecord(record.ID, record.item_type_name);
      });
    });

    pageInfo.textContent = `Showing ${start + 1}–${Math.min(end, filteredRecords.length)} of ${filteredRecords.length} item types`;
  }

  /* ────────────────────────────────────────────
     ⑪ PAGINATION
  ──────────────────────────────────────────── */
  function renderPagination() {
    pageButtons.innerHTML = "";
    const totalPages = Math.ceil(filteredRecords.length / perPage);
    if (totalPages <= 1) return;

    const makeBtn = (label, page, isActive, disabled) => {
      const btn = document.createElement("button");
      btn.className = `page-btn${isActive ? " active" : ""}`;
      btn.textContent = label;
      btn.disabled = disabled;
      if (!disabled && !isActive) {
        btn.addEventListener("click", () => {
          currentPage = page;
          renderTable();
          renderPagination();
          window.scrollTo({ top: 0, behavior: "smooth" });
        });
      }
      return btn;
    };

    pageButtons.appendChild(makeBtn("‹ Prev", currentPage - 1, false, currentPage === 1));

    const pages = getPagesWithEllipsis(currentPage, totalPages);
    pages.forEach((p) => {
      if (p === "…") {
        const span = document.createElement("span");
        span.className = "page-btn";
        span.textContent = "…";
        span.style.cursor = "default";
        pageButtons.appendChild(span);
      } else {
        pageButtons.appendChild(makeBtn(p, p, p === currentPage, false));
      }
    });

    pageButtons.appendChild(makeBtn("Next ›", currentPage + 1, false, currentPage === totalPages));
  }

  function getPagesWithEllipsis(cur, total) {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    if (cur <= 4) return [1, 2, 3, 4, 5, "…", total];
    if (cur >= total - 3) return [1, "…", total - 4, total - 3, total - 2, total - 1, total];
    return [1, "…", cur - 1, cur, cur + 1, "…", total];
  }

  /* ────────────────────────────────────────────
     ⑫ ADD RECORD
  ──────────────────────────────────────────── */
  attachLiveClear("f_");
  attachLiveClear("e_");

  addItemTypeForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    if (!validateForm("f_")) {
      showToast("Please fix the errors below.", "error");
      return;
    }

    const item_type_name = $("f_item_type_name").value.trim();
    const description = $("f_description").value.trim();
    const statusEl = document.querySelector('input[name="f_status"]:checked');
    const status = statusEl ? statusEl.value : "";
    const code = $("f_item_type_code") ? $("f_item_type_code").value.trim() : "";

    try {
      await ZOHO.CREATOR.DATA.addRecords({
        app_name: CONFIG.app_name,
        form_name: CONFIG.form_name,
        payload: {
          data: {
            item_type_name: item_type_name,
            description: description,
            Status: status,
            status: status,
            Item_Type_Code: code,
            Delete_Flag: ["false"]
          }
        },
      });

      showToast("Item Type added successfully! 🎉");
      addItemTypeForm.reset();
      clearAllErrors("f_");

      panelOpen = false;
      addItemTypePanel.classList.remove("open");
      btnAddIcon.textContent = "＋";
      btnAddText.textContent = "Add Item Type";

      await fetchAllRecords();
    } catch (err) {
      console.error("Add record error:", err);
      showToast("Failed to add Item Type. Please try again.", "error");
    }
  });

  /* ────────────────────────────────────────────
     ⑬ INLINE EDITING LOGIC
  ──────────────────────────────────────────── */
  function startInlineEdit(record) {
    editingRowId = record.ID;
    originalRowData = { ...record };
    editedRowData = { ...record };
    renderTable();

    setTimeout(() => {
      const firstInput = tableBody.querySelector('.row-edit-input');
      if (firstInput) firstInput.focus();
    }, 0);
  }

  function cancelEditMode() {
    editingRowId = null;
    editedRowData = {};
    originalRowData = {};
    renderTable();
  }

  async function saveEditedRow() {
    if (!editingRowId) return;

    const name = (editedRowData.item_type_name || "").trim();
    const description = (editedRowData.description || "").trim();

    if (!name.length) return showToast("Item Type Name is required", "error");

    setLoading(true);
    try {
      await ZOHO.CREATOR.DATA.updateRecordById({
        app_name: CONFIG.app_name,
        report_name: CONFIG.report_name,
        id: editingRowId,
        payload: {
          data: {
            item_type_name: name,
            description: description,
            Item_Type_Code: editedRowData.Item_Type_Code
          }
        },
      });

      showToast("Row updated successfully! ✓");
      editingRowId = null;
      await fetchAllRecords();
    } catch (err) {
      console.error("Save row error:", err);
      showToast("Failed to save row.", "error");
      setLoading(false);
    }
  }

  /* ────────────────────────────────────────────
     SHARED HELPERS (used by toggleStatus & delete safeguard)
  ──────────────────────────────────────────── */
  function getLookupId(value) {
    if (!value) return "";
    if (typeof value === "object") return String(value.ID || "");
    return String(value);
  }

  function getLookupLabel(value) {
    if (!value) return "";
    if (typeof value === "object") {
      return String(value.display_value || value.user_name || value.name || value.ID || "").trim();
    }
    return String(value).trim();
  }

  async function getAssignmentsForItemType(itemTypeId) {
    const itemsRes = await ZOHO.CREATOR.DATA.getRecords({
      app_name: CONFIG.app_name,
      report_name: CONFIG.items_report,
      criteria: `(Item_Type == ${itemTypeId} && Delete_Flag == "false")`,
      max_records: 200
    });

    const typeItems = itemsRes?.data || [];
    console.log(`Found ${typeItems.length} items for type ${itemTypeId}`);
    if (!typeItems.length) return { assignments: [], users: [] };

    const itemIds = new Set(typeItems.map((item) => String(item.ID)));

    const assignmentsRes = await ZOHO.CREATOR.DATA.getRecords({
      app_name: CONFIG.app_name,
      report_name: CONFIG.assignments_report,
      max_records: 200
    });

    const allAssignments = assignmentsRes?.data || [];
    console.log(`Found ${allAssignments.length} total assignments`);

    const assignedAssignments = allAssignments.filter((rec) => {
      const status = String(rec.assignment_status || rec.Assignment_Status || rec.Status || "").toLowerCase();
      return status === "assigned";
    });
    console.log(`Found ${assignedAssignments.length} assigned assignments`);

    const matchedAssignments = assignedAssignments.filter((rec) => {
      const itemLookup = rec.Item || rec.item || rec.Items || rec.items || rec.Item_ID || rec.item_id;
      const assignedItemId = getLookupId(itemLookup);
      return assignedItemId && itemIds.has(assignedItemId);
    });
    console.log(`Found ${matchedAssignments.length} assignments for this item type`);

    const users = [];
    const userSet = new Set();
    matchedAssignments.forEach((rec) => {
      const userLookup = rec.Assigned_User || rec.assigned_user || rec.User || rec.user;
      const userName = getLookupLabel(userLookup);
      if (userName && !userSet.has(userName)) {
        userSet.add(userName);
        users.push(userName);
      }
    });

    return { assignments: matchedAssignments, users };
  }

  async function toggleStatus(recordId, currentStatus) {
    const newStatus = (currentStatus || "").toLowerCase() === "active" ? "Inactive" : "Active";

    // getAssignmentsForItemType is now at outer scope

    async function removeAssignedProductsAndDeactivate(itemTypeName, assignments) {
      setLoading(true);
      try {
        // Get current date in Creator format (DD-MMM-YYYY)
        const now = new Date();
        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const todayCreatorFmt = `${String(now.getDate()).padStart(2, '0')}-${months[now.getMonth()]}-${now.getFullYear()}`;

        for (const rec of assignments) {
           const r1 = await ZOHO.CREATOR.DATA.updateRecordById({
            app_name: CONFIG.app_name,
            report_name: CONFIG.assignments_report,
            id: rec.ID,
            payload: {
              data: {
                assignment_status: "Returned",
                return_date: todayCreatorFmt
              }
            },
          });
        console.log("r1:-gvhgvhguvuhbihbu ")
        
        console.log("r1:-   ",r1)

        }

        const r2 = await ZOHO.CREATOR.DATA.updateRecordById({
          app_name: CONFIG.app_name,
          report_name: CONFIG.report_name,
          id: recordId,
          payload: {
            data: {
              Status: "Inactive"
            }
          },
        });
        console.log("r1:-gvhgvhguvuhblllllllllllllllllllllllllllllllllihbu ")

        console.log("Deactivation resul:-   ", r2);
        showToast(`✓ Inactivated "${itemTypeName}" and returned ${assignments.length} item(s) with today's date.`);
        await fetchAllRecords();
      } catch (err) {
        console.error("Remove assignments and deactivate error:", err);
        showToast("Failed to remove assigned product from user.", "error");
        setLoading(false);
      }
    }

    // ── SAFEGUARD: Prevent Inactive if item type is assigned ──
    if (newStatus === "Inactive") {
      setLoading(true);
      try {
        const assignedData = await getAssignmentsForItemType(recordId);
        console.log("Assignments found:", assignedData.assignments.length);
        if (assignedData && assignedData.assignments && assignedData.assignments.length > 0) {
          const rec = allRecords.find(r => r.ID === recordId);
          const name = rec ? (rec.item_type_name || "this item type") : "this item type";
          setLoading(false);
          openAssignedUsersModal(name, assignedData.users, async () => {
            await removeAssignedProductsAndDeactivate(name, assignedData.assignments);
          });
          return;
        }
        setLoading(false);
      } catch (err) {
        console.warn("Assignment check failed:", err);
        setLoading(false);
        showToast("Error checking assignments. Please try again.", "error");
        return;
      }
    }

    setLoading(true);
    try {
      await ZOHO.CREATOR.DATA.updateRecordById({
        app_name: CONFIG.app_name,
        report_name: CONFIG.report_name,
        id: recordId,
        payload: {
          data: {
            Status: newStatus,
            status: newStatus
          }
        },
      });

      // ✅ ADD THESE 3 LINES
      allRecords = allRecords.map(r =>
        r.ID === recordId ? { ...r, Status: newStatus, status: newStatus } : r
      );
      localStorage.setItem(CACHE_KEY, JSON.stringify(allRecords));

      showToast(`Status updated to ${newStatus}`);
      await fetchAllRecords();
    } catch (err) {
      console.error("Toggle status err:", err);
      showToast("Failed to update status", "error");
      setLoading(false);
    }
  }

  function ensureAssignedUsersModal() {
    // Remove old modal if exists to ensure fresh initialization
    const oldModal = document.getElementById("assignedUsersModal");
    if (oldModal) oldModal.remove();

    assignedUsersModal = document.createElement("div");
    assignedUsersModal.id = "assignedUsersModal";
    assignedUsersModal.className = "hidden fixed inset-0 z-[1100] flex items-center justify-center bg-black/40 p-4";
    assignedUsersModal.innerHTML = `
      <div class="bg-white rounded-2xl w-full max-w-xl shadow-2xl border border-slate-200 overflow-hidden">
        <div class="px-6 py-4 border-b border-slate-100">
          <h3 class="text-lg font-bold text-slate-800">Assigned Users Found</h3>
          <p class="text-sm text-slate-500 mt-1">This item type is currently assigned to users.</p>
        </div>
        <div class="px-6 py-4 space-y-3">
          <p class="text-sm text-slate-700">Item Type: <span id="assignedUsersItemTypeName" class="font-semibold text-slate-900"></span></p>
          <div>
            <p class="text-sm font-semibold text-slate-700 mb-2">Users with assigned products:</p>
            <ul id="assignedUsersList" class="list-disc pl-5 text-sm text-slate-700 max-h-48 overflow-auto space-y-1"></ul>
          </div>
        </div>
        <div class="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2">
          <button id="assignedUsersCancelBtn" class="px-4 py-2 rounded-lg text-sm font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors">Cancel</button>
          <button id="assignedUsersRemoveBtn" class="px-4 py-2 rounded-lg text-sm font-semibold bg-rose-600 text-white hover:bg-rose-700 transition-colors">Remove Assigned Product From User</button>
        </div>
      </div>
    `;

    document.body.appendChild(assignedUsersModal);

    assignedUsersName = document.getElementById("assignedUsersItemTypeName");
    assignedUsersList = document.getElementById("assignedUsersList");
    assignedUsersCancelBtn = document.getElementById("assignedUsersCancelBtn");
    assignedUsersRemoveBtn = document.getElementById("assignedUsersRemoveBtn");

    assignedUsersCancelBtn.addEventListener("click", closeAssignedUsersModal);
    assignedUsersModal.addEventListener("click", (e) => {
      if (e.target === assignedUsersModal) closeAssignedUsersModal();
    });

    assignedUsersRemoveBtn.addEventListener("click", async () => {
      if (!pendingAssignedUsersAction) {
        closeAssignedUsersModal();
        return;
      }

      const runAction = pendingAssignedUsersAction;
      closeAssignedUsersModal();
      await runAction();
    });
  }

  function openAssignedUsersModal(itemTypeName, users, onConfirmRemove) {
    ensureAssignedUsersModal();
    pendingAssignedUsersAction = onConfirmRemove;

    if (assignedUsersName) {
      assignedUsersName.textContent = itemTypeName || "this item type";
    }

    if (assignedUsersList) {
      assignedUsersList.innerHTML = "";
      if (!users || !users.length) {
        const li = document.createElement("li");
        li.textContent = "Unknown user";
        assignedUsersList.appendChild(li);
      } else {
        users.forEach((user) => {
          const li = document.createElement("li");
          li.textContent = user;
          assignedUsersList.appendChild(li);
        });
      }
    }

    assignedUsersModal.classList.remove("hidden");
  }

  function closeAssignedUsersModal() {
    if (!assignedUsersModal) return;
    assignedUsersModal.classList.add("hidden");
    pendingAssignedUsersAction = null;
  }

  // Global ESC listener
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && editingRowId) {
      cancelEditMode();
    }
  });

  /* ────────────────────────────────────────────
     ⑭ DELETE MODAL
  ──────────────────────────────────────────── */
  function openDeleteModal(id, name) {
    deleteTargetId = id;
    deleteTargetName = name;
    deleteUserName.textContent = name || "this item type";
    deleteModal.classList.remove("hidden");
  }

  function closeDeleteModalFn() {
    deleteModal.classList.add("hidden");
    deleteTargetId = null;
  }

  cancelDelete.addEventListener("click", closeDeleteModalFn);
  deleteModal.addEventListener("click", (e) => { if (e.target === deleteModal) closeDeleteModalFn(); });

  confirmDelete.addEventListener("click", async () => {
    if (!deleteTargetId) return;

    // ── SAFEGUARD: Block delete if item type has active assignments ──
    try {
      setLoading(true);
      const assignedData = await getAssignmentsForItemType(deleteTargetId);
      setLoading(false);
      if (assignedData && assignedData.assignments && assignedData.assignments.length > 0) {
        const userNames = assignedData.users.length
          ? assignedData.users.join(", ")
          : `${assignedData.assignments.length} user(s)`;
        showToast(`Cannot delete "${deleteTargetName}". This item type has active assignments to: ${userNames}. Return all items first.`, "error");
        closeDeleteModalFn();
        return;
      }
    } catch (err) {
      console.warn("Assignment check on delete failed:", err);
      setLoading(false);
      showToast("Error checking assignments. Please try again.", "error");
      closeDeleteModalFn();
      return;
    }

    // Optimistic UI update
    const row = document.querySelector(`.btn-delete-row[data-id="${deleteTargetId}"]`)?.closest("tr");
    if (row) row.classList.add("fade-out");

    setTimeout(async () => {
      try {
        await ZOHO.CREATOR.DATA.updateRecordById({
          app_name: CONFIG.app_name,
          report_name: CONFIG.report_name,
          id: deleteTargetId,
          payload: {
            data: { Delete_Flag: ["true"] }
          }
        });

        // Update memory immediately
        allRecords = allRecords.map(r => r.ID === deleteTargetId ? { ...r, Delete_Flag: ["true"] } : r);
        localStorage.setItem(CACHE_KEY, JSON.stringify(allRecords));

        showToast(`"${deleteTargetName}" deleted.`);
        closeDeleteModalFn();
        applyFiltersAndRender();
      } catch (err) {
        console.error("Delete record error:", err);
        showToast("Failed to delete record.", "error");
        if (row) row.classList.remove("fade-out");
        closeDeleteModalFn();
      }
    }, 400);
  });

  async function restoreRecord(id, name) {
    const row = document.querySelector(`.btn-restore-row[data-id="${id}"]`)?.closest("tr");
    if (row) row.classList.add("fade-out");

    setTimeout(async () => {
      try {
        await ZOHO.CREATOR.DATA.updateRecordById({
          app_name: CONFIG.app_name,
          report_name: CONFIG.report_name,
          id: id,
          payload: {
            data: { Delete_Flag: ["false"] }
          }
        });

        // Update memory immediately
        allRecords = allRecords.map(r => r.ID === id ? { ...r, Delete_Flag: ["false"] } : r);
        localStorage.setItem(CACHE_KEY, JSON.stringify(allRecords));

        showToast(`"${name}" restored.`);
        applyFiltersAndRender();
      } catch (err) {
        console.error("Restore record error:", err);
        showToast("Failed to restore.", "error");
        if (row) row.classList.remove("fade-out");
      }
    }, 400);
  }

  /* ────────────────────────────────────────────
     ⑮ EVENT LISTENERS – Controls
  ──────────────────────────────────────────── */
  let searchDebounceTimer;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(applyFiltersAndRender, 280);
  });

  filterStatus.addEventListener("change", applyFiltersAndRender);
  initInlineSortControls();

  perPageSelect.addEventListener("change", () => {
    perPage = parseInt(perPageSelect.value, 10);
    currentPage = 1;
    renderTable();
    renderPagination();
  });

  filterDeleted.addEventListener("change", () => {
    isShowingDeleted = filterDeleted.value === "true";
    fetchAllRecords();
  });

  // REFRESH THROTTLE
  let isRefreshing = false;
  btnRefresh.addEventListener("click", () => {
    if (isRefreshing) return;
    isRefreshing = true;
    btnRefresh.classList.add("opacity-50", "cursor-not-allowed");
    fetchAllRecords(true).finally(() => {
      setTimeout(() => {
        isRefreshing = false;
        btnRefresh.classList.remove("opacity-50", "cursor-not-allowed");
      }, 1200);
    });
  });

  /* ────────────────────────────────────────────
     ⑯ HELPERS
  ──────────────────────────────────────────── */
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatDate(dateStr) {
    if (!dateStr) return "—";
    try {
      const d = new Date(dateStr);
      return d.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      }) + " " + d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
    } catch (_) {
      return dateStr;
    }
  }

  /* ────────────────────────────────────────────
     ⑰ INIT
  ──────────────────────────────────────────── */
  function showInitError(message) {
    setLoading(false);
    const banner = document.createElement("div");
    banner.style.cssText = [
      "position:fixed", "top:16px", "left:50%", "transform:translateX(-50%)",
      "background:#fff", "border:1.5px solid #fecdd3", "border-radius:12px",
      "padding:16px 24px", "box-shadow:0 8px 32px rgba(0,0,0,0.12)",
      "z-index:999", "max-width:480px", "width:90%", "text-align:center",
      "font-size:0.9rem", "color:#be123c", "font-weight:500",
    ].join(";");
    banner.innerHTML = `
      <div style="font-size:1.8rem;margin-bottom:8px;">⚠️</div>
      <strong style="display:block;margin-bottom:6px;font-size:1rem;color:#9f1239;">Initialization Failed</strong>
      <span style="color:#64748b;font-size:0.85rem;">${message}</span>
    `;
    document.body.appendChild(banner);
    showToast("Initialization failed.", "error");
  }

  window.addEventListener("load", function () {
    if (typeof ZOHO === "undefined" || typeof ZOHO.CREATOR === "undefined") {
      console.error("ZOHO SDK not found – ensure widget-sdk.js is loaded.");
      showInitError(
        "ZOHO SDK not found. The <code>widget-sdk.js</code> file may be missing or failed to parse."
      );
      return;
    }

    console.log("✅ ZOHO SDK loaded. Waiting for Creator handshake…");

    // 1. Initial render from cache
    loadFromCache();

    // 2. Background sync
    fetchAllRecords();
  });

})();
