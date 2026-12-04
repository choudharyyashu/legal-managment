# LegalPro – Post-Migration Verification & PI Scenario B Production Draft Verification Report

**Date:** December 4, 2026  
**Repository:** `c:\Users\abc\Desktop\yashwant projects\legal-pro`  
**Target Database (Credentials Masked):** `mysql` at `zephyr.proxy.rlwy.net:18623`, database `railway`

---

## 1. Railway Migration Verification (Phase 1)

Inspected `_prisma_migrations` and `information_schema` directly on Railway MySQL:

| Migration | `finished_at` | `rolled_back_at` | `applied_steps_count` | Schema Verified |
| :--- | :--- | :--- | :---: | :--- |
| `20261204130000_add_draft_settlement_version` | `2026-12-04T08:46:48.801Z` | `null` | `1` | `document_drafts.settlement_version_id` (`varchar`, nullable), `settlement_version_number` (`int`, nullable), `idx_doc_drafts_settlement_ver` (`matter_id`, `template_id`, `settlement_version_number`) |
| `20261204133000_add_staff_invitations` | `2026-12-04T08:46:51.024Z` | `null` | `1` | `staff_invitations` table + FKs `staff_invitations_user_id_fkey` and `staff_invitations_created_by_user_id_fkey` (`users.id`) |

- `cd backend; npx prisma validate` -> **PASSED** (`EXIT_PVAL=0`)
- `cd backend; npx tsc --noEmit` -> **PASSED** (`EXIT_TSC=0`)

---

## 2. PI Matter `26-PI-0101` Records Verification (Phase 2)

- **Matter:** `26-PI-0101` (`991affee-5bf9-444c-88e2-80b1c6dd2f77`), Client: `CLI-1001` (`cd3d1dd2-ea2a-4755-9108-d13cb91ec43c`), Counsel: `Thomas Bludworth, Esq.` (`8640f71a-0142-42f4-a4c0-732537dcd9b7`).
- **Settlement Versions (Unchanged):**
  - `v23` (`eae8c781-abe6-4279-a189-d382ce2b7bda`): `$100,000` gross, `30%` (`$30,000`) fee, `$3,000` costs, `$7,000` lien -> **`$60,000` net**.
  - `v24` (`908c690f-69e0-41f3-93ea-ddff7db27db4`): `$100,000` gross, `30%` (`$30,000`) fee, `$3,000` costs, `$6,500` lien -> **`$60,500` net** (Scenario B).
  - `v25` (`d651a760-7ae9-4063-b89d-43af203f9ab7`): `$100,000` gross, `30%` (`$30,000`) fee, `$3,000` costs, `$7,000` lien -> **`$60,000` net**.
- **Posted Costs (`$3,000`, Unchanged):** `EXP-PI-001` (`$400`), `EXP-PI-002` (`$600`), `EXP-PI-003` (`$2,000`).
- **Lien Record (Unchanged):** `Intermountain Healthcare Services (IHC)` (`dafdf0c3-c468-458c-a015-fab08f140994`, asserted `$10,000`, approved `$7,000`).
- **Existing Drafts (Unchanged):** `DFT-26-0132` (`98a73c69-4293-4d5c-a6d3-526687676e11`), `DFT-26-0133` (`da98573e-2ddc-4467-b6fc-5a6ad6a2132a`), `DFT-26-0134` (`325ccd86-d343-4b8b-8bc4-b7782b48856e`) — all preserved untouched (`CAT-143`, `status: "Draft"`, `settlementVersionNumber: null`).

---

## 3. Actual Railway Database-Generated Scenario B Drafts (`v24`, `$60,500`) (Phase 3)

Generated via the production `DraftService.generateDraft` service (`DraftDataResolver` + `DraftEngine` + Prisma transaction + `createAuditLog`) bound to `v24` (`908c690f-69e0-41f3-93ea-ddff7db27db4`, `settlementVersionNumber: 24`):

1. **`CAT-143` — Settlement Disbursement Statement (`DFT-26-0138`):**
   - **Database Draft ID:** `4a1453db-3bb6-43e7-96dd-ab99b6a763ae` (`status: "Draft"`)
   - **Matter / Client:** `26-PI-0101` / `CLI-1001`
   - **Settlement Version Ref:** `settlementVersionId = 908c690f-69e0-41f3-93ea-ddff7db27db4`, `settlementVersionNumber = 24`
   - **DOCX:** `backend/storage/drafts/991affee-5bf9-444c-88e2-80b1c6dd2f77/DFT-26-0138.docx` (`1,880` B, SHA-256 `dc76cfb974cda64ed01388316325a652238c85e815501705f72a1f42d79e64fe`)
   - **PDF:** `backend/storage/drafts/991affee-5bf9-444c-88e2-80b1c6dd2f77/DFT-26-0138.pdf` (`4,990` B, SHA-256 `82d7ee0ebef998d27a433ed997d01dc44434a614d1d15974873b26544d3b4de7`)
   - **Content Verified (DOCX + PDF `pdf-parse`):** Contains `$100,000.00`, `$30,000.00`, `$3,000.00`, `$6,500.00`, and **`$60,500.00`**.

2. **`CAT-150` — PI Closing Letter & Final Recovery Summary (`DFT-26-0139`):**
   - **Database Draft ID:** `a3277ac5-f0be-423b-b8c7-6003f6144146` (`status: "Draft"`)
   - **Matter / Client:** `26-PI-0101` / `CLI-1001`
   - **Settlement Version Ref:** `settlementVersionId = 908c690f-69e0-41f3-93ea-ddff7db27db4`, `settlementVersionNumber = 24`
   - **DOCX:** `backend/storage/drafts/991affee-5bf9-444c-88e2-80b1c6dd2f77/DFT-26-0139.docx` (`1,666` B, SHA-256 `ab3c5606ef9fc9accfdcd75f80c3367ad6071fb4d40fd73c132c91a3a201a8cd`)
   - **PDF:** `backend/storage/drafts/991affee-5bf9-444c-88e2-80b1c6dd2f77/DFT-26-0139.pdf` (`3,581` B, SHA-256 `7f4678abdb1b86829343ca5e2d876e07d42a3caaea2046cdb7b733223e8fbf9c`)
   - **Content Verified (DOCX + PDF `pdf-parse`):** Contains `$100,000.00`, `$30,000.00`, `$3,000.00`, `$6,500.00`, and **`$60,500.00`**.

### Distinction: Actual Railway DB Drafts vs Local Synthetic Artifacts
- **Actual Railway DB Drafts (Live MySQL + `backend/storage/drafts/`):** `DFT-26-0138` (`CAT-143`, `v24`, `$60,500`) and `DFT-26-0139` (`CAT-150`, `v24`, `$60,500`), plus pre-existing `DFT-26-0132`..`0134` (`CAT-143`, `v25`, `$60,000`).
- **Local Synthetic Artifacts (No DB Row):** Files in `LEGALPRO_CLIENT_DEMO_EVIDENCE/PI_CLOSING_STATEMENTS/` and `LEGALPRO_CLIENT_DEMO_EVIDENCE/32_DOCUMENT_DELIVERABLES/` generated with synthetic `SYNTH-CLI-001` data.

---

## 4. Test Commands & Exit Codes (Phase 4)

| Check / Test File | Command | Scope | Exit Code |
| :--- | :--- | :--- | :---: |
| Prisma Schema Validation | `cd backend; npx prisma validate` | Schema & relations | **`0`** |
| Backend TypeScript Check | `cd backend; npx tsc --noEmit` | Full backend | **`0`** |
| CAT-143 & CAT-150 Suite | `cd backend; npx tsx src/tests/cat143-cat150-closing-statements.test.ts` | Mocked Prisma (`4/4` groups) | **`0`** |
| Remaining Fixes Suite | `cd backend; npx tsx src/tests/remaining-fixes-verification.test.ts` | Mocked Prisma (`4/4` sections) | **`0`** |

