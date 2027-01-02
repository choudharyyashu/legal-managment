import { localDay } from './formatDate';

const two = (n) => String(n).padStart(2, '0');

/** First and last day of the named period, as YYYY-MM-DD. */
export function periodOf(preset, today = localDay()) {
  const [year, month] = today.split('-').map(Number);
  const wholeMonth = (y, m) => ({ from: `${y}-${two(m)}-01`, to: `${y}-${two(m)}-${two(new Date(y, m, 0).getDate())}` });
  if (preset === 'this-month') return { ...wholeMonth(year, month), to: today };
  if (preset === 'last-month') return month === 1 ? wholeMonth(year - 1, 12) : wholeMonth(year, month - 1);
  if (preset === 'last-year') return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` };
  return { from: `${year}-01-01`, to: today };
}

export const PERIOD_PRESETS = [
  { value: 'this-year', label: 'This year to date' },
  { value: 'last-year', label: 'Last year' },
  { value: 'this-month', label: 'This month to date' },
  { value: 'last-month', label: 'Last month' },
  { value: 'custom', label: 'Choose dates' },
];
