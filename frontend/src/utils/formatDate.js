const DAY_ONLY = /^(\d{4})-(\d{2})-(\d{2})(?:T00:00:00(?:\.0+)?Z)?$/;
const DAY_MS = 86400000;
const two = (n) => String(n).padStart(2, '0');

/**
 * Reads a saved date for display or comparison.
 * A day without a time ("2027-02-02", which the server also sends as midnight UTC) is that same day everywhere. Read
 * with new Date() it would be the evening before in Utah. A value with a time is a moment and keeps its local time.
 */
export function toLocalDate(value) {
  const day = typeof value === 'string' ? DAY_ONLY.exec(value) : null;
  return day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(value);
}

/** The day on the user's own calendar as YYYY-MM-DD. Without a value: today. */
export function localDay(value = new Date()) {
  const d = toLocalDate(value);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** Today plus a number of days, as YYYY-MM-DD. */
export function dayFromToday(days) {
  const now = new Date();
  return localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
}

/** Calendar days from today: 0 is today, 1 tomorrow, -1 yesterday. */
export function daysUntil(value) {
  const d = toLocalDate(value);
  const now = new Date();
  return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / DAY_MS);
}

export function formatDate(dateString, options = {}) {
  if (!dateString) return '—';
  try {
    const date = toLocalDate(dateString);
    if (isNaN(date.getTime())) return dateString;
    
    if (options.short) {
      return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
    
    if (options.includeTime) {
      return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    }

    return date.toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  } catch (e) {
    return dateString;
  }
}

export function formatRelativeDays(dateString) {
  if (!dateString) return '';
  const diffDays = daysUntil(dateString);

  if (diffDays < 0) return `${Math.abs(diffDays)}d overdue`;
  if (diffDays === 0) return 'Due today';
  if (diffDays === 1) return 'Due tomorrow';
  return `In ${diffDays} days`;
}

