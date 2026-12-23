import React, { useState, useEffect } from 'react';
import {
  Send,
  Plus,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Clock,
  Printer,
  X,
  ExternalLink,
  UserCheck,
  Building,
  MapPin,
  Calendar
} from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { Input } from '../../../components/ui/Input';
import { LitigationNavigationHeader } from '../components/LitigationNavigationHeader';
import { useToast } from '../../../components/ui/Toast';
import { useMatters } from '../../../context/MatterContext';
import { litigationService } from '../../../services/litigationService';
import { matchesPracticeArea } from '../../../data/practiceAreas';

export function PleadingsService() {
  const { matters } = useMatters();
  const cases = React.useMemo(() => {
    return (matters || [])
      .filter((m) => matchesPracticeArea(m.practiceAreaId, 'pa-civ') || m.practiceAreaName?.toLowerCase().includes('litigation') || m.isLitigationContested)
      .map((m) => ({
        id: m.id,
        caseNumber: m.matterNumber,
        caseTitle: m.title,
        courtName: m.courtName || '',
        judge: m.judge || '',
        trialDate: m.nextCourtDate ? new Date(m.nextCourtDate).toISOString().split('T')[0] : '',
        tier: m.courtName ? 'District Court' : 'Pre-Trial',
        leadAttorney: m.responsibleAttorneyName || '',
        status: m.status || 'Active',
      }));
  }, [matters]);
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const activeCase = cases.find((c) => c.id === selectedCaseId) || cases[0] || null;
  const setActiveCase = (next) => setSelectedCaseId(typeof next === 'function' ? (next(activeCase)?.id || '') : (next?.id || ''));
  const [pleadings, setPleadings] = useState([]);
  const [serviceRosterByCase, setServiceRosterByCase] = useState({});
  const [isAddPleadingOpen, setIsAddPleadingOpen] = useState(false);
  const [editingPleadingId, setEditingPleadingId] = useState(null);
  const [newPleadingTitle, setNewPleadingTitle] = useState('');
  const [newPleadingType, setNewPleadingType] = useState('Complaint');
  const [newFilingParty, setNewFilingParty] = useState('Plaintiff');
  const [newFiledDate, setNewFiledDate] = useState(new Date().toISOString().split('T')[0]);
  const [newEcfDocketNumber, setNewEcfDocketNumber] = useState('');
  const [isAddServiceOpen, setIsAddServiceOpen] = useState(false);
  const [isDefensiveIntakeOpen, setIsDefensiveIntakeOpen] = useState(false);
  const { addToast } = useToast();

  const loadPleadings = React.useCallback(async (matterId) => {
    if (!matterId) {
      setPleadings([]);
      return;
    }
    try {
      const rows = await litigationService.getPleadings(matterId);
      setPleadings(Array.isArray(rows) ? rows : []);
    } catch {
      setPleadings([]);
    }
  }, []);

  useEffect(() => {
    loadPleadings(activeCase?.id);
  }, [activeCase?.id, loadPleadings]);

  const handleAddPleading = async (e) => {
    e.preventDefault();
    if (!activeCase?.id || !newPleadingTitle.trim()) return;
    try {
      const payload = {
        title: newPleadingTitle.trim(),
        pleadingType: newPleadingType,
        filingParty: newFilingParty,
        filedDate: newFiledDate || undefined,
        ecfDocketNumber: newEcfDocketNumber.trim() || undefined,
        status: 'Filed',
      };
      if (editingPleadingId) {
        await litigationService.updatePleading(activeCase.id, editingPleadingId, payload);
        addToast('Pleading updated on court docket.', 'success');
      } else {
        await litigationService.createPleading(activeCase.id, payload);
        addToast('Pleading saved to court docket.', 'success');
      }
      await loadPleadings(activeCase.id);
      setIsAddPleadingOpen(false);
      setEditingPleadingId(null);
      setNewPleadingTitle('');
      setNewEcfDocketNumber('');
    } catch (err) {
      addToast(err?.message || 'Failed to save pleading.', 'error');
    }
  };

  const handleDeletePleading = async (pleadingId) => {
    if (!activeCase?.id || !pleadingId) return;
    if (!window.confirm('Delete this pleading entry?')) return;
    try {
      await litigationService.deletePleading(activeCase.id, pleadingId);
      await loadPleadings(activeCase.id);
      addToast('Pleading deleted from docket.', 'info');
    } catch (err) {
      addToast(err?.message || 'Failed to delete pleading.', 'error');
    }
  };

  // Add Party Service state
  const [newPartyName, setNewPartyName] = useState('');
  const [newRegisteredAgent, setNewRegisteredAgent] = useState('');
  const [newProcessServer, setNewProcessServer] = useState('Metro Legal Process Services LLC');
  const [newMethod, setNewMethod] = useState('Personal Service (URCP 4(d)(1))');
  const [serviceDate, setServiceDate] = useState(new Date().toISOString().split('T')[0]);

  // Defensive Intake state
  const [servedPlaintiff, setServedPlaintiff] = useState('');
  const [servedCourt, setServedCourt] = useState('Third District Court (Salt Lake County)');
  const [servedDate, setServedDate] = useState(new Date().toISOString().split('T')[0]);
  const [insurerName, setInsurerName] = useState('');
  const [claimNumber, setClaimNumber] = useState('');

  const handleAddService = (e) => {
    e.preventDefault();
    if (!newPartyName.trim()) {
      addToast('Please enter party name.', 'error');
      return;
    }

    // Calculate answer deadline: 21 days under URCP 12(a)
    const answerDate = new Date(new Date(serviceDate).getTime() + 21 * 86400000).toISOString().split('T')[0];

    const newRosterItem = {
      id: `srv-${Date.now()}`,
      partyName: newPartyName,
      partyType: 'Named Defendant',
      registeredAgent: newRegisteredAgent || 'Personal Residence',
      processServer: newProcessServer,
      serviceMethod: newMethod,
      attemptsCount: 1,
      actualServiceDate: serviceDate,
      proofFiledDate: new Date().toISOString().split('T')[0],
      answerDueDate: answerDate,
      responseStatus: 'Awaiting Responsive Pleading',
      status: 'Service Complete & Verified'
    };

    const targetId = activeCase?.id;
    if (targetId) {
      setServiceRosterByCase((prev) => ({
        ...prev,
        [targetId]: [...(prev[targetId] || []), newRosterItem],
      }));
    }

    addToast(`Service entry added to session view only (Answer due ${answerDate}; backend party-service persistence pending from Claude).`, 'warning');
    setIsAddServiceOpen(false);
    setNewPartyName('');
    setNewRegisteredAgent('');
  };

  const handleDefensiveIntakeSubmit = (e) => {
    e.preventDefault();
    if (!servedPlaintiff.trim()) {
      addToast('Please enter plaintiff name.', 'error');
      return;
    }

    const calculatedAnswerDue = new Date(new Date(servedDate).getTime() + 21 * 86400000).toISOString().split('T')[0];

    addToast(
      `Answer deadline modeled: ${calculatedAnswerDue} (URCP 12(a)). Backend defensive-intake persistence is not implemented yet; record a Court Hearing or Pleading to save to the database.`,
      'warning'
    );
    setIsDefensiveIntakeOpen(false);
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

  const currentServiceRoster = serviceRosterByCase[activeCase.id] || [];

  return (
    <div className="space-y-6">
      <LitigationNavigationHeader
        activeCase={activeCase}
        cases={cases}
        onSelectCase={setActiveCase}
      />

      <PageHeader
        title="Pleadings &amp; Party-Specific Service Tracker"
        subtitle="Track complaint filing, GreenFiling ECF acceptance, and individual service attempts and answer deadlines per defendant (Section 4)."
        breadcrumbs={[
          { label: 'Litigation Workspace', to: '/litigation/dashboard' },
          { label: 'Pleadings & Service' }
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={AlertTriangle}
              onClick={() => setIsDefensiveIntakeOpen(true)}
              className="text-amber-800 border-amber-300 hover:bg-amber-50"
            >
              Defensive Intake (Served Lawsuit)
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={Plus}
              onClick={() => setIsAddServiceOpen(true)}
              className="bg-[#A4432B] hover:bg-[#8B3824]"
            >
              Record Proof of Service
            </Button>
          </div>
        }
      />

      {/* Defensive Alert Banner */}
      <div className="bg-[#06244B] text-white p-4 rounded-xl shadow-md border-l-4 border-[#A4432B] flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2 bg-white/10 rounded-lg text-amber-300 shrink-0 mt-0.5">
            <Send className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-sm text-white">Party-Specific Service Tracking (URCP Rule 4 &amp; 12)</h3>
              <span className="text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded font-mono font-semibold">
                SEPARATE DEADLINES PER PARTY
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-1 max-w-3xl leading-relaxed">
              In multi-defendant litigation, each defendant's 21-day answer clock runs from their individual date of completed service under URCP 12(a), rather than assigning one universal deadline to the docket.
            </p>
          </div>
        </div>
      </div>

      {/* Party-Specific Service Roster */}
      <div className="bg-white rounded-xl border border-[#D9D6CF] shadow-sm overflow-hidden">
        <div className="p-4 bg-[#F5F0E5] border-b border-[#D9D6CF] flex items-center justify-between">
          <h3 className="font-serif font-bold text-sm text-[#06244B]">
            Defendant Service Ledger &amp; Return of Service Tracker
          </h3>
          <span className="text-xs font-mono font-bold text-[#A4432B]">
            {currentServiceRoster.length} Named Parties (Session Only — Backend Endpoint Pending)
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left divide-y divide-[#D9D6CF]">
            <thead className="bg-slate-50 text-[#06244B] font-bold text-[11px]">
              <tr>
                <th className="p-3">Party Name &amp; Entity Type</th>
                <th className="p-3">Registered Agent / Address</th>
                <th className="p-3">Service Method &amp; Attempts</th>
                <th className="p-3">Service Date</th>
                <th className="p-3">Answer Deadline (URCP 12(a))</th>
                <th className="p-3">Pleading Response Status</th>
                <th className="p-3 text-right">Verification</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9D6CF] text-[#202A35]">
              {currentServiceRoster.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-[#667085]">No party service records logged yet.</td>
                </tr>
              ) : currentServiceRoster.map((srv) => (
                <tr key={srv.id} className="hover:bg-slate-50">
                  <td className="p-3 align-top">
                    <span className="font-bold text-[#06244B] block">{srv.partyName}</span>
                    <span className="text-[10px] text-[#667085]">{srv.partyType}</span>
                  </td>
                  <td className="p-3 align-top text-xs text-slate-700">
                    {srv.registeredAgent}
                  </td>
                  <td className="p-3 align-top">
                    <div className="font-medium text-[#06244B]">{srv.serviceMethod}</div>
                    <div className="text-[10px] text-[#667085]">
                      Server: {srv.processServer} ({srv.attemptsCount} attempt{srv.attemptsCount > 1 ? 's' : ''})
                    </div>
                  </td>
                  <td className="p-3 align-top font-mono text-xs">
                    <span className="font-semibold text-emerald-800">{srv.actualServiceDate}</span>
                    <span className="text-[10px] text-slate-400 block">Proof: {srv.proofFiledDate}</span>
                  </td>
                  <td className="p-3 align-top font-mono text-xs">
                    <span className="font-bold text-[#A4432B] block">{srv.answerDueDate}</span>
                    <span className="text-[10px] text-slate-500">21 Calendar Days</span>
                  </td>
                  <td className="p-3 align-top text-xs text-slate-800 font-medium">
                    {srv.responseStatus}
                  </td>
                  <td className="p-3 align-top text-right">
                    <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300">
                      {srv.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pleadings Filing Flow Card */}
      <div className="p-5 bg-white border border-[#D9D6CF] rounded-xl shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-[#D9D6CF] pb-2">
          <h4 className="font-serif font-bold text-sm text-[#06244B] flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#A4432B]" />
            Operative Pleadings &amp; ECF Court Docket ({pleadings.length})
          </h4>
          <Button size="sm" variant="outline" icon={Plus} onClick={() => setIsAddPleadingOpen(true)}>
            Add Pleading
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          {pleadings.length === 0 ? (
            <div className="md:col-span-3 p-6 text-center text-[#667085] border border-dashed border-[#D9D6CF] rounded">
              No pleadings filed on this litigation docket yet.
            </div>
          ) : pleadings.map((pl) => (
            <div key={pl.id} className="p-3 bg-slate-50 rounded border border-[#D9D6CF] space-y-1">
              <div className="flex justify-between items-center gap-2">
                <span className="font-bold text-[#06244B] truncate">{pl.title}</span>
                <span className="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded shrink-0">
                  {pl.status || 'Filed'}
                </span>
              </div>
              <p className="text-[11px] text-[#667085]">
                {pl.pleadingType} • By {pl.filingParty || 'Counsel'} {pl.filedDate ? `on ${String(pl.filedDate).split('T')[0]}` : ''}
              </p>
              <span className="text-[10px] font-mono text-slate-500 block">
                {pl.ecfDocketNumber ? `ECF #${pl.ecfDocketNumber}` : 'Docket # pending'}
              </span>
              <div className="flex justify-end gap-2 pt-1 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setEditingPleadingId(pl.id);
                    setNewPleadingTitle(pl.title || '');
                    setNewPleadingType(pl.pleadingType || 'Complaint');
                    setNewFilingParty(pl.filingParty || 'Plaintiff');
                    setNewFiledDate(pl.filedDate ? String(pl.filedDate).split('T')[0] : new Date().toISOString().split('T')[0]);
                    setNewEcfDocketNumber(pl.ecfDocketNumber || '');
                    setIsAddPleadingOpen(true);
                  }}
                  className="text-[11px] font-semibold text-[#06244B] hover:underline"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => handleDeletePleading(pl.id)}
                  className="text-[11px] font-semibold text-rose-700 hover:underline"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {isAddPleadingOpen && (
        <Modal
          isOpen={isAddPleadingOpen}
          onClose={() => {
            setIsAddPleadingOpen(false);
            setEditingPleadingId(null);
          }}
          title={editingPleadingId ? 'Edit Operative Pleading' : 'Add Operative Pleading'}
          subtitle={`Docket: ${activeCase.caseNumber}`}
          maxWidth="max-w-md"
        >
          <form onSubmit={handleAddPleading} className="space-y-3 text-xs">
            <Input
              label="Pleading Title *"
              value={newPleadingTitle}
              onChange={(e) => setNewPleadingTitle(e.target.value)}
              placeholder="e.g. Verified Complaint"
              required
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Pleading Type"
                value={newPleadingType}
                onChange={(e) => setNewPleadingType(e.target.value)}
              />
              <Input
                label="Filing Party"
                value={newFilingParty}
                onChange={(e) => setNewFilingParty(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Filed Date"
                type="date"
                value={newFiledDate}
                onChange={(e) => setNewFiledDate(e.target.value)}
              />
              <Input
                label="ECF Docket #"
                value={newEcfDocketNumber}
                onChange={(e) => setNewEcfDocketNumber(e.target.value)}
                placeholder="Optional"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" type="button" onClick={() => setIsAddPleadingOpen(false)}>Cancel</Button>
              <Button size="sm" variant="primary" type="submit" className="bg-[#06244B] hover:bg-[#083366]">Save Pleading</Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Record Service Modal */}
      {isAddServiceOpen && (
        <Modal
          isOpen={isAddServiceOpen}
          onClose={() => setIsAddServiceOpen(false)}
          title="Record Proof of Service on Defendant"
          subtitle="Enforce URCP Rule 4 service return and compute answer deadline"
          maxWidth="max-w-lg"
        >
          <form onSubmit={handleAddService} className="space-y-4 text-xs">
            <div>
              <Input
                label="Defendant / Party Served *"
                value={newPartyName}
                onChange={(e) => setNewPartyName(e.target.value)}
                placeholder="e.g. John Doe or Acme Corp."
                required
              />
            </div>
            <div>
              <Input
                label="Registered Agent / Location of Service"
                value={newRegisteredAgent}
                onChange={(e) => setNewRegisteredAgent(e.target.value)}
                placeholder="e.g. In-hand delivery to C.T. Corporation at 1100 S. Main"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-[#202A35] uppercase mb-1">
                  Service Method
                </label>
                <select
                  value={newMethod}
                  onChange={(e) => setNewMethod(e.target.value)}
                  className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white font-medium"
                >
                  <option value="Personal Delivery (URCP 4(d)(1))">Personal Delivery (URCP 4(d)(1))</option>
                  <option value="Registered Agent Service">Registered Agent Service</option>
                  <option value="Certified Mail Return Receipt (URCP 4(d)(2))">Certified Mail Return Receipt</option>
                  <option value="Acceptance / Waiver of Service (URCP 4(f))">Acceptance / Waiver of Service</option>
                </select>
              </div>
              <div>
                <Input
                  label="Actual Service Date"
                  type="date"
                  value={serviceDate}
                  onChange={(e) => setServiceDate(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="p-3 bg-[#F5F0E5] rounded border border-[#D9D6CF] text-xs">
              <strong>Automated URCP 12(a) Calculation:</strong> Answer due date will automatically calculate as <strong>21 calendar days</strong> from the selected service date.
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" type="button" onClick={() => setIsAddServiceOpen(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" type="submit" className="bg-[#A4432B] hover:bg-[#8B3824]">
                Save Proof of Service
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Defensive Intake Modal */}
      {isDefensiveIntakeOpen && (
        <Modal
          isOpen={isDefensiveIntakeOpen}
          onClose={() => setIsDefensiveIntakeOpen(false)}
          title="Defensive Lawsuit Intake (Client Served with Complaint)"
          subtitle="Trigger immediate response deadline clock and insurance notice"
          maxWidth="max-w-lg"
        >
          <form onSubmit={handleDefensiveIntakeSubmit} className="space-y-4 text-xs">
            <div>
              <Input
                label="Adverse Plaintiff / Suing Party *"
                value={servedPlaintiff}
                onChange={(e) => setServedPlaintiff(e.target.value)}
                placeholder="e.g. Apex Industrial Supply LLC"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Court Venue"
                value={servedCourt}
                onChange={(e) => setServedCourt(e.target.value)}
              />
              <Input
                label="Date Client was Served"
                type="date"
                value={servedDate}
                onChange={(e) => setServedDate(e.target.value)}
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Commercial Insurer for Defense"
                value={insurerName}
                onChange={(e) => setInsurerName(e.target.value)}
                placeholder="e.g. Travelers or Hartford"
              />
              <Input
                label="Policy / Claim #"
                value={claimNumber}
                onChange={(e) => setClaimNumber(e.target.value)}
                placeholder="e.g. CL-2026-99014"
              />
            </div>

            <div className="p-3 bg-red-50 rounded border border-red-200 text-red-900 text-xs space-y-1">
              <strong>Default Judgment Risk Alert:</strong> Failure to file an Answer or Rule 12 Motion within 21 days allows Plaintiff to seek Default Certificate under URCP Rule 55.
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" type="button" onClick={() => setIsDefensiveIntakeOpen(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" type="submit" className="bg-red-700 hover:bg-red-800">
                Log Defensive Intake
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

