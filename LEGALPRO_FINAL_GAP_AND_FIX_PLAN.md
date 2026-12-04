# LegalPro — Final Prioritized Gap & Fix Plan (Strict Read-Only Audit)

---

## 1. Prioritized Issue Register

### CRITICAL
1. **GAP-CRIT-01 — Prisma Migration Drift (`AccountingPeriod` & `GeneralLedgerJournal`)**
   - **Module / Files:** `backend/prisma/schema.prisma` (`L648-665`, `L1954-1969`), `backend/prisma/migrations/`
   - **Finding:** `AccountingPeriod` and 3 `GeneralLedgerJournal` columns (`source_type`, `source_id`, `is_locked`) exist in `schema.prisma` and live Railway DB (`82` tables), but have **no migration SQL** in `backend/prisma/migrations/`.
   - **Impact:** Fresh deployments using `prisma migrate deploy` will miss `accounting_periods` and fail on `GeneralLedgerJournal.sourceType` writes.
   - **Recommended Fix:** Generate a reconciled baseline/additive SQL migration matching the missing table/columns without dropping `20261114164600_add_pi_triggers_and_constraints`. (Requires admin approval before running against live DB.)
2. **GAP-CRIT-02 — Missing `INTEGRATIONS_ENCRYPTION_KEY` in `backend/.env`**
   - **Module / Files:** `backend/.env`, `backend/src/config/env.ts` (`L58-62`), `credential-vault.service.ts` (`L26-30`)
   - **Finding:** `INTEGRATIONS_ENCRYPTION_KEY` is absent in local `backend/.env`; production mode fails closed when reading/writing encrypted integration vaults.
   - **Impact:** All integration credential persistence and OAuth token storage fail in production until a `>= 16` char key is provisioned.
   - **Recommended Fix:** Provision `INTEGRATIONS_ENCRYPTION_KEY` (`>= 32` chars) in Railway/production environment variables. (Client/Admin deployment step.)
3. **GAP-CRIT-03 — Missing `prisma.$transaction` on Financial/Conversion Multi-Step Writes**
   - **Module / Files:** `backend/src/modules/personal-injury/pi.service.ts` (`L998-1024`, `L1258-1325`), `backend/src/modules/ledger/ledger.service.ts` (`L282-341`), `backend/src/modules/intakes/intake.service.ts` (`L470-512`, `L555-631`)
   - **Finding:** PI settlement versioning, PI records request status+task creation, GL journal number generation (`createJournal`), and intake-to-client/matter conversion perform sequential writes without `$transaction`.
   - **Impact:** Partial failure or concurrency can produce orphaned tasks, duplicate `journalNumber` collisions, or unconverted intakes paired with created matters.
   - **Recommended Fix:** Wrap each multi-step mutation in `prisma.$transaction(async (tx) => ...)`.
4. **GAP-CRIT-04 — Unpersisted `RolesPermissions.jsx` & Fake `AuthContext.resetPassword`**
   - **Module / Files:** `frontend/src/context/AuthContext.jsx` (`L211-245`), `frontend/src/features/settings/pages/RolesPermissions.jsx`, `UserManagement.jsx`
   - **Finding:** Role permission edits only modify React memory; `AuthContext.resetPassword(userId)` returns a fake success object without calling any API.
   - **Impact:** Admins believe role permissions or user password resets took effect when nothing changed in MySQL.
   - **Recommended Fix:** Add backend `PUT /api/v1/users/roles/:id/permissions` (Super Admin only) or make `RolesPermissions.jsx` read-only; wire `UserManagement` reset button to real `/auth/forgot-password` or `/users/:id/set-password`.

### HIGH
5. **GAP-HIGH-01 — Missing `requirePermission` on 42 Specialty + PI/Comms/Workflow Routes**
   - **Files:** `litigation.routes.ts`, `bankruptcy.routes.ts`, `immigration.routes.ts`, `probate.routes.ts`, `family-law.routes.ts`, `criminal.routes.ts`, `appeals.routes.ts`, `evictions.routes.ts`, `pi.routes.ts` (`L16-51`), `communication.routes.ts` (`L22-38`), `workflow.routes.ts` (`L19-29`, `L64-74`)
   - **Impact:** Any authenticated staff role can access/mutate specialty cases, PI settlements/liens, and communications without role-based permission checks.
   - **Recommended Fix:** Apply `requireAnyPermission` / `requirePermission` (`matters:view`, `matters:edit`, `billing:view`, etc.) on all routes.
6. **GAP-HIGH-02 — Raw `ZodError` HTTP 500 in `pi.controller.ts`**
   - **Files:** `backend/src/modules/personal-injury/pi.controller.ts` (`L36, 64, 81, 109, 137, 186, 231, 260`), `backend/src/middleware/errorHandler.ts`
   - **Impact:** Invalid PI payloads throw uncaught `ZodError` returning HTTP 500 instead of 422 `VALIDATION_FAILED`.
   - **Recommended Fix:** Move Zod schemas to `validateRequest` middleware or handle `ZodError` in `errorHandler.ts`.
7. **GAP-HIGH-03 — Hardcoded / Local-Only Specialty Workspaces & `ComplianceMatrix.jsx`**
   - **Files:** `ComplianceMatrix.jsx`, `AppealsWorkspace.jsx`, `CriminalWorkspace.jsx`, `EvictionsWorkspace.jsx`, `FamilyLawWorkspace.jsx`, `CreditorMatrixGenerator.jsx`, `CourtScheduling.jsx`, `ImmigrationPartiesDirectory.jsx`, `MultilingualQuestionnaires.jsx`, `CaseAssessment.jsx`, `PleadingsService.jsx`
   - **Impact:** Display placeholder/mock records or lose entered data on page refresh despite existing backend routes.
   - **Recommended Fix:** Connect each workspace to its corresponding backend service (`appeals`, `criminal`, `evictions`, `family-law`, `bankruptcy`, `litigation`, `immigration`).
8. **GAP-HIGH-04 — Broken DocuSign Sandbox Route in `SignatureTrackingModal.jsx`**
   - **File:** `frontend/src/features/documents/components/SignatureTrackingModal.jsx:32`
   - **Impact:** Calls `/integrations/sandbox/docusign/envelopes` (404) instead of `/integrations/docusign/sandbox/envelope`.
   - **Recommended Fix:** Update modal endpoint URL to `/integrations/docusign/sandbox/envelope`.
9. **GAP-HIGH-05 — `localStorage`-Only Persistence in `ThreeWayReconciliation.jsx` & `Topbar.jsx`**
   - **Files:** `ThreeWayReconciliation.jsx` (`L120, L260`), `Topbar.jsx` (`L62, L144, L350`)
   - **Recommended Fix:** Persist bank item clearance flags on `ThreeWayReconciliation` backend records and add an in-app notification feed/read endpoint.
10. **GAP-HIGH-06 — `Communication.sourceIdentifier` Lacks DB `@unique`/Index**
    - **File:** `backend/prisma/schema.prisma:1370`
    - **Recommended Fix:** Add additive `UNIQUE` index on `communications(source_identifier)` in a scheduled migration.
11. **GAP-HIGH-07 — Duplicate `Client.email` Rows in Live DB**
    - **File:** `backend/prisma/schema.prisma:148`, `client.service.ts:310`
    - **Finding:** Live DB has 3 duplicate email groups across 8 clients.
    - **Recommended Fix:** Clean up duplicate test client emails with client approval, then enforce uniqueness on `Client.email` (or add a dedicated `portalEmail` unique column).
12. **GAP-HIGH-08 — Local Filesystem Storage (`StorageService`) vs. Ephemeral Containers**
    - **File:** `backend/src/modules/documents/storage/storage.service.ts`
    - **Finding:** `S3_*` vars exist in `.env`, but `StorageService` writes to local `storage/`.
    - **Recommended Fix:** Mount a persistent Railway Volume at `STORAGE_ROOT` or implement an S3 adapter in `StorageService`.

### MEDIUM & LOW
- **MED-01:** Add `validateRequest` Zod schemas to specialty, PI, draft, document, and integration POST routes.
- **MED-02:** Remove silent `console.warn` state mutation fallbacks in `TaskContext.deleteTask`, `TimeContext.approveTimeEntry`/`rejectTimeEntry`, `NotificationService.getPreferences`, and `BrandingService`.
- **MED-03:** Implement real email/envelope dispatch in `DraftService.executeSendDraft` (currently metadata-only) and wire deadline alert scheduler.
- **MED-04:** Fix `TimeService.generateEntryCode` race condition using atomic sequence or retry on `P2002`.
- **LOW-01:** Remove duplicate non-`/api/v1` router mounts in `app.ts` if not needed for legacy compatibility.
- **LOW-02:** Replace hardcoded `'attorney@firm.com'` in `intake.service.ts:713` with `currentUser.email`.
- **LOW-03:** Standardize task priority (`'Urgent'` vs `'Critical'`) and communication direction enums across Zod schemas.

---

## 2. Client / Admin Approval & Credentials Required Before Production
1. **Email Transport (`MailerService`):** Configure `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` (or authorize M365 Outlook OAuth) for password resets, Super Admin invitations, and portal resets.
2. **Vault Encryption Key:** Set `INTEGRATIONS_ENCRYPTION_KEY` (`>= 32` chars) in production `.env`.
3. **Provider Authorizations (Client-Owned):** Outlook/M365, OneDrive/SharePoint, Dropbox, Timing, CosmoLex (`COSMOLEX_API_BASE_URL` + API key), Twilio (`TWILIO_*`), LawPay, DocuSign, and JudiciaLink.
4. **Live DB Cleanup & Migration Approval:** Approve cleanup of 3 duplicate test client emails and migration of `AccountingPeriod` / `GeneralLedgerJournal` / `Communication.sourceIdentifier` constraints.
