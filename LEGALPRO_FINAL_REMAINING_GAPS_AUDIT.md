# LEGALPRO – FINAL REMAINING GAPS DEEP AUDIT

**Date:** December 4, 2026 (Updated Post-Phase 1–5 Code Remediations)  
**Repository:** `c:\Users\abc\Desktop\yashwant projects\legal-pro`  
**Branch / HEAD:** `main` -> `origin/main` at `35a9520` (`ioosss`) + local verified Phase 1–5 fixes  
**Note:** All local code defects in Sections 10 & 14A below (`reviewAndRecordBilling` failed/zero-duration guard, atomic `TimeEntry` conversion, `PortalCredentialService` `STORAGE_ROOT` path, `forgotPortalPassword` `MailerService` dispatch, `ClientForm` portal toggle, OneDrive personal test/disconnect, M365 batch webhook dedup, `uiStatus` mappings, `backend/dist` rebuild, `frontend/.env.example`, and `database.ts` `DATABASE_URL` parsing) have been **fixed and verified in automated mocked/unit tests** (`phase1-4-remediation-verification.test.ts` 8/8 passed; see [LEGALPRO_COMPLETE_IMPLEMENTATION_REPORT.md](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/LEGALPRO_COMPLETE_IMPLEMENTATION_REPORT.md) and [LEGALPRO_FINAL_TEST_EVIDENCE.md](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/LEGALPRO_FINAL_TEST_EVIDENCE.md)). Remaining blockers are strictly **external credentials, Dusten's email/provider authorizations, live sandbox/carrier test runs, and production deployment**.

---

## 1. Executive Summary

Application feature implementation across LegalPro is largely built across backend and frontend, **however the system is NOT yet ready for Dusten L. Heugly's final acceptance sign-off** without closing concrete live-execution, configuration, deployment, and targeted security/correctness gaps:

- **Completed & Live-Verified (`6 / 16` requirements):** Demo account production isolation (`VITE_ENABLE_DEMO_LOGIN` disabled, backend demo blockers mounted, zero demo users in live Railway DB), Personal Injury Scenario A (`$60,000`) & Scenario B (`$60,500`) settlement statements carrying `30%` fee (`$30,000`) and `$3,000` costs without re-entry, Intake `INT-26-0001` linkage to `CLI-1001` and `26-FAM-0101`, `16` Word + `16` PDF (`32` total) generated and validated document deliverables, Three-Way Trust Reconciliation (`$16,000.00` matched across bank/GL/client sub-ledger with `$0.00` variance), and the CosmoLex `systemOfRecord: 'COSMOLEX'` boundary.
- **Blocked on Credentials / Authorization / Vendor Docs (`5 / 16`):** Outlook/M365, Dropbox, OneDrive/SharePoint, Timing, and CosmoLex all report `NOT_CONFIGURED` (`hasCredentials: false`, `oauthConnected: false`, empty `backend/storage/integrations_config.json`, missing `integrations_config.enc.json` and `oauth_tokens.enc.json`). No test accounts are configured on disk or in `.env`.
- **Partially Implemented with Live Gaps (`4 / 16`):**
  1. **Super Admin Invitation:** Code, SHA-256 single-use logic, `tokenVersion: 2` rotation, and UI exist, **but** `staff_invitations` has `0` live rows, `USR-001` is still `superadmin@gmail.com` (not Dusten's confirmed email), and `SMTP_*` / M365 are unconfigured so invitation emails cannot dispatch.
  2. **Client Portal:** Auth/matter/document/message isolation is implemented and `CLI-1001` has `portalAccessEnabled: true`, **but** `backend/storage/portal_credentials.enc.json` is absent locally, `PortalCredentialService.getVaultPath()` ignores `STORAGE_ROOT` (data loss risk on Railway volumes), `forgotPortalPassword` never sends email, and no UI toggle exposes `portalAccessEnabled` in `ClientForm.jsx`.
  3. **Calls & SMS:** Twilio webhooks (HMAC-SHA1), outbound endpoints, UI, and Apple Messages exclusion notices exist, **but** Twilio is `NOT_CONFIGURED`, `communications` has `0` live DB rows, `handleTwilioWebhookEvent` ignores failed `CallStatus`, unmatched queue rows miss `/status` callbacks, and outbound call retries lack idempotency keys.
  4. **Matter Assignment & Exactly-Once Billing:** Duplicate-guard code exists, **but** `timeEntries = 0` and `suggestedBillingCaptures = 0` in DB, **failed/zero-duration calls can still be billed** (`defaults to 6 min / 0.10h`), `Communication.sourceIdentifier` / `TimeEntry` lack DB `@unique` locks, and `convertSuggestedBilling` is non-atomic and converts dismissed items.
- **Missing Production Deployment & Build Currency (`1 / 16`):** `backend/dist/server.js` is stale (`30-Nov-26 12:09:18 PM`, pre-Dec 4 fixes), no local backend process is listening on `:5000`, `INTEGRATIONS_ENCRYPTION_KEY` / `STORAGE_ROOT` / `PUBLIC_BACKEND_URL` / `SMTP_*` are missing from `backend/.env`, `railway.json` / `netlify.toml` / `Dockerfile` / `frontend/.env.example` are absent, and live Railway/Netlify runtime deployment currency was not verified in this read-only local session.

---

## 2. Git Safety Preflight

Verified via read-only `git`, filesystem, and WMI/TCP process inspection:

| Check | Observed Result |
| :--- | :--- |
| Exact Repository Path | `c:\Users\abc\Desktop\yashwant projects\legal-pro` |
| Current Branch & Upstream | `main` tracking `origin/main` |
| Latest Local & Remote Commits | `35a9520 ioosss`, `4859756 iooss`, `3bdef68 ioo`, `f5f3d98 ioodd`, `c86d8db Complete third-party integrations, auto-sync, and UI setup guides` (`main` aligned with `origin/main` at `35a9520`) |
| Working Tree (`git status --short`) | Clean working tree (`0` staged, `0` unstaged, `0` untracked files before this audit report creation) |
| Active Merge / Rebase / Cherry-Pick / Revert | `MERGE_HEAD`: `False`, `REBASE_HEAD`: `False`, `CHERRY_PICK_HEAD`: `False`, `REVERT_HEAD`: `False` |
| Conflict Markers & Swap Files | `0` conflict markers in `backend/src` & `frontend/src`. Two residual Vim swap files found in `.git/`: `.git/.MERGE_MSG.swp`, `.git/.MERGE_MSG.swo` (no active merge) |
| Running Node Processes | `PID 14256` (`npm-cli.js run dev` started `04-Dec-26 5:27:17 PM`), `PID 17676` (`frontend/node_modules/.bin/../vite/bin/vite.js` listening on port `3000`), plus `mcp-remote` (`PID 11268`, `8932`). **No backend Node server is listening on port `5000`** |

---

## 3. Requirement-Wise Cross-Check Table

| # | Requirement | Expected Behavior | Observed Implementation | Live DB / Disk Evidence | Status | Blocker |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | Super Admin security & single-use invitation | Password rotated, old sessions invalidated, Dusten invited via single-use link to set own password | `InvitationService` (`invitation.service.ts`), `UserController`/`user.routes.ts`, `AuthController`/`auth.routes.ts`, `MailerService` (`mailer.ts`), `UserManagement.jsx`, `AcceptInvitation.jsx`, `requireAuth` `tokenVersion` check | `USR-001` (`superadmin@gmail.com`) has `tokenVersion: 2`, `status: Active`; `staff_invitations = 0`; `SMTP_*` unset; `m365` not connected | **Partial** | Email unconfigured (`SMTP_*` / M365), `0` invites issued, Dusten's firm email not confirmed on `USR-001` |
| 2 | Demo account production isolation | One-click demo accounts cannot access production integrations or firm/client data | `VITE_ENABLE_DEMO_LOGIN` disabled in `frontend/.env`; `DEMO_MODE` unset/false (`backend/src/config/env.ts`); `blockDemoFirmDataAccess` & `blockDemoSensitiveMutation` (`backend/src/middleware/auth.ts`) mounted across all firm, integration, and portal-admin routes | Zero `.test` or `demo.` users in live Railway `users` table (`7` active staff accounts only); unit-tested in `demo-isolation-and-invitation.test.ts` | **Verified Complete** | None (live Railway server currency still subject to Req #16) |
| 3 | Outlook integration (`m365`) | OAuth login, email sync/send, calendar sync, webhooks, setup guide & permissions | PKCE OAuth, `M365GraphService` email pull/send & 1:1 calendar push (`m365-graph.service.ts`), Graph webhook HMAC + scheduler renewal (`integration-sync.service.ts`), UI guide (`ExternalIntegrations.jsx`) | `status: NOT_CONFIGURED`, `hasCredentials: false`, `oauthConnected: false`; zero test credentials configured; code bugs: 1-way calendar push vs "Two-Way" UI label, webhook dedup checks `notifications[0]` only | **Blocked** | Client Entra ID app credentials + admin consent/OAuth + test account setup; minor UI/webhook bug |
| 4 | Dropbox integration (`dropbox`) | OAuth connection, folder creation, upload/download/revision handling | PKCE OAuth, `DropboxService` (`/create_folder_v2`, `/upload` revision `update`, `/list_folder`, `/download`, `/list_revisions`), UI guide (`ExternalIntegrations.jsx`) | `status: NOT_CONFIGURED`, `hasCredentials: false`, `oauthConnected: false`; minor gaps: `testConnection` skips auto-refresh, `disconnect` doesn't call upstream revoke | **Blocked** | Client Dropbox App Key/Secret + OAuth authorization + test account setup |
| 5 | OneDrive / SharePoint integration (`onedrive`) | Personal OneDrive & SharePoint site file upload, listing, download, permissions | `M365GraphService` implements both SharePoint site drive sync & personal `/me/drive` (`m365-graph.service.ts:736-862`) + `/onedrive/personal/*` routes | `status: NOT_CONFIGURED`, `hasCredentials: false`; bugs: `testConnection('onedrive')` blocks empty `siteUrl` (breaks personal OneDrive test); OAuth token stored under `m365` so `onedrive` disconnect doesn't clear it; `LEGALPRO_CLIENT_PROVIDER_AUTHORIZATION_CHECKLIST.md:34` stale | **Blocked** | Client Entra ID/SharePoint credentials + OAuth consent + 3 code/doc bugs |
| 6 | Timing integration (`timing`) | Import activities -> `SuggestedBillingCapture` -> attorney review/assign/approve -> prevent duplicates | `TimingService.importActivities`, `Timing:${extId}` `@unique` dedup, matter matcher, `convertSuggestedBilling` (`time.service.ts`), `SuggestedBilling.jsx` | `status: NOT_CONFIGURED`, `hasCredentials: false`; `suggestedBillingCaptures = 0`; minor bugs: `uiStatus` omitted in backend status summary (`CONFIGURED` displays as `Connected`), `daysBack: 7` ignored | **Blocked** | Timing Web API token (test or client) required |
| 7 | CosmoLex integration (`cosmolex`) | Partner API sync, reconciliation, strict CosmoLex financial system of record | `CosmolexBridgeService` fails closed without `COSMOLEX_API_BASE_URL` + key/firm ID (`BLOCKED_CREDENTIALS_REQUIRED`), stages local approved entries (`stageExportBatch`) | `status: NOT_CONFIGURED`, `hasCredentials: false`; no official Partner API spec or Base URL present; REST paths (`/firms/{id}/...`) speculative until Partner docs arrive | **Blocked** | Official CosmoLex Partner API approval, Base URL, and credentials from CosmoLex/Dusten |
| 8 | PI closing statements (`$60,000` and `$60,500`) | Both statements show `$60k` then `$60.5k` when lien drops `$500`, carrying `30%` fee & posted costs without re-entry | `settlement-calculator.util.ts` integer-cent engine + `PISettlementDisbursement` versioning + `DraftService` (`CAT-143`, `CAT-150`) | Live DB `26-PI-0101` (`piSettlementVersions = 25`): `v1` (`$100k` gross, `30%`/`$30k` fee, `$3k` costs, `$7k` lien -> **`$60,000`**), `v2` (`$6.5k` lien -> **`$60,500`**); all `13` Prisma migrations applied; `8` PI artifact files verified in `LEGALPRO_CLIENT_DEMO_EVIDENCE/PI_CLOSING_STATEMENTS/` | **Verified Complete** | None |
| 9 | Intake `INT-26-0001` linking | Record linking `INT-26-0001` to client `CLI-1001` and matter `26-FAM-0101` | `IntakeService` conversion flow (`intake.service.ts`) + Prisma foreign keys (`convertedClientId`, `convertedMatterId`) | Live DB verified: `INT-26-0001` (`conflictStatus: Cleared`, `convertedToClient: true`) linked to `CLI-1001` (`Johnathan Smith`) and `26-FAM-0101` (`divorce`) | **Verified Complete** | None |
| 10 | Sixteen Word and sixteen PDF deliverables | `16` Word (`.docx`) and `16` PDF (`.pdf`) generated files with test inputs | `DraftDataResolver` + `DraftEngine` (`draft.engine.ts`) + LibreOffice/PDFKit output | `32` files (`16` DOCX + `16` PDF) validated in `LEGALPRO_CLIENT_DEMO_EVIDENCE/32_DOCUMENT_DELIVERABLES/`, manifest `LEGALPRO_32_DOCUMENT_DELIVERABLE_MANIFEST.json`, `305` DB templates, `139` DB drafts | **Verified Complete** | None |
| 11 | Three-way trust reconciliation | Adjusted bank balance = GL trust balance = sum of client sub-ledgers | `ReconciliationService` (`reconciliation.service.ts`) + `ThreeWayReconciliation.jsx` | Live DB (`2026-12`): Adjusted Bank `$16,000`, GL Trust Liability `$16,000`, Client Sub-Ledgers Total `$16,000` (`TSL-26-FAM-0101`), Variance `$0`, `isBalanced: true` | **Verified Complete** | None |
| 12 | Client Portal login, upload & secure reply | Separate client login demonstrating upload + secure reply; strict Client A/B isolation | `ClientPortalService` (`portal.service.ts`), `PortalCredentialService`, `portal.routes.ts`, `ClientLogin.jsx`, `ClientPortalDashboard.jsx` | `CLI-1001` (`j.smith@example.com`) has `portalAccessEnabled: true`, **but** `portal_credentials.enc.json` does not exist on disk (`0` portal passwords provisioned locally), `0` DB `Communication` rows, **critical bugs**: `PortalCredentialService` ignores `STORAGE_ROOT`; `forgotPortalPassword` sends no email; `ClientForm.jsx` lacks enable toggle | **Partial** | Missing provisioned portal credentials on disk, `STORAGE_ROOT` path bug in `PortalCredentialService`, reset email unimplemented, `0` live upload/reply test records |
| 13 | Incoming/outgoing calls & SMS (firm iPhone / Twilio) | Incoming & outgoing call and SMS on firm iPhone number (Apple Messages sync noted inactive) | `communication.routes.ts`, `CommunicationController`, `CommunicationService` (HMAC-SHA1 webhooks), `IntegrationsService` (`sendTwilioSms`, `initiateTwilioCall`), UI Apple exclusion banners | `twilio = NOT_CONFIGURED`; `communications = 0` live DB rows; code gaps: initial `/webhook` `CallStatus` not checked (failed calls set to `Filed`); unmatched queue misses `/status`; call retry lacks idempotency key; Apple Messages not rejected in backend validation | **Partial** | Twilio credentials + firm number porting/forwarding, `https://` `PUBLIC_BACKEND_URL`, live test call/SMS execution, status/unmatched webhook bugfixes |
| 14 | Matter assignment & exactly-once billing | Matter assignment + single approved billing entry per billable activity | `CommunicationIngestionEngine`, `CommunicationService.reviewAndRecordBilling`, `TimeService.convertSuggestedBilling` / `approveTimeEntry`, `BillingService.createInvoice` | `timeEntries = 0`, `suggestedBillingCaptures = 0` live DB rows; **critical bug**: `reviewAndRecordBilling` allows billing `Delivery Failed` / `0`-min calls (defaults `6` min); missing DB `@unique` constraints on `Communication.sourceIdentifier` & `TimeEntry` source link; `convertSuggestedBilling` non-atomic & converts dismissed rows | **Partial** | Failed-call billing guard, atomic transaction/DB unique constraint fixes, `0` live DB billing demonstration records |
| 15 | Existing CosmoLex system-of-record boundary | CosmoLex stays authoritative accounting record; no unauthorized live charges/trust transfers | `CosmolexBridgeService` (`systemOfRecord: 'COSMOLEX'`), LawPay `sandbox`/test-key guard (`LIVE_PAYMENT_PROHIBITED`), DocuSign `demo` guard, JudiciaLink `sandbox` guard | `invoices = 0`, `paymentRecords = 0` in live DB; `reconcileMatterWithCosmoLex` is read-only; no silent auto-post to CosmoLex | **Verified Complete** | None |
| 16 | Production configuration & deployment evidence | Deployed Railway/Netlify config matches local source with volume persistence & production env vars | `app.ts` CORS & `trust proxy`, `database.ts` keepalive, `frontend/public/_redirects` present | `railway.json` / `railpack.json` / `nixpacks.toml` / `netlify.toml` / `Dockerfile` / `frontend/.env.example` **missing**; `backend/dist/server.js` stale (`30-Nov-26`); no local backend on `:5000`; `backend/.env` missing `INTEGRATIONS_ENCRYPTION_KEY`, `STORAGE_ROOT`, `PUBLIC_BACKEND_URL`, `SMTP_*`; unused `REDIS_URL`/`S3_*` vars; no live deployment verification in session | **Missing** | Stale `backend/dist`, missing Railway/Netlify config & prod env vars, unverified live deployed URLs |

---

## 4. Provider-Wise Integration Audit

### Vault & Storage Architecture State
- `backend/storage/integrations_config.json` = `2` bytes (`{}`).
- `backend/storage/integrations_config.enc.json` = **Does not exist**.
- `backend/storage/oauth_tokens.enc.json` = **Does not exist**.
- Encryption (`CredentialVaultService`, `backend/src/modules/integrations/credential-vault.service.ts`): AES-256-GCM (`12B` IV, auth tag, `0o600` permissions), key hashed from `INTEGRATIONS_ENCRYPTION_KEY` (production startup requires `>= 16` chars in `env.ts:58-62`; dev falls back to `${jwtAccessSecret}:hb-credential-vault-v1`).
- **Vault Gap:** `IntegrationsService.loadSavedConfigurations()` (`integrations.service.ts:68-74`) catches decryption failures with `console.warn` and falls back to `{}` instead of failing closed like `OAuthTokenVaultService`.
- **UI/Modal Bugs Found:**
  1. `IntegrationsService.getStatuses()` omits `uiStatus` on `timing`, `twilio`, `lawpay`, and `judicialink`, causing `ExternalIntegrations.jsx:418-429` to render `CONFIGURED` as `"Connected"` without API verification.
  2. Reopening `Configure` never pre-populates non-secret saved fields (`tenantId`, `clientId`, `siteUrl`, `rootFolder`), causing client-side `Test Connection` validation to fail unless re-entered.
  3. `disconnect()` (`integrations.service.ts:955-1047`) clears local vault/env only—it never revokes OAuth tokens upstream or clears `webhookSubscriptions` / `calendarMappings` / `documentMappings`.
  4. `handleOAuthCallback` (`integrations.controller.ts:174-233`) does not parse `req.query.error` / `error_description` returned by OAuth providers before throwing `OAUTH_PARAMS_MISSING`.

### A. Five Priority Providers

#### 1. Microsoft Outlook / Microsoft 365 (`m365`)
- **Classification:** `Backend Code Implemented` / `Credentials Missing` / `OAuth Not Authorized` / `Blocked by Client Authorization`
- **Minimum Scopes in Code (`m365-graph.service.ts:22-30`):** Delegated `offline_access`, `User.Read`, `Mail.Read`, `Mail.ReadWrite`, `Calendars.ReadWrite`, `Files.ReadWrite.All`, `Sites.ReadWrite.All`; app-only fallback `https://graph.microsoft.com/.default`.
- **Required Env Vars:** `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_MAILBOX_EMAIL`, `M365_WEBHOOK_SECRET`, `PUBLIC_BACKEND_URL`.
- **Fees:** Unverified (depends on firm's Microsoft 365 subscription; zero additional LegalPro surcharge).
- **Capabilities Verified:**
  - **OAuth/PKCE/Refresh:** S256 PKCE + encrypted refresh token with 60s expiry buffer + `client_credentials` fallback.
  - **Email:** `syncOutlookEmails` pulls `/users/{mailbox}/messages`, matches active matter clients, saves non-inline attachments to `Document`/`DocumentVersion`/`StorageService`, deduplicates via `internetMessageId || msg.id`, and files unmatched items to `UnmatchedCommunication`. `sendOutlookEmail` posts `/sendMail` (using `fetchWithRetry`).
  - **Calendar:** **One-way LegalPro -> Outlook only** via `/users/{mailbox}/events` with `transactionId` and 1:1 `calendarMappings`. *(Bug: `ExternalIntegrations.jsx:83` claims "Two-Way Court Hearing Calendar Sync", which does not pull changes back from Outlook.)*
  - **Webhooks:** `POST /api/v1/integrations/webhooks/m365` handles `validationToken`, `timingSafeEqual` verification of `clientState` vs `M365_WEBHOOK_SECRET`, and scheduler auto-renewal (`< 12h` expiry when `PUBLIC_BACKEND_URL` is HTTPS). *(Bug: `integrations.controller.ts:480-487` only deduplicates `notifications[0]`, skipping batch items `1..N`.)*
- **Sandboxing:** Microsoft 365 Developer Program / test tenant required for team test setup; currently `NOT_CONFIGURED`.

#### 2. Dropbox (`dropbox`)
- **Classification:** `Backend Code Implemented` / `Credentials Missing` / `OAuth Not Authorized` / `Blocked by Client Authorization`
- **Minimum Scopes in Code (`dropbox.service.ts:17`):** `account_info.read`, `files.metadata.read`, `files.content.read`, `files.content.write`, `sharing.write`.
- **Required Env Vars:** `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`, `DROPBOX_ROOT_FOLDER` (default `/Utah-Litigation-Discovery`), optional `DROPBOX_ACCESS_TOKEN` / `DROPBOX_REFRESH_TOKEN`.
- **Fees:** Unverified (depends on Dropbox plan).
- **Capabilities Verified:** PKCE `S256` OAuth (`token_access_type=offline`), idempotent folder creation (`/2/files/create_folder_v2`, `autorename: false`), revision-preserving upload (`/2/files/get_metadata` -> `/2/files/upload` with `mode: update`, `/2/files/list_revisions`), `/list_folder`, and `/download`.
- **Gaps:** `testConnection('dropbox')` checks raw token without calling `DropboxService.getValidAccessToken()` to refresh expired tokens; `disconnect` does not invoke Dropbox `/2/auth/token/revoke`.

#### 3. OneDrive / SharePoint (`onedrive`)
- **Classification:** `Backend Code Implemented (with Bugs)` / `Credentials Missing` / `OAuth Not Authorized` / `Blocked by Client Authorization`
- **Minimum Scopes in Code:** Shared `M365_DELEGATED_SCOPES` (`Files.ReadWrite.All`, `Sites.ReadWrite.All`, etc.).
- **Required Env Vars:** `SHAREPOINT_SITE_URL`, `SHAREPOINT_DOCUMENT_LIBRARY` (default `Matters-Legal-Vault`), `SHAREPOINT_TENANT_ID`/`CLIENT_ID`/`CLIENT_SECRET` (or `AZURE_*` fallback).
- **Capabilities Verified:** SharePoint site resolution (`/v1.0/sites/{host}:{path}`), document upload (`conflictBehavior=replace`), `/versions` audit, and **Personal OneDrive `/me/drive`** IS implemented (`m365-graph.service.ts:736-862`, routes `/onedrive/personal/*`).
- **Bugs Found:**
  1. `testConnection('onedrive')` (`integrations.service.ts:858-865`) returns `NOT_CONFIGURED` if `siteUrl` is blank, breaking Personal OneDrive tests despite UI helper text (`"Leave empty to use personal OneDrive"`).
  2. `startOAuth('onedrive')` / `handleOAuthCallback('onedrive')` save tokens under `providerId: 'm365'`; `disconnect('onedrive')` clears `'onedrive'` only, leaving `onedrive` still `Connected` if `m365` remains connected.
  3. `M365GraphService.getValidAccessToken()` falls back to app-only `client_credentials`, which fails on `/me/drive`.
  4. `LEGALPRO_CLIENT_PROVIDER_AUTHORIZATION_CHECKLIST.md:34` inaccurately states `/me/drive` is unimplemented.

#### 4. Timing (`timing`)
- **Classification:** `Backend Code Implemented` / `Credentials Missing` / `Blocked by Client Authorization (Token Needed)`
- **Minimum Permissions:** Timing Web API Bearer read access to `https://web.timingapp.com/api/v1/time-entries`.
- **Required Env Vars:** `TIMING_API_TOKEN`, optional `TIMING_TEAM_ID` (stored/masked, not sent in query).
- **Fees:** Unverified (depends on Timing Pro/Connect plan).
- **Capabilities Verified:** Pulls via manual import or 15-min scheduler into `SuggestedBillingCapture` (`isConverted: false`), deduplicates by `@unique` `sourceIdentifier = timing:<id>`, rounds to 6-min increments (`0.1h`), requires explicit matter assignment + approval via `TimeService.convertSuggestedBilling`.
- **Gaps:** `TIMING_TEAM_ID` unused in API request; manual `ExternalIntegrations.jsx` passes `daysBack: 7` which backend ignores; `uiStatus` omitted in `getStatuses()`.

#### 5. CosmoLex (`cosmolex`)
- **Classification:** `Blocked by Official Provider Documentation` / `Credentials Missing` / `Blocked by Client Authorization`
- **Required Env Vars:** `COSMOLEX_API_BASE_URL`, `COSMOLEX_FIRM_ID`, `COSMOLEX_API_KEY`, `COSMOLEX_ENV`.
- **Fees:** Unverified (CosmoLex Partner API tier/terms unverified—must be confirmed with CosmoLex Support).
- **Boundary Verification:** `CosmolexBridgeService` enforces `systemOfRecord: 'COSMOLEX'`. Refuses live transmission (`BLOCKED_CREDENTIALS_REQUIRED`) whenever Base URL/Firm ID/API Key are absent or upstream rejects `401/403` (`BLOCKED_PROVIDER_APPROVAL`). `reconcileMatterWithCosmoLex` performs read-only comparison without mutating trust balances. `stageExportBatch` only marks `Approved` time entries after checking `!exportedToCosmolex` (`409` guard).
- **Gap:** Exact Partner API URL paths (`/firms/{firmId}/...`) are unverified against official CosmoLex documentation; `BillableHours.jsx:56` stages locally (`/export-batch`) without calling `/transmit-batch`.

### B. Related Integrations Summary
| Provider | Classification | Key Guards & Gaps |
| :--- | :--- | :--- |
| **Twilio** (`twilio`) | `Backend Code Implemented` / `Credentials Missing` | Outbound SMS & Call + HMAC-SHA1 webhooks implemented; `testConnection` hits `api.twilio.com`; missing `uiStatus`; `sendTwilioSms` lacks `fetchWithRetry`; `initiateTwilioCall` retry lacks idempotency key |
| **DocuSign** (`docusign`) | `Sandbox-Guarded` / `Credentials Missing` | Forces `demo.docusign.net` (`403 DOCUSIGN_SANDBOX_REQUIRED` in prod); Connect webhook HMAC-SHA256 + `OAuthTokenVaultService` dedup + downloads signed PDF; `testConnection` is local format-only |
| **LawPay** (`lawpay`) | `Sandbox-Guarded` / `Credentials Missing` | Rejects `sk_live_` & `LAWPAY_ENV=production` (`403 LIVE_PAYMENT_PROHIBITED`); webhook verifies HMAC-SHA256 + updates `Invoice` atomically; auth header inconsistency (`Bearer` vs `Basic` across helper methods); `testConnection` lacks `sk_live_` rejection |
| **JudiciaLink** (`judicialink`) | `Blocked` / `Sandbox-Guarded` | Requires `JUDICIALINK_STAGE_URL`, `API_KEY`, `FIRM_CODE`; blocks `production`; `testConnection` checks key length >= 8 locally without probing URL |

---

## 5. Client Portal – End-to-End Gap Audit

Verified across `backend/src/modules/portal/*`, `backend/src/modules/documents/storage/storage.service.ts`, `frontend/src/features/portal/*`, and live Railway DB/disk state:

1. **Client Login Possibility:** Code supports separate login via `POST /api/v1/portal/auth/login` (`ClientLogin.jsx` -> `ClientPortalService.authenticateClient`), checking active `Client` + `portalAccessEnabled` + bcrypt 12-round credential + 5-attempt lockout, issuing 1h `role: 'client'` JWT. **However**, `backend/storage/portal_credentials.enc.json` does **not** exist on disk right now, so `CLI-1001` has **zero provisioned password on this host**. *(Also `Client.email` is not `@unique` in `schema.prisma:148`, making multi-client same-email lookup non-deterministic.)*
2. **Authorized Matters Only:** `getAuthorizedMatters` & `verifyMatterOwnership` enforce `matter.clientId === clientId` and `status !== 'Archived'`; cross-client access throws `403 CROSS_CLIENT_ACCESS_DENIED`. Staff JWTs are rejected (`403 CLIENT_ROLE_REQUIRED`) and client JWTs are rejected on staff routes (`403 STAFF_ROLE_REQUIRED`).
3. **Client Upload:** `POST /api/v1/portal/matters/:matterId/documents` (`portalUpload` memoryStorage, `25 MB` max, extension filter `.pdf/.doc/.docx/.png/.jpg/.jpeg/.txt`) verifies ownership, writes `vault/<matterId>/<docCode>/v1.0_<name>` via `StorageService`, creates non-privileged `Document` + `DocumentVersion` + attorney review `Task` + rollback on DB error. *(Magic-byte MIME inspection and `OcrService` are omitted.)*
4. **Firm View:** Uploaded documents store `isPrivileged: false` in `documents` / `document_versions` and appear in staff matter documents (`GET /api/v1/documents`) and review tasks.
5. **Firm Secure Reply & Client View:** Firm replies sent with `type !== 'Internal Note'` and `direction !== 'INTERNAL'` are returned by `GET /portal/matters/:matterId/messages`. Internal staff notes (`Internal Note` / `INTERNAL`) are explicitly filtered out (`portal.service.ts:575-577`). Client submissions log `direction: 'INBOUND'`, `status: 'UNREAD'`, plus a `High`-priority attorney `Task`. Live DB currently shows `communications = 0` rows.
6. **File Survival Across Restarts (`STORAGE_ROOT` Bug):**
   - `StorageService` honors `process.env.STORAGE_ROOT` so uploaded document binaries survive container restarts if Railway mounts a persistent volume to `STORAGE_ROOT`.
   - **CRITICAL BUG:** `PortalCredentialService.getVaultPath()` (`backend/src/modules/portal/portal-credential.service.ts:30-41`) **ignores `process.env.STORAGE_ROOT`** and resolves relative to `process.cwd()/backend/storage` or `process.cwd()/storage`. On Railway with a volume mounted at `STORAGE_ROOT` outside `cwd`, client passwords in `portal_credentials.enc.json` would write to ephemeral container storage and be wiped on restart/redeploy.
7. **Client A vs Client B Isolation:** Confirmed enforced on every route using JWT-bound `req.user.id = liveClient.id` + `verifyMatterOwnership` (`matter.clientId === clientId`) + `clientId` filter on documents, invoices, payments, and signing.
8. **Provisioning & Password Reset UI/Email Gaps:**
   - `ClientForm.jsx` / `ClientsList.jsx` expose **no UI toggle** for `portalAccessEnabled` (defaults to `false`), and `ClientDetails.jsx:257,318` hides `"Portal Access"` provisioning unless `portalAccessEnabled` is already `true`.
   - `ClientPortalService.forgotPortalPassword` (`portal.service.ts:162-203`) logs a `PORTAL_PASSWORD_RESET` JWT audit entry but **never calls `MailerService`**, leaving clients in production with no way to receive their reset token.

---

## 6. Calls, SMS, Matter Assignment & Billing Audit

Inspected across `backend/src/modules/communications/*`, `integrations.*`, `time.service.ts`, `schema.prisma`, `CommunicationsList.jsx`, `TextMessageThreadModal.jsx`, `UnmatchedCommunicationsQueue.jsx`, and `SuggestedBilling.jsx`:

1. **Firm iPhone / Twilio Config & Apple Exclusion:**
   - `twilio` is `NOT_CONFIGURED` (`TWILIO_*` missing from `backend/.env` and `backend/storage/integrations_config.json`). `DEFAULT_FIRM_BRANDING.primaryPhone` is a placeholder `(801) 555-0100`. No carrier/iPhone bridge exists—using Dusten's firm iPhone number requires hosting/porting or verified caller ID / call forwarding in Twilio.
   - **Apple Messages / iMessage Exclusion:** Explicitly documented as **unavailable/excluded** in `AppleSyncLimitationsPanel` (`UnmatchedCommunicationsQueue.jsx:23-74`), `TextMessageThreadModal.jsx:92-97`, and `SuggestedBilling.jsx:503-510`. **Backend Gap:** `communication-ingestion.ts:7` still lists `'IPHONE_SYNC'` in TypeScript channel union types and `/communications/ingest` lacks Zod schema rejection for `IPHONE_SYNC`.
2. **Webhook Security & `StatusCallback`:**
   - `/api/v1/communications/webhooks/twilio/sms`, `/voice`, `/status` enforce `verifyTwilioSignature` (`HMAC-SHA1` + `timingSafeEqual`), failing closed if `TWILIO_AUTH_TOKEN` is unset. `app.set('trust proxy', 1)` (`app.ts:57`) supports reverse-proxy HTTPS URL reconstruction.
   - Outbound `sendTwilioSms` & `initiateTwilioCall` attach `StatusCallback` (`${PUBLIC_BACKEND_URL}/api/v1/communications/webhooks/twilio/status`) **only when `PUBLIC_BACKEND_URL` starts with `https://`**. Currently `PUBLIC_BACKEND_URL` is unset, so outbound calls/SMS would not receive live duration/status callbacks.
3. **Call Status, Duration & Outbound Reliability Gaps:**
   - `handleTwilioWebhookEvent` does not check `body.CallStatus`; `ingestCommunication` hardcodes `status: 'Filed'` even on `failed`/`busy`/`no-answer`/`canceled` webhooks.
   - `handleTwilioStatusWebhook` updates `Communication` (`Filed` vs `Delivery Failed`, `durationMinutes = Math.ceil(CallDuration/60)`) **only** when already matched in `communications`; it never updates `unmatched_communications` (`[EXT_MSG_ID:${sid}]`), and does not map `canceled`.
   - `IntegrationsController` immediately persists queued outbound calls/SMS as `status: 'Filed'`, and `initiateTwilioCall` uses `fetchWithRetry` (`up to 2 retries`) on non-idempotent `POST /Calls.json` without an idempotency key.
4. **Matter Assignment & Unmatched Queue:** `evaluateMatterMatch` matches exact lowercase email or last-7-digit client phone across `Active` matters (`EXACT_MATCH` files directly; `AMBIGUOUS`/`UNMATCHED` queue to `UnmatchedCommunication`). Manual `matchCommunication` enforces `targetMatter.clientId === target.clientId` (`400 CLIENT_MATTER_MISMATCH`).
5. **CRITICAL Billing & Concurrency Gaps (Questions 6–9):**
   - **Failed Calls Can Be Billed:** `CommunicationService.reviewAndRecordBilling` (`communication.service.ts:483-581`) never checks `comm.status !== 'Delivery Failed'` or non-zero call duration—it resets status to `Filed` and defaults duration to `6` minutes (`0.10h`), and `CommunicationsList.jsx:384-388` renders `Bill (0.10h)` on failed rows.
   - **Non-Atomic Duplicate Guards & Missing DB Constraints:** `Communication.sourceIdentifier` has **no `@unique`** in `schema.prisma:1370`; `TimeEntry` has **no unique foreign key or source-ref column** linking to `Communication` (relies on non-atomic substring search `description.contains('[COMM_REF:...]')`).
   - **SuggestedBilling Gaps (`time.service.ts:284-318`):** `convertSuggestedBilling` is non-transactional (raceable under concurrent clicks), does not block `isDismissed === true`, and omits `suggested.detectedRate` when calling `createTimeEntry`. *(Calls/SMS bill via `reviewAndRecordBilling` -> `TimeEntry` `Submitted`; Timing uses `SuggestedBillingCapture` -> `TimeEntry`.)*
6. **Live Database Evidence (`0` Execution Records):** `communications = 0`, `unmatched_communications = 0`, `suggested_billing_captures = 0`, `time_entries = 0`. Zero records indicate absence of live execution/test runs on Railway DB, separate from the code defects documented above.

---

## 7. Super Admin Invitation Audit

- **Database Schema & Migrations:** `StaffInvitation` (`backend/prisma/schema.prisma:81-99`) and `User.tokenVersion` (`L26`) exist in schema, generated Prisma client, and applied migrations (`20261204110000` & `20261204133000`; Railway `prisma migrate status` reports all `13` migrations applied / up to date).
- **Cryptographic Guarantees (`backend/src/modules/auth/invitation.service.ts`):**
  1. **Generation:** Restricted to `requireRole(['super_admin'])` + `requirePermission('users:manage')` on `POST /api/v1/users/:id/invitations`. Binds strictly to existing `Active` user (no duplicate `User`), supersedes prior `Pending` invites transactionally, generates `crypto.randomBytes(32).toString('hex')` (`256-bit`), and never returns or audit-logs `rawToken`.
  2. **Hash-Only Storage:** Stores only SHA-256 `tokenHash` (`@unique`, `VarChar(64)`) and verifies via `crypto.timingSafeEqual`.
  3. **Expiry:** `INVITATION_EXPIRY_MINUTES` defaults to `30` (clamped `5–1440`); rejected in `validateInvitation` (`EXPIRED`) and `acceptInvitation` (`400 INVITATION_EXPIRED`); normalized to `Expired` in `listUserInvitations`.
  4. **Single-Use / Concurrency / Replay:** `acceptInvitation` uses atomic `tx.staffInvitation.updateMany` conditioned on `{ id, status: 'Pending', usedAt: null, revokedAt: null, expiresAt: { gt: now } }`; concurrent reuse fails with `400 INVITATION_ALREADY_CONSUMED`.
  5. **Session Invalidation:** Increments `User.tokenVersion` in the same Prisma transaction; `requireAuth` and `AuthService.refresh` reject all older tokens (`401 SESSION_INVALIDATED`).
  6. **Revocation & Audit:** `POST /api/v1/users/invitations/:invitationId/revoke` marks `Revoked` (rejects `Used` invites) and records `USER_INVITATION_CREATED`/`ACCEPTED`/`REVOKED`. Public endpoints are rate-limited (`10 req / 15m / IP`).
- **Live Blockers Identified:**
  1. **`staff_invitations = 0`:** No live invitation has been created for Dusten yet.
  2. **Account Identity (`USR-001`):** Only `super_admin` in live Railway `users` is `USR-001` (`Name: Superadmin`, `email: superadmin@gmail.com`, `tokenVersion: 2`, `mfaEnabled: false`). Dusten's actual firm email is not yet confirmed/assigned to a `super_admin` user record.
  3. **Email Transport Unconfigured:** `MailerService.sendEmail()` returns `{ sent: false, provider: 'none' }` (`emailDeliveryStatus: 'NOT_CONFIGURED'`) because `SMTP_*` vars are unset in `backend/.env` and `m365` OAuth is disconnected.
- **Safe Post-Confirmation Execution Steps:**
  1. Confirm Dusten's target Super Admin email address and verify/update the intended `super_admin` account record.
  2. Configure transactional SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) or connect authorized M365 Outlook, plus verify `FRONTEND_URL`/`CLIENT_ORIGIN` points to the live Netlify URL (`https://legal-managment.netlify.app`).
  3. Trigger `POST /api/v1/users/:id/invitations` from `UserManagement` so Dusten receives the single-use `/accept-invitation?token=...` link.

---

## 8. Production Environment & Deployment Verification

### Missing / Unconfigured Variables (Names Only — Zero Secret Values Printed)

- **Present in `backend/.env`:** `PORT`, `NODE_ENV`, `CLIENT_ORIGIN`, `DATABASE_URL`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_EXPIRY`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRY`, `REDIS_URL`, `S3_ENDPOINT`, `S3_BUCKET_NAME`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`. *(Note: `backend/.env` `DATABASE_URL` targets Railway MySQL `zephyr.proxy.rlwy.net:18623`, database `railway`.)*
- **Missing from `backend/.env` (`Not Configured`):**
  - Core Security & Runtime: `INTEGRATIONS_ENCRYPTION_KEY` (**startup blocker in production** via `env.ts:58-62`), `STORAGE_ROOT`, `PUBLIC_BACKEND_URL`, `OAUTH_REDIRECT_ALLOWLIST`, `APP_ENVIRONMENT`, `DEMO_MODE`, `LOG_LEVEL`, `INTEGRATION_AUTO_SYNC`, `INTEGRATION_AUTO_SYNC_MINUTES`, `JWT_REFRESH_EXPIRES_IN`, `MFA_ENCRYPTION_KEY`, `FRONTEND_URL`, `INVITATION_EXPIRY_MINUTES`.
  - Email Delivery: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.
  - Providers: `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_MAILBOX_EMAIL`, `M365_WEBHOOK_SECRET`, `SHAREPOINT_SITE_URL`, `SHAREPOINT_DOCUMENT_LIBRARY`, `SHAREPOINT_TENANT_ID`, `SHAREPOINT_CLIENT_ID`, `SHAREPOINT_CLIENT_SECRET`, `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`, `DROPBOX_ACCESS_TOKEN`, `DROPBOX_REFRESH_TOKEN`, `DROPBOX_ROOT_FOLDER`, `TIMING_API_TOKEN`, `TIMING_TEAM_ID`, `COSMOLEX_ENV`, `COSMOLEX_API_BASE_URL`, `COSMOLEX_FIRM_ID`, `COSMOLEX_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `DOCUSIGN_ENV`, `DOCUSIGN_INTEGRATION_KEY`, `DOCUSIGN_SECRET_KEY`, `DOCUSIGN_ACCOUNT_ID`, `DOCUSIGN_CONNECT_HMAC_KEY`, `LAWPAY_ENV`, `LAWPAY_MERCHANT_ID`, `LAWPAY_PUBLIC_KEY`, `LAWPAY_SECRET_KEY`, `LAWPAY_TRUST_ACCOUNT_ID`, `LAWPAY_OPERATING_ACCOUNT_ID`, `LAWPAY_WEBHOOK_SECRET`, `JUDICIALINK_ENV`, `JUDICIALINK_API_KEY`, `JUDICIALINK_FIRM_CODE`, `JUDICIALINK_STAGE_URL`.
- **Dead Variables in `backend/.env`:** `REDIS_URL`, `S3_ENDPOINT`, `S3_BUCKET_NAME`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` (0 code references in `backend/src`).
- **Present in `frontend/.env`:** `VITE_API_BASE_URL` (currently local `http://localhost:5000/api/v1`; Railway prod URL commented out). `VITE_ENABLE_DEMO_LOGIN` is absent (demo buttons disabled).
- **Missing Templates / Manifests:** `frontend/.env.example`, `railway.json`, `railpack.json`, `nixpacks.toml`, `netlify.toml`, `Dockerfile` are all absent. Only `frontend/public/_redirects` (`/* /index.html 200`) is present.

### Deployment & Health Risks
1. `backend/package.json` `build` runs `tsc` without `prisma generate`; Railway build settings must explicitly run `npx prisma generate` before `npm run build` and `npx prisma migrate deploy` on deploy.
2. `testDirectMySqlConnection()` (`backend/src/config/database.ts:63-69`) uses `DB_HOST/DB_USER/DB_NAME` rather than `DATABASE_URL`; `/api/v1/health` `directConnection` check will fail if Railway only sets `DATABASE_URL` (though `prismaConnection` stays healthy).
3. `backend/dist/server.js` timestamp is `30-Nov-26 12:09:18 PM`—older than all Dec 4 commits (`c86d8db` through `35a9520`).

---

## 9. Exact Live Database Evidence & Record Counts

Queried read-only against active `DATABASE_URL` (`railway` at `zephyr.proxy.rlwy.net:18623`, Prisma reports `13/13 migrations` up to date):

| Table / Model | Live Count | Key Observed Evidence |
| :--- | :---: | :--- |
| `users` | `7` | `1` `super_admin` (`USR-001`, `superadmin@gmail.com`, `tokenVersion: 2`, `mfaEnabled: false`), `3` attorneys (`USR-002`, `USR-003`, `USR-004`), `1` supervisor (`USR-005`), `1` paralegal (`USR-006`), `1` billing (`USR-007`). Zero `.test` / `demo.` rows |
| `staff_invitations` | `0` | Schema table exists; zero invitations created |
| `revoked_tokens` | `0` | Schema table exists; zero entries |
| `clients` | `8` | `CLI-1001` (`Johnathan Smith`, `j.smith@example.com`, `portalAccessEnabled: true`) verified |
| `matters` | `10` | Includes `26-FAM-0101` (`divorce`) and `26-PI-0101` |
| `intakes` | `6` | `INT-26-0001` (`conflictStatus: Cleared`, `convertedToClient: true`) linked to `CLI-1001` & `26-FAM-0101` |
| `document_templates` | `305` | All 16 required catalog templates verified |
| `document_drafts` | `139` | Populated on Railway DB & `backend/storage/drafts` |
| `documents` / `document_versions` | `123` / `122` | Populated on Railway DB & `backend/storage/vault` |
| `pi_settlement_disbursements` / `versions` | `1` / `25` | `v1` (`$60,000` net @ `$7,000` lien) & `v2` (`$60,500` net @ `$6,500` lien); `30%` fee `$30,000` & `$3,000` costs carried |
| `three_way_reconciliations` | `1` | `2026-12`: Adjusted Bank `$16,000`, GL `$16,000`, Client Ledgers `$16,000`, Variance `$0`, `isBalanced: true` |
| `trust_sub_ledgers` / `trust_transactions` | `1` / `1` | `TSL-26-FAM-0101` balance `$16,000` |
| `communications` | **`0`** | No call, SMS, or client portal message records present |
| `unmatched_communications` | **`0`** | Empty |
| `suggested_billing_captures` | **`0`** | Empty |
| `time_entries` | **`0`** | Empty (`0` approved entries) |
| `invoices` / `payment_records` | `0` / `0` | Empty (consistent with zero live charges authorized) |
| `audit_logs` | `481` | Active audit trail (`USER_LOGIN_*`, `USER_LOGOUT`, etc., including `comm-1` test entry from prior test execution) |

---

## 10. Security Concerns Ranked by Severity

1. **Critical — Failed / Zero-Duration Calls Can Generate Billable `TimeEntry` Records (`backend/src/modules/communications/communication.service.ts:483-581`, `CommunicationsList.jsx:384-388`):** `reviewAndRecordBilling` permits billing `Delivery Failed` or `0`-minute calls, resets status to `Filed`, and defaults to `6` minutes (`0.10h`).
2. **Critical — `PortalCredentialService` Ignores `STORAGE_ROOT` (`backend/src/modules/portal/portal-credential.service.ts:30-41`):** Client bcrypt password vault writes to local `cwd` instead of persistent volume `STORAGE_ROOT`, risking total portal credential loss on Railway redeploys.
3. **High — Non-Atomic Billing & Missing Database Unique Locks (`schema.prisma:452-505, 1370`; `time.service.ts:284-318`):** `Communication.sourceIdentifier` has no `@unique`, `TimeEntry` lacks a unique `communicationId`/source column, and `convertSuggestedBilling` lacks `$transaction`/atomic `updateMany` and fails to block dismissed captures (`isDismissed: true`).
4. **High — Super Admin Account & Invitation Email Gap:** Only `super_admin` is `USR-001` (`superadmin@gmail.com`) rather than a confirmed Dusten email, MFA (`mfaEnabled`) is `false`, and email transport is unconfigured.
5. **High — Portal Forgot-Password Token Never Dispatched (`portal.service.ts:162-203`):** Clients have no automated email recovery path in production.
6. **Medium — `INTEGRATIONS_ENCRYPTION_KEY` & `PUBLIC_BACKEND_URL` Missing in `backend/.env`:** Production boot fails closed without `INTEGRATIONS_ENCRYPTION_KEY`; Twilio/M365 webhooks cannot verify or receive HTTPS callbacks without `PUBLIC_BACKEND_URL`.
7. **Medium — Provider Implementation Edge Bugs:** `IntegrationsService.loadSavedConfigurations()` warns instead of failing closed on decrypt error; M365 batch webhook dedup only inspects `notifications[0]`; OneDrive shares token under `m365` so disconnecting `onedrive` leaves it `Connected`; `handleTwilioWebhookEvent` marks failed initial webhooks as `Filed`; `Communication` `/ingest` does not validate/reject `'IPHONE_SYNC'` server-side; `POST /Calls.json` retry lacks idempotency key.

---

## 11. Local vs Deployed Status & Server Restart Readiness

- **Local Source vs Compiled Build (`backend/dist`):** Local `main` (`35a9520`, Dec 4 `17:22`) is ahead of stale `backend/dist/server.js` (`30-Nov-26 12:09`). `frontend/dist/index.html` is fresh (`04-Dec-26 5:27 PM`).
- **Running Local Processes:** Frontend Vite dev server (`PID 14256` / `17676`) is running on `:3000` (started `5:27:17 PM`, post-`35a9520`). **No backend server is running locally on `:5000`.**
- **Deployed Status (Railway / Netlify):** Netlify production domain (`https://legal-managment.netlify.app`) and Railway backend URL (`https://legal-case-yashvant-backend-production.up.railway.app/api/v1`) are referenced in `.env`/config, **however deployment currency on Railway/Netlify cannot be confirmed from local files alone** (`railway.json`/`netlify.toml` absent; remote deployment logs/services not queried in this read-only local audit). Note that `backend/.env` points directly to Railway MySQL (`13/13` migrations applied).
- **Restart Readiness (Do Not Execute Automatically):**
  - If running backend locally or deploying updates, compile TypeScript first (`cd backend; npx tsc`) because `dist/server.js` is from Nov 30.
  - Safe local start/restart verification commands (to run only when authorized):
    - Backend build + start: `cd "C:\Users\abc\Desktop\yashwant projects\legal-pro\backend"; npx prisma generate; npm run build; npm run start` (or `npm run dev`)
    - Frontend dev already running cleanly on `PID 14256`/`17676` (started after `35a9520`; no active collaborator edits pending since working tree was clean). Check `Get-NetTCPConnection -LocalPort 5000 -State Listen` before starting backend.

---

## 12. Failed / Untested / Blocked Checks Classification

- **Automated Unit/Mock Tests Passed Previously (Non-Live):** `live-data-verification.test.ts` (2/2), `demo-isolation-and-invitation.test.ts`, `all-integrations-production-ready.test.ts` (17/17), `password-reset-mail.test.ts` (4/4), `remediation-verification.test.ts` (5/5), `npx tsc --noEmit`, `frontend npm run build` — *all integration/SMTP/Twilio/M365/Dropbox checks used mocked `fetch`/`nodemailer`/Prisma and do NOT constitute live external verification.*
- **Live End-to-End Untested Workflows (`10 / 16` requirements):** #1 (live SMTP/M365 invite email delivery & acceptance), #3 (`m365` live OAuth/mail/calendar), #4 (`dropbox` live OAuth/upload), #5 (`onedrive` live OAuth/SharePoint), #6 (`timing` live API import), #7 (`cosmolex` Partner API), #12 (live client portal login with persisted disk credentials + upload + reply), #13 (live Twilio call/SMS webhooks), #14 (live activity -> single approved billing), #16 (live Railway/Netlify deployment verification).

---

## 13. Client Authorization Dependencies (What Only Dusten Can Do)

1. Confirm his target Super Admin email address and accept the single-use invitation link to set his firm password (+ optionally enable RFC 6238 TOTP MFA).
2. Authorize **Microsoft Outlook / M365** & **OneDrive / SharePoint** via Entra ID Admin Consent + OAuth (`https://.../api/v1/integrations/oauth/m365/authorize`).
3. Authorize **Dropbox** Business/Standard App OAuth consent (`https://.../api/v1/integrations/oauth/dropbox/authorize`).
4. Supply live **Timing** Web API token (`TIMING_API_TOKEN`) when ready to sync firm time data.
5. Obtain **CosmoLex** Partner API approval, official Base URL, Firm ID, and Partner API Key from CosmoLex Support.
6. Provide/authorize **Twilio** firm phone number setup (port/hosted/forwarding from existing firm iPhone number) and confirm written acceptance after verifying workflows.

---

## 14. Exact Next Actions (Categorized)

### A. Team Can Complete Independently (Code Bugs & Readiness Fixes — Upon Approval)
1. Fix `reviewAndRecordBilling` & `CommunicationsList.jsx` to block billing on `Delivery Failed` / `0`-duration calls and enforce DB `@unique` on `Communication.sourceIdentifier` + `TimeEntry` source link + atomic `$transaction` in `convertSuggestedBilling` (plus block dismissed items & pass `detectedRate`).
2. Fix `PortalCredentialService.getVaultPath()` to honor `process.env.STORAGE_ROOT`, wire `MailerService` into `forgotPortalPassword`, and add `portalAccessEnabled` toggle to `ClientForm.jsx`.
3. Fix OneDrive `testConnection` (allow blank `siteUrl` for personal `/me/drive`), separate `'onedrive'` vs `'m365'` OAuth disconnect/token handling, update `LEGALPRO_CLIENT_PROVIDER_AUTHORIZATION_CHECKLIST.md:34`, fix M365 UI "One-Way" label + multi-item webhook dedup, and enforce backend rejection of `'IPHONE_SYNC'` on `/ingest`.
4. Fix `getStatuses()` `uiStatus` omissions (`timing`, `twilio`, `lawpay`, `judicialink`), rebuild `backend/dist` (`npx prisma generate && npm run build`), add `frontend/.env.example`, and make `testDirectMySqlConnection()` parse `DATABASE_URL`.
5. Run & persist live Client Portal upload/reply (`CLI-1001`) + sample Twilio-pipeline call/SMS/billing demo records in Railway DB once test credentials exist.

### B. Requires Test Credentials (Team Pre-Configuration)
1. Configure a test **SMTP** inbox (or M365 test tenant) in `backend/.env` so single-use invitation & password-reset emails send reliably.
2. Configure test **Twilio** SID/Auth Token/Number + HTTPS tunnel/`PUBLIC_BACKEND_URL` to execute and record incoming/outgoing call & SMS + single approved billing demonstration.
3. Configure test accounts for **Outlook/M365**, **SharePoint/OneDrive**, **Dropbox**, and **Timing** in Settings > Integrations (sandbox/test accounts only—zero live charges/filings).

### C. Requires Dusten's Authorization
1. Confirm Super Admin email for Dusten, accept single-use invitation, and authorize OAuth / API credentials for Outlook, Dropbox, OneDrive/SharePoint, Timing, CosmoLex, and Twilio firm number.

### D. Requires Production Deployment Access (Railway + Netlify)
1. Set `INTEGRATIONS_ENCRYPTION_KEY`, `STORAGE_ROOT` (mounted persistent volume), `PUBLIC_BACKEND_URL`, `CLIENT_ORIGIN`, `SMTP_*`, `DEMO_MODE=false`, and `JWT_*` secrets on Railway; verify `npx prisma generate && npm run build && npx prisma migrate deploy` builds latest `35a9520+` commit cleanly.
2. Verify Netlify `VITE_API_BASE_URL` points to Railway HTTPS backend (`VITE_ENABLE_DEMO_LOGIN` unset) and redeploy Netlify + verify live `/api/v1/health` and UI end-to-end.

### E. Requires Client Confirmation
1. Acknowledge that native **Apple Messages / iMessage sync remains excluded/inactive** (firm SMS/Voice runs via Twilio).
2. Review completed PI statements, `INT-26-0001` link, 32 documents, trust reconciliation, portal & communication tests, and sign off acceptance in writing.

---

## 15. Safe Implementation Sequence for Next Approved Phase

1. **Phase 1 — Critical Code Defect Fixes (Local Verification Only):** Fix failed-call billing guard, DB `@unique` / atomic billing locks, `PortalCredentialService` `STORAGE_ROOT` path + portal reset mailer + `ClientForm` toggle, OneDrive/M365/Twilio validation bugs, and `getStatuses()` `uiStatus`; add integration/regression tests and verify `tsc`, test suites, and Vite build.
2. **Phase 2 — Deployment Packaging & `dist` Currency:** Add `frontend/.env.example`, fix `database.ts` health check `DATABASE_URL` parsing, rebuild `backend/dist`, verify Railway/Netlify build commands (`prisma generate && tsc`, `prisma migrate deploy`).
3. **Phase 3 — Test-Account Sandbox Verification (Zero Live Firm Data):** Configure test SMTP + test Twilio + HTTPS callback URL + test OAuth apps (`m365`, `onedrive`, `dropbox`, `timing`), provision `CLI-1001` portal credential on persistent volume, execute live E2E demonstrations for Client Portal upload/reply and Call/SMS -> matter assignment -> single approved billing entry, and verify zero failed-call billing.
4. **Phase 4 — Production Deploy & Dusten Handoff:** Deploy verified build to Railway/Netlify, update/confirm Dusten's `super_admin` email, send single-use Super Admin invitation, deliver updated [LEGALPRO_CLIENT_PROVIDER_AUTHORIZATION_CHECKLIST.md](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/LEGALPRO_CLIENT_PROVIDER_AUTHORIZATION_CHECKLIST.md), wait for Dusten's self-authorizations (`Outlook`, `Dropbox`, `OneDrive/SharePoint`, `Timing`, `CosmoLex`, firm `Twilio` number) and written acceptance.
