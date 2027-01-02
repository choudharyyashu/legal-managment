import React from 'react';

const FIELD = 'w-full mt-1 p-2 border border-[#D9D6CF] rounded font-normal bg-white text-xs text-[#202A35]';

/** A detail behind another answer is asked once that answer calls for it. */
const isAsked = (part, values) => !part.when || part.when.slice(1).includes(values[part.when[0]] || '');

/** The details one line of an official form asks for. */
export function PartInputs({ parts = [], values, onChange }) {
  if (parts.length === 0) return null;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {parts.filter((p) => isAsked(p, values)).map((p) => (
        <label key={p.key} className="block text-xs font-semibold text-[#06244B]">
          {p.label}
          {p.options ? (
            <select value={values[p.key] || ''} onChange={(e) => onChange({ ...values, [p.key]: e.target.value })} className={FIELD}>
              <option value="">Not answered</option>
              {p.options.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          ) : (
            <input value={values[p.key] || ''} maxLength={500} onChange={(e) => onChange({ ...values, [p.key]: e.target.value })} className={FIELD} />
          )}
        </label>
      ))}
    </div>
  );
}

/** Puts a saved entry on its line of the official schedule. */
export function LineAndDetails({ lines = [], values, onChange }) {
  if (lines.length === 0) return null;
  const line = lines.find((l) => l.code === values.line);
  return (
    <div className="space-y-3 rounded-lg border border-[#D9D6CF] bg-slate-50 p-3">
      <label className="block text-xs font-semibold text-[#06244B]">
        Line of the official form
        <select value={values.line || ''} onChange={(e) => onChange({ ...values, line: e.target.value })} className={FIELD}>
          <option value="">Not chosen: the entry and the totals stay open on the form</option>
          {lines.map((l) => (
            <option key={l.code} value={l.code}>{l.number ?? l.code}. {l.label}</option>
          ))}
        </select>
      </label>
      <PartInputs parts={line?.parts} values={values} onChange={onChange} />
    </div>
  );
}

/** Only what the chosen line asks for; the server refuses anything else. */
export function askedOnly(parts = [], values, line) {
  const kept = Object.fromEntries(parts.filter((p) => isAsked(p, values)).map((p) => [p.key, (values[p.key] || '').trim()]).filter(([, v]) => v));
  return line ? { ...kept, line } : kept;
}
