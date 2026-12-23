import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ShieldAlert,
  ShieldCheck,
  Landmark,
  Lock,
  AlertCircle,
  Clock,
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  FileCheck,
  CheckCircle2,
  DollarSign,
  FileText,
  Scale
} from 'lucide-react';
import { trustService } from '../../../services/trustService';
import { reconciliationService } from '../../../services/reconciliationService';
import { useMatters } from '../../../context/MatterContext';
import { useClients } from '../../../context/ClientContext';
import { PageHeader } from '../../../components/shared/PageHeader';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { Input } from '../../../components/ui/Input';
import { useToast } from '../../../components/ui/Toast';
import { formatCurrency } from '../../../utils/formatCurrency';
import { TrustApprovalsPanel } from '../components/TrustApprovalsPanel';
import { TrustTransferModal } from '../components/TrustTransferModal';

export function TrustAccount() {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const { matters, refreshMatters } = useMatters();
  const { clients, refreshClients } = useClients();

  const [ledgers, setLedgers] = useState([]);
  const [bankAccounts, setBankAccounts] = useState([]);
  const [selectedBankAccountId, setSelectedBankAccountId] = useState('');
  const [isBankModalOpen, setIsBankModalOpen] = useState(false);
  const [bankForm, setBankForm] = useState({ accountName: '', bankName: '', accountNumberLast4: '', isPrimary: true });
  const [returnTarget, setReturnTarget] = useState(null);
  const [returnReason, setReturnReason] = useState('');
  const [depositClearanceStatus, setDepositClearanceStatus] = useState('CLEARED');
  const [depositAvailableAt, setDepositAvailableAt] = useState('');
  // Start in a loading state so the page never shows $0.00 / "No audit" before the API answers
  const [loading, setLoading] = useState(true);
  const [latestRecon, setLatestRecon] = useState(null);
  const [reconLoading, setReconLoading] = useState(true);
  const [reconError, setReconError] = useState(null);

  const loadLatestReconciliation = async () => {
    try {
      setReconLoading(true);
      setReconError(null);
      const history = await reconciliationService.getHistory();
      setLatestRecon(Array.isArray(history) && history.length > 0 ? history[0] : null);
    } catch (err) {
      setReconError(err?.message || 'Failed to load reconciliation records from the database.');
      setLatestRecon(null);
    } finally {
      setReconLoading(false);
    }
  };

  useEffect(() => {
    loadLatestReconciliation();
  }, []);

  const loadBankAccounts = async () => {
    try {
      const list = await trustService.listBankAccounts();
      setBankAccounts(Array.isArray(list) ? list : []);
    } catch {
      setBankAccounts([]);
    }
  };

  const loadLedgers = async (bankAccountFilter = selectedBankAccountId) => {
    try {
      setLoading(true);
      const data = await trustService.getLedgers({
        limit: 100,
        ...(bankAccountFilter ? { trustBankAccountId: bankAccountFilter } : {}),
      });
      if (Array.isArray(data?.ledgers)) {
        setLedgers(
          data.ledgers.map((l) => ({
            id: l.id,
            matterId: l.matterId,
            clientId: l.clientId,
            trustBankAccountId: l.trustBankAccountId || null,
            trustBankAccountName: l.trustBankAccountName || null,
            // The ledger API returns client/matter details as flat fields.
            clientName: l.clientName || l.client?.name || 'Client Entity',
            clientNumber: l.clientNumber || l.client?.clientNumber,
            matterNumber: l.matterNumber || l.matter?.matterNumber || l.ledgerCode || 'Matter',
            matterTitle: l.matterTitle || l.matter?.title || 'Matter Sub-Ledger',
            balance: Number(l.balance) || 0,
            pendingBalance: Number(l.pendingBalance) || 0,
            availableBalance: l.availableBalance !== undefined ? Number(l.availableBalance) : Number(l.balance) || 0,
            escrowPurpose: 'General Retainer & Expert Deposition Reserve (IOLTA)',
            lastTransactionDate: l.lastAuditDate ? new Date(l.lastAuditDate).toISOString().split('T')[0] : 'N/A',
            status: Number(l.pendingBalance) > 0 ? 'Partial Pending Hold' : 'In Compliance',
          }))
        );
      }
    } catch (err) {
      console.warn('Could not load trust ledgers from API:', err?.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBankAccounts();
    loadLedgers();
    if (matters.length === 0) refreshMatters();
    if (clients.length === 0) refreshClients();
  }, []);

  // Merge live database trust sub-ledgers with all active matter files
  const combinedLedgers = useMemo(() => {
    const existingMatterIds = new Set();
    const result = [];

    (ledgers || []).forEach((l) => {
      if (l.matterId) existingMatterIds.add(l.matterId);
      result.push(l);
    });

    (matters || []).forEach((m) => {
      if (!existingMatterIds.has(m.id)) {
        const clientObj = clients.find((c) => c.id === m.clientId || c.clientNumber === m.clientId);
        result.push({
          id: m.id,
          matterId: m.id,
          clientId: m.clientId,
          clientName: clientObj?.name || m.client?.name || m.clientName || 'Client Entity',
          clientNumber: clientObj?.clientNumber || m.clientId,
          matterNumber: m.matterNumber || 'Matter',
          matterTitle: m.title || 'Legal Matter',
          balance: 0,
          escrowPurpose: 'General Retainer & Expert Deposition Reserve (IOLTA)',
          lastTransactionDate: 'Pending Deposit',
          status: 'No Ledger Yet',
          isPlaceholder: true,
        });
      }
    });

    return result;
  }, [ledgers, matters, clients]);

  const [transactions, setTransactions] = useState([]);
  const [txLoading, setTxLoading] = useState(false);
  const [reverseTarget, setReverseTarget] = useState(null);
  const [reverseReason, setReverseReason] = useState('');
  const [isDepositOpen, setIsDepositOpen] = useState(false);
  const [isDisburseOpen, setIsDisburseOpen] = useState(false);
  const [isTransferOpen, setIsTransferOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedLedgerId, setSelectedLedgerId] = useState('');
  const [amount, setAmount] = useState(1000);
  const [reference, setReference] = useState('');
  const [purposeInput, setPurposeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadTransactions = async () => {
    try {
      setTxLoading(true);
      const txRes = await trustService.getTransactions({ limit: 50 });
      const list = Array.isArray(txRes) ? txRes : (txRes?.transactions || txRes?.data || []);
      setTransactions(Array.isArray(list) ? list : []);
    } catch {
      setTransactions([]);
    } finally {
      setTxLoading(false);
    }
  };

  useEffect(() => {
    loadTransactions();
  }, []);

  useEffect(() => {
    if (!selectedLedgerId && combinedLedgers.length > 0) {
      setSelectedLedgerId(combinedLedgers[0].id);
    }
  }, [combinedLedgers, selectedLedgerId]);

  const totalTrustBalance = combinedLedgers.reduce((sum, item) => sum + item.balance, 0);
  const totalPendingBalance = combinedLedgers.reduce((sum, item) => sum + (Number(item.pendingBalance) || 0), 0);
  const totalAvailableBalance = Math.max(0, totalTrustBalance - totalPendingBalance);
  // Only sub-ledgers that exist in the trust database count as accounts; matters without one are shown as placeholders
  const activeLedgerCount = combinedLedgers.filter((l) => !l.isPlaceholder).length;

  const refreshTrust = async () => {
    await Promise.all([loadBankAccounts(), loadLedgers(), loadTransactions()]);
    setRefreshKey((k) => k + 1);
  };

  const submitDeposit = async (target, extraFlags = {}) => {
    const payload = {
      matterId: target.matterId,
      amount: Number(amount),
      clearanceStatus: depositClearanceStatus,
      ...(depositClearanceStatus === 'PENDING' && depositAvailableAt ? { availableAt: depositAvailableAt } : {}),
      ...(selectedBankAccountId ? { trustBankAccountId: selectedBankAccountId } : {}),
      ...(reference.trim() ? { sourceReference: reference.trim() } : {}),
      purpose: purposeInput.trim() || 'Retainer deposit to trust account',
      ...extraFlags,
    };
    await trustService.deposit(payload);
    await refreshTrust();
    addToast(`Client trust deposit of ${formatCurrency(amount)} (${depositClearanceStatus}) recorded successfully.`, 'success');
    setIsDepositOpen(false);
    setAmount(1000);
    setReference('');
    setPurposeInput('');
    setDepositClearanceStatus('CLEARED');
    setDepositAvailableAt('');
  };

  const handleDeposit = async (e) => {
    e.preventDefault();
    if (submitting || amount <= 0) return;
    const target = combinedLedgers.find((l) => l.id === selectedLedgerId) || combinedLedgers[0];
    if (!target?.matterId) {
      addToast('Selected sub-ledger is missing a linked Matter ID and cannot be persisted to the trust database.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await submitDeposit(target);
    } catch (err) {
      if (err?.code === 'DUPLICATE_TRUST_TRANSACTION') {
        const confirmed = window.confirm(`${err.message}\n\nClick OK to confirm this is an intentional second deposit and submit anyway.`);
        if (confirmed) {
          try {
            await submitDeposit(target, { confirmDuplicate: true });
            return;
          } catch (retryErr) {
            addToast(retryErr?.message || 'Failed to confirm duplicate deposit.', 'error');
            return;
          }
        }
      }
      addToast(err?.response?.data?.message || err?.message || 'Failed to deposit trust funds', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const submitDisbursement = async (target, extraFlags = {}) => {
    const payload = {
      matterId: target.matterId,
      amount: Number(amount),
      ...(reference.trim() ? { sourceReference: reference.trim() } : {}),
      purpose: purposeInput.trim() || 'Transfer earned fees to operating account',
      ...extraFlags,
    };
    const { sentForApproval } = await trustService.payOrRequest(() => trustService.disburse(payload), { requestType: 'DISBURSEMENT', ...payload });
    await refreshTrust();
    addToast(
      sentForApproval ? 'Sent to a second person for approval. No money has moved yet.' : `Trust disbursement of ${formatCurrency(amount)} recorded.`,
      'success'
    );
    setIsDisburseOpen(false);
    setAmount(1000);
    setReference('');
    setPurposeInput('');
  };

  const handleDisburse = async (e) => {
    e.preventDefault();
    if (submitting || amount <= 0) return;
    const target = combinedLedgers.find((l) => l.id === selectedLedgerId) || combinedLedgers[0];
    if (!target?.matterId) {
      addToast('Selected sub-ledger is missing a linked Matter ID and cannot be persisted to the trust database.', 'error');
      return;
    }
    if (target.balance < amount) {
      addToast('Cannot disburse more than the individual client ledger balance (Utah Rule 1.15 anti-commingling).', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await submitDisbursement(target);
    } catch (err) {
      const code = err?.code;
      if (code === 'DUPLICATE_TRUST_TRANSACTION' || code === 'OPEN_INVOICE_USE_PAYMENT') {
        const promptMsg =
          code === 'OPEN_INVOICE_USE_PAYMENT'
            ? `${err.message}\n\nOpen Invoices should normally be paid via Billing → Invoices. Click OK only if you intentionally want a direct trust disbursement (confirmNotInvoiced).`
            : `${err.message}\n\nClick OK to confirm this is an intentional second disbursement.`;
        if (window.confirm(promptMsg)) {
          try {
            await submitDisbursement(
              target,
              code === 'OPEN_INVOICE_USE_PAYMENT' ? { confirmNotInvoiced: true } : { confirmDuplicate: true }
            );
            return;
          } catch (retryErr) {
            addToast(retryErr?.message || 'Failed to confirm disbursement.', 'error');
            return;
          }
        }
      }
      addToast(err?.response?.data?.message || err?.message || 'Failed to disburse trust funds', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReverse = async (e) => {
    e.preventDefault();
    if (!reverseTarget?.id || submitting) return;
    if (reverseReason.trim().length < 10) {
      addToast('Correction reason must be at least 10 characters.', 'error');
      return;
    }
    if (!window.confirm(`Reverse trust transaction (${reverseTarget.transactionType} — ${formatCurrency(reverseTarget.amount)})? This will post opposite ledger entries and preserve the original record.`)) {
      return;
    }
    setSubmitting(true);
    try {
      await trustService.reverseTransaction(reverseTarget.id, reverseReason.trim());
      await refreshTrust();
      setReverseTarget(null);
      setReverseReason('');
      addToast('Trust transaction reversed with opposing ledger entries.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to reverse trust transaction.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearPendingDeposit = async (tx) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await trustService.clearPendingDeposit(tx.id);
      await refreshTrust();
      addToast(`Deposit ${tx.sourceReference} cleared and moved to available funds.`, 'success');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to clear pending deposit.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmReturnNsf = async (e) => {
    e.preventDefault();
    if (!returnTarget?.id || submitting) return;
    setSubmitting(true);
    try {
      await trustService.markDepositReturned(returnTarget.id, returnReason.trim());
      await refreshTrust();
      setReturnTarget(null);
      setReturnReason('');
      addToast('Deposit marked Returned / NSF and reversed in client & general ledgers.', 'warning');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to mark deposit returned.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveBankAccount = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      await trustService.createBankAccount(bankForm);
      await loadBankAccounts();
      setIsBankModalOpen(false);
      setBankForm({ accountName: '', bankName: '', accountNumberLast4: '', isPrimary: false });
      addToast('Trust bank account saved.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to save trust bank account.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* System of Record Banner */}
      <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-lg flex items-center justify-between text-xs text-emerald-950">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>
            <strong>Independent Internal Trust Ledger (CosmoLex Disconnected):</strong> Segregated client sub-ledgers and monthly three-way reconciliation operate independently here without requiring CosmoLex credentials. CosmoLex remains the firm&apos;s external financial System of Record until Dusten approves any transition.
          </span>
        </div>
        <span className="bg-amber-100 text-amber-900 font-bold px-2 py-0.5 rounded text-[10px] whitespace-nowrap">
          COSMOLEX DISCONNECTED (SOR)
        </span>
      </div>

      <PageHeader
        title="IOLTA &amp; Client Trust Account"
        subtitle="Individual client ledger segregation, earned retainer drawdowns, and three-way reconciliation status."
        breadcrumbs={[{ label: 'Billing & Accounting', to: '/billing' }, { label: 'Trust Account' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={Scale}
              onClick={() => navigate('/billing/reconciliation')}
            >
              3-Way Reconciliation Tool
            </Button>
            <Button
              variant="outline"
              size="sm"
              icon={ArrowDownLeft}
              onClick={() => setIsDepositOpen(true)}
            >
              Record Deposit
            </Button>
            <Button variant="outline" size="sm" icon={ArrowLeftRight} onClick={() => setIsTransferOpen(true)}>
              Transfer Between Matters
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={ArrowUpRight}
              onClick={() => setIsDisburseOpen(true)}
            >
              Disburse Earned Fees
            </Button>
          </div>
        }
      />

      {/* Metrics Row */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm">
          <span className="text-xs text-[#667085] uppercase font-bold block">Total Pooled IOLTA Balance</span>
          <span className="text-2xl font-bold text-[#06244B] mt-1 block">
            {loading && ledgers.length === 0 ? 'Loading…' : formatCurrency(totalTrustBalance)}
          </span>
          <span className="text-[11px] text-emerald-700 font-medium block">
            Available: {formatCurrency(totalAvailableBalance)} · Pending: {formatCurrency(totalPendingBalance)}
          </span>
        </div>
        <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm">
          <span className="text-xs text-[#667085] uppercase font-bold block">Segregated Client Ledgers</span>
          <span className="text-2xl font-bold text-[#06244B] mt-1 block">
            {loading && ledgers.length === 0 ? 'Loading…' : `${activeLedgerCount} Active Account${activeLedgerCount === 1 ? '' : 's'}`}
          </span>
          <span className="text-[11px] text-[#667085]">Zero commingling between client funds</span>
        </div>
        <div
          onClick={() => navigate('/billing/reconciliation')}
          className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm hover:border-[#A4432B] transition-all cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#667085] uppercase font-bold block">Three-Way Reconciliation</span>
            <span className="text-[10px] text-[#A4432B] font-semibold group-hover:underline">Open Tool &rarr;</span>
          </div>
          {reconLoading ? (
            <span className="text-sm text-[#667085] mt-1 block">Loading reconciliation…</span>
          ) : reconError ? (
            <>
              <span className="text-sm font-bold text-red-700 mt-1 block flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4" /> Unavailable
              </span>
              <span className="text-[11px] text-red-700">{reconError}</span>
            </>
          ) : !latestRecon ? (
            <>
              <span className="text-lg font-bold text-[#667085] mt-1 block">No reconciliation recorded</span>
              <span className="text-[11px] text-[#667085]">Open the tool to run and record a monthly reconciliation.</span>
            </>
          ) : (
            <>
              <span className={`text-2xl font-bold mt-1 block flex items-center gap-1.5 ${latestRecon.isBalanced ? 'text-emerald-700' : 'text-red-700'}`}>
                {latestRecon.isBalanced ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : <AlertCircle className="w-5 h-5" />}
                {latestRecon.isBalanced ? 'Balanced' : 'Variance'}
              </span>
              <span className="text-[11px] text-[#667085] block">
                {latestRecon.reconciliationMonth}: Bank {formatCurrency(latestRecon.adjustedBankBalance)} · GL {formatCurrency(latestRecon.glTrustLiabilityBalance)} · Sub-Ledgers {formatCurrency(latestRecon.clientSubledgersTotalBalance)}
              </span>
              <span className="text-[11px] text-[#667085] block">Variance: {formatCurrency(latestRecon.reconciliationVariance)}</span>
            </>
          )}
        </div>
        <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm">
          <span className="text-xs text-[#667085] uppercase font-bold block">Last Recorded Audit</span>
          <span className="text-lg font-bold text-[#06244B] mt-1 block">
            {reconLoading ? 'Loading…' : latestRecon?.reconciledAt ? new Date(latestRecon.reconciledAt).toLocaleDateString() : '—'}
          </span>
          <span className="text-[11px] text-[#667085]">
            {reconLoading ? '' : latestRecon?.auditedByName ? `Audited by ${latestRecon.auditedByName}` : 'No audit recorded yet'}
          </span>
        </div>
      </div>

      {/* Multiple IOLTA Trust Bank Accounts Bar */}
      <div className="bg-white p-4 rounded-lg border border-[#D9D6CF] shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Landmark className="w-4 h-4 text-[#06244B]" />
            <h3 className="font-bold text-sm text-[#06244B]">Designated Trust / IOLTA Bank Accounts</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedBankAccountId}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedBankAccountId(next);
                loadLedgers(next);
              }}
              className="text-xs p-1.5 rounded border border-[#D9D6CF] bg-white"
            >
              <option value="">All Trust Bank Accounts ({bankAccounts.length || 'Pooled GL 1020'})</option>
              {bankAccounts.map((ba) => (
                <option key={ba.id} value={ba.id}>
                  {ba.accountName} — {ba.bankName} (••••{ba.accountNumberLast4}) [{formatCurrency(ba.totalBalance)}]
                </option>
              ))}
            </select>
            <Button size="sm" variant="outline" icon={Plus} onClick={() => setIsBankModalOpen(true)}>
              Add Trust Bank Account
            </Button>
          </div>
        </div>
      </div>

      <TrustApprovalsPanel refreshKey={refreshKey} onPaid={refreshTrust} />

      {/* Segregated Ledgers Table */}
      <div className="bg-white rounded-lg border border-[#D9D6CF] shadow-sm overflow-hidden">
        <div className="p-4 border-b border-[#D9D6CF] flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-sm text-[#06244B]">
            Client-Level Segregated Trust Sub-Ledgers
          </h3>
          <span className="text-xs text-[#667085]">
            Individual client liability balances cannot be overdrawn or offset against other clients
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#F5F0E5] text-[#06244B] font-bold">
              <tr>
                <th className="p-3">Client &amp; ID</th>
                <th className="p-3">Matter Reference</th>
                <th className="p-3">Escrow Purpose</th>
                <th className="p-3">Last Activity</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Trust Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9D6CF]">
              {combinedLedgers.map(item => (
                <tr key={item.id} className="hover:bg-slate-50">
                  <td className="p-3 font-semibold text-[#06244B]">
                    <span className="block">{item.clientName}</span>
                    <span className="text-[11px] text-[#667085]">{item.clientNumber || item.clientId}</span>
                  </td>
                  <td className="p-3">
                    <span className="font-mono text-[11px] text-[#A4432B] font-bold block">{item.matterNumber}</span>
                    <span className="text-[11px] text-[#202A35] max-w-xs truncate block">{item.matterTitle}</span>
                  </td>
                  <td className="p-3 text-[#202A35]">{item.escrowPurpose}</td>
                  <td className="p-3 text-[#667085]">{item.lastTransactionDate}</td>
                  <td className="p-3">
                    <span className={`px-2 py-0.5 rounded font-semibold text-[10px] border ${item.isPlaceholder ? 'bg-slate-50 text-[#667085] border-slate-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}>
                      {item.status}
                    </span>
                  </td>
                  <td className="p-3 text-right font-bold text-sm text-emerald-800">
                    <div>{formatCurrency(item.balance)}</div>
                    {Number(item.pendingBalance) > 0 && (
                      <div className="text-[10px] font-medium text-amber-700">
                        Avail: {formatCurrency(item.availableBalance)} · Pend: {formatCurrency(item.pendingBalance)}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Trust Transactions & Reversal Controls */}
      <div className="bg-white rounded-lg border border-[#D9D6CF] shadow-sm overflow-hidden">
        <div className="p-4 border-b border-[#D9D6CF] flex items-center justify-between">
          <div>
            <h3 className="font-bold text-sm text-[#06244B]">Recent Trust Transactions &amp; Reversal Controls</h3>
            <p className="text-[11px] text-[#667085]">Immutable ledger history. Mistakes are corrected via opposing reversal entries with a mandatory audit reason (10+ chars).</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#F5F0E5] text-[#06244B] font-bold">
              <tr>
                <th className="p-3">Date</th>
                <th className="p-3">Type</th>
                <th className="p-3">Reference</th>
                <th className="p-3">Purpose</th>
                <th className="p-3 text-right">Amount</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9D6CF]">
              {txLoading ? (
                <tr><td colSpan={6} className="p-4 text-center text-[#667085]">Loading trust transactions...</td></tr>
              ) : transactions.length === 0 ? (
                <tr><td colSpan={6} className="p-4 text-center text-[#667085]">No trust transactions recorded yet.</td></tr>
              ) : (
                transactions.map((tx) => {
                  const typeLower = String(tx.transactionType || '').toLowerCase();
                  const isReversal = typeLower.includes('reversal') || typeLower.includes('returned');
                  const isDeposit = typeLower === 'deposit';
                  const clearance = tx.clearanceStatus || 'CLEARED';
                  return (
                    <tr key={tx.id} className="hover:bg-slate-50">
                      <td className="p-3 font-mono text-[#667085]">{tx.createdAt ? String(tx.createdAt).split('T')[0] : '—'}</td>
                      <td className="p-3 font-semibold text-[#06244B]">
                        <div>{tx.transactionType}</div>
                        <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          clearance === 'PENDING' ? 'bg-amber-100 text-amber-800'
                          : clearance === 'RETURNED' ? 'bg-rose-100 text-rose-800'
                          : 'bg-emerald-50 text-emerald-700'
                        }`}>
                          {clearance}
                        </span>
                      </td>
                      <td className="p-3 font-mono text-[11px]">{tx.sourceReference || '—'}</td>
                      <td className="p-3 text-[#202A35]">{tx.purpose || '—'}</td>
                      <td className="p-3 text-right font-mono font-bold text-[#06244B]">{formatCurrency(Number(tx.amount || 0))}</td>
                      <td className="p-3 text-right space-x-2 whitespace-nowrap">
                        {isDeposit && clearance === 'PENDING' && (
                          <button
                            type="button"
                            onClick={() => handleClearPendingDeposit(tx)}
                            className="text-xs font-semibold text-emerald-700 hover:underline"
                          >
                            Clear Funds
                          </button>
                        )}
                        {isDeposit && clearance !== 'RETURNED' && (
                          <button
                            type="button"
                            onClick={() => {
                              setReturnTarget(tx);
                              setReturnReason('');
                            }}
                            className="text-xs font-semibold text-amber-700 hover:underline"
                          >
                            Mark NSF
                          </button>
                        )}
                        {!isReversal ? (
                          <button
                            type="button"
                            onClick={() => {
                              setReverseTarget(tx);
                              setReverseReason('');
                            }}
                            className="text-xs font-semibold text-rose-700 hover:underline"
                          >
                            Reverse Entry
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#667085]">Reversal / NSF</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <TrustTransferModal isOpen={isTransferOpen} onClose={() => setIsTransferOpen(false)} ledgers={combinedLedgers.filter((l) => l.matterId)} onDone={refreshTrust} />

      {/* Reversal Modal */}
      <Modal
        isOpen={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title="Reverse Trust Transaction"
        subtitle="Posts opposing trust & general ledger entries (minimum 10 character audit reason required)"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleConfirmReverse} className="space-y-4 text-xs">
          {reverseTarget && (
            <div className="p-3 bg-slate-50 border border-[#D9D6CF] rounded space-y-1">
              <div><strong>Type:</strong> {reverseTarget.transactionType}</div>
              <div><strong>Amount:</strong> {formatCurrency(Number(reverseTarget.amount || 0))}</div>
              <div><strong>Reference:</strong> {reverseTarget.sourceReference || 'None'}</div>
            </div>
          )}
          <div>
            <label className="block font-semibold text-[#202A35] mb-1">Correction / Reversal Reason (min 10 chars) *</label>
            <textarea
              rows={3}
              required
              minLength={10}
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="Explain why this entry is being reversed..."
              className="w-full p-2 border border-[#D9D6CF] rounded text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
            <Button size="sm" variant="outline" type="button" disabled={submitting} onClick={() => setReverseTarget(null)}>Cancel</Button>
            <Button size="sm" variant="primary" type="submit" disabled={submitting}>{submitting ? 'Reversing...' : 'Confirm Reversal'}</Button>
          </div>
        </form>
      </Modal>

      {/* Deposit Modal */}
      <Modal
        isOpen={isDepositOpen}
        onClose={() => setIsDepositOpen(false)}
        title="Record Trust Account Deposit"
        subtitle="Utah Rule of Professional Conduct 1.15 Retainer Intake"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleDeposit} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold uppercase text-[#202A35] mb-1">
              Select Client Trust Sub-Ledger
            </label>
            <select
              value={selectedLedgerId || combinedLedgers[0]?.id || ''}
              onChange={(e) => setSelectedLedgerId(e.target.value)}
              className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white cursor-pointer"
            >
              {combinedLedgers.map(l => (
                <option key={l.id} value={l.id}>
                  {l.clientName} — {l.matterNumber} ({formatCurrency(l.balance)})
                </option>
              ))}
            </select>
          </div>

          <div>
            <Input
              label="Deposit Amount ($)"
              type="number"
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
              required
            />
          </div>

          <div>
            <Input
              label="Reference / Check # / Wire Details"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. Check #4928 - Retainer replenishment"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold uppercase text-[#202A35] mb-1">
                Funds Clearance Status
              </label>
              <select
                value={depositClearanceStatus}
                onChange={(e) => setDepositClearanceStatus(e.target.value)}
                className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white"
              >
                <option value="CLEARED">Cleared / Collected Immediately (Wire / Cash)</option>
                <option value="PENDING">Pending Bank Clearance (Check Hold)</option>
              </select>
            </div>
            {depositClearanceStatus === 'PENDING' && (
              <div>
                <Input
                  label="Expected Available Date"
                  type="date"
                  value={depositAvailableAt}
                  onChange={(e) => setDepositAvailableAt(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="p-2.5 bg-blue-50 border border-blue-200 rounded text-blue-900 text-[11px]">
            Funds will immediately reflect in the individual client sub-ledger and pool into the IOLTA checking account.
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
            <Button size="sm" variant="outline" type="button" disabled={submitting} onClick={() => setIsDepositOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" type="submit" icon={Plus} disabled={submitting}>
              {submitting ? 'Recording...' : 'Confirm Deposit'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Disburse Modal */}
      <Modal
        isOpen={isDisburseOpen}
        onClose={() => setIsDisburseOpen(false)}
        title="Authorize Earned Fee Disbursement"
        subtitle="Drawdown from Trust to Firm Operating Account"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleDisburse} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold uppercase text-[#202A35] mb-1">
              Client Trust Sub-Ledger Source
            </label>
            <select
              value={selectedLedgerId || combinedLedgers[0]?.id || ''}
              onChange={(e) => setSelectedLedgerId(e.target.value)}
              className="w-full text-xs p-2 rounded border border-[#D9D6CF] bg-white cursor-pointer"
            >
              {combinedLedgers.map(l => (
                <option key={l.id} value={l.id}>
                  {l.clientName} — Balance: {formatCurrency(l.balance)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <Input
              label="Disbursement Amount ($)"
              type="number"
              value={amount}
              onChange={(e) => setAmount(Number(e.target.value))}
              required
            />
          </div>

          <div>
            <Input
              label="Approved Invoice / Fee Notice Reference"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. Approved Invoice #INV-2026-0042"
            />
          </div>

          <div className="p-2.5 bg-amber-50 border border-amber-200 rounded text-amber-900 text-[11px]">
            <strong>Utah Bar Compliance Notice:</strong> Earned fees must be billed and invoiced prior to or concurrent with withdrawal from the trust account.
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
            <Button size="sm" variant="outline" type="button" disabled={submitting} onClick={() => setIsDisburseOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" type="submit" icon={ArrowUpRight} disabled={submitting}>
              {submitting ? 'Transferring...' : 'Authorize Transfer'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Returned / NSF Deposit Modal */}
      <Modal
        isOpen={Boolean(returnTarget)}
        onClose={() => setReturnTarget(null)}
        title="Record Returned / NSF Deposit"
        subtitle="Posts NSF bounce transaction and reverses trust & GL balances with permanent audit trail"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleConfirmReturnNsf} className="space-y-4 text-xs">
          {returnTarget && (
            <div className="p-3 bg-amber-50 border border-amber-200 rounded space-y-1 text-amber-950">
              <div><strong>Amount:</strong> {formatCurrency(Number(returnTarget.amount || 0))}</div>
              <div><strong>Reference:</strong> {returnTarget.sourceReference}</div>
            </div>
          )}
          <div>
            <label className="block font-semibold text-[#202A35] mb-1">Bank Return / NSF Reason *</label>
            <textarea
              rows={3}
              required
              minLength={5}
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="e.g. Bank Return Notice: NSF Insufficient Funds on Check #4928"
              className="w-full p-2 border border-[#D9D6CF] rounded text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
            <Button size="sm" variant="outline" type="button" onClick={() => setReturnTarget(null)}>Cancel</Button>
            <Button size="sm" variant="primary" type="submit" disabled={submitting}>
              {submitting ? 'Recording NSF...' : 'Confirm Returned / NSF'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add Trust Bank Account Modal */}
      <Modal
        isOpen={isBankModalOpen}
        onClose={() => setIsBankModalOpen(false)}
        title="Add IOLTA / Trust Bank Account"
        subtitle="Register an additional segregated trust depository bank account"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveBankAccount} className="space-y-3 text-xs">
          <Input
            label="Account Label *"
            value={bankForm.accountName}
            onChange={(e) => setBankForm({ ...bankForm, accountName: e.target.value })}
            placeholder="e.g. Zions Bank Primary IOLTA Trust"
            required
          />
          <Input
            label="Financial Institution *"
            value={bankForm.bankName}
            onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })}
            placeholder="e.g. Zions Bank"
            required
          />
          <Input
            label="Account Last 4 Digits *"
            value={bankForm.accountNumberLast4}
            onChange={(e) => setBankForm({ ...bankForm, accountNumberLast4: e.target.value })}
            placeholder="1234"
            maxLength={10}
            required
          />
          <label className="flex items-center gap-2 font-semibold text-[#344054]">
            <input
              type="checkbox"
              checked={bankForm.isPrimary}
              onChange={(e) => setBankForm({ ...bankForm, isPrimary: e.target.checked })}
            />
            Set as Primary Trust Account for new matters
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
            <Button size="sm" variant="outline" type="button" onClick={() => setIsBankModalOpen(false)}>Cancel</Button>
            <Button size="sm" variant="primary" type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Bank Account'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

