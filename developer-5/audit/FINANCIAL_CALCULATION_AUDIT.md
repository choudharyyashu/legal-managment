# Financial Calculation Audit

**Priority:** HIGH  
**Source Files Inspected:**
- `backend/src/modules/personal-injury/settlement-calculator.util.ts`
- `backend/src/modules/personal-injury/pi.service.ts` (`computeSettlementFigures`)
- `backend/src/modules/billing/billing.service.ts` (`createInvoice`, `applyPayment`)
- `backend/src/modules/ledger/ledger.service.ts` (`executePostJournal`)
- `frontend/src/features/billing/pages/InvoicesList.jsx`

---

## 1. Calculation Formula Verification

| Calculation | Backend Implementation | Precision / Rounding | Issues Found |
|---|---|---|---|
| **Billable Hours × Rate** | `Number((li.quantity * li.unitRate).toFixed(2))` in `billing.service.ts:346` | 2-decimal rounding | Backend trusts `li.unitRate` sent by frontend; frontend `InvoicesList.jsx:150` coerces `$0` rate to `$350` |
| **Invoice Subtotal & Adjustments** | `calculatedTotal += totalPrice` (or `-= totalPrice` for `Adjustment`), clamped to `Math.max(0, ...)` | 2-decimal rounding | No configured tax engine (no tax rate field on invoices) |
| **Partial & Full Payment Balance** | `Prisma.Decimal` with `ROUND_HALF_UP` (`billing.service.ts:703`, `902-904`) | `Prisma.Decimal` (exact) | Overpayment (`> balanceDue`) and `<= 0` rejected cleanly |
| **PI Contingency Fee** | Integer-cent math (`toCents`, `centsToDollars`) in `settlement-calculator.util.ts` | Exact integer cents | Verified against Scenario A (`30%` of `$100k = $30k`) & B |
| **PI Medical Liens** | `resolveApprovedLienCents`: `negotiatedAmount` → `finalPayoffAmount` → `amount` → `verifiedAmount` → `assertedAmount` | Exact integer cents | Skips `WAIVED`, `REJECTED`, `DISPUTED`, `VOID`, `PAID` |
| **PI Case Expenses** | `resolveEligibleExpenseCents` (`settlement-calculator.util.ts:27-37`) | Exact integer cents | **CRITICAL BUG:** Does NOT skip `Billed` / `Invoiced` expenses! |
| **Ledger Debit = Credit** | `Math.abs(totalDebit - totalCredit) >= 0.01` (`ledger.service.ts`) | 2-decimal tolerance | Enforced on all journal postings |

---

## 2. Critical Calculation Defect (`DEF-D5-007`)

- **PI Settlement Double-Deducts Already-Billed Expenses:**
  - `pi.service.ts:1419-1423` loads all `tx.expense.findMany({ where: { matterId: matter.id } })` and sums `resolveEligibleExpenseCents(e)`.
  - `settlement-calculator.util.ts:27-37` only returns `0` for `DRAFT`, `VOID`, `VOIDED`, `REJECTED`, `DELETED`, `REIMBURSED`.
  - When a `$400` expense was already billed on a client invoice (`status = 'Billed'`), it is **not** excluded, so a `$100,000` settlement with `$30,000` fee, `$7,000` lien, and `$400 (Billed) + $600 + $2,000` expenses computes `$60,000` Net to Client instead of `$60,400`.

---

## 3. Input & Edge-Case Handling

| Edge Case | Behavior |
|---|---|
| **Zero (`0`) payment** | Rejected (`INVALID_PAYMENT_AMOUNT`) |
| **Negative payment** | Rejected (`INVALID_PAYMENT_AMOUNT`) |
| **Overpayment (`> balanceDue`)** | Rejected (`PAYMENT_EXCEEDS_BALANCE`) |
| **Zero (`0`) hourly rate** | **Bug:** Frontend `Number(t.rate) || 350` turns `0` into `350` |
| **Unbalanced journal (`Dr !== Cr`)** | Rejected by `LedgerService.executePostJournal` |
| **Duplicate payment** | `applyPayment` checks duplicate `transactionReference` on same invoice; `allocatePayments` appends `-${i+1}` |
