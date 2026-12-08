/**
 * Card data API for the content script on leetcode.com.
 *
 * Reads come straight from chrome.storage.local. Writes and network fetches
 * go through the service worker: its storage lock (Web Locks) is scoped to
 * the extension's origin, which a content script running on leetcode.com
 * cannot join.
 *
 * Implements the same interface as src/lib/api-direct.js.
 */
import { getProblem } from '../lib/storage.js';

export class ContextInvalidatedError extends Error {
  constructor() {
    super('擴充功能已重新載入，請重新整理頁面');
    this.name = 'ContextInvalidatedError';
    this.code = 'context-invalidated';
  }
}

/** False once the extension has been reloaded, updated or removed. */
export function runtimeAlive() {
  try {
    return Boolean(globalThis.chrome?.runtime?.id);
  } catch {
    return false;
  }
}

export function isContextInvalidated(err) {
  return err?.code === 'context-invalidated' || /context invalidated/i.test(String(err?.message ?? err ?? ''));
}

function wrap(err) {
  return isContextInvalidated(err) || !runtimeAlive() ? new ContextInvalidatedError() : err;
}

/** Send a message to the service worker and unwrap `{ok, data}` replies. */
export async function send(type, payload = {}) {
  if (!runtimeAlive()) throw new ContextInvalidatedError();
  let res;
  try {
    res = await chrome.runtime.sendMessage({ ...payload, type });
  } catch (err) {
    throw wrap(err);
  }
  if (!res || typeof res !== 'object') throw new Error('擴充功能沒有回應，請稍後再試');
  if (!res.ok) {
    const err = new Error(res.error || '發生未知錯誤');
    if (res.code) err.code = res.code;
    throw err;
  }
  return res.data;
}

export function createBridgeApi() {
  return {
    getProblemContent: (slug, { force = false } = {}) => send('get-problem-content', { slug, force }),
    async getRecord(slug) {
      if (!runtimeAlive()) throw new ContextInvalidatedError();
      try {
        return await getProblem(slug);
      } catch (err) {
        throw wrap(err);
      }
    },
    submitRating: (slug, rating, meta) => send('submit-rating', { slug, rating, meta }),
    restoreRecord: (slug, record, { expectedAt } = {}) => send('restore-record', { slug, record, expected_at: expectedAt }),
    openUrl(url) {
      window.open(url, '_blank', 'noopener,noreferrer');
    },
    openExtensionPage: (page, query = '') => send('open-extension-page', { page, query })
  };
}
