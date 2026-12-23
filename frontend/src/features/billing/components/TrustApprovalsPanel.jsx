import React, { useCallback, useEffect, useState } from 'react';
import { Check, Settings2, X } from 'lucide-react';
import { trustService } from '../../../services/trustService';
import { useAuth } from '../../../hooks/useAuth';
import { usePermissions } from '../../../hooks/usePermissions';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { formatCurrency } from '../../../utils/formatCurrency';

const TYPES = { DISBURSEMENT: 'Payment out of trust', TRANSFER: 'Transfer between matters', INVOICE_PAYMENT: 'Invoice payment' };
const STATUSES = { PENDING: 'Waiting for approval', PAID: 'Approved and paid', REJECTED: 'Refused', CANCELLED: 'Cancelled' };

/** Payments out of trust that wait for a second person, and the firm's rule about them. */
export function TrustApprovalsPanel({ refreshKey, onPaid }) {
  const { currentUser } = useAuth();
  const { hasPermission } = usePermissions();
  const { addToast } = useToast();
  const [policy, setPolicy] = useState(null);
  const [requests, setRequests] = useState([]);
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [deciding, setDeciding] = useState(null); // { request, decision }
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null); // { required, minAmount }

  const load = useCallback(async () => {
    try {
      const current = await trustService.getApprovalPolicy();
      setPolicy(current);
      setRequests(current?.available ? await trustService.getRequests() : []);
      setError('');
    } catch (err) {
      setError(err?.message || 'The approval requests could not be loaded.');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const decide = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await trustService.decideRequest(deciding.request.id, deciding.decision, note.trim());
      addToast({ approve: 'Approved. The payment was recorded in the trust ledger.', reject: 'The payment was refused.', cancel: 'The request was cancelled.' }[deciding.decision], 'success');
      if (deciding.decision === 'approve') onPaid?.();
      setDeciding(null);
      setNote('');
    } catch (err) {
      addToast(err?.message || 'The decision could not be saved.', 'error');
    } finally {
      setBusy(false);
      load();
    }
  };

  const savePolicy = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      setPolicy(await trustService.setApprovalPolicy({ required: editing.required, minAmount: Number(editing.minAmount) || 0 }));
      addToast('The approval rule was saved.', 'success');
      setEditing(null);
    } catch (err) {
      addToast(err?.message || 'The rule could not be saved.', 'error');
    } finally {
      setBusy(false);
      load();
    }
  };

  const open = (request, decision) => {
    setNote('');
    setDeciding({ request, decision });
  };
  const shown = showAll ? requests : requests.filter((r) => r.status === 'PENDING');
  const rule = !policy
    ? ''
    : !policy.available
    ? 'Approvals become available after the database update.'
    : !policy.required
    ? 'One person can pay money out of trust. A second person is not required.'
    : policy.minAmount > 0
    ? `Payments of ${formatCurrency(policy.minAmount)} or more need a second person.`
    : 'Every payment out of trust needs a second person.';

  return (
    <div className="bg-white rounded-lg border border-[#D9D6CF] shadow-sm overflow-hidden">
      <div className="p-4 border-b border-[#D9D6CF] flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-sm text-[#06244B]">Second-Person Approval</h3>
          <p className="text-[11px] text-[#667085]">{rule}</p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} /> Show decided requests
          </label>
          {currentUser?.role === 'super_admin' && policy?.available && (
            <Button size="sm" variant="outline" icon={Settings2} onClick={() => setEditing({ required: policy.required, minAmount: String(policy.minAmount) })}>
              Change Rule
            </Button>
          )}
        </div>
      </div>
      {error && <p className="p-4 text-xs text-red-800" role="alert">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-xs text-left">
          <thead className="bg-[#F5F0E5] text-[#06244B]">
            <tr>
              <th className="p-3">Asked by</th>
              <th className="p-3">What</th>
              <th className="p-3">Matter</th>
              <th className="p-3 text-right">Amount</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-right">Decision</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#D9D6CF]/60">
            {shown.length === 0 && (
              <tr><td colSpan={6} className="p-4 text-center text-[#667085]">{showAll ? 'No requests yet.' : 'No payments are waiting for approval.'}</td></tr>
            )}
            {shown.map((r) => {
              const mine = r.requestedBy?.id === currentUser?.id;
              return (
                <tr key={r.id} className="align-top">
                  <td className="p-3">{r.requestedBy?.name}<span className="block text-[11px] text-[#667085]">{new Date(r.requestedAt).toLocaleString('en-US')}</span></td>
                  <td className="p-3">{TYPES[r.requestType]}<span className="block text-[11px] text-[#667085]">{r.purpose} · {r.sourceReference}</span></td>
                  <td className="p-3">{r.matter?.matterNumber}{r.toMatter && ` → ${r.toMatter.matterNumber}`}<span className="block text-[11px] text-[#667085]">{r.matter?.client?.name}</span></td>
                  <td className="p-3 text-right font-mono font-bold">{formatCurrency(r.amount)}</td>
                  <td className="p-3">{STATUSES[r.status] || r.status}{r.decidedBy && <span className="block text-[11px] text-[#667085]">{r.decidedBy.name}{r.decisionNote ? `: ${r.decisionNote}` : ''}</span>}</td>
                  <td className="p-3 text-right whitespace-nowrap space-x-2">
                    {r.status === 'PENDING' && mine && <Button size="xs" variant="outline" onClick={() => open(r, 'cancel')}>Cancel Request</Button>}
                    {r.status === 'PENDING' && !mine && hasPermission('payments:record') && (
                      <>
                        <Button size="xs" variant="secondary" icon={Check} onClick={() => open(r, 'approve')}>Approve</Button>
                        <Button size="xs" variant="outline" icon={X} onClick={() => open(r, 'reject')}>Refuse</Button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Modal
        isOpen={Boolean(deciding)}
        onClose={() => setDeciding(null)}
        title={{ approve: 'Approve and pay?', reject: 'Refuse this payment?', cancel: 'Cancel your request?' }[deciding?.decision] || ''}
        maxWidth="max-w-md"
      >
        {deciding && (
          <form onSubmit={decide} className="space-y-4 text-xs">
            <p>
              {TYPES[deciding.request.requestType]} of <strong>{formatCurrency(deciding.request.amount)}</strong> for {deciding.request.matter?.matterNumber}: {deciding.request.purpose}.
              {deciding.decision === 'approve' && ' The money leaves the trust ledger as soon as you approve.'}
            </p>
            {deciding.decision !== 'cancel' && (
              <Input
                label={deciding.decision === 'reject' ? 'Reason *' : 'Note (optional)'}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                required={deciding.decision === 'reject'}
                minLength={deciding.decision === 'reject' ? 5 : undefined}
              />
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" onClick={() => setDeciding(null)}>Back</Button>
              <Button size="sm" type="submit" variant={deciding.decision === 'approve' ? 'secondary' : 'danger'} loading={busy}>
                {{ approve: 'Approve and Pay', reject: 'Refuse Payment', cancel: 'Cancel Request' }[deciding.decision]}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal isOpen={Boolean(editing)} onClose={() => setEditing(null)} title="Approval Rule" maxWidth="max-w-md">
        {editing && (
          <form onSubmit={savePolicy} className="space-y-4 text-xs">
            <label className="flex items-center gap-2 font-semibold text-[#06244B]">
              <input type="checkbox" checked={editing.required} onChange={(e) => setEditing({ ...editing, required: e.target.checked })} />
              A second person must approve payments out of trust
            </label>
            {editing.required && (
              <Input label="Only from this amount ($, 0 = every payment)" type="number" min="0" step="0.01" value={editing.minAmount} onChange={(e) => setEditing({ ...editing, minAmount: e.target.value })} />
            )}
            <p className="text-[#667085]">The person who asks cannot approve. At least two people need permission to record payments.</p>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
              <Button size="sm" type="submit" loading={busy}>Save Rule</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
