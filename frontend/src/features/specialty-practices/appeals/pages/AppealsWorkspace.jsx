import React, { useState, useEffect, useCallback } from 'react';
import {
  Scale,
  FileText,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  FileCheck,
  Send,
  Building2,
  Edit
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../../../components/ui/Toast';
import { OpenMatterNotice } from '../../../../components/shared/OpenMatterNotice';
import { useCaseChoice } from '../../../../hooks/useCaseChoice';
import { useMatters } from '../../../../context/MatterContext';
import { specialtyService } from '../../../../services/specialtyService';

const formatDateInput = (val) => (val ? String(val).split('T')[0] : '');

export function AppealsWorkspace() {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const { matters } = useMatters();
  const [dbCase, setDbCase] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [showEditModal, setShowEditModal] = useState(false);

  const appealsMatters = React.useMemo(
    () => (matters || []).filter((m) => m.practiceAreaName?.toLowerCase().includes('appeal')),
    [matters]
  );
  const [selectedCaseId, setSelectedCaseId] = useCaseChoice(appealsMatters);
  const [activeTab, setActiveTab] = useState('briefing');
  const [caseForm, setCaseForm] = useState({
    appellateCourt: '',
    appellateDocketNumber: '',
    lowerCourtName: '',
    lowerCourtDocketNumber: '',
    noticeOfAppealDate: '',
    recordDueDeadline: '',
    openingBriefDeadline: '',
    replyBriefDeadline: '',
    oralArgumentDate: '',
    status: '',
    appellantRole: '',
    notes: '',
  });

  const effectiveMatterId = selectedCaseId || appealsMatters[0]?.id || '';

  const loadAppealsData = useCallback(async (targetId) => {
    if (!targetId) {
      setDbCase(null);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const data = await specialtyService.getAppealsCase(targetId);
      setDbCase(data || null);
    } catch (err) {
      setLoadError(err?.response?.data?.message || err?.message || 'Failed to load appellate record.');
      setDbCase(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (effectiveMatterId) {
      loadAppealsData(effectiveMatterId);
    }
  }, [effectiveMatterId, loadAppealsData]);

  const cases = React.useMemo(() => {
    return appealsMatters.map((m) => {
      const record = dbCase && dbCase.matterId === m.id ? dbCase : null;
      const briefingSchedule = [
        { phase: 'Record on Appeal Due', dueDate: formatDateInput(record?.recordDueDeadline), ruleRef: 'Utah R. App. P. 12' },
        { phase: 'Appellant Opening Brief', dueDate: formatDateInput(record?.openingBriefDeadline), ruleRef: 'Utah R. App. P. 26 (14,000 words)' },
        { phase: 'Appellant Reply Brief', dueDate: formatDateInput(record?.replyBriefDeadline), ruleRef: 'Utah R. App. P. 24 (7,000 words)' },
        { phase: 'Oral Argument', dueDate: formatDateInput(record?.oralArgumentDate), ruleRef: 'Utah R. App. P. 29' },
      ].filter((b) => b.dueDate);

      return {
        id: m.id,
        matterNumber: m.matterNumber,
        appellateCaseNumber: record?.appellateDocketNumber || m.caseDocketNumber || m.matterNumber,
        caseTitle: m.title,
        court: record?.appellateCourt || m.courtName || 'Utah Court of Appeals',
        lowerCourt: record?.lowerCourtName || 'Not recorded',
        lowerCourtNumber: record?.lowerCourtDocketNumber || 'Not recorded',
        partyRole: record?.appellantRole || 'Appellant',
        noticeOfAppealDate: formatDateInput(record?.noticeOfAppealDate) || 'Not recorded',
        oralArgumentDate: formatDateInput(record?.oralArgumentDate) || 'Not scheduled',
        status: record?.status || 'Notice Filed',
        notes: record?.notes || '',
        briefingSchedule,
      };
    });
  }, [appealsMatters, dbCase]);

  const activeCase = cases.find((c) => c.id === effectiveMatterId) || cases[0] || null;

  const openEditModal = () => {
    if (!activeCase) return;
    setCaseForm({
      appellateCourt: dbCase?.appellateCourt || '',
      appellateDocketNumber: dbCase?.appellateDocketNumber || '',
      lowerCourtName: dbCase?.lowerCourtName || '',
      lowerCourtDocketNumber: dbCase?.lowerCourtDocketNumber || '',
      noticeOfAppealDate: formatDateInput(dbCase?.noticeOfAppealDate),
      recordDueDeadline: formatDateInput(dbCase?.recordDueDeadline),
      openingBriefDeadline: formatDateInput(dbCase?.openingBriefDeadline),
      replyBriefDeadline: formatDateInput(dbCase?.replyBriefDeadline),
      oralArgumentDate: formatDateInput(dbCase?.oralArgumentDate),
      status: dbCase?.status || '',
      appellantRole: dbCase?.appellantRole || '',
      notes: dbCase?.notes || '',
    });
    setShowEditModal(true);
  };

  const handleAutoCalculateDeadlines = async () => {
    if (!activeCase?.id || saving) return;
    if (!caseForm.noticeOfAppealDate) {
      addToast('Enter a Notice of Appeal / Trigger Order Date first to calculate Utah R. App. P. deadlines.', 'error');
      return;
    }
    try {
      const schedule = await specialtyService.calculateAppealsDeadlines(activeCase.id, {
        orderDate: caseForm.noticeOfAppealDate,
        noticeFilingDate: caseForm.noticeOfAppealDate,
      });
      setCaseForm((prev) => ({
        ...prev,
        recordDueDeadline: schedule?.recordTransmissionEstimate || prev.recordDueDeadline,
        openingBriefDeadline: schedule?.appellantBriefDeadline || prev.openingBriefDeadline,
      }));
      addToast('Calculated Record Transmission and Opening Brief deadlines per Utah R. App. P. 4/11/26.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to calculate appellate deadlines.', 'error');
    }
  };

  const handleSaveAppealsCase = async (e) => {
    e.preventDefault();
    if (!activeCase?.id || saving) return;
    setSaving(true);
    try {
      await specialtyService.saveAppealsCase(activeCase.id, {
        ...caseForm,
        noticeOfAppealDate: caseForm.noticeOfAppealDate || null,
        recordDueDeadline: caseForm.recordDueDeadline || null,
        openingBriefDeadline: caseForm.openingBriefDeadline || null,
        replyBriefDeadline: caseForm.replyBriefDeadline || null,
        oralArgumentDate: caseForm.oralArgumentDate || null,
      });
      await loadAppealsData(activeCase.id);
      setShowEditModal(false);
      addToast('Appellate docket & deadlines saved to database.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to save appellate case.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!activeCase) {
    return (
      <div className="space-y-6 max-w-7xl mx-auto pb-12">
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-8 shadow-sm text-center">
          <Scale className="w-12 h-12 text-[#175CD3] mx-auto mb-3 opacity-60" />
          <h2 className="text-xl font-serif font-bold text-[#06244B]">Appellate Practice Docket</h2>
          <p className="text-sm text-[#667085] max-w-xl mx-auto mt-2">
            No active appellate matters found in database. To begin, create or open a matter assigned to the Appeals practice area.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      <OpenMatterNotice cases={cases} shownId={activeCase.id} area="an appeals" />
      {/* Header */}
      <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-sm">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-12 h-12 shrink-0 rounded-xl bg-[#06244B] flex items-center justify-center text-white shadow-md">
              <Scale className="w-6 h-6 text-[#A4432B]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded bg-[#EFF8FF] text-[#175CD3] border border-[#B2DDFF] whitespace-nowrap">
                  SECTION 23: APPELLATE PRACTICE
                </span>
                <span className="text-xs font-mono text-[#667085] whitespace-nowrap">{activeCase.matterNumber}</span>
              </div>
              <h1 className="text-2xl font-serif font-bold text-[#06244B] leading-tight">{activeCase.caseTitle}</h1>
              <p className="text-xs text-[#475467] mt-0.5">{activeCase.court} ({activeCase.appellateCaseNumber}) • Lower Court: {activeCase.lowerCourt} (#{activeCase.lowerCourtNumber})</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              value={effectiveMatterId}
              onChange={(e) => setSelectedCaseId(e.target.value)}
              className="max-w-full sm:max-w-[260px] px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg bg-[#F9FAFB] text-[#1D2939] focus:outline-none focus:ring-2 focus:ring-[#06244B]"
            >
              {cases.map((c) => (
                <option key={c.id} value={c.id}>{c.matterNumber} - {c.court}</option>
              ))}
            </select>
            <button
              onClick={openEditModal}
              className="inline-flex items-center gap-2 px-3 py-2 bg-[#06244B] text-white rounded-lg text-xs font-semibold hover:bg-[#083366] transition-colors whitespace-nowrap shrink-0"
            >
              <Edit className="w-3.5 h-3.5" />
              Edit Appellate Docket
            </button>
            <button
              onClick={() => navigate(`/matters/${activeCase.id}`)}
              className="inline-flex items-center gap-2 px-3 py-2 border border-[#D0D5DD] rounded-lg text-xs font-semibold text-[#344054] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4 text-[#A4432B]" />
              Matter File
            </button>
          </div>
        </div>

        {loading && <p className="mt-3 text-xs text-[#667085] italic">Loading appellate record from database...</p>}
        {loadError && <div className="mt-3 p-2.5 rounded border border-red-200 bg-red-50 text-xs text-red-800">{loadError}</div>}

        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 pt-4 border-t border-[#F2F4F7]">
          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Party Role &amp; Status</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5">{activeCase.partyRole}</p>
            <p className="text-[11px] text-[#A4432B] font-medium mt-1 truncate">{activeCase.status}</p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Notice of Appeal Filed</p>
            <p className="text-xs font-bold text-emerald-700 mt-0.5">{activeCase.noticeOfAppealDate}</p>
            <p className="text-[11px] text-[#667085] font-medium mt-1">Appellate Docket: {activeCase.appellateCaseNumber}</p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Lower Tribunal</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5 truncate">{activeCase.lowerCourt}</p>
            <p className="text-[11px] text-[#667085] font-medium mt-1 truncate">Docket: {activeCase.lowerCourtNumber}</p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Oral Argument Date</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5">{activeCase.oralArgumentDate}</p>
            <p className="text-[11px] text-blue-600 font-medium mt-1">Deadlines Configured: {activeCase.briefingSchedule.length}</p>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center border-b border-[#E4E7EC] gap-x-6 gap-y-2 text-sm font-semibold text-[#667085] overflow-x-auto whitespace-nowrap scrollbar-thin">
        <button
          onClick={() => setActiveTab('briefing')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'briefing' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Appellate Briefing Deadlines ({activeCase.briefingSchedule.length})
        </button>
        <button
          onClick={() => setActiveTab('notes')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'notes' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Record &amp; Appellate Notes
        </button>
      </div>

      {activeTab === 'briefing' && (
        <div className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden shadow-sm overflow-x-auto">
          <table className="w-full min-w-[540px] text-left text-xs text-[#344054]">
            <thead className="bg-[#F8F9FC] text-[#475467] font-semibold border-b border-[#EAECF0] uppercase text-[10px] tracking-wider">
              <tr>
                <th className="py-3 px-4">Milestone / Brief</th>
                <th className="py-3 px-4">Rule Reference</th>
                <th className="py-3 px-4">Court Date / Deadline</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F4F7]">
              {activeCase.briefingSchedule.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-8 text-center text-[#98A2B3]">
                    No appellate deadlines recorded yet. Click &quot;Edit Appellate Docket&quot; to persist deadlines.
                  </td>
                </tr>
              ) : (
                activeCase.briefingSchedule.map((b, idx) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    <td className="py-3.5 px-4 font-bold text-[#101828]">{b.phase}</td>
                    <td className="py-3.5 px-4 font-mono text-xs text-[#475467]">{b.ruleRef}</td>
                    <td className="py-3.5 px-4 font-mono text-xs font-semibold text-[#06244B]">{b.dueDate}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === 'notes' && (
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-sm space-y-3 text-xs">
          <h2 className="text-base font-bold text-[#06244B]">Appellate Record &amp; Issues Notes</h2>
          <p className="text-[#475467] whitespace-pre-wrap">{activeCase.notes || 'No appellate notes recorded yet.'}</p>
        </div>
      )}

      {showEditModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-[#06244B]">Edit Appellate Case &amp; Deadlines</h3>
            <form onSubmit={handleSaveAppealsCase} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#344054]">Appellate Court *</label>
                  <input type="text" required value={caseForm.appellateCourt} onChange={(e) => setCaseForm({ ...caseForm, appellateCourt: e.target.value })} placeholder="e.g. Utah Court of Appeals" className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Appellate Docket #</label>
                  <input type="text" value={caseForm.appellateDocketNumber} onChange={(e) => setCaseForm({ ...caseForm, appellateDocketNumber: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Lower Court Name</label>
                  <input type="text" value={caseForm.lowerCourtName} onChange={(e) => setCaseForm({ ...caseForm, lowerCourtName: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Lower Court Docket #</label>
                  <input type="text" value={caseForm.lowerCourtDocketNumber} onChange={(e) => setCaseForm({ ...caseForm, lowerCourtDocketNumber: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Appellant / Party Role *</label>
                  <select required value={caseForm.appellantRole} onChange={(e) => setCaseForm({ ...caseForm, appellantRole: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg">
                    <option value="">Select party role...</option>
                    <option value="Appellant">Appellant</option>
                    <option value="Appellee">Appellee</option>
                    <option value="Petitioner">Petitioner</option>
                    <option value="Respondent">Respondent</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Status *</label>
                  <input type="text" required value={caseForm.status} onChange={(e) => setCaseForm({ ...caseForm, status: e.target.value })} placeholder="e.g. Notice Filed, Record Pending, Briefing" className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-semibold text-[#344054]">Notice of Appeal Date</label>
                    <button
                      type="button"
                      onClick={handleAutoCalculateDeadlines}
                      className="text-[11px] font-semibold text-[#06244B] hover:underline"
                    >
                      Auto-Calculate Rule 4/11/26 Deadlines
                    </button>
                  </div>
                  <input type="date" value={caseForm.noticeOfAppealDate} onChange={(e) => setCaseForm({ ...caseForm, noticeOfAppealDate: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Record Due Deadline</label>
                  <input type="date" value={caseForm.recordDueDeadline} onChange={(e) => setCaseForm({ ...caseForm, recordDueDeadline: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Opening Brief Deadline</label>
                  <input type="date" value={caseForm.openingBriefDeadline} onChange={(e) => setCaseForm({ ...caseForm, openingBriefDeadline: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Reply Brief Deadline</label>
                  <input type="date" value={caseForm.replyBriefDeadline} onChange={(e) => setCaseForm({ ...caseForm, replyBriefDeadline: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Oral Argument Date</label>
                  <input type="date" value={caseForm.oralArgumentDate} onChange={(e) => setCaseForm({ ...caseForm, oralArgumentDate: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
              </div>
              <div>
                <label className="font-semibold text-[#344054]">Issues Presented &amp; Notes</label>
                <textarea rows={3} value={caseForm.notes} onChange={(e) => setCaseForm({ ...caseForm, notes: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#EAECF0]">
                <button type="button" onClick={() => setShowEditModal(false)} className="px-3 py-1.5 border border-[#D0D5DD] rounded-lg font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-1.5 bg-[#06244B] text-white rounded-lg font-semibold disabled:opacity-50">{saving ? 'Saving...' : 'Save Appellate Case'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

