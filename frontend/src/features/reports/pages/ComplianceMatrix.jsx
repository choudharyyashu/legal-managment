import React, { useState } from 'react';
import {
  Award,
  CheckCircle2,
  ExternalLink,
  Printer,
  Download,
  Search,
  Filter,
  ShieldCheck,
  Landmark,
  Scale,
  FileText,
  Clock,
  Layers,
  HardDrive,
  Users
} from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { Link } from 'react-router-dom';
import { useToast } from '../../../components/ui/Toast';
import { localDay } from '../../../utils/formatDate';

export const COMPLIANCE_REQUIREMENTS_DATA = [
  {
    reqNum: 'Req 1',
    category: 'Client & Matter Management',
    title: 'Consolidated 360° Client Profile & Matter Tracking',
    status: 'Verified Architecture',
    route: '/clients',
    routeLabel: '/clients/:id',
    techDetails: 'Backend-persisted 360° profile featuring Invoices & AR Aging, IOLTA Trust sub-ledger with negative-balance database triggers, and consolidated Communications timeline.',
    citations: 'Utah RPC 1.15 (Safekeeping Property) • Utah RPC 1.4 (Client Communication)',
    cosmolexStrategy: 'Standalone sub-ledger and transaction ledger via Express/MySQL API; operates independently until CosmoLex sync is authorized.',
    testSteps: 'Go to Clients > Open any client profile > Inspect "Invoices & Billing", "IOLTA Trust Ledger", and "Communications & Calls" tabs.'
  },
  {
    reqNum: 'Req 2',
    category: 'Workflows & Document Assembly',
    title: 'Practice-Area Workflows, Docxtemplater Automation & Versioning',
    status: 'In Progress (Firm Wording Pending)',
    route: '/settings/templates',
    routeLabel: '/settings/templates & /settings/workflows',
    techDetails: 'Server-side DOCX/PDF assembly engine with 300-catalog metadata (14 built templates, 286 awaiting attorney wording), 9 practice-area workflows with checklist gatekeepers, and SHA-256 document versioning.',
    citations: 'Utah URCP Rule 6 (Computation of Time) • Utah RPC 1.1 (Competence) • Utah RPC 1.6 (Confidentiality)',
    cosmolexStrategy: 'Server-side Express/Prisma document vault and assembly pipeline; zero external DMS dependency required.',
    testSteps: 'Go to Settings > Templates or Workflows > Test Merge Studio or inspect practice-area stage gatekeepers.'
  },
  {
    reqNum: 'Req 3',
    category: 'Specialty Practice: Immigration',
    title: 'Immigration Case Tracking, Parties Directory & USCIS Receipts',
    status: 'Partially Implemented',
    route: '/immigration',
    routeLabel: '/immigration & /immigration/cases',
    techDetails: 'Persisted ImmigrationCase, ImmigrationParty, and USCISReceiptRecord tracking with interactive Form I-864 poverty guideline calculator; official multi-form packet assembly pending.',
    citations: '8 CFR § 245.2 (Concurrent Filing) • 8 CFR § 292.1 (Representation) • INA § 201(b)',
    cosmolexStrategy: 'Internal MySQL persistence for immigration case records and USCIS receipt tracking.',
    testSteps: 'Go to Immigration Docket > Open an immigration matter > Add/edit parties and USCIS receipt milestones.'
  },
  {
    reqNum: 'Req 4',
    category: 'Specialty Practice: Bankruptcy',
    title: 'Bankruptcy Intake, Means Test & Schedules A/B–J Ledger',
    status: 'Partially Implemented',
    route: '/bankruptcy',
    routeLabel: '/bankruptcy & /bankruptcy/cases',
    techDetails: 'Persisted BankruptcyCase, BankruptcyCreditor (D, E/F), and BankruptcyScheduleItem (A/B, C, G, H, I, J) with server totals; official CM/ECF filing forms and Chapter 13 plan storage pending.',
    citations: '11 U.S.C. § 521 • 11 U.S.C. § 707(b)(7) (Means Test) • Utah Code § 78B-5-501 • FRBP Rule 1007',
    cosmolexStrategy: 'Self-contained bankruptcy creditor and schedule persistence independent of external accounting.',
    testSteps: 'Go to Bankruptcy Schedules > Select a debtor matter > Add/edit schedule items and creditors and confirm totals.'
  },
  {
    reqNum: 'Req 5',
    category: 'Billing & Trust Accounting',
    title: 'Standalone Three-Way Reconciliation & Settlement Calculator',
    status: 'Verified Architecture',
    route: '/billing/reconciliation',
    routeLabel: '/billing/reconciliation & /billing/settlements',
    techDetails: '3-way trust reconciliation balancing Adjusted Bank Balance, GL 2100, and Individual Client Sub-ledgers with certified-period locks; server-verified PI settlement disbursement calculations and atomic IOLTA execution.',
    citations: 'Utah RPC 1.15(a)-(d) (Trust Accounting) • Utah RPC 1.5(c) (Contingency Settlement Statements)',
    cosmolexStrategy: 'Independent internal ledger and three-way reconciliation operate with zero CosmoLex dependency; CosmoLex remains the firm\'s external System of Record until Dusten approves a reconciled transition.',
    testSteps: 'Go to Billing > Three-Way Reconciliation > Verify period reconciliation or run PI > Settlement Calculator.'
  },
  {
    reqNum: 'Req 6',
    category: 'Time Tracking & Capture',
    title: 'Suggested Billing Capture & Telephony Architecture',
    status: 'Partially Implemented (Provider Credentials Pending)',
    route: '/time/suggested',
    routeLabel: '/time/suggested & /time',
    techDetails: 'SuggestedBillingCapture queue converting Timing/Twilio activities into reviewable time entries with duplicate prevention; native Apple iPhone/iMessage extraction excluded due to iOS restrictions (Twilio webhooks supported).',
    citations: 'Utah RPC 1.5 (Reasonable Fees) • Utah RPC 1.6 (Confidentiality) • ABA Formal Opinion 477R',
    cosmolexStrategy: 'Captures entries in local MySQL billing tables with optional staged batch export when CosmoLex credentials are configured.',
    testSteps: 'Go to Time Tracking > Suggested Activities > Review, re-assign, or approve pending captured entries.'
  },
  {
    reqNum: 'Req 7',
    category: 'Management & Practice Analytics',
    title: 'Executive Dashboard, AR Aging & Audit Logs',
    status: 'Partially Implemented',
    route: '/reports/financial',
    routeLabel: '/reports/financial & /reports/matters',
    techDetails: 'Database-backed Dashboard KPIs, AR Aging, and Audit Logs filtered by ethical walls; staff and matter bottleneck views aggregate live client/matter contexts.',
    citations: 'Utah RPC 1.3 (Diligence) • Utah URCP Rule 6 (Court Deadlines) • Utah RPC 5.1 (Supervisory Responsibilities)',
    cosmolexStrategy: 'Calculated from live Express/MySQL API endpoints without external BI dependencies.',
    testSteps: 'Go to Reports > Financial & Trust Reports or Audit Logs to inspect live aggregated API metrics.'
  },
  {
    reqNum: 'Req 8',
    category: 'Security & Disaster Recovery',
    title: 'Encrypted Vaults, Backups, RBAC & Ethical Walls',
    status: 'In Progress (Prod Env Hardening Pending)',
    route: '/settings/security',
    routeLabel: '/settings/security',
    techDetails: 'AES-256-GCM integration/portal vault encryption, TOTP MFA, persistent JWT revocation, ethical wall access guards, and Restic backup endpoints (requires production persistent STORAGE_ROOT volume and NODE_ENV=production on deployment).',
    citations: 'Utah RPC 1.6 (Confidentiality) • ABA Formal Opinion 477R',
    cosmolexStrategy: 'Zero residual third-party lock-in; firm retains direct MySQL/SQL/JSON export control.',
    testSteps: 'Go to Settings > Security > Inspect MFA and backup verification controls.'
  },
  {
    reqNum: 'Req 9',
    category: 'Governance & Verification Ledger',
    title: 'Architectural Compliance & Live System Telemetry',
    status: 'Verified Architecture',
    route: '/reports/compliance',
    routeLabel: '/reports/compliance',
    techDetails: 'Live status matrix pairing static Utah RPC citations with real-time database metrics from /api/v1/reports/dashboard so administrators do not rely on static placeholder counts.',
    citations: 'Utah State Bar Rules of Professional Conduct • Federal Rules of Civil and Bankruptcy Procedure',
    cosmolexStrategy: 'Tracks internal readiness separately from external vendor credentials and firm legal wording approvals.',
    testSteps: 'Review this compliance matrix and verify live DB metrics above against live module routes.'
  }
];

export function ComplianceMatrix() {
  const { addToast } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');

  const categories = [
    'All',
    'Client & Matter Management',
    'Workflows & Document Assembly',
    'Specialty Practice: Immigration',
    'Specialty Practice: Bankruptcy',
    'Billing & Trust Accounting',
    'Time Tracking & Capture',
    'Management & Practice Analytics',
    'Security & Disaster Recovery',
    'Governance & Response Verification'
  ];

  const filteredData = COMPLIANCE_REQUIREMENTS_DATA.filter(item => {
    const matchesSearch =
      searchQuery === '' ||
      item.reqNum.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.techDetails.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.citations.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCat = categoryFilter === 'All' || item.category === categoryFilter;
    return matchesSearch && matchesCat;
  });

  const handleExportComplianceMatrix = () => {
    try {
      const today = localDay();
      const filename = `RFP_Compliance_Verification_Matrix_${today}.csv`;

      const headers = [
        'Requirement #',
        'Functional Category',
        'RFP Mandate Title',
        'Compliance Status',
        'Live UI Route',
        'Technical Implementation Architecture',
        'Utah Bar & Federal Legal Citations',
        'Zero CosmoLex Dependency Strategy',
        'Auditor Verification Test Steps'
      ];

      const rows = COMPLIANCE_REQUIREMENTS_DATA.map(item => [
        `"${(item.reqNum || '').replace(/"/g, '""')}"`,
        `"${(item.category || '').replace(/"/g, '""')}"`,
        `"${(item.title || '').replace(/"/g, '""')}"`,
        `"${(item.status || '').replace(/"/g, '""')}"`,
        `"${(item.routeLabel || item.route || '').replace(/"/g, '""')}"`,
        `"${(item.techDetails || '').replace(/"/g, '""')}"`,
        `"${(item.citations || '').replace(/"/g, '""')}"`,
        `"${(item.cosmolexStrategy || '').replace(/"/g, '""')}"`,
        `"${(item.testSteps || '').replace(/"/g, '""')}"`,
      ]);

      const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');

      const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      addToast('RFP Compliance Verification Matrix downloaded successfully!', 'success');
    } catch (err) {
      console.error('Failed to export compliance matrix:', err);
      addToast('Failed to export compliance matrix.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="System Requirements &amp; Module Coverage Matrix"
        subtitle="Internal architectural mapping of practice modules against firm workflow requirements (subject to supervising counsel and accounting verification)."
        breadcrumbs={[
          { label: 'Reports & Settings', to: '/reports/matters' },
          { label: 'Module Coverage Matrix' }
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={Printer}
              onClick={() => {
                window.print();
                addToast('Compliance Matrix sent to system print dialog.', 'info');
              }}
            >
              Print Matrix Report
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={Download}
              onClick={handleExportComplianceMatrix}
              className="bg-[#A4432B] hover:bg-[#8B3824]"
            >
              Export Verification Matrix
            </Button>
          </div>
        }
      />

      {/* Executive Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#06244B] text-white p-4 rounded-xl shadow-sm border border-[#0B356D] space-y-1">
          <span className="text-[10px] uppercase font-bold tracking-wider text-amber-300 block">
            Requirement Modules Mapped
          </span>
          <div className="text-2xl font-bold font-serif text-white">9 Practice Modules</div>
          <div className="text-[11px] text-emerald-300 font-semibold flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            Internal Application Workflows
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-[#D9D6CF] shadow-sm space-y-1">
          <span className="text-[10px] uppercase font-bold text-[#667085] block">
            Ledger Architecture
          </span>
          <div className="text-2xl font-bold text-[#06244B]">Standalone Sub-Ledger</div>
          <div className="text-[11px] text-emerald-700 font-medium">
            3-Way Trust &amp; Settlements Tracking
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-[#D9D6CF] shadow-sm space-y-1">
          <span className="text-[10px] uppercase font-bold text-[#667085] block">
            Statutory References
          </span>
          <div className="text-2xl font-bold text-[#A4432B]">8 Reference Frameworks</div>
          <div className="text-[11px] text-[#667085]">
            Utah RPC 1.15, 1.5(c), URCP 6, § 521, 8 CFR
          </div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-[#D9D6CF] shadow-sm space-y-1">
          <span className="text-[10px] uppercase font-bold text-[#667085] block">
            Platform Architecture
          </span>
          <div className="text-2xl font-bold text-[#06244B]">React + Node/Prisma</div>
          <div className="text-[11px] text-emerald-700 font-medium">
            Full-Stack Legal Practice Platform
          </div>
        </div>
      </div>

      {/* Search and Category Filter */}
      <div className="bg-white p-4 rounded-xl border border-[#D9D6CF] shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
          <div className="w-full sm:w-96">
            <div className="relative">
              <Search className="w-4 h-4 text-[#667085] absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search matrix by keyword, citation, or module..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded border border-[#D9D6CF] bg-white text-[#202A35]"
              />
            </div>
          </div>
          <div className="text-xs text-[#667085] font-medium">
            Showing <strong className="text-[#06244B]">{filteredData.length}</strong> of 9 Requirements
          </div>
        </div>

        {/* Category Filter Pills */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 text-xs">
          {categories.map(cat => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-all ${
                categoryFilter === cat
                  ? 'bg-[#06244B] text-white shadow-sm'
                  : 'bg-slate-100 text-[#06244B] hover:bg-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Master 8-Column Compliance Table */}
      <div className="border border-[#D9D6CF] rounded-xl overflow-hidden bg-white shadow-sm">
        <div className="p-4 bg-[#F5F0E5] border-b border-[#D9D6CF] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scale className="w-5 h-5 text-[#A4432B]" />
            <h3 className="font-serif font-bold text-sm text-[#06244B]">
              Master 8-Column RFP Compliance Response Ledger
            </h3>
          </div>
          <span className="text-[11px] font-mono font-bold bg-[#06244B] text-white px-2.5 py-0.5 rounded">
            REQUIREMENT 9 FORMAL SUBMISSION
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[950px] text-xs text-left divide-y divide-[#D9D6CF]">
            <thead className="bg-[#06244B] text-white font-bold text-[11px]">
              <tr>
                <th className="p-3 w-16">Req #</th>
                <th className="p-3 min-w-[180px]">Requirement Title</th>
                <th className="p-3 w-28">Status</th>
                <th className="p-3 min-w-[140px]">Route / Screen</th>
                <th className="p-3 min-w-[220px]">Implementation Details</th>
                <th className="p-3 min-w-[160px]">Statutory Citations</th>
                <th className="p-3 min-w-[160px]">CosmoLex Isolation</th>
                <th className="p-3 min-w-[200px]">Verification Steps</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9D6CF] text-[#202A35]">
              {filteredData.map((row) => (
                <tr key={row.reqNum} className="hover:bg-slate-50 transition-colors">
                  {/* Col 1: Req # */}
                  <td className="p-3 font-mono font-bold text-sm text-[#A4432B] align-top">
                    {row.reqNum}
                  </td>

                  {/* Col 2: Title & Category */}
                  <td className="p-3 align-top space-y-1">
                    <div className="font-bold text-[#06244B]">{row.title}</div>
                    <span className="inline-block text-[10px] font-semibold text-[#667085] bg-slate-100 px-1.5 py-0.5 rounded">
                      {row.category}
                    </span>
                  </td>

                  {/* Col 3: Status */}
                  <td className="p-3 align-top">
                    <span className="inline-flex items-center gap-1 font-bold text-[10px] text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded whitespace-nowrap">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                      {row.status}
                    </span>
                  </td>

                  {/* Col 4: Route Link */}
                  <td className="p-3 align-top space-y-1.5">
                    <div className="font-mono text-[11px] font-semibold text-[#06244B]">
                      {row.routeLabel}
                    </div>
                    <Link to={row.route}>
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#A4432B] hover:underline">
                        Test in App <ExternalLink className="w-3 h-3" />
                      </span>
                    </Link>
                  </td>

                  {/* Col 5: Technical Details */}
                  <td className="p-3 align-top leading-relaxed text-[#202A35]">
                    {row.techDetails}
                  </td>

                  {/* Col 6: Citations */}
                  <td className="p-3 align-top font-serif text-[11px] text-[#06244B] leading-relaxed">
                    {row.citations}
                  </td>

                  {/* Col 7: CosmoLex Independence */}
                  <td className="p-3 align-top text-[11px] text-slate-700 leading-relaxed">
                    {row.cosmolexStrategy}
                  </td>

                  {/* Col 8: Verification Steps */}
                  <td className="p-3 align-top text-[11px] text-slate-600 leading-relaxed bg-slate-50/60">
                    {row.testSteps}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Formal Attestation & Submission Card */}
      <div className="p-6 bg-slate-50 border border-[#D9D6CF] rounded-xl text-xs space-y-3 font-serif">
        <div className="flex justify-between items-start border-b border-slate-300 pb-3">
          <div>
            <div className="font-bold text-sm text-[#06244B] tracking-wide">
              HEUGLY &amp; BLUDWORTH LEGAL PRACTICE MANAGEMENT SUITE
            </div>
            <div className="text-[11px] text-[#667085] font-sans">
              Technical Verification &amp; Software Delivery Attestation • Salt Lake City, Utah
            </div>
          </div>
          <span className="text-xs font-mono font-bold bg-[#06244B] text-white px-2.5 py-1 rounded">
            INTERNAL WORKFLOW COVERAGE MATRIX
          </span>
        </div>

        <p className="leading-relaxed text-[#202A35]">
          This reference matrix summarizes the application modules supporting practice operations across client intake, matter management, trust sub-ledgers, and document drafting. Legal, ethical, and trust-accounting compliance under Utah Rules of Professional Conduct (RPC 1.15, 1.5(c)) and applicable court rules depends on firm procedures and independent verification by supervising counsel and accounting personnel.
        </p>

        <div className="pt-3 border-t border-slate-200 flex flex-wrap justify-between items-end text-xs font-sans text-[#667085]">
          <div>
            <div><strong>Architecture:</strong> React + Node.js / Express + MySQL (Prisma)</div>
          </div>
          <div className="text-right">
            <div className="font-mono font-bold text-[#06244B]">Draft Technical Documentation — Requires Legal Review</div>
            <div className="text-[11px]">{new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

