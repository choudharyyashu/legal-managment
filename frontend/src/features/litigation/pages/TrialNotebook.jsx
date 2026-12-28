import React, { useState, useEffect } from 'react';
import {
  BookOpen,
  Plus,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Users,
  FileText,
  Printer,
  Download,
  Award,
  DollarSign,
  Gavel,
  Landmark,
  Scale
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

export function TrialNotebook() {
  const { matters } = useMatters();
  const cases = React.useMemo(() => {
    return (matters || [])
      .filter((m) => matchesPracticeArea(m.practiceAreaId, 'pa-civ') || m.practiceAreaName?.toLowerCase().includes('litigation') || m.isLitigationContested)
      .map((m) => ({
        id: m.id,
        caseNumber: m.matterNumber,
        caseTitle: m.title,
        courtName: courtFacts(m).courtName || '',
        judge: courtFacts(m).judge || 'Judge Unassigned',
        trialDate: courtFacts(m).nextDate || 'Not Set',
        tier: courtFacts(m).courtName ? 'District Court' : 'Pre-Trial',
        leadAttorney: m.responsibleAttorneyName || '',
        status: m.status || 'Active',
      }));
  }, [matters]);
  const [selectedCaseId, setSelectedCaseId] = useCaseChoice(cases);
  const activeCase = cases.find((c) => c.id === selectedCaseId) || cases[0] || null;
  const setActiveCase = (next) => setSelectedCaseId(typeof next === 'function' ? (next(activeCase)?.id || '') : (next?.id || ''));
  const [dbNotebook, setDbNotebook] = useState([]);
  const [activeTab, setActiveTab] = useState('witnesses'); // 'witnesses', 'exhibits', 'motions', 'enforcement'
  const [isAddWitnessOpen, setIsAddWitnessOpen] = useState(false);
  const [isAddExhibitOpen, setIsAddExhibitOpen] = useState(false);
  const { addToast } = useToast();

  const loadNotebook = React.useCallback(async (matterId) => {
    if (!matterId) {
      setDbNotebook([]);
      return;
    }
    try {
      const rows = await litigationService.getTrialNotebook(matterId);
      setDbNotebook(Array.isArray(rows) ? rows : []);
    } catch {
      setDbNotebook([]);
    }
  }, []);

  useEffect(() => {
    loadNotebook(activeCase?.id);
  }, [activeCase?.id, loadNotebook]);

  const trial = React.useMemo(() => {
    const witnesses = dbNotebook
      .filter((item) => item.section === 'Witness Lists')
      .map((item, idx) => ({
        id: item.id,
        order: item.orderIndex ?? idx + 1,
        name: item.title,
        willCall: item.admissibility || 'Witness',
        estimateTime: 'TBD',
        purpose: item.description || '—',
      }));
    const exhibits = dbNotebook
      .filter((item) => item.section === 'Exhibits')
      .map((item, idx) => ({
        id: item.id,
        num: item.orderIndex ?? idx + 1,
        description: item.title,
        status: item.admissibility || 'Pending',
        objections: item.description || 'None',
      }));
    const motions = dbNotebook
      .filter((item) => item.section !== 'Witness Lists' && item.section !== 'Exhibits')
      .map((item) => ({
        id: item.id,
        title: item.title,
        movant: item.section || 'Motion',
        status: item.admissibility || 'Pending',
      }));
    return {
      trialDate: activeCase?.trialDate || 'Not Set',
      estimatedDays: '—',
      trialFormat: 'Civil Trial Docket',
      plaintiffWitnesses: witnesses,
      exhibitBinder: exhibits,
      motionsInLimine: motions,
    };
  }, [dbNotebook, activeCase?.trialDate]);

  const handleToggleNotebookStatus = async (itemId, nextStatus) => {
    if (!activeCase?.id || !itemId) return;
    try {
      await litigationService.updateTrialNotebookItem(activeCase.id, itemId, { admissibility: nextStatus });
      await loadNotebook(activeCase.id);
      addToast(`Updated admissibility/status to "${nextStatus}".`, 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to update trial notebook item.', 'error');
    }
  };

  const handleDeleteNotebookItem = async (itemId) => {
    if (!activeCase?.id || !itemId) return;
    if (!window.confirm('Delete this trial notebook entry?')) return;
    try {
      await litigationService.deleteTrialNotebookItem(activeCase.id, itemId);
      await loadNotebook(activeCase.id);
      addToast('Trial notebook item removed.', 'info');
    } catch (err) {
      addToast(err?.message || 'Failed to delete trial notebook item.', 'error');
    }
  };

  // Add witness state
  const [wName, setWName] = useState('');
  const [wCall, setWCall] = useState('Will Call');
  const [wTime, setWTime] = useState('2.0 hrs');
  const [wPurpose, setWPurpose] = useState('');

  // Add exhibit state
  const [exNum, setExNum] = useState('');
  const [exDesc, setExDesc] = useState('');
  const [exStatus, setExStatus] = useState('Stipulated Admissible');
  const [exObj, setExObj] = useState('None');

  const handleAddWitness = async (e) => {
    e.preventDefault();
    if (!activeCase?.id) {
      addToast('Select a litigation matter first.', 'error');
      return;
    }
    const orderIdx = trial.plaintiffWitnesses.length + 1;
    try {
      await litigationService.createTrialNotebookItem(activeCase.id, {
        section: 'Witness Lists',
        title: wName,
        description: `${wCall} (${wTime}) - ${wPurpose}`,
        admissibility: wCall,
        orderIndex: orderIdx,
      });
      await loadNotebook(activeCase.id);
      addToast(`Witness ${wName} saved to trial examination roster.`, 'success');
      setIsAddWitnessOpen(false);
      setWName('');
      setWPurpose('');
    } catch (err) {
      addToast(err?.message || 'Failed to save witness to database.', 'error');
    }
  };

  const handleAddExhibit = async (e) => {
    e.preventDefault();
    if (!activeCase?.id) {
      addToast('Select a litigation matter first.', 'error');
      return;
    }
    try {
      await litigationService.createTrialNotebookItem(activeCase.id, {
        section: 'Exhibits',
        title: `Exhibit ${exNum}: ${exDesc}`,
        description: `Objections: ${exObj}`,
        admissibility: exStatus,
      });
      await loadNotebook(activeCase.id);
      addToast(`Exhibit ${exNum} saved to Trial Binder.`, 'success');
      setIsAddExhibitOpen(false);
      setExNum('');
      setExDesc('');
    } catch (err) {
      addToast(err?.message || 'Failed to save exhibit to database.', 'error');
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
        title="Trial Notebook, Hearing Packages &amp; Enforcement"
        subtitle="Manage witness examination orders, exhibit binders, motions in limine, and post-judgment enforcement (Sections 7 &amp; 8)."
        breadcrumbs={[
          { label: 'Litigation Workspace', to: '/litigation/dashboard' },
          { label: 'Trial Notebook' }
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={Printer}
              onClick={() => window.print()}
            >
              Print Trial Notebook
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={Plus}
              onClick={() => setIsAddWitnessOpen(true)}
              className="bg-[#A4432B] hover:bg-[#8B3824]"
            >
              Add Witness
            </Button>
          </div>
        }
      />

      {/* Trial Header Setting Card */}
      <div className="p-4 bg-[#06244B] text-white rounded-xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
        <div>
          <div className="flex items-center gap-2">
            <Gavel className="w-5 h-5 text-amber-300" />
            <span className="font-serif font-bold text-base text-white">Trial Setting: {trial.trialDate}</span>
            <span className="bg-[#A4432B] px-2 py-0.5 rounded text-[10px] font-bold">
              {trial.trialFormat}
            </span>
          </div>
          <p className="text-slate-300 mt-0.5">
            Presiding: <strong>{activeCase.judge}</strong> • Court: <strong>{activeCase.courtName || 'District Court'}</strong>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="bg-white/10 px-3 py-1 rounded text-amber-200 font-mono font-bold">
            {trial.plaintiffWitnesses?.length || 0} Witnesses • {trial.exhibitBinder?.length || 0} Exhibits Tabbed
          </span>
        </div>
      </div>

      {/* Trial Sub-Tabs */}
      <div className="flex items-center gap-2 border-b border-[#D9D6CF] pb-2 text-xs">
        {[
          { id: 'witnesses', label: '1. Witness Examination Order', count: trial.plaintiffWitnesses?.length || 0 },
          { id: 'exhibits', label: '2. Trial Exhibit Binder', count: trial.exhibitBinder?.length || 0 },
          { id: 'motions', label: '3. Motions in Limine', count: trial.motionsInLimine?.length || 0 },
          { id: 'enforcement', label: '4. Judgment & Writs Enforcement', count: 1 },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-3 py-1.5 rounded-lg font-semibold transition-all ${
              activeTab === tab.id
                ? 'bg-[#06244B] text-white shadow-sm'
                : 'bg-white border border-[#D9D6CF] text-[#667085] hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Witness Examination Order */}
      {activeTab === 'witnesses' && (
        <div className="bg-white rounded-xl border border-[#D9D6CF] shadow-sm overflow-hidden">
          <div className="p-4 bg-[#F5F0E5] border-b border-[#D9D6CF] flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-serif font-bold text-sm text-[#06244B]">
              Plaintiff's Trial Witness Roster &amp; Direct Examination Plan
            </h3>
            <Button
              size="sm"
              variant="outline"
              icon={Plus}
              onClick={() => setIsAddWitnessOpen(true)}
              className="text-xs"
            >
              Add Witness
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left divide-y divide-[#D9D6CF]">
              <thead className="bg-[#06244B] text-white font-bold text-[11px]">
                <tr>
                  <th className="p-3 w-16">Order</th>
                  <th className="p-3">Witness Name</th>
                  <th className="p-3">Designation</th>
                  <th className="p-3">Estimated Time</th>
                  <th className="p-3">Substantive Scope &amp; Examination Purpose</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D9D6CF] text-[#202A35]">
                {(trial.plaintiffWitnesses || []).map((w) => (
                  <tr key={w.id || w.order} className="hover:bg-slate-50">
                    <td className="p-3 font-mono font-bold text-sm text-[#A4432B]">#{w.order}</td>
                    <td className="p-3 font-bold text-[#06244B]">{w.name}</td>
                    <td className="p-3">
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                        w.willCall.includes('Will Call')
                          ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                          : 'bg-amber-100 text-amber-900 border border-amber-300'
                      }`}>
                        {w.willCall}
                      </span>
                    </td>
                    <td className="p-3 font-mono">{w.estimateTime}</td>
                    <td className="p-3 text-slate-700 leading-relaxed">{w.purpose}</td>
                    <td className="p-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => handleToggleNotebookStatus(w.id, w.willCall === 'Will Call' ? 'May Call' : 'Will Call')}
                        className="text-xs font-semibold text-[#06244B] hover:underline"
                      >
                        Toggle
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteNotebookItem(w.id)}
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
      )}

      {/* Tab 2: Trial Exhibit Binder */}
      {activeTab === 'exhibits' && (
        <div className="bg-white rounded-xl border border-[#D9D6CF] shadow-sm overflow-hidden">
          <div className="p-4 bg-[#F5F0E5] border-b border-[#D9D6CF] flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-serif font-bold text-sm text-[#06244B]">
              Numbered Trial Exhibits Binder &amp; Evidentiary Objections
            </h3>
            <Button
              size="sm"
              variant="outline"
              icon={Plus}
              onClick={() => setIsAddExhibitOpen(true)}
              className="text-xs"
            >
              Add Trial Exhibit
            </Button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left divide-y divide-[#D9D6CF]">
              <thead className="bg-[#06244B] text-white font-bold text-[11px]">
                <tr>
                  <th className="p-3 w-20">Exhibit #</th>
                  <th className="p-3">Document Description</th>
                  <th className="p-3">Admissibility Status</th>
                  <th className="p-3">Defense Objections / Foundation</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D9D6CF] text-[#202A35]">
                {(trial.exhibitBinder || []).map((ex) => (
                  <tr key={ex.id || ex.num} className="hover:bg-slate-50">
                    <td className="p-3 font-mono font-bold text-sm text-[#A4432B]">{ex.num}</td>
                    <td className="p-3 font-medium text-[#06244B]">{ex.description}</td>
                    <td className="p-3">
                      <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                        ex.status.includes('Stipulated')
                          ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                          : 'bg-amber-100 text-amber-900 border border-amber-300'
                      }`}>
                        {ex.status}
                      </span>
                    </td>
                    <td className="p-3 text-slate-600 text-xs italic">{ex.objections}</td>
                    <td className="p-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => handleToggleNotebookStatus(ex.id, ex.status.includes('Stipulated') ? 'Admitted' : 'Stipulated Admissible')}
                        className="text-xs font-semibold text-[#06244B] hover:underline"
                      >
                        Mark Status
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteNotebookItem(ex.id)}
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
      )}

      {/* Tab 3: Motions in Limine */}
      {activeTab === 'motions' && (
        <div className="bg-white rounded-xl border border-[#D9D6CF] shadow-sm overflow-hidden">
          <div className="p-4 bg-[#F5F0E5] border-b border-[#D9D6CF]">
            <h3 className="font-serif font-bold text-sm text-[#06244B]">
              Pretrial Motions in Limine &amp; Evidentiary Exclusions
            </h3>
          </div>

          <div className="p-4 divide-y divide-[#D9D6CF]">
            {(trial.motionsInLimine || []).map((mil) => (
              <div key={mil.id} className="py-3 first:pt-0 flex justify-between items-center text-xs">
                <div>
                  <div className="font-bold text-[#06244B]">{mil.title}</div>
                  <div className="text-[11px] text-[#667085]">Movant: {mil.movant}</div>
                </div>
                <span className="font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 text-[10px]">
                  {mil.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 4: Judgment & Enforcement */}
      {activeTab === 'enforcement' && (
        <div className="space-y-4">
          <div className="p-5 bg-white border border-[#D9D6CF] rounded-xl shadow-sm space-y-3 text-xs">
            <h4 className="font-serif font-bold text-sm text-[#06244B] border-b border-[#D9D6CF] pb-2 flex items-center gap-2">
              <Scale className="w-4 h-4 text-[#A4432B]" />
              Judgment Terms &amp; Post-Judgment Enforcement Engine (Utah Code § 78B-5-201)
            </h4>
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-amber-900">
              Judgment amounts, interest and writs do not have their own records here. Save the judgment as a Trial Notebook entry, and the signed order under the matter&apos;s documents.
            </div>
          </div>
        </div>
      )}

      {/* Add Witness Modal */}
      {isAddWitnessOpen && (
        <Modal
          isOpen={isAddWitnessOpen}
          onClose={() => setIsAddWitnessOpen(false)}
          title="Add Witness to Direct Examination Roster"
          subtitle={`Trial Setting: ${trial.trialDate}`}
          maxWidth="max-w-md"
        >
          <form onSubmit={handleAddWitness} className="space-y-4 text-xs">
            <div>
              <Input
                label="Witness Full Legal Name *"
                value={wName}
                onChange={(e) => setWName(e.target.value)}
                placeholder="e.g. Dr. Arthur Miller, Ph.D."
                required
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#202A35] uppercase mb-1">
                  Call Designation
                </label>
                <select
                  value={wCall}
                  onChange={(e) => setWCall(e.target.value)}
                  className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white font-medium"
                >
                  <option value="Will Call">Will Call</option>
                  <option value="May Call">May Call</option>
                  <option value="May Call (Hostile / Adverse)">May Call (Hostile / Adverse)</option>
                  <option value="Rebuttal Witness">Rebuttal Witness</option>
                </select>
              </div>
              <div>
                <Input
                  label="Estimated Direct Time"
                  value={wTime}
                  onChange={(e) => setWTime(e.target.value)}
                  placeholder="e.g. 1.5 hrs"
                />
              </div>
            </div>
            <div>
              <Input
                label="Substantive Scope &amp; Key Testimony Purpose"
                value={wPurpose}
                onChange={(e) => setWPurpose(e.target.value)}
                placeholder="e.g. Establish contract execution and verify delivery logs..."
                required
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" type="button" onClick={() => setIsAddWitnessOpen(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" type="submit" className="bg-[#A4432B] hover:bg-[#8B3824]">
                Add to Trial Plan
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Add Exhibit Modal */}
      {isAddExhibitOpen && (
        <Modal
          isOpen={isAddExhibitOpen}
          onClose={() => setIsAddExhibitOpen(false)}
          title="Add Exhibit to Trial Binder"
          subtitle="Pre-mark exhibit with designated trial exhibit number"
          maxWidth="max-w-md"
        >
          <form onSubmit={handleAddExhibit} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Input
                label="Exhibit Number *"
                value={exNum}
                onChange={(e) => setExNum(e.target.value)}
                placeholder="e.g. P-05 or D-12"
                required
              />
              <div>
                <label className="block text-[11px] font-semibold text-[#202A35] uppercase mb-1">
                  Stipulation / Status
                </label>
                <select
                  value={exStatus}
                  onChange={(e) => setExStatus(e.target.value)}
                  className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white font-medium"
                >
                  <option value="Stipulated Admissible">Stipulated Admissible</option>
                  <option value="Objection Pending">Objection Pending</option>
                  <option value="Contested (Foundation Required)">Contested (Foundation Required)</option>
                </select>
              </div>
            </div>
            <div>
              <Input
                label="Document Description *"
                value={exDesc}
                onChange={(e) => setExDesc(e.target.value)}
                placeholder="e.g. Certified Bill of Lading dated Nov 12, 2024"
                required
              />
            </div>
            <div>
              <Input
                label="Known Defense Objections"
                value={exObj}
                onChange={(e) => setExObj(e.target.value)}
                placeholder="e.g. Rule 802 Hearsay or Rule 403 Prejudicial"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" type="button" onClick={() => setIsAddExhibitOpen(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" type="submit" className="bg-[#06244B] hover:bg-[#0B356D]">
                Add to Exhibit Binder
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

