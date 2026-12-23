# Backend API contracts for the frontend (22 December 2026)

Sections 1 to 10 are on `main`. Sections 11 and 12 were added on 23 December 2026 and are not committed yet. The live backend was still running older code when checked on 23 December 2026, so test against a local backend.

## Rules that apply everywhere

- Base path: `/api/v1`. Staff calls need `Authorization: Bearer <token>`.
- Success: `{ "success": true, "data": ... }`, sometimes with `warnings: [{ code, message }]`. Show warnings; they do not mean failure.
- Error: `{ "success": false, "error": { "code", "message", "details" } }`. Show `message`. For field errors, `details.fields` is `[{ field, message }]`.
- A user screened from a matter gets 403 `ETHICAL_WALL_RESTRICTION`.
- "Test" names the file in `backend/src/tests`. "Isolated" tests use a real private database and real HTTP.

## 1. Practice-area case details

| Area | Path | Required on first save |
|---|---|---|
| Probate | `/probate/matter/:matterId` | `decedentName`, `dateOfDeath`, `hasWill` |
| Litigation | `/litigation/matter/:matterId` | none |
| Bankruptcy | `/bankruptcy/matter/:matterId` | `chapter` |
| Immigration | `/immigration/matter/:matterId` | none |
| Family law | `/family-law/matter/:matterId` | `caseType` |
| Criminal | `/criminal/matter/:matterId` | `defendantName`, `custodyStatus`, `status` |
| Appeals | `/appeals/matter/:matterId` | `appellateCourt`, `status`, `appellantRole` |
| Evictions | `/evictions/matter/:matterId` | `propertyAddress`, `tenantName`, `landlordName`, `monthlyRent` |

- `GET` (`matters:view`) returns **`data: null` when nothing is saved**. It used to create a record with made-up values.
- `POST` (`matters:edit`) creates the record, or updates only the fields you send. `null` or `""` clears an optional field.
- Errors: 400 `REQUIRED_FIELDS_MISSING`, 400 `INVALID_FIELDS`, 404 `MATTER_NOT_FOUND`.
- Bankruptcy `GET` also returns `recordedTotals: { secured, priority, unsecured, assets, exempt }`. Each creditor has `claimGroup` and `scheduleCode` (`D` or `E/F`).

**Screens to change:** do not pre-fill facts the user has not given. Today the screens send `0` rent, "Informal Probate", "3-Day Pay or Quit" and similar values as if they were typed.

Test: `practice-areas-isolated.test.ts`

## 2. Entries under a case

`GET` and `POST` on the list already existed. New: `PATCH /<area>/matter/:matterId/<list>/:entryId` and `DELETE` on the same path (`matters:edit`).

| Area | List | Required |
|---|---|---|
| probate | `beneficiaries` | `name`, `relationship` |
| probate | `assets` | `assetType`, `description`, `estimatedValue` |
| litigation | `hearings` | `hearingType`, `hearingDate` |
| litigation | `discovery` | `title`, `category`, `propoundingParty`, `respondingParty`, `dueDate` |
| litigation | `pleadings` | `title`, `pleadingType`, `filingParty` |
| litigation | `trial-notebook` | `section`, `title` |
| bankruptcy | `creditors` | `creditorName`, `claimType`, `claimAmount` |
| bankruptcy | `schedules` | `scheduleCode` (`A/B C D E/F G H I J`), `description`, `valueAmount` |
| immigration | `receipts` | `receiptNumber`, `formType`, `filingDate` |
| immigration | `parties` | `name`, `relationshipRole` |
| family-law | `orders` | `orderTitle`, `orderType` |
| criminal | `charges` | `countNumber`, `statuteCode`, `chargeTitle`, `severityClass` |

- `PATCH` takes any of the fields and returns the saved entry. `DELETE` returns `{ id }`; ask the user to confirm first. The removed record is kept in the audit log.
- Errors: 409 `CASE_DETAILS_REQUIRED` (save the case details first; `details.fields` lists them), 404 `<RECORD>_NOT_FOUND`, 409 `DUPLICATE_RECORD`.
- Probate beneficiaries: `warnings` has `SHARES_EXCEED_100` when shares add up to more than 100%.

Test: `practice-areas-isolated.test.ts`

## 3. Eviction closure review (new screen needed)

`POST /evictions/matter/:matterId/closure-review` (`matters:edit`). Body: `judgmentAmount`, `totalCollected`, optional `outstandingBalance`, `possessionOutcome`, `closureReviewNotes`. It drafts CAT-300. Errors: 400 `CLOSURE_AMOUNT_REQUIRED`, 400 `CLOSURE_AMOUNTS_MISMATCH`, 409 `CASE_DETAILS_REQUIRED`.

Tests: `document-content-isolated.test.ts`, `practice-areas-isolated.test.ts`

## 4. Matter stages and checklist

- `PATCH /matters/:id/status` with `{ status, currentStageId? }`. A missing or `null` stage now keeps the current stage; before, it erased it.
- Moving forward needs every checklist item of the stages being left. Otherwise 409 `STAGE_REQUIREMENTS_INCOMPLETE` with `details.missing: [{ stageId, stageName, item }]`. Moving back is allowed. Every move is recorded in the stage history.
- 400 `INVALID_STAGE` for a stage that is inactive or belongs to another practice area. The built-in fallback stages in `StageProgressBar.jsx` have no real ids, so they will be refused.
- `POST /workflows/matters/:id/checklist/toggle`: 400 `UNKNOWN_CHECKLIST_ITEM` for text not on the stage's list.
- `PUT /matters/:id` with a new `practiceAreaId` puts the matter on the first stage of that area.
- Tasks for a new stage: see section 11, "Workflow rules".

Test: `practice-areas-isolated.test.ts`

## 5. Personal injury corrections and treatment bills

`PATCH` (`matters:edit`), any subset of fields: `/pi/matters/:matterId/providers/:id`, `/insurance/:id`, `/demands/:id`, `/damages/:id`. Unsent drafts of the matter are marked out of date. The warnings in the screens that a PATCH endpoint is pending can be removed.

`POST /pi/matters/:matterId/damages` now requires `injuryCategory`, `anatomicalLocation` and `severityGrade`. `ClientDamages.jsx` still sends `ORTHOPEDIC`, `General` and `MODERATE` when the user leaves them empty. Please remove those defaults.

| Call | Body | Notes |
|---|---|---|
| `GET /pi/matters/:matterId/treatment-bills` | | `{ bills, totals: { billed, paid, adjusted, balance } }` |
| `POST` same path | `providerId`, `totalBilled`, optional `accountNumber`, `serviceCategory`, `treatmentStatus`, `notes` | 400 `INVALID_PROVIDER`, 409 `DUPLICATE_TREATMENT_BILL` |
| `PATCH …/:billId` | any bill field | 409 `PAID_MORE_THAN_BILLED` |
| `POST …/:billId/payments` | `transactionType` (`PAYMENT`, `ADJUSTMENT`), `paymentSource` (`PIP`, `MEDPAY`, `HEALTH_INSURANCE`, `CLIENT`, `OTHER`), `amount`, `paymentDate` | 409 `PAID_MORE_THAN_BILLED` |
| `POST …/:billId/payments/:paymentId/reverse` | `reason` (10+ characters) | 409 `ALREADY_REVERSED`, `CANNOT_REVERSE_REVERSAL` |

`treatmentStatus` is `ACTIVE`, `CONCLUDED`, `DISCHARGED` or `RELEASED`. These bills never post to the firm's ledger.

Test: `pi-portal-users-isolated.test.ts`

## 6. Settlement and payout

`POST /pi/matters/:matterId/settlements`: the server works out fee, costs, liens and net. Lien amount used: negotiated, then final, then verified, then asserted. If you send totals that differ: 409 `SETTLEMENT_TOTALS_MISMATCH`. Other errors: `FEE_EXCEEDS_AGREEMENT`, `INVALID_SETTLEMENT_AMOUNT`, `SETTLEMENT_DEDUCTIONS_EXCEED_GROSS`, `EXPENSE_REGISTER_MISMATCH`.

`POST …/settlements/:versionId/execute` (`payments:record` or `invoices:manage`): optional `clientApprovalDate`, `clientApprovalEvidence`, `signedClosingStatementDocId`, `clientAdvancePayee`, `otherDeductionsPayee`. Missing client approval comes back in `warnings`. 409 `SETTLEMENT_ALREADY_EXECUTED` on a repeat.

**Please correct `SettlementCalculator.jsx`:** it adds advances into other deductions, uses the final lien amount before the negotiated one, ignores the verified amount, and counts expenses already reimbursed.

Test: `financial-rules-isolated.test.ts`

## 7. Trust and ledger

| Call | Change |
|---|---|
| Deposit and disburse | 409 `DUPLICATE_TRUST_TRANSACTION`: ask the user, then resend with `confirmDuplicate: true`. 409 `OPEN_INVOICE_USE_PAYMENT`: use the invoice payment, or resend with `confirmNotInvoiced: true` |
| `POST /trust/transactions/:id/reverse` (`payments:record`) | New. Body `{ reason }`, 10+ characters. Errors: `ALREADY_REVERSED`, `CANNOT_REVERSE_REVERSAL`, `SETTLEMENT_LINE_NOT_REVERSIBLE`, `INVOICE_PAYMENT_NOT_REVERSIBLE`, `SOURCE_JOURNAL_NOT_FOUND`, `INSUFFICIENT_TRUST_FUNDS` |
| Manual journal touching 1020 or 2100 | Super Admin only, with `trustAdjustmentReason` of 10+ characters. Otherwise 400 `TRUST_JOURNAL_REQUIRES_TRUST_ENTRY` |
| Any posting in a certified month | 409 `ACCOUNTING_PERIOD_CLOSED` |
| Certifying a month again | Super Admin with `correctionReason`. Otherwise 409 `RECONCILIATION_PERIOD_CLOSED` |

`TrustAccount.jsx` fills in generic default references. They can set off the duplicate check, so leave the reference empty for the user.

Test: `financial-rules-isolated.test.ts`

## 8. Intake

- Convert returns `warnings`: `STATUTE_OF_LIMITATIONS_MISSING`, `STATUTE_OF_LIMITATIONS_PASSED`, `POSSIBLE_DUPLICATE_CLIENT`, `ACCIDENT_DATE_UNREADABLE`, `PI_QUESTIONNAIRE_UNREADABLE`, `INCIDENT_DRAFT_FAILED`. Please show them.
- Convert errors: 409 `ALREADY_CONVERTED`, `CONFLICT_NOT_CLEARED`, `INTAKE_CLIENT_CONFLICT`, 400 `INVALID_STATUTE_OF_LIMITATIONS`, 422 when the chosen billing type has no rate.
- Clear conflict: 403 `REVIEWER_NOT_ACTIVE`, 409 `CONFLICT_SCAN_INCOMPLETE`, 409 `CONFLICT_REVIEW_OUTDATED` (search again and review the new matches). The search returns `scanComplete` and `incompleteCategories`; please show both.
- Changing the name, contact, email, phone or opposing party resets the clearance.
- `piIntakeHelper.js` cuts the questionnaire short when an answer contains `]`. `MatterForm.jsx` fills in 33.33% without asking.

Test: `intake-rules-isolated.test.ts`

## 9. Documents (updated 23 December 2026)

The screens in `frontend/src/features/documents` were changed for this. `review-package` has no screen yet.

**Catalog**

- `GET /documents/automations` (`documents:view`): new filters `category`, `kind`, `contentStatus`, `reviewStatus`. Each item also has `kind`, `purpose`, `recipient` and `attorneyReview: { status, versionNumber, reviewerName, approvedAt }`.
- `attorneyReview.status`: `NOT_NEEDED`, `AWAITING_WORDING`, `INCOMPLETE`, `AWAITING_REVIEW`, `APPROVED`, `REJECTED`, `NO_APPROVAL_RECORD`. Only `APPROVED` may be shown as approved.
- `GET /documents/automations/:catalogId`: adds `sections: [{ key, title, perMatter }]`, `requirements: [{ key, label, source: "record" | "input", type, required }]`, `signatures`, `attachments`, `activeVersion`. Send answers for `source: "input"` in `customOverrides` under `key`.
- `GET /documents/automations/review-package` (`documents:view`): the 286 documents that need wording, with their review status. `?scope=all` gives all 300.
- `POST /documents/automations/publish-content` (`templates:manage`), body `{ dryRun, catalogIds? }`: moves the templates to the new version. `dryRun` is `true` unless you send `false`. A version the firm made is kept.

**Attorney wording** (attorney or super admin only; other roles get 403)

| Call | Body | Result |
|---|---|---|
| `GET /documents/automations/:catalogId/wording` | | `sections` with text, `versions`, `review`, `allowedFields`. Open to `documents:view` |
| `POST .../wording` | `{ sections: { key: text } }` | 201. A new version in `Under Review`; the version in use stays |
| `POST .../wording/:versionId/approve` | `{ confirm: true, notes? }` | The version is `Published`; name, time and text are recorded |
| `POST .../wording/:versionId/reject` | `{ notes }` | The version is `Rejected` and kept |

Errors: 400 `UNKNOWN_WORDING_SECTION`. Text may contain only the fields listed in the answer.

**Drafts**

- Every draft has `reviewState`: `DRAFT`, `TECHNICALLY_GENERATED`, `AWAITING_ATTORNEY_REVIEW`, `ATTORNEY_APPROVED`, `REJECTED`, `NEEDS_CORRECTION`, `CANDIDATE`, `REPLACED`. Use it instead of `status`.
- Also `missingDataCount`, `pendingWording: [{ key, label }]`, `submittedForReview: { byName, at, notes }`. The single draft adds `inputs`, the values typed in for it.
- `POST /documents/drafts/:id/submit-review` (`documents:upload`), body `{ notes? }`: 422 `MISSING_REQUIRED_LEGAL_DATA` while facts are missing, 409 `ALREADY_SUBMITTED` the second time. Missing wording does not stop it.
- `POST /documents/drafts/:id/reject`: new optional `needsCorrection: true` sends the draft back instead of rejecting it.
- Validate and generate return `missingFields`. For `APPROVED_WORDING_REQUIRED`, show a text box to attorneys only and send `customOverrides.approvedWording: { sectionKey: text }`. Other roles get 403 `ATTORNEY_WORDING_ONLY`.
- To complete an existing draft: `POST /documents/drafts/:id/regenerate` with `{ customOverrides }`, then `POST /documents/drafts/:id/accept/:candidateId`. Errors: 409 `NOT_A_CANDIDATE`.
- Client, matter and attorney names come from the records. Values sent for them are ignored.
- New errors: 400 `INVALID_FIELD_VALUE` (braces in a value), 400 `TEMPLATE_VERSION_NOT_PUBLISHED`, 409 `DRAFT_CHANGED` (load it again), 409 `APPROVED_FILE_MISSING`, 404 `DOCUMENT_FILE_MISSING`.
- Every copy of an unapproved draft says "DRAFT - NOT APPROVED BY AN ATTORNEY", and its file name starts with `DRAFT_`.

Tests: `document-templates-300-isolated.test.ts`, `document-approval-workflow-isolated.test.ts`, `document-content-isolated.test.ts`, `document-sweep-isolated.test.ts`

## 10. Portal, users, notifications

- Setting a new portal password ends the client's open sessions: 401 `PORTAL_SESSION_ENDED`. Send the client to sign in.
- `POST /tasks` with an unknown `matterId`: 400 `MATTER_NOT_FOUND`. Before, the task was filed under another matter.
- `PUT /users/:id`: 400 `LAST_ADMIN_DEMOTION_BLOCKED` for the last active Super Admin.
- `GET /notifications/preferences` now returns an error if the settings cannot be read. Before, it silently showed defaults.

Test: `pi-portal-users-isolated.test.ts`

## 11. Added on 23 December 2026

**Database update.** Migration `20261223120000_add_practice_records_and_trust_approvals` adds 12 tables and 2 columns. It only adds; it changes no existing data. Until it is applied, the calls that need it answer 503 `DATABASE_UPDATE_REQUIRED` and save nothing. Everything else keeps working.

The screens for this section are built.

**New lists under a case.** Same rules as section 2: `GET`, `POST`, `PATCH`, `DELETE`.

| Area | List | Required | Rules |
|---|---|---|---|
| probate | `claims` | `claimantName`, `claimAmount` | `allowedAmount` not above the claim; `paidAmount` not above the allowed amount |
| probate | `account-entries` | `entryDate`, `entryType`, `description`, `amount` | `entryType`: `OPENING_BALANCE`, `RECEIPT`, `GAIN`, `DISBURSEMENT`, `DISTRIBUTION`, `LOSS` |
| litigation | `proof-matrix` | `claimTitle` | |
| litigation | `holds` | `recipientName` | `status`: `Not Sent`, `Issued`, `Acknowledged`, `Released`; each needs its date |
| litigation | `service-parties` | `partyName` | `status`: `Pending`, `Attempted`, `Served`, `Waived`, `Failed`; `Served` needs `serviceDate` |
| criminal | `plea-offers` | `offerDate`, `offerTerms` | A client decision needs `conveyedToClientOn` |
| family-law | `property` | `itemType` (`ASSET`, `DEBT`), `description`, `classification` | `Divided` needs both party amounts |
| bankruptcy | `section-521` | `documentTitle` | `status`: `Pending`, `Received`, `Verified & Filed`, `Not Required` |

No legal deadline or priority class is worked out by the server. The firm types them in. Subpoenas and depositions are entries in `litigation/discovery`.

**Worked out from saved entries** (`matters:view`)

| Call | Result |
|---|---|
| `GET /probate/matter/:matterId/accounting` | `entries` with a running balance, `totals`, `claims` |
| `GET /family-law/matter/:matterId/property-division` | `items`, `byParty`, `byClassification`, `equalHalves: { payer, amount }`. Arithmetic only, not advice |
| `GET /bankruptcy/matter/:matterId/chapter-13-plan` | The saved plan with `totalFunding`, `trusteeFee`, `unsecuredPayout`, `monthlyPayment`, `warnings`; `null` when none is saved |
| `PUT` same path (`matters:edit`) | First save needs `planMonths`, `priorityDebt`, `securedArrears`, `attorneyFeeBalance`, `unsecuredDebt`, `unsecuredDividendPct`, `trusteeFeePct` |

**Bates numbers.** `GET /litigation/matter/:matterId/bates` gives `documents` and the `next` free number for each prefix. `POST` (`matters:edit`) takes `{ prefix, start?, digits?, documents: [{ documentId, pages }], replace? }`. All are numbered or none. Errors: 409 `PRIVILEGED_DOCUMENT`, `ALREADY_NUMBERED`, `BATES_RANGE_IN_USE`, 400 `DOCUMENT_NOT_IN_MATTER`. The numbers are recorded, not printed on the pages.

**Trust: second person and transfers**

| Call | Notes |
|---|---|
| `POST /trust/transfers` | `{ fromMatterId, toMatterId, amount, sourceReference, purpose }`. Same client only. 400 `TRANSFER_DIFFERENT_CLIENT`, `TRANSFER_SAME_MATTER`, `INSUFFICIENT_TRUST_FUNDS` |
| `GET /trust/approval-policy` (`trust:view`) | `{ required, minAmount, available, updatedAt }`. Off until someone turns it on |
| `PUT` same path (Super Admin) | `{ required, minAmount }` |
| `GET /trust/requests` (`trust:view`) | Optional `status`, `matterId` |
| `POST /trust/requests` | `requestType`: `DISBURSEMENT`, `TRANSFER` or `INVOICE_PAYMENT`, with the fields of that payment. No money moves |
| `POST /trust/requests/:id/approve` | `{ note? }`. The money moves now. 403 `SECOND_APPROVER_REQUIRED` for the person who asked |
| `POST /trust/requests/:id/reject` | `{ note }`, 5+ characters |
| `POST /trust/requests/:id/cancel` | Only the person who asked: 403 `NOT_REQUESTER` |

With the rule on, a direct payment from trust answers `TRUST_APPROVAL_REQUIRED`; send it as a request. Reversals do not need a second person.

**Workflow rules** (changes need `templates:manage`)

- `GET /workflows/rules?practiceAreaId=`, `POST /workflows/rules`, `PUT` and `DELETE /workflows/rules/:id`. `ruleType`: `BRANCH`, `PARALLEL_TASK`, `ESCALATION`. Errors: 400 `INVALID_BRANCH`, `INVALID_STAGE`.
- `POST /workflows/escalations/run` with `{ dryRun, practiceAreaId? }`. The server also runs the escalations every hour. Set `WORKFLOW_ESCALATIONS=false` to stop that.
- `GET` and `POST /workflows/versions/:practiceAreaId`, `POST /workflows/versions/:practiceAreaId/:versionId/restore`.
- `PATCH /matters/:id/status` with `createStageTasks: true`: the server creates the tasks of the new stage and returns them in `stageTasks`.
- `isLitigationContested` is returned on every matter and can be sent in `PUT /matters/:id`.

**Documents and portal**

- `PATCH /documents/:id/client-visibility` (`documents:upload`), body `{ visible }`. The portal neither lists nor downloads a hidden document.
- `PUT /documents/drafts/:id/enclosures` (`documents:upload`), body `{ documentIds }`. Errors: 409 `PRIVILEGED_DOCUMENT`, `DRAFT_CLOSED`, 400 `ENCLOSURES_TOO_LARGE` (over 100 MB), 403 `ATTORNEY_ONLY` once the letter is approved.
- `GET /documents/drafts/:id/package` (`documents:view`): a ZIP with the letter and its enclosures.
- Portal passwords are kept in the database after the migration, as hashes. Before it, they stay in the old file.

**Personal injury and intake**

- `POST /pi/matters/:matterId/settlements` with `additionalRecovery: { source }`: money from another payer after a settlement was paid out. Without it: 409 `SETTLEMENT_ALREADY_EXECUTED`.
- A warning is returned when no fee agreement is found on the matter. It does not stop the settlement.
- `PATCH /pi/matters/:matterId/vendors/:assignmentId` (`matters:edit`): `status`, `serviceScope`, `dueDate`, `authorizedAmount`, `invoicedAmount`, `notes`.
- `POST /intakes` returns `possibleDuplicates`: clients and intakes with the same email or phone. Nothing is merged.
- On convert, the answers of the practice area's questionnaire are copied to the case details. Warning `QUESTIONNAIRE_NOT_COPIED` if that fails.

Tests: `practice-records-isolated.test.ts`, `trust-approvals-isolated.test.ts`, `workflow-rules-isolated.test.ts`, `client-sharing-isolated.test.ts`

## 12. Sign-in codes and court deadline reminders

**Sign-in with an authenticator app.** Deploy the backend and the frontend together: an older frontend cannot finish the second step.

| Call | Notes |
|---|---|
| `POST /auth/login` | Without an authenticator: the session, as before. With one: only `{ mfaRequired: true, mfaToken }`. If the firm requires one and the account has none: `{ mfaSetupRequired: true, mfaToken }` |
| `POST /auth/mfa/login` | `{ mfaToken, code }`. Returns the same session as `/auth/login`. The token is valid for 10 minutes and opens nothing else |
| `POST /auth/mfa/enroll` | `{ mfaToken }` after `mfaSetupRequired`. Returns `{ secret, otpauthUrl }` |
| `POST /auth/mfa/enroll/confirm` | `{ mfaToken, code }`. Turns the authenticator on and returns the session |
| `POST /auth/mfa/disable` | Now needs `{ code }` |
| `POST /users/:id/mfa/reset` (Super Admin) | For a lost phone. Ends that person's sessions. Not for your own account: 400 `MFA_RESET_SELF` |
| `GET` and `PUT /settings/security` | `mfaRequired`, off by default. 400 `MFA_SETUP_FIRST` until the person who turns it on has an authenticator. Turning it on signs out everybody without one |

Errors: 400 `INVALID_MFA_CODE`, `MFA_CODE_ALREADY_USED`; 401 `MFA_SIGN_IN_EXPIRED` (ask for the password again); 409 `MFA_ALREADY_ENABLED`, `MFA_SECRET_UNREADABLE`; 429 `MFA_TOO_MANY_ATTEMPTS` (5 attempts, then 15 minutes).

- Keep `MFA_ENCRYPTION_KEY` the same once people have set up their app. If it changes, a Super Admin must reset every account.
- Have at least two Super Admins. Nobody else can reset the authenticator of the only one.

**Court deadline reminders.** Nothing is sent until the server has `DEADLINE_ALERTS` set to `email`, `sms` or `email,sms`, and mail or Twilio is configured. Set it on one server only. `gatewayStatus.deadlineEmails` and `deadlineSms` in `GET /notifications/preferences` tell the settings screen whether it is on.

- Checked every 15 minutes: hearings, trials, depositions, filing deadlines and other court appearances in the calendar, and open tasks with a court rule reference.
- Events go to the responsible attorney and the staff of the matter, tasks to the person they are assigned to. Each person's own settings and lead time count.
- One message per person, channel and date. An event that moves is announced again. The text message has no client name, title or place.
- The daily digest e-mail is still not built. The settings screen says so.

Tests: `mfa-login-isolated.test.ts`, `deadline-alerts-isolated.test.ts`

## Asked for in the frontend handover, not built

| Request | Why |
|---|---|
| Family income, Rule 16 disclosure log, judgments after trial, extra `ImmigrationParty` fields | Need tables or columns outside the list approved on 23 December 2026 |
| Bankruptcy Schedules I and J | Entries can be stored now through `schedules` with code `I` or `J`. The official form layout is not built |
| Amended schedules (F.R.B.P. 1009) as Word/PDF | A working copy can be printed. The official form needs the court's own form |
| One payment split over several invoices (`/billing/payments/allocate`) | Not in this repair's scope. Record one payment per invoice until it is built |
