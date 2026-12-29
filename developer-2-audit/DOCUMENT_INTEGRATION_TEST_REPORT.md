# Document Integration Test Report (Client & Matter Documents)

**Files:** `frontend/src/features/documents/pages/DocumentsList.jsx`, `frontend/src/features/matters/pages/MatterDetails.jsx`, `backend/src/modules/documents/document.service.ts`, `drafts/draft.service.ts`, `drafts/draft.data-resolver.ts`  
**Models:** `Document` (`17` rows), `DocumentVersion`, `DocumentDraft` (`99` rows), `DocumentTemplate` (`305` rows).

| Test Area | Result | Evidence & Findings |
|---|---|---|
| Client/Matter Document Linkage | **PASS** | `0` orphan documents in Railway DB (`documents.matter_id -> matters.id`). |
| Approval Workflow & Version History | **PASS** | `cat096-approval-mocked.test.ts`: **19 passed, 0 failed** (atomic Document+Version creation, role enforcement, audit log, rollback on failure). |
| Pre-Approval Date Conflict Guard | **PASS** | `wording-consistency.test.ts`: **33 passed, 0 failed**; `26-PI-0105` / `DFT-26-0097` / `DOC-26-0007` fixed (`December 15, 2026`). |
| 300-Template E2E Generation | **PASS (Test DB)** | `document-templates-300-isolated.test.ts` on `legal_test`: **5 passed, 0 failed** (`300` DOCX + `300` PDF, `286` wording-blocked). |
| Custom Template `ST-101` (`DemoSumitTemplate`) | **FAIL** | `ST-101` in live DB has no uploaded `.docx` in storage (`0 mapped fields`), causing `Live Merge` binary-not-found error. |
| Firm-Approved Wording Coverage | **PARTIALLY WORKING** | `177` template versions on Railway DB are `Under Review`; remaining catalog templates still await proposed/approved wording. |
