/**
 * Spaced-repetition scheduler — pure functions, no side effects.
 *
 * Score scale (1–5) and the base interval each score schedules:
 *   1 不會 → 1 day      2 看懂 → 2 days      3 半會 → 4 days
 *   4 會   → 8 days     5 熟練 → 21 days
 *
 * Consecutive good ratings (score ≥ 4) double the interval each time:
 * base × 2^(streak − 1), capped at MAX_INTERVAL_DAYS. Auto-estimated ratings
 * are less trustworthy, so their interval is shortened to 70 %.
 *
 * A problem is a "mistake" (錯題) while its two most recent ratings are both
 * ≤ 2. Mistakes join the daily queue every day — until they are rated well —
 * but never twice on the same day.
 *
 * Streaks and mistakes count days, not ratings: when a problem is rated more
 * than once on the same day, only that day's last rating counts.
 */
import { addDays, todayDateString } from './dates.js';

export { addDays, todayDateString };

export const BASE_INTERVALS = Object.freeze({ 1: 1, 2: 2, 3: 4, 4: 8, 5: 21 });
export const MAX_INTERVAL_DAYS = 180;
export const AUTO_INTERVAL_FACTOR = 0.7;
export const DEFAULT_DAILY_CAP = 20;
export const MAX_DAILY_CAP = 200;

export function isValidScore(score) {
  return Number.isInteger(score) && score >= 1 && score <= 5;
}

/**
 * The rating history with one entry per day — the day's last rating — so that
 * rating a problem again on the same day (in another tab, or after closing the
 * card) neither stretches the streak nor turns two quick low scores into a
 * mistake. Ratings are stored in chronological order.
 */
export function dailyRatings(history) {
  const out = [];
  for (const rating of Array.isArray(history) ? history : []) {
    const prev = out[out.length - 1];
    if (prev && rating?.date && prev.date === rating.date) out[out.length - 1] = rating;
    else out.push(rating);
  }
  return out;
}

/** Number of trailing days whose rating is ≥ 4. */
export function countTrailingGoodStreak(history) {
  const days = dailyRatings(history);
  let count = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].score >= 4) count++;
    else break;
  }
  return count;
}

/**
 * Interval in days scheduled by `newRating`.
 * @param {{score:number, auto?:boolean}} newRating
 * @param {Array<{score:number}>} history  full history, new rating included
 */
export function intervalFor(newRating, history) {
  const score = isValidScore(newRating?.score) ? newRating.score : 1;
  let interval = BASE_INTERVALS[score];
  if (score >= 4) {
    const streak = Math.max(1, countTrailingGoodStreak(history));
    interval = Math.min(interval * 2 ** (streak - 1), MAX_INTERVAL_DAYS);
  }
  if (newRating?.auto) interval = Math.max(1, Math.floor(interval * AUTO_INTERVAL_FACTOR));
  return interval;
}

/**
 * Next-review date for a problem given its new rating and full history
 * (with the new rating already appended).
 * @returns {string} 'YYYY-MM-DD'
 */
export function nextReviewDate(newRating, history) {
  return addDays(newRating.date, intervalFor(newRating, history));
}

/** What interval each score 1–5 would schedule if submitted today. */
export function previewIntervals(history = [], { auto = false, today = todayDateString() } = {}) {
  const out = {};
  for (let score = 1; score <= 5; score++) {
    const rating = { date: today, score, auto };
    out[score] = intervalFor(rating, [...history, rating]);
  }
  return out;
}

/** True iff the ratings of the two most recent days are both ≤ 2. */
export function isMistake(history) {
  const days = dailyRatings(history);
  if (days.length < 2) return false;
  return days.slice(-2).every(r => r.score <= 2);
}

export function lastRating(problem) {
  const ratings = problem?.ratings;
  return Array.isArray(ratings) && ratings.length ? ratings[ratings.length - 1] : null;
}

export function reviewedOn(problem, date) {
  return lastRating(problem)?.date === date;
}

/**
 * Due today: scheduled for today or earlier, or a mistake — unless it was
 * already rated today.
 */
export function isDue(problem, today = todayDateString()) {
  if (!problem || reviewedOn(problem, today)) return false;
  if (problem.is_mistake) return true;
  return typeof problem.next_review === 'string' && problem.next_review <= today;
}

/** All due slugs, most urgent first: mistakes, then oldest due date. */
export function getDueSlugs(problems, today = todayDateString()) {
  return Object.entries(problems || {})
    .filter(([, p]) => isDue(p, today))
    .sort(([slugA, a], [slugB, b]) =>
      Number(Boolean(b.is_mistake)) - Number(Boolean(a.is_mistake)) ||
      (a.next_review || '').localeCompare(b.next_review || '') ||
      slugA.localeCompare(slugB))
    .map(([slug]) => slug);
}

export function normalizeCap(cap) {
  const n = Number.parseInt(cap, 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_DAILY_CAP) : DEFAULT_DAILY_CAP;
}

/**
 * Problems reviewed today: rated today after having been rated on an earlier
 * day. A first attempt at a new problem is practice, not a review, so it does
 * not use up the daily cap.
 */
export function countReviewedToday(problems, today = todayDateString()) {
  let count = 0;
  for (const p of Object.values(problems || {})) {
    const ratings = Array.isArray(p?.ratings) ? p.ratings : [];
    if (lastRating(p)?.date === today && ratings.some(r => r.date < today)) count++;
  }
  return count;
}

/** How many more reviews the daily cap allows today. */
export function remainingCap(problems, cap = DEFAULT_DAILY_CAP, today = todayDateString()) {
  return Math.max(0, normalizeCap(cap) - countReviewedToday(problems, today));
}

/** Size of today's queue — same as getTodayQueue(...).length, without shuffling. */
export function countTodayQueue(problems, cap = DEFAULT_DAILY_CAP, today = todayDateString()) {
  return Math.min(getDueSlugs(problems, today).length, remainingCap(problems, cap, today));
}

/**
 * Today's review queue: the most urgent due problems, up to what is left of
 * the daily cap, shuffled so that patterns are interleaved during the session.
 */
export function getTodayQueue(problems, cap = DEFAULT_DAILY_CAP, today = todayDateString(), random = Math.random) {
  return shuffle(getDueSlugs(problems, today).slice(0, remainingCap(problems, cap, today)), random);
}

/** Every current mistake, shuffled. */
export function getMistakeQueue(problems, random = Math.random) {
  const slugs = Object.entries(problems || {})
    .filter(([, p]) => p?.is_mistake)
    .map(([slug]) => slug)
    .sort();
  return shuffle(slugs, random);
}

/** "Review ahead": the problems coming up soonest that are not due yet. */
export function getAheadQueue(problems, limit = 10, today = todayDateString()) {
  return Object.entries(problems || {})
    .filter(([, p]) => p && !isDue(p, today) && !reviewedOn(p, today) &&
      typeof p.next_review === 'string' && p.next_review > today)
    .sort(([slugA, a], [slugB, b]) => a.next_review.localeCompare(b.next_review) || slugA.localeCompare(slugB))
    .slice(0, Math.max(0, limit))
    .map(([slug]) => slug);
}

/**
 * The next day (after today) on which reviews are due, and how many.
 * Mistakes count as due tomorrow at the latest.
 * @returns {{date:string, count:number} | null}
 */
export function nextUpcoming(problems, today = todayDateString()) {
  const tomorrow = addDays(today, 1);
  let date = null;
  let count = 0;
  for (const p of Object.values(problems || {})) {
    if (!p) continue;
    let when = typeof p.next_review === 'string' ? p.next_review : null;
    if (p.is_mistake && (!when || when > tomorrow)) when = tomorrow;
    if (!when || when <= today) continue;
    if (!date || when < date) {
      date = when;
      count = 1;
    } else if (when === date) {
      count++;
    }
  }
  return date ? { date, count } : null;
}

/** Fisher–Yates shuffle (returns a new array). */
export function shuffle(items, random = Math.random) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
