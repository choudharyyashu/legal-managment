import React from 'react';

/** Saved in the place of an answer, so that "nobody asked yet" and "the client does not know" stay apart. */
export const UNKNOWN = '~unknown';
export const NOT_APPLICABLE = '~na';
const WORDS = {
  en: { [UNKNOWN]: 'Unknown', [NOT_APPLICABLE]: 'Does not apply', none: 'Not answered', clear: 'Change', record: 'From the case records', derived: 'Filled in from another answer', date: 'MM/DD/YYYY' },
  es: { [UNKNOWN]: 'No se sabe', [NOT_APPLICABLE]: 'No aplica', none: 'Sin respuesta', clear: 'Cambiar', record: 'Del expediente', derived: 'Completado con otra respuesta', date: 'MM/DD/AAAA' },
};

/** One question of an official form or questionnaire. With `states`, it can be marked as unknown or not applicable. */
export function AnswerField({ label, value, onChange, options, maxLength = 500, placeholder, states = false, source, derived, kind, language = 'en', disabled = false }) {
  const words = WORDS[language];
  const open = !value && !derived;
  const look = `w-full mt-1 p-2 border rounded font-normal text-[#202A35] ${open ? 'border-amber-400 bg-amber-50' : 'border-[#D9D6CF] bg-white'}`;
  const marked = value === UNKNOWN || value === NOT_APPLICABLE;
  const hint = value ? (source === 'record' ? words.record : '') : derived ? `${words.derived}: ${options?.find(([v]) => v === derived)?.[language === 'es' ? 2 : 1] || options?.find(([v]) => v === derived)?.[1] || derived}` : '';
  return (
    <div className="text-xs">
      <label className="block font-semibold text-[#06244B]">
        {label}
        {marked ? (
          <input value={words[value]} readOnly className={`${look} italic bg-slate-50`} />
        ) : options ? (
          <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={look}>
            <option value="">{words.none}</option>
            {options.map(([v, en, es]) => (
              <option key={v} value={v}>{(language === 'es' && es) || en}</option>
            ))}
          </select>
        ) : maxLength > 500 ? (
          <textarea value={value} onChange={(e) => onChange(e.target.value)} maxLength={maxLength} rows={4} placeholder={placeholder} disabled={disabled} className={look} />
        ) : (
          <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={maxLength} autoComplete="off" placeholder={kind === 'date' ? words.date : placeholder} disabled={disabled} className={look} />
        )}
      </label>
      {(hint || (states && !disabled && (marked || !value))) && (
        <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-[#667085]">
          {hint && <span>{hint}</span>}
          {states && !disabled && (marked ? (
            <button type="button" onClick={() => onChange('')} className="underline">{words.clear}</button>
          ) : !value && [UNKNOWN, NOT_APPLICABLE].map((s) => (
            <button key={s} type="button" aria-label={`${words[s]}: ${label}`} onClick={() => onChange(s)} className="underline">{words[s]}</button>
          )))}
        </div>
      )}
    </div>
  );
}
