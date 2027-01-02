import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Loader2, Pencil, Trash2 } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import { usePermissions } from '../../hooks/usePermissions';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Input } from '../ui/Input';
import { Modal } from '../ui/Modal';
import { fieldErrors, formatDay } from './RecordPanel';

const Badge = ({ tone, children }) => {
  const tones = {
    green: 'bg-emerald-50 text-emerald-800 border-emerald-300',
    amber: 'bg-amber-50 text-amber-900 border-amber-300',
    red: 'bg-red-50 text-red-800 border-red-300',
    gray: 'bg-slate-50 text-slate-700 border-slate-300',
  };
  return <span className={`inline-block px-1.5 py-0.5 rounded border text-[11px] font-semibold whitespace-nowrap ${tones[tone]}`}>{children}</span>;
};

function dateState(d) {
  if (d.tooEarly) return <Badge tone="red">Done too early, {formatDay(d.doneOn)}</Badge>;
  if (d.doneOn) return d.late ? <Badge tone="red">Done late, {formatDay(d.doneOn)}</Badge> : <Badge tone="green">Done</Badge>;
  return d.overdue ? <Badge tone="red">Past due</Badge> : null;
}

/**
 * The path of a case: what has happened, the dates that follow from it with their tasks, and what closing still needs.
 * Everything is worked out by the server. A date counts only after an attorney has confirmed it.
 */
export function CasePath({ matterId, onChanged }) {
  const { addToast } = useToast();
  const { hasPermission } = usePermissions();
  const canEdit = hasPermission('matters:edit');
  const canConfirm = hasPermission('documents:approve');
  const [path, setPath] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null); // { kind: 'event' | 'confirm', item, date, text }
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(null);
  const shown = useRef(matterId);
  shown.current = matterId;
  const base = `/case-path/matter/${matterId}`;

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await apiClient.get(`/case-path/matter/${matterId}`);
      if (shown.current === matterId) setPath(res.data);
    } catch (err) {
      if (shown.current === matterId) setError(err?.message || 'The dates of this case could not be loaded.');
    }
  }, [matterId]);

  useEffect(() => {
    setPath(null);
    setForm(null);
    if (matterId) load();
  }, [matterId, load]);

  const open = (kind, item) => {
    setErrors({});
    setForm({ kind, item, date: (kind === 'event' ? item.date : item.due) || '', text: (kind === 'event' ? item.detail : '') || '' });
  };

  const done = (res, message) => {
    if (shown.current === matterId) setPath(res.data);
    addToast(message, 'success');
    onChanged?.();
  };

  const save = async (e) => {
    e.preventDefault();
    const { kind, item, date, text } = form;
    setErrors({});
    setSaving(true);
    try {
      if (kind === 'event') {
        done(await apiClient.put(`${base}/events/${item.id}`, { date, ...(text.trim() ? { detail: text.trim() } : {}) }), 'Saved. The dates were worked out again.');
      } else {
        const body = { date, computed: item.computed, ...(text.trim() ? { note: text.trim() } : {}) };
        done(await apiClient.post(`${base}/deadlines/${encodeURIComponent(item.key)}/confirm`, body), 'Date confirmed.');
      }
      setForm(null);
    } catch (err) {
      const wrong = fieldErrors(err);
      setErrors({ ...wrong, form: Object.keys(wrong).length ? '' : err?.message || 'This could not be saved.' });
      if (err?.code === 'CASE_DATE_CHANGED') load();
    } finally {
      setSaving(false);
    }
  };

  const clear = async () => {
    try {
      done(await apiClient.delete(`${base}/events/${clearing.id}`), 'Removed. The dates were worked out again.');
    } catch (err) {
      addToast(err?.message || 'This could not be removed.', 'error');
    }
  };

  if (error) {
    return (
      <div className="p-4 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-950 flex items-start gap-2" role="alert">
        <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
        <span className="flex-1">{error}</span>
        <button type="button" className="font-semibold underline" onClick={load}>Try again</button>
      </div>
    );
  }
  if (!path) return <p className="p-6 text-xs text-[#667085] flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading the case…</p>;

  const stages = [...new Set(path.events.map((e) => e.stage))];
  const box = 'bg-white border border-[#D9D6CF] rounded-lg shadow-sm';
  const unconfirmed = path.deadlines.filter((d) => !d.review && !d.doneOn).length;

  return (
    <div className="space-y-5 text-xs text-[#202A35]">
      <section className={box}>
        <header className="p-4 border-b border-[#D9D6CF]">
          <h2 className="text-lg font-bold text-[#06244B]">Case Events</h2>
          <p className="text-[#667085]">Record what happened and when. The dates below follow from these events.</p>
          {!path.detailsSaved && <p className="mt-2 p-2 rounded bg-amber-50 border border-amber-200 text-amber-900">Save the case details first. Some events are kept there.</p>}
        </header>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-4 p-4">
          {stages.map((stage) => (
            <div key={stage}>
              <h3 className="font-bold text-[#A4432B] mb-1">{stage}</h3>
              <ul className="divide-y divide-[#D9D6CF]/60">
                {path.events.filter((e) => e.stage === stage).map((e) => (
                  <li key={e.id} className="py-2 flex items-start gap-2">
                    {e.date ? <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" /> : <Clock className="w-4 h-4 shrink-0 text-slate-400" />}
                    <div className="flex-1 min-w-0">
                      <p className={e.date ? 'font-semibold text-[#06244B]' : 'text-[#667085]'}>{e.label}</p>
                      {e.detail && <p className="text-[#475467] break-words">{e.detail}</p>}
                    </div>
                    {e.date && <span className="font-mono whitespace-nowrap">{formatDay(e.date)}</span>}
                    {canEdit && (e.date ? (
                      <span className="whitespace-nowrap">
                        <button type="button" onClick={() => open('event', e)} className="p-0.5 text-[#06244B] hover:text-[#A4432B]" aria-label={`Edit ${e.label}`}><Pencil className="w-3.5 h-3.5" /></button>
                        <button type="button" onClick={() => setClearing(e)} className="p-0.5 ml-1 text-[#B42318]" aria-label={`Remove ${e.label}`}><Trash2 className="w-3.5 h-3.5" /></button>
                      </span>
                    ) : (
                      <button type="button" disabled={e.needsDetails} onClick={() => open('event', e)} className="font-semibold text-[#06244B] underline disabled:opacity-40" aria-label={`Record ${e.label}`}>Record</button>
                    ))}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <section className={box}>
        <header className="p-4 border-b border-[#D9D6CF]">
          <h2 className="text-lg font-bold text-[#06244B]">Dates and Tasks</h2>
          <p className="text-[#667085]">
            Worked out from the events. Weekends and Utah court holidays are taken into account; no days are added for mail service.
            {unconfirmed > 0 && <strong className="text-[#A4432B]"> {unconfirmed} {unconfirmed === 1 ? 'date needs' : 'dates need'} attorney review.</strong>}
          </p>
        </header>
        {path.deadlines.length === 0 ? (
          <p className="p-6 text-center text-[#667085]">No dates yet. They appear when an event is recorded.</p>
        ) : (
          <ul className="divide-y divide-[#D9D6CF]/60">
            {path.deadlines.map((d) => (
              <li key={d.key} className="p-4 flex flex-col md:flex-row md:items-start gap-3">
                <div className="md:w-28 shrink-0">
                  <p className="font-mono font-bold text-sm text-[#06244B]">{formatDay(d.due)}</p>
                  {d.previousDue && <p className="font-mono text-[#98A2B3] line-through" title="Date before the last change">{formatDay(d.previousDue)}</p>}
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <p className="font-semibold text-[#06244B] break-words">{d.title} {dateState(d)}</p>
                  <p className="text-[#475467]">{d.basis}. {d.legal ? 'Rule' : 'Basis'}: {d.source}</p>
                  {d.caution && !d.doneOn && <p className="text-amber-800">{d.caution}</p>}
                  {d.task && <p className="text-[#667085]">Task {d.task.code}: {d.task.status}{d.task.assignee ? `, ${d.task.assignee}` : ''}</p>}
                </div>
                <div className="md:w-52 shrink-0 md:text-right space-y-1">
                  {d.review ? (
                    <>
                      <Badge tone="green">Confirmed</Badge>
                      <p className="text-[#667085]">{d.review.by}{d.review.note ? `: ${d.review.note}` : ''}</p>
                    </>
                  ) : !d.doneOn && <Badge tone="amber">Attorney review needed</Badge>}
                  {canConfirm && !d.doneOn && (
                    <div><button type="button" onClick={() => open('confirm', d)} className="font-semibold text-[#06244B] underline" aria-label={`Review ${d.title}`}>{d.review ? 'Change date' : 'Review and confirm'}</button></div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {path.waiting.length > 0 && (
          <details className="p-4 border-t border-[#D9D6CF] text-[#475467]">
            <summary className="cursor-pointer font-semibold text-[#06244B]">Dates still waiting for an event ({path.waiting.length})</summary>
            <ul className="mt-2 list-disc pl-5 space-y-0.5">
              {path.waiting.map((w) => <li key={w.title}>{w.title}: after &ldquo;{w.after}&rdquo;</li>)}
            </ul>
          </details>
        )}
      </section>

      <section className={`${box} p-4`}>
        <h2 className="text-lg font-bold text-[#06244B]">Before This Matter Is Closed</h2>
        {path.closing.length === 0 ? (
          <p className="text-emerald-800 font-semibold">Nothing of the {path.areaName} record is missing.</p>
        ) : (
          <ul className="mt-1 list-disc pl-5 space-y-0.5">{path.closing.map((c) => <li key={c}>{c}</li>)}</ul>
        )}
      </section>

      <Modal isOpen={Boolean(form)} onClose={() => setForm(null)} title={form?.kind === 'event' ? form.item.label : 'Review this date'} subtitle={form?.kind === 'confirm' ? form.item.title : undefined} maxWidth="max-w-md">
        {form && (
          <form onSubmit={save} className="space-y-3 text-xs">
            {errors.form && <p className="p-2.5 rounded bg-red-50 border border-red-200 text-red-800" role="alert">{errors.form}</p>}
            {form.kind === 'confirm' && (
              <p className="p-2.5 rounded bg-slate-50 border border-slate-200">
                Worked out: <strong>{formatDay(form.item.computed)}</strong>. {form.item.basis}. {form.item.source}.{form.item.caution ? ` ${form.item.caution}` : ''}
              </p>
            )}
            <Input label="Date" type="date" required value={form.date} error={errors.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} />
            <div>
              <label htmlFor="case-path-text" className="block font-semibold text-[#06244B] mb-1">
                {form.kind === 'event' ? form.item.detailLabel || 'Note' : 'Note, needed when you set another date'}{form.kind === 'event' && form.item.detailLabel ? ' *' : ''}
              </label>
              <textarea
                id="case-path-text"
                rows={2}
                required={form.kind === 'event' ? Boolean(form.item.detailLabel) : form.date !== form.item.computed}
                value={form.text}
                onChange={(e) => setForm((f) => ({ ...f, text: e.target.value }))}
                className="w-full p-2 border border-[#D9D6CF] rounded bg-white"
              />
              {(errors.detail || errors.note) && <p className="mt-1 text-red-700">{errors.detail || errors.note}</p>}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-[#D9D6CF]">
              <Button size="sm" variant="outline" type="button" onClick={() => setForm(null)}>Cancel</Button>
              <Button size="sm" type="submit" loading={saving}>{form.kind === 'event' ? 'Save' : 'Confirm Date'}</Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(clearing)}
        onClose={() => setClearing(null)}
        onConfirm={clear}
        title="Remove this event?"
        message={`"${clearing?.label || ''}" will be removed, and the open tasks that follow from it will be cancelled.`}
        confirmLabel="Remove"
      />
    </div>
  );
}
