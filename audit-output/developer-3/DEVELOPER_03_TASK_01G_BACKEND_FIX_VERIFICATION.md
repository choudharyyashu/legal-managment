# DEVELOPER 3 — TASK 01G: Document Repository Backend Fix Verification

**Date:** 2026-12-29  
**Environment:** local XAMPP MariaDB `legalpro_dev3_test`; backend `127.0.0.1:5000`; isolated local storage  
**Scope:** only Document Repository upload/backend paths and directly related tests. No Railway access, migrations/schema edits, frontend changes, template edits, deployment, or external OCR-model downloads.

## Summary

| Defect / regression | Result | Evidence |
|---|---|---|
| Client ID does not belong to selected matter | **FIXED / PASS** | Synthetic upload returned 400 `CLIENT_MATTER_MISMATCH`; DB query confirmed zero mismatched document rows. Rejected before storage/DB write. |
| Unsupported/invalid file types | **FIXED / PASS** | Multipart and base64 `.exe` requests returned 415; signature/content and MIME mismatch unit checks rejected invalid files. Valid synthetic PDF/DOCX accepted. |
| Oversized upload response | **FIXED / PASS** | 25 MiB + 1 byte multipart and base64 requests both returned 413 `FILE_TOO_LARGE`. |
| File/DB consistency on transaction failure | **FIXED / PASS (failure injection)** | Simulated transaction failure after file write for both initial upload and version upload. Each newly written synthetic file was removed; initial failed upload left no document row. |
| Required regression suite | **PASS**, except image OCR limitation noted below | Valid PDF/DOCX, OCR/search, download/SHA-256, version history, unauthenticated and ethical-wall permissions all tested locally. |

## Changes made

| File | Change |
|---|---|
| `backend/src/modules/documents/document-upload.validation.ts` *(new)* | Central 25 MiB cap, strict base64 decoding, supported extension/MIME policy, and content/signature validation for PDF, DOC, DOCX, TXT, PNG, JPEG and TIFF. |
| `backend/src/modules/documents/document.service.ts` | Enforced matter/client relationship before write; validated bytes for multipart/base64 paths; made initial document/version/audit persistence transactional; version writes transactional; compensating file cleanup on failed DB transaction; uses actual byte length. |
| `backend/src/modules/documents/document.routes.ts` | Maps Multer size-limit errors to HTTP 413 and other invalid multipart errors to HTTP 400. |
| `backend/src/modules/documents/document.validation.ts` | Tightened base64/version input constraints and requires base64 content when no multipart file is supplied. |
| `backend/src/modules/documents/storage/storage.service.ts` | Added constrained, idempotent deletion for app-generated relative storage keys used by compensation. |
| `backend/src/app.ts` | Added a route-specific JSON body envelope for document base64 uploads and maps parser size violations to HTTP 413; other routes retain their existing 10 MiB parser. |
| `backend/src/tests/document-upload-validation.test.ts` *(new)* | Unit coverage for supported signatures, DOCX structure, invalid extension/MIME/content, base64 and the configured size limit. |
| `backend/src/tests/document-upload-local-regression.test.ts` *(new)* | Local-only end-to-end regression with fresh synthetic identities, clients, matter and documents; also includes transaction-failure injection. |

## Retesting evidence

The local test script verified the database target was exactly `legalpro_dev3_test` on `127.0.0.1`; no production target was used. It created only synthetic records and used no external provider calls.

| Test | Result | Actual evidence |
|---|---|---|
| Synthetic Super Admin account and login | **PASS** | Existing `UserService.createUser` path (secure password hash) and local `/api/v1/auth/login` returned 200. Credentials omitted. |
| Valid PDF base64 upload | **PASS** | `POST /api/v1/documents/upload` returned 201; PDF OCR extraction included a unique body-only marker and the extracted text was stored for search. |
| Valid DOCX multipart upload | **PASS** | Multipart request returned 201 and the synthetic document relation was verified in the local DB. |
| Mismatched client/matter upload | **PASS** | Returned 400 and `CLIENT_MATTER_MISMATCH`; `Document` count for the mismatched pair remained zero. |
| Unsupported multipart and base64 type | **PASS** | `.exe` / `application/x-msdownload` rejected with HTTP 415 on both request paths. |
| Invalid MIME/signature and malformed DOCX | **PASS** | Unit test rejects mismatched MIME, non-PDF bytes under `.pdf`, and malformed DOCX package. |
| Oversize multipart and base64 | **PASS** | 25 MiB + 1 byte rejected with HTTP 413 on both paths, not 500; no upload was persisted. |
| OCR and search | **PASS** | PDF extraction contained a unique body-only marker; after a DOCX revision containing the same marker, OCR search returned the synthetic document and persisted OCR text was confirmed. |
| Download and SHA-256 | **PASS** | Download returned 200; hash of downloaded bytes matched `X-SHA256-Checksum`; `StorageService.verifyIntegrity` returned verified. |
| Version history | **PASS** | A synthetic revision upload returned 201; history contained 2 versions and retained the prior version. |
| Permissions | **PASS** | Unauthenticated download returned 401. A synthetic paralegal excluded by the test matter’s synthetic ethical wall received 403; Super Admin download returned 200. |
| Initial-upload DB failure compensation | **PASS** | Injected transaction failure after file write; synthetic file was removed and no matching document row was left. |
| Version-upload DB failure compensation | **PASS** | Injected transaction failure after version file write; newly written synthetic file was removed. Existing version data remained untouched. |
| TypeScript compile check | **PASS** | `npx tsc --noEmit` completed without errors. |

## Remaining blockers / scope notes

1. **Image OCR remains unverified.** Local English Tesseract traineddata was absent. No OCR model was downloaded and no external model request was attempted. Image signatures/allowlist are covered by the in-memory validator test only; this is not a claim that image OCR passed.
2. The prior imported-database schema drift and eight missing imported binaries are unchanged and outside this task. No attempt was made to restore or overwrite those files.
3. The isolated test run leaves its synthetic users, clients, matter, and successful test documents in `legalpro_dev3_test` / isolated storage. Imported records were not selected for modification or cleanup.

## Final status

The four assigned defects are fixed and the listed local regressions pass. No fix was applied outside the Document Repository backend and directly related tests. Image OCR is the only explicitly blocked mandatory area because the approved local OCR model is unavailable.
