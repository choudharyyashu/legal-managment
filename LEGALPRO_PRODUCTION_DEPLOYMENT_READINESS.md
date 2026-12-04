# LEGALPRO – PRODUCTION DEPLOYMENT READINESS

**Date:** December 4, 2026  
**Repository:** `c:\Users\abc\Desktop\yashwant projects\legal-pro`  
**Target Stack:** Railway (Node/Express Backend + MySQL 8) + Netlify (React/Vite Frontend)

---

## 1. Local vs Production Readiness Matrix

| Area | Local Status | Production Requirement (Railway / Netlify) | Action Needed |
| :--- | :--- | :--- | :--- |
| Backend TypeScript Build (`backend/dist`) | **Rebuilt & Current** (`npm run build` exit `0`) | Railway build must run `npx prisma generate && npm run build` | Configure Railway Build Command |
| Frontend Bundle (`frontend/dist`) | **Built & Current** (`vite build` exit `0`, `8.85s`) | Netlify build runs `npm run build` inside `frontend/` (`_redirects` present) | Set `VITE_API_BASE_URL` on Netlify |
| Database Migrations (`prisma migrate status`) | `13/13` applied on `railway` (`zephyr.proxy.rlwy.net:18623`) | Run `npx prisma migrate deploy` only on approved future migrations | None pending currently |
| Persistent Storage (`STORAGE_ROOT`) | Unset locally (uses `backend/storage`) | Mount Railway persistent volume (e.g. `/app/storage`) and set `STORAGE_ROOT=/app/storage` | Configure Railway Volume + Env |
| Encryption Key (`INTEGRATIONS_ENCRYPTION_KEY`) | Missing in local `backend/.env` | **Mandatory (`>= 16` chars)** in production (`env.ts:58-62` blocks startup if missing) | Set secret in Railway Env |
| Public Demo Guard | Disabled (`VITE_ENABLE_DEMO_LOGIN` unset; `DEMO_MODE` unset) | Confirm `DEMO_MODE=false` on Railway and `VITE_ENABLE_DEMO_LOGIN=false` on Netlify | Verify Prod Env Flags |
| CORS & OAuth Redirects | `CLIENT_ORIGIN` set locally | Set `CLIENT_ORIGIN=https://legal-managment.netlify.app` + `PUBLIC_BACKEND_URL=https://<railway-host>` | Set Railway Env & Provider Redirect URIs |
| Transactional Email (`SMTP_*` / M365) | Missing in local `backend/.env` | Required for Super Admin single-use invitation & Client Portal password recovery | Configure `SMTP_*` or authorize M365 |
| Telephony (`TWILIO_*`) | Missing in local `backend/.env` | Required for live incoming/outgoing firm calls & SMS + `StatusCallback` | Configure `TWILIO_*` + HTTPS `PUBLIC_BACKEND_URL` |

---

## 2. Exact Required Production Environment Variables (Names Only)

### Railway Backend Service
- **Required for Boot & Security:** `PORT`, `NODE_ENV=production`, `APP_ENVIRONMENT=production`, `DEMO_MODE=false`, `DATABASE_URL`, `JWT_ACCESS_SECRET` (>= 32 chars), `JWT_REFRESH_SECRET` (>= 32 chars), `INTEGRATIONS_ENCRYPTION_KEY` (>= 16 chars), `CLIENT_ORIGIN`, `PUBLIC_BACKEND_URL`, `FRONTEND_URL`, `STORAGE_ROOT`.
- **Required for Email (Invitations & Portal Resets):** `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (or authorized M365 Outlook).
- **Required per Connected Provider:**
  - Outlook / OneDrive: `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_MAILBOX_EMAIL`, `M365_WEBHOOK_SECRET`, `SHAREPOINT_SITE_URL`, `SHAREPOINT_DOCUMENT_LIBRARY`
  - Dropbox: `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`, `DROPBOX_ROOT_FOLDER`
  - Timing: `TIMING_API_TOKEN`, `TIMING_TEAM_ID`
  - CosmoLex: `COSMOLEX_ENV`, `COSMOLEX_API_BASE_URL`, `COSMOLEX_FIRM_ID`, `COSMOLEX_API_KEY`
  - Twilio: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`

### Netlify Frontend Site
- `VITE_API_BASE_URL=https://<your-railway-backend-domain>/api/v1`
- `VITE_ENABLE_DEMO_LOGIN=false`

*(Unused legacy variables `REDIS_URL`, `S3_ENDPOINT`, `S3_BUCKET_NAME`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` in local `backend/.env` are not referenced by `backend/src` and are not needed in Railway.)*

---

## 3. Exact Server Start / Restart Commands (When Authorized)

```powershell
# 1. Verify no stale backend process on port 5000
Get-NetTCPConnection -LocalPort 5000 -State Listen -ErrorAction SilentlyContinue

# 2. Backend build & start (local verification)
cd "C:\Users\abc\Desktop\yashwant projects\legal-pro\backend"
npx prisma generate
npm run build
npm run start

# 3. Frontend (already running on PID 14256 / 17676 port 3000; or build for Netlify)
cd "C:\Users\abc\Desktop\yashwant projects\legal-pro\frontend"
npm run build
```

---

## 4. Deployment Gate Checklist

- [ ] Code changes reviewed and committed/pushed by authorized maintainer.
- [ ] Railway volume mounted and `STORAGE_ROOT`, `INTEGRATIONS_ENCRYPTION_KEY`, `PUBLIC_BACKEND_URL`, `SMTP_*` set.
- [ ] Dusten confirms target Super Admin email address (`USR-001` update or new user) before sending single-use invitation.
- [ ] Live health probe `GET https://<railway-host>/api/v1/health` returns `200 OK` (`prismaConnection: connected`, `directConnection: connected`).
- [ ] Test credentials/OAuth verified on fictional matter before Dusten authorizes production connections.
