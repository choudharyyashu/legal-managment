# Module-wise audit

**Rule:** “Code found” means only that source/routes/features exist. Except where explicitly stated, module-level end-to-end functionality, live DB persistence and role-specific success paths remain **NOT VERIFIED**.

## Backend module inventory

`app.ts` mounts the domain routes listed below. For each, inspect source and tests before marking functional; none received full authenticated live workflow verification here.

| Backend area | Source folder | Audit finding |
|---|---|---|
| Appeals | `backend/src/modules/appeals` | Route/service present; no live workflow test |
| Authentication | `backend/src/modules/auth` | Auth, password, MFA and token code present; no credentialed login test |
| Backup | `backend/src/modules/backup` | Backup/restore services present; no isolated restore drill run |
| Bankruptcy | `backend/src/modules/bankruptcy` | Routes/service present; no DB workflow test |
| Billing | `backend/src/modules/billing` | Routes/service present; no live invoice/payment workflow test |
| Calendar | `backend/src/modules/calendar` | Routes/service present; no persisted event/reschedule test |
| Clients | `backend/src/modules/clients` | Routes/service present; no full CRUD/duplicate test |
| Communications | `backend/src/modules/communications` | Ingestion and routes present; Apple/iMessage explicitly unsupported |
| Criminal | `backend/src/modules/criminal` | Route/service present; no DB workflow test |
| Documents | `backend/src/modules/documents` | Upload, OCR, drafts, catalog and forms code present; generated outputs not rerun end-to-end |
| Evictions | `backend/src/modules/evictions` | Route/service present; no DB workflow test |
| Expenses | `backend/src/modules/expenses` | Route/service present; no persisted billing/settlement test |
| Family law | `backend/src/modules/family-law` | Route/service present; no DB workflow test |
| Immigration | `backend/src/modules/immigration` | Route/service present; no DB workflow test |
| Intakes | `backend/src/modules/intakes` | Route/service present; specified record linkage not verified |
| Integrations | `backend/src/modules/integrations` | Provider code present; live credentials/connection unverified |
| Ledger | `backend/src/modules/ledger` | Route/service present; no DB balance test |
| Litigation | `backend/src/modules/litigation` | Routes/services present; no filing provider test |
| Matters | `backend/src/modules/matters` | Routes/service present; no full matter lifecycle test |
| Notifications | `backend/src/modules/notifications` | Routes/services present; no real notification sent (intentionally) |
| Personal injury | `backend/src/modules/personal-injury` | Calculation helpers pass; saved settlement/real trust execution unverified |
| Portal | `backend/src/modules/portal` | Routes/auth code present; client-isolation workflow unverified |
| Probate | `backend/src/modules/probate` | Routes/service present; seven stage definitions found; DB history unverified |
| Reconciliation | `backend/src/modules/reconciliation` | Three-way calculation code present; actual ledger/bank test not run |
| Related parties | `backend/src/modules/related-parties` | Route/service present; DB workflow not tested |
| Reports | `backend/src/modules/reports` | Route/service present; report data accuracy not verified |
| Research | `backend/src/modules/research` | Route/service present; no live search/OCR test |
| Settings | `backend/src/modules/settings` | Route/service present; production-setting RBAC not tested |
| Specialty | `backend/src/modules/specialty` | Shared service present |
| Tasks | `backend/src/modules/tasks` | Route/service present; assignment/persistence not tested |
| Templates | `backend/src/modules/templates` | Route/service present; active/approved template state not verified |
| Time | `backend/src/modules/time` | Route/service present; duplicate review/billing workflow not end-to-end tested |
| Trust | `backend/src/modules/trust` | Route/service present; concurrency concern noted in master report |
| Users | `backend/src/modules/users` | Route/service present; role lifecycle not tested |
| Workflows | `backend/src/modules/workflows` | Routes/services present; persisted transitions not verified |

## Frontend feature inventory

The frontend has these 20 feature folders: auth, bankruptcy, billing, calendar, clients, communications, dashboard, documents, immigration, intake, litigation, matters, personal-injury, portal, reports, settings, specialty-practices, tasks, time-tracking, landing, plus shared components/context/services. The public landing and login pages rendered. Private workflows were not authenticated or exercised, so their persistence and error states remain unverified.

## PDF acceptance scope cross-check

- Nine practice-area folders exist (PI, bankruptcy, immigration, family law, litigation, probate, appeals, criminal, evictions); end-to-end completeness is unverified.
- Probate source lists: Appointment of Fiduciary; Statutory Notices to Heirs & Creditors; Creditor Claims Evaluation; Estate Inventory & Appraisal; Estate Accounting & Tax Clearance; Distribution to Beneficiaries; Closing & Discharge of Fiduciary.
- Exact intake/client/matter identifiers from the customer request were not queried.
- Integration code or a sandbox endpoint is not proof of a live provider connection.
