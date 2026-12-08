/**
 * Unit tests for scheduler.js (node:test, no dependencies).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASE_INTERVALS,
  MAX_INTERVAL_DAYS,
  addDays,
  countReviewedToday,
  countTodayQueue,
  countTrailingGoodStreak,
  dailyRatings,
  getAheadQueue,
  getDueSlugs,
  getMistakeQueue,
  getTodayQueue,
  intervalFor,
  isDue,
  isMistake,
  nextReviewDate,
  nextUpcoming,
  normalizeCap,
  previewIntervals,
  remainingCap,
  shuffle
} from '../src/lib/scheduler.js';

const TODAY = '2026-04-26';

test('addDays', () => {
  assert.equal(addDays('2026-04-26', 1), '2026-04-27');
  assert.equal(addDays('2026-04-26', 0), '2026-04-26');
  assert.equal(addDays('2026-04-30', 5), '2026-05-05');
  assert.equal(addDays('2026-12-30', 5), '2027-01-04');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('base intervals: 1→1, 2→2, 3→4, 4→8, 5→21 days', () => {
  const expected = { 1: '2026-04-27', 2: '2026-04-28', 3: '2026-04-30', 4: '2026-05-04', 5: '2026-05-17' };
  for (const [score, date] of Object.entries(expected)) {
    const r = { date: TODAY, score: Number(score), auto: false };
    assert.equal(nextReviewDate(r, [r]), date, `score ${score}`);
  }
});

test('regression: score 5 is scheduled 21 days out, not 8', () => {
  const r = { date: TODAY, score: 5, auto: false };
  assert.equal(intervalFor(r, [r]), 21);
});

test('a streak of good scores doubles the interval', () => {
  const history = [
    { date: '2026-04-01', score: 4, auto: false },
    { date: '2026-04-09', score: 4, auto: false },
    { date: '2026-04-25', score: 4, auto: false }
  ];
  assert.equal(nextReviewDate(history[2], history), addDays('2026-04-25', 32));
  const five = [{ score: 4 }, { score: 5 }];
  assert.equal(intervalFor(five[1], five), 42);
});

test('intervals are capped at MAX_INTERVAL_DAYS', () => {
  const history = Array.from({ length: 20 }, (_, i) => ({ date: addDays('2026-01-01', i * 30), score: 5, auto: false }));
  const last = history[history.length - 1];
  assert.equal(nextReviewDate(last, history), addDays(last.date, MAX_INTERVAL_DAYS));
});

test('auto-estimated ratings get 70% of the interval (min 1 day)', () => {
  const r = { date: TODAY, score: 3, auto: true };
  assert.equal(nextReviewDate(r, [r]), addDays(TODAY, Math.floor(BASE_INTERVALS[3] * 0.7)));
  const low = { date: TODAY, score: 1, auto: true };
  assert.equal(nextReviewDate(low, [low]), '2026-04-27');
});

test('invalid scores are treated as 1', () => {
  assert.equal(intervalFor({ score: 9 }, []), 1);
  assert.equal(intervalFor({}, []), 1);
});

test('previewIntervals shows what each score would schedule', () => {
  assert.deepEqual(previewIntervals([]), { 1: 1, 2: 2, 3: 4, 4: 8, 5: 21 });
  assert.deepEqual(previewIntervals([{ score: 4 }]), { 1: 1, 2: 2, 3: 4, 4: 16, 5: 42 });
  assert.deepEqual(previewIntervals([], { auto: true }), { 1: 1, 2: 1, 3: 2, 4: 5, 5: 14 });
});

test('rating the same problem again on the same day counts once', () => {
  const day1 = { date: '2026-04-01', score: 4 };
  const twiceToday = [day1, { date: TODAY, score: 4 }, { date: TODAY, score: 4 }];
  assert.equal(dailyRatings(twiceToday).length, 2);
  assert.equal(countTrailingGoodStreak(twiceToday), 2);
  assert.equal(intervalFor(twiceToday[2], twiceToday), 16); // not 32
  // the day's last rating wins
  const changedMind = [day1, { date: TODAY, score: 5 }, { date: TODAY, score: 2 }];
  assert.equal(countTrailingGoodStreak(changedMind), 0);
  // two quick low scores in one sitting are not a mistake yet…
  assert.equal(isMistake([{ date: TODAY, score: 1 }, { date: TODAY, score: 2 }]), false);
  // …but low scores on two different days are
  assert.equal(isMistake([{ date: '2026-04-25', score: 2 }, { date: TODAY, score: 1 }, { date: TODAY, score: 2 }]), true);
  // previews treat the would-be rating as today's, replacing today's earlier one
  assert.deepEqual(previewIntervals([day1, { date: TODAY, score: 4 }], { today: TODAY }), { 1: 1, 2: 2, 3: 4, 4: 16, 5: 42 });
});

test('countTrailingGoodStreak', () => {
  assert.equal(countTrailingGoodStreak([]), 0);
  assert.equal(countTrailingGoodStreak([{ score: 4 }]), 1);
  assert.equal(countTrailingGoodStreak([{ score: 4 }, { score: 5 }]), 2);
  assert.equal(countTrailingGoodStreak([{ score: 2 }, { score: 4 }, { score: 5 }]), 2);
  assert.equal(countTrailingGoodStreak([{ score: 5 }, { score: 3 }, { score: 4 }]), 1);
  assert.equal(countTrailingGoodStreak([{ score: 1 }, { score: 2 }]), 0);
});

test('isMistake: the last two scores are both ≤ 2', () => {
  assert.equal(isMistake([]), false);
  assert.equal(isMistake([{ score: 1 }]), false);
  assert.equal(isMistake([{ score: 1 }, { score: 1 }]), true);
  assert.equal(isMistake([{ score: 1 }, { score: 2 }]), true);
  assert.equal(isMistake([{ score: 5 }, { score: 1 }]), false);
  assert.equal(isMistake([{ score: 2 }, { score: 5 }]), false);
  assert.equal(isMistake([{ score: 5 }, { score: 1 }, { score: 2 }]), true);
});

test('isDue: scheduled today or earlier, or a mistake', () => {
  assert.equal(isDue({ next_review: TODAY, ratings: [] }, TODAY), true);
  assert.equal(isDue({ next_review: '2026-04-20', ratings: [] }, TODAY), true);
  assert.equal(isDue({ next_review: '2026-04-27', ratings: [] }, TODAY), false);
  assert.equal(isDue({ next_review: '2026-05-30', is_mistake: true, ratings: [] }, TODAY), true);
  assert.equal(isDue({ next_review: null, ratings: [] }, TODAY), false);
  assert.equal(isDue(null, TODAY), false);
});

test('regression: a problem reviewed today is no longer due (mistakes included)', () => {
  const mistake = { next_review: '2026-04-27', is_mistake: true, ratings: [{ date: TODAY, score: 1 }] };
  assert.equal(isDue(mistake, TODAY), false);
  assert.deepEqual(getTodayQueue({ a: mistake }, 20, TODAY), []);
  assert.equal(isDue(mistake, '2026-04-27'), true);
});

test('getTodayQueue: due problems and mistakes, without duplicates', () => {
  const problems = {
    a: { next_review: TODAY },
    b: { next_review: '2026-04-25' },
    c: { next_review: '2026-04-30' },
    d: { next_review: '2026-05-01', is_mistake: true },
    e: { next_review: TODAY, is_mistake: true }
  };
  const queue = getTodayQueue(problems, 20, TODAY);
  assert.deepEqual([...queue].sort(), ['a', 'b', 'd', 'e']);
  assert.deepEqual(getTodayQueue({}, 20, TODAY), []);
});

test('regression: the cap keeps the most urgent problems (mistakes, then most overdue)', () => {
  const problems = {};
  for (let i = 0; i < 30; i++) problems[`p${String(i).padStart(2, '0')}`] = { next_review: addDays(TODAY, -i) };
  problems.mistake = { next_review: addDays(TODAY, 5), is_mistake: true };
  const due = getDueSlugs(problems, TODAY);
  assert.equal(due[0], 'mistake');
  assert.deepEqual(due.slice(1, 4), ['p29', 'p28', 'p27']);
  for (let seed = 0; seed < 5; seed++) {
    let s = seed;
    const random = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    const queue = getTodayQueue(problems, 10, TODAY, random);
    assert.equal(queue.length, 10);
    assert.deepEqual([...queue].sort(), [...due.slice(0, 10)].sort());
  }
  assert.equal(countTodayQueue(problems, 10, TODAY), 10);
  assert.equal(countTodayQueue(problems, 100, TODAY), 31);
});

test('the cap is per day: reviews done today use it up, new problems do not', () => {
  const problems = {};
  for (let i = 0; i < 25; i++) problems[`due${i}`] = { next_review: addDays(TODAY, -1), ratings: [{ date: '2026-04-01', score: 3 }] };
  // 4 reviews already done today…
  for (let i = 0; i < 4; i++) {
    problems[`done${i}`] = { next_review: addDays(TODAY, 4), ratings: [{ date: '2026-04-01', score: 3 }, { date: TODAY, score: 3 }] };
  }
  // …and 3 brand-new problems practised for the first time today
  for (let i = 0; i < 3; i++) problems[`new${i}`] = { next_review: addDays(TODAY, 4), ratings: [{ date: TODAY, score: 3 }] };
  assert.equal(countReviewedToday(problems, TODAY), 4);
  assert.equal(remainingCap(problems, 10, TODAY), 6);
  assert.equal(countTodayQueue(problems, 10, TODAY), 6);
  assert.equal(getTodayQueue(problems, 10, TODAY).length, 6);
  // once the cap is used up the queue is empty until tomorrow
  assert.equal(countTodayQueue(problems, 4, TODAY), 0);
  assert.equal(countTodayQueue(problems, 4, addDays(TODAY, 1)), 4);
});

test('normalizeCap', () => {
  assert.equal(normalizeCap(5), 5);
  assert.equal(normalizeCap('12'), 12);
  assert.equal(normalizeCap(0), 20);
  assert.equal(normalizeCap(-3), 20);
  assert.equal(normalizeCap('abc'), 20);
  assert.equal(normalizeCap(10_000), 200);
});

test('getMistakeQueue: every mistake, reviewed today or not', () => {
  const problems = {
    a: { is_mistake: true, ratings: [{ date: TODAY, score: 1 }] },
    b: { is_mistake: true },
    c: { is_mistake: false, next_review: TODAY }
  };
  assert.deepEqual([...getMistakeQueue(problems)].sort(), ['a', 'b']);
});

test('getAheadQueue: upcoming, not-yet-due problems, soonest first', () => {
  const problems = {
    due: { next_review: TODAY },
    soon: { next_review: '2026-04-27' },
    later: { next_review: '2026-05-10' },
    later2: { next_review: '2026-05-01' },
    doneToday: { next_review: '2026-04-28', ratings: [{ date: TODAY, score: 4 }] },
    mistake: { next_review: '2026-04-29', is_mistake: true }
  };
  assert.deepEqual(getAheadQueue(problems, 10, TODAY), ['soon', 'later2', 'later']);
  assert.deepEqual(getAheadQueue(problems, 2, TODAY), ['soon', 'later2']);
});

test('nextUpcoming: the next day with reviews, mistakes count as tomorrow', () => {
  assert.equal(nextUpcoming({}, TODAY), null);
  assert.deepEqual(nextUpcoming({
    a: { next_review: '2026-04-29' },
    b: { next_review: '2026-04-29' },
    c: { next_review: '2026-05-03' },
    due: { next_review: TODAY }
  }, TODAY), { date: '2026-04-29', count: 2 });
  assert.deepEqual(nextUpcoming({
    a: { next_review: '2026-04-29' },
    m: { next_review: '2026-05-20', is_mistake: true, ratings: [{ date: TODAY, score: 1 }] }
  }, TODAY), { date: '2026-04-27', count: 1 });
});

test('shuffle returns a permutation and leaves the input alone', () => {
  const input = [1, 2, 3, 4, 5];
  const out = shuffle(input);
  assert.deepEqual([...out].sort(), [1, 2, 3, 4, 5]);
  assert.deepEqual(input, [1, 2, 3, 4, 5]);
});
