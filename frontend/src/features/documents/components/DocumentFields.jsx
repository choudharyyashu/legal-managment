import React from 'react';

const BOX = 'w-full text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#06244B]';

/** Facts the software has no record for. `fields`: { key, label, type: text | date | currency, required }. */
export function FactInputs({ fields, values, onChange }) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
      {fields.map((field) => {
        const id = `fact-${field.key}`;
        const props = {
          id,
          value: values[field.key] ?? '',
          onChange: (e) => onChange(field.key, e.target.value),
          className: BOX,
        };
        return (
          <div key={field.key}>
            <label htmlFor={id} className="block text-[11px] font-semibold text-slate-700 mb-1">
              {field.label} {field.required ? <span className="text-rose-700">*</span> : <span className="font-normal text-slate-500">(optional)</span>}
            </label>
            {field.type === 'date' && <input type="date" {...props} />}
            {field.type === 'currency' && <input type="number" step="0.01" min="0" placeholder="0.00" {...props} />}
            {!['date', 'currency'].includes(field.type) && <textarea rows={2} {...props} />}
          </div>
        );
      })}
    </div>
  );
}

/** One box for each section of legal text. Read-only for everyone but attorneys. */
export function WordingInputs({ sections, values, onChange, readOnly = false }) {
  return (
    <div className="space-y-3">
      {sections.map((section) => {
        const id = `wording-${section.key}`;
        return (
          <div key={section.key}>
            <label htmlFor={id} className="block text-[11px] font-semibold text-slate-700 mb-1">{section.title}</label>
            {readOnly ? (
              <p id={id} className="text-xs whitespace-pre-wrap p-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-700">
                {values[section.key] || 'Waiting for the attorney’s text.'}
              </p>
            ) : (
              <textarea id={id} rows={4} value={values[section.key] ?? ''} onChange={(e) => onChange(section.key, e.target.value)} className={BOX} />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Leaves out what was not filled in, so an empty box never counts as an answer. */
export const filledIn = (values) => Object.fromEntries(Object.entries(values).filter(([, v]) => String(v ?? '').trim() !== ''));
