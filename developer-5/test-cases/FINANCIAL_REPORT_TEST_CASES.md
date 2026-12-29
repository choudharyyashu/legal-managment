# Financial & Billing Reports Test Cases

| TC ID | Scenario | Steps | Expected Result | Observed Code Status |
|---|---|---|---|---|
| **TC-REP-01** | Cash Collections accuracy | Approve `$1,000` time entry (unpaid), open `/billing/reports` | `Cash Collections = $0.00` | **FAIL (`DEF-D5-012`)** — shows `$1,000.00` from approved time |
| **TC-REP-02** | Overview vs Financial Reports parity | Create `Draft` invoice, compare `BillingOverview` vs `/reports/financial` | Consistent or clearly separated Draft vs Issued totals | **FAIL** — `ReportService` excludes `Draft`, UI overview includes `Draft` |
| **TC-REP-03** | Paralegal UI financial block | Log in as `paralegal`, open `/reports/financial` and `/billing/invoices` | Access denied | **MANUAL REQUIRED** (configured in `router.jsx`) |
| **TC-REP-04** | Paralegal API financial block | Call `GET /api/v1/reports/dashboard` as `paralegal` | `financials` omitted or `403` | **FAIL (`DEF-D5-013`)** — `dashboard:view` exposes `financials` |
| **TC-REP-05** | AR Aging accuracy | Open `/reports/financial` with issued unpaid invoices | Aging buckets match DB `balanceDue` | **MANUAL REQUIRED** |
