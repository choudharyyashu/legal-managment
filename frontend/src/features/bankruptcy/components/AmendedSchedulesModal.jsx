import React, { useState } from 'react';
import { AlertTriangle, ArrowRight, Plus, Printer } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useToast } from '../../../components/ui/Toast';
import { formatMoney } from '../../../components/shared/RecordPanel';
import { bankruptcyService } from '../../../services/bankruptcyService';
import { printList } from '../../../utils/printList';

const SCHEDULES = {
  AB: {
    label: 'Schedule A/B: Real & Personal Property Inventory',
    columns: ['Schedule', 'Description', 'Value', 'Exempt', 'Exemption law'],
    rows: (s) => s.scheduleAB.map((i) => [i.category, i.description, formatMoney(i.value), formatMoney(i.exemptAmount), i.law]),
  },
  D: {
    label: 'Schedule D: Creditors Having Secured Claims',
    columns: ['Creditor', 'Address', 'Collateral', 'Claim'],
    rows: (s) => s.scheduleD.map((c) => [c.creditor, c.address, c.collateral, formatMoney(c.claimAmount)]),
  },
  EF: {
    label: 'Schedule E/F: Priority & Nonpriority Unsecured Claims',
    columns: ['Creditor', 'Address', 'Type', 'For', 'Claim'],
    rows: (s) => s.scheduleEF.map((c) => [c.creditor, c.address, c.priority, c.natureOfDebt, formatMoney(c.claimAmount)]),
  },
  IJ: {
    label: 'Schedule I & J: Monthly Income & Household Budget',
    columns: ['Schedule', 'Description', 'Monthly amount'],
    rows: (s) => [...s.scheduleIItems.map((i) => ['I', i.description, formatMoney(i.amount)]), ...s.scheduleJItems.map((i) => ['J', i.description, formatMoney(i.amount)])],
  },
};

/** Corrects the saved schedule entries and prints them for the person who fills in the court's amendment form. */
export function AmendedSchedulesModal({ isOpen, onClose, matterId = '', schedules, onOpenSchedule, onSaved, caseNumber = '', debtorName = '' }) {
  const { addToast } = useToast();
  const [selected, setSelected] = useState('EF');
  const [reason, setReason] = useState('');
  const [creditorName, setCreditorName] = useState('');
  const [claimAmount, setClaimAmount] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const schedule = SCHEDULES[selected];

  const addCreditor = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await bankruptcyService.createCreditor(matterId, {
        creditorName: creditorName.trim(),
        claimType: 'Non-Priority General Unsecured',
        claimAmount: Number(claimAmount) || 0,
        ...(reason.trim() ? { collateralDescription: reason.trim() } : {}),
      });
      await onSaved?.();
      addToast(`"${creditorName.trim()}" was added to Schedule E/F.`, 'success');
      setCreditorName('');
      setClaimAmount('');
    } catch (err) {
      addToast(err?.message || 'The creditor could not be added.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const print = () => {
    const opened = printList({
      title: `Working copy for amendment – ${schedule.label}`,
      lines: [
        `Case: ${caseNumber}   Debtor: ${debtorName}   Printed: ${new Date().toLocaleString('en-US')}`,
        ...(reason.trim() ? [`Reason for the amendment: ${reason.trim()}`] : []),
        'Entries as saved in the case file. This is not the official court form and has not been filed.',
      ],
      sections: [{ heading: schedule.label, columns: schedule.columns, rows: schedule.rows(schedules) }],
    });
    if (!opened) addToast('The browser blocked the print window. Allow pop-ups for this site and try again.', 'error');
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Amend Schedules"
      subtitle={`Case: ${caseNumber} • Debtor: ${debtorName} (Fed. R. Bankr. P. 1009(a))`}
      maxWidth="max-w-xl"
      footer={<Button size="sm" variant="outline" onClick={onClose}>Close</Button>}
    >
      <form onSubmit={addCreditor} className="space-y-4 text-xs">
        <div>
          <label htmlFor="amend-schedule" className="block font-semibold text-[#06244B] mb-1">Schedule to amend</label>
          <select id="amend-schedule" value={selected} onChange={(e) => setSelected(e.target.value)} className="w-full p-2 rounded border border-[#D9D6CF] bg-white">
            {Object.entries(SCHEDULES).map(([id, s]) => (
              <option key={id} value={id}>{s.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="amend-reason" className="block font-semibold text-[#06244B] mb-1">Reason for the amendment</label>
          <textarea id="amend-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} className="w-full p-2.5 rounded border border-[#D9D6CF]" />
        </div>

        {selected === 'EF' && (
          <div className="p-3 bg-slate-50 border border-[#D9D6CF] rounded-lg space-y-2">
            <span className="font-bold text-[#06244B] block">Add a creditor that was left out</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input label="Creditor" value={creditorName} onChange={(e) => setCreditorName(e.target.value)} required />
              <Input label="Claim amount ($)" type="number" min="0" step="0.01" value={claimAmount} onChange={(e) => setClaimAmount(e.target.value)} required />
            </div>
            <Button size="sm" type="submit" icon={Plus} loading={submitting} disabled={!matterId}>Add to Schedule E/F</Button>
          </div>
        )}

        <div className="p-3 bg-amber-50 border border-amber-200 rounded text-amber-900 text-[11px] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>
            <strong>Local Bankruptcy Rule 1009-1 Notice Requirement:</strong> Amendments adding creditors require formal service of Notice of Bankruptcy Case Filing, Meeting of Creditors, and Claims Bar Date on all newly scheduled parties.
          </span>
        </div>

        <div className="flex flex-wrap gap-2 pt-2 border-t border-[#D9D6CF]">
          <Button
            size="sm"
            variant="secondary"
            icon={ArrowRight}
            onClick={() => {
              onOpenSchedule?.(selected);
              onClose();
            }}
          >
            Correct the Entries
          </Button>
          <Button size="sm" variant="outline" icon={Printer} onClick={print}>Print Working Copy</Button>
        </div>
        <p className="text-[11px] text-[#667085]">The amendment itself is filed on the court&apos;s own form, which the attorney completes and signs.</p>
      </form>
    </Modal>
  );
}
