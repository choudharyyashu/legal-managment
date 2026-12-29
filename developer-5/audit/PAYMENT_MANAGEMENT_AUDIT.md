# Payment Management Audit

**Source Files Inspected:**
- Frontend: `frontend/src/features/billing/pages/PaymentRecords.jsx`, `InvoicesList.jsx`
- Backend: `backend/src/modules/billing/billing.service.ts` (`recordPayment`, `allocatePayments`, `applyPayment`, `reportPayment`, `getPayments`), `billing.validation.ts`

---

## 1. Scenario Verification Matrix

| Scenario | Expected Behavior | Actual Code Behavior | Status |
|---|---|---|---|
| **A. $1,000 invoice, no payment** | `balanceDue = $1,000`, `paidAmount = $0` | `createInvoice` sets `paidAmount: 0`, `balanceDue: 1000`, `status: 'Draft'` | **PASS** (status is Draft until issued) |
| **B. $1,000 invoice, $400 partial payment** | `paidAmount = $400`, `balanceDue = $600`, `status = 'Partially Paid'` | `applyPayment` computes `Prisma.Decimal` accurately (`billing.service.ts:902-904`) | **PASS** |
| **C. $1,000 invoice, $1,000 full payment** | `paidAmount = $1,000`, `balanceDue = $0`, `status = 'Paid'` | `applyPayment` updates to `Paid`, posts GL `Dr 1010 / Cr 1200` | **PASS** |
| **D. $1,000 invoice, multiple payments** | Sum of payments reduces balance; `Paid` when `0` | `allocatePayments` and multiple `recordPayment` calls work atomically | **PASS** |
| **E. Duplicate payment request** | Duplicate `transactionReference` blocked | Checked in `applyPayment` | **PASS** (requires `transactionReference` to be provided) |
| **F. Invalid / Overpayment (`>$1,000` or `<= $0`)** | Rejected with 400 error | `INVALID_PAYMENT_AMOUNT` / `PAYMENT_EXCEEDS_BALANCE` thrown (`billing.service.ts:681, 718`) | **PASS** |
| **G. Refund / Payment Reversal** | Ability to reverse an erroneous invoice payment | **MISSING:** No `reversePayment` or `refundPayment` endpoint or UI button exists | **DEFECTIVE / MISSING** |
| **H. Trust Transfer with Uncleared Funds** | Block payment if trust deposit is `PENDING` | **DEFECTIVE:** `applyPayment` checks `trust_sub_ledgers.balance` only, NOT `availableBalance` | **FAIL (CRITICAL)** |

---

## 2. Confirmed Defects

1. **`DEF-D5-010` (Critical) — Uncleared Trust Funds Can Pay Invoices:**
   - `backend/src/modules/billing/billing.service.ts:774-788` executes:
     `SELECT id, balance FROM trust_sub_ledgers WHERE id = ${subLedger.id} FOR UPDATE`
   - Unlike `TrustService.executeDisbursementOperation` (which subtracts `pendingBalance` to enforce `availableFunds`), `BillingService.applyPayment` only checks `balance` and does **not** subtract `pendingBalance`.
   - Result: A client's uncleared/pending trust deposit can be used to pay an invoice before the check/ACH clears the bank.
2. **`DEF-D5-011` (High) — No Invoice Payment Reversal / Refund Capability:**
   - `billing.routes.ts` and `billing.service.ts` have no endpoint to reverse or refund an erroneous `PaymentRecord`.
   - Because `updateStatus` also blocks voiding an invoice with `paidAmount > 0` (`INVOICE_PARTIALLY_PAID_CANNOT_VOID`), a mistyped payment traps the invoice and GL entries with no UI/API correction path.
