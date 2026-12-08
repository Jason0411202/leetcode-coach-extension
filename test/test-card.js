/**
 * Playground for the review card with an in-memory mock API
 * (see test-card.html; served by `npm run dev`).
 */
import { ReviewCard } from '../src/components/review-card.js';
import { isMistake, nextReviewDate } from '../src/lib/scheduler.js';
import { addDays, todayDateString } from '../src/lib/dates.js';

const CONTENT_REPO = 'https://raw.githubusercontent.com/Jason0411202/leetcode-coach-content/main';
const $ = sel => document.querySelector(sel);
const records = new Map();
let card = null;

function log(...parts) {
  const line = `${new Date().toLocaleTimeString()}  ${parts.map(p => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}`;
  $('#log').textContent = `${line}\n${$('#log').textContent}`.slice(0, 20_000);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const api = {
  async getProblemContent(slug) {
    if ($('#slow').checked) await sleep(1500);
    const mode = $('#content').value;
    if (mode === 'missing') return { problem: null, missing: true };
    if (mode === 'error') throw Object.assign(new Error('無法連線到內容來源，請檢查網路連線'), { code: 'content-network' });
    const url = mode === 'remote' ? `${CONTENT_REPO}/problems/${slug}.json` : new URL('./fixtures/sample-problem.json', import.meta.url);
    const res = await fetch(url, { cache: 'no-cache' });
    if (res.status === 404) return { problem: null, missing: true };
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { problem: await res.json(), missing: false };
  },
  async getRecord(slug) {
    return structuredClone(records.get(slug) ?? null);
  },
  async submitRating(slug, rating, meta) {
    await sleep(150);
    const previous = structuredClone(records.get(slug) ?? null);
    const record = structuredClone(previous) ?? { first_seen: rating.date, ratings: [], next_review: null, is_mistake: false, pattern: [] };
    Object.assign(record, meta);
    record.ratings.push(rating);
    record.next_review = nextReviewDate(rating, record.ratings);
    record.is_mistake = isMistake(record.ratings);
    records.set(slug, record);
    log('submitRating', slug, rating, '→ next', record.next_review);
    return { record: structuredClone(record), previous };
  },
  async restoreRecord(slug, previous, { expectedAt } = {}) {
    const current = records.get(slug);
    const stamp = current ? current.ratings.at(-1)?.at ?? '' : null;
    if (expectedAt !== undefined && stamp !== expectedAt) {
      throw Object.assign(new Error('這題剛在其他地方重新評分過，已保留那次的紀錄'), { code: 'CONFLICT' });
    }
    if (previous) records.set(slug, structuredClone(previous));
    else records.delete(slug);
    log('restoreRecord', slug, previous ? `${previous.ratings.length} rating(s)` : 'deleted');
  },
  openUrl(url) {
    log('openUrl', url);
  },
  openExtensionPage(page, query) {
    log('openExtensionPage', page, query || '');
  }
};

function seedHistory(slug) {
  const today = todayDateString();
  records.set(slug, {
    first_seen: addDays(today, -12),
    ratings: [
      { date: addDays(today, -12), score: 2, stage_used: 'solution', hint_level: 3, auto: false },
      { date: addDays(today, -10), score: 4, stage_used: 'hints', hint_level: 1, auto: false }
    ],
    next_review: addDays(today, -2),
    is_mistake: false,
    pattern: ['hash-map', 'array'],
    title_en: 'Two Sum'
  });
}

function build() {
  card?.destroy();
  const slug = $('#slug').value.trim() || 'two-sum';
  const context = $('#context').value;
  if ($('#history').checked && !records.has(slug)) seedHistory(slug);
  $('#host').className = context;
  $('main').classList.toggle('dark', $('#theme').value === 'dark');
  card = new ReviewCard($('#host'), {
    slug,
    context,
    api,
    theme: $('#theme').value || null,
    version: 'dev',
    fallbackTitle: 'Two Sum',
    settings: {
      auto_score_enabled: $('#auto').checked,
      confirm_reveal: $('#confirm').checked,
      hide_patterns: $('#patterns').checked,
      github_repo_for_issues: 'Jason0411202/leetcode-coach-content'
    },
    callbacks: {
      onClose: () => log('onClose'),
      onSkip: () => log('onSkip'),
      onNext: () => log('onNext'),
      onUndo: () => log('onUndo'),
      onSubmitted: result => log('onSubmitted', result.rating),
      onHeaderDoubleClick: () => log('onHeaderDoubleClick')
    }
  });
  window.card = card;
  log('built', slug, context);
}

$('#rebuild').addEventListener('click', build);
for (const el of document.querySelectorAll('aside select, aside input[type="checkbox"]')) {
  el.addEventListener('change', build);
}
document.addEventListener('keydown', e => {
  if (e.target === document.body && card?.handleKey(e)) e.preventDefault();
});
build();
