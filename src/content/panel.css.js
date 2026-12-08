/**
 * Styles for the floating launcher + panel shell on leetcode.com.
 * Lives in our own Shadow DOM, so LeetCode's CSS cannot leak in or out.
 * The review card inside the panel has its own shadow root and styles.
 */
import { DARK_TOKENS, LIGHT_TOKENS, tokensToCss } from '../lib/theme-tokens.js';

export const PANEL_CSS = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display: none !important; }

.root {
  ${tokensToCss(LIGHT_TOKENS)}
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif;
  color-scheme: light;
}
.root[data-theme="dark"] { ${tokensToCss(DARK_TOKENS)} color-scheme: dark; }

/* ---------- launcher ---------- */
.launcher {
  position: fixed;
  right: 20px;
  bottom: var(--launcher-bottom, 24px);
  z-index: 1;
  width: 48px;
  height: 48px;
  padding: 0;
  border: none;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: var(--lc-on-primary);
  background: var(--lc-primary);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.22), 0 1px 3px rgba(0, 0, 0, 0.18);
  cursor: pointer;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  transition: transform .16s ease, box-shadow .16s ease, opacity .16s ease;
}
.launcher:hover { transform: scale(1.06); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.26), 0 2px 4px rgba(0, 0, 0, 0.2); }
.launcher:active { transform: scale(.96); }
.launcher:focus-visible { outline: 3px solid var(--lc-text); outline-offset: 3px; }
.launcher svg { width: 24px; height: 24px; }
.launcher .ic-close { display: none; }
.launcher[aria-expanded="true"] .ic-open { display: none; }
.launcher[aria-expanded="true"] .ic-close { display: grid; }
.launcher[aria-expanded="true"] .dot { display: none; }
.launcher.dragging { cursor: ns-resize; transform: none; transition: none; }
.launcher .dot {
  position: absolute;
  top: 1px;
  right: 1px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  border: 2px solid var(--lc-bg);
  background: var(--lc-warning);
}
.launcher .dot[data-status="tracked"] { background: var(--lc-success); }
.launcher .dot[data-status="due"] { background: var(--lc-danger); }
.launcher .dot[data-status="none"] { display: none; }

/* ---------- panel ---------- */
.panel {
  position: fixed;
  z-index: 2;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-radius: 14px;
  box-shadow: var(--lc-shadow);
  animation: pop-in .2s cubic-bezier(.16, 1, .3, 1);
}
/* No "animation: none" while dragging: removing it again afterwards would
   replay pop-in, so the panel would flash after every move or resize. */
.panel.busy { transition: none; user-select: none; }
.card-host { flex: 1 1 auto; min-height: 0; height: 100%; }

/* Resize handles sit mostly outside the panel edge so they never cover the
   card's own scrollbar or buttons. */
.rz { position: absolute; z-index: 3; touch-action: none; }
.rz-n  { top: -5px; left: 12px; right: 12px; height: 8px; cursor: ns-resize; }
.rz-s  { bottom: -5px; left: 12px; right: 12px; height: 8px; cursor: ns-resize; }
.rz-w  { left: -5px; top: 12px; bottom: 12px; width: 8px; cursor: ew-resize; }
.rz-e  { right: -5px; top: 12px; bottom: 12px; width: 8px; cursor: ew-resize; }
.rz-nw { top: -6px; left: -6px; width: 18px; height: 18px; cursor: nwse-resize; }
.rz-se { bottom: -6px; right: -6px; width: 18px; height: 18px; cursor: nwse-resize; }
.rz-ne { top: -6px; right: -6px; width: 18px; height: 18px; cursor: nesw-resize; }
.rz-sw { bottom: -6px; left: -6px; width: 18px; height: 18px; cursor: nesw-resize; }
.grip {
  position: absolute;
  right: 3px;
  bottom: 3px;
  width: 10px;
  height: 10px;
  pointer-events: none;
  opacity: .45;
  background:
    linear-gradient(135deg, transparent 0 45%, var(--lc-muted) 45% 55%, transparent 55% 70%, var(--lc-muted) 70% 80%, transparent 80%);
}

@keyframes pop-in {
  from { opacity: 0; transform: translateY(8px) scale(.985); }
  to { opacity: 1; transform: none; }
}
@media (prefers-reduced-motion: reduce) {
  .panel { animation: none; }
  .launcher { transition: none; }
}
`;
