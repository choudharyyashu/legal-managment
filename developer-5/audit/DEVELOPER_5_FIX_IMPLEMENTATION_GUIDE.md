# Developer 5 — Fix Implementation Guide

**Recommended Fix Order (Priority-Driven):**

---

## Priority 1 (Critical Financial Integrity Bugs — Fix First)

### 1. Fix Double-Deducted Billed Expenses in PI Settlement (`DEF-D5-007`)
- **Backend:** In `backend/src/modules/personal-injury/settlement-calculator.util.ts` (`resolveEligibleExpenseCents`), add `'BILLED'` and `'INVOICED'` to the excluded status list so already-billed expenses return `0`.
- **Frontend:** Ensure `mapMatterExpensesForSettlement` in `settlementFigures.js` applies the exact same exclusion.
- **Regression Test:** Add a test case where 1 of 3 expenses (`$400`) is `Billed` and verify Client Net = `$60,400`.

### 2. Block Uncleared Trust Funds on Invoice Payment (`DEF-D5-010`)
- **Backend:** In `backend/src/modules/billing/billing.service.ts` (`applyPayment`), lock `id, balance, pending_balance` from `trust_sub_ledgers`, compute `availableFunds = balance - pendingBalance`, and reject with `INSUFFICIENT_CLEARED_TRUST_FUNDS` if `availableFunds < paymentAmount`. Also update `availableBalance` on deduction.
- **Regression Test:** Pending `$1,000` deposit must fail `Trust Transfer` payment until cleared.

### 3. Block Direct `Paid` / `Partially Paid` Status Transitions via API (`DEF-D5-008`)
- **Backend:** Remove `'Paid'` and `'Partially Paid'` from `updateInvoiceStatusSchema` in `billing.validation.ts`, and guard `BillingService.updateStatus` so payment-derived statuses can only be set by `applyPayment` / `reversePayment`.
- **Regression Test:** `PATCH /invoices/:id/status` with `{"status": "Paid"}` must return `400`.

### 4. Add `Issue` and `Void` Buttons to `InvoicesList.jsx` (`DEF-D5-009`)
- **Frontend:** In `frontend/src/features/billing/pages/InvoicesList.jsx` (`actions` column), add an **Issue** button for `Draft` invoices (calling `PATCH /invoices/:id/status` with `Issued`) and a **Void** button for `Draft`/`Issued` invoices with `$0` paid.

### 5. Clear `pendingBalance` Hold on Pending Deposit Reversal (`DEF-D5-004`)
- **Backend:** In `backend/src/modules/trust/trust.service.ts` (`reverseTransaction`), check `original.clearanceStatus === 'PENDING'` (and `wasDeposit`); decrement `pendingBalance` alongside `balance` and recompute `availableBalance`.

---

## Priority 2 (High-Impact Billing, Reconciliation & Reporting Fixes)

6. **Fix `$0` Rate & Unapproved Time Import (`DEF-D5-001`, `DEF-D5-002`):**
   - `InvoicesList.jsx`: Filter `unbilledTimeForMatter` to `t.status === 'Approved' || t.status === 'Exported'`, and replace `Number(t.rate) || 350` with `t.rate !== null && t.rate !== undefined ? Number(t.rate) : 0`.
7. **Fix `BillingReports.jsx` Cash Collections (`DEF-D5-012`):**
   - Compute collections from actual `PaymentRecord`s (grouped by matter practice area) via backend report endpoint instead of `timeEntries`.
8. **Fix `GET /reports/dashboard` Financial Exposure (`DEF-D5-013`):**
   - In `ReportService.getDashboardSummary`, omit or redact `financials` unless `currentUser` has `reports:financial_view` (or `billing:overview_view`).
9. **Fix CSV Same-Day Duplicate Import & Operating Opening Balance (`DEF-D5-005`, `DEF-D5-006`):**
   - Include within-file occurrence index in `rowHash` so two identical real transactions in one CSV are not collapsed; validate operating `statementOpeningBalance` against prior certified month's `statementEndingBalance`.
10. **Add Invoice Payment Reversal & Pagination Traversal (`DEF-D5-011`, `DEF-D5-003`):**
    - Implement `POST /billing/payments/:id/reverse` (atomic GL reversal + invoice `paidAmount`/`balanceDue` recalculation) and proper server-side aggregation/pagination for >100 records.
