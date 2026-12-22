# HEUGLY & BLUDWORTH — LEGAL MANAGEMENT SOFTWARE (FRONTEND)

Enterprise legal practice management React SPA built for **Heugly & Bludworth, PLLC**, integrating directly with the LegalPro Express/MySQL REST backend (`/api/v1`) and hosting the independent Client Portal (`/portal/login`, `/portal/dashboard`).

---

## 1. Visual Theme & Branding

- **Deep Navy (`#06244B`)**: Primary sidebar, headers, and action anchors.
- **Warm Cream (`#F5F0E5`)**: Workspace canvas and subtle section surfaces.
- **Terracotta (`#A4432B`)**: Accent highlights and secondary callouts.
- **Typography:** *Playfair Display* / *Cormorant Garamond* headings with *Inter* / *Lato* UI body.

---

## 2. Technology Stack

- **Framework:** React 18.3
- **Build Tool:** Vite 5.4 (`port: 3000`, `/api` dev proxy to `http://localhost:5000`)
- **Routing:** React Router DOM 6.26
- **Styling & Icons:** Tailwind CSS 3.4, Lucide React
- **Charts:** Recharts 2.12
- **State & API Layer:** React Contexts (`AuthContext`, `ClientContext`, `MatterContext`, `TaskContext`, `TimeContext`, `BrandingContext`) backed by `src/services/*` (`apiClient.js`, `portalService.js`, domain services). Live records persist to the MySQL/Prisma backend (not `mockStorage.js`).

---

## 3. Modules & Routes

1. **Dashboard** (`/dashboard`) — KPI overview, open tasks, workload, calendar summary.
2. **Clients & Matters** (`/clients`, `/clients/:clientId`, `/matters`, `/matters/:matterId`, `/intake`, `/documents`, `/communications`) plus **all 9 Practice Area Workspaces**:
   - Personal Injury (`/personal-injury/*`)
   - Immigration (`/immigration/*`)
   - Bankruptcy (`/bankruptcy/*`)
   - Civil Litigation (`/litigation/*`)
   - Probate & Estates (`/probate`)
   - Family Law (`/family-law`)
   - Criminal Defense (`/criminal`)
   - Appeals (`/appeals`)
   - Evictions & Landlord-Tenant (`/evictions`)
3. **Tasks & Calendar** (`/tasks/*`, `/calendar`, `/deadlines`, `/checklists`).
4. **Time Tracking, Billing & Independent Trust Accounting** (`/time/*`, `/billing`, `/billing/hours`, `/billing/expenses`, `/billing/invoices`, `/billing/payments`, `/billing/operating`, `/billing/trust`, `/billing/reconciliation`, `/billing/ledger`, `/billing/accounts`, `/billing/settlement-calculator`, `/billing/cosmolex`).
5. **Reports & Administration** (`/reports/*`, `/settings/users`, `/settings/roles`, `/settings/workflows`, `/settings/templates`, `/settings/integrations`, `/settings/branding`, `/settings/audit-logs`, `/settings/security`).
6. **Independent Client Portal** (`/portal/login`, `/portal/dashboard`) — Dedicated token session (`portalService.js`) strictly isolated per authenticated client.

---

## 4. Environment Configuration (`frontend/.env.example`)

| Variable | Description |
|---|---|
| `VITE_API_BASE_URL` | Backend REST API URL ending in `/api/v1` (e.g. `http://localhost:5000/api/v1` locally or Railway HTTPS URL in production). |
| `VITE_ENABLE_DEMO_LOGIN` | Set `false` (or omit) in production to hide one-click demo quick-login controls. |

---

## 5. Available Scripts & Local Development

### Prerequisites
- Node.js `20+` LTS & npm `9+`

```bash
cd frontend
cp .env.example .env
npm install
npm run dev      # Starts Vite on http://localhost:3000
npm run build    # Builds production bundle into frontend/dist
npm run preview  # Previews production build locally
```

---

## 6. Folder Architecture

```text
frontend/src/
├── app/            # App entry, router.jsx & providers
├── components/     # Layout (Sidebar, Topbar, AppLayout) & shared UI primitives
├── config/         # RBAC permissions & route mappings
├── context/        # Auth, Branding, Client, Matter, Task & Time contexts
├── data/           # Canonical practice areas & static statutory benchmark tables
├── features/       # Feature modules (billing, bankruptcy, clients, documents, immigration,
│                   # intake, litigation, matters, personal-injury, portal, reports,
│                   # settings, specialty-practices, tasks, time-tracking, calendar)
├── hooks/          # useAuth, usePermissions
├── services/       # apiClient.js, portalService.js, specialtyService.js & domain APIs
├── styles/         # Theme tokens & Tailwind CSS
└── utils/          # Currency, date, PDF & settlement calculation utilities
```

---

## 7. Related Documentation

- [Root Project Overview](../README.md)
- [Deployment & Environment Guide](../DEPLOYMENT.md)
- [Frontend Repair Handover Report (2026-12-22)](../docs/audits/FRONTEND_REPAIR_HANDOVER_2026-12-22.md)
