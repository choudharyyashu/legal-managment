# DEVELOPER 1 — DASHBOARD AUDIT

**Audit Date:** December 29, 2026  
**Mode:** Read-Only (No source code or DB records modified)  
**Primary Files:** `frontend/src/features/dashboard/pages/Dashboard.jsx`, `backend/src/modules/reports/report.service.ts`

## 1. Dashboard Statistics Verification

| Metric | Backend DB Source | API Endpoint | Frontend Rendering | Finding |
|---|---|---|---|---|
| Total Clients | `prisma.client.count()` | `GET /api/v1/reports/dashboard` | `StatCard` (`Total Clients`) | **Real DB data.** *Defect D1-02:* Not filtered by `screenedIds` (ethical wall). |
| Active Matters | `prisma.matter.count({ status: 'Active' })` | `GET /api/v1/reports/dashboard` | `StatCard` (`Active Matters`) | **Real DB data**, ethical-wall filtered. |
| My Open Tasks | `TaskContext` (`tasks` filtered by `currentUser.id`) | `GET /api/v1/tasks` | `StatCard` (`My Open Tasks`) | **Real DB data**, loading placeholder `'…'` shown. |
| Upcoming Deadlines | `calendarService.getEvents({ startDate })` | `GET /api/v1/calendar/events` | `StatCard` (`Upcoming Deadlines`) | **Real DB data**, filtered from start of today. |
| Pending Approvals | `TimeContext` (`status === 'Submitted'`) | `GET /api/v1/time-entries` | `StatCard` (`Pending Approvals`) | Role-gated by `permissions.canApproveTime`. |
| Recent Filings | `documentService.getDocumentsCount()` | `GET /api/v1/documents?limit=1` | `StatCard` (`Recent Filings`) | Skips call if user lacks `documents:view`. Dead write to `localStorage` (`D1-05`). |
| Financials / AR / Trust | `prisma.invoice.findMany`, `trustSubLedger`, `generalLedgerEntry` | `GET /api/v1/reports/dashboard` | **NOT RENDERED** | Backend computes `financials` & `practiceAreas`, but `Dashboard.jsx` does not display them (`D1-09`). |

## 2. Recent Activities & Team Workload

- **Recent Activities (`Dashboard.jsx:160-179`):** Derived dynamically from live `matters` (top 3) and `intakes` (top 2). Does not include document, billing, approval, or user activity feeds.
- **Team Workload (`Dashboard.jsx:143-157`):** Derived from live `tasks`, but **hardcodes `role: 'Staff Member'`** for every team member (`D1-04`).
- **Reject Entry UX (`Dashboard.jsx:194`):** Uses native browser `prompt()` instead of `Modal` (`D1-06`).
- **Error Handling (`Dashboard.jsx:88`):** `communicationService.getCommunications` silently catches errors (`.catch(() => {})`) (`D1-08`).

## 3. Overall Status: **PARTIAL**
Core KPIs and task/approval flows use real backend/DB data (zero fabricated KPIs), with minor UX, scoping, and missing-chart gaps documented above.
