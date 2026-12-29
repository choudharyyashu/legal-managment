# Accounting Module Audit

**Scope:** Chart of Accounts, General Ledger, Manual Journal Entries, Operating Account, Trust/IOLTA Sub-Ledgers, Period Locking, and 3-Way / Operating Reconciliation  
**Source Files Inspected:**
- Frontend: `ChartOfAccounts.jsx`, `GeneralLedgerView.jsx`, `OperatingAccount.jsx`, `TrustAccount.jsx`, `ThreeWayReconciliation.jsx`
- Backend: `ledger.service.ts`, `trust.service.ts`, `trust-requests.service.ts`, `trust-approval-policy.ts`, `reconciliation.service.ts`, `expense.service.ts`

---

## 1. Accounting Architecture & Controls

| Control / Feature | Implementation | Verdict |
|---|---|---|
| **Chart of Accounts** | Seeded accounts `1010` (Operating Cash), `1020` (IOLTA Trust Bank), `1200` (AR), `2100` (Client Trust Liability), `4000` (Legal Fee Revenue), `5000` (Operating Expenses) | Working |
| **Double-Entry Balance (`Debit === Credit`)** | `LedgerService.executePostJournal` validates `Math.abs(totalDebit - totalCredit) >= 0.01` and rejects unbalanced journals | **Verified Working** |
| **Closed / Certified Period Lock** | `LedgerService.assertPeriodOpen` (`ledger.service.ts:26-57`) blocks Trust postings after certified 3-way reconciliation month-end and Operating (`1010`) postings after certified operating bank reconciliation | **Verified Working** |
| **Trust Overdraft Prevention** | `TrustService.executeDisbursementOperation` (`trust.service.ts:403-435`) uses `FOR UPDATE` row lock and checks both `balance` and `availableFunds` (`balance - pendingBalance`) | **Verified Working** on direct trust disbursements; **bypassed** in `BillingService` trust invoice payment |
| **Dual-Control Trust Approval** | `trust-requests.service.ts` + `trust-approval-policy.ts` enforces maker-checker separation for trust payment requests above threshold | Working |
| **Expense GL Posting** | `ExpenseService.postCost` (`expense.service.ts:21-48`) posts `Dr 5000 / Cr 1010` | Working |

---

## 2. Confirmed Accounting Defects

1. **`DEF-D5-004` (Critical) — Reversing a Pending Trust Deposit Does Not Clear `pendingBalance` Hold:**
   - In `backend/src/modules/trust/trust.service.ts:914-942`, `reverseTransaction` deducts `amount` from `trust_sub_ledgers.balance`, creates a `Deposit Reversal` transaction, and posts a mirrored GL journal, but **never decrements `pendingBalance`** when the original deposit had `clearanceStatus === 'PENDING'`.
   - Result: `availableBalance` remains artificially reduced until someone manually triggers `Clear Funds`.
2. **`DEF-D5-005` (High) — CSV Bank Statement Import Drops Legitimate Identical Same-Day Transactions:**
   - `backend/src/modules/reconciliation/reconciliation.service.ts:1138-1143` computes `rowHash` per CSV line and marks any second row in the same import with the same `rowHash` as `DUPLICATE`, skipping it.
   - Two genuine identical checks/wires on the same day for the same amount are silently dropped.
3. **`DEF-D5-006` (High) — Operating Reconciliation Does Not Validate Opening Balance Against Prior Certified Ending Balance:**
   - `ReconciliationService.finalizeOperating` (`reconciliation.service.ts:785-865`) accepts `input.statementOpeningBalance` without verifying it matches the previous month's certified `statementEndingBalance`. An incorrect opening balance can still be certified if variance against the adjusted statement equals `$0.00`.
4. **3-Way Trust Reconciliation (`reconciliation.service.ts:100-220`):**
   - Core 3-way formula (`Adjusted Bank Balance` vs `GL Account 2100/1020` vs `Sum of Client Trust Sub-Ledgers`) and `$0.00` variance lock on certification are properly implemented.
