/**
 * Counting court days. Days are YYYY-MM-DD texts, so no time zone can move them.
 *
 * Utah R. Civ. P. 6(a): every day counts, weekends and holidays included. When the last day is a Saturday, Sunday or
 * legal holiday, counting goes on in the same direction: forward after an event, backward before one.
 */
import { addDays } from '../../utils/firm-time.js';

const at = (day: string) => new Date(`${day}T00:00:00.000Z`);
const weekday = (day: string) => at(day).getUTCDay();
const iso = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);

/** The n-th given weekday of a month; n = -1 is the last one. */
function nth(year: number, month: number, dow: number, n: number): string {
  if (n > 0) return iso(year, month, 1 + ((dow - new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 7) % 7) + (n - 1) * 7);
  const last = new Date(Date.UTC(year, month, 0));
  return iso(year, month, last.getUTCDate() - ((last.getUTCDay() - dow + 7) % 7));
}

/** A fixed-date holiday is kept on Friday when it falls on a Saturday, and on Monday when it falls on a Sunday. */
const kept = (day: string) => (weekday(day) === 6 ? addDays(day, -1) : weekday(day) === 0 ? addDays(day, 1) : day);

/** Utah Code 63G-1-301: through 2026 on the Monday before (or after a weekend); from 2027 (H.B. 309) like any fixed date. */
function juneteenth(year: number): string {
  const day = iso(year, 6, 19);
  const dow = weekday(day);
  if (year >= 2027 || dow === 1) return kept(day);
  return addDays(day, dow === 6 ? 2 : dow === 0 ? 1 : 1 - dow);
}

// Good Friday became a state holiday in 2026. It is left out: whether the courts treat it as one is not clear, and without
// it a date is never later than it should be.
const known = new Map<number, Set<string>>();
function holidays(year: number): Set<string> {
  let days = known.get(year);
  if (!days) {
    days = new Set([
      kept(iso(year, 1, 1)),
      kept(iso(year + 1, 1, 1)),
      nth(year, 1, 1, 3), // Martin Luther King Jr. Day
      nth(year, 2, 1, 3), // Washington and Lincoln Day
      nth(year, 5, 1, -1), // Memorial Day
      juneteenth(year),
      kept(iso(year, 7, 4)),
      kept(iso(year, 7, 24)), // Pioneer Day
      nth(year, 9, 1, 1), // Labor Day
      nth(year, 10, 1, 2), // Columbus Day
      kept(iso(year, 11, 11)), // Veterans Day
      nth(year, 11, 4, 4), // Thanksgiving
      kept(iso(year, 12, 25)),
    ]);
    known.set(year, days);
  }
  return days;
}

export const isCourtDay = (day: string): boolean => ![0, 6].includes(weekday(day)) && !holidays(Number(day.slice(0, 4))).has(day);

function toCourtDay(day: string, step: 1 | -1): string {
  let result = day;
  while (!isCourtDay(result)) result = addDays(result, step);
  return result;
}

/** The same day some months later. 30 November plus 3 months is the last day of February. */
function addMonths(day: string, months: number): string {
  const d = at(day);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months + 1, 0));
  return iso(last.getUTCFullYear(), last.getUTCMonth() + 1, Math.min(d.getUTCDate(), last.getUTCDate()));
}

/** A length of time. Negative numbers count back from the event. */
export interface Span {
  days?: number;
  courtDays?: number;
  months?: number;
}

export function courtDate(from: string, span: Span): string {
  // A date that was set for a day stays on that day.
  if (span.days === 0 && !span.months && !span.courtDays) return from;
  if (span.courtDays) {
    const step = span.courtDays > 0 ? 1 : -1;
    let day = from;
    for (let left = Math.abs(span.courtDays); left > 0; ) {
      day = addDays(day, step);
      if (isCourtDay(day)) left--;
    }
    return day;
  }
  let day = span.months ? addMonths(from, span.months) : from;
  if (span.days) day = addDays(day, span.days);
  return toCourtDay(day, (span.days ?? span.months ?? 0) < 0 ? -1 : 1);
}

export function spanText(span: Span): string {
  const [n, unit] = span.courtDays ? [span.courtDays, 'business day'] : span.months ? [span.months, 'month'] : [span.days || 0, 'day'];
  const first = n === 0 ? 'On the day of' : `${Math.abs(n)} ${unit}${Math.abs(n) === 1 ? '' : 's'} ${n < 0 ? 'before' : 'after'}`;
  return span.months && span.days ? `${span.months} months and ${span.days} days after` : first;
}
