import React, { useState, useEffect } from 'react';
import {
  Heart,
  DollarSign,
  Calendar,
  ShieldAlert,
  FileCheck,
  Plus,
  Download,
  Edit3,
  Save,
  X
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useToast } from '../../../../components/ui/Toast';
import { useMatters } from '../../../../context/MatterContext';
import { useCaseChoice } from '../../../../hooks/useCaseChoice';
import { specialtyService } from '../../../../services/specialtyService';
import { RecordPanel, formatMoney } from '../../../../components/shared/RecordPanel';
import { OpenMatterNotice } from '../../../../components/shared/OpenMatterNotice';
import { TotalTiles } from '../../../../components/shared/TotalTiles';
import { CasePath } from '../../../../components/shared/CasePath';
import { FAMILY_CHILDREN, FAMILY_PARTIES, FINANCIAL_DISCLOSURES, MARITAL_PROPERTY } from '../../../../data/practiceRecords';

export function FamilyLawWorkspace() {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const { matters } = useMatters();
  const [dbCase, setDbCase] = useState(null);
  const [dbOrders, setDbOrders] = useState([]);
  const [loadingCase, setLoadingCase] = useState(false);
  const [savingCase, setSavingCase] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState(null);
  const [caseForm, setCaseForm] = useState({
    caseType: '',
    courtDocketNumber: '',
    marriageDate: '',
    separationDate: '',
    hasMinorChildren: false,
    custodyArrangement: '',
    monthlyChildSupport: '',
    monthlyAlimony: '',
    petitionerGrossMonthlyIncome: '',
    petitionerNetMonthlyIncome: '',
    respondentGrossMonthlyIncome: '',
    respondentNetMonthlyIncome: '',
    status: '',
    mediationDate: '',
    notes: '',
  });
  const [orderForm, setOrderForm] = useState({
    orderTitle: '',
    orderType: 'Temporary Order',
    entryDate: '',
    effectiveDate: '',
    signedByJudge: '',
    status: 'Entered',
    summaryTerms: '',
  });
  const familyMatters = React.useMemo(
    () => (matters || []).filter((m) => m.practiceAreaName?.toLowerCase().includes('family') || m.practiceAreaName?.toLowerCase().includes('divorce')),
    [matters]
  );
  const [selectedCaseId, setSelectedCaseId] = useCaseChoice(familyMatters);
  const [activeTab, setActiveTab] = useState('path');

  const loadFamilyData = React.useCallback(async (targetId) => {
    if (!targetId) {
      setDbCase(null);
      setDbOrders([]);
      return;
    }
    setLoadingCase(true);
    try {
      const [caseRes, ordersRes] = await Promise.all([
        specialtyService.getFamilyLawCase(targetId).catch(() => null),
        specialtyService.getFamilyLawOrders(targetId).catch(() => []),
      ]);
      setDbCase(caseRes || null);
      setDbOrders(Array.isArray(ordersRes) ? ordersRes : []);
    } finally {
      setLoadingCase(false);
    }
  }, []);

  useEffect(() => {
    const targetId = selectedCaseId || familyMatters[0]?.id;
    if (targetId && !selectedCaseId) setSelectedCaseId(targetId);
    loadFamilyData(targetId);
  }, [selectedCaseId, familyMatters, loadFamilyData]);

  const cases = React.useMemo(() => {
    return familyMatters.map((m) => {
      const record = dbCase && dbCase.matterId === m.id ? dbCase : null;
      return {
        id: m.id,
        caseNumber: record?.courtDocketNumber || m.matterNumber,
        courtDocketNumber: record?.courtDocketNumber || '',
        caseType: record?.caseType || 'Family Law',
        caseTitle: m.title,
        court: m.courtName || 'District Court - Family Division',
        judge: m.judge || 'Not assigned',
        marriageDate: record?.marriageDate ? String(record.marriageDate).split('T')[0] : '',
        separationDate: record?.separationDate ? String(record.separationDate).split('T')[0] : '',
        mediationDate: record?.mediationDate ? String(record.mediationDate).split('T')[0] : '',
        hasMinorChildren: Boolean(record?.hasMinorChildren),
        custodyArrangement: record?.custodyArrangement || 'Not recorded',
        monthlyChildSupport: Number(record?.monthlyChildSupport || 0),
        monthlyAlimony: Number(record?.monthlyAlimony || 0),
        status: record?.status || m.status || 'Active',
        notes: record?.notes || '',
        petitionerGrossIncome: 0,
        respondentGrossIncome: 0,
        qdroStatus: dbOrders.length > 0 ? `${dbOrders.length} court order(s) recorded` : 'No court orders / QDROs recorded yet',
        qdroAccounts: dbOrders,
      };
    });
  }, [familyMatters, dbCase, dbOrders]);

  const activeCase = cases.find(c => c.id === selectedCaseId) || cases[0] || null;
  const [petitionerIncome, setPetitionerIncome] = useState(0);
  const [respondentIncome, setRespondentIncome] = useState(0);
  const [petitionerOvernights, setPetitionerOvernights] = useState(183);

  const openEditModal = () => {
    if (!activeCase) return;
    setCaseForm({
      caseType: dbCase?.caseType || '',
      courtDocketNumber: dbCase?.courtDocketNumber || '',
      marriageDate: dbCase?.marriageDate ? String(dbCase.marriageDate).split('T')[0] : '',
      separationDate: dbCase?.separationDate ? String(dbCase.separationDate).split('T')[0] : '',
      hasMinorChildren: Boolean(dbCase?.hasMinorChildren),
      custodyArrangement: dbCase?.custodyArrangement || '',
      monthlyChildSupport: dbCase?.monthlyChildSupport !== undefined && dbCase?.monthlyChildSupport !== null ? String(dbCase.monthlyChildSupport) : '',
      monthlyAlimony: dbCase?.monthlyAlimony !== undefined && dbCase?.monthlyAlimony !== null ? String(dbCase.monthlyAlimony) : '',
      petitionerGrossMonthlyIncome: dbCase?.petitionerGrossMonthlyIncome !== undefined && dbCase?.petitionerGrossMonthlyIncome !== null ? String(dbCase.petitionerGrossMonthlyIncome) : '',
      petitionerNetMonthlyIncome: dbCase?.petitionerNetMonthlyIncome !== undefined && dbCase?.petitionerNetMonthlyIncome !== null ? String(dbCase.petitionerNetMonthlyIncome) : '',
      respondentGrossMonthlyIncome: dbCase?.respondentGrossMonthlyIncome !== undefined && dbCase?.respondentGrossMonthlyIncome !== null ? String(dbCase.respondentGrossMonthlyIncome) : '',
      respondentNetMonthlyIncome: dbCase?.respondentNetMonthlyIncome !== undefined && dbCase?.respondentNetMonthlyIncome !== null ? String(dbCase.respondentNetMonthlyIncome) : '',
      status: dbCase?.status || '',
      mediationDate: dbCase?.mediationDate ? String(dbCase.mediationDate).split('T')[0] : '',
      notes: dbCase?.notes || '',
    });
    setShowEditModal(true);
  };

  const handleSaveCase = async (e) => {
    e.preventDefault();
    if (!activeCase) return;
    setSavingCase(true);
    try {
      const saved = await specialtyService.saveFamilyLawCase(activeCase.id, {
        ...caseForm,
        monthlyChildSupport: caseForm.monthlyChildSupport !== '' ? Number(caseForm.monthlyChildSupport) : null,
        monthlyAlimony: caseForm.monthlyAlimony !== '' ? Number(caseForm.monthlyAlimony) : null,
        petitionerGrossMonthlyIncome: caseForm.petitionerGrossMonthlyIncome !== '' ? Number(caseForm.petitionerGrossMonthlyIncome) : null,
        petitionerNetMonthlyIncome: caseForm.petitionerNetMonthlyIncome !== '' ? Number(caseForm.petitionerNetMonthlyIncome) : null,
        respondentGrossMonthlyIncome: caseForm.respondentGrossMonthlyIncome !== '' ? Number(caseForm.respondentGrossMonthlyIncome) : null,
        respondentNetMonthlyIncome: caseForm.respondentNetMonthlyIncome !== '' ? Number(caseForm.respondentNetMonthlyIncome) : null,
        marriageDate: caseForm.marriageDate || null,
        separationDate: caseForm.separationDate || null,
        mediationDate: caseForm.mediationDate || null,
      });
      setDbCase(saved);
      setShowEditModal(false);
      addToast('Family law case details saved.', 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to save family law case details.', 'error');
    } finally {
      setSavingCase(false);
    }
  };

  const handleSaveSupportToCase = async () => {
    if (!activeCase) return;
    setSavingCase(true);
    try {
      const saved = await specialtyService.saveFamilyLawCase(activeCase.id, {
        caseType: activeCase.caseType || 'Divorce / Dissolution',
        courtDocketNumber: activeCase.courtDocketNumber || null,
        hasMinorChildren: activeCase.hasMinorChildren,
        custodyArrangement: activeCase.custodyArrangement === 'Not recorded' ? null : activeCase.custodyArrangement,
        monthlyChildSupport: estimatedChildSupport,
        monthlyAlimony: activeCase.monthlyAlimony || 0,
        status: activeCase.status || 'Active',
      });
      setDbCase(saved);
      addToast('Calculated monthly child support saved to case record.', 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to save support figure to case.', 'error');
    } finally {
      setSavingCase(false);
    }
  };

  const handleCreateOrder = async (e) => {
    e.preventDefault();
    if (!activeCase || !orderForm.orderTitle.trim()) return;
    setSavingCase(true);
    try {
      const payload = {
        ...orderForm,
        entryDate: orderForm.entryDate || null,
        effectiveDate: orderForm.effectiveDate || null,
      };
      if (editingOrderId) {
        const updated = await specialtyService.updateFamilyLawOrder(activeCase.id, editingOrderId, payload);
        setDbOrders((prev) => prev.map((o) => (o.id === editingOrderId ? updated : o)));
        addToast('Court order updated.', 'success');
      } else {
        const created = await specialtyService.createFamilyLawOrder(activeCase.id, payload);
        setDbOrders((prev) => [...prev, created]);
        addToast('Court order saved to matter record.', 'success');
      }
      setShowOrderModal(false);
      setEditingOrderId(null);
      setOrderForm({
        orderTitle: '',
        orderType: 'Temporary Order',
        entryDate: '',
        effectiveDate: '',
        signedByJudge: '',
        status: 'Entered',
        summaryTerms: '',
      });
    } catch (err) {
      addToast(err?.message || 'Failed to save court order.', 'error');
    } finally {
      setSavingCase(false);
    }
  };

  const handleDeleteOrder = async (orderId) => {
    if (!activeCase || savingCase) return;
    if (!window.confirm('Delete this court order record? It will remain in the audit log.')) return;
    setSavingCase(true);
    try {
      await specialtyService.deleteFamilyLawOrder(activeCase.id, orderId);
      setDbOrders((prev) => prev.filter((o) => o.id !== orderId));
      addToast('Court order removed.', 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to delete court order.', 'error');
    } finally {
      setSavingCase(false);
    }
  };

  // Recalculate Utah support dynamically (reference worksheet)
  const totalIncome = petitionerIncome + respondentIncome;
  const petitionerShare = totalIncome > 0 ? (petitionerIncome / totalIncome) : 0.5;
  const respondentShare = totalIncome > 0 ? (respondentIncome / totalIncome) : 0.5;
  const baseTableAmount = totalIncome > 0 ? Math.max(800, totalIncome * 0.14) : 0;
  const estimatedChildSupport = Math.round(baseTableAmount * respondentShare * (petitionerOvernights / 365));

  if (!activeCase) {
    return (
      <div className="space-y-6 max-w-7xl mx-auto pb-12">
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-8 shadow-sm text-center">
          <Heart className="w-12 h-12 text-[#A4432B] mx-auto mb-3 opacity-60" />
          <h2 className="text-xl font-serif font-bold text-[#06244B]">Family Law &amp; Domestic Relations Docket</h2>
          <p className="text-sm text-[#667085] max-w-xl mx-auto mt-2">
            No active family law or domestic relations matters found in database. To begin, create or open a matter assigned to the Family Law practice area.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      <OpenMatterNotice cases={cases} shownId={activeCase.id} area="a family law" />
      {/* Header */}
      <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-sm">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <div className="w-12 h-12 shrink-0 rounded-xl bg-[#06244B] flex items-center justify-center text-white shadow-md">
              <Heart className="w-6 h-6 text-[#A4432B]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded bg-[#FDF2FA] text-[#C11574] border border-[#FCCEEE] whitespace-nowrap">
                  SECTION 21: FAMILY LAW &amp; DIVORCE
                </span>
                <span className="text-xs font-mono text-[#667085] whitespace-nowrap">{activeCase.caseNumber}</span>
              </div>
              <h1 className="text-2xl font-serif font-bold text-[#06244B] leading-tight">{activeCase.caseTitle}</h1>
              <p className="text-xs text-[#475467] mt-0.5">{activeCase.court} • {activeCase.judge}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              value={selectedCaseId}
              onChange={(e) => setSelectedCaseId(e.target.value)}
              className="max-w-full sm:max-w-[260px] px-3 py-2 text-sm border border-[#D0D5DD] rounded-lg bg-[#F9FAFB] text-[#1D2939] focus:outline-none focus:ring-2 focus:ring-[#06244B]"
            >
              {cases.map((c) => (
                <option key={c.id} value={c.id}>{c.caseNumber} - {c.caseTitle}</option>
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

        {/* Domestic Summary Metrics */}
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 pt-4 border-t border-[#F2F4F7]">
          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Custody &amp; Minor Children</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5">{activeCase.custodyArrangement}</p>
            <p className="text-[11px] text-[#A4432B] font-medium mt-1">
              Minor Children: {activeCase.hasMinorChildren ? 'Yes' : 'No / Not indicated'}
            </p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Child &amp; Spousal Support</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5">${activeCase.monthlyChildSupport.toLocaleString()}/mo Child Support</p>
            <p className="text-[11px] text-[#475467] font-medium mt-1">Alimony: ${activeCase.monthlyAlimony.toLocaleString()}/mo</p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Case Type &amp; Status</p>
            <p className="text-xs font-bold text-emerald-700 mt-0.5">{activeCase.caseType} ({activeCase.status})</p>
            <p className="text-[11px] text-[#667085] font-medium mt-1">
              {activeCase.mediationDate ? `Mediation: ${activeCase.mediationDate}` : 'Mediation date not set'}
            </p>
          </div>

          <div className="p-3 bg-[#F8F9FC] rounded-lg border border-[#EAECF0]">
            <p className="text-[11px] font-semibold text-[#667085] uppercase">Key Dates &amp; Orders</p>
            <p className="text-xs font-bold text-[#101828] mt-0.5">{dbOrders.length} Recorded Court Order(s)</p>
            <p className="text-[11px] text-[#667085] font-medium mt-1 truncate">
              {activeCase.marriageDate ? `Marriage: ${activeCase.marriageDate}` : 'Marriage/separation dates not set'}
            </p>
          </div>
        </div>
        {loadingCase && (
          <p className="text-xs text-[#667085] mt-3">Loading saved family law case data...</p>
        )}
      </div>

      {/* Tabs */}
      <div className="flex items-center border-b border-[#E4E7EC] gap-x-6 gap-y-2 text-sm font-semibold text-[#667085] overflow-x-auto whitespace-nowrap scrollbar-thin">
        <button
          onClick={() => setActiveTab('path')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'path' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Case Path &amp; Deadlines
        </button>
        <button
          onClick={() => setActiveTab('parties')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'parties' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Parties
        </button>
        <button
          onClick={() => setActiveTab('disclosures')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'disclosures' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Financial Disclosures
        </button>
        <button
          onClick={() => setActiveTab('property')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'property' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Property & Debt Schedule
        </button>
        <button
          onClick={() => setActiveTab('support')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'support' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Utah Support Calculator (§ 78B-12-205)
        </button>
        <button
          onClick={() => setActiveTab('parenting')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'parenting' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Children &amp; Parent-Time
        </button>
        <button
          onClick={() => setActiveTab('safety_qdro')}
          className={`pb-3 whitespace-nowrap transition-colors shrink-0 ${activeTab === 'safety_qdro' ? 'border-b-2 border-[#A4432B] text-[#06244B]' : 'hover:text-[#101828]'}`}
        >
          Safety Orders & QDRO Decree Tracker
        </button>
      </div>

      {/* Tab 1: Property & Debt Schedule */}
      {activeTab === 'path' && <CasePath matterId={activeCase.id} onChanged={() => loadFamilyData(activeCase.id)} />}
      {activeTab === 'parties' && <RecordPanel path={`/case-path/matter/${activeCase.id}/lists/parties`} {...FAMILY_PARTIES} />}
      {activeTab === 'disclosures' && <RecordPanel path={`/case-path/matter/${activeCase.id}/lists/disclosures`} {...FINANCIAL_DISCLOSURES} describe={(row) => `${row.party}: ${row.documentType}`} />}
      {activeTab === 'property' && (
        <RecordPanel
          path={`/family-law/matter/${activeCase.id}/property`}
          summaryPath={`/family-law/matter/${activeCase.id}/property-division`}
          {...MARITAL_PROPERTY}
          describe={(row) => row.description}
          columns={[
            ...MARITAL_PROPERTY.columns,
            { name: 'net', label: 'Net value', money: true, render: (row, summary) => formatMoney(summary?.items.find((i) => i.id === row.id)?.netValue) },
          ]}
        >
          {(rows, summary) => summary && rows.length > 0 && (
            <>
              <TotalTiles
                tiles={[
                  { label: 'To petitioner', value: formatMoney(summary.byParty.petitioner) },
                  { label: 'To respondent', value: formatMoney(summary.byParty.respondent) },
                  { label: 'To be sold', value: formatMoney(summary.byParty.sold) },
                  { label: 'Not decided', value: formatMoney(summary.byParty.undecided) },
                ]}
              />
              <p className="text-xs text-[#475467]">
                {summary.equalHalves.payer
                  ? `For equal halves of the marital items already awarded, the ${summary.equalHalves.payer.toLowerCase()} would pay ${formatMoney(summary.equalHalves.amount)}. This is arithmetic only; the court or the parties may divide them differently.`
                  : 'The marital items already awarded are in equal halves.'}
              </p>
            </>
          )}
        </RecordPanel>
      )}

      {/* Tab 2: Support Calculator */}
      {activeTab === 'support' && (
        <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#06244B]">Utah Statutory Child Support Worksheet Model</h2>
              <p className="text-xs text-[#667085]">Reference worksheet estimate. Click Save Monthly Support to persist the figure to the FamilyLawCase record.</p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                onClick={handleSaveSupportToCase}
                disabled={savingCase}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#06244B] text-white rounded-lg text-xs font-semibold hover:bg-[#083366] transition-colors disabled:opacity-60"
              >
                <Save className="w-4 h-4 text-[#A4432B]" />
                {savingCase ? 'Saving...' : 'Save Support to Case'}
              </button>
              <button
                onClick={() => navigate(`/matters/${activeCase.id}`)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D0D5DD] rounded-lg text-xs font-semibold text-[#344054] hover:bg-slate-50 transition-colors"
              >
                <Download className="w-4 h-4 text-[#A4432B]" />
                Open Matter Docs
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 p-4 bg-[#F8F9FC] border border-[#EAECF0] rounded-xl">
            <div>
              <label className="text-xs font-semibold text-[#344054]">Petitioner Gross Monthly Income ($)</label>
              <input
                type="number"
                value={petitionerIncome}
                onChange={(e) => setPetitionerIncome(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 p-2.5 border border-[#D0D5DD] rounded-lg text-sm font-mono font-bold text-[#101828]"
              />
              <span className="text-[11px] text-[#667085] mt-1 block">Share of Combined Income: {(petitionerShare * 100).toFixed(1)}%</span>
            </div>

            <div>
              <label className="text-xs font-semibold text-[#344054]">Respondent Gross Monthly Income ($)</label>
              <input
                type="number"
                value={respondentIncome}
                onChange={(e) => setRespondentIncome(parseFloat(e.target.value) || 0)}
                className="w-full mt-1 p-2.5 border border-[#D0D5DD] rounded-lg text-sm font-mono font-bold text-[#101828]"
              />
              <span className="text-[11px] text-[#667085] mt-1 block">Share of Combined Income: {(respondentShare * 100).toFixed(1)}%</span>
            </div>

            <div>
              <label className="text-xs font-semibold text-[#344054]">Petitioner Overnights per Year (out of 365)</label>
              <input
                type="number"
                value={petitionerOvernights}
                onChange={(e) => setPetitionerOvernights(parseInt(e.target.value) || 0)}
                className="w-full mt-1 p-2.5 border border-[#D0D5DD] rounded-lg text-sm font-mono font-bold text-[#101828]"
              />
              <span className="text-[11px] text-[#667085] mt-1 block">Respondent Overnights: {365 - petitionerOvernights}</span>
            </div>
          </div>

          <div className="p-5 bg-[#06244B] text-white rounded-xl flex flex-col md:flex-row items-center justify-between gap-4">
            <div>
              <span className="text-xs uppercase tracking-wider text-slate-300 font-mono">Calculated Obligation</span>
              <p className="text-2xl font-bold font-serif mt-1">Estimated Monthly Child Support: ${estimatedChildSupport.toLocaleString()}</p>
              <p className="text-xs text-slate-300 mt-0.5">Payable by Respondent to Petitioner plus 50/50 statutory child care and health insurance split.</p>
            </div>
            <div className="text-right">
              <span className="text-xs bg-emerald-500/20 text-emerald-300 px-3 py-1 rounded-full border border-emerald-400 font-mono">
                Reference Worksheet (Verify Current Rates)
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Parenting Plan */}
      {activeTab === 'parenting' && <RecordPanel path={`/case-path/matter/${activeCase.id}/lists/children`} {...FAMILY_CHILDREN} />}

      {/* Tab 4: Safety & QDRO */}
      {activeTab === 'safety_qdro' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-sm space-y-4">
            <div className="flex items-center gap-2 text-[#06244B]">
              <ShieldAlert className="w-5 h-5 text-[#A4432B]" />
              <h2 className="text-lg font-bold">Domestic Injunction & Safety Restrictions</h2>
            </div>
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 leading-relaxed">
              <strong>Utah Rule 109 Injunction:</strong> Both parties restrained from canceling health insurance, encumbering or transferring assets, or changing beneficiaries on insurance policies until final decree.
            </div>
          </div>

          <div className="bg-white border border-[#E4E7EC] rounded-xl p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-[#06244B]">Court Orders &amp; QDRO Decree Tracker ({dbOrders.length})</h2>
                <p className="text-xs text-[#667085]">{activeCase.qdroStatus}</p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setEditingOrderId(null);
                    setOrderForm({ orderTitle: '', orderType: 'Temporary Order', entryDate: '', effectiveDate: '', signedByJudge: '', status: 'Entered', summaryTerms: '' });
                    setShowOrderModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#06244B] text-white rounded-lg text-xs font-semibold hover:bg-[#083366] transition-colors"
                >
                  <Plus className="w-4 h-4 text-[#A4432B]" />
                  Add Court Order
                </button>
                <button
                  onClick={() => navigate(`/matters/${activeCase.id}`)}
                  className="px-3 py-1.5 border border-[#D0D5DD] rounded-lg text-xs font-semibold text-[#344054] hover:bg-slate-50 transition-colors"
                >
                  Open Matter Orders &amp; Docs
                </button>
              </div>
            </div>

            {dbOrders.length === 0 ? (
              <p className="text-xs text-[#667085] py-4 text-center border border-dashed border-[#EAECF0] rounded-lg">
                No domestic relations court orders recorded yet. Click &ldquo;Add Court Order&rdquo; to persist an order.
              </p>
            ) : (
              <div className="overflow-x-auto border border-[#EAECF0] rounded-lg">
                <table className="w-full text-left text-xs text-[#344054]">
                  <thead className="bg-[#F8F9FC] text-[#475467] font-semibold uppercase text-[10px]">
                    <tr>
                      <th className="py-2.5 px-4">Order Title</th>
                      <th className="py-2.5 px-4">Type</th>
                      <th className="py-2.5 px-4">Entry Date</th>
                      <th className="py-2.5 px-4">Judge</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2F4F7]">
                    {dbOrders.map((o) => (
                      <tr key={o.id}>
                        <td className="py-2.5 px-4 font-semibold text-[#101828]">
                          <div>{o.orderTitle}</div>
                          {o.summaryTerms && <div className="text-[11px] font-normal text-[#667085]">{o.summaryTerms}</div>}
                        </td>
                        <td className="py-2.5 px-4">{o.orderType}</td>
                        <td className="py-2.5 px-4 font-mono">{o.entryDate ? String(o.entryDate).split('T')[0] : '—'}</td>
                        <td className="py-2.5 px-4">{o.signedByJudge || '—'}</td>
                        <td className="py-2.5 px-4">
                          <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-semibold">
                            {o.status || 'Entered'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingOrderId(o.id);
                              setOrderForm({
                                orderTitle: o.orderTitle || '',
                                orderType: o.orderType || 'Temporary Order',
                                entryDate: o.entryDate ? String(o.entryDate).split('T')[0] : '',
                                effectiveDate: o.effectiveDate ? String(o.effectiveDate).split('T')[0] : '',
                                signedByJudge: o.signedByJudge || '',
                                status: o.status || 'Entered',
                                summaryTerms: o.summaryTerms || '',
                              });
                              setShowOrderModal(true);
                            }}
                            className="text-xs font-semibold text-[#06244B] hover:underline"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteOrder(o.id)}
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
            )}
          </div>
        </div>
      )}

      {showEditModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-lg w-full p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <h3 className="text-lg font-bold text-[#06244B]">Edit Family Law Case</h3>
              <button onClick={() => setShowEditModal(false)} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleSaveCase} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#344054]">Case Type</label>
                  <input type="text" value={caseForm.caseType} onChange={(e) => setCaseForm({ ...caseForm, caseType: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" required />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Court Docket Number</label>
                  <input type="text" value={caseForm.courtDocketNumber} onChange={(e) => setCaseForm({ ...caseForm, courtDocketNumber: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Marriage Date</label>
                  <input type="date" value={caseForm.marriageDate} onChange={(e) => setCaseForm({ ...caseForm, marriageDate: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Separation Date</label>
                  <input type="date" value={caseForm.separationDate} onChange={(e) => setCaseForm({ ...caseForm, separationDate: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Monthly Child Support ($)</label>
                  <input type="number" step="0.01" value={caseForm.monthlyChildSupport} onChange={(e) => setCaseForm({ ...caseForm, monthlyChildSupport: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Monthly Alimony ($)</label>
                  <input type="number" step="0.01" value={caseForm.monthlyAlimony} onChange={(e) => setCaseForm({ ...caseForm, monthlyAlimony: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Petitioner Gross Monthly Income ($)</label>
                  <input type="number" step="0.01" value={caseForm.petitionerGrossMonthlyIncome} onChange={(e) => setCaseForm({ ...caseForm, petitionerGrossMonthlyIncome: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Petitioner Net Monthly Income ($)</label>
                  <input type="number" step="0.01" value={caseForm.petitionerNetMonthlyIncome} onChange={(e) => setCaseForm({ ...caseForm, petitionerNetMonthlyIncome: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Respondent Gross Monthly Income ($)</label>
                  <input type="number" step="0.01" value={caseForm.respondentGrossMonthlyIncome} onChange={(e) => setCaseForm({ ...caseForm, respondentGrossMonthlyIncome: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Respondent Net Monthly Income ($)</label>
                  <input type="number" step="0.01" value={caseForm.respondentNetMonthlyIncome} onChange={(e) => setCaseForm({ ...caseForm, respondentNetMonthlyIncome: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Mediation Date</label>
                  <input type="date" value={caseForm.mediationDate} onChange={(e) => setCaseForm({ ...caseForm, mediationDate: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Status</label>
                  <input type="text" value={caseForm.status} onChange={(e) => setCaseForm({ ...caseForm, status: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
              </div>
              <div>
                <label className="font-semibold text-[#344054]">Custody Arrangement</label>
                <input type="text" value={caseForm.custodyArrangement} onChange={(e) => setCaseForm({ ...caseForm, custodyArrangement: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
              </div>
              <label className="flex items-center gap-2 font-semibold text-[#344054]">
                <input type="checkbox" checked={caseForm.hasMinorChildren} onChange={(e) => setCaseForm({ ...caseForm, hasMinorChildren: e.target.checked })} />
                Has Minor Children
              </label>
              <div>
                <label className="font-semibold text-[#344054]">Notes</label>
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

      {showOrderModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <h3 className="text-lg font-bold text-[#06244B]">Add Domestic Relations Court Order</h3>
              <button onClick={() => setShowOrderModal(false)} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5" /></button>
            </div>
            <form onSubmit={handleCreateOrder} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-[#344054]">Order Title *</label>
                <input type="text" required value={orderForm.orderTitle} onChange={(e) => setOrderForm({ ...orderForm, orderTitle: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" placeholder="e.g., Stipulated Temporary Custody Order" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#344054]">Order Type</label>
                  <input type="text" value={orderForm.orderType} onChange={(e) => setOrderForm({ ...orderForm, orderType: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Status</label>
                  <input type="text" value={orderForm.status} onChange={(e) => setOrderForm({ ...orderForm, status: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Entry Date</label>
                  <input type="date" value={orderForm.entryDate} onChange={(e) => setOrderForm({ ...orderForm, entryDate: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#344054]">Effective Date</label>
                  <input type="date" value={orderForm.effectiveDate} onChange={(e) => setOrderForm({ ...orderForm, effectiveDate: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
                </div>
              </div>
              <div>
                <label className="font-semibold text-[#344054]">Signed By Judge</label>
                <input type="text" value={orderForm.signedByJudge} onChange={(e) => setOrderForm({ ...orderForm, signedByJudge: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
              </div>
              <div>
                <label className="font-semibold text-[#344054]">Summary Terms</label>
                <textarea rows={2} value={orderForm.summaryTerms} onChange={(e) => setOrderForm({ ...orderForm, summaryTerms: e.target.value })} className="w-full mt-1 p-2 border rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowOrderModal(false)} className="px-3 py-2 border rounded-lg font-semibold">Cancel</button>
                <button type="submit" disabled={savingCase} className="px-4 py-2 bg-[#06244B] text-white rounded-lg font-semibold disabled:opacity-60">
                  {savingCase ? 'Saving...' : 'Save Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

