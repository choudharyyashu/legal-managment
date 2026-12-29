# Billing Module Audit

**Scope:** Billable Hours, Expenses, Time-to-Invoice Import, Billing Overview, Adjustments, Pagination, and Permissions  
**Source Files Inspected:**
- Frontend: `frontend/src/features/billing/pages/BillingOverview.jsx`, `BillableHours.jsx`, `ExpensesList.jsx`, `InvoicesList.jsx`
- Frontend Time: `frontend/src/features/time-tracking/pages/TimeTracking.jsx`, `TimeApprovals.jsx`
- Backend: `backend/src/modules/billing/billing.routes.ts`, `billing.service.ts`, `backend/src/modules/expenses/expense.routes.ts`, `expense.service.ts`, `backend/src/modules/time/*`

---

## 1. Feature-by-Feature Verification

| Feature | Frontend UI | API / Backend | Persistence | Status |
|---|---|---|---|---|
| **Time Entry Creation** | `TimeTracking.jsx` (`Log Time Entry`) | `POST /api/v1/time` | `time_entries` | Working (requires approval before billing) |
| **Time Approval** | `TimeApprovals.jsx` (`Approve` / `Reject`) | `PATCH /api/v1/time/:id/approve` | `time_entries` (`Approved`) | Working (`canApproveTime` required) |
| **Billable Hours View** | `BillableHours.jsx` (`/billing/hours`) | `GET /api/v1/time` | `time_entries` | Filters `Approved`/`Exported` & `isBillable` |
| **Expense Add / Edit** | `ExpensesList.jsx` (`/billing/expenses`) | `POST /expenses`, `PATCH /expenses/:id` | `expenses` + GL (`5000`/`1010`) | **Permission gap:** `attorney` can create but cannot edit (`expenses:edit` missing in `seed.ts`) |
| **Double-Billing Prevention** | `InvoicesList.jsx` filters `status !== 'Billed' && status !== 'Invoiced'` | `billing.service.ts` locks `time_entries` & `expenses` (`FOR UPDATE`) and checks `invoiceLineItem` | `invoice_line_items`, `time_entries`, `expenses` | **Working** on backend; prevents double billing |
| **Unbilled Time Import** | `InvoicesList.jsx` (`handleImportUnbilledActivities`) | `POST /api/v1/billing/invoices` | `invoice_line_items` | **DEFECTIVE** (see below) |
| **Billing Pagination (>100 records)** | Contexts load default page | `billing.service.ts:92` `Math.min(100, ...)` | `invoices`, `expenses`, `time_entries` | **DEFECTIVE** (older records omitted from UI) |

---

## 2. Confirmed Defects in Billing

1. **`DEF-D5-001` (High) — `$0` Rate Time Entry Coerced to `$350/hr`:**
   - In `frontend/src/features/billing/pages/InvoicesList.jsx:150`, `handleImportUnbilledActivities` sets `unitRate: Number(t.rate) || 350`.
   - Any time entry with a legitimate `$0` hourly rate (e.g., pro-bono or flat-fee included work) is silently imported at `$350.00/hr`.
2. **`DEF-D5-002` (High) — Unapproved (`Submitted`) Time Entries Imported into Invoice Draft:**
   - `frontend/src/features/billing/pages/InvoicesList.jsx:90-94` filters `t.status !== 'Billed' && t.status !== 'Invoiced' && t.isBillable !== false`, omitting `t.status === 'Approved'`.
   - Unapproved entries load into the draft modal and then fail on submit because `backend/src/modules/billing/billing.service.ts:229-234` throws `TIME_ENTRY_NOT_APPROVED`.
3. **`DEF-D5-003` (Medium) — 100-Record Pagination Cap Truncates Older Billing Data:**
   - `backend/src/modules/billing/billing.service.ts:92` caps `limit` at `100` (`Math.min(100, Math.max(1, query.limit || 20))`).
   - Frontend contexts fetch a single page without full pagination traversal, causing older invoices/expenses/time entries (>100 records) to disappear from client-side lists and totals.
4. **Missing / Incomplete Features:**
   - **Credit Notes:** Not implemented as a separate entity; only negative/discount `Adjustment` line items exist on invoice creation.
   - **Retainer Auto-Replenishment / Evergreen Retainer Alerts:** Not implemented.
