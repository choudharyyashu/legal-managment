# Invoice Management Test Cases

| TC ID | Scenario | Steps | Expected Result | Observed Code Status |
|---|---|---|---|---|
| **TC-INV-01** | Create invoice & numbering | Generate 2 invoices on `/billing/invoices` | Unique `INV-YY-XXXX` numbers, linked to client & matter | **PASS** |
| **TC-INV-02** | Issue Draft invoice from UI | Create invoice (`Draft`), click **Issue** in `/billing/invoices` | Status transitions to `Issued`, GL `Dr 1200 / Cr 4000` posted | **FAIL (`DEF-D5-009`)** — no Issue button in UI |
| **TC-INV-03** | Void unpaid invoice from UI | Click **Void** on unpaid invoice | Status `Void`, GL reversed, time/expenses released | **FAIL (`DEF-D5-009`)** — no Void button in UI |
| **TC-INV-04** | Direct `Paid` status via API | `PATCH /api/v1/billing/invoices/:id/status` with `{"status":"Paid"}` | Rejected (`400`) unless fully paid | **FAIL (`DEF-D5-008`)** — transitions to `Paid` with `$0` paid |
| **TC-INV-05** | Void paid invoice | `PATCH /api/v1/billing/invoices/:id/status` with `{"status":"Void"}` on paid invoice | Rejected (`INVOICE_PAID_CANNOT_VOID`) | **PASS** |
| **TC-INV-06** | Print / PDF preview | Click **Printer** icon on invoice row | Printable statement renders with accurate totals | **MANUAL REQUIRED** |
