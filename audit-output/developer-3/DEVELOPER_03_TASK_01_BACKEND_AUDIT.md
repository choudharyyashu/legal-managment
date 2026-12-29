# DEVELOPER 03 — TASK 01: Document Repository Backend Audit

**Audit date:** 2026-12-29  
**Scope:** Clients & Matters → Documents → Repository Documents (backend)  
**Mode:** Read-only source/schema review. No source, DB, migration, config, or template changes. No production DB connection or write tests were used.

## Executive summary

The repository has implemented authenticated document routes, version records, local file storage, OCR/search, checksum verification, and matter-level access checks. This is **not a complete runtime verification**: no isolated test database or authenticated test fixture was available, so API workflows, current database records, orphan records, and live file checks were not exercised. A concrete client/matter relationship defect and upload validation/consistency gaps were found by tracing source.

**Overall status: PARTIAL — not certified complete or production-verified.**

## Feature-wise findings

| Feature | Status | Evidence / result |
|---|---|---|
| Upload route and supported formats | PARTIAL | `POST /api/v1/documents/upload` and `POST /api/v1/documents/:id/upload` are present (`backend/src/modules/documents/document.routes.ts:67-119`). Controller accepts multipart or base64 (`document.controller.ts:64-108,112-141`). OCR recognizes PDF, DOCX, and common image extensions/MIME (`ocr/ocr.service.ts:190-248`). Upload does not enforce a PDF/DOCX/image allowlist; unknown binary files can still be stored, with OCR warning/fallback. Runtime API upload not executed. |
| Type, size, and input validation | FAIL | Multer memory upload has 25 MiB limit but no `fileFilter` (`document.routes.ts:20-24`), so MIME/type is not checked and client MIME is trusted. Base64 JSON path bypasses Multer byte limit. `uploadVersionSchema` permits an absent content payload and an arbitrary non-empty `fileType`, and does not cap base64 decoded size (`document.validation.ts:68-79`). `uploadVersion` substitutes placeholder bytes if called without content (`document.service.ts:332-356`). No magic-byte validation. |
| Metadata storage | PARTIAL | `Document` persists code, title, category, privilege, OCR and links; `DocumentVersion` persists file name/type/size/key/checksum/uploader/notes (`schema.prisma:743-799`). Upload sets `fileSizeBytes` from client input when provided rather than always using actual stored buffer length (`document.service.ts:376-388`), allowing incorrect metadata. No runtime persistence test. |
| Client/matter relationship | FAIL — High | `createDocument` checks that the matter is accessible and client exists, but never checks `client.id === matter.clientId` (`document.service.ts:228-257`). `createAndUploadDocument` forwards an optional supplied client ID (`:276-308`). Prisma stores independent FKs without a composite relationship ensuring they belong together (`schema.prisma:743-779`). A document can therefore be linked to an unrelated existing client and matter; portal visibility/filtering may omit or mis-associate it. No evidence of exploit or live affected rows; DB was not queried. |
| Download and preview | PARTIAL | Authenticated download routes exist for current and historical versions (`document.routes.ts:120-125,150-159`); service scopes version lookup to document and handles missing file as `DOCUMENT_FILE_MISSING` (`document.service.ts:440-474`); controller returns attachment headers (`document.controller.ts:145-157`). No distinct preview/inline endpoint was found. Runtime download/authorization not tested. |
| OCR, extraction, indexing, and search | PARTIAL | Upload invokes `OcrService.extract`, stores text, and queues pages not read (`document.service.ts:363-425`). OCR supports PDF text/scanned-page OCR, DOCX XML, and common image types (`ocr/ocr.service.ts:190-248`). Search uses DB `contains` over title/code/Bates/version fields and OCR (`document.service.ts:116-151`). OCR dependency behavior, real file quality, indexing completeness, queue retries, and API output were not run end-to-end. |
| Search filters and pagination | PARTIAL | Page/limit are constrained (positive, max 100; default 20); matter/client/category/privilege and text filters exist (`document.validation.ts:80-97`; `document.service.ts:105-160`). Category query is an arbitrary string, not the category enum. Matter ethical-wall filtering occurs after DB `skip/take`, so results can be sparse and page contents/count do not represent a consistently filtered result set (`document.service.ts:153-174`). |
| SHA-256 integrity | PARTIAL | `StorageService.writeFile` calculates SHA-256, and `verifyIntegrity` rereads and hashes content (`storage/storage.service.ts:96-144`). `GET /:id/verify-integrity` exposes checks (`document.routes.ts:140-144`; `document.service.ts:613-648`). No actual stored repository files were hashed in this audit; checksum verification is source-confirmed, not runtime-proven. |
| Version history and preservation | PARTIAL | Version history endpoint and restore-as-new-version behavior exist (`document.routes.ts:120-137`; `document.service.ts:480-520`). Prisma enforces unique `(documentId, versionLabel)` (`schema.prisma:782-799`). Version number is derived from count then insert, not an atomic sequence; concurrent uploads can collide. No isolated concurrency/restore test run. |
| Role-based access / unauthorized access | PARTIAL | Router globally applies `requireAuth` and demo-firm block; specific routes require `documents:view`, `documents:upload`, or `documents:delete`. `:id` parameter checks matter access (`document.routes.ts:36-49,70-180`) and service performs user/matter access checks. This is source evidence only; no authenticated cross-matter adversarial test was executed, so no PASS claim. |
| DB relationships / orphan document records | BLOCKED | Schema FKs and delete behavior are visible (`schema.prisma:743-799`); no live DB reads were performed. Cannot determine orphaned or mismatched rows in current data. |
| File/database consistency | FAIL — High | Upload writes file to disk before OCR and DB version/document updates (`document.service.ts:358-405`); there is no cross-resource transaction or compensating file cleanup. DB failure after disk write can orphan bytes; later DB update failure can leave version/current-version state inconsistent. Deleting a document only deletes DB row (`document.service.ts:748-760`), while storage files are not removed, so disk files can remain. Read-path containment is weaker than write-path: `resolvePath` accepts absolute persisted keys and cwd candidates without containment enforcement (`storage/storage.service.ts:55-90`); current generated keys are server-controlled, so this is a defense-in-depth/tainted-DB risk, not a demonstrated HTTP exploit. |
| API errors | PARTIAL | Controllers consistently forward exceptions to Express `next`; missing document/version/file use explicit AppError paths (`document.controller.ts`; `document.service.ts:440-474`). Multer errors, malformed base64, OCR parser failures, and DB/storage partial failures were not exercised through HTTP. |
| Existing automated tests | BLOCKED (not run) | Candidate tests exist, including `backend/src/tests/client-document-capabilities.test.ts`, `document-content-isolated.test.ts`, and `document-regression-300-isolated.test.ts`. `client-document-capabilities.test.ts` generates 300 DOCX templates on disk, so it is not a read-only audit test. Isolated API harness explicitly requires a local `TEST_DATABASE_URL` whose DB name contains “test” (`backend/src/tests/isolated-harness.ts:1-20`) and test bodies perform writes. No safe isolated test DB was available; these tests were not run. |

## Route → controller → service → schema/storage trace

| API | Route/controller | Service & persistence |
|---|---|---|
| `POST /api/v1/documents/upload` | `document.routes.ts:67-76` → `DocumentController.uploadNewDocument` (`document.controller.ts:64-108`) | `DocumentService.createAndUploadDocument` → `createDocument` + `uploadVersion`; `Document` and `DocumentVersion`; `StorageService.writeFile`; OCR extraction/queue. |
| `POST /api/v1/documents/:id/upload` | `document.routes.ts:105-119` → `DocumentController.uploadVersion` | `DocumentService.uploadVersion`; inserts version and updates document; local file write first. |
| `GET /api/v1/documents/` | `document.routes.ts:88-96` → `getDocuments` | `DocumentService.getDocuments`; Prisma `Document` query + `versions`; ethical-wall filtering after pagination. |
| `GET /api/v1/documents/:id` | `document.routes.ts:98-102` → `getDocumentById` | `DocumentService.getDocumentByIdOrCode`; Prisma document/matter/client/version lookup. |
| `GET /api/v1/documents/:id/download`; `GET /:id/versions/:versionId/download` | `document.routes.ts:120-125,150-159` → `downloadDocument` | `DocumentService.downloadDocument`; `DocumentVersion` scoped to doc; `StorageService.readFile`. |
| `GET /api/v1/documents/:id/versions`; `POST /:id/versions/:versionId/restore` | `document.routes.ts:127-137` | Prisma `DocumentVersion`; restore reads historical bytes and stores a new version. |
| `GET/POST /api/v1/documents/:id/ocr` | `document.routes.ts:140-148` | `getOcrDetails` / `runOcrExtraction`; document `ocrContent`; `OcrService`, optional `OcrQueue`. |
| `GET /api/v1/documents/:id/verify-integrity` | `document.routes.ts:140-144` | `DocumentService.verifyDocumentIntegrity` → `StorageService.verifyIntegrity` on each version. |

## Bugs and recommended corrections (no fixes applied)

1. **High — mismatched client/matter IDs accepted.** At create boundary derive client from matter or reject mismatch; enforce at DB/application boundary where feasible; add isolated tests for mismatched client/matter combinations and portal visibility.
2. **High — upload content type and size bypasses.** Add server-side extension + MIME + magic-byte allowlist, decoded base64 size cap, and require non-empty payload. Apply consistent limits to multipart and JSON/base64 paths. Do not rely on browser-supplied MIME.
3. **High — non-atomic file/DB lifecycle.** Use staged writes and cleanup/compensation around DB failures; define file deletion/retention behavior; audit and reconcile DB pointers vs files in a read-only diagnostic before cleanup. Ensure currentVersion update and version create are transactionally coordinated (while recognizing filesystem is not transactional).
4. **Medium — inaccurate `fileSizeBytes`.** Persist actual byte length from buffer and reject mismatch if caller sends claimed size.
5. **Medium — pagination after ethical-wall filtering.** Apply access scope before pagination/count (or query an equivalent authorized set) so pages and totals remain meaningful and avoid leaking count information.
6. **Medium — concurrent version label collision.** Allocate version sequence atomically/retry unique conflicts and test concurrent uploads.
7. **Medium — read path lacks strict root containment.** Reject absolute/out-of-root storage keys and ensure all fallback candidates remain under configured storage roots.
8. **Low/Medium — preview absent and query category weakly validated.** Decide whether preview is intended; if so implement safe inline/content-disposition handling with MIME policy. Validate category against supported enum.

## Evidence limits and test disposition

- Source/schema review only; no DB rows, credentials, `.env`, or production connection were accessed.
- No upload/download/OCR/search/auth API test was run because no isolated local test DB was available and existing candidate suites write synthetic rows/files.
- No claim is made that current production data has orphan files, broken checksums, mismatched relationships, or unauthorized-access vulnerabilities. Those require controlled, read-only data inspection or isolated adversarial tests.
- No code or configuration was changed. This report is the only deliverable created for this task.

## Attribution

| Agent / Tool | Role | Contribution |
|---|---|---|
| 👑 Codex | Audit lead | Traced routes, controllers, services, Prisma schema, storage and test safety; consolidated findings. |
| 🗄️ Database/data review | Relationship audit | Reviewed FK structure, client/matter mismatch path, and DB/file consistency risks without querying data. |
| 🔍 Integration review | API/storage/OCR audit | Reviewed upload/download, storage, integrity and OCR paths. |
| 🧪 Runtime QA | Test verification | Existing tests were inspected for safety; runtime integration tests were not run because isolated DB prerequisites were unavailable. |
| 📚 Context7 | Documentation | Not needed; this was a read-only source audit, not new library implementation. |
| ⚡ Antigravity | Code implementation | Not used; fixes were explicitly out of scope. |
| 🧠 Kimi | Debugging | Not needed; no runtime failure was reproduced. |
| 🤝 MERN Hub | Coordination | Not used. |
| 🐙 GitHub | Repository management | Not requested; no commit or repository operation performed. |
