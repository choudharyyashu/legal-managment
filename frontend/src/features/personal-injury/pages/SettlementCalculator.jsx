import React, { useState, useEffect } from 'react';
import {
  DollarSign,
  Printer,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  FileText,
  PieChart,
  Percent,
  TrendingUp,
  Scale,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { PINavigationHeader } from '../components/PINavigationHeader';
import { ClosingStatementModal } from '../components/ClosingStatementModal';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { formatCurrency } from '../../../utils/formatCurrency';
import { calculateSettlement, mapMatterExpensesForSettlement, mapMatterLiensForSettlement } from '../../../utils/settlementCalculations';
import { useToast } from '../../../components/ui/Toast';
import { useMatters } from '../../../context/MatterContext';
import { matchesPracticeArea } from '../../../data/practiceAreas';
import { piService } from '../../../services/piService';
import { expenseService } from '../../../services/expenseService';
import { loadSettlementFigures } from '../../../services/settlementFigures';
import { localDay } from '../../../utils/formatDate';

export function SettlementCalculator() {
  const { addToast } = useToast();
  const { matters, activeMatter, setActiveMatter } = useMatters();
  const cases = React.useMemo(() => {
    return (matters || []).filter(
      (m) =>
        matchesPracticeArea(m.practiceAreaId, 'pa-pi') ||
        m.practiceArea?.code === 'PI' ||
        m.practiceAreaName?.toLowerCase().includes('personal injury') ||
        m.matterNumber?.toUpperCase().includes('-PI-')
    );
  }, [matters]);
  const [activeCaseId, setActiveCaseId] = useState(() => activeMatter?.id || cases[0]?.id || 'ALL');

  const [grossRecovery, setGrossRecovery] = useState(() => Number(activeMatter?.budget) || 0);
  const [feeRate, setFeeRate] = useState(() => Number(activeMatter?.contingencyPercentage) || 33.33);
  const [feeRateOption, setFeeRateOption] = useState('standard'); // 'standard' or 'exact'
  const [caseExpenses, setCaseExpenses] = useState([]);
  const [medicalLiens, setMedicalLiens] = useState([]);
  const [otherDeductions, setOtherDeductions] = useState([]);

  const [newExpenseDesc, setNewExpenseDesc] = useState('');
  const [newExpenseAmt, setNewExpenseAmt] = useState('');
  const [newLienHolder, setNewLienHolder] = useState('');
  const [newLienOriginal, setNewLienOriginal] = useState('');
  const [newLienPayoff, setNewLienPayoff] = useState('');
  const [newOtherDesc, setNewOtherDesc] = useState('');
  const [newOtherAmt, setNewOtherAmt] = useState('');

  const [isClosingModalOpen, setIsClosingModalOpen] = useState(false);
  const [isExecuteModalOpen, setIsExecuteModalOpen] = useState(false);
  const [isRecoveryModalOpen, setIsRecoveryModalOpen] = useState(false);
  const [payer, setPayer] = useState('');
  const [executeForm, setExecuteForm] = useState({
    clientApprovalDate: '',
    clientApprovalEvidence: '',
    signedClosingStatementDocId: '',
    clientAdvancePayee: '',
    otherDeductionsPayee: '',
    holdbackReason: '',
  });
  // Deposits already on the trust ledger. Staff say which are this settlement's money, so it is not deposited twice.
  const [depositOptions, setDepositOptions] = useState(null);
  const [depositChoice, setDepositChoice] = useState([]);
  const [noneIsSettlement, setNoneIsSettlement] = useState(false);
  const askForDeposits = (deposits) => {
    setDepositOptions(deposits);
    setDepositChoice([]);
    setNoneIsSettlement(false);
  };
  const [isSaving, setIsSaving] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [activeSettlementVersionNumber, setActiveSettlementVersionNumber] = useState(null);
  const [activeSettlementVersionId, setActiveSettlementVersionId] = useState(null);
  const [executedRecord, setExecutedRecord] = useState(null);
  const [savedSignature, setSavedSignature] = useState('');
  const [loadedCaseId, setLoadedCaseId] = useState(null);
  const [figuresError, setFiguresError] = useState('');

  // Sync activeCaseId when global activeMatter changes
  useEffect(() => {
    if (activeMatter?.id && activeMatter.id !== activeCaseId) {
      setActiveCaseId(activeMatter.id);
      if (activeMatter.budget) setGrossRecovery(Number(activeMatter.budget));
      if (activeMatter.contingencyPercentage) {
        setFeeRate(Number(activeMatter.contingencyPercentage));
        setFeeRateOption('standard');
      }
    }
  }, [activeMatter]);

  // On a fresh page load the matters list is still empty, so the initial selection falls back to 'ALL'
  // and the calculator showed $0. Once PI matters arrive, pick the active/first one unless the user chose 'ALL'.
  const userChoseAllRef = React.useRef(false);
  useEffect(() => {
    if (activeCaseId !== 'ALL' || userChoseAllRef.current || cases.length === 0) return;
    const preferred = cases.find((c) => c.id === activeMatter?.id) || cases[0];
    setActiveCaseId(preferred.id);
  }, [cases, activeCaseId, activeMatter?.id]);

  const handleCaseChange = (newCaseId) => {
    userChoseAllRef.current = newCaseId === 'ALL';
    setActiveCaseId(newCaseId);
    if (newCaseId && newCaseId !== 'ALL') {
      setActiveMatter(newCaseId);
    } else {
      // No matter is chosen, so no matter's figures stay on the screen.
      setGrossRecovery(0);
      setCaseExpenses([]);
      setMedicalLiens([]);
      setOtherDeductions([]);
      setActiveSettlementVersionNumber(null);
      setActiveSettlementVersionId(null);
      setExecutedRecord(null);
    }
  };

  // Sync when case changes & reload latest saved settlement calculation or matter liens
  useEffect(() => {
    let cancelled = false;
    setLoadedCaseId(null);
    setFiguresError('');
    const selected = cases.find(c => c.id === activeCaseId);
    const signedFee = selected?.contingencyPercentage !== null && selected?.contingencyPercentage !== undefined
      ? Number(selected.contingencyPercentage)
      : 33.33;

    if (selected) {
      setGrossRecovery(Number(selected.budget) || 0);
      setFeeRate(signedFee);
      setFeeRateOption('standard');
    }

    if (!activeCaseId || activeCaseId === 'ALL') {
      return () => { cancelled = true; };
    }

    loadSettlementFigures(activeCaseId)
      .then(([settlements, dbLiens, expRes]) => {
        if (cancelled) return;
        const latestVersion = Array.isArray(settlements) ? settlements[0]?.versions?.[0] : null;

        // 1. Authoritative itemized posted expenses from billing records (excludes DRAFT/VOID/REIMBURSED)
        const rawExpenses = expRes?.expenses || expRes?.data || (Array.isArray(expRes) ? expRes : []);
        const mappedExpenses = mapMatterExpensesForSettlement(rawExpenses);

        // 2. Authoritative approved liens from lien register (negotiated -> final -> amount -> verified -> asserted -> original)
        const rawLiens = Array.isArray(dbLiens) ? dbLiens : (dbLiens?.data || []);
        const mappedLiens = mapMatterLiensForSettlement(rawLiens, 'Medical Provider');

        // Populate itemized costs: prefer database posted expenses over draft summary
        if (mappedExpenses.length > 0) {
          setCaseExpenses(mappedExpenses);
        } else if (latestVersion) {
          const savedCosts = Number(latestVersion.totalLitigationCosts ?? 0);
          setCaseExpenses(savedCosts > 0 ? [{ id: 'saved-cost', description: 'Saved Litigation Costs', label: 'Saved Litigation Costs', amount: savedCosts }] : []);
        } else {
          setCaseExpenses([]);
        }

        // Populate itemized liens: prefer database approved liens (with live negotiated payoff) over draft summary
        if (mappedLiens.length > 0) {
          setMedicalLiens(mappedLiens);
        } else if (latestVersion) {
          const savedLiens = Number(latestVersion.totalMedicalLiens ?? 0);
          setMedicalLiens(savedLiens > 0 ? [{ id: 'saved-lien', holder: 'Saved Medical Liens', amount: savedLiens, negotiatedAmount: savedLiens }] : []);
        } else {
          setMedicalLiens([]);
        }

        if (latestVersion) {
          setActiveSettlementVersionNumber(latestVersion.versionNumber ?? null);
          setActiveSettlementVersionId(latestVersion.id ?? null);
          setExecutedRecord(latestVersion.executionRecord || null);
          const savedGross = Number(latestVersion.grossSettlementAmount ?? 0);
          const savedPct = Number(latestVersion.contingencyFeePercentage ?? signedFee);
          const savedFee = Number(latestVersion.calculatedAttorneyFee ?? 0);
          const exactThirdFee = Math.round((Math.round(savedGross * 100)) / 3) / 100;
          const pctFee = Math.round(Math.round(savedGross * 100) * savedPct / 100) / 100;
          const isExact =
            Boolean(latestVersion.notes?.includes('1/3 (Exact)')) ||
            (savedGross > 0 &&
              Math.abs(savedPct - 33.33) < 0.005 &&
              Math.abs(savedFee - exactThirdFee) < 0.005 &&
              Math.abs(savedFee - pctFee) >= 0.01);

          if (savedGross > 0) setGrossRecovery(savedGross);
          setFeeRate(savedPct);
          setFeeRateOption(isExact ? 'exact' : 'standard');

          const savedAdvances = Number(latestVersion.totalClientAdvances ?? 0);
          const savedOtherOnly = Number(latestVersion.otherDeductions ?? 0);
          const loadedOtherItems = [];
          if (savedAdvances > 0) loadedOtherItems.push({ description: 'Client Advance', isAdvance: true, amount: savedAdvances });
          if (savedOtherOnly > 0) loadedOtherItems.push({ description: 'Other Deduction', isAdvance: false, amount: savedOtherOnly });
          setOtherDeductions(loadedOtherItems);
          const loadedGross = savedGross > 0 ? savedGross : (Number(selected?.budget) || 0);
          const loadedCalc = calculateSettlement({
            grossRecovery: loadedGross,
            feeRate: savedPct,
            feeRateOption: isExact ? 'exact' : 'standard',
            caseExpenses: mappedExpenses.length > 0 ? mappedExpenses : (Number(latestVersion.totalLitigationCosts ?? 0) > 0 ? [{ amount: Number(latestVersion.totalLitigationCosts) }] : []),
            medicalLiens: mappedLiens.length > 0 ? mappedLiens : (Number(latestVersion.totalMedicalLiens ?? 0) > 0 ? [{ amount: Number(latestVersion.totalMedicalLiens) }] : []),
            clientAdvances: savedAdvances > 0 ? [{ amount: savedAdvances }] : [],
            otherDeductions: savedOtherOnly > 0 ? [{ amount: savedOtherOnly }] : [],
          });
          setSavedSignature(JSON.stringify({
            activeCaseId,
            gross: loadedCalc.numericGross,
            fee: loadedCalc.contingencyFeeAmount,
            expenses: loadedCalc.totalCaseExpenses,
            liens: loadedCalc.totalMedicalLiens,
            other: loadedCalc.totalClientAdvances + loadedCalc.totalOtherDeductions,
          }));
        } else {
          setSavedSignature('');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        // Another matter's costs, liens and saved version must not stay under this one.
        setCaseExpenses([]);
        setMedicalLiens([]);
        setOtherDeductions([]);
        setActiveSettlementVersionNumber(null);
        setActiveSettlementVersionId(null);
        setExecutedRecord(null);
        setSavedSignature('');
        setFiguresError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoadedCaseId(activeCaseId);
      });

    return () => { cancelled = true; };
  }, [activeCaseId, cases.length]);

  // Dynamic Calculations (exact cent-level precision, distinguishing 33.33% from exact 1/3):
  const advanceDeductionsList = otherDeductions.filter((d) => d.isAdvance);
  const nonAdvanceDeductionsList = otherDeductions.filter((d) => !d.isAdvance);

  const {
    numericGross,
    contingencyFeeAmount,
    totalCaseExpenses,
    totalMedicalLiens,
    totalClientAdvances,
    totalOtherDeductions,
    netClientProceeds,
    feeRateDisplay,
    feePercentageForStorage,
    feeBasis,
  } = calculateSettlement({
    grossRecovery,
    feeRate,
    feeRateOption,
    caseExpenses,
    medicalLiens,
    clientAdvances: advanceDeductionsList,
    otherDeductions: nonAdvanceDeductionsList,
  });

  const combinedOtherAndAdvances = totalClientAdvances + totalOtherDeductions;
  const clientSharePercentage = numericGross > 0 ? (netClientProceeds / numericGross) * 100 : 0;
  const attorneySharePercentage = numericGross > 0 ? (contingencyFeeAmount / numericGross) * 100 : 0;
  const costsLiensPercentage = numericGross > 0 ? ((totalCaseExpenses + totalMedicalLiens + combinedOtherAndAdvances) / numericGross) * 100 : 0;

  // Add new expense handler (persists to Billing DB when a specific matter is selected)
  const handleAddExpense = async (e) => {
    e.preventDefault();
    if (!newExpenseDesc || !newExpenseAmt || Number(newExpenseAmt) <= 0) return;
    const desc = newExpenseDesc.trim();
    const amt = Number(newExpenseAmt);
    if (activeCaseId && activeCaseId !== 'ALL') {
      try {
        const created = await expenseService.createExpense({
          matterId: activeCaseId,
          date: localDay(),
          category: desc,
          amount: amt,
          vendorName: desc,
          isBillable: true,
        });
        const label = created?.vendorName ? `${created.category || desc}: ${created.vendorName}` : desc;
        setCaseExpenses((prev) => [
          ...prev,
          { id: created?.id, description: label, label, category: created?.category || desc, vendor: created?.vendorName || desc, amount: Number(created?.amount ?? amt), status: created?.status || 'Unbilled' },
        ]);
        setNewExpenseDesc('');
        setNewExpenseAmt('');
        addToast('Case expense saved to Billing and added to settlement.', 'success');
      } catch (err) {
        addToast(err?.response?.data?.message || err?.message || 'Failed to save expense to Billing.', 'error');
      }
      return;
    }
    setCaseExpenses((prev) => [...prev, { description: desc, label: desc, amount: amt }]);
    setNewExpenseDesc('');
    setNewExpenseAmt('');
    addToast('Case expense added to modeling calculator.', 'success');
  };

  const handleRemoveExpense = async (index) => {
    const target = caseExpenses[index];
    if (target?.id && !String(target.id).startsWith('saved-') && activeCaseId && activeCaseId !== 'ALL') {
      try {
        await expenseService.deleteExpense(target.id);
      } catch (err) {
        addToast(err?.response?.data?.message || err?.message || 'Could not delete billed expense from Billing.', 'error');
        return;
      }
    }
    setCaseExpenses((prev) => prev.filter((_, i) => i !== index));
  };

  // Add new other deduction handler
  const handleAddOtherDeduction = (e) => {
    e.preventDefault();
    if (!newOtherDesc || !newOtherAmt) return;
    const isAdv = /advance/i.test(newOtherDesc);
    setOtherDeductions(prev => [...prev, { description: newOtherDesc, isAdvance: isAdv, amount: Number(newOtherAmt) }]);
    setNewOtherDesc('');
    setNewOtherAmt('');
    addToast(isAdv ? 'Client advance added.' : 'Other deduction added.', 'success');
  };

  const handleRemoveOther = (index) => {
    setOtherDeductions(prev => prev.filter((_, i) => i !== index));
  };

  const handleRemoveLien = async (index) => {
    const target = medicalLiens[index];
    if (target?.id && !String(target.id).startsWith('saved-') && activeCaseId && activeCaseId !== 'ALL') {
      try {
        await piService.updateLien(activeCaseId, target.id, { status: 'EXCLUDED' });
        addToast(`Lien "${target.holder}" excluded in Lien Register.`, 'info');
      } catch (err) {
        addToast(err?.response?.data?.message || err?.message || 'Could not exclude lien in Lien Register.', 'error');
        return;
      }
    }
    setMedicalLiens(prev => prev.filter((_, i) => i !== index));
  };

  const handleAddLien = async (e) => {
    e.preventDefault();
    const holder = newLienHolder.trim();
    const payoffAmt = Number(newLienPayoff);
    const origAmt = Number(newLienOriginal || newLienPayoff);
    if (!holder || !Number.isFinite(payoffAmt) || payoffAmt < 0) return;

    if (activeCaseId && activeCaseId !== 'ALL') {
      try {
        const created = await piService.createLien(activeCaseId, {
          lienholderName: holder,
          assertedAmount: origAmt,
          verifiedAmount: origAmt,
          negotiatedAmount: payoffAmt,
          finalPayoffAmount: payoffAmt,
          status: 'Written Payoff Confirmed',
        });
        setMedicalLiens((prev) => [
          ...prev,
          {
            id: created?.id,
            holder: created?.lienholderName || holder,
            originalAmount: Number(created?.assertedAmount ?? origAmt),
            negotiatedAmount: Number(created?.finalPayoffAmount ?? created?.negotiatedAmount ?? payoffAmt),
            amount: Number(created?.finalPayoffAmount ?? created?.negotiatedAmount ?? payoffAmt),
            status: created?.status || 'Written Payoff Confirmed',
          },
        ]);
        setNewLienHolder('');
        setNewLienOriginal('');
        setNewLienPayoff('');
        addToast('Lien saved to Lien Register and settlement calculation.', 'success');
      } catch (err) {
        addToast(err?.response?.data?.message || err?.message || 'Failed to save lien to Lien Register.', 'error');
      }
      return;
    }

    setMedicalLiens((prev) => [
      ...prev,
      { id: `lien-${Date.now()}`, holder, originalAmount: origAmt, negotiatedAmount: payoffAmt, amount: payoffAmt, status: 'MODEL' },
    ]);
    setNewLienHolder('');
    setNewLienOriginal('');
    setNewLienPayoff('');
  };

  const currentSignature = JSON.stringify({
    activeCaseId,
    gross: numericGross,
    fee: contingencyFeeAmount,
    expenses: totalCaseExpenses,
    liens: totalMedicalLiens,
    other: combinedOtherAndAdvances,
  });
  const hasUnsavedChanges = Boolean(activeCaseId && activeCaseId !== 'ALL' && savedSignature !== currentSignature);

  const activeCase = cases.find(c => c.id === activeCaseId) || null;
  // Until the saved costs and liens arrive, the net figure would be too high.
  const isLoadingFigures = activeCaseId !== 'ALL' && loadedCaseId !== activeCaseId;
  const figuresReady = !isLoadingFigures && !figuresError;

  const fullSettlementObject = {
    matterTitle: activeCase?.matterTitle || activeCase?.title || 'Personal Injury Settlement',
    clientName: activeCase?.clientName || 'Client',
    attorneyName: activeCase?.responsibleAttorneyName || 'Managing Attorney',
    grossRecovery: numericGross,
    contingencyFeePercentage: feePercentageForStorage,
    feeRateLabel: feeRateDisplay,
    contingencyFeeAmount,
    caseExpenses,
    totalCaseExpenses,
    medicalLiens,
    totalMedicalLiens,
    clientAdvances: totalClientAdvances,
    otherDeductions,
    totalOtherDeductions: combinedOtherAndAdvances,
    netClientProceeds,
    statementDate: localDay(),
  };

  // recoverySource: names another payer after the first recovery was paid out.
  const handleSaveSettlement = async (recoverySource = '') => {
    if (isSaving || !figuresReady) return;
    setIsSaving(true);
    try {
      if (activeCaseId && activeCaseId !== 'ALL') {
        const saved = await piService.createSettlement(activeCaseId, {
          settlementTitle: `Settlement Disbursement - ${activeCase?.title || activeCase?.clientName || 'Matter'}`,
          grossSettlementAmount: numericGross,
          contingencyFeePercentage: feePercentageForStorage,
          feeBasis,
          calculatedAttorneyFee: contingencyFeeAmount,
          totalLitigationCosts: totalCaseExpenses,
          totalMedicalLiens,
          totalClientAdvances,
          otherDeductions: totalOtherDeductions,
          netClientRecovery: netClientProceeds,
          ...(recoverySource ? { additionalRecovery: { source: recoverySource } } : {}),
          notes: feeRateOption === 'exact' ? 'Fee Basis: 1/3 (Exact)' : `Fee Basis: ${feeRateDisplay}`,
        });
        const savedVersionNum = saved?.currentVersionNumber ?? saved?.versions?.[0]?.versionNumber ?? null;
        const savedVersionObj = saved?.versions?.find((v) => v.versionNumber === savedVersionNum) || saved?.versions?.[0] || null;
        if (savedVersionNum !== null) {
          setActiveSettlementVersionNumber(savedVersionNum);
        }
        if (savedVersionObj?.id) {
          setActiveSettlementVersionId(savedVersionObj.id);
          setExecutedRecord(savedVersionObj.executionRecord || null);
        }
        if (savedVersionObj) {
          setSavedSignature(JSON.stringify({
            activeCaseId,
            gross: Number(savedVersionObj.grossSettlementAmount ?? numericGross),
            fee: Number(savedVersionObj.calculatedAttorneyFee ?? contingencyFeeAmount),
            expenses: Number(savedVersionObj.totalLitigationCosts ?? totalCaseExpenses),
            liens: Number(savedVersionObj.totalMedicalLiens ?? totalMedicalLiens),
            other: Number(savedVersionObj.totalClientAdvances ?? 0) + Number(savedVersionObj.otherDeductions ?? 0),
          }));
        } else {
          setSavedSignature(currentSignature);
        }
        addToast(recoverySource ? `Additional recovery from ${recoverySource} saved. It is paid out on its own.` : 'Settlement disbursement calculation saved to database.', 'success');
        setIsRecoveryModalOpen(false);
        setPayer('');
      } else {
        addToast('Please select a specific matter to save this settlement.', 'warning');
      }
    } catch (err) {
      if (err?.code === 'SETTLEMENT_ALREADY_EXECUTED' && !recoverySource) setIsRecoveryModalOpen(true);
      else addToast(err?.message || 'Error saving settlement', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleExecuteSettlement = async (e) => {
    if (e?.preventDefault) e.preventDefault();
    if (isExecuting) return;
    if (!activeCaseId || activeCaseId === 'ALL' || !activeSettlementVersionId) {
      addToast('Save the settlement calculation to a specific matter before executing trust disbursements.', 'warning');
      return;
    }
    setIsExecuting(true);
    try {
      const payload = {
        ...(executeForm.clientApprovalDate ? { clientApprovalDate: executeForm.clientApprovalDate } : {}),
        ...(executeForm.clientApprovalEvidence.trim() ? { clientApprovalEvidence: executeForm.clientApprovalEvidence.trim() } : {}),
        ...(executeForm.signedClosingStatementDocId.trim() ? { signedClosingStatementDocId: executeForm.signedClosingStatementDocId.trim() } : {}),
        ...(executeForm.clientAdvancePayee.trim() ? { clientAdvancePayee: executeForm.clientAdvancePayee.trim() } : {}),
        ...(executeForm.otherDeductionsPayee.trim() ? { otherDeductionsPayee: executeForm.otherDeductionsPayee.trim() } : {}),
        ...(executeForm.holdbackReason.trim() ? { holdbackReason: executeForm.holdbackReason.trim() } : {}),
        ...(depositOptions ? { settlementDepositIds: noneIsSettlement ? [] : depositChoice } : {}),
      };
      const result = await piService.executeSettlement(activeCaseId, activeSettlementVersionId, payload);
      setExecutedRecord(result?.execution || { id: 'executed', totalDisbursed: result?.totalDisbursed });
      setIsExecuteModalOpen(false);
      if (result?.idempotent) {
        addToast('Settlement was already executed to IOLTA Trust (no duplicate transactions posted).', 'info');
      } else {
        addToast(`Settlement executed atomically to IOLTA Trust (${formatCurrency(result?.totalDisbursed ?? numericGross)} disbursed).`, 'success');
      }
    } catch (err) {
      if (err?.code === 'SETTLEMENT_DEPOSIT_CHOICE_REQUIRED' && Array.isArray(err.details?.deposits)) {
        askForDeposits(err.details.deposits);
        return;
      }
      addToast(err?.response?.data?.message || err?.message || 'Failed to execute settlement to trust.', 'error');
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PINavigationHeader
        activeCaseId={activeCaseId}
        onCaseChange={handleCaseChange}
        cases={cases}
        title="Settlement Disbursement Modeling & Calculator"
        subtitle="Real-time Utah RPC 1.5 contingency fee modeling, litigation disbursement accounting, healthcare lien holdbacks, and official client closing statement generator."
        actions={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              icon={Save}
              onClick={() => handleSaveSettlement()}
              disabled={isSaving || !figuresReady}
            >
              {isSaving ? 'Saving...' : 'Save to Database'}
            </Button>
            {activeSettlementVersionId && (
              <Button
                size="sm"
                variant="outline"
                icon={ShieldCheck}
                onClick={() => { askForDeposits(null); setIsExecuteModalOpen(true); }}
                disabled={isExecuting || !figuresReady || Boolean(executedRecord)}
                className={executedRecord ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : ''}
              >
                {executedRecord ? 'Executed to Trust' : (isExecuting ? 'Executing...' : 'Execute to Trust')}
              </Button>
            )}
            <Button
              size="sm"
              variant="primary"
              icon={Printer}
              onClick={() => setIsClosingModalOpen(true)}
              disabled={!figuresReady}
            >
              Generate Closing Statement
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

      {/* Top Level Dynamic Result Banner */}
      <div className="bg-[#06244B] text-white p-6 rounded-lg border border-[#0B356D] shadow-elevated">
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 items-center">
          <div className="lg:col-span-2 space-y-1">
            <span className="text-xs font-bold text-[#A4432B] uppercase tracking-wider flex items-center gap-1.5">
              <Scale className="w-4 h-4" /> Final Calculated Net Recovery
            </span>
            <div className="text-3xl sm:text-4xl font-serif font-bold text-white tracking-tight">
              {figuresReady ? formatCurrency(netClientProceeds) : isLoadingFigures ? 'Loading…' : 'Not available'}
            </div>
            <p className="text-xs text-slate-300">
              {isLoadingFigures ? (
                'Reading the saved costs and liens.'
              ) : figuresError ? (
                'Not every figure of this matter could be read.'
              ) : activeCase ? (
                <>Net proceeds payable directly to client <strong className="text-white">{activeCase.clientName}</strong> ({clientSharePercentage.toFixed(1)}% of total gross recovery).</>
              ) : (
                'Choose a matter to see its figures.'
              )}
            </p>
          </div>

          <div className="bg-[#041833] p-4 rounded border border-[#0B356D] space-y-1 text-xs">
            <span className="text-[#B8C0C4] block font-medium">Contingency Attorney Fee ({feeRateDisplay}):</span>
            <span className="text-lg font-serif font-bold text-amber-300 block">
              {formatCurrency(contingencyFeeAmount)}
            </span>
            <span className="text-[11px] text-slate-400">Firm Earned Contingency Proceeds</span>
          </div>

          <div className="bg-[#041833] p-4 rounded border border-[#0B356D] space-y-1 text-xs">
            <span className="text-[#B8C0C4] block font-medium">Costs, Liens &amp; Deductions:</span>
            <span className="text-lg font-serif font-bold text-red-400 block">
              {formatCurrency(totalCaseExpenses + totalMedicalLiens + combinedOtherAndAdvances)}
            </span>
            <span className="text-[11px] text-slate-400">Trust Account Payoffs</span>
          </div>
        </div>

        {/* Visual Multi-Color Settlement Breakdown Bar */}
        <div className="mt-6 pt-4 border-t border-[#0B356D] space-y-2">
          <div className="flex justify-between text-xs text-slate-300 font-semibold">
            <span>Settlement Proportional Equity Breakdown</span>
            <span>Gross Total: {formatCurrency(numericGross)}</span>
          </div>
          <div className="w-full h-3.5 bg-slate-900 rounded-full overflow-hidden flex shadow-inner">
            <div
              style={{ width: `${clientSharePercentage}%` }}
              className="bg-emerald-500 transition-all duration-300"
              title={`Client Net Proceeds: ${clientSharePercentage.toFixed(1)}%`}
            />
            <div
              style={{ width: `${attorneySharePercentage}%` }}
              className="bg-[#A4432B] transition-all duration-300"
              title={`Attorney Fee: ${attorneySharePercentage.toFixed(1)}%`}
            />
            <div
              style={{ width: `${costsLiensPercentage}%` }}
              className="bg-amber-400 transition-all duration-300"
              title={`Costs & Liens: ${costsLiensPercentage.toFixed(1)}%`}
            />
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-300 pt-1">
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span> Client Net ({clientSharePercentage.toFixed(1)}%)</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-[#A4432B]"></span> Attorney Fee ({attorneySharePercentage.toFixed(1)}%)</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-400"></span> Case Expenses &amp; Liens ({costsLiensPercentage.toFixed(1)}%)</span>
          </div>
        </div>
      </div>

      {/* Main Interactive Controls Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column: Core Inputs */}
        <div className="bg-white p-5 rounded border border-[#D9D6CF] shadow-subtle space-y-4">
          <div className="pb-3 border-b border-[#D9D6CF]">
            <h3 className="font-serif font-bold text-sm text-[#06244B]">
              Primary Recovery &amp; Fee Inputs
            </h3>
            <p className="text-xs text-[#667085]">
              Adjust gross recovery or select contingency fee percentage per engagement agreement.
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#06244B] uppercase tracking-wider mb-1">
                Total Gross Settlement ($) *
              </label>
              <div className="relative">
                <DollarSign className="w-4 h-4 absolute left-2.5 top-2.5 text-slate-400" />
                <input
                  type="number"
                  step="1000"
                  value={grossRecovery}
                  onChange={(e) => setGrossRecovery(e.target.value)}
                  className="w-full text-base font-bold text-[#06244B] pl-8 pr-3 py-2 rounded border border-[#D9D6CF] focus:ring-1 focus:ring-[#A4432B]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#06244B] uppercase tracking-wider mb-1">
                Contingency Fee Rate ({feeRateDisplay})
              </label>
              <div className="mb-2 flex items-center gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  aria-label="Custom Attorney Fee Percentage"
                  value={feeRate}
                  onChange={(e) => {
                    const v = e.target.value;
                    setFeeRate(v === '' ? '' : Math.min(100, Math.max(0, Number(v))));
                    setFeeRateOption('standard');
                  }}
                  className="w-28 px-2.5 py-1.5 text-xs font-mono font-bold border border-[#D9D6CF] rounded bg-white text-[#06244B] focus:outline-none focus:ring-2 focus:ring-[#A4432B]"
                  placeholder="30.00"
                />
                <span className="text-xs text-[#667085]">% (Signed Fee Agreement Rate)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => { setFeeRate(30.0); setFeeRateOption('standard'); }}
                  className={`py-1.5 px-2 text-xs font-bold rounded border ${
                    feeRateOption === 'standard' && Math.abs(Number(feeRate) - 30.0) < 0.005
                      ? 'bg-[#06244B] text-white border-[#06244B]'
                      : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  30.00% (Agreement)
                </button>
                <button
                  type="button"
                  onClick={() => { setFeeRate(33.33); setFeeRateOption('standard'); }}
                  className={`py-1.5 px-2 text-xs font-bold rounded border ${
                    feeRateOption === 'standard' && Math.abs(Number(feeRate) - 33.33) < 0.005
                      ? 'bg-[#06244B] text-white border-[#06244B]'
                      : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  33.33% (Pre-Suit)
                </button>
                <button
                  type="button"
                  onClick={() => { setFeeRate(33.33); setFeeRateOption('exact'); }}
                  className={`py-1.5 px-2 text-xs font-bold rounded border ${
                    feeRateOption === 'exact'
                      ? 'bg-[#06244B] text-white border-[#06244B]'
                      : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  1/3 (Exact)
                </button>
                <button
                  type="button"
                  onClick={() => { setFeeRate(40.0); setFeeRateOption('standard'); }}
                  className={`py-1.5 px-2 text-xs font-bold rounded border ${
                    feeRateOption === 'standard' && Number(feeRate) === 40.0
                      ? 'bg-[#06244B] text-white border-[#06244B]'
                      : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  40.00% (Litigation)
                </button>
                <button
                  type="button"
                  onClick={() => { setFeeRate(25.0); setFeeRateOption('standard'); }}
                  className={`py-1.5 px-2 text-xs font-bold rounded border col-span-2 ${
                    feeRateOption === 'standard' && Number(feeRate) === 25.0
                      ? 'bg-[#06244B] text-white border-[#06244B]'
                      : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  25.00% (Custom/Reduced)
                </button>
              </div>
            </div>

            <div className="bg-[#F5F0E5]/60 p-3 rounded border border-[#D9D6CF] space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-700">
                <span>Calculated Attorney Fee:</span>
                <span className="font-bold text-[#A4432B]">{formatCurrency(contingencyFeeAmount)}</span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span>Total Reimbursable Costs:</span>
                <span className="font-bold text-slate-900">{formatCurrency(totalCaseExpenses)}</span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span>Total Medical Liens:</span>
                <span className="font-bold text-slate-900">{formatCurrency(totalMedicalLiens)}</span>
              </div>
              <div className="flex justify-between text-slate-700">
                <span>Other Deductions:</span>
                <span className="font-bold text-slate-900">{formatCurrency(totalOtherDeductions)}</span>
              </div>
              <div className="pt-2 border-t border-[#D9D6CF] flex justify-between font-bold text-sm text-[#06244B]">
                <span>Net to Client:</span>
                <span className="text-emerald-700">{figuresReady ? formatCurrency(netClientProceeds) : '—'}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Middle Column: Case Expenses Ledger */}
        <div className="bg-white p-5 rounded border border-[#D9D6CF] shadow-subtle space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#D9D6CF]">
            <div>
              <h3 className="font-serif font-bold text-sm text-[#06244B]">
                Litigation Case Expenses ({caseExpenses.length})
              </h3>
              <p className="text-xs text-[#667085]">
                Filing fees, deposition transcripts, expert retainers.
              </p>
            </div>
            <span className="text-xs font-bold text-[#A4432B]">
              {formatCurrency(totalCaseExpenses)}
            </span>
          </div>

          {/* Itemized Expenses List */}
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {caseExpenses.map((exp, idx) => (
              <div key={idx} className="flex items-center justify-between p-2 bg-slate-50 rounded border border-slate-200 text-xs">
                <span className="text-slate-800 font-medium truncate max-w-[180px]">{exp.description}</span>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[#06244B]">{formatCurrency(exp.amount)}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveExpense(idx)}
                    className="text-red-500 hover:text-red-700"
                    title="Remove Expense"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Quick Add Expense Form */}
          <form onSubmit={handleAddExpense} className="pt-3 border-t border-[#D9D6CF] space-y-2">
            <span className="text-[11px] font-bold text-[#06244B] uppercase tracking-wider block">
              + Add Reimbursable Cost
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Description..."
                value={newExpenseDesc}
                onChange={(e) => setNewExpenseDesc(e.target.value)}
                className="text-xs p-1.5 rounded border border-[#D9D6CF]"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Amount ($)..."
                value={newExpenseAmt}
                onChange={(e) => setNewExpenseAmt(e.target.value)}
                className="text-xs p-1.5 rounded border border-[#D9D6CF]"
              />
            </div>
            <Button size="sm" variant="outline" type="submit" className="w-full text-xs py-1">
              Add Expense
            </Button>
          </form>
        </div>

        {/* Right Column: Medical Liens & Other Deductions */}
        <div className="bg-white p-5 rounded border border-[#D9D6CF] shadow-subtle space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#D9D6CF]">
            <div>
              <h3 className="font-serif font-bold text-sm text-[#06244B]">
                Medical Liens &amp; Deductions
              </h3>
              <p className="text-xs text-[#667085]">
                Resolved healthcare payoffs and client advances.
              </p>
            </div>
            <span className="text-xs font-bold text-[#B42318]">
              {formatCurrency(totalMedicalLiens + combinedOtherAndAdvances)}
            </span>
          </div>

          {/* Medical Liens List */}
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
              Negotiated Liens ({medicalLiens.length})
            </span>
            {medicalLiens.map((lien, idx) => (
              <div key={idx} className="flex items-center justify-between p-2 bg-amber-50/60 rounded border border-amber-200 text-xs">
                <span className="text-slate-800 font-medium truncate max-w-[180px]">{lien.holder}</span>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-[#B42318]">{formatCurrency(lien.amount)}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveLien(idx)}
                    className="text-red-500 hover:text-red-700"
                    title="Remove Lien"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}

            {otherDeductions.length > 0 && (
              <>
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block pt-2">
                  Other Authorized Deductions
                </span>
                {otherDeductions.map((ded, idx) => (
                  <div key={idx} className="flex items-center justify-between p-2 bg-slate-50 rounded border border-slate-200 text-xs">
                    <span className="text-slate-800 font-medium truncate max-w-[180px]">{ded.description}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-900">{formatCurrency(ded.amount)}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveOther(idx)}
                        className="text-red-500 hover:text-red-700"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>

          {/* Quick Add Lien Form */}
          <form onSubmit={handleAddLien} className="pt-3 border-t border-[#D9D6CF] space-y-2">
            <span className="text-[11px] font-bold text-[#06244B] uppercase tracking-wider block">
              + Add Negotiated Healthcare Lien
            </span>
            <input
              type="text"
              placeholder="Lienholder (e.g. IHC / Optum)..."
              value={newLienHolder}
              onChange={(e) => setNewLienHolder(e.target.value)}
              className="w-full text-xs p-1.5 rounded border border-[#D9D6CF]"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="number"
                step="0.01"
                placeholder="Original ($)..."
                value={newLienOriginal}
                onChange={(e) => setNewLienOriginal(e.target.value)}
                className="text-xs p-1.5 rounded border border-[#D9D6CF]"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Payoff ($)..."
                value={newLienPayoff}
                onChange={(e) => setNewLienPayoff(e.target.value)}
                className="text-xs p-1.5 rounded border border-[#D9D6CF]"
              />
            </div>
            <Button size="sm" variant="outline" type="submit" className="w-full text-xs py-1">
              Add Lien to Register
            </Button>
          </form>

          {/* Quick Add Other Deduction Form */}
          <form onSubmit={handleAddOtherDeduction} className="pt-3 border-t border-[#D9D6CF] space-y-2">
            <span className="text-[11px] font-bold text-[#06244B] uppercase tracking-wider block">
              + Add Client Advance / Holdback / Other Deduction
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Description..."
                value={newOtherDesc}
                onChange={(e) => setNewOtherDesc(e.target.value)}
                className="text-xs p-1.5 rounded border border-[#D9D6CF]"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Amount ($)..."
                value={newOtherAmt}
                onChange={(e) => setNewOtherAmt(e.target.value)}
                className="text-xs p-1.5 rounded border border-[#D9D6CF]"
              />
            </div>
            <Button size="sm" variant="outline" type="submit" className="w-full text-xs py-1">
              Add Deduction
            </Button>
          </form>
        </div>
      </div>

      {/* Official Settlement Closing Statement Modal */}
      <ClosingStatementModal
        isOpen={isClosingModalOpen}
        onClose={() => setIsClosingModalOpen(false)}
        settlementModel={fullSettlementObject}
        matterId={activeCaseId && activeCaseId !== 'ALL' ? activeCaseId : null}
        matterNumber={activeCase?.matterNumber || ''}
        settlementVersionNumber={activeSettlementVersionNumber}
        hasUnsavedChanges={hasUnsavedChanges}
      />

      <Modal isOpen={isRecoveryModalOpen} onClose={() => setIsRecoveryModalOpen(false)} title="Money From Another Payer?" maxWidth="max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSaveSettlement(payer.trim());
          }}
          className="space-y-4 text-xs"
        >
          <p>
            This matter&apos;s settlement was already paid out, so those figures can no longer change. If the {formatCurrency(numericGross)} on this page is separate
            money, such as underinsured coverage, name who pays it. It is then saved and paid out as a recovery of its own.
          </p>
          <p className="p-2.5 rounded bg-amber-50 border border-amber-200 text-amber-900">
            Enter only this payer&apos;s money, and only the costs and liens that the first payout did not already cover.
          </p>
          <Input label="Who pays this money?" value={payer} onChange={(e) => setPayer(e.target.value)} minLength={3} required />
          <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
            <Button size="sm" variant="outline" onClick={() => setIsRecoveryModalOpen(false)}>Cancel</Button>
            <Button size="sm" type="submit" loading={isSaving}>Save as Additional Recovery</Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={isExecuteModalOpen}
        onClose={() => setIsExecuteModalOpen(false)}
        title="Execute Settlement to IOLTA Trust"
        subtitle="Record client closing approval evidence and payee overrides before atomic trust execution."
        size="md"
      >
        <form onSubmit={handleExecuteSettlement} className="space-y-3 text-xs">
          <div className="p-2.5 rounded bg-amber-50 border border-amber-200 text-amber-900">
            Without a client approval date or signed closing statement document ID, the backend will log a missing-approval warning.
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              label="Client Approval Date"
              type="date"
              value={executeForm.clientApprovalDate}
              onChange={(e) => setExecuteForm((p) => ({ ...p, clientApprovalDate: e.target.value }))}
            />
            <Input
              label="Signed Closing Statement Doc ID"
              placeholder="e.g. DOC-26-0001 or UUID"
              value={executeForm.signedClosingStatementDocId}
              onChange={(e) => setExecuteForm((p) => ({ ...p, signedClosingStatementDocId: e.target.value }))}
            />
          </div>
          <Input
            label="Client Approval Evidence / Reference"
            placeholder="e.g. Signed Closing Statement received in portal"
            value={executeForm.clientApprovalEvidence}
            onChange={(e) => setExecuteForm((p) => ({ ...p, clientApprovalEvidence: e.target.value }))}
          />
          {totalClientAdvances > 0 && (
            <Input
              label="Client Advance Payee"
              placeholder="e.g. Client Funding Co. / Matter Client"
              value={executeForm.clientAdvancePayee}
              onChange={(e) => setExecuteForm((p) => ({ ...p, clientAdvancePayee: e.target.value }))}
            />
          )}
          {totalOtherDeductions > 0 && (
            <Input
              label="Other Deductions Payee"
              placeholder="e.g. Third-Party Lienholder / Payee"
              disabled={Boolean(executeForm.holdbackReason.trim())}
              value={executeForm.otherDeductionsPayee}
              onChange={(e) => setExecuteForm((p) => ({ ...p, otherDeductionsPayee: e.target.value }))}
            />
          )}
          {totalOtherDeductions > 0 && (
            <Input
              label={`Hold back the other deductions (${formatCurrency(totalOtherDeductions)}) in trust: reason`}
              placeholder="Leave empty to pay them out now"
              value={executeForm.holdbackReason}
              onChange={(e) => setExecuteForm((p) => ({ ...p, holdbackReason: e.target.value }))}
            />
          )}
          {depositOptions && (
            <fieldset className="p-3 rounded border border-amber-300 bg-amber-50 text-amber-900 space-y-2">
              <legend className="px-1 font-semibold">Which deposit is this settlement&apos;s money?</legend>
              <p>
                These deposits are already on the trust ledger. The ones you choose must total {formatCurrency(numericGross)}, and will not be deposited again.
              </p>
              {depositOptions.map((d) => (
                <label key={d.id} className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={depositChoice.includes(d.id)}
                    disabled={noneIsSettlement || d.clearanceStatus !== 'CLEARED'}
                    onChange={(e) => setDepositChoice((ids) => (e.target.checked ? [...ids, d.id] : ids.filter((x) => x !== d.id)))}
                  />
                  <span>
                    <strong>{formatCurrency(d.amount)}</strong> · {new Date(d.createdAt).toLocaleDateString('en-US')} · {d.sourceReference} · {d.purpose}
                    {d.clearanceStatus !== 'CLEARED' && ' · not cleared by the bank yet'}
                  </span>
                </label>
              ))}
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={noneIsSettlement}
                  onChange={(e) => { setNoneIsSettlement(e.target.checked); setDepositChoice([]); }}
                />
                <span>None of these. Record the settlement deposit of {formatCurrency(numericGross)} now.</span>
              </label>
            </fieldset>
          )}
          <div className="flex justify-end gap-2 pt-3 border-t border-[#D9D6CF]">
            <Button type="button" variant="outline" size="sm" onClick={() => setIsExecuteModalOpen(false)} disabled={isExecuting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={isExecuting || Boolean(depositOptions && !noneIsSettlement && depositChoice.length === 0)}>
              {isExecuting ? 'Executing Trust Payout...' : 'Confirm & Execute Settlement'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

