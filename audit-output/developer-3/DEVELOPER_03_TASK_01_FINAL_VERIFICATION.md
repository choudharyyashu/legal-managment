# DEVELOPER 3 — TASK 01: FINAL DOCUMENT REPOSITORY VERIFICATION

**Date:** 2026-12-29  
**Scope:** Clients & Matters → Documents → Repository Documents  
**Final disposition:** **Local document-repository regression verified with remaining non-production blockers listed below. Not a production certification.**

## Executive result

Task 01’s document repository backend fixes, frontend fixes, and final local regression were consolidated. The local app was rechecked only after the fail-closed preflight passed; the health API then reported direct MySQL and Prisma connected to `legalpro_dev3_test`. The local image OCR model was already present, so no model was downloaded. Synthetic Paralegal access, revision history, previous-version downloads, integrity hashes, restore, and image OCR were exercised through the authenticated UI/API.

### Environment guard / isolation

Added `scripts/task01i-local-guard.ps1` as a **test-workflow preflight** (no application runtime source/config was changed). It fails closed unless all of the following hold:

- API base is exactly `http://127.0.0.1:5000/api/v1` (not `localhost`, arbitrary host, or remote URL).
- `.env.dev3-test` is present; both direct and Prisma DB targets are loopback `127.0.0.1:3306/legalpro_dev3_test`, with no Railway reference/production marker.
- background/provider flags are off (`INTEGRATION_AUTO_SYNC=false`, `WORKFLOW_ESCALATIONS=false`, `DEADLINE_ALERTS=false`; date triggers empty); SMTP and cloud, mail, messaging, Redis, public-backend and restore-test settings are unset.

**Guard evidence:** approved local target returned `Guard=PASS`; a deliberate preflight with `http://localhost:5000/api/v1` returned `FAIL-CLOSED` before a request could be made. After guard pass, `GET http://127.0.0.1:5000/api/v1/health` returned HTTP 200 and identified `legalpro_dev3_test`, direct connection `connected`, Prisma connection `connected`, MariaDB 10.11.20. No direct DB command was used for this continuation.

This is a local operator/test-workflow guard, not a new production deployment policy. Every API operation in this Task 01I retest was preceded by a passing guard. The earlier Task 01H endpoint incident remains disclosed below.

## Task 01I results

| Requirement | Result | Evidence |
|---|---|---|
| Fail-closed isolation before API/DB use | **PASS** | Preflight pass on exact loopback + isolated DB config; wrong `localhost` target rejected. Health then confirmed `legalpro_dev3_test`. |
| Synthetic matter assignment for Paralegal | **PASS** | Super Admin used existing matter-staff assignment endpoint to assign the synthetic Paralegal to synthetic matter `M-QA-41787528`. Matter data showed no ethical wall. No imported matter was edited. |
| Positive Paralegal document access / actions | **PASS** | In Playwright, assigned Paralegal saw the matter’s synthetic docs and `Upload Document`, Preview/OCR, rename, version-history and download actions. `Delete Document` was absent; this role does not have `documents:delete`. Synthetic upload succeeded and appeared in the scoped matter repository. |
| Ethical-wall denial | **PASS** | The separate synthetic matter `M-QA-dcbb6d74` is configured with a paralegal exclusion. The picker did not offer it to the Paralegal; direct `GET /documents/DOC-26-0133` returned **403 `ETHICAL_WALL_RESTRICTION`**. |
| Revision upload / old version preservation | **PASS** | New synthetic record `DOC-26-0134`: initial PDF v1.0, synthetic TXT revision v2.0 (HTTP 201), then restore of v1.0 created v3.0. History retained all three entries and revision note; v1/v2 were not overwritten. |
| Download and SHA-256 | **PASS** | Paralegal download of v2 TXT returned 200, 84 bytes; computed SHA-256 matched stored checksum `a2ad08d600d7…`. v1 PDF download returned 200, 1326 bytes; hash matched `998cecf5b28c…`. After restore, verify-integrity returned `allVerified=true` for v1, v2 and v3; restored v3 hash equals original v1. |
| Restore | **PASS** | UI toast confirmed “Restored v1.0 as new active version v3.0”; API history retained old v1/v2 and added v3 with the original v1 bytes/hash. |
| Image OCR | **PASS with recognition caveat** | Local `eng.traineddata` was already present in the configured temp cache (5,199,098 bytes); no download was performed. Synthetic PNG upload returned 201; OCR method was `TESSERACT_OCR`, confidence 94, no warnings, and extracted the 7-word test phrase. OCR rendered `01I` as `011` (one glyph misread); OCR operation passed, exact-character accuracy is not perfect. |
| Screenshot evidence | **PASS** | [`01i_paralegal_repository.png`](../dev3-task01/01i_paralegal_repository.png) shows the authenticated synthetic Paralegal repository after synthetic tests. |

Synthetic records used in this continuation: `DOC-26-0134` (3 versions) and `DOC-26-0135` (synthetic image OCR), on synthetic matter `M-QA-41787528`. The matter assignment was synthetic. No imported record, production account, missing binary, migration, template, or schema was modified.

## Consolidated Task 01 history

| Phase | Consolidated outcome |
|---|---|
| 01 / initial read-only backend + frontend audit | Routes/controllers/services/Prisma/storage were traced. The original UI audit found the reported matter-context, 100-row, OCR-count, loading/error, permission-gating and tablet issues. Upload mutation tests were correctly blocked until isolated local infrastructure existed. The backend audit initially left runtime upload, file/storage consistency and permission behaviors PARTIAL/BLOCKED. |
| 01B / 01C / 01D environment and import | Initial `.env` target was unsafe, so startup was blocked. A new isolated local DB `legalpro_dev3_test` was subsequently created/imported from the authorized dump: **99 tables, 5 triggers**. No migration was run. Read-only schema comparison found **52 missing foreign-key constraints, 5 table/column alterations, 4 index drops, and 1 index redefinition** in the direction needed to align the imported DB to current Prisma. One migration is pending: `20261228070000_attorney_approval_and_documents_hidden_by_default`; its permission grants and `client_visible` default were not reflected. Those differences remain unapplied and require a separately approved schema decision. |
| 01F functional baseline | Isolated synthetic tests initially confirmed client/matter mismatch acceptance, unsupported type acceptance and oversize returning 500; image OCR was then blocked because the local model was absent. These were real failures, not inferred. |
| 01G backend fixes and regression | Fixed the three confirmed upload defects, transactional DB writes plus compensating file cleanup, and consistent 400/413/415 validation. Reported retests passed valid PDF/DOCX, mismatch rejection, invalid type/signature, size limits, OCR/search, download/hash, version history and permission checks; transaction failure injection left no orphan file/record. TypeScript check passed. No migration/schema/template changes. |
| 01H frontend fixes and authenticated retest | Fixed matter scoping while retaining All-Matters Mode, server pagination, stable repository count during OCR search, loading/retry/error handling, 400/413/415 feedback, and permission-based actions. Authenticated Playwright later passed matter scope, page 14 on >100 synthetic rows, OCR/count, delayed loading, mocked 503/retry, uploads/preview/download, category/privilege filters, and 1280×800, 768×1024, 375×812 checks. Tablet sidebar/main overlap did not reproduce; no shared layout was changed. Wide table remains internally horizontally scrollable on narrow screens. The initial 01H report’s “authenticated blocked” section is superseded by its continuation/addenda. |
| 01I final regression | Added preflight guard and tested Paralegal assignment/access + ethical wall denial, 3-version preservation/download/hash/restore, and local-model image OCR. Results are recorded above. |

## Previously confirmed fixes / source files

### Backend fixes from 01G

- `backend/src/modules/documents/document-upload.validation.ts` (new): content/type/signature/size checks.
- `backend/src/modules/documents/document.service.ts`: relationship validation, transaction and compensation handling.
- `backend/src/modules/documents/document.routes.ts`: multipart error mapping.
- `backend/src/modules/documents/document.validation.ts`: base64/version constraints.
- `backend/src/modules/documents/storage/storage.service.ts`: constrained idempotent cleanup.
- `backend/src/app.ts`: upload-specific body size/error handling.
- `backend/src/tests/document-upload-validation.test.ts` and `backend/src/tests/document-upload-local-regression.test.ts` (new).

### Frontend fixes from 01H

- `frontend/src/features/documents/pages/DocumentsList.jsx`
- `frontend/src/services/documentService.js`

### Task 01I guard

- `scripts/task01i-local-guard.ps1` (new local-only preflight; no app source modified in this phase).

## Remaining blockers and qualifications

1. **Imported DB schema drift / pending migration is not resolved.** No migration or schema operation was authorized or applied. Do not treat the imported database as current-schema production-ready until the exact drift/migration is reviewed and separately approved.
2. **Eight imported document binary files were previously reported missing.** They remain untouched and were not recreated, overwritten or repaired in this task.
3. **Preview is extraction-oriented.** The repository’s Preview/OCR view shows extracted text/fields and integrity status, not a full inline visual renderer for every PDF/DOCX/image format. This is a UI capability limitation, not a regression introduced here.
4. **Image OCR exactness:** local Tesseract ran without warnings (94 confidence) but read `01I` as `011` in the synthetic text. Image OCR is operational; exact character recognition needs content-quality-aware review and is not universally guaranteed.
5. **Default frontend build output remains blocked by a locked existing `frontend/dist` file (`EPERM`).** A build to an alternate output directory passed; the existing output was not deleted or overwritten. This is carried forward from 01H.
6. **Scope is Task 01 Document Repository only.** This is not a claim that every other LegalPro module is complete, nor a production deployment/certification. No Task 02 work was started.

## Documented isolation incident (carried forward, not hidden)

During initial Task 01H setup, the pre-existing `frontend/.env` pointed at `http://localhost:5000`. On this host it reached a process whose health response identified the Railway database. Before discovery, two synthetic-account login attempts were rejected and one unauthenticated health request reached that endpoint. No valid session was established; no production business data was queried or changed, and no production data mutation occurred. Testing was stopped against that endpoint. Vite was restarted with a process-only override to `http://127.0.0.1:5000/api/v1`; local health then confirmed `legalpro_dev3_test`. The unrelated listener was not stopped or modified. The Task 01I guard now rejects `localhost` and remote API bases before any test request. The earlier endpoint contact was unintended and is disclosed as a safety incident.

## Evidence index

- Earlier phase reports: `DEVELOPER_03_TASK_01_BACKEND_AUDIT.md`, `DEVELOPER_03_TASK_01_FRONTEND_AUDIT.md`, `DEVELOPER_03_TASK_01B_SAFE_LOCAL_TESTING_REPORT.md`, `DEVELOPER_03_TASK_01C_IMPORT_VERIFICATION.md`, `DEVELOPER_03_TASK_01D_BLOCKER_RESOLUTION.md`, `DEVELOPER_03_TASK_01F_FUNCTIONAL_TEST_REPORT.md`, `DEVELOPER_03_TASK_01G_BACKEND_FIX_VERIFICATION.md`, `DEVELOPER_03_TASK_01H_FRONTEND_FIX_VERIFICATION.md` (all in this directory).
- Post-fix viewport screenshots: [`01h_after_desktop_1280x800.png`](../dev3-task01/01h_after_desktop_1280x800.png), [`01h_after_tablet_768x1024.png`](../dev3-task01/01h_after_tablet_768x1024.png), [`01h_after_mobile_375x812.png`](../dev3-task01/01h_after_mobile_375x812.png), plus [`01i_paralegal_repository.png`](../dev3-task01/01i_paralegal_repository.png).

**No push, deploy, migration, production-resource change, shared-layout change, unrelated-module change, template change, or Task 02 activity was performed.**

