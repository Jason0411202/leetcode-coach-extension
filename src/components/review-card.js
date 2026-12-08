/**
 * ReviewCard — the core learning / review UI.
 *
 * A framework-free class that renders into a Shadow DOM attached to `host`.
 * It is deliberately NOT a custom element: content scripts run in an isolated
 * world where `customElements` is unavailable, and keeping the card inside
 * the content script (instead of injecting it into leetcode.com's own page
 * context, as v0.1 did) keeps untrusted content HTML away from the page.
 *
 * Used in two contexts:
 *   'leetcode'     the floating panel on leetcode.com problem pages
 *   'review-mode'  the review page of the extension
 *
 * All data access goes through the injected `api` object:
 *   getProblemContent(slug) → {problem|null, missing}
 *   getRecord(slug)         → stored record | null
 *   submitRating(slug, rating, meta) → {record, previous}
 *   restoreRecord(slug, previous, {expectedAt})  (undo; rejects with code
 *                                    'CONFLICT' if the problem was rated again since)
 *   openUrl(url), openExtensionPage(page, query)
 *
 * Callbacks: onClose(), onSkip(), onSubmitted(result), onUndo(), onNext(),
 * onHeaderPointerDown(event), onHeaderDoubleClick().
 *
 * Nothing is written to storage until the user submits a rating.
 */
import { CARD_CSS } from './review-card.css.js';
import { ICONS } from './icons.js';
import { sanitizeHtml } from '../lib/sanitize.js';
import { highlighterFor } from '../lib/highlight.js';
import { autoScore, scoreDescription, scoreLabel } from '../lib/auto-score.js';
import { countTrailingGoodStreak, isValidScore, previewIntervals } from '../lib/scheduler.js';
import { daysBetween, formatMonthDay, relativeDay, todayDateString } from '../lib/dates.js';
import { buildIssueUrl } from '../lib/report.js';
import { DIFFICULTIES, difficultyLabel, escapeHtml, isValidSlug, leetcodeProblemUrl, slugToTitle } from '../lib/util.js';

const PROSE_SCOPE = '.lcc-prose';
const CONTENT_VIEWS = new Set(['explanation', 'hint', 'solution']);
const INTERACTIVE_TAGS = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'SUMMARY']);

const FRAME_HTML = `
<div class="card" tabindex="-1" part="card">
  <header class="hd" data-region="header"></header>
  <div class="tabs" role="tablist" aria-label="教學內容" data-region="tabs"></div>
  <div class="body"><div class="content" data-region="content" tabindex="-1"></div></div>
  <div class="hintnav" data-region="hintnav" hidden></div>
  <footer class="ft" data-region="footer" hidden></footer>
  <div class="sr-only" aria-live="polite" data-region="live"></div>
</div>`;

const SKELETON_HTML = `
<div class="skeleton" role="status" aria-label="載入中">
  <div class="sk sk-title"></div><div class="sk"></div><div class="sk"></div>
  <div class="sk sk-short"></div><div class="sk sk-block"></div><div class="sk"></div><div class="sk sk-short"></div>
</div>`;

export function isContextInvalidatedError(err) {
  return err?.code === 'context-invalidated' || /context invalidated/i.test(String(err?.message ?? err ?? ''));
}

export class ReviewCard {
  /**
   * @param {HTMLElement} host
   * @param {object} options
   * @param {string} options.slug
   * @param {object} options.api
   * @param {'leetcode'|'review-mode'} [options.context='leetcode']
   * @param {object} [options.settings]   auto_score_enabled, hide_patterns, confirm_reveal, github_repo_for_issues
   * @param {string} [options.fallbackTitle]  shown when the repo has no content
   * @param {'light'|'dark'|null} [options.theme]  null follows the OS
   * @param {string} [options.version]    extension version (for issue reports)
   * @param {number} [options.autoAdvanceMs=1600]  review-mode only; 0 disables
   * @param {object} [options.callbacks]
   */
  constructor(host, options = {}) {
    if (!host) throw new Error('ReviewCard: a host element is required');
    if (!isValidSlug(options.slug)) throw new Error(`ReviewCard: invalid slug "${options.slug}"`);
    this.host = host;
    this.doc = host.ownerDocument;
    this.slug = options.slug;
    this.api = options.api;
    this.context = options.context === 'review-mode' ? 'review-mode' : 'leetcode';
    this.settings = {
      auto_score_enabled: true,
      hide_patterns: true,
      confirm_reveal: true,
      github_repo_for_issues: '',
      ...(options.settings || {})
    };
    this.fallbackTitle = options.fallbackTitle || '';
    this.version = options.version || '';
    this.autoAdvanceMs = options.autoAdvanceMs ?? 1600;
    this.cb = options.callbacks || {};
    this.destroyed = false;
    this._loadToken = 0;
    this._autoAdvance = null;

    this.state = {
      phase: 'loading', // loading | ready | missing | error | done | invalidated
      phaseBeforeDone: null,
      problem: null,
      record: null,
      error: null,
      view: 'intro', // intro | explanation | hint-gate | hint | solution-gate | solution
      returnView: 'intro',
      hintIndex: 0,
      manualScore: null,
      submitting: false,
      submitError: '',
      result: null,
      patternsVisible: !this.settings.hide_patterns,
      log: {
        started_at: new Date().toISOString(),
        viewed_explanation: false,
        viewed_hint_level: 0,
        viewed_solution: false
      }
    };

    this.root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    this.root.innerHTML = `<style>${CARD_CSS}</style>${FRAME_HTML}`;
    const $ = sel => this.root.querySelector(sel);
    this.el = {
      card: $('.card'),
      header: $('[data-region="header"]'),
      tabs: $('[data-region="tabs"]'),
      content: $('[data-region="content"]'),
      hintnav: $('[data-region="hintnav"]'),
      footer: $('[data-region="footer"]'),
      live: $('[data-region="live"]')
    };
    this.el.card.dataset.context = this.context;
    this.setTheme(options.theme ?? null);

    this._onClick = this._onClick.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onHeaderPointerDown = this._onHeaderPointerDown.bind(this);
    this._onHeaderDoubleClick = this._onHeaderDoubleClick.bind(this);
    this.root.addEventListener('click', this._onClick);
    this.root.addEventListener('keydown', this._onKeyDown);
    this.el.header.addEventListener('pointerdown', this._onHeaderPointerDown);
    this.el.header.addEventListener('dblclick', this._onHeaderDoubleClick);

    this._render();
    this.load();
  }

  // ------------------------------------------------------------------ public

  async load() {
    const token = ++this._loadToken;
    this.state.phase = 'loading';
    this.state.error = null;
    this._render();
    const [content, record] = await Promise.allSettled([
      this.api.getProblemContent(this.slug),
      this.api.getRecord(this.slug)
    ]);
    if (this.destroyed || token !== this._loadToken) return;

    const failure = [content, record].find(r => r.status === 'rejected' && isContextInvalidatedError(r.reason));
    if (failure) {
      this._setInvalidated();
      return;
    }
    this.state.record = record.status === 'fulfilled' ? record.value : null;
    if (content.status === 'rejected') {
      this.state.phase = 'error';
      this.state.error = content.reason;
    } else if (content.value?.problem) {
      this.state.problem = content.value.problem;
      this.state.phase = 'ready';
    } else {
      this.state.phase = 'missing';
    }
    this._render();
  }

  setTheme(theme) {
    if (theme === 'light' || theme === 'dark') this.el.card.dataset.theme = theme;
    else delete this.el.card.dataset.theme;
  }

  updateSettings(settings) {
    this.settings = { ...this.settings, ...settings };
    this._updateFooter();
  }

  /**
   * The stored record changed elsewhere (e.g. rated in another tab): refresh
   * the progress line and the interval previews. A finished card keeps
   * showing its own result.
   */
  updateRecord(record) {
    if (this.destroyed || this.isBusy || this.state.phase === 'done' || this.state.phase === 'loading') return;
    this.state.record = record ?? null;
    this._render(['header']);
    this._updateFooter();
  }

  focus() {
    this.el.card.focus({ preventScroll: true });
  }

  /** True while there is a submitted rating on screen (the "done" view). */
  get isDone() {
    return this.state.phase === 'done';
  }

  /** True while a rating or an undo is being saved. */
  get isBusy() {
    return this.state.submitting || Boolean(this._undoing);
  }

  /**
   * Keyboard shortcuts. Called for keys pressed inside the card; the review
   * page also forwards document-level keys. Returns true when handled.
   */
  handleKey(event) {
    if (this.destroyed || event.defaultPrevented || event.isComposing) return false;
    if (event.ctrlKey || event.metaKey || event.altKey) return false;
    const target = event.composedPath?.()[0] || event.target;
    if (target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || '')) return false;
    const onInteractive = INTERACTIVE_TAGS.has(target?.tagName);
    const key = event.key;
    const { phase, view } = this.state;

    if (key === 'Escape' && this.context === 'leetcode') {
      this.cb.onClose?.();
      return true;
    }
    if (this.isBusy && (key === 'Enter' || key === 's' || key === 'S')) return true;
    if (phase === 'done') {
      if (key === 'Enter' && !onInteractive) {
        this._doneContinue();
        return true;
      }
      if (key === 'z' || key === 'Z' || key === 'u' || key === 'U') {
        this._undo();
        return true;
      }
      return false;
    }
    if (phase === 'loading' || phase === 'invalidated') return false;

    if (/^[1-5]$/.test(key) && !this.el.footer.hidden) {
      this._selectScore(Number(key), { focusSubmit: true });
      return true;
    }
    if (key === 'Enter' && !onInteractive && this.state.manualScore) {
      this._submit();
      return true;
    }
    if ((key === 's' || key === 'S') && this.context === 'review-mode') {
      this.cb.onSkip?.();
      return true;
    }
    if (phase !== 'ready') return false;
    switch (key) {
      case 'e': case 'E':
        this._openTab('explanation');
        return true;
      case 'h': case 'H':
        if (view === 'hint') this._nextHint();
        else this._openTab('hints');
        return true;
      case 'a': case 'A':
        this._openTab('solution');
        return true;
      case 'ArrowRight':
        if (view !== 'hint' || onInteractive) return false;
        this._nextHint();
        return true;
      case 'ArrowLeft':
        if (view !== 'hint' || onInteractive) return false;
        this._showHint(this.state.hintIndex - 1);
        return true;
      default:
        return false;
    }
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this._cancelAutoAdvance();
    this.root.removeEventListener('click', this._onClick);
    this.root.removeEventListener('keydown', this._onKeyDown);
    this.root.innerHTML = '';
  }

  // ----------------------------------------------------------------- derived

  _hints() {
    const hints = this.state.problem?.hints_html;
    return Array.isArray(hints) ? hints.filter(h => typeof h === 'string') : [];
  }

  _meta() {
    const m = this.state.problem?.metadata || {};
    const r = this.state.record || {};
    const pattern = Array.isArray(m.pattern) && m.pattern.length ? m.pattern : r.pattern || [];
    const url = typeof m.leetcode_url === 'string' && /^https:\/\/leetcode\.(?:com|cn)\//.test(m.leetcode_url)
      ? m.leetcode_url
      : leetcodeProblemUrl(this.slug);
    return {
      title_zh: typeof m.title_zh === 'string' ? m.title_zh : r.title_zh || '',
      title_en: typeof m.title_en === 'string' ? m.title_en : r.title_en || '',
      difficulty: DIFFICULTIES.includes(m.difficulty) ? m.difficulty : DIFFICULTIES.includes(r.difficulty) ? r.difficulty : '',
      pattern: pattern.filter(p => typeof p === 'string'),
      leetcode_id: Number.isInteger(m.leetcode_id) ? m.leetcode_id : r.leetcode_id,
      leetcode_url: url
    };
  }

  /** Metadata cached on the stored record so lists can show real titles. */
  _metaForStorage() {
    const m = this._meta();
    const meta = { pattern: m.pattern };
    if (m.title_zh) meta.title_zh = m.title_zh;
    if (m.title_en || this.fallbackTitle) meta.title_en = m.title_en || this.fallbackTitle;
    if (m.difficulty) meta.difficulty = m.difficulty;
    if (Number.isInteger(m.leetcode_id)) meta.leetcode_id = m.leetcode_id;
    return meta;
  }

  _titles() {
    const m = this._meta();
    const main = m.title_zh || m.title_en || this.fallbackTitle || slugToTitle(this.slug);
    const sub = [m.leetcode_id ? `#${m.leetcode_id}` : '', m.title_zh && m.title_en ? m.title_en : '']
      .filter(Boolean)
      .join(' · ');
    return { main, sub };
  }

  _progressInfo() {
    const rec = this.state.record;
    if (!rec?.ratings?.length) return { text: '尚未加入複習', cls: '' };
    const today = todayDateString();
    const last = rec.ratings[rec.ratings.length - 1];
    const parts = [`練習 ${rec.ratings.length} 次`, `上次「${scoreLabel(last.score)}」`];
    let cls = '';
    if (last.date !== today && rec.is_mistake) {
      parts.push('錯題 · 今天要複習');
      cls = 'due';
    } else if (last.date !== today && rec.next_review && rec.next_review <= today) {
      parts.push(rec.next_review < today ? `已逾期 ${daysBetween(rec.next_review, today)} 天` : '今天要複習');
      cls = 'due';
    } else if (rec.next_review) {
      parts.push(`下次 ${formatMonthDay(rec.next_review, { weekday: false })}`);
    }
    return { text: parts.join(' · '), cls };
  }

  _stageUsed() {
    const log = this.state.log;
    if (log.viewed_solution) return 'solution';
    if (log.viewed_hint_level > 0) return 'hints';
    if (log.viewed_explanation) return 'explanation';
    return 'none';
  }

  _canAutoScore() {
    return this.settings.auto_score_enabled && this.state.phase === 'ready';
  }

  // --------------------------------------------------------------- rendering

  /** Re-render regions, keeping keyboard focus on the "same" control. */
  _render(regions = ['header', 'tabs', 'content', 'hintnav', 'footer']) {
    if (this.destroyed) return;
    const active = this.root.activeElement;
    const ds = active?.dataset || {};
    const focusKey = ds.lccAction ? `[data-lcc-action="${ds.lccAction}"]`
      : ds.lccTab ? `[data-lcc-tab="${ds.lccTab}"]`
        : ds.lccScore ? `[data-lcc-score="${ds.lccScore}"]` : null;

    for (const region of regions) {
      if (region === 'header') this._renderHeader();
      else if (region === 'tabs') this._renderTabs();
      else if (region === 'content') this._renderContent();
      else if (region === 'hintnav') this._renderHintNav();
      else if (region === 'footer') this._renderFooter();
    }

    if (active && !active.isConnected) {
      const next = focusKey && this.root.querySelector(focusKey);
      (next && !next.disabled ? next : this.el.card).focus({ preventScroll: true });
    }
  }

  _renderHeader() {
    const { main, sub } = this._titles();
    const m = this._meta();
    const isLeetCode = this.context === 'leetcode';
    const showMeta = this.state.phase !== 'loading' && this.state.phase !== 'invalidated';
    const progress = this._progressInfo();
    let patterns = '';
    if (m.pattern.length) {
      patterns = this.state.patternsVisible
        ? `<span class="patterns">${m.pattern.map(p => `<span class="badge">${escapeHtml(p)}</span>`).join('')}</span>
           <button type="button" class="chip-btn" data-lcc-action="toggle-patterns">隱藏</button>`
        : `<button type="button" class="chip-btn" data-lcc-action="toggle-patterns" title="顯示這題用到的演算法 pattern（可能會劇透）">🏷 顯示 pattern</button>`;
    }
    this.el.header.innerHTML = `
      <div class="hd-row">
        <div class="hd-title">
          <div class="title">${escapeHtml(main)}</div>
          ${sub ? `<div class="subtitle">${escapeHtml(sub)}</div>` : ''}
        </div>
        <div class="hd-actions">
          ${isLeetCode ? '' : `<button type="button" class="btn btn-sm btn-soft" data-lcc-action="open-leetcode" title="在 LeetCode 開啟這題">LeetCode ${ICONS.external}</button>`}
          ${isLeetCode ? `<button type="button" class="icon-btn" data-lcc-action="open-dashboard" title="LeetCode Coach 主頁" aria-label="開啟 LeetCode Coach 主頁">${ICONS.dashboard}</button>` : ''}
          <button type="button" class="icon-btn" data-lcc-action="report" title="回報內容問題" aria-label="回報內容問題">${ICONS.flag}</button>
          ${isLeetCode ? `<button type="button" class="icon-btn" data-lcc-action="close" title="收起（Esc）" aria-label="收起">${ICONS.close}</button>` : ''}
        </div>
      </div>
      ${showMeta ? `
      <div class="hd-meta">
        ${m.difficulty ? `<span class="badge diff-${m.difficulty}">${difficultyLabel(m.difficulty)}</span>` : ''}
        ${patterns}
        <span class="progress ${progress.cls}">${escapeHtml(progress.text)}</span>
      </div>` : ''}`;
  }

  _renderTabs() {
    const { phase, view, log } = this.state;
    const visible = phase === 'ready' || phase === 'loading';
    this.el.tabs.hidden = !visible;
    if (!visible) return;
    const ready = phase === 'ready';
    const hints = this._hints();
    const selected = {
      explanation: view === 'explanation',
      hints: view === 'hint' || view === 'hint-gate',
      solution: view === 'solution' || view === 'solution-gate'
    };
    const viewed = {
      explanation: log.viewed_explanation,
      hints: log.viewed_hint_level > 0,
      solution: log.viewed_solution
    };
    const tabs = [
      ['explanation', '🔍', '理解題目', 'E'],
      ['hints', '💡', '提示', 'H'],
      ['solution', '✅', '解答', 'A']
    ];
    this.el.tabs.innerHTML = tabs.map(([name, emoji, label, key]) => {
      let extra = '';
      if (name === 'hints' && hints.length) {
        extra = `<span class="count">${log.viewed_hint_level ? `${log.viewed_hint_level}/${hints.length}` : hints.length}</span>`;
      } else if (viewed[name]) {
        extra = '<span class="tick" aria-label="已看過">✓</span>';
      }
      const disabled = !ready || (name === 'hints' && hints.length === 0);
      return `<button type="button" role="tab" class="tab" data-lcc-tab="${name}" aria-selected="${selected[name]}"
        ${disabled ? 'disabled' : ''} title="${label}（快捷鍵 ${key}）"><span class="tab-emoji" aria-hidden="true">${emoji}</span><span class="tab-label">${label}</span>${extra}</button>`;
    }).join('');
  }

  _renderContent() {
    const area = this.el.content;
    const { phase, view } = this.state;
    const prose = phase === 'ready' && CONTENT_VIEWS.has(view);
    area.className = prose ? 'content lcc-prose' : 'content';
    area.scrollTop = 0;

    if (phase === 'loading') {
      area.innerHTML = SKELETON_HTML;
    } else if (phase === 'invalidated') {
      area.innerHTML = this._noticeHtml('🔄', 'LeetCode Coach 已更新', '擴充功能剛剛重新載入，請重新整理這個頁面後再繼續。',
        '<button type="button" class="btn btn-primary" data-lcc-action="reload-page">重新整理頁面</button>');
    } else if (phase === 'done') {
      area.innerHTML = this._doneHtml();
    } else if (phase === 'error') {
      area.innerHTML = this._noticeHtml('⚠️', '無法載入教學內容',
        `${escapeHtml(this.state.error?.message || '發生未知錯誤')}。你仍可以在下方評分，記錄這次練習。`,
        '<button type="button" class="btn btn-primary" data-lcc-action="retry">重新載入</button>');
    } else if (phase === 'missing') {
      area.innerHTML = this._noticeHtml('📭', '這題還沒有中文教學',
        '內容庫每天會自動新增 LeetCode 每日一題。你仍然可以自己練習，並在下方評分、加入複習排程。',
        `${this.context === 'review-mode' ? `<button type="button" class="btn btn-primary" data-lcc-action="open-leetcode">在 LeetCode 練習 ${ICONS.external}</button>` : ''}
         <button type="button" class="btn" data-lcc-action="report">📝 回報缺漏</button>`);
    } else if (view === 'intro') {
      area.innerHTML = this._introHtml();
    } else if (view === 'hint-gate' || view === 'solution-gate') {
      area.innerHTML = this._gateHtml(view === 'hint-gate' ? 'hint' : 'solution');
    } else if (view === 'explanation') {
      this._renderProse(this.state.problem.explanation_html);
    } else if (view === 'hint') {
      this._renderProse(this._hints()[this.state.hintIndex]);
    } else if (view === 'solution') {
      this._renderProse(this.state.problem.solution_html);
      this._appendRelated();
    }
  }

  _noticeHtml(art, title, body, actions = '') {
    return `<div class="center-view">
      <div class="art" aria-hidden="true">${art}</div>
      <h3>${title}</h3>
      <p>${body}</p>
      ${actions ? `<div class="center-actions">${actions}</div>` : ''}
    </div>`;
  }

  _introHtml() {
    const hints = this._hints().length;
    const rec = this.state.record;
    const last = rec?.ratings?.[rec.ratings.length - 1];
    const inReview = this.context === 'review-mode';
    if (inReview && last) {
      const meta = `上次評分：${scoreLabel(last.score)}（${formatMonthDay(last.date, { weekday: false })}）· 已練習 ${rec.ratings.length} 次`;
      return `<div class="center-view">
        <div class="art" aria-hidden="true">🔁</div>
        <h3>回想這題的解法</h3>
        <p>試著說出：用什麼資料結構？關鍵步驟是什麼？時間複雜度多少？<br>最好到 LeetCode 重寫一次，再回來誠實評分。</p>
        <div class="center-actions">
          <button type="button" class="btn btn-primary" data-lcc-action="open-leetcode">在 LeetCode 練習 ${ICONS.external}</button>
          <button type="button" class="btn" data-lcc-tab="explanation">🔍 看理解題目</button>
        </div>
        <p class="small-note">${escapeHtml(meta)}</p>
      </div>`;
    }
    // A first attempt (also in a review session, e.g. picked from the problem list).
    return `<div class="center-view">
      <div class="art" aria-hidden="true">🧠</div>
      <h3>先自己想想看</h3>
      <p>卡住時再依序打開：<strong>理解題目 → 提示 → 解答</strong>。<br>看得越少，代表你掌握得越好。</p>
      <div class="center-actions">
        <button type="button" class="btn btn-primary" data-lcc-tab="explanation">🔍 從「理解題目」開始</button>
        ${inReview ? `<button type="button" class="btn" data-lcc-action="open-leetcode">在 LeetCode 練習 ${ICONS.external}</button>` : ''}
      </div>
      <ul class="facts">
        ${hints ? `<li>${hints} 個由淺入深的提示</li>` : ''}
        <li>完整解法、程式碼走查與複雜度分析</li>
        <li>做完後在下方自評，系統會自動安排複習</li>
      </ul>
    </div>`;
  }

  _gateHtml(kind) {
    const hints = this._hints().length;
    if (kind === 'hint') {
      return `<div class="center-view">
        <div class="art" aria-hidden="true">💡</div>
        <h3>要看提示嗎？</h3>
        <p>共 ${hints} 個提示，會一步步逼近答案。<br>看了提示，自動推估的分數會降低。</p>
        <div class="center-actions">
          <button type="button" class="btn" data-lcc-action="gate-cancel">再想想</button>
          <button type="button" class="btn btn-primary" data-lcc-action="gate-confirm" data-gate="hint">看第 1 個提示</button>
        </div>
        <p class="small-note">不想每次確認？可以在設定中關閉。</p>
      </div>`;
    }
    const remaining = hints - this.state.log.viewed_hint_level;
    return `<div class="center-view">
      <div class="art" aria-hidden="true">✅</div>
      <h3>確定要看解答嗎？</h3>
      <p>${remaining > 0 ? `還有 ${remaining} 個提示沒看，先看提示通常更有收穫。` : '提示都看完了，還是卡住也沒關係。'}<br>看過解答，自動推估會是「看懂」（2 分）。</p>
      <div class="center-actions">
        <button type="button" class="btn" data-lcc-action="gate-cancel">再想想</button>
        ${remaining > 0 ? '<button type="button" class="btn" data-lcc-action="gate-next-hint">先看下一個提示</button>' : ''}
        <button type="button" class="btn btn-primary" data-lcc-action="gate-confirm" data-gate="solution">看解答</button>
      </div>
    </div>`;
  }

  _doneHtml() {
    const { record, rating, undoNote } = this.state.result;
    const today = todayDateString();
    const next = record?.next_review;
    const streak = countTrailingGoodStreak(record?.ratings || []);
    let message;
    if (record?.is_mistake) message = '連續兩次低分，已加入錯題本 — 每天都會出現，直到你答好為止。';
    else if (rating.score >= 4 && streak >= 2) message = `連續 ${streak} 次答得好，複習間隔拉長了 🚀`;
    else if (rating.score <= 2) message = '沒關係！很快會再出現，幫你加深印象 💪';
    else message = '持續累積就是進步，下次見！';
    const review = this.context === 'review-mode';
    return `<div class="center-view">
      <div class="done-check">${ICONS.check}</div>
      <h3>已記錄：${scoreLabel(rating.score)}（${rating.score} 分）${rating.auto ? '<span class="done-auto">· 自動推估</span>' : ''}</h3>
      ${next ? `<p class="done-next">下次複習：<strong>${formatMonthDay(next)}</strong> · ${relativeDay(next, today)}</p>` : ''}
      <p>${message}</p>
      ${undoNote ? `<p class="small-note warn" role="status">${escapeHtml(undoNote)}</p>` : ''}
      <div class="center-actions">
        ${undoNote ? '' : `<button type="button" class="btn btn-ghost" data-lcc-action="undo" title="撤銷這次評分（Z）">${ICONS.undo} 復原</button>`}
        ${review
          ? '<button type="button" class="btn btn-primary" data-lcc-action="next">下一題 →</button>'
          : '<button type="button" class="btn" data-lcc-action="open-dashboard">複習中心</button><button type="button" class="btn btn-primary" data-lcc-action="close">完成</button>'}
      </div>
      ${review && this.autoAdvanceMs > 0 ? `<div class="countdown" style="--dur:${this.autoAdvanceMs}ms" data-countdown><i></i></div>` : ''}
    </div>`;
  }

  _renderProse(html) {
    const area = this.el.content;
    area.replaceChildren(sanitizeHtml(html, { doc: this.doc, scopeSelector: PROSE_SCOPE }));
    this._enhanceCode(area);
    if (!area.textContent.trim() && !area.querySelector('svg, img')) {
      area.innerHTML = '<p class="empty-note">這個部分沒有內容。</p>';
    }
  }

  _enhanceCode(container) {
    for (const pre of container.querySelectorAll('pre')) {
      const code = pre.querySelector('code') || pre;
      const lang = (/\blanguage-([\w+#-]+)/.exec(code.getAttribute('class') || '') || [])[1] || '';
      const highlight = highlighterFor(lang);
      if (highlight) code.innerHTML = highlight(code.textContent);
      const wrap = this.doc.createElement('div');
      wrap.className = 'code-block';
      pre.before(wrap);
      wrap.append(pre);
      const btn = this.doc.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-btn';
      btn.dataset.lccAction = 'copy-code';
      btn.title = '複製程式碼';
      btn.innerHTML = `${ICONS.copy}<span>複製</span>`;
      wrap.append(btn);
    }
  }

  _appendRelated() {
    const related = (this.state.problem?.related_slugs || []).filter(isValidSlug).slice(0, 8);
    if (!related.length) return;
    const section = this.doc.createElement('div');
    section.className = 'related';
    section.innerHTML = `<h4>🔗 相關題目</h4><div class="related-list">${related.map(slug =>
      `<a href="${leetcodeProblemUrl(slug)}" data-lcc-action="open-related" data-slug="${slug}">${escapeHtml(slugToTitle(slug))}${ICONS.external}</a>`
    ).join('')}</div>`;
    this.el.content.append(section);
  }

  _renderHintNav() {
    const show = this.state.phase === 'ready' && this.state.view === 'hint';
    this.el.hintnav.hidden = !show;
    if (!show) return;
    const total = this._hints().length;
    const i = this.state.hintIndex;
    const last = i >= total - 1;
    const nextLabel = i + 1 < this.state.log.viewed_hint_level ? '下一個 →' : '看下一個提示 →';
    this.el.hintnav.innerHTML = `
      <span>提示 <strong>${i + 1}</strong> / ${total}</span>
      <div class="hint-btns">
        <button type="button" class="btn btn-sm" data-lcc-action="prev-hint" ${i === 0 ? 'disabled' : ''}>← 上一個</button>
        ${last
          ? '<button type="button" class="btn btn-sm btn-soft" data-lcc-action="open-solution">看解答 →</button>'
          : `<button type="button" class="btn btn-sm btn-soft" data-lcc-action="next-hint">${nextLabel}</button>`}
      </div>`;
  }

  _renderFooter() {
    const { phase } = this.state;
    const visible = phase === 'ready' || phase === 'missing' || phase === 'error';
    this.el.footer.hidden = !visible;
    if (!visible) return;
    const skip = this.context === 'review-mode'
      ? '<button type="button" class="btn btn-ghost" data-lcc-action="skip" title="跳過這題，不記錄（S）">跳過</button>'
      : '';
    this.el.footer.innerHTML = `
      <div class="rate-head">
        <span class="rate-title" id="lcc-rate-title">這題掌握得如何？</span>
        <span class="rate-hint">按 1–5 選擇 · Enter 送出</span>
      </div>
      <div class="scores" role="radiogroup" aria-labelledby="lcc-rate-title">
        ${[1, 2, 3, 4, 5].map(n => `
          <button type="button" role="radio" aria-checked="false" class="score s${n}" data-lcc-score="${n}"
            title="${n} 分「${scoreLabel(n)}」：${scoreDescription(n)}">
            <span class="score-num">${n}</span>
            <span class="score-label">${scoreLabel(n)}</span>
            <span class="score-next" data-next></span>
            <span class="score-tag" data-tag hidden>推估</span>
          </button>`).join('')}
      </div>
      <div class="actions">
        ${skip}
        <button type="button" class="btn btn-primary btn-submit" data-lcc-action="submit"><span data-label></span></button>
      </div>
      <p class="auto-note" data-note hidden></p>`;
    this._updateFooter();
  }

  /** Update the rating footer in place (keeps focus and hover state). */
  _updateFooter() {
    const footer = this.el.footer;
    if (footer.hidden || !footer.firstElementChild) return;
    const history = this.state.record?.ratings || [];
    const manualDays = previewIntervals(history, { auto: false });
    const autoDays = previewIntervals(history, { auto: true });
    const suggested = this._canAutoScore() ? autoScore(this.state.log) : null;
    const selected = this.state.manualScore;

    for (const btn of footer.querySelectorAll('[data-lcc-score]')) {
      const n = Number(btn.dataset.lccScore);
      const isSuggested = selected == null && n === suggested;
      btn.setAttribute('aria-checked', String(n === selected));
      btn.classList.toggle('suggested', isSuggested);
      btn.querySelector('[data-next]').textContent = `${manualDays[n]} 天`;
      btn.querySelector('[data-tag]').hidden = !isSuggested;
      btn.disabled = this.state.submitting;
    }

    const submit = footer.querySelector('[data-lcc-action="submit"]');
    const note = footer.querySelector('[data-note]');
    let label;
    let noteText = '';
    let disabled = false;
    if (this.state.submitting) {
      label = '儲存中…';
      disabled = true;
    } else if (selected) {
      label = `✓ 記錄「${scoreLabel(selected)}」· ${manualDays[selected]} 天後複習`;
    } else if (suggested) {
      label = `✓ 記錄（推估「${scoreLabel(suggested)}」· ${autoDays[suggested]} 天後）`;
      noteText = '沒選分數時，會依你看過的內容推估（複習間隔打 7 折）。';
    } else {
      label = '請先選擇 1–5 分';
      disabled = true;
      noteText = this.state.phase === 'ready'
        ? '自動推估已在設定中關閉，請手動評分。'
        : '這題沒有教學內容可供推估，請手動評分。';
    }
    if (this.state.submitError) noteText = this.state.submitError;
    submit.querySelector('[data-label]').textContent = label;
    submit.disabled = disabled;
    const skip = footer.querySelector('[data-lcc-action="skip"]');
    if (skip) skip.disabled = this.state.submitting;
    note.textContent = noteText;
    note.hidden = !noteText;
    note.classList.toggle('error', Boolean(this.state.submitError));
  }

  _announce(message) {
    this.el.live.textContent = '';
    setTimeout(() => {
      if (!this.destroyed) this.el.live.textContent = message;
    }, 30);
  }

  // ----------------------------------------------------------------- actions

  _onClick(event) {
    if (!event.isTrusted || this.destroyed) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    // In-content #fragment links scroll within the card instead of
    // changing the host page's URL.
    const anchor = target.closest('a[href^="#"]');
    if (anchor && this.el.content.contains(anchor)) {
      event.preventDefault();
      const id = decodeURIComponent(anchor.getAttribute('href').slice(1));
      if (id) this.el.content.querySelector(`[id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }
    const tab = target.closest('[data-lcc-tab]');
    if (tab) {
      if (!tab.disabled) this._openTab(tab.dataset.lccTab);
      return;
    }
    const score = target.closest('[data-lcc-score]');
    if (score) {
      if (!score.disabled) this._selectScore(Number(score.dataset.lccScore), { toggle: true, focusSubmit: true });
      return;
    }
    const action = target.closest('[data-lcc-action]');
    if (!action || action.disabled) return;
    event.preventDefault();
    this._runAction(action.dataset.lccAction, action);
  }

  _runAction(name, el) {
    switch (name) {
      case 'close': return this.cb.onClose?.();
      case 'skip': return this.isBusy ? undefined : this.cb.onSkip?.();
      case 'submit': return this._submit();
      case 'undo': return this._undo();
      case 'next': return this.isBusy ? undefined : this._doneContinue();
      case 'retry': return this.load();
      case 'reload-page': return location.reload();
      case 'toggle-patterns':
        this.state.patternsVisible = !this.state.patternsVisible;
        return this._render(['header']);
      case 'gate-cancel': return this._setView(this.state.returnView || 'intro');
      case 'gate-confirm': return el.dataset.gate === 'solution' ? this._showSolution() : this._showHint(0);
      case 'gate-next-hint': return this._showHint(this.state.log.viewed_hint_level);
      case 'next-hint': return this._nextHint();
      case 'prev-hint': return this._showHint(this.state.hintIndex - 1);
      case 'open-solution': return this._openTab('solution');
      case 'open-leetcode': return this._call(() => this.api.openUrl(this._meta().leetcode_url));
      case 'open-dashboard': return this._call(() => this.api.openExtensionPage('dashboard'));
      case 'open-related': return this._call(() => this.api.openUrl(leetcodeProblemUrl(el.dataset.slug)));
      case 'report': return this._report();
      case 'copy-code': return this._copyCode(el);
      default: return undefined;
    }
  }

  async _call(fn) {
    try {
      await fn();
    } catch (err) {
      if (isContextInvalidatedError(err)) this._setInvalidated();
      else console.warn('[LeetCode Coach]', err);
    }
  }

  _onKeyDown(event) {
    if (!event.isTrusted) return;
    if (this.handleKey(event)) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  _onHeaderPointerDown(event) {
    if (event.button !== 0 || !event.isTrusted) return;
    if (event.target instanceof Element && event.target.closest('button, a, .hd-meta')) return;
    this.cb.onHeaderPointerDown?.(event);
  }

  _onHeaderDoubleClick(event) {
    if (event.target instanceof Element && event.target.closest('button, a, .hd-meta')) return;
    this.cb.onHeaderDoubleClick?.(event);
  }

  _openTab(name) {
    if (this.state.phase !== 'ready') return;
    const { log } = this.state;
    if (name === 'explanation') {
      log.viewed_explanation = true;
      this._setView('explanation');
    } else if (name === 'hints') {
      if (!this._hints().length) return;
      if (log.viewed_hint_level === 0) {
        if (this.settings.confirm_reveal) this._setView('hint-gate');
        else this._showHint(0);
      } else {
        this._showHint(this.state.view === 'hint' ? this.state.hintIndex : log.viewed_hint_level - 1);
      }
    } else if (name === 'solution') {
      if (!log.viewed_solution && this.settings.confirm_reveal) this._setView('solution-gate');
      else this._showSolution();
    }
  }

  _showHint(index) {
    const total = this._hints().length;
    if (!total) return;
    const i = Math.max(0, Math.min(total - 1, index));
    this.state.hintIndex = i;
    this.state.log.viewed_hint_level = Math.max(this.state.log.viewed_hint_level, i + 1);
    this._setView('hint');
  }

  _nextHint() {
    const total = this._hints().length;
    if (!total) return;
    if (this.state.view !== 'hint') {
      this._openTab('hints');
    } else if (this.state.hintIndex >= total - 1) {
      this._openTab('solution');
    } else {
      this._showHint(this.state.hintIndex + 1);
    }
  }

  _showSolution() {
    this.state.log.viewed_solution = true;
    this._setView('solution');
  }

  _setView(view) {
    const isGate = view.endsWith('-gate');
    if (isGate && !this.state.view.endsWith('-gate')) this.state.returnView = this.state.view;
    this.state.view = view;
    this._render(['header', 'tabs', 'content', 'hintnav']);
    this._updateFooter();
    if (isGate) {
      this.el.content.querySelector('[data-lcc-action="gate-confirm"]')?.focus({ preventScroll: true });
    }
    const labels = { explanation: '理解題目', hint: `提示 ${this.state.hintIndex + 1}`, solution: '解答' };
    if (labels[view]) this._announce(`已開啟：${labels[view]}`);
  }

  _selectScore(score, { toggle = false, focusSubmit = false } = {}) {
    if (!isValidScore(score) || this.el.footer.hidden || this.state.submitting) return;
    this.state.manualScore = toggle && this.state.manualScore === score ? null : score;
    this.state.submitError = '';
    this._updateFooter();
    this._announce(this.state.manualScore ? `已選擇 ${score} 分：${scoreLabel(score)}` : '已取消選擇，改用自動推估');
    if (focusSubmit) {
      const submit = this.el.footer.querySelector('[data-lcc-action="submit"]');
      if (submit && !submit.disabled) submit.focus({ preventScroll: true });
    }
  }

  async _submit() {
    const { phase, submitting, manualScore } = this.state;
    if (submitting || !['ready', 'missing', 'error'].includes(phase)) return;
    const score = manualScore ?? (this._canAutoScore() ? autoScore(this.state.log) : null);
    if (!score) {
      this.state.submitError = '請先選擇 1–5 分';
      this._updateFooter();
      return;
    }
    const rating = {
      date: todayDateString(),
      score,
      auto: manualScore == null,
      stage_used: this._stageUsed(),
      hint_level: this.state.log.viewed_hint_level,
      at: new Date().toISOString()
    };
    this.state.submitting = true;
    this.state.submitError = '';
    this._updateFooter();
    try {
      const result = await this.api.submitRating(this.slug, rating, this._metaForStorage());
      if (this.destroyed) return;
      this.state.result = { record: result.record, previous: result.previous ?? null, rating };
      this.state.record = result.record;
      this.state.phaseBeforeDone = phase;
      this.state.phase = 'done';
      this.state.submitting = false;
      this._render();
      this.focus();
      this._announce(`已記錄 ${score} 分，下次複習 ${formatMonthDay(result.record?.next_review)}`);
      this.cb.onSubmitted?.(this.state.result);
      if (this.context === 'review-mode' && this.autoAdvanceMs > 0) this._startAutoAdvance();
    } catch (err) {
      if (this.destroyed) return;
      this.state.submitting = false;
      if (isContextInvalidatedError(err)) {
        this._setInvalidated();
        return;
      }
      this.state.submitError = `儲存失敗：${err?.message || err}`;
      this._updateFooter();
    }
  }

  async _undo() {
    const result = this.state.result;
    if (this.state.phase !== 'done' || !result || result.undoNote || this._undoing) return;
    this._cancelAutoAdvance();
    this._undoing = true;
    try {
      await this.api.restoreRecord(this.slug, result.previous, { expectedAt: result.rating.at });
      if (this.destroyed) return;
      this.state.record = result.previous;
      this.state.result = null;
      this.state.phase = this.state.phaseBeforeDone || 'ready';
      this._render();
      this.focus();
      this._announce('已復原這次評分');
      this.cb.onUndo?.();
    } catch (err) {
      if (this.destroyed) return;
      if (isContextInvalidatedError(err)) {
        this._setInvalidated();
        return;
      }
      if (err?.code === 'CONFLICT') {
        // Rated again elsewhere: that newer rating stays. Show what is stored now.
        const current = await Promise.resolve(this.api.getRecord(this.slug)).catch(() => null);
        if (this.destroyed) return;
        const last = current?.ratings?.[current.ratings.length - 1];
        if (current) this.state.record = current;
        result.undoNote = last && current.next_review
          ? `這題剛在其他地方重新評分過（${scoreLabel(last.score)}），已保留那次的紀錄；下次複習 ${formatMonthDay(current.next_review, { weekday: false })}。`
          : err.message;
      } else {
        result.undoNote = `復原失敗：${err?.message || err}`;
      }
      this._render(['header', 'content']);
      this.focus();
      this._announce(result.undoNote);
    } finally {
      this._undoing = false;
    }
  }

  _doneContinue() {
    this._cancelAutoAdvance();
    if (this.context === 'review-mode') this.cb.onNext?.();
    else this.cb.onClose?.();
  }

  _startAutoAdvance() {
    this._cancelAutoAdvance();
    const timer = setTimeout(() => {
      this._autoAdvance = null;
      if (!this.destroyed && this.state.phase === 'done') this.cb.onNext?.();
    }, this.autoAdvanceMs);
    let origin = null;
    const onMove = (e) => {
      origin ??= { x: e.clientX, y: e.clientY };
      if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 12) this._cancelAutoAdvance();
    };
    this.el.card.addEventListener('pointermove', onMove);
    this._autoAdvance = { timer, onMove };
  }

  _cancelAutoAdvance() {
    if (!this._autoAdvance) return;
    clearTimeout(this._autoAdvance.timer);
    this.el.card.removeEventListener('pointermove', this._autoAdvance.onMove);
    this._autoAdvance = null;
    this.root.querySelector('[data-countdown]')?.remove();
  }

  _setInvalidated() {
    this._cancelAutoAdvance();
    this.state.phase = 'invalidated';
    this._render();
  }

  _report() {
    const m = this._meta();
    const { phase, view, hintIndex } = this.state;
    const sections = { explanation: '理解題目', hint: `提示 ${hintIndex + 1}`, solution: '解答' };
    const url = buildIssueUrl({
      repo: this.settings.github_repo_for_issues,
      slug: this.slug,
      titleZh: m.title_zh,
      titleEn: m.title_en || this.fallbackTitle,
      missing: phase === 'missing',
      section: phase === 'ready' ? sections[view] || '' : '',
      version: this.version
    });
    this._call(() => this.api.openUrl(url));
  }

  async _copyCode(button) {
    const pre = button.closest('.code-block')?.querySelector('pre');
    const label = button.querySelector('span');
    if (!pre || !label) return;
    try {
      await navigator.clipboard.writeText(pre.textContent);
      label.textContent = '已複製';
      button.classList.add('ok');
    } catch {
      label.textContent = '複製失敗';
    }
    setTimeout(() => {
      if (!label.isConnected) return;
      label.textContent = '複製';
      button.classList.remove('ok');
    }, 1600);
  }
}
