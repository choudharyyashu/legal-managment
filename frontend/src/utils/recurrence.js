const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = { Monthly: 1, Quarterly: 3, Annually: 12 };

export const MAX_OCCURRENCES = 120;

const text = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
/** 'Monday' for '2027-01-04'; undefined for an empty or unfinished date. */
export const weekdayOf = (date) => DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const isWeekend = (d) => [0, 6].includes(d.getUTCDay());

/** The same day of a later month, or its last day when the month is shorter. */
function addMonths(d, n) {
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return addDays(first, Math.min(d.getUTCDate(), last) - 1);
}

/** Every date (YYYY-MM-DD) of a series, first and last day included. Stops one past MAX_OCCURRENCES. */
export function occurrences({ frequency, dayOfWeek, startDate, endDate, excludeWeekends }) {
  let first = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(first.getTime()) || Number.isNaN(end.getTime())) return [];
  if (frequency === 'Weekly') while (DAYS[first.getUTCDay()] !== dayOfWeek) first = addDays(first, 1);

  const step = { Daily: 1, Weekly: 7, 'Bi-Weekly': 14 }[frequency];
  const dates = [];
  for (let i = 0; dates.length <= MAX_OCCURRENCES; i += 1) {
    let day = step ? addDays(first, i * step) : addMonths(first, i * MONTHS[frequency]);
    if (day > end) break;
    if (frequency === 'Daily' && isWeekend(day)) continue;
    while (excludeWeekends && isWeekend(day)) day = addDays(day, 1);
    dates.push(text(day));
  }
  return dates;
}

/** Saves one record per date, in order. Stops at the first failure and says how far it got. */
export async function saveSeries(dates, saveOne) {
  let saved = 0;
  try {
    for (const date of dates) {
      await saveOne(date);
      saved += 1;
    }
    return { saved, error: null };
  } catch (error) {
    return { saved, error };
  }
}
