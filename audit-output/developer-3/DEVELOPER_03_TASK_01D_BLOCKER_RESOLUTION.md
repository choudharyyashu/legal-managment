# DEVELOPER 3 — TASK 01D: Resolve Local Testing Blockers

**Date:** 2026-12-29  
**Disposition:** **Analysis complete; no changes applied; waiting for approval.**  
**Database safety:** All DB inspection used explicit loopback `127.0.0.1:3306/legalpro_dev3_test`. No Railway access was attempted.

## Executive result

The imported DB is available, but it is **not schema-identical** to `backend/prisma/schema.prisma`. The currently pending migration is entirely unapplied. In addition, normal `server.ts` startup launches timers and services that are not all disabled by env flags; importing the app itself has a module-level token cleanup interval. I did not apply schema changes, run tests that mutate data, or start the app.

## Phase 1 — Schema and migration verification

### Migration history

- `backend/prisma/migrations` contains 16 migration directories.
- Read-only `prisma migrate status --schema prisma/schema.prisma`, with `DATABASE_URL` overridden to the explicit local DB, found 16 migration files and reported only `20261228070000_attorney_approval_and_documents_hidden_by_default` as not applied.
- A direct read-only lookup of `_prisma_migrations` found no successful, non-rolled-back row for that migration. **No migration was executed.**

### Exact pending migration effects

`backend/prisma/migrations/20261228070000_attorney_approval_and_documents_hidden_by_default/migration.sql` contains these changes:

1. `INSERT IGNORE` grants `documents:approve`, `documents:reject`, and `documents:send` to role IDs `super_admin` and `attorney` (up to six role/permission pairs).
2. Changes `documents.client_visible` default to `false`; existing rows are intentionally retained as-is.

Read-only state checks show:

- Existing grants for those three keys across those two roles: **0**.
- Current `documents.client_visible` default: **1/true**.
- Therefore this migration is **not partially reflected** in the imported DB: neither grant rows nor its default change is present.

### Current DB versus Prisma schema (exact diff direction)

Used read-only Prisma diff in the correct direction, **from imported local database to current schema**. It exited successfully and produced a non-empty script. No generated SQL was run.

| Operation required to make imported DB match current Prisma schema | Count |
|---|---:|
| Add foreign keys | 52 |
| Alter tables/columns | 5 |
| Drop indexes | 4 |
| Redefine index | 1 |
| Create/drop tables | 0 |

The reverse comparison (schema to DB) naturally reports opposite-direction operations; it must not be mistaken for a correction script to run.

#### 52 missing foreign-key constraints according to the diff

The diff proposes these constraints. `CASCADE`, `RESTRICT`, and `SET NULL` below are `ON DELETE` actions; Prisma diff also specifies `ON UPDATE CASCADE` for all entries.

1. `pi_incidents.matter_id` → `matters.id` (CASCADE).
2. `pi_insurance_policies.matter_id` → `matters.id` (CASCADE).
3. `pi_insurance_policies.incident_id` → `pi_incidents.id` (SET NULL).
4. `pi_medical_providers.matter_id` → `matters.id` (CASCADE).
5. `pi_medical_record_requests.matter_id` → `matters.id` (CASCADE).
6. `pi_medical_record_requests.provider_id` → `pi_medical_providers.id` (CASCADE).
7. `pi_incident_parties.incident_id` → `pi_incidents.id` (CASCADE).
8. `pi_medical_billing_summaries.matter_id` → `matters.id` (RESTRICT).
9. Composite `pi_medical_billing_summaries(provider_id, matter_id)` → `pi_medical_providers(id, matter_id)` (RESTRICT).
10. `pi_medical_billing_summaries.billing_ledger_document_id` → `documents.id` (RESTRICT).
11. `pi_medical_payment_records.billing_summary_id` → `pi_medical_billing_summaries.id` (RESTRICT).
12. `pi_medical_payment_records.eob_document_id` → `documents.id` (RESTRICT).
13. `pi_medical_payment_records.created_by_user_id` → `users.id` (RESTRICT).
14. `pi_medical_payment_records.reversal_of_record_id` → `pi_medical_payment_records.id` (RESTRICT).
15. `pi_vendor_assignments.matter_id` → `matters.id` (RESTRICT).
16. `pi_vendor_assignments.vendor_id` → `pi_vendors.id` (RESTRICT).
17. `pi_vendor_assignments.assigned_staff_id` → `users.id` (RESTRICT).
18. `pi_vendor_assignments.expense_id` → `expenses.id` (SET NULL).
19. `pi_vendor_assignments.report_document_id` → `documents.id` (RESTRICT).
20. `pi_demand_packages.matter_id` → `matters.id` (RESTRICT).
21. `pi_demand_packages.draft_document_id` → `documents.id` (RESTRICT).
22. `pi_demand_packages.approved_by_attorney_id` → `users.id` (RESTRICT).
23. `pi_liens.matter_id` → `matters.id` (RESTRICT).
24. `pi_liens.provider_id` → `pi_medical_providers.id` (SET NULL).
25. `pi_liens.final_payoff_letter_document_id` → `documents.id` (RESTRICT).
26. `pi_lien_negotiations.lien_id` → `pi_liens.id` (RESTRICT).
27. `pi_lien_negotiations.conducted_by_user_id` → `users.id` (RESTRICT).
28. `pi_settlement_disbursements.matter_id` → `matters.id` (RESTRICT).
29. `pi_settlement_disbursement_versions.settlement_disbursement_id` → `pi_settlement_disbursements.id` (RESTRICT).
30. `pi_settlement_disbursement_versions.signed_closing_statement_doc_id` → `documents.id` (RESTRICT).
31. `pi_settlement_disbursement_versions.approved_by_attorney_id` → `users.id` (RESTRICT).
32. `pi_settlement_disbursement_versions.created_by_user_id` → `users.id` (RESTRICT).
33. `pi_settlement_executions.settlement_version_id` → `pi_settlement_disbursement_versions.id` (RESTRICT).
34. `pi_settlement_executions.trust_sub_ledger_id` → `trust_sub_ledgers.id` (RESTRICT).
35. `pi_settlement_executions.executed_by_user_id` → `users.id` (RESTRICT).
36. Composite `pi_settlement_execution_lines(settlement_execution_id, trust_sub_ledger_id)` → `pi_settlement_executions(id, trust_sub_ledger_id)` (RESTRICT).
37. Composite `pi_settlement_execution_lines(trust_transaction_id, trust_sub_ledger_id)` → `trust_transactions(id, trust_sub_ledger_id)` (RESTRICT).
38. `pi_settlement_execution_lines.lien_id` → `pi_liens.id` (RESTRICT).
39. `pi_damages_records.matter_id` → `matters.id` (RESTRICT).
40. `pi_diagnostic_studies.matter_id` → `matters.id` (RESTRICT).
41. `pi_diagnostic_studies.imaging_report_document_id` → `documents.id` (RESTRICT).
42. `pi_wage_loss_records.matter_id` → `matters.id` (RESTRICT).
43. `pi_wage_loss_records.verification_document_id` → `documents.id` (RESTRICT).
44. `pleadings_records.litigation_case_id` → `litigation_cases.id` (CASCADE).
45. `trial_notebook_items.litigation_case_id` → `litigation_cases.id` (CASCADE).
46. `uscis_receipts.immigration_case_id` → `immigration_cases.id` (CASCADE).
47. `probate_cases.matter_id` → `matters.id` (CASCADE).
48. `probate_beneficiaries.probate_case_id` → `probate_cases.id` (CASCADE).
49. `probate_assets.probate_case_id` → `probate_cases.id` (CASCADE).
50. `operating_bank_reconciliations.account_number` → `chart_of_accounts.account_number` (RESTRICT).
51. `operating_bank_reconciliations.prepared_by_user_id` → `users.id` (RESTRICT).
52. `accounting_periods.closed_by_user_id` → `users.id` (SET NULL).

#### Five column differences

1. `documents.client_visible`: current schema target is `BOOLEAN NOT NULL DEFAULT false` (imported DB has default true).
2. `firm_settings.updated_at`: remove the database default.
3. `operating_bank_reconciliations.updated_at`: remove the database default.
4. `related_parties.updated_at`: remove the database default.
5. `user_notification_preferences.updated_at`: remove the database default.

#### Index differences

The database-to-schema diff proposes dropping these four DB indexes:

- `operating_bank_reconciliations_prepared_by_user_id_fkey`
- `pi_demand_packages_approved_by_attorney_id_fkey`
- `pi_demand_packages_draft_document_id_fkey`
- `pi_diagnostic_studies_imaging_report_document_id_fkey`

It also proposes redefining the `calendar_events` unique index: create `calendar_events_external_provider_external_event_id_key` over `(external_provider, external_event_id)` and drop `uq_calendar_external_event`.

### Proposed schema corrections — approval required, not performed

1. **Do not apply the generated diff or migration yet.** First compare the dump's intended baseline and the current Prisma history with the senior developer. The 52 constraints span financial/trust, settlement, medical, litigation, probate, and immigration relations; adding them without orphan preflight may fail or change deletion behavior.
2. Run read-only orphan checks for all 52 proposed FK relationships and inspect the four index definitions/uniqueness. Confirm whether this dump intentionally omits constraints or whether it is an older/incomplete export.
3. Decide whether to (a) obtain a current compatible dump, or (b) approve a narrowly scoped local-only reconciliation. If reconciliation is approved, stage/backup the isolated DB first and apply only a reviewed script to `legalpro_dev3_test`; never use `migrate reset` or destructive broad sync.
4. For the pending migration, if separately approved, apply only `20261228070000_attorney_approval_and_documents_hidden_by_default` to this local DB after role/permission schema checks. This migration is not reflected currently.

## Phase 2 — Startup, integrations, and environment isolation

### Startup behavior traced

- `backend/src/server.ts` imports `app`, then on bootstrap connects to the DB and calls `AutoDraftService.initSubscriptions()`, `IntegrationsService.loadSavedConfigurations()`, `BackupService.initResticDaemon()`, `IntegrationSchedulerService.start()`, `EscalationScheduler.start()`, `DeadlineAlertScheduler.start()`, `CatalogDateTriggers.start()`, `TextAttachments.start()`, and an unconditional hourly PI workflow sweep.
- `backend/src/app.ts` mounts routes and defines `/api/v1/health`. Health checks perform DB connectivity checks. It does not itself start the server.ts scheduler set.
- Module-level intervals also exist: `config/database.ts` pings the DB every 20 seconds (read-only keepalive), and `modules/auth/token.service.ts` invokes expired-token cleanup every 15 minutes (DB mutation).

### Scheduler and provider gates found

| Component | Current behavior / gate |
|---|---|
| Auto-draft event subscriptions | In-memory event listener initialization; no recurring interval itself. |
| Restic backup daemon | Started unconditionally by server.ts; interval checks for scheduled backup, writes local backup artifacts. No env disable gate found. |
| Integration auto-sync | `INTEGRATION_AUTO_SYNC=false` disables `IntegrationSchedulerService.start()`. Otherwise it can call M365/SharePoint/Timing-related providers. |
| Workflow escalation scheduler | `WORKFLOW_ESCALATIONS=false` disables its interval. |
| Deadline alerts | Starts only when email/SMS gateway is configured; blank SMTP/M365/Twilio configuration should keep it dormant. |
| Document date triggers | Requires non-empty `DOCUMENT_DATE_TRIGGERS`; blank disables. |
| Text attachment retry | Timer is created, but actual Twilio retry is gated by both Twilio account SID and auth token. |
| PI workflow sweep | Unconditional hourly DB workflow/reminder processing in server.ts; no opt-out found. |
| Token cleanup | Import-time 15-minute interval in TokenService; no env opt-out found. |
| DB keepalive | Import-time 20-second `SELECT 1`; read-only. |
| External calls | Provider methods are request-triggered or scheduler-triggered; relevant configuration includes SMTP/M365, SharePoint, Timing, Twilio, Dropbox, DocuSign, LawPay, Judicialink, Cosmolex, Utah e-filing, S3/Redis. Saved integration configuration is read from storage; `backend/storage/dev3-test` did not exist at inspection time. No provider call was made. |

### How `.env.dev3-test` is loaded

- `backend/.env.dev3-test` exists and points to `127.0.0.1:3306/legalpro_dev3_test`, uses a separate storage root, and has several provider values blank and scheduler opt-outs set.
- It is **not automatically loaded**. `backend/src/config/env.ts` calls plain `dotenv.config()`, which loads default `.env` from the current working directory. Normal `npm run dev` from `backend` will therefore load `backend/.env`, not `.env.dev3-test`.
- The test profile also does not enumerate every provider environment key used by integration modules (e.g. provider keys for DocuSign, LawPay, Dropbox, Judicialink, Cosmolex, and Utah e-filing). A normal backend-cwd launch could load omitted values from original `.env` or inherited environment; do not start it that way.

### Safest proposed temporary startup method (not executed)

1. First resolve/approve schema drift and pending migration disposition. Do not start against an unreviewed mismatch.
2. Use a one-shot PowerShell launcher that explicitly parses `.env.dev3-test` into the child process environment, clears inherited DB/provider variables, sets `DATABASE_URL` to the literal local URL, and verifies host `127.0.0.1` plus DB `legalpro_dev3_test` before launching.
3. Launch from an empty temporary working directory (so the app's default `dotenv.config()` cannot load `backend/.env`) and import `app.ts` directly rather than `server.ts`, thereby bypassing the server.ts-only backup/integration/PI startup block. Keep `STORAGE_ROOT` absolute and local.
4. Because `app.ts` imports TokenService (module-level cleanup timer), add a reviewed **temporary external test-only preloader/harness** that suppresses recurring timers before `app.ts` imports, or otherwise provide an approved mechanism to prevent that 15-minute mutation. Do not alter source code. If that cannot be verified, keep backend stopped.
5. Set every provider credential/key to blank in the child environment (including inherited variables) and keep the isolated test storage directory empty. Only then start the HTTP app and test `/api/v1/health`; do not invoke integrations, scheduler, or unrelated write routes.
6. Start Vite only after backend startup is safe. The expected local URLs would be backend `http://localhost:5000` (health `/api/v1/health`) and frontend `http://localhost:5173`; neither is currently running.

## Current status and approval gate

- Imported DB remains unchanged by this task; only read-only comparisons/queries were run.
- No migrations/schema changes, app startup, health requests, login attempts, tests, source edits, or deployments occurred.
- **Safest next action:** senior developer reviews the exact 52-FK/column/index diff and confirms whether the dump should be reconciled or replaced, then separately approves (or declines) the single pending migration and a temporary test-only startup harness. I stop here and await that approval.

## Approved local startup-only follow-up (2026-12-29)

The requester approved **safe local startup only**, with no schema change, Railway access, or deployment. The previous blockers were respected; the following checks used the existing isolated DB and no DB writes.

### Safe runtime setup

- Explicitly loaded values from `backend/.env.dev3-test` into the child process and set/verified `DATABASE_URL=mysql://root:@127.0.0.1:3306/legalpro_dev3_test`. Launched from the system temp working directory so `dotenv.config()` could not load `backend/.env`.
- Cleared provider credential environment variables (SMTP/M365/SharePoint/Timing/Twilio/Dropbox/DocuSign/LawPay/Judicialink/Cosmolex/Utah e-filing/S3/Redis) for the process. No provider request was made.
- Started `app.ts` directly, not `server.ts`, on loopback; a temporary in-process timer shim suppressed recurring intervals before module imports. This bypassed server.ts's backup, integration, scheduler, and PI-workflow startup. No application source was changed.
- Frontend is Vite on loopback and uses existing `http://localhost:5000/api/v1` API base. No deploy/push.

### Runtime and document checks

| Check | Result |
|---|---|
| Frontend root | `GET http://127.0.0.1:5173/` → 200; Playwright rendered the login/landing UI; 0 console errors (1 warning). |
| Backend health | `GET http://127.0.0.1:5000/api/v1/health` → 200 healthy; direct MySQL and Prisma connected; reported target `legalpro_dev3_test`, MariaDB `10.11.20-MariaDB`, `NODE_ENV=test`. |
| Login UI | Playwright opened `/login`; fields and submit control rendered. |
| Login endpoint validation | A valid JSON request with deliberately invalid synthetic email/empty password returned 422 `VALIDATION_FAILED`. No successful credential login was performed because no authorized synthetic account/password was supplied; no existing imported account was impersonated or guessed. |
| Protected Document API | Unauthenticated `GET /api/v1/documents` and `/api/v1/documents/storage/stats` each returned 401, as expected. Direct navigation to `/documents` redirected to `/login`. |
| Document service list (read-only) | Direct `DocumentService.getDocuments` read against local DB returned 8 documents / total 8, page 1, and 8 linked version rows. This verifies the DB-backed service list; the authenticated HTTP list route was not tested without credentials. |
| Binary integrity/download | Read-only integrity check found all 8 of 8 version binaries missing from isolated storage and unverified. Download attempt returned `DOCUMENT_FILE_MISSING`. The SQL dump included metadata but no repository binary files; no file was fabricated or written. |
| Schema changes | None. No migrations or Prisma-generated diff were applied. |

### Current readiness and blockers

- **Running URLs:** frontend `http://127.0.0.1:5173/`; backend `http://127.0.0.1:5000/`; health `http://127.0.0.1:5000/api/v1/health`.
- **DB target:** local `legalpro_dev3_test` only; health confirms direct and Prisma connections.
- **Login:** UI and request validation verified; successful authentication remains unverified pending a known synthetic test account/password or explicit approval to provision one locally.
- **Document Repository:** read-only list/versions service calls work. Authenticated route, previews, binary download, and checksum verification are blocked by missing auth credentials and absent document files. This is a data/storage blocker, not evidence of a route/schema failure.
- **Document-specific schema note:** imported `documents.client_visible` default is true while current Prisma/pending migration target is false. The migration's six possible attorney/super-admin permission assignments are absent. No schema change was applied.
- **Safety:** no test DB rows were inserted or updated, no provider API/email was called, and no server.ts scheduler ran. The backend timer shim and sanitized environment are local process-only.

Apps were left running in the local test sessions for the requester; stop them with Ctrl+C in their respective sessions when finished.
