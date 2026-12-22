# LegalPro — Deployment & Environment Configuration Guide

This document describes how the LegalPro frontend (Netlify), backend API (Railway), MySQL database, and persistent document storage are configured and deployed.

> **Security Rule:** Never store real secrets, passwords, private keys, or live `DATABASE_URL` strings in Markdown or committed `.env` files. Set secrets only in Netlify / Railway environment dashboards.

---

## 1. Architecture Overview

- **Frontend:** React + Vite SPA deployed on **Netlify** (`frontend/`), communicating with the backend via `VITE_API_BASE_URL` (suffixed with `/api/v1`).
- **Backend:** Express + TypeScript (`backend/`) compiled to `dist/server.js` via `npm run build` (`tsc`) and deployed on **Railway**.
- **Database:** **MySQL 8.4 LTS** managed via Prisma ORM (`backend/prisma/schema.prisma`, `81` models).
- **Document Storage:** Generated `.docx`/`.pdf` drafts and uploaded vault files stored on local filesystem under `STORAGE_ROOT` (requires a persistent Railway volume in cloud environments so files survive redeploys/restarts).

---

## 2. Backend Deployment (Railway + MySQL)

### Build & Start Commands
Run from `backend/`:
1. **Install & Generate Prisma Client:**
   ```bash
   npm install
   npm run prisma:generate
   ```
2. **Apply Migrations (non-destructive production migration):**
   ```bash
   npm run prisma:deploy
   ```
3. **Compile TypeScript:**
   ```bash
   npm run build
   ```
4. **Start Production Server:**
   ```bash
   npm start
   ```

### Persistent Volume
- Mount a Railway Persistent Volume (for example at `/app/storage`) and set `STORAGE_ROOT="/app/storage"` so generated DOCX/PDF files (`CAT-096`, `CAT-143`, `CAT-150`, etc.) and uploaded documents persist across restarts and deployments.

### Required Backend Environment Variables (see `backend/.env.example`)

| Variable | Purpose | Production Requirement |
|---|---|---|
| `PORT` | HTTP server port | `5000` (or Railway-assigned `PORT`) |
| `NODE_ENV` | Runtime mode | **`production`** (disables dev/demo diagnostics) |
| `APP_ENVIRONMENT` | Logical environment tag | `production` or `staging` |
| `DEMO_MODE` | Demo account toggles | **`false`** in production |
| `CLIENT_ORIGIN` | Comma-separated allowed CORS origins | Include Netlify URL (e.g. `https://<site>.netlify.app`) |
| `DATABASE_URL` | MySQL Prisma connection string | `mysql://USER:PASSWORD@HOST:PORT/DATABASE` |
| `JWT_ACCESS_SECRET` | Staff/portal JWT access signing secret | Minimum 32 random characters |
| `JWT_REFRESH_SECRET` | Refresh token signing secret | Minimum 32 random characters (distinct from access secret) |
| `JWT_ACCESS_EXPIRES_IN` | Access token TTL | e.g. `15m` |
| `JWT_REFRESH_EXPIRES_IN` | Refresh token TTL | e.g. `7d` |
| `INTEGRATIONS_ENCRYPTION_KEY` | Vault encryption key | Minimum 16 random characters (prefer 32+) |
| `STORAGE_ROOT` | Root directory for stored documents/drafts | Persistent volume mount path (e.g. `/app/storage`) |
| `PUBLIC_BACKEND_URL` | Public HTTPS URL of Railway backend | Required for webhook/OAuth callbacks |
| `OAUTH_REDIRECT_ALLOWLIST` | Allowed OAuth redirect URIs | Explicit allowlist when integrations enabled |
| `INTEGRATION_AUTO_SYNC` | Enable/disable background sync loop | `false` when third-party integrations are disconnected |

Third-party integrations (optional until client-authorized with firm credentials): `AZURE_*`, `M365_WEBHOOK_SECRET`, `SHAREPOINT_*`, `DROPBOX_*`, `TIMING_*`, `TWILIO_*`, `DOCUSIGN_*` (`DOCUSIGN_ENV="demo"`), `LAWPAY_*` (`LAWPAY_ENV="sandbox"`), `COSMOLEX_*` (`COSMOLEX_ENV="sandbox"`), `JUDICIALINK_*` (`JUDICIALINK_ENV="sandbox"`), and `SMTP_*`.

---

## 3. Frontend Deployment (Netlify)

### Build Settings (`frontend/`)
- **Base directory:** `frontend`
- **Build command:** `npm run build`
- **Publish directory:** `frontend/dist`
- **SPA Routing:** Ensure client-side React Router routes rewrite unknown paths to `/index.html` (`200`).

### Required Frontend Environment Variables (see `frontend/.env.example`)

| Variable | Purpose | Production Requirement |
|---|---|---|
| `VITE_API_BASE_URL` | Backend REST API root with `/api/v1` | `https://<railway-backend-domain>/api/v1` (must not be `localhost`) |
| `VITE_ENABLE_DEMO_LOGIN` | Controls public quick-login demo buttons | **`false`** (or omitted) in production |

---

## 4. Pre-Release Verification Checklist

1. Verify `NODE_ENV=production`, `DEMO_MODE=false`, and `VITE_ENABLE_DEMO_LOGIN=false` before exposing any deployment for client acceptance.
2. Verify `CLIENT_ORIGIN` on Railway matches the exact Netlify HTTPS origin (`https://...`) so authenticated cookies/CORS requests succeed.
3. Verify Railway `STORAGE_ROOT` volume is mounted and writable, and run `npx prisma migrate status` against target DB before starting.
4. Run `cd backend && npm run build` (`tsc`) and `cd frontend && npm run build` (`vite build`) after final code updates.
5. Execute end-to-end verification against an isolated staging/test MySQL instance — never against production financial records.
