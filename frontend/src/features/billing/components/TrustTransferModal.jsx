import React, { useEffect, useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { trustService } from '../../../services/trustService';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { formatCurrency } from '../../../utils/formatCurrency';

const EMPTY = { fromMatterId: '', toMatterId: '', amount: '', sourceReference: '', purpose: '' };

/** Moves trust money between two matters of the same client. `ledgers`: matters with client and trust balance. */
export function TrustTransferModal({ isOpen, onClose, ledgers, onDone }) {
  const { addToast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setForm(EMPTY);
      setError('');
    }
  }, [isOpen]);

  const from = ledgers.find((l) => l.matterId === form.fromMatterId);
  const sources = ledgers.filter((l) => l.balance > 0);
  const targets = from ? ledgers.filter((l) => l.clientId === from.clientId && l.matterId !== from.matterId) : [];
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value, ...(name === 'fromMatterId' ? { toMatterId: '' } : {}) });

  const send = async (extra = {}) => {
    const body = { ...form, amount: Number(form.amount), sourceReference: form.sourceReference.trim(), purpose: form.purpose.trim(), ...extra };
    const { sentForApproval } = await trustService.payOrRequest(() => trustService.transfer(body), { requestType: 'TRANSFER', ...body });
    addToast(sentForApproval ? 'Sent to a second person for approval. No money has moved yet.' : `${formatCurrency(body.amount)} was moved.`, 'success');
    await onDone();
    onClose();
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await send();
    } catch (err) {
      const again = err?.code === 'DUPLICATE_TRUST_TRANSACTION' && window.confirm(`${err.message}\n\nClick OK if this is a second, separate transfer.`);
      if (!again) setError(err?.message || 'The transfer could not be recorded.');
      else await send({ confirmDuplicate: true }).catch((retry) => setError(retry?.message || 'The transfer could not be recorded.'));
    } finally {
      setBusy(false);
    }
  };

  const select = 'w-full p-2 rounded border border-[#D9D6CF] bg-white';
  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Transfer Between Matters" subtitle="Only between matters of the same client" maxWidth="max-w-md">
      <form onSubmit={submit} className="space-y-4 text-xs">
        {error && <p className="p-2.5 rounded bg-red-50 border border-red-200 text-red-800" role="alert">{error}</p>}
        <div>
          <label htmlFor="transfer-from" className="block font-semibold text-[#06244B] mb-1">From matter</label>
          <select id="transfer-from" required value={form.fromMatterId} onChange={set('fromMatterId')} className={select}>
            <option value="">Choose…</option>
            {sources.map((l) => <option key={l.matterId} value={l.matterId}>{l.clientName} – {l.matterNumber} ({formatCurrency(l.balance)})</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="transfer-to" className="block font-semibold text-[#06244B] mb-1">To matter</label>
          <select id="transfer-to" required value={form.toMatterId} onChange={set('toMatterId')} disabled={!from} className={select}>
            <option value="">{from && targets.length === 0 ? 'This client has no other matter' : 'Choose…'}</option>
            {targets.map((l) => <option key={l.matterId} value={l.matterId}>{l.matterNumber} – {l.matterTitle}</option>)}
          </select>
        </div>
        <Input label="Amount ($)" type="number" min="0.01" step="0.01" max={from?.balance} value={form.amount} onChange={set('amount')} required />
        <Input label="Reference" value={form.sourceReference} onChange={set('sourceReference')} minLength={2} maxLength={100} required />
        <Input label="Why is the money being moved?" value={form.purpose} onChange={set('purpose')} minLength={10} required />
        <div className="flex justify-end gap-2 pt-2 border-t border-[#D9D6CF]">
          <Button size="sm" variant="outline" onClick={onClose}>Cancel</Button>
          <Button size="sm" type="submit" icon={ArrowLeftRight} loading={busy}>Record Transfer</Button>
        </div>
      </form>
    </Modal>
  );
}
