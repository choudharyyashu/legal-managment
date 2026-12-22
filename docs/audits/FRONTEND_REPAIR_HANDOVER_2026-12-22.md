# Frontend Repair & Handover Report (Paused Pending Backend Contracts)

**Date:** 2026-12-22  
**Scope:** `frontend/src/**` (`53` modified files + `1` new file `frontend/src/services/portalService.js` = `54` frontend files)  
**Boundary Respected:** Zero modifications to `backend/**`, Prisma schema, or migrations.

---

## 1. Build & Verification Status

- **`npm run build` (`vite build`):** Passed with **exit code `0`** (`2383` modules transformed in `9.85s`).
- **Relative Import Audit:** Passed (`0` missing relative imports across all `54` files).
- **Live Browser QA (`http://localhost:3000`):** **NOT VERIFIED / BLOCKED** (`chrome_devtools` could not connect because Chrome remote debugging `DevToolsActivePort` is inactive). No feature may be declared runtime-verified until interactive browser testing and DB reload checks pass against an isolated test DB.

---

## 2. Completed Frontend Repairs (Code-Level)

- **Navigation & Permissions:** All 9 practice areas wired in `Sidebar.jsx`; `billing:view` honored in `TimeContext.jsx`; required `password` + `lastLoginAt` fixed in `UserManagement.jsx`; `StageProgressBar.jsx` wired to `getMatterChecklistProgress` & `toggleMatterChecklist`.
- **Specialty Practice Areas (`Probate`, `Family Law`, `Criminal`, `Appeals`, `Evictions`, `Civil Litigation`, `Bankruptcy`, `Immigration`):** Replaced broken field names, async `activeCase === null` crashes, and hardcoded placeholder metrics; wired existing CRUD endpoints (`probateService`, `specialtyService`, `litigationService`, `bankruptcyService`, `immigrationService`) and documented unsupported sections cleanly.
- **PI & Settlement Calculator:** Mapped nested `recordRequests[0]?.id` in `MedicalTreatment.jsx`, blocked duplicate `POST` on edit without `PATCH` endpoints, fixed broken `/personal-injury/settlements` link in `LienRegister.jsx`, added Quick Add / Exclude Lien in `SettlementCalculator.jsx`, and added `hasUnsavedChanges` guard in `ClosingStatementModal.jsx`.
- **Intake & Document Automation:** Fixed `opposingParties` 1-char sync bug in `IntakeList.jsx`, optional `matterId` in `LinkExistingConversionModal.jsx`, read-only reviewer in `ConflictSearchModal.jsx`, invalid `'Intake'` status & auto 4-yr SOL prefill in `MatterForm.jsx`, `createFollowUpTask` payload + `sourceRecordNavigationUrl` in `DraftReviewModal.jsx`, `allowIncomplete: false` default in `GenerateDraftModal.jsx`, and removed fake client-side PDF fallback in `documentService.js`.
- **Billing, Trust Reconciliation, Client Portal & Reports/Calendar:** Fixed `lastAuditDate`, dynamic periods/branding, GL pagination, invoice detail fetch on print (`InvoicesList.jsx`), real `recordPayment` calls in `PaymentAllocationModal.jsx`, extracted `portalService.js` with full session state clear on 401/logout/switch, real navigation on `MatterReports.jsx`, `billingRate` on `StaffReports.jsx`, and current-date + error surfacing in `CalendarPage.jsx`.

---

## 3. Open Items & Remaining Review Findings (Deferred Until Unpaused)

1. `WorkflowManager.jsx` Tabs 2–5 (`branches`, `parallel`, `escalations`) still show `'success'`/`'info'` toasts for local React-state buttons.
2. `PleadingsService.jsx` `handleDefensiveIntakeSubmit` still displays a local `'success'` toast.
3. `BankReconciliationModal.jsx` Finalize button should also require `hasOpening` (`!hasOpening || !hasEnding`) to match `finalizeOperatingSchema`.
4. Consolidated end-to-end verification of `PaymentAllocationModal`, `BankReconciliationModal`, PI `PATCH` operations, and specialty extensions after Claude supplies updated backend API contracts.

---

## 4. Backend Contracts Awaited From Claude

1. `Matter.isLitigationContested` persistence (`PATCH /api/v1/matters/:id`, `GET /api/v1/matters`).
2. WorkflowManager Tabs 2–5 endpoints (branches, parallel steps, escalations, version snapshots).
3. Probate Creditor Claims CRUD, fiduciary ledger, distribution voucher generation, and Beneficiary/Asset `PATCH`/`DELETE`.
4. Family Law Property & Debt division CRUD and petitioner/respondent income columns.
5. Criminal plea bargain & Rule 16 discovery log persistence.
6. Civil Litigation Proof Matrix, Litigation Holds, Party Service Roster, Subpoenas, Depositions, Bates jobs, and Judgments.
7. PI `PATCH` endpoints (`providers`, `insurance`, `demands`, `damages`) and provider medical bill columns.
8. Bankruptcy Schedules I/J, § 521 verification state, Chapter 13 plan storage, F.R.B.P. 1009 amended DOCX/PDF generation, and `ImmigrationParty` extended fields.
9. Atomic multi-invoice payment allocation (`POST /api/v1/billing/payments/allocate`).
