import React, { useState, useEffect } from 'react';
import {
  Shield,
  FileText,
  Video,
  Download,
  Plus,
  FileCheck,
  Edit3,
  X
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../../../components/ui/Toast';
import { useMatters } from '../../../../context/MatterContext';
import { useCaseChoice } from '../../../../hooks/useCaseChoice';
import { specialtyService } from '../../../../services/specialtyService';
import { RecordPanel } from '../../../../components/shared/RecordPanel';
import { PLEA_OFFERS } from '../../../../data/practiceRecords';

export function CriminalWorkspace() {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const { matters } = useMatters();
  const [dbCase, setDbCase] = useState(null);
  const [dbCharges, setDbCharges] = useState([]);
  const [loadingCase, setLoadingCase] = useState(false);
  const [savingCase, setSavingCase] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showChargeModal, setShowChargeModal] = useState(false);
  const [editingChargeId, setEditingChargeId] = useState(null);
  const [caseForm, setCaseForm] = useState({
    defendantName: '',
    courtJurisdiction: '',
    caseDocketNumber: '',
    presidingJudge: '',
    prosecutingAgency: '',
    bailAmount: '',
    custodyStatus: '',
    arraignmentDate: '',
    preliminaryHearingDate: '',
    trialDate: '',
    status: '',
    notes: '',
  });
  const [chargeForm, setChargeForm] = useState({
    countNumber: 1,
    statuteCode: '',
    chargeTitle: '',
    severityClass: 'Third Degree Felony',
    plea: 'Not Guilty',
    disposition: '',
  });
  const criminalMatters = React.useMemo(
    () => (matters || []).filter((m) => m.practiceAreaName?.toLowerCase().includes('criminal')),
    [matters]
  );
  const [selectedCaseId, setSelectedCaseId] = useCaseChoice(criminalMatters);
  const [activeTab, setActiveTab] = useState('charges');

  const loadCriminalData = React.useCallback(async (targetId) => {
    if (!targetId) {
      setDbCase(null);
      setDbCharges([]);
      return;
    }
    setLoadingCase(true);
    try {
      const [caseRes, chargesRes] = await Promise.all([
        specialtyService.getCriminalCase(targetId).catch(() => null),
        specialtyService.getCriminalCharges(targetId).catch(() => []),
      ]);
      setDbCase(caseRes || null);
      setDbCharges(Array.isArray(chargesRes) ? chargesRes : []);
    } finally {
      setLoadingCase(false);
    }
  }, []);

  useEffect(() => {
    const targetId = selectedCaseId || criminalMatters[0]?.id;
    if (targetId && !selectedCaseId) setSelectedCaseId(targetId);
    loadCriminalData(targetId);
  }, [selectedCaseId, criminalMatters, loadCriminalData]);

  const cases = React.useMemo(() => {
    return criminalMatters.map((m) => {
      const record = dbCase && dbCase.matterId === m.id ? dbCase : null;
      const chargesSource = record && Array.isArray(dbCharges) ? dbCharges : [];
      const mappedCounts = chargesSource.map((ch, idx) => ({
        id: ch.id,
        countNo: ch.countNumber ?? idx + 1,
        charge: ch.chargeTitle || 'Charge',
        statute: ch.statuteCode || 'Utah Code Ann.',
        degree: ch.severityClass || 'Pending Classification',
        penalty: ch.disposition || 'Pending disposition',
        status: ch.plea || 'Not Guilty',
      }));
      return {
        id: m.id,
        caseNumber: record?.caseDocketNumber || m.matterNumber,
        caseDocketNumber: record?.caseDocketNumber || '',
        defendant: record?.defendantName || m.clientName || 'Defendant',
        court: record?.courtJurisdiction || m.courtName || 'District Court - Criminal Division',
        judge: record?.presidingJudge || m.judge || 'Not assigned',
        prosecutor: record?.prosecutingAgency || 'Not recorded',
        bailAmount: Number(record?.bailAmount || 0),
        custodyStatus: record?.custodyStatus || 'Not recorded',
        arraignmentDate: record?.arraignmentDate ? String(record.arraignmentDate).split('T')[0] : '',
        preliminaryHearingDate: record?.preliminaryHearingDate ? String(record.preliminaryHearingDate).split('T')[0] : '',
        trialDate: record?.trialDate ? String(record.trialDate).split('T')[0] : '',
        status: record?.status || m.status || 'Active',
        notes: record?.notes || '',
        counts: mappedCounts,
        charges: mappedCounts,
        rule16Discovery: [],
        discovery: [],
      };
    });
  }, [criminalMatters, dbCase, dbCharges]);

  const activeCase = cases.find(c => c.id === selectedCaseId) || cases[0] || null;

  const openEditModal = () => {
    if (!activeCase) return;
    setCaseForm({
      defendantName: dbCase?.defendantName || '',
      courtJurisdiction: dbCase?.courtJurisdiction || '',
      caseDocketNumber: dbCase?.caseDocketNumber || '',
      presidingJudge: dbCase?.presidingJudge || '',
      prosecutingAgency: dbCase?.prosecutingAgency || '',
      bailAmount: dbCase?.bailAmount !== undefined && dbCase?.bailAmount !== null ? String(dbCase.bailAmount) : '',
      custodyStatus: dbCase?.custodyStatus || '',
      arraignmentDate: dbCase?.arraignmentDate ? String(dbCase.arraignmentDate).split('T')[0] : '',
      preliminaryHearingDate: dbCase?.preliminaryHearingDate ? String(dbCase.preliminaryHearingDate).split('T')[0] : '',
      trialDate: dbCase?.trialDate ? String(dbCase.trialDate).split('T')[0] : '',
      status: dbCase?.status || '',
      notes: dbCase?.notes || '',
    });
    setShowEditModal(true);
  };

  const handleSaveCase = async (e) => {
    e.preventDefault();
    if (!activeCase) return;
    setSavingCase(true);
    try {
      const saved = await specialtyService.saveCriminalCase(activeCase.id, {
        ...caseForm,
        bailAmount: caseForm.bailAmount !== '' ? Number(caseForm.bailAmount) : null,
        arraignmentDate: caseForm.arraignmentDate || null,
        preliminaryHearingDate: caseForm.preliminaryHearingDate || null,
        trialDate: caseForm.trialDate || null,
      });
      setDbCase(saved);
      setShowEditModal(false);
      addToast('Criminal defense case saved.', 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to save criminal case.', 'error');
    } finally {
      setSavingCase(false);
    }
  };

  const handleCreateCharge = async (e) => {
    e.preventDefault();
    if (!activeCase || !chargeForm.chargeTitle.trim()) return;
    setSavingCase(true);
    try {
      const payload = {
        ...chargeForm,
        countNumber: Number(chargeForm.countNumber) || 1,
      };
      if (editingChargeId) {
        const updated = await specialtyService.updateCriminalCharge(activeCase.id, editingChargeId, payload);
        setDbCharges((prev) => prev.map((c) => (c.id === editingChargeId ? updated : c)));
        addToast('Criminal charge updated.', 'success');
      } else {
        const created = await specialtyService.createCriminalCharge(activeCase.id, payload);
        setDbCharges((prev) => [...prev, created]);
        addToast('Criminal charge added to docket.', 'success');
      }
      setShowChargeModal(false);
      setEditingChargeId(null);
      setChargeForm({
        countNumber: dbCharges.length + 2,
        statuteCode: '',
        chargeTitle: '',
        severityClass: 'Third Degree Felony',
        plea: 'Not Guilty',
        disposition: '',
      });
    } catch (err) {
      addToast(err?.message || 'Failed to save criminal charge.', 'error');
    } finally {
      setSavingCase(false);
    }
  };

  const handleDeleteCharge = async (chargeId) => {
    if (!activeCase || savingCase) return;
    if (!window.confirm('Delete this charge count? It will remain in the audit log.')) return;
    setSavingCase(true);
    try {
      await specialtyService.deleteCriminalCharge(activeCase.id, chargeId);
      setDbCharges((prev) => prev.filter((c) => c.id !== chargeId));
      addToast('Criminal charge deleted.', 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to delete criminal charge.', 'error');
    } finally {
      setSavingCase(false);
    }
  };

  if (!activeCase) {
    return (
      <div className="space-y-6 max-w-7xl mx-auto pb-12">
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-8 shadow-sm text-center">
          <Shield className="w-12 h-12 text-[#B42318] mx-auto mb-3 opacity-60" />
          <h2 className="text-xl font-serif font-bold text-[#06244B]">Criminal Defense Docket</h2>
          <p className="text-sm text-[#667085] max-w-xl mx-auto mt-2">
            No active criminal defense matters found in database. To begin, create or open a matter assigned to the Criminal Defense practice area.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* Header */}
      <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-sm">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-12 h-12 shrink-0 rounded-xl bg-[#06244B] flex items-center justify-center text-white shadow-md">
              <Shield className="w-6 h-6 text-[#A4432B]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded bg-[#FEF3F2] text-[#B42318] border border-[#FECDCA] whitespace-nowrap">
                  SECTION 22: CRIMINAL DEFENSE
                </span>
                <span className="text-xs font-mono text-[#667085] whitespace-nowrap">{activeCase.caseNumber}</span>
              </div>
              <h1 className="text-2xl font-serif font-bold text-[#06244B] leading-tight">State of Utah v. {activeCase.defendant}</h1>
              <p className="text-xs text-[#475467] mt-0.5">{activeCase.court} • {activeCase.judge} • Pros: {activeCase.prosecutor}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              value={selectedCaseId}
              onChange={(e) => setSelectedCaseId(e.target.value)}
              className="max-w-full sm:max-w-[260px] px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg bg-[#F9FAFB] text-[#1D2939] focus:outline-none focus:ring-2 focus:ring-[#06244B]"
            >
              {cases.map((c) => (
                <option key={c.id} value={c.id}>{c.caseNumber} - {c.defendant}</option>
              ))}
            </select>
            <button
              onClick={openEditModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#06244B] text-white rounded-lg text-xs font-semibold hover:bg-[#083366] transition-colors whitespace-nowrap shrink-0"
            >
              <Edit3 className="w-4 h-4 text-[#A4432B]" />
              Edit Case Details
            </button>
            <button
              onClick={() => navigate(`/matters/${activeCase.id}`)}
              className="inline-flex items-center gap-2 px-3 py-2 border border-[#D0D5DD] rounded-lg text-xs font-semibold text-[#344054] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4 text-[#A4432B]" />
              Open Matter Documents
            </button>
          </div>
        </div>

        {/* Pretrial Custody & Conditions Banner */}
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 pt-4 border-t border-[#F2F4F7]">
          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Custody &amp; Bail</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5">{activeCase.custodyStatus}</p>
            <p className="text-[11px] text-emerald-700 font-medium mt-1">
              Bail Amount: ${activeCase.bailAmount.toLocaleString()}
            </p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Arraignment &amp; Prelim</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5">
              {activeCase.arraignmentDate ? `Arraignment: ${activeCase.arraignmentDate}` : 'Arraignment not set'}
            </p>
            <p className="text-[11px] text-[#A4432B] font-medium mt-1">
              {activeCase.preliminaryHearingDate ? `Prelim: ${activeCase.preliminaryHearingDate}` : 'Prelim hearing not set'}
            </p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Active Charges / Counts</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5">{(activeCase.counts || activeCase.charges || []).length} Charged Counts</p>
            <p className="text-[11px] text-rose-700 font-medium mt-1">Lead: {(activeCase.counts || activeCase.charges || [])[0]?.degree || 'None'}</p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Trial Date &amp; Status</p>
            <p className="text-xs font-bold text-amber-700 mt-0.5">
              {activeCase.trialDate ? `Trial: ${activeCase.trialDate}` : 'Trial date not set'}
            </p>
            <p className="text-[11px] text-[#667085] font-medium mt-1">Status: {activeCase.status}</p>
          </div>
        </div>
        {loadingCase && (
          <p className="text-xs text-[#667085] mt-3">Loading saved criminal case data...</p>
        )}
      </div>

      {/* Tabs */}
      <div className="flex items-center border-b border-[#E4E7EC] gap-x-6 gap-y-2 text-sm font-semibold text-[#667085] overflow-x-auto whitespace-nowrap scrollbar-thin">
        <button
          onClick={() => setActiveTab('charges')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'charges' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Charges &amp; Penalties Matrix ({(activeCase.counts || activeCase.charges || []).length})
        </button>
        <button
          onClick={() => setActiveTab('discovery')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'discovery' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Utah Rule 16 Discovery &amp; Evidence ({(activeCase.rule16Discovery || activeCase.discovery || []).length})
        </button>
        <button
          onClick={() => setActiveTab('plea')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'plea' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Plea Offer & Mitigation Strategy
        </button>
        <button
          onClick={() => setActiveTab('expungement')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'expungement' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Expungement / Clean Slate Calculator
        </button>
      </div>

      {/* Tab 1: Charges & Penalties Matrix */}
      {activeTab === 'charges' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#06244B]">State Information / Indictment Counts</h2>
              <p className="text-xs text-[#667085]">Statutory classification under Title 76 of the Utah Code Annotated.</p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                onClick={() => {
                  setEditingChargeId(null);
                  setChargeForm({ countNumber: activeCase.counts.length + 1, statuteCode: '', chargeTitle: '', severityClass: 'Third Degree Felony', plea: 'Not Guilty', disposition: '' });
                  setShowChargeModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#06244B] text-white rounded-lg text-xs font-semibold hover:bg-[#083366] transition-colors"
              >
                <Plus className="w-4 h-4 text-[#A4432B]" />
                Add Charge Count
              </button>
              <button
                onClick={() => navigate(`/matters/${activeCase.id}`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D0D5DD] rounded-lg text-xs font-semibold text-[#344054] hover:bg-slate-50 transition-colors"
              >
                Open Matter Record
              </button>
            </div>
          </div>

          <div className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden shadow-sm overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs text-[#344054]">
              <thead className="bg-[#F8F9FC] text-[#475467] font-semibold border-b border-[#EAECF0] uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Count #</th>
                  <th className="py-3 px-4">Statutory Charge & Citation</th>
                  <th className="py-3 px-4">Classification & Degree</th>
                  <th className="py-3 px-4">Statutory Maximum / Mandatory Minimum</th>
                  <th className="py-3 px-4">Plea Negotiation Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F4F7]">
                {activeCase.counts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#98A2B3]">
                      No criminal charges logged for this matter yet.
                    </td>
                  </tr>
                ) : (
                  activeCase.counts.map((c) => (
                    <tr key={c.id || c.countNo} className="hover:bg-slate-50">
                      <td className="py-3.5 px-4 font-mono font-bold text-[#101828]">Count {c.countNo}</td>
                      <td className="py-3.5 px-4">
                        <p className="font-bold text-[#101828]">{c.charge}</p>
                        <p className="font-mono text-[11px] text-[#667085]">{c.statute}</p>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          String(c.degree || '').includes('Felony') ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}>
                          {c.degree}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-[#475467]">{c.penalty}</td>
                      <td className="py-3.5 px-4">
                        <span className="text-[11px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200 font-medium">
                          {c.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingChargeId(c.id);
                            setChargeForm({
                              countNumber: c.countNo || 1,
                              statuteCode: c.statute === 'Utah Code Ann.' ? '' : c.statute,
                              chargeTitle: c.charge || '',
                              severityClass: c.degree || 'Third Degree Felony',
                              plea: c.status || 'Not Guilty',
                              disposition: c.penalty === 'Pending disposition' ? '' : c.penalty,
                            });
                            setShowChargeModal(true);
                          }}
                          className="text-xs font-semibold text-[#06244B] hover:underline"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCharge(c.id)}
                          className="text-xs font-semibold text-rose-700 hover:underline"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 2: Discovery */}
      {activeTab === 'discovery' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#06244B]">Utah Rule 16 Mandatory Criminal Discovery Log</h2>
              <p className="text-xs text-[#667085]">Tracking Axon bodycam videos, police narratives, crime lab tests, and Brady exculpatory material.</p>
            </div>
            <button
              onClick={() => navigate(`/matters/${activeCase.id}`)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#06244B] text-white rounded-lg text-xs font-semibold hover:bg-[#083366] transition-colors shrink-0"
            >
              <Download className="w-4 h-4 text-[#A4432B]" />
              Draft Motion in Matter
            </button>
          </div>

          <div className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden shadow-sm overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs text-[#344054]">
              <thead className="bg-[#F8F9FC] text-[#475467] font-semibold border-b border-[#EAECF0] uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Evidence Item</th>
                  <th className="py-3 px-4">Evidence Category</th>
                  <th className="py-3 px-4">Production Date</th>
                  <th className="py-3 px-4">Chain of Custody / Status</th>
                  <th className="py-3 px-4 text-right">Defense Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F4F7]">
                {activeCase.rule16Discovery.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#98A2B3]">
                      No Rule 16 discovery items logged yet. Manage exhibits and productions in Matter Documents.
                    </td>
                  </tr>
                ) : (
                  activeCase.rule16Discovery.map((item, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="py-3.5 px-4 font-bold text-[#101828] flex items-center gap-2">
                        {String(item.type || '').includes('Video') ? <Video className="w-4 h-4 text-[#A4432B]" /> : <FileText className="w-4 h-4 text-blue-600" />}
                        <span>{item.item}</span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-[#475467]">{item.type}</td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-[#667085]">{item.dateReceived}</td>
                      <td className="py-3.5 px-4">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          String(item.status || '').includes('Received') ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}>
                          {item.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          onClick={() => navigate(`/matters/${activeCase.id}`)}
                          className="text-[11px] text-[#06244B] hover:text-[#A4432B] font-semibold underline cursor-pointer"
                        >
                          Open Matter Vault
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Plea Offer */}
      {activeTab === 'plea' && (
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-sm space-y-6">
          <RecordPanel path={`/criminal/matter/${activeCase.id}/plea-offers`} {...PLEA_OFFERS} describe={(row) => row.offerTerms} />

          <div className="p-4 bg-[#F8F9FC] border border-[#EAECF0] rounded-xl space-y-2">
            <span className="text-xs font-semibold uppercase text-[#667085]">Saved Case Notes &amp; Strategy:</span>
            <p className="text-sm text-[#101828] leading-relaxed whitespace-pre-wrap">
              {activeCase.notes || 'No criminal defense strategy or plea notes recorded yet.'}
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#EAECF0]">
            <button
              onClick={() => navigate(`/matters/${activeCase.id}`)}
              className="px-3 py-2 border border-[#D0D5DD] rounded-lg text-xs font-semibold text-[#344054] hover:bg-slate-50"
            >
              Open Matter Documents
            </button>
            <button
              onClick={openEditModal}
              className="px-4 py-2 bg-[#06244B] text-white rounded-lg text-xs font-semibold hover:bg-[#083366]"
            >
              Update Case Notes
            </button>
          </div>
        </div>
      )}

      {/* Tab 4: Expungement */}
      {activeTab === 'expungement' && (
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-sm space-y-4">
          <h2 className="text-lg font-bold text-[#06244B]">Utah Clean Slate Act &amp; Expungement Reference</h2>
          <div className="p-4 bg-purple-50 border border-purple-200 rounded-xl space-y-2">
            <div className="flex items-center gap-2 text-purple-900 font-bold text-sm">
              <FileCheck className="w-5 h-5 text-purple-700" />
              <span>Statutory Eligibility Reference (Utah Code § 77-40a)</span>
            </div>
            <p className="text-xs text-purple-800 leading-relaxed">
              Eligibility depends on final case disposition of each count above ({activeCase.counts.length} recorded count(s)). Verify BCI certificate of eligibility once dispositions are finalized.
            </p>
          </div>
        </div>
      )}

      {showEditModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <h3 className="text-lg font-bold text-[#06244B]">Edit Criminal Defense Case</h3>
              <button onClick={() => setShowEditModal(false)} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSaveCase} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#344054]">Defendant Name *</label>
                  <input type="text" required value={caseForm.defendantName} onChange={(e) => setCaseForm({ ...caseForm, defendantName: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Court Docket Number</label>
                  <input type="text" value={caseForm.caseDocketNumber} onChange={(e) => setCaseForm({ ...caseForm, caseDocketNumber: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Court Jurisdiction</label>
                  <input type="text" value={caseForm.courtJurisdiction} onChange={(e) => setCaseForm({ ...caseForm, courtJurisdiction: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Presiding Judge</label>
                  <input type="text" value={caseForm.presidingJudge} onChange={(e) => setCaseForm({ ...caseForm, presidingJudge: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Prosecuting Agency</label>
                  <input type="text" value={caseForm.prosecutingAgency} onChange={(e) => setCaseForm({ ...caseForm, prosecutingAgency: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Custody Status *</label>
                  <input type="text" required value={caseForm.custodyStatus} onChange={(e) => setCaseForm({ ...caseForm, custodyStatus: e.target.value })} placeholder="e.g. Released on Bail, Pre-Trial Release, In Custody" className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Bail Amount ($)</label>
                  <input type="number" step="0.01" value={caseForm.bailAmount} onChange={(e) => setCaseForm({ ...caseForm, bailAmount: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Status *</label>
                  <input type="text" required value={caseForm.status} onChange={(e) => setCaseForm({ ...caseForm, status: e.target.value })} placeholder="e.g. Pre-Trial, Arraignment, Discovery" className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Arraignment Date</label>
                  <input type="date" value={caseForm.arraignmentDate} onChange={(e) => setCaseForm({ ...caseForm, arraignmentDate: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Prelim Hearing Date</label>
                  <input type="date" value={caseForm.preliminaryHearingDate} onChange={(e) => setCaseForm({ ...caseForm, preliminaryHearingDate: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Trial Date</label>
                  <input type="date" value={caseForm.trialDate} onChange={(e) => setCaseForm({ ...caseForm, trialDate: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
              </div>
              <div>
                <label className="font-semibold text-[#344054]">Notes &amp; Plea Strategy</label>
                <textarea rows={3} value={caseForm.notes} onChange={(e) => setCaseForm({ ...caseForm, notes: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowEditModal(false)} className="px-3 py-2 border rounded-lg font-semibold">Cancel</button>
                <button type="submit" disabled={savingCase} className="px-4 py-2 bg-[#06244B] text-white rounded-lg font-semibold disabled:opacity-60">
                  {savingCase ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showChargeModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <h3 className="text-lg font-bold text-[#06244B]">Add Criminal Charge Count</h3>
              <button onClick={() => setShowChargeModal(false)} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreateCharge} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#344054]">Count # *</label>
                  <input type="number" min={1} required value={chargeForm.countNumber} onChange={(e) => setChargeForm({ ...chargeForm, countNumber: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Statute Code *</label>
                  <input type="text" required value={chargeForm.statuteCode} onChange={(e) => setChargeForm({ ...chargeForm, statuteCode: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" placeholder="Utah Code § 76-..." />
                </div>
              </div>
              <div>
                <label className="font-semibold text-[#344054]">Charge Title *</label>
                <input type="text" required value={chargeForm.chargeTitle} onChange={(e) => setChargeForm({ ...chargeForm, chargeTitle: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#344054]">Severity Class *</label>
                  <input type="text" required value={chargeForm.severityClass} onChange={(e) => setChargeForm({ ...chargeForm, severityClass: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Plea</label>
                  <input type="text" value={chargeForm.plea} onChange={(e) => setChargeForm({ ...chargeForm, plea: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
              </div>
              <div>
                <label className="font-semibold text-[#344054]">Disposition / Range</label>
                <input type="text" value={chargeForm.disposition} onChange={(e) => setChargeForm({ ...chargeForm, disposition: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowChargeModal(false)} className="px-3 py-2 border rounded-lg font-semibold">Cancel</button>
                <button type="submit" disabled={savingCase} className="px-4 py-2 bg-[#06244B] text-white rounded-lg font-semibold disabled:opacity-60">
                  {savingCase ? 'Saving...' : 'Add Charge'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

