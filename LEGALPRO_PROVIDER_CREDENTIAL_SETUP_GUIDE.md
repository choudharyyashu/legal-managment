# LegalPro — Provider Credential & Authorization Setup Guide

This guide lists the exact environment variables, redirect URIs, webhook URLs, minimum scopes/permissions, and remaining provider-side dependencies required before live testing.

> **Persistent Storage Requirement:** Set `STORAGE_ROOT` to a persistent volume path (e.g., `/app/storage`) and `INTEGRATIONS_ENCRYPTION_KEY` (minimum 16 characters, 32+ recommended). Both `integrations_config.enc.json` and `oauth_tokens.enc.json` store encrypted data under `STORAGE_ROOT`.

---

## 1. Microsoft 365 / Outlook & OneDrive / SharePoint
- **Environment Variables:** `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_MAILBOX_EMAIL`, `M365_WEBHOOK_SECRET`, `SHAREPOINT_SITE_URL`, `SHAREPOINT_DOCUMENT_LIBRARY`
- **OAuth Redirect URIs:**
  - `https://<your-backend-domain>/api/v1/integrations/oauth/m365/callback`
  - `https://<your-backend-domain>/api/v1/integrations/oauth/onedrive/callback`
- **Webhook URL:** `POST https://<your-backend-domain>/api/v1/integrations/webhooks/m365`
- **Minimum Delegated Scopes:** `offline_access`, `User.Read`, `Mail.Read`, `Mail.ReadWrite`, `Calendars.ReadWrite`, `Files.ReadWrite.All`, `Sites.ReadWrite.All`
- **Authorization:** Save credentials in Settings > External Integrations, then click **Authorize OAuth**.

## 2. Dropbox Business
- **Environment Variables:** `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`, `DROPBOX_ROOT_FOLDER`
- **OAuth Redirect URI:** `https://<your-backend-domain>/api/v1/integrations/oauth/dropbox/callback`
- **Minimum Scopes:** `account_info.read`, `files.metadata.read`, `files.content.read`, `files.content.write`, `sharing.write`

## 3. Timing
- **Environment Variables:** `TIMING_API_TOKEN`, `TIMING_TEAM_ID` (optional)
- **Action:** Save token, click **Test Connection**, and use **Import Now** (`POST /api/v1/integrations/timing/import`).

## 4. Twilio (Voice & SMS)
- **Environment Variables:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`
- **Webhook URLs (`X-Twilio-Signature` HMAC-SHA1 verified):**
  - `POST https://<your-backend-domain>/api/v1/communications/webhooks/twilio/sms`
  - `POST https://<your-backend-domain>/api/v1/communications/webhooks/twilio/voice`
  - `POST https://<your-backend-domain>/api/v1/communications/webhooks/twilio/status`

## 5. DocuSign (Sandbox / Demo First)
- **Environment Variables:** `DOCUSIGN_ENV=demo`, `DOCUSIGN_INTEGRATION_KEY`, `DOCUSIGN_SECRET_KEY`, `DOCUSIGN_ACCOUNT_ID`, `DOCUSIGN_CONNECT_HMAC_KEY`
- **OAuth Redirect URI:** `https://<your-backend-domain>/api/v1/integrations/oauth/docusign/callback`
- **Webhook URL (DocuSign Connect):** `POST https://<your-backend-domain>/api/v1/integrations/webhooks/docusign` (`x-docusign-signature-1` HMAC-SHA256 verified)
- **Minimum Scope:** `signature`

## 6. LawPay / AffiniPay (Sandbox Guarded)
- **Environment Variables:** `LAWPAY_ENV=sandbox`, `LAWPAY_MERCHANT_ID`, `LAWPAY_PUBLIC_KEY`, `LAWPAY_SECRET_KEY` (`sk_test_*`), `LAWPAY_TRUST_ACCOUNT_ID`, `LAWPAY_OPERATING_ACCOUNT_ID`, `LAWPAY_WEBHOOK_SECRET`
- **Webhook URL:** `POST https://<your-backend-domain>/api/v1/integrations/webhooks/lawpay` (`x-affinipay-signature` / `x-lawpay-signature` HMAC-SHA256 verified)

## 7. Blocked Pending Official Provider Documentation / Credentials
- **CosmoLex (`BLOCKED_PENDING_PROVIDER_DOCUMENTATION_OR_CREDENTIALS`):** Requires official CosmoLex Partner API approval, Swagger/OpenAPI endpoint specification, `COSMOLEX_API_BASE_URL`, `COSMOLEX_FIRM_ID`, and `COSMOLEX_API_KEY`. LegalPro preserves `systemOfRecord: 'COSMOLEX'`.
- **JudiciaLink (`BLOCKED_PENDING_PROVIDER_DOCUMENTATION_OR_CREDENTIALS`):** Requires certified Utah EFSP stage documentation, `JUDICIALINK_STAGE_URL`, `JUDICIALINK_API_KEY`, and `JUDICIALINK_FIRM_CODE` (`JUDICIALINK_ENV=sandbox`).
