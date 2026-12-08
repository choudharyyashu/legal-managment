# LegalPro — Hardcoded, Mock, Static & Local-Only Data Audit (Strict Read-Only)

This report catalogs verified hardcoded business data, mock datasets, fake API stubs, `localStorage`-only persistence, and silent error fallbacks across the repository (excluding legitimate enum/UI label constants).

---

## 1. Hardcoded / Mock Datasets Used by UI Pages
| File | Symbol / Lines | Finding & Production Impact | Recommended Fix |
|---|---|---|---|
| `frontend/src/features/reports/pages/ComplianceMatrix.jsx` | `COMPLIANCE_REQUIREMENTS_DATA` (`L24-452`) | Entire compliance matrix table is hardcoded static data; never fetched from backend. | Create backend compliance/audit checklist endpoint or clearly label as static Utah RPC reference guide. |
| `frontend/src/features/immigration/pages/ImmigrationFormLibrary.jsx` | `USCIS_STANDARD_FORMS` (`L8`), `handleExecuteDiagnostic` (`L33-60`) | Imports `mockUSCISForms.js` and runs hardcoded `I-485` check instead of backend validation. | Load form catalog and eligibility checks from backend template/immigration endpoints. |
| `frontend/src/features/specialty-practices/appeals/pages/AppealsWorkspace.jsx` | `L25-37` | Filters real `matters`, but populates hardcoded `lowerCourt`, `lowerCourtNumber: '2026-CV-001'`, `briefingSchedule: []`. | Wire to existing `/api/v1/appeals/matter/:matterId` endpoints. |
| `frontend/src/features/specialty-practices/criminal/pages/CriminalWorkspace.jsx` | `L26-38` | Hardcoded `prosecutor: 'County Attorney Office'`, `bailStatus`, `speedyTrialDeadline`, `charges: []`. | Wire to existing `/api/v1/criminal/matter/:matterId` endpoints. |
| `frontend/src/features/specialty-practices/evictions/pages/EvictionsWorkspace.jsx` | `L26-44` | Hardcoded `delinquentRent: 2400`, `lateFeesOwed: 150`, `threeDayNoticeDate: '2026-11-01'`. | Wire to existing `/api/v1/evictions/matter/:matterId` endpoints. |
| `frontend/src/features/specialty-practices/family-law/pages/FamilyLawWorkspace.jsx` | `L26-41` | Hardcoded `petitionerGrossIncome: 6500`, `respondentGrossIncome: 8200`, `childrenCount: 2`. | Wire to existing `/api/v1/family-law/matter/:matterId` endpoints. |
| `frontend/src/features/bankruptcy/pages/CreditorMatrixGenerator.jsx` | `L17` | Hardcoded `const schedules = { scheduleD: [], scheduleEF: [] };`. | Fetch from `bankruptcyService.getCreditors` / `getSchedules`. |
| `frontend/src/features/litigation/pages/CourtScheduling.jsx` | `deadlines` (`L47-80`) | Initializes state with hardcoded `dd-1`..`dd-4` mock deadlines instead of `litigationService.getHearings`. | Load/persist hearings via `litigationService.getHearings` & `createHearing`. |

---

## 2. Fake API Stubs & Local-Only State Mutations
| File | Symbol / Lines | Finding & Production Impact | Recommended Fix |
|---|---|---|---|
| `frontend/src/context/AuthContext.jsx` | `resetPassword` (`L211-217`) | Returns `{ success: true, message: 'Password reset instructions dispatched...' }` without calling any backend API. | Wire `UserManagement.jsx` reset action to `POST /auth/forgot-password` or `PATCH /users/:id/set-password`. |
| `frontend/src/context/AuthContext.jsx` | `updateRolePermission`, `resetRolePermissionsToDefault` (`L219-245`) | Mutates `rolePermissions` in React memory only; lost on refresh and never updates DB `role_permissions`. | Implement backend `PUT /users/roles/:id/permissions` endpoint or restrict `RolesPermissions.jsx` to read-only DB view. |
| `frontend/src/features/immigration/pages/MultilingualQuestionnaires.jsx` | `handleSaveToBioDataVault` (`L72-89`) | Uses `mockQuestionnaires.js` and fakes vault sync with local state + success toast. | Persist questionnaire responses to `immigration_cases` / `documents`. |
| `frontend/src/features/immigration/pages/ImmigrationPartiesDirectory.jsx` | `L13, L40-48` | Stores parties only in React state; never calls `immigrationService.getParties` / `createParty`. | Wire mount fetch & modal submit to `immigrationService`. |
| `frontend/src/features/litigation/pages/CaseAssessment.jsx` & `PleadingsService.jsx` | `L61-99`, `L63-97` | Mutate local `activeCase` state without calling `litigationService`. | Persist via `litigationService.saveCase` / `createPleading`. |
| `frontend/src/context/TimeContext.jsx` | `exportApprovedToCosmoLex` (`L336-378`) | Generates local `COSMO-2026-...` / `STAGED_LOCAL_MANIFEST` instead of calling CosmoLex backend. | Remove or route through `/integrations/cosmolex/export-batch`. |
| `frontend/src/context/TaskContext.jsx` & `TimeContext.jsx` | `deleteTask` (`L96-104`), `approveTimeEntry`/`rejectTimeEntry` (`L216-240`) | Catch API errors with `console.warn` and still mutate local state as if succeeded. | Rethrow API errors and show error toast without mutating state. |

---

## 3. `localStorage` Used as Backend Persistence Substitute
| File | Key / Lines | Finding & Impact |
|---|---|---|
| `frontend/src/features/billing/pages/ThreeWayReconciliation.jsx` | `reconciliation_cleared_${month}_${id}` (`L120, L260`) | Cleared/uncleared bank item checkboxes are stored only in browser `localStorage`, not shared across devices/staff. |
| `frontend/src/components/layout/Topbar.jsx` | `read_notification_ids` (`L62, L144, L350`) | Notification read/dismissed state is stored only in browser `localStorage` because backend lacks an inbox feed. |

---

## 4. Backend Fallbacks & Hardcoded Values
| File | Line | Finding & Impact |
|---|---|---|
| `backend/src/modules/notifications/notification.service.ts` | `L21, L76-78` | `userPreferencesStore` in-memory `Map` fallback catches DB errors instead of surfacing failure. |
| `backend/src/modules/settings/branding.service.ts` | `L49-51, L257-259` | Silently returns default branding/security policy on DB/decryption errors. |
| `backend/src/modules/intakes/intake.service.ts` | `L713` | Passes synthetic `email: 'attorney@firm.com'` in `AuthenticatedUser` object to `PersonalInjuryService.saveIncident`. |
| `backend/src/modules/personal-injury/pi.service.ts` | `L740` | Empty `catch {}` hides errors during `PI_DEMAND_READY` pre-check. |
