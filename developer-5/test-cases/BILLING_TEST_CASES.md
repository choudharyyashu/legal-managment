# Billing Module Test Cases

| TC ID | Scenario | Steps | Expected Result | Observed Code Status |
|---|---|---|---|---|
| **TC-BILL-01** | Approved time import | Log `2.5 hrs @ $400` in `/time`, approve in `/time/approvals`, import in `/billing/invoices` | Rate `$400`, Amount `$1,000` | **PASS** (for non-zero approved entries) |
| **TC-BILL-02** | `$0` rate time entry import | Log `1.0 hr @ $0`, approve, import into invoice | Rate `$0`, Amount `$0` | **FAIL (`DEF-D5-001`)** — imported as `$350/hr` |
| **TC-BILL-03** | Unapproved (`Submitted`) time import | Log time without approving, open `/billing/invoices` → Import Unbilled | Unapproved time excluded from import | **FAIL (`DEF-D5-002`)** — imported in UI, rejected by API |
| **TC-BILL-04** | Expense add & edit | Add `$250` expense on `/billing/expenses`, edit to `$300` | Expense updated to `$300` on same matter | **PASS** for `billing`/`supervisor`; `403` for `attorney` (`expenses:edit` missing) |
| **TC-BILL-05** | Double-billing prevention | Invoice time + expense, reopen Create Invoice for same matter | Billed items do not reappear; API returns `409` | **PASS** |
| **TC-BILL-06** | >100 records pagination | Create >100 invoices/expenses/time entries | All records & totals reflected | **FAIL (`DEF-D5-003`)** — capped at 100 |
