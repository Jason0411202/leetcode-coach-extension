import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installChromeMock } from './helpers/chrome-mock.mjs';

const mock = installChromeMock();
const fetcher = await import('../src/lib/content-fetcher.js');
const { fetchProblem, fetchManifest, clearContentCache, ContentFetchError, repoId, joinUrl, isValidProblem, MAX_CACHED_PROBLEMS } = fetcher;

const REPO = 'https://raw.githubusercontent.com/owner/content/main';
const SAMPLE = JSON.parse(readFileSync(new URL('./fixtures/sample-problem.json', import.meta.url), 'utf8'));

function response(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async json() {
      if (typeof body === 'string') return JSON.parse(body);
      return structuredClone(body);
    }
  };
}

/** fetch stub that records calls; `routes` maps URL → response factory. */
function fakeFetch(routes) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url: String(url), init });
    const route = routes[String(url)];
    if (!route) return response(404, {});
    return route();
  };
  return Object.assign(impl, { calls });
}

let realNow;
beforeEach(() => {
  mock.reset();
  realNow = Date.now;
});
afterEach(() => {
  Date.now = realNow;
});

test('helpers', () => {
  assert.equal(joinUrl(`${REPO}/`, '/problems/a.json'), `${REPO}/problems/a.json`);
  assert.equal(repoId(REPO), repoId(`${REPO}/`));
  assert.notEqual(repoId(REPO), repoId('https://example.com/other'));
  assert.equal(isValidProblem(SAMPLE), true);
  assert.equal(isValidProblem({ ...SAMPLE, hints_html: 'x' }), false);
});

test('fetches once, then serves from cache until forced', async () => {
  const fetchImpl = fakeFetch({ [`${REPO}/problems/two-sum.json`]: () => response(200, SAMPLE) });
  const first = await fetchProblem('two-sum', REPO, { fetchImpl });
  assert.equal(first.source, 'network');
  assert.equal(first.problem.slug, 'two-sum');
  assert.equal(fetchImpl.calls[0].init.cache, 'no-cache');

  const second = await fetchProblem('two-sum', REPO, { fetchImpl });
  assert.equal(second.source, 'cache');
  assert.equal(fetchImpl.calls.length, 1);

  const forced = await fetchProblem('two-sum', REPO, { fetchImpl, force: true });
  assert.equal(forced.source, 'network');
  assert.equal(fetchImpl.calls.length, 2);
});

test('a 404 is cached briefly as "missing" (30 min, not 24 h)', async () => {
  let now = 1_000_000;
  Date.now = () => now;
  const fetchImpl = fakeFetch({});
  const res = await fetchProblem('new-problem', REPO, { fetchImpl });
  assert.deepEqual(res, { problem: null, missing: true, source: 'network' });
  await fetchProblem('new-problem', REPO, { fetchImpl });
  assert.equal(fetchImpl.calls.length, 1);
  now += 31 * 60 * 1000;
  await fetchProblem('new-problem', REPO, { fetchImpl });
  assert.equal(fetchImpl.calls.length, 2);
});

test('stale content is served when the network fails', async () => {
  let now = 1_000_000;
  Date.now = () => now;
  await fetchProblem('two-sum', REPO, { fetchImpl: fakeFetch({ [`${REPO}/problems/two-sum.json`]: () => response(200, SAMPLE) }) });
  now += 25 * 60 * 60 * 1000;
  const offline = async () => {
    throw new TypeError('Failed to fetch');
  };
  const res = await fetchProblem('two-sum', REPO, { fetchImpl: offline });
  assert.equal(res.source, 'stale');
  assert.equal(res.problem.slug, 'two-sum');
});

test('errors carry codes and readable messages', async () => {
  const offline = async () => {
    throw new TypeError('Failed to fetch');
  };
  await assert.rejects(fetchProblem('a', REPO, { fetchImpl: offline }), e => e instanceof ContentFetchError && e.code === 'content-network');
  await assert.rejects(fetchProblem('b', REPO, { fetchImpl: fakeFetch({ [`${REPO}/problems/b.json`]: () => response(500, {}) }) }),
    e => e.code === 'content-http' && /500/.test(e.message));
  await assert.rejects(fetchProblem('c', REPO, { fetchImpl: fakeFetch({ [`${REPO}/problems/c.json`]: () => response(200, '{oops') }) }),
    e => e.code === 'content-parse');
  await assert.rejects(fetchProblem('d', REPO, { fetchImpl: fakeFetch({ [`${REPO}/problems/d.json`]: () => response(200, { slug: 'd' }) }) }),
    e => e.code === 'content-invalid');
  await assert.rejects(fetchProblem('../etc', REPO, { fetchImpl: offline }), /Invalid problem slug/);
});

test('requests time out instead of hanging', async () => {
  const seen = fakeFetch({ [`${REPO}/problems/a.json`]: () => response(200, SAMPLE) });
  await fetchProblem('a', REPO, { fetchImpl: seen });
  assert.ok(seen.calls[0].init.signal instanceof AbortSignal, 'every request carries an abort signal');
  const stalled = async () => {
    throw new DOMException('The operation timed out.', 'TimeoutError');
  };
  await assert.rejects(fetchProblem('b', REPO, { fetchImpl: stalled }), e => e.code === 'content-timeout' && /太久沒有回應/.test(e.message));
});

test('switching repos never serves the other repo\'s cache', async () => {
  const other = 'https://example.com/fork';
  await fetchProblem('two-sum', REPO, { fetchImpl: fakeFetch({ [`${REPO}/problems/two-sum.json`]: () => response(200, SAMPLE) }) });
  const fetchImpl = fakeFetch({});
  const res = await fetchProblem('two-sum', other, { fetchImpl });
  assert.equal(res.missing, true);
  assert.equal(fetchImpl.calls[0].url, `${other}/problems/two-sum.json`);
});

test('the cache is bounded: oldest entries are evicted', async () => {
  let now = 1_000_000;
  Date.now = () => ++now;
  const fetchImpl = async () => response(404, {});
  for (let i = 0; i <= MAX_CACHED_PROBLEMS; i++) await fetchProblem(`p${i}`, REPO, { fetchImpl });
  const keys = Object.keys(mock.dump()).filter(k => k.startsWith('cc:p:'));
  assert.equal(keys.length, MAX_CACHED_PROBLEMS);
  assert.ok(!keys.some(k => k.endsWith(':p0')), 'the oldest entry is gone');
  assert.ok(keys.some(k => k.endsWith(`:p${MAX_CACHED_PROBLEMS}`)));
});

test('fetchManifest validates, caches, and falls back to the cache', async () => {
  let now = 1_000_000;
  Date.now = () => now;
  const manifest = { schema_version: 1, problems: [{ slug: 'two-sum', added_at: '2026-01-01' }] };
  const fetchImpl = fakeFetch({ [`${REPO}/manifest.json`]: () => response(200, manifest) });
  assert.deepEqual(await fetchManifest(REPO, { fetchImpl }), manifest);
  assert.deepEqual(await fetchManifest(REPO, { fetchImpl }), manifest);
  assert.equal(fetchImpl.calls.length, 1);

  now += 2 * 60 * 60 * 1000;
  const broken = fakeFetch({ [`${REPO}/manifest.json`]: () => response(503, {}) });
  assert.deepEqual(await fetchManifest(REPO, { fetchImpl: broken }), manifest, 'stale copy on errors');

  await assert.rejects(fetchManifest('https://example.com/x', { fetchImpl: fakeFetch({ 'https://example.com/x/manifest.json': () => response(200, { problems: 'nope' }) }) }),
    e => e.code === 'content-invalid');
});

test('clearContentCache removes only cache entries', async () => {
  mock.reset({ settings: { a: 1 }, problems: {}, 'cc:index': {}, 'cc:p:x:y': {}, 'cache_old': {} });
  await clearContentCache();
  assert.deepEqual(Object.keys(mock.dump()).sort(), ['problems', 'settings']);
});
