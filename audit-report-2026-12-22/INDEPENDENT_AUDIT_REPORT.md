# LegalPro: Independent Verification Report

Date: 22 December 2026. Source audited: commit `b996a22` (main).

> **Do not commit this folder.** The GitHub repository opens without a login, and this report describes unfixed security problems.

## 1. Verdict

**The software is not ready for final customer acceptance.** The core settlement calculation is genuinely correct. Several other areas work only in part, two have security or money-handling defects, and iPhone capture does not exist.

**Score: 45%** (4.5 of 10 requirements). Method: Verified Working = 1, Partially Working = 0.5, everything else = 0. Requirements are weighted equally. Leaving out the two items blocked by client access, it is 4.5 of 8, or 56%.

| ID | Requirement | Status | Evidence | Remaining issue |
|---|---|---|---|---|
| F01 | Practice Areas | PARTIALLY WORKING | All 9 create a matter and start at stage 1. The 8 specialty APIs save and read back | Four workspaces cannot save anything; several tools use mock data |
| F02 | Probate | PARTIALLY WORKING | 7 stages found; a stage change is stored | No gate, no history on stage change, two buttons show false success |
| F03 | PI Calculator | VERIFIED WORKING | $60,000 and $60,500, live and in an isolated run; Word statements read line by line | API trusts totals sent by the browser |
| F04 | Intake | PARTIALLY WORKING | INT-26-0001 is Cleared and linked to 26-FAM-0101 live; conversion works | One intake creates two client rows and two matters |
| F05 | Documents | PARTIALLY WORKING | 300 templates open; 16 of 16 priority pairs generate as Word and PDF | Content is a data sheet, not a legal document; required-field rules on very few templates |
| F06 | Trust Accounting | PARTIALLY WORKING | Balanced ledger, overdraft and cross-client blocks, real three-way comparison | Settlement can be paid twice; no reversal; no second approver; December does not balance |
| F07 | CosmoLex | BLOCKED BY CLIENT ACCESS | Code exists for time entries only; not configured | Endpoint path unconfirmed; no trust, expense or client sync |
| F08 | Communications | NOT IMPLEMENTED | App itself says iPhone sync is unavailable | Core request (existing iPhone numbers) is absent |
| F09 | Client Portal | VERIFIED WORKING | Client B refused on every Client A request tried | Tested in isolation, not on the live site; logins are stored in a file |
| F10 | Integrations | BLOCKED BY CLIENT ACCESS | 0 of 5 core integrations connected live | No real connection tested for any provider |

## 2. Fix these first

### 2.1 The repository is publicly visible (critical)
The GitHub address returned HTTP 200 without a login. Tracked files include:
- `client-document/Complete_with_Docusign_2026-11-02_Settlement_33_.pdf`, a 12-page settlement document with a DocuSign file name.
- 147 generated Word drafts in `backend/storage/drafts`, naming 8 distinct clients. Only 2 of those names are marked as test data.
- The customer's specifications and correspondence.

I did not confirm whether the unmarked names are real people. Treat them as real until someone checks. Making the repository private does not remove copies already taken.

### 2.2 One settlement can be paid out twice (critical)
In the isolated copy, version 1 ($1,000) and then version 2 ($2,000) of the same settlement were both executed. Both returned 201, and trust received two gross deposits.
- Repeating the **same** version is correctly ignored.
- With a lien present, the second version was refused, but only because the lien was already paid.
- Source: `executeSettlement` in `backend/src/modules/personal-injury/pi.service.ts` checks for an earlier execution of that version, not of that settlement.

### 2.3 Ethical wall is bypassed (critical)
A paralegal screened from a matter was refused the matter itself (403), its trust ledger and its documents. The same user still received data from:
- `GET /probate/matter/:id`
- `GET /expenses?matterId=`
- `GET /tasks?matterId=`
- `GET /workflows/matters/:id/checklist`

No matter-access check was found in any of the 8 specialty modules, or in expenses and billing.

### 2.4 Live matter ledger shows other clients (critical until deployed)
On matter 26-PI-0105 the trust tab lists 13 transactions; only 5 belong to it. Commit `b996a22` contains a fix. The live frontend did not contain that commit when checked earlier today, and the backend had not restarted since 18 December.

## 3. Findings by requirement

### F01 Practice Areas: PARTIALLY WORKING
- **Source:** `frontend/src/data/practiceAreas.js`, `frontend/src/features/specialty-practices/*`, `backend/src/modules/{probate,appeals,criminal,evictions,family-law,immigration,bankruptcy,litigation}`
- **Endpoints:** `POST /matters`, `GET|POST /<area>/matter/:matterId`
- **Tables:** `matters`, `workflow_stages`, and one case table per area
- **Stages seeded:** 41 across the nine areas
- **Not working:** the Appeals, Criminal, Evictions and Family Law workspaces read data but contain no save call. The Means Test, Utah Exemptions and Immigration Form Library pages import mock data files.
- **Reproduce:** open Criminal Defense and try to add a charge. The API supports it; the page offers no way to do it.

### F02 Probate: PARTIALLY WORKING
Stages found:
1. Appointment of Fiduciary
2. Statutory Notices to Heirs & Creditors
3. Creditor Claims Evaluation
4. Estate Inventory & Appraisal
5. Estate Accounting & Tax Clearance
6. Distribution to Beneficiaries
7. Closing & Discharge of Fiduciary

| Check | Result |
|---|---|
| Move stage 1 to 2 | Stored correctly |
| Move 2 to 7 with nothing completed | Accepted (should be refused) |
| Move a probate matter to a criminal stage | Accepted (should be refused) |
| Stage history after a move | No new row written |
| Billing role moves a stage | Refused (403), correct |

- "Updated claim status" and "Prepared draft decree" show a success message and save nothing: `ProbateWorkspace.jsx:345` and `:391`.
- The stage bar pre-ticks the first two requirements: `StageProgressBar.jsx:95`.
- Source of the stage change: `updateMatterStatus` in `matter.service.ts`.

### F03 PI Settlement: VERIFIED WORKING

| | Scenario 1 | Scenario 2 |
|---|---|---|
| Gross | $100,000 | $100,000 |
| Fee (30%) | $30,000 | $30,000 |
| Costs (400 + 600 + 2,000) | $3,000 | $3,000 |
| Lien payoff | $7,000 | $6,500 |
| **Client net** | **$60,000** | **$60,500** |

- **Live:** matter 26-PI-0105, statements DFT-26-0199 and DFT-26-0201. **Isolated:** same results.
- Each payee is named, nothing is deducted twice, only the lien was changed, and drafts posted no accounting entries.
- **Endpoints:** `/pi/matters/:id/liens`, `/pi/matters/:id/settlements`. **Tables:** `PILien`, `PISettlementDisbursementVersion`, expenses.
- **Weakness:** the API accepted a settlement with $0 costs and $0 liens although $3,000 and $6,500 were on record (net $70,000). The page sends the right totals; the server does not check them.
- The 30% comes from the matter's contingency setting. The system does not check for a signed fee agreement.
- **Evidence:** `evidence/STATEMENT1.docx`, `evidence/STATEMENT2.docx`, and the screenshots.

### F04 Intake: PARTIALLY WORKING
- **Live:** INT-26-0001 shows Cleared and matter 26-FAM-0101. The client number CLI-1001 was not displayed there, so that link is not confirmed.
- Conversion before conflict clearance is refused. Repeat conversion is refused (409). The questionnaire summary was kept.
- **Defect:** one intake leaves two client rows and two matters (the real one and an "Intake Inquiry" placeholder).
- **Source:** `backend/src/modules/intakes/intake.service.ts`. **Endpoints:** `/intakes/:id/clear-conflict`, `/convert-client`, `/convert-matter`.

### F05 Documents: PARTIALLY WORKING
**Catalog.** 300 entries, 300 unique IDs, 300 readable templates. The project's own status file marks 11 as Passed and 289 as Untested.

**Priority pairs.** All generated today as valid Word and PDF files:
CAT-001, 002, 003, 010, 096, 112, 113, 116, 130, 140, 145, 146, 180, 220, 250, 300. Titles are in `LEGALPRO_32_DOCUMENT_DELIVERABLE_MANIFEST.json`.

**Why this is not complete:**
- The previously delivered files are marked "GENERATED_AND_VERIFIED", but the letter of representation (CAT-096) has blank carrier, claim number, adjuster and accident date. It also prints internal text such as "Catalog Automation: CAT-096 | Trigger".
- Templates are 110 to 215 words of labels and values. The letter has no salutation or body text addressed to an insurer. "Requests for admission" contains no requests.
- Some generated letters print the date as `Mon Sep 14 2026 05:30:00 GMT+0530 (India Standard Time)`.
- In a fresh database built from the repository's own seed scripts, required-field rules existed for 7 templates and none used a CAT code. There, a letter with no claim number was **approved**.
- The live site did flag "1 Missing Field(s)" on DFT-26-0198. Its approval block, completion and approval were not tested live.
- **Source:** `backend/src/modules/documents/drafts/draft.service.ts`, `backend/prisma/seed-primary-templates.ts`. **Endpoints:** `/documents/drafts/generate`, `/:id/regenerate`, `/:id/approve`, `/:id/download`.

### F06 Trust Accounting: PARTIALLY WORKING

| Check | Result |
|---|---|
| Deposit, fee, costs, lien, client payment | Posted, balance $0 (live and isolated) |
| Debits equal credits | $238,000 each |
| Pay from client B using client A's money | Refused |
| Three simultaneous withdrawals exceeding balance | One accepted, two refused |
| Paralegal executes a settlement | Refused (403) |
| Three-way comparison, matching and non-matching bank figure | Correct both times |
| Certify an unbalanced month | Refused |
| Same deposit and reference entered twice | **Accepted** |
| Two versions of one settlement executed | **Both paid** |
| Reversal function | **None found in trust or ledger code** |
| Second-person approval | **None; one billing user can deposit and withdraw** |

- **Live December:** bank $16,000, general ledger $925,090, clients $925,090, difference $909,090. The cause is a $909,090 test-looking deposit entered after the bank figure was certified. The page correctly says "Not Certified".
- The bank figure is typed by hand; there is no bank feed.
- The audit certificate template contains fixed details such as "Draft #4812 U.S. Bankruptcy Court Filing Fee", whatever the real data.
- **Source:** `trust.service.ts`, `ledger.service.ts`, `reconciliation.service.ts`, `ThreeWayReconciliation.jsx`.

### F07 CosmoLex: BLOCKED BY CLIENT ACCESS

| Question | Answer |
|---|---|
| Integration code implemented | Partly: approved time entries and a comparison |
| Credentials | Unavailable |
| Connection tested | No |
| Synchronization verified | No |

- Duplicate export is blocked, and entries stay unexported on failure.
- The code calls `/firms/{firmId}/time-entries/batch`. I found no official CosmoLex documentation supporting it. A [third-party listing](https://jentic.com/apis/cosmolex.com/cosmolex) describes `/timeentries` instead. **The path must be confirmed with CosmoLex**; credentials alone may not make it work.
- The Integrations page honestly shows "Not Configured". The public landing page shows "CosmoLex Bridge: Synchronized" as fixed text (`LandingPage.jsx`, about line 350). That is false.
- LegalPro's own accounting works without CosmoLex.

### F08 Communications: NOT IMPLEMENTED
- The API rejects the iPhone channel (`IPHONE_SYNC is not supported`), and the live page says "Apple Messages Sync: Unavailable (Excluded)".
- Code exists for Twilio calls and texts, Outlook email matching and billing review. Neither provider is configured, and Twilio would not capture the firm's existing iPhone numbers.
- The app is honest about this. It still does not deliver what the customer asked for.

### F09 Client Portal: VERIFIED WORKING (isolated copy)
- Client B was refused A's matter, documents, messages and file download (403 each). Client tokens fail on staff routes, and staff tokens fail on portal routes.
- Upload, download and the resulting staff task all worked.
- **Limits:** not tested on the live site. Portal access is off by default for each client. Portal passwords are kept in an encrypted file on the server's disk, so a redeploy without permanent storage could erase them.
- **Source:** `backend/src/modules/portal`. **Endpoints:** `/portal/auth/login`, `/portal/matters/*`.

### F10 Integrations: BLOCKED BY CLIENT ACCESS
Live, the 5 core integrations all show "Not Configured". The optional four showed the same in the isolated copy.

| Provider | Screen | Backend | Sign-in code | Real API calls in code | Tested |
|---|---|---|---|---|---|
| Microsoft 365 / Outlook | Yes | Yes | OAuth | Yes | No |
| OneDrive / SharePoint | Yes | Yes | OAuth | Yes | No |
| Dropbox | Yes | Yes | OAuth | Yes | No |
| Timing | Yes | Yes | Key | Yes | No |
| CosmoLex | Yes | Partial | Key | Yes, path unconfirmed | No |
| DocuSign | Yes | Yes | OAuth | Yes, demo server only | No |
| LawPay | Yes | Yes | Key | Yes | No |
| Twilio | Yes | Yes | Key | Yes | No |
| JudiciaLink | Yes | Partial | Key | Generic `/filings` call, unconfirmed | No |

No mock connection is reported as connected on the Integrations page.

## 4. Automated tests

59 of 61 test files were run against an isolated copy: **43 passed, 16 did not**. The two not run connect to the live Railway database.

Backend type-check and frontend build both pass. That does not prove the features work.

Why the 16 did not pass:
- **Needs specific existing records or files:** intake-conversion-desync, document-approval, phase3a, priority1-4 (expects the $16,000 balance), substages C and D.
- **Outdated test, code is fine:** all-modules-integration-audit (211 of 224 pass; the 9 "requireAuth" failures are wrong, the check is present).
- **Broken test setup:** substage E and trust-and-portal-e2e (incomplete database stand-ins), remediation (vault key), link-conversion-route-auth (expects an existing user), foundation (local database address).
- **Not fully explained, need follow-up:**
  - priority-documents: PI questionnaire fee basis
  - pi-document-automation: 10 pass, 6 fail on auto-drafts
  - business-modules: 31 pass, 1 fails on submitting a reconciliation
  - auth-rbac: password reset login failed. Its second failure, on deactivated users, is probably caused by the test having logged its admin out; the code does block deactivated accounts.

## 5. Security and operations

- Unauthenticated requests to matters, portal, reconciliation and probate were refused on the live site (401).
- Demo accounts cannot reach firm data (tested in isolation).
- No session renewal was found in the web app, so users are logged out when the short login expires. The code default is 15 minutes. This happened during testing.
- The whole office shares a limit of 300 requests per 15 minutes per internet address. Several staff could be locked out together.
- Live `NODE_ENV` is `development`; stricter production secret checks depend on it being `production`.
- Backup and restore scripts exist. No restore was tested.

## 6. Customer complaints

| Complaint | Class | Reason |
|---|---|---|
| PI closing statements | B. Developer is correct | Both statements are correct |
| Intake linkage | C. Both partially correct | Link and conversion work; duplicates remain |
| 16 generated files | C. Both partially correct | Files exist, but key fields are blank and they are not usable letters |
| 300 automations | C. Both partially correct | Templates exist; 289 are marked Untested |
| Trust reconciliation | C. Both partially correct | The comparison is real; live December does not balance |
| iPhone calls and texts | A. Customer is correct | Not implemented |
| Independent client portal | B. Developer is correct | Works in isolation; still needs a live demonstration |
| CosmoLex | D. External dependency | Needs access; endpoint and scope also need work |
| Outlook, Dropbox, OneDrive, Timing demonstrations | D. External dependency | Code exists, nothing connected |
| DocuSign, LawPay, JudiciaLink sandboxes | D. External dependency | Sandbox accounts needed |
| Demo access cannot change production settings | B. Developer is correct | Demo accounts were refused in isolation |
| Probate seven stages | C. Both partially correct | Stages exist; no gates or history |

## 7. Final questions

1. **How much works?** 45% by the stated method.
2. **How much is only screen or mock?** Four read-only workspaces, three mock-data pages, two false-success probate buttons, and the landing-page figures. I did not calculate a percentage.
3. **Supported developer claims:** settlement maths, statement generation, portal isolation, nine practice areas exist, accounting works without CosmoLex.
4. **Valid complaints:** iPhone capture in full; documents, reconciliation, probate and intake in part.
5. **Complaints not supported by evidence:** the closing statement calculation, and the absence of an independent portal.
6. **Blocked by credentials:** Microsoft 365, OneDrive, Dropbox, Timing, DocuSign, LawPay, Twilio. CosmoLex and JudiciaLink also need their API confirmed.
7. **Remaining work:** sections 2 and 3.
8. **Show before asking for acceptance:** the customer's three demonstrations on the deployed site, with matter IDs and steps; a balanced reconciliation; a complete, readable letter; portal isolation with two test clients; and the 16 files with real content.
9. **Ready for acceptance?** No.

## 8. How this was tested

- **Live site:** fictional entries made earlier today through the screens (matter 26-PI-0105); the later live checks were read-only.
- **Isolated copy:** source copied to a temporary folder, with an empty database on this computer. No live database connection. Raw results are in `evidence/results*.json`. Some early rows there failed because my test used a wrong address; later files correct them.
- **No application source file was changed.**
- **Not verified:** live portal, live letter approval, live Word/PDF downloads, any third-party connection, a backup restore, and whether records survive a new login in every practice area.
