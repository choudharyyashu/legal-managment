# LegalPro – Third-Party Integration Master Audit

**Date:** December 4, 2026  
**Repository:** `c:\Users\abc\Desktop\yashwant projects\legal-pro`  
**Branch / HEAD:** `main` (`0708e2b [origin/main] oppp`)  
**Audit Mode:** STRICT READ-ONLY (zero code, `.env`, dependency, or DB modifications; zero external API mutations).

---

## 1. Git & Project Safety Preflight

- **Repository:** `c:\Users\abc\Desktop\yashwant projects\legal-pro` on `main` (`0708e2b oppp`).
- **Active Git Operations:** None (`MERGE_HEAD`, `REBASE_HEAD` absent). All existing work preserved.

---

## 2. Final Integration Scorecard

*(Using exact required classifications only)*

| Integration | UI Ready | Backend Ready | OAuth Ready | Credentials | DB Persistence | E2E Tested | Overall Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Outlook / Microsoft 365** (`m365`) | PARTIALLY IMPLEMENTED | IMPLEMENTED BUT NOT LIVE-TESTED | PARTIALLY IMPLEMENTED | BLOCKED BY CREDENTIALS | IMPLEMENTED BUT NOT LIVE-TESTED | NOT VERIFIED | **IMPLEMENTED BUT NOT LIVE-TESTED** |
| **Dropbox** (`dropbox`) | PARTIALLY IMPLEMENTED | PARTIALLY IMPLEMENTED | PARTIALLY IMPLEMENTED | BLOCKED BY CREDENTIALS | IMPLEMENTED BUT NOT LIVE-TESTED | NOT VERIFIED | **PARTIALLY IMPLEMENTED** |
| **OneDrive** (Personal `/me/drive`) | NOT IMPLEMENTED | NOT IMPLEMENTED | PARTIALLY IMPLEMENTED | BLOCKED BY CREDENTIALS | NOT IMPLEMENTED | NOT VERIFIED | **NOT IMPLEMENTED** *(SharePoint only)* |
| **SharePoint** (`onedrive` card) | PARTIALLY IMPLEMENTED | PARTIALLY IMPLEMENTED | PARTIALLY IMPLEMENTED | BLOCKED BY CREDENTIALS | IMPLEMENTED BUT NOT LIVE-TESTED | NOT VERIFIED | **PARTIALLY IMPLEMENTED** |
| **Timing** (`timing`) | PARTIALLY IMPLEMENTED | IMPLEMENTED BUT NOT LIVE-TESTED | NOT VERIFIED *(API Token)* | BLOCKED BY CREDENTIALS | IMPLEMENTED BUT NOT LIVE-TESTED | NOT VERIFIED | **IMPLEMENTED BUT NOT LIVE-TESTED** |
| **CosmoLex** (`cosmolex`) | PARTIALLY IMPLEMENTED | PARTIALLY IMPLEMENTED | NOT VERIFIED *(Partner Key)* | BLOCKED BY CREDENTIALS | IMPLEMENTED BUT NOT LIVE-TESTED | NOT VERIFIED | **PARTIALLY IMPLEMENTED** |
| **Twilio / Firm Phone & SMS** | PARTIALLY IMPLEMENTED | PARTIALLY IMPLEMENTED | NOT VERIFIED *(SID/Token)* | BLOCKED BY CREDENTIALS | IMPLEMENTED BUT NOT LIVE-TESTED | NOT VERIFIED | **PARTIALLY IMPLEMENTED** |
| **DocuSign (External e-Sign)** | PARTIALLY IMPLEMENTED | PARTIALLY IMPLEMENTED | PARTIALLY IMPLEMENTED | BLOCKED BY CREDENTIALS | NOT IMPLEMENTED *(SyncLog only)* | NOT VERIFIED | **PARTIALLY IMPLEMENTED** |
| **LawPay / AffiniPay** | PARTIALLY IMPLEMENTED | PARTIALLY IMPLEMENTED | NOT VERIFIED *(Secret Key)* | BLOCKED BY CREDENTIALS | NOT IMPLEMENTED *(SyncLog only)* | NOT VERIFIED | **PARTIALLY IMPLEMENTED** |
| **JudiciaLink / Utah GreenFiling** | PARTIALLY IMPLEMENTED | PARTIALLY IMPLEMENTED | NOT VERIFIED *(API Key)* | BLOCKED BY CREDENTIALS | NOT IMPLEMENTED *(SyncLog + ZIP)* | NOT VERIFIED | **PARTIALLY IMPLEMENTED** |
| **Local OCR (`tesseract.js`, `pdf-parse`, `PizZip`)** | COMPLETE AND VERIFIED | COMPLETE AND VERIFIED | NOT VERIFIED *(Local)* | COMPLETE AND VERIFIED | COMPLETE AND VERIFIED | COMPLETE AND VERIFIED | **COMPLETE AND VERIFIED** |
| **Email / SMTP / SendGrid** | NOT IMPLEMENTED | NOT IMPLEMENTED | NOT IMPLEMENTED | BLOCKED BY CREDENTIALS | NOT IMPLEMENTED | NOT VERIFIED | **NOT IMPLEMENTED** *(Env status check only)* |
| **Apple Messages / iMessage** | NOT IMPLEMENTED | NOT IMPLEMENTED | NOT IMPLEMENTED | BLOCKED BY CLIENT AUTHORIZATION | NOT IMPLEMENTED | NOT VERIFIED | **NOT IMPLEMENTED** *(Excluded from scope)* |
| **AI / LLM / Cloudinary / WhatsApp** | NOT IMPLEMENTED | NOT IMPLEMENTED | NOT IMPLEMENTED | NOT VERIFIED | NOT IMPLEMENTED | NOT VERIFIED | **NOT IMPLEMENTED** |

---

## 3. Provider-by-Provider Technical & Data-Flow Audit

### A. Microsoft Outlook / Microsoft 365 (`m365`)
- **Files:** `backend/src/modules/integrations/m365-graph.service.ts` (`L21-458`, `L565-572`), `integrations.controller.ts` (`L128-223`, `L356-376`), `integrations.routes.ts` (`L18, 21, 40-60, 148-170`), `frontend/src/features/settings/pages/ExternalIntegrations.jsx` (`L59-83`), `frontend/src/features/communications/components/OutlookMailBridgeModal.jsx`.
- **Actual Capabilities:** OAuth 2.0 Authorization Code + Refresh Token (`client_credentials` fallback), `syncOutlookEmails` (`GET /users/{mailbox}/messages` + attachment import into `Communication` / `UnmatchedCommunication` / `Document`), `syncCalendarEventToOutlook` (`POST`/`PATCH` `/users/{mailbox}/events` with 1:1 `calendarMappings`), `POST /webhooks/m365` (`clientState` `timingSafeEqual`).
- **Missing / Not Implemented:** Outbound email sending (`sendMail`); no UI OAuth "Connect" button in `ExternalIntegrations.jsx`; `OutlookMailBridgeModal.jsx` reads `/communications/unmatched` rather than triggering `POST /integrations/m365/sync-emails`.

### B. Dropbox (`dropbox`)
- **Files:** `dropbox.service.ts` (`L16-257`), `integrations.service.ts` (`L88-94, 236-248, 391-441, 829-835`), `integrations.routes.ts` (`L21, 40-45, 71-77`).
- **Actual Capabilities:** OAuth 2.0 (`offline`) + Refresh Token, `ensureMatterFolder` (`/2/files/create_folder_v2`), `uploadOrReviseDocument` (`/2/files/get_metadata`, `/2/files/upload`, `/2/files/list_revisions`), `dbx:` mapping in `OAuthTokenVaultService`.
- **Missing / Gaps:** No file download/pull from Dropbox; no UI OAuth button; `getStatuses()` checks `DROPBOX_ACCESS_TOKEN` env var rather than `OAuthTokenVaultService`.

### C. OneDrive / SharePoint (`onedrive`)
- **Files:** `m365-graph.service.ts` (`L464-560`), `integrations.service.ts` (`L81-87, 222-234, 704-784`).
- **Distinction:** `syncDocumentToSharePoint` **only** targets SharePoint Online site drives (`/sites/{host}:{path}/drives`) and requires `SHAREPOINT_SITE_URL`. Personal OneDrive (`/me/drive`) is **not implemented**. No file download/pull endpoint exists.

### D. Timing (`timing`)
- **Files:** `timing.service.ts` (`L23-126`), `integrations.service.ts` (`L122-125, 306-318, 606-645`).
- **Data Flow:** `POST /timing/import` -> `GET https://web.timingapp.com/api/v1/time-entries?include_child_projects=true` -> deduplicates on `SuggestedBillingCapture.sourceIdentifier` -> matches active matters -> stores `SuggestedBillingCapture` (`isConverted: false`, never creates billed charges automatically; staff assigns/approves in Time Tracking).

### E. CosmoLex (`cosmolex`)
- **Files:** `cosmolex-bridge.service.ts` (`L69-458`), `integrations.service.ts` (`L111-115, 194-206, 650-672`).
- **System of Record:** `systemOfRecord` is `'COSMOLEX'`.
- **Capabilities:** `POST /cosmolex/export-batch` stages approved `TimeEntry`/`Expense` locally with SHA-256 batch checksum; `POST /cosmolex/transmit-batch` posts to `{baseUrl}/firms/{firmId}/time-entries/batch`; `GET /cosmolex/reconcile/:matterId` fetches `{baseUrl}/firms/{firmId}/matters/{matterNumber}/ledger-summary`.
- **Gaps:** `POST /cosmolex/test` only validates string lengths (`apiKey.length >= 8 && firmId.length >= 3`, returns `verified: false`) without calling CosmoLex; no client/matter/invoice/payment sync endpoints exist.

### F. Twilio / Firm Phone & SMS
- **Files:** `communication.routes.ts` (`L13-14`), `communication.controller.ts` (`L81-117`), `communication.service.ts` (`L321-352`), `integrations.service.ts` (`sendTwilioSms`).
- **Capabilities:** Outbound SMS via `POST /integrations/twilio/send-sms`; inbound SMS & voice webhooks (`/webhooks/twilio/sms`, `/voice`) verify `X-Twilio-Signature` (HMAC-SHA1) and ingest into `Communication` / `UnmatchedCommunication`; matter matching + `reviewAndRecordBilling` (`ALREADY_BILLED` duplicate guard).
- **Gaps:** Outbound voice call initiation (`Calls.json`) and call recording retrieval are **not** implemented. Existing firm iPhone number requires Twilio/VoIP forwarding or porting (native Apple Messages sync is excluded).

### G. DocuSign (`docusign`)
- **Files:** `sandbox-providers.service.ts` (`L22-194`), `integrations.controller.ts` (`L153-154, 186-187, 378-395`).
- **Distinction:** Internal `PortalService.signDocument` computes a local SHA-256 hash on portal documents; external DocuSign (`createSandboxEnvelope`) is strictly sandbox-only (`demo.docusign.net`, blocks `DOCUSIGN_ENV=production`). Webhook (`POST /webhooks/docusign`) verifies HMAC-SHA256 and logs to `SyncLog` only without updating `Document` / `DocumentDraft` DB records.

### H. LawPay / AffiniPay (`lawpay`)
- **Files:** `sandbox-providers.service.ts` (`L200-272`), `integrations.controller.ts` (`L397-422`).
- **Capabilities:** `initiateSandboxPayment` calls `https://api.affinipay.com/v1/charges` with `TRUST` vs `OPERATING` account separation and strictly blocks `LAWPAY_ENV=production` and `sk_live_` keys (`403 LIVE_PAYMENT_PROHIBITED`). Webhook verifies HMAC-SHA256 and logs to `SyncLog` only; no refund or `PaymentRecord` sync exists.

### I. Other Integrations
- **JudiciaLink / Utah GreenFiling (`efiling-compiler.service.ts`, `sandbox-providers.service.ts:278-341`):** Offline `.zip` ECF package compiler is complete; `submitSandboxCourtFiling` targets `JUDICIALINK_STAGE_URL/filings` and blocks `JUDICIALINK_ENV=production`.
- **OCR (`ocr.service.ts`):** Local `tesseract.js`, `pdf-parse`, `PizZip` — fully working offline.
- **Email (`notification.service.ts:24-35`):** Checks `SMTP_HOST` / `SENDGRID_API_KEY` / `AZURE_CLIENT_ID` for status display only; no `nodemailer` or `@sendgrid/mail` transport exists.

---

## 4. Environment Variables Table (Secrets Redacted)

| Integration | Required Variable(s) | Purpose | Current Status | Who Provides It |
| :--- | :--- | :--- | :--- | :--- |
| **Encryption Vault** | `INTEGRATIONS_ENCRYPTION_KEY` | AES-256-GCM encryption for `integrations_config.enc.json` & `oauth_tokens.enc.json` | Required in prod (`>=16` chars) | DevOps / Firm Admin |
| **Outlook / M365** | `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_MAILBOX_EMAIL`, `M365_WEBHOOK_SECRET` | Entra ID OAuth & Graph mailbox/calendar sync | Unconfigured | Dusten (Azure Admin) |
| **SharePoint / OneDrive** | `SHAREPOINT_SITE_URL`, `SHAREPOINT_DOCUMENT_LIBRARY`, `SHAREPOINT_TENANT_ID`, `SHAREPOINT_CLIENT_ID`, `SHAREPOINT_CLIENT_SECRET` | SharePoint site drive document upload | Unconfigured | Dusten (M365 Admin) |
| **Dropbox** | `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`, `DROPBOX_ACCESS_TOKEN`, `DROPBOX_REFRESH_TOKEN`, `DROPBOX_ROOT_FOLDER` | Dropbox OAuth & discovery folder upload | Unconfigured | Dusten (Dropbox App) |
| **Timing** | `TIMING_API_TOKEN`, `TIMING_TEAM_ID` | Timing Web API v1 Bearer auth | Unconfigured | Dusten (Timing Account) |
| **CosmoLex** | `COSMOLEX_API_KEY`, `COSMOLEX_FIRM_ID`, `COSMOLEX_ENV`, `COSMOLEX_API_BASE_URL` | CosmoLex Partner API bridge | Unconfigured | Dusten (CosmoLex Partner) |
| **Twilio** | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` | Outbound SMS & webhook HMAC-SHA1 validation | Unconfigured | Dusten (Twilio Account) |
| **DocuSign (Sandbox)** | `DOCUSIGN_INTEGRATION_KEY`, `DOCUSIGN_SECRET_KEY`, `DOCUSIGN_ACCOUNT_ID`, `DOCUSIGN_ENV`, `DOCUSIGN_CONNECT_HMAC_KEY` | Sandbox envelope OAuth & webhook HMAC-SHA256 | Unconfigured | Dusten / Sandbox |
| **LawPay (Sandbox)** | `LAWPAY_SECRET_KEY`, `LAWPAY_TRUST_ACCOUNT_ID`, `LAWPAY_OPERATING_ACCOUNT_ID`, `LAWPAY_ENV`, `LAWPAY_WEBHOOK_SECRET` | Sandbox charges & webhook HMAC-SHA256 | Unconfigured | Dusten / Sandbox |
| **JudiciaLink (Stage)** | `JUDICIALINK_API_KEY`, `JUDICIALINK_FIRM_CODE`, `JUDICIALINK_STAGE_URL`, `JUDICIALINK_ENV` | Utah Courts Stage e-filing | Unconfigured | Dusten / EFSP |

---

## 5. Authorization & Security Review

- **Strong Controls:** AES-256-GCM vault encryption (`CredentialVaultService`, `OAuthTokenVaultService`), `requireAuth` + `requireAnyPermission` + `blockDemoSensitiveMutation` on all 19 staff integration routes (4 GET + 15 mutation/OAuth), `timingSafeEqual` on M365/DocuSign/LawPay webhooks, HMAC-SHA1 on Twilio webhooks, production-env guards on DocuSign/LawPay/JudiciaLink.
- **Security Gaps Found:**
  1. `pendingOAuthStates` (`integrations.controller.ts:128-196`) is stored in an **in-memory `Map`** (lost on restart / multi-instance).
  2. **No PKCE** (`code_challenge` / `code_verifier`) on OAuth flows.
  3. `startOAuth` accepts `req.query.redirectUri` without an explicit allowlist check.
  4. `OAuthTokenVaultService.getPath()` (`L50-60`) hardcodes `backend/storage` / `storage` rather than reading `process.env.STORAGE_ROOT`.

---

## 6. Isolated Test Evidence (No Live DB / No External Calls)

- `cd backend; npx tsx src/tests/remediation-verification.test.ts` -> **PASSED** (`5/5` suites, **Exit `0`**, mocked Prisma + mocked `fetch`).
- `cd backend; npx tsx src/tests/priority4-accounting-cosmolex.test.ts` -> **PASSED** (`6/6` tests, **Exit `0`**, mocked Prisma).
- **Live Sandbox / Production E2E:** **NOT TESTED** (blocked by missing provider credentials and client authorization).
