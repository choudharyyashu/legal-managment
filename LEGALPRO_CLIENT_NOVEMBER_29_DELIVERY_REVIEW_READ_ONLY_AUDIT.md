# LegalPro — Client November 29 Delivery Review (Strict Read-Only Technical Audit)

**Repository:** `C:\Users\abc\Desktop\yashwant projects\legal-pro`  
**Client:** Dusten L. Heugly, Esq. — Heugly & Bludworth, PLLC  
**Audit Date:** December 5, 2026  
**Strict Rule:** Read-only audit only. No source code, database records, `.env` files, hosting settings, DNS records, or Git history were modified.

---

## 1. Executive Summary

The LegalPro codebase implements the core Personal Injury disbursement engine, Three-Way Trust Reconciliation engine, `CAT-001`–`CAT-300` DOCX/PDF generation pipeline, single-use Super Admin invitation architecture, and 10 external integration adapters. **However, Dusten cannot currently test these workflows on the existing Netlify deployment (`https://legal-managment.netlify.app`)** because the live Netlify bundle (`assets/index-DwoCLbcI.js`) was compiled with `VITE_API_BASE_URL=http://localhost:5000/api/v1` rather than the live Railway backend (`https://legal-case-yashvant-backend-production.up.railway.app/api/v1`). Additionally, email delivery (`MailerService`) and all 10 third-party integrations remain unconfigured pending client credentials, a role-update bug exists in `UserService` (`Role.name` vs `Role.id`), and `TrustAccount.jsx` displays hardcoded summary cards alongside the real database-backed sub-ledgers table.

**Summary Counts:**
- **Total Requirements / Areas Checked:** 12 major areas (covering 30+ sub-checks)
- **VERIFIED:** 6 (Git preflight, PI disbursement calculation & Scenarios A/B, Populated DOCX/PDF & 32 deliverables, Super Admin password rotation/tokenVersion, Domain `app.utahslawyers.com` feasibility, Hosting cost research)
- **PARTIAL:** 5 (Existing deployment reachability, Three-Way Trust Reconciliation, Separate Developer RBAC, `utahslawyers.com` config readiness, Production deployment readiness)
- **FAILED (Bug Found):** 1 (`UserService.getRolesWithPermissions` / `updateRolePermissions` `Role.name` vs `Role.id` mismatch causing `404 ROLE_NOT_FOUND`)
- **BLOCKED:** 2 (Third-party provider live OAuth/sync across all 10 integrations; Single-use invitation & password-reset email dispatch due to unconfigured `MailerService`)
- **UNVERIFIED:** 1 (Live browser end-to-end execution on Netlify against Railway backend, because Netlify currently points to `localhost:5000`)

---

## 2. Git and Repository Safety Preflight — `VERIFIED`

- **Repository Path:** `C:\Users\abc\Desktop\yashwant projects\legal-pro`
- **Branch & Upstream:** `main...origin/main`
- **Local & Remote Commit Hashes:** Both `HEAD` and `origin/main` are at `098ed4d62adc9cda70d76374814c32bbd453f12a` (`ioosssssssz`). Preceding commits: `f4fb4a1` (`ioosssssss`), `9da3a5e` (`ioosssssss`).
- **Working Tree:** Clean on tracked files; 1 untracked report (`LEGALPRO_POST_IMPLEMENTATION_VERIFICATION.md`).
- **Active Git Operations / Conflicts / Swap Files:** None (`MERGE_HEAD`, `rebase-merge`, `rebase-apply`, `CHERRY_PICK_HEAD`, `REVERT_HEAD` all `False`; `0` stashes; `0` conflict markers; `0` `.swp`/`.orig`/`.rej` files).
- **Local Listening Processes (`3000`, `5000`, `5173`, `8080`):** None running locally at audit time.

---

## 3. Existing Deployment Availability — `PARTIAL` (Frontend Disconnected from Live Backend)

| Component | URL / Evidence | Observed Behavior | Status |
|---|---|---|---|
| **Frontend (Netlify)** | `https://legal-managment.netlify.app` | Returns `HTTP 200`, serving `assets/index-DwoCLbcI.js` (`1,653,237` bytes) and SPA `_redirects` (`/* /index.html 200`). **Critical Defect:** Bundle contains `http://localhost:5000/api/v1` (`HAS_LOCALHOST5000=True`, zero `https://.../api/v1` URLs), and `/api/v1/health` returns `text/html` (`index.html`). | **FAILED / MISCONFIGURED** |
| **Backend (Railway)** | `https://legal-case-yashvant-backend-production.up.railway.app/api/v1/health` | Returns `HTTP 200` (`status: "healthy"`, `mysql 8.4.13`, `directConnection: "connected"`, `prismaConnection: "connected"`, `uptimeSeconds: 55911`). CORS allows `https://legal-managment.netlify.app`. Latest routes (`/api/v1/users/roles`, `/api/v1/notifications/feed-state`) return `401` (mounted). **Note:** Running with `server.nodeEnv: "development"`. | **VERIFIED** (Reachable, but `NODE_ENV=development`) |
| **Client Testability on Current URL** | `https://legal-managment.netlify.app` | Client **cannot** test PI, Trust, or DOCX/PDF workflows on Netlify today because browser requests fail trying to reach `localhost:5000` on the client's PC. | **UNVERIFIED (Live E2E)** |

- **Recommended Fix:** Set `VITE_API_BASE_URL=https://legal-case-yashvant-backend-production.up.railway.app/api/v1` (or `https://api.utahslawyers.com/api/v1` after custom domain setup) in Netlify Build Environment Variables and redeploy frontend after approval; set `NODE_ENV=production` and `STORAGE_ROOT` persistent volume on Railway.

---

## 4. PI Disbursement Verification — `VERIFIED` (with minor server-side note)

- **Expected vs. Observed:**
  - `PersonalInjuryService.getLiens`, `createLien`, `updateLien` (`backend/src/modules/personal-injury/pi.service.ts:1053-1149`) and `getSettlements`, `createSettlement` (`L1207-1346`, wrapped in `prisma.$transaction`) manage matter-linked liens and versioned disbursement drafts (`pi_settlement_disbursement_versions`).
  - Both `SettlementCalculator.jsx` pages (`frontend/src/features/personal-injury/pages/SettlementCalculator.jsx:97-158` and `frontend/src/features/billing/pages/SettlementCalculator.jsx:69-130`) auto-fetch `getSettlements`, `getLiens`, and `expenseService.getExpenses({ matterId })` without re-entry, excluding rejected/void/draft items.
  - `calculateSettlement` (`frontend/src/utils/settlementCalculations.js:98-162`) uses `seenExpenseIds`, `seenLienIds`, and `seenOtherIds` `Set`s to block duplicate deductions and uses integer-cent arithmetic (`resolveApprovedLienCents`, `L52-81`).
  - `ClosingStatementModal.jsx:68-97` generates `CAT-143` and `CAT-150` via `documentService.generateDraft`, and `DraftDataResolver` (`backend/src/modules/documents/drafts/draft.data-resolver.ts:541-583, 836-858`) reads DB `expenses` and `pi_liens` directly.
- **Live DB Evidence (Read-Only):**
  - `pi_liens`: `1` row (`Intermountain Healthcare Services (IHC)`, matter `26-PI-0101`, `asserted=10000`, `negotiated=7000`, `final_payoff=7000`, `status=APPROVED`).
  - `expenses`: `3` rows (`EXP-PI-001` `$400`, `EXP-PI-002` `$600`, `EXP-PI-003` `$2000` = `$3,000`, `status=Unbilled`).
  - `pi_settlement_disbursement_versions`: `25` rows, including Scenario A (`v23`/`v25`: `$100,000` gross, `30%` fee `$30,000`, `$3,000` costs, `$7,000` lien -> **`$60,000` net**) and Scenario B (`v24`: `$6,500` lien -> **`$60,500` net**), plus `DFT-26-0138` (`CAT-143`) and `DFT-26-0139` (`CAT-150`).
- **Test Evidence:** `npx tsx src/tests/settlement-acceptance-scenarios-a-b.test.ts` -> **PASS (2/2)**.
- **Minor Gap / Recommended Fix:** `PersonalInjuryService.createSettlement` (`pi.service.ts:1220-1346`) accepts `totalLitigationCosts` and `totalMedicalLiens` from the request payload rather than re-querying `expenses` and `pi_liens` server-side; recomputing/validating against DB records on save is recommended.

---

## 5. Three-Way Trust Reconciliation Verification — `PARTIAL`

- **Expected vs. Observed:**
  - `ReconciliationService.calculateLiveStatus` (`backend/src/modules/reconciliation/reconciliation.service.ts:38-106`) computes all three pillars from real DB tables:
    1. **Adjusted Bank Balance:** `bankStatementBalance + depositsInTransit - outstandingChecks` (`L77-80`).
    2. **GL Trust Liability:** `prisma.generalLedgerEntry.findMany` for accounts `[2100, 1020]` (`L47-74`), excluding Operating `1010` and setting `glDataAvailable` (`L61`) with no fallback to sub-ledgers.
    3. **Individual Client Sub-Ledgers Total:** `prisma.trustSubLedger.findMany` (`L40-41`).
  - `isBalanced` (`L83-91`) requires all three pairwise differences `<= $0.01` AND `glDataAvailable === true`, preventing false balanced results.
  - `TrustService.executeDisbursementOperation` (`trust.service.ts:235-247`) uses `SELECT ... FOR UPDATE` row locking and throws `INSUFFICIENT_TRUST_FUNDS`. MySQL triggers `trg_prevent_subledger_negative_balance` and `trg_prevent_trust_overdraft` are active in live MySQL (`SHOW TRIGGERS`).
- **Live DB Evidence (Read-Only):**
  - `trust_sub_ledgers`: `1` row (`TSL-26-FAM-0101`, `balance=16000`).
  - `trust_transactions`: `1` row (`Deposit`, `amount=16000`).
  - `general_ledger_journals`: `1` row (`GLJ-761353`, `source_type=TRUST_DEPOSIT`) with `2` `general_ledger_entries` (`2100` credit `16000`, `1020` debit `16000`).
  - `three_way_reconciliations`: `1` row (`2026-12`, all 3 pillars `16000`, `reconciliation_variance=0`, `is_balanced=1`).
- **Defects / Gaps Found:**
  1. **Hardcoded UI Summary Cards (`TrustAccount.jsx:245-263`):** Displays hardcoded `Reconciled` / `Bank ($74.2k) = Book = Sub-Ledgers` and `$142.80 Auto-remitted interest YTD (Rule 1.15)` instead of live DB metrics.
  2. **CosmoLex System-of-Record Contradiction:** `CosmoLexBridgeService.getBoundaryStatus` (`cosmolex-bridge.service.ts:52-56, 113-117`) sets `systemOfRecord: 'COSMOLEX'`, whereas `TrustAccount.jsx:186` states `"Operating autonomously... Completely independent of CosmoLex."`
  3. **Local-Only Cleared Checkboxes (`ThreeWayReconciliation.jsx:120, 260`):** Per-item uncleared checkmarks persist only in browser `localStorage`.
  4. **Missing CHECK Constraint in MySQL:** `chk_trust_subledger_non_negative` from `20261114164600_add_pi_triggers_and_constraints` is not present in `information_schema.TABLE_CONSTRAINTS` (though the two triggers enforce overdraft prevention).

---

## 6. Populated DOCX / PDF Verification — `VERIFIED`

- **Architecture:** `AutomationCatalogService` (`CAT-001`–`CAT-300`), `DraftDataResolver` (`draft.data-resolver.ts:9-1061`), `DraftEngine` (`draft.engine.ts:21-391` using `PizZip` + `Docxtemplater` with `nullGetter: () => ''`), and `DraftService` (`draft.service.ts:273-866`).
- **PDF Generation on Cloud/Railway:** `DraftEngine.convertDocxToPdf` (`L358-390`) uses LibreOffice if installed and automatically falls back to pure-JS **`PDFKit`** (`pdfkit ^0.21.0`, `renderDocxToPdfWithPdfKit`, `L247-352`). `DraftService.ensureDraftDocxBuffer` (`L746-819`) + `downloadDraft` (`L821-866`) regenerate missing DOCX/PDF files on demand if ephemeral disk storage clears.
- **Live DB & Disk Evidence:**
  - `document_templates: 305`, `document_field_mappings: 1,338`, `document_drafts: 139`, `documents: 123`.
  - `backend/storage/templates/`: `311` files; `backend/storage/drafts/`: `272` paired `.docx` and `.pdf` files (`732,335` bytes). Sample `DFT-26-0125` (`CAT-300`, matter `26-EVICT-0101`, client `CLI-1001`) has valid `PK` DOCX (`1,680` bytes, `0` unreplaced `{{...}}`) and `%PDF-` PDF (`3,623` bytes).
  - `LEGALPRO_CLIENT_DEMO_EVIDENCE/32_DOCUMENT_DELIVERABLES/` + `LEGALPRO_32_DOCUMENT_DELIVERABLE_MANIFEST.json`: All **16 `.docx`** (`PK` headers, `1,649–1,798` bytes) and **16 `.pdf`** (`%PDF` headers, `3,542–3,804` bytes) exist, are readable, and contain `0` unreplaced placeholders (generated from synthetic test inputs `SYNTH-INPUT-*`).

---

## 7. Third-Party Provider Access Matrix — `BLOCKED` (Pending Client Credentials & Authorization)

*(All 10 providers have **Implemented** backend code in `backend/src/modules/integrations/` and UI in `ExternalIntegrations.jsx`; `backend/.env` and `backend/storage/integrations_config.json` (`{}`) currently hold **zero** provider credentials, and `oauth_tokens.enc.json` does not exist.)*

| Provider | Current Status | Code Status | Required Access & Minimum Permissions / Scopes | Test Account Needed? | Function Enabled & Client Test Procedure | Blocker |
|---|---|---|---|---|---|---|
| **Microsoft 365 / Outlook** | Not Configured | Implemented (`M365GraphService`) | M365 Entra App Reg (`AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_MAILBOX_EMAIL`); scopes: `offline_access`, `User.Read`, `Mail.ReadWrite`, `Mail.Send`, `Calendars.ReadWrite` | Optional (firm or test mailbox) | Email sync, court calendar sync, transactional email fallback. Test: OAuth sign-in + `Sync Outlook Inbox Now`. | Missing Azure App Reg + OAuth sign-in |
| **Dropbox** | Not Configured | Implemented (`DropboxService`) | Dropbox App (`DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`, `DROPBOX_ROOT_FOLDER`); scopes: `account_info.read`, `files.metadata.read`, `files.content.read`, `files.content.write`, `sharing.write` | Optional (test folder) | Matter discovery folders & checksum-idempotent uploads. Test: OAuth sign-in + upload fictional matter doc. | Missing Dropbox App Key/Secret + OAuth sign-in |
| **OneDrive / SharePoint** | Not Configured | Implemented (`M365GraphService`) | Azure App Reg + `SHAREPOINT_SITE_URL` / `SHAREPOINT_DOCUMENT_LIBRARY`; scopes: `Files.ReadWrite.All`, `Sites.ReadWrite.All` | Optional (test SharePoint library) | Cloud document vault sync. Test: OAuth sign-in + `Upload Matter Documents to OneDrive`. | Missing Azure/SharePoint config + OAuth sign-in |
| **Timing** | Not Configured | Implemented (`TimingService`) | `TIMING_API_TOKEN` (+ optional `TIMING_TEAM_ID`) | No (fictional project/tag) | Desktop time-capture import into `SuggestedBillingCapture`. Test: `Import Timing Activities`. | Missing `TIMING_API_TOKEN` |
| **CosmoLex** | **Blocked** | Implemented (`CosmoLexBridgeService`) | `COSMOLEX_API_BASE_URL`, `COSMOLEX_FIRM_ID`, `COSMOLEX_API_KEY` (Partner API spec) | Yes (sandbox/test firm) | Export/transmit approved time entries & ledger reconcile (System of Record). | Missing CosmoLex Partner API URL & credentials |
| **Twilio** | Not Configured | Implemented (`IntegrationsService`, `CommunicationService`) | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` (existing firm line / test number) | Test or existing firm line | Inbound/outbound SMS & voice calls with webhook logging & billable review. | Missing Twilio SID/Token/Phone |
| **SMTP / Email** | Not Configured | Implemented (`MailerService`) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | No | Password reset & single-use Super Admin invitation dispatch. | Missing SMTP credentials (and M365 fallback) |
| **DocuSign** | Not Configured | Implemented (`SandboxProvidersService`) | `DOCUSIGN_ENV=demo`, `DOCUSIGN_INTEGRATION_KEY`, `DOCUSIGN_SECRET_KEY`, `DOCUSIGN_ACCOUNT_ID`, `DOCUSIGN_CONNECT_HMAC_KEY`; scope: `signature` | Yes (DocuSign Demo sandbox) | Sandbox e-signature envelope dispatch & Connect webhook. | Missing DocuSign Demo keys + OAuth |
| **LawPay / AffiniPay** | Not Configured | Implemented (`SandboxProvidersService`) | `LAWPAY_ENV=sandbox`, `LAWPAY_MERCHANT_ID`, `LAWPAY_PUBLIC_KEY`, `LAWPAY_SECRET_KEY` (test key; `sk_live_` blocked in sandbox) | Yes (LawPay sandbox) | Sandbox payment link/charge testing (no live charges). | Missing LawPay sandbox credentials |
| **JudiciaLink** | **Blocked** | Implemented (`SandboxProvidersService`) | `JUDICIALINK_ENV=sandbox`, `JUDICIALINK_API_KEY`, `JUDICIALINK_FIRM_CODE`, `JUDICIALINK_STAGE_URL` | Yes (Stage sandbox) | Stage e-filing package verification (production filings blocked). | Missing JudiciaLink Stage URL & credentials |

---

## 8. Netlify vs. Hostinger Technical Assessment

- **Architecture Needs:** React/Vite SPA static bundle (`frontend/dist`, `2,382` modules) + Node.js/Express TypeScript API (`backend/dist`, `pdfkit`, `docxtemplater`, `tesseract.js` OCR, background `setInterval` sync/backup daemons) + MySQL `8.4` (`82` tables) + persistent file storage (`STORAGE_ROOT` for DOCX/PDF/uploads/encrypted credential vault).
- **Is Hostinger Required?** **No.** Hostinger shared/cloud hosting does **not** natively replace Railway for a persistent Node.js API + MySQL `8.4` + persistent volume without buying a Hostinger KVM VPS and self-managing OS security patches, Nginx reverse proxy, SSL, PM2/Docker, MySQL backups, and Node runtime.
- **Can Netlify Remain?** **Yes.** Netlify is technically well-suited for the Vite React SPA (`_redirects` already configured, automatic CDN & Let's Encrypt SSL, custom domain `app.utahslawyers.com`). Moving only the frontend to Hostinger adds manual build/upload friction with no technical advantage.

---

## 9. U.S. Hosting Cost Estimate (Published USD Rates — Excludes Taxes)

*(Sources: Official published U.S. pricing for Netlify, Railway, and Hostinger as of audit research. Bandwidth/compute overages depend on actual firm traffic.)*

| Option | App / Frontend Hosting | Backend + MySQL + Storage | Promo / Initial Payment | Monthly Renewal / Ongoing Est. | Trade-Offs |
|---|---|---|---|---|---|
| **Option A (Recommended): Keep Netlify + Railway** | Netlify **Free** (`$0/mo`, 300 credits ≈ 15 GB bandwidth, hard pause if exceeded) or **Pro** (`$20/mo`, 3,000 credits, unlimited seats, auto-recharge) | Railway **Hobby** (`$5/mo` includes `$5` usage credit, max 5 GB volume) or **Pro** (`$20/mo` includes `$20` credit, up to 1 TB volume). Unit rates: `$10/GB` RAM, `$20/vCPU`, `$0.15/GB` volume, `$0.05/GB` egress. | **$5/mo** (Netlify Free + Railway Hobby) to **$40/mo** (Netlify Pro + Railway Pro) | **~$5–$15/mo** (low-traffic small firm on Hobby) or **~$40–$50/mo** (Netlify Pro + Railway Pro); `$0` migration cost | Zero migration; managed SSL, git deploys, and MySQL. Free Netlify tier pauses on credit exhaustion. |
| **Option B: Move Frontend to Hostinger Shared + Keep Railway Backend** | Hostinger Shared **Premium** (`$1.99–$2.49/mo` 48-mo prepay) or **Business** (`$2.79–$3.49/mo` 48-mo prepay) | Railway **Hobby** (`$5/mo`) or **Pro** (`$20/mo`) + usage | ~$95–$168 upfront (48-mo Hostinger prepay) + `$5–$20/mo` Railway | Hostinger renews at **$10.99–$16.99/mo** + Railway **$5–$25/mo** (**~$16–$42/mo** total) | Unnecessary multi-year lock-in and manual frontend deploys; still needs Railway for Node/MySQL. |
| **Option C: Consolidate Everything on Hostinger KVM VPS** | Hostinger **KVM 1** (`~$6.49/mo` 24-mo prepay) or **KVM 2** (`~$6.99–$7.03/mo` 24-mo prepay) | Self-managed Docker/Node + MySQL 8.4 + local SSD + off-site backups on same VPS | ~$156–$169 upfront (24-mo prepay) | Renews at **$11.99/mo (KVM 1)** or **$14.99/mo (KVM 2)** + off-site backup cost | Lowest raw renewal price, **but** requires sysadmin setup/maintenance (Nginx, SSL, MySQL backups, zero-downtime deploys). |

---

## 10. Existing Domain & Subdomain Feasibility (`utahslawyers.com`) — `VERIFIED`

- **New Domain Required?** **No.** `utahslawyers.com` can host both `app.utahslawyers.com` (frontend) and `api.utahslawyers.com` (backend) without affecting the firm's root marketing website (`utahslawyers.com`) or existing MX/email mailboxes.
- **DNS Records Required (Controlled by Firm's DNS Registrar/Host):**
  - `app.utahslawyers.com` -> `CNAME` to Netlify custom domain target (SSL issued by Netlify).
  - `api.utahslawyers.com` -> `CNAME` to Railway custom domain target (SSL issued by Railway).
  - Email authentication (if sending via SMTP from `no-reply@utahslawyers.com`): `SPF`, `DKIM`, and `DMARC` TXT records.
- **Application Config Updates Required (Upon Approval):**
  - Frontend build env: `VITE_API_BASE_URL=https://api.utahslawyers.com/api/v1`
  - Backend env: `CLIENT_ORIGIN=https://app.utahslawyers.com`, `FRONTEND_URL=https://app.utahslawyers.com`, `PUBLIC_BACKEND_URL=https://api.utahslawyers.com`, `NODE_ENV=production`
  - OAuth App Consoles (Azure / Dropbox / DocuSign): Register `https://api.utahslawyers.com/api/v1/integrations/oauth/<provider>/callback`.
  - Cookies: `refreshToken` uses `sameSite: 'strict'` + `secure: true` in production (`auth.controller.ts:10-18`), which is compatible across `app.utahslawyers.com` and `api.utahslawyers.com` (same eTLD+1).

---

## 11. Super Admin Security and Invitation Verification — `PARTIAL`

- **Live DB Evidence (`users`, `staff_invitations`, `audit_logs`):**
  - Single Super Admin account: `USR-001` (`superadmin@gmail.com`, `status=Active`, `tokenVersion=2`, `mfaEnabled=false`, `lastLoginAt=2026-12-04T13:30:17.052Z`).
  - `USER_PASSWORD_CHANGED_SELF` logged at `2026-12-04T10:58:38.919Z` (matching `tokenVersion=2`, which invalidates prior JWTs via `middleware/auth.ts:77-82` and `auth.service.ts:212-217`).
  - `staff_invitations`: `0` rows; `0` `USER_INVITATION_*` audit logs.
- **What Works:** Authenticated password change (`/users/me/change-password`), admin password reset (`/users/:id/set-password`), and `InvitationService` SHA-256 single-use token creation/validation/acceptance/revocation (`invitation.service.ts`).
- **What Is Blocked / Missing:**
  1. **Email Delivery Unconfigured:** `MailerService.isConfigured()` (`mailer.ts:42-55`) is `false` (no `SMTP_*` or M365 OAuth), so `createInvitation()` cannot email Dusten a single-use link, and `forgotPassword` cannot send reset emails.
  2. **Target Super Admin Email Confirmation:** Account currently uses `superadmin@gmail.com`; client must confirm the target firm email (e.g., Dusten's firm email) before issuing an invitation.

---

## 12. Separate Developer Account and RBAC Verification — `PARTIAL` (with `FAILED` Role-Update Bug)

- **5 Predefined Roles (`roles` / `role_permissions` / `frontend/src/config/roles.js`):** `super_admin` (66 perms), `supervisor` (41), `attorney` (35), `billing` (26), `paralegal` (25). No dedicated `developer` role exists.
- **Isolation Check:** `paralegal` is blocked from all `super_admin`-only endpoints (`user.routes.ts:32, 81, 90, 97, 104`) and lacks all financial, trust, billing, CosmoLex, user/role management, security, audit-log, and integration-manage permissions. However, `paralegal` retains `clients:view`, `matters:view`, `documents:view`, `intake:view`, `communications:view`, `portal:preview`, and `expenses:create/view`.
- **`FAILED` — `Role.name` vs `Role.id` Bug (`backend/src/modules/users/user.service.ts:484, 501`):**
  - `UserService.getRolesWithPermissions()` keys by `r.name` (`"Paralegal / Staff"`) instead of `r.id` (`"paralegal"`), and `updateRolePermissions()` queries `where: { name: roleKey }` instead of `where: { id: roleKey }`, causing `404 ROLE_NOT_FOUND` on `PUT /api/v1/users/roles/:roleKey/permissions`.

---

## 13. Production Deployment Readiness & Authorization Requirements

**Current Readiness:** **NOT READY FOR PRODUCTION CUTOVER**  
Before production deployment (after written client authorization):
1. Rebuild & deploy Netlify with `VITE_API_BASE_URL` pointing to the live HTTPS backend (not `localhost:5000`).
2. Set `NODE_ENV=production`, `INTEGRATIONS_ENCRYPTION_KEY` (`>= 32` chars), `STORAGE_ROOT` persistent volume (or S3 adapter), `CLIENT_ORIGIN`, `FRONTEND_URL`, and `PUBLIC_BACKEND_URL` on Railway.
3. Fix the `Role.id` vs `Role.name` bug in `user.service.ts` and remove hardcoded summary cards in `TrustAccount.jsx`.
4. Configure `SMTP_*` (or M365 OAuth) and obtain client credentials/authorizations for the 10 external integrations.
5. Obtain admin/client approval for Prisma migration reconciliation (`accounting_periods`, `general_ledger_journals`, `communications.source_identifier`) and cleanup of the 3 duplicate test `Client.email` groups (`test@gmail.com`, `testlink@example.com`, `veer@gmail.com`).
