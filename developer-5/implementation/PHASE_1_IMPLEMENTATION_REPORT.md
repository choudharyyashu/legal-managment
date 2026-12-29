# Developer 5, Phase 1: Implementation Report

Date: 2026-12-29. Scope: DEF-D5-007, DEF-D5-010, DEF-D5-004.
All three were reproduced on a local test database before the fix. No migration, no new dependency, no production data.

The audit reports in `developer-5/audit/` are not in this repository, so the work follows the Phase 1 brief and the code.

## DEF-D5-010: uncleared trust funds used for invoice payment

- **Files:** `backend/src/modules/billing/billing.service.ts` (`applyPayment`)
- **Before:** the payment was checked against the ledger balance only. With a $900 deposit still pending, a $600 invoice was paid from trust.
- **After:** the payment must fit within balance minus pending balance. Otherwise it is refused with `INSUFFICIENT_CLEARED_TRUST_FUNDS`, the same code a trust disbursement uses. The check runs on the locked ledger row, inside the payment's own transaction. The stored available balance is updated with the payment.
- **Financial impact:** if the pending check bounced after such a payment, the shortage fell on other clients' trust money, and the bounce could not be recorded.
- **Also covered:** batch payments and approved trust requests use the same function.

## DEF-D5-004: pending deposit reversal

- **Files:** `backend/src/modules/trust/trust.service.ts` (`reverseTransaction`, `clearPendingDeposit`, `formatResponse`, `listBankAccounts`)
- **Before:** reversing a $1,000 pending deposit set the balance to $0 but left $1,000 pending. The client's next cleared $1,000 could not be spent.
- **After:**
  - The reversal changes balance, pending and available together, in one transaction.
  - If the ledger's pending total is smaller than the deposit, the reversal stops with `PENDING_BALANCE_MISMATCH`, so pending never goes negative.
  - A cleared deposit cannot be reversed when that would need pending money (`INSUFFICIENT_CLEARED_TRUST_FUNDS`).
  - A reversed deposit can no longer be cleared (`ALREADY_REVERSED`). Before, clearing it released another deposit's hold.
  - Available funds shown on trust screens are worked out as balance minus pending, so ledgers with an old stored value show correctly.
- **Financial impact:** cleared client money was stuck, and the available amount could be shown too high.
- **Unchanged:** the reversing journal, the duplicate check and the audit entry. The audit entry names both transactions and now also records the new pending balance.

## DEF-D5-007: settlement deducts an invoiced expense again

- **Files:** `backend/src/modules/personal-injury/settlement-calculator.util.ts`, `backend/src/modules/documents/drafts/draft.data-resolver.ts`, `frontend/src/utils/settlementCalculations.js`
- **Before:** with $400 already invoiced and $100 not invoiced, the settlement deducted $500.
- **After:** expenses with status Billed or Invoiced are left out, so it deducts $100. Voiding the invoice makes the expense deductible again. The settlement screens and the closing statement follow the same rule. The formula and integer-cent arithmetic are unchanged.
- **Financial impact:** the client was charged twice for the same cost.

## Decision to confirm with the firm

An expense can be on an invoice the client has **not paid yet**. It is left out of the settlement and stays due on the invoice, as the brief says. To recover it from the settlement instead, the invoice would have to be settled in the same step. That is not built.

## Remaining risks

- **Existing records were not checked or corrected.** Production may hold ledgers with pending money left by an earlier reversal, invoices already paid from uncleared money, or settlements that deducted an invoiced expense. A stuck pending amount still blocks spending until it is corrected.
- **Saved settlements that are not paid yet:** if one includes an invoiced expense, its total no longer matches the expense register and payout is refused. Save the settlement again first.
- The list of excluded statuses exists in both the backend and the frontend. Change them together.
- Period lock was not changed and has no new test.

## Manual verification

Use a test matter, never a client's.

1. Record a pending $900 trust deposit and try to pay a $600 invoice by Trust Transfer. It must be refused.
2. Reverse a pending deposit on the Trust screen. Balance, pending and available must all drop correctly.
3. Invoice one of two expenses on an injury matter and open the settlement calculator. Only the other expense must be listed.
