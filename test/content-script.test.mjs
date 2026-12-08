/**
 * Pure parts of the leetcode.com content script: URL parsing, title
 * detection, theme detection and panel geometry.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MARGIN,
  MIN_HEIGHT,
  MIN_WIDTH,
  clampGeometry,
  clampLauncherBottom,
  defaultGeometry,
  isGeometry,
  moveGeometry,
  resizeGeometry
} from '../src/content/geometry.js';
import { detectPageTheme, extractSlug, titleFromDocument } from '../src/content/main.js';
import { runChecks } from '../scripts/check.mjs';

test('regression: the slug is found on every problem sub-page, and only there', () => {
  assert.equal(extractSlug('/problems/two-sum/'), 'two-sum');
  assert.equal(extractSlug('/problems/two-sum'), 'two-sum');
  assert.equal(extractSlug('/problems/two-sum/description/'), 'two-sum');
  assert.equal(extractSlug('/problems/two-sum/solutions/123/abc/'), 'two-sum');
  assert.equal(extractSlug('/problems/3sum/submissions/'), '3sum');
  assert.equal(extractSlug('/problemset/'), null);
  assert.equal(extractSlug('/problems/'), null);
  assert.equal(extractSlug('/contest/weekly-contest-400/problems/x/'), null);
  assert.equal(extractSlug('/problems/Two-Sum/'), null);
});

test('titleFromDocument only trusts a title that matches the slug', () => {
  assert.equal(titleFromDocument('1. Two Sum - LeetCode', 'two-sum'), 'Two Sum');
  assert.equal(titleFromDocument('Pow(x, n) - LeetCode', 'powx-n'), 'Pow(x, n)');
  assert.equal(titleFromDocument("118. Pascal's Triangle - LeetCode", 'pascals-triangle'), "Pascal's Triangle");
  assert.equal(titleFromDocument('1. Two Sum - LeetCode', 'add-two-numbers'), '', 'stale title after SPA navigation');
  assert.equal(titleFromDocument('', 'two-sum'), '');
});

function fakeDoc({ classes = [], theme, scheme = '' } = {}) {
  return {
    documentElement: {
      classList: { contains: c => classes.includes(c) },
      dataset: theme ? { theme } : {},
      style: { colorScheme: scheme }
    }
  };
}

test('detectPageTheme follows LeetCode\'s own theme', () => {
  assert.equal(detectPageTheme(fakeDoc({ classes: ['dark'] })), 'dark');
  assert.equal(detectPageTheme(fakeDoc({ classes: ['light'] })), 'light');
  assert.equal(detectPageTheme(fakeDoc({ theme: 'dark' })), 'dark');
  assert.equal(detectPageTheme(fakeDoc({ scheme: 'dark' })), 'dark');
  assert.equal(detectPageTheme(fakeDoc({ scheme: 'light dark' })), null);
  assert.equal(detectPageTheme(fakeDoc()), null);
});

test('default geometry sits above the launcher and stays on screen', () => {
  const g = defaultGeometry(1440, 900);
  assert.deepEqual(g, { left: 1440 - 20 - 460, top: 900 - 88 - 700, width: 460, height: 700 });
  const small = defaultGeometry(360, 420);
  assert.ok(small.left >= MARGIN && small.top >= MARGIN);
  assert.ok(small.left + small.width <= 360 - MARGIN);
  assert.ok(small.top + small.height <= 420 - MARGIN);
});

test('clampGeometry keeps panels on screen and enforces the minimum size', () => {
  assert.deepEqual(clampGeometry({ left: -50, top: -50, width: 100, height: 100 }, 1200, 800),
    { left: MARGIN, top: MARGIN, width: MIN_WIDTH, height: MIN_HEIGHT });
  assert.deepEqual(clampGeometry({ left: 2000, top: 2000, width: 500, height: 600 }, 1200, 800),
    { left: 1200 - MARGIN - 500, top: 800 - MARGIN - 600, width: 500, height: 600 });
  assert.equal(isGeometry({ left: 1, top: 2, width: 3, height: 4 }), true);
  assert.equal(isGeometry({ left: 1, top: 2, width: 3 }), false);
  assert.equal(isGeometry(null), false);
});

test('moving and resizing', () => {
  const start = { left: 500, top: 100, width: 400, height: 500 };
  assert.deepEqual(moveGeometry(start, -100, 50, 1200, 800), { left: 400, top: 150, width: 400, height: 500 });
  // Growing from the left edge keeps the right edge in place.
  assert.deepEqual(resizeGeometry(start, 'w', -100, 0, 1200, 800), { left: 400, top: 100, width: 500, height: 500 });
  // Stops at the viewport instead of sliding the panel.
  assert.deepEqual(resizeGeometry(start, 'e', 1000, 0, 1200, 800), { left: 500, top: 100, width: 1200 - MARGIN - 500, height: 500 });
  // Shrinking below the minimum pins the opposite edge.
  assert.deepEqual(resizeGeometry(start, 'nw', 300, 300, 1200, 800), { left: 900 - MIN_WIDTH, top: 600 - MIN_HEIGHT, width: MIN_WIDTH, height: MIN_HEIGHT });
  assert.deepEqual(resizeGeometry(start, 'se', 40, 60, 1200, 800), { left: 500, top: 100, width: 440, height: 560 });
});

test('launcher stays reachable', () => {
  assert.equal(clampLauncherBottom(undefined, 800), 24);
  assert.equal(clampLauncherBottom(-20, 800), MARGIN);
  assert.equal(clampLauncherBottom(5000, 800), 800 - 48 - MARGIN);
});

test('static checks pass on the repository', () => {
  assert.deepEqual(runChecks(), []);
});
