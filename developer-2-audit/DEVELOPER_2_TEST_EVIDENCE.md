# Developer 2 — Test Evidence Log

## 1. Automated Test Runs Observed

| Test Suite | Command / Target | Result |
|---|---|---|
| `client-intake-corrections.test.ts` | `npx tsx src/tests/client-intake-corrections.test.ts` | **20 passed, 0 failed** |
| `matter-access-guard.test.ts` | `npx tsx src/tests/matter-access-guard.test.ts` | **173 passed, 0 failed** (150 routes) |
| `priority3-communications.test.ts` | `npx tsx src/tests/priority3-communications.test.ts` | **5 passed, 0 failed** |
| `client-portal.test.ts` | `TEST_DATABASE_URL=...legal_test npx tsx src/tests/client-portal.test.ts` | **8 passed, 0 failed** |
| `settlement-acceptance-scenarios-a-b.test.ts` | `TEST_DATABASE_URL=...legal_test npx tsx src/tests/settlement-acceptance-scenarios-a-b.test.ts` | **PASSED** (`$60,000.00` & `$60,500.00`) |
| `document-templates-300-isolated.test.ts` | `TEST_DATABASE_URL=...legal_test npx tsx src/tests/document-templates-300-isolated.test.ts` | **5 passed, 0 failed** (`300` DOCX + `300` PDF) |
| `cat096-approval-mocked.test.ts` | `npx tsx src/tests/cat096-approval-mocked.test.ts` | **19 passed, 0 failed** |
| `wording-consistency.test.ts` | `npx tsx src/tests/wording-consistency.test.ts` | **33 passed, 0 failed** |
| `practice-areas-isolated.test.ts` | `TEST_DATABASE_URL=...legal_test npx tsx src/tests/practice-areas-isolated.test.ts` | **FAIL** (`P2002 clients_client_number_key`) |
| `client-api-test-suite.ts` / `matter-api-test-suite.ts` | `DATABASE_URL=...legal_test` | **BLOCKED** (`localhost:3306` MySQL offline at execution time) |

## 2. Live Railway Read-Only Database Verification

- `clients`: **11** | `matters`: **19** | `intakes`: **11** | `communications`: **2** | `practice_areas`: **9** | `workflow_stages`: **41** | `documents`: **17**
- Orphan checks: `orphanMatters = 0`, `orphanDocs = 0`, `orphanComms = 0`.
- Duplicate email check: `vikram@apexlogistics.test` (2), `kris@gmail.com` (2).
