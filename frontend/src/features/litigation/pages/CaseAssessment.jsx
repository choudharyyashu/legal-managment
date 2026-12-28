import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Users,
  Search,
  BookOpen,
  FileText,
  Printer,
  X,
  ExternalLink,
  ChevronRight
} from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { LitigationNavigationHeader } from '../components/LitigationNavigationHeader';
import { useMatters } from '../../../context/MatterContext';
import { useCaseChoice } from '../../../hooks/useCaseChoice';
import { matchesPracticeArea } from '../../../data/practiceAreas';
import { courtFacts } from '../courtFacts';
import { RecordPanel } from '../../../components/shared/RecordPanel';
import { LITIGATION_HOLDS, LITIGATION_JUDGMENTS, PROOF_MATRIX } from '../../../data/practiceRecords';

export function CaseAssessment() {
  const { matters } = useMatters();
  const cases = React.useMemo(() => {
    return (matters || [])
      .filter((m) => matchesPracticeArea(m.practiceAreaId, 'pa-civ') || m.practiceAreaName?.toLowerCase().includes('litigation') || m.isLitigationContested)
      .map((m) => ({
        id: m.id,
        caseNumber: m.matterNumber,
        caseTitle: m.title,
        matterType: m.practiceAreaName || 'Civil Litigation',
        courtVenue: courtFacts(m).courtName || 'Court Venue Pending',
        courtName: courtFacts(m).courtName || '',
        judge: courtFacts(m).judge || 'Judge Unassigned',
        role: m.billingType || 'Litigation Docket',
        trialDate: courtFacts(m).nextDate || '',
        tier: courtFacts(m).courtName ? 'District Court' : 'Pre-Trial',
        leadAttorney: m.responsibleAttorneyName || '',
        status: m.status || 'Active',
      }));
  }, [matters]);
  const [selectedCaseId, setSelectedCaseId] = useCaseChoice(cases);
  const currentCase = cases.find((c) => c.id === selectedCaseId) || cases[0] || { caseTitle: 'No litigation matter selected' };

  return (
    <div className="space-y-6">
      <LitigationNavigationHeader
        activeCase={currentCase}
        cases={cases}
        onSelectCase={(next) => setSelectedCaseId(next?.id || '')}
      />

      <PageHeader
        title="Case Assessment &amp; Issues/Proof Matrix"
        subtitle="Map substantive claims to evidentiary proof, track litigation holds, and enforce prefiling prerequisites (Section 3)."
        breadcrumbs={[
          { label: 'Litigation Workspace', to: '/litigation/dashboard' },
          { label: 'Case Assessment & Issues Matrix' }
        ]}
      />

      {/* Case Details Callout */}
      <div className="p-4 bg-[#F5F0E5] rounded-xl border border-[#D9D6CF] flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
        <div>
          <span className="font-bold text-sm text-[#06244B] block">{currentCase.caseTitle}</span>
          <span className="text-[#667085]">
            Matter Type: <strong>{currentCase.matterType}</strong> • Court: <strong>{currentCase.courtVenue}</strong> • Judge: <strong>{currentCase.judge}</strong>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="bg-white px-2.5 py-1 rounded border border-[#D9D6CF] font-bold text-[#06244B]">
            {currentCase.role}
          </span>
        </div>
      </div>

      <RecordPanel path={currentCase.id ? `/litigation/matter/${currentCase.id}/proof-matrix` : null} {...PROOF_MATRIX} />

      <RecordPanel path={currentCase.id ? `/litigation/matter/${currentCase.id}/holds` : null} {...LITIGATION_HOLDS} />

      <RecordPanel path={currentCase.id ? `/litigation/matter/${currentCase.id}/judgments` : null} {...LITIGATION_JUDGMENTS} />

      {/* Prefiling Checklist Card */}
      <div className="p-5 bg-slate-50 border border-[#D9D6CF] rounded-xl space-y-3">
        <h4 className="font-serif font-bold text-sm text-[#06244B] border-b border-slate-300 pb-2 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-[#A4432B]" />
          Prefiling Statutory Prerequisites &amp; Limitations Analysis
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3 bg-white rounded border border-[#D9D6CF] space-y-1">
            <span className="font-bold text-[#06244B] block">Jurisdiction &amp; Venue</span>
            <p className="text-[11px] text-[#667085]">
              {currentCase.courtName ? `Court on the matter: ${currentCase.courtName}` : 'No court has been recorded on the matter.'}
            </p>
            <span className="text-[10px] text-[#06244B] font-bold block">The attorney decides whether venue is proper</span>
          </div>

          <div className="p-3 bg-white rounded border border-[#D9D6CF] space-y-1">
            <span className="font-bold text-[#06244B] block">Statute of Limitations / Matter Deadline</span>
            <p className="text-[11px] text-[#667085]">
              {currentCase.statuteOfLimitations
                ? `Tracked SOL / Cutoff: ${String(currentCase.statuteOfLimitations).split('T')[0]}`
                : 'No statute of limitations date recorded on matter file.'}
            </p>
            <span className="text-[10px] text-[#06244B] font-bold block">Verify Statutory Accrual on Matter Record</span>
          </div>

          <div className="p-3 bg-white rounded border border-[#D9D6CF] space-y-1">
            <span className="font-bold text-[#06244B] block">Litigation Stage &amp; ADR Posture</span>
            <p className="text-[11px] text-[#667085]">
              Current Stage: {currentCase.litigationStage || 'Pre-Litigation / Active Docket'}
            </p>
            <span className="text-[10px] text-[#667085] font-bold block">Update via Edit Case Details or Hearings Tab</span>
          </div>
        </div>
      </div>

    </div>
  );
}

