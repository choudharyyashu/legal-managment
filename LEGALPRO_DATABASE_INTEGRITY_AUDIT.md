# LegalPro — Database & Prisma Integrity Audit (Strict Read-Only)

**Schema File:** [schema.prisma](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/prisma/schema.prisma)  
**Migrations Directory:** `backend/prisma/migrations/` (13 migration folders)  
**Live Database Verification:** Executed read-only `SHOW TABLES`, `_prisma_migrations`, and `SELECT COUNT(*)` queries against configured Railway MySQL (`task-14236`). No schema/data modifications were performed.

---

## 1. Schema & Live Table Inventory
- **Models in `schema.prisma`:** **81** (0 Prisma `enum` blocks; statuses/roles/types use `VarChar` + Zod validation).
- **Migrations applied in `_prisma_migrations`:** **13** (`20261113071216_init` through `20261204133000_add_staff_invitations`).
- **Tables in live Railway MySQL:** **82** (81 model tables + `_prisma_migrations`).
- **Key Live Row Counts (Read-Only):**
  - Core: `users: 7`, `roles: 5`, `role_permissions: 193`, `clients: 8`, `intakes: 6`, `matters: 10`, `tasks: 10`, `audit_logs: 484`, `firm_settings: 1`
  - Documents: `documents: 123`, `document_versions: 122`, `document_templates: 305`, `template_versions: 305`, `document_drafts: 139`, `document_field_mappings: 1338`
  - Financials & PI: `expenses: 3`, `pi_liens: 1`, `pi_settlement_disbursements: 1`, `pi_settlement_disbursement_versions: 25`, `trust_sub_ledgers: 1`, `trust_transactions: 1`, `three_way_reconciliations: 1`, `chart_of_accounts: 6`, `general_ledger_journals: 1`, `general_ledger_entries: 2`
  - Empty tables (`0` rows): `invoices`, `invoice_line_items`, `payment_records`, `time_entries`, `suggested_billing_captures`, `communications`, `unmatched_communications`, `calendar_events`, `staff_invitations`, `accounting_periods`, and all 8 specialty practice module tables.

---

## 2. Critical Schema vs. Migration Drift Findings
Although the live Railway database currently has 82 tables, `backend/prisma/migrations/` is **out of sync** with `schema.prisma`:
1. **`AccountingPeriod` (`accounting_periods`, `schema.prisma:1954-1969`):** Defined in `schema.prisma` and exists in live DB (`0` rows), but **no migration file creates `accounting_periods`**. A fresh `prisma migrate deploy` on a clean MySQL database would omit this table.
2. **`GeneralLedgerJournal` (`general_ledger_journals`, `schema.prisma:648-665`):** `sourceType` (`L653`), `sourceId` (`L654`), `isLocked` (`L655`), `@@unique([sourceType, sourceId])` (`L662`), and `@@index([transactionDate])` (`L663`) exist in `schema.prisma` without any migration SQL in `backend/prisma/migrations/`.
3. **Engine-Level Constraints Outside `schema.prisma`:** Migration `20261114164600_add_pi_triggers_and_constraints` defines `chk_trust_subledger_non_negative` and 5 MySQL triggers (`trg_prevent_subledger_negative_balance`, `trg_prevent_trust_overdraft`, `trg_prevent_immutable_settlement_update`, `trg_prevent_immutable_settlement_delete`, `trg_verify_settlement_matter_subledger`). Using `prisma db push` instead of migrations risks losing these database-level trust/settlement protections.

---

## 3. Data Integrity, Unique Constraint & Concurrency Findings
1. **`Client.email` (`schema.prisma:148`) — Duplicate Emails Present in Live DB:**
   - Not `@unique`, and only the 2nd column of `@@index([name, email, clientNumber])`.
   - Read-only live query confirmed **8 clients, 0 null emails, and 3 duplicate email groups** (`test@gmail.com`: 2, `testlink@example.com`: 3, `veer@gmail.com`: 2).
   - `ClientPortalService.authenticateClient` mitigates ambiguous login with `AMBIGUOUS_CLIENT_EMAIL`, but `ClientService.createClient` does not block duplicate emails.
2. **`Communication.sourceIdentifier` (`schema.prisma:1370`) — Missing `@unique` & Index:**
   - Currently `0` rows in live DB (`0` duplicates). Deduplication is enforced in application code (`findFirst` + `OAuthTokenVaultService`), which is vulnerable to concurrent ingestion races and full-table scans once populated.
3. **`TimeEntry.entryCode` (`schema.prisma:454`) — Race in `TimeService.generateEntryCode`:**
   - DB has `@unique`, but `time.service.ts:25-33` computes `count + 1` outside a transaction, risking collision errors under concurrent manual time logging.
4. **Unlinked Foreign-Key-Style Columns (No `@relation`):**
   - `RevokedToken.userId` (`L105`), `RelatedParty.createdByUserId` (`L338`), `MatterStageHistory.fromStageId` (`L387`), `Expense.receiptDocumentId` (`L516`), `DocumentDraft.settlementVersionId` (`L857`), `MedicalRecordRequest.authorizationDocumentId`/`requestDocumentId`/`followUpDocumentId` (`L973-980`), `Communication.createdById` (`L1371`), `UnmatchedCommunication.suggestedClientId`/`suggestedMatterId` (`L1392-1393`).
5. **Missing `$transaction` Wrappers in Services:**
   - `PersonalInjuryService.createSettlement` (`pi.service.ts:1258-1325`): version create + draft update not atomic.
   - `PersonalInjuryService.updateRecordRequestStatus` (`pi.service.ts:998-1024`): creates follow-up task before updating request status without transaction.
   - `LedgerService.createJournal` (`ledger.service.ts:341`): passes `prisma` instead of `$transaction` to `executePostJournal`.
   - `IntakeService.convertToClient` (`L470-512`) and `convertToMatter` (`L555-631`): create client/matter before updating `intake` without `$transaction`.
