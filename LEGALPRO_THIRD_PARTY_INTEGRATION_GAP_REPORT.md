# LegalPro – Third-Party Integration Gap Report

**Date:** December 4, 2026  
**Repository:** `c:\Users\abc\Desktop\yashwant projects\legal-pro`  
**Audit Mode:** STRICT READ-ONLY

---

## 1. Missing or Incomplete Integration Functionality

1. **No Frontend OAuth "Connect" Flow (`ExternalIntegrations.jsx`):**
   - Backend `IntegrationsController.startOAuth` (`GET /api/v1/integrations/oauth/:provider/authorize`) supports `m365`, `onedrive`, `dropbox`, and `docusign`, **but** `frontend/src/features/settings/pages/ExternalIntegrations.jsx` and `integrationService.js` only expose `getStatuses`, `saveConfig`, `testConnection`, and `disconnect` — there is no UI button to initiate OAuth consent.
2. **Personal OneDrive (`/me/drive`) Not Implemented:**
   - `M365GraphService.syncDocumentToSharePoint` (`m365-graph.service.ts:464-560`) only supports SharePoint Online site drives (`/sites/{host}:{path}/drives`) and fails if `SHAREPOINT_SITE_URL` is absent. No OneDrive/SharePoint file download/pull endpoint exists.
3. **Outlook Outbound Email (`sendMail`) & Direct Bridge Sync Missing:**
   - `M365GraphService` reads inbound emails (`syncOutlookEmails`), but cannot send outbound emails via Graph `sendMail`. `OutlookMailBridgeModal.jsx` reads `/communications/unmatched` instead of triggering `POST /integrations/m365/sync-emails`.
4. **Dropbox Download Missing & Status Check Bug:**
   - `DropboxService` supports upload/revise only (no file download), and `IntegrationsService.getStatuses()` (`L240`) checks `process.env.DROPBOX_ACCESS_TOKEN` instead of `OAuthTokenVaultService`, so OAuth-connected Dropbox sessions may show as unconfigured in status UI.
5. **CosmoLex `testConnection` Does Not Call CosmoLex API & No Invoice/Client Sync:**
   - `POST /api/v1/integrations/cosmolex/test` (`integrations.service.ts:650-672`) only checks string lengths (`apiKey.length >= 8 && firmId.length >= 3`, returning `verified: false`). No client, matter, invoice, or payment sync endpoints exist.
6. **Twilio Outbound Voice Calls & Call Recordings Not Implemented:**
   - Outbound SMS (`POST /integrations/twilio/send-sms`) and inbound SMS/voice webhooks exist, but outbound voice call initiation and call recording retrieval are absent.
7. **DocuSign & LawPay Webhooks Do Not Update Database Records:**
   - `handleDocuSignWebhook` and `handleLawPayWebhook` (`integrations.controller.ts:378-422`) verify HMAC signatures and append to `OAuthTokenVaultService` `SyncLog`, but do **not** update `Document` / `DocumentDraft` or `PaymentRecord` / `Invoice` in MySQL. LawPay also has no refund or checkout link flow.
8. **Email Transport (`SMTP` / `SendGrid`) Not Implemented:**
   - `NotificationService` (`notification.service.ts:24-35`) only inspects env vars for status reporting; no mail-sending library (`nodemailer`, `@sendgrid/mail`) is installed or wired.

---

## 2. Security & Reliability Gaps

1. **In-Memory OAuth `state` Map (`integrations.controller.ts:128-196`):** `pendingOAuthStates` is stored in memory; server restarts or multi-instance deployments invalidate in-flight OAuth callbacks.
2. **Missing PKCE:** OAuth authorization/token exchange for M365, Dropbox, and DocuSign does not use `code_challenge` / `code_verifier`.
3. **Unvalidated `redirectUri` Query Param (`integrations.controller.ts:137-138`):** `startOAuth` accepts `req.query.redirectUri` without checking against an allowlist.
4. **`OAuthTokenVaultService.getPath()` Ignores `STORAGE_ROOT` (`oauth-token-vault.service.ts:50-60`):** Unlike `StorageService.getStorageRoot()`, `OAuthTokenVaultService` hardcodes `backend/storage` / `storage`, meaning OAuth tokens and 1:1 calendar/document mappings will not use a mounted Railway `STORAGE_ROOT` volume unless updated.

---

## 3. Exact Production Blockers

1. **Zero Provider Credentials Configured:** All external provider env vars (`AZURE_*`, `SHAREPOINT_*`, `DROPBOX_*`, `TIMING_*`, `COSMOLEX_*`, `TWILIO_*`, `DOCUSIGN_*`, `LAWPAY_*`, `JUDICIALINK_*`) are unconfigured pending Dusten's authorization.
2. **Railway Persistent Volume (`STORAGE_ROOT`):** Not attached; `CredentialVaultService` / `OAuthTokenVaultService` paths need persistent volume alignment so encrypted credentials and OAuth tokens survive redeploys.
3. **No Live Sandbox/Production E2E Verification:** All integration tests run to date (`remediation-verification.test.ts`, `priority4-accounting-cosmolex.test.ts`) used mocked `fetch` and mocked Prisma.
