# DASHBOARD PERMISSION AUDIT

**Audit Date:** December 29, 2026 | **Mode:** Read-Only  
**Primary Files:** `backend/src/modules/reports/report.routes.ts`, `report.service.ts`, `notification.routes.ts`, `Dashboard.jsx`, `Topbar.jsx`

## Findings

1. **Backend Route Protection:**
   - `GET /api/v1/reports/dashboard` requires `requireAuth`, `blockDemoFirmDataAccess`, and `requirePermission('dashboard:view')`.
   - `GET /api/v1/reports/ar-aging` requires `reports:financial_view`.
   - `GET /api/v1/reports/audit-logs` requires `audit_logs:view`.
   - All notification endpoints require `requireAuth` + `blockDemoFirmDataAccess`.
2. **Ethical Wall Screening (`report.service.ts`):**
   - `matters`, `tasks`, `calendarEvents`, `invoices`, `trustSubLedgers`, `practiceAreas`, `trustFees`, and `auditLogs` are all properly filtered by `getScreenedMatterIds(currentUser)`.
   - **Defect D1-02 (`MEDIUM`):** `totalClients`, `activeClients`, and `prospectiveClients` (`report.service.ts:41-43`) run unscoped `prisma.client.count()` even when `screenedIds.length > 0`.
3. **Frontend Role-Gated Elements:**
   - `Dashboard.jsx:304`: `Pending Approvals` vs `Recent Filings` gated by `permissions.canApproveTime`.
   - `Dashboard.jsx:114`: Skips `documentService.getDocumentsCount()` if user lacks `documents:view` (prevents 403 console noise).
   - `Topbar.jsx:90`: `canApproveTime` restricts time-review notifications to `['super_admin', 'supervisor', 'billing']`.

## Overall Status: **PARTIAL** (1 scoping gap `D1-02`; all route guards properly enforced)
