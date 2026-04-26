/* ================================================================
   Assignment Management Widget – main.js
   Zoho Creator Custom Widget | ZDK
   ================================================================ */

(function () {
  "use strict";

  /* ────────────────────────────────────────────
     ① CONFIGURATION
  ──────────────────────────────────────────── */
  const CONFIG = {
    app_name: "asset-assignment-management", // assume same app name as items
    report_name: "assignments_Report",
    form_name: "assignment",
    users_report: "users_Report",
    items_report: "items_Report",
    item_types_report: "item_types_Report" // Just in case, though items hold type
  };

  /* ────────────────────────────────────────────
     ② STATE
  ──────────────────────────────────────────── */
  let allRecords = [];
  let filteredRecords = [];

  let usersList = [];    // [{ value: ID, label: user_name }]
  let usersMap = {};     // { ID: user_name }
  let usersStatusMap = {}; // { userID: status }

  let itemsList = [];    // [{ value: ID, label: item_name, typeLabel, typeId }]
  let itemsMap = {};     // { ID: { name, typeId, typeName } }

  let itemTypesList = []; // Array of types
  let itemTypesMap = {};  // map of types
  let itemTypesStatusMap = {}; // { typeId: status }

  let currentPage = 1;
  let perPage = 10;

  let reassignTargetId = null;
  let reassignUserName = "";

  // Inline Edit State
  let editingRowId = null;
  let originalRowData = {};
  let editedRowData = {};
  // Add these two lines alongside CACHE_KEY and SYNC_KEY
  const FULL_SYNC_KEY = `full_sync_${CONFIG.report_name}`;
  const FORCE_FULL_SYNC_INTERVAL = 5 * 60 * 1000; // 5 minutes
  const CACHE_KEY = `cache_${CONFIG.report_name}`;
  const SYNC_KEY = `last_sync_${CONFIG.report_name}`;

  // Tracks the selected value for the form's custom dropdowns
  let formAssignedUserValue = "";
  let formItemValue = "";

  // ── Column header sort/filter state ──
  let colSorts = [];          // Array of active column sort keys, e.g. ["user_asc", "assigned_desc"]
  let colStatusFilter = "";   // Status column filter value, e.g. "Assigned", "Returned", ""
  // Column value filters for User, Item, Item Type (selected display value or "")
  const columnFilters = {
    user: "",
    item: "",
    itemType: ""
  };

  /* ────────────────────────────────────────────
     ③ DOM REFERENCES
  ──────────────────────────────────────────── */
  const $ = (id) => document.getElementById(id);

  const btnToggleAdd = $("btnToggleAdd");
  const btnAddIcon = $("btnAddIcon");
  const btnAddText = $("btnAddText");
  const addPanel = $("addPanel");
  const addForm = $("addForm");
  const formResetBtn = $("formResetBtn");

  const searchInput = $("searchInput");
  const filterStatus = $("filterStatus");
  const filterUser = $("filterUser");
  const filterItemType = $("filterItemType");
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
  const statReturned = $("statReturned");
  const statReassigned = $("statReassigned");
  const statMaintenance = $("statMaintenance");



  const reassignModal = $("reassignModal");
  const confirmReassign = $("confirmReassign");
  const cancelReassign = $("cancelReassign");
  const rItem = $("r_item");
  const rItemType = $("r_item_type");
  const rAssignedDate = $("r_assigned_date");
  const rStatus = $("r_status");
  const rAssignedUser = $("r_assigned_user");

  const toastContainer = $("toastContainer");

  // Status change modal refs
  const statusModal = $("statusModal");
  const confirmStatusChange = $("confirmStatusChange");
  const cancelStatusChange = $("cancelStatusChange");
  const smUser = $("sm_user");
  const smItem = $("sm_item");
  const smCurrentStatus = $("sm_current_status");
  const smAssignedDate = $("sm_assigned_date");
  const smReturnDateGroup = $("sm_return_date_group");
  const smReturnDate = $("sm_return_date");
  let statusChangeTargetId = null;
  let statusChangeRecord = null;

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
    if (!panelOpen) {
      addPanel.style.overflow = "hidden";
    } else {
      $("f_assigned_date").value = localDateISO(); // use local date, not UTC
    }
    addPanel.classList.toggle("open", panelOpen);
    btnAddIcon.textContent = panelOpen ? "✕" : "＋";
    btnAddText.textContent = panelOpen ? "Close" : "Add Assignment";
  });

  addPanel.addEventListener("transitionend", function (e) {
    if (e.propertyName === "max-height" && panelOpen) {
      addPanel.style.overflow = "visible";
    }
  });

  /* ────────────────────────────────────────────
     ⑦ FETCH LOOKUP DATA
  ──────────────────────────────────────────── */
  async function fetchLookups() {
    try {
      // Check for itemId in URL first (can be in search or hash)
      // Following user's suggested pattern for parameter detection
      const params = new URLSearchParams(window.location.search);
      let itemIdFromUrl = params.get("itemId");

      // Fallback for cases where params are in the hash or top window (common in Zoho)
      if (!itemIdFromUrl) {
        const getFallbackParam = (key) => {
          // In fetchLookups(), replace the param detection block with this:
          const params = new URLSearchParams(window.location.search);
          let itemIdFromUrl = params.get("itemId");

          // Fallback: check top window (Zoho wraps widgets in iframes)
          if (!itemIdFromUrl) {
            try {
              const topParams = new URLSearchParams(window.top.location.search);
              itemIdFromUrl = topParams.get("itemId");
            } catch (e) {
              // cross-origin blocked, ignore
            }
          }

          console.log("🔍 itemId from URL:", itemIdFromUrl);
        };
        itemIdFromUrl = getFallbackParam("itemId");
      }

      console.log("🔍 Detected itemId:", itemIdFromUrl);
      if (!itemIdFromUrl) {
        console.log("Full Location:", window.location.href);
        try { console.log("Top Location:", window.top.location.href); } catch (e) { }
      }

      // Create wrappers referencing ZDK if available, else fallback to ZOHO.CREATOR.DATA
      const getRecs = async (params) => {
        if (typeof ZDK !== "undefined" && ZDK.Apps && ZDK.Apps.CREATOR && ZDK.Apps.CREATOR.Data) {
          return await ZDK.Apps.CREATOR.Data.getRecords(params);
        } else {
          return await ZOHO.CREATOR.DATA.getRecords(params);
        }
      };

      // 1. Fetch Users
      const usersRes = await getRecs({
        app_name: CONFIG.app_name,
        report_name: CONFIG.users_report,
        max_records: 200,
        criteria: '(Delete_Flag == "false")'
      });
      const uData = usersRes?.data || [];
      usersList = [];
      usersStatusMap = {};
      uData.forEach(u => {
        const name = u.user_name || u.User_Name || u.Name || u.ID;
        const userStatus = u.status || u.Status || "Active";
        usersMap[u.ID] = name;
        usersStatusMap[u.ID] = userStatus;
        usersList.push({ value: u.ID, label: name });
      });
      window.cddPopulate("cdd-form-user-trigger", "cdd-form-user-list", "f_assigned_user", usersList, "Select user…");
      window.cddPopulate("cdd-filteruser-trigger", "cdd-filteruser-list", "filterUser", [...usersList], "All Users");

      // 2. Fetch Item Types
      const typesRes = await getRecs({
        app_name: CONFIG.app_name,
        report_name: CONFIG.item_types_report,
        max_records: 200,
        criteria: '(Delete_Flag == "false")' // Fetch all so we can map inactive ones too
      });
      const tData = typesRes?.data || [];
      console.log("📋 Raw Item Types Data:", tData);
      itemTypesList = [];
      itemTypesStatusMap = {};
      tData.forEach(t => {
        let name = t.item_type_name || t.Item_Type_Name || t.ID;
        let tStatus = (t.status || t.Status || "").toLowerCase();
        itemTypesMap[t.ID] = name;
        itemTypesStatusMap[t.ID] = tStatus;
        console.log(`✅ Type ${t.ID}: name="${name}", status="${tStatus}"`);
        // Optionally filter out inactive ones from list if needed, but for filtering it's good to have all
        itemTypesList.push({ value: t.ID, label: name });
      });
      console.log("📊 Final itemTypesStatusMap:", itemTypesStatusMap);
      window.cddPopulate("cdd-filtertype-trigger", "cdd-filtertype-list", "filterItemType", [...itemTypesList], "All Types");

      // 3. Fetch Items
      // Restore dynamic criteria: if redirecting, fetch the specific item. Else fetch available.
      const itemsCriteria = '(Delete_Flag == "false")';

      const itemsRes = await getRecs({
        app_name: CONFIG.app_name,
        report_name: CONFIG.items_report,
        max_records: 200,
        criteria: itemsCriteria
      });
      const iData = itemsRes?.data || [];
      itemsList = [];
      iData.forEach(i => {
        const name = i.item_name || i.Item_Name || i.ID;
        let typeId = "";
        let typeName = "Unknown Type";
        if (i.Item_Type && typeof i.Item_Type === "object") {
          typeId = i.Item_Type.ID;
          typeName = i.Item_Type.item_type_name || itemTypesMap[typeId] || typeId;
        } else {
          typeId = String(i.Item_Type || "");
          typeName = itemTypesMap[typeId] || typeId;
        }
        const iStatus = (i.item_status || i.Item_Status || i.Status || "").toLowerCase();
        itemsMap[i.ID] = { name, typeId, typeName, status: iStatus };

        itemsList.push({ value: i.ID, label: name, typeId, typeName });
      });
      window.cddPopulate("cdd-form-item-trigger", "cdd-form-item-list", "f_item", itemsList, "Select item…");

      // Auto-handle URL params if any
      if (itemIdFromUrl) {
        handleUrlParams(itemIdFromUrl);
      }

    } catch (err) {
      console.error("Error fetching lookups:", err);
    }
  }

  /**
   * Automatically populates and locks fields if itemId is present in URL
   */
  function handleUrlParams(itemId) {
    const item = itemsList.find(i => String(i.value) === String(itemId));
    if (item) {
      // 1. Open the panel
      if (!panelOpen) btnToggleAdd.click();

      // 2. Set Item
      window.cddSetValue("cdd-form-item-trigger", "cdd-form-item-list", "f_item", item.value, item.label);
      formItemValue = item.value;

      // 3. Set Status to 'Assigned' (Radio buttons)
      const radio = document.querySelector('input[name="assignment_status"][value="Assigned"]');
      if (radio) radio.checked = true;

      // 4. Visual Locking & Disabling
      const itemWrapper = $("cdd-form-item-trigger").closest(".cdd-wrapper");
      if (itemWrapper) itemWrapper.classList.add("cdd-locked");

      // Disable the radio group
      document.querySelectorAll('input[name="assignment_status"]').forEach(r => {
        r.disabled = true;
        r.parentElement.style.opacity = "0.7";
        r.parentElement.style.cursor = "not-allowed";
      });

      showToast("Item details pre-filled and locked.", "success");
    }
  }

  /* ────────────────────────────────────────────
     ⑧ FETCH / SYNC ASSIGNMENTS (Delta Fetching & Caching)
  ──────────────────────────────────────────── */
  function loadFromCache() {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) {
        allRecords = JSON.parse(cached);
        console.log(`📦 Loaded ${allRecords.length} assignments from cache.`);
        applyFiltersAndRender();
      }
    } catch (e) { console.warn("Cache load failed:", e); }
  }

  async function fetchAllRecords(isManual = false) {
    const lastFullSync = localStorage.getItem(FULL_SYNC_KEY);
    const nowTs = Date.now();
    const shouldForceFull = !lastFullSync || (nowTs - parseInt(lastFullSync, 10) > FORCE_FULL_SYNC_INTERVAL);

    if (isManual || shouldForceFull) {
      console.log("🔄 Performing full sync (Manual or Periodic) for Assignments...");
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
        let criteria = "";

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
          criteria = `(Modified_Time > "${formatted}")`;
        }

        const params = {
          app_name: CONFIG.app_name,
          report_name: CONFIG.report_name,
          max_records: 200,
        };
        if (criteria) params.criteria = criteria;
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
          if (err.code === 9280) { data = []; hasMore = false; }
          else throw err;
        }

        data.forEach(r => { recordMap.set(r.ID, r); newBatchCount++; });
      }

      allRecords = Array.from(recordMap.values());
      localStorage.setItem(CACHE_KEY, JSON.stringify(allRecords));

      const now = new Date();
      now.setSeconds(now.getSeconds() - 1);
      localStorage.setItem(SYNC_KEY, now.toISOString().replace("T", " ").slice(0, 19));

      await fetchItemTypeStatusesOnly();
      console.log(`✅ Assignments sync complete. ${newBatchCount} data points.`);
      applyFiltersAndRender();
      setLoading(false);
    } catch (err) {
      console.warn("Assignments sync skipped/failed:", err);
      await fetchItemTypeStatusesOnly();
      setLoading(false);
      applyFiltersAndRender();
    }
  }

  async function fetchItemTypeStatusesOnly() {
    try {
      const res = await ZOHO.CREATOR.DATA.getRecords({
        app_name: CONFIG.app_name,
        report_name: CONFIG.item_types_report,
        max_records: 200,
        criteria: '(Delete_Flag == "false")'
      });

      const typeRows = res?.data || [];
      itemTypesStatusMap = {};
      typeRows.forEach((t) => {
        const id = String(t.ID || "");
        const status = String(t.status || t.Status || "").toLowerCase();
        if (id) {
          itemTypesStatusMap[id] = status;
          console.log(`📌 Type Status Map: ${id} = ${status}`);
        }
      });
      console.log("✅ Item type statuses updated:", itemTypesStatusMap);
    } catch (err) {
      console.warn("Failed to refresh item type statuses:", err);
    }
  }

  /**
   * Filters the add form's item dropdown so that items already assigned are hidden.
   */
  const optimisticallyAssignedItemIds = new Set();

  function updateAvailableItems() {
    if (!itemsList || itemsList.length === 0) return;

    // Collect IDs of items that are currently "Assigned"
    const assignedItemIds = new Set(optimisticallyAssignedItemIds);
    const assignedItemNames = new Set();

    allRecords.forEach(r => {
      const status = r.assignment_status || r.Assignment_Status || r.Status || "";
      if (status.toLowerCase() === "assigned") {
        const itemId = getRecordFieldId(r, ITEM_FIELDS);
        if (itemId) assignedItemIds.add(String(itemId));

        const itemName = getRecordFieldDisplay(r, ITEM_FIELDS, itemsMap);
        if (itemName) assignedItemNames.add(itemName);
      }
    });

    // Filter itemsList to exclude currently assigned items (by ID or exact name)
    const availableItems = itemsList.filter(i => {
      const idMatch = assignedItemIds.has(String(i.value));
      const nameMatch = assignedItemNames.has(i.label);
      return !idMatch && !nameMatch;
    });

    // Re-populate the Add form dropdown
    window.cddPopulate("cdd-form-item-trigger", "cdd-form-item-list", "f_item", availableItems, "Select item…");
  }

  /* ────────────────────────────────────────────
     ⑨ RECORD FIELD HELPERS
  ──────────────────────────────────────────── */
  function getRecordFieldId(record, fieldNames) {
    for (const field of fieldNames) {
      if (record[field]) {
        if (typeof record[field] === "object") return record[field].ID || "";
        return String(record[field]);
      }
    }
    return "";
  }

  function isItemUnderMaintenance(record) {
    const itemId = getRecordFieldId(record, ITEM_FIELDS);
    if (!itemId || !itemsMap[itemId]) return false;
    return itemsMap[itemId].status === "under maintenance";
  }

  function isItemTypeInactive(record) {
    const directTypeObj = record.Item_Type && typeof record.Item_Type === "object" ? record.Item_Type : null;
    const directTypeStatus = directTypeObj
      ? String(directTypeObj.status || directTypeObj.Status || "").toLowerCase()
      : "";
    if (directTypeStatus === "inactive") {
      console.log(`✅ Type is inactive (direct check): ${directTypeObj.name || record.Item_Type}`);
      return true;
    }

    const typeId = _getRecordItemTypeId(record);
    if (!typeId) {
      console.log("⚠️ Could not extract type ID from record");
      return false;
    }
    
    const mapStatus = itemTypesStatusMap[String(typeId)] || "";
    const isInactive = mapStatus === "inactive";
    console.log(`🔍 Type ID: ${typeId}, Map Status: '${mapStatus}', Is Inactive: ${isInactive}`);
    return isInactive;
  }

  function isUserInactive(record) {
    const directUserObj = record.Assigned_User && typeof record.Assigned_User === "object" ? record.Assigned_User : null;
    const directUserStatus = directUserObj
      ? String(directUserObj.status || directUserObj.Status || "").toLowerCase()
      : "";
    if (directUserStatus === "inactive") {
      console.log(`✅ User is inactive (direct check): ${directUserObj.user_name || record.Assigned_User}`);
      return true;
    }

    let userId = null;
    if (record.Assigned_User) {
      if (typeof record.Assigned_User === "object" && record.Assigned_User.ID) {
        userId = record.Assigned_User.ID;
      } else {
        userId = String(record.Assigned_User);
      }
    }

    if (!userId) {
      console.log("⚠️ Could not extract user ID from record");
      return false;
    }
    
    const mapStatus = usersStatusMap[String(userId)] || "";
    const isInactive = mapStatus.toLowerCase() === "inactive";
    console.log(`🔍 User ID: ${userId}, Map Status: '${mapStatus}', Is Inactive: ${isInactive}`);
    return isInactive;
  }

  function getRecordFieldDisplay(record, fieldNames, mapObj) {
    for (const field of fieldNames) {
      if (record[field]) {
        if (typeof record[field] === "object") {
          const id = typeof record[field].ID === "string" ? record[field].ID : "";
          return record[field].display_value || record[field].user_name || record[field].item_name || record[field].item_type_name || (id && mapObj[id]) || id || "";
        }
        return mapObj[record[field]] || String(record[field]);
      }
    }
    return "";
  }

  const ASSIGNED_USER_FIELDS = ["Assigned_User", "assigned_user", "User", "user"];
  const ITEM_FIELDS = ["Item", "item"];
  const ITEM_TYPE_FIELDS = ["Item_Type", "item_type"];

  // Because item_type might not actually be directly on assignment (sometimes it is auto-fetched), fallback to mapped item.
  function _getRecordItemTypeId(r) {
    const directType = getRecordFieldId(r, ITEM_TYPE_FIELDS);
    if (directType) return directType;
    // Fallback to item
    const itemId = getRecordFieldId(r, ITEM_FIELDS);
    if (itemId && itemsMap[itemId]) return itemsMap[itemId].typeId;
    return "";
  }
  function _getRecordItemTypeName(r) {
    const directName = getRecordFieldDisplay(r, ITEM_TYPE_FIELDS, itemTypesMap);
    if (directName && directName !== String(getRecordFieldId(r, ITEM_TYPE_FIELDS))) return directName;
    const typeId = _getRecordItemTypeId(r);
    return itemTypesMap[typeId] || typeId || "—";
  }

  /* ────────────────────────────────────────────
     ⑩ FILTER · SEARCH · SORT
  ──────────────────────────────────────────── */
  function applyFiltersAndRender() {
    const searchText = searchInput.value.trim().toLowerCase();
    const statusVal = filterStatus.value;
    const userVal = filterUser.value;
    const itemTypeVal = filterItemType.value;

    let result = allRecords.filter(r => {
      // Status filter (sidebar)
      if (statusVal) {
        const rStatus = r.assignment_status || r.Assignment_Status || r.Status || "";
        if (rStatus.toLowerCase() !== statusVal.toLowerCase()) return false;
      }
      // User filter (sidebar)
      if (userVal) {
        const rUserId = getRecordFieldId(r, ASSIGNED_USER_FIELDS);
        if (rUserId !== userVal) return false;
      }
      // Item Type filter (sidebar)
      if (itemTypeVal) {
        const rTypeId = _getRecordItemTypeId(r);
        if (rTypeId !== itemTypeVal) return false;
      }

      // ── Column header status filter ──
      if (colStatusFilter) {
        const rSt = r.assignment_status || r.Assignment_Status || r.Status || "";
        if (rSt !== colStatusFilter) return false;
      }

      // ── Column header value filters (User, Item, Item Type) ──
      if (columnFilters.user) {
        const uName = getRecordFieldDisplay(r, ASSIGNED_USER_FIELDS, usersMap) || "";
        if (uName !== columnFilters.user) return false;
      }
      if (columnFilters.item) {
        const iName = getRecordFieldDisplay(r, ITEM_FIELDS, itemsMap) || "";
        if (iName !== columnFilters.item) return false;
      }
      if (columnFilters.itemType) {
        const tName = _getRecordItemTypeName(r) || "";
        if (tName !== columnFilters.itemType) return false;
      }

      return true;
    });

    if (searchText) {
      result = result.filter(r => {
        const userName = getRecordFieldDisplay(r, ASSIGNED_USER_FIELDS, usersMap);
        const itemName = getRecordFieldDisplay(r, ITEM_FIELDS, itemsMap);
        const typeName = _getRecordItemTypeName(r);
        const status = r.assignment_status || r.Assignment_Status || "";
        const haystack = [userName, itemName, typeName, status].join(" ").toLowerCase();
        return haystack.includes(searchText);
      });
    }

    // Determine active sorts: use header arrows, else keep default assigned date desc
    const activeSorts = colSorts.length > 0 ? colSorts : ["assigned_desc"];

    result.sort((a, b) => {
      for (const sortKey of activeSorts) {
        let cmp = 0;
        switch (sortKey) {
          // ─ Date sorts ─
          case "assigned_desc": cmp = parseCreatorDate(b.assigned_date || "") - parseCreatorDate(a.assigned_date || ""); break;
          case "assigned_asc": cmp = parseCreatorDate(a.assigned_date || "") - parseCreatorDate(b.assigned_date || ""); break;
          case "return_desc": cmp = parseCreatorDate(b.return_date || "") - parseCreatorDate(a.return_date || ""); break;
          case "return_asc": cmp = parseCreatorDate(a.return_date || "") - parseCreatorDate(b.return_date || ""); break;
          // ─ User sorts ─
          case "user_asc": {
            const aU = getRecordFieldDisplay(a, ASSIGNED_USER_FIELDS, usersMap) || "";
            const bU = getRecordFieldDisplay(b, ASSIGNED_USER_FIELDS, usersMap) || "";
            cmp = aU.localeCompare(bU);
            break;
          }
          case "user_desc": {
            const aU = getRecordFieldDisplay(a, ASSIGNED_USER_FIELDS, usersMap) || "";
            const bU = getRecordFieldDisplay(b, ASSIGNED_USER_FIELDS, usersMap) || "";
            cmp = bU.localeCompare(aU);
            break;
          }
          // ─ Item sorts ─
          case "item_asc": {
            const aI = getRecordFieldDisplay(a, ITEM_FIELDS, itemsMap) || "";
            const bI = getRecordFieldDisplay(b, ITEM_FIELDS, itemsMap) || "";
            cmp = aI.localeCompare(bI);
            break;
          }
          case "item_desc": {
            const aI = getRecordFieldDisplay(a, ITEM_FIELDS, itemsMap) || "";
            const bI = getRecordFieldDisplay(b, ITEM_FIELDS, itemsMap) || "";
            cmp = bI.localeCompare(aI);
            break;
          }
          // ─ Item Type sorts ─
          case "itemType_asc": {
            const aT = _getRecordItemTypeName(a) || "";
            const bT = _getRecordItemTypeName(b) || "";
            cmp = aT.localeCompare(bT);
            break;
          }
          case "itemType_desc": {
            const aT = _getRecordItemTypeName(a) || "";
            const bT = _getRecordItemTypeName(b) || "";
            cmp = bT.localeCompare(aT);
            break;
          }
          // ─ Status sorts ─
          case "status_asc": {
            const aS = String(a.assignment_status || a.Assignment_Status || a.Status || "");
            const bS = String(b.assignment_status || b.Assignment_Status || b.Status || "");
            cmp = aS.localeCompare(bS);
            break;
          }
          case "status_desc": {
            const aS = String(a.assignment_status || a.Assignment_Status || a.Status || "");
            const bS = String(b.assignment_status || b.Assignment_Status || b.Status || "");
            cmp = bS.localeCompare(aS);
            break;
          }
        }
        if (cmp !== 0) return cmp;
      }
      return 0;
    });

    filteredRecords = result;
    currentPage = 1;
    updateStats();
    updateAvailableItems();
    populateColumnFilters();
    syncColumnFilterUI();
    renderTable();
    renderPagination();
  }

  function updateStats() {
    statTotal.textContent = allRecords.length;
    statAssigned.textContent = allRecords.filter(r => {
      const s = r.assignment_status || r.Assignment_Status || "";
      return s.toLowerCase() === "assigned";
    }).length;
    statReturned.textContent = allRecords.filter(r => {
      const s = r.assignment_status || r.Assignment_Status || "";
      return s.toLowerCase() === "returned";
    }).length;
    statReassigned.textContent = allRecords.filter(r => {
      const s = r.assignment_status || r.Assignment_Status || "";
      return s.toLowerCase() === "reassigned";
    }).length;

    statMaintenance.textContent = allRecords.filter(r => isItemUnderMaintenance(r)).length;
  }

  /* ────────────────────────────────────────────
     ⑪ RENDER TABLE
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
      const userName = getRecordFieldDisplay(record, ASSIGNED_USER_FIELDS, usersMap) || "—";
      const itemName = getRecordFieldDisplay(record, ITEM_FIELDS, itemsMap) || "—";
      const typeName = _getRecordItemTypeName(record) || "—";

      const assignedDateRaw = record.assigned_date || record.assigned_date || "";
      const returnDateRaw = record.return_date || record.return_date || "";

      const assignedDate = assignedDateRaw ? fmtDate(assignedDateRaw) : "—";
      const returnDate = returnDateRaw ? fmtDate(returnDateRaw) : "—";

      const rawStatus = record.assignment_status || record.Assignment_Status || record.Status || "Unknown";
      const rStatus = isItemUnderMaintenance(record) ? "Under Maintenance" : rawStatus;
      const badgeStyle = getStatusBadgeStyle(rStatus);

      const isReassigned = record.Is_Reassigned || record.is_reassigned || "false";
      const rStatusForBtn = record.assignment_status || record.Assignment_Status || record.Status || "";
      const canReassign = String(isReassigned).toLowerCase() === "false"
        && rStatusForBtn.toLowerCase() !== "reassigned";
      const isBlockedByInactiveType = isItemTypeInactive(record);
      const isBlockedByInactiveUser = isUserInactive(record);

      const isEditing = record.ID === editingRowId;

      const tr = document.createElement("tr");
      tr.className = `data-row border-b border-slate-100 ${isEditing ? "editing-row" : ""}`;
      // Apply blocking background for inactive item type or user
      if ((isBlockedByInactiveType || isBlockedByInactiveUser) && !isEditing) {
        tr.style.cssText = "background-color: #fff1f2 !important; opacity: 0.7;";
        tr.classList.add("blocked-row");
      }

      if (isEditing) {
        let currentUserId = editedRowData._userId || getRecordFieldId(record, ASSIGNED_USER_FIELDS);
        let currentUserLabel = usersMap[currentUserId] || "— Select User —";
        const userCddOptions = usersList.map(u => {
          const isSelected = currentUserId === u.value;
          if (isSelected) currentUserLabel = u.label;
          return `<div class="cdd-option ${isSelected ? 'selected' : ''}" data-value="${escapeHtml(u.value)}">${escapeHtml(u.label)}</div>`;
        }).join("");
        const userDropdownHtml = `
          <div class="cdd-wrapper inline-edit-cdd w-full relative" data-field="_userId" style="min-width: 120px;">
            <div class="cdd-trigger bg-white cursor-pointer flex items-center justify-between" style="min-height:36px; padding:6px 10px; border:1.5px solid #6366f1; border-radius:6px; box-shadow:0 0 0 2px rgba(99,102,241,0.15)">
              <span class="cdd-selected-label truncate text-[0.92rem] text-slate-800">${escapeHtml(currentUserLabel)}</span>
              <svg class="cdd-chevron w-4 h-4 ml-2 text-indigo-500 transition-transform duration-200 flex-shrink-0" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd" />
              </svg>
            </div>
            <div class="cdd-list z-50">
              <div class="cdd-option ${!currentUserId ? 'selected' : ''}" data-value="">— Select User —</div>
              ${userCddOptions}
            </div>
          </div>
        `;

        let currentItemId = editedRowData._itemId || getRecordFieldId(record, ITEM_FIELDS);
        let currentItemLabel = itemsMap[currentItemId] ? itemsMap[currentItemId].name : itemName;

        let allItemsMerged = itemsList.filter(i => {
          if (i.value === currentItemId) return true;
          const status = (itemsMap[i.value]?.status || "").toLowerCase();
          return status === "available";
        });
        const itemCddOptions = allItemsMerged.map(i => {
          const isSelected = currentItemId === i.value;
          return `<div class="cdd-option ${isSelected ? 'selected' : ''}" data-value="${escapeHtml(i.value)}">${escapeHtml(i.label)}</div>`;
        }).join("");
        const itemDropdownHtml = `
          <div class="cdd-wrapper inline-edit-cdd inline-item-cdd w-full relative" data-field="_itemId" style="min-width: 120px;">
            <div class="cdd-trigger bg-white cursor-pointer flex items-center justify-between" style="min-height:36px; padding:6px 10px; border:1.5px solid #6366f1; border-radius:6px; box-shadow:0 0 0 2px rgba(99,102,241,0.15)">
              <span class="cdd-selected-label truncate text-[0.92rem] text-slate-800">${escapeHtml(currentItemLabel)}</span>
              <svg class="cdd-chevron w-4 h-4 ml-2 text-indigo-500 transition-transform duration-200 flex-shrink-0" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd" />
              </svg>
            </div>
            <div class="cdd-list z-50">
              <div class="cdd-option ${!currentItemId ? 'selected' : ''}" data-value="">— Select Item —</div>
              ${itemCddOptions}
            </div>
          </div>
        `;

        const statusOpts = ["Assigned", "Returned", "Reassigned", "Under Maintenance"];
        let currentStatusId = editedRowData.assignment_status || rStatus;
        const statusCddOptions = statusOpts.map(s => {
          const isSelected = currentStatusId === s;
          return `<div class="cdd-option ${isSelected ? 'selected' : ''}" data-value="${escapeHtml(s)}">${escapeHtml(s)}</div>`;
        }).join("");
        const statusDropdownHtml = `
          <div class="cdd-wrapper inline-edit-cdd w-full relative" data-field="assignment_status" style="min-width: 110px;">
            <div class="cdd-trigger bg-white cursor-pointer flex items-center justify-between" style="min-height:36px; padding:6px 10px; border:1.5px solid #6366f1; border-radius:6px; box-shadow:0 0 0 2px rgba(99,102,241,0.15)">
              <span class="cdd-selected-label truncate text-[0.92rem] text-slate-800">${escapeHtml(currentStatusId)}</span>
              <svg class="cdd-chevron w-4 h-4 ml-2 text-indigo-500 transition-transform duration-200 flex-shrink-0" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z" clip-rule="evenodd" />
              </svg>
            </div>
            <div class="cdd-list z-50">
              ${statusCddOptions}
            </div>
          </div>
        `;

        // Safely format dates for <input type="date">
        const fmtD = (dtStr) => {
          if (!dtStr) return "";
          try {
            const monthMap = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
            const cm = String(dtStr).match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
            if (cm) {
              const monIdx = monthMap[cm[2]];
              if (monIdx !== undefined) {
                return `${cm[3]}-${String(monIdx + 1).padStart(2, "0")}-${String(cm[1]).padStart(2, "0")}`;
              }
            }
            const d = new Date(dtStr);
            if (isNaN(d.valueOf())) return "";
            const m2 = d.getMonth() + 1, dy = d.getDate();
            return `${d.getFullYear()}-${m2 < 10 ? "0" + m2 : m2}-${dy < 10 ? "0" + dy : dy}`;
          } catch (e) { return ""; }
        };

        tr.innerHTML = `
          <td class="px-5 py-3.5 text-slate-400 text-sm">${rowNum}</td>
          <td class="px-5 py-3.5">${userDropdownHtml}</td>
          <td class="px-5 py-3.5">${itemDropdownHtml}</td>
          <td class="px-5 py-3.5">
            <span class="text-slate-700 font-medium inline-item-type-label">${escapeHtml(typeName)}</span>
          </td>
          <td class="px-5 py-3.5">
            <input type="date" class="row-edit-input" data-field="assigned_date" value="${fmtD(editedRowData.assigned_date || assignedDateRaw)}">
          </td>
          <td class="px-5 py-3.5">
            <input type="date" class="row-edit-input" data-field="return_date" value="${fmtD(editedRowData.return_date || returnDateRaw)}">
          </td>
          <td class="px-5 py-3.5">${statusDropdownHtml}</td>
          <td class="px-5 py-3.5 text-right min-w-[260px]">
            <div class="flex items-center justify-end gap-2">
              <button class="btn-cancel-row bg-red-400 text-white hover:bg-red-500 px-3 py-1 rounded font-semibold text-xs transition-colors">
                Cancel
              </button>
              <button class="btn-save-row">✓ Save</button>
            </div>
          </td>
        `;
      } else {
        tr.innerHTML = `
          <td class="px-5 py-3.5 text-slate-400 text-sm">${rowNum}</td>
          <td class="px-5 py-3.5 font-semibold ${(isBlockedByInactiveType || isBlockedByInactiveUser) ? "text-slate-500 cursor-not-allowed" : "text-slate-800 editable-cell cursor-pointer hover:bg-slate-50 transition-colors"}"
              data-id="${escapeHtml(record.ID)}">${escapeHtml(userName)}</td>
          <td class="px-5 py-3.5 ${(isBlockedByInactiveType || isBlockedByInactiveUser) ? "text-slate-500 cursor-not-allowed" : "text-slate-600 editable-cell cursor-pointer hover:bg-slate-50 transition-colors"}"
              data-id="${escapeHtml(record.ID)}">${escapeHtml(itemName)}</td>
          <td class="px-5 py-3.5 ${(isBlockedByInactiveType || isBlockedByInactiveUser) ? "cursor-not-allowed" : "editable-cell cursor-pointer hover:bg-slate-50 transition-colors"}"
              data-id="${escapeHtml(record.ID)}">
            <span class="text-slate-700 font-medium">${escapeHtml(typeName)}</span>
            ${isBlockedByInactiveType ? `<span class="mt-1 inline-flex items-center justify-center text-center leading-none px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/90">Item Inactive</span>` : ""}
            ${isBlockedByInactiveUser ? `<span class="mt-1 inline-flex items-center justify-center text-center leading-none px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/90">User Inactive</span>` : ""}
          </td>
          <td class="px-5 py-3.5 ${(isBlockedByInactiveType || isBlockedByInactiveUser) ? "text-slate-500 cursor-not-allowed" : "text-slate-600 editable-cell cursor-pointer hover:bg-slate-50 transition-colors"}" data-id="${escapeHtml(record.ID)}">${escapeHtml(assignedDate)}</td>
          <td class="px-5 py-3.5 ${(isBlockedByInactiveType || isBlockedByInactiveUser) ? "text-slate-500 cursor-not-allowed" : "text-slate-600 editable-cell cursor-pointer hover:bg-slate-50 transition-colors"}" data-id="${escapeHtml(record.ID)}">${escapeHtml(returnDate)}</td>
          <td class="px-5 py-3.5">
            <span class="px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap inline-block"
                  style="border: 1px solid transparent; ${badgeStyle}"
                  data-id="${escapeHtml(record.ID)}"
                  data-status="${escapeHtml(rStatus)}">${escapeHtml(rStatus)}</span>
          </td>
          <td class="px-5 py-3.5 text-right min-w-[260px]">
            <div class="flex items-center justify-end gap-2">
              ${(isBlockedByInactiveType || isBlockedByInactiveUser)
            ? `<button class="btn-reassign-row-disabled" disabled title="This assignment is locked because ${isBlockedByInactiveUser ? 'the user is' : 'the item type is'} inactive">${isBlockedByInactiveUser ? 'User Inactive' : 'Item Inactive'}</button>`
            : `${rStatusForBtn.toLowerCase() === "assigned" && !isItemUnderMaintenance(record) ? `<button class="btn-return-row" data-id="${escapeHtml(record.ID)}">📥 Return</button>` : ""}
                 ${canReassign ? `<button class="btn-reassign-row" data-id="${escapeHtml(record.ID)}" data-uname="${escapeHtml(userName)}">🔄 Reassign</button>` : `<button class="btn-reassign-row-disabled" disabled>🔄 Reassigned</button>`}`}
            </div>
          </td>
        `;
      }

      tableBody.appendChild(tr);

      // Event Wiring
      if (isEditing) {
        // ── FIX: Return date auto-updates status to "Returned" ──
        tr.querySelectorAll(".row-edit-input").forEach(input => {
          input.addEventListener("change", e => {
            const field = e.target.dataset.field;
            const value = e.target.value;
            editedRowData[field] = value;

            if (field === "return_date") {
              const currentStatus = editedRowData.assignment_status;
              let newStatus = null;

              if (value && currentStatus !== "Reassigned") {
                // Return date set → auto-mark as Returned
                newStatus = "Returned";
              } else if (!value && currentStatus === "Returned") {
                // Return date cleared → revert to Assigned
                newStatus = "Assigned";
              }

              if (newStatus) {
                editedRowData.assignment_status = newStatus;
                // Sync the status CDD dropdown label & selection visually
                const statusCdd = tr.querySelector(".inline-edit-cdd[data-field='assignment_status']");
                if (statusCdd) {
                  const lbl = statusCdd.querySelector(".cdd-selected-label");
                  if (lbl) lbl.textContent = newStatus;
                  statusCdd.querySelectorAll(".cdd-option").forEach(o => {
                    o.classList.toggle("selected", o.dataset.value === newStatus);
                  });
                }
              }
            }
          });
          input.addEventListener("keydown", e => {
            if (e.key === "Enter") saveEditedRow();
            if (e.key === "Escape") cancelEditMode();
          });
        });

        tr.querySelectorAll(".inline-edit-cdd").forEach(wrapper => {
          const trigger = wrapper.querySelector(".cdd-trigger");
          const list = wrapper.querySelector(".cdd-list");
          const label = wrapper.querySelector(".cdd-selected-label");
          const field = wrapper.dataset.field;

          trigger.addEventListener("click", e => {
            e.stopPropagation();
            const isOpen = list.classList.contains("open");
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

            // Auto-update Item Type if Item changes
            if (field === "_itemId" && wrapper.classList.contains("inline-item-cdd")) {
              const selectedItemObj = itemsList.find(x => x.value === opt.dataset.value);
              if (selectedItemObj) {
                const typeLabelCell = tr.querySelector(".inline-item-type-label");
                if (typeLabelCell) typeLabelCell.textContent = selectedItemObj.typeName;
                editedRowData._typeId = selectedItemObj.typeId;
              }
            }

            list.querySelectorAll(".cdd-option").forEach(o => o.classList.remove("selected"));
            opt.classList.add("selected");
            list.classList.remove("open");
            trigger.classList.remove("active");
          });
        });

        tr.querySelector(".btn-cancel-row")?.addEventListener("click", () => cancelEditMode());
        tr.querySelector(".btn-save-row")?.addEventListener("click", () => saveEditedRow());
      } else {
        tr.querySelectorAll(".editable-cell").forEach(cell => {
          cell.addEventListener("dblclick", () => {
            if (isItemTypeInactive(record)) {
              return showToast("Action unavailable. This assignment is locked because its item type is inactive.", "error");
            }
            if (isUserInactive(record)) {
              return showToast("Action unavailable. This assignment is locked because the assigned user is inactive.", "error");
            }
            if (isItemUnderMaintenance(record)) {
              return showToast("Product is under maintenance.", "error");
            }
            startInlineEdit(record);
          });
        });
      }

      const returnBtn = tr.querySelector(".btn-return-row");
      if (returnBtn) {
        returnBtn.addEventListener("click", e => {
          e.stopPropagation();
          if (isItemTypeInactive(record)) {
            return showToast("Action unavailable. This assignment is locked because its item type is inactive.", "error");
          }
          if (isUserInactive(record)) {
            return showToast("Action unavailable. This assignment is locked because the assigned user is inactive.", "error");
          }
          handleQuickReturn(record.ID);
        });
      }

      const reassignBtn = tr.querySelector(".btn-reassign-row");
      if (reassignBtn) {
        reassignBtn.addEventListener("click", e => {
          e.stopPropagation();
          if (isItemTypeInactive(record)) {
            return showToast("Action unavailable. This assignment is locked because its item type is inactive.", "error");
          }
          if (isUserInactive(record)) {
            return showToast("Action unavailable. This assignment is locked because the assigned user is inactive.", "error");
          }
          if (isItemUnderMaintenance(record)) {
            return showToast("Product is under maintenance.", "error");
          }
          openReassignModal(record);
        });
      }
    });

    pageInfo.textContent = `Showing ${start + 1}–${Math.min(end, filteredRecords.length)} of ${filteredRecords.length} assignments`;
  }

  async function handleQuickReturn(id) {
    setLoading(true);
    try {
      const today = todayForCreator();
      const updateParams = {
        app_name: CONFIG.app_name,
        report_name: CONFIG.report_name,
        id: id,
        payload: {
          data: {
            assignment_status: "Returned",
            return_date: today
          }
        }
      };

      const execUpdate = async (p) => {
        if (typeof ZDK !== "undefined" && ZDK.Apps && ZDK.Apps.CREATOR && ZDK.Apps.CREATOR.Data) {
          return await ZDK.Apps.CREATOR.Data.updateRecord(p);
        } else {
          return await ZOHO.CREATOR.DATA.updateRecordById(p);
        }
      };

      await execUpdate(updateParams);
      showToast("Item returned successfully.", "success");
      await fetchAllRecords(true);
    } catch (err) {
      console.error("Return failed:", err);
      showToast("Return failed.", "error");
      setLoading(false);
    }
  }

  // Helper quiet update
  async function quietUpdateRecord(id, fields) {
    try {
      const exec = async (params) => {
        if (typeof ZDK !== "undefined" && ZDK.Apps && ZDK.Apps.CREATOR && ZDK.Apps.CREATOR.Data) {
          return await ZDK.Apps.CREATOR.Data.updateRecord(params);
        } else {
          return await ZOHO.CREATOR.DATA.updateRecordById(params);
        }
      };
      await exec({
        app_name: CONFIG.app_name,
        report_name: CONFIG.report_name,
        id: id,
        payload: { data: fields }
      });
      showToast("Status updated.");
      fetchAllRecords();
    } catch (e) { showToast("Failed to update status", "error"); }
  }

  /* ────────────────────────────────────────────
     ⑫ INLINE EDITING LOGIC
  ──────────────────────────────────────────── */
  function startInlineEdit(record) {
    if (isItemTypeInactive(record)) {
      showToast("Action unavailable. This assignment is locked because its item type is inactive.", "error");
      return;
    }
    if (isUserInactive(record)) {
      showToast("Action unavailable. This assignment is locked because the assigned user is inactive.", "error");
      return;
    }

    const status = record.assignment_status || record.Assignment_Status || record.Status || "";
    if (status.toLowerCase() === "reassigned") {
      showToast("Cannot edit a reassigned record.", "error");
      return;
    }

    editingRowId = record.ID;
    originalRowData = { ...record };
    editedRowData = {
      _userId: getRecordFieldId(record, ASSIGNED_USER_FIELDS),
      _itemId: getRecordFieldId(record, ITEM_FIELDS),
      _typeId: _getRecordItemTypeId(record),
      assigned_date: record.assigned_date || "",
      return_date: record.return_date || "",
      assignment_status: record.assignment_status || record.Assignment_Status || record.Status || "Assigned",
    };
    tableWrapper.style.paddingBottom = "280px";
    renderTable();
  }

  function cancelEditMode() {
    editingRowId = null;
    editedRowData = {};
    tableWrapper.style.paddingBottom = "0px";
    renderTable();
  }

  async function saveEditedRow() {
    if (!editingRowId) return;

    if (!editedRowData._userId) return showToast("Assigned User is required.", "error");
    if (!editedRowData._itemId) return showToast("Item is required.", "error");

    if (editedRowData.assigned_date && editedRowData.return_date) {
      // Use parseCreatorDate since field may hold either DD-MMM-YYYY or yyyy-MM-dd
      const ad = parseCreatorDate(editedRowData.assigned_date);
      const rd = parseCreatorDate(editedRowData.return_date);
      if (rd < ad) {
        return showToast("Return Date must be >= Assigned Date.", "error");
      }
    }

    // Auto-set status to "Returned" when a return date is filled and status isn't Reassigned
    if (editedRowData.return_date && editedRowData.assignment_status !== "Reassigned") {
      editedRowData.assignment_status = "Returned";
    }

    setLoading(true);
    try {
      const exec = async (params) => {
        if (typeof ZDK !== "undefined" && ZDK.Apps && ZDK.Apps.CREATOR && ZDK.Apps.CREATOR.Data) {
          return await ZDK.Apps.CREATOR.Data.updateRecord(params);
        } else {
          return await ZOHO.CREATOR.DATA.updateRecordById(params);
        }
      };

      // Build the payload — convert dates to Creator format regardless of which
      // format they are currently stored in (DD-MMM-YYYY or yyyy-MM-dd)
      const updateData = {
        Assigned_User: editedRowData._userId,
        Item: editedRowData._itemId,
        assigned_date: toCreatorDateFormat(editedRowData.assigned_date),
        assignment_status: editedRowData.assignment_status,
      };
      if (editedRowData.return_date) {
        updateData.return_date = toCreatorDateFormat(editedRowData.return_date);
      }

      console.log("💾 Saving record:", editingRowId, updateData);

      await exec({
        app_name: CONFIG.app_name,
        report_name: CONFIG.report_name,
        id: editingRowId,
        payload: { data: updateData },
      });

      showToast("Assignment updated successfully! ✓");
      editingRowId = null;
      tableWrapper.style.paddingBottom = "0px";
      await fetchAllRecords();
    } catch (err) {
      console.error("Save row error:", err);
      showToast("Failed to save assignment. Please try again.", "error");
      setLoading(false);
    }
  }

  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && editingRowId) cancelEditMode();
  });

  /* ────────────────────────────────────────────
     ⑬ MODALS (REASSIGN)
  ──────────────────────────────────────────── */

  let reassignTargetRecord = null;

  function openReassignModal(record) {
    reassignTargetId = record.ID;
    reassignTargetRecord = record;

    const itemName = getRecordFieldDisplay(record, ITEM_FIELDS, itemsMap) || "—";
    const typeName = _getRecordItemTypeName(record) || "—";

    rItem.value = itemName;
    rItemType.value = typeName;
    rAssignedDate.value = todayForCreator();
    rStatus.value = "Assigned";

    const currentUserId = getRecordFieldId(record, ASSIGNED_USER_FIELDS);
    const filteredUsers = usersList.filter(u => u.value !== currentUserId);

    rAssignedUser.value = "";
    window.cddPopulate(
      "cdd-reassign-user-trigger",
      "cdd-reassign-user-list",
      "r_assigned_user",
      filteredUsers,
      "Select new user…"
    );

    reassignModal.classList.remove("hidden");
  }
  function closeReassignModalFn() {
    reassignModal.classList.add("hidden");
    reassignTargetId = null;
  }
  cancelReassign.addEventListener("click", closeReassignModalFn);
  reassignModal.addEventListener("click", e => { if (e.target === reassignModal) closeReassignModalFn(); });

  confirmReassign.addEventListener("click", async () => {
    if (!reassignTargetId || !reassignTargetRecord) return;

    const newUserId = rAssignedUser.value;
    if (!newUserId) return showToast("Please select a new user.", "error");

    const itemVal = getRecordFieldId(reassignTargetRecord, ITEM_FIELDS);
    const itemTypeId = _getRecordItemTypeId(reassignTargetRecord);

    const hasSameItem = allRecords.some(r => {
      const uId = String(getRecordFieldId(r, ASSIGNED_USER_FIELDS));
      const rSt = (r.assignment_status || r.Assignment_Status || r.Status || "").toLowerCase();
      if (uId === String(newUserId) && rSt === "assigned") {
        const rItem = String(getRecordFieldId(r, ITEM_FIELDS));
        const rType = String(_getRecordItemTypeId(r));
        if (rItem === String(itemVal) || rType === String(itemTypeId)) {
          return true;
        }
      }
      return false;
    });

    if (hasSameItem) {
      const typeName = _getRecordItemTypeName(reassignTargetRecord) || "this item type";
      return showToast(`User already has an active assignment for ${typeName}.`, "error");
    }

    setLoading(true);
    try {
      const execUpdate = async (params) => {
        if (typeof ZDK !== "undefined" && ZDK.Apps && ZDK.Apps.CREATOR && ZDK.Apps.CREATOR.Data) {
          return await ZDK.Apps.CREATOR.Data.updateRecord(params);
        } else {
          return await ZOHO.CREATOR.DATA.updateRecordById(params);
        }
      };

      const execAdd = async (params) => {
        if (typeof ZDK !== "undefined" && ZDK.Apps && ZDK.Apps.CREATOR && ZDK.Apps.CREATOR.Data) {
          const ff = await ZDK.Apps.CREATOR.Data.addRecord(params);
          console.log("ff", ff);
          return ff;
        } else {
          const aa = await ZOHO.CREATOR.DATA.addRecords(params);
          console.log("aa", aa);
          return aa;
        }
      };

      // 1. Update existing record — mark as reassigned, set return_date to today
      await execUpdate({
        app_name: CONFIG.app_name,
        report_name: CONFIG.report_name,
        id: reassignTargetId,
        payload: {
          data: {
            Is_Reassigned: "true",
            assignment_status: "Reassigned",
            return_date: todayForCreator()
          }
        }
      });

      // 2. Add new record — assigned_date is today in Creator's DD-MMM-YYYY format
      const itemVal = getRecordFieldId(reassignTargetRecord, ITEM_FIELDS);

      await execAdd({
        app_name: CONFIG.app_name,
        form_name: CONFIG.form_name,
        payload: {
          data: {
            Assigned_User: newUserId,
            Item: itemVal,
            assigned_date: todayForCreator(),
            Is_Reassigned: "false",
            assignment_status: "Assigned",
            Delete_Flag: ["false"]
          }
        }
      });

      showToast(`Reassigned successfully.`);
      closeReassignModalFn();
      await fetchAllRecords();
    } catch (err) {
      console.warn("Reassign error:", err);
      showToast("Failed to execute Reassign action.", "error");
      closeReassignModalFn();
      setLoading(false);
    }
  });


  /* ────────────────────────────────────────────
     STATUS CHANGE MODAL
  ──────────────────────────────────────────── */
  function openStatusChangeModal(record) {
    statusChangeRecord = record;
    statusChangeTargetId = record.ID;

    // Set Context info
    smUser.textContent = getRecordFieldDisplay(record, ASSIGNED_USER_FIELDS, usersMap) || "—";
    smItem.textContent = getRecordFieldDisplay(record, ITEM_FIELDS, itemsMap) || "—";

    const currStatus = record.assignment_status || record.Assignment_Status || record.Status || "Assigned";
    smCurrentStatus.textContent = currStatus;

    // Style current status roughly mimicking the badge
    if (currStatus.toLowerCase() === "assigned") smCurrentStatus.className = "text-sm font-semibold truncate text-blue-700";
    else if (currStatus.toLowerCase() === "returned") smCurrentStatus.className = "text-sm font-semibold truncate text-emerald-700";
    else smCurrentStatus.className = "text-sm font-semibold truncate text-amber-700";

    const assignedDate = record.assigned_date || record.assigned_date || "";
    smAssignedDate.textContent = assignedDate ? fmtDate(assignedDate) : "—";

    // Set radio buttons visibility and default selection
    const radioAssigned = document.getElementById('sm_radio_assigned');
    const radioReturned = document.getElementById('sm_radio_returned');
    const radioMaintenance = document.getElementById('sm_radio_maintenance');
    const inputAssigned = document.querySelector('input[name="sm_new_status"][value="Assigned"]');
    const inputReturned = document.querySelector('input[name="sm_new_status"][value="Returned"]');
    const inputMaintenance = document.querySelector('input[name="sm_new_status"][value="Under Maintenance"]');

    // Show all first
    if (radioAssigned) radioAssigned.classList.remove("hidden");
    if (radioReturned) radioReturned.classList.remove("hidden");
    if (radioMaintenance) radioMaintenance.classList.remove("hidden");

    if (currStatus.toLowerCase() === "assigned") {
      if (radioAssigned) radioAssigned.classList.add("hidden");
      if (inputReturned) inputReturned.checked = true;
    } else if (currStatus.toLowerCase() === "returned") {
      if (radioReturned) radioReturned.classList.add("hidden");
      if (inputAssigned) inputAssigned.checked = true;
    } else if (currStatus.toLowerCase() === "under maintenance") {
      if (radioMaintenance) radioMaintenance.classList.add("hidden");
      if (inputReturned) inputReturned.checked = true;
    } else {
      // Fallback
      if (inputAssigned) inputAssigned.checked = false;
      if (inputReturned) inputReturned.checked = false;
      if (inputMaintenance) inputMaintenance.checked = false;
    }

    // Reset return date
    smReturnDate.value = "";
    const rd = record.return_date || record.return_date || "";
    if (rd) {
      // Creator format DD-MMM-YYYY to YYYY-MM-DD
      const d = parseCreatorDate(rd);
      if (d) smReturnDate.value = d.toISOString().split("T")[0];
    }

    // Initial check for return date visibility
    const isReturnedChecked = inputReturned && inputReturned.checked;
    smReturnDateGroup.classList.toggle("hidden", !isReturnedChecked);

    statusModal.classList.remove("hidden");
  }

  function closeStatusChangeModal() {
    statusModal.classList.add("hidden");
    statusChangeTargetId = null;
    statusChangeRecord = null;
  }

  // Toggle return date field visibility
  document.querySelectorAll('input[name="sm_new_status"]').forEach(r => {
    r.addEventListener("change", e => {
      smReturnDateGroup.classList.toggle("hidden", e.target.value !== "Returned");
    });
  });

  cancelStatusChange.addEventListener("click", closeStatusChangeModal);
  statusModal.addEventListener("click", e => { if (e.target === statusModal) closeStatusChangeModal(); });

  confirmStatusChange.addEventListener("click", async () => {
    if (!statusChangeTargetId) return;

    const newStatus = document.querySelector('input[name="sm_new_status"]:checked').value;

    const updatePayload = {
      assignment_status: newStatus
    };

    if (newStatus === "Returned") {
      let rdVal = smReturnDate.value;
      // Auto-fill with current date if no return date is provided
      if (!rdVal) {
        rdVal = localDateISO(); // Use current date in YYYY-MM-DD format
      }

      // Convert YYYY-MM-DD to DD-MMM-YYYY
      const dateParts = rdVal.split("-");
      const d = new Date(dateParts[0], dateParts[1] - 1, dateParts[2]);
      const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const creatorFmt = `${String(d.getDate()).padStart(2, '0')}-${months[d.getMonth()]}-${d.getFullYear()}`;

      updatePayload.return_date = creatorFmt;

      // Clear from optimistic lock just in case
      const tItem = getRecordFieldId(statusChangeRecord, ITEM_FIELDS);
      if (tItem) optimisticallyAssignedItemIds.delete(String(tItem));
    }

    setLoading(true);
    try {
      await quietUpdateRecord(statusChangeTargetId, updatePayload);
      showToast("Status updated successfully.");
      closeStatusChangeModal();
      await fetchAllRecords();
    } catch (err) {
      console.warn("Status change error:", err);
      showToast("Failed to update status.", "error");
      closeStatusChangeModal();
      setLoading(false);
    }
  });


  /* ────────────────────────────────────────────
     ⑭ ADD FORM EVENTS
  ──────────────────────────────────────────── */
  addForm.addEventListener("submit", async e => {
    e.preventDefault();

    const uId = $("f_assigned_user").value;
    const iId = $("f_item").value;
    const aDate = $("f_assigned_date").value;
    const rDate = $("f_return_date").value;
    // ── FIX: f_is_reassigned checkbox is removed from HTML — use false directly ──
    const isRe = false;

    let aStatus = "Assigned";
    const statusRadio = document.querySelector('input[name="assignment_status"]:checked');
    if (statusRadio) aStatus = statusRadio.value;

    if (!uId) return showToast("Assigned User is required.", "error");
    if (!iId) return showToast("Item is required.", "error");
    if (!aDate) return showToast("Assigned Date is required.", "error");

    if (aDate && rDate) {
      const ad = new Date(aDate);
      const rd = new Date(rDate);
      if (rd < ad) return showToast("Return Date must be >= Assigned Date.", "error");
    }

    try {
      const execAdd = async (params) => {
        if (typeof ZDK !== "undefined" && ZDK.Apps && ZDK.Apps.CREATOR && ZDK.Apps.CREATOR.Data) {
          const ff = await ZDK.Apps.CREATOR.Data.addRecord(params);
          console.log("ff", ff);
          return ff;
        } else {
          console.log("params", params);
          const ss = await ZOHO.CREATOR.DATA.addRecords(params);
          console.log("ss", ss);
          return ss;
        }
      };

      await execAdd({
        app_name: CONFIG.app_name,
        form_name: CONFIG.form_name,
        payload: {
          data: {
            Assigned_User: uId,
            Item: iId,
            assigned_date: inputDateToCreator(aDate),
            return_date: rDate ? inputDateToCreator(rDate) : "",
            Is_Reassigned: isRe.toString(),
            assignment_status: aStatus,
            Delete_Flag: ["false"]
          }
        },
      });

      // Optimistically hide this item from dropdown
      optimisticallyAssignedItemIds.add(String(iId));

      showToast("Assignment created successfully! 🎉");
      addForm.reset();

      const resetCdd = (triggerId, placeholder) => {
        const t = $(triggerId);
        if (t) t.querySelector(".cdd-selected-label").textContent = placeholder;
        $("f_item_type").value = "";
      };
      resetCdd("cdd-form-user-trigger", "Select user…");
      resetCdd("cdd-form-item-trigger", "Select item…");

      panelOpen = false;
      addPanel.classList.remove("open");
      btnAddIcon.textContent = "＋";
      btnAddText.textContent = "Add Assignment";

      await fetchAllRecords();
    } catch (err) {
      console.error("Add record error:", err);
      showToast("Failed to add assignment.", "error");
    }
  });

  $("f_item").addEventListener("change", (e) => {
    const itemObj = itemsList.find(x => x.value === e.target.value);
    if (itemObj) {
      $("f_item_type").value = itemObj.typeName;
    } else {
      $("f_item_type").value = "";
    }
  });

  formResetBtn.addEventListener("click", () => {
    setTimeout(() => {
      const resetCdd = (triggerId, placeholder) => {
        const t = $(triggerId);
        if (t) t.querySelector(".cdd-selected-label").textContent = placeholder;
      };
      resetCdd("cdd-form-user-trigger", "Select user…");
      resetCdd("cdd-form-item-trigger", "Select item…");
      $("f_item_type").value = "";
    }, 0);
  });

  /* ────────────────────────────────────────────
     ⑮ INIT & SMALL EVENT LISTENERS
  ──────────────────────────────────────────── */
  let searchDebounceTimer;
  searchInput.addEventListener("input", () => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(applyFiltersAndRender, 280);
  });

  /* ────────────────────────────────────────────
     ⑯ COLUMN HEADER SORT / FILTER LOGIC
  ──────────────────────────────────────────── */

  /**
   * Extract a display value from a record for a given column key.
   */
  function _extractColumnValue(r, col) {
    switch (col) {
      case "user": return getRecordFieldDisplay(r, ASSIGNED_USER_FIELDS, usersMap) || "—";
      case "item": return getRecordFieldDisplay(r, ITEM_FIELDS, itemsMap) || "—";
      case "itemType": return _getRecordItemTypeName(r) || "—";
      default: return "";
    }
  }

  /**
   * Populate the "Filter by …" value lists inside the User, Item, ItemType column dropdowns.
   * Called after every applyFiltersAndRender so lists stay in sync with data.
   */
  function populateColumnFilters() {
    const cols = ["user", "item", "itemType"];
    cols.forEach(col => {
      const dropdown = document.getElementById(`colFilter-${col}`);
      if (!dropdown) return;

      const optionsContainer = dropdown.querySelector(".col-filter-options");
      if (!optionsContainer) return;

      // Collect unique display values from ALL records
      const uniqueVals = new Set();
      allRecords.forEach(r => uniqueVals.add(_extractColumnValue(r, col)));

      const sorted = Array.from(uniqueVals).sort((a, b) => {
        if (a === "—") return 1;
        if (b === "—") return -1;
        return a.localeCompare(b);
      });

      optionsContainer.innerHTML = "";

      // "All" option to clear filter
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

  /**
   * Sync the visual state of column filter buttons and sort option highlights.
   */
  function syncColumnFilterUI() {
    // Highlight active sort options across all dropdowns
    document.querySelectorAll('.col-filter-option[data-action="sort"]').forEach(opt => {
      opt.classList.toggle("selected", colSorts.includes(opt.dataset.sort));
    });

    // Highlight active status filter options
    document.querySelectorAll('#colFilter-status .col-filter-option[data-action="filter"]').forEach(opt => {
      opt.classList.toggle("selected", opt.dataset.value === colStatusFilter);
    });

    // Update button .active class for each column
    document.querySelectorAll(".col-filter-btn").forEach(btn => {
      const col = btn.dataset.col;
      let isActive = false;

      if (col === "status") {
        isActive = !!colStatusFilter;
      } else if (col === "assignedDate" || col === "returnDate") {
        // Active if colSorts contains a sort related to this column
        const prefix = col === "assignedDate" ? "assigned_" : "return_";
        isActive = colSorts.some(s => s.startsWith(prefix));
      } else {
        // user, item, itemType — active if sort or filter is set
        isActive = !!columnFilters[col] || colSorts.some(s => s.startsWith(col + "_"));
      }

      btn.classList.toggle("active", isActive);
    });

    // Highlight direct User sort arrow buttons
    document.querySelectorAll(".inline-sort-btn[data-inline-sort]").forEach((btn) => {
      btn.classList.toggle("active", colSorts.includes(btn.dataset.inlineSort));
    });
  }

  // Wire up column filter dropdown interactions
  (function initColumnFilters() {
    let openColFilter = null;

    // Direct sort arrows (no dropdown) for table headers
    document.querySelectorAll(".inline-sort-btn[data-inline-sort]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const sortKey = btn.dataset.inlineSort;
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
    });

    // Toggle dropdown open/close
    document.querySelectorAll(".col-filter-btn").forEach(btn => {
      btn.addEventListener("click", e => {
        e.stopPropagation();
        const col = btn.dataset.col;
        const dropdown = document.getElementById(`colFilter-${col}`);
        if (!dropdown) return;

        const isOpen = dropdown.classList.contains("open");

        if (openColFilter && openColFilter !== dropdown) {
          openColFilter.classList.remove("open");
        }

        dropdown.classList.toggle("open", !isOpen);
        
        if (!isOpen) {
          // Use fixed positioning to break out of the overflow-x-auto table wrapper
          const rect = btn.getBoundingClientRect();
          dropdown.style.position = 'fixed';
          dropdown.style.top = `${rect.bottom + 6}px`;
          // Prevent dropdown from going off the right edge of the screen
          const dropdownWidth = 180; // CSS min-width
          if (rect.left + dropdownWidth > window.innerWidth) {
            dropdown.style.left = `${window.innerWidth - dropdownWidth - 10}px`;
          } else {
            dropdown.style.left = `${rect.left}px`;
          }
        }

        openColFilter = !isOpen ? dropdown : null;
      });
    });

    // Close dropdown on scroll to prevent it from floating since it's fixed
    window.addEventListener("scroll", (e) => {
      if (openColFilter && !openColFilter.contains(e.target)) {
        openColFilter.classList.remove("open");
        openColFilter = null;
      }
    }, true);

    // Handle clicks on options inside dropdowns
    document.querySelectorAll(".col-filter-dropdown").forEach(dropdown => {
      dropdown.addEventListener("click", e => {
        e.stopPropagation();
        const opt = e.target.closest(".col-filter-option");
        if (!opt) return;

        const action = opt.dataset.action;
        const col = dropdown.id.replace("colFilter-", "");

        if (action === "sort") {
          const sortKey = opt.dataset.sort;
          const prefix = col === "assignedDate" ? "assigned_" : col === "returnDate" ? "return_" : col + "_";

          const existingIdx = colSorts.findIndex(s => s.startsWith(prefix));
          if (existingIdx !== -1) {
            if (colSorts[existingIdx] === sortKey) {
              // Clicked same sort again -> remove it
              colSorts.splice(existingIdx, 1);
            } else {
              // Clicked different direction for same column -> replace it
              colSorts[existingIdx] = sortKey;
            }
          } else {
            // New column sort -> add to the end (sub-sort)
            colSorts.push(sortKey);
          }
        } else if (action === "filter") {
          // Status filter toggle
          const val = opt.dataset.value;
          colStatusFilter = (colStatusFilter === val) ? "" : val;
        } else if (action === "clear") {
          // Clear status filter
          colStatusFilter = "";
        } else if (action === "valFilter") {
          // Value filter for User/Item/ItemType
          const val = opt.dataset.value;
          if (columnFilters.hasOwnProperty(col)) {
            columnFilters[col] = (columnFilters[col] === val) ? "" : val;
          }
        }

        dropdown.classList.remove("open");
        openColFilter = null;
        applyFiltersAndRender();
      });
    });

    // Close on outside click
    document.addEventListener("click", () => {
      if (openColFilter) {
        openColFilter.classList.remove("open");
        openColFilter = null;
      }
    });
  })();

  filterStatus.addEventListener("change", applyFiltersAndRender);
  filterUser.addEventListener("change", applyFiltersAndRender);
  filterItemType.addEventListener("change", applyFiltersAndRender);

  perPageSelect.addEventListener("change", () => {
    perPage = parseInt(perPageSelect.value, 10);
    currentPage = 1;
    renderTable();
    renderPagination();
  });

  // REFRESH THROTTLE
  let isRefreshing = false;
  btnRefresh.addEventListener("click", () => {
    if (isRefreshing) return;
    isRefreshing = true;
    btnRefresh.classList.add("opacity-50", "cursor-not-allowed");

    Promise.all([fetchLookups(), fetchAllRecords(true)]).finally(() => {
      setTimeout(() => {
        isRefreshing = false;
        btnRefresh.classList.remove("opacity-50", "cursor-not-allowed");
      }, 1500);
    });
  });

  // Pagination Helper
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

    pageButtons.appendChild(makeBtn("‹ Prev ", currentPage - 1, false, currentPage === 1));

    let pages = [1];
    if (totalPages <= 7) {
      pages = Array.from({ length: totalPages }, (_, i) => i + 1);
    } else if (currentPage <= 4) {
      pages = [1, 2, 3, 4, 5, "…", totalPages];
    } else if (currentPage >= totalPages - 3) {
      pages = [1, "…", totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    } else {
      pages = [1, "…", currentPage - 1, currentPage, currentPage + 1, "…", totalPages];
    }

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
    pageButtons.appendChild(makeBtn(" Next ›", currentPage + 1, false, currentPage === totalPages));
  }

  function escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtDate(d) {
    if (!d) return "—";
    try {
      const dt = new Date(d);
      if (isNaN(dt)) return String(d);

      const formatted = dt.toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric"
      }).replace(/ /g, "-");

      return formatted;

    } catch {
      return String(d);
    }
  }

  /**
   * Returns today's date as YYYY-MM-DD using LOCAL time (not UTC).
   */
  function localDateISO() {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
  }

  /**
   * Parses a date string that may be in Zoho Creator's DD-MMM-YYYY format.
   */
  function parseCreatorDate(str) {
    if (!str) return new Date(0);
    const monthMap = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
    const cm = String(str).match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
    if (cm) {
      const monIdx = monthMap[cm[2]];
      if (monIdx !== undefined) return new Date(Number(cm[3]), monIdx, Number(cm[1]));
    }
    const d = new Date(str);
    return isNaN(d.valueOf()) ? new Date(0) : d;
  }

  /**
   * Returns today's date as DD-MMM-YYYY — the format Zoho Creator date fields expect.
   */
  function todayForCreator() {
    const d = new Date();
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const day = d.getDate() < 10 ? "0" + d.getDate() : String(d.getDate());
    return `${day}-${months[d.getMonth()]}-${d.getFullYear()}`;
  }

  /**
   * Converts a yyyy-MM-dd string (from <input type="date">) to DD-MMM-YYYY for Creator.
   * Used in the add-form where dates always come from <input type="date">.
   */
  function inputDateToCreator(isoDate) {
    if (!isoDate) return "";
    try {
      const [y, m, day] = isoDate.split("-").map(Number);
      if (isNaN(y) || isNaN(m) || isNaN(day)) return isoDate;
      const d = new Date(y, m - 1, day);
      const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const dd = d.getDate() < 10 ? "0" + d.getDate() : String(d.getDate());
      return `${dd}-${months[d.getMonth()]}-${d.getFullYear()}`;
    } catch (_) {
      return isoDate;
    }
  }

  /**
   * Universal date-to-Creator converter.
   * Accepts EITHER DD-MMM-YYYY (Creator format, pass-through) OR yyyy-MM-dd (from date inputs).
   * Always returns DD-MMM-YYYY — what the Creator API expects.
   */
  function toCreatorDateFormat(dateStr) {
    if (!dateStr) return "";
    // Already in DD-MMM-YYYY format (e.g. "16-Apr-2026") — pass through
    if (/^\d{1,2}-[A-Za-z]{3}-\d{4}$/.test(String(dateStr))) return dateStr;
    // Otherwise treat as yyyy-MM-dd from <input type="date">
    return inputDateToCreator(dateStr);
  }

  function getStatusBadgeStyle(status) {
    if (!status) return "";
    let s = String(status).toLowerCase();
    if (s === "assigned") return "background: #dbeafe; color: #1d4ed8; border-color: #bfdbfe;";
    if (s === "returned") return "background: #dcfce7; color: #15803d; border-color: #bbf7d0;";
    if (s === "reassigned") return "background: #fef3c7; color: #d97706; border-color: #fde68a;";
    if (s === "under maintenance") return "background: #fee2e2; color: #b91c1c; border-color: #fecaca;";
    return "background: #f1f5f9; color: #64748b; border-color: #e2e8f0;";
  }

  // Handle initialization
  window.addEventListener("load", async function () {
    console.log("✅ SDK Initialising Assignment widget…");

    // 1. Instant cache load
    loadFromCache();

    // 2. Background sync
    await fetchLookups();
    await fetchAllRecords();
  });

})();