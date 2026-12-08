/**
 * Statistics for the dashboard — pure functions over the stored `problems`
 * object, so they are unit-testable in node.
 */
import { addDays, todayDateString, weekdayIndex } from './dates.js';

/** Map of 'YYYY-MM-DD' → number of ratings submitted that day. */
export function ratingCountsByDate(problems) {
  const counts = new Map();
  for (const p of Object.values(problems || {})) {
    for (const r of p?.ratings || []) {
      if (r?.date) counts.set(r.date, (counts.get(r.date) || 0) + 1);
    }
  }
  return counts;
}

/**
 * Consecutive days with at least one rating, ending today — or yesterday,
 * since a day without practice yet doesn't break the streak until it ends.
 */
export function computeStreak(problems, today = todayDateString()) {
  const counts = ratingCountsByDate(problems);
  let day = counts.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (counts.has(day)) {
    streak++;
    day = addDays(day, -1);
  }
  return streak;
}

/** Number of ratings submitted on or after `sinceDate`. */
export function countRatingsSince(problems, sinceDate) {
  let count = 0;
  for (const p of Object.values(problems || {})) {
    for (const r of p?.ratings || []) {
      if (r?.date && r.date >= sinceDate) count++;
    }
  }
  return count;
}

/** Number of ratings in the last 7 days (today included). */
export function countRatingsThisWeek(problems, today = todayDateString()) {
  return countRatingsSince(problems, addDays(today, -6));
}

/** Problems that have at least one rating. */
export function countPracticed(problems) {
  return Object.values(problems || {}).filter(p => p?.ratings?.length).length;
}

export function countMistakes(problems) {
  return Object.values(problems || {}).filter(p => p?.is_mistake).length;
}

/**
 * Per-pattern proficiency: the average of each problem's LATEST score.
 * @returns {Array<{name:string, count:number, avg:number, pct:number}>}
 *   sorted by count (desc), then name
 */
export function patternStats(problems) {
  const acc = new Map();
  for (const p of Object.values(problems || {})) {
    const ratings = p?.ratings;
    if (!ratings?.length) continue;
    const last = ratings[ratings.length - 1].score;
    for (const name of new Set(p.pattern || [])) {
      const s = acc.get(name) || { sum: 0, count: 0 };
      s.sum += last;
      s.count += 1;
      acc.set(name, s);
    }
  }
  return [...acc.entries()]
    .map(([name, { sum, count }]) => {
      const avg = sum / count;
      return { name, count, avg, pct: Math.round((avg / 5) * 100) };
    })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function heatLevel(count) {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 6) return 3;
  return 4;
}

/**
 * GitHub-style activity grid: `weeks` columns (Sunday-first), the last one
 * containing today. Days after today are marked `future`.
 * @returns {{columns: Array<Array<{date:string, count:number, level:number, future:boolean}>>, total:number, activeDays:number}}
 */
export function buildHeatmap(problems, today = todayDateString(), weeks = 17) {
  const counts = ratingCountsByDate(problems);
  const start = addDays(today, -((weeks - 1) * 7 + weekdayIndex(today)));
  const columns = [];
  let total = 0;
  let activeDays = 0;
  for (let w = 0; w < weeks; w++) {
    const column = [];
    for (let d = 0; d < 7; d++) {
      const date = addDays(start, w * 7 + d);
      const future = date > today;
      const count = future ? 0 : counts.get(date) || 0;
      total += count;
      if (count > 0) activeDays++;
      column.push({ date, count, level: heatLevel(count), future });
    }
    columns.push(column);
  }
  return { columns, total, activeDays };
}
