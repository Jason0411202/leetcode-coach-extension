/**
 * Small, dependency-free helpers shared by every context
 * (service worker, content script, extension pages, node tests).
 */

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Parse `value` as an integer clamped to [min, max]; `fallback` when not a number. */
export function clampInt(value, min, max, fallback) {
  const n = typeof value === 'number' ? Math.trunc(value) : Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,119}$/;

/** LeetCode problem slugs: lowercase letters, digits and hyphens (e.g. "two-sum"). */
export function isValidSlug(slug) {
  return typeof slug === 'string' && SLUG_RE.test(slug);
}

/** "two-sum" → "Two Sum" — a readable fallback when no title is known. */
export function slugToTitle(slug) {
  return String(slug ?? '')
    .split('-')
    .filter(Boolean)
    .map(word => word[0].toUpperCase() + word.slice(1))
    .join(' ');
}

export function leetcodeProblemUrl(slug) {
  return `https://leetcode.com/problems/${slug}/`;
}

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => HTML_ESCAPES[ch]);
}

export const DIFFICULTIES = Object.freeze(['easy', 'medium', 'hard']);

export const DIFFICULTY_LABELS = Object.freeze({ easy: 'Easy', medium: 'Medium', hard: 'Hard' });

export function difficultyLabel(difficulty) {
  return DIFFICULTY_LABELS[difficulty] ?? '—';
}

export function debounce(fn, wait) {
  let timer = null;
  return function debounced(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), wait);
  };
}
