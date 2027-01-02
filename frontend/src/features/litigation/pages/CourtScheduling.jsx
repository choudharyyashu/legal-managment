import React, { useState, useEffect } from 'react';
import { Calendar } from 'lucide-react';
import { CasePath } from '../../../components/shared/CasePath';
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
  const [isAddHearingOpen, setIsAddHearingOpen] = useState(false);
  const [editingHearingId, setEditingHearingId] = useState(null);
  const [newHearingType, setNewHearingType] = useState('Pre-Trial Conference');
  const [newHearingDate, setNewHearingDate] = useState('');
  const [newCourtroom, setNewCourtroom] = useState('');
  const [newJudgeName, setNewJudgeName] = useState('');
  const [newHearingNotes, setNewHearingNotes] = useState('');
  const [newHearingStatus, setNewHearingStatus] = useState('Scheduled');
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
        title="Court Events &amp; Deadlines"
        subtitle="Record the events of the case. The dates under the Utah rules follow from them and wait for an attorney to confirm."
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
          </div>
        }
      />

      <CasePath matterId={activeCase.id} onChanged={() => refreshMatters?.()} />

      {/* Deadlines Schedule Ledger */}
      <div className="bg-white rounded-xl border border-[#D9D6CF] shadow-sm overflow-hidden">
        <div className="p-4 bg-[#F5F0E5] border-b border-[#D9D6CF] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[#06244B]" />
            <h3 className="font-serif font-bold text-sm text-[#06244B]">
              Court Hearings: {activeCase.caseTitle}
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
                <th className="p-3">Event</th>
                <th className="p-3">Courtroom / Judge</th>
                <th className="p-3">Date</th>
                <th className="p-3">Type</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9D6CF] text-[#202A35]">
              {deadlines.length === 0 && (
                <tr><td colSpan={6} className="p-6 text-center text-[#667085]">No hearings have been recorded.</td></tr>
              )}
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

