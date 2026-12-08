/**
 * Dashboard (full page) and toolbar popup — same data, two layouts.
 * body[data-mode="popup"] shows the compact version.
 */
import { $, difficultyBadge, escapeHtml, initPage, isPopup, onStorageChange, problemTitle } from './common.js';
import { ICONS } from '../components/icons.js';
import { getAllProblems, getSettings, getUiState, updateUiState } from '../lib/storage.js';
import { fetchManifest, fetchProblem } from '../lib/content-fetcher.js';
import { countReviewedToday, getDueSlugs, MAX_DAILY_CAP, nextUpcoming, normalizeCap, remainingCap } from '../lib/scheduler.js';
import {
  buildHeatmap,
  computeStreak,
  countMistakes,
  countPracticed,
  countRatingsThisWeek,
  patternStats,
  ratingCountsByDate
} from '../lib/stats.js';
import { formatMonthDay, relativeDay, todayDateString } from '../lib/dates.js';
import { isValidSlug, leetcodeProblemUrl } from '../lib/util.js';

const state = {
  settings: null,
  problems: {},
  manifest: null, // {data} | {error}
  zhTitles: new Map(),
  pick: 0
};

async function main() {
  state.settings = await initPage();
  if (isPopup()) {
    // Links in the popup open a tab; the popup then closes itself.
    document.addEventListener('click', e => {
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
      if (!a || e.defaultPrevented || e.button !== 0) return;
      e.preventDefault();
      chrome.tabs.create({ url: a.href });
      window.close();
    });
  }
  await refresh();
  loadManifest();
  setupWelcome();

  onStorageChange(['problems', 'settings'], async () => {
    await refresh();
    renderDaily();
  });
  if (!isPopup()) {
    let frame = 0;
    window.addEventListener('resize', () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(renderHeatmap);
    });
  }
}

async function refresh() {
  [state.problems, state.settings] = await Promise.all([getAllProblems(), getSettings()]);
  renderToday();
  renderTiles();
  if (!isPopup()) {
    renderHeatmap();
    renderPatterns();
  }
  const mistakes = countMistakes(state.problems);
  const nav = $('#nav-mistakes');
  if (nav) nav.textContent = mistakes ? `⚠️ 錯題本（${mistakes}）` : '⚠️ 錯題本';
}

// ----------------------------------------------------------------- welcome

async function setupWelcome() {
  const section = $('#welcome');
  if (!section) return;
  const ui = await getUiState();
  const asked = new URLSearchParams(location.search).has('welcome');
  const isNew = Object.keys(state.problems).length === 0;
  section.hidden = !(asked || (isNew && !ui.welcome_dismissed));
  $('#welcome-dismiss').addEventListener('click', () => {
    section.hidden = true;
    updateUiState({ welcome_dismissed: true });
    if (asked) history.replaceState(null, '', location.pathname);
  });
}

// ------------------------------------------------------------------- today

function renderToday() {
  const el = $('#today');
  const { problems, settings } = state;
  const today = todayDateString();
  const due = getDueSlugs(problems, today);
  const cap = normalizeCap(settings.daily_review_cap);
  const queue = Math.min(due.length, remainingCap(problems, cap, today));
  const mistakes = countMistakes(problems);
  const dueMistakes = due.filter(slug => problems[slug].is_mistake).length;

  if (!Object.keys(problems).length) {
    el.innerHTML = `
      <span class="eyebrow">今日複習</span>
      <div class="today-state">
        <span class="art" aria-hidden="true">🌱</span>
        <div>
          <h2>還沒有練習紀錄</h2>
          <p class="muted">打開任一 LeetCode 題目頁，點右下角的 Coach 按鈕，練完自評一次就會開始排程。</p>
        </div>
      </div>`;
    return;
  }

  if (queue) {
    const notes = [];
    if (dueMistakes) notes.push(`含 ${dueMistakes} 題錯題`);
    if (due.length > queue) notes.push(`另有 ${due.length - queue} 題超過每日上限（${cap} 題），明天優先排入`);
    el.innerHTML = `
      <span class="eyebrow">今日複習</span>
      <div class="today-count"><strong class="num">${queue}</strong><span>題等你複習</span></div>
      ${notes.length ? `<p class="muted today-note">${escapeHtml(notes.join(' · '))}</p>` : ''}
      <div class="btn-row">
        <a class="btn btn-primary btn-lg" href="review-mode.html?mode=today">${ICONS.play} 開始複習</a>
        ${mistakes ? `<a class="btn" href="review-mode.html?mode=mistakes">只練錯題（${mistakes}）</a>` : ''}
      </div>`;
    return;
  }

  if (due.length) {
    // Today's cap is used up, but more problems are due.
    const reviewed = countReviewedToday(problems, today);
    const rest = `review-mode.html?mode=today&amp;slugs=${due.slice(0, MAX_DAILY_CAP).join(',')}`;
    el.innerHTML = `
      <span class="eyebrow">今日複習</span>
      <div class="today-state">
        <span class="art" aria-hidden="true">🎯</span>
        <div>
          <h2>今天的複習額度完成了！</h2>
          <p class="muted">今天複習了 ${reviewed} 題，達到每日上限（${cap} 題）。還有 ${due.length} 題到期，明天會優先排入。</p>
        </div>
      </div>
      <div class="btn-row">
        <a class="btn" href="${rest}">現在再複習 ${due.length} 題</a>
        ${mistakes ? `<a class="btn" href="review-mode.html?mode=mistakes">只練錯題（${mistakes}）</a>` : ''}
      </div>`;
    return;
  }

  const next = nextUpcoming(problems, today);
  el.innerHTML = `
    <span class="eyebrow">今日複習</span>
    <div class="today-state">
      <span class="art" aria-hidden="true">🎉</span>
      <div>
        <h2>今天的複習都完成了！</h2>
        <p class="muted">${next
          ? `下一次：${escapeHtml(formatMonthDay(next.date))}（${escapeHtml(relativeDay(next.date, today))}）· ${next.count} 題`
          : '目前沒有排程中的題目'}</p>
      </div>
    </div>
    ${next || mistakes ? `<div class="btn-row">
      ${next ? '<a class="btn" href="review-mode.html?mode=ahead">提前複習</a>' : ''}
      ${mistakes ? `<a class="btn" href="review-mode.html?mode=mistakes">再練一次錯題（${mistakes}）</a>` : ''}
    </div>` : ''}`;
}

// --------------------------------------------------------- recommended new

async function loadManifest({ force = false } = {}) {
  state.manifest = null;
  renderDaily();
  try {
    state.manifest = { data: await fetchManifest(state.settings.content_repo_url, { force }) };
  } catch (err) {
    state.manifest = { error: err };
  }
  renderDaily();
}

function candidates() {
  const list = (state.manifest?.data?.problems || []).filter(p => isValidSlug(p?.slug));
  const fresh = list.filter(p => !state.problems[p.slug]);
  const byNewest = (a, b) => String(b.added_at || '').localeCompare(String(a.added_at || '')) || (b.leetcode_id || 0) - (a.leetcode_id || 0);
  return { total: list.length, fresh: fresh.sort(byNewest) };
}

function renderDaily() {
  const el = $('#daily');
  if (!el) return;
  if (!state.manifest) {
    el.innerHTML = '<span class="eyebrow">推薦新題</span><div class="skeleton-line wide"></div><div class="skeleton-line"></div>';
    return;
  }
  if (state.manifest.error) {
    el.innerHTML = `
      <span class="eyebrow">推薦新題</span>
      <p class="muted daily-error">無法載入題庫：${escapeHtml(state.manifest.error.message || '未知錯誤')}</p>
      <div class="btn-row"><button type="button" class="btn btn-sm" id="daily-retry">重試</button></div>`;
    $('#daily-retry').addEventListener('click', () => loadManifest({ force: true }));
    return;
  }
  const { total, fresh } = candidates();
  if (!fresh.length) {
    el.innerHTML = `
      <span class="eyebrow">推薦新題</span>
      <div class="today-state">
        <span class="art" aria-hidden="true">🏆</span>
        <div><h2>${total ? '題庫的題目都練過了！' : '題庫目前是空的'}</h2>
        <p class="muted">${total ? `共 ${total} 題。內容庫會持續新增題目。` : '請到設定確認內容來源。'}</p></div>
      </div>`;
    return;
  }
  const pick = fresh[state.pick % fresh.length];
  const zh = state.zhTitles.get(pick.slug);
  const title = zh || pick.title_en || problemTitle(null, pick.slug);
  const sub = [Number.isInteger(pick.leetcode_id) ? `#${pick.leetcode_id}` : '', zh ? pick.title_en : ''].filter(Boolean).join(' · ');
  const url = leetcodeProblemUrl(pick.slug);
  el.innerHTML = `
    <div class="daily-top">
      <span class="eyebrow">推薦新題</span>
      ${fresh.length > 1 ? '<button type="button" class="btn btn-ghost btn-sm" id="daily-next" title="換一題">換一題 ↻</button>' : ''}
    </div>
    <div class="daily-title">${escapeHtml(title)}</div>
    ${sub ? `<div class="daily-sub">${escapeHtml(sub)}</div>` : ''}
    <div class="daily-meta">
      ${difficultyBadge(pick.difficulty)}
      ${pick.added_at ? `<span class="muted small">${escapeHtml(formatMonthDay(pick.added_at, { weekday: false }))} 加入題庫</span>` : ''}
    </div>
    <div class="btn-row">
      <a class="btn btn-primary" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">在 LeetCode 練習 ${ICONS.external}</a>
    </div>
    <p class="muted small daily-foot">題庫還有 ${fresh.length} 題沒練過（共 ${total} 題）</p>`;
  $('#daily-next')?.addEventListener('click', () => {
    state.pick++;
    renderDaily();
  });
  if (!zh) loadZhTitle(pick.slug);
}

/** The manifest has English titles only; the problem file has the Chinese one. */
async function loadZhTitle(slug) {
  if (state.zhTitles.has(slug)) return;
  state.zhTitles.set(slug, '');
  try {
    const { problem } = await fetchProblem(slug, state.settings.content_repo_url);
    const zh = problem?.metadata?.title_zh;
    if (typeof zh === 'string' && zh) {
      state.zhTitles.set(slug, zh);
      renderDaily();
    }
  } catch {
    /* keep the English title */
  }
}

// ------------------------------------------------------------------- tiles

function renderTiles() {
  const { problems } = state;
  const today = todayDateString();
  const streak = computeStreak(problems, today);
  const practicedToday = ratingCountsByDate(problems).has(today);
  const practiced = countPracticed(problems);
  const ratings = Object.values(problems).reduce((n, p) => n + (p.ratings?.length || 0), 0);
  const week = countRatingsThisWeek(problems, today);
  const mistakes = countMistakes(problems);
  const tiles = [
    {
      label: '連續練習', value: streak, unit: '天',
      sub: practicedToday ? '今天已練習 ✓' : streak ? '今天練一題就能延續' : '今天開始累積吧'
    },
    { label: '已練習', value: practiced, unit: '題', sub: `共 ${ratings} 次評分` },
    { label: '近 7 天', value: week, unit: '次', sub: '練習次數' }
  ];
  if (!isPopup()) {
    tiles.push({
      label: '錯題', value: mistakes, unit: '題',
      subHtml: mistakes ? '<a href="all-problems.html?view=mistakes">查看錯題本 →</a>' : '目前沒有錯題 👏',
      warn: mistakes > 0
    });
  }
  $('#tiles').innerHTML = tiles.map(t => `
    <div class="tile${t.warn ? ' warn' : ''}">
      <div class="tile-label">${t.label}</div>
      <div class="tile-value"><strong class="num">${t.value}</strong><span>${t.unit}</span></div>
      <div class="tile-sub">${t.subHtml ?? escapeHtml(t.sub)}</div>
    </div>`).join('');
}

// ----------------------------------------------------------------- heatmap

function renderHeatmap() {
  const wrap = $('#heatmap');
  if (!wrap) return;
  const today = todayDateString();
  const width = wrap.parentElement.clientWidth || 600;
  const weeks = Math.max(12, Math.min(53, Math.floor((width - 28) / 17)));
  const { columns, total, activeDays } = buildHeatmap(state.problems, today, weeks);

  let lastMonth = '';
  const months = columns.map((col, i) => {
    const month = col[0].date.slice(5, 7);
    if (month === lastMonth) return '';
    lastMonth = month;
    // Skip a label squeezed into the first column of a partial month.
    if (i === 0 && Number(col[0].date.slice(8)) > 24) return '';
    return `<span style="grid-column:${i + 1}">${Number(month)}月</span>`;
  }).join('');

  const cells = columns.flat().map(c => c.future
    ? '<i class="cell future"></i>'
    : `<i class="cell heat-${c.level}${c.date === today ? ' today' : ''}" title="${formatMonthDay(c.date)}：${c.count ? `${c.count} 次練習` : '沒有練習'}"></i>`).join('');

  wrap.style.setProperty('--weeks', weeks);
  wrap.innerHTML = `
    <div class="hm-months">${months}</div>
    <div class="hm-days" aria-hidden="true"><span></span><span>一</span><span></span><span>三</span><span></span><span>五</span><span></span></div>
    <div class="hm-grid">${cells}</div>`;
  wrap.setAttribute('aria-label', `過去 ${weeks} 週共 ${total} 次練習，${activeDays} 天有練習`);
  $('#heat-summary').textContent = total ? `過去 ${weeks} 週 · ${total} 次練習 · ${activeDays} 天` : '還沒有紀錄';
}

// ---------------------------------------------------------------- patterns

function renderPatterns() {
  const el = $('#pattern-list');
  const stats = patternStats(state.problems);
  if (!stats.length) {
    el.innerHTML = '<p class="muted empty-inline">評分幾題之後，這裡會顯示各 pattern 的熟練度，幫你找出弱點。</p>';
    return;
  }
  el.innerHTML = stats.map(s => {
    const level = s.avg < 2.5 ? 'weak' : s.avg < 3.5 ? 'mid' : 'good';
    return `
      <a class="pt-row" href="all-problems.html?view=tracked&pattern=${encodeURIComponent(s.name)}" title="查看 ${escapeHtml(s.name)} 的題目">
        <span class="pt-name">${escapeHtml(s.name)}</span>
        <span class="pt-bar"><i class="${level}" style="width:${Math.max(4, s.pct)}%"></i></span>
        <span class="pt-val"><strong class="num">${s.avg.toFixed(1)}</strong> <span class="muted">· ${s.count} 題</span></span>
      </a>`;
  }).join('');
}

main().catch(err => {
  console.error(err);
  document.body.insertAdjacentHTML('beforeend', `<p class="fatal">載入失敗：${escapeHtml(err?.message || err)}</p>`);
});
