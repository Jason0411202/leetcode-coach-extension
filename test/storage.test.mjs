import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installChromeMock } from './helpers/chrome-mock.mjs';

const mock = installChromeMock();
const storage = await import('../src/lib/storage.js');
const { todayDateString } = await import('../src/lib/dates.js');

beforeEach(() => mock.reset());

const rating = (date, score, extra = {}) => ({ date, score, stage_used: 'none', hint_level: 0, auto: false, ...extra });

test('settings: defaults, normalisation and partial updates', async () => {
  const s = await storage.getSettings();
  assert.deepEqual(s, storage.DEFAULT_SETTINGS);

  const next = await storage.updateSettings({ daily_review_cap: 999, theme: 'neon', hide_patterns: false });
  assert.equal(next.daily_review_cap, 200);
  assert.equal(next.theme, 'auto');
  assert.equal(next.hide_patterns, false);
  assert.equal((await storage.getSettings()).hide_patterns, false);

  const odd = storage.normalizeSettings({ content_repo_url: 'javascript:alert(1)', github_repo_for_issues: 'not a repo' });
  assert.equal(odd.content_repo_url, storage.DEFAULT_CONTENT_REPO_URL);
  assert.equal(odd.github_repo_for_issues, storage.DEFAULT_ISSUE_REPO);
});

test('submitRating creates the record, schedules it and caches metadata', async () => {
  const today = todayDateString();
  const { record, previous } = await storage.submitRating('two-sum', rating(today, 4), {
    pattern: ['hash-map'], title_zh: '兩數之和', title_en: 'Two Sum', difficulty: 'easy', leetcode_id: 1
  });
  assert.equal(previous, null);
  assert.equal(record.ratings.length, 1);
  assert.ok(record.ratings[0].at, 'a timestamp is added');
  assert.equal(record.next_review > today, true);
  assert.equal(record.title_zh, '兩數之和');
  assert.equal(record.difficulty, 'easy');
  assert.deepEqual(record.pattern, ['hash-map']);
  assert.deepEqual(await storage.getProblem('two-sum'), record);
});

test('submitRating marks mistakes and rejects bad input', async () => {
  const today = todayDateString();
  await storage.submitRating('a', rating('2026-01-01', 1));
  const { record } = await storage.submitRating('a', rating(today, 2));
  assert.equal(record.is_mistake, true);
  await assert.rejects(storage.submitRating('Bad Slug', rating(today, 3)));
  await assert.rejects(storage.submitRating('a', rating(today, 7)));
  await assert.rejects(storage.submitRating('a', { date: 'yesterday', score: 3 }));
});

test('restoreProblem undoes a rating (and removes a new record)', async () => {
  const today = todayDateString();
  const first = await storage.submitRating('a', rating(today, 3));
  const second = await storage.submitRating('a', rating(today, 5));
  assert.equal(second.record.ratings.length, 2);
  await storage.restoreProblem('a', second.previous);
  assert.deepEqual(await storage.getProblem('a'), first.record);
  await storage.restoreProblem('a', first.previous);
  assert.equal(await storage.getProblem('a'), null);
});

test('undo with expectedAt never discards a rating saved in between', async () => {
  const today = todayDateString();
  const mine = await storage.submitRating('a', rating(today, 4, { at: '2026-04-26T01:00:00.000Z' }));
  // another tab rates the same problem before this card's undo is pressed
  const theirs = await storage.submitRating('a', rating(today, 5, { at: '2026-04-26T02:00:00.000Z' }));
  await assert.rejects(
    storage.restoreProblem('a', mine.previous, { expectedAt: '2026-04-26T01:00:00.000Z' }),
    err => err.code === 'CONFLICT'
  );
  assert.deepEqual(await storage.getProblem('a'), theirs.record, 'the newer rating is kept');
  // the newest rating can still be undone
  await storage.restoreProblem('a', theirs.previous, { expectedAt: '2026-04-26T02:00:00.000Z' });
  assert.deepEqual(await storage.getProblem('a'), mine.record);
});

test('scheduleToday / deleteProblem / clearAllProblems and their undo', async () => {
  await storage.submitRating('a', rating('2026-01-01', 5));
  const updated = await storage.scheduleToday('a');
  assert.equal(updated.next_review, todayDateString());
  assert.equal(await storage.scheduleToday('missing'), null);

  const removed = await storage.deleteProblem('a');
  assert.equal(removed.ratings.length, 1, 'deleteProblem returns what it removed');
  assert.deepEqual(await storage.getAllProblems(), {});
  assert.equal(await storage.deleteProblem('a'), null);
  // undo of a delete is refused once the problem was rated again
  await storage.submitRating('a', rating(todayDateString(), 3));
  await assert.rejects(storage.restoreProblem('a', removed, { expectedAt: null }), err => err.code === 'CONFLICT');
  await storage.deleteProblem('a');
  await storage.restoreProblem('a', removed, { expectedAt: null });
  assert.equal((await storage.getProblem('a')).ratings.length, 1);

  await storage.submitRating('b', rating('2026-01-01', 5));
  const cleared = await storage.clearAllProblems();
  assert.deepEqual(Object.keys(cleared).sort(), ['a', 'b']);
  assert.deepEqual(await storage.getAllProblems(), {});
  // something rated after clearing survives the undo, merged with the old record
  await storage.submitRating('b', rating(todayDateString(), 4));
  const restored = await storage.restoreAllProblems(cleared);
  assert.deepEqual(Object.keys(restored).sort(), ['a', 'b']);
  assert.equal(restored.b.ratings.length, 2);
});

test('migrate v1 → v2: normalises records and drops legacy keys', async () => {
  mock.reset({
    settings: { content_repo_url: 'https://example.com/repo', daily_review_cap: 15 },
    problems: {
      'two-sum': {
        first_seen: '2026-04-01',
        ratings: [{ date: '2026-04-01', score: 2 }, { date: 'garbage', score: 9 }, { date: '2026-04-03', score: 1 }],
        next_review: '2026-04-04',
        is_mistake: false,
        pattern: ['hash-map', '', 'hash-map']
      },
      'BAD SLUG': { ratings: [] }
    },
    behavior_log_pending: { x: 1 },
    stats_cache: {},
    'cache_two-sum': { data: {} }
  });
  const result = await storage.migrate();
  assert.deepEqual(result, { migrated: true, from: 1 });
  const data = mock.dump();
  assert.deepEqual(Object.keys(data).sort(), ['problems', 'settings']);
  assert.equal(data.settings.schema_version, 2);
  assert.equal(data.settings.daily_review_cap, 15);
  assert.equal(data.settings.content_repo_url, 'https://example.com/repo');
  const rec = data.problems['two-sum'];
  assert.equal(rec.ratings.length, 2);
  assert.equal(rec.is_mistake, true, 'recomputed from the ratings');
  assert.deepEqual(rec.pattern, ['hash-map']);
  assert.equal(data.problems['BAD SLUG'], undefined);

  assert.deepEqual(await storage.migrate(), { migrated: false, from: 2 }, 'idempotent');
});

test('exportAll / parseBackup round trip', async () => {
  await storage.submitRating('a', rating('2026-01-01', 3));
  await storage.updateSettings({ daily_review_cap: 7 });
  const backup = JSON.parse(JSON.stringify(await storage.exportAll()));
  assert.equal(backup.app, storage.BACKUP_APP_ID);
  assert.equal(backup.schema_version, 2);
  const parsed = storage.parseBackup(backup);
  assert.equal(parsed.summary.problemCount, 1);
  assert.equal(parsed.summary.ratingCount, 1);
  assert.equal(parsed.settings.daily_review_cap, 7);
});

test('parseBackup accepts v1 files and rejects unusable ones', () => {
  const v1 = { schema_version: 1, problems: { a: { ratings: [rating('2026-01-01', 4)] }, 'Bad!': {} } };
  const parsed = storage.parseBackup(v1);
  assert.equal(parsed.summary.problemCount, 1);
  assert.equal(parsed.summary.skipped, 1);
  assert.equal(parsed.settings, null);
  assert.throws(() => storage.parseBackup([]), /備份格式/);
  assert.throws(() => storage.parseBackup({ schema_version: 99, problems: {} }), /不支援/);
  assert.throws(() => storage.parseBackup({ schema_version: 2, problems: [] }), /格式錯誤/);
});

test('mergeRecords: union of ratings without duplicates, schedule recomputed', () => {
  const a = storage.normalizeRecord({ ratings: [rating('2026-01-01', 2, { at: '2026-01-01T10:00:00.000Z' })], title_zh: '本機' });
  const b = storage.normalizeRecord({
    ratings: [rating('2026-01-01', 2, { at: '2026-01-01T10:00:00.000Z' }), rating('2026-01-05', 5, { at: '2026-01-05T10:00:00.000Z' })],
    title_zh: '備份'
  });
  const merged = storage.mergeRecords(a, b);
  assert.equal(merged.ratings.length, 2);
  assert.equal(merged.next_review, '2026-01-26');
  assert.equal(merged.title_zh, '本機', 'current metadata wins');
});

test('importBackup: merge keeps current data, replace overwrites', async () => {
  await storage.submitRating('a', rating('2026-01-01', 3));
  const parsed = storage.parseBackup({
    schema_version: 2,
    settings: { daily_review_cap: 3 },
    problems: { b: { ratings: [rating('2026-01-02', 4)] } }
  });
  const merged = await storage.importBackup(parsed, { mode: 'merge' });
  assert.equal(merged.problemCount, 2);
  assert.equal((await storage.getSettings()).daily_review_cap, 20, 'merge keeps settings');

  const replaced = await storage.importBackup(parsed, { mode: 'replace' });
  assert.equal(replaced.problemCount, 1);
  assert.deepEqual(Object.keys(await storage.getAllProblems()), ['b']);
  assert.equal((await storage.getSettings()).daily_review_cap, 3, 'replace restores settings');
});

test('ui state is a shallow merge', async () => {
  await storage.updateUiState({ panel: { left: 1, top: 2, width: 400, height: 500 } });
  await storage.updateUiState({ launcher_bottom: 40 });
  assert.deepEqual(await storage.getUiState(), { panel: { left: 1, top: 2, width: 400, height: 500 }, launcher_bottom: 40 });
});
