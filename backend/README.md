# HEUGLY & BLUDWORTH — BACKEND API SERVICE

**Firm Name:** Heugly & Bludworth, PLLC  
**Jurisdiction:** State of Utah (Utah State Bar, Third Judicial District Court)  
**Technology Stack:** Node.js 20+ LTS / TypeScript 5.6 / Express 4.21 / Prisma ORM 5.22 / MySQL 8.4 LTS  

---

## 1. Directory Structure

```text
backend/
├── prisma/
│   ├── schema.prisma         # Master Prisma schema (81 models across core, billing/trust & specialty domains)
│   └── seed.ts               # Development/reference seed script
│
├── src/
│   ├── config/               # Database singleton & Zod-validated env config
│   ├── errors/               # AppError HTTP error hierarchy
│   ├── middleware/           # Auth, RBAC permissions, Ethical Wall / matterAccess, error handling & Zod validation
│   ├── modules/              # Domain modules (routes, controllers, services, validation, types)
│   ├── scripts/              # DB backup, stage seeding & admin user utilities
│   ├── tests/                # Module, RBAC, isolation, settlement & document automation test suites
│   ├── utils/                # Logger, audit logger, formatters & calculation helpers
│   ├── app.ts                # Express app assembly & `/api/v1/*` router mounting
│   ├── server.ts             # Server entry point
│   └── test-db.ts            # Standalone DB connectivity diagnostic
│
├── .env.example              # Documented environment variables template
├── package.json              # NPM dependencies and scripts
└── tsconfig.json             # TypeScript configuration (ES2022 / NodeNext)
```

---

## 2. Mounted API Prefixes (`src/app.ts`)

All primary REST endpoints are mounted under `/api/v1`:

- **Core & Auth:** `/api/v1/auth`, `/api/v1/users`, `/api/v1/clients`, `/api/v1/matters`, `/api/v1/intakes`, `/api/v1/related-parties`, `/api/v1/tasks`, `/api/v1/calendar`, `/api/v1/workflows`
- **Documents & Templates:** `/api/v1/documents`, `/api/v1/templates`
- **Time, Billing & Independent Accounting:** `/api/v1/time`, `/api/v1/expenses`, `/api/v1/billing`, `/api/v1/trust`, `/api/v1/ledger`, `/api/v1/reconciliation`, `/api/v1/reports`
- **Practice Areas:** `/api/v1/pi`, `/api/v1/litigation`, `/api/v1/bankruptcy`, `/api/v1/immigration`, `/api/v1/probate`, `/api/v1/family-law`, `/api/v1/criminal`, `/api/v1/appeals`, `/api/v1/evictions`
- **Client Portal & Platform:** `/api/v1/portal`, `/api/v1/communications`, `/api/v1/integrations`, `/api/v1/settings`, `/api/v1/notifications`, `/api/v1/backups`

---

## 3. Available Scripts (`package.json`)

| Command | Action |
| :--- | :--- |
| `npm run dev` | Starts server in watch mode using `tsx` (`src/server.ts`). |
| `npm run build` | Compiles TypeScript source code to `dist/` using `tsc`. |
| `npm start` | Runs the compiled server from `dist/server.js`. |
| `npm run prisma:generate` | Generates `@prisma/client` from `prisma/schema.prisma`. |
| `npm run prisma:migrate` | Runs Prisma development migrations (`prisma migrate dev`). |
| `npm run prisma:deploy` | Applies pending migrations in deployment (`prisma migrate deploy`). |
| `npm run prisma:studio` | Launches Prisma Studio GUI for database inspection. |
| `npm run db:test` | Runs `src/test-db.ts` connectivity diagnostic. |
| `npm run db:backup` | Runs database backup script (`src/scripts/backup-db.ts`). |
| `npm run db:seed:stages` | Seeds canonical workflow stages (`src/scripts/seed-workflow-stages.ts`). |
| `npm run test` | Runs core DB, auth/RBAC, client, matter, and business-module test suites. |

---

## 4. Environment Configuration

Copy `.env.example` to `.env` before starting local development:

```powershell
cp .env.example .env
```

Core variables (never commit real secrets):
- `PORT`: API HTTP port (default `5000`)
- `NODE_ENV` / `APP_ENVIRONMENT`: `development` or `production`
- `DEMO_MODE`: Keep `false` in production
- `CLIENT_ORIGIN`: Allowed CORS origins (Vite `http://localhost:3000`/`5173`, Netlify domain)
- `DATABASE_URL`: MySQL connection string (`mysql://USER:PASSWORD@HOST:PORT/DATABASE`)
- `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`: HMAC secrets (min 32 characters)
- `INTEGRATIONS_ENCRYPTION_KEY`: Vault encryption key (min 16 characters)
- `STORAGE_ROOT`: Filesystem directory for generated drafts and vault uploads

---

## 5. Related Documentation

- [Database Schema Index (81 Prisma Models)](../docs/architecture/DATABASE_SCHEMA.md)
- [Root Project Overview & Setup](../README.md)
- [Deployment Guide](../DEPLOYMENT.md)
- [Backend Repair Baseline (2026-12-22)](../docs/audits/BACKEND_REPAIR_BASELINE_2026-12-22.md)
