/**
 * Review session: one card at a time from a queue.
 *
 *   ?mode=today      today's due problems (default)
 *   ?mode=mistakes   every problem in the mistake book
 *   ?mode=ahead      the next problems coming up (review ahead of schedule)
 *   ?slugs=a,b,c     a hand-picked list (from the problem list); with a mode,
 *                    the rest of an unfinished session (「繼續複習」)
 *
 * Ratings are saved as soon as they are submitted, so leaving early never
 * loses work; "結束" just shows the summary.
 */
import { $, escapeHtml, initPage, onStorageChange, problemTitle, toast } from './common.js';
import { ReviewCard } from '../components/review-card.js';
import { createDirectApi } from '../lib/api-direct.js';
import { getAllProblems, getSettings } from '../lib/storage.js';
import {
  getAheadQueue,
  getDueSlugs,
  getMistakeQueue,
  getTodayQueue,
  lastRating,
  MAX_DAILY_CAP,
  nextUpcoming,
  normalizeCap
} from '../lib/scheduler.js';
import { countMistakes } from '../lib/stats.js';
import { formatMonthDay, relativeDay, todayDateString } from '../lib/dates.js';
import { scoreLabel } from '../lib/auto-score.js';
import { isValidSlug } from '../lib/util.js';

const MAX_SLUGS = MAX_DAILY_CAP;
const MODES = {
  today: '今日複習',
  mistakes: '錯題練習',
  ahead: '提前複習',
  custom: '自選複習'
};

const api = createDirectApi();
const session = {
  mode: 'today',
  startedAt: new Date().toISOString(),
  queue: [],
  index: 0,
  results: new Map(), // slug → {score, auto, record}
  skipped: new Set(),
  finished: false
};
let settings = null;
let problems = {};
let card = null;
let cardShownAt = '';

function parseQuery() {
  const params = new URLSearchParams(location.search);
  const named = Object.hasOwn(MODES, params.get('mode')) ? params.get('mode') : null;
  if (params.has('slugs')) {
    const slugs = [...new Set(params.get('slugs').split(',').map(s => s.trim()).filter(isValidSlug))];
    return { mode: named ?? 'custom', slugs: slugs.slice(0, MAX_SLUGS), fixed: true };
  }
  return { mode: named && named !== 'custom' ? named : 'today', slugs: [], fixed: false };
}

function buildQueue(mode, slugs, fixed) {
  if (fixed) return slugs;
  if (mode === 'mistakes') return getMistakeQueue(problems);
  if (mode === 'ahead') return getAheadQueue(problems, 10);
  return getTodayQueue(problems, settings.daily_review_cap);
}

async function main() {
  settings = await initPage();
  problems = await getAllProblems();
  const { mode, slugs, fixed } = parseQuery();
  session.mode = mode;
  session.queue = buildQueue(mode, slugs, fixed);

  if (!session.queue.length) {
    renderEmpty();
    return;
  }
  $('#session-bar').hidden = false;
  $('#card-stage').hidden = false;
  $('#session-mode').textContent = MODES[mode];
  $('#session-progress').setAttribute('aria-valuemax', String(session.queue.length));
  $('#session-end').addEventListener('click', finish);

  // Shortcuts also work when nothing in particular has focus.
  document.addEventListener('keydown', e => {
    if (!card || e.defaultPrevented) return;
    if (e.target !== document.body && e.target !== document.documentElement) return;
    if (card.handleKey(e)) e.preventDefault();
  });
  // Follow the page theme (settings can change it while the page is open).
  new MutationObserver(() => card?.setTheme(pageTheme()))
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  // A problem rated in another tab (e.g. on LeetCode) counts here too.
  onStorageChange(['problems'], async () => {
    problems = await getAllProblems();
    if (!checkRatedElsewhere()) card?.updateRecord(problems[session.queue[session.index]] ?? null);
  }, 300);
  onStorageChange(['settings'], async () => {
    settings = await getSettings();
    card?.updateSettings(settings);
  });

  showCard();
}

function pageTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function showCard() {
  const slug = session.queue[session.index];
  card?.destroy();
  cardShownAt = new Date().toISOString();
  card = new ReviewCard($('#card-host'), {
    slug,
    context: 'review-mode',
    api,
    settings,
    theme: pageTheme(),
    version: chrome.runtime.getManifest().version,
    callbacks: {
      onSubmitted: ({ record, rating }) => {
        session.results.set(slug, { score: rating.score, auto: rating.auto, record });
        session.skipped.delete(slug);
        updateBar();
      },
      onUndo: () => {
        session.results.delete(slug);
        updateBar();
      },
      onNext: advance,
      onSkip: () => {
        session.skipped.add(slug);
        advance();
      }
    }
  });
  card.focus();
  updateBar();
  const next = session.queue[session.index + 1];
  if (next) Promise.resolve(api.getProblemContent(next)).catch(() => {}); // warm the cache
}

/** The rating a problem got in another tab since this session started, if any. */
function ratedElsewhere(slug) {
  if (session.results.has(slug)) return null;
  const last = lastRating(problems[slug]);
  return last?.at && last.at > session.startedAt ? last : null;
}

function advance() {
  if (session.finished) return;
  session.index++;
  // Problems rated in another tab (e.g. on LeetCode) during this session are
  // done already: count them instead of asking for a second rating.
  const passed = [];
  while (session.index < session.queue.length) {
    const slug = session.queue[session.index];
    const last = ratedElsewhere(slug);
    if (!last) break;
    session.results.set(slug, { score: last.score, auto: last.auto, record: problems[slug] });
    passed.push(problemTitle(problems[slug], slug));
    session.index++;
  }
  if (passed.length) {
    toast(passed.length === 1
      ? `「${passed[0]}」已在其他分頁評分，略過`
      : `${passed.length} 題已在其他分頁評分，略過`);
  }
  if (session.index >= session.queue.length) finish();
  else showCard();
}

function updateBar() {
  const total = session.queue.length;
  const pos = Math.min(session.index + 1, total);
  const done = session.results.size;
  $('#session-pos').textContent = `${pos} / ${total}`;
  $('#session-stats').textContent = `已評分 ${done}${session.skipped.size ? ` · 跳過 ${session.skipped.size}` : ''}`;
  $('#session-fill').style.width = `${Math.round(((session.index + (card?.isDone ? 1 : 0)) / total) * 100)}%`;
  $('#session-progress').setAttribute('aria-valuenow', String(session.index));
  document.title = `${MODES[session.mode]} ${pos}/${total} — LeetCode Coach`;
}

/** Moves on when the problem on screen was just rated in another tab. */
function checkRatedElsewhere() {
  if (!card || card.isDone || card.isBusy || session.finished) return false;
  const slug = session.queue[session.index];
  const record = problems[slug];
  const last = lastRating(record);
  if (!last?.at || last.at <= cardShownAt || last.date !== todayDateString()) return false;
  session.results.set(slug, { score: last.score, auto: last.auto, record });
  toast(`「${problemTitle(record, slug)}」已在其他分頁評分（${scoreLabel(last.score)}），跳到下一題`);
  advance();
  return true;
}

// ----------------------------------------------------------------- summary

async function finish() {
  if (session.finished) return;
  if (card?.isBusy) {
    // let the rating that is being saved land in the summary first
    setTimeout(finish, 100);
    return;
  }
  const currentDone = Boolean(card?.isDone);
  if (!session.results.size && !session.skipped.size && session.index === 0 && !currentDone) {
    location.href = 'dashboard.html';
    return;
  }
  session.finished = true;
  card?.destroy();
  card = null;
  $('#card-stage').hidden = true;
  $('#session-bar').hidden = true;
  document.title = '複習完成 — LeetCode Coach';
  problems = await getAllProblems();

  const results = [...session.results.entries()];
  const rated = results.length;
  const avg = rated ? results.reduce((n, [, r]) => n + r.score, 0) / rated : 0;
  const rest = session.queue
    .slice(session.index + (currentDone ? 1 : 0))
    .filter(slug => !session.results.has(slug));
  const remaining = rest.length;
  const mistakes = countMistakes(problems);
  const today = todayDateString();

  const rows = results.map(([slug, r]) => {
    const rec = problems[slug] || r.record;
    const next = rec?.next_review;
    return `<li>
      <span class="r-title">${escapeHtml(problemTitle(rec, slug))}</span>
      <span class="score-chip s${r.score}">${r.score} ${escapeHtml(scoreLabel(r.score))}</span>
      <span class="r-next muted small">${rec?.is_mistake ? '<span class="badge danger">錯題</span> ' : ''}${next ? `下次 ${escapeHtml(formatMonthDay(next, { weekday: false }))} · ${escapeHtml(relativeDay(next, today))}` : ''}</span>
    </li>`;
  }).join('');

  const summary = $('#summary');
  summary.hidden = false;
  summary.innerHTML = `
    <div class="result-head">
      <div class="art" aria-hidden="true">${rated ? '🎉' : '👋'}</div>
      <h1>${rated ? (remaining > 0 ? '先休息一下也很好！' : '複習完成！') : '這次沒有評分任何題目'}</h1>
      <p class="muted">${[
        rated ? `評分 ${rated} 題` : '',
        rated ? `平均 ${avg.toFixed(1)} 分` : '',
        session.skipped.size ? `跳過 ${session.skipped.size} 題` : '',
        remaining > 0 ? `還有 ${remaining} 題沒看` : ''
      ].filter(Boolean).join(' · ')}</p>
    </div>
    ${rows ? `<ul class="result-list">${rows}</ul>` : ''}
    <div class="btn-row center">
      <a class="btn btn-primary" href="dashboard.html">回到總覽</a>
      ${remaining > 0 ? `<a class="btn" href="review-mode.html?mode=${session.mode}&amp;slugs=${escapeHtml(rest.join(','))}">繼續複習（${remaining}）</a>` : ''}
      ${mistakes && session.mode !== 'mistakes' ? `<a class="btn" href="review-mode.html?mode=mistakes">練錯題（${mistakes}）</a>` : ''}
    </div>`;
  summary.querySelector('.btn-primary')?.focus();
}

function renderEmpty() {
  const today = todayDateString();
  const el = $('#empty');
  const tracked = Object.keys(problems).length;
  let art = '🎉';
  let title = '';
  let body = '';
  let actions = '<a class="btn btn-primary" href="dashboard.html">回到總覽</a>';

  if (session.mode === 'mistakes') {
    art = '👏';
    title = '錯題本是空的';
    body = '連續兩次評 1–2 分的題目會進入錯題本，每天出現直到你答好為止。';
  } else if (session.mode === 'ahead') {
    art = '🗓️';
    title = '沒有可以提前複習的題目';
    body = '目前沒有排程中、尚未到期的題目。';
  } else if (session.mode === 'custom') {
    art = '🤔';
    title = '沒有可複習的題目';
    body = '網址裡沒有有效的題目代號。';
    actions = '<a class="btn btn-primary" href="all-problems.html">所有題目</a>';
  } else if (!tracked) {
    art = '🌱';
    title = '還沒有練習紀錄';
    body = '在 LeetCode 題目頁打開 Coach 面板，練完自評一次，到期的題目就會出現在這裡。';
    actions = `<a class="btn btn-primary" href="https://leetcode.com/problemset/" target="_blank" rel="noopener noreferrer">去 LeetCode 練題</a>
      <a class="btn" href="all-problems.html?view=new">瀏覽有教學的題目</a>`;
  } else if (getDueSlugs(problems, today).length) {
    // Today's cap is used up, but more problems are due.
    const due = getDueSlugs(problems, today);
    art = '🎯';
    title = '今天的複習額度完成了';
    body = `已達每日上限（${normalizeCap(settings.daily_review_cap)} 題）。還有 ${due.length} 題到期，明天會優先排入；想多練也可以現在繼續。`;
    actions = `<a class="btn btn-primary" href="dashboard.html">回到總覽</a>
      <a class="btn" href="review-mode.html?mode=today&amp;slugs=${due.slice(0, MAX_DAILY_CAP).join(',')}">現在再複習 ${due.length} 題</a>`;
  } else {
    const next = nextUpcoming(problems, today);
    const ahead = getAheadQueue(problems, 10, today).length;
    title = '今天沒有要複習的題目';
    body = next
      ? `下一次複習：${formatMonthDay(next.date)}（${relativeDay(next.date, today)}）· ${next.count} 題`
      : '目前沒有排程中的題目。';
    actions = `${ahead ? `<a class="btn btn-primary" href="review-mode.html?mode=ahead">提前複習 ${ahead} 題</a>` : ''}
      <a class="btn${ahead ? '' : ' btn-primary'}" href="dashboard.html">回到總覽</a>
      <a class="btn" href="all-problems.html?view=new">練新題目</a>`;
  }
  el.hidden = false;
  el.innerHTML = `
    <div class="result-head">
      <div class="art" aria-hidden="true">${art}</div>
      <h1>${escapeHtml(title)}</h1>
      <p class="muted">${escapeHtml(body)}</p>
    </div>
    <div class="btn-row center">${actions}</div>`;
}

main().catch(err => {
  console.error(err);
  toast(`載入失敗：${err?.message || err}`, { type: 'error' });
});
