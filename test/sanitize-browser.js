/**
 * Browser tests for src/lib/sanitize.js (it needs a real DOM + CSSOM).
 * Open test/sanitize-browser.html through `npm run dev`; #result reads
 * "PASS n/n" or "FAIL k/n".
 */
import { isSafeCss, sanitizeHtml } from '../src/lib/sanitize.js';

const cases = [];
const test = (name, fn) => cases.push({ name, fn });

function clean(html, scopeSelector = '.lcc-prose') {
  const box = document.createElement('div');
  box.append(sanitizeHtml(html, { doc: document, scopeSelector }));
  return box;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

test('scripts and their content are removed', () => {
  const box = clean('<p>ok</p><script>window.__pwned = 1</script><noscript>x</noscript>');
  assert(!box.querySelector('script, noscript'), 'script survived');
  assert(box.innerHTML === '<p>ok</p>', box.innerHTML);
});

test('event handlers and data-* attributes are removed', () => {
  const box = clean('<p onclick="alert(1)" data-lcc-action="close" class="a" id="x" aria-label="y">t</p>');
  const p = box.querySelector('p');
  assert(!p.hasAttribute('onclick'), 'onclick kept');
  assert(!p.hasAttribute('data-lcc-action'), 'data-* kept (would trigger card actions)');
  assert(p.className === 'a' && p.id === 'x' && p.getAttribute('aria-label') === 'y', 'safe attributes lost');
});

test('script URLs are removed from links (including obfuscated ones)', () => {
  const box = clean('<a href="javascript:alert(1)">a</a><a href=" JaVa&#x09;ScRiPt:alert(1)">b</a><a href="data:text/html,x">c</a><a href="vbscript:x">d</a>');
  for (const a of box.querySelectorAll('a')) assert(!a.hasAttribute('href'), `href kept: ${a.outerHTML}`);
});

test('external links open safely in a new tab; fragments stay', () => {
  const box = clean('<a href="https://example.com">x</a><a href="#sec">y</a><a href="mailto:a@b.c">z</a>');
  const [ext, frag, mail] = box.querySelectorAll('a');
  assert(ext.target === '_blank' && ext.rel === 'noopener noreferrer', ext.outerHTML);
  assert(frag.getAttribute('href') === '#sec' && !frag.hasAttribute('target'), frag.outerHTML);
  assert(mail.getAttribute('href') === 'mailto:a@b.c', mail.outerHTML);
});

test('images: https and inline raster only; no-referrer, lazy', () => {
  const box = clean('<img src="https://example.com/a.png" alt="a"><img src="http://example.com/b.png"><img src="x" onerror="alert(1)"><img src="data:image/svg+xml;base64,PHN2Zz4=">');
  const imgs = box.querySelectorAll('img');
  assert(imgs.length === 1, `expected 1 image, got ${imgs.length}`);
  assert(imgs[0].referrerPolicy === 'no-referrer' && imgs[0].loading === 'lazy', imgs[0].outerHTML);
});

test('dangerous elements are dropped with their content', () => {
  const box = clean('<iframe src="https://example.com"></iframe><form><input value="x"><button>b</button></form><object></object><embed><math><mi>x</mi></math><template><p>t</p></template><dialog open>d</dialog>');
  assert(box.innerHTML === '', box.innerHTML);
});

test('unknown elements are unwrapped, keeping their text', () => {
  const box = clean('<custom-tag><b>bold</b> text</custom-tag><font color="red">f</font>');
  assert(box.innerHTML === '<b>bold</b> textf', box.innerHTML);
});

test('SVG: shapes, markers and fragment url() survive', () => {
  const box = clean('<svg viewBox="0 0 10 10"><defs><marker id="arr"><path d="M0 0L10 5"/></marker></defs><line x1="0" y1="0" x2="5" y2="5" stroke="currentColor" marker-end="url(#arr)"/><text x="1" y="2">t</text></svg>');
  const line = box.querySelector('line');
  assert(line && line.getAttribute('marker-end') === 'url(#arr)', box.innerHTML);
  assert(box.querySelector('marker#arr path'), 'marker lost');
  assert(box.querySelector('svg').getAttribute('viewBox') === '0 0 10 10', 'viewBox lost');
});

test('SVG: no external references, scripts or animations', () => {
  const box = clean('<svg><use href="https://evil.example/x.svg#a"/><use href="#ok"/><rect fill="url(https://evil.example/p)"/><a href="javascript:alert(1)"><text>x</text></a><foreignObject><iframe></iframe></foreignObject><animate attributeName="href" to="javascript:alert(1)"/><set attributeName="x"/><image href="https://evil.example/i.png"/><script>alert(1)</script></svg>');
  const uses = box.querySelectorAll('use');
  assert(!uses[0].hasAttribute('href'), 'external use kept');
  assert(uses[1].getAttribute('href') === '#ok', 'local use lost');
  assert(!box.querySelector('rect').hasAttribute('fill'), 'external fill kept');
  assert(!box.querySelector('a, foreignObject, iframe, animate, set, image, script'), box.innerHTML);
  assert(box.querySelector('text')?.textContent === 'x', 'text inside the svg <a> lost');
});

test('inline styles: safe declarations kept, remote loads removed', () => {
  const box = clean('<p style="color: var(--lc-primary); background: url(https://evil.example/x.png); font-weight: 700">t</p><div style="background-image: url(#grad)">g</div><span style="width: expression(alert(1))">e</span>');
  const p = box.querySelector('p').getAttribute('style') || '';
  assert(p.includes('var(--lc-primary)') && p.includes('font-weight') && !p.includes('evil'), p);
  assert((box.querySelector('div').getAttribute('style') || '').includes('#grad'), 'fragment url lost');
  assert(!(box.querySelector('span').getAttribute('style') || '').includes('expression'), 'expression kept');
});

test('<style> blocks are re-serialised and scoped to the content area', () => {
  const box = clean('<style>@import url(https://evil.example/x.css); p { color: red; } body { display: none } .x { background: url(https://evil.example/y.png) }</style><p>t</p>');
  const style = box.querySelector('style');
  assert(style, 'style dropped entirely');
  const css = style.textContent;
  assert(css.startsWith('@scope (.lcc-prose)'), css);
  assert(css.includes('color: red') && !css.includes('evil') && !css.includes('@import'), css);
  assert(!clean('<style>p{color:red}</style>', '').querySelector('style'), 'unscoped style kept');
});

test('comments are removed', () => {
  assert(clean('<p>a<!-- secret --></p>').innerHTML === '<p>a</p>');
});

test('nothing executes while sanitising', async () => {
  window.__pwned = 0;
  clean('<img src="x" onerror="window.__pwned=1"><svg onload="window.__pwned=1"></svg><video><source onerror="window.__pwned=1"></video>');
  await new Promise(resolve => setTimeout(resolve, 200));
  assert(window.__pwned === 0, 'a handler ran');
});

test('isSafeCss', () => {
  assert(isSafeCss('color: red; marker-end: url(#a)'), 'safe css rejected');
  for (const bad of ['background:url(x.png)', 'x: expression(1)', '@import "x.css"', 'behavior: url(#x)', 'background: image-set("a.png" 1x)', 'a: javascript:1']) {
    assert(!isSafeCss(bad), `accepted: ${bad}`);
  }
});

test('the bundled fixture survives sanitising intact', async () => {
  const res = await fetch(new URL('./fixtures/sample-problem.json', import.meta.url));
  const problem = await res.json();
  const box = clean(problem.explanation_html);
  assert(box.querySelectorAll('.lc-section').length === 2, 'sections lost');
  assert(box.querySelector('table tbody tr td code'), 'table lost');
  assert(box.querySelector('line[marker-end="url(#arr)"]'), 'svg marker lost');
  assert(box.querySelector('p[style]')?.getAttribute('style').includes('var(--lc-primary)'), 'inline style lost');
  assert(clean(problem.solution_html).querySelector('pre code.language-python'), 'code block lost');
});

let passed = 0;
const list = document.getElementById('cases');
for (const c of cases) {
  const li = document.createElement('li');
  try {
    await c.fn();
    passed++;
    li.className = 'pass';
    li.textContent = `✓ ${c.name}`;
  } catch (err) {
    li.className = 'fail';
    li.textContent = `✗ ${c.name} — ${err.message}`;
  }
  list.append(li);
}
const result = document.getElementById('result');
result.textContent = passed === cases.length ? `PASS ${passed}/${cases.length}` : `FAIL ${cases.length - passed}/${cases.length}`;
result.className = passed === cases.length ? 'pass' : 'fail';
