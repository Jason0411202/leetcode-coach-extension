import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { highlightCpp, highlighterFor, highlightPython, tokenizeCpp, tokenizePython } from '../src/lib/highlight.js';
import { hostPermissionFor, normalizeRepoUrl } from '../src/lib/repo-url.js';
import { buildIssueUrl } from '../src/lib/report.js';
import { DARK_TOKENS, LIGHT_TOKENS } from '../src/lib/theme-tokens.js';
import { CARD_CSS } from '../src/components/review-card.css.js';
import { escapeHtml, isValidSlug, slugToTitle } from '../src/lib/util.js';

// --------------------------------------------------------------- highlight

const SNIPPETS = [
  'class Solution:\n    def twoSum(self, nums: list[int], target: int) -> list[int]:\n        seen = {}  # 值 -> 索引\n        return []\n',
  '@lru_cache(None)\ndef f(n):\n    return f(n - 1) + f(n - 2) if n > 1 else n\n',
  's = f"{x!r:>10}" + r"\\d+" + b\'\\x00\' + """multi\nline""" + \'it\\\'s\'',
  'x = 1_000 + 0x1F + 0b1010 + 3.14e-2 + 2j + .5\n',
  'if a <= b and not c: print(len(arr), sorted(arr, key=lambda v: -v))',
  'unterminated = "oops\nnext = 1',
  'λ = 1  # unicode identifier',
  '<script>alert("x")</script> & done'
];

test('tokenizePython is lossless', () => {
  for (const src of SNIPPETS) {
    assert.equal(tokenizePython(src).map(t => t.text).join(''), src);
  }
});

test('tokenizePython classifies tokens', () => {
  const types = src => tokenizePython(src).filter(t => t.type !== 'text').map(t => `${t.type}:${t.text}`);
  assert.deepEqual(types('def solve(n):'), ['kw:def', 'fn:solve', 'op::']);
  assert.ok(types('x = helper(1)').includes('call:helper'));
  assert.ok(types('print(len(a))').includes('bi:print'));
  assert.ok(types('# just a comment').includes('com:# just a comment'));
  assert.ok(types('@cache\ndef f(): pass').includes('deco:@cache'));
  assert.ok(types('y = "a # not a comment"').includes('str:"a # not a comment"'));
  assert.ok(types('n = 42').includes('num:42'));
});

test('highlightPython escapes HTML', () => {
  const html = highlightPython('a = "<b>" & c # <i>');
  assert.ok(!html.includes('<b>'));
  assert.ok(!html.includes('<i>'));
  assert.ok(html.includes('&lt;b&gt;'));
  assert.ok(html.includes('&amp;'));
});

const CPP_SNIPPETS = [
  'class Solution {\npublic:\n    int twoSum(vector<int>& nums, int target) {\n        unordered_map<int, int> seen;  // 值 -> 索引\n        return {};\n    }\n};\n',
  '#include <bits/stdc++.h>\nusing namespace std;\n  #define MOD 1000000007\n',
  'priority_queue<pair<int,int>, vector<pair<int,int>>, greater<>> pq;\nauto x = static_cast<long long>(a) >> 1;',
  'string s = "a // not a comment \\" still"; char c = \'\\\'\'; auto r = R"x(raw "quoted" )text)x"; auto w = L"wide" + u8"utf";',
  'long long big = 1\'000\'000LL * 0x1Fu + 0b1010 + 3.14e-2f + .5 + 1e9;',
  '/* block\n   comment */ int a = b < c ? d : e; // tail',
  'unterminated = "oops\nnext = 1; /* never closed',
  'TreeNode* build(vector<int>& a) const { return a.empty() ? nullptr : new TreeNode(a[0]); }',
  'int λ = 1; <script>alert("x")</script> && done'
];

test('tokenizeCpp is lossless', () => {
  for (const src of CPP_SNIPPETS) {
    assert.equal(tokenizeCpp(src).map(t => t.text).join(''), src);
  }
});

test('tokenizeCpp classifies tokens', () => {
  const types = src => tokenizeCpp(src).filter(t => t.type !== 'text').map(t => `${t.type}:${t.text}`);
  assert.deepEqual(types('int solve(int n) {'), ['kw:int', 'fn:solve', 'kw:int']);
  assert.deepEqual(types('class Solution {'), ['kw:class', 'fn:Solution']);
  assert.ok(types('x = helper(1);').includes('call:helper'));
  assert.ok(types('if (seen.count(k)) q.push(k);').includes('call:count'));
  assert.ok(types('sort(v.begin(), v.end());').includes('bi:sort'));
  assert.ok(types('// just a comment').includes('com:// just a comment'));
  assert.ok(types('#include <vector>').includes('deco:#include <vector>'));
  assert.ok(types('auto s = "a // b";').includes('str:"a // b"'));
  assert.ok(types("char q = '\\n';").includes("str:'\\n'"));
  assert.ok(types("int n = 1'000'000;").includes("num:1'000'000"));
  assert.ok(types('long long m = 10LL;').includes('num:10LL'));
  // a function definition, not a call; a variable built with (…) is neither
  assert.ok(types('TreeNode* build(vector<int>& a) {').includes('fn:build'));
  assert.ok(types('vector<int> twoSum(vector<int>& nums, int target) {').includes('fn:twoSum'));
  const decl = types('vector<int> dp(n + 1, 0);');
  assert.ok(!decl.some(t => t.endsWith(':dp')), decl.join(' '));
  // template brackets are not comparison operators; real comparisons are
  assert.ok(!types('vector<pair<int, int>> v;').some(t => t.startsWith('op:')));
  assert.ok(types('if (a < b) return;').includes('op:<'));
  assert.ok(types('x = y >> 1;').filter(t => t === 'op:>').length === 2);
});

test('highlightCpp escapes HTML', () => {
  const src = 'vector<int> v; if (a < b && c) s = "<b>"; // <i>';
  const html = highlightCpp(src);
  // the only markup is the highlighter's own spans; everything else is the escaped source
  assert.equal(html.replace(/<span class="tok-\w+">|<\/span>/g, ''), escapeHtml(src));
  assert.ok(!html.includes('<b>'));
  assert.ok(!html.includes('<i>'));
  assert.ok(!html.includes('<int>'));
});

test('highlighterFor picks the highlighter from the language name', () => {
  assert.equal(highlighterFor('cpp'), highlightCpp);
  assert.equal(highlighterFor('C++'), highlightCpp);
  assert.equal(highlighterFor('python3'), highlightPython);
  assert.equal(highlighterFor('py'), highlightPython);
  assert.equal(highlighterFor('java'), null);
  assert.equal(highlighterFor(''), null);
});

// ---------------------------------------------------------------- repo url

test('normalizeRepoUrl accepts the common ways to name a repo', () => {
  const raw = 'https://raw.githubusercontent.com/owner/repo';
  assert.deepEqual(normalizeRepoUrl('owner/repo'), { ok: true, url: `${raw}/main`, issueRepo: 'owner/repo' });
  assert.deepEqual(normalizeRepoUrl(' https://github.com/owner/repo.git '), { ok: true, url: `${raw}/main`, issueRepo: 'owner/repo' });
  assert.equal(normalizeRepoUrl('https://github.com/owner/repo/tree/dev').url, `${raw}/dev`);
  assert.equal(normalizeRepoUrl('https://github.com/owner/repo/tree/dev/content').url, `${raw}/dev/content`);
  assert.equal(normalizeRepoUrl(`${raw}/main/manifest.json`).url, `${raw}/main`);
  assert.equal(normalizeRepoUrl(`${raw}/main/`).url, `${raw}/main`);
  assert.deepEqual(normalizeRepoUrl('https://cdn.example.com/coach/'), { ok: true, url: 'https://cdn.example.com/coach', issueRepo: null });
  assert.equal(normalizeRepoUrl('http://localhost:8080/content').url, 'http://localhost:8080/content');
});

test('normalizeRepoUrl rejects unusable input with a readable error', () => {
  for (const bad of ['', 'http://example.com/x', 'ftp://x/y', 'not a url', 'https://github.com/owner', `https://raw.githubusercontent.com/owner/repo`]) {
    const res = normalizeRepoUrl(bad);
    assert.equal(res.ok, false, bad);
    assert.ok(res.error.length > 0);
  }
});

test('hostPermissionFor', () => {
  assert.equal(hostPermissionFor('https://raw.githubusercontent.com/o/r/main'), null);
  assert.equal(hostPermissionFor('https://cdn.example.com/coach'), 'https://cdn.example.com/*');
  assert.equal(hostPermissionFor('http://localhost:8080/x'), 'http://localhost/*');
});

// ------------------------------------------------------------ issue report

test('buildIssueUrl pre-fills the content repo issue template', () => {
  const url = new URL(buildIssueUrl({ repo: 'me/content', slug: 'two-sum', titleZh: '兩數之和', titleEn: 'Two Sum', section: '提示 2', version: '0.2.0' }));
  assert.equal(url.origin + url.pathname, 'https://github.com/me/content/issues/new');
  assert.equal(url.searchParams.get('title'), '[Content] two-sum: 內容問題');
  assert.equal(url.searchParams.get('labels'), 'content');
  const body = url.searchParams.get('body');
  assert.ok(body.includes('兩數之和 / Two Sum'));
  assert.ok(body.includes('**發生位置:** 提示 2'));
  assert.ok(body.includes('- [ ] 題目缺漏'));
  assert.ok(body.includes('v0.2.0'));

  const missing = new URL(buildIssueUrl({ repo: 'not valid', slug: 'new-one', missing: true }));
  assert.ok(missing.pathname.startsWith('/Jason0411202/leetcode-coach-content/'));
  assert.equal(missing.searchParams.get('title'), '[Content] new-one: 題目缺漏');
  assert.ok(missing.searchParams.get('body').includes('- [x] 題目缺漏'));
});

// ------------------------------------------------------------ theme tokens

function cssBlock(css, selector) {
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, `missing ${selector} block`);
  const body = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/(--lc-[\w-]+)\s*:\s*([^;]+);/g)].map(m => [m[1], m[2].trim()]));
}

test('common.css repeats the design tokens exactly', () => {
  const css = readFileSync(new URL('../src/dashboard/common.css', import.meta.url), 'utf8');
  assert.deepEqual(cssBlock(css, ':root'), LIGHT_TOKENS);
  assert.deepEqual(cssBlock(css, ':root[data-theme="dark"]'), DARK_TOKENS);
});

test('the public --lc-* contract used by content HTML is defined in both themes', () => {
  const contract = ['--lc-primary', '--lc-success', '--lc-warning', '--lc-danger', '--lc-bg', '--lc-text', '--lc-border', '--lc-muted'];
  for (const name of contract) {
    assert.ok(LIGHT_TOKENS[name] && DARK_TOKENS[name], name);
    assert.ok(CARD_CSS.includes(`${name}: ${LIGHT_TOKENS[name]};`));
    assert.ok(CARD_CSS.includes(`${name}: ${DARK_TOKENS[name]};`));
  }
});

// -------------------------------------------------------------------- util

test('util helpers', () => {
  assert.equal(isValidSlug('two-sum'), true);
  assert.equal(isValidSlug('3sum'), true);
  for (const bad of ['', 'Two-Sum', '-x', 'a/b', '../x', 'a b', 'x'.repeat(121), null]) assert.equal(isValidSlug(bad), false, String(bad));
  assert.equal(slugToTitle('two-sum-ii'), 'Two Sum Ii');
  assert.equal(escapeHtml('<a href="x">\'&'), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
});
