# Developer 5, Phase 1: Changed Files

| File | Defect | Change |
|---|---|---|
| `backend/src/modules/billing/billing.service.ts` | DEF-D5-010 | Trust payments are checked against cleared funds; the available balance is updated |
| `backend/src/modules/trust/trust.service.ts` | DEF-D5-004 | Reversal releases the pending hold; a reversed deposit cannot be cleared; available funds are worked out from balance and pending |
| `backend/src/modules/personal-injury/settlement-calculator.util.ts` | DEF-D5-007 | Billed and Invoiced added to the excluded statuses |
| `backend/src/modules/documents/drafts/draft.data-resolver.ts` | DEF-D5-007 | The closing statement uses the same status list |
| `frontend/src/utils/settlementCalculations.js` | DEF-D5-007 | The settlement screens use the same status list |
| `backend/src/tests/trust-clearance-isolated.test.ts` | All three | New: 12 regression tests |
| `developer-5/implementation/*.md` | All three | New: these reports |

No schema, migration, permission or dependency changes.

`frontend/src/context/AuthContext.jsx` and `frontend/src/features/settings/pages/UserManagement.jsx` also show as modified in Git. They are earlier, separate work and not part of Phase 1.
