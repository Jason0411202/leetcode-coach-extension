/**
 * Minimal in-memory chrome.storage.local (+ runtime) for node tests.
 * Values are structured-cloned on the way in and out, like the real API.
 */
export function installChromeMock(initial = {}) {
  let data = structuredClone(initial);
  const area = {
    async get(keys) {
      if (keys == null) return structuredClone(data);
      const isDefaults = typeof keys === 'object' && !Array.isArray(keys);
      const list = typeof keys === 'string' ? [keys] : isDefaults ? Object.keys(keys) : keys;
      const out = {};
      for (const key of list) {
        if (Object.hasOwn(data, key)) out[key] = structuredClone(data[key]);
        else if (isDefaults) out[key] = keys[key];
      }
      return out;
    },
    async set(items) {
      for (const [key, value] of Object.entries(items)) data[key] = structuredClone(value);
    },
    async remove(keys) {
      for (const key of [].concat(keys)) delete data[key];
    },
    async clear() {
      data = {};
    }
  };
  globalThis.chrome = {
    storage: { local: area, onChanged: { addListener() {}, removeListener() {} } },
    runtime: { id: 'test-extension', getManifest: () => ({ version: '0.2.0' }) }
  };
  return {
    dump: () => structuredClone(data),
    reset(next = {}) {
      data = structuredClone(next);
    }
  };
}
