# Developer 5 — Manual Verification Checklist

All items below require manual testing against a running migrated & seeded database because they involve live UI rendering, print/PDF formatting, or unrun DB-backed workflows.

---

### MV-01: Invoice Print Preview & Currency Formatting — `MANUAL REQUIRED`
- **Why Manual:** Browser `window.print()` layout, firm letterhead, and line-item alignment cannot be verified by Vite build alone.
- **Screen:** `/billing/invoices`
- **Role:** `billing` (`r.adams@utahslawyers.com`) or `super_admin`
- **Steps:** Open any invoice → click **Printer** icon → verify Client Name, Matter Number, Line Items, Subtotal, Adjustments, Total, Paid, Balance Due, and Print/PDF output.
- **Evidence:** Screenshot / saved PDF of print preview.

### MV-02: Partial, Full & Multi-Invoice Payment Flows — `MANUAL REQUIRED`
- **Why Manual:** Requires live DB persistence and UI balance refresh.
- **Screen:** `/billing/invoices` and `/billing/payments`
- **Role:** `billing` or `super_admin`
- **Steps:** Create `$1,000` invoice → pay `$400` (`Partially Paid`, balance `$600`) → pay `$600` (`Paid`, balance `$0`) → test multi-invoice split payment.
- **Evidence:** Screenshots of invoice statuses and `/billing/payments` table.

### MV-03: Trust Dual-Control Approval Workflow — `MANUAL REQUIRED`
- **Why Manual:** Requires two distinct user sessions (maker & checker).
- **Screen:** `/billing/trust`
- **Roles:** Maker = `billing` (`r.adams@utahslawyers.com`), Checker = `supervisor` (`d.sterling@utahslawyers.com`) or `super_admin`
- **Steps:** Submit trust disbursement request above policy threshold as Maker → confirm Maker cannot self-approve → log in as Checker and approve → verify ledger balance and audit log.
- **Evidence:** Screenshots of request status + audit log.

### MV-04: 3-Way Trust Reconciliation & Month-End Lock — `MANUAL REQUIRED`
- **Why Manual:** Requires live GL + Trust Sub-Ledger + Bank CSV data.
- **Screen:** `/billing/reconciliation` and `/billing/general-ledger`
- **Role:** `supervisor` or `super_admin` (certifier role)
- **Steps:** Import sample IOLTA CSV (`docs/client-demo-pack-2026-12-24/trust-reconciliation/`) → match items → verify `$0.00` variance → certify → attempt posting a backdated journal in the certified month on `/billing/general-ledger` and confirm rejection.
- **Evidence:** Screenshot of certified reconciliation + `ACCOUNTING_PERIOD_CLOSED` error toast.

### MV-05: Paralegal Financial UI & API Access Restriction — `MANUAL REQUIRED`
- **Why Manual:** Live browser session + DevTools check for `/reports/dashboard` response.
- **Screen:** `/reports/financial`, `/billing/invoices`, `/dashboard`
- **Role:** `paralegal` (`m.vance@utahslawyers.com`)
- **Steps:** Attempt direct navigation to `/reports/financial` and `/billing/invoices` (must block); inspect `/api/v1/reports/dashboard` network response in DevTools (currently exposes `financials` — verify after fix).
- **Evidence:** Screenshot of access denied + network payload.

### Automated Verified (Do NOT Re-Test Manually)
- **Route-level RBAC guards on Trust/Ledger/Reconciliation mutations:** `AUTOMATED VERIFIED` (`financial-mutation-rbac.test.ts`: 33/33 PASS).
- **PI Settlement Scenarios A (`$60,000`) & B (`$60,500`) core math (unbilled expenses):** `AUTOMATED VERIFIED` (`settlement-acceptance-scenarios-a-b.test.ts`, `execute-settlement-mocked.test.ts`: 21/21 PASS).
