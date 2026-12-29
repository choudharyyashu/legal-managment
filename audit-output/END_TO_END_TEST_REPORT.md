# End-to-end and automated test report

## Commands and results

| Command / check | Result | Scope and caveat |
|---|---|---|
| `cd frontend; npm run build` | PASS | Vite production bundle built; large chunk and circular chunk warnings |
| `cd backend; npx prisma validate` | PASS | Schema validation only; no DB connectivity or migration parity |
| `cd backend; npm run build` | BLOCKED/FAIL | Prisma generate failed with Windows `EPERM` rename of query engine; TypeScript build did not complete |
| `cd backend; npx tsc --noEmit` | NOT COMPLETED | Run was stopped after prolonged execution; no pass/fail claim |
| `npx tsx src/tests/priority2-settlement-acceptance.test.ts` | PASS | DB-free calculator: six scenario groups, including requested two numbers, filters and duplicate IDs |
| `npx tsx src/tests/settlement-acceptance-scenarios-a-b.test.ts` | PASS | DB-free requested scenarios: $60,000 and $60,500 |
| Mocked suites (catalog approval, catalog triggers, settlement execution, specialty workflows, portal, time/attachments) | PASS | 73 assertions across six files; mocked; some ancillary Prisma lookups failed against dummy test connection |
| `option2-features-mocked.test.ts` | PARTIAL | 3/4 pass; bank CSV reconciliation test failed because a Prisma journal lookup was not stubbed. Not established as a production defect. |
| `official-forms-mocked.test.ts` | PARTIAL/BLOCKED | First 7 checks passed, then Prisma lookup stalled; not a completed suite |
| Live public landing/login | PASS (smoke only) | Page opened; no authenticated workflow executed |
| 25 unauthenticated protected GET route checks | PASS (expected 401) | Negative auth gate only; not successful role/permission tests |
| Live `/api/v1/health` | PASS for connectivity | Reports DB connected; also reports development Node mode and diagnostics |
| Local 16 DOCX/PDF demonstration pairs | STRUCTURE PASS | DOCX OpenXML packages and PDF headers valid; five of 16 filled docs still show firm-wording markers; not live generation proof |

## Tests deliberately not run

`npm test` and isolated suites include create/delete fixtures and DB operations. No verified isolated DB was supplied, so they were not run against any `.env` target. No real notifications, email, payments, court filings or provider transactions were sent.

## Coverage limitation

Repository has 99 files under `backend/src/tests`, but number of test files is not coverage. No coverage report was produced. Most API and domain workflows remain unverified with an authenticated user against an isolated database.
