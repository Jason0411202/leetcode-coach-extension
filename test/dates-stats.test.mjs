import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays,
  daysBetween,
  formatMonthDay,
  isValidDateString,
  msUntilNextLocalMidnight,
  relativeDay,
  toDateString,
  weekdayIndex,
  weekdayLabel
} from '../src/lib/dates.js';
import {
  buildHeatmap,
  computeStreak,
  countMistakes,
  countPracticed,
  countRatingsThisWeek,
  heatLevel,
  patternStats,
  ratingCountsByDate
} from '../src/lib/stats.js';

// ------------------------------------------------------------------- dates

test('regression: dates use the local calendar day, not UTC', () => {
  // 23:30 local time stays on the same local day whatever the timezone.
  assert.equal(toDateString(new Date(2026, 11, 3, 23, 30)), '2026-12-03');
  assert.equal(toDateString(new Date(2026, 0, 1, 0, 5)), '2026-01-01');
});

test('isValidDateString', () => {
  assert.equal(isValidDateString('2026-02-28'), true);
  assert.equal(isValidDateString('2026-02-30'), false);
  assert.equal(isValidDateString('2026-2-3'), false);
  assert.equal(isValidDateString(20260101), false);
});

test('daysBetween / weekday helpers', () => {
  assert.equal(daysBetween('2026-12-01', '2026-12-03'), 2);
  assert.equal(daysBetween('2026-12-03', '2026-12-01'), -2);
  assert.equal(daysBetween('2026-03-07', addDays('2026-03-07', 30)), 30); // across DST in many zones
  assert.equal(weekdayIndex('2026-12-03'), 4);
  assert.equal(weekdayLabel('2026-12-06'), '週日');
});

test('formatMonthDay', () => {
  assert.equal(formatMonthDay('2026-12-03'), '12/3（四）');
  assert.equal(formatMonthDay('2026-01-09', { weekday: false }), '1/9');
  assert.equal(formatMonthDay('nope'), '—');
});

test('relativeDay', () => {
  const today = '2026-12-03';
  assert.equal(relativeDay('2026-12-03', today), '今天');
  assert.equal(relativeDay('2026-12-04', today), '明天');
  assert.equal(relativeDay('2026-12-05', today), '後天');
  assert.equal(relativeDay('2026-12-10', today), '7 天後');
  assert.equal(relativeDay('2026-12-02', today), '昨天');
  assert.equal(relativeDay('2026-11-28', today), '5 天前');
  assert.equal(relativeDay('2026-11-28', today, { overdue: true }), '逾期 5 天');
});

test('msUntilNextLocalMidnight', () => {
  assert.equal(msUntilNextLocalMidnight(new Date(2026, 11, 3, 23, 59, 0), 5000), 65_000);
  assert.equal(msUntilNextLocalMidnight(new Date(2026, 11, 3, 0, 0, 0), 0), 24 * 3600_000);
});

// ------------------------------------------------------------------- stats

const r = (date, score = 4) => ({ date, score, stage_used: 'none', hint_level: 0, auto: false });

test('ratingCountsByDate / countRatingsThisWeek', () => {
  const problems = {
    a: { ratings: [r('2026-12-01'), r('2026-12-03')] },
    b: { ratings: [r('2026-12-03'), r('2026-11-20')] }
  };
  const counts = ratingCountsByDate(problems);
  assert.equal(counts.get('2026-12-03'), 2);
  assert.equal(counts.get('2026-11-20'), 1);
  assert.equal(countRatingsThisWeek(problems, '2026-12-03'), 3);
});

test('computeStreak: today without practice does not break it yet', () => {
  const p = days => ({ x: { ratings: days.map(d => r(d)) } });
  assert.equal(computeStreak(p(['2026-12-01', '2026-12-02', '2026-12-03']), '2026-12-03'), 3);
  assert.equal(computeStreak(p(['2026-12-01', '2026-12-02']), '2026-12-03'), 2);
  assert.equal(computeStreak(p(['2026-11-30', '2026-12-01']), '2026-12-03'), 0);
  assert.equal(computeStreak({}, '2026-12-03'), 0);
});

test('countPracticed / countMistakes', () => {
  const problems = {
    a: { ratings: [r('2026-12-01', 1), r('2026-12-02', 2)], is_mistake: true },
    b: { ratings: [r('2026-12-01')] },
    c: { ratings: [] }
  };
  assert.equal(countPracticed(problems), 2);
  assert.equal(countMistakes(problems), 1);
});

test('patternStats averages the latest score of each problem', () => {
  const stats = patternStats({
    a: { pattern: ['dp', 'array'], ratings: [r('2026-12-01', 1), r('2026-12-02', 5)] },
    b: { pattern: ['dp'], ratings: [r('2026-12-01', 2)] },
    c: { pattern: ['graph'], ratings: [] }
  });
  assert.deepEqual(stats, [
    { name: 'dp', count: 2, avg: 3.5, pct: 70 },
    { name: 'array', count: 1, avg: 5, pct: 100 }
  ]);
});

test('heatLevel thresholds', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 6, 7, 30].map(heatLevel), [0, 1, 2, 2, 3, 3, 4, 4]);
});

test('buildHeatmap: Sunday-first weeks ending with the current week', () => {
  const today = '2026-12-03'; // Thursday
  const { columns, total, activeDays } = buildHeatmap({ a: { ratings: [r(today), r(today), r('2026-11-29')] } }, today, 4);
  assert.equal(columns.length, 4);
  assert.ok(columns.every(col => col.length === 7));
  assert.equal(weekdayIndex(columns[0][0].date), 0);
  const last = columns[3];
  assert.equal(last[4].date, today);
  assert.equal(last[4].count, 2);
  assert.equal(last[4].future, false);
  assert.equal(last[5].future, true);
  assert.equal(last[0].date, '2026-11-29');
  assert.equal(total, 3);
  assert.equal(activeDays, 2);
});
