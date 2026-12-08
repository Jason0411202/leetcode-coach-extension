/**
 * Card data API for extension pages, which can use storage and fetch
 * directly. The content script implements the same interface by messaging
 * the service worker (src/content/bridge.js).
 */
import { getProblem, getSettings, restoreProblem, submitRating } from './storage.js';
import { fetchProblem } from './content-fetcher.js';

const PAGES = Object.freeze({
  dashboard: 'src/dashboard/dashboard.html',
  review: 'src/dashboard/review-mode.html',
  problems: 'src/dashboard/all-problems.html',
  settings: 'src/dashboard/settings.html'
});

export function extensionPageUrl(page, query = '') {
  const path = PAGES[page];
  if (!path) throw new Error(`Unknown page: ${page}`);
  const qs = query ? `?${String(query).replace(/^\?/, '')}` : '';
  return chrome.runtime.getURL(path) + qs;
}

export function createDirectApi() {
  return {
    async getProblemContent(slug) {
      const settings = await getSettings();
      return fetchProblem(slug, settings.content_repo_url);
    },
    getRecord: slug => getProblem(slug),
    submitRating: (slug, rating, meta) => submitRating(slug, rating, meta),
    restoreRecord: (slug, record, options) => restoreProblem(slug, record, options),
    openUrl(url) {
      chrome.tabs.create({ url });
    },
    openExtensionPage(page, query) {
      chrome.tabs.create({ url: extensionPageUrl(page, query) });
    }
  };
}
