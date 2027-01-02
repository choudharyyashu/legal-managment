import React, { useEffect, useState } from 'react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useToast } from '../../../components/ui/Toast';
import { bankruptcyService } from '../../../services/bankruptcyService';
import { askedOnly, PartInputs } from './EntryDetails';

const TYPES = [
  ['Non-Priority General Unsecured', 'Schedule E/F: Non-Priority Unsecured'],
  ['Priority Unsecured Claims (100% Repaid in Plan)', 'Schedule E/F: Priority Claim (Tax/Support)'],
  ['Secured Claims', 'Schedule D: Secured Claim'],
];

/** The same reading of the claim type as on the server. */
const groupOf = (type, noticeOnly) => {
  if (noticeOnly) return 'notice';
  const t = (type || '').toLowerCase();
  if (/(^|[^a-z])secured/.test(t)) return 'secured';
  return /priority/.test(t) && !/non-?\s?priority/.test(t) ? 'priority' : 'unsecured';
};

/** Older records hold the whole address in one field. */
const addressOf = (c) => {
  const saved = { address: c?.address || '', city: c?.city || '', state: c?.state || '', zip: c?.zip || '' };
  if (saved.city || saved.state || saved.zip) return saved;
  const [, address, city, state, zip] = saved.address.trim().match(/^([\s\S]+?)\s*[,\n]\s*([^,\n]+?),?\s+([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/) || [];
  return address ? { address: address.replace(/\s*\n\s*/g, ', '), city, state: state.toUpperCase(), zip } : saved;
};

const startOf = (c, type) => ({
  creditorName: c?.creditorName || '',
  claimType: c?.claimType || type || TYPES[0][0],
  claimAmount: c ? String(Number(c.claimAmount || 0)) : '',
  accountNumber: c?.accountNumber || '',
  collateralDescription: c?.collateralDescription || '',
  collateralValue: c?.collateralValue === null || c?.collateralValue === undefined ? '' : String(Number(c.collateralValue)),
  isNoticeOnly: Boolean(c?.isNoticeOnly),
  ...addressOf(c),
});

/** Adds or changes one creditor, with what Schedules D and E/F ask about the claim. */
export function AddCreditorModal({ isOpen, onClose, matterId, creditor = null, defaultType, onSaved }) {
  const [c, setC] = useState(() => startOf(creditor, defaultType));
  const [id, setId] = useState(creditor?.id || null);
  const [form, setForm] = useState(null); // what the official forms ask; null when it could not be loaded
  const [details, setDetails] = useState({});
  const [saving, setSaving] = useState(false);
  const { addToast } = useToast();

  useEffect(() => {
    if (!isOpen) return undefined;
    let current = true;
    setC(startOf(creditor, defaultType));
    setId(creditor?.id || null);
    setDetails({});
    setForm(null);
    bankruptcyService
      .getFormData(matterId)
      .then((data) => {
        if (!current) return;
        setForm(data);
        setDetails(data?.details?.[creditor?.id] || {});
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [isOpen, creditor, defaultType, matterId]);

  const set = (key) => (e) => setC((old) => ({ ...old, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const group = groupOf(c.claimType, c.isNoticeOnly);
  const secured = group === 'secured';
  const parts = form?.creditorParts?.[group] || [];

  const handleSubmit = async (e) => {
    e.preventDefault();
    const account = c.accountNumber.trim();
    const payload = {
      creditorName: c.creditorName.trim(),
      claimType: c.claimType,
      claimAmount: Number(c.claimAmount) || 0,
      accountNumber: /^\w{4}$/.test(account) ? `****-${account}` : account || null,
      address: c.address.trim() || null,
      city: c.city.trim() || null,
      state: c.state.trim().toUpperCase() || null,
      zip: c.zip.trim() || null,
      collateralDescription: c.collateralDescription.trim() || null,
      collateralValue: secured && c.collateralValue !== '' ? Number(c.collateralValue) : null,
      isNoticeOnly: c.isNoticeOnly,
    };
    setSaving(true);
    try {
      const saved = id ? await bankruptcyService.updateCreditor(matterId, id, payload) : await bankruptcyService.createCreditor(matterId, payload);
      const savedId = saved?.id || id;
      setId(savedId); // a second try changes this creditor instead of adding it again
      const kept = askedOnly(parts, details);
      if (form && savedId && (Object.keys(kept).length || form.details?.[savedId])) await bankruptcyService.saveFormData(matterId, { details: { [savedId]: kept } });
      await onSaved?.({ ...payload, ...saved, id: savedId });
      addToast(`Creditor "${payload.creditorName}" was saved.`, 'success');
      onClose();
    } catch (err) {
      addToast(err?.message || 'The creditor could not be saved.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={creditor ? 'Edit Creditor' : 'Add Creditor'} subtitle="Printed on Schedule D or E/F and in the mailing matrix" maxWidth="max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <Input label="Creditor name" value={c.creditorName} onChange={set('creditorName')} maxLength={200} placeholder="e.g. Discover Financial Services, LLC" required />
          </div>
          <div className="sm:col-span-2">
            <Input label="Street or PO box" id="creditor-street" value={c.address} onChange={set('address')} maxLength={255} required={!creditor} />
          </div>
          <Input label="City" id="creditor-city" value={c.city} onChange={set('city')} maxLength={100} required={!creditor} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="State" id="creditor-state" value={c.state} onChange={set('state')} maxLength={2} required={!creditor} />
            <Input label="ZIP code" id="creditor-zip" value={c.zip} onChange={set('zip')} maxLength={10} required={!creditor} />
          </div>
          <label className="block text-xs font-semibold tracking-wide text-[#202A35] uppercase">
            Claim type
            <select value={c.claimType} onChange={set('claimType')} className="mt-1 w-full text-sm normal-case font-normal p-2 rounded border border-[#D9D6CF] bg-white">
              {!TYPES.some(([value]) => value === c.claimType) && <option value={c.claimType}>{c.claimType}</option>}
              {TYPES.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </label>
          <Input label="Claim amount ($)" id="creditor-amount" type="number" min="0" step="0.01" value={c.claimAmount} onChange={set('claimAmount')} required />
          <Input label="Account, last 4 digits" id="creditor-account" value={c.accountNumber} onChange={set('accountNumber')} maxLength={100} placeholder="Leave empty if not known" />
          <Input label={secured ? 'Property that secures the claim' : 'Nature of the debt'} id="creditor-nature" value={c.collateralDescription} onChange={set('collateralDescription')} maxLength={255} />
          {secured && <Input label="Value of that property ($)" id="creditor-collateral-value" type="number" min="0" step="0.01" value={c.collateralValue} onChange={set('collateralValue')} />}
        </div>
        <label className="flex items-start gap-2 text-xs text-[#202A35]">
          <input type="checkbox" checked={c.isNoticeOnly} onChange={set('isNoticeOnly')} className="mt-0.5" />
          <span>Only to be notified, for example a collection agency. The claim itself is listed under the original creditor and is not counted twice.</span>
        </label>
        {parts.length > 0 && (
          <div className="space-y-2">
            <h4 className="font-bold text-[#06244B]">What the official form asks</h4>
            <PartInputs parts={parts} values={details} onChange={setDetails} />
          </div>
        )}
        <div className="pt-3 border-t border-[#D9D6CF] flex justify-end gap-2">
          <Button size="sm" variant="outline" type="button" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button size="sm" variant="primary" type="submit" loading={saving} disabled={saving}>Save creditor</Button>
        </div>
      </form>
    </Modal>
  );
}
