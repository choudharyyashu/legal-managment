# LegalPro – Client Provider Authorization Checklist (For Dusten)

**Prepared For:** Dusten L. Heugly — Heugly & Bludworth, PLLC  
**Date:** December 4, 2026  
**Note:** Per your instruction, our team will **not** authorize your firm's provider connections on your behalf. We can pre-configure test accounts; each live firm connection requires your authorization below.

---

## 1. Microsoft Outlook (`m365`)
- **Required Account:** Microsoft 365 Business / Exchange Online firm account with Azure Entra ID Admin access.
- **Where to Obtain Credentials:** Microsoft Entra Admin Center (`entra.microsoft.com`) -> App Registrations -> New Registration (add redirect URI `<BACKEND_URL>/api/v1/integrations/oauth/m365/callback`).
- **Minimum Permissions in Code:** `offline_access`, `User.Read`, `Mail.Read`, `Mail.ReadWrite`, `Calendars.ReadWrite`, `Files.ReadWrite.All`, `Sites.ReadWrite.All` (app-only fallback: `.default`).
- **Provider Fees:** Unverified (included in Microsoft 365 subscription; confirm plan).
- **What Team Can Configure:** Enter test-tenant credentials and verify OAuth callback routing.
- **Exact Step Requiring Dusten:** Grant Entra ID Admin Consent and sign in via `GET /api/v1/integrations/oauth/m365/authorize`.
- **Test & Expected Result:** Run `POST /api/v1/integrations/m365/test`, `sync-emails`, and `calendar/:eventId/sync` on a fictional matter -> returns HTTP `200`, syncs test calendar event once (`1:1` mapping), and files test email to Communications.

## 2. Dropbox (`dropbox`)
- **Required Account:** Dropbox Business / Standard account.
- **Where to Obtain Credentials:** Dropbox App Console (`dropbox.com/developers/apps`) -> Create App (Scoped access) -> copy App Key & App Secret; register redirect URI `<BACKEND_URL>/api/v1/integrations/oauth/dropbox/callback`.
- **Minimum Permissions in Code:** `account_info.read`, `files.metadata.read`, `files.content.read`, `files.content.write`, `sharing.write`.
- **Provider Fees:** Unverified (depends on Dropbox plan).
- **What Team Can Configure:** Test-account config via `POST /api/v1/integrations/dropbox/config`.
- **Exact Step Requiring Dusten:** Approve Dropbox OAuth consent at `GET /api/v1/integrations/oauth/dropbox/authorize`.
- **Test & Expected Result:** `POST /api/v1/integrations/dropbox/test` + `sync-document` -> creates `/Utah-Litigation-Discovery/{matterNumber}` folder and uploads synthetic test PDF.

## 3. OneDrive / SharePoint (`onedrive`)
- **Required Account:** Microsoft 365 / SharePoint Online site collection.
- **Where to Obtain Credentials:** SharePoint Online Site URL (`https://<firm>.sharepoint.com/sites/...`) + Document Library name + Azure Entra ID App Registration (shared with M365).
- **Minimum Permissions in Code:** `Sites.ReadWrite.All`, `Files.ReadWrite.All` (and `M365_DELEGATED_SCOPES` when delegated).
- **Provider Fees:** Unverified (included in Microsoft 365 SharePoint plan).
- **What Team Can Configure:** Site URL & library configuration via `POST /api/v1/integrations/onedrive/config`.
- **Exact Step Requiring Dusten:** Approve SharePoint permissions in Entra ID / complete OAuth consent.
- **Test & Expected Result:** `POST /api/v1/integrations/onedrive/test` + `sync-document` -> resolves SharePoint site drive (`Matters/{matterNumber}/`) when Site URL is set, or Personal OneDrive (`/me/drive`) when Site URL is left blank. *(Note: Personal OneDrive requires delegated OAuth consent.)*

## 4. Timing (`timing`)
- **Required Account:** Timing (`web.timingapp.com`) account with Web API access.
- **Where to Obtain Credentials:** Timing Web App (`web.timingapp.com`) -> Settings / API Tokens -> Generate Bearer Token (`TIMING_API_TOKEN`, optional `TIMING_TEAM_ID`).
- **Minimum Permissions in Code:** Read access to `/api/v1/time-entries`.
- **Provider Fees:** Unverified (depends on Timing Pro/Connect subscription).
- **What Team Can Configure:** Save token via `POST /api/v1/integrations/timing/config` using a test Timing account.
- **Exact Step Requiring Dusten:** Supply your firm Timing API token when ready for firm sync.
- **Test & Expected Result:** `POST /api/v1/integrations/timing/test` + `import` -> imports entries into `SuggestedBillingCapture` (`isConverted: false`, no unauthorized charges).

## 5. CosmoLex (`cosmolex`)
- **Required Account:** CosmoLex firm account with Partner API tier enabled.
- **Where to Obtain Credentials:** CosmoLex Firm Settings / Partner API Portal -> Firm Account ID (`COSMOLEX_FIRM_ID`) and Partner API Key (`COSMOLEX_API_KEY`).
- **Minimum Permissions in Code:** Firm-level access to `time-entries/batch` and `matters/{matterNumber}/ledger-summary`.
- **Provider Fees:** Unverified (CosmoLex Partner API tier may depend on firm plan — confirm with CosmoLex).
- **What Team Can Configure:** Local batch staging (`POST /cosmolex/export-batch`) and sandbox/test config.
- **Exact Step Requiring Dusten:** Confirm CosmoLex Partner API approval and authorize credentials (`COSMOLEX_API_KEY`, `COSMOLEX_FIRM_ID`) — CosmoLex remains your financial System of Record.
- **Test & Expected Result:** `GET /api/v1/integrations/cosmolex/reconcile/:matterId` (read-only) returns ledger summary without mutating trust balances.

## 6. Twilio (Firm Phone & SMS)
- **Required Account:** Twilio account (`console.twilio.com`) with an SMS/Voice-capable phone number (or verified/ported firm number).
- **Minimum Permissions / Credentials:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, plus webhook URLs `/api/v1/communications/webhooks/twilio/sms` and `/voice`.
- **Provider Fees:** Unverified (Twilio per-number / per-minute / per-SMS usage rates apply).
- **Exact Step Requiring Dusten:** Authorize Twilio credentials / firm number forwarding. *(Native Apple Messages/iMessage sync is excluded.)*

## 7. DocuSign, LawPay & JudiciaLink (Optional / Sandbox-Guarded)
- **DocuSign (Sandbox):** `DOCUSIGN_INTEGRATION_KEY`, `DOCUSIGN_SECRET_KEY`, `DOCUSIGN_ACCOUNT_ID`, `DOCUSIGN_CONNECT_HMAC_KEY` (`DOCUSIGN_ENV=demo`).
- **LawPay (Sandbox):** `LAWPAY_SECRET_KEY` (test key only; `sk_live_` blocked), `LAWPAY_TRUST_ACCOUNT_ID`, `LAWPAY_OPERATING_ACCOUNT_ID`, `LAWPAY_WEBHOOK_SECRET` (`LAWPAY_ENV=sandbox`).
- **JudiciaLink (Stage):** `JUDICIALINK_API_KEY`, `JUDICIALINK_FIRM_CODE`, `JUDICIALINK_STAGE_URL` (`JUDICIALINK_ENV=sandbox`).
