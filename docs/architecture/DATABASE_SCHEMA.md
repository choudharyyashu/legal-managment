# LegalPro — Prisma MySQL Database Schema Reference

**ORM:** Prisma `5.22.0` (`backend/prisma/schema.prisma`)  
**Database Engine:** MySQL `8.4` LTS (`provider = "mysql"`)  
**Total Models:** **81**

---

## Domain Model Inventory

### 1. Identity, RBAC, Invitations & Audit (`6` models)
- `User` — Staff accounts, roles, billing rates, authentication metadata
- `StaffInvitation` — Staff onboarding invitations & tokens
- `RevokedToken` — Invalidated JWT / session revocations
- `Role` — Role definitions (`super_admin`, `attorney`, `paralegal`, `billing`, `supervisor`)
- `RolePermission` — Granular permission grants per role
- `AuditLog` — Immutable action & compliance audit trail

### 2. Core CRM, Intake, Matters & Workflows (`11` models)
- `Client` — Client entities, numbers (`CLI-*`), portal access state & credentials
- `Intake` — Prospective client intakes (`INT-*`), conflict status & conversion links
- `ConflictSearchLog` — Utah RPC 1.7 / 1.9 conflict scan records
- `PracticeArea` — 9 practice areas (`pa-pi`, `pa-bk`, `pa-imm`, `pa-civ`, `pa-prob`, `pa-fam`, `pa-crim`, `pa-app`, `pa-evict`)
- `Matter` — Legal matters (`MAT-*`), financial arrangements, court metadata & stage state
- `MatterOverviewPanels` — Structured overview panels per matter
- `RelatedParty` — Adverse parties, co-counsel, insurers, witnesses
- `MatterStaffAssignment` — Attorney/paralegal matter assignments (supports Ethical Wall scoping)
- `WorkflowStage` — Canonical stage templates & checklists per practice area
- `MatterStageHistory` — Historical workflow stage transitions per matter
- `Task` & `CalendarEvent` (`2` models below in Productivity)

### 3. Productivity & Communications (`4` models)
- `Task` — Follow-up tasks, statutory deadlines, priorities & completion state
- `CalendarEvent` — Court hearings, filing deadlines & appointments
- `Communication` — Logged emails, phone calls, texts & portal messages
- `UnmatchedCommunication` — Inbound communications awaiting matter assignment

### 4. Time, Billing, Trust, General Ledger & Reconciliation (`13` models)
- `TimeEntry` — Billable & non-billable time logs and approval state
- `SuggestedBillingCapture` — Captured activity suggestions for billing review
- `Expense` — Matter disbursements (`Filing fee`, `Records expense`, `Expert expense`, etc.)
- `Invoice` — Client invoices (`totalAmount`, `paidAmount`, `balanceDue`, `status`)
- `InvoiceLineItem` — Itemized invoice lines (`quantity`, `unitRate`, `totalPrice`)
- `PaymentRecord` — Recorded invoice & retainer payments
- `TrustSubLedger` — Client/matter IOLTA trust sub-ledger balances & `lastAuditDate`
- `TrustTransaction` — Deposits, transfers, reimbursements, lien payouts & client disbursements
- `ChartOfAccount` — GL accounts (`1010` Operating, `1020` Trust Cash, `2100` Trust Liability, etc.)
- `GeneralLedgerJournal` — Balanced double-entry journal headers
- `GeneralLedgerEntry` — Individual debit/credit lines
- `ThreeWayReconciliation` — Monthly IOLTA three-way trust reconciliation records
- `OperatingBankReconciliation` — Monthly Account `1010` bank reconciliation drafts/certifications
- `AccountingPeriod` — Period status / lock metadata *(14th accounting-related model; total models across schema = 81)*

### 5. Document Repository & 300-Document Automation (`6` models)
- `Document` — Finalized/uploaded matter documents
- `DocumentVersion` — Versioned files & OCR metadata
- `DocumentTemplate` — Template registry (`CAT-001`–`CAT-300` and legacy templates)
- `TemplateVersion` — Versioned template files/configs
- `DocumentFieldMapping` — Source entity/field bindings & required-field rules
- `DocumentDraft` — Generated DOCX/PDF drafts, missing-field flags, approval & send records

### 6. Personal Injury Module (`15` models)
- `Incident` — Collision/incident facts & liability summary
- `InsurancePolicy` — 1st/3rd-party carriers, policy limits, adjusters & claims
- `MedicalProvider` — Treating medical providers
- `MedicalRecordRequest` — Document 112/113 authorization & records request lifecycle
- `IncidentParty` — Parties involved in the PI incident
- `MedicalBillingSummary` — Provider billing totals summary
- `MedicalPaymentRecord` — Provider payments & PIP/MedPay credits
- `PIVendor` — Investigators, experts & litigation vendors
- `PIVendorAssignment` — Matter vendor assignments
- `PIDemandPackage` — Settlement demand packages & checklists
- `PILien` — Subrogation & healthcare liens (asserted, verified, negotiated, final payoff)
- `PILienNegotiation` — Lien reduction negotiation history
- `PISettlementDisbursement` — Settlement header per PI matter
- `PISettlementDisbursementVersion` — Versioned gross/fee/cost/lien/net calculations
- `PISettlementExecution` — Atomic trust execution record (`execution` & `PISettlementExecutionLine` lines)
- `PIDamagesRecord`, `PIDiagnosticStudy`, `PIWageLossRecord` (`3` models — 18 PI models total)

*(Model Count Check: `6 + 11 + 4 + 14 + 6 + 18 = 59` above + `22` Specialty/Settings models below = **81 total models**.)*

### 7. Specialized Practice Areas (`20` models)
- **Civil Litigation (`5`):** `LitigationCase`, `CourtHearing`, `DiscoveryRequest`, `PleadingRecord`, `TrialNotebookItem`
- **Bankruptcy (`3`):** `BankruptcyCase`, `BankruptcyCreditor`, `BankruptcyScheduleItem`
- **Immigration (`3`):** `ImmigrationCase`, `USCISReceiptRecord`, `ImmigrationParty`
- **Probate (`3`):** `ProbateCase`, `ProbateBeneficiary`, `ProbateAsset`
- **Family Law (`2`):** `FamilyLawCase`, `FamilyLawOrder`
- **Criminal Defense (`2`):** `CriminalCase`, `CriminalCharge`
- **Appeals (`1`):** `AppealsCase`
- **Evictions (`1`):** `EvictionsCase`

### 8. Firm Settings & Preferences (`2` models)
- `FirmSetting` — Branding, firm address/name & system settings
- `UserNotificationPreference` — Per-user notification preferences
