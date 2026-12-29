# Invoice Management Audit

**Source Files Inspected:**
- Frontend: `frontend/src/features/billing/pages/InvoicesList.jsx`
- Backend: `backend/src/modules/billing/billing.routes.ts`, `billing.controller.ts`, `billing.service.ts`, `billing.validation.ts`
- Prisma Model: `Invoice`, `InvoiceLineItem`

---

## 1. Invoice Lifecycle & Field Verification

| Check | Implementation Status | Details |
|---|---|---|
| **Invoice Numbering Uniqueness** | Verified | `generateInvoiceNumber` (`INV-YY-XXXX`) + `@unique` constraint in Prisma |
| **Client & Matter Linking** | Verified | Validates `matter.clientId === input.clientId` and cross-matter line items |
| **Line Item Fields** | Verified | `itemType` (`Time`, `Expense`, `FlatFee`, `Adjustment`), `description`, `quantity`, `unitRate`, `totalPrice` |
| **Print / Preview** | UI Modal Only | `InvoicesList.jsx` has a Print Preview modal (`window.print()`), **no backend PDF or Word (`.docx`) export endpoint** for invoices |
| **Draft → Issued Transition** | **DEFECTIVE (UI Missing)** | `createInvoice` creates invoices with `status: 'Draft'`; **no Issue button exists in `InvoicesList.jsx`** |
| **Void / Cancel Action** | **DEFECTIVE (UI Missing)** | Backend `updateStatus` supports `Void` (and reverses GL + releases time/expenses), but **no Void button exists in `InvoicesList.jsx`** |
| **Status Integrity (`Paid`)** | **DEFECTIVE (API Bypass)** | `PATCH /api/v1/billing/invoices/:id/status` allows setting `status: 'Paid'` directly without any payment! |

---

## 2. Confirmed Defects

1. **`DEF-D5-008` (Critical) — Invoice Can Be Marked `Paid` via API Without Any Payment:**
   - `billing.validation.ts:53-54` (`updateInvoiceStatusSchema`) includes `'Paid'` and `'Partially Paid'`.
   - `billing.service.ts:430-468` (`updateStatus`) has no guard blocking `'Paid'` or `'Partially Paid'` transitions. Calling `PATCH /api/v1/billing/invoices/:id/status` with `{"status": "Paid"}` marks the invoice `Paid` while `paidAmount` stays `$0` and `balanceDue` stays unchanged.
2. **`DEF-D5-009` (Critical) — Missing Issue & Void Buttons in `InvoicesList.jsx`:**
   - `InvoicesList.jsx:370-392` only renders `Printer` and `Record Payment` in the `Actions` column.
   - Newly created invoices start in `'Draft'` (`billing.service.ts:374`) and cannot be transitioned to `'Issued'` or `'Void'` from the UI.
   - Note: `BillingService.applyPayment` auto-posts AR (`1200`) / Revenue (`4000`) when a payment arrives on an invoice without a prior AR journal, which masks the missing `Issue` step until reporting/aging checks filter out `Draft` invoices (`report.service.ts:62`).
