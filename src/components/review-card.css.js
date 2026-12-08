/**
 * Styles for the review card's Shadow DOM.
 * Kept in JS so the card renders styled on first paint in every context
 * (a <link> inside the shadow root would flash unstyled content).
 */
import { DARK_TOKENS, LIGHT_TOKENS, tokensToCss } from '../lib/theme-tokens.js';

const LIGHT = tokensToCss(LIGHT_TOKENS);
const DARK = tokensToCss(DARK_TOKENS);

const SYNTAX_LIGHT = `
  --tok-kw: #cf222e; --tok-str: #0a3069; --tok-com: #6e7781; --tok-num: #0550ae;
  --tok-fn: #8250df; --tok-call: #6639ba; --tok-bi: #953800; --tok-deco: #8250df; --tok-op: #cf222e;`;
const SYNTAX_DARK = `
  --tok-kw: #ff7b72; --tok-str: #a5d6ff; --tok-com: #8b949e; --tok-num: #79c0ff;
  --tok-fn: #d2a8ff; --tok-call: #d2a8ff; --tok-bi: #ffa657; --tok-deco: #d2a8ff; --tok-op: #ff7b72;`;

export const CARD_CSS = `
:host { all: initial; display: block; height: 100%; min-height: 0; }
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }
button { font: inherit; color: inherit; }

.card {
  ${LIGHT} ${SYNTAX_LIGHT}
  --font: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif;
  --mono: ui-monospace, "SF Mono", "Cascadia Code", "JetBrains Mono", Menlo, Consolas, "Liberation Mono", monospace;
  color-scheme: light;
  position: relative;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  font-family: var(--font);
  font-size: 14px;
  line-height: 1.5;
  text-align: left;
  color: var(--lc-text);
  background: var(--lc-bg);
  border: 1px solid var(--lc-border);
  border-radius: 14px;
  overflow: hidden;
  outline: none;
  container-type: inline-size;
  -webkit-font-smoothing: antialiased;
}
.card[data-theme="dark"] { ${DARK} ${SYNTAX_DARK} color-scheme: dark; }
@media (prefers-color-scheme: dark) {
  .card:not([data-theme]) { ${DARK} ${SYNTAX_DARK} color-scheme: dark; }
}

:focus-visible { outline: 2px solid var(--lc-primary); outline-offset: 2px; }
/* Containers that only receive focus programmatically (so shortcuts keep
   working) should not draw a ring around the whole card. */
[tabindex="-1"]:focus-visible { outline: none; }
.sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }

/* ---------- buttons ---------- */
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 36px; padding: 0 14px;
  border-radius: 10px; border: 1px solid var(--lc-border);
  background: var(--lc-bg); color: var(--lc-text);
  font-size: 13px; font-weight: 600; line-height: 1.2;
  cursor: pointer; white-space: nowrap; user-select: none;
  transition: background-color .15s, border-color .15s, color .15s, filter .15s, transform .08s;
}
.btn:hover { border-color: var(--lc-primary); }
.btn:active { transform: translateY(1px); }
.btn:disabled { opacity: .55; cursor: not-allowed; transform: none; }
.btn svg { width: 15px; height: 15px; flex: none; }
.btn-primary { background: var(--lc-primary); border-color: var(--lc-primary); color: var(--lc-on-primary); }
.btn-primary:hover { filter: brightness(1.08); }
.btn-soft { background: color-mix(in srgb, var(--lc-primary) 10%, var(--lc-bg)); border-color: color-mix(in srgb, var(--lc-primary) 35%, var(--lc-border)); color: var(--lc-primary); }
.btn-ghost { background: transparent; border-color: transparent; color: var(--lc-muted); }
.btn-ghost:hover { background: color-mix(in srgb, var(--lc-text) 7%, transparent); color: var(--lc-text); border-color: transparent; }
.btn-sm { min-height: 30px; padding: 0 10px; font-size: 12px; border-radius: 8px; }
.icon-btn {
  width: 32px; height: 32px; flex: none;
  display: inline-grid; place-items: center;
  border: 0; border-radius: 8px; background: transparent; color: var(--lc-muted);
  cursor: pointer; transition: background-color .15s, color .15s;
}
.icon-btn:hover { background: color-mix(in srgb, var(--lc-text) 8%, transparent); color: var(--lc-text); }
.icon-btn svg { width: 18px; height: 18px; }

/* ---------- header ---------- */
.hd {
  flex: none;
  padding: 12px 12px 10px 16px;
  background: var(--lc-surface);
  border-bottom: 1px solid var(--lc-border);
}
.card[data-context="leetcode"] .hd { cursor: grab; user-select: none; }
.card[data-context="leetcode"] .hd:active { cursor: grabbing; }
.hd-row { display: flex; align-items: flex-start; gap: 8px; }
.hd-title { flex: 1; min-width: 0; padding-top: 2px; }
.title { font-size: 16px; font-weight: 700; line-height: 1.35; overflow-wrap: anywhere; }
.subtitle { margin-top: 1px; font-size: 12px; color: var(--lc-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hd-actions { display: flex; align-items: center; gap: 2px; flex: none; margin-top: -2px; }
.hd-actions .btn-sm { margin-right: 4px; }
.hd-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; font-size: 12px; cursor: auto; }
.badge {
  display: inline-flex; align-items: center; height: 22px; padding: 0 9px;
  border-radius: 999px; font-size: 12px; font-weight: 600; white-space: nowrap;
  color: var(--lc-primary); background: color-mix(in srgb, var(--lc-primary) 12%, transparent);
}
.badge.diff-easy { color: var(--lc-success); background: color-mix(in srgb, var(--lc-success) 14%, transparent); }
.badge.diff-medium { color: var(--lc-warning); background: color-mix(in srgb, var(--lc-warning) 16%, transparent); }
.badge.diff-hard { color: var(--lc-danger); background: color-mix(in srgb, var(--lc-danger) 14%, transparent); }
.patterns { display: inline-flex; flex-wrap: wrap; gap: 4px; }
.chip-btn {
  height: 22px; padding: 0 9px; border-radius: 999px;
  border: 1px dashed var(--lc-border); background: transparent; color: var(--lc-muted);
  font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap;
}
.chip-btn:hover { border-style: solid; border-color: var(--lc-primary); color: var(--lc-primary); }
.progress { color: var(--lc-muted); }
.progress.due { color: var(--lc-danger); font-weight: 600; }

/* ---------- tabs ---------- */
.tabs { flex: none; display: flex; gap: 6px; padding: 10px 12px 0; }
.tab {
  flex: 1 1 0; min-width: 0; height: 38px; padding: 0 8px;
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  border-radius: 10px; border: 1px solid var(--lc-border);
  background: var(--lc-bg); color: var(--lc-text);
  font-size: 13px; font-weight: 600; cursor: pointer; white-space: nowrap;
  transition: background-color .15s, border-color .15s, color .15s;
}
.tab:hover:not(:disabled) { border-color: var(--lc-primary); }
.tab[aria-selected="true"] { background: color-mix(in srgb, var(--lc-primary) 12%, var(--lc-bg)); border-color: var(--lc-primary); color: var(--lc-primary); }
.tab:disabled { opacity: .5; cursor: default; }
.tab-label { overflow: hidden; text-overflow: ellipsis; }
.tab .tick { color: var(--lc-success); font-size: 12px; }
.tab .count { font-size: 11px; font-weight: 700; color: var(--lc-muted); background: var(--lc-surface); border-radius: 999px; padding: 0 6px; line-height: 17px; }
.tab[aria-selected="true"] .count { color: var(--lc-primary); background: color-mix(in srgb, var(--lc-primary) 14%, transparent); }

/* ---------- body ---------- */
.body { flex: 1 1 auto; min-height: 0; position: relative; display: flex; flex-direction: column; }
.content {
  flex: 1 1 auto; min-height: 0;
  overflow: auto; overscroll-behavior: contain;
  padding: 14px 16px 20px;
  outline: none;
  contain: content;
}
.empty-note { color: var(--lc-muted); text-align: center; margin-top: 24px; }

/* intro / gate / notice / done share a centred layout */
.center-view {
  min-height: 100%;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  text-align: center; padding: 12px 8px; gap: 4px;
}
.center-view h3 { margin: 6px 0 2px; font-size: 17px; }
.center-view p { margin: 4px 0; color: var(--lc-muted); line-height: 1.65; max-width: 34em; }
.center-view .art { font-size: 40px; line-height: 1; }
.center-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 12px; }
.facts { list-style: none; margin: 14px 0 0; padding: 0; display: grid; gap: 6px; font-size: 12.5px; color: var(--lc-muted); }
.facts li::before { content: "✓ "; color: var(--lc-success); font-weight: 700; }
.small-note { font-size: 12px !important; }
.small-note.warn { color: var(--lc-text); font-weight: 600; }

/* loading skeleton */
.skeleton { display: grid; gap: 10px; padding-top: 4px; }
.sk { height: 12px; border-radius: 6px; background: linear-gradient(90deg, var(--lc-surface) 25%, color-mix(in srgb, var(--lc-border) 70%, var(--lc-surface)) 50%, var(--lc-surface) 75%); background-size: 200% 100%; animation: shimmer 1.2s ease-in-out infinite; }
.sk-title { height: 18px; width: 55%; }
.sk-short { width: 70%; }
.sk-block { height: 120px; border-radius: 10px; }
@keyframes shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }

/* ---------- content prose ---------- */
.lcc-prose { font-size: 14px; line-height: 1.72; overflow-wrap: break-word; }
.lcc-prose > :first-child, .lcc-prose > :first-child > :first-child { margin-top: 0; }
.lcc-prose h1, .lcc-prose h2, .lcc-prose h3 { font-size: 16.5px; line-height: 1.4; margin: 18px 0 10px; }
.lcc-prose h4, .lcc-prose h5, .lcc-prose h6 { font-size: 15px; line-height: 1.4; margin: 16px 0 8px; }
.lcc-prose p { margin: 0 0 10px; }
.lcc-prose ul, .lcc-prose ol { margin: 0 0 10px; padding-left: 1.4em; }
.lcc-prose li { margin: 3px 0; }
.lcc-prose a { color: var(--lc-primary); }
.lcc-prose strong { font-weight: 700; }
.lcc-prose hr { border: 0; border-top: 1px solid var(--lc-border); margin: 16px 0; }
.lcc-prose blockquote { margin: 10px 0; padding: 4px 12px; border-left: 3px solid var(--lc-border); color: var(--lc-muted); }
.lcc-prose code { font-family: var(--mono); font-size: .88em; background: var(--lc-code-bg); padding: .12em .38em; border-radius: 5px; }
.lcc-prose pre { margin: 0; padding: 12px 14px; overflow-x: auto; font-size: 12.5px; line-height: 1.6; tab-size: 4; border-radius: 10px; background: var(--lc-surface); }
.lcc-prose pre code { background: none; padding: 0; font-size: inherit; border-radius: 0; white-space: pre; }
.lcc-prose table { border-collapse: collapse; width: 100%; font-size: 13px; margin: 8px 0 12px; display: block; overflow-x: auto; }
.lcc-prose th, .lcc-prose td { border: 1px solid var(--lc-border); padding: 6px 8px; vertical-align: top; }
.lcc-prose svg { max-width: 100%; height: auto; }
.lcc-prose img { max-width: 100%; height: auto; border-radius: 8px; }
.lcc-prose details { margin: 8px 0; }
.lcc-prose summary { cursor: pointer; font-weight: 600; }

.code-block { position: relative; margin: 10px 0 12px; }
.copy-btn {
  position: absolute; top: 6px; right: 6px;
  display: inline-flex; align-items: center; gap: 4px;
  height: 26px; padding: 0 8px; border-radius: 7px;
  border: 1px solid var(--lc-border); background: var(--lc-bg); color: var(--lc-muted);
  font-size: 11.5px; font-weight: 600; cursor: pointer;
  opacity: 0; transition: opacity .15s, color .15s, border-color .15s;
}
.copy-btn svg { width: 13px; height: 13px; }
.code-block:hover .copy-btn, .copy-btn:focus-visible, .copy-btn.ok { opacity: 1; }
.copy-btn:hover { color: var(--lc-text); border-color: var(--lc-primary); }
.copy-btn.ok { color: var(--lc-success); border-color: var(--lc-success); }
.tok-kw { color: var(--tok-kw); }
.tok-str { color: var(--tok-str); }
.tok-com { color: var(--tok-com); font-style: italic; }
.tok-num { color: var(--tok-num); }
.tok-fn { color: var(--tok-fn); font-weight: 600; }
.tok-call { color: var(--tok-call); }
.tok-bi { color: var(--tok-bi); }
.tok-deco { color: var(--tok-deco); }
.tok-op { color: var(--tok-op); }

.related { margin-top: 20px; padding-top: 14px; border-top: 1px dashed var(--lc-border); }
.related h4 { margin: 0 0 8px; font-size: 13px; color: var(--lc-muted); }
.related-list { display: flex; flex-wrap: wrap; gap: 6px; }
.related-list a {
  display: inline-flex; align-items: center; gap: 4px; height: 26px; padding: 0 10px;
  border-radius: 999px; border: 1px solid var(--lc-border); color: var(--lc-text);
  font-size: 12px; text-decoration: none;
}
.related-list a:hover { border-color: var(--lc-primary); color: var(--lc-primary); }
.related-list svg { width: 12px; height: 12px; }

/* ---------- hint navigation ---------- */
.hintnav {
  flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 8px 12px 8px 16px;
  border-top: 1px solid var(--lc-border); background: var(--lc-surface);
  font-size: 12.5px; color: var(--lc-muted);
}
.hintnav strong { color: var(--lc-text); }
.hint-btns { display: flex; gap: 6px; }

/* ---------- rating footer ---------- */
.ft { flex: none; padding: 10px 12px 12px; border-top: 1px solid var(--lc-border); background: var(--lc-surface); }
.rate-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin: 0 2px 8px; }
.rate-title { font-size: 13px; font-weight: 700; }
.rate-hint { font-size: 11px; color: var(--lc-muted); }
.scores { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 6px; }
.score {
  --c: var(--lc-score-3);
  position: relative;
  display: flex; flex-direction: column; align-items: center; gap: 0;
  padding: 7px 2px 6px; border-radius: 10px;
  border: 1px solid var(--lc-border); background: var(--lc-bg); color: var(--lc-text);
  cursor: pointer; transition: border-color .15s, background-color .15s, box-shadow .15s, transform .08s;
}
.score.s1 { --c: var(--lc-score-1); }
.score.s2 { --c: var(--lc-score-2); }
.score.s3 { --c: var(--lc-score-3); }
.score.s4 { --c: var(--lc-score-4); }
.score.s5 { --c: var(--lc-score-5); }
.score:hover { border-color: var(--c); }
.score:active { transform: translateY(1px); }
.score-num { font-size: 17px; font-weight: 800; line-height: 1.1; color: var(--c); }
.score-label { font-size: 12px; font-weight: 600; line-height: 1.4; }
.score-next { font-size: 10.5px; color: var(--lc-muted); line-height: 1.3; }
.score[aria-checked="true"] {
  border-color: var(--c);
  background: color-mix(in srgb, var(--c) 14%, var(--lc-bg));
  box-shadow: inset 0 0 0 1px var(--c);
}
.score.suggested { border-style: dashed; border-color: var(--c); }
.score-tag {
  position: absolute; top: -8px; left: 50%; transform: translateX(-50%);
  padding: 0 6px; border-radius: 6px; font-size: 10px; font-weight: 700; line-height: 15px;
  background: var(--c); color: var(--lc-bg); white-space: nowrap;
}
.actions { display: flex; gap: 8px; margin-top: 10px; }
.btn-submit { flex: 1; min-width: 0; min-height: 40px; overflow: hidden; text-overflow: ellipsis; }
.btn-submit > span { overflow: hidden; text-overflow: ellipsis; }
.auto-note { margin: 7px 2px 0; font-size: 11.5px; color: var(--lc-muted); text-align: center; }
.auto-note.error { color: var(--lc-danger); font-weight: 600; }

/* ---------- done ---------- */
.done-check {
  width: 64px; height: 64px; border-radius: 50%;
  display: grid; place-items: center;
  color: var(--lc-success); background: color-mix(in srgb, var(--lc-success) 15%, transparent);
  animation: pop .4s cubic-bezier(.2, 1.4, .4, 1);
}
.done-check svg { width: 34px; height: 34px; stroke-width: 2.6; }
.done-next strong { color: var(--lc-text); }
.done-auto { font-size: 12px; font-weight: 600; color: var(--lc-muted); }
.countdown { width: 160px; height: 3px; margin-top: 14px; border-radius: 2px; background: var(--lc-border); overflow: hidden; }
.countdown i { display: block; height: 100%; width: 100%; background: var(--lc-primary); transform-origin: left; animation: countdown var(--dur, 1600ms) linear forwards; }
@keyframes pop { from { transform: scale(.4); opacity: 0; } to { transform: scale(1); opacity: 1; } }
@keyframes countdown { from { transform: scaleX(1); } to { transform: scaleX(0); } }

/* ---------- narrow panels ---------- */
@container (max-width: 400px) {
  .tab-emoji { display: none; }
  .rate-hint { display: none; }
  .score-next { font-size: 10px; }
}
@container (max-width: 340px) {
  .score-label { font-size: 11px; }
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; }
}
`;
