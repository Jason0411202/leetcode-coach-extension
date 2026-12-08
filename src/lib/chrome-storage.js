/**
 * Low-level access to chrome.storage.local plus a cross-context write lock.
 *
 * Extension pages and the service worker share the extension origin, so the
 * Web Locks API serialises their read-modify-write cycles (without it, a
 * rating submitted from the review page and one from a LeetCode tab at the
 * same moment could overwrite each other). Content scripts run in the page's
 * origin, so they must route writes through the service worker instead.
 *
 * Web Locks are not re-entrant: never call a locked function from inside
 * another lock with the same name.
 */

export function storageArea() {
  const area = globalThis.chrome?.storage?.local;
  if (!area) throw new Error('chrome.storage.local is not available');
  return area;
}

export async function getKey(key) {
  const obj = await storageArea().get(key);
  return obj?.[key];
}

export async function getKeys(keys) {
  return (await storageArea().get(keys)) || {};
}

export async function setKey(key, value) {
  await storageArea().set({ [key]: value });
}

export async function setKeys(items) {
  await storageArea().set(items);
}

export async function removeKeys(keys) {
  if (keys.length) await storageArea().remove(keys);
}

export const STORAGE_LOCK = 'leetcode-coach:storage';

export async function withLock(fn, name = STORAGE_LOCK) {
  const locks = globalThis.navigator?.locks;
  if (locks?.request) return locks.request(name, () => fn());
  return fn();
}
