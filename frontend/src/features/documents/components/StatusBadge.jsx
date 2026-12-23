import React from 'react';

/** `states` is REVIEW_STATES or WORDING_STATES; an unknown value is shown as it is, never as approved. */
export function StatusBadge({ states, value }) {
  const state = states[value] || { label: value || 'Not known', tone: 'bg-slate-100 text-slate-700 border-slate-200' };
  return (
    <span title={state.hint} className={`inline-block px-2 py-0.5 rounded text-[11px] font-bold border whitespace-nowrap ${state.tone}`}>
      {state.label}
    </span>
  );
}
