# DASHBOARD API INTEGRATION REPORT

**Audit Date:** December 29, 2026 | **Mode:** Read-Only

## Traced API Endpoints (Developer 1 Ownership)

| Route | Method | Auth / Permission | Controller → Service | Status |
|---|---|---|---|---|
| `/api/v1/reports/dashboard` | `GET` | `requireAuth`, `blockDemoFirmDataAccess`, `dashboard:view` | `ReportController.getDashboardSummary` → `ReportService.getDashboardSummary` | **PASS** (note `D1-02` client count scoping) |
| `/api/v1/reports/ar-aging` | `GET` | `requireAuth`, `blockDemoFirmDataAccess`, `reports:financial_view` | `ReportController.getArAging` → `ReportService.getArAging` | **PASS** |
| `/api/v1/reports/audit-logs` | `GET` | `requireAuth`, `blockDemoFirmDataAccess`, `audit_logs:view` | `ReportController.getAuditLogs` → `ReportService.getAuditLogs` | **PASS** (screened matters filtered) |
| `/api/v1/notifications/preferences` | `GET` / `PUT` | `requireAuth`, `blockDemoFirmDataAccess` | `NotificationController` | **PASS** |
| `/api/v1/notifications/preferences/reset` | `POST` | `requireAuth`, `blockDemoFirmDataAccess` | `NotificationController` | **PASS** |
| `/api/v1/notifications/feed-state` | `GET` | `requireAuth`, `blockDemoFirmDataAccess` | `NotificationController.getFeedReadState` | **PASS** |
| `/api/v1/notifications/feed/read` | `POST` | `requireAuth`, `blockDemoFirmDataAccess` | `NotificationController.markFeedRead` | **PASS** |
| `/api/v1/calendar/events` | `GET` | `requireAuth` | `calendarService.getEvents` | **PASS** |
| `/api/v1/documents?limit=1` | `GET` | `documents:view` | `documentService.getDocumentsCount` | **PASS** |
| `/api/v1/communications` | `GET` | `requireAuth` | `communicationService.getCommunications` | **PARTIAL** (silent `.catch(() => {})`, `D1-08`) |

## Key Findings
- Zero mocked API responses in `Dashboard.jsx`.
- Parallel `Promise.all` used in `ReportService.getDashboardSummary()` (15 concurrent Prisma queries).
- Dead `localStorage.setItem('hb_cached_recent_docs_count', ...)` never read back (`D1-05`).
- `useEffect` in `Dashboard.jsx` uses empty dependency array `[]` and does not re-fetch when `activeMatter` changes (`D1-05`).
