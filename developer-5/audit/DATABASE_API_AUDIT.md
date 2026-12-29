# Financial Database & API Audit

**Scope:** Prisma Models, Foreign Keys, Unique Constraints, Transactions, API Validation, Pagination, and Error Handling  
**Source Files Inspected:** `backend/prisma/schema.prisma`, `backend/src/modules/billing/*`, `expenses/*`, `trust/*`, `ledger/*`, `reconciliation/*`, `reports/*`

---

## 1. Core Financial Models & Integrity

| Model | Key Constraints / Locks | Notes |
|---|---|---|
| `Invoice` | `invoiceNumber @unique`, `clientId` FK, `matterId` FK | `status` defaults to `'Draft'` |
| `InvoiceLineItem` | `invoiceId` FK, optional `timeEntryId`, `expenseId` | Prevents duplicate allocation via `findFirst` inside `FOR UPDATE` transaction |
| `PaymentRecord` | `paymentReference @unique`, `invoiceId` FK, `clientId` FK | Missing `reversePayment` / `refund` support |
| `Expense` | `expenseCode @unique`, `matterId` FK, `incurredByUserId` FK | Posts `Dr 5000 / Cr 1010` via `ExpenseService.postCost` |
| `TrustSubLedger` | `matterId @unique`, `clientId` FK | Has `balance`, `pendingBalance`, `availableBalance`; `BillingService` only locks/checks `balance` |
| `TrustTransaction` | `trustSubLedgerId` FK, `clearanceStatus` (`PENDING`/`CLEARED`) | `reverseTransaction` does not update `pendingBalance` |
| `GeneralLedgerJournal` & `GeneralLedgerEntry` | `journalNumber @unique`, `accountNumber` FK | Enforces `debit === credit` and `assertPeriodOpen` |
| `ThreeWayReconciliation` / `OperatingBankReconciliation` | Unique period constraints + `isLocked` / `status: 'Certified'` | Operating reconciliation does not cross-check opening balance vs prior month closing |

---

## 2. API & Pagination Findings

1. **100-Record Pagination Cap (`DEF-D5-003`):**
   - `BillingService.getInvoices` (`billing.service.ts:92`) enforces `Math.min(100, Math.max(1, query.limit || 20))`.
   - Frontend contexts (`TimeContext`, `InvoicesList`, `ExpensesList`, `BillingReports`) do not iterate pages beyond the initial fetch, causing datasets >100 records to drop older records from UI tables and client-side totals.
2. **Status Update Validation Gap (`DEF-D5-008`):**
   - `updateInvoiceStatusSchema` (`billing.validation.ts:53-54`) permits `'Paid'` and `'Partially Paid'` via `PATCH /api/v1/billing/invoices/:id/status` without requiring any `PaymentRecord`.
3. **CSV Import Row-Hash Collision (`DEF-D5-005`):**
   - `ReconciliationService.importBankStatement` (`reconciliation.service.ts:1138`) rejects identical rows within the same CSV batch because `rowHash` does not include a line index or occurrence counter within the batch.
