/* ================================================================
   Users Management Widget – main.js
   Zoho Creator Custom Widget  |  ZOHO.CREATOR.DATA API
   ================================================================ */

(function () {
  "use strict";

  /* ────────────────────────────────────────────
     ① CONFIGURATION  ← update app_name here
  ──────────────────────────────────────────── */
  const CONFIG = {
    app_name: "asset-assignment-management",   // ← Replace with your Zoho Creator app link name
    report_name: "users_Report",
    form_name: "users",
    assignments_report: "assignments_Report",
    items_report: "items_Report",
    item_types_report: "item_types_Report",
  };

  /* ────────────────────────────────────────────
     ② STATE
  ──────────────────────────────────────────── */
  let allRecords = [];   // full dataset
  let filteredRecords = [];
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
  let colSorts = [];  // Track active column sorts for inline buttons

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
  const addUserPanel = $("addUserPanel");
  const addUserForm = $("addUserForm");

  const searchInput = $("searchInput");
  const filterStatus = $("filterStatus");
  const sortSelect = $("sortSelect");
  const perPageSelect = $("perPageSelect");
  const btnRefresh = $("btnRefresh");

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
    user_name: {
      required: true,
      minLength: 2,
      maxLength: 80,
      pattern: /^[A-Za-z\s]+$/,
      patternError: "Only alphabets and spaces are allowed.",
      label: "User Name",
    },
    email: {
      required: true,
      pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
      label: "Email",
    },
    contact_number: {
      required: false,
      // accepts optional +, digits, spaces, dashes, parens; 10 digits total
      pattern: /^[+]?[\d\s\-().]{9}$/,
      label: "Contact Number",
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
    if (!value && !rule.required) return null;  // optional + empty = OK

    if (rule.minLength && value.length < rule.minLength)
      return `${rule.label} must be at least ${rule.minLength} characters.`;
    if (rule.maxLength && value.length > rule.maxLength)
      return `${rule.label} must not exceed ${rule.maxLength} characters.`;
    if (rule.pattern && !rule.pattern.test(value))
      return rule.patternError || `${rule.label} is not valid.`;

    return null;
  }

  /**
   * Show inline error below a field.
   * errId = unique id for the error <p> element.
   * inputEl = the input/group element to highlight.
   */
  function showFieldError(errId, inputEl, message) {
    // Red border
    if (inputEl) {
      inputEl.style.borderColor = "#ef4444";
      inputEl.style.boxShadow = "0 0 0 3px rgba(239,68,68,0.12)";
    }
    // Error text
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

  /**
   * Clear inline error for a field.
   */
  function clearFieldError(errId, inputEl) {
    if (inputEl) {
      inputEl.style.borderColor = "";
      inputEl.style.boxShadow = "";
    }
    const errEl = document.getElementById(errId);
    if (errEl) errEl.remove();
  }

  /**
   * Clear all errors for a prefix ("f_" for add form, "e_" for edit form).
   */
  function clearAllErrors(prefix) {
    ["user_name", "email", "contact_number", "status"].forEach((key) => {
      const inputEl = document.getElementById(`${prefix}${key === "contact_number" ? "contact" : key}`);
      clearFieldError(`err_${prefix}${key}`, inputEl);
    });
    // status radio group wrapper
    const statusWrap = document.getElementById(`err_${prefix}status`);
    if (statusWrap) statusWrap.remove();
  }

  /**
   * Full form validation.
   * Returns true if valid, false if any errors.
   * prefix: "f_" (add form) or "e_" (edit form)
   */
  function validateForm(prefix) {
    const nameEl = document.getElementById(`${prefix}user_name`);
    const emailEl = document.getElementById(`${prefix}email`);
    const contactEl = document.getElementById(`${prefix}contact`);
    const statusEl = document.querySelector(`input[name="${prefix}status"]:checked`);
    // Locate the radio group container
    const statusGroupEl = contactEl && contactEl.parentElement &&
      contactEl.parentElement.parentElement &&
      contactEl.parentElement.parentElement.nextElementSibling
      ? contactEl.parentElement.parentElement.nextElementSibling.querySelector("div")
      : null;

    let valid = true;

    // User Name
    const nameErr = validateField("user_name", (nameEl ? nameEl.value.trim() : ""));
    if (nameErr) { showFieldError(`err_${prefix}user_name`, nameEl, nameErr); valid = false; }
    else { clearFieldError(`err_${prefix}user_name`, nameEl); }

    // Email
    const emailErr = validateField("email", (emailEl ? emailEl.value.trim() : ""));
    if (emailErr) { showFieldError(`err_${prefix}email`, emailEl, emailErr); valid = false; }
    else { clearFieldError(`err_${prefix}email`, emailEl); }

    // Contact (optional)
    const contactVal = contactEl ? contactEl.value.trim() : "";
    const contactErr = validateField("contact_number", contactVal);
    if (contactErr) { showFieldError(`err_${prefix}contact_number`, contactEl, contactErr); valid = false; }
    else { clearFieldError(`err_${prefix}contact_number`, contactEl); }

    // Status (radio)
    if (!statusEl) {
      // Find the radio group div to attach the error after it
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

  /**
   * Attach live-clear listeners to a form's fields.
   */
  function attachLiveClear(prefix) {
    const nameEl = document.getElementById(`${prefix}user_name`);
    const emailEl = document.getElementById(`${prefix}email`);
    const contactEl = document.getElementById(`${prefix}contact`);

    nameEl && nameEl.addEventListener("input", () => clearFieldError(`err_${prefix}user_name`, nameEl));
    emailEl && emailEl.addEventListener("input", () => clearFieldError(`err_${prefix}email`, emailEl));
    contactEl && contactEl.addEventListener("input", () => clearFieldError(`err_${prefix}contact_number`, contactEl));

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
     ⑥ ADD USER PANEL TOGGLE
  ──────────────────────────────────────────── */
  let panelOpen = false;
  btnToggleAdd.addEventListener("click", () => {
    panelOpen = !panelOpen;
    addUserPanel.classList.toggle("open", panelOpen);
    btnAddIcon.textContent = panelOpen ? "✕" : "＋";
    btnAddText.textContent = panelOpen ? "Close" : "Add User";
  });

  /* ────────────────────────────────────────────
     ⑦ FETCH ALL RECORDS (paginated API loop)
  ──────────────────────────────────────────── */
  /* ────────────────────────────────────────────
     ⑦ FETCH / SYNC RECORDS (Delta Fetching & Caching)
  ──────────────────────────────────────────── */
  function loadFromCache() {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) {
        allRecords = JSON.parse(cached);
        console.log(`📦 Loaded ${allRecords.length} records from cache.`);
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
      console.log("🔄 Performing full sync (Manual or Periodic) for Users...");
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

      // Smart Merge Map
      const recordMap = new Map(allRecords.map(r => [r.ID, r]));

      while (hasMore) {
        let criteria = isShowingDeleted
          ? '(Delete_Flag == "true")'
          : '(Delete_Flag == "false")';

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
        //   // criteria = `(${criteria} && (Modified_Time > "${formatted}"))`;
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
          data = response.data || [];
          console.log(data);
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

      // Convert map back to array and persist
      allRecords = Array.from(recordMap.values());
      localStorage.setItem(CACHE_KEY, JSON.stringify(allRecords));

      // Update sync time (buffer by 1 second to avoid missing overlaps)
      const now = new Date();
      now.setSeconds(now.getSeconds() - 1);
      const syncStr = now.toISOString().replace('T', ' ').slice(0, 19);
      localStorage.setItem(SYNC_KEY, syncStr);

      console.log(`✅ Sync complete. ${newBatchCount} records updated/added.`);
      applyFiltersAndRender();
      setLoading(false);
    } catch (err) {
      console.warn("Sync warning (often 0 records):", err);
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

  function updateSortButtonStates() {
    // Highlight direct sort arrow buttons
    document.querySelectorAll(".inline-sort-btn[data-inline-sort]").forEach((btn) => {
      btn.classList.toggle("active", colSorts.includes(btn.dataset.inlineSort));
    });
  }

  function applyFiltersAndRender() {
    const searchText = searchInput.value.trim().toLowerCase();
    const statusVal = filterStatus.value;
    const sortVal = sortSelect.value;

    // Step 0 - Filter soft deleted from memory
    let result = allRecords.filter(r => {
      const deleted = isDeleted(r);
      return isShowingDeleted ? deleted : !deleted;
    });

    // Step 1 – Status filter
    result = result.filter((r) => {
      if (!statusVal) return true;
      return (r.status || "").toLowerCase() === statusVal.toLowerCase();
    });

    // Step 2 – Global search
    if (searchText) {
      result = result.filter((r) => {
        const haystack = [
          r.user_name || "",
          r.email || "",
          r.contact_number || "",
          r.status || "",
        ].join(" ").toLowerCase();
        return haystack.includes(searchText);
      });
    }

    // Step 3 – Sort (prioritize inline sorts, fallback to dropdown sort)
    result.sort((a, b) => {
      // Apply inline sorts first (in order)
      for (const sortKey of colSorts) {
        const [col, dir] = sortKey.split("_");
        let aVal, bVal;

        switch (col) {
          case "name":
            aVal = (a.user_name || "").toLowerCase();
            bVal = (b.user_name || "").toLowerCase();
            break;
          case "email":
            aVal = (a.email || "").toLowerCase();
            bVal = (b.email || "").toLowerCase();
            break;
          case "contact":
            aVal = (a.contact_number || "").toLowerCase();
            bVal = (b.contact_number || "").toLowerCase();
            break;
          case "status":
            aVal = (a.status || "").toLowerCase();
            bVal = (b.status || "").toLowerCase();
            break;
          case "created":
            aVal = new Date(a.Added_Time || 0);
            bVal = new Date(b.Added_Time || 0);
            break;
          default:
            aVal = "";
            bVal = "";
        }

        let cmp = 0;
        if (typeof aVal === "string") {
          cmp = aVal.localeCompare(bVal);
        } else {
          cmp = aVal > bVal ? 1 : aVal < bVal ? -1 : 0;
        }

        if (cmp !== 0) {
          return dir === "desc" ? -cmp : cmp;
        }
      }

      // Fallback to dropdown sort
      switch (sortVal) {
        case "newest":
          return new Date(b.Added_Time || 0) - new Date(a.Added_Time || 0);
        case "oldest":
          return new Date(a.Added_Time || 0) - new Date(b.Added_Time || 0);
        case "name_az":
          return (a.user_name || "").localeCompare(b.user_name || "");
        case "name_za":
          return (b.user_name || "").localeCompare(a.user_name || "");
        default:
          return 0;
      }
    });

    filteredRecords = result;
    currentPage = 1;
    updateStats();
    updateSortButtonStates();
    renderTable();
    renderPagination();
  }

  /* ────────────────────────────────────────────
     ⑨ STATS
  ──────────────────────────────────────────── */
  function updateStats() {
    const totalAll = allRecords.length;
    const activeAll = allRecords.filter((r) => r.status === "Active" || r.Status === "Active").length;
    const inactiveAll = allRecords.filter((r) => r.status === "Inactive" || r.Status === "Inactive").length;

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
      const isActive = (record.status || "").toLowerCase() === "active";
      const badgeClass = isActive ? "badge-active" : "badge-inactive";
      const statusLabel = record.status || "—";
      const createdDate = record.Added_Time ? formatDate(record.Added_Time) : "—";
      const isEditing = record.ID === editingRowId;

      const tr = document.createElement("tr");
      tr.className = `data-row border-b border-slate-100 ${isEditing ? "editing-row" : ""}`;

      if (isEditing) {
        tr.innerHTML = `
          <td class="px-5 py-3.5 text-slate-400 text-sm">${rowNum}</td>
          <td class="px-5 py-3.5"><input type="text" class="row-edit-input" data-field="user_name" value="${escapeHtml(editedRowData.user_name || "")}"></td>
          <td class="px-5 py-3.5"><input type="email" class="row-edit-input" data-field="email" value="${escapeHtml(editedRowData.email || "")}"></td>
          <td class="px-5 py-3.5"><input type="tel" class="row-edit-input" data-field="contact_number" value="${escapeHtml(editedRowData.contact_number || "")}"></td>
          <td class="px-5 py-3.5">
            <span class="px-3 py-1 rounded-full text-xs font-semibold ${badgeClass} cursor-pointer btn-toggle-status" data-id="${record.ID}" data-status="${escapeHtml(record.status || "")}">${statusLabel}</span>
          </td>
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
          <td class="px-5 py-3.5 font-semibold text-slate-800 editable-cell cursor-pointer hover:bg-slate-50 transition-colors" data-id="${record.ID}">${escapeHtml(record.user_name || "—")}</td>
          <td class="px-5 py-3.5 text-slate-600 editable-cell cursor-pointer hover:bg-slate-50 transition-colors" data-id="${record.ID}">${escapeHtml(record.email || "—")}</td>
          <td class="px-5 py-3.5 text-slate-600 editable-cell cursor-pointer hover:bg-slate-50 transition-colors" data-id="${record.ID}">${escapeHtml(record.contact_number || "—")}</td>
          <td class="px-5 py-3.5">
            <span class="px-3 py-1 rounded-full text-xs font-semibold ${badgeClass} cursor-pointer btn-toggle-status" data-id="${record.ID}" data-status="${escapeHtml(record.status || "")}">${statusLabel}</span>
          </td>
          <td class="px-5 py-3.5 text-slate-400 text-sm">${createdDate}</td>
          <td class="px-5 py-3.5 text-right w-[160px]">
            <div class="flex items-center justify-end gap-2">
              ${isShowingDeleted
            ? `<button class="btn-restore-row" data-id="${record.ID}" data-name="${escapeHtml(record.user_name || "")}">RESTORE</button>`
            : `<button class="btn-delete-row bg-rose-50 text-rose-500 hover:bg-rose-100 hover:text-rose-600 px-3 py-1 rounded font-semibold text-xs transition-colors" data-id="${record.ID}" data-name="${escapeHtml(record.user_name || "")}">DELETE</button>`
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
            if (e.key === "Enter") saveEditedRow();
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
        toggleStatus(record.ID, record.status);
      });

      const delBtn = tr.querySelector(".btn-delete-row");
      if (delBtn) delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        openDeleteModal(record.ID, record.user_name);
      });

      const restoreBtn = tr.querySelector(".btn-restore-row");
      if (restoreBtn) restoreBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        restoreRecord(record.ID, record.user_name);
      });
    });

    pageInfo.textContent = `Showing ${start + 1}–${Math.min(end, filteredRecords.length)} of ${filteredRecords.length} users`;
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

    // Prev
    pageButtons.appendChild(makeBtn("‹ Prev", currentPage - 1, false, currentPage === 1));

    // Page numbers with ellipsis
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

    // Next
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
  // Attach live-clear listeners once DOM is ready
  attachLiveClear("f_");
  attachLiveClear("e_");

  addUserForm.addEventListener("submit", async (e) => {
    e.preventDefault();

    // ── Validate ──
    if (!validateForm("f_")) {
      showToast("Please fix the errors below.", "error");
      return;
    }

    const name = $("f_user_name").value.trim();
    const email = $("f_email").value.trim();
    const rawContact = $("f_contact").value.trim();
    const countryCode = $("f_country_code").value;
    const contact = rawContact ? `${countryCode} ${rawContact}` : "";
    const statusEl = document.querySelector('input[name="f_status"]:checked');
    const status = statusEl ? statusEl.value : "";

    try {
      await ZOHO.CREATOR.DATA.addRecords({
        app_name: CONFIG.app_name,
        form_name: CONFIG.form_name,
        payload: {
          data: {
            user_name: name,
            email: email,
            contact_number: contact,
            status: status,
            Delete_Flag: ["false"]
          }
        },
      });

      showToast("User added successfully! 🎉");
      addUserForm.reset();
      clearAllErrors("f_");

      // Collapse panel
      panelOpen = false;
      addUserPanel.classList.remove("open");
      btnAddIcon.textContent = "＋";
      btnAddText.textContent = "Add User";

      await fetchAllRecords();
    } catch (err) {
      console.error("Add record error:", err);
      showToast("Failed to add user. Please try again.", "error");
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

    // Focus first input automatically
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

    // Validate
    const name = (editedRowData.user_name || "").trim();
    const email = (editedRowData.email || "").trim();
    const contact = (editedRowData.contact_number || "").trim();

    if (!name.length) return showToast("User Name is required", "error");
    if (!email.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)) return showToast("Valid email is required", "error");

    setLoading(true);
    try {
      await ZOHO.CREATOR.DATA.updateRecordById({
        app_name: CONFIG.app_name,
        report_name: CONFIG.report_name,
        id: editingRowId,
        payload: {
          data: {
            user_name: name,
            email: email,
            contact_number: contact,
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

  async function getAssignmentsForUser(userId) {
    const assignmentsRes = await ZOHO.CREATOR.DATA.getRecords({
      app_name: CONFIG.app_name,
      report_name: CONFIG.assignments_report,
      max_records: 500
    });

    const allAssignments = assignmentsRes?.data || [];
    console.log(`Found ${allAssignments.length} total assignments`);

    const assignedAssignments = allAssignments.filter((rec) => {
      const status = String(rec.assignment_status || rec.Assignment_Status || rec.Status || "").toLowerCase();
      return status === "assigned";
    });
    console.log(`Found ${assignedAssignments.length} assigned assignments`);

    const userAssignments = assignedAssignments.filter((rec) => {
      const userLookup = rec.Assigned_User || rec.assigned_user || rec.User || rec.user;
      const assignedUserId = getLookupId(userLookup);
      return assignedUserId && assignedUserId === String(userId);
    });
    console.log(`Found ${userAssignments.length} assignments for user ${userId}`);

    // ── Fetch actual Item records to get readable names ──
    let itemsMap = new Map();  // itemId → { item_name, itemTypeId }
    let itemTypesMap = new Map();  // itemTypeId → item_type_name
    try {
      const itemIds = new Set();
      userAssignments.forEach((rec) => {
        const itemLookup = rec.Item || rec.item || rec.Items || rec.items;
        const itemId = getLookupId(itemLookup);
        if (itemId) itemIds.add(itemId);
      });

      if (itemIds.size > 0) {
        // Fetch all items (we can't filter by multiple IDs easily, so fetch all)
        const itemsRes = await ZOHO.CREATOR.DATA.getRecords({
          app_name: CONFIG.app_name,
          report_name: CONFIG.items_report,
          max_records: 500
        });
        const allItems = itemsRes?.data || [];
        const itemTypeIds = new Set();
        allItems.forEach((item) => {
          const id = String(item.ID);
          if (itemIds.has(id)) {
            const itemTypeLookup = item.Item_Type || item.item_type;
            const itemTypeId = getLookupId(itemTypeLookup);
            itemsMap.set(id, {
              item_name: item.item_name || item.Item_Name || item.name || id,
              itemTypeId: itemTypeId
            });
            if (itemTypeId) itemTypeIds.add(itemTypeId);
          }
        });

        // Fetch item types for readable type names
        if (itemTypeIds.size > 0) {
          const typesRes = await ZOHO.CREATOR.DATA.getRecords({
            app_name: CONFIG.app_name,
            report_name: CONFIG.item_types_report,
            max_records: 200
          });
          const allTypes = typesRes?.data || [];
          allTypes.forEach((t) => {
            if (itemTypeIds.has(String(t.ID))) {
              itemTypesMap.set(String(t.ID), t.item_type_name || t.Item_Type_Name || t.name || String(t.ID));
            }
          });
        }
      }
    } catch (err) {
      console.warn("Failed to fetch item/type names, falling back to IDs:", err);
    }

    // Build rich display labels: "Item Name (Item Type)"
    const items = [];
    const itemSet = new Set();
    userAssignments.forEach((rec) => {
      const itemLookup = rec.Item || rec.item || rec.Items || rec.items;
      const itemId = getLookupId(itemLookup);
      if (!itemId || itemSet.has(itemId)) return;
      itemSet.add(itemId);

      const itemInfo = itemsMap.get(itemId);
      if (itemInfo) {
        const typeName = itemInfo.itemTypeId ? itemTypesMap.get(itemInfo.itemTypeId) : null;
        items.push(typeName ? `${itemInfo.item_name} (${typeName})` : itemInfo.item_name);
      } else {
        // Fallback to lookup label if item fetch failed
        items.push(getLookupLabel(itemLookup) || itemId);
      }
    });

    return { assignments: userAssignments, items };
  }

  async function toggleStatus(recordId, currentStatus) {
    const newStatus = (currentStatus || "").toLowerCase() === "active" ? "Inactive" : "Active";

    // getAssignmentsForUser is now at outer scope

    async function removeAssignmentsAndDeactivate(userName, assignments) {
      setLoading(true);
      try {
        // Get current date in Creator format (DD-MMM-YYYY)
        const now = new Date();
        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const todayCreatorFmt = `${String(now.getDate()).padStart(2, '0')}-${months[now.getMonth()]}-${now.getFullYear()}`;

        for (const rec of assignments) {
          await ZOHO.CREATOR.DATA.updateRecordById({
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
        }

        await ZOHO.CREATOR.DATA.updateRecordById({
          app_name: CONFIG.app_name,
          report_name: CONFIG.report_name,
          id: recordId,
          payload: {
            data: {
              status: "Inactive"
            }
          },
        });

        // Update local cache immediately for snappy UI
        allRecords = allRecords.map(r =>
          r.ID === recordId ? { ...r, status: "Inactive" } : r
        );
        localStorage.setItem(CACHE_KEY, JSON.stringify(allRecords));

        showToast(`✓ Inactivated "${userName}" and returned ${assignments.length} item(s) with today's date.`);
        await fetchAllRecords();
      } catch (err) {
        console.error("Remove assignments and deactivate error:", err);
        showToast("Failed to remove assigned products from user.", "error");
        setLoading(false);
      }
    }

    // ── SAFEGUARD: Prevent Inactive if user has assignments ──
    if (newStatus === "Inactive") {
      setLoading(true);
      try {
        const assignmentData = await getAssignmentsForUser(recordId);
        if (assignmentData && assignmentData.assignments && assignmentData.assignments.length > 0) {
          const rec = allRecords.find(r => r.ID === recordId);
          const name = rec ? (rec.user_name || "this user") : "this user";
          setLoading(false);
          openAssignedUsersModal(name, assignmentData.items, async () => {
            await removeAssignmentsAndDeactivate(name, assignmentData.assignments);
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
            status: newStatus
          }
        },
      });

      // Update local cache immediately for snappy UI
      allRecords = allRecords.map(r =>
        r.ID === recordId ? { ...r, status: newStatus } : r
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

  // Global ESC listener for canceling edit
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && editingRowId) {
      cancelEditMode();
    }
  });

  /* ────────────────────────────────────────────
     ⑬ ASSIGNED USERS MODAL (for status toggle)
  ──────────────────────────────────────────── */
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
          <h3 class="text-lg font-bold text-slate-800">Assigned Items Found</h3>
          <p class="text-sm text-slate-500 mt-1">This user currently has assigned items. To deactivate this user, all assigned items must be returned first.</p>
        </div>
        <div class="px-6 py-4 space-y-3">
          <p class="text-sm text-slate-700">User: <span id="assignedUsersItemTypeName" class="font-semibold text-slate-900"></span></p>
          <div>
            <p class="text-sm font-semibold text-slate-700 mb-2">Assigned items:</p>
            <ul id="assignedUsersList" class="list-disc pl-5 text-sm text-slate-700 max-h-48 overflow-auto space-y-1"></ul>
          </div>
        </div>
        <div class="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2">
          <button id="assignedUsersCancelBtn" class="px-4 py-2 rounded-lg text-sm font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors">Cancel</button>
          <button id="assignedUsersRemoveBtn" class="px-4 py-2 rounded-lg text-sm font-semibold bg-rose-600 text-white hover:bg-rose-700 transition-colors">Return All & Deactivate</button>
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

  function openAssignedUsersModal(userName, items, onConfirmRemove) {
    ensureAssignedUsersModal();
    pendingAssignedUsersAction = onConfirmRemove;

    if (assignedUsersName) {
      assignedUsersName.textContent = userName || "this user";
    }

    if (assignedUsersList) {
      assignedUsersList.innerHTML = "";
      if (!items || !items.length) {
        const li = document.createElement("li");
        li.textContent = "Unknown product";
        assignedUsersList.appendChild(li);
      } else {
        items.forEach((item) => {
          const li = document.createElement("li");
          li.textContent = item;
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

  /* ────────────────────────────────────────────
     ⑭ DELETE MODAL
  ──────────────────────────────────────────── */
  function openDeleteModal(id, name) {
    deleteTargetId = id;
    deleteTargetName = name;
    deleteUserName.textContent = name || "this user";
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

    // ── SAFEGUARD: Block delete if user has active assignments ──
    try {
      setLoading(true);
      const assignmentData = await getAssignmentsForUser(deleteTargetId);
      setLoading(false);
      if (assignmentData && assignmentData.assignments && assignmentData.assignments.length > 0) {
        const itemNames = assignmentData.items.length
          ? assignmentData.items.join(", ")
          : `${assignmentData.assignments.length} item(s)`;
        showToast(`Cannot delete "${deleteTargetName}". This user has active assignments: ${itemNames}. Return all items first.`, "error");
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

    // Optimistic UI update with fade-out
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
  sortSelect.addEventListener("change", applyFiltersAndRender);

  // Direct sort arrows (inline buttons) for table headers
  document.addEventListener("click", (e) => {
    const sortBtn = e.target.closest(".inline-sort-btn[data-inline-sort]");
    if (!sortBtn) return;

    e.stopPropagation();
    const sortKey = sortBtn.dataset.inlineSort;
    const sortPrefix = `${sortKey.split("_")[0]}_`;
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

  perPageSelect.addEventListener("change", () => {
    perPage = parseInt(perPageSelect.value, 10);
    currentPage = 1;
    renderTable();
    renderPagination();
  });

  cddDeletedTrigger.addEventListener("click", (e) => {
    e.stopPropagation();
    const isOpen = cddDeletedList.classList.contains("open");
    // Close other dropdowns if open
    document.querySelectorAll(".cdd-list.open").forEach(l => {
      if (l !== cddDeletedList) l.classList.remove("open");
    });
    cddDeletedList.classList.toggle("open", !isOpen);
    cddDeletedTrigger.classList.toggle("active", !isOpen);
  });

  cddDeletedList.addEventListener("click", (e) => {
    const opt = e.target.closest(".cdd-option");
    if (!opt) return;
    const val = opt.dataset.value === "true";
    isShowingDeleted = val;
    console.log(isShowingDeleted);

    cddDeletedTrigger.querySelector(".cdd-selected-label").textContent = opt.textContent.trim();
    cddDeletedList.querySelectorAll(".cdd-option").forEach(o => o.classList.remove("selected"));
    opt.classList.add("selected");
    cddDeletedList.classList.remove("open");
    cddDeletedTrigger.classList.remove("active");

    fetchAllRecords();
  });

  // REFRESH BUTTON THROTTLE
  let isRefreshing = false;
  btnRefresh.addEventListener("click", () => {
    if (isRefreshing) return;
    isRefreshing = true;
    btnRefresh.classList.add("opacity-50", "cursor-not-allowed");

    // Perform manual full sync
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
     ⑰ INIT – ZOHO SDK self-initialises via postMessage handshake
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
    // ZOHO is defined synchronously by widget-sdk.js (bundled locally)
    // The ZOHO object self-connects to Creator via postMessage on Load event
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
