/**
 * The firm works in Utah, the server runs on UTC. After about 5 PM in Utah the UTC day is already tomorrow, so the
 * day of a posting must be taken from the firm's clock.
 */
export const FIRM_TIME_ZONE = 'America/Denver';

/** The calendar day at the firm as YYYY-MM-DD. Without a value: today. */
export function firmDay(at: Date | number = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: FIRM_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** The calendar day at the firm as the UTC midnight that MySQL DATE columns are stored as. */
export const firmDate = (at: Date | number = new Date()): Date => new Date(`${firmDay(at)}T00:00:00.000Z`);

/** A YYYY-MM-DD day moved by a number of calendar days. */
export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** The firm's today moved by a number of days, for DATE columns. */
export const firmDateIn = (days: number): Date => new Date(`${addDays(firmDay(), days)}T00:00:00.000Z`);

/** The moment when the clock at the firm shows `time` (HH:MM) on `day` (YYYY-MM-DD), summer time included. */
export function firmMoment(day: string, time = '00:00'): Date {
  const wanted = Date.parse(`${day}T${time}:00.000Z`);
  let at = wanted;
  // The second pass corrects the offset on the days the clocks change.
  for (let pass = 0; pass < 2; pass++) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: FIRM_TIME_ZONE,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(at);
    const part = (type: string) => Number(parts.find((p) => p.type === type)!.value);
    at += wanted - Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'));
  }
  return new Date(at);
}

/** The first moment after a month (YYYY-MM) at the firm. */
export function firmMonthEnd(month: string): Date {
  const [year, number] = month.split('-').map(Number);
  return firmMoment(new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10));
}
