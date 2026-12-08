# LegalPro – Railway Migration Readiness & PI Draft Preflight Report

**Date:** December 4, 2026  
**Repository:** `c:\Users\abc\Desktop\yashwant projects\legal-pro`  
**Target Database (Credentials Masked):** `mysql` at `zephyr.proxy.rlwy.net:18623`, database `railway`  
**Mode:** STRICT READ-ONLY PREFLIGHT (zero migrations, zero `db push`, zero DB writes).

---

## 1. Git Branch, Commit & Working-Tree Status

- **Branch & Upstream:** `main` -> `[origin/main]`
- **Latest Commits:** `0708e2b (HEAD -> main, origin/main, origin/HEAD) oppp`, preceded by `965fc4e uiii`.
- **Active Git Operations:** None (`MERGE_HEAD`, `REBASE_HEAD` both `False`).
- **Untracked Files in Working Tree (`git status --short`):**
  - `LEGALPRO_32_DOCUMENT_DELIVERABLE_MANIFEST.json`
  - `LEGALPRO_32_DOCUMENT_DELIVERABLE_VERIFICATION_REPORT.md`
  - `LEGALPRO_CLIENT_DELIVERY_EVIDENCE_AND_ACCEPTANCE_GAP_REPORT.md`
  - `LEGALPRO_CLIENT_DEMO_EVIDENCE/32_DOCUMENT_DELIVERABLES/` (32 DOCX/PDF files)
  - `LEGALPRO_CLIENT_DEMO_EVIDENCE/PI_CLOSING_STATEMENTS/` (8 PI DOCX/PDF files)
  - `LEGALPRO_PI_AND_32_DOCUMENT_DELIVERABLES_COMPLETION_REPORT.md`
  - `backend/src/tests/deliverables-32-and-pi-verification.test.ts`

---

## 2. Railway Migration History & Pending Migrations

- **Applied in `_prisma_migrations`:** `11` migrations, all completed cleanly (`rolled_back_at: null`, `applied_steps_count: 1`). Latest applied: `20261204110000_add_token_version_and_revoked_tokens` (`2026-12-04T05:36:29.450Z`).
- **Pending Migrations (2 Total — Executed Chronologically by `prisma migrate deploy`):**
  1. `20261204130000_add_draft_settlement_version`
     - `ALTER TABLE document_drafts ADD COLUMN settlement_version_id VARCHAR(36) NULL, ADD COLUMN settlement_version_number INT NULL;`
     - `CREATE INDEX idx_doc_drafts_settlement_ver ON document_drafts(matter_id, template_id, settlement_version_number);`
  2. `20261204133000_add_staff_invitations`
     - `CREATE TABLE staff_invitations (...)` with `token_hash` unique index, `idx_staff_invitations_user_status`, `idx_staff_invitations_expires`, and FKs to `users(id)`.

---

## 3. Schema Compatibility & Conflict Check

- `information_schema.columns` (`draftCols: []`) and `information_schema.statistics` (`draftIdx: []`) confirm `settlement_version_id`, `settlement_version_number`, and `idx_doc_drafts_settlement_ver` do **not** exist yet on `document_drafts` (no duplicate-column or duplicate-index conflict).
- `information_schema.tables` (`invTable: []`) confirms `staff_invitations` does **not** exist yet.
- Both migrations are **100% additive and backward-compatible** (nullable columns on `document_drafts`; new `staff_invitations` table; zero `DROP`, zero `UPDATE`/`DELETE` on existing data).

---

## 4. Existing PI Settlement Versions (`26-PI-0101`) & Drafts (`DFT-26-0132`..`0134`)

Read-only MySQL inspection confirmed:
- **`v23`** (`eae8c781-abe6-4279-a189-d382ce2b7bda`, `DRAFT`): `$100,000` gross, `30%` (`$30,000`) fee, `$3,000` costs, `$7,000` lien -> **`$60,000` net**.
- **`v24`** (`908c690f-69e0-41f3-93ea-ddff7db27db4`, `DRAFT`): `$100,000` gross, `30%` (`$30,000`) fee, `$3,000` costs, `$6,500` lien -> **`$60,500` net** (authoritative Scenario B version).
- **`v25`** (`d651a760-7ae9-4063-b89d-43af203f9ab7`, `DRAFT`): `$100,000` gross, `30%` (`$30,000`) fee, `$3,000` costs, `$7,000` lien -> **`$60,000` net**.
- **Existing Drafts:** `DFT-26-0132`, `DFT-26-0133`, `DFT-26-0134` (`status: "Draft"`, matter `991affee-5bf9-444c-88e2-80b1c6dd2f77`, `CAT-143`, `v25` `$60,000`) exist cleanly with valid DOCX/PDF keys and will remain untouched.
- **Scenario B Duplicate-Draft & Financial Safety:** Once `20261204130000_add_draft_settlement_version` is applied, `DraftService.generateDraft` scopes active-draft deduplication by `(matterId, templateId, settlementVersionNumber)`. Generating `CAT-143` and `CAT-150` for `v24` creates 1 active draft per template without duplicates and without mutating historical settlement, lien, cost, or trust records.

---

## 5. Local Deliverables & Manifest Verification

- Verified `LEGALPRO_32_DOCUMENT_DELIVERABLE_MANIFEST.json` (`16` catalog items / `32` validated DOCX+PDF files in `LEGALPRO_CLIENT_DEMO_EVIDENCE/32_DOCUMENT_DELIVERABLES/`) and `LEGALPRO_CLIENT_DEMO_EVIDENCE/PI_CLOSING_STATEMENTS/` (`8` validated Scenario A `v23` & Scenario B `v24` DOCX+PDF files for `CAT-143` & `CAT-150`), with SHA-256 hashes recorded in `LEGALPRO_PI_AND_32_DOCUMENT_DELIVERABLES_COMPLETION_REPORT.md`.

---

## 6. Backup Procedure & Availability

- **Configured Backup Utility:** `backend/src/scripts/backup-db.ts` (`npm run db:backup`), which validates core tables (`matters`, `clients`, `users`, `trust_sub_ledgers`, `trust_transactions`) and writes a restorable SQL dump (`mysql -h <HOST> -P <PORT> -u <USER> -p <DATABASE> < backend/backups/<BACKUP_FILE>.sql`).
- **Existing Backup Status:** Latest local backup is `backend/backups/backup-railway-2026-12-02T05-12-25-908Z.sql` (`1,206,150` bytes, `2026-12-02 10:42:25 AM`), which is **2 days old** (predates Dec 4 data/migrations). **No fresh Dec 4 backup exists yet** (not created in this read-only check).

---

## 7. Exact Migration Command & Scope

When explicitly approved (ideally right after taking a fresh backup / Railway snapshot):

```powershell
cd "C:\Users\abc\Desktop\yashwant projects\legal-pro\backend"
npx prisma migrate deploy
```

This command will execute **both** pending migrations in order:
1. `20261204130000_add_draft_settlement_version`
2. `20261204133000_add_staff_invitations`

---

## 8. Final Conclusion

**READY FOR EXPLICIT APPROVAL**

- Both pending migrations are purely additive, conflict-free, and backward-compatible with all existing Railway tables and `DFT-26-0132`..`0134` / `v23`–`v25` records.
- **Remaining Risk / Recommendation:** Take a fresh pre-migration Railway backup/snapshot (since the latest local dump is from `2026-12-02`) before approving `npx prisma migrate deploy`.
