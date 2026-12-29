# Financial & Billing Reports Audit

**Source Files Inspected:**
- Frontend: `frontend/src/features/reports/pages/FinancialReports.jsx`, `StaffReports.jsx`, `MatterReports.jsx`, `frontend/src/features/billing/pages/BillingReports.jsx`, `BillingOverview.jsx`
- Backend: `backend/src/modules/reports/report.routes.ts`, `report.controller.ts`, `report.service.ts`

---

## 1. Report Inventory & Data Source Audit

| Report / Screen | Route | Data Source | Accuracy Verdict |
|---|---|---|---|
| **Financial Reports** | `/reports/financial` | `GET /api/v1/reports/dashboard` + `GET /api/v1/reports/ar-aging` | Excludes `Draft` invoices in backend (`status: { notIn: ['Void', 'Cancelled', 'Draft'] }`), which causes mismatch with `BillingOverview` if invoices are stuck in `Draft` |
| **Billing Reports** | `/billing/reports` | `useTime()` (`timeEntries`) + `reports/dashboard` | **DEFECTIVE:** "Cash Collections" by Practice Group is calculated from `Approved`/`Billed` time entries, NOT actual `PaymentRecord`s |
| **AR Aging Report** | `GET /reports/ar-aging` | `prisma.invoice.findMany` | Accurate for issued unpaid invoices; excludes `Draft` |
| **Staff Reports** | `/reports/staff` | `useTime()` + `useUsers()` | Subject to 100-record pagination truncation if >100 time entries exist |
| **Matter Reports** | `/reports/matters` | `useMatters()` + `useTime()` | Subject to 100-record pagination truncation |

---

## 2. Confirmed Defects

1. **`DEF-D5-012` (High) — "Cash Collections" in `BillingReports.jsx` Computed from Approved Time Entries Instead of Payments:**
   - In `frontend/src/features/billing/pages/BillingReports.jsx:66-76`:
     ```js
     if (entry.status === 'Approved' || entry.isBilled) {
       existing.collected += amount;
     }
     ```
   - Approved/billed time entries that have **never been paid** are reported as **Cash Collections**, inflating collection figures and mismatching `PaymentRecords` and `FinancialReports.jsx`.
2. **Overview vs. Reports Totals Mismatch:**
   - Because newly created invoices remain in `Draft` (due to missing Issue button in `InvoicesList.jsx`), `ReportService.getDashboardSummary` (`report.service.ts:62`) excludes `Draft` invoices from `totalInvoiced`, while `BillingOverview.jsx` / `InvoicesList.jsx` sums client-side loaded invoices including `Draft`s.
3. **Missing Export & Backend Aggregation:**
   - `BillingReports.jsx` exports CSV client-side from truncated arrays; no server-side PDF/Excel financial report endpoints exist for practice-group or monthly/yearly revenue breakdowns.
