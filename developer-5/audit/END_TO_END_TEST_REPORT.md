# End-to-End Test Report (Developer 5)

**Note on Environment:** This audit is strictly read-only. Automated checks were restricted to static type-checking, frontend build, in-memory RBAC middleware tests, and mocked service/calculation tests. Live database E2E workflows are documented with code-trace evidence and marked `MANUAL VERIFICATION REQUIRED` or `FAIL (Code-Confirmed Bug)` where defects were directly verified in source.

---

## E2E Workflow Matrix

| # | Workflow | Verification Method | Status | Evidence / Notes |
|---|---|---|---|---|
| 1 | Client → Matter → Billing Entry → Invoice | Code trace + Live UI observation | **FAIL (Partial)** | `$0` rate coerced to `$350` (`InvoicesList.jsx:150`); unapproved time imported in UI then rejected by backend; invoice stuck in `Draft` |
| 2 | Matter → Hourly Billing → Invoice Calculation | Code trace | **FAIL (Conditional)** | Works for non-zero `Approved` entries, fails on `$0` rate (`DEF-D5-001`) |
| 3 | Invoice → Partial Payment → Updated Balance | Code trace (`billing.service.ts:902-904`) | **MANUAL VERIFICATION REQUIRED** | `Prisma.Decimal` math verified in code; needs live DB run |
| 4 | Invoice → Full Payment → Paid Status | Code trace (`billing.service.ts:902-904`) | **MANUAL VERIFICATION REQUIRED** | Works via `Record Payment`; API bypass `DEF-D5-008` allows `Paid` without payment |
| 5 | Matter → Expense Entry → Financial Report | Code trace | **FAIL** | `BillingReports.jsx` ignores actual payments for Cash Collections (`DEF-D5-012`); `attorney` cannot edit created expenses |
| 6 | Multiple Invoices → Client Financial Summary | Code trace | **FAIL** | Truncated at 100 records (`DEF-D5-003`) + `Draft` exclusion mismatch |
| 7 | Multiple Matters → Matter-wise Financial Report | Code trace | **MANUAL VERIFICATION REQUIRED** | Requires live DB with >100 records to verify pagination impact |
| 8 | Billing Records → Monthly Revenue Report | Code trace | **FAIL** | `BillingReports.jsx` uses `Approved`/`Billed` time instead of `PaymentRecord` (`DEF-D5-012`) |
| 9 | Invoice → PDF Generation → Download | Code trace (`InvoicesList.jsx`) | **MANUAL VERIFICATION REQUIRED** | Browser print preview only; no server-side PDF/Word download for invoices |
| 10 | User Role → Financial Permissions → Unauthorized Access | Automated (`financial-mutation-rbac.test.ts`) + Code trace | **FAIL (Partial)** | Mutation routes: **33/33 PASS**. However `GET /reports/dashboard` leaks `financials` to `paralegal` (`DEF-D5-013`) |
| 11 | PI Settlement Scenario A (`$60,000`) & B (`$60,500`) | Automated (`settlement-acceptance-scenarios-a-b.test.ts`, `execute-settlement-mocked.test.ts`) + Code trace | **FAIL (Billed Expense Bug)** | Math passes for unbilled expenses (21/21 mocked checks PASS), but `resolveEligibleExpenseCents` double-deducts `Billed` expenses (`DEF-D5-007`) |
