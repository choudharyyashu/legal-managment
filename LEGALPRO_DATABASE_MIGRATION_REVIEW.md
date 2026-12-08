# LegalPro — Database & Migration Review (Read-Only Live Inspection)

**Date:** December 4, 2026  
**Database Target:** Railway MySQL (`82` tables, `13` migrations recorded in `_prisma_migrations`)  
**Policy:** Zero schema changes, zero `prisma db push`, zero `prisma migrate deploy`, and zero data merges were executed on Railway.

---

## 1. Live DDL Verification (`SHOW CREATE TABLE`)

Read-only inspection of live Railway MySQL confirmed:
1. **`accounting_periods` table ALREADY EXISTS in live Railway MySQL:**
   - Columns: `id`, `period_name`, `start_date`, `end_date`, `is_closed`, `closed_at`, `closed_by_user_id`, `created_at`, `updated_at`
   - Unique key: `accounting_periods_start_date_end_date_key (start_date, end_date)`
   - Live row count: `0`
2. **`general_ledger_journals` ALREADY HAS `is_locked`, `source_id`, `source_type` in live Railway MySQL:**
   - Unique key: `general_ledger_journals_source_type_source_id_key (source_type, source_id)`
   - Index: `idx_journal_transaction_date (transaction_date)`
   - Live row count: `1`

**Root Cause of Drift:** These objects exist in `schema.prisma` and in the live Railway database, but were applied outside `backend/prisma/migrations/` (likely via an earlier `db push` or manual SQL), leaving `backend/prisma/migrations/` incomplete for fresh environments.  
**Status:** **BLOCKED — ADMIN APPROVAL REQUIRED** before creating/marking a baseline reconciliation migration in `_prisma_migrations` on Railway.

---

## 2. Duplicate `Client.email` Investigation (No Automatic Merge)

Read-only query across `clients` (`8` total rows, `0` null emails) found **3 duplicate email groups**:
- `test@gmail.com`: 2 client records
- `testlink@example.com`: 3 client records
- `veer@gmail.com`: 2 client records

**Decision:** No records were merged or deleted. `ClientPortalService.authenticateClient` enforces `AMBIGUOUS_CLIENT_EMAIL` so duplicate emails cannot cause silent cross-client portal logins. Enforcing `@unique` on `clients.email` remains **BLOCKED** pending client confirmation to clean up/archive test client rows.

---

## 3. `communications.source_identifier` Constraint
- Live `communications` table currently has `0` rows (`0` duplicates).
- Adding `@unique` on `communications.source_identifier` remains **BLOCKED** pending migration approval; application-level deduplication (`findFirst` + `OAuthTokenVaultService.hasProcessedWebhookEvent`) remains active.
