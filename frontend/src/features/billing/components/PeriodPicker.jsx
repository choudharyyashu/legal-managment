import React, { useState } from 'react';
import { Select } from '../../../components/ui/Select';
import { DatePicker } from '../../../components/ui/DatePicker';
import { PERIOD_PRESETS, periodOf } from '../../../utils/reportPeriod';

/** Chooses the first and last day of a report. Nothing is reported back until both days make a valid period. */
export function PeriodPicker({ period, onChange }) {
  const [preset, setPreset] = useState('this-year');
  const [draft, setDraft] = useState(period);
  const isWrong = Boolean(draft.from && draft.to && draft.from > draft.to);

  const choosePreset = (value) => {
    setPreset(value);
    if (value === 'custom') return setDraft(period);
    return onChange(periodOf(value));
  };
  const chooseDay = (change) => {
    const next = { ...draft, ...change };
    setDraft(next);
    if (next.from && next.to && next.from <= next.to) onChange(next);
  };

  return (
    <div className="flex flex-wrap items-start gap-3">
      <div className="w-52">
        <Select
          label="Period"
          placeholder={null}
          options={PERIOD_PRESETS}
          value={preset}
          onChange={(e) => choosePreset(e.target.value)}
        />
      </div>
      {preset === 'custom' && (
        <>
          <div className="w-40">
            <DatePicker label="From" value={draft.from} onChange={(from) => chooseDay({ from })} />
          </div>
          <div className="w-40">
            <DatePicker
              label="To"
              value={draft.to}
              onChange={(to) => chooseDay({ to })}
              error={isWrong ? 'This is before the first day.' : undefined}
            />
          </div>
        </>
      )}
    </div>
  );
}
