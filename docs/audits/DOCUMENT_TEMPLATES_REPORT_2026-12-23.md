# The 300 document templates: final report (23 December 2026)

**All 300 documents are technically complete and tested with fictional data. None is legally approved.** 286 of them wait for wording that only the firm's attorney can supply. No legal wording was written, and no approval was recorded.

The code is in the working folder. It is not committed, not deployed, and the live database was not touched.

## 1. Results

| Metric | Count |
|---|---|
| Catalog entries | 300 |
| Unique codes (CAT-001 to CAT-300) | 300 |
| Technically structured templates | 300 |
| Complete data mapping | 300 |
| DOCX tested | 300 |
| PDF tested | 300 |
| Awaiting attorney wording | 286 |
| Attorney-approved | 0 |
| Blocked from approval until wording is supplied | 286 |
| Failed tests in the final run | 0 |

- "Complete data mapping" means that every field has a source and that a full set of facts leaves nothing open except wording. Of 2,599 fields, 1,643 are read from the records and 956 are typed in for each draft.
- The other 14 documents need no wording. An attorney still approves each draft.
- 633 sections need wording: 428 are the same in every matter and 205 are written for each matter.

## 2. Files for the attorney

Both are in `docs/document-templates/`.

- `LegalPro_Attorney_Review_Package.docx`: all 286 documents with purpose, required facts, signatures and consent text, and an empty box for each section that is the same in every matter. It ends with the 14 that need only a read-through.
- `LegalPro_300_Document_Inventory.xlsx`: the inventory of all 300, and review sheets with empty cells for decision, name and date.

`docs/audits/DOCUMENT_CONTENT_REQUIREMENTS.md` has the same list for developers.

## 3. The five priority documents

Each one was made with fictional data and opened in Word. Without wording, approval was refused for all five.

| Code | Wording needed from the attorney |
|---|---|
| CAT-096 Letter of representation | Statement of representation; contact with the client; preservation and disclosure requests |
| CAT-112 Medical authorization | Authorization text; expiry and right to revoke; notice on further disclosure |
| CAT-130 Settlement demand | Demand and basis of liability; release offered; consequences of no response; settlement communication label |
| CAT-145 Client settlement approval | Approval of the settlement; authorization to pay out the funds; statement that the client understands |
| CAT-250 Financial declaration | Edition and source of the official form; declaration and signature text |

## 4. Defects and fixes

| # | Defect | Fix |
|---|---|---|
| 1 | 286 documents had one general note that wording was missing | Each lists its own sections, purpose, recipient, signatures and attachments |
| 2 | An attorney had no way to supply and approve wording for a document type | Save, read, approve or reject in the software, with name, time and exact text on record |
| 3 | An uploaded template came into use at once, even where wording needs approval | It waits until the attorney approves it |
| 4 | Early template versions have no place for wording, so their documents could be approved without it | Approval is refused |
| 5 | Drafts could be made from a template version that was not published | Refused |
| 6 | A generated document could look finished before review | Every unapproved copy is marked as a draft, and eight review states are shown |
| 7 | The screen wrote an approval note in the attorney's name | Removed. Notes hold only what the attorney types |
| 8 | A request could put another name into a document, and one screen sent "Assigned Counsel" | Client, matter and attorney names come from the records only |
| 9 | Approved PDFs carried software details and a "confidential legal instrument" line | Removed |
| 10 | A lost file was replaced by a stand-in | An approved file is rebuilt only if it is identical; otherwise there is a clear error |
| 11 | A failed save left a draft record without a file | The record is removed |
| 12 | Many drafts made at the same time could fail on a duplicate number | Numbers are given out one at a time within the server |
| 13 | Some stored-document routes and the "outdated drafts" list skipped the matter access check | Every route checks access to the matter |
| 14 | Accepting a new version was not one single step | It is, and the approved version is never changed |
| 15 | CAT-143 and CAT-144 asked for facts that they never printed | The required facts match the printed text |
| 16 | The PDF's "Generated" date could be a day later than the letter's date | Both use the firm's time zone |
| 17 | Headings: short ones were not bold, an insurer's name in capitals looked like one, and some stood alone at the end of a page | Corrected |
| 18 | Staff could not correct what was typed into a returned draft | They can, as a new version. The old draft stays on record |

Downloads of drafts are now recorded with the user and the time.

## 5. Tests

**68 of 68 backend suites pass on the final code.** 66 passed in the full run. The other two passed when run alone on the same code:

- `event-driven-drafts-test-suite` waits only 50 milliseconds for an event, which was too short while the computer was busy. Its code was not changed by this work. Alone it passed four times out of four.
- `remediation-verification` cannot share a portal password file with a suite running beside it, so it was run alone from the start.

The code tested also contains the access checks that someone else added to the document and report modules on the same day.

- `document-templates-300-isolated` makes all 300 documents as DOCX and PDF and reads them back. It checks names, dates, amounts, headings and the draft mark, and that no raw field name, "undefined" or internal code is printed.
- `document-approval-workflow-isolated` has 12 checks: who may approve, version history, per-matter wording, submit and reject, approval evidence, lost files, failed saves, ethical wall and uploaded templates.
- Both use a real private database and real HTTP. "TEST WORDING, NOT LEGAL TEXT" stood in for legal text there only.
- Frontend: the production build passes. The document screens were clicked through as attorney and as paralegal in all five main states. They ran on recorded API answers, not on a live backend.
- Not run: two `railway-*` suites, because they connect to the live database.
- Not tested: PDF output through LibreOffice, and the live site.

## 6. Limits that remain

1. **Official forms:** 41 documents are based on an official court or government form. The software gathers the data for them. It does not fill in the official form itself.
2. **Attachments** are listed in 99 documents. They are not merged into the file.
3. **Typed facts:** 956 fields have no record to read from, so staff type them in each draft.
4. **Supervisors** can approve drafts under the existing roles, but not wording. The firm should confirm that it wants this.
5. **Older drafts:** live drafts made from early templates must be made again before approval.

## 7. What the attorney must do

1. Confirm, add or remove the section headings for the 286 documents. They are proposals.
2. Write the 428 sections that are the same in every matter, and approve them in the software. Start with the five priority documents.
3. Write the 205 per-matter sections in each draft when it is needed.
4. State the edition checked for each of the 41 official forms.
5. Read the 14 other documents once. In CAT-143 and CAT-144, confirm the references to Rules 1.5(c) and 1.15. That text is older than this work and was not changed.
6. Say which of the 300 documents the firm does not use.

## 8. Putting it live

No schema change and no migration are needed. The order matters:

1. Deploy the backend.
2. As a super admin, run `POST /documents/automations/publish-content` with `dryRun: true`, check the result, then run it with `dryRun: false`. Until then the live system keeps its early templates.
3. Deploy the frontend.
4. The attorney supplies and approves wording.

Files on Railway are lost when the server is replaced, unless a volume is attached. Attach one before real documents are approved.

`backend/storage/drafts` is not in `.gitignore`, and the repository is public. Drafts made on a local server that uses the live database land there and would be published with the next commit.

## 9. Files changed

**Backend** (`backend/src/modules/`)

- New: `documents/catalog/catalog-specs.ts`, `documents/catalog/wording.service.ts`
- Changed in `documents/catalog/`: `automation-catalog.service.ts`, `automation.controller.ts`, `automation.routes.ts`, `catalog-content.ts`
- Changed in `documents/drafts/`: `draft.controller.ts`, `draft.data-resolver.ts`, `draft.engine.ts`, `draft.routes.ts`, `draft.service.ts`, `draft.types.ts`, `draft.validation.ts`
- Changed elsewhere: `documents/document.routes.ts`, `documents/document.service.ts`, `documents/regeneration/regeneration.service.ts`, `templates/template.service.ts`
- Tests: two new suites (section 5). Four older ones got mock data that the new checks need: `cat096-approval-mocked`, `client-intake-corrections`, `complete-five-pi-workflows`, `remaining-fixes-verification`

**Frontend** (`frontend/src/`)

- New in `features/documents/`: `utils/documentStatus.js`, `components/StatusBadge.jsx`, `components/DocumentFields.jsx`, `components/CatalogDocumentModal.jsx`
- Changed: `features/documents/components/DraftReviewModal.jsx`, `features/documents/components/GenerateDraftModal.jsx`, `features/documents/pages/DocumentsList.jsx`, `services/documentService.js`

**API:** section 9 of `BACKEND_API_CONTRACTS_2026-12-22.md` lists every new and changed call.

## 10. Status

| | State |
|---|---|
| Technical templates | 300 of 300 |
| Content specifications ready for attorney review | 286 of 286 |
| Legal approvals | 0 of 300 |

The project is not finished until the attorney has approved the wording.
