# LegalPro: completed 300-row sheet and sample files

Program build 4a52f1b plus corrections to the immigration forms made on January 2, 2027, tested the same day. The corrections and the two test scripts are in the commit that holds this folder; build 4a52f1b alone does not give the same results. All people, matters and amounts are fictional.

**Matter numbers that start with 27- are in the local test database only. They are not on the live site.** The sheet, the samples and the practice area report use these numbers. To see them, compare the sample files or run the tests as described below.

The program code of "build 4a52f1b plus corrections" is commit 2c3dff0.

- `LegalPro_Catalog_300.csv`: the completed sheet. File paths in it start from this folder.
- `documents/CAT-###/`: each firm document as approved, and again after one input was changed.
- `official-forms/`: the official court and USCIS PDFs, before and after a change.
- `special/`: CAT-096 (accident date), CAT-143 ($60,000, $60,500, $60,375) and CAT-158 (creditor matrix).
- `evidence.json`, `official-forms.json`: the recorded results behind each row.

## How to read the status

- **Pass** is about the software: facts, change, earlier version, Word and PDF. It is not approval of legal wording, which has its own column.
- **CAT-202 to CAT-210** were each tested with one complete fictional case, named in the row. Other classifications and supplements of those forms were not tested as a case; the row says so.
- "TEST WORDING, NOT LEGAL TEXT" in a sample stands where the firm's approved wording will be.
- Each row says which facts come from the saved matter and which staff type when the draft is made.
- Nothing was filed, signed, paid or sent.

## Run the tests again

Use an empty local MySQL database whose name contains "test", with the migrations applied and the practice areas loaded. In `backend`:

    TEST_DATABASE_URL=... EVIDENCE_DIR=... npx tsx src/tests/document-regression-300-isolated.test.ts
    TEST_DATABASE_URL=... EVIDENCE_DIR=... npx tsx src/tests/official-forms-evidence-isolated.test.ts

Use a separate database for each.
