/**
 * Application dates (appliedAt, followUpAt) are calendar dates stored as UTC
 * midnight, so they are formatted and edited in UTC to avoid off-by-one days.
 */
const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' });

export function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : dateFmt.format(d);
}

/** ISO date string (YYYY-MM-DD) for <input type="date">. */
export function toDateInput(value) {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
}

export function todayInput() {
  const now = new Date();
  // Local calendar day, expressed as YYYY-MM-DD.
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function daysSince(value) {
  if (!value) return null;
  const today = Date.parse(todayInput());
  const then = Date.parse(toDateInput(value));
  return Math.max(0, Math.round((today - then) / 86_400_000));
}

export function formatSalary({ min, max, currency } = {}) {
  if (min == null && max == null) return '';
  const n = (v) => Number(v).toLocaleString();
  const range = min != null && max != null ? `${n(min)}–${n(max)}` : n(min ?? max);
  return currency ? `${currency} ${range}` : range;
}

const dateTimeFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/**
 * Timeline timestamps: a UTC-midnight value is a calendar date (e.g. the
 * applied-on date of a manual entry) and is shown without a time; anything
 * else is a real moment and is shown in local time.
 */
export function formatEventDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.getTime() % 86_400_000 === 0 ? formatDate(d) : dateTimeFmt.format(d);
}

export function daysAgoLabel(value) {
  const days = daysSince(value);
  if (days === null) return '';
  if (days === 0) return 'Today';
  if (days === 1) return '1 day ago';
  return `${days} days ago`;
}
