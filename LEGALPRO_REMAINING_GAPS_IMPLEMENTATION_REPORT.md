# LegalPro — Remaining Code-Level Gaps Implementation Report

**Date:** December 4, 2026  
**Repository:** `c:\Users\abc\Desktop\yashwant projects\legal-pro`  
**Scope:** Phases A–G code-level remediation from `LEGALPRO_FINAL_NON_DEPLOYMENT_GAPS_AUDIT.md` (no `.env` edits, no live Railway DB schema/data mutations, no live external provider authorizations).

---

## Phase A — Integration Configuration Vault Security
- **File:** [integrations.service.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/integrations/integrations.service.ts)
- **Change:** `IntegrationsService.loadSavedConfigurations()` now checks `hasPersistedVault = fs.existsSync(encPath) || (legacyPath && fs.existsSync(legacyPath))`. When a persisted vault exists and decryption/JSON parsing fails (missing key in production, wrong `INTEGRATIONS_ENCRYPTION_KEY`, or corrupted file), it clears `configCache`, logs only `err.message` (no keys, tokens, or secrets), preserves the existing file on disk, and throws `AppError(..., 500, 'INTEGRATION_VAULT_DECRYPTION_FAILED')` instead of silently returning `{}`.

## Phase B — Communications Validation & Twilio Call Safety
- **Files:**
  - [communication.validation.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/communications/communication.validation.ts)
  - [communication.routes.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/communications/communication.routes.ts)
  - [integrations.service.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/integrations/integrations.service.ts)
- **Changes:**
  - Created `createCommunicationSchema` and `ingestCommunicationSchema` with Zod and wired `validateRequest` onto `POST /api/v1/communications` and `POST /api/v1/communications/ingest`.
  - `ingestCommunicationSchema` enforces `channel` in `['PHONE_CALL', 'SMS', 'OUTLOOK_EMAIL', 'VOIP']` (explicitly rejecting `IPHONE_SYNC`), validates phone/email formats on `senderIdentifier` / `recipientIdentifier`, and bounds string lengths.
  - Replaced `fetchWithRetry` in `IntegrationsService.initiateTwilioCall` (`POST /Calls.json`) with a single-attempt `fetch(..., { signal: AbortSignal.timeout(10000) })` and timeout guidance so non-idempotent outbound voice calls are never blindly retried. `sendTwilioSms` also uses single-attempt `fetch` with a 10s timeout.

## Phase C — SuggestedBilling Review Persistence
- **Files:**
  - [time.types.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/time/time.types.ts)
  - [time.service.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/time/time.service.ts)
  - [time.controller.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/time/time.controller.ts)
  - [time.routes.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/time/time.routes.ts)
  - [timeService.js](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/frontend/src/services/timeService.js)
  - [SuggestedBilling.jsx](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/frontend/src/features/time-tracking/pages/SuggestedBilling.jsx)
- **Changes:**
  - Added `PATCH /api/v1/time/suggested-billing/:id/review` (`TimeController.markSuggestedBillingReviewed` / `TimeService.markSuggestedBillingReviewed`), persisting `SUGGESTED_BILLING_REVIEWED` (`reviewStatus`, `reviewNote`, `reviewedAt`) in MySQL `audit_logs` without altering live Railway `suggested_billing_captures` schema.
  - `TimeService.getSuggestedBilling()` hydrates `reviewStatus` and `reviewNote` from the latest `SUGGESTED_BILLING_REVIEWED` record ordered by `timestamp: 'desc'`.
  - `SuggestedBilling.jsx` `handleMarkUncertainReviewed` now persists asynchronously via `timeService.reviewSuggestedBilling` and shows error toasts on failure.

## Phase D — Third-Party Integration Fixes
- **Files:**
  - [integrations.types.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/integrations/integrations.types.ts)
  - [integrations.service.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/integrations/integrations.service.ts)
  - [oauth-token-vault.service.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/integrations/oauth-token-vault.service.ts)
  - [dropbox.service.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/integrations/dropbox.service.ts)
  - [timing.service.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/integrations/timing.service.ts)
  - [integrations.controller.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/integrations/integrations.controller.ts)
  - [ExternalIntegrations.jsx](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/frontend/src/features/settings/pages/ExternalIntegrations.jsx)
  - [BillableHours.jsx](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/frontend/src/features/billing/pages/BillableHours.jsx)
- **Changes:**
  - **Non-Secret Hydration:** `getStatuses()` returns `savedConfig` (non-secret identifiers/URLs/folders/env) and `configuredSecrets` (field names only). `ExternalIntegrations.jsx` pre-populates `savedConfig` in `handleOpenConfig`, shows `"Configured on server — leave blank to keep existing"` on saved secret fields, and allows `Test Connection` without re-entering saved server secrets.
  - **Dropbox Refresh & Rotation:** `DropboxService.getValidAccessToken()` preserves `data.refresh_token || refreshToken` and `scopes`, and `IntegrationsService.testConnection('dropbox')` auto-refreshes expired stored tokens before checking `/2/users/get_current_account`.
  - **Provider-Specific Disconnect:** `IntegrationsService.disconnect()` performs best-effort upstream revocation for Dropbox (`/2/auth/token/revoke`) and DocuSign (`/oauth/revoke`), reports `upstreamRevoked` honestly, clears `documentMappings` & `webhookSubscriptions` via `OAuthTokenVaultService.clearProviderState()`, and preserves shared `m365` tokens while `onedrive` remains configured (and vice versa).
  - **LawPay Guard:** `testConnection('lawpay')` uses `Bearer` auth consistently with `SandboxProvidersService` and blocks `sk_live_` keys when `LAWPAY_ENV=sandbox` (`LIVE_PAYMENT_PROHIBITED`).
  - **Timing `daysBack` & `TIMING_TEAM_ID`:** `TimingService.importActivities` and `IntegrationsController.importTimingActivities` accept `daysBack` (1–365) to compute `start_date_min`, and attach `team_id` when `TIMING_TEAM_ID` is configured.
  - **BillableHours Batch Transmit:** Added `Transmit to CosmoLex` action in `BillableHours.jsx` calling `POST /integrations/cosmolex/transmit-batch` alongside `Stage Export`.

## Phase E — Client Portal Security & Signature Modal
- **Files:**
  - [portal.service.ts](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/backend/src/modules/portal/portal.service.ts)
  - [ClientPortalDashboard.jsx](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/frontend/src/features/portal/ClientPortalDashboard.jsx)
- **Changes:**
  - **Upload Magic-Byte & Path Validation:** Added `validatePortalUploadBuffer` rejecting empty uploads, executable/script headers (`MZ`, ELF, `#!`, `<script`, `<?php`), extension/header mismatches (`.pdf`, `.png`, `.jpg`/`.jpeg`, `.docx`, `.doc`, `.txt`), and directory traversal. Integrated optional `OcrService.extract` safely inside `try/catch`.
  - **Signature Image Validation & Vault Storage:** Added `validateAndDecodeSignatureImage` verifying PNG/JPEG magic bytes and a 200 KB cap, persisting valid signature images into `StorageService` (`vault/{matterId}/signatures/...`) and recording `signatureStorageKey` + `signatureImageSha256` in `audit_logs`.
  - **Signature Modal UI:** Replaced `window.prompt` in `ClientPortalDashboard.jsx` with a React confirmation modal (`signModalDoc`, loading/error/cancel states).
  - **Duplicate Client Email Read-Only Finding & Mitigation:** Live DB check found `8` clients, `0` null emails, and `3` duplicate email groups (`test@gmail.com`: 2, `testlink@example.com`: 3, `veer@gmail.com`: 2). Because applying `@unique` on `Client.email` would fail on existing live rows without data cleanup, `ClientPortalService.authenticateClient` now rejects ambiguous multi-record logins with `AMBIGUOUS_CLIENT_EMAIL` instead of silently picking `findFirst`.

## Phase F — `communications.source_identifier` Review
- Read-only DB check confirmed `0` rows in `communications` (`0` nulls, `0` duplicates).
- `CommunicationService.ingestCommunication` and `OAuthTokenVaultService.hasProcessedWebhookEvent` already enforce application-level deduplication.
- No unapplied `schema.prisma` drift was introduced; an additive `UNIQUE` index on `communications(source_identifier)` can be applied during a planned migration window if desired.

## Phase G — Verification Summary (Latest Run)
- `backend` `npm run build` (`tsc`): **0 errors**
- `frontend` `npm run build` (`vite build`): **0 errors** (`built in 9.23s`)
- `phase-a-e-remaining-gaps.test.ts`: **15/15 passed**
- `phase1-4-remediation-verification.test.ts`: **8/8 passed**
- `all-integrations-production-ready.test.ts`: **17/17 passed**
- `password-reset-mail.test.ts`: **4/4 passed**
- `client-portal.test.ts`: **8/8 passed**
- `settlement-acceptance-scenarios-a-b.test.ts`: **2/2 scenarios passed**
- `efiling-compilers.test.ts`: **3/3 passed**
- `demo-isolation-and-invitation.test.ts`: **2/2 suites passed**
