# DEVELOPER 3 — TASK 01F: Local Document Repository Functional Test Report

**Date:** 2026-12-29  
**Environment:** local XAMPP MariaDB `legalpro_dev3_test`; backend `127.0.0.1:5000`; frontend `127.0.0.1:5173`  
**Scope:** synthetic local test data only. No migrations/schema/source changes; no Railway or external provider access.

## Summary

| Area | Result |
|---|---|
| Safe local login | **PASS** |
| Synthetic client and matter creation | **PASS** |
| PDF/DOCX upload, OCR, relationship, search, download, SHA-256 and version history | **PASS** |
| Unsupported file-type rejection | **FAIL** — executable-like synthetic file accepted with HTTP 201 |
| Oversize upload behavior | **FAIL** — body was rejected, but returned HTTP 500 rather than a client error (e.g. 413) |
| Mismatched client/matter prevention | **FAIL** — unrelated client/matter pair was accepted and persisted |
| Image upload/OCR | **BLOCKED** — local Tesseract English traineddata was not present; testing would require a model download/external network call, which was not allowed |
| Overall | **PARTIAL** — substantial PDF/DOCX paths passed, but three confirmed validation/integrity defects and image OCR remains unverified |

## Safety and execution method

- Backend process used the explicit values from `backend/.env.dev3-test`, with `DATABASE_URL` verified as `127.0.0.1:3306/legalpro_dev3_test`. It was launched from a temporary working directory to avoid loading the original `backend/.env`.
- The backend imported `app.ts` directly rather than `server.ts`; recurring intervals were suppressed in the test process. Integration credentials were blanked in the child process. The tests made no provider/email calls.
- Three synthetic Super Admin accounts were created through existing `UserService.createUser`, which uses the existing `PasswordService.hash` password hashing. Random high-entropy test passwords were used and are intentionally not included here. Local login succeeded for the test account used by the API flow.
- Four synthetic clients and two synthetic matters were created for these tests. They are local synthetic records only. A mismatched metadata probe document was deleted after its relation was observed; imported records were not modified.
- Tests used authenticated local HTTP requests after login, and a read-only Prisma lookup to verify stored IDs. The process/session was local only.

## Feature results and evidence

| Feature | Status | Actual evidence |
|---|---|---|
| Backend health / database target | PASS | `GET /api/v1/health` returned 200 `healthy`; both direct MySQL and Prisma reported connected to `legalpro_dev3_test` (MariaDB 10.11.20). |
| Frontend startup | PASS | `GET http://127.0.0.1:5173/` returned 200; Playwright rendered the landing/login UI. `/login` rendered its email/password form. `/documents` redirected to `/login` without an authenticated session. Browser had 0 console errors (1 warning). |
| Synthetic Super Admin creation | PASS | Existing `UserService.createUser` path returned a Super Admin account; `PasswordService.hash` was called by that flow. No existing imported user was updated. |
| Successful login | PASS | `POST /api/v1/auth/login` with the newly created synthetic account returned HTTP 200 and an access token; no MFA challenge was required. Credentials are omitted. |
| Synthetic client and matter creation | PASS | Authenticated `POST /api/v1/clients` created two synthetic clients (HTTP 201); `POST /api/v1/matters` created a matter linked to the test client (HTTP 201). |
| PDF upload and OCR | PASS | `POST /api/v1/documents/upload` returned 201 for a generated one-page synthetic PDF. OCR output contained its unique test marker. Stored client/matter IDs matched the synthetic client and matter. |
| DOCX upload and extraction | PASS | Multipart DOCX upload returned 201; DOCX extraction included its unique synthetic marker. Stored client/matter IDs matched expected records. |
| OCR search | PASS | `GET /api/v1/documents?limit=100&search=<synthetic-PDF-marker>&ocrSearch=true` returned 200 and found the uploaded PDF. |
| Download and SHA-256 | PASS | PDF download returned 200. SHA-256 computed over downloaded bytes matched `X-SHA256-Checksum`. |
| Version history | PASS | PDF had one initial version; uploading a synthetic second PDF revision returned 201; versions endpoint then returned two versions. |
| File/database consistency | PASS (synthetic uploads only) | `GET /:id/verify-integrity` returned `allVerified=true` for both PDF versions. A read-only pass across five synthetic uploaded document records found six version files; all five documents' version files existed and verified. This does not change the prior finding that eight imported document binaries remain absent; those eight were not recreated or overwritten. |
| File-type validation | FAIL | A small synthetic `.exe`/`application/x-msdownload` upload returned HTTP 201 and was stored. No server-side allowlist prevented it. This is a confirmed backend validation bug. |
| File-size validation | FAIL | A 25 MiB + 1 byte synthetic multipart upload was rejected before document creation, but the API returned HTTP 500 with `INTERNAL_SERVER_ERROR` / `File too large` instead of a client-facing 413/400. Size cap exists, error mapping is incorrect. |
| Mismatched client/matter IDs | FAIL — High | `POST /api/v1/documents` with a matter belonging to synthetic client A and existing synthetic client B returned HTTP 201. A read-only DB lookup confirmed the mismatched pair persisted. The synthetic probe document was then deleted (HTTP success); no pre-existing record was touched. |
| Image upload / OCR | BLOCKED | No local `eng.traineddata`/Tesseract language model was found in the runtime cache or inspected local install paths. `OcrService` may fetch the language model on first OCR run. No image was uploaded and no external model/provider request was attempted. |

## Confirmed bugs (no fixes applied)

1. **High — document client/matter cross-link accepted.** The API persists a document with `clientId` that does not equal the selected matter's client. Reproduced with synthetic records; response 201 and DB pair confirmed. Recommended correction: validate `clientId === matter.clientId` before create and add route/service regression tests.
2. **Medium — unsupported file types accepted.** Synthetic executable-like file uploaded successfully (201). Recommended correction: server-side extension/MIME/magic-byte allowlist and consistent validation on multipart/base64 paths.
3. **Medium — oversize upload returns 500.** Multer rejected a 25 MiB + 1 byte request, but global error handling exposed it as `INTERNAL_SERVER_ERROR`. Recommended correction: map Multer `LIMIT_FILE_SIZE` to 413/400 without exposing an internal error.
4. **Blocked — image OCR readiness.** No offline OCR language data found. Recommended correction: provision the approved language model locally in the test environment before enabling image OCR tests; do not allow the application to download it during a restricted test.

## Document-specific schema and imported-file notes

- No migration was applied. Earlier schema audit remains in effect: imported schema has `documents.client_visible` default `true`, while current schema/pending migration target is `false`; the pending migration's permission grants are absent.
- The functional tests did not require a schema change for PDF/DOCX. They demonstrate those code paths work against this imported DB for synthetic rows.
- The SQL dump supplies document metadata but not the original file blobs. The eight imported records whose binaries were missing remain untouched. The verified six version files belong only to synthetic test uploads in isolated local storage.

## Scope limits

- Image file upload and real OCR are not marked pass because doing so could require an external language-model download.
- No existing imported document was downloaded, rewritten, deleted, or repaired.
- No source/config/migration/schema changes, deployment, Railway access, or provider API calls occurred.
- Synthetic Super Admin credentials are not disclosed in this report. Test records remain in the local test database except the temporary mismatched metadata probe, which was cleaned up.
