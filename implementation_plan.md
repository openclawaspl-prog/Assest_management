# Asset Management App - Comprehensive Fix & Enhancement Plan

## Goal Description

The Asset Management App consists of five custom Zoho Creator widgets (Dashboard, Assignments, Users, Items, Item Types). The current issues include:
- Dropdowns not opening or populating correctly in any widget.
- Soft‑delete (`Delete_Flag`) behavior is inconsistent.
- Filters of deleted and non deleted records is broken or produce incorrect results.
- Performance degrades with large data sets (1000+ records).
- Dashboard lacks analytics and KPI visualizations.

The goal is to **standardize, stabilize, and enhance** all widgets so they work reliably with large datasets, provide a consistent UI/UX, and include advanced analytics on the Dashboard.

---

## User Review Required

> [!IMPORTANT]
> The primary issue is the delta sync logic. Currently, the sync criteria filters by `Delete_Flag`. When a record is deleted in Zoho, it no longer matches the "not deleted" criteria, so the delta sync skips it, leaving a stale copy in the local cache.
>
> I will:
> 1.  **Update Sync Criteria**: Remove `Delete_Flag` from the `fetchAllRecords` API call so all modified records (whether deleted or restored) are fetched.
> 2.  **Robust local check**: Standardize `isDeleted` to handle both the string and array formats returned by Zoho.
> 3. The `Delete_Flag` field exists as a checkbox with values `"true"` / `"false"` on all forms.
> 4. You are okay with the new soft‑delete toggle UI placed at the top of each widget.
> 5. Dashboard KPI layout and chart types (line, donut, bar) meet your expectations.
> 6. Any existing custom CSS should be preserved; new classes will be added with a `widget-` prefix.
> 7. You approve the use of `localStorage` for client‑side caching.

If any of the above points need adjustment, let me know before we proceed.

---

## Proposed Changes

### Common Core (applies to **all widgets**)

#### [MODIFY] `c:\Users\win 11\zoho_creator\Asset_management_app\<widget>\app\main.js`
- Introduce a **soft‑delete utility module** (`softDelete.js`) that exports:
  - `applyDeleteFlag(record)`, `restoreRecord(id)`, `isDeleted(record)`.
- Refactor data fetch to use **delta fetching**:
  ```js
  const lastSync = localStorage.getItem('lastSync_<REPORT>');
  const criteria = lastSync ? `(Modified_Time > "${lastSync}")` : '';
  ```
- Add **client‑side cache** object (`cache = { records: [] }`). Load from `localStorage` on init, then merge updates.
- Implement **soft‑delete toggle UI** (Active / Deleted) using a custom dropdown (`cdd-show-deleted-trigger`). Wire its change event to set `isShowingDeleted` and re‑fetch.
- Add **restore button** in deleted view rows with click handler calling `restoreRecord(id)`.
- Add **fade‑out animation** CSS class `.widget-fade-out` and apply before removing rows.
- Standardize **dropdown population** via a helper `populateDropdown(triggerId, listId, targetId, dataArray, placeholder)` that clears previous options and sets the selected label.
- Ensure **filters** combine with AND logic:
  ```js
  const filtered = allRecords.filter(r => {
    return (statusMatch && userMatch && typeMatch && searchMatch && deleteMatch);
  });
  ```
- Add **debounced search** (`300ms`) and **throttled refresh** (`30s`).
- Introduce **chunk processing** for heavy loops (`processInChunks`).
- Update **date handling** utilities (`parseCreatorDate`, `formatCreatorDate`, `localDateISO`).
- Refactor **event wiring** to use event delegation where possible to reduce DOM re‑attachment.

#### [NEW] `softDelete.js` (shared module)
### 1. Sync Logic Overhaul (All Widgets)
I will modify `fetchAllRecords` in all widgets to stop filtering by `Delete_Flag` in the Zoho API call.
- **Old Criteria**: `(Delete_Flag == "false" && Modified_Time > ...)`
- **New Criteria**: `(Modified_Time > ...)`

### 2. Standardize isDeleted (All Widgets)
I will implementation a robust `isDeleted` helper:
```javascript
function isDeleted(record) {
  const flag = record.Delete_Flag;
  if (!flag) return false;
  if (Array.isArray(flag)) return flag.includes("true");
  return String(flag).toLowerCase() === "true" || flag === true;
}
```

export function markDeleted(id) {
  return ZOHO.CREATOR.DATA.updateRecordById({
    app_name: CONFIG.app_name,
    report_name: CONFIG.report_name,
    id,
    payload: { data: { Delete_Flag: ["true"] } }
  });
}
export function restore(id) {
  return ZOHO.CREATOR.DATA.updateRecordById({
    app_name: CONFIG.app_name,
    report_name: CONFIG.report_name,
    id,
    payload: { data: { Delete_Flag: ["false"] } }
  });
}

---

### Widget‑Specific Enhancements

#### Assignments (`assignment/app/main.js`)
- Update **status badge** click to toggle only via double‑click (prevent accidental changes).
- Add **assignment duration calculation** for dashboard stats.
- Ensure **inline edit** includes soft‑delete handling.

#### Users (`user/app/main.js`)
- Ensure **contact number prefix** remains static (+966) and validation works after refactor.
- Add **soft‑delete toggle** and restore flow.

#### Items (`items/app/main.js`)
- Remove **Created Time** column (as per earlier spec).
- Ensure **item status** dropdown respects soft‑delete.

#### Item Types (`item_types/app/main.js`)
- Fix **form validation** to use the shared `RULES` object (already present).
- Add **restore** button in deleted view.

#### Dashboard (`dashboard/app/main.js`)
- **New KPI cards** (Total Assignments, Active, Returned, Reassigned, Available Items) with percentage and trend arrows.
- **Global filter bar** (date range, user, item type, status) that drives all charts.
- **Charts** (implemented with plain Canvas API, no external libs):
  - Line chart for monthly assignment count.
  - Donut chart for status breakdown.
  - Bar chart for items per type.
  - Table for top 5 users.
- Add **empty‑state** placeholders when data insufficient.
- Use **pre‑computed stats** stored in `computedStats` and refreshed after each sync.

---

## Open Questions

> [!WARNING]
> - Do you want the Dashboard charts to be rendered with a library (e.g., Chart.js) or pure Canvas? The current plan uses Canvas to avoid extra dependencies.
> - Should the soft‑delete toggle be a dropdown or a toggle switch? The plan uses a dropdown for visual consistency with other CDD components.
> - Are there any custom CSS themes that must be preserved (colors, fonts)? If so, provide the CSS file or describe the required overrides.

---

## Verification Plan

### Automated Tests
- Run **unit tests** (if any) for utility modules (`softDelete.js`, date helpers).
- Execute **smoke test script** that loads each widget, toggles soft‑delete view, creates a record, deletes it, restores it, and verifies UI updates.

### Manual Verification
- Open each widget in Zoho Creator preview, populate with >1000 records, and confirm:
  1. Dropdowns open and show correct options.
  2. Filters combine correctly.
  3. Soft‑delete toggle shows only active or deleted records.
  4. Delete animation runs and row disappears.
  5. Restore works and row re‑appears.
  6. Dashboard KPI numbers update in real‑time and charts reflect filtered data.
- Test on a slow network to ensure background sync does not block UI.

---

*Please review the above plan and confirm or provide adjustments. Once approved, I will proceed to implement the changes across all widgets.*
