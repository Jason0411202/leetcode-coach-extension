/**
 * Unified problem list: your records + the content repo's manifest.
 * Views: all | tracked | due | mistakes | new. State lives in the URL
 * (?view=&q=&difficulty=&pattern=&sort=) so links can deep-link a filter.
 */
import { $, $$, confirmDialog, difficultyBadge, escapeHtml, initPage, onStorageChange, problemTitle, toast } from './common.js';
import { ICONS } from '../components/icons.js';
import { deleteProblem, getAllProblems, getUiState, restoreProblem, scheduleToday, updateUiState } from '../lib/storage.js';
import { fetchManifest } from '../lib/content-fetcher.js';
import { isDue, lastRating, reviewedOn } from '../lib/scheduler.js';
import { daysBetween, formatMonthDay, relativeDay, todayDateString } from '../lib/dates.js';
import { scoreLabel } from '../lib/auto-score.js';
import { DIFFICULTIES, isValidSlug, leetcodeProblemUrl } from '../lib/util.js';

const VIEWS = ['all', 'tracked', 'due', 'mistakes', 'new'];
const SORTS = ['next', 'recent', 'score', 'count', 'id', 'added'];
const PAGE = 100;
const MAX_REVIEW = 100;
const DEFAULT_SORT = { all: 'id', tracked: 'next', due: 'next', mistakes: 'next', new: 'added' };

const state = {
  settings: null,
  problems: {},
  manifest: [], // [{slug, title_en, leetcode_id, difficulty, pattern, added_at}]
  manifestError: null,
  view: 'all',
  q: '',
  difficulty: '',
  pattern: '',
  sort: '',
  showPatterns: false,
  expanded: new Set(),
  limit: PAGE
};

async function main() {
  state.settings = await initPage();
  const ui = await getUiState();
  state.showPatterns = typeof ui.list_show_patterns === 'boolean' ? ui.list_show_patterns : !state.settings.hide_patterns;
  readUrl();
  state.problems = await getAllProblems();
  bindControls();
  render();
  loadManifest();
  onStorageChange(['problems'], async () => {
    state.problems = await getAllProblems();
    render();
  });
}

function readUrl() {
  const p = new URLSearchParams(location.search);
  const view = p.get('view');
  state.view = VIEWS.includes(view) ? view : 'all';
  state.q = p.get('q') || '';
  state.difficulty = DIFFICULTIES.includes(p.get('difficulty')) ? p.get('difficulty') : '';
  state.pattern = p.get('pattern') || '';
  state.sort = SORTS.includes(p.get('sort')) ? p.get('sort') : '';
}

function writeUrl() {
  const p = new URLSearchParams();
  if (state.view !== 'all') p.set('view', state.view);
  if (state.q) p.set('q', state.q);
  if (state.difficulty) p.set('difficulty', state.difficulty);
  if (state.pattern) p.set('pattern', state.pattern);
  if (state.sort) p.set('sort', state.sort);
  const qs = p.toString();
  history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
}

async function loadManifest({ force = false } = {}) {
  try {
    const data = await fetchManifest(state.settings.content_repo_url, { force });
    state.manifest = data.problems.filter(p => isValidSlug(p?.slug));
    state.manifestError = null;
  } catch (err) {
    state.manifestError = err;
  }
  render();
}

// ------------------------------------------------------------------- model

function buildRows() {
  const bySlug = new Map();
  for (const m of state.manifest) bySlug.set(m.slug, { slug: m.slug, entry: m, record: null });
  for (const [slug, record] of Object.entries(state.problems)) {
    if (!isValidSlug(slug)) continue;
    const row = bySlug.get(slug) || { slug, entry: null, record: null };
    row.record = record;
    bySlug.set(slug, row);
  }
  const today = todayDateString();
  return [...bySlug.values()].map(row => {
    const r = row.record || {};
    const e = row.entry || {};
    const last = lastRating(row.record);
    return {
      ...row,
      title_zh: r.title_zh || '',
      title_en: r.title_en || e.title_en || '',
      leetcode_id: Number.isInteger(r.leetcode_id) ? r.leetcode_id : Number.isInteger(e.leetcode_id) ? e.leetcode_id : null,
      difficulty: DIFFICULTIES.includes(r.difficulty) ? r.difficulty : DIFFICULTIES.includes(e.difficulty) ? e.difficulty : '',
      pattern: (r.pattern?.length ? r.pattern : Array.isArray(e.pattern) ? e.pattern : []).filter(x => typeof x === 'string'),
      added_at: typeof e.added_at === 'string' ? e.added_at : '',
      last,
      due: row.record ? isDue(row.record, today) : false,
      mistake: Boolean(row.record?.is_mistake),
      count: row.record?.ratings?.length || 0
    };
  });
}

function inView(row, view) {
  switch (view) {
    case 'tracked': return Boolean(row.record);
    case 'due': return row.due;
    case 'mistakes': return row.mistake;
    case 'new': return !row.record;
    default: return true;
  }
}

function matches(row) {
  if (state.difficulty && row.difficulty !== state.difficulty) return false;
  if (state.pattern && !row.pattern.includes(state.pattern)) return false;
  const q = state.q.trim().toLowerCase().replace(/^#/, '');
  if (!q) return true;
  return [row.slug, row.title_zh, row.title_en, row.leetcode_id == null ? '' : String(row.leetcode_id)]
    .some(text => text.toLowerCase().includes(q));
}

const FAR = '9999-12-31';
const SORTERS = {
  next: (a, b) => Number(b.due) - Number(a.due) || Number(b.mistake) - Number(a.mistake) ||
    (a.record?.next_review || FAR).localeCompare(b.record?.next_review || FAR),
  recent: (a, b) => (b.last?.at || b.last?.date || '').localeCompare(a.last?.at || a.last?.date || ''),
  score: (a, b) => (a.last?.score ?? 9) - (b.last?.score ?? 9),
  count: (a, b) => b.count - a.count,
  id: (a, b) => (a.leetcode_id ?? Infinity) - (b.leetcode_id ?? Infinity),
  added: (a, b) => (b.added_at || '').localeCompare(a.added_at || '')
};

function sortRows(rows) {
  const key = state.sort || DEFAULT_SORT[state.view];
  const by = SORTERS[key] || SORTERS.id;
  return rows.sort((a, b) => by(a, b) || (a.leetcode_id ?? Infinity) - (b.leetcode_id ?? Infinity) || a.slug.localeCompare(b.slug));
}

// ------------------------------------------------------------------ render

function render() {
  const rows = buildRows();
  for (const view of VIEWS) {
    const n = rows.filter(r => inView(r, view)).length;
    const el = $(`[data-count="${view}"]`);
    el.textContent = String(n);
    el.hidden = view === 'all' || (n === 0 && view !== 'tracked');
  }
  for (const btn of $$('#views button')) btn.setAttribute('aria-pressed', String(btn.dataset.view === state.view));
  fillPatternOptions(rows);
  $('#sort').value = state.sort || DEFAULT_SORT[state.view];

  const visible = sortRows(rows.filter(r => inView(r, state.view) && matches(r)));
  const shown = visible.slice(0, state.limit);
  $('#list').innerHTML = shown.map(rowHtml).join('');
  $('#result-count').textContent = visible.length ? `共 ${visible.length} 題` : '';

  const more = visible.length - shown.length;
  $('#more').hidden = more <= 0;
  $('#more-btn').textContent = `顯示更多（還有 ${more} 題）`;

  const review = $('#review-these');
  const n = Math.min(visible.length, MAX_REVIEW);
  review.hidden = n === 0;
  review.textContent = visible.length > MAX_REVIEW ? `▶ 複習前 ${MAX_REVIEW} 題` : `▶ 複習這 ${n} 題`;
  review.href = `review-mode.html?slugs=${visible.slice(0, MAX_REVIEW).map(r => r.slug).join(',')}`;

  renderNotice();
  renderEmpty(visible.length, rows.length);
}

function fillPatternOptions(rows) {
  const select = $('#pattern');
  const names = [...new Set(rows.flatMap(r => r.pattern))].sort();
  if (state.pattern && !names.includes(state.pattern)) names.unshift(state.pattern);
  const html = `<option value="">全部 pattern</option>${names.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('')}`;
  if (select.innerHTML !== html) select.innerHTML = html;
  select.value = state.pattern;
}

function statusHtml(row) {
  const today = todayDateString();
  if (!row.record) return '<span class="badge neutral">未練習</span>';
  const parts = [];
  if (row.mistake) parts.push('<span class="badge danger">錯題</span>');
  const next = row.record.next_review;
  if (reviewedOn(row.record, today)) {
    parts.push('<span class="badge success">今天已複習</span>');
  } else if (row.due) {
    const late = next && next < today ? daysBetween(next, today) : 0;
    parts.push(`<span class="badge danger">${late ? `逾期 ${late} 天` : '今天到期'}</span>`);
  }
  if (next && !row.due) {
    parts.push(`<span class="next muted">下次 ${escapeHtml(formatMonthDay(next, { weekday: false }))} · ${escapeHtml(relativeDay(next, today))}</span>`);
  }
  return parts.join('');
}

function rowHtml(row) {
  const title = problemTitle(row, row.slug);
  const sub = [
    row.leetcode_id != null ? `#${row.leetcode_id}` : '',
    row.title_zh && row.title_en ? row.title_en : '',
    !row.title_zh && !row.title_en ? row.slug : ''
  ].filter(Boolean).join(' · ');
  const open = state.expanded.has(row.slug);
  const patterns = state.showPatterns && row.pattern.length
    ? `<span class="pats">${row.pattern.map(p => `<span class="badge">${escapeHtml(p)}</span>`).join('')}</span>`
    : '';
  return `
    <li class="prow${open ? ' open' : ''}" data-slug="${row.slug}">
      <div class="prow-main">
        <button type="button" class="prow-toggle" data-act="toggle" aria-expanded="${open}" aria-controls="detail-${row.slug}">
          <span class="chev" aria-hidden="true">${ICONS.chevron}</span>
          <span class="prow-title">
            <span class="t">${escapeHtml(title)}</span>
            ${sub ? `<span class="s">${escapeHtml(sub)}</span>` : ''}
          </span>
        </button>
        <span class="prow-meta">
          ${difficultyBadge(row.difficulty)}
          ${patterns}
          ${statusHtml(row)}
        </span>
        <span class="prow-score">
          ${row.last ? `<span class="score-chip s${row.last.score}" title="最後評分">${row.last.score} ${escapeHtml(scoreLabel(row.last.score))}</span>` : ''}
          ${row.count ? `<span class="muted small" title="練習次數">×${row.count}</span>` : ''}
        </span>
        <a class="icon-btn" href="${leetcodeProblemUrl(row.slug)}" target="_blank" rel="noopener noreferrer" title="在 LeetCode 開啟" aria-label="在 LeetCode 開啟 ${escapeHtml(title)}">${ICONS.external}</a>
      </div>
      ${open ? detailHtml(row) : ''}
    </li>`;
}

const STAGE_LABELS = { none: '沒看內容', explanation: '看了理解題目', solution: '看了解答' };

function detailHtml(row) {
  const today = todayDateString();
  const rec = row.record;
  const history = rec?.ratings?.length
    ? `<ol class="history">${[...rec.ratings].reverse().map(r => `
        <li>
          <span class="h-date num">${escapeHtml(formatMonthDay(r.date))}</span>
          <span class="score-chip s${r.score}">${r.score} ${escapeHtml(scoreLabel(r.score))}</span>
          <span class="muted small">${r.stage_used === 'hints' ? `看了 ${r.hint_level || 1} 個提示` : STAGE_LABELS[r.stage_used] || ''}${r.auto ? ' · 自動推估' : ''}</span>
        </li>`).join('')}</ol>`
    : '<p class="muted small">還沒有練習紀錄。在 LeetCode 練完並自評後，就會開始排程複習。</p>';
  const canSchedule = rec && !row.due && !reviewedOn(rec, today);
  return `
    <div class="prow-detail" id="detail-${row.slug}">
      ${history}
      <div class="btn-row">
        <a class="btn btn-sm btn-primary" href="review-mode.html?slugs=${row.slug}">${ICONS.play} ${rec ? '現在複習' : '看教學並練習'}</a>
        ${canSchedule ? '<button type="button" class="btn btn-sm" data-act="schedule">排進今天的複習</button>' : ''}
        ${rec ? '<button type="button" class="btn btn-sm btn-danger" data-act="delete">刪除紀錄</button>' : ''}
        ${rec?.first_seen ? `<span class="muted small first-seen">第一次練習：${escapeHtml(formatMonthDay(rec.first_seen, { weekday: false }))}</span>` : ''}
      </div>
    </div>`;
}

function renderNotice() {
  const el = $('#manifest-notice');
  if (!state.manifestError) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  el.innerHTML = `無法載入題庫清單（${escapeHtml(state.manifestError.message || '未知錯誤')}），目前只顯示你練過的題目。 <button type="button" class="btn btn-sm" id="manifest-retry">重試</button>`;
  $('#manifest-retry').addEventListener('click', () => loadManifest({ force: true }));
}

function renderEmpty(visibleCount, total) {
  const el = $('#empty');
  if (visibleCount) {
    el.hidden = true;
    return;
  }
  const filtered = state.q || state.difficulty || state.pattern;
  let art = '📚';
  let title = '沒有符合條件的題目';
  let body = '';
  let actions = filtered ? '<button type="button" class="btn" id="clear-filters">清除篩選</button>' : '';
  if (!filtered) {
    if (state.view === 'mistakes') {
      art = '👏'; title = '錯題本是空的'; body = '連續兩次評 1–2 分的題目會出現在這裡。';
    } else if (state.view === 'due') {
      art = '🎉'; title = '今天沒有到期的題目'; body = '想多練一點？可以到「總覽」提前複習。';
    } else if (state.view === 'new') {
      art = '🏆'; title = total ? '題庫的題目你都練過了' : '題庫還沒載入'; body = '';
    } else {
      art = '🌱'; title = '還沒有題目'; body = '在 LeetCode 題目頁打開 Coach 面板練一題，就會出現在這裡。';
    }
  }
  el.hidden = false;
  el.innerHTML = `<div class="art" aria-hidden="true">${art}</div><h3>${escapeHtml(title)}</h3>${body ? `<p>${escapeHtml(body)}</p>` : ''}${actions ? `<div class="btn-row">${actions}</div>` : ''}`;
  $('#clear-filters')?.addEventListener('click', () => {
    state.q = '';
    state.difficulty = '';
    state.pattern = '';
    $('#search').value = '';
    $('#difficulty').value = '';
    changed();
  });
}

// ---------------------------------------------------------------- controls

function changed({ resetLimit = true } = {}) {
  if (resetLimit) state.limit = PAGE;
  writeUrl();
  render();
}

function bindControls() {
  $('#search').value = state.q;
  $('#difficulty').value = state.difficulty;
  $('#show-patterns').checked = state.showPatterns;

  let searchTimer = null;
  $('#search').addEventListener('input', e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.q = e.target.value;
      changed();
    }, 120);
  });
  $('#difficulty').addEventListener('change', e => {
    state.difficulty = e.target.value;
    changed();
  });
  $('#pattern').addEventListener('change', e => {
    state.pattern = e.target.value;
    changed();
  });
  $('#sort').addEventListener('change', e => {
    state.sort = e.target.value === DEFAULT_SORT[state.view] ? '' : e.target.value;
    changed();
  });
  $('#show-patterns').addEventListener('change', e => {
    state.showPatterns = e.target.checked;
    updateUiState({ list_show_patterns: state.showPatterns });
    render();
  });
  $('#views').addEventListener('click', e => {
    const btn = e.target.closest('button[data-view]');
    if (!btn || btn.dataset.view === state.view) return;
    state.view = btn.dataset.view;
    state.sort = '';
    changed();
  });
  $('#more-btn').addEventListener('click', () => {
    state.limit += PAGE;
    render();
  });
  $('#list').addEventListener('click', onListClick);
}

async function onListClick(e) {
  const target = e.target instanceof Element ? e.target.closest('[data-act]') : null;
  if (!target) return;
  const li = target.closest('.prow');
  const slug = li?.dataset.slug;
  if (!slug) return;
  const act = target.dataset.act;

  if (act === 'toggle') {
    if (state.expanded.has(slug)) state.expanded.delete(slug);
    else state.expanded.add(slug);
    render();
    $(`.prow[data-slug="${slug}"] .prow-toggle`)?.focus();
    return;
  }
  const record = state.problems[slug];
  const title = problemTitle(record, slug);
  if (act === 'schedule') {
    await scheduleToday(slug);
    toast(`已把「${title}」排進今天的複習`);
  } else if (act === 'delete') {
    const ok = await confirmDialog({
      title: `刪除「${title}」的練習紀錄？`,
      message: `會移除這題全部 ${record?.ratings?.length || 0} 次評分和複習排程。`,
      confirmText: '刪除',
      danger: true
    });
    if (!ok) return;
    // What was actually removed (it may have changed while the dialog was open).
    const removed = await deleteProblem(slug);
    if (!removed) return;
    toast(`已刪除「${title}」的紀錄`, {
      action: {
        label: '復原',
        onClick: async () => {
          try {
            await restoreProblem(slug, removed, { expectedAt: null });
            toast('已復原');
          } catch (err) {
            toast(err?.code === 'CONFLICT' ? '這題刪除後又評分過了，無法復原' : `復原失敗：${err?.message || err}`);
          }
        }
      }
    });
  }
}

main().catch(err => {
  console.error(err);
  toast(`載入失敗：${err?.message || err}`, { type: 'error' });
});
