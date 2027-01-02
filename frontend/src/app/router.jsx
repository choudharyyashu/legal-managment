import React from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { AppLayout } from '../components/layout/AppLayout';
import { RoleRoute } from '../components/layout/RoleRoute';

const lazyNamed = (importer, name) =>
  React.lazy(() => importer().then((m) => ({ default: m[name] })));

// Authentication
import { Login } from '../features/auth/pages/Login';
import { AcceptInvitation } from '../features/auth/pages/AcceptInvitation';
import { ResetPassword } from '../features/auth/pages/ResetPassword';

// Module 1: Dashboard
import { Dashboard } from '../features/dashboard/pages/Dashboard';

// Module 2: Clients & Matters (lazy-loaded)
const ClientsList = lazyNamed(() => import('../features/clients/pages/ClientsList'), 'ClientsList');
const ClientDetails = lazyNamed(() => import('../features/clients/pages/ClientDetails'), 'ClientDetails');
const MattersList = lazyNamed(() => import('../features/matters/pages/MattersList'), 'MattersList');
const MatterDetails = lazyNamed(() => import('../features/matters/pages/MatterDetails'), 'MatterDetails');
const IntakeList = lazyNamed(() => import('../features/intake/pages/IntakeList'), 'IntakeList');
const DocumentsList = lazyNamed(() => import('../features/documents/pages/DocumentsList'), 'DocumentsList');
const CommunicationsList = lazyNamed(() => import('../features/communications/pages/CommunicationsList'), 'CommunicationsList');
const ClientPortalPreview = lazyNamed(() => import('../features/clients/pages/ClientPortalPreview'), 'ClientPortalPreview');
import { ClientLogin } from '../features/portal/ClientLogin';
import { ClientPortalDashboard } from '../features/portal/ClientPortalDashboard';

// Phase 2 Specialty Practice: Immigration (lazy-loaded)
const ImmigrationCasesList = lazyNamed(() => import('../features/immigration/pages/ImmigrationCasesList'), 'ImmigrationCasesList');
const ImmigrationPartiesDirectory = lazyNamed(() => import('../features/immigration/pages/ImmigrationPartiesDirectory'), 'ImmigrationPartiesDirectory');
const ImmigrationFormLibrary = lazyNamed(() => import('../features/immigration/pages/ImmigrationFormLibrary'), 'ImmigrationFormLibrary');
const USCISReceiptTracker = lazyNamed(() => import('../features/immigration/pages/USCISReceiptTracker'), 'USCISReceiptTracker');
const MultilingualQuestionnaires = lazyNamed(() => import('../features/immigration/pages/MultilingualQuestionnaires'), 'MultilingualQuestionnaires');

// Phase 2 Specialty Practice: Bankruptcy (lazy-loaded)
const BankruptcyCasesList = lazyNamed(() => import('../features/bankruptcy/pages/BankruptcyCasesList'), 'BankruptcyCasesList');
const BankruptcySchedulesLedger = lazyNamed(() => import('../features/bankruptcy/pages/BankruptcySchedulesLedger'), 'BankruptcySchedulesLedger');
const MeansTestCalculator = lazyNamed(() => import('../features/bankruptcy/pages/MeansTestCalculator'), 'MeansTestCalculator');
const UtahExemptionsTool = lazyNamed(() => import('../features/bankruptcy/pages/UtahExemptionsTool'), 'UtahExemptionsTool');
const Chapter13PlanCalculator = lazyNamed(() => import('../features/bankruptcy/pages/Chapter13PlanCalculator'), 'Chapter13PlanCalculator');
const CreditorMatrixGenerator = lazyNamed(() => import('../features/bankruptcy/pages/CreditorMatrixGenerator'), 'CreditorMatrixGenerator');

// Specialty Practice: Personal Injury (lazy-loaded)
const PIDashboard = lazyNamed(() => import('../features/personal-injury/pages/PIDashboard'), 'PIDashboard');
const IncidentLiability = lazyNamed(() => import('../features/personal-injury/pages/IncidentLiability'), 'IncidentLiability');
const ClientDamages = lazyNamed(() => import('../features/personal-injury/pages/ClientDamages'), 'ClientDamages');
const InsuranceManagement = lazyNamed(() => import('../features/personal-injury/pages/InsuranceManagement'), 'InsuranceManagement');
const MedicalTreatment = lazyNamed(() => import('../features/personal-injury/pages/MedicalTreatment'), 'MedicalTreatment');
const VendorAssignments = lazyNamed(() => import('../features/personal-injury/pages/VendorAssignments'), 'VendorAssignments');
const DemandPackages = lazyNamed(() => import('../features/personal-injury/pages/DemandPackages'), 'DemandPackages');
const LienRegister = lazyNamed(() => import('../features/personal-injury/pages/LienRegister'), 'LienRegister');
const PISettlementCalculator = lazyNamed(() => import('../features/personal-injury/pages/SettlementCalculator'), 'SettlementCalculator');

// Specialty Practice: Civil & Commercial Litigation (lazy-loaded)
const LitigationDashboard = lazyNamed(() => import('../features/litigation/pages/LitigationDashboard'), 'LitigationDashboard');
const CaseAssessment = lazyNamed(() => import('../features/litigation/pages/CaseAssessment'), 'CaseAssessment');
const PleadingsService = lazyNamed(() => import('../features/litigation/pages/PleadingsService'), 'PleadingsService');
const CourtScheduling = lazyNamed(() => import('../features/litigation/pages/CourtScheduling'), 'CourtScheduling');
const DiscoveryManagement = lazyNamed(() => import('../features/litigation/pages/DiscoveryManagement'), 'DiscoveryManagement');
const TrialNotebook = lazyNamed(() => import('../features/litigation/pages/TrialNotebook'), 'TrialNotebook');

// 5 Specialized Practice Workspaces (lazy-loaded)
const ProbateWorkspace = lazyNamed(() => import('../features/specialty-practices/probate/pages/ProbateWorkspace'), 'ProbateWorkspace');
const FamilyLawWorkspace = lazyNamed(() => import('../features/specialty-practices/family-law/pages/FamilyLawWorkspace'), 'FamilyLawWorkspace');
const CriminalWorkspace = lazyNamed(() => import('../features/specialty-practices/criminal/pages/CriminalWorkspace'), 'CriminalWorkspace');
const AppealsWorkspace = lazyNamed(() => import('../features/specialty-practices/appeals/pages/AppealsWorkspace'), 'AppealsWorkspace');
const EvictionsWorkspace = lazyNamed(() => import('../features/specialty-practices/evictions/pages/EvictionsWorkspace'), 'EvictionsWorkspace');

// Module 3: Tasks & Activities (lazy-loaded)
const MyTasks = lazyNamed(() => import('../features/tasks/pages/MyTasks'), 'MyTasks');
const TeamTasks = lazyNamed(() => import('../features/tasks/pages/TeamTasks'), 'TeamTasks');
const CalendarPage = lazyNamed(() => import('../features/calendar/pages/CalendarPage'), 'CalendarPage');
const CourtDeadlines = lazyNamed(() => import('../features/calendar/pages/CourtDeadlines'), 'CourtDeadlines');
const TimeTracking = lazyNamed(() => import('../features/time-tracking/pages/TimeTracking'), 'TimeTracking');
const DailyTimeReview = lazyNamed(() => import('../features/time-tracking/pages/DailyTimeReview'), 'DailyTimeReview');
const TimeApprovals = lazyNamed(() => import('../features/time-tracking/pages/TimeApprovals'), 'TimeApprovals');
const SuggestedBilling = lazyNamed(() => import('../features/time-tracking/pages/SuggestedBilling'), 'SuggestedBilling');
const WorkflowChecklists = lazyNamed(() => import('../features/tasks/pages/WorkflowChecklists'), 'WorkflowChecklists');

// Module 4: Billing & Accounting (lazy-loaded)
const BillingOverview = lazyNamed(() => import('../features/billing/pages/BillingOverview'), 'BillingOverview');
const BillableHours = lazyNamed(() => import('../features/billing/pages/BillableHours'), 'BillableHours');
const ExpensesList = lazyNamed(() => import('../features/billing/pages/ExpensesList'), 'ExpensesList');
const InvoicesList = lazyNamed(() => import('../features/billing/pages/InvoicesList'), 'InvoicesList');
const PaymentRecords = lazyNamed(() => import('../features/billing/pages/PaymentRecords'), 'PaymentRecords');
const BillingReports = lazyNamed(() => import('../features/billing/pages/BillingReports'), 'BillingReports');
const OperatingAccount = lazyNamed(() => import('../features/billing/pages/OperatingAccount'), 'OperatingAccount');
const TrustAccount = lazyNamed(() => import('../features/billing/pages/TrustAccount'), 'TrustAccount');
const ChartOfAccounts = lazyNamed(() => import('../features/billing/pages/ChartOfAccounts'), 'ChartOfAccounts');
const GeneralLedgerView = lazyNamed(() => import('../features/billing/pages/GeneralLedgerView'), 'GeneralLedgerView');
const FinancialStatements = lazyNamed(() => import('../features/billing/pages/FinancialStatements'), 'FinancialStatements');
const AccountsPayable = lazyNamed(() => import('../features/billing/pages/AccountsPayable'), 'AccountsPayable');
const ThreeWayReconciliation = lazyNamed(() => import('../features/billing/pages/ThreeWayReconciliation'), 'ThreeWayReconciliation');
const SettlementCalculator = lazyNamed(() => import('../features/billing/pages/SettlementCalculator'), 'SettlementCalculator');

// Module 5: Reports & Settings (lazy-loaded)
const StaffReports = lazyNamed(() => import('../features/reports/pages/StaffReports'), 'StaffReports');
const MatterReports = lazyNamed(() => import('../features/reports/pages/MatterReports'), 'MatterReports');
const FinancialReports = lazyNamed(() => import('../features/reports/pages/FinancialReports'), 'FinancialReports');
const ComplianceMatrix = lazyNamed(() => import('../features/reports/pages/ComplianceMatrix'), 'ComplianceMatrix');
const UserManagement = lazyNamed(() => import('../features/settings/pages/UserManagement'), 'UserManagement');
const RolesPermissions = lazyNamed(() => import('../features/settings/pages/RolesPermissions'), 'RolesPermissions');
const TemplatesSettings = lazyNamed(() => import('../features/settings/pages/TemplatesSettings'), 'TemplatesSettings');
const WorkflowManager = lazyNamed(() => import('../features/settings/pages/WorkflowManager'), 'WorkflowManager');
const ExternalIntegrations = lazyNamed(() => import('../features/settings/pages/ExternalIntegrations'), 'ExternalIntegrations');
const FirmBranding = lazyNamed(() => import('../features/settings/pages/FirmBranding'), 'FirmBranding');
const NotificationsSettings = lazyNamed(() => import('../features/settings/pages/NotificationsSettings'), 'NotificationsSettings');
const AuditLogs = lazyNamed(() => import('../features/settings/pages/AuditLogs'), 'AuditLogs');
const SecuritySettings = lazyNamed(() => import('../features/settings/pages/SecuritySettings'), 'SecuritySettings');
import { LandingPage } from '../features/landing/pages/LandingPage';

export const router = createBrowserRouter([
  // Public Landing Page (Root & /landing)
  {
    path: '/',
    element: <LandingPage />,
  },
  {
    path: '/landing',
    element: <LandingPage />,
  },
  // Standalone Auth Route
  {
    path: '/login',
    element: <Login />,
  },
  {
    path: '/accept-invitation',
    element: <AcceptInvitation />,
  },
  {
    path: '/reset-password',
    element: <ResetPassword />,
  },
  // Separate Public Client Portal Standalone Routes
  {
    path: '/portal/login',
    element: <ClientLogin />,
  },
  {
    path: '/portal/dashboard',
    element: <ClientPortalDashboard />,
  },
  {
    path: '/portal',
    element: <Navigate to="/portal/login" replace />,
  },
  // Authenticated Application Shell
  {
    element: <AppLayout />,
    children: [
      // Module 1
      {
        path: 'dashboard',
        element: (
          <RoleRoute>
            <Dashboard />
          </RoleRoute>
        ),
      },
      // Module 2: Clients & Matters
      {
        path: 'clients',
        element: (
          <RoleRoute>
            <ClientsList />
          </RoleRoute>
        ),
      },
      {
        path: 'clients/:clientId',
        element: (
          <RoleRoute>
            <ClientDetails />
          </RoleRoute>
        ),
      },
      {
        path: 'matters',
        element: (
          <RoleRoute>
            <MattersList />
          </RoleRoute>
        ),
      },
      {
        path: 'matters/:matterId',
        element: (
          <RoleRoute>
            <MatterDetails />
          </RoleRoute>
        ),
      },
      {
        path: 'intake',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'paralegal']}>
            <IntakeList />
          </RoleRoute>
        ),
      },
      {
        path: 'documents',
        element: (
          // Guarded by ROUTE_PERMISSIONS['/documents'] (documents:view), the same permission the documents API requires
          <RoleRoute>
            <DocumentsList />
          </RoleRoute>
        ),
      },
      {
        path: 'communications',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'paralegal']}>
            <CommunicationsList />
          </RoleRoute>
        ),
      },
      {
        path: 'client-portal',
        element: (
          <RoleRoute>
            <ClientPortalPreview />
          </RoleRoute>
        ),
      },
      // Phase 2: Specialty Practice - Immigration
      {
        path: 'immigration',
        element: <Navigate to="/immigration/cases" replace />,
      },
      {
        path: 'immigration/cases',
        element: (
          <RoleRoute>
            <ImmigrationCasesList />
          </RoleRoute>
        ),
      },
      {
        path: 'immigration/parties',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'paralegal']}>
            <ImmigrationPartiesDirectory />
          </RoleRoute>
        ),
      },
      {
        path: 'immigration/forms',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'paralegal']}>
            <ImmigrationFormLibrary />
          </RoleRoute>
        ),
      },
      {
        path: 'immigration/receipts',
        element: (
          <RoleRoute>
            <USCISReceiptTracker />
          </RoleRoute>
        ),
      },
      {
        path: 'immigration/questionnaires',
        element: (
          <RoleRoute>
            <MultilingualQuestionnaires />
          </RoleRoute>
        ),
      },
      // Phase 2: Specialty Practice - Bankruptcy
      {
        path: 'bankruptcy',
        element: <Navigate to="/bankruptcy/cases" replace />,
      },
      {
        path: 'bankruptcy/cases',
        element: (
          <RoleRoute>
            <BankruptcyCasesList />
          </RoleRoute>
        ),
      },
      {
        path: 'bankruptcy/schedules',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'paralegal', 'billing']}>
            <BankruptcySchedulesLedger />
          </RoleRoute>
        ),
      },
      {
        path: 'bankruptcy/means-test',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'paralegal']}>
            <MeansTestCalculator />
          </RoleRoute>
        ),
      },
      {
        path: 'bankruptcy/exemptions',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'paralegal']}>
            <UtahExemptionsTool />
          </RoleRoute>
        ),
      },
      {
        path: 'bankruptcy/plan',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'paralegal', 'billing']}>
            <Chapter13PlanCalculator />
          </RoleRoute>
        ),
      },
      {
        path: 'bankruptcy/creditor-matrix',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'paralegal']}>
            <CreditorMatrixGenerator />
          </RoleRoute>
        ),
      },
      // Specialty Practice: Personal Injury & Wrongful Death Workspace
      {
        path: 'personal-injury',
        element: <Navigate to="/personal-injury/dashboard" replace />,
      },
      {
        path: 'personal-injury/dashboard',
        element: (
          <RoleRoute>
            <PIDashboard />
          </RoleRoute>
        ),
      },
      {
        path: 'personal-injury/incident-liability',
        element: (
          <RoleRoute>
            <IncidentLiability />
          </RoleRoute>
        ),
      },
      {
        path: 'personal-injury/incident',
        element: <Navigate to="/personal-injury/incident-liability" replace />,
      },
      {
        path: 'personal-injury/client-damages',
        element: (
          <RoleRoute>
            <ClientDamages />
          </RoleRoute>
        ),
      },
      {
        path: 'personal-injury/insurance',
        element: (
          <RoleRoute>
            <InsuranceManagement />
          </RoleRoute>
        ),
      },
      {
        path: 'personal-injury/medical-treatment',
        element: (
          <RoleRoute>
            <MedicalTreatment />
          </RoleRoute>
        ),
      },
      {
        path: 'personal-injury/medical',
        element: <Navigate to="/personal-injury/medical-treatment" replace />,
      },
      {
        path: 'personal-injury/vendor-assignments',
        element: (
          <RoleRoute>
            <VendorAssignments />
          </RoleRoute>
        ),
      },
      {
        path: 'personal-injury/vendors',
        element: <Navigate to="/personal-injury/vendor-assignments" replace />,
      },
      {
        path: 'personal-injury/demand-packages',
        element: (
          <RoleRoute>
            <DemandPackages />
          </RoleRoute>
        ),
      },
      {
        path: 'personal-injury/demands',
        element: <Navigate to="/personal-injury/demand-packages" replace />,
      },
      {
        path: 'personal-injury/lien-register',
        element: (
          <RoleRoute>
            <LienRegister />
          </RoleRoute>
        ),
      },
      {
        path: 'personal-injury/liens',
        element: <Navigate to="/personal-injury/lien-register" replace />,
      },
      {
        path: 'personal-injury/settlement-calculator',
        element: (
          <RoleRoute>
            <PISettlementCalculator />
          </RoleRoute>
        ),
      },
      {
        path: 'personal-injury/settlement',
        element: <Navigate to="/personal-injury/settlement-calculator" replace />,
      },
      // Specialty Practice: Civil & Commercial Litigation Workspace (Sections 3-8)
      {
        path: 'litigation',
        element: <Navigate to="/litigation/dashboard" replace />,
      },
      {
        path: 'litigation/dashboard',
        element: (
          <RoleRoute>
            <LitigationDashboard />
          </RoleRoute>
        ),
      },
      {
        path: 'litigation/assessment',
        element: (
          <RoleRoute>
            <CaseAssessment />
          </RoleRoute>
        ),
      },
      {
        path: 'litigation/pleadings-service',
        element: (
          <RoleRoute>
            <PleadingsService />
          </RoleRoute>
        ),
      },
      {
        path: 'litigation/scheduling',
        element: (
          <RoleRoute>
            <CourtScheduling />
          </RoleRoute>
        ),
      },
      {
        path: 'litigation/discovery',
        element: (
          <RoleRoute>
            <DiscoveryManagement />
          </RoleRoute>
        ),
      },
      {
        path: 'litigation/trial',
        element: (
          <RoleRoute>
            <TrialNotebook />
          </RoleRoute>
        ),
      },

      // 5 Specialized Practice Workspaces (Sections 20-24)
      {
        path: 'probate',
        element: (
          <RoleRoute>
            <ProbateWorkspace />
          </RoleRoute>
        ),
      },
      {
        path: 'family-law',
        element: (
          <RoleRoute>
            <FamilyLawWorkspace />
          </RoleRoute>
        ),
      },
      {
        path: 'criminal',
        element: (
          <RoleRoute>
            <CriminalWorkspace />
          </RoleRoute>
        ),
      },
      {
        path: 'appeals',
        element: (
          <RoleRoute>
            <AppealsWorkspace />
          </RoleRoute>
        ),
      },
      {
        path: 'evictions',
        element: (
          <RoleRoute>
            <EvictionsWorkspace />
          </RoleRoute>
        ),
      },

      // Module 3: Tasks & Activities
      {
        path: 'tasks',
        element: <Navigate to="/tasks/mine" replace />,
      },
      {
        path: 'tasks/mine',
        element: (
          <RoleRoute>
            <MyTasks />
          </RoleRoute>
        ),
      },
      {
        path: 'tasks/team',
        element: (
          <RoleRoute>
            <TeamTasks />
          </RoleRoute>
        ),
      },
      {
        path: 'calendar',
        element: (
          <RoleRoute>
            <CalendarPage />
          </RoleRoute>
        ),
      },
      {
        path: 'deadlines',
        element: (
          <RoleRoute>
            <CourtDeadlines />
          </RoleRoute>
        ),
      },
      {
        path: 'time',
        element: (
          <RoleRoute>
            <TimeTracking />
          </RoleRoute>
        ),
      },
      {
        path: 'time/review',
        element: (
          <RoleRoute>
            <DailyTimeReview />
          </RoleRoute>
        ),
      },
      {
        path: 'time/approvals',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'billing']}>
            <TimeApprovals />
          </RoleRoute>
        ),
      },
      {
        path: 'time/suggested',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney']}>
            <SuggestedBilling />
          </RoleRoute>
        ),
      },
      {
        path: 'checklists',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'paralegal']}>
            <WorkflowChecklists />
          </RoleRoute>
        ),
      },
      // Module 4: Billing & Accounting
      {
        path: 'billing',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'billing']}>
            <BillingOverview />
          </RoleRoute>
        ),
      },
      {
        path: 'billing/hours',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'billing']}>
            <BillableHours />
          </RoleRoute>
        ),
      },
      {
        path: 'billing/expenses',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'billing']}>
            <ExpensesList />
          </RoleRoute>
        ),
      },
      {
        path: 'billing/invoices',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'billing']}>
            <InvoicesList />
          </RoleRoute>
        ),
      },
      {
        path: 'billing/payments',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'billing']}>
            <PaymentRecords />
          </RoleRoute>
        ),
      },
      {
        path: 'billing/reports',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'billing']}>
            <BillingReports />
          </RoleRoute>
        ),
      },
      {
        path: 'billing/operating',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'billing']}>
            <OperatingAccount />
          </RoleRoute>
        ),
      },
      {
        path: 'billing/trust',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'billing']}>
            <TrustAccount />
          </RoleRoute>
        ),
      },
      {
        path: 'billing/chart-of-accounts',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'billing']}>
            <ChartOfAccounts />
          </RoleRoute>
        ),
      },
      {
        path: 'billing/statements',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'billing']}>
            <FinancialStatements />
          </RoleRoute>
        ),
      },
      {
        path: 'billing/payables',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'billing']}>
            <AccountsPayable />
          </RoleRoute>
        ),
      },
      {
        path: 'billing/general-ledger',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'billing']}>
            <GeneralLedgerView />
          </RoleRoute>
        ),
      },
      {
        path: 'billing/reconciliation',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'billing']}>
            <ThreeWayReconciliation />
          </RoleRoute>
        ),
      },
      {
        path: 'billing/settlements',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'billing']}>
            <SettlementCalculator />
          </RoleRoute>
        ),
      },
      {
        path: 'billing/cosmolex',
        element: <Navigate to="/billing/reconciliation" replace />,
      },
      // Module 5: Reports & Settings
      {
        path: 'reports',
        element: <Navigate to="/reports/matters" replace />,
      },
      {
        path: 'reports/staff',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'billing']}>
            <StaffReports />
          </RoleRoute>
        ),
      },
      {
        path: 'reports/matters',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'paralegal']}>
            <MatterReports />
          </RoleRoute>
        ),
      },
      {
        path: 'reports/financial',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'billing']}>
            <FinancialReports />
          </RoleRoute>
        ),
      },
      {
        path: 'compliance',
        element: (
          <RoleRoute>
            <ComplianceMatrix />
          </RoleRoute>
        ),
      },
      {
        path: 'reports/compliance',
        element: (
          <RoleRoute>
            <ComplianceMatrix />
          </RoleRoute>
        ),
      },
      {
        path: 'settings',
        element: <Navigate to="/settings/users" replace />,
      },
      {
        path: 'settings/users',
        element: (
          <RoleRoute allowedRoles={['super_admin']}>
            <UserManagement />
          </RoleRoute>
        ),
      },
      {
        path: 'settings/roles',
        element: (
          <RoleRoute allowedRoles={['super_admin']}>
            <RolesPermissions />
          </RoleRoute>
        ),
      },
      {
        path: 'settings/templates',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney', 'paralegal']}>
            <TemplatesSettings />
          </RoleRoute>
        ),
      },
      {
        path: 'settings/workflows',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor']}>
            <WorkflowManager />
          </RoleRoute>
        ),
      },
      {
        path: 'settings/integrations',
        element: (
          <RoleRoute allowedRoles={['super_admin']}>
            <ExternalIntegrations />
          </RoleRoute>
        ),
      },
      {
        path: 'settings/branding',
        element: (
          <RoleRoute allowedRoles={['super_admin']}>
            <FirmBranding />
          </RoleRoute>
        ),
      },
      {
        path: 'settings/notifications',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'attorney']}>
            <NotificationsSettings />
          </RoleRoute>
        ),
      },
      {
        path: 'settings/audit-logs',
        element: (
          <RoleRoute allowedRoles={['super_admin', 'supervisor', 'billing']}>
            <AuditLogs />
          </RoleRoute>
        ),
      },
      {
        path: 'settings/security',
        element: (
          <RoleRoute allowedRoles={['super_admin']}>
            <SecuritySettings />
          </RoleRoute>
        ),
      },
      // Fallback
      {
        path: '*',
        element: <Navigate to="/dashboard" replace />,
      },
    ],
  },
]);
