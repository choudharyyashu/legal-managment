import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { apiClient } from '../../../services/apiClient';
import { usePermissions } from '../../../hooks/usePermissions';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { RecordFields, emptyValues, fieldErrors, formatMoney, recordPayload, recordValues } from '../../../components/shared/RecordPanel';
import { TotalTiles } from '../../../components/shared/TotalTiles';
import { CHAPTER_13_PLAN_FIELDS } from '../../../data/practiceRecords';

/** Same arithmetic as the server (chapter13Payment), so that figures can be tried before they are saved. */
export function planFigures(values) {
  const n = (name) => Number(values[name] || 0);
  const cents = (name) => Math.round(n(name) * 100);
  const unsecured = Math.round((cents('unsecuredDebt') * n('unsecuredDividendPct')) / 100);
  const claims = cents('priorityDebt') + cents('securedArrears') + cents('attorneyFeeBalance') + unsecured;
  if (!(n('planMonths') >= 1) || n('trusteeFeePct') >= 100) return null;
  const total = Math.ceil(claims / (1 - n('trusteeFeePct') / 100) - 1e-6);
  return {
    totalFunding: total / 100,
    trusteeFee: (total - claims) / 100,
    unsecuredPayout: unsecured / 100,
    monthlyPayment: Math.ceil(total / n('planMonths')) / 100,
  };
}

/** The Chapter 13 plan of one case: figures can be tried freely and are kept once saved. */
export function Chapter13PlanPanel({ matterId, onSaved }) {
  const { addToast } = useToast();
  const { hasPermission } = usePermissions();
  const [saved, setSaved] = useState(null);
  const [values, setValues] = useState(() => emptyValues(CHAPTER_13_PLAN_FIELDS));
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const path = `/bankruptcy/matter/${matterId}/chapter-13-plan`;

  const show = (plan) => {
    setSaved(plan || null);
    setValues(plan ? recordValues(CHAPTER_13_PLAN_FIELDS, plan) : emptyValues(CHAPTER_13_PLAN_FIELDS));
  };

  useEffect(() => {
    let current = true;
    show(null);
    setErrors({});
    setMessage('');
    if (!matterId) return undefined;
    setLoading(true);
    apiClient
      .get(path)
      .then((res) => current && show(res?.data))
      .catch((err) => current && setMessage(err?.message || 'The saved plan could not be loaded.'))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [matterId, path]);

  const save = async (e) => {
    e.preventDefault();
    setErrors({});
    setMessage('');
    const missing = CHAPTER_13_PLAN_FIELDS.filter((f) => f.required && String(values[f.name] ?? '').trim() === '');
    if (missing.length) return setErrors(Object.fromEntries(missing.map((f) => [f.name, 'This is required.'])));
    const body = recordPayload(CHAPTER_13_PLAN_FIELDS, values, saved);
    if (Object.keys(body).length === 0) return addToast('Nothing has changed.', 'info');
    setSaving(true);
    try {
      const res = await apiClient.put(path, body);
      show(res?.data);
      onSaved?.();
      addToast('Chapter 13 plan saved to the case.', 'success');
    } catch (err) {
      setErrors(fieldErrors(err));
      setMessage(err?.message || 'The plan could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const figures = planFigures(values);
  return (
    <form onSubmit={save} className="space-y-4" noValidate>
      {message && <p className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-950" role="alert">{message}</p>}
      {figures && (
        <TotalTiles
          tiles={[
            { label: 'Monthly payment', value: formatMoney(figures.monthlyPayment), note: `${values.planMonths || 0} months` },
            { label: 'Total paid into the plan', value: formatMoney(figures.totalFunding) },
            { label: 'Trustee fee', value: formatMoney(figures.trusteeFee) },
            { label: 'To unsecured creditors', value: formatMoney(figures.unsecuredPayout) },
          ]}
        />
      )}
      {(saved?.warnings || []).map((w) => (
        <p key={w.message || w} className="p-3 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-950">{w.message || w}</p>
      ))}
      <RecordFields fields={CHAPTER_13_PLAN_FIELDS} values={values} errors={errors} onChange={(name, value) => setValues((v) => ({ ...v, [name]: value }))} />
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#D9D6CF]">
        <p className="text-[11px] text-[#667085]">
          {!matterId ? 'Choose a case to save these figures.' : loading ? 'Loading the saved plan…' : saved ? `Last saved ${new Date(saved.updatedAt).toLocaleString('en-US')}.` : 'No plan has been saved for this case yet.'}
          {' '}The figures are arithmetic; whether the plan can be confirmed is for the attorney.
        </p>
        {matterId && hasPermission('matters:edit') && (
          <Button type="submit" size="sm" icon={Save} loading={saving} disabled={loading}>Save Plan</Button>
        )}
      </div>
    </form>
  );
}
