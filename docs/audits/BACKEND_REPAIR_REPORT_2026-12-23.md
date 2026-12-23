# Backend repair: final report (23 December 2026)

Start: branch `main`, commit `b996a22`. All tests ran on a private MariaDB on this computer. The live database and live site were not changed. No migration or schema change was made.

**Result: the backend defects that could be fixed without new tables or legal wording are fixed, and all 66 test suites pass.** The work is not ready for acceptance yet: no screen has been clicked through with the new backend, 286 documents wait for the firm's wording, and several features need a schema decision.

Root causes by file are in `BACKEND_REPAIR_BASELINE_2026-12-22.md`. Request and response details are in `BACKEND_API_CONTRACTS_2026-12-22.md`.

## 1. Defects and fixes

"Real DB" means the test used a real private database and real HTTP calls, with nothing mocked. Test names refer to files in `backend/src/tests`.

### Trust and accounting (`trust`, `ledger`, `reconciliation`, `billing`, `expenses`)

| Before | Now | Test |
|---|---|---|
| The same deposit could be entered twice | Refused unless the user confirms it is a second one. Five sent together record one | financial-rules (real DB) |
| A wrong entry could not be reversed | A reversal posts opposite entries and keeps the original. It works once and needs a reason | financial-rules (real DB) |
| Manual journals could move trust accounts without a client ledger | Super Admin only, with a written reason | financial-rules (real DB) |
| Refunds from trust were booked as income | Only earned fees are booked as income | financial-rules (real DB) |
| A fee on an open invoice could be counted twice | The user is sent to the invoice payment | financial-rules (real DB) |
| Certified months stayed open and were replaced silently | Certified months refuse postings. Replacing one needs Super Admin and a reason, and the old figures stay in the audit log | financial-rules (real DB) |
| Past months showed today's balance | They show the balance at month end | financial-rules (real DB) |

### PI settlement (`personal-injury`)

| Before | Now | Test |
|---|---|---|
| Totals sent by the browser were stored | The server works out fee, costs, liens and net, and refuses figures that differ | financial-rules (real DB) |
| Client advances and other deductions were never paid out | They are paid, so the client's trust balance ends at zero | financial-rules (real DB) |
| Payout left the settlement as a draft | It is marked executed, and its expenses as reimbursed | financial-rules (real DB) |
| The lien amount used differed between screens and server | One order: negotiated, final, verified, asserted | settlement-acceptance-scenarios-a-b |
| Fee could exceed the matter's percentage | Refused | financial-rules (real DB) |
| Providers, policies, demands and injuries could not be corrected | They can be, and unsent drafts are marked out of date | pi-portal-users (real DB) |
| No treatment bills or payments | Bills, payments, adjustments and reversals, using existing tables | pi-portal-users (real DB) |
| Injury type and severity were assumed when left empty | They are asked for | pi-portal-users (real DB) |

$60,000 and $60,500 are unchanged.

### Intake (`intakes`, `related-parties`)

| Before | Now | Test |
|---|---|---|
| One intake opened two clients and two matters | One of each, even when four conversions are sent together | intake-rules (real DB) |
| A failure half way left partial records | Everything is undone and a retry works | intake-rules (real DB) |
| Raw questionnaire code reached client records, and answers with `]` were cut short | The questionnaire is read in full and the text stays clean | intake-rules (real DB) |
| Clearance survived a change of contact or opposing party | It is reset | intake-rules (real DB) |
| The conflict search stopped at 500 rows without saying so | It reads up to 20,000 rows per source and says when it is incomplete | intake-rules (real DB) |

### Documents (`documents`)

| Before | Now | Test |
|---|---|---|
| Internal notes and raw computer dates were printed | Removed; dates are readable | document-sweep, all 300 (real DB) |
| Missing data was blank or invented | Shown as `[MISSING: ...]`, and approval is blocked | document-sweep, document-content (real DB) |
| 297 documents had no letter content | 14 are built from case records. 286 state that the firm's wording is needed | document-content (real DB) |
| One provider produced two copies of each letter | One of each, with that provider's address | document-content (real DB) |
| A request could create an already approved draft | Refused | document-content (real DB) |
| Figures of $0.00 printed before a settlement existed | Shown as missing | document-content (real DB) |

### Practice areas, probate and stages (`practice-areas`, `matters`, `workflows`)

| Before | Now | Test |
|---|---|---|
| Opening a screen created a case with made-up facts | Nothing is created | practice-areas (real DB) |
| Negative values, impossible dates and unknown options were stored | Refused, naming the field | practice-areas (real DB) |
| Entries could not be corrected or removed | They can be, in 12 lists; removed entries stay in the audit log | practice-areas (real DB) |
| Beneficiary shares over 100% passed unnoticed | A warning is returned | practice-areas (real DB) |
| Bankruptcy creditors had no link to schedules | Each is mapped, and totals are added up from the entries | practice-areas (real DB) |
| Stages could be skipped or taken from another area, with no history | The checklist is enforced and every move is recorded | practice-areas (real DB) |

### Portal, users, tasks and access

| Before | Now | Test |
|---|---|---|
| Old portal sessions survived a password change | They end at once | pi-portal-users (real DB) |
| Notification settings fell back to memory when the database failed | The error is reported | pi-portal-users (real DB) for saving per user |
| The last administrator could be demoted | Refused | pi-portal-users (real DB) |
| Two accounts created together could clash | Both are created; the same email is refused | pi-portal-users (real DB) |
| A task for an unknown matter was filed under another client's matter | Refused | pi-portal-users (real DB) |
| Screened staff could reach a matter through some routes | One shared check covers matter routes | matter-access-guard |

## 2. Files changed

- **New code:** `middleware/matterAccess.ts` (shared access check), `practice-areas/practice-records.ts` (one validated way to save case details and entries), `personal-injury/pi-treatment.service.ts` (corrections and treatment bills), `documents/catalog/catalog-content.ts` (layouts and required wording), `documents/drafts/draft.records.ts` (reads case records for documents).
- **Changed code:** services and routes in the modules named above, plus `calendar`, `clients`, `communications`, `integrations`, `notifications`, `time` and `users`, mainly for the access check.
- **Tests:** six new suites that use a real database, a shared setup (`isolated-harness.ts`) and `seed-baseline-records.ts` for older suites. Older suites were changed where a mock lacked a call the code now makes, or where a count, path or live record name was out of date.
- No frontend file was changed in this work.

## 3. Schema changes proposed

| Proposal | Why | Status |
|---|---|---|
| Table for trust disbursement requests | Two-person approval | Not approved, not applied |
| `Matter.isLitigationContested` | The screen shows it but it cannot be saved | Not approved, not applied |
| Table for probate creditor claims, and records for fiduciary accounting | No place to store them | Not approved, not applied |
| Fields for the signed fee agreement | The fee is checked against the matter's percentage, not a signed document | Not approved, not applied |
| Portal passwords in the database | They are in one encrypted file on the server and are lost if its disk is replaced | Not approved, not applied |

## 4. API contracts for Antigravity

See `BACKEND_API_CONTRACTS_2026-12-22.md`. It also lists the requests that were not built, with reasons.

## 5. Tests

| | 22 December, before the repair | 23 December, final code |
|---|---|---|
| Suites run | 60 | 66 |
| Passed | 44 | 66 |
| Failed | 16 | 0 |
| Skipped | 2 | 2 |

- All 66 ran on the same final code. In the full run, 63 passed. The other three passed when run again on that code: two document suites had reached the 130-second limit while the computer was busy (10 and 15 seconds on their own), and one had shared a portal password file with a suite running beside it.
- The six new suites hold 62 checks on a real database: trust and settlement 17, intake 16, practice areas 11, documents 11, and PI, portal, users and tasks 7.
- The 16 earlier failures were mostly in the tests: mocks that lacked newer calls, records that exist only in the live database, and old counts or paths. They now take counts from the schema and seed files. No check was removed. One now expects "matter not found" before field errors.
- `pi-document-automation-test-suite` passes and still reports one item as blocked: firm-approved templates are needed.

Two `railway-*` suites connect to the live database and were not run.

## 6. Open risks

**Security**
1. The GitHub repository is public. It contains this code, the audit folder with live screenshots, and a list of defects that the live server still has. Make it private.
2. Seven files in it hold a password next to a firm email address. If that password was ever used on the live site, change it.
3. The live backend had not restarted since 18 December when checked on 23 December. The earlier double-payout and access fixes are therefore not live either.
4. The live server reports `NODE_ENV` as `development`. Unless `APP_ENVIRONMENT` is `production` there, the production safety checks in `config/env.ts` do not run. One of them stops the server from using the default sign-in secrets that are visible in the code. Check on Railway that `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` are set to private values.

**Accounting**
1. Case-cost reimbursements are credited to income account 4000. This was left unchanged by your decision. The options are account 5000 or a new account 1300.
2. One person can both request and pay from trust.
3. A payout without recorded client approval gives a warning only.

**Data**
1. Older code created cases with made-up facts when a screen was opened, such as "123 Main Street" or a date of death equal to the creation date. The live database may hold some. The firm should review them; nothing was cleaned up.
2. Live templates keep their old content until `publish-content` is run. It has not been run.

## 7. Completion

The 86-capability method was not in the repository, so its 54.1% cannot be recalculated. This uses my own list of 151 features from 22 December. Working counts 1, partial counts 0.5. The new figures are my estimate, not a second audit. A feature that needs a screen change counts as partial or not done.

| Module | Features | Working | Partial | Before | Now |
|---|---|---|---|---|---|
| Practice areas | 25 | 12 | 3 | 50% | 54% |
| Probate | 18 | 10 | 2 | 42% | 61% |
| PI settlement | 17 | 15 | 1 | 85% | 91% |
| Intake | 15 | 11 | 3 | 73% | 83% |
| Documents | 34 | 18 | 9 | 35% | 66% |
| Trust | 24 | 18 | 4 | 71% | 83% |
| Portal | 18 | 12 | 2 | 72% | 72% |
| **Total** | **151** | **96** | **24** | **58%** | **about 72%** |

The document figure counts the 16 priority documents one by one and all other documents as one item. By number of documents, 286 of 300 still need the firm's wording.

## 8. What is proven, and how far

- **Real database and real API:** the rows marked "real DB" above.
- **Mocked or calculation tests only:** lien order, the shared access check and document approval failures.
- **Not verified:** anything clicked on a screen with the new backend, the live site, real email delivery, and PDF output through LibreOffice.
- **Not built:** the items in section 3, moving trust money between matters, and one payment split over several invoices.
- **On demand only:** CAT-145, 150, 180, 220 and 250 have no event that could start them.
