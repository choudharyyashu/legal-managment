import React, { useState, useEffect, useCallback } from 'react';
import {
  FileText,
  Landmark,
  Shield,
  Clock,
  AlertTriangle,
  Plus,
  DollarSign,
  Users,
  CheckCircle2,
  Calendar,
  Building,
  ArrowRight,
  Filter,
  Download,
  Search,
  Scale,
  Edit
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../../../components/ui/Toast';
import { useMatters } from '../../../../context/MatterContext';
import { useCaseChoice } from '../../../../hooks/useCaseChoice';
import { probateService } from '../../../../services/probateService';
import { RecordPanel, formatMoney } from '../../../../components/shared/RecordPanel';
import { OpenMatterNotice } from '../../../../components/shared/OpenMatterNotice';
import { TotalTiles } from '../../../../components/shared/TotalTiles';
import { CasePath } from '../../../../components/shared/CasePath';
import { CREDITOR_CLAIMS, ESTATE_ACCOUNT } from '../../../../data/practiceRecords';

const formatDateInput = (val) => (val ? String(val).split('T')[0] : '');

export function ProbateWorkspace() {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const { matters } = useMatters();
  const [probateRecord, setProbateRecord] = useState(null);
  const [backendAssets, setBackendAssets] = useState([]);
  const [backendBeneficiaries, setBackendBeneficiaries] = useState([]);
  const [loadingCase, setLoadingCase] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('path'); // path, inventory, claims, beneficiaries, accounting
  const [showAddAssetModal, setShowAddAssetModal] = useState(false);
  const [editingAssetId, setEditingAssetId] = useState(null);
  const [newAsset, setNewAsset] = useState({ assetType: 'Real Property', description: '', estimatedValue: '', appraisalValue: '', isDisposed: false });
  const [showAddBeneficiaryModal, setShowAddBeneficiaryModal] = useState(false);
  const [editingBeneficiaryId, setEditingBeneficiaryId] = useState(null);
  const [newBeneficiary, setNewBeneficiary] = useState({ name: '', relationship: '', sharePercent: '', specificGift: '', isNoticeSent: false });
  const [showEditCaseModal, setShowEditCaseModal] = useState(false);
  const [caseForm, setCaseForm] = useState({
    decedentName: '',
    dateOfDeath: '',
    countyJurisdiction: '',
    courtCaseNumber: '',
    probateType: '',
    hasWill: false,
    personalRepName: '',
    personalRepRole: '',
    inventoryValue: '',
    status: '',
    noticeDeadline: '',
    notes: '',
  });

  const probateMatters = React.useMemo(
    () => (matters || []).filter((m) => m.practiceAreaName?.toLowerCase().includes('probate') || m.practiceAreaName?.toLowerCase().includes('estate')),
    [matters]
  );
  const [selectedCaseId, setSelectedCaseId] = useCaseChoice(probateMatters);

  useEffect(() => {
    if (!selectedCaseId && probateMatters.length > 0) {
      setSelectedCaseId(probateMatters[0].id);
    }
  }, [probateMatters, selectedCaseId]);

  const effectiveMatterId = selectedCaseId || probateMatters[0]?.id || '';

  const loadProbateWorkspaceData = useCallback(async (matterId) => {
    if (!matterId) {
      setProbateRecord(null);
      setBackendAssets([]);
      setBackendBeneficiaries([]);
      return;
    }
    setLoadingCase(true);
    setLoadError('');
    try {
      const [caseData, assetsData, bensData] = await Promise.all([
        probateService.getProbateCase(matterId),
        probateService.getAssets(matterId),
        probateService.getBeneficiaries(matterId),
      ]);
      setProbateRecord(caseData || null);
      setBackendAssets(Array.isArray(assetsData) ? assetsData : (caseData?.assets || []));
      setBackendBeneficiaries(Array.isArray(bensData) ? bensData : (caseData?.beneficiaries || []));
    } catch (err) {
      setLoadError(err?.response?.data?.message || err?.message || 'Failed to load probate records from server.');
    } finally {
      setLoadingCase(false);
    }
  }, []);

  useEffect(() => {
    if (effectiveMatterId) {
      loadProbateWorkspaceData(effectiveMatterId);
    }
  }, [effectiveMatterId, loadProbateWorkspaceData]);

  const cases = React.useMemo(() => {
    return probateMatters.map((m) => {
      const isCurrent = m.id === effectiveMatterId;
      const rec = isCurrent && probateRecord ? probateRecord : null;
      const assetsForMatter = isCurrent ? backendAssets : [];
      const bensForMatter = isCurrent ? backendBeneficiaries : [];

      const mappedInventory = assetsForMatter.map((a) => ({
        id: a.id,
        category: a.assetType || 'Asset',
        description: a.description || 'Estate Asset',
        estimatedValue: Number(a.estimatedValue || 0),
        appraisalValue: a.appraisalValue !== null && a.appraisalValue !== undefined ? Number(a.appraisalValue) : null,
        isDisposed: Boolean(a.isDisposed),
        status: a.isDisposed ? 'Disposed / Distributed' : 'Inventoried',
      }));
      const inventorySum = mappedInventory.reduce((s, a) => s + a.estimatedValue, 0);
      const recordedInventoryVal = rec?.inventoryValue !== null && rec?.inventoryValue !== undefined ? Number(rec.inventoryValue) : null;
      const probateAssetsValue = inventorySum > 0 ? inventorySum : (recordedInventoryVal ?? (Number(m.budget) || 0));

      return {
        id: m.id,
        caseNumber: rec?.courtCaseNumber || m.matterNumber,
        matterNumber: m.matterNumber,
        decedent: rec?.decedentName || m.title,
        estateType: rec?.probateType || 'Not recorded',
        hasWill: rec?.hasWill ?? true,
        dateOfDeath: formatDateInput(rec?.dateOfDeath),
        court: rec?.countyJurisdiction || m.courtName || 'County Probate Court not set',
        judge: m.judge || 'Probate Division',
        personalRepresentative: rec?.personalRepName || 'Not recorded',
        personalRepRole: rec?.personalRepRole || 'Personal Representative',
        caseStatus: rec?.status || 'Initiated',
        noticeDeadline: formatDateInput(rec?.noticeDeadline) || 'Not set',
        notes: rec?.notes || '',
        matterStatus: m.status || 'Active',
        probateAssetsValue,
        totalInventoryValue: recordedInventoryVal ?? probateAssetsValue,
        inventory: mappedInventory,
        beneficiaries: bensForMatter,
      };
    });
  }, [probateMatters, probateRecord, backendAssets, backendBeneficiaries, effectiveMatterId]);

  const activeCase = cases.find((c) => c.id === effectiveMatterId) || cases[0] || null;

  const openEditCaseModal = () => {
    if (!activeCase) return;
    setCaseForm({
      decedentName: probateRecord?.decedentName || '',
      dateOfDeath: formatDateInput(probateRecord?.dateOfDeath),
      countyJurisdiction: probateRecord?.countyJurisdiction || '',
      courtCaseNumber: probateRecord?.courtCaseNumber || '',
      probateType: probateRecord?.probateType || '',
      hasWill: Boolean(probateRecord?.hasWill),
      personalRepName: probateRecord?.personalRepName || '',
      personalRepRole: probateRecord?.personalRepRole || '',
      inventoryValue: probateRecord?.inventoryValue !== undefined && probateRecord?.inventoryValue !== null ? String(probateRecord.inventoryValue) : '',
      status: probateRecord?.status || '',
      noticeDeadline: formatDateInput(probateRecord?.noticeDeadline),
      notes: probateRecord?.notes || '',
    });
    setShowEditCaseModal(true);
  };

  const handleSaveCase = async (e) => {
    e.preventDefault();
    if (!activeCase?.id || saving) return;
    setSaving(true);
    try {
      await probateService.saveProbateCase(activeCase.id, {
        ...caseForm,
        inventoryValue: caseForm.inventoryValue !== '' ? Number(caseForm.inventoryValue) : undefined,
        dateOfDeath: caseForm.dateOfDeath || null,
        noticeDeadline: caseForm.noticeDeadline || null,
      });
      await loadProbateWorkspaceData(activeCase.id);
      setShowEditCaseModal(false);
      addToast('Probate case record saved to database.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to save probate case.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddAsset = async (e) => {
    e.preventDefault();
    if (saving || !activeCase?.id) return;
    if (!newAsset.description.trim() || newAsset.estimatedValue === '') {
      addToast('Please fill all required asset fields.', 'error');
      return;
    }
    const val = parseFloat(newAsset.estimatedValue);
    if (!Number.isFinite(val) || val < 0) {
      addToast('Estimated value must be a valid non-negative number.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        assetType: newAsset.assetType,
        description: newAsset.description.trim(),
        estimatedValue: val,
        appraisalValue: newAsset.appraisalValue !== '' ? Number(newAsset.appraisalValue) : null,
        isDisposed: Boolean(newAsset.isDisposed),
      };
      if (editingAssetId) {
        await probateService.updateAsset(activeCase.id, editingAssetId, payload);
        addToast('Asset updated in database.', 'success');
      } else {
        await probateService.createAsset(activeCase.id, payload);
        addToast('Asset saved to Estate Inventory in database.', 'success');
      }
      await loadProbateWorkspaceData(activeCase.id);
      setShowAddAssetModal(false);
      setEditingAssetId(null);
      setNewAsset({ assetType: 'Real Property', description: '', estimatedValue: '', appraisalValue: '', isDisposed: false });
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to save asset to database', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAsset = async (assetId) => {
    if (!activeCase?.id || saving) return;
    if (!window.confirm('Delete this estate inventory asset? It will remain in the audit log.')) return;
    setSaving(true);
    try {
      await probateService.deleteAsset(activeCase.id, assetId);
      await loadProbateWorkspaceData(activeCase.id);
      addToast('Asset removed from Estate Inventory.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to delete asset.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddBeneficiary = async (e) => {
    e.preventDefault();
    if (saving || !activeCase?.id) return;
    if (!newBeneficiary.name.trim() || !newBeneficiary.relationship.trim()) {
      addToast('Beneficiary name and relationship are required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: newBeneficiary.name.trim(),
        relationship: newBeneficiary.relationship.trim(),
        sharePercent: newBeneficiary.sharePercent !== '' ? Number(newBeneficiary.sharePercent) : null,
        specificGift: newBeneficiary.specificGift.trim() || null,
        isNoticeSent: Boolean(newBeneficiary.isNoticeSent),
      };
      if (editingBeneficiaryId) {
        await probateService.updateBeneficiary(activeCase.id, editingBeneficiaryId, payload);
        addToast('Beneficiary updated in database.', 'success');
      } else {
        await probateService.createBeneficiary(activeCase.id, payload);
        addToast('Beneficiary added and saved to database.', 'success');
      }
      await loadProbateWorkspaceData(activeCase.id);
      setShowAddBeneficiaryModal(false);
      setEditingBeneficiaryId(null);
      setNewBeneficiary({ name: '', relationship: '', sharePercent: '', specificGift: '', isNoticeSent: false });
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to save beneficiary.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBeneficiary = async (beneficiaryId) => {
    if (!activeCase?.id || saving) return;
    if (!window.confirm('Delete this beneficiary record? It will remain in the audit log.')) return;
    setSaving(true);
    try {
      await probateService.deleteBeneficiary(activeCase.id, beneficiaryId);
      await loadProbateWorkspaceData(activeCase.id);
      addToast('Beneficiary removed from Estate Roster.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to delete beneficiary.', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!activeCase) {
    return (
      <div className="space-y-6 max-w-7xl mx-auto pb-12">
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-8 shadow-sm text-center">
          <Landmark className="w-12 h-12 text-[#06244B] mx-auto mb-3 opacity-60" />
          <h2 className="text-xl font-serif font-bold text-[#06244B]">Probate &amp; Estate Administration Docket</h2>
          <p className="text-sm text-[#667085] max-w-xl mx-auto mt-2">
            No active probate or estate administration matters found in database. To begin, create or open a matter assigned to the Probate &amp; Estate Administration practice area.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      <OpenMatterNotice cases={cases} shownId={activeCase.id} area="a probate" />
      {/* Header & Case Selector */}
      <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-sm">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-12 h-12 shrink-0 rounded-xl bg-[#06244B] flex items-center justify-center text-white shadow-md">
              <Landmark className="w-6 h-6 text-[#A4432B]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded bg-[#F4EBFF] text-[#6941C6] border border-[#D6BBFB] whitespace-nowrap">
                  SECTION 20: PROBATE &amp; TRUSTS
                </span>
                <span className="text-xs font-mono text-[#667085] whitespace-nowrap">{activeCase.caseNumber}</span>
              </div>
              <h1 className="text-2xl font-serif font-bold text-[#06244B] leading-tight">{activeCase.decedent || activeCase.estateName}</h1>
              <p className="text-xs text-[#475467] mt-0.5">{activeCase.court || 'Third District Court'} • {activeCase.judge}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              value={effectiveMatterId}
              onChange={(e) => setSelectedCaseId(e.target.value)}
              className="max-w-full sm:max-w-[260px] px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg bg-[#F9FAFB] text-[#1D2939] focus:outline-none focus:ring-2 focus:ring-[#06244B]"
            >
              {cases.map((c) => (
                <option key={c.id} value={c.id}>{c.matterNumber} - {c.decedent}</option>
              ))}
            </select>
            <button
              onClick={openEditCaseModal}
              className="inline-flex items-center gap-2 px-3 py-2 bg-[#06244B] text-white rounded-lg text-xs font-semibold hover:bg-[#083366] transition-colors whitespace-nowrap shrink-0"
            >
              <Edit className="w-3.5 h-3.5" />
              Edit Probate Case
            </button>
            <button
              onClick={() => navigate(`/matters/${activeCase.id}`)}
              className="inline-flex items-center gap-2 px-3 py-2 border border-[#D0D5DD] rounded-lg text-xs font-semibold text-[#344054] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4 text-[#A4432B]" />
              Stages &amp; Documents ({activeCase.matterStatus})
            </button>
          </div>
        </div>

        {loadingCase && (
          <p className="mt-3 text-xs text-[#667085] italic">Loading probate case, assets, and beneficiaries from database...</p>
        )}
        {loadError && (
          <div className="mt-3 p-2.5 rounded border border-red-200 bg-red-50 text-xs text-red-800">{loadError}</div>
        )}

        {/* Fiduciary Notice & Bar Date Alert */}
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 pt-4 border-t border-[#F2F4F7]">
          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">{activeCase.personalRepRole}</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5">{activeCase.personalRepresentative}</p>
            <p className="text-[11px] text-emerald-700 font-medium mt-1">Status: {activeCase.caseStatus} • {activeCase.estateType}</p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Creditor Notice Deadline</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5">{activeCase.noticeDeadline}</p>
            <p className="text-[11px] text-[#475467] font-medium mt-1">DOD: {activeCase.dateOfDeath || 'Not set'} • Will: {activeCase.hasWill ? 'Testate' : 'Intestate'}</p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Inventory Total</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5">${activeCase.probateAssetsValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
            <p className="text-[11px] text-[#475467] font-medium mt-1">Recorded Case Value: ${activeCase.totalInventoryValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}</p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Beneficiaries &amp; Assets</p>
            <p className="text-xs font-bold text-[#06244B] mt-0.5">{activeCase.beneficiaries.length} Beneficiaries • {activeCase.inventory.length} Assets</p>
            <p className="text-[11px] text-[#667085] font-medium mt-1">Matter Stage Control on Matter File</p>
          </div>
        </div>
      </div>

      {/* Sub-Tab Navigation */}
      <div className="flex items-center border-b border-[#E4E7EC] gap-x-6 gap-y-2 text-sm font-semibold text-[#667085] overflow-x-auto whitespace-nowrap scrollbar-thin">
        <button
          onClick={() => setActiveTab('path')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'path' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Seven Stages &amp; Deadlines
        </button>
        <button
          onClick={() => setActiveTab('inventory')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'inventory' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Asset Inventory &amp; Appraisals ({activeCase.inventory.length})
        </button>
        <button
          onClick={() => setActiveTab('claims')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'claims' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Creditor Claims
        </button>
        <button
          onClick={() => setActiveTab('beneficiaries')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'beneficiaries' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Beneficiary Distribution Schedule ({activeCase.beneficiaries.length})
        </button>
        <button
          onClick={() => setActiveTab('accounting')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'accounting' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Fiduciary Account Ledger
        </button>
      </div>

      {/* Tab 1: Asset Inventory */}
      {activeTab === 'path' && <CasePath matterId={activeCase.id} onChanged={() => loadProbateWorkspaceData(activeCase.id)} />}
      {activeTab === 'inventory' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#06244B]">Estate Asset Inventory</h2>
              <p className="text-xs text-[#667085]">Persisted estate inventory items with estimated and appraised valuations.</p>
            </div>
            <button
              onClick={() => {
                setEditingAssetId(null);
                setNewAsset({ assetType: 'Real Property', description: '', estimatedValue: '', appraisalValue: '', isDisposed: false });
                setShowAddAssetModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#06244B] text-white rounded-lg text-xs font-semibold hover:bg-[#083366] transition-colors shadow-sm shrink-0"
            >
              <Plus className="w-4 h-4 text-[#A4432B]" />
              Add Inventory Asset
            </button>
          </div>

          <div className="bg-white border border-[#E4E7EC] rounded-xl overflow-hidden shadow-sm overflow-x-auto">
            <table className="w-full min-w-[700px] text-left text-xs text-[#344054]">
              <thead className="bg-[#F8F9FC] text-[#475467] font-semibold border-b border-[#EAECF0] uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="py-3 px-4">Asset Type</th>
                  <th className="py-3 px-4">Asset Description</th>
                  <th className="py-3 px-4 text-right">Estimated Value</th>
                  <th className="py-3 px-4 text-right">Appraisal Value</th>
                  <th className="py-3 px-4">Disposition Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2F4F7]">
                {activeCase.inventory.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#98A2B3]">No probate assets recorded in database yet.</td>
                  </tr>
                ) : (
                  activeCase.inventory.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="py-3.5 px-4 font-semibold text-[#101828]">{item.category}</td>
                      <td className="py-3.5 px-4 font-mono text-xs text-[#475467]">{item.description}</td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-[#101828]">
                        ${item.estimatedValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-[#475467]">
                        {item.appraisalValue !== null ? `$${item.appraisalValue.toLocaleString(undefined, { minimumFractionDigits: 2 })}` : 'Not appraised'}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 font-medium">
                          {item.status}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAssetId(item.id);
                            setNewAsset({
                              assetType: item.category || 'Real Property',
                              description: item.description || '',
                              estimatedValue: String(item.estimatedValue ?? ''),
                              appraisalValue: item.appraisalValue !== null && item.appraisalValue !== undefined ? String(item.appraisalValue) : '',
                              isDisposed: Boolean(item.isDisposed),
                            });
                            setShowAddAssetModal(true);
                          }}
                          className="text-xs font-semibold text-[#06244B] hover:underline"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAsset(item.id)}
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

      {/* Tab 2: Creditor Claims */}
      {activeTab === 'claims' && (
        <RecordPanel path={`/probate/matter/${activeCase.id}/claims`} summaryPath={`/probate/matter/${activeCase.id}/accounting`} {...CREDITOR_CLAIMS}>
          {(rows, summary) => (
            <>
              <p className="text-xs text-[#475467]">
                Notice deadline on this case: <strong>{activeCase.noticeDeadline}</strong>
              </p>
              {summary && (
                <TotalTiles
                  tiles={[
                    { label: 'Claimed', value: formatMoney(summary.claims.claimed), note: `${summary.claims.count} claim(s)` },
                    { label: 'Allowed', value: formatMoney(summary.claims.allowed), note: `${summary.claims.undecided} without an allowed amount` },
                    { label: 'Paid', value: formatMoney(summary.claims.paid) },
                    { label: 'Allowed and not yet paid', value: formatMoney(summary.claims.allowedUnpaid) },
                  ]}
                />
              )}
            </>
          )}
        </RecordPanel>
      )}

      {/* Tab 3: Beneficiary Schedule */}
      {activeTab === 'beneficiaries' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#06244B]">Beneficiary Roster &amp; Distribution Matrix</h2>
              <p className="text-xs text-[#667085]">Persisted heirs, devisees, statutory share percentages, and specific bequests.</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setEditingBeneficiaryId(null);
                  setNewBeneficiary({ name: '', relationship: '', sharePercent: '', specificGift: '', isNoticeSent: false });
                  setShowAddBeneficiaryModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#06244B] text-white rounded-lg text-xs font-semibold hover:bg-[#083366] transition-colors"
              >
                <Plus className="w-4 h-4 text-[#A4432B]" />
                Add Beneficiary
              </button>
              <button
                onClick={() => navigate(`/matters/${activeCase.id}`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D0D5DD] rounded-lg text-xs font-semibold text-[#344054] hover:bg-slate-50 transition-colors"
              >
                <Download className="w-4 h-4 text-[#A4432B]" />
                Open Matter Documents
              </button>
            </div>
          </div>

          {(() => {
            const totalShare = activeCase.beneficiaries.reduce((sum, b) => sum + Number(b.sharePercent || 0), 0);
            if (totalShare > 100.001) {
              return (
                <div className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-950 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                  <span><strong>SHARES_EXCEED_100:</strong> Combined beneficiary shares currently total <strong>{totalShare.toFixed(2)}%</strong> (exceeds 100%). Confirm contingent vs primary heirs before distribution.</span>
                </div>
              );
            }
            return null;
          })()}

          {activeCase.beneficiaries.length === 0 ? (
            <div className="bg-white border border-[#E4E7EC] rounded-xl p-8 text-center text-xs text-[#98A2B3]">
              No beneficiaries recorded in database yet. Click &quot;Add Beneficiary&quot; to persist heirs or devisees.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {activeCase.beneficiaries.map((ben) => (
                <div key={ben.id} className="bg-white border border-[#E4E7EC] rounded-xl p-5 shadow-sm space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#06244B]">{ben.relationship}</span>
                    <span className={`text-[10px] px-2 py-0.5 rounded font-medium border ${
                      ben.isNoticeSent
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}>
                      {ben.isNoticeSent ? 'Statutory Notice Sent' : 'Notice Pending'}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-[#101828]">{ben.name}</h3>
                  <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0] text-xs font-mono text-[#344054] space-y-1">
                    <div>Share: {ben.sharePercent !== null && ben.sharePercent !== undefined ? `${Number(ben.sharePercent)}%` : 'Residuary / Specific'}</div>
                    {ben.specificGift && <div className="text-[11px] font-sans text-[#475467]">Gift: {ben.specificGift}</div>}
                  </div>
                  <div className="flex justify-end gap-3 pt-1 border-t border-[#F2F4F7]">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingBeneficiaryId(ben.id);
                        setNewBeneficiary({
                          name: ben.name || '',
                          relationship: ben.relationship || '',
                          sharePercent: ben.sharePercent !== null && ben.sharePercent !== undefined ? String(ben.sharePercent) : '',
                          specificGift: ben.specificGift || '',
                          isNoticeSent: Boolean(ben.isNoticeSent),
                        });
                        setShowAddBeneficiaryModal(true);
                      }}
                      className="text-xs font-semibold text-[#06244B] hover:underline"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteBeneficiary(ben.id)}
                      className="text-xs font-semibold text-rose-700 hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Fiduciary Accounting */}
      {activeTab === 'accounting' && (
        <RecordPanel
          path={`/probate/matter/${activeCase.id}/account-entries`}
          summaryPath={`/probate/matter/${activeCase.id}/accounting`}
          {...ESTATE_ACCOUNT}
          describe={(row) => row.description}
          columns={[
            ...ESTATE_ACCOUNT.columns,
            { name: 'balance', label: 'Balance', money: true, render: (row, summary) => formatMoney(summary?.entries.find((e) => e.id === row.id)?.runningBalance) },
          ]}
        >
          {(rows, summary) => summary && (
            <>
              <TotalTiles
                tiles={[
                  { label: 'Money in', value: formatMoney(summary.totals.moneyIn) },
                  { label: 'Money out', value: formatMoney(summary.totals.moneyOut) },
                  { label: 'Balance', value: formatMoney(summary.totals.balance), note: `Principal ${formatMoney(summary.totals.byAllocation.PRINCIPAL)} · Income ${formatMoney(summary.totals.byAllocation.INCOME)}` },
                  { label: 'Inventory value', value: formatMoney(summary.inventoryValue), note: `Declared on the case: ${formatMoney(activeCase.totalInventoryValue)}` },
                ]}
              />
              {summary.warnings.map((w) => (
                <p key={w} className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-950">{w}</p>
              ))}
            </>
          )}
        </RecordPanel>
      )}

      {/* Modal: Edit Probate Case */}
      {showEditCaseModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-[#06244B]">Edit Probate Administration Case</h3>
            <form onSubmit={handleSaveCase} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#344054]">Decedent Name *</label>
                  <input type="text" required value={caseForm.decedentName} onChange={(e) => setCaseForm({ ...caseForm, decedentName: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Date of Death *</label>
                  <input type="date" required value={caseForm.dateOfDeath} onChange={(e) => setCaseForm({ ...caseForm, dateOfDeath: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">County / Court Jurisdiction</label>
                  <input type="text" value={caseForm.countyJurisdiction} onChange={(e) => setCaseForm({ ...caseForm, countyJurisdiction: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Probate Court Case #</label>
                  <input type="text" value={caseForm.courtCaseNumber} onChange={(e) => setCaseForm({ ...caseForm, courtCaseNumber: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Probate Type</label>
                  <select value={caseForm.probateType} onChange={(e) => setCaseForm({ ...caseForm, probateType: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg">
                    <option value="">Select probate type...</option>
                    <option value="Informal Probate">Informal Probate</option>
                    <option value="Formal Probate">Formal Probate</option>
                    <option value="Small Estate">Small Estate Affidavit</option>
                    <option value="Trust Administration">Trust Administration</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Administration Status</label>
                  <select value={caseForm.status} onChange={(e) => setCaseForm({ ...caseForm, status: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg">
                    <option value="">Select status...</option>
                    <option value="Initiated">Initiated</option>
                    <option value="Notice Active">Notice Period Active</option>
                    <option value="Inventory Filed">Inventory Filed</option>
                    <option value="Accounting">Accounting</option>
                    <option value="Closed">Closed</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Personal Representative</label>
                  <input type="text" value={caseForm.personalRepName} onChange={(e) => setCaseForm({ ...caseForm, personalRepName: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Creditor Notice Deadline</label>
                  <input type="date" value={caseForm.noticeDeadline} onChange={(e) => setCaseForm({ ...caseForm, noticeDeadline: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Declared Inventory Value ($)</label>
                  <input type="number" step="0.01" value={caseForm.inventoryValue} onChange={(e) => setCaseForm({ ...caseForm, inventoryValue: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div className="flex items-center gap-2 pt-5">
                  <input type="checkbox" checked={caseForm.hasWill} onChange={(e) => setCaseForm({ ...caseForm, hasWill: e.target.checked })} />
                  <label className="font-semibold text-[#344054]">Testate (Valid Will on File)</label>
                </div>
              </div>
              <div>
                <label className="font-semibold text-[#344054]">Administration Notes</label>
                <textarea rows={2} value={caseForm.notes} onChange={(e) => setCaseForm({ ...caseForm, notes: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#EAECF0]">
                <button type="button" onClick={() => setShowEditCaseModal(false)} className="px-3 py-1.5 border border-[#D0D5DD] rounded-lg font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-1.5 bg-[#06244B] text-white rounded-lg font-semibold disabled:opacity-50">{saving ? 'Saving...' : 'Save Probate Case'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Beneficiary */}
      {showAddBeneficiaryModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="text-lg font-bold text-[#06244B]">{editingBeneficiaryId ? 'Edit Estate Beneficiary / Heir' : 'Add Estate Beneficiary / Heir'}</h3>
            <form onSubmit={handleAddBeneficiary} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-[#344054]">Full Name *</label>
                <input type="text" required value={newBeneficiary.name} onChange={(e) => setNewBeneficiary({ ...newBeneficiary, name: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#344054]">Relationship *</label>
                  <input type="text" required value={newBeneficiary.relationship} onChange={(e) => setNewBeneficiary({ ...newBeneficiary, relationship: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Share (%)</label>
                  <input type="number" step="0.01" min="0" max="100" value={newBeneficiary.sharePercent} onChange={(e) => setNewBeneficiary({ ...newBeneficiary, sharePercent: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
                </div>
              </div>
              <div>
                <label className="font-semibold text-[#344054]">Specific Bequest / Gift</label>
                <input type="text" value={newBeneficiary.specificGift} onChange={(e) => setNewBeneficiary({ ...newBeneficiary, specificGift: e.target.value })} className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg" />
              </div>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={newBeneficiary.isNoticeSent} onChange={(e) => setNewBeneficiary({ ...newBeneficiary, isNoticeSent: e.target.checked })} />
                <span>Statutory Notice Sent</span>
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#EAECF0]">
                <button type="button" onClick={() => setShowAddBeneficiaryModal(false)} className="px-3 py-1.5 border border-[#D0D5DD] rounded-lg font-semibold">Cancel</button>
                <button type="submit" disabled={saving} className="px-4 py-1.5 bg-[#06244B] text-white rounded-lg font-semibold disabled:opacity-50">{saving ? 'Saving...' : 'Save Beneficiary'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Inventory Asset */}
      {showAddAssetModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <h3 className="text-lg font-bold text-[#06244B]">{editingAssetId ? 'Edit Estate Inventory Asset' : 'Add Asset to Estate Inventory'}</h3>
            <form onSubmit={handleAddAsset} className="space-y-4 text-xs">
              <div>
                <label className="font-semibold text-[#344054]">Asset Type *</label>
                <select
                  value={newAsset.assetType}
                  onChange={(e) => setNewAsset({ ...newAsset, assetType: e.target.value })}
                  className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg text-xs"
                >
                  <option>Real Property</option>
                  <option>Liquid Accounts</option>
                  <option>Securities</option>
                  <option>Personalty &amp; Vehicles</option>
                  <option>Business Interests</option>
                </select>
              </div>

              <div>
                <label className="font-semibold text-[#344054]">Description &amp; Location / Account *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Vacant Lot 12, Summit County, UT"
                  value={newAsset.description}
                  onChange={(e) => setNewAsset({ ...newAsset, description: e.target.value })}
                  className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#344054]">Estimated Value ($) *</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="250000"
                    value={newAsset.estimatedValue}
                    onChange={(e) => setNewAsset({ ...newAsset, estimatedValue: e.target.value })}
                    className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Appraisal Value ($)</label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Optional"
                    value={newAsset.appraisalValue}
                    onChange={(e) => setNewAsset({ ...newAsset, appraisalValue: e.target.value })}
                    className="w-full mt-1 p-2 border border-[#D0D5DD] rounded-lg text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-[#EAECF0]">
                <button
                  type="button"
                  onClick={() => setShowAddAssetModal(false)}
                  className="px-4 py-2 border border-[#D0D5DD] rounded-lg text-xs font-semibold text-[#344054]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#06244B] text-white rounded-lg text-xs font-semibold hover:bg-[#083366]"
                >
                  Save to Inventory
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

