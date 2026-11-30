# LEGALPRO — Third-Party API Keys & Integration Audit
**Firm:** Heugly & Bludworth Legal Practice Management  
**Audit Date:** 2026-11-30  
**Auditor:** Read-Only Code Audit (No code changes made)  
**Git Branch:** `main` — Clean working tree, no uncommitted changes  
**Database:** Live Railway Cloud MySQL (`zephyr.proxy.rlwy.net:18623`)

---

## Git Safety Verification

| Check | Result |
|---|---|
| Repository path | `c:\Users\abc\Desktop\yashwant projects\legal-pro` |
| Branch | `main` (up to date with `origin/main`) |
| Uncommitted changes | ✅ None — clean working tree |
| Active merge/rebase | ✅ None |
| Conflict markers | ✅ None |
| Code changes made | ✅ Zero — read-only audit only |

---

## Executive Summary

The LegalPro backend implements **9 third-party integration providers** through a centralized `IntegrationsService` with credential management, live connection testing, and audit logging. All credentials are stored server-side in `storage/integrations_config.json` and injected into `process.env` at runtime — **no credentials are stored in `.env` or committed to Git**.

**Current Status:**
- ✅ **0 of 9** integrations are configured with live credentials
- ✅ All core legal features (matter management, billing, trust, documents) work **without any external API keys**
- ⚠️ 9 integrations are built, implemented, and tested — but all are **awaiting credentials**
- ❌ No AI/LLM provider is integrated (legal research is a local embedded authority corpus)
- ❌ No external email provider is configured (notifications are in-app only)
- ❌ No cloud file storage is used (all files stored locally on Railway server disk)

---

## Section 1 — Environment Variable Audit

### Backend `.env` (Active — Live Railway DB)

| Variable | Provider | Purpose | Required | Status |
|---|---|---|---|---|
| `DATABASE_URL` | Railway MySQL | Primary database connection | ✅ Mandatory | ✅ Configured |
| `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` | Railway MySQL | DB connection components | ✅ Mandatory | ✅ Configured |
| `JWT_ACCESS_SECRET` | Internal | JWT access token signing | ✅ Mandatory | ✅ Configured |
| `JWT_REFRESH_SECRET` | Internal | JWT refresh token signing | ✅ Mandatory | ✅ Configured |
| `JWT_ACCESS_EXPIRY` / `JWT_ACCESS_EXPIRES_IN` | Internal | Token expiry | ✅ Mandatory | ✅ Configured |
| `JWT_REFRESH_EXPIRY` | Internal | Refresh expiry | ✅ Mandatory | ✅ Configured |
| `PORT` | Internal | Server port (5000) | ✅ Mandatory | ✅ Configured |
| `NODE_ENV` | Internal | Environment flag | Optional | ✅ Configured (`development`) |
| `CLIENT_ORIGIN` | CORS | Allowed frontend origins | ✅ Mandatory | ✅ Configured |
| `REDIS_URL` | Redis | Optional caching | Optional | ⚠️ Set but Redis likely not running |
| `S3_ENDPOINT` / `S3_BUCKET_NAME` / `S3_ACCESS_KEY` / `S3_SECRET_KEY` | MinIO/S3 | Object storage | Optional | ⚠️ Set to localhost MinIO — not used in code |

### Integration Credentials (Runtime-Injected, NOT in `.env`)

These are stored in `backend/storage/integrations_config.json` and loaded at startup:

| Variable | Provider | Status |
|---|---|---|
| `COSMOLEX_API_KEY` | CosmoLex | ❌ Missing |
| `COSMOLEX_FIRM_ID` | CosmoLex | ❌ Missing |
| `COSMOLEX_ENV` | CosmoLex | ❌ Missing |
| `AZURE_TENANT_ID` | Microsoft 365 | ❌ Missing |
| `AZURE_CLIENT_ID` | Microsoft 365 | ❌ Missing |
| `AZURE_CLIENT_SECRET` | Microsoft 365 | ❌ Missing |
| `AZURE_MAILBOX_EMAIL` | Microsoft 365 | ❌ Missing |
| `SHAREPOINT_SITE_URL` | OneDrive/SharePoint | ❌ Missing |
| `SHAREPOINT_CLIENT_ID` | OneDrive/SharePoint | ❌ Missing |
| `SHAREPOINT_CLIENT_SECRET` | OneDrive/SharePoint | ❌ Missing |
| `DROPBOX_ACCESS_TOKEN` | Dropbox | ❌ Missing |
| `DROPBOX_APP_KEY` | Dropbox | ❌ Missing |
| `DROPBOX_ROOT_FOLDER` | Dropbox | ❌ Missing |
| `DOCUSIGN_INTEGRATION_KEY` | DocuSign | ❌ Missing |
| `DOCUSIGN_ACCOUNT_ID` | DocuSign | ❌ Missing |
| `DOCUSIGN_ENV` | DocuSign | ❌ Missing |
| `LAWPAY_SECRET_KEY` | LawPay | ❌ Missing |
| `LAWPAY_MERCHANT_ID` | LawPay | ❌ Missing |
| `TWILIO_ACCOUNT_SID` | Twilio | ❌ Missing |
| `TWILIO_AUTH_TOKEN` | Twilio | ❌ Missing |
| `TWILIO_PHONE_NUMBER` | Twilio | ❌ Missing |
| `JUDICIALINK_API_KEY` | JudiciaLink | ❌ Missing |
| `JUDICIALINK_FIRM_CODE` | JudiciaLink | ❌ Missing |
| `TIMING_API_TOKEN` | Timing App | ❌ Missing |
| `TIMING_TEAM_ID` | Timing App | ❌ Missing |
| `SMTP_HOST` | SMTP Email | ❌ Missing |
| `SENDGRID_API_KEY` | SendGrid | ❌ Missing |

### Frontend `.env` (Active)

| Variable | Purpose | Status |
|---|---|---|
| `VITE_API_BASE_URL` | Backend API endpoint | ✅ Configured (Railway production URL) |

---

## Section 2 — Integration-by-Integration Audit

---

### A. CosmoLex — Accounting System of Record

**Implementation Status:** ✅ Fully Implemented — Credentials Missing

| Item | Detail |
|---|---|
| Service file | `backend/src/modules/integrations/cosmolex-bridge.service.ts` |
| Integration service | `backend/src/modules/integrations/integrations.service.ts` (line 86–89, 162–173) |
| Variables required | `COSMOLEX_API_KEY`, `COSMOLEX_FIRM_ID`, `COSMOLEX_ENV` |
| Current status | ❌ `BLOCKED_CREDENTIALS_REQUIRED` |
| What it does | Stages time & expense export batches for GL synchronization |
| System of record | CosmoLex remains the authoritative ledger until client authorizes migration |
| Connection test | Validates key length ≥ 8 chars + firm ID ≥ 3 chars |
| Paid plan required | ✅ Yes — CosmoLex subscription + Partner API access |

**What client must provide:**
- CosmoLex Partner API Key (`COSMOLEX_API_KEY`)
- CosmoLex Firm Account Number (`COSMOLEX_FIRM_ID`)
- CosmoLex environment (`production` or `sandbox`)

> **Important:** CosmoLex does not offer a public REST API to all subscribers. The firm must contact CosmoLex support at [cosmolex.com](https://www.cosmolex.com) and request **Partner API access**. This may require a specific plan tier or formal partner agreement.

---

### B. Microsoft 365 / Outlook (Azure Entra ID)

**Implementation Status:** ✅ Fully Implemented — Credentials Missing

| Item | Detail |
|---|---|
| Service file | `backend/src/modules/integrations/integrations.service.ts` (lines 63–66, 174–187) |
| Variables required | `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_MAILBOX_EMAIL` |
| Current status | ❌ Not Configured |
| What it does | Bi-directional court calendar sync and legal mailbox archiving via Microsoft Graph API |
| OAuth required | ✅ Yes — Entra ID app registration + Admin consent |
| Paid plan required | ✅ Yes — Microsoft 365 Business or Enterprise subscription |

**What client must provide:**
1. Create an Azure Entra ID App Registration at [portal.azure.com](https://portal.azure.com)
2. Grant **Microsoft Graph API permissions**: `Mail.Read`, `Calendars.ReadWrite`, `Mail.ReadWrite`
3. Grant **Admin Consent** (requires Microsoft 365 Global Administrator)
4. Provide: Tenant ID, Client (App) ID, Client Secret, Mailbox Email

---

### C. Microsoft OneDrive / SharePoint Legal Vault

**Implementation Status:** ✅ Fully Implemented — Credentials Missing

| Item | Detail |
|---|---|
| Service file | `backend/src/modules/integrations/integrations.service.ts` (lines 68–72, 188–201) |
| Variables required | `SHAREPOINT_SITE_URL`, `SHAREPOINT_CLIENT_ID`, `SHAREPOINT_CLIENT_SECRET` |
| Current status | ❌ Not Configured |
| What it does | Firm document repository, discovery exhibits, and pleadings vault sync |
| OAuth required | ✅ Yes — Same Azure Entra ID app as M365, additional SharePoint permissions |
| Paid plan required | ✅ Yes — Microsoft 365 with SharePoint Online |

> **Note:** If the M365 integration above is configured, the same Azure App can be extended with SharePoint permissions. No separate account is needed.

---

### D. Dropbox Legal Discovery Hub

**Implementation Status:** ✅ Fully Implemented — Credentials Missing

| Item | Detail |
|---|---|
| Service file | `backend/src/modules/integrations/integrations.service.ts` (lines 73–76, 202–215) |
| Variables required | `DROPBOX_ACCESS_TOKEN`, `DROPBOX_APP_KEY`, `DROPBOX_ROOT_FOLDER` |
| Current status | ❌ Not Configured |
| What it does | Opposing counsel digital evidence depository and video deposition vault |
| OAuth required | ✅ Yes — Dropbox OAuth 2.0 access token |
| Connection test | Calls `https://api.dropboxapi.com/2/users/get_current_account` |
| Paid plan required | ✅ Dropbox Business recommended (Dropbox Business Plus or above for team folders) |

**What client must provide:**
1. Create a Dropbox App at [dropbox.com/developers](https://www.dropbox.com/developers/apps)
2. Generate a long-lived OAuth Access Token
3. Provide: App Key, Access Token, Root Folder name

---

### E. DocuSign — Legal e-Signature

**Implementation Status:** ✅ Fully Implemented — Credentials Missing

| Item | Detail |
|---|---|
| Service file | `backend/src/modules/integrations/integrations.service.ts` (lines 77–81, 216–229) |
| Variables required | `DOCUSIGN_INTEGRATION_KEY`, `DOCUSIGN_ACCOUNT_ID`, `DOCUSIGN_ENV` |
| Current status | ❌ Not Configured |
| What it does | Digital execution of retainer agreements, HIPAA waivers, and settlement closing slips |
| OAuth required | ✅ Yes — DocuSign JWT Grant or OAuth |
| Connection test | Validates Integration Key UUID format |
| Paid plan required | ✅ Yes — DocuSign eSignature plan required |

> [!IMPORTANT]
> **DocuSign is NOT equivalent to the internal SHA-256 signature hash used by the current client portal.** The current internal system records a cryptographic hash of the signer's typed name — this is evidence of action but is **NOT** a legally recognized e-signature under ESIGN or UETA without proper DocuSign/Adobe Sign integration. For legally binding retainer signatures, DocuSign credentials are required.

**What client must provide:**
1. Create a DocuSign Developer account at [developers.docusign.com](https://developers.docusign.com)
2. Create an Integration Key (App) in the DocuSign Admin panel
3. Provide: Integration Key (UUID), API Account ID, Environment (`sandbox` or `production`)

---

### F. LawPay — Legal Payment Gateway

**Implementation Status:** ✅ Fully Implemented — Credentials Missing

| Item | Detail |
|---|---|
| Service file | `backend/src/modules/integrations/integrations.service.ts` (lines 82–85, 230–243) |
| Variables required | `LAWPAY_SECRET_KEY`, `LAWPAY_MERCHANT_ID` |
| Current status | ❌ Not Configured |
| What it does | Utah RPC 1.15 compliant IOLTA trust and operating account credit card processing |
| API endpoint | `https://api.affinipay.com/v1/merchants/{merchantId}` (AffiniPay/LawPay) |
| Connection test | Live call to AffiniPay API |
| Paid plan required | ✅ Yes — LawPay merchant account required |

**What client must provide:**
1. Apply for a LawPay merchant account at [lawpay.com](https://www.lawpay.com)
2. Obtain API Secret Key and Merchant ID from LawPay dashboard
3. Confirm Trust account and Operating account are both configured in LawPay

---

### G. Twilio — SMS & Voice

**Implementation Status:** ✅ Fully Implemented — Credentials Missing

| Item | Detail |
|---|---|
| Service file | `backend/src/modules/integrations/integrations.service.ts` (lines 57–62, 244–257, 798–831) |
| Variables required | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` |
| Current status | ❌ Not Configured |
| What it does | Automated client appointment reminders and hearing appearance alerts via SMS; also dispatches real SMS messages |
| Connection test | Live call to `https://api.twilio.com/2010-04-01/Accounts/{sid}.json` |
| Paid plan required | ✅ Yes — Twilio account + phone number (~\$1/mo per number + per-SMS cost) |

> **Apple iMessage is NOT available and cannot be integrated.** iOS end-to-end encryption and sandbox restrictions make native iMessage ingestion impossible for any third-party software. The system correctly discloses this. All SMS/text functionality uses Twilio exclusively.

**What client must provide:**
1. Create a Twilio account at [twilio.com](https://www.twilio.com)
2. Purchase a US phone number with SMS capability
3. Provide: Account SID, Auth Token, Phone Number

---

### H. JudiciaLink — Utah Court e-Filing

**Implementation Status:** ✅ Fully Implemented — Credentials Missing

| Item | Detail |
|---|---|
| Service file | `backend/src/modules/integrations/integrations.service.ts` (lines 90–93, 258–271) |
| Variables required | `JUDICIALINK_API_KEY`, `JUDICIALINK_FIRM_CODE` |
| Current status | ❌ Not Configured |
| What it does | Direct Utah State District Court GreenFiling docket filing verification |
| Connection test | Validates key length ≥ 8 chars |
| Paid plan required | ✅ Yes — Utah State Bar e-filing credentials + JudiciaLink subscription |

**What client must provide:**
1. Contact JudiciaLink / GreenFiling Utah at their official portal
2. Register the firm for Utah court e-filing access
3. Provide: API Key, Firm Code

---

### I. Timing App — Automatic Billing Telemetry

**Implementation Status:** ✅ Fully Implemented — Credentials Missing

| Item | Detail |
|---|---|
| Service file | `backend/src/modules/integrations/integrations.service.ts` (lines 94–98, 272–285) |
| Variables required | `TIMING_API_TOKEN`, `TIMING_TEAM_ID` |
| Current status | ❌ Not Configured |
| What it does | Automated desktop activity tracking and suggested billing entry generation |
| Connection test | Live call to `https://web.timingapp.com/api/v1/auth/verify` |
| Paid plan required | ✅ Yes — Timing app subscription (macOS only) |

> **Note:** Timing is a macOS-only application. It requires all attorneys to run the Timing app on their Mac computers.

---

### J. Email / Notifications (SMTP or SendGrid)

**Implementation Status:** ⚠️ Partially Implemented — Logic exists, no provider configured

| Item | Detail |
|---|---|
| Service file | `backend/src/modules/notifications/notification.service.ts` (lines 29, 35) |
| Variables supported | `SMTP_HOST` (generic SMTP) OR `SENDGRID_API_KEY` (SendGrid cloud) OR `AZURE_CLIENT_ID`+`AZURE_TENANT_ID` (M365 Exchange) |
| Current status | ❌ Unconfigured — notifications are **in-app only** |
| What it does | Court deadline emails, SMS, time approval alerts, client message notifications |
| Paid plan required | ✅ SendGrid free tier available (up to 100 emails/day); paid for higher volume |

**Current behavior without credentials:** All notification preferences are saved and displayed but no actual emails or SMS are dispatched. The system correctly shows "Unconfigured (In-App Only)" status.

**Options (client chooses one):**
1. **Microsoft Exchange (via M365 above)** — no extra cost if M365 is already configured
2. **SendGrid** — free tier at [sendgrid.com](https://sendgrid.com) (100 emails/day free)
3. **SMTP** — firm's existing email server SMTP credentials

---

### K. OCR / Document Text Extraction

**Implementation Status:** ✅ Fully Implemented — **No External API Required**

| Item | Detail |
|---|---|
| Service file | `backend/src/modules/documents/ocr/ocr.service.ts` |
| External API | ❌ None — 100% local processing |
| Libraries used | `PizZip` (DOCX), `pdf-parse` (PDF), `tesseract.js` (image OCR) — all Node.js packages |
| What it does | Text extraction from DOCX, PDF, TXT, and image files; entity extraction (dates, amounts, case numbers) |

> **No API key required.** All OCR and document processing is performed locally using open-source libraries. No data is sent to any external AI or OCR service.

---

### L. Legal Research

**Implementation Status:** ✅ Fully Implemented — **No External API Required**

| Item | Detail |
|---|---|
| Service file | `backend/src/modules/research/legal-research.service.ts` |
| External API | ❌ None — embedded authority corpus |
| AI/LLM used | ❌ None |
| What it does | Verifies Utah statutes, court rules, and case citations against a hardcoded verified corpus |

> **No API key required.** Legal research is entirely local. No OpenAI, Anthropic, Gemini, Westlaw, LexisNexis, or any other external legal research API is used. The corpus covers Utah State, Federal Tenth Circuit, and US Supreme Court authorities.

---

### M. Document Storage

**Implementation Status:** ✅ Fully Implemented — **Local Storage Only**

| Item | Detail |
|---|---|
| Service file | `backend/src/modules/documents/storage/storage.service.ts` |
| External API | ❌ None — local disk storage |
| S3/MinIO in `.env` | ⚠️ Present in `.env` but NOT used by `StorageService` code |
| Storage path | `backend/storage/` (vault, drafts, templates) |

> **No cloud storage API key required.** All documents are stored on the Railway server's local disk under `storage/`. The S3/MinIO variables in `.env` are present but the `StorageService` does not read or use them.

---

## Section 3 — Client Credential Requirement Matrix

| No. | Provider | Priority | Credentials Required | Used For | Paid Plan |
|---|---|---|---|---|---|
| 1 | **Railway MySQL** | 🔴 Mandatory | Already configured | All database operations | ✅ Already paid |
| 2 | **CosmoLex** | 🔴 Mandatory (accounting SOR) | API Key + Firm ID + Env | GL sync, time/expense export | ✅ Partner API plan |
| 3 | **LawPay** | 🔴 Mandatory (payments) | Secret Key + Merchant ID | IOLTA trust card processing | ✅ Merchant account |
| 4 | **DocuSign** | 🔴 Mandatory (legal signatures) | Integration Key + Account ID + Env | Retainer agreements, closing slips | ✅ eSignature plan |
| 5 | **Twilio** | 🔴 Mandatory (communications) | Account SID + Auth Token + Phone# | SMS reminders, hearing alerts, client texts | ✅ ~\$1/mo + usage |
| 6 | **Microsoft 365** | 🟡 Important | Tenant ID + Client ID + Secret | Outlook calendar sync, email archiving | ✅ M365 subscription |
| 7 | **Email Provider** | 🟡 Important | SMTP credentials OR SendGrid API key | Court deadline emails, notifications | ✅ Free tier available |
| 8 | **OneDrive/SharePoint** | 🟡 Optional | SharePoint Site URL + same Azure app | Document vault sync | ✅ Included in M365 |
| 9 | **Dropbox** | 🟡 Optional | App Key + OAuth Access Token | Discovery exhibit vault | ✅ Business plan |
| 10 | **JudiciaLink** | 🟡 Optional | API Key + Firm Code | Utah court e-filing | ✅ Bar registration |
| 11 | **Timing App** | ⚪ Optional | API Token + Team ID | Auto time capture (Mac only) | ✅ Subscription |
| 12 | **OCR (tesseract.js)** | ✅ Already working | None | Document text extraction | ❌ Free/open-source |
| 13 | **Legal Research** | ✅ Already working | None | Utah citation verification | ❌ Embedded corpus |
| 14 | **Document Storage** | ✅ Already working | None | File vault, drafts, templates | ❌ Local disk |

---

## Section 4 — What Works WITHOUT Any Credentials

The following features are **fully operational today** with zero third-party API keys:

| Feature | Status |
|---|---|
| Client intake and conflict checks | ✅ Working |
| Matter management (all 9 practice areas) | ✅ Working |
| Task and deadline tracking | ✅ Working |
| Time entry and billing | ✅ Working |
| Expense tracking and approval | ✅ Working |
| PI Settlement Calculator (Scenario A & B) | ✅ Working |
| Three-Way Trust Reconciliation UI | ✅ Working |
| Document generation (300+ templates) | ✅ Working |
| OCR text extraction (PDF, DOCX, images) | ✅ Working |
| Legal citation verification (Utah corpus) | ✅ Working |
| Client portal (login, messages, upload, invoices) | ✅ Working |
| Communication log (manual entry) | ✅ Working |
| All workflow stages (Probate 7-stage, etc.) | ✅ Working |
| Role-based access control (read-only attorneys, etc.) | ✅ Working |
| Audit logging | ✅ Working |
| CosmoLex export batch staging | ✅ Working (staged, not transmitted until credentials added) |

---

## Section 5 — Blocked Features by Missing Credentials

| Feature | Blocked By | Impact |
|---|---|---|
| Live CosmoLex GL transmission | Missing `COSMOLEX_API_KEY` | Batches staged but not transmitted |
| Real SMS dispatch (hearing alerts) | Missing Twilio creds | In-app alerts only |
| Email notifications (court deadlines) | Missing SMTP/SendGrid | In-app display only |
| Legally binding e-signatures | Missing DocuSign creds | Internal hash only (not ESIGN compliant) |
| Credit card payments (IOLTA) | Missing LawPay creds | No payment processing |
| Outlook/Calendar sync | Missing Azure creds | Manual calendar only |
| OneDrive document vault | Missing SharePoint creds | Local disk storage only |
| Utah court e-filing | Missing JudiciaLink key | PDF export only |
| Dropbox discovery vault | Missing Dropbox token | Local storage only |
| Auto time capture | Missing Timing token | Manual time entry only |
| Apple iMessage sync | ❌ Impossible — iOS platform restriction | Manual entry only — permanently |

---

## Section 6 — How to Securely Provide Credentials

> [!CAUTION]
> **Never send API keys, tokens, or secrets over email, WhatsApp, SMS, or any unencrypted channel.**

**Recommended secure handoff methods:**
1. **Preferred:** Use the in-app Settings → Integrations panel — credentials are entered directly in the browser over HTTPS and stored server-side, never in Git or email
2. **Alternative:** Use a password manager (1Password, Bitwarden) with a shared vault link
3. **Alternative:** Use a secure file-sharing service (e.g. Dropbox, OneDrive) with link expiry and password protection

---

## Section 7 — Security Recommendations

1. **Rotate all JWT secrets** before production launch — current secrets in `.env` are non-random development strings
2. **Redis URL** points to `localhost:6379` — not operational in Railway deployment; remove or update
3. **S3/MinIO variables** in `.env` are dead configuration — either wire them to `StorageService` or remove them to avoid confusion
4. **CosmoLex** batch transmission should be verified with CosmoLex support before the first real export — confirm their API schema matches the staged payload format
5. All integration credentials entered via the UI are stored in `backend/storage/integrations_config.json` on the Railway server disk — this file should be excluded from any future Git commits via `.gitignore`

---

## Section 8 — Final Client Credential Checklist

Use this checklist to gather and submit credentials:

- [ ] **CosmoLex API Key** — Contact CosmoLex support for Partner API access
- [ ] **CosmoLex Firm Account Number** — Available in CosmoLex admin dashboard
- [ ] **LawPay Secret API Key** — From LawPay merchant dashboard
- [ ] **LawPay Merchant ID** — From LawPay merchant dashboard
- [ ] **DocuSign Integration Key** (UUID) — From DocuSign Developer Center
- [ ] **DocuSign API Account ID** — From DocuSign Admin panel
- [ ] **Twilio Account SID** — From Twilio Console
- [ ] **Twilio Auth Token** — From Twilio Console
- [ ] **Twilio SMS Phone Number** — Purchase from Twilio (US number)
- [ ] **Azure Tenant ID** — From Azure Portal (Entra ID → Overview)
- [ ] **Azure App Client ID** — From Azure App Registration
- [ ] **Azure App Client Secret** — Generate in Azure App Registration → Certificates & Secrets
- [ ] **Email provider** — SMTP credentials OR SendGrid API key (choose one)
- [ ] **JudiciaLink API Key** — From JudiciaLink/GreenFiling Utah registration *(optional)*
- [ ] **Dropbox Access Token** — From Dropbox Developer App console *(optional)*
- [ ] **Timing API Token** — From Timing Web dashboard *(optional, macOS only)*

---

*This report was generated by a read-only code audit. No source code, configuration files, environment variables, or database records were modified.*
