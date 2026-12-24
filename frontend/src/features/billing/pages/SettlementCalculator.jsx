import React, { useState, useEffect } from 'react';
import {
  Calculator,
  DollarSign,
  Scale,
  Printer,
  Download,
  Plus,
  Trash2,
  FileCheck,
  CheckCircle2,
  ShieldCheck,
  Building,
  User,
  ArrowRight,
  AlertCircle,
  Receipt
} from 'lucide-react';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { useMatters } from '../../../context/MatterContext';
import { useCaseChoice } from '../../../hooks/useCaseChoice';
import { formatCurrency } from '../../../utils/formatCurrency';
import { calculateSettlement, mapMatterExpensesForSettlement, mapMatterLiensForSettlement } from '../../../utils/settlementCalculations';
import { trustService } from '../../../services/trustService';
import { piService } from '../../../services/piService';
import { expenseService } from '../../../services/expenseService';
import { loadSettlementFigures } from '../../../services/settlementFigures';
import { SettlementStatementModal } from '../components/SettlementStatementModal';

export function SettlementCalculator() {
  const { matters } = useMatters();
  const { addToast } = useToast();

  // Expenses, liens and settlements are saved to this matter, so it is never simply the first one in the list.
  const [selectedMatterId, setSelectedMatterId] = useCaseChoice(matters);
  const selectedMatter = matters.find(m => m.id === selectedMatterId) || null;

  // Settlement Inputs
  const [grossSettlement, setGrossSettlement] = useState(0);
  const [feeSelection, setFeeSelection] = useState('33.33'); // '33.33', 'exact_one_third', '40', '25', '50'
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingFigures, setIsLoadingFigures] = useState(false);
  const [figuresError, setFiguresError] = useState('');
  const figuresReady = !isLoadingFigures && !figuresError;
  const feeRateOption = feeSelection === 'exact_one_third' ? 'exact' : 'standard';
  const contingencyPct = feeSelection === 'exact_one_third' ? 33.33 : Number(feeSelection);

  // Dynamic Case Costs
  const [costs, setCosts] = useState([]);
  const [newCostLabel, setNewCostLabel] = useState('');
  const [newCostAmount, setNewCostAmount] = useState('');

  // Dynamic Medical & Subrogation Liens
  const [liens, setLiens] = useState([]);
  const [newLienHolder, setNewLienHolder] = useState('');
  const [newLienOriginal, setNewLienOriginal] = useState('');
  const [newLienNegotiated, setNewLienNegotiated] = useState('');

  const [isStatementModalOpen, setIsStatementModalOpen] = useState(false);

  // Sync saved settlement data when matter selection changes
  useEffect(() => {
    // One matter's figures must not stay on screen, or be saved, under another matter.
    setGrossSettlement(0);
    setCosts([]);
    setLiens([]);
    setFiguresError('');
    setIsLoadingFigures(Boolean(selectedMatter?.id));
    if (!selectedMatter?.id) return;
    let cancelled = false;

    // Use signed fee arrangement from matter if present (e.g. 30%, 33.33%, 40%)
    const signedFee = selectedMatter.contingencyPercentage !== null && selectedMatter.contingencyPercentage !== undefined
      ? Number(selectedMatter.contingencyPercentage)
      : 33.33;
    setFeeSelection(String(signedFee));

    // Parallel fetch: latest saved settlement draft + real posted liens + real posted expenses
    loadSettlementFigures(selectedMatter.id)
      .then(([res, dbLiens, expRes]) => {
        if (cancelled) return;
        const latest = Array.isArray(res) ? res[0]?.versions?.[0] : null;

        // 1. Authoritative itemized posted expenses from billing records
        const rawExpenses = expRes?.expenses || expRes?.data || (Array.isArray(expRes) ? expRes : []);
        const mappedExpenses = mapMatterExpensesForSettlement(rawExpenses);

        // 2. Authoritative approved liens from lien register
        const rawLiens = Array.isArray(dbLiens) ? dbLiens : (dbLiens?.data || []);
        const mappedLiens = mapMatterLiensForSettlement(rawLiens, 'Medical Provider');

        // Populate itemized costs: prefer database posted expenses over collapsed draft summary
        if (mappedExpenses.length > 0) {
          setCosts(mappedExpenses);
        } else if (latest) {
          const savedCosts = Number(latest.totalLitigationCosts ?? 0);
          setCosts(savedCosts > 0 ? [{ id: 'saved-cost', label: 'Itemized Case Costs', description: 'Itemized Case Costs', amount: savedCosts }] : []);
        } else {
          setCosts([]);
        }

        // Populate itemized liens: prefer database approved liens (with live negotiated payoff) over draft summary
        if (mappedLiens.length > 0) {
          setLiens(mappedLiens);
        } else if (latest) {
          const savedLiens = Number(latest.totalMedicalLiens ?? 0);
          setLiens(savedLiens > 0 ? [{ id: 'saved-lien', holder: 'Healthcare Liens', originalAmount: savedLiens, negotiatedAmount: savedLiens, amount: savedLiens }] : []);
        } else {
          setLiens([]);
        }

        if (latest) {
          const savedGross = Number(latest.grossSettlementAmount ?? 0);
          const savedPct = Number(latest.contingencyFeePercentage ?? signedFee);
          const isExact = Boolean(latest.notes?.includes('1/3 (Exact)')) || latest.feeBasis === 'EXACT_ONE_THIRD';
          setGrossSettlement(savedGross > 0 ? savedGross : 0);
          setFeeSelection(isExact ? 'exact_one_third' : String(savedPct));
        } else {
          setGrossSettlement(0);
          setFeeSelection(String(signedFee));
        }
      })
      .catch((err) => {
        if (!cancelled) setFiguresError(err.message);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingFigures(false);
      });
    return () => { cancelled = true; };
  }, [selectedMatter?.id, selectedMatter?.contingencyPercentage]);

  // Math (integer-cent precision, distinguishing 33.33% from exact 1/3)
  const {
    contingencyFeeAmount: attorneyFee,
    totalCaseExpenses: totalCosts,
    totalMedicalLiens: totalLiens,
    netClientProceeds: netClientPayout,
    feeRateDisplay,
    feePercentageForStorage,
    feeBasis,
  } = calculateSettlement({
    grossRecovery: grossSettlement,
    feeRate: contingencyPct,
    feeRateOption,
    caseExpenses: costs,
    medicalLiens: liens,
  });
  const totalDeductions = attorneyFee + totalCosts + totalLiens;

  // Handlers for adding/removing items (persists to DB when a matter is selected)
  const handleAddCost = async (e) => {
    e.preventDefault();
    const desc = newCostLabel.trim();
    const amt = Number(newCostAmount);
    if (!desc || !Number.isFinite(amt) || amt <= 0) return;
    if (selectedMatter?.id) {
      try {
        const created = await expenseService.createExpense({
          matterId: selectedMatter.id,
          date: new Date().toISOString().split('T')[0],
          category: desc,
          amount: amt,
          vendorName: desc,
          isBillable: true,
        });
        const label = created?.vendorName ? `${created.category || desc}: ${created.vendorName}` : desc;
        setCosts((prev) => [
          ...prev,
          { id: created?.id || `c-${Date.now()}`, label, description: label, amount: Number(created?.amount ?? amt), status: created?.status || 'Unbilled' },
        ]);
        setNewCostLabel('');
        setNewCostAmount('');
        addToast('Case expense saved to Billing and added to settlement.', 'success');
      } catch (err) {
        addToast(err?.response?.data?.message || err?.message || 'Failed to save expense to Billing.', 'error');
      }
      return;
    }
    setCosts((prev) => [
      ...prev,
      { id: `c-${Date.now()}`, label: desc, description: desc, amount: amt },
    ]);
    setNewCostLabel('');
    setNewCostAmount('');
    addToast('Litigation disbursement expense added.', 'success');
  };

  const handleRemoveCost = async (id) => {
    if (id && !String(id).startsWith('saved-') && !String(id).startsWith('c-') && selectedMatter?.id) {
      try {
        await expenseService.deleteExpense(id);
      } catch (err) {
        addToast(err?.response?.data?.message || err?.message || 'Could not remove expense from Billing.', 'error');
        return;
      }
    }
    setCosts((prev) => prev.filter((c) => c.id !== id));
  };

  const handleAddLien = async (e) => {
    e.preventDefault();
    const holder = newLienHolder.trim();
    if (!holder || newLienNegotiated === '') return;
    const negAmt = Number(newLienNegotiated);
    const origAmt = Number(newLienOriginal || newLienNegotiated);
    if (!Number.isFinite(negAmt) || negAmt < 0) return;

    if (selectedMatter?.id) {
      try {
        const created = await piService.createLien(selectedMatter.id, {
          lienholderName: holder,
          assertedAmount: origAmt,
          verifiedAmount: origAmt,
          negotiatedAmount: negAmt,
          finalPayoffAmount: negAmt,
          status: 'Written Payoff Confirmed',
        });
        setLiens((prev) => [
          ...prev,
          {
            id: created?.id || `l-${Date.now()}`,
            holder: created?.lienholderName || holder,
            originalAmount: Number(created?.assertedAmount ?? origAmt),
            negotiatedAmount: Number(created?.finalPayoffAmount ?? created?.negotiatedAmount ?? negAmt),
            amount: Number(created?.finalPayoffAmount ?? created?.negotiatedAmount ?? negAmt),
            status: created?.status || 'Written Payoff Confirmed',
          },
        ]);
        setNewLienHolder('');
        setNewLienOriginal('');
        setNewLienNegotiated('');
        addToast('Third-party lien saved to Lien Register.', 'success');
      } catch (err) {
        addToast(err?.response?.data?.message || err?.message || 'Failed to save lien to Lien Register.', 'error');
      }
      return;
    }

    setLiens((prev) => [
      ...prev,
      {
        id: `l-${Date.now()}`,
        holder,
        originalAmount: origAmt,
        negotiatedAmount: negAmt,
        amount: negAmt,
      },
    ]);
    setNewLienHolder('');
    setNewLienOriginal('');
    setNewLienNegotiated('');
    addToast('Third-party lien record added.', 'success');
  };

  const handleRemoveLien = async (id) => {
    if (id && !String(id).startsWith('saved-') && !String(id).startsWith('l-') && selectedMatter?.id) {
      try {
        await piService.updateLien(selectedMatter.id, id, { status: 'EXCLUDED' });
      } catch (err) {
        addToast(err?.response?.data?.message || err?.message || 'Could not exclude lien in Lien Register.', 'error');
        return;
      }
    }
    setLiens((prev) => prev.filter((l) => l.id !== id));
  };

  const handleSaveSettlement = async () => {
    if (isSaving || !figuresReady) return;
    if (!selectedMatter?.id) {
      addToast('Choose the matter this settlement belongs to first.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      // Persist settlement breakdown via authoritative PI Settlement API (without modifying trust ledger)
      await piService.createSettlement(selectedMatter.id, {
        settlementTitle: `Settlement Disbursement - ${selectedMatter.title || 'Personal Injury Claim'}`,
        grossSettlementAmount: grossSettlement,
        contingencyFeePercentage: feePercentageForStorage,
        feeBasis,
        calculatedAttorneyFee: attorneyFee,
        totalLitigationCosts: totalCosts,
        totalMedicalLiens: totalLiens,
        otherDeductions: 0,
        netClientRecovery: netClientPayout,
        notes: feeRateOption === 'exact' ? 'Fee Basis: 1/3 (Exact)' : `Fee Basis: ${feeRateDisplay}`,
      });

      // Generate & auto-download Closing Statement CSV
      const timestamp = new Date().toISOString().split('T')[0];
      const matterNum = selectedMatter?.matterNumber || 'PI-Matter';

      const csvLines = [
        `"HEUGLY & BLUDWORTH, PLLC - SETTLEMENT CLOSING STATEMENT & DISBURSEMENT SHEET"`,
        `"Matter Caption:","${(selectedMatter?.title || 'Personal Injury Claim').replace(/"/g, '""')}"`,
        `"Matter Number:","${matterNum}"`,
        `"Date of Disbursement:","${timestamp}"`,
        `"Compliance:","Utah Rule of Professional Conduct 1.5(c)"`,
        `""`,
        `"Item Category","Description / Payee","Amount ($)","Percentage / Calculation Basis"`,
        `"Gross Settlement Recovery","Policy Limits / Defense Award Settlement","${grossSettlement.toFixed(2)}","100.00%"`,
        `"Attorney Contingency Fee","Heugly & Bludworth PLLC (Operating Transfer)","-${attorneyFee.toFixed(2)}","${feeRateDisplay} Contingency"`,
        `"Itemized Case Costs","Litigation Expenses & Expert Reports Reimbursed to Firm","-${totalCosts.toFixed(2)}","Itemized Hard Costs"`,
        ...costs.map(c => {
          const desc = (c.label || c.description || 'Cost Item').replace(/"/g, '""');
          const amt = typeof c.amount === 'number' ? c.amount.toFixed(2) : Number(c.amount || 0).toFixed(2);
          return `"  - Cost Item","${desc}","-${amt}","Reimbursement"`;
        }),
        `"Resolved Healthcare Liens","Subrogation / Medical Provider Liens Withheld","-${totalLiens.toFixed(2)}","Negotiated Balance"`,
        ...liens.map(l => {
          const holder = (l.holder || l.name || 'Lien Holder').replace(/"/g, '""');
          const orig = Number(l.originalAmount || l.amount || 0).toFixed(2);
          const neg = Number(l.negotiatedAmount || l.amount || 0).toFixed(2);
          return `"  - Lien Holder","${holder} (Original: $${orig})","-${neg}","Final Negotiated"`;
        }),
        `""`,
        `"NET CLIENT PROCEEDS DISBURSED","Payable to Client Escrow / Trust Check","${netClientPayout.toFixed(2)}","Net Settlement Proceeds"`
      ];

      const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Settlement_Closing_Statement_${matterNum}_${timestamp}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      addToast(
        `Settlement breakdown of ${formatCurrency(grossSettlement)} saved to database and Closing Statement downloaded.`,
        'success'
      );
    } catch (err) {
      console.error('Failed to save settlement:', err);
      addToast(err?.response?.data?.message || err?.message || 'Failed to save settlement.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Compliance Notice Banner */}
      <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-emerald-950">
        <div className="flex items-start sm:items-center gap-2 min-w-0">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5 sm:mt-0" />
          <span>
            <strong>Contingency Settlement Calculator (Utah Rule of Professional Conduct 1.5(c)):</strong> Automatic itemization of attorney fees, reimbursed litigation costs, and third-party healthcare subrogation liens. Produces client-ready closing statements.
          </span>
        </div>
      </div>

      <PageHeader
        title="Settlement &amp; Recovery Disbursement Calculator"
        subtitle="Gross recovery calculations, attorney fee withholdings, itemized case costs, medical liens, and net client proceeds."
        breadcrumbs={[
          { label: 'Billing & Accounting', to: '/billing' },
          { label: 'Settlement Calculator' }
        ]}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={Printer}
              onClick={() => setIsStatementModalOpen(true)}
              disabled={!figuresReady}
            >
              Print Closing Statement
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={CheckCircle2}
              onClick={handleSaveSettlement}
              disabled={isSaving || !figuresReady}
            >
              {isSaving ? 'Saving...' : 'Save Closing Statement'}
            </Button>
          </div>
        }
      />

      {figuresError && (
        <div role="alert" className="flex items-start gap-2 p-3 rounded border border-red-300 bg-red-50 text-xs text-[#B42318]">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{figuresError} Saving and the closing statement are turned off.</span>
        </div>
      )}

      {/* Target Matter Selection */}
      <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <label className="text-xs font-bold text-[#667085] uppercase block mb-1">
            Linked Legal Matter Docket
          </label>
          <select
            value={selectedMatterId}
            onChange={(e) => setSelectedMatterId(e.target.value)}
            className="w-full text-xs font-semibold text-[#06244B] border border-[#D9D6CF] rounded p-2 bg-slate-50"
          >
            <option value="">Choose a matter…</option>
            {matters.map(m => (
              <option key={m.id} value={m.id}>
                {m.matterNumber} — {m.title} ({m.clientName})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-6 shrink-0 text-xs text-[#667085] xl:border-l xl:border-[#EAECF0] xl:pl-6">
          <div>
            <span className="block text-[10px] uppercase font-bold text-[#667085]">Practice Group</span>
            <span className="font-semibold text-[#06244B] whitespace-nowrap">{selectedMatter?.practiceAreaName || '—'}</span>
          </div>
          <div>
            <span className="block text-[10px] uppercase font-bold text-[#667085]">Lead Counsel</span>
            <span className="font-semibold text-[#06244B] whitespace-nowrap">{selectedMatter?.responsibleAttorneyName || '—'}</span>
          </div>
        </div>
      </div>

      {/* Primary Settlement Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm">
          <span className="text-xs text-[#667085] uppercase font-bold block">1. Gross Recovery</span>
          <span className="text-2xl font-bold font-serif text-[#06244B] mt-1 block">
            {formatCurrency(grossSettlement)}
          </span>
          <span className="text-[11px] text-emerald-700 font-medium">Policy Limits / Defense Award</span>
        </div>

        <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm">
          <span className="text-xs text-[#667085] uppercase font-bold block">2. Attorney Fee ({feeRateDisplay})</span>
          <span className="text-2xl font-bold font-serif text-[#A4432B] mt-1 block">
            {formatCurrency(attorneyFee)}
          </span>
          <span className="text-[11px] text-[#667085]">Transferred to Operating Account</span>
        </div>

        <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm">
          <span className="text-xs text-[#667085] uppercase font-bold block">3. Costs &amp; Liens Withheld</span>
          <span className="text-2xl font-bold font-serif text-rose-700 mt-1 block">
            {figuresReady ? formatCurrency(totalCosts + totalLiens) : isLoadingFigures ? 'Loading…' : 'Not available'}
          </span>
          <span className="text-[11px] text-[#667085]">{figuresReady ? `Costs: ${formatCurrency(totalCosts)} • Liens: ${formatCurrency(totalLiens)}` : 'Saved costs and liens'}</span>
        </div>

        <div className="bg-emerald-50 p-4 rounded-lg border border-emerald-300 shadow-sm">
          <span className="text-xs text-emerald-900 uppercase font-bold block">4. Net Client Proceeds</span>
          <span className="text-2xl font-bold font-serif text-emerald-800 mt-1 block">
            {figuresReady ? formatCurrency(netClientPayout) : isLoadingFigures ? 'Loading…' : 'Not available'}
          </span>
          {figuresReady && <span className="text-[11px] text-emerald-700 font-semibold">Ready for Client Disbursement Check</span>}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Columns: Settlement Formula & Line Items */}
        <div className="lg:col-span-2 space-y-6">
          {/* Recovery & Fee Setup Card */}
          <div className="bg-white p-5 rounded-lg border border-[#D9D6CF] shadow-sm space-y-4">
            <h3 className="font-bold text-sm text-[#06244B] border-b border-[#D9D6CF] pb-2 flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-[#A4432B]" />
              Gross Recovery &amp; Contingency Structure
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
                  Gross Settlement Amount ($)
                </label>
                <input
                  type="number"
                  value={grossSettlement}
                  onChange={(e) => setGrossSettlement(Number(e.target.value))}
                  className="w-full text-sm font-bold p-2.5 rounded border border-[#D9D6CF] focus:outline-none focus:border-[#06244B] bg-slate-50 text-[#06244B]"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
                  Contingency Fee Arrangement
                </label>
                <div className="flex items-center gap-2 min-w-0">
                  <div className="relative shrink-0 w-24">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      value={feeSelection === 'exact_one_third' ? '33.33' : feeSelection}
                      onChange={(e) => setFeeSelection(e.target.value)}
                      placeholder="e.g. 30"
                      className="w-full text-xs font-bold p-2.5 pr-6 rounded border border-[#D9D6CF] focus:outline-none focus:border-[#06244B] bg-slate-50"
                    />
                    <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">%</span>
                  </div>
                  <select
                    value={['25', '30', '33.33', 'exact_one_third', '40', '50'].includes(feeSelection) ? feeSelection : 'custom'}
                    onChange={(e) => {
                      if (e.target.value !== 'custom') setFeeSelection(e.target.value);
                    }}
                    className="flex-1 min-w-0 text-xs font-semibold p-2.5 rounded border border-[#D9D6CF] focus:outline-none focus:border-[#06244B] bg-slate-50 truncate"
                  >
                    <option value="custom">Custom Fee %</option>
                    <option value="30">30.00% (Signed Client Agreement)</option>
                    <option value="33.33">33.33% (Standard Pre-Trial Settlement)</option>
                    <option value="exact_one_third">1/3 Exact (One-Third Pre-Trial)</option>
                    <option value="40">40.00% (Post-Complaint / Trial Setting)</option>
                    <option value="25">25.00% (Minor Settlement / Early Compromise)</option>
                    <option value="50">50.00% (Appellate Review)</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Itemized Reimbursable Costs */}
          <div className="bg-white p-5 rounded-lg border border-[#D9D6CF] shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-[#D9D6CF] pb-2">
              <h3 className="font-bold text-sm text-[#06244B] flex items-center gap-2">
                <Receipt className="w-4 h-4 text-[#A4432B]" />
                Itemized Litigation Costs Reimbursed to Firm
              </h3>
              <span className="text-xs font-bold text-[#06244B]">Subtotal: {formatCurrency(totalCosts)}</span>
            </div>

            <div className="space-y-2">
              {costs.length === 0 ? (
                <div className="p-4 text-center text-xs text-[#667085] bg-slate-50 rounded border border-dashed border-[#D9D6CF]">
                  No litigation costs itemized yet. Add case expenses using the form below.
                </div>
              ) : (
                costs.map(c => (
                  <div key={c.id} className="p-2.5 rounded bg-slate-50 border border-[#D9D6CF]/60 flex items-center justify-between text-xs">
                    <span className="font-medium text-[#202A35]">{c.label}</span>
                    <div className="flex items-center gap-3">
                      <span className="font-bold text-[#06244B]">{formatCurrency(c.amount)}</span>
                      <button
                        onClick={() => handleRemoveCost(c.id)}
                        className="text-slate-400 hover:text-rose-600 transition-colors"
                        title="Remove line item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Add Cost Form */}
            <form onSubmit={handleAddCost} className="pt-2 flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                placeholder="Description (e.g. Expert Deposition Fee, Mediation Surcharge)"
                value={newCostLabel}
                onChange={(e) => setNewCostLabel(e.target.value)}
                className="flex-1 text-xs p-2 rounded border border-[#D9D6CF]"
              />
              <input
                type="number"
                placeholder="Amount ($)"
                value={newCostAmount}
                onChange={(e) => setNewCostAmount(e.target.value)}
                className="w-full sm:w-28 text-xs p-2 rounded border border-[#D9D6CF]"
              />
              <Button size="sm" variant="outline" type="submit" icon={Plus}>
                Add Cost
              </Button>
            </form>
          </div>

          {/* Third-Party & Medical Liens */}
          <div className="bg-white p-5 rounded-lg border border-[#D9D6CF] shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-[#D9D6CF] pb-2">
              <h3 className="font-bold text-sm text-[#06244B] flex items-center gap-2">
                <Scale className="w-4 h-4 text-[#A4432B]" />
                Healthcare &amp; Subrogation Liens (Paid Directly)
              </h3>
              <span className="text-xs font-bold text-rose-700">Subtotal: {formatCurrency(totalLiens)}</span>
            </div>

            <div className="space-y-2">
              {liens.length === 0 ? (
                <div className="p-4 text-center text-xs text-[#667085] bg-slate-50 rounded border border-dashed border-[#D9D6CF]">
                  No healthcare or subrogation liens recorded yet. Add asserted liens using the form below.
                </div>
              ) : (
                liens.map(l => (
                  <div key={l.id} className="p-2.5 rounded bg-slate-50 border border-[#D9D6CF]/60 flex items-center justify-between text-xs">
                    <div>
                      <span className="font-medium text-[#202A35] block">{l.holder}</span>
                      <span className="text-[10px] text-[#667085]">
                        Asserted: {formatCurrency(l.originalAmount)} • Savings: {formatCurrency(l.originalAmount - l.negotiatedAmount)}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-bold text-rose-700">{formatCurrency(l.negotiatedAmount)}</span>
                      <button
                        onClick={() => handleRemoveLien(l.id)}
                        className="text-slate-400 hover:text-rose-600 transition-colors"
                        title="Remove lien"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Add Lien Form */}
            <form onSubmit={handleAddLien} className="pt-2 flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                placeholder="Lienholder (e.g. IHC Hospital, Medicare, Optum)"
                value={newLienHolder}
                onChange={(e) => setNewLienHolder(e.target.value)}
                className="flex-1 text-xs p-2 rounded border border-[#D9D6CF]"
              />
              <input
                type="number"
                placeholder="Original ($)"
                value={newLienOriginal}
                onChange={(e) => setNewLienOriginal(e.target.value)}
                className="w-24 text-xs p-2 rounded border border-[#D9D6CF]"
              />
              <input
                type="number"
                placeholder="Negotiated ($)"
                value={newLienNegotiated}
                onChange={(e) => setNewLienNegotiated(e.target.value)}
                className="w-28 text-xs p-2 rounded border border-[#D9D6CF]"
              />
              <Button size="sm" variant="outline" type="submit" icon={Plus}>
                Add Lien
              </Button>
            </form>
          </div>
        </div>

        {/* Right Column: Complete Summary & Disbursement Slip */}
        <div className="space-y-6">
          <div className="bg-[#FAF8F5] p-5 rounded-lg border border-[#D9D6CF] shadow-sm space-y-4">
            <h3 className="font-serif font-bold text-base text-[#06244B] border-b border-[#D9D6CF] pb-2">
              Settlement Closing Slip
            </h3>

            <div className="space-y-2.5 text-xs text-[#202A35]">
              <div className="flex justify-between font-bold text-[#06244B]">
                <span>Gross Settlement Proceeds:</span>
                <span className="font-mono text-sm">{formatCurrency(grossSettlement)}</span>
              </div>

              <div className="pt-2 border-t border-slate-200 space-y-1.5 text-[#667085]">
                <div className="flex justify-between">
                  <span>(-) Attorney Fee ({feeRateDisplay}):</span>
                  <span className="font-mono text-rose-700">-{formatCurrency(attorneyFee)}</span>
                </div>
                <div className="flex justify-between">
                  <span>(-) Itemized Case Costs:</span>
                  <span className="font-mono text-rose-700">{figuresReady ? `-${formatCurrency(totalCosts)}` : '—'}</span>
                </div>
                <div className="flex justify-between">
                  <span>(-) Negotiated Medical Liens:</span>
                  <span className="font-mono text-rose-700">{figuresReady ? `-${formatCurrency(totalLiens)}` : '—'}</span>
                </div>
              </div>

              <div className="pt-3 border-t-2 border-[#D9D6CF] flex justify-between items-center text-emerald-900 font-bold">
                <span className="uppercase tracking-wider text-[11px]">Net Client Payout:</span>
                <span className="font-mono text-lg text-emerald-800">
                  {figuresReady ? formatCurrency(netClientPayout) : '—'}
                </span>
              </div>
            </div>

            <div className="pt-3 border-t border-[#D9D6CF] space-y-2">
              <Button
                variant="primary"
                className="w-full justify-center"
                icon={Printer}
                onClick={() => setIsStatementModalOpen(true)}
                disabled={!figuresReady}
              >
                View Printable Statement
              </Button>
              <Button
                variant="outline"
                className="w-full justify-center"
                icon={CheckCircle2}
                onClick={handleSaveSettlement}
                disabled={isSaving || !figuresReady}
              >
                {isSaving ? 'Saving Settlement Draft...' : 'Save Settlement Draft'}
              </Button>
            </div>

            <p className="text-[10px] text-[#667085] text-center italic">
              Written contingency settlement disclosure pursuant to signed fee agreement and counsel review.
            </p>
          </div>
        </div>
      </div>

      {/* Printable Modal */}
      <SettlementStatementModal
        isOpen={isStatementModalOpen}
        onClose={() => setIsStatementModalOpen(false)}
        matterTitle={selectedMatter?.title}
        matter={selectedMatter}
        settlementData={{
          grossSettlement,
          feeSelection,
          feeRateOption,
          contingencyPct,
          costs,
          liens,
        }}
      />
    </div>
  );
}

