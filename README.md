# LegalPro — Heugly & Bludworth Legal Practice Management SaaS

Full-stack legal practice management application built for **Heugly & Bludworth, PLLC** (State of Utah), covering client intake, Utah RPC 1.7 conflict screening, 9 practice areas, document automation (`CAT-001`–`CAT-300`), personal injury settlement modeling and disbursement, standalone IOLTA trust and three-way reconciliation accounting, time/expense billing, and an independent client portal.

---

## 1. Repository Layout

```text
legal-pro/
├── frontend/                   # React 18 + Vite 5 + Tailwind CSS SPA (Port 3000 dev)
├── backend/                    # Node.js 20+ / TypeScript / Express / Prisma ORM / MySQL API (Port 5000 dev)
├── docs/
│   ├── architecture/           # Database schema reference & Phase 3 architecture specs
│   ├── audits/                 # Baseline, gap audits, template/auto-draft audits & handover reports
│   ├── client-demo-pack-2026-12-24/ # Fresh 16 priority DOCX/PDFs, PI statements, recon sample & handover pack
│   ├── document-templates/     # 300-document inventory workbook & attorney review package
│   ├── historical/             # Earlier integration & verification reports
│   └── requirements/           # Compliance matrix
├── scripts/                    # Restic backup & scheduling scripts (PowerShell, Bash, systemd)
├── audit-report-2026-12-22/    # Independent verification report (Dec 22, 2026)
├── DEPLOYMENT.md               # Netlify, Railway, MySQL, storage & environment setup guide
└── README.md                   # This overview
```

---

## 2. Core Modules

- **Clients, Matters & 9 Practice Area Workspaces:**
  1. Personal Injury (`/personal-injury/*`)
  2. Immigration (`/immigration/*`)
  3. Bankruptcy (`/bankruptcy/*`)
  4. Civil Litigation (`/litigation/*`)
  5. Probate & Estates (`/probate`)
  6. Family Law (`/family-law`)
  7. Criminal Defense (`/criminal`)
  8. Appeals (`/appeals`)
  9. Evictions & Landlord-Tenant (`/evictions`)
- **Intake & Conflict Clearance:** Prospective client intake, conflict scan logging, and non-duplicative client/matter conversion or linking (`/api/v1/intakes`).
- **Document Automation:** 300-entry catalog (`CAT-001`–`CAT-300`), missing-field prerequisite checks, follow-up task generation, candidate versioning/diffing, and Word (`.docx`) / PDF generation (`/api/v1/documents`, `/api/v1/templates`).
- **Accounting & IOLTA Trust:** Independent internal Chart of Accounts, General Ledger journals, Client Trust Sub-Ledgers, Three-Way Trust Reconciliation, Operating Bank Reconciliation (Account `1010`), Invoices, Payments, and Expenses (`/api/v1/billing`, `/api/v1/trust`, `/api/v1/ledger`, `/api/v1/reconciliation`).
- **CosmoLex System Boundary:** Internal trust/accounting operates standalone without third-party credentials; CosmoLex remains external System of Record until an explicitly reconciled transition is approved.
- **Independent Client Portal:** Separate client authentication (`/portal/login`, `/portal/dashboard`), isolated matter details, document upload/download, invoice/payment history, and secure messaging (`/api/v1/portal`).

---

## 3. Quick Local Development Setup

### Prerequisites
- Node.js `20+` LTS & npm `9+`
- MySQL `8.4` LTS (or MariaDB)

### Backend (`backend/`)
```powershell
cd backend
cp .env.example .env
# Edit backend/.env with local DATABASE_URL and >=32-char JWT secrets
npm install
npm run prisma:generate
npm run prisma:migrate
npm run dev
```
Runs Express + TypeScript API on `http://localhost:5000` (health endpoint checks DB & storage connectivity).

### Frontend (`frontend/`)
```powershell
cd frontend
cp .env.example .env
# Default: VITE_API_BASE_URL=http://localhost:5000/api/v1
npm install
npm run dev
```
Runs Vite dev server on `http://localhost:3000` (proxies `/api` to `http://localhost:5000` per `frontend/vite.config.js`).

---

## 4. Documentation Index

| Document | Purpose |
|---|---|
| [DEPLOYMENT.md](DEPLOYMENT.md) | Netlify, Railway, MySQL, `STORAGE_ROOT` persistent disk, CORS & env guide |
| [frontend/README.md](frontend/README.md) | Frontend architecture, modules, scripts & API client guide |
| [backend/README.md](backend/README.md) | Backend Express/Prisma structure, mounted `/api/v1/*` routes & test scripts |
| [docs/architecture/DATABASE_SCHEMA.md](docs/architecture/DATABASE_SCHEMA.md) | Complete index of all 81 Prisma MySQL models by domain |
| [docs/audits/FRONTEND_REPAIR_HANDOVER_2026-12-22.md](docs/audits/FRONTEND_REPAIR_HANDOVER_2026-12-22.md) | Frontend repair inventory, verification status & backend API dependencies |
| [docs/audits/BACKEND_REPAIR_BASELINE_2026-12-22.md](docs/audits/BACKEND_REPAIR_BASELINE_2026-12-22.md) | Backend repair baseline & defect plan |
| [audit-report-2026-12-22/INDEPENDENT_AUDIT_REPORT.md](audit-report-2026-12-22/INDEPENDENT_AUDIT_REPORT.md) | Independent verification report (Dec 22, 2026) |
