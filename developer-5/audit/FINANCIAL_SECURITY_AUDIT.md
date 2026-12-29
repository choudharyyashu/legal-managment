# Financial Security & Permissions Audit

**Source Files Inspected:**
- `backend/prisma/seed.ts` (`ROLE_PERMISSIONS_MAP`)
- `backend/src/middleware/auth.ts`
- `backend/src/modules/billing/billing.routes.ts`
- `backend/src/modules/trust/trust.routes.ts`
- `backend/src/modules/ledger/ledger.routes.ts`
- `backend/src/modules/reconciliation/reconciliation.routes.ts`
- `backend/src/modules/reports/report.routes.ts`
- `frontend/src/app/router.jsx`

---

## 1. Automated RBAC Verification Results

Executed `npx tsx src/tests/financial-mutation-rbac.test.ts` (pure in-memory route middleware test):
- **33 / 33 checks PASSED, 0 failed.**
- Confirmed `viewOnly` (`trust:view`, `billing:view`, `reports:financial_view`) and `noPermissions` (`paralegal`) are **DENIED** on all financial mutation routes (`POST /trust/deposits`, `POST /trust/disbursements`, `POST /reconciliation/`, `PUT /reconciliation/clearance`, `POST /reconciliation/operating/*`, `POST /ledger/accounts`, `POST /ledger/journals`).

---

## 2. Security & Authorization Findings

1. **`DEF-D5-013` (High) — `GET /api/v1/reports/dashboard` Exposes Firm Financial Totals to `paralegal`:**
   - In `backend/src/modules/reports/report.routes.ts:9-13`:
     ```ts
     reportRouter.get('/dashboard', requirePermission('dashboard:view'), ReportController.getDashboardSummary);
     ```
   - `paralegal` has `dashboard:view` (`seed.ts:242`) but does **not** have `reports:financial_view`.
   - `ReportService.getDashboardSummary` (`report.service.ts:95-100`) returns `financials: { totalInvoiced, totalCollected, totalOutstandingAr, totalTrustBalance, uninvoicedTrustFees }` to any `paralegal` calling `/api/v1/reports/dashboard`.
2. **Attorney Expense Edit Permission Gap (Observed in Live UI Test):**
   - `attorney` has `expenses:create` (`seed.ts:234`) but lacks `expenses:edit`. Attorneys can create expenses on `/billing/expenses` but receive `403 Access denied: Missing required permission [expenses:edit]` when attempting to edit them.
3. **Ethical Wall & Matter-Level Isolation:**
   - `billingRouter` uses `guardMatterReference`, `guardRecordParam(invoiceMatterId)`, and `assertMatterAccess` on payment routes, and `screenedMatterConditions(currentUser)` on list queries.
   - `blockDemoFirmDataAccess` is applied across all financial routers.
