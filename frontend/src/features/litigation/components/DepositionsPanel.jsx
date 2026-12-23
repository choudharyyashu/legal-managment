import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { RecordFields, emptyValues } from '../../../components/shared/RecordPanel';
import { usePermissions } from '../../../hooks/usePermissions';
import { calendarService } from '../../../services/calendarService';

const FIELDS = [
  { name: 'title', label: 'Witness', required: true, wide: true },
  { name: 'date', label: 'Date', type: 'date', required: true },
  { name: 'start', label: 'Start (HH:MM)', required: true, placeholder: '09:00', default: '09:00' },
  { name: 'end', label: 'End (HH:MM)', required: true, placeholder: '12:00', default: '12:00' },
  { name: 'location', label: 'Place or video link', wide: true },
];
const two = (n) => String(n).padStart(2, '0');
const dayOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const timeOf = (d) => `${two(d.getHours())}:${two(d.getMinutes())}`;
const PREFIX = 'Deposition: ';
const witnessOf = (event) => event.title.replace(PREFIX, '');

/** Depositions of a matter. They are calendar events, so they also show on the firm calendar. */
export function DepositionsPanel({ matterId, onCount }) {
  const { addToast } = useToast();
  const { hasPermission } = usePermissions();
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // {} for a new one, or the event
  const [values, setValues] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const canEdit = hasPermission('matters:edit');

  const load = useCallback(async () => {
    try {
      const rows = await calendarService.getEvents({ matterId, eventType: 'Deposition' });
      setEvents(rows);
      onCount(rows.length);
      setError('');
    } catch (err) {
      setEvents([]);
      setError(err?.message || 'The depositions could not be loaded.');
    }
  }, [matterId, onCount]);

  useEffect(() => {
    load();
  }, [load]);

  const open = (event) => {
    const start = event && new Date(event.startTime);
    setValues(event ? { title: witnessOf(event), date: dayOf(start), start: timeOf(start), end: timeOf(new Date(event.endTime)), location: event.location || '' } : emptyValues(FIELDS));
    setFormError('');
    setEditing(event || {});
  };

  const save = async (e) => {
    e.preventDefault();
    const start = new Date(`${values.date}T${values.start}`);
    const end = new Date(`${values.date}T${values.end}`);
    if (!values.title.trim() || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return setFormError('Enter the witness, the date and both times, for example 09:00.');
    if (end <= start) return setFormError('The end must be after the start.');
    const body = { title: `${PREFIX}${values.title.trim()}`, startTime: start.toISOString(), endTime: end.toISOString(), location: values.location.trim() };
    setSaving(true);
    try {
      if (editing.id) await calendarService.updateEvent(editing.id, body);
      else await calendarService.createEvent({ ...body, eventType: 'Deposition', isCourtAppearance: false, matterId });
      addToast('Deposition saved to the calendar.', 'success');
      setEditing(null);
      await load();
    } catch (err) {
      setFormError(err?.message || 'The deposition could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (event) => {
    if (!window.confirm(`Remove the deposition of ${witnessOf(event)} from the calendar?`)) return;
    try {
      await calendarService.deleteEvent(event.id);
      await load();
    } catch (err) {
      addToast(err?.message || 'The deposition could not be removed.', 'error');
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#06244B]">Depositions</h2>
          <p className="text-xs text-[#667085]">Each deposition is also on the firm calendar.</p>
        </div>
        {canEdit && <Button size="sm" variant="secondary" icon={Plus} onClick={() => open(null)}>Schedule Deposition</Button>}
      </div>
      {error && <p className="p-3 rounded bg-amber-50 border border-amber-300 text-xs text-amber-950" role="alert">{error}</p>}
      <div className="bg-white border border-[#D9D6CF] rounded-lg shadow-sm overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-xs">
          <thead className="bg-[#F5F0E5]/60 text-[#06244B] border-b border-[#D9D6CF]">
            <tr>
              <th className="py-2.5 px-3">Witness</th>
              <th className="py-2.5 px-3">When</th>
              <th className="py-2.5 px-3">Where</th>
              {canEdit && <th className="py-2.5 px-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#D9D6CF]/60">
            {events.length === 0 && <tr><td colSpan={canEdit ? 4 : 3} className="py-8 text-center text-[#667085]">No depositions are scheduled.</td></tr>}
            {events.map((event) => (
              <tr key={event.id}>
                <td className="py-2.5 px-3 font-semibold text-[#06244B]">{witnessOf(event)}</td>
                <td className="py-2.5 px-3">{new Date(event.startTime).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                <td className="py-2.5 px-3 break-words max-w-xs">{event.location || '—'}</td>
                {canEdit && (
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <button type="button" onClick={() => open(event)} className="p-1 text-[#06244B]" aria-label={`Edit ${witnessOf(event)}`}><Pencil className="w-4 h-4" /></button>
                    <button type="button" onClick={() => remove(event)} className="p-1 ml-1 text-[#B42318]" aria-label={`Remove ${witnessOf(event)}`}><Trash2 className="w-4 h-4" /></button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal isOpen={Boolean(editing)} onClose={() => setEditing(null)} title={editing?.id ? 'Edit Deposition' : 'Schedule Deposition'}>
        <form onSubmit={save} className="space-y-4" noValidate>
          {formError && <p className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-800" role="alert">{formError}</p>}
          <RecordFields fields={FIELDS} values={values} onChange={(name, value) => setValues((v) => ({ ...v, [name]: value }))} />
          <div className="flex justify-end gap-2 pt-3 border-t border-[#D9D6CF]">
            <Button size="sm" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button size="sm" type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
