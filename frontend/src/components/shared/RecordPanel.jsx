import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { apiClient } from '../../services/apiClient';
import { usePermissions } from '../../hooks/usePermissions';
import { useToast } from '../ui/Toast';
import { Button } from '../ui/Button';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { Modal } from '../ui/Modal';

export const formatMoney = (value) =>
  value === null || value === undefined || value === ''
    ? '—'
    : Number(value).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

export const formatDay = (value) => {
  if (!value) return '—';
  const [y, m, d] = String(value).slice(0, 10).split('-');
  return `${m}/${d}/${y}`;
};

/** `options` is a list, or a function of the form values when the choices depend on another field. */
const optionsOf = (field, values = {}) =>
  ((typeof field.options === 'function' ? field.options(values) : field.options) || []).map((o) => (typeof o === 'string' ? { value: o, label: o } : o));

/** Empties a choice that the other fields no longer allow. */
const dropInvalidChoices = (fields, values) =>
  fields
    .filter((f) => typeof f.options === 'function' && values[f.name] && !optionsOf(f, values).some((o) => o.value === values[f.name]))
    .reduce((next, f) => ({ ...next, [f.name]: '' }), values);

const toInput = (field, value) => {
  if (field.type === 'checkbox') return Boolean(value);
  if (value === null || value === undefined) return '';
  return field.type === 'date' ? String(value).slice(0, 10) : String(value);
};

const toServer = (field, value) => {
  if (field.type === 'checkbox') return Boolean(value);
  const text = String(value ?? '').trim();
  if (text === '') return null;
  return ['money', 'number'].includes(field.type) ? Number(text) : text;
};

const show = (field, value) => {
  if (field.type === 'money') return formatMoney(value);
  if (field.type === 'date') return formatDay(value);
  if (field.type === 'checkbox') return value ? 'Yes' : 'No';
  if (value === null || value === undefined || value === '') return '—';
  return optionsOf(field).find((o) => o.value === value)?.label || String(value);
};

/** Fields of one record. Used by RecordPanel and by single-record forms. */
export function RecordFields({ fields, values, errors = {}, onChange }) {
  const box = 'w-full p-2 border border-[#D9D6CF] rounded bg-white text-xs focus:outline-none focus:border-[#06244B]';
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
      {fields.map((field) => {
        const id = `field-${field.name}`;
        const common = { id, value: values[field.name] ?? '', onChange: (e) => onChange(field.name, e.target.value), className: box };
        const message = errors[field.name];
        return (
          <div key={field.name} className={field.type === 'textarea' || field.wide ? 'sm:col-span-2' : ''}>
            {field.type === 'checkbox' ? (
              <label className="flex items-center gap-2 font-semibold text-[#06244B] pt-5">
                <input type="checkbox" checked={Boolean(values[field.name])} onChange={(e) => onChange(field.name, e.target.checked)} />
                {field.label}
              </label>
            ) : (
              <>
                <label htmlFor={id} className="block font-semibold text-[#06244B] mb-1">
                  {field.label}
                  {field.required && <span className="text-[#A4432B]"> *</span>}
                </label>
                {field.type === 'textarea' ? (
                  <textarea {...common} rows={field.rows || 3} placeholder={field.placeholder} />
                ) : field.type === 'select' ? (
                  <select {...common}>
                    {!(field.required && field.default) && <option value="">{field.required ? 'Choose…' : 'Not set'}</option>}
                    {optionsOf(field, values).map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    {...common}
                    type={field.type === 'money' || field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                    step={field.type === 'money' ? '0.01' : field.step}
                    min={field.type === 'money' ? 0 : field.min}
                    max={field.max}
                    placeholder={field.placeholder}
                  />
                )}
              </>
            )}
            {field.help && !message && <p className="mt-1 text-[11px] text-[#667085]">{field.help}</p>}
            {message && <p className="mt-1 text-[11px] text-red-700">{message}</p>}
          </div>
        );
      })}
    </div>
  );
}

export const emptyValues = (fields) => Object.fromEntries(fields.map((f) => [f.name, f.type === 'checkbox' ? Boolean(f.default) : f.default ?? '']));
export const recordValues = (fields, record) => Object.fromEntries(fields.map((f) => [f.name, toInput(f, record?.[f.name])]));

/** Server errors by field, for forms that show them next to the field. */
export const fieldErrors = (err) =>
  Object.fromEntries((Array.isArray(err?.details?.fields) ? err.details.fields : []).filter((f) => f?.field).map((f) => [f.field, f.message]));

const serverValues = (fields, values) => Object.fromEntries(fields.map((f) => [f.name, toServer(f, values[f.name])]));

/** What to send: only what was filled in for a new record, only what changed for an existing one. */
export function recordPayload(fields, values, original) {
  const entries = fields.map((f) => [f.name, toServer(f, values[f.name]), original ? toServer(f, toInput(f, original[f.name])) : null]);
  return Object.fromEntries(entries.filter(([, now, before]) => now !== before).map(([name, now]) => [name, now]));
}

/**
 * A list of records kept on the server at `path`, with add, edit and remove. Without a path it shows an empty list.
 * Every row shown has been read back from the server; nothing is kept only on the screen.
 */
export function RecordPanel({
  path,
  summaryPath, // totals worked out by the server, given to `children` and to column renderers
  title,
  description,
  fields,
  columns,
  addLabel = 'Add',
  emptyText = 'Nothing has been recorded yet.',
  permission = 'matters:edit', // or a list: any one of them is enough
  fixed = false, // a ledger: entries are added, never changed or removed
  describe = (row) => row[fields[0].name],
  onChanged,
  params, // query for the list, e.g. { practiceAreaId }
  fromServer = (row) => row, // server record -> flat form values
  toServerBody, // all form values -> body; when given, the whole record is sent with PUT
  select = () => true,
  children,
}) {
  const { addToast } = useToast();
  const { hasPermission } = usePermissions();
  const canAdd = [].concat(permission).some((p) => hasPermission(p));
  const canEdit = canAdd && !fixed;
  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // null, {} for a new record, or the record
  const [values, setValues] = useState({});
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(null);
  const latest = useRef('');
  const query = JSON.stringify(params || {});
  const shape = useRef({});
  shape.current = { fromServer, select };
  const byName = Object.fromEntries(fields.map((f) => [f.name, f]));

  const load = useCallback(async () => {
    latest.current = path || '';
    if (!path) return;
    setLoading(true);
    setError('');
    try {
      const [res, totals] = await Promise.all([apiClient.get(path, JSON.parse(query)), summaryPath ? apiClient.get(summaryPath) : null]);
      if (latest.current !== path) return;
      setRows((Array.isArray(res?.data) ? res.data : []).filter(shape.current.select).map(shape.current.fromServer));
      setSummary(totals?.data || null);
    } catch (err) {
      if (latest.current !== path) return;
      setRows([]);
      setError(err?.message || 'These records could not be loaded.');
    } finally {
      if (latest.current === path) setLoading(false);
    }
  }, [path, summaryPath, query]);

  useEffect(() => {
    setRows([]);
    setSummary(null);
    setEditing(null);
    load();
  }, [load]);

  const open = (record) => {
    setErrors({});
    setFormError('');
    setValues(dropInvalidChoices(fields, record ? recordValues(fields, record) : emptyValues(fields)));
    setEditing(record || {});
  };

  const changed = async () => {
    await load();
    onChanged?.();
  };

  const save = async (e) => {
    e.preventDefault();
    const missing = Object.fromEntries(
      fields.filter((f) => f.required && f.type !== 'checkbox' && String(values[f.name] ?? '').trim() === '').map((f) => [f.name, 'This is required.'])
    );
    setErrors(missing);
    setFormError('');
    if (Object.keys(missing).length) return;
    const isNew = !editing.id;
    const changes = recordPayload(fields, values, isNew ? null : editing);
    if (!isNew && Object.keys(changes).length === 0) return setEditing(null);
    const body = toServerBody ? toServerBody(serverValues(fields, values)) : changes;
    setSaving(true);
    try {
      const res = isNew ? await apiClient.post(path, body) : await apiClient[toServerBody ? 'put' : 'patch'](`${path}/${editing.id}`, body);
      (res?.warnings || []).forEach((w) => addToast(typeof w === 'string' ? w : w.message, 'warning'));
      addToast(isNew ? 'Saved.' : 'Changes saved.', 'success');
      setEditing(null);
      await changed();
    } catch (err) {
      const wrong = fieldErrors(err);
      setErrors(wrong);
      const shown = Object.keys(wrong).length > 0 && Object.keys(wrong).every((name) => byName[name]);
      setFormError(shown ? 'Please correct the fields marked below.' : err?.message || 'This could not be saved.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      await apiClient.delete(`${path}/${removing.id}`);
      addToast('Removed.', 'success');
      await changed();
    } catch (err) {
      addToast(err?.message || 'This could not be removed.', 'error');
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#06244B]">{title}</h2>
          {description && <p className="text-xs text-[#667085]">{description}</p>}
        </div>
        {canAdd && path && (
          <Button size="sm" variant="secondary" icon={Plus} onClick={() => open(null)} disabled={Boolean(error)}>
            {addLabel}
          </Button>
        )}
      </div>

      {typeof children === 'function' ? children(rows, summary, changed) : children}

      {error ? (
        <div className="p-4 bg-amber-50 border border-amber-300 rounded-lg text-xs text-amber-950 flex items-start gap-2" role="alert">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
          <span className="flex-1">{error}</span>
          <button type="button" className="font-semibold underline" onClick={load}>Try again</button>
        </div>
      ) : (
        <div className="bg-white border border-[#D9D6CF] rounded-lg shadow-sm overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-xs text-[#202A35]">
            <thead className="bg-[#F5F0E5]/60 text-[#06244B] font-semibold border-b border-[#D9D6CF]">
              <tr>
                {columns.map((c) => (
                  <th key={c.name} className={`py-2.5 px-3 ${byName[c.name]?.type === 'money' || c.money ? 'text-right' : ''}`}>{c.label || byName[c.name]?.label}</th>
                ))}
                {canEdit && <th className="py-2.5 px-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9D6CF]/60">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={columns.length + (canEdit ? 1 : 0)} className="py-8 px-3 text-center text-[#667085]">
                    {loading ? <Loader2 className="w-4 h-4 animate-spin inline" aria-label="Loading" /> : emptyText}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.id} className="align-top hover:bg-[#F5F0E5]/30">
                    {columns.map((c) => (
                      <td key={c.name} className={`py-2.5 px-3 ${byName[c.name]?.type === 'money' || c.money ? 'text-right font-mono whitespace-nowrap' : 'break-words max-w-xs'}`}>
                        {c.render ? c.render(row, summary) : c.money ? formatMoney(row[c.name]) : show(byName[c.name] || {}, row[c.name])}
                      </td>
                    ))}
                    {canEdit && (
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <button type="button" onClick={() => open(row)} className="p-1 text-[#06244B] hover:text-[#A4432B]" aria-label={`Edit ${describe(row)}`}>
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button type="button" onClick={() => setRemoving(row)} className="p-1 ml-1 text-[#B42318] hover:text-red-900" aria-label={`Remove ${describe(row)}`}>
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <Modal isOpen={Boolean(editing)} onClose={() => setEditing(null)} title={editing?.id ? 'Edit' : addLabel} subtitle={title}>
        <form onSubmit={save} className="space-y-4" noValidate>
          {formError && <p className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-800" role="alert">{formError}</p>}
          <RecordFields fields={fields} values={values} errors={errors} onChange={(name, value) => setValues((v) => dropInvalidChoices(fields, { ...v, [name]: value }))} />
          <div className="flex justify-end gap-2 pt-3 border-t border-[#D9D6CF]">
            <Button size="sm" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button size="sm" type="submit" loading={saving}>Save</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={remove}
        title="Remove this record?"
        message={`"${removing ? describe(removing) : ''}" will be removed. The audit log keeps a note of it.`}
        confirmLabel="Remove"
      />
    </section>
  );
}
