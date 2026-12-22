# Backend repair: baseline and plan (Phase 1)

- Branch `main`, commit `b996a22`, plus 35 uncommitted backend files from the earlier approved fixes (ethical wall, double payout) and 5 frontend files edited by someone else at 17:40 on 22 Dec 2026.
- The audit quoted in the brief (54.1% / 29.1% / 86 capabilities) is not in this repository. The baseline below uses the brief's defect list plus the gap audit run on 22 Dec 2026.
- All tests run against a private MariaDB on `127.0.0.1:3399`. No live database is used.

## Findings mapped to code

| Area | Defect | Root cause | Location | Fix needs |
|---|---|---|---|---|
| Trust | Cost reimbursement booked as revenue | Any "operating" destination credits 4000 | `trust.service.ts` executeDisbursementOperation; `pi.service.ts` executeSettlement step 3 | Account mapping decision |
| Trust | Duplicate deposit accepted | No check on ledger + reference + amount | `trust.service.ts` executeDepositOperation | Code |
| Trust | No reversal | No service or route; journals not linked to their trust transaction | `trust.service.ts`, `ledger.service.ts` | Code (`sourceType`/`sourceId` already exist and are unique) |
| Trust | Manual journals can move 1020/2100 without a client ledger | `createJournal` accepts every account | `ledger.service.ts` | Code |
| Trust | No period closing | Nothing checks certified reconciliations | `ledger.service.ts`, `reconciliation.service.ts` | Code |
| Trust | Past month shows today's balance | Fallback to live balance when no transaction exists by the cutoff; ties ordered by random id | `reconciliation.service.ts` calculateLiveStatus | Code |
| Trust | Re-certifying overwrites the old record | `upsert` by month | `reconciliation.service.ts` submitReconciliation | Code |
| Trust | No two-person approval | No pending-request record | none | Schema decision |
| PI | Advances and other deductions never paid | executeSettlement has no step for them | `pi.service.ts` | Code |
| PI | Parent stays DRAFT after payout | Only the version row is updated | `pi.service.ts` | Code |
| PI | Browser totals trusted | createSettlement stores the submitted fee, costs, liens and net | `pi.service.ts` createSettlement | Code |
| PI | Validator unused | `SettlementSafetyValidator` imported only by a test | `settlement-safety.ts` | Code |
| PI | Lien precedence differs | Service falls back to verified/asserted amounts; the calculator does not | `pi.service.ts`, `settlement-calculator.util.ts` | Code |
| Intake | PI JSON leaks and is never parsed | The form writes `[PI_INTAKE_DATA: {` with a space; the parser requires none | `related-party.service.ts` stripPiMetadataBlock | Code |
| Intake | JSON containing `]` is cut short | Second, non-greedy regex | `intake.service.ts` convertToMatter | Code |
| Intake | Second client and matter | Drafting creates placeholder records that conversion ignores | `auto-draft.service.ts` resolveMatterForIntake | Code |
| Intake | Partial conversion | Client, matter and intake are written separately | `intake.service.ts` | Code |
| Intake | Clearance survives email/phone change | Only names are compared | `intake.service.ts` updateIntake | Code |
| Intake | Adverse party stops after one character | Form logic | `frontend/.../IntakeList.jsx:728` | Antigravity |
| Documents | 297 generic summaries | One shared builder | `automation-catalog.service.ts` buildCatalogTemplateDocx | Approved wording |
| Documents | Internal text printed | `recipe.output` used as body text | same | Code |
| Documents | Raw JavaScript dates | Values bound without a formatter | `draft.data-resolver.ts` | Code |
| Documents | Required fields not enforced | Inferred mappings are optional; events pass `allowIncomplete: true` | catalog, `draft.service.ts` | Code |
| Documents | Two copies per provider | Named handler and catalog dispatcher both run | `auto-draft.service.ts`, `event-bus.ts` | Code |
| Stages | Skips, foreign stages, no history | updateMatterStatus writes the stage id unchecked | `matter.service.ts` | Code |
| Stages | `isLitigationContested` not saved | No column | `schema.prisma` Matter | Schema decision |
| Probate | Invalid shares and values accepted | No validation | `probate.service.ts` | Code |
| Probate | No creditor claims | No table | `schema.prisma` | Schema decision |
| Portal | Old sessions survive a password change | Token is never compared with the credential's change time | `portal.routes.ts` | Code (change time is already stored) |

## Order of work

1. Trust and settlement. 2. Intake. 3. Document engine defects. 4. Stages, probate, practice areas, portal. 5. Full test run.

## Content that cannot be written by a developer

No approved letter wording exists in the repository. `storage/templates/001`-`140` are field lists, and 140 is marked "PENDING FIRM-APPROVED DEMAND WORDING". The client specification also requires "approved template" sources. Generic templates therefore stay incomplete until the firm supplies wording.
