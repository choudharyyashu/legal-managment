# Database integrity audit

## What was inspected

- Prisma/MySQL schema source: 98 model/enum declarations were counted as models/enums; `npx prisma validate` passed.
- Active migration directory contains 16 migrations through `20261228070000`.
- Five SQL files exist under `prisma/migrations_proposals`; files in this proposal directory are not part of the active Prisma migration chain unless separately applied.
- Database service and migration documentation were inspected at source level.

## Not verified

- No direct read-only schema introspection or `_prisma_migrations` check was performed on the live DB.
- No applied-migration parity, FK/index consistency, orphan/duplicate record, null-value, row-count or data-integrity query was run.
- Public health only confirms connection availability, not schema parity or correctness of matter/financial data.
- No DB write test, migration, restore, or reconciliation transaction was executed.
- The local handover verification pack (dated 2026-12-24) states the official `three_way_reconciliations` table had zero saved rows and awaited the firm's official bank statement/sign-off. This is a repository document claim, not a fresh DB query; the sample tie-out is not a certified live reconciliation.

## Blocking requirement

Provide read-only credentials/connection through an approved secure channel for schema inspection, plus a separate isolated test DB for suites that create fixtures. Do not paste production secrets into chat. Until then, database integrity is **NOT VERIFIED**.
