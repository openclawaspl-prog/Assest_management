/* ================================================================
   Items Management Widget – main.js
   Zoho Creator Custom Widget  |  ZOHO.CREATOR.DATA API
   ================================================================ */

(function () {
  "use strict";

  /* ────────────────────────────────────────────
     ① CONFIGURATION
  ──────────────────────────────────────────── */
  const CONFIG = {
    app_name: "asset-assignment-management",
    report_name: "items_Report",
    form_name: "items",
    item_types_report: "item_types_Report",
    assignments_report: "assignments_Report",
  };

  /* ────────────────────────────────────────────
     ② DYNAMIC PICKLIST OPTIONS
     Maintain as arrays for easy future changes
  ──────────────────────────────────────────── */
  let itemStatusOptions = [
    "Assigned",
    "Available",
    "Under Maintenance",
  ];



  // Status cycle order: click cycles through this sequence
  let statusCycleOrder = ["Available", "Assigned", "Under Maintenance"];

  /* ────────────────────────────────────────────
     ③ STATE
  ──────────────────────────────────────────── */
  // const SYNC_KEY = CONFIG.report_name + "_last_sync";
  // const CACHE_KEY = CONFIG.report_name + "_cache";
  const FULL_SYNC_KEY = CONFIG.report_name + "_last_full_sync";
  const FORCE_FULL_SYNC_INTERVAL = 5 * 60 * 1000; // 5 minutes

  let allRecords = [];
  let filteredRecords = [];
  let itemTypesMap = {};   // { ID: item_type_name }
  let itemTypesList = [];   // [{ value: ID, label: name }]

  let currentPage = 1;
  let perPage = 10;

  let deleteTargetId = null;
  let deleteTargetName = "";
  let isShowingDeleted = false;

  const CACHE_KEY = `cache_${CONFIG.report_name}`;
  const SYNC_KEY = `last_sync_${CONFIG.report_name}`;

  // Debounce timer for search
  // let searchDebounceTimer;

  // Inline Edit State
  let editingRowId = null;
  let originalRowData = {};
  let editedRowData = {};

  // Column Header Sort & Filter State
  let colSorts = [];
  let colStatusFilter = "";
  let columnFilters = {
    itemName: "",
    brand: "",
    itemType: ""
  };

  // Tracks the selected value for the form's custom dropdowns
  let formItemTypeValue = "";
  let formItemTypeLabel = "";
  let formItemStatusValue = "";
  let formItemStatusLabel = "";

  /* ────────────────────────────────────────────
     ④ DOM REFERENCES
  ──────────────────────────────────────────── */
  const $ = (id) => document.getElementById(id);

  const btnToggleAdd = $("btnToggleAdd");
  const btnAddIcon = $("btnAddIcon");
  const btnAddText = $("btnAddText");
  const addItemPanel = $("addItemPanel");
  const addItemForm = $("addItemForm");
  const formResetBtn = $("formResetBtn");

  const searchInput = $("searchInput");
  const filterStatus = $("filterStatus");
  const filterItemType = $("filterItemType");
  const filterDeleted = $("filterDeleted");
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
  const statAssigned = $("statAssigned");
  const statAvailable = $("statAvailable");
  const statMaintenance = $("statMaintenance");

  const deleteModal = $("deleteModal");
  const deleteItemName = $("deleteItemName");
  const confirmDelete = $("confirmDelete");
  const cancelDelete = $("cancelDelete");

  const cddDeletedTrigger = $("cdd-show-deleted-trigger");
  const cddDeletedList = $("cdd-show-deleted-list");


  const toastContainer = $("toastContainer");

  /* ────────────────────────────────────────────
     ⑤ TOAST NOTIFICATIONS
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
     ⑥ LOADING STATE
  ──────────────────────────────────────────── */
  function setLoading(state) {
    loadingOverlay.classList.toggle("hidden", !state);
    tableWrapper.classList.toggle("hidden", state);
    emptyState.classList.add("hidden");
    paginationWrapper.classList.toggle("hidden", state);
  }

  /* ────────────────────────────────────────────
     ⑦ STATUS BADGE HELPER
  ──────────────────────────────────────────── */
  const statusColorCache = {};

  function getStatusBadgeStyle(status) {
    if (!status) return "";

    // Explicit overrides
    if (status.toLowerCase() === "assigned") return "background: #dbeafe; color: #1d4ed8; border-color: #bfdbfe;"; // Blue
    if (status.toLowerCase() === "available") return "background: #dcfce7; color: #15803d; border-color: #bbf7d0;"; // Green
    if (status.toLowerCase() === "under maintenance") return "background: #fee2e2; color: #b91c1c; border-color: #fecaca;"; // Red

    // Return from cache if we computed it already
    if (statusColorCache[status]) return statusColorCache[status];

    // Generate dynamic HSL color based on string hash
    let hash = 0;
    for (let i = 0; i < status.length; i++) {
      hash = status.charCodeAt(i) + ((hash << 5) - hash);
    }
    const hue = Math.abs(hash) % 360;
    const style = `background-color: hsl(${hue}, 85%, 94%); color: hsl(${hue}, 85%, 25%); border-color: hsl(${hue}, 85%, 85%);`;

    statusColorCache[status] = style;
    return style;
  }

  function getNextStatus(currentStatus) {
    const s = (currentStatus || "").toLowerCase();
    // Available or Assigned → Under Maintenance
    if (s === "available" || s === "assigned") return "Under Maintenance";
    // Under Maintenance → Available
    if (s === "under maintenance") return "Available";
    // Fallback
    return "Under Maintenance";
  }

  /* ────────────────────────────────────────────
     ⑧ ADD PANEL TOGGLE
  ──────────────────────────────────────────── */
  let panelOpen = false;
  btnToggleAdd.addEventListener("click", () => {
    panelOpen = !panelOpen;
    if (!panelOpen) {
      addItemPanel.style.overflow = "hidden";
    }
    addItemPanel.classList.toggle("open", panelOpen);
    btnAddIcon.textContent = panelOpen ? "✕" : "＋";
    btnAddText.textContent = panelOpen ? "Close" : "Add Item";
  });

  addItemPanel.addEventListener("transitionend", function (e) {
    if (e.propertyName === "max-height" && panelOpen) {
      addItemPanel.style.overflow = "visible";
    }
  });

  /* ────────────────────────────────────────────
     ⑨ POPULATE ITEM STATUS DROPDOWN (dynamic picklist)
  ──────────────────────────────────────────── */
  function populateItemStatusDropdowns() {
    const statusOptions = itemStatusOptions.map(s => ({ value: s, label: s }));

    // Form dropdown
    window.cddPopulate(
      "cdd-form-status-trigger",
      "cdd-form-status-list",
      "f_item_status",
      statusOptions,
      "Select status…"
    );

    // Filter dropdown
    const filterOpts = [{ value: "", label: "All Status" }, ...statusOptions];
    window.cddPopulate(
      "cdd-status-trigger",
      "cdd-status-list",
      "filterStatus",
      filterOpts.slice(1),  // all except "All Status" (already seeded as placeholder)
      "All Status"
    );

    // Reset selected state for filter
    resetFormDropdownState();
  }

  async function fetchItemStatusOptionsConfig() {
    try {
      const response = await ZOHO.CREATOR.META.getFields({
        app_name: CONFIG.app_name,
        form_name: CONFIG.form_name
      });
      if (response && response.fields) {
        const itemStatusField = response.fields.find(f => f.link_name === "item_status" || f.link_name === "Item_Status");
        if (itemStatusField && Array.isArray(itemStatusField.choices)) {
          const freshOptions = itemStatusField.choices.map(c => {
            if (typeof c === "object" && c !== null) return c.actual_value || c.display_value || c.value || "";
            return String(c);
          }).filter(c => c);

          if (freshOptions.length > 0) {
            itemStatusOptions = freshOptions;
            statusCycleOrder = [...itemStatusOptions];
          }
        }
      }
    } catch (e) {
      console.warn("Failed to fetch meta picklist for item_status, falling back to static list.", e);
    }
    // Now populate arrays
    populateItemStatusDropdowns();
  }

  function resetFormDropdownState() {
    formItemTypeValue = "";
    formItemTypeLabel = "";
    // Default to 'Available' as requested
    formItemStatusValue = "Available";
    formItemStatusLabel = "Available";

    // Sync to DOM
    const statusField = $("f_item_status");
    if (statusField) statusField.value = "Available";
    const trigger = $("cdd-form-status-trigger");
    if (trigger) {
      const lbl = trigger.querySelector(".cdd-selected-label");
      if (lbl) lbl.textContent = "Available";
    }
  }

  /* ────────────────────────────────────────────
     ⑩ FETCH ITEM TYPES (dynamic lookup)
  ──────────────────────────────────────────── */
  async function fetchItemTypes() {
    try {
      const response = await ZOHO.CREATOR.DATA.getRecords({
        app_name: CONFIG.app_name,
        report_name: CONFIG.item_types_report,
        criteria: '(Delete_Flag == "false")',
        max_records: 200,
      });

      const data = (response && response.data) ? response.data : [];
      itemTypesMap = {};
      itemTypesList = [];
      const activeItemTypesList = [];
      console.log(data);
      data.forEach(rec => {
        const name = rec.item_type_name || rec.Item_Type_Name || rec.ID;
        itemTypesMap[rec.ID] = name;
        itemTypesList.push({ value: rec.ID, label: name });
        if (rec.Status === "Active" || rec.status === "Active") {
          activeItemTypesList.push({ value: rec.ID, label: name });
        }
      });

      // Populate form lookup dropdown (ONLY ACTIVE TYPES)
      window.cddPopulate(
        "cdd-form-itemtype-trigger",
        "cdd-form-itemtype-list",
        "f_item_type",
        activeItemTypesList,
        "Select item type…"
      );

      // Populate filter dropdown (ALL TYPES so old records can be filtered)
      window.cddPopulate(
        "cdd-filtertype-trigger",
        "cdd-filtertype-list",
        "filterItemType",
        itemTypesList,
        "All Types"
      );

    } catch (err) {
      console.error("Error fetching item types:", err);
      // Non-fatal: widget still works, lookups just won't show names
    }
  }

  /* ────────────────────────────────────────────
     ⑪ FETCH ALL ITEMS
  ──────────────────────────────────────────── */
  /* ────────────────────────────────────────────
     ⑪ FETCH / SYNC ITEMS (Delta Fetching & Caching)
  ──────────────────────────────────────────── */
  function loadFromCache() {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) {
        allRecords = JSON.parse(cached);
        console.log(`📦 Loaded ${allRecords.length} items from cache.`);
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
      console.log("🔄 Performing full sync (Manual or Periodic) for Items...");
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
        //   criteria = `(Modified_Time > "${formatted}")`;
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

      console.log(`✅ Items Sync complete. ${newBatchCount} records updated.`);
      applyFiltersAndRender();
      setLoading(false);
    } catch (err) {
      console.warn("Sync warning (Items):", err);
      setLoading(false);
      applyFiltersAndRender();
    }
  }

  /* ────────────────────────────────────────────
     ⑫ FILTER · SEARCH · SORT
  ──────────────────────────────────────────── */
  function isDeleted(record) {
    const flag = record.Delete_Flag;
    if (!flag) return false;
    if (Array.isArray(flag)) return flag.includes("true");
    return String(flag).toLowerCase() === "true" || flag === true;
  }

  function applyFiltersAndRender() {
    const searchText = searchInput.value.trim().toLowerCase();
    const statusVal = filterStatus.value;
    const itemTypeVal = filterItemType.value;

    // Step 0 - Filter soft deleted from memory
    let result = allRecords.filter(r => {
      const deleted = isDeleted(r);
      return isShowingDeleted ? deleted : !deleted;
    });

    // Step 1 – Other filters
    result = result.filter(r => {
      // Top bar Status filter
      if (statusVal) {
        const rStatus = getRecordStatus(r);
        if (rStatus.toLowerCase() !== statusVal.toLowerCase()) return false;
      }
      // Top bar Item Type filter
      if (itemTypeVal) {
        const rTypeId = getRecordItemTypeId(r);
        if (rTypeId !== itemTypeVal) return false;
      }

      // Column Status Filter
      if (colStatusFilter) {
        const rStatus = getRecordStatus(r);
        if (rStatus.toLowerCase() !== colStatusFilter.toLowerCase()) return false;
      }
      // Column Value Filters
      if (columnFilters.itemName && (r.item_name || "") !== columnFilters.itemName) return false;
      if (columnFilters.brand && (r.brand || "") !== columnFilters.brand) return false;
      if (columnFilters.itemType) {
        const typeName = getRecordItemTypeName(r);
        if (typeName !== columnFilters.itemType) return false;
      }

      return true;
    });

    if (searchText) {
      result = result.filter(r => {
        const typeName = itemTypesMap[getRecordItemTypeId(r)] || getRecordItemTypeId(r);
        const haystack = [
          r.item_name || "",
          r.brand || "",
          typeName,
          getRecordStatus(r),
          String(r.SN_Number || ""),
        ].join(" ").toLowerCase();
        return haystack.includes(searchText);
      });
    }

    result.sort((a, b) => {
      // 1) Evaluate multi-column header sorts if present
      if (colSorts.length > 0) {
        for (const s of colSorts) {
          let cmp = 0;
          if (s === "name_asc" || s === "name_desc") {
            const vA = a.item_name || "";
            const vB = b.item_name || "";
            cmp = vA.localeCompare(vB);
            if (s === "name_desc") cmp = -cmp;
          } else if (s === "brand_asc" || s === "brand_desc") {
            const vA = a.brand || "";
            const vB = b.brand || "";
            cmp = vA.localeCompare(vB);
            if (s === "brand_desc") cmp = -cmp;
          } else if (s === "itemType_asc" || s === "itemType_desc") {
            const vA = getRecordItemTypeName(a);
            const vB = getRecordItemTypeName(b);
            cmp = vA.localeCompare(vB);
            if (s === "itemType_desc") cmp = -cmp;
          } else if (s === "sn_asc" || s === "sn_desc") {
            const vA = String(a.SN_Number || "");
            const vB = String(b.SN_Number || "");
            cmp = vA.localeCompare(vB);
            if (s === "sn_desc") cmp = -cmp;
          } else if (s === "created_asc" || s === "created_desc") {
            const dA = new Date(a.Added_Time || a.Created_Time || 0);
            const dB = new Date(b.Added_Time || b.Created_Time || 0);
            cmp = dA - dB;
            if (s === "created_desc") cmp = -cmp;
          } else if (s === "status_asc" || s === "status_desc") {
            const vA = getRecordStatus(a) || "";
            const vB = getRecordStatus(b) || "";
            cmp = vA.localeCompare(vB);
            if (s === "status_desc") cmp = -cmp;
          }
          if (cmp !== 0) return cmp;
        }
        return 0;
      }

      // 2) Fallback default sort when no header sort selected
      return new Date(b.Added_Time || b.Created_Time || 0) - new Date(a.Added_Time || a.Created_Time || 0);
    });

    filteredRecords = result;
    currentPage = 1;
    updateStats();
    syncColumnFilterUI();
    renderTable();
    renderPagination();
  }

  /* ────────────────────────────────────────────
     ⑫.5 COLUMN HEADER FILTER LOGIC
  ──────────────────────────────────────────── */
  function _extractColumnValue(r, col) {
    switch (col) {
      case "itemName": return r.item_name || "—";
      case "brand": return r.brand || "—";
      case "itemType": return getRecordItemTypeName(r) || "—";
      default: return "";
    }
  }

  function populateColumnFilters() {
    const cols = ["itemName", "brand", "itemType"];
    cols.forEach(col => {
      const dropdown = document.getElementById(`colFilter-${col}`);
      if (!dropdown) return;

      const optionsContainer = dropdown.querySelector(".col-filter-options");
      if (!optionsContainer) return;

      const uniqueVals = new Set();
      allRecords.forEach(r => {
        const val = _extractColumnValue(r, col);
        if (val && val !== "—") uniqueVals.add(val);
      });

      const sorted = Array.from(uniqueVals).sort((a, b) => a.localeCompare(b));

      optionsContainer.innerHTML = "";

      const allOpt = document.createElement("div");
      allOpt.className = `col-filter-option${!columnFilters[col] ? " selected" : ""}`;
      allOpt.textContent = `All`;
      allOpt.dataset.action = "valFilter";
      allOpt.dataset.value = "";
      optionsContainer.appendChild(allOpt);

      sorted.forEach(val => {
        const opt = document.createElement("div");
        opt.className = `col-filter-option${columnFilters[col] === val ? " selected" : ""}`;
        opt.textContent = val;
        opt.dataset.action = "valFilter";
        opt.dataset.value = val;
        optionsContainer.appendChild(opt);
      });
    });
  }

  function syncColumnFilterUI() {
    document.querySelectorAll('.inline-sort-btn[data-inline-sort]').forEach((btn) => {
      btn.classList.toggle('active', colSorts.includes(btn.dataset.inlineSort));
    });
  }

  /* ────────────────────────────────────────────
     ⑬ RECORD FIELD HELPERS
     Zoho Creator may return lookup fields differently
  ──────────────────────────────────────────── */
  function getRecordStatus(r) {
    return r.item_status || r.Item_Status || "";
  }

  function getRecordItemTypeId(r) {
    // Lookup fields are returned as an object like { ID, item_type_name } or just the ID string
    const raw = r.Item_Type || r.item_type || "";
    if (raw && typeof raw === "object") return raw.ID || "";
    return String(raw || "");
  }

  function getRecordItemTypeName(r) {
    const raw = r.Item_Type || r.item_type || "";
    if (raw && typeof raw === "object") {
      return raw.item_type_name || raw.Item_Type_Name || itemTypesMap[raw.ID || ""] || raw.ID || "";
    }
    // raw might be the ID string – look up from map
    return itemTypesMap[String(raw)] || String(raw) || "—";
  }

  /* ────────────────────────────────────────────
     ⑭ STATS
  ──────────────────────────────────────────── */
  function updateStats() {
    statTotal.textContent = allRecords.length;
    statAssigned.textContent = allRecords.filter(r => getRecordStatus(r) === "Assigned").length;
    statAvailable.textContent = allRecords.filter(r => getRecordStatus(r) === "Available").length;
    statMaintenance.textContent = allRecords.filter(r => getRecordStatus(r) === "Under Maintenance").length;
  }

  /* ────────────────────────────────────────────
     ⑮ RENDER TABLE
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
      const recStatus = getRecordStatus(record);
      const badgeStyle = getStatusBadgeStyle(recStatus);
      const typeId = getRecordItemTypeId(record);
      const typeName = getRecordItemTypeName(record);
      const addedTimeStr = record.Added_Time || record.added_time || record.Created_Time || record.created_time || record.CREATED_TIME || record.zc_display_value || "";
      const createdDate = addedTimeStr ? formatDate(addedTimeStr) : "—";
      const isEditing = record.ID === editingRowId;

      const tr = document.createElement("tr");
      tr.className = `data-row border-b border-slate-100 ${isEditing ? "editing-row" : ""}`;

      if (isEditing) {
        // Build inline-edit row custom dropdowns
        let currentTypeLabel = itemTypesMap[editedRowData._typeId] || "— Select Type —";
        const typeCddOptions = itemTypesList.map(t => {
          const isSelected = editedRowData._typeId === t.value;
          if (isSelected) currentTypeLabel = t.label;
          return `<div class="cdd-option ${isSelected ? 'selected' : ''}" data-value="${escapeHtml(t.value)}">${escapeHtml(t.label)}</div>`;
        }).join("");

        const typeDropdownHtml = `
          <div class="cdd-wrapper inline-edit-cdd w-full relative" data-field="_typeId" style="min-width: 155px;">
            <div class="cdd-trigger bg-white cursor-pointer flex items-center justify-between" style="min-height:36px; padding:6px 10px; border:1.5px solid #6366f1; border-radius:6px; box-shadow:0 0 0 2px rgba(99,102,241,0.15)">
              <span class="cdd-selected-label truncate text-[0.92rem] text-slate-800">${escapeHtml(currentTypeLabel)}</span>
              <svg class="cdd-chevron w-4 h-4 ml-2 text-indigo-500 transition-transform duration-200 flex-shrink-0" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd" />
              </svg>
            </div>
            <div class="cdd-list z-50">
              <div class="cdd-option ${!editedRowData._typeId ? 'selected' : ''}" data-value="">— Select Type —</div>
              ${typeCddOptions}
            </div>
          </div>
        `;

        let currentStatusLabel = "— Select Status —";
        const statusCddOptions = itemStatusOptions.map(s => {
          const isSelected = editedRowData.item_status === s;
          if (isSelected) currentStatusLabel = s;
          return `<div class="cdd-option ${isSelected ? 'selected' : ''}" data-value="${escapeHtml(s)}">${escapeHtml(s)}</div>`;
        }).join("");

        const statusDropdownHtml = `
          <div class="cdd-wrapper inline-edit-cdd w-full relative" data-field="item_status" style="min-width: 155px;">
            <div class="cdd-trigger bg-white cursor-pointer flex items-center justify-between" style="min-height:36px; padding:6px 10px; border:1.5px solid #6366f1; border-radius:6px; box-shadow:0 0 0 2px rgba(99,102,241,0.15)">
              <span class="cdd-selected-label truncate text-[0.92rem] text-slate-800">${escapeHtml(currentStatusLabel)}</span>
              <svg class="cdd-chevron w-4 h-4 ml-2 text-indigo-500 transition-transform duration-200 flex-shrink-0" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd" />
              </svg>
            </div>
            <div class="cdd-list z-50">
              <div class="cdd-option ${!editedRowData.item_status ? 'selected' : ''}" data-value="">— Select Status —</div>
              ${statusCddOptions}
            </div>
          </div>
        `;

        tr.innerHTML = `
          <td class="px-5 py-3.5 text-slate-400 text-sm">${rowNum}</td>
          <td class="px-5 py-3.5">
            <input type="text" class="row-edit-input" data-field="item_name" value="${escapeHtml(editedRowData.item_name || "")}">
          </td>
          <td class="px-5 py-3.5">
            <input type="text" class="row-edit-input" data-field="brand" value="${escapeHtml(editedRowData.brand || "")}">
          </td>
          <td class="px-5 py-3.5">
            ${typeDropdownHtml}
          </td>
          <td class="px-5 py-3.5">
            ${statusDropdownHtml}
          </td>
          <td class="px-5 py-3.5">
            <input type="text" class="row-edit-input" data-field="SN_Number" value="${escapeHtml(String(editedRowData.SN_Number || ""))}">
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
          <td class="px-5 py-3.5 font-semibold text-slate-800 editable-cell cursor-pointer hover:bg-slate-50 transition-colors"
              data-id="${escapeHtml(record.ID)}">${escapeHtml(record.item_name || "—")}</td>
          <td class="px-5 py-3.5 text-slate-600 editable-cell cursor-pointer hover:bg-slate-50 transition-colors"
              data-id="${escapeHtml(record.ID)}">${escapeHtml(record.brand || "—")}</td>
          <td class="px-5 py-3.5 editable-cell cursor-pointer hover:bg-slate-50 transition-colors"
              data-id="${escapeHtml(record.ID)}">
            <span class="text-slate-700 font-medium">${escapeHtml(typeName)}</span>
          </td>
          <td class="px-5 py-3.5">
            <span class="px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap inline-block status-badge-clickable"
                  style="border: 1px solid transparent; ${badgeStyle}"
                  data-id="${escapeHtml(record.ID)}"
                  data-status="${escapeHtml(recStatus)}"
                  title="Click to cycle status">${escapeHtml(recStatus) || "—"}</span>
          </td>
          <td class="px-5 py-3.5 text-slate-600 editable-cell cursor-pointer hover:bg-slate-50 transition-colors" data-id="${escapeHtml(record.ID)}">${escapeHtml(String(record.SN_Number || "—"))}</td>
          <td class="px-5 py-3.5 text-slate-400 text-sm">${createdDate}</td>
          <td class="px-5 py-3.5 text-right w-[160px]">
            <div class="flex items-center justify-end gap-2">
              ${isShowingDeleted
            ? `<button class="btn-restore-row" data-id="${escapeHtml(record.ID)}" data-name="${escapeHtml(record.item_name || "")}">RESTORE</button>`
            : `<button class="btn-delete-row" data-id="${escapeHtml(record.ID)}" data-name="${escapeHtml(record.item_name || "")}">DELETE</button>`
          }
            </div>
          </td>
        `;
      }

      tableBody.appendChild(tr);

      // ── Wire events ──
      if (isEditing) {
        // Input changes → sync editedRowData
        tr.querySelectorAll(".row-edit-input").forEach(input => {
          input.addEventListener("input", e => {
            editedRowData[e.target.dataset.field] = e.target.value;
          });
          input.addEventListener("change", e => {
            editedRowData[e.target.dataset.field] = e.target.value;
          });
          input.addEventListener("keydown", e => {
            if (e.key === "Enter" && e.target.tagName !== "TEXTAREA") saveEditedRow();
            if (e.key === "Escape") cancelEditMode();
          });
        });

        // Wire inline edit custom dropdowns
        tr.querySelectorAll(".inline-edit-cdd").forEach(wrapper => {
          const trigger = wrapper.querySelector(".cdd-trigger");
          const list = wrapper.querySelector(".cdd-list");
          const label = wrapper.querySelector(".cdd-selected-label");
          const field = wrapper.dataset.field; // _typeId or item_status

          trigger.addEventListener("click", e => {
            e.stopPropagation();
            const isOpen = list.classList.contains("open");
            // Find other inline dropdowns that are open and close them
            document.querySelectorAll(".inline-edit-cdd .cdd-list.open").forEach(l => {
              if (l !== list) {
                l.classList.remove("open");
                if (l.parentElement) {
                  const siblingTrigger = l.parentElement.querySelector(".cdd-trigger");
                  if (siblingTrigger) siblingTrigger.classList.remove("active");
                }
              }
            });
            list.classList.toggle("open", !isOpen);
            trigger.classList.toggle("active", !isOpen);
          });

          list.addEventListener("click", e => {
            e.stopPropagation();
            const opt = e.target.closest(".cdd-option");
            if (!opt) return;

            label.textContent = opt.textContent.trim();
            editedRowData[field] = opt.dataset.value;

            list.querySelectorAll(".cdd-option").forEach(o => o.classList.remove("selected"));
            opt.classList.add("selected");

            list.classList.remove("open");
            trigger.classList.remove("active");
          });
        });

        const cancelBtn = tr.querySelector(".btn-cancel-row");
        if (cancelBtn) cancelBtn.addEventListener("click", () => cancelEditMode());
        const saveBtn = tr.querySelector(".btn-save-row");
        if (saveBtn) saveBtn.addEventListener("click", () => saveEditedRow());

      } else {
        // Click any editable cell → enter edit mode
        tr.querySelectorAll(".editable-cell").forEach(cell => {
          cell.addEventListener("click", () => startInlineEdit(record));
        });

        // Status badge → double-click to toggle status
        const statusBadge = tr.querySelector(".status-badge-clickable");
        if (statusBadge) {
          statusBadge.addEventListener("dblclick", e => {
            e.stopPropagation();
            toggleItemStatus(record.ID, getRecordStatus(record));
          });
          statusBadge.addEventListener("click", e => e.stopPropagation());
        }
      }

      // Delete button (present in both editing and normal rows)
      const delBtn = tr.querySelector(".btn-delete-row");
      if (delBtn) {
        delBtn.addEventListener("click", e => {
          e.stopPropagation();
          openDeleteModal(record.ID, record.item_name);
        });
      }

      const restoreBtn = tr.querySelector(".btn-restore-row");
      if (restoreBtn) {
        restoreBtn.addEventListener("click", e => {
          e.stopPropagation();
          restoreRecord(record.ID, record.item_name);
        });
      }
    });

    pageInfo.textContent = `Showing ${start + 1}–${Math.min(end, filteredRecords.length)} of ${filteredRecords.length} items`;
  }

  /* ────────────────────────────────────────────
     ⑯ PAGINATION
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
    pages.forEach(p => {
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
     ⑰ ADD RECORD
  ──────────────────────────────────────────── */
  // Wire custom dropdown value tracking for the form
  // The cddPopulate helper replaces the list options; we re-attach listeners after populating.
  function wireFormDropdownListeners() {
    // Item Type form dropdown
    const itList = $("cdd-form-itemtype-list");
    if (itList) {
      itList.addEventListener("click", e => {
        const opt = e.target.closest(".cdd-option");
        if (!opt) return;
        formItemTypeValue = opt.dataset.value;
        formItemTypeLabel = opt.textContent.trim();
        $("f_item_type").value = formItemTypeValue;
      });
    }

    // Item Status form dropdown
    const stList = $("cdd-form-status-list");
    if (stList) {
      stList.addEventListener("click", e => {
        const opt = e.target.closest(".cdd-option");
        if (!opt) return;
        formItemStatusValue = opt.dataset.value;
        formItemStatusLabel = opt.textContent.trim();
        $("f_item_status").value = formItemStatusValue;
      });
    }
  }

  addItemForm.addEventListener("submit", async e => {
    e.preventDefault();

    const snNumber = $("f_sn_number").value.trim();
    const itemName = $("f_item_name").value.trim();
    const brand = $("f_brand").value.trim();
    const itemTypeVal = $("f_item_type").value;
    const statusVal = $("f_item_status").value;
    const alphaNumRegex = /^[A-Za-z0-9\s]+$/;

    // Simple validation
    if (!itemName) return showToast("Item Name is required.", "error");
    if (!alphaNumRegex.test(itemName)) return showToast("Item Name only allows alphabets, numbers, and spaces.", "error");
    if (!brand) return showToast("Brand is required.", "error");
    if (!itemTypeVal) return showToast("Please select an Item Type.", "error");
    if (!statusVal) return showToast("Please select an Item Status.", "error");

    try {
      const resp = await ZOHO.CREATOR.DATA.addRecords({
        app_name: CONFIG.app_name,
        form_name: CONFIG.form_name,
        payload: {
          data: {
            SN_Number: snNumber ? String(snNumber) : undefined,
            item_name: itemName,
            Item_Type: itemTypeVal,   // send ID for lookup field
            brand: brand,
            item_status: statusVal,
            Delete_Flag: ["false"]
          }
        },
      });

      const newId = resp?.data?.ID;
      showToast("Item added successfully! 🎉");
      addItemForm.reset();
      resetFormDropdownState();

      // Reset custom dropdown labels
      const resetCdd = (triggerId, placeholder) => {
        const t = $(triggerId);
        if (t) t.querySelector(".cdd-selected-label").textContent = placeholder;
      };
      resetCdd("cdd-form-itemtype-trigger", "Select item type…");
      // Instead of generic placeholder, reset to default 'Available'
      const statusTrigger = $("cdd-form-status-trigger");
      if (statusTrigger) statusTrigger.querySelector(".cdd-selected-label").textContent = "Available";

      panelOpen = false;
      addItemPanel.classList.remove("open");
      btnAddIcon.textContent = "＋";
      btnAddText.textContent = "Add Item";

      // If status is Assigned, redirect to Assignment widget
      if (statusVal === "Assigned" && newId) {
        showToast("Redirecting to Assignment page...", "success");
        setTimeout(() => {
          // Following user's suggested pattern for redirection
          // const query = new URLSearchParams({ itemId: newId }).toString();
          // Adjusting the suggested path to match the actual app name and context
          // Put params BEFORE the hash
          const targetUrl = `https://creatorapp.zoho.in/demo1ashapurasoftech/environment/development/asset-assignment-management/#Page:assignment1?itemId=${newId}`;
          ZOHO.CREATOR.UTIL.navigateParentURL(targetUrl);
        }, 1000);
      } else {
        await fetchAllRecords();
      }
    } catch (err) {
      console.error("Add record error:", err);
      showToast("Failed to add item. Please try again.", "error");
    }
  });

  // Reset button also resets custom dropdown labels
  formResetBtn.addEventListener("click", () => {
    resetFormDropdownState();
    setTimeout(() => {
      const resetCdd = (triggerId, placeholder) => {
        const t = $(triggerId);
        if (t) t.querySelector(".cdd-selected-label").textContent = placeholder;
        const l = t && t.closest(".cdd-wrapper");
        if (l) l.querySelectorAll(".cdd-option").forEach(o => {
          o.classList.toggle("selected", o.dataset.value === "");
        });
      };
      resetCdd("cdd-form-itemtype-trigger", "Select item type…");
      resetCdd("cdd-form-status-trigger", "Select status…");
    }, 0);
  });

  /* ────────────────────────────────────────────
     ⑱ INLINE EDITING LOGIC
  ──────────────────────────────────────────── */
  function startInlineEdit(record) {
    editingRowId = record.ID;
    originalRowData = { ...record };
    // Flatten for easy editing
    editedRowData = {
      item_name: record.item_name || "",
      brand: record.brand || "",
      SN_Number: record.SN_Number || "",
      item_status: getRecordStatus(record),
      _typeId: getRecordItemTypeId(record),
    };

    // Ensure enough bottom space so the absolute dropdowns are perfectly visible and not clipped
    tableWrapper.style.paddingBottom = "280px";

    renderTable();

    setTimeout(() => {
      const firstInput = tableBody.querySelector(".row-edit-input");
      if (firstInput) firstInput.focus();
    }, 0);
  }

  function cancelEditMode() {
    editingRowId = null;
    editedRowData = {};
    originalRowData = {};
    tableWrapper.style.paddingBottom = "0px";
    renderTable();
  }

  async function saveEditedRow() {
    if (!editingRowId) return;

    const itemName = (editedRowData.item_name || "").trim();
    const brand = (editedRowData.brand || "").trim();
    const snNumber = editedRowData.SN_Number;
    const typeId = editedRowData._typeId;
    const status = editedRowData.item_status;
    const alphaNumRegex = /^[A-Za-z0-9\s]+$/;

    if (!itemName) return showToast("Item Name is required.", "error");
    if (!alphaNumRegex.test(itemName)) return showToast("Item Name only allows alphabets, numbers, and spaces.", "error");
    if (!brand) return showToast("Brand is required.", "error");

    setLoading(true);
    try {
      await ZOHO.CREATOR.DATA.updateRecordById({
        app_name: CONFIG.app_name,
        report_name: CONFIG.report_name,
        id: editingRowId,
        payload: {
          data: {
            item_name: itemName,
            brand: brand,
            SN_Number: snNumber ? String(snNumber) : undefined,
            Item_Type: typeId || undefined,
            item_status: status || undefined,
          }
        },
      });

      showToast("Item updated successfully! ✓");
      editingRowId = null;
      tableWrapper.style.paddingBottom = "0px";
      await fetchAllRecords();
    } catch (err) {
      console.error("Save row error:", err);
      showToast("Failed to save item. Please try again.", "error");
      setLoading(false);
    }
  }



  // Global ESC → cancel editing
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && editingRowId) cancelEditMode();
  });

  /* ────────────────────────────────────────────
     SHARED HELPERS (used by toggleItemStatus & delete safeguard)
  ──────────────────────────────────────────── */
  function getLookupId(value) {
    if (!value) return "";
    if (typeof value === "object") return String(value.ID || "");
    return String(value);
  }

  async function getAssignmentsForItem(itemId) {
    const assignmentsRes = await ZOHO.CREATOR.DATA.getRecords({
      app_name: CONFIG.app_name,
      report_name: CONFIG.assignments_report,
      max_records: 500
    });
    const allAssignments = assignmentsRes?.data || [];

    const assignedAssignments = allAssignments.filter((rec) => {
      const status = String(rec.assignment_status || rec.Assignment_Status || "").toLowerCase();
      return status === "assigned";
    });

    const itemAssignments = assignedAssignments.filter((rec) => {
      const itemLookup = rec.Item || rec.item || rec.Items || rec.items;
      const assignedItemId = getLookupId(itemLookup);
      return assignedItemId && assignedItemId === String(itemId);
    });

    // Collect user names for display
    const users = [];
    const userSet = new Set();
    itemAssignments.forEach((rec) => {
      const userLookup = rec.Assigned_User || rec.assigned_user || rec.User || rec.user;
      let userName = "";
      if (userLookup && typeof userLookup === "object") {
        userName = String(userLookup.display_value || userLookup.user_name || userLookup.name || userLookup.ID || "").trim();
      } else if (userLookup) {
        userName = String(userLookup).trim();
      }
      if (userName && !userSet.has(userName)) {
        userSet.add(userName);
        users.push(userName);
      }
    });

    console.log(`Found ${itemAssignments.length} active assignments for item ${itemId}`);
    return { assignments: itemAssignments, users };
  }

  /* ────────────────────────────────────────────
     STATUS TOGGLE (double-click on status badge)
     Available/Assigned → Under Maintenance (return assignments + set date)
     Under Maintenance  → Available
  ──────────────────────────────────────────── */
  async function toggleItemStatus(recordId, currentStatus) {
    const newStatus = getNextStatus(currentStatus);

    // If going to Under Maintenance and currently Assigned, return all assignments first
    if (newStatus === "Under Maintenance") {
      setLoading(true);
      try {
        const assignmentData = await getAssignmentsForItem(recordId);
        if (assignmentData.assignments.length > 0) {
          // Get current date in Creator format (DD-MMM-YYYY)
          const now = new Date();
          const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
          const todayCreatorFmt = `${String(now.getDate()).padStart(2, '0')}-${months[now.getMonth()]}-${now.getFullYear()}`;

          for (const rec of assignmentData.assignments) {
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
          console.log(`✅ Returned ${assignmentData.assignments.length} assignment(s) for item ${recordId}`);
        }
      } catch (err) {
        console.warn("Failed to return assignments:", err);
        setLoading(false);
        showToast("Error returning assignments. Please try again.", "error");
        return;
      }
    }

    // Now update the item status
    setLoading(true);
    try {
      await ZOHO.CREATOR.DATA.updateRecordById({
        app_name: CONFIG.app_name,
        report_name: CONFIG.report_name,
        id: recordId,
        payload: {
          data: {
            item_status: newStatus
          }
        },
      });

      // Update local cache
      allRecords = allRecords.map(r =>
        r.ID === recordId ? { ...r, item_status: newStatus, Item_Status: newStatus } : r
      );
      localStorage.setItem(CACHE_KEY, JSON.stringify(allRecords));

      showToast(`Status updated to "${newStatus}"`);
      await fetchAllRecords();
    } catch (err) {
      console.error("Toggle status err:", err);
      showToast("Failed to update status", "error");
      setLoading(false);
    }
  }

  /* ────────────────────────────────────────────
     ⑳ DELETE MODAL
  ──────────────────────────────────────────── */
  function openDeleteModal(id, name) {
    deleteTargetId = id;
    deleteTargetName = name;
    deleteItemName.textContent = name || "this item";
    deleteModal.classList.remove("hidden");
  }

  function closeDeleteModalFn() {
    deleteModal.classList.add("hidden");
    deleteTargetId = null;
  }

  cancelDelete.addEventListener("click", closeDeleteModalFn);
  deleteModal.addEventListener("click", e => {
    if (e.target === deleteModal) closeDeleteModalFn();
  });

  confirmDelete.addEventListener("click", async () => {
    if (!deleteTargetId) return;

    // ── SAFEGUARD: Block delete if item has active assignments ──
    try {
      setLoading(true);
      const assignedData = await getAssignmentsForItem(deleteTargetId);
      setLoading(false);
      if (assignedData && assignedData.assignments && assignedData.assignments.length > 0) {
        const userNames = assignedData.users.length
          ? assignedData.users.join(", ")
          : `${assignedData.assignments.length} user(s)`;
        showToast(`Cannot delete "${deleteTargetName}". This item is currently assigned to: ${userNames}. Return the item first.`, "error");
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
        showToast("Failed to delete item.", "error");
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

        // Update memory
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
     ㉑ EVENT LISTENERS – Controls
  ──────────────────────────────────────────── */

  // Wire up inline header sort arrows
  (function initColumnFilters() {
    document.querySelectorAll('.inline-sort-btn[data-inline-sort]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const sortKey = btn.dataset.inlineSort;
        const prefix = `${sortKey.split('_')[0]}_`;

        const existingIdx = colSorts.findIndex((s) => s.startsWith(prefix));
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
  })();

  let searchDebounceTimer;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(applyFiltersAndRender, 280);
  });

  filterStatus.addEventListener("change", applyFiltersAndRender);
  filterItemType.addEventListener("change", applyFiltersAndRender);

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

    // Perform manual sync
    fetchAllRecords(true).finally(() => {
      setTimeout(() => {
        isRefreshing = false;
        btnRefresh.classList.remove("opacity-50", "cursor-not-allowed");
      }, 1200);
    });
  });

  /* ────────────────────────────────────────────
     ㉒ HELPERS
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
      return (
        d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) +
        " " +
        d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
      );
    } catch (_) {
      return dateStr;
    }
  }

  /* ────────────────────────────────────────────
     ㉓ INIT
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

  window.addEventListener("load", async function () {
    if (typeof ZOHO === "undefined" || typeof ZOHO.CREATOR === "undefined") {
      console.error("ZOHO SDK not found – ensure widget-sdk.js is loaded.");
      showInitError(
        "ZOHO SDK not found. The <code>widget-sdk.js</code> file may be missing or failed to parse."
      );
      return;
    }

    console.log("✅ ZOHO SDK loaded. Initialising Items widget…");

    // 1. Initial render from cache (instant)
    loadFromCache();

    // 2. Fetch Form Meta to populate Item Status Picklist dynamically
    await fetchItemStatusOptionsConfig();

    // 3. Wire custom form dropdown listeners
    wireFormDropdownListeners();

    // 4. Fetch item types + Background sync in parallel
    await Promise.all([
      fetchItemTypes(),
      fetchAllRecords(),
    ]);
  });

})();
