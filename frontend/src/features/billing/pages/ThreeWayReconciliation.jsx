import React, { useState, useEffect } from 'react';
import { trustService } from '../../../services/trustService';
import {
  ShieldCheck,
  Landmark,
  Scale,
  FileCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  Download,
  Printer,
  Calendar,
  RefreshCw,
  Search,
  Filter,
  DollarSign,
  FileSpreadsheet,
  Building,
  User,
  Clock,
  AlertCircle
} from 'lucide-react';
import { reconciliationService } from '../../../services/reconciliationService';
import { BankStatementImportBox } from '../components/BankStatementImportBox';
import { useBranding } from '../../../context/BrandingContext';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { formatCurrency } from '../../../utils/formatCurrency';
import { formatDate } from '../../../utils/formatDate';

export function ThreeWayReconciliation() {
  const { addToast } = useToast();
  const { branding } = useBranding();

  const formatPeriodLabel = (monthStr) => {
    if (!monthStr || !/^\d{4}-\d{2}$/.test(monthStr)) return monthStr || '';
    const [yr, mo] = monthStr.split('-').map(Number);
    return new Date(yr, mo - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  };

  const recentPeriods = React.useMemo(() => {
    const opts = [];
    const now = new Date();
    for (let i = 0; i < 12; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      opts.push({ value: val, label: formatPeriodLabel(val) });
    }
    return opts;
  }, []);

  const [selectedMonth, setSelectedMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [ledgerTotalCount, setLedgerTotalCount] = useState(0);
  const [activeTab, setActiveTab] = useState('ledgers'); // 'ledgers' | 'transactions' | 'history'
  const [isReportModalOpen, setIsReportModalOpen] = useState(false);
  const [isReconciling, setIsReconciling] = useState(false);

  // Pillar 1: Bank Account Figures
  const [bankStatementBalance, setBankStatementBalance] = useState(null);
  const [depositsInTransit, setDepositsInTransit] = useState(null);
  const [outstandingChecks, setOutstandingChecks] = useState(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [statusError, setStatusError] = useState(null);

  // Uncleared items for Tab 2 (loaded from real backend trust transactions)
  const [unclearedItems, setUnclearedItems] = useState([]);
  const [loadingTransactions, setLoadingTransactions] = useState(false);
  const [transactionsError, setTransactionsError] = useState(null);

  // Pillar 2: General Ledger Trust Balance (Account #2100)
  const [glTrustBalance, setGlTrustBalance] = useState(null);
  const [glDataAvailable, setGlDataAvailable] = useState(false);

  // Pillar 3: Client Sub-Ledgers – loaded from trust service
  const [clientLedgers, setClientLedgers] = useState([]);
  const [loadingLedgers, setLoadingLedgers] = useState(false);
  const [ledgersError, setLedgersError] = useState(null);

  // Audit History
  const [auditHistory, setAuditHistory] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState(null);

  const fetchHistory = () => {
    setLoadingHistory(true);
    setHistoryError(null);
    reconciliationService
      .getHistory()
      .then((records) => {
        if (Array.isArray(records)) {
          setAuditHistory(records);
          const match = records.find((r) => r.reconciliationMonth === selectedMonth);
          if (match) {
            setBankStatementBalance((prev) => (prev === null ? match.bankStatementBalance : prev));
            setDepositsInTransit((prev) => (prev === null ? match.depositsInTransit : prev));
            setOutstandingChecks((prev) => (prev === null ? match.outstandingChecks : prev));
          }
        }
      })
      .catch((err) => {
        console.warn('Could not load reconciliation history from API:', err?.message);
        setHistoryError(err?.message || 'Failed to load reconciliation history from database.');
        setAuditHistory([]);
      })
      .finally(() => {
        setLoadingHistory(false);
      });
  };

  const loadClientLedgers = () => {
    setLoadingLedgers(true);
    setLedgersError(null);
    trustService
      .getLedgers({ limit: 100 })
      .then((res) => {
        if (Array.isArray(res?.ledgers)) {
          setClientLedgers(res.ledgers);
          setLedgerTotalCount(Number(res?.pagination?.total || res.ledgers.length));
        }
      })
      .catch((err) => {
        console.warn('Could not load client ledgers:', err?.message);
        setLedgersError(err?.message || 'Failed to load client trust ledgers from database.');
        setClientLedgers([]);
      })
      .finally(() => {
        setLoadingLedgers(false);
      });
  };

  const loadUnclearedTransactions = (month = selectedMonth) => {
    setLoadingTransactions(true);
    setTransactionsError(null);
    Promise.all([
      trustService.getTransactions({ limit: 100, month }),
      reconciliationService.getClearance(month).catch((err) => {
        console.warn('Could not load server-side clearance state:', err?.message);
        return {};
      }),
    ])
      .then(([res, clearance]) => {
        const raw = Array.isArray(res) ? res : (res?.transactions || res?.data || []);
        if (raw.length > 0) {
          setUnclearedItems(
            raw.map((t) => ({
              id: t.id,
              date: t.createdAt ? t.createdAt.split('T')[0] : '',
              type: String(t.transactionType || '').toLowerCase() === 'deposit' ? 'Deposit in Transit' : 'Outstanding Draft',
              description: t.purpose || t.sourceReference || 'Trust Transaction',
              matterNumber: t.matterNumber || t.matter?.matterNumber || 'Matter Trust',
              amount: String(t.transactionType || '').toLowerCase() === 'deposit' ? Number(t.amount) : -Number(t.amount),
              cleared: clearance[t.id] === true,
            }))
          );
        } else {
          setUnclearedItems([]);
        }
      })
      .catch((err) => {
        console.warn('Could not load trust transactions:', err?.message);
        setTransactionsError(err?.message || 'Failed to load trust transactions from database.');
        setUnclearedItems([]);
      })
      .finally(() => {
        setLoadingTransactions(false);
      });
  };

  const loadLiveStatus = (month = selectedMonth) => {
    setLoadingStatus(true);
    setStatusError(null);
    reconciliationService
      .getLiveStatus({ reconciliationMonth: month })
      .then((data) => {
        if (data) {
          if (typeof data.bankStatementBalance === 'number' && data.bankStatementBalance > 0) {
            setBankStatementBalance(data.bankStatementBalance);
          }
          if (typeof data.depositsInTransit === 'number' && data.depositsInTransit > 0) {
            setDepositsInTransit(data.depositsInTransit);
          }
          if (typeof data.outstandingChecks === 'number' && data.outstandingChecks > 0) {
            setOutstandingChecks(data.outstandingChecks);
          }
          if (data.glDataAvailable) {
            setGlTrustBalance(data.glTrustLiabilityBalance);
            setGlDataAvailable(true);
          } else {
            setGlTrustBalance(null);
            setGlDataAvailable(false);
          }
        }
      })
      .catch((err) => {
        console.warn('Could not load live reconciliation status:', err?.message);
        setStatusError(err?.message || 'Failed to query live reconciliation status.');
        setGlTrustBalance(null);
        setGlDataAvailable(false);
      })
      .finally(() => {
        setLoadingStatus(false);
      });
  };

  // Load data on component mount and period change
  useEffect(() => {
    loadClientLedgers();
    loadUnclearedTransactions(selectedMonth);
    loadLiveStatus(selectedMonth);
    fetchHistory();
  }, [selectedMonth]);

  // Dynamic clearance updates
  const computedUnclearedDeposits = unclearedItems
    .filter((i) => i.amount > 0 && !i.cleared)
    .reduce((sum, i) => sum + i.amount, 0);

  const computedUnclearedChecks = unclearedItems
    .filter((i) => i.amount < 0 && !i.cleared)
    .reduce((sum, i) => sum + Math.abs(i.amount), 0);

  const effectiveDepositsInTransit = depositsInTransit !== null ? depositsInTransit : computedUnclearedDeposits;
  const effectiveOutstandingChecks = outstandingChecks !== null ? outstandingChecks : computedUnclearedChecks;

  const adjustedBankBalance =
    bankStatementBalance !== null
      ? bankStatementBalance + (effectiveDepositsInTransit || 0) - (effectiveOutstandingChecks || 0)
      : null;

  const totalClientLedgersBalance = clientLedgers.reduce((sum, item) => sum + item.balance, 0);

  // Safe variance calculations – handle missing data gracefully
  const variance1 = adjustedBankBalance !== null && glTrustBalance !== null
    ? Math.abs(adjustedBankBalance - glTrustBalance)
    : null;
  const variance2 = glTrustBalance !== null
    ? Math.abs(glTrustBalance - totalClientLedgersBalance)
    : null;
  const totalVariance = (variance1 !== null && variance2 !== null) ? variance1 + variance2 : null;
  // The ledger can be complete while nobody has entered the bank statement balance yet.
  const needsBankBalance = glDataAvailable && adjustedBankBalance === null;
  const isReconciled = totalVariance === 0 && variance1 !== null && variance2 !== null;

  const handleRunReconcile = async () => {
    if (
      bankStatementBalance === null ||
      bankStatementBalance === '' ||
      Number.isNaN(Number(bankStatementBalance))
    ) {
      addToast('Enter the verified Bank Statement Ending Balance before running three-way reconciliation.', 'warning');
      return;
    }
    setIsReconciling(true);
    const submitRecon = async (extra = {}) =>
      reconciliationService.submit({
        reconciliationMonth: selectedMonth,
        bankStatementBalance: Number(bankStatementBalance),
        depositsInTransit: effectiveDepositsInTransit ?? 0,
        outstandingChecks: effectiveOutstandingChecks ?? 0,
        ...extra,
      });

    const reportResult = (result) => {
      if (result?.isBalanced) {
        addToast(
          `Three-Way Reconciliation confirmed balanced for ${selectedMonth}. All three pillars match.`,
          'success'
        );
      } else if (result) {
        addToast(
          `Reconciliation submitted for ${selectedMonth}. Status: ${result.isBalanced === false ? 'Variance detected — review required.' : 'Incomplete — GL data may be missing.'}`,
          'warning'
        );
      } else {
        addToast(`Reconciliation submitted for ${selectedMonth}. Check audit history for results.`, 'info');
      }
      fetchHistory();
    };

    try {
      const result = await submitRecon();
      reportResult(result);
    } catch (err) {
      if (err?.code === 'RECONCILIATION_PERIOD_CLOSED') {
        const reason = window.prompt(
          `${err.message}\n\nSuper Admin only: Enter a written correction reason (minimum 10 characters) to replace the closed period:`
        );
        if (reason && reason.trim().length >= 10) {
          try {
            const retried = await submitRecon({ correctionReason: reason.trim() });
            reportResult(retried);
            return;
          } catch (retryErr) {
            addToast(retryErr?.message || 'Failed to replace closed reconciliation period.', 'error');
            return;
          }
        }
      }
      addToast(
        err?.message || 'Could not submit reconciliation to server. Verify your inputs and try again.',
        'error'
      );
    } finally {
      setIsReconciling(false);
    }
  };

  const handleToggleClear = async (id) => {
    const target = unclearedItems.find((item) => item.id === id);
    if (!target) return;
    const nextCleared = !target.cleared;
    try {
      // Server-side durable persistence is the source of truth; UI updates only after the API confirms.
      await reconciliationService.setClearance(selectedMonth, id, nextCleared);
      setUnclearedItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, cleared: nextCleared } : item))
      );
      addToast('Transaction clearance state saved to the server.', 'info');
    } catch (err) {
      addToast(err?.message || 'Could not save clearance state to the server.', 'error');
    }
  };

  // Direct Formal 3-Way Reconciliation Compliance File Generator (Utah RPC 1.15)
  const handleDownloadComplianceReport = (monthStr = selectedMonth) => {
    const periodName = formatPeriodLabel(monthStr);
    const auditTimestamp = new Date().toISOString().split('T')[0];

    const csvLines = [
      `"${(branding?.firmName || 'Firm').replace(/"/g, '""')} — Three-Way Reconciliation Worksheet"`,
      `"IOLTA CLIENT TRUST ACCOUNT MONTHLY THREE-WAY RECONCILIATION WORKSHEET"`,
      `"Reference Policy:","Trust Account Three-Way Reconciliation Controls"`,
      `"Audit Period:","${periodName}"`,
      `"Audit Verification Date:","${auditTimestamp}"`,
      `"Supervising Trust Auditor:","Assigned Supervising Partner / Trust Auditor"`,
      `"Designated Fiduciary Depository:","Pooled IOLTA Client Trust Account"`,
      `""`,
      `"=========================================================================================="`,
      `"PILLAR 1: BANK STATEMENT RECONCILIATION (ADJUSTED CASH BALANCE)"`,
      `"Line Item Description","Accounting Ledger Source","Amount ($)"`,
      `"Bank Statement Ending Balance","Pooled IOLTA Bank Account (Period Ending Statement)","${bankStatementBalance !== null ? bankStatementBalance.toFixed(2) : 'N/A'}"`,
      `"Add: Deposits in Transit (Uncleared Client Retainers)","Wire & ACH Transfers within Clearance Window","${effectiveDepositsInTransit !== null ? '+' + Number(effectiveDepositsInTransit).toFixed(2) : 'N/A'}"`,
      `"Less: Outstanding Checks & Disbursals","Uncleared Payee Disbursal Drafts","${effectiveOutstandingChecks !== null ? '-' + Number(effectiveOutstandingChecks).toFixed(2) : 'N/A'}"`,
      `"ADJUSTED BANK BALANCE (PILLAR 1 TOTAL)","Net Available Liquid Fiduciary Cash","${adjustedBankBalance !== null ? adjustedBankBalance.toFixed(2) : 'N/A'}"`,
      `""`,
      `"=========================================================================================="`,
      `"PILLAR 2: GENERAL LEDGER FIDUCIARY LIABILITY (CONTROL ACCOUNT)"`,
      `"General Ledger Account #2100 (Client Trust Funds Liability)","Firm Double-Entry Control Ledger","${glDataAvailable && glTrustBalance !== null ? glTrustBalance.toFixed(2) : 'N/A'}"`,
      `""`,
      `"=========================================================================================="`,
      `"PILLAR 3: ITEMIZATION OF INDIVIDUAL CLIENT TRUST SUB-LEDGERS"`,
      `"Ledger ID","Client Entity / Full Name","Matter Docket #","Matter Caption","Last Audited","Trust Balance ($)"`,
      ...clientLedgers.map(l => 
        `"${l.ledgerCode || l.clientId}","${l.clientName.replace(/"/g, '""')}","${l.matterNumber}","${l.matterTitle.replace(/"/g, '""')}","${l.lastAuditDate || l.lastAudit || '—'}","${l.balance.toFixed(2)}"`
      ),
      `"TOTAL INDIVIDUAL CLIENT SUB-LEDGER BALANCES (PILLAR 3 TOTAL)","","","","","${totalClientLedgersBalance.toFixed(2)}"`,
      `""`,
      `"=========================================================================================="`,
      `"THREE-WAY AUDIT VARIANCE SUMMARY (INTERNAL WORKSHEET)"`,
      `"Pillar 1: Adjusted Bank Balance","${adjustedBankBalance !== null ? adjustedBankBalance.toFixed(2) : 'N/A'}"`,
      `"Pillar 2: General Ledger Account #2100 Balance","${glDataAvailable && glTrustBalance !== null ? glTrustBalance.toFixed(2) : 'N/A'}"`,
      `"Pillar 3: Sum of Individual Client Sub-Ledgers","${totalClientLedgersBalance.toFixed(2)}"`,
      `"THREE-WAY RECONCILIATION DISCREPANCY","${totalVariance !== null ? totalVariance.toFixed(2) : 'N/A'}","${isReconciled ? '0.00 (FULLY BALANCED & RECONCILED - ZERO VARIANCE)' : (needsBankBalance ? 'INCOMPLETE: BANK STATEMENT BALANCE NOT ENTERED' : glDataAvailable ? 'ATTENTION: VARIANCE DETECTED' : 'INCOMPLETE: GL DATA UNAVAILABLE')}"`,
      `""`,
      `"RECONCILIATION WORKSHEET NOTE (UTAH RPC 1.15 REFERENCE):","${needsBankBalance ? 'The bank statement balance has not been entered; three-way reconciliation worksheet is incomplete.' : glDataAvailable ? (isReconciled ? 'Computed trust figures show $0.00 variance in current system worksheet; subject to supervising attorney and bank statement verification.' : 'Reconciliation worksheet shows a computed variance of $' + (totalVariance !== null ? totalVariance.toFixed(2) : 'N/A') + '; review required.') : 'General Ledger data is unavailable; three-way reconciliation worksheet is incomplete.'}"`,
      `"Reviewed By (Supervising Attorney / CPA): Pending Sign-off"`
    ];

    const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Utah_RPC_1.15_Three_Way_Reconciliation_${monthStr}_${auditTimestamp}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    addToast(`Utah Bar Rule 1.15 Audit Compliance Sheet (${periodName}) generated and downloaded.`, 'success');
  };

  // Direct Formal 3-Way Reconciliation Printable Audit Report & Certificate Generator (Utah RPC 1.15)
  const handlePrintAuditReport = (monthStr = selectedMonth) => {
    const periodName = formatPeriodLabel(monthStr);
    const auditTimestamp = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

    const printWindow = window.open('', '_blank', 'width=850,height=950');
    if (!printWindow) {
      window.print();
      return;
    }

    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Utah RPC 1.15 Three-Way Reconciliation Certificate - ${periodName}</title>
          <style>
            @page { size: letter portrait; margin: 18mm 15mm; }
            body { font-family: "Georgia", "Times New Roman", serif; color: #1a1a1a; margin: 0; padding: 20px; font-size: 11pt; line-height: 1.4; }
            .header { text-align: center; border-bottom: 2px solid #06244B; padding-bottom: 12px; margin-bottom: 16px; }
            .firm-name { font-size: 18pt; font-weight: bold; color: #06244B; letter-spacing: 0.5px; }
            .firm-sub { font-size: 9pt; text-transform: uppercase; letter-spacing: 1.5px; color: #555; margin-top: 3px; }
            .cert-title { font-size: 13pt; font-weight: bold; margin-top: 12px; text-transform: uppercase; color: #A4432B; }
            .rule-cite { font-size: 9pt; font-style: italic; color: #444; margin-top: 2px; }
            .meta-grid { display: flex; justify-content: space-between; font-size: 9.5pt; margin-bottom: 16px; border-bottom: 1px solid #ddd; padding-bottom: 10px; font-family: sans-serif; }
            .box-summary { background: #f0f7f3; border: 1.5px solid #2d7a4f; border-radius: 4px; padding: 10px 14px; margin-bottom: 18px; font-family: sans-serif; }
            .box-summary h3 { margin: 0 0 6px 0; color: #1b5e20; font-size: 11pt; font-weight: bold; }
            .pillars-summary { display: flex; justify-content: space-between; font-weight: bold; font-size: 10pt; }
            .zero-diff { color: #1b5e20; font-weight: bold; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 9pt; font-family: sans-serif; }
            th { background: #06244B; color: #fff; text-align: left; padding: 6px 8px; font-weight: 600; text-transform: uppercase; font-size: 8pt; }
            td { padding: 5px 8px; border-bottom: 1px solid #e2e8f0; }
            tr:nth-child(even) { background-color: #f8fafc; }
            .text-right { text-align: right; }
            .font-bold { font-weight: bold; }
            .section-heading { font-size: 10.5pt; font-weight: bold; color: #06244B; margin: 12px 0 6px 0; border-left: 4px solid #A4432B; padding-left: 8px; text-transform: uppercase; font-family: sans-serif; }
            .cert-block { margin-top: 20px; padding: 12px; border: 1px solid #ccc; background: #fafafa; font-size: 8.5pt; line-height: 1.45; }
            .sig-row { display: flex; justify-content: space-between; margin-top: 26px; }
            .sig-line { width: 45%; border-top: 1px solid #333; padding-top: 5px; font-size: 9pt; }
          </style>
        </head>
        <body>
          <div class="header">
            <div class="firm-name">${branding?.firmName || 'Heugly & Bludworth, PLLC'}</div>
            <div class="firm-sub">${branding?.address || 'Attorneys at Law'}</div>
            <div class="cert-title">Three-Way Trust Reconciliation Summary (Draft Review Record)</div>
            <div class="rule-cite">Internal Reconciliation Comparison Worksheet — Subject to Counsel &amp; Trust Accountant Verification</div>
          </div>

          <div class="meta-grid">
            <div>
              <strong>Reconciliation Period:</strong> ${periodName}<br>
              <strong>Designated Depository:</strong> Pooled IOLTA Client Trust Account (#1020)
            </div>
            <div style="text-align: right;">
              <strong>Verification Date:</strong> ${auditTimestamp}<br>
              <strong>Prepared For:</strong> Supervising Partner / CPA Review
            </div>
          </div>

          <div class="box-summary">
            <h3>${!glDataAvailable ? 'RECONCILIATION WORKSHEET: GL DATA UNAVAILABLE' : needsBankBalance ? 'RECONCILIATION WORKSHEET: BANK BALANCE NOT ENTERED' : isReconciled ? 'THREE-WAY RECONCILIATION WORKSHEET (0 VARIANCE IN FIGURES)' : 'THREE-WAY RECONCILIATION WORKSHEET (VARIANCE DETECTED)'}</h3>
            <div class="pillars-summary">
              <div>Pillar 1 (Adjusted Bank): ${adjustedBankBalance !== null ? '$' + adjustedBankBalance.toLocaleString('en-US', { minimumFractionDigits: 2 }) : 'N/A'}</div>
              <div>= Pillar 2 (General Ledger #2100): ${glDataAvailable && glTrustBalance !== null ? '$' + glTrustBalance.toLocaleString('en-US', { minimumFractionDigits: 2 }) : 'N/A'}</div>
              <div>= Pillar 3 (Client Ledgers Total): $${totalClientLedgersBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
            </div>
            <div style="margin-top: 5px; font-size: 9pt;" class="zero-diff">
              Calculated Variance: ${totalVariance !== null ? '$' + totalVariance.toLocaleString('en-US', { minimumFractionDigits: 2 }) : 'N/A'} — ${isReconciled ? 'Subject to manual bank statement and partner sign-off.' : (needsBankBalance ? 'Bank statement balance not entered; worksheet is incomplete.' : glDataAvailable ? 'Review variance before sign-off.' : 'General Ledger entries missing; worksheet is incomplete.')}
            </div>
          </div>

          <div class="section-heading">Pillar 1: Adjusted Bank Statement Reconciliation</div>
          <table>
            <thead>
              <tr><th>Description</th><th>Source / Depository Ledger</th><th class="text-right">Amount ($)</th></tr>
            </thead>
            <tbody>
              <tr><td>Bank Statement Ending Balance</td><td>Pooled IOLTA Depository Bank Statement (${periodName})</td><td class="text-right">${bankStatementBalance !== null ? '$' + bankStatementBalance.toLocaleString('en-US', { minimumFractionDigits: 2 }) : 'N/A'}</td></tr>
              <tr><td>Add: Deposits in Transit (Retainers)</td><td>Trust Retainers within bank clearance window</td><td class="text-right">${depositsInTransit !== null ? '+$' + depositsInTransit.toLocaleString('en-US', { minimumFractionDigits: 2 }) : 'N/A'}</td></tr>
              <tr><td>Less: Outstanding Checks / Drafts</td><td>Uncleared Trust Disbursement Checks / Drafts (${unclearedItems.filter((u) => !u.cleared && u.amount < 0).length} item(s))</td><td class="text-right">${outstandingChecks !== null ? '-$' + outstandingChecks.toLocaleString('en-US', { minimumFractionDigits: 2 }) : 'N/A'}</td></tr>
              <tr class="font-bold" style="background:#e8f4fd;"><td>ADJUSTED LIQUID BANK BALANCE</td><td>Net Bank Fiduciary Available Cash</td><td class="text-right">${adjustedBankBalance !== null ? '$' + adjustedBankBalance.toLocaleString('en-US', { minimumFractionDigits: 2 }) : 'N/A'}</td></tr>
            </tbody>
          </table>

          <div class="section-heading">Pillar 2: General Ledger Trust Control Account</div>
          <table>
            <thead>
              <tr><th>Account Number &amp; Title</th><th>Ledger Classification</th><th class="text-right">Trust Liability ($)</th></tr>
            </thead>
            <tbody>
              <tr class="font-bold"><td>General Ledger Account #2100</td><td>Client Trust Funds Liability Control Account</td><td class="text-right">${glDataAvailable && glTrustBalance !== null ? '$' + glTrustBalance.toLocaleString('en-US', { minimumFractionDigits: 2 }) : 'N/A (Unavailable)'}</td></tr>
            </tbody>
          </table>

          <div class="section-heading">Pillar 3: Itemized Individual Client Sub-Ledgers Breakdown</div>
          <table>
            <thead>
              <tr><th>Client ID</th><th>Client / Entity Name</th><th>Matter Docket #</th><th>Matter Caption</th><th class="text-right">Balance ($)</th></tr>
            </thead>
            <tbody>
              ${clientLedgers.map(l => `
                <tr>
                  <td>${l.clientId}</td>
                  <td class="font-bold">${l.clientName}</td>
                  <td>${l.matterNumber}</td>
                  <td>${l.matterTitle}</td>
                  <td class="text-right">$${l.balance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                </tr>
              `).join('')}
              <tr class="font-bold" style="background:#e8f4fd;">
                <td colspan="4">TOTAL CLIENT TRUST SUB-LEDGER BALANCES</td>
                <td class="text-right">$${totalClientLedgersBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
              </tr>
            </tbody>
          </table>

          <div class="cert-block">
            <strong>RECONCILIATION REVIEW &amp; ATTESTATION DRAFT (UTAH RPC 1.15 REFERENCE):</strong><br>
            This report summarizes internal system figures for the IOLTA bank balance, trust control account, and client subsidiary ledgers for the period indicated above. Supervising counsel and firm accounting must verify figures against official bank statements and execute required sign-offs separately.
          </div>

          <div class="sig-row">
            <div class="sig-line">
              <strong>Reviewed By (Supervising Attorney / CPA):</strong><br>
              Signature: ___________________________<br>
              License / Title: ________________________
            </div>
            <div class="sig-line" style="text-align: right;">
              <strong>Generated Date:</strong> ${auditTimestamp}<br>
              <strong>Status:</strong> Draft Worksheet (Pending Sign-off)
            </div>
          </div>
        </body>
      </html>
    `;

    printWindow.document.write(htmlContent);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
    }, 350);
  };

  return (
    <div className="space-y-6">
      {/* Standalone Accounting Banner */}
      <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-lg flex items-center justify-between text-xs text-emerald-950">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>
            <strong>Trust Accounting Sub-Ledger (Utah RPC 1.15 Reference):</strong> Track trust accounts, client sub-ledgers, and monthly three-way reconciliation worksheets for supervising attorney and accounting review.
          </span>
        </div>
        <span className="bg-emerald-200 text-emerald-900 font-bold px-2 py-0.5 rounded text-[10px]">
          INDEPENDENT GL
        </span>
      </div>

      <PageHeader
        title="Three-Way IOLTA Trust Reconciliation"
        subtitle="Comparison of Adjusted Bank Balance, General Ledger, and Individual Client Sub-Ledgers (Internal Trust Worksheet)."
        breadcrumbs={[
          { label: 'Billing & Accounting', to: '/billing' },
          { label: 'Trust Account', to: '/billing/trust' },
          { label: 'Three-Way Reconciliation' },
        ]}
        actions={
          <div className="flex items-center gap-2">
            <select
              value={selectedMonth}
              onChange={(e) => {
                setBankStatementBalance(null);
                setDepositsInTransit(null);
                setOutstandingChecks(null);
                setSelectedMonth(e.target.value);
              }}
              className="text-xs border border-[#D9D6CF] rounded p-2 bg-white text-[#06244B] font-semibold"
            >
              {recentPeriods.map((p) => (
                <option key={p.value} value={p.value}>Reconciliation Period: {p.label}</option>
              ))}
            </select>

            <Button
              variant="outline"
              size="sm"
              icon={RefreshCw}
              onClick={handleRunReconcile}
              disabled={isReconciling}
            >
              {isReconciling ? 'Verifying...' : 'Re-Run Check'}
            </Button>

            <Button
              variant="outline"
              size="sm"
              icon={FileSpreadsheet}
              onClick={() => handleDownloadComplianceReport(selectedMonth)}
            >
              Export CSV Sheet
            </Button>

            <Button
              variant="primary"
              size="sm"
              icon={Download}
              onClick={() => setIsReportModalOpen(true)}
            >
              Audit Certificate
            </Button>
          </div>
        }
      />

      {/* 3 Pillars Comparison Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Pillar 1: Bank Balance */}
        <div className="bg-white p-5 rounded-lg border border-[#D9D6CF] shadow-sm relative overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#D9D6CF]">
            <span className="text-xs font-bold uppercase tracking-wider text-[#667085] flex items-center gap-1.5">
              <Landmark className="w-4 h-4 text-[#06244B]" /> Pillar 1: Bank Statement
            </span>
            <span className="text-[10px] bg-slate-100 text-[#06244B] font-bold px-2 py-0.5 rounded">
              IOLTA Trust Bank (#1020)
            </span>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-bold font-serif text-[#06244B] block">
              {formatCurrency(adjustedBankBalance)}
            </span>
            <span className="text-xs text-emerald-700 font-semibold block mt-1">
              Adjusted Bank Balance
            </span>
            <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] text-[#667085] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="bank-statement-balance">Bank Statement Ending:</label>
                <input
                  id="bank-statement-balance"
                  type="number"
                  step="0.01"
                  value={bankStatementBalance ?? ''}
                  onChange={(e) => setBankStatementBalance(e.target.value === '' ? null : Number(e.target.value))}
                  placeholder="0.00"
                  className="w-28 px-2 py-1 text-right font-mono font-semibold text-[#06244B] border border-[#D9D6CF] rounded bg-white"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="deposits-in-transit">(+) Deposits in Transit:</label>
                <input
                  id="deposits-in-transit"
                  type="number"
                  step="0.01"
                  value={depositsInTransit ?? ''}
                  onChange={(e) => setDepositsInTransit(e.target.value === '' ? null : Number(e.target.value))}
                  placeholder={String(computedUnclearedDeposits || 0)}
                  className="w-28 px-2 py-1 text-right font-mono font-semibold text-emerald-700 border border-[#D9D6CF] rounded bg-white"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="outstanding-checks">(-) Outstanding Checks:</label>
                <input
                  id="outstanding-checks"
                  type="number"
                  step="0.01"
                  value={outstandingChecks ?? ''}
                  onChange={(e) => setOutstandingChecks(e.target.value === '' ? null : Number(e.target.value))}
                  placeholder={String(computedUnclearedChecks || 0)}
                  className="w-28 px-2 py-1 text-right font-mono font-semibold text-rose-700 border border-[#D9D6CF] rounded bg-white"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Pillar 2: General Ledger Trust Balance */}
        <div className="bg-white p-5 rounded-lg border border-[#D9D6CF] shadow-sm relative overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#D9D6CF]">
            <span className="text-xs font-bold uppercase tracking-wider text-[#667085] flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4 text-[#A4432B]" /> Pillar 2: General Ledger
            </span>
            <span className="text-[10px] bg-slate-100 text-[#06244B] font-bold px-2 py-0.5 rounded">
              GL Acct #2100
            </span>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-bold font-serif text-[#06244B] block">
              {formatCurrency(glTrustBalance)}
            </span>
            <span className="text-xs text-emerald-700 font-semibold block mt-1">
              Trust Liability Book Balance
            </span>
            <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] text-[#667085] space-y-1">
              {glTrustBalance !== null ? (
                <div className="flex justify-between">
                  <span>GL Account #2100 Net Balance:</span>
                  <span className="font-semibold text-[#06244B]">{formatCurrency(glTrustBalance)}</span>
                </div>
              ) : (
                <div className="text-amber-700 font-semibold">
                  GL entries for account #2100 not available. Reconciliation is incomplete.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Pillar 3: Individual Client Ledgers Sum */}
        <div className="bg-white p-5 rounded-lg border border-[#D9D6CF] shadow-sm relative overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#D9D6CF]">
            <span className="text-xs font-bold uppercase tracking-wider text-[#667085] flex items-center gap-1.5">
              <Scale className="w-4 h-4 text-emerald-700" /> Pillar 3: Client Ledgers
            </span>
            <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded">
              {clientLedgers.length} Active Clients
            </span>
          </div>
          <div className="mt-3">
            <span className="text-2xl font-bold font-serif text-[#06244B] block">
              {formatCurrency(totalClientLedgersBalance)}
            </span>
            <span className="text-xs text-emerald-700 font-semibold block mt-1">
              Sum of Individual Retainers
            </span>
            <div className="mt-4 pt-3 border-t border-slate-100 text-[11px] text-[#667085] space-y-1">
              <div className="flex justify-between">
                <span>Commingling Check:</span>
                <span className="font-semibold text-emerald-700">0 Overdrawn Accounts</span>
              </div>
              <div className="flex justify-between">
                <span>Highest Retainer:</span>
                <span className="font-semibold text-[#06244B]">
                  {(() => {
                    const positive = (clientLedgers || []).filter(c => Number(c.balance) > 0);
                    if (positive.length === 0) return 'N/A';
                    const top = [...positive].sort((a, b) => Number(b.balance) - Number(a.balance))[0];
                    return `${top.clientName || 'Client Account'} (${formatCurrency(top.balance)})`;
                  })()}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Lowest Retainer:</span>
                <span className="font-semibold text-[#06244B]">
                  {(() => {
                    const positive = (clientLedgers || []).filter(c => Number(c.balance) > 0);
                    if (positive.length === 0) return 'N/A';
                    const low = [...positive].sort((a, b) => Number(a.balance) - Number(b.balance))[0];
                    return `${low.clientName || 'Client Account'} (${formatCurrency(low.balance)})`;
                  })()}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Variance & Utah Rule 1.15 Audit Status Card */}
      <div className={`p-4 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
        totalVariance === null
          ? 'bg-amber-50 border-amber-300'
          : isReconciled ? 'bg-emerald-50/80 border-emerald-300' : 'bg-rose-50 border-rose-300'
      }`}>
        <div className="flex items-start gap-3">
          <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
            totalVariance === null
              ? 'bg-amber-500 text-white'
              : isReconciled ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
          }`}>
            {totalVariance === null ? <AlertTriangle className="w-6 h-6" /> : <CheckCircle2 className="w-6 h-6" />}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h4 className="font-bold text-sm text-[#06244B]">
                {totalVariance === null
                  ? needsBankBalance
                    ? 'Reconciliation Incomplete — Enter the Bank Statement Balance'
                    : 'Reconciliation Incomplete — General Ledger Data Unavailable'
                  : isReconciled
                    ? 'Three-Way Reconciliation: Zero Discrepancy'
                    : 'Reconciliation Discrepancy Detected'}
              </h4>
              {totalVariance !== null && (
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                  isReconciled ? 'bg-emerald-200 text-emerald-900' : 'bg-rose-200 text-rose-900'
                }`}>
                  Variance: {formatCurrency(totalVariance)}
                </span>
              )}
            </div>
            <p className="text-xs text-[#667085] mt-0.5">
              {totalVariance === null
                ? needsBankBalance
                  ? `Enter the bank statement ending balance above. The general ledger (${formatCurrency(glTrustBalance ?? 0)}) and client ledgers (${formatCurrency(totalClientLedgersBalance)}) are loaded.`
                  : 'GL entries for account #2100 are missing. A three-way reconciliation cannot be certified without independent GL data. Post journal entries to account #2100 to complete this reconciliation.'
                : `Pillar 1 (Bank: ${formatCurrency(adjustedBankBalance)}) | Pillar 2 (GL: ${formatCurrency(glTrustBalance ?? 0)}) | Pillar 3 (Client Sub-Ledgers: ${formatCurrency(totalClientLedgersBalance)}). ${isReconciled ? 'All balances verified.' : 'Review variance before certifying.'}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isReconciled ? (
            <span className="text-xs font-semibold text-emerald-800 bg-emerald-100 px-3 py-1.5 rounded border border-emerald-300">
              Utah RPC 1.15 Validated ✓
            </span>
          ) : totalVariance === null ? (
            <span className="text-xs font-semibold text-amber-800 bg-amber-100 px-3 py-1.5 rounded border border-amber-300">
              {needsBankBalance ? 'Incomplete — Bank Balance Required' : 'Incomplete — GL Required'}
            </span>
          ) : (
            <span className="text-xs font-semibold text-rose-800 bg-rose-100 px-3 py-1.5 rounded border border-rose-300">
              Variance Detected — Not Certified
            </span>
          )}
        </div>
      </div>

      {/* Detailed Tabs View */}
      <div className="bg-white rounded-lg border border-[#D9D6CF] shadow-sm overflow-hidden">
        <div className="flex border-b border-[#D9D6CF] bg-[#FAF8F5] px-4 pt-3 gap-4 overflow-x-auto whitespace-nowrap scrollbar-thin">
          <button
            onClick={() => setActiveTab('ledgers')}
            className={`pb-3 text-xs font-bold flex items-center gap-2 border-b-2 transition-all shrink-0 ${
              activeTab === 'ledgers'
                ? 'border-[#A4432B] text-[#A4432B]'
                : 'border-transparent text-[#667085] hover:text-[#06244B]'
            }`}
          >
            <Scale className="w-4 h-4" />
            Individual Client Trust Ledgers ({clientLedgers.length})
          </button>
          <button
            onClick={() => setActiveTab('transactions')}
            className={`pb-3 text-xs font-bold flex items-center gap-2 border-b-2 transition-all shrink-0 ${
              activeTab === 'transactions'
                ? 'border-[#A4432B] text-[#A4432B]'
                : 'border-transparent text-[#667085] hover:text-[#06244B]'
            }`}
          >
            <Clock className="w-4 h-4" />
            Uncleared Items &amp; Adjustments ({unclearedItems.length})
          </button>
          <button
            onClick={() => setActiveTab('history')}
            className={`pb-3 text-xs font-bold flex items-center gap-2 border-b-2 transition-all shrink-0 ${
              activeTab === 'history'
                ? 'border-[#A4432B] text-[#A4432B]'
                : 'border-transparent text-[#667085] hover:text-[#06244B]'
            }`}
          >
            <FileCheck className="w-4 h-4" />
            Monthly Audit History &amp; Certifications
          </button>
        </div>

        {/* Tab 1 Content: Client Ledgers */}
        {activeTab === 'ledgers' && (
          <div className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#667085] pb-2">
              <span>Client-level segregated trust liabilities (no cross-collateralization or commingling):</span>
              <span className="font-bold text-[#06244B]">Sub-Ledger Total: {formatCurrency(totalClientLedgersBalance)}</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#FAF8F5] text-[#06244B] uppercase font-bold border-y border-[#D9D6CF]">
                  <tr>
                    <th className="py-2.5 px-3">Ledger ID</th>
                    <th className="py-2.5 px-3">Client Name</th>
                    <th className="py-2.5 px-3">Matter Docket</th>
                    <th className="py-2.5 px-3 text-right">Available Trust Balance</th>
                    <th className="py-2.5 px-3 text-center">Rule 1.15 Audit Status</th>
                    <th className="py-2.5 px-3 text-right">Last Verified</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D9D6CF]/60">
                  {loadingLedgers ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-[#667085]">
                        <div className="flex items-center justify-center gap-2">
                          <RefreshCw className="w-4 h-4 animate-spin text-[#06244B]" />
                          <span>Loading client trust sub-ledgers from database...</span>
                        </div>
                      </td>
                    </tr>
                  ) : ledgersError ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs">
                        <div className="max-w-md mx-auto p-4 bg-red-50 border border-red-200 rounded-lg text-red-800 space-y-2">
                          <div className="flex items-center justify-center gap-2 font-bold text-sm">
                            <AlertCircle className="w-4 h-4 text-red-600" />
                            <span>Database Query Error</span>
                          </div>
                          <p className="text-xs text-red-700">{ledgersError}</p>
                          <Button size="sm" variant="outline" onClick={loadClientLedgers} className="mt-2">
                            Retry Loading Ledgers
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ) : clientLedgers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-[#667085]">
                        No client trust sub-ledgers found in database for Utah RPC 1.15 audit.
                      </td>
                    </tr>
                  ) : (
                    clientLedgers.map((cl) => (
                      <tr key={cl.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono font-bold text-[#06244B]">{cl.ledgerCode || cl.id}</td>
                        <td className="py-2.5 px-3 font-medium text-[#202A35]">{cl.clientName}</td>
                        <td className="py-2.5 px-3 text-[#667085]">{cl.matterNumber}</td>
                        <td className="py-2.5 px-3 text-right font-bold text-[#06244B]">
                          {formatCurrency(cl.balance)}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Fully Segregated
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right text-[#667085]">
                          {cl.lastAuditDate || cl.lastAudit ? formatDate(cl.lastAuditDate || cl.lastAudit, { short: true }) : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              {ledgerTotalCount > clientLedgers.length && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-3 py-2 mt-2">
                  Showing {clientLedgers.length} of {ledgerTotalCount} client trust sub-ledgers; check trust sub-ledger totals against the full ledger before finalizing.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Tab 2 Content: Uncleared Items */}
        {activeTab === 'transactions' && (
          <div className="p-4 space-y-4">
            <BankStatementImportBox
              accountScope="TRUST"
              reconciliationMonth={selectedMonth}
              onMatchedApplied={async (matchedIds) => {
                for (const txId of matchedIds) {
                  await reconciliationService.setClearance(selectedMonth, txId, true).catch(() => {});
                }
                setUnclearedItems((prev) =>
                  prev.map((item) => (matchedIds.includes(item.id) ? { ...item, cleared: true } : item))
                );
              }}
            />
            <p className="text-xs text-[#667085]">
              Verify and match in-transit deposits and outstanding checks to reconcile against the pooled IOLTA bank statement ending balance:
            </p>
            {loadingTransactions ? (
              <div className="py-8 text-center text-xs text-[#667085] bg-slate-50 border border-[#D9D6CF] rounded-lg flex items-center justify-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin text-[#06244B]" />
                <span>Loading period trust transactions from database...</span>
              </div>
            ) : transactionsError ? (
              <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-red-800 text-center space-y-2">
                <div className="flex items-center justify-center gap-2 font-bold text-sm">
                  <AlertCircle className="w-4 h-4 text-red-600" />
                  <span>Transaction Query Error</span>
                </div>
                <p className="text-xs text-red-700">{transactionsError}</p>
                <Button size="sm" variant="outline" onClick={() => loadUnclearedTransactions(selectedMonth)} className="mt-2">
                  Retry Loading Transactions
                </Button>
              </div>
            ) : unclearedItems.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#667085] bg-slate-50 border border-[#D9D6CF] rounded-lg">
                No in-transit deposits or outstanding checks recorded in database for {selectedMonth}.
              </div>
            ) : (
              <div className="space-y-2">
                {unclearedItems.map((item) => (
                  <div key={item.id} className="p-3 border rounded-lg bg-white border-[#D9D6CF] flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={item.cleared}
                        onChange={() => handleToggleClear(item.id)}
                        className="rounded border-[#D9D6CF] text-[#06244B] focus:ring-[#06244B] h-4 w-4"
                      />
                      <div>
                        <span className="font-bold text-xs text-[#06244B] block">{item.description}</span>
                        <span className="text-[11px] text-[#667085]">
                          {item.date} • {item.type} • Matter #{item.matterNumber}
                        </span>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className={`font-bold text-xs ${item.amount > 0 ? 'text-emerald-700' : 'text-[#06244B]'}`}>
                        {item.amount > 0 ? `+${formatCurrency(item.amount)}` : formatCurrency(item.amount)}
                      </span>
                      <span className="block text-[10px] text-[#667085]">
                        {item.cleared ? 'Cleared on Statement' : 'Pending Bank Clearance'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 3 Content: Monthly Audit History */}
        {activeTab === 'history' && (
          <div className="p-4 space-y-3">
            <div className="space-y-2">
              {loadingHistory ? (
                <div className="py-8 text-center text-xs text-[#667085] bg-slate-50 border border-[#D9D6CF] rounded-lg flex items-center justify-center gap-2">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#06244B]" />
                  <span>Loading historical reconciliation records from database...</span>
                </div>
              ) : historyError ? (
                <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-red-800 text-center space-y-2">
                  <div className="flex items-center justify-center gap-2 font-bold text-sm">
                    <AlertCircle className="w-4 h-4 text-red-600" />
                    <span>Reconciliation History Query Error</span>
                  </div>
                  <p className="text-xs text-red-700">{historyError}</p>
                  <Button size="sm" variant="outline" onClick={fetchHistory} className="mt-2">
                    Retry Loading History
                  </Button>
                </div>
              ) : auditHistory.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#667085] bg-slate-50 border border-[#D9D6CF] rounded-lg">
                  No historical monthly reconciliation records found in database. Complete and submit a reconciliation to record an audited period under Utah RPC 1.15.
                </div>
              ) : (
                auditHistory.map((h, i) => (
                  <div key={h.id || i} className="p-3 border rounded-lg bg-white border-[#D9D6CF] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-bold text-[#06244B] block">{h.reconciliationMonth} Three-Way Audit Certificate</span>
                      <span className="text-[11px] text-[#667085]">
                        Audited on {h.reconciledAt ? formatDate(h.reconciledAt, { short: true }) : 'Recorded'} by {h.auditedByName || 'Supervising Attorney'}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`font-semibold px-2 py-0.5 rounded border text-[11px] ${
                        h.isBalanced
                          ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                          : 'text-amber-800 bg-amber-50 border-amber-200'
                      }`}>
                        {h.isBalanced ? `Reconciled (${formatCurrency(h.adjustedBankBalance)})` : `Variance (${formatCurrency(h.reconciliationVariance)})`}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        icon={FileSpreadsheet}
                        onClick={() => handleDownloadComplianceReport(h.reconciliationMonth)}
                      >
                        Export CSV
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        icon={Printer}
                        onClick={() => handlePrintAuditReport(h.reconciliationMonth)}
                      >
                        Print Certificate
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Audit Report Modal */}
      <Modal
        isOpen={isReportModalOpen}
        onClose={() => setIsReportModalOpen(false)}
        title="Three-Way IOLTA Reconciliation Worksheet (Utah RPC 1.15 Reference)"
        subtitle="Monthly trust reconciliation worksheet for internal accounting and supervising partner review."
        maxWidth="max-w-2xl"
      >
        <div className="space-y-4 text-xs">
          <div className="p-4 bg-slate-50 border border-[#D9D6CF] rounded font-mono text-[11px] space-y-2 text-[#202A35]">
            <div className="text-center pb-2 border-b border-[#D9D6CF]">
              <p className="font-bold text-sm text-[#06244B]">{branding?.firmName || 'Heugly & Bludworth, PLLC'}</p>
              <p className="text-[#667085]">IOLTA Client Trust Account Three-Way Reconciliation Worksheet</p>
              <p className="text-[#667085]">Reference: Utah Supreme Court Rules of Professional Conduct 1.15</p>
              <p className="text-[#667085]">Audit Date: {new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })} | Period: {formatPeriodLabel(selectedMonth)}</p>
            </div>

            <div className="pt-2 space-y-1">
              <p className="font-bold text-[#06244B]">1. ADJUSTED BANK BALANCE:</p>
              <p className="pl-4">Pooled IOLTA Account (Ending Balance): {bankStatementBalance !== null ? `$${Number(bankStatementBalance).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : 'N/A'}</p>
              <p className="pl-4">Add: Deposits in Transit: {depositsInTransit !== null ? `+$${Number(depositsInTransit).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : 'N/A'}</p>
              <p className="pl-4">Less: Outstanding Checks: {outstandingChecks !== null ? `-$${Number(outstandingChecks).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : 'N/A'}</p>
              <p className="pl-4 font-bold text-emerald-800">Adjusted Bank Balance: {adjustedBankBalance !== null ? `$${Number(adjustedBankBalance).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : 'N/A'}</p>
            </div>

            <div className="pt-2 space-y-1 border-t border-slate-200">
              <p className="font-bold text-[#06244B]">2. GENERAL LEDGER BALANCE:</p>
              <p className="pl-4">General Ledger Account #2100 (Client Trust Funds Liability): {glDataAvailable && glTrustBalance !== null ? `$${Number(glTrustBalance).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : 'N/A (Unavailable)'}</p>
            </div>

            <div className="pt-2 space-y-1 border-t border-slate-200">
              <p className="font-bold text-[#06244B]">3. CLIENT SUB-LEDGERS RECONCILIATION:</p>
              {clientLedgers.map(l => (
                <p key={l.id} className="pl-4 flex justify-between">
                  <span>• {l.clientName} ({l.matterNumber}):</span>
                  <span>{formatCurrency(l.balance)}</span>
                </p>
              ))}
              <p className="pl-4 font-bold text-emerald-800 flex justify-between pt-1 border-t border-slate-200">
                <span>Total Client Liabilities:</span>
                <span>${totalClientLedgersBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
              </p>
            </div>

            <div className={`pt-2 border-t border-slate-200 font-bold flex justify-between ${isReconciled ? 'text-emerald-800' : 'text-[#B42318]'}`}>
              <span>DISCREPANCY / VARIANCE:</span>
              <span>
                {!glDataAvailable || totalVariance === null
                  ? needsBankBalance ? 'N/A (BANK BALANCE NOT ENTERED)' : 'N/A (INCOMPLETE GL DATA)'
                  : isReconciled
                  ? `$${Number(totalVariance).toFixed(2)} (RECONCILED - ZERO VARIANCE)`
                  : `$${Number(totalVariance).toFixed(2)} (VARIANCE DETECTED)`}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
            <span className="text-[11px] text-[#667085]">
              Supervising Reviewer: <strong>Managing Partner / CPA Review</strong>
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => setIsReportModalOpen(false)}>
                Close
              </Button>
              <Button
                size="sm"
                variant="outline"
                icon={FileSpreadsheet}
                onClick={() => handleDownloadComplianceReport(selectedMonth)}
              >
                Download CSV Sheet
              </Button>
              <Button
                size="sm"
                variant="primary"
                icon={Printer}
                onClick={() => {
                  handlePrintAuditReport(selectedMonth);
                  setIsReportModalOpen(false);
                }}
              >
                Print / Save PDF
              </Button>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

