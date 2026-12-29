# Developer 3, Task 02: audit of the 300 document templates

Date: December 29, 2026. Commit audited: `5fe75e5`. No application code was changed.

## Result

**The software side of all 300 templates passed. The legal wording is not finished: on the live system 1 of the 286 templates that need it is approved.**

| Wording on the live system (read on December 29, 2026) | Templates |
|---|---|
| No firm wording needed | 14 |
| Wording approved (CAT-004) | 1 |
| Wording saved, waiting for an attorney to approve it | 278 |
| Shown as "Attorney wording pending" (see finding 1) | 7 |
| **Total** | **300** |

The status of each template is in `DEVELOPER_03_TASK_02_TEMPLATE_AUDIT.csv` (300 rows).

## What was checked

| Check | Result |
|---|---|
| Title, trigger and field list compared with the client's own list (`Next_Development_Instructions_and_300_Document_Automations.docx`) | 300 of 300 match (letter case and punctuation ignored) |
| Unique titles, and no two templates with the same body | Pass |
| The template's event makes one draft and one review task; a repeat makes no second draft | 300 of 300 |
| Names, dates and amounts are the matter's own (two made-up clients per template) | 300 of 300 |
| Nothing from another matter, no demo data, no raw field names | 300 of 300 |
| Word and PDF hold the same text | 300 of 300 |
| Text that contradicts the record is flagged and cannot be approved | 300 of 300 |
| A paralegal cannot approve; an attorney can, and the name, file and version are kept | 300 of 300 |
| Official government forms fill in and read back correctly | 34 PDF files, 30 templates |

These ran on a separate test database with made-up data. The regression test finished 5 of 5 and the official forms test 9 of 9. Five sample PDFs and one filled I-130 were also opened and looked at.

## How the 300 start

| Start | Templates |
|---|---|
| Automatically, from the software's own event | 31 |
| Automatically, when a record is saved | 92 |
| A person records the step on the matter | 166 |
| By date or interval; off until the firm switches it on | 11 |

So 123 start without anyone recording a step. The other 166 depend on a decision that no saved record proves, and this is by design.

## Findings

None of these puts wrong client data in a document.

1. **Seven templates can never leave "Attorney wording pending" (low).** CAT-087, 118, 147, 181, 217, 260 and 290 have only text that an attorney writes in each draft. The software refuses template wording for them (`NO_SHARED_WORDING`), yet `reviewStates` in `wording.service.ts` still reports `AWAITING_WORDING`. They look like unfinished work, but there is nothing to approve in the template. **Fixed after this audit on December 29, 2026, not yet deployed:** they now show "Attorney writes it in each draft" (status `PER_DRAFT`).
2. **The attorney's name is printed under the judge's signature line (medium).** CAT-068, 087, 226 and 260. It has no label, so it can read as the judge's name. Cause: `signatureParts` in `catalog-content.ts` adds the attorney and firm to every document that has no attorney signature.
3. **The internal code is printed on two documents (low).** CAT-143, which the client signs, and CAT-144 print their catalog code in the heading.
4. **Legal references that no attorney has confirmed (attorney to decide).** CAT-143 cites Rule 1.5(c) and CAT-144 cites Rule 1.15 of the Utah Rules of Professional Conduct. Both are marked "no firm wording needed", so the wording review will not catch them.
5. **Six form templates have no official form file (gap).** CAT-041 civil cover sheet, 042 summons, 075 and 076 subpoenas, 171 Chapter 13 plan, 250 financial declaration. The software makes a plain draft; the court's own form must be supplied or filled in separately.
6. **Eight letters end with the attorney's name but no signature line (firm to decide).** CAT-001, 010, 113, 116, 150, 180, 220 and 300.

## Needed from the firm

- An attorney's decision on the 278 saved wordings.
- For 131 templates, an attorney also writes some text in each draft. The seven in finding 1 are among them.
- Decisions on findings 4 and 6, and the court forms in finding 5.

## Not checked

- Whether the saved wording is legally correct. The tests used the text "TEST WORDING, NOT LEGAL TEXT".
- Documents printed with the wording now saved on the live system.
- Files opened in Microsoft Word itself, and the look of the other 295 documents.
- Whether the government forms are still the newest editions. The code records the last check as December 24, 2026.
- Whether the 11 date-based starts are switched on in the live system.
