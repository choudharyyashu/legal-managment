# LegalPro — Client Handover & Verification Pack (2026-12-24)

> **Purpose:** Reproducible, honest handover package for Dusten (`utahslawyers`) covering the three core demonstrations, the 5 priority third-party integrations, security rotation steps, and remaining client inputs.

---

## 1. Three Core Demonstrations — Step-by-Step Guide

### Demo 1: Personal Injury Settlement & Closing Statements (`$60,000` → `$60,500`)
- **Test Matter:** `26-PI-0102` (*DEMO TEST Client Two v. DEMO TEST Driver Two, DEMO TEST Insurer Two*) — Client `CLI-1004`
- **Fresh Generated Files:**
  - `docs/client-demo-pack-2026-12-24/settlement-statements/Statement-1-Scenario-A-60000.{docx,pdf}`
  - `docs/client-demo-pack-2026-12-24/settlement-statements/Statement-2-Scenario-B-60500.{docx,pdf}`
- **Live DB Records:**
  - **v1 (`DRAFT`, linked to `DFT-26-0028`):** Gross `$100,000.00`, Fee `30%` (`$30,000.00`), Posted Expenses `$3,000.00` (`$400` filing + `$600` records + `$2,000` expert), Lien `$7,000.00` → **`$60,000.00` Net to Client**.
  - **v2 (`APPROVED`, `isImmutable: true`, linked to `DFT-26-0030`):** Lien updated to `$6,500.00` (without re-entering expenses or fee) → **`$60,500.00` Net to Client**.
- **Steps to Repeat in App:**
  1. Open **Clients & Matters → `26-PI-0102` → Personal Injury Workspace → Settlement Calculator**.
  2. Verify Gross `$100,000`, signed `30%` fee, auto-pulled Billing expenses (`$3,000`), and Lien Register (`$7,000` / `$6,500`).
  3. Open **Documents → Drafts** and search `26-PI-0102` to inspect `DFT-26-0028` and `DFT-26-0030`.
- **Note:** Approval evidence on v2 uses demo text (`DEMO TEST sample approval. Not a real client signature.`).

### Demo 2: Independent Trust Accounting & Three-Way Reconciliation
- **Live Ledger Balances (with CosmoLex disconnected):**
  - `GL 2100` (Trust Liability): **`$5,000.00`** net credit (`$205,000` CR − `$200,000` DR, 12 entries).
  - `TRU-26-0001` (`26-PI-0101`, `CLI-1003`): **`$5,000.00`**.
  - `TRU-26-0002` (`26-PI-0102`, `CLI-1004`): **`$0.00`** (fully disbursed after v2 settlement).
- **Sample Verification Pack:**
  - `docs/client-demo-pack-2026-12-24/trust-reconciliation/SAMPLE_IOLTA_BANK_STATEMENT_DEC_2026.csv`
  - `docs/client-demo-pack-2026-12-24/trust-reconciliation/THREE_WAY_RECONCILIATION_SAMPLE_REPORT.md`
- **Important Distinction:** `three_way_reconciliations` currently has **`0` saved rows** in the live DB. Once the firm provides the official December 2026 bank statement CSV, run the reconciliation in **Billing & Accounting → Trust Reconciliation** and sign off.

### Demo 3: Automated Word & PDF Document Generation (`300` Catalog + `16` Priority Pairs)
- **Full 300-Item Local Engine Matrix:**
  - `LEGALPRO_300_AUTOMATION_CLIENT_STATUS.csv` — **`300 / 300` valid DOCX + PDF**, **`0` failures**, **`0` `[object Object]`** (`14` built-in prose ready, `286` awaiting firm-approved legal wording).
  - `docs/audits/CATALOG_300_LOCAL_MATRIX_REPORT_2026-12-24.md`
- **Fresh 16 Priority Word/PDF Pairs (LibreOffice-rendered locally):**
  - `docs/client-demo-pack-2026-12-24/16-documents/`
  - All generated with unified address `136 E South Temple, Suite 1400, Salt Lake City, UT 84111`, draft footer mark (`DRAFT - NOT APPROVED BY AN ATTORNEY`), and synthetic medical provider addresses populated for `CAT-112` & `CAT-113`.
- **Intake Linkage Verified:** `INT-26-0001` (*Apex Logistics LLC*) → `CLI-1001` → `26-CIV-0101` (`Active`). *(Separate demo matter `26-FAM-0101` belongs to `CLI-1004`.)*

---

## 2. Five Priority Third-Party Integrations — Setup, Permissions & Fees

All provider credentials remain unconfigured so **no live provider calls or charges** can occur before authorization. Navigate to **Reports & Settings → Integrations & Cloud** (`/settings/integrations`) after `INTEGRATIONS_ENCRYPTION_KEY` is set on the backend.

| Provider | What Firm Needs to Authorize | Minimum Permissions / Scopes | Typical Provider Fee | Blocked Test Until Authorized |
|---|---|---|---|---|
| **Microsoft 365 / Outlook** | Azure AD App Registration (`Tenant ID`, `Client ID`, `Client Secret`) + OAuth consent | `Mail.ReadWrite`, `Calendars.ReadWrite`, `offline_access`, `User.Read` | Included in existing M365 plan | Match email+attachment to matter; reschedule calendar event with 1 updated copy |
| **Dropbox Business** | Dropbox App Console (`App Key`, `App Secret`, OAuth token, Root Folder) | `files.content.read`, `files.content.write`, `files.metadata.read` | Included in existing Dropbox plan | Save generated doc to matter folder; revise version without duplicate file |
| **OneDrive / SharePoint** | Azure AD App (`Site URL`, `Library Name`, `Client ID`, `Client Secret`) | `Files.ReadWrite.All` or `Sites.Selected` (recommended least privilege) | Included in existing M365 plan | Save/version doc in SharePoint matter library |
| **Timing** | Timing Web App (`Developer API Token`, `Team ID`) | Read-only time entries & project export scope | Included in existing Timing subscription | Import activity → match matter → approve → repeat import (no duplicates) |
| **CosmoLex** | CosmoLex Partner/API access (`Firm Account ID`, `API Key / OAuth`) | Read matters/contacts; write time/expense entries (sandbox first) | Confirm API access fee directly with CosmoLex | Post approved test entry & reconcile to same matter |

*(Optional later: DocuSign sandbox/prod, LawPay merchant account, Twilio SMS/voice number, JudiciaLink Utah e-filing credentials. Note: direct auto-capture of existing personal iPhone SMS/iMessage history is blocked by Apple iOS platform restrictions.)*

---

## 3. Super Admin Security & Rotation Checklist

Before connecting any live provider credentials:
1. Rotate the Super Admin password previously shared in Fiverr chat (use **Settings → Security & Access → Change Password** or send a single-use staff invitation for a fresh Managing Partner account).
2. Confirm existing sessions are invalidated upon password change (built into backend token-versioning).
3. Ensure **`NODE_ENV=production`** is set on Railway and verify via `GET /api/v1/health` (check `server.commitSha`, `server.nodeEnv === "production"`, and `capabilities.libreOffice.available === true`).
4. Verify production frontend login has **no quick-login demo buttons** (guarded by `import.meta.env.DEV` in `Login.jsx` — already excluded from production builds).

---

## 4. Honest Completion & Remaining Items Summary

| Area | Status | Notes |
|---|---|---|
| Internal Code Development | **Complete (100%)** | Clean build (`vite build`), `tsc --noEmit` exit `0`, all mocked test suites passing, dead mocks & `(Future Phase)` label removed. |
| 300-Document Engine Check (Local) | **Complete (300/300)** | Valid DOCX + PDF generated locally, `0` failures, `0` `[object Object]`. |
| 16 Priority Docs + 2 PI Closing Statements | **Generated Locally** | Fresh LibreOffice-rendered pairs inside `docs/client-demo-pack-2026-12-24/`. |
| Live Push & Railway `NODE_ENV=production` | **Pending Owner Action** | Push to `main`, flip `NODE_ENV=production`, verify `/api/v1/health` (`libreOffice` + `commitSha`). |
| Official 3-Way Bank Reconciliation | **Pending Client Statement** | Sample `$5,000.00` tie-out pack ready; official record awaits firm's real bank statement CSV. |
| Attorney-Approved Legal Wording | **Pending Client Input** | 286 catalog templates (incl. 5 of 16 priority docs: `CAT-096/112/130/145/250`) contain `[FIRM-APPROVED WORDING REQUIRED]` sections awaiting firm approval. |
| 9 Third-Party Provider Credentials | **Pending Client Input** | All external connections remain safely inactive until authorized by the firm. |
| iPhone Native SMS / iMessage Auto-Capture | **Platform Limitation** | Not supported by Apple iOS public APIs; Twilio handles supported numbers only. |
