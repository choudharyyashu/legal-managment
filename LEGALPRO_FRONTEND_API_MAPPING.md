# LegalPro — Frontend & API Connection Mapping Audit (Strict Read-Only)

**HTTP Client:** [apiClient.js](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/frontend/src/services/apiClient.js)  
- Base URL: `import.meta.env.VITE_API_BASE_URL || '/api/v1'` (`L6`).  
- Auth Injection: Reads `localStorage.getItem('hb_access_token')` and sets `Authorization: Bearer <token>` (`L83-86`).  
- 401 Handling: Clears `hb_access_token` & `hb_user_profile`, records `hb_auth_notice` in `sessionStorage` on `SESSION_INVALIDATED`, and dispatches `hb:auth:unauthorized` (`L145-186`).  
- **Client Portal Exception:** [ClientLogin.jsx](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/frontend/src/features/portal/ClientLogin.jsx) and [ClientPortalDashboard.jsx](file:///c:/Users/abc/Desktop/yashwant%20projects/legal-pro/frontend/src/features/portal/ClientPortalDashboard.jsx) intentionally use a separate `portalFetch` with `clientPortalToken` in `localStorage` to isolate client portal sessions from staff JWTs.

---

## 1. Frontend Pages Classification (80 Pages Audited)

### A. REAL API DATA (Connected to Backend & MySQL)
| Domain | Pages | Service / Direct Endpoint |
|---|---|---|
| **Auth** | `Login.jsx`, `AcceptInvitation.jsx`, `ResetPassword.jsx` | `authService.js` (`/auth/login`, `/auth/invitations/*`, `/auth/reset-password`) |
| **Dashboard** | `Dashboard.jsx` | `reportService.getDashboard()`, `communicationService`, `calendarService`, `documentService` |
| **Clients & Intakes** | `ClientsList.jsx`, `ClientDetails.jsx`, `IntakeList.jsx`, `ClientPortalPreview.jsx` | `clientService.js`, `intakeService.js`, `/portal/admin/clients/:id/credentials` |
| **Matters & Documents** | `MattersList.jsx`, `MatterDetails.jsx`, `DocumentsList.jsx` | `matterService.js`, `documentService.js`, `workflowService.js` |
| **Client Portal** | `ClientLogin.jsx`, `ClientPortalDashboard.jsx` | `/portal/auth/*`, `/portal/matters*`, `/portal/documents/:id/sign`, `/portal/invoices`, `/portal/payments` |
| **Personal Injury** | `PIDashboard.jsx`, `IncidentLiability.jsx`, `ClientDamages.jsx`, `InsuranceManagement.jsx`, `MedicalTreatment.jsx`, `VendorAssignments.jsx`, `DemandPackages.jsx`, `LienRegister.jsx`, `SettlementCalculator.jsx` | `piService.js`, `documentService.js`, `expenseService.js` |
| **Time, Tasks & Calendar** | `MyTasks.jsx`, `TeamTasks.jsx`, `WorkflowChecklists.jsx`, `CalendarPage.jsx`, `CourtDeadlines.jsx`, `TimeTracking.jsx`, `DailyTimeReview.jsx`, `TimeApprovals.jsx`, `SuggestedBilling.jsx` | `taskService.js`, `calendarService.js`, `timeService.js`, `/integrations/timing/import` |
| **Billing & Accounting** | `BillingOverview.jsx`, `BillableHours.jsx`, `ExpensesList.jsx`, `InvoicesList.jsx`, `PaymentRecords.jsx`, `BillingReports.jsx`, `OperatingAccount.jsx`, `TrustAccount.jsx`, `ChartOfAccounts.jsx`, `GeneralLedgerView.jsx` | `billingService.js`, `expenseService.js`, `trustService.js`, `ledgerService.js`, `/integrations/cosmolex/*` |
| **3-Way Reconciliation** | `ThreeWayReconciliation.jsx` | `reconciliationService.js` (**Note:** uncleared item checkboxes are `localStorage`-only) |
| **Communications** | `CommunicationsList.jsx` | `communicationService.js`, `/integrations/twilio/*` |
| **Reports & Settings** | `FinancialReports.jsx`, `MatterReports.jsx`, `StaffReports.jsx`, `AuditLogs.jsx`, `ExternalIntegrations.jsx`, `FirmBranding.jsx`, `NotificationsSettings.jsx`, `SecuritySettings.jsx`, `TemplatesSettings.jsx`, `UserManagement.jsx`, `WorkflowManager.jsx` | `reportService.js`, `integrationService.js`, `brandingService.js`, `notificationService.js`, `templateService.js`, `userService.js`, `workflowService.js` |
| **Bankruptcy / Immigration / Probate (List & Core)** | `BankruptcyCasesList.jsx`, `BankruptcySchedulesLedger.jsx`, `ImmigrationCasesList.jsx`, `USCISReceiptTracker.jsx`, `ProbateWorkspace.jsx` (assets tab only) | `bankruptcyService.js`, `immigrationService.js`, `probateService.js` |

### B. MOCK DATA / HARDCODED DATA
- `ComplianceMatrix.jsx` (`L24-452`): Hardcoded `COMPLIANCE_REQUIREMENTS_DATA`.
- `ImmigrationFormLibrary.jsx` (`L8`, `L33-60`): Uses `mockUSCISForms.js` and hardcoded `I-485` diagnostic rule.
- `AppealsWorkspace.jsx` (`L25-37`), `CriminalWorkspace.jsx` (`L26-38`), `EvictionsWorkspace.jsx` (`L26-44`), `FamilyLawWorkspace.jsx` (`L26-41`): Filter real `matters` from `MatterContext`, then display hardcoded placeholder fields/metrics/arrays.
- `CreditorMatrixGenerator.jsx` (`L17`): Hardcoded `schedules = { scheduleD: [], scheduleEF: [] }`.

### C. LOCAL-ONLY DATA / DISCONNECTED UI
- `RolesPermissions.jsx` + `AuthContext.jsx` (`L219-245`): `updateRolePermission` and `resetRolePermissionsToDefault` mutate React memory only.
- `UserManagement.jsx` -> `AuthContext.resetPassword(userId)` (`L211-217`): Fake success return without backend call.
- `ImmigrationPartiesDirectory.jsx` (`L13, L40-48`) & `PartyModal.jsx`: Local React state only; never calls `immigrationService.getParties()` / `createParty()`.
- `MultilingualQuestionnaires.jsx` (`L8, L72-89`): Uses `mockQuestionnaires.js`; `handleSaveToBioDataVault` fakes sync locally.
- `CaseAssessment.jsx` (`L61-99`), `PleadingsService.jsx` (`L63-97`), `CourtScheduling.jsx` (`L47-80`): Local state mutations / hardcoded initial `deadlines`.
- `DiscoveryManagement.jsx` & `TrialNotebook.jsx`: Call `POST` on create, but do not fetch persisted items on mount.
- `Chapter13PlanCalculator.jsx`, `MeansTestCalculator.jsx`, `UtahExemptionsTool.jsx`: Client-side-only calculators (`mockUtahMedianIncome.js`, `mockUtahExemptions.js`).

### D. STATIC UI
- `LandingPage.jsx`

---

## 2. Broken / Mismatched API Connections & Unused Service Methods
1. **Broken DocuSign Sandbox Endpoint:** `SignatureTrackingModal.jsx:32` calls `POST /integrations/sandbox/docusign/envelopes`, whereas `backend/src/modules/integrations/integrations.routes.ts:210-216` exposes `POST /api/v1/integrations/docusign/sandbox/envelope`.
2. **Unused Service Functions (implemented in `frontend/src/services/*.js` but not called by UI):**
   - `clientService.updateClientStatus` (`L26`)
   - `matterService.assignStaff` (`L31`), `removeStaff` (`L36`)
   - `intakeService.updateIntake` (`L21`)
   - `timeService.getTimeEntryById` (`L11`), `updateTimeEntry` (`L21`), `deleteTimeEntry` (`L31`)
   - `expenseService.getExpenseById` (`L11`), `updateExpense` (`L21`), `deleteExpense` (`L26`)
   - `billingService.getInvoiceById` (`L11`), `updateInvoiceStatus` (`L21`)
   - `trustService.getLedgerById` (`L11`)
   - `ledgerService.getJournalById` (`L22`), `getTrialBalance` (`L32`)
   - `reconciliationService.getOperatingHistory` (`L39`)
   - `litigationService`: `getCase`, `getHearings`, `createHearing`, `getDiscovery`, `getPleadings`, `createPleading`, `getTrialNotebook`
   - `bankruptcyService`: `getCreditors`, `getSchedules`, `saveScheduleItem`
   - `probateService`: `getCase`, `saveCase`, `getBeneficiaries`, `createBeneficiary`
   - `integrationService.getSyncLogs` (`L67`)
