# D1 — DEFECT FIX REPORT

**Date:** December 29, 2026 | **Phase:** Developer 1 Controlled Remediation

## Complete Remediation Status (D1-01 through D1-10)

| ID | Severity | Files Changed | Fix Implemented | Status |
|---|---|---|---|---|
| **D1-01** | HIGH | `frontend/src/components/layout/Topbar.jsx` | Fixed `Time Approval Queue` notification link from `/tasks` to `/time/approvals`. | **FIXED** |
| **D1-02** | MEDIUM | `backend/src/modules/reports/report.service.ts` | Added ethical-wall `clientWhere` filter to `totalClients`, `activeClients`, and `prospectiveClients` so clients whose matters are all screened are excluded from dashboard counts. | **FIXED** |
| **D1-03** | MEDIUM | `frontend/src/components/layout/Topbar.jsx` | (a) Added `remoteSearchLoaded` / `remoteSearchError` so empty remote search results do not fall back to local context arrays; (b) Routed task search results to `/tasks/mine` or `/tasks/team` based on assignee; (c) Scoped displayed results to `activeMatter` when locked. | **FIXED** |
| **D1-04** | MEDIUM | `frontend/src/features/dashboard/pages/Dashboard.jsx` | Removed hardcoded `role: 'Staff Member'`; now formats actual `t.assignedToRole || t.assignedTo?.role` (or `'—'` when omitted). | **FIXED** |
| **D1-05** | MEDIUM | `frontend/src/features/dashboard/pages/Dashboard.jsx` | Scoped `myTasks`, `teamTasks`, `pendingApprovals`, `teamMemberWorkload`, and `recentActivities` to `activeMatter` when Single-Matter Context Mode is active; removed dead `localStorage.setItem('hb_cached_recent_docs_count', ...)`. | **FIXED** |
| **D1-06** | LOW | `frontend/src/features/dashboard/pages/Dashboard.jsx` | Replaced native browser `prompt()` in `handleRejectEntry` with the app's `Modal` component. | **FIXED** |
| **D1-07** | LOW | `frontend/src/components/layout/Sidebar.jsx` | Added missing 6 practice area route prefixes (`/litigation`, `/probate`, `/family-law`, `/criminal`, `/appeals`, `/evictions`) to `expandedMenus.clients` auto-expand checks. | **FIXED** |
| **D1-08** | LOW | `Dashboard.jsx`, `Topbar.jsx` | Replaced silent `.catch(() => {})` calls with `console.warn` and visible fallback error text in global search dropdown when the search API fails. | **FIXED** |
| **D1-09** | LOW | — | Backend returns `financials` & `practiceAreas` on `/reports/dashboard`, not yet rendered as new cards/charts (preserved existing UI per no-redesign rule). | **DEFERRED** |
| **D1-10** | LOW | — | Notification feed items remain synthesized client-side with DB-persisted read state (schema change avoided per rule). | **DEFERRED** |
