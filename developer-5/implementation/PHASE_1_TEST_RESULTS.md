# Developer 5, Phase 1: Test Results

Run on 2026-12-29 against fresh local MariaDB test databases. No production data was used.

## New regression tests

`backend/src/tests/trust-clearance-isolated.test.ts` uses the real HTTP API and a real database.

| Code | Passed | Failed |
|---|---|---|
| Before the fix | 0 | 12 |
| After the fix | 12 | 0 |

| Defect | Covered |
|---|---|
| DEF-D5-010 | Fully cleared, fully pending and partly pending funds; exact amount; one cent over; zero balance; a later bounced check; three payments at once |
| DEF-D5-004 | Pending and cleared reversal; pending then cleared; duplicate and simultaneous reversal; spent deposit; inconsistent pending balance; rollback when the journal fails; balanced journal; audit link |
| DEF-D5-007 | Unbilled, billed, invoiced, mixed and no expenses; rounding; a saved settlement before invoicing, after invoicing and after voiding the invoice |

## Existing tests

| Test | Result |
|---|---|
| `financial-mutation-rbac` | 0 failed |
| `execute-settlement-mocked` | 21 passed, 0 failed |
| `settlement-acceptance-scenarios-a-b` | Passed |
| `priority2-settlement-acceptance` | Passed |
| `financial-rules-isolated` | 19 passed, 0 failed |
| `trust-approvals-isolated` | 8 passed, 0 failed |
| `expense-ledger-isolated` | 6 passed, 0 failed |
| `option2-features-mocked` | 4 of 4 passed |
| `document-content-isolated` | 9 passed, 0 failed |
| `trust-and-portal-e2e-verification` | Passed |
| `remaining-fixes-verification` | Passed |
| `phase1-4-remediation-verification` | 8 passed, 0 failed |
| `firm-rbac-recovery` | Passed |
| Backend TypeScript check | No errors |
| Frontend production build | Succeeded |

A one-off check also sent three payments for the same invoice at once, by trust transfer and by check. Only one was recorded each time.

## Not run

- The settlement and trust screens were not opened in a browser after the change.
- Test files not listed above were not run.

## Run the new tests again

`TEST_DATABASE_URL` must point to a local test database, never to the one in `backend/.env`. In PowerShell, from `backend/`:

    $env:TEST_DATABASE_URL = "mysql://USER:PASSWORD@127.0.0.1:3306/legal_audit_test"
    npx tsx src/tests/trust-clearance-isolated.test.ts
