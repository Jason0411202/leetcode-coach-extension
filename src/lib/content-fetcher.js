/**
 * Fetch problem JSON and manifest.json from the content repo, with a bounded
 * cache in chrome.storage.local.
 *
 * Cache policy:
 *   - problem content: 24 h. The content repo documents this TTL as a safety
 *     net — a bad auto-generated push reaches most users only after it has had
 *     a day to be reverted — so keep the two repos in step if you change it.
 *   - "not found" results: 30 min, so that today's new problem shows up soon
 *     after the content repo publishes it.
 *   - manifest: 1 h.
 *   - on network errors a stale copy is served when one exists.
 *   - at most MAX_CACHED_PROBLEMS entries; the oldest are evicted.
 * Entries are keyed by a hash of the repo URL, so switching repos never
 * serves the old repo's content.
 *
 * Runs in the service worker and extension pages (both have host access).
 * Content scripts ask the service worker instead (see background.js).
 */
import { getKey, setKeys, removeKeys, storageArea, withLock } from './chrome-storage.js';
import { isPlainObject, isValidSlug } from './util.js';

export const PROBLEM_TTL_MS = 24 * 60 * 60 * 1000;
export const MISSING_TTL_MS = 30 * 60 * 1000;
export const MANIFEST_TTL_MS = 60 * 60 * 1000;
export const MAX_CACHED_PROBLEMS = 80;
/** A stalled request must not leave the card loading forever. */
export const FETCH_TIMEOUT_MS = 12 * 1000;

const PREFIX = 'cc:';
const INDEX_KEY = 'cc:index';
const CACHE_LOCK = 'leetcode-coach:content-cache';

export class ContentFetchError extends Error {
  constructor(kind, detail) {
    const messages = {
      network: '無法連線到內容來源，請檢查網路連線',
      timeout: '內容來源太久沒有回應，請稍後再試',
      http: `內容來源回應錯誤（HTTP ${detail}）`,
      parse: '內容格式錯誤，無法解析',
      invalid: '內容缺少必要欄位'
    };
    super(messages[kind] || '無法載入內容');
    this.name = 'ContentFetchError';
    this.code = `content-${kind}`;
    this.detail = detail;
  }
}

/** Short stable id for a repo URL (djb2). */
export function repoId(url) {
  let h = 5381;
  for (const ch of String(url).replace(/\/+$/, '')) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0;
  return h.toString(36);
}

export function joinUrl(base, path) {
  return `${String(base).replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

export function isValidProblem(data) {
  return isPlainObject(data) &&
    isPlainObject(data.metadata) &&
    typeof data.explanation_html === 'string' &&
    Array.isArray(data.hints_html) &&
    data.hints_html.every(h => typeof h === 'string') &&
    typeof data.solution_html === 'string';
}

export function isValidManifest(data) {
  return isPlainObject(data) && Array.isArray(data.problems);
}

async function writeCache(key, data) {
  await withLock(async () => {
    const now = Date.now();
    const index = { ...((await getKey(INDEX_KEY)) || {}), [key]: now };
    const entries = Object.entries(index).sort((a, b) => b[1] - a[1]);
    const evicted = entries.slice(MAX_CACHED_PROBLEMS).map(([k]) => k);
    for (const k of evicted) delete index[k];
    await setKeys({ [key]: { data, fetched_at: now }, [INDEX_KEY]: index });
    await removeKeys(evicted);
  }, CACHE_LOCK);
}

async function request(url, fetchImpl) {
  try {
    return await fetchImpl(url, { cache: 'no-cache', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch (err) {
    throw new ContentFetchError(err?.name === 'TimeoutError' ? 'timeout' : 'network', err?.message);
  }
}

/**
 * @param {string} slug
 * @param {string} repoUrl  base URL, e.g. https://raw.githubusercontent.com/USER/repo/main
 * @param {{force?: boolean, fetchImpl?: typeof fetch}} [options]
 * @returns {Promise<{problem: object|null, missing: boolean, source: 'cache'|'network'|'stale'}>}
 */
export async function fetchProblem(slug, repoUrl, { force = false, fetchImpl = globalThis.fetch } = {}) {
  if (!isValidSlug(slug)) throw new Error(`Invalid problem slug: ${slug}`);
  const key = `${PREFIX}p:${repoId(repoUrl)}:${slug}`;
  const cached = await getKey(key);
  const age = cached ? Date.now() - cached.fetched_at : Infinity;
  if (!force && cached && age < (cached.data ? PROBLEM_TTL_MS : MISSING_TTL_MS)) {
    return { problem: cached.data, missing: !cached.data, source: 'cache' };
  }
  const stale = cached?.data ? { problem: cached.data, missing: false, source: 'stale' } : null;

  let res;
  try {
    res = await request(joinUrl(repoUrl, `problems/${slug}.json`), fetchImpl);
  } catch (err) {
    if (stale) return stale;
    throw err;
  }
  if (res.status === 404) {
    await writeCache(key, null);
    return { problem: null, missing: true, source: 'network' };
  }
  if (!res.ok) {
    if (stale) return stale;
    throw new ContentFetchError('http', res.status);
  }
  let data;
  try {
    data = await res.json();
  } catch {
    if (stale) return stale;
    throw new ContentFetchError('parse');
  }
  if (!isValidProblem(data)) {
    if (stale) return stale;
    throw new ContentFetchError('invalid');
  }
  await writeCache(key, data);
  return { problem: data, missing: false, source: 'network' };
}

/**
 * @returns {Promise<{schema_version?:number, updated_at?:string, problems: Array<object>}>}
 */
export async function fetchManifest(repoUrl, { force = false, fetchImpl = globalThis.fetch } = {}) {
  const key = `${PREFIX}m:${repoId(repoUrl)}`;
  const cached = await getKey(key);
  if (!force && cached?.data && Date.now() - cached.fetched_at < MANIFEST_TTL_MS) return cached.data;

  try {
    const res = await request(joinUrl(repoUrl, 'manifest.json'), fetchImpl);
    if (!res.ok) throw new ContentFetchError('http', res.status);
    let data;
    try {
      data = await res.json();
    } catch {
      throw new ContentFetchError('parse');
    }
    if (!isValidManifest(data)) throw new ContentFetchError('invalid');
    await setKeys({ [key]: { data, fetched_at: Date.now() } });
    return data;
  } catch (err) {
    if (cached?.data) return cached.data;
    throw err;
  }
}

/** Drop every cached content entry (Settings → 清除內容快取). */
export async function clearContentCache() {
  const all = (await storageArea().get(null)) || {};
  await removeKeys(Object.keys(all).filter(k => k.startsWith(PREFIX) || k.startsWith('cache_')));
}
