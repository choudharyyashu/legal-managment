import React, { useState, useEffect, useCallback } from 'react';
import {
  Home,
  AlertTriangle,
  Scale,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Plus,
  DollarSign,
  FileText,
  Key,
  ShieldCheck,
  Building,
  Edit,
  Save
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../../../components/ui/Toast';
import { OpenMatterNotice } from '../../../../components/shared/OpenMatterNotice';
import { useCaseChoice } from '../../../../hooks/useCaseChoice';
import { useMatters } from '../../../../context/MatterContext';
import { specialtyService } from '../../../../services/specialtyService';

const formatDateInput = (val) => (val ? String(val).split('T')[0] : '');

export function EvictionsWorkspace() {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const { matters } = useMatters();
  const [dbCase, setDbCase] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [showEditModal, setShowEditModal] = useState(false);
  const [caseForm, setCaseForm] = useState({
    propertyAddress: '',
    unitNumber: '',
    tenantName: '',
    landlordName: '',
    leaseStartDate: '',
    monthlyRent: '',
    outstandingBalance: '',
    noticeType: '',
    noticeServedDate: '',
    summonsIssuedDate: '',
    occupancyHearingDate: '',
    writOfRestitutionDate: '',
    status: '',
    notes: '',
  });
  const [closureForm, setClosureForm] = useState({
    judgmentAmount: '',
    totalCollected: '',
    possessionOutcome: 'Possession Restored to Landlord',
    closureReviewNotes: '',
  });

  const evictionMatters = React.useMemo(
    () => (matters || []).filter((m) => m.practiceAreaName?.toLowerCase().includes('eviction') || m.practiceAreaName?.toLowerCase().includes('detainer')),
    [matters]
  );
  const [selectedCaseId, setSelectedCaseId] = useCaseChoice(evictionMatters);
  const [activeTab, setActiveTab] = useState('notices');
  const [balanceInput, setBalanceInput] = useState('');

  const effectiveMatterId = selectedCaseId || evictionMatters[0]?.id || '';

  const loadEvictionsData = useCallback(async (targetId) => {
    if (!targetId) {
      setDbCase(null);
      return;
    }
    setLoading(true);
    setLoadError('');
    try {
      const data = await specialtyService.getEvictionsCase(targetId);
      setDbCase(data || null);
    } catch (err) {
      setLoadError(err?.response?.data?.message || err?.message || 'Failed to load eviction case record.');
      setDbCase(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (effectiveMatterId) {
      loadEvictionsData(effectiveMatterId);
    }
  }, [effectiveMatterId, loadEvictionsData]);

  const cases = React.useMemo(() => {
    return evictionMatters.map((m) => {
      const record = dbCase && dbCase.matterId === m.id ? dbCase : null;
      const monthlyRent = Number(record?.monthlyRent || 0);
      const outstandingBalance = Number(record?.outstandingBalance || 0);
      return {
        id: m.id,
        caseNumber: m.matterNumber,
        propertyAddress: record?.propertyAddress || m.title,
        unitNumber: record?.unitNumber || '',
        tenantNames: record?.tenantName || 'Not recorded',
        landlordName: record?.landlordName || m.clientName || 'Landlord',
        leaseStartDate: formatDateInput(record?.leaseStartDate) || 'Not recorded',
        monthlyRent,
        outstandingBalance,
        noticeType: record?.noticeType || 'Pending Notice',
        noticeServedDate: formatDateInput(record?.noticeServedDate) || 'Not served',
        summonsIssuedDate: formatDateInput(record?.summonsIssuedDate) || 'Not issued',
        occupancyHearingDate: formatDateInput(record?.occupancyHearingDate) || formatDateInput(m.nextCourtDate) || 'Not scheduled',
        writOfRestitutionDate: formatDateInput(record?.writOfRestitutionDate) || 'Not issued',
        status: record?.status || 'Notice Period',
        notes: record?.notes || '',
      };
    });
  }, [evictionMatters, dbCase]);

  const activeCase = cases.find((c) => c.id === effectiveMatterId) || cases[0] || null;
  const [unlawfulDays, setUnlawfulDays] = useState(0);
  useEffect(() => {
    setUnlawfulDays(0);
    setBalanceInput(activeCase ? String(activeCase.outstandingBalance) : '0');
  }, [activeCase?.id, activeCase?.outstandingBalance]);

  const dailyRate = activeCase ? activeCase.monthlyRent / 30 : 0;
  const computedTrebledDamages = Math.round(unlawfulDays * dailyRate * 3 * 100) / 100;
  const totalClaimProjected = computedTrebledDamages + (activeCase?.outstandingBalance || 0);

  const openEditModal = () => {
    if (!activeCase) return;
    setCaseForm({
      propertyAddress: dbCase?.propertyAddress || '',
      unitNumber: dbCase?.unitNumber || '',
      tenantName: dbCase?.tenantName || '',
      landlordName: dbCase?.landlordName || '',
      leaseStartDate: formatDateInput(dbCase?.leaseStartDate),
      monthlyRent: dbCase?.monthlyRent !== undefined && dbCase?.monthlyRent !== null ? String(dbCase.monthlyRent) : '',
      outstandingBalance: dbCase?.outstandingBalance !== undefined && dbCase?.outstandingBalance !== null ? String(dbCase.outstandingBalance) : '',
      noticeType: dbCase?.noticeType || '',
      noticeServedDate: formatDateInput(dbCase?.noticeServedDate),
      summonsIssuedDate: formatDateInput(dbCase?.summonsIssuedDate),
      occupancyHearingDate: formatDateInput(dbCase?.occupancyHearingDate),
      writOfRestitutionDate: formatDateInput(dbCase?.writOfRestitutionDate),
      status: dbCase?.status || '',
      notes: dbCase?.notes || '',
    });
    setShowEditModal(true);
  };

  const handleSaveEvictionCase = async (e) => {
    e.preventDefault();
    if (!activeCase?.id || saving) return;
    setSaving(true);
    try {
      await specialtyService.saveEvictionsCase(activeCase.id, {
        ...caseForm,
        monthlyRent: caseForm.monthlyRent !== '' ? Number(caseForm.monthlyRent) : undefined,
        outstandingBalance: caseForm.outstandingBalance !== '' ? Number(caseForm.outstandingBalance) : undefined,
        leaseStartDate: caseForm.leaseStartDate || null,
        noticeServedDate: caseForm.noticeServedDate || null,
        summonsIssuedDate: caseForm.summonsIssuedDate || null,
        occupancyHearingDate: caseForm.occupancyHearingDate || null,
        writOfRestitutionDate: caseForm.writOfRestitutionDate || null,
      });
      await loadEvictionsData(activeCase.id);
      setShowEditModal(false);
      addToast('Eviction case & notice record saved to database.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to save eviction case.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReviewClosure = async (e) => {
    e.preventDefault();
    if (!activeCase?.id || saving) return;
    if (closureForm.judgmentAmount === '' || closureForm.totalCollected === '') {
      addToast('Judgment amount and total collected are required for closure review.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await specialtyService.reviewEvictionClosure(activeCase.id, {
        judgmentAmount: Number(closureForm.judgmentAmount),
        totalCollected: Number(closureForm.totalCollected),
        possessionOutcome: closureForm.possessionOutcome.trim() || undefined,
        closureReviewNotes: closureForm.closureReviewNotes.trim() || undefined,
      });
      addToast(
        `Closure figures verified (Outstanding: $${Number(res?.outstandingBalance || 0).toFixed(2)}). Eviction closing letter queued.`,
        'success'
      );
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to submit closure review.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBalanceLedger = async () => {
    if (!activeCase?.id || saving) return;
    if (!dbCase) {
      addToast('Save the eviction property, tenant, landlord, and monthly rent first using Edit Eviction Case before updating the ledger balance.', 'error');
      openEditModal();
      return;
    }
    const bal = parseFloat(balanceInput);
    if (!Number.isFinite(bal) || bal < 0) {
      addToast('Enter a valid non-negative outstanding balance.', 'error');
      return;
    }
    setSaving(true);
    try {
      await specialtyService.saveEvictionsCase(activeCase.id, {
        outstandingBalance: bal,
      });
      await loadEvictionsData(activeCase.id);
      addToast('Outstanding balance persisted to database.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to update balance.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!activeCase) {
    return (
      <div className="space-y-6 max-w-7xl mx-auto pb-12">
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-8 shadow-sm text-center">
          <Home className="w-12 h-12 text-[#B93815] mx-auto mb-3 opacity-60" />
          <h2 className="text-xl font-serif font-bold text-[#06244B]">Evictions &amp; Unlawful Detainer Docket</h2>
          <p className="text-sm text-[#667085] max-w-xl mx-auto mt-2">
            No active eviction or unlawful detainer matters found in database. To begin, create or open a matter assigned to the Evictions practice area.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      <OpenMatterNotice cases={cases} shownId={activeCase.id} area="a landlord-tenant" />
      <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-sm">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-12 h-12 shrink-0 rounded-xl bg-[#06244B] flex items-center justify-center text-white shadow-md">
              <Home className="w-6 h-6 text-[#A4432B]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded bg-[#FEF6EE] text-[#B93815] border border-[#F9DBAF] whitespace-nowrap">
                  SECTION 24: EVICTIONS &amp; UNLAWFUL DETAINER
                </span>
                <span className="text-xs font-mono text-[#667085] whitespace-nowrap">{activeCase.caseNumber}</span>
              </div>
              <h1 className="text-2xl font-serif font-bold text-[#06244B] leading-tight">
                {activeCase.propertyAddress}{activeCase.unitNumber ? ` (${activeCase.unitNumber})` : ''}
              </h1>
              <p className="text-xs text-[#475467] mt-0.5">Landlord: {activeCase.landlordName} • Tenant: {activeCase.tenantNames}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              value={effectiveMatterId}
              onChange={(e) => setSelectedCaseId(e.target.value)}
              className="max-w-full sm:max-w-[260px] px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg bg-[#F9FAFB] text-[#1D2939] focus:outline-none focus:ring-2 focus:ring-[#06244B]"
            >
              {cases.map((c) => (
                <option key={c.id} value={c.id}>{c.caseNumber} - {c.propertyAddress}</option>
              ))}
            </select>
            <button
              onClick={openEditModal}
              className="inline-flex items-center gap-2 px-3 py-2 bg-[#06244B] text-white rounded-lg text-xs font-semibold hover:bg-[#083366] transition-colors whitespace-nowrap shrink-0"
            >
              <Edit className="w-3.5 h-3.5" />
              Edit Eviction Record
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

        {loading && <p className="mt-3 text-xs text-[#667085] italic">Loading eviction record from database...</p>}
        {loadError && <div className="mt-3 p-2.5 rounded border border-red-200 bg-red-50 text-xs text-red-800">{loadError}</div>}

        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 pt-4 border-t border-[#F2F4F7]">
          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Monthly Rent &amp; Lease</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5">${activeCase.monthlyRent.toLocaleString(undefined, { minimumFractionDigits: 2 })} / mo</p>
            <p className="text-[11px] text-[#475467] font-medium mt-1">Lease Start: {activeCase.leaseStartDate}</p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Outstanding Rent Balance</p>
            <p className="text-xs font-bold text-rose-700 mt-0.5">${activeCase.outstandingBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
            <p className="text-[11px] text-[#667085] font-medium mt-1">Daily Rent Basis: ${dailyRate.toFixed(2)}/day</p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Statutory Notice</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5 truncate">{activeCase.noticeType}</p>
            <p className="text-[11px] text-[#A4432B] font-medium mt-1">Served: {activeCase.noticeServedDate}</p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Proceeding &amp; Writ Status</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5 truncate">{activeCase.status}</p>
            <p className="text-[11px] text-[#667085] font-medium mt-1">Writ: {activeCase.writOfRestitutionDate}</p>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center border-b border-[#E4E7EC] gap-x-6 gap-y-2 text-sm font-semibold text-[#667085] overflow-x-auto whitespace-nowrap scrollbar-thin">
        <button
          onClick={() => setActiveTab('notices')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'notices' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Statutory Notice &amp; Court Dates
        </button>
        <button
          onClick={() => setActiveTab('treble')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'treble' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Balance Ledger &amp; Treble Estimator
        </button>
      </div>

      {activeTab === 'notices' && (
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-sm space-y-4">
          <h2 className="text-lg font-bold text-[#06244B]">Notice, Summons, Occupancy &amp; Writ Timeline</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-4 border border-[#EAECF0] rounded-xl bg-[#F8F9FC]">
              <span className="text-xs text-[#667085] uppercase font-semibold">Notice Served</span>
              <p className="text-sm font-bold text-[#101828] mt-1">{activeCase.noticeServedDate}</p>
            </div>
            <div className="p-4 border border-[#EAECF0] rounded-xl bg-[#F8F9FC]">
              <span className="text-xs text-[#667085] uppercase font-semibold">Summons Issued</span>
              <p className="text-sm font-bold text-[#101828] mt-1">{activeCase.summonsIssuedDate}</p>
            </div>
            <div className="p-4 border border-[#EAECF0] rounded-xl bg-[#F8F9FC]">
              <span className="text-xs text-[#667085] uppercase font-semibold">Occupancy Hearing</span>
              <p className="text-sm font-bold text-[#101828] mt-1">{activeCase.occupancyHearingDate}</p>
            </div>
            <div className="p-4 border border-[#EAECF0] rounded-xl bg-[#F8F9FC]">
              <span className="text-xs text-[#667085] uppercase font-semibold">Writ of Restitution</span>
              <p className="text-sm font-bold text-[#06244B] mt-1">{activeCase.writOfRestitutionDate}</p>
            </div>
          </div>
          {activeCase.notes && (
            <div className="p-4 border border-[#EAECF0] rounded-xl bg-slate-50 text-xs text-[#344054]">
              <strong>Case Notes:</strong> {activeCase.notes}
            </div>
          )}
        </div>
      )}

      {activeTab === 'treble' && (
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#06244B]">Rent Balance Ledger &amp; Treble Damages Reference (§ 78B-6-811)</h2>
              <p className="text-xs text-[#667085]">Update persisted outstanding arrears directly in database or model unlawful detainer days.</p>
            </div>
            <button
              type="button"
              onClick={handleSaveBalanceLedger}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#06244B] text-white rounded-lg text-xs font-semibold hover:bg-[#083366] disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Outstanding Balance'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 p-4 bg-[#F8F9FC] border border-[#EAECF0] rounded-xl">
            <div>
              <label className="text-xs font-semibold text-[#344054]">Persisted Outstanding Balance ($)</label>
              <input
                type="number"
                step="0.01"
                value={balanceInput}
                onChange={(e) => setBalanceInput(e.target.value)}
                className="w-full mt-1 p-2.5 border border-[#D0D5DD] rounded-lg text-sm font-mono font-bold text-[#101828]"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-[#344054]">Unlawful Detainer Days (Model Only)</label>
              <input
                type="number"
                min="0"
                value={unlawfulDays}
                onChange={(e) => setUnlawfulDays(parseInt(e.target.value, 10) || 0)}
                className="w-full mt-1 p-2.5 border border-[#D0D5DD] rounded-lg text-sm font-mono font-bold text-[#101828]"
              />
              <span className="text-[11px] text-[#667085] mt-1 block">Daily Rate (${activeCase.monthlyRent}/30): ${dailyRate.toFixed(2)}</span>
            </div>
            <div>
              <label className="text-xs font-semibold text-[#344054]">Projected Total (Balance + 3x Days)</label>
              <div className="w-full mt-1 p-2.5 border border-emerald-300 rounded-lg text-sm font-mono font-bold text-emerald-800 bg-emerald-50">
                ${totalClaimProjected.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </div>
              <span className="text-[11px] text-[#667085] mt-1 block">Includes ${computedTrebledDamages.toFixed(2)} modeled 3x damages</span>
            </div>
          </div>

          <form onSubmit={handleReviewClosure} className="p-5 bg-[#F8F9FC] border border-[#EAECF0] rounded-xl space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#06244B]">Judgment Satisfaction &amp; Eviction Closure Review (CAT-300)</h3>
              <p className="text-xs text-[#667085]">Enter verified judgment and collection figures to validate balance satisfaction and trigger CAT-300 closing letter generation.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <label className="font-semibold text-[#344054]">Judgment Amount ($) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={closureForm.judgmentAmount}
                  onChange={(e) => setClosureForm({ ...closureForm, judgmentAmount: e.target.value })}
                  className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="font-semibold text-[#344054]">Total Collected ($) *</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={closureForm.totalCollected}
                  onChange={(e) => setClosureForm({ ...closureForm, totalCollected: e.target.value })}
                  className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="font-semibold text-[#344054]">Possession Outcome</label>
                <input
                  type="text"
                  value={closureForm.possessionOutcome}
                  onChange={(e) => setClosureForm({ ...closureForm, possessionOutcome: e.target.value })}
                  className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg bg-white"
                />
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 items-end">
              <div className="flex-1 w-full text-xs">
                <label className="font-semibold text-[#344054]">Closure Review Notes</label>
                <input
                  type="text"
                  value={closureForm.closureReviewNotes}
                  onChange={(e) => setClosureForm({ ...closureForm, closureReviewNotes: e.target.value })}
                  placeholder="Optional satisfaction / restitution note"
                  className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg bg-white"
                />
              </div>
              <button
                type="submit"
                disabled={saving || !dbCase}
                className="px-4 py-2 bg-[#06244B] text-white rounded-lg text-xs font-semibold hover:bg-[#083366] disabled:opacity-50 whitespace-nowrap"
              >
                {saving ? 'Submitting...' : 'Submit Closure Review'}
              </button>
            </div>
            {!dbCase && (
              <p className="text-[11px] text-amber-700">Save the core Eviction Case record above before submitting a closure review.</p>
            )}
          </form>
        </div>
      )}

      {showEditModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-[#06244B]">Edit Eviction &amp; Statutory Notice Record</h3>
            <form onSubmit={handleSaveEvictionCase} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#344054]">Property Address *</label>
                  <input type="text" required value={caseForm.propertyAddress} onChange={(e) => setCaseForm({ ...caseForm, propertyAddress: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Unit #</label>
                  <input type="text" value={caseForm.unitNumber} onChange={(e) => setCaseForm({ ...caseForm, unitNumber: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Tenant Name *</label>
                  <input type="text" required value={caseForm.tenantName} onChange={(e) => setCaseForm({ ...caseForm, tenantName: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Landlord Name *</label>
                  <input type="text" required value={caseForm.landlordName} onChange={(e) => setCaseForm({ ...caseForm, landlordName: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Monthly Rent ($) *</label>
                  <input type="number" step="0.01" min="0" required value={caseForm.monthlyRent} onChange={(e) => setCaseForm({ ...caseForm, monthlyRent: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Outstanding Balance ($)</label>
                  <input type="number" step="0.01" value={caseForm.outstandingBalance} onChange={(e) => setCaseForm({ ...caseForm, outstandingBalance: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Notice Type</label>
                  <select value={caseForm.noticeType} onChange={(e) => setCaseForm({ ...caseForm, noticeType: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg">
                    <option value="">Select notice type...</option>
                    <option value="3-Day Pay or Quit">3-Day Pay or Quit</option>
                    <option value="3-Day Comply or Quit">3-Day Comply or Quit</option>
                    <option value="15-Day No-Cause Notice">15-Day No-Cause Notice</option>
                    <option value="3-Day Nuisance Notice">3-Day Nuisance Notice</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Status</label>
                  <select value={caseForm.status} onChange={(e) => setCaseForm({ ...caseForm, status: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg">
                    <option value="">Select status...</option>
                    <option value="Notice Period">Notice Period</option>
                    <option value="Complaint Filed">Complaint Filed</option>
                    <option value="Occupancy Hearing">Occupancy Hearing</option>
                    <option value="Writ Issued">Writ Issued</option>
                    <option value="Closed / Satisfied">Closed / Satisfied</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Lease Start Date</label>
                  <input type="date" value={caseForm.leaseStartDate} onChange={(e) => setCaseForm({ ...caseForm, leaseStartDate: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Notice Served Date</label>
                  <input type="date" value={caseForm.noticeServedDate} onChange={(e) => setCaseForm({ ...caseForm, noticeServedDate: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Summons Issued Date</label>
                  <input type="date" value={caseForm.summonsIssuedDate} onChange={(e) => setCaseForm({ ...caseForm, summonsIssuedDate: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Occupancy Hearing Date</label>
                  <input type="date" value={caseForm.occupancyHearingDate} onChange={(e) => setCaseForm({ ...caseForm, occupancyHearingDate: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Writ of Restitution Date</label>
                  <input type="date" value={caseForm.writOfRestitutionDate} onChange={(e) => setCaseForm({ ...caseForm, writOfRestitutionDate: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
              </div>
              <div>
                <label className="font-semibold text-[#344054]">Storage / Closure Notes</label>
                <textarea rows={2} value={caseForm.notes} onChange={(e) => setCaseForm({ ...caseForm, notes: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#EAECF0]">
                <button type="button" onClick={() => setShowEditModal(false)} className="px-3 py-1.5 border border-[#D0D5DD] rounded-lg font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-1.5 bg-[#06244B] text-white rounded-lg font-semibold disabled:opacity-50">{saving ? 'Saving...' : 'Save Eviction Record'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

