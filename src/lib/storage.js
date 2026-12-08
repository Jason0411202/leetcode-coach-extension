/**
 * Persistent user state in chrome.storage.local.
 *
 * Keys:
 *   settings   user preferences (see DEFAULT_SETTINGS)
 *   problems   { [slug]: ProblemRecord } — every rated problem
 *   ui_state   device-local UI state (panel position/size); never exported
 *   cc:*       content cache, owned by content-fetcher.js
 *
 * ProblemRecord:
 *   first_seen   'YYYY-MM-DD'
 *   ratings      [{ date, score 1–5, stage_used, hint_level, auto, at? }]
 *   next_review  'YYYY-MM-DD' | null
 *   is_mistake   boolean (derived from ratings)
 *   pattern      string[]
 *   title_en?, title_zh?, difficulty?, leetcode_id?   (cached display metadata)
 *
 * Writes that read-modify-write `problems` or `settings` run under withLock().
 * Content scripts may read directly but must write through the service worker.
 */
import { getKey, getKeys, setKey, setKeys, removeKeys, storageArea, withLock } from './chrome-storage.js';
import { isMistake, isValidScore, lastRating, nextReviewDate, normalizeCap, DEFAULT_DAILY_CAP } from './scheduler.js';
import { isValidDateString, todayDateString } from './dates.js';
import { clampInt, isPlainObject, isValidSlug, DIFFICULTIES } from './util.js';

export { isValidSlug };

export const SCHEMA_VERSION = 2;
export const DEFAULT_CONTENT_REPO_URL =
  'https://raw.githubusercontent.com/Jason0411202/leetcode-coach-content/main';
export const DEFAULT_ISSUE_REPO = 'Jason0411202/leetcode-coach-content';
export const THEMES = Object.freeze(['auto', 'light', 'dark']);

export const DEFAULT_SETTINGS = Object.freeze({
  schema_version: SCHEMA_VERSION,
  content_repo_url: DEFAULT_CONTENT_REPO_URL,
  github_repo_for_issues: DEFAULT_ISSUE_REPO,
  daily_review_cap: DEFAULT_DAILY_CAP,
  auto_score_enabled: true,
  theme: 'auto',
  show_launcher: true,
  hide_patterns: true,
  confirm_reveal: true
});

const KEYS = Object.freeze({ settings: 'settings', problems: 'problems', ui: 'ui_state' });
const STAGES = new Set(['none', 'explanation', 'hints', 'solution']);
const ISSUE_REPO_RE = /^[\w.-]+\/[\w.-]+$/;

// ---------------------------------------------------------------------------
// Settings

export function normalizeSettings(raw) {
  const src = isPlainObject(raw) ? raw : {};
  const bool = (key) => (typeof src[key] === 'boolean' ? src[key] : DEFAULT_SETTINGS[key]);
  const url = typeof src.content_repo_url === 'string' ? src.content_repo_url.trim().replace(/\/+$/, '') : '';
  const repo = typeof src.github_repo_for_issues === 'string' ? src.github_repo_for_issues.trim() : '';
  return {
    schema_version: SCHEMA_VERSION,
    content_repo_url: /^https?:\/\/\S+$/i.test(url) ? url : DEFAULT_CONTENT_REPO_URL,
    github_repo_for_issues: ISSUE_REPO_RE.test(repo) ? repo : DEFAULT_ISSUE_REPO,
    daily_review_cap: normalizeCap(src.daily_review_cap),
    auto_score_enabled: bool('auto_score_enabled'),
    theme: THEMES.includes(src.theme) ? src.theme : 'auto',
    show_launcher: bool('show_launcher'),
    hide_patterns: bool('hide_patterns'),
    confirm_reveal: bool('confirm_reveal')
  };
}

export async function getSettings() {
  return normalizeSettings(await getKey(KEYS.settings));
}

/** Merge `patch` into the stored settings; returns the new settings. */
export async function updateSettings(patch) {
  return withLock(async () => {
    const current = await getKey(KEYS.settings);
    const next = normalizeSettings({ ...(isPlainObject(current) ? current : {}), ...patch });
    await setKey(KEYS.settings, next);
    return next;
  });
}

/** @deprecated kept for compatibility — use updateSettings(). */
export const saveSettings = updateSettings;

// ---------------------------------------------------------------------------
// Problem records

function normalizeRating(raw) {
  if (!isPlainObject(raw) || !isValidDateString(raw.date)) return null;
  const score = Number(raw.score);
  if (!isValidScore(score)) return null;
  const rating = {
    date: raw.date,
    score,
    stage_used: STAGES.has(raw.stage_used) ? raw.stage_used : 'none',
    hint_level: clampInt(raw.hint_level, 0, 20, 0),
    auto: raw.auto === true
  };
  if (typeof raw.at === 'string' && !Number.isNaN(Date.parse(raw.at))) rating.at = raw.at;
  return rating;
}

function cleanPattern(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim()))].slice(0, 20);
}

function applyMeta(record, meta) {
  if (!isPlainObject(meta)) return;
  const pattern = cleanPattern(meta.pattern);
  if (pattern.length) record.pattern = pattern;
  for (const key of ['title_en', 'title_zh']) {
    if (typeof meta[key] === 'string' && meta[key].trim()) record[key] = meta[key].trim().slice(0, 200);
  }
  if (DIFFICULTIES.includes(meta.difficulty)) record.difficulty = meta.difficulty;
  if (Number.isInteger(meta.leetcode_id) && meta.leetcode_id > 0) record.leetcode_id = meta.leetcode_id;
}

/** Validate and normalise a stored/imported record; null when unusable. */
export function normalizeRecord(raw) {
  if (!isPlainObject(raw)) return null;
  const ratings = (Array.isArray(raw.ratings) ? raw.ratings : []).map(normalizeRating).filter(Boolean);
  const last = ratings[ratings.length - 1];
  const record = {
    first_seen: isValidDateString(raw.first_seen) ? raw.first_seen : last ? ratings[0].date : todayDateString(),
    ratings,
    next_review: isValidDateString(raw.next_review)
      ? raw.next_review
      : last ? nextReviewDate(last, ratings) : null,
    is_mistake: isMistake(ratings),
    pattern: cleanPattern(raw.pattern)
  };
  applyMeta(record, raw);
  return record;
}

export async function getAllProblems() {
  const raw = await getKey(KEYS.problems);
  return isPlainObject(raw) ? raw : {};
}

export async function getProblem(slug) {
  const all = await getAllProblems();
  return all[slug] ?? null;
}

/**
 * Record a rating; updates next_review and is_mistake.
 *
 * @param {string} slug
 * @param {{date:string, score:number, stage_used?:string, hint_level?:number, auto?:boolean, at?:string}} rating
 * @param {{pattern?:string[], title_en?:string, title_zh?:string, difficulty?:string, leetcode_id?:number}} [meta]
 *   display metadata from the content repo, cached on the record
 * @returns {Promise<{record: object, previous: object|null}>}  `previous` enables undo
 */
export async function submitRating(slug, rating, meta = {}) {
  if (!isValidSlug(slug)) throw new Error(`Invalid problem slug: ${slug}`);
  const clean = normalizeRating({ ...rating, at: rating?.at ?? new Date().toISOString() });
  if (!clean) throw new Error('Invalid rating');
  return withLock(async () => {
    const all = await getAllProblems();
    const previous = all[slug] ? structuredClone(all[slug]) : null;
    const record = normalizeRecord(all[slug]) ?? {
      first_seen: clean.date,
      ratings: [],
      next_review: null,
      is_mistake: false,
      pattern: []
    };
    applyMeta(record, meta);
    record.ratings.push(clean);
    record.next_review = nextReviewDate(clean, record.ratings);
    record.is_mistake = isMistake(record.ratings);
    all[slug] = record;
    await setKey(KEYS.problems, all);
    return { record, previous };
  });
}

/** The stamp undo compares: null = no record, '' = a record whose last rating has no `at`. */
function recordStamp(record) {
  if (!record) return null;
  return lastRating(record)?.at ?? '';
}

function conflictError() {
  const err = new Error('這題剛在其他地方重新評分過，已保留那次的紀錄');
  err.code = 'CONFLICT';
  return err;
}

/**
 * Put a record back as it was (undo). `previous === null` removes it.
 *
 * With `expectedAt`, the undo only happens if nothing changed in between: the
 * stored record's last rating must still be the one stamped `expectedAt`
 * (`null`: there must be no record). Otherwise it throws an error with code
 * 'CONFLICT' and leaves storage alone, so a rating saved in another tab is
 * never thrown away by an old undo button.
 */
export async function restoreProblem(slug, previous, { expectedAt } = {}) {
  if (!isValidSlug(slug)) throw new Error(`Invalid problem slug: ${slug}`);
  return withLock(async () => {
    const all = await getAllProblems();
    if (expectedAt !== undefined && recordStamp(all[slug]) !== expectedAt) throw conflictError();
    const record = previous == null ? null : normalizeRecord(previous);
    if (record) all[slug] = record;
    else delete all[slug];
    await setKey(KEYS.problems, all);
    return record;
  });
}

/** Remove a problem's record. Returns the removed record (for undo) or null. */
export async function deleteProblem(slug) {
  if (!isValidSlug(slug)) throw new Error(`Invalid problem slug: ${slug}`);
  return withLock(async () => {
    const all = await getAllProblems();
    const removed = all[slug] ?? null;
    if (removed) {
      delete all[slug];
      await setKey(KEYS.problems, all);
    }
    return removed;
  });
}

/** Make a problem due today (「排進今天複習」). */
export async function scheduleToday(slug) {
  return withLock(async () => {
    const all = await getAllProblems();
    if (!all[slug]) return null;
    all[slug] = { ...all[slug], next_review: todayDateString() };
    await setKey(KEYS.problems, all);
    return all[slug];
  });
}

/** Remove every record. Returns the removed records (for undo). */
export async function clearAllProblems() {
  return withLock(async () => {
    const removed = await getAllProblems();
    await setKey(KEYS.problems, {});
    return removed;
  });
}

/**
 * Undo clearAllProblems(): merge the removed records back into what is stored
 * now, so anything rated in the meantime is kept too.
 */
export async function restoreAllProblems(removed) {
  const clean = {};
  for (const [slug, raw] of Object.entries(isPlainObject(removed) ? removed : {})) {
    const record = isValidSlug(slug) ? normalizeRecord(raw) : null;
    if (record) clean[slug] = record;
  }
  return withLock(async () => {
    const merged = mergeProblems(await getAllProblems(), clean);
    await setKey(KEYS.problems, merged);
    return merged;
  });
}

// ---------------------------------------------------------------------------
// Device-local UI state (last-write-wins; not exported)

export async function getUiState() {
  const raw = await getKey(KEYS.ui);
  return isPlainObject(raw) ? raw : {};
}

export async function updateUiState(patch) {
  const next = { ...(await getUiState()), ...patch };
  await setKey(KEYS.ui, next);
  return next;
}

// ---------------------------------------------------------------------------
// Migration

const LEGACY_KEYS = ['behavior_log_pending', 'stats_cache'];

/**
 * Bring stored data up to SCHEMA_VERSION. Idempotent; safe on fresh installs.
 * v1 → v2: normalise records, add new settings, drop never-used keys.
 */
export async function migrate() {
  return withLock(async () => {
    const data = await getKeys([KEYS.settings, KEYS.problems]);
    const from = Number(data.settings?.schema_version) || 1;
    if (from >= SCHEMA_VERSION) return { migrated: false, from };

    const problems = {};
    for (const [slug, raw] of Object.entries(isPlainObject(data.problems) ? data.problems : {})) {
      const record = isValidSlug(slug) ? normalizeRecord(raw) : null;
      if (record) problems[slug] = record;
    }
    await setKeys({ [KEYS.settings]: normalizeSettings(data.settings), [KEYS.problems]: problems });

    const everything = await storageArea().get(null);
    await removeKeys(Object.keys(everything || {}).filter(k => LEGACY_KEYS.includes(k) || k.startsWith('cache_')));
    return { migrated: true, from };
  });
}

// ---------------------------------------------------------------------------
// Backup (export / import)

export const BACKUP_APP_ID = 'leetcode-coach';

export async function exportAll() {
  const [settings, problems] = await Promise.all([getSettings(), getAllProblems()]);
  return {
    app: BACKUP_APP_ID,
    schema_version: SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    extension_version: globalThis.chrome?.runtime?.getManifest?.().version ?? null,
    settings,
    problems
  };
}

/**
 * Validate a parsed backup file (schema 1 or 2) without touching storage.
 * Throws an Error with a user-facing (zh-TW) message when unusable.
 */
export function parseBackup(data) {
  if (!isPlainObject(data)) throw new Error('檔案內容不是 LeetCode Coach 的備份格式');
  const version = data.schema_version;
  if (version !== 1 && version !== 2) throw new Error(`不支援的備份版本：${version ?? '未知'}`);
  if (data.problems !== undefined && !isPlainObject(data.problems)) throw new Error('備份中的題目資料格式錯誤');

  const problems = {};
  let ratingCount = 0;
  let skipped = 0;
  for (const [slug, raw] of Object.entries(data.problems || {})) {
    const record = isValidSlug(slug) ? normalizeRecord(raw) : null;
    if (!record) {
      skipped++;
      continue;
    }
    problems[slug] = record;
    ratingCount += record.ratings.length;
  }
  return {
    problems,
    settings: isPlainObject(data.settings) ? normalizeSettings(data.settings) : null,
    summary: {
      version,
      problemCount: Object.keys(problems).length,
      ratingCount,
      skipped,
      exportedAt: typeof data.exported_at === 'string' ? data.exported_at : null
    }
  };
}

function ratingKey(r) {
  return [r.date, r.score, r.at ?? '', r.stage_used, r.hint_level, r.auto].join('|');
}

/** Merge two records of the same problem: union of ratings, schedule recomputed. */
export function mergeRecords(a, b) {
  const seen = new Set();
  const ratings = [];
  for (const r of [...a.ratings, ...b.ratings]) {
    const key = ratingKey(r);
    if (seen.has(key)) continue;
    seen.add(key);
    ratings.push(r);
  }
  ratings.sort((x, y) => x.date.localeCompare(y.date) || (x.at ?? '').localeCompare(y.at ?? ''));
  const last = ratings[ratings.length - 1];
  const merged = {
    first_seen: [a.first_seen, b.first_seen].sort()[0],
    ratings,
    next_review: last ? nextReviewDate(last, ratings) : a.next_review ?? b.next_review ?? null,
    is_mistake: isMistake(ratings),
    pattern: a.pattern.length ? a.pattern : b.pattern
  };
  applyMeta(merged, b);
  applyMeta(merged, a);
  return merged;
}

export function mergeProblems(current, incoming) {
  const out = { ...current };
  for (const [slug, record] of Object.entries(incoming)) {
    const existing = normalizeRecord(out[slug]);
    out[slug] = existing ? mergeRecords(existing, record) : record;
  }
  return out;
}

/**
 * Apply a parseBackup() result.
 *   mode 'merge'   — combine with current records; keep current settings
 *   mode 'replace' — overwrite records (and settings, when the file has them)
 */
export async function importBackup(parsed, { mode = 'merge' } = {}) {
  return withLock(async () => {
    if (mode === 'replace') {
      const items = { [KEYS.problems]: parsed.problems };
      if (parsed.settings) items[KEYS.settings] = parsed.settings;
      await setKeys(items);
      return { mode, problemCount: Object.keys(parsed.problems).length };
    }
    const merged = mergeProblems(await getAllProblems(), parsed.problems);
    await setKey(KEYS.problems, merged);
    return { mode, problemCount: Object.keys(merged).length };
  });
}
