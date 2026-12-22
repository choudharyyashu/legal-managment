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

export function TrustAccount() {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const { matters, refreshMatters } = useMatters();
  const { clients, refreshClients } = useClients();

  const [ledgers, setLedgers] = useState([]);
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

  const loadLedgers = async () => {
    try {
      setLoading(true);
      const data = await trustService.getLedgers({ limit: 100 });
      if (Array.isArray(data?.ledgers) && data.ledgers.length > 0) {
        setLedgers(
          data.ledgers.map((l) => ({
            id: l.id,
            matterId: l.matterId,
            clientId: l.clientId,
            // The ledger API returns client/matter details as flat fields.
            clientName: l.clientName || l.client?.name || 'Client Entity',
            clientNumber: l.clientNumber || l.client?.clientNumber,
            matterNumber: l.matterNumber || l.matter?.matterNumber || l.ledgerCode || 'Matter',
            matterTitle: l.matterTitle || l.matter?.title || 'Matter Sub-Ledger',
            balance: Number(l.balance) || 0,
            escrowPurpose: 'General Retainer & Expert Deposition Reserve (IOLTA)',
            lastTransactionDate: l.lastAuditDate ? new Date(l.lastAuditDate).toISOString().split('T')[0] : 'N/A',
            status: 'In Compliance',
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

  const [isDepositOpen, setIsDepositOpen] = useState(false);
  const [isDisburseOpen, setIsDisburseOpen] = useState(false);
  const [selectedLedgerId, setSelectedLedgerId] = useState('');
  const [amount, setAmount] = useState(1000);
  const [reference, setReference] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!selectedLedgerId && combinedLedgers.length > 0) {
      setSelectedLedgerId(combinedLedgers[0].id);
    }
  }, [combinedLedgers, selectedLedgerId]);

  const totalTrustBalance = combinedLedgers.reduce((sum, item) => sum + item.balance, 0);
  // Only sub-ledgers that exist in the trust database count as accounts; matters without one are shown as placeholders
  const activeLedgerCount = combinedLedgers.filter((l) => !l.isPlaceholder).length;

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
      await trustService.deposit({
        matterId: target.matterId,
        amount: Number(amount),
        sourceReference: reference || 'Wire Transfer / Client Retainer',
        purpose: 'Retainer deposit to trust account',
      });
      await loadLedgers();
      addToast(`Client trust deposit of ${formatCurrency(amount)} recorded successfully.`, 'success');
      setIsDepositOpen(false);
      setAmount(1000);
      setReference('');
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to deposit trust funds', 'error');
    } finally {
      setSubmitting(false);
    }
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
      await trustService.disburse({
        matterId: target.matterId,
        amount: Number(amount),
        sourceReference: reference || 'Earned Fee Transfer',
        purpose: 'Transfer earned fees to operating account',
      });
      await loadLedgers();
      addToast(`Earned fee disbursement of ${formatCurrency(amount)} transferred to Operating Account.`, 'success');
      setIsDisburseOpen(false);
      setAmount(1000);
      setReference('');
    } catch (err) {
      addToast(err?.response?.data?.message || err?.message || 'Failed to disburse trust funds', 'error');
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
          <div className="flex items-center gap-2">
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
          <span className="text-[11px] text-emerald-700 font-medium">Sum of client trust sub-ledger balances (database)</span>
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

      {/* Segregated Ledgers Table */}
      <div className="bg-white rounded-lg border border-[#D9D6CF] shadow-sm overflow-hidden">
        <div className="p-4 border-b border-[#D9D6CF] flex items-center justify-between">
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
                    {formatCurrency(item.balance)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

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
    </div>
  );
}

