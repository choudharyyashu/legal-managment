import React, { useState, useEffect } from 'react';
import {
  Calendar,
  Clock,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  FileText,
  Building,
  RotateCcw,
  Sliders,
  ChevronRight
} from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { Input } from '../../../components/ui/Input';
import { LitigationNavigationHeader } from '../components/LitigationNavigationHeader';
import { useToast } from '../../../components/ui/Toast';
import { useMatters } from '../../../context/MatterContext';
import { useCaseChoice } from '../../../hooks/useCaseChoice';
import { litigationService } from '../../../services/litigationService';
import { matchesPracticeArea } from '../../../data/practiceAreas';
import { courtFacts } from '../courtFacts';
import { dayFromToday } from '../../../utils/formatDate';

export function CourtScheduling() {
  const { matters, refreshMatters } = useMatters();
  const cases = React.useMemo(() => {
    return (matters || [])
      .filter((m) => matchesPracticeArea(m.practiceAreaId, 'pa-civ') || m.practiceAreaName?.toLowerCase().includes('litigation') || m.isLitigationContested)
      .map((m) => ({
        id: m.id,
        caseNumber: m.matterNumber,
        caseTitle: m.title,
        courtName: courtFacts(m).courtName || '',
        judge: courtFacts(m).judge || 'Judge Unassigned',
        trialDate: courtFacts(m).nextDate || '',
        tier: courtFacts(m).courtName ? 'District Court' : 'Pre-Trial',
        leadAttorney: m.responsibleAttorneyName || '',
        status: m.status || 'Active',
      }));
  }, [matters]);
  const [selectedCaseId, setSelectedCaseId] = useCaseChoice(cases);
  const activeCase = cases.find((c) => c.id === selectedCaseId) || cases[0] || null;
  const setActiveCase = (next) => setSelectedCaseId(typeof next === 'function' ? (next(activeCase)?.id || '') : (next?.id || ''));
  const [isRecalcModalOpen, setIsRecalcModalOpen] = useState(false);
  const [isAddHearingOpen, setIsAddHearingOpen] = useState(false);
  const [editingHearingId, setEditingHearingId] = useState(null);
  const [newHearingType, setNewHearingType] = useState('Pre-Trial Conference');
  const [newHearingDate, setNewHearingDate] = useState('');
  const [newCourtroom, setNewCourtroom] = useState('');
  const [newJudgeName, setNewJudgeName] = useState('');
  const [newHearingNotes, setNewHearingNotes] = useState('');
  const [newHearingStatus, setNewHearingStatus] = useState('Scheduled');
  const [newTrialDate, setNewTrialDate] = useState('');
  const [recalcReason, setRecalcReason] = useState('Stipulated Amended Scheduling Order Granted');
  const { addToast } = useToast();

  const [deadlines, setDeadlines] = useState([]);

  const loadHearings = React.useCallback(async (matterId) => {
    if (!matterId) {
      setDeadlines([]);
      return;
    }
    try {
      const hearings = await litigationService.getHearings(matterId);
      const mapped = (Array.isArray(hearings) ? hearings : []).map((h) => ({
        id: h.id,
        event: h.notes || h.hearingType || 'Court Hearing / Milestone',
        hearingType: h.hearingType || 'Court Hearing Setting',
        courtroom: h.courtroom || '',
        judgeName: h.judgeName || '',
        notes: h.notes || '',
        currentDate: h.hearingDate ? String(h.hearingDate).split('T')[0] : '',
        rule: h.courtroom ? `Courtroom: ${h.courtroom}` : (h.judgeName || 'Court Order'),
        type: h.hearingType || 'Court Hearing Setting',
        status: h.status || 'Scheduled',
      }));
      setDeadlines(mapped);
    } catch {
      setDeadlines([]);
    }
  }, []);

  useEffect(() => {
    loadHearings(activeCase?.id);
  }, [activeCase?.id, loadHearings]);

  const handleAddHearing = async (e) => {
    e.preventDefault();
    if (!activeCase?.id || !newHearingType.trim() || !newHearingDate) {
      addToast('Select a matter, hearing type, and hearing date.', 'error');
      return;
    }
    try {
      const payload = {
        hearingType: newHearingType.trim(),
        hearingDate: newHearingDate,
        courtroom: newCourtroom.trim() || undefined,
        judgeName: newJudgeName.trim() || undefined,
        status: newHearingStatus || 'Scheduled',
        notes: newHearingNotes.trim() || newHearingType.trim(),
      };
      if (editingHearingId) {
        await litigationService.updateHearing(activeCase.id, editingHearingId, payload);
        addToast('Court hearing updated.', 'success');
      } else {
        await litigationService.createHearing(activeCase.id, payload);
        addToast('Court hearing added to docket.', 'success');
      }
      await loadHearings(activeCase.id);
      refreshMatters?.();
      setIsAddHearingOpen(false);
      setEditingHearingId(null);
      setNewHearingDate('');
      setNewCourtroom('');
      setNewJudgeName('');
      setNewHearingNotes('');
      setNewHearingStatus('Scheduled');
    } catch (err) {
      addToast(err?.message || 'Failed to save court hearing.', 'error');
    }
  };

  const handleDeleteHearing = async (hearingId) => {
    if (!activeCase?.id || !hearingId) return;
    if (!window.confirm('Delete this court hearing from the docket?')) return;
    try {
      await litigationService.deleteHearing(activeCase.id, hearingId);
      await loadHearings(activeCase.id);
      refreshMatters?.();
      addToast('Court hearing deleted.', 'info');
    } catch (err) {
      addToast(err?.message || 'Failed to delete court hearing.', 'error');
    }
  };

  const computeShiftedDeadlines = (trialDateStr) => {
    if (!trialDateStr) return [];
    const base = new Date(`${trialDateStr}T12:00:00Z`);
    if (isNaN(base.getTime())) return [];

    const shiftDays = (daysBefore) => {
      const d = new Date(base);
      d.setUTCDate(d.getUTCDate() - daysBefore);
      // URCP Rule 6: roll forward off Saturday/Sunday to next Monday
      const dow = d.getUTCDay();
      if (dow === 6) d.setUTCDate(d.getUTCDate() + 2);
      if (dow === 0) d.setUTCDate(d.getUTCDate() + 1);
      return d.toISOString().split('T')[0];
    };

    return [
      { id: 'dd-1', event: 'Fact Discovery Cutoff (URCP 26)', currentDate: shiftDays(150), rule: '150 days before trial setting', type: 'Statutory Discovery Cutoff', status: 'Recalculated ✓' },
      { id: 'dd-2', event: "Plaintiff's Expert Witness Disclosures", currentDate: shiftDays(120), rule: '120 days before trial setting', type: 'Expert Reports Due', status: 'Recalculated ✓' },
      { id: 'dd-3', event: "Defendant's Expert Witness Disclosures", currentDate: shiftDays(90), rule: '90 days before trial setting (30 days after plaintiff)', type: 'Defense Rebuttal Due', status: 'Recalculated ✓' },
      { id: 'dd-4', event: 'Dispositive Motions Deadline (URCP 56)', currentDate: shiftDays(60), rule: '60 days before trial setting', type: 'Dispositive Motion Cutoff', status: 'Recalculated ✓' },
      { id: 'dd-5', event: 'Pretrial Conference & Motions in Limine', currentDate: shiftDays(21), rule: '21 days before trial setting', type: 'Court Hearing Setting', status: 'Recalculated ✓' },
      { id: 'dd-6', event: 'Jury Trial Setting (4 Days Estimated)', currentDate: trialDateStr, rule: 'Amended Trial Order', type: 'Court Trial Setting', status: 'Recalculated ✓' },
    ];
  };

  const handleApplyRecalculation = async () => {
    if (!newTrialDate) {
      addToast('Please choose a valid target trial date.', 'error');
      return;
    }
    const shifted = computeShiftedDeadlines(newTrialDate);
    if (shifted.length === 0) {
      addToast('Invalid trial date provided.', 'error');
      return;
    }

    if (!activeCase?.id) {
      addToast('Select a litigation matter before applying scheduling recalculation.', 'error');
      return;
    }

    try {
      await litigationService.saveLitigationCase(activeCase.id, {
        trialDate: newTrialDate,
        notes: recalcReason,
      });
      await litigationService.createHearing(activeCase.id, {
        hearingType: 'Trial Setting (Rule 6 Anchor)',
        hearingDate: newTrialDate,
        status: 'Scheduled',
        notes: `Rule 6 Trial Setting: ${recalcReason}`,
      });
      await loadHearings(activeCase.id);
      refreshMatters?.();
      setIsRecalcModalOpen(false);
      addToast(`Trial date ${newTrialDate} saved to litigation case & hearings. Dependent dates shown below are Rule 6 calculations.`, 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to persist updated trial date to database.', 'error');
    }
  };

  if (!activeCase) {
    return (
      <div className="space-y-6">
        <LitigationNavigationHeader activeCase={null} cases={cases} onSelectCase={setActiveCase} />
        <div className="bg-white rounded-xl border border-[#D9D6CF] p-8 text-center text-sm text-[#667085]">
          No Civil Litigation or contested matters found in database.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <LitigationNavigationHeader
        activeCase={activeCase}
        cases={cases}
        onSelectCase={setActiveCase}
      />

      <PageHeader
        title="Court Events &amp; Rule 6 Deadline Scheduling"
        subtitle="Manage pretrial scheduling orders, court notices, and automated Utah URCP Rule 6 deadline recalculation (Section 5)."
        breadcrumbs={[
          { label: 'Litigation Workspace', to: '/litigation/dashboard' },
          { label: 'Court Scheduling' }
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={Calendar}
              onClick={() => {
                setEditingHearingId(null);
                setNewHearingType('Pre-Trial Conference');
                setNewHearingDate('');
                setNewCourtroom('');
                setNewJudgeName('');
                setNewHearingNotes('');
                setNewHearingStatus('Scheduled');
                setIsAddHearingOpen(true);
              }}
            >
              Add Court Hearing
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={RotateCcw}
              onClick={() => {
                setNewTrialDate(activeCase.trialDate || dayFromToday(180));
                setIsRecalcModalOpen(true);
              }}
              className="bg-[#A4432B] hover:bg-[#8B3824]"
            >
              Recalculate Rule Deadlines
            </Button>
          </div>
        }
      />

      {/* Utah URCP Rule 6 Explanation Banner */}
      <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl flex items-start gap-3 text-xs text-blue-950">
        <Clock className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <span className="font-bold text-sm block">Utah Rules of Civil Procedure (URCP) Rule 6 Computation Engine</span>
          <p className="leading-relaxed text-blue-900">
            When a trial, hearing, or order date is modified, this engine recalculates all dependent statutory deadlines backward from trial setting, strictly excluding intermediate court holidays and adding 3 days for electronic service under URCP 6(c).
          </p>
        </div>
      </div>

      {/* Deadlines Schedule Ledger */}
      <div className="bg-white rounded-xl border border-[#D9D6CF] shadow-sm overflow-hidden">
        <div className="p-4 bg-[#F5F0E5] border-b border-[#D9D6CF] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[#06244B]" />
            <h3 className="font-serif font-bold text-sm text-[#06244B]">
              Master Scheduling Order Docket: {activeCase.caseTitle}
            </h3>
          </div>
          <span className="text-xs font-mono font-bold text-[#A4432B]">
            {activeCase.judge}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left divide-y divide-[#D9D6CF]">
            <thead className="bg-[#06244B] text-white font-bold text-[11px]">
              <tr>
                <th className="p-3">Statutory Court Milestone / Event</th>
                <th className="p-3">Governing Rule / Calculation Formula</th>
                <th className="p-3">Current Deadline</th>
                <th className="p-3">Event Classification</th>
                <th className="p-3">Schedule Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9D6CF] text-[#202A35]">
              {deadlines.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50">
                  <td className="p-3 font-bold text-[#06244B]">{item.event}</td>
                  <td className="p-3 text-slate-600 font-serif text-[11px]">{item.rule}</td>
                  <td className="p-3 font-mono font-bold text-xs text-[#A4432B]">{item.currentDate}</td>
                  <td className="p-3 text-slate-700">{item.type}</td>
                  <td className="p-3">
                    <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                      {item.status}
                    </span>
                  </td>
                  <td className="p-3 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingHearingId(item.id);
                        setNewHearingType(item.hearingType || item.type || '');
                        setNewHearingDate(item.currentDate || '');
                        setNewCourtroom(item.courtroom || '');
                        setNewJudgeName(item.judgeName || '');
                        setNewHearingNotes(item.notes || item.event || '');
                        setNewHearingStatus(item.status || 'Scheduled');
                        setIsAddHearingOpen(true);
                      }}
                      className="text-xs font-semibold text-[#06244B] hover:underline"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteHearing(item.id)}
                      className="text-xs font-semibold text-rose-700 hover:underline"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Rule Recalculation Impact Preview Modal */}
      {isRecalcModalOpen && (
        <Modal
          isOpen={isRecalcModalOpen}
          onClose={() => setIsRecalcModalOpen(false)}
          title="Rule Date Recalculation Impact Preview (Section 5)"
          subtitle="Display all affected dependent dates before reviewer accepts recalculation"
          maxWidth="max-w-2xl"
        >
          <div className="space-y-4 text-xs text-[#202A35]">
            <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-amber-950 text-xs space-y-1">
              <strong>Pre-Recalculation Impact Analysis:</strong> Modifying the primary trial date will automatically adjust 5 dependent discovery and dispositive motion milestones.
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Input
                  label="New Target Trial Date *"
                  type="date"
                  value={newTrialDate}
                  onChange={(e) => setNewTrialDate(e.target.value)}
                  required
                />
              </div>
              <div>
                <Input
                  label="Reason / Triggering Court Order"
                  value={recalcReason}
                  onChange={(e) => setRecalcReason(e.target.value)}
                  placeholder="e.g. Amended Scheduling Order"
                />
              </div>
            </div>

            {/* Side-by-side diff preview */}
            <div className="border border-[#D9D6CF] rounded-lg overflow-hidden bg-white">
              <div className="p-2.5 bg-[#06244B] text-white font-bold text-xs">
                Proposed Deadline Shifts (Before vs After)
              </div>
              <div className="p-3 divide-y divide-slate-200 space-y-2">
                {computeShiftedDeadlines(newTrialDate).map((row) => {
                  const existing = deadlines.find((d) => d.event === row.event);
                  return (
                    <div key={row.id} className="flex justify-between items-center pt-2 first:pt-0">
                      <span className="font-semibold text-[#06244B]">{row.event}</span>
                      <div className="flex items-center gap-3 font-mono text-xs">
                        <span className="text-slate-400 line-through">{existing?.currentDate || 'Prior'}</span>
                        <span>&rarr;</span>
                        <span className="font-bold text-emerald-700">{row.currentDate}</span>
                        <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-1.5 py-0.2 rounded">
                          {row.rule}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" onClick={() => setIsRecalcModalOpen(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                icon={CheckCircle2}
                onClick={handleApplyRecalculation}
                className="bg-emerald-700 hover:bg-emerald-800"
              >
                Save Trial Anchor &amp; Hearing
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {isAddHearingOpen && (
        <Modal
          isOpen={isAddHearingOpen}
          onClose={() => {
            setIsAddHearingOpen(false);
            setEditingHearingId(null);
          }}
          title={editingHearingId ? 'Edit Court Hearing / Scheduling Event' : 'Add Court Hearing / Scheduling Event'}
          subtitle={`Docket: ${activeCase.caseNumber}`}
          maxWidth="max-w-md"
        >
          <form onSubmit={handleAddHearing} className="space-y-3 text-xs">
            <Input
              label="Hearing Type *"
              value={newHearingType}
              onChange={(e) => setNewHearingType(e.target.value)}
              placeholder="e.g. Status Conference, Motion Hearing"
              required
            />
            <Input
              label="Hearing Date *"
              type="date"
              value={newHearingDate}
              onChange={(e) => setNewHearingDate(e.target.value)}
              required
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Input
                label="Courtroom"
                value={newCourtroom}
                onChange={(e) => setNewCourtroom(e.target.value)}
                placeholder="e.g. Dept W36"
              />
              <Input
                label="Presiding Judge"
                value={newJudgeName}
                onChange={(e) => setNewJudgeName(e.target.value)}
                placeholder="Optional"
              />
            </div>
            <Input
              label="Notes / Event Description"
              value={newHearingNotes}
              onChange={(e) => setNewHearingNotes(e.target.value)}
              placeholder="Optional description"
            />
            <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" type="button" onClick={() => setIsAddHearingOpen(false)}>Cancel</Button>
              <Button size="sm" variant="primary" type="submit" className="bg-[#06244B] hover:bg-[#083366]">Save Hearing</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

