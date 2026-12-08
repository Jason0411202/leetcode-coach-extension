/**
 * LeetCode Coach on leetcode.com: a floating launcher button and a movable,
 * resizable panel that hosts the review card for the current problem.
 *
 * Loaded by loader.js through a dynamic import, so it runs in the content
 * script's isolated world (chrome.* APIs available; page scripts cannot
 * reach our variables). Everything renders inside our own Shadow DOM.
 *
 * LeetCode is a single-page app: the content script is injected on every
 * leetcode.com page and follows client-side navigation, showing the launcher
 * only on /problems/<slug>/… pages.
 */
import { ReviewCard } from '../components/review-card.js';
import { ICONS } from '../components/icons.js';
import { PANEL_CSS } from './panel.css.js';
import { createBridgeApi, runtimeAlive } from './bridge.js';
import {
  clampGeometry,
  clampLauncherBottom,
  defaultGeometry,
  isGeometry,
  moveGeometry,
  resizeGeometry
} from './geometry.js';
import { getProblem, getSettings, getUiState, normalizeSettings, updateUiState } from '../lib/storage.js';
import { isDue } from '../lib/scheduler.js';
import { isValidSlug } from '../lib/util.js';

const HOST_ID = 'leetcode-coach-root';
const POLL_MS = 400;
const SLUG_RE = /^\/problems\/([a-z0-9][a-z0-9-]*)(?:\/|$)/;
const RESIZE_DIRS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
const LOG = '[LeetCode Coach]';

export function extractSlug(pathname) {
  const m = SLUG_RE.exec(pathname || '');
  return m && isValidSlug(m[1]) ? m[1] : null;
}

/** "1. Two Sum - LeetCode" → "Two Sum", but only if it belongs to `slug`
 *  (after client-side navigation the old title can linger for a moment). */
export function titleFromDocument(title, slug) {
  const clean = String(title || '')
    .replace(/\s*[-|·]\s*LeetCode\s*$/i, '')
    .replace(/^\s*\d+\.\s*/, '')
    .trim();
  const asSlug = clean.toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/[\s-]+/g, '-');
  return clean && asSlug === slug ? clean : '';
}

/** LeetCode's own theme: <html class="dark"> / "light", or color-scheme. */
export function detectPageTheme(doc = document) {
  const html = doc.documentElement;
  if (!html) return null;
  if (html.classList.contains('dark') || html.dataset.theme === 'dark') return 'dark';
  if (html.classList.contains('light') || html.dataset.theme === 'light') return 'light';
  const scheme = html.style.colorScheme || '';
  if (/\bdark\b/.test(scheme) && !/\blight\b/.test(scheme)) return 'dark';
  if (/\blight\b/.test(scheme) && !/\bdark\b/.test(scheme)) return 'light';
  return null;
}

function extensionVersion() {
  try {
    return chrome.runtime.getManifest().version;
  } catch {
    return '';
  }
}

function viewport() {
  return {
    vw: document.documentElement.clientWidth || window.innerWidth,
    vh: document.documentElement.clientHeight || window.innerHeight
  };
}

class CoachPanel {
  constructor() {
    this.api = createBridgeApi();
    this.settings = normalizeSettings({});
    this.slug = null;
    this.record = null;
    this.isOpen = false;
    this.card = null;
    this.cardSlug = null;
    this.geometry = null; // user-chosen geometry (null = default placement)
    this.current = null; // geometry currently applied
    this.launcherBottom = null;
    this.dead = false;
    this.suppressClick = false;
    this.host = null;
    this.chromeCleanups = [];
  }

  async init() {
    try {
      const [settings, ui] = await Promise.all([getSettings(), getUiState()]);
      this.settings = settings;
      if (isGeometry(ui.panel)) this.geometry = ui.panel;
      if (typeof ui.launcher_bottom === 'number') this.launcherBottom = ui.launcher_bottom;
    } catch (err) {
      if (!runtimeAlive()) return;
      console.warn(LOG, 'could not read settings', err);
    }

    const onStorage = (changes, area) => this.onStorageChanged(changes, area);
    chrome.storage.onChanged.addListener(onStorage);
    this.chromeCleanups.push(() => chrome.storage.onChanged.removeListener(onStorage));

    const onMessage = (msg, sender, sendResponse) => {
      if (sender?.id !== chrome.runtime.id || msg?.type !== 'toggle-panel') return false;
      sendResponse({ ok: this.toggle() });
      return false;
    };
    chrome.runtime.onMessage.addListener(onMessage);
    this.chromeCleanups.push(() => chrome.runtime.onMessage.removeListener(onMessage));

    // Page-level listeners need no extension APIs and keep running even
    // after the extension context is invalidated (see die()).
    const check = () => this.tick();
    window.addEventListener('popstate', check);
    globalThis.navigation?.addEventListener?.('navigatesuccess', check);
    setInterval(check, POLL_MS);

    let resizeFrame = 0;
    window.addEventListener('resize', () => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => this.layout());
    });

    this.mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onTheme = () => this.applyTheme();
    this.mql.addEventListener('change', onTheme);
    new MutationObserver(onTheme).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme']
    });

    this.tick();
  }

  // -------------------------------------------------------------- lifecycle

  tick() {
    if (!this.dead && !runtimeAlive()) this.die();
    const slug = extractSlug(location.pathname);
    if (slug !== this.slug) this.onSlugChange(slug);
    if (this.slug && this.host && !this.host.isConnected) this.attachHost();
  }

  onSlugChange(slug) {
    this.slug = slug;
    this.record = null;
    if (!slug) {
      if (this.host) this.host.style.display = 'none';
      return;
    }
    this.ensureHost();
    this.host.style.display = '';
    this.updateLauncher();
    this.refreshStatus();
    if (this.isOpen) {
      if (this.cardSlug !== slug) this.mountCard();
      this.layout();
    } else if (this.card && this.cardSlug !== slug) {
      this.unmountCard();
    }
  }

  /** The extension was reloaded or updated: this copy of the script is
   *  orphaned. Drop the extension listeners but keep the UI, so the panel can
   *  explain that the page needs a reload (the card shows that notice). */
  die() {
    this.dead = true;
    for (const fn of this.chromeCleanups.splice(0)) {
      try {
        fn();
      } catch {
        /* the APIs may already be gone */
      }
    }
  }

  // --------------------------------------------------------------------- DOM

  ensureHost() {
    if (this.host) return;
    const host = document.createElement('div');
    host.id = HOST_ID;
    host.style.cssText = 'all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 999999;';
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `<style>${PANEL_CSS}</style>
      <div class="root">
        <section class="panel" role="dialog" aria-label="LeetCode Coach" hidden>
          <div class="card-host"></div>
          ${RESIZE_DIRS.map(d => `<div class="rz rz-${d}" data-dir="${d}" aria-hidden="true"></div>`).join('')}
          <div class="grip" aria-hidden="true"></div>
        </section>
        <button type="button" class="launcher" aria-expanded="false" aria-label="開啟 LeetCode Coach" title="LeetCode Coach">
          <span class="ic-open">${ICONS.logo}</span><span class="ic-close">${ICONS.close}</span>
          <span class="dot" data-status="none"></span>
        </button>
      </div>`;
    this.host = host;
    this.root = shadow.querySelector('.root');
    this.panel = shadow.querySelector('.panel');
    this.cardHost = shadow.querySelector('.card-host');
    this.launcher = shadow.querySelector('.launcher');
    this.dot = shadow.querySelector('.dot');

    this.launcher.addEventListener('click', e => this.onLauncherClick(e));
    this.launcher.addEventListener('pointerdown', e => this.onLauncherPointerDown(e));
    for (const handle of shadow.querySelectorAll('.rz')) {
      handle.addEventListener('pointerdown', e => this.startResize(e, handle.dataset.dir));
    }
    this.applyTheme();
    this.applyLauncherPosition();
    this.attachHost();
  }

  attachHost() {
    (document.body || document.documentElement).append(this.host);
  }

  applyTheme() {
    if (!this.root) return;
    const theme = this.resolveTheme();
    this.root.dataset.theme = theme;
    this.card?.setTheme(theme);
  }

  resolveTheme() {
    const pref = this.settings.theme;
    if (pref === 'light' || pref === 'dark') return pref;
    return detectPageTheme() ?? (this.mql?.matches ? 'dark' : 'light');
  }

  updateLauncher() {
    if (!this.launcher) return;
    this.launcher.hidden = !this.settings.show_launcher && !this.isOpen;
    this.launcher.setAttribute('aria-expanded', String(this.isOpen));
    const status = !this.record ? 'none' : isDue(this.record) ? 'due' : 'tracked';
    this.dot.dataset.status = status;
    const note = status === 'due' ? '這題今天要複習' : status === 'tracked' ? '這題已在複習排程中' : '';
    const label = this.isOpen ? '收起 LeetCode Coach' : `開啟 LeetCode Coach${note ? `（${note}）` : ''}`;
    this.launcher.setAttribute('aria-label', label);
    this.launcher.title = this.isOpen ? '收起 LeetCode Coach' : `LeetCode Coach${note ? ` — ${note}` : ''}`;
  }

  async refreshStatus() {
    const slug = this.slug;
    if (!slug || this.dead) return;
    try {
      const record = await getProblem(slug);
      if (slug !== this.slug) return;
      this.record = record;
      this.updateLauncher();
    } catch {
      /* invalidated context: handled by tick() */
    }
  }

  // ------------------------------------------------------------- open/close

  toggle() {
    if (!this.slug) return false;
    if (this.isOpen) this.close();
    else this.open();
    return true;
  }

  open() {
    if (!this.slug) return;
    this.ensureHost();
    this.isOpen = true;
    if (!this.card || this.cardSlug !== this.slug) this.mountCard();
    this.panel.hidden = false;
    this.layout();
    this.updateLauncher();
    requestAnimationFrame(() => this.card?.focus());
  }

  close() {
    if (!this.isOpen) return;
    const hadFocus = this.host?.matches(':focus-within');
    this.isOpen = false;
    this.panel.hidden = true;
    // A finished card has nothing left to show: start fresh next time.
    if (this.card?.isDone) this.unmountCard();
    this.updateLauncher();
    if (hadFocus && !this.launcher.hidden) this.launcher.focus({ preventScroll: true });
  }

  mountCard() {
    this.unmountCard();
    const slug = this.slug;
    this.cardSlug = slug;
    this.card = new ReviewCard(this.cardHost, {
      slug,
      context: 'leetcode',
      api: this.api,
      settings: this.settings,
      fallbackTitle: titleFromDocument(document.title, slug),
      theme: this.resolveTheme(),
      version: extensionVersion(),
      callbacks: {
        onClose: () => this.close(),
        onSubmitted: ({ record }) => {
          if (slug !== this.slug) return;
          this.record = record;
          this.updateLauncher();
        },
        onUndo: () => this.refreshStatus(),
        onHeaderPointerDown: e => this.startDrag(e),
        onHeaderDoubleClick: () => this.resetGeometry()
      }
    });
  }

  unmountCard() {
    this.card?.destroy();
    this.card = null;
    this.cardSlug = null;
  }

  // --------------------------------------------------------------- geometry

  layout() {
    if (this.host) this.applyLauncherPosition();
    if (!this.isOpen || !this.panel) return;
    const { vw, vh } = viewport();
    const g = this.geometry ? clampGeometry(this.geometry, vw, vh) : defaultGeometry(vw, vh);
    this.setPanelRect(g);
  }

  setPanelRect(g) {
    this.current = g;
    const s = this.panel.style;
    s.left = `${g.left}px`;
    s.top = `${g.top}px`;
    s.width = `${g.width}px`;
    s.height = `${g.height}px`;
  }

  resetGeometry() {
    this.geometry = null;
    this.layout();
    this.persist({ panel: null });
  }

  startDrag(event) {
    if (!this.current) return;
    event.preventDefault();
    const start = this.current;
    this.track(event, this.panel, (dx, dy) => {
      const { vw, vh } = viewport();
      this.setPanelRect(moveGeometry(start, dx, dy, vw, vh));
    }, () => this.saveGeometry());
  }

  startResize(event, dir) {
    if (event.button !== 0 || !this.current) return;
    event.preventDefault();
    const start = this.current;
    this.track(event, event.currentTarget, (dx, dy) => {
      const { vw, vh } = viewport();
      this.setPanelRect(resizeGeometry(start, dir, dx, dy, vw, vh));
    }, () => this.saveGeometry());
  }

  saveGeometry() {
    if (!this.current) return;
    this.geometry = { ...this.current };
    this.persist({ panel: this.geometry });
  }

  /** Follow one pointer until it is released, using pointer capture so the
   *  drag keeps working over iframes and outside the panel. */
  track(event, element, onMove, onEnd) {
    const id = event.pointerId;
    const x0 = event.clientX;
    const y0 = event.clientY;
    let moved = false;
    let finished = false;
    this.panel.classList.add('busy');
    try {
      element.setPointerCapture(id);
    } catch {
      /* pointer already released */
    }
    const move = e => {
      if (e.pointerId !== id) return;
      moved = true;
      onMove(e.clientX - x0, e.clientY - y0);
    };
    const end = e => {
      if (e.pointerId !== id || finished) return;
      finished = true;
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerup', end);
      element.removeEventListener('pointercancel', end);
      element.removeEventListener('lostpointercapture', end);
      this.panel.classList.remove('busy');
      if (moved) onEnd();
    };
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
    element.addEventListener('lostpointercapture', end);
  }

  // --------------------------------------------------------------- launcher

  applyLauncherPosition() {
    const { vh } = viewport();
    this.launcher.style.setProperty('--launcher-bottom', `${clampLauncherBottom(this.launcherBottom, vh)}px`);
  }

  onLauncherClick(event) {
    if (this.suppressClick) {
      this.suppressClick = false;
      event.preventDefault();
      return;
    }
    this.toggle();
  }

  /** The launcher can be dragged up and down along the right edge. */
  onLauncherPointerDown(event) {
    if (event.button !== 0) return;
    const { vh } = viewport();
    const startBottom = clampLauncherBottom(this.launcherBottom, vh);
    const y0 = event.clientY;
    const id = event.pointerId;
    const el = this.launcher;
    let dragging = false;
    this.suppressClick = false;
    try {
      el.setPointerCapture(id);
    } catch {
      /* ignore */
    }
    const move = e => {
      if (e.pointerId !== id) return;
      const dy = e.clientY - y0;
      if (!dragging && Math.abs(dy) < 5) return;
      dragging = true;
      el.classList.add('dragging');
      this.launcherBottom = clampLauncherBottom(startBottom - dy, viewport().vh);
      this.applyLauncherPosition();
    };
    const end = e => {
      if (e.pointerId !== id) return;
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      el.classList.remove('dragging');
      if (dragging) {
        this.suppressClick = true;
        this.persist({ launcher_bottom: this.launcherBottom });
      }
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  // ------------------------------------------------------------ storage sync

  onStorageChanged(changes, area) {
    if (area !== 'local' || this.dead) return;
    if (changes.settings) {
      this.settings = normalizeSettings(changes.settings.newValue);
      this.card?.updateSettings(this.settings);
      this.applyTheme();
      this.updateLauncher();
    }
    if (changes.problems && this.slug) {
      const all = changes.problems.newValue;
      this.record = all && typeof all === 'object' ? all[this.slug] ?? null : null;
      this.updateLauncher();
      this.card?.updateRecord(this.record);
    }
  }

  persist(patch) {
    if (this.dead || !runtimeAlive()) return;
    updateUiState(patch).catch(() => {});
  }
}

let instance = null;

export function start() {
  if (instance) return instance;
  instance = new CoachPanel();
  instance.init().catch(err => console.warn(LOG, err));
  return instance;
}
