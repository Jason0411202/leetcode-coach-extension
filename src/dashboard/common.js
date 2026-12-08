/**
 * Helpers shared by the extension pages: theme, navigation, toasts and
 * dialogs (in place of the native alert/confirm boxes).
 */
import { getSettings } from '../lib/storage.js';
import { extensionPageUrl } from '../lib/api-direct.js';
import { DIFFICULTIES, difficultyLabel, escapeHtml, slugToTitle } from '../lib/util.js';

export { difficultyLabel, escapeHtml };

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export const isPopup = () => document.body.dataset.mode === 'popup';

// ------------------------------------------------------------------- theme

const THEME_CACHE_KEY = 'lcc-theme';
let themePref = 'auto';
let themeQuery = null;

/** 'auto' follows the OS; the choice is cached for theme-init.js. */
export function applyTheme(pref) {
  themePref = pref === 'light' || pref === 'dark' ? pref : 'auto';
  try {
    localStorage.setItem(THEME_CACHE_KEY, themePref);
  } catch {
    /* ignore */
  }
  if (!themeQuery) {
    themeQuery = matchMedia('(prefers-color-scheme: dark)');
    themeQuery.addEventListener('change', () => applyTheme(themePref));
  }
  const dark = themePref === 'dark' || (themePref === 'auto' && themeQuery.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

/** Common page start-up: applies the theme and follows setting changes. */
export async function initPage() {
  const settings = await getSettings();
  applyTheme(settings.theme);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) applyTheme(changes.settings.newValue?.theme);
  });
  return settings;
}

/**
 * Run `callback` (debounced) whenever one of `keys` changes in storage —
 * e.g. a rating submitted on LeetCode while this page is open.
 */
export function onStorageChange(keys, callback, wait = 150) {
  let timer = null;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !keys.some(k => k in changes)) return;
    clearTimeout(timer);
    timer = setTimeout(callback, wait);
  });
}

// -------------------------------------------------------------- navigation

export function pageUrl(page, query = '') {
  return extensionPageUrl(page, query);
}

/** Navigate to an extension page: same tab on full pages, new tab from the popup. */
export function goTo(page, query = '', { newTab = isPopup() } = {}) {
  const url = pageUrl(page, query);
  if (newTab) {
    chrome.tabs.create({ url });
    if (isPopup()) window.close();
  } else {
    location.href = url;
  }
}

export function openExternal(url) {
  chrome.tabs.create({ url });
  if (isPopup()) window.close();
}

// ------------------------------------------------------------------ toasts

/**
 * Small notification at the bottom of the page.
 * @param {string} message
 * @param {{type?: 'info'|'error', action?: {label: string, onClick: Function}, duration?: number}} [options]
 * @returns {() => void} dismiss
 */
export function toast(message, { type = 'info', action = null, duration = 3200 } = {}) {
  let stack = $('.toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'toast-stack';
    stack.setAttribute('role', 'status');
    stack.setAttribute('aria-live', 'polite');
    document.body.append(stack);
  }
  while (stack.children.length >= 3) stack.firstElementChild.remove();

  const el = document.createElement('div');
  el.className = type === 'error' ? 'toast error' : 'toast';
  const text = document.createElement('span');
  text.textContent = message;
  el.append(text);

  let timer = null;
  const dismiss = () => {
    clearTimeout(timer);
    el.remove();
  };
  if (action) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      dismiss();
      action.onClick();
    });
    el.append(btn);
  }
  stack.append(el);
  const ms = action ? Math.max(duration, 6000) : type === 'error' ? Math.max(duration, 5000) : duration;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(dismiss, ms);
  };
  el.addEventListener('mouseenter', () => clearTimeout(timer));
  el.addEventListener('mouseleave', arm);
  arm();
  return dismiss;
}

// ----------------------------------------------------------------- dialogs

/**
 * Modal dialog built on <dialog>. Resolves with the chosen button's value
 * ('' when dismissed with Esc).
 * @param {{title: string, message?: string, content?: Node|null,
 *          buttons: Array<{value: string, label: string, kind?: 'primary'|'danger'|'ghost', autofocus?: boolean}>}} options
 */
export function openDialog({ title, message = '', content = null, buttons }) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'lcc-dialog';
    dialog.innerHTML = `
      <form method="dialog">
        <div class="dialog-body">
          <h2></h2>
          ${message ? '<p></p>' : ''}
          <div class="extra" hidden></div>
        </div>
        <div class="dialog-actions"></div>
      </form>`;
    $('h2', dialog).textContent = title;
    if (message) $('p', dialog).textContent = message;
    if (content) {
      const extra = $('.extra', dialog);
      extra.hidden = false;
      extra.append(content);
    }
    const actions = $('.dialog-actions', dialog);
    for (const b of buttons) {
      const btn = document.createElement('button');
      btn.className = `btn${b.kind === 'primary' ? ' btn-primary' : b.kind === 'danger' ? ' btn-danger solid' : b.kind === 'ghost' ? ' btn-ghost' : ''}`;
      btn.value = b.value;
      btn.textContent = b.label;
      if (b.autofocus) btn.autofocus = true;
      actions.append(btn);
    }
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue || '');
      dialog.remove();
    });
    // Click on the backdrop = cancel.
    dialog.addEventListener('click', e => {
      if (e.target === dialog) dialog.close('');
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

/** Yes/no confirmation. Destructive actions focus "cancel" by default. */
export async function confirmDialog({ title, message = '', confirmText = '確定', cancelText = '取消', danger = false, content = null }) {
  const value = await openDialog({
    title,
    message,
    content,
    buttons: [
      { value: 'cancel', label: cancelText, autofocus: danger },
      { value: 'ok', label: confirmText, kind: danger ? 'danger' : 'primary', autofocus: !danger }
    ]
  });
  return value === 'ok';
}

// ----------------------------------------------------------------- display

export function problemTitle(info, slug) {
  return info?.title_zh || info?.title_en || slugToTitle(slug);
}

export function difficultyBadge(difficulty) {
  return DIFFICULTIES.includes(difficulty)
    ? `<span class="badge diff-${difficulty}">${difficultyLabel(difficulty)}</span>`
    : '';
}
