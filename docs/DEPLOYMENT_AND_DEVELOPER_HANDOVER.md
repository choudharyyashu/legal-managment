# LegalPro — Developer Handover, Schema & Deployment Documentation

## 1. Architecture & Directory Overview

- **`frontend/`**: React 18 + Vite 5 + Tailwind CSS single-page application (`src/features/`, `src/services/`, `src/context/`, `src/components/`).
- **`backend/`**: Node.js + Express + TypeScript (`src/modules/`), Prisma ORM (`prisma/schema.prisma`), MySQL 8.x/9.x database.
- **`backend/prisma/migrations/`**: 15 ordered MySQL migrations (up to `20261223163000_add_trust_accounts_bank_import_and_practice_fields`).
- **`docs/`**: Architecture notes, database schema docs, audit reports, and 300-document attorney review workbooks (`docs/document-templates/`).

---

## 2. Environment Configuration

Copy the sample environment templates before local runs or cloud deployment (never commit `.env` files with real secrets):

### Backend (`backend/.env`, based on `backend/.env.example`)
| Variable | Required In Production | Purpose |
|---|---|---|
| `NODE_ENV` | Yes (`production`) | Runtime mode |
| `PORT` | Yes (`5000`) | HTTP listen port |
| `DATABASE_URL` | Yes | `mysql://USER:PASS@HOST:PORT/DB` |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Yes | Direct `mysql2` pool & backup runner |
| `CLIENT_ORIGIN` | Yes | Comma-separated frontend URLs allowed by CORS |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Yes (min 32 chars) | Non-default HMAC secrets for auth tokens |
| `INTEGRATIONS_ENCRYPTION_KEY` | Yes (min 16 chars) | AES-256-GCM key for integration vault & MFA secret encryption |
| `MFA_ENCRYPTION_KEY` | Recommended | Dedicated key for authenticator TOTP secrets (falls back to `INTEGRATIONS_ENCRYPTION_KEY`) |
| `STORAGE_ROOT` | Recommended | Persistent volume path for drafts/documents/backups |
| `DEMO_MODE` | `false` in production | Must remain `false` on production servers |

### Frontend (`frontend/.env`, based on `frontend/.env.example`)
| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | Backend base URL ending with `/api/v1` (e.g. `https://<backend>/api/v1`) |
| `VITE_ENABLE_DEMO_LOGIN` | Set `false` (or omit) in production so one-click demo logins stay disabled |

---

## 3. Local Setup & Verification Commands

### Backend
```bash
cd backend
npm install
npx prisma migrate deploy     # Apply all 15 schema migrations safely
npx prisma generate           # Generate Prisma Client (stop running Node server first on Windows if DLL locked)
npm run db:seed:stages        # Ensure workflow stages exist on a fresh database
npm run build                 # Runs `prisma generate && tsc`
npm run start                 # Starts compiled dist/server.js (or `npm run dev` for watch mode)
```

### Frontend
```bash
cd frontend
npm install
npm run build                 # Builds production bundle to frontend/dist
npm run dev                   # Starts Vite dev server
```

### Safe Verification Commands
```bash
# Schema & TypeScript static verification
cd backend
npx prisma validate
npx tsc --noEmit

# Non-destructive mocked test suites (do not write to MySQL)
npx tsx src/tests/option2-features-mocked.test.ts
npx tsx src/tests/execute-settlement-mocked.test.ts
npx tsx src/tests/security-guards-mocked.test.ts
npx tsx src/tests/cat096-approval-mocked.test.ts
npx tsx src/tests/priority4-accounting-cosmolex.test.ts
npx tsx src/tests/all-integrations-production-ready.test.ts
npx tsx src/tests/intake-link-conversion-frontend.test.ts
```

> Full DB-backed test suites (`npm test`) require an **isolated local test MySQL database** (`legal_pro_qa_test`) — never run write tests against the live production database.

---

## 4. Production Deployment Steps (Railway + Netlify)

### A. Database & Backend (Railway)
1. Ensure MySQL database backup is taken (`npm run db:backup` in `backend/` or Railway snapshot).
2. Run migrations once against target `DATABASE_URL`:
   ```bash
   cd backend
   npx prisma migrate deploy
   ```
3. Configure Railway build & start commands:
   - **Root Directory:** `backend`
   - **Build Command:** `npm run build` (executes `prisma generate && tsc`)
   - **Start Command:** `npm run start` (`node dist/server.js`)
4. Mount a persistent volume and set `STORAGE_ROOT` so generated documents and AES-256-GCM backups persist across redeploys.
5. Verify health endpoint: `GET https://<your-backend-host>/api/v1/health`.

### B. Frontend (Netlify)
1. **Base Directory:** `frontend`
2. **Build Command:** `npm run build`
3. **Publish Directory:** `frontend/dist`
4. Set Netlify environment variable `VITE_API_BASE_URL` to `https://<your-backend-host>/api/v1` and `VITE_ENABLE_DEMO_LOGIN=false`.
5. Update `CLIENT_ORIGIN` in Railway backend env vars to include the live Netlify domain / custom domain (e.g. `https://app.utahslawyers.com`).

---

## 5. Security, Accounting & Technical Boundaries

1. **Demo Isolation:** `blockDemoSensitiveMutation` and `blockDemoFirmDataAccess` (`backend/src/middleware/auth.ts`) prevent demo sessions/accounts from viewing or modifying production integration settings or live firm records when `DEMO_MODE=false`.
2. **IOLTA Trust Accounting (Utah RPC 1.15):**
   - Double-entry GL (`1020` IOLTA Bank, `2100` Client Trust Liability, `1010` Operating Cash, `4000` Legal Fee Revenue, `5000` Expense Recovery Offset).
   - Pending deposits (`clearanceStatus = 'PENDING'`) cannot be disbursed until cleared; NSF returns and reversals append immutable audit + GL reversing entries.
   - Multi-bank trust account tracking via `TrustBankAccount` and SHA-256 deduplicated CSV bank statement matching via `/api/v1/reconciliation/import-statement`.
3. **Backups & Restore Verification:** Encrypted `.enc` backups and restore-verification drills run via `/api/v1/backups`.
4. **Pending Client / Platform Dependencies:**
   - **Third-Party Credentials:** Microsoft 365/Outlook, Dropbox, OneDrive/SharePoint, Timing, CosmoLex, DocuSign, LawPay, Twilio, and JudiciaLink require firm OAuth/API credentials configured in `/settings/integrations`.
   - **Attorney Legal Wording (`286` templates / `633` sections):** Requires licensed attorney text entry and approval using the built-in wording workflow (`docs/document-templates/LegalPro_Attorney_Review_Package.docx`).
   - **Official Govt/Court Fillable PDFs (`41` forms) & PDF Packet Merge (`99` docs):** Structured field capture and ZIP enclosure packaging (`DraftEnclosureService`) operate today; AcroForm PDF byte-filling requires supplying official blank court/USCIS PDFs and installing a PDF form library (`pdf-lib`).
   - **iPhone Native Apple Messages (`IPHONE_SYNC`):** Unsupported by Apple iOS platform APIs; Twilio handles business SMS/voice workflows.
