/**
 * Calendar-date helpers.
 *
 * Every stored date is a 'YYYY-MM-DD' string in the user's LOCAL timezone —
 * a calendar day, not an instant. (v0.1 used UTC, so for a user in Taiwan the
 * "day" flipped at 08:00 and late-night practice was filed under yesterday.)
 *
 * Arithmetic on those strings is done in UTC, which keeps it immune to DST:
 * the strings are only labels for days.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'];

/** Local calendar date of `date` as 'YYYY-MM-DD'. */
export function toDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Today's local calendar date as 'YYYY-MM-DD'. */
export function todayDateString(now = new Date()) {
  return toDateString(now);
}

export function isValidDateString(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const t = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === value;
}

export function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayIndex(dateStr) {
  return new Date(`${dateStr}T00:00:00Z`).getUTCDay();
}

export function weekdayLabel(dateStr) {
  return `週${WEEKDAYS_ZH[weekdayIndex(dateStr)]}`;
}

/** '12/5（四）', or '12/5' with `{ weekday: false }`. */
export function formatMonthDay(dateStr, { weekday = true } = {}) {
  if (!isValidDateString(dateStr)) return '—';
  const [, m, d] = dateStr.split('-');
  const base = `${Number(m)}/${Number(d)}`;
  return weekday ? `${base}（${WEEKDAYS_ZH[weekdayIndex(dateStr)]}）` : base;
}

/**
 * Human label for a date relative to today: 今天 / 明天 / 後天 / 3 天後 /
 * 昨天 / 5 天前 — or 逾期 5 天 with `{ overdue: true }`.
 */
export function relativeDay(dateStr, today = todayDateString(), { overdue = false } = {}) {
  if (!isValidDateString(dateStr)) return '—';
  const n = daysBetween(today, dateStr);
  if (n === 0) return '今天';
  if (n === 1) return '明天';
  if (n === 2) return '後天';
  if (n > 0) return `${n} 天後`;
  if (overdue) return `逾期 ${-n} 天`;
  if (n === -1) return '昨天';
  return `${-n} 天前`;
}

/** Milliseconds until the next local midnight, plus a small safety margin. */
export function msUntilNextLocalMidnight(now = new Date(), marginMs = 5000) {
  const next = new Date(now);
  next.setHours(24, 0, 0, 0);
  return next.getTime() - now.getTime() + marginMs;
}
