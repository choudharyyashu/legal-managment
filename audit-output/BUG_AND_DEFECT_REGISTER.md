# Bug and defect register

| ID | Severity | Area | Finding | Evidence / reproduction | Status |
|---|---|---|---|---|---|
| DEP-001 | High | Deployment provenance | Live backend SHA differs from local checkout SHA; deployed assets also use different hashes. Exact code match cannot be certified. | Read-only live health SHA `d4680b1…`; local `git rev-parse HEAD` `ce1cd2a…`. | Confirmed mismatch; direction/impact not established |
| SEC-001 | High | Production configuration | Live endpoint reports `NODE_ENV=development` and publicly exposes database/runtime diagnostics. | GET live `/api/v1/health`, 2026-12-29. | Confirmed configuration/exposure; deployment owner should validate intent |
| FIN-001 | High | Trust disbursement | `pending_balance` is omitted from locked SQL select, then code may fall back to pre-lock value. Potential stale available-funds calculation during concurrent deposit clearance. | `backend/src/modules/trust/trust.service.ts:402-429`. | Potential defect; requires isolated concurrent DB reproduction |
| SEC-002 | High | Token storage | Staff access JWT stored in localStorage. | `frontend/src/services/apiClient.js:18-38`. | Confirmed design risk |
| DOC-001 | High | Legal document content | No fresh approval evidence; existing report says 286 need attorney wording and 0 approved. Catalog acceptance is marked not executed. | `docs/audits/DOCUMENT_TEMPLATES_REPORT_2026-12-23.md`; catalog acceptance status. | Acceptance/content gap, not legal advice |
| INT-001 | High | Communications | Existing iPhone/iMessage capture is explicitly excluded/unsupported. | `backend/src/modules/communications/communication.service.ts:267-270`. | Confirmed missing requested capability |
| BUILD-001 | Medium | Backend build | Prisma generate fails under this Windows workspace with EPERM rename. | `npm run build` in backend. | Reproducible local environment/build blocker |
| LOG-001 | Medium | Logging | Raw request URL logged; query strings may contain sensitive data. | `backend/src/app.ts:145-156`; `backend/src/middleware/errorHandler.ts:61-76`. | Confirmed code behavior |
| TEST-001 | Medium | Test infrastructure | DB suites were not executed against verified isolated DB; mock output is not real DB evidence. | See `END_TO_END_TEST_REPORT.md`. | Blocked by environment/access |
| TEST-002 | Low/Medium | Mock suite | Option 2 bank reconciliation mock fails because a Prisma journal lookup is unstubbed. | `option2-features-mocked.test.ts`, 3/4 checks passed. | Test fixture failure; product bug not established |
| DB-001 | Medium | Migrations | Five proposal SQL files live outside active migration chain. Applied DB state unknown. | `backend/prisma/migrations_proposals`. | Needs migration-owner review and read-only DB check |
