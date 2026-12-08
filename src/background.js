/**
 * Service worker (MV3, ES module).
 *
 *  - Keeps the toolbar badge in sync with today's review count: on every
 *    data change, hourly, and right after local midnight (when new reviews
 *    become due).
 *  - Serves the content script on leetcode.com, which must not write
 *    storage itself (see src/content/bridge.js): content fetches, rating
 *    writes, undo, and opening extension pages.
 *  - Routes the "toggle panel" keyboard shortcut to the active tab.
 */
import { getAllProblems, getSettings, migrate, restoreProblem, submitRating } from './lib/storage.js';
import { countTodayQueue } from './lib/scheduler.js';
import { fetchProblem } from './lib/content-fetcher.js';
import { msUntilNextLocalMidnight } from './lib/dates.js';
import { extensionPageUrl } from './lib/api-direct.js';
import { isValidSlug } from './lib/util.js';

const ALARM_REFRESH = 'lcc-refresh';
const ALARM_MIDNIGHT = 'lcc-midnight';
const LEGACY_ALARM = 'lcc-daily-update';
const BADGE_COLOR = '#3366d6';
const LOG = '[LeetCode Coach]';

// ---------------------------------------------------------------- lifecycle

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await safely('migrate', migrate);
  await chrome.alarms.clear(LEGACY_ALARM);
  await ensureAlarms();
  await updateBadge();
  if (reason === 'install') {
    chrome.tabs.create({ url: extensionPageUrl('dashboard', 'welcome=1') });
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await safely('migrate', migrate);
  await ensureAlarms();
  await updateBadge();
});

async function ensureAlarms() {
  if (!(await chrome.alarms.get(ALARM_REFRESH))) {
    await chrome.alarms.create(ALARM_REFRESH, { periodInMinutes: 60 });
  }
  await scheduleMidnight();
}

function scheduleMidnight() {
  return chrome.alarms.create(ALARM_MIDNIGHT, { when: Date.now() + msUntilNextLocalMidnight() });
}

chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name === ALARM_MIDNIGHT) {
    await scheduleMidnight();
    await updateBadge();
  } else if (alarm.name === ALARM_REFRESH) {
    await updateBadge();
  }
});

// -------------------------------------------------------------------- badge

let badgeTimer = null;

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !(changes.problems || changes.settings)) return;
  clearTimeout(badgeTimer);
  badgeTimer = setTimeout(updateBadge, 250);
});

export async function updateBadge() {
  try {
    const [problems, settings] = await Promise.all([getAllProblems(), getSettings()]);
    const count = countTodayQueue(problems, settings.daily_review_cap);
    const tracked = Object.keys(problems).length;
    let title = 'LeetCode Coach';
    if (count) title += `：今天有 ${count} 題要複習`;
    else if (tracked) title += '：今天的複習都完成了 🎉';
    await Promise.all([
      chrome.action.setBadgeText({ text: count ? String(count) : '' }),
      chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR }),
      chrome.action.setBadgeTextColor({ color: '#ffffff' }),
      chrome.action.setTitle({ title })
    ]);
    return count;
  } catch (err) {
    console.warn(LOG, 'badge update failed', err);
    return null;
  }
}

// ----------------------------------------------------------------- messages

const QUERY_RE = /^[\w=&,.%-]{0,2000}$/;

function cleanQuery(query) {
  const q = String(query ?? '').replace(/^\?/, '');
  return QUERY_RE.test(q) ? q : '';
}

function requireSlug(slug) {
  if (!isValidSlug(slug)) throw new Error('無效的題目代號');
  return slug;
}

const HANDLERS = {
  'get-settings': () => getSettings(),

  async 'get-problem-content'({ slug, force }) {
    const settings = await getSettings();
    return fetchProblem(requireSlug(slug), settings.content_repo_url, { force: force === true });
  },

  'submit-rating': ({ slug, rating, meta }) => submitRating(requireSlug(slug), rating, meta),

  'restore-record': ({ slug, record, expected_at: expectedAt }) =>
    restoreProblem(requireSlug(slug), record ?? null,
      typeof expectedAt === 'string' || expectedAt === null ? { expectedAt } : {}),

  async 'open-extension-page'({ page, query }, sender) {
    const tab = sender.tab;
    await chrome.tabs.create({
      url: extensionPageUrl(page, cleanQuery(query)),
      ...(tab ? { index: tab.index + 1, windowId: tab.windowId, openerTabId: tab.id } : {})
    });
    return true;
  },

  'update-badge': () => updateBadge()
};

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  const handler = Object.hasOwn(HANDLERS, msg?.type) ? HANDLERS[msg.type] : null;
  if (!handler) return false;
  Promise.resolve()
    .then(() => handler(msg, sender))
    .then(
      data => sendResponse({ ok: true, data: data ?? null }),
      err => {
        console.warn(LOG, `"${msg.type}" failed`, err);
        sendResponse({ ok: false, error: err?.message || String(err), code: err?.code });
      }
    );
  return true; // respond asynchronously
});

// ----------------------------------------------------------------- commands

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'toggle-panel') return;
  const target = tab?.id != null ? tab : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (target?.id == null) return;
  try {
    await chrome.tabs.sendMessage(target.id, { type: 'toggle-panel' });
  } catch {
    // Not a LeetCode tab (no content script): nothing to toggle.
  }
});

async function safely(label, fn) {
  try {
    return await fn();
  } catch (err) {
    console.warn(LOG, `${label} failed`, err);
    return undefined;
  }
}
